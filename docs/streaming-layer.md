# ClinIQ Streaming Layer (Current + Refactor Target)

## Real-Time Flow

1. Browser opens **WebSocket** to Deepgram for low-latency streaming transcript.
2. Browser also records 5-second chunks and sends them to backend over **REST** (`POST /consultations/:id/audio-chunk`) for Google STT fallback.
3. Backend stores Google chunk results in a **shared persistent buffer** (`secondary_asr_chunks` table).
4. Each Deepgram transcript segment arrives over REST (`POST /consultations/:id/transcript`) with segment timing.
5. Backend performs **alignment** by querying overlapping Google chunks and selecting the best text by confidence.
6. Final merged text flows to translation and then clinical extraction logic.

## Reliability Controls

- **Chunk sequence IDs:** each 5s chunk includes `chunkSequenceId` and `retryAttempt`.
- **Ordering guarantees:** backend tracks latest sequence per consultation and treats lower sequence IDs as duplicates.
- **Retry logic:** frontend retries failed chunk upload up to 3 attempts with short exponential backoff and request timeout.
- **Missing chunk timeout:** backend logs warning for gaps in sequence IDs and for chunk timestamp gaps > 15s.
- **Server acknowledgement:** backend returns `expectedNextSequenceId` so client can resynchronize.

## Interface Boundaries

- **WebSocket boundary (external):** Browser <-> Deepgram (audio stream, diarized text stream).
- **REST boundary (external):**
  - Browser -> API for chunk uploads (`/audio-chunk`)
  - Browser -> API for merged transcript segment commits (`/transcript`)
- **Internal event pipeline (in-process, explicit sequence):**
  - `speechService.mergeTranscriptWithSecondaryAsr`
  - `translationService.translateForTranscript`
  - `clinicalService.*` methods

## Alignment Timing Rules

- Deepgram provides `deepgramStartSec/deepgramEndSec` relative to recording start.
- Google chunks are stored as epoch millisecond windows (`chunkStartMs/chunkEndMs`).
- Alignment converts Deepgram times to absolute epoch ms using `recordingStartMs`.
- Overlap formula: `chunkStartMs < deepgramAbsEndMs && chunkEndMs > deepgramAbsStartMs`.

## Why This Reduces Risk

- Removes process-local state; multiple API instances now share the same chunk buffer in Postgres.
- Preserves existing UX behavior (Deepgram live + Google fallback).
- Keeps implementation simple (no queue system yet) while unlocking horizontal scaling.

## DB Alignment and Cleanup

- Indexes:
  - `(consultation_id, chunk_start_ms, chunk_end_ms)` for overlap query
  - `(consultation_id, chunk_sequence_id)` for sequence ordering checks
- Query optimization:
  - overlap filter on timestamp ranges + confidence-ordered window (`LIMIT 25`)
- Cleanup strategy:
  - periodic cleanup job removes chunks older than configurable TTL (`SECONDARY_ASR_CHUNK_TTL_HOURS`)
  - closed consultations are proactively cleaned up
