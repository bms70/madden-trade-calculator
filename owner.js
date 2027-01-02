/*
 * Madden League Trade Calculator - Owner mode (Web v5.0, part 1)
 *
 * For the site owner only: sign in with GitHub, the league list, each
 * league's official ruleset (typed league name to confirm), and the
 * Commissioner area of any league without its password.
 *
 * Part 2: Manage a league (rename, commissioner password, import secret,
 * archive, teams, draft picks, contract curve, repairs), New league setup,
 * the audit log across leagues, and the feedback inbox. Risky actions need
 * the league name typed to confirm (checked again by the database).
 *
 * SECURITY BOUNDARY. Everything here runs in the browser and is untrusted by
 * the backend. The GitHub sign-in is checked by the owner function, which
 * returns an owner token; the browser keeps that token (localStorage) and the
 * database checks it on every action (30 days without use ends it, and it
 * must still belong to the owner entry). Hidden tabs and buttons here are
 * usability aids only.
 *
 * Loaded after commissioner.js. Uses $, esc (calculator-ui.js) and
 * formatHistoryDate (trade-history.js).
 */
(function () {
  'use strict';

  const STORE_TOKEN = 'madden-owner-token';

  const owner = {
    token: null,
    login: null,
    openSessions: 0,
    leagues: [],
    loaded: false,
    busy: false,
    notice: '',
    confirm: null, // { leagueId, ruleset }
    manage: null,  // league id whose Manage panel is open
    manageNotice: '',
    secret: null,  // { leagueId, secret } shown once after create / rotate
    risky: null,   // { leagueId, action, label } waiting for the typed name
    curves: {},    // leagueId -> { curves, exports, check }
    result: {},    // leagueId -> last repair / setup result rows
    audit: [],
    feedback: [],
    settings: null
  };

  const SNALLABOT_PATH = '/functions/v1/snallabot-import/';

  function storageGet(key) {
    try { return window.localStorage.getItem(key); } catch { return null; }
  }

  function storageSet(key, value) {
    try {
      if (value === null) window.localStorage.removeItem(key);
      else window.localStorage.setItem(key, value);
    } catch { /* not remembered */ }
  }

  function text(id, value) {
    let el = $(id);
    if (el) el.textContent = value;
  }

  function call(body) {
    if (!window.MaddenStorage?.isConfigured) {
      return Promise.resolve({ ok: false, data: null, error: 'Owner mode is unavailable.', status: null });
    }
    return window.MaddenStorage.ownerCall(body);
  }

  function revealTab() {
    let tab = $('#ownerTab');
    if (tab) tab.hidden = false;
  }

  function openTab() {
    revealTab();
    let tab = $('#ownerTab');
    if (tab) tab.click();
  }

  // ------------------------------------------------------------------------
  // Painting
  // ------------------------------------------------------------------------

  // Web v5.1: the commissioner's Shadow calls, as on the Shadow panel.
  function tallyText(t) {
    if (!t || typeof t !== 'object') return '';
    if (!t.compared) return 'Shadow: no human-vs-CPU trades compared yet';
    let other = (t.differ ?? 0) ? `: newer rules right ${t.v5_right ?? 0} · older rules right ${t.v44_right ?? 0} · neither ${t.neither ?? 0}${t.waiting ? ` · ${t.waiting} waiting for a call` : ''}` : '';
    return `Shadow: ${t.compared} compared, ${t.differ ?? 0} different${other}`;
  }

  // Web v5.1: a warning when the league's exports look behind.
  function staleText(s) {
    if (!s || s.connected !== true) return '';
    if (s.incomplete) return '⚠ Newest export incomplete';
    if (s.stale && s.newest_complete_at == null) return '⚠ No complete export yet';
    if (s.stale) return `⚠ No complete export for ${s.hours_since} hours`;
    return '';
  }

  // Back to the ruleset before the latest, or forward to the latest again.
  function switchTarget(l) {
    return window.Ruleset ? window.Ruleset.other(l.officialRuleset) : l.officialRuleset === 'v5.3' ? 'v5.2' : 'v5.3';
  }

  function leagueCard(l) {
    let other = switchTarget(l);
    let older = l.officialRuleset !== 'v5.3';
    let exportLine = l.latestExport
      ? `Last export ${formatHistoryDate(l.latestExport)}${l.latestExportComplete === false ? ' (incomplete)' : ''}`
      : (l.snallabotConnected ? 'No exports yet' : 'Snallabot not connected');
    let facts = [
      l.status ? l.status.charAt(0) + l.status.slice(1).toLowerCase() : '',
      `${l.teams ?? 0} teams (${l.humanTeams ?? 0} human)`,
      `${l.activeTrades ?? 0} trades${l.unreviewed ? `, ${l.unreviewed} unreviewed` : ''}`,
      exportLine,
      staleText(l.exportStatus),
      l.currentDraftYear ? `Current draft ${l.currentDraftYear}` : '',
      l.passwordSet ? 'Commissioner password set' : 'No commissioner password',
      tallyText(l.shadowTally)
    ].filter(Boolean);
    let confirming = owner.confirm && owner.confirm.leagueId === l.id;
    let confirm = confirming ? `
      <form class="owner-confirm" data-confirm="${esc(l.id)}">
        <p>Switch <b>${esc(l.name)}</b> to Ruleset <b>${esc(other)}</b>? Members see ${esc(other)} verdicts from
          their next trade, and ${esc(window.Ruleset ? window.Ruleset.other(other) : l.officialRuleset)} runs in shadow. Type the league name to confirm.</p>
        <input type="text" maxlength="100" autocomplete="off" aria-label="League name" data-confirm-name>
        <div class="owner-confirm-actions">
          <button type="button" class="btn" data-cancel>Cancel</button>
          <button type="submit" class="btn done">Switch to ${esc(other)}</button>
        </div>
      </form>` : '';
    return `
      <article class="owner-league">
        <div class="owner-league-head">
          <div><strong>${esc(l.name)}</strong><span class="owner-ruleset${older ? ' v44' : ''}">Ruleset ${esc(l.officialRuleset)}</span></div>
          <div class="owner-league-actions">
            <button type="button" class="btn done" data-open="${esc(l.id)}">Open Commissioner</button>
            <button type="button" class="btn" data-manage="${esc(l.id)}" aria-expanded="${owner.manage === l.id}">${owner.manage === l.id ? 'Close' : 'Manage'}</button>
            <button type="button" class="btn remove" data-switch="${esc(l.id)}"${confirming ? ' disabled' : ''}>Switch to ${esc(other)}</button>
          </div>
        </div>
        <div class="owner-league-facts">${facts.map(f => `<span>${esc(f)}</span>`).join('')}</div>
        ${confirm}
        ${owner.manage === l.id ? manageHtml(l) : ''}
      </article>`;
  }

  // ------------------------------------------------------------------------
  // Manage one league (part 2)
  // ------------------------------------------------------------------------

  function importUrl(secret) {
    let base = (window.MADDEN_SUPABASE_CONFIG && window.MADDEN_SUPABASE_CONFIG.url) || 'https://<project>.supabase.co';
    return base + SNALLABOT_PATH + secret;
  }

  function secretHtml(leagueId) {
    if (!owner.secret || owner.secret.leagueId !== leagueId) return '';
    return `
      <div class="owner-secret">
        <p><b>Copy this now: it isn't shown again.</b> In Snallabot, set the export URL to:</p>
        <code class="owner-code">${esc(importUrl(owner.secret.secret))}</code>
        <p>Snallabot adds the platform, league and route itself. The old URL (if any) has stopped working.</p>
        <button type="button" class="btn" data-secret-done>I've copied it</button>
      </div>`;
  }

  function checklist(l) {
    let steps = [
      ['League created', true],
      ['Commissioner password set', !!l.passwordSet],
      ['Snallabot connected (import secret)', !!l.snallabotConnected],
      ['First export received', !!l.latestExport],
      ['Teams loaded', (l.teams || 0) > 0]
    ];
    if (steps.every(x => x[1])) return '';
    return `<ol class="owner-checklist">${steps.map(([t, ok]) => `<li class="${ok ? 'owner-step-ok' : ''}">${ok ? '✓ ' : ''}${esc(t)}</li>`).join('')}</ol>
      <p class="owner-hint">Then set up draft picks (the next draft's year) if the league tracks them.</p>`;
  }

  function rowsTable(rows) {
    if (!Array.isArray(rows) || !rows.length) return '<p class="owner-hint">Done. Nothing to report.</p>';
    let cols = Object.keys(rows[0]);
    let cell = v => (v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v));
    return `<div class="owner-table-wrap"><table class="owner-table"><thead><tr>${cols.map(c => `<th>${esc(c.replace(/_/g, ' '))}</th>`).join('')}</tr></thead>
      <tbody>${rows.slice(0, 100).map(r => `<tr>${cols.map(c => `<td>${esc(cell(r[c]))}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
      ${rows.length > 100 ? `<p class="owner-hint">First 100 of ${rows.length}.</p>` : ''}`;
  }

  function curveHtml(l) {
    let c = owner.curves[l.id];
    if (!c) return '<p class="owner-hint">Loading the contract curve...</p>';
    let current = c.curves.find(x => x.is_current);
    let shape = current && current.curve && current.curve.shape;
    let exportsOpts = c.exports.map(e => `<option value="${e.season}|${e.week}">${e.season} week ${e.week}</option>`).join('');
    let history = c.curves.map(x => `<li>${esc(x.method)} · ${x.season ?? '—'} wk ${x.week ?? '—'} · ${x.players ?? '—'} players · ${esc(formatHistoryDate(x.fitted_at))} · ${esc(x.fitted_by)}${x.is_current ? ' · <b>current</b>' : ''}</li>`).join('');
    return `
      <div class="owner-curve">
        <p>${current ? `Current: <b>${esc(current.method)}</b> from ${current.season ?? '—'} week ${current.week ?? '—'} (${current.players ?? '—'} players).` : 'No curve yet.'}
          ${shape ? `Shape L ${shape.L}, U ${shape.U}, k ${shape.k}, m ${shape.m}.` : ''}</p>
        <details><summary>Every fit (${c.curves.length})</summary><ul class="owner-list">${history}</ul></details>
        ${c.exports.length ? `
          <form class="owner-form" data-curve="${esc(l.id)}">
            <label>Export<select data-curve-export>${exportsOpts}</select></label>
            <label class="owner-check"><input type="checkbox" data-curve-shape> Fit the shape too</label>
            <button type="button" class="btn" data-curve-check>Compare</button>
            <button type="submit" class="btn done">Refit</button>
          </form>
          <p class="owner-hint">Refit makes a new current curve from that export. Holding the shape (the usual) moves
            each group's offset and spread only; fitting the shape too also refits the S-curve itself. Every fit is
            kept, and each trade records the curve it used.</p>` : '<p class="owner-hint">No export with players yet.</p>'}
        ${c.check ? rowsTable(c.check) : ''}
      </div>`;
  }

  function riskyHtml(l) {
    if (!owner.risky || owner.risky.leagueId !== l.id) return '';
    return `
      <form class="owner-confirm" data-risky="${esc(l.id)}">
        <p><b>${esc(owner.risky.label)}</b> for <b>${esc(l.name)}</b>? Type the league name to confirm.</p>
        <input type="text" maxlength="100" autocomplete="off" aria-label="League name" data-risky-name>
        <div class="owner-confirm-actions">
          <button type="button" class="btn" data-risky-cancel>Cancel</button>
          <button type="submit" class="btn done">${esc(owner.risky.label)}</button>
        </div>
      </form>`;
  }

  function manageHtml(l) {
    let archived = l.status === 'ARCHIVED';
    return `
      <div class="owner-manage">
        ${checklist(l)}
        ${secretHtml(l.id)}
        <div class="owner-status">${esc(owner.manageNotice)}</div>
        ${riskyHtml(l)}
        <div class="owner-manage-grid">
          <form class="owner-form" data-form="RENAME">
            <label>Rename<input type="text" maxlength="100" value="${esc(l.name)}" data-field="new_name"></label>
            <button type="submit" class="btn">Save name</button>
          </form>
          <form class="owner-form" data-form="SET_PASSWORD">
            <label>Commissioner password<input type="password" minlength="8" maxlength="200" autocomplete="new-password" data-field="password"></label>
            <button type="submit" class="btn">${l.passwordSet ? 'Change' : 'Set'} password</button>
          </form>
          <form class="owner-form" data-form="SET_STALE_HOURS">
            <label>Export warning after (hours)<input type="number" min="12" max="720" step="1" value="${esc(l.exportStatus && l.exportStatus.stale_hours ? l.exportStatus.stale_hours : 72)}" data-field="hours"></label>
            <button type="submit" class="btn">Save</button>
          </form>
          <form class="owner-form" data-form="SETUP_PICKS">
            <label>Draft picks: next draft year<input type="number" min="2000" max="2100" step="1" data-field="draft_year"></label>
            <button type="submit" class="btn">Set up picks</button>
          </form>
          <div class="owner-form">
            <span class="owner-label">Teams</span>
            <button type="button" class="btn" data-plain="LOAD_TEAMS">Load teams from the latest export</button>
          </div>
        </div>
        <p class="owner-hint">A changed commissioner password applies at the next sign-in; a session already open
          ends within 30 minutes.</p>
        <div class="owner-actions-row">
          <button type="button" class="btn" data-risky-start="ROTATE_SECRET">${l.snallabotConnected ? 'New import secret' : 'Connect Snallabot'}</button>
          <button type="button" class="btn" data-risky-start="SET_STATUS">${archived ? 'Reactivate' : 'Archive'}</button>
        </div>
        <h3>Contract curve</h3>
        ${curveHtml(l)}
        <h3>Repairs</h3>
        <div class="owner-actions-row">
          <button type="button" class="btn" data-risky-start="REPLAY_PICKS">Replay pick trades</button>
          <button type="button" class="btn" data-risky-start="BUILD_IMPORT_HISTORY">Rebuild import history</button>
          <button type="button" class="btn" data-risky-start="MOVE_PRE_LEAGUE">Move pre-league history</button>
          <button type="button" class="btn" data-plain="IMPORT_HISTORY">Show import history</button>
        </div>
        <p class="owner-hint">Repairs are safe to repeat. Each is recorded in the league's audit log.</p>
        ${owner.result[l.id] ? `<h3>${esc(owner.result[l.id].label)}</h3>${rowsTable(owner.result[l.id].rows)}` : ''}
      </div>`;
  }

  function paint() {
    let inside = !!owner.token && owner.loaded;
    $('#ownerLocked').hidden = inside;
    $('#ownerUnlocked').hidden = !inside;
    $('#ownerSignIn').disabled = owner.busy;
    text('#ownerStatus', inside ? '' : owner.notice);
    if (!inside) return;

    let others = Math.max(0, (owner.openSessions || 1) - 1);
    text('#ownerSessionStatus', `GitHub: ${owner.login || 'site owner'}. ${others
      ? `Also signed in on ${others} other browser${others === 1 ? '' : 's'}.`
      : 'Signed in on this browser only.'}`);
    text('#ownerLeaguesStatus', owner.notice);
    $('#ownerLeagues').innerHTML = owner.leagues.map(leagueCard).join('');
    bindLeagues();
    paintFilters();
    paintAudit();
    paintFeedback();
  }

  function leagueOptions(selected) {
    return `<option value="">Every league</option>` + owner.leagues
      .map(l => `<option value="${esc(l.id)}"${l.id === selected ? ' selected' : ''}>${esc(l.name)}</option>`).join('');
  }

  const AUDIT_ACTIONS = ['TRADE_REVIEWED', 'TRADE_CORRECTED', 'TRADE_REVERSED', 'TRADE_DELETED', 'LEAGUE_CREATED',
    'LEAGUE_RENAMED', 'LEAGUE_STATUS_CHANGED', 'COMMISSIONER_PASSWORD_SET', 'IMPORT_SECRET_ROTATED', 'TEAM_UPDATED',
    'CALENDAR_UPDATED', 'PICK_OWNERSHIP_CHANGED', 'SNAPSHOT_MARKED_CURRENT', 'SNAPSHOT_REJECTED', 'PRE_LEAGUE_MIGRATION',
    'PICKS_SET_UP', 'DRAFT_COMPLETED', 'ROSTER_MOVE_HANDLED', 'TRADE_PLAYER_LINKED', 'SHADOW_CALL', 'SHADOW_RECOMPUTED',
    'CONTRACT_CURVE_FITTED', 'RULESET_CHANGED', 'COMMISSIONER_OPENED_BY_OWNER',
    'LEAGUE_SETTING_CHANGED', 'CAPTAIN_SET', 'BLOCKED_TRADE_LOGGED'];

  function paintFilters() {
    let auditLeague = $('#ownerAuditLeague'), feedbackLeague = $('#ownerFeedbackLeague'), action = $('#ownerAuditAction');
    if (auditLeague) { let v = auditLeague.value; auditLeague.innerHTML = leagueOptions(v); }
    if (feedbackLeague) { let v = feedbackLeague.value; feedbackLeague.innerHTML = leagueOptions(v); }
    if (action && !action.innerHTML) {
      action.innerHTML = '<option value="">Any action</option>' + AUDIT_ACTIONS
        .map(a => `<option value="${a}">${esc(a.charAt(0) + a.slice(1).toLowerCase().replace(/_/g, ' '))}</option>`).join('');
    }
  }

  function paintAudit() {
    let box = $('#ownerAudit');
    if (!box) return;
    box.innerHTML = owner.audit.map(e => `
      <article class="admin-audit-card">
        <div class="admin-audit-head">
          <div>
            <strong>${esc(e.league_name || 'No league')}${Number.isInteger(e.trade_number) ? ` · Trade #${e.trade_number}` : ''}</strong>
            <div class="history-time">${esc(formatHistoryDate(e.occurred_at))} · ${esc(e.administrator_name || '')} (${esc((e.actor_role || '').toLowerCase().replace('_', ' '))})</div>
          </div>
          <span class="admin-audit-action">${esc(String(e.action || '').toLowerCase().replace(/_/g, ' '))}</span>
        </div>
        ${e.reason || (e.details && Object.keys(e.details).length) ? `<div class="admin-audit-detail">${e.reason ? `<span>${esc(e.reason)}</span>` : ''}${e.details && Object.keys(e.details).length ? `<span>${esc(JSON.stringify(e.details))}</span>` : ''}</div>` : ''}
      </article>`).join('');
  }

  function paintFeedback() {
    let set = owner.settings;
    text('#ownerFeedbackCount', set && set.feedback_new ? `${set.feedback_new} new` : '');
    text('#ownerFeedbackState', set ? (set.feedback_enabled
      ? 'On: members can send feedback from the calculator.'
      : 'Off: the calculator shows "Feedback · Coming soon".') : '');
    text('#ownerFeedbackToggle', set && set.feedback_enabled ? 'Turn off' : 'Turn on');
    let box = $('#ownerFeedback');
    if (!box) return;
    box.innerHTML = owner.feedback.map(f => `
      <article class="owner-feedback-card" data-feedback="${esc(f.id)}">
        <div class="admin-audit-head">
          <div>
            <strong>${esc(f.kind.charAt(0) + f.kind.slice(1).toLowerCase())}${f.league_name ? ` · ${esc(f.league_name)}` : ''}${f.audience === 'LEAGUE' ? ' · to the commissioner' : ''}</strong>
            <div class="history-time">${esc(formatHistoryDate(f.created_at))}${f.name ? ` · ${esc(f.name)}` : ''}${f.page_version ? ` · ${esc(f.page_version)}` : ''}</div>
          </div>
          <span class="admin-audit-action">${esc(f.status.toLowerCase())}</span>
        </div>
        <p class="owner-feedback-message">${esc(f.message)}</p>
        ${f.audience === 'LEAGUE' && f.league_status ? `<p class="owner-hint">Commissioner: ${esc(f.league_status.toLowerCase())}${f.league_marked_by ? ` by ${esc(f.league_marked_by)}` : ''}${f.league_note ? `: ${esc(f.league_note)}` : ''}</p>` : ''}
        ${f.trade ? `<details><summary>Trade included</summary><code class="owner-code">${esc(JSON.stringify(f.trade))}</code></details>` : ''}
        <form class="owner-form" data-feedback-form="${esc(f.id)}">
          <label>Status<select data-feedback-status>${['NEW', 'SEEN', 'DONE'].map(x => `<option value="${x}"${x === f.status ? ' selected' : ''}>${x.charAt(0) + x.slice(1).toLowerCase()}</option>`).join('')}</select></label>
          <label>Note<input type="text" maxlength="500" value="${esc(f.owner_note || '')}" data-feedback-note></label>
          <button type="submit" class="btn">Save</button>
        </form>
      </article>`).join('') || '<p class="owner-hint">No feedback here.</p>';
    for (let form of document.querySelectorAll('#ownerFeedback [data-feedback-form]')) {
      form.onsubmit = event => {
        event.preventDefault();
        setFeedback(form.dataset.feedbackForm, form.querySelector('[data-feedback-status]').value, form.querySelector('[data-feedback-note]').value);
      };
    }
  }

  function bindLeagues() {
    for (let b of document.querySelectorAll('#ownerLeagues [data-open]')) {
      b.onclick = () => openCommissioner(b.dataset.open);
    }
    for (let b of document.querySelectorAll('#ownerLeagues [data-switch]')) {
      b.onclick = () => {
        let l = owner.leagues.find(x => x.id === b.dataset.switch);
        if (!l) return;
        owner.confirm = { leagueId: l.id, ruleset: switchTarget(l) };
        owner.notice = '';
        paint();
        document.querySelector(`#ownerLeagues [data-confirm="${CSS.escape(l.id)}"] [data-confirm-name]`)?.focus();
      };
    }
    for (let f of document.querySelectorAll('#ownerLeagues [data-confirm]')) {
      f.onsubmit = event => { event.preventDefault(); switchRuleset(f); };
      f.querySelector('[data-cancel]').onclick = () => { owner.confirm = null; paint(); };
    }
    for (let b of document.querySelectorAll('#ownerLeagues [data-manage]')) {
      b.onclick = () => toggleManage(b.dataset.manage);
    }
    let id = owner.manage;
    if (!id) return;
    for (let f of document.querySelectorAll('#ownerLeagues [data-form]')) {
      f.onsubmit = event => {
        event.preventDefault();
        let args = {};
        for (let input of f.querySelectorAll('[data-field]')) {
          args[input.dataset.field] = input.type === 'number' ? Number(input.value) : input.value;
        }
        leagueAction(id, f.dataset.form, args);
      };
    }
    for (let b of document.querySelectorAll('#ownerLeagues [data-plain]')) {
      b.onclick = () => leagueAction(id, b.dataset.plain, {});
    }
    for (let b of document.querySelectorAll('#ownerLeagues [data-risky-start]')) {
      b.onclick = () => startRisky(id, b.dataset.riskyStart);
    }
    for (let f of document.querySelectorAll('#ownerLeagues [data-risky]')) {
      f.onsubmit = event => { event.preventDefault(); confirmRisky(f.querySelector('[data-risky-name]').value); };
      f.querySelector('[data-risky-cancel]').onclick = () => { owner.risky = null; paint(); };
    }
    for (let b of document.querySelectorAll('#ownerLeagues [data-secret-done]')) {
      b.onclick = () => { owner.secret = null; paint(); };
    }
    for (let f of document.querySelectorAll('#ownerLeagues [data-curve]')) {
      let pick = () => { let [season, week] = f.querySelector('[data-curve-export]').value.split('|').map(Number); return { season, week }; };
      f.onsubmit = event => { event.preventDefault(); refitCurve(id, Object.assign(pick(), { shape: !!f.querySelector('[data-curve-shape]').checked })); };
      f.querySelector('[data-curve-check]').onclick = () => checkCurve(id, pick());
    }
  }

  // ------------------------------------------------------------------------
  // Session
  // ------------------------------------------------------------------------

  function forget(message) {
    owner.manage = null;
    owner.secret = null;
    owner.risky = null;
    owner.audit = [];
    owner.feedback = [];
    owner.settings = null;
    owner.token = null;
    owner.login = null;
    owner.loaded = false;
    owner.leagues = [];
    owner.confirm = null;
    owner.notice = message || '';
    storageSet(STORE_TOKEN, null);
    if (window.CommissionerArea?.ownerSignedOut) window.CommissionerArea.ownerSignedOut();
    paint();
  }

  // Any 401 means the owner session is over.
  function failed(result) {
    if (result.status === 401) forget('Your owner session ended. Sign in again.');
    else { owner.notice = result.error; paint(); }
  }

  function signIn() {
    if (!window.MaddenStorage?.isConfigured) {
      owner.notice = 'Owner mode is unavailable right now.';
      paint();
      return;
    }
    let back = window.location.origin + window.location.pathname;
    window.location.assign(window.MaddenStorage.ownerAuthorizeUrl(back));
  }

  // Back from GitHub: #access_token=... (or #error=...). The fragment is
  // cleared at once so the token doesn't stay in the address bar or history.
  async function finishSignIn() {
    let hash = window.location.hash || '';
    if (!/(^#|&)(access_token|error)=/.test(hash)) return false;
    let params = new URLSearchParams(hash.slice(1));
    try {
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
    } catch { window.location.hash = ''; }

    openTab();
    if (params.get('error')) {
      owner.notice = `GitHub sign-in didn't complete: ${params.get('error_description') || params.get('error')}`.replace(/\+/g, ' ');
      paint();
      return true;
    }

    owner.busy = true;
    owner.notice = 'Signing in...';
    paint();
    let result = await call({ action: 'SIGN_IN', access_token: params.get('access_token') || '', user_agent: navigator.userAgent });
    owner.busy = false;
    if (!result.ok || !result.data?.session?.token) {
      owner.notice = result.error || 'Sign-in returned an unexpected result.';
      paint();
      return true;
    }
    owner.token = result.data.session.token;
    storageSet(STORE_TOKEN, owner.token);
    owner.notice = '';
    await load();
    return true;
  }

  async function load() {
    if (!owner.token) { paint(); return; }
    let check = await call({ action: 'CHECK', owner_token: owner.token });
    if (!check.ok) {
      if (check.status === 401) forget('');
      else { owner.notice = check.error; paint(); }
      return;
    }
    owner.login = check.data.login;
    owner.openSessions = check.data.openSessions;
    owner.loaded = true;
    revealTab();
    await loadLeagues();
  }

  async function loadLeagues() {
    let result = await call({ action: 'LEAGUES', owner_token: owner.token });
    if (!result.ok) { failed(result); return; }
    owner.leagues = Array.isArray(result.data.leagues) ? result.data.leagues : [];
    if (owner.settings === null) await loadSettings();
    paint();
  }

  async function signOut(everywhere) {
    if (!owner.token) return;
    let result = await call({ action: everywhere ? 'SIGN_OUT_EVERYWHERE' : 'SIGN_OUT', owner_token: owner.token });
    if (!result.ok && result.status !== 401) { owner.notice = result.error; paint(); return; }
    let ended = result.ok ? result.data.ended : 0;
    forget(everywhere ? `Signed out everywhere (${ended} session${ended === 1 ? '' : 's'}).` : 'Signed out.');
  }

  // ------------------------------------------------------------------------
  // Actions
  // ------------------------------------------------------------------------

  async function switchRuleset(form) {
    let l = owner.leagues.find(x => x.id === form.dataset.confirm);
    if (!l || !owner.confirm) return;
    let typed = form.querySelector('[data-confirm-name]').value;
    let button = form.querySelector('button[type="submit"]');
    button.disabled = true;
    let result = await call({ action: 'SET_RULESET', owner_token: owner.token, league_id: l.id, ruleset: owner.confirm.ruleset, confirm_name: typed });
    button.disabled = false;
    if (!result.ok) { failed(result); return; }
    owner.confirm = null;
    owner.notice = result.data.league.changed
      ? `${l.name} now uses Ruleset ${result.data.league.officialRuleset}.`
      : `${l.name} already uses Ruleset ${result.data.league.officialRuleset}.`;
    await loadLeagues();
    // The page asks the database for the official ruleset when a league is entered.
    let entered = window.LeagueMode?.state.entered;
    if (entered && entered.id === l.id && window.LeagueMode.openLeague) await window.LeagueMode.openLeague(entered.name);
  }

  async function openCommissioner(leagueId) {
    let l = owner.leagues.find(x => x.id === leagueId);
    if (!l || !window.LeagueMode?.openLeague) return;
    owner.notice = `Opening ${l.name}...`;
    paint();
    await window.LeagueMode.openLeague(l.name);
    owner.notice = '';
    paint();
    document.querySelector('.tab[data-tab="commissioner"]')?.click();
  }

  // Part 2 actions (owner_web_action). Returns the result, or null on failure.
  async function act(action, leagueId, args) {
    let result = await call({ action, owner_token: owner.token, league_id: leagueId || null, args: args || {} });
    if (!result.ok) {
      if (result.status === 401) forget('Your owner session ended. Sign in again.');
      return { ok: false, error: result.error };
    }
    return { ok: true, result: result.data.result };
  }

  const LABELS = {
    RENAME: 'Rename', SET_PASSWORD: 'Commissioner password', SETUP_PICKS: 'Draft picks', LOAD_TEAMS: 'Teams loaded',
    ROTATE_SECRET: 'New import secret', SET_STATUS: 'Archive', REPLAY_PICKS: 'Replay pick trades',
    BUILD_IMPORT_HISTORY: 'Rebuild import history', MOVE_PRE_LEAGUE: 'Move pre-league history', IMPORT_HISTORY: 'Import history'
  };

  async function toggleManage(leagueId) {
    owner.manage = owner.manage === leagueId ? null : leagueId;
    owner.manageNotice = '';
    owner.risky = null;
    paint();
    if (owner.manage) await loadCurves(leagueId);
  }

  async function loadCurves(leagueId) {
    let r = await act('CURVES', leagueId);
    if (!r.ok) { owner.manageNotice = r.error; paint(); return; }
    owner.curves[leagueId] = { curves: r.result.curves || [], exports: r.result.exports || [], check: null };
    paint();
  }

  async function leagueAction(leagueId, action, args) {
    if (action === 'SET_PASSWORD' && (!args.password || args.password.length < 8)) {
      owner.manageNotice = 'The password must be 8 to 200 characters.';
      paint();
      return null;
    }
    owner.manageNotice = 'Working...';
    paint();
    let r = await act(action, leagueId, args);
    if (!r.ok) { owner.manageNotice = r.error; paint(); return null; }
    let rows = Array.isArray(r.result) ? r.result : [];
    if (action === 'ROTATE_SECRET' && rows[0] && rows[0].import_secret) {
      owner.secret = { leagueId, secret: rows[0].import_secret };
      owner.manageNotice = 'New import secret made.';
    } else if (action === 'SET_PASSWORD') {
      owner.manageNotice = (rows[0] && rows[0].result) || 'Password set.';
    } else if (action === 'RENAME' || action === 'SET_STATUS') {
      owner.manageNotice = 'Saved.';
    } else if (action === 'SET_STALE_HOURS') {
      owner.manageNotice = `Export warning set to ${r.result && r.result.export_stale_hours} hours.`;
    } else {
      owner.manageNotice = '';
      owner.result[leagueId] = { label: LABELS[action] || action, rows };
    }
    await loadLeagues();
    return r.result;
  }

  function startRisky(leagueId, action) {
    let l = owner.leagues.find(x => x.id === leagueId);
    if (!l) return;
    let label = action === 'SET_STATUS' ? (l.status === 'ARCHIVED' ? 'Reactivate' : 'Archive')
      : action === 'ROTATE_SECRET' && !l.snallabotConnected ? 'Connect Snallabot' : LABELS[action];
    owner.risky = { leagueId, action, label };
    owner.manageNotice = '';
    paint();
  }

  async function confirmRisky(typed) {
    let risky = owner.risky;
    if (!risky) return null;
    let l = owner.leagues.find(x => x.id === risky.leagueId);
    let args = { confirm_name: typed };
    if (risky.action === 'SET_STATUS') args.status = l && l.status === 'ARCHIVED' ? 'ACTIVE' : 'ARCHIVED';
    owner.risky = null;
    return leagueAction(risky.leagueId, risky.action, args);
  }

  async function checkCurve(leagueId, args) {
    owner.manageNotice = 'Comparing...';
    paint();
    let r = await act('CURVE_CHECK', leagueId, args);
    owner.manageNotice = r.ok ? '' : r.error;
    if (r.ok && owner.curves[leagueId]) owner.curves[leagueId].check = r.result;
    paint();
  }

  async function refitCurve(leagueId, args) {
    owner.manageNotice = args.shape ? 'Fitting the shape too (this can take a few seconds)...' : 'Refitting...';
    paint();
    let r = await act('REFIT_CURVE', leagueId, args);
    if (!r.ok) { owner.manageNotice = r.error; paint(); return null; }
    let s = r.result.shape || {};
    owner.manageNotice = `New curve from ${r.result.season} week ${r.result.week} (${r.result.players} players)${args.shape ? `; shape L ${s.L}, U ${s.U}, k ${s.k}, m ${s.m}` : ''}.`;
    await loadCurves(leagueId);
    return r.result;
  }

  async function createLeague(name) {
    let clean = String(name || '').trim();
    if (!clean) return null;
    text('#ownerNewStatus', 'Creating...');
    let r = await act('CREATE_LEAGUE', null, { name: clean });
    if (!r.ok) { text('#ownerNewStatus', r.error); return null; }
    text('#ownerNewStatus', `${r.result.league_name} created. Next steps are under Manage.`);
    let input = $('#ownerNewName');
    if (input) input.value = '';
    owner.secret = { leagueId: r.result.league_id, secret: r.result.import_secret };
    owner.manage = r.result.league_id;
    owner.manageNotice = 'Connect Snallabot with the URL below, then set the commissioner password.';
    await loadLeagues();
    await loadCurves(r.result.league_id);
    return r.result;
  }

  async function loadAudit() {
    text('#ownerAuditStatus', 'Loading...');
    let r = await act('AUDIT', $('#ownerAuditLeague')?.value || null, {
      action: $('#ownerAuditAction')?.value || '', actor_role: $('#ownerAuditRole')?.value || '', limit: 200
    });
    if (!r.ok) { text('#ownerAuditStatus', r.error); return; }
    owner.audit = r.result || [];
    text('#ownerAuditStatus', owner.audit.length ? `${owner.audit.length} event${owner.audit.length === 1 ? '' : 's'} (newest first, up to 200).` : 'Nothing matches.');
    paintAudit();
  }

  async function loadSettings() {
    let r = await act('SETTINGS');
    if (r.ok) owner.settings = r.result;
    paintFeedback();
  }

  async function loadFeedback() {
    text('#ownerFeedbackListStatus', 'Loading...');
    let r = await act('FEEDBACK_LIST', $('#ownerFeedbackLeague')?.value || null, {
      status: $('#ownerFeedbackStatus')?.value || '', kind: $('#ownerFeedbackKind')?.value || ''
    });
    if (!r.ok) { text('#ownerFeedbackListStatus', r.error); return; }
    owner.feedback = r.result || [];
    text('#ownerFeedbackListStatus', '');
    await loadSettings();
  }

  async function setFeedback(id, status, note) {
    let r = await act('FEEDBACK_SET', null, { feedback_id: id, status, note });
    if (!r.ok) { text('#ownerFeedbackListStatus', r.error); return; }
    await loadFeedback();
  }

  async function toggleFeedback() {
    let on = !(owner.settings && owner.settings.feedback_enabled);
    let r = await act('FEEDBACK_ENABLE', null, { enabled: on });
    if (!r.ok) { text('#ownerFeedbackListStatus', r.error); return; }
    await loadSettings();
    if (window.FeedbackForm) window.FeedbackForm.refresh();
  }

  // For commissioner.js: a commissioner session for the entered league, opened
  // as the site owner. null when not signed in as owner (or it failed).
  async function commissionerSession(leagueId) {
    if (!owner.token || !owner.loaded) return null;
    let result = await call({ action: 'OPEN_COMMISSIONER', owner_token: owner.token, league_id: leagueId });
    if (!result.ok) {
      if (result.status === 401) forget('Your owner session ended. Sign in again.');
      return null;
    }
    return result.data.session || null;
  }

  // ------------------------------------------------------------------------
  // Start
  // ------------------------------------------------------------------------

  $('#ownerSignIn').onclick = signIn;
  $('#ownerSignOut').onclick = () => signOut(false);
  $('#ownerSignOutAll').onclick = () => signOut(true);
  $('#ownerLink').onclick = openTab;
  $('#ownerNewForm').onsubmit = event => { event.preventDefault(); createLeague($('#ownerNewName').value); };
  $('#ownerAuditForm').onsubmit = event => { event.preventDefault(); loadAudit(); };
  $('#ownerFeedbackForm').onsubmit = event => { event.preventDefault(); loadFeedback(); };
  $('#ownerFeedbackToggle').onclick = toggleFeedback;

  owner.token = storageGet(STORE_TOKEN);
  paint();
  let ready = (async () => {
    if (await finishSignIn()) return;
    await load();
  })();

  window.OwnerMode = Object.freeze({
    ready,
    show() { paint(); if (owner.token && owner.loaded) return loadLeagues(); },
    signedIn: () => !!owner.token && owner.loaded,
    commissionerSession,
    // For tests.
    _owner: owner,
    _finishSignIn: finishSignIn,
    _switchRuleset: switchRuleset,
    _toggleManage: toggleManage,
    _leagueAction: leagueAction,
    _startRisky: startRisky,
    _confirmRisky: confirmRisky,
    _refitCurve: refitCurve,
    _checkCurve: checkCurve,
    _createLeague: createLeague,
    _loadAudit: loadAudit,
    _loadFeedback: loadFeedback,
    _setFeedback: setFeedback,
    _toggleFeedback: toggleFeedback,
    _loadLeagues: loadLeagues
  });
})();
