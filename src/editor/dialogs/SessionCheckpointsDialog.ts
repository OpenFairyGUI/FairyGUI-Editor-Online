import type { BrowserSessionCheckpointSnapshot } from "../model/BrowserLiveSession";
import {
    addDialogBackground,
    addDialogFooterDivider,
    addInspectorLine,
    bindModalDialogLifecycle,
    createDialogButton,
    setActionEnabled,
    setOverflowButtonTitle,
    setOverflowText,
} from "../ui/EditorFormControls";
import { requestNestedEditorConfirm, requestNestedEditorTextInput, type EditorDialogContext } from "./EditorDialogs";

export type SaveConfirmChoice = "yes" | "no" | "cancel";

export function requestSaveConfirmDialog(
    options: EditorDialogContext,
    items: readonly string[],
    title = "保存修改",
): Promise<SaveConfirmChoice> {
    return new Promise((resolve) => {
        options.getActiveDialog()?.dispose();
        const dialog = new fgui.Window();
        dialog.modal = true;
        dialog.name = "desktopSaveConfirmDialog";
        const content = fgui.UIPackage.createObject("Builder", "SaveConfirmDialog").asCom;
        addDialogBackground(content);
        dialog.contentPane = content;
        const frame = content.getChild("frame");
        if (frame) frame.asLabel.title = title;
        const list = content.getChild("list").asList;
        list.selectionMode = fgui.ListSelectionMode.None;
        list.removeChildrenToPool();
        for (const label of items) {
            const item = list.addItemFromPool().asButton;
            setOverflowButtonTitle(item, label);
            item.tooltips = label;
        }
        list.scrollPane?.scrollTop();
        list.selectNone();

        let settled = false;
        const finish = (choice: SaveConfirmChoice): void => {
            if (settled) return;
            settled = true;
            options.setDebugAttribute("data-fairy-editor-save-confirm-dialog", choice);
            lifecycle.close();
            resolve(choice);
        };
        const lifecycle = bindModalDialogLifecycle(dialog, {
            eventOwner: options.eventOwner,
            getActiveDialog: options.getActiveDialog,
            setActiveDialog: options.setActiveDialog,
            onDispose: () => {
                if (settled) return;
                settled = true;
                options.setDebugAttribute("data-fairy-editor-save-confirm-dialog", "cancel");
                resolve("cancel");
            },
        });
        content.getChild("btnYes").asButton.onClick(options.eventOwner, () => finish("yes"));
        content.getChild("btnNo").asButton.onClick(options.eventOwner, () => finish("no"));
        content.getChild("btnCancel").asButton.onClick(options.eventOwner, () => finish("cancel"));
        options.setActiveDialog(dialog);
        dialog.show();
        dialog.centerOn(fgui.GRoot.inst, true);
        options.setDebugAttribute("data-fairy-editor-save-confirm-dialog", "open");
    });
}

export interface SessionCheckpointsDialogContext extends EditorDialogContext {
    listCheckpoints(): BrowserSessionCheckpointSnapshot[];
    canRevertWorkspace(): boolean;
    isDirty(): boolean;
    getRevision(): number;
    createCheckpoint(label?: string): Promise<boolean>;
    restoreCheckpoint(checkpointId: string): Promise<boolean>;
    discardCheckpoint(checkpointId: string): Promise<boolean>;
    revertWorkspace(): Promise<boolean>;
}

function formatCheckpointTime(iso: string): string {
    try {
        const date = new Date(iso);
        if (Number.isNaN(date.getTime())) return iso;
        return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}:${String(date.getSeconds()).padStart(2, "0")}`;
    } catch {
        return iso;
    }
}

export function showSessionCheckpointsDialog(context: SessionCheckpointsDialogContext): void {
    context.getActiveDialog()?.dispose();
    const dialog = new fgui.Window();
    dialog.modal = true;
    dialog.name = "desktopSessionCheckpointsDialog";

    const width = 540;
    const height = 396;
    const content = fgui.UIPackage.createObject("Builder", "ConfirmDialog").asCom;
    content.relations?.clearAll?.();
    content.setSize(width, height);
    const frame = content.getChild("frame");
    if (frame) {
        frame.relations?.clearAll?.();
        frame.setXY(0, 0);
        frame.setSize(width, height);
        frame.asLabel.title = "会话检查点与还原";
    }
    addDialogBackground(content, "#303030");
    for (const childName of ["n1", "n2", "n3"]) {
        const child = content.getChild(childName);
        if (child) child.visible = false;
    }

    const summaryLine = addInspectorLine(content, "checkpointsSummary", "", 16, 34, width - 32, "#bdbdbd");
    if (typeof fgui.AutoSizeType?.None === "number") summaryLine.autoSize = fgui.AutoSizeType.None;
    summaryLine.setSize(width - 32, 20);
    const listBg = new fgui.GGraph();
    listBg.name = "checkpointsListBg";
    listBg.setXY(16, 58);
    listBg.setSize(width - 32, 232);
    listBg.drawRect(1, "#292828", "#2f2f2f");
    listBg.touchable = false;
    content.addChild(listBg);

    const list = new fgui.GList();
    list.name = "checkpointsList";
    list.setXY(18, 60);
    list.setSize(width - 36, 228);
    list.layout = fgui.ListLayoutType.SingleColumn;
    list.defaultItem = fgui.UIPackage.getItemURL("Builder", "RecentItem");
    list.selectionMode = fgui.ListSelectionMode.Single;
    (list as fgui.GList & { setupOverflow(value: fgui.OverflowType): void })
        .setupOverflow(fgui.OverflowType.Scroll);
    list.lineGap = 2;
    content.addChild(list);

    const detailLine = addInspectorLine(
        content,
        "checkpointsDetail",
        "检查点保存在当前会话内存中，可随时回退对比；「还原到上次保存」将重载工作区已保存文件。",
        16,
        298,
        width - 32,
        "#9d9d9d",
    );
    if (typeof fgui.AutoSizeType?.None === "number") detailLine.autoSize = fgui.AutoSizeType.None;
    detailLine.setSize(width - 32, 20);

    const footerY = height - 40;
    addDialogFooterDivider(content, "checkpointsFooterDivider", 16, footerY - 12, width - 32);
    const createBtn = createDialogButton(content, "checkpointCreate", "创建检查点…", 16, footerY, 100, 26);
    const restoreBtn = createDialogButton(content, "checkpointRestore", "恢复选中", 124, footerY, 84, 26);
    const discardBtn = createDialogButton(content, "checkpointDiscard", "删除选中", 216, footerY, 84, 26);
    const revertBtn = createDialogButton(content, "checkpointRevert", "还原到上次保存", 312, footerY, 122, 26);
    const closeBtn = createDialogButton(content, "checkpointClose", "关闭", width - 92, footerY, 76, 26);

    let selectedCheckpointId = "";
    let busy = false;

    const lifecycle = bindModalDialogLifecycle(dialog, {
        eventOwner: context.eventOwner,
        getActiveDialog: context.getActiveDialog,
        setActiveDialog: context.setActiveDialog,
        onDispose: () => {
            context.setDebugAttribute("data-fairy-editor-checkpoints-dialog", "closed");
        },
    });

    const syncButtons = (): void => {
        setActionEnabled(createBtn, !busy);
        setActionEnabled(restoreBtn, !busy && Boolean(selectedCheckpointId));
        setActionEnabled(discardBtn, !busy && Boolean(selectedCheckpointId));
        setActionEnabled(revertBtn, !busy && context.canRevertWorkspace());
    };

    const renderList = (): void => {
        const checkpoints = context.listCheckpoints().slice().reverse();
        list.removeChildrenToPool();
        const stillExists = checkpoints.some((item) => item.checkpointId === selectedCheckpointId);
        if (!stillExists) selectedCheckpointId = checkpoints[0]?.checkpointId || "";

        for (const checkpoint of checkpoints) {
            const item = list.addItemFromPool().asButton;
            const rowWidth = Math.max(180, list.width - 14);
            item.setSize(rowWidth, 24);
            const titleField = item.getChild("title")?.asTextField || null;
            if (titleField) {
                if (typeof fgui.AutoSizeType?.None === "number") titleField.autoSize = fgui.AutoSizeType.None;
                titleField.setSize(Math.max(120, rowWidth - titleField.x - 10), 20);
            }
            const tag = checkpoint.dirty ? "未保存态" : "已保存态";
            const label = checkpoint.label || `检查点 #${checkpoint.revision}`;
            const title = `[r${checkpoint.revision} · ${tag}] ${label} (${formatCheckpointTime(checkpoint.createdAt)})`;
            setOverflowButtonTitle(item, title);
            item.tooltips = `${label} · revision ${checkpoint.revision} · ${checkpoint.createdAt}`;
            item.data = checkpoint.checkpointId;
            item.selected = checkpoint.checkpointId === selectedCheckpointId;
        }
        const statusText = context.isDirty() ? "有未保存更改" : "已保存";
        setOverflowText(
            summaryLine,
            `当前修订 r${context.getRevision()}（${statusText}） · 已保留 ${checkpoints.length} 个会话检查点`,
        );
        setOverflowText(
            detailLine,
            checkpoints.length === 0
                ? "当前会话尚无检查点，点击「创建检查点…」可在关键改动前保存临时快照。"
                : "选中检查点后可恢复或删除；「还原到上次保存」将放弃全部未保存更改。",
        );
        context.setDebugAttribute("data-fairy-editor-checkpoints-count", String(checkpoints.length));
        syncButtons();
    };

    list.on(fgui.Events.CLICK_ITEM, context.eventOwner, (itemObject: fgui.GObject) => {
        selectedCheckpointId = String(itemObject.data || "");
        syncButtons();
    });

    createBtn.onClick(context.eventOwner, () => void (async () => {
        if (busy) return;
        const label = await requestNestedEditorTextInput(
            {
                eventOwner: context.eventOwner,
                setStatus: context.setStatus,
                parentDialog: dialog,
            },
            "createSessionCheckpointInputDialog",
            "创建会话检查点",
            "输入检查点备注（可留空）：",
            `修改前备份 r${context.getRevision()}`,
            "创建",
        );
        if (label === null || lifecycle.isDisposed()) return;
        busy = true;
        syncButtons();
        try {
            await context.createCheckpoint(label);
        } finally {
            busy = false;
            if (!lifecycle.isDisposed()) renderList();
        }
    })());

    restoreBtn.onClick(context.eventOwner, () => void (async () => {
        if (busy || !selectedCheckpointId) return;
        const confirmed = await requestNestedEditorConfirm(
            {
                eventOwner: context.eventOwner,
                setStatus: context.setStatus,
                parentDialog: dialog,
            },
            "restoreSessionCheckpointConfirmDialog",
            "恢复检查点",
            "确定将整个会话恢复到所选检查点吗？\n当前未保存的后续改动将被替换，且撤销历史会重置。",
            "恢复",
            "取消",
        );
        if (!confirmed || lifecycle.isDisposed()) return;
        busy = true;
        syncButtons();
        try {
            const ok = await context.restoreCheckpoint(selectedCheckpointId);
            if (ok && !lifecycle.isDisposed()) lifecycle.close();
        } finally {
            busy = false;
            if (!lifecycle.isDisposed()) renderList();
        }
    })());

    discardBtn.onClick(context.eventOwner, () => void (async () => {
        if (busy || !selectedCheckpointId) return;
        busy = true;
        syncButtons();
        try {
            await context.discardCheckpoint(selectedCheckpointId);
        } finally {
            busy = false;
            if (!lifecycle.isDisposed()) renderList();
        }
    })());

    revertBtn.onClick(context.eventOwner, () => void (async () => {
        if (busy || !context.canRevertWorkspace()) return;
        const confirmed = await requestNestedEditorConfirm(
            {
                eventOwner: context.eventOwner,
                setStatus: context.setStatus,
                parentDialog: dialog,
            },
            "revertWorkspaceFromCheckpointsConfirmDialog",
            "还原到上次保存",
            "确定放弃当前工作区的全部未保存更改并还原到上次保存的状态吗？\n此操作不可撤销。",
            "放弃更改并还原",
            "取消",
        );
        if (!confirmed || lifecycle.isDisposed()) return;
        busy = true;
        syncButtons();
        try {
            const ok = await context.revertWorkspace();
            if (ok && !lifecycle.isDisposed()) lifecycle.close();
        } finally {
            busy = false;
            if (!lifecycle.isDisposed()) renderList();
        }
    })());

    closeBtn.onClick(context.eventOwner, () => lifecycle.close());

    dialog.contentPane = content;
    context.setActiveDialog(dialog);
    dialog.show();
    dialog.centerOn(fgui.GRoot.inst, true);
    renderList();
    context.setDebugAttribute("data-fairy-editor-checkpoints-dialog", "open");
}
