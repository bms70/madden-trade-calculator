// Trade payload validation, shared by accept-trade and review-trade.
// The trade checks are moved unchanged from accept-trade (v1.5.0); v2.0 adds
// the league fields. No Deno or Supabase APIs here (tested in Node).

import { trimmedString, uuidPattern } from "./http.ts";

// Accepted Web Release / Ruleset pairs. Every accepted pair is a league
// release (league fields required).
//   v5.5 / v5.3   current site, a league on Ruleset v5.3 (the default)
//   v5.5 / v5.2, v5.1, v5.0   current site, corrections of trades logged under them
//   v5.4          the site before v5.5, same rulesets (until the cleanup)
//   v5.5 / v4.4   current site, a league switched back to v4.4 in Owner mode,
//                 and corrections of trades logged under v4.4 (each trade is
//                 corrected under its own ruleset). The database checks a new
//                 submission's ruleset against the league's official one.
// No longer accepted: v5.3 (v5.4 cleanup, 2026-12-28), v5.2 (v5.3 cleanup, 2026-12-28), v5.1 (v5.2 cleanup, 2026-12-26), v5.0 (v5.1 cleanup, 2026-11-29), v4.5 (v5.0 cleanup, 2026-11-29), v4.0 (2026-11-29)
// and v3.1 and earlier (2026-11-27).
// A page left open from before an update says "Unsupported Web Release
// version"; the member reloads and submits again.
export const SUPPORTED_RELEASES: Record<string, string[]> = {
  "v5.5": ["v5.3", "v5.2", "v5.1", "v5.0", "v4.4"],
  "v5.4": ["v5.3", "v5.2", "v5.1", "v5.0", "v4.4"],
};

const allowedVerdicts = new Set(["FAIR", "QUESTIONABLE", "UNFAIR", "LEAGUE-BREAKING"]);
// TOP_PICK: Ruleset v5.3, a human team moving up to 1.01-1.15.
// LIKE_FOR_LIKE_SWAP: the Ruleset v5.0 even path for a same-position swap within 5%.
const allowedModes = new Set(["DRAFT_ONLY", "POSITIVE_PLAYER_TIE", "NO_ELIGIBLE_PLAYER", "DIRECTIONAL", "LIKE_FOR_LIKE_SWAP", "TOP_PICK"]);
const allowedProtectionTiers = new Set(["STANDARD", "CORNERSTONE", "ELITE_QB"]);

// The fields stored for every trade (the accept-trade v1.5.0 insert list).
export const TRADE_FIELDS = [
  "web_release",
  "ruleset_version",
  "user_team_assets",
  "cpu_team_assets",
  "user_raw_value",
  "cpu_raw_value",
  "user_adjusted_value",
  "cpu_adjusted_value",
  "adjusted_gap",
  "verdict",
  "evaluation_mode",
  "protection_tier",
  "required_target",
  "fair_maximum",
  "trade_intelligence",
  "suggested_correction",
] as const;

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isAssetArray(value: unknown): value is unknown[] {
  return Array.isArray(value) && value.length >= 1 && value.length <= 6;
}

function isOptionalFiniteNumber(value: unknown): boolean {
  return value === null || isFiniteNumber(value);
}

export type TradeValidation =
  | { valid: true; trade: Record<string, unknown> }
  | { valid: false; message: string };

export function validateTradePayload(
  value: unknown,
  supportedReleases: Record<string, string[]> = SUPPORTED_RELEASES,
): TradeValidation {
  if (!isPlainObject(value)) {
    return { valid: false, message: "Trade payload must be an object." };
  }

  const trade = value;

  if (
    typeof trade.web_release !== "string" ||
    !Object.hasOwn(supportedReleases, trade.web_release)
  ) {
    return { valid: false, message: "Unsupported Web Release version." };
  }

  if (typeof trade.ruleset_version !== "string" || !supportedReleases[trade.web_release].includes(trade.ruleset_version)) {
    return { valid: false, message: "Unsupported Ruleset version." };
  }

  if (!isAssetArray(trade.user_team_assets)) {
    return { valid: false, message: "User Team must contain between one and six assets." };
  }

  if (!isAssetArray(trade.cpu_team_assets)) {
    return { valid: false, message: "CPU Team must contain between one and six assets." };
  }

  const requiredNumbers = [
    "user_raw_value",
    "cpu_raw_value",
    "user_adjusted_value",
    "cpu_adjusted_value",
    "adjusted_gap",
  ];

  for (const field of requiredNumbers) {
    if (!isFiniteNumber(trade[field])) {
      return { valid: false, message: `${field} must be a finite number.` };
    }
  }

  if (
    (trade.user_raw_value as number) < 0 ||
    (trade.cpu_raw_value as number) < 0 ||
    (trade.user_adjusted_value as number) <= 0 ||
    (trade.cpu_adjusted_value as number) <= 0 ||
    (trade.adjusted_gap as number) < 0
  ) {
    return { valid: false, message: "Trade values are incomplete or invalid." };
  }

  if (typeof trade.verdict !== "string" || !allowedVerdicts.has(trade.verdict)) {
    return { valid: false, message: "Trade verdict is invalid or incomplete." };
  }

  if (typeof trade.evaluation_mode !== "string" || !allowedModes.has(trade.evaluation_mode)) {
    return { valid: false, message: "Evaluation mode is invalid or incomplete." };
  }

  if (
    trade.protection_tier !== null &&
    (typeof trade.protection_tier !== "string" || !allowedProtectionTiers.has(trade.protection_tier))
  ) {
    return { valid: false, message: "Protection tier is invalid." };
  }

  if (!isOptionalFiniteNumber(trade.required_target)) {
    return { valid: false, message: "Required Target is invalid." };
  }

  if (!isOptionalFiniteNumber(trade.fair_maximum)) {
    return { valid: false, message: "FAIR Maximum is invalid." };
  }

  if (!Array.isArray(trade.trade_intelligence)) {
    return { valid: false, message: "Trade Intelligence must be an array." };
  }

  if (typeof trade.suggested_correction !== "string" || trade.suggested_correction.length > 2000) {
    return { valid: false, message: "Suggested Correction is invalid." };
  }

  for (const asset of [...(trade.user_team_assets as unknown[]), ...(trade.cpu_team_assets as unknown[])]) {
    const problem = assetExtrasProblem(asset);
    if (problem) return { valid: false, message: problem };
  }

  return { valid: true, trade };
}

// Only the stored trade fields, in a fixed order (league fields stay out of
// the frozen evaluation).
export function tradeForStorage(trade: Record<string, unknown>): Record<string, unknown> {
  const stored: Record<string, unknown> = {};
  for (const field of TRADE_FIELDS) stored[field] = trade[field];
  return stored;
}

export type LeagueFields = {
  leagueName: string;
  submittingTeamId: string;
  otherTeamId: string;
  submitterName: string;
  submitterNote: string | null;
  posture: Record<string, unknown> | null;
  shadow: Record<string, unknown> | null;
};

export type LeagueValidation =
  | { valid: true; fields: LeagueFields }
  | { valid: false; message: string };

// The league fields a v2.0 snapshot adds (spec section 7).
export function validateLeagueFields(body: Record<string, unknown>): LeagueValidation {
  if (body.mode !== "LEAGUE") {
    return { valid: false, message: "Only league trades can be logged." };
  }

  const leagueName = trimmedString(body.league_name, 100);
  if (!leagueName) {
    return { valid: false, message: "League name is required." };
  }

  const submittingTeamId = typeof body.submitting_team_id === "string" ? body.submitting_team_id : "";
  const otherTeamId = typeof body.other_team_id === "string" ? body.other_team_id : "";

  if (!uuidPattern.test(submittingTeamId) || !uuidPattern.test(otherTeamId)) {
    return { valid: false, message: "Choose your team and the other team." };
  }

  if (submittingTeamId.toLowerCase() === otherTeamId.toLowerCase()) {
    return { valid: false, message: "Choose two different teams." };
  }

  const submitterName = trimmedString(body.submitter_name, 60);
  if (!submitterName) {
    return { valid: false, message: "Your name must be 1 to 60 characters." };
  }

  let submitterNote: string | null = null;

  if (body.submitter_note !== undefined && body.submitter_note !== null) {
    if (typeof body.submitter_note !== "string") {
      return { valid: false, message: "The note must be text." };
    }
    const note = body.submitter_note.trim();
    if (note.length > 500) {
      return { valid: false, message: "The note must be 500 characters or fewer." };
    }
    submitterNote = note.length > 0 ? note : null;
  }

  // Web v4.0: the trade posture FYI shown at submission (information only).
  let posture: Record<string, unknown> | null = null;
  if (body.posture !== undefined && body.posture !== null) {
    if (!isPlainObject(body.posture) || JSON.stringify(body.posture).length > 4000) {
      return { valid: false, message: "The posture information is invalid." };
    }
    posture = body.posture;
  }

  // Web v4.5: the Ruleset v5.0 shadow result. Never shown to members, and a
  // bad one never blocks the trade: it is dropped (stored as null).
  const shadowCheck = validateShadow(body.shadow);
  const shadow = shadowCheck.valid ? shadowCheck.shadow : null;

  return {
    valid: true,
    fields: { leagueName, submittingTeamId, otherTeamId, submitterName, submitterNote, posture, shadow },
  };
}

// ---------------------------------------------------------------------------
// Web v4.5 asset fields: injury rating and the player picker's source
// ---------------------------------------------------------------------------

export const PICKED_FIELDS = new Set(["name", "pos", "ovr", "age", "dev", "cap", "years", "league", "injury"]);

// null when fine. injury: '' or a whole number 0-99 (number or text).
// source: null, or { roster_id, snapshot_id?, season?, week?, status?, filled, edited }.
export function assetExtrasProblem(asset: unknown): string | null {
  if (!isPlainObject(asset)) return null;
  const injury = asset.injury;
  if (injury !== undefined && injury !== null && injury !== "") {
    const n = typeof injury === "number" ? injury : typeof injury === "string" && /^[0-9]{1,2}$/.test(injury.trim()) ? Number(injury) : NaN;
    if (!Number.isInteger(n) || n < 0 || n > 99) return "Injury rating must be a whole number from 0 to 99.";
  }
  const source = asset.source;
  if (source === undefined || source === null) return null;
  const bad = "The player picker information is invalid.";
  if (!isPlainObject(source) || JSON.stringify(source).length > 1500) return bad;
  if (typeof source.roster_id !== "number" || !Number.isSafeInteger(source.roster_id) || source.roster_id <= 0) return bad;
  if (source.snapshot_id !== undefined && source.snapshot_id !== null &&
      (typeof source.snapshot_id !== "string" || !uuidPattern.test(source.snapshot_id))) return bad;
  if (!isPlainObject(source.filled)) return bad;
  if (!Array.isArray(source.edited) || source.edited.length > PICKED_FIELDS.size ||
      !source.edited.every((k) => typeof k === "string" && PICKED_FIELDS.has(k))) return bad;
  return null;
}

// ---------------------------------------------------------------------------
// Shadow result (Web v4.5: the v5.0 candidate; Web v5.0: whichever ruleset
// isn't official), built by the page
// ---------------------------------------------------------------------------

export const SHADOW_DRIVERS = new Set(["posture", "ls", "picks", "durability", "aging", "contract", "verdict", "cornerstone", "futurePicks", "topPicks"]);
const shadowVerdicts = new Set(["FAIR", "QUESTIONABLE", "UNFAIR", "LEAGUE-BREAKING"]);
const finite = (v: unknown) => typeof v === "number" && Number.isFinite(v);
const packageOk = (v: unknown) =>
  isPlainObject(v) && finite((v as Record<string, unknown>).raw) && finite((v as Record<string, unknown>).adj);

export type ShadowValidation =
  | { valid: true; shadow: Record<string, unknown> | null }
  | { valid: false; message: string };

// Absent or null: no shadow. Otherwise the shape calculator-ui.js sends:
// { engine, curve_id, A: {raw, adj}, B: {raw, adj}, verdict, distance, mode,
//   favored, drivers: [...], assets: { A: [...], B: [...] } }, at most 8000
// characters. revision and stored_at are set by the database.
export function validateShadow(value: unknown): ShadowValidation {
  if (value === undefined || value === null) return { valid: true, shadow: null };
  const bad = { valid: false as const, message: "The shadow result is invalid." };
  if (!isPlainObject(value)) return bad;
  const s = value as Record<string, unknown>;
  if (JSON.stringify(s).length > 8000) return bad;
  if (typeof s.engine !== "string" || !/^(v4\.4|v5\.0|v5\.1|v5\.2|v5\.3|v5\.0-candidate\.[0-9]{1,3})$/.test(s.engine)) return bad;
  if (s.ruleset !== undefined && s.ruleset !== "v4.4" && s.ruleset !== "v5.0" && s.ruleset !== "v5.1" && s.ruleset !== "v5.2" && s.ruleset !== "v5.3") return bad;
  if (s.curve_id !== null && s.curve_id !== undefined && (typeof s.curve_id !== "string" || !uuidPattern.test(s.curve_id))) return bad;
  if (!packageOk(s.A) || !packageOk(s.B)) return bad;
  if (typeof s.verdict !== "string" || !shadowVerdicts.has(s.verdict)) return bad;
  if (!finite(s.distance) || (s.distance as number) < 0) return bad;
  if (typeof s.mode !== "string" || s.mode.length > 40) return bad;
  if (s.favored !== null && s.favored !== undefined && s.favored !== "A" && s.favored !== "B") return bad;
  if (!Array.isArray(s.drivers) || !s.drivers.every((d) => typeof d === "string" && SHADOW_DRIVERS.has(d))) return bad;
  const { revision: _r, stored_at: _t, ...rest } = s;
  return { valid: true, shadow: rest };
}
