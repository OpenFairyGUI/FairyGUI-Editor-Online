# 部署、配置、Spine 边界与验证指南

本文汇总 FairyGUI Editor Online 的静态部署缓存机制、构建与脚本环境变量、Spine 按需运行时边界，以及 CI 与本地回归验证体系。

## 1. 静态资产版本哈希与部署缓存策略

为防止前端发版后浏览器命中旧的引擎脚本、壳 UI 包或运行时 bundle 导致花屏或契约错配，构建链路在 `vite.config.ts` 与 `src/editor/services/RuntimeAssetUrls.ts` 中实现了全量静态资产版本化：

1. `vite.config.ts` 在构建期递归扫描 `assets/` 下所有运行时静态文件（自动排除 `.meta`/`.map`/`.d.ts` 与系统隐藏文件），计算每份文件的 SHA-256 前 12 位并注入 `__FAIRYGUI_RUNTIME_ASSET_VERSIONS__`。
2. `versionIndexHtmlPublicAssets` 插件自动为 `vite-dist/index.html` 中引用的 `laya/laya.core.js`、`laya/laya.webgl_2D.js`、`fairygui/fairygui.js` 附加 `?v=<hash>`。
3. 运行时入口 `src/Main.ts` 在加载任何 FairyGUI 包前调用 `installRuntimeAssetUrlFormatter()`，通过 `Laya.URL.customFormat` 自动为 `Basic`/`Builder`、静态 `authoring-runtime`、`rawinflate.min.js`、按需加载的 Spine 脚本及 `openfairygui-backend-browser.js` 附加对应 `?v=<hash>`。

### 生产静态托管 `Cache-Control` 策略（已内置 `assets/_headers`）

仓库已提供 [assets/_headers](../assets/_headers)（构建后自动复制到 `vite-dist/_headers` 供 Cloudflare Pages 生效，且已从 `__FAIRYGUI_RUNTIME_ASSET_VERSIONS__` 中排除并纳入 `verify-build-hygiene.mjs` 校验）：

| 路径模式 | `Cache-Control` | 说明 |
| --- | --- | --- |
| `/`、`/index.html` | `no-cache` | 保证客户端始终通过 ETag 校验获取最新 chunk 与资产哈希清单 |
| `/sw.js`、`/manifest.webmanifest` | `no-cache` | 保证 PWA Service Worker 与清单变更可及时被浏览器探测更新 |
| `/assets/*`（Vite 带哈希 chunk） | `public, max-age=31536000, immutable` | 文件名含内容哈希 |
| `/laya/*`、`/fairygui/*`、`/resources/*` | `public, max-age=31536000, immutable` | 所有运行时请求均由构建插件或 `Laya.URL.customFormat` 附加 `?v=<12位sha256>` |
| `/resources/editor/runtime/image-validation-worker.js` | `! Cache-Control` + `no-cache` | 由 `openfairygui-backend-browser.js` 经相对路径加载、不携带 `?v=`，单独分离前置规则并关闭长缓存以防升级滞后 |
| `/resources/editor/icons/*` | `! Cache-Control` + `public, max-age=86400` | 供 `manifest.webmanifest` 无查询串引用，避免图标更新被 1 年 immutable 锁死 |

### PWA 离线缓存与安全更新机制

生产构建由 `vite.config.ts` 的 `generate-pwa-service-worker` 插件零依赖生成 `vite-dist/sw.js`，配合 [assets/manifest.webmanifest](../assets/manifest.webmanifest)、多尺寸图标（可由 `node scripts/generate-pwa-icons.mjs` 从 `assets/resources/editor/editor-icon.svg` 重建）与 `src/editor/runtime/PwaManager.ts` 提供标准跨浏览器 PWA 安装与离线能力：

- **分层缓存策略**：安装阶段仅预缓存核心壳页面（`./`）、Vite 哈希 JS chunk、基础引擎/壳 UI 与 OpenFairyGUI 浏览器运行时；按需 Spine 脚本、5.3 MB `uam-baseline.json` 与 `authoring-runtime/*` 不在安装期预下载，仅在首次实际访问时按 `?v=<hash>` 进入运行时缓存并在后续升级时自动回收旧版本。
- **请求隔离边界**：`sw.js` 严格跳过非 `GET`/`HEAD`、非 `http(s)`（`blob:`/`data:`）与跨源请求（`?asset=` 远程工程导入），仅对已缓存的同源版本化资产响应离线 `HEAD` 探测并开启 `ignoreVary: true` 以兼容 CORS ES Module 脚本。
- **非破坏式更新**：`sw.js` 不在 `install` 阶段静默 `skipWaiting()`；新版本就绪后仅在状态栏提示并在“帮助”菜单提供“应用新版本并重新加载”，存在未保存修改（`dirty`）时阻断切换，防止丢失用户编辑。
- **开发态隔离**：`PwaManager` 仅在生产构建（`__FAIRYGUI_PWA_ENABLED__`，由 `vite.config.ts` 按 `command === "build"` 静态注入）与安全上下文下注册 `./sw.js`，不影响 `npm run dev` 热重载。

> 注意：`vite-dist/` 是唯一 Web 构建输出目录，切勿手工修改。编辑器壳 UI 开启 `compressDesc=true`，因此静态站点必须一并托管 `fairygui/rawinflate.min.js`（否则 `fgui.UIPackage.loadPackage` 会报 `Zlib is not defined`）。

## 2. 环境变量参考

| 环境变量 | 生效阶段 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `VITE_TRUSTED_ASSET_ORIGINS` | Vite 构建 / 开发 | 空 | 远程 URL 导入免确认白名单，多个完整 `http(s)` origin 用空白、逗号或分号分隔；**禁止通配符 `*`**，禁止内嵌账号密码（详见 [远程 URL 加载工程](./remote-url-import.md)） |
| `FAIRYGUI_AUTHORING_PROJECT` | Node 维护 / 验证脚本 | `samples/FairyGUI-layabox/demo/UIProject/FairyGUI-layabox-demo.fairy` | 覆盖快照生成与回归测试使用的 `.fairy` 工程路径 |
| `OPENFAIRYGUI_MODULE_ROOT` | Node 维护 / 验证脚本 | `node_modules/@openfairygui` | 临时指向本地 OpenFairyGUI 源码仓的 `packages/` 目录进行联调（正式产物须切回 `package.json` 锁定版本重打） |
| `FAIRY_PACKAGE_FIXTURE` | 内部回归脚本 | 空 | `verify-fairy-package-transfer.mjs` 可选输出导出的 `.fairypackage` 样本路径 |
| `FAIRYGUI_EXPECT_COMMON_PROPS_PERSIST` | 内部回归脚本 | 空 | `verify-phase8-browser-storage-save.mjs` 调试通用属性持久化期望的内部开关 |

## 3. Spine 骨骼预览与按需运行时边界

相关实现位于 `src/editor/runtime/SpineRuntimeLoader.ts`、`src/editor/runtime/AuthoringRuntimePackageLoader.ts` 与 `src/editor/ui/ResourcePreviewController.ts`：

- **首屏零开销**：`assets/laya/laya.spine.js` 与 `assets/laya/spine-core-3.8/4.0/4.1/4.2.js` **不写入 `index.html`**，仅当工程中实际预览或实例化 Spine 骨骼时按需动态注入。
- **自动版本探测与同页切换**：自动解析二进制 `.skel` 文件头或 JSON 骨骼版本字段，映射至 `3.8` / `4.0` / `4.1` / `4.2` 对应核心脚本；若在同一会话中依次预览不同主次版本 Spine 骨骼，加载器会隔离并切换全局 `window.spine` 与 `Laya.SpineConst.VERSION`。
- **渲染覆盖范围**：支持在资源预览面板（播放/暂停、动画与皮肤切换）、编辑画布、`live_preview` 与 `TestView` 的 `GLoader3D` 中实时构建 `Laya.SpineTemplet` 并渲染；工作区切换、重新发布或清理时对称销毁 templet 并释放 Blob URL。
- **已知边界**：
  - 仅支持 Spine `3.8` / `4.0` / `4.1` / `4.2`；其他版本或无法识别文件头时 fail-closed 报错。
  - DragonBones 骨骼目前仅支持通过 `setSkeletonResourceProps` 原位编辑宽高、锚点、同包 `requireIds` 与 `atlasNames`，不支持实时骨骼动画渲染。
  - **许可边界**：`spine-core-*.js` 与 `engine/types/spine.d.ts` 属于 Esoteric Software **Spine Runtimes License Agreement**（非 MIT），再分发时务必遵循 [THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md)。

## 4. 脚本、验证分层与 CI 流程

### 4.1 常用命令

| 命令 | 用途 |
| --- | --- |
| `npm run dev` | 启动 Vite 本地开发服务器（默认 `http://127.0.0.1:5173`） |
| `npm run typecheck` | 运行 TypeScript 5.9 严格模式类型检查（`tsc --noEmit`） |
| `npm run build` | 生成生产静态包至 `vite-dist/` |
| `npm run preview` | 本地预览 `vite-dist/` |
| `npm run publish:editor-ui` | 从官方 submodule `vendor/FairyGUI-Editor/ui` 以 Laya 单倍图配置发布壳 UI 至 `assets/resources/ui/` |
| `npm run manifest -- <projectDir>` | 为散文件远程托管工程生成 `ProjectManifestV1` 清单（`scripts/generate-project-manifest.mjs`） |
| `npm run generate` | 重建默认工程快照、静态运行时预览及 `assets/resources/editor/runtime/*` 浏览器产物 |
| `npm run verify:fast` | 运行 **37 步**快速回归（含 typecheck、核心交互/安全/URL 导入/Spine/0.14 UI 特性、build 与构建卫生检查） |
| `npm run verify` | 运行 **60 步**完整回归（串联产物重建、Phase 7C 全保真保存/重载/发布、Phase 9 的 256 条高风险事务矩阵与构建卫生检查，报告写入 `verification/reports/`） |

### 4.2 GitHub Actions CI 分层与 Cloudflare Pages 自动部署

- **验证流水线（`.github/workflows/ci.yml`）**：
  - **`verify-fast`（PR & push 均触发）**：Node 22 + `npm ci` + `npm run verify:fast`。
  - **`verify-full`（`main` push 或 `workflow_dispatch` 触发，依赖 `verify-fast`）**：执行完整的 60 步 `npm run verify`。
- **生产部署流水线（`.github/workflows/deploy-pages.yml`）**：
  - 监听 `CI` 工作流在 `main` 分支成功完成后自动触发（亦支持 `workflow_dispatch` 手动重发），并在构建前校验 `refs/heads/main` 以跳过过期 CI 产出的发布。
  - `build` 阶段不持有任何 Cloudflare 密钥，默认注入 `VITE_TRUSTED_ASSET_ORIGINS=https://maker.fairygui.dev`（可通过仓库 Variable `VITE_TRUSTED_ASSET_ORIGINS` 覆盖），构建后立即执行 `verify-build-hygiene.mjs` 验收 `vite-dist/` 与 `_headers`。
  - `deploy` 阶段通过 Cloudflare Pages Direct Upload（`cloudflare/wrangler-action@v4`）发布至 `fairygui-editor-online`（可通过仓库 Variable `CF_PAGES_PROJECT_NAME` 覆盖），并自动查询 Cloudflare Pages API 读取项目当前 `production_branch`（也可由 `CF_PAGES_PRODUCTION_BRANCH` 显式指定），确保始终更新线上生产环境而非 Preview。
  - 需在 GitHub 组织或仓库 Actions Secrets 中配置：`CLOUDFLARE_API_TOKEN`（最小权限 `Account → Cloudflare Pages → Edit`）与 `CLOUDFLARE_ACCOUNT_ID`。

### 4.3 浏览器手动验收与调试属性

静态脚本回归不能替代真实浏览器验收。涉及界面壳、画布交互、工作区导入/保存/刷新恢复、Publish、TestView、弹窗或模块热重载的变更，应在真实浏览器核查：

1. 主画布非空且 `fgui.GRoot` 与 `Builder/MainView` 正确挂载；
2. 导入/编辑/Undo-Redo/保存/F5 刷新恢复链路完整，dirty 与历史状态准确；
3. 浏览器控制台无未预期 `error` 或 `warn`；
4. 编辑器通过 `data-fairy-editor-*` DOM 属性向自动化与人工排查暴露关键状态（工作区切换、导入/URL 启动状态、配额级别、隔离标记、深链目标、插件沙箱与工艺检查计数等）。
