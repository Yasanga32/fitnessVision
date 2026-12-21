// =============================================================================
// Supabase Edge Function: delete-account (STEP 7.3 / 7.3.1 Hardened)
//
// Security flow:
// 1. Requires POST with `application/json` and bounded body size (<= 4 KB).
// 2. Requires an authenticated Bearer JWT (`Authorization: Bearer <access_token>`).
// 3. Requires `{ email, password }` for explicit fresh password reauthentication.
// 4. Verifies BOTH the Bearer token user AND fresh password sign-in resolve to
//    the exact same `user.id` before calling `auth.admin.deleteUser`.
// 5. Uses server-side `SUPABASE_SERVICE_ROLE_KEY` (never returned or logged).
// 6. Emits `Cache-Control: no-store` on every response.
// =============================================================================

const JSON_HEADERS = {
  'Content-Type': 'application/json',
  'Cache-Control': 'no-store',
  Pragma: 'no-cache',
};

function jsonResponse(payload: Record<string, unknown>, status: number): Response {
  return new Response(JSON.stringify(payload), { status, headers: JSON_HEADERS });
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

  // @ts-ignore Deno.env in Supabase Edge Functions
  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
  // @ts-ignore Deno.env in Supabase Edge Functions
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
  // @ts-ignore Deno.env in Supabase Edge Functions
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';

  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    return jsonResponse({ error: 'Server environment is not configured.' }, 500);
  }

  const authHeader = req.headers.get('Authorization') ?? '';
  const bearerToken = authHeader.startsWith('Bearer ')
    ? authHeader.slice(7).trim()
    : '';
  if (!bearerToken || bearerToken.length > 4096) {
    return jsonResponse({ error: 'Missing or invalid bearer token.' }, 401);
  }

  let rawBody: string;
  try {
    rawBody = await req.text();
    if (rawBody.length > 4096) {
      return jsonResponse({ error: 'Request payload too large.' }, 413);
    }
  } catch {
    return jsonResponse({ error: 'Unable to read request body.' }, 400);
  }

  let body: { email?: unknown; password?: unknown };
  try {
    body = JSON.parse(rawBody) as { email?: unknown; password?: unknown };
  } catch {
    return jsonResponse({ error: 'Invalid JSON body.' }, 400);
  }

  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const password = typeof body.password === 'string' ? body.password : '';
  if (!email || !password) {
    return jsonResponse(
      { error: 'Email and current password are required for reauthentication.' },
      400,
    );
  }

  // 1. Validate caller session JWT against Supabase Auth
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
  const callerUser = (await userResp.json()) as { id?: string; email?: string };
  if (!callerUser.id || (callerUser.email ?? '').toLowerCase() !== email) {
    return jsonResponse({ error: 'Authenticated account mismatch.' }, 403);
  }

  // 2. Verify fresh password reauthentication
  const reauthResp = await fetch(
    `${supabaseUrl}/auth/v1/token?grant_type=password`,
    {
      method: 'POST',
      headers: {
        apikey: anonKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ email, password }),
    },
  );
  if (!reauthResp.ok) {
    return jsonResponse({ error: 'Password reauthentication failed.' }, 401);
  }
  const reauthData = (await reauthResp.json()) as { user?: { id?: string } };
  if (reauthData.user?.id !== callerUser.id) {
    return jsonResponse({ error: 'Reauthenticated user mismatch.' }, 403);
  }

  // 3. Delete user via privileged server-side Admin API (cascades all user tables)
  const deleteResp = await fetch(
    `${supabaseUrl}/auth/v1/admin/users/${encodeURIComponent(callerUser.id)}`,
    {
      method: 'DELETE',
      headers: {
        apikey: serviceRoleKey,
        Authorization: `Bearer ${serviceRoleKey}`,
      },
    },
  );
  if (!deleteResp.ok) {
    return jsonResponse(
      { error: 'Failed to delete user account on server.' },
      500,
    );
  }

  return jsonResponse({ deleted: true }, 200);
});
