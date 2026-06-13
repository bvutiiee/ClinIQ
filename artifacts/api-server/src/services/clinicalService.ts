import { openai } from "@workspace/integrations-openai-ai-server";
import { preprocessStructuredTranscript, preprocessTranscript } from "../clinical/preprocessor";
import { logger } from "../lib/logger";
import { measureWithBudget } from "../lib/latency";

type TranscriptEntry = {
  speaker: string;
  text: string;
  timestamp?: string;
  translatedText?: string;
};

export const clinicalService = {
  buildTranscriptText(entries: TranscriptEntry[]): string {
    return entries.map((e) => `${e.speaker}: ${e.translatedText ?? e.text}`).join("\n");
  },

  async generateSummary(transcriptText: string): Promise<string> {
    const response = await measureWithBudget(
      logger,
      "clinical_generate_summary",
      Number(process.env.LATENCY_BUDGET_SUMMARY_MS ?? "3500"),
      () =>
        openai.chat.completions.create({
          model: "gpt-5.2",
          max_completion_tokens: 8192,
          messages: [
            {
              role: "system",
              content: `You are a medical assistant AI. Analyze the following doctor-patient conversation transcript and generate a structured medical summary. Return ONLY a valid JSON object with these exact keys:
{
  "symptoms": ["list of symptoms mentioned"],
  "diagnosis": "primary diagnosis or assessment",
  "medicines": ["list of medicines prescribed"],
  "testsRecommended": ["list of tests or investigations recommended"],
  "followUpDate": "follow-up date if mentioned, or null",
  "notes": "any additional clinical notes or observations"
}
Be concise and clinically accurate. If information is not available, use empty arrays or empty strings.`,
            },
            { role: "user", content: `Transcript:\n\n${transcriptText}` },
          ],
          response_format: { type: "json_object" },
        }),
    );
    return response.choices[0]?.message?.content ?? "";
  },

  async extractClinicalEntities(entries: TranscriptEntry[]): Promise<{
    content: string;
    preprocessMeta: ReturnType<typeof preprocessStructuredTranscript>["metadata"];
  }> {
    const entriesForProcessing = entries.map((e) => ({ ...e, text: e.translatedText ?? e.text }));
    const { processedText: transcriptText, metadata: preprocessMeta } = preprocessStructuredTranscript(entriesForProcessing);
    const response = await measureWithBudget(
      logger,
      "clinical_extract_entities",
      Number(process.env.LATENCY_BUDGET_CLINICAL_EXTRACT_MS ?? "2500"),
      () => openai.chat.completions.create({
      model: "gpt-4o-mini",
      max_completion_tokens: 1800,
      messages: [
        {
          role: "system",
          content: `You are an expert clinical data extraction AI for Indian clinical settings. The input transcript may contain multilingual and mixed-language utterances (Hindi, Odia, Bengali, English) and has been preprocessed (filler words removed, multilingual terms normalized to English, medical abbreviations expanded).

ODIA LANGUAGE FALLBACK — if any unrecognized Odia terms remain in the transcript, use these mappings:
- jwara / jvara / jwara heuchi / jwara laguchi / jwara achhi = fever
- matha dukhuchu / matha dukhu / matha re pain = headache
- pet re pain heuchi / pet dukhuchu / pet re dukhu = abdominal pain
- khansi laguchi / khasi laguchi = cough
- thanda laguchi / mote thanda laguchi = chills
- sasa fula heuchi / sasa asakuchu = breathlessness
- durdara laguchi / nirbal laguchi / durbala laguchi = weakness
- ulti heuchi / ulti laguchi / banti heuchi = vomiting
- chakkar laguchi / chakkar heuchi = dizziness
- sujan heuchi / sujan achhi = swelling
- ruchira nahi / khaibara ichha nahi = loss of appetite
- gala re dukhu / throat re infection laguchi = sore throat
- Odia verb suffixes: heuchi = is present, laguchi = experiencing, dukhuchu = aching, barhuchu = increasing, achhi = is there

EXTRACTION RULES:
1. Extract all symptoms with duration, severity, body part
2. For each symptom/entity, provide the sourceSnippet — the exact phrase from the transcript that led to this extraction
3. Identify vitals and flag abnormal values
4. Flag any clinical risk signals (very high BP, high fever, chest pain, breathlessness at rest, uncontrolled sugar)
5. Assign a confidence score (0.0–1.0) based on clarity and completeness
6. DO NOT provide a final diagnosis. Provide possible condition category only as a suggestion.
7. Add disclaimer: this is AI-assisted decision support only. Doctor has final authority.

HALLUCINATION GUARDRAILS:
- Only extract what is explicitly mentioned
- Do not infer or assume symptoms not stated
- Mark low confidence if transcript is ambiguous
- Prioritize clinical meaning over literal translation when mixed-language phrases appear

Return ONLY a JSON object:
{
  "symptoms": [{"name": "symptom in English", "duration": "if mentioned", "severity": "mild/moderate/severe", "bodyPart": "area", "originalTerm": "original phrase if normalized", "sourceSnippet": "exact quote from transcript", "confidence": 0.0}],
  "vitals": [{"name": "vital sign", "value": "reading", "isAbnormal": true, "sourceSnippet": "exact quote"}],
  "medicationsDiscussed": [{"name": "medicine", "sourceSnippet": "exact quote"}],
  "testsDiscussed": [{"name": "test", "sourceSnippet": "exact quote"}],
  "allergies": ["allergies mentioned"],
  "chiefComplaint": "main reason for visit in one sentence",
  "languagesMixed": ["languages detected in original conversation"],
  "riskSignals": [{"signal": "description", "severity": "low/medium/high", "action": "suggested action"}],
  "possibleConditionCategory": "broad category only (e.g. 'respiratory infection') — NOT a diagnosis",
  "confidenceScore": 0.0,
  "extractionNotes": "data quality notes",
  "ai_suggestion": true
}
Use empty arrays if not found.`,
        },
        {
          role: "user",
          content: `Preprocessed transcript (${preprocessMeta.detectedLanguages.join(", ")} detected):\n\n${transcriptText}${preprocessMeta.abbreviationExpansions.length > 0 ? `\n\nAbbreviations expanded: ${preprocessMeta.abbreviationExpansions.join(", ")}` : ""}`,
        },
      ],
      response_format: { type: "json_object" },
    }),
    );
    const content = response.choices[0]?.message?.content ?? "";
    logger.info(
      {
        transcriptEntries: entries.length,
        detectedLanguages: preprocessMeta.detectedLanguages,
        extracted: Boolean(content),
      },
      "Clinical extraction completed",
    );
    return { content, preprocessMeta };
  },

  async runLiveAnalysis(transcriptText: string) {
    const preprocessMeta = preprocessTranscript(transcriptText);
    const processedText = preprocessMeta.text;
    const response = await measureWithBudget(
      logger,
      "clinical_live_analysis",
      Number(process.env.LATENCY_BUDGET_LIVE_ANALYSIS_MS ?? "1200"),
      () => openai.chat.completions.create({
      model: "gpt-4o-mini",
      max_completion_tokens: 1024,
      messages: [
        {
          role: "system",
          content: `You are a real-time clinical intelligence assistant for Indian doctors. The transcript can contain mixed-language clinical speech (Hindi, Odia, Bengali, English) and has been preprocessed: filler words removed and multilingual terms normalized and medical abbreviations expanded.

ODIA LANGUAGE FALLBACK — if any unrecognized Odia terms remain, use this reference:
- jwara / jvara / jwara heuchi / jwara laguchi = fever
- matha dukhuchu / matha dukhu = headache
- pet re pain heuchi / pet dukhuchu = abdominal pain
- khansi laguchi / khasi laguchi = cough
- thanda laguchi / thanda thanda laguchi = chills
- sasa fula heuchi / sasa asakuchu = breathlessness
- durdara laguchi / nirbal laguchi = weakness
- ulti heuchi / banti heuchi = vomiting
- chakkar laguchi = dizziness
- sujan heuchi = swelling
- gala re dukhu = sore throat
- heuchi = is happening/present, laguchi = experiencing, dukhuchu = aching, barhuchu = increasing

REASONING STEPS:
1. Identify all symptoms mentioned — output in English
2. For each symptom and vital, include sourceSnippet (the exact phrase from input that identifies it)
3. Identify possible condition category from symptom cluster (NOT a diagnosis)
4. Note abnormal vitals
5. Flag immediate risk signals (high BP, high fever, chest pain, breathlessness, uncontrolled sugar)
6. Generate 3-5 high-value "Suggested Questions" that the doctor should ask the patient next based on symptoms already mentioned, but not yet fully detailed (e.g. if patient has fever, suggest asking about chills, duration, cough).
7. Generate "Safety Warnings" for any critical concerns, drug-drug contraindications, or immediate emergency risks (e.g. "Peptic ulcer risk: avoid prescribing NSAIDs if patient reports epigastric burning").

GUARDRAILS:
- Only extract what is explicitly mentioned
- Mark "ai_suggestion: true" to indicate this is decision support, not a diagnosis
- Keep assessment labeled as preliminary only
- Prioritize intended clinical meaning over literal token translation

Return ONLY a JSON object:
{
  "symptoms": [{"name": "English symptom name", "sourceSnippet": "exact phrase"}],
  "vitals": [{"label": "Vital name", "value": "Reading", "isAbnormal": false, "sourceSnippet": "exact phrase"}],
  "medicines": ["medicines mentioned"],
  "keywords": ["up to 6 key medical terms"],
  "preliminaryAssessment": "1-2 sentence clinical impression — possible condition category only, NOT a diagnosis",
  "riskSignals": [{"signal": "concern", "severity": "low/medium/high"}],
  "suggestedTests": ["tests worth considering"],
  "suggestedQuestions": ["specific clinical questions the doctor should ask next"],
  "safetyWarnings": ["critical safety warnings or contraindication alerts"],
  "confidenceScore": 0.0,
  "ai_suggestion": true
}
Use empty arrays if not enough info yet.`,
        },
        {
          role: "user",
          content: `Partial transcript (${preprocessMeta.detectedLanguages.join(", ")} detected):\n\n${processedText}${preprocessMeta.abbreviationExpansions.length > 0 ? `\n\nAbbreviations expanded: ${preprocessMeta.abbreviationExpansions.join(", ")}` : ""}`,
        },
      ],
      response_format: { type: "json_object" },
    }),
    );

    return {
      content: response.choices[0]?.message?.content ?? "",
      preprocessMeta,
    };
  },

  async generatePrescriptionDraft(context: string): Promise<string> {
    const response = await openai.chat.completions.create({
      model: "gpt-4o-mini",
      max_completion_tokens: 1024,
      messages: [
        {
          role: "system",
          content: `You are a clinical prescription assistant. Based on the consultation, generate a structured prescription draft that the doctor can review and edit. Return ONLY a JSON object:
{
  "patientName": "name",
  "date": "today's date YYYY-MM-DD",
  "diagnosis": "confirmed diagnosis",
  "medicines": [
    {
      "id": "unique short id like m1",
      "name": "medicine name",
      "dosage": "e.g. 500mg",
      "frequency": "e.g. twice daily",
      "duration": "e.g. 5 days",
      "instructions": "e.g. after meals"
    }
  ],
  "generalInstructions": ["rest", "hydration instructions etc"],
  "doctorNote": "any special note for patient"
}
IMPORTANT: This is a draft for doctor review. Include only what was explicitly discussed. Use empty arrays if not applicable.`,
        },
        { role: "user", content: `Consultation context:\n\n${context}` },
      ],
      response_format: { type: "json_object" },
    });
    return response.choices[0]?.message?.content ?? "";
  },

  async generateFollowUpPlan(context: string): Promise<string> {
    const response = await openai.chat.completions.create({
      model: "gpt-4o-mini",
      max_completion_tokens: 512,
      messages: [
        {
          role: "system",
          content: `You are a clinical follow-up planner for Indian healthcare settings. Apply structured clinical reasoning:

STEP 1 — Assess condition severity and stability from the consultation data.
STEP 2 — Determine appropriate follow-up interval based on diagnosis and treatment plan.
STEP 3 — Identify red flag symptoms the patient must watch for.
STEP 4 — Recommend any tests to be done before the next visit.
STEP 5 — Suggest practical lifestyle instructions suited to the Indian context (diet, activity, restrictions).
STEP 6 — Assign urgency level based on clinical risk.

Return ONLY a JSON object:
{
  "recommendedInterval": "e.g. 7 days",
  "followUpDate": "YYYY-MM-DD date (calculate from today)",
  "reasonForFollowUp": "clear clinical reason",
  "watchForSymptoms": ["specific warning signs requiring immediate medical attention"],
  "testsBeforeNextVisit": ["tests to complete before next visit"],
  "lifestyleInstructions": ["specific, practical lifestyle advice"],
  "urgency": "routine / urgent / emergency",
  "urgencyReason": "brief explanation of urgency decision",
  "confidenceScore": 0.0
}
Today's date: ${new Date().toISOString().split("T")[0]}`,
        },
        { role: "user", content: `Consultation context:\n\n${context}` },
      ],
      response_format: { type: "json_object" },
    });
    return response.choices[0]?.message?.content ?? "";
  },
};
