import { findComponent } from "../commands/AuthoringTransactionSupport";
import {
    DISPLAY_NODE_BLEND_MODES,
    DISPLAY_NODE_BLEND_MODE_LABELS,
    type ComponentEditableProperties,
    type EditorDisplayNodeSelector,
} from "../model/EditorCommand";
import type {
    DisplayNodeRelationModel,
    TypedGearModel,
} from "../commands/HighRiskAuthoringTransactions";
import type {
    ProjectSnapshotComponent,
    ProjectSnapshotDisplayNode,
    ProjectSnapshotPackage,
} from "../model/ProjectSnapshot";
import { resolveDesktopCanvasSharedValue } from "../runtime/DesktopCanvasInteraction";
import { setButtonChromeDecorativeUntouchable, setDisplayObjectHitTestPrior } from "../runtime/DisplayQuality";
import {
    addInspectorLine,
    createInspectorButton,
    createInspectorNumericInput,
    createTimelineComboBox,
    disposePopupMenu,
    openBrowserColorPicker,
    setActionEnabled,
    setOverflowButtonTitle,
    setOverflowText,
} from "./EditorFormControls";
import { EDITOR_NUMERIC_COMMIT_EVENT } from "../runtime/DesktopNumericStep";
import { fairyGuiColorToRgbHex } from "../runtime/FairyGuiColor";
import type { BrowserPluginComponentExtensionDefinition } from "../runtime/BrowserPluginHost";
import type { ProjectQuickPresets } from "../runtime/ProjectSettingsQuickPresets";
import type { ObjectPickCandidate, ObjectPickRequest } from "../runtime/RelationTypeMapping";
import type { EditorNumericInput, EditorTextInput } from "./EditorUiExtensions";
import {
    buildInlineComponentInstancePanel,
    buildInlineComponentPanels,
    buildInlineComponentRelationPanel,
    buildInlineDisplayPageControllerPanel,
    buildInlineGearPanel,
    buildInlineGraphPanel,
    buildInlineGroupPanel,
    buildInlineImagePanel,
    buildInlineListPanel,
    buildInlineLoader3DPanel,
    buildInlineLoaderPanel,
    buildInlineMovieClipPanel,
    buildInlineRelationPanel,
    buildInlineTextInputPanel,
    buildSelectObjectPanel,
    layoutRelationPropsItemRow,
    layoutSelectObjectPanel,
    openNativeFilterPropsPopup,
    type InlineComponentInstanceEditorFields,
    type InlineDisplayPageControllerFields,
    type InlineGraphEditorFields,
    type InlineGroupEditorFields,
    type InlineImageEditorFields,
    type InlineListEditorFields,
    type InlineLoader3DEditorFields,
    type InlineLoaderEditorFields,
    type InlineMovieClipEditorFields,
    type InlineTextInputEditorFields,
    type NativeInspectorPopupHandle,
    type SelectObjectPanelHandle,
} from "./InspectorInlinePanels";

const INSPECTOR_LINE_HEIGHT = 18;

export type InspectorPanelAction =
    | "command:apply"
    | "command:sourceSize"
    | "info:locateSource"
    | "graph:editVertices"
    | "resource:edit"
    | "properties:common"
    | "properties:image"
    | "properties:movieClip"
    | "properties:text"
    | "properties:graph"
    | "properties:group"
    | "properties:loader"
    | "properties:loader3d"
    | "properties:list"
    | "properties:toggleListTreeView"
    | "properties:listItems"
    | "properties:componentInstance"
    | "properties:componentComboItems"
    | "properties:componentCustomValues"
    | "component:properties"
    | "component:extension"
    | "component:customProperties"
    | "project:scrollSettings"
    | "resourceFolder:atlas"
    | "display:relations"
    | "display:gears";

type InspectorPanelFields = {
    name: fgui.GComboBox | null;
    x: EditorNumericInput | null;
    y: EditorNumericInput | null;
    width: EditorNumericInput | null;
    height: EditorNumericInput | null;
    minWidth: EditorNumericInput | null;
    minHeight: EditorNumericInput | null;
    maxWidth: EditorNumericInput | null;
    maxHeight: EditorNumericInput | null;
    scaleX: EditorNumericInput | null;
    scaleY: EditorNumericInput | null;
    skewX: EditorNumericInput | null;
    skewY: EditorNumericInput | null;
    aspect: fgui.GButton | null;
    visible: fgui.GButton | null;
    touchable: fgui.GButton | null;
    grayed: fgui.GButton | null;
    alpha: EditorNumericInput | null;
    rotation: EditorNumericInput | null;
    multiVisible: fgui.GComboBox | null;
    multiTouchable: fgui.GComboBox | null;
    multiGrayed: fgui.GComboBox | null;
    pivotX: EditorNumericInput | null;
    pivotY: EditorNumericInput | null;
    pivotAnchor: fgui.GButton | null;
    tooltips: fgui.GTextInput | null;
    customData: fgui.GTextInput | null;
    blendMode: fgui.GComboBox | null;
    filter: fgui.GComboBox | null;
    filterData: string | null;
    textEditor: {
        text: fgui.GLabel;
        font: fgui.GLabel;
        fontSize: fgui.GLabel;
        color: string;
        leading: EditorNumericInput;
        letterSpacing: EditorNumericInput;
        align: fgui.Controller;
        verticalAlign: fgui.Controller;
        autoSize: fgui.GComboBox;
        ubbEnabled: fgui.GButton;
        varsEnabled: fgui.GButton;
        singleLine: fgui.GButton;
        bold: fgui.GButton;
        italic: fgui.GButton;
        underline: fgui.GButton;
        strike: fgui.GButton;
        clearOnPublish: fgui.GButton;
    } | null;
    imageEditor: InlineImageEditorFields | null;
    movieClipEditor: InlineMovieClipEditorFields | null;
    graphEditor: InlineGraphEditorFields | null;
    groupEditor: InlineGroupEditorFields | null;
    loaderEditor: InlineLoaderEditorFields | null;
    loader3DEditor: InlineLoader3DEditorFields | null;
    listEditor: InlineListEditorFields | null;
    textInputEditor: InlineTextInputEditorFields | null;
    componentInstanceEditor: InlineComponentInstanceEditorFields | null;
    pageControllerEditor: InlineDisplayPageControllerFields | null;
};

type CommandEditorOptions = {
    selectedNode: ProjectSnapshotDisplayNode;
    selectedPackage: ProjectSnapshotPackage;
    selectedComponent?: ProjectSnapshotComponent;
    workingProject?: unknown;
    liveSession: boolean;
    componentCustomPropertiesEditable: boolean;
    relationCount: number;
    gearCount: number;
    actionsEnabled: boolean;
    quickPresets?: ProjectQuickPresets;
    pendingRelationTargetIds?: readonly string[];
    onCommitRelations?: (relations: DisplayNodeRelationModel["relations"]) => void;
    onCommitGears?: (gears: TypedGearModel[]) => void;
    onPickObject?: (request: ObjectPickRequest) => void;
    onAddPendingRelationTarget?: (targetId: string) => void;
    onRemovePendingRelationTarget?: (targetId: string) => void;
    onReplacePendingRelationTarget?: (previousTargetId: string, nextTargetId: string) => void;
};

type ComponentEditorOptions = {
    workingProject?: unknown;
    selectedPackageId?: string;
    quickPresets?: ProjectQuickPresets;
    componentExtensions?: readonly BrowserPluginComponentExtensionDefinition[];
    pendingRelationTargetIds?: readonly string[];
    onCommitComponent?: (
        size: { width: number; height: number },
        properties: ComponentEditableProperties,
    ) => void;
    onCommitComponentRelations?: (relations: DisplayNodeRelationModel["relations"]) => void;
    onPickObject?: (request: ObjectPickRequest) => void;
    onAddPendingRelationTarget?: (targetId: string) => void;
    onRemovePendingRelationTarget?: (targetId: string) => void;
    onReplacePendingRelationTarget?: (previousTargetId: string, nextTargetId: string) => void;
};

type MultiSelectionEditorOptions = {
    selectedNodes: ProjectSnapshotDisplayNode[];
    liveSession: boolean;
};

function createFields(): InspectorPanelFields {
    return {
        name: null,
        x: null,
        y: null,
        width: null,
        height: null,
        minWidth: null,
        minHeight: null,
        maxWidth: null,
        maxHeight: null,
        scaleX: null,
        scaleY: null,
        skewX: null,
        skewY: null,
        aspect: null,
        visible: null,
        touchable: null,
        grayed: null,
        alpha: null,
        rotation: null,
        multiVisible: null,
        multiTouchable: null,
        multiGrayed: null,
        pivotX: null,
        pivotY: null,
        pivotAnchor: null,
        tooltips: null,
        customData: null,
        blendMode: null,
        filter: null,
        filterData: null,
        textEditor: null,
        imageEditor: null,
        movieClipEditor: null,
        graphEditor: null,
        groupEditor: null,
        loaderEditor: null,
        loader3DEditor: null,
        listEditor: null,
        textInputEditor: null,
        componentInstanceEditor: null,
        pageControllerEditor: null,
    };
}

function getInspectorNodeIconName(type: string): string {
    switch (type) {
        case "GImage": return "icon_image";
        case "GMovieClip": return "icon_movieclip";
        case "GLoader": return "icon_loader";
        case "GLoader3D": return "icon_loader";
        case "GComponent": return "icon_component";
        case "GList": return "icon_list";
        case "GTree": return "icon_list";
        case "GGraph": return "icon_graph";
        case "GGroup": return "icon_group";
        case "GTextField": return "icon_text";
        case "GRichTextField": return "icon_richtext";
        case "GTextInput": return "icon_inputtext";
        default: return "icon_component";
    }
}

const EXTENSION_TYPE_LABELS_ZH: Record<string, string> = {
    Button: "按钮",
    Label: "标签",
    ComboBox: "下拉框",
    ProgressBar: "进度条",
    Slider: "滑动条",
    ScrollBar: "滚动条",
};

const EDITABLE_EXTENSION_TYPES = new Set(["Button", "ComboBox", "ProgressBar", "Slider", "ScrollBar"]);

function configurePanelNumericInput(
    panel: fgui.GComponent,
    name: string,
    value: number,
    editable: boolean,
    options: Parameters<EditorNumericInput["configure"]>[0] = {},
): EditorNumericInput {
    const input = panel.getChild(name) as EditorNumericInput;
    input.configure(options);
    input.text = String(value);
    input.touchable = editable;
    input.grayed = !editable;
    input.editable = editable;
    input.titleColor = editable ? "#bdbdbd" : "#878787";
    return input;
}

function configurePanelButton(
    panel: fgui.GComponent,
    name: string,
    title: string,
    selected: boolean,
    editable: boolean,
): fgui.GButton {
    const button = panel.getChild(name).asButton;
    button.title = title;
    button.selected = selected;
    button.touchable = editable;
    button.grayed = !editable;
    return button;
}

export class InspectorCommandPanel {
    fields = createFields();
    private disposeTextColorPicker: (() => void) | null = null;
    private textFontMenu: fgui.PopupMenu | null = null;
    private textFontSizeMenu: fgui.PopupMenu | null = null;
    private textColorPresetMenu: fgui.PopupMenu | null = null;
    private pivotPresetPopup: fgui.GComponent | null = null;
    private selectObjectHandle: SelectObjectPanelHandle | null = null;
    private readonly sectionPanels = new Set<fgui.GComponent>();
    private readonly inlineDisposers: Array<() => void> = [];

    constructor(
        private readonly list: fgui.GList,
        private readonly onAction: (action: InspectorPanelAction) => void,
        private readonly setDebugAttribute: (name: string, value: string) => void,
    ) {}

    clear(): void {
        for (const dispose of this.inlineDisposers) dispose();
        this.inlineDisposers.length = 0;
        this.disposeTextColorPicker?.();
        this.disposeTextColorPicker = null;
        disposePopupMenu(this.textFontMenu);
        this.textFontMenu = null;
        disposePopupMenu(this.textFontSizeMenu);
        this.textFontSizeMenu = null;
        disposePopupMenu(this.textColorPresetMenu);
        this.textColorPresetMenu = null;
        this.disposePivotPresetPopup();
        this.selectObjectHandle = null;
        for (const panel of this.sectionPanels) {
            if (!panel.parent) panel.dispose();
        }
        this.sectionPanels.clear();
        this.fields = createFields();
    }

    renderLines(details: string[]): void {
        this.clear();
        this.list.removeChildren(0, -1, true);
        this.appendLines(details, "projectInspectorLine", 8, "#ffffff");
    }

    renderSummary(title: string, details: string[]): void {
        this.clear();
        this.list.removeChildren(0, -1, true);
        const lineWidth = Math.max(120, this.list.width - 16);
        const panel = new fgui.GComponent();
        panel.name = "inspectorSummaryPanel";
        panel.setSize(lineWidth, Math.max(30, 10 + details.length * INSPECTOR_LINE_HEIGHT));
        this.appendLinesTo(panel, details);
        this.appendSection("Summary", title, panel, lineWidth);
    }

    renderObjectPicker(options: {
        label: string;
        candidate: ObjectPickCandidate | null;
        hint?: string;
        onConfirm: () => void;
        onCancel: () => void;
    }): void {
        this.clear();
        this.list.removeChildren(0, -1, true);
        const lineWidth = Math.max(120, this.list.width - 16);
        const built = buildSelectObjectPanel({
            candidate: options.candidate,
            hint: options.hint,
            lineWidth,
            eventOwner: this,
            onConfirm: options.onConfirm,
            onCancel: options.onCancel,
        });
        this.selectObjectHandle = built.editor;
        this.inlineDisposers.push(...built.disposers);
        this.appendSection("SelectObject", `选择对象 · ${options.label}`, built.panel, lineWidth);
        this.setDebugAttribute("data-fairy-editor-inspector-sections", "pickObject");
    }

    updateObjectPickerCandidate(candidate: ObjectPickCandidate | null, hint?: string): void {
        this.selectObjectHandle?.updateCandidate(candidate, hint);
    }

    appendFolderAtlasProperty(atlas: string, editable: boolean): void {
        const lineWidth = Math.max(120, this.list.width - 16);
        this.appendActionSection(
            "ResourceFolderAtlas",
            "纹理集",
            atlas ? `纹理集 ${atlas}` : "默认",
            "编辑…",
            "resourceFolder:atlas",
            editable,
            lineWidth,
        );
    }

    appendResourceEditAction(resourceType: string, editable: boolean): void {
        const lineWidth = Math.max(120, this.list.width - 16);
        const label = resourceType === "ImageResource"
            ? "九宫格与缩放"
            : resourceType === "MovieClipResource"
                ? "帧序列与间隔"
                : resourceType === "SpineResource" || resourceType === "DragonBonesResource"
                    ? "尺寸、锚点与图集"
                    : "字形与纹理";
        const title = resourceType === "ImageResource"
            ? "图片设置"
            : resourceType === "MovieClipResource"
                ? "动画设置"
                : resourceType === "SpineResource" || resourceType === "DragonBonesResource"
                    ? "骨骼设置"
                    : "字体设置";
        this.appendActionSection("ResourceEdit", title, label, "编辑资源…", "resource:edit", editable, lineWidth);
    }

    appendComponentEditor(
        component: ProjectSnapshotComponent,
        editable: boolean,
        options?: ComponentEditorOptions,
    ): void {
        const lineWidth = Math.max(120, this.list.width - 16);
        const inlineBuilt = options?.workingProject && options?.selectedPackageId && options?.onCommitComponent
            ? buildInlineComponentPanels({
                workingProject: options.workingProject,
                selector: {
                    packageId: options.selectedPackageId,
                    componentResourceId: component.id,
                },
                selectedComponent: component,
                editable,
                lineWidth,
                eventOwner: this,
                onCommitComponent: options.onCommitComponent,
                onOpenFullComponentDialog: () => this.emit("component:properties"),
                onOpenCustomProperties: () => this.emit("component:customProperties"),
                onOpenGlobalScrollSettings: () => this.emit("project:scrollSettings"),
                onPickObject: options.onPickObject,
                quickPresets: options.quickPresets,
                componentExtensions: options.componentExtensions,
            })
            : null;
        if (inlineBuilt) {
            this.inlineDisposers.push(...inlineBuilt.disposers);
            this.appendSection("ComponentProperties", "组件属性", inlineBuilt.propsPanel, lineWidth);
            if (inlineBuilt.pagePanel) {
                this.appendSection("ComponentPage", "分页控制", inlineBuilt.pagePanel, lineWidth);
            }
            if (EDITABLE_EXTENSION_TYPES.has(inlineBuilt.extensionType)) {
                this.appendSection(
                    "ComponentExtension",
                    `${EXTENSION_TYPE_LABELS_ZH[inlineBuilt.extensionType] || inlineBuilt.extensionType}扩展`,
                    this.createActionPanel(
                        "ComponentExtension",
                        "控件定义",
                        "编辑扩展属性…",
                        "component:extension",
                        editable,
                        lineWidth,
                    ),
                    lineWidth,
                );
            }
            const componentRelationBuilt = options?.workingProject && options.selectedPackageId && options.onCommitComponentRelations
                ? buildInlineComponentRelationPanel({
                    workingProject: options.workingProject,
                    selector: {
                        packageId: options.selectedPackageId,
                        componentResourceId: component.id,
                    },
                    editable,
                    lineWidth,
                    eventOwner: this,
                    pendingTargetIds: options.pendingRelationTargetIds,
                    onCommitRelations: options.onCommitComponentRelations,
                    onPickObject: options.onPickObject,
                    onAddPendingTarget: options.onAddPendingRelationTarget,
                    onRemovePendingTarget: options.onRemovePendingRelationTarget,
                    onReplacePendingTarget: options.onReplacePendingRelationTarget,
                })
                : null;
            if (componentRelationBuilt) {
                this.inlineDisposers.push(...componentRelationBuilt.disposers);
                this.appendSection("ComponentRelation", "关联", componentRelationBuilt.panel, lineWidth);
            }
            this.appendSection("ComponentDesign", "设计图", inlineBuilt.designPanel, lineWidth);
            this.appendSection("ComponentEtc", "其他", inlineBuilt.etcPanel, lineWidth);
            this.setDebugAttribute(
                "data-fairy-editor-inspector-sections",
                [
                    "comBasic",
                    inlineBuilt.pagePanel ? "comPage" : "",
                    EDITABLE_EXTENSION_TYPES.has(inlineBuilt.extensionType) ? "comExtension" : "",
                    componentRelationBuilt ? "comRelation" : "",
                    "designImage",
                    "comEtc",
                ].filter(Boolean).join(","),
            );
            return;
        }
        this.appendActionSection(
            "ComponentProperties",
            "组件属性",
            `${component.width} × ${component.height}`,
            "编辑…",
            "component:properties",
            editable,
            lineWidth,
        );
        this.appendActionSection(
            "ComponentCustomProperties",
            "自定义属性",
            `${component.customProperties?.length || 0} 项定义`,
            "编辑…",
            "component:customProperties",
            editable,
            lineWidth,
        );
    }

    private appendLinesTo(panel: fgui.GComponent, details: string[]): void {
        for (let index = 0; index < details.length; index += 1) {
            addInspectorLine(
                panel,
                `summaryLine${index}`,
                details[index],
                10,
                7 + index * INSPECTOR_LINE_HEIGHT,
                Math.max(100, panel.width - 20),
                index === 0 ? "#ffffff" : "#bdbdbd",
            );
        }
    }

    appendLines(
        details: string[],
        namePrefix: string,
        y: number,
        firstColor: string,
    ): number {
        for (let index = 0; index < details.length; index += 1) {
            addInspectorLine(
                this.list,
                `${namePrefix}${index}`,
                details[index],
                10,
                y + index * INSPECTOR_LINE_HEIGHT,
                260,
                index === 0 ? firstColor : "#bdbdbd",
            );
        }
        return y + details.length * INSPECTOR_LINE_HEIGHT;
    }

    layout(): void {
        const lineWidth = Math.max(120, this.list.width - 16);
        const handled = new Set<fgui.GObject>();
        const layoutChild = (child: fgui.GObject): void => {
            if (handled.has(child)) return;
            handled.add(child);
            if (child.name.indexOf("projectInspectorLine") === 0) {
                child.setSize(lineWidth, 20);
            } else if (child.name.startsWith("inspectorSectionTitle")) {
                child.setSize(lineWidth, 20);
            } else if (
                child.name === "inspectorInfoPanel"
                || child.name === "commandBasicPanel"
                || child.name === "commandTextPanel"
                || child.name === "commandTextInputPanel"
                || child.name === "commandImagePanel"
                || child.name === "commandMovieClipPanel"
                || child.name === "commandGraphPanel"
                || child.name === "commandGroupPanel"
                || child.name === "commandLoaderPanel"
                || child.name === "commandLoader3DPanel"
                || child.name === "commandListPanel"
                || child.name === "commandButtonInstancePanel"
                || child.name === "commandLabelInstancePanel"
                || child.name === "commandSliderInstancePanel"
                || child.name === "commandProgressBarInstancePanel"
                || child.name === "commandComboBoxInstancePanel"
                || child.name === "commandComponentPropsPanel"
                || child.name === "commandComponentPagePanel"
                || child.name === "commandDisplayPageControllerPanel"
                || child.name === "commandComponentDesignPanel"
                || child.name === "commandComponentEtcPanel"
                || child.name === "commandRelationPanel"
                || child.name === "commandGearPanel"
                || child.name === "commandEffectPanel"
                || child.name === "commandOtherPanel"
                || child.name === "multiSelectionPanel"
                || child.name === "selectObjectPanel"
            ) {
                if (child.name === "selectObjectPanel") {
                    layoutSelectObjectPanel(child.asCom, lineWidth);
                    return;
                }
                child.setSize(lineWidth, child.height);
                if (child.name === "inspectorInfoPanel") {
                    const title = child.asCom.getChild("title");
                    title?.setSize(Math.max(40, lineWidth - (title?.x || 0) - 6), title.height);
                } else if (child.name === "commandComponentPropsPanel") {
                    const targetWidth = Math.max(80, lineWidth - 118);
                    child.asCom.getChild("mask")?.setSize(targetWidth, 21);
                    child.asCom.getChild("hitTestSource")?.setSize(targetWidth, 21);
                } else if (child.name === "commandRelationPanel" || child.name === "commandGearPanel") {
                    const nestedList = child.asCom.getChild("list")?.asList;
                    if (nestedList) {
                        nestedList.setSize(lineWidth, nestedList.height);
                        for (let rowIndex = 0; rowIndex < nestedList.numChildren; rowIndex += 1) {
                            const row = nestedList.getChildAt(rowIndex).asCom;
                            if (child.name === "commandRelationPanel") {
                                layoutRelationPropsItemRow(row, lineWidth);
                            } else {
                                row.setSize(lineWidth, row.height);
                            }
                        }
                        const addBtn = child.asCom.getChild("add");
                        addBtn?.setXY(10, nestedList.height + 4);
                    }
                }
            } else if (child.name.startsWith("inspectorActionPanel")) {
                child.setSize(lineWidth, child.height);
                const label = child.asCom.getChild("label");
                const action = child.asCom.getChild("action");
                label?.setSize(92, 20);
                action?.setXY(100, 5);
                action?.setSize(Math.max(72, lineWidth - 108), 22);
            } else if (child.name === "multiSelectionCommonPanel") {
                child.setSize(lineWidth, child.height);
                child.asCom.getChild("multiSelectionInputRotation")?.setSize(Math.max(54, lineWidth - 184), 20);
                for (const name of ["multiSelectionVisible", "multiSelectionTouchable", "multiSelectionGrayed"]) {
                    child.asCom.getChild(name)?.setSize(Math.max(90, lineWidth - 86), 20);
                }
            } else if (child.name === "inspectorSummaryPanel") {
                child.setSize(lineWidth, child.height);
                for (let lineIndex = 0; lineIndex < child.asCom.numChildren; lineIndex += 1) {
                    child.asCom.getChildAt(lineIndex).setSize(Math.max(100, lineWidth - 20), 20);
                }
            }
        };
        for (let index = 0; index < this.list.numChildren; index += 1) {
            layoutChild(this.list.getChildAt(index));
        }
        for (const panel of this.sectionPanels) {
            layoutChild(panel);
        }
    }

    private appendSection(name: string, title: string, panel: fgui.GComponent, lineWidth: number): void {
        const titleBar = fgui.UIPackage.createObject("Builder", "TitleBar").asButton;
        titleBar.name = `inspectorSectionTitle${name}`;
        titleBar.title = title;
        titleBar.changeStateOnClick = false;
        titleBar.setSize(lineWidth, 20);
        setButtonChromeDecorativeUntouchable(titleBar);
        setDisplayObjectHitTestPrior(panel, true);
        this.sectionPanels.add(panel);
        this.list.addChild(titleBar);
        this.list.addChild(panel);
        titleBar.getChild("button").onClick(this, () => {
            titleBar.selected = !titleBar.selected;
            if (titleBar.selected) {
                if (panel.parent) this.list.removeChild(panel);
            } else if (!panel.parent) {
                this.list.addChildAt(panel, this.list.getChildIndex(titleBar) + 1);
            }
        });
    }

    private createActionPanel(
        name: string,
        label: string,
        actionTitle: string,
        action: InspectorPanelAction,
        enabled: boolean,
        lineWidth: number,
    ): fgui.GComponent {
        const panel = new fgui.GComponent();
        panel.name = `inspectorActionPanel${name}`;
        panel.setSize(lineWidth, 32);
        const labelText = addInspectorLine(panel, "label", label, 4, 9, 92, "#bdbdbd");
        setOverflowText(labelText, label);
        const button = createInspectorButton(panel, "action", actionTitle, 100, 5, Math.max(72, lineWidth - 108));
        button.tooltips = actionTitle;
        setActionEnabled(button, enabled);
        this.bind(button, action);
        return panel;
    }

    private appendActionSection(
        name: string,
        title: string,
        label: string,
        actionTitle: string,
        action: InspectorPanelAction,
        enabled: boolean,
        lineWidth: number,
    ): void {
        const panel = this.createActionPanel(name, label, actionTitle, action, enabled, lineWidth);
        this.appendSection(name, title, panel, lineWidth);
    }

    private bindInputCommit(input: fgui.GTextInput | null): void {
        if (!input) return;
        input.on(Laya.Event.BLUR, this, this.emit, ["command:apply"]);
        input.on(Laya.Event.KEY_DOWN, this, (event: Laya.Event) => {
            if (event.key === "Enter" && input.singleLine) input.nativeInput.focus = false;
        });
    }

    private bindNumericCommit(numeric: EditorNumericInput | null): void {
        if (!numeric) return;
        this.bindInputCommit(numeric.input);
        numeric.displayObject.on(EDITOR_NUMERIC_COMMIT_EVENT, this, this.emit, ["command:apply"]);
    }

    private bindStateCommit(target: fgui.GObject | fgui.Controller | null): void {
        target?.on(fgui.Events.STATE_CHANGED, this, this.emit, ["command:apply"]);
    }

    private disposePivotPresetPopup(): void {
        if (!this.pivotPresetPopup) return;
        if (this.pivotPresetPopup.parent) fgui.GRoot.inst.hidePopup(this.pivotPresetPopup);
        this.pivotPresetPopup.dispose();
        this.pivotPresetPopup = null;
    }

    private showPivotPresetPopup(anchor: fgui.GObject): void {
        this.disposePivotPresetPopup();
        const popup = new fgui.GComponent();
        popup.name = "inspectorPivotPresetPopup";
        popup.setSize(126, 98);
        const bg = new fgui.GGraph();
        bg.setSize(126, 98);
        bg.drawRect(1, "#5c5c5c", "#2d2d2d");
        popup.addChild(bg);
        const presets: Array<{ label: string; x: number; y: number }> = [
            { label: "↖", x: 0, y: 0 },
            { label: "↑", x: 0.5, y: 0 },
            { label: "↗", x: 1, y: 0 },
            { label: "←", x: 0, y: 0.5 },
            { label: "●", x: 0.5, y: 0.5 },
            { label: "→", x: 1, y: 0.5 },
            { label: "↙", x: 0, y: 1 },
            { label: "↓", x: 0.5, y: 1 },
            { label: "↘", x: 1, y: 1 },
        ];
        const currentX = this.fields.pivotX?.numberValue ?? 0;
        const currentY = this.fields.pivotY?.numberValue ?? 0;
        presets.forEach((preset, index) => {
            const col = index % 3;
            const row = Math.floor(index / 3);
            const button = createInspectorButton(
                popup,
                `pivotPreset_${col}_${row}`,
                preset.label,
                6 + col * 39,
                6 + row * 30,
                36,
            );
            button.setSize(36, 26);
            button.tooltips = `轴心 (${preset.x}, ${preset.y})`;
            if (Math.abs(currentX - preset.x) < 0.001 && Math.abs(currentY - preset.y) < 0.001) {
                button.titleColor = "#6db8ff";
            }
            button.onClick(this, () => {
                this.fields.pivotX?.setNumber(preset.x);
                this.fields.pivotY?.setNumber(preset.y);
                this.setDebugAttribute("data-fairy-editor-pivot-preset", `${preset.x},${preset.y}`);
                this.disposePivotPresetPopup();
                this.emit("command:apply");
            });
        });
        this.pivotPresetPopup = popup;
        fgui.GRoot.inst.showPopup(popup, anchor);
    }

    appendCommandEditor(options: CommandEditorOptions): void {
        const {
            selectedNode,
            selectedPackage,
            liveSession,
            componentCustomPropertiesEditable,
            relationCount,
            gearCount,
            actionsEnabled,
        } = options;
        const lineWidth = Math.max(120, this.list.width - 16);
        const textEditable = isInspectorTextEditable(selectedNode);
        const imageEditable = selectedNode.type === "GImage";
        const movieClipEditable = selectedNode.type === "GMovieClip";
        const graphEditable = selectedNode.type === "GGraph";
        const groupEditable = selectedNode.type === "GGroup";
        const loaderEditable = selectedNode.type === "GLoader";
        const loader3DEditable = selectedNode.type === "GLoader3D";
        const listEditable = selectedNode.type === "GList" || selectedNode.type === "GTree";
        const componentInstanceEditable = selectedNode.type === "GComponent"
            && Boolean(selectedNode.componentInstanceProperties);
        const pivotEditable = selectedNode.type !== "GGroup" && selectedNode.type !== "GLoader3D";
        const pivotAnchorEditable = pivotEditable && selectedNode.type !== "GMovieClip";
        if (selectedNode.src) {
            const infoPanel = fgui.UIPackage.createObject("Builder", "InfoPropsPanel").asCom;
            infoPanel.name = "inspectorInfoPanel";
            const icon = infoPanel.getChild("icon")?.asLoader;
            if (icon) {
                icon.url = fgui.UIPackage.getItemURL("Builder", getInspectorNodeIconName(selectedNode.type)) || "";
                icon.fill = fgui.LoaderFillType.Scale;
                icon.shrinkOnly = true;
            }
            const title = infoPanel.getChild("title").asButton;
            const infoWidth = Math.max(40, lineWidth - title.x - 6);
            title.setSize(infoWidth, title.height);
            const titleText = title.getChild("title")?.asTextField;
            if (titleText) {
                titleText.autoSize = fgui.AutoSizeType.None;
                titleText.singleLine = true;
                titleText.setSize(infoWidth, Math.max(18, titleText.height));
            }
            setOverflowButtonTitle(title, `${selectedNode.type} · ${selectedNode.name || selectedNode.id}`);
            title.tooltips = "点击在资源库中定位源资源";
            title.onClick(this, () => this.emit("info:locateSource"));
            this.list.addChild(infoPanel);
        }

        if (groupEditable) {
            const builtGroup = buildInlineGroupPanel({
                selectedNode,
                editable: liveSession,
                lineWidth,
                eventOwner: this,
                onCommit: () => this.emit("command:apply"),
            });
            this.inlineDisposers.push(...builtGroup.disposers);
            this.fields.groupEditor = builtGroup.editor;
            this.fields.x = builtGroup.editor.x;
            this.fields.y = builtGroup.editor.y;
            this.fields.width = builtGroup.editor.width;
            this.fields.height = builtGroup.editor.height;
            this.fields.visible = builtGroup.editor.visible;
            this.appendSection("Group", "组属性", builtGroup.panel, lineWidth);
        } else {
            const basicPanel = fgui.UIPackage.createObject("Builder", "BasicPropsPanel").asCom;
            basicPanel.name = "commandBasicPanel";
            const nameCombo = basicPanel.getChild("name").asComboBox;
            const presetNames = [
                "title", "icon", "button", "bar", "bar_v", "grip",
                "arrow1", "arrow2", "frame", "closeButton", "dragArea", "contentArea", "mask",
            ];
            nameCombo.items = presetNames;
            nameCombo.values = presetNames;
            nameCombo.text = selectedNode.name || selectedNode.id;
            nameCombo.touchable = liveSession;
            nameCombo.grayed = !liveSession;
            const nameTitle = nameCombo.getChild("title") as EditorTextInput | null;
            if (nameTitle?.input) {
                nameTitle.input.editable = liveSession;
                this.bindInputCommit(nameTitle.input);
            }
            this.bindStateCommit(nameCombo);
            this.fields.name = nameCombo;

            this.fields.x = configurePanelNumericInput(basicPanel, "x", selectedNode.x, liveSession);
            this.fields.y = configurePanelNumericInput(basicPanel, "y", selectedNode.y, liveSession);
            this.fields.width = configurePanelNumericInput(basicPanel, "width", selectedNode.width, liveSession, { min: 0 });
            this.fields.height = configurePanelNumericInput(basicPanel, "height", selectedNode.height, liveSession, { min: 0 });
            this.fields.minWidth = configurePanelNumericInput(basicPanel, "minWidth", selectedNode.minSize.width, liveSession, { min: 0 });
            this.fields.minHeight = configurePanelNumericInput(basicPanel, "minHeight", selectedNode.minSize.height, liveSession, { min: 0 });
            this.fields.maxWidth = configurePanelNumericInput(basicPanel, "maxWidth", selectedNode.maxSize.width, liveSession, { min: 0 });
            this.fields.maxHeight = configurePanelNumericInput(basicPanel, "maxHeight", selectedNode.maxSize.height, liveSession, { min: 0 });
            this.fields.scaleX = configurePanelNumericInput(basicPanel, "scaleX", selectedNode.scale.x, liveSession, { step: 0.1 });
            this.fields.scaleY = configurePanelNumericInput(basicPanel, "scaleY", selectedNode.scale.y, liveSession, { step: 0.1 });
            this.fields.skewX = configurePanelNumericInput(basicPanel, "skewX", selectedNode.skew.x, liveSession);
            this.fields.skewY = configurePanelNumericInput(basicPanel, "skewY", selectedNode.skew.y, liveSession);
            this.fields.pivotX = configurePanelNumericInput(basicPanel, "pivotX", selectedNode.pivotX, liveSession && pivotEditable, { step: 0.05 });
            this.fields.pivotY = configurePanelNumericInput(basicPanel, "pivotY", selectedNode.pivotY, liveSession && pivotEditable, { step: 0.05 });
            this.fields.alpha = configurePanelNumericInput(basicPanel, "alpha", selectedNode.alpha, liveSession, { min: 0, max: 1, step: 0.05 });
            this.fields.rotation = configurePanelNumericInput(basicPanel, "rotation", selectedNode.rotation, liveSession);
            this.fields.aspect = configurePanelButton(basicPanel, "aspectLocked", "保持比例", selectedNode.aspect, liveSession);
            this.fields.visible = configurePanelButton(basicPanel, "visible", "不可见", !selectedNode.visible, liveSession);
            this.fields.grayed = configurePanelButton(basicPanel, "grayed", "变灰", selectedNode.grayed, liveSession);
            this.fields.touchable = configurePanelButton(basicPanel, "touchable", "不可触摸", !selectedNode.touchable, liveSession);
            this.fields.pivotAnchor = configurePanelButton(
                basicPanel,
                "anchor",
                "同时作为锚点",
                selectedNode.pivotAsAnchor,
                liveSession && pivotAnchorEditable,
            );
            const pivotPresetButton = basicPanel.getChild("n55");
            if (pivotPresetButton) {
                const pivotPresetEnabled = liveSession && pivotEditable;
                pivotPresetButton.visible = true;
                pivotPresetButton.touchable = pivotPresetEnabled;
                pivotPresetButton.grayed = !pivotPresetEnabled;
                pivotPresetButton.tooltips = pivotPresetEnabled
                    ? "常用轴心预设 (3×3 九宫格)"
                    : "当前对象不支持轴心编辑。";
                if (pivotPresetEnabled) {
                    pivotPresetButton.onClick(this, () => this.showPivotPresetPopup(pivotPresetButton));
                }
            }
            const useSourceSize = basicPanel.getChild("useSourceSize");
            useSourceSize.visible = true;
            useSourceSize.touchable = liveSession && Boolean(selectedNode.src);
            useSourceSize.grayed = !useSourceSize.touchable;
            useSourceSize.tooltips = selectedNode.src ? "恢复为资源原始尺寸" : "当前对象没有源资源。";
            if (useSourceSize.touchable) this.bind(useSourceSize.asButton, "command:sourceSize");
            basicPanel.getController("showRestrictSize").selectedIndex = (
                selectedNode.minSize.width
                || selectedNode.minSize.height
                || selectedNode.maxSize.width
                || selectedNode.maxSize.height
            ) ? 1 : 0;
            this.appendSection("Basic", "基本属性", basicPanel, lineWidth);

            if (selectedNode.width > 0 && selectedNode.height > 0) {
                const ratio = selectedNode.width / selectedNode.height;
                const syncHeightFromWidth = (): void => {
                    if (!this.fields.aspect?.selected || !this.fields.width || !this.fields.height) return;
                    const nextWidth = this.fields.width.numberValue;
                    if (!Number.isFinite(nextWidth) || nextWidth <= 0) return;
                    this.fields.height.setNumber(Math.max(1, Math.round(nextWidth / ratio)));
                };
                const syncWidthFromHeight = (): void => {
                    if (!this.fields.aspect?.selected || !this.fields.width || !this.fields.height) return;
                    const nextHeight = this.fields.height.numberValue;
                    if (!Number.isFinite(nextHeight) || nextHeight <= 0) return;
                    this.fields.width.setNumber(Math.max(1, Math.round(nextHeight * ratio)));
                };
                this.fields.width.input.on(Laya.Event.INPUT, this, syncHeightFromWidth);
                this.fields.height.input.on(Laya.Event.INPUT, this, syncWidthFromHeight);
            }

            for (const input of [
                this.fields.x, this.fields.y, this.fields.width, this.fields.height,
                this.fields.minWidth, this.fields.minHeight, this.fields.maxWidth, this.fields.maxHeight,
                this.fields.scaleX, this.fields.scaleY, this.fields.skewX, this.fields.skewY,
                this.fields.pivotX, this.fields.pivotY, this.fields.alpha, this.fields.rotation,
            ]) this.bindNumericCommit(input);
            for (const button of [
                this.fields.aspect, this.fields.visible, this.fields.grayed,
                this.fields.touchable, this.fields.pivotAnchor,
            ]) this.bindStateCommit(button);
        }

        if (textEditable) {
            const textPanel = this.appendTextEditor(
                selectedPackage,
                selectedNode,
                liveSession,
                lineWidth,
                options.quickPresets,
            );
            this.appendSection("Text", "文本", textPanel, lineWidth);
            if (selectedNode.type === "GTextInput" && selectedNode.textInputProperties) {
                const builtInput = buildInlineTextInputPanel({
                    selectedNode,
                    editable: liveSession,
                    lineWidth,
                    eventOwner: this,
                    onCommit: () => this.emit("command:apply"),
                });
                this.inlineDisposers.push(...builtInput.disposers);
                this.fields.textInputEditor = builtInput.editor;
                this.appendSection("TextInput", "输入文本", builtInput.panel, lineWidth);
            }
        } else if (imageEditable && selectedNode.imageProperties) {
            const builtImage = buildInlineImagePanel({
                selectedNode,
                editable: liveSession,
                lineWidth,
                eventOwner: this,
                onCommit: () => this.emit("command:apply"),
                quickPresets: options.quickPresets,
            });
            this.inlineDisposers.push(...builtImage.disposers);
            this.fields.imageEditor = builtImage.editor;
            this.appendSection("Image", "图片", builtImage.panel, lineWidth);
        } else if (movieClipEditable && selectedNode.movieClipProperties) {
            const builtMc = buildInlineMovieClipPanel({
                selectedNode,
                editable: liveSession,
                lineWidth,
                eventOwner: this,
                onCommit: () => this.emit("command:apply"),
                quickPresets: options.quickPresets,
            });
            this.inlineDisposers.push(...builtMc.disposers);
            this.fields.movieClipEditor = builtMc.editor;
            this.appendSection("MovieClip", "动画剪辑", builtMc.panel, lineWidth);
        } else if (graphEditable && selectedNode.graphProperties) {
            const builtGraph = buildInlineGraphPanel({
                selectedNode,
                editable: liveSession,
                lineWidth,
                eventOwner: this,
                onCommit: () => this.emit("command:apply"),
                onEditVertices: () => this.emit("graph:editVertices"),
                onOpenDetails: () => this.emit("properties:graph"),
                quickPresets: options.quickPresets,
            });
            this.inlineDisposers.push(...builtGraph.disposers);
            this.fields.graphEditor = builtGraph.editor;
            this.appendSection("Graph", "图形", builtGraph.panel, lineWidth);
        } else if (loaderEditable && selectedNode.loaderProperties) {
            const builtLoader = buildInlineLoaderPanel({
                selectedNode,
                editable: liveSession,
                lineWidth,
                eventOwner: this,
                onCommit: () => this.emit("command:apply"),
                onOpenDetails: () => this.emit("properties:loader"),
                quickPresets: options.quickPresets,
            });
            this.inlineDisposers.push(...builtLoader.disposers);
            this.fields.loaderEditor = builtLoader.editor;
            this.appendSection("Loader", "装载器", builtLoader.panel, lineWidth);
        } else if (loader3DEditable && selectedNode.loader3DProperties) {
            const builtLoader3D = buildInlineLoader3DPanel({
                selectedNode,
                editable: liveSession,
                lineWidth,
                eventOwner: this,
                onCommit: () => this.emit("command:apply"),
                onOpenDetails: () => this.emit("properties:loader3d"),
                quickPresets: options.quickPresets,
            });
            this.inlineDisposers.push(...builtLoader3D.disposers);
            this.fields.loader3DEditor = builtLoader3D.editor;
            this.appendSection("Loader3D", "3D 装载器", builtLoader3D.panel, lineWidth);
        } else if (listEditable && selectedNode.listProperties) {
            const uamComponent = options.workingProject && options.selectedComponent
                ? findComponent(options.workingProject, {
                    packageId: selectedPackage.id,
                    componentResourceId: options.selectedComponent.id,
                })
                : null;
            const builtList = buildInlineListPanel({
                selectedNode,
                controllerNames: (uamComponent?.controllers || [])
                    .map((ctrl) => String(ctrl.name || ""))
                    .filter(Boolean),
                editable: liveSession,
                lineWidth,
                eventOwner: this,
                onCommit: () => this.emit("command:apply"),
                onToggleTreeView: () => this.emit("properties:toggleListTreeView"),
                onOpenDetails: () => this.emit("properties:list"),
                onOpenItems: () => this.emit("properties:listItems"),
                onOpenGlobalScrollSettings: () => this.emit("project:scrollSettings"),
            });
            this.inlineDisposers.push(...builtList.disposers);
            this.fields.listEditor = builtList.editor;
            this.appendSection("List", selectedNode.type === "GTree" ? "树" : "列表", builtList.panel, lineWidth);
        } else if (componentInstanceEditable) {
            const instance = selectedNode.componentInstanceProperties!;
            if (instance.extensionType !== "ScrollBar") {
                const uamComponent = options.workingProject && options.selectedComponent
                    ? findComponent(options.workingProject, {
                        packageId: selectedPackage.id,
                        componentResourceId: options.selectedComponent.id,
                    })
                    : null;
                const controllers = (uamComponent?.controllers || []).map((ctrl) => ({
                    name: String(ctrl.name || ""),
                    pages: (ctrl.pages || []).map((page) => ({
                        id: String(page.id || ""),
                        name: String(page.name || ""),
                    })),
                })).filter((ctrl) => Boolean(ctrl.name));
                const builtInstance = buildInlineComponentInstancePanel({
                    selectedNode,
                    controllers,
                    editable: liveSession,
                    lineWidth,
                    eventOwner: this,
                    onCommit: () => this.emit("command:apply"),
                    onOpenDetails: () => this.emit("properties:componentInstance"),
                    onOpenComboItems: () => this.emit("properties:componentComboItems"),
                    quickPresets: options.quickPresets,
                });
                const label = EXTENSION_TYPE_LABELS_ZH[instance.extensionType] || instance.extensionType;
                if (builtInstance) {
                    this.inlineDisposers.push(...builtInstance.disposers);
                    this.fields.componentInstanceEditor = builtInstance.editor;
                    this.appendSection("ComponentInstance", label, builtInstance.panel, lineWidth);
                } else {
                    this.appendActionSection("ComponentInstance", label, "实例属性", "编辑…", "properties:componentInstance", liveSession, lineWidth);
                }
            }
        }

        const isPageControllerCapableNode = selectedNode.type === "GComponent"
            || selectedNode.type === "GButton"
            || selectedNode.type === "GLabel"
            || selectedNode.type === "GComboBox"
            || selectedNode.type === "GProgressBar"
            || selectedNode.type === "GSlider"
            || selectedNode.type === "GScrollBar";
        if (isPageControllerCapableNode && options.workingProject && options.selectedComponent) {
            const targetComp = selectedNode.src
                ? findComponent(options.workingProject, {
                    packageId: selectedNode.srcPackageId || selectedPackage.id,
                    componentResourceId: selectedNode.src,
                })
                : null;
            const targetProps = targetComp?.properties as { overflow?: number; scrollBarFlags?: number } | undefined;
            const targetHasPageMode = Number(targetProps?.overflow ?? 0) === 2
                && (Number(targetProps?.scrollBarFlags ?? 0) & 8) !== 0;
            if (targetHasPageMode || Boolean(selectedNode.pageController)) {
                const parentComp = findComponent(options.workingProject, {
                    packageId: selectedPackage.id,
                    componentResourceId: options.selectedComponent.id,
                });
                const parentControllerNames = (parentComp?.controllers || [])
                    .map((ctrl) => String(ctrl.name || ""))
                    .filter(Boolean);
                const builtPageController = buildInlineDisplayPageControllerPanel({
                    currentPageController: selectedNode.pageController || "",
                    controllerNames: parentControllerNames,
                    editable: liveSession,
                    lineWidth,
                    eventOwner: this,
                    onCommit: () => this.emit("command:apply"),
                });
                this.inlineDisposers.push(...builtPageController.disposers);
                this.fields.pageControllerEditor = builtPageController.editor;
                this.appendSection("ComponentPage", "分页控制", builtPageController.panel, lineWidth);
            }
        }

        if (componentCustomPropertiesEditable) {
            this.appendActionSection("Custom", "自定义属性", "组件属性值", "编辑…", "properties:componentCustomValues", liveSession, lineWidth);
        }

        const nodeSelector: EditorDisplayNodeSelector | null = options.selectedComponent
            ? {
                packageId: selectedPackage.id,
                componentResourceId: options.selectedComponent.id,
                displayNodeId: selectedNode.id,
            }
            : null;
        const inlineGearBuilt = options.workingProject && nodeSelector && options.onCommitGears
            ? buildInlineGearPanel({
                workingProject: options.workingProject,
                selector: nodeSelector,
                editable: actionsEnabled && liveSession,
                lineWidth,
                eventOwner: this,
                onCommitGears: options.onCommitGears,
                onOpenGearDialog: () => this.emit("display:gears"),
            })
            : null;
        if (inlineGearBuilt) {
            this.inlineDisposers.push(...inlineGearBuilt.disposers);
            this.appendSection("Gear", "齿轮", inlineGearBuilt.panel, lineWidth);
        } else {
            this.appendActionSection("Gear", "齿轮", `${gearCount} 个齿轮`, "编辑…", "display:gears", actionsEnabled && liveSession, lineWidth);
        }

        const hideRelationsForSimpleGroup = selectedNode.type === "GGroup" && !selectedNode.groupProperties?.advanced;
        if (!hideRelationsForSimpleGroup) {
            const inlineRelationBuilt = options.workingProject && nodeSelector && options.onCommitRelations
                ? buildInlineRelationPanel({
                    workingProject: options.workingProject,
                    selector: nodeSelector,
                    editable: actionsEnabled && liveSession,
                    lineWidth,
                    eventOwner: this,
                    pendingTargetIds: options.pendingRelationTargetIds,
                    onCommitRelations: options.onCommitRelations,
                    onPickObject: options.onPickObject,
                    onAddPendingTarget: options.onAddPendingRelationTarget,
                    onRemovePendingTarget: options.onRemovePendingRelationTarget,
                    onReplacePendingTarget: options.onReplacePendingRelationTarget,
                    onOpenRelationDialog: () => this.emit("display:relations"),
                })
                : null;
            if (inlineRelationBuilt) {
                this.inlineDisposers.push(...inlineRelationBuilt.disposers);
                this.appendSection("Relation", "关联", inlineRelationBuilt.panel, lineWidth);
            } else {
                this.appendActionSection("Relation", "关联", `${relationCount} 个关联`, "编辑…", "display:relations", actionsEnabled && liveSession, lineWidth);
            }
        }

        if (!groupEditable) {
            const effectPanel = fgui.UIPackage.createObject("Builder", "EffectPropsPanel").asCom;
            effectPanel.name = "commandEffectPanel";
            const blendLabel = effectPanel.getChild("n56");
            if (blendLabel) blendLabel.text = "混合模式";
            const blendModes = [...DISPLAY_NODE_BLEND_MODES];
            this.fields.blendMode = effectPanel.getChild("blendMode").asComboBox;
            this.fields.blendMode.items = [...DISPLAY_NODE_BLEND_MODE_LABELS];
            this.fields.blendMode.values = blendModes;
            this.fields.blendMode.selectedIndex = Math.max(0, blendModes.indexOf(selectedNode.blendMode));
            this.fields.filter = effectPanel.getChild("filter").asComboBox;
            this.fields.filter.items = ["无", "颜色调整"];
            this.fields.filter.values = ["", "color"];
            this.fields.filter.selectedIndex = selectedNode.filter === "color" ? 1 : 0;
            for (const control of [this.fields.blendMode, this.fields.filter]) {
                control.touchable = liveSession;
                control.grayed = !liveSession;
                this.bindStateCommit(control);
            }
            const filterEdit = effectPanel.getChild("filterEdit").asButton;
            filterEdit.visible = selectedNode.filter === "color";
            filterEdit.tooltips = "编辑颜色滤镜参数（亮度、对比度、饱和度、色相）";
            setActionEnabled(filterEdit, liveSession);
            if (liveSession) {
                let activeFilterPopup: NativeInspectorPopupHandle | null = null;
                let lastFilterPopupClosedAt = 0;
                const closeFilterPopup = (commit = false): void => {
                    if (!activeFilterPopup) return;
                    const handle = activeFilterPopup;
                    activeFilterPopup = null;
                    handle.close(commit);
                };
                const onFilterEditClick = (): void => {
                    if (Date.now() - lastFilterPopupClosedAt < 120) return;
                    closeFilterPopup(false);
                    const rawFilterData = this.fields.filterData ?? selectedNode.filterData;
                    const parsed = rawFilterData.split(",").map((value) => Number(value.trim()));
                    const initial: [number, number, number, number] = parsed.length === 4 && parsed.every(Number.isFinite)
                        ? [parsed[0], parsed[1], parsed[2], parsed[3]]
                        : [0, 0, 0, 0];
                    const handle = openNativeFilterPropsPopup({
                        anchor: filterEdit,
                        eventOwner: this,
                        initial,
                        onCommit: (next) => {
                            this.fields.filterData = next.join(",");
                            this.emit("command:apply");
                        },
                        onClose: () => {
                            if (activeFilterPopup === handle) activeFilterPopup = null;
                            lastFilterPopupClosedAt = Date.now();
                        },
                    });
                    activeFilterPopup = handle;
                };
                filterEdit.onClick(this, onFilterEditClick);
                this.inlineDisposers.push(() => {
                    filterEdit.offClick(this, onFilterEditClick);
                    closeFilterPopup(false);
                });
            }
            this.appendSection("Effect", "效果", effectPanel, lineWidth);
        }

        if (!groupEditable || selectedNode.groupProperties?.advanced) {
            const otherPanel = fgui.UIPackage.createObject("Builder", "EtcPropsPanel").asCom;
            otherPanel.name = "commandOtherPanel";
            otherPanel.getController("noTips").selectedIndex = 0;
            const tooltipsLabel = otherPanel.getChild("n48");
            if (tooltipsLabel) tooltipsLabel.text = "提示文本";
            const tooltips = otherPanel.getChild("tooltips") as EditorTextInput;
            const customData = otherPanel.getChild("customData") as EditorTextInput;
            for (const [field, value] of [[tooltips, selectedNode.tooltips], [customData, selectedNode.customData]] as const) {
                field.text = value;
                field.touchable = liveSession;
                field.grayed = !liveSession;
                field.input.editable = liveSession;
                this.bindInputCommit(field.input);
            }
            this.fields.tooltips = tooltips.input;
            this.fields.customData = customData.input;
            this.appendSection("Other", "其他", otherPanel, lineWidth);
        }

        this.setDebugAttribute(
            "data-fairy-editor-inspector-sections",
            [
                selectedNode.src ? "info" : "",
                "basic",
                textEditable ? "text" : imageEditable || movieClipEditable || graphEditable || groupEditable || loaderEditable || loader3DEditable || listEditable || componentInstanceEditable ? "type" : "",
                componentCustomPropertiesEditable ? "custom" : "",
                "gear", "relation",
                groupEditable ? "" : "effect",
                !groupEditable || selectedNode.groupProperties?.advanced ? "other" : "",
            ].filter(Boolean).join(","),
        );
    }

    private appendTextEditor(
        selectedPackage: ProjectSnapshotPackage,
        selectedNode: ProjectSnapshotDisplayNode,
        editable: boolean,
        lineWidth: number,
        quickPresets?: ProjectQuickPresets,
    ): fgui.GComponent {
        const panel = fgui.UIPackage.createObject("Builder", "TextPropsPanel").asCom;
        panel.name = "commandTextPanel";
        panel.setSize(lineWidth, 255);
        const label = (name: string): fgui.GLabel => panel.getChild(name).asLabel;
        const check = (name: string): fgui.GButton => panel.getChild(name).asButton;
        const setEditable = (child: fgui.GObject): void => {
            child.touchable = editable;
            child.grayed = !editable;
        };
        label("text").title = selectedNode.text;
        label("font").title = selectedNode.font;
        label("fontSize").title = String(selectedNode.fontSize);
        const leading = panel.getChild("leading") as EditorNumericInput;
        const letterSpacing = panel.getChild("letterSpacing") as EditorNumericInput;
        leading.configure({ integer: true });
        letterSpacing.configure({ integer: true });
        leading.text = String(selectedNode.textProperties.leading);
        letterSpacing.text = String(selectedNode.textProperties.letterSpacing);
        leading.editable = editable;
        letterSpacing.editable = editable;
        const fontControl = panel.getChild("font").asCom;
        const fontTitle = fontControl.getChild("title") as EditorTextInput | null;
        if (fontTitle) {
            fontTitle.touchable = editable;
            fontTitle.grayed = !editable;
            if (fontTitle.input) fontTitle.input.editable = editable;
        }
        const fontSizeControl = panel.getChild("fontSize").asCom;
        const fontSizeNumeric = fontSizeControl.getChild("title") as EditorNumericInput | null;
        if (fontSizeNumeric && typeof fontSizeNumeric.configure === "function") {
            fontSizeNumeric.configure({ integer: true, min: 1, max: 512 });
            fontSizeNumeric.editable = editable;
            fontSizeNumeric.touchable = editable;
            fontSizeNumeric.grayed = !editable;
        }
        panel.getController("align").selectedIndex = selectedNode.textProperties.align;
        panel.getController("verticalAlign").selectedIndex = selectedNode.textProperties.vAlign;
        const autoSize = panel.getChild("autoSize").asComboBox;
        autoSize.items = ["无", "宽高", "高度", "缩小", "省略"];
        autoSize.values = ["0", "1", "2", "3", "4"];
        autoSize.selectedIndex = selectedNode.textProperties.autoSize;
        check("ubbEnabled").selected = selectedNode.textProperties.ubbEnabled;
        check("varsEnabled").selected = selectedNode.textProperties.templateVarsEnabled === true;
        check("singleLine").selected = selectedNode.textProperties.singleLine;
        check("bold").selected = selectedNode.textProperties.bold;
        check("italic").selected = selectedNode.textProperties.italic;
        check("underline").selected = selectedNode.textProperties.underline;
        check("strike").selected = selectedNode.textProperties.strikethrough;
        const clearOnPublish = check("clearOnPublish");
        clearOnPublish.selected = selectedNode.textProperties.autoClearText;
        setEditable(clearOnPublish);
        clearOnPublish.tooltips = "发布时清除文本";
        const inputEdit = panel.getChild("inputEdit").asButton;
        inputEdit.visible = true;
        inputEdit.tooltips = "编辑文本、输入和效果属性";
        setActionEnabled(inputEdit, editable);
        this.bind(inputEdit, "properties:text");
        for (const name of [
            "text", "font", "fontSize", "color", "leading", "letterSpacing", "autoSize",
            "ubbEnabled", "singleLine", "bold", "italic", "underline", "strike",
            "align", "btnAlignCenter", "btnAlignRight", "verticalAlign", "btnAlignMiddle", "btnAlignBottom",
        ]) setEditable(panel.getChild(name));
        setEditable(panel.getChild("varsEnabled"));

        const color = fairyGuiColorToRgbHex(selectedNode.color, "#000000");
        const colorButton = panel.getChild("color").asButton;
        const colorSwatch = colorButton.getChild("n1").asGraph;
        colorSwatch.fillColor = color;
        colorButton.tooltips = `文本颜色：${color}`;
        const textEditor = {
            text: label("text"),
            font: label("font"),
            fontSize: label("fontSize"),
            color,
            leading,
            letterSpacing,
            align: panel.getController("align"),
            verticalAlign: panel.getController("verticalAlign"),
            autoSize,
            ubbEnabled: check("ubbEnabled"),
            varsEnabled: check("varsEnabled"),
            singleLine: check("singleLine"),
            bold: check("bold"),
            italic: check("italic"),
            underline: check("underline"),
            strike: check("strike"),
            clearOnPublish,
        };
        this.fields.textEditor = textEditor;
        if (!editable) return panel;

        for (const field of [textEditor.text, textEditor.font]) {
            const input = field.getTextField();
            if (input instanceof fgui.GTextInput) this.bindInputCommit(input);
        }
        if (fontSizeNumeric && typeof fontSizeNumeric.configure === "function") {
            this.bindNumericCommit(fontSizeNumeric);
        } else {
            const input = textEditor.fontSize.getTextField();
            if (input instanceof fgui.GTextInput) this.bindInputCommit(input);
        }
        this.bindNumericCommit(leading);
        this.bindNumericCommit(letterSpacing);
        for (const button of [
            textEditor.ubbEnabled, textEditor.varsEnabled, textEditor.singleLine,
            textEditor.bold, textEditor.italic, textEditor.underline, textEditor.strike,
            textEditor.clearOnPublish,
        ]) this.bindStateCommit(button);
        this.bindStateCommit(textEditor.autoSize);
        this.bindStateCommit(textEditor.align);
        this.bindStateCommit(textEditor.verticalAlign);

        let suppressColorButtonClick = false;
        const openColorPickerDialog = (): void => {
            this.disposeTextColorPicker?.();
            const dispose = openBrowserColorPicker({
                initialColor: textEditor.color,
                ariaLabel: "Text color",
                anchor: colorButton,
                dataAttributes: { "data-fairy-editor-text-color": selectedNode.id },
                onInput: (nextColor) => {
                    textEditor.color = nextColor;
                    colorSwatch.fillColor = nextColor;
                    colorButton.tooltips = `文本颜色：${nextColor}`;
                },
                onChange: () => {
                    this.emit("command:apply");
                },
                onClose: () => {
                    if (this.disposeTextColorPicker === dispose) this.disposeTextColorPicker = null;
                },
            });
            this.disposeTextColorPicker = dispose;
        };
        const colorPresetArrow = colorButton.getChild("arrow");
        if (colorPresetArrow) {
            colorPresetArrow.tooltips = "颜色快捷预设（来自项目设置 → 快捷菜单）";
            colorPresetArrow.onClick(this, (event?: Laya.Event) => {
                event?.stopPropagation?.();
                suppressColorButtonClick = true;
                disposePopupMenu(this.textColorPresetMenu);
                const menu = new fgui.PopupMenu();
                this.textColorPresetMenu = menu;
                const presets = quickPresets?.colors.length
                    ? quickPresets.colors
                    : [
                        { label: "纯黑 (#000000)", value: "#000000" },
                        { label: "纯白 (#ffffff)", value: "#ffffff" },
                        { label: "暖灰 (#bdbdbd)", value: "#bdbdbd" },
                        { label: "强调蓝 (#3399ff)", value: "#3399ff" },
                        { label: "警示红 (#e06c75)", value: "#e06c75" },
                        { label: "成功绿 (#6cc070)", value: "#6cc070" },
                    ];
                for (const preset of presets) {
                    menu.addItem(preset.label, () => {
                        textEditor.color = preset.value;
                        colorSwatch.fillColor = preset.value;
                        colorButton.tooltips = `文本颜色：${preset.value}`;
                        this.setDebugAttribute("data-fairy-editor-quick-color", preset.value);
                        this.emit("command:apply");
                    });
                }
                menu.addSeperator();
                menu.addItem("打开浏览器取色器…", openColorPickerDialog);
                menu.show(colorPresetArrow);
            });
        }
        colorButton.onClick(this, () => {
            if (suppressColorButtonClick) {
                suppressColorButtonClick = false;
                return;
            }
            openColorPickerDialog();
        });
        const showFontMenu = (anchor: fgui.GObject, preferPresets: boolean): void => {
            disposePopupMenu(this.textFontMenu);
            const menu = new fgui.PopupMenu();
            this.textFontMenu = menu;
            const fontPresets = quickPresets?.fonts || [];
            if (preferPresets && fontPresets.length > 0) {
                for (const preset of fontPresets) {
                    menu.addItem(preset.label, () => {
                        textEditor.font.title = preset.value;
                        this.setDebugAttribute("data-fairy-editor-quick-font", preset.value);
                        this.emit("command:apply");
                    });
                }
                menu.addSeperator();
            }
            const manual = menu.addItem("系统 / 自定义（手动输入）", () => undefined);
            manual.enabled = false;
            for (const resource of selectedPackage.resources) {
                if (resource.type !== "FontResource") continue;
                menu.addItem(resource.name || resource.id, () => {
                    textEditor.font.title = `ui://${selectedPackage.id}${resource.id}`;
                    this.setDebugAttribute("data-fairy-editor-font-resource", resource.id);
                    this.emit("command:apply");
                });
            }
            if (!preferPresets && fontPresets.length > 0) {
                menu.addSeperator();
                for (const preset of fontPresets) {
                    menu.addItem(`预设：${preset.label}`, () => {
                        textEditor.font.title = preset.value;
                        this.setDebugAttribute("data-fairy-editor-quick-font", preset.value);
                        this.emit("command:apply");
                    });
                }
            }
            menu.show(anchor);
        };
        const chooseFontChild = fontControl.getChild("chooseFont");
        chooseFontChild?.onClick(this, () => showFontMenu(chooseFontChild, false));
        const fontPresetChild = fontControl.getChild("preset");
        if (fontPresetChild) {
            fontPresetChild.tooltips = "字体快捷预设（来自项目设置 → 快捷菜单）";
            fontPresetChild.onClick(this, () => showFontMenu(fontPresetChild, true));
        }
        const fontSizePresetButton = fontSizeControl.getChild("btn");
        if (fontSizePresetButton) {
            fontSizePresetButton.tooltips = "字号快捷预设（来自项目设置 → 快捷菜单）";
            fontSizePresetButton.onClick(this, () => {
                disposePopupMenu(this.textFontSizeMenu);
                const menu = new fgui.PopupMenu();
                this.textFontSizeMenu = menu;
                const sizePresets = quickPresets?.fontSizes.length
                    ? quickPresets.fontSizes
                    : [12, 14, 16, 18, 20, 24, 28, 32, 36, 48].map((size) => ({
                        label: `${size} px`,
                        value: String(size),
                    }));
                for (const preset of sizePresets) {
                    menu.addItem(preset.label, () => {
                        textEditor.fontSize.title = preset.value;
                        this.setDebugAttribute("data-fairy-editor-quick-font-size", preset.value);
                        this.emit("command:apply");
                    });
                }
                menu.show(fontSizePresetButton);
            });
        }
        return panel;
    }

    appendMultiSelectionEditor(options: MultiSelectionEditorOptions): void {
        const { selectedNodes, liveSession } = options;
        const lineWidth = Math.max(120, this.list.width - 16);
        const sharedNumber = (values: number[]): string => {
            const value = resolveDesktopCanvasSharedValue(values);
            return value === undefined ? "" : String(value);
        };
        const createSharedBooleanCombo = (
            name: string,
            label: string,
            top: number,
            values: boolean[],
        ): fgui.GComboBox => {
            const value = resolveDesktopCanvasSharedValue(values);
            addInspectorLine(commonPanel, `${name}Label`, label, 10, top + 4, 62, "#bdbdbd");
            return createTimelineComboBox(
                commonPanel,
                name,
                76,
                top,
                Math.max(90, lineWidth - 86),
                ["保持原值", "是", "否"],
                ["", "true", "false"],
                value === undefined ? 0 : value ? 1 : 2,
            );
        };
        const panel = fgui.UIPackage.createObject("Builder", "MultiSelectionPanel").asCom;
        panel.name = "multiSelectionPanel";
        panel.setSize(lineWidth, panel.height);
        this.appendSection("MultiSelection", "多选属性", panel, lineWidth);
        const configureShared = (
            name: "x" | "y" | "width" | "height",
            values: number[],
            options: Parameters<EditorNumericInput["configure"]>[0] = {},
        ): EditorNumericInput => {
            const input = panel.getChild(name) as EditorNumericInput;
            input.configure(options);
            input.text = sharedNumber(values);
            input.promptText = "混合/保持";
            input.touchable = liveSession;
            input.grayed = !liveSession;
            input.editable = liveSession;
            return input;
        };
        this.fields.x = configureShared("x", selectedNodes.map((node) => node.x));
        this.fields.y = configureShared("y", selectedNodes.map((node) => node.y));
        this.fields.width = configureShared("width", selectedNodes.map((node) => node.width), { min: 0 });
        this.fields.height = configureShared("height", selectedNodes.map((node) => node.height), { min: 0 });
        const commonPanel = new fgui.GComponent();
        commonPanel.name = "multiSelectionCommonPanel";
        commonPanel.setSize(lineWidth, 116);
        addInspectorLine(commonPanel, "multiSelectionAlphaLabel", "透明度", 10, 10, 48, "#bdbdbd");
        this.fields.alpha = createInspectorNumericInput(commonPanel, "multiSelectionInputAlpha", 62, 6, 64, sharedNumber(selectedNodes.map((node) => node.alpha)), liveSession, { min: 0, max: 1 });
        addInspectorLine(commonPanel, "multiSelectionRotationLabel", "旋转", 136, 10, 34, "#bdbdbd");
        this.fields.rotation = createInspectorNumericInput(commonPanel, "multiSelectionInputRotation", 174, 6, Math.max(54, lineWidth - 184), sharedNumber(selectedNodes.map((node) => node.rotation)), liveSession);
        for (const input of [
            this.fields.x,
            this.fields.y,
            this.fields.width,
            this.fields.height,
            this.fields.alpha,
            this.fields.rotation,
        ]) {
            if (input && !input.text) input.promptText = "混合/保持";
            this.bindNumericCommit(input);
        }
        this.fields.multiVisible = createSharedBooleanCombo("multiSelectionVisible", "可见", 32, selectedNodes.map((node) => node.visible));
        this.fields.multiTouchable = createSharedBooleanCombo("multiSelectionTouchable", "可触摸", 58, selectedNodes.map((node) => node.touchable));
        this.fields.multiGrayed = createSharedBooleanCombo("multiSelectionGrayed", "变灰", 84, selectedNodes.map((node) => node.grayed));
        for (const control of [this.fields.multiVisible, this.fields.multiTouchable, this.fields.multiGrayed]) {
            control.touchable = liveSession;
            control.grayed = !liveSession;
            this.bindStateCommit(control);
        }
        this.appendSection("MultiCommon", "基本属性", commonPanel, lineWidth);
    }

    private bind(button: fgui.GButton, action: InspectorPanelAction): void {
        button.onClick(this, this.emit, [action]);
    }

    private emit(action: InspectorPanelAction): void {
        this.onAction(action);
    }

}

export function isInspectorTextEditable(node: ProjectSnapshotDisplayNode): boolean {
    return node.type.toLowerCase().indexOf("text") >= 0 || node.text.length > 0;
}
