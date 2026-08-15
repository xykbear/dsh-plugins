# dsh-plugins

xykbear 的 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) 插件集合（monorepo）。

## 结构

```
packages/
├── peak-reminder/     # 模型高峰时段提醒插件（@xykbear/dsh-peak-reminder）
└── dsh-plugins/       # 聚合 bundle（@xykbear/dsh-plugins）：一条命令安装全部插件
```

- 每个插件是独立 npm 包（纯 JS，无运行时依赖）。
- `packages/dsh-plugins` 是聚合 bundle：声明 `dsh.bundle`（`cordis.patch.yml` 列出所有插件行），
  经 `dsh plugin` 安装后自动成为 profile 的 bundle 层。

## 安装

```bash
# 安装全部插件（GitHub 直连，版本固定到 tag）
dsh plugin --profile web add "git+https://github.com/xykbear/dsh-plugins.git#v0.4.0&path:packages/dsh-plugins"
# 重启 DSH 生效
```

`dsh plugin` 是 pnpm 转发器：装包 + 自动 reconcile（聚合 bundle 进入 `dsh.profile.bundles`），
其 `cordis.patch.yml` 的插件行随组合加载。子插件作为聚合包的依赖被安装，无需单独操作。

> `&path:` 为 pnpm 的 git 子目录依赖语法（pnpm ≥ 11），单个 git 依赖即指向 repo 内子包。

## 插件：peak-reminder（模型高峰时段提醒）

- 高峰时段（北京时间，默认 09:00–12:00、14:00–18:00）内提交的新任务先询问是否继续
  （`mode: block`，默认），可切换为仅弹出提醒（`mode: notify`）。
- 进入高峰时段时提醒一次。
- 提供「本时段不再询问/提醒」选项，时段内免打扰。
- 配置保存于 `$DSH_HOME/peak-reminder.json`；每 60 秒重载（手动编辑即生效）。
- 对话语义修改：直接说明（如"把提醒方式改为仅弹出"），由 Agent 编辑配置文件。

查看状态：输入 `/peak`（只读）。

## 开发

新增插件：在 `packages/<name>/` 建独立包（`package.json` + `lib/index.js`，
导出 `{ name, inject, apply }`），并在 `packages/dsh-plugins/cordis.patch.yml` 追加一行
`{ id: <id>, name: '@xykbear/dsh-<name>' }`，同时把该包加入聚合包的 `dependencies`
（git 子目录 spec，随版本 tag 更新）。本地验证：提交 + 打 tag 后用 `dsh plugin add`
`git+file://...&path:` 形式装进临时 profile 检查。

## 注意

- 插件无 `dsh.bundle` 声明：它们由聚合 bundle 的 patch 行加载。单独安装某个插件不会自动成为
  组合层（如需单独安装，需在 profile 的 `cordis.patch.yml` 手动加行）。
- 版本通过 git tag 固定（`#v0.4.0`）；升级改 tag 并更新聚合包 `dependencies` 中的引用。
