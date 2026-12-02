import { onCleanup, onMount } from "solid-js"
import { usePlugin } from "@opencode/plugin/gui"
import type { definition } from "./definition"
import { ProvidersHubRpc } from "../rpc.ts"
import { mountJetHub } from "./jethub.tsx"

/**
 * Renders the original Jet Hub UI inside OpenCode's settings page.
 *
 * Solid owns the mount point; React renders the vendored upstream tree into it.
 * The RPC bridge is the plugin's own `call` method, so the original client talks
 * to the original `/api/jet-hub` handler through the compatibility host.
 */
export function JetHubView() {
  const ctx = usePlugin<typeof definition>()
  let host: HTMLDivElement | undefined

  onMount(() => {
    if (!host) return

    const rpc = ctx.client.rpc(ProvidersHubRpc)
    const dispose = mountJetHub(host, async (method, payload) => {
      const response = (await rpc.call({
        method,
        payload: (payload ?? {}) as Record<string, unknown>,
      })) as { result?: { result?: unknown } }
      return response?.result?.result
    })

    onCleanup(dispose)
  })

  return <div ref={(element) => (host = element)} class="ph-jethub" />
}
