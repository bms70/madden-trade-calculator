// Request handling for the Web v5.0 owner function (Owner mode, part 1).
// The owner signs in with GitHub (Supabase Auth); this function checks that
// sign-in once and starts an owner session: a random token the browser keeps,
// stored in the database only as its SHA-256. Every action sends the token,
// and the database checks it (30 days without use ends it) and that it still
// belongs to the owner entry. No Deno or Supabase APIs here (tested in Node).
//
//   { action: "SIGN_IN", access_token, user_agent? }      -> { session: { token, login } }
//   { action: "CHECK", owner_token }                     -> { signedIn, login, openSessions }
//   { action: "SIGN_OUT" | "SIGN_OUT_EVERYWHERE", owner_token } -> { ended }
//   { action: "LEAGUES", owner_token }                   -> { leagues: [...] }
//   { action: "SET_RULESET", owner_token, league_id, ruleset, confirm_name }
//   { action: "OPEN_COMMISSIONER", owner_token, league_id } -> { session } (commissioner token, owner flag)
//   Web v5.0 part 2, through owner_web_action: { action, owner_token, league_id?, args? } -> { result }
//     CREATE_LEAGUE, RENAME, SET_STATUS, SET_PASSWORD, ROTATE_SECRET, LOAD_TEAMS, SETUP_PICKS,
//     REPLAY_PICKS, BUILD_IMPORT_HISTORY, MOVE_PRE_LEAGUE, IMPORT_HISTORY,
//     CURVES, CURVE_CHECK, REFIT_CURVE, AUDIT, FEEDBACK_LIST, FEEDBACK_SET, FEEDBACK_ENABLE, SETTINGS
//   Web v5.1: SET_STALE_HOURS (the stale-export warning, per league); LEAGUES adds the
//     export status, the shadow tally and the current draft year
//   (args may hold a commissioner password; it is passed to the database and never logged)

import {
  failure,
  jsonResponse,
  preflight,
  readJsonObject,
  type Rpc,
  statusForDatabaseError,
  trimmedString,
  uuidPattern,
} from "./http.ts";
import { createCommissionerSession } from "./commissioner-session.ts";

// What the owner function needs from Supabase Auth, given the browser's
// access token from the GitHub sign-in.
export type GithubSignIn = {
  authUserId: string;
  githubUserId: string | null;
  login: string | null;
};

export type OwnerDeps = {
  rpc: Rpc;
  secret: string | undefined;
  getSignIn: (accessToken: string) => Promise<GithubSignIn | null>;
  // Removes a Supabase Auth user that isn't the site owner.
  deleteAuthUser?: (authUserId: string) => Promise<void>;
  randomToken?: () => string;
  nowSeconds?: () => number;
  log?: (message: string, details: unknown) => void;
};

const unavailable = "Owner mode is unavailable.";
const signInRequired = "Owner sign-in required.";
const notOwner = "This account isn't the site owner.";

function logger(deps: OwnerDeps) {
  return deps.log ?? ((message: string, details: unknown) => console.error(message, details));
}

function firstRow(data: unknown): Record<string, unknown> | null {
  const row = Array.isArray(data) ? data[0] : data;
  return typeof row === "object" && row !== null ? (row as Record<string, unknown>) : null;
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

export function newOwnerToken(): string {
  return toBase64Url(crypto.getRandomValues(new Uint8Array(32)));
}

export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

// Database errors: 28000 = the owner session isn't valid; 23505 = already exists.
function dbFailure(deps: OwnerDeps, what: string, error: { code?: string; message: string }): Response {
  if (error.code === "28000") return failure(signInRequired, 401);
  if (error.code === "23505") return failure(error.message, 409);
  const status = statusForDatabaseError(error.code);
  if (status !== 500) return failure(error.message, status);
  logger(deps)(`${what} failed:`, error);
  return failure(unavailable, 500);
}

const ownerTokenPattern = /^[A-Za-z0-9_-]{43}$/;

// Actions owner_web_action handles. The ones without a league are listed too.
export const WEB_ACTIONS = new Set([
  "CREATE_LEAGUE", "RENAME", "SET_STATUS", "SET_PASSWORD", "ROTATE_SECRET", "LOAD_TEAMS", "SETUP_PICKS",
  "REPLAY_PICKS", "BUILD_IMPORT_HISTORY", "MOVE_PRE_LEAGUE", "IMPORT_HISTORY",
  "CURVES", "CURVE_CHECK", "REFIT_CURVE", "AUDIT", "FEEDBACK_LIST", "FEEDBACK_SET", "FEEDBACK_ENABLE", "SETTINGS",
  "SET_STALE_HOURS",
]);
const NO_LEAGUE = new Set(["CREATE_LEAGUE", "AUDIT", "FEEDBACK_LIST", "FEEDBACK_SET", "FEEDBACK_ENABLE", "SETTINGS"]);

export async function handleOwner(request: Request, deps: OwnerDeps): Promise<Response> {
  if (request.method === "OPTIONS") return preflight();
  if (request.method !== "POST") return failure("Method not allowed.", 405);

  const body = await readJsonObject(request);
  if (!body) return failure("Request body must contain valid JSON.", 400);

  const action = typeof body.action === "string" ? body.action.trim().toUpperCase() : "";

  if (action === "SIGN_IN") return await signIn(body, deps);

  const token = typeof body.owner_token === "string" ? body.owner_token : "";
  if (!ownerTokenPattern.test(token)) return failure(signInRequired, 401);
  const hash = await sha256Hex(token);

  if (action === "CHECK") {
    const { data, error } = await deps.rpc("owner_session_check", { p_token_sha256: hash });
    if (error) return dbFailure(deps, "Owner session check", error);
    const row = firstRow(data);
    if (row?.valid !== true) return failure(signInRequired, 401);
    return jsonResponse({
      ok: true,
      signedIn: true,
      login: row.github_login ?? null,
      openSessions: row.open_sessions ?? 1,
    });
  }

  if (action === "SIGN_OUT" || action === "SIGN_OUT_EVERYWHERE") {
    const { data, error } = await deps.rpc("owner_sign_out", {
      p_token_sha256: hash,
      p_everywhere: action === "SIGN_OUT_EVERYWHERE",
    });
    if (error) return dbFailure(deps, "Owner sign-out", error);
    return jsonResponse({ ok: true, ended: typeof data === "number" ? data : 0 });
  }

  if (action === "LEAGUES") {
    const { data, error } = await deps.rpc("owner_web_leagues", { p_token_sha256: hash });
    if (error) return dbFailure(deps, "Owner league list", error);
    const rows = Array.isArray(data) ? (data as Record<string, unknown>[]) : [];
    return jsonResponse({
      ok: true,
      leagues: rows.map((r) => ({
        id: r.league_id,
        name: r.league_name,
        status: r.status,
        officialRuleset: r.official_ruleset,
        passwordSet: r.password_set,
        teams: r.teams,
        humanTeams: r.human_teams,
        activeTrades: r.active_trades,
        unreviewed: r.unreviewed,
        snallabotConnected: r.snallabot_connected,
        latestExport: r.latest_export,
        latestExportStatus: r.latest_export_status,
        latestExportComplete: r.latest_export_complete,
        createdAt: r.created_at,
        exportStatus: r.export_status ?? null,
        shadowTally: r.shadow_tally ?? null,
        currentDraftYear: r.current_draft_year ?? null,
      })),
    });
  }

  const leagueId = typeof body.league_id === "string" ? body.league_id.trim() : "";

  if (action === "SET_RULESET") {
    if (!uuidPattern.test(leagueId)) return failure("A valid league is required.", 400);
    const ruleset = body.ruleset;
    // v5.0 to v5.2: a page from before Web v5.4 (the database keeps them as v5.3).
    if (ruleset !== "v4.4" && ruleset !== "v5.0" && ruleset !== "v5.1" && ruleset !== "v5.2" && ruleset !== "v5.3") return failure("Ruleset must be v4.4 or v5.3.", 400);
    const confirmName = trimmedString(body.confirm_name, 100);
    if (!confirmName) return failure("Type the league name exactly to confirm.", 400);
    const { data, error } = await deps.rpc("owner_web_set_official_ruleset", {
      p_token_sha256: hash,
      p_league_id: leagueId,
      p_ruleset: ruleset,
      p_confirm_name: confirmName,
    });
    if (error) return dbFailure(deps, "Owner ruleset change", error);
    const row = firstRow(data);
    return jsonResponse({
      ok: true,
      league: { name: row?.league_name, officialRuleset: row?.official_ruleset, changed: row?.changed === true },
    });
  }

  if (action === "OPEN_COMMISSIONER") {
    if (!uuidPattern.test(leagueId)) return failure("A valid league is required.", 400);
    if (!deps.secret) {
      logger(deps)("ADMIN_SESSION_SECRET is unavailable.", null);
      return failure(unavailable, 500);
    }
    const { data, error } = await deps.rpc("owner_web_open_commissioner", {
      p_token_sha256: hash,
      p_league_id: leagueId,
    });
    if (error) return dbFailure(deps, "Owner commissioner access", error);
    const row = firstRow(data);
    if (typeof row?.league_id !== "string") return failure(unavailable, 500);
    const nowSeconds = deps.nowSeconds ? deps.nowSeconds() : Math.floor(Date.now() / 1000);
    const session = await createCommissionerSession(deps.secret, row.league_id, nowSeconds, undefined, true);
    return jsonResponse({
      ok: true,
      session: {
        token: session.token,
        expiresAt: session.expiresAt,
        leagueId: row.league_id,
        leagueName: row.league_name,
        owner: true,
      },
    });
  }

  if (WEB_ACTIONS.has(action)) {
    const hasLeague = body.league_id !== undefined && body.league_id !== null && body.league_id !== "";
    if (hasLeague && !uuidPattern.test(leagueId)) return failure("A valid league is required.", 400);
    if (!hasLeague && !NO_LEAGUE.has(action)) return failure("A valid league is required.", 400);
    const args = body.args === undefined || body.args === null ? {} : body.args;
    if (typeof args !== "object" || Array.isArray(args)) return failure("Invalid request.", 400);
    if (JSON.stringify(args).length > 4000) return failure("Request too large.", 413);
    const { data, error } = await deps.rpc("owner_web_action", {
      p_token_sha256: hash,
      p_action: action,
      p_league_id: hasLeague ? leagueId : null,
      p_args: args,
    });
    if (error) return dbFailure(deps, `Owner ${action}`, error);
    return jsonResponse({ ok: true, result: data ?? null });
  }

  return failure("Unknown owner action.", 400);
}

async function signIn(body: Record<string, unknown>, deps: OwnerDeps): Promise<Response> {
  const accessToken = typeof body.access_token === "string" ? body.access_token : "";
  if (accessToken.length < 20 || accessToken.length > 8192) {
    return failure("GitHub sign-in didn't complete. Try again.", 400);
  }

  let who: GithubSignIn | null = null;
  try {
    who = await deps.getSignIn(accessToken);
  } catch (error) {
    logger(deps)("GitHub sign-in check failed:", error);
  }
  if (!who) return failure("GitHub sign-in didn't complete. Try again.", 401);

  const removeUser = async () => {
    if (!deps.deleteAuthUser) return;
    try {
      await deps.deleteAuthUser(who!.authUserId);
    } catch (error) {
      logger(deps)("Removing a non-owner sign-in failed:", error);
    }
  };

  if (!who.githubUserId || !/^[0-9]{1,20}$/.test(who.githubUserId)) {
    await removeUser();
    return failure(notOwner, 403);
  }

  const token = deps.randomToken ? deps.randomToken() : newOwnerToken();
  const userAgent = typeof body.user_agent === "string" ? body.user_agent.slice(0, 300) : null;

  const { data, error } = await deps.rpc("owner_session_start", {
    p_token_sha256: await sha256Hex(token),
    p_github_user_id: who.githubUserId,
    p_github_login: who.login,
    p_user_agent: userAgent,
  });
  if (error) return dbFailure(deps, "Owner sign-in", error);

  const status = typeof data === "string" ? data : firstRow(data)?.owner_session_start;
  if (status === "OK") {
    return jsonResponse({ ok: true, session: { token, login: who.login } });
  }
  if (status === "NOT_OWNER") {
    await removeUser();
    return failure(notOwner, 403);
  }
  if (status === "NOT_SET") {
    return failure("No site owner is set up yet. Run owner_set_github_user in the SQL Editor first.", 403);
  }
  logger(deps)("Owner sign-in returned an unexpected result.", data);
  return failure(unavailable, 500);
}
