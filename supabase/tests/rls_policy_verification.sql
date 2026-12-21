-- =============================================================================
-- fitnessVision — Row Level Security (RLS) & Hardening Verification (STEP 7.3.1)
--
-- Run against a real PostgreSQL / Supabase instance after applying BOTH:
--   1. supabase/migrations/202612210001_initial_auth_and_workout_schema.sql
--   2. supabase/migrations/202612210002_security_hardening_triggers_and_constraints.sql
--
-- Example:
--   psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/rls_policy_verification.sql
--
-- Executes inside a rolled-back transaction so zero test fixtures remain.
-- =============================================================================

BEGIN;

INSERT INTO auth.users (id, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, aud, role)
VALUES
  ('11111111-1111-4111-8111-111111111111', 'user-a@test.fitnessvision.local', 'hash', now(), '{}', '{}', 'authenticated', 'authenticated'),
  ('22222222-2222-4222-8222-222222222222', 'user-b@test.fitnessvision.local', 'hash', now(), '{}', '{}', 'authenticated', 'authenticated')
ON CONFLICT (id) DO NOTHING;

-- -----------------------------------------------------------------------------
-- 1. User A: insert own records & verify read access
-- -----------------------------------------------------------------------------
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', true);

INSERT INTO public.profiles (user_id, local_profile_id, display_name, onboarding_status, onboarding_step_index, client_created_at_ms, client_updated_at_ms)
VALUES ('11111111-1111-4111-8111-111111111111', 'local_a', 'Alice', 'COMPLETED', 5, 1000, 1000);

INSERT INTO public.user_preferences (user_id, fitness_goal, experience_level, available_equipment, preferred_duration_min, preferred_training_days)
VALUES ('11111111-1111-4111-8111-111111111111', 'BUILD_MUSCLE', 'INTERMEDIATE', 'DUMBBELLS', 20, ARRAY['MON','WED','FRI']);

INSERT INTO public.workout_sessions (
  id, user_id, client_workout_id, name, status, started_at_ms, finished_at_ms, saved_at_ms, total_reps
) VALUES (
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  '11111111-1111-4111-8111-111111111111',
  'workout_a_1',
  'Full Body A',
  'COMPLETED',
  1000,
  2000,
  2000,
  30
);

INSERT INTO public.workout_exercise_sets (
  user_id, workout_session_id, client_set_id, exercise_instance_id, exercise_id, set_number, status, target_reps, actual_reps
) VALUES (
  '11111111-1111-4111-8111-111111111111',
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  'set_a_1',
  'inst_1',
  'squat',
  1,
  'COMPLETED',
  10,
  10
);

-- Verify User A cannot mutate ownership to User B
DO $$
BEGIN
  BEGIN
    UPDATE public.profiles
       SET user_id = '22222222-2222-4222-8222-222222222222'
     WHERE user_id = '11111111-1111-4111-8111-111111111111';
    RAISE EXCEPTION 'SECURITY VIOLATION: User A mutated profile ownership';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;
END $$;

-- Verify tombstone immutability: soft-delete workout_a_1, then attempt stale UPSERT
UPDATE public.workout_sessions
   SET deleted_at = timezone('utc', now())
 WHERE id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

INSERT INTO public.workout_sessions (
  user_id, client_workout_id, name, status, started_at_ms, finished_at_ms, saved_at_ms, total_reps, deleted_at
) VALUES (
  '11111111-1111-4111-8111-111111111111',
  'workout_a_1',
  'Stale Resurrected Name',
  'COMPLETED',
  1000,
  2000,
  2000,
  99,
  NULL
)
ON CONFLICT (user_id, client_workout_id)
DO UPDATE SET name = EXCLUDED.name, deleted_at = EXCLUDED.deleted_at;

DO $$
DECLARE
  ws_deleted_at timestamptz;
  ws_name text;
BEGIN
  SELECT deleted_at, name INTO ws_deleted_at, ws_name
    FROM public.workout_sessions
   WHERE id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  IF ws_deleted_at IS NULL OR ws_name <> 'Full Body A' THEN
    RAISE EXCEPTION 'TOMBSTONE VIOLATION: Stale UPSERT resurrected deleted workout';
  END IF;
END $$;

-- -----------------------------------------------------------------------------
-- 2. User B: MUST see 0 rows of User A and fail cross-user writes / FK links
-- -----------------------------------------------------------------------------
SELECT set_config('request.jwt.claim.sub', '22222222-2222-4222-8222-222222222222', true);

DO $$
DECLARE
  updated_count integer;
  deleted_count integer;
BEGIN
  IF (SELECT count(*) FROM public.profiles) <> 0 THEN
    RAISE EXCEPTION 'RLS VIOLATION: User B can read User A profiles';
  END IF;
  IF (SELECT count(*) FROM public.user_preferences) <> 0 THEN
    RAISE EXCEPTION 'RLS VIOLATION: User B can read User A preferences';
  END IF;
  IF (SELECT count(*) FROM public.workout_sessions) <> 0 THEN
    RAISE EXCEPTION 'RLS VIOLATION: User B can read User A workout_sessions';
  END IF;
  IF (SELECT count(*) FROM public.workout_exercise_sets) <> 0 THEN
    RAISE EXCEPTION 'RLS VIOLATION: User B can read User A workout_exercise_sets';
  END IF;

  UPDATE public.profiles SET display_name = 'Hacked' WHERE user_id = '11111111-1111-4111-8111-111111111111';
  GET DIAGNOSTICS updated_count = ROW_COUNT;
  IF updated_count <> 0 THEN
    RAISE EXCEPTION 'RLS VIOLATION: User B updated User A profile';
  END IF;

  DELETE FROM public.workout_sessions WHERE id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  GET DIAGNOSTICS deleted_count = ROW_COUNT;
  IF deleted_count <> 0 THEN
    RAISE EXCEPTION 'RLS VIOLATION: User B deleted User A workout_sessions';
  END IF;

  BEGIN
    INSERT INTO public.workout_exercise_sets (
      user_id, workout_session_id, client_set_id, exercise_instance_id, exercise_id, set_number, status
    ) VALUES (
      '22222222-2222-4222-8222-222222222222',
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      'set_b_forged',
      'inst_1',
      'squat',
      1,
      'COMPLETED'
    );
    RAISE EXCEPTION 'RLS VIOLATION: User B inserted set into User A workout_session';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;
END $$;

-- -----------------------------------------------------------------------------
-- 3. Unauthenticated anon role: MUST be denied all access
-- -----------------------------------------------------------------------------
RESET ROLE;
SET LOCAL ROLE anon;

DO $$
BEGIN
  BEGIN
    PERFORM count(*) FROM public.profiles;
    RAISE EXCEPTION 'RLS VIOLATION: anon role read public.profiles';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;

  BEGIN
    PERFORM count(*) FROM public.user_preferences;
    RAISE EXCEPTION 'RLS VIOLATION: anon role read public.user_preferences';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;

  BEGIN
    PERFORM count(*) FROM public.workout_sessions;
    RAISE EXCEPTION 'RLS VIOLATION: anon role read public.workout_sessions';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;

  BEGIN
    PERFORM count(*) FROM public.workout_exercise_sets;
    RAISE EXCEPTION 'RLS VIOLATION: anon role read public.workout_exercise_sets';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;
END $$;

-- -----------------------------------------------------------------------------
-- 4. Cascade deletion on auth.users deletion removes all owned records
-- -----------------------------------------------------------------------------
RESET ROLE;
DELETE FROM auth.users WHERE id = '11111111-1111-4111-8111-111111111111';

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.profiles WHERE user_id = '11111111-1111-4111-8111-111111111111')
     OR EXISTS (SELECT 1 FROM public.user_preferences WHERE user_id = '11111111-1111-4111-8111-111111111111')
     OR EXISTS (SELECT 1 FROM public.workout_sessions WHERE user_id = '11111111-1111-4111-8111-111111111111')
     OR EXISTS (SELECT 1 FROM public.workout_exercise_sets WHERE user_id = '11111111-1111-4111-8111-111111111111')
  THEN
    RAISE EXCEPTION 'CASCADE VIOLATION: User A records remained after auth.users deletion';
  END IF;
END $$;

ROLLBACK;
