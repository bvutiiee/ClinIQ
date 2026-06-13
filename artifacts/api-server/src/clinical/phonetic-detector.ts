/**
 * Phonetic Detector — detects romanized Indian medical words in transcript segments.
 * Works alongside the language-detector.ts (does not replace it).
 *
 * Key design rule: ALL matching uses word-boundary regex (\b) to prevent
 * false positives from substring matches (e.g. "ame" inside "Name", "Amazon").
 * Only HIGH-SIGNAL Indic-specific words/phrases are included — no words that
 * commonly appear in English text.
 */

export interface PhoneticDetectionResult {
  isIndic: boolean;
  languageHint: "indic-odia" | "indic-hindi" | "indic-mixed" | "en";
  matchedKeywords: string[];
  medicalConfidenceScore: number;
}

// ── Odia keywords (WORD-BOUNDARY safe, NOT English words) ───────────────────
// Odia verb suffixes — extremely distinctive, never appear in English
const ODIA_VERB_SUFFIXES = [
  "heuchi", "laguchi", "dukhuchu", "barhuchu", "achhi",
  "khuji", "thilu", "kahuchi", "dekhuchi", "heba", "tume",
];

// Odia medical root words — distinctive enough to use standalone
const ODIA_MEDICAL_ROOTS = [
  "jwara", "jvara", "matha", "kasa", "banti", "nirbal", "durbala",
  "tapamana", "saktihina", "thakuchi",
];

// Odia multi-word phrases (safe — specific enough)
const ODIA_MEDICAL_PHRASES = [
  "jwara heuchi", "jwara achhi", "jwara laguchi", "jwara barhuchu",
  "matha dukhuchu", "matha dukhu", "matha re pain", "matha ghuribuchu",
  "pet re jalan", "pet dukhuchu", "pet re dukhu", "pet re gas", "pet phulichi",
  "khansi laguchi", "khasi laguchi", "kasa laguchi", "kasa heuchi",
  "sasa fula heuchi", "sasa asakuchu", "sasa leba kasta",
  "durdara laguchi", "nirbal laguchi", "durbala laguchi", "saktihina laguchi",
  "ulti heuchi", "ulti laguchi", "banti heuchi",
  "chakkar laguchi", "chakkar heuchi", "matha ghumuchi",
  "sujan heuchi", "sujan barhuchu",
  "thanda laguchi",
  "ruchira nahi", "khaibara ichha nahi",
  "gala re dukhu",
  "sugar badhuchi",
  "bp high achhi", "bp kamu",
  "odia", "odisha",
];

// ── Hindi keywords (WORD-BOUNDARY safe, distinctive to Hindi) ───────────────
const HINDI_MEDICAL_ROOTS = [
  "bukhar", "bukhaar", "ghabrahat", "ghabrana", "bechaini",
  "kamjori", "kamzori", "thakaan", "thakan", "durbalta",
  "sardi", "zukam", "jalan", "nahin", "theek", "bahut",
  "dawaa", "dawai",
];

const HINDI_MEDICAL_PHRASES = [
  "sir dard", "sar dard", "sir me dard", "sir mein dard",
  "pet dard", "pet me dard", "pet me jalan", "pet mein dard",
  "tez bukhar", "halka bukhar",
  "gas banta", "gas ki problem", "pet me gas",
  "naak band", "naak beh rahi",
  "ji machlana", "matlana",
  "chakkar aana", "chakkar aa raha", "sir ghoomna",
  "khansi hai", "sardi hai", "bukhar hai",
  "dard ho raha", "dard hai", "takleef hai",
];

// ── English medical vocabulary (for confidence scoring only) ─────────────────
const ENGLISH_MEDICAL_WORDS = new Set([
  "fever", "pain", "headache", "cough", "cold", "vomit", "nausea",
  "dizziness", "weakness", "fatigue", "swelling", "inflammation",
  "breathing", "breathlessness", "anxiety", "acidity", "bloating",
  "diarrhea", "constipation", "blood", "pressure", "sugar", "diabetes",
  "hypertension", "infection", "allergy", "rash", "itching", "burning",
  "discharge", "frequency", "appetite", "weight", "temperature", "throat",
  "chest", "abdomen", "stomach", "back", "knee", "joint",
  "medicine", "tablet", "capsule", "injection", "dose", "treatment",
  "diagnosis", "prescription", "test", "scan", "report",
]);

// ── Word-boundary matcher ────────────────────────────────────────────────────
// For single words: uses \b word boundaries to prevent substring matches.
// For phrases (2+ words): uses simple includes() since multi-word phrases
// are already specific enough.
function matchesInText(text: string, keyword: string): boolean {
  if (keyword.includes(" ")) {
    // Multi-word phrase: safe to use includes
    return text.includes(keyword);
  }
  // Single word: must have word boundary to avoid substring false positives
  // e.g. "ame" should NOT match "Name" or "Amazon"
  const regex = new RegExp(`\\b${keyword}\\b`, "i");
  return regex.test(text);
}

export function detectPhoneticIndic(text: string): PhoneticDetectionResult {
  if (!text || text.trim().length === 0) {
    return { isIndic: false, languageHint: "en", matchedKeywords: [], medicalConfidenceScore: 1.0 };
  }

  const lower = text.toLowerCase().trim();
  const words = lower.split(/\s+/).filter(Boolean);
  const wordCount = words.length || 1;

  const odiaMatched: string[] = [];
  const hindiMatched: string[] = [];

  // Check Odia verb suffixes (word-boundary)
  for (const kw of ODIA_VERB_SUFFIXES) {
    if (matchesInText(lower, kw)) odiaMatched.push(kw);
  }
  // Check Odia roots (word-boundary)
  for (const kw of ODIA_MEDICAL_ROOTS) {
    if (matchesInText(lower, kw)) odiaMatched.push(kw);
  }
  // Check Odia phrases (phrase includes)
  for (const kw of ODIA_MEDICAL_PHRASES) {
    if (lower.includes(kw)) odiaMatched.push(kw);
  }
  // Check Hindi roots (word-boundary)
  for (const kw of HINDI_MEDICAL_ROOTS) {
    if (matchesInText(lower, kw)) hindiMatched.push(kw);
  }
  // Check Hindi phrases
  for (const kw of HINDI_MEDICAL_PHRASES) {
    if (lower.includes(kw)) hindiMatched.push(kw);
  }

  // Medical confidence: fraction of words that are known English medical words
  const englishMedicalCount = words.filter(w => ENGLISH_MEDICAL_WORDS.has(w)).length;
  const medicalConfidenceScore = englishMedicalCount / wordCount;

  const allMatched = [...new Set([...odiaMatched, ...hindiMatched])];
  const isIndic = allMatched.length > 0;

  let languageHint: PhoneticDetectionResult["languageHint"] = "en";
  if (odiaMatched.length > 0 && hindiMatched.length > 0) {
    languageHint = "indic-mixed";
  } else if (odiaMatched.length > 0) {
    languageHint = "indic-odia";
  } else if (hindiMatched.length > 0) {
    languageHint = "indic-hindi";
  }

  return {
    isIndic,
    languageHint,
    matchedKeywords: allMatched.slice(0, 10),
    medicalConfidenceScore,
  };
}

/**
 * Decides whether to translate a segment.
 * ONLY triggers on confirmed non-English detection — NOT on low confidence alone
 * (that was causing false positives on normal English sentences).
 */
export function shouldTranslate(
  isLangDetectorNonEnglish: boolean,
  phoneticResult: PhoneticDetectionResult,
): boolean {
  // Rule 1: language detector confirmed non-English (Unicode script, romanized ratio)
  if (isLangDetectorNonEnglish) return true;
  // Rule 2: phonetic Indic keyword found with word-boundary matching
  if (phoneticResult.isIndic) return true;
  // NOTE: removed the medical confidence rule — was causing false positives
  // on regular English sentences that happened to have low medical vocabulary.
  return false;
}
