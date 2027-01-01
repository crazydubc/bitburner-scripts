# BN12: home helper launch timeouts

The reported stack stops at `ns.exec` returning zero for ten seconds, before `getCorporation` runs. Moving the manager to another host does not move its request/reply helpers. There was no live RAM snapshot; the following is a reproduced failure mode, not a measurement of the player's save.

## Reproduction

[Home pressure replay](checks/home-pressure.mjs) runs the dispatcher and launcher from `2f9b0bf` and the current versions. A simulated 256 GB home has 20 GB in use, a 4.9 GB dispatcher and one kernel-owned share worker (42 × 4.1 GB). A 30-thread weaken request fits in the remaining 58.9 GB. Previously the dispatcher kept sharing and left only 11.3 GB after its own exit. The remote manager made 1,001 unsuccessful attempts to launch the 23.6 GB helper, then threw the reported error.

The same request now releases the owned worker and places all 30 threads. Home has 183.5 GB free before the share controller refills. The standard corporation getter starts at 11.6 GB, including when that is all that is available. Composite reads and guarded writes retain their separate budgets.

## Allocation rules

| Home size (GB) | Minimum left by batches and sharing | Minimum left by manager placement |
| --- | ---: | ---: |
| 32 or less | 32 GB (no home batches) | 16 GB |
| 64 | 32 GB | 24 GB |
| 128 | 48 GB | 32 GB |
| 256 or more | 64 GB | 32 GB |

The columns overlap. Managers can use part of the worker buffer, and helpers can use the remaining space. Sharing still honors a larger configured buffer or percentage. Backdoors respect the larger of the manager floor and their configured minimum. The planner also accounts for the dispatcher itself and excludes disabled Hacknet hosts. The dispatcher rechecks capacity after yielding and stops before the next batch if it no longer fits. This can reduce thread counts on a saturated host; it does not change the batch limit or timing policy.

Only launches without a PID retry. Retries start at 10 ms, back off to 200 ms and keep the ten-second deadline. A final failure reports requested RAM and, if the small measurement helper fits, free RAM. The readback never retries itself. There is no new resident process.

## Checking a live game

Use **Active Scripts → Kill All Scripts**, then run these separately from home:

```text
run git-pull.js --branch testing/bn1-go-audit
run autopilot.js
```

Wait for the sync to finish before starting autopilot. Watch several full hacking waves with sharing active. The corporation should keep advancing, and ordinary helpers should still run when the batch starts. The HUD can show less free RAM while helpers or other jobs are using the buffer. If a timeout recurs, capture the new error text and the script name.

## Verification

- [3.0.1 checks](validation-3.0.1.json) and [3.0.2 checks](validation-3.0.2.json) include the replay, interrupted waves, reserve boundaries, offloading, the BN1 bootstrap, corporation safeguards and existing large-wave tests.
- [3.0.2 RAM comparison](ram-impact.json): no startup cost changes across 58 scripts. This measures script cost, not the amount of RAM deliberately left available or live income.
