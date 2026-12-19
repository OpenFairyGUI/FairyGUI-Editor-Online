import {
    DEFAULT_BROWSER_WORKSPACE_ID,
    type BrowserWorkspaceRegistryEntry,
} from "../runtime/BrowserWorkspaceRegistry";
import type {
    BrowserStorageQuotaSummary,
    WorkspaceIssueGuidance,
} from "../services/BrowserWorkspaceDiagnostics";
import {
    addInspectorLine,
    bindModalDialogLifecycle,
    createInspectorButton,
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
    const content = fgui.UIPackage.createObject("Builder", "ConfirmDialog").asCom;
    content.setSize(580, contentHeight);
    dialog.contentPane = content;
    content.getChild("frame").asLabel.title = guidance.title;
    content.getChild("n1").visible = false;
    content.getChild("n2").visible = false;
    content.getChild("n3").visible = false;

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
    const content = fgui.UIPackage.createObject("Builder", "ConfirmDialog").asCom;
    content.setSize(655, 540);
    dialog.contentPane = content;
    content.getChild("frame").asLabel.title = "浏览器工作区";
    content.getChild("n1").visible = false;
    content.getChild("n2").visible = false;
    content.getChild("n3").visible = false;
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
