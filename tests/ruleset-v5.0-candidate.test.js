// Ruleset v5 engine checks: v5.3, and v5.2 / v5.1 / v5.0 / v4.4 through its switches.
// Run from the repo root: node tests/ruleset-v5.0-candidate.test.js
//
// 1. Each change against the numbers in V5_PHASE7_PROPOSAL.md.
// 2. With every switch off, the engine matches valuation.js (v4.4) exactly.
// 3. The five worked trades (#12, #15, #16, #18, #19) reproduce the proposal.

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const V5 = require('../valuation-v5.js');
const curve = require('../docs/roadmap/v5/data/contract-curve-2027-wk9.json');

let pass = 0, fail = 0;
function check(name, cond, detail = '') {
  if (cond) { pass++; console.log('PASS', name); }
  else { fail++; console.log('FAIL', name, detail); }
}
const near = (x, y, tol = 0.005) => Math.abs(x - y) <= tol;
const ctx = { curve };
const OFF = Object.fromEntries(V5.CHANGES.map(c => [c, false]));
const only = c => ({ curve, switches: { ...OFF, [c]: true } });

const player = o => ({ type: 'Player', name: '', cap: '', years: '', league: '', current: '', projected: '', injury: '', ...o });
const pick = (p, timing = 'Current draft', n = '') => ({ type: 'Draft Pick', pick: p, timing, pick_number: n });

// ---------------------------------------------------------------------------
// 1. The changes
// ---------------------------------------------------------------------------

// Picks (proposal §3)
const pv = (p, n, t) => V5.pickValue(pick(p, t, n), ctx);
check('1.01-1.16 unchanged', pv('1.01') === 100 && pv('1.16') === 80 && pv('1.07') === 94.9);
check('1.17-1.32 fall 1.5 a pick: 78.5, 74, 68, 62, 56',
  [['1.17', 78.5], ['1.20', 74], ['1.24', 68], ['1.28', 62], ['1.32', 56]].every(([p, v]) => pv(p) === v));
const r2 = { 1: 47, 10: 41.65, 16: 38.43, 24: 34.51, 32: 31 };
const r3 = { 1: 18, 10: 16.38, 16: 15.38, 24: 14.14, 32: 13 };
check('round 2 per pick (2.01 = 47 ... 2.32 = 31)', Object.entries(r2).every(([n, v]) => near(pv('Early 2nd', Number(n)), v)));
check('round 3 per pick (3.01 = 18 ... 3.32 = 13)', Object.entries(r3).every(([n, v]) => near(pv('Late 3rd', Number(n)), v)));
check('the label does not matter when the number is known', near(pv('Late 2nd', 1), 47) && near(pv('Early 3rd', 32), 13));
check('round 2 falls about 1.3% a pick', near(pv('Early 2nd', 2) / pv('Early 2nd', 1), 0.98667, 0.00001));
check('Early / Mid / Late 2nd without a number: 44.2777 / 38.4624 / 33.1821',
  near(pv('Early 2nd', ''), 44.2777, 0.00005) && near(pv('Mid 2nd', ''), 38.4624, 0.00005) && near(pv('Late 2nd', ''), 33.1821, 0.00005));
check('Early / Mid / Late 3rd without a number: 17.1773 / 15.3860 / 13.7081',
  near(pv('Early 3rd', ''), 17.1773, 0.00005) && near(pv('Mid 3rd', ''), 15.3860, 0.00005) && near(pv('Late 3rd', ''), 13.7081, 0.00005));
check('tier average = mean of its picks', near(V5.tierAverage(2, 'Mid'), [...Array(11).keys()].reduce((s, i) => s + V5.geometricPick(2, 11 + i), 0) / 11, 1e-9));
const V51 = { curve, switches: V5.switchesFor('v5.1') };
const fut = (p, timing, c = {}) => V5.pickValue(pick(p, timing, ''), c);
check('v5.1: a future 2nd uses the tier average with timing (number ignored)', near(V5.pickValue(pick('Early 2nd', 'Next year', 3), V51), 44.2777 * 0.85, 0.0001));
check('v5.2: a future 1st is the average of 1.01 to 1.32 (79.55625)', near(V5.roundAverage(1), [...Array(32).keys()].reduce((s, i) => s + pv(`1.${String(i + 1).padStart(2, '0')}`), 0) / 32, 1e-9) && near(V5.roundAverage(1), 79.55625, 1e-9));
check('v5.2: future 2nds and 3rds are the average of their 32 picks (38.46, 15.37)', [2, 3].every(r => near(V5.roundAverage(r), [...Array(32).keys()].reduce((s, i) => s + V5.geometricPick(r, i + 1), 0) / 32, 1e-9)) && near(V5.roundAverage(2), 38.4646, 0.0001) && near(V5.roundAverage(3), 15.3690, 0.0001));
check('v5.2: every label of a round is worth the same', ['Future Early 1st', 'Future Mid 1st', 'Future Late 1st', 'Future 1st - Unknown'].every(p => near(fut(p, 'Next year'), 79.55625 * 0.85, 1e-9)) && ['Early', 'Mid', 'Late'].every(t => near(fut(t + ' 2nd', 'Next year'), V5.roundAverage(2) * 0.85, 1e-9) && near(fut(t + ' 3rd', 'Two years away'), V5.roundAverage(3) * 0.7225, 1e-9)));
check('v5.2: next year and two years away differ: 1st 67.6 / 57.5, 2nd 32.7 / 27.8, 3rd 13.1 / 11.1', [['Future 1st - Unknown', 67.6, 57.5], ['Mid 2nd', 32.7, 27.8], ['Mid 3rd', 13.1, 11.1]].every(([p, a, b]) => fut(p, 'Next year').toFixed(1) === a.toFixed(1) && fut(p, 'Two years away').toFixed(1) === b.toFixed(1)));
check('v5.2: rounds 4 to 7 and current-draft picks are v5.1\'s', ['4th', '5th', '6th', '7th'].every(p => fut(p, 'Next year') === fut(p, 'Next year', V51)) && ['1.01', '1.16', '1.32'].every(p => pv(p) === V5.pickValue(pick(p), V51)) && pv('Early 2nd', 3) === V5.pickValue(pick('Early 2nd', 'Current draft', 3), V51) && pv('Late 3rd', '') === V5.pickValue(pick('Late 3rd', 'Current draft', ''), V51));
check('v5.2: an unknown future label is still worth nothing', fut('Future Great 1st', 'Next year') === 0);
check('v5.2: players are unchanged from v5.1', [24, 27, 31].every(age => V5.playerValue(player({ pos: 'CB', ovr: 90, age, dev: 'Superstar' }), ctx) === V5.playerValue(player({ pos: 'CB', ovr: 90, age, dev: 'Superstar' }), V51)));
check('the switches give each ruleset', JSON.stringify([V5.switchesFor('v5.3'), V5.switchesFor('v5.2'), V5.switchesFor('v5.1'), V5.switchesFor('v5.0')]) === '[{},{"topPicks":false},{"futurePicks":false,"topPicks":false},{"cornerstone":false,"futurePicks":false,"topPicks":false}]');
check('4th / 5th / 6th / 7th = 8 / 5 / 3 / 1', pv('4th') === 8 && pv('5th') === 5 && pv('6th') === 3 && pv('7th') === 1);
check('v5.1: future 1sts keep their v4.4 values', fut('Future Early 1st', 'Next year', V51) === 97.2 * 0.85 && fut('Future Late 1st', 'Two years away', V51) === 66 * Math.pow(0.85, 2));
check('picks off: v4.4 values', V5.pickValue(pick('1.32'), { switches: OFF }) === 50 && V5.pickValue(pick('Mid 2nd', 'Current draft', 14), { switches: OFF }) === 26);
check('pick values never increase down the board (numbered)', (() => {
  let seq = [...Array(32).keys()].map(i => pv(`1.${String(i + 1).padStart(2, '0')}`))
    .concat([...Array(32).keys()].map(i => pv('Mid 2nd', i + 1)), [...Array(32).keys()].map(i => pv('Mid 3rd', i + 1)), [8, 5, 3, 1]);
  return seq.every((v, i) => i === 0 || v <= seq[i - 1]);
})());

// Long snapper (§2)
const ls = player({ pos: 'LS', ovr: 75, age: 28, dev: 'Normal' });
const k = player({ pos: 'K', ovr: 75, age: 28, dev: 'Normal' });
check('LS is valued like K (x0.50)', V5.playerValue(ls, ctx) > 0 && near(V5.playerValue(ls, only('ls')), V5.playerValue(k, only('ls')), 1e-12));
check('LS off: worth 0 (as v4.4)', V5.playerValue(ls, { curve, switches: OFF }) === 0);

// Durability (§4)
const dur = r => V5.durability(player({ injury: r }), ctx);
check('durability table: 88+ 1, 86 .988, 84 .975, 82 .963, 80 .951, 78 .938, 75 .92',
  dur(99) === 1 && dur(88) === 1 && near(dur(86), 0.988, 0.0005) && near(dur(84), 0.975, 0.0005) && near(dur(82), 0.963, 0.0005) &&
  near(dur(80), 0.951, 0.0005) && near(dur(78), 0.938, 0.0005) && near(dur(75), 0.92, 1e-12));
check('durability floor below 75; blank = 1', dur(60) === 0.92 && dur(74) === 0.92 && dur('') === 1);

// Aging by position (§5)
const ag = (pos, ovr, age) => V5.aging(player({ pos, ovr, age }), ctx);
check('HB declines from 28 (29 for 80+)', ag('HB', 75, 28) === 1 && near(ag('HB', 75, 29), Math.exp(-0.105), 1e-12) && ag('HB', 85, 29) === 1 && near(ag('HB', 85, 30), Math.exp(-0.08), 1e-12));
check('WR/CB/S/LB/EDGE/FB from 30 (31 for 80+), as v4.4', ['WR', 'CB', 'S', 'LB', 'EDGE', 'FB'].every(p => ag(p, 75, 30) === 1 && ag(p, 75, 31) < 1 && ag(p, 85, 31) === 1 && ag(p, 85, 32) < 1));
check('OT/IOL/TE/DT/QB from 31 (32 for 80+)', ['OT', 'IOL', 'TE', 'DT', 'QB'].every(p => ag(p, 75, 31) === 1 && ag(p, 75, 32) < 1 && ag(p, 85, 32) === 1 && ag(p, 85, 33) < 1));
check('K/P/LS from 33 (34 for 80+)', ['K', 'P', 'LS'].every(p => ag(p, 75, 33) === 1 && ag(p, 75, 34) < 1 && ag(p, 85, 34) === 1 && near(ag(p, 85, 35), 0.923, 0.0005)));
check('aging off: v4.4 (30 / 31 for everyone)', V5.aging(player({ pos: 'HB', ovr: 75, age: 29 }), { switches: OFF }) === 1 && V5.aging(player({ pos: 'QB', ovr: 75, age: 31 }), { switches: OFF }) < 1);

// Contract (§6)
const usual = (pos, ovr) => V5.usualCap(curve, pos, ovr, false).usual;
check('usual cap hits: QB 85 11.89, WR 85 5.53, CB 80 3.33, S 90 8.01, DT 82 3.99',
  near(usual('QB', 85), 11.89) && near(usual('WR', 85), 5.53) && near(usual('CB', 80), 3.33) && near(usual('S', 90), 8.01) && near(usual('DT', 82), 3.99));
const cf = (pos, ovr, cap, years) => V5.contract(player({ pos, ovr, cap, years, league: 5 }), ctx).mult;
check('Fulton CB 80, $2.00M, last year: x1.12', near(cf('CB', 80, 2, 1), 1.12));
check('Ed Oliver DT 82, $5.00M: x1.08', near(cf('DT', 82, 5, 2), 1.08));
check('Watson CB 81, $6.54M: x1.06', near(cf('CB', 81, 6.54, 3), 1.06));
check('Jackson IOL 79, $5.00M: x1.07', near(cf('IOL', 79, 5, 3), 1.07));
check('usual price: x1.10, full control', (() => { let a = player({ pos: 'WR', ovr: 85, cap: usual('WR', 85), years: 3, league: 4 }); let c = V5.contract(a, ctx); return near(c.mult, 1.1, 1e-9) && near(c.control, 1.18694, 0.00001); })());
check('blank cap hit: x1.10', V5.contract(player({ pos: 'WR', ovr: 85, cap: '', years: 3 }), ctx).mult === 1.1);
check('range x1.045 to x1.155', near(cf('WR', 85, 1000, 3), 1.045, 0.0005) && near(cf('WR', 85, 0.01, 3), 1.155, 0.0005));
check('effect table: z = 1 bargain 1.1375, last year 1.1258, pricier 1.0625', (() => {
  let at = (z, years) => { let u = usual('WR', 85); return cf('WR', 85, u * Math.exp(z * 0.5992), years); };
  return near(at(-1, 3), 1.1375, 0.0001) && near(at(-1, 1), 1.1258, 0.0001) && near(at(1, 3), 1.0625, 0.0001);
})());
check('overpaid control loses up to 1/4 of the premium (3 years: z 1 1.1551, z 3 1.1404)', (() => {
  let at = z => { let u = usual('WR', 85); return V5.contract(player({ pos: 'WR', ovr: 85, cap: u * Math.exp(z * 0.5992), years: 3, league: 4 }), ctx).control; };
  return near(at(1), 1.1551, 0.0001) && near(at(3), 1.1404, 0.0001) && near(at(-2), 1.18694, 0.00001);
})());
check('true rookies use the rookie group; blank years in league = veteran', (() => {
  let r = V5.contract(player({ pos: 'WR', ovr: 75, cap: 1, years: 4, league: 0 }), ctx);
  let b = V5.contract(player({ pos: 'WR', ovr: 75, cap: 1, years: 4, league: '' }), ctx);
  return near(r.usual, V5.usualCap(curve, 'WR', 75, true).usual, 1e-12) && near(b.usual, usual('WR', 75), 1e-12);
})());
check('groups under 10 players use the pooled position fit (K -0.073 / 0.482, FB -0.218 / 0.479)', (() => {
  let kk = V5.curveGroup(curve, 'K', true), fb = V5.curveGroup(curve, 'FB', true), qb = V5.curveGroup(curve, 'QB', true);
  return kk.combined && near(kk.offset, -0.073, 0.0005) && near(kk.spread, 0.482, 0.0005) &&
    near(fb.offset, -0.218, 0.0005) && near(fb.spread, 0.479, 0.0005) && !qb.combined;
})());
check('reference WR (85, 25, Star, $8M, 3 yrs): 50.38; injury 80: 47.90; v4.4: 51.58', (() => {
  let wr = player({ ovr: 85, age: 25, pos: 'WR', dev: 'Star', cap: 8, years: 3, league: 4, current: 'Starter', projected: 'Starter' });
  return near(V5.playerValue(wr, ctx), 50.38) && near(V5.playerValue({ ...wr, injury: 80 }, ctx), 47.90) && near(V5.playerValue(wr, { switches: OFF }), 51.58);
})());
check('erf matches known values', near(V5.erf(1), 0.8427007929, 1e-10) && near(V5.erf(0.5), 0.5204998778, 1e-10) && near(V5.erf(3.5), 0.9999992569, 1e-10) && V5.erf(0) === 0);

// Posture (§1)
const posture = (aCtl, aLabel, aS, bCtl, bLabel, bS, warn = []) => ({
  teams: [{ side: 'A', team: 'AAA', control: aCtl, label: aLabel, strength: aS }, { side: 'B', team: 'BBB', control: bCtl, label: bLabel, strength: bS }],
  warnings: warn.map(team => ({ team, code: 'X' }))
});
const starter = player({ pos: 'WR', ovr: 85, age: 27, dev: 'Normal', current: 'Starter', projected: 'Starter' });
const backup = { ...starter, current: 'Backup' };
const sides = { A: [starter, backup, pick('4th')], B: [pick('1.10')] };
const withP = p => V5.values(sides, { curve, posture: p });
const base = V5.values(sides, ctx);
check('CPU Win-now: starters it gives up x(1 + 4pi% x s), up to +12.57%', (() => {
  let v = withP(posture('USER', 'BUBBLE', 0, 'CPU', 'WIN_NOW', 1));
  return near(v.A[0].value / base.A[0].value, 1.12566, 0.00001) && v.A[1].value === base.A[1].value && v.A[2].value === base.A[2].value;
})());
check('CPU Win-now at s = 0.5: +6.28%', near(withP(posture('USER', 'BUBBLE', 0, 'CPU', 'WIN_NOW', 0.5)).A[0].value / base.A[0].value, 1.06283, 0.00001));
check('CPU Rebuilding or Bubble: no effect', withP(posture('USER', 'BUBBLE', 0, 'CPU', 'REBUILDING', 1)).A[0].value === base.A[0].value);
check('warned human: everything it receives x(1 - 1.5pi% x s), up to -4.71%', (() => {
  let v = withP(posture('USER', 'WIN_NOW', 1, 'CPU', 'BUBBLE', 0, ['AAA']));
  return v.A.every((a, i) => near(a.value / base.A[i].value, 0.952876, 0.000001)) && v.B[0].value === base.B[0].value;
})());
check('human not warned: no effect', withP(posture('USER', 'WIN_NOW', 1, 'CPU', 'BUBBLE', 0)).A.every((a, i) => a.value === base.A[i].value));
check('two human teams: no effect', withP(posture('USER', 'WIN_NOW', 1, 'USER', 'WIN_NOW', 1, ['AAA', 'BBB'])).A.every((a, i) => a.value === base.A[i].value));
check('posture off: no effect', V5.values(sides, { curve, posture: posture('USER', 'BUBBLE', 0, 'CPU', 'WIN_NOW', 1), switches: { posture: false } }).A[0].value === base.A[0].value);

// Verdict rules (§7)
const vOf = (A, B, c = ctx) => V5.evaluate({ A, B }, c).verdict;
const qb = (cap, age = 24) => player({ pos: 'QB', ovr: 69, age, dev: 'Normal', cap, years: 2, league: 2 });
check('same-position best players within 5%: even path', vOf([qb(1.5)], [qb(1.6), pick('7th')]).mode === 'LIKE_FOR_LIKE_SWAP');
check('different positions: directional', vOf([player({ pos: 'DT', ovr: 82, age: 29, dev: 'Normal' })], [player({ pos: 'CB', ovr: 81, age: 28, dev: 'Normal' })]).mode === 'DIRECTIONAL');
check('swap rule off: directional (v4.4)', vOf([qb(1.5)], [qb(1.6), pick('7th')], { curve, switches: { verdict: false } }).mode === 'DIRECTIONAL');
check('1.5-point tolerance: a small trade 1.4 points short stays FAIR', (() => {
  // Directional: target = protected x 1.10. Counter just 1.4 under it.
  let A = [player({ pos: 'S', ovr: 72, age: 27, dev: 'Normal' })];
  let t = V5.totals({ A, B: [pick('4th')] }, ctx);
  let target = t.A.adj * 1.1;
  let B = [{ ...pick('4th'), pick: 'X' }];
  let r = V5.verdict(t.A, { arr: B.map(x => ({ ...x, value: target - 1.4 })), adj: target - 1.4 }, ctx);
  let r2 = V5.verdict(t.A, { arr: B.map(x => ({ ...x, value: target - 1.6 })), adj: target - 1.6 }, ctx);
  return r.v === 'FAIR' && r2.v === 'QUESTIONABLE' && near(r2.distance, 0.1 / target, 1e-9);
})());

// Drivers
check('drivers name the changes that move a trade', (() => {
  let d = V5.drivers({ A: [pick('Mid 2nd', 'Current draft', 14)], B: [pick('Late 2nd', 'Current draft', 30)] }, ctx);
  return Array.isArray(d) && d.includes('picks') && !d.includes('durability');
})());

check('shadowResult: the stored shape', (() => {
  let r = V5.shadowResult({ A: [pick('Mid 2nd', 'Current draft', 14)], B: [pick('Late 2nd', 'Current draft', 30)] }, { curve, curveId: 'c-1' });
  return r.engine === 'v5.3' && r.ruleset === 'v5.3' && r.curve_id === 'c-1' && typeof r.A.adj === 'number' && r.verdict && r.mode === 'DRAFT_ONLY' &&
    Array.isArray(r.drivers) && r.assets.A.length === 1 && JSON.stringify(r).length < 8000;
})());
check('shadowResult for v4.4: the all-off result with v5 drivers', (() => {
  let sides = { A: [pick('Mid 2nd', 'Current draft', 14)], B: [pick('Late 2nd', 'Current draft', 30)] };
  let r = V5.shadowResult(sides, { curve }, 'v4.4'), off = V5.evaluate(sides, { curve, switches: OFF });
  return r.engine === 'v4.4' && r.ruleset === 'v4.4' && Math.abs(r.A.adj - off.A.adj) < 1e-6 && r.verdict === off.verdict.v && r.drivers.includes('picks');
})());
check('suggested correction includes the tolerance', (() => {
  let A = [player({ pos: 'S', ovr: 72, age: 27, dev: 'Normal' })];
  let t = V5.totals({ A, B: [pick('4th')] }, ctx);
  let target = t.A.adj * 1.1;
  let r = V5.verdict(t.A, { arr: [{ type: 'Draft Pick', pick: 'X', value: target - 1.6 }], adj: target - 1.6 }, ctx);
  return r.correction === `Increase CPU Team received package by ${(0.1).toFixed(4)} adjusted-value points.`;
})());
check('shadowResult: incomplete trade -> null', V5.shadowResult({ A: [pick('4th')], B: [] }, ctx) === null);

// Cornerstone ages by position (Ruleset v5.1)
const V50 = { curve, switches: V5.switchesFor('v5.0') };
const share = (pos, age, ovr = 90, dev = 'X-Factor', c = ctx) => V5.cornerstoneShare(player({ pos, ovr, age, dev }), c);
const row = (pos, ovr) => [26, 27, 28, 29, 30, 31, 32].map(a => share(pos, a, ovr).toFixed(2)).join(' ');
check('HB: full 26, 2/3, 1/3, gone at 29', row('HB', 90) === '1.00 0.67 0.33 0.00 0.00 0.00 0.00');
check('CB/WR/TE/S/EDGE: full 27, 2/3, 1/3, gone at 30', ['CB', 'WR', 'TE', 'S', 'EDGE'].every(p => row(p, 90) === '1.00 1.00 0.67 0.33 0.00 0.00 0.00'));
check('OT/DT/IOL/LB: full 28, 2/3, 1/3, gone at 31', ['OT', 'DT', 'IOL', 'LB'].every(p => row(p, 90) === '1.00 1.00 1.00 0.67 0.33 0.00 0.00'));
check('QB: full 29, 2/3, 1/3, gone at 32', row('QB', 90) === '1.00 1.00 1.00 1.00 0.67 0.33 0.00');
check('FB/K/P/LS keep age 26', ['FB', 'K', 'P', 'LS'].every(p => share(p, 26) === 1 && share(p, 27) === 0));
check('HB protection: 95+ follows the OT ages, 90 none, 91 at 27 = 0.73', row('HB', 95) === row('OT', 90) && row('HB', 99) === row('OT', 90) &&
  near(share('HB', 27, 91), 2 / 3 + (1 / 3) * 0.2, 1e-12) && share('HB', 30, 90) === 0 && share('HB', 31, 99) === 0);
check('still 87+ and Superstar / X-Factor only', share('CB', 24, 86) === 0 && share('CB', 24, 90, 'Star') === 0 && share('CB', 24, 87, 'Superstar') === 1);
check('blank age: no cornerstone', V5.cornerstoneShare(player({ pos: 'CB', ovr: 95, age: '', dev: 'X-Factor' }), ctx) === 0);
check('v5.0 (cornerstone off): everyone full through 26, then gone', ['HB', 'CB', 'OT', 'QB', 'K'].every(p => share(p, 26, 95, 'X-Factor', V50) === 1 && share(p, 27, 95, 'X-Factor', V50) === 0));
check('value: the bonus is x(1 + 0.25 x share) and nothing else moves', (() => {
  let ok = true;
  for (let pos of ['HB', 'CB', 'OT', 'QB', 'K']) for (let age = 22; age <= 34; age++) for (let ovr of [86, 88, 93, 97]) {
    let a = player({ pos, ovr, age, dev: 'Superstar' }), was = V5.playerValue(a, V50), now = V5.playerValue(a, ctx);
    let base = was / (age <= 26 && ovr >= 87 ? 1.25 : 1);
    if (!near(now, base * (1 + 0.25 * V5.cornerstoneShare(a, ctx)), 1e-9) || now < was - 1e-9) ok = false;
  }
  return ok;
})());
check('verdict protection fades with it: Cornerstone 1.20 to 1.10, Elite QB 1.30 to 1.10', (() => {
  let mult = (pos, ovr, age, c = ctx) => { let v = vOf([player({ pos, ovr, age, dev: 'X-Factor' })], [pick('1.10')], c); let A = V5.totals({ A: [player({ pos, ovr, age, dev: 'X-Factor' })], B: [] }, c).A.adj; return [v.requiredTarget / A, v.tier]; };
  let is = (got, m, tier) => near(got[0], m, 1e-9) && got[1] === tier;
  return is(mult('CB', 90, 27), 1.2, 'CORNERSTONE') && is(mult('CB', 90, 28), 1.1 + 0.1 * 2 / 3, 'CORNERSTONE') && is(mult('CB', 90, 30), 1.1, 'STANDARD') &&
    is(mult('QB', 95, 29), 1.3, 'ELITE_QB') && is(mult('QB', 95, 31), 1.1 + 0.2 / 3, 'ELITE_QB') && is(mult('QB', 88, 29), 1.2, 'CORNERSTONE') && is(mult('QB', 95, 32), 1.1, 'STANDARD') &&
    is(mult('CB', 90, 27, V50), 1.1, 'STANDARD') && is(mult('QB', 95, 26, V50), 1.3, 'ELITE_QB');
})());
check('shadowResult: v5.1 by name, and the future-pick change is named as a driver', (() => {
  let sides = { A: [pick('Future Late 1st', 'Next year', '')], B: [pick('1.20')] };
  let v51 = V5.shadowResult(sides, { curve }, 'v5.1'), v44 = V5.shadowResult(sides, { curve }, 'v4.4', 'v5.2'), v44b = V5.shadowResult(sides, { curve }, 'v4.4', 'v5.1');
  return v51.engine === 'v5.1' && !v51.drivers.includes('futurePicks') && v44.drivers.includes('futurePicks') && !v44b.drivers.includes('futurePicks');
})());
check('shadowResult for v5.0; the cornerstone change is named as a driver', (() => {
  let sides = { A: [player({ pos: 'CB', ovr: 95, age: 27, dev: 'X-Factor' })], B: [pick('1.10')] };
  let v50 = V5.shadowResult(sides, { curve }, 'v5.0'), v44 = V5.shadowResult(sides, { curve }, 'v4.4', 'v5.1'), v44b = V5.shadowResult(sides, { curve }, 'v4.4', 'v5.0');
  return v50.engine === 'v5.0' && v50.ruleset === 'v5.0' && !v50.drivers.includes('cornerstone') && v44.drivers.includes('cornerstone') && !v44b.drivers.includes('cornerstone');
})());

// ---------------------------------------------------------------------------
// 2. Every switch off = valuation.js (v4.4), exactly
// ---------------------------------------------------------------------------

const src = fs.readFileSync(path.join(__dirname, '..', 'valuation.js'), 'utf8');
const v44 = { state: { A: [], B: [] } };
vm.createContext(v44);
vm.runInContext(src + '\nthis.api={totals,verdict,state};', v44);
function run44(A, B) {
  v44.api.state.A = A; v44.api.state.B = B;
  let a = v44.api.totals('A'), b = v44.api.totals('B');
  return { A: a, B: b, v: v44.api.verdict(a, b) };
}
function same(name, A, B) {
  let x = run44(A, B), y = V5.evaluate({ A, B }, { curve, switches: OFF });
  let ok = Math.abs(x.A.adj - y.A.adj) < 1e-9 && Math.abs(x.B.adj - y.B.adj) < 1e-9 &&
    x.v.v === y.verdict.v && Math.abs((x.v.distance || 0) - (y.verdict.distance || 0)) < 1e-12 &&
    x.v.mode === y.verdict.mode && (x.v.tier || null) === (y.verdict.tier || null) &&
    x.v.correction === y.verdict.correction && (x.v.favored || null) === (y.verdict.favored || null) &&
    x.A.arr.every((a, i) => Math.abs(a.value - y.A.arr[i].value) < 1e-9) && x.B.arr.every((a, i) => Math.abs(a.value - y.B.arr[i].value) < 1e-9);
  if (!ok) console.log('   v4.4', x.A.adj, x.B.adj, x.v.v, x.v.distance, x.v.mode, '| v5 off', y.A.adj, y.B.adj, y.verdict.v, y.verdict.distance, y.verdict.mode);
  return ok;
}

const scenarios = JSON.parse(fs.readFileSync(path.join(__dirname, 'parity-scenarios-v4.4.json'), 'utf8'));
let sid = 0;
const conv = list => list.map(a => ({ id: ++sid, type: a.t, name: '', cap: '', years: '', league: '', current: '', projected: '', pick: '', timing: '', ...a, ...(a.t === 'Draft Pick' ? { timing: a.timing || '' } : {}) }));
let parityOk = scenarios.every(s => same(s.n, conv(s.A), conv(s.B)));
check(`switches off = v4.4 on the ${scenarios.length} parity scenarios`, parityOk);

// Seeded random trades for wider coverage.
let seed = 20261129;
const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
const pickOf = arr => arr[Math.floor(rnd() * arr.length)];
const PICKS = ['1.01', '1.02', '1.03', '1.09', '1.17', '1.24', '1.32', 'Early 2nd', 'Mid 2nd', 'Late 2nd', 'Early 3rd', 'Mid 3rd', 'Late 3rd', '4th', '5th', '6th', '7th', 'Future Early 1st', 'Future Mid 1st', 'Future Late 1st', 'Future 1st - Unknown'];
const POSITIONS = ['QB', 'EDGE', 'CB', 'WR', 'OT', 'DT', 'TE', 'S', 'LB', 'HB', 'IOL', 'FB', 'K', 'P'];
function randomAsset() {
  if (rnd() < 0.35) return { id: ++sid, type: 'Draft Pick', pick: pickOf(PICKS), timing: pickOf(['Current draft', 'Next year', 'Two years away', '']), pick_number: '' };
  return { id: ++sid, type: 'Player', name: '', pos: pickOf(POSITIONS), ovr: String(55 + Math.floor(rnd() * 45)), age: String(21 + Math.floor(rnd() * 16)),
    dev: pickOf(['Normal', 'Star', 'Superstar', 'X-Factor']), cap: rnd() < 0.1 ? '' : String(Math.round(rnd() * 600) / 10),
    years: rnd() < 0.1 ? '' : String(1 + Math.floor(rnd() * 6)), league: rnd() < 0.2 ? '' : String(Math.floor(rnd() * 12)),
    current: pickOf(['', 'Starter', 'Backup']), projected: pickOf(['', 'Starter', 'Backup']), injury: String(70 + Math.floor(rnd() * 30)) };
}
let fuzzOk = true;
for (let i = 0; i < 500; i++) {
  let A = [...Array(1 + Math.floor(rnd() * 4))].map(randomAsset), B = [...Array(1 + Math.floor(rnd() * 4))].map(randomAsset);
  if (!same(`random ${i}`, A, B)) { fuzzOk = false; break; }
}
check('switches off = v4.4 on 500 random trades', fuzzOk);

// ---------------------------------------------------------------------------
// 2b. Moving up to a top pick (v5.3)
// ---------------------------------------------------------------------------
{
  const V52 = { curve, switches: V5.switchesFor('v5.2') };
  const N1 = pick('Future 1st - Unknown', 'Next year'), slot = n => pick('1.' + String(n).padStart(2, '0'), 'Current draft', n);
  const own2 = n => pick('Mid 2nd', 'Current draft', n), own3 = n => pick('Mid 3rd', 'Current draft', n);
  const man = o => player({ pos: 'S', ovr: 80, age: 24, dev: 'Normal', cap: 4, years: 3, league: 4, current: 'Starter', projected: 'Starter', ...o });
  const run = (A, B, c = ctx) => V5.evaluate({ A: [].concat(A).map((x, id) => ({ ...x, id })), B: [].concat(B).map((x, id) => ({ ...x, id })) }, c);
  const v = (A, B, c) => run(A, B, c).verdict;
  const backup = man({ pos: 'IOL', ovr: 74, age: 28, current: 'Backup', projected: 'Backup' });
  const good = man({ ovr: 84, dev: 'Star' }), star = man({ pos: 'CB', ovr: 90, age: 25, dev: 'Superstar', cap: 14 });
  const elite = man({ pos: 'QB', ovr: 99, age: 31, dev: 'X-Factor', cap: 20, league: 9 });

  check('v5.3: the price of 1.01 to 1.10 is 1.6 / 1.5 / 1.35 / 1.25 / 1.15', V5.TOP_PRICE.join() === '1.6,1.5,1.5,1.35,1.35,1.25,1.25,1.15,1.15,1.15');
  check('v5.3: 1.17 and a backup is far short of 1.01', v(slot(1), [slot(17), backup], V52).v === 'FAIR' && v(slot(1), [slot(17), backup]).v === 'LEAGUE-BREAKING', JSON.stringify(v(slot(1), [slot(17), backup])));
  check('v5.3: 1.05 for 1.01 needs 75 on top (172.2 in all)', near(v(slot(1), [slot(5), N1]).requiredTarget, 172.2, 1e-9) && near(v(slot(1), [slot(16), N1]).requiredTarget, 160, 1e-9));
  check('v5.3: own 1st + next year\'s 1st + a young player gets 1.01', [5, 10, 16, 20].every(n => v(slot(1), [slot(n), N1, good]).v === 'FAIR') && v(slot(1), [slot(5), N1]).v !== 'FAIR');
  const noFirst = v(slot(1), [slot(5), own2(5), own3(5), good]);
  check('v5.3: 1.01 to 1.03 need a second 1st: at least UNFAIR without one, and it says so', noFirst.v === 'UNFAIR' && noFirst.favored === 'A' && noFirst.correction.includes('second 1st-round pick') && v(slot(3), [slot(4), own2(4), good, good]).v !== 'FAIR');
  check('v5.3: a star replaces the second 1st', v(slot(1), [slot(16), star]).v === 'FAIR', JSON.stringify(v(slot(1), [slot(16), star])));
  check('v5.3: a star past his prime does not', v(slot(1), [slot(16), { ...star, age: 28 }]).v !== 'FAIR');
  const same = (a, b) => a.v === b.v && a.mode === b.mode && a.distance === b.distance;
  check('v5.3: an elite player is judged by the ordinary rules', run([], elite).B.adj > 100 && same(v([slot(1), own2(1)], elite), v([slot(1), own2(1)], elite, V52)));
  check('v5.3: ... only if he is worth the pick', v(slot(1), man({ pos: 'HB', ovr: 95, age: 28, dev: 'Superstar', cap: 9 })).mode === 'TOP_PICK');
  check('v5.3: no players needed lower in the top 10', v(slot(5), [slot(8), own2(8)]).v === 'FAIR' && v(slot(7), [slot(12), own2(12)]).v === 'FAIR' && v(slot(10), [slot(20), own2(20)]).v === 'FAIR');
  check('v5.3: players count at 85%, less after 25, half of that from 30', (() => {
    let short = age => { let r = run(slot(1), [slot(32), man({ ovr: 78, age })]); return (160 - 1.5 - r.verdict.amount - 56) / (r.B.arr[1].value * 0.9); };
    return near(short(25), 0.85, 1e-9) && near(short(27), 0.85 * 0.8, 1e-9) && near(short(30), 0.425, 1e-9) && near(short(33), 0.425, 1e-9);
  })());
  check('v5.3: players cover at most half of the extra', (() => {
    let many = [good, good, good, good].map(x => ({ ...x }));
    let r = v(slot(5), [slot(20), ...many]);
    return r.v !== 'FAIR' && near(r.amount, 97.2 * 1.35 - 1.5 - 74 - (97.2 * 1.35 - 74) / 2, 1e-9);
  })());
  check('v5.3: adding a player never lowers an offer', [[slot(5), N1], [slot(20), N1, own2(20)], [slot(12), own2(12)]].every(B => [backup, good, man({ ovr: 88, age: 33 })].every(p => { let a = v(slot(1), B), b = v(slot(1), [...B, p]); return !b.short || b.amount <= a.amount + 1e-9; })));
  check('v5.3: up to 20% over the price is FAIR', (() => { let r = v(slot(10), [slot(12), own2(12)]); return near(r.fairMaximum / r.requiredTarget, 1.2, 1e-9) && r.v === 'FAIR'; })());
  const over = v(slot(10), [slot(12), N1]);
  check('v5.3: more than that favors the team giving up the pick', over.v !== 'FAIR' && over.favored === 'B' && over.correction.startsWith('Reduce'));
  check('v5.3: 1.16 and later are v5.2 exactly', [16, 18, 25].every(n => [[slot(n + 4), backup], [slot(n + 3)], [slot(32), good]].every(B => same(v(slot(n), B), v(slot(n), B, V52)))));
  check('v5.3: 1.11 to 1.15 ease from the 1.10 price to the ordinary rules', (() => {
    let need = [10, 11, 12, 13, 14, 15].map(n => v(slot(n), [slot(30), backup]).requiredTarget / V5.pickValue(slot(n), ctx));
    return near(need[0], 1.15, 1e-9) && need.every((x, i) => i === 0 || x < need[i - 1]) && need[5] > 1 / (1.1 * 1.05);
  })());
  const ctl = (A, B) => ({ curve, controls: { A, B } });
  check('v5.3: a CPU team moving up is never asked for more', same(v([slot(5), N1], slot(1)), v([slot(5), N1], slot(1), V52)) && same(v(slot(1), [slot(17), backup], ctl('CPU', 'USER')), v(slot(1), [slot(17), backup], V52)));
  check('v5.3: between two human teams it applies both ways', v([slot(17), backup], slot(1), ctl('USER', 'USER')).mode === 'TOP_PICK' && v([slot(17), backup], slot(1), ctl('USER', 'USER')).favored === 'B');
  const warned = { teams: [{ side: 'A', team: 'AAA', control: 'USER', label: 'WIN_NOW', strength: 1 }, { side: 'B', team: 'BBB', control: 'CPU', label: 'BUBBLE', strength: 0 }], warnings: [{ team: 'AAA', code: 'SELLING_WHILE_WINNING' }] };
  check('v5.3: a posture warning never makes a top pick cheaper', near(v(slot(1), [slot(16), N1], { curve, posture: warned }).requiredTarget, 160, 1e-9));
  check('v5.3: a better player coming back too is never cheaper than the ordinary rules', (() => { let A = [slot(10), star], B = [slot(12), N1, good]; let o = v(A, B, V52), n = v(A, B); return o.protectedSide !== 'A' || n.requiredTarget >= o.requiredTarget; })());
  check('v5.3: the shadow result names the top-pick price as a driver', V5.shadowResult({ A: [{ ...slot(1), id: 1 }], B: [{ ...slot(17), id: 1 }, { ...backup, id: 2 }] }, { curve }, 'v4.4', 'v5.3').drivers.includes('topPicks'));
  check('v5.3: values are v5.2\'s; only the verdict changes', (() => { let a = run(slot(1), [slot(17), backup]), b = run(slot(1), [slot(17), backup], V52); return a.A.adj === b.A.adj && a.B.adj === b.B.adj; })());
  check('v5.3: a trade with no players coming in and equal top picks is unchanged', same(v([slot(4), own3(1)], [slot(4), own3(2)]), v([slot(4), own3(1)], [slot(4), own3(2)], V52)));
}

// ---------------------------------------------------------------------------
// 3. Worked trades (fixtures from the league's logged trades)
// ---------------------------------------------------------------------------

const fixturePath = path.join(__dirname, 'fixtures', 'v5-worked-trades.json');
if (fs.existsSync(fixturePath)) {
  const fixtures = JSON.parse(fs.readFileSync(fixturePath, 'utf8'));
  for (const f of fixtures) {
    let r = V5.evaluate({ A: f.A, B: f.B }, { curve, posture: f.posture, switches: V5.switchesFor('v5.0') });
    let r51 = V5.evaluate({ A: f.A, B: f.B }, { curve, posture: f.posture, switches: V5.switchesFor('v5.1') });
    let r52 = V5.evaluate({ A: f.A, B: f.B }, { curve, posture: f.posture });
    check(`#${f.trade}: same verdict under v5.3`, r52.verdict.v === r.verdict.v, `${r.verdict.v} / ${r52.verdict.v}`);
    check(`#${f.trade}: same values and verdict under v5.1 (no cornerstones in it)`, r51.verdict.v === r.verdict.v && r51.A.adj === r.A.adj && r51.B.adj === r.B.adj);
    let off = V5.evaluate({ A: f.A, B: f.B }, { curve, posture: f.posture, switches: OFF });
    check(`#${f.trade} v4.4 (switches off): ${f.expect.v44.A} / ${f.expect.v44.B}`, near(off.A.adj, f.expect.v44.A) && near(off.B.adj, f.expect.v44.B), `${off.A.adj} / ${off.B.adj}`);
    check(`#${f.trade} v5.0: ${f.expect.v5.A} / ${f.expect.v5.B}`, near(r.A.adj, f.expect.v5.A) && near(r.B.adj, f.expect.v5.B), `${r.A.adj} / ${r.B.adj}`);
    check(`#${f.trade} verdict ${f.expect.verdict}${f.expect.distance !== undefined ? `, ${(f.expect.distance * 100).toFixed(1)}% outside` : ''}${f.expect.mode ? `, ${f.expect.mode}` : ''}${f.expect.favored ? `, favors ${f.expect.favored}` : ''}`,
      r.verdict.v === f.expect.verdict &&
      (f.expect.distance === undefined || near(r.verdict.distance, f.expect.distance, 0.0005)) &&
      (!f.expect.mode || r.verdict.mode === f.expect.mode) &&
      (!f.expect.favored || r.verdict.favored === f.expect.favored),
      `${r.verdict.v} ${r.verdict.distance} ${r.verdict.mode} ${r.verdict.favored}`);
    for (const [ref, want] of Object.entries(f.expect.assets || {})) {
      let [side, i] = [ref[0], Number(ref.slice(1))];
      let got = r[side].arr[i].value, got44 = off[side].arr[i].value;
      check(`#${f.trade} ${r[side].arr[i].name || r[side].arr[i].pick}: ${want[0]} -> ${want[1]}`, near(got44, want[0]) && near(got, want[1]), `${got44} -> ${got}`);
    }
    // With each player's injury rating from the export at the time (decided
    // 2026-11-29: durability stays as proposed; #19 becomes QUESTIONABLE and is
    // a known disagreement for shadow mode).
    if (f.expect_with_injury) {
      let inj = list => list.map(x => ({ ...x, injury: x.type === 'Player' ? (f.injury_at_trade[x.name] ?? '') : '' }));
      let ri = V5.evaluate({ A: inj(f.A), B: inj(f.B) }, { curve, posture: f.posture }).verdict;
      let e = f.expect_with_injury;
      check(`#${f.trade} with export injury ratings: ${e.verdict}${e.distance !== undefined ? `, ${(e.distance * 100).toFixed(1)}% outside` : ''}`,
        ri.v === e.verdict && (e.distance === undefined || near(ri.distance, e.distance, 0.0005)) && (!e.favored || ri.favored === e.favored),
        `${ri.v} ${ri.distance} ${ri.favored}`);
    }
  }
} else {
  fail++;
  console.log('FAIL worked trades: tests/fixtures/v5-worked-trades.json is missing');
}

console.log(`\n${pass} / ${pass + fail} PASS`);
process.exit(fail ? 1 : 0);
