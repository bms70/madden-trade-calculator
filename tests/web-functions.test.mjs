// Web v2.0 – v5.1 functions: trade validation, commissioner sessions and the five
// request handlers (accept-trade, commissioner-login, commissioner-session-check,
// review-trade, commissioner-audit-log), with a fake database RPC.
// Run from the repo root: node --experimental-strip-types tests/web-functions.test.mjs

import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const fn = (p) => path.join(here, '..', 'supabase/functions', p);

const validation = await import(fn('_shared/trade-validation.ts'));
const sessions = await import(fn('_shared/commissioner-session.ts'));
const handlers = await import(fn('_shared/commissioner-handlers.ts'));
const accept = await import(fn('accept-trade/handler.ts'));
const owner = await import(fn('_shared/owner-handlers.ts'));

let pass = 0, fail = 0;
function check(name, cond, detail = '') {
  if (cond) { pass++; console.log('PASS', name); }
  else { fail++; console.log('FAIL', name, detail); }
}

const SECRET = 'test-secret-not-real';
const LEAGUE = '11111111-1111-4111-8111-111111111111';
const OTHER_LEAGUE = '22222222-2222-4222-8222-222222222222';
const TEAM_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const TEAM_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const TRADE_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const NOW = 1_800_000_000;

function snapshot(overrides = {}) {
  return {
    web_release: 'v5.5',
    ruleset_version: 'v4.4',
    user_team_assets: [{ type: 'PLAYER', name: 'Player A', pos: 'QB', ovr: 80 }],
    cpu_team_assets: [{ type: 'PICK', round: 1 }],
    user_raw_value: 100,
    cpu_raw_value: 90,
    user_adjusted_value: 100,
    cpu_adjusted_value: 92,
    adjusted_gap: 8,
    verdict: 'FAIR',
    evaluation_mode: 'DIRECTIONAL',
    protection_tier: null,
    required_target: null,
    fair_maximum: null,
    trade_intelligence: [],
    suggested_correction: '',
    ...overrides,
  };
}

function leagueBody(overrides = {}) {
  return {
    ...snapshot(),
    mode: 'LEAGUE',
    league_name: 'Sample League',
    submitting_team_id: TEAM_A,
    other_team_id: TEAM_B,
    submitter_name: 'Sam',
    submitter_note: 'Deadline deal',
    ...overrides,
  };
}

function post(body, method = 'POST') {
  return new Request('https://example.test/fn', {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: method === 'POST' ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined,
  });
}

// Fake RPC: records calls, answers from a table of responses by function name.
function fakeRpc(responses) {
  const calls = [];
  const rpc = async (name, args) => {
    calls.push({ name, args });
    const r = responses[name];
    if (typeof r === 'function') return r(args);
    return r ?? { data: null, error: { code: 'XX000', message: 'no fake for ' + name } };
  };
  return { rpc, calls };
}

const quiet = () => {};

async function json(response) { return { status: response.status, body: await response.json() }; }

// ---------------------------------------------------------------------------
// 1. Trade validation
// ---------------------------------------------------------------------------
{
  const v = validation.validateTradePayload;
  check('v5.0/v4.4 accepted', v(snapshot()).valid);
  check('old pages refused: v4.0, v3.1, v3.0, v2.1, v2.0, v1.5.0', ['v4.0', 'v3.1', 'v3.0', 'v2.1', 'v2.0', 'v1.5.0'].every(r => v(snapshot({ web_release: r })).message === 'Unsupported Web Release version.'));
  check('v5.0 with v4.2 refused', !v(snapshot({ ruleset_version: 'v4.2' })).valid);
  check('v1.4.0/v4.2 rejected', !v(snapshot({ web_release: 'v1.4.0', ruleset_version: 'v4.2' })).valid);
  check('v5.0 with v4.2: ruleset message', v(snapshot({ ruleset_version: 'v4.2' })).message === 'Unsupported Ruleset version.');
  check('7 assets rejected', !v(snapshot({ user_team_assets: Array(7).fill({}) })).valid);
  check('0 assets rejected', !v(snapshot({ cpu_team_assets: [] })).valid);
  check('NaN value rejected', !v(snapshot({ user_raw_value: NaN })).valid);
  check('zero adjusted value rejected', !v(snapshot({ cpu_adjusted_value: 0 })).valid);
  check('bad verdict rejected', !v(snapshot({ verdict: 'GREAT' })).valid);
  check('bad mode rejected', !v(snapshot({ evaluation_mode: 'X' })).valid);
  check('bad protection tier rejected', !v(snapshot({ protection_tier: 'GOLD' })).valid);
  check('CORNERSTONE tier accepted', v(snapshot({ protection_tier: 'CORNERSTONE' })).valid);
  check('long suggested correction rejected', !v(snapshot({ suggested_correction: 'x'.repeat(2001) })).valid);
  check('array payload rejected', !v([]).valid);

  const stored = validation.tradeForStorage(leagueBody());
  check('storage keeps the 16 trade fields only', Object.keys(stored).length === 16 && !('league_name' in stored) && !('mode' in stored));

  const lf = validation.validateLeagueFields;
  check('league fields valid', lf(leagueBody()).valid);
  check('mode must be LEAGUE', !lf(leagueBody({ mode: 'PRACTICE' })).valid);
  check('league name required', !lf(leagueBody({ league_name: '  ' })).valid);
  check('team ids must be uuids', !lf(leagueBody({ other_team_id: 'NYG' })).valid);
  check('same team rejected', lf(leagueBody({ other_team_id: TEAM_A.toUpperCase() })).message === 'Choose two different teams.');
  check('name over 60 rejected', !lf(leagueBody({ submitter_name: 'x'.repeat(61) })).valid);
  check('note over 500 rejected', !lf(leagueBody({ submitter_note: 'x'.repeat(501) })).valid);
  const blankNote = lf(leagueBody({ submitter_note: '   ' }));
  check('blank note becomes null', blankNote.valid && blankNote.fields.submitterNote === null);
  const noNote = lf(leagueBody({ submitter_note: undefined }));
  check('missing note allowed', noNote.valid && noNote.fields.submitterNote === null);
  check('name is trimmed', lf(leagueBody({ submitter_name: '  Sam  ' })).fields.submitterName === 'Sam');
}

// ---------------------------------------------------------------------------
// 2. Commissioner sessions
// ---------------------------------------------------------------------------
{
  const { token, expiresAt } = await sessions.createCommissionerSession(SECRET, LEAGUE, NOW);
  check('expiry is 30 minutes', expiresAt === new Date((NOW + 1800) * 1000).toISOString());

  const ok = await sessions.verifyCommissionerSession(token, SECRET, NOW + 60);
  check('fresh token valid', ok.valid && ok.payload.leagueId === LEAGUE && ok.payload.role === 'COMMISSIONER');

  check('expired token', (await sessions.verifyCommissionerSession(token, SECRET, NOW + 1800)).reason === 'expired');
  check('wrong secret invalid', (await sessions.verifyCommissionerSession(token, 'other', NOW)).reason === 'invalid');
  check('missing token', (await sessions.verifyCommissionerSession('', SECRET, NOW)).reason === 'missing');
  check('garbage token malformed', (await sessions.verifyCommissionerSession('abc', SECRET, NOW)).reason === 'malformed');

  // Tamper: swap the league in the payload, keep the signature.
  const [payload, signature] = token.split('.');
  const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString());
  decoded.leagueId = OTHER_LEAGUE;
  const forged = Buffer.from(JSON.stringify(decoded)).toString('base64url') + '.' + signature;
  check('tampered league rejected', (await sessions.verifyCommissionerSession(forged, SECRET, NOW)).reason === 'invalid');

  // A v1 site-owner Admin token, signed with the same secret, is not a commissioner token.
  const v1Payload = Buffer.from(JSON.stringify({ version: 1, issuedAt: NOW, expiresAt: NOW + 1800 })).toString('base64url');
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const v1Sig = Buffer.from(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(v1Payload))).toString('base64url');
  const v1Token = v1Payload + '.' + v1Sig;
  check('v1 Admin token rejected as commissioner', (await sessions.verifyCommissionerSession(v1Token, SECRET, NOW)).reason === 'malformed');
}

// ---------------------------------------------------------------------------
// 3. accept-trade
// ---------------------------------------------------------------------------
{
  const leagueRow = { league_id: LEAGUE, league_name: 'Sample League', madden_version: '27' };
  const submitted = { trade_id: TRADE_ID, trade_number: 41, accepted_at: '2026-11-22T12:00:00Z' };

  const db = fakeRpc({
    league_lookup: { data: [leagueRow], error: null },
    submit_league_trade: { data: [submitted], error: null },
  });
  const deps = { rpc: db.rpc, log: quiet };

  let r = await json(await accept.handleAcceptTrade(post(leagueBody()), deps));
  check('league trade logged', r.status === 200 && r.body.trade.tradeNumber === 41 && r.body.trade.leagueName === 'Sample League');
  check('lookup used the league name', db.calls[0].name === 'league_lookup' && db.calls[0].args.p_name === 'Sample League');
  const submit = db.calls[1];
  check('submit got league and teams', submit.args.p_league_id === LEAGUE && submit.args.p_submitting_team_id === TEAM_A && submit.args.p_other_team_id === TEAM_B);
  check('submit got name and note', submit.args.p_submitter_name === 'Sam' && submit.args.p_submitter_note === 'Deadline deal');
  check('submitted snapshot has no league fields', !('league_name' in submit.args.p_trade) && Object.keys(submit.args.p_trade).length === 16);

  r = await json(await accept.handleAcceptTrade(post(snapshot({ web_release: 'v1.5.0' })), deps));
  check('v1.5.0 refused, no database call', r.status === 400 && db.calls.length === 2);

  r = await json(await accept.handleAcceptTrade(post(leagueBody({ web_release: 'v2.1' })), deps));
  check('v2.1 page refused (reload), no database call', r.status === 400 && r.body.error === 'Unsupported Web Release version.' && db.calls.length === 2);

  r = await json(await accept.handleAcceptTrade(post(snapshot()), deps));
  check('without league fields rejected', r.status === 400 && r.body.error === 'Only league trades can be logged.');

  r = await json(await accept.handleAcceptTrade(post(snapshot({ web_release: 'v1.4.0', ruleset_version: 'v4.2' })), deps));
  check('v1.4.0 rejected', r.status === 400);

  const missing = fakeRpc({ league_lookup: { data: [], error: null } });
  r = await json(await accept.handleAcceptTrade(post(leagueBody()), { ...deps, rpc: missing.rpc }));
  check('unknown league 404', r.status === 404 && missing.calls.length === 1);

  const badTeam = fakeRpc({
    league_lookup: { data: [leagueRow], error: null },
    submit_league_trade: { data: null, error: { code: '22023', message: 'Both teams must belong to this league.' } },
  });
  r = await json(await accept.handleAcceptTrade(post(leagueBody()), { ...deps, rpc: badTeam.rpc }));
  check('team from another league 400 with database message', r.status === 400 && r.body.error === 'Both teams must belong to this league.');

  const broken = fakeRpc({
    league_lookup: { data: [leagueRow], error: null },
    submit_league_trade: { data: null, error: { code: 'XX000', message: 'internal detail' } },
  });
  r = await json(await accept.handleAcceptTrade(post(leagueBody()), { ...deps, rpc: broken.rpc }));
  check('database failure 500 hides detail', r.status === 500 && !r.body.error.includes('internal'));

  r = await json(await accept.handleAcceptTrade(post('{not json'), deps));
  check('bad JSON 400', r.status === 400);
  const get = await accept.handleAcceptTrade(post(null, 'GET'), deps);
  check('GET 405', get.status === 405);
  const opt = await accept.handleAcceptTrade(post(null, 'OPTIONS'), deps);
  check('OPTIONS preflight with CORS', opt.status === 200 && opt.headers.get('Access-Control-Allow-Origin') === '*');
}

// ---------------------------------------------------------------------------
// 4. commissioner-login
// ---------------------------------------------------------------------------
{
  const loginWith = (row) => fakeRpc({ commissioner_login: { data: [row], error: null } });
  const base = { secret: SECRET, nowSeconds: () => NOW, log: quiet };
  const body = { league_name: ' Sample League ', password: 'pw' };

  let db = loginWith({ status: 'OK', league_id: LEAGUE, league_name: 'Sample League', retry_after_seconds: null });
  let r = await json(await handlers.handleCommissionerLogin(post(body), { ...base, rpc: db.rpc }));
  check('OK returns a session', r.status === 200 && r.body.session.leagueId === LEAGUE && typeof r.body.session.token === 'string');
  check('league name trimmed before lookup', db.calls[0].args.p_league_name === 'Sample League');
  const issued = await sessions.verifyCommissionerSession(r.body.session.token, SECRET, NOW + 1);
  check('issued token is for that league', issued.valid && issued.payload.leagueId === LEAGUE);

  db = loginWith({ status: 'BAD' });
  r = await json(await handlers.handleCommissionerLogin(post(body), { ...base, rpc: db.rpc }));
  check('BAD 401', r.status === 401 && !('session' in r.body));

  db = loginWith({ status: 'LOCKED', retry_after_seconds: 612 });
  r = await json(await handlers.handleCommissionerLogin(post(body), { ...base, rpc: db.rpc }));
  check('LOCKED 429 with retry', r.status === 429 && r.body.retryAfterSeconds === 612);

  db = loginWith({ status: 'NOT_SET' });
  r = await json(await handlers.handleCommissionerLogin(post(body), { ...base, rpc: db.rpc }));
  check('NOT_SET 403', r.status === 403);

  db = loginWith({ status: 'UNKNOWN' });
  r = await json(await handlers.handleCommissionerLogin(post(body), { ...base, rpc: db.rpc }));
  check('UNKNOWN 404', r.status === 404);

  db = loginWith({ status: 'OK', league_id: LEAGUE });
  r = await json(await handlers.handleCommissionerLogin(post({ league_name: 'x', password: '' }), { ...base, rpc: db.rpc }));
  check('empty password 400 without database call', r.status === 400 && db.calls.length === 0);
  r = await json(await handlers.handleCommissionerLogin(post({ league_name: 'x', password: 'p'.repeat(513) }), { ...base, rpc: db.rpc }));
  check('overlong password 400', r.status === 400 && db.calls.length === 0);

  r = await json(await handlers.handleCommissionerLogin(post(body), { ...base, secret: undefined, rpc: db.rpc }));
  check('missing secret 500', r.status === 500 && db.calls.length === 0);

  db = fakeRpc({ commissioner_login: { data: null, error: { code: 'XX000', message: 'x' } } });
  r = await json(await handlers.handleCommissionerLogin(post(body), { ...base, rpc: db.rpc }));
  check('database error 500', r.status === 500);
}

// ---------------------------------------------------------------------------
// 5. session check, review-trade, audit log
// ---------------------------------------------------------------------------
{
  const { token } = await sessions.createCommissionerSession(SECRET, LEAGUE, NOW);
  const base = { secret: SECRET, nowSeconds: () => NOW + 10, log: quiet };

  let r = await json(await handlers.handleCommissionerSessionCheck(post({ token }), { ...base, rpc: fakeRpc({}).rpc }));
  check('session check OK', r.status === 200 && r.body.session.leagueId === LEAGUE);
  r = await json(await handlers.handleCommissionerSessionCheck(post({ token }), { ...base, nowSeconds: () => NOW + 1800, rpc: fakeRpc({}).rpc }));
  check('session check expired 401', r.status === 401 && r.body.reason === 'expired');
  r = await json(await handlers.handleCommissionerSessionCheck(post({ token, league_id: OTHER_LEAGUE }), { ...base, rpc: fakeRpc({}).rpc }));
  check('session for another league 403', r.status === 403);

  const reviewed = { trade_id: TRADE_ID, trade_number: 41, review_status: 'REVIEWED', current_revision: 0 };
  let db = fakeRpc({ review_league_trade: { data: [reviewed], error: null } });
  const review = (body, deps = {}) => handlers.handleReviewTrade(post({ token, trade_id: TRADE_ID, commissioner_name: 'Commish', ...body }), { ...base, rpc: db.rpc, ...deps });

  r = await json(await review({ action: 'review' }));
  check('REVIEW ok (action case-insensitive)', r.status === 200 && r.body.trade.reviewStatus === 'REVIEWED');
  check('review uses the token league, not the body', db.calls[0].args.p_league_id === LEAGUE && db.calls[0].args.p_action === 'REVIEW' && db.calls[0].args.p_trade === null);

  db = fakeRpc({ review_league_trade: { data: [reviewed], error: null } });
  r = await json(await review({ action: 'REVIEW', league_id: OTHER_LEAGUE }));
  check('review naming another league 403, no database call', r.status === 403 && db.calls.length === 0);

  r = await json(await review({ action: 'REVERSE' }));
  check('REVERSE without reason 400', r.status === 400 && db.calls.length === 0);
  r = await json(await review({ action: 'CORRECT', reason: 'Wrong pick' }));
  check('CORRECT without trade 400', r.status === 400 && db.calls.length === 0);
  r = await json(await review({ action: 'CORRECT', reason: 'Wrong pick', trade: snapshot({ web_release: 'v1.5.0' }) }));
  check('CORRECT with v1.5.0 snapshot 400', r.status === 400 && db.calls.length === 0);
  db = fakeRpc({ review_league_trade: { data: [reviewed], error: null } });
  r = await json(await review({ action: 'CORRECT', reason: 'Fix', trade: snapshot({ web_release: 'v2.1' }) }));
  check('CORRECT with an old v2.1 page refused', r.status === 400 && db.calls.length === 0);
  r = await json(await review({ action: 'DELETE' }));
  check('unknown action 400', r.status === 400);
  r = await json(await review({ action: 'REVIEW', trade_id: '41' }));
  check('non-uuid trade 400', r.status === 400);
  r = await json(await review({ action: 'REVIEW', commissioner_name: '' }));
  check('missing commissioner name 400', r.status === 400);
  const callsBefore = db.calls.length;
  r = await json(await review({ action: 'REVERSE', reason: 'x'.repeat(501) }));
  check('reason over 500 400', r.status === 400 && db.calls.length === callsBefore);

  db = fakeRpc({ review_league_trade: { data: [{ ...reviewed, current_revision: 1 }], error: null } });
  r = await json(await review({ action: 'CORRECT', reason: 'Wrong pick', trade: { ...snapshot({ verdict: 'UNFAIR' }), league_name: 'leak' } }));
  check('CORRECT ok', r.status === 200 && r.body.trade.currentRevision === 1);
  check('correction snapshot trimmed to trade fields', db.calls[0].args.p_trade.verdict === 'UNFAIR' && !('league_name' in db.calls[0].args.p_trade));

  db = fakeRpc({ review_league_trade: { data: null, error: { code: 'P0002', message: 'Trade not found in this league.' } } });
  r = await json(await review({ action: 'REVIEW' }));
  check('trade in another league 404', r.status === 404 && r.body.error === 'Trade not found in this league.');

  db = fakeRpc({ review_league_trade: { data: null, error: { code: '22023', message: 'This trade has already been reversed.' } } });
  r = await json(await review({ action: 'REVERSE', reason: 'dup' }));
  check('already reversed 400', r.status === 400 && r.body.error === 'This trade has already been reversed.');

  r = await json(await handlers.handleReviewTrade(post({ trade_id: TRADE_ID, action: 'REVIEW', commissioner_name: 'C' }), { ...base, rpc: db.rpc }));
  check('review without token 401', r.status === 401 && r.body.reason === 'missing');

  const events = [{ occurred_at: 't', action: 'TRADE_REVIEWED', trade_number: 41, actor_role: 'COMMISSIONER', actor_name: 'Commish', reason: null, details: null }];
  db = fakeRpc({ league_audit_log: { data: events, error: null } });
  r = await json(await handlers.handleCommissionerAuditLog(post({ token }), { ...base, rpc: db.rpc }));
  check('audit log ok', r.status === 200 && r.body.events.length === 1 && r.body.events[0].actorName === 'Commish');
  check('audit log scoped to token league, default 200', db.calls[0].args.p_league_id === LEAGUE && db.calls[0].args.p_limit === 200);
  r = await json(await handlers.handleCommissionerAuditLog(post({ token, limit: 0 }), { ...base, rpc: db.rpc }));
  check('audit limit 0 rejected', r.status === 400);
  r = await json(await handlers.handleCommissionerAuditLog(post({ token: 'bad' }), { ...base, rpc: db.rpc }));
  check('audit log bad token 401', r.status === 401);
}

// ---------------------------------------------------------------------------
// 6. commissioner-teams (v2.1)
// ---------------------------------------------------------------------------
{
  const { token } = await sessions.createCommissionerSession(SECRET, LEAGUE, NOW);
  const base = { secret: SECRET, nowSeconds: () => NOW + 10, log: quiet };
  const teamRows = [{ team_id: TEAM_A, abbreviation: 'DAL', city_name: 'Dallas', nickname: 'Cowboys', division: 'NFC East', controlled_by: 'USER', owner_label: 'Owner1', updated_at: 't' }];

  let db = fakeRpc({ commissioner_league_teams: { data: teamRows, error: null } });
  let r = await json(await handlers.handleCommissionerTeams(post({ token }), { ...base, rpc: db.rpc }));
  check('teams: LIST is the default action', r.status === 200 && r.body.teams.length === 1 && r.body.teams[0].ownerLabel === 'Owner1' && r.body.teams[0].controlledBy === 'USER');
  check('teams: list uses the token league', db.calls[0].args.p_league_id === LEAGUE);

  r = await json(await handlers.handleCommissionerTeams(post({ action: 'LIST' }), { ...base, rpc: db.rpc }));
  check('teams: no token 401', r.status === 401);
  r = await json(await handlers.handleCommissionerTeams(post({ token, league_id: OTHER_LEAGUE }), { ...base, rpc: db.rpc }));
  check('teams: another league 403', r.status === 403);

  const updated = { team_id: TEAM_A, abbreviation: 'DAL', controlled_by: 'CPU', owner_label: null, changed: true };
  db = fakeRpc({ commissioner_update_team: { data: [updated], error: null } });
  const upd = (o) => handlers.handleCommissionerTeams(post({ token, action: 'update', team_id: TEAM_A, controlled_by: 'cpu', owner_label: '  ', commissioner_name: 'Commish', ...o }), { ...base, rpc: db.rpc });
  r = await json(await upd({}));
  check('teams: UPDATE (any case) ok', r.status === 200 && r.body.team.controlledBy === 'CPU' && r.body.team.changed === true);
  const a = db.calls[0].args;
  check('teams: update args (token league, CPU, blank label -> null, name)', a.p_league_id === LEAGUE && a.p_team_id === TEAM_A && a.p_controlled_by === 'CPU' && a.p_owner_label === null && a.p_commissioner_name === 'Commish');

  db = fakeRpc({ commissioner_update_team: { data: [updated], error: null } });
  r = await json(await upd({ controlled_by: 'Human', owner_label: 'New owner' }));
  check('teams: HUMAN means USER; label kept', db.calls[0].args.p_controlled_by === 'USER' && db.calls[0].args.p_owner_label === 'New owner');

  db = fakeRpc({ commissioner_update_team: { data: [updated], error: null } });
  r = await json(await upd({ controlled_by: 'robot' }));
  check('teams: bad control 400, no call', r.status === 400 && db.calls.length === 0);
  r = await json(await upd({ owner_label: 'x'.repeat(61) }));
  check('teams: long label 400', r.status === 400 && db.calls.length === 0);
  r = await json(await upd({ commissioner_name: '' }));
  check('teams: name required 400', r.status === 400 && db.calls.length === 0);
  r = await json(await upd({ team_id: 'DAL' }));
  check('teams: non-uuid team 400', r.status === 400 && db.calls.length === 0);
  r = await json(await handlers.handleCommissionerTeams(post({ token, action: 'DELETE' }), { ...base, rpc: db.rpc }));
  check('teams: unknown action 400', r.status === 400);

  db = fakeRpc({ commissioner_update_team: { data: null, error: { code: 'P0002', message: 'Team not found in this league.' } } });
  r = await json(await upd({}));
  check('teams: team in another league 404', r.status === 404 && r.body.error === 'Team not found in this league.');
}

// ---------------------------------------------------------------------------
// Web v3.0: release pair, commissioner-picks, commissioner-snapshots
// ---------------------------------------------------------------------------
{
  check('v3.0 / v4.4 refused from the cleanup', validation.validateTradePayload(snapshot({ web_release: 'v3.0' })).valid === false);
  check('v3.1 / v4.4 refused from the v4.0 cleanup', validation.validateTradePayload(snapshot({ web_release: 'v3.1' })).message === 'Unsupported Web Release version.');
  const numbered = validation.tradeForStorage(validation.validateTradePayload(snapshot({ cpu_team_assets: [{ type: 'Draft Pick', pick: 'Mid 2nd', timing: 'Current draft', pick_number: 14 }] })).trade);
  check('pick_number kept in the stored assets', numbered.cpu_team_assets[0].pick_number === 14);
  check('another ruleset refused', validation.validateTradePayload(snapshot({ ruleset_version: 'v4.2' })).valid === false);
  const withPick = snapshot({ cpu_team_assets: [{ type: 'Draft Pick', pick: 'Mid 2nd', timing: 'Next year', pick_id: TRADE_ID }] });
  const stored = validation.tradeForStorage(validation.validateTradePayload(withPick).trade);
  check('pick_id kept in the stored assets', stored.cpu_team_assets[0].pick_id === TRADE_ID);

  const base = { secret: SECRET, nowSeconds: () => NOW };
  const token = (await sessions.createCommissionerSession(SECRET, LEAGUE, NOW)).token;
  const PICK = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
  const SNAP = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
  const pickRow = { pick_id: PICK, draft_year: 2029, round: 2, original_team_id: TEAM_B, original_abbreviation: 'DAL', owner_team_id: TEAM_A, owner_abbreviation: 'PHI', current_draft_year: 2028, rollover_due: true, latest_season: 2028 };

  let db = fakeRpc({ commissioner_draft_picks: { data: [pickRow], error: null } });
  let r = await json(await handlers.handleCommissionerPicks(post({ token }), { ...base, rpc: db.rpc }));
  check('picks: LIST default', r.status === 200 && r.body.currentDraftYear === 2028 && r.body.rolloverDue === true && r.body.latestSeason === 2028 && r.body.picks[0].ownerAbbreviation === 'PHI' && r.body.picks[0].originalAbbreviation === 'DAL');
  check('picks: LIST uses the token league', db.calls[0].args.p_league_id === LEAGUE);
  db = fakeRpc({ commissioner_draft_picks: { data: [], error: null } });
  r = await json(await handlers.handleCommissionerPicks(post({ token, action: 'list' }), { ...base, rpc: db.rpc }));
  check('picks: not set up -> null year, no picks', r.status === 200 && r.body.currentDraftYear === null && r.body.picks.length === 0 && r.body.rolloverDue === false);
  r = await json(await handlers.handleCommissionerPicks(post({ action: 'LIST' }), { ...base, rpc: db.rpc }));
  check('picks: no token 401', r.status === 401);
  r = await json(await handlers.handleCommissionerPicks(post({ token, league_id: OTHER_LEAGUE }), { ...base, rpc: db.rpc }));
  check('picks: other league 403', r.status === 403);

  db = fakeRpc({ commissioner_set_pick_owner: { data: [{ pick_id: PICK, owner_team_id: TEAM_B, owner_abbreviation: 'DAL', changed: true }], error: null } });
  const setOwner = (o) => handlers.handleCommissionerPicks(post({ token, action: 'set_owner', pick_id: PICK, owner_team_id: TEAM_B, commissioner_name: ' Commish ', ...o }), { ...base, rpc: db.rpc });
  r = await json(await setOwner({}));
  check('picks: SET_OWNER ok', r.status === 200 && r.body.pick.changed === true && r.body.pick.ownerAbbreviation === 'DAL');
  const a = db.calls[0].args;
  check('picks: SET_OWNER args', a.p_league_id === LEAGUE && a.p_pick_id === PICK && a.p_owner_team_id === TEAM_B && a.p_commissioner_name === 'Commish');
  db = fakeRpc({});
  r = await json(await setOwner({ pick_id: '2029-2-DAL' }));
  check('picks: bad pick 400, no call', r.status === 400 && db.calls.length === 0);
  r = await json(await setOwner({ owner_team_id: 'DAL' }));
  check('picks: bad team 400', r.status === 400 && db.calls.length === 0);
  r = await json(await setOwner({ commissioner_name: '' }));
  check('picks: name required 400', r.status === 400 && db.calls.length === 0);
  db = fakeRpc({ commissioner_set_pick_owner: { data: null, error: { code: '22023', message: 'That pick has already been used.' } } });
  r = await json(await setOwner({}));
  check('picks: database reason shown (400)', r.status === 400 && r.body.error === 'That pick has already been used.');
  db = fakeRpc({ commissioner_set_pick_owner: { data: null, error: { code: 'XX000', message: 'internal detail' } } });
  r = await json(await setOwner({}));
  check('picks: server error hides detail', r.status === 500 && !r.body.error.includes('internal'));

  db = fakeRpc({ commissioner_draft_complete: { data: [{ current_draft_year: 2029, picks_retired: 224, picks_created: 224 }], error: null } });
  const complete = (o) => handlers.handleCommissionerPicks(post({ token, action: 'DRAFT_COMPLETE', expected_year: 2028, commissioner_name: 'Commish', ...o }), { ...base, rpc: db.rpc });
  r = await json(await complete({}));
  check('picks: DRAFT_COMPLETE ok', r.status === 200 && r.body.draft.currentDraftYear === 2029 && db.calls[0].args.p_expected_year === 2028);
  db = fakeRpc({});
  r = await json(await complete({ expected_year: '2028' }));
  check('picks: DRAFT_COMPLETE needs a numeric year', r.status === 400 && db.calls.length === 0);
  r = await json(await complete({ commissioner_name: undefined }));
  check('picks: DRAFT_COMPLETE needs a name', r.status === 400 && db.calls.length === 0);
  r = await json(await handlers.handleCommissionerPicks(post({ token, action: 'DELETE' }), { ...base, rpc: db.rpc }));
  check('picks: unknown action 400', r.status === 400);

  const snapRow = { snapshot_id: SNAP, first_received_at: '2026-11-27T16:32:26Z', status: 'RECEIVED', season: 2027, stage_index: 1, week: 9, rosters_received: 32, teams_in_league: 32, missing_roster_count: 0, complete: true, players: 2056, free_agents: 580, history_failed: 0, is_current: false };
  db = fakeRpc({ commissioner_snapshots: { data: [snapRow], error: null } });
  r = await json(await handlers.handleCommissionerSnapshots(post({ token }), { ...base, rpc: db.rpc }));
  const sn = r.body.snapshots && r.body.snapshots[0];
  check('snapshots: LIST', r.status === 200 && sn.week === 9 && sn.players === 2056 && sn.freeAgents === 580 && sn.complete === true && sn.isCurrent === false && db.calls[0].args.p_league_id === LEAGUE);
  db = fakeRpc({ commissioner_mark_snapshot_current: { data: [{ snapshot_id: SNAP, season: 2027, week: 9, changed: true }], error: null } });
  const mark = (o) => handlers.handleCommissionerSnapshots(post({ token, action: 'mark_current', snapshot_id: SNAP, commissioner_name: 'Commish', ...o }), { ...base, rpc: db.rpc });
  r = await json(await mark({}));
  check('snapshots: MARK_CURRENT ok', r.status === 200 && r.body.snapshot.changed === true && db.calls[0].args.p_snapshot_id === SNAP);
  db = fakeRpc({});
  r = await json(await mark({ snapshot_id: 'latest' }));
  check('snapshots: bad export 400', r.status === 400 && db.calls.length === 0);
  r = await json(await mark({ commissioner_name: '' }));
  check('snapshots: name required', r.status === 400 && db.calls.length === 0);
  db = fakeRpc({ commissioner_mark_snapshot_current: { data: null, error: { code: '22023', message: 'This export is still arriving. Try again in a few minutes.' } } });
  r = await json(await mark({}));
  check('snapshots: still arriving shown', r.status === 400 && r.body.error.startsWith('This export is still arriving'));
  r = await json(await handlers.handleCommissionerSnapshots(post({ action: 'LIST' }), { ...base, rpc: db.rpc }));
  check('snapshots: no token 401', r.status === 401);
}

// ---------------------------------------------------------------------------
// Web v4.0: posture with the submission, commissioner-activity
// ---------------------------------------------------------------------------
{
  check('v4.0 no longer accepted (v4.5 cleanup)', validation.validateTradePayload(snapshot({ web_release: 'v4.0' })).message === 'Unsupported Web Release version.');
  const POSTURE = { version: 1, teams: [{ side: 'A', team: 'DAL', wins: 7, losses: 1, ties: 0, label: 'WIN_NOW' }], warnings: [] };
  const lf = validation.validateLeagueFields(leagueBody({ posture: POSTURE }));
  check('league fields keep the posture', lf.valid && lf.fields.posture.teams[0].label === 'WIN_NOW');
  check('no posture -> null', validation.validateLeagueFields(leagueBody()).fields.posture === null);
  check('posture must be an object', validation.validateLeagueFields(leagueBody({ posture: [1, 2] })).message === 'The posture information is invalid.');
  check('posture over 4000 characters refused', validation.validateLeagueFields(leagueBody({ posture: { pad: 'x'.repeat(4001) } })).valid === false);

  const db = fakeRpc({
    league_lookup: { data: [{ league_id: LEAGUE, league_name: 'Sample League', madden_version: '27' }], error: null },
    submit_league_trade: { data: [{ trade_id: TRADE_ID, trade_number: 50, accepted_at: '2026-11-27T12:00:00Z' }], error: null },
  });
  let r = await json(await accept.handleAcceptTrade(post(leagueBody({ web_release: 'v5.5', posture: POSTURE })), { rpc: db.rpc, log: quiet }));
  check('accept-trade passes the posture to the database', r.status === 200 && db.calls[1].args.p_posture.teams[0].team === 'DAL');
  check('posture stays out of the frozen trade', !('posture' in db.calls[1].args.p_trade) && Object.keys(db.calls[1].args.p_trade).length === 16);
  r = await json(await accept.handleAcceptTrade(post(leagueBody({ web_release: 'v5.5', posture: 'strong' })), { rpc: db.rpc, log: quiet }));
  check('bad posture 400, nothing logged', r.status === 400 && db.calls.length === 2);

  const base = { secret: SECRET, nowSeconds: () => NOW, log: quiet };
  const token = (await sessions.createCommissionerSession(SECRET, LEAGUE, NOW)).token;
  const SNAP = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
  const moveRow = { to_snapshot_id: SNAP, received_at: '2026-11-27T16:32:26Z', from_week: 8, to_season: 2027, to_week: 9, roster_id: 555221362, player: 'Pat Bryant II', pos: 'WR', ovr: 74, from_team: 'KC', from_status: 'ROSTER', from_control: 'USER', to_team: 'DET', to_status: 'ROSTER', to_control: 'CPU', status: 'NOT LOGGED', check_this: true, contract_changed: true, logged_trade_number: null, handled_by: null, handled_note: null, handled_at: null };
  const issueRow = { trade_id: TRADE_ID, trade_number: 12, accepted_at: '2026-11-22T12:00:00Z', review_status: 'REVIEWED', asset_ref: 'O1', from_team: 'DAL', to_team: 'PHI', asset: 'Ed Olivr', pos: 'DT', ovr: 82, match_status: 'UNMATCHED', matched_player: null, roster_id: null, seen_in_game: null, issue: 'NOT LINKED' };
  let adb = fakeRpc({ commissioner_roster_moves: { data: [moveRow], error: null }, commissioner_ledger_issues: { data: [issueRow], error: null } });
  r = await json(await handlers.handleCommissionerActivity(post({ token }), { ...base, rpc: adb.rpc }));
  check('activity: LIST returns moves and issues', r.status === 200 && r.body.moves[0].checkThis === true && r.body.moves[0].fromControl === 'USER' && r.body.issues[0].issue === 'NOT LINKED' && r.body.issues[0].assetRef === 'O1');
  check('activity: LIST uses the token league for both', adb.calls.length === 2 && adb.calls.every(c => c.args.p_league_id === LEAGUE) && adb.calls[0].args.p_exports === 4);
  r = await json(await handlers.handleCommissionerActivity(post({ action: 'LIST' }), { ...base, rpc: adb.rpc }));
  check('activity: no token 401', r.status === 401);
  r = await json(await handlers.handleCommissionerActivity(post({ token, league_id: OTHER_LEAGUE }), { ...base, rpc: adb.rpc }));
  check('activity: other league 403', r.status === 403);

  adb = fakeRpc({ commissioner_mark_move_handled: { data: [{ handled: true, changed: true }], error: null } });
  const mark = (o) => handlers.handleCommissionerActivity(post({ token, action: 'mark_handled', roster_id: 555221362, to_snapshot_id: SNAP, handled: true, note: '  Waiver claim ', commissioner_name: 'Commish', ...o }), { ...base, rpc: adb.rpc });
  r = await json(await mark({}));
  check('activity: MARK_HANDLED ok, note trimmed', r.status === 200 && r.body.move.handled === true && adb.calls[0].args.p_note === 'Waiver claim' && adb.calls[0].args.p_roster_id === 555221362);
  adb = fakeRpc({});
  r = await json(await mark({ roster_id: '555' }));
  check('activity: roster id must be a number', r.status === 400 && adb.calls.length === 0);
  r = await json(await mark({ handled: 'yes' }));
  check('activity: handled must be true/false', r.status === 400 && adb.calls.length === 0);
  r = await json(await mark({ note: 'x'.repeat(301) }));
  check('activity: long note 400', r.status === 400 && adb.calls.length === 0);
  r = await json(await mark({ to_snapshot_id: 'week9' }));
  check('activity: bad export 400', r.status === 400 && adb.calls.length === 0);

  adb = fakeRpc({ commissioner_player_candidates: { data: [{ roster_id: 555223010, player: 'Ed Oliver', pos: 'DT', ovr: 82, age: 28, team: 'DAL' }], error: null } });
  r = await json(await handlers.handleCommissionerActivity(post({ token, action: 'CANDIDATES', trade_id: TRADE_ID }), { ...base, rpc: adb.rpc }));
  check('activity: CANDIDATES', r.status === 200 && r.body.players[0].player === 'Ed Oliver' && adb.calls[0].args.p_trade_id === TRADE_ID);

  adb = fakeRpc({ commissioner_link_trade_player: { data: [{ asset_ref: 'O1', match_status: 'MANUAL', matched_player: 'Ed Oliver', roster_id: 555223010 }], error: null } });
  const link = (o) => handlers.handleCommissionerActivity(post({ token, action: 'LINK_PLAYER', trade_id: TRADE_ID, asset_ref: 'o1', roster_id: 555223010, commissioner_name: 'Commish', ...o }), { ...base, rpc: adb.rpc });
  r = await json(await link({}));
  check('activity: LINK_PLAYER ok (asset uppercased)', r.status === 200 && r.body.link.matchStatus === 'MANUAL' && adb.calls[0].args.p_asset_ref === 'O1');
  adb = fakeRpc({ commissioner_link_trade_player: { data: [{ asset_ref: 'O1', match_status: 'UNMATCHED', matched_player: null, roster_id: null }], error: null } });
  r = await json(await link({ roster_id: null }));
  check('activity: LINK_PLAYER null returns to automatic', r.status === 200 && adb.calls[0].args.p_roster_id === null);
  adb = fakeRpc({});
  r = await json(await link({ asset_ref: 'X9' }));
  check('activity: bad asset 400', r.status === 400 && adb.calls.length === 0);
  adb = fakeRpc({ commissioner_link_trade_player: { data: null, error: { code: 'P0002', message: 'That trade has no such player.' } } });
  r = await json(await link({}));
  check('activity: database reason shown', r.status === 404 && r.body.error === 'That trade has no such player.');
  r = await json(await handlers.handleCommissionerActivity(post({ token, action: 'DELETE' }), { ...base, rpc: adb.rpc }));
  check('activity: unknown action 400', r.status === 400);
}

// ---------------------------------------------------------------------------
// Web v4.5: shadow result with the submission, commissioner-shadow
// ---------------------------------------------------------------------------
{
  const SHADOW = { engine: 'v5.0-candidate.1', curve_id: '99999999-9999-4999-8999-999999999999', A: { raw: 40, adj: 39.6 }, B: { raw: 48, adj: 47.46 },
    verdict: 'QUESTIONABLE', distance: 0.0048, mode: 'DIRECTIONAL', favored: 'A', drivers: ['contract', 'picks'], assets: { A: [1], B: [2] } };
  const v = validation.validateShadow;
  check('shadow: absent -> null', v(undefined).valid && v(undefined).shadow === null && v(null).shadow === null);
  check('shadow: a good one is kept', v(SHADOW).valid && v(SHADOW).shadow.verdict === 'QUESTIONABLE');
  check('shadow: revision and stored_at are set by the database, not the browser', !('revision' in v({ ...SHADOW, revision: 7, stored_at: 'x' }).shadow));
  check('shadow: bad engine, verdict, distance, driver, package or curve refused',
    !v({ ...SHADOW, engine: 'v9' }).valid && !v({ ...SHADOW, verdict: 'MEH' }).valid && !v({ ...SHADOW, distance: -1 }).valid &&
    !v({ ...SHADOW, drivers: ['vibes'] }).valid && !v({ ...SHADOW, A: { raw: 'x', adj: 1 } }).valid && !v({ ...SHADOW, curve_id: 'nope' }).valid &&
    !v([1]).valid && !v({ ...SHADOW, pad: 'x'.repeat(8001) }).valid);
  check('shadow: no curve is fine', v({ ...SHADOW, curve_id: null }).valid);
  const lf = validation.validateLeagueFields(leagueBody({ shadow: SHADOW }));
  check('league fields keep the shadow', lf.valid && lf.fields.shadow.distance === 0.0048);
  const lfBad = validation.validateLeagueFields(leagueBody({ shadow: { engine: 'nope' } }));
  check('a bad shadow never blocks the trade (dropped)', lfBad.valid && lfBad.fields.shadow === null);

  const db = fakeRpc({
    league_lookup: { data: [{ league_id: LEAGUE, league_name: 'Sample League', madden_version: '27' }], error: null },
    submit_league_trade: { data: [{ trade_id: TRADE_ID, trade_number: 51, accepted_at: '2026-11-29T12:00:00Z' }], error: null },
  });
  let r = await json(await accept.handleAcceptTrade(post(leagueBody({ web_release: 'v5.5', shadow: SHADOW })), { rpc: db.rpc, log: quiet }));
  check('accept-trade passes the shadow to the database', r.status === 200 && db.calls[1].args.p_shadow.mode === 'DIRECTIONAL');
  check('shadow stays out of the frozen trade', !('shadow' in db.calls[1].args.p_trade));
  r = await json(await accept.handleAcceptTrade(post(leagueBody({ web_release: 'v5.5' })), { rpc: db.rpc, log: quiet }));
  check('no shadow (engine or curve missing): p_shadow null', r.status === 200 && db.calls[3].args.p_shadow === null);

  const base = { secret: SECRET, nowSeconds: () => NOW, log: quiet };
  const token = (await sessions.createCommissionerSession(SECRET, LEAGUE, NOW)).token;
  const row = { trade_id: TRADE_ID, trade_number: 12, accepted_at: '2026-11-22T12:00:00Z', review_status: 'REVIEWED', current_revision: 1,
    submitting_team: 'DAL', submitting_control: 'CPU', other_team: 'PHI', other_control: 'USER', user_team_assets: [], cpu_team_assets: [],
    user_adjusted_value: 46.75, cpu_adjusted_value: 40.94, verdict: 'FAIR', evaluation_mode: 'DIRECTIONAL', posture: null,
    shadow: { ...SHADOW, revision: 1 }, call: 'V5_RIGHT', call_note: 'close', called_by: 'Commish', called_at: '2026-11-29T12:00:00Z', stale_call: null };
  let sdb = fakeRpc({ commissioner_shadow_list: { data: [row], error: null } });
  r = await json(await handlers.handleCommissionerShadow(post({ token }), { ...base, rpc: sdb.rpc }));
  check('shadow: LIST returns trades with shadow and call', r.status === 200 && r.body.trades[0].shadow.verdict === 'QUESTIONABLE' && r.body.trades[0].call === 'V5_RIGHT' && r.body.trades[0].otherControl === 'USER' && r.body.trades[0].currentRevision === 1);
  check('shadow: LIST is for the token\'s league', sdb.calls[0].args.p_league_id === LEAGUE);
  r = await json(await handlers.handleCommissionerShadow(post({ action: 'LIST' }), { ...base, rpc: sdb.rpc }));
  check('shadow: no token 401', r.status === 401);
  r = await json(await handlers.handleCommissionerShadow(post({ token, league_id: OTHER_LEAGUE }), { ...base, rpc: sdb.rpc }));
  check('shadow: other league 403', r.status === 403);

  const call = (o) => handlers.handleCommissionerShadow(post({ token, action: 'call', trade_id: TRADE_ID, revision: 1, call: 'v44_right', note: ' ok ', commissioner_name: 'Commish', ...o }), { ...base, rpc: sdb.rpc });
  sdb = fakeRpc({ commissioner_shadow_call: { data: [{ call: 'V44_RIGHT', revision: 1 }], error: null } });
  r = await json(await call({}));
  check('shadow: CALL saved, normalized', r.status === 200 && sdb.calls[0].args.p_call === 'V44_RIGHT' && sdb.calls[0].args.p_note === 'ok' && sdb.calls[0].args.p_revision === 1 && r.body.call.call === 'V44_RIGHT');
  sdb = fakeRpc({ commissioner_shadow_call: { data: [{ call: null, revision: 1 }], error: null } });
  r = await json(await call({ call: null }));
  check('shadow: CALL null clears', r.status === 200 && sdb.calls[0].args.p_call === null && r.body.call.call === null);
  sdb = fakeRpc({});
  r = await json(await call({ call: 'MAYBE' }));
  check('shadow: unknown call 400, no database call', r.status === 400 && sdb.calls.length === 0);
  r = await json(await call({ revision: -1 }));
  check('shadow: bad revision 400', r.status === 400 && sdb.calls.length === 0);
  r = await json(await call({ trade_id: 'x' }));
  check('shadow: bad trade 400', r.status === 400);
  r = await json(await call({ commissioner_name: '' }));
  check('shadow: name required', r.status === 400);
  r = await json(await call({ note: 'x'.repeat(301) }));
  check('shadow: note over 300 refused', r.status === 400);
  sdb = fakeRpc({ commissioner_shadow_call: { data: null, error: { code: '22023', message: 'Recompute this trade before making a call.' } } });
  r = await json(await call({}));
  check('shadow: database reason shown', r.status === 400 && r.body.error === 'Recompute this trade before making a call.');

  const recompute = (o) => handlers.handleCommissionerShadow(post({ token, action: 'RECOMPUTE', trade_id: TRADE_ID, revision: 1, shadow: SHADOW, commissioner_name: 'Commish', ...o }), { ...base, rpc: sdb.rpc });
  sdb = fakeRpc({ commissioner_shadow_recompute: { data: [{ revision: 1, verdict: 'QUESTIONABLE' }], error: null } });
  r = await json(await recompute({}));
  check('shadow: RECOMPUTE stores the result', r.status === 200 && sdb.calls[0].args.p_shadow.engine === 'v5.0-candidate.1' && r.body.shadow.verdict === 'QUESTIONABLE');
  sdb = fakeRpc({});
  r = await json(await recompute({ shadow: { engine: 'bad' } }));
  check('shadow: RECOMPUTE refuses a bad result', r.status === 400 && sdb.calls.length === 0);
  r = await json(await recompute({ shadow: null }));
  check('shadow: RECOMPUTE needs a result', r.status === 400 && sdb.calls.length === 0);
  r = await json(await handlers.handleCommissionerShadow(post({ token, action: 'DELETE', trade_id: TRADE_ID, revision: 0, commissioner_name: 'C' }), { ...base, rpc: sdb.rpc }));
  check('shadow: unknown action 400', r.status === 400);
}

// ---------------------------------------------------------------------------
// Web v4.5: release pair, injury rating and the picker's source on assets
// ---------------------------------------------------------------------------
{
  check('v4.5 and v4.0 no longer accepted (v5.0 cleanup)', validation.validateTradePayload(snapshot({ web_release: 'v4.5' })).message === 'Unsupported Web Release version.' && !validation.validateTradePayload(snapshot({ web_release: 'v4.0' })).valid);
  const SOURCE = { roster_id: 555221362, snapshot_id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', season: 2027, week: 9, status: 'ROSTER',
    filled: { name: 'Jaylen Watson', ovr: '81' }, edited: ['ovr'] };
  const withAsset = (extra) => snapshot({ web_release: 'v5.5', user_team_assets: [Object.assign({ type: 'Player', name: 'Jaylen Watson', pos: 'CB', ovr: '84' }, extra)] });
  check('asset with a picker source and injury rating accepted', validation.validateTradePayload(withAsset({ injury: '81', source: SOURCE })).valid);
  check('blank injury and no source accepted', validation.validateTradePayload(withAsset({ injury: '', source: null })).valid);
  check('injury rating out of range refused', validation.validateTradePayload(withAsset({ injury: '120' })).message === 'Injury rating must be a whole number from 0 to 99.' && !validation.validateTradePayload(withAsset({ injury: '8.5' })).valid);
  const bad = (src) => validation.validateTradePayload(withAsset({ source: src })).message === 'The player picker information is invalid.';
  check('bad picker source refused (roster id, export id, edited field, size)',
    bad({ ...SOURCE, roster_id: -1 }) && bad({ ...SOURCE, roster_id: '555' }) && bad({ ...SOURCE, snapshot_id: 'x' }) &&
    bad({ ...SOURCE, edited: ['salary'] }) && bad({ ...SOURCE, filled: 'x' }) && bad({ ...SOURCE, pad: 'x'.repeat(1600) }) && bad([1]));
  check('the source stays in the stored assets', validation.tradeForStorage(validation.validateTradePayload(withAsset({ injury: '81', source: SOURCE })).trade).user_team_assets[0].source.roster_id === 555221362);
}

// ---------------------------------------------------------------------------
// Web v5.0: v5.0 page with Ruleset v5.0 or v4.4; shadow from either engine
// ---------------------------------------------------------------------------
{
  const v = validation.validateTradePayload;
  check('v5.0 / v5.0 refused (v5.0 retired at the v5.1 cleanup)', !v(snapshot({ web_release: 'v5.0', ruleset_version: 'v5.0' })).valid);
  check('v5.0 / v4.4 refused (v5.0 retired)', !v(snapshot({ web_release: 'v5.0', ruleset_version: 'v4.4' })).valid);
  check('v5.5 / v4.2 refused: ruleset message', v(snapshot({ web_release: 'v5.5', ruleset_version: 'v4.2' })).message === 'Unsupported Ruleset version.');
  check('v4.5 / v5.0 refused (v4.5 retired)', !v(snapshot({ web_release: 'v4.5', ruleset_version: 'v5.0' })).valid);
  const SH = { engine: 'v4.4', ruleset: 'v4.4', curve_id: null, A: { raw: 1, adj: 1 }, B: { raw: 1, adj: 1 }, verdict: 'FAIR', distance: 0, mode: 'DRAFT_ONLY', favored: null, drivers: [] };
  check('shadow from v4.4 accepted', validation.validateShadow(SH).valid && validation.validateShadow({ ...SH, engine: 'v5.0', ruleset: 'v5.0' }).valid);
  check('shadow with an unknown ruleset refused', !validation.validateShadow({ ...SH, ruleset: 'v9' }).valid);
}

// ---------------------------------------------------------------------------
// Web v5.0 Owner mode: the owner function and owner-opened commissioner sessions
// ---------------------------------------------------------------------------
{
  const TOKEN = 'A'.repeat(43);
  const HASH = await owner.sha256Hex(TOKEN);
  const ME = { authUserId: 'auth-1', githubUserId: '123456', login: 'owner-login' };
  const removed = [];
  const deps = (responses, extra = {}) => {
    const db = fakeRpc(responses);
    return { db, d: { rpc: db.rpc, secret: SECRET, nowSeconds: () => NOW, log: quiet, randomToken: () => TOKEN,
      getSignIn: async (t) => (t === 'good-access-token-xxxxxxxx' ? ME : t === 'stranger-access-token-xxxx' ? { ...ME, authUserId: 'auth-2', githubUserId: '999' } : null),
      deleteAuthUser: async (id) => { removed.push(id); }, ...extra } };
  };

  // Sign in
  let { db, d } = deps({ owner_session_start: (a) => ({ data: a.p_github_user_id === '123456' ? 'OK' : 'NOT_OWNER', error: null }) });
  let r = await json(await owner.handleOwner(post({ action: 'sign_in', access_token: 'good-access-token-xxxxxxxx', user_agent: 'x'.repeat(400) }), d));
  check('owner sign-in: the owner gets a session token', r.status === 200 && r.body.session.token === TOKEN && r.body.session.login === 'owner-login');
  check('owner sign-in: the database gets only the token hash, the GitHub ID and a capped user agent',
    db.calls[0].args.p_token_sha256 === HASH && db.calls[0].args.p_github_user_id === '123456' && db.calls[0].args.p_user_agent.length === 300 && !JSON.stringify(db.calls).includes(TOKEN));
  r = await json(await owner.handleOwner(post({ action: 'SIGN_IN', access_token: 'stranger-access-token-xxxx' }), d));
  check('owner sign-in: anyone else is refused, and their sign-in removed', r.status === 403 && r.body.error === "This account isn't the site owner." && removed.includes('auth-2'));
  r = await json(await owner.handleOwner(post({ action: 'SIGN_IN', access_token: 'expired-access-token-xxxx' }), d));
  check('owner sign-in: a GitHub sign-in Supabase rejects -> 401', r.status === 401);
  r = await json(await owner.handleOwner(post({ action: 'SIGN_IN', access_token: 'short' }), d));
  check('owner sign-in: missing access token -> 400', r.status === 400);
  ({ d } = deps({ owner_session_start: { data: 'NOT_SET', error: null } }));
  r = await json(await owner.handleOwner(post({ action: 'SIGN_IN', access_token: 'good-access-token-xxxxxxxx' }), d));
  check('owner sign-in: no owner entry yet -> 403 with the SQL step', r.status === 403 && r.body.error.includes('owner_set_github_user'));
  ({ d } = deps({}, { getSignIn: async () => ({ authUserId: 'auth-3', githubUserId: null, login: null }) }));
  r = await json(await owner.handleOwner(post({ action: 'SIGN_IN', access_token: 'good-access-token-xxxxxxxx' }), d));
  check('owner sign-in: not a GitHub account -> refused and removed', r.status === 403 && removed.includes('auth-3'));

  // Token checks
  ({ db, d } = deps({ owner_session_check: { data: [{ valid: true, github_login: 'owner-login', open_sessions: 2 }], error: null } }));
  r = await json(await owner.handleOwner(post({ action: 'CHECK', owner_token: TOKEN }), d));
  check('owner check: signed in, with the login and open sessions', r.status === 200 && r.body.signedIn && r.body.openSessions === 2 && db.calls[0].args.p_token_sha256 === HASH);
  ({ d } = deps({ owner_session_check: { data: [{ valid: false }], error: null } }));
  r = await json(await owner.handleOwner(post({ action: 'CHECK', owner_token: TOKEN }), d));
  check('owner check: ended or idle 30 days -> 401', r.status === 401);
  ({ db, d } = deps({}));
  r = await json(await owner.handleOwner(post({ action: 'LEAGUES', owner_token: 'not a token' }), d));
  check('owner actions: a malformed token is refused without a database call', r.status === 401 && db.calls.length === 0);
  ({ d } = deps({ owner_web_leagues: { data: null, error: { code: '28000', message: 'Owner sign-in required.' } } }));
  r = await json(await owner.handleOwner(post({ action: 'LEAGUES', owner_token: TOKEN }), d));
  check('owner actions: the database refusing the session -> 401', r.status === 401 && r.body.error === 'Owner sign-in required.');

  // Sign out
  ({ db, d } = deps({ owner_sign_out: { data: 3, error: null } }));
  r = await json(await owner.handleOwner(post({ action: 'SIGN_OUT_EVERYWHERE', owner_token: TOKEN }), d));
  check('sign out everywhere: every session', r.status === 200 && r.body.ended === 3 && db.calls[0].args.p_everywhere === true);
  r = await json(await owner.handleOwner(post({ action: 'SIGN_OUT', owner_token: TOKEN }), d));
  check('sign out: this browser only', db.calls[1].args.p_everywhere === false);

  // League list
  ({ d } = deps({ owner_web_leagues: { data: [{ league_id: LEAGUE, league_name: 'L', status: 'ACTIVE', official_ruleset: 'v5.0', active_trades: 7, latest_export_complete: true }], error: null } }));
  r = await json(await owner.handleOwner(post({ action: 'LEAGUES', owner_token: TOKEN }), d));
  check('league list: camelCase rows', r.status === 200 && r.body.leagues[0].id === LEAGUE && r.body.leagues[0].officialRuleset === 'v5.0' && r.body.leagues[0].activeTrades === 7 && r.body.leagues[0].latestExportComplete === true);

  // Ruleset toggle
  ({ db, d } = deps({ owner_web_set_official_ruleset: { data: [{ league_name: 'L', official_ruleset: 'v5.2', changed: true }], error: null } }));
  r = await json(await owner.handleOwner(post({ action: 'SET_RULESET', owner_token: TOKEN, league_id: LEAGUE, ruleset: 'v5.2', confirm_name: ' L ' }), d));
  check('ruleset: switched, typed name passed to the database', r.status === 200 && r.body.league.changed && db.calls[0].args.p_confirm_name === 'L' && db.calls[0].args.p_ruleset === 'v5.2');
  r = await json(await owner.handleOwner(post({ action: 'SET_RULESET', owner_token: TOKEN, league_id: LEAGUE, ruleset: 'v3.0', confirm_name: 'L' }), d));
  check('ruleset: only v5.2 or v5.3', r.status === 400);
  r = await json(await owner.handleOwner(post({ action: 'SET_RULESET', owner_token: TOKEN, league_id: LEAGUE, ruleset: 'v4.4', confirm_name: 'L' }), d));
  check('ruleset: no longer back to v4.4', r.status === 400 && r.body.error.includes('v5.2 or v5.3') && db.calls.length === 1);
  r = await json(await owner.handleOwner(post({ action: 'SET_RULESET', owner_token: TOKEN, league_id: LEAGUE, ruleset: 'v5.2' }), d));
  check('ruleset: the typed name is required', r.status === 400 && r.body.error.includes('Type the league name'));
  ({ d } = deps({ owner_web_set_official_ruleset: { data: null, error: { code: '22023', message: 'Type the league name exactly to confirm.' } } }));
  r = await json(await owner.handleOwner(post({ action: 'SET_RULESET', owner_token: TOKEN, league_id: LEAGUE, ruleset: 'v5.2', confirm_name: 'Wrong' }), d));
  check('ruleset: a name that does not match -> 400 with the reason', r.status === 400 && r.body.error === 'Type the league name exactly to confirm.');

  // Commissioner access everywhere
  ({ db, d } = deps({ owner_web_open_commissioner: { data: [{ league_id: LEAGUE, league_name: 'L' }], error: null } }));
  r = await json(await owner.handleOwner(post({ action: 'OPEN_COMMISSIONER', owner_token: TOKEN, league_id: LEAGUE }), d));
  check('open commissioner: a commissioner session for that league, marked owner', r.status === 200 && r.body.session.leagueId === LEAGUE && r.body.session.owner === true);
  const ownerToken = r.body.session.token;
  const verified = await sessions.verifyCommissionerSession(ownerToken, SECRET, NOW + 10);
  check('open commissioner: the token carries the owner flag; password sessions do not',
    verified.valid && verified.payload.owner === true && (await sessions.verifyCommissionerSession((await sessions.createCommissionerSession(SECRET, LEAGUE, NOW)).token, SECRET, NOW + 10)).payload.owner === undefined);
  r = await json(await owner.handleOwner(post({ action: 'OPEN_COMMISSIONER', owner_token: TOKEN, league_id: 'x' }), d));
  check('open commissioner: a valid league is required', r.status === 400);
  r = await json(await owner.handleOwner(post({ action: 'NOPE', owner_token: TOKEN }), d));
  check('unknown owner action -> 400', r.status === 400);

  // Commissioner actions in an owner session are recorded as "Site owner"
  const cdb = fakeRpc({ review_league_trade: { data: [{ trade_id: TRADE_ID, trade_number: 1, review_status: 'REVIEWED', current_revision: 0 }], error: null } });
  const cbase = { secret: SECRET, nowSeconds: () => NOW + 10, log: quiet, rpc: cdb.rpc };
  r = await json(await handlers.handleReviewTrade(post({ token: ownerToken, trade_id: TRADE_ID, action: 'REVIEW', commissioner_name: 'Someone' }), cbase));
  check('owner session: review recorded as "Site owner", whatever name is typed', r.status === 200 && cdb.calls[0].args.p_commissioner_name === 'Site owner');
  r = await json(await handlers.handleReviewTrade(post({ token: ownerToken, trade_id: TRADE_ID, action: 'REVIEW' }), cbase));
  check('owner session: no name needed', r.status === 200);
  const { token: pwToken } = await sessions.createCommissionerSession(SECRET, LEAGUE, NOW);
  const before = cdb.calls.length;
  r = await json(await handlers.handleReviewTrade(post({ token: pwToken, trade_id: TRADE_ID, action: 'REVIEW', commissioner_name: ' site  OWNER ' }), cbase));
  check('password session: "Site owner" is reserved', r.status === 400 && cdb.calls.length === before);
  r = await json(await handlers.handleCommissionerSessionCheck(post({ token: ownerToken }), cbase));
  check('session check reports the owner flag', r.status === 200 && r.body.session.owner === true);
}

// Web v5.0 Owner mode part 2: actions passed to owner_web_action
{
  const TOKEN = 'C'.repeat(43);
  const HASH = await owner.sha256Hex(TOKEN);
  const logged = [];
  const mk = (reply) => { const db = fakeRpc({ owner_web_action: reply }); return { db, d: { rpc: db.rpc, secret: SECRET, log: (m, x) => logged.push([m, x]), getSignIn: async () => null } }; };
  let { db, d } = mk({ data: [{ result: 'Password set.' }], error: null });
  let r = await json(await owner.handleOwner(post({ action: 'set_password', owner_token: TOKEN, league_id: LEAGUE, args: { password: 'a-long-password' } }), d));
  check('owner part 2: league action passed through with the token hash', r.status === 200 && r.body.result[0].result === 'Password set.'
    && db.calls[0].args.p_token_sha256 === HASH && db.calls[0].args.p_action === 'SET_PASSWORD' && db.calls[0].args.p_league_id === LEAGUE);
  r = await json(await owner.handleOwner(post({ action: 'AUDIT', owner_token: TOKEN, args: { action: 'RULESET_CHANGED' } }), d));
  check('owner part 2: oversight needs no league', r.status === 200 && db.calls[1].args.p_league_id === null && db.calls[1].args.p_args.action === 'RULESET_CHANGED');
  const before = db.calls.length;
  r = await json(await owner.handleOwner(post({ action: 'RENAME', owner_token: TOKEN, args: { new_name: 'x' } }), d));
  check('owner part 2: a league action without a league -> 400, no database call', r.status === 400 && db.calls.length === before);
  r = await json(await owner.handleOwner(post({ action: 'RENAME', owner_token: TOKEN, league_id: 'nope' }), d));
  check('owner part 2: a malformed league -> 400', r.status === 400);
  r = await json(await owner.handleOwner(post({ action: 'AUDIT', owner_token: TOKEN, args: ['x'] }), d));
  check('owner part 2: args must be an object', r.status === 400);
  r = await json(await owner.handleOwner(post({ action: 'AUDIT', owner_token: TOKEN, args: { x: 'y'.repeat(5000) } }), d));
  check('owner part 2: oversized args -> 413', r.status === 413);
  ({ d } = mk({ data: null, error: { code: '23505', message: "A league named 'L' already exists." } }));
  r = await json(await owner.handleOwner(post({ action: 'CREATE_LEAGUE', owner_token: TOKEN, args: { name: 'L' } }), d));
  check('owner part 2: a name in use -> 409 with the reason', r.status === 409 && r.body.error.includes('already exists'));
  ({ d } = mk({ data: null, error: { code: 'XX000', message: 'boom' } }));
  r = await json(await owner.handleOwner(post({ action: 'SET_PASSWORD', owner_token: TOKEN, league_id: LEAGUE, args: { password: 'secret-pass-123' } }), d));
  check('owner part 2: a server error never logs the password', r.status === 500 && !JSON.stringify(logged).includes('secret-pass-123'));
}

// Web v5.1: draft rollover notice and export status, commissioner-feedback,
// the Owner league list's new fields, SET_STALE_HOURS, the v5.1 release pairs.
{
  const base = { secret: SECRET, nowSeconds: () => NOW, log: quiet };
  const token = (await sessions.createCommissionerSession(SECRET, LEAGUE, NOW)).token;
  const ownerToken = (await sessions.createCommissionerSession(SECRET, LEAGUE, NOW, undefined, true)).token;
  const FB = 'ffffffff-ffff-4fff-8fff-ffffffffffff';
  const STATUS = { export: { stale: true, stale_hours: 72, hours_since: 80, incomplete: false }, last_rollover: { draft_year: 2028, new_current_draft_year: 2029, automatic: true } };

  let db = fakeRpc({ commissioner_league_status: { data: STATUS, error: null }, commissioner_draft_picks: { data: [], error: null } });
  let r = await json(await handlers.handleCommissionerPicks(post({ token }), { ...base, rpc: db.rpc }));
  check('v5.1 picks: status first (a due rollover runs before the list), then the picks', db.calls.map(c => c.name).join(',') === 'commissioner_league_status,commissioner_draft_picks' && db.calls[0].args.p_league_id === LEAGUE);
  check('v5.1 picks: lastRollover and exportStatus returned', r.status === 200 && r.body.lastRollover.automatic === true && r.body.exportStatus.stale === true && r.body.exportStatus.hours_since === 80);
  db = fakeRpc({ commissioner_league_status: { data: null, error: { code: 'XX000', message: 'boom' } }, commissioner_draft_picks: { data: [], error: null } });
  r = await json(await handlers.handleCommissionerPicks(post({ token }), { ...base, rpc: db.rpc }));
  check('v5.1 picks: a status failure never blocks the list', r.status === 200 && r.body.lastRollover === null && r.body.exportStatus === null);

  const row = { feedback_id: FB, created_at: '2026-11-30T12:00:00Z', kind: 'BUG', message: 'Pick missing', name: 'Pat', trade: null, status: 'NEW', note: null, marked_by: null, marked_at: null };
  db = fakeRpc({ commissioner_feedback: { data: [row], error: null } });
  r = await json(await handlers.handleCommissionerFeedback(post({ token }), { ...base, rpc: db.rpc }));
  check('feedback: LIST for the token\'s league, camelCase', r.status === 200 && db.calls[0].args.p_league_id === LEAGUE && r.body.feedback[0].id === FB && r.body.feedback[0].message === 'Pick missing' && r.body.feedback[0].status === 'NEW');
  r = await json(await handlers.handleCommissionerFeedback(post({ action: 'LIST' }), { ...base, rpc: db.rpc }));
  check('feedback: no token 401', r.status === 401);
  r = await json(await handlers.handleCommissionerFeedback(post({ token, league_id: OTHER_LEAGUE }), { ...base, rpc: db.rpc }));
  check('feedback: other league 403', r.status === 403);

  const mark = (o, rpc) => handlers.handleCommissionerFeedback(post({ token, action: 'mark', feedback_id: FB, status: 'done', note: ' Fixed ', commissioner_name: ' Commish ', ...o }), { ...base, rpc });
  db = fakeRpc({ commissioner_feedback_mark: { data: [{ feedback_id: FB, status: 'DONE' }], error: null } });
  r = await json(await mark({}, db.rpc));
  check('feedback: MARK normalized and passed on', r.status === 200 && db.calls[0].args.p_status === 'DONE' && db.calls[0].args.p_note === 'Fixed' && db.calls[0].args.p_commissioner_name === 'Commish' && r.body.feedback.status === 'DONE');
  db = fakeRpc({ commissioner_feedback_mark: { data: [{ feedback_id: FB, status: 'SEEN' }], error: null } });
  r = await json(await mark({ status: 'seen', note: '   ' }, db.rpc));
  check('feedback: a blank note is sent as none', r.status === 200 && db.calls[0].args.p_note === null);
  db = fakeRpc({});
  for (const [o, label] of [[{ status: 'maybe' }, 'unknown status'], [{ feedback_id: 'x' }, 'bad id'], [{ note: 'n'.repeat(501) }, 'note over 500'], [{ note: 5 }, 'note not text'], [{ commissioner_name: '' }, 'no name'], [{ commissioner_name: 'Site Owner' }, 'the owner name']]) {
    r = await json(await mark(o, db.rpc));
    check(`feedback: ${label} -> 400, no database call`, r.status === 400 && db.calls.length === 0);
  }
  db = fakeRpc({ commissioner_feedback_mark: { data: [{ feedback_id: FB, status: 'DONE' }], error: null } });
  r = await json(await handlers.handleCommissionerFeedback(post({ token: ownerToken, action: 'MARK', feedback_id: FB, status: 'DONE', commissioner_name: 'Anyone' }), { ...base, rpc: db.rpc }));
  check('feedback: in an owner-opened session the mark is recorded as Site owner', r.status === 200 && db.calls[0].args.p_commissioner_name === 'Site owner');
  db = fakeRpc({ commissioner_feedback_mark: { data: null, error: { code: 'P0002', message: 'Feedback not found.' } } });
  r = await json(await mark({}, db.rpc));
  check('feedback: not found -> 404 with the reason', r.status === 404 && r.body.error === 'Feedback not found.');
  r = await json(await handlers.handleCommissionerFeedback(post({ token, action: 'DELETE' }), { ...base, rpc: db.rpc }));
  check('feedback: unknown action 400', r.status === 400);

  const TOKEN = 'D'.repeat(43);
  const odb = fakeRpc({
    owner_web_leagues: { data: [{ league_id: LEAGUE, league_name: 'L', export_status: { stale: true }, shadow_tally: { v5_right: 2, waiting: 1 }, current_draft_year: 2029 }], error: null },
    owner_web_action: { data: { export_stale_hours: 96 }, error: null },
  });
  const od = { rpc: odb.rpc, secret: SECRET, log: quiet, getSignIn: async () => null };
  r = await json(await owner.handleOwner(post({ action: 'LEAGUES', owner_token: TOKEN }), od));
  check('owner: league list adds export status, shadow tally and draft year', r.status === 200 && r.body.leagues[0].exportStatus.stale === true && r.body.leagues[0].shadowTally.v5_right === 2 && r.body.leagues[0].currentDraftYear === 2029);
  const before = odb.calls.length;
  r = await json(await owner.handleOwner(post({ action: 'SET_STALE_HOURS', owner_token: TOKEN, args: { hours: 96 } }), od));
  check('owner: SET_STALE_HOURS needs a league', r.status === 400 && odb.calls.length === before);
  r = await json(await owner.handleOwner(post({ action: 'set_stale_hours', owner_token: TOKEN, league_id: LEAGUE, args: { hours: 96 } }), od));
  check('owner: SET_STALE_HOURS passed through', r.status === 200 && odb.calls.at(-1).args.p_action === 'SET_STALE_HOURS' && odb.calls.at(-1).args.p_args.hours === 96 && r.body.result.export_stale_hours === 96);

  const v = (t) => validation.validateTradePayload(t);
  check('v5.5 / v5.3 accepted (Web v5.4), and v5.5 corrects v5.2, v5.1, v5.0 and v4.4 trades', ['v5.3', 'v5.2', 'v5.1', 'v5.0', 'v4.4'].every(r => v(snapshot({ web_release: 'v5.5', ruleset_version: r })).valid));
  check('v5.3 / v5.2 refused with the reload message, and so is v5.3 / v5.3 (v5.3 retired at the v5.4 cleanup)', v(snapshot({ web_release: 'v5.3', ruleset_version: 'v5.2' })).message === 'Unsupported Web Release version.' && !v(snapshot({ web_release: 'v5.3', ruleset_version: 'v5.3' })).valid);
  check('the v5.3 top-pick path is accepted', v(snapshot({ web_release: 'v5.5', ruleset_version: 'v5.3', evaluation_mode: 'TOP_PICK' })).valid);
  check('shadow: v5.3 engine and the top-pick driver accepted', validation.validateShadow({ engine: 'v5.3', ruleset: 'v5.3', curve_id: null, A: { raw: 1, adj: 1 }, B: { raw: 1, adj: 1 }, verdict: 'FAIR', distance: 0, mode: 'TOP_PICK', favored: null, drivers: ['topPicks'], assets: { A: [1], B: [1] } }).valid);
  check('v5.2 / v5.2 refused: v5.2 retired at the v5.3 cleanup', !v(snapshot({ web_release: 'v5.2', ruleset_version: 'v5.2' })).valid);
  check('shadow: v5.2 engine and the future-pick driver accepted', validation.validateShadow({ engine: 'v5.2', ruleset: 'v5.2', curve_id: null, A: { raw: 1, adj: 1 }, B: { raw: 1, adj: 1 }, verdict: 'FAIR', distance: 0, mode: 'DRAFT_ONLY', favored: null, drivers: ['futurePicks'], assets: { A: [1], B: [1] } }).valid);
  check('v5.2 / v5.1 refused with the reload message', v(snapshot({ web_release: 'v5.2', ruleset_version: 'v5.1' })).message === 'Unsupported Web Release version.');
  check('v5.5 / v5.0 and v5.4 / v4.4 accepted (corrections, a league switched back)', v(snapshot({ web_release: 'v5.5', ruleset_version: 'v5.0' })).valid && v(snapshot({ web_release: 'v5.5', ruleset_version: 'v4.4' })).valid);
  check('v5.1 / v5.1 refused (v5.1 retired at the v5.2 cleanup)', !v(snapshot({ web_release: 'v5.1', ruleset_version: 'v5.1' })).valid);
  check('v5.1 / v5.0 refused with the reload message', v(snapshot({ web_release: 'v5.1', ruleset_version: 'v5.0' })).message === 'Unsupported Web Release version.');
  check('shadow: v5.1 engine and the cornerstone driver accepted, unknown ones refused', (() => {
    const S = { engine: 'v5.1', ruleset: 'v5.1', curve_id: null, A: { raw: 1, adj: 1 }, B: { raw: 1, adj: 1 }, verdict: 'FAIR', distance: 0, mode: 'DIRECTIONAL', favored: null, drivers: ['cornerstone'], assets: { A: [1], B: [1] } };
    return validation.validateShadow(S).valid && !validation.validateShadow({ ...S, engine: 'v5.9' }).valid && !validation.validateShadow({ ...S, drivers: ['vibes'] }).valid;
  })());
  check('v5.5 / v5.0 accepted (a v5.0 trade corrected)', v(snapshot({ web_release: 'v5.5', ruleset_version: 'v5.0' })).valid);
  check('v5.5 / v4.4 accepted (a league switched back, or a v4.4 trade corrected)', v(snapshot({ web_release: 'v5.5', ruleset_version: 'v4.4' })).valid);
  check('v5.5 / v4.2 refused', !v(snapshot({ web_release: 'v5.5', ruleset_version: 'v4.2' })).valid);
  check('the v5.0 like-for-like swap path is accepted', v(snapshot({ web_release: 'v5.5', ruleset_version: 'v5.0', evaluation_mode: 'LIKE_FOR_LIKE_SWAP' })).valid);
  check('an unknown path is still refused', !v(snapshot({ web_release: 'v5.5', ruleset_version: 'v5.0', evaluation_mode: 'SIDEWAYS' })).valid);
}

// ---------------------------------------------------------------------------
// Web v5.5: league rules
// ---------------------------------------------------------------------------
{
  const v = (t) => validation.validateTradePayload(t);
  check('v5.4 pages are refused with the reload message (retired at the v5.5 cleanup)', ['v5.3', 'v4.4'].every(r => v(snapshot({ web_release: 'v5.4', ruleset_version: r })).message === 'Unsupported Web Release version.'));
  const calls = [];
  let reply = { data: { captains: true, verdicts: true, captain_list: [] }, error: null };
  const rpc = async (name, args) => {
    calls.push([name, args]);
    if (name === 'league_lookup') return { data: [{ league_id: LEAGUE, league_name: 'Sample League' }], error: null };
    if (name === 'submit_league_trade') return { data: [{ trade_id: TRADE_ID, trade_number: 9, accepted_at: 't' }], error: null };
    if (name === 'commissioner_league_teams') return { data: [], error: null };
    return reply;
  };
  const session = await import('../supabase/functions/_shared/commissioner-session.ts');
  const token = (await session.createCommissionerSession(SECRET, LEAGUE, NOW)).token;
  const other = (await session.createCommissionerSession(SECRET, OTHER_LEAGUE, NOW)).token;
  const owner = (await session.createCommissionerSession(SECRET, LEAGUE, NOW, 30, true)).token;
  const deps = { rpc, secret: SECRET, nowSeconds: () => NOW, log: () => {} };
  const send = async (override, d = deps) => { calls.length = 0; return json(await accept.handleAcceptTrade(post(leagueBody(override === undefined ? {} : { override })), d)); };
  const sent = () => (calls.find(c => c[0] === 'submit_league_trade') || [])[1];

  let r = await send(undefined);
  check('no override: nothing extra is sent to the database', r.status === 200 && sent() && !('p_override_reason' in sent()));
  r = await send({ token, commissioner_name: ' Commish ', reason: ' Done in Madden ' });
  check('override: checked, trimmed and passed on', r.status === 200 && sent().p_override_reason === 'Done in Madden' && sent().p_override_by === 'Commish');
  r = await send({ token: owner, commissioner_name: 'x', reason: 'r' });
  check('override in Owner mode is recorded as the site owner', sent().p_override_by === 'Site owner');
  const refused = [
    ['a made-up token', { token: 'abc.def', commissioner_name: 'C', reason: 'r' }, 401],
    ['no token', { commissioner_name: 'C', reason: 'r' }, 401],
    ["another league's session", { token: other, commissioner_name: 'C', reason: 'r' }, 403],
    ['no reason', { token, commissioner_name: 'C', reason: '  ' }, 400],
    ['a reason over 500 characters', { token, commissioner_name: 'C', reason: 'x'.repeat(501) }, 400],
    ['no name', { token, reason: 'r' }, 400],
    ["the site owner's name", { token, commissioner_name: 'site  OWNER', reason: 'r' }, 400],
    ['not an object', 'yes', 400],
  ];
  for (const [label, o, status] of refused) {
    r = await send(o);
    check(`override refused: ${label}`, r.status === status && !sent(), JSON.stringify(r));
  }
  r = await send({ token, commissioner_name: 'C', reason: 'r' }, { ...deps, nowSeconds: () => NOW + 3600 });
  check('override refused: an expired session', r.status === 401 && !sent());
  r = await send({ token, commissioner_name: 'C', reason: 'r' }, { ...deps, secret: undefined });
  check('override refused: no secret configured', r.status === 500 && !sent());

  const teams = async (b) => { calls.length = 0; return json(await handlers.handleCommissionerTeams(post({ token, ...b }), deps)); };
  r = await teams({ action: 'LIST' });
  check('team list carries the league rules', r.status === 200 && r.body.rules.captains === true);
  reply = { data: null, error: { message: 'x' } };
  r = await teams({ action: 'LIST' });
  check('... and still loads if the rules fail', r.status === 200 && r.body.rules === null);
  reply = { data: { captains: false, verdicts: true, captain_list: [] }, error: null };
  r = await teams({ action: 'SET_RULES', captains: false, verdicts: true, commissioner_name: 'C' });
  check('SET_RULES: saved for the session league', r.status === 200 && r.body.rules.verdicts === true && calls[0][0] === 'commissioner_set_league_rules' && calls[0][1].p_league_id === LEAGUE && calls[0][1].p_captains === false);
  check('SET_RULES: needs on or off for both, and a name', (await teams({ action: 'SET_RULES', captains: 'yes', verdicts: true, commissioner_name: 'C' })).status === 400 && (await teams({ action: 'SET_RULES', captains: true, verdicts: true })).status === 400 && calls.length === 0);
  r = await teams({ action: 'SET_CAPTAIN', team_id: TEAM_A, side: 'OFFENSE', roster_id: 101, commissioner_name: 'C' });
  check('SET_CAPTAIN: passed on', r.status === 200 && calls[0][0] === 'commissioner_set_captain' && calls[0][1].p_roster_id === 101 && calls[0][1].p_reason === null);
  await teams({ action: 'SET_CAPTAIN', team_id: TEAM_A, side: 'DEFENSE', roster_id: null, reason: ' typo ', commissioner_name: 'C' });
  check('SET_CAPTAIN: emptying a spot sends the reason', calls[0][1].p_roster_id === null && calls[0][1].p_reason === 'typo');
  for (const [label, b] of [['side', { side: 'KICKER' }], ['team', { team_id: 'x' }], ['player', { roster_id: '101' }], ['reason', { reason: 'x'.repeat(501) }]]) {
    r = await teams({ action: 'SET_CAPTAIN', team_id: TEAM_A, side: 'OFFENSE', roster_id: 101, commissioner_name: 'C', ...b });
    check(`SET_CAPTAIN: bad ${label} refused`, r.status === 400 && calls.length === 0);
  }
  reply = { data: null, error: { code: '22023', message: "A captain can't be replaced. To fix a mistake, add a reason." } };
  r = await teams({ action: 'SET_CAPTAIN', team_id: TEAM_A, side: 'OFFENSE', roster_id: 102, commissioner_name: 'C' });
  check("SET_CAPTAIN: the database's reason is shown", r.status === 400 && r.body.error.includes("can't be replaced"));
  r = await json(await handlers.handleCommissionerTeams(post({ action: 'SET_RULES', captains: true, verdicts: true, commissioner_name: 'C' }), deps));
  check('SET_RULES: needs a session', r.status === 401);
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
