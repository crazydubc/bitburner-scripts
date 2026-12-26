/** @param {NS} ns */
export async function main(ns) {
  const port = (ns.port?.getHandle ?? ns.getPortHandle)(ns.pid);
  const result = await ns.go.cheat.playTwoMoves(ns.args[0], ns.args[1], ns.args[2], ns.args[3]);
  ns.atExit(() => port.write(result))
}