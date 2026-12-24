# 远程 URL 加载 UI 工程

FairyGUI Editor Online 支持直接通过浏览器地址栏 `?asset=...` 启动链接，或在编辑器「导入项目」弹窗中输入远程地址，将托管在静态服务器、对象存储或 CDN 上的 FairyGUI 工程导入浏览器持久化工作区（OPFS / IndexedDB）。

> 相关源码：`src/editor/runtime/UrlLaunchParams.ts`、`src/editor/services/BrowserRemoteProjectImport.ts`、`src/editor/modules/WorkspaceLifecycleModule.ts`、`src/editor/dialogs/ProjectImportDialog.ts`、`scripts/generate-project-manifest.mjs`。

## 1. URL 启动查询参数

通过地址栏查询参数打开远程工程时，支持以下参数：

| 参数 | 必填 | 说明与匹配规则 |
| --- | --- | --- |
| `asset` | 是 | 远程工程 URL，支持相对路径（按当前页面解析）或完整 `https://` URL（本地开发允许同源 `http:` 与 `localhost` / `127.0.0.1` / `[::1]`）。禁止在 URL 中内嵌 `user:pass@` 凭据。 |
| `format` | 否 | 显式指定格式：`zip` \| `manifest` \| `fairypackage`。省略时根据响应内容魔数（ZIP `PK\x03\x04` / `PK\x05\x06` 或 JSON 对象 `{`）自动识别；传入不支持的值会被拒绝。 |
| `pkg` | 否 | 纯 UI 深链定位目标包。匹配顺序：精确包 `id` → 精确包 `name` → 忽略大小写 `name` / `publishName`。 |
| `com` | 否 | 纯 UI 深链定位目标组件。匹配顺序：精确组件 `id` → 归一化完整路径（自动忽略首尾 `/` 与 `.xml` 后缀）→ 精确组件名 → 忽略大小写路径/名称。省略 `pkg` 时还支持 `ui://<8位pkgId><resId>`、`ui://<8位pkgId>/<resId>`、`<pkgName>/<comPath>`，以及跨包查找首个命中项。 |
| `name` | 否 | 自定义工作区显示名称。省略时依次回退：`manifest.name` → `.fairy` 文件名 → URL 末尾/父路径段 → 域名。 |
| `projectKey` | 否 | 自定义稳定工作区复用键（生成 `key:<projectKey>`，优先于按去 `#hash` 后 URL 生成的 `url:<normalizedUrl>`）。适用于带签名或临时 Token 的短时下载链接，确保再次打开时仍命中同一持久化工作区。 |
| `refresh` | 否 | 传入 `1`、`true` 或 `yes` 时强制重新拉取并覆盖已关联的远程工作区（仍受未保存 `dirty` 守卫拦截）。**拉取并导入成功后会自动通过 `history.replaceState` 从地址栏移除 `refresh` 参数**，防止后续刷新页面重复覆盖。 |

### 典型链接示例

```text
# 1. 加载工程 ZIP 并直接定位到指定包和组件
https://editor.fairygui.dev/?asset=https://cdn.example.com/ui/demo.zip&pkg=Basics&com=Main

# 2. 加载散文件 manifest.json，使用 ui:// URI 深链打开组件
https://editor.fairygui.dev/?asset=https://cdn.example.com/ui/demo/manifest.json&com=ui://9leh0eyfmain

# 3. 加载单包 .fairypackage 并自定义工作区名称
https://editor.fairygui.dev/?asset=https://cdn.example.com/ui/Bag.fairypackage&format=fairypackage&name=BagPreview

# 4. 使用带签名的临时链接，通过 projectKey 复用同一本地工作区；需要拉取最新远端时附加 refresh=1
https://editor.fairygui.dev/?asset=https://cdn.example.com/demo.zip%3Fsig%3Dabc&projectKey=my-demo-v1&refresh=1
```

> 提示：若 `asset` 参数本身包含 `?` 或 `&` 查询串，务必先进行 `encodeURIComponent` 编码。

## 2. 支持的三种远程资产格式

### 2.1 工程 `.zip`

- 压缩包中必须包含一个 `.fairy` 工程描述文件（支持未压缩与 `deflate` 压缩条目）。
- 允许压缩包最外层包含单层项目根目录，导入时会自动以 `.fairy` 所在目录作为工程根路径，并自动忽略 `.git`、`.objs`、`node_modules`、`__MACOSX`、`.DS_Store`、`Thumbs.db`、`desktop.ini`。

### 2.2 散文件目录 `manifest.json`（`ProjectManifestV1`）

当 UI 工程以散文件形式部署在静态目录或 Git 静态页面时，可在工程根目录放置符合 OpenFairyGUI `ProjectManifestV1` 规范的 `manifest.json`。浏览器端优先调用上游 `parseProjectManifest` 进行校验，并在导入预览中展示包数量与组件/资源摘要。

最小结构与完整字段如下：

```json
{
  "schemaVersion": 1,
  "generator": { "name": "@openfairygui/cli", "version": "0.14.0" },
  "name": "MyUIProject",
  "fairyPath": "MyUIProject.fairy",
  "baseUrl": "./",
  "project": {
    "id": "abc12345",
    "type": "Layabox",
    "version": "3.0",
    "branches": []
  },
  "packages": [
    {
      "id": "9leh0eyf",
      "name": "Basics",
      "publishName": "Basics",
      "componentCount": 42,
      "resourceCount": 120
    }
  ],
  "totals": { "fileCount": 165, "totalBytes": 1048576 },
  "files": [
    { "path": "MyUIProject.fairy", "bytes": 128, "sha256": "<64位小写十六进制>", "role": "project" },
    { "path": "assets/Basics/package.xml", "bytes": 4096, "sha256": "<64位小写十六进制>", "role": "package" },
    "assets/Basics/Main.xml"
  ]
}
```

字段约束：

- `schemaVersion`（必填）：固定为 `1`。
- `files`（必填）：非空数组，每项可为相对路径字符串，或对象 `{ path, url?, bytes?, sha256?, role? }`（`role` 可选值：`project` / `settings` / `package` / `asset` / `branch`）。禁止绝对路径、`..`、`.`、空段或大小写重复路径。
- `fairyPath`（推荐）：若填写，必须存在于 `files` 中；且 `files` 中必须至少包含一个 `.fairy` 文件。
- `baseUrl`（可选，默认 `./`）：相对 `manifest.json` 最终 URL 解析，**必须与 `manifest.json` 同源**。
- `totals`（可选）：若存在，`fileCount` 与 `totalBytes`（在全部条目声明 `bytes` 时）必须与 `files` 一致。
- `sha256`（可选）：若声明，下载完成后使用 Web Crypto SHA-256 强制校验，不匹配则拒绝导入。

#### 生成 `manifest.json`

推荐使用上游 `@openfairygui/cli` 直接生成：

```powershell
npx ofgui manifest <projectDir>
```

也可使用本仓库提供的薄包装脚本（底层调用 `@openfairygui/functions` 的 `generateProjectManifestNode`）：

```powershell
npm run manifest -- <projectDir> [outputManifestPath] [options]
# 或直接运行脚本
node scripts/generate-project-manifest.mjs <projectDir> [outputManifestPath] [options]
```

支持的选项：

| 选项 | 说明 |
| --- | --- |
| `-o, --output <path>` | 输出路径；传入 `-` 时输出 JSON 到标准输出 |
| `--base-url <url>` | 写入 `baseUrl`，默认 `./` |
| `--name <ProjectName>` | 覆盖工程显示名称 |
| `--strict` | 开启严格校验模式 |
| `--no-hash` | 不计算文件 `sha256` 字段 |
| `--omit-generator` | 省略 `generator` 元信息 |
| `--dry-run` | 仅计算与校验，不写入磁盘 |
| `--json` | 输出结构化 JSON 摘要 |

### 2.3 单包 `.fairypackage`

- `.fairypackage` 本质为包含根目录（或单层子目录下）`package.xml` 的 ZIP 归档。
- 导入时会自动包装为最小 Layabox 3.0 工程（生成 `<packageName>.fairy`，将包文件映射至 `assets/<packageName>/...`，并将 `package_<branch>.xml` 与 `assets_<branch>/*` 映射至 `assets_<branch>/<packageName>/...`）。
- 编辑器会扫描包内 XML / UAM 依赖；若检测到引用了未包含在单包内的跨包 ID，会在导入预览、状态栏与深链提示中告警缺失外部包 ID。

## 3. 静态托管、CORS 与受信任来源配置

### 3.1 静态托管与 CORS 要求

- 浏览器端拉取远程资产统一采用 `GET`、`mode: "cors"`、`credentials: "omit"`，**不会携带 Cookie 或浏览器认证头**。
- 跨源托管服务（GitHub Pages、Cloudflare R2、S3、OSS、Nginx 等）必须返回正确的 `Access-Control-Allow-Origin` 响应头（如具体站点域名或 `*`）。
- 目标链接必须为**文件直链**；若服务器返回 HTML 网页（例如登录跳转页、网盘预览页、SPA 404 回退页），会被识别为 `html_response` 并直接拒绝。

### 3.2 `VITE_TRUSTED_ASSET_ORIGINS` 白名单

为了避免恶意第三方链接在用户不知情的情况下发起跨源拉取并占用本地存储：

- **同源地址**及列入构建环境变量 `VITE_TRUSTED_ASSET_ORIGINS` 的来源可免确认直接拉取。
- **其他跨源地址**通过 `?asset=` 打开时，会先正常加载当前工作区，再弹出模态确认对话框展示目标来源域名、路径、完整 URL 与目标包/组件信息，**仅在用户点击「确认导入」后才发起网络请求**。

环境变量格式（在 `.env` / CI 构建环境中配置）：

```dotenv
# 多个来源以空白、逗号或分号分隔；必须是完整的 http(s) origin
VITE_TRUSTED_ASSET_ORIGINS=https://assets.example.com,https://cdn.example.com:8443
```

安全限制：

- **禁止通配符 `*`**（包含 `*` 的条目会被忽略）。
- 仅接受 `https:` 或 `http:` 协议，且不得包含用户名或密码凭据。
- 非法条目会被安全忽略，不会导致编辑器启动失败。

## 4. 安全策略、限额与网络行为

| 项目 | 默认限制 / 行为 |
| --- | --- |
| 允许协议 | 仅允许 `https:`；`http:` 仅允许同源或 `localhost` / `127.0.0.1` / `[::1]`（HTTPS 页面下拦截外部 HTTP 以避免 Mixed Content） |
| Manifest 子资源同源策略 | `baseUrl`、每条文件的 `url` 以及发生 HTTP 重定向后的 `finalUrl` 均必须与 `manifest.json` 最终 origin 完全同源，跨源重定向会被拦截 |
| 单归档上限（`.zip` / `.fairypackage`） | `128 MB`（通过 `Content-Length` 预检及流式字节累计双重限制） |
| `manifest.json` 上限 | `8 MB` |
| 单文件上限 | `64 MB` |
| 工程总展开/拉取上限 | `256 MB` |
| 最大文件数量 | `10,000` 个 |
| Manifest 子资源拉取并发 | 默认 `6`（可配置范围 `1`–`12`） |
| 单次请求超时 | `60 秒` |
| 自动重试策略 | Manifest 子资源遇到网络异常或 HTTP `429`/`500`/`502`/`503`/`504` 时自动重试 `1` 次 |
| 完整性校验 | Manifest 条目声明 `sha256` 时强制执行 Web Crypto SHA-256 校验 |

## 5. 工作区复用、刷新与弹窗内 URL 导入

### 5.1 `?asset=` 工作区持久化与刷新行为

- 编辑器通过 `remoteKey`（`key:<projectKey>` 优先，否则 `url:<去除#hash后的规范化URL>`）在 `BrowserWorkspaceRegistry` 中查找已关联的持久化工作区。
- **首次访问**：拉取完成后自动新建独立浏览器工作区，不覆盖用户原有工作区，并记录 `remoteSource` 元数据（可在工作区列表中查看悬停提示）。
- **再次访问或按 F5 刷新**：若未携带 `refresh=1`，直接复用已保存的本地工作区并定位深链目标（`pkg`/`com`），不会重复发起网络请求或覆盖本地编辑。
- **强制重拉（`&refresh=1`）**：若目标工作区已有未保存修改，受 `dirty` 守卫拦截；确认替换并导入成功后自动移除地址栏中的 `refresh` 参数。

### 5.2 导入弹窗内 URL 导入

通过启动页或「文件 / 工具栏 → 导入」打开「导入 FairyGUI 项目」弹窗后，可直接在「远程 URL」输入框粘贴 `.zip`、`manifest.json` 或 `.fairypackage` 链接并点击「拉取」：

- 拉取期间实时展示已下载字节数 / 文件进度，点击「取消拉取」可随时中止（`AbortController`）。
- 下载完成后先展示工程根路径、文件数、包摘要或缺失外部包告警，**确认前不会修改工作区**。
- 可通过复选框自由切换 **「导入到新建工作区（保留当前工作区）」** 或 **替换当前工作区**。

## 6. 错误码与故障排查

| 错误码 (`RemoteProjectImportErrorCode`) | 常见原因 | 排查建议 |
| --- | --- | --- |
| `invalid_url` | URL 为空、语法非法或包含 `user:pass@` 凭据 | 检查链接格式并移除内嵌账号密码；含参数时做好 URL 编码 |
| `unsupported_protocol` | 使用了非 `https:` 协议、HTTPS 页请求外部 HTTP，或 Manifest 子资源发生跨源重定向 | 改用 HTTPS 直链；确保 Manifest 子资源与 `manifest.json` 同源且无跨源 301/302 |
| `network_or_cors` | 断网、目标域名不可达或服务器未配置 CORS | 在服务端添加 `Access-Control-Allow-Origin` 响应头并确认浏览器控制台无 CORS 报错 |
| `http_error` | 服务端返回非 2xx 状态码（如 `403`/`404`/`500`） | 核对文件直链路径、访问权限与签名是否过期 |
| `timeout` | 单次请求超过 60 秒 | 检查 CDN/源站响应速度或拆分超大文件 |
| `cancelled` | 用户手动取消拉取或取消跨源确认 | 正常中止，可随时重新触发 |
| `size_limit` | 超过归档 128 MB / Manifest 8 MB / 单文件 64 MB / 总量 256 MB / 10,000 文件上限 | 剔除未使用的临时资产或压缩高分辨率图片 |
| `html_response` | 响应内容以 `<!doctype html>`/`<html>` 开头或 `Content-Type: text/html` | 确认提供的是文件直链而非网页预览页、登录页或 SPA 404 回退页 |
| `unsupported_format` | 内容既非合法 ZIP 也非 JSON 对象，或与显式 `format=` 参数不符 | 核对 `format` 参数值与文件实际内容 |
| `invalid_manifest` | `manifest.json` 语法错误、`schemaVersion !== 1`、路径不安全、`totals` 不一致或跨源子资源 | 使用 `npx ofgui manifest <projectDir> --strict` 重新生成并校验 |
| `invalid_project` | ZIP 缺 `.fairy`、单包缺 `package.xml`、结构校验失败或非法分支名 | 确认压缩包为完整 FairyGUI 工程或标准单包 |
| `integrity_mismatch` | 下载文件实际 SHA-256 与 `manifest.json` 声明不符，或当前环境不支持 Web Crypto | 重新生成 `manifest.json` 并确保托管文件与清单同步发布；确保在 HTTPS 或 localhost 安全上下文运行 |
