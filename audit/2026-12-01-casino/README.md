# Coinflip background collection and wager growth

Two existing behaviors could make casino automation unnecessarily slow. Neither was a new sleep introduced by the port-API migration.

1. **The background handoff silently failed.** The old script searched for Terminal using a long chain of nested `div` elements. The released sidebar item uses a list item, so the selector did not find it in the UI fixture. An optional `.click()` hid the failure. The script still announced that the user could do something else, but kept the casino mounted while replaying paid flips. Each flip then updated the visible React component.
2. **A small starting bankroll became a permanent small wager.** The script used `Math.min(10000, player.money)` once, from an earlier player snapshot. At a $1,000 wager, $10b requires ten million winning flips instead of one million at the $10,000 maximum. More money earned later never raised the wager. A zero wager could make no progress indefinitely.

The script now selects Terminal by its label, expands the Hacking section when necessary, and checks that the coin controls have actually unmounted before announcing background collection. It captures both trusted handlers after setting the final wager, so subsequent bets do not depend on DOM properties remaining on detached buttons. Missing or blocked navigation produces a bounded error instead of starting the slow visible payout loop.

After recording the sequence, it reads current funds. If funds are below $10,000, it uses the known winning sequence to grow the bankroll, increasing the wager after each win. It preserves the sequence offset when it switches to background collection at the maximum wager. With no whole dollar available it sleeps while waiting for seed money. Optional unfocus checks now return immediately when there is no focus screen, instead of retrying a missing button repeatedly.

The initial 1,024 free flips still need the casino page. Once the script opens Terminal and prints `Sequence captured. Collecting casino winnings in the background.`, other in-game pages can be used. This test covers an unmounted casino page, not minimizing the Steam application, browser background-tab throttling, suspending the computer, or offline earnings.

## Regression evidence

`checks/casino-ui.mjs` renders the official tagged `CoinFlip`, `BetInput` and `SidebarItem` components with React/MUI. It uses the released RNG, trusted callbacks, wager validation and casino accounting against an in-memory player. Only the app shell, player storage and the button-unlock timers are simulated. Those timers control the disabled UI appearance; the script invokes the trusted handler directly.

The comparison starts $200,000 short of the casino goal to keep the test bounded. Results are action counts, not live wall-clock predictions:

| Case | Previous code | Revised code |
| --- | ---: | ---: |
| Starting cash at least $10,000: paid flips | 20 | 20 |
| Those paid flips with casino still mounted | 20 | 0 |
| Starting cash $1,000: paid flips to reach the goal | 200 | 23 |
| Those flips with casino still mounted | 200 | 4 bankroll-building flips |

The low-cash result includes four winning wagers that turn $1,000 into $16,000, then nineteen $10,000 wagers. It finishes $5,000 above the test's target because the last wager is indivisible. The actual game accounting and casino limit remain authoritative.

Additional cases cover a collapsed sidebar, delayed unmount, missing/blocked navigation, deleted React props on detached nodes, multiple RNG seeds, and zero cash followed by one dollar of seed income. The earlier BN1 wrapper test mocked navigation and therefore did not detect this handoff failure; it is now supplemented by this component test.

All **65 regression suites passed on each version, none skipped**. Reports: [3.0.2 checks](validation-3.0.2.json), [3.0.1 checks](validation-3.0.1.json). [RAM measurements](ram-impact.json): `coinflip.js` remains 4.10 GB, the home BN1 casino wrapper 6.50 GB, and its controller 8.00 GB. The BN1 wrapper checks still cover its retained 16 GB remote allocation. No new runtime dependency or diagnostic script is added. The $8b reserve and verified $10b stock-purchase gate are unchanged.

Reproduce with the test dependencies described in the [3.0.2 audit](../2026-12-01-v3.0.2/README.md):

```sh
AUDIT_REQUIRE_FROM=/tmp/bitburner-ui-302/package.json node audit/2026-12-01-casino/checks/casino-ui.mjs /path/to/bitburner-src
```

## Update

Run `run git-pull.js --branch testing/bn1-go-audit`. Stop the existing coinflip instance in Active Scripts, including an offloaded instance, then run `run coinflip.js` again. For the BN1 first-cycle controller, restart through `run bn1-auto.js` instead of starting a second casino script. Keep the casino page open for sampling; the script opens Terminal when ready for background collection. A stopped script can safely resample the current RNG position and continue from the casino earnings already recorded this installation.
