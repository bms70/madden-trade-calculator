/*
 * Madden League Trade Calculator - Owner mode (Web v5.0, part 1)
 *
 * For the site owner only: sign in with GitHub, the league list, each
 * league's official ruleset (typed league name to confirm), and the
 * Commissioner area of any league without its password.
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
    confirm: null // { leagueId, ruleset }
  };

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

  function leagueCard(l) {
    let v44 = l.officialRuleset === 'v4.4';
    let other = v44 ? 'v5.0' : 'v4.4';
    let exportLine = l.latestExport
      ? `Last export ${formatHistoryDate(l.latestExport)}${l.latestExportComplete === false ? ' (incomplete)' : ''}`
      : (l.snallabotConnected ? 'No exports yet' : 'Snallabot not connected');
    let facts = [
      l.status ? l.status.charAt(0) + l.status.slice(1).toLowerCase() : '',
      `${l.teams ?? 0} teams (${l.humanTeams ?? 0} human)`,
      `${l.activeTrades ?? 0} trades${l.unreviewed ? `, ${l.unreviewed} unreviewed` : ''}`,
      exportLine,
      l.passwordSet ? 'Commissioner password set' : 'No commissioner password'
    ].filter(Boolean);
    let confirming = owner.confirm && owner.confirm.leagueId === l.id;
    let confirm = confirming ? `
      <form class="owner-confirm" data-confirm="${esc(l.id)}">
        <p>Switch <b>${esc(l.name)}</b> to Ruleset <b>${esc(other)}</b>? Members see ${esc(other)} verdicts from
          their next trade, and ${esc(l.officialRuleset)} runs in shadow. Type the league name to confirm.</p>
        <input type="text" maxlength="100" autocomplete="off" aria-label="League name" data-confirm-name>
        <div class="owner-confirm-actions">
          <button type="button" class="btn" data-cancel>Cancel</button>
          <button type="submit" class="btn done">Switch to ${esc(other)}</button>
        </div>
      </form>` : '';
    return `
      <article class="owner-league">
        <div class="owner-league-head">
          <div><strong>${esc(l.name)}</strong><span class="owner-ruleset${v44 ? ' v44' : ''}">Ruleset ${esc(l.officialRuleset)}</span></div>
          <div class="owner-league-actions">
            <button type="button" class="btn done" data-open="${esc(l.id)}">Open Commissioner</button>
            <button type="button" class="btn remove" data-switch="${esc(l.id)}"${confirming ? ' disabled' : ''}>Switch to ${esc(other)}</button>
          </div>
        </div>
        <div class="owner-league-facts">${facts.map(f => `<span>${esc(f)}</span>`).join('')}</div>
        ${confirm}
      </article>`;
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
  }

  function bindLeagues() {
    for (let b of document.querySelectorAll('#ownerLeagues [data-open]')) {
      b.onclick = () => openCommissioner(b.dataset.open);
    }
    for (let b of document.querySelectorAll('#ownerLeagues [data-switch]')) {
      b.onclick = () => {
        let l = owner.leagues.find(x => x.id === b.dataset.switch);
        if (!l) return;
        owner.confirm = { leagueId: l.id, ruleset: l.officialRuleset === 'v4.4' ? 'v5.0' : 'v4.4' };
        owner.notice = '';
        paint();
        document.querySelector(`#ownerLeagues [data-confirm="${CSS.escape(l.id)}"] [data-confirm-name]`)?.focus();
      };
    }
    for (let f of document.querySelectorAll('#ownerLeagues [data-confirm]')) {
      f.onsubmit = event => { event.preventDefault(); switchRuleset(f); };
      f.querySelector('[data-cancel]').onclick = () => { owner.confirm = null; paint(); };
    }
  }

  // ------------------------------------------------------------------------
  // Session
  // ------------------------------------------------------------------------

  function forget(message) {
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
    _switchRuleset: switchRuleset
  });
})();
