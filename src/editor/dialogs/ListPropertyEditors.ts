import { findComponent } from "../commands/AuthoringTransactionSupport";
import { readListProperties } from "../commands/HighRiskAuthoringTransactions";
import type {
    ListEditableProperties,
    ListItemEditableProperties,
    TreeEditableProperties,
} from "../model/EditorCommand";
import {
    addDialogBackground,
    addDialogFooterDivider,
    addInspectorLine,
    bindDropdownPickerButton,
    bindModalDialogLifecycle,
    createDialogButton,
    createDialogSectionCard,
    createInspectorTextInput,
    disposeGObject,
    prepareFixedConfirmDialog,
} from "../ui/EditorFormControls";
import type { PropertyEditorContext } from "./PropertyEditorContext";

function hidePopupPanelBackground(panel: fgui.GComponent): void {
    const bg = panel.getChild("n0");
    if (bg) bg.visible = false;
}

function createDetailTabButton(
    parent: fgui.GComponent,
    name: string,
    title: string,
    x: number,
    y: number,
    width: number,
    height: number,
    eventOwner: object,
    onClick: () => void,
): { setActive: (active: boolean) => void } {
    const host = new fgui.GComponent();
    host.name = name;
    host.opaque = true;
    host.touchable = true;
    host.setXY(x, y);
    host.setSize(width, height);

    const bg = new fgui.GGraph();
    bg.name = `${name}Bg`;
    bg.touchable = false;
    bg.setXY(0, 0);
    bg.setSize(width, height);
    host.addChild(bg);

    const accent = new fgui.GGraph();
    accent.name = `${name}Accent`;
    accent.touchable = false;
    accent.setXY(0, 0);
    accent.setSize(width, 2);
    accent.drawRect(0, "#000000", "#4b8ad6");
    host.addChild(accent);

    const label = new fgui.GTextField();
    label.name = `${name}Label`;
    label.touchable = false;
    label.fontSize = 12;
    label.align = "center";
    label.valign = "middle";
    label.singleLine = true;
    label.setXY(4, 1);
    label.setSize(Math.max(1, width - 8), Math.max(1, height - 2));
    label.text = title;
    host.addChild(label);

    host.onClick(eventOwner, onClick);
    parent.addChild(host);

    const setActive = (active: boolean): void => {
        bg.drawRect(0, "#000000", active ? "#474747" : "#333333");
        accent.visible = active;
        label.bold = active;
        label.color = active ? "#ececec" : "#9c9c9c";
    };
    setActive(false);
    return { setActive };
}

export function showListPropertiesEditor(options: PropertyEditorContext): void {
    const { selector, selectedNode } = options;
    const findLiveNode = () => selector
        ? findComponent(options.getWorkingProject(), selector)
            ?.displayList?.find((node) => node.id === selector.displayNodeId) || null
        : null;
    const liveNode = findLiveNode();
    if (!selector || !selectedNode || (liveNode?.kind !== "list" && liveNode?.kind !== "tree")) {
        options.setStatus("List properties unavailable: select a GList or GTree node.");
        return;
    }

    const isTree = liveNode.kind === "tree";
    const entityLabel = isTree ? "树" : "列表";
    const current = readListProperties(liveNode);
    let listItems = structuredClone(current.listItems);
    let autoClearItems = current.autoClearItems;
    let activeItemsDialog: fgui.Window | null = null;
    options.getActiveDialog()?.dispose();
    const dialog = new fgui.Window();
    dialog.modal = true;
    dialog.name = "desktopListPropertiesDialog";
    const dialogWidth = 632;
    const dialogHeight = 638;
    const leftColumnX = 16;
    const leftColumnWidth = 290;
    const rightColumnX = 318;
    const rightColumnWidth = 298;
    const content = prepareFixedConfirmDialog(
        `${selectedNode.name || selectedNode.id} - ${entityLabel}属性与布局设置`,
        dialogWidth,
        dialogHeight,
    );

    const basicCard = createDialogSectionCard(
        content,
        "listBasicSectionCard",
        `${entityLabel}基本属性`,
        leftColumnX,
        34,
        leftColumnWidth,
        394,
    );
    const panel = fgui.UIPackage.createObject("Builder", "ListPropsPanel").asCom;
    panel.name = "listPropertiesPanel";
    panel.setXY(10, 29);
    basicCard.addChild(panel);
    const label = (owner: fgui.GComponent, name: string): fgui.GLabel => owner.getChild(name).asLabel;
    const layout = panel.getChild("layout").asComboBox;
    layout.items = ["单列", "单行", "横向流动", "纵向流动", "分页"];
    layout.values = ["0", "1", "2", "3", "4"];
    layout.selectedIndex = current.layout;
    label(panel, "repeatY").title = String(current.lineCount);
    label(panel, "repeatX").title = String(current.columnCount);
    label(panel, "lineGap").title = String(current.lineGap);
    label(panel, "columnGap").title = String(current.columnGap);
    panel.getController("align").selectedIndex = current.align;
    panel.getController("verticalAlign").selectedIndex = current.vAlign;
    const overflow = panel.getChild("overflow2").asComboBox;
    overflow.items = ["可见", "隐藏", "水平滚动", "垂直滚动", "自由滚动"];
    overflow.values = ["0", "1", "2:0", "2:1", "2:2"];
    overflow.selectedIndex = current.overflow === 2 ? current.scrollType + 2 : current.overflow;
    const renderOrder = panel.getChild("childrenRenderOrder").asComboBox;
    renderOrder.items = ["升序", "降序", "拱形"];
    renderOrder.values = ["0", "1", "2"];
    renderOrder.selectedIndex = current.childrenRenderOrder;
    label(panel, "apexIndex").title = String(current.apexIndex);
    const selectionMode = panel.getChild("selectionMode").asComboBox;
    selectionMode.items = ["单选", "多选", "多选（单击）", "无"];
    selectionMode.values = ["0", "1", "2", "3"];
    selectionMode.selectedIndex = current.selectionMode;
    const ownerComponent = findComponent(options.getWorkingProject(), selector);
    const getControllerOptions = () => (ownerComponent?.controllers || [])
        .map((controller) => String(controller?.name || ""))
        .filter(Boolean)
        .map((name) => ({ label: name, value: name }));
    label(panel, "selectionController").title = current.selectionController;
    label(panel, "pageController").title = current.pageController;
    const disposeSelectionControllerPicker = bindDropdownPickerButton(panel.getChild("selectionController"), {
        eventOwner: options.eventOwner,
        getOptions: getControllerOptions,
        getValue: () => label(panel, "selectionController").title.trim(),
        onSelect: (value) => { label(panel, "selectionController").title = value; },
        tooltips: "选择联动控制器",
    });
    const disposePageControllerPicker = bindDropdownPickerButton(panel.getChild("pageController"), {
        eventOwner: options.eventOwner,
        getOptions: getControllerOptions,
        getValue: () => label(panel, "pageController").title.trim(),
        onSelect: (value) => { label(panel, "pageController").title = value; },
        tooltips: "选择分页控制器",
    });
    label(panel, "margin").title = [
        current.margin.top,
        current.margin.bottom,
        current.margin.left,
        current.margin.right,
    ].join(",");
    panel.getChild("margin").touchable = false;
    panel.getChild("margin").grayed = true;
    panel.getChild("margin").tooltips = "请在右侧“边缘留空与虚化”卡片中编辑上下左右边距。";
    panel.getController("c1").selectedIndex = isTree ? 1 : 0;
    const treeEnabled = panel.getChild("treeViewEnabled").asButton;
    treeEnabled.x = 87;
    treeEnabled.selected = isTree;
    treeEnabled.enabled = false;
    treeEnabled.tooltips = "切换列表/树属于结构变更，请新建对应组件类型。";
    const treeOptionBtn = panel.getChild("treeOption").asButton;
    treeOptionBtn.x = 148;
    treeOptionBtn.tooltips = "切换到右侧“布局与边缘”查看树视图设置";
    label(panel, "defaultItem").title = current.defaultItem;
    const editItemsBtn = panel.getChild("editItems").asButton;
    editItemsBtn.setXY(87, 319);
    editItemsBtn.setSize(173, 25);

    const overridesCard = createDialogSectionCard(
        content,
        "listOverridesSectionCard",
        "控制器覆盖",
        leftColumnX,
        438,
        leftColumnWidth,
        144,
    );
    addInspectorLine(overridesCard, "listControllerOverridesLabel", "子项初始控制器覆盖（CSV）", 14, 34, leftColumnWidth - 28, "#bdbdbd");
    const controllerOverridesInput = createInspectorTextInput(
        overridesCard,
        "listControllerOverrides",
        14,
        58,
        leftColumnWidth - 28,
        current.controllerOverrides,
        true,
    );
    controllerOverridesInput.promptText = "例如：c1,0,c2,1（留空清除）";
    const overridesHint = new fgui.GTextField();
    overridesHint.name = "listControllerOverridesHint";
    overridesHint.touchable = false;
    overridesHint.fontSize = 11;
    overridesHint.color = "#8c8c8c";
    overridesHint.singleLine = false;
    if (typeof fgui.AutoSizeType?.None === "number") {
        overridesHint.autoSize = fgui.AutoSizeType.None;
    }
    overridesHint.setXY(14, 86);
    overridesHint.setSize(leftColumnWidth - 28, 46);
    overridesHint.text = "以逗号分隔控制器名与页名（如 c1,0,c2,1），用于覆盖子项初始状态；留空表示清除。";
    overridesCard.addChild(overridesHint);

    const tabBarBg = new fgui.GGraph();
    tabBarBg.name = "listDetailsTabBarBg";
    tabBarBg.touchable = false;
    tabBarBg.setXY(rightColumnX, 34);
    tabBarBg.setSize(rightColumnWidth, 24);
    tabBarBg.drawRect(1, "#262626", "#262626");
    content.addChild(tabBarBg);
    const layoutTab = createDetailTabButton(
        content,
        "listDetailsTabLayout",
        "布局与边缘",
        rightColumnX + 1,
        35,
        147,
        22,
        options.eventOwner,
        () => showDetails(false),
    );
    const scrollTab = createDetailTabButton(
        content,
        "listDetailsTabScroll",
        "滚动设置",
        rightColumnX + 150,
        35,
        147,
        22,
        options.eventOwner,
        () => showDetails(true),
    );

    const layoutCard = createDialogSectionCard(
        content,
        "listLayoutSectionCard",
        "布局选项",
        rightColumnX,
        64,
        rightColumnWidth,
        122,
    );
    const layoutPanel = fgui.UIPackage.createObject("Builder", "ListLayoutPropsPanel").asCom;
    layoutPanel.name = "listLayoutPropertiesPanel";
    hidePopupPanelBackground(layoutPanel);
    layoutPanel.setXY(2, 22);
    layoutCard.addChild(layoutPanel);
    layoutPanel.getChild("autoResizeItem").asButton.selected = current.autoResizeItem;
    layoutPanel.getChild("foldInvisibleItems").asButton.selected = current.foldInvisibleItems;
    layoutPanel.getChild("scrollItemToViewOnClick").asButton.selected = current.scrollItemToViewOnClick;

    const marginCard = createDialogSectionCard(
        content,
        "listMarginSectionCard",
        "边缘留空与虚化",
        rightColumnX,
        196,
        rightColumnWidth,
        178,
    );
    const marginPanel = fgui.UIPackage.createObject("Builder", "MarginPropsPanel").asCom;
    marginPanel.name = "listMarginPropertiesPanel";
    hidePopupPanelBackground(marginPanel);
    marginPanel.setXY(22, 22);
    marginCard.addChild(marginPanel);
    label(marginPanel, "marginTop").title = String(current.margin.top);
    label(marginPanel, "marginBottom").title = String(current.margin.bottom);
    label(marginPanel, "marginLeft").title = String(current.margin.left);
    label(marginPanel, "marginRight").title = String(current.margin.right);
    label(marginPanel, "clipSoftnessX").title = String(current.clipSoftness.x);
    label(marginPanel, "clipSoftnessY").title = String(current.clipSoftness.y);
    const syncMarginSummary = (): void => {
        label(panel, "margin").title = [
            label(marginPanel, "marginTop").title.trim() || "0",
            label(marginPanel, "marginBottom").title.trim() || "0",
            label(marginPanel, "marginLeft").title.trim() || "0",
            label(marginPanel, "marginRight").title.trim() || "0",
        ].join(",");
    };
    for (const marginFieldName of ["marginTop", "marginBottom", "marginLeft", "marginRight"]) {
        const marginField = marginPanel.getChild(marginFieldName)?.asCom?.getChild("title");
        marginField?.on(Laya.Event.BLUR, options.eventOwner, syncMarginSummary);
    }

    const extraCard = createDialogSectionCard(
        content,
        "listExtraSectionCard",
        isTree ? "树视图与项目数据" : "列表项目数据",
        rightColumnX,
        384,
        rightColumnWidth,
        198,
    );
    const treePanel = fgui.UIPackage.createObject("Builder", "TreeSettingsPanel").asCom;
    treePanel.name = "treeSettingsPanel";
    hidePopupPanelBackground(treePanel);
    treePanel.setXY(2, 26);
    treePanel.visible = isTree;
    extraCard.addChild(treePanel);
    label(treePanel, "indent").title = String("indent" in current ? current.indent : 0);
    const clickToExpand = treePanel.getChild("clickToExpand").asComboBox;
    clickToExpand.items = ["不展开", "单击展开", "双击展开"];
    clickToExpand.values = ["0", "1", "2"];
    clickToExpand.selectedIndex = "clickToExpand" in current ? current.clickToExpand : 0;

    if (isTree) {
        const treeDivider = new fgui.GGraph();
        treeDivider.name = "treeSectionInnerDivider";
        treeDivider.touchable = false;
        treeDivider.setXY(14, 110);
        treeDivider.setSize(rightColumnWidth - 28, 1);
        treeDivider.drawRect(0, "#292828", "#292828");
        extraCard.addChild(treeDivider);
    }
    const itemsSummaryY = isTree ? 120 : 40;
    const itemsCountLine = addInspectorLine(extraCard, "listItemsSummaryCount", "", 14, itemsSummaryY, rightColumnWidth - 28, "#d5d5d5");
    const itemsClearLine = addInspectorLine(extraCard, "listItemsSummaryClear", "", 14, itemsSummaryY + 24, rightColumnWidth - 28, "#9e9e9e");
    const extraQuickHint = new fgui.GTextField();
    extraQuickHint.name = "listExtraHint";
    extraQuickHint.touchable = false;
    extraQuickHint.fontSize = 11;
    extraQuickHint.color = "#8c8c8c";
    extraQuickHint.singleLine = false;
    if (typeof fgui.AutoSizeType?.None === "number") {
        extraQuickHint.autoSize = fgui.AutoSizeType.None;
    }
    extraQuickHint.setXY(14, isTree ? 168 : 136);
    extraQuickHint.setSize(rightColumnWidth - 28, isTree ? 24 : 48);
    extraQuickHint.text = isTree
        ? "可点击左侧「编辑树数据」维护层级与节点。"
        : "点击上方「滚动设置」或左侧齿轮按钮可切换编辑滚动条、回弹与触摸滚动参数。";
    extraCard.addChild(extraQuickHint);
    const openItemsEditor = (): void => {
        disposeGObject(activeItemsDialog);
        activeItemsDialog = showListItemsEditor(
            options,
            listItems,
            autoClearItems,
            isTree,
            (items, clearOnPublish) => {
                listItems = items;
                autoClearItems = clearOnPublish;
                syncItemsSummary();
                options.setDebugAttribute("data-fairy-editor-list-items-draft", `${selector.displayNodeId}:${items.length}`);
            },
            () => { activeItemsDialog = null; },
        );
    };
    if (!isTree) {
        const quickEditItemsBtn = createDialogButton(extraCard, "listQuickEditItems", "编辑列表数据…", 14, 96, 124, 25);
        quickEditItemsBtn.onClick(options.eventOwner, openItemsEditor);
    }
    const syncItemsSummary = (): void => {
        editItemsBtn.title = `编辑${entityLabel}数据 (${listItems.length})`;
        itemsCountLine.text = `当前预设项目：${listItems.length} 项`;
        itemsClearLine.text = `发布时自动清空：${autoClearItems ? "开启" : "关闭"}`;
    };
    syncItemsSummary();

    const scrollCard = new fgui.GComponent();
    scrollCard.name = "listScrollSectionCard";
    scrollCard.setXY(rightColumnX, 64);
    scrollCard.setSize(rightColumnWidth, 518);
    scrollCard.visible = false;
    const scrollCardBg = new fgui.GGraph();
    scrollCardBg.name = "listScrollSectionCardBg";
    scrollCardBg.touchable = false;
    scrollCardBg.setXY(0, 0);
    scrollCardBg.setSize(rightColumnWidth, 518);
    scrollCardBg.drawRect(1, "#262626", "#383838");
    scrollCard.addChild(scrollCardBg);
    content.addChild(scrollCard);

    const scrollPanel = fgui.UIPackage.createObject("Builder", "ScrollPropsPanel").asCom;
    scrollPanel.name = "listScrollPropertiesPanel";
    hidePopupPanelBackground(scrollPanel);
    scrollPanel.setXY(Math.round((rightColumnWidth - scrollPanel.width) / 2), 4);
    scrollCard.addChild(scrollPanel);
    const scrollBarDisplay = scrollPanel.getChild("scrollBarDisplay").asComboBox;
    scrollBarDisplay.items = ["默认", "可见", "自动", "隐藏"];
    scrollBarDisplay.values = ["0", "1", "2", "3"];
    scrollBarDisplay.selectedIndex = current.scrollBarDisplay;
    const bounceEffect = scrollPanel.getChild("scrollBounceBackEffect").asComboBox;
    bounceEffect.items = ["默认", "启用", "禁用"];
    bounceEffect.values = ["0", "1", "2"];
    bounceEffect.selectedIndex = current.scrollBarFlags & 64 ? 1 : current.scrollBarFlags & 128 ? 2 : 0;
    const touchEffect = scrollPanel.getChild("scrollTouchEffect").asComboBox;
    touchEffect.items = ["默认", "启用", "禁用"];
    touchEffect.values = ["0", "1", "2"];
    touchEffect.selectedIndex = current.scrollBarFlags & 16 ? 1 : current.scrollBarFlags & 32 ? 2 : 0;
    label(scrollPanel, "vtScrollBarRes").title = current.vtScrollBarRes;
    label(scrollPanel, "hzScrollBarRes").title = current.hzScrollBarRes;
    label(scrollPanel, "scrollBarMarginTop").title = String(current.scrollBarMargin.top);
    label(scrollPanel, "scrollBarMarginBottom").title = String(current.scrollBarMargin.bottom);
    label(scrollPanel, "scrollBarMarginLeft").title = String(current.scrollBarMargin.left);
    label(scrollPanel, "scrollBarMarginRight").title = String(current.scrollBarMargin.right);
    label(scrollPanel, "headerRes").title = current.headerRes;
    label(scrollPanel, "footerRes").title = current.footerRes;
    for (const [name, bit] of [
        ["scrollBarOnLeft", 1],
        ["scrollSnapping", 2],
        ["scrollBarInDemand", 4],
        ["scrollPageMode", 8],
        ["inertiaDisabled", 256],
        ["maskDisabled", 512],
        ["floating", 1024],
        ["dontClipMargin", 2048],
    ] as const) {
        scrollPanel.getChild(name).asButton.selected = Boolean(current.scrollBarFlags & bit);
    }
    scrollPanel.getChild("globalSettings").enabled = false;

    const layoutEditBtn = panel.getChild("layoutEdit").asButton;
    layoutEditBtn.tooltips = "切换到右侧“布局与边缘”设置";
    const scrollEditBtn = panel.getChild("scrollEdit").asButton;
    scrollEditBtn.tooltips = "切换到右侧“滚动设置”";
    const showDetails = (scroll: boolean): void => {
        layoutCard.visible = !scroll;
        marginCard.visible = !scroll;
        extraCard.visible = !scroll;
        treePanel.visible = !scroll && isTree;
        scrollCard.visible = scroll;
        layoutTab.setActive(!scroll);
        scrollTab.setActive(scroll);
        layoutEditBtn.selected = !scroll;
        treeOptionBtn.selected = !scroll && isTree;
        scrollEditBtn.selected = scroll;
        options.setDebugAttribute("data-fairy-editor-list-properties-page", scroll ? "scroll" : "layout");
    };
    layoutEditBtn.onClick(options.eventOwner, () => showDetails(false));
    treeOptionBtn.onClick(options.eventOwner, () => showDetails(false));
    scrollEditBtn.onClick(options.eventOwner, () => showDetails(true));
    showDetails(false);
    editItemsBtn.onClick(options.eventOwner, openItemsEditor);

    const footerDividerY = 592;
    const footerButtonY = 602;
    addDialogFooterDivider(content, "listPropertiesFooterDivider", leftColumnX, footerDividerY, dialogWidth - leftColumnX * 2);
    const applyButton = createDialogButton(content, "listPropertiesApply", "应用", 356, footerButtonY, 80, 25);
    const saveButton = createDialogButton(content, "listPropertiesSave", "保存", 446, footerButtonY, 80, 25);
    const closeButton = createDialogButton(content, "listPropertiesClose", "关闭", 536, footerButtonY, 80, 25);

    const number = (owner: fgui.GComponent, name: string): number => Number(label(owner, name).title.trim());
    const readProperties = (): ListEditableProperties | TreeEditableProperties | null => {
        const selectedLayout = layout.selectedIndex;
        const selectedOverflow = overflow.selectedIndex;
        const lineCount = selectedLayout === 3 || selectedLayout === 4 ? number(panel, "repeatY") : 0;
        const columnCount = selectedLayout === 2 || selectedLayout === 4 ? number(panel, "repeatX") : 0;
        let scrollBarFlags = 0;
        for (const [name, bit] of [
            ["scrollBarOnLeft", 1],
            ["scrollSnapping", 2],
            ["scrollBarInDemand", 4],
            ["scrollPageMode", 8],
            ["inertiaDisabled", 256],
            ["maskDisabled", 512],
            ["floating", 1024],
            ["dontClipMargin", 2048],
        ] as const) {
            if (scrollPanel.getChild(name).asButton.selected) scrollBarFlags |= bit;
        }
        if (touchEffect.selectedIndex === 1) scrollBarFlags |= 16;
        if (touchEffect.selectedIndex === 2) scrollBarFlags |= 32;
        if (bounceEffect.selectedIndex === 1) scrollBarFlags |= 64;
        if (bounceEffect.selectedIndex === 2) scrollBarFlags |= 128;
        const properties: ListEditableProperties = {
            layout: selectedLayout,
            align: panel.getController("align").selectedIndex,
            vAlign: panel.getController("verticalAlign").selectedIndex,
            lineGap: number(panel, "lineGap"),
            columnGap: number(panel, "columnGap"),
            lineCount,
            columnCount,
            selectionMode: selectionMode.selectedIndex,
            defaultItem: label(panel, "defaultItem").title.trim(),
            autoResizeItem: layoutPanel.getChild("autoResizeItem").asButton.selected,
            childrenRenderOrder: renderOrder.selectedIndex,
            apexIndex: renderOrder.selectedIndex === 2 ? number(panel, "apexIndex") : 0,
            src: current.src,
            overflow: selectedOverflow < 2 ? selectedOverflow : 2,
            scrollType: selectedOverflow < 2 ? 1 : selectedOverflow - 2,
            scrollBarDisplay: scrollBarDisplay.selectedIndex,
            scrollBarFlags,
            scrollBarMargin: {
                top: number(scrollPanel, "scrollBarMarginTop"),
                bottom: number(scrollPanel, "scrollBarMarginBottom"),
                left: number(scrollPanel, "scrollBarMarginLeft"),
                right: number(scrollPanel, "scrollBarMarginRight"),
            },
            vtScrollBarRes: label(scrollPanel, "vtScrollBarRes").title.trim(),
            hzScrollBarRes: label(scrollPanel, "hzScrollBarRes").title.trim(),
            headerRes: label(scrollPanel, "headerRes").title.trim(),
            footerRes: label(scrollPanel, "footerRes").title.trim(),
            margin: {
                top: number(marginPanel, "marginTop"),
                bottom: number(marginPanel, "marginBottom"),
                left: number(marginPanel, "marginLeft"),
                right: number(marginPanel, "marginRight"),
            },
            clipSoftness: {
                x: number(marginPanel, "clipSoftnessX"),
                y: number(marginPanel, "clipSoftnessY"),
            },
            scrollItemToViewOnClick: layoutPanel.getChild("scrollItemToViewOnClick").asButton.selected,
            foldInvisibleItems: layoutPanel.getChild("foldInvisibleItems").asButton.selected,
            autoClearItems,
            listItems: structuredClone(listItems),
            pageController: label(panel, "pageController").title.trim(),
            controllerOverrides: controllerOverridesInput.text.trim(),
            selectionController: label(panel, "selectionController").title.trim(),
        };
        const numericValues = [
            properties.lineGap,
            properties.columnGap,
            properties.lineCount,
            properties.columnCount,
            properties.apexIndex,
            ...Object.values(properties.scrollBarMargin),
            ...Object.values(properties.margin),
            properties.clipSoftness.x,
            properties.clipSoftness.y,
        ];
        if (
            numericValues.some((value) => !Number.isFinite(value))
            || !numericValues.slice(0, 5).every(Number.isInteger)
            || properties.lineCount < 0
            || properties.columnCount < 0
            || properties.apexIndex < 0
        ) {
            options.setStatus("List layout, counts, margins, or scrolling values are invalid.");
            return null;
        }
        if (!isTree) return properties;
        const indent = number(treePanel, "indent");
        if (!Number.isInteger(indent) || indent < 0) {
            options.setStatus("树节点缩进必须是非负整数。");
            return null;
        }
        return {
            ...properties,
            treeView: true,
            indent,
            clickToExpand: clickToExpand.selectedIndex,
        };
    };

    let busy = false;
    const apply = async (close: boolean): Promise<void> => {
        if (busy) return;
        const updated = readProperties();
        const node = findLiveNode();
        if (!updated || (node?.kind !== "list" && node?.kind !== "tree")) return;
        if (JSON.stringify(readListProperties(node)) === JSON.stringify(updated)) {
            options.setStatus(`${isTree ? "树" : "列表"}属性未发生变更。`);
            if (close) dialog.dispose();
            return;
        }
        busy = true;
        try {
            const applied = await options.applyCommand({
                kind: "setDisplayNodeProps",
                selector,
                props: { listProperties: updated },
            }, `${isTree ? "tree" : "list"} properties ${selector.displayNodeId}`);
            if (!applied) return;
            options.setDebugAttribute(
                "data-fairy-editor-list-properties",
                `${selector.displayNodeId}:${updated.layout}:${updated.listItems.length}:${updated.scrollBarFlags}`,
            );
            if (close) dialog.dispose();
        } finally {
            busy = false;
        }
    };
    const listLifecycle = bindModalDialogLifecycle(dialog, {
        eventOwner: options.eventOwner,
        getActiveDialog: options.getActiveDialog,
        setActiveDialog: options.setActiveDialog,
        onDispose: () => {
            disposeSelectionControllerPicker();
            disposePageControllerPicker();
            disposeGObject(activeItemsDialog);
            activeItemsDialog = null;
        },
    });
    applyButton.onClick(options.eventOwner, () => void apply(false));
    saveButton.onClick(options.eventOwner, () => void apply(true));
    closeButton.onClick(options.eventOwner, () => {
        options.setStatus(`已取消编辑${isTree ? "树" : "列表"}属性。`);
        listLifecycle.close();
    });
    dialog.contentPane = content;
    dialog.show();
    dialog.centerOn(fgui.GRoot.inst, true);
    options.setActiveDialog(dialog);
    options.setDebugAttribute("data-fairy-editor-list-properties-editor", selector.displayNodeId);
    options.setStatus(`正在编辑“${selectedNode.name || selectedNode.id}”的${isTree ? "树" : "列表"}属性。`);
}

export function showListItemsPropertiesEditor(options: PropertyEditorContext): void {
    const { selector, selectedNode } = options;
    const findLiveNode = () => selector
        ? findComponent(options.getWorkingProject(), selector)
            ?.displayList?.find((node) => node.id === selector.displayNodeId) || null
        : null;
    const liveNode = findLiveNode();
    if (!selector || !selectedNode || (liveNode?.kind !== "list" && liveNode?.kind !== "tree")) {
        options.setStatus("列表数据编辑不可用：请先选择一个列表或树元件。");
        return;
    }

    const isTree = liveNode.kind === "tree";
    const current = readListProperties(liveNode);
    options.getActiveDialog()?.dispose();

    let busy = false;
    const dialog = showListItemsEditor(
        options,
        current.listItems,
        current.autoClearItems,
        isTree,
        (items, clearOnPublish, closeDialog) => {
            if (busy) return;
            const latestNode = findLiveNode();
            if (!latestNode || (latestNode.kind !== "list" && latestNode.kind !== "tree")) return;
            const latestProps = readListProperties(latestNode);
            const updated: ListEditableProperties | TreeEditableProperties = {
                ...latestProps,
                listItems: structuredClone(items),
                autoClearItems: clearOnPublish,
            };
            if (JSON.stringify(latestProps) === JSON.stringify(updated)) {
                options.setStatus(`${isTree ? "树" : "列表"}数据未发生变更。`);
                closeDialog?.();
                return;
            }
            busy = true;
            void options.applyCommand({
                kind: "setDisplayNodeProps",
                selector,
                props: { listProperties: updated },
            }, `${isTree ? "tree" : "list"} items ${selector.displayNodeId}`).then((applied) => {
                if (!applied) return;
                options.setDebugAttribute(
                    "data-fairy-editor-list-properties",
                    `${selector.displayNodeId}:${updated.layout}:${updated.listItems.length}:${updated.scrollBarFlags}`,
                );
                closeDialog?.();
            }).finally(() => {
                busy = false;
            });
        },
        undefined,
        true,
    );
    options.setActiveDialog(dialog);
    options.setDebugAttribute("data-fairy-editor-list-items-editor", selector.displayNodeId);
    options.setStatus(`正在编辑“${selectedNode.name || selectedNode.id}”的${isTree ? "树" : "列表"}数据。`);
}

function showListItemsEditor(
    options: PropertyEditorContext,
    initialItems: ListItemEditableProperties[],
    initialAutoClearItems: boolean,
    isTree: boolean,
    onApply: (items: ListItemEditableProperties[], autoClearItems: boolean, closeDialog?: () => void) => void,
    onClose?: () => void,
    manageActiveDialog = false,
): fgui.Window {
    let items = structuredClone(initialItems);
    const dialog = new fgui.Window();
    dialog.modal = true;
    dialog.name = "desktopListItemsDialog";
    const itemsLifecycle = bindModalDialogLifecycle(dialog, {
        eventOwner: options.eventOwner,
        getActiveDialog: manageActiveDialog ? options.getActiveDialog : undefined,
        setActiveDialog: manageActiveDialog ? options.setActiveDialog : undefined,
        onDispose: onClose,
    });
    const content = fgui.UIPackage.createObject("Builder", "ListItemsEditDialog").asCom;
    addDialogBackground(content);
    const inspectorHint = content.getChild("n85");
    if (inspectorHint) inspectorHint.visible = false;
    const list = content.getChild("list").asList;
    const clearOnPublish = content.getChild("clearOnPublish").asButton;
    clearOnPublish.selected = initialAutoClearItems;
    clearOnPublish.enabled = true;
    clearOnPublish.tooltips = "发布时清除列表项目";
    content.getChild("indentColumn").visible = isTree;

    const readRows = (): boolean => {
        for (let index = 0; index < Math.min(items.length, list.numChildren); index += 1) {
            const row = list.getChildAt(index).asCom;
            const level = Number(row.getChild("level").asLabel.title.trim() || "0");
            if (!Number.isInteger(level) || level < 0) {
                options.setStatus(`列表第 ${index + 1} 项的层级必须是非负整数。`);
                return false;
            }
            items[index] = {
                ...items[index],
                url: row.getChild("url").asLabel.title.trim() || null,
                title: row.getChild("title").asLabel.title || null,
                icon: row.getChild("icon").asLabel.title.trim() || null,
                name: row.getChild("name").asLabel.title.trim() || null,
                level: isTree ? level : 0,
                isFolder: isTree ? items[index].isFolder : null,
                controllers: items[index].controllers ?? null,
            };
        }
        return true;
    };
    const render = (selectedIndex = Math.min(list.selectedIndex, items.length - 1)): void => {
        list.removeChildrenToPool();
        items.forEach((item, index) => {
            const row = list.addItemFromPool().asCom;
            row.getChild("index").text = String(index + 1);
            row.getChild("url").asLabel.title = item.url || "";
            row.getChild("title").asLabel.title = item.title || "";
            row.getChild("icon").asLabel.title = item.icon || "";
            row.getChild("name").asLabel.title = item.name || "";
            row.getChild("level").asLabel.title = String(item.level);
            row.getChild("level").visible = isTree;
        });
        list.selectedIndex = Math.max(-1, Math.min(selectedIndex, items.length - 1));
    };
    const createItem = (): ListItemEditableProperties => ({
        title: null,
        icon: null,
        url: null,
        name: null,
        selectedTitle: null,
        selectedIcon: null,
        level: 0,
        isFolder: isTree ? false : null,
        controllers: null,
    });
    render(items.length > 0 ? 0 : -1);

    content.getChild("addItem").onClick(options.eventOwner, () => {
        if (!readRows()) return;
        items.push(createItem());
        render(items.length - 1);
    });
    content.getChild("insertItem").onClick(options.eventOwner, () => {
        if (!readRows()) return;
        const index = list.selectedIndex < 0 ? items.length : list.selectedIndex;
        items.splice(index, 0, createItem());
        render(index);
    });
    content.getChild("removeItem").onClick(options.eventOwner, () => {
        if (!readRows() || list.selectedIndex < 0) return;
        const index = list.selectedIndex;
        items.splice(index, 1);
        render(Math.min(index, items.length - 1));
    });
    content.getChild("moveUp").onClick(options.eventOwner, () => {
        if (!readRows() || list.selectedIndex <= 0) return;
        const index = list.selectedIndex;
        [items[index - 1], items[index]] = [items[index], items[index - 1]];
        render(index - 1);
    });
    content.getChild("moveDown").onClick(options.eventOwner, () => {
        if (!readRows() || list.selectedIndex < 0 || list.selectedIndex >= items.length - 1) return;
        const index = list.selectedIndex;
        [items[index], items[index + 1]] = [items[index + 1], items[index]];
        render(index + 1);
    });

    const apply = (close: boolean): void => {
        if (!readRows()) return;
        const closeDialog = close ? () => itemsLifecycle.close() : undefined;
        onApply(structuredClone(items), clearOnPublish.selected, closeDialog);
        if (!manageActiveDialog) {
            options.setStatus(`${items.length} ${isTree ? "tree" : "list"} items updated in the property draft.`);
            if (close) itemsLifecycle.close();
        }
    };
    content.getChild("apply").asButton.onClick(options.eventOwner, () => apply(false));
    content.getChild("save").asButton.onClick(options.eventOwner, () => apply(true));
    content.getChild("cancel").asButton.onClick(options.eventOwner, () => itemsLifecycle.close());
    dialog.contentPane = content;
    dialog.show();
    dialog.centerOn(fgui.GRoot.inst, true);
    return dialog;
}
