# GitLab 本地管理工具

面向内网 GitLab 的 Windows 桌面工具，通过 GitLab REST API v4 完成仓库管理、分支 / Tag 维护、合并请求、代码快照下载与单文件在线编辑。

**核心原则**

- 纯 API 操作，不调用本机 `git`、不读写本地 `.git`、不修改 Git 配置或凭据。
- 使用 Electron 独立打包，不依赖本机浏览器或 WebView2。
- Token 按需求以明文保存在本地 JSON 配置中，界面不展示安全风险提示横幅。

## 功能

| 模块 | 能力 |
| --- | --- |
| 实例管理 | 实例增删改、可达性检测、忽略自签名 SSL、配置导入导出（不含 Token） |
| Token 管理 | 按实例隔离、Token 掩码展示、保存前校验、手动验证 |
| 仓库管理 | 全量同步 / 搜索导入 / 手动新增、星标置顶、元信息刷新、代码快照下载 |
| 分支管理 | 分页拉取、搜索、新建、删除（403 提示受保护分支） |
| Tag 管理 | 搜索、新建、单个 / 批量删除、失败明细汇总 |
| 合并请求 | 创建 MR、直接合并、`checking` 状态轮询、合并失败自动关闭 |
| 单文件编辑 | CodeMirror 6 语法高亮、行号、当前行、括号匹配、Ctrl+F 搜索替换、提交修改 |
| 操作日志 | 自动记录写操作，最多保留 500 条，支持搜索与清空 |

顶部提供实例 / Token / 仓库三级联动下拉框，支持搜索、键盘上下选择与星标仓库置顶。仓库、分支、Tag、Token、实例表格均支持右键快捷菜单。

## 技术栈

- Electron 45 + electron-vite 6 + TypeScript 5.9
- React 19 + Tailwind CSS 3 + Radix UI（shadcn/ui 风格组件）+ lucide-react
- CodeMirror 6（`@uiw/react-codemirror` + 常用语言包，完全离线）
- sonner Toast、zustand 全局状态
- 主进程网络：undici（支持按实例忽略 SSL 证书校验）
- 快照解压：adm-zip（流式下载、剥离顶层目录、防 Zip Slip）
- 打包：electron-builder（Windows portable 单文件 exe）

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
npm run build      # 构建 out/
npm run dist       # 构建并打包 Windows 便携版 exe
npm start          # 预览生产构建
```

打包产物位于 `dist/GitLabTool-<version>-portable.exe`。

> `electron-builder.yml` 中配置了 `signAndEditExecutable: false`，用于在无代码签名 / 无符号链接权限的环境下完成打包；如需图标与版本信息写入，请改为 `signExecutable: false` 并确保具备相应权限。

## 目录结构

```text
gitlab-tool/
├── electron.vite.config.ts
├── electron-builder.yml
├── src/
│   ├── shared/
│   │   └── types.ts                  # 共享数据模型、DTO、IPC 契约
│   ├── main/
│   │   ├── index.ts                  # 窗口创建与主进程入口
│   │   ├── services/
│   │   │   ├── configService.ts      # config.json 原子读写与损坏备份
│   │   │   ├── logService.ts         # logs.json 读写与 500 条裁剪
│   │   │   ├── gitlabClient.ts       # GitLab API v4 封装、分页、错误映射
│   │   │   └── archiveService.ts     # 快照流式下载与安全解压
│   │   └── ipc/
│   │       └── registerHandlers.ts   # 所有 IPC 路由
│   ├── preload/
│   │   └── index.ts                  # contextBridge 暴露 window.api
│   └── renderer/
│       ├── App.tsx                   # 顶部上下文栏 + 左侧导航 + 内容区
│       ├── components/               # 通用组件与 shadcn/ui 风格基础组件
│       ├── pages/                    # 8 个功能页面
│       ├── store/useAppStore.ts      # 全局状态与分支缓存
│       └── lib/                      # 工具函数与 Toast 封装
├── .gitignore
└── README.md
```

## 本地数据

配置目录：`%APPDATA%\GitLabTool\`

- `config.json`：实例、Token、仓库、当前上下文。写入采用临时文件 + rename 的原子方式；解析失败时备份为 `config.json.<timestamp>.bak`。
- `logs.json`：操作日志，倒序保存，超过 500 条截断。

Token 为明文存储（产品需求），请自行控制机器访问权限。

## 使用提示

- 首次使用顺序：实例管理 → Token 管理 → 仓库管理（同步 / 导入）→ 顶部选择上下文。
- 下载快照会解压到指定目录，自动剥离 GitLab 顶层随机目录并跳过 `.git`；失败时清理临时文件，若目标目录已存在会提示可能残留。
- 单文件编辑仅支持不超过 1MB 的文本文件，二进制文件会被拦截。
- MR「直接合并（失败自动关闭）」会轮询 `detailed_merge_status`，合并失败时自动关闭该 MR 并反馈原因。
- 分支 / Tag / MR / 快照 / 单文件编辑的 Ref 输入框均可从远程分支选择，也可直接输入 Tag 或 Commit 哈希。
