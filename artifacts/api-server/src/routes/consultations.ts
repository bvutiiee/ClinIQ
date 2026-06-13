import { Router, type IRouter } from "express";
import { eq, desc, sql, gte, ilike } from "drizzle-orm";
import { db, consultationsTable, clinicSettingsTable, customVocabularyTable } from "@workspace/db";
import {
  CreateConsultationBody,
  UpdateConsultationBody,
  UpdateConsultationParams,
  GetConsultationParams,
  DeleteConsultationParams,
  AppendTranscriptParams,
  AppendTranscriptBody,
  GenerateSummaryParams,
  GetDeepgramTokenParams,
  AudioChunkBody,
  AudioChunkParams,
  GenerateComplianceParams,
  UpdateCheckpointsBody,
  UpdateCheckpointsParams,
} from "@workspace/api-zod";
import { clinicalConfig } from "../clinical/preprocessor";
import { speechService } from "../services/speechService";
import { clinicalService } from "../services/clinicalService";
import { complianceService } from "../services/complianceService";
import { maskTextForLog } from "../lib/security";
import { ingestionService } from "../services/ingestionService";
import { processingService } from "../services/processingService";
import { whisperService } from "../services/whisperService";

const router: IRouter = Router();

function extractSymptomHints(text: string): string[] {
  const patterns: Array<{ symptom: string; regex: RegExp }> = [
    { symptom: "fever", regex: /\bfever\b/i },
    { symptom: "headache", regex: /\bheadache\b/i },
    { symptom: "cough", regex: /\bcough\b/i },
    { symptom: "breathlessness", regex: /\bbreathless|breathlessness\b/i },
    { symptom: "vomiting", regex: /\bvomit|vomiting\b/i },
    { symptom: "dizziness", regex: /\bdizz|chakkar\b/i },
    { symptom: "weakness", regex: /\bweak|weakness\b/i },
    { symptom: "abdominal pain", regex: /\babdominal|stomach pain|pet pain\b/i },
  ];
  return patterns.filter((p) => p.regex.test(text)).map((p) => p.symptom);
}

// GET /consultations - List all consultations
router.get("/consultations", async (req, res): Promise<void> => {
  const consultations = await db
    .select()
    .from(consultationsTable)
    .orderBy(desc(consultationsTable.createdAt));
  res.json(consultations);
});

// GET /consultations/stats - Dashboard stats
router.get("/consultations/stats", async (req, res): Promise<void> => {
  const now = new Date();
  const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate());

  const [totalResult, activeResult, completedResult, archivedResult, todayResult] =
    await Promise.all([
      db.select({ count: sql<number>`count(*)::int` }).from(consultationsTable),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(consultationsTable)
        .where(eq(consultationsTable.status, "active")),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(consultationsTable)
        .where(eq(consultationsTable.status, "completed")),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(consultationsTable)
        .where(eq(consultationsTable.status, "archived")),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(consultationsTable)
        .where(gte(consultationsTable.createdAt, startOfDay)),
    ]);

  res.json({
    total: totalResult[0]?.count ?? 0,
    active: activeResult[0]?.count ?? 0,
    completed: completedResult[0]?.count ?? 0,
    archived: archivedResult[0]?.count ?? 0,
    todayCount: todayResult[0]?.count ?? 0,
  });
});

// POST /consultations - Create new consultation
router.post("/consultations", async (req, res): Promise<void> => {
  const parsed = CreateConsultationBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const [consultation] = await db
    .insert(consultationsTable)
    .values({
      patientName: parsed.data.patientName,
      patientId: parsed.data.patientId ?? null,
      status: "active",
    })
    .returning();

  req.log.info({ id: consultation.id }, "Created new consultation");
  res.status(201).json(consultation);
});

// GET /patients/search - Fuzzy patient search by name (for "existing patient?" matching)
router.get("/patients/search", async (req, res): Promise<void> => {
  const { name, patientId } = req.query as { name?: string; patientId?: string };
  if (!name && !patientId) {
    res.status(400).json({ error: "name or patientId query parameter required" });
    return;
  }

  const allConsultations = await db
    .select()
    .from(consultationsTable)
    .orderBy(desc(consultationsTable.createdAt));

  // Collect unique patients from all consultations
  const patientMap = new Map<string, { patientName: string; patientId: string | null; lastVisit: string; visitCount: number }>();
  for (const c of allConsultations) {
    const key = c.patientId ?? c.patientName.toLowerCase().trim();
    if (!patientMap.has(key)) {
      patientMap.set(key, { patientName: c.patientName, patientId: c.patientId, lastVisit: c.createdAt.toISOString(), visitCount: 0 });
    }
    patientMap.get(key)!.visitCount++;
  }

  const allPatients = Array.from(patientMap.values());

  // Simple fuzzy name matching using character overlap
  function similarityScore(a: string, b: string): number {
    const na = a.toLowerCase().trim();
    const nb = b.toLowerCase().trim();
    if (na === nb) return 1.0;
    if (na.includes(nb) || nb.includes(na)) return 0.9;
    // Jaccard similarity on bigrams
    const bigrams = (s: string) => new Set(Array.from({ length: s.length - 1 }, (_, i) => s.slice(i, i + 2)));
    const ba = bigrams(na), bb = bigrams(nb);
    const intersection = [...ba].filter(x => bb.has(x)).length;
    const union = new Set([...ba, ...bb]).size;
    return union === 0 ? 0 : intersection / union;
  }

  let matches = allPatients;
  if (patientId) {
    matches = allPatients.filter(p => p.patientId === patientId);
  } else if (name) {
    matches = allPatients
      .map(p => ({ ...p, score: similarityScore(p.patientName, name) }))
      .filter(p => p.score >= 0.4)
      .sort((a, b) => b.score - a.score)
      .slice(0, 5);
  }

  res.json({ matches, config: { min_confidence_threshold: clinicalConfig.min_confidence_threshold } });
});

// GET /consultations/:id - Get specific consultation
router.get("/consultations/:id", async (req, res): Promise<void> => {
  const params = GetConsultationParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  const [consultation] = await db
    .select()
    .from(consultationsTable)
    .where(eq(consultationsTable.id, params.data.id));

  if (!consultation) {
    res.status(404).json({ error: "Consultation not found" });
    return;
  }

  res.json(consultation);
});

// PATCH /consultations/:id - Update consultation
router.patch("/consultations/:id", async (req, res): Promise<void> => {
  const params = UpdateConsultationParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  const parsed = UpdateConsultationBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const [consultation] = await db
    .update(consultationsTable)
    .set(parsed.data)
    .where(eq(consultationsTable.id, params.data.id))
    .returning();

  if (!consultation) {
    res.status(404).json({ error: "Consultation not found" });
    return;
  }

  res.json(consultation);
});

// DELETE /consultations/:id - Delete consultation
router.delete("/consultations/:id", async (req, res): Promise<void> => {
  const params = DeleteConsultationParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  const [deleted] = await db
    .delete(consultationsTable)
    .where(eq(consultationsTable.id, params.data.id))
    .returning();

  if (!deleted) {
    res.status(404).json({ error: "Consultation not found" });
    return;
  }

  res.sendStatus(204);
});

// POST /consultations/:id/audio-chunk — receive a 5-second audio blob for secondary ASR
router.post("/consultations/:id/audio-chunk", async (req, res): Promise<void> => {
  const params = AudioChunkParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  const useWhisperPipeline = whisperService.isEnabled();
  const enableSecondaryAsr = speechService.isSecondaryAsrEnabled();
  const hasGoogleCreds = speechService.hasGoogleCredentials();
  if (!useWhisperPipeline && (!enableSecondaryAsr || !hasGoogleCreds)) {
    // Secondary ASR not configured — silently accept and ignore the chunk
    res.json({ success: false, reason: "secondary_asr_disabled" });
    return;
  }

  const bodyParsed = AudioChunkBody.safeParse(req.body);
  if (!bodyParsed.success) {
    res.status(400).json({ error: bodyParsed.error.message });
    return;
  }

  const { audioBase64, chunkStartMs, chunkEndMs, chunkSequenceId, retryAttempt } = bodyParsed.data;

  try {
    const chunkOutcome = await ingestionService.ingestAudioChunk({
      consultationId: params.data.id,
      audioBase64,
      chunkStartMs,
      chunkEndMs,
      chunkSequenceId,
      retryAttempt,
    });
    const result = chunkOutcome.result;

    if (result) {
      req.log.info({
        id: params.data.id,
        chunkSequenceId,
        confidence: result.confidence,
        language: result.language,
        chunkMs: `${chunkStartMs}–${chunkEndMs}`,
      }, whisperService.isEnabled() ? "whisper chunk transcribed" : "secondary ASR chunk transcribed");
      res.json({
        success: true,
        text: result.text,
        confidence: result.confidence,
        language: result.language,
        duplicate: chunkOutcome.duplicate,
        missingChunks: chunkOutcome.missingChunks,
        overloaded: chunkOutcome.overloaded ?? false,
        deadLettered: chunkOutcome.deadLettered ?? false,
        retryAfterMs: chunkOutcome.retryAfterMs ?? 0,
        expectedNextSequenceId: chunkOutcome.expectedNextSequenceId,
      });
    } else {
      if (chunkOutcome.overloaded) {
        res.setHeader("Retry-After", String(Math.ceil((chunkOutcome.retryAfterMs ?? 1000) / 1000)));
      }
      res.json({
        success: false,
        reason: chunkOutcome.overloaded
          ? "overloaded"
          : chunkOutcome.deadLettered
            ? "dead_lettered"
          : chunkOutcome.duplicate
            ? "duplicate_chunk"
            : "no_result",
        duplicate: chunkOutcome.duplicate,
        missingChunks: chunkOutcome.missingChunks,
        overloaded: chunkOutcome.overloaded ?? false,
        deadLettered: chunkOutcome.deadLettered ?? false,
        retryAfterMs: chunkOutcome.retryAfterMs ?? 0,
        expectedNextSequenceId: chunkOutcome.expectedNextSequenceId,
      });
    }
  } catch (err) {
    req.log.error({ id: params.data.id, err }, "Secondary ASR failed");
    res.json({ success: false, reason: "error" });
  }
});

// POST /consultations/:id/transcript - Append transcript entry
router.post("/consultations/:id/transcript", async (req, res): Promise<void> => {
  const params = AppendTranscriptParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  const bodyParsed = AppendTranscriptBody.safeParse(req.body);
  if (!bodyParsed.success) {
    res.status(400).json({ error: bodyParsed.error.message });
    return;
  }

  const [existing] = await db
    .select()
    .from(consultationsTable)
    .where(eq(consultationsTable.id, params.data.id));

  if (!existing) {
    res.status(404).json({ error: "Consultation not found" });
    return;
  }

  let transcriptEntries: Array<{ speaker: string; text: string; timestamp: string }> = [];
  if (existing.transcript) {
    try {
      transcriptEntries = JSON.parse(existing.transcript);
    } catch {
      req.log.warn({ id: params.data.id }, "Failed to parse existing transcript, resetting");
    }
  }

  // Fetch custom vocabulary from the DB
  const dbCustomVocab = await db.select().from(customVocabularyTable);
  const customTerms: [string, string][] = dbCustomVocab
    .filter((v) => v.type === "term")
    .map((v) => [v.term, v.replacement]);
  const customAbbrs: [string, string][] = dbCustomVocab
    .filter((v) => v.type === "abbreviation")
    .map((v) => [v.term, v.replacement]);

  // ── Step 1: Secondary ASR alignment (if timing is available) ─────────────────
  const { deepgramStartSec, deepgramEndSec, deepgramConfidence, recordingStartMs } = bodyParsed.data;
  let aligned: Awaited<ReturnType<typeof speechService.mergeTranscriptWithSecondaryAsr>>["aligned"] = null;
  let textForProcessing = bodyParsed.data.text; // default to Deepgram text

  const processed = await processingService.processTranscriptSegment({
    consultationId: params.data.id,
    text: bodyParsed.data.text,
    deepgramStartSec,
    deepgramEndSec,
    deepgramConfidence,
    recordingStartMs,
    customTerms,
    customAbbrs,
  });
  aligned = processed.aligned;
  textForProcessing = processed.textForProcessing;
  const translated = processed.translation;
  const normalization = processed.normalization;
  const translatedText: string | null = translated.translatedText;
  const detectedLanguage: string | null = translated.detectedLanguage;
  const languageConfidence: number | null = translated.languageConfidence;
  const translationResult = translated.translationResult;
  req.log.info({
    id: params.data.id,
    masked_original_text: maskTextForLog(textForProcessing),
    detected_language: translationResult?.detectedLanguage ?? null,
    phonetic_detected: translationResult?.phoneticDetected ?? false,
    segment_detected_languages: translationResult?.detectedLanguages ?? normalization.detectedLanguages,
    segment_language_confidence: translationResult?.segmentLanguageConfidence ?? normalization.detectionConfidence,
    matched_keywords: translationResult?.matchedKeywords ?? [],
    medical_confidence: translationResult?.medicalConfidenceScore ?? 0,
    was_translated: translationResult?.wasTranslated ?? false,
    translation_fallback_used: translated.fallbackUsed ?? false,
    used_secondary_asr: aligned?.usedSecondaryAsr ?? false,
    detected_languages: normalization.detectedLanguages,
    normalized_text_preview: maskTextForLog(normalization.normalizedText),
    llm_normalization_used: normalization.llmInterpretationUsed,
    extracted_symptoms: extractSymptomHints(translatedText ?? normalization.normalizedText),
  }, "translation pipeline result");

  // ── Step 3: Build transcript entry with all fields ────────────────────────────
  const newEntry: Record<string, unknown> = {
    speaker: bodyParsed.data.speaker,
    text: textForProcessing,           // final merged text (best of Deepgram + Google)
    timestamp: bodyParsed.data.timestamp,
  };

  // Multi-source fields
  if (aligned) {
    newEntry.deepgramText = aligned.deepgramText;
    newEntry.secondaryAsrText = aligned.secondaryAsrText;
    newEntry.finalMergedText = aligned.finalMergedText;
    newEntry.usedSecondaryAsr = aligned.usedSecondaryAsr;
    newEntry.deepgramConfidence = aligned.deepgramConfidence;
    if (aligned.secondaryAsrConfidence !== null) newEntry.secondaryAsrConfidence = aligned.secondaryAsrConfidence;
    if (aligned.recognizedLanguage) newEntry.recognizedLanguage = aligned.recognizedLanguage;
    newEntry.deepgramStartSec = aligned.deepgramStartSec;
    newEntry.deepgramEndSec = aligned.deepgramEndSec;
  }

  // Translation fields
  if (detectedLanguage) newEntry.detectedLanguage = detectedLanguage;
  if (languageConfidence !== null) newEntry.languageConfidence = languageConfidence;
  if (translatedText) newEntry.translatedText = translatedText;
  newEntry.detectedLanguages = normalization.detectedLanguages;
  newEntry.normalizedText = normalization.normalizedText;
  newEntry.normalizationSubstitutions = normalization.substitutions;

  transcriptEntries.push(newEntry as { speaker: string; text: string; timestamp: string });

  const [updated] = await db
    .update(consultationsTable)
    .set({ transcript: JSON.stringify(transcriptEntries) })
    .where(eq(consultationsTable.id, params.data.id))
    .returning();

  res.json({
    ...updated,
    translationApplied: !!translatedText,
    detectedLanguage,
    usedSecondaryAsr: aligned?.usedSecondaryAsr ?? false,
    segmentDebug: {
      rawText: bodyParsed.data.text,
      normalizedText: normalization.normalizedText,
      detectedLanguages: normalization.detectedLanguages,
      languageConfidence: normalization.detectionConfidence,
      sourceChosen: aligned?.usedSecondaryAsr ? "google" : "deepgram",
      clinicalInterpretation: translatedText ?? normalization.normalizedText,
    },
  });
});

// POST /consultations/:id/generate-summary - Generate AI medical summary
router.post("/consultations/:id/generate-summary", async (req, res): Promise<void> => {
  const params = GenerateSummaryParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  const [consultation] = await db
    .select()
    .from(consultationsTable)
    .where(eq(consultationsTable.id, params.data.id));

  if (!consultation) {
    res.status(404).json({ error: "Consultation not found" });
    return;
  }

  if (!consultation.transcript) {
    res.status(400).json({ error: "No transcript available to summarize" });
    return;
  }

  let transcriptText = "";
  try {
    const entries = JSON.parse(consultation.transcript) as Array<{
      speaker: string;
      text: string;
      timestamp: string;
      translatedText?: string;
      detectedLanguage?: string;
    }>;
    transcriptText = clinicalService.buildTranscriptText(entries);
  } catch {
    transcriptText = consultation.transcript;
  }

  req.log.info({ id: params.data.id }, "Generating medical summary");

  const summaryContent = await clinicalService.generateSummary(transcriptText);
  if (!summaryContent) {
    res.status(500).json({ error: "Failed to generate summary" });
    return;
  }

  const [updated] = await db
    .update(consultationsTable)
    .set({
      summary: summaryContent,
      status: "completed",
    })
    .where(eq(consultationsTable.id, params.data.id))
    .returning();

  req.log.info({ id: params.data.id }, "Summary generated successfully");
  res.json(updated);
});

// POST /consultations/:id/generate-compliance - Generate AI compliance plan
router.post("/consultations/:id/generate-compliance", async (req, res): Promise<void> => {
  try {
    const params = GenerateComplianceParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: params.error.message });
      return;
    }

    const [consultation] = await db
      .select()
      .from(consultationsTable)
      .where(eq(consultationsTable.id, params.data.id));

    if (!consultation) {
      res.status(404).json({ error: "Consultation not found" });
      return;
    }

    if (!consultation.summary) {
      res.status(400).json({ error: "No summary available. Please generate a summary first." });
      return;
    }

    req.log.info({ id: params.data.id }, "Generating compliance plan");

    // Generate compliance plan and checkpoints
    const { compliancePlan, recoveryCheckpoints } = await complianceService.generateComplianceData(
      consultation.summary,
      consultation.prescriptionDraft
    );

    // Calculate historical compliance score for the patient
    const complianceScore = await complianceService.calculateHistoricalOutcomeScore(
      consultation.patientName,
      consultation.patientId,
      consultation.id
    );

    const [updated] = await db
      .update(consultationsTable)
      .set({
        compliancePlan: JSON.stringify(compliancePlan),
        recoveryCheckpoints: JSON.stringify(recoveryCheckpoints),
        complianceScore,
      })
      .where(eq(consultationsTable.id, params.data.id))
      .returning();

    req.log.info({ id: params.data.id }, "Compliance plan generated successfully");
    res.json(updated);
  } catch (err) {
    req.log.error(err, "Failed to generate compliance plan");
    res.status(500).json({ error: "Failed to generate compliance plan" });
  }
});

// PATCH /consultations/:id/checkpoints - Update recovery checkpoints
router.patch("/consultations/:id/checkpoints", async (req, res): Promise<void> => {
  try {
    const params = UpdateCheckpointsParams.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ error: params.error.message });
      return;
    }

    const body = UpdateCheckpointsBody.safeParse(req.body);
    if (!body.success) {
      res.status(400).json({ error: body.error.message });
      return;
    }

    req.log.info({ id: params.data.id, checkpointId: body.data.checkpointId }, "Updating recovery checkpoint");

    await complianceService.updateCheckpoint(
      params.data.id,
      body.data.checkpointId,
      body.data.completed
    );

    const [updated] = await db
      .select()
      .from(consultationsTable)
      .where(eq(consultationsTable.id, params.data.id));

    if (!updated) {
      res.status(404).json({ error: "Consultation not found" });
      return;
    }

    res.json(updated);
  } catch (err) {
    req.log.error(err, "Failed to update checkpoint");
    res.status(500).json({ error: "Failed to update checkpoint" });
  }
});

// POST /consultations/:id/extract-clinical-entities - Extract structured clinical entities from transcript
router.post("/consultations/:id/extract-clinical-entities", async (req, res): Promise<void> => {
  const id = parseInt(req.params.id, 10);
  if (isNaN(id)) { res.status(400).json({ error: "Invalid id" }); return; }

  const [consultation] = await db.select().from(consultationsTable).where(eq(consultationsTable.id, id));
  if (!consultation) { res.status(404).json({ error: "Consultation not found" }); return; }
  if (!consultation.transcript) { res.status(400).json({ error: "No transcript available" }); return; }

  let entries: Array<{ speaker: string; text: string; timestamp?: string; translatedText?: string; detectedLanguage?: string }> = [];
  try {
    entries = JSON.parse(consultation.transcript) as typeof entries;
  } catch { entries = [{ speaker: "Unknown", text: consultation.transcript }]; }

  const { content, preprocessMeta } = await clinicalService.extractClinicalEntities(entries);
  if (!content) { res.status(500).json({ error: "Extraction failed" }); return; }
  req.log.info(
    { id, transcriptEntries: entries.length, detectedLanguages: preprocessMeta.detectedLanguages },
    "Clinical extraction result ready",
  );

  const [updated] = await db.update(consultationsTable)
    .set({ clinicalEntities: content })
    .where(eq(consultationsTable.id, id))
    .returning();

  res.json({
    ...updated,
    parsedEntities: JSON.parse(content),
    ai_suggestion: true,
    preprocessing: {
      fillersRemoved: preprocessMeta.fillersRemoved,
      multilingualSubstitutions: preprocessMeta.multilingualSubstitutions,
      abbreviationExpansions: preprocessMeta.abbreviationExpansions,
      detectedLanguages: preprocessMeta.detectedLanguages
    }
  });
});

// POST /consultations/:id/generate-prescription - Generate editable prescription draft
router.post("/consultations/:id/generate-prescription", async (req, res): Promise<void> => {
  const id = parseInt(req.params.id, 10);
  if (isNaN(id)) { res.status(400).json({ error: "Invalid id" }); return; }

  const [consultation] = await db.select().from(consultationsTable).where(eq(consultationsTable.id, id));
  if (!consultation) { res.status(404).json({ error: "Consultation not found" }); return; }
  if (!consultation.transcript) { res.status(400).json({ error: "No transcript available" }); return; }

  let context = "";
  try {
    const entries = JSON.parse(consultation.transcript) as Array<{ speaker: string; text: string; translatedText?: string }>;
    context = entries.map(e => `${e.speaker}: ${e.translatedText ?? e.text}`).join("\n");
  } catch { context = consultation.transcript; }

  if (consultation.summary) {
    try {
      const s = JSON.parse(consultation.summary);
      context += `\n\nSummary: ${JSON.stringify(s)}`;
    } catch { /* ignore */ }
  }

  const contentFromService = await clinicalService.generatePrescriptionDraft(context);
  if (!contentFromService) { res.status(500).json({ error: "Generation failed" }); return; }

  const [updated] = await db.update(consultationsTable)
    .set({ prescriptionDraft: contentFromService })
    .where(eq(consultationsTable.id, id))
    .returning();

  res.json({ ...updated, parsedPrescription: JSON.parse(contentFromService) });
});

// PATCH /consultations/:id/prescription - Save edited prescription
router.patch("/consultations/:id/prescription", async (req, res): Promise<void> => {
  const id = parseInt(req.params.id, 10);
  if (isNaN(id)) { res.status(400).json({ error: "Invalid id" }); return; }

  const [updated] = await db.update(consultationsTable)
    .set({ prescriptionDraft: JSON.stringify(req.body) })
    .where(eq(consultationsTable.id, id))
    .returning();

  if (!updated) { res.status(404).json({ error: "Not found" }); return; }
  res.json(updated);
});

// POST /consultations/:id/generate-followup-plan - Generate follow-up plan
router.post("/consultations/:id/generate-followup-plan", async (req, res): Promise<void> => {
  const id = parseInt(req.params.id, 10);
  if (isNaN(id)) { res.status(400).json({ error: "Invalid id" }); return; }

  const [consultation] = await db.select().from(consultationsTable).where(eq(consultationsTable.id, id));
  if (!consultation) { res.status(404).json({ error: "Consultation not found" }); return; }

  let context = "";
  if (consultation.summary) {
    try { context = JSON.stringify(JSON.parse(consultation.summary)); } catch { context = consultation.summary; }
  } else if (consultation.transcript) {
    try {
      const entries = JSON.parse(consultation.transcript) as Array<{ speaker: string; text: string }>;
      context = entries.map(e => `${e.speaker}: ${e.text}`).join("\n");
    } catch { context = consultation.transcript; }
  }

  const content = await clinicalService.generateFollowUpPlan(context);
  if (!content) { res.status(500).json({ error: "Generation failed" }); return; }

  const [updated] = await db.update(consultationsTable)
    .set({ followUpPlan: content })
    .where(eq(consultationsTable.id, id))
    .returning();

  res.json({ ...updated, parsedFollowUpPlan: JSON.parse(content) });
});

// GET /patients/:patientId/timeline - Patient consultation history timeline
router.get("/patients/:patientId/timeline", async (req, res): Promise<void> => {
  const { patientId } = req.params;
  if (!patientId) { res.status(400).json({ error: "patientId required" }); return; }

  const consultations = await db
    .select()
    .from(consultationsTable)
    .where(eq(consultationsTable.patientId, patientId))
    .orderBy(desc(consultationsTable.createdAt));

  const timeline = consultations.map(c => {
    let entities = null, summary = null, prescription = null, followUp = null, compliance = null, checkpoints = null;
    try { if (c.clinicalEntities) entities = JSON.parse(c.clinicalEntities); } catch { /* ignore */ }
    try { if (c.summary) summary = JSON.parse(c.summary); } catch { /* ignore */ }
    try { if (c.prescriptionDraft) prescription = JSON.parse(c.prescriptionDraft); } catch { /* ignore */ }
    try { if (c.followUpPlan) followUp = JSON.parse(c.followUpPlan); } catch { /* ignore */ }
    try { if (c.compliancePlan) compliance = JSON.parse(c.compliancePlan); } catch { /* ignore */ }
    try { if (c.recoveryCheckpoints) checkpoints = JSON.parse(c.recoveryCheckpoints); } catch { /* ignore */ }
    return { 
      ...c, 
      parsedEntities: entities, 
      parsedSummary: summary, 
      parsedPrescription: prescription, 
      parsedFollowUpPlan: followUp,
      parsedCompliancePlan: compliance,
      parsedRecoveryCheckpoints: checkpoints
    };
  });

  res.json({ patientId, patientName: consultations[0]?.patientName ?? patientId, consultations: timeline });
});

// POST /consultations/:id/live-analysis - Live AI clinical analysis of partial transcript
router.post("/consultations/:id/live-analysis", async (req, res): Promise<void> => {
  const id = parseInt(req.params.id, 10);
  if (isNaN(id)) {
    res.status(400).json({ error: "Invalid consultation id" });
    return;
  }

  const { transcriptText } = req.body as { transcriptText?: string };
  if (!transcriptText || transcriptText.trim().length === 0) {
    res.status(400).json({ error: "transcriptText is required" });
    return;
  }

  // Try to enrich transcript with translated versions from DB entries
  let enrichedTranscriptText = transcriptText;
  try {
    const [consultation] = await db.select().from(consultationsTable).where(eq(consultationsTable.id, id));
    if (consultation?.transcript) {
      const storedEntries = JSON.parse(consultation.transcript) as Array<{
        speaker: string; text: string; timestamp?: string; translatedText?: string;
      }>;
      if (storedEntries.some(e => e.translatedText)) {
        enrichedTranscriptText = storedEntries.map(e => `${e.speaker}: ${e.translatedText ?? e.text}`).join("\n");
      }
    }
  } catch { /* fall back to passed text */ }

  const { content, preprocessMeta } = await clinicalService.runLiveAnalysis(enrichedTranscriptText);
  if (!content) {
    res.status(500).json({ error: "Analysis failed" });
    return;
  }
  const parsed = JSON.parse(content) as { symptoms?: Array<{ name?: string } | string> };
  req.log.info(
    {
      id,
      detected_languages: preprocessMeta.detectedLanguages,
      extracted_symptoms: (parsed.symptoms ?? []).map((s) => (typeof s === "string" ? s : s.name ?? "unknown")).slice(0, 8),
    },
    "live segment clinical extraction",
  );

  res.json({
    ...parsed,
    ai_suggestion: true,
    preprocessing: {
      detectedLanguages: preprocessMeta.detectedLanguages,
      fillersRemoved: preprocessMeta.fillersRemoved,
      abbreviationExpansions: preprocessMeta.abbreviationExpansions,
      multilingualSubstitutions: preprocessMeta.multilingualSubstitutions
    }
  });
});

// GET /consultations/:id/deepgram-token - Get Deepgram API key for client-side transcription
router.get("/consultations/:id/deepgram-token", async (req, res): Promise<void> => {
  const params = GetDeepgramTokenParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  const [consultation] = await db
    .select()
    .from(consultationsTable)
    .where(eq(consultationsTable.id, params.data.id));

  if (!consultation) {
    res.status(404).json({ error: "Consultation not found" });
    return;
  }

  const apiKey = process.env.DEEPGRAM_API_KEY;
  const allowRawKey = process.env.ALLOW_RAW_DEEPGRAM_KEY !== "false";
  res.setHeader("Cache-Control", "no-store");
  if (!apiKey) {
    req.log.warn("DEEPGRAM_API_KEY not configured, returning placeholder");
    res.json({
      apiKey: "demo-key-not-configured",
      consultationId: params.data.id,
    });
    return;
  }

  if (!allowRawKey) {
    res.status(503).json({ error: "Deepgram key exposure disabled. Configure ephemeral token flow." });
    return;
  }

  res.json({
    apiKey,
    consultationId: params.data.id,
  });
});

// GET /clinic-settings - Get clinic settings
router.get("/clinic-settings", async (req, res): Promise<void> => {
  try {
    let [settings] = await db.select().from(clinicSettingsTable).limit(1);
    if (!settings) {
      // Create default settings if they do not exist
      [settings] = await db
        .insert(clinicSettingsTable)
        .values({
          doctorName: "Dr. Sharma",
          doctorRegNo: "MCI-12345",
          doctorQualifications: "MBBS, MD (General Medicine)",
          clinicName: "ClinIQ Family Clinic",
          clinicAddress: "123 Healthcare Lane, Bhubaneswar, Odisha",
          clinicContact: "+91 98765 43210",
          clinicTimings: "Mon - Sat: 9:00 AM - 1:00 PM, 5:00 PM - 9:00 PM",
        })
        .returning();
    }
    res.json(settings);
  } catch (err) {
    req.log.error(err, "Failed to get clinic settings");
    res.status(500).json({ error: "Failed to get clinic settings" });
  }
});

// PATCH /clinic-settings - Update clinic settings
router.patch("/clinic-settings", async (req, res): Promise<void> => {
  try {
    let [settings] = await db.select().from(clinicSettingsTable).limit(1);
    if (!settings) {
      [settings] = await db
        .insert(clinicSettingsTable)
        .values(req.body)
        .returning();
    } else {
      [settings] = await db
        .update(clinicSettingsTable)
        .set(req.body)
        .where(eq(clinicSettingsTable.id, settings.id))
        .returning();
    }
    res.json(settings);
  } catch (err) {
    req.log.error(err, "Failed to update clinic settings");
    res.status(500).json({ error: "Failed to update clinic settings" });
  }
});

// GET /custom-vocab - List all custom vocabulary mappings
router.get("/custom-vocab", async (req, res): Promise<void> => {
  try {
    const vocab = await db
      .select()
      .from(customVocabularyTable)
      .orderBy(desc(customVocabularyTable.createdAt));
    res.json(vocab);
  } catch (err) {
    req.log.error(err, "Failed to get custom vocabulary");
    res.status(500).json({ error: "Failed to get custom vocabulary" });
  }
});

// POST /custom-vocab - Create a new custom vocabulary mapping
router.post("/custom-vocab", async (req, res): Promise<void> => {
  try {
    const { term, replacement, type } = req.body;
    if (!term || !replacement) {
      res.status(400).json({ error: "term and replacement are required" });
      return;
    }
    const [vocab] = await db
      .insert(customVocabularyTable)
      .values({
        term: term.trim(),
        replacement: replacement.trim(),
        type: type === "abbreviation" ? "abbreviation" : "term",
      })
      .returning();
    res.status(201).json(vocab);
  } catch (err) {
    req.log.error(err, "Failed to create custom vocabulary mapping");
    res.status(500).json({ error: "Failed to create custom vocabulary mapping" });
  }
});

// DELETE /custom-vocab/:id - Delete a custom vocabulary mapping
router.delete("/custom-vocab/:id", async (req, res): Promise<void> => {
  try {
    const id = parseInt(req.params.id, 10);
    if (isNaN(id)) {
      res.status(400).json({ error: "Invalid ID" });
      return;
    }
    const [deleted] = await db
      .delete(customVocabularyTable)
      .where(eq(customVocabularyTable.id, id))
      .returning();
    if (!deleted) {
      res.status(404).json({ error: "Custom vocabulary mapping not found" });
      return;
    }
    res.sendStatus(204);
  } catch (err) {
    req.log.error(err, "Failed to delete custom vocabulary mapping");
    res.status(500).json({ error: "Failed to delete custom vocabulary mapping" });
  }
});

export default router;
