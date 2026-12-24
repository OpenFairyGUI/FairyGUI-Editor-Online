import {
    componentCustomPropertyTargetExists,
    prepareSetComponentProperties,
    readComponentProperties,
    type HighRiskTransactionPreparation,
} from "../commands/HighRiskAuthoringTransactions";
import { findResource } from "../commands/AuthoringTransactionSupport";
import type {
    ComponentCustomPropertyDefinition,
    ComponentEditableProperties,
    EditorComponentSelector,
} from "../model/EditorCommand";
import type { ProjectSnapshotComponent } from "../model/ProjectSnapshot";
import type { EditorNumericInput } from "../ui/EditorUiExtensions";
import type { BrowserPluginComponentExtensionDefinition } from "../runtime/BrowserPluginHost";
import {
    fairyGuiColorToRgbHex,
    replaceFairyGuiColorRgb,
} from "../runtime/FairyGuiColor";
import {
    addDialogFooterDivider,
    bindDropdownPickerButton,
    bindModalDialogLifecycle,
    createDialogButton,
    createDialogSectionCard,
    createInspectorButton,
    createInspectorTextInput,
    createTimelineComboBox,
    disposeGObject,
    disposePopupMenu,
    openBrowserColorPicker,
    prepareFixedConfirmDialog,
} from "../ui/EditorFormControls";

export type ComponentPropertyEditorContext = {
    getSelectedComponentSelector(): EditorComponentSelector | null;
    getSelectedComponent(): ProjectSnapshotComponent | null;
    getWorkingProject(): unknown | null;
    getRegisteredComponentExtensions?: () => readonly BrowserPluginComponentExtensionDefinition[];
    getActiveDialog(): fgui.Window | null;
    setActiveDialog(dialog: fgui.Window | null): void;
    applyPreparation(preparation: HighRiskTransactionPreparation): Promise<boolean>;
    setStatus(message: string): void;
    setDebugAttribute(name: string, value: string): void;
    eventOwner: object;
};

export function showComponentCustomPropertyDefinitionsEditor(options: ComponentPropertyEditorContext): void {
    const selector = options.getSelectedComponentSelector();
    const selectedComponent = options.getSelectedComponent();
    const project = options.getWorkingProject();
    const resource = selector
        ? findResource(project, {
            packageId: selector.packageId,
            resourceId: selector.componentResourceId,
        })
        : null;
    if (!selector || !selectedComponent || resource?.kind !== "component" || !resource.component) {
        options.setStatus("Component custom properties unavailable: no component selected.");
        return;
    }

    const current = readComponentProperties(resource.component);
    let properties = structuredClone(current.customProperties);
    options.getActiveDialog()?.dispose();
    const dialog = new fgui.Window();
    dialog.modal = true;
    dialog.name = "desktopComponentCustomPropertyDefinitionsDialog";
    const content = fgui.UIPackage.createObject("Builder", "ComPropertyEditDialog").asCom;
    content.getChild("frame").asLabel.title = `${selectedComponent.name} - Custom Properties`;
    const list = content.getChild("list").asList;
    const rowInput = (row: fgui.GComponent, name: string): fgui.GTextInput => {
        const host = row.getChild(name).asCom;
        host.getController("c1").selectedIndex = 1;
        const input = host.getChild("input").asTextInput;
        input.editable = true;
        return input;
    };
    const readRows = (): ComponentCustomPropertyDefinition[] => {
        const rows: ComponentCustomPropertyDefinition[] = [];
        for (let index = 0; index < list.numChildren; index += 1) {
            const row = list.getChildAt(index).asCom;
            rows.push({
                target: rowInput(row, "target").text.trim(),
                propertyId: row.getController("propertyId").selectedIndex as 0 | 1,
                label: rowInput(row, "label").text.trim(),
            });
        }
        return rows;
    };
    const render = (selectedIndex = Math.min(list.selectedIndex, properties.length - 1)): void => {
        list.removeChildrenToPool();
        for (const property of properties) {
            const row = list.addItemFromPool().asCom;
            rowInput(row, "target").text = property.target;
            row.getController("propertyId").selectedIndex = property.propertyId;
            rowInput(row, "label").text = property.label;
        }
        list.selectedIndex = Math.max(-1, Math.min(selectedIndex, properties.length - 1));
    };
    render(properties.length > 0 ? 0 : -1);
    content.getChild("addItem").onClick(options.eventOwner, () => {
        properties = readRows();
        properties.push({ target: "", propertyId: 0, label: "" });
        render(properties.length - 1);
    });
    content.getChild("insertItem").onClick(options.eventOwner, () => {
        properties = readRows();
        const index = list.selectedIndex < 0 ? properties.length : list.selectedIndex;
        properties.splice(index, 0, { target: "", propertyId: 0, label: "" });
        render(index);
    });
    content.getChild("removeItem").onClick(options.eventOwner, () => {
        properties = readRows();
        if (list.selectedIndex < 0) return;
        properties.splice(list.selectedIndex, 1);
        render(Math.min(list.selectedIndex, properties.length - 1));
    });
    content.getChild("moveUp").onClick(options.eventOwner, () => {
        properties = readRows();
        const index = list.selectedIndex;
        if (index <= 0) return;
        [properties[index - 1], properties[index]] = [properties[index], properties[index - 1]];
        render(index - 1);
    });
    content.getChild("moveDown").onClick(options.eventOwner, () => {
        properties = readRows();
        const index = list.selectedIndex;
        if (index < 0 || index >= properties.length - 1) return;
        [properties[index], properties[index + 1]] = [properties[index + 1], properties[index]];
        render(index + 1);
    });

    let busy = false;
    content.getChild("save").onClick(options.eventOwner, async () => {
        if (busy) return;
        properties = readRows();
        const keys = new Set<string>();
        for (const property of properties) {
            const key = `${property.target}\0${property.propertyId}`;
            if (
                !property.target
                || keys.has(key)
                || !componentCustomPropertyTargetExists(project, selector, property.target)
            ) {
                options.setStatus(`Invalid or duplicate custom property target: ${property.target || "(empty)"}.`);
                return;
            }
            keys.add(key);
        }
        if (JSON.stringify(properties) === JSON.stringify(current.customProperties)) {
            options.setStatus("Component custom properties are unchanged.");
            dialog.dispose();
            return;
        }
        busy = true;
        try {
            const applied = await options.applyPreparation(prepareSetComponentProperties(
                options.getWorkingProject(),
                selector,
                {
                    width: Number(resource.component?.size?.width || selectedComponent.width),
                    height: Number(resource.component?.size?.height || selectedComponent.height),
                },
                { ...current, customProperties: properties },
            ));
            if (customLifecycle.isDisposed() || !applied) return;
            options.setDebugAttribute(
                "data-fairy-editor-component-custom-properties",
                `${selector.componentResourceId}:${properties.length}`,
            );
            customLifecycle.close();
        } finally {
            busy = false;
        }
    });
    const customLifecycle = bindModalDialogLifecycle(dialog, {
        eventOwner: options.eventOwner,
        getActiveDialog: options.getActiveDialog,
        setActiveDialog: options.setActiveDialog,
    });
    content.getChild("close").onClick(options.eventOwner, () => {
        options.setStatus("Component custom properties edit cancelled.");
        customLifecycle.close();
    });
    dialog.contentPane = content;
    dialog.show();
    dialog.centerOn(fgui.GRoot.inst, true);
    options.setActiveDialog(dialog);
    options.setDebugAttribute(
        "data-fairy-editor-component-custom-properties-editor",
        selector.componentResourceId,
    );
    options.setStatus(`Editing custom properties for ${selectedComponent.name}.`);
}

export function showComponentPropertiesEditor(options: ComponentPropertyEditorContext): void {
    const selector = options.getSelectedComponentSelector();
    const selectedComponent = options.getSelectedComponent();
    const resource = selector
        ? findResource(options.getWorkingProject(), {
            packageId: selector.packageId,
            resourceId: selector.componentResourceId,
        })
        : null;
    if (!selector || !selectedComponent || resource?.kind !== "component" || !resource.component) {
        options.setStatus("Component properties unavailable: no component selected.");
        return;
    }

    const current = readComponentProperties(resource.component);
    options.getActiveDialog()?.dispose();
    const dialog = new fgui.Window();
    dialog.modal = true;
    dialog.name = "desktopComponentPropertiesDialog";
    const dialogWidth = 624;
    const dialogHeight = 580;
    const leftColumnX = 16;
    const rightColumnX = 318;
    const columnWidth = 290;
    const content = prepareFixedConfirmDialog(
        `${selectedComponent.name} - 组件属性`,
        dialogWidth,
        dialogHeight,
    );

    const basicCard = createDialogSectionCard(
        content,
        "componentBasicSectionCard",
        "基础属性",
        leftColumnX,
        34,
        columnWidth,
        394,
    );
    const panel = fgui.UIPackage.createObject("Builder", "ComPropsPanel").asCom;
    panel.name = "componentPropertiesPanel";
    panel.setXY(10, 27);
    const anchorCheckbox = panel.getChild("anchor");
    if (anchorCheckbox) anchorCheckbox.x = 87;
    const opaqueCheckbox = panel.getChild("opaque");
    if (opaqueCheckbox) opaqueCheckbox.x = 87;
    basicCard.addChild(panel);

    const label = (name: string): fgui.GLabel => panel.getChild(name).asLabel;
    label("width").title = String(selectedComponent.width);
    label("height").title = String(selectedComponent.height);
    label("minWidth").title = String(current.minSize.width);
    label("minHeight").title = String(current.minSize.height);
    label("maxWidth").title = String(current.maxSize.width);
    label("maxHeight").title = String(current.maxSize.height);
    label("pivotX").title = String(current.pivot.x);
    label("pivotY").title = String(current.pivot.y);
    label("initName").title = current.initName;
    label("margin").title = [
        current.margin.top,
        current.margin.bottom,
        current.margin.left,
        current.margin.right,
    ].join(",");
    panel.getChild("anchor").asButton.selected = current.pivotAsAnchor;
    panel.getChild("opaque").asButton.selected = !current.opaque;
    const bgColorEnabled = panel.getChild("bgColorEnabled").asButton;
    bgColorEnabled.selected = current.bgColorEnabled;

    const overflow = panel.getChild("overflow2").asComboBox;
    overflow.items = ["可见", "隐藏", "水平滚动", "垂直滚动", "自由滚动"];
    overflow.values = ["visible", "hidden", "scroll-horizontal", "scroll-vertical", "scroll-both"];
    overflow.selectedIndex = current.overflow === 2 ? current.scrollType + 2 : current.overflow;

    const extensionType = panel.getChild("extentionId").asComboBox;
    const registeredExtensions = options.getRegisteredComponentExtensions?.() || [];
    const builtInLabelMap: Record<string, string> = {
        "": "无（普通组件）",
        Button: "按钮 (Button)",
        Label: "标签 (Label)",
        ComboBox: "下拉框 (ComboBox)",
        ProgressBar: "进度条 (ProgressBar)",
        Slider: "滑动条 (Slider)",
        ScrollBar: "滚动条 (ScrollBar)",
    };
    const extItems: string[] = [builtInLabelMap[current.extensionType] || current.extensionType || "无（普通组件）"];
    const extValues: string[] = [`base:${current.extensionType}`];
    const sortedExtensions = [...registeredExtensions].sort((left, right) => (
        Number(right.baseExtensionType === current.extensionType) - Number(left.baseExtensionType === current.extensionType)
        || left.displayName.localeCompare(right.displayName)
    ));
    for (const ext of sortedExtensions) {
        const baseLabel = ext.baseExtensionType || "Component";
        extItems.push(`${ext.displayName} [${ext.id} · ${baseLabel}]`);
        extValues.push(`custom:${ext.id}`);
    }
    if (current.customExtensionId && !extValues.includes(`custom:${current.customExtensionId}`)) {
        extItems.push(`${current.customExtensionId}（未注册）`);
        extValues.push(`custom:${current.customExtensionId}`);
    }
    extensionType.items = extItems;
    extensionType.values = extValues;
    const initialExtValue = current.customExtensionId
        ? `custom:${current.customExtensionId}`
        : `base:${current.extensionType}`;
    extensionType.selectedIndex = Math.max(0, extValues.indexOf(initialExtValue));
    extensionType.enabled = registeredExtensions.length > 0 || Boolean(current.customExtensionId);
    extensionType.tooltips = registeredExtensions.length > 0 || Boolean(current.customExtensionId)
        ? "选择浏览器插件注册的自定义组件扩展（自动同步其内置基类 extensionType）。"
        : "内置扩展类型在创建时确定；安装并启用声明 componentExtensions 的浏览器插件后可选择自定义扩展。";
    let pivotPresetMenu: fgui.PopupMenu | null = null;
    const pivotPreset = panel.getChild("n92").asButton;
    pivotPreset.enabled = true;
    pivotPreset.tooltips = "选择轴心预设";
    pivotPreset.onClick(options.eventOwner, () => {
        disposePopupMenu(pivotPresetMenu);
        const menu = new fgui.PopupMenu();
        pivotPresetMenu = menu;
        for (const [title, x, y] of [
            ["左上", 0, 0], ["上中", 0.5, 0], ["右上", 1, 0],
            ["左中", 0, 0.5], ["中心", 0.5, 0.5], ["右中", 1, 0.5],
            ["左下", 0, 1], ["下中", 0.5, 1], ["右下", 1, 1],
        ] as const) {
            menu.addItem(title, () => {
                label("pivotX").title = String(x);
                label("pivotY").title = String(y);
            });
        }
        menu.show(pivotPreset);
    });
    panel.getChild("fitSize").enabled = true;
    panel.getChild("fitSize").asButton.onClick(options.eventOwner, () => {
        const bounds = (resource.component?.displayList || []).reduce((value, node) => ({
            width: Math.max(value.width, Number(node.position?.x || 0) + Number(node.size?.width || 0)),
            height: Math.max(value.height, Number(node.position?.y || 0) + Number(node.size?.height || 0)),
        }), { width: 0, height: 0 });
        label("width").title = String(Math.max(1, Math.ceil(bounds.width)));
        label("height").title = String(Math.max(1, Math.ceil(bounds.height)));
    });

    let scrollDraft = structuredClone(current);
    let activeScrollDialog: fgui.Window | null = null;
    const scrollEditButton = panel.getChild("scrollEdit").asButton;
    scrollEditButton.enabled = true;
    scrollEditButton.tooltips = "滚动设置…";
    scrollEditButton.onClick(options.eventOwner, () => {
        disposeGObject(activeScrollDialog);
        const scrollDialog = new fgui.Window();
        scrollDialog.modal = true;
        activeScrollDialog = scrollDialog;
        const scrollLifecycle = bindModalDialogLifecycle(scrollDialog, {
            eventOwner: options.eventOwner,
            onDispose: () => {
                if (activeScrollDialog === scrollDialog) activeScrollDialog = null;
            },
        });
        const scrollPanel = fgui.UIPackage.createObject("Builder", "ScrollPropsPanel").asCom;
        const scrollDialogWidth = Math.max(304, Math.ceil(scrollPanel.width) + 32);
        const scrollPanelHeight = Math.max(480, Math.ceil(scrollPanel.height));
        const scrollDialogHeight = scrollPanelHeight + 88;
        const scrollContent = prepareFixedConfirmDialog("滚动设置", scrollDialogWidth, scrollDialogHeight);
        scrollPanel.setXY(Math.round((scrollDialogWidth - scrollPanel.width) / 2), 34);
        scrollContent.addChild(scrollPanel);
        const scrollLabel = (name: string): fgui.GLabel => scrollPanel.getChild(name).asLabel;
        const display = scrollPanel.getChild("scrollBarDisplay").asComboBox;
        display.items = ["默认", "可见", "自动", "隐藏"];
        display.values = ["0", "1", "2", "3"];
        display.selectedIndex = scrollDraft.scrollBarDisplay;
        const bounce = scrollPanel.getChild("scrollBounceBackEffect").asComboBox;
        bounce.items = ["默认", "启用", "禁用"];
        bounce.values = ["0", "1", "2"];
        bounce.selectedIndex = scrollDraft.scrollBarFlags & 64 ? 1 : scrollDraft.scrollBarFlags & 128 ? 2 : 0;
        const touch = scrollPanel.getChild("scrollTouchEffect").asComboBox;
        touch.items = ["默认", "启用", "禁用"];
        touch.values = ["0", "1", "2"];
        touch.selectedIndex = scrollDraft.scrollBarFlags & 16 ? 1 : scrollDraft.scrollBarFlags & 32 ? 2 : 0;
        for (const [name, value] of [
            ["vtScrollBarRes", scrollDraft.vtScrollBarRes],
            ["hzScrollBarRes", scrollDraft.hzScrollBarRes],
            ["scrollBarMarginTop", scrollDraft.scrollBarMargin.top],
            ["scrollBarMarginBottom", scrollDraft.scrollBarMargin.bottom],
            ["scrollBarMarginLeft", scrollDraft.scrollBarMargin.left],
            ["scrollBarMarginRight", scrollDraft.scrollBarMargin.right],
            ["headerRes", scrollDraft.headerRes],
            ["footerRes", scrollDraft.footerRes],
        ] as const) scrollLabel(name).title = String(value);
        const flagControls = [
            ["scrollBarOnLeft", 1], ["scrollSnapping", 2], ["scrollBarInDemand", 4],
            ["scrollPageMode", 8], ["inertiaDisabled", 256], ["maskDisabled", 512],
            ["floating", 1024], ["dontClipMargin", 2048],
        ] as const;
        for (const [name, bit] of flagControls) scrollPanel.getChild(name).asButton.selected = Boolean(scrollDraft.scrollBarFlags & bit);
        scrollPanel.getChild("globalSettings").enabled = false;
        const scrollFooterY = scrollDialogHeight - 38;
        addDialogFooterDivider(scrollContent, "scrollSettingsFooterDivider", 16, scrollFooterY - 10, scrollDialogWidth - 32);
        const saveScroll = createDialogButton(scrollContent, "scrollSettingsSave", "保存", scrollDialogWidth - 186, scrollFooterY, 80, 25);
        const closeScroll = createDialogButton(scrollContent, "scrollSettingsClose", "关闭", scrollDialogWidth - 96, scrollFooterY, 80, 25);
        saveScroll.onClick(options.eventOwner, () => {
            const margins = ["scrollBarMarginTop", "scrollBarMarginBottom", "scrollBarMarginLeft", "scrollBarMarginRight"]
                .map((name) => Number(scrollLabel(name).title));
            if (margins.some((value) => !Number.isFinite(value))) {
                options.setStatus("Scroll bar margins must be numeric.");
                return;
            }
            let flags = 0;
            for (const [name, bit] of flagControls) if (scrollPanel.getChild(name).asButton.selected) flags |= bit;
            if (touch.selectedIndex === 1) flags |= 16;
            if (touch.selectedIndex === 2) flags |= 32;
            if (bounce.selectedIndex === 1) flags |= 64;
            if (bounce.selectedIndex === 2) flags |= 128;
            scrollDraft = {
                ...scrollDraft,
                scrollBarDisplay: display.selectedIndex,
                scrollBarFlags: flags,
                scrollBarMargin: { top: margins[0], bottom: margins[1], left: margins[2], right: margins[3] },
                vtScrollBarRes: scrollLabel("vtScrollBarRes").title.trim(),
                hzScrollBarRes: scrollLabel("hzScrollBarRes").title.trim(),
                headerRes: scrollLabel("headerRes").title.trim(),
                footerRes: scrollLabel("footerRes").title.trim(),
            };
            scrollLifecycle.close();
        });
        closeScroll.onClick(options.eventOwner, () => scrollLifecycle.close());
        scrollDialog.contentPane = scrollContent;
        scrollDialog.show();
        scrollDialog.centerOn(fgui.GRoot.inst, true);
    });

    const advancedCard = createDialogSectionCard(
        content,
        "componentAdvancedSectionCard",
        "裁剪与编号",
        leftColumnX,
        438,
        columnWidth,
        84,
    );
    const addAlignedCardLabel = (name: string, text: string, y: number): void => {
        const field = new fgui.GTextField();
        field.name = name;
        field.touchable = false;
        field.fontSize = 12;
        field.color = "#bdbdbd";
        field.align = "center";
        field.valign = "middle";
        field.singleLine = true;
        field.setXY(14, y);
        field.setSize(80, 20);
        field.text = text;
        advancedCard.addChild(field);
    };
    const addAxisHint = (name: string, text: string, x: number, y: number): void => {
        const hint = new fgui.GTextField();
        hint.name = name;
        hint.touchable = false;
        hint.fontSize = 11;
        hint.color = "#9e9e9e";
        hint.align = "center";
        hint.valign = "middle";
        hint.singleLine = true;
        hint.setXY(x, y);
        hint.setSize(14, 20);
        hint.text = text;
        advancedCard.addChild(hint);
    };
    addAlignedCardLabel("componentClipLabel", "边缘羽化", 31);
    addAxisHint("componentClipXAxis", "X", 97, 31);
    addAxisHint("componentClipYAxis", "Y", 177, 31);
    addAlignedCardLabel("componentIdNumLabel", "节点自增编号", 57);
    const advancedInputs = {
        clipX: createInspectorTextInput(advancedCard, "componentClipX", 112, 31, 58, String(current.clipSoftness.x), true),
        clipY: createInspectorTextInput(advancedCard, "componentClipY", 192, 31, 57, String(current.clipSoftness.y), true),
        idNum: createInspectorTextInput(advancedCard, "componentIdNum", 97, 57, 152, String(current.idNum), true),
    };

    const designCard = createDialogSectionCard(
        content,
        "componentDesignSectionCard",
        "设计图",
        rightColumnX,
        34,
        columnWidth,
        172,
    );
    const designPanel = fgui.UIPackage.createObject("Builder", "ComDesignPropsPanel").asCom;
    designPanel.setXY(10, 26);
    designPanel.getChild("src").asLabel.title = current.designImage;
    designPanel.getChild("offsetX").asLabel.title = String(current.designImageOffset.x);
    designPanel.getChild("offsetY").asLabel.title = String(current.designImageOffset.y);
    const designAlphaInput = designPanel.getChild("alpha") as EditorNumericInput;
    designAlphaInput.x = 87;
    designAlphaInput.configure({ integer: true, min: 0, max: 100 });
    designAlphaInput.title = String(current.designImageAlpha);
    const designLayerLow = designPanel.getChild("layer");
    if (designLayerLow) designLayerLow.x = 87;
    const designLayerTop = designPanel.getChild("n67");
    if (designLayerTop) designLayerTop.x = 172;
    const designForTest = designPanel.getChild("forTest").asButton;
    designForTest.x = 87;
    designPanel.getController("layer").selectedIndex = current.designImageLayer;
    designForTest.selected = current.designImageForTest;
    designCard.addChild(designPanel);

    const pageCard = createDialogSectionCard(
        content,
        "componentPageSectionCard",
        "分页控制",
        rightColumnX,
        216,
        columnWidth,
        64,
    );
    const pagePanel = fgui.UIPackage.createObject("Builder", "ComPropsPanel2").asCom;
    pagePanel.setXY(10, 28);
    const pageControllerControl = pagePanel.getChild("pageController");
    pageControllerControl.width = 152;
    pageControllerControl.asLabel.title = current.pageController;
    const disposePageControllerPicker = bindDropdownPickerButton(pageControllerControl, {
        eventOwner: options.eventOwner,
        getOptions: () => (resource.component?.controllers || [])
            .map((controller) => String(controller?.name || ""))
            .filter(Boolean)
            .map((name) => ({ label: name, value: name })),
        getValue: () => pageControllerControl.asLabel.title.trim(),
        onSelect: (value) => { pageControllerControl.asLabel.title = value; },
        tooltips: "选择分页控制器",
    });
    pageCard.addChild(pagePanel);

    const etcCard = createDialogSectionCard(
        content,
        "componentEtcSectionCard",
        "其他属性",
        rightColumnX,
        290,
        columnWidth,
        232,
    );
    const etcPanel = fgui.UIPackage.createObject("Builder", "ComEtcPropsPanel").asCom;
    etcPanel.setXY(10, 28);
    etcPanel.getChild("remark").asLabel.title = current.remark;
    const showSoundField = etcPanel.getChild("showSound");
    showSoundField.x = 87;
    showSoundField.asLabel.title = current.showSound;
    const hideSoundField = etcPanel.getChild("hideSound");
    hideSoundField.x = 87;
    hideSoundField.asLabel.title = current.hideSound;
    const editCustomPropsButton = etcPanel.getChild("editCustomProps");
    editCustomPropsButton.x = 87;
    editCustomPropsButton.enabled = false;
    editCustomPropsButton.tooltips = "请在右键菜单“自定义属性…”或属性检查器的“自定义属性”栏中编辑。";
    etcCard.addChild(etcPanel);
    const etcHint = new fgui.GTextField();
    etcHint.name = "componentCustomPropsHint";
    etcHint.touchable = false;
    etcHint.fontSize = 11;
    etcHint.color = "#8c8c8c";
    etcHint.singleLine = true;
    etcHint.setXY(14, 211);
    etcHint.setSize(columnWidth - 28, 16);
    etcHint.text = "自定义属性定义请通过右键菜单“自定义属性…”编辑";
    etcCard.addChild(etcHint);

    const targetNodes = (resource.component.displayList || [])
        .filter((node) => node.kind === "image" || node.kind === "graph")
        .filter((node) => Boolean(node.id));
    const createTargetInput = (name: string, y: number, value: string): fgui.GComboBox => {
        const items = ["(无)", ...targetNodes.map((node) => (
            `${node.name || node.id} (${node.kind}, ${node.id})`
        ))];
        const values = ["", ...targetNodes.map((node) => String(node.id))];
        if (value && !values.includes(value)) {
            items.push(`Current unsupported (${value})`);
            values.push(value);
        }
        return createTimelineComboBox(
            panel,
            name,
            87,
            y,
            152,
            items,
            values,
            Math.max(0, values.indexOf(value)),
        );
    };
    panel.getChild("mask").visible = false;
    panel.getChild("hitTestSource").visible = false;
    const maskInput = createTargetInput("componentMaskTarget", 201, current.mask);
    const hitTestInput = createTargetInput("componentHitTestTarget", 254, current.hitTest);
    const reversedMask = panel.getChild("reversedMask").asButton;
    reversedMask.selected = current.reversedMask;
    const syncMaskState = (): void => {
        reversedMask.grayed = !maskInput.value;
        reversedMask.touchable = Boolean(maskInput.value);
        if (!maskInput.value) reversedMask.selected = false;
    };
    maskInput.on(fgui.Events.STATE_CHANGED, options.eventOwner, syncMaskState);
    syncMaskState();

    const bgColorButton = panel.getChild("bgColor").asButton;
    const colorSwatch = bgColorButton.getChild("n1").asGraph;
    let bgColorValue = current.bgColor;
    const pickerColor = fairyGuiColorToRgbHex(bgColorValue, "#383838");
    colorSwatch.fillColor = pickerColor;
    bgColorButton.tooltips = `Background color: ${bgColorValue || "(default)"}. Click to pick.`;
    let disposeColorPicker: (() => void) | null = null;
    const removeColorPicker = (): void => {
        disposeColorPicker?.();
        disposeColorPicker = null;
    };
    bgColorButton.onClick(options.eventOwner, () => {
        removeColorPicker();
        disposeColorPicker = openBrowserColorPicker({
            initialColor: fairyGuiColorToRgbHex(bgColorValue, pickerColor),
            ariaLabel: "Component background color",
            anchor: bgColorButton,
            dataAttributes: { "data-fairy-editor-component-background-color": selector.componentResourceId },
            onInput: (nextColor) => {
                bgColorValue = replaceFairyGuiColorRgb(bgColorValue, nextColor);
                colorSwatch.fillColor = fairyGuiColorToRgbHex(bgColorValue, "#383838");
                bgColorButton.tooltips = `Background color: ${bgColorValue}. Click to pick.`;
                bgColorEnabled.selected = true;
                options.setDebugAttribute("data-fairy-editor-component-background-color-draft", bgColorValue);
            },
            onClose: () => { disposeColorPicker = null; },
        });
    });
    const clearBackgroundColor = createInspectorButton(
        panel,
        "componentBackgroundColorClear",
        "清除",
        167,
        332,
        72,
    );
    clearBackgroundColor.onClick(options.eventOwner, () => {
        removeColorPicker();
        bgColorValue = "";
        colorSwatch.fillColor = "#383838";
        bgColorButton.tooltips = "Background color: (default). Click to pick.";
        bgColorEnabled.selected = false;
        options.setDebugAttribute("data-fairy-editor-component-background-color-draft", "cleared");
    });

    const footerDividerY = 532;
    const footerButtonY = 543;
    addDialogFooterDivider(content, "componentPropertiesFooterDivider", leftColumnX, footerDividerY, dialogWidth - leftColumnX * 2);
    const applyButton = createDialogButton(content, "componentPropertiesApply", "应用", 348, footerButtonY, 80, 25);
    const saveButton = createDialogButton(content, "componentPropertiesSave", "保存", 438, footerButtonY, 80, 25);
    const closeButton = createDialogButton(content, "componentPropertiesClose", "关闭", 528, footerButtonY, 80, 25);

    let busy = false;
    const readNumber = (name: string): number => Number(label(name).title.trim());
    const readProperties = (): { size: { width: number; height: number }; properties: ComponentEditableProperties } | null => {
        const margin = label("margin").title.split(",").map((value) => Number(value.trim()));
        if (margin.length !== 4 || margin.some((value) => !Number.isFinite(value))) {
            options.setStatus("Component margin must contain top,bottom,left,right.");
            return null;
        }
        const selectedOverflow = overflow.selectedIndex;
        const backgroundEnabled = bgColorEnabled.selected;
        const designImageAlpha = Number(designPanel.getChild("alpha").asLabel.title);
        const designImageLayer = designPanel.getController("layer").selectedIndex;
        const designImageX = Number(designPanel.getChild("offsetX").asLabel.title);
        const designImageY = Number(designPanel.getChild("offsetY").asLabel.title);
        const clipX = Number(advancedInputs.clipX.text);
        const clipY = Number(advancedInputs.clipY.text);
        const idNum = Number(advancedInputs.idNum.text);
        if (
            ![designImageAlpha, designImageLayer, designImageX, designImageY, clipX, clipY, idNum].every(Number.isFinite)
            || !Number.isInteger(designImageAlpha)
            || designImageAlpha < 0
            || designImageAlpha > 100
        ) {
            options.setStatus("设计图透明度须为 0-100 的整数，且高级属性须为有效数字。");
            return null;
        }
        const selectedExtRaw = extensionType.value || `base:${current.extensionType}`;
        let nextCustomExtensionId = current.customExtensionId;
        let nextExtensionType = current.extensionType;
        if (selectedExtRaw.startsWith("base:")) {
            nextCustomExtensionId = "";
            nextExtensionType = selectedExtRaw.slice(5);
        } else if (selectedExtRaw.startsWith("custom:")) {
            const customId = selectedExtRaw.slice(7);
            const matchedExt = registeredExtensions.find((ext) => ext.id === customId);
            nextCustomExtensionId = customId;
            nextExtensionType = matchedExt ? matchedExt.baseExtensionType : current.extensionType;
        }
        return {
            size: {
                width: readNumber("width"),
                height: readNumber("height"),
            },
            properties: {
                ...scrollDraft,
                customExtensionId: nextCustomExtensionId,
                extensionType: nextExtensionType,
                minSize: { width: readNumber("minWidth"), height: readNumber("minHeight") },
                maxSize: { width: readNumber("maxWidth"), height: readNumber("maxHeight") },
                pivot: { x: readNumber("pivotX"), y: readNumber("pivotY") },
                pivotAsAnchor: panel.getChild("anchor").asButton.selected,
                overflow: selectedOverflow < 2 ? selectedOverflow : 2,
                scrollType: selectedOverflow < 2 ? current.scrollType : selectedOverflow - 2,
                margin: { top: margin[0], bottom: margin[1], left: margin[2], right: margin[3] },
                initName: label("initName").title,
                opaque: !panel.getChild("opaque").asButton.selected,
                mask: maskInput.value,
                reversedMask: Boolean(maskInput.value) && reversedMask.selected,
                hitTest: hitTestInput.value,
                bgColor: backgroundEnabled ? (bgColorValue || pickerColor) : bgColorValue,
                bgColorEnabled: backgroundEnabled,
                designImage: designPanel.getChild("src").asLabel.title.trim(),
                designImageForTest: designPanel.getChild("forTest").asButton.selected,
                designImageAlpha,
                designImageLayer,
                designImageOffset: { x: designImageX, y: designImageY },
                pageController: pagePanel.getChild("pageController").asLabel.title.trim(),
                showSound: etcPanel.getChild("showSound").asLabel.title.trim(),
                hideSound: etcPanel.getChild("hideSound").asLabel.title.trim(),
                clipSoftness: { x: clipX, y: clipY },
                idNum: Math.trunc(idNum),
                remark: etcPanel.getChild("remark").asLabel.title,
            },
        };
    };
    const apply = async (close: boolean): Promise<void> => {
        if (busy) return;
        const updated = readProperties();
        if (!updated) return;
        busy = true;
        try {
            const preparation = prepareSetComponentProperties(
                options.getWorkingProject(),
                selector,
                updated.size,
                updated.properties,
            );
            if (preparation.ok === false && preparation.code === "component_properties_unchanged") {
                options.setStatus("Component properties are unchanged.");
                if (close) dialog.dispose();
                return;
            }
            const applied = await options.applyPreparation(preparation);
            if (propsLifecycle.isDisposed() || !applied) return;
            options.setDebugAttribute(
                "data-fairy-editor-component-properties",
                `${selector.componentResourceId}:${updated.size.width}x${updated.size.height}:${updated.properties.overflow}:${updated.properties.scrollType}:${updated.properties.pivot.x},${updated.properties.pivot.y}:${updated.properties.opaque}:${updated.properties.initName}:${updated.properties.mask}:${updated.properties.hitTest}:${updated.properties.bgColorEnabled ? updated.properties.bgColor : "disabled"}`,
            );
            if (close) propsLifecycle.close();
        } finally {
            busy = false;
        }
    };
    const propsLifecycle = bindModalDialogLifecycle(dialog, {
        eventOwner: options.eventOwner,
        getActiveDialog: options.getActiveDialog,
        setActiveDialog: options.setActiveDialog,
        onDispose: () => {
            disposePageControllerPicker();
            removeColorPicker();
            disposePopupMenu(pivotPresetMenu);
            pivotPresetMenu = null;
            disposeGObject(activeScrollDialog);
            activeScrollDialog = null;
        },
    });
    applyButton.onClick(options.eventOwner, () => void apply(false));
    saveButton.onClick(options.eventOwner, () => void apply(true));
    closeButton.onClick(options.eventOwner, () => {
        options.setStatus("Component properties edit cancelled.");
        propsLifecycle.close();
    });
    dialog.contentPane = content;
    dialog.show();
    dialog.centerOn(fgui.GRoot.inst, true);
    options.setActiveDialog(dialog);
    options.setDebugAttribute(
        "data-fairy-editor-component-properties-editor",
        `${selector.componentResourceId}:${selectedComponent.width}x${selectedComponent.height}`,
    );
    options.setStatus(`Editing component ${selectedComponent.name}.`);
}

export function showComponentExtensionPropertiesEditor(options: ComponentPropertyEditorContext): void {
    const selector = options.getSelectedComponentSelector();
    const selectedComponent = options.getSelectedComponent();
    const resource = selector
        ? findResource(options.getWorkingProject(), {
            packageId: selector.packageId,
            resourceId: selector.componentResourceId,
        })
        : null;
    if (!selector || !selectedComponent || resource?.kind !== "component" || !resource.component) {
        options.setStatus("Component definition properties unavailable: no component selected.");
        return;
    }

    const current = readComponentProperties(resource.component);
    if (!["Button", "ComboBox", "ProgressBar", "Slider", "ScrollBar"].includes(current.extensionType)) {
        options.setStatus(`${current.extensionType || "Plain"} components have no editable definition-specific fields.`);
        return;
    }

    options.getActiveDialog()?.dispose();
    const dialog = new fgui.Window();
    dialog.modal = true;
    dialog.name = "desktopComponentExtensionPropertiesDialog";
    const panel = fgui.UIPackage.createObject("Builder", `${current.extensionType}PropsPanel2`).asCom;
    const contentWidth = Math.max(316, Math.ceil(panel.width) + 32);
    const contentHeight = Math.max(186, Math.ceil(panel.height) + 92);
    const content = prepareFixedConfirmDialog(
        `${selectedComponent.name} - ${current.extensionType} 扩展属性`,
        contentWidth,
        contentHeight,
    );
    panel.name = "componentExtensionPropertiesPanel";
    panel.setXY(Math.round((contentWidth - panel.width) / 2), 34);
    content.addChild(panel);
    const label = (name: string): fgui.GLabel => panel.getChild(name).asLabel;

    switch (current.extensionType) {
        case "Button": {
            const mode = panel.getChild("mode").asComboBox;
            mode.items = ["Common", "Check", "Radio"];
            mode.values = ["0", "1", "2"];
            mode.selectedIndex = current.buttonMode;
            label("baseSound").title = current.sound;
            label("baseVolume").title = String(current.soundVolumeScale * 100);
            const downEffect = panel.getChild("downEffect").asComboBox;
            downEffect.items = ["None", "Dark", "Scale"];
            downEffect.values = ["0", "1", "2"];
            downEffect.selectedIndex = current.downEffect;
            label("downEffectValue").title = String(current.downEffectValue);
            break;
        }
        case "ComboBox":
            label("dropdown").title = current.dropdown;
            break;
        case "ProgressBar": {
            const titleType = panel.getChild("titleType").asComboBox;
            titleType.items = ["Percent", "Value / Max", "Value", "Max"];
            titleType.values = ["0", "1", "2", "3"];
            titleType.selectedIndex = current.titleType;
            panel.getChild("reverse").asButton.selected = current.reverse;
            break;
        }
        case "Slider": {
            const titleType = panel.getChild("titleType").asComboBox;
            titleType.items = ["Percent", "Value / Max", "Value", "Max"];
            titleType.values = ["0", "1", "2", "3"];
            titleType.selectedIndex = current.titleType;
            panel.getChild("reverse").asButton.selected = current.reverse;
            panel.getChild("wholeNumbers").asButton.selected = current.wholeNumbers;
            panel.getChild("changeOnClick").asButton.selected = current.changeOnClick;
            break;
        }
        case "ScrollBar":
            panel.getChild("fixedGripSize").asButton.selected = current.fixedGripSize;
            break;
    }

    const buttonY = contentHeight - 38;
    addDialogFooterDivider(content, "componentExtensionFooterDivider", 16, buttonY - 10, contentWidth - 32);
    const applyButton = createDialogButton(content, "componentExtensionPropertiesApply", "应用", contentWidth - 276, buttonY, 80, 25);
    const saveButton = createDialogButton(content, "componentExtensionPropertiesSave", "保存", contentWidth - 186, buttonY, 80, 25);
    const closeButton = createDialogButton(content, "componentExtensionPropertiesClose", "关闭", contentWidth - 96, buttonY, 80, 25);

    const readProperties = (): ComponentEditableProperties | null => {
        const updated = structuredClone(current);
        switch (current.extensionType) {
            case "Button": {
                const buttonMode = panel.getChild("mode").asComboBox.selectedIndex;
                const downEffect = panel.getChild("downEffect").asComboBox.selectedIndex;
                const volume = Number(label("baseVolume").title.trim());
                const downEffectValue = Number(label("downEffectValue").title.trim());
                if (
                    buttonMode < 0
                    || buttonMode > 2
                    || downEffect < 0
                    || downEffect > 2
                    || !Number.isFinite(volume)
                    || volume < 0
                    || volume > 100
                    || !Number.isFinite(downEffectValue)
                    || downEffectValue < 0
                ) {
                    options.setStatus("Button definition mode, volume, or down effect is invalid.");
                    return null;
                }
                updated.buttonMode = buttonMode;
                updated.sound = label("baseSound").title.trim();
                updated.soundVolumeScale = volume / 100;
                updated.downEffect = downEffect;
                updated.downEffectValue = downEffectValue;
                break;
            }
            case "ComboBox":
                updated.dropdown = label("dropdown").title.trim();
                break;
            case "ProgressBar": {
                const titleType = panel.getChild("titleType").asComboBox.selectedIndex;
                if (titleType < 0 || titleType > 3) {
                    options.setStatus("ProgressBar title type is invalid.");
                    return null;
                }
                updated.titleType = titleType;
                updated.reverse = panel.getChild("reverse").asButton.selected;
                break;
            }
            case "Slider": {
                const titleType = panel.getChild("titleType").asComboBox.selectedIndex;
                if (titleType < 0 || titleType > 3) {
                    options.setStatus("Slider title type is invalid.");
                    return null;
                }
                updated.titleType = titleType;
                updated.reverse = panel.getChild("reverse").asButton.selected;
                updated.wholeNumbers = panel.getChild("wholeNumbers").asButton.selected;
                updated.changeOnClick = panel.getChild("changeOnClick").asButton.selected;
                break;
            }
            case "ScrollBar":
                updated.fixedGripSize = panel.getChild("fixedGripSize").asButton.selected;
                break;
        }
        return updated;
    };

    let busy = false;
    const apply = async (close: boolean): Promise<void> => {
        if (busy) return;
        const updated = readProperties();
        if (!updated) return;
        busy = true;
        try {
            const preparation = prepareSetComponentProperties(
                options.getWorkingProject(),
                selector,
                {
                    width: Number(resource.component?.size?.width || selectedComponent.width),
                    height: Number(resource.component?.size?.height || selectedComponent.height),
                },
                updated,
            );
            if (preparation.ok === false && preparation.code === "component_properties_unchanged") {
                options.setStatus(`${current.extensionType} definition properties are unchanged.`);
                if (close) dialog.dispose();
                return;
            }
            const applied = await options.applyPreparation(preparation);
            if (extLifecycle.isDisposed() || !applied) return;
            options.setDebugAttribute(
                "data-fairy-editor-component-extension-properties",
                `${selector.componentResourceId}:${current.extensionType}`,
            );
            if (close) extLifecycle.close();
        } finally {
            busy = false;
        }
    };
    const extLifecycle = bindModalDialogLifecycle(dialog, {
        eventOwner: options.eventOwner,
        getActiveDialog: options.getActiveDialog,
        setActiveDialog: options.setActiveDialog,
    });
    applyButton.onClick(options.eventOwner, () => void apply(false));
    saveButton.onClick(options.eventOwner, () => void apply(true));
    closeButton.onClick(options.eventOwner, () => {
        options.setStatus(`${current.extensionType} definition properties edit cancelled.`);
        extLifecycle.close();
    });
    dialog.contentPane = content;
    dialog.show();
    dialog.centerOn(fgui.GRoot.inst, true);
    options.setActiveDialog(dialog);
    options.setDebugAttribute(
        "data-fairy-editor-component-extension-properties-editor",
        `${selector.componentResourceId}:${current.extensionType}`,
    );
    options.setStatus(`Editing ${current.extensionType} definition properties for ${selectedComponent.name}.`);
}
