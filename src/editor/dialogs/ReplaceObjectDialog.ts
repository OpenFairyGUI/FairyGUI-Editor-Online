import {
    parseProjectResourceUrl,
    type PrimitiveDisplayNodeKind,
} from "../commands/HighRiskAuthoringTransactions";
import type { EditorResourceSelector } from "../model/EditorCommand";
import { addDialogBackground, bindModalDialogLifecycle } from "../ui/EditorFormControls";

const REPLACE_OBJECT_HISTORY_STORAGE_KEY = "fairygui-editor-online.replace-object-history.v1";

export type ReplaceObjectDialogContext = {
    getActiveDialog(): fgui.Window | null;
    setActiveDialog(dialog: fgui.Window | null): void;
    setStatus(message: string, kind?: "error"): void;
    setDebugAttribute(name: string, value: string): void;
    eventOwner: object;
};

export function showReplaceObjectDialog(
    context: ReplaceObjectDialogContext,
    project: unknown,
    initialTarget: string,
    selectedCount: number,
    onReplace: (target: PrimitiveDisplayNodeKind | EditorResourceSelector) => void,
): void {
    context.getActiveDialog()?.dispose();
    const dialog = new fgui.Window();
    dialog.modal = true;
    dialog.name = "desktopReplaceObjectDialog";
    const content = fgui.UIPackage.createObject("Builder", "ReplaceObjectDialog").asCom;
    addDialogBackground(content);
    dialog.contentPane = content;
    const input = content.getChild("target").asCom.getChild("title").asTextInput;
    input.text = initialTarget;
    const builtIns: Array<[string, PrimitiveDisplayNodeKind, string]> = [
        ["text", "text", "文本"],
        ["richtext", "richText", "富文本"],
        ["inputtext", "textInput", "输入文本"],
        ["graph", "graph", "图形"],
        ["loader", "loader", "装载器"],
        ["loader3D", "loader3D", "3D 装载器"],
    ];
    for (const [name, kind, tooltip] of builtIns) {
        const button = content.getChild(name).asButton;
        button.tooltips = tooltip;
        button.onClick(context.eventOwner, () => { input.text = kind; });
    }

    let history: string[] = [];
    try {
        const stored = JSON.parse(localStorage.getItem(REPLACE_OBJECT_HISTORY_STORAGE_KEY) || "[]");
        if (Array.isArray(stored)) {
            history = stored.filter((value): value is string => typeof value === "string").slice(0, 5);
        }
    } catch {
        history = [];
    }
    const historyList = content.getChild("history").asList;
    historyList.removeChildrenToPool();
    for (const value of history) {
        const item = historyList.addItemFromPool().asButton;
        item.title = value;
        item.data = value;
    }
    historyList.on(fgui.Events.CLICK_ITEM, context.eventOwner, (item: fgui.GObject) => {
        input.text = String(item.data || item.asButton.title || "");
    });

    const lifecycle = bindModalDialogLifecycle(dialog, {
        eventOwner: context.eventOwner,
        getActiveDialog: context.getActiveDialog,
        setActiveDialog: context.setActiveDialog,
    });
    const close = lifecycle.close;
    content.getChild("ok").asButton.onClick(context.eventOwner, () => {
        const value = input.text.trim();
        const primitive = builtIns.find(([, kind]) => kind === value)?.[1];
        const resource = primitive ? null : parseProjectResourceUrl(project, value);
        if (!primitive && !resource) {
            context.setStatus("替换目标必须是内置元件类型或有效的 ui:// 资源 URL。", "error");
            return;
        }
        localStorage.setItem(
            REPLACE_OBJECT_HISTORY_STORAGE_KEY,
            JSON.stringify([value, ...history.filter((entry) => entry !== value)].slice(0, 5)),
        );
        close();
        onReplace(primitive || resource!);
    });
    content.getChild("cancel").asButton.onClick(context.eventOwner, () => {
        close();
        context.setStatus("已取消替换对象。");
    });
    context.setActiveDialog(dialog);
    dialog.show();
    dialog.centerOn(fgui.GRoot.inst, true);
    context.setDebugAttribute("data-fairy-editor-replace-dialog", initialTarget);
    context.setStatus(`正在替换已选中的 ${selectedCount} 个元件。`);
}
