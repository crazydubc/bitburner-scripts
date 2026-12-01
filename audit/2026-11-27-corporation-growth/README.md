# Public Tobacco growth outside BN3

The BN7.3 report showed $305.515b in corporation funds, $2.009m/s net income, a $5b reserve, and a $123.742b valuation against the game's $100t bribe threshold. Tobacco sold all three products in all six cities, but its main office still had ten employees. Its log explicitly rejected both three-seat upgrades and replacement products on payback grounds. Agriculture and Tobacco were the only divisions listed.

## Causes and changes

1. **A cash-preservation objective stalled a company that still needed to grow.** The public planner required an investment to repay its entire purchase price and any missed product sales before the projected node finish. If no such investment exists and bribes remain locked, it now compares the positive projected operating benefit per dollar of affordable investments. It still prefers a fully paying investment when one exists. This fallback requires time for a full design cycle; it does not bypass the node-finish check, live bills, operating reserve, or replacement downtime. This intentionally trades idle corporate cash for recurring income. It is not a promise that every purchase pays back during this node.

2. **Office growth and booster space were missing from that comparison.** The same planner now quotes bounded main-office expansions, including hiring time and a conservative payroll allowance. During the pre-bribe growth phase it also quotes warehouse expansion together with its booster inventory. Warehouses can improve production before storage is completely full. Extra production is still limited by working space and discounted for dilution of the measured Plant supply. Existing purchase-phase material orders and warehouse-clearance safeguards handle the stock; there is no standing unlimited buy.

3. **The lean supply chain never graduated out of its startup configuration.** The low-valuation opener can defer Chemical. Public operation now completes that missing supplier when the entire footprint is affordable while leaving an equal amount for Tobacco, plus bills and the next design. A three-person Chemical office keeps one researcher and two production workers; previously it could remain at zero RP forever. Existing export setup connects Chemicals to Agriculture and prioritizes Tobacco's Plant route. No Restaurant expansion is added.

The warehouse helper rechecks the current public company, phase, lineup, price, all divisions' unpaid bills, temporary RAM, and cash including the booster budget before paying. Larger design offices use a separate internal helper mode, preserving the older three-seat helper's argument contract for scripts already running during an update. These modes are internal implementation details, not user flags.

## Comparison and limits

`checks/public-supply.mjs` runs both `c61c9a5` and the revised manager against the Steam 3.0.1 corporation classes, using all five phases, actual material imports, research, production, sales, costs and the repository's guarded purchases. The managers restart every two hours. The starting treasury, small Tobacco footprint and missing Chemical division follow the report; hidden employee attributes, Agriculture's exact footprint and market conditions are controlled assumptions. This is not the user's save.

| After six modeled hours | Previous code | Revised code |
| --- | ---: | ---: |
| Corporation net income | $3.08m/s | $12.01m/s |
| Tobacco main-office seats | 10 | 34 |
| Plant quality in Sector-12 | 7.59 | 62.22 |
| New products beyond v3 | None | v4–v6 completed |
| Chemical | Missing | Producing and researching |
| Remaining corporate cash | $360.47b | $34.29b |
| Lowest corporate cash | $303.70b | $5.29b |

The old controller retained more cash but did not develop the line. The revised controller grew production and product quality; it did **not** reach the $100t bribe valuation in this six-hour fixture. Actual growth and time to bribe eligibility depend on the save and BitNode. The tests also check valuation multipliers 1 and 0.001, a small treasury, a full division limit, node completion, and changed RAM/cash/price/phase/lineup at the moment of a warehouse or office purchase.

Run from the repository using Node 24 and the [matching engine revision](https://github.com/bitburner-official/bitburner-src/tree/3162fd2590e221eadd0c0fbd46151913f7c4c41c):

```sh
node audit/2026-11-27-corporation-growth/checks/public-supply.mjs /path/to/bitburner-src
```

Existing corporation checks also cover the private supply/funding path, recurring bribes with and without native TA.II, retained profitable sellers, product design, all-city production, full-warehouse recovery, sale-price parsing, exports, and helper result handling.

The official RAM analyzer still reports **5.50 GB** for `corporation.js` and **23.60 GB** for the ordinary helper. A guarded warehouse purchase needs 51.60 GB temporarily; the existing 61.60 GB peak for office/campaign checks is unchanged. Audit fixtures remain excluded from the default game download. No new runtime diagnostic or background script is added.

## Applying to the existing company

Run `run git-pull.js --branch testing/bn1-go-audit`. In Active Scripts, stop the existing `corporation.js`, including an offloaded instance, and let autopilot launch the updated manager. Keep the company and its products. Allow several corporation cycles for sales observations. The script log reports the completed supply-chain work and subsequent public investments, including when it is building recurring income while bribes are locked.
