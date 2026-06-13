/**
 * Language Detector — per transcript segment language detection.
 * Uses Unicode script ranges + romanized word heuristics.
 * No external API required.
 */

export interface LanguageDetectionResult {
  language: string;
  confidence: number;
  isNonEnglish: boolean;
  scriptType: "devanagari" | "odia" | "latin" | "mixed";
}

export interface SegmentLanguageDetection {
  text: string;
  detected_languages: string[];
  confidence: number;
  language_scores: Array<{ language: string; score: number }>;
}

// Devanagari Unicode block (Hindi, Marathi, Sanskrit)
const DEVANAGARI_RANGE = /[\u0900-\u097F]/;
// Odia (Oriya) Unicode block
const ODIA_RANGE = /[\u0B00-\u0B7F]/;
// Bengali Unicode block
const BENGALI_RANGE = /[\u0980-\u09FF]/;

// Romanized Hindi words — only words that cannot be confused with English
// Removed: "the", "tha", "thi", "se", "ko", "ka", "ki", "ke", "ho" (too generic/short)
const HINDI_ROMANIZED_WORDS = new Set([
  "nahin", "haan", "accha", "theek", "bahut", "thoda", "zyada", "phir",
  "raha", "rahi", "rahe",
  "bukhaar", "bukhar", "dawai", "dawaa",
  "paani", "khana", "neend", "seena",
  "khansi", "thanda", "garmi", "takleef",
  "kamzori", "kamjori", "bhookh", "pyaas", "ulti",
  "jalan", "sardi", "zukam", "ghabrahat", "bechaini", "thakaan", "thakan",
  "durbalta", "ghabrahat",
]);

// Romanized Odia words — only high-signal Odia-specific words
// Removed: "ame" (matches "Name"), "pet" (English word), "gas" (English word),
//          "aasi", "mora", "tuma", "apana", "saha", "nahi" (too generic)
const ODIA_ROMANIZED_WORDS = new Set([
  "heuchi", "laguchi", "dukhuchu", "achhi", "barhuchu", "khuji", "thilu",
  "jwara", "jvara", "matha", "khansi", "khasi", "kasa",
  "sasa", "chakkar", "sujan", "ulti", "banti", "nirbal", "durbala",
  "ruchira", "khaibara", "kahuchi", "dekhuchi", "tume", "heba",
  "odia", "odisha", "bhubaneswar", "cuttack",
  "durdara", "saktihina", "thakuchi", "tapamana",
]);

// Mixed language / Hinglish markers
const HINGLISH_PATTERNS = [
  /\b(i am|i have|i feel|my|the|is|are|was)\b.*\b(hai|hain|tha|ho)\b/i,
  /\b(hai|hain|ho)\b.*\b(is|are|was|have)\b/i,
];

function countScriptChars(text: string, pattern: RegExp): number {
  return (text.match(new RegExp(pattern.source, "g")) || []).length;
}

function countRomanizedMatches(words: string[], wordSet: Set<string>): number {
  return words.filter(w => wordSet.has(w.toLowerCase())).length;
}

export function detectLanguage(text: string): LanguageDetectionResult {
  const segment = detectLanguagesForSegment(text);
  const primary = segment.detected_languages[0] ?? "en";
  const nonEnglish = segment.detected_languages.some((l) => l !== "en");
  if (!text || text.trim().length === 0) {
    return { language: "en", confidence: 1.0, isNonEnglish: false, scriptType: "latin" };
  }

  const totalChars = text.replace(/\s/g, "").length || 1;
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  const wordCount = words.length || 1;

  // Count Unicode script characters
  const devanagariCount = countScriptChars(text, DEVANAGARI_RANGE);
  const odiaCount = countScriptChars(text, ODIA_RANGE);
  const bengaliCount = countScriptChars(text, BENGALI_RANGE);
  const scriptType: LanguageDetectionResult["scriptType"] =
    devanagariCount > 0 && odiaCount > 0
      ? "mixed"
      : devanagariCount > 0
        ? "devanagari"
        : odiaCount > 0
          ? "odia"
          : (devanagariCount > 0 || odiaCount > 0 || bengaliCount > 0)
            ? "mixed"
            : "latin";

  return {
    language: primary,
    confidence: segment.confidence,
    isNonEnglish: nonEnglish,
    scriptType,
  };
}

export function detectLanguagesForSegment(text: string): SegmentLanguageDetection {
  if (!text || text.trim().length === 0) {
    return {
      text,
      detected_languages: ["en"],
      confidence: 1,
      language_scores: [{ language: "en", score: 1 }],
    };
  }

  const totalChars = text.replace(/\s/g, "").length || 1;
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  const wordCount = words.length || 1;

  const devanagariCount = countScriptChars(text, DEVANAGARI_RANGE);
  const odiaCount = countScriptChars(text, ODIA_RANGE);
  const bengaliCount = countScriptChars(text, BENGALI_RANGE);

  const scores: Record<string, number> = {
    en: 0.25,
    hi: 0,
    or: 0,
    bn: 0,
  };

  if (devanagariCount > 0) scores.hi += Math.min(0.95, devanagariCount / totalChars + 0.45);
  if (odiaCount > 0) scores.or += Math.min(0.95, odiaCount / totalChars + 0.45);
  if (bengaliCount > 0) scores.bn += Math.min(0.95, bengaliCount / totalChars + 0.45);

  const odiaMatches = countRomanizedMatches(words, ODIA_ROMANIZED_WORDS);
  const hindiMatches = countRomanizedMatches(words, HINDI_ROMANIZED_WORDS);
  const odiaRomanizedRatio = odiaMatches / wordCount;
  const hindiRomanizedRatio = hindiMatches / wordCount;

  if (odiaRomanizedRatio > 0.12) scores.or += Math.min(0.5, odiaRomanizedRatio + 0.15);
  if (hindiRomanizedRatio > 0.12) scores.hi += Math.min(0.5, hindiRomanizedRatio + 0.15);
  if (HINGLISH_PATTERNS.some((p) => p.test(text))) {
    scores.hi += 0.12;
    scores.en += 0.12;
  }

  // Lower English confidence when non-latin scripts dominate.
  if (devanagariCount + odiaCount + bengaliCount > totalChars * 0.3) scores.en = 0.1;

  const languageScores = Object.entries(scores)
    .map(([language, score]) => ({ language, score: Number(score.toFixed(4)) }))
    .filter((x) => x.score >= 0.12)
    .sort((a, b) => b.score - a.score);

  const detected = languageScores.length > 0 ? languageScores.map((s) => s.language) : ["en"];
  const topScore = languageScores[0]?.score ?? 0.9;
  const confidence = Math.min(0.98, Math.max(0.45, topScore));

  return {
    text,
    detected_languages: detected,
    confidence,
    language_scores: languageScores.length > 0 ? languageScores : [{ language: "en", score: 0.9 }],
  };
}

export function getLanguageLabel(code: string): string {
  const labels: Record<string, string> = {
    "en": "English",
    "hi": "Hindi",
    "bn": "Bengali",
    "hi-latn": "Romanized Hindi",
    "hi-latn-mixed": "Hinglish",
    "or": "Odia",
    "or-latn": "Romanized Odia",
    "mixed": "Mixed",
  };
  return labels[code] ?? code;
}
