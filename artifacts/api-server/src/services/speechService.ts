import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { db, secondaryAsrChunksTable } from "@workspace/db";
import { clinicalConfig } from "../clinical/preprocessor";
import { transcribeWithGoogle } from "../clinical/secondary-asr.js";
import { addGoogleResult, alignAndMerge, markChunkDead, markMissingRange } from "../clinical/transcript-aligner.js";
import { logger } from "../lib/logger";
import { measureWithBudget } from "../lib/latency";
import { incrementMetric } from "../lib/metrics";
import { whisperService } from "./whisperService";

interface AudioChunkInput {
  consultationId: number;
  audioBase64: string;
  chunkStartMs: number;
  chunkEndMs: number;
  chunkSequenceId: number;
  retryAttempt: number;
}

interface TranscriptMergeInput {
  consultationId: number;
  text: string;
  deepgramStartSec?: number;
  deepgramEndSec?: number;
  deepgramConfidence?: number;
  recordingStartMs?: number;
}

export const speechService = {
  isSecondaryAsrEnabled(): boolean {
    return (clinicalConfig as unknown as Record<string, unknown>)["enable_secondary_asr"] === true;
  },

  hasGoogleCredentials(): boolean {
    return !!(process.env.GOOGLE_SERVICE_ACCOUNT_JSON || process.env.GOOGLE_CLOUD_API_KEY);
  },

  async processAudioChunk(input: AudioChunkInput) {
    incrementMetric("total_chunk_count");
    if (input.retryAttempt > 0) incrementMetric("retry_count");

    const pendingThreshold = Number(process.env.MAX_PENDING_CHUNKS_PER_CONSULTATION ?? "80");
    const globalPendingThreshold = Number(process.env.MAX_PENDING_CHUNKS_GLOBAL ?? "2000");
    const maxRetryThreshold = Number(process.env.MAX_CHUNK_RETRY_ATTEMPTS ?? "3");

    if (input.retryAttempt > maxRetryThreshold) {
      await markChunkDead(input.consultationId, input.chunkSequenceId, "max_retry_threshold_exceeded");
      incrementMetric("dead_letter_event_count");
      logger.error(
        {
          consultationId: input.consultationId,
          chunkSequenceId: input.chunkSequenceId,
          retryAttempt: input.retryAttempt,
          maxRetryThreshold,
        },
        "Chunk moved to DEAD state after exceeding retry threshold",
      );
      return {
        duplicate: false,
        expectedNextSequenceId: input.chunkSequenceId + 1,
        result: null,
        missingChunks: false,
        overloaded: false,
        retryAfterMs: 0,
        deadLettered: true,
      };
    }

    const [pendingChunks] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(secondaryAsrChunksTable)
      .where(
        and(
          eq(secondaryAsrChunksTable.consultationId, input.consultationId),
          inArray(secondaryAsrChunksTable.state, ["RECEIVED", "RETRIED", "MISSING"]),
        ),
      );
    const [globalPendingChunks] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(secondaryAsrChunksTable)
      .where(inArray(secondaryAsrChunksTable.state, ["RECEIVED", "RETRIED", "MISSING", "PROCESSED"]));

    if ((pendingChunks?.count ?? 0) > pendingThreshold) {
      return {
        duplicate: false,
        expectedNextSequenceId: input.chunkSequenceId,
        result: null,
        missingChunks: false,
        overloaded: true,
        retryAfterMs: 1200,
        deadLettered: false,
      };
    }
    if ((globalPendingChunks?.count ?? 0) > globalPendingThreshold) {
      return {
        duplicate: false,
        expectedNextSequenceId: input.chunkSequenceId,
        result: null,
        missingChunks: false,
        overloaded: true,
        retryAfterMs: 2000,
        deadLettered: false,
      };
    }

    const [existingBySequence] = await db
      .select()
      .from(secondaryAsrChunksTable)
      .where(
        eq(secondaryAsrChunksTable.consultationId, input.consultationId),
      )
      .orderBy(desc(secondaryAsrChunksTable.chunkSequenceId))
      .limit(1);

    if (existingBySequence && input.chunkSequenceId <= existingBySequence.chunkSequenceId && input.retryAttempt > 0) {
      return {
        duplicate: true,
        expectedNextSequenceId: existingBySequence.chunkSequenceId + 1,
        result: null,
        missingChunks: false,
        overloaded: false,
        retryAfterMs: 0,
        deadLettered: false,
      };
    }

    const [lastChunk] = await db
      .select({
        chunkSequenceId: secondaryAsrChunksTable.chunkSequenceId,
        chunkEndMs: secondaryAsrChunksTable.chunkEndMs,
      })
      .from(secondaryAsrChunksTable)
      .where(eq(secondaryAsrChunksTable.consultationId, input.consultationId))
      .orderBy(desc(secondaryAsrChunksTable.chunkSequenceId))
      .limit(1);

    const expectedNext = lastChunk ? lastChunk.chunkSequenceId + 1 : 0;
    if (input.chunkSequenceId < expectedNext) {
      return {
        duplicate: true,
        expectedNextSequenceId: expectedNext,
        result: null,
        missingChunks: false,
        overloaded: false,
        retryAfterMs: 0,
        deadLettered: false,
      };
    }
    const missingChunks = input.chunkSequenceId > expectedNext;
    if (input.chunkSequenceId > expectedNext) {
      incrementMetric("missing_chunk_error_count");
      await markMissingRange(input.consultationId, expectedNext, input.chunkSequenceId);
      logger.warn(
        {
          consultationId: input.consultationId,
          expectedNextSequenceId: expectedNext,
          receivedSequenceId: input.chunkSequenceId,
          gapSize: input.chunkSequenceId - expectedNext,
        },
        "Missing audio chunks detected before current chunk",
      );
    }

    if (lastChunk && input.chunkStartMs - lastChunk.chunkEndMs > 15000) {
      logger.warn(
        {
          consultationId: input.consultationId,
          previousChunkEndMs: lastChunk.chunkEndMs,
          currentChunkStartMs: input.chunkStartMs,
        },
        "Audio chunk timeout gap detected",
      );
    }

    const language =
      ((clinicalConfig as unknown as Record<string, unknown>)["secondary_language"] as string) ?? "or-IN";
    const altLangs =
      ((clinicalConfig as unknown as Record<string, unknown>)["secondary_language_alternatives"] as string[]) ??
      ["hi-IN", "en-IN"];

    const result = await measureWithBudget(
      logger,
      whisperService.isEnabled() ? "whisper_transcribe" : "secondary_asr_google_stt",
      Number(process.env.LATENCY_BUDGET_GOOGLE_STT_MS ?? "2800"),
      async () => {
        if (whisperService.isEnabled()) {
          const whisper = await whisperService.transcribeChunk(input.audioBase64);
          if (!whisper) return null;
          return {
            text: whisper.text,
            confidence: whisper.confidence,
            chunkStartMs: input.chunkStartMs,
            chunkEndMs: input.chunkEndMs,
            language: whisper.language,
            words: [],
            fromCache: false,
          };
        }
        return transcribeWithGoogle(input.audioBase64, input.chunkStartMs, input.chunkEndMs, {
          language,
          alternativeLanguages: altLangs,
        });
      },
    );

    if (!result) {
      return {
        duplicate: false,
        expectedNextSequenceId: expectedNext + 1,
        result: null,
        missingChunks,
        overloaded: false,
        retryAfterMs: 0,
        deadLettered: false,
      };
    }
    await addGoogleResult(input.consultationId, result, input.chunkSequenceId, input.retryAttempt);
    return {
      duplicate: false,
      expectedNextSequenceId: input.chunkSequenceId + 1,
      result,
      missingChunks,
      overloaded: false,
      retryAfterMs: 0,
      deadLettered: false,
    };
  },

  async mergeTranscriptWithSecondaryAsr(input: TranscriptMergeInput) {
    const shouldAlign =
      this.isSecondaryAsrEnabled() &&
      this.hasGoogleCredentials() &&
      input.deepgramStartSec !== undefined &&
      input.deepgramEndSec !== undefined &&
      input.deepgramConfidence !== undefined &&
      input.recordingStartMs !== undefined;

    if (!shouldAlign) {
      return { aligned: null, textForProcessing: input.text };
    }

    const aligned = await measureWithBudget(
      logger,
      "asr_align_and_merge",
      Number(process.env.LATENCY_BUDGET_ALIGNMENT_MS ?? "250"),
      () =>
        alignAndMerge(
          input.consultationId,
          input.text,
          input.deepgramStartSec!,
          input.deepgramEndSec!,
          input.deepgramConfidence!,
          input.recordingStartMs!,
        ),
    );
    logger.info(
      {
        consultationId: input.consultationId,
        usedSecondaryAsr: aligned.usedSecondaryAsr,
        secondaryAsrConfidence: aligned.secondaryAsrConfidence,
        deepgramConfidence: aligned.deepgramConfidence,
      },
      "Transcript merge completed",
    );

    return { aligned, textForProcessing: aligned.finalMergedText };
  },
};
