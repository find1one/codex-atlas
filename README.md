# Codex Atlas

[GPL-3.0-only](LICENSE) · [商业授权与合作 / Commercial licensing](COMMERCIAL.md)

一个支持 Windows 和 macOS 的非官方桌面工具，把本地 Codex 对话按项目整理成可搜索的目录。左侧查看项目树和目标树，右侧阅读原始回复、表格、代码和数学公式。可从记录跳回 Codex 会话。

## 快速开始

两端都需要 Node.js 24 或更新版本，以及本机已有的 Codex 会话。无需安装 npm 依赖。

### macOS

支持在本机编译，目标系统为 macOS 13 或更新版本。首次编译需要带 Swift 的 Xcode 命令行工具，可运行 `xcode-select --install` 安装。

```sh
git clone https://github.com/find1one/codex-atlas.git
cd codex-atlas
./start.command
```

也可以在访达中双击 `start.command`。首次运行会编译 `dist/Atlas.app`，更新原生窗口代码后再次运行会重新编译。保留整个仓库，也可以直接双击生成的应用。应用会查找 `/opt/homebrew/bin` 和 `/usr/local/bin`。如果通过版本管理器安装 Node.js 或设置了自定义 `CODEX_HOME`，请在对应终端中运行 `./start.command`。

只想在浏览器里查看时可运行 `node server.js --open`，按 Ctrl+C 停止。原生应用需要独占端口 18746，请先关闭手动启动的服务。

### Windows

需要 Windows x64、.NET Framework 4.8、WebView2 Runtime。首次编译需要联网下载固定版本的 WebView2 SDK，构建脚本会核对 SHA-256。

双击 `start.cmd`。首次启动会编译桌面程序，以后可直接打开 `dist/Atlas.exe`。保留整个仓库目录。

### 选择项目

1. 在顶部下拉框选择项目。数字代表匹配的会话数，同名目录显示完整路径。点击 ↻ 重新扫描。切换时无需退出应用，重新打开会回到上次选择的项目。
2. 在“项目设置”里修改名称、目标和自动补审开关。保存后立即生效，已有归类不会被重写。新发现的项目默认关闭自动补审。

### 项目范围与存储

启动时扫描 `CODEX_HOME` 或用户目录下 `.codex` 的 `state_5.sqlite` 会话索引。按 Codex 登记的项目和项目 ID 分组，支持多根目录。通过本机全局状态读取会话归属和侧栏缓存。优先采用会话项目 ID 或显式分配，排除无项目会话、子代理和排除项。仅在缺少归属时，用已登记的最具体根目录匹配，存在歧义时跳过。不会为临时工作目录新建项目。

已关联的 ChatGPT 侧栏项目按标识去重。其余缓存项目单独列出，只能显示本机可读取的 Codex 会话，不下载云端对话。缓存内容和排序可能与应用实时侧栏不同。依赖 Codex 本地存储格式，版本变化可能影响读取。

如需指定数据目录或兼容已有项目，复制 `project.example.json` 为 `project.json`，修改 `home` 和 `root` 的绝对路径，再重启服务。macOS 路径示例为 `/Users/your-name/.codex` 和 `/Users/your-name/Projects/Example`，请保留目录名大小写。主项目按已登记的根目录关联旧版缓存。缺少项目元数据时仅回退到手动配置的主项目。可在 `exclude` 中填写要排除的会话 ID。

主项目保留原有 `outline.json` 和 `.atlas/reviews.json`。升级时保持原 `home`、`root` 和桌面配置目录不变，首次打开主项目时会复制原手动编辑。项目标识与旧缓存的绑定保存在 `.atlas/projects/bindings.json`，配置和审阅缓存存放在 `.atlas/projects/<ID>/`。界面偏好、目标树编辑、归类和进度按项目保存在对应窗口的本地存储中（Windows 使用 WebView2，macOS 使用 WebKit，浏览器另存）。界面保存的设置优先于配置文件默认值。只要 Codex 项目 ID 保持不变，移动目录后仍可沿用同一份缓存。

离开项目后不再调度新批次，已提交的补审会完成并写回原项目。若另一个窗口仍在查看该项目，补审可继续。命令行批量审阅仅面向配置文件指定的主项目。

## 使用

两端桌面窗口均可拖动分隔线、收起目录，点击 × 退出。

**macOS** 默认打开独立窗口，按 ⌘W 或 ⌘Q 退出。在菜单栏选择“窗口 → 跟随 Codex / ChatGPT”可将地图贴在主窗口右侧，空间不足时会尝试左移或缩窄主窗口。仅此功能需要辅助功能权限，首次授权后再次选择该菜单。取消跟随或退出时，若主窗口仍保持自动调整的尺寸和位置，会尝试还原。全屏时暂停调整。

**Windows** 地图优先贴在 Codex 主窗口右侧，找不到时尝试跟随 ChatGPT 主窗口。右侧空间不足时会移动或缩窄宿主，最大化时会改为并排布局。按 Alt+F4 退出。若保持自动布局，退出时会尝试还原宿主窗口。

默认关闭模型补审。没有归类信息的会话可以从“全部对话”和“待归类”查看。要让新回复自动进入目录，可以在目标项目的 AGENTS.md 中约定让助手在回复末尾输出如下格式。

```text
项目记录｜开发 > 全文搜索｜已完成｜支持按关键词查找历史记录｜主线
项目记录｜开发 > 搜索性能｜待优化｜需要测试大规模数据｜留档
```

状态可用已完成、待完成、待优化、已讨论。最后一列选择主线或留档。可在界面内手动编辑目标树，设置保存在本机。

## 隐私和费用

- 地图服务只监听 `127.0.0.1:18746`，没有用户认证。本机其他进程可能读取接口中的对话内容。不要转发该端口。一个服务可切换多个项目。Windows 桌面版和浏览器启动命令可能复用已有服务。macOS 桌面版会启动自己的服务，退出时关闭它。
- 开启 `auto` 需要已登录且在 PATH 中可用的 Codex CLI。开启后历史和新增的未归类对话、上下文及项目目标可能发送至 Codex 服务并消耗额度。直接运行 `node review.js` 也会发起批量审阅，即使自动补审已关闭。
- 不要发布 `project.json`、`.atlas/`、真实项目目录映射或带个人会话的截图。手动修改的 `outline.json` 也可能包含敏感信息。

## 开发

运行 `node projects-test.js` 测试项目发现与隔离。安装 Chrome 后可用 `node projects-ui-test.js` 在临时配置下测试界面切换。运行 `node test.js` 测试临时数据、增量更新、归类和接口。若 Chrome 安装在其他位置，可通过 `CHROME_PATH` 指定可执行文件。

**macOS** 运行 `./build-macos.sh` 重新编译。退出 Atlas 后运行 `./build-macos.sh --test && node macos/test.js`，使用临时数据测试窗口布局计算、服务启动与退出、WebKit 分栏、公式、项目切换和设置。实际窗口跟随需在授权后手动验证，移动和最小化 Codex 窗口，再取消跟随检查还原。

**Windows** 退出桌面应用后运行 `powershell.exe -NoProfile -ExecutionPolicy Bypass -File build.ps1` 重新编译。加 `-Test` 编译 `dist/Smoke.exe`，运行它可用已配置的非空项目测试窗口吸附、分栏和公式渲染。

## 授权

Copyright © 2026 find1one

本项目原创代码采用 [GNU GPL 第 3 版](LICENSE)（GPL-3.0-only），不提供任何担保。遵守 GPL 条款即可商用。如需不同条款，例如将本项目代码集成到闭源产品中分发，可[洽谈单独的付费商业许可](COMMERCIAL.md)。

## 第三方组件

[markdown-it](vendor/markdown-it.LICENSE) 和 [KaTeX](vendor/katex/LICENSE) 保留各自的许可声明。Windows 的 WebView2 SDK 在构建时从 NuGet 下载，适用微软的许可条款。
