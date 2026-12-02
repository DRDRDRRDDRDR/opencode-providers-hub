import { Rpc } from "@opencode/plugin/rpc"

/**
 * RPC surface between the OpenCode window and the hosted DSH providers hub.
 *
 * `call` forwards one Jet Hub management request (the same methods the DSH
 * panel uses: account.*, credits.*, login.*, provider.*, model.*, gateway.*)
 * to the hub's own HTTP handler, which the compatibility host captured at
 * boot. Keeping one generic method means new hub methods need no plugin change.
 */
export const ProvidersHubRpc = Rpc.define({
  id: "providers-hub",
  methods: {
    call: {
      input: {
        type: "object",
        properties: {
          method: { type: "string" },
          payload: { type: "object", additionalProperties: true },
        },
        required: ["method"],
        additionalProperties: false,
      },
      output: {
        type: "object",
        properties: {
          result: { type: "object", additionalProperties: true },
        },
        required: ["result"],
        additionalProperties: true,
      },
    },
  },
  events: {},
})
