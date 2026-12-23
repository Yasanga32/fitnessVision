-- =============================================================================
-- Migration: Server-Side AI Coach Usage Tracking & Verified Entitlements
-- =============================================================================
-- Enforces server-side premium entitlement checks and daily rate/token limits
-- for the `ai-coach` Edge Function. Users can read their own rows via RLS,
-- while writes are restricted to the trusted service role (webhook/Edge Function).
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.user_entitlements (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  entitlement_id text NOT NULL DEFAULT 'pro',
  status text NOT NULL DEFAULT 'FREE' CHECK (
    status IN ('FREE', 'PREMIUM_ACTIVE', 'PREMIUM_EXPIRED', 'BILLING_ISSUE', 'PENDING')
  ),
  product_id text,
  expires_at timestamptz,
  verified_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.user_entitlements ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view own entitlement" ON public.user_entitlements;
CREATE POLICY "Users can view own entitlement"
  ON public.user_entitlements
  FOR SELECT
  USING (auth.uid() = user_id);

CREATE TABLE IF NOT EXISTS public.ai_coach_usage (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  day_key date NOT NULL,
  request_count integer NOT NULL DEFAULT 0 CHECK (request_count >= 0),
  input_tokens integer NOT NULL DEFAULT 0 CHECK (input_tokens >= 0),
  output_tokens integer NOT NULL DEFAULT 0 CHECK (output_tokens >= 0),
  tts_characters integer NOT NULL DEFAULT 0 CHECK (tts_characters >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, day_key)
);

ALTER TABLE public.ai_coach_usage ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view own AI usage" ON public.ai_coach_usage;
CREATE POLICY "Users can view own AI usage"
  ON public.ai_coach_usage
  FOR SELECT
  USING (auth.uid() = user_id);
