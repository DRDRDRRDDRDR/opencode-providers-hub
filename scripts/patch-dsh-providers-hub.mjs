#!/usr/bin/env node
/**
 * 幂等补丁：把本地对 `dsh-providers-hub` 的两处修复重新应用到 node_modules。
 *
 * 背景：`dsh-providers-hub` 是 npm 依赖，`lib/` 不在本仓库源码里；上游发版会覆盖。
 * 本脚本在 `postinstall` 跑一次，保证「干净安装」也带上这两处修复：
 *
 * 1. [patch-codearts-transient-ratelimit]  `llm-adapter.js`
 *    CodeArts 的 429 / 「400 + 限流文案」是 TPM/并发瞬时限流，不是「账号封 1 小时」。
 *    原实现走通用 `parseRateLimitError` 的 +1h 兜底，写入假标记，把唯一可用候选锁死，
 *    聚合随即 MISSING_CREDENTIAL，且「清掉即复发」。
 *
 * 2. [patch-merge-v4-1-flash-sg]  `canonical-models.js`
 *    把 workbuddy/buddy 新加坡区的 `deepseek-v4.1-flash-sg` 并入 `deepseek-v4-1-flash`，
 *    使 4.1 的 sg / 1017 / v4.1 在聚合里只剩一条 `aggregate/deepseek-v4-1-flash`。
 *    `-1017` 上游已由 codearts / modelscope 的既有覆盖并入。
 *
 * 幂等：已打过（文件里出现对应标记）就跳过。锚点找不到时**报错退出**，不静默放过。
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const pkgRoot = dirname(here);
const libDir = join(pkgRoot, 'node_modules', 'dsh-providers-hub', 'lib');

if (!existsSync(libDir)) {
  console.log('[patch-dsh-providers-hub] dsh-providers-hub not installed yet; skip.');
  process.exit(0);
}

const results = [];

/* ───────────── 1. codearts 瞬时限流 ───────────── */
{
  const file = join(libDir, 'llm-adapter.js');
  let text = readFileSync(file, 'utf8');
  const MARK = '[patch-codearts-transient-ratelimit]';
  if (text.includes(MARK)) {
    results.push('llm-adapter.js: already patched');
  } else {
    const startMarker = "                if (this.options.accountPool && isRateLimited(errorText, response.status)) {";
    const endMarker = "                if (!isQueueError(response.status, errorText)) {";
    const sc = text.split(startMarker).length - 1;
    const ec = text.split(endMarker).length - 1;
    if (sc !== 1 || ec !== 1) {
      console.error(`[patch-dsh-providers-hub] llm-adapter.js anchors changed (start=${sc}, end=${ec}); refusing to patch.`);
      process.exit(1);
    }
    const startIdx = text.indexOf(startMarker);
    const endIdx = text.indexOf(endMarker);
    if (endIdx <= startIdx) {
      console.error('[patch-dsh-providers-hub] llm-adapter.js anchor order invalid.');
      process.exit(1);
    }
    const block = `                if (this.options.accountPool && isRateLimited(errorText, response.status)) {
                    /**
                     * ${MARK} CodeArts 的 429 与「400 + 限流文案」
                     * 都是**瞬时限流**（TPM 每分钟 token / 账号级并发 / 排队），不是「账号被封 1 小时」。
                     *
                     * 现场（2026-12-05 03:07:51 实测）：aggregate/deepseek-v4-1-flash 的
                     * codearts 候选在请求途中撞 429，通用 parseRateLimitError 走 +1h 兜底
                     * ⇒ 写入 1796414871468（= 失败时刻 + 1h，带毫秒，证明是本地兜底而非服务端时刻）
                     * ⇒ 唯一可用候选被标记锁死 ⇒ 聚合判 MISSING_CREDENTIAL，且「清掉即复发」。
                     *
                     * 本仓 providerRetryPolicy 的注释早已写明「TPM/并发 429 是瞬态，退避后大概率可过」，
                     * 故这里**不得**落 1 小时假标记：
                     *   - 400 排队形态（TM.00001041 / too many requests）⇒ 交给下方排队路径（10s 重试）；
                     *   - 其余 429 ⇒ 按 RATE_LIMIT 交给宿主退避重试 / 聚合切换候选；
                     *   - 服务端**显式**给了重置时刻（仅 JSON msg 字段，目前 codearts 未观察到）才写标记。
                     */
                    const explicitResetMs = (() => {
                        try {
                            JSON.parse(errorText);
                        }
                        catch {
                            return undefined; // 非 JSON（空体 / HTML）不扫裸文本，避免误命中日期
                        }
                        return explicitRateResetAtMs(errorText);
                    })();
                    const isQueue = explicitResetMs === undefined && isQueueError(response.status, errorText);
                    if (!isQueue) {
                        const parsed = explicitResetMs === undefined
                            ? null
                            : { modelId: options.model, resetTimeMs: explicitResetMs };
                        if (parsed) {
                            if (currentAccountId) {
                                await this.options.accountPool.updateModelRateLimit(currentAccountId, parsed.modelId, parsed.resetTimeMs);
                                rateLimitTried.add(currentAccountId);
                            }
                        }
                        else if (currentAccountId) {
                            // 瞬时限流：本轮内先排除该账号，但**不落 1 小时假标记**
                            rateLimitTried.add(currentAccountId);
                        }
                        const next = await this.options.accountPool.getAvailableAccount('codearts', options.model, rateLimitTried);
                        if (next && !rateLimitTried.has(next.entry.id)) {
                            rateLimitTried.add(next.entry.id);
                            credential = next.credential;
                            currentAccountId = next.entry.id;
                            authRefreshed = false; // Reset auth refresh flag for new credential
                            continue; // Retry request with new credential
                        }
                        if (parsed) {
                            throw new LlmError(\`codearts: 模型 \${options.model} 所有账号均受限，请稍后再试\`, 'QUOTA_EXCEEDED');
                        }
                        throw new LlmError(\`codearts: 模型 \${options.model} 触发瞬时限流（TPM/并发），已按可重试处理\`, 'RATE_LIMIT', { status: response.status });
                    }
                    // isQueue ⇒ 不写标记、不换号，继续走到下方排队路径。
                }
`;
    text = text.slice(0, startIdx) + block + text.slice(endIdx);
    writeFileSync(file, text, 'utf8');
    results.push('llm-adapter.js: patched');
  }
}

/* ───────────── 2. 4.1 `-sg` 并入 `deepseek-v4-1-flash` ───────────── */
{
  const file = join(libDir, 'canonical-models.js');
  let text = readFileSync(file, 'utf8');
  const MARK = '[patch-merge-v4-1-flash-sg]';
  if (text.includes(MARK)) {
    results.push('canonical-models.js: already patched');
  } else {
    const anchor = '    codearts: Object.freeze({';
    const ac = text.split(anchor).length - 1;
    if (ac !== 1) {
      console.error(`[patch-dsh-providers-hub] canonical-models.js anchor count=${ac}; refusing to patch.`);
      process.exit(1);
    }
    const insert = `    /**
     * ${MARK} 用户要求把所有 4.1 聚合（sg / 1017 / v4.1）并成一条。
     *
     * \`-1017\` 已由下方 codearts 条目并入 \`deepseek-v4-1-flash\`；
     * 这里补齐另外两条实测仍单列的 4.1 形态：
     *   - workbuddy 新加坡区 \`deepseek-v4.1-flash-sg\`（实测 \`canonicalKeyFor\` 得
     *     \`deepseek-v4-1-flash-sg\`，对应聚合条目 \`aggregate/deepseek-v4-1-flash-sg\`）；
     *   - raccoon 日期快照 \`sn-deepseek-v4-1-flash-1017\`（剥 \`sn-\` 后仍是
     *     \`deepseek-v4-1-flash-1017\`，与 codearts 的 1017 同因）。
     *
     * ⚠️ 与上游注释的取舍不同（上游刻意不并 \`-sg\`，怕 name 通道投票导致静默错配）。
     * 这里是**显式 id 覆盖**：只改聚合归组，候选仍带各自 realId（主区 / 新加坡区各发各的），
     * 不改变单渠道 \`workbuddy/deepseek-v4.1-flash-sg\` 的直连行为。
     */
    workbuddy: Object.freeze({
        'deepseek-v4.1-flash-sg': 'deepseek-v4-1-flash',
    }),
    raccoon: Object.freeze({
        'sn-deepseek-v4-1-flash-1017': 'deepseek-v4-1-flash',
    }),
`;
    text = text.replace(anchor, insert + anchor);
    writeFileSync(file, text, 'utf8');
    results.push('canonical-models.js: patched');
  }
}

console.log('[patch-dsh-providers-hub] ' + results.join(' | '));
