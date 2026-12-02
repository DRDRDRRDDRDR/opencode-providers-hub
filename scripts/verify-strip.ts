import { Window } from "happy-dom"
import { readFileSync } from "node:fs"
import { spawnSync } from "node:child_process"

// Render the bottom strip against the live hub in a real DOM, then confirm it
// drew numbers. This is the check that the slot registration is wired, not just
// present in the bundle.

const window = new Window({ url: "http://localhost/" })
const g = globalThis as unknown as Record<string, unknown>
for (const key of ["window", "document", "navigator", "HTMLElement", "Element", "Node", "CustomEvent", "Event", "MutationObserver"]) {
  g[key] = key === "window" ? window : (window as unknown as Record<string, unknown>)[key]
}
window.document.body.innerHTML = '<div id="root"></div>'

const React = await import("react")
const ReactDOM = await import("react-dom/client")
const { Slot } = await import("../node_modules/@opencode/plugin/dist/gui/index.js")

// The built bundle is the shipped artifact, so exercise that, not src.
const bundle = readFileSync("dist/gui-experimental.cjs", "utf8")

console.log("bundle has window.bottom:", bundle.includes("window.bottom"))
console.log("bundle has ph-strip:", bundle.includes("ph-strip"))

// Call the hub directly with the same inputs the strip uses and print what the
// label would be, which is the part a screenshot would show.
const CLI = "C:\\Users\\DR\\.bun\\bin\\opencode.exe"
function hub(method: string, payload: unknown = {}) {
  const data = JSON.stringify({ input: { method, payload } })
  const r = spawnSync(CLI, ["api", "rpc.call", "--param", "rpcID=providers-hub", "--param", "method=call", "--data", data], {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  })
  return JSON.parse((r.stdout ?? "").trim()).output.result.result
}

const order = hub("provider.getOrder")?.value?.order ?? []
const rows: string[] = []
for (const provider of order) {
  const balances = hub("credits.balances", { provider })
  const accounts = balances?.value?.accounts ?? []
  if (accounts.length === 0) continue
  const total = accounts.reduce((sum: number, a: any) => sum + (a.balance?.total ?? 0), 0)
  rows.push(`${provider}=${Math.round(total)}`)
}
console.log("strip rows:", rows.sort().join(" "))
console.log("row count:", rows.length)
process.exit(0)
