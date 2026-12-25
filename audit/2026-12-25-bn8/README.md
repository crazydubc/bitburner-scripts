# BN8.1: repeated Homicide and an install that never started

The log's "3 augs + 2 NF" counts both **affordable** and already purchased augmentations. It is possible for the Augmentations screen to be empty. Autopilot plans the purchase first; ascend liquidates and runs the buyer before installing.

## Reproduction and change

- **Reset:** at $16b, 30 installed augmentations and hacking 2,600, the previous BN8 code set the $100b Daedalus reserve flag without enough assets. It printed "Time to install (hard-cap)" before the flag vetoed the install, then overwrote the reserve file with the purchase quote. The counts and cash match the report; hacking and installed count are test inputs. We did not load the player's save.
- **Cash:** an unfunded invitation no longer blocks the four-hour cap or locks trading cash. BN8 relies on the existing portfolio reserve while trading; the purchase quote is not a second reserve. Keep the $8b stock target and $10b casino completion requirement. Hold actual Daedalus cash or a qualifying liquidation, retry trading after a shortfall, and leave unreadable holdings alone. Once joined, protect membership while earning The Red Pill. Report the reason for a BN8 hold instead of announcing an install.
- **Player work:** zero favor unlocks donations, not free reputation. Earn rep to reduce the donation bill; keep the buyer responsible for the balance. Prioritize The Red Pill at Daedalus. Exclude neutral multipliers when picking targets, retain crime for actual invite deficits, and replace idle crime with free Computer Science where a university is available. Do not travel away from a pending invitation for a class.
- **Access:** port openers remain useful for backdoor factions when hacking pays nothing. Schedule the ordinary program buyer with room above the reserve for the full $337m list at 3.0.1/3.0.2 prices. Match ascend's BN8 Stanek skip.
- **Trading:** a reversal during the pre-4S minimum hold could open the opposite side of an existing position. Reject conflicting buys. On an existing mixed position, unwind the side against the forecast and reread before trading again, even if the sale is smaller than commission. One-shot and persistent liquidation still sell both sides.

## Checks

The new worker/autopilot fixture reproduces both old loops at commit `0f79dcb` and checks the fix, including a short liquidation, a missing valuation and a funded invitation. The stockmaster recovery suite uses the official stock read APIs with simulated orders and the reported FSIG and CTYS positions. The full gates passed 68/68 per engine. See the validation JSON files and the 3.0.2 RAM comparison (55 scripts, no increase). These checks do not measure live stock returns or time to finish BN8.

## In-game check

From home, run each command separately and let the previous one finish:

```text
run kill-all-scripts.js
run git-pull.js --branch testing/bn1-go-audit
run autopilot.js
```

The first command stops all scripts and clears remote script copies. It does not reset the node or sell positions. Wait for a successful sync before restarting. The next fresh faction-manager quote may trigger an immediate install if the cap has already elapsed. With Daedalus already joined, look for the Red Pill route instead. Stockmaster needs a fresh price history before trading without 4S.
