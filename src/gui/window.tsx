import { Command, SettingsPage, Style, type Plugin } from "@opencode/plugin/gui"
import type { definition } from "./definition"
import { SettingsView } from "./settings"
import css from "./style.css?inline"

// Runs in every desktop window. Register contributions only; data loads inside
// the view so window startup stays light.
export const setup: Plugin.Setup<typeof definition> = (ctx) => {
  console.log("[providers-hub] gui setup")
  ctx.add(Style, css)

  const open = () => ctx.layout.settings(ctx.id)

  ctx.add(
    Command,
    (): Command => ({
      id: "open",
      title: "Providers Hub",
      group: "Providers Hub",
      section: "general",
      run: open,
    }),
  )

  ctx.add(SettingsPage, {
    id: ctx.id,
    icon: "providers",
    title: "Providers Hub",
    get entries() {
      return [
        { id: "accounts", title: "账号", keywords: "account login provider" },
        { id: "credits", title: "积分", keywords: "credits claim checkin" },
        { id: "gateway", title: "网关", keywords: "gateway openai api key" },
        { id: "models", title: "模型", keywords: "model enable disable" },
        { id: "vision", title: "识图", keywords: "vision image model luma" },
        { id: "aggregate", title: "聚合", keywords: "aggregate expiry rotation" },
        { id: "more", title: "更多", keywords: "checkin ledger native search session balance" },
        { id: "backup", title: "备份", keywords: "backup export import" },
      ]
    },
    render: (input: { target?: string }) => <SettingsView highlight={input.target} />,
  })
}
