import {
    DEFAULT_BROWSER_WORKSPACE_ID,
    type BrowserWorkspaceRegistryEntry,
} from "../runtime/BrowserWorkspaceRegistry";
import type {
    BrowserStorageQuotaSummary,
    WorkspaceIssueGuidance,
} from "../services/BrowserWorkspaceDiagnostics";
import type {
    WorkspaceRemoteImportConfirmRequest,
    WorkspaceRemoteImportProgressHandle,
    WorkspaceRemoteImportProgressUpdate,
} from "../modules/WorkspaceLifecycleModule";
import {
    addInspectorLine,
    bindModalDialogLifecycle,
    createEditorLoadingSpinner,
    createInspectorButton,
    prepareFixedConfirmDialog,
    setActionEnabled,
    setOverflowText,
} from "../ui/EditorFormControls";

export interface BrowserWorkspaceDialogContext {
    entries: BrowserWorkspaceRegistryEntry[];
    activeId: string;
    select(entry: BrowserWorkspaceRegistryEntry): void;
    create(): void;
    importProject?: () => void;
    getStorageQuota?: () => Promise<BrowserStorageQuotaSummary>;
    getQuarantineReasons?: (entries: BrowserWorkspaceRegistryEntry[]) => Promise<ReadonlyMap<string, string>>;
    getActiveDialog(): fgui.Window | null;
    setActiveDialog(dialog: fgui.Window | null): void;
    setDebugAttribute(name: string, value: string): void;
    setStatus(message: string): void;
    eventOwner: object;
}

export interface WorkspaceIssueGuidanceDialogContext {
    getActiveDialog(): fgui.Window | null;
    setActiveDialog(dialog: fgui.Window | null): void;
    setDebugAttribute(name: string, value: string): void;
    setStatus(message: string): void;
    importProject?: () => void;
    openWorkspaces?: () => void;
    retryConnect?: () => void;
    eventOwner: object;
}

export function showWorkspaceIssueGuidanceDialog(
    context: WorkspaceIssueGuidanceDialogContext,
    guidance: WorkspaceIssueGuidance,
): void {
    context.getActiveDialog()?.dispose();
    const dialog = new fgui.Window();
    dialog.modal = true;
    dialog.name = "browserWorkspaceGuidanceDialog";
    const expandedDetail = guidance.detail.includes("\n") || guidance.detail.length > 110;
    const detailHeight = expandedDetail ? 104 : 46;
    const contentHeight = expandedDetail ? 394 : 336;
    const buttonY = contentHeight - 46;
    const content = prepareFixedConfirmDialog(guidance.title, 580, contentHeight);
    dialog.contentPane = content;

    const summary = addInspectorLine(content, "workspaceGuidanceSummary", guidance.summary, 16, 34, 548, "#f0c36d");
    summary.singleLine = false;
    summary.setSize(548, 44);

    const stepsBox = new fgui.GGraph();
    stepsBox.name = "workspaceGuidanceStepsBackground";
    stepsBox.setXY(14, 84);
    stepsBox.setSize(552, 136);
    stepsBox.drawRect(1, "#292828", "#383838");
    content.addChild(stepsBox);

    const stepsText = addInspectorLine(
        content,
        "workspaceGuidanceSteps",
        guidance.steps.join("\n"),
        22,
        92,
        536,
        "#dcdcdc",
    );
    stepsText.singleLine = false;
    stepsText.setSize(536, 120);

    const detail = addInspectorLine(
        content,
        "workspaceGuidanceDetail",
        `诊断信息：${guidance.detail}`,
        16,
        228,
        548,
        "#999999",
    );
    detail.singleLine = false;
    detail.setSize(548, detailHeight);
    detail.tooltips = guidance.detail;

    const lifecycle = bindModalDialogLifecycle(dialog, {
        eventOwner: context.eventOwner,
        getActiveDialog: context.getActiveDialog,
        setActiveDialog: context.setActiveDialog,
    });

    let actionX = 14;
    if (guidance.actions.canReimport && context.importProject) {
        const reimport = createInspectorButton(content, "workspaceGuidanceReimport", "重新导入项目…", actionX, buttonY, 124);
        reimport.onClick(context.eventOwner, () => {
            lifecycle.close();
            context.importProject?.();
        });
        actionX += 132;
    }
    if (guidance.actions.canRetryConnect && context.retryConnect) {
        const retry = createInspectorButton(content, "workspaceGuidanceRetry", "重试连接", actionX, buttonY, 96);
        retry.onClick(context.eventOwner, () => {
            lifecycle.close();
            context.retryConnect?.();
        });
        actionX += 104;
    }
    if (guidance.actions.canSwitchWorkspace && context.openWorkspaces) {
        const switchWorkspace = createInspectorButton(content, "workspaceGuidanceSwitch", "切换工作区…", actionX, buttonY, 112);
        switchWorkspace.onClick(context.eventOwner, () => {
            lifecycle.close();
            context.openWorkspaces?.();
        });
    }
    const closeButton = createInspectorButton(content, "workspaceGuidanceClose", "关闭", 482, buttonY, 84);
    closeButton.onClick(context.eventOwner, lifecycle.close);

    context.setActiveDialog(dialog);
    dialog.show();
    dialog.centerOn(fgui.GRoot.inst, true);
    context.setDebugAttribute("data-fairy-editor-workspace-guidance", guidance.debugCode);
}

export function showBrowserWorkspaceDialog(context: BrowserWorkspaceDialogContext): void {
    context.getActiveDialog()?.dispose();
    const dialog = new fgui.Window();
    dialog.modal = true;
    dialog.name = "browserWorkspaceSelectorDialog";
    const content = prepareFixedConfirmDialog("浏览器工作区", 655, 540);
    dialog.contentPane = content;
    addInspectorLine(content, "workspaceDescription", "工作区隔离保存浏览器内项目文件、标签页和布局。", 14, 32, 625, "#bdbdbd");
    addInspectorLine(content, "workspaceBoundary", "Folder 绑定跟随当前工作区；关闭工作区不会删除文件或最近记录。", 14, 52, 625, "#878787");
    const listBackground = new fgui.GGraph();
    listBackground.name = "workspaceListBackground";
    listBackground.setXY(11, 78);
    listBackground.setSize(633, 350);
    listBackground.drawRect(1, "#292828", "#383838");
    content.addChild(listBackground);
    const list = new fgui.GList();
    list.name = "workspaceList";
    list.setXY(12, 79);
    list.setSize(631, 348);
    list.layout = fgui.ListLayoutType.SingleColumn;
    list.defaultItem = fgui.UIPackage.getItemURL("Builder", "RecentItem");
    (list as fgui.GList & { setupOverflow(value: fgui.OverflowType): void })
        .setupOverflow(fgui.OverflowType.Scroll);
    list.selectionMode = fgui.ListSelectionMode.Single;
    content.addChild(list);

    const quotaLine = addInspectorLine(
        content,
        "workspaceQuotaSummary",
        context.getStorageQuota ? "浏览器存储：正在读取空间配额…" : "浏览器存储：未提供配额估算。",
        14,
        436,
        625,
        "#bdbdbd",
    );
    const guidanceLine = addInspectorLine(
        content,
        "workspaceQuarantineHint",
        "提示：同一工作区由单标签页独占锁保护；被隔离的工作区可通过重新导入恢复。",
        14,
        458,
        625,
        "#878787",
    );

    const quarantineReasons = new Map<string, string>();
    const renderRows = (selectedId = context.activeId): void => {
        list.removeChildrenToPool();
        for (const entry of context.entries) {
            const item = list.addItemFromPool().asButton;
            item.setSize(list.width - 12, 30);
            item.data = entry;
            const title = item.asCom.getChild("title").asRichTextField;
            title.setXY(8, 3);
            title.setSize(220, 24);
            const displayName = entry.id === DEFAULT_BROWSER_WORKSPACE_ID ? "默认工作区" : entry.name;
            const quarantined = quarantineReasons.has(entry.id);
            title.text = `${entry.id === context.activeId ? "[当前] " : ""}${quarantined ? "[已隔离] " : ""}${displayName}`;
            const path = item.asCom.getChild("path").asTextField;
            path.setXY(232, 5);
            path.setSize(item.width - 238, 20);
            path.text = `工程：${entry.fairyPath} · 最近打开：${new Date(entry.lastOpenedAt).toLocaleString("zh-CN")}`;
            item.asCom.getChild("delete").visible = false;
            const reason = quarantineReasons.get(entry.id);
            item.tooltips = [
                `工作区 ID：${entry.id}`,
                path.text,
                entry.remoteSource?.url ? `远程来源：${entry.remoteSource.url}` : "",
                reason ? `隔离原因：${reason}` : "",
            ].filter(Boolean).join("\n");
            if (entry.id === selectedId) list.selectedIndex = list.numChildren - 1;
        }
        if (list.selectedIndex < 0 && list.numChildren > 0) list.selectedIndex = 0;
    };
    renderRows(context.activeId);

    const empty = addInspectorLine(content, "workspaceEmpty", "尚无可打开的工作区。", 24, 96, 600, "#878787");
    empty.visible = list.numChildren === 0;
    const create = createInspectorButton(content, "createWorkspace", "新建工作区…", 12, 492, 120);
    const reimport = createInspectorButton(content, "reimportWorkspace", "重新导入恢复…", 140, 492, 124);
    reimport.visible = Boolean(context.importProject);
    const open = createInspectorButton(content, "openWorkspace", "打开", 493, 492, 70);
    const cancel = createInspectorButton(content, "closeWorkspaceDialog", "关闭", 573, 492, 70);

    const selectedEntry = (): BrowserWorkspaceRegistryEntry | null => (
        list.selectedIndex >= 0
            ? list.getChildAt(list.selectedIndex).data as BrowserWorkspaceRegistryEntry | null
            : null
    );
    const syncSelectionHint = (): void => {
        const entry = selectedEntry();
        setActionEnabled(open, Boolean(entry));
        const reason = entry ? quarantineReasons.get(entry.id) : undefined;
        if (reason) {
            guidanceLine.color = "#f0c36d";
            setOverflowText(
                guidanceLine,
                `⚠ 所选工作区已隔离（${reason}）。请点击“重新导入恢复…”重新导入文件夹或 ZIP 解除隔离。`,
            );
        } else {
            guidanceLine.color = "#878787";
            setOverflowText(
                guidanceLine,
                "提示：同一工作区由单标签页独占锁保护；被隔离的工作区可通过重新导入恢复。",
            );
        }
    };
    syncSelectionHint();

    const lifecycle = bindModalDialogLifecycle(dialog, {
        eventOwner: context.eventOwner,
        getActiveDialog: context.getActiveDialog,
        setActiveDialog: context.setActiveDialog,
    });
    const close = (): void => lifecycle.close();
    create.onClick(context.eventOwner, () => {
        close();
        context.create();
    });
    reimport.onClick(context.eventOwner, () => {
        close();
        context.importProject?.();
    });
    list.on(fgui.Events.CLICK_ITEM, context.eventOwner, syncSelectionHint);
    open.onClick(context.eventOwner, () => {
        const entry = selectedEntry();
        if (!entry) {
            context.setStatus("请先选择一个工作区。");
            return;
        }
        close();
        context.select(entry);
    });
    cancel.onClick(context.eventOwner, close);
    context.setActiveDialog(dialog);
    dialog.show();
    dialog.centerOn(fgui.GRoot.inst, true);
    context.setDebugAttribute("data-fairy-editor-workspace-selector", String(context.entries.length));
    context.setStatus(`已打开工作区列表，共 ${context.entries.length} 项。`);

    if (context.getStorageQuota) {
        void context.getStorageQuota().then((quota) => {
            if (lifecycle.isDisposed()) return;
            quotaLine.color = quota.level === "critical"
                ? "#ff9b9b"
                : quota.level === "warning"
                    ? "#f0c36d"
                    : "#bdbdbd";
            setOverflowText(quotaLine, quota.summary);
            context.setDebugAttribute("data-fairy-editor-workspace-quota", quota.level);
        }).catch(() => {
            if (lifecycle.isDisposed()) return;
            setOverflowText(quotaLine, "浏览器存储：配额估算不可用。");
            context.setDebugAttribute("data-fairy-editor-workspace-quota", "unavailable");
        });
    }
    if (context.getQuarantineReasons) {
        void context.getQuarantineReasons(context.entries).then((reasons) => {
            if (lifecycle.isDisposed()) return;
            quarantineReasons.clear();
            for (const [id, reason] of reasons.entries()) quarantineReasons.set(id, reason);
            if (quarantineReasons.size > 0) {
                renderRows(selectedEntry()?.id || context.activeId);
                syncSelectionHint();
            }
        }).catch(() => undefined);
    }
}

export interface RemoteAssetConfirmDialogContext {
    getActiveDialog(): fgui.Window | null;
    setActiveDialog(dialog: fgui.Window | null): void;
    setDebugAttribute(name: string, value: string): void;
    setStatus(message: string): void;
    eventOwner: object;
}

export function showRemoteAssetConfirmDialog(
    context: RemoteAssetConfirmDialogContext,
    request: WorkspaceRemoteImportConfirmRequest,
): Promise<boolean> {
    context.getActiveDialog()?.dispose();
    return new Promise<boolean>((resolve) => {
        let settled = false;
        const finish = (confirmed: boolean): void => {
            if (settled) return;
            settled = true;
            context.setDebugAttribute(
                "data-fairy-editor-remote-confirm-dialog",
                confirmed ? "confirmed" : "cancelled",
            );
            resolve(confirmed);
        };

        const dialog = new fgui.Window();
        dialog.modal = true;
        dialog.name = "remoteAssetConfirmDialog";
        const rootWidth = fgui.GRoot.inst?.width || 580;
        const dialogWidth = Math.min(580, Math.max(460, Math.floor(rootWidth - 32)));
        const dialogHeight = 304;
        const contentInnerWidth = dialogWidth - 32;
        const boxWidth = dialogWidth - 28;
        const boxInnerWidth = boxWidth - 16;

        const content = prepareFixedConfirmDialog("确认从外部 URL 导入工程", dialogWidth, dialogHeight);
        dialog.contentPane = content;

        const actionHint = request.existingWorkspace
            ? `确认后将重新拉取并覆盖已关联的远程工作区“${request.existingWorkspace.name}”。`
            : "确认后将新建独立浏览器工作区导入，不会覆盖当前工作区。";
        const summary = new fgui.GTextField();
        summary.name = "remoteConfirmSummary";
        summary.fontSize = 12;
        summary.color = "#f0c36d";
        if (typeof fgui.AutoSizeType?.None === "number") {
            summary.autoSize = fgui.AutoSizeType.None;
        }
        summary.singleLine = false;
        summary.setXY(16, 34);
        summary.setSize(contentInnerWidth, 42);
        summary.text = `检测到跨源外部工程链接。仅在您确认后才会发起网络请求。${actionHint}`;
        content.addChild(summary);

        const infoBox = new fgui.GGraph();
        infoBox.name = "remoteConfirmInfoBackground";
        infoBox.setXY(14, 82);
        infoBox.setSize(boxWidth, 146);
        infoBox.drawRect(1, "#292828", "#383838");
        content.addChild(infoBox);

        const addFixedSingleLine = (name: string, text: string, y: number, color: string): fgui.GTextField => {
            const line = new fgui.GTextField();
            line.name = name;
            line.fontSize = 12;
            line.color = color;
            if (typeof fgui.AutoSizeType?.None === "number") {
                line.autoSize = fgui.AutoSizeType.None;
            }
            line.singleLine = true;
            line.setXY(22, y);
            line.setSize(boxInnerWidth, 20);
            setOverflowText(line, text);
            content.addChild(line);
            return line;
        };

        addFixedSingleLine("remoteConfirmOrigin", `来源域名：${request.resolved.origin}`, 92, "#ffffff");
        addFixedSingleLine("remoteConfirmPath", `资源路径：${request.resolved.pathname}`, 118, "#dcdcdc");
        addFixedSingleLine("remoteConfirmUrl", `完整链接：${request.resolved.normalizedUrl}`, 144, "#999999");

        const extraDetails: string[] = [];
        if (request.launch.format) extraDetails.push(`格式：${request.launch.format}`);
        if (request.launch.pkg) extraDetails.push(`目标包：${request.launch.pkg}`);
        if (request.launch.com) extraDetails.push(`目标组件：${request.launch.com}`);
        const extraText = extraDetails.length > 0
            ? extraDetails.join(" · ")
            : "自动识别工程 .zip / manifest.json / 单包 .fairypackage";
        addFixedSingleLine("remoteConfirmExtra", extraText, 170, "#8ccf7e");
        addFixedSingleLine(
            "remoteConfirmNote",
            "仅接受 HTTPS/同源资产；导入后仍会执行 OpenFairyGUI UAM 校验。",
            196,
            "#878787",
        );

        const lifecycle = bindModalDialogLifecycle(dialog, {
            eventOwner: context.eventOwner,
            getActiveDialog: context.getActiveDialog,
            setActiveDialog: context.setActiveDialog,
            onDispose: () => finish(false),
        });

        const buttonY = dialogHeight - 48;
        const cancelBtn = createInspectorButton(
            content,
            "confirmRemoteAssetImportCancel",
            "取消",
            dialogWidth - 94,
            buttonY,
            80,
        );
        const confirmBtn = createInspectorButton(
            content,
            "confirmRemoteAssetImportOk",
            "确认导入",
            dialogWidth - 194,
            buttonY,
            92,
        );
        confirmBtn.onClick(context.eventOwner, () => {
            finish(true);
            lifecycle.close();
        });
        cancelBtn.onClick(context.eventOwner, () => {
            finish(false);
            lifecycle.close();
        });

        context.setActiveDialog(dialog);
        dialog.show();
        dialog.centerOn(fgui.GRoot.inst, true);
        context.setDebugAttribute("data-fairy-editor-remote-confirm-dialog", "open");
        context.setStatus(`等待确认从外部来源 ${request.resolved.origin} 导入工程…`);
    });
}

export function showRemoteAssetProgressDialog(request: {
    title: string;
    detail: string;
    onCancel: () => void;
    setDebugAttribute?: (name: string, value: string) => void;
    eventOwner?: object;
}): WorkspaceRemoteImportProgressHandle {
    const dialogWidth = 440;
    const dialogHeight = 158;
    const progressDialog = new fgui.Window();
    progressDialog.modal = true;
    progressDialog.name = "remoteAssetImportWaitingDialog";

    const content = fgui.UIPackage.createObject("Builder", "DownloadDialog").asCom;
    content.setSize(dialogWidth, dialogHeight);
    const frame = content.getChild("frame");
    if (frame) {
        frame.setSize(dialogWidth, dialogHeight);
        frame.asLabel.title = request.title || "加载远程工程";
        const closeBtn = frame.asCom?.getChild("closeButton");
        if (closeBtn) closeBtn.visible = false;
    }

    const stateController = content.getController("c1");
    if (stateController) stateController.selectedIndex = 0;

    const statusField = content.getChild("n9")?.asTextField || null;
    if (statusField) {
        statusField.relations?.clearAll?.();
        statusField.fontSize = 12;
        statusField.color = "#dcdcdc";
        statusField.align = "center";
        statusField.valign = "middle";
        statusField.singleLine = true;
        if (typeof fgui.AutoSizeType?.None === "number") {
            statusField.autoSize = fgui.AutoSizeType.None;
        }
        statusField.setXY(20, 38);
        statusField.setSize(dialogWidth - 40, 20);
        setOverflowText(statusField, request.detail || request.title);
    }

    const progressBar = content.getChild("n8")?.asProgress || null;
    if (progressBar) {
        progressBar.relations?.clearAll?.();
        progressBar.setXY(24, 68);
        progressBar.setSize(dialogWidth - 48, 16);
        progressBar.max = 100;
        progressBar.value = 12;
    }

    const cancelButton = content.getChild("btnCancel")?.asButton || null;
    const owner = request.eventOwner || progressDialog;
    let closed = false;
    if (cancelButton) {
        cancelButton.relations?.clearAll?.();
        cancelButton.title = "取消";
        cancelButton.tooltips = "取消远程工程拉取";
        cancelButton.setXY(Math.round((dialogWidth - 96) / 2), 106);
        cancelButton.setSize(96, 26);
        cancelButton.onClick(owner, () => {
            if (closed) return;
            cancelButton.grayed = true;
            cancelButton.touchable = false;
            if (statusField) setOverflowText(statusField, "正在取消远程工程拉取…");
            request.onCancel();
        });
    }

    const finalizingField = content.getChild("n11")?.asTextField || null;
    if (finalizingField) {
        finalizingField.relations?.clearAll?.();
        finalizingField.fontSize = 13;
        finalizingField.color = "#e6e6e6";
        finalizingField.align = "left";
        finalizingField.valign = "middle";
        finalizingField.singleLine = true;
        if (typeof fgui.AutoSizeType?.None === "number") {
            finalizingField.autoSize = fgui.AutoSizeType.None;
        }
        finalizingField.setXY(62, 74);
        finalizingField.setSize(dialogWidth - 84, 24);
        setOverflowText(finalizingField, "正在导入并打开远程工程，请稍候…");
    }

    const spinner = createEditorLoadingSpinner(22);
    spinner.object.setXY(38, 86);
    spinner.object.visible = false;
    content.addChild(spinner.object);

    let indeterminate = true;
    let indeterminateValue = 12;
    let indeterminateDirection = 1;
    let pulseRunning = false;
    const pulseOwner = {};
    const tickIndeterminate = (): void => {
        if (closed || !indeterminate || !progressBar || progressBar.isDisposed) {
            stopIndeterminate();
            return;
        }
        indeterminateValue += indeterminateDirection * 1.4;
        if (indeterminateValue >= 92) {
            indeterminateValue = 92;
            indeterminateDirection = -1;
        } else if (indeterminateValue <= 8) {
            indeterminateValue = 8;
            indeterminateDirection = 1;
        }
        progressBar.value = indeterminateValue;
    };
    const startIndeterminate = (): void => {
        if (closed || pulseRunning || !progressBar || typeof Laya === "undefined" || typeof Laya.timer?.frameLoop !== "function") return;
        pulseRunning = true;
        Laya.timer.frameLoop(1, pulseOwner, tickIndeterminate);
    };
    const stopIndeterminate = (): void => {
        if (!pulseRunning) return;
        pulseRunning = false;
        if (typeof Laya !== "undefined" && typeof Laya.timer?.clear === "function") {
            Laya.timer.clear(pulseOwner, tickIndeterminate);
        }
    };

    const cleanupTimers = (): void => {
        stopIndeterminate();
        spinner.dispose();
    };

    progressDialog.contentPane = content;
    progressDialog.on?.(Laya.Event.UNDISPLAY, pulseOwner, cleanupTimers);
    progressDialog.show();
    progressDialog.centerOn(fgui.GRoot.inst, true);
    startIndeterminate();
    request.setDebugAttribute?.("data-fairy-editor-remote-loading-dialog", "open");

    return {
        update(update: string | WorkspaceRemoteImportProgressUpdate): void {
            if (closed) return;
            const normalized: WorkspaceRemoteImportProgressUpdate = typeof update === "string"
                ? { detail: update }
                : update;
            const text = normalized.detail || request.title;
            const isFinalizingStage = normalized.stage === "importing"
                || normalized.stage === "opening"
                || normalized.cancellable === false;

            if (isFinalizingStage) {
                indeterminate = false;
                stopIndeterminate();
                if (stateController) stateController.selectedIndex = 2;
                spinner.object.visible = true;
                spinner.start();
                if (finalizingField) setOverflowText(finalizingField, text);
                return;
            }

            if (stateController) stateController.selectedIndex = 0;
            spinner.object.visible = false;
            spinner.stop();
            if (statusField) setOverflowText(statusField, text);
            if (progressBar) {
                if (typeof normalized.percent === "number" && Number.isFinite(normalized.percent)) {
                    indeterminate = false;
                    stopIndeterminate();
                    progressBar.value = Math.max(0, Math.min(100, Math.round(normalized.percent)));
                } else {
                    indeterminate = true;
                    startIndeterminate();
                }
            }
        },
        close(): void {
            if (closed) return;
            closed = true;
            cleanupTimers();
            progressDialog.off?.(Laya.Event.UNDISPLAY, pulseOwner, cleanupTimers);
            request.setDebugAttribute?.("data-fairy-editor-remote-loading-dialog", "closed");
            progressDialog.dispose();
        },
    };
}
