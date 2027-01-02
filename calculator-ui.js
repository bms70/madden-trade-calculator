/*
 * Madden League Trade Calculator - calculator UI
 *
 * Shared DOM helpers, calculator state, rendering, the accepted-Trade snapshot
 * builder, and calculator event wiring. Valuation logic lives in valuation.js.
 *
 * PERSISTENCE BOUNDARY: buildTradeSnapshot() defines the frozen accepted-Trade
 * snapshot. Its field names are a contract with storage.js and the database;
 * do not rename, add or remove fields here without a coordinated backend and
 * migration change. Web v2.0/v2.1: the snapshot is the v1.5.0 snapshot with
 * web_release "v2.1" ("v2.0" before v2.1); league-mode.js adds the league fields on submission and
 * swaps team names into the displayed text only (never the stored text).
 * Web v3.0: web_release "v3.0", and each asset adds pick_id (the chosen
 * draft pick in League mode when the league tracks picks; null otherwise).
 * Web v3.1: web_release "v3.1", and each asset adds pick_number (the actual
 * pick, 1-32, for a current-draft pick; null otherwise). The stored pick
 * label stays the Ruleset v4.4 value key ("1.14", "Mid 2nd", "Future Early
 * 1st", "5th"), so valuation is unchanged.
 * Web v4.0: web_release "v4.0". The trade snapshot is otherwise unchanged; the
 * League submission adds the posture FYI shown (league-mode.js).
 * Practice mode doesn't log trades.
 *
 * Initial render() runs at the end of this file, so everything render() calls
 * must be declared in this file or in valuation.js.
 */

// ----------------------------------------------------------------------------
// Shared DOM helpers
// ----------------------------------------------------------------------------

const $=s=>document.querySelector(s),
  $$=s=>[...document.querySelectorAll(s)];

// ----------------------------------------------------------------------------
// Calculator state
// ----------------------------------------------------------------------------

let uid=0,
  state={A:[],B:[]};

let loggingTrade=false;

let lastLoggedSnapshotKey=null;
// After a submit the traded picks have moved owner. The "Whose pick" lists
// are refreshed once the trade is edited, not straight away, so the logged
// trade keeps showing what was submitted (no "Choose whose pick" notice and
// no pick swapped for another).
let picksStale=false;

// ----------------------------------------------------------------------------
// Asset model and HTML helpers
// ----------------------------------------------------------------------------

function emptyAsset() {
  return {
    id:++uid,
    type:'Player',
    name:'',
    pick:'1.01',
    timing:'Current draft',
    ovr:'',
    age:'',
    pos:'QB',
    dev:'Normal',
    cap:'',
    years:'',
    league:'',
    current:'',
    projected:'',
    pick_id:'',
    pick_number:'',
    injury:'',      // Web v4.5: injury rating (League mode; Ruleset v5 uses it)
    source:null     // Web v4.5: { roster_id, snapshot_id, filled, edited } when chosen with the picker
  }
}

// ----------------------------------------------------------------------------
// Draft pick entry (Web v3.1): Timing -> Round -> Pick number (current draft)
// or nothing more (future; before Ruleset v5.2, Early / Mid / Late). The pick
// label (a.pick) stays the Ruleset v4.4 value key, built from those answers. Current-draft 2nd and 3rd round
// picks map to Early (1-10), Mid (11-21) or Late (22-32); rounds 4-7 have one
// value per round.
// ----------------------------------------------------------------------------

const PICK_TIMINGS=['Current draft','Next year','Two years away'];
// Depth-chart spots whose first player counts as a starter (also in How to Use).
const STARTERS='QB1, RB1, FB1, WR1, WR2, TE1, LT1, LG1, C1, RG1, RT1, LEDG1, REDG1, DT1, DT2, WILL1, MIKE1, SAM1, CB1, CB2, FS1, SS1, K1, P1, LS1';

// Ruleset v5.3: the team moving up to 1.01-1.15 pays the top-pick price.
function topPickRead(v){
  return `Moving up to a top pick: ${teamName(v.protectedSide)} is owed the top-pick price.`;
}

function ordinalRound(r) {
  return {1:'1st',2:'2nd',3:'3rd'}[r]||`${r}th`
}

function tierForNumber(n) {
  return n<=10?'Early':n<=21?'Mid':'Late'
}

function tierStart(tier) {
  return {Early:1,Mid:11,Late:22}[tier]||11
}

function pad2(n) {
  return String(n).padStart(2,'0')
}

// The parts behind a pick label: { timing, round, number, tier }.
// timing is the effective timing (pickTiming); number is set for the
// current draft, tier for future rounds 1-3.
function pickParts(a) {
  let timing=pickTiming(a),
    label=String(a.pick||''),
    saved=Number(a.pick_number),
    round=1,
    tier=null,
    number=null,
    m;
  if((m=/^1\.(\d{2})$/.exec(label))) { round=1; number=Number(m[1]); }
  else if((m=/^Future (Early|Mid|Late) 1st$/.exec(label))) { round=1; tier=m[1]; }
  else if(label==='Future 1st - Unknown') { round=1; tier='Unknown'; }
  else if((m=/^(Early|Mid|Late) (2nd|3rd)$/.exec(label))) { round=m[2]==='2nd'?2:3; tier=m[1]; }
  else if((m=/^([4-7])th$/.exec(label))) { round=Number(m[1]); }
  if(timing==='Current draft') {
    if(number===null) {
      let fits=Number.isInteger(saved)&&saved>=1&&saved<=32&&(!tier||tierForNumber(saved)===tier);
      number=fits?saved:(tier?tierStart(tier):1);
    }
    tier=null;
  } else {
    number=null;
    if(round>3)tier=null;
    else if(!tier)tier='Mid';
  }
  return {timing,round,number,tier}
}

function pickLabelFor(p) {
  if(p.timing==='Current draft') {
    if(p.round===1)return `1.${pad2(p.number)}`;
    if(p.round<=3)return `${tierForNumber(p.number)} ${ordinalRound(p.round)}`;
    return ordinalRound(p.round);
  }
  if(p.round===1)return p.tier==='Unknown'?'Future 1st - Unknown':`Future ${p.tier||'Mid'} 1st`;
  if(p.round<=3)return `${p.tier==='Unknown'?'Mid':(p.tier||'Mid')} ${ordinalRound(p.round)}`;
  return ordinalRound(p.round);
}

// Ruleset v5.2: a future 1st, 2nd or 3rd has one value, the average of its
// round, so there's no Early / Mid / Late to choose.
function flatFuture(a) {
  return pickTiming(a)!=='Current draft'&&!!(window.Ruleset&&window.Ruleset.oneFutureValue())
}

// The label stored for a pick. A flat future pick always gets the neutral one
// (Unknown 1st, Mid 2nd or 3rd), which Ruleset v4.4 can still value in shadow.
function storedPick(a) {
  if(a.type!=='Draft Pick'||!flatFuture(a))return a.pick;
  let p=pickParts(a);
  return pickLabelFor({...p,tier:p.round===1?'Unknown':'Mid'})
}

// Applies one pick field change ('timing', 'round', 'pick_number', 'tier').
function setPickPart(a,k,value) {
  let p=pickParts(a);
  if(k==='timing') {
    let next=PICK_TIMINGS.includes(value)?value:'Current draft';
    if(p.timing==='Current draft'&&next!=='Current draft')p.tier=p.round<=3?tierForNumber(p.number):null;
    if(p.timing!=='Current draft'&&next==='Current draft')p.number=p.tier&&p.tier!=='Unknown'?tierStart(p.tier):(p.round===1?16:1);
    p.timing=next;
  }
  if(k==='round') {
    p.round=Math.min(7,Math.max(1,Number(value)||1));
    if(p.timing==='Current draft'&&!p.number)p.number=1;
    if(p.timing!=='Current draft')p.tier=p.round<=3?(p.tier&&(p.round===1||p.tier!=='Unknown')?p.tier:'Mid'):null;
  }
  if(k==='pick_number')p.number=Math.min(32,Math.max(1,Number(value)||1));
  if(k==='tier')p.tier=value;
  a.timing=p.timing;
  a.pick=pickLabelFor(p);
  a.pick=storedPick(a);
  a.pick_number=p.timing==='Current draft'?String(p.number):'';
}

// How a current-draft pick is shown: its round and its number in the whole draft,
// so the first pick of round 2 is "Round 2 Pick 33". Display only: pick_number
// (1-32 within the round) and the value key stay as they are.
function overallPick(round,number) {
  return (round-1)*32+Number(number)
}

function pickName(round,number) {
  return `Round ${round} Pick ${overallPick(round,number)}`
}

// "Round 2 Pick 46" (current draft) or the label ("Future 1st", "2nd", "5th"; with
// Early / Mid / Late under a ruleset before v5.2).
function pickTitle(a) {
  let p=pickParts(a);
  if(flatFuture(a))return `${p.round===1?'Future ':''}${ordinalRound(p.round)}`;
  return p.timing==='Current draft'?pickName(p.round,p.number):pickLabelFor(p)
}

function pickFieldsHtml(a) {
  let p=pickParts(a),
    sel=(k,list,val)=>`<select data-k="${k}">${list.map(([v,t])=>`<option value="${v}"${String(v)===String(val)?' selected':''}>${t}</option>`).join('')}</select>`,
    html=`<label>Timing${sel('timing',PICK_TIMINGS.map(t=>[t,t]),p.timing)}</label>`+
      `<label>Round${sel('round',[1,2,3,4,5,6,7].map(r=>[r,`Round ${r}`]),p.round)}</label>`;
  if(p.timing==='Current draft') {
    html+=`<label>Pick number${sel('pick_number',Array.from({length:32},(_,i)=>[i+1,`Pick ${overallPick(p.round,i+1)}`]),p.number)}</label>`;
  } else if(p.round<=3&&!flatFuture(a)) {
    let tiers=p.round===1?['Early','Mid','Late','Unknown']:['Early','Mid','Late'];
    html+=`<label>Projected${sel('tier',tiers.map(t=>[t,t]),p.tier)}</label>`;
  }
  return html
}

// Ruleset v4.4 Fairness Score read: score plus which side the trade favours.
// Display only: a trade outside the window never shows 100, even when its
// exact score rounds there.
function scoreText(v,digits=0) {
  if(!v.favored)return '100';
  let cap=digits?99.9:99;
  return Math.min(cap,v.score).toFixed(digits)
}

function fairnessRead(v) {
  let score=scoreText(v,1);
  return v.favored
    ? `${score} / 100. Favors ${teamName(v.favored)}; ${(v.distance*100).toFixed(1)}% outside the FAIR window.`
    : `${score} / 100. Inside the FAIR window.`
}

function opts(list,val) {
  return list.map(x=>`<option ${x===val?'selected':''}>${x}</option>`).join('')
}

function esc(s) {
  return String(s??'').replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]))
}

function escAttr(s) {
  return esc(s).replace(/"/g,'&quot;')
}

// Every word typed has to appear in the player's label, ignoring case,
// accents and punctuation: "stingley", "cb 94" and "d'andre" all work.
function pickerWords(text) {
  return String(text??'').normalize('NFD').replace(/[\u0300-\u036f.'\u2019-]/g,'').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)
}

function pickerMatches(label,text) {
  let have=pickerWords(label);
  return pickerWords(text).every(w=>have.some(h=>h.startsWith(w)))
}

// Web v3.0: "Whose pick" in League mode (league-mode.js pickField).
function pickFieldHtml(side,a) {
  let f=window.LeagueMode?window.LeagueMode.pickField(side,a):{tracking:false};
  if(!f.tracking)return '';
  let options=f.loading?'<option value="">Loading picks...</option>'
    :!f.choices.length?`<option value="">${esc(f.empty)}</option>`
    :(f.selected?'':'<option value="">Choose...</option>')+f.choices.map(c=>`<option value="${esc(c.value)}"${c.value===f.selected?' selected':''}>${esc(c.label)}</option>`).join('');
  return `<label>Whose pick<select data-k="pick_id">${options}</select></label>`
}

function pickMeta(side,a) {
  let f=window.LeagueMode?window.LeagueMode.pickField(side,a):{tracking:false};
  if(!f.tracking||f.loading)return '';
  let chosen=f.choices.find(c=>c.value===f.selected);
  return chosen?` · ${chosen.label.split(' · ')[1]}`:f.choices.length?' · choose whose pick':' · not owned';
}

// Web v4.5 (League mode): "Pick a player" from the giving team's players,
// the injury rating, and an "edited" marker on fields changed after a pick.
function pickerHtml(side,a) {
  let p=window.LeagueMode?window.LeagueMode.pickerFor(side):{enabled:false};
  if(!p.enabled)return '';
  let hint=p.loading?'Loading players...':p.error?p.error:!p.options.length?'No players in the current export':`${p.team} players`;
  let picked=a.source&&a.source.roster_id?' picked':'';
  let off=p.loading||!p.options.length;
  // The page's own list (not a browser datalist, which some browsers and
  // phones don't show or don't report a choice from).
  return `<div class="picker${picked}"><label>Pick a player<input type="text" data-k="pick_player" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="roster-${a.id}" placeholder="${esc(off?hint:`Search ${hint}`)}" autocomplete="off" autocapitalize="none" spellcheck="false"${off?' disabled':''}></label><div class="picker-list" id="roster-${a.id}" role="listbox" aria-label="${esc(hint)}" hidden>${p.options.map(o=>`<button type="button" role="option" tabindex="-1" class="picker-option" data-pick="${escAttr(o)}">${esc(o)}</button>`).join('')}<div class="picker-none" hidden>No player matches. Fill in the fields by hand, or check the team.</div></div></div>`
}

function fieldLabel(a,k,label) {
  let edited=a.source&&Array.isArray(a.source.edited)&&a.source.edited.includes(k);
  return `${label}${edited?' <span class="edited-mark">edited</span>':''}`
}

// Both roles are required for every player: without them a pile of backups
// would count as if every one of them started. Corrections are exempt, so a
// trade logged before this rule can still be corrected.
function needsRoles(a) {
  return a.type==='Player'&&(!a.current||!a.projected)&&!window.CommissionerArea?.isCorrecting()
}

function rolesMissing() {
  return [...state.B,...state.A].filter(needsRoles)
}

function rolesText(list) {
  let who=a=>a.name||(a.ovr?`${a.ovr} OVR ${a.pos}`:'the new player');
  return list.length>2?`${list.length} players still need both roles`:`Choose both roles for ${list.map(who).join(' and ')}`
}

function roleHtml(a,k,label) {
  let missing=!a[k]&&needsRoles(a);
  return `<label${missing?' class="role-needed"':''}>${label}<select data-k="${k}"><option value="">${missing?'Choose':''}</option>${opts(['Starter','Backup'],a[k])}</select></label>`
}

function injuryHtml(a) {
  if(!window.LeagueMode||!window.LeagueMode.isLeague())return '';
  return `<label title="Optional. A rating below 88 lowers the value a little under Ruleset v5.3.">${fieldLabel(a,'injury','Injury rating')}<input type="number" min="0" max="99" step="1" inputmode="numeric" data-k="injury" value="${esc(a.injury??'')}"></label>`
}

function card(a,side,val) {
  let label=a.type==='Draft Pick'?pickTitle(a):(a.name||'Player'),
    meta=a.type==='Draft Pick'?`Draft Pick · ${a.timing}${pickMeta(side,a)}`:`${a.pos} · ${a.ovr||'—'} OVR · ${a.dev}${needsRoles(a)?' · set roles':''}`;
  return `<div class="asset" data-id="${a.id}" data-side="${side}"><button type="button" class="summary toggle"><div><div class="aname">${esc(label)}</div><div class="meta">${esc(meta)}</div></div><div class="aval">${val?val.toFixed(1):'—'}</div></button><div class="editor"><div class="fields"><label>Asset type<select data-k="type">${opts(['Player','Draft Pick'],a.type)}</select></label>${a.type==='Draft Pick'?`${pickFieldsHtml(a)}${pickFieldHtml(side,a)}`:`${pickerHtml(side,a)}<label>${fieldLabel(a,'name','Player name')}<input data-k="name" value="${esc(a.name)}"></label><label>${fieldLabel(a,'ovr','OVR')}<input type="number" min="0" max="99" data-k="ovr" value="${a.ovr}"></label><label>${fieldLabel(a,'age','Age')}<input type="number" min="18" max="60" data-k="age" value="${a.age}"></label><label>${fieldLabel(a,'pos','Position')}<select data-k="pos">${opts(window.Ruleset?window.Ruleset.positions():Object.keys(POS),a.pos)}</select></label><label>${fieldLabel(a,'dev','Dev trait')}<select data-k="dev">${opts(Object.keys(DEV),a.dev)}</select></label><label>${fieldLabel(a,'cap','Cap hit $M')}<input type="number" min="0" data-k="cap" value="${a.cap}"></label><label>${fieldLabel(a,'years','Years left')}<input type="number" min="1" max="10" step="1" inputmode="numeric" data-k="years" value="${a.years}"></label><label>${fieldLabel(a,'league','Years in league')}<input type="number" min="0" max="40" data-k="league" value="${a.league}"></label>${roleHtml(a,'current','Current role')}${roleHtml(a,'projected','Projected role')}<details class="starter-hint"><summary>Who counts as a starter?</summary><p>The player listed first at his depth-chart spot: ${STARTERS}. Everyone else is a backup. <b>Current role</b> is his spot now; <b>Projected role</b> is his spot on the new team.</p></details>${injuryHtml(a)}`}</div><div class="acts"><button type="button" class="btn remove">Remove</button><button type="button" class="btn done">Done</button></div></div></div>`
}

// ----------------------------------------------------------------------------
// Accepted-Trade snapshot (frozen schema) and duplicate-state key
// ----------------------------------------------------------------------------

function snapshotAsset(asset) {
  return {
    id: asset.id,
    type: asset.type,
    name: asset.name,
    pick: storedPick(asset),
    timing: asset.timing,
    ovr: asset.ovr,
    age: asset.age,
    pos: asset.pos,
    dev: asset.dev,
    cap: asset.cap,
    years: asset.years,
    league: asset.league,
    current: asset.current,
    projected: asset.projected,
    value: asset.value,
    pick_id: asset.type==='Draft Pick'&&asset.pick_id ? asset.pick_id : null,
    pick_number: asset.type==='Draft Pick'&&pickTiming(asset)==='Current draft' ? pickParts(asset).number : null,
    // Web v4.5: injury rating and the picker's record (players only).
    injury: asset.type==='Player' ? String(asset.injury??'') : '',
    source: asset.type==='Player'&&asset.source ? asset.source : null
  };
}

function tradeSnapshotKey(snapshot) {
  if(!snapshot)return null;
  return JSON.stringify({
    web_release:snapshot.web_release,
    ruleset_version:snapshot.ruleset_version,
    user_team_assets:snapshot.user_team_assets,
    cpu_team_assets:snapshot.cpu_team_assets,
    user_raw_value:snapshot.user_raw_value,
    cpu_raw_value:snapshot.cpu_raw_value,
    user_adjusted_value:snapshot.user_adjusted_value,
    cpu_adjusted_value:snapshot.cpu_adjusted_value,
    adjusted_gap:snapshot.adjusted_gap,
    verdict:snapshot.verdict,
    evaluation_mode:snapshot.evaluation_mode,
    protection_tier:snapshot.protection_tier,
    required_target:snapshot.required_target,
    fair_maximum:snapshot.fair_maximum,
    trade_intelligence:snapshot.trade_intelligence,
    suggested_correction:snapshot.suggested_correction
  });
}

function buildTradeSnapshot() {
  let A=totals('A');
  let B=totals('B');
  let v=verdict(A,B);
  if(v.mode==='INCOMPLETE') {
    return null;
  }
  let bestA=A.sorted[0];
  let bestB=B.sorted[0];
  let draftA=A.arr .filter(x=>x.type==='Draft Pick') .reduce((sum,x)=>sum+x.value,0);
  let draftB=B.arr .filter(x=>x.type==='Draft Pick') .reduce((sum,x)=>sum+x.value,0);
  let primary= v.mode==='TOP_PICK' ? topPickRead(v) : v.mode==='DRAFT_ONLY' ? 'Draft trade-up protection and the 5% acceptance window apply.' : v.mode==='POSITIVE_PLAYER_TIE' ? 'Exact protected-player value tie; the 5% adjusted-value window applies.' : v.mode==='NO_ELIGIBLE_PLAYER' ? 'No eligible positive-value Player; the 5% adjusted-value window applies.' : v.mode==='LIKE_FOR_LIKE_SWAP' ? 'Like-for-like swap: comparable players at the same position, so the 5% adjusted-value window applies.' : v.tier==='ELITE_QB' ? `Elite QB acquisition protection governs ${teamName(v.protectedSide)}.` : v.tier==='CORNERSTONE' ? `Franchise Cornerstone acquisition protection governs ${teamName(v.protectedSide)}.` : `Standard player acquisition protection governs ${teamName(v.protectedSide)}.`;
  let tradeIntelligence=[
    { label:'PRIMARY READ', value:primary },
    {
      label:'BEST ASSET',
      value: !bestA||!bestB ? 'Add assets to both sides.' : bestA.value>bestB.value ? 'User Team receives the best single asset.' : bestB.value>bestA.value ? 'CPU Team receives the best single asset.' : 'Best single asset is even.'
    },
    {
      label:'RAW VALUE',
      value: A.raw>B.raw ? 'User Team leads raw value.' : B.raw>A.raw ? 'CPU Team leads raw value.' : 'Raw value is even.'
    },
    {
      label:'ADJUSTED VALUE',
      value: A.adj>B.adj ? 'User Team leads adjusted value.' : B.adj>A.adj ? 'CPU Team leads adjusted value.' : 'Adjusted value is even.'
    },
    {
      label:'DRAFT CAPITAL',
      value: draftA>draftB ? 'User Team receives more raw draft capital.' : draftB>draftA ? 'CPU Team receives more raw draft capital.' : draftA ? 'Draft capital is even.' : 'No draft capital in this trade.'
    },
    {
      label:'PACKAGE STRUCTURE',
      value: state.A.length>=3||state.B.length>=3 ? 'Quantity-for-quality protection is active.' : 'Package compression is limited in this deal.'
    },
    { label:'FAIRNESS SCORE', value:fairnessRead(v) },
    { label:'SUGGESTED CORRECTION', value:v.correction }
  ];
  let requiredTarget= typeof v.requiredTarget==='number' ? v.requiredTarget : null;
  let fairMaximum= typeof v.fairMaximum==='number' ? v.fairMaximum : null;
  return {
    web_release:'v5.5',
    ruleset_version:window.Ruleset?window.Ruleset.official():'v4.4',
    user_team_assets:A.arr.map(snapshotAsset),
    cpu_team_assets:B.arr.map(snapshotAsset),
    user_raw_value:A.raw,
    cpu_raw_value:B.raw,
    user_adjusted_value:A.adj,
    cpu_adjusted_value:B.adj,
    adjusted_gap:v.gap,
    verdict:v.v,
    evaluation_mode:v.mode,
    protection_tier:v.tier||null,
    required_target:requiredTarget,
    fair_maximum:fairMaximum,
    trade_intelligence:tradeIntelligence,
    suggested_correction:v.correction
  };
}

// ----------------------------------------------------------------------------
// Rendering
// ----------------------------------------------------------------------------

// Team names in league mode, for display only (see league-mode.js).
function shown(text,html) {
  return window.LeagueMode?window.LeagueMode.displayTeams(text,html?esc:null):String(text??'')
}

function currentSubmissionKey() {
  let snapshot=buildTradeSnapshot();
  let key=tradeSnapshotKey(snapshot);
  return window.LeagueMode?window.LeagueMode.submissionKey(key):key;
}

// Submit to league: league mode, both teams chosen, a complete trade, storage
// available, not mid-submit, every draft pick chosen (v3.0), and not the trade
// that was just logged.
function picksCheck() {
  return window.LeagueMode?window.LeagueMode.picksReady(state):{ok:true,error:''};
}

// Web v5.5: what the league's own rules say about the trade on screen (null when
// none apply). A correction of a trade from before the rules isn't checked.
function ruleNow(v) {
  if(!window.LeagueMode?.ruleCheck||rolesMissing().length)return null;
  if(window.CommissionerArea?.isCorrecting()&&!window.CommissionerArea.correctionHasRules())return null;
  return window.LeagueMode.ruleCheck(state,v);
}

// A blocked trade can only be logged by the commissioner or the site owner.
function canOverride() {
  return !!window.CommissionerArea?.canOverride?.();
}

const RULE_LABELS={ALLOWED:'Allowed',VOTE:'Needs league vote',BLOCKED:'Not allowed'};

function paintRule(rule,correcting) {
  let el=$('#ruleNotice');
  if(!el)return;
  el.hidden=!rule;
  el.className='rule-notice'+(rule?` ${rule.status.toLowerCase()}`:'');
  let extra=!rule||rule.status!=='BLOCKED'?'':correcting?' Saving this correction overrides the rule.':canOverride()?' You can still log it, with a reason.':'';
  el.innerHTML=rule?`<b>${RULE_LABELS[rule.status]}.</b> ${esc(rule.text+extra)}`:'';
}

function acceptLabel(rule) {
  return rule&&rule.status==='BLOCKED'&&canOverride()?'Log blocked trade':'Submit to league';
}

function acceptDisabled(v) {
  return v.mode==='INCOMPLETE'||
    !window.MaddenStorage?.isConfigured||
    loggingTrade||
    !window.LeagueMode?.teamsReady()||
    !picksCheck().ok||
    rolesMissing().length>0||
    (ruleNow(v)?.status==='BLOCKED'&&!canOverride())||
    (lastLoggedSnapshotKey!==null&&currentSubmissionKey()===lastLoggedSnapshotKey);
}

function render() {
  // A Fair Trades lesson never carries over into League mode.
  if(window.FairTrades)window.FairTrades.guard();
  // A redraw the member didn't ask for (a roster, picks or curve arriving)
  // must not close the card they have open.
  let openId=document.querySelector('.asset.open')?.dataset.id;
  // ... or lose the name being typed in Pick a player.
  let typing=document.activeElement?.dataset?.k==='pick_player'?document.activeElement.value:null;
  closeAcceptConfirmation();
  // The outcome line belongs to the trade it was for: editing the trade clears it.
  if(tradeResultKey!==null&&!loggingTrade&&currentSubmissionKey()!==tradeResultKey)showTradeResult('','');
  if(picksStale&&!loggingTrade&&currentSubmissionKey()!==lastLoggedSnapshotKey) {
    picksStale=false;
    if(window.LeagueMode)window.LeagueMode.reloadPicks();
  }
  if(window.LeagueMode)window.LeagueMode.resolvePicks(state);
  let leagueMode=!!window.LeagueMode?.isLeague();
  // Correction mode (commissioner.js) saves through its own bar, not Submit.
  let correcting=!!window.CommissionerArea?.isCorrecting();
  // "Gives" layout: each box shows what one team gives, so the box holding side A's
  // assets is headed by team B, and each team's score is the value of what it gives.
  for(let side of ['A','B']) {
    // #aheading heads team A's box, which holds side B's assets.
    let heading=$(side==='B'?'#aheading':'#bheading'),
      label=$(side==='A'?'#alabel':'#blabel');
    if(heading)heading.textContent=window.LeagueMode?window.LeagueMode.sideHeading(side):heading.textContent;
    if(label)label.textContent=window.LeagueMode?window.LeagueMode.scoreLabel(side):label.textContent;
  }
  for(let side of ['A','B']) {
    let t=totals(side),
      el=document.querySelector(`.side[data-side="${side}"]`);
    el.querySelector('.assets').innerHTML=t.arr.map(a=>card(a,side,a.value)).join('');
    el.querySelector('.count').textContent=`${state[side].length} / 6`;
    el.querySelector('.add').disabled=state[side].length>=6
  }
  let A=totals('A'),
    B=totals('B'),
    v=verdict(A,B);
  // No verdict until every player has both roles.
  let missing=rolesMissing(),
    waiting=v.mode!=='INCOMPLETE'&&missing.length>0;
  let rule=ruleNow(v);
  paintRule(rule,correcting);
  let acceptBtn=$('#acceptTrade');
  if(acceptBtn) {
    if(!loggingTrade)acceptBtn.textContent=acceptLabel(rule);
    acceptBtn.hidden=!leagueMode||correcting;
    acceptBtn.disabled=acceptDisabled(v);
  }
  let practiceNote=$('#practiceNote');
  if(practiceNote)practiceNote.hidden=leagueMode||correcting;
  let pickNotice=$('#pickNotice');
  if(pickNotice) {
    let pc=picksCheck();
    let show=leagueMode&&v.mode!=='INCOMPLETE'&&!pc.ok;
    pickNotice.hidden=!show;
    pickNotice.textContent=show?pc.error:'';
  }
  // Team A gives what side B receives, and the reverse.
  $('#atotal').textContent=B.adj.toFixed(1);
  $('#btotal').textContent=A.adj.toFixed(1);
  $('#verdict').textContent=waiting?'SET ROLES':v.v;
  $('#gap').textContent=waiting?rolesText(missing):v.v==='ADD ASSETS'?'':shown(`Fairness ${scoreText(v)} / 100${v.favored?` · favors ${teamName(v.favored)}`:''}`);
  $('#vbox').className='verdict '+(waiting?'set-roles':v.v.toLowerCase().replace(' ','-'));
  let all=[...A.arr,...B.arr],
    bestA=A.sorted[0],
    bestB=B.sorted[0],
    draftA=A.arr.filter(x=>x.type==='Draft Pick').reduce((s,x)=>s+x.value,0),
    draftB=B.arr.filter(x=>x.type==='Draft Pick').reduce((s,x)=>s+x.value,0);
  let primary=v.mode==='INCOMPLETE'?'Add assets to both sides.':v.mode==='TOP_PICK'?topPickRead(v):v.mode==='DRAFT_ONLY'?'Draft trade-up protection and the 5% acceptance window apply.':v.mode==='POSITIVE_PLAYER_TIE'?'Exact protected-player value tie; the 5% adjusted-value window applies.':v.mode==='NO_ELIGIBLE_PLAYER'?'No eligible positive-value Player; the 5% adjusted-value window applies.':v.mode==='LIKE_FOR_LIKE_SWAP'?'Like-for-like swap: comparable players at the same position, so the 5% adjusted-value window applies.':v.tier==='ELITE_QB'?`Elite QB acquisition protection governs ${teamName(v.protectedSide)}.`:v.tier==='CORNERSTONE'?`Franchise Cornerstone acquisition protection governs ${teamName(v.protectedSide)}.`:`Standard player acquisition protection governs ${teamName(v.protectedSide)}.`;
  if(waiting)primary='Choose both roles for every player to see the verdict.';
  $('#primary').innerHTML='<b>Primary Read:</b> '+shown(primary,true);
  let reads=[
    [
      'BEST ASSET',
      !bestA||!bestB?'Add assets to both sides.':bestA.value>bestB.value?'User Team receives the best single asset.':bestB.value>bestA.value?'CPU Team receives the best single asset.':'Best single asset is even.'
    ],
    [
      'RAW VALUE',
      A.raw>B.raw?'User Team leads raw value.':B.raw>A.raw?'CPU Team leads raw value.':'Raw value is even.'
    ],
    [
      'ADJUSTED VALUE',
      A.adj>B.adj?'User Team leads adjusted value.':B.adj>A.adj?'CPU Team leads adjusted value.':'Adjusted value is even.'
    ],
    [
      'DRAFT CAPITAL',
      draftA>draftB?'User Team receives more raw draft capital.':draftB>draftA?'CPU Team receives more raw draft capital.':draftA?'Draft capital is even.':'No draft capital in this trade.'
    ],
    [
      'PACKAGE STRUCTURE',
      state.A.length>=3||state.B.length>=3?'Quantity-for-quality protection is active.':'Package compression is limited in this deal.'
    ],
    ['FAIRNESS SCORE',v.mode==='INCOMPLETE'?'Add assets to both sides.':waiting?'Set the roles first.':fairnessRead(v)],
    ['SUGGESTED CORRECTION',waiting?'Set the roles first.':v.correction]
  ];
  $('#reads').innerHTML=reads.map(r=>`<div class="read"><b>${r[0]}</b><span>${shown(r[1],true)}</span></div>`).join('');
  // Web v4.0: League context (posture). Ruleset v5.0 counts it in human-vs-CPU trades.
  // Warnings are judged on values before posture effects (Ruleset v5.0).
  if(window.LeagueMode)window.LeagueMode.paintPosture(window.Ruleset?window.Ruleset.preSides():{A:A.arr,B:B.arr});
  // Web v5.1: the two teams' draft picks (read-only).
  if(window.LeagueMode&&window.LeagueMode.paintPicks)window.LeagueMode.paintPicks();
  // Web v5.0: the header names the ruleset in use (a league can be switched back).
  let ver=document.querySelector('.ver');
  if(ver)ver.textContent=`Web Release v5.5 · Ruleset ${window.Ruleset?window.Ruleset.official():'v4.4'}`;
  if(window.FairTrades)window.FairTrades.paint(waiting?'SET ROLES':v.v);
  bindCards();
  if(openId)document.querySelector(`.asset[data-id="${openId}"]`)?.classList.add('open');
  if(typing!==null&&typing!==undefined) {
    let box=document.querySelector(`.asset[data-id="${openId}"] [data-k="pick_player"]`);
    if(box&&!box.disabled) { box.value=typing; box.focus(); }
  }
}

// "Pick a player": opens on focus, narrows as you type, and fills every field
// (roles excepted) from the player clicked, tapped or chosen with Enter.
function bindPicker(box) {
  let input=box.querySelector('input'),
    list=box.querySelector('.picker-list'),
    none=box.querySelector('.picker-none'),
    options=[...box.querySelectorAll('.picker-option')],
    active=-1;
  let visible=()=>options.filter(o=>!o.hidden);
  let mark=i=> {
    let v=visible();
    active=v.length?Math.max(0,Math.min(i,v.length-1)):-1;
    options.forEach(o=>o.setAttribute('aria-selected','false'));
    if(active>=0) {
      v[active].setAttribute('aria-selected','true');
      list.scrollTop=v[active].offsetTop-list.offsetTop-list.clientHeight/2;
    }
  };
  let show=()=> {
    options.forEach(o=>o.hidden=!pickerMatches(o.dataset.pick,input.value));
    none.hidden=visible().length>0;
    list.hidden=false;
    input.setAttribute('aria-expanded','true');
    mark(0);
  };
  let hide=()=> {
    list.hidden=true;
    input.setAttribute('aria-expanded','false');
  };
  let choose=label=> {
    let c=box.closest('.asset'),
      side=c.dataset.side,
      a=state[side].find(x=>x.id==c.dataset.id);
    if(!a||!window.LeagueMode||!window.LeagueMode.applyPick(side,a,label)) {
      $('#status').textContent='Choose a player from the list.';
      return;
    }
    $('#status').textContent=`Filled in ${a.name}. Now choose both roles.`;
    input.onblur=null;
    input.blur();
    render();
  };
  input.onfocus=show;
  input.onclick=show;
  input.oninput=show;
  input.onkeydown=e=> {
    if(e.key==='ArrowDown'||e.key==='ArrowUp') {
      e.preventDefault();
      if(list.hidden)show();
      else mark(active+(e.key==='ArrowDown'?1:-1));
    } else if(e.key==='Enter') {
      e.preventDefault();
      let v=visible();
      if(!list.hidden&&v[active])choose(v[active].dataset.pick);
    } else if(e.key==='Escape')hide();
  };
  // Leaving the box fills a name that fits one player; anything else stays typed.
  input.onblur=()=> {
    hide();
    let v=input.value.trim()?options.filter(o=>pickerMatches(o.dataset.pick,input.value)):[];
    if(v.length===1)setTimeout(()=> { if(input.isConnected)choose(v[0].dataset.pick) },0);
  };
  // Keep the focus in the box while a choice is clicked.
  list.onmousedown=e=>e.preventDefault();
  options.forEach(o=>o.onclick=()=>choose(o.dataset.pick));
}

function bindCards() {
  $$('.toggle').forEach(b=>b.onclick=()=> {
    let a=b.closest('.asset');
    $$('.asset').forEach(x=> {
      if(x!==a)x.classList.remove('open')
    });
    a.classList.toggle('open')
  });
  $$('.picker').forEach(bindPicker);
  $$('.editor input,.editor select').forEach(el=>el.onchange=()=> {
    // The picker has its own handlers (bindPicker).
    if(el.dataset.k==='pick_player')return;
    let card=el.closest('.asset'),
      side=card.dataset.side,
      a=state[side].find(x=>x.id==card.dataset.id);
    let k=el.dataset.k;
    if(a.type==='Draft Pick'&&['timing','round','pick_number','tier'].includes(k)) {
      // Web v3.1: rebuild the v4.4 pick label from Timing / Round / Pick number / Projected.
      setPickPart(a,k,el.value);
    } else {
      a[k]=el.value;
      // A new Draft Pick starts as pick 1.01 in the current draft.
      if(k==='type'&&a.type==='Draft Pick')a.timing=pickTiming(a);
      if(window.LeagueMode)window.LeagueMode.markEdited(a);
    }
    render();
    requestAnimationFrame(()=> {
      let c=document.querySelector(`.asset[data-id="${a.id}"]`);
      if(c)c.classList.add('open')
    })
  });
  // Years left must be 1 or more: 0, negatives, decimals and exponents cannot
  // be entered. (Years in league still accepts 0 for rookies.) Blank stays
  // allowed and keeps its neutral default.
  $$('.editor input[data-k="years"]').forEach(el=> {
    el.onkeydown=e=> {
      if(['-','+','e','E','.',','].includes(e.key))e.preventDefault();
    };
    el.oninput=()=> {
      if(el.value!==''&&!(Number(el.value)>=1&&Number.isInteger(Number(el.value)))) {
        el.value='';
        $('#status').textContent='Years left must be 1 or more. Leave it blank if unknown.';
      }
    };
  });
  $$('.done').forEach(b=>b.onclick=()=>b.closest('.asset').classList.remove('open'));
  $$('.remove').forEach(b=>b.onclick=()=> {
    let c=b.closest('.asset'),
      side=c.dataset.side;
    state[side]=state[side].filter(x=>x.id!=c.dataset.id);
    render()
  })
}

// ----------------------------------------------------------------------------
// Event registration
// ----------------------------------------------------------------------------

$$('.add').forEach(b=>b.onclick=()=> {
  let side=b.closest('.side').dataset.side;
  if(state[side].length<6) {
    let a=emptyAsset();
    state[side].push(a);
    // Only the new card opens.
    $$('.asset').forEach(x=>x.classList.remove('open'));
    render();
    requestAnimationFrame(()=>document.querySelector(`.asset[data-id="${a.id}"]`).classList.add('open'))
  }
});

// ----------------------------------------------------------------------------
// Submit to league (Web v2.0)
//
// Submit to league opens an inline form for your name and an optional note.
// Nothing is saved until Submit is confirmed. render() closes the form, so any
// change to the trade while it is open cancels it. Practice mode has no submit
// (Q25).
// ----------------------------------------------------------------------------

function closeAcceptConfirmation() {
  let panel=$('#acceptConfirm');
  if(panel)panel.hidden=true;
}

function openAcceptConfirmation() {
  if(loggingTrade)return;
  let snapshot=buildTradeSnapshot();
  if(!snapshot) {
    $('#status').textContent= 'Complete both sides of the trade before submitting it.';
    render();
    return;
  }
  if(!window.LeagueMode?.teamsReady()) {
    $('#status').textContent= 'Enter your league and choose both teams first.';
    return;
  }
  if(!window.MaddenStorage?.isConfigured) {
    $('#status').textContent= 'Trade storage is unavailable. No historical record was created.';
    return;
  }
  let pc=picksCheck();
  if(!pc.ok) {
    $('#status').textContent=pc.error;
    return;
  }
  let missing=rolesMissing();
  if(missing.length) {
    $('#status').textContent=`${rolesText(missing)}.`;
    return;
  }
  let panel=$('#acceptConfirm');
  if(!panel)return;
  let rule=ruleNow(verdict(totals('A'),totals('B')));
  if(rule&&rule.status==='BLOCKED'&&!canOverride()) {
    $('#status').textContent=rule.text;
    return;
  }
  let warning=$('#acceptWarning');
  if(warning) {
    let rated=snapshot.verdict!=='FAIR';
    let text=rated?`This trade is rated ${snapshot.verdict}. You can still submit it; it'll be flagged for the commissioner.`:'';
    if(rule&&rule.status==='VOTE')text=`This trade needs a league vote. ${rule.text} It's logged as waiting until the commissioner records the vote.`;
    else if(rule&&rule.status==='BLOCKED')text=`${rule.text} You're logging it as the commissioner; your reason goes in the audit log.`;
    else if(rule&&rated)text=rule.text;
    warning.hidden=!text;
    warning.textContent=text;
  }
  let override=!!rule&&rule.status==='BLOCKED';
  let wrap=$('#overrideWrap');
  if(wrap)wrap.hidden=!override;
  let why=$('#overrideReason');
  if(why) { why.value=''; why.required=override; }
  let error=$('#acceptConfirmError');
  if(error)error.textContent='';
  let name=$('#submitterName');
  if(name&&!name.value)name.value=window.LeagueMode.rememberedSubmitter();
  panel.hidden=false;
  $('#status').textContent='Add your name below and select Submit, or select Cancel.';
  if(name)name.focus();
}

$('#acceptTrade').onclick=openAcceptConfirmation;

$('#cancelAcceptTrade').onclick=()=> {
  closeAcceptConfirmation();
  $('#status').textContent='Trade was not submitted.';
  $('#acceptTrade').focus();
};

$('#acceptConfirm').onsubmit=async event=> {
  event.preventDefault();
  let who=window.LeagueMode.checkSubmitter($('#submitterName').value,$('#submitterNote').value);
  if(!who.ok) {
    $('#acceptConfirmError').textContent=who.error;
    return;
  }
  let reason=null;
  if(ruleNow(verdict(totals('A'),totals('B')))?.status==='BLOCKED') {
    reason=$('#overrideReason').value.trim();
    if(!reason) {
      $('#acceptConfirmError').textContent='Logging a blocked trade needs a reason.';
      return;
    }
  }
  closeAcceptConfirmation();
  await logAcceptedTrade(who.name,who.note,reason);
};

// The outcome line above Submit (kind: 'ok', 'error', 'checking'; '' hides it).
let tradeResultKey=null;
function showTradeResult(kind,message) {
  let el=$('#tradeResult');
  if(!el)return;
  tradeResultKey=kind?currentSubmissionKey():null;
  el.hidden=!kind;
  el.className='trade-result'+(kind?` ${kind}`:'');
  el.textContent=kind?message:'';
}

// After a failure whose outcome is unknown (no reply, a relay error): looks
// in Trade History for this submission (same submitter, values and verdict,
// accepted since the submit started). { found, tradeNumber } or null when
// Trade History can't be read.
async function findSubmittedTrade(submission,startedAt) {
  let leagueName=window.LeagueMode?.state?.entered?.name;
  if(!leagueName||typeof window.MaddenStorage?.leagueHistory!=='function')return null;
  let history=await window.MaddenStorage.leagueHistory(leagueName);
  if(!history.ok)return null;
  let close=(x,y)=>Math.abs(Number(x)-Number(y))<0.05;
  let match=history.data.find(row=>
    row.submitter_name===submission.submitter_name&&
    new Date(row.accepted_at).getTime()>=startedAt-60000&&
    row.verdict===submission.verdict&&
    close(row.user_adjusted_value,submission.user_adjusted_value)&&
    close(row.cpu_adjusted_value,submission.cpu_adjusted_value));
  return match?{found:true,tradeNumber:match.trade_number}:{found:false};
}

async function logAcceptedTrade(name,note,overrideReason) {
  if(loggingTrade)return;
  let snapshot=buildTradeSnapshot();
  if(!snapshot) {
    $('#status').textContent= 'Complete both sides of the trade before submitting it.';
    render();
    return;
  }
  let missing=rolesMissing();
  if(missing.length) {
    $('#status').textContent=`${rolesText(missing)}.`;
    render();
    return;
  }
  let submission=window.LeagueMode?.buildSubmission(snapshot,name,note,{A:totals('A').arr,B:totals('B').arr});
  if(!submission) {
    $('#status').textContent= 'Enter your league, choose both teams and add your name first.';
    return;
  }
  if(!window.MaddenStorage?.isConfigured) {
    $('#status').textContent= 'Trade storage is unavailable. No historical record was created.';
    return;
  }
  let rule=ruleNow(verdict(totals('A'),totals('B')));
  if(overrideReason) {
    let override=window.CommissionerArea?.override?.(overrideReason);
    if(!override) {
      $('#status').textContent='Sign in on the Commissioner tab and add your name there first. Nothing was saved.';
      return;
    }
    submission.override=override;
  }
  loggingTrade=true;
  let button=$('#acceptTrade');
  button.disabled=true;
  button.textContent='Submitting...';
  $('#status').textContent= 'Saving the current trade evaluation...';
  showTradeResult('checking','Submitting...');
  let startedAt=Date.now();
  let logged=async tradeNumber=> {
    lastLoggedSnapshotKey=window.LeagueMode.submissionKey(tradeSnapshotKey(snapshot));
    window.LeagueMode.rememberSubmitter(submission.submitter_name);
    $('#submitterNote').value='';
    let vote=rule&&rule.status==='VOTE';
    $('#status').textContent= `Logged as trade #${tradeNumber}, ${vote?'waiting for the league vote':'Unreviewed'}.`;
    showTradeResult('ok',vote
      ? `✓ Trade #${tradeNumber} is logged and waiting for the league vote. It isn't final until the commissioner approves it.`
      : `✓ Trade #${tradeNumber} went through. It's logged as Unreviewed and shows in Trade History.`);
    if(typeof resetTradeHistory==='function')resetTradeHistory();
    // The traded picks have moved: the "Whose pick" choices refresh when the
    // trade is next edited (picksStale, render()).
    picksStale=true;
  };
  let failed=async (error,uncertain)=> {
    let message=error||'Trade could not be logged.';
    if(!uncertain) {
      // The page may be out of date (a pick moved, or the draft year changed):
      // load the picks again, and say so when that was the reason.
      try {
        let changed=await window.LeagueMode?.reloadPicks?.();
        if(changed)message=changed;
      } catch(e) { console.error('Picks could not be reloaded:',e); }
      $('#status').textContent= message;
      showTradeResult('error',`✗ The trade did not go through: ${message} Nothing was saved.`);
      return;
    }
    // No clear answer from the server: check Trade History before saying.
    showTradeResult('checking','Something went wrong. Checking whether the trade went through...');
    let check=null;
    try { check=await findSubmittedTrade(submission,startedAt); } catch(e) { check=null; }
    if(check&&check.found) {
      await logged(check.tradeNumber);
      return;
    }
    if(check) {
      $('#status').textContent= message;
      showTradeResult('error','✗ The trade did not go through. It isn\'t in Trade History, so it\'s safe to submit again.');
      return;
    }
    $('#status').textContent= message;
    showTradeResult('error','? The trade may not have gone through, and Trade History couldn\'t be checked. Open Trade History before submitting again.');
  };
  try {
    let result=await window.MaddenStorage.submitLeagueTrade(submission);
    if(!result.ok) {
      await failed(result.error,result.uncertain===true);
      return;
    }
    await logged(result.trade.tradeNumber);
  } catch(error) {
    console.error('Unexpected Trade logging failure:',error);
    await failed('Trade could not be logged.',true);
  } finally {
    loggingTrade=false;
    button.textContent=acceptLabel(ruleNow(verdict(totals('A'),totals('B'))));
    button.disabled=acceptDisabled(verdict(totals('A'),totals('B')));
  }
}

$('#clear').onclick=()=> {
  state={A:[],B:[]};
  render()
};

$('#analysisBtn').onclick=()=> {
  let a=$('#analysis'),
    o=a.classList.toggle('open');
  $('#analysisBtn').setAttribute('aria-expanded',o);
  $('#chev').textContent=o?'▴':'▾'
};

$$('.tab').forEach(b=>b.onclick=async()=> {
  $$('.tab').forEach(x=> x.classList.toggle('active',x===b) );
  $$('.panel').forEach(p=> p.hidden=p.id!==b.dataset.tab );
  if(b.dataset.tab==='history'&&!historyLoaded) {
    await loadTradeHistory();
  }
  if(b.dataset.tab==='commissioner'&&window.CommissionerArea) {
    await window.CommissionerArea.show();
  }
  if(b.dataset.tab==='owner'&&window.OwnerMode) {
    await window.OwnerMode.show();
  }
});

// ----------------------------------------------------------------------------
// Theme toggle wiring (theme logic is in theme.js)
// ----------------------------------------------------------------------------

let themeToggle=$('#themeToggle');

if(themeToggle) {
  themeToggle.onclick=()=> {
    let current=document.documentElement.dataset.theme==='dark'?'dark':'light';
    applyTheme(current==='dark'?'light':'dark');
  };
}

// ----------------------------------------------------------------------------
// Initial render
// ----------------------------------------------------------------------------

// Rules tab: Ruleset v5 first-round values (1.17-1.32 differ from v4.4).
$('#pickGrid').innerHTML=Object.entries(PICK_VALUES).filter(([k])=>k.startsWith('1.')).map(([k,v])=> {
  let v5=window.ValuationV5?window.ValuationV5.pickBase({type:'Draft Pick',pick:k,timing:'Current draft'},{}):v;
  return `<div class="pill"><b>Pick ${Number(k.slice(2))}</b> = ${Math.round(v5*10)/10}</div>`;
}).join('');

if(window.LeagueMode)window.LeagueMode.init();

render();

// "Last updated" under Full guide & rules: when GitHub Pages last published
// the page (its Last-Modified header), in the visitor's local time. Hidden if
// the header isn't there (e.g. opened as a local file).
async function showLastUpdated() {
  let el=$('#lastUpdated');
  if(!el||typeof fetch!=='function'||typeof location==='undefined'||!/^https?:$/.test(location.protocol))return;
  try {
    let reply=await fetch(location.pathname,{method:'HEAD',cache:'no-store'});
    let when=new Date(reply.headers.get('last-modified')||'');
    if(isNaN(when.getTime()))return;
    el.textContent='Last updated '+when.toLocaleString(undefined,{month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit'});
    el.hidden=false;
  } catch(e) { /* leave it hidden */ }
}
showLastUpdated();
