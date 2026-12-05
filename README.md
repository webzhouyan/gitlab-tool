# Git Tool

面向内网 Git 服务的 Windows 桌面工具。基于**原生 Git Smart HTTP 协议**完成仓库浏览、分支 / Tag 维护、分支合并、代码快照下载与单文件在线编辑，兼容 GitLab、Gitee、Gitea、GitHub 等标准 Git HTTP 服务。

**核心原则**

- 全程通过 `isomorphic-git` + 自定义 HTTP 适配器访问远程仓库，不调用本机 `git`，不读写本机 `~/.gitconfig` 或系统凭据管理器。
- 鉴权统一使用 `Authorization: Basic base64(username:token)`，绝不把 Token 拼接到 URL。
- 仓库与凭据完全解耦：服务器设置、凭据、仓库各自独立配置，顶部全局切换当前凭据与当前仓库。
- Token 按需求以明文保存在本地 JSON 配置中，界面不展示安全风险提示横幅。
- 绿色免安装文件夹版本，不依赖浏览器或 WebView2。

## 功能

| 模块 | 能力 |
| --- | --- |
| 分支管理 | 读取远程分支 0 下载秒开，仅展示名称与最新 Hash；默认分支置顶，支持名称升序 / 降序切换；新建 / 删除分支；按需查看提交记录（共享裸库 fetch，默认 10 条、可加载到 100 条）；本地保护分支二次确认 |
| Tag 管理 | 读取远程 Tag 0 下载秒开，支持名称升序 / 降序切换；新建、单个删除、多选批量删除与失败明细汇总；按需查看提交记录 |
| 分支合并 | 原生 `merge + push` 替代合并请求；目标分支命中本地保护规则时需手动输入完整分支名确认；冲突或服务端拒绝返回明确提示 |
| 单文件编辑 | 复用本地工作区，切换文件毫秒级打开；左侧文件树 + CodeMirror 6 语法高亮；右键新建文件 / 上传替换 / 删除文件；提交前 Diff 预览（绿增红删、带行号）；未保存修改切换拦截 |
| 仓库管理 | 新增 / 编辑仓库、批量导入 URL 清单（支持服务器地址补全相对路径）、星标置顶、代码快照下载（实时进度、可取消）、连接诊断、导入 / 导出脱敏配置 |
| 凭据与服务器 | 全局服务器地址、忽略 SSL、本地重要分支保护规则；多权限凭据（只读 / 开发 / 发版）增删改查、快捷诊断连接、清理 Commit 缓存 |
| 操作日志 | 自动记录写操作，最多保留 500 条，支持搜索与清空 |

顶部提供「当前凭据」与「当前仓库」两个可搜索下拉框，凭据带彩色角色徽章（只读-灰、开发-蓝、发版-橙红）。当选择只读凭据时，全局禁用新建 / 删除 / 合并 / 文件提交等写操作。

## 技术栈

- Electron 45 + electron-vite 6 + TypeScript 5.9
- React 19 + Tailwind CSS 3 + Radix UI（shadcn/ui 风格组件）+ lucide-react
- CodeMirror 6（`@uiw/react-codemirror` + 常用语言包，完全离线）
- `isomorphic-git`：原生 Git 协议实现（clone / fetch / push / merge / log / listServerRefs），「查看提交」使用单仓库共享裸库按需 fetch，不检出任何工作区文件
- `undici`：HTTP 客户端，支持自签名 SSL 忽略、手动重定向与 `AbortSignal` 取消
- `diff`：提交前文本对比预览
- zustand 全局状态、sonner Toast
- 打包：electron-builder（Windows 绿色免安装目录）

## 环境要求

- Windows 10 / 11
- Node.js >= 22.12（开发与构建）
- npm 10+

## 快速开始

```bash
npm install
npm run dev
```

> 内网环境下载 Electron 较慢时，可先设置镜像：
>
> ```powershell
> $env:ELECTRON_MIRROR="https://npmmirror.com/mirrors/electron/"
> npm install
> ```

## 常用命令

```bash
npm run dev        # 开发模式
npm run typecheck  # 主进程 + 渲染进程 TypeScript 检查
npm run build      # 构建到 out/
npm run dist       # 构建并打包 Windows 绿色文件夹
npm start          # 预览生产构建
```

打包产物：

- `dist/win-unpacked/`：可直接运行的绿色免安装目录
- `dist/win-unpacked/Git Tool.exe`：主程序（产品名 `Git Tool`）

> `electron-builder.yml` 已将 `win.target` 设为 `dir`，避免 portable 每次启动自解压导致冷启动慢；同时通过 `electronLanguages` 仅保留 `zh-CN`、`en-US` 语言包。`signExecutable: false` 用于无代码签名环境完成打包。

## 目录结构

```text
gitlab-tool/
├── electron.vite.config.ts
├── electron-builder.yml
├── src/
│   ├── shared/
│   │   └── types.ts                        # 共享数据模型、DTO、IPC 契约
│   ├── main/
│   │   ├── index.ts                        # 主进程入口、启动/退出临时目录清理
│   │   ├── services/
│   │   │   ├── configService.ts            # config.json 原子读写、导入导出脱敏
│   │   │   ├── logService.ts               # logs.json 读写与 500 条裁剪
│   │   │   ├── commitCacheService.ts       # 按 repoUrl::sha 缓存已拉取的提交记录
│   │   │   ├── gitHttpAdapter.ts           # Basic 鉴权、重定向、SSL、诊断
│   │   │   ├── gitService.ts               # 原生 Git 操作与文件编辑工作区
│   │   │   ├── workdirManager.ts           # 临时目录、共享裸库与仓库级互斥锁
│   │   │   └── progressService.ts          # 任务进度推送
│   │   └── ipc/
│   │       └── registerHandlers.ts         # 所有 IPC 路由
│   ├── preload/
│   │   └── index.ts                        # contextBridge 暴露 window.api
│   └── renderer/
│       ├── App.tsx                         # 顶部上下文栏 + 左侧导航 + 懒加载页面
│       ├── components/                     # 通用组件与 shadcn/ui 风格基础组件
│       ├── pages/                          # 7 个功能页面
│       ├── store/useAppStore.ts            # 全局状态、Ref 缓存与后台补全
│       └── lib/                            # 工具函数与 Toast 封装
├── .gitignore
└── README.md
```

## 本地数据

配置目录：`%APPDATA%\GitLabTool\`（目录名沿用历史命名，以兼容已有配置）

- `config.json`：服务器设置、凭据、仓库、当前凭据 / 仓库。写入采用临时文件 + rename 的原子方式；解析失败时备份为 `config.json.<timestamp>.bak`。
- `logs.json`：操作日志，倒序保存，超过 500 条截断。
- `commit-cache.json`：按 `repoUrl::sha` 缓存已拉取的提交记录及深度，可用于「查看提交」秒开；可在「凭据与服务器」页手动清理。

临时工作区：`%TEMP%\git-tool-work\`

- 应用启动时自动清理上次异常退出的残留目录；正常退出时同步清理。
- 单文件编辑按 `仓库地址 + 分支` 复用工作区，只有切换分支、切换仓库或点击刷新时才会重新浅克隆。
- 「查看提交」使用按 `repoUrl` 哈希命名的共享裸库（`bare-*`），只 fetch 对象、不检出代码文件，同一仓库的多次查询共享对象包；「清理缓存」会同时删除 `commit-cache.json` 与全部 `bare-*` 目录。

Token 为明文存储（产品需求），请自行控制机器访问权限，并优先通过 HTTPS 访问远程仓库。

## 使用提示

1. 首次使用：在「凭据与服务器」添加凭据（含用户名、Token、Commit Author），在「仓库管理」新增或批量导入仓库，然后顶部选择当前凭据与当前仓库。
2. 分支 / Tag 列表只读取远程引用，0 下载秒开；默认分支始终置顶，其余按名称降序排列，可切换为升序。点击「查看提交」才会按需在共享裸库中 fetch 最近提交，且同一 `仓库 + 最新 SHA` 的结果会命中缓存直接秒开。
3. 删除命中本地保护规则的仓库分支、或向其执行合并时，需要手动输入完整分支名确认。保护规则支持 `*` 通配符，默认 `master, main, release/*`。
4. 下载代码快照要求目标目录为空，浅克隆完成后会删除 `.git`，得到纯代码文件；失败或取消会自动清理半成品。
5. 单文件编辑读取限制 1 MB，上传替换限制 5 MB；二进制文件（含 `\0`）会被拦截。
6. 合并发生冲突或推送被服务端拒绝时，操作会中止且不污染本地工作区；提示可根据原因调整权限或先刷新文件树。
7. 「诊断连接」会请求 `GET {repoUrl}/info/refs?service=git-upload-pack`，展示最终 URL、重定向链路、HTTP 状态码与耗时；401 / 403 / 404 / 504 会给出中文排查建议。
8. 导出配置仅包含服务器设置与仓库列表（移除本地快照路径），不包含任何凭据或 Token；导入时按仓库地址去重。

## 常见问题

- **401 / 403**：检查用户名与 Token 是否匹配（GitLab 通常填 `oauth2`），以及 Token 是否具备目标仓库读写权限。
- **404**：确认仓库地址完整（通常以 `.git` 结尾）且当前账号有访问权限。
- **504 / 网关超时**：检查内网 Git 网关、反向代理与网络连通性；大仓库建议优先使用分支级浅克隆操作。
- **自签名证书报错**：在「凭据与服务器」开启「忽略 SSL 证书错误」，该设置全局生效。
