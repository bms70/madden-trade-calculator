// accept-trade request handling (Web v2.1; posture Web v4.0; shadow Web v4.5). index.ts wires in Supabase; this
// file has no Deno or Supabase APIs, so it is tested in Node.
//
// Every accepted release (v2.0 and v2.1, both Ruleset v4.4) is a league
// trade: league fields required, logged through submit_league_trade (trade,
// revision 0 and assets). The v1.5.0 plain-insert path was removed in v2.1.
//
// Web v5.5 league rules: the database refuses a trade the league doesn't allow.
// The commissioner (or the site owner in Owner mode) can log one anyway with
// override = { token, commissioner_name, reason }; the token is checked here.

import {
  failure,
  jsonResponse,
  preflight,
  readJsonObject,
  type Rpc,
  statusForDatabaseError,
  trimmedString,
} from "../_shared/http.ts";
import { sessionActorName, verifyCommissionerSession } from "../_shared/commissioner-session.ts";
import {
  tradeForStorage,
  validateLeagueFields,
  validateTradePayload,
} from "../_shared/trade-validation.ts";

export type AcceptTradeDeps = {
  rpc: Rpc;
  secret?: string;
  nowSeconds?: () => number;
  log?: (message: string, details: unknown) => void;
};

const notLogged = "Trade could not be logged. No historical record was created.";

function firstRow(data: unknown): Record<string, unknown> | null {
  const row = Array.isArray(data) ? data[0] : data;
  return typeof row === "object" && row !== null ? (row as Record<string, unknown>) : null;
}

export async function handleAcceptTrade(request: Request, deps: AcceptTradeDeps): Promise<Response> {
  const log = deps.log ?? ((message, details) => console.error(message, details));

  if (request.method === "OPTIONS") return preflight();
  if (request.method !== "POST") return failure("Method not allowed.", 405);

  const body = await readJsonObject(request);
  if (!body) return failure("Request body must contain valid JSON.", 400);

  const validation = validateTradePayload(body);
  if (!validation.valid) return failure(validation.message, 400);

  const trade = tradeForStorage(validation.trade);

  const league = validateLeagueFields(body);
  if (!league.valid) return failure(league.message, 400);

  const lookup = await deps.rpc("league_lookup", { p_name: league.fields.leagueName });

  if (lookup.error) {
    log("League lookup failed:", lookup.error);
    return failure(notLogged, 500);
  }

  const leagueRow = firstRow(lookup.data);
  if (!leagueRow) return failure("League not found.", 404);

  let override: { reason: string; by: string } | null = null;
  if (body.override !== undefined && body.override !== null) {
    const o = body.override as Record<string, unknown>;
    if (typeof o !== "object" || Array.isArray(o)) return failure("The commissioner override is invalid.", 400);
    if (!deps.secret) {
      log("ADMIN_SESSION_SECRET is unavailable.", null);
      return failure(notLogged, 500);
    }
    const session = await verifyCommissionerSession(
      o.token, deps.secret, deps.nowSeconds ? deps.nowSeconds() : undefined);
    if (!session.valid) return failure("Commissioner sign-in required.", 401, { reason: session.reason });
    if (session.payload.leagueId.toLowerCase() !== String(leagueRow.league_id).toLowerCase()) {
      return failure("This sign-in is for a different league.", 403);
    }
    const by = sessionActorName(o.commissioner_name, session.payload.owner === true);
    if (!by) return failure("Commissioner name must be 1 to 60 characters.", 400);
    const reason = trimmedString(o.reason, 500);
    if (!reason) return failure("Logging a blocked trade needs a reason of up to 500 characters.", 400);
    override = { reason, by };
  }

  const { data, error } = await deps.rpc("submit_league_trade", {
    p_league_id: leagueRow.league_id,
    p_submitting_team_id: league.fields.submittingTeamId,
    p_other_team_id: league.fields.otherTeamId,
    p_submitter_name: league.fields.submitterName,
    p_submitter_note: league.fields.submitterNote,
    p_trade: trade,
    p_posture: league.fields.posture,
    p_shadow: league.fields.shadow,
    ...(override ? { p_override_reason: override.reason, p_override_by: override.by } : {}),
  });

  if (error) {
    const status = statusForDatabaseError(error.code);
    log("League trade submission failed:", error);
    return failure(status === 500 ? notLogged : error.message, status);
  }

  const row = firstRow(data);
  if (!row) {
    log("League trade submission returned no row.", data);
    return failure(notLogged, 500);
  }

  return jsonResponse({
    ok: true,
    trade: {
      id: row.trade_id,
      tradeNumber: row.trade_number,
      acceptedAt: row.accepted_at,
      leagueName: leagueRow.league_name,
    },
  });
}
