/*
 * Madden League Trade Calculator - which ruleset the calculator uses (Web v5.0, v5.3)
 *
 * Two engines load: valuation.js (Ruleset v4.4, frozen) and valuation-v5.js
 * (Ruleset v5.3, or v5.2 to v5.0 with its newer switches off). This file decides which one is official on the page and
 * points the calculator's totals() and verdict() at it:
 *   - League mode: the league's official ruleset (league_lookup; 'v5.3' unless
 *     the site owner switched the league back to the one before it).
 *   - A commissioner correction: the trade's own ruleset (set by
 *     commissioner.js while correcting).
 *   - Practice mode: v5.3.
 * Another ruleset runs in shadow (league-mode.js buildShadow): the one before the
 * latest for a trade on the latest, and the latest for a trade on any older one.
 * The database says the same (ruleset_compared_with).
 *
 * Load order: valuation.js, valuation-v5.js, league-mode.js, ruleset.js,
 * calculator-ui.js. The v4.4 functions are kept before totals and verdict are
 * replaced; valuation.js itself is not changed.
 */

(function () {
  'use strict';

  const V44 = { totals: window.totals, verdict: window.verdict };
  const LATEST = 'v5.3';
  const RULESETS = ['v4.4', 'v5.0', 'v5.1', 'v5.2', LATEST];
  const PREVIOUS = RULESETS[RULESETS.length - 2];     // the comparison, and what Owner mode switches back to
  const isV5 = r => /^v5\./.test(r || '');

  const ruleset = {
    practice: LATEST,          // Practice mode's ruleset
    correction: null           // the trade's ruleset while correcting
  };

  function official() {
    if (ruleset.correction) return ruleset.correction;
    let LM = window.LeagueMode;
    if (LM && LM.isLeague() && LM.state.entered) {
      let r = LM.state.entered.officialRuleset;
      return RULESETS.includes(r) ? r : LATEST;
    }
    return ruleset.practice;
  }

  function other(r) {
    return (r || official()) === LATEST ? PREVIOUS : LATEST;
  }

  function curve() {
    let LM = window.LeagueMode;
    let c = LM && LM.isLeague() && LM.state.curve && LM.state.curve.curve;
    return c || null;
  }

  // The engine switches for the official v5 ruleset (none for v5.3).
  function v5switches() {
    return window.ValuationV5.switchesFor(official());
  }

  // Asset values before posture: what the posture warnings are judged on.
  function preSides() {
    if (official() === 'v4.4' || !window.ValuationV5) return { A: V44.totals('A').arr, B: V44.totals('B').arr };
    let v = window.ValuationV5.values(state, { curve: curve(), switches: Object.assign({}, v5switches(), { posture: false }) });
    return { A: v.A, B: v.B };
  }

  // The posture FYI for this trade (null when not available).
  function postureSnapshot() {
    let LM = window.LeagueMode;
    if (!LM || !LM.isLeague() || !LM.teamsReady()) return null;
    return LM.postureSnapshot(preSides());
  }

  function v5ctx() {
    let LM = window.LeagueMode;
    return { curve: curve(), posture: postureSnapshot(), switches: v5switches(),
             controls: LM && LM.isLeague() && LM.controls ? LM.controls() : null };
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

  // Position choices: v5 values long snappers.
  function positions() {
    let list = Object.keys(POS);
    return isV5(official()) ? list.concat('LS') : list;
  }

  // From v5.2 a future 1st, 2nd or 3rd has one value per round, so nobody picks
  // Early, Mid or Late. Earlier rulesets (a correction) still ask.
  function oneFutureValue(r) {
    let used = r || official();
    return isV5(used) && used !== 'v5.0' && used !== 'v5.1';
  }

  window.Ruleset = {
    LATEST,
    PREVIOUS,
    RULESETS,
    isV5,
    oneFutureValue,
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
