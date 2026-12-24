import { findComponent } from "../commands/AuthoringTransactionSupport";
import type {
    ComponentControllerPageOverride,
    ComponentCustomPropertyDefinition,
    ComponentCustomPropertyValue,
    ComponentInstanceComboItem,
    ComponentInstanceEditableProperties,
} from "../model/EditorCommand";
import {
    addDialogBackground,
    addDialogFooterDivider,
    addInspectorLine,
    bindColorInputWithPreset,
    bindDropdownPickerButton,
    bindFontSizePresetButton,
    bindModalDialogLifecycle,
    createDialogButton,
    createInspectorTextInput,
    prepareFixedConfirmDialog,
} from "../ui/EditorFormControls";
import type { PropertyEditorContext } from "./PropertyEditorContext";

export type ExportedControllerDefinition = {
    name: string;
    label: string;
    pages: Array<{ id: string; name: string }>;
};

export function showComponentCustomPropertyValuesEditor(
    options: PropertyEditorContext,
    definitions: ComponentCustomPropertyDefinition[],
    exportedControllers: ExportedControllerDefinition[],
): void {
    const { selector, selectedNode } = options;
    if (
        !selector
        || !selectedNode
        || selectedNode.type !== "GComponent"
        || (definitions.length === 0 && exportedControllers.length === 0)
    ) {
        options.setStatus("Component custom properties unavailable: select an instance with exposed properties.");
        return;
    }

    let draft = structuredClone(selectedNode.componentCustomPropertyValues || []);
    const preservedNonUiOverrides = structuredClone(
        (selectedNode.propertyOverrides || []).filter((entry) => entry.propertyId !== 0 && entry.propertyId !== 1),
    );
    let controllerDraft = structuredClone(selectedNode.componentControllerPageOverrides || []);
    options.getActiveDialog()?.dispose();
    const dialog = new fgui.Window();
    dialog.modal = true;
    dialog.name = "desktopComponentCustomPropertyValuesDialog";
    const panel = fgui.UIPackage.createObject("Builder", "CustomPropsPanel").asCom;
    const panelHeight = Math.max(40, definitions.length * 36 + exportedControllers.length * 24 + 10);
    const contentWidth = 316;
    const contentHeight = panelHeight + 108;
    const content = prepareFixedConfirmDialog(
        `${selectedNode.name || selectedNode.id} - 自定义属性值`,
        contentWidth,
        contentHeight,
    );
    panel.name = "componentCustomPropertyValuesPanel";
    panel.setXY(Math.round((contentWidth - 270) / 2), 34);
    panel.setSize(270, panelHeight);
    const list = panel.getChild("list").asList;
    list.setSize(270, panelHeight - 10);
    list.removeChildrenToPool();
    for (const definition of definitions) {
        const row = list.addItemFromPool().asCom;
        const value = draft.find((property) => (
            property.target === definition.target && property.propertyId === definition.propertyId
        ));
        row.getController("propertyId").selectedPage = String(definition.propertyId);
        const enabled = row.getChild("title").asButton;
        enabled.title = definition.label || definition.target;
        enabled.selected = Boolean(value);
        enabled.tooltips = definition.target;
        row.getChild(definition.propertyId === 0 ? "textValue" : "iconValue").asLabel.title = value?.value || "";
    }
    for (const controller of exportedControllers) {
        const row = list.addItemFromPool().asCom;
        const value = controllerDraft.find((override) => override.controllerName === controller.name);
        row.getController("propertyId").selectedPage = "-1";
        const enabled = row.getChild("title").asButton;
        enabled.title = controller.label;
        enabled.selected = Boolean(value) && controller.pages.length > 0;
        enabled.enabled = controller.pages.length > 0;
        enabled.tooltips = controller.name;
        const pages = row.getChild("pages").asComboBox;
        pages.items = controller.pages.map((page) => page.name);
        pages.values = controller.pages.map((page) => page.id);
        pages.selectedIndex = Math.max(0, pages.values.indexOf(value?.pageId || ""));
    }
    content.addChild(panel);

    const buttonY = contentHeight - 38;
    addDialogFooterDivider(content, "componentCustomValuesFooterDivider", 16, buttonY - 10, contentWidth - 32);
    const applyButton = createDialogButton(content, "componentCustomPropertiesApply", "应用", contentWidth - 276, buttonY, 80, 25);
    const saveButton = createDialogButton(content, "componentCustomPropertiesSave", "保存", contentWidth - 186, buttonY, 80, 25);
    const closeButton = createDialogButton(content, "componentCustomPropertiesClose", "关闭", contentWidth - 96, buttonY, 80, 25);

    const readValues = (): ComponentCustomPropertyValue[] => definitions.flatMap((definition, index) => {
        const row = list.getChildAt(index).asCom;
        if (!row.getChild("title").asButton.selected) return [];
        return [{
            target: definition.target,
            propertyId: definition.propertyId,
            value: row.getChild(definition.propertyId === 0 ? "textValue" : "iconValue").asLabel.title,
        }];
    });
    const readControllerOverrides = (): ComponentControllerPageOverride[] => exportedControllers.flatMap((controller, index) => {
        const row = list.getChildAt(definitions.length + index).asCom;
        if (!row.getChild("title").asButton.selected) return [];
        const pages = row.getChild("pages").asComboBox;
        const pageId = pages.values[pages.selectedIndex] || "";
        return pageId ? [{ controllerName: controller.name, pageId }] : [];
    });
    let busy = false;
    const apply = async (close: boolean): Promise<void> => {
        if (busy) return;
        const updated = readValues();
        const controllerOverrides = readControllerOverrides();
        const propertyChanged = JSON.stringify(updated) !== JSON.stringify(draft);
        const controllerChanged = JSON.stringify(controllerOverrides) !== JSON.stringify(controllerDraft);
        if (!propertyChanged && !controllerChanged) {
            options.setStatus("Component custom property values are unchanged.");
            if (close) dialog.dispose();
            return;
        }
        busy = true;
        try {
            const nextPropertyOverrides = [...preservedNonUiOverrides, ...updated];
            const nextControllerOverrides = controllerOverrides
                .map((entry) => `${entry.controllerName},${entry.pageId}`)
                .join(",");
            const applied = await options.applyCommand({
                kind: "setDisplayNodeProps",
                selector,
                props: {
                    ...(propertyChanged ? { propertyOverrides: nextPropertyOverrides } : {}),
                    ...(controllerChanged ? { controllerOverrides: nextControllerOverrides } : {}),
                },
            }, `component custom properties ${selector.displayNodeId}`);
            if (!applied) return;
            draft = structuredClone(updated);
            controllerDraft = structuredClone(controllerOverrides);
            options.setDebugAttribute(
                "data-fairy-editor-component-custom-property-values",
                `${selector.displayNodeId}:${updated.length}:${controllerOverrides.length}`,
            );
            if (close) dialog.dispose();
        } finally {
            busy = false;
        }
    };
    const customValuesLifecycle = bindModalDialogLifecycle(dialog, {
        eventOwner: options.eventOwner,
        getActiveDialog: options.getActiveDialog,
        setActiveDialog: options.setActiveDialog,
    });
    applyButton.onClick(options.eventOwner, () => void apply(false));
    saveButton.onClick(options.eventOwner, () => void apply(true));
    closeButton.onClick(options.eventOwner, () => {
        options.setStatus("Component custom properties edit cancelled.");
        customValuesLifecycle.close();
    });
    dialog.contentPane = content;
    dialog.show();
    dialog.centerOn(fgui.GRoot.inst, true);
    options.setActiveDialog(dialog);
    options.setDebugAttribute(
        "data-fairy-editor-component-custom-property-values-editor",
        selector.displayNodeId,
    );
    options.setStatus(`Editing custom property values for ${selectedNode.name || selectedNode.id}.`);
}

export function showComponentInstancePropertiesEditor(options: PropertyEditorContext): void {
    const { selector, selectedNode } = options;
    const initial = selectedNode?.componentInstanceProperties;
    if (!selector || !selectedNode || selectedNode.type !== "GComponent" || !initial) {
        options.setStatus("Component instance properties unavailable: select an extended component instance.");
        return;
    }
    if (initial.extensionType === "ScrollBar") {
        options.setStatus("ScrollBar has no per-instance extension properties in the FairyGUI project format.");
        return;
    }

    let draft = structuredClone(initial);
    let comboItems = initial.extensionType === "ComboBox"
        ? structuredClone(initial.items)
        : [];
    options.getActiveDialog()?.dispose();
    const dialog = new fgui.Window();
    dialog.modal = true;
    dialog.name = "desktopComponentInstancePropertiesDialog";
    const panelName = `${initial.extensionType}PropsPanel`;
    const panel = fgui.UIPackage.createObject("Builder", panelName).asCom;
    const extraHeight = initial.extensionType === "Label" ? 42 : 0;
    const contentWidth = Math.max(316, Math.ceil(panel.width) + 32);
    const contentHeight = Math.max(196, Math.ceil(panel.height) + extraHeight + 92);
    const content = prepareFixedConfirmDialog(
        `${selectedNode.name || selectedNode.id} - ${initial.extensionType}`,
        contentWidth,
        contentHeight,
    );
    panel.name = "componentInstancePropertiesPanel";
    panel.setXY(Math.round((contentWidth - panel.width) / 2), 34);
    content.addChild(panel);
    const label = (name: string): fgui.GLabel => panel.getChild(name).asLabel;
    const setLabel = (name: string, value: string | number): void => {
        label(name).title = String(value);
    };
    let promptInput: fgui.GTextInput | null = null;
    let currentTitleColor = "#FFFFFF";
    const pickerDisposers: Array<() => void> = [];
    const bindTitleColor = (initialColor: string): void => {
        const swatchControl = panel.getChild("titleColor");
        const colorToggle = panel.getChild("titleColorSet")?.asButton;
        currentTitleColor = /^#[0-9a-f]{6}$/i.test(initialColor) ? initialColor : "#FFFFFF";
        const syncColorControl = (): void => {
            if (!swatchControl) return;
            const enabled = colorToggle ? colorToggle.selected : true;
            swatchControl.touchable = enabled;
            swatchControl.grayed = !enabled;
        };
        if (colorToggle) {
            colorToggle.on(fgui.Events.STATE_CHANGED, options.eventOwner, syncColorControl);
        }
        syncColorControl();
        if (swatchControl) {
            pickerDisposers.push(bindColorInputWithPreset(swatchControl, {
                eventOwner: options.eventOwner,
                getColor: () => currentTitleColor,
                setColor: (hex) => {
                    currentTitleColor = hex;
                    if (colorToggle && !colorToggle.selected) {
                        colorToggle.selected = true;
                        syncColorControl();
                    }
                },
                ariaLabel: "Component title color",
                tooltipsPrefix: "标题颜色",
            }));
        }
    };
    const ownerComponent = findComponent(options.getWorkingProject(), selector);
    const getControllerOptions = () => (ownerComponent?.controllers || [])
        .map((controller) => String(controller?.name || ""))
        .filter(Boolean)
        .map((name) => ({ label: name, value: name }));
    const getControllerPageOptions = (controllerName: string) => {
        const controller = (ownerComponent?.controllers || [])
            .find((candidate) => String(candidate?.name || "") === controllerName);
        return (controller?.pages || []).map((page, index) => ({
            label: `${page.id || index}: ${page.name || `第 ${index + 1} 页`}`,
            value: String(page.id ?? index),
        }));
    };

    switch (initial.extensionType) {
        case "Button":
            panel.getChild("selected").asButton.selected = initial.checked;
            setLabel("title", initial.title);
            setLabel("selectedTitle", initial.selectedTitle);
            panel.getChild("titleColorSet").asButton.selected = Boolean(initial.titleColor);
            bindTitleColor(initial.titleColor || "");
            panel.getChild("titleFontSizeSet").asButton.selected = initial.titleFontSize > 0;
            setLabel("titleFontSize", initial.titleFontSize || 12);
            pickerDisposers.push(bindFontSizePresetButton(panel.getChild("titleFontSize"), {
                eventOwner: options.eventOwner,
                onSelect: () => { panel.getChild("titleFontSizeSet").asButton.selected = true; },
            }));
            setLabel("icon", initial.icon);
            setLabel("selectedIcon", initial.selectedIcon);
            const soundSetBtn = panel.getChild("soundSet").asButton;
            const soundLabel = label("sound");
            soundSetBtn.selected = Boolean(initial.sound);
            setLabel("sound", initial.sound);
            const syncButtonSoundEnabled = (): void => {
                const active = soundSetBtn.selected;
                soundLabel.touchable = active;
                soundLabel.grayed = !active;
                const soundText = soundLabel.getTextField();
                if (soundText instanceof fgui.GTextInput) soundText.editable = active;
            };
            soundSetBtn.on(fgui.Events.STATE_CHANGED, options.eventOwner, syncButtonSoundEnabled);
            syncButtonSoundEnabled();
            setLabel("volume", Math.round(initial.soundVolumeScale * 100));
            setLabel("controller", initial.controller);
            setLabel("page", initial.page);
            pickerDisposers.push(bindDropdownPickerButton(panel.getChild("controller"), {
                eventOwner: options.eventOwner,
                getOptions: getControllerOptions,
                getValue: () => label("controller").title.trim(),
                onSelect: (value) => {
                    label("controller").title = value;
                    if (!value) label("page").title = "";
                },
                tooltips: "选择关联控制器",
            }));
            pickerDisposers.push(bindDropdownPickerButton(panel.getChild("page"), {
                eventOwner: options.eventOwner,
                getOptions: () => getControllerPageOptions(label("controller").title.trim()),
                getValue: () => label("page").title.trim(),
                onSelect: (value) => { label("page").title = value; },
                tooltips: "选择关联控制器页面",
            }));
            break;
        case "Label":
            setLabel("title", initial.title);
            panel.getChild("titleColorSet").asButton.selected = Boolean(initial.titleColor);
            bindTitleColor(initial.titleColor || "");
            panel.getChild("titleFontSizeSet").asButton.selected = initial.titleFontSize > 0;
            setLabel("titleFontSize", initial.titleFontSize || 12);
            pickerDisposers.push(bindFontSizePresetButton(panel.getChild("titleFontSize"), {
                eventOwner: options.eventOwner,
                onSelect: () => { panel.getChild("titleFontSizeSet").asButton.selected = true; },
            }));
            setLabel("icon", initial.icon);
            panel.getChild("inputEdit").visible = false;
            setLabel("sound", initial.sound);
            setLabel("volume", initial.soundVolumeScale * 100);
            addInspectorLine(content, "componentInstancePromptLabel", "提示文本", panel.x + 4, panel.y + panel.height + 10, 80, "#bdbdbd");
            promptInput = createInspectorTextInput(
                content,
                "componentInstancePrompt",
                panel.x + 87,
                panel.y + panel.height + 8,
                178,
                initial.inputSettings?.promptText || "",
                true,
            );
            break;
        case "ComboBox":
            setLabel("title", initial.title);
            setLabel("icon", initial.icon);
            panel.getChild("titleColorSet").asButton.selected = Boolean(initial.titleColor);
            bindTitleColor(initial.titleColor || "");
            const direction = panel.getChild("direction").asComboBox;
            direction.items = ["自动", "向下", "向上"];
            direction.values = ["0", "1", "2"];
            direction.selectedIndex = initial.popupDirection;
            setLabel("sound", initial.sound);
            setLabel("volume", initial.soundVolumeScale * 100);
            setLabel("visibleItemCount", initial.visibleItemCount);
            setLabel("selectionController", initial.selectionController);
            pickerDisposers.push(bindDropdownPickerButton(panel.getChild("selectionController"), {
                eventOwner: options.eventOwner,
                getOptions: getControllerOptions,
                getValue: () => label("selectionController").title.trim(),
                onSelect: (value) => { label("selectionController").title = value; },
                tooltips: "选择联动控制器",
            }));
            panel.getChild("n77").asButton.onClick(options.eventOwner, () => {
                showComponentInstanceComboItemsEditor(options, comboItems, (items) => {
                    comboItems = items;
                    options.setDebugAttribute(
                        "data-fairy-editor-component-instance-items-draft",
                        `${selector.displayNodeId}:${items.length}`,
                    );
                });
            });
            break;
        case "ProgressBar":
            setLabel("min", initial.min);
            setLabel("max", initial.max);
            setLabel("value", initial.value);
            setLabel("sound", initial.sound);
            setLabel("volume", initial.soundVolumeScale * 100);
            break;
        case "Slider":
            setLabel("min", initial.min);
            setLabel("max", initial.max);
            setLabel("value", initial.value);
            break;
    }

    const buttonY = contentHeight - 38;
    addDialogFooterDivider(content, "componentInstanceFooterDivider", 16, buttonY - 10, contentWidth - 32);
    const applyButton = createDialogButton(content, "componentInstanceApply", "应用", contentWidth - 276, buttonY, 80, 25);
    const saveButton = createDialogButton(content, "componentInstanceSave", "保存", contentWidth - 186, buttonY, 80, 25);
    const closeButton = createDialogButton(content, "componentInstanceClose", "关闭", contentWidth - 96, buttonY, 80, 25);

    const number = (name: string): number => Number(label(name).title.trim());
    const readProperties = (): Exclude<
        ComponentInstanceEditableProperties,
        { extensionType: "ScrollBar" }
    > | null => {
        switch (initial.extensionType) {
            case "Button": {
                const titleFontSize = panel.getChild("titleFontSizeSet").asButton.selected
                    ? number("titleFontSize")
                    : 0;
                const soundVolumeScale = number("volume") / 100;
                if (
                    !Number.isInteger(titleFontSize)
                    || titleFontSize < 0
                    || !Number.isFinite(soundVolumeScale)
                    || soundVolumeScale < 0
                    || soundVolumeScale > 1
                ) {
                    options.setStatus("Button font size and sound volume are invalid.");
                    return null;
                }
                return {
                    extensionType: "Button",
                    title: label("title").title,
                    selectedTitle: label("selectedTitle").title,
                    icon: label("icon").title.trim(),
                    selectedIcon: label("selectedIcon").title.trim(),
                    titleColor: panel.getChild("titleColorSet").asButton.selected
                        ? currentTitleColor
                        : "",
                    titleFontSize,
                    controller: label("controller").title.trim(),
                    page: label("page").title.trim(),
                    checked: panel.getChild("selected").asButton.selected,
                    sound: panel.getChild("soundSet").asButton.selected
                        ? label("sound").title.trim()
                        : "",
                    soundVolumeScale,
                };
            }
            case "Label": {
                const titleFontSize = panel.getChild("titleFontSizeSet").asButton.selected
                    ? number("titleFontSize")
                    : 0;
                const soundVolumeScale = number("volume") / 100;
                if (
                    !Number.isInteger(titleFontSize)
                    || titleFontSize < 0
                    || !Number.isFinite(soundVolumeScale)
                    || soundVolumeScale < 0
                    || soundVolumeScale > 1
                ) {
                    options.setStatus("Label font size or sound volume is invalid.");
                    return null;
                }
                const promptText = promptInput?.text || "";
                const existingInput = initial.inputSettings;
                const hasOtherInputSettings = Boolean(
                    existingInput
                    && (
                        existingInput.restrict !== null
                        || existingInput.maxLength !== 0
                        || existingInput.keyboardType !== 0
                        || existingInput.password
                    ),
                );
                const inputSettings = promptText.length > 0 || hasOtherInputSettings
                    ? {
                        restrict: existingInput?.restrict ?? null,
                        maxLength: existingInput?.maxLength ?? 0,
                        keyboardType: existingInput?.keyboardType ?? 0,
                        password: existingInput?.password ?? false,
                        promptText,
                    }
                    : null;
                return {
                    extensionType: "Label",
                    title: label("title").title,
                    icon: label("icon").title.trim(),
                    titleColor: panel.getChild("titleColorSet").asButton.selected
                        ? currentTitleColor
                        : "",
                    titleFontSize,
                    inputSettings,
                    sound: label("sound").title.trim(),
                    soundVolumeScale,
                };
            }
            case "ComboBox": {
                const visibleItemCount = number("visibleItemCount");
                const soundVolumeScale = number("volume") / 100;
                const popupDirection = panel.getChild("direction").asComboBox.selectedIndex;
                if (
                    !Number.isInteger(visibleItemCount)
                    || visibleItemCount < 0
                    || popupDirection < 0
                    || popupDirection > 2
                    || !Number.isFinite(soundVolumeScale)
                    || soundVolumeScale < 0
                    || soundVolumeScale > 1
                ) {
                    options.setStatus("ComboBox item count, popup direction, or sound volume is invalid.");
                    return null;
                }
                return {
                    extensionType: "ComboBox",
                    title: label("title").title,
                    icon: label("icon").title.trim(),
                    titleColor: panel.getChild("titleColorSet").asButton.selected
                        ? currentTitleColor
                        : "",
                    popupDirection,
                    sound: label("sound").title.trim(),
                    soundVolumeScale,
                    visibleItemCount,
                    selectionController: label("selectionController").title.trim(),
                    autoClearItems: initial.autoClearItems,
                    items: structuredClone(comboItems),
                };
            }
            case "ProgressBar": {
                const min = number("min");
                const max = number("max");
                const value = number("value");
                const soundVolumeScale = number("volume") / 100;
                if (
                    ![min, max, value, soundVolumeScale].every(Number.isFinite)
                    || soundVolumeScale < 0
                    || soundVolumeScale > 1
                ) {
                    options.setStatus("ProgressBar min, max, value, or sound volume is invalid.");
                    return null;
                }
                return {
                    extensionType: "ProgressBar",
                    min,
                    max,
                    value,
                    sound: label("sound").title.trim(),
                    soundVolumeScale,
                };
            }
            case "Slider": {
                const min = number("min");
                const max = number("max");
                const value = number("value");
                if (![min, max, value].every(Number.isFinite)) {
                    options.setStatus("Slider min, max, and value must be finite numbers.");
                    return null;
                }
                return { extensionType: "Slider", min, max, value };
            }
        }
    };

    let busy = false;
    const apply = async (close: boolean): Promise<void> => {
        if (busy) return;
        const updated = readProperties();
        if (!updated) return;
        if (JSON.stringify(updated) === JSON.stringify(draft)) {
            options.setStatus(`${initial.extensionType} instance properties are unchanged.`);
            if (close) dialog.dispose();
            return;
        }
        busy = true;
        try {
            const applied = await options.applyCommand({
                kind: "setDisplayNodeProps",
                selector,
                props: { componentInstanceProperties: updated },
            }, `${initial.extensionType.toLowerCase()} instance properties ${selector.displayNodeId}`);
            if (!applied) return;
            draft = structuredClone(updated);
            options.setDebugAttribute(
                "data-fairy-editor-component-instance-properties",
                `${selector.displayNodeId}:${updated.extensionType}`,
            );
            if (close) dialog.dispose();
        } finally {
            busy = false;
        }
    };
    const lifecycle = bindModalDialogLifecycle(dialog, {
        eventOwner: options.eventOwner,
        getActiveDialog: options.getActiveDialog,
        setActiveDialog: options.setActiveDialog,
        onDispose: () => {
            for (const dispose of pickerDisposers) dispose();
            pickerDisposers.length = 0;
        },
    });
    applyButton.onClick(options.eventOwner, () => void apply(false));
    saveButton.onClick(options.eventOwner, () => void apply(true));
    closeButton.onClick(options.eventOwner, () => {
        options.setStatus(`已取消编辑 ${initial.extensionType} 实例属性。`);
        lifecycle.close();
    });
    dialog.contentPane = content;
    dialog.show();
    dialog.centerOn(fgui.GRoot.inst, true);
    options.setActiveDialog(dialog);
    options.setDebugAttribute(
        "data-fairy-editor-component-instance-properties-editor",
        `${selector.displayNodeId}:${initial.extensionType}`,
    );
    options.setStatus(`Editing ${initial.extensionType} instance properties for ${selectedNode.name || selectedNode.id}.`);
}

export function showComponentInstanceComboItemsPropertiesEditor(options: PropertyEditorContext): void {
    const { selector, selectedNode } = options;
    const initial = selectedNode?.componentInstanceProperties;
    if (!selector || !selectedNode || selectedNode.type !== "GComponent" || initial?.extensionType !== "ComboBox") {
        options.setStatus("下拉框项目编辑不可用：请先选择一个下拉框组件实例。");
        return;
    }

    options.getActiveDialog()?.dispose();
    let busy = false;
    const dialog = showComponentInstanceComboItemsEditor(
        options,
        initial.items,
        (items, autoClearItems, closeDialog) => {
            if (busy) return;
            const updated: Extract<ComponentInstanceEditableProperties, { extensionType: "ComboBox" }> = {
                ...structuredClone(initial),
                autoClearItems,
                items: structuredClone(items),
            };
            if (JSON.stringify(updated) === JSON.stringify(initial)) {
                options.setStatus("下拉框列表项目未发生变更。");
                closeDialog?.();
                return;
            }
            busy = true;
            void options.applyCommand({
                kind: "setDisplayNodeProps",
                selector,
                props: { componentInstanceProperties: updated },
            }, `combobox items ${selector.displayNodeId}`).then((applied) => {
                if (!applied) return;
                options.setDebugAttribute(
                    "data-fairy-editor-component-instance-properties",
                    `${selector.displayNodeId}:ComboBox`,
                );
                closeDialog?.();
            }).finally(() => {
                busy = false;
            });
        },
        initial.autoClearItems,
        true,
    );
    options.setActiveDialog(dialog);
    options.setDebugAttribute("data-fairy-editor-combobox-items-editor", selector.displayNodeId);
    options.setStatus(`正在编辑“${selectedNode.name || selectedNode.id}”的下拉框项目。`);
}

function showComponentInstanceComboItemsEditor(
    options: PropertyEditorContext,
    initialItems: ComponentInstanceComboItem[],
    onApply: (items: ComponentInstanceComboItem[], autoClearItems: boolean, closeDialog?: () => void) => void,
    initialAutoClearItems = false,
    manageActiveDialog = false,
): fgui.Window {
    let items = structuredClone(initialItems);
    const dialog = new fgui.Window();
    dialog.modal = true;
    dialog.name = "desktopComponentInstanceComboItemsDialog";
    const itemsLifecycle = bindModalDialogLifecycle(dialog, {
        eventOwner: options.eventOwner,
        getActiveDialog: manageActiveDialog ? options.getActiveDialog : undefined,
        setActiveDialog: manageActiveDialog ? options.setActiveDialog : undefined,
    });
    const content = fgui.UIPackage.createObject("Builder", "ComboBoxEditDialog").asCom;
    addDialogBackground(content);
    const list = content.getChild("list").asList;
    const clearOnPublish = content.getChild("clearOnPublish").asButton;
    clearOnPublish.visible = manageActiveDialog;
    clearOnPublish.selected = initialAutoClearItems;
    const readRows = (): void => {
        for (let index = 0; index < Math.min(items.length, list.numChildren); index += 1) {
            const row = list.getChildAt(index).asCom;
            items[index] = {
                title: row.getChild("text").asLabel.title || null,
                icon: row.getChild("icon").asLabel.title.trim() || null,
                value: row.getChild("value").asLabel.title || null,
            };
        }
    };
    const render = (selectedIndex = Math.min(list.selectedIndex, items.length - 1)): void => {
        list.removeChildrenToPool();
        items.forEach((item) => {
            const row = list.addItemFromPool().asCom;
            row.getChild("text").asLabel.title = item.title || "";
            row.getChild("icon").asLabel.title = item.icon || "";
            row.getChild("value").asLabel.title = item.value || "";
        });
        list.selectedIndex = Math.max(-1, Math.min(selectedIndex, items.length - 1));
    };
    const createItem = (): ComponentInstanceComboItem => ({ title: null, icon: null, value: null });
    render(items.length > 0 ? 0 : -1);
    content.getChild("addItem").onClick(options.eventOwner, () => {
        readRows();
        items.push(createItem());
        render(items.length - 1);
    });
    content.getChild("insertItem").onClick(options.eventOwner, () => {
        readRows();
        const index = list.selectedIndex < 0 ? items.length : list.selectedIndex;
        items.splice(index, 0, createItem());
        render(index);
    });
    content.getChild("removeItem").onClick(options.eventOwner, () => {
        readRows();
        if (list.selectedIndex < 0) return;
        const index = list.selectedIndex;
        items.splice(index, 1);
        render(Math.min(index, items.length - 1));
    });
    content.getChild("moveUp").onClick(options.eventOwner, () => {
        readRows();
        if (list.selectedIndex <= 0) return;
        const index = list.selectedIndex;
        [items[index - 1], items[index]] = [items[index], items[index - 1]];
        render(index - 1);
    });
    content.getChild("moveDown").onClick(options.eventOwner, () => {
        readRows();
        if (list.selectedIndex < 0 || list.selectedIndex >= items.length - 1) return;
        const index = list.selectedIndex;
        [items[index], items[index + 1]] = [items[index + 1], items[index]];
        render(index + 1);
    });
    content.getChild("save").asButton.onClick(options.eventOwner, () => {
        readRows();
        const closeDialog = () => itemsLifecycle.close();
        onApply(structuredClone(items), clearOnPublish.selected, closeDialog);
        if (!manageActiveDialog) itemsLifecycle.close();
    });
    content.getChild("close").asButton.onClick(options.eventOwner, () => itemsLifecycle.close());
    dialog.contentPane = content;
    dialog.show();
    dialog.centerOn(fgui.GRoot.inst, true);
    return dialog;
}
