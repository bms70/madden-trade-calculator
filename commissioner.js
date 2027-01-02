/*
 * Madden League Trade Calculator - Commissioner area (Web v2.0)
 *
 * Replaces the v1.5.0 Admin tab. Per league, behind that league's
 * commissioner password: the review queue, all trades, Mark reviewed /
 * Correct / Reverse, and the league's audit log (spec section 3.5).
 *
 * SECURITY BOUNDARY. Everything here runs in the browser and is untrusted by
 * the backend. The session token is held in memory only (never localStorage
 * or sessionStorage), is tied to one league, and every action is authorized
 * server-side (review-trade checks the token's league). Expiry checks and
 * hidden buttons here are usability aids only.
 *
 * Correction mode loads a trade into the calculator; v4.4 re-runs as usual
 * and Save correction sends buildTradeSnapshot() with a reason.
 *
 * Web v4.0: League activity (roster moves between recent exports, with a
 * handled mark; trades to check, with player linking) and a "Posture
 * warning" flag in the review queue.
 *
 * Web v4.5: Shadow (another ruleset next to the trade's own): trades where the
 * two disagree, what drove it, a call per trade (v4.4 right / v5 right /
 * neither), the Gate D tally, and Recompute (older trades, after a correction
 * or a refit). A saved correction recomputes its trade's shadow.
 *
 * Web v3.0: Draft picks (move a pick by hand, Draft complete) and Exports
 * (review each Snallabot export, mark one current). Corrections keep each
 * pick's choice; the picks the trade moved are offered again.
 *
 * Loaded last. Uses $, esc, state, emptyAsset, render, buildTradeSnapshot
 * (calculator-ui.js), historyBadge, historySideHeading, historyPackageSummary,
 * formatHistoryDate, resetTradeHistory (trade-history.js) and LeagueMode.
 */

(function () {
  'use strict';

  const STORE_NAME = 'maddenTrade.commissionerName';
  // Owner mode (Web v5.0): the name an owner-opened session acts under.
  const OWNER_NAME = 'Site owner';

  const area = {
    session: null,        // { token, expiresAt, leagueId, leagueName }
    signingIn: false,
    trades: [],
    pending: null,        // { trade, action } for the Review / Reverse form
    notice: '',           // last action's result, shown before the queue count
    correction: null,     // { trade, teamA, teamB } while correcting
    teams: [],            // commissioner team list (v2.1), with owner labels
    teamNotice: '',       // last team save result, shown before the team count
    rules: null,          // v5.5: { captains, verdicts, captain_list }
    rulesNotice: '',
    captainFix: {},       // 'teamId|SIDE' -> true while a mistake is being fixed
    captainDraft: {},     // 'teamId|SIDE' -> { pick, reason }: chosen, not saved yet
    captainSaving: false,
    captainRosters: {},   // team id -> players, for the captain lists
    picks: null,          // v3.0: { currentDraftYear, rolloverDue, latestSeason, picks }
    pickYear: 'ALL',      // Draft picks filter: a draft year or 'ALL'
    pickTeam: null,       // Draft picks filter: the team shown
    send: { year: null, round: 1, orig: null, to: '' },  // Send a pick form
    pickNotice: '',
    confirmDraft: false,  // Draft complete asks once more
    snapshots: [],        // v3.0: newest exports
    snapshotNotice: '',
    activity: null,       // v4.0: { moves, issues }
    activityNotice: '',
    candidates: {},       // v4.0: trade id -> player list
    shadow: null,         // v4.5: { trades }
    shadowAll: false,     // Shadow list: every trade, not just disagreements
    shadowHumans: false,  // Shadow list: include human-vs-human trades
    shadowOpen: {},       // trade id -> details shown
    shadowNotice: '',
    shadowBusy: false,
    curve: null,          // v4.5: { id, curve } for recompute
    exportStatus: null,   // v5.1: { stale, incomplete, hours_since, stale_hours, ... }
    feedback: null,       // v5.1: league feedback [{ id, kind, message, status, note, ... }]
    feedbackNotice: ''
  };

  const ACTIONS = {
    TRADE_REVIEWED: 'Reviewed',
    TRADE_CORRECTED: 'Corrected',
    TRADE_REVERSED: 'Reversed',
    TRADE_DELETED: 'Deleted (v1.5.0 Admin)',
    PRE_LEAGUE_MIGRATION: 'Pre-league history moved in',
    LEAGUE_CREATED: 'League created',
    LEAGUE_RENAMED: 'League renamed',
    LEAGUE_STATUS_CHANGED: 'League status changed',
    COMMISSIONER_PASSWORD_SET: 'Commissioner password set',
    IMPORT_SECRET_ROTATED: 'Import secret changed',
    TEAM_UPDATED: 'Team updated',
    PICK_OWNERSHIP_CHANGED: 'Pick moved',
    PICKS_SET_UP: 'Draft picks set up',
    DRAFT_COMPLETED: 'Draft complete',
    SNAPSHOT_MARKED_CURRENT: 'Export marked current',
    ROSTER_MOVE_HANDLED: 'Roster move handled',
    TRADE_PLAYER_LINKED: 'Trade player linked',
    SHADOW_CALL: 'Shadow call',
    SHADOW_RECOMPUTED: 'Shadow recomputed',
    CONTRACT_CURVE_FITTED: 'Contract curve refit',
    LEAGUE_SETTING_CHANGED: 'League setting changed',
    CAPTAIN_SET: 'Captain set',
    BLOCKED_TRADE_LOGGED: 'Blocked trade logged'
  };

  const CONTROL = { USER: 'Human', CPU: 'CPU' };

  // Players marked Starter on the new team, on one side, before the roles are flagged.
  const ROLE_CHECK_PLAYERS = 3;
  const ASSET_FIELDS = ['type', 'name', 'pick', 'timing', 'ovr', 'age', 'pos', 'dev', 'cap', 'years', 'league', 'current', 'projected', 'pick_id', 'pick_number', 'injury', 'source'];
  const EDITED_NAMES = { name: 'name', pos: 'position', ovr: 'OVR', age: 'age', dev: 'dev trait', cap: 'cap hit', years: 'years left', league: 'years in league', injury: 'injury rating' };

  // --------------------------------------------------------------------------
  // Helpers
  // --------------------------------------------------------------------------

  function storageGet(key) {
    try { return window.localStorage.getItem(key); } catch { return null; }
  }

  function storageSet(key, value) {
    try { window.localStorage.setItem(key, value); } catch { /* not remembered */ }
  }

  function entered() {
    return window.LeagueMode?.isLeague() ? window.LeagueMode.state.entered : null;
  }

  function sessionValid() {
    let league = entered();
    if (!area.session || !league || area.session.leagueId !== league.id) return false;
    let expires = Date.parse(area.session.expiresAt);
    return Number.isFinite(expires) && expires > Date.now();
  }

  function text(id, value) {
    let el = $(id);
    if (el) el.textContent = value || '';
  }

  function teamByName(name) {
    if (!name || !window.LeagueMode) return null;
    return window.LeagueMode.state.teams.find(t => window.LeagueMode.teamFullName(t) === name) || null;
  }

  function assetKey(list) {
    return (Array.isArray(list) ? list : [])
      .map(a => [a.type, a.name, a.pick, a.timing, a.ovr, a.age, a.pos].join('|'))
      .sort()
      .join(';');
  }

  // Why a trade deserves a look: not FAIR, human to human, or a near-duplicate
  // (same teams and assets within 24 hours of another active trade).
  function tradeFlags(trade, all) {
    let flags = [];
    if (trade.rule_status === 'VOTE') flags.push('Needs a league vote');
    if (trade.rule_status === 'OVERRIDE') flags.push(trade.rule_code === 'CAPTAIN' ? 'Has a captain' : 'Blocked by the league rules');
    if (trade.verdict && trade.verdict !== 'FAIR') flags.push(`Rated ${trade.verdict}`);

    let a = teamByName(trade.submitting_team);
    let b = teamByName(trade.other_team);
    if (a && b && a.controlled_by === 'USER' && b.controlled_by === 'USER') flags.push('Human to human');

    let when = Date.parse(trade.accepted_at);
    let key = assetKey(trade.user_team_assets) + '>' + assetKey(trade.cpu_team_assets);
    let swapped = assetKey(trade.cpu_team_assets) + '>' + assetKey(trade.user_team_assets);
    let twin = all.some(other => {
      if (String(other.id) === String(trade.id) || !trade.submitting_team) return false;
      let gap = Math.abs(Date.parse(other.accepted_at) - when);
      if (!(gap <= 24 * 3600 * 1000)) return false;
      let same = other.submitting_team === trade.submitting_team && other.other_team === trade.other_team &&
        assetKey(other.user_team_assets) + '>' + assetKey(other.cpu_team_assets) === key;
      let mirror = other.submitting_team === trade.other_team && other.other_team === trade.submitting_team &&
        assetKey(other.user_team_assets) + '>' + assetKey(other.cpu_team_assets) === swapped;
      return same || mirror;
    });
    if (twin) flags.push('Possible duplicate');
    // v4.0: the posture FYI warned a human owner at submission.
    let warnings = trade.posture && Array.isArray(trade.posture.warnings) ? trade.posture.warnings : [];
    if (warnings.length) flags.push(`Posture warning (${warnings.map(w => w.team).join(', ')})`);
    // v4.5: players picked from the export and then changed by hand.
    let edited = [...(trade.user_team_assets || []), ...(trade.cpu_team_assets || [])]
      .filter(x => x && x.source && Array.isArray(x.source.edited) && x.source.edited.length)
      .map(x => `${x.name || 'player'}: ${x.source.edited.map(k => EDITED_NAMES[k] || k).join(', ')}`);
    if (edited.length) flags.push(`Hand-edited (${edited.join('; ')})`);
    // One side gives three or more players marked as starters for their new
    // team. The export has no depth chart, so only the commissioner can check.
    // user_team_assets is what the submitting team receives.
    for (let [list, team] of [[trade.user_team_assets, trade.submitting_team], [trade.cpu_team_assets, trade.other_team]]) {
      let starters = (Array.isArray(list) ? list : []).filter(x => x && x.type === 'Player' && x.projected === 'Starter');
      if (starters.length >= ROLE_CHECK_PLAYERS) {
        flags.push(`Check these roles: ${starters.map(x => x.name || `${x.ovr || '?'} OVR ${x.pos || 'player'}`).join(', ')} all marked as starters for ${team || 'their new team'}`);
      }
    }
    // v4.5: the shadow ruleset gave a different verdict (information only).
    let shadowRow = area.shadow && area.shadow.trades.find(t => String(t.tradeId) === String(trade.id));
    if (shadowRow && shadowInfo(shadowRow).verdictDiffers) flags.push(`${shadowRulesetOf(shadowRow)} differs (${shadowRow.shadow.verdict})`);
    return flags;
  }

  // Oldest first, unreviewed league trades only (pre-league trades stay in All trades).
  function queueTrades(all) {
    return all
      .filter(t => t.review_status === 'UNREVIEWED' && !t.is_pre_league)
      .sort((x, y) => Date.parse(x.accepted_at) - Date.parse(y.accepted_at));
  }

  // --------------------------------------------------------------------------
  // Rendering
  // --------------------------------------------------------------------------

  function tradeCard(trade, flags) {
    let number = Number.isInteger(trade.trade_number) ? `Trade #${trade.trade_number}` : 'Trade';
    let actions = [];
    if (trade.review_status === 'UNREVIEWED') actions.push(['REVIEW', trade.rule_status === 'VOTE' ? 'Vote passed' : 'Mark reviewed', 'comm-review']);
    actions.push(['CORRECT', 'Correct', 'comm-correct']);
    actions.push(['REVERSE', trade.rule_status === 'VOTE' ? 'Vote failed: reverse' : 'Reverse', 'admin-delete-trade']);
    return `
      <article class="admin-trade-card">
        <div class="admin-trade-head">
          <div>
            <strong>${esc(number)}</strong> ${historyBadge(trade)}
            <div class="history-time">${esc(formatHistoryDate(trade.accepted_at))}${trade.submitter_name ? ' · ' + esc(trade.submitter_name) : ''}</div>
          </div>
          <span class="history-verdict">${esc(trade.verdict || 'UNKNOWN')}</span>
        </div>
        ${flags.length ? `<div class="comm-flags">${flags.map(f => `<span class="comm-flag">${esc(f)}</span>`).join('')}</div>` : ''}
        <div class="admin-trade-packages">
          <div><b>${esc(historySideHeading(trade, 'B'))}</b><span>${esc(historyPackageSummary(trade.cpu_team_assets, trade.ruleset_version))}</span></div>
          <div><b>${esc(historySideHeading(trade, 'A'))}</b><span>${esc(historyPackageSummary(trade.user_team_assets, trade.ruleset_version))}</span></div>
        </div>
        ${trade.submitter_note ? `<p class="comm-note">${esc(trade.submitter_note)}</p>` : ''}
        <div class="admin-trade-meta">
          <span>${esc(trade.web_release || '')} · Ruleset ${esc(trade.ruleset_version || '')}</span>
          <span class="comm-actions">
            ${actions.map(([action, label, cls]) => `<button type="button" class="btn ${cls}" data-action="${action}" data-trade-id="${esc(trade.id)}">${label}</button>`).join('')}
          </span>
        </div>
      </article>`;
  }

  function auditCard(event) {
    let label = ACTIONS[event.action] || event.action || 'Action';
    let who = [event.actorName, event.actorRole ? event.actorRole.toLowerCase() : ''].filter(Boolean).join(', ');
    let d = event.details && typeof event.details === 'object' ? event.details : {};
    let details = '';
    if (d.verdict_before) {
      details = `Verdict ${d.verdict_before} → ${d.verdict_after}`;
    } else if (event.action === 'TEAM_UPDATED' && d.team) {
      let parts = [];
      if (d.controlled_by_before && d.controlled_by_before !== d.controlled_by_after) {
        parts.push(`${CONTROL[d.controlled_by_before] || d.controlled_by_before} → ${CONTROL[d.controlled_by_after] || d.controlled_by_after}`);
      }
      if (d.owner_label_changed) parts.push('owner label changed');
      if (d.source === 'snallabot') parts.push('loaded from Snallabot');
      details = `${d.team}${parts.length ? ': ' + parts.join(', ') : ''}`;
    } else if (event.action === 'TEAM_UPDATED' && d.source === 'snallabot') {
      details = `Teams loaded from Snallabot (${d.added || 0} added, ${d.updated || 0} updated)`;
    } else if (event.action === 'TRADE_REVIEWED' && d.vote === 'APPROVED') {
      details = 'The league vote passed';
    } else if (event.action === 'BLOCKED_TRADE_LOGGED') {
      details = d.text || '';
    } else if (event.action === 'CAPTAIN_SET') {
      details = `${d.team} ${d.side === 'OFFENSE' ? 'offense' : 'defense'}: ${d.before ? `${d.before} → ` : ''}${d.after || 'no captain'}`;
    } else if (event.action === 'LEAGUE_SETTING_CHANGED' && d.setting === 'league_rules') {
      let on = v => v ? 'on' : 'off';
      details = [d.captains_before !== d.captains_after ? `Captain rule ${on(d.captains_after)}` : '',
        d.verdicts_before !== d.verdicts_after ? `Verdict rule ${on(d.verdicts_after)}` : ''].filter(Boolean).join(', ');
    }
    return `
      <article class="admin-audit-card">
        <div class="admin-audit-head">
          <div>
            <strong>${Number.isInteger(event.tradeNumber) ? `Trade #${event.tradeNumber}` : 'League'}</strong>
            <div class="history-time">${esc(formatHistoryDate(event.occurredAt))}${who ? ' · ' + esc(who) : ''}</div>
          </div>
          <span class="admin-audit-action comm-audit-${esc(String(event.action || '').toLowerCase())}">${esc(label)}</span>
        </div>
        ${event.reason || details ? `<div class="admin-audit-detail">${details ? `<span>${esc(details)}</span>` : ''}${event.reason ? `<span>${esc(event.reason)}</span>` : ''}</div>` : ''}
      </article>`;
  }

  function bindActions() {
    for (let button of document.querySelectorAll('#commissioner [data-action]')) {
      button.onclick = () => {
        let trade = area.trades.find(t => String(t.id) === button.dataset.tradeId);
        if (!trade) return;
        if (button.dataset.action === 'CORRECT') startCorrection(trade);
        else openAction(trade, button.dataset.action);
      };
    }
  }

  function renderLists() {
    let queue = queueTrades(area.trades);
    $('#commQueue').innerHTML = queue.map(t => tradeCard(t, tradeFlags(t, area.trades))).join('');
    let count = queue.length ? `${queue.length} to review.` : 'Nothing to review.';
    text('#commQueueStatus', area.notice ? `${area.notice} ${count}` : count);
    $('#commAll').innerHTML = area.trades.map(t => tradeCard(t, [])).join('');
    text('#commAllStatus', area.trades.length ? '' : 'No trades in this league yet.');
    bindActions();
  }

  function paint() {
    let league = entered();
    let valid = sessionValid();
    $('#commNoLeague').hidden = !!league;
    $('#commLocked').hidden = !league || valid;
    $('#commUnlocked').hidden = !league || !valid;
    if (league) text('#commLeagueName', league.name);
    if (valid) {
      let until = new Date(area.session.expiresAt).toLocaleTimeString();
      text('#commSessionStatus', area.session.owner
        ? `Opened ${area.session.leagueName} as the site owner (Owner mode) until ${until}. Actions are recorded as the site owner.`
        : `Signed in to ${area.session.leagueName} until ${until}.`);
    }
    let name = $('#commName');
    if (name) name.readOnly = !!(valid && area.session.owner);
  }

  // --------------------------------------------------------------------------
  // Session
  // --------------------------------------------------------------------------

  function signOut(message) {
    let wasOwner = !!area.session?.owner;
    area.session = null;
    let nameField = $('#commName');
    if (wasOwner && nameField && nameField.value === OWNER_NAME) nameField.value = storageGet(STORE_NAME) || '';
    area.trades = [];
    area.pending = null;
    area.notice = '';
    if (area.correction) endCorrection(false);
    let password = $('#commPassword');
    if (password) password.value = '';
    $('#commAction').hidden = true;
    $('#commQueue').innerHTML = '';
    $('#commAll').innerHTML = '';
    $('#commAudit').innerHTML = '';
    area.teams = [];
    area.teamNotice = '';
    $('#commTeams').innerHTML = '';
    text('#commTeamsStatus', '');
    area.rules = null;
    area.rulesNotice = '';
    area.captainFix = {};
    area.captainDraft = {};
    area.captainRosters = {};
    renderRules();
    area.picks = null;
    area.pickNotice = '';
    area.confirmDraft = false;
    $('#commPicks').innerHTML = '';
    text('#commPicksStatus', '');
    area.snapshots = [];
    area.snapshotNotice = '';
    $('#commSnapshots').innerHTML = '';
    text('#commSnapshotsStatus', '');
    area.activity = null;
    area.activityNotice = '';
    area.exportStatus = null;
    renderExportAlert();
    area.feedback = null;
    area.feedbackNotice = '';
    if ($('#commFeedbackList')) $('#commFeedbackList').innerHTML = '';
    text('#commFeedbackStatus', '');
    area.candidates = {};
    for (let id of ['#commActivityCheck', '#commActivityHandled', '#commActivityIssues', '#commActivityOther']) $(id).innerHTML = '';
    text('#commActivityStatus', '');
    area.shadow = null;
    area.shadowNotice = '';
    area.shadowOpen = {};
    area.curve = null;
    $('#commShadowList').innerHTML = '';
    text('#commShadowTally', '');
    text('#commShadowSummary', '');
    text('#commShadowStatus', '');
    text('#commStatus', message || '');
    paint();
  }

  // Owner mode (Web v5.0): signed in as the site owner, the Commissioner area
  // opens in any league without the password. Actions are recorded as the site
  // owner (the function sets the name; the database gives it the owner role).
  async function openAsOwner() {
    let league = entered();
    if (!league || area.signingIn || !window.OwnerMode?.signedIn()) return false;
    area.signingIn = true;
    text('#commStatus', 'Opening as the site owner...');
    try {
      let session = await window.OwnerMode.commissionerSession(league.id);
      if (!session || session.leagueId !== league.id || entered()?.id !== league.id) {
        text('#commStatus', '');
        return false;
      }
      area.session = session;
      text('#commStatus', '');
      let name = $('#commName');
      if (name) name.value = OWNER_NAME;
      paint();
      await loadAll();
      return true;
    } finally {
      area.signingIn = false;
    }
  }

  // 401 from any function = the session is over.
  function handleFailure(result, statusId) {
    if (result.status === 401) {
      let wasOwner = !!area.session?.owner;
      signOut('Your commissioner session ended. Sign in again.');
      if (wasOwner) openAsOwner();
      return;
    }
    text(statusId, result.error);
  }

  async function signIn(event) {
    event.preventDefault();
    let league = entered();
    if (!league || area.signingIn) return;
    let password = $('#commPassword').value;
    if (!password) return;

    area.signingIn = true;
    $('#commLoginButton').disabled = true;
    text('#commStatus', 'Signing in...');

    try {
      let result = await window.MaddenStorage.commissionerLogin(league.name, password);
      $('#commPassword').value = '';

      if (!result.ok) {
        if (result.status === 429 && result.data && Number.isFinite(result.data.retryAfterSeconds)) {
          let minutes = Math.max(1, Math.ceil(result.data.retryAfterSeconds / 60));
          text('#commStatus', `Too many wrong passwords. Try again in ${minutes} minute${minutes === 1 ? '' : 's'}.`);
        } else {
          text('#commStatus', result.error);
        }
        return;
      }

      let session = result.data.session;
      if (!session || session.leagueId !== league.id) {
        text('#commStatus', 'Sign-in returned an unexpected result.');
        return;
      }

      area.session = session;
      text('#commStatus', '');
      let name = $('#commName');
      if (name && !name.value) name.value = storageGet(STORE_NAME) || '';
      paint();
      await loadAll();
    } finally {
      area.signingIn = false;
      $('#commLoginButton').disabled = false;
    }
  }

  // --------------------------------------------------------------------------
  // Loading
  // --------------------------------------------------------------------------

  async function loadAll() {
    if (!sessionValid()) { paint(); return; }
    let league = entered();
    let token = area.session.token;
    text('#commQueueStatus', 'Loading trades...');
    text('#commAuditStatus', 'Loading the audit log...');

    let [history, audit, teams, picks, snapshots, activity, shadow, curve, curves, feedback] = await Promise.all([
      window.MaddenStorage.leagueHistory(league.name),
      window.MaddenStorage.commissionerAuditLog(token, league.id),
      window.MaddenStorage.commissionerTeams(token, league.id),
      window.MaddenStorage.commissionerPicks(token, league.id),
      window.MaddenStorage.commissionerSnapshots(token, league.id),
      window.MaddenStorage.commissionerActivity(token, league.id),
      window.MaddenStorage.commissionerShadow(token, league.id),
      window.MaddenStorage.leagueContractCurve(league.name),
      window.MaddenStorage.leagueContractCurves ? window.MaddenStorage.leagueContractCurves(league.name) : Promise.resolve({ ok: false, curves: [] }),
      window.MaddenStorage.commissionerFeedback
        ? window.MaddenStorage.commissionerFeedback(token, league.id)
        : Promise.resolve({ ok: true, data: { feedback: [] } })
    ]);

    if (!sessionValid() || entered() !== league) return;

    if (history.ok) {
      area.trades = history.data;
      renderLists();
    } else {
      text('#commQueueStatus', history.error);
    }

    if (audit.ok) {
      let events = Array.isArray(audit.data.events) ? audit.data.events : [];
      $('#commAudit').innerHTML = events.map(auditCard).join('');
      text('#commAuditStatus', events.length ? '' : 'No actions yet.');
    } else {
      handleFailure(audit, '#commAuditStatus');
    }

    if (!sessionValid()) return;
    if (teams.ok) {
      area.teams = Array.isArray(teams.data.teams) ? teams.data.teams : [];
      renderTeams();
      area.rules = teams.data.rules || null;
      area.captainRosters = {};
      renderRules();
    } else {
      handleFailure(teams, '#commTeamsStatus');
    }

    if (!sessionValid()) return;
    if (picks.ok) {
      setPicks(picks.data);
    } else {
      handleFailure(picks, '#commPicksStatus');
    }

    if (!sessionValid()) return;
    if (snapshots.ok) {
      area.snapshots = Array.isArray(snapshots.data.snapshots) ? snapshots.data.snapshots : [];
      renderSnapshots();
    } else {
      handleFailure(snapshots, '#commSnapshotsStatus');
    }

    if (!sessionValid()) return;
    if (activity.ok) {
      setActivity(activity.data);
    } else {
      handleFailure(activity, '#commActivityStatus');
    }

    if (!sessionValid()) return;
    area.curve = curve && curve.ok ? { id: curve.id, curve: curve.curve } : null;
    area.curves = curves && curves.ok ? curves.curves : [];
    if (shadow.ok) {
      setShadow(shadow.data);
    } else {
      handleFailure(shadow, '#commShadowStatus');
    }

    if (!sessionValid()) return;
    if (feedback.ok) {
      setFeedback(feedback.data);
    } else {
      handleFailure(feedback, '#commFeedbackStatus');
    }
  }

  // --------------------------------------------------------------------------
  // League feedback (v5.1): what members sent to this league's commissioner
  // --------------------------------------------------------------------------

  const FEEDBACK_KINDS = { BUG: 'Bug', IDEA: 'Idea', OTHER: 'Other' };
  const FEEDBACK_STATUSES = { NEW: 'New', SEEN: 'Seen', DONE: 'Done' };

  function setFeedback(data) {
    area.feedback = Array.isArray(data && data.feedback) ? data.feedback : [];
    renderFeedback();
  }

  function feedbackLine(f) {
    let id = attr(f.id);
    let when = f.createdAt ? new Date(f.createdAt) : null;
    let date = when && !Number.isNaN(when.getTime()) ? when.toLocaleString() : '';
    let meta = [FEEDBACK_KINDS[f.kind] || f.kind, date, f.name ? `from ${f.name}` : 'no name', f.trade ? 'includes the trade' : ''].filter(Boolean).join(' · ');
    let marked = f.markedBy ? `<div class="comm-move-handled">${esc(FEEDBACK_STATUSES[f.status] || f.status)} · ${esc(f.markedBy)}${f.note ? `: ${esc(f.note)}` : ''}</div>` : '';
    let buttons = Object.entries(FEEDBACK_STATUSES).map(([k, label]) =>
      `<button type="button" class="btn comm-feedback-mark${f.status === k ? ' active' : ''}" data-feedback-mark="${attr(k)}" data-feedback="${id}">${esc(label)}</button>`).join('');
    return `
      <div class="comm-move${f.status === 'NEW' ? ' check' : ''}">
        <div class="comm-move-main">${esc(f.message)}</div>
        <div class="comm-move-meta">${esc(meta)}</div>
        ${marked}
        <div class="comm-move-actions"><input type="text" maxlength="500" placeholder="Note (optional)" data-feedback-note="${id}" value="${attr(f.note || '')}" aria-label="Note">${buttons}</div>
      </div>`;
  }

  function renderFeedback() {
    let list = area.feedback;
    if (!list || !$('#commFeedbackList')) return;
    let fresh = list.filter(f => f.status === 'NEW').length;
    text('#commFeedbackSummary', list.length ? `${fresh} new · ${list.length} in all` : 'none yet');
    $('#commFeedbackList').innerHTML = list.map(feedbackLine).join('') ||
      '<p class="comm-empty">No feedback yet. Members send it with the Feedback button, choosing this league\'s commissioner.</p>';
    text('#commFeedbackStatus', area.feedbackNotice || '');
    for (let b of document.querySelectorAll('#commFeedbackList [data-feedback-mark]')) {
      b.onclick = () => markFeedback(b.dataset.feedback, b.dataset.feedbackMark);
    }
  }

  async function markFeedback(feedbackId, status) {
    if (!sessionValid()) { signOut('Your commissioner session ended. Sign in again.'); return; }
    let name = commissionerName();
    if (!name) { text('#commFeedbackStatus', 'Add your name at the top first; it goes in the audit log. Nothing was saved.'); return; }
    let noteField = document.querySelector(`[data-feedback-note="${feedbackId}"]`);
    let note = noteField ? String(noteField.value || '').trim() : '';
    let result = await window.MaddenStorage.markFeedback({ token: area.session.token, leagueId: area.session.leagueId,
      feedbackId, status, note, commissionerName: name });
    if (!result.ok) { handleFailure(result, '#commFeedbackStatus'); return; }
    let f = area.feedback && area.feedback.find(x => x.id === feedbackId);
    if (f) Object.assign(f, { status, note: note || null, markedBy: name, markedAt: new Date().toISOString() });
    area.feedbackNotice = `Marked ${FEEDBACK_STATUSES[status] || status}.`;
    renderFeedback();
  }

  // --------------------------------------------------------------------------
  // Shadow (v4.5): another ruleset next to the trade's own. A trade on the latest
  // ruleset is compared with the one before it; an older trade with the latest.
  // --------------------------------------------------------------------------

  const isV5 = r => /^v5\./.test(r || '');
  // A trade's own ruleset (v4.2 and earlier count as v4.4, as in corrections).
  function ownRulesetOf(t) {
    return isV5(t.rulesetVersion) ? t.rulesetVersion : 'v4.4';
  }
  function shadowRulesetOf(t) {
    return window.Ruleset.other(ownRulesetOf(t));
  }
  // The two rulesets a row compares, older first.
  function pairOf(t) {
    let own = ownRulesetOf(t), other = shadowRulesetOf(t), at = r => window.Ruleset.RULESETS.indexOf(r);
    return at(own) < at(other) ? { older: own, newer: other, ownNewer: false } : { older: other, newer: own, ownNewer: true };
  }

  // Stored names: V44_RIGHT is the older ruleset of the two, V5_RIGHT the newer.
  function callText(call, pair) {
    if (call === 'NEITHER') return pair ? 'Neither' : 'neither';
    let newer = call === 'V5_RIGHT';
    return pair ? `${newer ? pair.newer : pair.older} right` : `${newer ? 'newer' : 'older'} rules right`;
  }
  const CALLS = ['V44_RIGHT', 'V5_RIGHT', 'NEITHER'];
  const DRIVER_NAMES = { posture: 'posture', ls: 'long snapper', picks: 'pick values', durability: 'durability',
    aging: 'aging', contract: 'contract', verdict: 'verdict rule', cornerstone: 'cornerstone age', futurePicks: 'future pick values', topPicks: 'top-pick price' };
  const MOVED = 0.02;     // a distance change of 2 points or more counts as a disagreement

  function setShadow(data) {
    area.shadow = { trades: Array.isArray(data.trades) ? data.trades : [] };
    renderShadow();
    if (area.trades.length) renderLists();
  }

  function shadowControls(t) {
    let teams = t.posture && Array.isArray(t.posture.teams) ? t.posture.teams : null;
    let a = teams && teams.find(x => x.side === 'A'), b = teams && teams.find(x => x.side === 'B');
    return { A: (a && a.control) || t.submittingControl, B: (b && b.control) || t.otherControl };
  }

  // Signed balance: + when A receives more. Distance-free, so a move inside
  // the FAIR window shows too.
  function balance(a, b) {
    let hi = Math.max(Number(a) || 0, Number(b) || 0);
    return hi ? ((Number(a) || 0) - (Number(b) || 0)) / hi : 0;
  }

  function shadowInfo(t) {
    let c = shadowControls(t);
    let s = t.shadow;
    // A result made against another ruleset (v4.4, before 2027) doesn't count: recompute it.
    let fresh = !!s && Number(s.revision) === Number(t.currentRevision);
    let current = fresh && (s.ruleset || 'v5.0') === shadowRulesetOf(t);
    let humanCpu = (c.A === 'USER' && c.B === 'CPU') || (c.A === 'CPU' && c.B === 'USER');
    let twoHumans = c.A === 'USER' && c.B === 'USER';
    let verdictDiffers = current && s.verdict !== t.verdict;
    let moved = current ? Math.abs(balance(s.A.adj, s.B.adj) - balance(t.userAdjustedValue, t.cpuAdjustedValue)) : 0;
    return { controls: c, current, fresh, humanCpu, twoHumans, verdictDiffers, moved,
      disagree: current && (verdictDiffers || moved >= MOVED - 1e-9) };
  }

  function sideLabel(t, side, c) {
    let team = side === 'A' ? t.submittingTeam : t.otherTeam;
    let ctl = c[side] === 'USER' ? 'Human' : c[side] === 'CPU' ? 'CPU' : '';
    return `${team || '?'}${ctl ? ` (${ctl})` : ''}`;
  }

  function verdictText(v, distance, favored, t, c) {
    let bits = [v];
    if (distance > 0) bits.push(`${(distance * 100).toFixed(1)}% outside`);
    if (favored) bits.push(`favors ${favored === 'A' ? t.submittingTeam : t.otherTeam}`);
    return bits.join(', ');
  }

  function assetName(a, ruleset) {
    if (!a) return '';
    if (a.type === 'Draft Pick') return [historyAssetLabel({ ...a, pick_origin: null }, ruleset), a.timing].filter(Boolean).join(', ');
    return `${a.name || 'Player'} (${[a.pos, a.ovr].filter(Boolean).join(' ')}${a.age ? `, ${a.age}` : ''})`;
  }

  function shadowDetails(t) {
    let s = shadowInfo(t).current ? t.shadow : null, pair = pairOf(t);
    let rows = [];
    // "Gives" layout: the submitting team's side first, listing what it gives (side B).
    for (let [side, list] of [['B', t.cpuTeamAssets], ['A', t.userTeamAssets]]) {
      (Array.isArray(list) ? list : []).forEach((a, i) => {
        let own = Number(a.value), other = s && s.assets && s.assets[side] ? Number(s.assets[side][i]) : NaN;
        let [older, newer] = pair.ownNewer ? [other, own] : [own, other];
        rows.push(`<tr><td>${esc(side === 'A' ? t.otherTeam : t.submittingTeam)}</td><td>${esc(assetName(a, t.rulesetVersion))}</td><td class="num">${Number.isFinite(older) ? older.toFixed(2) : ''}</td><td class="num">${Number.isFinite(newer) ? newer.toFixed(2) : ''}</td></tr>`);
      });
    }
    let both = (a, b) => `${Number(a).toFixed(2)} / ${Number(b).toFixed(2)}`;
    let own = both(t.cpuAdjustedValue, t.userAdjustedValue), other = s ? both(s.B.adj, s.A.adj) : '';
    let totals = s ? `<tr class="comm-shadow-total"><td colspan="2">Adjusted: ${esc(t.submittingTeam)} / ${esc(t.otherTeam)} gives</td><td class="num">${pair.ownNewer ? other : own}</td><td class="num">${pair.ownNewer ? own : other}</td></tr>` : '';
    return `<table class="comm-shadow-table"><thead><tr><th>Given by</th><th>Asset</th><th class="num">${esc(pair.older)}</th><th class="num">${esc(pair.newer)}</th></tr></thead><tbody>${rows.join('')}${totals}</tbody></table>`;
  }

  function shadowLine(t) {
    let info = shadowInfo(t), s = t.shadow, c = info.controls, id = attr(t.tradeId);
    let head = `<b>Trade #${esc(t.tradeNumber)}</b> ${esc(sideLabel(t, 'A', c))} ⇄ ${esc(sideLabel(t, 'B', c))}`;
    let result, pair = pairOf(t);
    if (!info.current) {
      let own = ownRulesetOf(t), want = shadowRulesetOf(t);
      let why = s && !info.fresh ? `the ${want} result is for an earlier version of this trade` : `no ${want} result yet`;
      result = `${own} ${esc(t.verdict)} (official) · ${why}: recompute it.`;
    } else {
      let mine = balance(t.userAdjustedValue, t.cpuAdjustedValue), theirs = balance(s.A.adj, s.B.adj);
      let toward = (pair.ownNewer ? mine > theirs : theirs > mine) ? t.submittingTeam : t.otherTeam;
      let moved = !info.verdictDiffers && info.moved >= MOVED ? ` · ${pair.newer} moves the balance ${(info.moved * 100).toFixed(1)}% toward ${esc(toward)}` : '';
      let ownText = `${ownRulesetOf(t)} ${esc(t.verdict)} (official)`;
      let otherText = `${shadowRulesetOf(t)} ${esc(verdictText(s.verdict, s.distance, s.favored, t, c))} (shadow)`;
      result = `${pair.ownNewer ? `${otherText} → ${ownText}` : `${ownText} → ${otherText}`}${moved}`;
    }
    let drivers = info.current && Array.isArray(s.drivers) && s.drivers.length
      ? `<div class="comm-move-meta">What drove it: ${esc(s.drivers.map(d => DRIVER_NAMES[d] || d).join(', '))}</div>` : '';
    let callLine = t.call
      ? `<div class="comm-move-handled">Call: <b>${esc(callText(t.call, pair))}</b> by ${esc(t.calledBy || '')}${t.callNote ? `: ${esc(t.callNote)}` : ''}</div>`
      : t.staleCall ? `<div class="comm-move-handled">Earlier call (${esc(callText(t.staleCall))}) was for an earlier version of this trade or another comparison.</div>` : '';
    let buttons = info.current
      ? `<input type="text" maxlength="300" placeholder="Note (optional)" data-shadow-note="${id}" aria-label="Note for trade ${attr(t.tradeNumber)}">` +
        CALLS.map(k => `<button type="button" class="btn comm-shadow-call${t.call === k ? ' active' : ''}" data-shadow-call="${attr(k)}" data-trade="${id}">${esc(callText(k, pair))}</button>`).join('') +
        (t.call ? `<button type="button" class="btn comm-shadow-call" data-shadow-call="" data-trade="${id}">Clear</button>` : '')
      : '';
    let recompute = !info.current
      ? `<button type="button" class="btn comm-shadow-recompute" data-trade="${id}">Recompute</button>` : '';
    let open = !!area.shadowOpen[t.tradeId];
    return `
      <div class="comm-move${info.current && info.verdictDiffers && info.humanCpu && !t.call ? ' check' : ''}">
        <div class="comm-move-main">${head}</div>
        <div class="comm-move-meta">${result}${info.twoHumans ? ' · two human teams (not counted in the tally)' : ''}</div>
        ${drivers}${callLine}
        <div class="comm-move-actions">${buttons}${recompute}<button type="button" class="btn comm-shadow-details" data-trade="${id}">${open ? 'Hide' : 'Details'}</button></div>
        ${open ? shadowDetails(t) : ''}
      </div>`;
  }

  function renderShadow() {
    let info = area.shadow;
    if (!info) return;
    let rows = info.trades.map(t => ({ t, i: shadowInfo(t) }));
    let shown = rows.filter(({ t, i }) => (area.shadowHumans || !i.twoHumans) && (area.shadowAll || i.disagree || !i.current));
    let gate = rows.filter(({ i }) => i.humanCpu && i.current);
    let differs = gate.filter(({ i }) => i.verdictDiffers);
    let count = k => differs.filter(({ t }) => t.call === k).length;
    let missing = rows.filter(({ i }) => !i.current).length;
    text('#commShadowSummary', differs.length ? `${differs.length} ${differs.length === 1 ? 'disagreement' : 'disagreements'}` : 'no disagreements');
    text('#commShadowTally', `Human-vs-CPU trades compared: ${gate.length}. Different verdicts: ${differs.length} · newer rules right ${count('V5_RIGHT')} · older rules right ${count('V44_RIGHT')} · neither ${count('NEITHER')} · no call yet ${differs.filter(({ t }) => !t.call).length}.`);
    $('#commShadowList').innerHTML = shown.map(({ t }) => shadowLine(t)).join('') ||
      `<p class="comm-empty">${area.shadowAll ? 'No trades yet.' : 'No disagreements. Every trade gets the same verdict from both, within 2 points.'}</p>`;
    $('#commShadowAll').checked = area.shadowAll;
    $('#commShadowHumans').checked = area.shadowHumans;
    let all = $('#commShadowRecomputeAll');
    all.hidden = !missing;
    all.disabled = area.shadowBusy;
    all.textContent = `Recompute ${missing} ${missing === 1 ? 'trade' : 'trades'} without a current result`;
    text('#commShadowStatus', area.shadowNotice || `Members never see this. Trades on ${window.Ruleset.LATEST} are compared with ${window.Ruleset.PREVIOUS}, older trades with ${window.Ruleset.LATEST}. A call says which one got the trade right.`);
    for (let b of document.querySelectorAll('#commShadowList [data-shadow-call]')) b.onclick = () => shadowCall(b.dataset.trade, b.dataset.shadowCall || null);
    for (let b of document.querySelectorAll('#commShadowList .comm-shadow-recompute')) b.onclick = () => recomputeOne(b.dataset.trade);
    for (let b of document.querySelectorAll('#commShadowList .comm-shadow-details')) b.onclick = () => {
      area.shadowOpen[b.dataset.trade] = !area.shadowOpen[b.dataset.trade];
      renderShadow();
    };
  }

  async function reloadShadow() {
    if (!sessionValid()) return;
    let result = await window.MaddenStorage.commissionerShadow(area.session.token, area.session.leagueId);
    if (result.ok) setShadow(result.data);
    else handleFailure(result, '#commShadowStatus');
  }

  async function shadowCall(tradeId, call) {
    let t = area.shadow && area.shadow.trades.find(x => x.tradeId === tradeId);
    if (!t) return;
    if (!sessionValid()) { signOut('Your commissioner session ended. Sign in again.'); return; }
    let name = commissionerName();
    if (!name) { text('#commShadowStatus', 'Add your name at the top first; it goes in the audit log. Nothing was saved.'); return; }
    let noteField = document.querySelector(`[data-shadow-note="${tradeId}"]`);
    let note = call && noteField ? String(noteField.value || '').trim() : '';
    let result = await window.MaddenStorage.shadowCall({ token: area.session.token, leagueId: area.session.leagueId,
      tradeId, revision: Number(t.currentRevision), call, note, commissionerName: name });
    if (!result.ok) { handleFailure(result, '#commShadowStatus'); return; }
    area.shadowNotice = call ? `Trade #${t.tradeNumber}: ${callText(call, pairOf(t))}.` : `Trade #${t.tradeNumber}: call cleared.`;
    await reloadShadow();
    await loadAudit();
  }

  // The contract curve a trade was judged with: the one its stored result names,
  // else the newest one fitted before it was logged (the first, if it's older than all).
  function curveOf(t) {
    let all = area.curves || [];
    let named = t.shadow && Number(t.shadow.revision) === Number(t.currentRevision) && all.find(c => c.id === t.shadow.curve_id);
    if (named) return named;
    let before = all.filter(c => new Date(c.fittedAt) <= new Date(t.acceptedAt));
    return before[before.length - 1] || all[0] || null;
  }

  // Recomputes one trade in this browser and stores the result. curve = the one
  // to use (a correction just used today's); otherwise the trade's own.
  async function recomputeTrade(t, name, curve) {
    let used = curve || curveOf(t);
    if (!used) return { ok: false, error: 'The contract curves could not be loaded. Reload the page and try again.' };
    let shadow = window.LeagueMode && window.LeagueMode.buildShadow(
      { A: t.userTeamAssets, B: t.cpuTeamAssets }, t.posture, used, shadowRulesetOf(t), ownRulesetOf(t));
    if (!shadow) return { ok: false, error: 'The shadow ruleset could not value this trade.' };
    return window.MaddenStorage.shadowRecompute({ token: area.session.token, leagueId: area.session.leagueId,
      tradeId: t.tradeId, revision: Number(t.currentRevision), shadow, commissionerName: name });
  }

  async function recomputeOne(tradeId) {
    let t = area.shadow && area.shadow.trades.find(x => x.tradeId === tradeId);
    if (!t) return;
    if (!sessionValid()) { signOut('Your commissioner session ended. Sign in again.'); return; }
    let name = commissionerName();
    if (!name) { text('#commShadowStatus', 'Add your name at the top first; it goes in the audit log. Nothing was saved.'); return; }
    let result = await recomputeTrade(t, name);
    if (!result.ok) { handleFailure(result, '#commShadowStatus'); return; }
    area.shadowNotice = `Trade #${t.tradeNumber} recomputed.`;
    await reloadShadow();
    await loadAudit();
  }

  async function recomputeMissing() {
    if (!area.shadow || area.shadowBusy) return;
    if (!sessionValid()) { signOut('Your commissioner session ended. Sign in again.'); return; }
    let name = commissionerName();
    if (!name) { text('#commShadowStatus', 'Add your name at the top first; it goes in the audit log. Nothing was saved.'); return; }
    let todo = area.shadow.trades.filter(t => !shadowInfo(t).current);
    area.shadowBusy = true;
    let done = 0, failed = 0;
    try {
      for (let t of todo) {
        text('#commShadowStatus', `Recomputing trade #${t.tradeNumber} (${done + failed + 1} of ${todo.length})...`);
        let result = await recomputeTrade(t, name);
        if (result.ok) done++;
        else if (result.status === 401) { handleFailure(result, '#commShadowStatus'); return; }
        else failed++;
      }
    } finally {
      area.shadowBusy = false;
    }
    area.shadowNotice = `Recomputed ${done} ${done === 1 ? 'trade' : 'trades'}${failed ? `; ${failed} failed` : ''}.`;
    await reloadShadow();
    await loadAudit();
  }

  // --------------------------------------------------------------------------
  // League activity (v4.0)
  // --------------------------------------------------------------------------

  const MOVE_STATUS = {
    'NOT LOGGED': 'Not logged',
    LOGGED: 'Logged',
    SIGNING: 'Signed',
    RELEASE: 'Released',
    'PRACTICE SQUAD': 'Practice squad move'
  };

  function setActivity(data) {
    area.activity = {
      moves: Array.isArray(data.moves) ? data.moves : [],
      issues: Array.isArray(data.issues) ? data.issues : []
    };
    renderActivity();
  }

  function moveKey(m) {
    return `${m.rosterId}|${m.toSnapshotId}`;
  }

  function sideText(team, status, control) {
    if (!team) return status === 'FREE AGENT' ? 'Free agent' : 'Unknown team';
    let bits = [team];
    if (status && status !== 'ROSTER') bits.push(status === 'PRACTICE SQUAD' ? 'practice squad' : status.toLowerCase());
    if (control) bits.push(CONTROL[control] || control);
    return bits.length > 1 ? `${bits[0]} (${bits.slice(1).join(', ')})` : bits[0];
  }

  function moveLine(m, withActions) {
    let key = attr(moveKey(m));
    let what = `${m.player} (${[m.pos, m.ovr].filter(x => x !== null && x !== undefined && x !== '').join(' ')})`;
    let hint = [];
    if (m.status === 'LOGGED' && m.loggedTradeNumber) hint.push(`trade #${m.loggedTradeNumber}`);
    else hint.push(MOVE_STATUS[m.status] || m.status);
    if (m.contractChanged === true) hint.push('new contract');
    let handled = m.handledBy
      ? `<div class="comm-move-handled">Handled by ${esc(m.handledBy)}${m.handledNote ? `: ${esc(m.handledNote)}` : ''} <button type="button" class="btn comm-move-undo" data-move="${key}">Undo</button></div>`
      : '';
    let actions = withActions && !m.handledBy
      ? `<div class="comm-move-actions"><input type="text" maxlength="300" placeholder="Note (optional)" data-move-note="${key}" aria-label="Note for ${attr(m.player)}"><button type="button" class="btn comm-move-done" data-move="${key}">Mark handled</button></div>`
      : '';
    return `
      <div class="comm-move${m.checkThis && !m.handledBy ? ' check' : ''}">
        <div class="comm-move-main"><b>${esc(what)}</b> ${esc(sideText(m.fromTeam, m.fromStatus, m.fromControl))} → ${esc(sideText(m.toTeam, m.toStatus, m.toControl))}</div>
        <div class="comm-move-meta">Week ${esc(m.fromWeek ?? '?')} → ${esc(m.toWeek ?? '?')} · ${esc(hint.join(' · '))}</div>
        ${handled}${actions}
      </div>`;
  }

  function issueLine(i) {
    let id = attr(`${i.tradeId}|${i.assetRef}`);
    let what = `Trade #${i.tradeNumber} · ${i.asset}${i.pos ? ` (${[i.pos, i.ovr].filter(x => x !== null && x !== undefined).join(' ')})` : ''}`;
    let why = i.issue === 'NOT LINKED'
      ? (i.matchStatus === 'AMBIGUOUS' ? 'More than one player fits; choose the right one.' : 'No matching player found; choose the right one.')
      : `Linked to ${i.matchedPlayer || 'a player'}, but a later export still doesn't show him on ${i.toTeam}.`;
    let players = area.candidates[i.tradeId];
    let picker = players
      ? `<select data-issue-player="${id}" aria-label="Player for ${attr(what)}"><option value="">Choose the player</option>${players.map(p => `<option value="${attr(p.rosterId)}">${esc(`${p.player} · ${p.pos || ''} ${p.ovr ?? ''} · ${p.team}`)}</option>`).join('')}</select><button type="button" class="btn comm-issue-link" data-issue="${id}">Link</button>`
      : `<button type="button" class="btn comm-issue-choose" data-issue="${id}">Choose player</button>`;
    return `
      <div class="comm-move check">
        <div class="comm-move-main"><b>${esc(what)}</b> ${esc(i.fromTeam || '')} → ${esc(i.toTeam || '')}</div>
        <div class="comm-move-meta">${esc(why)}</div>
        <div class="comm-move-actions">${picker}</div>
      </div>`;
  }

  function renderActivity() {
    let info = area.activity;
    if (!info) return;
    let open = info.moves.filter(m => m.checkThis && !m.handledBy);
    let handled = info.moves.filter(m => m.checkThis && m.handledBy);
    let other = info.moves.filter(m => !m.checkThis);
    let toCheck = open.length + info.issues.length;
    text('#commActivitySummary', toCheck ? `${toCheck} to check` : 'nothing to check');
    $('#commActivityCheck').innerHTML = open.map(m => moveLine(m, true)).join('') || '<p class="comm-empty">No unlogged moves involving human teams.</p>';
    $('#commActivityHandled').innerHTML = handled.map(m => moveLine(m, false)).join('');
    $('#commActivityHandledWrap').hidden = !handled.length;
    $('#commActivityIssues').innerHTML = info.issues.map(issueLine).join('') || '<p class="comm-empty">Every traded player is linked and was seen on his new team.</p>';
    $('#commActivityOther').innerHTML = other.map(m => moveLine(m, false)).join('');
    text('#commActivityOtherCount', `${other.length} other ${other.length === 1 ? 'move' : 'moves'} (logged trades, CPU trades, signings, releases, practice squad)`);
    text('#commActivityStatus', area.activityNotice || 'Moves between the newest exports. A move between human teams that no submitted trade explains needs a look: submit the trade, or mark it handled with a note.');
    for (let button of document.querySelectorAll('#commActivity [data-move]')) {
      button.onclick = () => markMove(button.dataset.move, !button.classList.contains('comm-move-undo'));
    }
    for (let button of document.querySelectorAll('#commActivity .comm-issue-choose')) {
      button.onclick = () => loadCandidates(button.dataset.issue.split('|')[0]);
    }
    for (let button of document.querySelectorAll('#commActivity .comm-issue-link')) {
      button.onclick = () => {
        let [tradeId, assetRef] = button.dataset.issue.split('|');
        let select = document.querySelector(`[data-issue-player="${button.dataset.issue}"]`);
        linkPlayer(tradeId, assetRef, select && select.value ? Number(select.value) : null);
      };
    }
  }

  async function reloadActivity() {
    if (!sessionValid()) return;
    let result = await window.MaddenStorage.commissionerActivity(area.session.token, area.session.leagueId);
    if (result.ok) setActivity(result.data);
    else handleFailure(result, '#commActivityStatus');
  }

  async function markMove(key, handled) {
    let move = area.activity && area.activity.moves.find(m => moveKey(m) === key);
    if (!move) return;
    if (!sessionValid()) { signOut('Your commissioner session ended. Sign in again.'); return; }
    let name = commissionerName();
    if (!name) {
      text('#commActivityStatus', 'Add your name at the top first; it goes in the audit log. Nothing was saved.');
      return;
    }
    let noteField = document.querySelector(`[data-move-note="${key}"]`);
    let note = handled && noteField ? String(noteField.value || '').trim() : '';
    let result = await window.MaddenStorage.markMoveHandled({
      token: area.session.token, leagueId: area.session.leagueId,
      rosterId: Number(move.rosterId), toSnapshotId: move.toSnapshotId, handled, note, commissionerName: name
    });
    if (!result.ok) { handleFailure(result, '#commActivityStatus'); return; }
    move.handledBy = handled ? name : null;
    move.handledNote = handled ? (note || null) : null;
    area.activityNotice = handled ? `${move.player}: marked handled.` : `${move.player}: back on the list.`;
    renderActivity();
    await loadAudit();
  }

  async function loadCandidates(tradeId) {
    if (!sessionValid()) { signOut('Your commissioner session ended. Sign in again.'); return; }
    let result = await window.MaddenStorage.playerCandidates({ token: area.session.token, leagueId: area.session.leagueId, tradeId });
    if (!result.ok) { handleFailure(result, '#commActivityStatus'); return; }
    area.candidates[tradeId] = Array.isArray(result.data.players) ? result.data.players : [];
    if (!area.candidates[tradeId].length) area.activityNotice = 'No players from that trade\'s export to choose from.';
    renderActivity();
  }

  async function linkPlayer(tradeId, assetRef, rosterId) {
    if (!sessionValid()) { signOut('Your commissioner session ended. Sign in again.'); return; }
    let name = commissionerName();
    if (!name) {
      text('#commActivityStatus', 'Add your name at the top first; it goes in the audit log. Nothing was saved.');
      return;
    }
    if (!rosterId) {
      text('#commActivityStatus', 'Choose the player first.');
      return;
    }
    let result = await window.MaddenStorage.linkTradePlayer({
      token: area.session.token, leagueId: area.session.leagueId, tradeId, assetRef, rosterId, commissionerName: name
    });
    if (!result.ok) { handleFailure(result, '#commActivityStatus'); return; }
    area.activityNotice = `Linked to ${result.data.link.matchedPlayer || 'that player'}.`;
    delete area.candidates[tradeId];
    await reloadActivity();
    await loadAudit();
  }

  // --------------------------------------------------------------------------
  // Draft picks (v3.0)
  // --------------------------------------------------------------------------

  function ordinal(round) {
    return { 1: '1st', 2: '2nd', 3: '3rd' }[round] || `${round}th`;
  }

  function setPicks(data) {
    area.picks = {
      currentDraftYear: typeof data.currentDraftYear === 'number' ? data.currentDraftYear : null,
      rolloverDue: data.rolloverDue === true,
      latestSeason: data.latestSeason ?? null,
      lastRollover: data.lastRollover && typeof data.lastRollover === 'object' ? data.lastRollover : null,
      picks: Array.isArray(data.picks) ? data.picks : []
    };
    // v5.1: the export status comes with the picks (after any automatic rollover).
    area.exportStatus = data.exportStatus && typeof data.exportStatus === 'object' ? data.exportStatus : null;
    renderExportAlert();
    let years = [...new Set(area.picks.picks.map(p => p.draftYear))].sort();
    if (area.pickYear !== 'ALL' && !years.includes(area.pickYear)) area.pickYear = 'ALL';
    area.confirmDraft = false;
    renderPicks();
  }

  // v5.1: "Draft 2028 completed automatically from the export of Nov 30." for
  // the rollover that made the current draft year current.
  function rolloverNotice(info) {
    let r = info && info.lastRollover;
    if (!r || !info.currentDraftYear || r.new_current_draft_year !== info.currentDraftYear) return '';
    let day = v => { let d = v ? new Date(v) : null; return d && !Number.isNaN(d.getTime()) ? d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : ''; };
    if (r.automatic) {
      let when = day(r.export_received_at);
      return `Draft ${r.draft_year} completed automatically${when ? ` from the export of ${when}` : ''}. The current draft is now ${r.new_current_draft_year}.`;
    }
    let when = day(r.occurred_at);
    return `Draft ${r.draft_year} marked complete${r.by ? ` by ${r.by}` : ''}${when ? ` on ${when}` : ''}.`;
  }

  // v5.1: warns when the league's Snallabot exports look behind.
  function exportAlertText(s) {
    if (!s || s.connected !== true) return '';
    let fix = 'If the league has advanced, send a manual export from Snallabot.';
    if (s.incomplete) return `The newest Snallabot export arrived incomplete. ${fix}`;
    if (s.stale && s.newest_complete_at == null) return `No complete Snallabot export yet. ${fix}`;
    if (s.stale) return `No complete Snallabot export for ${s.hours_since} hours (the warning starts at ${s.stale_hours}). ${fix}`;
    return '';
  }

  // The export in use has every roster but no free agents (they can arrive last,
  // so it waits 15 minutes before saying so).
  function freeAgentAlertText() {
    let s = (area.snapshots || []).find(x => x.isCurrent);
    if (!s || !s.complete || s.freeAgents || Date.now() - new Date(s.receivedAt).getTime() < 15 * 60000) return '';
    return 'The export in use has no free agents, so League activity can miss signings and releases. Send it again from Snallabot.';
  }

  function renderExportAlert() {
    let el = $('#commExportAlert');
    if (!el) return;
    let msg = [exportAlertText(area.exportStatus), freeAgentAlertText()].filter(Boolean).join(' ');
    el.hidden = !msg;
    el.textContent = msg ? `⚠ ${msg}` : '';
  }

  function pickTeamOptions(selected) {
    let teams = [...area.teams].sort((a, b) => String(a.abbreviation).localeCompare(String(b.abbreviation)));
    return teams.map(t => `<option value="${attr(t.teamId)}"${t.teamId === selected ? ' selected' : ''}>${esc(t.abbreviation)}</option>`).join('');
  }

  function renderPicks() {
    let info = area.picks;
    let year = info && info.currentDraftYear;
    $('#commPickControls').hidden = !year;
    $('#commPickSend').hidden = !year;
    $('#commDraftComplete').hidden = !year;
    $('#commPickRollover').hidden = !(year && info.rolloverDue);
    let notice = rolloverNotice(info);
    $('#commPickNotice').hidden = !notice;
    text('#commPickNotice', notice);
    if (!year) {
      text('#commPicksSummary', 'not set up');
      text('#commPicksStatus', info ? "Draft picks aren't set up for this league yet. The site owner turns them on." : '');
      $('#commPicks').innerHTML = '';
      return;
    }
    let moved = info.picks.filter(p => p.ownerTeamId !== p.originalTeamId).length;
    text('#commPicksSummary', `current draft ${year} · ${moved} ${moved === 1 ? 'pick' : 'picks'} moved`);
    text('#commPickRollover', info.rolloverDue
      ? `The newest export shows the ${year} draft class on rosters. The draft rolls over automatically; Draft complete does it now.`
      : '');

    let years = [...new Set(info.picks.map(p => p.draftYear))].sort();
    $('#commPickYear').innerHTML = `<option value="ALL"${area.pickYear === 'ALL' ? ' selected' : ''}>All drafts</option>` +
      years.map(y => `<option value="${y}"${y === area.pickYear ? ' selected' : ''}>${y}${y === year ? ' (current)' : ''}</option>`).join('');

    // By team (2026-11-28): the team's own picks (wherever they are now) and
    // the picks it holds from other teams, by draft and round.
    let teams = [...area.teams].sort((a, b) => String(a.abbreviation).localeCompare(String(b.abbreviation)));
    if (!teams.some(t => t.teamId === area.pickTeam)) {
      let human = teams.find(t => t.controlledBy === 'USER');
      area.pickTeam = (human || teams[0] || {}).teamId ?? null;
    }
    $('#commPickTeam').innerHTML = teams.map(t => `<option value="${attr(t.teamId)}"${t.teamId === area.pickTeam ? ' selected' : ''}>${esc(t.abbreviation)}${t.controlledBy === 'USER' ? '' : ' (CPU)'}</option>`).join('');
    let team = teams.find(t => t.teamId === area.pickTeam);
    let abbr = team ? team.abbreviation : '';
    let inYear = p => area.pickYear === 'ALL' || p.draftYear === area.pickYear;
    let own = info.picks.filter(p => inYear(p) && p.originalTeamId === area.pickTeam);
    let acquired = info.picks.filter(p => inYear(p) && p.ownerTeamId === area.pickTeam && p.originalTeamId !== area.pickTeam);
    let order = (a, b) => a.draftYear - b.draftYear || a.round - b.round || String(a.originalAbbreviation).localeCompare(String(b.originalAbbreviation));
    // One small column per draft: round (and where it came from) | owner.
    let line = (p, from) => `
      <div class="comm-pick-line${p.ownerTeamId !== p.originalTeamId ? ' moved' : ''}">
        <span class="comm-pick-label">${esc(ordinal(p.round))}${from ? ` <span class="comm-pick-from">from ${esc(p.originalAbbreviation)}</span>` : ''}</span>
        <select data-pick="${attr(p.pickId)}" aria-label="${attr(`${p.draftYear} ${ordinal(p.round)} (${p.originalAbbreviation}) owned by`)}">${pickTeamOptions(p.ownerTeamId)}</select>
      </div>`;
    let byYear = (list, from) => {
      let ys = [...new Set(list.map(p => p.draftYear))].sort();
      return `<div class="comm-pick-years">${ys.map(y => `
        <div class="comm-pick-year">
          <div class="comm-pick-year-title">${y}${y === year ? ' <span class="comm-pick-count">current</span>' : ''}</div>
          <div class="comm-pick-year-head"><span>Round</span><span>Owner</span></div>
          ${list.filter(p => p.draftYear === y).sort(order).map(p => line(p, from)).join('')}
        </div>`).join('')}</div>`;
    };
    renderSendPick(teams);
    let kept = own.filter(p => p.ownerTeamId === area.pickTeam).length;
    $('#commPicks').innerHTML = !team ? '' : `
      <h4 class="comm-pick-heading">${esc(abbr)}'s own picks <span class="comm-pick-count">${kept} of ${own.length} still with ${esc(abbr)} · traded ones are highlighted</span></h4>
      ${own.length ? byYear(own, false) : '<p class="comm-pick-empty">None.</p>'}
      <h4 class="comm-pick-heading">Picks ${esc(abbr)} got from other teams <span class="comm-pick-count">${acquired.length}</span></h4>
      ${acquired.length ? byYear(acquired, true) : '<p class="comm-pick-empty">None.</p>'}`;
    text('#commPicksStatus', area.pickNotice || 'Picks move automatically with submitted trades. Change one here only for a trade made outside the calculator.');
    for (let select of document.querySelectorAll('#commPicks [data-pick]')) {
      select.onchange = () => savePickOwner(select.dataset.pick, select.value);
    }
    let button = $('#commDraftComplete');
    button.textContent = area.confirmDraft ? `Confirm: the ${year} draft is complete` : 'Draft complete';
    $('#commDraftCancel').hidden = !area.confirmDraft;
  }

  // Send a pick (hotfix 2026-11-28): draft, round and original team pick one
  // pick; New owner and Send move it (same audited save as the lists below).
  function sendPickChosen() {
    let s = area.send;
    return area.picks && area.picks.picks.find(p => p.draftYear === s.year && p.round === s.round && p.originalTeamId === s.orig) || null;
  }

  function renderSendPick(teams) {
    let info = area.picks;
    let s = area.send;
    let years = [...new Set(info.picks.map(p => p.draftYear))].sort();
    if (!years.includes(s.year)) s.year = info.currentDraftYear;
    if (!teams.some(t => t.teamId === s.orig)) s.orig = area.pickTeam;
    $('#commSendYear').innerHTML = years.map(y => `<option value="${y}"${y === s.year ? ' selected' : ''}>${y}</option>`).join('');
    $('#commSendRound').innerHTML = [1, 2, 3, 4, 5, 6, 7].map(r => `<option value="${r}"${r === s.round ? ' selected' : ''}>${ordinal(r)}</option>`).join('');
    $('#commSendOrig').innerHTML = teams.map(t => `<option value="${attr(t.teamId)}"${t.teamId === s.orig ? ' selected' : ''}>${esc(t.abbreviation)}</option>`).join('');
    let pick = sendPickChosen();
    text('#commSendNow', pick ? `now: ${pick.ownerAbbreviation}` : 'not found');
    $('#commSendTo').innerHTML = '<option value="">Choose...</option>' + teams
      .filter(t => !pick || t.teamId !== pick.ownerTeamId)
      .map(t => `<option value="${attr(t.teamId)}"${t.teamId === s.to ? ' selected' : ''}>${esc(t.abbreviation)}</option>`).join('');
    if (pick && s.to === pick.ownerTeamId) s.to = '';
    $('#commSendButton').disabled = !pick || !s.to;
  }

  async function sendPick() {
    let pick = sendPickChosen();
    if (!pick || !area.send.to) return;
    let to = area.send.to;
    area.send.to = '';
    await savePickOwner(pick.pickId, to);
  }

  async function savePickOwner(pickId, ownerTeamId) {
    let pick = area.picks && area.picks.picks.find(p => p.pickId === pickId);
    if (!pick) return;
    if (!sessionValid()) { signOut('Your commissioner session ended. Sign in again.'); return; }
    let name = commissionerName();
    if (!name) {
      area.pickNotice = '';
      renderPicks();
      text('#commPicksStatus', 'Add your name at the top first; it goes in the audit log. Nothing was saved.');
      return;
    }
    let label = `${pick.draftYear} ${ordinal(pick.round)} (${pick.originalAbbreviation})`;
    text('#commPicksStatus', `Saving ${label}...`);
    let result = await window.MaddenStorage.setPickOwner({
      token: area.session.token, leagueId: area.session.leagueId, pickId, ownerTeamId, commissionerName: name
    });
    if (!result.ok) {
      area.pickNotice = '';
      if (result.status !== 401) renderPicks();
      handleFailure(result, '#commPicksStatus');
      return;
    }
    let saved = result.data.pick;
    pick.ownerTeamId = saved.ownerTeamId;
    pick.ownerAbbreviation = saved.ownerAbbreviation;
    area.pickNotice = saved.changed ? `${label} now belongs to ${saved.ownerAbbreviation}.` : `${label}: nothing changed.`;
    renderPicks();
    if (saved.changed) {
      if (window.LeagueMode) await window.LeagueMode.reloadPicks();
      await loadAudit();
    }
  }

  async function draftComplete() {
    let info = area.picks;
    if (!info || !info.currentDraftYear) return;
    if (!area.confirmDraft) {
      area.confirmDraft = true;
      renderPicks();
      text('#commPicksStatus', `The ${info.currentDraftYear} picks will be marked used, ${info.currentDraftYear + 1} becomes the current draft, and ${info.currentDraftYear + 3} picks are added. Select Confirm to go ahead.`);
      return;
    }
    if (!sessionValid()) { signOut('Your commissioner session ended. Sign in again.'); return; }
    let name = commissionerName();
    if (!name) {
      text('#commPicksStatus', 'Add your name at the top first; it goes in the audit log. Nothing was saved.');
      return;
    }
    $('#commDraftComplete').disabled = true;
    try {
      let result = await window.MaddenStorage.draftComplete({
        token: area.session.token, leagueId: area.session.leagueId,
        expectedYear: info.currentDraftYear, commissionerName: name
      });
      if (!result.ok) {
        area.confirmDraft = false;
        renderPicks();
        handleFailure(result, '#commPicksStatus');
        return;
      }
      let done = result.data.draft;
      area.pickNotice = `The ${info.currentDraftYear} draft is complete. The current draft is now ${done.currentDraftYear}.`;
      let picks = await window.MaddenStorage.commissionerPicks(area.session.token, area.session.leagueId);
      if (picks.ok) setPicks(picks.data);
      // Members' "Whose pick" years follow the new current draft.
      if (window.LeagueMode) await window.LeagueMode.reloadPicks();
      await loadAudit();
    } finally {
      $('#commDraftComplete').disabled = false;
    }
  }

  // --------------------------------------------------------------------------
  // Exports (v3.0): review each Snallabot export and mark one current
  // --------------------------------------------------------------------------

  function snapshotLine(s) {
    let when = s.receivedAt ? new Date(s.receivedAt).toLocaleString() : '';
    let season = s.season ? `${s.season}, ${s.stageIndex === 1 ? 'week' : `stage ${s.stageIndex}, week`} ${s.week}` : 'season unknown';
    let noFreeAgents = s.complete && !s.freeAgents;
    let healthy = s.complete && !s.missingRosters && !s.historyFailed && !noFreeAgents;
    let issues = [];
    if (!s.complete) issues.push('incomplete');
    if (s.missingRosters) issues.push(`${s.missingRosters} rosters missing`);
    if (s.historyFailed) issues.push(`${s.historyFailed} files failed`);
    if (noFreeAgents) issues.push('no free agents');
    let action = s.isCurrent
      ? '<span class="comm-snapshot-current">Current</span>'
      : `<button type="button" class="btn comm-snapshot-mark" data-snapshot="${attr(s.snapshotId)}">Mark current</button>`;
    return `
      <div class="comm-snapshot-line${s.isCurrent ? ' current' : ''}">
        <div>
          <div class="comm-snapshot-title">${esc(season)}</div>
          <div class="comm-snapshot-meta">${esc(when)} · ${esc(`${s.rostersReceived ?? 0}/${s.teamsInLeague ?? 0} rosters`)} · ${esc(`${(s.players ?? 0).toLocaleString()} players`)} · ${esc(`${(s.freeAgents ?? 0).toLocaleString()} free agents`)}</div>
        </div>
        <span class="comm-snapshot-health ${healthy ? 'ok' : 'warn'}">${healthy ? 'Healthy' : esc(issues.join(', '))}</span>
        ${action}
      </div>`;
  }

  function renderSnapshots() {
    let current = area.snapshots.find(s => s.isCurrent);
    text('#commSnapshotsSummary', current
      ? `current: ${current.season}, week ${current.week}`
      : (area.snapshots.length ? 'none marked current' : 'no exports yet'));
    $('#commSnapshots').innerHTML = area.snapshots.map(snapshotLine).join('');
    text('#commSnapshotsStatus', area.snapshotNotice || (area.snapshots.length
      ? 'A complete export becomes current by itself. Use Mark current to go back to an earlier one.'
      : 'No Snallabot exports yet.'));
    renderExportAlert();
    for (let button of document.querySelectorAll('#commSnapshots [data-snapshot]')) {
      button.onclick = () => markCurrent(button.dataset.snapshot);
    }
  }

  async function markCurrent(snapshotId) {
    if (!sessionValid()) { signOut('Your commissioner session ended. Sign in again.'); return; }
    let name = commissionerName();
    if (!name) {
      text('#commSnapshotsStatus', 'Add your name at the top first; it goes in the audit log. Nothing was saved.');
      return;
    }
    text('#commSnapshotsStatus', 'Saving...');
    let result = await window.MaddenStorage.markSnapshotCurrent({
      token: area.session.token, leagueId: area.session.leagueId, snapshotId, commissionerName: name
    });
    if (!result.ok) {
      area.snapshotNotice = '';
      handleFailure(result, '#commSnapshotsStatus');
      return;
    }
    let saved = result.data.snapshot;
    for (let s of area.snapshots) s.isCurrent = s.snapshotId === saved.snapshotId;
    area.snapshotNotice = `Marked current: ${saved.season}, week ${saved.week}.`;
    renderSnapshots();
    if (window.LeagueMode) window.LeagueMode.reloadExport();
    let picks = await window.MaddenStorage.commissionerPicks(area.session.token, area.session.leagueId);
    if (picks.ok) setPicks(picks.data);
    await loadAudit();
  }

  // --------------------------------------------------------------------------
  // Teams (v2.1): human / CPU and owner label
  // --------------------------------------------------------------------------

  function attr(value) {
    return esc(value || '').replace(/"/g, '&quot;');
  }

  // One compact line: abbreviation, Human/CPU, owner label. Changes save
  // automatically (select: on change; label: on blur or Enter).
  function teamLine(team) {
    let id = attr(team.teamId);
    let name = [team.cityName, team.nickname].filter(Boolean).join(' ') || team.abbreviation;
    return `
      <div class="comm-team-line">
        <span class="comm-team-abbr" title="${attr(name)}">${esc(team.abbreviation)}</span>
        <select id="teamCtl-${id}" data-team="${id}" aria-label="${attr(name)}: Human or CPU">
          <option value="USER"${team.controlledBy === 'USER' ? ' selected' : ''}>Human</option>
          <option value="CPU"${team.controlledBy === 'CPU' ? ' selected' : ''}>CPU</option>
        </select>
        <input type="text" id="teamLabel-${id}" data-team="${id}" maxlength="60" placeholder="Owner"
          aria-label="${attr(name)}: owner label" value="${attr(team.ownerLabel)}">
      </div>`;
  }

  function teamSummary() {
    let humans = area.teams.filter(t => t.controlledBy === 'USER').length;
    text('#commTeamsSummary', area.teams.length ? `${area.teams.length} teams, ${humans} human` : 'no teams loaded');
  }

  // Teams grouped by division, in the order the list arrives (division, city).
  function renderTeams() {
    let groups = new Map();
    for (let team of area.teams) {
      let key = team.division || 'Other';
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(team);
    }
    $('#commTeams').innerHTML = [...groups].map(([division, teams]) => `
      <div class="comm-team-group">
        <h3>${esc(division)}</h3>
        ${teams.map(teamLine).join('')}
      </div>`).join('');
    teamSummary();
    text('#commTeamsStatus', area.teams.length ? area.teamNotice : 'No teams loaded yet. The site owner loads them from Snallabot.');
    for (let field of document.querySelectorAll('#commTeams [data-team]')) {
      field.onchange = () => saveTeam(field.dataset.team);
      if (field.tagName === 'INPUT') {
        field.onkeydown = event => { if (event.key === 'Enter') field.blur(); };
      }
    }
  }

  // Audit log only (after a team save, so the team list isn't redrawn).
  async function loadAudit() {
    if (!sessionValid()) return;
    let league = entered();
    let audit = await window.MaddenStorage.commissionerAuditLog(area.session.token, league.id);
    if (!sessionValid() || entered() !== league) return;
    if (audit.ok) {
      let events = Array.isArray(audit.data.events) ? audit.data.events : [];
      $('#commAudit').innerHTML = events.map(auditCard).join('');
      text('#commAuditStatus', events.length ? '' : 'No actions yet.');
    } else {
      handleFailure(audit, '#commAuditStatus');
    }
  }

  // Puts a team's fields back to its saved values.
  function restoreTeam(team) {
    let control = $(`#teamCtl-${team.teamId}`);
    let label = $(`#teamLabel-${team.teamId}`);
    if (control) control.value = team.controlledBy;
    if (label) label.value = team.ownerLabel || '';
  }

  async function saveTeam(teamId) {
    let team = area.teams.find(t => String(t.teamId) === String(teamId));
    if (!team) return;
    if (!sessionValid()) { signOut('Your commissioner session ended. Sign in again.'); return; }
    let name = commissionerName();
    if (!name) {
      area.teamNotice = '';
      restoreTeam(team);
      text('#commTeamsStatus', 'Add your name at the top first; it goes in the audit log. Nothing was saved.');
      return;
    }
    let control = $(`#teamCtl-${teamId}`).value;
    let label = $(`#teamLabel-${teamId}`).value.trim();
    text('#commTeamsStatus', `Saving ${team.abbreviation}...`);
    let result = await window.MaddenStorage.updateTeam({
      token: area.session.token,
      leagueId: area.session.leagueId,
      teamId,
      controlledBy: control,
      ownerLabel: label,
      commissionerName: name
    });
    if (!result.ok) {
      area.teamNotice = '';
      if (result.status !== 401) restoreTeam(team);
      handleFailure(result, '#commTeamsStatus');
      return;
    }
    let saved = result.data.team;
    area.teamNotice = saved.changed ? `${team.abbreviation} saved.` : `${team.abbreviation}: nothing changed.`;
    text('#commTeamsStatus', area.teamNotice);
    if (!saved.changed) return;
    // Update in place (no redraw, so focus stays in the next field).
    team.controlledBy = saved.controlledBy;
    team.ownerLabel = saved.ownerLabel;
    teamSummary();
    renderRules();
    // Team pickers and the human-to-human flags follow the change.
    if (window.LeagueMode) await window.LeagueMode.reloadTeams();
    renderLists();
    await loadAudit();
  }

  // --------------------------------------------------------------------------
  // League rules (v5.5): the two settings and each user team's captains
  // --------------------------------------------------------------------------

  const CAPTAIN_SIDES = { OFFENSE: ['QB', 'HB', 'FB', 'WR', 'TE', 'OT', 'IOL'], DEFENSE: ['EDGE', 'DT', 'LB', 'CB', 'S'] };

  // NONE (only while fixing a mistake) empties the spot.
  function captainOptions(teamId, side, fixing, picked) {
    let roster = area.captainRosters[teamId];
    if (!roster || roster.loading) return '<option value="">Loading players...</option>';
    if (roster.error) return `<option value="">${esc(roster.error)}</option>`;
    let players = roster.players.filter(p => CAPTAIN_SIDES[side].includes(p.calc_position))
      .sort((a, b) => (b.ovr || 0) - (a.ovr || 0) || String(a.full_name).localeCompare(String(b.full_name)));
    let option = (value, label) => `<option value="${attr(value)}"${value === picked ? ' selected' : ''}>${esc(label)}</option>`;
    return option('', 'Choose...') + (fixing ? option('NONE', 'No captain') : '') +
      players.map(p => option(String(p.roster_id), `${p.full_name} · ${p.calc_position} ${p.ovr ?? ''}`)).join('');
  }

  function captainAt(key) {
    let [teamId, side] = key.split('|');
    return ((area.rules && area.rules.captain_list) || []).find(x => x.team_id === teamId && x.side === side) || null;
  }

  function captainCell(team, side) {
    let key = `${team.teamId}|${side}`;
    let label = side === 'OFFENSE' ? 'Offense' : 'Defense';
    let c = captainAt(key);
    let fixing = !!(c && area.captainFix[key]);
    let draft = area.captainDraft[key] || {};
    let off = area.captainSaving ? ' disabled' : '';
    let form = `
        <select data-captain-pick="${attr(key)}" aria-label="${attr(team.abbreviation)}: ${label.toLowerCase()} captain"${off}>${captainOptions(team.teamId, side, fixing, draft.pick || '')}</select>
        ${fixing ? `<input type="text" data-captain-reason="${attr(key)}" maxlength="500" placeholder="Reason (required)" aria-label="Reason" value="${attr(draft.reason)}"${off}>
        <button type="button" class="link-button" data-captain-cancel="${attr(key)}"${off}>Cancel fix</button>` : ''}`;
    let name = c ? window.LeagueMode.captainName(c) : '';
    let years = c && c.on_team && c.years_left ? ` · ${c.years_left} year${c.years_left === 1 ? '' : 's'} left` : '';
    let now = !c ? '' : `<span class="comm-captain-name">${esc(name)}</span>
        <span class="comm-captain-info${c.on_team ? '' : ' gone'}">${c.on_team ? esc(`${c.position || ''} ${c.ovr ?? ''}${years}`) : 'No longer on the team. This spot stays empty.'}</span>`;
    return `<div class="comm-captain"><b>${label}</b>${now}${!c || fixing ? form
      : `<button type="button" class="link-button" data-captain-fix="${attr(key)}"${off}>Fix a mistake</button>`}</div>`;
  }

  function chosenCaptains() {
    return Object.keys(area.captainDraft).filter(key => area.captainDraft[key].pick);
  }

  // One Save captains button for every choice on screen.
  function paintCaptainSave() {
    let button = $('#commCaptainsSave');
    if (!button) return;
    let open = area.teams.some(t => t.controlledBy === 'USER' && ['OFFENSE', 'DEFENSE'].some(side => {
      let key = `${t.teamId}|${side}`;
      return !captainAt(key) || area.captainFix[key];
    }));
    let count = chosenCaptains().length;
    button.hidden = !area.rules || !open;
    button.disabled = !count || area.captainSaving;
    button.textContent = area.captainSaving ? 'Saving...' : count > 1 ? `Save ${count} captains` : 'Save captains';
  }

  function renderRules() {
    if (!$('#commRules')) return;
    let rules = area.rules;
    let on = [rules && rules.verdicts ? 'verdict rule' : '', rules && rules.captains ? 'captain rule' : ''].filter(Boolean);
    text('#commRulesSummary', !rules ? '' : on.length ? `${on.join(' and ')} on` : 'off');
    $('#commRules').hidden = !rules;
    text('#commRulesStatus', rules || !area.session ? area.rulesNotice : 'The league rules could not be loaded.');
    if (!rules) { $('#commCaptains').innerHTML = ''; paintCaptainSave(); return; }
    $('#commRuleVerdicts').checked = rules.verdicts === true;
    $('#commRuleCaptains').checked = rules.captains === true;
    let teams = area.teams.filter(t => t.controlledBy === 'USER');
    $('#commCaptains').innerHTML = teams.map(t => `
      <div class="comm-team-group">
        <h3>${esc([t.cityName, t.nickname].filter(Boolean).join(' ') || t.abbreviation)}${t.ownerLabel ? ` · ${esc(t.ownerLabel)}` : ''}</h3>
        ${captainCell(t, 'OFFENSE')}${captainCell(t, 'DEFENSE')}
      </div>`).join('') || '<p class="comm-empty">No user teams yet. Set them under Teams.</p>';
    let each = (name, wire) => { for (let el of document.querySelectorAll(`#commCaptains [data-captain-${name}]`)) wire(el); };
    let draft = (key, change) => { area.captainDraft[key] = Object.assign({ pick: '', reason: '' }, area.captainDraft[key], change); paintCaptainSave(); };
    each('pick', el => { el.onchange = () => draft(el.dataset.captainPick, { pick: el.value }); });
    each('reason', el => { el.oninput = () => draft(el.dataset.captainReason, { reason: el.value }); });
    each('fix', el => { el.onclick = () => { area.captainFix[el.dataset.captainFix] = true; area.rulesNotice = ''; renderRules(); }; });
    each('cancel', el => { el.onclick = () => { delete area.captainFix[el.dataset.captainCancel]; delete area.captainDraft[el.dataset.captainCancel]; area.rulesNotice = ''; renderRules(); }; });
    paintCaptainSave();
    if ($('#commRulesPanel').open) loadCaptainRosters();
  }

  // Rosters for the teams with a captain still to choose, once the panel is open.
  async function loadCaptainRosters() {
    let league = entered();
    if (!league || !area.rules) return;
    let filled = (teamId, side) => (area.rules.captain_list || []).some(c => c.team_id === teamId && c.side === side);
    let wanted = area.teams.filter(t => t.controlledBy === 'USER' && !area.captainRosters[t.teamId] &&
      (!filled(t.teamId, 'OFFENSE') || !filled(t.teamId, 'DEFENSE') || Object.keys(area.captainFix).some(key => key.startsWith(t.teamId))));
    if (!wanted.length) return;
    let store = area.captainRosters;
    for (let t of wanted) store[t.teamId] = { loading: true, players: [] };
    await Promise.all(wanted.map(async t => {
      let result = await window.MaddenStorage.leagueRosterPlayers(league.name, t.teamId);
      store[t.teamId] = { loading: false, error: result.ok ? '' : result.error, players: result.ok ? result.players : [] };
    }));
    if (area.captainRosters === store && entered() === league) renderRules();
  }

  async function rulesSaved(result, notice) {
    if (!result.ok) {
      area.rulesNotice = result.error;
      if (result.status === 401) handleFailure(result, '#commRulesStatus');
      else renderRules();
      return false;
    }
    area.rules = result.data.rules;
    area.rulesNotice = notice;
    renderRules();
    if (window.LeagueMode?.reloadRules) await window.LeagueMode.reloadRules();
    await loadAudit();
    return true;
  }

  // Everything a change needs, or null (with the reason shown).
  function rulesActor() {
    if (!sessionValid()) { signOut('Your commissioner session ended. Sign in again.'); return null; }
    let name = commissionerName();
    if (!name) {
      area.rulesNotice = 'Add your name at the top first; it goes in the audit log. Nothing was saved.';
      renderRules();
      return null;
    }
    return { token: area.session.token, leagueId: area.session.leagueId, commissionerName: name };
  }

  async function saveRules() {
    let verdicts = $('#commRuleVerdicts').checked, captains = $('#commRuleCaptains').checked;
    let who = rulesActor();
    if (!who) return;
    text('#commRulesStatus', 'Saving...');
    await rulesSaved(await window.MaddenStorage.setLeagueRules({ ...who, verdicts, captains }), 'League rules saved.');
  }

  // Saves every chosen captain, one after another. Stops at the first problem;
  // what was already saved stays saved, and the rest stays on screen.
  async function saveCaptains() {
    let keys = chosenCaptains();
    if (!keys.length || area.captainSaving) return;
    let label = key => {
      let [teamId, side] = key.split('|');
      let team = area.teams.find(t => t.teamId === teamId);
      return `${team ? team.abbreviation : 'Team'} ${side === 'OFFENSE' ? 'offense' : 'defense'}`;
    };
    let noReason = keys.filter(key => captainAt(key) && !area.captainDraft[key].reason.trim());
    if (noReason.length) {
      text('#commRulesStatus', `Fixing a captain needs a reason: ${noReason.map(label).join(', ')}. Nothing was saved.`);
      return;
    }
    let who = rulesActor();
    if (!who) return;
    let league = entered();
    let saved = 0, last = null, failed = '';
    area.captainSaving = true;
    area.rulesNotice = 'Saving...';
    renderRules();
    for (let key of keys) {
      let { pick, reason } = area.captainDraft[key];
      let [teamId, side] = key.split('|');
      let result = await window.MaddenStorage.setCaptain({ ...who, teamId, side, rosterId: pick === 'NONE' ? null : Number(pick), reason: reason.trim() });
      if (!sessionValid() || entered() !== league) { area.captainSaving = false; return; }
      if (!result.ok) { last = result; failed = key; break; }
      last = result;
      area.rules = result.data.rules;
      delete area.captainDraft[key];
      delete area.captainFix[key];
      saved++;
    }
    area.captainSaving = false;
    let count = `${saved} captain${saved === 1 ? '' : 's'} saved.`;
    if (!failed) { await rulesSaved(last, count); return; }
    if (last.status === 401) { handleFailure(last, '#commRulesStatus'); return; }
    area.rulesNotice = `${saved ? `${count} ` : ''}${label(failed)} wasn't saved: ${last.error}`;
    renderRules();
    if (saved) {
      if (window.LeagueMode?.reloadRules) await window.LeagueMode.reloadRules();
      await loadAudit();
    }
  }

  // --------------------------------------------------------------------------
  // Mark reviewed and Reverse
  // --------------------------------------------------------------------------

  function commissionerName() {
    if (area.session?.owner) return OWNER_NAME;
    let input = $('#commName');
    let name = input ? input.value.trim() : '';
    if (name.length < 1 || name.length > 60) {
      if (input) input.focus();
      return null;
    }
    storageSet(STORE_NAME, name);
    return name;
  }

  function openAction(trade, action) {
    if (!sessionValid()) { signOut('Your commissioner session ended. Sign in again.'); return; }
    if (!commissionerName()) {
      text('#commQueueStatus', 'Add your name at the top first; it goes in the audit log.');
      return;
    }
    area.pending = { trade, action };
    let number = `trade #${trade.trade_number}`;
    let reverse = action === 'REVERSE';
    let vote = trade.rule_status === 'VOTE';
    text('#commActionTitle', reverse ? `Reverse ${number}?` : vote ? `Did the league approve ${number}?` : `Mark ${number} reviewed?`);
    text('#commActionDescription', reverse
      ? 'The trade leaves Trade History. Nothing is erased: it stays in the audit log with your reason.'
      : vote ? 'Trade History shows it as Approved by vote. If the vote failed, cancel and reverse it instead.'
      : 'The trade shows as Reviewed in Trade History.');
    text('#commReasonHint', reverse ? 'Required' : 'Optional comment');
    $('#commReason').value = '';
    $('#commReason').required = reverse;
    $('#commActionConfirm').textContent = reverse ? 'Reverse trade' : vote ? 'Vote passed' : 'Mark reviewed';
    $('#commActionConfirm').className = reverse ? 'btn admin-confirm-delete' : 'btn accept-confirm-button';
    text('#commActionStatus', '');
    let form = $('#commAction');
    form.hidden = false;
    $('#commReason').focus();
    if (form.scrollIntoView) form.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  function closeAction() {
    area.pending = null;
    $('#commAction').hidden = true;
  }

  async function confirmAction(event) {
    event.preventDefault();
    let pending = area.pending;
    if (!pending) return;
    let reason = $('#commReason').value.trim();
    if (pending.action === 'REVERSE' && !reason) {
      text('#commActionStatus', 'Reversing a trade needs a reason.');
      return;
    }
    let name = commissionerName();
    if (!name) { text('#commActionStatus', 'Add your name at the top first.'); return; }
    if (!sessionValid()) { signOut('Your commissioner session ended. Sign in again.'); return; }

    $('#commActionConfirm').disabled = true;
    text('#commActionStatus', 'Saving...');
    try {
      let result = await window.MaddenStorage.reviewTrade({
        token: area.session.token,
        leagueId: area.session.leagueId,
        tradeId: pending.trade.id,
        action: pending.action,
        commissionerName: name,
        reason
      });
      if (!result.ok) { handleFailure(result, '#commActionStatus'); return; }
      closeAction();
      if (typeof resetTradeHistory === 'function') resetTradeHistory();
      area.notice = pending.action === 'REVERSE'
        ? `Trade #${pending.trade.trade_number} reversed.`
        : `Trade #${pending.trade.trade_number} ${pending.trade.rule_status === 'VOTE' ? 'approved by vote' : 'marked reviewed'}.`;
      await loadAll();
    } finally {
      $('#commActionConfirm').disabled = false;
    }
  }

  // --------------------------------------------------------------------------
  // Correction mode
  // --------------------------------------------------------------------------

  function toCalculatorAsset(stored) {
    let asset = emptyAsset();
    for (let field of ASSET_FIELDS) {
      let value = stored ? stored[field] : undefined;
      if (value !== undefined && value !== null) asset[field] = typeof value === 'number' ? String(value) : typeof value === 'object' ? JSON.parse(JSON.stringify(value)) : value;
    }
    if (asset.type !== 'Draft Pick') asset.type = 'Player';
    return asset;
  }

  function showTab(name) {
    let tab = document.querySelector(`.tab[data-tab="${name}"]`);
    if (tab) tab.click();
  }

  function startCorrection(trade) {
    if (!sessionValid()) { signOut('Your commissioner session ended. Sign in again.'); return; }
    if (!commissionerName()) {
      text('#commQueueStatus', 'Add your name at the top first; it goes in the audit log.');
      return;
    }
    closeAction();
    let LM = window.LeagueMode;
    area.correction = { trade, teamA: LM.state.teamA, teamB: LM.state.teamB };
    // Web v5.0: a trade is corrected under its own ruleset (v4.4 for trades
    // from before v5; earlier rulesets such as v4.2 use v4.4).
    if (window.Ruleset) window.Ruleset.state.correction = isV5(trade.ruleset_version) ? trade.ruleset_version : 'v4.4';

    // Show the trade's own teams (display only; corrections never change teams).
    let a = teamByName(trade.submitting_team);
    let b = teamByName(trade.other_team);
    LM.state.teamA = a ? a.team_id : '';
    LM.state.teamB = b ? b.team_id : '';
    if ($('#teamA')) $('#teamA').value = LM.state.teamA;
    if ($('#teamB')) $('#teamB').value = LM.state.teamB;

    state = {
      A: (trade.user_team_assets || []).map(toCalculatorAsset),
      B: (trade.cpu_team_assets || []).map(toCalculatorAsset)
    };
    // v3.0: the picks this trade moved are offered again with their choices.
    LM.setCorrectionTrade(trade.id);
    // v5.0: posture as stored with the trade (records and week at submission).
    if (LM.setCorrectionPosture) LM.setCorrectionPosture(trade);

    text('#correctionTitle', `Correcting trade #${trade.trade_number}`);
    $('#correctionReason').value = '';
    text('#correctionStatus', '');
    $('#correctionBar').hidden = false;
    showTab('calc');
    render();
    $('#correctionReason').focus();
  }

  function endCorrection(restoreTeams) {
    let correction = area.correction;
    area.correction = null;
    if (window.Ruleset) window.Ruleset.state.correction = null;
    $('#correctionBar').hidden = true;
    if (correction && restoreTeams !== false && window.LeagueMode) {
      window.LeagueMode.state.teamA = correction.teamA;
      window.LeagueMode.state.teamB = correction.teamB;
      if ($('#teamA')) $('#teamA').value = correction.teamA;
      if ($('#teamB')) $('#teamB').value = correction.teamB;
    }
    state = { A: [], B: [] };
    if (window.LeagueMode) window.LeagueMode.setCorrectionTrade(null);
    if (window.LeagueMode && window.LeagueMode.setCorrectionPosture) window.LeagueMode.setCorrectionPosture(null);
    render();
  }

  async function saveCorrection() {
    let correction = area.correction;
    if (!correction) return;
    let reason = $('#correctionReason').value.trim();
    if (!reason) {
      text('#correctionStatus', 'A correction needs a reason.');
      $('#correctionReason').focus();
      return;
    }
    let snapshot = buildTradeSnapshot();
    if (!snapshot) {
      text('#correctionStatus', 'Complete both sides of the trade first.');
      return;
    }
    if (!sessionValid()) {
      text('#correctionStatus', 'Your commissioner session ended. Sign in again on the Commissioner tab; your edits are still here.');
      return;
    }
    let name = commissionerName();
    if (!name) {
      text('#correctionStatus', 'Add your name on the Commissioner tab first.');
      return;
    }
    let picks = window.LeagueMode ? window.LeagueMode.picksReady(state) : { ok: true };
    if (!picks.ok) {
      text('#correctionStatus', picks.error);
      return;
    }

    $('#saveCorrection').disabled = true;
    text('#correctionStatus', 'Saving the correction...');
    try {
      let result = await window.MaddenStorage.reviewTrade({
        token: area.session.token,
        leagueId: area.session.leagueId,
        tradeId: correction.trade.id,
        action: 'CORRECT',
        commissionerName: name,
        reason,
        trade: snapshot
      });
      if (!result.ok) {
        if (result.status === 401) {
          area.session = null;
          text('#correctionStatus', 'Your commissioner session ended. Sign in again on the Commissioner tab; your edits are still here.');
        } else {
          text('#correctionStatus', result.error);
        }
        return;
      }
      // v4.5: the corrected trade's shadow result (never blocks the correction).
      let revision = result.data && result.data.trade ? result.data.trade.currentRevision : null;
      if (typeof revision === 'number') {
        try {
          await recomputeTrade({ tradeId: correction.trade.id, tradeNumber: correction.trade.trade_number, currentRevision: revision,
            userTeamAssets: snapshot.user_team_assets, cpuTeamAssets: snapshot.cpu_team_assets, posture: correction.trade.posture,
            rulesetVersion: snapshot.ruleset_version }, name, area.curve || { id: null, curve: null });
        } catch (error) {
          console.error('Shadow recompute after correction failed:', error);
        }
      }
      endCorrection(true);
      text('#status', `Trade #${correction.trade.trade_number} corrected (verdict now ${snapshot.verdict}).`);
      if (typeof resetTradeHistory === 'function') resetTradeHistory();
      area.notice = `Trade #${correction.trade.trade_number} corrected.`;
      showTab('commissioner');
    } finally {
      $('#saveCorrection').disabled = false;
    }
  }

  function cancelCorrection() {
    if (!area.correction) return;
    let number = area.correction.trade.trade_number;
    endCorrection(true);
    text('#status', `Correction of trade #${number} cancelled. Nothing was saved.`);
    showTab('commissioner');
  }

  // --------------------------------------------------------------------------
  // Wiring
  // --------------------------------------------------------------------------

  $('#commLoginForm').onsubmit = signIn;
  $('#commRuleVerdicts').onchange = saveRules;
  $('#commRuleCaptains').onchange = saveRules;
  $('#commCaptainsSave').onclick = saveCaptains;
  $('#commRulesPanel').ontoggle = () => { if ($('#commRulesPanel').open) loadCaptainRosters(); };
  $('#commSignOut').onclick = () => signOut('Signed out.');
  $('#commAction').onsubmit = confirmAction;
  $('#commActionCancel').onclick = closeAction;
  $('#saveCorrection').onclick = saveCorrection;
  $('#cancelCorrection').onclick = cancelCorrection;
  $('#commPickYear').onchange = () => { let v = $('#commPickYear').value; area.pickYear = v === 'ALL' ? 'ALL' : Number(v); area.pickNotice = ''; renderPicks(); };
  $('#commPickTeam').onchange = () => { area.pickTeam = $('#commPickTeam').value; area.pickNotice = ''; renderPicks(); };
  $('#commSendYear').onchange = () => { area.send.year = Number($('#commSendYear').value); renderPicks(); };
  $('#commSendRound').onchange = () => { area.send.round = Number($('#commSendRound').value); renderPicks(); };
  $('#commSendOrig').onchange = () => { area.send.orig = $('#commSendOrig').value; renderPicks(); };
  $('#commSendTo').onchange = () => { area.send.to = $('#commSendTo').value; renderPicks(); };
  $('#commSendButton').onclick = () => sendPick();
  $('#commDraftComplete').onclick = draftComplete;
  $('#commShadowAll').onchange = () => { area.shadowAll = $('#commShadowAll').checked; renderShadow(); };
  $('#commShadowHumans').onchange = () => { area.shadowHumans = $('#commShadowHumans').checked; renderShadow(); };
  $('#commShadowRecomputeAll').onclick = recomputeMissing;
  $('#commDraftCancel').onclick = () => { area.confirmDraft = false; area.pickNotice = ''; renderPicks(); };
  paint();

  window.CommissionerArea = Object.freeze({
    // Commissioner tab opened.
    async show() {
      paint();
      if (sessionValid()) return loadAll();
      if (area.session) signOut('Your commissioner session ended. Sign in again.');
      if (window.OwnerMode) {
        await window.OwnerMode.ready;
        await openAsOwner();
      }
    },
    // Owner signed out: an owner-opened session ends with it.
    ownerSignedOut() {
      if (area.session?.owner) signOut('');
    },
    // League entered, left, or mode changed: a session only works for its league.
    leagueChanged() {
      let league = entered();
      if (area.session && (!league || league.id !== area.session.leagueId)) signOut('');
      else if (area.correction && !league) endCorrection(false);
      paint();
    },
    isCorrecting: () => !!area.correction,
    // v5.5: the trade being corrected was logged under the league rules.
    correctionHasRules: () => !!(area.correction && area.correction.trade.rule_status),
    // v5.5: signed in here, so a blocked trade can be logged with a reason.
    canOverride: () => sessionValid(),
    override(reason) {
      if (!sessionValid()) return null;
      let name = commissionerName();
      return name ? { token: area.session.token, commissioner_name: name, reason } : null;
    },
    // For tests.
    _area: area,
    _tradeFlags: tradeFlags,
    _shadowDetails: shadowDetails,
    _renderSnapshots: renderSnapshots,
    _queueTrades: queueTrades,
    _saveTeam: saveTeam,
    _saveRules: saveRules,
    _saveCaptains: saveCaptains,
    _loadCaptainRosters: loadCaptainRosters,
    _savePickOwner: savePickOwner,
    _sendPick: sendPick,
    _draftComplete: draftComplete,
    _markCurrent: markCurrent,
    _markMove: markMove,
    _loadCandidates: loadCandidates,
    _shadowInfo: shadowInfo,
    _shadowCall: shadowCall,
    _recomputeOne: recomputeOne,
    _recomputeMissing: recomputeMissing,
    _linkPlayer: linkPlayer,
    _markFeedback: markFeedback,
    _rolloverNotice: rolloverNotice,
    _exportAlertText: exportAlertText
  });
})();
