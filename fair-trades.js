/*
 * Madden League Trade Calculator - Fair Trades lessons
 *
 * The Fair Trades tab teaches how to build a fair trade with made-up trades.
 * Each lesson starts from a bad trade; Try it loads it into the calculator in
 * Practice mode, so nothing can be logged, and the member fixes it. A lesson
 * bar above the trade says what to do and when it's done.
 *
 * Lesson trades use the calculator's own fields, so the verdicts come from the
 * live engine. tests/web-league-mode.test.js checks that each bad trade still gets
 * the verdict shown here and each fair version is still FAIR: after a ruleset
 * change, a lesson that no longer holds fails that test.
 *
 * A lesson trade never reaches a league: switching to League mode ends the
 * lesson and clears it (guard(), called at the start of render()).
 *
 * Loaded after calculator-ui.js. Uses $, esc, state, emptyAsset, render.
 */

(function () {
  'use strict';

  const player = (name, pos, ovr, age, dev, years) => ({
    type: 'Player', name, pos, ovr: String(ovr), age: String(age), dev, years: String(years),
    league: '5', current: 'Starter', projected: 'Starter'
  });
  // round 1: '1.12'; rounds 2-3: tier label plus the pick number; 4-7: '4th'.
  const pick = (label, number) => ({
    type: 'Draft Pick', pick: label, timing: 'Current draft', pick_number: String(number)
  });

  const starEdge = player('Star EDGE', 'EDGE', 90, 26, 'Superstar', 3);
  const corner = player('Your target CB', 'CB', 81, 27, 'Star', 3);
  const tackle = player('Your OT', 'OT', 82, 27, 'Star', 3);
  const tackleDT = player('Solid DT', 'DT', 78, 27, 'Normal', 2);
  const back = player('Young HB', 'HB', 82, 24, 'Star', 3);

  // want: what the other team gives (the player you're after).
  // bad / fair: what your team gives.
  const LESSONS = [
    {
      id: 'quantity',
      title: "Six good players don't buy a star",
      want: starEdge,
      wantText: '90 OVR Superstar EDGE, age 26',
      bad: ['CB', 'DT', 'S', 'LB', 'TE', 'OT'].map(pos => player(`Your ${pos}`, pos, 78, 27, 'Normal', 2)),
      badText: 'Six 78 OVR starters',
      verdict: 'LEAGUE-BREAKING',
      why: "Each extra player counts for less than the one before him, and a young Superstar costs extra. Even six of them aren't close.",
      fair: [pick('1.12', 12), pick('Mid 2nd', 16)],
      fairText: 'Round 1 Pick 12 and Round 2 Pick 48',
      hint: 'Swap the pile for one big piece, like a first-round pick, then add something small.'
    },
    {
      id: 'even',
      title: "Even isn't fair",
      want: corner,
      wantText: '81 OVR Star CB, age 27',
      bad: [tackle],
      badText: 'Your 82 OVR Star OT, age 27',
      verdict: 'UNFAIR',
      why: "The two players are worth almost the same, but you're getting the better one. Whoever gets the best player pays extra.",
      fair: [tackle, pick('5th', 16)],
      fairText: 'Your OT and a 5th-round pick',
      hint: "You're only a little short. Add one small piece to your side."
    },
    {
      id: 'late-picks',
      title: "Late picks don't add up",
      want: tackleDT,
      wantText: '78 OVR DT, age 27',
      bad: [pick('4th', 16), pick('5th', 10), pick('5th', 20), pick('6th', 10), pick('6th', 20), pick('7th', 16)],
      badText: 'Six picks from rounds 4 to 7',
      verdict: 'UNFAIR',
      why: 'Picks after round 3 are worth very little, and stacking them makes each one count for less.',
      fair: [pick('Mid 3rd', 12), pick('4th', 16)],
      fairText: 'Round 3 Pick 76 and a 4th-round pick',
      hint: 'Trade the pile for one better pick. Try the 3rd round.'
    },
    {
      id: 'overpay',
      title: "Overpaying isn't fair either",
      want: back,
      wantText: '82 OVR Star HB, age 24',
      bad: [pick('1.28', 28)],
      badText: 'Round 1 Pick 28',
      verdict: 'LEAGUE-BREAKING',
      why: 'A fair price has a ceiling. Even a late 1st is far more than this back is worth, so the trade favors the other team.',
      fair: [pick('Mid 2nd', 16)],
      fairText: 'Round 2 Pick 48',
      hint: "You're giving too much. Look at a 2nd-round pick instead."
    }
  ];

  const lesson = { active: null, targetId: null, answer: false, fromLeague: false };

  const find = id => LESSONS.find(l => l.id === id) || null;

  function build(spec) {
    return Object.assign(emptyAsset(), spec);
  }

  // Fills the calculator: your team (left box) gives list, the other team the player.
  function fill(l, list) {
    let target = build(l.want);
    state = { A: [target], B: list.map(build) };
    lesson.targetId = target.id;
  }

  function correcting() {
    return !!(window.CommissionerArea && window.CommissionerArea.isCorrecting());
  }

  function openCalculator() {
    let tab = document.querySelector('.tab[data-tab="calc"]');
    if (tab) tab.click();
    let bar = $('#lessonBar');
    if (bar && bar.scrollIntoView) bar.scrollIntoView({ block: 'start' });
  }

  function start(id) {
    let l = find(id);
    if (!l) return false;
    let LM = window.LeagueMode;
    if (!lesson.active) lesson.fromLeague = !!(LM && LM.isLeague());
    lesson.active = null;
    if (LM && LM.isLeague()) LM.practice();
    lesson.active = l.id;
    lesson.answer = false;
    fill(l, l.bad);
    render();
    openCalculator();
    return true;
  }

  function showAnswer() {
    let l = find(lesson.active);
    if (!l) return;
    lesson.answer = true;
    fill(l, l.fair);
    render();
  }

  // Ends the lesson: its trade is cleared and the member goes back to League
  // if that's where they came from.
  function end() {
    if (!lesson.active) return;
    let back = lesson.fromLeague;
    lesson.active = null;
    lesson.fromLeague = false;
    state = { A: [], B: [] };
    if (back && window.LeagueMode) window.LeagueMode.league();
    render();
  }

  // Called first in render(): a lesson trade must not reach League mode, or a
  // commissioner's correction (which has already put its own trade in place).
  function guard() {
    if (!lesson.active) return;
    if (correcting()) { lesson.active = null; lesson.fromLeague = false; return; }
    if (window.LeagueMode && window.LeagueMode.isLeague()) {
      lesson.active = null;
      lesson.fromLeague = false;
      state = { A: [], B: [] };
    }
  }

  // Is the player the lesson is about still the one being traded for?
  function targetKept(l) {
    let t = state.A.find(a => a.id === lesson.targetId);
    return !!t && state.A.length === 1 &&
      ['type', 'pos', 'ovr', 'age', 'dev', 'years', 'league', 'current', 'projected'].every(k => String(t[k]) === String(l.want[k]));
  }

  function message(l, v) {
    if (lesson.answer) return v === 'FAIR' ? 'This is one fair version. There are others: change it and see.' : l.hint;
    if (v === 'FAIR') {
      return targetKept(l)
        ? "That's FAIR. Nice work."
        : `That's FAIR, but it's a different deal now. Keep the other side as it was: the ${l.wantText}.`;
    }
    return l.hint;
  }

  function paint(v) {
    let bar = $('#lessonBar');
    if (!bar) return;
    let l = find(lesson.active);
    bar.hidden = !l;
    if (!l) return;
    let n = LESSONS.indexOf(l) + 1;
    $('#lessonTitle').textContent = `Lesson ${n}: ${l.title}`;
    $('#lessonText').textContent = `You want the ${l.wantText}. Change what your team gives until the verdict is FAIR.`;
    $('#lessonHint').textContent = message(l, v);
    bar.classList.toggle('solved', v === 'FAIR' && (lesson.answer || targetKept(l)));
    $('#lessonNext').hidden = n >= LESSONS.length;
  }

  function cardsHtml() {
    return LESSONS.map((l, i) => `
      <article class="rulecard lesson-card">
        <h2>${i + 1}. ${esc(l.title)}</h2>
        <p><b>You want:</b> ${esc(l.wantText)}</p>
        <div class="lesson-row bad"><span><b>Bad offer:</b> ${esc(l.badText)}</span><strong class="lesson-verdict ${l.verdict.toLowerCase()}">${esc(l.verdict)}</strong></div>
        <p>${esc(l.why)}</p>
        <div class="lesson-row good"><span><b>Fair offer:</b> ${esc(l.fairText)}</span><strong class="lesson-verdict fair">FAIR</strong></div>
        <button type="button" class="btn lesson-try" data-lesson="${l.id}">Try it</button>
      </article>`).join('');
  }

  // Try it replaces the trade on the calculator, so a trade in progress needs
  // a second click.
  function tryIt(button) {
    if (correcting()) {
      $('#lessonStatus').textContent = 'Finish or cancel the correction on the Calculator tab first.';
      return;
    }
    let busy = !lesson.active && (state.A.length || state.B.length);
    if (busy && button.dataset.sure !== 'yes') {
      button.dataset.sure = 'yes';
      button.textContent = 'Replace your current trade?';
      $('#lessonStatus').textContent = 'You have a trade on the Calculator tab. Select the button again to replace it.';
      return;
    }
    button.dataset.sure = '';
    button.textContent = 'Try it';
    $('#lessonStatus').textContent = '';
    start(button.dataset.lesson);
  }

  function init() {
    let list = $('#lessonList');
    if (list) list.innerHTML = cardsHtml();
    for (let b of document.querySelectorAll('.lesson-try')) b.onclick = () => tryIt(b);
    if ($('#lessonAnswer')) $('#lessonAnswer').onclick = showAnswer;
    if ($('#lessonRestart')) $('#lessonRestart').onclick = () => start(lesson.active);
    if ($('#lessonNext')) $('#lessonNext').onclick = () => {
      let next = LESSONS[LESSONS.findIndex(l => l.id === lesson.active) + 1];
      if (next) start(next.id);
    };
    if ($('#lessonEnd')) $('#lessonEnd').onclick = end;
    let open = $('#openFairTrades');
    if (open) open.onclick = () => document.querySelector('.tab[data-tab="fair"]')?.click();
  }

  window.FairTrades = Object.freeze({
    LESSONS,
    state: lesson,
    init,
    start,
    showAnswer,
    end,
    guard,
    paint,
    tryIt,
    targetKept
  });

  init();
  render();
})();
