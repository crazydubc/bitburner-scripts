# BN8: Church access and Daedalus

This supersedes the BN8 Gift skip in 3b9bcc0. The game rejects Stanek's Gift if **either** the purchase queue or the installed list contains a different augmentation, except NeuroFlux Governor. An augmentation reset won't reopen the Church. It is optional for Daedalus, so continue the existing BitNode.

- With active SF13 or in BN13, autopilot checks for Genesis at startup before launching other automation. Direct ascends also try before buying, unless explicitly skipped. Standalone faction purchases warn only if the opportunity is still open.
- Genesis counts as one installed augmentation. The minimum BN8 grid fits a hacking fragment; charging it can offset the hacking penalty, but not the Gift's other penalties. The kernel checks for the installed Gift before querying fragments, so a locked save can still batch.
- At startup in BN8 with Singularity, autopilot reports the installed count, cash, hacking and lowest combat skill while pursuing the invitation. BN8 normally requires 30 installed augmentations (NeuroFlux counts once), $100b cash and either 2,500 hacking or 1,500 in all four combat skills. Both skill routes now qualify for invite liquidation. The cash and installed-count requirements still apply.

Game sources: [eligibility](https://github.com/bitburner-official/bitburner-src/blob/v3.0.2/src/CotMG/Helper.tsx), [acceptance and access checks](https://github.com/bitburner-official/bitburner-src/blob/v3.0.2/src/NetscriptFunctions/Stanek.ts), [faction requirements](https://github.com/bitburner-official/bitburner-src/blob/v3.0.2/src/Faction/FactionInfo.tsx).

All 69 automated suites passed on [3.0.1](validation-3.0.1.json) and [3.0.2](validation-3.0.2.json). Tests exercise the game's acceptance logic with in-memory players, the manual purchase guard, fragment access and the 1,499/1,500 combat boundary. [All 55 RAM measurements](ram-impact.json) matched 3b9bcc0 on 3.0.2. No live Steam save was used.
