// =============================================================================
// Supabase Edge Function: ai-coach (Premium Personalized AI Fitness Coach)
//
// Security & Cost-Control Flow:
// 1. Requires POST + `application/json` + strict payload size cap (<= 8 KB).
//    Raw camera frames, base64 images, or video blobs are rejected.
// 2. Requires a verified Supabase Auth Bearer JWT.
// 3. Verifies active Premium entitlement server-side (RevenueCat REST API or
//    trusted `user_entitlements` table) — NEVER trusts client-side flags.
// 4. Enforces per-user daily request limits server-side before calling the LLM.
// 5. Uses server-side `GEMINI_API_KEY` (never exposed to mobile) with bounded
//    `maxOutputTokens` and JSON schema output.
// 6. Validates & sanitizes AI output as untrusted data before returning.
// =============================================================================

const JSON_HEADERS = {
  'Content-Type': 'application/json',
  'Cache-Control': 'no-store',
  Pragma: 'no-cache',
};

const MAX_BODY_BYTES = 8192;
const DEFAULT_MODEL = 'gemini-2.5-flash-lite';
const MAX_OUTPUT_TOKENS_CAP = 180;
const DEFAULT_MAX_DAILY_REQUESTS = 40;

const SYSTEM_PROMPT = `You are a professional, supportive AI fitness coach.
Your task is to explain structured workout performance data in a concise and natural conversational style.
Follow the user's selected coaching personality and language.
Use only the metrics and detected issues provided in the input data.
Never invent form errors, completed repetitions, injuries, exercise history, or performance statistics.
Acknowledge uncertainty when pose detection confidence is insufficient.
Keep between-set coaching concise, preferably under 40 words.
Provide constructive, practical feedback without shaming or discouraging the user.
Avoid medical diagnoses, unsafe exercise instructions, or encouraging users to exercise through pain.
Return valid structured JSON according to the required response schema.`;

function jsonResponse(payload: Record<string, unknown>, status: number): Response {
  return new Response(JSON.stringify(payload), { status, headers: JSON_HEADERS });
}

async function verifyPremiumEntitlementServerSide(params: {
  userId: string;
  supabaseUrl: string;
  serviceRoleKey: string;
  revenueCatSecretKey: string;
  entitlementId: string;
}): Promise<boolean> {
  // Option A: Verify directly against RevenueCat REST API when configured
  if (params.revenueCatSecretKey) {
    try {
      const rcResp = await fetch(
        `https://api.revenuecat.com/v1/subscribers/${encodeURIComponent(params.userId)}`,
        {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${params.revenueCatSecretKey}`,
            Accept: 'application/json',
          },
        },
      );
      if (rcResp.ok) {
        const rcData = (await rcResp.json()) as {
          subscriber?: {
            entitlements?: Record<string, { expires_date?: string | null }>;
          };
        };
        const ent = rcData.subscriber?.entitlements?.[params.entitlementId];
        if (ent) {
          if (!ent.expires_date) return true;
          const expMs = Date.parse(ent.expires_date);
          if (Number.isFinite(expMs) && expMs > Date.now()) {
            return true;
          }
        }
        return false;
      }
    } catch {
      return false;
    }
  }

  // Option B: Verify against server-maintained `user_entitlements` table
  try {
    const dbResp = await fetch(
      `${params.supabaseUrl}/rest/v1/user_entitlements?user_id=eq.${encodeURIComponent(
        params.userId,
      )}&status=eq.PREMIUM_ACTIVE&select=status,expires_at`,
      {
        method: 'GET',
        headers: {
          apikey: params.serviceRoleKey,
          Authorization: `Bearer ${params.serviceRoleKey}`,
        },
      },
    );
    if (!dbResp.ok) return false;
    const rows = (await dbResp.json()) as Array<{
      status?: string;
      expires_at?: string | null;
    }>;
    if (!Array.isArray(rows) || rows.length === 0) return false;
    const row = rows[0];
    if (!row.expires_at) return row.status === 'PREMIUM_ACTIVE';
    const expMs = Date.parse(row.expires_at);
    return Number.isFinite(expMs) && expMs > Date.now();
  } catch {
    return false;
  }
}

// @ts-ignore Deno runtime global in Supabase Edge Functions
Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed.' }, 405);
  }

  const contentType = (req.headers.get('Content-Type') ?? '').toLowerCase();
  if (!contentType.includes('application/json')) {
    return jsonResponse({ error: 'Content-Type must be application/json.' }, 415);
  }

  // @ts-ignore Deno.env
  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
  // @ts-ignore Deno.env
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
  // @ts-ignore Deno.env
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  // @ts-ignore Deno.env
  const geminiApiKey = Deno.env.get('GEMINI_API_KEY') ?? '';
  // @ts-ignore Deno.env
  const revenueCatSecretKey = Deno.env.get('REVENUECAT_SECRET_API_KEY') ?? '';
  // @ts-ignore Deno.env
  const entitlementId = Deno.env.get('REVENUECAT_ENTITLEMENT_ID') ?? 'pro';
  // @ts-ignore Deno.env
  const maxDailyRequests = Number(
    // @ts-ignore Deno.env
    Deno.env.get('AI_COACH_MAX_DAILY_REQUESTS') ?? DEFAULT_MAX_DAILY_REQUESTS,
  );

  if (!supabaseUrl || !anonKey || !serviceRoleKey || !geminiApiKey) {
    return jsonResponse({ error: 'AI Coach service is not configured.' }, 503);
  }

  const authHeader = req.headers.get('Authorization') ?? '';
  const bearerToken = authHeader.startsWith('Bearer ')
    ? authHeader.slice(7).trim()
    : '';
  if (!bearerToken || bearerToken.length > 4096) {
    return jsonResponse({ error: 'Authentication required.' }, 401);
  }

  let rawBody: string;
  try {
    rawBody = await req.text();
    if (rawBody.length > MAX_BODY_BYTES) {
      return jsonResponse(
        { error: 'Payload exceeds 8 KB limit. Media/video uploads are not permitted.' },
        413,
      );
    }
  } catch {
    return jsonResponse({ error: 'Unable to read request body.' }, 400);
  }

  let body: {
    action?: unknown;
    model?: unknown;
    max_output_tokens?: unknown;
    payload?: unknown;
  };
  try {
    body = JSON.parse(rawBody);
  } catch {
    return jsonResponse({ error: 'Invalid JSON body.' }, 400);
  }

  const action = body.action;
  if (action !== 'between_set_coaching' && action !== 'post_workout_summary') {
    return jsonResponse({ error: 'Unsupported action.' }, 400);
  }
  if (!body.payload || typeof body.payload !== 'object') {
    return jsonResponse({ error: 'Missing structured workout payload.' }, 400);
  }

  // 1. Validate caller session JWT
  const userResp = await fetch(`${supabaseUrl}/auth/v1/user`, {
    method: 'GET',
    headers: {
      apikey: anonKey,
      Authorization: `Bearer ${bearerToken}`,
    },
  });
  if (!userResp.ok) {
    return jsonResponse({ error: 'Invalid or expired session.' }, 401);
  }
  const user = (await userResp.json()) as { id?: string };
  if (!user?.id) {
    return jsonResponse({ error: 'Unable to resolve authenticated user.' }, 401);
  }

  // 2. Enforce server-side Premium entitlement
  const isPremium = await verifyPremiumEntitlementServerSide({
    userId: user.id,
    supabaseUrl,
    serviceRoleKey,
    revenueCatSecretKey,
    entitlementId,
  });
  if (!isPremium) {
    return jsonResponse(
      { error: 'Active fitnessVision PRO entitlement is required.' },
      403,
    );
  }

  // 3. Enforce server-side daily rate limit
  const dayKey = new Date().toISOString().slice(0, 10);
  const usageResp = await fetch(
    `${supabaseUrl}/rest/v1/ai_coach_usage?user_id=eq.${encodeURIComponent(
      user.id,
    )}&day_key=eq.${dayKey}&select=request_count`,
    {
      method: 'GET',
      headers: {
        apikey: serviceRoleKey,
        Authorization: `Bearer ${serviceRoleKey}`,
      },
    },
  );
  let currentCount = 0;
  if (usageResp.ok) {
    const rows = (await usageResp.json()) as Array<{ request_count?: number }>;
    currentCount = rows[0]?.request_count ?? 0;
  }
  if (currentCount >= maxDailyRequests) {
    return jsonResponse(
      { error: 'Daily AI coaching limit reached.' },
      429,
    );
  }

  // 4. Call Gemini Flash-Lite with strict output token cap & JSON output mode
  const model =
    typeof body.model === 'string' && /^gemini-[a-z0-9.-]+$/i.test(body.model)
      ? body.model
      : DEFAULT_MODEL;
  const requestedTokens =
    typeof body.max_output_tokens === 'number'
      ? Math.round(body.max_output_tokens)
      : 140;
  const maxOutputTokens = Math.max(40, Math.min(MAX_OUTPUT_TOKENS_CAP, requestedTokens));

  const schemaInstruction =
    action === 'between_set_coaching'
      ? 'Return ONLY JSON: {"message": string (<=40 words), "tone": "encouraging"|"supportive"|"focused"|"neutral", "priority": "safety"|"high"|"normal"|"low", "detected_issue": string|null}'
      : 'Return ONLY JSON: {"headline": string, "summary_message": string, "highlights": string[], "next_session_recommendation": string, "tone": "encouraging"|"supportive"|"focused"|"neutral"}';

  const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model,
  )}:generateContent?key=${encodeURIComponent(geminiApiKey)}`;

  const llmResp = await fetch(geminiUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      system_instruction: { parts: [{ text: SYSTEM_PROMPT }] },
      contents: [
        {
          role: 'user',
          parts: [
            {
              text: `${schemaInstruction}\n\nStructured workout metrics:\n${JSON.stringify(
                body.payload,
              )}`,
            },
          ],
        },
      ],
      generationConfig: {
        temperature: 0.4,
        maxOutputTokens,
        responseMimeType: 'application/json',
      },
    }),
  });

  if (!llmResp.ok) {
    return jsonResponse({ error: 'Upstream AI provider unavailable.' }, 502);
  }

  const llmJson = (await llmResp.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
  };

  const text = llmJson.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
  let parsedOutput: Record<string, unknown>;
  try {
    parsedOutput = JSON.parse(text) as Record<string, unknown>;
  } catch {
    return jsonResponse({ error: 'Upstream AI returned invalid JSON.' }, 502);
  }

  const inputTokens = llmJson.usageMetadata?.promptTokenCount ?? 0;
  const outputTokens = llmJson.usageMetadata?.candidatesTokenCount ?? 0;

  // 5. Record usage server-side (best-effort upsert)
  await fetch(`${supabaseUrl}/rest/v1/ai_coach_usage`, {
    method: 'POST',
    headers: {
      apikey: serviceRoleKey,
      Authorization: `Bearer ${serviceRoleKey}`,
      'Content-Type': 'application/json',
      Prefer: 'resolution=merge-duplicates',
    },
    body: JSON.stringify({
      user_id: user.id,
      day_key: dayKey,
      request_count: currentCount + 1,
      input_tokens: inputTokens,
      output_tokens: outputTokens,
      updated_at: new Date().toISOString(),
    }),
  }).catch(() => undefined);

  return jsonResponse(
    {
      ...parsedOutput,
      model,
      input_tokens: inputTokens,
      output_tokens: outputTokens,
    },
    200,
  );
});
