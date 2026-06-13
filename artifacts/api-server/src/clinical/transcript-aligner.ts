/**
 * Transcript Alignment Engine
 *
 * Maintains a per-consultation in-memory buffer of Google STT results.
 * When a Deepgram transcript segment arrives (with timing), this module:
 *   1. Finds the Google STT result that overlaps in time
 *   2. Compares confidence scores
 *   3. Selects the better text (higher confidence wins)
 *   4. Returns merged fields: deepgramText, secondaryAsrText, finalMergedText
 *
 * Speaker labels ALWAYS come from Deepgram (Deepgram has diarization, Google does not).
 */

import { and, desc, eq, gt, inArray, lt, sql } from "drizzle-orm";
import { chunkStateTransitionsTable, db, secondaryAsrChunksTable } from "@workspace/db";
import type { SecondaryAsrResult } from "./secondary-asr.js";
import { logger } from "../lib/logger";
import { incrementMetric } from "../lib/metrics";
import { detectLanguagesForSegment } from "./language-detector";

export type ChunkState = "RECEIVED" | "PROCESSED" | "RETRIED" | "MISSING" | "MERGED" | "EXPIRED" | "DEAD";

const ALLOWED_TRANSITIONS: Record<ChunkState, ChunkState[]> = {
  RECEIVED: ["PROCESSED", "RETRIED", "MISSING", "EXPIRED", "DEAD"],
  PROCESSED: ["RETRIED", "MERGED", "EXPIRED", "DEAD"],
  RETRIED: ["PROCESSED", "MERGED", "EXPIRED", "DEAD"],
  MISSING: ["RETRIED", "EXPIRED", "DEAD"],
  MERGED: ["EXPIRED"],
  EXPIRED: [],
  DEAD: [],
};

function isLikelyNonsensical(text: string): boolean {
  const normalized = text.trim().toLowerCase();
  if (!normalized) return true;
  const tokens = normalized.split(/\s+/).filter(Boolean);
  const shortGibberish = tokens.length > 2 && tokens.filter((t) => t.length <= 2).length / tokens.length > 0.7;
  const repeatedChars = /(.)\1{4,}/.test(normalized);
  const noVowelsLatin = /[a-z]/.test(normalized) && !/[aeiou]/.test(normalized);
  return shortGibberish || repeatedChars || noVowelsLatin;
}

export interface AlignedTranscriptEntry {
  /** Deepgram's original transcription */
  deepgramText: string;
  /** Google STT transcription for the matching time window (null if not available) */
  secondaryAsrText: string | null;
  /** The text chosen for downstream processing (better confidence wins) */
  finalMergedText: string;
  /** Whether Google STT text was preferred over Deepgram */
  usedSecondaryAsr: boolean;
  /** Deepgram confidence score (0–1) */
  deepgramConfidence: number;
  /** Google STT confidence for the matched segment (0–1), or null */
  secondaryAsrConfidence: number | null;
  /** Recognized language from Google STT (e.g. "or-IN") */
  recognizedLanguage: string | null;
  /** Deepgram stream start time in seconds */
  deepgramStartSec: number;
  /** Deepgram stream end time in seconds */
  deepgramEndSec: number;
}

/** Add a Google STT result to this consultation's buffer. */
export async function addGoogleResult(
  consultationId: number,
  result: SecondaryAsrResult,
  chunkSequenceId: number,
  retryAttempt: number,
): Promise<void> {
  const nextState: ChunkState = retryAttempt > 0 ? "RETRIED" : "RECEIVED";
  await db.transaction(async (tx) => {
    await tx
      .insert(secondaryAsrChunksTable)
      .values({
        consultationId,
        chunkStartMs: result.chunkStartMs,
        chunkEndMs: result.chunkEndMs,
        chunkSequenceId,
        retryAttempt,
        state: nextState,
        text: result.text,
        confidence: result.confidence,
        language: result.language,
        stateUpdatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: [secondaryAsrChunksTable.consultationId, secondaryAsrChunksTable.chunkSequenceId],
        set: {
          chunkStartMs: result.chunkStartMs,
          chunkEndMs: result.chunkEndMs,
          retryAttempt,
          state: nextState,
          text: result.text,
          confidence: result.confidence,
          language: result.language,
          stateUpdatedAt: new Date(),
          stateVersion: sql`${secondaryAsrChunksTable.stateVersion} + 1`,
        },
      });
  });

  await transitionChunkState(consultationId, chunkSequenceId, "PROCESSED", "google_result_persisted");

  // Strict TTL enforcement on each write for this consultation.
  const ttlHours = Number(process.env.SECONDARY_ASR_CHUNK_TTL_HOURS ?? "6");
  const cutoff = new Date(Date.now() - ttlHours * 60 * 60 * 1000);
  await db
    .delete(secondaryAsrChunksTable)
    .where(
      and(
        eq(secondaryAsrChunksTable.consultationId, consultationId),
        lt(secondaryAsrChunksTable.createdAt, cutoff),
      ),
    );
}

export async function transitionChunkState(
  consultationId: number,
  chunkSequenceId: number,
  targetState: ChunkState,
  reason?: string,
): Promise<void> {
  await db.transaction(async (tx) => {
    const [current] = await tx
      .select({
        id: secondaryAsrChunksTable.id,
        state: secondaryAsrChunksTable.state,
        stateVersion: secondaryAsrChunksTable.stateVersion,
      })
      .from(secondaryAsrChunksTable)
      .where(
        and(
          eq(secondaryAsrChunksTable.consultationId, consultationId),
          eq(secondaryAsrChunksTable.chunkSequenceId, chunkSequenceId),
        ),
      )
      .limit(1);

    if (!current) return;
    const currentState = (current.state as ChunkState) ?? "RECEIVED";
    if (currentState === targetState) return;
    if (!ALLOWED_TRANSITIONS[currentState].includes(targetState)) return;

    const updated = await tx
      .update(secondaryAsrChunksTable)
      .set({
        state: targetState,
        stateUpdatedAt: new Date(),
        stateVersion: sql`${secondaryAsrChunksTable.stateVersion} + 1`,
      })
      .where(
        and(
          eq(secondaryAsrChunksTable.id, current.id),
          eq(secondaryAsrChunksTable.stateVersion, current.stateVersion),
        ),
      )
      .returning({ id: secondaryAsrChunksTable.id });

    if (updated.length === 0) return;
    await tx.insert(chunkStateTransitionsTable).values({
      consultationId,
      chunkSequenceId,
      oldState: currentState,
      newState: targetState,
      reason: reason ?? null,
    });
  });
}

export async function markMissingRange(
  consultationId: number,
  startSequenceInclusive: number,
  endSequenceExclusive: number,
): Promise<void> {
  const rows = [];
  for (let seq = startSequenceInclusive; seq < endSequenceExclusive; seq++) {
    rows.push({
      consultationId,
      chunkStartMs: 0,
      chunkEndMs: 0,
      chunkSequenceId: seq,
      retryAttempt: 0,
      state: "MISSING" as ChunkState,
      text: "",
      confidence: 0,
      language: "unknown",
      stateUpdatedAt: new Date(),
    });
    incrementMetric("missing_chunk_count");
  }
  if (rows.length === 0) return;
  await db
    .insert(secondaryAsrChunksTable)
    .values(rows)
    .onConflictDoUpdate({
      target: [secondaryAsrChunksTable.consultationId, secondaryAsrChunksTable.chunkSequenceId],
      set: {
        state: "MISSING",
        stateUpdatedAt: new Date(),
        stateVersion: sql`${secondaryAsrChunksTable.stateVersion} + 1`,
      },
    });
}

export async function markChunkDead(
  consultationId: number,
  chunkSequenceId: number,
  reason: string,
): Promise<void> {
  const [existing] = await db
    .select({ id: secondaryAsrChunksTable.id })
    .from(secondaryAsrChunksTable)
    .where(
      and(
        eq(secondaryAsrChunksTable.consultationId, consultationId),
        eq(secondaryAsrChunksTable.chunkSequenceId, chunkSequenceId),
      ),
    )
    .limit(1);

  if (existing) {
    await transitionChunkState(consultationId, chunkSequenceId, "DEAD", reason);
    return;
  }

  await db.transaction(async (tx) => {
    await tx.insert(secondaryAsrChunksTable).values({
      consultationId,
      chunkStartMs: 0,
      chunkEndMs: 0,
      chunkSequenceId,
      retryAttempt: 0,
      state: "DEAD",
      text: "",
      confidence: 0,
      language: "unknown",
      stateUpdatedAt: new Date(),
    });
    await tx.insert(chunkStateTransitionsTable).values({
      consultationId,
      chunkSequenceId,
      oldState: "RECEIVED",
      newState: "DEAD",
      reason,
    });
  });
}

/** Remove the buffer when the consultation recording ends. */
export async function clearBuffer(consultationId: number): Promise<void> {
  await db
    .delete(secondaryAsrChunksTable)
    .where(eq(secondaryAsrChunksTable.consultationId, consultationId));
}

/**
 * Align a Deepgram transcript segment with the best matching Google STT result.
 *
 * @param consultationId  The consultation ID (used to look up the buffer)
 * @param deepgramText    The text Deepgram produced
 * @param deepgramStartSec  Stream-relative start time in seconds from Deepgram
 * @param deepgramEndSec    Stream-relative end time in seconds from Deepgram
 * @param deepgramConfidence  Deepgram confidence score (0–1)
 * @param recordingStartMs  Unix ms when recording started (to convert chunk timestamps)
 */
export async function alignAndMerge(
  consultationId: number,
  deepgramText: string,
  deepgramStartSec: number,
  deepgramEndSec: number,
  deepgramConfidence: number,
  recordingStartMs: number,
): Promise<AlignedTranscriptEntry> {
  // Convert Deepgram stream-seconds to ms-since-recording-start for comparison
  const deepgramStartMs = deepgramStartSec * 1000;
  const deepgramEndMs = deepgramEndSec * 1000;
  const deepgramAbsStartMs = Math.round(recordingStartMs + deepgramStartMs);
  const deepgramAbsEndMs = Math.round(recordingStartMs + deepgramEndMs);

  // Find all Google STT chunks that overlap with this Deepgram segment.
  const overlapping = await db
    .select()
    .from(secondaryAsrChunksTable)
    .where(
      and(
        eq(secondaryAsrChunksTable.consultationId, consultationId),
        inArray(secondaryAsrChunksTable.state, ["PROCESSED", "RETRIED", "MERGED"]),
        lt(secondaryAsrChunksTable.chunkStartMs, deepgramAbsEndMs),
        gt(secondaryAsrChunksTable.chunkEndMs, deepgramAbsStartMs),
      ),
    )
    .orderBy(desc(secondaryAsrChunksTable.confidence))
    .limit(25);

  if (overlapping.length === 0) {
    // No Google STT result for this time window — use Deepgram
    logger.info(
      { consultationId, deepgramStartSec, deepgramEndSec },
      "ASR merge decision: no overlapping secondary chunk, using deepgram text",
    );
    return {
      deepgramText,
      secondaryAsrText: null,
      finalMergedText: deepgramText,
      usedSecondaryAsr: false,
      deepgramConfidence,
      secondaryAsrConfidence: null,
      recognizedLanguage: null,
      deepgramStartSec,
      deepgramEndSec,
    };
  }

  // Pick overlapping chunk with highest confidence.
  const best = overlapping.reduce((a, b) => (b.confidence > a.confidence ? b : a));

  // Conflict strategy:
  // - if confidence delta is significant, pick higher confidence
  // - if near tie, pick longer non-empty text (often better capture of Odia segment)
  const confidenceDelta = best.confidence - deepgramConfidence;
  const nearTie = Math.abs(confidenceDelta) < 0.05;
  const deepgramLang = detectLanguagesForSegment(deepgramText);
  const secondaryLang = detectLanguagesForSegment(best.text);
  const regionalHint = secondaryLang.detected_languages.some((l) => l === "or" || l === "hi" || l === "bn");
  const deepgramLowQuality = deepgramConfidence < 0.55 || isLikelyNonsensical(deepgramText);
  const languageWeightedSecondary = best.confidence + (regionalHint ? 0.12 : 0);

  const googleIsPreferred = deepgramLowQuality
    ? best.text.trim().length > 0
    : nearTie
      ? best.text.trim().length > deepgramText.trim().length && best.text.trim().length > 0
      : languageWeightedSecondary > deepgramConfidence && best.text.trim().length > 0;

  const finalText = googleIsPreferred ? best.text : deepgramText;
  if (nearTie) {
    incrementMetric("asr_conflict_count");
    incrementMetric("asr_conflict_warning_count");
  }
  await transitionChunkState(consultationId, best.chunkSequenceId, "MERGED", "alignment_selected_chunk");

  logger.info(
    {
      consultationId,
      deepgramStartSec,
      deepgramEndSec,
      deepgramConfidence,
      secondaryAsrConfidence: best.confidence,
      decision: googleIsPreferred ? "secondary_asr" : "deepgram",
      confidenceDelta,
      nearTie,
      deepgramLowQuality,
      deepgramLanguages: deepgramLang.detected_languages,
      secondaryLanguages: secondaryLang.detected_languages,
      recognizedLanguage: best.language,
    },
    "ASR merge decision computed",
  );

  return {
    deepgramText,
    secondaryAsrText: best.text,
    finalMergedText: finalText,
    usedSecondaryAsr: googleIsPreferred,
    deepgramConfidence,
    secondaryAsrConfidence: best.confidence,
    recognizedLanguage: best.language,
    deepgramStartSec,
    deepgramEndSec,
  };
}

/** Return how many chunks are buffered for a consultation (for diagnostics). */
export async function getBufferSize(consultationId: number): Promise<number> {
  const chunks = await db
    .select({ id: secondaryAsrChunksTable.id })
    .from(secondaryAsrChunksTable)
    .where(eq(secondaryAsrChunksTable.consultationId, consultationId));
  return chunks.length;
}
