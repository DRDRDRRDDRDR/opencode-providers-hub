import { readFileSync } from "node:fs"

// Check that every RPC method the vendored client calls exists in the handler
// that the same package ships. Both files come from one installed version, so
// a mismatch means the vendored copy is stale.

const client = readFileSync("vendor/jet-hub.js", "utf8")
const handler = readFileSync("node_modules/dsh-providers-hub/lib/jet-hub-rpc.js", "utf8")

const called = new Set<string>()
for (const match of client.matchAll(/rpcCall\(\s*"([a-zA-Z0-9_]+\.[a-zA-Z0-9_]+)"/g)) called.add(match[1])
for (const match of client.matchAll(/rpcCall\(\s*'([a-zA-Z0-9_]+\.[a-zA-Z0-9_]+)'/g)) called.add(match[1])
for (const match of client.matchAll(/'([a-z][a-zA-Z0-9]*\.[a-zA-Z0-9]+)':/g)) called.add(match[1])

const handled = new Set<string>()
for (const match of handler.matchAll(/case '([a-zA-Z0-9_]+\.[a-zA-Z0-9_]+)':/g)) handled.add(match[1])
for (const match of handler.matchAll(/method === '([a-zA-Z0-9_]+\.[a-zA-Z0-9_]+)'/g)) handled.add(match[1])

const missing = [...called].filter((method) => !handled.has(method)).sort()
console.log("client methods:", called.size)
console.log("handler cases:", handled.size)
console.log("missing in handler:", missing.length, missing.join(", ") || "(none)")
