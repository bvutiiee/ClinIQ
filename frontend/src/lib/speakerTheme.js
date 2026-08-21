// Deterministic per-speaker color palette (Organic & Earthy compatible).
// Speaker index → HSL color set.
export const SPEAKER_PALETTE = [
  { name: "forest",    ring: "hsl(163 38% 18%)", soft: "hsl(163 30% 92%)", text: "hsl(163 38% 18%)" },
  { name: "slate-blue",ring: "hsl(200 40% 38%)", soft: "hsl(200 40% 93%)", text: "hsl(200 45% 22%)" },
  { name: "amber",     ring: "hsl(35 65% 42%)",  soft: "hsl(35 65% 94%)",  text: "hsl(30 55% 28%)" },
  { name: "plum",      ring: "hsl(270 30% 42%)", soft: "hsl(270 35% 94%)", text: "hsl(270 40% 28%)" },
  { name: "olive",     ring: "hsl(85 30% 32%)",  soft: "hsl(85 30% 92%)",  text: "hsl(85 35% 22%)" },
  { name: "rose",      ring: "hsl(345 45% 45%)", soft: "hsl(345 45% 95%)", text: "hsl(345 45% 30%)" },
  { name: "teal-deep", ring: "hsl(180 30% 28%)", soft: "hsl(180 30% 92%)", text: "hsl(180 35% 20%)" },
  { name: "brick",     ring: "hsl(10 45% 45%)",  soft: "hsl(10 45% 94%)",  text: "hsl(10 45% 30%)" },
];

export function speakerIndexFromId(id) {
  // id is like "sp_1", "sp_2"…
  if (!id) return 0;
  const m = /(\d+)$/.exec(id);
  const n = m ? parseInt(m[1], 10) : 1;
  return (n - 1) % SPEAKER_PALETTE.length;
}

export function speakerTheme(id) {
  return SPEAKER_PALETTE[speakerIndexFromId(id)];
}

// Language code → display name (Indian regional + common)
const LANG_MAP = {
  en: "English", hi: "Hindi", ta: "Tamil", te: "Telugu", bn: "Bengali",
  mr: "Marathi", ml: "Malayalam", kn: "Kannada", gu: "Gujarati", pa: "Punjabi",
  ur: "Urdu", or: "Odia", as: "Assamese", ne: "Nepali", si: "Sinhala",
  es: "Spanish", fr: "French", de: "German", zh: "Chinese", ja: "Japanese",
  ar: "Arabic", ru: "Russian", pt: "Portuguese", it: "Italian",
};
export function langName(code) {
  if (!code) return null;
  return LANG_MAP[code.toLowerCase()] || code.toUpperCase();
}
