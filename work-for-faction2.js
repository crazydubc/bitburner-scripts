import {
  findPids, getActiveSourceFiles, getReset, gangRun, singRun, singReadMany, log, getBNMults, getPlayerInfo,
  getOwnedAugs, getErrorInfo, bbRun, addRepToFavor, favorToRep, formatDuration, getServ, corpRun, runScriptLocal
} from './utils.js';
import { hasBladeburnerAccess, getIntelFarmReadiness, intelFarmState } from './progression.js';
import { recordRunEvents } from './logger.js';
import {
  DEFAULT_PRIORITY_AUGS, DEFAULT_DESIRED_AUGS, getDefaultDesiredStats, buildDesiredAugSet,
  buildAugUtilityMap, getUsefulAugsForFaction, planBestFactionRepRoute,
  rankFactionInviteRoutes, selectBestExclusiveFactionGroup, chooseBestRoute, canJoinFactionPassively
} from './faction-route-planner.js';

const LOOP_SLEEP = 30000;
const REPLAN_INTERVAL = 60 * 1000;
const RATE_CACHE_TIME = 15 * 60 * 1000;
const PROGRESS_CHECK_INTERVAL = 5 * 1000;
const INFILTRATION_POLL_INTERVAL = 5 * 1000;
const INVITE_REPLAN_INTERVAL = 15 * 1000;
const GANG_KARMA_REQUIREMENT = -54_000;
const COMPANY_FACTION_REP = 400_000;

/** Wake for the next actual deadline; screen requests should not wait for the full planning interval. */
export function factionWorkerDelay(now, nextPlan, nextProgressCheck, activePlan, infiltrationEnabled) {
  const repPlan = activePlan && ['faction-rep', 'donation-unlock'].includes(activePlan.kind);
  return Math.max(50, Math.min(LOOP_SLEEP, nextPlan - now,
    repPlan ? nextProgressCheck - now : Infinity,
    infiltrationEnabled ? INFILTRATION_POLL_INTERVAL : Infinity));
}

const FACTIONS = [
  "Illuminati", "Daedalus", "The Covenant", "ECorp", "MegaCorp", "Bachman & Associates", "Blade Industries", "NWO",
  "Clarke Incorporated", "OmniTek Incorporated", "Four Sigma", "KuaiGong International", "Fulcrum Secret Technologies",
  "BitRunners", "The Black Hand", "NiteSec", "Aevum", "Chongqing", "Ishima", "New Tokyo", "Sector-12", "Volhaven",
  "Speakers for the Dead", "The Dark Army", "The Syndicate", "Silhouette", "Tetrads", "Slum Snakes", "Netburners",
  "Tian Di Hui", "CyberSec"
];
const PREFERRED_EARLY_FACTIONS = [
  "Netburners", "Tian Di Hui", "Aevum", "CyberSec", "NiteSec", "Tetrads", "Bachman & Associates", "BitRunners",
  "Fulcrum Secret Technologies", "ECorp", "The Black Hand", "The Dark Army", "Clarke Incorporated",
  "OmniTek Incorporated", "NWO", "Chongqing"
];
const COMPANY_FACTIONS = [
  "Bachman & Associates", "ECorp", "Clarke Incorporated", "OmniTek Incorporated", "NWO", "Blade Industries",
  "MegaCorp", "KuaiGong International", "Fulcrum Secret Technologies", "Four Sigma"
];
const ROUTE_ORDER = [...new Set([...PREFERRED_EARLY_FACTIONS, ...COMPANY_FACTIONS, ...FACTIONS])];
const COMPANY_NAME_BY_FACTION = { "Fulcrum Secret Technologies": "Fulcrum Technologies" };
const COMPANY_SERVER_BY_FACTION = {
  "Bachman & Associates": "b-and-a", ECorp: "ecorp", "Clarke Incorporated": "clarkinc",
  "OmniTek Incorporated": "omnitek", NWO: "nwo", "Blade Industries": "blade", MegaCorp: "megacorp",
  "KuaiGong International": "kuai-gong", "Fulcrum Secret Technologies": "fulcrumtech", "Four Sigma": "4sigma"
};
const REQUIRED_MONEY = {
  "Tian Di Hui": 1e6, "Sector-12": 15e6, "Chongqing": 20e6, "New Tokyo": 20e6, "Ishima": 30e6,
  "Aevum": 40e6, "Volhaven": 50e6, "Slum Snakes": 1e6, "Silhouette": 15e6, "The Syndicate": 10e6,
  "The Covenant": 75e9, "Daedalus": 100e9, "Illuminati": 150e9
};
const REQUIRED_HACK = {
  "Tian Di Hui": 50, "Netburners": 80, "Speakers for the Dead": 100, "The Syndicate": 200,
  "The Dark Army": 300, "The Covenant": 850, "Daedalus": 2500, "Illuminati": 1500
};
const REQUIRED_COMBAT = {
  "Slum Snakes": 30, "Tetrads": 75, "Speakers for the Dead": 300, "The Syndicate": 200,
  "The Dark Army": 300, "The Covenant": 850, "Daedalus": 1500, "Illuminati": 1200
};
const REQUIRED_KARMA = {
  "Slum Snakes": 9, "Tetrads": 18, "Silhouette": 22, "Speakers for the Dead": 45,
  "The Dark Army": 45, "The Syndicate": 90
};
const REQUIRED_KILLS = { "Speakers for the Dead": 30, "The Dark Army": 5 };
const REQUIRED_AUGS = { "The Covenant": 20, "Illuminati": 30 };
const BACKDOOR_FACTIONS = new Set(["CyberSec", "NiteSec", "The Black Hand", "BitRunners", "Fulcrum Secret Technologies"]);
const PASSIVE_INVITE_FACTIONS = new Set(["Netburners", "Silhouette"]);
const CANNOT_DONATE = new Set(["Bladeburners", "Church of the Machine God", "Shadows of Anarchy"]);
const GANG_FACTIONS = ["Slum Snakes", "The Syndicate", "The Dark Army", "Speakers for the Dead", "Tetrads", "The Black Hand"];
const CITY_GROUPS = {
  west: ["Aevum", "Sector-12"],
  east: ["Chongqing", "New Tokyo", "Ishima"],
  volhaven: ["Volhaven"]
};
const CITY_FACTIONS = new Set(Object.values(CITY_GROUPS).flat());
const COMBAT_STATS = ["strength", "defense", "dexterity", "agility"];
const COMBAT_LEVEL_MULTIPLIERS = {
  strength: "StrengthLevelMultiplier", defense: "DefenseLevelMultiplier",
  dexterity: "DexterityLevelMultiplier", agility: "AgilityLevelMultiplier"
};

function getFlagValues(args, names, replaceUnderscores = false) {
  const wanted = new Set(Array.isArray(names) ? names : [names]);
  const values = [];
  for (let i = 0; i < args.length - 1; i++) {
    if (!wanted.has(String(args[i]))) continue;
    const value = String(args[i + 1]);
    if (value.startsWith("--")) continue;
    values.push(replaceUnderscores ? value.replaceAll("_", " ") : value);
  }
  return values;
}

function getNumericFlag(args, flag, fallback) {
  const index = args.indexOf(flag);
  if (index < 0 || index + 1 >= args.length) return fallback;
  const value = Number(args[index + 1]);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

function isCompanyApplicationResponse(value) {
  return value === null || value === true ||
    (typeof value === "string" && value.length > 0 && !isApiError(value));
}

function asArray(value) { return Array.isArray(value) ? value : []; }
function isTrue(value) { return value === true; }
function isApiError(value) { return typeof value === "string" && value.startsWith("ERROR:"); }
function requireArray(value, label) {
  if (isApiError(value) || !Array.isArray(value)) throw new Error(`${label} returned ${String(value)}`);
  return value;
}
function requireObject(value, label) {
  if (isApiError(value) || !value || typeof value !== "object" || Array.isArray(value))
    throw new Error(`${label} returned ${String(value)}`);
  return value;
}
function median(values, fallback = 1) {
  const sorted = values.filter(v => Number.isFinite(v) && v > 0).sort((a, b) => a - b);
  if (sorted.length === 0) return fallback;
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** @param {NS} ns */
export async function main(ns) {
  const sourceFiles = await getActiveSourceFiles(ns, true);
  if ((await findPids(ns, ns.getScriptName())).length > 1) return;
  if (!(4 in sourceFiles)) return log(ns, "ERROR: work-for-faction2.js requires Singularity access.", true, "error");

  const resetInfo = await getReset(ns);
  const bitNodeMults = await getBNMults(ns);
  const favorToDonate = ns.getFavorToDonate();
  const crimeFocused = resetInfo.currentNode !== 8 && ns.args.includes("--crime-focus");
  const fastCrimesOnly = ns.args.includes("--fast-crimes-only");
  const prioritizeInvites = ns.args.includes("--prioritize-invites");
  const infiltrationEnabled = ns.args.includes('--infiltration');
  let collectAllCompanyInvites = ns.args.includes("--all-company-invites");
  const trainingStatPerMultiThreshold = getNumericFlag(ns.args, "--training-stat-per-multi-threshold", 100);
  const desiredStatOverrides = [
    ...getFlagValues(ns.args, "--desired-stats"),
    ...getFlagValues(ns.args, "--stat-desired")
  ];
  const priorityAugOverrides = [
    ...getFlagValues(ns.args, "--priority-augs", true),
    ...getFlagValues(ns.args, "--priority-aug", true)
  ];
  const desiredAugOverrides = [
    ...getFlagValues(ns.args, "--desired-augs", true),
    ...getFlagValues(ns.args, "--aug-desired", true)
  ];
  const priorityAugs = priorityAugOverrides.length ? priorityAugOverrides : DEFAULT_PRIORITY_AUGS.slice();
  const namedDesiredAugs = [...new Set([...priorityAugs, ...DEFAULT_DESIRED_AUGS, ...desiredAugOverrides])];

  let playerInfo = null;
  let currentWork = {};
  let pendingInvites = [];
  let ownedAugs = [];
  let installedAugs = [];
  let factionAugs = {};
  let factionEnemies = {};
  let factionRep = {};
  let factionFavor = {};
  let augRepReqs = {};
  let augStats = {};
  let augPrereqs = {};
  let augmentationNames = [];
  let staticFactionKey = "";
  let staticGangFaction;
  let desiredAugSet = new Set();
  let augUtility = {};
  let donationFactions = new Set();
  let gangFaction = null;
  let gangAugs = new Set();
  let playerInGang = false;
  let lastTravel = 0;
  let lastPlan = "";
  let waitingForGangLogged = false;
  let activePlan = null;
  let requestedReplanDelay = REPLAN_INTERVAL;
  let lastCorporationBribeError = "";
  const workCache = {};
  const repRateCache = {};
  const repRateMeasuredAt = {};
  const skippedCombatFactions = new Set();
  const companyFactionRepRequirementCache = {};
  const companyFieldCache = {};
  const companyRepRateCache = {};
  const companyRepRateMeasuredAt = {};

  function combatTrainingHeuristic(stat) {
    return Math.sqrt(
      (playerInfo.mults?.[stat] ?? 1) *
      (playerInfo.mults?.[`${stat}_exp`] ?? 1) *
      (bitNodeMults[COMBAT_LEVEL_MULTIPLIERS[stat]] ?? 1) *
      (bitNodeMults.CrimeExpGain ?? 1)
    );
  }

  function canTrainCombatInReasonableTime(requirement) {
    if (crimeFocused) return true;
    const requiredHeuristic = requirement / trainingStatPerMultiThreshold;
    return COMBAT_STATS.filter(stat => playerInfo.skills[stat] < requirement)
      .every(stat => combatTrainingHeuristic(stat) >= requiredHeuristic);
  }

  async function buildLibSing(fn, items) {
    return singReadMany(ns, fn, items);
  }

  function usefulAugs(faction) {
    return getUsefulAugsForFaction({
      faction, factionAugs, desiredAugSet, ownedAugs, augRepReqs,
      joinedFactions: playerInfo.factions, factionRep, donationFactions, gangAugs
    });
  }

  function factionUtility(faction) {
    return usefulAugs(faction).reduce((sum, aug) => sum + (augUtility[aug] ?? 0.25), 0);
  }

  function groupUtility(groupFactions) {
    const augs = new Set();
    for (const faction of groupFactions)
      for (const aug of usefulAugs(faction)) augs.add(aug);
    return [...augs].reduce((sum, aug) => sum + (augUtility[aug] ?? 0.25), 0);
  }

  function joinedCityGroup() {
    for (const [group, groupFactions] of Object.entries(CITY_GROUPS))
      if (groupFactions.some(faction => playerInfo.factions.includes(faction))) return group;
    return null;
  }

  function refreshDonationFactions() {
    donationFactions = new Set(playerInfo.factions.filter(faction => faction !== gangFaction && !CANNOT_DONATE.has(faction) &&
      (favorToDonate === 0 || (factionFavor[faction] ?? 0) >= favorToDonate)));
  }

  async function joinFaction(faction) {
    if (playerInfo.factions.includes(faction)) return true;
    if (!isTrue(await singRun(ns, "joinFaction", faction))) return false;
    playerInfo.factions.push(faction);
    pendingInvites = pendingInvites.filter(invite => invite !== faction);
    refreshDonationFactions();
    log(ns, `Joined faction "${faction}".`, false, "success");
    return true;
  }

  async function joinUsefulInvitations() {
    if (pendingInvites.length === 0) return false;
    let joined = false;
    // Useful exclusive joins remain the route planner's choice. Also accept harmless
    // invitations now, even after their augs are owned, for passive reputation/favor.
    for (const faction of [...pendingInvites]) {
      // farm-intel consumes these invitations after the preparation reset; do not autojoin them here.
      if (collectAllCompanyInvites && COMPANY_FACTIONS.includes(faction)) continue;
      const forceGangFaction = crimeFocused && GANG_FACTIONS.includes(faction) && !playerInGang;
      const safePassiveJoin = canJoinFactionPassively({faction, factionEnemies, factionAugs, ownedAugs,
        joinedFactions: playerInfo.factions});
      if (!safePassiveJoin && (CITY_FACTIONS.has(faction) || !forceGangFaction && factionUtility(faction) <= 0)) continue;
      joined = await joinFaction(faction) || joined;
    }
    return joined;
  }

  async function loadData() {
    pendingInvites = requireArray(await singRun(ns, "checkFactionInvitations"), "checkFactionInvitations");
    playerInfo = requireObject(await getPlayerInfo(ns), "getPlayerInfo");
    const gangStatus = 2 in sourceFiles ? await gangRun(ns, "inGang") : false;
    if (isApiError(gangStatus)) throw new Error(gangStatus);
    playerInGang = isTrue(gangStatus);
    const gangInfo = playerInGang ? requireObject(await gangRun(ns, "getGangInformation"), "getGangInformation") : null;
    const nextGangFaction = gangInfo?.faction ?? null;
    const allKnownFactions = [...new Set([...FACTIONS, ...(playerInfo.factions ?? []), ...pendingInvites])];
    const nextStaticKey = allKnownFactions.slice().sort().join("|");

    // Faction offerings and augmentation metadata are static during an install. Refresh only if a new
    // faction appears or gang membership changes the gang faction's available augmentations.
    if (nextStaticKey !== staticFactionKey || nextGangFaction !== staticGangFaction) {
      factionAugs = await buildLibSing("getAugmentationsFromFaction", allKnownFactions);
      for (const faction of allKnownFactions) {
        factionAugs[faction] = requireArray(factionAugs[faction], `getAugmentationsFromFaction(${faction})`);
      }
      // The game can report The Red Pill as a gang augmentation outside BN2 even though it cannot be bought there.
      if (nextGangFaction && resetInfo.currentNode !== 2)
        factionAugs[nextGangFaction] = factionAugs[nextGangFaction].filter(aug => aug !== "The Red Pill");
      augmentationNames = [...new Set(Object.values(factionAugs).flat())];
      augRepReqs = await buildLibSing("getAugmentationRepReq", augmentationNames);
      augStats = await buildLibSing("getAugmentationStats", augmentationNames);
      augPrereqs = await buildLibSing("getAugmentationPrereq", augmentationNames);
      for (const aug of augmentationNames) {
        const repRequirement = Number(augRepReqs[aug]);
        augRepReqs[aug] = Number.isFinite(repRequirement) ? repRequirement : Infinity;
        if (!augStats[aug] || typeof augStats[aug] !== "object" || Array.isArray(augStats[aug])) augStats[aug] = {};
        // A neutral hacking: 1 on a combat aug must not send BN8 after a crime faction.
        if (resetInfo.currentNode === 8)
          augStats[aug] = Object.fromEntries(Object.entries(augStats[aug]).filter(([, value]) => value !== 1));
        augPrereqs[aug] = asArray(augPrereqs[aug]);
      }
      staticFactionKey = nextStaticKey;
      staticGangFaction = nextGangFaction;
    }

    // Go rewards and export bonuses can change favor without an augmentation reset.
    factionFavor = await buildLibSing("getFactionFavor", allKnownFactions);
    for (const faction of allKnownFactions) {
      if (!Number.isFinite(factionFavor[faction]) || factionFavor[faction] < 0)
        throw new Error(`Invalid favor for ${faction}`);
    }
    factionRep = Object.fromEntries(allKnownFactions.map(faction => [faction, 0]));
    const joinedFactions = playerInfo.factions ?? [];
    const joinedRep = await buildLibSing("getFactionRep", joinedFactions);
    for (const faction of joinedFactions) factionRep[faction] = Number(joinedRep[faction]) || 0;
    ownedAugs = requireArray(await getOwnedAugs(ns, true), "getOwnedAugs(true)");
    installedAugs = requireArray(await getOwnedAugs(ns, false), "getOwnedAugs(false)");

    gangFaction = nextGangFaction;
    // Treat the gang as an alternate provider only after its current reputation actually unlocks the augmentation.
    // Until then, another faction can still be the faster route.
    gangAugs = new Set(gangFaction ? (factionAugs[gangFaction] ?? [])
      .filter(aug => (factionRep[gangFaction] ?? 0) >= (augRepReqs[aug] ?? Infinity)) : []);

    const desiredStats = desiredStatOverrides.length ? desiredStatOverrides : getDefaultDesiredStats({
      bitNode: resetInfo.currentNode,
      ownedAugCount: ownedAugs.length,
      factions: playerInfo.factions,
      lastAugReset: resetInfo.lastAugReset,
    });
    desiredAugSet = buildDesiredAugSet({
      augmentationNames, augStats, augPrereqs, ownedAugs, desiredStats,
      desiredAugs: namedDesiredAugs, priorityAugs
    });
    if (resetInfo.currentNode === 8 && joinedFactions.includes("Daedalus") && desiredAugSet.has("The Red Pill"))
      desiredAugSet = new Set(["The Red Pill"]);
    augUtility = buildAugUtilityMap({
      desiredAugSet, augStats, augPrereqs, desiredAugs: namedDesiredAugs, priorityAugs
    });
    refreshDonationFactions();

    if (pendingInvites.length && allKnownFactions.some(faction => !Array.isArray(factionEnemies[faction]))) {
      try { factionEnemies = await buildLibSing('getFactionEnemies', allKnownFactions); }
      catch (error) { log(ns, `Passive faction joins deferred: enemy data unavailable (${String(error)}).`); }
    }

    await joinUsefulInvitations();
  }

  async function measureRepGainRate(sample) {
    const initial = await sample();
    let next = initial;
    const started = Date.now();
    while (next === initial && Date.now() - started < 1200) {
      await ns.sleep(50);
      next = await sample();
    }
    const elapsed = Date.now() - started;
    return elapsed > 0 && Number.isFinite(next - initial) ? Math.max(0, (next - initial) * 1000 / elapsed) : 0;
  }

  async function detectBestFactionWork(faction) {
    let workTypes = await singRun(ns, "getFactionWorkTypes", faction);
    if (!Array.isArray(workTypes) || workTypes.length === 0) workTypes = Object.values(ns.enums.FactionWorkType);
    let bestWork = null;
    let bestRate = 0;
    for (const work of workTypes) {
      if (!isTrue(await singRun(ns, "workForFaction", faction, work, !installedAugs.includes("Neuroreceptor Management Implant")))) continue;
      const rate = await measureRepGainRate(async () => Number(await singRun(ns, "getFactionRep", faction)) || 0);
      if (rate > bestRate) {
        bestRate = rate;
        bestWork = work;
      }
    }
    if (bestWork) {
      workCache[faction] = bestWork;
      repRateCache[faction] = bestRate;
      repRateMeasuredAt[faction] = Date.now();
    }
    return bestWork;
  }

  async function ensureFactionRepRates() {
    for (const faction of playerInfo.factions) {
      // These special factions have no ordinary faction jobs; SoA progression belongs to the infiltration runner.
      if (CANNOT_DONATE.has(faction) || faction === gangFaction || donationFactions.has(faction) || usefulAugs(faction).length === 0) continue;
      if (repRateCache[faction] > 0 && Date.now() - (repRateMeasuredAt[faction] ?? 0) < RATE_CACHE_TIME) continue;
      await detectBestFactionWork(faction);
    }
  }

  async function travelToCity(city) {
    if (playerInfo.city === city) return true;
    if (Date.now() - lastTravel < 60_000) return false;
    if (!isTrue(await singRun(ns, "travelToCity", city))) return false;
    lastTravel = Date.now();
    playerInfo.city = city;
    return true;
  }

  async function trainCombatStat(stat) {
    if (!(await travelToCity(ns.enums.CityName.Sector12))) return false;
    return isTrue(await singRun(ns, "gymWorkout", "Powerhouse Gym", stat, !installedAugs.includes("Neuroreceptor Management Implant")));
  }

  async function doBestCrimePossible(fastOnly = fastCrimesOnly) {
    const crimes = ["Heist", "Assassination", "Homicide", "Mug"];
    const thresholds = [0.75, 0.9, 0.5, 0];
    const chances = await buildLibSing("getCrimeChance", crimes);
    let crime = "Mug";
    for (let i = 0; i < crimes.length; i++) {
      if (fastOnly && i < 2) continue;
      if ((Number(chances[crimes[i]]) || 0) >= thresholds[i]) { crime = crimes[i]; break; }
    }
    if (currentWork?.type === "CRIME" && currentWork?.crimeType === crime) return true;
    const result = await singRun(ns, "commitCrime", crime, !installedAugs.includes("Neuroreceptor Management Implant"));
    return typeof result === "number" && result >= 0;
  }

  async function canObtainFulcrumInvite() {
    const server = await getServ(ns, "fulcrumassets");
    if (!server || typeof server !== "object") return false;
    return server.backdoorInstalled || playerInfo.skills.hacking >= (server.requiredHackingSkill ?? Infinity);
  }

  async function companyFactionRepRequirement(faction) {
    const cached = companyFactionRepRequirementCache[faction];
    if (cached?.backdoored || (cached && Date.now() - cached.checkedAt < REPLAN_INTERVAL)) return cached.requirement;
    const serverName = COMPANY_SERVER_BY_FACTION[faction];
    const server = serverName ? await getServ(ns, serverName) : null;
    const backdoored = server?.backdoorInstalled === true;
    const requirement = COMPANY_FACTION_REP * (backdoored ? 0.75 : 1);
    companyFactionRepRequirementCache[faction] = { requirement, backdoored, checkedAt: Date.now() };
    return requirement;
  }

  async function workForCompanyFactionInvite(faction) {
    if (faction === "Fulcrum Secret Technologies" && !(await canObtainFulcrumInvite())) return false;
    const company = COMPANY_NAME_BY_FACTION[faction] ?? faction;
    const companyRep = Number(await singRun(ns, "getCompanyRep", company)) || 0;
    const requiredRep = await companyFactionRepRequirement(faction);
    if (companyRep >= requiredRep) return false;
    const focus = !installedAugs.includes("Neuroreceptor Management Implant");
    const cachedField = companyFieldCache[company];
    const cachedRateIsFresh = companyRepRateCache[company] > 0 &&
      Date.now() - (companyRepRateMeasuredAt[company] ?? 0) < RATE_CACHE_TIME;
    if (cachedField && cachedRateIsFresh && isCompanyApplicationResponse(await singRun(ns, "applyToCompany", company, cachedField)))
      return isTrue(await singRun(ns, "workForCompany", company, focus));

    const positions = asArray(await singRun(ns, "getCompanyPositions", company));
    const hack = playerInfo.skills.hacking;
    const charisma = playerInfo.skills.charisma;
    const combatAverage = COMBAT_STATS.reduce((sum, stat) => sum + playerInfo.skills[stat], 0) / COMBAT_STATS.length;
    const fieldScore = field => {
      switch (field) {
        case ns.enums.JobField.software: return hack * 3;
        case ns.enums.JobField.it: return hack * 2.5;
        case ns.enums.JobField.business: return charisma * 3;
        case ns.enums.JobField.security: return combatAverage * 3;
        default: return 0;
      }
    };
    const eligibleFields = new Set();
    for (const position of positions) {
      const info = await singRun(ns, "getCompanyPositionInfo", company, position);
      if (!info || typeof info !== "object" || companyRep < (info.requiredReputation ?? 0)) continue;
      const lacksSkill = Object.entries(info.requiredSkills ?? {})
        .some(([skill, requirement]) => (playerInfo.skills?.[skill] ?? 0) < (requirement ?? 0));
      if (!lacksSkill) eligibleFields.add(info.field);
    }

    let bestField = null;
    let bestRate = 0;
    for (const field of eligibleFields) {
      if (!isCompanyApplicationResponse(await singRun(ns, "applyToCompany", company, field)) ||
        !isTrue(await singRun(ns, "workForCompany", company, focus))) continue;
      const rate = await measureRepGainRate(async () => Number(await singRun(ns, "getCompanyRep", company)) || 0);
      if (rate > bestRate || (rate === bestRate && fieldScore(field) > fieldScore(bestField))) {
        bestRate = rate;
        bestField = field;
      }
    }
    if (!bestField && eligibleFields.size)
      bestField = [...eligibleFields].sort((a, b) => fieldScore(b) - fieldScore(a))[0];
    if (!bestField || !isCompanyApplicationResponse(await singRun(ns, "applyToCompany", company, bestField))) return false;
    companyFieldCache[company] = bestField;
    if (bestRate > 0) {
      companyRepRateCache[company] = bestRate;
      companyRepRateMeasuredAt[company] = Date.now();
    }
    return isTrue(await singRun(ns, "workForCompany", company, focus));
  }

  function hasLateGameAugRequirement(faction) {
    const required = faction === "Daedalus" ? (bitNodeMults.DaedalusAugsRequirement ?? 30) : REQUIRED_AUGS[faction];
    return !required || installedAugs.length >= required;
  }

  async function workForFactionInvite(faction) {
    if (pendingInvites.includes(faction)) return await joinFaction(faction);
    if (COMPANY_FACTIONS.includes(faction)) return await workForCompanyFactionInvite(faction);
    if (BACKDOOR_FACTIONS.has(faction) || PASSIVE_INVITE_FACTIONS.has(faction)) return false;
    if (!hasLateGameAugRequirement(faction)) return false;

    let combatRequirement = REQUIRED_COMBAT[faction] ?? 0;
    if (faction === "Daedalus" && playerInfo.skills.hacking >= (REQUIRED_HACK.Daedalus ?? 2500)) combatRequirement = 0;
    if (combatRequirement && !canTrainCombatInReasonableTime(combatRequirement)) {
      if (!skippedCombatFactions.has(faction)) {
        skippedCombatFactions.add(faction);
        log(ns, `Skipping ${faction}: combat ${combatRequirement} is not practical at current multipliers.`, false, "info");
      }
      return false;
    }
    if (combatRequirement) {
      const deficient = COMBAT_STATS.filter(stat => playerInfo.skills[stat] < combatRequirement);
      if (deficient.length === COMBAT_STATS.length) return await doBestCrimePossible();
      if (deficient.length) {
        const short = { strength: "str", defense: "def", dexterity: "dex", agility: "agi" };
        return await trainCombatStat(short[deficient[0]]);
      }
    }

    if (-ns.heart.break() < (REQUIRED_KARMA[faction] ?? 0) || playerInfo.numPeopleKilled < (REQUIRED_KILLS[faction] ?? 0))
      return await doBestCrimePossible(true);
    if (playerInfo.money < (REQUIRED_MONEY[faction] ?? 0)) return false;
    if (faction !== "Daedalus" && playerInfo.skills.hacking < (REQUIRED_HACK[faction] ?? 0)) return false;

    // Meeting an invitation's last condition doesn't cancel the game's repeating crime.
    if (resetInfo.currentNode === 8 && currentWork.type === "CRIME") await singRun(ns, "stopAction");
    if (["Tian Di Hui", "Tetrads", "The Dark Army"].includes(faction)) return await travelToCity("Chongqing");
    if (faction === "The Syndicate") return await travelToCity("Sector-12");
    if (CITY_FACTIONS.has(faction)) return await travelToCity(faction);
    return false;
  }

  async function estimateInviteEfforts(candidateFactions, estimatedWorkRate) {
    const efforts = {};
    for (const faction of candidateFactions) {
      if (pendingInvites.includes(faction)) { efforts[faction] = 1; continue; }
      if (PASSIVE_INVITE_FACTIONS.has(faction) || !hasLateGameAugRequirement(faction)) {
        efforts[faction] = Infinity;
        continue;
      }
      if (playerInfo.money < (REQUIRED_MONEY[faction] ?? 0)) { efforts[faction] = Infinity; continue; }
      if (faction !== "Daedalus" && playerInfo.skills.hacking < (REQUIRED_HACK[faction] ?? 0)) {
        efforts[faction] = Infinity;
        continue;
      }
      if (COMPANY_FACTIONS.includes(faction)) {
        if (playerInfo.skills.hacking < 225 ||
          (faction === "Fulcrum Secret Technologies" && !(await canObtainFulcrumInvite()))) {
          efforts[faction] = Infinity;
          continue;
        }
        const company = COMPANY_NAME_BY_FACTION[faction] ?? faction;
        const rep = Number(await singRun(ns, "getCompanyRep", company)) || 0;
        const requiredRep = await companyFactionRepRequirement(faction);
        const companyRate = companyRepRateCache[company] > 0 &&
          Date.now() - (companyRepRateMeasuredAt[company] ?? 0) < RATE_CACHE_TIME
          ? companyRepRateCache[company] : estimatedWorkRate;
        efforts[faction] = 60 + Math.max(0, requiredRep - rep) / Math.max(companyRate, 0.1);
        continue;
      }
      if (BACKDOOR_FACTIONS.has(faction)) {
        efforts[faction] = Infinity;
        continue;
      }
      let combatRequirement = REQUIRED_COMBAT[faction] ?? 0;
      if (faction === "Daedalus" && playerInfo.skills.hacking >= (REQUIRED_HACK.Daedalus ?? 2500)) combatRequirement = 0;
      if (combatRequirement && !canTrainCombatInReasonableTime(combatRequirement)) {
        efforts[faction] = Infinity;
        continue;
      }
      const combatGap = COMBAT_STATS.reduce((sum, stat) => sum + Math.max(0, combatRequirement - playerInfo.skills[stat]), 0);
      const combatHeuristic = median(COMBAT_STATS.map(combatTrainingHeuristic), 1);
      const karmaGap = Math.max(0, (REQUIRED_KARMA[faction] ?? 0) + ns.heart.break());
      const killGap = Math.max(0, (REQUIRED_KILLS[faction] ?? 0) - playerInfo.numPeopleKilled);
      efforts[faction] = 30 + combatGap * 20 / Math.max(combatHeuristic, 0.1) + karmaGap * 3 + killGap * 5;
    }
    return efforts;
  }

  function planDonationUnlock() {
    if (!(favorToDonate > 0)) return null;
    let best = null;
    for (const faction of playerInfo.factions) {
      if (faction === gangFaction || donationFactions.has(faction)) continue;
      const remainingAugs = usefulAugs(faction);
      if (remainingAugs.length === 0 || !(repRateCache[faction] > 0)) continue;
      const expectedFavor = addRepToFavor(factionFavor[faction] ?? 0, factionRep[faction] ?? 0);
      if (expectedFavor < favorToDonate * 0.9 || expectedFavor >= favorToDonate) continue;
      const targetRep = Math.max(0, favorToRep(favorToDonate) - favorToRep(factionFavor[faction] ?? 0));
      const eta = Math.max(0, targetRep - (factionRep[faction] ?? 0)) / repRateCache[faction];
      const utility = remainingAugs.reduce((sum, aug) => sum + (augUtility[aug] ?? 0.25), 0) * 0.2;
      const score = utility / Math.max(eta, 30);
      const priorityCount = remainingAugs.filter(aug => priorityAugs.includes(aug)).length;
      const candidate = { kind: "donation-unlock", faction, targetRep, eta, utility, score, unlockedAugs: remainingAugs, priorityCount };
      if (!best || candidate.score > best.score) best = candidate;
    }
    return best;
  }

  async function isBladeburnerInterruption() {
    if (!hasBladeburnerAccess(sourceFiles) || installedAugs.includes("The Blade's Simulacrum")) return false;
    if (!isTrue(await bbRun(ns, "inBladeburner"))) return false;
    if (currentWork?.type) await singRun(ns, "stopAction");
    return true;
  }

  function logPlan(plan) {
    if (!plan) return;
    const signature = `${plan.kind}:${plan.faction}:${Math.round(plan.targetRep ?? 0)}:${plan.unlockedAugs?.join("|")}`;
    if (signature === lastPlan) return;
    lastPlan = signature;
    log(ns, `Selected ${plan.kind} route via ${plan.faction}: target ${Math.round(plan.targetRep ?? 0).toLocaleString()} rep, ` +
      `ETA ${formatDuration((plan.eta ?? 0) * 1000)}, unlocks [${(plan.unlockedAugs ?? []).join(", ")}].`, false, "info");
  }

  async function tryCorporationBribe(plan) {
    const faction = typeof plan?.faction === "string" ? plan.faction.trim() : "";
    const targetRep = Number(plan?.targetRep);
    if (!faction || !Number.isFinite(targetRep)) return false;

    try {
      const phase = await corpRun(ns, "hasCorporation", "--bribe-phase");
      if (!phase || !Number.isInteger(phase.round) || phase.round < 3 || !Number.isSafeInteger(phase.investorShares)) return false;

      const result = await runScriptLocal(ns, 'bin/bribe-faction.js', false, [faction, targetRep, phase.round, phase.investorShares]);
      if (!result || typeof result !== 'object' || !Number.isFinite(result.updatedRep) ||
        !Number.isFinite(result.amount)) throw new Error(`Invalid bribe result: ${String(result)}`);
      if (!result.success) return false;
      const {currentRep, updatedRep, amount} = result;
      factionRep[faction] = updatedRep;
      if (amount === 0) return updatedRep >= targetRep;
      await recordRunEvents(ns, [{kind: 'corporation-bribe', key: `${faction}:${targetRep}`,
        data: {faction, amount, targetRep, measuredRep: updatedRep, purpose: plan.kind}}]);
      lastCorporationBribeError = "";
      log(ns, `Corporation spent $${ns.format.number(amount, 3)} to raise ${faction} reputation ` +
        `from ${Math.floor(currentRep).toLocaleString()} to ${Math.floor(updatedRep).toLocaleString()} ` +
        `for [${(plan.unlockedAugs ?? []).join(", ")}].`, false, "success");
      return updatedRep >= targetRep;
    } catch (error) {
      // Corporation assistance is optional. A helper launch/API failure must never block ordinary faction work.
      const detail = String(error?.message ?? error);
      if (detail !== lastCorporationBribeError) {
        lastCorporationBribeError = detail;
        log(ns, `Corporation bribe probe for ${faction} failed (${detail}); ` +
          `continuing with normal faction work.`, false, "warning");
      }
      return false;
    }
  }

  async function executeRepPlan(plan) {
    const faction = typeof plan?.faction === "string" ? plan.faction.trim() : "";
    if (!faction) return false;
    if (resetInfo.currentNode !== 8 && await tryCorporationBribe(plan)) return true;
    const work = workCache[faction] ?? await detectBestFactionWork(faction);
    if (!work) return false;
    currentWork = (await singRun(ns, "getCurrentWork")) ?? {};
    if (currentWork.type === "FACTION" && currentWork.factionName === faction &&
      currentWork.factionWorkType === work) return true;
    return isTrue(await singRun(ns, "workForFaction", faction, work,
      !installedAugs.includes("Neuroreceptor Management Implant")));
  }

  async function workTowardGang() {
    const hasGangFaction = GANG_FACTIONS.some(faction => playerInfo.factions.includes(faction));
    if (!hasGangFaction && await workForFactionInvite("Slum Snakes")) return true;
    if (ns.heart.break() > GANG_KARMA_REQUIREMENT || !hasGangFaction) return await doBestCrimePossible(true);
    if (currentWork?.type === "CRIME") await singRun(ns, "stopAction");
    if (!waitingForGangLogged) {
      waitingForGangLogged = true;
      log(ns, "Gang karma requirement reached; waiting for gangs.js to create the gang.", false, "info");
    }
    return true;
  }


  async function collectCompanyInvitations() {
    // This mode owns the player work slot and must not be preempted by crime, faction, or Bladeburner routing.
    if (currentWork?.type && currentWork.type !== "COMPANY") {
      await singRun(ns, "stopAction");
      currentWork = {};
    }

    const missing = COMPANY_FACTIONS.filter(faction =>
      !playerInfo.factions.includes(faction) && !pendingInvites.includes(faction));
    requestedReplanDelay = INVITE_REPLAN_INTERVAL;

    if (missing.length === 0) {
      if (currentWork?.type === "COMPANY") await singRun(ns, "stopAction");
      activePlan = null;
      if (lastPlan !== "company-invites:complete") {
        lastPlan = "company-invites:complete";
        log(ns, "All corporate faction invitations are available for intelligence farming.", false, "success");
      }
      return true;
    }

    const estimatedRate = median([
      ...Object.values(companyRepRateCache),
      ...Object.values(repRateCache),
    ], 1);
    const efforts = await estimateInviteEfforts(missing, estimatedRate);
    const faction = missing
      .filter(candidate => Number.isFinite(efforts[candidate]))
      .sort((left, right) => efforts[left] - efforts[right] ||
        COMPANY_FACTIONS.indexOf(left) - COMPANY_FACTIONS.indexOf(right))[0];

    if (!faction) {
      if (lastPlan !== "company-invites:waiting") {
        lastPlan = "company-invites:waiting";
        log(ns, `Waiting for company job requirements or the Fulcrum backdoor. Missing: [${missing.join(", ")}].`,
false, "info");
      }
      return true;
    }

    return await workForFactionInvite(faction);
  }

  async function waitForBn8Progress() {
    // Crime repeats in-game even after a script restart. Don't cancel other active work
    // or travel away from a city while waiting for its invitation.
    const work = await singRun(ns, "getCurrentWork");
    if (work?.type && work.type !== "CRIME") return;
    const university = {"Sector-12": "Rothman University", Aevum: "Summit University",
      Volhaven: "ZB Institute of Technology"}[playerInfo.city];
    const studying = university && isTrue(await singRun(ns, "universityCourse", university, "Computer Science", false));
    if (!studying && work?.type === "CRIME") await singRun(ns, "stopAction");
    if (lastPlan !== "bn8-wait")
      log(ns, `BN8: waiting for stock income or faction access.${studying ? " Studying Computer Science for free." : ""}`);
    lastPlan = "bn8-wait";
  }

  async function planAndAct() {
    activePlan = null;
    requestedReplanDelay = REPLAN_INTERVAL;
    await loadData();
    currentWork = (await singRun(ns, "getCurrentWork")) ?? {};
    // A farm can finish without resetting (target/ROI/error recovery). Release its existing worker too.
    if (collectAllCompanyInvites && ns.args.includes("--intel-farm-preparation") &&
        !getIntelFarmReadiness(playerInfo, installedAugs, [], resetInfo.ownedSF, await intelFarmState(ns)).needed)
      collectAllCompanyInvites = false;
    // Preparation needs CashRoot installed before the reset loop can run. Keep normal augmentation
    // routes available until then instead of indefinitely preempting them with company invitations.
    if (collectAllCompanyInvites && (!ns.args.includes("--intel-farm-preparation") ||
        installedAugs.includes("CashRoot Starter Kit"))) return await collectCompanyInvitations();
    if (await isBladeburnerInterruption()) return true;
    if (crimeFocused && !playerInGang) {
      requestedReplanDelay = INVITE_REPLAN_INTERVAL;
      return await workTowardGang();
    }

    // In BN8 donations unlock at zero favor. They still cost money: earn rep to
    // lower the bill while stockmaster trades. Faction-manager prices the remainder.
    if (resetInfo.currentNode === 8) donationFactions.clear();
    await ensureFactionRepRates();
    const repRoute = planBestFactionRepRoute({
      joinedFactions: playerInfo.factions, factionAugs, factionRep, factionRepRate: repRateCache,
      donationFactions, gangFaction, gangAugs, desiredAugSet, augUtility, augRepReqs, augPrereqs,
      ownedAugs, priorityAugs
    });

    const activeCityGroup = joinedCityGroup();
    const inviteCandidates = ROUTE_ORDER.filter(faction => !playerInfo.factions.includes(faction) && factionUtility(faction) > 0 &&
      (!CITY_FACTIONS.has(faction) || !activeCityGroup || CITY_GROUPS[activeCityGroup]?.includes(faction)));
    const estimatedWorkRate = median(Object.values(repRateCache), 1);
    const inviteEffort = await estimateInviteEfforts(inviteCandidates, estimatedWorkRate);
    const donationAfterInviteFactions = resetInfo.currentNode === 8 ? [] : inviteCandidates.filter(faction => !CANNOT_DONATE.has(faction) &&
      (favorToDonate === 0 || (factionFavor[faction] ?? 0) >= favorToDonate));
    let inviteRoutes = rankFactionInviteRoutes({
      candidateFactions: inviteCandidates, factionAugs, desiredAugSet, ownedAugs, augRepReqs, augUtility,
      joinedFactions: playerInfo.factions, factionRep, donationFactions, gangAugs, inviteEffort,
      donationAfterInviteFactions, estimatedFactionRepRate: estimatedWorkRate, staticOrder: ROUTE_ORDER,
      augPrereqs, priorityAugs
    });
    if (!activeCityGroup) {
      const groupUtilityByName = Object.fromEntries(Object.entries(CITY_GROUPS)
        .map(([group, groupFactions]) => [group, groupUtility(groupFactions)]));
      const selectedCityGroup = selectBestExclusiveFactionGroup({
        groups: CITY_GROUPS, routes: inviteRoutes, groupUtility: groupUtilityByName
      });
      if (selectedCityGroup)
        inviteRoutes = inviteRoutes.filter(route => !CITY_FACTIONS.has(route.faction) || CITY_GROUPS[selectedCityGroup].includes(route.faction));
      else
        inviteRoutes = inviteRoutes.filter(route => !CITY_FACTIONS.has(route.faction));
    }
    if (prioritizeInvites) for (const inviteRoute of inviteRoutes) inviteRoute.score *= 1.5;

    const donationRoute = planDonationUnlock();
    let route = chooseBestRoute(repRoute, inviteRoutes);
    route = chooseBestRoute(route, donationRoute);
    if (route) {
      activePlan = {...route, plannedAt: Date.now()};
      logPlan(route);
      const invite = route.kind === "faction-invite";
      if (invite) requestedReplanDelay = INVITE_REPLAN_INTERVAL;
      const started = invite ? await workForFactionInvite(route.faction) : await executeRepPlan(route);
      if (!started && resetInfo.currentNode === 8) await waitForBn8Progress();
      return started;
    }

    activePlan = null;
    requestedReplanDelay = 30_000;
    if (resetInfo.currentNode === 8) return await waitForBn8Progress();
    lastPlan = "fallback-crime";
    return await doBestCrimePossible();
  }

  let nextPlan = 0;
  let nextProgressCheck = 0;
  let nextTargetPublish = 0, lastPublishedTarget = '';
  async function publishInfiltrationTarget() {
    // Also publish invitation estimates for reset planning when infiltration itself is disabled.
    const plan = activePlan && ['faction-rep', 'donation-unlock'].includes(activePlan.kind) ? {
      kind: activePlan.kind, faction: activePlan.faction, targetRep: activePlan.targetRep,
      repRate: repRateCache[activePlan.faction] ?? 0,
    } : {kind: 'inactive'};
    if (activePlan?.kind === 'faction-invite' && Number.isFinite(activePlan.eta))
      plan.workGoal = {faction: activePlan.faction, eta: activePlan.eta * 1000,
        unlockedAugs: activePlan.unlockedAugs, plannedAt: activePlan.plannedAt};
    const signature = JSON.stringify(plan);
    if (signature === lastPublishedTarget && Date.now() < nextTargetPublish) return;
    try {
      const published = await runScriptLocal(ns, 'bin/infiltration-control.js', false, ['target', JSON.stringify({...plan,
        pid: ns.pid, updatedAt: Date.now(), lastAugReset: resetInfo.lastAugReset, lastNodeReset: resetInfo.lastNodeReset})]);
      if (published === true) { lastPublishedTarget = signature; nextTargetPublish = Date.now() + LOOP_SLEEP; }
    } catch { /* Optional assistance must not interrupt ordinary faction work. */ }
  }
  async function infiltrationOwnsScreen() {
    if (!infiltrationEnabled) return false;
    try { return await runScriptLocal(ns, 'bin/infiltration-control.js', false, ['lease', ns.pid]) === true; }
    catch { return false; } // The runner waits for our acknowledgement before navigating.
  }
  while (true) {
    try {
      // A live, short lease prevents focus/travel from cancelling the bounded UI run.
      if (await infiltrationOwnsScreen()) {
        await ns.sleep(1000);
        continue;
      }
      const now = Date.now();
      if (activePlan && ["faction-rep", "donation-unlock"].includes(activePlan.kind) && now >= nextProgressCheck) {
        nextProgressCheck = now + PROGRESS_CHECK_INTERVAL;
        const rep = Number(await singRun(ns, "getFactionRep", activePlan.faction)) || 0;
        const work = (await singRun(ns, "getCurrentWork")) ?? {};
        if (rep >= activePlan.targetRep || work.type !== "FACTION" || work.factionName !== activePlan.faction) {
          activePlan = null;
          nextPlan = 0;
        }
      }
      if (now >= nextPlan) {
        if (await planAndAct() === false) activePlan = null;
        nextPlan = Date.now() + requestedReplanDelay;
        nextProgressCheck = Date.now() + PROGRESS_CHECK_INTERVAL;
      }
      await publishInfiltrationTarget();
    } catch (error) {
      log(ns, `WARNING: work-for-faction2.js planner failed; retrying.\n${getErrorInfo(error)}`, false, "warning");
      nextPlan = Date.now() + 10_000;
      nextProgressCheck = nextPlan;
    }
    await ns.sleep(factionWorkerDelay(Date.now(), nextPlan, nextProgressCheck, activePlan, infiltrationEnabled));
  }
}
