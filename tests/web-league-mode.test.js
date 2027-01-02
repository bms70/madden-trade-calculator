// Web v2.0 / v2.1 / v3.0 league mode in the browser scripts: snapshot contract, display-only
// team names, practice mode, league entry and submission.
// Run from the repo root: node tests/web-league-mode.test.js
// Also covers league Trade History (trade-history.js, step 4) and the
// Commissioner area with correction mode (commissioner.js, step 5).
//
// Loads valuation.js, league-mode.js and calculator-ui.js unchanged into a vm
// with a small fake DOM, and compares every parity scenario's snapshot with
// the v1.5.0 calculator-ui.js from the ruleset-v4.4-baseline tag.

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');

let pass = 0, fail = 0;
function check(name, cond, detail = '') {
  if (cond) { pass++; console.log('PASS', name); }
  else { fail++; console.log('FAIL', name, detail); }
}

// ---------------------------------------------------------------------------
// Fake DOM: every selector gets one element; elements make children on demand.
// ---------------------------------------------------------------------------
function fakeElement(selector) {
  const children = new Map();
  const classes = new Set();
  return {
    selector,
    textContent: '',
    innerHTML: '',
    value: '',
    hidden: ['#acceptConfirm', '#history', '#commAction', '#correctionBar'].includes(selector),
    disabled: false,
    className: '',
    dataset: {},
    attributes: {},
    classList: {
      add: c => classes.add(c),
      remove: c => classes.delete(c),
      toggle: (c, on) => { const v = on === undefined ? !classes.has(c) : on; v ? classes.add(c) : classes.delete(c); return v; },
      contains: c => classes.has(c),
    },
    setAttribute(k, v) { this.attributes[k] = v; },
    focus() {},
    click() {},
    scrollIntoView() {},
    querySelector(s) { if (!children.has(s)) children.set(s, fakeElement(s)); return children.get(s); },
    closest() { return null; },
  };
}

function makeWindow({ storage, localStore = new Map() } = {}) {
  const elements = new Map();
  const buttons = new Map();
  const document = {
    elements,
    querySelector(s) { if (!elements.has(s)) elements.set(s, fakeElement(s)); return elements.get(s); },
    querySelectorAll(sel) {
      if (sel === '#commTeams [data-team]') {
        const html = (elements.get('#commTeams') || { innerHTML: '' }).innerHTML;
        return [...html.matchAll(/<(select|input)[^>]*id="(teamCtl|teamLabel)-([^"]+)"[^>]*data-team="([^"]+)"/g)].map(m => {
          const el = document.querySelector('#' + m[2] + '-' + m[3]);
          el.tagName = m[1].toUpperCase();
          el.dataset = { team: m[4] };
          const v = m[0].match(/value="([^"]*)"/);
          if (m[1] === 'input' && v && el.value === '') el.value = v[1];
          return el;
        });
      }
      if (sel !== '#commissioner [data-action]') return [];
      const html = ['#commQueue', '#commAll'].map(id => (elements.get(id) || { innerHTML: '' }).innerHTML).join('');
      return [...html.matchAll(/data-action="([A-Z]+)" data-trade-id="([^"]+)"/g)].map(m => {
        const key = m[1] + '|' + m[2];
        if (!buttons.has(key)) {
          const button = fakeElement('button');
          button.dataset = { action: m[1], tradeId: m[2] };
          buttons.set(key, button);
        }
        return buttons.get(key);
      });
    },
  };
  const localStorage = {
    getItem: k => (localStore.has(k) ? localStore.get(k) : null),
    setItem: (k, v) => localStore.set(k, String(v)),
    removeItem: k => localStore.delete(k),
  };
  const ctx = { document, console, requestAnimationFrame: () => {}, localStorage, loadTradeHistory: async () => {}, historyLoaded: false, applyTheme: () => {} };
  ctx.window = ctx;
  ctx.MaddenStorage = storage || { isConfigured: true };
  vm.createContext(ctx);
  return { ctx, document, localStore };
}

function load(win, files) {
  for (const [name, src] of files) vm.runInContext(src, win.ctx, { filename: name });
}

const valuationSrc = read('valuation.js');
const leagueSrc = read('league-mode.js');
const uiSrc = read('calculator-ui.js');
const historySrc = read('trade-history.js');
const commSrc = read('commissioner.js');
const baselineUiSrc = execFileSync('git', ['show', 'ruleset-v4.4-baseline:calculator-ui.js'], { cwd: root, encoding: 'utf8' });

const valuationV5Src = read('valuation-v5.js');
const PAGE = [['valuation.js', valuationSrc], ['valuation-v5.js', valuationV5Src], ['league-mode.js', leagueSrc], ['ruleset.js', read('ruleset.js')], ['calculator-ui.js', uiSrc], ['fair-trades.js', read('fair-trades.js')], ['trade-history.js', historySrc], ['commissioner.js', commSrc]];
const current = () => { const w = makeWindow(); load(w, PAGE); return w; };
const baseline = () => { const w = makeWindow(); load(w, [['valuation.js', valuationSrc], ['calculator-ui.js', baselineUiSrc]]); return w; };
const run = (w, code) => vm.runInContext(code, w.ctx);

// Scenario assets in the calculator's own shape.
function toAsset(a, id) {
  if (a.t === 'Draft Pick') return { id, type: 'Draft Pick', name: '', pick: a.pick, timing: a.timing || 'Current draft', ovr: '', age: '', pos: 'QB', dev: 'Normal', cap: '', years: '', league: '', current: '', projected: '' };
  return { id, type: 'Player', name: a.name || '', pick: '1.01', timing: 'Current draft', ovr: String(a.ovr ?? ''), age: String(a.age ?? ''), pos: a.pos, dev: a.dev, cap: a.cap === undefined ? '' : String(a.cap), years: a.years === undefined ? '' : String(a.years), league: a.league === undefined ? '' : String(a.league), current: a.current || '', projected: a.projected || '' };
}

// Both roles are required to submit (2026-12-26); the parity scenarios leave them blank.
const roled = sc => ({ ...sc, A: sc.A.map(a => ({ ...a, current: 'Starter', projected: 'Starter' })), B: sc.B.map(a => ({ ...a, current: 'Starter', projected: 'Starter' })) });

function setTrade(w, scenario) {
  let id = 0;
  const A = scenario.A.map(a => toAsset(a, ++id));
  const B = scenario.B.map(a => toAsset(a, ++id));
  w.ctx.__trade = { A, B };
  run(w, 'state = JSON.parse(JSON.stringify(__trade)); render();');
}

const TEAMS = [
  { team_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', abbreviation: 'DAL', city_name: 'Dallas', nickname: 'Cowboys', division: 'NFC East', controlled_by: 'USER' },
  { team_id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', abbreviation: 'OMH', city_name: 'Omaha', nickname: '<Steaks> & Co', division: 'AFC West', controlled_by: 'CPU' },
];
const LEAGUE = { id: '11111111-1111-4111-8111-111111111111', name: 'Sample League' };

function enterLeague(w, a = TEAMS[0].team_id, b = TEAMS[1].team_id) {
  w.ctx.__teams = TEAMS; w.ctx.__league = LEAGUE;
  run(w, `Object.assign(LeagueMode.state, { mode: 'LEAGUE', entered: __league, teams: __teams, teamA: '${a}', teamB: '${b}' }); render();`);
}

const scenarios = JSON.parse(read('tests/parity-scenarios-v4.4.json'));
const withRoles = roled(scenarios[0]);

// ---------------------------------------------------------------------------
// 1. Governed files
// ---------------------------------------------------------------------------
{
  const manifest = read('docs/roadmap/v5/V5_BASELINE_MANIFEST_v4.4.md');
  const hash = crypto.createHash('sha256').update(fs.readFileSync(path.join(root, 'valuation.js'))).digest('hex');
  check('valuation.js matches the baseline manifest hash', manifest.includes(hash));
}

// ---------------------------------------------------------------------------
// 2. Snapshot contract: v1.5.0 fields unchanged for every parity scenario
// ---------------------------------------------------------------------------
{
  const FIELDS = ['web_release', 'ruleset_version', 'user_team_assets', 'cpu_team_assets', 'user_raw_value', 'cpu_raw_value', 'user_adjusted_value', 'cpu_adjusted_value', 'adjusted_gap', 'verdict', 'evaluation_mode', 'protection_tier', 'required_target', 'fair_maximum', 'trade_intelligence', 'suggested_correction'];
  let same = 0, compared = 0, mismatch = [];

  for (const scenario of scenarios) {
    const now = current(), then = baseline();
    setTrade(now, scenario); setTrade(then, scenario);
    // League mode with teams chosen must not change the stored text. Web v5.0:
    // a league on Ruleset v4.4 (switched back in Owner mode) gives v4.4 exactly.
    enterLeague(now);
    run(now, "LeagueMode.state.entered = Object.assign({}, LeagueMode.state.entered, { officialRuleset: 'v4.4' }); render();");
    const a = run(now, 'buildTradeSnapshot()');
    const b = run(then, 'buildTradeSnapshot()');
    if (!a || !b) { mismatch.push(scenario.n + ' (incomplete)'); continue; }
    compared++;
    const keysOk = JSON.stringify(Object.keys(a)) === JSON.stringify(FIELDS) && JSON.stringify(Object.keys(b)) === JSON.stringify(FIELDS);
    const { web_release: wa, ...restA } = a;
    const { web_release: wb, ...restB } = b;
    // v3.0 adds pick_id (null outside pick tracking) and v3.1 pick_number to
    // every asset: the number for a current-draft pick, else null. v4.5 adds
    // injury ('' unless entered) and source (null unless picked), last.
    const all = [...restA.user_team_assets, ...restA.cpu_team_assets];
    const pickIds = all.map(x => x.pick_id);
    const lastKeys = all.every(x => Object.keys(x).slice(-4).join(',') === 'pick_id,pick_number,injury,source' && x.injury === '' && x.source === null);
    const numbersOk = all.every(x => {
      if (x.type !== 'Draft Pick') return x.pick_number === null;
      const slot = /^1\.(\d{2})$/.exec(x.pick);
      if (slot) return x.pick_number === Number(slot[1]);
      if (/^Future/.test(x.pick) || x.timing !== 'Current draft') return x.pick_number === null;
      return Number.isInteger(x.pick_number);
    });
    const strip = list => list.map(({ pick_id, pick_number, injury, source, ...x }) => x);
    restA.user_team_assets = strip(restA.user_team_assets);
    restA.cpu_team_assets = strip(restA.cpu_team_assets);
    if (keysOk && wa === 'v5.5' && wb === 'v1.5.0' && lastKeys && numbersOk && pickIds.every(x => x === null) && JSON.stringify(restA) === JSON.stringify(restB)) same++;
    else mismatch.push(scenario.n);
  }

  check(`all ${scenarios.length} parity scenarios produce a snapshot`, compared === scenarios.length, mismatch.join(', '));
  check('v5.4 snapshot on a v4.4 league = v1.5.0 snapshot apart from web_release, pick_id: null, pick_number, injury and source (league without pick tracking or picker)', same === compared && compared > 0, mismatch.join(', '));

  const w = current();
  setTrade(w, scenarios[0]);
  enterLeague(w);
  const snap = run(w, 'buildTradeSnapshot()');
  const stored = JSON.stringify(snap.trade_intelligence) + snap.suggested_correction;
  check('stored text keeps the engine side names', /User Team|CPU Team/.test(stored) && !stored.includes('Cowboys') && !stored.includes('Steaks'));
}

// ---------------------------------------------------------------------------
// 3. Display-only team names
// ---------------------------------------------------------------------------
{
  const w = current();
  const el = s => w.document.querySelector(s);
  setTrade(w, scenarios[0]);
  check('practice: engine names on screen', el('#aheading').textContent === 'USER TEAM GIVES' && el('#alabel').textContent === 'USER TEAM GIVES');
  check('practice: reads unchanged', el('#reads').innerHTML.includes('User Team') || el('#reads').innerHTML.includes('CPU Team'));

  // "Gives" layout (Web v5.0): team A's box (left) holds side B, and each score is what that team gives.
  const html = read('index.html');
  check('gives: left box holds side B under team A, right box side A under team B',
    html.indexOf('data-side="B"') < html.indexOf('data-side="A"') &&
    html.indexOf('id="aheading"') < html.indexOf('data-side="A"') && html.indexOf('id="teamA"') < html.indexOf('data-side="A"'));
  const tot = run(w, "({ a: document.querySelector('#atotal').textContent, b: document.querySelector('#btotal').textContent, A: totals('A').adj.toFixed(1), B: totals('B').adj.toFixed(1) })");
  check('gives: team A score is what side B receives, and the reverse', tot.a === tot.B && tot.b === tot.A);
  check('gives: How to Use explains the boxes', html.includes('under the team that gives them up') && html.includes('put the quarterback under User Team Gives'));
  check('starters: How to Use lists the starter spots', html.includes('id="starters"') && html.includes('WILL1, MIKE1, SAM1, CB1, CB2, FS1, SS1, K1, P1, LS1'));
  setTrade(w, { A: [{ name: 'Klubnik', ovr: 69, age: 24, pos: 'QB', dev: 'Normal', cap: 1, years: 3, league: 1, current: 'Backup', projected: 'Backup' }],
                B: [{ name: 'King', ovr: 69, age: 24, pos: 'QB', dev: 'Normal', cap: 1.3, years: 3, league: 1, current: 'Backup', projected: 'Backup' }] });
  check('starters: player card has the "Who counts as a starter?" hint', el('.side[data-side="A"]').querySelector('.assets').innerHTML.includes('Who counts as a starter?')
    || run(w, "card(state.A[0],'A',1)").includes('Who counts as a starter?'));
check('primary read: like-for-like swap has its own text', run(w, "verdict(totals('A'),totals('B')).mode") === 'LIKE_FOR_LIKE_SWAP' && el('#primary').innerHTML.includes('Like-for-like swap'));
  setTrade(w, scenarios[0]);

  enterLeague(w);
  check('league: side headings use team names', el('#aheading').textContent === 'DALLAS COWBOYS GIVES' && el('#bheading').textContent === 'OMAHA <STEAKS> & CO GIVES');
  check('league: score labels use abbreviations', el('#alabel').textContent === 'DAL GIVES' && el('#blabel').textContent === 'OMH GIVES');
  const reads = el('#reads').innerHTML + el('#primary').innerHTML;
  check('league: reads show team names, not side names', !/User Team|CPU Team/.test(reads) && (reads.includes('Dallas Cowboys') || reads.includes('Omaha')));
  check('league: team names are HTML-escaped in reads', !reads.includes('<Steaks>') && (reads.includes('&lt;Steaks&gt; &amp; Co') || !reads.includes('Omaha')));
  check('league: textContent fields are not escaped', !el('#gap').textContent.includes('&lt;'));

  const LM = run(w, 'LeagueMode');
  check('displayTeams is one pass', (() => {
    w.ctx.__t = [{ ...TEAMS[0], city_name: 'CPU', nickname: 'Team' }, TEAMS[1]];
    run(w, "LeagueMode.state.teams = __t;");
    const out = LM.displayTeams('User Team vs CPU Team');
    run(w, 'LeagueMode.state.teams = __teams;');
    return out === 'CPU Team vs Omaha <Steaks> & Co';
  })());

  enterLeague(w, TEAMS[0].team_id, TEAMS[0].team_id);
  check('same team twice: not ready, engine names shown', !LM.teamsReady() && el('#aheading').textContent === 'USER TEAM GIVES');
}

// ---------------------------------------------------------------------------
// 4. Practice mode doesn't log; league submit button state
// ---------------------------------------------------------------------------
{
  const w = current();
  const el = s => w.document.querySelector(s);
  setTrade(w, withRoles);
  check('practice: submit hidden, note shown', el('#acceptTrade').hidden === true && el('#practiceNote').hidden === false);

  run(w, "LeagueMode.state.mode = 'LEAGUE'; render();");
  check('league, no league entered: submit shown but disabled', el('#acceptTrade').hidden === false && el('#acceptTrade').disabled === true && el('#practiceNote').hidden === true);

  enterLeague(w);
  check('league, teams chosen, complete trade: submit enabled', el('#acceptTrade').disabled === false);

  run(w, 'state = {A: [], B: []}; render();');
  check('league, empty trade: submit disabled', el('#acceptTrade').disabled === true);

  run(w, 'openAcceptConfirmation()');
  check('empty trade cannot open the submit form', el('#acceptConfirm').hidden === true);
}

// ---------------------------------------------------------------------------
// 5. Submission and the duplicate guard
// ---------------------------------------------------------------------------
{
  const w = current();
  setTrade(w, withRoles);
  enterLeague(w);
  const LM = run(w, 'LeagueMode');
  const snap = run(w, 'buildTradeSnapshot()');

  const sub = LM.buildSubmission(snap, '  Sam  ', '   ');
  check('submission adds the league fields', sub.mode === 'LEAGUE' && sub.league_name === 'Sample League' && sub.submitting_team_id === TEAMS[0].team_id && sub.other_team_id === TEAMS[1].team_id);
  check('submitter trimmed, blank note null', sub.submitter_name === 'Sam' && sub.submitter_note === null);
  check('submission keeps every snapshot field', Object.keys(snap).every(k => JSON.stringify(sub[k]) === JSON.stringify(snap[k])));
  check('name over 60 refused', LM.buildSubmission(snap, 'x'.repeat(61), '') === null && !LM.checkSubmitter('', '').ok);
  check('note over 500 refused', !LM.checkSubmitter('Sam', 'x'.repeat(501)).ok);
  const withSides = LM.buildSubmission(snap, 'Sam', '', run(w, "({ A: totals('A').arr, B: totals('B').arr })"));
  check('no sides: no shadow', sub.shadow === null);
  check('submission adds the shadow result: v5.2 next to the official v5.3', (s => s && s.engine === 'v5.2' && s.ruleset === 'v5.2' && typeof s.A.adj === 'number' && Array.isArray(s.drivers) && !Object.keys(snap).includes('shadow'))(withSides.shadow));

  const key = run(w, 'tradeSnapshotKey(buildTradeSnapshot())');
  const k1 = LM.submissionKey(key);
  run(w, `LeagueMode.state.teamB = '${TEAMS[0].team_id}'; LeagueMode.state.teamA = '${TEAMS[1].team_id}';`);
  check('duplicate key changes with the teams', LM.submissionKey(key) !== k1);
}

// ---------------------------------------------------------------------------
// 5b. Web v5.0: which ruleset the page uses
// ---------------------------------------------------------------------------
{
  const w = current();
  run(w, "state = { A: [Object.assign(emptyAsset(), { id: 1, type: 'Draft Pick', pick: '1.32', timing: 'Current draft' })], B: [Object.assign(emptyAsset(), { id: 2, type: 'Draft Pick', pick: 'Early 2nd', timing: 'Current draft', pick_number: '1' })] }; render();");
  const v5 = run(w, 'buildTradeSnapshot()');
  check('Practice mode uses Ruleset v5.3 (1.32 = 56, 2.01 = 47)', v5.ruleset_version === 'v5.3' && v5.web_release === 'v5.5' && Math.abs(v5.user_adjusted_value - 56) < 1e-9 && Math.abs(v5.cpu_adjusted_value - 47) < 1e-9);
  check('header names the ruleset in use', run(w, "document.querySelector('.ver').textContent") === 'Web Release v5.5 · Ruleset v5.3');
  run(w, "Ruleset.state.practice = 'v4.4'; render();");
  const v44 = run(w, 'buildTradeSnapshot()');
  check('on v4.4 the same trade uses v4.4 values (1.32 = 50, Early 2nd = 30)', v44.ruleset_version === 'v4.4' && Math.abs(v44.user_adjusted_value - 50) < 1e-9 && Math.abs(v44.cpu_adjusted_value - 30) < 1e-9 && run(w, "document.querySelector('.ver').textContent") === 'Web Release v5.5 · Ruleset v4.4');
  // Ruleset v5.3: moving up to a top pick.
  run(w, "Ruleset.state.practice = 'v5.3'; state = { A: [Object.assign(emptyAsset(), { id: 1, type: 'Draft Pick', pick: '1.01', timing: 'Current draft' })], B: [Object.assign(emptyAsset(), { id: 2, type: 'Draft Pick', pick: '1.17', timing: 'Current draft' }), Object.assign(emptyAsset(), { id: 3, type: 'Player', name: 'Backup', pos: 'IOL', ovr: '74', age: '28', dev: 'Normal', years: '3', current: 'Backup', projected: 'Backup' })] }; render();");
  const top = run(w, 'buildTradeSnapshot()');
  check('v5.3: the top-pick path is stored, with its Primary Read', top.evaluation_mode === 'TOP_PICK' && top.verdict === 'LEAGUE-BREAKING' && top.protection_tier === null && Math.abs(top.required_target - 160) < 1e-9 && top.trade_intelligence[0].value === 'Moving up to a top pick: CPU Team is owed the top-pick price.');
  check('v5.3: the page shows the same read and says what to add', run(w, "document.querySelector('#primary').innerHTML").includes('owed the top-pick price') && run(w, "document.querySelector('#reads').innerHTML").includes('second 1st-round pick'));
  run(w, "Ruleset.state.correction = 'v5.2'; render();");
  check('v5.3: a v5.2 trade is still corrected under v5.2', run(w, 'buildTradeSnapshot()').evaluation_mode === 'DIRECTIONAL');
  run(w, "Ruleset.state.correction = null;");
  // Ruleset v5.1: cornerstone ages by position; a v5.0 trade is still corrected under v5.0.
  const star = age => `state = { A: [Object.assign(emptyAsset(), { id: 1, type: 'Player', name: 'Star', pos: 'CB', ovr: '95', age: '${age}', dev: 'X-Factor', cap: '20', years: '3', league: '6' })], B: [Object.assign(emptyAsset(), { id: 2, type: 'Draft Pick', pick: '1.05', timing: 'Current draft' })] };`;
  const valueAt = (age, ruleset) => run(w, `(() => { ${star(age)} Ruleset.state.correction = '${ruleset}'; return totals('A').adj; })()`);
  check('v5.1: a CB keeps the cornerstone bonus at 27; under v5.0 it ended at 26', Math.abs(valueAt(27, 'v5.1') / valueAt(27, 'v5.0') - 1.25) < 1e-9 && Math.abs(valueAt(26, 'v5.1') - valueAt(26, 'v5.0')) < 1e-9);
  check('v5.0 while correcting: header, positions and shadow follow the trade', (() => { run(w, "Ruleset.state.correction = 'v5.0'; render();"); return run(w, "document.querySelector('.ver').textContent").endsWith('Ruleset v5.0') && run(w, "Ruleset.other()") === 'v5.3' && run(w, "Ruleset.positions().includes('LS')"); })());
  check('compared with: the latest with the one before it, any older one with the latest', run(w, "['v5.3', 'v5.2', 'v5.0', 'v4.4'].map(r => Ruleset.other(r)).join(',')") === 'v5.2,v5.3,v5.3,v5.3' && run(w, 'Ruleset.PREVIOUS') === 'v5.2');
  run(w, "Ruleset.state.practice = 'v5.3'; Ruleset.state.correction = 'v4.4'; render();");
  check('a correction uses the trade\'s ruleset, whatever the page\'s', run(w, 'buildTradeSnapshot()').ruleset_version === 'v4.4');
  run(w, "Ruleset.state.correction = null;");
  check('valuation.js functions are kept for v4.4 (not changed)', typeof run(w, 'Ruleset.v44.totals') === 'function' && run(w, 'Ruleset.v44.totals') !== run(w, 'totals'));
}

// ---------------------------------------------------------------------------
// 6. League entry and submit flow, with a fake storage
// ---------------------------------------------------------------------------
(async () => {
  const calls = [];
  const storage = {
    isConfigured: true,
    leagueLookup: async name => { calls.push(['lookup', name]); return name.toLowerCase().replace(/\s+/g, ' ') === 'sample league' ? { ok: true, league: { ...LEAGUE, maddenVersion: '27' } } : { ok: true, league: null }; },
    leagueTeams: async name => { calls.push(['teams', name]); return { ok: true, teams: TEAMS }; },
    submitLeagueTrade: async s => { calls.push(['submit', s]); return { ok: true, trade: { tradeNumber: 42, leagueName: 'Sample League' } }; },
  };
  const w = makeWindow({ storage });
  load(w, PAGE);
  const el = s => w.document.querySelector(s);
  const LM = run(w, 'LeagueMode');

  check('starts in practice mode', LM.state.mode === 'PRACTICE' && el('#leagueStatus').textContent.startsWith('Practice mode'));

  run(w, "LeagueMode.state.mode = 'LEAGUE';");
  el('#leagueInput').value = 'Nope';
  await el('#leagueEntry').onsubmit({ preventDefault() {} });
  check('unknown league message', el('#leagueStatus').textContent === 'No league with that name.' && !LM.state.entered);

  el('#leagueInput').value = '  sample   LEAGUE ';
  await el('#leagueEntry').onsubmit({ preventDefault() {} });
  check('league entered with its stored name', LM.state.entered && LM.state.entered.name === 'Sample League' && calls.some(c => c[0] === 'teams' && c[1] === 'Sample League'));
  check('league name remembered in this browser', w.localStore.get('maddenTrade.leagueName') === 'Sample League');
  check('team pickers filled and escaped', el('#teamA').innerHTML.includes('Dallas Cowboys (DAL) · Human') && el('#teamB').innerHTML.includes('&lt;Steaks&gt; &amp; Co (OMH) · CPU'));
  check('asks for both teams', el('#leagueStatus').textContent === 'Choose your team and the other team.');

  el('#teamA').value = TEAMS[0].team_id; el('#teamA').onchange();
  el('#teamB').value = TEAMS[1].team_id; el('#teamB').onchange();
  check('ready once both teams are chosen', LM.teamsReady() && el('#leagueStatus').textContent === '');

  setTrade(w, withRoles);
  run(w, 'openAcceptConfirmation()');
  check('submit form opens', el('#acceptConfirm').hidden === false);
  const verdict = run(w, 'buildTradeSnapshot().verdict');
  check('non-FAIR warning matches the verdict', verdict === 'FAIR' ? el('#acceptWarning').hidden : el('#acceptWarning').textContent.includes(verdict));

  el('#submitterName').value = '';
  await el('#acceptConfirm').onsubmit({ preventDefault() {} });
  check('empty name refused in the form', el('#acceptConfirmError').textContent.includes('1 to 60') && !calls.some(c => c[0] === 'submit'));

  el('#submitterName').value = 'Sam';
  el('#submitterNote').value = 'Deadline deal';
  await el('#acceptConfirm').onsubmit({ preventDefault() {} });
  const submitted = calls.find(c => c[0] === 'submit');
  check('submitted the v5.4 league submission on Ruleset v5.3', submitted && submitted[1].web_release === 'v5.5' && submitted[1].ruleset_version === 'v5.3' && submitted[1].submitter_note === 'Deadline deal' && submitted[1].other_team_id === TEAMS[1].team_id);
  check('confirmation message', el('#status').textContent === 'Logged as trade #42, Unreviewed.');
  check('name remembered, note cleared', w.localStore.get('maddenTrade.submitterName') === 'Sam' && el('#submitterNote').value === '');

  run(w, 'render()');
  check('same trade cannot be submitted twice in a row', el('#acceptTrade').disabled === true);
  check('result line above Submit: the trade went through', el('#tradeResult').hidden === false && el('#tradeResult').className === 'trade-result ok' && el('#tradeResult').textContent.startsWith('✓ Trade #42 went through'));
  check('messages sit above the Submit button', (() => { const page = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8'); const html = page.slice(page.indexOf('class="trade-actions"')); const at = id => html.indexOf(`id="${id}"`); return at('practiceNote') < at('acceptTrade') && at('pickNotice') < at('acceptTrade') && at('tradeResult') < at('acceptTrade'); })());
  // A refusal with a reason: nothing saved.
  const submitOk = storage.submitLeagueTrade;
  const another = sub => { setTrade(w, roled(sub)); run(w, 'openAcceptConfirmation()'); el('#submitterName').value = 'Sam'; return el('#acceptConfirm').onsubmit({ preventDefault() {} }); };
  storage.submitLeagueTrade = async s => { calls.push(['submit', s]); return { ok: false, trade: null, error: 'Unsupported Web Release version.', uncertain: false }; };
  await another(scenarios[1]);
  check('refused: says it did not go through, nothing saved', el('#tradeResult').className === 'trade-result error' && el('#tradeResult').textContent === '✗ The trade did not go through: Unsupported Web Release version. Nothing was saved.');
  // No clear answer, and it is in Trade History: it went through.
  let lastSub = null;
  storage.submitLeagueTrade = async s => { lastSub = s; calls.push(['submit', s]); return { ok: false, trade: null, error: 'Trade could not be logged.', uncertain: true }; };
  storage.leagueHistory = async () => ({ ok: true, data: [{ trade_number: 43, submitter_name: lastSub.submitter_name, accepted_at: new Date().toISOString(), verdict: lastSub.verdict, user_adjusted_value: lastSub.user_adjusted_value, cpu_adjusted_value: lastSub.cpu_adjusted_value }] });
  await another(scenarios[2]);
  check('unclear error but found in Trade History: confirmed as trade #43', el('#tradeResult').className === 'trade-result ok' && el('#tradeResult').textContent.startsWith('✓ Trade #43 went through') && el('#status').textContent === 'Logged as trade #43, Unreviewed.');
  // No clear answer, not in Trade History: safe to submit again.
  storage.leagueHistory = async () => ({ ok: true, data: [] });
  await another(scenarios[3] || scenarios[0]);
  check('unclear error, not in Trade History: did not go through, safe to resubmit', el('#tradeResult').className === 'trade-result error' && el('#tradeResult').textContent.includes("isn't in Trade History, so it's safe to submit again"));
  // No clear answer and Trade History can't be read.
  storage.leagueHistory = async () => ({ ok: false, data: [], error: 'Trade History could not be loaded.' });
  await another(scenarios[4] || scenarios[1]);
  check("unclear error, Trade History unreadable: says so", el('#tradeResult').textContent.startsWith('? The trade may not have gone through'));
  // Editing the trade clears the line.
  setTrade(w, withRoles);
  check('editing the trade clears the result line', el('#tradeResult').hidden === true);
  storage.submitLeagueTrade = submitOk; delete storage.leagueHistory;

  el('#leagueLeave').onclick();
  check('leave league clears league and memory', !LM.state.entered && !w.localStore.has('maddenTrade.leagueName') && el('#acceptTrade').disabled === true);

  // A returning member in league mode comes back to their league.
  const store = new Map([['maddenTrade.mode', 'LEAGUE'], ['maddenTrade.leagueName', 'Sample League']]);
  const w2 = makeWindow({ storage, localStore: store });
  load(w2, PAGE);
  await new Promise(r => setTimeout(r, 0));
  const LM2 = vm.runInContext('LeagueMode', w2.ctx);
  check('remembered league re-entered on load', LM2.state.mode === 'LEAGUE' && LM2.state.entered && LM2.state.entered.name === 'Sample League');

  // A remembered league that no longer exists is forgotten.
  const gone = new Map([['maddenTrade.mode', 'LEAGUE'], ['maddenTrade.leagueName', 'Old League']]);
  const w3 = makeWindow({ storage, localStore: gone });
  load(w3, PAGE);
  await new Promise(r => setTimeout(r, 0));
  check('unknown remembered league forgotten', !gone.has('maddenTrade.leagueName'));

  // -------------------------------------------------------------------------
  // 7. League Trade History (step 4)
  // -------------------------------------------------------------------------
  // A trade logged under Ruleset v4.4 (before Web v5.0).
  const snapA = run(current(), '(() => { Ruleset.state.practice = "v4.4"; state = JSON.parse(JSON.stringify(__t)); return buildTradeSnapshot(); })'.replace('__t', JSON.stringify((() => { let id = 0; return { A: scenarios[0].A.map(a => toAsset(a, ++id)), B: scenarios[0].B.map(a => toAsset(a, ++id)) }; })())))();
  const row = (o) => Object.assign({ trade_id: o.id, id: o.id, accepted_at: '2026-11-22T12:00:00Z', ruleset_version: 'v4.4', current_revision: 0, submitter_name: null, submitter_note: null, reviewed_at: null, submitting_team: 'Dallas Cowboys', other_team: '<Omaha> & Co' }, snapA, o);
  const historyRows = [
    row({ id: 't-unrev', trade_number: 60, web_release: 'v2.0', review_status: 'UNREVIEWED', is_pre_league: false, submitter_name: 'Sam <b>', submitter_note: 'Deadline deal' }),
    row({ id: 't-corr', trade_number: 59, web_release: 'v2.0', review_status: 'REVIEWED', is_pre_league: false, current_revision: 1, reviewed_at: '2026-11-22T13:00:00Z', verdict: 'FAIR' }),
    row({ id: 't-rev', trade_number: 58, web_release: 'v2.0', review_status: 'REVIEWED', is_pre_league: false }),
    row({ id: 't-pre', trade_number: 12, web_release: 'v1.5.0', review_status: 'UNREVIEWED', is_pre_league: true, submitting_team: null, other_team: null }),
  ];
  const revisions = [
    { revision: 0, created_at: '2026-11-22T12:00:00Z', created_by_role: 'MEMBER', created_by_name: 'Sam', reason: null, verdict: snapA.verdict, snapshot: snapA },
    { revision: 1, created_at: '2026-11-22T13:00:00Z', created_by_role: 'COMMISSIONER', created_by_name: 'Commish', reason: 'Wrong pick entered', verdict: 'FAIR', snapshot: { ...snapA, verdict: 'FAIR' } },
  ];
  const hcalls = [];
  const hstorage = Object.assign({}, storage, {
    leagueHistory: async name => { hcalls.push(['history', name]); return { ok: true, data: historyRows }; },
    leagueTradeRevisions: async (name, id) => { hcalls.push(['revisions', name, id]); return { ok: true, revisions }; },
  });
  const h = makeWindow({ storage: hstorage });
  load(h, PAGE);
  const hel = s => h.document.querySelector(s);
  hel('#history').hidden = true;

  await vm.runInContext('loadTradeHistory()', h.ctx);
  check('history: practice mode asks for a league', hel('#historyState').textContent === 'Enter a league to see its trade history.' && hcalls.length === 0);

  vm.runInContext("LeagueMode.state.mode = 'LEAGUE';", h.ctx);
  hel('#leagueInput').value = 'Sample League';
  await hel('#leagueEntry').onsubmit({ preventDefault() {} });
  await vm.runInContext('loadTradeHistory()', h.ctx);
  const list = hel('#historyList').innerHTML;
  check('history: reads the entered league by name', hcalls[0] && hcalls[0][1] === 'Sample League');
  check('history: four badges', ['unreviewed">Unreviewed', 'corrected">Corrected', 'reviewed">Reviewed', 'pre-league">Pre-league'].every(b => list.includes(b)));
  check('history: team headings, escaped', list.includes('DALLAS COWBOYS GIVES') && list.includes('&lt;OMAHA&gt; &amp; CO GIVES') && !list.includes('<OMAHA>'));
  check('history: pre-league keeps side names', list.includes('USER TEAM GIVES') && list.includes('CPU TEAM GIVES'));
  check('history: submitter escaped on the card', list.includes('Submitted by Sam &lt;b&gt;'));
  check('history: Fairness on v4.4 cards', /Fairness \d+ \/ 100/.test(list));

  vm.runInContext("showHistoryTrade('t-unrev')", h.ctx);
  let detail = hel('#historyDetail').innerHTML;
  check('detail: note and status line', detail.includes('Deadline deal') && detail.includes('Waiting for the commissioner'));
  check('detail: team names in reads, escaped; stored rows untouched', !/User Team|CPU Team/.test(detail.split('Trade Intelligence')[1]) && detail.includes('&lt;Omaha&gt; &amp; Co') && JSON.stringify(historyRows[0].trade_intelligence).includes('Team'));
  check('detail: no original-submission button for an uncorrected trade', !detail.includes('history-original-toggle'));

  vm.runInContext("showHistoryTrade('t-pre')", h.ctx);
  detail = hel('#historyDetail').innerHTML;
  check('detail: pre-league keeps engine names', detail.includes('Logged before league mode') && /User Team|CPU Team/.test(detail));

  vm.runInContext("showHistoryTrade('t-corr')", h.ctx);
  detail = hel('#historyDetail').innerHTML;
  check('detail: corrected trade', detail.includes('Corrected Evaluation') && detail.includes('history-original-toggle'));
  const toggle = hel('#historyDetail').querySelector('.history-original-toggle');
  const body = hel('#historyDetail').querySelector('.history-original-body');
  body.hidden = true;
  await toggle.onclick();
  check('original submission loaded on request', hcalls.some(c => c[0] === 'revisions' && c[2] === 't-corr') && body.innerHTML.includes('Original verdict: ' + snapA.verdict) && body.innerHTML.includes('Wrong pick entered') && body.innerHTML.includes('Commish'));
  const before = hcalls.length;
  await toggle.onclick(); await toggle.onclick();
  check('original submission fetched once', hcalls.length === before && body.hidden === false);

  hel('#history').hidden = false;
  hel('#leagueLeave').onclick();
  await new Promise(r => setTimeout(r, 0));
  check('leaving the league clears history on screen', hel('#historyState').textContent === 'Enter a league to see its trade history.' && vm.runInContext('historyRecords.length', h.ctx) === 0);

  // -------------------------------------------------------------------------
  // 8. Commissioner area and correction mode (step 5)
  // -------------------------------------------------------------------------
  const TEAMS3 = TEAMS.concat([{ team_id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd', abbreviation: 'AZ', city_name: 'Arizona', nickname: 'Cardinals', division: 'NFC West', controlled_by: 'USER' }]);
  const NOW = Date.now();
  const iso = ms => new Date(ms).toISOString();
  const tradeRow = o => Object.assign({ trade_id: o.id, accepted_at: iso(NOW - 3600e3), ruleset_version: 'v4.4', web_release: 'v2.0', review_status: 'UNREVIEWED', is_pre_league: false, current_revision: 0, submitter_name: 'Sam', submitter_note: null, reviewed_at: null, submitting_team: 'Dallas Cowboys', other_team: '<Omaha> & Co' }, snapA, o);
  const commRows = [
    tradeRow({ id: 'c-new', trade_number: 70, accepted_at: iso(NOW - 600e3), verdict: 'FAIR', submitting_team: 'Dallas Cowboys', other_team: 'Arizona Cardinals' }),
    tradeRow({ id: 'c-dup', trade_number: 69, accepted_at: iso(NOW - 1200e3) }),
    tradeRow({ id: 'c-old', trade_number: 68, accepted_at: iso(NOW - 7200e3) }),
    tradeRow({ id: 'c-done', trade_number: 67, review_status: 'REVIEWED', verdict: 'FAIR' }),
    tradeRow({ id: 'c-pre', trade_number: 5, web_release: 'v1.5.0', is_pre_league: true, submitting_team: null, other_team: null }),
  ];
  const ccalls = [];
  let reviewReply = { ok: true, data: { ok: true, trade: { tradeNumber: 68, reviewStatus: 'REVIEWED', currentRevision: 0 } }, error: null, status: 200 };
  const commTeams = TEAMS3.map(t => ({ teamId: t.team_id, abbreviation: t.abbreviation, cityName: t.city_name, nickname: t.nickname, division: t.division, controlledBy: t.controlled_by, ownerLabel: t.controlled_by === 'USER' ? 'Owner "Q" <x>' : null, updatedAt: 't' }));
  let teamsReply = { ok: true, data: { ok: true, teams: commTeams }, error: null, status: 200 };
  let updateReply = { ok: true, data: { ok: true, team: { teamId: TEAMS3[1].team_id, abbreviation: 'OMH', controlledBy: 'USER', ownerLabel: 'New', changed: true } }, error: null, status: 200 };
  let loginReply = { ok: false, data: { ok: false, error: 'Wrong password.' }, error: 'Wrong password.', status: 401 };
  const cstorage = Object.assign({}, hstorage, {
    leagueTeams: async () => { ccalls.push(['leagueTeams']); return { ok: true, teams: TEAMS3 }; },
    commissionerTeams: async (token, id) => { ccalls.push(['teams', token, id]); return teamsReply; },
    updateTeam: async args => { ccalls.push(['updateTeam', args]); return updateReply; },
    leagueHistory: async name => { ccalls.push(['history', name]); return { ok: true, data: commRows.map(r => Object.assign({ id: r.trade_id }, r)) }; },
    commissionerLogin: async (name, pw) => { ccalls.push(['login', name, pw]); return loginReply; },
    commissionerAuditLog: async (token, id) => { ccalls.push(['audit', token, id]); return { ok: true, data: { ok: true, events: [{ occurredAt: iso(NOW), action: 'TRADE_CORRECTED', tradeNumber: 66, actorRole: 'COMMISSIONER', actorName: 'Commish', reason: 'Fix <pick>', details: { verdict_before: 'UNFAIR', verdict_after: 'FAIR' } }] }, error: null, status: 200 }; },
    reviewTrade: async args => { ccalls.push(['review', args]); return reviewReply; },
    commissionerPicks: async (token, id) => { ccalls.push(['picks', token, id]); return { ok: true, data: { ok: true, currentDraftYear: null, rolloverDue: false, latestSeason: null, picks: [] }, error: null, status: 200 }; },
    commissionerSnapshots: async (token, id) => { ccalls.push(['snapshots', token, id]); return { ok: true, data: { ok: true, snapshots: [] }, error: null, status: 200 }; },
    leaguePickChoices: async () => ({ ok: true, picks: [], currentDraftYear: null }),
    commissionerActivity: async (token, id) => { ccalls.push(['activity', token, id]); return { ok: true, data: { ok: true, moves: [], issues: [] }, error: null, status: 200 }; },
    commissionerShadow: async (token, id) => { ccalls.push(['shadow', token, id]); return { ok: true, data: { ok: true, trades: [] }, error: null, status: 200 }; },
    leagueContractCurve: async () => ({ ok: false, id: null, curve: null }),
    shadowRecompute: async args => { ccalls.push(['recompute', args]); return { ok: true, data: { ok: true, shadow: { revision: args.revision, verdict: args.shadow.verdict } }, error: null, status: 200 }; },
  });
  const cw = makeWindow({ storage: cstorage });
  load(cw, PAGE);
  const cel = s => cw.document.querySelector(s);
  const CA = vm.runInContext('CommissionerArea', cw.ctx);
  const CLM = vm.runInContext('LeagueMode', cw.ctx);

  await CA.show();
  check('commissioner: no league -> asks for one', cel('#commNoLeague').hidden === false && cel('#commLocked').hidden === true && cel('#commUnlocked').hidden === true);

  vm.runInContext("LeagueMode.state.mode = 'LEAGUE';", cw.ctx);
  cel('#leagueInput').value = 'Sample League';
  await cel('#leagueEntry').onsubmit({ preventDefault() {} });
  await CA.show();
  check('commissioner: league entered -> sign-in shown', cel('#commLocked').hidden === false && cel('#commLeagueName').textContent === 'Sample League');

  cel('#commPassword').value = 'nope';
  await cel('#commLoginForm').onsubmit({ preventDefault() {} });
  check('wrong password message, password cleared', cel('#commStatus').textContent === 'Wrong password.' && cel('#commPassword').value === '' && cel('#commUnlocked').hidden === true);

  loginReply = { ok: false, data: { ok: false, error: 'Too many wrong passwords. Try again later.', retryAfterSeconds: 610 }, error: 'Too many wrong passwords. Try again later.', status: 429 };
  cel('#commPassword').value = 'nope';
  await cel('#commLoginForm').onsubmit({ preventDefault() {} });
  check('lockout shows minutes', cel('#commStatus').textContent === 'Too many wrong passwords. Try again in 11 minutes.');

  const session = { token: 'tok-123', expiresAt: iso(NOW + 1800e3), leagueId: LEAGUE.id, leagueName: 'Sample League' };
  loginReply = { ok: true, data: { ok: true, session }, error: null, status: 200 };
  cel('#commPassword').value = 'right';
  await cel('#commLoginForm').onsubmit({ preventDefault() {} });
  check('signed in: unlocked, sign-in sent the league name', cel('#commUnlocked').hidden === false && ccalls.some(c => c[0] === 'login' && c[1] === 'Sample League' && c[2] === 'right'));
  check('token kept out of browser storage', ![...cw.localStore.values()].some(v => String(v).includes('tok-123')));
  check('audit log loaded with the token and league', ccalls.some(c => c[0] === 'audit' && c[1] === 'tok-123' && c[2] === LEAGUE.id));
  const audit = cel('#commAudit').innerHTML;
  check('audit card: label, verdict change, escaped reason', audit.includes('Corrected') && audit.includes('Verdict UNFAIR → FAIR') && audit.includes('Fix &lt;pick&gt;'));

  const queue = cel('#commQueue').innerHTML;
  const order = ['Trade #68', 'Trade #69', 'Trade #70'].map(t => queue.indexOf(t));
  check('queue: unreviewed league trades only, oldest first', order.every(i => i >= 0) && order[0] < order[1] && order[1] < order[2] && !queue.includes('Trade #67') && !queue.includes('Trade #5<'));
  check('queue status counts 3', cel('#commQueueStatus').textContent === '3 to review.');
  const flagsOf = id => CA._tradeFlags(commRows.map(r => Object.assign({ id: r.trade_id }, r)).find(r => r.id === id), commRows.map(r => Object.assign({ id: r.trade_id }, r)));
  check('flags: not FAIR', flagsOf('c-old').includes('Rated ' + snapA.verdict) || snapA.verdict === 'FAIR');
  check('flags: human to human', flagsOf('c-new').includes('Human to human') && !flagsOf('c-old').includes('Human to human'));
  check('flags: possible duplicate within 24h', flagsOf('c-dup').includes('Possible duplicate') && flagsOf('c-old').includes('Possible duplicate') && !flagsOf('c-new').includes('Possible duplicate'));
  check('all trades lists every active trade', ['Trade #70', 'Trade #67', 'Trade #5'].every(t => cel('#commAll').innerHTML.includes(t)));
  check('reviewed trade has no Mark reviewed button', !/data-action="REVIEW" data-trade-id="c-done"/.test(cel('#commAll').innerHTML));

  const button = (action, id) => cw.document.querySelectorAll('#commissioner [data-action]').find(b => b.dataset.action === action && b.dataset.tradeId === id);

  cel('#commName').value = '';
  button('REVIEW', 'c-old').onclick();
  check('actions need the commissioner name', cel('#commAction').hidden !== false && cel('#commQueueStatus').textContent.startsWith('Add your name'));

  cel('#commName').value = 'Commish';
  button('REVERSE', 'c-old').onclick();
  cel('#commReason').value = '  ';
  await cel('#commAction').onsubmit({ preventDefault() {} });
  check('reverse needs a reason (no call)', cel('#commActionStatus').textContent === 'Reversing a trade needs a reason.' && !ccalls.some(c => c[0] === 'review'));

  button('REVIEW', 'c-old').onclick();
  cel('#commReason').value = 'Looks fine';
  await cel('#commAction').onsubmit({ preventDefault() {} });
  const reviewCall = ccalls.find(c => c[0] === 'review');
  check('mark reviewed sends token, league, trade, name, comment', reviewCall && reviewCall[1].token === 'tok-123' && reviewCall[1].leagueId === LEAGUE.id && reviewCall[1].tradeId === 'c-old' && reviewCall[1].action === 'REVIEW' && reviewCall[1].commissionerName === 'Commish' && reviewCall[1].reason === 'Looks fine');
  check('after review: form closed, message, name remembered', cel('#commAction').hidden === true && cel('#commQueueStatus').textContent === 'Trade #68 marked reviewed. 3 to review.' && cw.localStore.get('maddenTrade.commissionerName') === 'Commish');

  // Correction mode
  vm.runInContext(`LeagueMode.state.teamA = '${TEAMS[1].team_id}'; LeagueMode.state.teamB = '';`, cw.ctx);
  button('CORRECT', 'c-new').onclick();
  check('correction: bar shown, submit hidden', CA.isCorrecting() && cel('#correctionBar').hidden === false && cel('#acceptTrade').hidden === true && cel('#correctionTitle').textContent === 'Correcting trade #70');
  check('correction: trade teams shown', CLM.state.teamA === TEAMS[0].team_id && CLM.state.teamB === TEAMS3[2].team_id && cel('#aheading').textContent === 'DALLAS COWBOYS GIVES');
  const loaded = vm.runInContext('JSON.stringify(state)', cw.ctx);
  const loadedState = JSON.parse(loaded);
  check('correction: assets loaded into the calculator', loadedState.A.length === snapA.user_team_assets.length && loadedState.B.length === snapA.cpu_team_assets.length && loadedState.A[0].type === snapA.user_team_assets[0].type);
  const reloaded = vm.runInContext('buildTradeSnapshot()', cw.ctx);
  check('correction: reloaded trade re-evaluates to the same values', reloaded && Math.abs(reloaded.user_adjusted_value - snapA.user_adjusted_value) < 1e-9 && reloaded.verdict === snapA.verdict);

  await cel('#saveCorrection').onclick();
  check('save needs a reason', cel('#correctionStatus').textContent === 'A correction needs a reason.' && ccalls.filter(c => c[0] === 'review').length === 1);

  vm.runInContext("state.B.push(Object.assign(emptyAsset(), { type: 'Draft Pick', pick: '1.20', timing: 'Current draft' })); render();", cw.ctx);
  cel('#correctionReason').value = 'Missing pick';
  reviewReply = { ok: true, data: { ok: true, trade: { tradeNumber: 70, reviewStatus: 'REVIEWED', currentRevision: 1 } }, error: null, status: 200 };
  await cel('#saveCorrection').onclick();
  const correctCall = ccalls.filter(c => c[0] === 'review')[1];
  check('correction sends CORRECT with the edited v5.4 snapshot, under the trade\'s own ruleset (v4.4)', correctCall && correctCall[1].action === 'CORRECT' && correctCall[1].reason === 'Missing pick' && correctCall[1].trade.web_release === 'v5.5' && correctCall[1].trade.ruleset_version === 'v4.4' && correctCall[1].trade.cpu_team_assets.length === snapA.cpu_team_assets.length + 1);
  const recomp = ccalls.find(c => c[0] === 'recompute');
  check('correction: the new revision\'s shadow result is recomputed and stored', recomp && recomp[1].revision === 1 && recomp[1].tradeId === correctCall[1].tradeId && recomp[1].shadow.engine === 'v5.3' && recomp[1].shadow.ruleset === 'v5.3' && recomp[1].shadow.assets.B.length === snapA.cpu_team_assets.length + 1);
  check('correction snapshot keeps engine side names', /User Team|CPU Team/.test(JSON.stringify(correctCall[1].trade.trade_intelligence)));
  check('after save: bar hidden, teams restored, trade cleared', !CA.isCorrecting() && cel('#correctionBar').hidden === true && CLM.state.teamA === TEAMS[1].team_id && CLM.state.teamB === '' && vm.runInContext('state.A.length + state.B.length', cw.ctx) === 0);

  // Session end on a 401
  reviewReply = { ok: false, data: { ok: false, error: 'Commissioner sign-in required.', reason: 'expired' }, error: 'Commissioner sign-in required.', status: 401 };
  button('REVIEW', 'c-dup').onclick();
  await cel('#commAction').onsubmit({ preventDefault() {} });
  check('401 signs the commissioner out', cel('#commUnlocked').hidden === true && cel('#commStatus').textContent.includes('session ended'));

  // Teams (v2.1)
  loginReply = { ok: true, data: { ok: true, session }, error: null, status: 200 };
  cel('#commPassword').value = 'right';
  await cel('#commLoginForm').onsubmit({ preventDefault() {} });
  const teamsHtml = cel('#commTeams').innerHTML;
  check('teams: listed after sign-in with the token and league', ccalls.some(c => c[0] === 'teams' && c[1] === 'tok-123' && c[2] === LEAGUE.id) && (teamsHtml.match(/comm-team-line/g) || []).length === 3);
  check('teams: grouped by division', (teamsHtml.match(/comm-team-group/g) || []).length === 3 && teamsHtml.includes('<h3>NFC East</h3>'));
  check('teams: summary counts teams and humans', cel('#commTeamsSummary').textContent === '3 teams, 2 human' && cel('#commTeamsStatus').textContent === '');
  check('teams: control preselected, label escaped', /value="USER" selected>Human/.test(teamsHtml) && /value="CPU" selected>CPU/.test(teamsHtml) && teamsHtml.includes('Owner &quot;Q&quot; &lt;x&gt;') && !teamsHtml.includes('<x>'));
  const fields = cw.document.querySelectorAll('#commTeams [data-team]');
  check('teams: a control and a label field per team, all auto-saving', fields.length === 6 && fields.every(f => typeof f.onchange === 'function'));
  const omhId = TEAMS3[1].team_id;
  const omhCtl = fields.find(f => f.tagName === 'SELECT' && f.dataset.team === omhId);
  const omhLabel = fields.find(f => f.tagName === 'INPUT' && f.dataset.team === omhId);
  cel('#commName').value = '';
  omhCtl.value = 'USER';
  await omhCtl.onchange();
  check('teams: no name -> nothing saved, field restored', !ccalls.some(c => c[0] === 'updateTeam') && cel('#commTeamsStatus').textContent.startsWith('Add your name') && omhCtl.value === 'CPU');
  cel('#commName').value = 'Commish';
  omhCtl.value = 'USER';
  omhLabel.value = '  New  ';
  const pickerLoadsBefore = ccalls.filter(c => c[0] === 'leagueTeams').length;
  const listLoadsBefore = ccalls.filter(c => c[0] === 'teams').length;
  await omhCtl.onchange();
  const upd = ccalls.find(c => c[0] === 'updateTeam');
  check('teams: change saves token, league, team, control, trimmed label, name', upd && upd[1].token === 'tok-123' && upd[1].leagueId === LEAGUE.id && upd[1].teamId === omhId && upd[1].controlledBy === 'USER' && upd[1].ownerLabel === 'New' && upd[1].commissionerName === 'Commish');
  check('teams: pickers reloaded, team list not redrawn', ccalls.filter(c => c[0] === 'leagueTeams').length === pickerLoadsBefore + 1 && ccalls.filter(c => c[0] === 'teams').length === listLoadsBefore);
  check('teams: saved notice and updated summary', cel('#commTeamsStatus').textContent === 'OMH saved.' && cel('#commTeamsSummary').textContent === '3 teams, 3 human');
  updateReply = { ok: true, data: { ok: true, team: { teamId: omhId, abbreviation: 'OMH', controlledBy: 'USER', ownerLabel: 'New', changed: false } }, error: null, status: 200 };
  const loadsBefore2 = ccalls.filter(c => c[0] === 'leagueTeams').length;
  await omhLabel.onchange();
  check('teams: unchanged save says so, no reload', cel('#commTeamsStatus').textContent === 'OMH: nothing changed.' && ccalls.filter(c => c[0] === 'leagueTeams').length === loadsBefore2);
  updateReply = { ok: false, data: { ok: false, error: 'The owner label must be 60 characters or fewer.' }, error: 'The owner label must be 60 characters or fewer.', status: 400 };
  omhLabel.value = 'x'.repeat(61);
  await omhLabel.onchange();
  check('teams: failed save shows the error and restores the field', cel('#commTeamsStatus').textContent.includes('60 characters') && omhLabel.value === 'New');
  updateReply = { ok: false, data: { ok: false, error: 'Commissioner sign-in required.', reason: 'expired' }, error: 'Commissioner sign-in required.', status: 401 };
  await omhCtl.onchange();
  check('teams: 401 signs out and clears the team list', cel('#commUnlocked').hidden === true && cel('#commTeams').innerHTML === '');

  // League change signs out
  cel('#commPassword').value = 'right';
  await cel('#commLoginForm').onsubmit({ preventDefault() {} });
  cel('#leagueLeave').onclick();
  check('leaving the league signs out', cel('#commUnlocked').hidden === true && cel('#commNoLeague').hidden === false && CA._area.session === null);
  check('commissioner: picks and exports loaded with the token (not set up / none)', ccalls.some(c => c[0] === 'picks' && c[1] === 'tok-123') && ccalls.some(c => c[0] === 'snapshots' && c[1] === 'tok-123'));

  // -------------------------------------------------------------------------
  // 9. Web v3.0 draft picks: "Whose pick", submit, correction
  // -------------------------------------------------------------------------
  const DAL = TEAMS[0].team_id, OMH = TEAMS[1].team_id, KCX = 'cccccccc-cccc-4ccc-8ccc-000000000003';
  const P = n => `dddddddd-dddd-4ddd-8ddd-00000000000${n}`;
  // OMH owns its 2029 2nd and KC's 2029 2nd; DAL owns its 2028 1st. OMH owns no 2030 3rd.
  let pickRows = [
    { pick_id: P(1), draft_year: 2029, round: 2, original_team_id: OMH, original_abbreviation: 'OMH', owner_team_id: OMH, in_this_trade: false, current_draft_year: 2028 },
    { pick_id: P(2), draft_year: 2029, round: 2, original_team_id: KCX, original_abbreviation: 'KC', owner_team_id: OMH, in_this_trade: false, current_draft_year: 2028 },
    { pick_id: P(3), draft_year: 2028, round: 1, original_team_id: DAL, original_abbreviation: 'DAL', owner_team_id: DAL, in_this_trade: false, current_draft_year: 2028 },
    { pick_id: P(4), draft_year: 2029, round: 3, original_team_id: OMH, original_abbreviation: 'OMH', owner_team_id: OMH, in_this_trade: false, current_draft_year: 2028 },
  ];
  const pcalls = [];
  const pstorage = {
    isConfigured: true,
    leagueLookup: async () => ({ ok: true, league: { ...LEAGUE, maddenVersion: '27', currentDraftYear: 2028 } }),
    leagueTeams: async () => ({ ok: true, teams: TEAMS }),
    leaguePickChoices: async (name, a, b, tradeId) => { pcalls.push(['choices', name, a, b, tradeId || null]); return { ok: true, picks: pickRows, currentDraftYear: 2028 }; },
    submitLeagueTrade: async sub => { pcalls.push(['submit', sub]); return { ok: true, trade: { tradeNumber: 77, leagueName: 'Sample League' } }; },
  };
  const pw = makeWindow({ storage: pstorage });
  load(pw, PAGE);
  const pel = s => pw.document.querySelector(s);
  const PLM = vm.runInContext('LeagueMode', pw.ctx);
  const prun = code => vm.runInContext(code, pw.ctx);
  const settle = () => new Promise(r => setTimeout(r, 0));

  check('pickRound matches the database rule', ['1.05', 'Future Mid 1st', 'Early 2nd', 'Late 3rd', '4th', '7th', '8th'].map(PLM.pickRound).join(',') === '1,1,2,3,4,7,');
  check('pickYearOffset', ['Current draft', 'Next year', 'Two years away', 'x'].map(PLM.pickYearOffset).join(',') === '0,1,2,');

  prun("LeagueMode.state.mode = 'LEAGUE';");
  pel('#leagueInput').value = 'Sample League';
  await pel('#leagueEntry').onsubmit({ preventDefault() {} });
  check('league entry keeps the current draft year', PLM.state.entered.currentDraftYear === 2028 && !PLM.pickTracking());
  pel('#teamA').value = DAL; pel('#teamA').onchange();
  pel('#teamB').value = OMH; pel('#teamB').onchange();
  await settle();
  const choiceCall = pcalls.filter(c => c[0] === 'choices').at(-1);
  check('both teams chosen: their picks are loaded', PLM.pickTracking() && choiceCall && choiceCall[2] === DAL && choiceCall[3] === OMH && choiceCall[4] === null && PLM.state.picks.rows.length === 4);

  // DAL receives OMH's "Late 3rd, Next year" (one fit) and gives a player.
  const pickAsset = (id, pick, timing) => `Object.assign(emptyAsset(), { id: ${id}, type: 'Draft Pick', pick: '${pick}', timing: '${timing}' })`;
  const player = id => `Object.assign(emptyAsset(), { id: ${id}, type: 'Player', name: 'Vet', pos: 'WR', ovr: '82', age: '27', dev: 'Normal', current: 'Starter', projected: 'Starter' })`;
  prun(`state = { A: [${pickAsset(901, 'Late 3rd', 'Next year')}], B: [${player(902)}] }; render();`);
  check('one fitting pick is chosen automatically', prun('state.A[0].pick_id') === P(4));
  const aHtml = pel('.side[data-side="A"]').querySelector('.assets').innerHTML;
  check('card shows "Whose pick" with the choice and "own"', aHtml.includes('Whose pick') && aHtml.includes('2029 3rd · own') && aHtml.includes('Draft Pick · Next year · own'));
  check('submit enabled once every pick is chosen', pel('#acceptTrade').disabled === false && pel('#pickNotice').hidden === true);

  // Two fits: OMH's own 2029 2nd and KC's.
  prun(`state.A.push(${pickAsset(903, 'Mid 2nd', 'Next year')}); render();`);
  check('two fitting picks: nothing chosen, submit disabled, notice shown', prun('state.A[1].pick_id') === '' && pel('#acceptTrade').disabled === true && pel('#pickNotice').hidden === false && pel('#pickNotice').textContent.startsWith('Choose whose pick 2nd ('));
  const aHtml2 = pel('.side[data-side="A"]').querySelector('.assets').innerHTML;
  check('both choices offered, with "via KC"', aHtml2.includes('Choose...') && aHtml2.includes('2029 2nd · own') && aHtml2.includes('2029 2nd · via KC'));
  prun(`state.A[1].pick_id = '${P(2)}'; render();`);
  check('a chosen pick is kept and submit is enabled', prun('state.A[1].pick_id') === P(2) && pel('#acceptTrade').disabled === false);

  // No fit: OMH owns no 2030 3rd ("Late 3rd, Two years away").
  prun(`state.A.push(${pickAsset(904, 'Late 3rd', 'Two years away')}); render();`);
  const aHtml3 = pel('.side[data-side="A"]').querySelector('.assets').innerHTML;
  check('no fitting pick: says so, submit disabled', aHtml3.includes("None: OMH doesn't own a 2030 3rd pick") && pel('#acceptTrade').disabled === true);
  check('no fitting pick: the notice says the team does not own it (not "Choose")', pel('#pickNotice').hidden === false && pel('#pickNotice').textContent === "OMH doesn't own a 2030 3rd pick, so it can't trade one. If that's wrong, the commissioner can fix it under Draft picks." && aHtml3.includes('Two years away · not owned'));
  prun('state.A.pop(); render();');

  // Changing the round drops a choice that no longer fits.
  prun("state.A[1].pick = 'Early 3rd'; render();");
  check('changing the round drops the old choice; the only fit is already in the trade, so none is chosen', prun('state.A[1].pick_id') === '');
  check('the same pick twice blocks submit', (prun(`state.A[1].pick_id = '${P(4)}'; LeagueMode.picksReady(state).error`)) === 'The same pick is in the trade twice.');
  prun(`state.A[1].pick = 'Mid 2nd'; state.A[1].pick_id = '${P(2)}'; render();`);

  run(pw, 'openAcceptConfirmation()');
  pel('#submitterName').value = 'Sam';
  await pel('#acceptConfirm').onsubmit({ preventDefault() {} });
  const psub = pcalls.find(c => c[0] === 'submit');
  check('submission carries each pick_id (players: null)', psub && psub[1].web_release === 'v5.5' && psub[1].user_team_assets.map(a => a.pick_id).join(',') === `${P(4)},${P(2)}` && psub[1].cpu_team_assets[0].pick_id === null);
  // Hotfix 4.0.5: the picks have moved, but the logged trade keeps its picks
  // (no "Choose whose pick" notice) until it is edited; then the choices reload.
  const choicesBefore = pcalls.filter(c => c[0] === 'choices').length;
  prun('render();');
  check('after submit: no reload yet, picks kept, no pick notice', pcalls.filter(c => c[0] === 'choices').length === choicesBefore && prun('state.A.map(a => a.pick_id).join()') === `${P(4)},${P(2)}` && pel('#pickNotice').hidden === true && pel('#tradeResult').hidden === false);
  prun("state.B[0].ovr = '83'; render();");
  await settle();
  check('after submit: editing the trade reloads the pick choices', pcalls.filter(c => c[0] === 'choices').length === choicesBefore + 1 && pcalls.at(-1)[0] === 'choices' && pel('#tradeResult').hidden === true);
  prun('render();');
  check('after the reload: no second reload', pcalls.filter(c => c[0] === 'choices').length === choicesBefore + 1);

  // Practice mode: no pick tracking, pick_id null.
  prun("LeagueMode.state.mode = 'PRACTICE'; render();");
  check('practice mode: no "Whose pick", pick_id null', !pel('.side[data-side="A"]').querySelector('.assets').innerHTML.includes('Whose pick') && prun('buildTradeSnapshot()').user_team_assets.every(a => a.pick_id === null));
  prun("LeagueMode.state.mode = 'LEAGUE'; render();");

  // Correction lists the trade's own picks.
  await PLM.setCorrectionTrade('t-corr-1');
  check('correction loads choices for that trade', pcalls.filter(c => c[0] === 'choices').at(-1)[4] === 't-corr-1');
  await PLM.setCorrectionTrade(null);
  check('ending the correction reloads without it', pcalls.filter(c => c[0] === 'choices').at(-1)[4] === null);

  // A page left open through Draft complete (trade #51, 2027-01-01).
  {
    const keep = prun('JSON.stringify(state)'), was = pstorage.leaguePickChoices, wasSubmit = pstorage.submitLeagueTrade;
    const yearNow = () => prun('LeagueMode.state.entered.currentDraftYear');
    prun('state = { A: [], B: [] }; render();');
    pstorage.leaguePickChoices = async () => ({ ok: true, picks: pickRows, currentDraftYear: 2029 });
    await PLM.setCorrectionTrade('t-corr-2');
    check('draft year: a correction takes the new year and keeps its picks', yearNow() === 2029);
    prun('LeagueMode.state.entered.currentDraftYear = 2028;');
    pstorage.leaguePickChoices = was;
    await PLM.setCorrectionTrade(null);
    prun(`state = JSON.parse(${JSON.stringify(keep)}); render();`);
    const players = prun("state.B.filter(a => a.type === 'Player').length"), picks = prun("[...state.A, ...state.B].filter(a => a.type === 'Draft Pick').length");
    check('draft year: unchanged, nothing is removed', picks > 0 && (await PLM.reloadPicks()) === '' && prun("[...state.A, ...state.B].filter(a => a.type === 'Draft Pick').length") === picks);
    pstorage.leaguePickChoices = async () => ({ ok: true, picks: pickRows, currentDraftYear: 2029 });
    pstorage.submitLeagueTrade = async () => ({ ok: false, error: "2029 3rd (DAL) doesn't match \"Mid 3rd, Next year\"." });
    run(pw, 'openAcceptConfirmation()');
    pel('#submitterName').value = 'Sam';
    await pel('#acceptConfirm').onsubmit({ preventDefault() {} });
    await settle();
    check('draft year: a refused trade picks up the new year and says why', yearNow() === 2029 && pel('#tradeResult').hidden === false && pel('#tradeResult').textContent.includes('the current draft is now 2029') && !pel('#tradeResult').textContent.includes("doesn't match"));
    check('draft year: the picks are removed, players stay', prun("[...state.A, ...state.B].every(a => a.type === 'Player')") && prun('state.B.length') === players);
    pstorage.leaguePickChoices = was; pstorage.submitLeagueTrade = wasSubmit;
    prun(`LeagueMode.state.entered.currentDraftYear = 2028; state = JSON.parse(${JSON.stringify(keep)});`);
    await PLM.reloadPicks();
  }

  // Choices that fail to load block submit with the reason.
  pstorage.leaguePickChoices = async () => ({ ok: false, picks: [], currentDraftYear: null, error: 'Draft picks could not be loaded.' });
  await PLM.reloadPicks();
  check('failed pick load blocks submit', PLM.picksReady(vm.runInContext('state', pw.ctx)).error === 'Draft picks could not be loaded.' && pel('#acceptTrade').disabled === true);

  // -------------------------------------------------------------------------
  // 9b. Web v3.1 pick entry: Timing -> Round -> Pick number / Projected
  // -------------------------------------------------------------------------
  {
    const v = makeWindow();
    load(v, PAGE);
    const vr = code => vm.runInContext(code, v.ctx);
    const label = (timing, round, number, tier) => vr(`pickLabelFor({ timing: '${timing}', round: ${round}, number: ${number}, tier: ${tier === null ? 'null' : `'${tier}'`} })`);
    check('current 1st: exact slot', label('Current draft', 1, 7, null) === '1.07' && label('Current draft', 1, 32, null) === '1.32');
    check('current 2nd/3rd: 1-10 Early, 11-21 Mid, 22-32 Late', [1, 10, 11, 21, 22, 32].map(n => label('Current draft', 2, n, null)).join(',') === 'Early 2nd,Early 2nd,Mid 2nd,Mid 2nd,Late 2nd,Late 2nd' && label('Current draft', 3, 14, null) === 'Mid 3rd');
    check('current 4th-7th: one label per round', label('Current draft', 4, 3, null) === '4th' && label('Current draft', 7, 30, null) === '7th');
    check('future 1st: Early / Mid / Late / Unknown', ['Early', 'Mid', 'Late', 'Unknown'].map(t => label('Next year', 1, null, t)).join(',') === 'Future Early 1st,Future Mid 1st,Future Late 1st,Future 1st - Unknown');
    check('future 2nd/3rd: tier; 4th-7th: round only', label('Two years away', 2, null, 'Late') === 'Late 2nd' && label('Next year', 3, null, 'Early') === 'Early 3rd' && label('Next year', 6, null, null) === '6th');
    check('every built label is a v4.4 value key', vr("[...Array(7).keys()].every(r => [...Array(32).keys()].every(n => PICK_VALUES[pickLabelFor({ timing: 'Current draft', round: r + 1, number: n + 1, tier: null })] !== undefined)) && ['Next year','Two years away'].every(t => [1,2,3,4,5,6,7].every(r => (r === 1 ? ['Early','Mid','Late','Unknown'] : r <= 3 ? ['Early','Mid','Late'] : [null]).every(tier => PICK_VALUES[pickLabelFor({ timing: t, round: r, number: null, tier })] !== undefined)))"));

    // Before Ruleset v5.2 a future 1st, 2nd or 3rd asks where it's projected
    // (still used when correcting an older trade, or in a league on v4.4).
    vr("Ruleset.state.practice = 'v5.1';");
    vr("state = { A: [Object.assign(emptyAsset(), { id: 801, type: 'Draft Pick' })], B: [] }; window.__a = state.A[0];");
    const a = () => vr('JSON.stringify({ pick: __a.pick, timing: __a.timing, n: __a.pick_number })');
    vr("setPickPart(__a, 'round', '2'); setPickPart(__a, 'pick_number', '14');");
    check('round 2, pick 14 -> Mid 2nd, number kept', a() === JSON.stringify({ pick: 'Mid 2nd', timing: 'Current draft', n: '14' }));
    check('card title shows the actual pick', vr('pickTitle(__a)') === 'Round 2 Pick 46');
    check('pick names count through the draft', vr("[pickName(1, 1), pickName(1, 32), pickName(2, 1), pickName(3, 1), pickName(7, 32)].join()") === 'Round 1 Pick 1,Round 1 Pick 32,Round 2 Pick 33,Round 3 Pick 65,Round 7 Pick 224');
    check('the round 2 list runs 33 to 64 and still saves 1 to 32', vr('pickFieldsHtml(__a)').includes('<option value="1">Pick 33</option>') && vr('pickFieldsHtml(__a)').includes('<option value="14" selected>Pick 46</option>') && vr('pickFieldsHtml(__a)').includes('<option value="32">Pick 64</option>'));
    check('an older trade with an exact 1st uses the same name', vr("historyAssetLabel({ type: 'Draft Pick', pick: '1.14', timing: 'Current draft' })") === 'Round 1 Pick 14');
    check('snapshot keeps pick_number 14 and the v4.4 label', vr('JSON.stringify(snapshotAsset(Object.assign({ value: 1 }, __a)))').includes('"pick":"Mid 2nd"') && vr('snapshotAsset(Object.assign({ value: 1 }, __a)).pick_number') === 14);
    vr("setPickPart(__a, 'timing', 'Next year');");
    check('to next year: tier from the pick number, no number', a() === JSON.stringify({ pick: 'Mid 2nd', timing: 'Next year', n: '' }) && vr('snapshotAsset(Object.assign({ value: 1 }, __a)).pick_number') === null);
    vr("setPickPart(__a, 'round', '1'); setPickPart(__a, 'tier', 'Unknown');");
    check('future round 1 Unknown', a().includes('Future 1st - Unknown'));
    vr("setPickPart(__a, 'round', '2');");
    check('Unknown falls back to Mid outside round 1', a().includes('"pick":"Mid 2nd"'));
    vr("setPickPart(__a, 'tier', 'Late'); setPickPart(__a, 'timing', 'Current draft');");
    check('back to current: number starts at the tier (Late -> 22)', a() === JSON.stringify({ pick: 'Late 2nd', timing: 'Current draft', n: '22' }));
    vr("setPickPart(__a, 'round', '5'); setPickPart(__a, 'timing', 'Two years away');");
    check('future rounds 4-7: no tier', vr('pickParts(__a).tier') === null && a().includes('"pick":"5th"'));
    const html = vr("pickFieldsHtml(__a)");
    check('future round 5: Timing and Round only', html.includes('Timing') && html.includes('Round') && !html.includes('Pick number') && !html.includes('Projected'));
    vr("setPickPart(__a, 'round', '1'); setPickPart(__a, 'tier', 'Late');");
    check('before v5.2: Projected is offered and named', vr('pickFieldsHtml(__a)').includes('Projected') && vr('pickTitle(__a)') === 'Future Late 1st');

    // Ruleset v5.2: one value per round, nothing to choose.
    vr("Ruleset.state.practice = 'v5.3'; render();");
    const one = () => vr("state.A[0].value = Ruleset.LATEST && window.totals('A').arr[0].value");
    check('v5.2: a pick left as Late from an older ruleset is worth the average and saved with the neutral label', Math.abs(one() - 79.55625 * 0.7225) < 1e-9 && vr('snapshotAsset(Object.assign({ value: 1 }, __a)).pick') === 'Future 1st - Unknown' && vr('pickTitle(__a)') === 'Future 1st');
    const flat = [['Next year', 1], ['Two years away', 1], ['Next year', 2], ['Two years away', 2], ['Next year', 3], ['Two years away', 3]].map(([timing, r]) => {
      vr(`setPickPart(__a, 'timing', 'Current draft'); setPickPart(__a, 'round', '${r}'); setPickPart(__a, 'pick_number', '30'); setPickPart(__a, 'timing', '${timing}');`);
      return [vr('__a.pick'), vr('pickTitle(__a)'), one().toFixed(1), /Projected|Pick number/.test(vr('pickFieldsHtml(__a)'))].join('/');
    });
    check('v5.2: future rounds 1 to 3 ask Timing and Round only, and next year differs from two years away', flat.join(' ') === 'Future 1st - Unknown/Future 1st/67.6/false Future 1st - Unknown/Future 1st/57.5/false Mid 2nd/2nd/32.7/false Mid 2nd/2nd/27.8/false Mid 3rd/3rd/13.1/false Mid 3rd/3rd/11.1/false', flat.join(' '));
    vr("Ruleset.state.correction = 'v5.1';");
    check('v5.2: correcting a v5.1 trade still offers Projected', vr('pickFieldsHtml(__a)').includes('Projected'));
    vr("Ruleset.state.correction = null;");
    check('history: a v5.2 trade names the round; older trades keep their label', vr("historyAssetLabel({ type: 'Draft Pick', pick: 'Mid 2nd', timing: 'Next year', pick_origin: { year: 2029, original: 'KC' } }, 'v5.2')") === "2nd (2029, KC's pick)" && vr("historyAssetLabel({ type: 'Draft Pick', pick: 'Future 1st - Unknown', timing: 'Next year' }, 'v5.2')") === 'Future 1st'
      && vr("historyAssetLabel({ type: 'Draft Pick', pick: 'Late 3rd', timing: 'Two years away' }, 'v4.4')") === 'Late 3rd' && vr("historyAssetLabel({ type: 'Draft Pick', pick: 'Mid 2nd', timing: 'Current draft', pick_number: 14 }, 'v5.2')") === 'Round 2 Pick 46');
    vr("setPickPart(__a, 'timing', 'Current draft'); setPickPart(__a, 'round', '1'); setPickPart(__a, 'pick_number', '9');");
    const html2 = vr("pickFieldsHtml(__a)");
    check('current round 1: Pick number 1-32 with 9 selected', html2.includes('Pick number') && (html2.match(/<option value="\d+"/g) || []).length === 7 + 32 && html2.includes('value="9" selected'));
    check('old labels load: "Mid 2nd" current -> pick 11, "1.05" -> pick 5', vr("pickParts({ pick: 'Mid 2nd', timing: 'Current draft' }).number") === 11 && vr("pickParts({ pick: '1.05', timing: 'Two years away' }).number") === 5);
    check('a saved number outside its tier is ignored', vr("pickParts({ pick: 'Early 2nd', timing: 'Current draft', pick_number: '25' }).number") === 1);
    check('history shows "Round 2 Pick 46" for a numbered current pick', vr("historyAssetLabel({ type: 'Draft Pick', pick: 'Mid 2nd', timing: 'Current draft', pick_number: 14 })") === 'Round 2 Pick 46' && vr("historyAssetLabel({ type: 'Draft Pick', pick: 'Mid 2nd', timing: 'Next year', pick_number: null })") === 'Mid 2nd' && vr("historyAssetLabel({ type: 'Draft Pick', pick: '1.03', timing: 'Current draft' })") === 'Round 1 Pick 3');
  }

  // -------------------------------------------------------------------------
  // 9c. Web v4.0 trade posture FYI
  // -------------------------------------------------------------------------
  {
    const PLM2 = vm.runInContext('LeagueMode', pw.ctx);
    const close = (a, b) => Math.abs(a - b) < 1e-9;
    check('weight: none weeks 1-3, squared ramp, full from week 9', [1, 3, 4, 6, 9, 15].map(w => PLM2.postureWeight(w, 1)).every((x, i) => close(x, [0, 0, 1 / 36, 9 / 36, 1, 1][i])));
    check('weight: preseason fades to 0 by week 3; other stages full', close(PLM2.postureWeight(1, 0), 4 / 9) && PLM2.postureWeight(3, 0) === 0 && PLM2.postureWeight(2, 3) === 1);
    const p71 = PLM2.postureOf({ wins: 7, losses: 1, ties: 0 }, 9, 1);
    check('7-1 at week 9: Win-now, full strength', p71.label === 'WIN_NOW' && p71.strength === 1);
    const p44 = PLM2.postureOf({ wins: 4, losses: 4, ties: 0 }, 9, 1);
    check('4-4: Bubble, no strength', p44.label === 'BUBBLE' && p44.strength === 0);
    const p35 = PLM2.postureOf({ wins: 3, losses: 5, ties: 0 }, 6, 1);
    check('3-5 at week 6: Rebuilding (.375), half record strength x weight .25', p35.label === 'REBUILDING' && close(p35.recordStrength, 0.5) && close(p35.strength, 0.125));
    check('.600 exactly is Win-now, .400 is Rebuilding, 0-0 is Bubble', PLM2.postureOf({ wins: 3, losses: 2 }, 9, 1).label === 'WIN_NOW' && PLM2.postureOf({ wins: 2, losses: 3 }, 9, 1).label === 'REBUILDING' && PLM2.postureOf({}, 9, 1).label === 'BUBBLE');
    check('ties count as half a win', close(PLM2.postureOf({ wins: 5, losses: 2, ties: 1 }, 9, 1).pct, 5.5 / 8));

    // Records: DAL (human) 7-1, OMH (human) 1-7, export week 9.
    vm.runInContext(`LeagueMode.state.posture = { leagueId: '${LEAGUE.id}', loaded: true, loading: false, error: '', week: null, edits: { A: null, B: null }, rows: [
      { team_id: '${DAL}', abbreviation: 'DAL', wins: 7, losses: 1, ties: 0, season: 2027, stage_index: 1, week: 9, received_at: '2026-11-27T16:00:00Z', is_current: true },
      { team_id: '${OMH}', abbreviation: 'OMH', wins: 1, losses: 7, ties: 0, season: 2027, stage_index: 1, week: 9, received_at: '2026-11-27T16:00:00Z', is_current: true } ] };`, pw.ctx);
    pstorage.leaguePickChoices = async (name, a, b, tradeId) => ({ ok: true, picks: pickRows, currentDraftYear: 2028 });
    await PLM2.reloadPicks();
    // DAL (Win-now) gives a player and gets a pick: selling while winning.
    prun(`state = { A: [${pickAsset(951, 'Late 3rd', 'Next year')}], B: [${player(952)}] }; render();`);
    const panel = pel('#posturePanel');
    check('panel shown with both teams, records and labels', panel.hidden === false && panel.innerHTML.includes('DAL') && panel.innerHTML.includes('Win-now · strong') && panel.innerHTML.includes('Rebuilding · strong') && panel.innerHTML.includes('value="7"'));
    check('selling-while-winning warning for the human Win-now team', panel.innerHTML.includes('DAL is Win-now but is giving up players for draft picks.'));
    check('human vs CPU on Ruleset v5.3: the panel says posture counts', panel.innerHTML.includes('This counts in a trade with a CPU team'));
    check('human vs CPU on Ruleset v5.3: heading has no (FYI)', panel.innerHTML.includes('<b>League context</b>') && !panel.innerHTML.includes('League context (FYI)'));
    // OMH (Rebuilding, made human here) gets a 30-year-old for a pick: buying while rebuilding.
    vm.runInContext(`LeagueMode.state.teams = LeagueMode.state.teams.map(t => t.team_id === '${OMH}' ? Object.assign({}, t, { controlled_by: 'USER' }) : t);`, pw.ctx);
    prun(`state = { A: [${pickAsset(953, 'Late 3rd', 'Next year')}], B: [Object.assign(emptyAsset(), { id: 954, type: 'Player', name: 'Vet', pos: 'WR', ovr: '85', age: '30', dev: 'Normal', current: 'Starter', projected: 'Starter' })] }; render();`);
    check('two human teams: heading says (FYI)', pel('#posturePanel').innerHTML.includes('League context (FYI)'));
    check('who runs each team is known without a record (used by the top-pick rule)', JSON.stringify(PLM2.controls()) === '{"A":"USER","B":"USER"}');
    const warns = PLM2.postureWarnings(vm.runInContext("({ A: totals('A').arr, B: totals('B').arr })", pw.ctx));
    check('buying-while-rebuilding warning for the human Rebuilding team', warns.some(w => w.team === 'OMH' && w.code === 'BUYING_WHILE_REBUILDING'));
    const snapP = PLM2.postureSnapshot(vm.runInContext("({ A: totals('A').arr, B: totals('B').arr })", pw.ctx));
    check('posture snapshot: as of week 9, both teams, warnings by code', snapP.version === 1 && snapP.as_of.week === 9 && snapP.as_of.from_current_export === true && snapP.teams.map(t => `${t.side}:${t.team}:${t.label}:${t.wins}-${t.losses}`).join(',') === 'A:DAL:WIN_NOW:7-1,B:OMH:REBUILDING:1-7' && snapP.warnings.some(w => w.code === 'BUYING_WHILE_REBUILDING'));
    // A CPU team gets no warnings.
    vm.runInContext(`LeagueMode.state.teams = LeagueMode.state.teams.map(t => t.team_id === '${OMH}' ? Object.assign({}, t, { controlled_by: 'CPU' }) : t);`, pw.ctx);
    check('CPU teams get no warning', !PLM2.postureWarnings(vm.runInContext("({ A: totals('A').arr, B: totals('B').arr })", pw.ctx)).some(w => w.team === 'OMH'));
    // Editing a record and the week.
    PLM2.setPostureRecord('A', 'losses', '5');
    check('edited record: 7-5 -> Bubble, marked edited', PLM2.postureFor('A').label === 'BUBBLE' && PLM2.postureFor('A').edited === true);
    PLM2.setPostureRecord('A', 'losses', '1');
    check('back to the export record: not edited', PLM2.postureFor('A').edited === false);
    PLM2.setPostureWeek('4');
    check('earlier week lowers the strength (week 4)', close(PLM2.postureFor('A').weight, 1 / 36));
    PLM2.setPostureWeek('9');
    check('typing the export week clears the override', vm.runInContext('LeagueMode.state.posture.week', pw.ctx) === null);
    // The offseason: last season's final records, stage 2, full strength.
    check('during the season the panel says the records are from the export', (prun('render();'), pel('#posturePanel').innerHTML.includes('Records are from the current export')));
    vm.runInContext(`var _keepRows = LeagueMode.state.posture.rows; LeagueMode.state.posture.rows = _keepRows.map(r => Object.assign({}, r, { stage_index: 2, week: 1, last_season: true, record_season: 2027 }));`, pw.ctx);
    prun('render();');
    check("offseason: last season's record still counts in full", PLM2.postureFor('A').label === 'WIN_NOW' && PLM2.postureFor('A').weight === 1);
    check("offseason: the panel says whose records they are", pel('#posturePanel').innerHTML.includes("Records are each team's final 2027 record"));
    check("offseason: a submission says so", PLM2.postureSnapshot(vm.runInContext("({ A: totals('A').arr, B: totals('B').arr })", pw.ctx)).as_of.last_season_records === true);
    vm.runInContext('LeagueMode.state.posture.rows = _keepRows;', pw.ctx);
    prun('render();');
    check('in season: a submission has no last-season mark', !('last_season_records' in PLM2.postureSnapshot(vm.runInContext("({ A: totals('A').arr, B: totals('B').arr })", pw.ctx)).as_of));
    // Submission carries the posture.
    pcalls.length = 0;
    prun(`state.A[0].pick_id = '${P(4)}'; render();`);
    run(pw, 'openAcceptConfirmation()');
    pel('#submitterName').value = 'Sam';
    await pel('#acceptConfirm').onsubmit({ preventDefault() {} });
    const psub2 = pcalls.find(c => c[0] === 'submit');
    check('submission includes the posture shown', psub2 && psub2[1].posture && psub2[1].posture.teams.length === 2 && psub2[1].posture.teams[0].team === 'DAL');
    // A correction is judged on the posture stored with the trade.
    const storedP = { version: 1, as_of: { season: 2027, stage_index: 1, week: 6, export_week: 6, from_current_export: true }, teams: [{ side: 'A', team: 'DAL', control: 'USER', wins: 3, losses: 3, ties: 0, label: 'BUBBLE' }, { side: 'B', team: 'OMH', control: 'CPU', wins: 5, losses: 0, ties: 0, label: 'WIN_NOW' }], warnings: [] };
    PLM2.setCorrectionPosture({ posture: storedP });
    const corrSnap = PLM2.postureSnapshot(vm.runInContext("Ruleset.preSides()", pw.ctx));
    check('correction: stored records and week, not today\'s', corrSnap && corrSnap.as_of.week === 6 && corrSnap.teams.map(t => `${t.team}:${t.label}:${t.wins}-${t.losses}`).join(',') === 'DAL:BUBBLE:3-3,OMH:WIN_NOW:5-0');
    prun('render();');
    check('correction: panel says the records are as stored', pel('#posturePanel').innerHTML.includes('as stored when the trade was submitted'));
    PLM2.setCorrectionPosture({ posture: null });
    check('correction with no stored posture: no posture effect', PLM2.postureSnapshot(vm.runInContext("Ruleset.preSides()", pw.ctx)) === null);
    PLM2.setCorrectionPosture(null);
    const backSnap = PLM2.postureSnapshot(vm.runInContext("Ruleset.preSides()", pw.ctx));
    check('after the correction: today\'s records again', backSnap && backSnap.as_of.week === 9 && backSnap.teams[0].wins === 7);
    const hp = (rs, ctl) => vm.runInContext(`historyPosture({ ruleset_version: '${rs}', posture: { teams: [{ team: 'DAL', control: 'USER', label: 'WIN_NOW', wins: 7, losses: 1, ties: 0 }, { team: 'OMH', control: '${ctl}', label: 'REBUILDING', wins: 1, losses: 7, ties: 0 }], warnings: [] } })`, pw.ctx);
    check('history: v5.0 human vs CPU says counted; two humans or v4.4 say FYI', hp('v5.0', 'CPU').includes('(counted in the verdict)') && hp('v5.0', 'USER').includes('(FYI)') && hp('v4.4', 'CPU').includes('(FYI)'));
    check('history shows the posture at submission', vm.runInContext(`historyPosture({ posture: ${JSON.stringify({ teams: [{ team: 'DAL', label: 'WIN_NOW', wins: 7, losses: 1, ties: 0 }], warnings: [{ team: 'DAL', code: 'SELLING_WHILE_WINNING' }], as_of: { week: 9, season: 2027 } })} })`, pw.ctx).includes('DAL: Win-now (7-1-0)') && vm.runInContext(`historyPosture({ posture: { teams: [], warnings: [] } })`, pw.ctx) === '' && vm.runInContext('historyPosture({})', pw.ctx) === '');
  }

  // -------------------------------------------------------------------------
  // 10. Web v3.0 commissioner: Draft picks and Exports
  // -------------------------------------------------------------------------
  const commPick = (n, year, round, orig, origAbbr, owner, ownerAbbr) => ({ pickId: P(n), draftYear: year, round, originalTeamId: orig, originalAbbreviation: origAbbr, ownerTeamId: owner, ownerAbbreviation: ownerAbbr });
  let picksData = { ok: true, currentDraftYear: 2028, rolloverDue: true, latestSeason: 2028, picks: [
    commPick(1, 2028, 1, DAL, 'DAL', DAL, 'DAL'), commPick(2, 2028, 1, OMH, 'OMH', DAL, 'DAL'),
    commPick(3, 2029, 2, OMH, 'OMH', OMH, 'OMH'), commPick(4, 2030, 7, DAL, 'DAL', DAL, 'DAL') ] };
  let snapsData = { ok: true, snapshots: [
    { snapshotId: 'snap-9', receivedAt: '2026-11-27T16:32:26Z', status: 'RECEIVING', season: 2027, stageIndex: 1, week: 9, rostersReceived: 32, teamsInLeague: 32, missingRosters: 0, complete: true, players: 2056, freeAgents: 580, historyFailed: 0, isCurrent: false },
    { snapshotId: 'snap-8', receivedAt: '2026-11-25T04:47:29Z', status: 'RECEIVED', season: 2027, stageIndex: 1, week: 8, rostersReceived: 31, teamsInLeague: 32, missingRosters: 1, complete: false, players: 1990, freeAgents: 581, historyFailed: 0, isCurrent: true } ] };
  const kcalls = [];
  let activityData = { ok: true, moves: [
    { toSnapshotId: 'snap-9', receivedAt: '2026-11-27T16:32:26Z', fromWeek: 8, toSeason: 2027, toWeek: 9, rosterId: 555221173, player: 'Carson Beck', pos: 'QB', ovr: 71, fromTeam: 'OMH', fromStatus: 'ROSTER', fromControl: 'USER', toTeam: 'GB', toStatus: 'ROSTER', toControl: 'CPU', status: 'NOT LOGGED', checkThis: true, contractChanged: false, loggedTradeNumber: null, handledBy: null, handledNote: null },
    { toSnapshotId: 'snap-9', receivedAt: '2026-11-27T16:32:26Z', fromWeek: 8, toSeason: 2027, toWeek: 9, rosterId: 555222275, player: 'Donovan Jackson', pos: 'IOL', ovr: 79, fromTeam: 'SF', fromStatus: 'ROSTER', fromControl: 'CPU', toTeam: 'SEA', toStatus: 'ROSTER', toControl: 'USER', status: 'LOGGED', checkThis: false, contractChanged: false, loggedTradeNumber: 15, handledBy: null, handledNote: null },
    { toSnapshotId: 'snap-9', receivedAt: '2026-11-27T16:32:26Z', fromWeek: 8, toSeason: 2027, toWeek: 9, rosterId: 555221300, player: 'Austin Corbett', pos: 'IOL', ovr: 74, fromTeam: null, fromStatus: 'FREE AGENT', fromControl: null, toTeam: 'OMH', toStatus: 'ROSTER', toControl: 'USER', status: 'SIGNING', checkThis: false, contractChanged: null, loggedTradeNumber: null, handledBy: null, handledNote: null } ],
    issues: [{ tradeId: 'trade-12', tradeNumber: 12, acceptedAt: '2026-11-22T12:00:00Z', reviewStatus: 'REVIEWED', assetRef: 'O1', fromTeam: 'DAL', toTeam: 'PHI', asset: 'Ed Olivr', pos: 'DT', ovr: 82, matchStatus: 'UNMATCHED', matchedPlayer: null, rosterId: null, seenInGame: null, issue: 'NOT LINKED' }] };
  const kstorage = Object.assign({}, cstorage, {
    commissionerPicks: async (t, id) => { kcalls.push(['picks', t, id]); return { ok: true, data: picksData, error: null, status: 200 }; },
    commissionerSnapshots: async (t, id) => { kcalls.push(['snapshots', t, id]); return { ok: true, data: snapsData, error: null, status: 200 }; },
    setPickOwner: async args => { kcalls.push(['setOwner', args]); return { ok: true, data: { ok: true, pick: { pickId: args.pickId, ownerTeamId: args.ownerTeamId, ownerAbbreviation: 'OMH', changed: true } }, error: null, status: 200 }; },
    draftComplete: async args => { kcalls.push(['draft', args]); return { ok: true, data: { ok: true, draft: { currentDraftYear: 2029, picksRetired: 224, picksCreated: 224 } }, error: null, status: 200 }; },
    commissionerActivity: async (t, id) => { kcalls.push(['activity', t, id]); return { ok: true, data: activityData, error: null, status: 200 }; },
    markMoveHandled: async args => { kcalls.push(['handled', args]); return { ok: true, data: { ok: true, move: { handled: args.handled, changed: true } }, error: null, status: 200 }; },
    playerCandidates: async args => { kcalls.push(['candidates', args]); return { ok: true, data: { ok: true, players: [{ rosterId: 555223010, player: 'Ed Oliver', pos: 'DT', ovr: 82, age: 28, team: 'DAL' }] }, error: null, status: 200 }; },
    linkTradePlayer: async args => { kcalls.push(['link', args]); return { ok: true, data: { ok: true, link: { assetRef: args.assetRef, matchStatus: 'MANUAL', matchedPlayer: 'Ed Oliver', rosterId: args.rosterId } }, error: null, status: 200 }; },
    markSnapshotCurrent: async args => { kcalls.push(['mark', args]); return { ok: true, data: { ok: true, snapshot: { snapshotId: args.snapshotId, season: 2027, week: 9, changed: true } }, error: null, status: 200 }; },
    commissionerAuditLog: async () => ({ ok: true, data: { ok: true, events: [{ occurredAt: iso(NOW), action: 'DRAFT_COMPLETED', tradeNumber: null, actorRole: 'COMMISSIONER', actorName: 'Commish', reason: null, details: {} }] }, error: null, status: 200 }),
  });
  const kw = makeWindow({ storage: kstorage });
  load(kw, PAGE);
  const kel = s => kw.document.querySelector(s);
  const KCA = vm.runInContext('CommissionerArea', kw.ctx);
  vm.runInContext("LeagueMode.state.mode = 'LEAGUE';", kw.ctx);
  kel('#leagueInput').value = 'Sample League';
  await kel('#leagueEntry').onsubmit({ preventDefault() {} });
  kel('#commPassword').value = 'right';
  loginReply = { ok: true, data: { ok: true, session }, error: null, status: 200 };
  await kel('#commLoginForm').onsubmit({ preventDefault() {} });
  check('draft picks: summary and rollover hint', kel('#commPicksSummary').textContent === 'current draft 2028 · 1 pick moved' && kel('#commPickRollover').hidden === false && kel('#commPickRollover').textContent.includes('2028 draft class on rosters') && kel('#commPickRollover').textContent.includes('rolls over automatically'));
  const lines = () => (kel('#commPicks').innerHTML.match(/comm-pick-line/g) || []).length;
  check('draft picks: by team, all drafts by default, a human team first', kel('#commPickTeam').innerHTML.includes('selected') && vm.runInContext('CommissionerArea', kw.ctx) && kel('#commPickYear').innerHTML.includes('value="ALL" selected') && kel('#commPickYear').innerHTML.includes('2028 (current)') && kel('#commPickYear').innerHTML.includes('All drafts'));
  kel('#commPickTeam').value = DAL; kel('#commPickTeam').onchange();
  const dalHtml = kel('#commPicks').innerHTML;
  check("draft picks: DAL's own picks and the one it got from OMH", lines() === 3 && dalHtml.includes("DAL's own picks") && dalHtml.includes('2 of 2 still with DAL') && dalHtml.includes('1st <span class="comm-pick-from">from OMH</span>') && dalHtml.includes('<div class="comm-pick-year-title">2030') && dalHtml.includes('7th'));
  kel('#commPickTeam').value = OMH; kel('#commPickTeam').onchange();
  const omhHtml = kel('#commPicks').innerHTML;
  check('draft picks: OMH: 1 of 2 still with OMH, the traded one marked moved, none acquired', lines() === 2 && omhHtml.includes('1 of 2 still with OMH') && omhHtml.includes('comm-pick-line moved') && omhHtml.includes('<p class="comm-pick-empty">None.</p>'));
  kel('#commPickTeam').value = DAL; kel('#commPickTeam').onchange();
  kel('#commPickYear').value = '2030'; kel('#commPickYear').onchange();
  check('draft picks: team and draft filter', lines() === 1 && kel('#commPicks').innerHTML.includes('1 of 1 still with DAL'));
  check('audit label for draft complete', kel('#commAudit').innerHTML.includes('Draft complete'));

  kel('#commName').value = '';
  await KCA._savePickOwner(P(4), OMH);
  check('pick move needs the commissioner name', !kcalls.some(c => c[0] === 'setOwner') && kel('#commPicksStatus').textContent.startsWith('Add your name'));
  kel('#commName').value = 'Commish';
  await KCA._savePickOwner(P(4), OMH);
  const so = kcalls.find(c => c[0] === 'setOwner');
  check('pick move sends token, league, pick, team, name', so && so[1].token === 'tok-123' && so[1].leagueId === LEAGUE.id && so[1].pickId === P(4) && so[1].ownerTeamId === OMH && so[1].commissionerName === 'Commish');
  check('pick move notice', kel('#commPicksStatus').textContent === '2030 7th (DAL) now belongs to OMH.');

  // Send a pick (hotfix): 2030 7th of DAL, now OMH's, back to DAL.
  check('send a pick: form shown', kel('#commPickSend').hidden === false && kel('#commSendRound').innerHTML.includes('7th'));
  kel('#commSendYear').value = '2030'; kel('#commSendYear').onchange();
  kel('#commSendRound').value = '7'; kel('#commSendRound').onchange();
  kel('#commSendOrig').value = DAL; kel('#commSendOrig').onchange();
  check('send a pick: shows the current owner, Send waits for a new owner', kel('#commSendNow').textContent === 'now: OMH' && kel('#commSendButton').disabled === true && !kel('#commSendTo').innerHTML.includes(`value="${OMH}"`));
  kel('#commSendTo').value = DAL; kel('#commSendTo').onchange();
  check('send a pick: Send enabled once a new owner is chosen', kel('#commSendButton').disabled === false);
  const sentBefore = kcalls.filter(c => c[0] === 'setOwner').length;
  await KCA._sendPick();
  const sent = kcalls.filter(c => c[0] === 'setOwner');
  check('send a pick: moves that pick to the new owner (audited save)', sent.length === sentBefore + 1 && sent.at(-1)[1].pickId === P(4) && sent.at(-1)[1].ownerTeamId === DAL && sent.at(-1)[1].commissionerName === 'Commish');
  kel('#commSendRound').value = '3'; kel('#commSendRound').onchange();
  check('send a pick: a pick that does not exist says so', kel('#commSendNow').textContent === 'not found' && kel('#commSendButton').disabled === true);

  await KCA._draftComplete();
  check('draft complete asks to confirm first (no call)', !kcalls.some(c => c[0] === 'draft') && kel('#commDraftComplete').textContent === 'Confirm: the 2028 draft is complete' && kel('#commDraftCancel').hidden === false);
  picksData = { ok: true, currentDraftYear: 2029, rolloverDue: false, latestSeason: 2028, picks: [commPick(5, 2029, 1, DAL, 'DAL', DAL, 'DAL')] };
  await KCA._draftComplete();
  const dc = kcalls.find(c => c[0] === 'draft');
  check('draft complete sends the expected year', dc && dc[1].expectedYear === 2028 && dc[1].commissionerName === 'Commish');
  check('after draft complete: new year shown, hint gone', kel('#commPicksSummary').textContent === 'current draft 2029 · 0 picks moved' && kel('#commPickRollover').hidden === true && kel('#commPicksStatus').textContent.includes('current draft is now 2029'));

  const snapsHtml = kel('#commSnapshots').innerHTML;
  check('exports: listed newest first with health', snapsHtml.indexOf('2027, week 9') < snapsHtml.indexOf('2027, week 8') && snapsHtml.includes('Healthy') && snapsHtml.includes('incomplete, 1 rosters missing') && snapsHtml.includes('2,056 players'));
  check('exports: current one marked, others have the button', snapsHtml.includes('comm-snapshot-current') && snapsHtml.includes('data-snapshot="snap-9"') && !snapsHtml.includes('data-snapshot="snap-8"'));
  check('exports: says a complete one becomes current by itself', kel('#commSnapshotsStatus').textContent.includes('becomes current by itself'));
  check('exports: no free-agent warning while the current export has them', !kel('#commExportAlert').textContent.includes('no free agents'));
  const snap9 = snapsData.snapshots[0], snap8 = snapsData.snapshots[1];
  Object.assign(snap8, { isCurrent: false }); Object.assign(snap9, { isCurrent: true, freeAgents: 0 });
  KCA._renderSnapshots();
  check('exports: complete without free agents is flagged, and warned about when it is the one in use', kel('#commSnapshots').innerHTML.includes('>no free agents<') && kel('#commExportAlert').hidden === false && kel('#commExportAlert').textContent.includes('no free agents'));
  const arrived = snap9.receivedAt; snap9.receivedAt = new Date().toISOString();
  KCA._renderSnapshots();
  check('exports: no warning while it may still be arriving', !kel('#commExportAlert').textContent.includes('no free agents'));
  Object.assign(snap9, { isCurrent: false, freeAgents: 580, receivedAt: arrived }); snap8.isCurrent = true;
  KCA._renderSnapshots();
  check('exports: summary shows the current export', kel('#commSnapshotsSummary').textContent === 'current: 2027, week 8');
  await KCA._markCurrent('snap-9');
  const mc = kcalls.find(c => c[0] === 'mark');
  check('mark current sends token, league, export, name', mc && mc[1].snapshotId === 'snap-9' && mc[1].token === 'tok-123' && mc[1].commissionerName === 'Commish');
  check('mark current updates the list', kel('#commSnapshotsSummary').textContent === 'current: 2027, week 9' && kel('#commSnapshotsStatus').textContent === 'Marked current: 2027, week 9.');

  // League activity (v4.0)
  check('activity: loaded with the token and league', kcalls.some(c => c[0] === 'activity' && c[1] === 'tok-123' && c[2] === LEAGUE.id));
  check('activity: summary counts moves and trades to check', kel('#commActivitySummary').textContent === '2 to check');
  const checkHtml = kel('#commActivityCheck').innerHTML;
  check('activity: unlogged human move listed with teams and a handled button', checkHtml.includes('Carson Beck (QB 71)') && checkHtml.includes('OMH (Human) → GB (CPU)') && checkHtml.includes('Mark handled'));
  check('activity: logged trade and signing go under other moves', kel('#commActivityOther').innerHTML.includes('trade #15') && kel('#commActivityOther').innerHTML.includes('Free agent → OMH (Human)') && kel('#commActivityOtherCount').textContent.startsWith('2 other moves'));
  check('activity: trade to check with a Choose player button', kel('#commActivityIssues').innerHTML.includes('Trade #12 · Ed Olivr (DT 82)') && kel('#commActivityIssues').innerHTML.includes('Choose player'));
  kw.document.querySelector('[data-move-note="555221173|snap-9"]').value = '  Cut, not a trade ';
  await KCA._markMove('555221173|snap-9', true);
  const hm = kcalls.find(c => c[0] === 'handled');
  check('mark handled sends the move, trimmed note and name', hm && hm[1].rosterId === 555221173 && hm[1].toSnapshotId === 'snap-9' && hm[1].handled === true && hm[1].note === 'Cut, not a trade' && hm[1].commissionerName === 'Commish');
  check('handled move moves to Handled with the note', kel('#commActivityHandledWrap').hidden === false && kel('#commActivityHandled').innerHTML.includes('Handled by Commish: Cut, not a trade') && kel('#commActivitySummary').textContent === '1 to check');
  await KCA._markMove('555221173|snap-9', false);
  check('undo puts it back', kcalls.filter(c => c[0] === 'handled').at(-1)[1].handled === false && kel('#commActivitySummary').textContent === '2 to check');
  await KCA._loadCandidates('trade-12');
  check('choose player loads that trade\'s players', kcalls.some(c => c[0] === 'candidates' && c[1].tradeId === 'trade-12') && kel('#commActivityIssues').innerHTML.includes('Ed Oliver · DT 82 · DAL'));
  await KCA._linkPlayer('trade-12', 'O1', null);
  check('link needs a player chosen', !kcalls.some(c => c[0] === 'link') && kel('#commActivityStatus').textContent === 'Choose the player first.');
  activityData = { ok: true, moves: activityData.moves, issues: [] };
  await KCA._linkPlayer('trade-12', 'O1', 555223010);
  const lk = kcalls.find(c => c[0] === 'link');
  check('link sends trade, asset, player and name; list reloads', lk && lk[1].tradeId === 'trade-12' && lk[1].assetRef === 'O1' && lk[1].rosterId === 555223010 && kel('#commActivityIssues').innerHTML.includes('Every traded player is linked'));
  check('queue flag for a posture warning', KCA._tradeFlags({ id: 'p1', verdict: 'FAIR', posture: { warnings: [{ team: 'DAL', code: 'SELLING_WHILE_WINNING' }] } }, []).includes('Posture warning (DAL)'));


  // -------------------------------------------------------------------------
  // 10b. Web v4.5 player picker (League mode)
  // -------------------------------------------------------------------------
  {
    const DALID = TEAMS[0].team_id, OMHID = TEAMS[1].team_id;
    const SNAPID = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
    const pl = (rid, name, pos, calc, ovr, status = 'ROSTER', extra = {}) => Object.assign({ roster_id: rid, full_name: name, position: pos, calc_position: calc, ovr, age: 27, dev: 'Star',
      cap_hit_m: 6.54, years_left: 3, years_pro: 5, injury_rating: 81, roster_status: status, snapshot_id: SNAPID, season: 2027, week: 9 }, extra);
    const rosters = {
      [DALID]: [pl(11, 'Jaylen Watson', 'CB', 'CB', 81), pl(12, 'Backup Guy', 'FS', 'S', 70, 'PRACTICE SQUAD'), pl(13, 'Snapper Joe', 'LS', 'LS', 60), pl(14, 'Hurt QB', 'QB', 'QB', 75, 'IR', { years_left: null, years_pro: 0 })],
      [OMHID]: [pl(21, 'Avonte Maddox', 'FS', 'S', 72)],
    };
    const rcalls = [];
    const rstorage = {
      isConfigured: true,
      leagueLookup: async () => ({ ok: true, league: { ...LEAGUE, maddenVersion: '27', currentDraftYear: null } }),
      leagueTeams: async () => ({ ok: true, teams: TEAMS }),
      leaguePickChoices: async () => ({ ok: true, picks: [], currentDraftYear: null }),
      leagueRosterPlayers: async (name, team) => { rcalls.push([name, team]); return { ok: true, players: rosters[team] || [] }; },
      submitLeagueTrade: async sub => { rcalls.push(['submit', sub]); return { ok: true, trade: { tradeNumber: 80, leagueName: 'Sample League' } }; },
    };
    const rw = makeWindow({ storage: rstorage });
    load(rw, PAGE);
    const rel = s => rw.document.querySelector(s);
    const RLM = vm.runInContext('LeagueMode', rw.ctx);
    const rrun = code => vm.runInContext(code, rw.ctx);
    const settleR = () => new Promise(r => setTimeout(r, 0));
    const aCards = () => rel('.side[data-side="A"]').querySelector('.assets').innerHTML;

    rrun("state = { A: [Object.assign(emptyAsset(), { id: 501 })], B: [] }; render();");
    check('practice mode: no picker, no injury field', !aCards().includes('Pick a player') && !aCards().includes('Injury rating'));

    rrun("LeagueMode.state.mode = 'LEAGUE';");
    rel('#leagueInput').value = 'Sample League';
    await rel('#leagueEntry').onsubmit({ preventDefault() {} });
    rel('#teamA').value = OMHID; rel('#teamA').onchange();
    rel('#teamB').value = DALID; rel('#teamB').onchange();
    rrun('render();');
    await settleR(); await settleR();
    rrun('render();');
    const html = aCards();
    check('picker: side A lists the giving team\'s players (DAL gives what OMH receives)', rcalls.some(c => c[0] === 'Sample League' && c[1] === DALID) && html.includes('Pick a player') && html.includes('Jaylen Watson · CB 81') && !html.includes('Avonte Maddox'));
    check('picker: IR and practice squad tagged; long snappers listed on Ruleset v5.3', html.includes('Hurt QB · QB 75 · IR') && html.includes('Backup Guy · S 70 · PS') && html.includes('Snapper Joe · LS 60'));
    rrun("LeagueMode.state.entered = Object.assign({}, LeagueMode.state.entered, { officialRuleset: 'v4.4' }); render();");
    check('picker: a league on Ruleset v4.4 leaves long snappers out (and LS is not a position)', !aCards().includes('Snapper Joe') && !aCards().includes('>LS</option>'));
    rrun("LeagueMode.state.entered = Object.assign({}, LeagueMode.state.entered, { officialRuleset: 'v5.3' }); render();");
    check('LS is a position on Ruleset v5.3', aCards().includes('>LS</option>'));
    check('picker: sorted by position (QB first)', html.indexOf('Hurt QB') < html.indexOf('Jaylen Watson') && html.indexOf('Jaylen Watson') < html.indexOf('Backup Guy'));
    check('injury field shown in League mode', html.includes('Injury rating') && html.includes('data-k="injury"'));

    const ok = RLM.applyPick('A', rrun('state.A[0]'), 'Jaylen Watson · CB 81');
    const a = rrun('state.A[0]');
    check('pick fills every field but the roles', ok && a.name === 'Jaylen Watson' && a.pos === 'CB' && a.ovr === '81' && a.age === '27' && a.dev === 'Star' && a.cap === '6.54' && a.years === '3' && a.league === '5' && a.injury === '81' && a.current === '' && a.projected === '');
    check('pick records the source (player, export, filled values, nothing edited)', a.source.roster_id === 11 && a.source.snapshot_id === SNAPID && a.source.filled.ovr === '81' && a.source.edited.length === 0);
    check('unknown label: nothing filled', RLM.applyPick('A', rrun('Object.assign(emptyAsset(), { id: 777 })'), 'Nobody · QB 99') === false);
    const ir = rrun('Object.assign(emptyAsset(), { id: 778 })');
    RLM.applyPick('A', ir, 'Hurt QB · QB 75 · IR');
    check('pick: no years left -> blank; rookie -> years in league 0', ir.years === '' && ir.league === '0');

    rrun("state.A[0].ovr = '84'; state.A[0].cap = '5'; LeagueMode.markEdited(state.A[0]); render();");
    check('a changed field is marked edited (on screen and in the source)', JSON.stringify(rrun('state.A[0].source.edited')) === '["ovr","cap"]' && aCards().includes('OVR <span class="edited-mark">edited</span>') && aCards().includes('Cap hit $M <span class="edited-mark">edited</span>'));
    rrun("state.A[0].ovr = '81'; LeagueMode.markEdited(state.A[0]);");
    check('changing it back clears the mark', JSON.stringify(rrun('state.A[0].source.edited')) === '["cap"]');
    const snapA = rrun('buildTradeSnapshot()');
    rrun("state.B = [Object.assign(emptyAsset(), { id: 502, type: 'Draft Pick', pick: '4th', timing: 'Current draft' })]; render();");
    const snap = rrun('buildTradeSnapshot()');
    check('snapshot keeps injury and source for the picked player', snap.user_team_assets[0].injury === '81' && snap.user_team_assets[0].source.roster_id === 11 && JSON.stringify(snap.user_team_assets[0].source.edited) === '["cap"]' && snap.cpu_team_assets[0].source === null);
    const injValue = rrun("totals('A').arr[0].value");
    const noInjValue = rrun("(() => { let x = state.A[0].injury; state.A[0].injury = ''; let v = totals('A').arr[0].value; state.A[0].injury = x; return v; })()");
    const shPrev = RLM.buildShadow({ A: rrun("totals('A').arr"), B: rrun("totals('B').arr") }, null);
    const shPrevNoInj = RLM.buildShadow({ A: rrun("totals('A').arr").map(x => Object.assign({}, x, { injury: '' })), B: rrun("totals('B').arr") }, null);
    check('Ruleset v5.3 (official) and the v5.2 shadow both use the injury rating', injValue < noInjValue && shPrev.ruleset === 'v5.2' && shPrev.assets.A[0] < shPrevNoInj.assets.A[0]);
    rrun("state.A[0].type = 'Draft Pick'; LeagueMode.markEdited(state.A[0]);");
    check('turning the row into a pick drops the source', rrun('state.A[0].source') === null);
    check('commissioner flag: Hand-edited (player: fields)', vm.runInContext('CommissionerArea', rw.ctx)._tradeFlags({ id: 'h1', verdict: 'FAIR', user_team_assets: [{ name: 'Jaylen Watson', source: { edited: ['ovr', 'cap'] } }], cpu_team_assets: [] }, []).includes('Hand-edited (Jaylen Watson: OVR, cap hit)'));
    void snapA;
  }

  // -------------------------------------------------------------------------
  // 11. Web v4.5 commissioner: Shadow (Ruleset v5.0 candidate)
  // -------------------------------------------------------------------------
  {
    const curveJson = JSON.parse(read('docs/roadmap/v5/data/contract-curve-2027-wk9.json'));
    const fixtures = JSON.parse(read('tests/fixtures/v5-worked-trades.json'));
    const f12 = fixtures.find(f => f.trade === 12), f19 = fixtures.find(f => f.trade === 19);
    const V5 = require('../valuation-v5.js');
    const asStored = list => list.map(a => Object.assign({ value: 1 }, a));
    const shadowOf = (f, rev) => Object.assign(V5.shadowResult({ A: f.A, B: f.B }, { curve: curveJson, curveId: 'curve-1', posture: f.posture }, 'v5.3', 'v4.4'), { revision: rev });
    const row = (o) => Object.assign({ reviewStatus: 'REVIEWED', currentRevision: 0, submittingControl: 'CPU', otherControl: 'USER', posture: null, call: null, callNote: null, calledBy: null, staleCall: null }, o);
    let shadowTrades = [
      row({ tradeId: 's-12', tradeNumber: 12, submittingTeam: 'DAL', otherTeam: 'PHI', userTeamAssets: asStored(f12.A), cpuTeamAssets: asStored(f12.B), userAdjustedValue: 46.75, cpuAdjustedValue: 40.94, verdict: 'FAIR', shadow: shadowOf(f12, 0) }),
      row({ tradeId: 's-19', tradeNumber: 19, submittingTeam: 'DEN', otherTeam: 'OMH', userTeamAssets: asStored(f19.A), cpuTeamAssets: asStored(f19.B), userAdjustedValue: 7.72, cpuAdjustedValue: 8.88, verdict: 'FAIR', posture: f19.posture, shadow: shadowOf(f19, 0) }),
      row({ tradeId: 's-20', tradeNumber: 20, submittingTeam: 'PHI', otherTeam: 'AZ', userTeamAssets: asStored(f12.B), cpuTeamAssets: asStored(f12.B), userAdjustedValue: 3, cpuAdjustedValue: 3, verdict: 'FAIR', shadow: null }),
      row({ tradeId: 's-21', tradeNumber: 21, submittingTeam: 'OMH', otherTeam: 'SEA', submittingControl: 'USER', otherControl: 'USER', userTeamAssets: asStored(f12.A), cpuTeamAssets: asStored(f12.B), userAdjustedValue: 46.75, cpuAdjustedValue: 40.94, verdict: 'FAIR', shadow: shadowOf(f12, 0) }),
      row({ tradeId: 's-15', tradeNumber: 15, currentRevision: 1, submittingTeam: 'SEA', otherTeam: 'SF', userTeamAssets: asStored(f12.A), cpuTeamAssets: asStored(f12.B), userAdjustedValue: 46.75, cpuAdjustedValue: 40.94, verdict: 'FAIR', shadow: shadowOf(f12, 0), staleCall: 'V5_RIGHT' }),
    ];
    // Older results: a v5.3 trade still compared with v4.4, with a call; its curve is the older of two.
    const old44 = Object.assign(V5.shadowResult({ A: f12.A, B: f12.B }, { curve: curveJson, curveId: 'curve-0' }, 'v4.4', 'v5.3'), { revision: 0 });
    shadowTrades.push(row({ tradeId: 's-30', tradeNumber: 30, rulesetVersion: 'v5.3', acceptedAt: '2026-12-30T00:00:00Z', submittingTeam: 'OMH', otherTeam: 'WAS', submittingControl: 'USER', otherControl: 'CPU', userTeamAssets: asStored(f12.A), cpuTeamAssets: asStored(f12.B), userAdjustedValue: 46.75, cpuAdjustedValue: 40.94, verdict: 'FAIR', shadow: old44, staleCall: 'V5_RIGHT' }));
    const scalls = [];
    const sstorage = Object.assign({}, kstorage, {
      commissionerShadow: async (t, id) => { scalls.push(['list', t, id]); return { ok: true, data: { ok: true, trades: shadowTrades }, error: null, status: 200 }; },
      leagueContractCurve: async name => { scalls.push(['curve', name]); return { ok: true, id: 'curve-1', curve: curveJson }; },
      leagueContractCurves: async name => { scalls.push(['curves', name]); return { ok: true, curves: [{ id: 'curve-0', fittedAt: '2026-11-29T16:10:08Z', curve: curveJson }, { id: 'curve-1', fittedAt: '2027-01-02T03:30:10Z', curve: curveJson }] }; },
      shadowCall: async args => { scalls.push(['call', args]); shadowTrades = shadowTrades.map(t => t.tradeId === args.tradeId ? Object.assign({}, t, { call: args.call, calledBy: args.commissionerName, callNote: args.note || null }) : t); return { ok: true, data: { ok: true, call: { call: args.call, revision: args.revision } }, error: null, status: 200 }; },
      shadowRecompute: async args => { scalls.push(['recompute', args]); shadowTrades = shadowTrades.map(t => t.tradeId === args.tradeId ? Object.assign({}, t, { shadow: Object.assign({}, args.shadow, { revision: args.revision }) }) : t); return { ok: true, data: { ok: true, shadow: { revision: args.revision, verdict: args.shadow.verdict } }, error: null, status: 200 }; },
    });
    const sw = makeWindow({ storage: sstorage });
    load(sw, PAGE);
    const sel = s => sw.document.querySelector(s);
    const SCA = vm.runInContext('CommissionerArea', sw.ctx);
    vm.runInContext("LeagueMode.state.mode = 'LEAGUE';", sw.ctx);
    sel('#leagueInput').value = 'Sample League';
    await sel('#leagueEntry').onsubmit({ preventDefault() {} });
    sel('#commPassword').value = 'right';
    loginReply = { ok: true, data: { ok: true, session }, error: null, status: 200 };
    await sel('#commLoginForm').onsubmit({ preventDefault() {} });
    const listHtml = () => sel('#commShadowList').innerHTML;

    check('shadow: list and curve loaded with the commissioner area', scalls.some(c => c[0] === 'list') && scalls.some(c => c[0] === 'curve' && c[1] === 'Sample League'));
    check('shadow: #12 shown (FAIR -> QUESTIONABLE), with what drove it', listHtml().includes('Trade #12') && listHtml().includes('v4.4 FAIR (official) → v5.3 QUESTIONABLE, 2.8% outside, favors DAL (shadow)') && listHtml().includes('What drove it:') && listHtml().includes('contract'));
    check('shadow: #19 shown: same verdict but the balance moved 2+ points', listHtml().includes('Trade #19') && listHtml().includes('v5.3 moves the balance') && listHtml().includes('toward OMH'));
    check('shadow: a trade with no result asks for a recompute', listHtml().includes('Trade #20') && listHtml().includes('no v5.3 result yet'));
    check('shadow: two human teams hidden by default', !listHtml().includes('Trade #21'));
    check('shadow: a corrected trade shows its stale call and asks for a recompute', listHtml().includes('Trade #15') && listHtml().includes('Earlier call (newer rules right) was for an earlier version of this trade or another comparison') && listHtml().includes('earlier version of this trade'));
    check('shadow: tally counts human-vs-CPU trades with a current result', sel('#commShadowTally').textContent.startsWith('Human-vs-CPU trades compared: 2. Different verdicts: 1 ·') && sel('#commShadowSummary').textContent === '1 disagreement');
    const info21 = SCA._shadowInfo(shadowTrades.find(t => t.tradeId === 's-21'));
    check('shadow: human-vs-human detected (not Gate D)', info21.twoHumans && !info21.humanCpu);
    sel('#commShadowHumans').checked = true; sel('#commShadowHumans').onchange();
    check('shadow: include two human teams', listHtml().includes('Trade #21') && listHtml().includes('not counted in the tally'));
    sel('#commShadowHumans').checked = false; sel('#commShadowHumans').onchange();

    sel('#commName').value = 'Commish';
    await SCA._shadowCall('s-12', 'V5_RIGHT');
    const cl = scalls.find(c => c[0] === 'call');
    check('shadow: call sends trade, revision, call and name; list reloads', cl && cl[1].tradeId === 's-12' && cl[1].revision === 0 && cl[1].call === 'V5_RIGHT' && cl[1].commissionerName === 'Commish' && listHtml().includes('Call: <b>v5.3 right</b> by Commish') && listHtml().includes('>v4.4 right</button>'));
    check('shadow: a v5.3 trade compared with v4.4 asks for a v5.2 result, and its old call is an earlier one', (h => h.includes('v5.3 FAIR (official) · no v5.2 result yet: recompute it') && !h.includes('What drove it') && h.includes('Earlier call (newer rules right)'))(listHtml().split('Trade #30')[1].split('Trade #')[0]));
    check('shadow: tally counts the call', sel('#commShadowTally').textContent.includes('newer rules right 1') && sel('#commShadowTally').textContent.includes('no call yet 0'));

    await SCA._recomputeOne('s-20');
    const rc = scalls.find(c => c[0] === 'recompute');
    check('shadow: recompute values the stored trade in the browser with the league curve', rc && rc[1].tradeId === 's-20' && rc[1].revision === 0 && rc[1].shadow.engine === 'v5.3' && rc[1].shadow.curve_id === 'curve-0');
    await SCA._recomputeMissing();
    const rcs = scalls.filter(c => c[0] === 'recompute');
    check('shadow: recompute all does the trades without a current result (the corrected one and the one compared with v4.4)', rcs.length === 3 && rcs[1][1].tradeId === 's-15' && rcs[1][1].revision === 1 && rcs[2][1].tradeId === 's-30');
    check('shadow: a v5.3 trade is compared with v5.2, on the curve it was judged with', rcs[2][1].shadow.ruleset === 'v5.2' && rcs[2][1].shadow.curve_id === 'curve-0' && !listHtml().includes('no v5.2 result yet'));
    check('shadow: what drove v5.2 to v5.3 can only be the top-pick price', rcs[2][1].shadow.drivers.every(d => d === 'topPicks') && old44.drivers.includes('contract'));
    check('shadow: worked trade #19 recomputes with its stored posture (FAIR)', V5.shadowResult({ A: f19.A, B: f19.B }, { curve: curveJson, posture: f19.posture }).verdict === 'FAIR');
    check('shadow: review queue flag "v5.3 differs" (commissioner only)', SCA._tradeFlags({ id: 's-12', verdict: 'FAIR' }, []).includes('v5.3 differs (QUESTIONABLE)') && !SCA._tradeFlags({ id: 's-19', verdict: 'FAIR' }, []).some(f => f.includes('differs')));
    const det = SCA._shadowDetails({ submittingTeam: 'DAL', otherTeam: 'OMH', rulesetVersion: 'v5.3', currentRevision: 0, userAdjustedValue: 10, cpuAdjustedValue: 20,
      userTeamAssets: [{ type: 'Draft Pick', pick: '4th', timing: 'Current draft', value: 8 }], cpuTeamAssets: [{ type: 'Player', name: 'X', pos: 'QB', ovr: 70, value: 20 }],
      shadow: { ruleset: 'v5.2', revision: 0, A: { adj: 9 }, B: { adj: 19 }, assets: { A: [7], B: [19] } } });
    check('gives: shadow table lists the submitting team\'s gives first, by giver', det.includes('<th>Given by</th>') && det.includes('>v5.2</th><th class="num">v5.3</th>') && det.indexOf('<td>DAL</td><td>X (QB 70)') < det.indexOf('<td>OMH</td><td>4th') && det.includes('DAL / OMH gives') && det.includes('19.00 / 9.00') && det.includes('20.00 / 10.00'));
    check('shadow: audit labels', vm.runInContext('CommissionerArea', sw.ctx) && read('commissioner.js').includes("SHADOW_CALL: 'Shadow call'"));
  }

  // -------------------------------------------------------------------------
  // 12. Web v5.0 Owner mode: sign-in return, league list, ruleset switch,
  //     Commissioner opened as the site owner
  // -------------------------------------------------------------------------
  {
    const OWN = 'B'.repeat(43);
    const ocalls = [];
    let leagues = [{ id: LEAGUE.id, name: 'Sample League', status: 'ACTIVE', officialRuleset: 'v5.3', teams: 32, humanTeams: 8, activeTrades: 5, unreviewed: 2, snallabotConnected: true, latestExport: '2026-11-29T12:00:00Z', latestExportComplete: true, passwordSet: true }];
    let checkReply = { ok: true, data: { ok: true, signedIn: true, login: 'owner-login', openSessions: 2 }, error: null, status: 200 };
    const ostorage = Object.assign({}, kstorage, {
      ownerAuthorizeUrl: back => 'https://auth.test/authorize?redirect_to=' + encodeURIComponent(back),
      ownerCall: async b => {
        ocalls.push(b);
        if (b.action === 'SIGN_IN') return b.access_token === 'gh-access' ? { ok: true, data: { ok: true, session: { token: OWN, login: 'owner-login' } }, error: null, status: 200 } : { ok: false, data: null, error: "This account isn't the site owner.", status: 403 };
        if (b.action === 'CHECK') return checkReply;
        if (b.action === 'LEAGUES') return { ok: true, data: { ok: true, leagues }, error: null, status: 200 };
        if (b.action === 'SET_RULESET') {
          if (b.confirm_name !== 'Sample League') return { ok: false, data: null, error: 'Type the league name exactly to confirm.', status: 400 };
          leagues = leagues.map(l => Object.assign({}, l, { officialRuleset: b.ruleset }));
          return { ok: true, data: { ok: true, league: { name: 'Sample League', officialRuleset: b.ruleset, changed: true } }, error: null, status: 200 };
        }
        if (b.action === 'OPEN_COMMISSIONER') return { ok: true, data: { ok: true, session: Object.assign({}, session, { owner: true }) }, error: null, status: 200 };
        if (b.action === 'SIGN_OUT_EVERYWHERE') return { ok: true, data: { ok: true, ended: 2 }, error: null, status: 200 };
        return { ok: false, data: null, error: 'unknown', status: 400 };
      },
    });
    const replaced = [];
    const owin = (hash, store = new Map()) => {
      const w = makeWindow({ storage: ostorage, localStore: store });
      Object.assign(w.ctx, {
        location: { hash, origin: 'https://site.test', pathname: '/calc/', search: '', assign: u => { w.assigned = u; } },
        history: { replaceState: (a, b, url) => replaced.push(url) },
        navigator: { userAgent: 'test-agent' },
        CSS: { escape: x => x },
        URLSearchParams,
      });
      load(w, [...PAGE, ['owner.js', read('owner.js')]]);
      return w;
    };

    // Coming back from GitHub with a token in the address
    let w = owin('#access_token=gh-access&token_type=bearer');
    const OM = vm.runInContext('OwnerMode', w.ctx);
    await OM.ready;
    const osel = s => w.document.querySelector(s);
    check('owner: the GitHub token is cleared from the address at once', replaced[0] === '/calc/');
    check('owner: sign-in sends the GitHub access token and stores only the owner token', ocalls[0].action === 'SIGN_IN' && ocalls[0].access_token === 'gh-access' && w.localStore.get('madden-owner-token') === OWN && ![...w.localStore.values()].includes('gh-access'));
    check('owner: signed in, Owner tab shown, league list painted', OM.signedIn() && osel('#ownerTab').hidden === false && osel('#ownerUnlocked').hidden === false
      && osel('#ownerLeagues').innerHTML.includes('Sample League') && osel('#ownerLeagues').innerHTML.includes('Ruleset v5.3') && osel('#ownerLeagues').innerHTML.includes('2 unreviewed'));
    check('owner: other open sessions shown', osel('#ownerSessionStatus').textContent.includes('1 other browser'));

    // Ruleset switch needs the typed name
    const form = (typed) => ({ dataset: { confirm: LEAGUE.id }, querySelector: q => (q === '[data-confirm-name]' ? { value: typed } : { disabled: false }) });
    check('owner: the switch offered is the ruleset before the latest', osel('#ownerLeagues').innerHTML.includes('Switch to v5.2') && !osel('#ownerLeagues').innerHTML.includes('v4.4'));
    OM._owner.confirm = { leagueId: LEAGUE.id, ruleset: 'v5.2' };
    await OM._switchRuleset(form('Wrong'));
    check('owner: ruleset switch refused without the right name', osel('#ownerLeaguesStatus').textContent.includes('Type the league name') && leagues[0].officialRuleset === 'v5.3');
    await OM._switchRuleset(form('Sample League'));
    const sent = ocalls.filter(c => c.action === 'SET_RULESET').pop();
    check('owner: ruleset switched with the owner token', sent.owner_token === OWN && sent.ruleset === 'v5.2' && osel('#ownerLeaguesStatus').textContent.includes('now uses Ruleset v5.2') && osel('#ownerLeagues').innerHTML.includes('Switch to v5.3'));

    // Commissioner opens without the password, as the site owner
    vm.runInContext("LeagueMode.state.mode = 'LEAGUE';", w.ctx);
    osel('#leagueInput').value = 'Sample League';
    await osel('#leagueEntry').onsubmit({ preventDefault() {} });
    const CA = vm.runInContext('CommissionerArea', w.ctx);
    await CA.show();
    const opened = ocalls.filter(c => c.action === 'OPEN_COMMISSIONER').pop();
    check('owner: Commissioner opens in the league with no password', opened && opened.league_id === LEAGUE.id && CA._area.session && CA._area.session.owner === true && osel('#commUnlocked').hidden === false);
    check('owner: acts as "Site owner" (name fixed)', osel('#commName').value === 'Site owner' && osel('#commName').readOnly === true && osel('#commSessionStatus').textContent.includes('as the site owner'));

    // Sign out everywhere ends the owner-opened commissioner session too
    await vm.runInContext("document.querySelector('#ownerSignOutAll').onclick()", w.ctx);
    check('owner: sign out everywhere forgets the token and closes the owner-opened Commissioner session',
      !w.localStore.has('madden-owner-token') && !OM.signedIn() && CA._area.session === null && osel('#ownerStatus').textContent.includes('2 sessions'));

    // A stored token that has ended is forgotten quietly
    checkReply = { ok: false, data: null, error: 'Owner sign-in required.', status: 401 };
    const w2 = owin('', new Map([['madden-owner-token', OWN]]));
    await vm.runInContext('OwnerMode', w2.ctx).ready;
    check('owner: an ended session (30 days without use) is forgotten', !w2.localStore.has('madden-owner-token') && !vm.runInContext('OwnerMode', w2.ctx).signedIn() && w2.document.querySelector('#ownerUnlocked').hidden === true);

    // Someone else signing in
    const w3 = owin('#access_token=someone-else');
    await vm.runInContext('OwnerMode', w3.ctx).ready;
    check('owner: a non-owner GitHub account is refused, nothing stored', !w3.localStore.has('madden-owner-token') && w3.document.querySelector('#ownerStatus').textContent === "This account isn't the site owner.");
    const w4 = owin('#error=access_denied&error_description=The+user+denied');
    await vm.runInContext('OwnerMode', w4.ctx).ready;
    check('owner: a cancelled GitHub sign-in says so', w4.document.querySelector('#ownerStatus').textContent.includes('The user denied'));
    vm.runInContext("document.querySelector('#ownerSignIn').onclick()", w4.ctx);
    check('owner: Sign in with GitHub goes to Supabase Auth and back to this page', w4.assigned === 'https://auth.test/authorize?redirect_to=' + encodeURIComponent('https://site.test/calc/'));
  }

  // -------------------------------------------------------------------------
  // 13. Web v5.0 Owner mode part 2 and feedback
  // -------------------------------------------------------------------------
  {
    const OWN = 'D'.repeat(43);
    const acts = [];
    let feedbackOn = false;
    const sent = [];
    let leagues = [{ id: LEAGUE.id, name: 'Sample League', status: 'ACTIVE', officialRuleset: 'v5.3', teams: 0, humanTeams: 0, activeTrades: 0, unreviewed: 0, snallabotConnected: true, latestExport: null, passwordSet: false }];
    const reply = (result) => ({ ok: true, data: { ok: true, result }, error: null, status: 200 });
    const pstorage = Object.assign({}, kstorage, {
      ownerAuthorizeUrl: () => 'x',
      siteFlags: async () => ({ ok: true, feedbackEnabled: feedbackOn, error: null }),
      submitFeedback: async args => { sent.push(args); return { ok: true, status: 'OK', error: null }; },
      ownerCall: async b => {
        if (b.action === 'CHECK') return { ok: true, data: { ok: true, signedIn: true, login: 'o', openSessions: 1 }, error: null, status: 200 };
        if (b.action === 'LEAGUES') return { ok: true, data: { ok: true, leagues }, error: null, status: 200 };
        acts.push(b);
        switch (b.action) {
          case 'SETTINGS': return reply({ feedback_enabled: feedbackOn, feedback_new: 2 });
          case 'CURVES': return reply({ curves: [{ id: 'c1', method: 'SEED', season: 2027, week: 9, players: 1698, fitted_at: '2026-11-28T00:00:00Z', fitted_by: 'Seed', is_current: true, curve: { shape: { L: -0.02317, U: 3.46316, k: 0.15105, m: 82.85135 } } }], exports: [{ season: 2027, week: 10 }] });
          case 'CREATE_LEAGUE': leagues = leagues.concat([{ id: 'new-league', name: b.args.name, status: 'ACTIVE', officialRuleset: 'v5.3', snallabotConnected: true }]); return reply({ league_name: b.args.name, import_secret: 'f'.repeat(48), league_id: 'new-league' });
          case 'SET_PASSWORD': return reply([{ league_name: 'Sample League', result: 'Password set.' }]);
          case 'ROTATE_SECRET': return b.args.confirm_name === 'Sample League' ? reply([{ league_name: 'Sample League', import_secret: 'a'.repeat(48) }]) : { ok: false, data: null, error: 'Type the league name exactly to confirm.', status: 400 };
          case 'SET_STATUS': return reply([{ league_name: 'Sample League', status: b.args.status }]);
          case 'REPLAY_PICKS': return reply([{ trade_number: 3, asset: 'x', pick: '2028 1st', result: 'moved' }]);
          case 'REFIT_CURVE': return reply({ curve_id: 'c2', season: b.args.season, week: b.args.week, players: 900, shape: { L: 0, U: 3.4, k: 0.15, m: 83 }, shape_fit: b.args.shape ? { rms: 0.1 } : null });
          case 'CURVE_CHECK': return reply([{ grp: 'QB|veteran', n_now: 60, n_fit: 61 }]);
          case 'AUDIT': return reply([{ occurred_at: '2026-11-29T10:00:00Z', league_name: 'Sample League', action: 'RULESET_CHANGED', actor_role: 'SITE_OWNER', administrator_name: 'Site owner', trade_number: null, reason: null, details: { from: 'v5.0', to: 'v4.4' } }]);
          case 'FEEDBACK_LIST': return reply([{ id: 'f1', created_at: '2026-11-29T10:00:00Z', league_name: 'Sample League', kind: 'IDEA', message: '<b>More</b> charts', name: 'Pat', page_version: 'v5.0', trade: null, status: 'NEW', owner_note: null }]);
          case 'FEEDBACK_SET': return reply({ id: b.args.feedback_id, status: b.args.status });
          case 'FEEDBACK_ENABLE': feedbackOn = b.args.enabled; return reply({ feedback_enabled: feedbackOn });
          default: return reply([]);
        }
      },
    });
    const w = makeWindow({ storage: pstorage, localStore: new Map([['madden-owner-token', OWN]]) });
    Object.assign(w.ctx, { location: { hash: '', origin: 'https://site.test', pathname: '/', search: '', assign() {} }, history: { replaceState() {} }, navigator: { userAgent: 'x' }, CSS: { escape: x => x }, URLSearchParams,
      crypto: { getRandomValues: a => a.fill(7) }, MADDEN_SUPABASE_CONFIG: { url: 'https://proj.supabase.co' } });
    load(w, [...PAGE, ['owner.js', read('owner.js')], ['feedback.js', read('feedback.js')]]);
    const OM = vm.runInContext('OwnerMode', w.ctx);
    const FB = vm.runInContext('FeedbackForm', w.ctx);
    await OM.ready; await FB.ready;
    const el = s => w.document.querySelector(s);
    const html = () => el('#ownerLeagues').innerHTML;

    check('feedback: ships off, the button says Coming soon and is disabled', el('#feedbackButton').disabled === true && el('#feedbackButton').textContent === 'Feedback · Coming soon');
    check('owner settings loaded with the league list (2 new feedback)', el('#ownerFeedbackCount').textContent === '2 new' && el('#ownerFeedbackToggle').textContent === 'Turn on');

    // Manage a league: setup checklist, curve
    await OM._toggleManage(LEAGUE.id);
    check('manage: setup checklist for a new league', html().includes('owner-checklist') && html().includes('Commissioner password set') && html().includes('First export received'));
    check('manage: current curve and the exports to refit from', html().includes('Current: <b>SEED</b> from 2027 week 9') && html().includes('2027 week 10') && html().includes('Fit the shape too'));
    await OM._leagueAction(LEAGUE.id, 'SET_PASSWORD', { password: 'short' });
    check('password: under 8 characters is caught before sending', !acts.some(a => a.action === 'SET_PASSWORD') && html().includes('8 to 200 characters'));
    await OM._leagueAction(LEAGUE.id, 'SET_PASSWORD', { password: 'a-long-password' });
    const pw = acts.find(a => a.action === 'SET_PASSWORD');
    check('password: sent with the owner token for that league', pw.owner_token === OWN && pw.league_id === LEAGUE.id && pw.args.password === 'a-long-password' && html().includes('Password set.'));

    // Risky action: typed name
    OM._startRisky(LEAGUE.id, 'ROTATE_SECRET');
    check('risky: asks for the league name first', html().includes('Type the league name to confirm') && html().includes('New import secret'));
    await OM._confirmRisky('Wrong');
    check('risky: the wrong name is refused', html().includes('Type the league name exactly'));
    OM._startRisky(LEAGUE.id, 'ROTATE_SECRET');
    await OM._confirmRisky('Sample League');
    check('rotate: the new Snallabot URL is shown once', html().includes('https://proj.supabase.co/functions/v1/snallabot-import/' + 'a'.repeat(48)) && html().includes("isn't shown again"));
    OM._startRisky(LEAGUE.id, 'SET_STATUS');
    await OM._confirmRisky('Sample League');
    check('archive: sends ARCHIVED with the typed name', acts.some(a => a.action === 'SET_STATUS' && a.args.status === 'ARCHIVED' && a.args.confirm_name === 'Sample League'));
    OM._startRisky(LEAGUE.id, 'REPLAY_PICKS');
    await OM._confirmRisky('Sample League');
    check('repair: result rows shown', html().includes('Replay pick trades') && html().includes('2028 1st') && html().includes('<th>trade number</th>'));

    // Contract curve
    await OM._checkCurve(LEAGUE.id, { season: 2027, week: 10 });
    check('curve: compare shows the group table', html().includes('QB|veteran'));
    await OM._refitCurve(LEAGUE.id, { season: 2027, week: 10, shape: true });
    const refit = acts.find(a => a.action === 'REFIT_CURVE');
    check('curve: refit with the shape too', refit.args.shape === true && refit.args.week === 10 && html().includes('shape L 0, U 3.4, k 0.15, m 83'));

    // New league
    await OM._createLeague('  Brand New League ');
    check('new league: created, Manage opens with its Snallabot URL', acts.some(a => a.action === 'CREATE_LEAGUE' && a.args.name === 'Brand New League')
      && OM._owner.manage === 'new-league' && html().includes('f'.repeat(48)) && el('#ownerNewStatus').textContent.includes('created'));

    // Oversight
    el('#ownerAuditAction').value = 'RULESET_CHANGED';
    await OM._loadAudit();
    check('audit: every league, filtered, shown with who did it', acts.some(a => a.action === 'AUDIT' && a.args.action === 'RULESET_CHANGED' && a.league_id === null)
      && el('#ownerAudit').innerHTML.includes('Site owner (site owner)') && el('#ownerAuditStatus').textContent.startsWith('1 event'));

    // Feedback inbox and the switch
    await OM._loadFeedback();
    check('feedback inbox: listed, escaped', el('#ownerFeedback').innerHTML.includes('&lt;b&gt;More&lt;/b&gt; charts') && el('#ownerFeedback').innerHTML.includes('Pat'));
    await OM._setFeedback('f1', 'DONE', 'Planned');
    check('feedback inbox: status and note saved', acts.some(a => a.action === 'FEEDBACK_SET' && a.args.status === 'DONE' && a.args.note === 'Planned'));
    await OM._toggleFeedback();
    await FB.ready;
    await new Promise(r => setTimeout(r, 0));
    check('feedback switched on: the calculator button works', feedbackOn === true && el('#feedbackButton').disabled === false && el('#feedbackButton').textContent === 'Feedback');

    // Sending feedback
    el('#feedbackKind').value = 'BUG';
    el('#feedbackMessage').value = '  The pick list is empty  ';
    el('#feedbackName').value = '';
    el('#feedbackTrade').checked = true;
    run(w, "state = { A: [Object.assign(emptyAsset(), { id: 1, type: 'Draft Pick', pick: '4th' })], B: [Object.assign(emptyAsset(), { id: 2, type: 'Draft Pick', pick: '5th' })] }; render();");
    await FB.send();
    check('feedback: sent trimmed, with the trade, page version and a browser ID', sent.length === 1 && sent[0].kind === 'BUG' && sent[0].message === 'The pick list is empty'
      && sent[0].name === null && sent[0].pageVersion === 'v5.5' && sent[0].trade && Array.isArray(sent[0].trade.user_team_assets) && /^[0-9a-f]{32}$/.test(sent[0].client));
    check('feedback: thanks shown, form closed', el('#status').textContent.startsWith('Thanks') && el('#feedbackForm').hidden === true);
    el('#feedbackMessage').value = '   ';
    await FB.send();
    check('feedback: an empty message is not sent', sent.length === 1 && el('#feedbackError').textContent.includes('1,000'));

    // Web v5.1: Practice mode sends to the site only; League mode offers the commissioner.
    FB.open();
    check('v5.1 feedback: Practice mode has no audience choice', el('#feedbackAudienceWrap').hidden === true && el('#feedbackWho').textContent === 'Only the site owner sees it.');
    vm.runInContext(`LeagueMode.state.mode = 'LEAGUE'; LeagueMode.state.entered = { id: '${LEAGUE.id}', name: 'Sample League', currentDraftYear: null, officialRuleset: 'v5.3' };`, w.ctx);
    FB.open();
    el('#feedbackAudience').value = 'LEAGUE';
    el('#feedbackAudience').onchange();
    check('v5.1 feedback: League mode offers the league\'s commissioner', el('#feedbackAudienceWrap').hidden === false && el('#feedbackWho').textContent.includes('commissioner of Sample League'));
    el('#feedbackMessage').value = 'Wrong pick owner';
    el('#feedbackTrade').checked = false;
    await FB.send();
    check('v5.1 feedback: sent to the commissioner, with the league', sent.length === 2 && sent[1].audience === 'LEAGUE' && sent[1].leagueName === 'Sample League' && el('#status').textContent.includes("league's commissioner"));
    FB.open();
    el('#feedbackAudience').value = 'SITE';
    el('#feedbackMessage').value = 'Site idea';
    await FB.send();
    check('v5.1 feedback: or to the site', sent.length === 3 && sent[2].audience === 'SITE' && el('#status').textContent.includes('site owner'));
    vm.runInContext("LeagueMode.state.mode = 'PRACTICE'; LeagueMode.state.entered = null;", w.ctx);

    // Web v5.1: the Owner league list shows the stale warning, draft year and Shadow tally.
    leagues = [Object.assign({}, leagues[0], { latestExport: '2026-11-26T10:00:00Z', currentDraftYear: 2029,
      exportStatus: { connected: true, stale: true, incomplete: false, hours_since: 80, stale_hours: 72, newest_complete_at: '2026-11-26T10:00:00Z' },
      shadowTally: { compared: 6, differ: 2, v5_right: 1, v44_right: 0, neither: 0, waiting: 1 } })];
    await OM._loadLeagues();
    check('v5.1 owner: stale warning, current draft and the Shadow tally on the league card', html().includes('⚠ No complete export for 80 hours') && html().includes('Current draft 2029')
      && html().includes('Shadow: 6 compared, 2 different: newer rules right 1 · older rules right 0 · neither 0 · 1 waiting for a call'));
    if (OM._owner.manage !== LEAGUE.id) await OM._toggleManage(LEAGUE.id);
    check('v5.1 owner: Manage has the export-warning hours', OM._owner.manage === LEAGUE.id && html().includes('data-form="SET_STALE_HOURS"') && html().includes('value="72"'));
    await OM._leagueAction(LEAGUE.id, 'SET_STALE_HOURS', { hours: 96 });
    check('v5.1 owner: export warning hours sent for that league', acts.some(a => a.action === 'SET_STALE_HOURS' && a.league_id === LEAGUE.id && a.args.hours === 96));
  }

  // -------------------------------------------------------------------------
  // 14. Web v5.1: rollover notice, export alert, league feedback, members'
  //     Draft picks, pick origins in Trade History
  // -------------------------------------------------------------------------
  {
    const fcalls = [];
    let fbList = [{ id: 'fb-1', createdAt: '2026-11-30T10:00:00Z', kind: 'BUG', message: '<i>Pick</i> wrong', name: 'Pat', trade: { A: [] }, status: 'NEW', note: null, markedBy: null, markedAt: null }];
    const vstorage = Object.assign({}, kstorage, {
      commissionerPicks: async () => ({ ok: true, error: null, status: 200, data: { ok: true, currentDraftYear: 2029, rolloverDue: false, latestSeason: 2029, picks: [],
        lastRollover: { draft_year: 2028, new_current_draft_year: 2029, occurred_at: '2026-11-30T12:00:00Z', automatic: true, export_received_at: '2026-11-30T11:50:00Z', by: 'Automatic (export)' },
        exportStatus: { connected: true, stale: true, incomplete: false, hours_since: 80, stale_hours: 72, newest_complete_at: '2026-11-27T04:00:00Z' } } }),
      commissionerFeedback: async (t, id) => { fcalls.push(['list', t, id]); return { ok: true, data: { ok: true, feedback: fbList }, error: null, status: 200 }; },
      markFeedback: async args => { fcalls.push(['mark', args]); return { ok: true, data: { ok: true, feedback: { id: args.feedbackId, status: args.status } }, error: null, status: 200 }; },
    });
    const vw = makeWindow({ storage: vstorage });
    load(vw, PAGE);
    const vel = s => vw.document.querySelector(s);
    const VCA = vm.runInContext('CommissionerArea', vw.ctx);
    vm.runInContext("LeagueMode.state.mode = 'LEAGUE';", vw.ctx);
    vel('#leagueInput').value = 'Sample League';
    await vel('#leagueEntry').onsubmit({ preventDefault() {} });
    vel('#commPassword').value = 'right';
    loginReply = { ok: true, data: { ok: true, session }, error: null, status: 200 };
    await vel('#commLoginForm').onsubmit({ preventDefault() {} });
    check('v5.1 commissioner: automatic rollover notice in Draft picks', vel('#commPickNotice').hidden === false && vel('#commPickNotice').textContent.startsWith('Draft 2028 completed automatically from the export of') && vel('#commPickNotice').textContent.includes('The current draft is now 2029'));
    check('v5.1 commissioner: stale-export alert at the top', vel('#commExportAlert').hidden === false && vel('#commExportAlert').textContent.includes('No complete Snallabot export for 80 hours') && vel('#commExportAlert').textContent.includes('manual export'));
    check('v5.1 commissioner: alert wording for an incomplete export, none yet, and a fresh one',
      VCA._exportAlertText({ connected: true, incomplete: true }).includes('arrived incomplete') && VCA._exportAlertText({ connected: true, stale: true, newest_complete_at: null }).startsWith('No complete Snallabot export yet')
      && VCA._exportAlertText({ connected: true, stale: false }) === '' && VCA._exportAlertText({ connected: false, stale: true }) === '');
    check('v5.1 commissioner: a manual Draft complete reads as such; an older rollover shows nothing',
      VCA._rolloverNotice({ currentDraftYear: 2029, lastRollover: { draft_year: 2028, new_current_draft_year: 2029, automatic: false, by: 'Commish', occurred_at: '2026-11-30T12:00:00Z' } }).startsWith('Draft 2028 marked complete by Commish on')
      && VCA._rolloverNotice({ currentDraftYear: 2030, lastRollover: { draft_year: 2028, new_current_draft_year: 2029, automatic: true } }) === '');
    check('v5.1 commissioner: league feedback listed for the session league, escaped', fcalls[0] && fcalls[0][0] === 'list' && fcalls[0][2] === LEAGUE.id
      && vel('#commFeedbackList').innerHTML.includes('&lt;i&gt;Pick&lt;/i&gt; wrong') && vel('#commFeedbackList').innerHTML.includes('from Pat') && vel('#commFeedbackSummary').textContent === '1 new · 1 in all');
    vel('#commName').value = '';
    await VCA._markFeedback('fb-1', 'DONE');
    check('v5.1 commissioner: marking feedback needs a name', !fcalls.some(c => c[0] === 'mark') && vel('#commFeedbackStatus').textContent.includes('Add your name'));
    vel('#commName').value = 'Commish';
    vel('[data-feedback-note="fb-1"]').value = ' Fixed it ';
    await VCA._markFeedback('fb-1', 'DONE');
    const mk = fcalls.find(c => c[0] === 'mark');
    check('v5.1 commissioner: feedback marked Done with the note and name', mk && mk[1].feedbackId === 'fb-1' && mk[1].status === 'DONE' && mk[1].note === 'Fixed it' && mk[1].commissionerName === 'Commish'
      && vel('#commFeedbackSummary').textContent === '0 new · 1 in all' && vel('#commFeedbackList').innerHTML.includes('Done · Commish: Fixed it'));

    // Members' Draft picks: the two chosen teams, from the pick choices.
    const LMV = vm.runInContext('LeagueMode', vw.ctx);
    vm.runInContext(`LeagueMode.state.entered.currentDraftYear = 2029; LeagueMode.state.teamA = '${DAL}'; LeagueMode.state.teamB = '${OMH}'; LeagueMode.state.correctionTradeId = null;
      LeagueMode.state.picks = { key: 'k', loading: false, error: '', rows: [
        { pick_id: 'p1', draft_year: 2029, round: 1, original_team_id: '${DAL}', original_abbreviation: 'DAL', owner_team_id: '${DAL}' },
        { pick_id: 'p2', draft_year: 2029, round: 2, original_team_id: '${OMH}', original_abbreviation: 'OMH', owner_team_id: '${DAL}' },
        { pick_id: 'p3', draft_year: 2030, round: 3, original_team_id: '${OMH}', original_abbreviation: 'OMH', owner_team_id: '${OMH}' } ] };`, vw.ctx);
    LMV.paintPicks();
    const lp = vel('#leaguePicks');
    check("v5.1 members' picks: shown for the two teams, own and via", lp.hidden === false && vel('#leaguePicksGrid').innerHTML.includes('2029: 1st, 2nd via OMH') && vel('#leaguePicksGrid').innerHTML.includes('2030: 3rd') && LMV.picksByTeam(DAL).length === 1);
    vm.runInContext("LeagueMode.state.correctionTradeId = 'trade-1';", vw.ctx);
    LMV.paintPicks();
    check("v5.1 members' picks: hidden while correcting", vel('#leaguePicks').hidden === true);
    vm.runInContext("LeagueMode.state.correctionTradeId = null; LeagueMode.state.entered.currentDraftYear = null;", vw.ctx);
    LMV.paintPicks();
    check("v5.1 members' picks: hidden when the league doesn't track picks", vel('#leaguePicks').hidden === true);

    // Trade History: where a tracked pick came from.
    const lbl = a => vm.runInContext(`historyPickLabel(${JSON.stringify(a)})`, vw.ctx);
    check('v5.1 history: a tracked pick names its original team', lbl({ pick: 'Mid 2nd', timing: 'Next year', pick_origin: { year: 2029, round: 2, original: 'KC', own: false } }) === "Mid 2nd (2029, KC's pick)"
      && lbl({ pick: '2nd', timing: 'Current draft', pick_number: 14, pick_origin: { year: 2028, original: 'DAL', own: true } }) === "Round 2 Pick 46 (2028, DAL's pick)"
      && lbl({ pick: 'Late 3rd', timing: 'Next year' }) === 'Late 3rd');
  }

  // -------------------------------------------------------------------------
  // Required roles, the commissioner's role flag and the Fair Trades lessons
  // (2026-12-26)
  // -------------------------------------------------------------------------
  {
    const fw = makeWindow({ storage });
    load(fw, PAGE);
    const fel = q => fw.document.querySelector(q);
    const frun = code => vm.runInContext(code, fw.ctx);
    const P1 = extra => `Object.assign(emptyAsset(), { type: 'Player', name: 'Vet', pos: 'WR', ovr: '82', age: '27', dev: 'Normal' }, ${JSON.stringify(extra || {})})`;
    const PK = "Object.assign(emptyAsset(), { type: 'Draft Pick', pick: '1.28', timing: 'Current draft', pick_number: '28' })";
    const boxA = () => fel('.side[data-side="A"]').querySelector('.assets').innerHTML;

    frun(`state = { A: [${P1()}], B: [${PK}] }; render();`);
    check('roles: no verdict while a player has no roles', fel('#verdict').textContent === 'SET ROLES' && fel('#gap').textContent === 'Choose both roles for Vet' && fel('#vbox').className === 'verdict set-roles');
    check('roles: Trade Analysis gives no score or correction either', /Choose both roles for every player/.test(fel('#primary').innerHTML) && (fel('#reads').innerHTML.match(/Set the roles first\./g) || []).length === 2);
    check('roles: both fields are marked on the card', (boxA().match(/class="role-needed"/g) || []).length === 2 && boxA().includes('set roles'));
    frun("state.A[0].current = 'Starter'; render();");
    check('roles: one of two is not enough', fel('#verdict').textContent === 'SET ROLES' && (boxA().match(/class="role-needed"/g) || []).length === 1);
    frun("state.A[0].projected = 'Backup'; render();");
    check('roles: both set, the verdict shows', ['FAIR', 'QUESTIONABLE', 'UNFAIR', 'LEAGUE-BREAKING'].includes(fel('#verdict').textContent) && !boxA().includes('role-needed'));
    frun(`state = { A: [${PK}], B: [${PK}] }; render();`);
    check('roles: a trade of picks needs none', fel('#verdict').textContent === 'FAIR');
    frun(`state = { A: [${P1()}], B: [] }; render();`);
    check('roles: one empty side still says ADD ASSETS', fel('#verdict').textContent === 'ADD ASSETS');
    frun(`state = { A: [${P1()}, ${P1()}], B: [${P1()}] }; render();`);
    check('roles: three or more are counted, not listed', fel('#gap').textContent === '3 players still need both roles');

    // A redraw nobody asked for (a roster arriving) keeps the open card open.
    const cardEl = fakeElement('.asset');
    cardEl.dataset = { id: '4242' };
    fw.document.elements.set('.asset.open', cardEl);
    frun('render();');
    check('redraw: the open card is opened again', fel('.asset[data-id="4242"]').classList.contains('open'));
    fw.document.elements.delete('.asset.open');

    // The same rule in League mode: Submit stays off, and the form will not open.
    frun("LeagueMode.state.mode = 'LEAGUE'; LeagueMode.state.entered = " + JSON.stringify({ ...LEAGUE, officialRuleset: 'v5.3' }) + "; LeagueMode.state.teams = " + JSON.stringify(TEAMS) + `; LeagueMode.state.teamA = '${TEAMS[0].team_id}'; LeagueMode.state.teamB = '${TEAMS[1].team_id}';`);
    frun(`state = { A: [${P1()}], B: [${PK}] }; render(); document.querySelector('#acceptConfirm').hidden = true; openAcceptConfirmation();`);
    check('roles: League submit is off and says why', fel('#acceptTrade').disabled === true && fel('#acceptConfirm').hidden === true && fel('#status').textContent === 'Choose both roles for Vet.');
    const sentBefore = calls.filter(c => c[0] === 'submit').length;
    await frun("logAcceptedTrade('Sam', '')");
    check('roles: nothing is sent without them', calls.filter(c => c[0] === 'submit').length === sentBefore);
    frun("state.A[0].current = 'Backup'; state.A[0].projected = 'Backup'; render();");
    check('roles: League submit is on once they are set', fel('#acceptTrade').disabled === false);

    // A trade logged before this rule can still be corrected with blank roles.
    frun(`window.__area = CommissionerArea; window.CommissionerArea = Object.assign({}, __area, { isCorrecting: () => true }); state = { A: [${P1()}], B: [${PK}] }; render();`);
    check('roles: a correction still shows a verdict with blank roles', fel('#verdict').textContent !== 'SET ROLES' && !boxA().includes('role-needed'));
    frun('window.CommissionerArea = __area;');

    // Commissioner flag.
    const T = frun('CommissionerArea')._tradeFlags;
    const starter = (name, projected = 'Starter') => ({ type: 'Player', name, pos: 'CB', ovr: '76', current: 'Starter', projected });
    const flag = list => T({ id: 'r1', verdict: 'FAIR', submitting_team: 'Dallas Cowboys', other_team: 'Omaha', ...list }, []).filter(f => f.startsWith('Check these roles'));
    check('role flag: three starters for the team receiving them', flag({ user_team_assets: ['A', 'B', 'C'].map(n => starter(n)), cpu_team_assets: [starter('Star')] }).join() === 'Check these roles: A, B, C all marked as starters for Dallas Cowboys');
    check('role flag: the other side is checked too', flag({ user_team_assets: [starter('Star')], cpu_team_assets: ['A', 'B', 'C', 'D'].map(n => starter(n)) }).join() === 'Check these roles: A, B, C, D all marked as starters for Omaha');
    check('role flag: two starters, backups and picks do not count', flag({ user_team_assets: [starter('A'), starter('B'), starter('C', 'Backup'), { type: 'Draft Pick', pick: '4th' }], cpu_team_assets: [starter('Star')] }).length === 0);
    check('role flag: a player without a name is described', flag({ user_team_assets: [starter('A'), starter('B'), starter('')], cpu_team_assets: [] })[0].includes('76 OVR CB'));

    // Lessons: what the tab says must be what the engine says.
    frun("LeagueMode.state.mode = 'PRACTICE'; state = { A: [], B: [] }; render();");
    const FT = frun('FairTrades');
    const shownVerdict = () => fel('#verdict').textContent;
    for (const l of FT.LESSONS) {
      FT.start(l.id);
      const bad = shownVerdict();
      const kept = fel('#lessonHint').textContent === l.hint;
      const listed = fel('#lessonList').innerHTML.includes(`<strong class="lesson-verdict ${l.verdict.toLowerCase()}">${l.verdict}</strong>`);
      FT.showAnswer();
      check(`lesson "${l.id}": bad offer ${l.verdict}, fair offer FAIR`, bad === l.verdict && kept && listed && shownVerdict() === 'FAIR' && fel('#lessonBar').hidden === false, `${bad} -> ${shownVerdict()}`);
    }
    FT.start('even');
    frun("state.B.push(Object.assign(emptyAsset(), { type: 'Draft Pick', pick: '5th', timing: 'Current draft', pick_number: '16' })); render();");
    check('lesson: fixing it yourself says so', fel('#lessonHint').textContent === "That's FAIR. Nice work." && fel('#lessonBar').classList.contains('solved'));
    frun("FairTrades.start('even'); state.A[0].ovr = '79'; state.B = [Object.assign(emptyAsset(), state.A[0], { id: 9999 })]; render();");
    check('lesson: changing the player you want is not a fix', shownVerdict() === 'FAIR' && fel('#lessonHint').textContent.includes('different deal') && !fel('#lessonBar').classList.contains('solved'), fel('#lessonHint').textContent);
    FT.end();
    check('lesson: ending it clears the trade and the bar', fel('#lessonBar').hidden === true && frun('state.A.length + state.B.length') === 0 && FT.state.active === null);

    // A lesson trade never reaches a league.
    FT.start('quantity');
    frun("LeagueMode.league();");
    check('lesson: switching to League clears it, so it cannot be submitted', frun('state.A.length + state.B.length') === 0 && FT.state.active === null && fel('#acceptTrade').disabled === true);
    FT.start('quantity');
    check('lesson: started from League, it runs in Practice', frun('LeagueMode.isLeague()') === false && shownVerdict() === 'LEAGUE-BREAKING');
    FT.end();
    check('lesson: ending it goes back to League', frun('LeagueMode.isLeague()') === true && frun('state.A.length') === 0);

    // Try it asks before replacing a trade in progress.
    frun(`LeagueMode.practice(); state = { A: [${PK}], B: [] }; render();`);
    const btn = { dataset: { lesson: 'overpay' }, textContent: 'Try it' };
    FT.tryIt(btn);
    check('Try it: asks before replacing your trade', btn.textContent === 'Replace your current trade?' && FT.state.active === null && frun('state.A.length') === 1);
    FT.tryIt(btn);
    check('Try it: the second click replaces it', btn.textContent === 'Try it' && FT.state.active === 'overpay');
    FT.end();
    frun(`window.CommissionerArea = Object.assign({}, __area, { isCorrecting: () => true }); state = { A: [${PK}], B: [${PK}] };`);
    FT.tryIt(btn);
    check('Try it: refused during a correction', FT.state.active === null && fel('#lessonStatus').textContent.includes('Finish or cancel the correction') && frun('state.A.length') === 1);
    frun('window.CommissionerArea = __area;');

    // Pick a player: the page's own list, searched by any words in the label.
    const pm = (label, text) => frun(`pickerMatches(${JSON.stringify(label)}, ${JSON.stringify(text)})`);
    check('picker search: last name, position and OVR, any order or case', pm('Derek Stingley Jr · CB 94', 'stingley') && pm('Derek Stingley Jr · CB 94', 'CB 94') && pm('Derek Stingley Jr · CB 94', 'jr derek') && !pm('Derek Stingley Jr · CB 94', 'safety'));
    check('picker search: accents, apostrophes and periods are ignored', pm("D'Andre Müller Jr. · WR 88 · IR", 'dandre muller') && pm("D'Andre Müller Jr. · WR 88 · IR", "d'andre") && pm('A.J. Brown · WR 90', 'aj brown') && pm('Anyone · QB 70', ''));
    check('picker: no browser datalist (it did not report a choice everywhere)', !uiSrc.includes('<datalist') && uiSrc.includes('class="picker-option"'));

    // One card: opening, clicking, Enter, and leaving the box.
    {
      const mk = label => ({ dataset: { pick: label }, hidden: false, offsetTop: 0, attrs: {}, setAttribute(k, v) { this.attrs[k] = v; } });
      const opts = ['Al Ace · QB 90', 'Bo Ball · WR 80', 'Bo Bell · CB 70'].map(mk);
      const input = { value: '', isConnected: true, attrs: {}, setAttribute(k, v) { this.attrs[k] = v; }, blur() {} };
      const list = { hidden: true, scrollTop: 0, offsetTop: 0, clientHeight: 100 };
      const none = { hidden: true };
      fw.ctx.__box = { querySelector: q => q === 'input' ? input : q === '.picker-list' ? list : none, querySelectorAll: () => opts, closest: () => ({ dataset: { side: 'B', id: '1' } }) };
      fw.ctx.__chosen = [];
      fw.ctx.setTimeout = setTimeout;
      frun("window.__LM = LeagueMode; window.LeagueMode = Object.assign({}, __LM, { applyPick: (side, a, label) => { __chosen.push(side + '|' + label); a.name = label; return true; } }); state = { A: [], B: [Object.assign(emptyAsset(), { id: 1 })] }; bindPicker(__box);");
      const key = k => input.onkeydown({ key: k, preventDefault() {} });
      input.onfocus();
      check('picker: opens on focus with every player', !list.hidden && opts.every(o => !o.hidden));
      input.value = 'bo'; input.oninput();
      check('picker: typing narrows the list', opts.map(o => o.hidden).join() === 'true,false,false');
      key('ArrowDown'); key('Enter');
      check('picker: arrows and Enter choose', fw.ctx.__chosen.join() === 'B|Bo Bell · CB 70');
      frun('bindPicker(__box);');
      opts[1].onclick();
      check('picker: clicking a player chooses him', fw.ctx.__chosen.at(-1) === 'B|Bo Ball · WR 80');
      frun('bindPicker(__box);');
      input.value = 'ace'; input.onfocus(); input.onblur();
      await new Promise(r => setTimeout(r, 5));
      check('picker: leaving the box fills a name that fits one player', fw.ctx.__chosen.at(-1) === 'B|Al Ace · QB 90' && list.hidden);
      frun('bindPicker(__box);');
      const n = fw.ctx.__chosen.length;
      input.value = 'bo'; input.onfocus(); input.onblur();
      await new Promise(r => setTimeout(r, 5));
      check('picker: a name that fits several is left as typed', fw.ctx.__chosen.length === n && input.value === 'bo');
      input.value = 'zzz'; input.onfocus();
      check('picker: says so when nobody matches', none.hidden === false);
      frun('window.LeagueMode = __LM;');
    }

    // Both teams chosen: their rosters load before any card is opened.
    const asked = [];
    const rw2 = makeWindow({ storage: { ...storage, leagueRosterPlayers: async (n, id) => { asked.push(id); return { ok: true, players: [] }; } } });
    load(rw2, PAGE);
    vm.runInContext("LeagueMode.state.mode = 'LEAGUE';", rw2.ctx);
    rw2.document.querySelector('#leagueInput').value = 'Sample League';
    await rw2.document.querySelector('#leagueEntry').onsubmit({ preventDefault() {} });
    for (const [id, t] of [['#teamA', TEAMS[0]], ['#teamB', TEAMS[1]]]) { const s2 = rw2.document.querySelector(id); s2.value = t.team_id; s2.onchange(); }
    check('picker: both rosters are fetched once both teams are chosen', asked.slice().sort().join() === [TEAMS[0].team_id, TEAMS[1].team_id].sort().join(), asked.join());

    // The export in use, under the league name.
    {
      const line = x => vm.runInContext(`LeagueMode.exportLine(${JSON.stringify(x)})`, rw2.ctx);
      const at = '2026-12-28T18:00:00Z';
      check('export line: offseason, season and preseason', line({ season: 2027, stage_index: 2, week: 4, received_at: at }) === 'Rosters: 2027 offseason, week 4 · received Dec 28'
        && line({ season: 2027, stage_index: 1, week: 9, received_at: at }).startsWith('Rosters: 2027 season, week 9')
        && line({ season: 2028, stage_index: 0, week: 1, received_at: at }).startsWith('Rosters: 2028 preseason, week 1'));
      check('export line: nothing without an export, and no date without one', line(null) === '' && line({ season: null }) === '' && line({ season: 2027, stage_index: 2, week: 4, received_at: 'x' }) === 'Rosters: 2027 offseason, week 4');

      let week = 4, calls = 0;
      const rows = () => TEAMS.map(t => ({ team_id: t.team_id, wins: 9, losses: 8, ties: 0, season: 2027, stage_index: 2, week, received_at: at, is_current: true, last_season: true, record_season: 2027 }));
      let rosterCalls = 0;
      const ew = makeWindow({ storage: { ...storage, leagueRosterPlayers: async () => { rosterCalls++; return { ok: true, players: [] }; }, leaguePostureInputs: async () => { calls++; return { ok: true, rows: rows() }; } } });
      load(ew, PAGE);
      const el = ew.document.querySelector('#leagueExport');
      const tick = () => new Promise(r => setTimeout(r, 5));
      vm.runInContext("LeagueMode.state.mode = 'LEAGUE';", ew.ctx);
      ew.document.querySelector('#leagueInput').value = 'Sample League';
      await ew.document.querySelector('#leagueEntry').onsubmit({ preventDefault() {} });
      await tick();
      check('export line: shown on entering the league, before teams are chosen', el.textContent.startsWith('Rosters: 2027 offseason, week 4') && el.hidden === false && calls === 1, el.textContent);
      for (const [id, t] of [['#teamA', TEAMS[0]], ['#teamB', TEAMS[1]]]) { const s3 = ew.document.querySelector(id); s3.value = t.team_id; s3.onchange(); }
      await tick();
      check('export line: choosing teams does not load the records twice', calls === 1, String(calls));
      week = 5; const before = rosterCalls;
      vm.runInContext('LeagueMode.reloadExport();', ew.ctx);
      await tick();
      check('export line: marking another export current updates it and the rosters', el.textContent.includes('week 5') && calls === 2 && rosterCalls === before + 2, `${el.textContent} ${calls} ${rosterCalls}`);
      vm.runInContext("LeagueMode.setCorrectionPosture({ posture: { as_of: { season: 2027, stage_index: 1, week: 9 }, teams: [{ side: 'A', wins: 1, losses: 1 }] } }); LeagueMode.practice(); LeagueMode.league();", ew.ctx);
      check('export line: a correction keeps the current export, not the trade\'s week', el.textContent.includes('week 5'), el.textContent);
      vm.runInContext('LeagueMode.setCorrectionPosture(null); LeagueMode.practice();', ew.ctx);
      check('export line: hidden in Practice', el.hidden === true && el.textContent === '');
      check('Commissioner: Mark current refreshes the page', read('commissioner.js').includes('LeagueMode.reloadExport()'));
    }

    const page = read('index.html');
    const panel = page.slice(page.indexOf('<section id="fair"'), page.indexOf('<section id="rules"'));
    check('How to Use: assets go under the team that gives them (the old line was backwards)', !page.includes('side sending them instead of receiving') && page.includes('Put it under the team that gives it up.'));
    check('Fair Trades tab, and its script loads after the calculator', page.includes('data-tab="fair">Fair Trades') && panel.includes('id="lessonList"') && page.indexOf('fair-trades.js') > page.indexOf('calculator-ui.js'));
    check('every local file has the same cache tag', new Set([...page.matchAll(/\?v=([\d.]+)/g)].map(m => m[1])).size === 1);
  }

  // -------------------------------------------------------------------------
  // League rules (Web v5.5). tests/web-v5.5-db.test.py checks the same cases in
  // the database, which decides.
  // -------------------------------------------------------------------------
  {
    const USER2 = { team_id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', abbreviation: 'KC', city_name: 'Kansas City', nickname: 'Chiefs', division: 'AFC West', controlled_by: 'USER' };
    const cap = { team_id: TEAMS[0].team_id, side: 'DEFENSE', roster_id: 102, first_name: 'Roquan', last_name: 'Smith', position: 'LB', ovr: 91, years_left: 1, on_team: true };
    const rw = current();
    rw.ctx.__teams = TEAMS.concat(USER2); rw.ctx.__league = LEAGUE; rw.ctx.__cap = cap;
    const set = (captains, verdicts, a = TEAMS[0].team_id, b = TEAMS[1].team_id) => run(rw, `Object.assign(LeagueMode.state, { mode: 'LEAGUE', entered: __league, teams: __teams, teamA: '${a}', teamB: '${b}', rules: { leagueId: __league.id, loading: false, data: { captains: ${captains}, verdicts: ${verdicts}, captain_list: [__cap] } } });`);
    const rule = (v, favored, sides) => { rw.ctx.__s = sides || { A: [], B: [] }; rw.ctx.__v = { v, favored, mode: 'DIRECTIONAL' }; const r = run(rw, 'LeagueMode.ruleCheck(__s, __v)'); return r ? `${r.status},${r.code}` : null; };
    set(false, false);
    check('league rules off: no result', rule('UNFAIR', 'A') === null);
    set(false, true);
    check('league rules: FAIR allowed', rule('FAIR', null) === 'ALLOWED,FAIR');
    check('league rules: QUESTIONABLE for the user team needs a vote', rule('QUESTIONABLE', 'A') === 'VOTE,FAVORS_USER');
    check('league rules: QUESTIONABLE for the CPU team is an overpay', rule('QUESTIONABLE', 'B') === 'ALLOWED,OVERPAY');
    check('league rules: UNFAIR and LEAGUE-BREAKING blocked either way', ['UNFAIR', 'LEAGUE-BREAKING'].every(v => ['A', 'B'].every(f => rule(v, f) === 'BLOCKED,VERDICT')));
    set(false, true, TEAMS[1].team_id, TEAMS[0].team_id);
    check('league rules: the same with the CPU team on the left', rule('QUESTIONABLE', 'B') === 'VOTE,FAVORS_USER' && rule('QUESTIONABLE', 'A') === 'ALLOWED,OVERPAY');
    set(true, true, TEAMS[0].team_id, USER2.team_id);
    check('league rules: two user teams always allowed', rule('LEAGUE-BREAKING', 'A') === 'ALLOWED,USER_TRADE');
    const p = o => ({ type: 'Player', name: '', pos: 'LB', ovr: '91', ...o });
    const gives = o => ({ A: [], B: [p(o)] });
    check('league rules: a captain is blocked between two user teams', rule('FAIR', null, gives({ name: 'Roquan Smith' })) === 'BLOCKED,CAPTAIN');
    set(true, false);
    check('league rules: a captain picked from the list', rule('FAIR', null, gives({ name: 'X', source: { roster_id: 102, edited: ['name'] } })) === 'BLOCKED,CAPTAIN');
    check('league rules: a captain typed by hand', ['roquan smith', 'Smith', 'R. Smith', 'Roquon Smith', 'Roquan Smith Jr.', ''].every(name => rule('FAIR', null, gives({ name })) === 'BLOCKED,CAPTAIN'));
    check('league rules: other players are fine', ['Tyler Smith', 'Rashad Jones'].every(name => rule('UNFAIR', 'A', gives({ name })) === 'ALLOWED,null') && rule('FAIR', null, gives({ name: '', ovr: '80' })) === 'ALLOWED,null'
      && rule('FAIR', null, gives({ name: 'Tyler Smith', source: { roster_id: 103, edited: [] } })) === 'ALLOWED,null');
    check('league rules: only the team giving him up counts', rule('FAIR', null, { A: [p({ name: 'Roquan Smith' })], B: [] }) === 'ALLOWED,null');
    set(true, true);
    setTrade(rw, roled(scenarios[0]));
    run(rw, "LeagueMode.state.mode = 'PRACTICE'; render();");
    check('league rules: hidden in Practice', rw.document.querySelector('#ruleNotice').hidden === true);
    check('league rules never change the stored evaluation', !/rule_status|captain/i.test(JSON.stringify(run(rw, 'buildTradeSnapshot()'))));
    const page5 = read('index.html');
    check('league rules: explained on How to Use and Rules, with a Commissioner panel', page5.includes('id="leaguerules"') && page5.includes('<b>Captain rule:</b>') && page5.includes('id="commRulesPanel"') && page5.includes('id="overrideReason"'));
    const badge = t => { rw.ctx.__t = t; return run(rw, 'historyBadge(__t)'); };
    check('league rules: Trade History badges', badge({ review_status: 'UNREVIEWED', rule_status: 'VOTE' }).includes('Waiting for league vote') && badge({ review_status: 'REVIEWED', rule_status: 'APPROVED' }).includes('Approved by vote')
      && badge({ review_status: 'UNREVIEWED', rule_status: 'OVERRIDE' }).includes('Allowed by commissioner') && !badge({ review_status: 'REVIEWED', rule_status: 'ALLOWED' }).includes('rule-'));
  }

  console.log(`\n${pass} / ${pass + fail} ${fail ? 'FAIL' : 'PASS'}`);
  process.exit(fail ? 1 : 0);
})();
