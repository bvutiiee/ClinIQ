/**
 * Secondary ASR Module — Google Cloud Speech-to-Text (or-IN)
 *
 * Runs in parallel with Deepgram. Deepgram provides speaker diarization;
 * Google STT provides higher-accuracy Odia (or-IN) transcription.
 * Results are merged by the transcript-aligner.
 *
 * Audio format: WebM/Opus as produced by browser MediaRecorder.
 * Config flag:  enable_secondary_asr in clinical/config.json
 * Credential:   GOOGLE_SERVICE_ACCOUNT_JSON environment secret (preferred)
 *               GOOGLE_CLOUD_API_KEY fallback (legacy)
 */

import crypto from "crypto";

export interface GoogleSttWord {
  word: string;
  startSec: number;
  endSec: number;
  confidence: number;
}

export interface SecondaryAsrResult {
  text: string;
  confidence: number;
  chunkStartMs: number;
  chunkEndMs: number;
  language: string;
  words: GoogleSttWord[];
  fromCache: boolean;
}

export interface GoogleSttConfig {
  language: string;
  alternativeLanguages?: string[];
}

const GOOGLE_STT_ENDPOINT = "https://speech.googleapis.com/v1/speech:recognize";
const GOOGLE_TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";
const GOOGLE_STT_SCOPE = "https://www.googleapis.com/auth/cloud-platform";

/** Cached OAuth2 access token from service account */
let cachedToken: { value: string; expiresAt: number } | null = null;

interface ServiceAccountKey {
  client_email: string;
  private_key: string;
  private_key_id: string;
}

/**
 * Parse the service account JSON from the environment variable.
 */
function getServiceAccount(): ServiceAccountKey | null {
  const raw = process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
  if (!raw) return null;
  try {
    return JSON.parse(raw) as ServiceAccountKey;
  } catch {
    console.error("[secondary-asr] Failed to parse GOOGLE_SERVICE_ACCOUNT_JSON");
    return null;
  }
}

/**
 * Build and sign a JWT for Google OAuth2 service account auth (RS256).
 */
function buildJwt(sa: ServiceAccountKey): string {
  const now = Math.floor(Date.now() / 1000);
  const header = Buffer.from(JSON.stringify({ alg: "RS256", typ: "JWT" })).toString("base64url");
  const payload = Buffer.from(JSON.stringify({
    iss: sa.client_email,
    scope: GOOGLE_STT_SCOPE,
    aud: GOOGLE_TOKEN_ENDPOINT,
    iat: now,
    exp: now + 3600,
  })).toString("base64url");

  const signingInput = `${header}.${payload}`;
  const sign = crypto.createSign("RSA-SHA256");
  sign.update(signingInput);
  const signature = sign.sign(sa.private_key, "base64url");

  return `${signingInput}.${signature}`;
}

/**
 * Exchange a signed JWT for a short-lived OAuth2 Bearer access token.
 * Caches the token until 5 minutes before expiry.
 */
async function getAccessToken(): Promise<string | null> {
  if (cachedToken && cachedToken.expiresAt > Date.now() + 5 * 60 * 1000) {
    return cachedToken.value;
  }

  const sa = getServiceAccount();
  if (!sa) return null;

  try {
    const jwt = buildJwt(sa);
    const res = await fetch(GOOGLE_TOKEN_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
        assertion: jwt,
      }),
    });

    if (!res.ok) {
      const err = await res.text();
      console.error("[secondary-asr] Token exchange failed:", res.status, err.slice(0, 200));
      return null;
    }

    const data = await res.json() as { access_token: string; expires_in: number };
    cachedToken = {
      value: data.access_token,
      expiresAt: Date.now() + data.expires_in * 1000,
    };
    console.log("[secondary-asr] Service account token obtained successfully");
    return cachedToken.value;
  } catch (err) {
    console.error("[secondary-asr] Token exchange error:", err instanceof Error ? err.message : err);
    return null;
  }
}

/**
 * Send a base64-encoded WebM/Opus audio blob to Google Cloud STT.
 * Returns a SecondaryAsrResult or null on error.
 */
export async function transcribeWithGoogle(
  audioBase64: string,
  chunkStartMs: number,
  chunkEndMs: number,
  config: GoogleSttConfig = { language: "or-IN", alternativeLanguages: ["hi-IN", "en-IN"] },
): Promise<SecondaryAsrResult | null> {
  // Prefer service account over API key
  const accessToken = await getAccessToken();
  const apiKey = process.env.GOOGLE_CLOUD_API_KEY;

  if (!accessToken && !apiKey) {
    console.warn("[secondary-asr] No Google credentials found — skipping secondary ASR");
    return null;
  }

  const url = accessToken
    ? GOOGLE_STT_ENDPOINT
    : `${GOOGLE_STT_ENDPOINT}?key=${apiKey}`;

  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (accessToken) headers["Authorization"] = `Bearer ${accessToken}`;

  // Google STT: "latest_long" and "latest_short" are NOT supported for or-IN (Odia).
  // Only "default" and "phone_call" models are available for Odia.
  // For other languages (hi-IN, en-IN) we can use "latest_long" for better accuracy.
  const isOdiaLang = config.language === "or-IN";
  const sttModel = isOdiaLang ? "default" : "latest_long";

  const body = {
    config: {
      encoding: "WEBM_OPUS",
      sampleRateHertz: 48000,
      audioChannelCount: 1,
      languageCode: config.language,
      alternativeLanguageCodes: config.alternativeLanguages ?? [],
      enableWordTimeOffsets: true,
      enableWordConfidence: true,
      enableAutomaticPunctuation: true,
      model: sttModel,
    },
    audio: { content: audioBase64 },
  };

  try {
    const response = await fetch(url, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    });

    if (!response.ok) {
      const errorText = await response.text();
      console.error("[secondary-asr] Google STT API error:", response.status, errorText.slice(0, 300));
      // If token expired mid-session, clear cache so next call re-fetches
      if (response.status === 401) cachedToken = null;
      return null;
    }

    const data = await response.json() as {
      results?: Array<{
        alternatives?: Array<{
          transcript?: string;
          confidence?: number;
          words?: Array<{
            word?: string;
            startTime?: string;
            endTime?: string;
            confidence?: number;
          }>;
        }>;
        languageCode?: string;
      }>;
    };

    if (!data.results || data.results.length === 0) {
      console.log("[secondary-asr] No results returned by Google STT (silence or unrecognised audio)");
      return null;
    }

    const topResult = data.results[0];
    const topAlt = topResult?.alternatives?.[0];
    if (!topAlt?.transcript) return null;

    const words: GoogleSttWord[] = (topAlt.words ?? []).map(w => ({
      word: w.word ?? "",
      startSec: parseGoogleDuration(w.startTime),
      endSec: parseGoogleDuration(w.endTime),
      confidence: w.confidence ?? topAlt.confidence ?? 0,
    }));

    const result: SecondaryAsrResult = {
      text: topAlt.transcript,
      confidence: topAlt.confidence ?? 0,
      chunkStartMs,
      chunkEndMs,
      language: topResult.languageCode ?? config.language,
      words,
      fromCache: false,
    };

    console.log("[secondary-asr] Google STT result:", JSON.stringify({
      text: result.text.slice(0, 80),
      confidence: result.confidence,
      language: result.language,
      chunkMs: `${chunkStartMs}–${chunkEndMs}`,
    }));

    return result;
  } catch (err) {
    console.error("[secondary-asr] Request failed:", err instanceof Error ? err.message : err);
    return null;
  }
}

/**
 * Parse Google STT duration strings like "1.200s" → seconds as number.
 */
function parseGoogleDuration(duration?: string): number {
  if (!duration) return 0;
  const match = duration.match(/^(\d+(?:\.\d+)?)s?$/);
  return match ? parseFloat(match[1]) : 0;
}
