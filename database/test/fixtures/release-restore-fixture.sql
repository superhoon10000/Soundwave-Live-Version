-- Synthetic records only; run after existing catalog seed in the disposable source.
BEGIN;
DO $$ BEGIN
  IF current_database() <> 'soundwave_release_source_test' THEN
    RAISE EXCEPTION 'Wrong database for release rehearsal fixture';
  END IF;
END $$;
-- Deliberately unusable password hashes: these accounts are not login accounts.
INSERT INTO users (id, username, password_hash, role, created_at) VALUES
 (9900601, 'restore_fixture_a', 'disabled-synthetic-fixture', 'user', '2026-12-03T00:00:00Z'),
 (9900602, 'restore_fixture_b', 'disabled-synthetic-fixture', 'user', '2026-12-03T00:00:00Z');
INSERT INTO user_preferences (user_id, audio_quality_preference) VALUES (9900601, 'high');
INSERT INTO favorites (user_id, track_id, created_at) VALUES
 (9900601, 3001, '2026-12-03T01:00:00Z'),
 (9900601, 3002, '2026-12-03T02:00:00Z'),
 (9900602, 3002, '2026-12-03T03:00:00Z');
INSERT INTO playback_events (id, client_event_id, user_id, track_id, event_type, occurred_at, received_at) VALUES
 (9900701, '00000000-0000-4000-8000-000000000001', 9900601, 3001, 'play', '2026-12-03T01:00:00Z', '2026-12-03T01:00:01Z'),
 (9900702, '00000000-0000-4000-8000-000000000002', 9900601, 3001, 'play', '2026-12-03T02:00:00Z', '2026-12-03T02:00:01Z'),
 (9900703, '00000000-0000-4000-8000-000000000003', 9900601, 3002, 'play', '2026-12-03T03:00:00Z', '2026-12-03T03:00:01Z'),
 (9900704, '00000000-0000-4000-8000-000000000004', 9900602, 3002, 'play', '2026-12-03T04:00:00Z', '2026-12-03T04:00:01Z');
-- Explicit fixture IDs do not automatically advance identity sequences.
SELECT setval(pg_get_serial_sequence('users', 'id'), (SELECT max(id) FROM users));
SELECT setval(pg_get_serial_sequence('playback_events', 'id'), (SELECT max(id) FROM playback_events));
-- Stabilize catalog timestamps for independent fixture runs.
UPDATE artists SET created_at = '2026-12-03T00:00:00Z';
UPDATE albums SET created_at = '2026-12-03T00:00:00Z';
UPDATE tracks SET created_at = '2026-12-03T00:00:00Z';
COMMIT;
