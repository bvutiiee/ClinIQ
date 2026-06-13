import { readFileSync } from "fs";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const clinicalDir = __dirname;

// ── Load config files ────────────────────────────────────────────────────────

interface ClinicalConfig {
  enable_multilingual: boolean;
  enable_abbreviation_mapping: boolean;
  enable_filler_removal: boolean;
  min_confidence_threshold: number;
  filler_words: string[];
  supported_languages: string[];
}

interface TermsDictionary {
  [category: string]: { [term: string]: string };
}

interface AbbreviationMap {
  [abbr: string]: string;
}

function loadJson<T>(filename: string): T {
  try {
    return JSON.parse(readFileSync(resolve(clinicalDir, filename), "utf-8")) as T;
  } catch (e) {
    console.warn(`[preprocessor] Could not load ${filename}:`, e);
    return {} as T;
  }
}

export const clinicalConfig: ClinicalConfig = loadJson<ClinicalConfig>("config.json");
const termsDictionary: TermsDictionary = loadJson<TermsDictionary>("terms-dictionary.json");
const abbreviationsRaw: AbbreviationMap = loadJson<AbbreviationMap>("abbreviations.json");

// Build flat term lookup (longest match first for greedy replacement)
const termLookup: [string, string][] = [];
for (const category of Object.values(termsDictionary)) {
  if (typeof category !== "object" || category === null) continue;
  for (const [term, normalized] of Object.entries(category)) {
    if (term.startsWith("_")) continue;
    termLookup.push([term.toLowerCase(), normalized]);
  }
}
// Sort by length descending for greedy longest-match first
termLookup.sort((a, b) => b[0].length - a[0].length);

// Build abbreviation lookup (whole-word match)
const abbreviationLookup: [string, string][] = Object.entries(abbreviationsRaw)
  .filter(([k]) => !k.startsWith("_"))
  .sort((a, b) => b[0].length - a[0].length);

// ── Filler word removal ───────────────────────────────────────────────────────

/**
 * Removes common conversational filler words from transcript text.
 * Only removes standalone filler tokens, preserves medical content.
 */
export function removeFillersFromText(text: string): string {
  if (!clinicalConfig.enable_filler_removal) return text;

  let result = text;
  for (const filler of clinicalConfig.filler_words) {
    // Match filler as a standalone word/phrase, case-insensitive
    const escaped = filler.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const pattern = new RegExp(`(?<![\\w])${escaped}(?![\\w])`, "gi");
    result = result.replace(pattern, "").replace(/\s{2,}/g, " ").trim();
  }
  return result;
}

// ── Multilingual normalization ────────────────────────────────────────────────

/**
 * Normalizes multilingual (Hindi, Odia, Hinglish) medical terms to English equivalents.
 * Uses longest-match-first greedy strategy.
 * Returns both the normalized text and a mapping of substitutions made.
 */
export function normalizeMultilingualTerms(
  text: string,
  customTerms?: [string, string][]
): { normalized: string; substitutions: { original: string; replaced: string }[] } {
  if (!clinicalConfig.enable_multilingual) return { normalized: text, substitutions: [] };

  let result = text;
  const substitutions: { original: string; replaced: string }[] = [];

  // Merge static terms with dynamic custom terms (longest match first)
  const combinedTerms = customTerms && customTerms.length > 0 
    ? [...customTerms, ...termLookup].sort((a, b) => b[0].length - a[0].length)
    : termLookup;

  for (const [term, replacement] of combinedTerms) {
    const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const pattern = new RegExp(`(?<![\\w])${escaped}(?![\\w])`, "gi");
    if (pattern.test(result)) {
      result = result.replace(pattern, replacement);
      substitutions.push({ original: term, replaced: replacement });
    }
  }

  return { normalized: result, substitutions };
}

// ── Medical abbreviation expansion ───────────────────────────────────────────

/**
 * Expands known medical abbreviations in transcript text.
 * Uses whole-word matching to avoid partial replacements.
 * Preserves original abbreviation in parentheses: "BP (blood pressure)"
 */
export function expandAbbreviations(
  text: string,
  customAbbrs?: [string, string][]
): { expanded: string; expansions: string[] } {
  if (!clinicalConfig.enable_abbreviation_mapping) return { expanded: text, expansions: [] };

  let result = text;
  const expansions: string[] = [];

  // Merge static abbreviations with dynamic custom abbreviations (longest match first)
  const combinedAbbrs = customAbbrs && customAbbrs.length > 0
    ? [...customAbbrs, ...abbreviationLookup].sort((a, b) => b[0].length - a[0].length)
    : abbreviationLookup;

  for (const [abbr, fullForm] of combinedAbbrs) {
    const escaped = abbr.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const pattern = new RegExp(`\\b${escaped}\\b`, "g");
    if (pattern.test(result)) {
      result = result.replace(pattern, `${abbr} (${fullForm})`);
      expansions.push(`${abbr} → ${fullForm}`);
    }
  }

  return { expanded: result, expansions };
}

// ── Full preprocessing pipeline ───────────────────────────────────────────────

export interface PreprocessedTranscript {
  /** Final preprocessed text ready for AI extraction */
  text: string;
  /** Filler words were removed */
  fillersRemoved: boolean;
  /** Regional/multilingual terms that were normalized */
  multilingualSubstitutions: { original: string; replaced: string }[];
  /** Abbreviations that were expanded */
  abbreviationExpansions: string[];
  /** Detected languages based on substitutions */
  detectedLanguages: string[];
}

/**
 * Full preprocessing pipeline:
 * 1. Remove filler words
 * 2. Normalize multilingual medical terms (Hindi, Odia, Hinglish)
 * 3. Expand medical abbreviations
 */
export function preprocessTranscript(
  rawText: string,
  customTerms?: [string, string][],
  customAbbrs?: [string, string][]
): PreprocessedTranscript {
  // Step 1: Filler removal
  const denoised = removeFillersFromText(rawText);
  const fillersRemoved = denoised !== rawText;

  // Step 2: Multilingual normalization
  const { normalized, substitutions } = normalizeMultilingualTerms(denoised, customTerms);

  // Step 3: Abbreviation expansion
  const { expanded, expansions } = expandAbbreviations(normalized, customAbbrs);

  // Detect languages from substitutions
  const detectedLanguages: string[] = ["English"];
  const hindiTerms = Object.keys(termsDictionary.hindi || {});
  const odiaTerms = Object.keys(termsDictionary.odia || {});
  const hinglishTerms = Object.keys(termsDictionary.hinglish || {});
  const subOriginals = substitutions.map(s => s.original);

  if (subOriginals.some(s => hindiTerms.includes(s))) detectedLanguages.push("Hindi");
  if (subOriginals.some(s => odiaTerms.includes(s))) detectedLanguages.push("Odia");
  if (subOriginals.some(s => hinglishTerms.includes(s))) detectedLanguages.push("Hinglish");

  // Dynamic user-added terms count as "Custom Vocab"
  const customOriginals = (customTerms || []).map(t => t[0].toLowerCase());
  if (subOriginals.some(s => customOriginals.includes(s.toLowerCase()))) {
    detectedLanguages.push("Custom Vocab");
  }

  return {
    text: expanded,
    fillersRemoved,
    multilingualSubstitutions: substitutions,
    abbreviationExpansions: expansions,
    detectedLanguages: [...new Set(detectedLanguages)]
  };
}

/**
 * Preprocess a structured transcript array (Speaker: text entries).
 * Applies the full pipeline to each entry's text field.
 */
export function preprocessStructuredTranscript(
  entries: Array<{ speaker: string; text: string; timestamp?: string }>,
  customTerms?: [string, string][],
  customAbbrs?: [string, string][]
): { processedText: string; metadata: PreprocessedTranscript } {
  const rawText = entries.map(e => `${e.speaker}: ${e.text}`).join("\n");
  const metadata = preprocessTranscript(rawText, customTerms, customAbbrs);
  return { processedText: metadata.text, metadata };
}
