# Bitburner 3.0.2 compatibility and regression audit

The audit covers the November 30 release across the repository, including the warnings about `exportGameBonus` and darknet lab depth. Sources are the [official release](https://github.com/bitburner-official/bitburner-src/releases/tag/v3.0.2), the tagged engine source, and the supplied changelog. The same changes are checked against 3.0.1 so the testing branch can be pulled before or after upgrading the game.

## Fixes

- **BN1 augmentation installs:** `bin/bn1-stock.js` called `hasWSEAccount`, but the actual API is `hasWseAccount`. The catch converted this typo into an unknown portfolio, preventing a safe reset. Correct the spelling; continue requiring verified share counts before installing. A regression reproduces the old failure against the official stock API and covers holdings, an empty portfolio, missing TIX and no WSE account.
- **Blocked helper launches:** `runScriptLocal` could retry `exec` forever when home stayed full. Limit the launch attempt to ten seconds and report the failure to its caller. Successful requests retain their immediate, event-driven reply path. Existing dead-child, timeout, purchase, reserve and RPC checks remain in force.
- **Final BlackOp:** the old guard used an array as an index and assigned the action object where a task name was expected. It could still relocate or start stamina recovery during a manually started Operation Daedalus. Detect the active final operation before relocation/recovery decisions and leave it running. Normal and post-completion action selection still work.
- **Stopping scripts for an update:** `kill-all-scripts.js` compared the array returned by `ns.ps` to zero. Check its length so remote processes have exited before their copied scripts are removed, and stop the launch host last. The test reproduces the old cleanup race with a delayed process exit.

These four defects were already present; they are not claims that the 3.0.2 release introduced them.

## Release changes checked

| Change | Repository treatment and evidence |
| --- | --- |
| `exportGameBonus` renamed to `hasExportGameBonus` | The only reference in `ascend.js` was a malformed, commented-out TODO. Remove it. There is no active call to migrate and no new save-export dialog. |
| Lab `getServerDetails().depth` is now visible depth | `darknet.js` does not read this field or use `-1` to identify the lab. Its connection, session, model and online checks remain applicable. |
| Migration progress return value | No runtime call to `induceServerMigration`; no dependency on the old result. |
| `ns.port` and renamed handle methods | Helpers and coinflip use `ns.port` when available, falling back to the 3.0.1 API. RPC emptiness checks prefer `isEmpty` and fall back to `empty`. Modern-port tests reject any use of deprecated methods. Eight helper namespaces, error replies, immediate replies and primitive payloads run against the official port implementation. |
| Symbols rejected by ports; removed `isEmptyPort`/`isFullPort` | No runtime Symbol payloads or calls to the removed functions were found. Test-only stop sentinels do not cross game ports. |
| Stock map/reset fixes | The official stock API tests pass; existing initialization/retry protections remain. The BN1 typo above was a separate repository bug. |
| Overview hook markup | Stock HUD locates hook IDs and their table row instead of assuming paragraph nesting. Handles existing stats rows, unique IDs, cleanup and an absent HUD. Although the changelog mentions div hooks, the tagged overview component still renders paragraphs; tests cover that real row and the div variant. |
| Infiltration wire model/rendering | Render the released wire stage and drive the existing completion path. The automation uses the owned model's success transition rather than interpreting the old wire colors. BN1 dialogs, scan links and terminal input are also exercised against the released React components. |
| Bladeburner and sleeve action types | The runtime action names/fields used by the managers remain valid. Sleeve work/restart, shock policy, intelligence preparation and BN10 exit regressions pass. The final-operation guard above is separately reproduced. |
| Corporation expression parser and popularity change | Corporation checks use the actual released formula parser and engine classes. Production, warehouses, exports, funding, product design, public growth, pricing and bribes pass. This compatibility patch does not replace the existing investment policy. |
| Contract validation | The grid solver's answers pass the stricter official validator for all 128 open-endpoint 3x3 grids and 400 deterministic 6–12 cell-wide/high grids. Existing contract quarantine remains. |
| Gang formula/enum changes; Hacknet RAM change | API references and existing gang, purchase, progression and Hacknet checks pass. The managers obtain live member data rather than copying the changed gang level formula. |
| Darknet access checks, lab growth and rewards | Autopilot checks navigator access. The labyrinth walk uses reported directions rather than a fixed maze size. No `promoteStock` call depends on the old TIX rule. |
| Hacking, sharing, Go, factions, resets and deployment | Existing regression suites pass on both releases. The API scan checks 119 runtime JavaScript files and 321 unique API paths, including literal calls through RAM-offloaded helpers. Dynamic helper method names were reviewed separately. |

## Validation and limits

- **64 suites passed on 3.0.2 and 64 on 3.0.1; none skipped.** Reports: [3.0.2](validation-3.0.2.json), [3.0.1](validation-3.0.1.json). The final shutdown suite was run separately after the 63-suite batch; both reports include its result.
- Every runtime JavaScript file parses and `git diff --check` passes.
- Official RAM analysis compares this patch with `0c26cc9`: the measured resident managers have unchanged RAM, including autopilot 4.20 GB, kernel 5.85 GB, corporation 5.50 GB, stocks 6.05 GB, sleeves 3.35 GB and Bladeburner 3.30 GB. The one-shot BN1 stock check increases from 9.65 to 9.70 GB because its corrected API now has its proper cost. [Full measurements](ram-impact.json).
- Tests run on Node 24.22.3 with the official game source. The 3.0.1 checkout has the exact `v3.0.1` tree; report metadata records both commit and tree. Test-only adapters accommodate upstream internal factory, serialization and UI-module refactors without replacing game arithmetic. Existing fixture omissions and a sharing assertion that outlived its simulated batch were corrected.
- No new resident script or in-game diagnostic is added. `audit/` remains excluded from normal `git-pull`; `hacks.js` and `dev.js` remain available.

These are automated engine/UI fixtures and source checks, not a live run of the user's Steam save or a complete BitNode speed benchmark. They cannot guarantee behavior for every save, undocumented UI internal, or future release. The existing corporation growth replay also does not guarantee a particular time to bribe eligibility.

## Reproduce

Use separate engine checkouts for tags `v3.0.1` and `v3.0.2`. Install test dependencies outside the game scripts:

```sh
mkdir -p /tmp/bitburner-ui-302
npm install --prefix /tmp/bitburner-ui-302 react@17.0.2 react-dom@17.0.2 @mui/material@5.18.0 @emotion/react@11.14.0 @emotion/styled@11.14.1 typescript@5.9.3 jsdom@26.1.0 expr-eval-fork@3.0.3
python audit/2026-11-04-full-audit/run-checks.py /path/to/bitburner-3.0.2 /tmp/bitburner-ui-302 /tmp/validation-3.0.2.json
python audit/2026-11-04-full-audit/run-checks.py /path/to/bitburner-3.0.1 /tmp/bitburner-ui-302 /tmp/validation-3.0.1.json
AUDIT_REQUIRE_FROM=/tmp/bitburner-ui-302/package.json node --expose-internals audit/2026-10-17-speedrun/checks/ram-impact.mjs /path/to/bitburner-3.0.2 0c26cc9
```

## Apply in game

Pull `run git-pull.js --branch testing/bn1-go-audit` and check that the downloads succeeded. Restart the running managers, including offloaded instances, so they load the new code. For a complete restart, run `run kill-all-scripts.js`, wait for it to finish, then `run autopilot.js`. The existing corporation, products and saved progression remain in place; no new corporation or BitNode reset is required.
