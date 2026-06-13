import { detectAudioFormat, ensureCompatibleFormat, speechToText } from "@workspace/integrations-openai-ai-server";
import { logger } from "../lib/logger";

export interface WhisperTranscriptionResult {
  text: string;
  confidence: number;
  language: string;
}

export const whisperService = {
  isEnabled(): boolean {
    return process.env.USE_WHISPER_PIPELINE === "true";
  },

  async transcribeChunk(audioBase64: string): Promise<WhisperTranscriptionResult | null> {
    let detectedFormat = "unknown";
    try {
      const audioBuffer = Buffer.from(audioBase64, "base64");
      detectedFormat = detectAudioFormat(audioBuffer);
      const { buffer, format } = await ensureCompatibleFormat(audioBuffer);
      const transcript = await speechToText(buffer, format);
      if (!transcript || transcript.trim().length === 0) return null;
      return {
        text: transcript.trim(),
        confidence: 0.85,
        language: "multilingual",
      };
    } catch (err) {
      logger.error({ err, detectedFormat }, "Whisper transcription failed");
      return null;
    }
  },
};
