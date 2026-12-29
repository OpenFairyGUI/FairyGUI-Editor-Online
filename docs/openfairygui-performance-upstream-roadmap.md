# OpenFairyGUI 上游性能演进 Issue / PR 清单

本文档汇总 **FairyGUI-Editor-Online** 在浏览器真实工程（以默认示例工程 `507` 个源文件、`33` 个目录、`292` 张图片、`176` 个 XML、约 `3.4 MB` 为基准）下实测定位到的 **OpenFairyGUI `0.16.0` 上游保存与发布性能瓶颈**，按优先级整理为可直接提交至 OpenFairyGUI 仓库的 Issue / PR 提案。

> **状态更新（2026-12-29）**：本清单中的全部 6 项上游性能 Issue（`#231`–`#236`）以及工艺规则 `#230` 已在 **OpenFairyGUI `v0.17.0`** 完整交付并关闭，本仓库已同步升级锁定 `@openfairygui/*@0.17.0` 并完成编辑器接入（保留本文档作为性能设计背景与验收基准记录）。

> 本仓库遵循“不绕过 UAM、不在应用层做私有 XML hack”原则：应用层已先行完成 `BrowserProjectStorage` 扫描缓存、同内容写入跳过、`exportRuntimeBundleZip` 定点遍历以及唯一脏组件优先走 `saveComponents` 路由优化；下方缺口现已通过 OpenFairyGUI `0.17.0` 在上游彻底闭环。

---

## 总览与推荐推进顺序

| 优先级 | 提案编号 | 上游 Issue | 状态 | 目标包 | 核心问题 | 预期收益 |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **P0** | `PERF-1` | [#232](https://github.com/OpenFairyGUI/OpenFairyGUI/issues/232) | 已在 `0.17.0` 交付并接入 | `@openfairygui/backend` + `@openfairygui/core` | `saveSession` 无增量 diff，每次保存串行重写全工程所有 XML 与未改动二进制资产 | 全量保存 I/O 次数降低 **95%+**（507 文件 → 2–5 文件），消除保存后目录写回与 OPFS 放大 |
| **P0** | `PERF-2` | [#233](https://github.com/OpenFairyGUI/OpenFairyGUI/issues/233) | 已在 `0.17.0` 交付并接入 | `@openfairygui/functions` | `publishBrowser` 用 Canvas 模拟 `sharp` 导致每张图在 trim / rotate / duplicatePadding / composite 间反复 PNG 编解码 | 浏览器发布图集生成耗时降低 **5–10×**，消除主线程大量无效 `convertToBlob("image/png")` 与 `createImageBitmap` 往返 |
| **P1** | `PERF-3` | [#231](https://github.com/OpenFairyGUI/OpenFairyGUI/issues/231)、[#234](https://github.com/OpenFairyGUI/OpenFairyGUI/issues/234) | 已在 `0.17.0` 交付并接入 | `@openfairygui/core` | `ProjectReader` / `ProjectWriter` 全程严格串行 `for ... await`，且 `ProjectReader.read` 缺少关闭图片尺寸探测与按包水合选项 | 单包发布与保存后校验无需重读全部未改动/未发布包图片，读取耗时降低 **3–5×** |
| **P1** | `PERF-4` | [#235](https://github.com/OpenFairyGUI/OpenFairyGUI/issues/235) | 已在 `0.17.0` 交付并接入（主线程并发/进度/取消；Worker 化按需后续演进） | `@openfairygui/functions` | `publishBrowser` 图像预处理完全串行且绑定主线程；缺少有界并发、取消/进度与 Worker 友好入口 | 发布过程可实时反馈进度与取消，多核/异步解码并行度显著提升 |
| **P2** | `PERF-5` | [#236](https://github.com/OpenFairyGUI/OpenFairyGUI/issues/236) | 已在 `0.17.0` 交付并接入 | `@openfairygui/backend` | `saveSession` 返回缺少精确 `writtenPaths` / `deletedPaths` 变更集 | 浏览器本地目录写回与增量同步可直接按变更集做针对性校验与写入，减少全盘扫描 |

---

## P0-1：`saveSession` 基于 `cleanBaselineProject` 的增量持久化写盘

- **上游 Issue**：[OpenFairyGUI/OpenFairyGUI#232](https://github.com/OpenFairyGUI/OpenFairyGUI/issues/232)
- **建议 Issue / PR 标题**：
  - `perf(backend,core): incremental dirty-file persistence for saveSession based on cleanBaselineProject`
  - （中文：`perf(backend,core): saveSession 基于 cleanBaselineProject 实现增量脏文件持久化`）
- **目标包**：`@openfairygui/backend`、`@openfairygui/core`
- **当前上游实现锚点（`0.16.0`）**：
  - `@openfairygui/backend`: `PersistenceService.saveSessionExclusive()` -> `writeSessionProject()`（当前直接将整个 `materializeUamProject(session.project)` 交给 `ProjectWriter.write()`）。
  - `@openfairygui/core`: `ProjectWriter.write()` / `_writePackage()` / `_writeBranchContents()` 无差别串行覆写 `.fairy`、`settings/*.json`、全部包的 `package.xml` / `package_branch.xml`、全部组件 XML 与全部二进制资源文件，并在每个二进制文件前再次 `mkdir()`。
- **问题量化**：
  - 修改 1 个组件中的 1 个属性或新增 1 个节点，执行 `saveSession()` 仍会对示例工程全部 `507` 个文件执行 `writeFile`/`writeFileRaw`（其中 `292` 张图片与 `175` 个组件 XML 完全未变化）。
  - 在浏览器 OPFS 主线程中，单次 `createWritable() + write() + close()` 涉及临时 swap 文件与原子替换，通常耗时 `15–40 ms`，`507` 次串行落盘仅写盘阶段就消耗 `10–20 s`。
  - 当前 `0.16.0` 虽然提供了 `saveComponents`（`#220`），但仅覆盖纯组件 XML 修改，一旦涉及 `package.xml` 元数据（新增/重命名/导出标记/目录调整）、资源增删或项目设置变更，仍会跌回全工程重写。
- **建议设计方案**：
  1. `BackendSession` 内部已经维护了归一化后的 `session.cleanBaselineProject` 与 `session.storageBaselineSynced`。
  2. 在 `session.storageBaselineSynced === true` 且未指定 `force: true` 时，`saveSession` 计算 `session.project` 相对 `session.cleanBaselineProject` 的文件级变更集合：
     - `.fairy`（仅项目级 `id` / `projectType` / `version` 变化时写出）
     - `settings/*.json`（仅发生变化的配置文件写出/删除）
     - 脏包的 `package.xml` / `package_branch.xml`（仅包属性、目录结构、资源列表或分支变化时写出）
     - 脏组件 XML（仅内容或路径变化的组件写出）
     - 脏二进制资源（仅新增、路径变化或 `sourceBytes` 引用/内容变化的资源写出）
     - 配合现有的 `staleSourceFiles` / `staleResourceFolders` / `staleBranchDirectories` 清理失效路径。
  3. 在 `@openfairygui/core` 的 `ProjectWriter` 上提供增量写入选项（例如 `writeIncremental(doc, projectPath, changeSet)` 或 `write(doc, projectPath, { changedPackages, changedResourceKeys, skipUnchangedBinaries })`），保持与现有 `write()` 完全一致的路径校验、碰撞检测、XML 序列化与 `runProjectWriteTransaction` 语义。
  4. 当 `!session.storageBaselineSynced` 或 `materializeSession` / `saveSession({ force: true })` 时，继续执行全量写出（保持向后兼容与 fail-closed 安全性）。
- **验收标准**：
  - 仅修改 1 个组件并增删 1 个资源时，`saveSession()` 物理写入文件数 <= `4`（对应组件 XML、新资源、`package.xml`），且与全量 `write()` 产生的磁盘目录树字节级等价。
  - 所有现有 `saveSession` 回滚、部分失败 (`save_partial_failure`)、`uamFidelity` 守卫与跨包引用校验回归全部通过。

---

## P0-2：`publishBrowser` 浏览器原生图集管线（消除中间 PNG 编解码往返）

- **上游 Issue**：[OpenFairyGUI/OpenFairyGUI#233](https://github.com/OpenFairyGUI/OpenFairyGUI/issues/233)
- **建议 Issue / PR 标题**：
  - `perf(functions): eliminate redundant PNG encode/decode round-trips in publishBrowser atlas pipeline`
  - （中文：`perf(functions): 消除 publishBrowser 图集管线中冗余的中间 PNG 编解码往返`）
- **目标包**：`@openfairygui/functions`
- **当前上游实现锚点（`0.16.0`）**：
  - `@openfairygui/functions/dist/web.js`: `BrowserImagePipeline` / `createBrowserImageEncoder` / `decodeRaster` / `canvasToPng`。
  - `@openfairygui/functions/dist/publish-*.js`: `_trimImage()`、图集页面合成循环（`rotate`、`duplicatePadding`、`composite`、`extractAlpha`）。
- **问题量化**：
  - 核心 `publish()` 面向 Node `sharp` 链式 API 编写，各阶段通过 PNG `Uint8Array` 缓冲串联。在浏览器端，`BrowserImagePipeline` 每次 `.toBuffer()` 都调用 `OffscreenCanvas.convertToBlob({ type: "image/png" })`，下一阶段又调用 `createImageBitmap(blob)` 重解码画回新 Canvas：
    1. **Trim 透明边（`_trimImage`）**：读盘解码 + `getImageData` 扫描边界后，**再次从头读盘解码同一张图** → `extract` → 编码成 PNG；
    2. **旋转（`packedRect.rotated`）**：对刚编码的 PNG 再解码 → 旋转绘制 → 再编码成 PNG；
    3. **`duplicatePadding`**：对 4 条边与 4 个角最多发起 **8 次**重新解码 + `extract(1px)` + **8 次独立小 PNG 编码**；
    4. **合成图集（`composite`）**：将上述全部 PNG（含 padding 碎片）再次逐个 `createImageBitmap` 解码并 `drawImage` 到大图集 Canvas，最后对整张大图集编码 PNG。
  - 单张同时启用 trim + rotation + duplicatePadding 的图在发布中最多经历 **10+ 次无效 PNG 编解码**，数百张图叠加导致浏览器发布动辄数十秒且明显卡顿。
- **建议设计方案**：
  1. 在 `BrowserImagePipeline` 内部（或为 `publishBrowser` 引入可选的原生 `RasterAtlasCompositor` 能力接口）直接传递内存中的 `OffscreenCanvas` / `ImageBitmap` 句柄，而非在中间步骤强制序列化为 PNG 字节。
  2. `_trimImage()` 复用第一次解码得到的 Canvas/像素数据直接裁切，不再二次读取与解码原图。
  3. 图集合成阶段直接在目标图集 `CanvasRenderingContext2D` 上完成：
     - 源图裁切与 `rotate(90°/270°)` 通过 `ctx.save() / translate / rotate / drawImage` 一次绘制到位；
     - `duplicatePadding` 直接用源图边缘的 1px 源矩形 `ctx.drawImage(src, sx, sy, sw, sh, dx, dy, dw, dh)` 拷贝到目标图集四边与四角（**0 次临时 Canvas、0 次 PNG 编解码**）；
     - 仅在最终输出每页图集（及开启 `extractAlpha` 时的 RGB/Alpha 图集）时执行 **1 次** `convertToBlob("image/png")`。
  4. 保持 Node `sharp` 路径行为与像素输出 100% 一致。
- **验收标准**：
  - 同一工程 `publishBrowser` 生成的 `.fui` 与图集像素（含 trim、90°/270° 旋转、duplicatePadding、extractAlpha）与 `0.16.0` 输出完全一致。
  - 300 张图工程的 `publishBrowser` 图集生成阶段中，`canvas.convertToBlob("image/png")` 调用次数从 `O(图片数 × 2~10)` 降至等于**最终输出图集页数**（通常 `1–10` 次）。

---

## P1-1：`ProjectReader` / `ProjectWriter` 有界并发 I/O 与按需二进制水合

- **上游 Issue**：[OpenFairyGUI/OpenFairyGUI#231](https://github.com/OpenFairyGUI/OpenFairyGUI/issues/231)（`hydrateImageSizes: false`）、[OpenFairyGUI/OpenFairyGUI#234](https://github.com/OpenFairyGUI/OpenFairyGUI/issues/234)（并发与 `hydratePackages`）
- **建议 Issue / PR 标题**：
  - `perf(core): bounded concurrent I/O and package-scoped binary hydration in ProjectReader / ProjectWriter`
  - （中文：`perf(core): 为 ProjectReader / ProjectWriter 增加有界并发 I/O 与按包二进制水合`）
- **目标包**：`@openfairygui/core`
- **当前上游实现锚点（`0.16.0`）**：
  - `ProjectReader._read()` / `_readPackage()` / `hydratePackageImageSizes()` / `hydratePackageResourceBytes()`：所有包、组件 XML、图片宽高探测、二进制字节水合均为严格串行 `for ... await`。且由于 FairyGUI `package.xml` 的 `<image>` 标签默认不记录 `size`，即便传入 `hydrateResourceBytes: false`，`hydratePackageImageSizes()` 仍会对每张图片调用 `readFileRaw()` 探测尺寸。
  - `ProjectWriter._writePackage()` / `_writeBranchContents()`：组件 XML 与二进制资产写出均为严格串行 `for ... await`。
- **问题量化**：
  - 当编辑器仅发布 1 个修改过的包（例如只改了 `Bag` 包）时，上游 `ProjectReader.read(..., { includeBinaryData: true, hydrateResourceBytes: true })` 仍会串行读取并水合工程内所有其他包（如 `Basics`、`Transition`、`TreeView` 等 20+ 包）的全部 PNG / JTA / 字体字节。
  - 保存后轻量重载即便设置 `hydrateResourceBytes: false`，仍会被 `hydratePackageImageSizes()` 强制读取全部 292 张图片（应用层目前需通过临时包装 `fileSystem.readFileRaw` 规避）。
  - 在浏览器异步存储（OPFS / IndexedDB）或远程文件系统中，严格串行无法利用浏览器 I/O 管线并发。
- **建议设计方案**：
  1. 为 `ProjectReader.read()` 增加可选过滤参数：
     - `hydratePackages?: readonly string[]`（仅对指定包水合 `sourceBytes`，其余包只读取 `package.xml` 与组件元数据以支持跨包引用解析与校验）；
     - `hydrateImageSizes?: boolean`（默认 `true` 保持兼容；允许轻量 XML 重读场景显式关闭图片头探测，避免重复读图；已提交上游 [OpenFairyGUI/OpenFairyGUI#231](https://github.com/OpenFairyGUI/OpenFairyGUI/issues/231)）；
     - `concurrency?: number`（默认保守值如 `8`，对包内只读文件读取和组件 XML 解析进行有界并发，结果按确定性顺序组装以保证输出完全可复现）。
  2. 为 `ProjectWriter.write()` 增加可选 `concurrency?: number`（默认 `1` 或受控小并发，确保目录预创建完成后再并发写同目录文件，且错误收集与回滚语义确定）。
- **验收标准**：
  - `ProjectReader.read()` 在不同 `concurrency` 下生成的 `Document` 与 `liftDocumentToUamProject` 结果深度等价、诊断顺序稳定。
  - 指定 `hydratePackages: ["Bag"]` 时，不触发其他包图片/音频/JTA 的 `readFileRaw`。

---

## P1-2：`publishBrowser` 有界并发预处理与 Web Worker 友好执行

- **上游 Issue**：[OpenFairyGUI/OpenFairyGUI#235](https://github.com/OpenFairyGUI/OpenFairyGUI/issues/235)
- **建议 Issue / PR 标题**：
  - `perf(functions): bounded concurrency and worker-safe execution mode for publishBrowser`
  - （中文：`perf(functions): publishBrowser 支持图片预处理有界并发与 Web Worker 执行模式`）
- **目标包**：`@openfairygui/functions`
- **当前上游实现锚点（`0.16.0`）**：
  - `publishBrowser()` 在浏览器主线程串行执行所有图片解码、trim 扫描、图集排布与 PNG 编码；其中 SVG 回退路径 `decodeSvgWithDom` 依赖 `globalThis.Image`（DOM）。
- **问题量化**：
  - 在浏览器中点击“发布全部”或发布包含多张 2048×2048 图集的包时，主线程会被连续占用数秒至数十秒，导致进度动画卡死、无法响应取消。
- **建议设计方案**：
  1. 在 `publishBrowser` 的图片解码/trim 阶段支持有界并发（例如 `concurrency: 4`–`8`，控制峰值 RGBA 内存占用不超过既有 `64 MiB` 单图/总预算约束）。
  2. 明确声明并测试 `publishBrowser` 在 Dedicated Web Worker 环境下的可用性（仅依赖 `OffscreenCanvas` + `createImageBitmap`，光栅图不碰 DOM；SVG 若在 Worker 中无法用 `createImageBitmap` 解码时返回清晰的结构化诊断而非静默失败），方便编辑器将 `publishBrowser` 与 OPFS `FileSystemSyncAccessHandle` 迁入 Worker 执行。
  3. 提供可选 `onProgress?: (event: { phase, packageName, completed, total }) => void` 与 `signal?: AbortSignal`，让等待弹窗可展示真实进度并支持安全取消。
- **验收标准**：
  - Dedicated Web Worker（无 `window`/`document`）中对纯光栅工程运行 `publishBrowser()` 全程通过。
  - 支持 `AbortSignal` 中断发布并保证不残留半成品输出。

---

## P2-1：`saveSession` 返回持久化文件变更集（`writtenPaths` / `deletedPaths`）

- **上游 Issue**：[OpenFairyGUI/OpenFairyGUI#236](https://github.com/OpenFairyGUI/OpenFairyGUI/issues/236)
- **建议 Issue / PR 标题**：
  - `feat(backend): expose writtenPaths and deletedPaths on saveSession result snapshot`
  - （中文：`feat(backend): saveSession 成功结果暴露 writtenPaths 与 deletedPaths 变更集`）
- **目标包**：`@openfairygui/backend`
- **当前上游实现锚点（`0.16.0`）**：
  - `PersistenceService.saveSessionExclusive()` 内部实际上已经跟踪了 `committedPaths` 数组，但仅在 `save_partial_failure` 错误对象上返回，成功时的 `BackendSessionSnapshot` 未携带本次落盘路径列表（而 `saveComponents` 已在成功结果中返回了 `writtenPaths`）。
- **问题与收益**：
  - 浏览器编辑器在绑定本地文件夹（File System Access API）写回时，因不知晓 `saveSession` 实际改动了哪些路径，不得不读取工作区全部 `500+` 个文件并对本地磁盘做全量比对与二次全量 SHA-256 基线计算。
  - 若 `saveSession` 成功时与 `saveComponents` 对称地返回 `writtenPaths` 与 `deletedPaths`（基于 P0-1 增量写盘后通常仅 1–5 个路径），宿主层可以显著加速大工程的增量写回与状态汇报（同时仍可在必要时保留冲突检测）。
- **验收标准**：
  - `saveSession` 成功返回的 `data` 或 `meta` 中包含归一化后的 `writtenPaths` / `deletedPaths`（可选字段，完全向后兼容现有契约）。
