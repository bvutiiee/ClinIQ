import { clinicalConfig } from "../clinical/preprocessor";
import { translateSegment } from "../clinical/translator";
import { logger } from "../lib/logger";
import { measureWithBudget } from "../lib/latency";
import { incrementMetric } from "../lib/metrics";

export const translationService = {
  isEnabled(): boolean {
    return (clinicalConfig as unknown as Record<string, unknown>)["enable_translation_layer"] !== false;
  },

  getTargetLanguage(): string {
    return ((clinicalConfig as unknown as Record<string, unknown>)["translate_target_language"] as string) ?? "en";
  },

  async translateForTranscript(textForProcessing: string) {
    if (!this.isEnabled()) {
      return {
        translatedText: null as string | null,
        detectedLanguage: null as string | null,
        languageConfidence: null as number | null,
        translationResult: null as Awaited<ReturnType<typeof translateSegment>> | null,
        fallbackUsed: false,
      };
    }

    logger.info(
      { targetLanguage: this.getTargetLanguage(), inputChars: textForProcessing.length },
      "Translation triggered for transcript segment",
    );
    try {
      const translationResult = await measureWithBudget(
        logger,
        "translation_segment",
        Number(process.env.LATENCY_BUDGET_TRANSLATION_MS ?? "1200"),
        () => translateSegment(textForProcessing, this.getTargetLanguage(), true),
      );
      return {
        translatedText: translationResult.wasTranslated ? translationResult.translatedText : null,
        detectedLanguage: translationResult.detectedLanguage,
        languageConfidence: translationResult.languageConfidence,
        translationResult,
        fallbackUsed: false,
      };
    } catch (err) {
      incrementMetric("translation_fallback_count");
      incrementMetric("translation_failure_count");
      logger.warn(
        { err, targetLanguage: this.getTargetLanguage() },
        "Translation failed, using original transcript text",
      );
      return {
        translatedText: null as string | null,
        detectedLanguage: null as string | null,
        languageConfidence: null as number | null,
        translationResult: null as Awaited<ReturnType<typeof translateSegment>> | null,
        fallbackUsed: true,
      };
    }
  },
};
