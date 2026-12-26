/** @param {NS} ns */
export async function main(ns) {
  const port = (ns.port?.getHandle ?? ns.getPortHandle)(ns.pid)
  const result = ns.go.analysis.getControlledEmptyNodes();
  ns.atExit(() => port.write(result))
}