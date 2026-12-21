import {
    EDITOR_SHORTCUTS,
    createDefaultEditorPreferences,
    findEditorShortcutConflicts,
    normalizeEditorShortcut,
    shortcutFromEditorEvent,
    type EditorPreferences,
    type EditorShortcutId,
} from "../runtime/EditorPreferences";
import {
    addDialogBackground,
    addInspectorLine,
    bindModalDialogLifecycle,
    createDialogButton,
    createInspectorButton,
    setActionEnabled,
} from "../ui/EditorFormControls";

export interface HotKeyDefineDialogOptions {
    id: EditorShortcutId;
    label: string;
    current: string;
    defaultShortcut: string;
    preferences: EditorPreferences;
    setStatus(message: string): void;
    setDebugAttribute(name: string, value: string): void;
    eventOwner: object;
}

export function showHotKeyDefineDialog(options: HotKeyDefineDialogOptions): Promise<string | null> {
    return new Promise((resolve) => {
        const dialog = new fgui.Window();
        dialog.modal = true;
        dialog.name = "desktopHotKeyDefineDialog";
        const content = fgui.UIPackage.createObject("Builder", "ConfirmDialog").asCom;
        content.setSize(340, 178);
        addDialogBackground(content);
        dialog.contentPane = content;
        content.getChild("frame").asLabel.title = "录制快捷键";
        for (const hiddenName of ["n1", "n2", "n3"]) {
            const child = content.getChild(hiddenName);
            if (child) child.visible = false;
        }
        const promptField = addInspectorLine(
            content,
            "hotkeyPrompt",
            `${options.label}：请按下快捷键（Backspace 清空，Esc 取消）`,
            14,
            34,
            312,
            "#bdbdbd",
        );
        promptField.align = "center";

        const previewBox = new fgui.GGraph();
        previewBox.name = "hotkeyPreviewBox";
        previewBox.setXY(24, 66);
        previewBox.setSize(292, 38);
        previewBox.drawRect(1, "#555555", "#262626");
        content.addChild(previewBox);

        const hotkeyField = addInspectorLine(content, "hotkey", "", 28, 76, 284, "#d19036");
        hotkeyField.fontSize = 14;
        hotkeyField.align = "center";

        const conflictField = addInspectorLine(content, "hotkeyConflict", "", 14, 110, 312, "#e06c75");
        conflictField.align = "center";

        const okBtn = createInspectorButton(content, "ok", "确定", 46, 140, 74);
        const resetBtn = createInspectorButton(content, "reset", "重置", 133, 140, 74);
        const cancelBtn = createInspectorButton(content, "cancel", "取消", 220, 140, 74);
        resetBtn.tooltips = `恢复默认快捷键：${options.defaultShortcut || "未分配"}`;

        let captured = normalizeEditorShortcut(options.current);
        let settled = false;

        const renderCaptured = (): void => {
            const previewPrefs: EditorPreferences = {
                ...options.preferences,
                shortcuts: { ...options.preferences.shortcuts, [options.id]: captured },
            };
            const conflict = captured
                ? findEditorShortcutConflicts(previewPrefs).find((entry) => entry.shortcut === captured)
                : undefined;
            hotkeyField.color = conflict ? "#e06c75" : "#d19036";
            hotkeyField.text = captured || "未分配";
            conflictField.text = conflict ? `与现有快捷键冲突：${conflict.labels.join(" / ")}` : "";
            options.setDebugAttribute("data-fairy-editor-hotkey-capture", `${options.id}:${captured || "none"}`);
        };

        const cleanup = (): void => {
            window.removeEventListener("keydown", onWindowKeyDown, true);
        };
        const finish = (value: string | null): void => {
            if (settled) return;
            settled = true;
            cleanup();
            if (!dialog.isDisposed) dialog.dispose();
            resolve(value);
        };
        const onWindowKeyDown = (event: KeyboardEvent): void => {
            event.preventDefault();
            event.stopImmediatePropagation();
            const rawKey = String(event.key || "");
            if (rawKey === "Escape" && !event.ctrlKey && !event.altKey && !event.shiftKey && !event.metaKey) {
                finish(null);
                return;
            }
            if (rawKey === "Backspace" && !event.ctrlKey && !event.altKey && !event.shiftKey && !event.metaKey) {
                captured = "";
                renderCaptured();
                return;
            }
            const next = shortcutFromEditorEvent({
                key: rawKey,
                ctrlKey: event.ctrlKey,
                metaKey: event.metaKey,
                altKey: event.altKey,
                shiftKey: event.shiftKey,
            });
            if (!next) return;
            captured = next;
            renderCaptured();
        };

        okBtn.onClick(options.eventOwner, () => finish(captured));
        cancelBtn.onClick(options.eventOwner, () => finish(null));
        resetBtn.onClick(options.eventOwner, () => {
            captured = normalizeEditorShortcut(options.defaultShortcut);
            renderCaptured();
            options.setStatus(`已恢复“${options.label}”默认快捷键，点击确定生效。`);
        });
        dialog.on(Laya.Event.UNDISPLAY, options.eventOwner, () => finish(null));

        renderCaptured();
        window.addEventListener("keydown", onWindowKeyDown, true);
        dialog.show();
        dialog.centerOn(fgui.GRoot.inst, true);
        options.setStatus(`正在录制“${options.label}”快捷键：按下组合键录制，Backspace 清空，Esc 取消。`);
    });
}

export interface PreferencesDialogContext {
    getPreferences(): EditorPreferences;
    updatePreferences(preferences: EditorPreferences): void;
    requestShortcut(id: EditorShortcutId, current: string): Promise<string | null>;
    resetLayout(): void;
    getActiveDialog(): fgui.Window | null;
    setActiveDialog(dialog: fgui.Window | null): void;
    setDebugAttribute(name: string, value: string): void;
    setStatus(message: string): void;
    eventOwner: object;
}

export function showPreferencesDialog(context: PreferencesDialogContext): void {
    context.getActiveDialog()?.dispose();
    const dialog = new fgui.Window();
    dialog.modal = true;
    dialog.name = "desktopPreferencesDialog";
    const content = fgui.UIPackage.createObject("Builder", "PreferencesDialog").asCom;
    dialog.contentPane = content;
    content.getChild("frame").asLabel.title = "偏好设置";

    const tabs = content.getChild("tab").asList;
    if (tabs.numChildren >= 2) {
        tabs.getChildAt(0).asButton.title = "常规";
        tabs.getChildAt(1).asButton.title = "快捷键";
    }
    if (tabs.numChildren >= 3) tabs.getChildAt(2).asButton.title = "布局";
    const pageController = content.getController("c1");
    const syncPageVisibility = (): void => {
        const setVisible = (names: string[], visible: boolean): void => {
            for (const name of names) {
                const child = content.getChild(name);
                if (child) child.visible = visible;
            }
        };
        setVisible(
            ["n37", "language", "n39", "checkNewVersion", "n63", "publishAction", "n65", "saveBeforePublish", "n71", "editorFont", "n45"],
            pageController.selectedIndex === 0,
        );
        setVisible(
            ["n47", "functionList", "resetHotkeys", "n57", "n58", "n59", "n60", "n61", "n52"],
            pageController.selectedIndex === 1,
        );
        setVisible(["n67", "pngTool", "browseTool", "n70"], pageController.selectedIndex === 2);
    };
    pageController.on(fgui.Events.STATE_CHANGED, context.eventOwner, syncPageVisibility);
    const language = content.getChild("language").asComboBox;
    language.setSize(275, 20);
    language.items = ["跟随浏览器", "简体中文", "English"];
    language.values = ["system", "zh-CN", "en"];
    language.tooltips = "当前在线版固定使用简体中文界面，此选项仅保存语言偏好标识";
    const preview = content.getChild("checkNewVersion").asComboBox;
    preview.setSize(275, 20);
    content.getChild("n39").text = "组件缩略预览";
    preview.items = ["启用", "停用"];
    preview.values = ["enabled", "disabled"];
    const publishAction = content.getChild("publishAction").asComboBox;
    publishAction.setSize(275, 20);
    publishAction.items = ["发布当前包", "发布所有修改过的包", "发布所有包"];
    publishAction.values = ["current", "modified", "all"];
    const saveBeforePublish = content.getChild("saveBeforePublish").asComboBox;
    saveBeforePublish.setSize(275, 20);
    saveBeforePublish.items = ["是", "否"];
    saveBeforePublish.values = ["yes", "no"];
    const editorFont = content.getChild("editorFont").asCom.getChild("title").asTextInput;

    const shortcutList = content.getChild("functionList").asList;
    const resetShortcuts = content.getChild("resetHotkeys").asButton;
    resetShortcuts.title = "恢复默认快捷键";
    resetShortcuts.setXY(452, 378);
    resetShortcuts.setSize(126, 25);
    const recordSelectedShortcut = createDialogButton(
        content,
        "recordSelectedHotkey",
        "录制快捷键",
        264,
        378,
        88,
        25,
    );
    recordSelectedShortcut.tooltips = "为当前选中的命令录制新快捷键（也可双击列表项）";
    const resetSelectedShortcut = createDialogButton(
        content,
        "resetSelectedHotkey",
        "重置选中项",
        358,
        378,
        88,
        25,
    );
    resetSelectedShortcut.tooltips = "仅恢复当前选中的快捷键为默认值";
    const syncSelectedShortcutActions = (): void => {
        const hasSelection = shortcutList.selectedIndex >= 0 && shortcutList.selectedIndex < EDITOR_SHORTCUTS.length;
        setActionEnabled(recordSelectedShortcut, hasSelection);
        setActionEnabled(resetSelectedShortcut, hasSelection);
    };
    const syncSelectedResetVisibility = (): void => {
        const visible = pageController.selectedIndex === 1;
        recordSelectedShortcut.visible = visible;
        resetSelectedShortcut.visible = visible;
        if (visible) syncSelectedShortcutActions();
    };
    pageController.on(fgui.Events.STATE_CHANGED, context.eventOwner, syncSelectedResetVisibility);
    syncSelectedResetVisibility();
    const openRecorderForIndex = (selectedIndex: number): void => {
        const entry = selectedIndex >= 0 ? EDITOR_SHORTCUTS[selectedIndex] : null;
        if (!entry) {
            context.setStatus("请先在快捷键列表中选择一项。");
            return;
        }
        const current = context.getPreferences();
        void context.requestShortcut(entry.id, current.shortcuts[entry.id]).then((value) => {
            if (value === null) return;
            const shortcut = normalizeEditorShortcut(value);
            if (value.trim() && !shortcut) {
                context.setStatus("快捷键必须包含一个非修饰键。");
                return;
            }
            context.updatePreferences({
                ...current,
                shortcuts: { ...current.shortcuts, [entry.id]: shortcut },
            });
            render();
        });
    };
    recordSelectedShortcut.onClick(context.eventOwner, () => openRecorderForIndex(shortcutList.selectedIndex));
    resetSelectedShortcut.onClick(context.eventOwner, () => {
        const selectedIndex = shortcutList.selectedIndex;
        const entry = selectedIndex >= 0 ? EDITOR_SHORTCUTS[selectedIndex] : null;
        if (!entry) {
            context.setStatus("请先在快捷键列表中选择一项。");
            return;
        }
        const current = context.getPreferences();
        const defaultValue = createDefaultEditorPreferences().shortcuts[entry.id];
        context.updatePreferences({
            ...current,
            shortcuts: { ...current.shortcuts, [entry.id]: defaultValue },
        });
        render();
        context.setStatus(`已恢复“${entry.label}”为默认快捷键：${defaultValue || "未分配"}。`);
    });
    const layoutLabel = content.getChild("n67");
    layoutLabel.text = "桌面布局";
    layoutLabel.setXY(154, 32);
    layoutLabel.setSize(137, 19);
    const layoutInputHost = content.getChild("pngTool").asCom;
    layoutInputHost.setXY(293, 31);
    layoutInputHost.setSize(191, 20);
    const layoutSummary = layoutInputHost.getChild("title").asTextInput;
    layoutSummary.text = "仅保存在当前浏览器";
    layoutSummary.editable = false;
    const resetLayout = content.getChild("browseTool").asButton;
    resetLayout.title = "重置";
    resetLayout.setXY(492, 29);
    resetLayout.setSize(76, 24);

    let rendering = false;
    const render = (): void => {
        rendering = true;
        const preferences = context.getPreferences();
        const conflicts = findEditorShortcutConflicts(preferences);
        language.value = preferences.language;
        preview.value = preferences.componentPreviewEnabled ? "enabled" : "disabled";
        publishAction.value = preferences.publishAction;
        saveBeforePublish.value = preferences.saveBeforePublish ? "yes" : "no";
        editorFont.text = preferences.uiFont;
        const previousIndex = shortcutList.selectedIndex;
        shortcutList.removeChildrenToPool();
        for (const [index, entry] of EDITOR_SHORTCUTS.entries()) {
            const item = shortcutList.addItemFromPool().asButton;
            const shortcut = preferences.shortcuts[entry.id];
            const conflict = conflicts.find((candidate) => candidate.shortcut === shortcut);
            item.getChild("desc").text = entry.label;
            item.getChild("title").text = conflict
                ? `[color=#e06c75]${shortcut || "未分配"} · 冲突[/color]`
                : shortcut || "[color=#a0a0a0]未分配[/color]";
            item.data = entry.id;
            item.tooltips = conflict ? `${conflict.labels.join(" / ")}（双击修改）` : "单击选中，双击或点击“录制快捷键”修改";
            item.off(Laya.Event.DOUBLE_CLICK, context.eventOwner, openRecorderForIndex);
            item.on(Laya.Event.DOUBLE_CLICK, context.eventOwner, openRecorderForIndex, [index]);
        }
        if (previousIndex >= 0 && previousIndex < EDITOR_SHORTCUTS.length) {
            shortcutList.selectedIndex = previousIndex;
        }
        syncSelectedShortcutActions();
        context.setDebugAttribute(
            "data-fairy-editor-preferences",
            `language=${preferences.language},font=${preferences.uiFont},saveBeforePublish=${preferences.saveBeforePublish},publish=${preferences.publishAction},preview=${preferences.componentPreviewEnabled ? "enabled" : "disabled"},conflicts=${conflicts.length}`,
        );
        rendering = false;
    };

    preview.on(fgui.Events.STATE_CHANGED, context.eventOwner, () => {
        if (rendering) return;
        const current = context.getPreferences();
        context.updatePreferences({ ...current, componentPreviewEnabled: preview.value !== "disabled" });
        render();
    });
    language.on(fgui.Events.STATE_CHANGED, context.eventOwner, () => {
        if (rendering) return;
        context.updatePreferences({ ...context.getPreferences(), language: language.value as EditorPreferences["language"] });
        render();
    });
    publishAction.on(fgui.Events.STATE_CHANGED, context.eventOwner, () => {
        if (rendering) return;
        context.updatePreferences({ ...context.getPreferences(), publishAction: publishAction.value as EditorPreferences["publishAction"] });
        render();
    });
    saveBeforePublish.on(fgui.Events.STATE_CHANGED, context.eventOwner, () => {
        if (rendering) return;
        context.updatePreferences({ ...context.getPreferences(), saveBeforePublish: saveBeforePublish.value === "yes" });
        render();
    });
    editorFont.on(Laya.Event.BLUR, context.eventOwner, () => {
        if (rendering) return;
        const uiFont = editorFont.text.trim() || createDefaultEditorPreferences().uiFont;
        context.updatePreferences({ ...context.getPreferences(), uiFont });
        render();
    });
    shortcutList.on(fgui.Events.CLICK_ITEM, context.eventOwner, () => {
        syncSelectedShortcutActions();
    });
    resetShortcuts.onClick(context.eventOwner, () => {
        const current = context.getPreferences();
        context.updatePreferences({ ...current, shortcuts: createDefaultEditorPreferences().shortcuts });
        render();
        context.setStatus("编辑器快捷键已恢复默认设置。");
    });
    resetLayout.onClick(context.eventOwner, () => {
        context.resetLayout();
        context.setDebugAttribute("data-fairy-editor-layout-reset", "default");
    });
    const lifecycle = bindModalDialogLifecycle(dialog, {
        eventOwner: context.eventOwner,
        getActiveDialog: context.getActiveDialog,
        setActiveDialog: context.setActiveDialog,
    });
    const cancelButton = content.getChild("cancel").asButton;
    cancelButton.setXY(493, 430);
    cancelButton.onClick(context.eventOwner, lifecycle.close);

    render();
    syncPageVisibility();
    context.setActiveDialog(dialog);
    dialog.show();
    dialog.centerOn(fgui.GRoot.inst, true);
    context.setDebugAttribute("data-fairy-editor-preferences-dialog", "open");
    context.setStatus("已打开偏好设置；用户设置仅保存在当前浏览器。");
}
