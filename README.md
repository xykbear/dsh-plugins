# dsh-plugins

xykbear 的 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) 插件集合（monorepo）。

## 结构

```
packages/
├── peak-reminder/     # 模型高峰时段提醒插件（@xykbear/dsh-peak-reminder）
└── dsh-plugins/       # 聚合 bundle（@xykbear/dsh-plugins）：一条命令安装全部插件
```

每个插件是独立 npm 包（纯 JS，无运行时依赖），自带 `dsh.bundle` 声明（`cordis.patch.yml` 插件行），
经 `dsh plugin` 安装后自动成为 profile 的 bundle 层。

## 安装

`dsh plugin` 是 pnpm 转发器：装包 + reconcile（声明 `dsh.bundle` 的依赖自动进入 `dsh.profile.bundles`，
其 `cordis.patch.yml` 随组合加载）。git 依赖用 pnpm 的子目录语法 `#<ref>&path:<子包>`（pnpm ≥ 11）。

### 路径一（推荐）：单插件独立安装，零配置

```bash
dsh plugin --profile web add "git+https://github.com/xykbear/dsh-plugins.git#v0.4.0&path:packages/peak-reminder"
```

每个插件一条命令；插件自身声明 `dsh.bundle`，无需任何 profile 额外配置。多插件即多条命令。

### 路径二（可选）：聚合 bundle 一键安装全部

```bash
# 一次性：profile 的 pnpm-workspace.yaml 加入
#   blockExoticSubdeps: false
# （pnpm 默认阻止 git/tarball 依赖出现在子依赖中；聚合包的插件依赖是 git 子包，需放行）
dsh plugin --profile web add "git+https://github.com/xykbear/dsh-plugins.git#v0.4.0&path:packages/dsh-plugins"
```

聚合包声明 `dsh.bundle`，其 `cordis.patch.yml` 列出全部插件行；子插件作为依赖被安装并按其名解析。

> **注意**：路径一与路径二互斥——不要同时安装聚合包与某个单插件（同一插件会以双实例挂载）。

## 插件：peak-reminder（模型高峰时段提醒）

- 高峰时段（北京时间，默认 09:00–12:00、14:00–18:00）内提交的新任务先询问是否继续
  （`mode: block`，默认），可切换为仅弹出提醒（`mode: notify`）。
- 进入高峰时段时提醒一次。
- 提供「本时段不再询问/提醒」选项，时段内免打扰。
- 配置保存于 `$DSH_HOME/peak-reminder.json`；每 60 秒重载（手动编辑即生效）。
- 对话语义修改：直接说明（如"把提醒方式改为仅弹出"），由 Agent 编辑配置文件。

查看状态：输入 `/peak`（只读）。

## 开发

新增插件：在 `packages/<name>/` 建独立包（`package.json` 含 `dsh.bundle` + `cordis.patch.yml` + `lib/index.js`
导出 `{ name, inject, apply }`），并在聚合包 `packages/dsh-plugins/cordis.patch.yml` 追加一行
`{ id: <id>, name: '@xykbear/dsh-<name>' }`，同时把该包加入聚合包 `dependencies`
（git 子目录 spec，随版本 tag 更新）。本地验证：提交 + 打 tag 后，用 `dsh plugin add`
`git+file://...&path:` 形式装进临时 profile，`dsh --profile <name> --dump-config` 检查组合树。

## 发布

- 版本用 git tag 固定（如 `v0.4.0`）；升级改 tag 并同步更新聚合包 `dependencies` 中的引用。
- 纯 GitHub 分发，不涉及 npm registry。
