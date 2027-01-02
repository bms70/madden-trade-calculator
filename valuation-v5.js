/*
 * Madden League Trade Calculator - Ruleset v5 engine (v5.2, v5.1 and v5.0)
 *
 * Ruleset v5.2 is official from Web v5.3 (each league's official ruleset can be
 * switched back to the previous ruleset in Owner mode). Each version adds one change:
 *   v5.1 "cornerstone": the cornerstone bonus and its verdict protection fade
 *        out by position instead of ending for everyone after age 26.
 *   v5.2 "futurePicks": a future 1st, 2nd or 3rd is worth the average of its
 *        round, whatever Early / Mid / Late label it carries.
 * With those switches off the engine is the earlier ruleset exactly (used to
 * correct trades logged under it).
 * Rules: docs/rules/CANONICAL_RULESET_v5.3.md. The ruleset before the official one runs in shadow
 * next to it. valuation.js (Ruleset v4.4) stays frozen; corrections use the trade's own ruleset. Tested in Node
 * (tests/ruleset-v5.0-candidate.test.js). Shadow-mode engine in Web v4.5
 * (as v5.0-candidate.1); the values are unchanged since.
 *
 * Rules: docs/roadmap/v5/V5_PHASE7_PROPOSAL.md (agreed 2026-11-28, Gate C).
 * The changes from v4.4, each with a switch (true = on):
 *   posture     trade posture (human vs CPU only)
 *   ls          long snapper position value
 *   picks       new pick values (1.17-1.32, per-pick 2nd/3rd, 4th-7th)
 *   durability  injury rating
 *   aging       decline start age by position
 *   contract    contract S-curve (replaces the cap tiers and their control rule)
 *   verdict     like-for-like swap and 1.5-point tolerance
 *   cornerstone cornerstone ages by position, with a fade (v5.1)
 *   futurePicks one value per round for future 1sts, 2nds and 3rds (v5.2)
 *   topPicks    what moving up to 1.01-1.15 costs (v5.3)
 * With every switch off the engine reproduces Ruleset v4.4 exactly.
 *
 * Everything is inside one function scope: nothing here clashes with
 * valuation.js's globals. Exposed as window.ValuationV5 in the browser and
 * module.exports in Node. No DOM, no calculator state: every call takes the
 * trade and its context as arguments.
 *
 * Full internal precision; EPS = 1e-9 at window boundaries (as v4.4).
 */
(function (root) {
  'use strict';

  const VERSION = 'v5.3';
  const CHANGES = ['posture', 'ls', 'picks', 'durability', 'aging', 'contract', 'verdict', 'cornerstone', 'futurePicks', 'topPicks'];
  const EPS = 1e-9;

  // --------------------------------------------------------------------------
  // Unchanged from v4.4 (copied, not imported: valuation.js stays frozen)
  // --------------------------------------------------------------------------

  const V44_PICKS = {
    '1.01': 100, '1.02': 99.7, '1.03': 99, '1.04': 98.2, '1.05': 97.2, '1.06': 96.2,
    '1.07': 94.9, '1.08': 93.6, '1.09': 92.2, '1.10': 90.7, '1.11': 89.1, '1.12': 87.4,
    '1.13': 85.7, '1.14': 83.9, '1.15': 82, '1.16': 80, '1.17': 80, '1.18': 78,
    '1.19': 76, '1.20': 74, '1.21': 72, '1.22': 70, '1.23': 68, '1.24': 66,
    '1.25': 64, '1.26': 62, '1.27': 60, '1.28': 58, '1.29': 56, '1.30': 54,
    '1.31': 52, '1.32': 50,
    'Early 2nd': 30, 'Mid 2nd': 26, 'Late 2nd': 22,
    'Early 3rd': 16, 'Mid 3rd': 13, 'Late 3rd': 10,
    '4th': 7, '5th': 5, '6th': 3, '7th': 2,
    'Future Early 1st': 97.2, 'Future Mid 1st': 85.7, 'Future Late 1st': 66,
    'Future 1st - Unknown': 83.9
  };

  const POS = {
    QB: 1.4, EDGE: 1.2, CB: 1.2, WR: 1.2, OT: 1.1, DT: 1.05, TE: 1, S: 1,
    LB: 0.95, HB: 0.9, IOL: 0.9, FB: 0.5, K: 0.5, P: 0.5
  };
  const LS_VALUE = 0.5;   // change "ls"

  const DRAFT_RATE = Math.log(1 / 0.85);
  const TIMING = {
    'Current draft': 1,
    'Next year': Math.exp(-DRAFT_RATE * 1),
    'Two years away': Math.exp(-DRAFT_RATE * 2)
  };

  const CREDIT = [1, 0.9, 0.75, 0.6, 0.5, 0.5];

  const DEV = {
    Normal: [1.15, 1.1, 1, 0.8, 0.65],
    Star: [1.35, 1.25, 1.15, 1.05, 0.9],
    Superstar: [1.65, 1.5, 1.3, 1.15, 1],
    'X-Factor': [2, 1.75, 1.5, 1.3, 1.15]
  };

  const OVR_FLOOR = 60, OVR_SPAN = 30, OVR_SCALE = 34, OVR_POWER = 1.3;
  const CONTROL_RATE = 0.1, CONTROL_AT_5 = 1.34;
  const FAIR_WINDOW = 0.05, QUESTIONABLE_LIMIT = 0.05, UNFAIR_LIMIT = 0.15, SCORE_SPREAD = 0.12;

  // --------------------------------------------------------------------------
  // v5.0 candidate constants (V5_PHASE7_PROPOSAL.md)
  // --------------------------------------------------------------------------

  // 1. Posture
  const POSTURE_CPU_WIN_NOW = 0.04 * Math.PI;   // up to +12.57% on starters a Win-now CPU team gives
  const POSTURE_HUMAN_WARNED = 0.015 * Math.PI; // up to -4.71% on what a warned human team receives

  // 3. Picks
  const R1_LATE_STEP = 1.5;                     // 1.17-1.32: 80 - 1.5 x (slot - 16)
  const ROUND_GEOMETRIC = {                     // first and last pick of rounds 2 and 3
    2: { first: 47, last: 31 },
    3: { first: 18, last: 13 }
  };
  const TIERS = { Early: [1, 10], Mid: [11, 21], Late: [22, 32] };
  const LATE_ROUNDS = { '4th': 8, '5th': 5, '6th': 3, '7th': 1 };

  // 4. Durability: linear from 88 (x1.00) to 75 (x0.92), floor below 75
  const DURABILITY_FULL = 88, DURABILITY_FLOOR_AT = 75, DURABILITY_FLOOR = 0.92;

  // 5. Aging by position (start age under 80 OVR; +1 for 80+). Rates unchanged.
  const AGING_K = { under80: 0.105, over80: 0.08 };
  const AGING_START = {
    HB: 28,
    WR: 30, CB: 30, S: 30, LB: 30, EDGE: 30, FB: 30,
    OT: 31, IOL: 31, TE: 31, DT: 31, QB: 31,
    K: 33, P: 33, LS: 33
  };

  // 6. Contract
  const CONTRACT_CENTER = 1.10, CONTRACT_RANGE = 0.05;
  const LAST_YEAR_WEIGHT = 11 / 16;
  const OVERPAY_CONTROL_LOSS = 0.25;
  const SMALL_GROUP = 10;

  // Default contract curve (2027 week 9 fit, docs/roadmap/v5/data/
  // contract-curve-2027-wk9.json): used when no league curve is given, e.g.
  // in Practice mode. League mode passes the league's current curve.
  const DEFAULT_CURVE = {"fitted_from":{"season":2027,"week":9,"players":1698},"shape":{"L":-0.02317,"U":3.46316,"k":0.15105,"m":82.85135},"groups":{"CB|rookie":{"offset":-0.1459,"spread":0.3,"n":18},"CB|veteran":{"offset":-0.1468,"spread":0.5757,"n":144},"DT|rookie":{"offset":-0.1038,"spread":0.4191,"n":15},"DT|veteran":{"offset":-0.2234,"spread":0.5685,"n":114},"EDGE|rookie":{"offset":0.1376,"spread":0.4706,"n":26},"EDGE|veteran":{"offset":-0.1507,"spread":0.7055,"n":127},"FB|rookie":{"offset":0.239,"spread":0.4982,"n":7},"FB|veteran":{"offset":-0.3632,"spread":0.3691,"n":22},"HB|rookie":{"offset":-0.2141,"spread":0.3117,"n":22},"HB|veteran":{"offset":-0.3329,"spread":0.4893,"n":80},"IOL|rookie":{"offset":-0.0691,"spread":0.3763,"n":38},"IOL|veteran":{"offset":-0.072,"spread":0.5614,"n":172},"K|rookie":{"offset":0.9485,"spread":0.3,"n":1},"K|veteran":{"offset":-0.1045,"spread":0.451,"n":32},"LB|rookie":{"offset":0.194,"spread":0.4953,"n":35},"LB|veteran":{"offset":-0.2505,"spread":0.5069,"n":148},"LS|rookie":{"offset":0.1412,"spread":0.365,"n":12},"LS|veteran":{"offset":0.4158,"spread":0.6184,"n":23},"OT|rookie":{"offset":0.0983,"spread":0.4481,"n":28},"OT|veteran":{"offset":0.1597,"spread":0.6653,"n":121},"P|rookie":{"offset":-0.1444,"spread":0.3,"n":3},"P|veteran":{"offset":-0.1005,"spread":0.6051,"n":31},"QB|rookie":{"offset":0.1031,"spread":0.3182,"n":18},"QB|veteran":{"offset":0.4754,"spread":0.6172,"n":64},"S|rookie":{"offset":0.2033,"spread":0.4805,"n":12},"S|veteran":{"offset":-0.4981,"spread":0.4183,"n":125},"TE|rookie":{"offset":0.0615,"spread":0.4869,"n":13},"TE|veteran":{"offset":0.0396,"spread":0.5034,"n":80},"WR|rookie":{"offset":-0.0063,"spread":0.5444,"n":22},"WR|veteran":{"offset":-0.291,"spread":0.5988,"n":145}}};

  // 7. Verdict
  const SWAP_WITHIN = 0.05;
  const POINT_TOLERANCE = 1.5;

  // 8. Cornerstone ages by position (v5.1): [full through, gone at]. The share
  // of the bonus falls in a straight line between the two ages. Positions not
  // listed (FB, K, P, LS) keep the v5.0 rule: full through 26, then gone.
  const CORNERSTONE_AGES = {
    HB: [26, 29],
    CB: [27, 30], WR: [27, 30], TE: [27, 30], S: [27, 30], EDGE: [27, 30],
    OT: [28, 31], DT: [28, 31], IOL: [28, 31], LB: [28, 31],
    QB: [29, 32]
  };
  // An elite HB who hasn't fallen off moves toward the OT ages: not at all at
  // 90 OVR, fully at 95+.
  const HB_PROTECTED_AGES = CORNERSTONE_AGES.OT, HB_PROTECT_FROM = 90, HB_PROTECT_FULL = 95;

  // --------------------------------------------------------------------------
  // Helpers
  // --------------------------------------------------------------------------

  // 9. Moving up to a top pick (v5.3). TOP_PRICE: what the team moving up must
  // give, as a multiple of the pick's value. 1.11 to 1.15 ease from the 1.10
  // price to the ordinary rules, which apply from 1.16.
  const TOP_LAST = 10, TOP_EASED = 16;
  const TOP_PRICE = [1.6, 1.5, 1.5, 1.35, 1.35, 1.25, 1.25, 1.15, 1.15, 1.15];   // 1.01 to 1.10
  const FIRST_PICK_EXTRA = 75;                  // 1.01 costs at least this on top of the best pick offered
  const TOP_OVERPAY = 0.20;                     // FAIR reaches this far above the price
  const SECOND_FIRST_THROUGH = 3;               // 1.01 to 1.03 need a second 1st (or a star)
  const SECOND_FIRST_DISTANCE = 0.10;           // without one, at least UNFAIR
  const ELITE_OVR = 95;
  // Players who aren't stars count for less toward a top pick.
  const TOP_PLAYER_WEIGHT = 0.85, TOP_PLAYER_FULL_AGE = 25, TOP_PLAYER_AGE_STEP = 0.1, TOP_PLAYER_FLOOR = 0.5;

  function switchesOf(ctx) {
    let s = {};
    let given = (ctx && ctx.switches) || {};
    for (let c of CHANGES) s[c] = given[c] !== false;
    return s;
  }

  // The switches that make this engine a given ruleset.
  function switchesFor(ruleset) {
    if (ruleset === 'v4.4') return Object.fromEntries(CHANGES.map(c => [c, false]));
    if (ruleset === 'v5.0') return { cornerstone: false, futurePicks: false, topPicks: false };
    if (ruleset === 'v5.1') return { futurePicks: false, topPicks: false };
    return ruleset === 'v5.2' ? { topPicks: false } : {};
  }

  const blank = v => v === '' || v === null || v === undefined;

  // erf to about 1e-15: Taylor series below 3, continued fraction above.
  function erf(x) {
    let sign = x < 0 ? -1 : 1;
    x = Math.abs(x);
    if (x < 3) {
      let sum = x, term = x, n = 0;
      while (Math.abs(term) > 1e-17 * Math.abs(sum)) {
        n++;
        term *= -x * x / n;
        sum += term / (2 * n + 1);
        if (n > 200) break;
      }
      return sign * 2 / Math.sqrt(Math.PI) * sum;
    }
    // erfc(x) = e^(-x^2)/sqrt(pi) * 1/(x + 1/2/(x + 1/(x + 3/2/(x + ...))))
    let f = x;
    for (let k = 60; k >= 1; k--) f = x + (k / 2) / f;
    return sign * (1 - Math.exp(-x * x) / Math.sqrt(Math.PI) / f);
  }

  // --------------------------------------------------------------------------
  // Draft picks
  // --------------------------------------------------------------------------

  function isSlotPick(pick) { return /^1\.\d\d$/.test(pick || ''); }
  function isFutureFirst(pick) { return (pick || '').startsWith('Future '); }

  function allowedTimings(pick) {
    if (isSlotPick(pick)) return ['Current draft'];
    if (isFutureFirst(pick)) return ['Next year', 'Two years away'];
    return Object.keys(TIMING);
  }

  function pickTiming(a) {
    let allowed = allowedTimings(a.pick);
    return allowed.includes(a.timing) ? a.timing : allowed[0];
  }

  // Round 2 or 3, pick n: v(n) = first x q^(n-1), q = (last / first)^(1/31).
  function geometricPick(round, n) {
    let g = ROUND_GEOMETRIC[round];
    let q = Math.pow(g.last / g.first, 1 / 31);
    return g.first * Math.pow(q, n - 1);
  }

  // Average of picks a..b of round 2 or 3 (closed form of the geometric sum).
  function tierAverage(round, tier) {
    let g = ROUND_GEOMETRIC[round];
    let q = Math.pow(g.last / g.first, 1 / 31);
    let [a, b] = TIERS[tier];
    let n = b - a + 1;
    return g.first * Math.pow(q, a - 1) * (1 - Math.pow(q, n)) / (n * (1 - q));
  }

  // The value of slot 1-32 in round 1.
  function firstRoundPick(slot) {
    return slot <= 16 ? V44_PICKS['1.' + String(slot).padStart(2, '0')] : 80 - R1_LATE_STEP * (slot - 16);
  }

  // The average of all 32 picks in round 1, 2 or 3 (v5.2): what a future pick
  // is worth before timing, because nobody knows where it will land.
  function roundAverage(round) {
    let sum = 0;
    for (let n = 1; n <= 32; n++) sum += round === 1 ? firstRoundPick(n) : geometricPick(round, n);
    return sum / 32;
  }

  // The pick's value before timing.
  function pickBase(a, sw) {
    let pick = a.pick || '';
    if (!sw.picks) return V44_PICKS[pick] || 0;
    if (isSlotPick(pick)) return firstRoundPick(Number(pick.slice(2))) || 0;
    if (isFutureFirst(pick)) {
      if (V44_PICKS[pick] === undefined) return 0;
      return sw.futurePicks ? roundAverage(1) : V44_PICKS[pick];
    }
    if (LATE_ROUNDS[pick] !== undefined) return LATE_ROUNDS[pick];
    let m = /^(Early|Mid|Late) (2nd|3rd)$/.exec(pick);
    if (!m) return 0;
    let round = m[2] === '2nd' ? 2 : 3;
    if (sw.futurePicks && pickTiming(a) !== 'Current draft') return roundAverage(round);
    let n = Number(a.pick_number);
    let numbered = pickTiming(a) === 'Current draft' && Number.isInteger(n) && n >= 1 && n <= 32 && !blank(a.pick_number);
    return numbered ? geometricPick(round, n) : tierAverage(round, m[1]);
  }

  function pickValue(a, ctx) {
    return pickBase(a, switchesOf(ctx)) * TIMING[pickTiming(a)];
  }

  // --------------------------------------------------------------------------
  // Player factors
  // --------------------------------------------------------------------------

  function ovrValue(ovr) {
    return OVR_SCALE * Math.pow(Math.max(0, ovr - OVR_FLOOR) / OVR_SPAN, OVR_POWER);
  }

  function ageBand(age) { return age <= 23 ? 0 : age <= 26 ? 1 : age <= 29 ? 2 : age <= 31 ? 3 : 4; }

  function positionValue(pos, sw) {
    if (pos === 'LS') return sw.ls ? LS_VALUE : 0;
    return POS[pos] || 0;
  }

  // v4.4 cap tiers (used when "contract" is off)
  function v44CapMult(a) {
    let c = Number(a.cap || 0), q = a.pos === 'QB';
    return c <= (q ? 10 : 5) ? 1.15 : c <= (q ? 20 : 10) ? 1.08 : c <= (q ? 35 : 20) ? 1 : c <= (q ? 50 : 30) ? 0.9 : 0.8;
  }

  function controlIntegral(y) { return (1 - Math.exp(-CONTROL_RATE * (y - 1))) / CONTROL_RATE; }
  const CONTROL_SCALE = (CONTROL_AT_5 - 1) / controlIntegral(5);
  function yearsLeft(a) { return Math.max(1, Number(a.years || 1)); }
  function controlBase(a) { return 1 + CONTROL_SCALE * controlIntegral(yearsLeft(a)); }

  // Contract curve: group = rookie (0 years in league) or veteran (1+, or
  // blank). Groups under 10 players use the position's pooled ("combined")
  // offset and spread.
  function curveGroup(curve, pos, rookie) {
    curve = curve || DEFAULT_CURVE;
    let groups = (curve && curve.groups) || {};
    let g = groups[`${pos}|${rookie ? 'rookie' : 'veteran'}`];
    if (!g) return null;
    if ((g.n || 0) >= SMALL_GROUP) return g;
    let parts = [groups[`${pos}|rookie`], groups[`${pos}|veteran`]].filter(Boolean);
    let n = parts.reduce((s, p) => s + (p.n || 0), 0);
    if (!n) return g;
    let offset = parts.reduce((s, p) => s + p.n * p.offset, 0) / n;
    let spread = Math.sqrt(parts.reduce((s, p) => s + p.n * (p.spread * p.spread + Math.pow(p.offset - offset, 2)), 0) / n);
    return { offset, spread, n, combined: true };
  }

  function usualCap(curve, pos, ovr, rookie) {
    curve = curve || DEFAULT_CURVE;
    let g = curveGroup(curve, pos, rookie);
    if (!g || !curve.shape) return null;
    let { L, U, k, m } = curve.shape;
    return { usual: Math.exp(L + (U - L) / (1 + Math.exp(-k * (ovr - m))) + g.offset), spread: g.spread, group: g };
  }

  // { mult, control, z, e } for the contract and contract-control factors.
  function contract(a, ctx, sw) {
    if (!sw.contract) {
      let cm = v44CapMult(a), base = controlBase(a);
      return { mult: cm, control: cm >= 1 ? base : cm === 0.9 ? 1 + (base - 1) / 2 : 1, z: null, e: null };
    }
    let base = controlBase(a);
    let cap = Number(a.cap);
    let rookie = !blank(a.league) && Number(a.league) === 0;
    let u = blank(a.cap) || !(cap > 0) ? null : usualCap((ctx && ctx.curve) || DEFAULT_CURVE, a.pos, Number(a.ovr), rookie);
    if (!u) return { mult: CONTRACT_CENTER, control: base, z: 0, e: 0, usual: null };
    let z = Math.log(cap / u.usual) / u.spread;
    let e = erf(Math.abs(z) / Math.SQRT2);
    let w = yearsLeft(a) === 1 ? LAST_YEAR_WEIGHT : 1;
    let bargain = z < 0;
    let mult = CONTRACT_CENTER * (1 + (bargain ? 1 : -1) * CONTRACT_RANGE * e * w);
    let control = z > 0 ? 1 + (base - 1) * (1 - OVERPAY_CONTROL_LOSS * e) : base;
    return { mult, control, z, e, usual: u.usual };
  }

  // How much of the cornerstone treatment applies: 1 full, 0 none. 87+ OVR and
  // Superstar or X-Factor, then age (by position from v5.1).
  function ageShare([full, gone], age) { return Math.max(0, Math.min(1, (gone - age) / (gone - full))); }

  function cornerstoneShare(a, sw) {
    if (blank(a.age) || !(+a.ovr >= 87) || !['Superstar', 'X-Factor'].includes(a.dev)) return 0;
    let ages = CORNERSTONE_AGES[a.pos];
    if (!sw.cornerstone || !ages) return +a.age <= 26 ? 1 : 0;
    let share = ageShare(ages, +a.age);
    if (a.pos !== 'HB') return share;
    let kept = Math.max(0, Math.min(1, (+a.ovr - HB_PROTECT_FROM) / (HB_PROTECT_FULL - HB_PROTECT_FROM)));
    return share + (ageShare(HB_PROTECTED_AGES, +a.age) - share) * kept;
  }

  function scarcity(a, sw) { return 1 + 0.25 * cornerstoneShare(a, sw); }

  function early(a) {
    if (blank(a.league)) return 1;
    let y = Number(a.league);
    return y === 0 ? 1.5 : y === 1 ? 1.3 : y === 2 ? 1.15 : 1;
  }

  function role(a) {
    if (!a.current || !a.projected) return 1;
    if (a.current === 'Starter' && a.projected === 'Starter') return 1;
    if (a.current === 'Starter') return 0.85;
    if (a.projected === 'Starter') return 0.95;
    return 0.75;
  }

  function aging(a, sw) {
    let o = +a.ovr, age = +a.age, high = o >= 80;
    let start = sw.aging ? (AGING_START[a.pos] ?? 30) + (high ? 1 : 0) : (high ? 31 : 30);
    let k = high ? AGING_K.over80 : AGING_K.under80;
    return Math.exp(-k * Math.max(0, age - start));
  }

  function durability(a, sw) {
    if (!sw.durability || blank(a.injury)) return 1;
    let r = Number(a.injury);
    if (!Number.isFinite(r) || r >= DURABILITY_FULL) return 1;
    let slope = (1 - DURABILITY_FLOOR) / (DURABILITY_FULL - DURABILITY_FLOOR_AT);
    return Math.max(DURABILITY_FLOOR, 1 - (DURABILITY_FULL - r) * slope);
  }

  function qbAge(a, other) {
    if (a.type !== 'Player' || a.pos !== 'QB') return 1;
    let qs = other.filter(x => x.type === 'Player' && x.pos === 'QB' && !blank(x.age));
    if (!qs.length) return 1;
    let d = +a.age - Math.min(...qs.map(x => +x.age));
    if (d === 0) return 1;
    let ad = Math.abs(d);
    return ad <= 2 ? (d < 0 ? 1.05 : 0.98) : ad <= 4 ? (d < 0 ? 1.10 : 0.95) : (d < 0 ? 1.15 : 0.90);
  }

  // Player value before QB-to-QB context and posture, with each factor.
  function playerParts(a, ctx, sw) {
    if (blank(a.ovr) || blank(a.age) || !a.pos || !a.dev || !DEV[a.dev]) return { value: 0 };
    let c = contract(a, ctx, sw);
    let parts = {
      ovr: ovrValue(+a.ovr),
      position: positionValue(a.pos, sw),
      dev: DEV[a.dev][ageBand(+a.age)],
      contract: c.mult,
      scarcity: scarcity(a, sw),
      early: early(a),
      role: role(a),
      aging: aging(a, sw),
      control: c.control,
      durability: durability(a, sw)
    };
    let value = Object.values(parts).reduce((p, x) => p * x, 1);
    return { value, parts, z: c.z, e: c.e, usual: c.usual };
  }

  // --------------------------------------------------------------------------
  // Posture (human vs CPU only). ctx.posture is the v4.0 FYI snapshot stored
  // with each submission: teams [{ side, team, control, label, strength }],
  // warnings [{ team, code }].
  // --------------------------------------------------------------------------

  function postureOf(ctx, sw) {
    let none = { A: 1, B: 1, starters: { A: 1, B: 1 } };
    let p = ctx && ctx.posture;
    if (!sw.posture || !p || !Array.isArray(p.teams)) return none;
    let team = side => p.teams.find(t => t.side === side) || {};
    let A = team('A'), B = team('B');
    let human = t => t.control === 'USER' || t.control === 'HUMAN';
    let cpu = t => t.control === 'CPU';
    if (!((human(A) && cpu(B)) || (cpu(A) && human(B)))) return none;
    let out = { A: 1, B: 1, starters: { A: 1, B: 1 } };
    let warned = new Set((p.warnings || []).map(w => w.team));
    for (let [side, t] of [['A', A], ['B', B]]) {
      let s = Math.max(0, Math.min(1, Number(t.strength) || 0));
      let other = side === 'A' ? 'B' : 'A';
      // A Win-now CPU team raises the price of the starters it gives up,
      // which sit in the other side's package.
      if (cpu(t) && t.label === 'WIN_NOW') out.starters[other] = 1 + POSTURE_CPU_WIN_NOW * s;
      // A warned human team's receipts count for less.
      if (human(t) && warned.has(t.team)) out[side] = 1 - POSTURE_HUMAN_WARNED * s;
    }
    return out;
  }

  // --------------------------------------------------------------------------
  // Values and packages
  // --------------------------------------------------------------------------

  // sides = { A: [assets], B: [assets] }: what each team receives. Assets use
  // the calculator's fields (type, pick, timing, pick_number, ovr, age, pos,
  // dev, cap, years, league, current, projected) plus injury (rating).
  function values(sides, ctx) {
    let sw = switchesOf(ctx);
    let posture = postureOf(ctx, sw);
    let out = {};
    for (let side of ['A', 'B']) {
      let other = (sides && sides[side === 'A' ? 'B' : 'A']) || [];
      out[side] = ((sides && sides[side]) || []).map((a, i) => {
        let id = a.id ?? i;
        if (a.type === 'Draft Pick') {
          let v = pickValue(a, ctx) * posture[side];
          return { ...a, id, value: v, parts: { pick: pickBase(a, sw), timing: TIMING[pickTiming(a)], posture: posture[side] } };
        }
        let p = playerParts(a, ctx, sw);
        let starter = a.current === 'Starter' ? posture.starters[side] : 1;
        let post = posture[side] * starter;
        let q = qbAge(a, other);
        return { ...a, id, value: p.value * q * post, parts: { ...(p.parts || {}), qbAge: q, posture: post }, z: p.z, e: p.e, usual: p.usual };
      });
    }
    return out;
  }

  function packageOf(arr) {
    let raw = arr.reduce((s, a) => s + a.value, 0);
    let sorted = [...arr].sort((a, b) => b.value - a.value || a.id - b.id);
    let adj = sorted.reduce((s, a, i) => s + a.value * CREDIT[i], 0);
    return { arr, raw, adj, sorted };
  }

  function totals(sides, ctx) {
    let v = values(sides, ctx);
    return { A: packageOf(v.A), B: packageOf(v.B) };
  }

  // --------------------------------------------------------------------------
  // Verdict
  // --------------------------------------------------------------------------

  function protectionRank(a, sw) {
    if (a.type !== 'Player' || a.value <= 0) return 0;
    if (cornerstoneShare(a, sw) <= 0) return 1;
    return a.pos === 'QB' && +a.ovr >= 90 ? 3 : 2;
  }

  // Standard 1.10, Cornerstone up to 1.20, Elite QB up to 1.30: the extra over
  // Standard fades with the cornerstone share.
  function acquisitionMultiplier(a, sw) {
    let top = a.rank === 3 ? 1.3 : a.rank === 2 ? 1.2 : 1.1;
    let share = a.rank >= 2 ? cornerstoneShare(a, sw) : 1;
    return share >= 1 ? top : 1.1 + (top - 1.1) * share;
  }

  function candidate(arr, sw) {
    let ps = arr.filter(a => a.type === 'Player' && a.value > 0).map(a => ({ ...a, rank: protectionRank(a, sw) }));
    ps.sort((a, b) => b.value - a.value || b.rank - a.rank || a.id - b.id);
    return ps[0] || null;
  }

  function teamName(side) { return side === 'A' ? 'User Team' : 'CPU Team'; }

  function severity(d) {
    return d <= EPS ? 'FAIR' : d < QUESTIONABLE_LIMIT - EPS ? 'QUESTIONABLE' : d < UNFAIR_LIMIT - EPS ? 'UNFAIR' : 'LEAGUE-BREAKING';
  }

  function fairnessScore(d) { return 100 * Math.exp(-Math.pow(Math.max(0, d) / SCORE_SPREAD, 2)); }

  // Window test with the point tolerance T (0 when "verdict" is off).
  function windowRead(pay, target, ceiling, T, protectedSide, payingSide) {
    if (pay < target - T - EPS) return { d: (target - T - pay) / target, favored: protectedSide, short: true, amount: target - T - pay };
    if (pay > ceiling + T + EPS) return { d: (pay - ceiling - T) / ceiling, favored: payingSide, short: false, amount: pay - ceiling - T };
    return { d: 0, favored: null, short: false, amount: 0 };
  }

  // --------------------------------------------------------------------------
  // Moving up to 1.01-1.15 (v5.3)
  // --------------------------------------------------------------------------

  const NO_SLOT = 99;
  function slotOf(a) { return a.type === 'Draft Pick' && isSlotPick(a.pick || '') ? Number(a.pick.slice(2)) : NO_SLOT; }
  function isFirstRound(a) { return a.type === 'Draft Pick' && (isSlotPick(a.pick || '') || isFutureFirst(a.pick || '')); }

  // 'CPU' or human: from the posture snapshot, else ctx.controls. Without either
  // (Practice mode), side A is the human team and side B the CPU team.
  function isCpu(side, ctx) {
    let teams = ctx && ctx.posture && Array.isArray(ctx.posture.teams) ? ctx.posture.teams : [];
    let team = teams.find(t => t.side === side);
    let control = (team && team.control) || (ctx && ctx.controls && ctx.controls[side]) || (side === 'A' ? 'USER' : 'CPU');
    return control === 'CPU';
  }

  // The human team moving up to a better current 1st than any it gives, or null.
  // A CPU team moving up is judged by the ordinary rules: its price is never raised.
  function moveUp(A, B, ctx) {
    let best = arr => Math.min(NO_SLOT, ...arr.map(slotOf));
    let a = best(A.arr), b = best(B.arr);
    if (a === b || Math.min(a, b) >= TOP_EASED) return null;
    let side = a < b ? 'A' : 'B';
    return isCpu(side, ctx) ? null : { side, slot: Math.min(a, b) };
  }

  // A pick's value without the posture effect: a warning never makes it cheaper.
  function plainValue(a) { return a.value / ((a.parts && a.parts.posture) || 1); }

  function topPlayerWeight(a) {
    let years = Math.max(0, (Number(a.age) || 0) - TOP_PLAYER_FULL_AGE);
    return TOP_PLAYER_WEIGHT * Math.max(TOP_PLAYER_FLOOR, 1 - TOP_PLAYER_AGE_STEP * years);
  }

  // What the offer counts for. Picks and stars count in full and take the first
  // package credits; other players count for less, and together for at most half
  // of what the price adds to the best pick offered.
  function topOffer(arr, price, bestPick, sw) {
    let byValue = (x, y) => y.value - x.value || x.id - y.id;
    let star = a => a.type === 'Player' && cornerstoneShare(a, sw) >= 1;
    let main = arr.filter(a => a.type === 'Draft Pick' || star(a)).sort(byValue);
    let rest = arr.filter(a => a.type === 'Player' && !star(a)).map(a => ({ id: a.id, value: a.value * topPlayerWeight(a) })).sort(byValue);
    let full = main.reduce((s, a, i) => s + a.value * CREDIT[i], 0);
    let part = rest.reduce((s, a, i) => s + a.value * CREDIT[main.length + i], 0);
    return { counts: full + Math.min(part, Math.max(0, price - bestPick) / 2), stars: main.some(star) };
  }

  function topPickVerdict(A, B, ctx, sw, base, done) {
    let up = moveUp(A, B, ctx);
    if (!up || base.mode === 'INCOMPLETE') return null;
    let other = up.side === 'A' ? 'B' : 'A';
    let got = up.side === 'A' ? A : B, gave = up.side === 'A' ? B : A;
    let T = sw.verdict ? POINT_TOLERANCE : 0;
    let top = got.arr.find(a => slotOf(a) === up.slot);
    let share = a => a.type === 'Player' ? cornerstoneShare(a, sw) : 0;

    // An elite player worth at least the pick: the ordinary player rules.
    if (gave.arr.some(a => share(a) > 0 && +a.ovr >= ELITE_OVR && a.value >= plainValue(top) - EPS)) return null;

    let read = (pay, target, ceiling, extra) => {
      let w = windowRead(pay, target, ceiling, T, other, up.side);
      // windowRead names the side that is short-changed; when the offer is short that's the seller.
      let d = w.d, favored = w.d <= EPS ? null : w.short ? up.side : other;
      let note = '';
      if (extra && extra.needsFirst) {
        d = Math.max(d, SECOND_FIRST_DISTANCE);
        favored = up.side;
        note = `Add a second 1st-round pick, or a cornerstone in his prime, to what ${teamName(other)} receives.`;
      }
      let short = w.short ? `Increase ${teamName(other)} received package by ${w.amount.toFixed(4)} adjusted-value points. Picks count in full here; most players count for less.` : '';
      let over = w.d > EPS && !w.short && !note ? `Reduce ${teamName(other)} received package by ${w.amount.toFixed(4)} adjusted-value points.` : '';
      return done({ v: severity(d), gap: base.gap, distance: d, favored, mode: 'TOP_PICK',
        protectedSide: other, requiredTarget: target, fairMaximum: ceiling, short: w.short || !!note, amount: w.amount,
        correction: [note, short, over].filter(Boolean).join(' ') || 'No correction needed.' });
    };

    if (up.slot > TOP_LAST) {
      // 1.11 to 1.15: from the 1.10 price to the ordinary window, pick by pick.
      if (gave.arr.some(a => share(a) > 0) || (base.mode === 'DIRECTIONAL' && base.protectedSide === up.side)) return null;
      // The least and most the ordinary rules let the team moving up give, as a share of what it gets.
      let ends = [1 - FAIR_WINDOW, 1 / (1 - FAIR_WINDOW)];
      if (base.mode === 'DRAFT_ONLY' && base.requiredTarget) ends = [base.requiredTarget / got.adj, base.fairMaximum / got.adj];
      if (base.mode === 'DIRECTIONAL') ends = [gave.adj / base.fairMaximum, gave.adj / base.requiredTarget];
      let w = (up.slot - TOP_LAST) / (TOP_EASED - TOP_LAST), price = TOP_PRICE[TOP_LAST - 1];
      return read(gave.adj, got.adj * (price * (1 - w) + ends[0] * w),
        got.adj * (price * (1 + TOP_OVERPAY) * (1 - w) + ends[1] * w));
    }

    // 1.01 to 1.10: everything received, plus what each top pick costs above its value.
    let bestPick = Math.max(0, ...gave.arr.filter(a => a.type === 'Draft Pick').map(a => a.value));
    let price = plainValue(top) * TOP_PRICE[up.slot - 1];
    if (up.slot === 1) price = Math.max(price, bestPick + FIRST_PICK_EXTRA);
    let need = 0;
    got.sorted.forEach((a, i) => {
      let slot = slotOf(a);
      need += CREDIT[i] * (slot > TOP_LAST ? a.value : a === top ? price : plainValue(a) * TOP_PRICE[slot - 1]);
    });
    // A better player coming back too: never less than the ordinary player rules ask.
    if (base.protectedSide === up.side && base.mode === 'DIRECTIONAL') need = Math.max(need, base.requiredTarget);
    let offer = topOffer(gave.arr, price, bestPick, sw);
    let firsts = gave.arr.filter(isFirstRound).length;
    return read(offer.counts, need, need * (1 + TOP_OVERPAY),
      { needsFirst: up.slot <= SECOND_FIRST_THROUGH && firsts < 2 && !offer.stars });
  }

  function verdict(A, B, ctx) {
    let sw = switchesOf(ctx);
    let base = ordinaryVerdict(A, B, ctx);
    if (!sw.topPicks) return base;
    let done = v => ({ ...v, score: fairnessScore(v.distance) });
    return topPickVerdict(A, B, ctx, sw, base, done) || base;
  }

  function ordinaryVerdict(A, B, ctx) {
    let sw = switchesOf(ctx);
    let T = sw.verdict ? POINT_TOLERANCE : 0;
    let done = v => ({ ...v, score: v.mode === 'INCOMPLETE' ? 0 : fairnessScore(v.distance) });
    if (!A.adj || !B.adj) return done({ v: 'ADD ASSETS', gap: 0, distance: 0, favored: null, mode: 'INCOMPLETE', amount: 0, correction: '' });
    let gap = Math.abs(A.adj - B.adj) / Math.max(A.adj, B.adj);
    let all = [...A.arr, ...B.arr];
    let allDraft = all.length && all.every(a => a.type === 'Draft Pick');
    let hi = Math.max(A.adj, B.adj), lo = Math.min(A.adj, B.adj);
    let hiSide = A.adj > B.adj ? 'A' : B.adj > A.adj ? 'B' : null;

    function evenPath(mode) {
      let amount = Math.max(0, hi * (1 - FAIR_WINDOW) - T - lo);
      let d = amount / hi;
      let fair = d <= EPS, loSide = hiSide === 'A' ? 'B' : 'A';
      return done({ v: severity(d), gap, distance: d, favored: fair ? null : hiSide, mode, amount,
        correction: fair ? 'No correction needed.' : `Increase ${teamName(loSide)} received package by ${amount.toFixed(4)} adjusted-value points to enter the ${FAIR_WINDOW * 100}% window.` });
    }

    if (allDraft) {
      let ba = Math.max(...A.arr.map(x => x.value)), bb = Math.max(...B.arr.map(x => x.value));
      if (ba === bb) return evenPath('DRAFT_ONLY');
      let strongSide = ba > bb ? 'A' : 'B';
      let strong = strongSide === 'A' ? A : B, weak = strongSide === 'A' ? B : A;
      let weakSide = strongSide === 'A' ? 'B' : 'A';
      let best = Math.max(ba, bb), other = Math.min(ba, bb);
      let top = strong.arr.reduce((t, x) => x.value > t.value ? x : t);
      let prem = top.pick === '1.01' ? 1.15 : ['1.02', '1.03'].includes(top.pick) ? 1.08 : best > other * 1.08 ? 1.04 : 1;
      let target = strong.adj * prem, ceiling = target * (1 + FAIR_WINDOW);
      let w = windowRead(weak.adj, target, ceiling, T, strongSide, weakSide);
      return done({ v: severity(w.d), gap, distance: w.d, favored: w.favored, mode: 'DRAFT_ONLY',
        protectedSide: strongSide, requiredTarget: target, fairMaximum: ceiling, short: w.short, amount: w.amount,
        correction: correctionText(w, weakSide) });
    }

    let ca = candidate(A.arr, sw), cb = candidate(B.arr, sw);
    if ((ca && cb && ca.value === cb.value) || (!ca && !cb)) return evenPath(ca ? 'POSITIVE_PLAYER_TIE' : 'NO_ELIGIBLE_PLAYER');
    if (sw.verdict && ca && cb && ca.pos === cb.pos &&
        Math.abs(ca.value - cb.value) / Math.max(ca.value, cb.value) <= SWAP_WITHIN + EPS) {
      return evenPath('LIKE_FOR_LIKE_SWAP');
    }
    let protectedSide = !cb || (ca && ca.value > cb.value) ? 'A' : 'B';
    let pc = protectedSide === 'A' ? ca : cb;
    let protectedPkg = protectedSide === 'A' ? A.adj : B.adj;
    let counterPkg = protectedSide === 'A' ? B.adj : A.adj;
    let m = acquisitionMultiplier(pc, sw);
    let target = protectedPkg * m, ceiling = target * (1 + FAIR_WINDOW);
    let counterSide = protectedSide === 'A' ? 'B' : 'A';
    let w = windowRead(counterPkg, target, ceiling, T, protectedSide, counterSide);
    return done({ v: severity(w.d), gap, distance: w.d, favored: w.favored, mode: 'DIRECTIONAL',
      tier: pc.rank === 3 ? 'ELITE_QB' : pc.rank === 2 ? 'CORNERSTONE' : 'STANDARD',
      protectedSide, requiredTarget: target, fairMaximum: ceiling, short: w.short, amount: w.amount,
      correction: correctionText(w, counterSide) });
  }

  function correctionText(w, side) {
    if (w.d <= EPS) return 'No correction needed.';
    return `${w.short ? 'Increase' : 'Reduce'} ${teamName(side)} received package by ${w.amount.toFixed(4)} adjusted-value points.`;
  }

  function evaluate(sides, ctx) {
    let t = totals(sides, ctx);
    return { A: t.A, B: t.B, verdict: verdict(t.A, t.B, ctx) };
  }

  // Which changes drove the difference from an older ruleset: a change counts
  // when switching it off alone moves the gap (A.adj - B.adj) by at least 0.5
  // points or changes the verdict. changes = the ones the two rulesets differ
  // by (all of them unless given).
  const DRIVER_POINTS = 0.5;
  function drivers(sides, ctx, changes) {
    let full = evaluate(sides, ctx);
    let gapOf = r => r.A.adj - r.B.adj;
    let out = [];
    for (let c of changes || CHANGES) {
      let sw = { ...((ctx && ctx.switches) || {}), [c]: false };
      let r = evaluate(sides, { ...ctx, switches: sw });
      if (Math.abs(gapOf(full) - gapOf(r)) >= DRIVER_POINTS - EPS || r.verdict.v !== full.verdict.v) out.push(c);
    }
    return out;
  }

  // The compact result stored with a trade (trades.shadow) and checked by
  // accept-trade's validateShadow. ctx.curveId names the league curve used.
  const r6 = x => Math.round(x * 1e6) / 1e6;
  // ruleset: 'v4.4' (every change switched off), 'v5.0', 'v5.1', 'v5.2' or 'v5.3' (default).
  // against is the ruleset it's compared with (the trade's own). The drivers are
  // the changes the newer of the two has and the older doesn't.
  const ORDER = ['v4.4', 'v5.0', 'v5.1', 'v5.2', VERSION];
  function shadowResult(sides, ctx, ruleset, against) {
    let name = ORDER.includes(ruleset) ? ruleset : VERSION;
    let own = ORDER.includes(against) && against !== name ? against : name === 'v4.4' ? VERSION : 'v4.4';
    let [older, newer] = ORDER.indexOf(name) < ORDER.indexOf(own) ? [name, own] : [own, name];
    let on = r => switchesOf({ switches: switchesFor(r) });
    let differ = CHANGES.filter(c => on(newer)[c] && !on(older)[c]);
    let r = evaluate(sides, { ...ctx, switches: switchesFor(name) });
    let v = r.verdict;
    if (v.mode === 'INCOMPLETE') return null;
    return {
      engine: name,
      ruleset: name,
      curve_id: (ctx && ctx.curveId) || null,
      A: { raw: r6(r.A.raw), adj: r6(r.A.adj) },
      B: { raw: r6(r.B.raw), adj: r6(r.B.adj) },
      verdict: v.v,
      distance: r6(v.distance),
      mode: v.mode,
      tier: v.tier || null,
      favored: v.favored || null,
      drivers: drivers(sides, { ...ctx, switches: switchesFor(newer) }, differ),
      assets: { A: r.A.arr.map(a => r6(a.value)), B: r.B.arr.map(a => r6(a.value)) }
    };
  }

  const api = {
    VERSION, CHANGES, POINT_TOLERANCE, SWAP_WITHIN, DEFAULT_CURVE, CORNERSTONE_AGES, switchesFor,
    cornerstoneShare: (a, ctx) => cornerstoneShare(a, switchesOf(ctx)),
    erf, pickValue, pickBase: (a, ctx) => pickBase(a, switchesOf(ctx)), geometricPick, tierAverage, roundAverage,
    usualCap, curveGroup, contract: (a, ctx) => contract(a, ctx, switchesOf(ctx)),
    aging: (a, ctx) => aging(a, switchesOf(ctx)), durability: (a, ctx) => durability(a, switchesOf(ctx)),
    playerValue: (a, ctx) => playerParts(a, ctx, switchesOf(ctx)).value,
    TOP_PRICE, values, totals, verdict, evaluate, drivers, fairnessScore, shadowResult
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ValuationV5 = api;
})(typeof window !== 'undefined' ? window : this);
