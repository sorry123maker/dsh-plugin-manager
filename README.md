# dsh-plugin-manager

三方插件管理中心 —— DeepSeek Harness Web UI 设置里的一个「三方插件管理」页面。

用于管理当前 web profile 中的第三方插件（`dsh.profile.bundles` 里除 `@deepseek-ai/*`
内置 bundle 与自身之外的所有条目）：

- **插件列表**：展示每个三方插件，带启用/关闭开关。
- **应用**：把开关改动写回 profile 的 `cordis.patch.yml` 补丁层（`{ id, disabled: true }`）。
  该文件被 dsh 的 `watchUserPatches` + HMR 热监听，因此「应用」后即热重载生效，无需重启。
- **方案**：把当前启用状态保存为命名方案；支持查看当前方案、切换方案、删除方案。
- **添加插件**：输入包名（如 `dsh-salary-cat`），执行等价于
  `dsh plugin --profile web add <包名>` 的命令；添加后默认启用，**需重启 `dsh web` 才生效**。

## 安装 / Install

```bash
dsh plugin --profile web add dsh-plugin-manager
```

然后重启 `dsh web`（本插件自身也要进 loader 树）。

## 文件布局 / Layout

- `src/index.js` —— Host 半：读取 profile 配置、写回禁用补丁、执行添加、持久化方案，
  并通过 `/plugin-manager/*` 路由暴露 JSON API。
- `src/client.js` —— Client 半：往 `settings.section` 注册「三方插件管理」页面。
- `cordis.patch.yml` —— 本 bundle 的宿主组合补丁（插入 `plugin-manager` 行）。

## 状态落盘位置

- 禁用态：`~/.dsh/profiles/web/cordis.patch.yml`（`{ id: <row-id>, disabled: true }` 条目）。
- 方案：`~/.dsh/profiles/web/.dsh-plugin-manager.json`。

## 已知限制

- 新增插件需要重启 `dsh web` 才会进入 loader 树（本管理器自身同理）。
- 本包不依赖任何第三方 npm 包（只 import `node:` 内置模块）：禁用补丁的读写用文本级处理，
  因此只识别块式 `- id: <row-id>` 紧跟 `disabled: true` 的条目；用户的其它补丁内容（含 `!!js`
  表达式）保持原样不动，但不会自动清理用户手写的、非标准格式的禁用条目。
- 「三方」的判定是启发式的：过滤 `@deepseek-ai/*` 前缀，其余视为第三方。

## License

MIT
