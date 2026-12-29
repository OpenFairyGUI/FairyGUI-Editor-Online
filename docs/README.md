# 项目文档

- [系统架构](./architecture.md)：运行时、统一编辑模型、浏览器存储、发布与目录边界。
- [Editor Workbench 模块架构](./editor-workbench-architecture.md)：当前模块清单、服务依赖、生命周期、数据流与下游复用方式。
- [编辑工作流](./editor-workflows.md)：工程生命周期、画布交互、属性检查器、历史记录和预览行为。
- [远程 URL 加载工程](./remote-url-import.md)：`?asset=` 启动参数、三种远程资产格式与 `ProjectManifestV1` 生成、CORS 与受信任来源配置、限额安全及错误码排障。
- [OpenFairyGUI 集成](./openfairygui-integration.md)：包职责、会话、事务、保存与升级约束。
- [OpenFairyGUI 上游性能演进清单](./openfairygui-performance-upstream-roadmap.md)：浏览器保存与发布实测瓶颈定位及可直接提交上游的 Issue / PR 提案（P0–P2）。
- [浏览器插件](./browser-plugins.md)：安装来源、清单 Schema、权限、ESM 入口契约、沙箱与第一版写入边界。
- [部署、配置、Spine 边界与验证指南](./deployment-and-configuration.md)：静态资产版本哈希缓存策略、环境变量总表、Spine 按需运行时边界与 CI/验证分层。

回归脚本位于 `scripts/internal/`，日常快速检查运行 `npm run verify:fast`（37 步），完整验证运行 `npm run verify`（60 步）并在本地生成 `verification/reports/`。
