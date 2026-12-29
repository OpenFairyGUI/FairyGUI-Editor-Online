# OpenFairyGUI 集成

## 包职责

- `@openfairygui/core`：工程读写、统一编辑模型、事务类型和资源格式。
- `@openfairygui/functions`：工程提升、恢复与发布相关函数。
- `@openfairygui/backend`：浏览器安全会话、事务、存储适配器与 `publishBrowser()`。
- `@openfairygui/cli`：维护脚本中的 Node.js 发布入口。
- `@openfairygui/preview-kit`：零 DOM、零依赖的预览几何、命中测试、画布交互数学与 Gear/Transition 求值工具。

版本在 `package.json` 中精确锁定。浏览器运行时使用 `assets/resources/editor/runtime/openfairygui-backend-browser.js`，它必须由同一组依赖生成。`npm run generate` 负责重建工程快照、静态运行时预览和浏览器运行时；`npm run verify` 会执行同一生成链并继续运行完整回归。

## 会话规则

已有浏览器工作区必须通过 `BackendRuntime({ fileSystem }).openSession({ projectPath })` 打开，由后端读取源工程并报告保真度与结构化 `uamFidelityReport`。无法读取、工程提升失败或保真度为 `unsupported` 时，保存和物化操作必须保持零写入并在故障引导弹窗展示失败原因与差异路径，不能静默回退为默认工程。

会话同时通过 `createBackendHostController(runtime)` 接入 OpenFairyGUI `0.17.0` 的宿主控制面与性能契约：
- `getSessionDirtySummary` 提供相对归一化 `cleanBaselineProject` 的权威脏组件/脏包清单（`0.16.0` 已消除 `openSession()` 下的键漂移误报），驱动文档标签页未保存指示点与“发布已修改”；
- `revertComponent` 与 `saveComponents`（`#220`）支撑多文档场景下的单组件独立还原、局部保存、文件菜单「保存当前组件 / 还原当前组件…」以及任意未保存组件标签页关闭时的 `SaveConfirmDialog` 确认（未绑定本地目录时优先尝试 `saveComponents` 增量写入，唯一脏组件遇到元数据/基线限制时自动回退完整保存；绑定本地目录时保持完整保存以维护目录 SHA-256 写回一致性）；
- `saveSession`（`0.17.0` `#232`/`#236`）在已同步存储基线的会话上基于 `cleanBaselineProject` 增量写盘并暴露 `writtenPaths` / `deletedPaths`，配合 `BrowserProjectStorage` 摘要缓存、目录句柄缓存与同内容写跳过，显著降低 OPFS / IndexedDB 保存耗时；
- `revertSession` 与 `createCheckpoint` / `listCheckpoints` / `restoreCheckpoint` / `discardCheckpoint` 支撑「文件 → 还原到上次保存… / 会话检查点…」；
- `listResourceDigests` 与 `readResourceBytesBatch` 为资源健康审计提供后端缓存 SHA-256 摘要，并配合检查点恢复补齐二进制资源字节。

`openProjectSession()` 只用于明确的空工作区初始化或内部内存验证。活跃工作区使用 Web Locks 阻止第二个标签同时写入；页面刷新或终止后锁必须可释放并重新打开。

## 事务规则

产品代码只调用公开的 UAM 事务（当前锁定 OpenFairyGUI `0.17.0`，Backend 契约 `6.0.0`，Capability Schema `23`，52 项 UAM 操作，111 条诊断码）。每个编辑动作必须具备：

- 精确选择器和类型化操作。
- 提交前依赖与引用校验。
- 可逆的原子操作组。
- 应用后的当前快照同步。
- 保存并重载后的目标后验（非二进制目标采用 `0.17.0` 原生 `hydrateImageSizes: false` + `hydrateResourceBytes: false` + `concurrency: 8` 轻量 `ProjectReader -> liftDocumentToUamProject` 重载并零拷贝复用当前会话资源字节与衍生元数据；涉及二进制字节/资源路径变更或空工作区初始化的目标保持完整二进制水合重载，缺失资源字节时自动 fail-closed 回退完整重载）。

显示节点（含 `setListTreeView` 原位列表/树切换与跨包 `<image>` 引用）、资源（含 `setImageResourceProps`、`setMovieClipResourceProps`、`setFontResourceProps`、`setSkeletonResourceProps`、`moveResourceToPackage`、`setResourceBranchOverride`、`retargetResourceReferences` 及非空目录重命名/移动/递归删除）、组件（含声明式 `componentExtensions` 注册表校验）、控制器（含原子 `renameController` 级联）、动效（含原子 `renameTransition` 级联）、关联、齿轮与 `setProjectType` 属性都遵循同一历史路径；交互式事务默认传入 `noopPolicy: "ignore"`，未产生实际变更的提交保持 `revision`、`dirty` 与撤销/重做栈不变。`queryResourceReferences` 通过 `expectedRevision` + `cursor` 自动分页遍历全量入向引用；纯文本 `.fnt` 字形 `img=` 引用支持不可变行索引替换，而未知依赖结构、二进制 `.fnt`、未水合位图字体、不兼容扩展名的分支覆写绑定或同包专用引用跨包替换仍在提交前 fail-closed 拒绝。

除核心验证外，会话层接入了可选 UI 工艺诊断 `lintUamProject`（五项规则：`css-stretch-trap`、`relation-cycle`、`button-scale-pivot-zero`、`gear-text-icon-missing-default`（`#230`）及启发式 `scaled-node-pivot-zero`），仅作为交互式诊断提示展示，不阻断保存或发布。

## 二进制资源与发布

资源字节在 UAM 中以 `Uint8Array` 处理，历史快照使用 `structuredClone` 保持二进制安全。保存或执行反向 `addResource` 时不得携带只读 `sourcePath`。

发布使用当前会话已经保存的存储检查点，不从运行时对象或未保存的工作副本生成。发布完成后由 `AuthoringRuntimePackageLoader` 加载 `.fairygui-runtime/manifest.json`，校验工程和包后为 `.fui`、图集和音频创建 Blob URL；对于 `PackageItemType.Spine` 资源，按文件头自动探测 Spine `3.8`/`4.0`/`4.1`/`4.2` 版本并按需动态加载对应的 `assets/laya/spine-core-*.js` 与 `assets/laya/laya.spine.js` 在内存中构建 `Laya.SpineTemplet` 挂至 `item.templet`（卸载时对称销毁并释放 Blob URL）。当未发布工作区缺少运行时包或用户主动触发“即时编译预览当前组件”时，通过 `compileBackendSessionComponentPreview`（`allowDirty: true`）在浏览器内存即时编译当前组件及其传递依赖包并以 `live_preview` 租约挂载，同时拦截与壳 UI 包（`Basic`/`Builder`）的同名冲突。

## 已知能力边界与 fail-closed 规则

项目严格遵循上游 OpenFairyGUI 契约，不在应用层绕过 UAM 或做私有 XML hack：

- **发布与代码生成**：画布与 `TestView` 预览固定使用 LayaBox 运行时包；发布设置已开放 `BROWSER_PUBLISH_PROJECT_TYPES`（`layabox`/`cocoscreator`/`unity`/`threejs`/`egret`）目标导出（非 Laya 目标写入隔离内存文件系统并直接导出 ZIP，不污染工作区 `.fairygui-runtime/`）；基于 OpenFairyGUI `0.16.0`（`#223`）与 `0.17.0`（`#233`/`#234`/`#235`）已支持浏览器受控代码生成、单包发布 `hydratePackages` 按包二进制水合、零中间 PNG 内存 `OffscreenCanvas` 图集快路径、有界并发（`concurrency: 4`）、实时 `onProgress` 阶段进度与 `AbortSignal` 取消发布（开启 `allowGenCode` 时使用隔离内存 `outputFileSystem` 将绑定代码输出至导出 ZIP 内的 `code/` 目录，忽略主机本地 `codePath`，不污染 `.fairygui-runtime/`，直接调用 `publishBrowser()` 默认仍 fail-closed 拒绝）；不开放 definition-only 与 AIR 全量本地化编辑面板；JTA 帧导入与 `strings.xml` 读写优先委托 `@openfairygui/core` 原生 `encodeJta`（开启 `deduplicateTextures`）与 `parseStringsXml`/`serializeStringsXml`。
- **资源审计与引用替换**：跨分支重复资源、未水合位图字体及二进制 `.fnt` 按上游契约 fail-closed 保持只读拦截；纯文本 `.fnt` 字形 `img=` 引用已在 `0.16.0` 支持同包原位替换与可逆 Undo；位图字体在 `package.xml` 中无独立 `atlas` 属性，其图集归属由绑定图片的纹理集决定。
- **节点与动效约束**：悬空 transition target 由 preflight 拒绝而非静默修复；`GGroup`/`GLoader3D` 无 pivot，`GMovieClip` 无 anchor，`Loader`/`Loader3D` 拒绝加入 group membership。
- **二进制资产导入边界**：所有二进制导入必须携带真实 `File.arrayBuffer()` 字节；BMFont 与 Sprite Sheet 多文件导入采用单次原生多选以符合 Chromium 手势策略；多页/二进制 BMFont、嵌入复合 URI 以及含跨包外部依赖的整包 `.fairypackage` 导入保持 preflight 拒绝。
- **上游性能演进跟踪**：浏览器工作区全量保存的增量落盘与 `publishBrowser` 原生 Canvas 图集管线等上游性能缺口，统一整理在 [OpenFairyGUI 上游性能演进清单](./openfairygui-performance-upstream-roadmap.md)。

## 升级流程

升级 OpenFairyGUI 时必须同步：

1. 更新五个 `@openfairygui/*`（`core`、`functions`、`backend`、`cli`、`preview-kit`）的精确版本并安装依赖。
2. 运行 `npm run verify`，重建浏览器包、UAM 基线、快照和静态运行时包。
3. 运行 `npm run typecheck` 与 `npm run build`。
4. 在浏览器验证导入、编辑、撤销/重做、保存/重载、发布、刷新恢复和控制台。

内部脚本允许通过 `OPENFAIRYGUI_MODULE_ROOT` 临时指向 OpenFairyGUI 工作区的 `packages/`，但发布产物必须由 `package.json` 锁定版本重新生成。
