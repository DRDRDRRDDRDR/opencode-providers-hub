import type { Context } from "@opencode/plugin/gui"
import { ProvidersHubRpc } from "../rpc.ts"

type Envelope =
  | { readonly ok: true; readonly value?: unknown }
  | { readonly ok: false; readonly error?: { readonly message?: string } }

/**
 * Call one Jet Hub management method through the plugin's RPC bridge.
 * The hub answers with `{ ok, value | error }`; unwrap it so views only deal
 * with the payload and real messages.
 */
export async function hub(ctx: Context, method: string, payload: unknown = {}): Promise<any> {
  const rpc = ctx.client.rpc(ProvidersHubRpc)
  const response = (await rpc.call({ method, payload: payload as Record<string, unknown> })) as {
    result?: { result?: Envelope } | Envelope
  }

  const raw = response?.result
  const envelope = (raw && "result" in (raw as object) ? (raw as { result?: Envelope }).result : raw) as
    | Envelope
    | undefined

  if (envelope === undefined) throw new Error(`${method}: empty response`)
  if (envelope.ok === false) throw new Error(envelope.error?.message ?? `${method} failed`)
  return envelope.value
}

export function formatTime(value: number | undefined): string {
  if (!value) return "—"
  try {
    return new Intl.DateTimeFormat("zh-CN", { dateStyle: "short", timeStyle: "short" }).format(new Date(value))
  } catch {
    return new Date(value).toLocaleString()
  }
}

export function formatRelative(value: number | undefined): string {
  if (!value) return "—"
  const diff = value - Date.now()
  const abs = Math.abs(diff)
  const unit = abs > 86400000 ? `${Math.round(abs / 86400000)} 天` : abs > 3600000 ? `${Math.round(abs / 3600000)} 小时` : `${Math.max(1, Math.round(abs / 60000))} 分钟`
  return diff >= 0 ? `${unit}后过期` : `${unit}前过期`
}
