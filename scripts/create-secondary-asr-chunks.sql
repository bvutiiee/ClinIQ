CREATE TABLE IF NOT EXISTS secondary_asr_chunks (
  id SERIAL PRIMARY KEY,
  consultation_id INTEGER NOT NULL,
  chunk_start_ms BIGINT NOT NULL,
  chunk_end_ms BIGINT NOT NULL,
  chunk_sequence_id INTEGER NOT NULL,
  retry_attempt INTEGER NOT NULL DEFAULT 0,
  state TEXT NOT NULL DEFAULT 'RECEIVED',
  state_version INTEGER NOT NULL DEFAULT 0,
  text TEXT NOT NULL,
  confidence REAL NOT NULL,
  language TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  state_updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE secondary_asr_chunks
  ADD COLUMN IF NOT EXISTS chunk_sequence_id INTEGER NOT NULL DEFAULT 0;

ALTER TABLE secondary_asr_chunks
  ADD COLUMN IF NOT EXISTS retry_attempt INTEGER NOT NULL DEFAULT 0;
ALTER TABLE secondary_asr_chunks
  ADD COLUMN IF NOT EXISTS state TEXT NOT NULL DEFAULT 'RECEIVED';
ALTER TABLE secondary_asr_chunks
  ADD COLUMN IF NOT EXISTS state_updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
ALTER TABLE secondary_asr_chunks
  ADD COLUMN IF NOT EXISTS state_version INTEGER NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS secondary_asr_chunks_consultation_idx
  ON secondary_asr_chunks (consultation_id);

CREATE INDEX IF NOT EXISTS secondary_asr_chunks_consultation_time_idx
  ON secondary_asr_chunks (consultation_id, chunk_start_ms, chunk_end_ms);

CREATE INDEX IF NOT EXISTS secondary_asr_chunks_consultation_sequence_idx
  ON secondary_asr_chunks (consultation_id, chunk_sequence_id);
CREATE UNIQUE INDEX IF NOT EXISTS secondary_asr_chunks_consultation_sequence_unique_idx
  ON secondary_asr_chunks (consultation_id, chunk_sequence_id);

CREATE TABLE IF NOT EXISTS chunk_state_transitions (
  id SERIAL PRIMARY KEY,
  consultation_id INTEGER NOT NULL,
  chunk_sequence_id INTEGER NOT NULL,
  old_state TEXT NOT NULL,
  new_state TEXT NOT NULL,
  reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS chunk_state_transitions_consultation_chunk_idx
  ON chunk_state_transitions (consultation_id, chunk_sequence_id, created_at);

CREATE TABLE IF NOT EXISTS system_metrics_counters (
  metric_key TEXT PRIMARY KEY,
  metric_value BIGINT NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS secondary_asr_chunks_consultation_created_at_idx
  ON secondary_asr_chunks (consultation_id, created_at);
