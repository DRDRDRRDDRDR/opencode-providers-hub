# opencode-providers-hub

在 OpenCode V2 里以**兼容方式**运行 DSH 的 providers hub（`dsh-codearts-auth` / `dsh-providers-hub`），
并把 DSH 上已有的账号和凭据全部迁移过来。

Run the DSH providers hub inside OpenCode V2 through a compatibility host, migrate every account and
credential, and expose the hub's model routes as a normal OpenCode provider.

## 它做了什么

1. **迁移数据**：首次加载时，把 `~/.dsh/.credentials.yaml` 和 `~/.dsh/jet-hub/` 复制到
   `~/.config/opencode/providers-hub/`。此后只读写 OpenCode 自己的副本，删掉 DSH 也不影响。
2. **兼容运行**：用一个独立的 cordis 上下文加载真实的 DSH 服务（`dsh-credentials`、
   `dsh-credentials-local`、`dsh-llm`、`dsh-commands`）和 hub 插件本身。账号池、令牌静默续期、
   积分逻辑全部沿用原实现，没有重写。
3. **接入 OpenCode**：hub 会在本机启动一个 OpenAI 兼容网关（默认 `127.0.0.1:18736`）。
   插件按上游渠道把网关模型拆成多个 OpenCode provider（`hub-codearts`、`hub-trae`、`hub-qoder` …），
   模型选择器里就是按提供商分组的样子，和 DSH 原面板一致。迁移时会把网关的「允许局域网访问」
   强制关掉，只监听回环地址。模型清单会缓存到插件存储，OpenCode 启动时先按缓存注册，网关就绪后
   再刷新，所以不会出现「启动后一段时间内没有模型」。
   - 每个模型使用独立的 `family`：选择器按 family 折叠，共用 family 会只剩一行，缺失 family 会整组不显示。
4. **重启友好**：插件重载时新实例复用已在运行的网关，不会抢端口；真正重启服务时随进程回收，
   新进程重新拉起。
5. **管理面板**：设置 → Providers Hub，分「账号 / 积分 / 网关 / 模型 / 识图 / 聚合 / 更多 / 备份」八页。
   账号页按渠道列出账号，支持启用/停用、刷新、测试、删除、浏览器登录新增、重测/重置、排序；积分页显示
   每个账号的余额与套餐到期；网关页可开关网关与局域网访问、复制 API Key；模型页支持逐条与整批
   启停、清除失效；识图页切换视觉模型并启停识图服务；聚合页调整轮换方式与候选；更多页管理自动签到、
   原生搜索、会话余额、入口位置与 Token 用量；备份页导出/导入账号与凭据。面板通过插件 RPC 调用
   hub 自己的 `/api/jet-hub` 管理接口，不依赖 DSH 客户端。
6. **附件**：随宿主一起挂载 `@deepseek-ai/dsh-attachment-local`，图片会落到
   `~/.config/opencode/providers-hub/attachments`，支持图片的模型（网关目录里 `input` 含
   `image` 的那部分）可以直接接收附件；文本模型配合下面的视觉 MCP 使用。

## 安装

```bash
git clone https://github.com/DRDRDRRDDRDR/opencode-providers-hub
cd opencode-providers-hub
bun install
```

在 `~/.config/opencode/opencode.jsonc` 的 `plugins` 里加一行本地路径：

```jsonc
{
  "plugins": [
    "C:/Users/you/opencode-providers-hub"
  ]
}
```

然后 `opencode reload`。首次加载会复制凭据，几秒后模型列表里出现 `Providers Hub`。

## 数据与凭据

| 位置 | 内容 |
| --- | --- |
| `~/.config/opencode/providers-hub/.credentials.yaml` | DSH 凭据仓库（账号 token、API key） |
| `~/.config/opencode/providers-hub/jet-hub/` | 账号池、刷新日志、token 账本、选择偏好 |
| `~/.config/opencode/providers-hub/openai-gateway/api-key` | 本机网关的访问密钥（自动生成） |

迁移只读 DSH 原文件，不修改、不删除。想重新导入时删掉
`~/.config/opencode/providers-hub` 再 reload 即可。

> 这些文件是明文凭据，和 DSH 原来一样。不要把 `~/.config/opencode/providers-hub` 提交到仓库。

## 配置

| 环境变量 | 默认值 | 说明 |
| --- | --- | --- |
| `PROVIDERS_HUB_PORT` | `18736` | 本机网关端口 |

可以在 `opencode.jsonc` 的 `experimental` 或启动脚本里设置。端口被别的程序占用时，日志会出现
`gateway did not become ready`。

## 验证

```bash
opencode models | grep ^hub-      # 按渠道列出的模型
opencode run -m hub-trae/Doubao-Seed-Code "只回复两个字：你好"
```

`scripts/probe.ts` 可以脱离 OpenCode 单独启动 hub，检查 provider 路由数量；
`scripts/probe-sweep.ts` 会逐个渠道发一条最小请求，报告哪些账号还有效。

## 附件与视觉

- **支持图片的模型**（网关 `/v1/models` 里 `input` 含 `image`）可以直接接收 OpenCode 附件。
  插件已挂载 DSH 的附件服务，图片持久化在 `~/.config/opencode/providers-hub/attachments`。
- **纯文本模型**需要一个视觉桥。插件内置并托管 [`luma-mcp`](https://github.com/JochenYang/luma-mcp)
  （MIT），把它的 `custom` provider 指向本机网关，复用 hub 里已有的视觉模型。视觉模型在
  **设置 → Providers Hub → 识图** 里切换，列表来自网关中声明 `image` 输入的模型（当前 233 个），
  切换后 MCP 服务会自动重启。默认 `buddy/glm-5.3-flash`。
  运行需要系统里有 `node`（luma-mcp 的 sharp 依赖不走 Bun）。
  同类方案还有 [`vision-tool`](https://github.com/farhanic017/vision-tool)（GPL-3.0，自带 OpenCode 集成）
  和 [`Qwen-MM-Plugins`](https://github.com/QwenLM/Qwen-MM-Plugins)（Apache-2.0，官方、支持 OpenCode）。

## 验证

```bash
bun run verify     # 原版前端：槽位注册 + 真实 DOM 渲染 + 逐页签点击 + 备份导入链路
bun run scripts/smoke-full.ts     # 只读 RPC 烟测
bun run scripts/smoke.ts          # 可回滚写操作烟测
```

`bun run verify` 会在 happy-dom 里加载 `vendor/jet-hub.js`，对着真实的 hub 渲染整页，
点开每个页签和渠道行，并统计 RPC 失败与渲染错误。最近一次结果：首屏 461 字符、
页签全部切换正常（聚合 +2533 / 网关 +3716 / 用量 +8370）、17 个 RPC、0 失败、0 渲染错误。

`verify-import-ui.ts` 单独覆盖备份导入：定位到设置里的「备份」页，点击「恢复」，
断言宿主的原生文件选择器被调用、文件读回、上游弹出导入对话框。

## 与 DSH 的差异

| 位置 | DSH | 这里 |
| --- | --- | --- |
| 面板 | `settings.section` / 侧栏 | OpenCode 设置页 |
| 额度徽标 | `conversation.input.right` 插槽 | `Slot @ window.bottom` 底部状态条 |
| 原生文件选择 | `<input type="file">.click()` | `ctx.desktop.pick` + `readFile` RPC |
| 样式 token | `--dsw-alias-*` | `hub-theme.ts` 映射到 OpenCode 变量 |

## 已知限制

- **登录方式**：面板目前实现「浏览器登录」这一条链路（`account.create` + `login.poll`，自动打开授权页）。
  少数渠道需要单独输入 API Key、短信验证码或导入本机 cookie（如百智、MonkeyCode、魔搭、超级麦吉），
  这些表单还没搬，先在 DSH 面板完成一次登录即可，迁移后的数据同样可用。
- **账号失效不会自动复活**：DSH 里已经过期的 refresh token（例如 CodeArts 的
  `refresh code has expired`）迁移过来仍然过期，需要在原 hub 面板里重新登录一次。
- **高级页面未搬**：备份/恢复、网络设置、用量账本、模型目录同步等 Jet Hub 子页暂未实现；
  账号池、积分、网关、模型这四块核心能力已可用。
- **没有 Jet Hub 的完整面板**：本插件提供的是自建管理面板，不是原 DSH UI 的逐像素复刻。
- **单一网关**：固定端口（`18736`）。同一台机器多个 OpenCode location 会共享第一个实例的网关；
  每个渠道的 provider ID 固定为 `hub-<渠道>`。
- 依赖 `dsh-codearts-auth@2.21.261109`（与 DSH 上运行版本一致，保证数据格式兼容）。
  上游已改名 `dsh-providers-hub`，后续可按需升级。

## 开发

```bash
bun install
bun run typecheck
bun run build      # 构建设置页 dist/gui-experimental.cjs
```

服务端源码 `src/index.ts`、`src/rpc.ts`；设置页在 `src/gui/`。OpenCode 直接加载服务端
TypeScript，设置页需要先构建。

## License

MIT
