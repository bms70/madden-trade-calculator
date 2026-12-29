// Request handling for the Web v2.0 commissioner functions:
//   commissioner-login, commissioner-session-check, review-trade,
//   commissioner-audit-log, commissioner-teams (v2.1),
//   commissioner-picks and commissioner-snapshots (v3.0),
//   commissioner-activity (v4.0), commissioner-shadow (v4.5)
// Each function's index.ts wires in Supabase and the secret; this file has no
// Deno or Supabase APIs, so it is tested in Node.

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
import {
  createCommissionerSession,
  sessionActorName,
  verifyCommissionerSession,
} from "./commissioner-session.ts";
import {
  SUPPORTED_RELEASES,
  tradeForStorage,
  validateShadow,
  validateTradePayload,
} from "./trade-validation.ts";

export type CommissionerDeps = {
  rpc: Rpc;
  secret: string | undefined;
  nowSeconds?: () => number;
  log?: (message: string, details: unknown) => void;
};

const unavailable = "Commissioner access is unavailable.";
const sessionRequired = "Commissioner sign-in required.";

function now(deps: CommissionerDeps): number {
  return deps.nowSeconds ? deps.nowSeconds() : Math.floor(Date.now() / 1000);
}

function logger(deps: CommissionerDeps) {
  return deps.log ?? ((message: string, details: unknown) => console.error(message, details));
}

function firstRow(data: unknown): Record<string, unknown> | null {
  const row = Array.isArray(data) ? data[0] : data;
  return typeof row === "object" && row !== null ? (row as Record<string, unknown>) : null;
}

// Common start: preflight, POST only, secret present, JSON object body.
async function begin(
  request: Request,
  deps: CommissionerDeps,
): Promise<{ response: Response } | { body: Record<string, unknown>; secret: string }> {
  if (request.method === "OPTIONS") return { response: preflight() };
  if (request.method !== "POST") return { response: failure("Method not allowed.", 405) };

  if (!deps.secret) {
    logger(deps)("ADMIN_SESSION_SECRET is unavailable.", null);
    return { response: failure(unavailable, 500) };
  }

  const body = await readJsonObject(request);
  if (!body) return { response: failure("Request body must contain valid JSON.", 400) };

  return { body, secret: deps.secret };
}

// Verifies the token; when the body names a league_id it must match the token.
async function requireSession(
  body: Record<string, unknown>,
  secret: string,
  deps: CommissionerDeps,
): Promise<{ response: Response } | { leagueId: string; expiresAt: number; owner: boolean }> {
  const session = await verifyCommissionerSession(body.token, secret, now(deps));

  if (!session.valid) {
    return { response: failure(sessionRequired, 401, { reason: session.reason }) };
  }

  if (
    body.league_id !== undefined &&
    (typeof body.league_id !== "string" ||
      body.league_id.toLowerCase() !== session.payload.leagueId.toLowerCase())
  ) {
    return { response: failure("This sign-in is for a different league.", 403) };
  }

  return {
    leagueId: session.payload.leagueId,
    expiresAt: session.payload.expiresAt,
    owner: session.payload.owner === true,
  };
}

function actorName(body: Record<string, unknown>, session: { owner: boolean }): string | null {
  return sessionActorName(body.commissioner_name, session.owner);
}

// ---------------------------------------------------------------------------
// commissioner-login: { league_name, password } -> session token for that league
// ---------------------------------------------------------------------------
export async function handleCommissionerLogin(request: Request, deps: CommissionerDeps): Promise<Response> {
  const start = await begin(request, deps);
  if ("response" in start) return start.response;
  const { body, secret } = start;

  const leagueName = trimmedString(body.league_name, 100);
  const password = typeof body.password === "string" ? body.password : "";

  if (!leagueName || password.length === 0 || password.length > 512) {
    return failure("Enter the league name and the commissioner password.", 400);
  }

  const { data, error } = await deps.rpc("commissioner_login", {
    p_league_name: leagueName,
    p_password: password,
  });

  if (error) {
    logger(deps)("Commissioner login failed:", error);
    return failure(unavailable, 500);
  }

  const row = firstRow(data);
  const status = row?.status;

  if (status === "OK" && typeof row?.league_id === "string") {
    const session = await createCommissionerSession(secret, row.league_id, now(deps));
    return jsonResponse({
      ok: true,
      session: {
        token: session.token,
        expiresAt: session.expiresAt,
        leagueId: row.league_id,
        leagueName: row.league_name,
      },
    });
  }

  if (status === "BAD") return failure("Wrong password.", 401);

  if (status === "LOCKED") {
    const retryAfter = typeof row?.retry_after_seconds === "number" ? row.retry_after_seconds : 900;
    return failure("Too many wrong passwords. Try again later.", 429, { retryAfterSeconds: retryAfter });
  }

  if (status === "NOT_SET") return failure("This league has no commissioner password yet.", 403);
  if (status === "UNKNOWN") return failure("League not found.", 404);

  logger(deps)("Commissioner login returned an unexpected result.", data);
  return failure(unavailable, 500);
}

// ---------------------------------------------------------------------------
// commissioner-session-check: { token, league_id? } -> still valid?
// ---------------------------------------------------------------------------
export async function handleCommissionerSessionCheck(request: Request, deps: CommissionerDeps): Promise<Response> {
  const start = await begin(request, deps);
  if ("response" in start) return start.response;

  const session = await requireSession(start.body, start.secret, deps);
  if ("response" in session) return session.response;

  return jsonResponse({
    ok: true,
    session: {
      leagueId: session.leagueId,
      expiresAt: new Date(session.expiresAt * 1000).toISOString(),
      owner: session.owner,
    },
  });
}

// ---------------------------------------------------------------------------
// review-trade: { token, league_id?, trade_id, action, commissioner_name,
//                 reason?, trade? (CORRECT only) }
// ---------------------------------------------------------------------------
const reviewActions = new Set(["REVIEW", "CORRECT", "REVERSE"]);

// Corrections are made in the calculator, so the same releases it submits.
const correctionReleases: Record<string, string[]> = SUPPORTED_RELEASES;

export async function handleReviewTrade(request: Request, deps: CommissionerDeps): Promise<Response> {
  const start = await begin(request, deps);
  if ("response" in start) return start.response;
  const { body, secret } = start;

  const session = await requireSession(body, secret, deps);
  if ("response" in session) return session.response;

  const tradeId = typeof body.trade_id === "string" ? body.trade_id.trim() : "";
  if (!uuidPattern.test(tradeId)) return failure("A valid trade is required.", 400);

  const action = typeof body.action === "string" ? body.action.trim().toUpperCase() : "";
  if (!reviewActions.has(action)) return failure("Unknown review action.", 400);

  const commissionerName = actorName(body, session);
  if (!commissionerName) return failure("Commissioner name must be 1 to 60 characters.", 400);

  let reason: string | null = null;
  if (body.reason !== undefined && body.reason !== null) {
    if (typeof body.reason !== "string") return failure("The reason must be text.", 400);
    const trimmed = body.reason.trim();
    if (trimmed.length > 500) return failure("The reason must be 500 characters or fewer.", 400);
    reason = trimmed.length > 0 ? trimmed : null;
  }

  if ((action === "CORRECT" || action === "REVERSE") && !reason) {
    return failure(action === "CORRECT" ? "A correction needs a reason." : "Reversing a trade needs a reason.", 400);
  }

  let trade: Record<string, unknown> | null = null;

  if (action === "CORRECT") {
    const validation = validateTradePayload(body.trade, correctionReleases);
    if (!validation.valid) return failure(validation.message, 400);
    trade = tradeForStorage(validation.trade);
  }

  const { data, error } = await deps.rpc("review_league_trade", {
    p_league_id: session.leagueId,
    p_trade_id: tradeId,
    p_action: action,
    p_commissioner_name: commissionerName,
    p_reason: reason,
    p_trade: trade,
  });

  if (error) {
    const status = statusForDatabaseError(error.code);
    logger(deps)("Trade review failed:", error);
    return failure(status === 500 ? "The trade could not be updated." : error.message, status);
  }

  const row = firstRow(data);
  if (!row) {
    logger(deps)("Trade review returned no row.", data);
    return failure("The trade could not be updated.", 500);
  }

  return jsonResponse({
    ok: true,
    trade: {
      id: row.trade_id,
      tradeNumber: row.trade_number,
      reviewStatus: row.review_status,
      currentRevision: row.current_revision,
    },
  });
}

// ---------------------------------------------------------------------------
// commissioner-audit-log: { token, league_id?, limit? } -> this league's events
// ---------------------------------------------------------------------------
export async function handleCommissionerAuditLog(request: Request, deps: CommissionerDeps): Promise<Response> {
  const start = await begin(request, deps);
  if ("response" in start) return start.response;
  const { body, secret } = start;

  const session = await requireSession(body, secret, deps);
  if ("response" in session) return session.response;

  let limit = 200;
  if (body.limit !== undefined) {
    if (typeof body.limit !== "number" || !Number.isInteger(body.limit) || body.limit < 1 || body.limit > 1000) {
      return failure("The limit must be a whole number from 1 to 1000.", 400);
    }
    limit = body.limit;
  }

  const { data, error } = await deps.rpc("league_audit_log", {
    p_league_id: session.leagueId,
    p_limit: limit,
  });

  if (error) {
    logger(deps)("Audit log retrieval failed:", error);
    return failure("Audit log could not be loaded.", 500);
  }

  const rows = Array.isArray(data) ? data : [];

  return jsonResponse({
    ok: true,
    events: rows.map((row: Record<string, unknown>) => ({
      occurredAt: row.occurred_at,
      action: row.action,
      tradeNumber: row.trade_number,
      actorRole: row.actor_role,
      actorName: row.actor_name,
      reason: row.reason,
      details: row.details,
    })),
  });
}

// ---------------------------------------------------------------------------
// commissioner-teams (Web v2.1):
//   { token, league_id?, action: "LIST" }  -> the league's teams with owner labels
//   { token, league_id?, action: "UPDATE", team_id, controlled_by: "USER"|"CPU",
//     owner_label?, commissioner_name }   -> one team updated (audited)
// Web v5.5 league rules (LIST also returns them as rules):
//   { ..., action: "SET_RULES", captains, verdicts, commissioner_name }
//   { ..., action: "SET_CAPTAIN", team_id, side: "OFFENSE"|"DEFENSE", roster_id|null,
//     reason? (required to change a captain), commissioner_name }
// ---------------------------------------------------------------------------
export async function handleCommissionerTeams(request: Request, deps: CommissionerDeps): Promise<Response> {
  const start = await begin(request, deps);
  if ("response" in start) return start.response;
  const { body, secret } = start;

  const session = await requireSession(body, secret, deps);
  if ("response" in session) return session.response;

  const action = typeof body.action === "string" ? body.action.trim().toUpperCase() : "LIST";

  if (action === "LIST") {
    const [{ data, error }, rules] = await Promise.all([
      deps.rpc("commissioner_league_teams", { p_league_id: session.leagueId }),
      deps.rpc("league_rules_json", { p_league_id: session.leagueId }),
    ]);
    if (rules.error) logger(deps)("League rules failed:", rules.error);

    if (error) {
      logger(deps)("Team list failed:", error);
      return failure("The team list could not be loaded.", 500);
    }

    const rows = Array.isArray(data) ? data : [];

    return jsonResponse({
      ok: true,
      teams: rows.map((row: Record<string, unknown>) => ({
        teamId: row.team_id,
        abbreviation: row.abbreviation,
        cityName: row.city_name,
        nickname: row.nickname,
        division: row.division,
        controlledBy: row.controlled_by,
        ownerLabel: row.owner_label,
        updatedAt: row.updated_at,
      })),
      rules: rules.error ? null : rules.data ?? null,
    });
  }

  if (action === "SET_RULES" || action === "SET_CAPTAIN") return await saveLeagueRules(action, body, session, deps);
  if (action !== "UPDATE") return failure("Unknown team action.", 400);

  const teamId = typeof body.team_id === "string" ? body.team_id.trim() : "";
  if (!uuidPattern.test(teamId)) return failure("A valid team is required.", 400);

  let control = typeof body.controlled_by === "string" ? body.controlled_by.trim().toUpperCase() : "";
  if (control === "HUMAN") control = "USER";
  if (control !== "USER" && control !== "CPU") return failure("Choose Human or CPU.", 400);

  let ownerLabel: string | null = null;
  if (body.owner_label !== undefined && body.owner_label !== null) {
    if (typeof body.owner_label !== "string") return failure("The owner label must be text.", 400);
    const trimmed = body.owner_label.trim();
    if (trimmed.length > 60) return failure("The owner label must be 60 characters or fewer.", 400);
    ownerLabel = trimmed.length > 0 ? trimmed : null;
  }

  const commissionerName = actorName(body, session);
  if (!commissionerName) return failure("Commissioner name must be 1 to 60 characters.", 400);

  const { data, error } = await deps.rpc("commissioner_update_team", {
    p_league_id: session.leagueId,
    p_team_id: teamId,
    p_controlled_by: control,
    p_owner_label: ownerLabel,
    p_commissioner_name: commissionerName,
  });

  if (error) {
    const status = statusForDatabaseError(error.code);
    logger(deps)("Team update failed:", error);
    return failure(status === 500 ? "The team could not be updated." : error.message, status);
  }

  const row = firstRow(data);
  if (!row) {
    logger(deps)("Team update returned no row.", data);
    return failure("The team could not be updated.", 500);
  }

  return jsonResponse({
    ok: true,
    team: {
      teamId: row.team_id,
      abbreviation: row.abbreviation,
      controlledBy: row.controlled_by,
      ownerLabel: row.owner_label,
      changed: row.changed === true,
    },
  });
}

async function saveLeagueRules(
  action: string,
  body: Record<string, unknown>,
  session: { leagueId: string; owner: boolean },
  deps: CommissionerDeps,
): Promise<Response> {
  const name = actorName(body, session);
  if (!name) return failure("Commissioner name must be 1 to 60 characters.", 400);

  let result;
  if (action === "SET_RULES") {
    if (typeof body.captains !== "boolean" || typeof body.verdicts !== "boolean") {
      return failure("Choose on or off for each rule.", 400);
    }
    result = await deps.rpc("commissioner_set_league_rules", {
      p_league_id: session.leagueId,
      p_captains: body.captains,
      p_verdicts: body.verdicts,
      p_commissioner_name: name,
    });
  } else {
    const teamId = typeof body.team_id === "string" ? body.team_id.trim() : "";
    if (!uuidPattern.test(teamId)) return failure("A valid team is required.", 400);
    if (body.side !== "OFFENSE" && body.side !== "DEFENSE") {
      return failure("Choose the offensive or defensive captain.", 400);
    }
    const rosterId = body.roster_id ?? null;
    if (rosterId !== null && (typeof rosterId !== "number" || !Number.isSafeInteger(rosterId) || rosterId <= 0)) {
      return failure("Choose a player from the list.", 400);
    }
    const reason = body.reason === undefined || body.reason === null ? "" : body.reason;
    if (typeof reason !== "string" || reason.trim().length > 500) {
      return failure("The reason must be 500 characters or fewer.", 400);
    }
    result = await deps.rpc("commissioner_set_captain", {
      p_league_id: session.leagueId,
      p_team_id: teamId,
      p_side: body.side,
      p_roster_id: rosterId,
      p_reason: reason.trim() || null,
      p_commissioner_name: name,
    });
  }

  if (result.error) {
    const status = statusForDatabaseError(result.error.code);
    logger(deps)("League rules update failed:", result.error);
    return failure(status === 500 ? "The league rules could not be updated." : result.error.message, status);
  }
  return jsonResponse({ ok: true, rules: result.data });
}

// ---------------------------------------------------------------------------
// commissioner-picks (Web v3.0):
//   { token, league_id?, action: "LIST" }  -> current draft year, rollover hint, active picks;
//       Web v5.1 also: lastRollover (the newest Draft complete, automatic or not) and
//       exportStatus (stale / incomplete), after running a due automatic rollover
//   { token, league_id?, action: "SET_OWNER", pick_id, owner_team_id, commissioner_name }
//   { token, league_id?, action: "DRAFT_COMPLETE", expected_year, commissioner_name }
// ---------------------------------------------------------------------------
export async function handleCommissionerPicks(request: Request, deps: CommissionerDeps): Promise<Response> {
  const start = await begin(request, deps);
  if ("response" in start) return start.response;
  const { body, secret } = start;

  const session = await requireSession(body, secret, deps);
  if ("response" in session) return session.response;

  const action = typeof body.action === "string" ? body.action.trim().toUpperCase() : "LIST";

  if (action === "LIST") {
    // Web v5.1: a due automatic rollover runs first, so the list is after it.
    let status: Record<string, unknown> | null = null;
    const statusResult = await deps.rpc("commissioner_league_status", { p_league_id: session.leagueId });
    if (statusResult.error) {
      logger(deps)("League status failed:", statusResult.error);
    } else if (statusResult.data && typeof statusResult.data === "object" && !Array.isArray(statusResult.data)) {
      status = statusResult.data as Record<string, unknown>;
    }
    const { data, error } = await deps.rpc("commissioner_draft_picks", { p_league_id: session.leagueId });
    if (error) {
      logger(deps)("Pick list failed:", error);
      return failure("The draft picks could not be loaded.", 500);
    }
    const rows = Array.isArray(data) ? data as Record<string, unknown>[] : [];
    const first = rows[0];
    return jsonResponse({
      ok: true,
      currentDraftYear: first ? first.current_draft_year : null,
      rolloverDue: first ? first.rollover_due === true : false,
      latestSeason: first ? first.latest_season ?? null : null,
      lastRollover: status ? status.last_rollover ?? null : null,
      exportStatus: status ? status.export ?? null : null,
      picks: rows.map((row) => ({
        pickId: row.pick_id,
        draftYear: row.draft_year,
        round: row.round,
        originalTeamId: row.original_team_id,
        originalAbbreviation: row.original_abbreviation,
        ownerTeamId: row.owner_team_id,
        ownerAbbreviation: row.owner_abbreviation,
      })),
    });
  }

  const commissionerName = actorName(body, session);

  if (action === "SET_OWNER") {
    const pickId = typeof body.pick_id === "string" ? body.pick_id.trim() : "";
    const ownerTeamId = typeof body.owner_team_id === "string" ? body.owner_team_id.trim() : "";
    if (!uuidPattern.test(pickId)) return failure("A valid pick is required.", 400);
    if (!uuidPattern.test(ownerTeamId)) return failure("A valid team is required.", 400);
    if (!commissionerName) return failure("Commissioner name must be 1 to 60 characters.", 400);

    const { data, error } = await deps.rpc("commissioner_set_pick_owner", {
      p_league_id: session.leagueId,
      p_pick_id: pickId,
      p_owner_team_id: ownerTeamId,
      p_commissioner_name: commissionerName,
    });
    if (error) {
      const status = statusForDatabaseError(error.code);
      logger(deps)("Pick owner change failed:", error);
      return failure(status === 500 ? "The pick could not be updated." : error.message, status);
    }
    const row = firstRow(data);
    if (!row) return failure("The pick could not be updated.", 500);
    return jsonResponse({
      ok: true,
      pick: {
        pickId: row.pick_id,
        ownerTeamId: row.owner_team_id,
        ownerAbbreviation: row.owner_abbreviation,
        changed: row.changed === true,
      },
    });
  }

  if (action === "DRAFT_COMPLETE") {
    const expected = body.expected_year;
    if (typeof expected !== "number" || !Number.isInteger(expected) || expected < 2000 || expected > 2200) {
      return failure("The current draft year is required.", 400);
    }
    if (!commissionerName) return failure("Commissioner name must be 1 to 60 characters.", 400);

    const { data, error } = await deps.rpc("commissioner_draft_complete", {
      p_league_id: session.leagueId,
      p_expected_year: expected,
      p_commissioner_name: commissionerName,
    });
    if (error) {
      const status = statusForDatabaseError(error.code);
      logger(deps)("Draft complete failed:", error);
      return failure(status === 500 ? "The draft couldn't be marked complete." : error.message, status);
    }
    const row = firstRow(data);
    if (!row) return failure("The draft couldn't be marked complete.", 500);
    return jsonResponse({
      ok: true,
      draft: {
        currentDraftYear: row.current_draft_year,
        picksRetired: row.picks_retired,
        picksCreated: row.picks_created,
      },
    });
  }

  return failure("Unknown pick action.", 400);
}

// ---------------------------------------------------------------------------
// commissioner-snapshots (Web v3.0):
//   { token, league_id?, action: "LIST" }  -> the newest exports with health
//   { token, league_id?, action: "MARK_CURRENT", snapshot_id, commissioner_name }
// ---------------------------------------------------------------------------
export async function handleCommissionerSnapshots(request: Request, deps: CommissionerDeps): Promise<Response> {
  const start = await begin(request, deps);
  if ("response" in start) return start.response;
  const { body, secret } = start;

  const session = await requireSession(body, secret, deps);
  if ("response" in session) return session.response;

  const action = typeof body.action === "string" ? body.action.trim().toUpperCase() : "LIST";

  if (action === "LIST") {
    const { data, error } = await deps.rpc("commissioner_snapshots", { p_league_id: session.leagueId, p_limit: 10 });
    if (error) {
      logger(deps)("Snapshot list failed:", error);
      return failure("The exports could not be loaded.", 500);
    }
    const rows = Array.isArray(data) ? data as Record<string, unknown>[] : [];
    return jsonResponse({
      ok: true,
      snapshots: rows.map((row) => ({
        snapshotId: row.snapshot_id,
        receivedAt: row.first_received_at,
        status: row.status,
        season: row.season,
        stageIndex: row.stage_index,
        week: row.week,
        rostersReceived: row.rosters_received,
        teamsInLeague: row.teams_in_league,
        missingRosters: row.missing_roster_count,
        complete: row.complete === true,
        players: row.players,
        freeAgents: row.free_agents,
        historyFailed: row.history_failed,
        isCurrent: row.is_current === true,
      })),
    });
  }

  if (action !== "MARK_CURRENT") return failure("Unknown export action.", 400);

  const snapshotId = typeof body.snapshot_id === "string" ? body.snapshot_id.trim() : "";
  if (!uuidPattern.test(snapshotId)) return failure("A valid export is required.", 400);
  const commissionerName = actorName(body, session);
  if (!commissionerName) return failure("Commissioner name must be 1 to 60 characters.", 400);

  const { data, error } = await deps.rpc("commissioner_mark_snapshot_current", {
    p_league_id: session.leagueId,
    p_snapshot_id: snapshotId,
    p_commissioner_name: commissionerName,
  });
  if (error) {
    const status = statusForDatabaseError(error.code);
    logger(deps)("Mark current failed:", error);
    return failure(status === 500 ? "The export couldn't be marked current." : error.message, status);
  }
  const row = firstRow(data);
  if (!row) return failure("The export couldn't be marked current.", 500);
  return jsonResponse({
    ok: true,
    snapshot: { snapshotId: row.snapshot_id, season: row.season, week: row.week, changed: row.changed === true },
  });
}

// ---------------------------------------------------------------------------
// commissioner-activity (Web v4.0):
//   { token, league_id?, action: "LIST" }  -> recent roster moves and trades to check
//   { token, league_id?, action: "MARK_HANDLED", roster_id, to_snapshot_id, handled, note?, commissioner_name }
//   { token, league_id?, action: "CANDIDATES", trade_id }  -> players who could be in that trade
//   { token, league_id?, action: "LINK_PLAYER", trade_id, asset_ref, roster_id|null, commissioner_name }
// ---------------------------------------------------------------------------
export async function handleCommissionerActivity(request: Request, deps: CommissionerDeps): Promise<Response> {
  const start = await begin(request, deps);
  if ("response" in start) return start.response;
  const { body, secret } = start;

  const session = await requireSession(body, secret, deps);
  if ("response" in session) return session.response;

  const action = typeof body.action === "string" ? body.action.trim().toUpperCase() : "LIST";
  const fail = (error: { code?: string; message: string }, fallback: string, what: string) => {
    const status = statusForDatabaseError(error.code);
    logger(deps)(what, error);
    return failure(status === 500 ? fallback : error.message, status);
  };

  if (action === "LIST") {
    const [moves, issues] = await Promise.all([
      deps.rpc("commissioner_roster_moves", { p_league_id: session.leagueId, p_exports: 4 }),
      deps.rpc("commissioner_ledger_issues", { p_league_id: session.leagueId }),
    ]);
    if (moves.error) return fail(moves.error, "League activity could not be loaded.", "Roster moves failed:");
    if (issues.error) return fail(issues.error, "League activity could not be loaded.", "Ledger issues failed:");
    const rows = (data: unknown) => (Array.isArray(data) ? data as Record<string, unknown>[] : []);
    return jsonResponse({
      ok: true,
      moves: rows(moves.data).map((r) => ({
        toSnapshotId: r.to_snapshot_id,
        receivedAt: r.received_at,
        fromWeek: r.from_week,
        toSeason: r.to_season,
        toWeek: r.to_week,
        rosterId: r.roster_id,
        player: r.player,
        pos: r.pos,
        ovr: r.ovr,
        fromTeam: r.from_team,
        fromStatus: r.from_status,
        fromControl: r.from_control,
        toTeam: r.to_team,
        toStatus: r.to_status,
        toControl: r.to_control,
        status: r.status,
        checkThis: r.check_this === true,
        contractChanged: r.contract_changed,
        loggedTradeNumber: r.logged_trade_number,
        handledBy: r.handled_by,
        handledNote: r.handled_note,
        handledAt: r.handled_at,
      })),
      issues: rows(issues.data).map((r) => ({
        tradeId: r.trade_id,
        tradeNumber: r.trade_number,
        acceptedAt: r.accepted_at,
        reviewStatus: r.review_status,
        assetRef: r.asset_ref,
        fromTeam: r.from_team,
        toTeam: r.to_team,
        asset: r.asset,
        pos: r.pos,
        ovr: r.ovr,
        matchStatus: r.match_status,
        matchedPlayer: r.matched_player,
        rosterId: r.roster_id,
        seenInGame: r.seen_in_game,
        issue: r.issue,
      })),
    });
  }

  const commissionerName = actorName(body, session);
  const rosterId = body.roster_id;
  const validRoster = (v: unknown) => typeof v === "number" && Number.isInteger(v) && v > 0;

  if (action === "MARK_HANDLED") {
    const snapshotId = typeof body.to_snapshot_id === "string" ? body.to_snapshot_id.trim() : "";
    if (!validRoster(rosterId)) return failure("A valid player is required.", 400);
    if (!uuidPattern.test(snapshotId)) return failure("A valid export is required.", 400);
    if (typeof body.handled !== "boolean") return failure("Say whether the move is handled.", 400);
    let note: string | null = null;
    if (body.note !== undefined && body.note !== null) {
      if (typeof body.note !== "string") return failure("The note must be text.", 400);
      const trimmed = body.note.trim();
      if (trimmed.length > 300) return failure("The note must be 300 characters or fewer.", 400);
      note = trimmed.length ? trimmed : null;
    }
    if (!commissionerName) return failure("Commissioner name must be 1 to 60 characters.", 400);
    const { data, error } = await deps.rpc("commissioner_mark_move_handled", {
      p_league_id: session.leagueId,
      p_roster_id: rosterId,
      p_to_snapshot_id: snapshotId,
      p_handled: body.handled,
      p_note: note,
      p_commissioner_name: commissionerName,
    });
    if (error) return fail(error, "The move could not be updated.", "Mark handled failed:");
    const row = firstRow(data);
    if (!row) return failure("The move could not be updated.", 500);
    return jsonResponse({ ok: true, move: { handled: row.handled === true, changed: row.changed === true } });
  }

  const tradeId = typeof body.trade_id === "string" ? body.trade_id.trim() : "";

  if (action === "CANDIDATES") {
    if (!uuidPattern.test(tradeId)) return failure("A valid trade is required.", 400);
    const { data, error } = await deps.rpc("commissioner_player_candidates", {
      p_league_id: session.leagueId,
      p_trade_id: tradeId,
    });
    if (error) return fail(error, "The players could not be loaded.", "Player candidates failed:");
    const rows = Array.isArray(data) ? data as Record<string, unknown>[] : [];
    return jsonResponse({
      ok: true,
      players: rows.map((r) => ({ rosterId: r.roster_id, player: r.player, pos: r.pos, ovr: r.ovr, age: r.age, team: r.team })),
    });
  }

  if (action === "LINK_PLAYER") {
    const assetRef = typeof body.asset_ref === "string" ? body.asset_ref.trim().toUpperCase() : "";
    if (!uuidPattern.test(tradeId)) return failure("A valid trade is required.", 400);
    if (!/^[SO][0-9]{1,2}$/.test(assetRef)) return failure("A valid asset is required.", 400);
    if (rosterId !== null && !validRoster(rosterId)) return failure("A valid player is required.", 400);
    if (!commissionerName) return failure("Commissioner name must be 1 to 60 characters.", 400);
    const { data, error } = await deps.rpc("commissioner_link_trade_player", {
      p_league_id: session.leagueId,
      p_trade_id: tradeId,
      p_asset_ref: assetRef,
      p_roster_id: rosterId,
      p_commissioner_name: commissionerName,
    });
    if (error) return fail(error, "The player could not be linked.", "Link player failed:");
    const row = firstRow(data);
    if (!row) return failure("The player could not be linked.", 500);
    return jsonResponse({
      ok: true,
      link: { assetRef: row.asset_ref, matchStatus: row.match_status, matchedPlayer: row.matched_player, rosterId: row.roster_id },
    });
  }

  return failure("Unknown activity action.", 400);
}

// ---------------------------------------------------------------------------
// commissioner-shadow (Web v4.5): Ruleset v5.0 shadow mode
//   LIST:      every non-reversed trade with its v4.4 result, shadow result
//              and call (the browser compares and filters)
//   CALL:      { trade_id, revision, call: V44_RIGHT | V5_RIGHT | NEITHER | null, note? }
//   RECOMPUTE: { trade_id, revision, shadow } computed in the commissioner's browser
// ---------------------------------------------------------------------------
const shadowCalls = new Set(["V44_RIGHT", "V5_RIGHT", "NEITHER"]);

export async function handleCommissionerShadow(request: Request, deps: CommissionerDeps): Promise<Response> {
  const start = await begin(request, deps);
  if ("response" in start) return start.response;
  const { body, secret } = start;

  const session = await requireSession(body, secret, deps);
  if ("response" in session) return session.response;

  const action = typeof body.action === "string" ? body.action.trim().toUpperCase() : "LIST";
  const fail = (error: { code?: string; message: string }, fallback: string, what: string) => {
    const status = statusForDatabaseError(error.code);
    logger(deps)(what, error);
    return failure(status === 500 ? fallback : error.message, status);
  };

  if (action === "LIST") {
    const { data, error } = await deps.rpc("commissioner_shadow_list", { p_league_id: session.leagueId });
    if (error) return fail(error, "The Shadow list could not be loaded.", "Shadow list failed:");
    const rows = Array.isArray(data) ? data as Record<string, unknown>[] : [];
    return jsonResponse({
      ok: true,
      trades: rows.map((r) => ({
        tradeId: r.trade_id,
        tradeNumber: r.trade_number,
        acceptedAt: r.accepted_at,
        reviewStatus: r.review_status,
        currentRevision: r.current_revision,
        submittingTeam: r.submitting_team,
        submittingControl: r.submitting_control,
        otherTeam: r.other_team,
        otherControl: r.other_control,
        userTeamAssets: r.user_team_assets,
        cpuTeamAssets: r.cpu_team_assets,
        userAdjustedValue: r.user_adjusted_value,
        cpuAdjustedValue: r.cpu_adjusted_value,
        verdict: r.verdict,
        evaluationMode: r.evaluation_mode,
        posture: r.posture,
        shadow: r.shadow,
        call: r.call,
        callNote: r.call_note,
        calledBy: r.called_by,
        calledAt: r.called_at,
        staleCall: r.stale_call,
        rulesetVersion: r.ruleset_version,
      })),
    });
  }

  const tradeId = typeof body.trade_id === "string" ? body.trade_id.trim() : "";
  if (!uuidPattern.test(tradeId)) return failure("A valid trade is required.", 400);
  const revision = body.revision;
  if (typeof revision !== "number" || !Number.isInteger(revision) || revision < 0) {
    return failure("A valid revision is required.", 400);
  }
  const commissionerName = actorName(body, session);
  if (!commissionerName) return failure("Commissioner name must be 1 to 60 characters.", 400);

  if (action === "CALL") {
    let call: string | null = null;
    if (body.call !== null && body.call !== undefined) {
      call = typeof body.call === "string" ? body.call.trim().toUpperCase() : "";
      if (!shadowCalls.has(call)) return failure("Unknown call.", 400);
    }
    let note: string | null = null;
    if (body.note !== undefined && body.note !== null) {
      if (typeof body.note !== "string") return failure("The note must be text.", 400);
      const trimmed = body.note.trim();
      if (trimmed.length > 300) return failure("The note must be 300 characters or fewer.", 400);
      note = trimmed.length ? trimmed : null;
    }
    const { data, error } = await deps.rpc("commissioner_shadow_call", {
      p_league_id: session.leagueId,
      p_trade_id: tradeId,
      p_revision: revision,
      p_call: call,
      p_note: note,
      p_commissioner_name: commissionerName,
    });
    if (error) return fail(error, "The call could not be saved.", "Shadow call failed:");
    const row = firstRow(data);
    if (!row) return failure("The call could not be saved.", 500);
    return jsonResponse({ ok: true, call: { call: row.call ?? null, revision: row.revision } });
  }

  if (action === "RECOMPUTE") {
    const check = validateShadow(body.shadow);
    if (!check.valid || !check.shadow) return failure("The shadow result is invalid.", 400);
    const { data, error } = await deps.rpc("commissioner_shadow_recompute", {
      p_league_id: session.leagueId,
      p_trade_id: tradeId,
      p_revision: revision,
      p_shadow: check.shadow,
      p_commissioner_name: commissionerName,
    });
    if (error) return fail(error, "The trade could not be recomputed.", "Shadow recompute failed:");
    const row = firstRow(data);
    if (!row) return failure("The trade could not be recomputed.", 500);
    return jsonResponse({ ok: true, shadow: { revision: row.revision, verdict: row.verdict } });
  }

  return failure("Unknown Shadow action.", 400);
}

// ---------------------------------------------------------------------------
// commissioner-feedback (Web v5.1): feedback members sent to this league's
// commissioner (the site owner sees it too, in Owner mode).
//   { token, league_id?, action: "LIST" }  -> { feedback: [...] }
//   { token, league_id?, action: "MARK", feedback_id, status, note?, commissioner_name }
// ---------------------------------------------------------------------------
const feedbackStatuses = new Set(["NEW", "SEEN", "DONE"]);

export async function handleCommissionerFeedback(request: Request, deps: CommissionerDeps): Promise<Response> {
  const start = await begin(request, deps);
  if ("response" in start) return start.response;
  const { body, secret } = start;

  const session = await requireSession(body, secret, deps);
  if ("response" in session) return session.response;

  const action = typeof body.action === "string" ? body.action.trim().toUpperCase() : "LIST";

  if (action === "LIST") {
    const { data, error } = await deps.rpc("commissioner_feedback", { p_league_id: session.leagueId });
    if (error) {
      logger(deps)("Feedback list failed:", error);
      return failure("Feedback could not be loaded.", 500);
    }
    const rows = Array.isArray(data) ? data as Record<string, unknown>[] : [];
    return jsonResponse({
      ok: true,
      feedback: rows.map((row) => ({
        id: row.feedback_id,
        createdAt: row.created_at,
        kind: row.kind,
        message: row.message,
        name: row.name ?? null,
        trade: row.trade ?? null,
        status: row.status,
        note: row.note ?? null,
        markedBy: row.marked_by ?? null,
        markedAt: row.marked_at ?? null,
      })),
    });
  }

  if (action === "MARK") {
    const feedbackId = typeof body.feedback_id === "string" ? body.feedback_id.trim() : "";
    const status = typeof body.status === "string" ? body.status.trim().toUpperCase() : "";
    if (!uuidPattern.test(feedbackId)) return failure("A valid feedback item is required.", 400);
    if (!feedbackStatuses.has(status)) return failure("Status must be New, Seen or Done.", 400);
    if (body.note !== undefined && body.note !== null && typeof body.note !== "string") {
      return failure("The note must be text.", 400);
    }
    const noteText = typeof body.note === "string" ? body.note.trim() : "";
    if (noteText.length > 500) return failure("The note must be 500 characters or fewer.", 400);
    const note = noteText || null;
    const commissionerName = actorName(body, session);
    if (!commissionerName) return failure("Commissioner name must be 1 to 60 characters.", 400);

    const { data, error } = await deps.rpc("commissioner_feedback_mark", {
      p_league_id: session.leagueId,
      p_feedback_id: feedbackId,
      p_status: status,
      p_note: note,
      p_commissioner_name: commissionerName,
    });
    if (error) {
      const code = statusForDatabaseError(error.code);
      logger(deps)("Feedback mark failed:", error);
      return failure(code === 500 ? "The feedback couldn't be updated." : error.message, code);
    }
    const row = firstRow(data);
    return jsonResponse({ ok: true, feedback: { id: row?.feedback_id ?? feedbackId, status: row?.status ?? status } });
  }

  return failure("Unknown feedback action.", 400);
}
