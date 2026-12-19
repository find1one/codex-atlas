# Codex Atlas

[GPL-3.0-only](LICENSE) · [商业授权与合作 / Commercial licensing](COMMERCIAL.md)

一个非官方 Windows 桌面工具，把本地 Codex 对话按项目整理成可搜索的目录。左侧查看项目树和目标树，右侧阅读原始回复、表格、代码和数学公式。可从记录跳回 Codex 会话。

## 快速开始

需要 Windows x64、.NET Framework 4.8、WebView2 Runtime、Node.js 24 或更新版本，以及本机已有的 Codex 会话。首次编译需要联网下载固定版本的 WebView2 SDK，构建脚本会核对 SHA-256。

1. 在 PowerShell 中进入仓库目录，运行 `Copy-Item project.example.json project.json`。
2. 编辑 `project.json`。把 `home` 设为包含 `state_5.sqlite` 和 `sessions` 的 Codex 数据目录，把 `root` 设为要浏览的项目绝对路径。Windows 路径可使用正斜杠。只读取工作目录位于该项目或其子目录中的会话。可以在 `exclude` 中填入要排除的会话 ID。
3. 双击 `start.cmd`。首次启动会编译桌面程序，以后也可直接打开 `dist/Atlas.exe`。保留整个仓库目录。修改配置后重启本地服务。

未创建配置时，默认读取 `CODEX_HOME` 或用户目录下的 `.codex`，项目范围默认为本仓库。若地图为空，请检查项目路径、数据库版本和会话的工作目录。工具依赖 Codex 的本地存储格式，版本变化可能导致读取失败。

## 使用

地图优先贴在 Codex 主窗口右侧，找不到时尝试跟随 ChatGPT 主窗口。右侧空间不足时会移动或缩窄宿主，最大化时会改为并排布局。可以拖动分隔线、收起目录，按 Alt+F4 退出。若保持自动布局，退出时会尝试还原宿主窗口。

默认关闭模型补审。没有归类信息的会话可以从“全部对话”和“待归类”查看。要让新回复自动进入目录，可以在目标项目的 AGENTS.md 中约定让助手在回复末尾输出如下格式。

```text
项目记录｜开发 > 全文搜索｜已完成｜支持按关键词查找历史记录｜主线
项目记录｜开发 > 搜索性能｜待优化｜需要测试大规模数据｜留档
```

状态可用已完成、待完成、待优化、已讨论。最后一列选择主线或留档。可在界面内手动编辑目标树，设置保存在本机 WebView2 配置中。

## 隐私和费用

- 地图服务只监听 `127.0.0.1:18746`，没有用户认证。本机其他进程可能读取接口中的对话内容。不要转发该端口。一次只运行一个项目实例，已有服务可能被复用。
- 开启 `auto` 需要已登录且在 PATH 中可用的 Codex CLI。开启后历史和新增的未归类对话、上下文及项目目标可能发送至 Codex 服务并消耗额度。直接运行 `node review.js` 也会发起批量审阅，即使自动补审已关闭。
- 不要发布 `project.json`、`.atlas/`、真实项目目录映射或带个人会话的截图。手动修改的 `outline.json` 也可能包含敏感信息。

## 开发

运行 `node test.js` 测试临时数据、增量更新、归类和接口。退出桌面应用后运行 `powershell.exe -NoProfile -ExecutionPolicy Bypass -File build.ps1` 重新编译。加 `-Test` 编译 `dist/Smoke.exe`，运行它可用已配置的非空项目测试窗口吸附、分栏和公式渲染。

## 授权

Copyright © 2026 find1one

本项目原创代码采用 [GNU GPL 第 3 版](LICENSE)（GPL-3.0-only），不提供任何担保。遵守 GPL 条款即可商用。如需不同条款，例如将本项目代码集成到闭源产品中分发，可[洽谈单独的付费商业许可](COMMERCIAL.md)。

## 第三方组件

[markdown-it](vendor/markdown-it.LICENSE) 和 [KaTeX](vendor/katex/LICENSE) 保留各自的许可声明。WebView2 SDK 在构建时从 NuGet 下载，适用微软的许可条款。
