/** @param {NS} ns */
export async function main(ns) {
  const port = (ns.port?.getHandle ?? ns.getPortHandle)(ns.pid)
  const capacity = ns.getServerMaxRam(ns.args[0]);
  const free = capacity - ns.getServerUsedRam(ns.args[0]) + (ns.args[0] === 'home' ? 1.7 : 0);
  ns.atExit(() => port.write(ns.args[1] === '--snapshot' ? {capacity, free} : free));
}
