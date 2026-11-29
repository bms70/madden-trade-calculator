// owner (Web v5.0): Owner mode. GitHub sign-in check, owner sessions, the
// league list, the official ruleset toggle and Commissioner access in every
// league. Request handling lives in ../_shared/owner-handlers.ts (tested in Node).

import { withSupabase } from "npm:@supabase/server@1";

import { type GithubSignIn, handleOwner } from "../_shared/owner-handlers.ts";

export default {
  fetch: withSupabase(
    { auth: "publishable" },
    async (request, context): Promise<Response> =>
      await handleOwner(request, {
        rpc: async (name, args) => await context.supabaseAdmin.rpc(name, args),
        secret: Deno.env.get("ADMIN_SESSION_SECRET"),
        // The browser's access token from Supabase Auth (GitHub provider).
        getSignIn: async (accessToken: string): Promise<GithubSignIn | null> => {
          const { data, error } = await context.supabaseAdmin.auth.getUser(accessToken);
          if (error || !data?.user) return null;
          const user = data.user;
          const github = (user.identities ?? []).find((i) => i.provider === "github");
          const fromIdentity = github?.identity_data?.provider_id ?? github?.id ?? null;
          const fromMetadata = user.app_metadata?.provider === "github" ? user.user_metadata?.provider_id : null;
          const id = fromIdentity ?? fromMetadata ?? null;
          const login = github?.identity_data?.user_name ?? user.user_metadata?.user_name ?? null;
          return {
            authUserId: user.id,
            githubUserId: id === null || id === undefined ? null : String(id),
            login: typeof login === "string" ? login : null,
          };
        },
        deleteAuthUser: async (authUserId: string) => {
          await context.supabaseAdmin.auth.admin.deleteUser(authUserId);
        },
      }),
  ),
};
