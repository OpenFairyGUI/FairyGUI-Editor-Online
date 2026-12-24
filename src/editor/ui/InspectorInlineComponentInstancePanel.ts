import { findResource } from "../commands/AuthoringTransactionSupport";
import type { ComponentInstanceEditableProperties } from "../model/EditorCommand";
import type {
    ProjectSnapshotComponent,
    ProjectSnapshotDisplayNode,
} from "../model/ProjectSnapshot";
import { fairyGuiColorToRgbHex } from "../runtime/FairyGuiColor";
import type { ProjectQuickPresets } from "../runtime/ProjectSettingsQuickPresets";
import {
    bindColorInputWithPreset,
    bindDropdownPickerButton,
    bindFontSizeInput,
    disposePopupMenu,
    setActionEnabled,
} from "./EditorFormControls";
import {
    configureInlineCombo,
    configureInlineNumeric,
    configureInlineTextInput,
    configureInlineToggle,
    type InlineComponentInstanceEditorFields,
    type InlinePanelBuildResult,
} from "./InspectorInlineControls";
import {
    openNativeInputPropsPopup,
    type NativeInputPropsValues,
    type NativeInspectorPopupHandle,
} from "./InspectorInlinePopups";
import type { EditorNumericInput } from "./EditorUiExtensions";

export function buildInlineComponentInstancePanel(options: {
    selectedNode: ProjectSnapshotDisplayNode;
    controllers: Array<{ name: string; pages: Array<{ id: string; name: string }> }>;
    editable: boolean;
    lineWidth: number;
    eventOwner: object;
    onCommit: () => void;
    onOpenDetails: () => void;
    onOpenComboItems?: () => void;
    quickPresets?: ProjectQuickPresets;
}): InlinePanelBuildResult<InlineComponentInstanceEditorFields> | null {
    const {
        selectedNode,
        controllers,
        editable,
        lineWidth,
        eventOwner,
        onCommit,
        onOpenDetails,
        onOpenComboItems,
        quickPresets,
    } = options;
    const instance = selectedNode.componentInstanceProperties;
    if (!instance || instance.extensionType === "ScrollBar") return null;
    const disposers: Array<() => void> = [];
    const colorPresets = quickPresets?.colors;
    const fontSizePresets = quickPresets?.fontSizes
        .map((entry) => Number(entry.value))
        .filter((size) => Number.isFinite(size) && size > 0);

    if (instance.extensionType === "Button") {
        const panel = fgui.UIPackage.createObject("Builder", "ButtonPropsPanel").asCom;
        panel.name = "commandButtonInstancePanel";
        const selected = configureInlineToggle(panel, "selected", instance.checked, editable, eventOwner, onCommit);
        const title = configureInlineTextInput(panel, "title", instance.title, editable, eventOwner, onCommit);
        const selectedTitle = configureInlineTextInput(panel, "selectedTitle", instance.selectedTitle, editable, eventOwner, onCommit);
        const titleColorSet = configureInlineToggle(panel, "titleColorSet", Boolean(instance.titleColor), editable, eventOwner, () => {
            if (titleColorControl) {
                titleColorControl.touchable = editable && titleColorSet.selected;
                titleColorControl.grayed = !editable || !titleColorSet.selected;
            }
            onCommit();
        });
        titleColorSet.title = "";
        let currentTitleColor = instance.titleColor || "#000000";
        const titleColorControl = panel.getChild("titleColor");
        if (titleColorControl) {
            titleColorControl.touchable = editable && titleColorSet.selected;
            titleColorControl.grayed = !editable || !titleColorSet.selected;
            disposers.push(bindColorInputWithPreset(titleColorControl, {
                eventOwner,
                getColor: () => currentTitleColor,
                setColor: (hex) => { currentTitleColor = hex; },
                ariaLabel: "按钮标题颜色",
                presets: colorPresets,
                tooltipsPrefix: "标题颜色",
                onCommit: () => onCommit(),
            }));
        }
        const titleFontSizeHost = panel.getChild("titleFontSize");
        const syncTitleFontSizeEnabled = (active: boolean): void => {
            if (!titleFontSizeHost) return;
            titleFontSizeHost.touchable = active;
            titleFontSizeHost.grayed = !active;
            const inner = titleFontSizeHost.asCom?.getChild("title") as EditorNumericInput | null;
            if (inner && "editable" in inner) inner.editable = active;
        };
        const titleFontSizeSet = configureInlineToggle(panel, "titleFontSizeSet", instance.titleFontSize > 0, editable, eventOwner, () => {
            syncTitleFontSizeEnabled(editable && titleFontSizeSet.selected);
            onCommit();
        });
        titleFontSizeSet.title = "";
        const fontSizeBinding = bindFontSizeInput(titleFontSizeHost, {
            eventOwner,
            value: instance.titleFontSize > 0 ? instance.titleFontSize : 12,
            editable: editable && titleFontSizeSet.selected,
            presets: fontSizePresets,
            onCommit: () => onCommit(),
        });
        disposers.push(fontSizeBinding.dispose);
        const icon = configureInlineTextInput(panel, "icon", instance.icon, editable, eventOwner, onCommit);
        const selectedIcon = configureInlineTextInput(panel, "selectedIcon", instance.selectedIcon, editable, eventOwner, onCommit);
        const sound = configureInlineTextInput(panel, "sound", instance.sound, editable, eventOwner, onCommit);
        const syncSoundEnabled = (active: boolean): void => {
            sound.touchable = active;
            sound.grayed = !active;
            sound.input.editable = active;
        };
        const soundSet = configureInlineToggle(panel, "soundSet", Boolean(instance.sound), editable, eventOwner, () => {
            syncSoundEnabled(editable && soundSet.selected);
            onCommit();
        });
        soundSet.title = "";
        syncSoundEnabled(editable && soundSet.selected);
        const volume = configureInlineNumeric(
            panel,
            "volume",
            Math.round((instance.soundVolumeScale ?? 1) * 100),
            editable,
            eventOwner,
            onCommit,
            { integer: true, min: 0, max: 100 },
        );

        let selectedController = instance.controller || "";
        let selectedPage = instance.page || "";
        const controllerHost = panel.getChild("controller");
        const pageHost = panel.getChild("page");
        if (controllerHost) {
            controllerHost.touchable = editable;
            controllerHost.grayed = !editable;
        }
        if (pageHost) {
            pageHost.touchable = editable;
            pageHost.grayed = !editable;
        }
        disposers.push(bindDropdownPickerButton(pageHost, {
            eventOwner,
            emptyLabel: "无页面",
            getValue: () => selectedPage,
            getOptions: () => {
                const ctrl = controllers.find((entry) => entry.name === selectedController);
                return [
                    { label: "(无)", value: "" },
                    ...(ctrl?.pages || []).map((page, index) => ({
                        label: `${index}:${page.name || page.id}`,
                        value: page.id,
                    })),
                ];
            },
            onSelect: (next) => {
                selectedPage = next;
                onCommit();
            },
        }));
        disposers.push(bindDropdownPickerButton(controllerHost, {
            eventOwner,
            emptyLabel: "无控制器",
            getValue: () => selectedController,
            getOptions: () => [
                { label: "(无)", value: "" },
                ...controllers.map((ctrl) => ({ label: ctrl.name, value: ctrl.name })),
            ],
            onSelect: (next) => {
                selectedController = next;
                const ctrl = controllers.find((entry) => entry.name === next);
                if (!ctrl || !ctrl.pages.some((page) => page.id === selectedPage)) {
                    selectedPage = ctrl?.pages[0]?.id || "";
                }
                if (pageHost) pageHost.text = selectedPage || "无页面";
                onCommit();
            },
        }));
        panel.setSize(lineWidth, 286);

        return {
            panel,
            editor: {
                read: (current) => current.extensionType === "Button"
                    ? {
                        ...current,
                        checked: selected.selected,
                        title: title.text,
                        selectedTitle: selectedTitle.text,
                        titleColor: titleColorSet.selected ? currentTitleColor : "",
                        titleFontSize: titleFontSizeSet.selected ? fontSizeBinding.getValue() : 0,
                        icon: icon.text.trim(),
                        selectedIcon: selectedIcon.text.trim(),
                        sound: soundSet.selected ? sound.text.trim() : "",
                        soundVolumeScale: Math.max(0, Math.min(1, volume.numberValue / 100)),
                        controller: selectedController,
                        page: selectedController ? selectedPage : "",
                    }
                    : null,
            },
            disposers,
        };
    }

    if (instance.extensionType === "Label") {
        const panel = fgui.UIPackage.createObject("Builder", "LabelPropsPanel").asCom;
        panel.name = "commandLabelInstancePanel";
        const title = configureInlineTextInput(panel, "title", instance.title, editable, eventOwner, onCommit);
        const titleColorSet = configureInlineToggle(panel, "titleColorSet", Boolean(instance.titleColor), editable, eventOwner, () => {
            if (titleColorControl) {
                titleColorControl.touchable = editable && titleColorSet.selected;
                titleColorControl.grayed = !editable || !titleColorSet.selected;
            }
            onCommit();
        });
        titleColorSet.title = "";
        let currentTitleColor = instance.titleColor || "#000000";
        const titleColorControl = panel.getChild("titleColor");
        if (titleColorControl) {
            titleColorControl.touchable = editable && titleColorSet.selected;
            titleColorControl.grayed = !editable || !titleColorSet.selected;
            disposers.push(bindColorInputWithPreset(titleColorControl, {
                eventOwner,
                getColor: () => currentTitleColor,
                setColor: (hex) => { currentTitleColor = hex; },
                ariaLabel: "标签标题颜色",
                presets: colorPresets,
                tooltipsPrefix: "标题颜色",
                onCommit: () => onCommit(),
            }));
        }
        const titleFontSizeHost = panel.getChild("titleFontSize");
        const syncTitleFontSizeEnabled = (active: boolean): void => {
            if (!titleFontSizeHost) return;
            titleFontSizeHost.touchable = active;
            titleFontSizeHost.grayed = !active;
            const inner = titleFontSizeHost.asCom?.getChild("title") as EditorNumericInput | null;
            if (inner && "editable" in inner) inner.editable = active;
        };
        const titleFontSizeSet = configureInlineToggle(panel, "titleFontSizeSet", instance.titleFontSize > 0, editable, eventOwner, () => {
            syncTitleFontSizeEnabled(editable && titleFontSizeSet.selected);
            onCommit();
        });
        titleFontSizeSet.title = "";
        const fontSizeBinding = bindFontSizeInput(titleFontSizeHost, {
            eventOwner,
            value: instance.titleFontSize > 0 ? instance.titleFontSize : 12,
            editable: editable && titleFontSizeSet.selected,
            presets: fontSizePresets,
            onCommit: () => onCommit(),
        });
        disposers.push(fontSizeBinding.dispose);
        const icon = configureInlineTextInput(panel, "icon", instance.icon, editable, eventOwner, onCommit);
        let inputSettingsState = instance.inputSettings
            ? structuredClone(instance.inputSettings)
            : null;
        let activeInputPopup: NativeInspectorPopupHandle | null = null;
        let lastInputPopupClosedAt = 0;
        const closeInputPopup = (commit = false): void => {
            if (!activeInputPopup) return;
            const handle = activeInputPopup;
            activeInputPopup = null;
            handle.close(commit);
        };
        disposers.push(() => closeInputPopup(false));
        const inputEdit = panel.getChild("inputEdit")?.asButton;
        if (inputEdit) {
            inputEdit.tooltips = "输入设置（最大长度、密码、输入限制、键盘类型、提示文字）";
            setActionEnabled(inputEdit, editable);
            if (editable) {
                const onInputEditClick = (): void => {
                    if (Date.now() - lastInputPopupClosedAt < 120) return;
                    closeInputPopup(false);
                    const initialInput: NativeInputPropsValues = {
                        maxLength: inputSettingsState?.maxLength ?? 0,
                        password: inputSettingsState?.password ?? false,
                        restrict: inputSettingsState?.restrict ?? "",
                        keyboardType: inputSettingsState?.keyboardType ?? 0,
                        promptText: inputSettingsState?.promptText ?? "",
                    };
                    const handle = openNativeInputPropsPopup({
                        anchor: inputEdit,
                        eventOwner,
                        initial: initialInput,
                        onCommit: (next) => {
                            const hasAnyInputField = next.maxLength > 0
                                || next.password
                                || next.restrict.length > 0
                                || next.keyboardType > 0
                                || next.promptText.length > 0;
                            inputSettingsState = hasAnyInputField
                                ? {
                                    maxLength: next.maxLength,
                                    password: next.password,
                                    restrict: next.restrict.length > 0 ? next.restrict : null,
                                    keyboardType: next.keyboardType,
                                    promptText: next.promptText,
                                }
                                : null;
                            onCommit();
                        },
                        onClose: () => {
                            if (activeInputPopup === handle) activeInputPopup = null;
                            lastInputPopupClosedAt = Date.now();
                        },
                    });
                    activeInputPopup = handle;
                };
                inputEdit.onClick(eventOwner, onInputEditClick);
                disposers.push(() => inputEdit.offClick(eventOwner, onInputEditClick));
            }
        }
        const sound = configureInlineTextInput(panel, "sound", instance.sound, editable, eventOwner, onCommit);
        const volume = configureInlineNumeric(
            panel,
            "volume",
            Math.round((instance.soundVolumeScale ?? 1) * 100),
            editable,
            eventOwner,
            onCommit,
            { integer: true, min: 0, max: 100 },
        );
        panel.setSize(lineWidth, 184);

        return {
            panel,
            editor: {
                read: (current) => current.extensionType === "Label"
                    ? {
                        ...current,
                        title: title.text,
                        titleColor: titleColorSet.selected ? currentTitleColor : "",
                        titleFontSize: titleFontSizeSet.selected ? fontSizeBinding.getValue() : 0,
                        icon: icon.text.trim(),
                        inputSettings: inputSettingsState ? structuredClone(inputSettingsState) : null,
                        sound: sound.text.trim(),
                        soundVolumeScale: Math.max(0, Math.min(1, volume.numberValue / 100)),
                    }
                    : null,
            },
            disposers,
        };
    }

    if (instance.extensionType === "Slider") {
        const panel = fgui.UIPackage.createObject("Builder", "SliderPropsPanel").asCom;
        panel.name = "commandSliderInstancePanel";
        const min = configureInlineNumeric(panel, "min", instance.min, editable, eventOwner, onCommit);
        const max = configureInlineNumeric(panel, "max", instance.max, editable, eventOwner, onCommit);
        const value = configureInlineNumeric(panel, "value", instance.value, editable, eventOwner, onCommit);
        panel.setSize(lineWidth, 94);
        return {
            panel,
            editor: {
                read: (current) => current.extensionType === "Slider"
                    ? {
                        ...current,
                        min: min.numberValue,
                        max: max.numberValue,
                        value: value.numberValue,
                    }
                    : null,
            },
            disposers,
        };
    }

    if (instance.extensionType === "ProgressBar") {
        const panel = fgui.UIPackage.createObject("Builder", "ProgressBarPropsPanel").asCom;
        panel.name = "commandProgressBarInstancePanel";
        const min = configureInlineNumeric(panel, "min", instance.min, editable, eventOwner, onCommit);
        const max = configureInlineNumeric(panel, "max", instance.max, editable, eventOwner, onCommit);
        const value = configureInlineNumeric(panel, "value", instance.value, editable, eventOwner, onCommit);
        const sound = configureInlineTextInput(panel, "sound", instance.sound, editable, eventOwner, onCommit);
        const volume = configureInlineNumeric(
            panel,
            "volume",
            Math.round((instance.soundVolumeScale ?? 1) * 100),
            editable,
            eventOwner,
            onCommit,
            { integer: true, min: 0, max: 100 },
        );
        panel.setSize(lineWidth, 146);
        return {
            panel,
            editor: {
                read: (current) => current.extensionType === "ProgressBar"
                    ? {
                        ...current,
                        min: min.numberValue,
                        max: max.numberValue,
                        value: value.numberValue,
                        sound: sound.text.trim(),
                        soundVolumeScale: Math.max(0, Math.min(1, volume.numberValue / 100)),
                    }
                    : null,
            },
            disposers,
        };
    }

    if (instance.extensionType === "ComboBox") {
        const panel = fgui.UIPackage.createObject("Builder", "ComboBoxPropsPanel").asCom;
        panel.name = "commandComboBoxInstancePanel";
        const title = configureInlineTextInput(panel, "title", instance.title, editable, eventOwner, onCommit);
        const titleColorSet = configureInlineToggle(panel, "titleColorSet", Boolean(instance.titleColor), editable, eventOwner, () => {
            if (titleColorControl) {
                titleColorControl.touchable = editable && titleColorSet.selected;
                titleColorControl.grayed = !editable || !titleColorSet.selected;
            }
            onCommit();
        });
        let currentTitleColor = instance.titleColor || "#000000";
        const titleColorControl = panel.getChild("titleColor");
        if (titleColorControl) {
            titleColorControl.touchable = editable && titleColorSet.selected;
            titleColorControl.grayed = !editable || !titleColorSet.selected;
            disposers.push(bindColorInputWithPreset(titleColorControl, {
                eventOwner,
                getColor: () => currentTitleColor,
                setColor: (hex) => { currentTitleColor = hex; },
                ariaLabel: "下拉框标题颜色",
                presets: colorPresets,
                tooltipsPrefix: "标题颜色",
                onCommit: () => onCommit(),
            }));
        }
        const icon = configureInlineTextInput(panel, "icon", instance.icon, editable, eventOwner, onCommit);
        const visibleItemCount = configureInlineNumeric(
            panel,
            "visibleItemCount",
            instance.visibleItemCount,
            editable,
            eventOwner,
            onCommit,
            { integer: true, min: 0 },
        );
        const direction = configureInlineCombo(
            panel,
            "direction",
            ["自动", "向下", "向上"],
            ["0", "1", "2"],
            String(instance.popupDirection),
            editable,
            eventOwner,
            onCommit,
        );
        const sound = configureInlineTextInput(panel, "sound", instance.sound, editable, eventOwner, onCommit);
        const volume = configureInlineNumeric(
            panel,
            "volume",
            Math.round((instance.soundVolumeScale ?? 1) * 100),
            editable,
            eventOwner,
            onCommit,
            { integer: true, min: 0, max: 100 },
        );
        let selectedCtrl = instance.selectionController || "";
        const selectionCtrlHost = panel.getChild("selectionController");
        if (selectionCtrlHost) {
            selectionCtrlHost.touchable = editable;
            selectionCtrlHost.grayed = !editable;
        }
        disposers.push(bindDropdownPickerButton(selectionCtrlHost, {
            eventOwner,
            emptyLabel: "无控制器",
            getValue: () => selectedCtrl,
            getOptions: () => [
                { label: "(无)", value: "" },
                ...controllers.map((ctrl) => ({ label: ctrl.name, value: ctrl.name })),
            ],
            onSelect: (next) => {
                selectedCtrl = next;
                onCommit();
            },
        }));

        const editItemsBtn = panel.getChild("n77")?.asButton;
        if (editItemsBtn) {
            editItemsBtn.title = `编辑列表项目 (${instance.items?.length || 0})`;
            setActionEnabled(editItemsBtn, editable);
            if (editable) {
                const onEditComboItems = (): void => {
                    if (onOpenComboItems) onOpenComboItems();
                    else onOpenDetails();
                };
                editItemsBtn.onClick(eventOwner, onEditComboItems);
                disposers.push(() => editItemsBtn.offClick(eventOwner, onEditComboItems));
            }
        }
        panel.setSize(lineWidth, 272);

        return {
            panel,
            editor: {
                read: (current) => current.extensionType === "ComboBox"
                    ? {
                        ...current,
                        title: title.text,
                        titleColor: titleColorSet.selected ? currentTitleColor : "",
                        icon: icon.text.trim(),
                        visibleItemCount: Math.max(0, Math.round(visibleItemCount.numberValue)),
                        popupDirection: Number(direction.value || 0),
                        sound: sound.text.trim(),
                        soundVolumeScale: Math.max(0, Math.min(1, volume.numberValue / 100)),
                        selectionController: selectedCtrl,
                    }
                    : null,
            },
            disposers,
        };
    }

    return null;
}
