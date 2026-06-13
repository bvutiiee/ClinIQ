-- Load test integrity checks for chunk state machine.
-- Run with: psql "$DATABASE_URL" -f scripts/load-tests/validate-state-machine.sql

\echo '== Invalid transition edges =='
SELECT old_state, new_state, COUNT(*) AS count
FROM chunk_state_transitions
WHERE NOT (
  (old_state = 'RECEIVED' AND new_state IN ('PROCESSED', 'RETRIED', 'MISSING', 'EXPIRED', 'DEAD')) OR
  (old_state = 'PROCESSED' AND new_state IN ('RETRIED', 'MERGED', 'EXPIRED', 'DEAD')) OR
  (old_state = 'RETRIED' AND new_state IN ('PROCESSED', 'MERGED', 'EXPIRED', 'DEAD')) OR
  (old_state = 'MISSING' AND new_state IN ('RETRIED', 'EXPIRED', 'DEAD')) OR
  (old_state = 'MERGED' AND new_state IN ('EXPIRED')) OR
  (old_state = 'EXPIRED' AND FALSE) OR
  (old_state = 'DEAD' AND FALSE)
)
GROUP BY old_state, new_state;

\echo '== Duplicate MERGED per consultation+sequence =='
SELECT consultation_id, chunk_sequence_id, COUNT(*) AS merged_count
FROM chunk_state_transitions
WHERE new_state = 'MERGED'
GROUP BY consultation_id, chunk_sequence_id
HAVING COUNT(*) > 1
ORDER BY merged_count DESC;

\echo '== Orphan/stuck states older than 10 minutes =='
SELECT state, COUNT(*) AS count
FROM secondary_asr_chunks
WHERE state IN ('RECEIVED', 'RETRIED', 'MISSING')
  AND state_updated_at < NOW() - INTERVAL '10 minutes'
GROUP BY state;

\echo '== Dead-letter ratio =='
SELECT
  (SELECT COUNT(*) FROM secondary_asr_chunks WHERE state = 'DEAD')::float
  / NULLIF((SELECT COUNT(*) FROM secondary_asr_chunks), 0) AS dead_letter_ratio;
