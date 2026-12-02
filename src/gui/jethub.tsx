import * as React from "react"
import * as ReactDOM from "react-dom"
import { createRoot, type Root } from "react-dom/client"
import vendor from "../../vendor/jet-hub.js?raw"
import * as primitives from "./primitives.ts"
import { installFilePicker } from "./jethub-install.ts"

/**
 * Compatibility host for the vendored Jet Hub client.
 *
 * The vendored file is the real `lib/client/jet-hub.js` from dsh-codearts-auth.
 * It is not reimplemented here, only loaded: this module supplies the DSH
 * client runtime surface it expects (`window.__ModuleLoader__`, `ctx.slots`,
 * `ctx.connection.rpc.call`, plus a few optional services) and renders the slot
 * the upstream client already registers:
 *
 *   slot `main`, key `jet-hub` -> JetHubMainPanel -> JetHubPage
 *
 * Every page, dialog, login form and RPC call therefore comes from the original
 * implementation.
 */

type SlotRegistration = {
  name: string
  key?: string
  id?: string
  order?: number
  label?: () => string
  inject?: () => Record<string, unknown>
  component: React.ComponentType<Record<string, unknown>>
}

type HubModule = {
  name?: string
  inject?: string[]
  apply?: (ctx: unknown) => void
}

const registrations: SlotRegistration[] = []
let applied = false

const externals: Record<string, unknown> = {
  react: React,
  "react-dom": ReactDOM,
  "@deepseek-ai/dsh-client-ui-primitives": primitives,
}

function loadVendor(): HubModule {
  const target = globalThis as unknown as {
    window?: unknown
    __ModuleLoader__?: {
      load: (entry: { id: string; factory: (require: (id: string) => unknown) => HubModule }) => void
    }
  }

  // The bundle is written for a browser window and touches `window` at load.
  if (target.window === undefined) target.window = target
  const previous = target.__ModuleLoader__
  let loaded: HubModule | undefined

  target.__ModuleLoader__ = {
    load(entry) {
      loaded = entry.factory((id) => {
        const value = externals[id]
        if (value === undefined) throw new Error(`vendored Jet Hub client requested unknown module: ${id}`)
        return value
      })
    },
  }

  try {
    new Function(vendor)()
  } finally {
    if (previous === undefined) delete target.__ModuleLoader__
    else target.__ModuleLoader__ = previous
  }

  if (!loaded) throw new Error("vendored Jet Hub client did not register")
  return loaded
}

function createContext(rpcCall: (method: string, payload: unknown, signal?: unknown) => Promise<unknown>) {
  const noop = () => {}

  const slots = {
    register(options: Omit<SlotRegistration, "component">, component: SlotRegistration["component"]) {
      registrations.push({ ...options, component })
      return noop
    },
    inject(_name: string, callback: () => unknown) {
      callback()
      return noop
    },
  }

  const connection = {
    rpc: {
      call(_mount: string, _endpoint: string, body: { method: string; payload: unknown }, signal?: unknown) {
        return rpcCall(body.method, body.payload, signal)
      },
    },
    fetch: { register: noop },
  }

  return {
    slots,
    connection,
    effect(fn: () => unknown) {
      fn()
      return noop
    },
    inject(_deps: string[], callback: (scope: Record<string, unknown>) => unknown) {
      callback({})
      return noop
    },
    get() {
      return undefined
    },
    modelDirectories: {
      directoryFor() {
        return { store: { getSnapshot: () => ({ current: null }) }, load: async () => {} }
      },
    },
    sessions: {},
    remote: {},
    logger: { info: noop, warn: noop, error: noop },
  }
}

function bootstrap(rpcCall: (method: string, payload: unknown, signal?: unknown) => Promise<unknown>) {
  if (!applied) {
    const module = loadVendor()
    module.apply?.(createContext(rpcCall))
    applied = true
  }

  return (
    registrations.find((entry) => entry.name === "main" && entry.key === "jet-hub") ??
    registrations.find((entry) => entry.name === "settings.section")
  )
}

export function mountJetHub(
  element: HTMLElement,
  rpc: (method: string, payload: unknown) => Promise<unknown>,
  picker?: { pick(options?: { extensions?: readonly string[]; title?: string }): Promise<readonly string[]> },
  readText?: (path: string) => Promise<string>,
) {
  let root: Root | undefined
  let uninstall = () => {}

  try {
    const entry = bootstrap(rpc)
    if (!entry) {
      element.textContent = "Jet Hub client registered no usable slot."
      return () => {}
    }

    root = createRoot(element)
    root.render(React.createElement(entry.component, entry.inject?.() ?? {}))
    uninstall = installCompat()
    if (picker && readText) uninstall = chainUninstall(uninstall, installFilePicker(picker, readText))
    console.log(`[providers-hub] Jet Hub mounted (${registrations.length} slots)`)
  } catch (error) {
    console.error("[providers-hub] Jet Hub mount failed", error)
    element.textContent = `Jet Hub 加载失败：${error instanceof Error ? error.message : String(error)}`
    return () => {}
  }

  return () => {
    uninstall()
    root?.unmount()
    root = undefined
  }
}

function chainUninstall(a: () => void, b: () => void): () => void {
  return () => {
    a()
    b()
  }
}

/**
 * The upstream page expects a few window-level helpers the OpenCode renderer
 * does not provide. They are additive and removed on unmount.
 */
function installCompat(): () => void {
  const w = window as unknown as Record<string, unknown>
  const patched: string[] = []

  if (typeof w.matchMedia !== "function") {
    w.matchMedia = () => ({
      matches: false,
      media: "",
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {},
      dispatchEvent: () => false,
    })
    patched.push("matchMedia")
  }

  return () => {
    for (const key of patched) delete w[key]
  }
}
