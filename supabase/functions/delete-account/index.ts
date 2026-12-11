/**
 * Deletes the signed-in user's account: their sign-in, profile, backed-up history, friendships, recommendations,
 * cards and blocks (every table cascades from auth.users through public.profiles). App Review requires apps that
 * let people create an account to let them delete it from the app (guideline 5.1.1(v)).
 *
 * POST with the user's session (supabase.functions.invoke sends it). Returns { deleted: true }.
 * What the app keeps on the phone (the SQLite library) is the phone's, and stays there.
 */
import "@supabase/functions-js/edge-runtime.d.ts";
import { withSupabase } from "@supabase/server";

export default {
  fetch: withSupabase({ auth: "user" }, async (req, ctx) => {
    if (req.method !== "POST") return Response.json({ error: "Use POST." }, { status: 405 });
    const id = ctx.userClaims?.id;
    if (!id) return Response.json({ error: "Sign in first." }, { status: 401 });

    const { error } = await ctx.supabaseAdmin.auth.admin.deleteUser(id);
    if (error) return Response.json({ error: error.message }, { status: 500 });
    return Response.json({ deleted: true });
  }),
};
