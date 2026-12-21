-- =============================================================================
-- fitnessVision — Initial Authentication & Workout Cloud Schema (STEP 7.3)
-- Migration: 202612210001_initial_auth_and_workout_schema.sql
--
-- Scope:
--   1. public.profiles
--   2. public.user_preferences
--   3. public.workout_sessions
--   4. public.workout_exercise_sets
--
-- Privacy & Scope Boundaries:
--   - Stores ONLY user profile, fitness preferences, and structured completed
--     workout summaries/sets.
--   - NEVER stores raw camera frames, video, MediaPipe pose landmarks,
--     research datasets, debug telemetry, or unfinished workout recovery state.
--   - Intentionally excludes subscription, payment, and recommendation tables.
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- -----------------------------------------------------------------------------
-- Shared server-side updated_at trigger
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = timezone('utc', now());
  RETURN NEW;
END;
$$;

-- -----------------------------------------------------------------------------
-- 1. public.profiles
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  local_profile_id text NULL,
  schema_version integer NOT NULL DEFAULT 1 CHECK (schema_version >= 1),
  display_name text NULL CHECK (display_name IS NULL OR char_length(display_name) <= 40),
  onboarding_status text NOT NULL DEFAULT 'NOT_STARTED'
    CHECK (onboarding_status IN ('NOT_STARTED', 'IN_PROGRESS', 'COMPLETED', 'SKIPPED')),
  onboarding_step_index integer NOT NULL DEFAULT 0
    CHECK (onboarding_step_index >= 0 AND onboarding_step_index <= 5),
  client_created_at_ms bigint NOT NULL CHECK (client_created_at_ms >= 0),
  client_updated_at_ms bigint NOT NULL CHECK (client_updated_at_ms >= 0),
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc', now())
);

CREATE INDEX IF NOT EXISTS idx_profiles_user_id
  ON public.profiles (user_id);

DROP TRIGGER IF EXISTS trg_profiles_updated_at ON public.profiles;
CREATE TRIGGER trg_profiles_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 2. public.user_preferences
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.user_preferences (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  schema_version integer NOT NULL DEFAULT 1 CHECK (schema_version >= 1),
  fitness_goal text NOT NULL DEFAULT 'GENERAL_FITNESS'
    CHECK (fitness_goal IN ('GENERAL_FITNESS', 'BUILD_MUSCLE', 'IMPROVE_STRENGTH', 'IMPROVE_ENDURANCE')),
  experience_level text NOT NULL DEFAULT 'BEGINNER'
    CHECK (experience_level IN ('BEGINNER', 'INTERMEDIATE', 'ADVANCED')),
  available_equipment text NOT NULL DEFAULT 'NO_EQUIPMENT'
    CHECK (available_equipment IN ('NO_EQUIPMENT', 'DUMBBELLS', 'DUMBBELLS_AND_BANDS')),
  preferred_duration_min integer NOT NULL DEFAULT 15
    CHECK (preferred_duration_min IN (10, 15, 20, 30)),
  preferred_training_days text[] NOT NULL DEFAULT '{}'::text[]
    CHECK (preferred_training_days <@ ARRAY['MON','TUE','WED','THU','FRI','SAT','SUN']::text[]),
  client_updated_at_ms bigint NOT NULL DEFAULT 0 CHECK (client_updated_at_ms >= 0),
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc', now())
);

CREATE INDEX IF NOT EXISTS idx_user_preferences_user_id
  ON public.user_preferences (user_id);

DROP TRIGGER IF EXISTS trg_user_preferences_updated_at ON public.user_preferences;
CREATE TRIGGER trg_user_preferences_updated_at
  BEFORE UPDATE ON public.user_preferences
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 3. public.workout_sessions
--    Idempotent per (user_id, client_workout_id). Soft-delete tombstones via
--    deleted_at prevent stale offline devices from recreating deleted workouts.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.workout_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  client_workout_id text NOT NULL CHECK (char_length(client_workout_id) > 0),
  schema_version integer NOT NULL DEFAULT 1 CHECK (schema_version >= 1),
  name text NOT NULL CHECK (char_length(name) > 0 AND char_length(name) <= 120),
  program_id text NULL,
  program_name text NULL,
  status text NOT NULL CHECK (status IN ('COMPLETED', 'CANCELLED')),
  completion_kind text NULL CHECK (completion_kind IS NULL OR completion_kind IN ('FULL', 'PARTIAL')),
  exercises_completed_count integer NOT NULL DEFAULT 0 CHECK (exercises_completed_count >= 0),
  exercises_skipped_count integer NOT NULL DEFAULT 0 CHECK (exercises_skipped_count >= 0),
  started_at_ms bigint NOT NULL CHECK (started_at_ms >= 0),
  finished_at_ms bigint NOT NULL CHECK (finished_at_ms >= started_at_ms),
  saved_at_ms bigint NOT NULL CHECK (saved_at_ms >= 0),
  total_elapsed_ms bigint NOT NULL DEFAULT 0 CHECK (total_elapsed_ms >= 0),
  active_set_duration_ms bigint NOT NULL DEFAULT 0 CHECK (active_set_duration_ms >= 0),
  rest_duration_ms bigint NOT NULL DEFAULT 0 CHECK (rest_duration_ms >= 0),
  paused_duration_ms bigint NOT NULL DEFAULT 0 CHECK (paused_duration_ms >= 0),
  total_completed_sets integer NOT NULL DEFAULT 0 CHECK (total_completed_sets >= 0),
  total_cancelled_sets integer NOT NULL DEFAULT 0 CHECK (total_cancelled_sets >= 0),
  total_reps integer NOT NULL DEFAULT 0 CHECK (total_reps >= 0),
  total_hold_duration_sec double precision NOT NULL DEFAULT 0 CHECK (total_hold_duration_sec >= 0),
  total_manual_reps integer NOT NULL DEFAULT 0 CHECK (total_manual_reps >= 0),
  total_manual_hold_duration_sec double precision NOT NULL DEFAULT 0 CHECK (total_manual_hold_duration_sec >= 0),
  rep_count_disclaimer text NOT NULL DEFAULT 'AI-tracked movement cycles / hold durations (not form-validated technique).',
  -- Compact sanitized workout summary payload (no raw frames/landmarks/debug data)
  summary_payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  deleted_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  CONSTRAINT uq_workout_sessions_user_client_id UNIQUE (user_id, client_workout_id)
);

CREATE INDEX IF NOT EXISTS idx_workout_sessions_user_finished
  ON public.workout_sessions (user_id, finished_at_ms DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_workout_sessions_user_deleted
  ON public.workout_sessions (user_id, deleted_at)
  WHERE deleted_at IS NOT NULL;

DROP TRIGGER IF EXISTS trg_workout_sessions_updated_at ON public.workout_sessions;
CREATE TRIGGER trg_workout_sessions_updated_at
  BEFORE UPDATE ON public.workout_sessions
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 4. public.workout_exercise_sets
--    Normalized set records linked to workout_sessions.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.workout_exercise_sets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  workout_session_id uuid NOT NULL REFERENCES public.workout_sessions(id) ON DELETE CASCADE,
  client_set_id text NOT NULL CHECK (char_length(client_set_id) > 0),
  exercise_instance_id text NOT NULL CHECK (char_length(exercise_instance_id) > 0),
  exercise_id text NOT NULL CHECK (char_length(exercise_id) > 0),
  exercise_order integer NOT NULL DEFAULT 0 CHECK (exercise_order >= 0),
  set_number integer NOT NULL CHECK (set_number >= 1),
  tracking_mode text NOT NULL DEFAULT 'REPETITIONS'
    CHECK (tracking_mode IN ('REPETITIONS', 'HOLD_DURATION')),
  selected_side text NULL CHECK (selected_side IS NULL OR selected_side IN ('LEFT', 'RIGHT')),
  target_reps integer NOT NULL DEFAULT 0 CHECK (target_reps >= 0),
  actual_reps integer NOT NULL DEFAULT 0 CHECK (actual_reps >= 0),
  target_hold_duration_sec double precision NOT NULL DEFAULT 0 CHECK (target_hold_duration_sec >= 0),
  actual_hold_duration_sec double precision NOT NULL DEFAULT 0 CHECK (actual_hold_duration_sec >= 0),
  is_manual_completion boolean NOT NULL DEFAULT false,
  manual_reps integer NOT NULL DEFAULT 0 CHECK (manual_reps >= 0),
  manual_hold_duration_sec double precision NOT NULL DEFAULT 0 CHECK (manual_hold_duration_sec >= 0),
  status text NOT NULL CHECK (status IN ('PENDING', 'ACTIVE', 'COMPLETED', 'CANCELLED')),
  started_at_ms bigint NULL CHECK (started_at_ms IS NULL OR started_at_ms >= 0),
  completed_at_ms bigint NULL CHECK (completed_at_ms IS NULL OR completed_at_ms >= 0),
  active_duration_ms bigint NOT NULL DEFAULT 0 CHECK (active_duration_ms >= 0),
  tracking_interruptions integer NOT NULL DEFAULT 0 CHECK (tracking_interruptions >= 0),
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  CONSTRAINT uq_workout_sets_user_session_client_set UNIQUE (user_id, workout_session_id, client_set_id)
);

CREATE INDEX IF NOT EXISTS idx_workout_sets_session_order
  ON public.workout_exercise_sets (workout_session_id, exercise_order, set_number);

CREATE INDEX IF NOT EXISTS idx_workout_sets_user_exercise
  ON public.workout_exercise_sets (user_id, exercise_id);

DROP TRIGGER IF EXISTS trg_workout_sets_updated_at ON public.workout_exercise_sets;
CREATE TRIGGER trg_workout_sets_updated_at
  BEFORE UPDATE ON public.workout_exercise_sets
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- =============================================================================
-- Row Level Security (RLS) — Strict Per-User Data Isolation
-- =============================================================================

REVOKE ALL ON public.profiles FROM anon;
REVOKE ALL ON public.user_preferences FROM anon;
REVOKE ALL ON public.workout_sessions FROM anon;
REVOKE ALL ON public.workout_exercise_sets FROM anon;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.profiles TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.user_preferences TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.workout_sessions TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.workout_exercise_sets TO authenticated;

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles FORCE ROW LEVEL SECURITY;

ALTER TABLE public.user_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_preferences FORCE ROW LEVEL SECURITY;

ALTER TABLE public.workout_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workout_sessions FORCE ROW LEVEL SECURITY;

ALTER TABLE public.workout_exercise_sets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workout_exercise_sets FORCE ROW LEVEL SECURITY;

-- profiles policies
DROP POLICY IF EXISTS profiles_select_own ON public.profiles;
CREATE POLICY profiles_select_own ON public.profiles
  FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS profiles_insert_own ON public.profiles;
CREATE POLICY profiles_insert_own ON public.profiles
  FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS profiles_update_own ON public.profiles;
CREATE POLICY profiles_update_own ON public.profiles
  FOR UPDATE TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS profiles_delete_own ON public.profiles;
CREATE POLICY profiles_delete_own ON public.profiles
  FOR DELETE TO authenticated
  USING (auth.uid() = user_id);

-- user_preferences policies
DROP POLICY IF EXISTS user_preferences_select_own ON public.user_preferences;
CREATE POLICY user_preferences_select_own ON public.user_preferences
  FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS user_preferences_insert_own ON public.user_preferences;
CREATE POLICY user_preferences_insert_own ON public.user_preferences
  FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS user_preferences_update_own ON public.user_preferences;
CREATE POLICY user_preferences_update_own ON public.user_preferences
  FOR UPDATE TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS user_preferences_delete_own ON public.user_preferences;
CREATE POLICY user_preferences_delete_own ON public.user_preferences
  FOR DELETE TO authenticated
  USING (auth.uid() = user_id);

-- workout_sessions policies
DROP POLICY IF EXISTS workout_sessions_select_own ON public.workout_sessions;
CREATE POLICY workout_sessions_select_own ON public.workout_sessions
  FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS workout_sessions_insert_own ON public.workout_sessions;
CREATE POLICY workout_sessions_insert_own ON public.workout_sessions
  FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS workout_sessions_update_own ON public.workout_sessions;
CREATE POLICY workout_sessions_update_own ON public.workout_sessions
  FOR UPDATE TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS workout_sessions_delete_own ON public.workout_sessions;
CREATE POLICY workout_sessions_delete_own ON public.workout_sessions
  FOR DELETE TO authenticated
  USING (auth.uid() = user_id);

-- workout_exercise_sets policies
DROP POLICY IF EXISTS workout_sets_select_own ON public.workout_exercise_sets;
CREATE POLICY workout_sets_select_own ON public.workout_exercise_sets
  FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS workout_sets_insert_own ON public.workout_exercise_sets;
CREATE POLICY workout_sets_insert_own ON public.workout_exercise_sets
  FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() = user_id
    AND EXISTS (
      SELECT 1
      FROM public.workout_sessions ws
      WHERE ws.id = workout_session_id
        AND ws.user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS workout_sets_update_own ON public.workout_exercise_sets;
CREATE POLICY workout_sets_update_own ON public.workout_exercise_sets
  FOR UPDATE TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (
    auth.uid() = user_id
    AND EXISTS (
      SELECT 1
      FROM public.workout_sessions ws
      WHERE ws.id = workout_session_id
        AND ws.user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS workout_sets_delete_own ON public.workout_exercise_sets;
CREATE POLICY workout_sets_delete_own ON public.workout_exercise_sets
  FOR DELETE TO authenticated
  USING (auth.uid() = user_id);
