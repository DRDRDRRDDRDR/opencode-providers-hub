import { Model, Plugin, Provider } from "@opencode/plugin"
import { Context } from "@deepseek-ai/cordis"
import Credentials from "@deepseek-ai/dsh-credentials"
import LocalCredentials from "@deepseek-ai/dsh-credentials-local"
import Llm from "@deepseek-ai/dsh-llm"
import Commands from "@deepseek-ai/dsh-commands"
import * as Hub from "dsh-codearts-auth"
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import path from "node:path"
import { ProvidersHubRpc } from "./rpc.ts"

/**
 * opencode-providers-hub
 *
 * Hosts the DSH providers hub (`dsh-codearts-auth`) inside an OpenCode V2
 * plugin:
 *
 *   1. On first run it copies the DSH credential store and Jet Hub state into an
 *      OpenCode-owned directory, so the accounts survive removing DSH.
 *   2. It boots the hub on a private cordis context with the real DSH credential
 *      and LLM services, which also starts the hub's OpenAI-compatible gateway.
 *   3. It registers that gateway as an OpenCode provider, so every route the hub
 *      exposes (codearts, trae, qoder, buddy, ...) shows up in the model list.
 *   4. It captures the hub's `/api/jet-hub` management route and forwards it over
 *      OpenCode RPC, so the settings page can manage accounts without DSH.
 */

const HOME_DIR = path.join(homedir(), ".config", "opencode", "providers-hub")
const DSH_DIR = path.join(homedir(), ".dsh")
const GATEWAY_PORT = process.env.PROVIDERS_HUB_PORT ?? "18736"
const GATEWAY_URL = `http://127.0.0.1:${GATEWAY_PORT}/v1`
const PROVIDER_ID = "providers-hub"
const PACKAGE = "@opencode/ai/providers/openai-compatible"
const HUB_ROUTE = "/api/jet-hub"
const HUB_ENDPOINT = "jet-hub"
const CACHE_KEY = "models.v1"

type WireModel = {
  id: string
  name?: string
  context_window?: number
  input?: string[]
}

type HubRoute = {
  path: string
  methods?: string[]
  fetch(request: Request): Promise<Response>
}

type HubHost = {
  host: Context
  routes: Map<string, HubRoute>
  gatewayKey?: string
}

// Plugin reloads re-import this module, but the server process keeps globals.
// Sharing the host avoids a second listener on the gateway port and keeps the
// captured management route usable after a reload.
const slot = globalThis as unknown as { __providersHub?: HubHost }

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

function migrateHome(log: (message: string) => void) {
  mkdirSync(HOME_DIR, { recursive: true })

  const credentials = path.join(HOME_DIR, ".credentials.yaml")
  const sourceCredentials = path.join(DSH_DIR, ".credentials.yaml")
  if (!existsSync(credentials) && existsSync(sourceCredentials)) {
    copyFileSync(sourceCredentials, credentials)
    log("migrated .credentials.yaml")
  }

  const hubState = path.join(HOME_DIR, "jet-hub")
  const sourceHub = path.join(DSH_DIR, "jet-hub")
  if (!existsSync(hubState) && existsSync(sourceHub)) {
    cpSync(sourceHub, hubState, { recursive: true })
    log("migrated jet-hub state")
  }

  // DSH may have enabled "allow LAN" on its gateway. OpenCode only needs the
  // loopback endpoint, so pin our copy to 127.0.0.1 instead of 0.0.0.0.
  const statePath = path.join(hubState, "state.json")
  if (existsSync(statePath)) {
    try {
      const state = JSON.parse(readFileSync(statePath, "utf8")) as Record<string, unknown>
      if (state.gatewayAllowLan !== false) {
        state.gatewayAllowLan = false
        writeFileSync(statePath, JSON.stringify(state, null, 2))
        log("pinned gateway to loopback")
      }
    } catch (error) {
      log(`could not update gateway state: ${String(error)}`)
    }
  }
}

function readKey(): string | undefined {
  try {
    return readFileSync(path.join(HOME_DIR, "openai-gateway", "api-key"), "utf8").trim()
  } catch {
    return undefined
  }
}

async function fetchModels(key: string): Promise<WireModel[]> {
  const response = await fetch(`${GATEWAY_URL}/models`, {
    headers: { authorization: `Bearer ${key}` },
    signal: AbortSignal.timeout(8000),
  })
  if (!response.ok) throw new Error(`gateway /models returned ${response.status}`)
  const body = (await response.json()) as { data?: WireModel[] }
  return Array.isArray(body.data) ? body.data : []
}

async function callHub(method: string, payload: unknown): Promise<unknown> {
  const route = slot.__providersHub?.routes.get(HUB_ROUTE)
  if (!route) throw new Error("Jet Hub management route is not ready yet.")

  const response = await route.fetch(
    new Request("http://127.0.0.1/api/jet-hub", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        type: "client-request",
        rpcId: `opencode-${Date.now()}`,
        method: HUB_ENDPOINT,
        payload: { method, payload: payload ?? {} },
      }),
    }),
  )
  return response.json()
}

/**
 * Build one model definition per hub route.
 *
 * `Model.Info.default` supplies every required field with neutral values. Do not
 * copy a model from another provider: its `family` would be shared by every
 * route, and the picker groups models by family (one row for the whole hub).
 */
function buildModels(providerID: Provider.ID, wire: WireModel[]): Model.Info[] {
  const used = new Map<string, number>()

  return wire.map((item) => {
    const base = Model.Info.default(providerID, Model.ID.make(item.id))
    const seen = used.get(item.id) ?? 0
    used.set(item.id, seen + 1)

    return {
      ...base,
      name: seen === 0 ? (item.name ?? item.id) : `${item.name ?? item.id} (#${seen + 1})`,
      package: PACKAGE,
      settings: {},
      // The picker groups models by family and drops entries without one.
      // A per-route family keeps every route visible as its own row.
      family: Model.Family.make(item.id),
      capabilities: {
        ...base.capabilities,
        tools: true,
        input: (item.input ?? ["text"]) as never,
        output: ["text"] as never,
      },
      limit: {
        ...base.limit,
        ...(item.context_window ? { context: item.context_window } : {}),
      },
    }
  })
}

export default Plugin.define({
  id: "providers-hub",
  async setup(ctx) {
    const log = (message: string) => console.log(`[providers-hub] ${message}`)

    migrateHome(log)
    process.env.DSH_HOME = HOME_DIR
    process.env.DSH_OPENAI_GATEWAY_PORT = GATEWAY_PORT

    const providerID = Provider.ID.make(PROVIDER_ID)

    // Register from the previous run's inventory immediately, so the model
    // picker is populated from the first render; the live gateway list replaces
    // it as soon as the hub answers.
    const cached = (await ctx.storage.get(CACHE_KEY)) as WireModel[] | undefined
    const source = {
      key: readKey() ?? "",
      wire: Array.isArray(cached) ? cached : ([] as WireModel[]),
    }

    await ctx.provider.transform((editor) => {
      if (source.wire.length === 0) return
      editor.add({
        info: {
          ...Provider.Info.empty(providerID),
          name: "Providers Hub",
          activation: "enabled",
          package: PACKAGE,
          settings: { baseURL: GATEWAY_URL, apiKey: source.key },
        },
        models: buildModels(providerID, source.wire),
      })
    })

    const publish = async (key: string, wire: WireModel[]) => {
      source.key = key
      source.wire = wire
      await ctx.provider.reload()
      await ctx.storage.set(CACHE_KEY, wire)
      log(`registered ${wire.length} models`)
    }

    const startHost = (): HubHost => {
      const host = new Context()
      const routes = new Map<string, HubRoute>()

      host.reflect.provide("connection", {
        fetch: {
          register(route: HubRoute) {
            routes.set(route.path, route)
          },
        },
      })

      host.plugin(LocalCredentials as never, { path: path.join(HOME_DIR, ".credentials.yaml") } as never)
      host.plugin(Credentials as never, {} as never)
      host.plugin(Llm as never, {} as never)
      host.plugin(Commands as never, {} as never)

      const state: HubHost = { host, routes }
      slot.__providersHub = state
      return state
    }

    const mountHub = async () => {
      const existing = slot.__providersHub
      if (existing) {
        try {
          const key = readKey()
          if (key) {
            const models = await fetchModels(key)
            if (models.length > 0) {
              await publish(key, models)
              log("reused the running hub")
              return
            }
          }
        } catch {
          // fall through to a fresh host
        }
      }

      startHost()
      await sleep(1000)
      slot.__providersHub!.host.plugin(Hub as never, {} as never)

      for (let attempt = 0; attempt < 40; attempt++) {
        await sleep(500)
        const key = readKey()
        if (!key) continue
        try {
          const models = await fetchModels(key)
          if (models.length === 0) continue
          slot.__providersHub!.gatewayKey = key
          await publish(key, models)
          return
        } catch {
          // gateway is not listening yet
        }
      }
      log("gateway did not become ready; keeping the cached model list")
    }

    await ctx.rpc.register(ProvidersHubRpc, {
      call: async (raw) => {
        const input = raw as { method: string; payload?: unknown }
        return { result: (await callHub(input.method, input.payload)) as Record<string, unknown> }
      },
    })

    void mountHub().catch((error: unknown) => log(`boot failed: ${String(error)}`))

    return async () => {
      // The hub host owns the gateway and account refreshers. Leaving it alive
      // across plugin reloads lets the next instance reuse it instead of
      // racing the old listener for port 18736; a real restart reclaims it.
    }
  },
})
