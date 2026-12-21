-- =============================================================================
-- fitnessVision — Row Level Security (RLS) Policy Verification Script (STEP 7.3)
--
-- Run against a Supabase Postgres instance after applying
-- `supabase/migrations/202612210001_initial_auth_and_workout_schema.sql`:
--   psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/rls_policy_verification.sql
--
-- Everything executes inside a transaction that is rolled back at the end so
-- test fixtures leave zero residue in the database.
-- =============================================================================

BEGIN;

-- Create two isolated synthetic auth users (User A and User B)
INSERT INTO auth.users (id, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, aud, role)
VALUES
  ('11111111-1111-4111-8111-111111111111', 'user-a@test.fitnessvision.local', 'hash', now(), '{}', '{}', 'authenticated', 'authenticated'),
  ('22222222-2222-4222-8222-222222222222', 'user-b@test.fitnessvision.local', 'hash', now(), '{}', '{}', 'authenticated', 'authenticated')
ON CONFLICT (id) DO NOTHING;

-- -----------------------------------------------------------------------------
-- 1. Acting as User A: insert own profile, preferences, workout, and set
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

-- Verify User A can read own rows
DO $$
BEGIN
  IF (SELECT count(*) FROM public.profiles) <> 1 THEN
    RAISE EXCEPTION 'User A must see own profile';
  END IF;
  IF (SELECT count(*) FROM public.user_preferences) <> 1 THEN
    RAISE EXCEPTION 'User A must see own preferences';
  END IF;
  IF (SELECT count(*) FROM public.workout_sessions) <> 1 THEN
    RAISE EXCEPTION 'User A must see own workout_sessions';
  END IF;
  IF (SELECT count(*) FROM public.workout_exercise_sets) <> 1 THEN
    RAISE EXCEPTION 'User A must see own workout_exercise_sets';
  END IF;
END $$;

-- -----------------------------------------------------------------------------
-- 2. Acting as User B: MUST see 0 rows of User A and fail cross-user writes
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

  -- Cross-user UPDATE must affect 0 rows
  UPDATE public.profiles SET display_name = 'Hacked' WHERE user_id = '11111111-1111-4111-8111-111111111111';
  GET DIAGNOSTICS updated_count = ROW_COUNT;
  IF updated_count <> 0 THEN
    RAISE EXCEPTION 'RLS VIOLATION: User B updated User A profile';
  END IF;

  -- Cross-user DELETE must affect 0 rows
  DELETE FROM public.workout_sessions WHERE id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  GET DIAGNOSTICS deleted_count = ROW_COUNT;
  IF deleted_count <> 0 THEN
    RAISE EXCEPTION 'RLS VIOLATION: User B deleted User A workout_sessions';
  END IF;

  -- Cross-user INSERT into workout_exercise_sets targeting User A session must fail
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
    -- Expected RLS violation error
    NULL;
  END;
END $$;

-- -----------------------------------------------------------------------------
-- 3. Acting as unauthenticated anon role: MUST be denied all access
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
    PERFORM count(*) FROM public.workout_sessions;
    RAISE EXCEPTION 'RLS VIOLATION: anon role read public.workout_sessions';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;
END $$;

ROLLBACK;
