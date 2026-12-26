import {
  getConfiguration, getActiveSourceFiles, getBNMults, getReserve, purchase,
  formatMoney, formatNumberShort, formatDuration, hasTixApi, getPlayerInfo, getReset, findPids, stockRun
} from './utils.js'

let disableShorts = false;
let commission = 100000; // Buy/sell commission. Expected profit must exceed this to buy anything.
let totalProfit = 0.0; // We can keep track of how much we've earned since start.
let lastLog = ""; // We update faster than the stock-market ticks, but we don't log anything unless there's been a change
let allStockSymbols = null; // Stores the set of all symbols collected at start
let mock = false; // If set to true, will "mock" buy/sell but not actually buy/sell anythingorecast
let noisy = false; // If set to true, tprints and announces each time stocks are bought/sold
// Pre-4S configuration (influences how we play the stock market before we have 4S data, after which everything's fool-proof)
let showMarketSummary = false;  // If set to true, will always generate and display the pre-4s forecast table in a separate tail window
let minTickHistory; // This much history must be gathered before we will offer a stock forecast.
let longTermForecastWindowLength; // This much history will be used to determine the historical probability of the stock (so long as no inversions are detected)
let nearTermForecastWindowLength; // This much history will be used to detect recent negative trends and act on them immediately.
// The following pre-4s constants are hard-coded (not configurable via command line) but may require tweaking
const marketCycleLength = 75; // Every this many ticks, all stocks have a 45% chance of "reversing" their probability. Something we must detect and act on quick to not lose profits.
const maxTickHistory = 151; // This much history will be kept for purposes of detemining volatility and perhaps one day pinpointing the market cycle tick
const inversionDetectionTolerance = 0.10; // If the near-term forecast is within this distance of (1 - long-term forecast), consider it a potential "inversion"
const inversionLagTolerance = 5; // An inversion is "trusted" up to this many ticks after the normal nearTermForecastWindowLength expected detection time
// (Note: 33 total stocks * 45% inversion chance each cycle = ~15 expected inversions per cycle)
// The following pre-4s values are set during the lifetime of the program
let marketCycleDetected = false; // We should not make risky purchasing decisions until the stock market cycle is detected. This can take a long time, but we'll be thanked
let detectedCycleTick = 0; // This will be reset to zero once we've detected the market cycle point.
let inversionAgreementThreshold = 6; // If this many stocks are detected as being in an "inversion", consider this the stock market cycle point
const expectedTickTime = 6000;
const catchUpTickTime = 4000;
let lastTick = 0;
let sleepInterval = 1000;
let resetInfo = (/**@returns{ResetInfo}*/() => undefined)(); // Information about the current bitnode
let bitNodeMults = (/**@returns{BitNodeMultipliers}*/() => undefined)();

let options;
const argsSchema = [
  ['l', false], // Stop other stockmaster instances, sell all stocks, and stay running without buying until stopped/reset
  ['liquidate', false], // Long-form alias for the above flag.
  ['liquidate-once', false], // Sell and exit, for automated callers that manage their own trading pause/reset
  ['mock', false], // If set to true, will "mock" buy/sell but not actually buy/sell anything
  ['noisy', false], // If set to true, tprints and announces each time stocks are bought/sold
  ['disable-shorts', false], // If set to true, will not short any stocks. Will be set depending on having SF8.2 by default.
  ['reserve', null], // A fixed amount of money to not spend
  ['fracB', 0.4], // Fraction of assets to have as liquid before we consider buying more stock
  ['fracH', 0.2], // Fraction of assets to retain as cash in hand when buying
  ['buy-threshold', 0.0001], // Buy only stocks forecasted to earn better than a 0.01% return (1 Basis Point)
  ['sell-threshold', 0], // Sell stocks forecasted to earn less than this return (default 0% - which happens when prob hits 50% or worse)
  ['diversification', 0.34], // Before we have 4S data, we will not hold more than this fraction of our portfolio as a single stock
  ['disableHud', false], // Disable showing stock value in the HUD panel
  ['disable-purchase-tix-api', false], // Disable purchasing the TIX API if you do not already have it.
  // The following settings are related only to tweaking pre-4s stock-market logic
  ['show-pre-4s-forecast', false], // If set to true, will always generate and display the pre-4s forecast (if false, it's only shown while we hold no stocks)
  ['show-market-summary', false], // Same effect as "show-pre-4s-forecast", this market summary has become so informative, it's valuable even with 4s
  ['pre-4s-buy-threshold-probability', 0.15], // Before we have 4S data, only buy stocks whose probability is more than this far away from 0.5, to account for imprecision
  ['pre-4s-buy-threshold-return', 0.0015], // Before we have 4S data, Buy only stocks forecasted to earn better than this return (default 0.25% or 25 Basis Points)
  ['pre-4s-sell-threshold-return', 0.0005], // Before we have 4S data, Sell stocks forecasted to earn less than this return (default 0.15% or 15 Basis Points)
  ['pre-4s-min-tick-history', 21], // This much history must be gathered before we will use pre-4s stock forecasts to make buy/sell decisions. (Default 21)
  ['pre-4s-forecast-window', 51], // This much history will be used to determine the historical probability of the stock (so long as no inversions are detected) (Default 76)
  ['pre-4s-inversion-detection-window', 10], // This much history will be used to detect recent negative trends and act on them immediately. (Default 10)
  ['pre-4s-min-blackout-window', 10], // Do not make any new purchases this many ticks before the detected stock market cycle tick, to avoid buying a position that reverses soon after
  ['pre-4s-minimum-hold-time', 10], // A recently bought position must be held for this long before selling, to avoid rash decisions due to noise after a fresh market cycle. (Default 10)
  ['buy-4s-budget', 0.8], // Maximum corpus value we will sacrifice in order to buy 4S. Setting to 0 will never buy 4s.
];

export function autocomplete(data, args) {
  data.flags(argsSchema);
  return [];
}

/** Requires access to the TIX API. Purchases access to the 4S Mkt Data API as soon as it can
 * @param {NS} ns */
export async function main(ns) {
  const runOptions = getConfiguration(ns, argsSchema);
  if (!runOptions) return; // Invalid options, or ran in --help mode.
  const marketStatus = { unavailable: false, nextWarning: 0 };

  // If given the "liquidate" command, try to kill any versions of this script trading in stocks
  // NOTE: We must do this immediately before we start resetting / overwriting global state below (which is shared between script instances)
  const hasTixApiAccess = await hasTixApi(ns);
  if (runOptions.l || runOptions.liquidate || runOptions['liquidate-once']) {
    if (runOptions.mock) return log(ns, 'ERROR: Liquidation requires real trades; remove --mock to sell and pause trading.', true, 'error');
    log(ns, 'INFO: Killing any other stockmaster processes...', true, 'info');
    const pids = await findPids(ns, 'stockmaster.js');
    for (const pid of pids) {
      if (pid !== ns.pid) ns.kill(pid);
    }
    mock = false; // Another instance may have left shared mock state behind.
    if (hasTixApiAccess) {
      log(ns, 'INFO: Checking for and liquidating any stocks...', true, 'info');
      while (true) {
        try {
          await liquidate(ns); // Every pass rereads positions, including after a partially completed sale.
          break;
        } catch (error) {
          await pauseForStockMarket(ns, error, marketStatus);
        }
      }
    } else {
      log(ns, 'WARN: No TIX API access. Sell any positions manually on the Stock Market screen.', true, 'warning');
    }
    if (runOptions['liquidate-once']) return;
    log(ns, 'INFO: Trading paused. Leave this liquidator running until installation; autopilot can stay running. To resume trading, stop this process in Active Scripts.', true, 'info');
    ns.disableLog('sleep');
    while (true) await ns.sleep(60_000); // Stay visible to autopilot; never enter the buying loop.
  } // Otherwise, prevent multiple instances of this script from being started, even with different args.
  if ((await findPids(ns, 'stockmaster.js')).some(pid => pid !== ns.pid)) return;

  ns.disableLog("ALL");
  // Extract various options from the args (globals, purchasing decision factors, pre-4s factors)
  options = runOptions; // We don't set the global "options" until we're sure this is the only running instance
  mock = options.mock;
  noisy = options.noisy;
  const fracB = options.fracB;
  const fracH = options.fracH;
  const diversification = options.diversification;
  const disableHud = options.disableHud || options.liquidate || options.mock;
  disableShorts = options['disable-shorts'];
  const pre4sBuyThresholdProbability = options['pre-4s-buy-threshold-probability'];
  const pre4sMinBlackoutWindow = options['pre-4s-min-blackout-window'] || 1;
  const pre4sMinHoldTime = options['pre-4s-minimum-hold-time'] || 0;
  minTickHistory = options['pre-4s-min-tick-history'] || 21;
  nearTermForecastWindowLength = options['pre-4s-inversion-detection-window'] || 10;
  longTermForecastWindowLength = options['pre-4s-forecast-window'] || (marketCycleLength + 1);
  showMarketSummary = options['show-pre-4s-forecast'] || options['show-market-summary'];
  // Other global values must be reset at start lest they be left in memory from a prior run
  lastTick = 0, totalProfit = 0, lastLog = "", marketCycleDetected = false, detectedCycleTick = 0, inversionAgreementThreshold = 6;
  let myStocks = [], allStocks = [];
  let player = await getPlayerInfo(ns);
  resetInfo = await getReset(ns);
  const wallStreet = resetInfo.currentNode === 8;

  if (!hasTixApiAccess) { // You cannot use the stockmaster until you have API access
    if (options['disable-purchase-tix-api'])
      return log(ns, "ERROR: You do not have stock market API access, and --disable-purchase-tix-api is set.", true);
    let success = false;
    log(ns, `INFO: You are missing stock market API access. (NOTE: This is granted for free once you have SF8). ` +
      `Waiting until we have the 5b needed to buy it. (Run with --disable-purchase-tix-api to disable this feature.)`, true);
    do {
      await ns.sleep(sleepInterval);
      try {
        const reserve = options['reserve'] != null ? options['reserve'] : await getReserve(ns);
        player = await getPlayerInfo(ns);
        success = await tryGetStockMarketAccess(ns, player.money - reserve);
      } catch (err) {
        log(ns, `WARNING: stockmaster.js Caught (and suppressed) an unexpected error while waiting to buy stock market access:\n` +
          (typeof err === 'string' ? err : err.message || JSON.stringify(err)), false, 'warning');
      }
    } while (!success);
  }

  const effectiveSourceFiles = await getActiveSourceFiles(ns, true); // Find out what source files the user has unlocked
  if (!disableShorts && (effectiveSourceFiles[8] ?? 0) < 2) {
    log(ns, "INFO: Shorting stocks has been disabled (you have not yet unlocked access to shorting)");
    disableShorts = true;
  }

  bitNodeMults = await getBNMults(ns);

  if (showMarketSummary) await launchSummaryTail(ns); // Opens a separate script / window to continuously display the Pre4S forecast

  let hudElement = null;
  if (!disableHud) {
    hudElement = initializeHud();
    ns.atExit(() => hudElement?.closest('tr')?.remove());
  }

  log(ns, `Welcome! Please note: all stock purchases will initially result in a Net (unrealized) Loss. This is not only due to commission, but because each stock has a 'spread' (difference in buy price and sell price). ` +
    `This script is designed to buy stocks that are most likely to surpass that loss and turn a profit, but it will take a few minutes to see the progress.\n\n` +
    `If you choose to stop the script, make sure you SELL all your stocks (can go 'run ${ns.getScriptName()} --liquidate') to get your money back.`)

  let pre4s = true;
  let marketReady = false;
  while (true) {
    try {
      if (!marketReady) {
        allStockSymbols = await stockRun(ns, 'getSymbols');
        const freshStocks = await initAllStocks(ns);
        // Keep simulated holdings in --mock mode while discarding forecasts spanning unreadable ticks.
        if (mock) for (const stk of freshStocks) {
          const previous = allStocks.find(old => old.sym === stk.sym);
          if (previous) for (const field of ['sharesLong', 'boughtPrice', 'sharesShort', 'boughtPriceShort'])
            stk[field] = previous[field];
        }
        allStocks = freshStocks;
        lastTick = 0, marketCycleDetected = false, detectedCycleTick = 0, inversionAgreementThreshold = 6;
        marketReady = true;
      }
      const playerStats = await getPlayerInfo(ns);
      const reserve = options['reserve'] != null ? options['reserve'] : await getReserve(ns);
      // Check whether we have 4s access yes (once we do, we can stop checking)
      if (pre4s) pre4s = !ns.stock.has4SDataTixApi();
      const holdings = await refresh(ns, !pre4s, allStocks, myStocks); // Returns total stock value
      if (marketStatus.unavailable) {
        marketStatus.unavailable = false;
        log(ns, 'INFO: Stock data is readable again. Resuming with fresh positions and forecasts.', true);
      }
      const corpus = holdings + playerStats.money; // Corpus means total stocks + cash
      const maxHoldings = (1 - fracH) * corpus; // The largest value of stock we could hold without violiating fracH (Fraction to keep as cash)
      if (pre4s && !mock && await tryGet4SApi(ns, playerStats, corpus * (options['buy-4s-budget'] - fracH) - reserve))
        continue; // Start the loop over if we just bought 4S API access
      // Be more conservative with our decisions if we don't have 4S data
      const thresholdToBuy = pre4s ? options['pre-4s-buy-threshold-return'] : options['buy-threshold'];
      const thresholdToSell = pre4s ? options['pre-4s-sell-threshold-return'] : options['sell-threshold'];
      if (myStocks.length > 0)
        doStatusUpdate(ns, allStocks, myStocks, hudElement, wallStreet ? playerStats.money : null, pre4s);
      else if (hudElement) hudElement.innerText = "$0.000 ";
      if (pre4s && allStocks[0].priceHistory.length < minTickHistory) {
        log(ns, `Building a history of stock prices (${allStocks[0].priceHistory.length}/${minTickHistory})...`);
        await ns.sleep(sleepInterval);
        continue;
      }

      // Sell forecasted-to-underperform shares (worse than some expected return threshold)
      let sold = false;
      for (let stk of myStocks) {
        if (stk.absReturn() <= thresholdToSell || stk.bullish() && stk.sharesShort > 0 || stk.bearish() && stk.sharesLong > 0) {
          const crossed = stk.sharesLong > 0 && stk.sharesShort > 0;
          if (!crossed && pre4s && stk.ticksHeld < pre4sMinHoldTime) {
            if (!stk.warnedBadPurchase) log(ns, `WARNING: Thinking of selling ${stk.sym} with ER ${formatBP(stk.absReturn())}, but holding out as it was purchased just ${stk.ticksHeld} ticks ago...`);
            stk.warnedBadPurchase = true; // Hack to ensure we don't spam this warning
          } else {
            if (await doSellAll(ns, stk)) sold = true;
            stk.warnedBadPurchase = false;
          }
        }
      }
      if (sold) continue; // Refresh even if a tiny position returned less than the commission.

      const canTrade = ns.getMoneySources().sinceInstall?.casino >= 10e9;
      // Before a confirmed cycle, allow a limited payback window. Ten ticks alone
      // cannot clear the default ten-tick pre-4S blackout, even after warm-up.
      const horizon = marketCycleDetected ? (inversionAgreementThreshold <= 8 ? 20 :
        inversionAgreementThreshold <= 10 ? 30 : marketCycleLength) : wallStreet ? (pre4s ? 20 : 30) : 10;
      const ticksLeft = wallStreet && !marketCycleDetected ? horizon : Math.min(horizon, marketCycleLength - detectedCycleTick);
      const buyRoom = stk => maxHoldings * (diversification + stk.spread_pct) - stk.positionValue() * (1.01 + stk.spread_pct);

      // With known 4S forecasts, release a weak position only for a better order with
      // room for the proceeds. Require a margin beyond the new spread and both fees.
      if (wallStreet && !pre4s && canTrade && myStocks.length && playerStats.money / corpus <= fracB &&
          playerStats.money >= reserve) {
        const weak = myStocks.reduce((a, b) => a.absReturn() < b.absReturn() ? a : b);
        const release = weak.positionValue() - commission;
        const reinvest = Math.min(release, maxHoldings - holdings + release);
        if (playerStats.money + release > corpus * fracB && reinvest > 0 && allStocks.some(stk =>
          stk !== weak && (!disableShorts || stk.bullish()) && stk.absReturn() > thresholdToBuy &&
          stk.blackoutWindow() < ticksLeft && buyRoom(stk) >= release &&
          (stk.maxShares - stk.ownedShares()) * stk.bid_price >= release &&
          reinvest * (stk.absReturn() * ticksLeft - stk.spread_pct * 2) - release * weak.absReturn() * ticksLeft > 2 * commission)) {
          if (await doSellAll(ns, weak)) continue;
        }
      }

      // If we haven't gone above a certain liquidity threshold, don't attempt to buy more stock
      // Avoids death-by-a-thousand-commissions before we get super-rich, stocks are capped, and this is no longer an issue
      // BUT may mean we miss striking while the iron is hot while waiting to build up more funds.
      if (playerStats.money / corpus > fracB && canTrade) {
        // Compute the cash we have to spend (such that spending it all on stock would bring us down to a liquidity of fracH)
        let cash = Math.min(playerStats.money - reserve, maxHoldings - holdings);
        // A narrow spread can pay back quickly but earn little over the rest of a cycle.
        const upside = stk => stk.absReturn() * ticksLeft - stk.spread_pct;
        // Buy shares with cash remaining in hand if exceeding some buy threshold. Prioritize targets whose expected return will cover the ask/bit spread the soonest
        for (const stk of allStocks.sort(wallStreet && !pre4s ? (a, b) => upside(b) - upside(a) : purchaseOrder)) {
          if (cash <= 0) break; // Break if we are out of money (i.e. from prior purchases)
          // Do not purchase a stock if it is not forecasted to recover from the ask/bid spread before the next market cycle and potential probability inversion
          if (stk.blackoutWindow() >= ticksLeft) continue;
          if (pre4s && Math.max(pre4sMinHoldTime, pre4sMinBlackoutWindow) >= ticksLeft) continue;
          // Skip if we already own all possible shares in this stock, or if the expected return is below our threshold, or if shorts are disabled and stock is bearish
          if (stk.ownedShares() == stk.maxShares || stk.absReturn() <= thresholdToBuy || (disableShorts && stk.bearish())) continue;
          // If pre-4s, do not purchase any stock whose last inversion was too recent, or whose probability is too close to 0.5
          if (pre4s && (stk.lastInversion < minTickHistory || Math.abs(stk.prob - 0.5) < pre4sBuyThresholdProbability)) continue;

          // Enforce diversification: Don't hold more than x% of our portfolio as a single stock (as corpus increases, this naturally stops being a limiter)
          // Inflate our budget / current position value by a factor of stk.spread_pct to avoid repeated micro-buys of a stock due to the buy/ask spread making holdings appear more diversified after purchase
          let budget = Math.min(cash, buyRoom(stk));
          let purchasePrice = stk.bullish() ? stk.ask_price : stk.bid_price; // Depends on whether we will be buying a long or short position
          let affordableShares = Math.floor((budget - commission) / purchasePrice);
          let numShares = Math.min(stk.maxShares - stk.ownedShares(), affordableShares);
          if (numShares <= 0) continue;
          // Don't buy fewer shares than can beat the comission before the next stock market cycle (after covering the spread), lest the position reverse before we break-even.
          let ticksBeforeCycleEnd = ticksLeft - stk.timeToCoverTheSpread();
          if (ticksBeforeCycleEnd < 1) continue; // We're cutting it too close to the market cycle, position might reverse before we break-even on commission
          let estEndOfCycleValue = numShares * purchasePrice * ((stk.absReturn() + 1) ** ticksBeforeCycleEnd - 1); // Expected difference in purchase price and value at next market cycle end
          let owned = stk.ownedShares() > 0;
          if (estEndOfCycleValue <= 2 * commission)
            log(ns, (owned ? '' : `We currently have ${formatNumberShort(stk.ownedShares(), 3, 1)} shares in ${stk.sym} valued at ${formatMoney(stk.positionValue())} ` +
              `(${(100 * stk.positionValue() / maxHoldings).toFixed(1)}% of corpus, capped at ${(diversification * 100).toFixed(1)}% by --diversification).\n`) +
              `Despite attractive ER of ${formatBP(stk.absReturn())}, ${owned ? 'more ' : ''}${stk.sym} was not bought. ` +
              `\nBudget: ${formatMoney(budget)} can only buy ${numShares.toLocaleString('en')} ${owned ? 'more ' : ''}shares @ ${formatMoney(purchasePrice)}. ` +
              `\nGiven an estimated ${ticksLeft} ticks left in market cycle, less ${stk.timeToCoverTheSpread().toFixed(1)} ticks to cover the spread (${(stk.spread_pct * 100).toFixed(2)}%), ` +
              `remaining ${ticksBeforeCycleEnd.toFixed(1)} ticks would only generate ${formatMoney(estEndOfCycleValue)}, which is less than 2x commission (${formatMoney(2 * commission, 3)})`);
          else
            cash -= await doBuy(ns, stk, numShares);
        }
      }
    } catch (error) {
      marketReady = false;
      await pauseForStockMarket(ns, error, marketStatus, hudElement);
      continue;
    }
    await ns.sleep(sleepInterval);
  }
}

/** A failed stock lookup invalidates the whole trading pass; never substitute zero or retry a stale order. */
async function pauseForStockMarket(ns, error, status, hudElement = null) {
  if (!/\bstock\.\w+\b[\s\S]*Invalid stock symbol:/.test(String(error))) throw error;
  status.unavailable = true;
  allStockSymbols = null;
  if (hudElement) hudElement.innerText = 'Unavailable';
  if (Date.now() >= status.nextWarning) {
    status.nextWarning = Date.now() + 60_000;
    log(ns, `WARNING: Stock market data is unavailable; stock actions paused. Retrying in 5 seconds. ` +
      `If this persists, save, fully close and reopen Bitburner. ${String(error)}`, true, 'warning');
  }
  await ns.sleep(5_000);
}

function getTimeInBitnode() { return Date.now() - resetInfo.lastNodeReset; }

/* A sorting function to put stocks in the order we should prioritize investing in them */
let purchaseOrder = (a, b) => (Math.ceil(a.timeToCoverTheSpread()) - Math.ceil(b.timeToCoverTheSpread())) || (b.absReturn() - a.absReturn());

export async function buildLib(ns, items, cmd) {
  if (items.length > 1 && ['getMaxShares', 'getAskPrice', 'getBidPrice', 'getPosition', 'getVolatility', 'getForecast'].includes(cmd)) {
    const values = await stockRun(ns, cmd, ...items);
    if (values && typeof values === 'object' && !Array.isArray(values)) {
      if (!items.every(sym => Object.hasOwn(values, sym))) throw new Error(`Incomplete stock.${cmd} response`);
      return values;
    }
    // During a rolling update a legacy home helper may return only the first symbol.
    if (typeof values === 'number' || Array.isArray(values))
      return {[items[0]]: values, ...await readIndividually(ns, items.slice(1), cmd)};
  }
  return readIndividually(ns, items, cmd);
}

async function readIndividually(ns, items, cmd) {
  let ret = {};
  for (const item of items) {
    const val = await stockRun(ns, cmd, item);
    ret[item] = val;
  }
  return ret;
}

/** @param {NS} ns
 * Generic helper for dodging the hefty RAM requirements of stock functions by spawning a temporary script to collect info for us. */
async function getStockInfoDict(ns, stockFunction) {
  allStockSymbols ??= await stockRun(ns, 'getSymbols');
  if (!Array.isArray(allStockSymbols) || !allStockSymbols.length ||
    !allStockSymbols.every(sym => typeof sym === 'string' && sym.length > 0))
    throw new Error('Invalid stock symbol list');
  return buildLib(ns, allStockSymbols, stockFunction);
};

/** @param {NS} ns **/
async function initAllStocks(ns) {
  let dictMaxShares = await getStockInfoDict(ns, 'getMaxShares'); // Only need to get this once, it never changes
  return allStockSymbols.map(s => ({
    sym: s,
    maxShares: dictMaxShares[s], // Value never changes once retrieved
    expectedReturn: function () { // How much holdings are expected to appreciate (or depreciate) in the future
      // To add conservatism to pre-4s estimates, we reduce the probability by 1 standard deviation without crossing the midpoint
      let normalizedProb = (this.prob - 0.5);
      let conservativeProb = normalizedProb < 0 ? Math.min(0, normalizedProb + this.probStdDev) : Math.max(0, normalizedProb - this.probStdDev);
      return this.vol * conservativeProb;
    },
    absReturn: function () { return Math.abs(this.expectedReturn()); }, // Appropriate to use when can just as well buy a short position as a long position
    bullish: function () { return this.prob > 0.5 },
    bearish: function () { return !this.bullish(); },
    ownedShares: function () { return this.sharesLong + this.sharesShort; },
    owned: function () { return this.ownedShares() > 0; },
    positionValueLong: function () { return this.sharesLong * this.bid_price; },
    positionValueShort: function () { return this.sharesShort * (2 * this.boughtPriceShort - this.ask_price); }, // Shorts work a bit weird
    positionValue: function () { return this.positionValueLong() + this.positionValueShort(); },
    // How many stock market ticks must occur at the current expected return before we regain the value lost by the spread between buy and sell prices.
    // This can be derived by taking the compound interest formula (future = current * (1 + expected_return) ^ n) and solving for n
    timeToCoverTheSpread: function () { return Math.log(this.ask_price / this.bid_price) / Math.log(1 + this.absReturn()); },
    // We should not buy this stock within this many ticks of a Market cycle, or we risk being forced to sell due to a probability inversion, and losing money due to the spread
    blackoutWindow: function () { return Math.ceil(this.timeToCoverTheSpread()); },
    // Pre-4s properties used for forecasting
    priceHistory: [],
    lastInversion: 0,
  }));
}

/** @param {NS} ns **/
async function refresh(ns, has4s, allStocks, myStocks) {
  let holdings = 0;

  // Dodge hefty RAM requirements by spawning a sequence of temporary scripts to collect info for us one function at a time
  const dictAskPrices = await getStockInfoDict(ns, 'getAskPrice');
  const dictBidPrices = await getStockInfoDict(ns, 'getBidPrice');
  const dictVolatilities = !has4s ? null : await getStockInfoDict(ns, 'getVolatility');
  const dictForecasts = !has4s ? null : await getStockInfoDict(ns, 'getForecast');
  const dictPositions = mock ? null : await getStockInfoDict(ns, 'getPosition');
  const ticked = allStocks.some(stk => stk.ask_price != dictAskPrices[stk.sym]); // If any price has changed since our last update, the stock market has "ticked"

  if (ticked) {
    if (Date.now() - lastTick < expectedTickTime - sleepInterval) {
      if (Date.now() - lastTick < catchUpTickTime - sleepInterval) {
        let changedPrices = allStocks.filter(stk => stk.ask_price != dictAskPrices[stk.sym]);
        log(ns, `WARNING: Detected a stock market tick after only ${formatDuration(Date.now() - lastTick)}, but expected ~${formatDuration(expectedTickTime)}. ` +
          (changedPrices.length >= 33 ? '(All stocks updated)' : `The following ${changedPrices.length} stock prices changed: ${changedPrices.map(stk =>
            `${stk.sym} ${formatMoney(stk.ask_price)} -> ${formatMoney(dictAskPrices[stk.sym])}`).join(", ")}`), false, 'warning');
      } else
        log(ns, `INFO: Detected a rapid stock market tick (${formatDuration(Date.now() - lastTick)}), likely to make up for lag / offline time.`)
    }
    lastTick = Date.now()
  }

  myStocks.length = 0;
  for (const stk of allStocks) {
    const sym = stk.sym;
    stk.ask_price = dictAskPrices[sym]; // The amount we would pay if we bought the stock (higher than 'price')
    stk.bid_price = dictBidPrices[sym]; // The amount we would recieve if we sold the stock (lower than 'price')
    stk.spread = stk.ask_price - stk.bid_price;
    stk.spread_pct = stk.spread / stk.ask_price; // The percentage of value we lose just by buying the stock
    stk.price = (stk.ask_price + stk.bid_price) / 2; // = ns.stock.getPrice(sym);
    stk.vol = has4s ? dictVolatilities[sym] : stk.vol;
    stk.prob = has4s ? dictForecasts[sym] : stk.prob;
    stk.probStdDev = has4s ? 0 : stk.probStdDev; // Standard deviation around the est. probability
    // Update our current portfolio of owned stock
    let [priorLong, priorShort] = [stk.sharesLong, stk.sharesShort];
    stk.position = mock ? null : dictPositions[sym];
    stk.sharesLong = mock ? (stk.sharesLong || 0) : stk.position[0];
    stk.boughtPrice = mock ? (stk.boughtPrice || 0) : stk.position[1];
    stk.sharesShort = mock ? (stk.sharesShort || 0) : stk.position[2];
    stk.boughtPriceShort = mock ? (stk.boughtPriceShort || 0) : stk.position[3];
    holdings += stk.positionValue();
    if (stk.owned()) myStocks.push(stk); else stk.ticksHeld = 0;
    if (ticked) // Increment ticksHeld, or reset it if we have no position in this stock or reversed our position last tick.
      stk.ticksHeld = !stk.owned() || (priorLong > 0 && stk.sharesLong == 0) || (priorShort > 0 && stk.sharesShort == 0) ? 0 : 1 + (stk.ticksHeld || 0);
  }
  if (ticked) await updateForecast(ns, allStocks, has4s); // Logic below only required on market tick
  return holdings;
}

// Historical probability can be inferred from the number of times the stock was recently observed increasing over the total number of observations
const forecast = history => history.reduce((ups, price, idx) => idx == 0 ? 0 : (history[idx - 1] > price ? ups + 1 : ups), 0) / (history.length - 1);
// An "inversion" can be detected if two probabilities are far enough apart and are within "tolerance" of p1 being equal to 1-p2
const tol2 = inversionDetectionTolerance / 2;
const detectInversion = (p1, p2) => ((p1 >= 0.5 + tol2) && (p2 <= 0.5 - tol2) && p2 <= (1 - p1) + inversionDetectionTolerance)
        /* Reverse Condition: */ || ((p1 <= 0.5 - tol2) && (p2 >= 0.5 + tol2) && p2 >= (1 - p1) - inversionDetectionTolerance);

/** @param {NS} ns **/
async function updateForecast(ns, allStocks, has4s) {
  const currentHistory = allStocks[0].priceHistory.length;
  const prepSummary = showMarketSummary || mock || (!has4s && (currentHistory < minTickHistory || allStocks.filter(stk => stk.owned()).length == 0)); // Decide whether to display the market summary table.
  const inversionsDetected = []; // Keep track of individual stocks whose probability has inverted (45% chance of happening each "cycle")
  detectedCycleTick = (detectedCycleTick + 1) % marketCycleLength; // Keep track of stock market cycle (which occurs every 75 ticks)
  for (const stk of allStocks) {
    stk.priceHistory.unshift(stk.price);
    if (stk.priceHistory.length > maxTickHistory) // Limit the rolling window size
      stk.priceHistory.splice(maxTickHistory, 1);
    // Volatility is easy - the largest observed % movement in a single tick
    if (!has4s) stk.vol = stk.priceHistory.reduce((max, price, idx) => Math.max(max, idx == 0 ? 0 : Math.abs(stk.priceHistory[idx - 1] - price) / price), 0);
    // We want stocks that have the best expected return, averaged over a long window for greater precision, but the game will occasionally invert probabilities
    // (45% chance every 75 updates), so we also compute a near-term forecast window to allow for early-detection of inversions so we can ditch our position.
    stk.nearTermForecast = forecast(stk.priceHistory.slice(0, nearTermForecastWindowLength));
    let preNearTermWindowProb = forecast(stk.priceHistory.slice(nearTermForecastWindowLength, nearTermForecastWindowLength + marketCycleLength)); // Used to detect the probability before the potential inversion event.
    // Detect whether it appears as though the probability of this stock has recently undergone an inversion (i.e. prob => 1 - prob)
    stk.possibleInversionDetected = has4s ? detectInversion(stk.prob, stk.lastTickProbability || stk.prob) : detectInversion(preNearTermWindowProb, stk.nearTermForecast);
    stk.lastTickProbability = stk.prob;
    if (stk.possibleInversionDetected) inversionsDetected.push(stk);
  }
  // Detect whether our auto-detected "stock market cycle" timing should be adjusted based on the number of potential inversions observed
  let summary = "";
  if (inversionsDetected.length > 0) {
    summary += `${inversionsDetected.length} Stocks appear to be reversing their outlook: ${inversionsDetected.map(s => s.sym).join(', ')} (threshold: ${inversionAgreementThreshold})\n`;
    if (inversionsDetected.length >= inversionAgreementThreshold && (has4s || currentHistory >= minTickHistory)) { // We believe we have detected the stock market cycle!
      const newPredictedCycleTick = has4s ? 0 : nearTermForecastWindowLength; // By the time we've detected it, we're this many ticks past the cycle start
      if (detectedCycleTick != newPredictedCycleTick)
        log(ns, `Threshold for changing predicted market cycle met (${inversionsDetected.length} >= ${inversionAgreementThreshold}). ` +
          `Changing current market tick from ${detectedCycleTick} to ${newPredictedCycleTick}.`);
      marketCycleDetected = true;
      detectedCycleTick = newPredictedCycleTick;
      // Don't adjust this in the future unless we see another day with as much or even more agreement (capped at 14, it seems sometimes our cycles get out of sync with
      // actual cycles and we need to reset our clock even after previously determining the cycle with great certainty.)
      inversionAgreementThreshold = Math.max(14, inversionsDetected.length);
    }
  }
  // Act on any inversions (if trusted), compute the probability, and prepare the stock summary
  for (const stk of allStocks) {
    // Don't "trust" (act on) a detected inversion unless it's near the time when we're capable of detecting market cycle start. Avoids most false-positives.
    if (stk.possibleInversionDetected && (has4s && detectedCycleTick == 0 ||
      (!has4s && (detectedCycleTick >= nearTermForecastWindowLength / 2) && (detectedCycleTick <= nearTermForecastWindowLength + inversionLagTolerance))))
      stk.lastInversion = detectedCycleTick; // If we "trust" a probability inversion has occurred, probability will be calculated based on only history since the last inversion.
    else
      stk.lastInversion++;
    // Only take the stock history since after the last inversion to compute the probability of the stock.
    const probWindowLength = Math.min(longTermForecastWindowLength, stk.lastInversion);
    stk.longTermForecast = forecast(stk.priceHistory.slice(0, probWindowLength));
    if (!has4s) {
      stk.prob = stk.longTermForecast;
      stk.probStdDev = Math.sqrt((stk.prob * (1 - stk.prob)) / probWindowLength);
    }
    const signalStrength = 1 + (stk.bullish() ? (stk.nearTermForecast > stk.prob ? 1 : 0) + (stk.prob > 0.8 ? 1 : 0) : (stk.nearTermForecast < stk.prob ? 1 : 0) + (stk.prob < 0.2 ? 1 : 0));
    if (prepSummary) { // Example: AERO  ++   Prob: 54% (t51: 54%, t10: 67%) tLast⇄:190 Vol:0.640% ER: 2.778BP Spread:1.784% ttProfit: 65 Pos: 14.7M long  (held 189 ticks)
      stk.debugLog = `${stk.sym.padEnd(5, ' ')} ${(stk.bullish() ? '+' : '-').repeat(signalStrength).padEnd(3)} ` +
        `Prob:${(stk.prob * 100).toFixed(0).padStart(3)}% (t${probWindowLength.toFixed(0).padStart(2)}:${(stk.longTermForecast * 100).toFixed(0).padStart(3)}%, ` +
        `t${Math.min(stk.priceHistory.length, nearTermForecastWindowLength).toFixed(0).padStart(2)}:${(stk.nearTermForecast * 100).toFixed(0).padStart(3)}%) ` +
        `tLast⇄:${(stk.lastInversion + 1).toFixed(0).padStart(3)} Vol:${(stk.vol * 100).toFixed(2)}% ER:${formatBP(stk.expectedReturn()).padStart(8)} ` +
        `Spread:${(stk.spread_pct * 100).toFixed(2)}% ttProfit:${stk.blackoutWindow().toFixed(0).padStart(3)}`;
      if (stk.owned()) stk.debugLog += ` Pos: ${formatNumberShort(stk.ownedShares(), 3, 1)} (${stk.ownedShares() == stk.maxShares ? 'max' :
        ((100 * stk.ownedShares() / stk.maxShares).toFixed(0).padStart(2) + '%')}) ${stk.sharesLong > 0 ? 'long ' : 'short'} (held ${stk.ticksHeld} ticks)`;
      if (stk.possibleInversionDetected) stk.debugLog += ' ⇄⇄⇄';
    }
  }
  // Print a summary of stocks as of this most recent tick (if enabled)
  if (prepSummary) {
    summary += `Market day ${detectedCycleTick + 1}${marketCycleDetected ? '' : '?'} of ${marketCycleLength} (${marketCycleDetected ? (100 * inversionAgreementThreshold / 19).toPrecision(2) : '0'}% certain) ` +
      `Current Stock Summary and Pre-4S Forecasts (by best payoff-time):\n` + allStocks.sort(purchaseOrder).map(s => s.debugLog).join("\n")
    if (showMarketSummary) await updateForecastFile(ns, summary); else log(ns, summary);
  }
  // Write out a file of stock probabilities so that other scripts can make use of this (e.g. hack orchestrator can manipulate the stock market)
  await ns.write('/Temp/stock-probabilities.txt', JSON.stringify(Object.fromEntries(
    allStocks.map(stk => [stk.sym, { prob: stk.prob, sharesLong: stk.sharesLong, sharesShort: stk.sharesShort }]))), "w");
}

// Helpers to display the stock market summary in a separate window.
let summaryFile = '/Temp/stockmarket-summary.txt';
let updateForecastFile = async (ns, summary) => await ns.write(summaryFile, summary, 'w');
let launchSummaryTail = async ns => {
  let summaryTailScript = summaryFile.replace('.txt', '-tail.js');
  if (ns.scriptRunning(summaryTailScript, ns.getHostname()))
    return;
  //await getNsDataThroughFile(ns, `ns.scriptKill('${summaryTailScript}', ns.getHostname())`, summaryTailScript.replace('.js', '-kill.js')); // Only needed if we're changing the script below
  ns.disableLog('sleep');
  tail(ns);
  let lastRead = '';
  while (true) {
    let read = ns.read('${summaryFile}');
    if (lastRead != read) ns.print(lastRead = read);
    await ns.sleep(1000);
  }
}

// Ram-dodging helpers that spawn temporary scripts to buy/sell rather than pay 2.5GB ram per variant
let buyStockWrapper = async (ns, sym, numShares) => (await purchase(ns, 'stock', 'buyStock', [sym, numShares], options.reserve == null ? {} : {reserve: options.reserve})).result;
let buyShortWrapper = async (ns, sym, numShares) => (await purchase(ns, 'stock', 'buyShort', [sym, numShares], options.reserve == null ? {} : {reserve: options.reserve})).result;
let sellStockWrapper = async (ns, sym, numShares) => await stockRun(ns, 'sellStock', sym, numShares);
let sellShortWrapper = async (ns, sym, numShares) => await stockRun(ns, 'sellShort', sym, numShares);

/** @param {NS} ns
 * Automatically buys either a short or long position depending on the outlook of the stock. */
async function doBuy(ns, stk, sharesToBuy) {
  // We include -2*commission in the "holdings value" of our stock, but if we make repeated purchases of the same stock, we have to track
  // the additional commission somewhere. So only subtract it from our running profit if this isn't our first purchase of this symbol
  const alreadyOwned = stk.owned();
  let long = stk.bullish();
  // A reversal can arrive during the minimum hold period, or the sale may have failed.
  if (long ? stk.sharesShort > 0 : stk.sharesLong > 0) return 0;
  let expectedPrice = long ? stk.ask_price : stk.bid_price; // Depends on whether we will be buying a long or short position
  log(ns, `INFO: ${long ? 'Buying  ' : 'Shorting'} ${formatNumberShort(sharesToBuy, 3, 3).padStart(5)} (` +
    `${stk.maxShares == sharesToBuy + stk.ownedShares() ? '@max shares' : `${formatNumberShort(sharesToBuy + stk.ownedShares(), 3, 3).padStart(5)}/${formatNumberShort(stk.maxShares, 3, 3).padStart(5)}`}) ` +
    `${stk.sym.padEnd(5)} @ ${formatMoney(expectedPrice).padStart(9)} for ${formatMoney(sharesToBuy * expectedPrice).padStart(9)} (Spread:${(stk.spread_pct * 100).toFixed(2)}% ` +
    `ER:${formatBP(stk.expectedReturn()).padStart(8)}) Ticks to Profit: ${stk.timeToCoverTheSpread().toFixed(2)}`, noisy, 'info');
  let price = mock ? expectedPrice : long ? await buyStockWrapper(ns, stk.sym, sharesToBuy) : await buyShortWrapper(ns, stk.sym, sharesToBuy);
  // The rest of this work is for troubleshooting / mock-mode purposes
  if (price == 0) {
    const playerMoney = (await getPlayerInfo(ns)).money;
    if (playerMoney < sharesToBuy * expectedPrice)
      log(ns, `WARN: Failed to ${long ? 'buy' : 'short'} ${stk.sym} because money just recently dropped to ${formatMoney(playerMoney)} and we can no longer afford it.`, noisy);
    else
      log(ns, `ERROR: Failed to ${long ? 'buy' : 'short'} ${stk.sym} @ ${formatMoney(expectedPrice)} (0 was returned) despite having ${formatMoney(playerMoney)}.`, true, 'error');
    return 0;
  } else if (price != expectedPrice) {
    log(ns, `WARNING: ${long ? 'Bought' : 'Shorted'} ${stk.sym} @ ${formatMoney(price)} but expected ${formatMoney(expectedPrice)} (spread: ${formatMoney(stk.spread)})`, false, 'warning');
    price = expectedPrice; // Known Bitburner bug for now, short returns "price" instead of "bid_price". Correct this so running profit calcs are correct.
  }
  if (alreadyOwned) totalProfit -= commission; // Book the extra commission only after a successful buy.
  if (mock && long) stk.boughtPrice = (stk.boughtPrice * stk.sharesLong + price * sharesToBuy) / (stk.sharesLong + sharesToBuy);
  if (mock && !long) stk.boughtPriceShort = (stk.boughtPriceShort * stk.sharesShort + price * sharesToBuy) / (stk.sharesShort + sharesToBuy);
  if (long) stk.sharesLong += sharesToBuy; else stk.sharesShort += sharesToBuy; // Maintained for mock mode, otherwise, redundant (overwritten at next refresh)
  return sharesToBuy * price + commission; // Return the amount spent on the transaction so it can be subtracted from our cash on hand
}

/** @param {NS} ns
 * Close one side, unwinding the side against the forecast first on an existing mixed position. */
async function doSellAll(ns, stk) {
  const long = stk.sharesLong > 0 && (stk.sharesShort === 0 || stk.bearish());
  let expectedPrice = long ? stk.bid_price : stk.ask_price; // Depends on whether we will be selling a long or short position
  let sharesSold = long ? stk.sharesLong : stk.sharesShort;
  let price = mock ? expectedPrice : long ? await sellStockWrapper(ns, stk.sym, sharesSold) : await sellShortWrapper(ns, stk.sym, sharesSold);
  if (!(price > 0)) {
    log(ns, `ERROR: Failed to sell ${sharesSold} ${stk.sym} ${long ? 'shares' : 'shorts'} @ ${formatMoney(expectedPrice)}.`, true, 'error');
    return false;
  }
  const profit = (long ? stk.sharesLong * (price - stk.boughtPrice) : stk.sharesShort * (stk.boughtPriceShort - price)) - 2 * commission;
  log(ns, `${profit > 0 ? 'SUCCESS' : 'WARNING'}: Sold all ${formatNumberShort(sharesSold, 3, 3).padStart(5)} ${stk.sym.padEnd(5)} ${long ? ' long' : 'short'} positions ` +
    `@ ${formatMoney(price).padStart(9)} for a ` + (profit > 0 ? `PROFIT of ${formatMoney(profit).padStart(9)}` : ` LOSS  of ${formatMoney(-profit).padStart(9)}`) + ` after ${stk.ticksHeld} ticks`,
    noisy, noisy ? (profit > 0 ? 'success' : 'error') : undefined);
  if (price != expectedPrice) {
    log(ns, `WARNING: Sold ${stk.sym} ${long ? 'shares' : 'shorts'} @ ${formatMoney(price)} but expected ${formatMoney(expectedPrice)} (spread: ${formatMoney(stk.spread)})`, false, 'warning');
  }
  if (long) stk.sharesLong -= sharesSold; else stk.sharesShort -= sharesSold; // Maintained for mock mode, otherwise, redundant (overwritten at next refresh)
  totalProfit += profit;
  return true;
}

let formatBP = fraction => formatNumberShort(fraction * 100 * 100, 3, 2) + " BP";

/** Log / tprint / toast helper.
 * @param {NS} ns */
let log = (ns, message, tprint = false, toastStyle = "") => {
  if (message == lastLog) return;
  ns.print(message);
  if (tprint) ns.tprint(message);
  if (toastStyle) ns.toast(message, toastStyle);
  return lastLog = message;
}

function doStatusUpdate(ns, stocks, myStocks, hudElement = null, cash = null, pre4s = false) {
  let maxReturnBP = 10000 * Math.max(...myStocks.map(s => s.absReturn())); // The largest return (in basis points) in our portfolio
  let minReturnBP = 10000 * Math.min(...myStocks.map(s => s.absReturn())); // The smallest return (in basis points) in our portfolio
  let est_holdings_cost = myStocks.reduce((sum, stk) => sum + (stk.owned() ? commission : 0) +
    stk.sharesLong * stk.boughtPrice + stk.sharesShort * stk.boughtPriceShort, 0);
  let liquidation_value = myStocks.reduce((sum, stk) => sum - (stk.owned() ? commission : 0) + stk.positionValue(), 0);
  let status = `Long ${myStocks.filter(s => s.sharesLong > 0).length}, Short ${myStocks.filter(s => s.sharesShort > 0).length} of ${stocks.length} stocks ` +
    (myStocks.length == 0 ? '' : `(ER ${minReturnBP.toFixed(1)}-${maxReturnBP.toFixed(1)} BP) `) +
    `Profit: ${formatMoney(totalProfit, 3)} Holdings: ${formatMoney(liquidation_value, 3)} (Cost: ${formatMoney(est_holdings_cost, 3)}) ` +
    `Net: ${formatMoney(totalProfit + liquidation_value - est_holdings_cost, 3)}`
  if (cash !== null) status += ` | ${pre4s ? 'Pre-4S' : '4S'} cash + sale: ${formatMoney(cash + liquidation_value, 3)}`;
  log(ns, status);
  if (hudElement) hudElement.innerText = formatMoney(liquidation_value, 6, 3);
}

/** @param {NS} ns **/
async function liquidate(ns) {
  allStockSymbols = await stockRun(ns, 'getSymbols');
  let totalStocks = 0, totalSharesLong = 0, totalSharesShort = 0, totalRevenue = 0;
  const dictPositions = mock ? null : await getStockInfoDict(ns, 'getPosition');
  for (const sym of allStockSymbols) {
    var [sharesLong, , sharesShort, avgShortCost] = dictPositions[sym];
    if (sharesLong + sharesShort == 0) continue;
    totalStocks++, totalSharesLong += sharesLong, totalSharesShort += sharesShort;
    if (sharesLong > 0) totalRevenue += (await sellStockWrapper(ns, sym, sharesLong)) * sharesLong - commission;
    if (sharesShort > 0) totalRevenue += (2 * avgShortCost - (await sellShortWrapper(ns, sym, sharesShort))) * sharesShort - commission;
  }
  log(ns, `Sold ${totalSharesLong.toLocaleString('en')} long shares and ${totalSharesShort.toLocaleString('en')} short shares ` +
    `in ${totalStocks} stocks for ${formatMoney(totalRevenue, 3)}`, true, 'success');
}

/** @param {NS} ns **/
/** @param {Player} playerStats **/
async function tryGet4SApi(ns, playerStats, budget) {
  if (ns.stock.has4SDataTixApi()) return false; // Only return true if we just bought it
  const cost4sData = 1E9 * bitNodeMults.FourSigmaMarketDataCost;
  const cost4sApi = 25E9 * bitNodeMults.FourSigmaMarketDataApiCost;
  const has4S = ns.stock.has4SData();
  const totalCost = (has4S ? 0 : cost4sData) + cost4sApi;
  // Liquidate shares if it would allow us to afford 4S API data
  if (totalCost > budget) /* Need to reserve some money to invest */
    return false;
  if (playerStats.money < totalCost)
    await liquidate(ns);
  if (has4S || (await purchase(ns, 'stock', 'purchase4SMarketData', [], {quotedCost: cost4sData, ...(options.reserve == null ? {} : {reserve: options.reserve})})).result === true)
    log(ns, `SUCCESS: Purchased 4SMarketData for ${formatMoney(cost4sData)} ` +
      `(At ${formatDuration(getTimeInBitnode())} into BitNode)`, true, 'success');
  else
    log(ns, 'ERROR attempting to purchase 4SMarketData!', false, 'error');

  if ((await purchase(ns, 'stock', 'purchase4SMarketDataTixApi', [], {quotedCost: cost4sApi, ...(options.reserve == null ? {} : {reserve: options.reserve})})).result === true) {
    log(ns, `SUCCESS: Purchased 4SMarketDataTixApi for ${formatMoney(cost4sApi)} ` +
      `(At ${formatDuration(getTimeInBitnode())} into BitNode)`, true, 'success');
    return true;
  } else {
    log(ns, 'ERROR attempting to purchase 4SMarketDataTixApi!', false, 'error');
  }
  return false;
}


/** @param {NS} ns
 * @param {number} budget - The amount we are willing to spend on WSE and API access
 * Tries to purchase access to the stock market **/
async function tryGetStockMarketAccess(ns, budget) {
  if (await hasTixApi(ns)) return true; // Already have access
  const costWseAccount = 200E6;
  const costTixApi = 5E9;
  const hasWSE = ns.stock.hasWseAccount();
  const totalCost = (hasWSE ? 0 : costWseAccount) + costTixApi;
  if (totalCost > budget) return false;
  if (!hasWSE) {
    if ((await purchase(ns, 'stock', 'purchaseWseAccount', [], {quotedCost: costWseAccount, ...(options.reserve == null ? {} : {reserve: options.reserve})})).result === true)
      log(ns, `SUCCESS: Purchased a WSE (stockmarket) account for ${formatMoney(costWseAccount)} ` +
        `(At ${formatDuration(getTimeInBitnode())} into BitNode)`, true, 'success');
    else
      log(ns, 'ERROR attempting to purchase WSE account!', false, 'error');
  }
  if ((await purchase(ns, 'stock', 'purchaseTixApi', [], {quotedCost: costTixApi, ...(options.reserve == null ? {} : {reserve: options.reserve})})).result === true) {
    log(ns, `SUCCESS: Purchased Tix (stockmarket) Api access for ${formatMoney(costTixApi)} ` +
      `(At ${formatDuration(getTimeInBitnode())} into BitNode)`, true, 'success');
    return true;
  } else
    log(ns, 'ERROR attempting to purchase Tix Api!', false, 'error');
  return false;
}

function initializeHud() {
  const d = eval("document");
  let htmlDisplay = d.getElementById("stock-display-1");
  if (htmlDisplay !== null) return htmlDisplay;
  // Find stable hook IDs instead of depending on paragraph/div tags or nested stats rows.
  const customElements = d.getElementById("overview-extra-hook-0")?.closest('tr');
  if (!customElements) return null; // A hidden/unmounted overview must not stop trading.
  const stockValueTracker = customElements.cloneNode(true);
  const label = stockValueTracker.querySelector('[id="overview-extra-hook-0"]');
  htmlDisplay = stockValueTracker.querySelector('[id="overview-extra-hook-1"]');
  if (!label || !htmlDisplay) return null;
  for (const hook of stockValueTracker.querySelectorAll('[id^="overview-extra-hook-"]')) hook.replaceChildren();
  for (const element of stockValueTracker.querySelectorAll('[id]')) element.removeAttribute('id');
  label.id = 'stock-display-0';
  htmlDisplay.id = 'stock-display-1';
  label.textContent = 'Stock';
  htmlDisplay.textContent = '$0.000 ';
  const moneyRow = d.getElementById('overview-money-hook')?.closest('tr');
  if (moneyRow) moneyRow.after(stockValueTracker);
  else customElements.before(stockValueTracker);
  return htmlDisplay;
}
