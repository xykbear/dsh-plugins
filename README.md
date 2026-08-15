# dsh-plugins

xykbear 的 DeepSeek Harness 插件集合。

## 结构

```
packages/peak-reminder  模型高峰时段提醒（@xykbear/dsh-peak-reminder）
packages/dsh-plugins    聚合 bundle（@xykbear/dsh-plugins）
```

## 安装

```bash
# 单插件（推荐，零配置）
dsh plugin --profile web add "git+https://github.com/xykbear/dsh-plugins.git#v0.4.0&path:packages/peak-reminder"

# 聚合 bundle 一键安装全部（需 profile 的 pnpm-workspace.yaml 加 blockExoticSubdeps: false）
dsh plugin --profile web add "git+https://github.com/xykbear/dsh-plugins.git#v0.4.0&path:packages/dsh-plugins"
```

两条路径互斥，勿同时安装。

## peak-reminder

- 高峰时段（北京时间，默认 09:00–12:00、14:00–18:00）内新任务先询问是否继续（可切换为仅弹出提醒）。
- 进入高峰时段提醒一次；提供「本时段不再询问/提醒」。
- 配置：`$DSH_HOME/peak-reminder.json`，手动编辑 60 秒内自动生效。
- 状态：`/peak`。

## 开发

新增插件：`packages/<name>/` 建独立包（`package.json` 含 `dsh.bundle` + `cordis.patch.yml` + `lib/index.js`），
聚合包 `cordis.patch.yml` 追加插件行，`dependencies` 加 git 子包 spec。本地验证：
`dsh plugin add "git+file://...&path:..."` 装进临时 profile 后用 `dsh --profile <name> --dump-config` 检查。

## 发布

git tag 固定版本；升级改 tag 并同步聚合包 `dependencies` 引用。纯 GitHub 分发。
