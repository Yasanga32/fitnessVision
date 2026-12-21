// =============================================================================
// Supabase Edge Function: delete-account (STEP 7.3)
//
// Security flow:
// 1. Requires an authenticated Bearer JWT (`Authorization: Bearer <access_token>`).
// 2. Requires `{ email, password }` in the JSON body for explicit reauthentication.
// 3. Verifies both the Bearer token user AND fresh password sign-in match the
//    exact same `user.id` before invoking the privileged Admin API.
// 4. Uses server-side `SUPABASE_SERVICE_ROLE_KEY` (NEVER exposed to the mobile
//    client) to call `DELETE /auth/v1/admin/users/{id}`, which cascades to
//    `profiles`, `user_preferences`, `workout_sessions`, and `workout_exercise_sets`.
// =============================================================================

// @ts-ignore Deno runtime global in Supabase Edge Functions
Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  // @ts-ignore Deno.env in Supabase Edge Functions
  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
  // @ts-ignore Deno.env in Supabase Edge Functions
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
  // @ts-ignore Deno.env in Supabase Edge Functions
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';

  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    return new Response(
      JSON.stringify({ error: 'Server environment is not configured.' }),
      { status: 500, headers: { 'Content-Type': 'application/json' } },
    );
  }

  const authHeader = req.headers.get('Authorization') ?? '';
  const bearerToken = authHeader.startsWith('Bearer ')
    ? authHeader.slice(7).trim()
    : '';
  if (!bearerToken) {
    return new Response(JSON.stringify({ error: 'Missing bearer token.' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  let body: { email?: string; password?: string };
  try {
    body = (await req.json()) as { email?: string; password?: string };
  } catch {
    return new Response(JSON.stringify({ error: 'Invalid JSON body.' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const email = (body.email ?? '').trim().toLowerCase();
  const password = body.password ?? '';
  if (!email || !password) {
    return new Response(
      JSON.stringify({ error: 'Email and current password are required for reauthentication.' }),
      { status: 400, headers: { 'Content-Type': 'application/json' } },
    );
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
    return new Response(JSON.stringify({ error: 'Invalid or expired session.' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    });
  }
  const callerUser = (await userResp.json()) as { id?: string; email?: string };
  if (!callerUser.id || (callerUser.email ?? '').toLowerCase() !== email) {
    return new Response(JSON.stringify({ error: 'Authenticated account mismatch.' }), {
      status: 403,
      headers: { 'Content-Type': 'application/json' },
    });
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
    return new Response(
      JSON.stringify({ error: 'Password reauthentication failed.' }),
      { status: 401, headers: { 'Content-Type': 'application/json' } },
    );
  }
  const reauthData = (await reauthResp.json()) as { user?: { id?: string } };
  if (reauthData.user?.id !== callerUser.id) {
    return new Response(JSON.stringify({ error: 'Reauthenticated user mismatch.' }), {
      status: 403,
      headers: { 'Content-Type': 'application/json' },
    });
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
    return new Response(
      JSON.stringify({ error: 'Failed to delete user account on server.' }),
      { status: 500, headers: { 'Content-Type': 'application/json' } },
    );
  }

  return new Response(JSON.stringify({ deleted: true, userId: callerUser.id }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
});
