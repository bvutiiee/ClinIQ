import { speechService } from "./speechService";
import { translationService } from "./translationService";
import { normalizeClinicalSegment } from "../clinical/clinical-normalizer";

interface ProcessTranscriptInput {
  consultationId: number;
  text: string;
  deepgramStartSec?: number;
  deepgramEndSec?: number;
  deepgramConfidence?: number;
  recordingStartMs?: number;
  customTerms?: [string, string][];
  customAbbrs?: [string, string][];
}

export const processingService = {
  async processTranscriptSegment(input: ProcessTranscriptInput) {
    const mergeResult = await speechService.mergeTranscriptWithSecondaryAsr({
      consultationId: input.consultationId,
      text: input.text,
      deepgramStartSec: input.deepgramStartSec,
      deepgramEndSec: input.deepgramEndSec,
      deepgramConfidence: input.deepgramConfidence,
      recordingStartMs: input.recordingStartMs,
    });

    const normalization = await normalizeClinicalSegment(mergeResult.textForProcessing, input.customTerms);
    const translation = await translationService.translateForTranscript(normalization.normalizedText);
    return {
      aligned: mergeResult.aligned,
      textForProcessing: normalization.normalizedText,
      translation,
      normalization,
    };
  },
};
