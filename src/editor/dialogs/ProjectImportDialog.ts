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
    applyImport: (picked: BrowserProjectImportResult, label: string) => Promise<boolean>;
    onError: (label: string, error: unknown) => void;
    pickDirectory: () => Promise<BrowserProjectImportResult>;
    pickDirectoryCompat?: () => Promise<BrowserProjectImportResult>;
    pickZip: () => Promise<BrowserProjectImportResult>;
    setDebugAttribute: (name: string, value: string) => void;
    setStatus: (message: string) => void;
    showWorkspace: () => void;
};

type ProjectImportPreviewDetails = {
    line1?: string;
    line2?: string;
    line3?: string;
};

export class ProjectImportDialog {
    private window: fgui.Window | null = null;
    private dialogContent: fgui.GComponent | null = null;
    private lifecycle: ModalDialogLifecycle | null = null;
    private pending: BrowserProjectImportResult | null = null;
    private interactionToken = 0;
    private importing = false;

    constructor(
        private readonly mainView: fgui.GComponent,
        private readonly callbacks: ProjectImportDialogCallbacks,
    ) {}

    show(): void {
        this.callbacks.showWorkspace();
        this.ensureOpen();
        this.pending = null;
        this.layout();
        this.render(
            "请选择 FairyGUI 工程文件夹或 ZIP。导入前会先预览，确认后才替换浏览器工作区。",
        );
    }

    close(): void {
        if (this.importing) return;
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

    pickDirectory(): void {
        void this.pick(
            "Folder",
            "等待选择 FairyGUI 工程文件夹...",
            "Project folder import waiting for selection.",
            "Folder import ready for confirmation.",
            "Project folder selected. Confirm import to replace the current workspace.",
            this.callbacks.pickDirectory(),
        );
    }

    pickDirectoryCompat(): void {
        if (!this.callbacks.pickDirectoryCompat) return;
        void this.pick(
            "兼容目录",
            "等待通过兼容模式选择 FairyGUI 工程文件夹...",
            "Project folder compat import waiting for selection.",
            "Folder compat import ready for confirmation.",
            "Project folder selected (read-only compat mode). Confirm import to replace the current workspace.",
            this.callbacks.pickDirectoryCompat(),
        );
    }

    pickZip(): void {
        void this.pick(
            "ZIP",
            "等待选择 FairyGUI 工程 ZIP...",
            "Project ZIP import waiting for selection.",
            "ZIP import ready for confirmation.",
            "Project ZIP selected. Confirm import to replace the current workspace.",
            this.callbacks.pickZip(),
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
        this.interactionToken += 1;
        this.window = null;
        this.dialogContent = null;
        this.lifecycle = null;
        this.pending = null;
        this.callbacks.setDebugAttribute("data-fairy-editor-workspace-import-dialog", "closed");
        this.callbacks.setDebugAttribute("data-fairy-editor-workspace-pending-import", "false");
    }

    private configure(dialog: fgui.GComponent): void {
        const frame = dialog.getChild("frame");
        if (frame) frame.asLabel.title = "导入 FairyGUI 项目";
        this.setText(dialog, "n15", "导入来源");
        this.setText(dialog, "n16", "项目文件");
        this.setText(dialog, "n20", "目标");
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

        const replaceCheckbox = dialog.getChild("shouldCreateSubFolder").asButton;
        replaceCheckbox.title = "导入后替换当前工作区内容";
        replaceCheckbox.selected = true;
        replaceCheckbox.touchable = false;
        replaceCheckbox.setSize(360, 19);
        const targetSelector = dialog.getChild("type");
        if (targetSelector) targetSelector.visible = false;

        this.addLine(
            dialog,
            "projectImportTarget",
            "当前浏览器工作区",
            93,
            116,
            this.callbacks.pickDirectoryCompat ? 284 : 380,
            "#bdbdbd",
        );
        if (this.callbacks.pickDirectoryCompat) {
            const compatDirButton = createDialogButton(
                dialog,
                "projectImportCompatDir",
                "兼容目录",
                386,
                113,
                102,
                24,
            );
            compatDirButton.tooltips = "使用浏览器兼容模式只读选择工程文件夹（当目录授权被拦截或受系统目录限制时使用）";
            compatDirButton.onClick(this, this.pickDirectoryCompat);
        }
        this.addLine(dialog, "projectImportPreview0", "项目：尚未选择", 92, 148, 396, "#ffffff");
        this.addLine(dialog, "projectImportPreview1", "工程文件：-", 92, 166, 396, "#bdbdbd");
        this.addLine(dialog, "projectImportPreview2", "内容：-", 92, 184, 396, "#bdbdbd");
        this.addLine(
            dialog,
            "projectImportPreview3",
            "导入前不会修改当前工作区。",
            92,
            202,
            396,
            "#8ccf7e",
        );

        const okButton = dialog.getChild("ok").asButton;
        okButton.name = "projectImportConfirm";
        okButton.title = "导入";
        okButton.onClick(this, this.confirm);
        const cancelButton = dialog.getChild("cancel").asButton;
        cancelButton.name = "projectImportCancel";
        cancelButton.title = "取消";
        cancelButton.onClick(this, this.close);
    }

    private render(message: string, details?: ProjectImportPreviewDetails): void {
        const dialog = this.getContent();
        if (!dialog) return;
        const pending = this.pending;
        this.setInput(
            dialog,
            "name",
            pending
                ? `${formatImportSource(pending.imported.source)}: ${pending.imported.sourceName}`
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
                ? `内容：${pending.imported.fileCount} 个文件，${formatFileSize(pending.imported.totalBytes)}`
                : (details?.line2 ?? "内容：-"),
        );
        this.setText(
            dialog,
            "projectImportPreview3",
            pending
                ? formatRuntimeBundlePreview(pending)
                : (details?.line3 ?? "选择后可核对项目文件、内容和保存方式。"),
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
                this.render(`已取消 ${label} 选择。`, {
                    line2: "提示：若未弹出选择框或被拦截，请改用桌面 Chrome/Edge 重试。",
                });
                this.callbacks.setStatus(`已取消 ${label} 导入选择。`);
                return;
            }
            this.render(`选择失败：${error instanceof Error ? error.message : String(error)}`, {
                line2: "提示：悬停上方文字可查看完整错误，确认工程含 .fairy 后重试。",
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
        try {
            if (await this.callbacks.applyImport(pending, formatImportSource(pending.imported.source))) {
                this.importing = false;
                this.close();
            }
        } finally {
            this.importing = false;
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
    return source === "zip" ? "ZIP" : "Folder";
}

export function formatRuntimeBundlePreview(pending: BrowserProjectImportResult): string {
    const runtimeFiles = pending.files.filter((file) => file.path.startsWith(".fairygui-runtime/"));
    const writeback = pending.directoryHandle
        ? "保存时可写回所选文件夹。"
        : "保存到浏览器后可导出 ZIP。";
    return runtimeFiles.some((file) => file.path === ".fairygui-runtime/manifest.json")
        ? `运行预览：已包含发布资源（${runtimeFiles.length} 个文件）；${writeback}`
        : `运行预览：保存并发布后可用；${writeback}`;
}

export function formatFileSize(bytes: number): string {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
