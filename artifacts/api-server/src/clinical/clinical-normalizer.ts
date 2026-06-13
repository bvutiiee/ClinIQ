import { openai } from "@workspace/integrations-openai-ai-server";
import { detectLanguagesForSegment } from "./language-detector";
import { normalizeMultilingualTerms } from "./preprocessor";

const PHONETIC_NORMALIZATION: Array<{ terms: string[]; normalized: string }> = [
  { terms: ["jwara", "jor", "bukhar", "bukhaar", "jvara"], normalized: "fever" },
  { terms: ["matha dukhuchu", "sir dard", "head pain"], normalized: "headache" },
  { terms: ["pet re jalan", "acidity", "pet me jalan"], normalized: "epigastric burning/acidity" },
  { terms: ["khansi", "khasi", "kasa", "cough"], normalized: "cough" },
  { terms: ["sasa fula", "breathlessness", "saans"], normalized: "breathlessness" },
  { terms: ["chakkar", "ghabrahat", "dizziness"], normalized: "dizziness" },
];

export interface NormalizationResult {
  rawText: string;
  normalizedText: string;
  detectedLanguages: string[];
  detectionConfidence: number;
  substitutions: Array<{ original: string; replaced: string }>;
  llmInterpretationUsed: boolean;
}

function applyPhoneticDictionary(text: string): { text: string; substitutions: Array<{ original: string; replaced: string }> } {
  let result = text;
  const substitutions: Array<{ original: string; replaced: string }> = [];
  for (const entry of PHONETIC_NORMALIZATION) {
    for (const term of entry.terms) {
      const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const regex = new RegExp(`(?<![\\w])${escaped}(?![\\w])`, "gi");
      if (regex.test(result)) {
        result = result.replace(regex, entry.normalized);
        substitutions.push({ original: term, replaced: entry.normalized });
      }
    }
  }
  return { text: result, substitutions };
}

async function llmInterpretRegionalMeaning(text: string, detectedLanguages: string[]): Promise<string> {
  const response = await openai.chat.completions.create({
    model: "gpt-4o-mini",
    max_completion_tokens: 250,
    messages: [
      {
        role: "system",
        content:
          "Normalize multilingual clinical utterances to concise clinical English while preserving medical meaning. Handle Hindi/Odia/Bengali/English mixed sentences. Output only the normalized sentence.",
      },
      {
        role: "user",
        content: `Detected languages: ${detectedLanguages.join(", ")}\nRaw text: ${text}`,
      },
    ],
  });
  return response.choices[0]?.message?.content?.trim() || text;
}

export async function normalizeClinicalSegment(
  rawText: string,
  customTerms?: [string, string][]
): Promise<NormalizationResult> {
  const detection = detectLanguagesForSegment(rawText);
  const dictNormalized = normalizeMultilingualTerms(rawText, customTerms);
  const phoneticNormalized = applyPhoneticDictionary(dictNormalized.normalized);

  let llmInterpretationUsed = false;
  let finalText = phoneticNormalized.text;
  const mixed = detection.detected_languages.length > 1;
  if (mixed || detection.detected_languages.some((l) => l !== "en")) {
    try {
      finalText = await llmInterpretRegionalMeaning(phoneticNormalized.text, detection.detected_languages);
      llmInterpretationUsed = true;
    } catch {
      llmInterpretationUsed = false;
    }
  }

  return {
    rawText,
    normalizedText: finalText,
    detectedLanguages: detection.detected_languages,
    detectionConfidence: detection.confidence,
    substitutions: [...dictNormalized.substitutions, ...phoneticNormalized.substitutions],
    llmInterpretationUsed,
  };
}
