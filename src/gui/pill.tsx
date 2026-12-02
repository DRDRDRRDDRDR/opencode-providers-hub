import { createSignal, Show } from "solid-js"
import { Slot, usePlugin } from "@opencode/plugin/gui"
import type { definition } from "./definition"
import { hub } from "./client.ts"

/**
 * Bottom status strip: the same surface `@slkiser/opencode-quota` uses for its
 * usage readout — `Slot` at `window.bottom`, a full-width bar under the window
 * content, above toasts.
 *
 * Values are polled into a module-level signal so the strip renders from cache
 * and never blocks on the hub.
 */

type Context = ReturnType<typeof usePlugin<typeof definition>>

type Account = { accountId: string; nickname?: string; balance?: { total?: number } }
type ProviderUsage = { name: string; total: number; accounts: number }

const PROVIDER_LABEL: Record<string, string> = {
  codearts: "CodeArts",
  buddy: "CodeBuddy",
  workbuddy: "WorkBuddy",
  lobsterai: "LobsterAI",
  qoder: "Qoder",
  qodercn: "Qoder CN",
  trae: "TRAE",
  loomy: "Loomy",
  raccoon: "Raccoon",
  minimax: "MiniMax",
  minimaxintl: "MiniMax INTL",
  zcode: "ZCode",
  officeace: "OfficeAce",
  cline: "Cline",
  gemini: "Gemini",
  accio: "Accio",
  aggregate: "聚合",
  "jet-hub-auto": "自动",
  opencode: "OpenCode",
}

const [items, setItems] = createSignal<ProviderUsage[]>([])
const [active, setActive] = createSignal<string>()
const [error, setError] = createSignal<string>()
const [loaded, setLoaded] = createSignal(false)

let poller: ReturnType<typeof setInterval> | undefined
const POLL_MS = 60_000

function compact(total: number): string {
  if (total >= 10000) return `${Math.round(total / 1000)}k`
  if (total >= 1000) return `${(total / 1000).toFixed(1)}k`
  return `${Math.round(total)}`
}

async function read(ctx: Context) {
  try {
    const order = (await hub(ctx, "provider.getOrder")) as { order?: string[] }
    const providers = order?.order ?? []
    const current = (await hub(ctx, "aggregate.activeProvider")) as { provider?: string }
    setActive(current?.provider)

    const rows: ProviderUsage[] = []
    for (const provider of providers) {
      // Only providers with accounts can report a balance; skip the rest so the
      // strip stays a row of real numbers instead of a list of blanks.
      try {
        const balances = (await hub(ctx, "credits.balances", { provider })) as { accounts?: Account[] }
        const accounts = balances?.accounts ?? []
        if (accounts.length === 0) continue
        const total = accounts.reduce((sum, account) => sum + (account.balance?.total ?? 0), 0)
        rows.push({ name: PROVIDER_LABEL[provider] ?? provider, total, accounts: accounts.length })
      } catch {
        // A single channel failing must not blank the strip.
      }
    }

    rows.sort((a, b) => b.total - a.total)
    setItems(rows)
    setError(undefined)
  } catch (cause) {
    setError(cause instanceof Error ? cause.message : String(cause))
  } finally {
    setLoaded(true)
  }
}

function StatusStrip() {
  const ctx = usePlugin<typeof definition>()

  return (
    <div class="ph-strip" onClick={() => ctx.layout.settings(ctx.id ?? "")}>
      <Show when={loaded()} fallback={<span class="ph-strip-muted">Providers Hub 读取中…</span>}>
        <Show when={error()}>
          <span class="ph-strip-error">{error()}</span>
        </Show>
        <Show when={items().length > 0} fallback={<span class="ph-strip-muted">Providers Hub 暂无积分数据</span>}>
          {items().map((item) => (
            <span class="ph-strip-item" data-active={item.name === PROVIDER_LABEL[active() ?? ""]}>
              <span class="ph-strip-name">{item.name}</span>
              <span class="ph-strip-value">{compact(item.total)}</span>
            </span>
          ))}
        </Show>
      </Show>
    </div>
  )
}

export function registerStatusStrip(ctx: Context) {
  ctx.add(Slot, { at: "window.bottom", order: 100, render: () => <StatusStrip /> })
  if (poller !== undefined) return

  // The plugin RPC is not necessarily ready the instant the window mounts, so
  // retry quickly for the first half minute, then settle onto the slow poll.
  let attempt = 0
  const kick = async () => {
    await read(ctx).catch(() => {})
    attempt++
    if (!loaded() && attempt < 10) {
      kickTimer = setTimeout(() => void kick(), 3000)
    }
  }
  void kick()

  poller = setInterval(() => void read(ctx).catch(() => {}), POLL_MS)
}

let kickTimer: ReturnType<typeof setTimeout> | undefined

export function disposeStatusStrip() {
  if (poller !== undefined) {
    clearInterval(poller)
    poller = undefined
  }
  if (kickTimer !== undefined) {
    clearTimeout(kickTimer)
    kickTimer = undefined
  }
}
