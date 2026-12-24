import {
    isDirectoryPickerAbortError,
    isProjectImportCancelledError,
    type BrowserProjectImportResult,
} from "../services/BrowserProjectImport";
import {
    bindModalDialogLifecycle,
    createDialogButton,
    setOverflowText,
    type ModalDialogLifecycle,
} from "../ui/EditorFormControls";

type ProjectImportDialogCallbacks = {
    applyImport: (
        picked: BrowserProjectImportResult,
        label: string,
        options?: { createNewWorkspace?: boolean },
    ) => Promise<boolean>;
    onError: (label: string, error: unknown) => void;
    pickDirectory: () => Promise<BrowserProjectImportResult>;
    pickDirectoryCompat?: () => Promise<BrowserProjectImportResult>;
    pickZip: () => Promise<BrowserProjectImportResult>;
    pickUrl?: (
        rawUrl: string,
        options: {
            signal: AbortSignal;
            onProgress: (message: string, percent?: number) => void;
        },
    ) => Promise<BrowserProjectImportResult>;
    setDebugAttribute: (name: string, value: string) => void;
    setStatus: (message: string) => void;
    showWorkspace: () => void;
};

type ProjectImportPreviewDetails = {
    line1?: string;
    line2?: string;
    line3?: string;
    line3Color?: string;
};

export class ProjectImportDialog {
    private window: fgui.Window | null = null;
    private dialogContent: fgui.GComponent | null = null;
    private lifecycle: ModalDialogLifecycle | null = null;
    private pending: BrowserProjectImportResult | null = null;
    private urlInput: fgui.GTextInput | null = null;
    private urlFetchButton: fgui.GButton | null = null;
    private urlProgressBar: fgui.GProgressBar | null = null;
    private urlProgressIndeterminate = false;
    private urlProgressValue = 12;
    private urlProgressDirection = 1;
    private urlProgressTimerRunning = false;
    private createNewWorkspaceCheckbox: fgui.GButton | null = null;
    private activeUrlAbortController: AbortController | null = null;
    private interactionToken = 0;
    private importing = false;

    constructor(
        private readonly mainView: fgui.GComponent,
        private readonly callbacks: ProjectImportDialogCallbacks,
    ) {}

    show(): void {
        this.callbacks.showWorkspace();
        this.ensureOpen();
        this.abortActiveUrlFetch();
        this.pending = null;
        this.layout();
        this.syncTargetModeUi();
        this.render(
            "选择文件夹、ZIP，或输入远程 URL 拉取工程。",
            { line3: "支持 .zip、manifest.json 与单包 .fairypackage；确认前不改动工作区。" },
        );
    }

    close(): void {
        if (this.importing) return;
        this.abortActiveUrlFetch();
        this.interactionToken += 1;
        if (!this.window) return;
        const lifecycle = this.lifecycle;
        if (lifecycle) {
            lifecycle.close();
        } else {
            this.window.dispose();
            this.clearWindowState();
        }
    }

    layout(): void {
        if (!this.window) return;
        void this.mainView;
        this.window.centerOn(fgui.GRoot.inst, true);
    }

    setCreateNewWorkspace(enabled: boolean): void {
        if (this.createNewWorkspaceCheckbox) {
            this.createNewWorkspaceCheckbox.selected = enabled;
        }
        this.syncTargetModeUi();
    }

    getCreateNewWorkspace(): boolean {
        return Boolean(this.createNewWorkspaceCheckbox?.selected);
    }

    setUrlInput(rawUrl: string): void {
        if (this.urlInput) {
            this.urlInput.text = rawUrl;
        }
    }

    pickDirectory(): void {
        this.abortActiveUrlFetch();
        void this.pick(
            "Folder",
            "等待选择 FairyGUI 工程文件夹...",
            "Project folder import waiting for selection.",
            "Folder import ready for confirmation.",
            "Project folder selected. Confirm import to apply.",
            this.callbacks.pickDirectory(),
        );
    }

    pickDirectoryCompat(): void {
        if (!this.callbacks.pickDirectoryCompat) return;
        this.abortActiveUrlFetch();
        void this.pick(
            "兼容目录",
            "等待通过兼容模式选择 FairyGUI 工程文件夹...",
            "Project folder compat import waiting for selection.",
            "Folder compat import ready for confirmation.",
            "Project folder selected (read-only compat mode). Confirm import to apply.",
            this.callbacks.pickDirectoryCompat(),
        );
    }

    pickZip(): void {
        this.abortActiveUrlFetch();
        void this.pick(
            "ZIP",
            "等待选择 FairyGUI 工程 ZIP...",
            "Project ZIP import waiting for selection.",
            "ZIP import ready for confirmation.",
            "Project ZIP selected. Confirm import to apply.",
            this.callbacks.pickZip(),
        );
    }

    pickUrl(rawUrl?: string): void {
        if (!this.callbacks.pickUrl) return;
        if (this.activeUrlAbortController) {
            this.abortActiveUrlFetch();
            return;
        }
        this.ensureOpen();
        const url = (rawUrl !== undefined ? rawUrl : this.urlInput?.text || "").trim();
        if (!url) {
            this.pending = null;
            this.render("请先输入远程工程 URL（支持 .zip / manifest.json / .fairypackage）。");
            this.callbacks.setStatus("URL import requires a valid URL.");
            return;
        }
        if (this.urlInput && rawUrl !== undefined) {
            this.urlInput.text = url;
        }
        const abortController = new AbortController();
        this.activeUrlAbortController = abortController;
        this.updateUrlFetchButtonState(true);
        this.showUrlProgress(undefined);
        const token = this.interactionToken + 1;
        const promise = this.callbacks.pickUrl(url, {
            signal: abortController.signal,
            onProgress: (message, percent) => {
                if (token !== this.interactionToken || this.activeUrlAbortController !== abortController) return;
                this.showUrlProgress(percent);
                this.render(message, {
                    line1: `来源地址：${url}`,
                    line3: "可点击“取消拉取”中止下载。",
                });
                this.callbacks.setStatus(message);
            },
        }).finally(() => {
            if (this.activeUrlAbortController === abortController) {
                this.activeUrlAbortController = null;
                this.updateUrlFetchButtonState(false);
                this.hideUrlProgress();
            }
        });
        void this.pick(
            "URL",
            "正在连接远程工程 URL...",
            `Project URL import started: ${url}`,
            "URL import ready for confirmation.",
            "Remote project downloaded. Confirm import to apply.",
            promise,
        );
    }

    private ensureOpen(): void {
        if (this.window) return;
        const windowDialog = new fgui.Window();
        windowDialog.modal = true;
        windowDialog.name = "projectImportDialogHost";
        const dialog = fgui.UIPackage.createObject("Builder", "CreateProjectDialog").asCom;
        dialog.name = "projectImportDialog";
        this.configure(dialog);
        windowDialog.contentPane = dialog;
        this.window = windowDialog;
        this.dialogContent = dialog;
        this.lifecycle = bindModalDialogLifecycle(windowDialog, {
            eventOwner: this,
            onDispose: () => this.clearWindowState(),
        });
        windowDialog.show();
        windowDialog.centerOn(fgui.GRoot.inst, true);
    }

    private clearWindowState(): void {
        this.abortActiveUrlFetch();
        this.hideUrlProgress();
        this.interactionToken += 1;
        this.window = null;
        this.dialogContent = null;
        this.lifecycle = null;
        this.pending = null;
        this.urlInput = null;
        this.urlFetchButton = null;
        this.urlProgressBar = null;
        this.createNewWorkspaceCheckbox = null;
        this.callbacks.setDebugAttribute("data-fairy-editor-workspace-import-dialog", "closed");
        this.callbacks.setDebugAttribute("data-fairy-editor-workspace-pending-import", "false");
    }

    private configure(dialog: fgui.GComponent): void {
        dialog.setSize(500, 336);
        const frame = dialog.getChild("frame");
        if (frame) frame.asLabel.title = "导入 FairyGUI 项目";
        this.setText(dialog, "n15", "导入来源");
        this.setText(dialog, "n16", "项目文件");
        this.setText(dialog, "n20", "目标");
        dialog.getChild("n20")?.setXY(8, 145);
        this.setInput(dialog, "name", "未选择");
        this.setInput(dialog, "path", "-");
        dialog.getChild("name")?.setSize(396, 20);
        dialog.getChild("path")?.setSize(244, 20);

        const folderButton = dialog.getChild("btnBrowse").asButton;
        folderButton.title = "文件夹";
        folderButton.setXY(344, 57);
        folderButton.setSize(68, 24);
        folderButton.onClick(this, this.pickDirectory);

        const zipButton = createDialogButton(
            dialog,
            "projectImportZip",
            "ZIP",
            420,
            57,
            68,
            24,
        );
        zipButton.onClick(this, this.pickZip);

        const urlLabel = new fgui.GTextField();
        urlLabel.name = "projectImportUrlLabel";
        urlLabel.fontSize = 12;
        urlLabel.color = "#bdbdbd";
        urlLabel.align = "center";
        urlLabel.singleLine = true;
        urlLabel.text = "远程 URL";
        urlLabel.setXY(8, 89);
        urlLabel.setSize(80, 18);
        dialog.addChild(urlLabel);

        const urlInputHost = fgui.UIPackage.createObject("Basic", "TextInput").asCom;
        urlInputHost.name = "projectImportUrlInput";
        urlInputHost.setXY(92, 88);
        urlInputHost.setSize(320, 20);
        urlInputHost.touchable = Boolean(this.callbacks.pickUrl);
        urlInputHost.grayed = !this.callbacks.pickUrl;
        dialog.addChild(urlInputHost);
        const urlInput = (urlInputHost as unknown as { input?: fgui.GTextInput }).input
            || urlInputHost.getChild("title").asTextInput;
        urlInput.text = "";
        urlInput.fontSize = 12;
        urlInput.color = this.callbacks.pickUrl ? "#ffffff" : "#878787";
        urlInput.editable = Boolean(this.callbacks.pickUrl);
        urlInput.tooltips = "输入工程 .zip、manifest.json 或单包 .fairypackage 的 URL";
        this.urlInput = urlInput;

        const urlFetchButton = createDialogButton(
            dialog,
            "projectImportUrlFetch",
            "拉取",
            420,
            86,
            68,
            24,
        );
        urlFetchButton.touchable = Boolean(this.callbacks.pickUrl);
        urlFetchButton.grayed = !this.callbacks.pickUrl;
        urlFetchButton.tooltips = "从远程 URL 拉取 FairyGUI 工程并预览";
        urlFetchButton.onClick(this, () => this.pickUrl());
        this.urlFetchButton = urlFetchButton;

        const modeCheckbox = dialog.getChild("shouldCreateSubFolder").asButton;
        modeCheckbox.title = "导入到新建工作区（保留当前工作区）";
        modeCheckbox.selected = false;
        modeCheckbox.touchable = true;
        modeCheckbox.setXY(92, 117);
        modeCheckbox.setSize(286, 19);
        modeCheckbox.onClick(this, this.syncTargetModeUi);
        this.createNewWorkspaceCheckbox = modeCheckbox;

        const targetSelector = dialog.getChild("type");
        if (targetSelector) targetSelector.visible = false;

        this.addLine(
            dialog,
            "projectImportTarget",
            "替换当前浏览器工作区",
            92,
            145,
            396,
            "#bdbdbd",
        );
        if (this.callbacks.pickDirectoryCompat) {
            const compatDirButton = createDialogButton(
                dialog,
                "projectImportCompatDir",
                "兼容目录",
                386,
                114,
                102,
                24,
            );
            compatDirButton.tooltips = "使用浏览器兼容模式只读选择工程文件夹（当目录授权被拦截或受系统目录限制时使用）";
            compatDirButton.onClick(this, this.pickDirectoryCompat);
        }
        this.addLine(dialog, "projectImportPreview0", "项目：尚未选择", 92, 174, 396, "#ffffff");
        this.addLine(dialog, "projectImportPreview1", "工程文件：-", 92, 192, 396, "#bdbdbd");
        this.addLine(dialog, "projectImportPreview2", "内容：-", 92, 210, 396, "#bdbdbd");
        this.addLine(
            dialog,
            "projectImportPreview3",
            "导入前不会修改当前工作区。",
            92,
            228,
            396,
            "#8ccf7e",
        );

        const rawProgress = fgui.UIPackage.createObject("Basic", "ProgressBar");
        const progressBar = rawProgress?.asProgress || null;
        if (progressBar) {
            progressBar.name = "projectImportUrlProgress";
            progressBar.setXY(92, 252);
            progressBar.setSize(396, 14);
            progressBar.max = 100;
            progressBar.value = 0;
            progressBar.visible = false;
            dialog.addChild(progressBar);
            this.urlProgressBar = progressBar;
        }

        const okButton = dialog.getChild("ok").asButton;
        okButton.name = "projectImportConfirm";
        okButton.title = "导入";
        okButton.setXY(154, 276);
        okButton.onClick(this, this.confirm);
        const cancelButton = dialog.getChild("cancel").asButton;
        cancelButton.name = "projectImportCancel";
        cancelButton.title = "取消";
        cancelButton.setXY(272, 276);
        cancelButton.onClick(this, this.close);
    }

    private syncTargetModeUi(): void {
        const dialog = this.getContent();
        const createNew = this.getCreateNewWorkspace();
        if (dialog) {
            this.setText(
                dialog,
                "projectImportTarget",
                createNew ? "新建浏览器工作区（保留当前工作区）" : "替换当前浏览器工作区",
            );
        }
        this.callbacks.setDebugAttribute(
            "data-fairy-editor-workspace-import-mode",
            createNew ? "new" : "replace",
        );
    }

    private abortActiveUrlFetch(): void {
        const controller = this.activeUrlAbortController;
        if (!controller) return;
        this.activeUrlAbortController = null;
        controller.abort();
        this.updateUrlFetchButtonState(false);
        this.hideUrlProgress();
    }

    private showUrlProgress(percent?: number): void {
        const bar = this.urlProgressBar;
        if (!bar) return;
        bar.visible = true;
        if (typeof percent === "number" && Number.isFinite(percent)) {
            this.stopUrlProgressPulse();
            bar.value = Math.max(0, Math.min(100, Math.round(percent)));
            return;
        }
        this.urlProgressIndeterminate = true;
        if (!this.urlProgressTimerRunning && typeof Laya !== "undefined" && typeof Laya.timer?.frameLoop === "function") {
            this.urlProgressTimerRunning = true;
            Laya.timer.frameLoop(1, this, this.tickUrlProgressPulse);
        }
    }

    private hideUrlProgress(): void {
        this.stopUrlProgressPulse();
        if (this.urlProgressBar) {
            this.urlProgressBar.visible = false;
            this.urlProgressBar.value = 0;
        }
    }

    private stopUrlProgressPulse(): void {
        this.urlProgressIndeterminate = false;
        if (!this.urlProgressTimerRunning) return;
        this.urlProgressTimerRunning = false;
        if (typeof Laya !== "undefined" && typeof Laya.timer?.clear === "function") {
            Laya.timer.clear(this, this.tickUrlProgressPulse);
        }
    }

    private tickUrlProgressPulse(): void {
        const bar = this.urlProgressBar;
        if (!this.urlProgressIndeterminate || !bar || bar.isDisposed) {
            this.stopUrlProgressPulse();
            return;
        }
        this.urlProgressValue += this.urlProgressDirection * 1.4;
        if (this.urlProgressValue >= 92) {
            this.urlProgressValue = 92;
            this.urlProgressDirection = -1;
        } else if (this.urlProgressValue <= 8) {
            this.urlProgressValue = 8;
            this.urlProgressDirection = 1;
        }
        bar.value = this.urlProgressValue;
    }

    private updateUrlFetchButtonState(fetching: boolean): void {
        if (!this.urlFetchButton) return;
        this.urlFetchButton.title = fetching ? "取消拉取" : "拉取";
    }

    private render(message: string, details?: ProjectImportPreviewDetails): void {
        const dialog = this.getContent();
        if (!dialog) return;
        const pending = this.pending;
        this.setInput(
            dialog,
            "name",
            pending
                ? `${formatImportSourceDetail(pending.imported)}: ${pending.imported.sourceName}`
                : "未选择",
        );
        this.setInput(dialog, "path", pending ? pending.imported.fairyPath : "-");
        this.setText(
            dialog,
            "projectImportPreview0",
            pending ? `项目：${pending.imported.sourceName}` : message,
        );
        this.setText(
            dialog,
            "projectImportPreview1",
            pending ? `工程文件：${pending.imported.fairyPath}` : (details?.line1 ?? "工程文件：-"),
        );
        this.setText(
            dialog,
            "projectImportPreview2",
            pending
                ? formatImportContentSummary(pending.imported)
                : (details?.line2 ?? "内容：-"),
        );
        const preview3 = dialog.getChild("projectImportPreview3")?.asTextField;
        const hasMissingExternal = Boolean(pending?.imported.missingExternalPackageIds?.length);
        if (preview3) {
            preview3.color = hasMissingExternal
                ? "#f0c36d"
                : (details?.line3Color ?? "#8ccf7e");
        }
        this.setText(
            dialog,
            "projectImportPreview3",
            pending
                ? formatRuntimeBundlePreview(pending)
                : (details?.line3 ?? "选择或拉取后可核对项目文件、内容和保存方式。"),
        );

        const confirmButton = dialog.getChild("projectImportConfirm").asButton;
        confirmButton.grayed = !pending;
        confirmButton.touchable = !!pending;
        this.callbacks.setDebugAttribute("data-fairy-editor-workspace-import-dialog", "open");
        this.callbacks.setDebugAttribute(
            "data-fairy-editor-workspace-pending-import",
            pending ? "true" : "false",
        );
        this.callbacks.setDebugAttribute(
            "data-fairy-editor-workspace-pending-import-source",
            pending?.imported.source || "",
        );
        this.callbacks.setDebugAttribute(
            "data-fairy-editor-workspace-pending-import-fairy",
            pending?.imported.fairyPath || "",
        );
        this.callbacks.setDebugAttribute(
            "data-fairy-editor-workspace-pending-import-files",
            pending ? String(pending.imported.fileCount) : "",
        );
        this.callbacks.setDebugAttribute(
            "data-fairy-editor-workspace-pending-runtime-bundle",
            pending?.files.some((file) => file.path === ".fairygui-runtime/manifest.json")
                ? "prepared"
                : pending ? "missing" : "",
        );
    }

    private async pick(
        label: string,
        waitingMessage: string,
        waitingStatus: string,
        readyMessage: string,
        readyStatus: string,
        picked: Promise<BrowserProjectImportResult>,
    ): Promise<void> {
        const token = ++this.interactionToken;
        try {
            this.ensureOpen();
            this.pending = null;
            this.render(waitingMessage);
            this.callbacks.setStatus(waitingStatus);
            const result = await picked;
            if (token !== this.interactionToken) return;
            this.pending = result;
            this.render(readyMessage);
            this.callbacks.setStatus(readyStatus);
        } catch (error) {
            if (token !== this.interactionToken) return;
            this.pending = null;
            if (isDirectoryPickerAbortError(error)) {
                this.render("已取消文件夹选择（或浏览器中止了目录授权）。", {
                    line1: "提示：请使用桌面 Chrome/Edge，并避免桌面/下载等受保护目录。",
                    line2: this.callbacks.pickDirectoryCompat
                        ? "可点右侧“兼容目录”只读导入，或将工程打包为 .zip 后点“ZIP”。"
                        : "可将工程移至普通工作目录重试，或打包为 .zip 后点“ZIP”。",
                });
                this.callbacks.setStatus("已取消文件夹选择；若被浏览器拦截可改用兼容目录或 ZIP 导入。");
                return;
            }
            if (isProjectImportCancelledError(error)) {
                this.render(label === "URL" ? "已取消 URL 拉取。" : `已取消 ${label} 选择。`, {
                    line2: label === "URL"
                        ? "提示：可修改 URL 后重新点击“拉取”。"
                        : "提示：若未弹出选择框或被拦截，请改用桌面 Chrome/Edge 重试。",
                });
                this.callbacks.setStatus(`已取消 ${label} 导入选择。`);
                return;
            }
            this.render(`选择失败：${error instanceof Error ? error.message : String(error)}`, {
                line2: label === "URL"
                    ? "提示：悬停上方文字查看详情；请确认 URL 可跨域访问（CORS）且为 .zip / manifest.json / .fairypackage。"
                    : "提示：悬停上方文字可查看完整错误，确认工程含 .fairy 后重试。",
            });
            this.callbacks.onError(label, error);
        }
    }

    private async confirm(): Promise<void> {
        if (!this.pending) {
            this.render("请先选择 FairyGUI 工程文件夹或 ZIP。");
            this.callbacks.setStatus("Project import requires a selected source.");
            return;
        }
        const pending = this.pending;
        this.importing = true;
        const dialog = this.getContent();
        const cancel = dialog?.getChild("projectImportCancel").asButton;
        if (cancel) {
            cancel.title = "导入中";
            cancel.grayed = true;
            cancel.touchable = false;
        }
        this.render(`正在导入 ${pending.imported.fileCount} 个文件...`);
        if (typeof this.window?.showModalWait === "function") {
            this.window.showModalWait();
        }
        try {
            const applied = await this.callbacks.applyImport(
                pending,
                formatImportSourceDetail(pending.imported),
                { createNewWorkspace: this.getCreateNewWorkspace() },
            );
            if (applied) {
                this.importing = false;
                if (typeof this.window?.closeModalWait === "function") {
                    this.window.closeModalWait();
                }
                this.close();
            }
        } finally {
            this.importing = false;
            if (typeof this.window?.closeModalWait === "function") {
                this.window.closeModalWait();
            }
            if (cancel && this.window) {
                cancel.title = "取消";
                cancel.grayed = false;
                cancel.touchable = true;
            }
        }
    }

    private getContent(): fgui.GComponent | null {
        return this.dialogContent;
    }

    private addLine(
        dialog: fgui.GComponent,
        name: string,
        text: string,
        x: number,
        y: number,
        width: number,
        color: string,
    ): void {
        const line = new fgui.GTextField();
        line.name = name;
        line.fontSize = 12;
        line.color = color;
        if (typeof fgui !== "undefined" && typeof fgui.AutoSizeType?.None === "number") {
            line.autoSize = fgui.AutoSizeType.None;
        }
        line.setXY(x, y);
        line.setSize(width, 18);
        setOverflowText(line, text);
        dialog.addChild(line);
    }

    private setText(dialog: fgui.GComponent, childName: string, text: string): void {
        const child = dialog.getChild(childName);
        if (child) setOverflowText(child.asTextField, text);
    }

    private setInput(dialog: fgui.GComponent, childName: string, text: string): void {
        const child = dialog.getChild(childName);
        if (!child) return;
        const input = child.asCom.getChild("title").asTextInput;
        setOverflowText(input, text);
        child.tooltips = text;
        input.editable = false;
        input.color = "#bdbdbd";
    }
}

export function formatImportSource(
    source: BrowserProjectImportResult["imported"]["source"],
): string {
    if (source === "zip") return "ZIP";
    if (source === "url") return "URL";
    return "Folder";
}

export function formatImportSourceDetail(
    imported: BrowserProjectImportResult["imported"],
): string {
    if (imported.source === "url") {
        if (imported.remoteFormat === "manifest") return "URL (Manifest)";
        if (imported.remoteFormat === "fairypackage") return "URL (FairyPackage)";
        return "URL (ZIP)";
    }
    return formatImportSource(imported.source);
}

export function formatRuntimeBundlePreview(pending: BrowserProjectImportResult): string {
    const missingExternal = pending.imported.missingExternalPackageIds || [];
    if (missingExternal.length > 0) {
        return `⚠ 缺失外部包 ID：${missingExternal.join(", ")}（仍可独立打开编辑）`;
    }
    const runtimeFiles = pending.files.filter((file) => file.path.startsWith(".fairygui-runtime/"));
    const writeback = pending.directoryHandle
        ? "保存时可写回所选文件夹。"
        : "保存到浏览器后可导出 ZIP。";
    return runtimeFiles.some((file) => file.path === ".fairygui-runtime/manifest.json")
        ? `运行预览：已包含发布资源（${runtimeFiles.length} 个文件）；${writeback}`
        : `运行预览：保存并发布后可用；${writeback}`;
}

export function formatImportContentSummary(
    imported: BrowserProjectImportResult["imported"],
): string {
    const pkgSummary = imported.manifestPackages?.length
        ? `，${imported.manifestPackages.length} 个包（${imported.manifestPackages.slice(0, 3).map((pkg) => pkg.name).join("、")}${imported.manifestPackages.length > 3 ? "…" : ""}）`
        : "";
    return `内容：${imported.fileCount} 个文件${pkgSummary}，${formatFileSize(imported.totalBytes)}`;
}

export function formatFileSize(bytes: number): string {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
