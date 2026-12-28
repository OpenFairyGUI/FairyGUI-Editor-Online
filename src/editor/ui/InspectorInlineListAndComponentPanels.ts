import { findResource } from "../commands/AuthoringTransactionSupport";
import { readComponentProperties } from "../commands/HighRiskAuthoringTransactions";
import type {
    ComponentEditableProperties,
    EditorComponentSelector,
    ListEditableProperties,
    TreeEditableProperties,
} from "../model/EditorCommand";
import type {
    ProjectSnapshotComponent,
    ProjectSnapshotDisplayNode,
} from "../model/ProjectSnapshot";
import type { BrowserPluginComponentExtensionDefinition } from "../runtime/BrowserPluginHost";
import { fairyGuiColorToRgbHex } from "../runtime/FairyGuiColor";
import type { ObjectPickCandidate, ObjectPickRequest } from "../runtime/RelationTypeMapping";
import type { ProjectQuickPresets } from "../runtime/ProjectSettingsQuickPresets";
import {
    bindColorInputWithPreset,
    bindDropdownPickerButton,
    disposePopupMenu,
    setActionEnabled,
    setOverflowButtonTitle,
} from "./EditorFormControls";
import {
    configureChildObjectInput,
    configureInlineCombo,
    configureInlineNumeric,
    configureInlineTextInput,
    configureInlineToggle,
    formatMarginSummary,
    type InlineListEditorFields,
    type InlinePanelBuildResult,
} from "./InspectorInlineControls";
import {
    openNativeListLayoutPropsPopup,
    openNativeMarginPropsPopup,
    openNativeScrollPropsPopup,
    openNativeTreeSettingsPopup,
    type ListLayoutOptionValues,
    type NativeInspectorPopupHandle,
    type ScrollEditableValues,
    type TreeSettingsValues,
} from "./InspectorInlinePopups";
import type { EditorNumericInput, EditorTextInput } from "./EditorUiExtensions";

export function buildInlineListPanel(options: {
    selectedNode: ProjectSnapshotDisplayNode;
    controllerNames: string[];
    editable: boolean;
    lineWidth: number;
    eventOwner: object;
    onCommit: () => void;
    onToggleTreeView?: (treeView: boolean) => void;
    onOpenDetails: () => void;
    onOpenItems?: () => void;
    onOpenGlobalScrollSettings?: () => void;
}): InlinePanelBuildResult<InlineListEditorFields> {
    const {
        selectedNode,
        controllerNames,
        editable,
        lineWidth,
        eventOwner,
        onCommit,
        onToggleTreeView,
        onOpenDetails,
        onOpenItems,
        onOpenGlobalScrollSettings,
    } = options;
    const current = selectedNode.listProperties!;
    const isTree = selectedNode.type === "GTree";
    const panel = fgui.UIPackage.createObject("Builder", "ListPropsPanel").asCom;
    panel.name = "commandListPanel";
    panel.setSize(lineWidth, panel.height);

    const layoutCombo = panel.getChild("layout").asComboBox;
    layoutCombo.items = ["单列", "单行", "横向流动", "纵向流动", "分页"];
    layoutCombo.values = ["0", "1", "2", "3", "4"];
    layoutCombo.selectedIndex = Math.max(0, Math.min(4, current.layout));
    layoutCombo.touchable = editable;
    layoutCombo.grayed = !editable;

    const repeatY = configureInlineNumeric(panel, "repeatY", current.lineCount, editable, eventOwner, onCommit, { integer: true, min: 0 });
    const repeatX = configureInlineNumeric(panel, "repeatX", current.columnCount, editable, eventOwner, onCommit, { integer: true, min: 0 });
    const lineGap = configureInlineNumeric(panel, "lineGap", current.lineGap, editable, eventOwner, onCommit, { integer: true });
    const columnGap = configureInlineNumeric(panel, "columnGap", current.columnGap, editable, eventOwner, onCommit, { integer: true });

    const alignCtrl = panel.getController("align");
    const vAlignCtrl = panel.getController("verticalAlign");
    alignCtrl.selectedIndex = Math.max(0, Math.min(2, current.align));
    vAlignCtrl.selectedIndex = Math.max(0, Math.min(2, current.vAlign));
    for (const alignName of ["align", "btnAlignCenter", "btnAlignRight", "verticalAlign", "btnAlignMiddle", "btnAlignBottom"]) {
        const child = panel.getChild(alignName);
        if (child) {
            child.touchable = editable;
            child.grayed = !editable;
        }
    }

    const overflow = panel.getChild("overflow2").asComboBox;
    overflow.items = ["可见", "隐藏", "水平滚动", "垂直滚动", "自由滚动"];
    overflow.values = ["0", "1", "2:0", "2:1", "2:2"];
    overflow.selectedIndex = current.overflow === 2 ? Math.min(4, current.scrollType + 2) : Math.min(1, current.overflow);
    overflow.touchable = editable;
    overflow.grayed = !editable;

    const renderOrder = panel.getChild("childrenRenderOrder").asComboBox;
    renderOrder.items = ["升序", "降序", "拱形"];
    renderOrder.values = ["0", "1", "2"];
    renderOrder.selectedIndex = Math.max(0, Math.min(2, current.childrenRenderOrder));
    renderOrder.touchable = editable;
    renderOrder.grayed = !editable;

    const apexIndex = configureInlineNumeric(panel, "apexIndex", current.apexIndex, editable, eventOwner, onCommit, { integer: true, min: 0 });

    const selectionMode = panel.getChild("selectionMode").asComboBox;
    selectionMode.items = ["单选", "多选", "多选（单击）", "无"];
    selectionMode.values = ["0", "1", "2", "3"];
    selectionMode.selectedIndex = Math.max(0, Math.min(3, current.selectionMode));
    selectionMode.touchable = editable;
    selectionMode.grayed = !editable;

    const disposers: Array<() => void> = [];
    let selectionController = current.selectionController;
    let pageController = current.pageController;
    const selCtrlControl = panel.getChild("selectionController");
    const pageCtrlControl = panel.getChild("pageController");
    selCtrlControl.touchable = pageCtrlControl.touchable = editable;
    selCtrlControl.grayed = pageCtrlControl.grayed = !editable;
    selCtrlControl.asLabel.title = selectionController;
    pageCtrlControl.asLabel.title = pageController;
    if (editable) {
        const getCtrlOpts = () => controllerNames.map((name) => ({ label: name, value: name }));
        disposers.push(bindDropdownPickerButton(selCtrlControl, {
            eventOwner,
            getOptions: getCtrlOpts,
            getValue: () => selectionController,
            onSelect: (value) => {
                selectionController = value;
                onCommit();
            },
            tooltips: "选择联动控制器",
        }));
        disposers.push(bindDropdownPickerButton(pageCtrlControl, {
            eventOwner,
            getOptions: getCtrlOpts,
            getValue: () => pageController,
            onSelect: (value) => {
                pageController = value;
                onCommit();
            },
            tooltips: "选择分页控制器",
        }));
    }

    let marginState = { ...current.margin };
    let clipSoftnessState = { ...current.clipSoftness };
    let layoutOptionsState: ListLayoutOptionValues = {
        autoResizeItem: current.autoResizeItem,
        foldInvisibleItems: current.foldInvisibleItems,
        scrollItemToViewOnClick: current.scrollItemToViewOnClick,
    };
    let treeSettingsState: TreeSettingsValues | null = isTree
        ? {
            indent: "indent" in current ? current.indent : 0,
            clickToExpand: "clickToExpand" in current ? current.clickToExpand : 0,
        }
        : null;
    let scrollState: ScrollEditableValues = {
        scrollBarDisplay: current.scrollBarDisplay,
        scrollBarFlags: current.scrollBarFlags,
        scrollBarMargin: { ...current.scrollBarMargin },
        vtScrollBarRes: current.vtScrollBarRes,
        hzScrollBarRes: current.hzScrollBarRes,
        headerRes: current.headerRes,
        footerRes: current.footerRes,
    };
    let activeMarginPopup: NativeInspectorPopupHandle | null = null;
    let activeScrollPopup: NativeInspectorPopupHandle | null = null;
    let activeLayoutPopup: NativeInspectorPopupHandle | null = null;
    let activeTreePopup: NativeInspectorPopupHandle | null = null;
    let lastMarginPopupClosedAt = 0;
    let lastScrollPopupClosedAt = 0;
    let lastLayoutPopupClosedAt = 0;
    let lastTreePopupClosedAt = 0;
    const closePopups = (commit = false): void => {
        if (activeMarginPopup) {
            const handle = activeMarginPopup;
            activeMarginPopup = null;
            handle.close(commit);
        }
        if (activeScrollPopup) {
            const handle = activeScrollPopup;
            activeScrollPopup = null;
            handle.close(commit);
        }
        if (activeLayoutPopup) {
            const handle = activeLayoutPopup;
            activeLayoutPopup = null;
            handle.close(commit);
        }
        if (activeTreePopup) {
            const handle = activeTreePopup;
            activeTreePopup = null;
            handle.close(commit);
        }
    };
    disposers.push(() => closePopups(false));

    const marginField = panel.getChild("margin") as EditorTextInput;
    marginField.text = formatMarginSummary(marginState);
    marginField.touchable = editable;
    marginField.grayed = !editable;
    marginField.input.editable = false;
    marginField.input.touchable = false;
    marginField.tooltips = editable ? "点击打开边缘留空与边缘虚化设置" : "边缘留空（只读）";
    if (editable) {
        const onMarginClick = (): void => {
            if (Date.now() - lastMarginPopupClosedAt < 120) return;
            closePopups(false);
            const handle = openNativeMarginPropsPopup({
                anchor: marginField,
                eventOwner,
                initial: {
                    margin: { ...marginState },
                    clipSoftness: { ...clipSoftnessState },
                },
                onDraftChange: (draft) => {
                    if (!marginField.isDisposed) marginField.text = formatMarginSummary(draft.margin);
                },
                onCommit: (next) => {
                    marginState = { ...next.margin };
                    clipSoftnessState = { ...next.clipSoftness };
                    if (!marginField.isDisposed) marginField.text = formatMarginSummary(marginState);
                    onCommit();
                },
                onClose: () => {
                    if (activeMarginPopup === handle) activeMarginPopup = null;
                    lastMarginPopupClosedAt = Date.now();
                },
            });
            activeMarginPopup = handle;
        };
        marginField.onClick(eventOwner, onMarginClick);
        disposers.push(() => marginField.offClick(eventOwner, onMarginClick));
    }

    panel.getController("c1").selectedIndex = isTree ? 1 : 0;
    const treeEnabled = panel.getChild("treeViewEnabled").asButton;
    treeEnabled.selected = isTree;
    setActionEnabled(treeEnabled, editable && Boolean(onToggleTreeView));
    treeEnabled.tooltips = "原位切换列表 / 树视图（保留节点 ID、关联、齿轮与动效目标）";
    if (editable && onToggleTreeView) {
        const onTreeViewToggle = (): void => {
            closePopups(false);
            onToggleTreeView(treeEnabled.selected);
        };
        treeEnabled.on(fgui.Events.STATE_CHANGED, eventOwner, onTreeViewToggle);
        disposers.push(() => treeEnabled.off(fgui.Events.STATE_CHANGED, eventOwner, onTreeViewToggle));
    }

    const defaultItem = configureInlineTextInput(panel, "defaultItem", current.defaultItem, editable, eventOwner, onCommit);

    const scrollEditBtn = panel.getChild("scrollEdit")?.asButton;
    const syncListScrollEditVisibility = (): void => {
        if (!scrollEditBtn) return;
        scrollEditBtn.visible = overflow.selectedIndex >= 2;
        scrollEditBtn.tooltips = "滚动设置（滚动条、边缘回弹、触摸滚动与标志位）";
        setActionEnabled(scrollEditBtn, editable);
    };
    syncListScrollEditVisibility();
    if (scrollEditBtn && editable) {
        const onScrollEditClick = (): void => {
            if (Date.now() - lastScrollPopupClosedAt < 120) return;
            closePopups(false);
            const handle = openNativeScrollPropsPopup({
                anchor: scrollEditBtn,
                eventOwner,
                initial: {
                    ...scrollState,
                    scrollBarMargin: { ...scrollState.scrollBarMargin },
                },
                onOpenGlobalSettings: onOpenGlobalScrollSettings,
                onCommit: (next) => {
                    scrollState = { ...next, scrollBarMargin: { ...next.scrollBarMargin } };
                    onCommit();
                },
                onClose: () => {
                    if (activeScrollPopup === handle) activeScrollPopup = null;
                    lastScrollPopupClosedAt = Date.now();
                },
            });
            activeScrollPopup = handle;
        };
        scrollEditBtn.onClick(eventOwner, onScrollEditClick);
        disposers.push(() => scrollEditBtn.offClick(eventOwner, onScrollEditClick));
    }

    const layoutEditBtn = panel.getChild("layoutEdit")?.asButton;
    if (layoutEditBtn) {
        setActionEnabled(layoutEditBtn, editable);
        layoutEditBtn.tooltips = "列表布局选项";
        if (editable) {
            const onLayoutEditClick = (): void => {
                if (Date.now() - lastLayoutPopupClosedAt < 120) return;
                closePopups(false);
                const handle = openNativeListLayoutPropsPopup({
                    anchor: layoutEditBtn,
                    eventOwner,
                    initial: { ...layoutOptionsState },
                    onCommit: (next) => {
                        layoutOptionsState = { ...next };
                        onCommit();
                    },
                    onClose: () => {
                        if (activeLayoutPopup === handle) activeLayoutPopup = null;
                        lastLayoutPopupClosedAt = Date.now();
                    },
                });
                activeLayoutPopup = handle;
            };
            layoutEditBtn.onClick(eventOwner, onLayoutEditClick);
            disposers.push(() => layoutEditBtn.offClick(eventOwner, onLayoutEditClick));
        }
    }

    const treeOptionBtn = panel.getChild("treeOption")?.asButton;
    if (treeOptionBtn) {
        setActionEnabled(treeOptionBtn, editable && isTree);
        treeOptionBtn.tooltips = "树视图设置";
        if (editable && isTree && treeSettingsState) {
            const onTreeOptionClick = (): void => {
                if (Date.now() - lastTreePopupClosedAt < 120) return;
                closePopups(false);
                const handle = openNativeTreeSettingsPopup({
                    anchor: treeOptionBtn,
                    eventOwner,
                    initial: { ...(treeSettingsState || { indent: 0, clickToExpand: 0 }) },
                    onCommit: (next) => {
                        treeSettingsState = { ...next };
                        onCommit();
                    },
                    onClose: () => {
                        if (activeTreePopup === handle) activeTreePopup = null;
                        lastTreePopupClosedAt = Date.now();
                    },
                });
                activeTreePopup = handle;
            };
            treeOptionBtn.onClick(eventOwner, onTreeOptionClick);
            disposers.push(() => treeOptionBtn.offClick(eventOwner, onTreeOptionClick));
        }
    }

    const editItemsBtn = panel.getChild("editItems")?.asButton;
    if (editItemsBtn) {
        setActionEnabled(editItemsBtn, editable);
        editItemsBtn.title = `编辑列表数据 (${current.listItems?.length || 0})`;
        if (editable) {
            const onEditItemsClick = (): void => {
                closePopups(false);
                if (onOpenItems) onOpenItems();
                else onOpenDetails();
            };
            editItemsBtn.onClick(eventOwner, onEditItemsClick);
            disposers.push(() => editItemsBtn.offClick(eventOwner, onEditItemsClick));
        }
    }

    const syncListLayoutFieldStates = (): void => {
        const mode = layoutCombo.selectedIndex;
        const setNumericEnabled = (field: EditorNumericInput, active: boolean): void => {
            const enabled = editable && active;
            field.touchable = enabled;
            field.grayed = !enabled;
            field.editable = enabled;
            field.titleColor = enabled ? "#bdbdbd" : "#878787";
        };
        setNumericEnabled(lineGap, mode !== 1);
        setNumericEnabled(columnGap, mode !== 0);
        setNumericEnabled(repeatX, mode === 2 || mode === 4);
        setNumericEnabled(repeatY, mode === 3 || mode === 4);
        setNumericEnabled(apexIndex, renderOrder.selectedIndex === 2);
    };
    syncListLayoutFieldStates();

    if (editable) {
        layoutCombo.on(fgui.Events.STATE_CHANGED, eventOwner, () => {
            syncListLayoutFieldStates();
            onCommit();
        });
        renderOrder.on(fgui.Events.STATE_CHANGED, eventOwner, () => {
            syncListLayoutFieldStates();
            onCommit();
        });
        selectionMode.on(fgui.Events.STATE_CHANGED, eventOwner, onCommit);
        overflow.on(fgui.Events.STATE_CHANGED, eventOwner, () => {
            syncListScrollEditVisibility();
            onCommit();
        });
        alignCtrl.on(fgui.Events.STATE_CHANGED, eventOwner, onCommit);
        vAlignCtrl.on(fgui.Events.STATE_CHANGED, eventOwner, onCommit);
    }

    return {
        panel,
        disposers,
        editor: {
            read: (latest) => {
                const nextLayout = layoutCombo.selectedIndex;
                const nextOverflowIdx = overflow.selectedIndex;
                const lc = repeatY.numberValue;
                const cc = repeatX.numberValue;
                const lg = lineGap.numberValue;
                const cg = columnGap.numberValue;
                const apex = apexIndex.numberValue;
                if ([lc, cc, lg, cg, apex].some((v) => !Number.isFinite(v))) return null;
                const base: ListEditableProperties = {
                    ...structuredClone(latest),
                    layout: nextLayout,
                    align: alignCtrl.selectedIndex,
                    vAlign: vAlignCtrl.selectedIndex,
                    lineCount: nextLayout === 3 || nextLayout === 4 ? Math.max(0, Math.trunc(lc)) : 0,
                    columnCount: nextLayout === 2 || nextLayout === 4 ? Math.max(0, Math.trunc(cc)) : 0,
                    lineGap: Math.trunc(lg),
                    columnGap: Math.trunc(cg),
                    overflow: nextOverflowIdx < 2 ? nextOverflowIdx : 2,
                    scrollType: nextOverflowIdx < 2 ? latest.scrollType : nextOverflowIdx - 2,
                    scrollBarDisplay: scrollState.scrollBarDisplay,
                    scrollBarFlags: scrollState.scrollBarFlags,
                    scrollBarMargin: { ...scrollState.scrollBarMargin },
                    vtScrollBarRes: scrollState.vtScrollBarRes,
                    hzScrollBarRes: scrollState.hzScrollBarRes,
                    headerRes: scrollState.headerRes,
                    footerRes: scrollState.footerRes,
                    childrenRenderOrder: renderOrder.selectedIndex,
                    apexIndex: renderOrder.selectedIndex === 2 ? Math.max(0, Math.trunc(apex)) : 0,
                    selectionMode: selectionMode.selectedIndex,
                    selectionController,
                    pageController,
                    margin: { ...marginState },
                    clipSoftness: { ...clipSoftnessState },
                    autoResizeItem: layoutOptionsState.autoResizeItem,
                    foldInvisibleItems: layoutOptionsState.foldInvisibleItems,
                    scrollItemToViewOnClick: layoutOptionsState.scrollItemToViewOnClick,
                    defaultItem: defaultItem.trimmedText,
                };
                if (isTree && treeSettingsState) {
                    return {
                        ...base,
                        treeView: true,
                        indent: treeSettingsState.indent,
                        clickToExpand: treeSettingsState.clickToExpand,
                    };
                }
                return base;
            },
        },
    };
}

export function buildInlineComponentPanels(options: {
    workingProject: unknown;
    selector: EditorComponentSelector;
    selectedComponent: ProjectSnapshotComponent;
    editable: boolean;
    lineWidth: number;
    eventOwner: object;
    onCommitComponent: (
        size: { width: number; height: number },
        properties: ComponentEditableProperties,
    ) => void;
    onOpenFullComponentDialog?: () => void;
    onOpenCustomProperties: () => void;
    onOpenGlobalScrollSettings?: () => void;
    onPickObject?: (request: ObjectPickRequest) => void;
    quickPresets?: ProjectQuickPresets;
    componentExtensions?: readonly BrowserPluginComponentExtensionDefinition[];
}): {
    propsPanel: fgui.GComponent;
    pagePanel: fgui.GComponent | null;
    designPanel: fgui.GComponent;
    etcPanel: fgui.GComponent;
    extensionType: string;
    disposers: Array<() => void>;
} | null {
    const {
        workingProject,
        selector,
        selectedComponent,
        editable,
        lineWidth,
        eventOwner,
        onCommitComponent,
        onOpenCustomProperties,
        onOpenGlobalScrollSettings,
        onPickObject,
        quickPresets,
        componentExtensions = [],
    } = options;
    const resource = findResource(workingProject, {
        packageId: selector.packageId,
        resourceId: selector.componentResourceId,
    });
    if (resource?.kind !== "component" || !resource.component) return null;

    const current = readComponentProperties(resource.component);
    const disposers: Array<() => void> = [];

    const propsPanel = fgui.UIPackage.createObject("Builder", "ComPropsPanel").asCom;
    propsPanel.name = "commandComponentPropsPanel";
    propsPanel.setSize(lineWidth, propsPanel.height);

    const designPanel = fgui.UIPackage.createObject("Builder", "ComDesignPropsPanel").asCom;
    designPanel.name = "commandComponentDesignPanel";
    designPanel.setSize(lineWidth, designPanel.height);

    const etcPanel = fgui.UIPackage.createObject("Builder", "ComEtcPropsPanel").asCom;
    etcPanel.name = "commandComponentEtcPanel";
    etcPanel.setSize(lineWidth, etcPanel.height);

    let bgColorValue = current.bgColor;
    const pickerFallback = /^#[0-9a-f]{6}(?:[0-9a-f]{2})?$/i.test(bgColorValue) ? bgColorValue : "#383838";
    let marginState = { ...current.margin };
    let clipSoftnessState = { ...current.clipSoftness };
    let scrollState: ScrollEditableValues = {
        scrollBarDisplay: current.scrollBarDisplay,
        scrollBarFlags: current.scrollBarFlags,
        scrollBarMargin: { ...current.scrollBarMargin },
        vtScrollBarRes: current.vtScrollBarRes,
        hzScrollBarRes: current.hzScrollBarRes,
        headerRes: current.headerRes,
        footerRes: current.footerRes,
    };
    let maskValue = current.mask;
    let hitTestValue = current.hitTest;
    let pageControllerValue = current.pageController;

    let activeMarginPopup: NativeInspectorPopupHandle | null = null;
    let activeScrollPopup: NativeInspectorPopupHandle | null = null;
    let lastMarginPopupClosedAt = 0;
    let lastScrollPopupClosedAt = 0;
    const closeComponentPopups = (commit = false): void => {
        if (activeMarginPopup) {
            const handle = activeMarginPopup;
            activeMarginPopup = null;
            handle.close(commit);
        }
        if (activeScrollPopup) {
            const handle = activeScrollPopup;
            activeScrollPopup = null;
            handle.close(commit);
        }
    };
    disposers.push(() => closeComponentPopups(false));

    const commitAll = (): void => {
        if (!editable) return;
        const w = widthInput.numberValue;
        const h = heightInput.numberValue;
        const minW = minWidthInput.numberValue;
        const minH = minHeightInput.numberValue;
        const maxW = maxWidthInput.numberValue;
        const maxH = maxHeightInput.numberValue;
        const px = pivotXInput.numberValue;
        const py = pivotYInput.numberValue;
        const dOx = designOffsetX.numberValue;
        const dOy = designOffsetY.numberValue;
        const dAlpha = designAlpha.numberValue;
        if (![w, h, minW, minH, maxW, maxH, px, py, dOx, dOy, dAlpha].every(Number.isFinite) || w <= 0 || h <= 0) {
            return;
        }
        const selectedOverflow = overflowCombo.selectedIndex;
        const bgEnabled = bgColorEnabled.selected;
        const selectedExtRaw = extCombo.value || `base:${current.extensionType}`;
        let nextCustomExtensionId = current.customExtensionId;
        let nextExtensionType = current.extensionType;
        if (selectedExtRaw.startsWith("base:")) {
            nextCustomExtensionId = "";
            nextExtensionType = selectedExtRaw.slice(5);
        } else if (selectedExtRaw.startsWith("custom:")) {
            const customId = selectedExtRaw.slice(7);
            const matchedExt = componentExtensions.find((ext) => ext.id === customId);
            nextCustomExtensionId = customId;
            nextExtensionType = matchedExt ? matchedExt.baseExtensionType : current.extensionType;
        }
        onCommitComponent(
            { width: w, height: h },
            {
                ...current,
                customExtensionId: nextCustomExtensionId,
                extensionType: nextExtensionType,
                minSize: { width: Math.max(0, minW), height: Math.max(0, minH) },
                maxSize: { width: Math.max(0, maxW), height: Math.max(0, maxH) },
                pivot: { x: px, y: py },
                pivotAsAnchor: anchorCheck.selected,
                overflow: selectedOverflow < 2 ? selectedOverflow : 2,
                scrollType: selectedOverflow < 2 ? current.scrollType : selectedOverflow - 2,
                scrollBarDisplay: scrollState.scrollBarDisplay,
                scrollBarFlags: scrollState.scrollBarFlags,
                scrollBarMargin: { ...scrollState.scrollBarMargin },
                vtScrollBarRes: scrollState.vtScrollBarRes,
                hzScrollBarRes: scrollState.hzScrollBarRes,
                headerRes: scrollState.headerRes,
                footerRes: scrollState.footerRes,
                pageController: pageControllerValue,
                margin: { ...marginState },
                clipSoftness: { ...clipSoftnessState },
                initName: initNameInput.text,
                opaque: !opaqueCheck.selected,
                mask: maskValue,
                reversedMask: Boolean(maskValue) && reversedMaskCheck.selected,
                hitTest: hitTestValue,
                bgColor: bgEnabled ? (bgColorValue || pickerFallback) : bgColorValue,
                bgColorEnabled: bgEnabled,
                designImage: designSrc.trimmedText,
                designImageOffset: { x: dOx, y: dOy },
                designImageAlpha: Math.max(0, Math.min(100, Math.round(dAlpha))),
                designImageLayer: designLayerCtrl.selectedIndex,
                designImageForTest: designForTest.selected,
                remark: remarkInput.text,
                showSound: showSoundInput.trimmedText,
                hideSound: hideSoundInput.trimmedText,
            },
        );
    };

    const widthInput = configureInlineNumeric(propsPanel, "width", selectedComponent.width, editable, eventOwner, commitAll, { min: 1 });
    const heightInput = configureInlineNumeric(propsPanel, "height", selectedComponent.height, editable, eventOwner, commitAll, { min: 1 });
    const minWidthInput = configureInlineNumeric(propsPanel, "minWidth", current.minSize.width, editable, eventOwner, commitAll, { min: 0 });
    const minHeightInput = configureInlineNumeric(propsPanel, "minHeight", current.minSize.height, editable, eventOwner, commitAll, { min: 0 });
    const maxWidthInput = configureInlineNumeric(propsPanel, "maxWidth", current.maxSize.width, editable, eventOwner, commitAll, { min: 0 });
    const maxHeightInput = configureInlineNumeric(propsPanel, "maxHeight", current.maxSize.height, editable, eventOwner, commitAll, { min: 0 });
    const pivotXInput = configureInlineNumeric(propsPanel, "pivotX", current.pivot.x, editable, eventOwner, commitAll, { step: 0.05 });
    const pivotYInput = configureInlineNumeric(propsPanel, "pivotY", current.pivot.y, editable, eventOwner, commitAll, { step: 0.05 });

    const fitSizeBtn = propsPanel.getChild("fitSize").asButton;
    setActionEnabled(fitSizeBtn, editable);
    if (editable) {
        fitSizeBtn.onClick(eventOwner, () => {
            const bounds = (resource.component?.displayList || []).reduce((acc, node) => ({
                width: Math.max(acc.width, Number(node.position?.x || 0) + Number(node.size?.width || 0)),
                height: Math.max(acc.height, Number(node.position?.y || 0) + Number(node.size?.height || 0)),
            }), { width: 0, height: 0 });
            widthInput.setNumber(Math.max(1, Math.ceil(bounds.width)));
            heightInput.setNumber(Math.max(1, Math.ceil(bounds.height)));
            commitAll();
        });
    }

    let pivotMenu: fgui.PopupMenu | null = null;
    const pivotPresetBtn = propsPanel.getChild("n92").asButton;
    pivotPresetBtn.tooltips = "选择常用轴心预设";
    setActionEnabled(pivotPresetBtn, editable);
    if (editable) {
        pivotPresetBtn.onClick(eventOwner, () => {
            disposePopupMenu(pivotMenu);
            const menu = new fgui.PopupMenu();
            pivotMenu = menu;
            for (const [labelText, xVal, yVal] of [
                ["左上", 0, 0], ["上中", 0.5, 0], ["右上", 1, 0],
                ["左中", 0, 0.5], ["中心", 0.5, 0.5], ["右中", 1, 0.5],
                ["左下", 0, 1], ["下中", 0.5, 1], ["右下", 1, 1],
            ] as const) {
                menu.addItem(labelText, () => {
                    pivotXInput.setNumber(xVal);
                    pivotYInput.setNumber(yVal);
                    commitAll();
                });
            }
            menu.show(pivotPresetBtn);
        });
        disposers.push(() => {
            disposePopupMenu(pivotMenu);
            pivotMenu = null;
        });
    }

    const anchorCheck = propsPanel.getChild("anchor").asButton;
    anchorCheck.selected = current.pivotAsAnchor;
    anchorCheck.touchable = editable;
    anchorCheck.grayed = !editable;

    const initNameInput = configureInlineTextInput(propsPanel, "initName", current.initName, editable, eventOwner, commitAll);
    const overflowCombo = propsPanel.getChild("overflow2").asComboBox;
    overflowCombo.items = ["可见", "隐藏", "水平滚动", "垂直滚动", "自由滚动"];
    overflowCombo.values = ["0", "1", "2:0", "2:1", "2:2"];
    overflowCombo.selectedIndex = current.overflow === 2 ? Math.min(4, current.scrollType + 2) : Math.min(1, current.overflow);
    overflowCombo.touchable = editable;
    overflowCombo.grayed = !editable;

    const scrollEditBtn = propsPanel.getChild("scrollEdit").asButton;
    const syncScrollEditState = (): void => {
        scrollEditBtn.visible = overflowCombo.selectedIndex >= 2;
        scrollEditBtn.tooltips = "滚动设置（滚动条、边缘回弹、触摸滚动与标志位）";
        setActionEnabled(scrollEditBtn, editable);
    };
    syncScrollEditState();
    if (editable) {
        const onScrollEditClick = (): void => {
            if (Date.now() - lastScrollPopupClosedAt < 120) return;
            closeComponentPopups(false);
            const handle = openNativeScrollPropsPopup({
                anchor: scrollEditBtn,
                eventOwner,
                initial: {
                    ...scrollState,
                    scrollBarMargin: { ...scrollState.scrollBarMargin },
                },
                onOpenGlobalSettings: onOpenGlobalScrollSettings,
                onCommit: (next) => {
                    scrollState = { ...next, scrollBarMargin: { ...next.scrollBarMargin } };
                    commitAll();
                },
                onClose: () => {
                    if (activeScrollPopup === handle) activeScrollPopup = null;
                    lastScrollPopupClosedAt = Date.now();
                },
            });
            activeScrollPopup = handle;
        };
        scrollEditBtn.onClick(eventOwner, onScrollEditClick);
        disposers.push(() => scrollEditBtn.offClick(eventOwner, onScrollEditClick));
    }

    const marginField = propsPanel.getChild("margin") as EditorTextInput;
    marginField.text = formatMarginSummary(marginState);
    marginField.touchable = editable;
    marginField.grayed = !editable;
    marginField.input.editable = false;
    marginField.input.touchable = false;
    marginField.tooltips = editable ? "点击打开边缘留空与边缘虚化设置" : "边缘留空（只读）";
    if (editable) {
        const onMarginClick = (): void => {
            if (Date.now() - lastMarginPopupClosedAt < 120) return;
            closeComponentPopups(false);
            const handle = openNativeMarginPropsPopup({
                anchor: marginField,
                eventOwner,
                initial: {
                    margin: { ...marginState },
                    clipSoftness: { ...clipSoftnessState },
                },
                onDraftChange: (draft) => {
                    if (!marginField.isDisposed) marginField.text = formatMarginSummary(draft.margin);
                },
                onCommit: (next) => {
                    marginState = { ...next.margin };
                    clipSoftnessState = { ...next.clipSoftness };
                    if (!marginField.isDisposed) marginField.text = formatMarginSummary(marginState);
                    commitAll();
                },
                onClose: () => {
                    if (activeMarginPopup === handle) activeMarginPopup = null;
                    lastMarginPopupClosedAt = Date.now();
                },
            });
            activeMarginPopup = handle;
        };
        marginField.onClick(eventOwner, onMarginClick);
        disposers.push(() => marginField.offClick(eventOwner, onMarginClick));
    }

    const displayNodeById = new Map<string, ObjectPickCandidate>(
        (resource.component.displayList || []).flatMap((node) => (
            node.id
                ? [[String(node.id), {
                    id: String(node.id),
                    name: String(node.name || node.id),
                    kind: String(node.kind || "component"),
                }]]
                : []
        )),
    );
    const resolveTargetCandidate = (nodeId: string): ObjectPickCandidate | null => {
        if (!nodeId) return null;
        return displayNodeById.get(nodeId) || { id: nodeId, name: nodeId, kind: "component" };
    };
    const reversedMaskCheck = propsPanel.getChild("reversedMask").asButton;
    reversedMaskCheck.selected = current.reversedMask;
    const syncMaskEnabled = (): void => {
        const active = editable && Boolean(maskValue);
        reversedMaskCheck.touchable = active;
        reversedMaskCheck.grayed = !active;
        if (!maskValue) reversedMaskCheck.selected = false;
    };
    syncMaskEnabled();

    const commitPickedComponentField = (patch: Partial<ComponentEditableProperties>): void => {
        if (!editable) return;
        const latestResource = findResource(workingProject, {
            packageId: selector.packageId,
            resourceId: selector.componentResourceId,
        });
        const latestComponent = latestResource?.kind === "component" ? latestResource.component : null;
        const latestProps = latestComponent ? readComponentProperties(latestComponent) : current;
        const latestSize = {
            width: Math.max(1, Number(latestComponent?.size?.width || selectedComponent.width || 1)),
            height: Math.max(1, Number(latestComponent?.size?.height || selectedComponent.height || 1)),
        };
        onCommitComponent(latestSize, {
            ...latestProps,
            ...patch,
        });
    };

    const maskControl = propsPanel.getChild("mask").asCom;
    disposers.push(configureChildObjectInput(maskControl, {
        value: resolveTargetCandidate(maskValue),
        editable,
        hideClear: false,
        clearTooltips: "清除自定义遮罩",
        eventOwner,
        onPick: onPickObject
            ? () => {
                closeComponentPopups(false);
                onPickObject({
                    label: "自定义遮罩",
                    initialNodeId: maskValue || undefined,
                    allowedKinds: ["image", "graph"],
                    onConfirm: (pickedNodeId) => {
                        commitPickedComponentField({
                            mask: pickedNodeId,
                            reversedMask: Boolean(pickedNodeId) && current.reversedMask,
                        });
                    },
                });
            }
            : undefined,
        onClear: () => {
            closeComponentPopups(false);
            maskValue = "";
            reversedMaskCheck.selected = false;
            syncMaskEnabled();
            commitAll();
        },
    }));

    const hitTestControl = propsPanel.getChild("hitTestSource").asCom;
    disposers.push(configureChildObjectInput(hitTestControl, {
        value: resolveTargetCandidate(hitTestValue),
        editable,
        hideClear: false,
        clearTooltips: "清除点击测试对象",
        eventOwner,
        onPick: onPickObject
            ? () => {
                closeComponentPopups(false);
                onPickObject({
                    label: "点击测试对象",
                    initialNodeId: hitTestValue || undefined,
                    allowedKinds: ["image", "graph"],
                    onConfirm: (pickedNodeId) => {
                        commitPickedComponentField({ hitTest: pickedNodeId });
                    },
                });
            }
            : undefined,
        onClear: () => {
            closeComponentPopups(false);
            hitTestValue = "";
            commitAll();
        },
    }));

    let pagePanel: fgui.GComponent | null = null;
    if ((scrollState.scrollBarFlags & 8) !== 0 && current.overflow === 2) {
        pagePanel = fgui.UIPackage.createObject("Builder", "ComPropsPanel2").asCom;
        pagePanel.name = "commandComponentPagePanel";
        pagePanel.setSize(lineWidth, pagePanel.height);
        const pageControllerControl = pagePanel.getChild("pageController");
        if (pageControllerControl) {
            pageControllerControl.asLabel.title = pageControllerValue;
            pageControllerControl.touchable = editable;
            pageControllerControl.grayed = !editable;
            if (editable) {
                const controllerNames = (resource.component.controllers || [])
                    .map((ctrl) => String(ctrl?.name || ""))
                    .filter(Boolean);
                disposers.push(bindDropdownPickerButton(pageControllerControl, {
                    eventOwner,
                    getOptions: () => controllerNames.map((name) => ({ label: name, value: name })),
                    getValue: () => pageControllerValue,
                    onSelect: (next) => {
                        pageControllerValue = next;
                        commitAll();
                    },
                    tooltips: "选择分页控制器",
                }));
            }
        }
    }

    const opaqueCheck = propsPanel.getChild("opaque").asButton;
    opaqueCheck.selected = !current.opaque;
    opaqueCheck.touchable = editable;
    opaqueCheck.grayed = !editable;

    const extCombo = propsPanel.getChild("extentionId").asComboBox;
    const extLabels: Record<string, string> = {
        "": "无",
        Button: "按钮 (Button)",
        Label: "标签 (Label)",
        ComboBox: "下拉框 (ComboBox)",
        ProgressBar: "进度条 (ProgressBar)",
        Slider: "滑动条 (Slider)",
        ScrollBar: "滚动条 (ScrollBar)",
    };
    const inlineExtItems: string[] = [extLabels[current.extensionType] || current.extensionType || "无"];
    const inlineExtValues: string[] = [`base:${current.extensionType}`];
    for (const ext of componentExtensions) {
        const baseLabel = ext.baseExtensionType || "Component";
        inlineExtItems.push(`${ext.displayName} [${ext.id} · ${baseLabel}]`);
        inlineExtValues.push(`custom:${ext.id}`);
    }
    if (current.customExtensionId && !inlineExtValues.includes(`custom:${current.customExtensionId}`)) {
        inlineExtItems.push(`${current.customExtensionId}（未注册）`);
        inlineExtValues.push(`custom:${current.customExtensionId}`);
    }
    const inlineExtInitial = current.customExtensionId
        ? `custom:${current.customExtensionId}`
        : `base:${current.extensionType}`;
    extCombo.items = inlineExtItems;
    extCombo.values = inlineExtValues;
    extCombo.selectedIndex = Math.max(0, inlineExtValues.indexOf(inlineExtInitial));
    const extSelectable = editable && (componentExtensions.length > 0 || Boolean(current.customExtensionId));
    extCombo.enabled = extSelectable;
    extCombo.tooltips = componentExtensions.length > 0 || Boolean(current.customExtensionId)
        ? "选择浏览器插件注册的自定义组件扩展（自动同步其内置基类 extensionType）。"
        : "组件扩展类型在创建时确定；安装并启用声明 componentExtensions 的浏览器插件后可选择自定义扩展。";

    const bgColorEnabled = propsPanel.getChild("bgColorEnabled").asButton;
    bgColorEnabled.selected = current.bgColorEnabled;
    bgColorEnabled.touchable = editable;
    bgColorEnabled.grayed = !editable;
    const bgColorControl = propsPanel.getChild("bgColor");
    bgColorControl.touchable = editable;
    bgColorControl.grayed = !editable;
    if (editable) {
        disposers.push(bindColorInputWithPreset(bgColorControl, {
            eventOwner,
            getColor: () => (/^#[0-9a-f]{6}(?:[0-9a-f]{2})?$/i.test(bgColorValue) ? bgColorValue : pickerFallback),
            setColor: (next) => {
                bgColorValue = next;
                bgColorEnabled.selected = true;
            },
            ariaLabel: "组件背景颜色",
            presets: quickPresets?.colors,
            onCommit: () => commitAll(),
            tooltipsPrefix: "背景颜色",
        }));
    } else {
        const swatch = bgColorControl.asCom.getChild("n1")?.asGraph;
        if (swatch) swatch.fillColor = fairyGuiColorToRgbHex(pickerFallback, "#383838");
    }

    const designSrc = configureInlineTextInput(designPanel, "src", current.designImage, editable, eventOwner, commitAll);
    const designOffsetX = configureInlineNumeric(designPanel, "offsetX", current.designImageOffset.x, editable, eventOwner, commitAll);
    const designOffsetY = configureInlineNumeric(designPanel, "offsetY", current.designImageOffset.y, editable, eventOwner, commitAll);
    const designAlpha = configureInlineNumeric(designPanel, "alpha", current.designImageAlpha, editable, eventOwner, commitAll, { integer: true, min: 0, max: 100 });
    const designLayerCtrl = designPanel.getController("layer");
    designLayerCtrl.selectedIndex = current.designImageLayer;
    for (const layerName of ["layer", "n67"]) {
        const child = designPanel.getChild(layerName);
        if (child) {
            child.touchable = editable;
            child.grayed = !editable;
        }
    }
    const designForTest = designPanel.getChild("forTest").asButton;
    designForTest.selected = current.designImageForTest;
    designForTest.touchable = editable;
    designForTest.grayed = !editable;

    const editCustomPropsBtn = etcPanel.getChild("editCustomProps").asButton;
    editCustomPropsBtn.title = `编辑 (${selectedComponent.customProperties?.length || 0})…`;
    setActionEnabled(editCustomPropsBtn, editable);
    if (editable) editCustomPropsBtn.onClick(eventOwner, onOpenCustomProperties);
    const remarkInput = configureInlineTextInput(etcPanel, "remark", current.remark, editable, eventOwner, commitAll);
    const showSoundInput = configureInlineTextInput(etcPanel, "showSound", current.showSound, editable, eventOwner, commitAll);
    const hideSoundInput = configureInlineTextInput(etcPanel, "hideSound", current.hideSound, editable, eventOwner, commitAll);

    if (editable) {
        for (const control of [anchorCheck, opaqueCheck, bgColorEnabled, reversedMaskCheck, designForTest]) {
            control.on(fgui.Events.STATE_CHANGED, eventOwner, commitAll);
        }
        if (extSelectable) {
            extCombo.on(fgui.Events.STATE_CHANGED, eventOwner, commitAll);
        }
        overflowCombo.on(fgui.Events.STATE_CHANGED, eventOwner, () => {
            syncScrollEditState();
            commitAll();
        });
        designLayerCtrl.on(fgui.Events.STATE_CHANGED, eventOwner, commitAll);
    }

    return {
        propsPanel,
        pagePanel,
        designPanel,
        etcPanel,
        extensionType: current.extensionType,
        disposers,
    };
}
