/**
 * Translation Module — conditionally translates non-English transcript segments.
 * Uses GPT for medically-aware, contextual translation (already integrated).
 *
 * Translation trigger logic (combined):
 *   1. Language detector flags non-English (Unicode script, romanized ratio)
 *   2. OR phonetic Indic medical keywords detected (even a single keyword)
 *   3. OR low English medical vocabulary confidence
 *
 * To swap to Google Translate API:
 *   Replace translateWithGPT() with a call to the Google Translate API
 *   using the GOOGLE_TRANSLATE_API_KEY secret.
 */

import { openai } from "@workspace/integrations-openai-ai-server";
import { detectLanguage, detectLanguagesForSegment, getLanguageLabel, type LanguageDetectionResult } from "./language-detector.js";
import { detectPhoneticIndic, shouldTranslate, type PhoneticDetectionResult } from "./phonetic-detector.js";

export interface TranslationResult {
  originalText: string;
  translatedText: string | null;
  detectedLanguage: string;
  languageLabel: string;
  languageConfidence: number;
  wasTranslated: boolean;
  phoneticDetected: boolean;
  matchedKeywords: string[];
  medicalConfidenceScore: number;
  detectedLanguages: string[];
  segmentLanguageConfidence: number;
}

// Segment-level cache to avoid re-translating identical text within a process lifetime
const translationCache = new Map<string, string>();

async function translateWithGPT(text: string, fromLanguage: string, targetLanguage = "en"): Promise<string> {
  const cacheKey = `${fromLanguage}::${text}`;
  const cached = translationCache.get(cacheKey);
  if (cached) return cached;

  try {
    const response = await openai.chat.completions.create({
      model: "gpt-4o-mini",
      max_completion_tokens: 300,
      messages: [
        {
          role: "system",
          content: `You are a multilingual medical interpreter for Indian clinical conversations.

STRICT OUTPUT RULE: Output ONLY the final sentence. No explanations, no comments, no "the text is already English", no meta-text. Just the sentence.

If the input is already clear English → return it EXACTLY as-is, unchanged.
If the input contains Odia, Hindi, or mixed language → translate it to natural clinical English.

ODIA/HINDI TRANSLATION EXAMPLES:
"mote jwara achhi" → "I have fever"
"pet re jalan heuchi" → "I have acidity / burning in my stomach"
"matha dukhuchu" → "I have a headache"
"thoda ghabrahat laguchi" → "I feel a little anxious"
"sugar badhuchi" → "My blood sugar is rising"
"BP high achhi" → "My blood pressure is high"
"sasa fula heuchi" → "I am feeling breathless"
"kasa laguchi" → "I have a cough"
"ulti heuchi" → "I am vomiting"
"chakkar laguchi" → "I feel dizzy"
"nirbal laguchi" → "I feel weak"
"bukhar hai" → "I have fever"
"sir dard hai" → "I have a headache"
"pet me dard" → "I have stomach pain"

RULES:
- Keep medicine names, numbers, and proper nouns as-is
- Translate naturally, not word-for-word
- Output ONLY the resulting sentence — nothing else`,
        },
        {
          role: "user",
          content: text,
        },
      ],
    });

    const translated = response.choices[0]?.message?.content?.trim() ?? text;
    translationCache.set(cacheKey, translated);
    return translated;
  } catch {
    return text;
  }
}

export async function translateSegment(
  text: string,
  targetLanguage = "en",
  enableTranslation = true
): Promise<TranslationResult> {
  // Run both detectors in parallel
  const langDetection: LanguageDetectionResult = detectLanguage(text);
  const segmentDetection = detectLanguagesForSegment(text);
  const phoneticResult: PhoneticDetectionResult = detectPhoneticIndic(text);

  // Determine effective language code (phonetic detection refines if lang detector says "en")
  let effectiveLanguage = langDetection.language;
  if (effectiveLanguage === "en" && phoneticResult.isIndic) {
    effectiveLanguage = phoneticResult.languageHint === "indic-odia" ? "or-latn"
      : phoneticResult.languageHint === "indic-hindi" ? "hi-latn"
      : "mixed";
  }

  const result: TranslationResult = {
    originalText: text,
    translatedText: null,
    detectedLanguage: effectiveLanguage,
    languageLabel: getLanguageLabel(effectiveLanguage),
    languageConfidence: langDetection.confidence,
    wasTranslated: false,
    phoneticDetected: phoneticResult.isIndic,
    matchedKeywords: phoneticResult.matchedKeywords,
    medicalConfidenceScore: phoneticResult.medicalConfidenceScore,
    detectedLanguages: segmentDetection.detected_languages,
    segmentLanguageConfidence: segmentDetection.confidence,
  };

  // ── Debug log ──────────────────────────────────────────────────────────────
  console.log("[translator] segment:", JSON.stringify({
    original_text: text.slice(0, 80),
    lang_detector: langDetection.language,
    lang_detector_non_english: langDetection.isNonEnglish,
    phonetic_detected: phoneticResult.isIndic,
    matched_keywords: phoneticResult.matchedKeywords,
    medical_confidence: phoneticResult.medicalConfidenceScore.toFixed(2),
    effective_language: effectiveLanguage,
  }));

  if (!enableTranslation) {
    return result;
  }

  // Skip very short single-word fragments
  if (text.trim().split(/\s+/).length < 2) {
    return result;
  }

  // ── Translation trigger: combined logic ────────────────────────────────────
  const triggerTranslation = shouldTranslate(langDetection.isNonEnglish, phoneticResult);

  if (!triggerTranslation) {
    console.log("[translator] skipped — no Indic markers detected");
    return result;
  }

  console.log("[translator] triggering translation for:", effectiveLanguage, "| phonetic:", phoneticResult.isIndic, "| keywords:", phoneticResult.matchedKeywords);

  const translated = await translateWithGPT(text, effectiveLanguage, targetLanguage);

  console.log("[translator] translated_text:", translated.slice(0, 80));

  // Don't mark as translated if GPT returned the same text (already English)
  if (translated.trim().toLowerCase() !== text.trim().toLowerCase()) {
    result.translatedText = translated;
    result.wasTranslated = true;
  }

  return result;
}

export { detectLanguage, getLanguageLabel, detectPhoneticIndic };
