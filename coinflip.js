import { getPlayerInfo, log, formatMoney } from './utils.js'

/** @param {NS} ns */
export async function main(ns, readPlayer = getPlayerInfo) {
  async function unfocus(ns) {
    const btnUnfocus = find(doc, "//button[text()='Do something else simultaneously']");
    if (btnUnfocus) await click(btnUnfocus);
  }
  let doc;
  async function main_loop(ns) {
    ns.disableLog('ALL');
    await ns.sleep(100);
    ns.atExit(() => { (ns.port?.clear ?? ns.clearPort)(10), (ns.port?.write ?? ns.writePort)(1, 1), (ns.port?.write ?? ns.writePort)(40, 1) });

    doc = eval("document");
    if (ns.getMoneySources().sinceInstall?.casino >= 10e9) {
      return;
    }
    let player = await readPlayer(ns);
    while (player.city != "Aevum") {
      while (player.money <= 200000) { //wait till we have enough money.
        await ns.sleep(1000);
        player = await readPlayer(ns);
      }
      await unfocus(ns);
      // If automatic travel failed or couldn't be attempted, try clicking our way there!
      await click(await findRequiredElement("//div[@role='button' and ./div/p/text()='Travel']"));
      await click(await findRequiredElement("//span[contains(@class,'travel') and ./text()='A']"));
      player = await readPlayer(ns);
      // If this didn't put us in Aevum, there's likely a travel confirmation dialog we need to click through
      if (player.city !== "Aevum")
        await click(await findRequiredElement("//button[p/text()='Travel']"));
      player = await readPlayer(ns);
    }
    await ns.sleep(10);
    doc = eval("document");
    try { // Try to do this without SF4, because it's faster and doesn't require a temp script to be cleaned up below
      // Click our way to the city casino
      await unfocus(ns);
      await click(await findRequiredElement("//div[(@role = 'button') and (contains(., 'City'))]", 15,
        `Couldn't find the "🏙 City" menu button. Is your \"World\" nav menu collapsed?`));
      await click(await findRequiredElement("//span[@aria-label = 'Iker Molina Casino'] | //button[normalize-space(.) = 'Iker Molina Casino']"));
    } catch (err) { // Try to use SF4 as a fallback (if available) - it's more reliable.
      return await main_loop(ns);
    }
    // Step 2 Try to start the coin flip game 

    await unfocus(ns);
    const coinflip = find(doc, "//button[contains(text(), 'coin flip')]");
    if (!coinflip) {
      return await main_loop(ns);
    }

    //We have officially started!  
    (ns.port?.write ?? ns.writePort)(10, ns.pid);
    (ns.port?.write ?? ns.writePort)(1, 1);
    ns.ui.openTail()
    ns.printf("Recording the coin sequence. Keep the casino page open until sampling finishes.")
    await click(coinflip);// Step 3 Find the buttons  
    const tails = find(doc, "//button[contains(text(), 'Tail!')]");
    const heads = find(doc, "//button[contains(text(), 'Head!')]");
    const input = find(doc, "//input[@type='number']");
    if (!input) {
      return await main_loop(ns);
    }

    const logs = [];
    input.value = 0;
    if (ns.ui.getGameInfo()?.versionNumber >= 44) {
      const event1 = { target: { value: 0 } }
      reactHandler(input, 'onChange')(event1)
    }

    // Step 4: Click one of the buttons  
    for (let i = 0; i < 1024; i++) {
      //if (i % 100 == 0)
      //await unfocus(ns);
      await click(tails);
      let isTails
      let isHeads
      if (ns.ui.getGameInfo()?.versionNumber >= 44) {
        isTails = find(doc, "//span[text() = 'Tail']");
        isHeads = find(doc, "//span[text() = 'Head']");
      } else {
        isTails = find(doc, "//p[text() = 'T']");
        isHeads = find(doc, "//p[text() = 'H']");
      }
      if (isTails) logs.push('T');
      else if (isHeads) logs.push('H');
      else {
        return await main_loop(ns);
      }
      await ns.sleep(0)
    }

    let loops = 0;
    // The original loop captured the starting cash as its permanent wager. A $1k
    // start then needed ten times as many flips, even after earning enough for $10k.
    player = await readPlayer(ns);
    while (player.money < 10000) {
      if (ns.getMoneySources().sinceInstall.casino >= 10e9) return;
      const wager = Math.max(0, Math.floor(player.money));
      if (wager > 0) {
        input.value = wager;
        if (ns.ui.getGameInfo()?.versionNumber >= 44)
          reactHandler(input, 'onChange')({target: {value: wager}});
        await ns.sleep(4);
        await click(logs[loops++ % 1024] === 'T' ? tails : heads);
      }
      await ns.sleep(wager > 0 ? 4 : 1000);
      player = await readPlayer(ns);
    }
    input.value = 10000;
    if (ns.ui.getGameInfo()?.versionNumber >= 44) {
      const event2 = { target: { value: 10000 } }
      reactHandler(input, 'onChange')(event2)
    }
    // Capture the committed wager's handlers before leaving the page. Detached DOM nodes
    // are not a reliable place to look up React props, and visible flips rerender the casino.
    await ns.sleep(4);
    const play = {T: reactHandler(tails, 'onClick'), H: reactHandler(heads, 'onClick')};
    const terminalPath = "//*[@role='button' and normalize-space(.)='Terminal'] | //button[normalize-space(.)='Terminal']";
    if (!find(doc, terminalPath)) {
      const hacking = find(doc, "//*[@role='button' and normalize-space(.)='Hacking'] | //button[normalize-space(.)='Hacking']");
      if (hacking) await click(hacking);
    }
    const terminal = await findRequiredElement(terminalPath);
    if (!terminal) throw new Error('Open the Hacking sidebar section so Terminal is available, then restart coinflip.js.');
    await click(terminal);
    for (let tries = 0; tails.isConnected || heads.isConnected; tries++) {
      if (tries >= 100) throw new Error('Casino page did not close; restart coinflip.js from Terminal.');
      await ns.sleep(25);
    }
    ns.printf("Sequence captured. Collecting casino winnings in the background.");
    (ns.port?.write ?? ns.writePort)(40, 1);
    ns.ui.closeTail();
    // Step 5: Execute sequence  
    while (true) {

      try {
        if (logs[loops % 1024] == 'T') {
          await play.T({isTrusted: true});
        } else if (logs[loops % 1024] == 'H') {
          await play.H({isTrusted: true});
        }
        if (loops % 2000 == 0) {
          await ns.sleep(4)
        }
        loops++;
        if (ns.getMoneySources().sinceInstall.casino >= 10_000_000_000) {
          log(ns, `Casino has been cheated out of ${formatMoney(10_000_000_000)}!`, true, 'info');
          return;
        }
      } catch (e) {
        ns.tprint('FAIL: ' + e);
        return;
      }
    }

  }



  // Some DOM helpers (partial credit to @ShamesBond)
  function reactHandler(element, name) {
    const key = Object.keys(element ?? {}).find(key => key.startsWith('__reactProps$'));
    const handler = element?.[key]?.[name];
    if (typeof handler !== 'function') throw new Error(`Casino UI control is missing its ${name} handler.`);
    return handler;
  }

  async function click(button) {
    if (button === null || button === undefined)
      return null;
    // Sleep before clicking, if so configured
    //await ns.sleep(5);
    // Find the onclick method on the button
    const fnOnClick = reactHandler(button, 'onClick');
    // Click the button. The "secret" to this working is just to pass any object containing isTrusted:true
    await fnOnClick({ isTrusted: true });
    // Sleep after clicking, if so configured
    //await ns.sleep(5);
  }

  async function findRequiredElement(xpath, retries = 15, customErrorMessage = null) {
    return await internalfindWithRetry(xpath, false, retries, customErrorMessage);
  }

  /** Try to find an element, with retries.
  * This is tricky - in some cases we are just checking if the element exists, but expect that it might not
  * (expectFailure = true) - in this case we want some retries in case we were just too fast to detect the element
  * but we don't want to retry too much. We also don't want to be too noisy if we fail to find the element.
  * In other cases, we always expect to find the element we're looking for, and if we don't it's an error.
  * @param {NS} ns
  * @param {string} xpath The xpath 1.0 expression to use to find the element.
  * @param {boolean} expectFailure Changes the behaviour when an item cannot be found.
  *                                If false, failing to find the element is treated as an error.
  *                                If true, we simply return null indicating that no such element was found.
  * @param {null|number} maxRetries (default null) The number of times to retry.
  * @param {string?} customErrorMessage (optional) A custom error message to replace the default on failure. */
  async function internalfindWithRetry(xpath, expectFailure, maxRetries, customErrorMessage = null) {
    try {
      // NOTE: We cannot actually log the xpath we're searching for because depending on the xpath, it might match our log!
      // So here's a trick to convert the characters into "look-alikes"

      // If enabled give the game some time to render an item before we try to find it on screen

      await ns.sleep(5);
      let attempts = 0, retryDelayMs = 1; // starting retry delay (ms), will be increased with each attempt
      while (attempts++ <= maxRetries) {
        // Sleep between attempts
        if (attempts > 1) {
          await ns.sleep(retryDelayMs);
          retryDelayMs *= 2; // back-off rate (increases next sleep time before retrying)
          retryDelayMs = Math.min(retryDelayMs, 200); // Cap the retry rate at 200 ms (game tick rate)
        }
        const findAttempt = internalFind(xpath);
        if (findAttempt !== null)
          return findAttempt;
      }
    } catch (e) {
      if (!expectFailure) throw e;
    }
    return null;
  }

  /* Used to search for an element in the document. This can fail if the dom isn't fully re-rendered yet. */
  function internalFind(xpath) { return doc.evaluate(xpath, doc, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null).singleNodeValue; }


  function find(doc, xpath) {
    return doc.evaluate(xpath, doc, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null).singleNodeValue;
  }
  await main_loop(ns);
}
