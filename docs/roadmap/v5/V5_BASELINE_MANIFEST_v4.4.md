# V5_BASELINE_MANIFEST_v4.4

Ruleset v5.0 roadmap, Phase 0. The frozen comparison baseline for all v5 work: **Ruleset v4.4 / Web Release v1.5.0**. Every v5 comparison, replay, shadow run and gate measures against these exact files.

| Item | Value |
|---|---|
| Release | Web Release **v1.5.0** / Ruleset **v4.4** (live since 2026-11-21) |
| Taken from | `main` at **`a0703dda5953e35b50a4b5ec193f0c5438f4569d`** ("Record league access and review decisions in v5 docs", 2026-11-21) |
| Tag | **`ruleset-v4.4-baseline`** (points at `a0703dd`) |
| Code release merge | `2c18370` — Merge Ruleset v4.4 / Web v1.5.0 (#20) |
| Reference docs merge | `82ebc60` — Merge v1.5.0 reference docs (#21) |
| Baseline files changed since `82ebc60` | **None** apart from adding the complete reference (files 2–3, PR #24). `git diff 82ebc60 a0703dd` otherwise touches only README and roadmap docs |
| Recorded | 2026-11-21 (America/Chicago) |

## Governed baseline

Hashes are of the files as stored in git (LF line endings, UTF-8 without BOM for text). The git blob ID is independent of checkout line endings, so it's the easier check on Windows (see Verifying).

| # | File | Role | Bytes | SHA-256 | Git blob | Last changed |
|---|---|---|---|---|---|---|
| 1 | `docs/rules/CANONICAL_RULESET_v4.4.md` | Canonical spec (authority) | 9037 | `7c153b3c31d32c6eb727536edd71e963fbfc2cc92ccee653233941636243dd9b` | `411d07e1932f2c03963fee2b8b7675549966f089` | `9c4d155` |
| 2 | `docs/rules/RULESET_v4.4_COMPLETE_REFERENCE.md` | Complete reference (record) | 15833 | `4e10e9b55d4edd3fdf28fbf764c484b6f1f693e90e80020ebeebad90bb9ac373` | `6064874a9aeef9ba9d93c7d90432d56f645687ea` | `10e34cf` |
| 3 | `docs/rules/Madden League Trade Calculator - Ruleset v4.4 Complete Reference.docx` | Complete reference, Word (record) | 22907 | `cc2bccc7f767209050bddb2d9b1deed7ec736c55b73776afd2554147f299d0f0` | `5114d81a646aed6fd6d844839e3cafd07e563d03` | `10e34cf` |
| 4 | `valuation.js` | Valuation engine (governed code) | 12926 | `cdd1c4f50305963d3ffe7af3db3958b2b5bb45d66ae07085e206934ffed6614e` | `656159c66f5199d74a0605cb8458a68962814e2e` | `9c4d155` |
| 5 | `calculator-ui.js` | Calculator UI and accepted-trade snapshot (`buildTradeSnapshot()`, labels `v1.5.0` / `v4.4`) | 18857 | `7f0052b6e4fd603b5d312e8e4b656ba9bc136491e98dc25bedb4ac8f75d5af17` | `4a21d381ec19a6135e492da4e32edabfb88cdb2a` | `9c4d155` |
| 6 | `reference/Madden League Trade Calculator v4.4.xlsx` | Excel reference implementation | 37691 | `d7e068139db46d1e4328d1f4f9aeefe9c9103368b3ba89da2446f177dc208cef` | `d2d3d9e5d898b19b7749cf3b9e4eee4609a81173` | `c9365c2` |
| 7 | `docs/rules/Madden League Trade Rules and Valuation Guide - Ruleset v4.4.docx` | Member guide | 41195 | `91a28157a5755806bb6f09878c65fc788ac30336b4a86f8c40ef839180439fad` | `6d1da539d13b781b16ab0e7c9d3e6d6e97a0b555` | `c9365c2` |
| 8 | `tests/ruleset-v4.4.test.js` | Ruleset regression | 9844 | `b8113e15dc711813004947d8b99ffcc494474233a04c2c775e4958d94ee7fdbd` | `202478dd2f99207a2d8562156fbb10ae80441cd8` | `9c4d155` |
| 9 | `tests/parity-scenarios-v4.4.json` | Excel/Web parity scenarios (16) | 3309 | `14c1485219cafd377cd54a5bb6e5c3d1683de1478679d8ac67e9e0ad812f2059` | `3ccf714c985e2e35365eb09550cd347e7d2a035b` | `c9365c2` |
| 10 | `supabase/functions/accept-trade/index.ts` | Accept-trade function (accepts v1.4.0/v4.2 and v1.5.0/v4.4) | 6788 | `512628ac46ba1b7ff23ab9001d44a202f578d2f3cd1246eaa9113a0531e54b20` | `0a2999f7d00612ca53b2d986eeca242dca5b57b7` | `6556987` |
| 11 | `supabase/functions/accept-trade/deno.json` | Accept-trade config | 136 | `a9a29da36c2576f755dd868b9f553a02afdf7d7bccf52e97e65c7f68cf36bfef` | `db206e8f4672a6a07efdc38f487de0ecfd3dee52` | `3f80100` |
| 12 | `supabase/functions/accept-trade/.npmrc` | Accept-trade config | 221 | `2cc495d5b8918533470e2666eccfcc0532a2a75699e8ad7c887163c83322ab55` | `48c6388638017e4edf6ef0263b42d4425fbb5adc` | `3f80100` |

## Supporting records

Not governed, but they document the baseline and should stay as they are.

| File | Bytes | SHA-256 |
|---|---|---|
| `docs/releases/RELEASE_NOTES_v1.5.0.md` | 4187 | `a64b09ca51c620011341f97802b81f0769f98538de76257880228aacf9f21ace` |
| `docs/validation/PARITY_REPORT_v1.5.0_RULESET_v4.4.md` | 4074 | `965fb30cfe97c247a83e11d5c9e2acde7c586d67c5e274998eb2040fa4246162` |
| `docs/validation/IMPACT_COMPARISON_v4.2_to_v4.4.md` | 2629 | `d6224fbc5cf72defe25ac3a3162bd6e1281f589a821a78f44f3e50661f6f918e` |

## Verification results

Run on 2026-11-21 at 22:20 America/Chicago against a clean checkout of `a0703dd`, Node v22.23.5.

| Check | Command | Result |
|---|---|---|
| Ruleset regression | `node tests/ruleset-v4.4.test.js` | **64 / 64 PASS**, exit code 0 |
| Web parity replay | Replay of all 16 scenarios in `tests/parity-scenarios-v4.4.json` through the unchanged `valuation.js`, compared with the web figures recorded in `PARITY_REPORT_v1.5.0_RULESET_v4.4.md` (adjusted package values to 4 dp, verdict, Fairness Score to 2 dp) | **16 / 16 PASS** |
| Excel parity | Recorded in the parity report: 16 / 16 PASS in LibreOffice | Not re-run. **Desktop Excel recalculation still pending sign-off** (risk R13) |
| Encoding | Text files are UTF-8 without BOM, LF line endings | OK |

The parity replay script used is in the appendix. It's a one-off check and isn't committed as a test; adding it to `tests/` would be a separate code PR.

## Verifying the baseline

From the repo root, on any later commit:

```bash
# Linux / macOS / Git Bash: compare SHA-256 against the table
sha256sum valuation.js calculator-ui.js docs/rules/CANONICAL_RULESET_v4.4.md

# Any platform, line-ending safe: compare git blob IDs against the table
git ls-files -s valuation.js calculator-ui.js docs/rules tests reference supabase/functions/accept-trade

# Everything governed is unchanged since the baseline if this prints nothing
git diff --stat ruleset-v4.4-baseline -- valuation.js calculator-ui.js docs/rules tests reference supabase/functions/accept-trade
```

Windows PowerShell (`Get-FileHash -Algorithm SHA256 .\valuation.js`) hashes the working copy. If GitHub Desktop checked text files out with CRLF line endings, text-file SHA-256 values won't match the table; use the git blob check or `git diff` above instead. Binary files (`.docx`, `.xlsx`) match either way.

## Rules while v5 is in progress

- Files 1–12 stay byte-for-byte unchanged until the Ruleset v5.0 release PR, except `calculator-ui.js` and `accept-trade`, which major releases (Web v2.0, v3.0, v4.0) will change for the snapshot contract. When that happens, the release PR records the new hashes in an addendum below and confirms that `valuation.js` and the regression and parity results are unchanged.
- `valuation.js` changes only in the Ruleset v5.0 release (Phase 9). The v5 candidate lives in its own engine file.
- Any PR touching a governed file states it in the description and re-runs the regression.

## Addenda

None yet.

## Appendix: parity replay script

```js
// Replays tests/parity-scenarios-v4.4.json through valuation.js (unchanged)
// and compares with the web figures recorded in the v1.5.0 parity report.
// Usage: node parity-replay.js <repo root>
const fs=require('fs'),path=require('path'),vm=require('vm');
const repo=process.argv[2];
const src=fs.readFileSync(path.join(repo,'valuation.js'),'utf8');
const ctx={state:{A:[],B:[]}};vm.createContext(ctx);
vm.runInContext(src+'\nthis.api={totals,verdict,state};',ctx);
const api=ctx.api;
const sc=JSON.parse(fs.readFileSync(path.join(repo,'tests/parity-scenarios-v4.4.json'),'utf8'));
const rep=fs.readFileSync(path.join(repo,'docs/validation/PARITY_REPORT_v1.5.0_RULESET_v4.4.md'),'utf8');
const rows={};
for(const l of rep.split('\n')){const c=l.split('|').map(s=>s.trim());
  if(c.length>8&&/\d+\.\d{4} \/ /.test(c[2])){const [a,b]=c[2].split(' / ').map(Number);rows[c[1]]={a,b,v:c[4],s:Number(c[6])};}}
let id=0,pass=0,fail=0;
const conv=x=>{const {t,...r}=x;const o={id:++id,type:t,name:'',...r};
  if(t==='Player'){for(const k of ['cap','years','league','current','projected'])if(o[k]===undefined)o[k]='';o.ovr=String(o.ovr);o.age=String(o.age);}
  else if(o.timing===undefined)o.timing='Current draft';return o;};
for(const s of sc){api.state.A=s.A.map(conv);api.state.B=s.B.map(conv);
  const A=api.totals('A'),B=api.totals('B'),v=api.verdict(A,B),r=rows[s.n];
  const ok=r&&Math.abs(A.adj-r.a)<5e-5&&Math.abs(B.adj-r.b)<5e-5&&v.v===r.v&&Math.abs(v.score-r.s)<5e-3;
  ok?pass++:fail++;
  console.log((ok?'PASS':'FAIL')+' '+s.n+' | '+A.adj.toFixed(4)+' / '+B.adj.toFixed(4)+' | '+v.v+' | '+v.score.toFixed(2));}
console.log(`\n${pass} / ${sc.length} PASS`);process.exit(fail?1:0);
```

## Addendum: Web Release v2.0 (2026-11-22)

Web v2.0 changes the snapshot contract. It does **not** change valuation. Ten of the twelve baseline files are byte-identical to the tag `ruleset-v4.4-baseline` (`git diff --quiet ruleset-v4.4-baseline -- <file>`): files 1–4, 6–9, 11 and 12, including `valuation.js`.

The two changed baseline files and the new files that carry `accept-trade` logic are recorded here. Hashes are for the files on `release/web-v2.0` when the release PR opened.

| # | File | Change | Bytes | SHA-256 | Git blob |
|---|---|---|---|---|---|
| 5 | `calculator-ui.js` | `web_release` `v2.0` (all other snapshot fields identical to v1.5.0; checked for all 16 parity scenarios); display-only team names; Submit to league; correction mode hooks | 21137 | `bcfeec35f823b9197b8c1360dc0efcf9d77c983b72e68e9e4a6f8bdbd3efb2b3` | `d1a23968ded52a54880c3311d4a29c934ed652e8` |
| 10 | `supabase/functions/accept-trade/index.ts` | Thin wiring; logic moved to the two files below. Accepts v2.0/v4.4 (league) and v1.5.0/v4.4 (switchover); refuses v1.4.0/v4.2 | 722 | `68125ba2a28d76f27adb8fd157ea1f68a48876cfcb05e9613354301505441cb0` | `6da1f4c4fc1eb678a594e226cb430d93ddc0879b` |
| 10a | `supabase/functions/accept-trade/handler.ts` | New: request handling | 3559 | `23265f20c80b7e60d31dc68226f716eedadd550d8eff7ba853a317c2c64598ba` | `6653c3ca026f27420fcc6892bba3bf99f490811a` |
| 10b | `supabase/functions/_shared/trade-validation.ts` | New: the v1.5.0 trade checks, unchanged, plus league fields and the accepted pairs | 7226 | `0479889d4227f582ef7878b19bde5c77053cc723ddfc685af55304b6c21375dc` | `f1dbf4602277b8be8d190ae11f17a7546d2b8c32` |
| 10c | `supabase/functions/_shared/http.ts` | New: shared HTTP helpers | 2212 | `3a5fcebdfad9ffb7c3ad06d17eb0b8958ffd44c2d6a5f82ebedf67b7ed140f77` | `0738172e9f441c9f4cabb1ee301a993cf52ad480` |

About a week after launch, a maintenance update removes `v1.5.0` from `trade-validation.ts` (runbook step 8). This was done in Web v2.1; see the next addendum.

## Addendum: reference workbook pick-entry fix (2026-11-22)

File 6 changed. Valuation is unchanged: no constant, table value or rule changed. The 16 parity scenarios still match the web engine, 32 / 32 with picks entered as text and as numbers. Details: `docs/validation/PARITY_REPORT_v1.5.0_RULESET_v4.4.md`.

| # | File | Change | Bytes | SHA-256 | Git blob |
|---|---|---|---|---|---|
| 6 | `reference/Madden League Trade Calculator v4.4.xlsx` | Player / Pick cells formatted as Text; 15 formulas accept a pick stored as a number; pick drop-down | 37669 | `b8995a9137d15cf524be750576386bda9fed19c68a709ad00082a40a67d284d5` | `0c2399280a7781a01175a217e137f2a6f051842d` |

## Addendum: Web Release v2.1 (2026-11-24)

Web v2.1 changes `web_release` to `"v2.1"`. It folds in launch runbook step 8: `accept-trade` accepts v2.0 and v2.1 and refuses v1.5.0, and its plain-insert path is removed. **Valuation is unchanged:** `valuation.js` is byte-identical to the baseline tag, and all 16 parity scenarios produce the v1.5.0 snapshot apart from `web_release` (`tests/web-league-mode.test.js`).

| # | File | Change | Bytes | SHA-256 | Git blob |
|---|---|---|---|---|---|
| 5 | `calculator-ui.js` | `web_release` `v2.1` (the only change) | 21163 | `544469a7d28775e5adf3f7daf535188e863c4b0425e98f1d008cd2f2825f943e` | `735c8005843a7c675071c459632a7c7f9bd2d067` |
| 10 | `supabase/functions/accept-trade/index.ts` | Plain-insert wiring removed | 516 | `ffc47f563b212e6a3200397abca2f465c202264ea06d0b4cea33e814bce239d0` | `c561554a5c1c972d41b09ee5eee5d82dc26229f1` |
| 10a | `supabase/functions/accept-trade/handler.ts` | v1.5.0 path removed; every accepted release is a league trade | 2924 | `7928fe19ea6864498b394b9c8524ec3cd4714c190387e9a3ffd44d4128352665` | `db71e94b9580f70c0eadb5dbe69ecf3b2f2b8fff` |
| 10b | `supabase/functions/_shared/trade-validation.ts` | Accepted pairs: v2.0 / v4.4 and v2.1 / v4.4 | 7104 | `49e5b5ba335b58575b6c24d48c506c0400c8ec80199f2d0c942a263e1ce407de` | `a75a2b152d68f9f9ff8f06323f84bb5ea90d76dd` |

## Addendum: Web Release v3.0 (2026-11-27)

Web v3.0 changes `web_release` to `"v3.0"` and adds one asset field, `pick_id` (the chosen draft pick in League mode when the league tracks picks; `null` otherwise). **Valuation is unchanged:** `valuation.js` is byte-identical to the baseline tag. All parity scenarios produce the v1.5.0 snapshot apart from `web_release` and `pick_id: null` (`tests/web-league-mode.test.js`).

| # | File | Change | Bytes | SHA-256 | Git blob |
|---|---|---|---|---|---|
| 5 | `calculator-ui.js` | `web_release` `v3.0`; `pick_id` per asset; "Whose pick" field; submit waits for pick choices | 23017 | `776c8918b87e0a889feae41775931d8fcd23826870e76fc20d421ed546909809` | `c81deef1f425364714ede374628024d13dc81e2a` |
| 5a | `league-mode.js` | Pick choices, auto-selection and checks | 18328 | `d343727ac5e52970e765b16315e4ec4a14eec5cbe844119f6cb1d1ef5711b878` | `832dd986a703c1837cd2638af7c7709354766f5f` |
| 10b | `supabase/functions/_shared/trade-validation.ts` | Accepted pairs: v2.0, v2.1 and v3.0 / v4.4 | 7356 | `249aa97ea2090d3bb370537dd6cc858980ae8a279a358b428159cc730996fffd` | `9c40a0fc78cc7a1af33a705053a21892f97c2747` |

## Addendum: Web Release v3.1 (2026-11-27)

Web v3.1 changes `web_release` to `"v3.1"`, changes how a Draft Pick is entered (Timing → Round → Pick number, or Early / Mid / Late), and adds one asset field, `pick_number` (the actual pick for a current-draft pick; `null` otherwise). The stored pick label is still the Ruleset v4.4 value key. **Valuation is unchanged:** `valuation.js` is byte-identical to the baseline tag, and every parity scenario gives the v1.5.0 snapshot apart from `web_release`, `pick_id` and `pick_number`.

| # | File | Change | Bytes | SHA-256 | Git blob |
|---|---|---|---|---|---|
| 5 | `calculator-ui.js` | `web_release` `v3.1`; pick entry; `pick_number` per asset | 27751 | `9de03ac50675d44f059fee1e45715b93c7fc0c1e0018d16b1c801c7fd5b2479e` | `da99868a78bd59c9542b5dac92bb66085a2e53d2` |
| 6 | `trade-history.js` | "Pick 2.14" for numbered current picks | 16674 | `8f0714a745c557552ea416203cfa0d1ada18ede6815cea6b3a5541d21342a880` | `8a75a20d8cfe2851e0156d079f061c85af8b882a` |
| 10b | `supabase/functions/_shared/trade-validation.ts` | Accepted pairs: v2.0, v2.1, v3.0 and v3.1 / v4.4 | 7456 | `d50e5588e08e9b8f1dbd9e3bf2edc11b3c3bbf78f2eee5b9297927620cc62ed1` | `a3bddf04681cdac3a0754de7ea2f16bc1038e5e1` |

## Addendum: maintenance, old pages refused (2026-11-27)

`accept-trade` and `review-trade` accept only **v3.1 / v4.4**. Trades from pages left open since before an update (v3.0, v2.1, v2.0) are refused with "Unsupported Web Release version"; the member reloads and submits again. This is the v3.0 runbook's step 11, brought forward. Valuation and the site are unchanged.

| # | File | Change | Bytes | SHA-256 | Git blob |
|---|---|---|---|---|---|
| 10b | `supabase/functions/_shared/trade-validation.ts` | Accepted pairs: v3.1 / v4.4 only | 7171 | `de1d6a263e7df5ee8f256064ed8e06aa7c9451bbec5885fcbf80109e85179133` | `e50bf2f7f379d8ebe123216103a23b7f6f1842ff` |

## Addendum: Web Release v4.0 (2026-11-27)

Web v4.0 changes `web_release` to `"v4.0"`. The frozen trade snapshot is otherwise unchanged; the League submission adds `posture` (the FYI shown), stored outside the evaluation. **Valuation is unchanged:** `valuation.js` is byte-identical to the baseline tag, and every parity scenario gives the v1.5.0 snapshot apart from `web_release`, `pick_id` and `pick_number`.

| # | File | Change | Bytes | SHA-256 | Git blob |
|---|---|---|---|---|---|
| 5 | `calculator-ui.js` | `web_release` `v4.0`; League context panel hook; posture sent with the submission | 28072 | `10ba312b6cfac0dd238a24cd902e3a951d3d1b528173c663c73da951299a54bc` | `27383efda37f4560fa3f1ba3f33382c75a13703b` |
| 5a | `league-mode.js` | Posture FYI: records, labels, strength, warnings, snapshot | 29570 | `4a6ef2b8df1fe45f7dfe6e5517f8bc6ed2bda2781ecf138718e9dc8dba31c559` | `766b1807a507752239c0b72f13a75bd16a8542b3` |
| 10b | `supabase/functions/_shared/trade-validation.ts` | Accepted pairs: v3.1 and v4.0 / v4.4; posture validated | 7539 | `14a096df62a85e795feb01305434219f39e82fb2fd145a7079d19391cbdc34bb` | `3eadaef2fb63ea99e2f80f546a81c0ad324a1f61` |

## Addendum: maintenance, v3.1 pages refused (2026-11-27)

`accept-trade` and `review-trade` accept only **v4.0 / v4.4**. Trades from pages left open since before v4.0 (v3.1 and earlier) are refused with "Unsupported Web Release version"; the member reloads and submits again. This is the v4.0 runbook's step 8. Valuation and the site are unchanged.

| # | File | Change | Bytes | SHA-256 | Git blob |
|---|---|---|---|---|---|
| 10b | `supabase/functions/_shared/trade-validation.ts` | Accepted pairs: v4.0 / v4.4 only | 7540 | `534f6c3ce31b56d63f0fa60e12f2a468d7ddb175ee98b3de9377625880fe394b` | `8a97a1b9181ed7bee9fcd1e80d09c71d97b37fb0` |

## Addendum: maintenance, typo in the canonical spec (2026-12-26)

The "Supersedes" line said there is no released Ruleset v4.4; it meant **v4.3**. No rule, value or code changed, and `valuation.js` still matches its baseline hash.

| # | File | Change | Bytes | SHA-256 | Git blob |
|---|---|---|---|---|---|
| 1 | `docs/rules/CANONICAL_RULESET_v4.4.md` | "v4.4" → "v4.3" in one sentence | 9037 | `21b627f9470b7dc83345327f632bf24f63cccb79d238c0e5073046917d27c4ee` | `54c1565f157d259ea81552c08239bb58aa82dc53` |
