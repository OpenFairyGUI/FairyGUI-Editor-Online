# 浏览器插件

浏览器插件通过「工具 → 浏览器插件」安装，采用 schema-versioned ESM 清单 + 显式权限 + 受限 iframe 内 Worker 沙箱执行。

> 相关源码：`src/editor/runtime/BrowserPluginHost.ts`、`src/editor/modules/BrowserPluginsModule.ts`、`src/editor/dialogs/BrowserPluginDialog.ts`。

## 1. 安装来源与硬限制

| 项目 | 约束 |
| --- | --- |
| 清单协议 | 仅允许 `https:`；本地开发允许 `http://localhost` / `127.0.0.1` / `[::1]` |
| 入口同源 | `manifest.entry` 及其重定向后最终 URL 必须与 `manifest.json` 最终 origin 完全同源 |
| 清单大小上限 | `64 KB` |
| 入口脚本上限 | `256 KB`（非空） |
| 最大安装数量 | `16` 个插件（清单与入口源码保存在当前浏览器 `localStorage`） |
| 安装初始状态 | 新安装插件强制保持**停用**状态，须由用户检查来源与权限后手动启用 |
| 激活与调用超时 | `3000 ms` |

仅安装可信来源；启用前应仔细核对来源地址与权限列表。

## 2. 清单格式（`schemaVersion: 1`）

```json
{
  "schemaVersion": 1,
  "id": "demo.node-inspector",
  "name": "Node Inspector",
  "version": "1.0.0",
  "description": "Inspect selected display object and nudge its position.",
  "entry": "./index.js",
  "permissions": ["project.read", "project.write", "ui.menu", "ui.panel"],
  "contributes": {
    "commands": [
      { "id": "demo.nudge-right", "title": "向右微调 10px" }
    ],
    "panels": [
      { "id": "demo.summary", "title": "当前选区摘要" }
    ],
    "componentExtensions": [
      {
        "id": "demo.CustomPanel",
        "displayName": "Custom Panel",
        "baseExtensionType": "Label"
      }
    ]
  }
}
```

### 清单校验规则

- `schemaVersion` 必须为 `1`。
- `contributes.commands` 非空时必须声明 `ui.menu` 权限；`contributes.panels` 非空时必须声明 `ui.panel` 权限。
- 命令与面板注册 ID 须匹配 `/^[a-z][a-z0-9.-]+$/`，且运行时通过 `activate(api)` 注册的 ID 集合必须与清单声明**完全一致**。
- `contributes.componentExtensions`（可选，基于 OpenFairyGUI `0.11.0+` `#81` 契约）：
  - 单插件上限 `32` 项；
  - `id` 须匹配 `/^[A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)*$/`；
  - 统一透传至 `BackendRuntime`、`applyUamTransaction*`、`publishBrowser()` 与组件属性检查器；
  - 自动拦截与内置组件扩展类型冲突或跨插件重名。

## 3. 权限模型

| 权限 | 说明 |
| --- | --- |
| `project.read` | 接收当前工作区摘要、工程统计与当前选中显示对象的只读序列化上下文 |
| `project.write` | 允许在命令结果中返回受限编辑命令；缺少该权限时任何写命令都会被拒绝 |
| `ui.menu` | 允许在「工具」菜单注册可执行命令项 |
| `ui.panel` | 允许返回只读结构化文本面板并在弹窗中展示 |

## 4. ESM 入口开发契约

入口脚本必须是合法 ESM 模块并导出 `activate(api)`（支持 `async`）：

```js
export function activate(api) {
  api.registerPanel("demo.summary", (ctx) => {
    const node = ctx.selection?.node;
    return {
      panel: {
        title: "选区摘要",
        summary: node ? `当前选中：${node.name}` : "未选中元件",
        lines: node ? [`坐标: (${node.x}, ${node.y})`, `尺寸: ${node.width} x ${node.height}`] : [],
        sections: [
          {
            heading: "工程统计",
            items: [
              { label: "包数量", value: String(ctx.project?.packages ?? 0) },
              { label: "组件数量", value: String(ctx.project?.components ?? 0) },
            ],
          },
        ],
      },
    };
  });

  api.registerCommand("demo.nudge-right", (ctx) => {
    if (!ctx.selection) return {};
    return {
      commands: [
        {
          kind: "setDisplayNodeProps",
          selector: ctx.selection.selector,
          props: {
            position: {
              x: ctx.selection.node.x + 10,
              y: ctx.selection.node.y,
            },
          },
        },
      ],
    };
  });
}
```

### 4.1 传入上下文（`context`）

具有 `project.read` 权限的插件会收到只读快照对象：

- `workspace`: `{ id, name }`
- `project`: `{ id, packages, components, displayObjects } | null`
- `selection`: `{ selector: { packageId, componentResourceId, displayNodeId }, node: { id, name, type, x, y, width, height } } | null`

### 4.2 返回结构与第一版边界

- **`panel`（可选）**：
  - 字段：`{ title, summary?, lines, sections?: [{ heading, items?: [{ label, value }], lines?: string[] }] }`。
  - 限额：`summary` ≤ 240 字符，`lines` ≤ 200 行，`sections` ≤ 24 组，每组 `items`/`lines` 各 ≤ 64，面板总行数 ≤ `400`，单行 ≤ `500` 字符。
  - 面板严格按纯文本渲染（禁用 UBB 解析），支持滚动、多选复制与一键复制全部。
- **`commands`（可选，v1 写入边界）**：
  - 单次最多返回 `20` 条命令，且当前编辑器必须存在单选显示对象；
  - v1 仅允许 `kind: "setDisplayNodeProps"`；
  - `selector` 必须严格等于当前选中对象；
  - `props` 仅允许 `position` 且仅包含有限数值 `x`、`y`。
  - 所有命令仍统一经由 `EditorProjectSession.runExclusive()`、预检、Undo/Redo 历史与 Save 检查点提交。
- **发布扩展边界**：浏览器端发布扩展遵循 OpenFairyGUI `#82` 结案定案，通过宿主 Staging `outputFileSystem` 与沙箱组合实现，不向 `publishBrowser()` 注入同域回调。

## 5. 沙箱隔离与生命周期

- 插件运行在隐藏的 `<iframe sandbox="allow-scripts">` 内启动的独立 Web Worker 中，iframe CSP 为 `default-src 'none'; script-src 'unsafe-inline' blob: data:; worker-src blob:; connect-src 'none'; img-src 'none'; style-src 'none'`。
- Worker 内部禁用 `postMessage`、`Worker`、`SharedWorker`、`importScripts`，彻底阻断网络访问，且不向插件暴露宿主 DOM、本地目录句柄、OPFS 工作区或 live UAM。
- **重新载入**：从原清单地址拉取最新版本并强制保持停用，同时展示版本、贡献项与权限的增删变化对比；若检测到新增权限，再次启用前强制要求用户显式确认。
- **停用**：销毁当前沙箱并刷新组件扩展注册表，保留本地已安装记录。
- **卸载**：经确认后立即销毁沙箱、从 `localStorage` 删除清单与源码并清理其菜单贡献。
