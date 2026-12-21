-- =============================================================================
-- fitnessVision — Security Hardening Triggers & Constraints (STEP 7.3.1)
-- Migration: 202612210002_security_hardening_triggers_and_constraints.sql
--
-- Hardens the STEP 7.3 schema against:
--   1. Record ownership mutation (`user_id` or `workout_session_id` changes).
--   2. Stale offline devices resurrecting soft-deleted (`deleted_at IS NOT NULL`)
--      workout sessions via `INSERT ... ON CONFLICT DO UPDATE`.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Prevent ownership (`user_id`) mutation on UPDATE across all user tables
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.prevent_ownership_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.user_id IS DISTINCT FROM OLD.user_id THEN
    RAISE EXCEPTION 'Modifying record ownership (user_id) is forbidden'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_immutable_owner ON public.profiles;
CREATE TRIGGER trg_profiles_immutable_owner
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_ownership_mutation();

DROP TRIGGER IF EXISTS trg_user_preferences_immutable_owner ON public.user_preferences;
CREATE TRIGGER trg_user_preferences_immutable_owner
  BEFORE UPDATE ON public.user_preferences
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_ownership_mutation();

DROP TRIGGER IF EXISTS trg_workout_sessions_immutable_owner ON public.workout_sessions;
CREATE TRIGGER trg_workout_sessions_immutable_owner
  BEFORE UPDATE ON public.workout_sessions
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_ownership_mutation();

-- Also lock workout_session_id on workout_exercise_sets so sets cannot be
-- reparented across workout sessions after creation.
CREATE OR REPLACE FUNCTION public.prevent_workout_set_reparenting()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.user_id IS DISTINCT FROM OLD.user_id THEN
    RAISE EXCEPTION 'Modifying record ownership (user_id) is forbidden'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF NEW.workout_session_id IS DISTINCT FROM OLD.workout_session_id THEN
    RAISE EXCEPTION 'Reassigning workout_session_id is forbidden'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_workout_sets_immutable_owner ON public.workout_exercise_sets;
CREATE TRIGGER trg_workout_sets_immutable_owner
  BEFORE UPDATE ON public.workout_exercise_sets
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_workout_set_reparenting();

-- -----------------------------------------------------------------------------
-- 2. Enforce immutable deletion tombstones on public.workout_sessions
--    Once `deleted_at` is set, any stale offline UPSERT/UPDATE targeting that
--    row is safely ignored (returns OLD unchanged) so deleted workouts can
--    NEVER be resurrected or overwritten.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.enforce_workout_tombstone()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.deleted_at IS NOT NULL THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_workout_sessions_enforce_tombstone ON public.workout_sessions;
CREATE TRIGGER trg_workout_sessions_enforce_tombstone
  BEFORE UPDATE ON public.workout_sessions
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_workout_tombstone();
