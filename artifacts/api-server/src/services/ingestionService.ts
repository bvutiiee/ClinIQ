import { speechService } from "./speechService";

interface IngestAudioChunkInput {
  consultationId: number;
  audioBase64: string;
  chunkStartMs: number;
  chunkEndMs: number;
  chunkSequenceId: number;
  retryAttempt: number;
}

export const ingestionService = {
  async ingestAudioChunk(input: IngestAudioChunkInput) {
    // Fast-path ingestion: validate/load-shed/idempotency and persist minimal state,
    // then let speechService handle provider call + result persistence.
    return speechService.processAudioChunk(input);
  },
};
