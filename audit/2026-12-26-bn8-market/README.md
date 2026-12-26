# BN8: protect a profitable run while funding Daedalus

The reported $4b cash and $20.2b holdings correspond to about $24.2b after liquidation. Net is a performance measure, not another asset. The 97 installed entries reported by autopilot come from the same installed list the game checks. The invite requires cash, so with the reported skills and count, the shortfall is about $75.8b.

## What changed

- Autopilot protects a trading portfolio above the $8b reserve once the installed-count and skill checks pass. The four-hour timer no longer destroys it. Allow one normal market cycle between positions; a cash-only stall without recent investments can still take the recovery reset. The Red Pill and reaching the installed-count requirement still take priority.
- While raising money, the autopilot log shows cash, expected sale proceeds after fees, gap and 4S status. Recheck cash after the server scan. At $100b, reserve the invitation funds **before** triggering the one-shot sale; resume trading on a shortfall.
- Autopilot in BN8 now reinvests above 12% cash, aiming to retain 5% or the active reserve, whichever is larger. The casino and purchase guards still apply. Before 4S, the unknown-cycle window allows buys after history warm-up instead of exactly matching the blackout. With 4S, rank purchases by estimated remaining return after spread. Only rotate a weak holding if there is sufficient capacity, forecast advantage and room for fees.
- A normal market refresh reads all symbols in one helper per field: 3 calls before 4S, 5 with 4S (previously 99 or 165 for 33 symbols). The helper batches only synchronous reads. Trades remain individual and a bad symbol invalidates the pass.

## Paired market replays

[Replay](market-replay.mjs) and [raw results](market-replay.json). Both strategies ran on 12 identical starting seeds per scenario with the official 3.0.2 market initialization, price updates, inversions, transaction impact, spread and commission. Both start at $10.25b in a mature BN8 with the casino complete. The test uses a conservative $100.1b liquidation target for both versions.

| Starting access | Time limit | Previous trader (0a97f3a) | Updated trader |
| --- | --- | ---: | ---: |
| 4S API | 4 hours | 3/12 | 12/12 |
| 4S API | 8 hours | 12/12 | 12/12 |
| No 4S | 4 hours | 0/12 | 0/12 |
| No 4S | 8 hours | 7/12 | 11/12 |

With 4S, median time to the target fell from 270.25 to 150.9 minutes. Starting without 4S, 8/12 revised runs purchased the API within four hours versus 3/12 before. One revised run still missed the target at eight hours. These are trader comparisons, not predictions for a save: one observation per six-second tick, no forced resets, external spending, downtime or darknet boosts. The scheduler tests separately exercise the four-hour boundary, sales, shortfalls, membership and Red Pill handoff.

Run from the repository root with Node 24 and a checkout of the game:

```sh
node audit/2026-12-26-bn8-market/market-replay.mjs ../bitburner-engine-3.0.2 0a97f3a 12
```

All 69 regression suites passed on [3.0.1](validation-3.0.1.json) and [3.0.2](validation-3.0.2.json). [RAM comparison](ram-impact.json): 56 scripts unchanged, including autopilot (4.20 GB), stockmaster (6.05 GB) and the stock helper (5.60 GB).
