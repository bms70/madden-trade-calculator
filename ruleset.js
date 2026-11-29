/*
 * Madden League Trade Calculator - which ruleset the calculator uses (Web v5.0)
 *
 * Two engines load: valuation.js (Ruleset v4.4, frozen) and valuation-v5.js
 * (Ruleset v5.0). This file decides which one is official on the page and
 * points the calculator's totals() and verdict() at it:
 *   - League mode: the league's official ruleset (league_lookup; 'v5.0' unless
 *     the site owner switched the league back to 'v4.4').
 *   - A commissioner correction: the trade's own ruleset (set by
 *     commissioner.js while correcting).
 *   - Practice mode: v5.0.
 * The other ruleset runs in shadow (league-mode.js buildShadow).
 *
 * Load order: valuation.js, valuation-v5.js, league-mode.js, ruleset.js,
 * calculator-ui.js. The v4.4 functions are kept before totals and verdict are
 * replaced; valuation.js itself is not changed.
 */

(function () {
  'use strict';

  const V44 = { totals: window.totals, verdict: window.verdict };
  const RULESETS = ['v4.4', 'v5.0'];

  const ruleset = {
    practice: 'v5.0',          // Practice mode's ruleset
    correction: null           // the trade's ruleset while correcting
  };

  function official() {
    if (ruleset.correction) return ruleset.correction;
    let LM = window.LeagueMode;
    if (LM && LM.isLeague() && LM.state.entered) {
      let r = LM.state.entered.officialRuleset;
      return RULESETS.includes(r) ? r : 'v5.0';
    }
    return ruleset.practice;
  }

  function other(r) {
    return (r || official()) === 'v5.0' ? 'v4.4' : 'v5.0';
  }

  function curve() {
    let LM = window.LeagueMode;
    let c = LM && LM.isLeague() && LM.state.curve && LM.state.curve.curve;
    return c || null;
  }

  // Asset values before posture: what the posture warnings are judged on.
  function preSides() {
    if (official() === 'v4.4' || !window.ValuationV5) return { A: V44.totals('A').arr, B: V44.totals('B').arr };
    let v = window.ValuationV5.values(state, { curve: curve(), switches: { posture: false } });
    return { A: v.A, B: v.B };
  }

  // The posture FYI for this trade (null when not available).
  function postureSnapshot() {
    let LM = window.LeagueMode;
    if (!LM || !LM.isLeague() || !LM.teamsReady()) return null;
    return LM.postureSnapshot(preSides());
  }

  function v5ctx() {
    return { curve: curve(), posture: postureSnapshot() };
  }

  // The calculator's totals(side) and verdict(A, B), on the official ruleset.
  window.totals = function (side) {
    if (official() === 'v4.4' || !window.ValuationV5) return V44.totals(side);
    return window.ValuationV5.totals(state, v5ctx())[side];
  };

  window.verdict = function (A, B) {
    if (official() === 'v4.4' || !window.ValuationV5) return V44.verdict(A, B);
    return window.ValuationV5.verdict(A, B, v5ctx());
  };

  // Position choices: v5.0 values long snappers.
  function positions() {
    let list = Object.keys(POS);
    return official() === 'v5.0' ? list.concat('LS') : list;
  }

  window.Ruleset = {
    state: ruleset,
    official,
    other,
    curve,
    preSides,
    postureSnapshot,
    positions,
    v44: V44
  };
})();
