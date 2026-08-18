import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'
import { homedir } from 'node:os'

export const name = 'plugin-manager'

/**
 * 三方插件管理中心（Host 半）。
 *
 * 管理对象是“当前 dsh profile”（本 bundle 所在的 profile）里的第三方插件：
 *   - 列表来源：profile 的 package.json 中 `dsh.profile.bundles`，过滤掉内置
 *     `@deepseek-ai/*` 与自身。
 *   - 启用/禁用：写 profile 的 `cordis.patch.yml` 补丁层的 `{ id, disabled: true }`
 *     条目。该文件被 dsh 的 `watchUserPatches` + HMR 热监听，改动会即时热重载
 *     （Host 条目原地重启，Client 条目从启动图移除），因此“应用”即生效，无需重启。
 *   - 添加：复用当前 harness 自身的 Node 启动参数（`process.execArgv` + 入口）拉起
 *     dsh CLI 执行 `plugin --profile <profile> add <包名>`；新包要重启 `dsh web` 才
 *     进 loader 树。
 *   - 方案：把“启用状态快照”持久化到 profile 目录下的 `.dsh-plugin-manager.json`。
 *
 * 本文件不依赖任何第三方 npm 包（只 import node: 内置模块）：bundle 经 `link:` 安装
 * 时指向无 node_modules 的源码目录，静态 `import 'js-yaml'` 会解析失败。禁用补丁的
 * 读写只用文本处理 —— 只涉及 `- id: <id>\n  disabled: true` 这种极简条目。
 */

/** 内置 bundle 前缀；其余视为第三方。 */
const INBOX_PREFIX = '@deepseek-ai/'
/** 本包名（发布名），用作自我排除的兜底；运行时优先用 ctx.fiber.entry.options.name。 */
const MANAGER_PACKAGE = '@zhuyh-sai7n/dsh-plugin-manager'
/** 路由前缀。 */
const ROUTE_PREFIX = '/plugin-manager'

// ---------------------------------------------------------------------------
// 路径与解析
// ---------------------------------------------------------------------------

/** 当前 profile 目录。优先从 ctx.baseUrl（root Include 锚点）推导，失败回退 $DSH_HOME/profiles/web。 */
function profileDir(ctx) {
  if (ctx.baseUrl !== void 0) {
    try {
      return fileURLToPath(ctx.baseUrl)
    } catch { /* fall through */ }
  }
  const home = process.env.DSH_HOME ?? join(homedir(), '.dsh')
  return join(home, 'profiles', 'web')
}

const patchPath = (ctx) => join(profileDir(ctx), 'cordis.patch.yml')
const packageJsonPath = (ctx) => join(profileDir(ctx), 'package.json')
const statePath = (ctx) => join(profileDir(ctx), '.dsh-plugin-manager.json')

/** 复用当前 harness 自身的 Node 启动参数，得到可复跑的 dsh CLI argv 前缀。 */
function dshLaunchArgv() {
  const entry = process.argv[1]
  if (typeof entry !== 'string' || entry === '') return null
  // process.argv[1] 已被 Node 规范化为绝对路径；process.execArgv 携带 tsx 等启动标志。
  return [process.execPath, ...process.execArgv, entry]
}

// ---------------------------------------------------------------------------
// 数据读取
// ---------------------------------------------------------------------------

/** 读 profile 的 dsh.profile.bundles。 */
function readBundles(ctx) {
  try {
    const pkg = JSON.parse(readFileSync(packageJsonPath(ctx), 'utf8'))
    const bundles = pkg?.dsh?.profile?.bundles
    return Array.isArray(bundles) ? bundles : []
  } catch {
    return []
  }
}

function readPatchText(ctx) {
  const p = patchPath(ctx)
  return existsSync(p) ? readFileSync(p, 'utf8') : '[]\n'
}

/** 当前 cordis.patch.yml 里被禁用的 row id 集合（块式 `- id: X` + `disabled: true`）。 */
function readDisabledIds(ctx) {
  const lines = readPatchText(ctx).split('\n')
  const ids = new Set()
  for (let i = 0; i < lines.length; i += 1) {
    const idMatch = /^[ \t]*-[ \t]+id:[ \t]*['"]?([^'"]+)['"]?[ \t]*$/.exec(lines[i])
    if (idMatch === null) continue
    const next = lines[i + 1]
    if (next !== undefined && /^[ \t]*disabled:[ \t]*true[ \t]*$/.test(next)) {
      ids.add(idMatch[1].trim())
    }
  }
  return ids
}

/** 解析一个 bundle 的 cordis.patch.yml，返回其 insert 行的 id（文本级，best-effort）。 */
function bundleInsertIds(ctx, packageName) {
  const patchFile = bundlePatchFile(ctx, packageName)
  if (patchFile === undefined) return []
  let text
  try {
    text = readFileSync(patchFile, 'utf8')
  } catch {
    return []
  }
  const ids = []
  let currentId = null
  for (const line of text.split('\n')) {
    const idMatch = /^[ \t]*-[ \t]+id:[ \t]*['"]?([^'"]+)['"]?[ \t]*$/.exec(line)
    if (idMatch !== null) {
      currentId = idMatch[1].trim()
      continue
    }
    const nameMatch = /^[ \t]*name:[ \t]*['"]?([^'"]+)['"]?[ \t]*$/.exec(line)
    if (nameMatch !== null && currentId !== null && nameMatch[1].trim() === packageName) {
      ids.push(currentId)
    }
  }
  return ids
}

/** 解析某包 bundle 的 cordis.patch.yml 绝对路径（锚定 profile 目录解析）。 */
function bundlePatchFile(ctx, packageName) {
  try {
    const require = createRequire(join(profileDir(ctx), 'package.json'))
    const pkgPath = require.resolve(`${packageName}/package.json`)
    const manifest = JSON.parse(readFileSync(pkgPath, 'utf8'))
    const rel = manifest?.dsh?.bundle?.patch
    if (typeof rel !== 'string') return undefined
    return join(dirname(pkgPath), rel)
  } catch {
    return undefined
  }
}

/** 某包是否已在当前 loader 树中（区别于仅存在于 bundles/依赖里但未加载）。 */
function isLoaded(ctx, packageName) {
  const loader = ctx.get('loader')
  if (loader === void 0) return false
  for (const entry of loader.entries()) {
    if (entry.options?.name === packageName) return true
  }
  return false
}

/** 某包在 loader 树里的 row id 集合；未加载（刚 add）时从其 bundle patch 推导。 */
function rowIdsFor(ctx, packageName) {
  const ids = new Set()
  const loader = ctx.get('loader')
  if (loader !== void 0) {
    for (const entry of loader.entries()) {
      // 补丁 targeting 的是 plain options.id（entry.id 会带 `include:` 等父组前缀）。
      if (entry.options?.name === packageName) ids.add(entry.options.id)
    }
  }
  if (ids.size === 0) {
    for (const id of bundleInsertIds(ctx, packageName)) ids.add(id)
  }
  return [...ids]
}

/** 第三方插件列表（含启停状态）。 */
function listPlugins(ctx) {
  const selfName = ctx.fiber?.entry?.options?.name ?? MANAGER_PACKAGE
  const bundles = readBundles(ctx)
  const disabledIds = readDisabledIds(ctx)
  return bundles
    .filter((p) => !p.startsWith(INBOX_PREFIX) && p !== selfName)
    .map((pkg) => {
      const ids = rowIdsFor(ctx, pkg)
      const enabled = ids.length === 0 ? true : ids.every((id) => !disabledIds.has(id))
      return { package: pkg, id: ids[0] ?? null, enabled, loaded: isLoaded(ctx, pkg) }
    })
}

// ---------------------------------------------------------------------------
// 方案（state）持久化
// ---------------------------------------------------------------------------

function readState(ctx) {
  try {
    const parsed = JSON.parse(readFileSync(statePath(ctx), 'utf8'))
    return {
      currentScheme: typeof parsed.currentScheme === 'string' ? parsed.currentScheme : null,
      schemes: parsed.schemes !== null && typeof parsed.schemes === 'object' ? parsed.schemes : {},
    }
  } catch {
    return { currentScheme: null, schemes: {} }
  }
}

function writeState(ctx, state) {
  writeFileSync(statePath(ctx), JSON.stringify(state, null, 2) + '\n', 'utf8')
}

// ---------------------------------------------------------------------------
// 写回：应用启用状态（文本级，不用 YAML 库）
// ---------------------------------------------------------------------------

/** 从补丁文本里删除指定 row id 的 `{ id, disabled: true }` 条目（连续两行）。 */
function stripDisableEntries(text, managedIds) {
  const lines = text.split('\n')
  const out = []
  let i = 0
  while (i < lines.length) {
    const idMatch = /^[ \t]*-[ \t]+id:[ \t]*['"]?([^'"]+)['"]?[ \t]*$/.exec(lines[i])
    if (idMatch !== null && managedIds.has(idMatch[1].trim())) {
      const next = lines[i + 1]
      if (next !== undefined && /^[ \t]*disabled:[ \t]*true[ \t]*$/.test(next)) {
        i += 2
        continue
      }
    }
    out.push(lines[i])
    i += 1
  }
  return out.join('\n')
}

/** 把块式条目插入补丁列表：空流式 `[]` 换成块条目，否则追加到末尾。 */
function insertIntoList(text, block) {
  if (block === '') return text
  const empty = /\[\s*\]/.exec(text)
  if (empty !== null) {
    return text.slice(0, empty.index) + '\n' + block + text.slice(empty.index + empty[0].length)
  }
  return text.replace(/[ \t]*$/, '') + '\n' + block
}

/** 确保文档始终是合法的顶层 YAML 数组（无 `[]` 也无块条目时补一个空数组）。 */
function ensureList(text) {
  const hasFlow = /\[\s*\]/.test(text)
  const hasBlock = /^[ \t]*-[ \t]+/m.test(text)
  if (hasFlow || hasBlock) return text.trimEnd() + '\n'
  return text.trimEnd() + '\n[]\n'
}

/**
 * 把期望的启用状态写进 cordis.patch.yml 的补丁层。
 * @param ctx - 插件上下文。
 * @param enabledMap - { 包名: boolean }（覆盖全部第三方插件）。
 * @returns { ok, warnings }。
 */
function applyEnabled(ctx, enabledMap) {
  const managedIds = new Set()
  const toDisable = new Set()
  const unresolved = []
  for (const [pkg, enabled] of Object.entries(enabledMap)) {
    const ids = rowIdsFor(ctx, pkg)
    for (const id of ids) managedIds.add(id)
    if (ids.length === 0) {
      unresolved.push(pkg)
      continue
    }
    if (enabled === false) for (const id of ids) toDisable.add(id)
  }

  let text = readPatchText(ctx)
  text = stripDisableEntries(text, managedIds)
  if (toDisable.size > 0) {
    const block = [...toDisable].sort().map((id) => `- id: ${id}\n  disabled: true`).join('\n')
    text = insertIntoList(text, block)
  }
  text = ensureList(text)
  writeFileSync(patchPath(ctx), text, 'utf8')
  return { ok: true, warnings: unresolved }
}

// ---------------------------------------------------------------------------
// 添加插件
// ---------------------------------------------------------------------------

async function addPlugin(ctx, packageName) {
  const launch = dshLaunchArgv()
  if (launch === null) return { ok: false, error: '无法确定 dsh CLI 启动方式，无法执行添加。' }
  const profile = basename(profileDir(ctx))
  const home = process.env.DSH_HOME ?? join(homedir(), '.dsh')

  let handle
  try {
    handle = ctx.subprocess.spawn({
      argv: [...launch, 'plugin', '--profile', profile, 'add', packageName],
      cwd: process.cwd(),
      stdio: {
        stdin: 'ignore',
        stdout: { maxBytes: 1024 * 1024 },
        stderr: { maxBytes: 1024 * 1024 },
      },
      graceMs: 300000,
      env: { DSH_HOME: home },
    })
  } catch (err) {
    return { ok: false, error: `启动添加进程失败：${String(err?.message ?? err)}` }
  }

  let outcome
  try {
    outcome = await handle.done
  } catch (err) {
    return { ok: false, error: `添加进程异常：${String(err?.message ?? err)}` }
  }

  const stdout = handle.collected.stdout ? handle.collected.stdout.readFrom(0).text : ''
  const stderr = handle.collected.stderr ? handle.collected.stderr.readFrom(0).text : ''
  if (outcome.exitCode === 0) {
    return { ok: true, output: stdout }
  }
  return { ok: false, error: `添加失败（exit ${String(outcome.exitCode)}）`, output: `${stdout}\n${stderr}`.trim() }
}

// ---------------------------------------------------------------------------
// HTTP 辅助
// ---------------------------------------------------------------------------

function sendJson(res, code, obj) {
  const body = JSON.stringify(obj)
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': String(Buffer.byteLength(body)),
    'Cache-Control': 'no-cache',
  })
  res.end(body)
}

async function readJsonBody(req) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    chunks.push(chunk)
    size += chunk.length
    if (size > 1024 * 1024) throw new Error('请求体过大')
  }
  const text = Buffer.concat(chunks).toString('utf8')
  if (text.trim() === '') return {}
  try {
    const parsed = JSON.parse(text)
    return parsed !== null && typeof parsed === 'object' ? parsed : {}
  } catch {
    throw new Error('请求体不是合法 JSON')
  }
}

// ---------------------------------------------------------------------------
// 处理器
// ---------------------------------------------------------------------------

async function handleState(ctx, _req, res) {
  const state = readState(ctx)
  sendJson(res, 200, {
    ok: true,
    plugins: listPlugins(ctx),
    currentScheme: state.currentScheme,
    schemes: state.schemes,
  })
}

async function handleApply(ctx, req, res) {
  const body = await readJsonBody(req)
  const enabled = body?.enabled
  if (enabled === null || typeof enabled !== 'object') {
    sendJson(res, 400, { ok: false, error: '缺少 enabled 映射' })
    return
  }
  const result = applyEnabled(ctx, enabled)
  const warnings = result.warnings ?? []
  sendJson(res, 200, {
    ok: true,
    applied: true,
    warning: warnings.length > 0
      ? `以下包未能解析 row id，未写入禁用：${warnings.join(', ')}（可能尚未加载，重启后再试）`
      : null,
  })
}

async function handleAdd(ctx, req, res) {
  const body = await readJsonBody(req)
  const packageName = typeof body?.package === 'string' ? body.package.trim() : ''
  if (packageName === '') {
    sendJson(res, 400, { ok: false, error: '请输入包名' })
    return
  }
  const result = await addPlugin(ctx, packageName)
  sendJson(res, result.ok ? 200 : 500, result)
}

async function handleSchemeSave(ctx, req, res) {
  const body = await readJsonBody(req)
  const name = typeof body?.name === 'string' ? body.name.trim() : ''
  const enabled = body?.enabled
  if (name === '' || enabled === null || typeof enabled !== 'object') {
    sendJson(res, 400, { ok: false, error: '需要方案名与 enabled 映射' })
    return
  }
  const state = readState(ctx)
  state.schemes[name] = enabled
  writeState(ctx, state)
  sendJson(res, 200, { ok: true, name, currentScheme: state.currentScheme, schemes: state.schemes })
}

async function handleSchemeSwitch(ctx, req, res) {
  const body = await readJsonBody(req)
  const name = typeof body?.name === 'string' ? body.name.trim() : ''
  if (name === '') {
    sendJson(res, 400, { ok: false, error: '缺少方案名' })
    return
  }
  const state = readState(ctx)
  const scheme = state.schemes[name]
  if (scheme === undefined) {
    sendJson(res, 404, { ok: false, error: `方案不存在：${name}` })
    return
  }
  // 方案里没有的新插件默认启用（“添加后默认启用”）。
  const enabledMap = {}
  for (const plugin of listPlugins(ctx)) enabledMap[plugin.package] = scheme[plugin.package] === false ? false : true
  const result = applyEnabled(ctx, enabledMap)
  if (!result.ok) {
    sendJson(res, 500, result)
    return
  }
  state.currentScheme = name
  writeState(ctx, state)
  sendJson(res, 200, { ok: true, currentScheme: name, plugins: listPlugins(ctx) })
}

async function handleSchemeDelete(ctx, req, res) {
  const body = await readJsonBody(req)
  const name = typeof body?.name === 'string' ? body.name.trim() : ''
  if (name === '') {
    sendJson(res, 400, { ok: false, error: '缺少方案名' })
    return
  }
  const state = readState(ctx)
  if (state.schemes[name] === undefined) {
    sendJson(res, 404, { ok: false, error: `方案不存在：${name}` })
    return
  }
  delete state.schemes[name]
  if (state.currentScheme === name) state.currentScheme = null
  writeState(ctx, state)
  sendJson(res, 200, { ok: true, currentScheme: state.currentScheme, schemes: state.schemes })
}

// ---------------------------------------------------------------------------
// apply
// ---------------------------------------------------------------------------

export function apply(ctx) {
  const routes = [
    { method: 'GET', path: '/state', handler: handleState },
    { method: 'POST', path: '/apply', handler: handleApply },
    { method: 'POST', path: '/add', handler: handleAdd },
    { method: 'POST', path: '/scheme/save', handler: handleSchemeSave },
    { method: 'POST', path: '/scheme/switch', handler: handleSchemeSwitch },
    { method: 'POST', path: '/scheme/delete', handler: handleSchemeDelete },
  ]

  ctx.effect(() => ctx.webServer.register({
    kind: 'prefix',
    path: ROUTE_PREFIX,
    handler: async (req, res) => {
      try {
        const pathname = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname)
        const sub = pathname.slice(ROUTE_PREFIX.length)
        const route = routes.find((r) => r.method === (req.method ?? 'GET') && r.path === sub)
        if (route === undefined) {
          sendJson(res, 404, { ok: false, error: `未知端点：${pathname}` })
          return
        }
        await route.handler(ctx, req, res)
      } catch (err) {
        sendJson(res, 500, { ok: false, error: String(err?.message ?? err) })
      }
    },
  }))
}
