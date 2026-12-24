import { findResource } from "../commands/AuthoringTransactionSupport";
import {
    createTypedGearModel,
    displayNodeSupportsGearKind,
    getDisplayNodeGearEditorModel,
    getDisplayNodeRelationModel,
    readComponentProperties,
    rebindTypedGearController,
    type DisplayNodeRelationModel,
    type TypedGearModel,
} from "../commands/HighRiskAuthoringTransactions";
import type {
    ComponentEditableProperties,
    ComponentInstanceEditableProperties,
    EditorComponentSelector,
    EditorDisplayNodeSelector,
    GraphEditableProperties,
    GroupEditableProperties,
    ImageEditableProperties,
    ListEditableProperties,
    Loader3DEditableProperties,
    LoaderEditableProperties,
    MovieClipEditableProperties,
    TextInputEditableProperties,
    TreeEditableProperties,
} from "../model/EditorCommand";
import type {
    ProjectSnapshotComponent,
    ProjectSnapshotDisplayNode,
} from "../model/ProjectSnapshot";
import { EDITOR_NUMERIC_COMMIT_EVENT } from "../runtime/DesktopNumericStep";
import type { BrowserPluginComponentExtensionDefinition } from "../runtime/BrowserPluginHost";
import { fairyGuiColorToRgbHex } from "../runtime/FairyGuiColor";
import {
    CONTAINER_CENTER_RELATION_TYPES,
    CONTAINER_SIZE_RELATION_TYPES,
    RELATION_TYPE_DEFINITIONS,
    formatRelationSummaryZh,
    replaceRelationsForTarget,
    retargetRelationsRow,
    toggleRelationPercentState,
    toggleRelationTitleState,
    type ObjectPickCandidate,
    type ObjectPickRequest,
} from "../runtime/RelationTypeMapping";
import type { ProjectQuickPresets } from "../runtime/ProjectSettingsQuickPresets";
import {
    bindColorInputWithPreset,
    bindDropdownPickerButton,
    bindFontSizeInput,
    createInspectorButton,
    disposeGObject,
    disposePopupMenu,
    setActionEnabled,
    setOverflowButtonTitle,
} from "./EditorFormControls";
import type { EditorNumericInput, EditorTextInput } from "./EditorUiExtensions";

export interface InlineImageEditorFields {
    read(current: ImageEditableProperties): ImageEditableProperties;
}

export interface InlineGraphEditorFields {
    read(current: GraphEditableProperties): GraphEditableProperties | null;
}

export interface InlineGroupEditorFields {
    name: EditorTextInput;
    x: EditorNumericInput;
    y: EditorNumericInput;
    width: EditorNumericInput;
    height: EditorNumericInput;
    visible: fgui.GButton;
    read(current: GroupEditableProperties): GroupEditableProperties | null;
}

export interface InlineLoaderEditorFields {
    read(current: LoaderEditableProperties): LoaderEditableProperties | null;
}

export interface InlineListEditorFields {
    read(current: ListEditableProperties | TreeEditableProperties): ListEditableProperties | TreeEditableProperties | null;
}

export interface InlineMovieClipEditorFields {
    read(current: MovieClipEditableProperties): MovieClipEditableProperties;
}

export interface InlineLoader3DEditorFields {
    read(current: Loader3DEditableProperties): Loader3DEditableProperties | null;
}

export interface InlineTextInputEditorFields {
    read(current: TextInputEditableProperties): TextInputEditableProperties;
}

export interface InlineComponentInstanceEditorFields {
    read(current: ComponentInstanceEditableProperties): ComponentInstanceEditableProperties | null;
}

export interface InlinePanelBuildResult<T = undefined> {
    panel: fgui.GComponent;
    editor: T;
    disposers: Array<() => void>;
}

const GEAR_KINDS = [
    "display", "display2", "xy", "size", "look", "color", "animation", "text", "icon", "fontSize",
] as const;

const GEAR_LABELS_ZH: Record<string, string> = {
    display: "显示控制",
    display2: "显示控制 2",
    xy: "位置控制",
    size: "大小控制",
    look: "外观控制",
    color: "颜色控制",
    animation: "动画控制",
    text: "文本控制",
    icon: "图标控制",
    fontSize: "字号控制",
};

function configureInlineNumeric(
    panel: fgui.GComponent,
    name: string,
    value: number,
    editable: boolean,
    eventOwner: object,
    onCommit: () => void,
    options: Parameters<EditorNumericInput["configure"]>[0] = {},
): EditorNumericInput {
    const input = panel.getChild(name) as EditorNumericInput;
    input.configure(options);
    input.text = String(value);
    input.touchable = editable;
    input.grayed = !editable;
    input.editable = editable;
    input.titleColor = editable ? "#bdbdbd" : "#878787";
    if (editable) {
        input.input.on(Laya.Event.BLUR, eventOwner, onCommit);
        input.input.on(Laya.Event.KEY_DOWN, eventOwner, (event: Laya.Event) => {
            if (event.key === "Enter" && input.input.singleLine) input.input.nativeInput.focus = false;
        });
        input.displayObject.on(EDITOR_NUMERIC_COMMIT_EVENT, eventOwner, onCommit);
    }
    return input;
}

function configureInlineTextInput(
    panel: fgui.GComponent,
    name: string,
    value: string,
    editable: boolean,
    eventOwner: object,
    onCommit: () => void,
): EditorTextInput {
    const field = panel.getChild(name) as EditorTextInput;
    field.text = value;
    field.touchable = editable;
    field.grayed = !editable;
    field.input.editable = editable;
    if (editable) {
        field.input.on(Laya.Event.BLUR, eventOwner, onCommit);
        field.input.on(Laya.Event.KEY_DOWN, eventOwner, (event: Laya.Event) => {
            if (event.key === "Enter" && field.input.singleLine) field.input.nativeInput.focus = false;
        });
    }
    return field;
}

function configureInlineToggle(
    panel: fgui.GComponent,
    name: string,
    selected: boolean,
    editable: boolean,
    eventOwner: object,
    onCommit: () => void,
): fgui.GButton {
    const button = panel.getChild(name).asButton;
    button.selected = selected;
    button.touchable = editable;
    button.grayed = !editable;
    if (editable) {
        button.on(fgui.Events.STATE_CHANGED, eventOwner, onCommit);
    }
    return button;
}

function configureInlineCombo(
    panel: fgui.GComponent,
    name: string,
    items: string[],
    values: string[],
    selectedValue: string,
    editable: boolean,
    eventOwner: object,
    onCommit: () => void,
): fgui.GComboBox {
    const combo = panel.getChild(name).asComboBox;
    combo.items = items;
    combo.values = values;
    const index = values.indexOf(selectedValue);
    combo.selectedIndex = index >= 0 ? index : 0;
    combo.touchable = editable;
    combo.grayed = !editable;
    if (editable) {
        combo.on(fgui.Events.STATE_CHANGED, eventOwner, onCommit);
    }
    return combo;
}

function getFillOriginItems(method: number): string[] {
    if (method === 0) return ["(无)"];
    if (method === 1) return ["左", "右"];
    if (method === 2) return ["上", "下"];
    if (method === 3) return ["左上", "右上", "左下", "右下"];
    return ["上", "下", "左", "右"];
}

const LOADER_FILL_TYPE_LABELS = ["无", "等比缩放", "等比缩放匹配高", "等比缩放匹配宽", "自由缩放", "等比缩放无黑边"];
const LOADER_FILL_TYPE_VALUES = ["0", "1", "2", "3", "4", "5"];

function syncFillControls(
    fillMethod: fgui.GComboBox,
    fillOrigin: fgui.GComboBox,
    fillClockwise: fgui.GButton,
    fillAmount: EditorNumericInput,
    editable: boolean,
    initialOrigin?: number,
): void {
    const method = fillMethod.selectedIndex;
    const originItems = getFillOriginItems(method);
    fillOrigin.items = originItems;
    fillOrigin.values = originItems.map((_, index) => String(index));
    const targetOrigin = initialOrigin ?? fillOrigin.selectedIndex;
    fillOrigin.selectedIndex = Math.max(0, Math.min(originItems.length - 1, targetOrigin));
    const active = editable && method > 0;
    const radial = editable && method >= 3;
    fillOrigin.enabled = active;
    fillOrigin.touchable = active;
    fillOrigin.grayed = !active;
    fillClockwise.enabled = radial;
    fillClockwise.touchable = radial;
    fillClockwise.grayed = !radial;
    fillAmount.touchable = active;
    fillAmount.grayed = !active;
    fillAmount.editable = active;
}

export function buildInlineImagePanel(options: {
    selectedNode: ProjectSnapshotDisplayNode;
    editable: boolean;
    lineWidth: number;
    eventOwner: object;
    onCommit: () => void;
    quickPresets?: ProjectQuickPresets;
}): InlinePanelBuildResult<InlineImageEditorFields> {
    const { selectedNode, editable, lineWidth, eventOwner, onCommit, quickPresets } = options;
    const current = selectedNode.imageProperties!;
    const panel = fgui.UIPackage.createObject("Builder", "ImagePropsPanel").asCom;
    panel.name = "commandImagePanel";
    panel.getChild("brightness").visible = false;
    panel.getChild("n75").visible = false;
    for (const shiftName of ["n98", "n87", "n103", "n100", "flipHZ", "flipVT", "fillMethod", "fillOrigin", "fillClockwise", "fillAmount"]) {
        const child = panel.getChild(shiftName);
        if (child) child.y = Math.max(0, child.y - 26);
    }
    panel.setSize(lineWidth, Math.max(156, panel.height - 26));

    const disposers: Array<() => void> = [];
    let colorValue = /^#[0-9a-f]{6}(?:[0-9a-f]{2})?$/i.test(current.color) ? current.color : "#ffffff";
    const colorControl = panel.getChild("color");
    colorControl.touchable = editable;
    colorControl.grayed = !editable;
    if (editable) {
        disposers.push(bindColorInputWithPreset(colorControl, {
            eventOwner,
            getColor: () => colorValue,
            setColor: (next) => { colorValue = next; },
            ariaLabel: "图片颜色",
            presets: quickPresets?.colors,
            dataAttributes: { "data-fairy-editor-image-color": selectedNode.id },
            onCommit: () => onCommit(),
            tooltipsPrefix: "图片颜色",
        }));
    } else {
        const swatch = colorControl.asCom.getChild("n1")?.asGraph;
        if (swatch) swatch.fillColor = fairyGuiColorToRgbHex(colorValue, "#ffffff");
    }

    const flipHZ = panel.getChild("flipHZ").asButton;
    const flipVT = panel.getChild("flipVT").asButton;
    flipHZ.selected = Boolean(current.flip & 1);
    flipVT.selected = Boolean(current.flip & 2);
    flipHZ.touchable = flipVT.touchable = editable;
    flipHZ.grayed = flipVT.grayed = !editable;

    const fillMethod = panel.getChild("fillMethod").asComboBox;
    fillMethod.items = ["无", "水平", "垂直", "90° 扇形", "180° 扇形", "360° 扇形"];
    fillMethod.values = ["0", "1", "2", "3", "4", "5"];
    fillMethod.selectedIndex = Math.max(0, Math.min(5, current.fillMethod));
    fillMethod.touchable = editable;
    fillMethod.grayed = !editable;

    const fillOrigin = panel.getChild("fillOrigin").asComboBox;
    const fillClockwise = panel.getChild("fillClockwise").asButton;
    fillClockwise.selected = current.fillClockwise;
    const fillAmount = configureInlineNumeric(
        panel,
        "fillAmount",
        current.fillMethod === 0 ? 100 : Math.round(current.fillAmount * 1000) / 10,
        editable && current.fillMethod > 0,
        eventOwner,
        onCommit,
        { min: 0, max: 100 },
    );
    syncFillControls(fillMethod, fillOrigin, fillClockwise, fillAmount, editable, current.fillOrigin);

    if (editable) {
        flipHZ.on(fgui.Events.STATE_CHANGED, eventOwner, onCommit);
        flipVT.on(fgui.Events.STATE_CHANGED, eventOwner, onCommit);
        fillMethod.on(fgui.Events.STATE_CHANGED, eventOwner, () => {
            syncFillControls(fillMethod, fillOrigin, fillClockwise, fillAmount, editable);
            onCommit();
        });
        fillOrigin.on(fgui.Events.STATE_CHANGED, eventOwner, onCommit);
        fillClockwise.on(fgui.Events.STATE_CHANGED, eventOwner, onCommit);
    }

    return {
        panel,
        disposers,
        editor: {
            read: (latest) => {
                const method = fillMethod.selectedIndex;
                const amount = fillAmount.numberValue;
                const safeAmount = Number.isFinite(amount)
                    ? Math.max(0, Math.min(100, amount)) / 100
                    : latest.fillAmount;
                return {
                    color: colorValue,
                    flip: (flipHZ.selected ? 1 : 0) | (flipVT.selected ? 2 : 0),
                    fillMethod: method,
                    fillOrigin: method === 0 ? 0 : fillOrigin.selectedIndex,
                    fillClockwise: method === 0 || fillClockwise.selected,
                    fillAmount: method === 0 ? 1 : safeAmount,
                };
            },
        },
    };
}

export function buildInlineGraphPanel(options: {
    selectedNode: ProjectSnapshotDisplayNode;
    editable: boolean;
    lineWidth: number;
    eventOwner: object;
    onCommit: () => void;
    onEditVertices: () => void;
    onOpenDetails?: () => void;
    quickPresets?: ProjectQuickPresets;
}): InlinePanelBuildResult<InlineGraphEditorFields> {
    const { selectedNode, editable, lineWidth, eventOwner, onCommit, onEditVertices, onOpenDetails, quickPresets } = options;
    const current = selectedNode.graphProperties!;
    const panel = fgui.UIPackage.createObject("Builder", "GraphPropsPanel").asCom;
    panel.name = "commandGraphPanel";
    const shapeCtrl = panel.getController("shape");
    const shapeIndexMap = [0, 1, 2, 3, 4];
    const syncShapeController = (graphType: number): void => {
        const pageIndex = graphType === 3 ? 3 : graphType === 4 ? 4 : Math.max(0, Math.min(2, graphType));
        shapeCtrl.selectedIndex = shapeIndexMap[pageIndex] ?? 0;
        const heightByType = [112, 142, 112, 112, 168];
        panel.setSize(lineWidth, heightByType[graphType] || 112);
    };
    panel.getController("verticesEditing").selectedIndex = 0;

    const typeCombo = panel.getChild("type").asComboBox;
    typeCombo.items = ["空白", "矩形", "椭圆", "多边形", "正多边形"];
    typeCombo.values = ["0", "1", "2", "3", "4"];
    typeCombo.selectedIndex = Math.max(0, Math.min(4, current.graphType));
    typeCombo.touchable = editable;
    typeCombo.grayed = !editable;
    syncShapeController(typeCombo.selectedIndex);

    const polygonEdit = panel.getChild("polygonEdit").asButton;
    polygonEdit.tooltips = "在画布上编辑多边形顶点";
    setActionEnabled(polygonEdit, editable);
    if (editable) polygonEdit.onClick(eventOwner, onEditVertices);

    const lineSize = configureInlineNumeric(panel, "lineSize", current.lineSize, editable, eventOwner, onCommit, { integer: true, min: 0 });
    if (onOpenDetails) {
        const advancedBtn = createInspectorButton(panel, "graphOpenDetails", "高级…", 196, 32, 64);
        advancedBtn.setSize(64, 20);
        advancedBtn.tooltips = "编辑颜色透明度 (#AARRGGBB)、顶点数值与锁定形状";
        setActionEnabled(advancedBtn, editable);
        if (editable) advancedBtn.onClick(eventOwner, onOpenDetails);
    }
    const cornerRadius = configureInlineTextInput(
        panel,
        "cornerRadius",
        current.cornerRadius ? current.cornerRadius.join(",") : "",
        editable,
        eventOwner,
        onCommit,
    );
    const sides = configureInlineNumeric(panel, "sides", current.sides || 5, editable, eventOwner, onCommit, { integer: true, min: 3, max: 100 });
    const startAngle = configureInlineNumeric(panel, "startAngle", current.startAngle || 0, editable, eventOwner, onCommit, { step: 0.1 });

    const disposers: Array<() => void> = [];
    let lineColor = /^#[0-9a-f]{6}(?:[0-9a-f]{2})?$/i.test(current.lineColor) ? current.lineColor : "#000000";
    let fillColor = /^#[0-9a-f]{6}(?:[0-9a-f]{2})?$/i.test(current.fillColor) ? current.fillColor : "#ffffff";
    const lineColorControl = panel.getChild("lineColor");
    const fillColorControl = panel.getChild("fillColor");
    lineColorControl.touchable = fillColorControl.touchable = editable;
    lineColorControl.grayed = fillColorControl.grayed = !editable;
    if (editable) {
        disposers.push(bindColorInputWithPreset(lineColorControl, {
            eventOwner,
            getColor: () => lineColor,
            setColor: (next) => { lineColor = next; },
            ariaLabel: "线条颜色",
            presets: quickPresets?.colors,
            onCommit: () => onCommit(),
            tooltipsPrefix: "线条颜色",
        }));
        disposers.push(bindColorInputWithPreset(fillColorControl, {
            eventOwner,
            getColor: () => fillColor,
            setColor: (next) => { fillColor = next; },
            ariaLabel: "填充颜色",
            presets: quickPresets?.colors,
            onCommit: () => onCommit(),
            tooltipsPrefix: "填充颜色",
        }));
        typeCombo.on(fgui.Events.STATE_CHANGED, eventOwner, () => {
            syncShapeController(typeCombo.selectedIndex);
            onCommit();
        });
    } else {
        const ls = lineColorControl.asCom.getChild("n1")?.asGraph;
        if (ls) ls.fillColor = fairyGuiColorToRgbHex(lineColor, "#000000");
        const fs = fillColorControl.asCom.getChild("n1")?.asGraph;
        if (fs) fs.fillColor = fairyGuiColorToRgbHex(fillColor, "#ffffff");
    }

    return {
        panel,
        disposers,
        editor: {
            read: (latest) => {
                const graphType = typeCombo.selectedIndex;
                const parsedLineSize = lineSize.numberValue;
                const parsedSides = sides.numberValue;
                const parsedAngle = startAngle.numberValue;
                if (!Number.isInteger(parsedLineSize) || parsedLineSize < 0) return null;
                let parsedCorner: [number, number, number, number] | null = null;
                if (graphType === 1) {
                    const raw = cornerRadius.trimmedText;
                    if (raw) {
                        const parts = raw.split(/[,，\s]+/).map((token) => Number(token.trim()));
                        if (parts.length === 1 && Number.isFinite(parts[0]) && parts[0] >= 0) {
                            parsedCorner = [parts[0], parts[0], parts[0], parts[0]];
                        } else if (parts.length === 4 && parts.every((v) => Number.isFinite(v) && v >= 0)) {
                            parsedCorner = [parts[0], parts[1], parts[2], parts[3]];
                        } else {
                            return null;
                        }
                    }
                }
                const nextSides = graphType === 4 ? (Number.isInteger(parsedSides) && parsedSides >= 3 ? parsedSides : latest.sides || 5) : latest.sides;
                const defaultPolygonPoints = latest.points && latest.points.length >= 6
                    ? latest.points
                    : [0, selectedNode.height, selectedNode.width / 2, 0, selectedNode.width, selectedNode.height];
                return {
                    graphType,
                    lineSize: parsedLineSize,
                    lineColor,
                    fillColor,
                    cornerRadius: graphType === 1 ? parsedCorner : null,
                    points: graphType === 3 ? defaultPolygonPoints : null,
                    sides: nextSides,
                    startAngle: Number.isFinite(parsedAngle) ? parsedAngle : latest.startAngle,
                    distances: graphType === 4
                        ? Array.from({ length: Math.max(3, nextSides) }, (_, index) => latest.distances?.[index] ?? 1)
                        : null,
                };
            },
        },
    };
}

export function buildInlineGroupPanel(options: {
    selectedNode: ProjectSnapshotDisplayNode;
    editable: boolean;
    lineWidth: number;
    eventOwner: object;
    onCommit: () => void;
}): InlinePanelBuildResult<InlineGroupEditorFields> {
    const { selectedNode, editable, lineWidth, eventOwner, onCommit } = options;
    const current: GroupEditableProperties = selectedNode.groupProperties || {
        layout: 0,
        lineGap: 0,
        columnGap: 0,
        advanced: false,
        excludeInvisibles: false,
        autoSizeDisabled: false,
        mainGridIndex: -1,
    };
    const panel = fgui.UIPackage.createObject("Builder", "GroupPropsPanel").asCom;
    panel.name = "commandGroupPanel";
    panel.relations.clearAll();

    const advancedCtrl = panel.getController("advanced");
    const layoutCtrl = panel.getController("layout");
    const mainGridCtrl = panel.getController("c1");
    advancedCtrl.selectedIndex = current.advanced ? 1 : 0;
    layoutCtrl.selectedIndex = current.advanced ? Math.max(0, Math.min(2, current.layout)) : 0;
    mainGridCtrl.selectedIndex = current.advanced && current.layout > 0 && current.mainGridIndex >= 0 ? 1 : 0;

    const syncHeight = (): void => {
        const height = advancedCtrl.selectedIndex === 0
            ? 108
            : layoutCtrl.selectedIndex === 0
                ? 162
                : mainGridCtrl.selectedIndex === 1
                    ? 324
                    : 296;
        panel.setSize(lineWidth, height);
    };
    syncHeight();

    const normalRadio = panel.getChild("n78").asButton;
    const advancedRadio = panel.getChild("advanced").asButton;
    normalRadio.touchable = advancedRadio.touchable = editable;
    normalRadio.grayed = advancedRadio.grayed = !editable;

    const name = configureInlineTextInput(panel, "name", selectedNode.name || selectedNode.id, editable, eventOwner, onCommit);
    const x = configureInlineNumeric(panel, "x", selectedNode.x, editable, eventOwner, onCommit);
    const y = configureInlineNumeric(panel, "y", selectedNode.y, editable, eventOwner, onCommit);
    const width = configureInlineNumeric(panel, "width", selectedNode.width, editable, eventOwner, onCommit, { min: 0 });
    const height = configureInlineNumeric(panel, "height", selectedNode.height, editable, eventOwner, onCommit, { min: 0 });
    const visible = panel.getChild("visible").asButton;
    visible.selected = !selectedNode.visible;
    visible.touchable = editable;
    visible.grayed = !editable;

    const layoutCombo = panel.getChild("layout").asComboBox;
    layoutCombo.items = ["(无)", "水平布局", "垂直布局"];
    layoutCombo.values = ["0", "1", "2"];
    layoutCombo.selectedIndex = layoutCtrl.selectedIndex;
    layoutCombo.touchable = editable;
    layoutCombo.grayed = !editable;

    const lineGap = configureInlineNumeric(panel, "lineGap", current.lineGap, editable, eventOwner, onCommit, { integer: true });
    const columnGap = configureInlineNumeric(panel, "columnGap", current.columnGap, editable, eventOwner, onCommit, { integer: true });
    const excludeInvisibles = panel.getChild("excludeInvisibles").asButton;
    excludeInvisibles.selected = current.excludeInvisibles;
    excludeInvisibles.touchable = editable;
    excludeInvisibles.grayed = !editable;
    const autoSizeDisabled = panel.getChild("autoSizeDisabled").asButton;
    autoSizeDisabled.selected = current.autoSizeDisabled;
    autoSizeDisabled.touchable = editable;
    autoSizeDisabled.grayed = !editable;
    const hasMainGrid = panel.getChild("hasMainGrid").asButton;
    hasMainGrid.selected = mainGridCtrl.selectedIndex === 1;
    hasMainGrid.touchable = editable;
    hasMainGrid.grayed = !editable;
    const mainGridIndex = configureInlineNumeric(
        panel,
        "mainGridIndex",
        current.mainGridIndex >= 0 ? current.mainGridIndex : 0,
        editable,
        eventOwner,
        onCommit,
        { integer: true, min: 0 },
    );

    if (editable) {
        advancedCtrl.on(fgui.Events.STATE_CHANGED, eventOwner, () => {
            syncHeight();
            onCommit();
        });
        layoutCombo.on(fgui.Events.STATE_CHANGED, eventOwner, () => {
            layoutCtrl.selectedIndex = layoutCombo.selectedIndex;
            syncHeight();
            onCommit();
        });
        visible.on(fgui.Events.STATE_CHANGED, eventOwner, onCommit);
        excludeInvisibles.on(fgui.Events.STATE_CHANGED, eventOwner, onCommit);
        autoSizeDisabled.on(fgui.Events.STATE_CHANGED, eventOwner, onCommit);
        hasMainGrid.on(fgui.Events.STATE_CHANGED, eventOwner, () => {
            mainGridCtrl.selectedIndex = hasMainGrid.selected ? 1 : 0;
            syncHeight();
            onCommit();
        });
    }

    return {
        panel,
        disposers: [],
        editor: {
            name,
            x,
            y,
            width,
            height,
            visible,
            read: () => {
                const isAdvanced = advancedCtrl.selectedIndex === 1;
                const nextLayout = isAdvanced ? layoutCombo.selectedIndex : 0;
                if (!isAdvanced || nextLayout === 0) {
                    return {
                        layout: 0,
                        lineGap: 0,
                        columnGap: 0,
                        advanced: isAdvanced,
                        excludeInvisibles: false,
                        autoSizeDisabled: false,
                        mainGridIndex: -1,
                    };
                }
                const lg = lineGap.numberValue;
                const cg = columnGap.numberValue;
                const idx = hasMainGrid.selected ? mainGridIndex.numberValue : -1;
                if (!Number.isFinite(lg) || !Number.isFinite(cg) || (hasMainGrid.selected && (!Number.isInteger(idx) || idx < 0))) {
                    return null;
                }
                return {
                    layout: nextLayout,
                    lineGap: lg,
                    columnGap: cg,
                    advanced: true,
                    excludeInvisibles: excludeInvisibles.selected,
                    autoSizeDisabled: autoSizeDisabled.selected,
                    mainGridIndex: idx,
                };
            },
        },
    };
}

export function buildInlineLoaderPanel(options: {
    selectedNode: ProjectSnapshotDisplayNode;
    editable: boolean;
    lineWidth: number;
    eventOwner: object;
    onCommit: () => void;
    onOpenDetails?: () => void;
    quickPresets?: ProjectQuickPresets;
}): InlinePanelBuildResult<InlineLoaderEditorFields> {
    const { selectedNode, editable, lineWidth, eventOwner, onCommit, onOpenDetails, quickPresets } = options;
    const current = selectedNode.loaderProperties!;
    const panel = fgui.UIPackage.createObject("Builder", "LoaderPropsPanel").asCom;
    panel.name = "commandLoaderPanel";
    panel.setSize(lineWidth, panel.height);

    const url = configureInlineTextInput(panel, "url", current.url, editable, eventOwner, onCommit);
    const clearOnPublish = panel.getChild("clearOnPublish").asButton;
    clearOnPublish.selected = current.clearOnPublish;
    clearOnPublish.touchable = editable;
    clearOnPublish.grayed = !editable;
    const autoSize = panel.getChild("autoSize").asButton;
    autoSize.selected = current.autoSize;
    autoSize.touchable = editable;
    autoSize.grayed = !editable;
    const fill = panel.getChild("fill").asComboBox;
    fill.items = [...LOADER_FILL_TYPE_LABELS];
    fill.values = [...LOADER_FILL_TYPE_VALUES];
    fill.selectedIndex = Math.max(0, Math.min(5, current.fill));
    fill.touchable = editable;
    fill.grayed = !editable;
    const shrinkOnly = panel.getChild("shrinkOnly").asButton;
    shrinkOnly.selected = current.shrinkOnly;
    shrinkOnly.touchable = editable;
    shrinkOnly.grayed = !editable;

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

    const frame = configureInlineNumeric(panel, "frame", current.frame, editable, eventOwner, onCommit, { integer: true, min: 0 });
    const playing = panel.getChild("playing").asButton;
    playing.selected = current.playing;
    playing.touchable = editable;
    playing.grayed = !editable;

    const disposers: Array<() => void> = [];
    let colorValue = /^#[0-9a-f]{6}(?:[0-9a-f]{2})?$/i.test(current.color) ? current.color : "#ffffff";
    const colorControl = panel.getChild("color");
    colorControl.touchable = editable;
    colorControl.grayed = !editable;
    if (editable) {
        disposers.push(bindColorInputWithPreset(colorControl, {
            eventOwner,
            getColor: () => colorValue,
            setColor: (next) => { colorValue = next; },
            ariaLabel: "装载器颜色",
            presets: quickPresets?.colors,
            onCommit: () => onCommit(),
            tooltipsPrefix: "装载器颜色",
        }));
    } else {
        const swatch = colorControl.asCom.getChild("n1")?.asGraph;
        if (swatch) swatch.fillColor = fairyGuiColorToRgbHex(colorValue, "#ffffff");
    }

    const fillMethod = panel.getChild("fillMethod").asComboBox;
    fillMethod.items = ["无", "水平", "垂直", "90° 扇形", "180° 扇形", "360° 扇形"];
    fillMethod.values = ["0", "1", "2", "3", "4", "5"];
    fillMethod.selectedIndex = Math.max(0, Math.min(5, current.fillMethod));
    fillMethod.touchable = editable;
    fillMethod.grayed = !editable;
    const fillOrigin = panel.getChild("fillOrigin").asComboBox;
    const fillClockwise = panel.getChild("fillClockwise").asButton;
    fillClockwise.selected = current.fillClockwise;
    const fillAmount = configureInlineNumeric(
        panel,
        "fillAmount",
        current.fillMethod === 0 ? 100 : Math.round(current.fillAmount * 1000) / 10,
        editable && current.fillMethod > 0,
        eventOwner,
        onCommit,
        { min: 0, max: 100 },
    );
    syncFillControls(fillMethod, fillOrigin, fillClockwise, fillAmount, editable, current.fillOrigin);
    if (onOpenDetails) {
        const advancedBtn = createInspectorButton(panel, "loaderOpenDetails", "高级…", 152, 263, 88);
        advancedBtn.setSize(88, 20);
        advancedBtn.tooltips = "编辑自动调整大小、错误标志与十六进制颜色";
        setActionEnabled(advancedBtn, editable);
        if (editable) advancedBtn.onClick(eventOwner, onOpenDetails);
    }

    if (editable) {
        for (const control of [clearOnPublish, autoSize, fill, shrinkOnly, playing, fillOrigin, fillClockwise]) {
            control.on(fgui.Events.STATE_CHANGED, eventOwner, onCommit);
        }
        alignCtrl.on(fgui.Events.STATE_CHANGED, eventOwner, onCommit);
        vAlignCtrl.on(fgui.Events.STATE_CHANGED, eventOwner, onCommit);
        fillMethod.on(fgui.Events.STATE_CHANGED, eventOwner, () => {
            syncFillControls(fillMethod, fillOrigin, fillClockwise, fillAmount, editable);
            onCommit();
        });
    }

    return {
        panel,
        disposers,
        editor: {
            read: (latest) => {
                const frameVal = frame.numberValue;
                const amountVal = fillAmount.numberValue;
                if (!Number.isInteger(frameVal) || frameVal < 0) return null;
                const method = fillMethod.selectedIndex;
                return {
                    ...latest,
                    url: url.trimmedText,
                    clearOnPublish: clearOnPublish.selected,
                    autoSize: autoSize.selected,
                    fill: fill.selectedIndex,
                    shrinkOnly: shrinkOnly.selected,
                    align: alignCtrl.selectedIndex,
                    vAlign: vAlignCtrl.selectedIndex,
                    frame: frameVal,
                    playing: playing.selected,
                    color: colorValue,
                    fillMethod: method,
                    fillOrigin: method === 0 ? 0 : fillOrigin.selectedIndex,
                    fillClockwise: method === 0 || fillClockwise.selected,
                    fillAmount: method === 0 ? 1 : (Number.isFinite(amountVal) ? Math.max(0, Math.min(100, amountVal)) / 100 : latest.fillAmount),
                };
            },
        },
    };
}

export interface MarginAndSoftnessValues {
    margin: { top: number; bottom: number; left: number; right: number };
    clipSoftness: { x: number; y: number };
}

export interface ScrollEditableValues {
    scrollBarDisplay: number;
    scrollBarFlags: number;
    scrollBarMargin: { top: number; bottom: number; left: number; right: number };
    vtScrollBarRes: string;
    hzScrollBarRes: string;
    headerRes: string;
    footerRes: string;
}

export interface NativeInspectorPopupHandle {
    popup: fgui.GComponent;
    close(commit?: boolean): void;
}

const SCROLL_FLAG_CONTROLS = [
    ["scrollBarOnLeft", 1],
    ["scrollSnapping", 2],
    ["scrollBarInDemand", 4],
    ["scrollPageMode", 8],
    ["inertiaDisabled", 256],
    ["maskDisabled", 512],
    ["floating", 1024],
    ["dontClipMargin", 2048],
] as const;

function formatMarginSummary(margin: { top: number; bottom: number; left: number; right: number }): string {
    return `${margin.top},${margin.bottom},${margin.left},${margin.right}`;
}

function clampPopupInsideRoot(popup: fgui.GComponent): void {
    const maxX = Math.max(4, fgui.GRoot.inst.width - popup.width - 4);
    const maxY = Math.max(4, fgui.GRoot.inst.height - popup.height - 4);
    popup.setXY(
        Math.max(4, Math.min(Math.round(popup.x), maxX)),
        Math.max(4, Math.min(Math.round(popup.y), maxY)),
    );
}

export function openNativeMarginPropsPopup(options: {
    anchor: fgui.GObject;
    eventOwner: object;
    initial: MarginAndSoftnessValues;
    onDraftChange?: (next: MarginAndSoftnessValues) => void;
    onCommit?: (next: MarginAndSoftnessValues) => void;
    onClose?: () => void;
}): NativeInspectorPopupHandle {
    const popup = fgui.UIPackage.createObject("Builder", "MarginPropsPanel").asCom;
    popup.name = "desktopMarginPropsPopup";

    const readCurrent = (): MarginAndSoftnessValues => {
        const readInt = (input: EditorNumericInput, fallback: number, min?: number): number => {
            const raw = Number(input.text.trim());
            const num = Number.isFinite(raw) ? Math.trunc(raw) : fallback;
            return min !== undefined ? Math.max(min, num) : num;
        };
        return {
            margin: {
                top: readInt(topInput, options.initial.margin.top),
                bottom: readInt(bottomInput, options.initial.margin.bottom),
                left: readInt(leftInput, options.initial.margin.left),
                right: readInt(rightInput, options.initial.margin.right),
            },
            clipSoftness: {
                x: readInt(softXInput, options.initial.clipSoftness.x, 0),
                y: readInt(softYInput, options.initial.clipSoftness.y, 0),
            },
        };
    };

    const notifyDraft = (): void => {
        options.onDraftChange?.(readCurrent());
    };

    const topInput = configureInlineNumeric(popup, "marginTop", options.initial.margin.top, true, options.eventOwner, notifyDraft, { integer: true });
    const bottomInput = configureInlineNumeric(popup, "marginBottom", options.initial.margin.bottom, true, options.eventOwner, notifyDraft, { integer: true });
    const leftInput = configureInlineNumeric(popup, "marginLeft", options.initial.margin.left, true, options.eventOwner, notifyDraft, { integer: true });
    const rightInput = configureInlineNumeric(popup, "marginRight", options.initial.margin.right, true, options.eventOwner, notifyDraft, { integer: true });
    const softXInput = configureInlineNumeric(popup, "clipSoftnessX", options.initial.clipSoftness.x, true, options.eventOwner, notifyDraft, { integer: true, min: 0 });
    const softYInput = configureInlineNumeric(popup, "clipSoftnessY", options.initial.clipSoftness.y, true, options.eventOwner, notifyDraft, { integer: true, min: 0 });

    const changedFromInitial = (next: MarginAndSoftnessValues): boolean => (
        next.margin.top !== options.initial.margin.top
        || next.margin.bottom !== options.initial.margin.bottom
        || next.margin.left !== options.initial.margin.left
        || next.margin.right !== options.initial.margin.right
        || next.clipSoftness.x !== options.initial.clipSoftness.x
        || next.clipSoftness.y !== options.initial.clipSoftness.y
    );

    let settled = false;
    let shouldCommit = true;
    const finalize = (commit: boolean): void => {
        if (settled) return;
        settled = true;
        popup.displayObject?.off?.(Laya.Event.UNDISPLAY, options.eventOwner, onUndisplay);
        const result = commit ? readCurrent() : null;
        if (popup.parent) fgui.GRoot.inst.hidePopup(popup);
        disposeGObject(popup);
        options.onClose?.();
        if (result && changedFromInitial(result)) options.onCommit?.(result);
    };
    const onUndisplay = (): void => {
        finalize(shouldCommit);
    };
    popup.displayObject?.once?.(Laya.Event.UNDISPLAY, options.eventOwner, onUndisplay);

    fgui.GRoot.inst.showPopup(popup, options.anchor);
    clampPopupInsideRoot(popup);

    return {
        popup,
        close(commit = false): void {
            shouldCommit = commit;
            finalize(commit);
        },
    };
}

export function openNativeScrollPropsPopup(options: {
    anchor: fgui.GObject;
    eventOwner: object;
    initial: ScrollEditableValues;
    onOpenGlobalSettings?: () => void;
    onCommit?: (next: ScrollEditableValues) => void;
    onClose?: () => void;
}): NativeInspectorPopupHandle {
    const popup = fgui.UIPackage.createObject("Builder", "ScrollPropsPanel").asCom;
    popup.name = "desktopScrollPropsPopup";

    const displayCombo = popup.getChild("scrollBarDisplay").asComboBox;
    displayCombo.items = ["默认", "可见", "自动", "隐藏"];
    displayCombo.values = ["0", "1", "2", "3"];
    displayCombo.selectedIndex = Math.max(0, Math.min(3, options.initial.scrollBarDisplay));

    const bounceCombo = popup.getChild("scrollBounceBackEffect").asComboBox;
    bounceCombo.items = ["默认", "开启", "关闭"];
    bounceCombo.values = ["0", "1", "2"];
    bounceCombo.selectedIndex = options.initial.scrollBarFlags & 64
        ? 1
        : options.initial.scrollBarFlags & 128
            ? 2
            : 0;

    const touchCombo = popup.getChild("scrollTouchEffect").asComboBox;
    touchCombo.items = ["默认", "开启", "关闭"];
    touchCombo.values = ["0", "1", "2"];
    touchCombo.selectedIndex = options.initial.scrollBarFlags & 16
        ? 1
        : options.initial.scrollBarFlags & 32
            ? 2
            : 0;

    const noop = (): void => undefined;
    const vtResInput = configureInlineTextInput(popup, "vtScrollBarRes", options.initial.vtScrollBarRes, true, options.eventOwner, noop);
    const hzResInput = configureInlineTextInput(popup, "hzScrollBarRes", options.initial.hzScrollBarRes, true, options.eventOwner, noop);
    const headerResInput = configureInlineTextInput(popup, "headerRes", options.initial.headerRes, true, options.eventOwner, noop);
    const footerResInput = configureInlineTextInput(popup, "footerRes", options.initial.footerRes, true, options.eventOwner, noop);
    const marginTopInput = configureInlineNumeric(popup, "scrollBarMarginTop", options.initial.scrollBarMargin.top, true, options.eventOwner, noop, { integer: true, min: 0 });
    const marginBottomInput = configureInlineNumeric(popup, "scrollBarMarginBottom", options.initial.scrollBarMargin.bottom, true, options.eventOwner, noop, { integer: true, min: 0 });
    const marginLeftInput = configureInlineNumeric(popup, "scrollBarMarginLeft", options.initial.scrollBarMargin.left, true, options.eventOwner, noop, { integer: true, min: 0 });
    const marginRightInput = configureInlineNumeric(popup, "scrollBarMarginRight", options.initial.scrollBarMargin.right, true, options.eventOwner, noop, { integer: true, min: 0 });

    for (const [name, bit] of SCROLL_FLAG_CONTROLS) {
        const checkbox = popup.getChild(name)?.asButton;
        if (checkbox) checkbox.selected = Boolean(options.initial.scrollBarFlags & bit);
    }

    const readCurrent = (): ScrollEditableValues => {
        const readMargin = (input: EditorNumericInput, fallback: number): number => {
            const raw = Number(input.text.trim());
            return Number.isFinite(raw) ? Math.max(0, Math.trunc(raw)) : fallback;
        };
        let flags = 0;
        for (const [name, bit] of SCROLL_FLAG_CONTROLS) {
            if (popup.getChild(name)?.asButton.selected) flags |= bit;
        }
        if (touchCombo.selectedIndex === 1) flags |= 16;
        if (touchCombo.selectedIndex === 2) flags |= 32;
        if (bounceCombo.selectedIndex === 1) flags |= 64;
        if (bounceCombo.selectedIndex === 2) flags |= 128;
        return {
            scrollBarDisplay: Math.max(0, Math.min(3, displayCombo.selectedIndex)),
            scrollBarFlags: flags,
            scrollBarMargin: {
                top: readMargin(marginTopInput, options.initial.scrollBarMargin.top),
                bottom: readMargin(marginBottomInput, options.initial.scrollBarMargin.bottom),
                left: readMargin(marginLeftInput, options.initial.scrollBarMargin.left),
                right: readMargin(marginRightInput, options.initial.scrollBarMargin.right),
            },
            vtScrollBarRes: vtResInput.trimmedText,
            hzScrollBarRes: hzResInput.trimmedText,
            headerRes: headerResInput.trimmedText,
            footerRes: footerResInput.trimmedText,
        };
    };

    const changedFromInitial = (next: ScrollEditableValues): boolean => (
        next.scrollBarDisplay !== options.initial.scrollBarDisplay
        || next.scrollBarFlags !== options.initial.scrollBarFlags
        || next.scrollBarMargin.top !== options.initial.scrollBarMargin.top
        || next.scrollBarMargin.bottom !== options.initial.scrollBarMargin.bottom
        || next.scrollBarMargin.left !== options.initial.scrollBarMargin.left
        || next.scrollBarMargin.right !== options.initial.scrollBarMargin.right
        || next.vtScrollBarRes !== options.initial.vtScrollBarRes
        || next.hzScrollBarRes !== options.initial.hzScrollBarRes
        || next.headerRes !== options.initial.headerRes
        || next.footerRes !== options.initial.footerRes
    );

    let settled = false;
    let shouldCommit = true;
    const finalize = (commit: boolean): void => {
        if (settled) return;
        settled = true;
        popup.displayObject?.off?.(Laya.Event.UNDISPLAY, options.eventOwner, onUndisplay);
        const result = commit ? readCurrent() : null;
        if (popup.parent) fgui.GRoot.inst.hidePopup(popup);
        disposeGObject(popup);
        options.onClose?.();
        if (result && changedFromInitial(result)) options.onCommit?.(result);
    };
    const onUndisplay = (): void => {
        finalize(shouldCommit);
    };

    const globalSettingsBtn = popup.getChild("globalSettings")?.asButton;
    if (globalSettingsBtn) {
        setActionEnabled(globalSettingsBtn, Boolean(options.onOpenGlobalSettings));
        globalSettingsBtn.tooltips = "打开项目属性中的默认滚动条全局设置";
        if (options.onOpenGlobalSettings) {
            const onGlobalClick = (): void => {
                shouldCommit = true;
                finalize(true);
                options.onOpenGlobalSettings?.();
            };
            globalSettingsBtn.onClick(options.eventOwner, onGlobalClick);
        }
    }

    popup.displayObject?.once?.(Laya.Event.UNDISPLAY, options.eventOwner, onUndisplay);
    fgui.GRoot.inst.showPopup(popup, options.anchor);
    clampPopupInsideRoot(popup);

    return {
        popup,
        close(commit = false): void {
            shouldCommit = commit;
            finalize(commit);
        },
    };
}

export interface ListLayoutOptionValues {
    autoResizeItem: boolean;
    foldInvisibleItems: boolean;
    scrollItemToViewOnClick: boolean;
}

export interface TreeSettingsValues {
    indent: number;
    clickToExpand: number;
}

export function openNativeListLayoutPropsPopup(options: {
    anchor: fgui.GObject;
    eventOwner: object;
    initial: ListLayoutOptionValues;
    onCommit?: (next: ListLayoutOptionValues) => void;
    onClose?: () => void;
}): NativeInspectorPopupHandle {
    const popup = fgui.UIPackage.createObject("Builder", "ListLayoutPropsPanel").asCom;
    popup.name = "desktopListLayoutPropsPopup";

    const autoResizeItem = popup.getChild("autoResizeItem").asButton;
    const foldInvisibleItems = popup.getChild("foldInvisibleItems").asButton;
    const scrollItemToViewOnClick = popup.getChild("scrollItemToViewOnClick").asButton;
    autoResizeItem.selected = options.initial.autoResizeItem;
    foldInvisibleItems.selected = options.initial.foldInvisibleItems;
    scrollItemToViewOnClick.selected = options.initial.scrollItemToViewOnClick;

    const readCurrent = (): ListLayoutOptionValues => ({
        autoResizeItem: autoResizeItem.selected,
        foldInvisibleItems: foldInvisibleItems.selected,
        scrollItemToViewOnClick: scrollItemToViewOnClick.selected,
    });

    const changedFromInitial = (next: ListLayoutOptionValues): boolean => (
        next.autoResizeItem !== options.initial.autoResizeItem
        || next.foldInvisibleItems !== options.initial.foldInvisibleItems
        || next.scrollItemToViewOnClick !== options.initial.scrollItemToViewOnClick
    );

    let settled = false;
    let shouldCommit = true;
    const finalize = (commit: boolean): void => {
        if (settled) return;
        settled = true;
        popup.displayObject?.off?.(Laya.Event.UNDISPLAY, options.eventOwner, onUndisplay);
        const result = commit ? readCurrent() : null;
        if (popup.parent) fgui.GRoot.inst.hidePopup(popup);
        disposeGObject(popup);
        options.onClose?.();
        if (result && changedFromInitial(result)) options.onCommit?.(result);
    };
    const onUndisplay = (): void => {
        finalize(shouldCommit);
    };

    popup.displayObject?.once?.(Laya.Event.UNDISPLAY, options.eventOwner, onUndisplay);
    fgui.GRoot.inst.showPopup(popup, options.anchor);
    clampPopupInsideRoot(popup);

    return {
        popup,
        close(commit = false): void {
            shouldCommit = commit;
            finalize(commit);
        },
    };
}

export function openNativeTreeSettingsPopup(options: {
    anchor: fgui.GObject;
    eventOwner: object;
    initial: TreeSettingsValues;
    onCommit?: (next: TreeSettingsValues) => void;
    onClose?: () => void;
}): NativeInspectorPopupHandle {
    const popup = fgui.UIPackage.createObject("Builder", "TreeSettingsPanel").asCom;
    popup.name = "desktopTreeSettingsPopup";

    const noop = (): void => undefined;
    const indentInput = configureInlineNumeric(
        popup,
        "indent",
        options.initial.indent,
        true,
        options.eventOwner,
        noop,
        { integer: true, min: 0 },
    );
    const clickToExpand = popup.getChild("clickToExpand").asComboBox;
    clickToExpand.items = ["否", "单击", "双击"];
    clickToExpand.values = ["0", "1", "2"];
    clickToExpand.selectedIndex = Math.max(0, Math.min(2, options.initial.clickToExpand));

    const readCurrent = (): TreeSettingsValues => {
        const rawIndent = Number(indentInput.text.trim());
        const indent = Number.isFinite(rawIndent) ? Math.max(0, Math.trunc(rawIndent)) : options.initial.indent;
        return {
            indent,
            clickToExpand: Math.max(0, Math.min(2, clickToExpand.selectedIndex)),
        };
    };

    const changedFromInitial = (next: TreeSettingsValues): boolean => (
        next.indent !== options.initial.indent
        || next.clickToExpand !== options.initial.clickToExpand
    );

    let settled = false;
    let shouldCommit = true;
    const finalize = (commit: boolean): void => {
        if (settled) return;
        settled = true;
        popup.displayObject?.off?.(Laya.Event.UNDISPLAY, options.eventOwner, onUndisplay);
        const result = commit ? readCurrent() : null;
        if (popup.parent) fgui.GRoot.inst.hidePopup(popup);
        disposeGObject(popup);
        options.onClose?.();
        if (result && changedFromInitial(result)) options.onCommit?.(result);
    };
    const onUndisplay = (): void => {
        finalize(shouldCommit);
    };

    popup.displayObject?.once?.(Laya.Event.UNDISPLAY, options.eventOwner, onUndisplay);
    fgui.GRoot.inst.showPopup(popup, options.anchor);
    clampPopupInsideRoot(popup);

    return {
        popup,
        close(commit = false): void {
            shouldCommit = commit;
            finalize(commit);
        },
    };
}

export interface NativeInputPropsValues {
    maxLength: number;
    password: boolean;
    restrict: string;
    keyboardType: number;
    promptText: string;
}

export function openNativeInputPropsPopup(options: {
    anchor: fgui.GObject;
    eventOwner: object;
    initial: NativeInputPropsValues;
    onCommit?: (next: NativeInputPropsValues) => void;
    onClose?: () => void;
}): NativeInspectorPopupHandle {
    const popup = fgui.UIPackage.createObject("Builder", "InputPropsPanel").asCom;
    popup.name = "desktopInputPropsPopup";

    const noop = (): void => undefined;
    const maxLengthInput = configureInlineNumeric(
        popup,
        "maxLength",
        options.initial.maxLength,
        true,
        options.eventOwner,
        noop,
        { integer: true, min: 0 },
    );
    const passwordCheck = popup.getChild("password").asButton;
    passwordCheck.selected = options.initial.password;
    const restrictInput = configureInlineTextInput(
        popup,
        "restrict",
        options.initial.restrict,
        true,
        options.eventOwner,
        noop,
    );
    const keyboardType = popup.getChild("keyboardType").asComboBox;
    keyboardType.items = ["默认", "ASCII", "数字与符号", "URL", "数字键盘", "电话", "邮箱"];
    keyboardType.values = ["0", "1", "2", "3", "4", "5", "6"];
    keyboardType.selectedIndex = Math.max(0, Math.min(6, options.initial.keyboardType));
    const promptTextInput = configureInlineTextInput(
        popup,
        "promptText",
        options.initial.promptText,
        true,
        options.eventOwner,
        noop,
    );

    const readCurrent = (): NativeInputPropsValues => {
        const rawMax = Number(maxLengthInput.text.trim());
        const maxLength = Number.isFinite(rawMax) ? Math.max(0, Math.trunc(rawMax)) : options.initial.maxLength;
        return {
            maxLength,
            password: passwordCheck.selected,
            restrict: restrictInput.text,
            keyboardType: Math.max(0, Math.min(6, keyboardType.selectedIndex)),
            promptText: promptTextInput.text,
        };
    };

    const changedFromInitial = (next: NativeInputPropsValues): boolean => (
        next.maxLength !== options.initial.maxLength
        || next.password !== options.initial.password
        || next.restrict !== options.initial.restrict
        || next.keyboardType !== options.initial.keyboardType
        || next.promptText !== options.initial.promptText
    );

    let settled = false;
    let shouldCommit = true;
    const finalize = (commit: boolean): void => {
        if (settled) return;
        settled = true;
        popup.displayObject?.off?.(Laya.Event.UNDISPLAY, options.eventOwner, onUndisplay);
        const result = commit ? readCurrent() : null;
        if (popup.parent) fgui.GRoot.inst.hidePopup(popup);
        disposeGObject(popup);
        options.onClose?.();
        if (result && changedFromInitial(result)) options.onCommit?.(result);
    };
    const onUndisplay = (): void => {
        finalize(shouldCommit);
    };

    popup.displayObject?.once?.(Laya.Event.UNDISPLAY, options.eventOwner, onUndisplay);
    fgui.GRoot.inst.showPopup(popup, options.anchor);
    clampPopupInsideRoot(popup);

    return {
        popup,
        close(commit = false): void {
            shouldCommit = commit;
            finalize(commit);
        },
    };
}

let inMemoryFilterClipboard: [number, number, number, number] | null = null;

export function openNativeFilterPropsPopup(options: {
    anchor: fgui.GObject;
    eventOwner: object;
    initial: [number, number, number, number];
    onCommit?: (next: [number, number, number, number]) => void;
    onClose?: () => void;
}): NativeInspectorPopupHandle {
    const popup = fgui.UIPackage.createObject("Builder", "FilterPropsPanel").asCom;
    popup.name = "desktopFilterPropsPopup";

    const noop = (): void => undefined;
    const fieldNames = ["brightness", "contrast", "saturation", "hue"] as const;
    const inputs = fieldNames.map((name, index) => configureInlineNumeric(
        popup,
        name,
        options.initial[index],
        true,
        options.eventOwner,
        noop,
        { min: -1, max: 1, step: 0.01 },
    ));

    const readCurrent = (): [number, number, number, number] => {
        const values = inputs.map((input, index) => {
            const raw = Number(input.text.trim());
            return Number.isFinite(raw) ? Math.max(-1, Math.min(1, raw)) : options.initial[index];
        });
        return [values[0], values[1], values[2], values[3]];
    };
    const setValues = (values: [number, number, number, number]): void => {
        for (let index = 0; index < 4; index += 1) {
            inputs[index].text = String(values[index]);
        }
    };

    popup.getChild("reset")?.asButton?.onClick(options.eventOwner, () => setValues([0, 0, 0, 0]));
    popup.getChild("copy")?.asButton?.onClick(options.eventOwner, () => {
        const currentValues = readCurrent();
        inMemoryFilterClipboard = [...currentValues];
        void navigator?.clipboard?.writeText?.(currentValues.join(",")).catch(() => undefined);
    });
    popup.getChild("paste")?.asButton?.onClick(options.eventOwner, () => {
        const applyText = (text: string): boolean => {
            const parsed = text.split(",").map((part) => Number(part.trim()));
            if (parsed.length === 4 && parsed.every(Number.isFinite)) {
                setValues([
                    Math.max(-1, Math.min(1, parsed[0])),
                    Math.max(-1, Math.min(1, parsed[1])),
                    Math.max(-1, Math.min(1, parsed[2])),
                    Math.max(-1, Math.min(1, parsed[3])),
                ]);
                return true;
            }
            return false;
        };
        if (navigator?.clipboard?.readText) {
            void navigator.clipboard.readText().then(
                (text) => {
                    if (!applyText(text) && inMemoryFilterClipboard) setValues(inMemoryFilterClipboard);
                },
                () => {
                    if (inMemoryFilterClipboard) setValues(inMemoryFilterClipboard);
                },
            );
            return;
        }
        if (inMemoryFilterClipboard) setValues(inMemoryFilterClipboard);
    });

    const changedFromInitial = (next: [number, number, number, number]): boolean => (
        next[0] !== options.initial[0]
        || next[1] !== options.initial[1]
        || next[2] !== options.initial[2]
        || next[3] !== options.initial[3]
    );

    let settled = false;
    let shouldCommit = true;
    const finalize = (commit: boolean): void => {
        if (settled) return;
        settled = true;
        popup.displayObject?.off?.(Laya.Event.UNDISPLAY, options.eventOwner, onUndisplay);
        const result = commit ? readCurrent() : null;
        if (popup.parent) fgui.GRoot.inst.hidePopup(popup);
        disposeGObject(popup);
        options.onClose?.();
        if (result && changedFromInitial(result)) options.onCommit?.(result);
    };
    const onUndisplay = (): void => {
        finalize(shouldCommit);
    };

    popup.displayObject?.once?.(Laya.Event.UNDISPLAY, options.eventOwner, onUndisplay);
    fgui.GRoot.inst.showPopup(popup, options.anchor);
    clampPopupInsideRoot(popup);

    return {
        popup,
        close(commit = false): void {
            shouldCommit = commit;
            finalize(commit);
        },
    };
}

const GEAR_EASE_FAMILIES = [
    "Linear", "Sine", "Quad", "Cubic", "Quart", "Quint", "Expo", "Circ", "Elastic", "Back", "Bounce", "Custom",
] as const;

const GEAR_EASE_INOUT_OPTIONS = ["In", "Out", "InOut"] as const;

function decomposeGearEaseType(easeType: number): { familyIndex: number; inOutIndex: number } {
    if (easeType <= 0) return { familyIndex: 0, inOutIndex: 1 };
    if (easeType >= 31) return { familyIndex: GEAR_EASE_FAMILIES.length - 1, inOutIndex: 1 };
    const zeroBased = easeType - 1;
    const familyIndex = Math.min(10, Math.floor(zeroBased / 3) + 1);
    const inOutIndex = zeroBased % 3;
    return { familyIndex, inOutIndex };
}

function composeGearEaseType(familyIndex: number, inOutIndex: number): number {
    if (familyIndex <= 0) return 0;
    if (familyIndex >= GEAR_EASE_FAMILIES.length - 1) return 31;
    return (familyIndex - 1) * 3 + 1 + Math.max(0, Math.min(2, inOutIndex));
}

export interface GearTweenSettingsValues {
    tweenDuration: number;
    tweenDelay: number;
    easeType: number;
}

export function openNativeGearSettingsPopup(options: {
    anchor: fgui.GObject;
    eventOwner: object;
    initial: GearTweenSettingsValues;
    onOpenCustomCurve?: () => void;
    onCommit?: (next: GearTweenSettingsValues) => void;
    onClose?: () => void;
}): NativeInspectorPopupHandle {
    const popup = fgui.UIPackage.createObject("Builder", "GearSettingsPanel").asCom;
    popup.name = "desktopGearSettingsPopup";

    const noop = (): void => undefined;
    const durationInput = configureInlineNumeric(
        popup,
        "duration",
        options.initial.tweenDuration,
        true,
        options.eventOwner,
        noop,
        { min: 0, step: 0.1 },
    );
    const delayInput = configureInlineNumeric(
        popup,
        "delay",
        options.initial.tweenDelay,
        true,
        options.eventOwner,
        noop,
        { min: 0, step: 0.1 },
    );
    const easeCombo = popup.getChild("easeType").asComboBox;
    easeCombo.items = [...GEAR_EASE_FAMILIES];
    easeCombo.values = GEAR_EASE_FAMILIES.map((_, idx) => String(idx));
    const inOutCombo = popup.getChild("easeInOutType").asComboBox;
    inOutCombo.items = [...GEAR_EASE_INOUT_OPTIONS];
    inOutCombo.values = ["0", "1", "2"];
    const curveEditBtn = popup.getChild("curveEdit")?.asButton;

    const decomposed = decomposeGearEaseType(options.initial.easeType);
    easeCombo.selectedIndex = decomposed.familyIndex;
    inOutCombo.selectedIndex = decomposed.inOutIndex;

    const syncEaseControls = (): void => {
        const idx = easeCombo.selectedIndex;
        const isLinear = idx <= 0;
        const isCustom = idx >= GEAR_EASE_FAMILIES.length - 1;
        inOutCombo.visible = !isLinear && !isCustom;
        if (curveEditBtn) {
            curveEditBtn.visible = isCustom;
            setActionEnabled(curveEditBtn, Boolean(options.onOpenCustomCurve));
        }
    };
    syncEaseControls();
    easeCombo.on(fgui.Events.STATE_CHANGED, options.eventOwner, syncEaseControls);

    const readCurrent = (): GearTweenSettingsValues => {
        const rawDuration = Number(durationInput.text.trim());
        const rawDelay = Number(delayInput.text.trim());
        return {
            tweenDuration: Number.isFinite(rawDuration) ? Math.max(0, rawDuration) : options.initial.tweenDuration,
            tweenDelay: Number.isFinite(rawDelay) ? Math.max(0, rawDelay) : options.initial.tweenDelay,
            easeType: composeGearEaseType(easeCombo.selectedIndex, inOutCombo.selectedIndex),
        };
    };

    const changedFromInitial = (next: GearTweenSettingsValues): boolean => (
        next.tweenDuration !== options.initial.tweenDuration
        || next.tweenDelay !== options.initial.tweenDelay
        || next.easeType !== options.initial.easeType
    );

    let settled = false;
    let shouldCommit = true;
    const finalize = (commit: boolean): void => {
        if (settled) return;
        settled = true;
        popup.displayObject?.off?.(Laya.Event.UNDISPLAY, options.eventOwner, onUndisplay);
        const result = commit ? readCurrent() : null;
        if (popup.parent) fgui.GRoot.inst.hidePopup(popup);
        disposeGObject(popup);
        options.onClose?.();
        if (result && changedFromInitial(result)) options.onCommit?.(result);
    };
    const onUndisplay = (): void => {
        finalize(shouldCommit);
    };

    if (curveEditBtn && options.onOpenCustomCurve) {
        curveEditBtn.onClick(options.eventOwner, () => {
            shouldCommit = true;
            finalize(true);
            options.onOpenCustomCurve?.();
        });
    }

    popup.displayObject?.once?.(Laya.Event.UNDISPLAY, options.eventOwner, onUndisplay);
    fgui.GRoot.inst.showPopup(popup, options.anchor);
    clampPopupInsideRoot(popup);

    return {
        popup,
        close(commit = false): void {
            shouldCommit = commit;
            finalize(commit);
        },
    };
}

export function configureChildObjectInput(
    control: fgui.GComponent,
    options: {
        value: ObjectPickCandidate | null;
        editable: boolean;
        hideClear?: boolean;
        tooltips?: string;
        clearTooltips?: string;
        eventOwner: object;
        onPick?: () => void;
        onClear?: () => void;
    },
): () => void {
    control.visible = true;
    control.touchable = options.editable;
    control.grayed = !options.editable;
    const c1 = control.getController("c1");
    const hideClear = control.getController("hideClear");
    const iconLoader = control.getChild("icon")?.asLoader;
    if (iconLoader) {
        iconLoader.fill = fgui.LoaderFillType.Scale;
        iconLoader.shrinkOnly = true;
    }
    if (options.value) {
        if (c1) c1.selectedIndex = 0;
        control.asLabel.title = options.value.name || options.value.id;
        control.asLabel.icon = getDisplayNodeKindIconUrl(options.value.kind);
    } else {
        if (c1) c1.selectedIndex = 1;
        control.asLabel.title = "";
        control.asLabel.icon = "";
    }
    const showClear = Boolean(options.value) && !options.hideClear && options.editable && Boolean(options.onClear);
    if (hideClear) hideClear.selectedIndex = showClear ? 0 : 1;
    control.tooltips = options.tooltips || (
        options.value
            ? `${options.value.name || options.value.id} (${options.value.id})${options.editable ? "（点击从画布或显示列表重新选择）" : ""}`
            : options.editable
                ? "点击进入对象选择模式（从画布或显示列表点选元件）"
                : "(无)"
    );

    const clearBtn = control.getChild("clear")?.asButton;
    if (clearBtn) {
        clearBtn.tooltips = options.clearTooltips || "清除";
        setActionEnabled(clearBtn, showClear);
    }

    const onPickClick = (): void => {
        if (options.editable) options.onPick?.();
    };
    const onClearClick = (event?: Laya.Event): void => {
        event?.stopPropagation?.();
        if (showClear) options.onClear?.();
    };
    if (options.editable && options.onPick) {
        control.onClick(options.eventOwner, onPickClick);
    }
    if (clearBtn && showClear) {
        clearBtn.onClick(options.eventOwner, onClearClick);
    }
    return () => {
        control.offClick(options.eventOwner, onPickClick);
        clearBtn?.offClick(options.eventOwner, onClearClick);
    };
}

export function layoutSelectObjectPanel(panel: fgui.GComponent, lineWidth: number): void {
    const width = Math.max(160, Math.round(lineWidth));
    panel.setSize(width, 98);
    const boxWidth = Math.max(132, Math.min(220, width - 36));
    const boxX = Math.max(12, Math.round((width - boxWidth) / 2));
    const bg = panel.getChild("n7");
    const icon = panel.getChild("icon");
    const title = panel.getChild("title");
    const confirmBtn = panel.getChild("n4");
    const cancelBtn = panel.getChild("n5");
    bg?.setXY(boxX, 12);
    bg?.setSize(boxWidth, 21);
    icon?.setXY(boxX + 3, 15);
    title?.setXY(boxX + 21, 14);
    title?.setSize(Math.max(80, boxWidth - 24), 18);
    confirmBtn?.setXY(Math.max(12, Math.round(width / 2 - 76)), 52);
    cancelBtn?.setXY(Math.max(88, Math.round(width / 2 + 10)), 52);
}

export interface SelectObjectPanelHandle {
    updateCandidate(candidate: ObjectPickCandidate | null, hint?: string): void;
}

export function buildSelectObjectPanel(options: {
    candidate: ObjectPickCandidate | null;
    hint?: string;
    lineWidth: number;
    eventOwner: object;
    onConfirm: () => void;
    onCancel: () => void;
}): InlinePanelBuildResult<SelectObjectPanelHandle> {
    const panel = fgui.UIPackage.createObject("Builder", "SelectObjectPanel").asCom;
    panel.name = "selectObjectPanel";
    layoutSelectObjectPanel(panel, options.lineWidth);

    const icon = panel.getChild("icon")?.asLoader;
    if (icon) {
        icon.fill = fgui.LoaderFillType.Scale;
        icon.shrinkOnly = true;
    }
    const title = panel.getChild("title")?.asTextField;
    const confirmBtn = panel.getChild("n4").asButton;
    const cancelBtn = panel.getChild("n5").asButton;
    confirmBtn.title = "完成";
    cancelBtn.title = "取消";

    const updateCandidate = (candidate: ObjectPickCandidate | null, hint?: string): void => {
        if (candidate) {
            if (icon) icon.url = getDisplayNodeKindIconUrl(candidate.kind);
            if (title) {
                title.text = candidate.name || candidate.id;
                title.color = "#d19036";
            }
            setActionEnabled(confirmBtn, true);
        } else {
            if (icon) icon.url = "";
            if (title) {
                title.text = hint || options.hint || "请在画布或显示列表点选元件";
                title.color = "#959595";
            }
            setActionEnabled(confirmBtn, false);
        }
    };
    updateCandidate(options.candidate, options.hint);

    const onConfirmClick = (): void => options.onConfirm();
    const onCancelClick = (): void => options.onCancel();
    confirmBtn.onClick(options.eventOwner, onConfirmClick);
    cancelBtn.onClick(options.eventOwner, onCancelClick);

    return {
        panel,
        editor: { updateCandidate },
        disposers: [
            () => confirmBtn.offClick(options.eventOwner, onConfirmClick),
            () => cancelBtn.offClick(options.eventOwner, onCancelClick),
        ],
    };
}

export function buildInlineListPanel(options: {
    selectedNode: ProjectSnapshotDisplayNode;
    controllerNames: string[];
    editable: boolean;
    lineWidth: number;
    eventOwner: object;
    onCommit: () => void;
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
    treeEnabled.enabled = false;
    treeEnabled.tooltips = "切换列表/树属于结构变更，请新建对应组件类型。";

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

function getDisplayNodeKindIconUrl(kind: string): string {
    const iconName = (() => {
        switch (kind) {
            case "image": return "icon_image";
            case "movieClip": return "icon_movieclip";
            case "loader":
            case "loader3D": return "icon_loader";
            case "component": return "icon_component";
            case "list":
            case "tree": return "icon_list";
            case "graph": return "icon_graph";
            case "group": return "icon_group";
            case "text": return "icon_text";
            case "richText": return "icon_richtext";
            case "textInput": return "icon_inputtext";
            default: return "icon_component";
        }
    })();
    return fgui.UIPackage.getItemURL("Builder", iconName) || "";
}

export function layoutRelationPropsItemRow(row: fgui.GComponent, lineWidth: number): void {
    const width = Math.max(160, Math.round(lineWidth));
    row.setSize(width, 55);
    const clearBtn = row.getChild("clear");
    const sizeBtn = row.getChild("sizeRelation");
    const centerBtn = row.getChild("centerRelation");
    const targetControl = row.getChild("target");
    const relBtn = row.getChild("relations");
    if (clearBtn) clearBtn.x = Math.max(120, width - 32);
    if (sizeBtn) sizeBtn.x = Math.max(92, width - 60);
    if (centerBtn) centerBtn.x = Math.max(64, width - 88);
    if (targetControl) targetControl.setSize(Math.max(80, width - 68), targetControl.height);
    if (relBtn) relBtn.setSize(Math.max(80, width - 40), 20);
}

export interface NativeRelationTypePopupHandle {
    popup: fgui.GComponent;
    close(commit: boolean): void;
}

export function openNativeRelationTypePopup(options: {
    anchor: fgui.GObject;
    eventOwner: object;
    initialRelations: ReadonlyArray<{ type: number; usePercent: boolean }>;
    componentRoot?: boolean;
    onDraftChange?: (next: Array<{ type: number; usePercent: boolean }>) => void;
    onCommit?: (next: Array<{ type: number; usePercent: boolean }>) => void;
    onClose?: () => void;
}): NativeRelationTypePopupHandle {
    const popup = fgui.UIPackage.createObject(
        "Builder",
        options.componentRoot ? "RelationTypePopup2" : "RelationTypePopup",
    ).asCom;
    popup.name = "desktopRelationTypePopup";

    const draft = new Map<number, boolean>(
        options.initialRelations.map((entry) => [entry.type, entry.usePercent]),
    );
    const readDraft = (): Array<{ type: number; usePercent: boolean }> => (
        RELATION_TYPE_DEFINITIONS
            .filter((def) => draft.has(def.uamType))
            .map((def) => ({ type: def.uamType, usePercent: Boolean(draft.get(def.uamType)) }))
    );

    const syncButtons = (): void => {
        for (const def of RELATION_TYPE_DEFINITIONS) {
            const relationLabel = popup.getChild(def.popupChildName);
            if (!relationLabel) continue;
            const titleButton = relationLabel.asCom.getChild("title").asButton;
            const percentButton = relationLabel.asCom.getChild("percent").asButton;
            const state = draft.get(def.uamType);
            titleButton.selected = state === false;
            percentButton.selected = state === true;
        }
    };

    for (const def of RELATION_TYPE_DEFINITIONS) {
        const relationLabel = popup.getChild(def.popupChildName);
        if (!relationLabel) continue;
        const titleButton = relationLabel.asCom.getChild("title").asButton;
        const percentButton = relationLabel.asCom.getChild("percent").asButton;
        titleButton.onClick(options.eventOwner, () => {
            const nextState = toggleRelationTitleState(draft.get(def.uamType));
            if (nextState === undefined) draft.delete(def.uamType);
            else draft.set(def.uamType, nextState);
            syncButtons();
            options.onDraftChange?.(readDraft());
        });
        percentButton.onClick(options.eventOwner, () => {
            const nextState = toggleRelationPercentState(draft.get(def.uamType));
            if (nextState === undefined) draft.delete(def.uamType);
            else draft.set(def.uamType, nextState);
            syncButtons();
            options.onDraftChange?.(readDraft());
        });
    }

    let settled = false;
    let shouldCommit = true;
    const finalize = (commit: boolean): void => {
        if (settled) return;
        settled = true;
        popup.displayObject?.off?.(Laya.Event.UNDISPLAY, options.eventOwner, onUndisplay);
        const result = commit ? readDraft() : null;
        if (popup.parent) fgui.GRoot.inst.hidePopup(popup);
        disposeGObject(popup);
        options.onClose?.();
        if (result) options.onCommit?.(result);
    };
    const onUndisplay = (): void => {
        finalize(shouldCommit);
    };
    popup.getChild("finish")?.onClick(options.eventOwner, () => {
        shouldCommit = true;
        if (popup.parent) fgui.GRoot.inst.hidePopup(popup);
        else finalize(true);
    });
    popup.displayObject?.once?.(Laya.Event.UNDISPLAY, options.eventOwner, onUndisplay);

    syncButtons();
    fgui.GRoot.inst.showPopup(popup, options.anchor);
    const maxX = Math.max(4, fgui.GRoot.inst.width - popup.width - 4);
    const maxY = Math.max(4, fgui.GRoot.inst.height - popup.height - 4);
    popup.setXY(
        Math.max(4, Math.min(Math.round(popup.x), maxX)),
        Math.max(4, Math.min(Math.round(popup.y), maxY)),
    );

    return {
        popup,
        close(commit: boolean): void {
            shouldCommit = commit;
            finalize(commit);
        },
    };
}

export function buildInlineRelationPanel(options: {
    workingProject: unknown;
    selector: EditorDisplayNodeSelector;
    editable: boolean;
    lineWidth: number;
    eventOwner: object;
    pendingTargetIds?: readonly string[];
    onCommitRelations: (relations: DisplayNodeRelationModel["relations"]) => void;
    onPickObject?: (request: ObjectPickRequest) => void;
    onAddPendingTarget?: (targetId: string) => void;
    onRemovePendingTarget?: (targetId: string) => void;
    onReplacePendingTarget?: (previousTargetId: string, nextTargetId: string) => void;
    onOpenRelationDialog?: () => void;
}): InlinePanelBuildResult<undefined> | null {
    const {
        workingProject,
        selector,
        editable,
        lineWidth,
        eventOwner,
        pendingTargetIds = [],
        onCommitRelations,
        onPickObject,
        onAddPendingTarget,
        onRemovePendingTarget,
        onReplacePendingTarget,
    } = options;
    const model = getDisplayNodeRelationModel(workingProject, selector);
    if (!model) return null;

    const panel = fgui.UIPackage.createObject("Builder", "RelationPropsPanel").asCom;
    panel.name = "commandRelationPanel";
    panel.relations.clearAll();
    const list = panel.getChild("list").asList;
    list.removeChildrenToPool();
    const addBtn = panel.getChild("add").asButton;
    addBtn.relations.clearAll();
    const disposers: Array<() => void> = [];
    let activePopup: NativeRelationTypePopupHandle | null = null;
    let lastRelationPopupClosedAt = 0;

    const closePopups = (commit = false): void => {
        if (activePopup) {
            const current = activePopup;
            activePopup = null;
            current.close(commit);
        }
    };
    disposers.push(() => closePopups(false));

    const targetById = new Map(model.targets.map((target) => [target.id, target]));
    const grouped = new Map<string, Array<{ type: number; usePercent: boolean }>>();
    grouped.set("", []);
    for (const rel of model.relations) {
        const key = rel.targetNodeId || "";
        const existing = grouped.get(key) || [];
        existing.push({ type: rel.type, usePercent: rel.usePercent });
        grouped.set(key, existing);
    }
    for (const pendingId of pendingTargetIds) {
        if (!pendingId || pendingId === selector.displayNodeId || !targetById.has(pendingId) || grouped.has(pendingId)) {
            continue;
        }
        grouped.set(pendingId, []);
    }

    const toggleContainerPair = (pairTypes: readonly number[]): void => {
        if (!editable) return;
        closePopups(false);
        const containerRelations = model.relations.filter((rel) => !rel.targetNodeId);
        const hasAll = pairTypes.every((type) => containerRelations.some((rel) => rel.type === type));
        const nextContainer = hasAll
            ? containerRelations.filter((rel) => !pairTypes.includes(rel.type))
            : [
                ...containerRelations,
                ...pairTypes
                    .filter((type) => !containerRelations.some((rel) => rel.type === type))
                    .map((type) => ({ type, usePercent: false })),
            ];
        onCommitRelations(replaceRelationsForTarget(model.relations, "", nextContainer));
    };

    const removeTarget = (targetId: string): void => {
        if (!editable) return;
        closePopups(false);
        if (targetId) onRemovePendingTarget?.(targetId);
        const next = model.relations.filter((rel) => (rel.targetNodeId || "") !== targetId);
        if (next.length !== model.relations.length) onCommitRelations(next);
    };

    const openPopupForTarget = (
        targetId: string,
        anchor: fgui.GObject,
        initialItems: ReadonlyArray<{ type: number; usePercent: boolean }>,
        summaryTarget?: fgui.GButton | null,
    ): void => {
        if (!editable) return;
        if (Date.now() - lastRelationPopupClosedAt < 120) return;
        closePopups(false);
        const handle = openNativeRelationTypePopup({
            anchor,
            eventOwner,
            initialRelations: initialItems,
            onDraftChange: (draftItems) => {
                if (summaryTarget && !summaryTarget.isDisposed) {
                    setOverflowButtonTitle(summaryTarget, formatRelationSummaryZh(draftItems));
                }
            },
            onCommit: (nextItems) => {
                if (targetId && nextItems.length > 0) {
                    onRemovePendingTarget?.(targetId);
                } else if (targetId && nextItems.length === 0 && initialItems.length > 0) {
                    onRemovePendingTarget?.(targetId);
                } else if (targetId && nextItems.length === 0 && initialItems.length === 0) {
                    return;
                }
                onCommitRelations(replaceRelationsForTarget(model.relations, targetId, nextItems));
            },
            onClose: () => {
                if (activePopup === handle) activePopup = null;
                lastRelationPopupClosedAt = Date.now();
            },
        });
        activePopup = handle;
    };

    for (const [targetId, items] of grouped.entries()) {
        const isContainer = targetId === "";
        const row = list.addItemFromPool().asCom;
        row.name = `inlineRelationRow_${targetId || "container"}`;
        layoutRelationPropsItemRow(row, lineWidth);
        row.getController("c1").selectedIndex = isContainer ? 1 : 0;
        row.getController("valid").selectedIndex = items.length > 0 ? 1 : 0;

        if (!isContainer) {
            const targetControl = row.getChild("target")?.asCom;
            if (targetControl) {
                const targetInfo = targetById.get(targetId);
                disposers.push(configureChildObjectInput(targetControl, {
                    value: targetInfo
                        ? { id: targetInfo.id, name: targetInfo.name, kind: targetInfo.kind }
                        : { id: targetId, name: targetId, kind: "component" },
                    editable,
                    hideClear: true,
                    tooltips: editable
                        ? `目标元件：${targetInfo ? `${targetInfo.name} (${targetInfo.id})` : targetId}（点击从画布或显示列表切换目标）`
                        : `目标元件：${targetInfo ? `${targetInfo.name} (${targetInfo.id})` : targetId}`,
                    eventOwner,
                    onPick: onPickObject
                        ? () => {
                            closePopups(false);
                            const otherUsedTargets = [...grouped.keys()].filter((id) => Boolean(id) && id !== targetId);
                            onPickObject({
                                label: "切换关联目标元件",
                                initialNodeId: targetId,
                                excludeNodeId: selector.displayNodeId,
                                disallowedNodeIds: otherUsedTargets,
                                onConfirm: (pickedNodeId) => {
                                    if (pickedNodeId === targetId) return;
                                    if (items.length > 0) {
                                        onRemovePendingTarget?.(targetId);
                                        onCommitRelations(retargetRelationsRow(model.relations, targetId, pickedNodeId));
                                    } else {
                                        onReplacePendingTarget?.(targetId, pickedNodeId);
                                    }
                                },
                            });
                        }
                        : undefined,
                }));
            }
        } else {
            const sizeBtn = row.getChild("sizeRelation")?.asButton;
            const centerBtn = row.getChild("centerRelation")?.asButton;
            if (sizeBtn) {
                sizeBtn.tooltips = "设置宽高关联（宽→宽, 高→高）";
                setActionEnabled(sizeBtn, editable);
                const onSizeClick = () => toggleContainerPair(CONTAINER_SIZE_RELATION_TYPES);
                if (editable) {
                    sizeBtn.onClick(eventOwner, onSizeClick);
                    disposers.push(() => sizeBtn.offClick(eventOwner, onSizeClick));
                }
            }
            if (centerBtn) {
                centerBtn.tooltips = "设置居中关联（左右居中, 上下居中）";
                setActionEnabled(centerBtn, editable);
                const onCenterClick = () => toggleContainerPair(CONTAINER_CENTER_RELATION_TYPES);
                if (editable) {
                    centerBtn.onClick(eventOwner, onCenterClick);
                    disposers.push(() => centerBtn.offClick(eventOwner, onCenterClick));
                }
            }
        }

        const clearBtn = row.getChild("clear")?.asButton;
        if (clearBtn) {
            clearBtn.tooltips = isContainer ? "清除容器关联" : "移除对此元件的关联";
            const canClear = editable && (isContainer ? items.length > 0 : true);
            setActionEnabled(clearBtn, canClear);
            const onClearClick = () => removeTarget(targetId);
            if (canClear) {
                clearBtn.onClick(eventOwner, onClearClick);
                disposers.push(() => clearBtn.offClick(eventOwner, onClearClick));
            }
        }

        const relBtn = row.getChild("relations")?.asButton;
        if (relBtn) {
            const summary = formatRelationSummaryZh(items);
            setOverflowButtonTitle(relBtn, summary);
            setActionEnabled(relBtn, editable);
            if (editable) {
                const onOpenPopup = () => openPopupForTarget(targetId, relBtn, items, relBtn);
                relBtn.onClick(eventOwner, onOpenPopup);
                disposers.push(() => relBtn.offClick(eventOwner, onOpenPopup));
            }
        }
    }

    const rowHeight = Math.max(55, grouped.size * 55);
    list.setXY(0, 0);
    list.setSize(lineWidth, rowHeight);
    panel.setSize(lineWidth, rowHeight + 30);
    addBtn.setXY(10, rowHeight + 4);
    addBtn.tooltips = "点击进入对象选择模式，从画布或显示列表中点选关联目标元件";
    setActionEnabled(addBtn, editable);
    if (editable && onPickObject) {
        const onAddTarget = (): void => {
            closePopups(false);
            const usedTargets = [...grouped.keys()].filter(Boolean);
            onPickObject({
                label: "关联目标元件",
                excludeNodeId: selector.displayNodeId,
                disallowedNodeIds: usedTargets,
                onConfirm: (pickedNodeId) => {
                    onAddPendingTarget?.(pickedNodeId);
                },
            });
        };
        addBtn.onClick(eventOwner, onAddTarget);
        disposers.push(() => addBtn.offClick(eventOwner, onAddTarget));
    }

    return { panel, editor: undefined, disposers };
}

export interface InlineDisplayPageControllerFields {
    read: () => string;
}

export function buildInlineDisplayPageControllerPanel(options: {
    currentPageController: string;
    controllerNames: readonly string[];
    editable: boolean;
    lineWidth: number;
    eventOwner: object;
    onCommit: () => void;
}): InlinePanelBuildResult<InlineDisplayPageControllerFields> {
    const { controllerNames, editable, lineWidth, eventOwner, onCommit } = options;
    let value = options.currentPageController;
    const panel = fgui.UIPackage.createObject("Builder", "ComPropsPanel2").asCom;
    panel.name = "commandDisplayPageControllerPanel";
    panel.setSize(lineWidth, panel.height);
    const disposers: Array<() => void> = [];
    const control = panel.getChild("pageController");
    if (control) {
        control.asLabel.title = value;
        control.touchable = editable;
        control.grayed = !editable;
        if (editable) {
            disposers.push(bindDropdownPickerButton(control, {
                eventOwner,
                getOptions: () => controllerNames.map((name) => ({ label: name, value: name })),
                getValue: () => value,
                onSelect: (next) => {
                    if (next === value) return;
                    value = next;
                    onCommit();
                },
                tooltips: "选择分页控制器（来自父组件控制器）",
            }));
        }
    }
    return {
        panel,
        editor: { read: () => value },
        disposers,
    };
}

export function buildInlineComponentRelationPanel(options: {
    workingProject: unknown;
    selector: EditorComponentSelector;
    editable: boolean;
    lineWidth: number;
    eventOwner: object;
    pendingTargetIds?: readonly string[];
    onCommitRelations: (relations: DisplayNodeRelationModel["relations"]) => void;
    onPickObject?: (request: ObjectPickRequest) => void;
    onAddPendingTarget?: (targetId: string) => void;
    onRemovePendingTarget?: (targetId: string) => void;
    onReplacePendingTarget?: (previousTargetId: string, nextTargetId: string) => void;
}): InlinePanelBuildResult<undefined> | null {
    const {
        workingProject,
        selector,
        editable,
        lineWidth,
        eventOwner,
        pendingTargetIds = [],
        onCommitRelations,
        onPickObject,
        onAddPendingTarget,
        onRemovePendingTarget,
        onReplacePendingTarget,
    } = options;
    const resource = findResource(workingProject, {
        packageId: selector.packageId,
        resourceId: selector.componentResourceId,
    });
    const component = resource?.kind === "component" ? resource.component : null;
    if (!component) return null;

    const rawRelations = (component.relations || [])
        .filter((rel) => typeof rel.targetNodeId === "string" && rel.targetNodeId.length > 0)
        .map((rel) => ({
            targetNodeId: String(rel.targetNodeId),
            type: Number(rel.type),
            usePercent: Boolean(rel.usePercent),
        }));
    const targetById = new Map(
        (component.displayList || []).flatMap((node) => (
            node.id ? [[String(node.id), { id: String(node.id), name: String(node.name || node.id), kind: String(node.kind || "component") }]] : []
        )),
    );
    const grouped = new Map<string, Array<{ type: number; usePercent: boolean }>>();
    for (const rel of rawRelations) {
        if (!rel.targetNodeId) continue;
        const listForTarget = grouped.get(rel.targetNodeId) || [];
        listForTarget.push({ type: rel.type, usePercent: rel.usePercent });
        grouped.set(rel.targetNodeId, listForTarget);
    }
    for (const pendingId of pendingTargetIds) {
        if (!pendingId || !targetById.has(pendingId) || grouped.has(pendingId)) continue;
        grouped.set(pendingId, []);
    }

    const panel = fgui.UIPackage.createObject("Builder", "RelationPropsPanel").asCom;
    panel.name = "commandRelationPanel";
    panel.relations.clearAll();
    const list = panel.getChild("list").asList;
    list.removeChildrenToPool();
    const addBtn = panel.getChild("add").asButton;
    addBtn.relations.clearAll();
    const disposers: Array<() => void> = [];
    let activePopup: NativeInspectorPopupHandle | null = null;
    let activeMenu: fgui.PopupMenu | null = null;
    let lastRelationPopupClosedAt = 0;

    const closePopups = (commit = false): void => {
        if (activePopup) {
            const current = activePopup;
            activePopup = null;
            current.close(commit);
        }
        disposePopupMenu(activeMenu);
        activeMenu = null;
    };
    disposers.push(() => closePopups(false));

    const removeTarget = (targetId: string): void => {
        if (!editable) return;
        closePopups(false);
        onRemovePendingTarget?.(targetId);
        const next = rawRelations.filter((rel) => rel.targetNodeId !== targetId);
        if (next.length !== rawRelations.length) onCommitRelations(next);
    };

    const openPopupForTarget = (
        targetId: string,
        anchor: fgui.GObject,
        initialItems: ReadonlyArray<{ type: number; usePercent: boolean }>,
        summaryTarget?: fgui.GButton | null,
    ): void => {
        if (!editable) return;
        if (Date.now() - lastRelationPopupClosedAt < 120) return;
        closePopups(false);
        const handle = openNativeRelationTypePopup({
            anchor,
            eventOwner,
            initialRelations: initialItems,
            componentRoot: true,
            onDraftChange: (draftItems) => {
                if (summaryTarget && !summaryTarget.isDisposed) {
                    setOverflowButtonTitle(summaryTarget, formatRelationSummaryZh(draftItems));
                }
            },
            onCommit: (nextItems) => {
                if (nextItems.length > 0 || initialItems.length > 0) {
                    onRemovePendingTarget?.(targetId);
                } else {
                    return;
                }
                onCommitRelations(replaceRelationsForTarget(rawRelations, targetId, nextItems));
            },
            onClose: () => {
                if (activePopup === handle) activePopup = null;
                lastRelationPopupClosedAt = Date.now();
            },
        });
        activePopup = handle;
    };

    for (const [targetId, items] of grouped.entries()) {
        const row = list.addItemFromPool().asCom;
        row.name = `inlineComponentRelationRow_${targetId}`;
        layoutRelationPropsItemRow(row, lineWidth);
        row.getController("c1").selectedIndex = 0;
        row.getController("valid").selectedIndex = items.length > 0 ? 1 : 0;
        const targetControl = row.getChild("target")?.asCom;
        if (targetControl) {
            const targetInfo = targetById.get(targetId);
            disposers.push(configureChildObjectInput(targetControl, {
                value: targetInfo
                    ? { id: targetInfo.id, name: targetInfo.name, kind: targetInfo.kind }
                    : { id: targetId, name: targetId, kind: "component" },
                editable,
                hideClear: true,
                tooltips: editable
                    ? `目标子元件：${targetInfo ? `${targetInfo.name} (${targetInfo.id})` : targetId}（点击切换目标）`
                    : `目标子元件：${targetInfo ? `${targetInfo.name} (${targetInfo.id})` : targetId}`,
                eventOwner,
                onPick: () => {
                    closePopups(false);
                    const otherUsedTargets = [...grouped.keys()].filter((id) => id !== targetId);
                    if (onPickObject) {
                        onPickObject({
                            label: "切换组件关联目标子元件",
                            initialNodeId: targetId,
                            disallowedNodeIds: otherUsedTargets,
                            onConfirm: (pickedNodeId) => {
                                if (!pickedNodeId || pickedNodeId === targetId) return;
                                if (items.length > 0) {
                                    onRemovePendingTarget?.(targetId);
                                    onCommitRelations(retargetRelationsRow(rawRelations, targetId, pickedNodeId));
                                } else {
                                    onReplacePendingTarget?.(targetId, pickedNodeId);
                                }
                            },
                        });
                        return;
                    }
                    const available = [...targetById.values()].filter((candidate) => !otherUsedTargets.includes(candidate.id) && candidate.id !== targetId);
                    if (available.length === 0) return;
                    const menu = new fgui.PopupMenu();
                    activeMenu = menu;
                    for (const candidate of available) {
                        menu.addItem(`${candidate.name} (${candidate.id})`, () => {
                            if (items.length > 0) {
                                onRemovePendingTarget?.(targetId);
                                onCommitRelations(retargetRelationsRow(rawRelations, targetId, candidate.id));
                            } else {
                                onReplacePendingTarget?.(targetId, candidate.id);
                            }
                        });
                    }
                    menu.show(targetControl);
                },
            }));
        }
        const clearBtn = row.getChild("clear")?.asButton;
        if (clearBtn) {
            clearBtn.tooltips = "移除对此子元件的关联";
            setActionEnabled(clearBtn, editable);
            if (editable) {
                const onClearClick = () => removeTarget(targetId);
                clearBtn.onClick(eventOwner, onClearClick);
                disposers.push(() => clearBtn.offClick(eventOwner, onClearClick));
            }
        }
        const relBtn = row.getChild("relations")?.asButton;
        if (relBtn) {
            setOverflowButtonTitle(relBtn, formatRelationSummaryZh(items));
            setActionEnabled(relBtn, editable);
            if (editable) {
                const onOpenPopup = () => openPopupForTarget(targetId, relBtn, items, relBtn);
                relBtn.onClick(eventOwner, onOpenPopup);
                disposers.push(() => relBtn.offClick(eventOwner, onOpenPopup));
            }
        }
    }

    const rowHeight = grouped.size * 55;
    list.setXY(0, 0);
    list.setSize(lineWidth, rowHeight);
    panel.setSize(lineWidth, rowHeight + 30);
    addBtn.setXY(10, rowHeight + 4);
    const hasUnusedChildren = [...targetById.keys()].some((id) => !grouped.has(id));
    addBtn.tooltips = hasUnusedChildren
        ? "添加组件根级关联（关联到当前组件的子元件）"
        : "当前组件没有可新增关联的子元件";
    setActionEnabled(addBtn, editable && hasUnusedChildren);
    if (editable && hasUnusedChildren) {
        const onAddTarget = (): void => {
            closePopups(false);
            const usedTargets = [...grouped.keys()];
            if (onPickObject && onAddPendingTarget) {
                onPickObject({
                    label: "组件根级关联目标子元件",
                    disallowedNodeIds: usedTargets,
                    onConfirm: (pickedNodeId) => {
                        if (pickedNodeId) onAddPendingTarget(pickedNodeId);
                    },
                });
                return;
            }
            const available = [...targetById.values()].filter((candidate) => !usedTargets.includes(candidate.id));
            if (available.length === 0) return;
            const menu = new fgui.PopupMenu();
            activeMenu = menu;
            for (const candidate of available) {
                menu.addItem(`${candidate.name} (${candidate.id})`, () => {
                    if (onAddPendingTarget) {
                        onAddPendingTarget(candidate.id);
                    } else {
                        openPopupForTarget(candidate.id, addBtn, []);
                    }
                });
            }
            menu.show(addBtn);
        };
        addBtn.onClick(eventOwner, onAddTarget);
        disposers.push(() => addBtn.offClick(eventOwner, onAddTarget));
    }
    return { panel, editor: undefined, disposers };
}

export function buildInlineGearPanel(options: {
    workingProject: unknown;
    selector: EditorDisplayNodeSelector;
    editable: boolean;
    lineWidth: number;
    eventOwner: object;
    onCommitGears: (gears: TypedGearModel[]) => void;
    onOpenGearDialog: () => void;
}): InlinePanelBuildResult<undefined> | null {
    const { workingProject, selector, editable, lineWidth, eventOwner, onCommitGears, onOpenGearDialog } = options;
    const model = getDisplayNodeGearEditorModel(workingProject, selector);
    if (!model) return null;

    const panel = fgui.UIPackage.createObject("Builder", "GearPropsPanel").asCom;
    panel.name = "commandGearPanel";
    panel.relations.clearAll();
    const list = panel.getChild("list").asList;
    list.removeChildrenToPool();
    const addBtn = panel.getChild("add").asButton;
    addBtn.relations.clearAll();
    const disposers: Array<() => void> = [];

    const controllerOptions = model.controllers.map((ctrl) => ({ label: ctrl.name, value: ctrl.name }));
    const controllerByName = new Map(model.controllers.map((ctrl) => [ctrl.name, ctrl]));

    for (const [index, gear] of model.gears.entries()) {
        const displayGear = gear.kind === "display" || gear.kind === "display2";
        const row = list.addItemFromPool(displayGear ? "ui://Builder/GearPropsItem2" : "ui://Builder/GearPropsItem").asCom;
        row.setSize(lineWidth, 30);
        if (displayGear) {
            row.getController("second").selectedIndex = gear.kind === "display2" ? 1 : 0;
        } else {
            row.getController("gearType").selectedPage = String(gear.kind || "display");
        }
        const icon = row.getChild("image")?.asLoader;
        if (icon) {
            icon.fill = fgui.LoaderFillType.Scale;
            icon.shrinkOnly = true;
            icon.tooltips = GEAR_LABELS_ZH[String(gear.kind || "")] || String(gear.kind || "");
        }

        const ctrlControl = row.getChild("controller");
        ctrlControl.asLabel.title = String(gear.controllerName || "");
        ctrlControl.touchable = editable && controllerOptions.length > 0;
        ctrlControl.grayed = !ctrlControl.touchable;
        if (ctrlControl.touchable) {
            disposers.push(bindDropdownPickerButton(ctrlControl, {
                eventOwner,
                getOptions: () => controllerOptions,
                getValue: () => String(gear.controllerName || ""),
                onSelect: (nextCtrl) => {
                    if (nextCtrl === gear.controllerName) return;
                    const nextGears = structuredClone(model.gears);
                    if (!nextCtrl) {
                        nextGears.splice(index, 1);
                        onCommitGears(nextGears);
                        return;
                    }
                    const targetController = controllerByName.get(nextCtrl);
                    if (!targetController || targetController.pages.length === 0) return;
                    nextGears[index] = rebindTypedGearController(nextGears[index], targetController);
                    onCommitGears(nextGears);
                },
                emptyLabel: "(无 · 移除)",
                tooltips: "切换齿轮绑定的控制器，选择(无)可移除此齿轮",
            }));
        }

        if (displayGear) {
            const boundController = controllerByName.get(String(gear.controllerName || ""));
            const selectedIds = new Set(gear.visibleOnPageIds || []);
            const pagesHost = row.getChild("pages");
            if (pagesHost) {
                const selectedLabels = (boundController?.pages || [])
                    .map((page, pageIndex) => ({
                        id: page.id,
                        label: `${pageIndex}:${page.name || page.id}`,
                    }))
                    .filter((entry) => selectedIds.has(entry.id))
                    .map((entry) => entry.label);
                pagesHost.asLabel.title = selectedLabels.length > 0 ? selectedLabels.join(",") : "(无)";
                pagesHost.touchable = editable && Boolean(boundController?.pages.length);
                pagesHost.grayed = !pagesHost.touchable;
                pagesHost.tooltips = selectedLabels.length > 0
                    ? `可见页面：${selectedLabels.join(", ")}`
                    : "点击选择在哪些页面显示";
                let pagesMenu: fgui.PopupMenu | null = null;
                if (pagesHost.touchable && boundController) {
                    const onPagesClick = (event?: Laya.Event): void => {
                        event?.stopPropagation?.();
                        disposePopupMenu(pagesMenu);
                        const menu = new fgui.PopupMenu();
                        pagesMenu = menu;
                        const commitPageIds = (nextIds: string[]): void => {
                            const nextGears = structuredClone(model.gears);
                            nextGears[index].visibleOnPageIds = nextIds;
                            onCommitGears(nextGears);
                        };
                        for (const [pageIndex, page] of boundController.pages.entries()) {
                            const item = menu.addItem(`${pageIndex}:${page.name || page.id}`, () => {
                                const updated = new Set(gear.visibleOnPageIds || []);
                                if (updated.has(page.id)) updated.delete(page.id);
                                else updated.add(page.id);
                                const ordered = boundController.pages
                                    .map((candidate) => candidate.id)
                                    .filter((id) => updated.has(id));
                                commitPageIds(ordered);
                            });
                            item.name = `gearDisplayPage_${page.id}`;
                            menu.setItemCheckable(item.name, true);
                            menu.setItemChecked(item.name, selectedIds.has(page.id));
                        }
                        menu.addSeperator();
                        menu.addItem("全选", () => commitPageIds(boundController.pages.map((page) => page.id)));
                        menu.addItem("反选", () => commitPageIds(
                            boundController.pages.map((page) => page.id).filter((id) => !selectedIds.has(id)),
                        ));
                        menu.addItem("全不选", () => commitPageIds([]));
                        menu.show(pagesHost);
                    };
                    pagesHost.onClick(eventOwner, onPagesClick);
                    disposers.push(() => {
                        pagesHost.offClick(eventOwner, onPagesClick);
                        disposePopupMenu(pagesMenu);
                        pagesMenu = null;
                    });
                }
            }
            if (gear.kind === "display2") {
                const condBtn = row.getChild("cond")?.asButton;
                if (condBtn) {
                    condBtn.selected = gear.condition === "1";
                    condBtn.tooltips = condBtn.selected ? "条件：或 (OR)" : "条件：与 (AND)";
                    setActionEnabled(condBtn, editable);
                    const onCond = () => {
                        const nextGears = structuredClone(model.gears);
                        nextGears[index].condition = condBtn.selected ? "1" : "0";
                        onCommitGears(nextGears);
                    };
                    if (editable) {
                        condBtn.on(fgui.Events.STATE_CHANGED, eventOwner, onCond);
                        disposers.push(() => condBtn.off(fgui.Events.STATE_CHANGED, eventOwner, onCond));
                    }
                }
            }
        } else {
            const tweenBtn = row.getChild("tween")?.asButton;
            if (tweenBtn) {
                tweenBtn.selected = Boolean(gear.tween);
                setActionEnabled(tweenBtn, editable);
                const onTween = () => {
                    const nextGears = structuredClone(model.gears);
                    nextGears[index].tween = tweenBtn.selected;
                    onCommitGears(nextGears);
                };
                if (editable) {
                    tweenBtn.on(fgui.Events.STATE_CHANGED, eventOwner, onTween);
                    disposers.push(() => tweenBtn.off(fgui.Events.STATE_CHANGED, eventOwner, onTween));
                }
            }
            const settingsBtn = row.getChild("gearSettings")?.asButton;
            if (settingsBtn) {
                settingsBtn.tooltips = "缓动参数设置（持续时间、延迟与缓动函数）";
                setActionEnabled(settingsBtn, editable);
                if (editable) {
                    let activeGearSettingsPopup: NativeInspectorPopupHandle | null = null;
                    let lastGearSettingsClosedAt = 0;
                    const onGearSettingsClick = (): void => {
                        if (Date.now() - lastGearSettingsClosedAt < 120) return;
                        if (activeGearSettingsPopup) {
                            const existing = activeGearSettingsPopup;
                            activeGearSettingsPopup = null;
                            existing.close(false);
                        }
                        const handle = openNativeGearSettingsPopup({
                            anchor: settingsBtn,
                            eventOwner,
                            initial: {
                                tweenDuration: Number(gear.tweenDuration ?? 0.3),
                                tweenDelay: Number(gear.tweenDelay ?? 0),
                                easeType: Number(gear.easeType ?? 5),
                            },
                            onOpenCustomCurve: onOpenGearDialog,
                            onCommit: (next) => {
                                const nextGears = structuredClone(model.gears);
                                nextGears[index].tweenDuration = next.tweenDuration;
                                nextGears[index].tweenDelay = next.tweenDelay;
                                nextGears[index].easeType = next.easeType;
                                onCommitGears(nextGears);
                            },
                            onClose: () => {
                                if (activeGearSettingsPopup === handle) activeGearSettingsPopup = null;
                                lastGearSettingsClosedAt = Date.now();
                            },
                        });
                        activeGearSettingsPopup = handle;
                    };
                    settingsBtn.onClick(eventOwner, onGearSettingsClick);
                    disposers.push(() => {
                        settingsBtn.offClick(eventOwner, onGearSettingsClick);
                        if (activeGearSettingsPopup) {
                            const existing = activeGearSettingsPopup;
                            activeGearSettingsPopup = null;
                            existing.close(false);
                        }
                    });
                }
            }
            const percentBtn = row.getChild("positionsInPercent")?.asButton;
            if (percentBtn) {
                percentBtn.selected = Boolean(gear.positionsInPercent);
                setActionEnabled(percentBtn, editable);
                const onPercent = () => {
                    const nextGears = structuredClone(model.gears);
                    nextGears[index].positionsInPercent = percentBtn.selected;
                    onCommitGears(nextGears);
                };
                if (editable) {
                    percentBtn.on(fgui.Events.STATE_CHANGED, eventOwner, onPercent);
                    disposers.push(() => percentBtn.off(fgui.Events.STATE_CHANGED, eventOwner, onPercent));
                }
            }
        }

        const deleteBtn = row.getChild("delete")?.asButton;
        if (deleteBtn) {
            deleteBtn.tooltips = "删除此齿轮";
            setActionEnabled(deleteBtn, editable);
            const onDelete = () => {
                const nextGears = structuredClone(model.gears);
                nextGears.splice(index, 1);
                onCommitGears(nextGears);
            };
            if (editable) {
                deleteBtn.onClick(eventOwner, onDelete);
                disposers.push(() => deleteBtn.offClick(eventOwner, onDelete));
            }
        }
    }

    const rowHeight = model.gears.length * 30;
    list.setXY(0, 0);
    list.setSize(lineWidth, rowHeight);
    panel.setSize(lineWidth, rowHeight + 30);

    let addMenu: fgui.PopupMenu | null = null;
    addBtn.setXY(10, rowHeight + 4);
    const usedKinds = new Set(model.gears.map((gear) => String(gear.kind || "")));
    const availableKinds = GEAR_KINDS.filter((kind) => (
        !usedKinds.has(kind) && displayNodeSupportsGearKind(model.nodeKind, kind, model.extensionType)
    ));
    const canAdd = editable && model.controllers.length > 0 && availableKinds.length > 0;
    setActionEnabled(addBtn, editable && model.controllers.length > 0);
    addBtn.tooltips = model.controllers.length === 0
        ? "当前组件没有控制器，请先在画布上方创建控制器。"
        : "添加或编辑齿轮控制";
    if (editable && model.controllers.length > 0) {
        const onAddClick = () => {
            if (!canAdd) {
                onOpenGearDialog();
                return;
            }
            disposePopupMenu(addMenu);
            const menu = new fgui.PopupMenu();
            addMenu = menu;
            for (const kind of availableKinds) {
                menu.addItem(GEAR_LABELS_ZH[kind] || kind, () => {
                    const created = createTypedGearModel(workingProject, selector, kind, model.controllers[0].name);
                    if (created.ok) {
                        onCommitGears([...structuredClone(model.gears), created.gear]);
                    }
                });
            }
            menu.addSeperator();
            menu.addItem("打开完整齿轮编辑器…", onOpenGearDialog);
            menu.show(addBtn);
        };
        addBtn.onClick(eventOwner, onAddClick);
        disposers.push(() => {
            addBtn.offClick(eventOwner, onAddClick);
            disposePopupMenu(addMenu);
            addMenu = null;
        });
    }

    return { panel, editor: undefined, disposers };
}

export function buildInlineMovieClipPanel(options: {
    selectedNode: ProjectSnapshotDisplayNode;
    editable: boolean;
    lineWidth: number;
    eventOwner: object;
    onCommit: () => void;
    quickPresets?: ProjectQuickPresets;
}): InlinePanelBuildResult<InlineMovieClipEditorFields> {
    const { selectedNode, editable, lineWidth, eventOwner, onCommit, quickPresets } = options;
    const props = selectedNode.movieClipProperties!;
    const disposers: Array<() => void> = [];
    const panel = fgui.UIPackage.createObject("Builder", "MovieClipPropsPanel").asCom;
    panel.name = "commandMovieClipPanel";

    const frameInput = configureInlineNumeric(
        panel,
        "frame",
        props.frame,
        editable,
        eventOwner,
        onCommit,
        { integer: true, min: 0 },
    );
    const playingToggle = configureInlineToggle(panel, "playing", props.playing, editable, eventOwner, onCommit);

    let currentColor = props.color || "#FFFFFF";
    const colorControl = panel.getChild("color");
    if (colorControl) {
        colorControl.touchable = editable;
        colorControl.grayed = !editable;
        if (editable) {
            disposers.push(bindColorInputWithPreset(colorControl, {
                eventOwner,
                getColor: () => currentColor,
                setColor: (hex) => { currentColor = hex; },
                ariaLabel: "动画颜色",
                presets: quickPresets?.colors,
                tooltipsPrefix: "动画颜色",
                onCommit: () => onCommit(),
            }));
        } else {
            const swatch = colorControl.asCom.getChild("n1")?.asGraph;
            if (swatch) swatch.fillColor = fairyGuiColorToRgbHex(currentColor, "#ffffff");
        }
    }

    // Hide unsupported brightness row so no dead numeric control remains visible.
    const brightnessLabel = panel.getChild("n73");
    const brightnessInput = panel.getChild("brightness");
    if (brightnessLabel) brightnessLabel.visible = false;
    if (brightnessInput) brightnessInput.visible = false;
    panel.setSize(lineWidth, 64);

    return {
        panel,
        editor: {
            read: () => ({
                playing: playingToggle.selected,
                frame: Math.max(0, Math.round(frameInput.numberValue)),
                color: currentColor,
            }),
        },
        disposers,
    };
}

export function buildInlineLoader3DPanel(options: {
    selectedNode: ProjectSnapshotDisplayNode;
    editable: boolean;
    lineWidth: number;
    eventOwner: object;
    onCommit: () => void;
    onOpenDetails?: () => void;
    quickPresets?: ProjectQuickPresets;
}): InlinePanelBuildResult<InlineLoader3DEditorFields> {
    const { selectedNode, editable, lineWidth, eventOwner, onCommit, onOpenDetails, quickPresets } = options;
    const props = selectedNode.loader3DProperties!;
    const disposers: Array<() => void> = [];
    const panel = fgui.UIPackage.createObject("Builder", "Loader3DPropsPanel").asCom;
    panel.name = "commandLoader3DPanel";

    const urlInput = configureInlineTextInput(panel, "url", props.url, editable, eventOwner, onCommit);
    const clearOnPublish = configureInlineToggle(panel, "clearOnPublish", props.clearOnPublish, editable, eventOwner, onCommit);
    const autoSize = configureInlineToggle(panel, "autoSize", props.autoSize, editable, eventOwner, onCommit);
    const fillCombo = configureInlineCombo(
        panel,
        "fill",
        [...LOADER_FILL_TYPE_LABELS],
        [...LOADER_FILL_TYPE_VALUES],
        String(props.fill),
        editable,
        eventOwner,
        onCommit,
    );
    const shrinkOnly = configureInlineToggle(panel, "shrinkOnly", props.shrinkOnly, editable, eventOwner, onCommit);

    const alignCtrl = panel.getController("align");
    const vAlignCtrl = panel.getController("verticalAlign");
    alignCtrl.selectedIndex = Math.max(0, Math.min(2, props.align));
    vAlignCtrl.selectedIndex = Math.max(0, Math.min(2, props.vAlign));
    for (const btnName of ["align", "btnAlignCenter", "btnAlignRight", "verticalAlign", "btnAlignMiddle", "btnAlignBottom"]) {
        const btn = panel.getChild(btnName);
        if (btn) {
            btn.touchable = editable;
            btn.grayed = !editable;
        }
    }
    if (editable) {
        alignCtrl.on(fgui.Events.STATE_CHANGED, eventOwner, onCommit);
        vAlignCtrl.on(fgui.Events.STATE_CHANGED, eventOwner, onCommit);
        disposers.push(() => {
            alignCtrl.off(fgui.Events.STATE_CHANGED, eventOwner, onCommit);
            vAlignCtrl.off(fgui.Events.STATE_CHANGED, eventOwner, onCommit);
        });
    }

    let currentColor = props.color || "#FFFFFF";
    const colorControl = panel.getChild("color");
    if (colorControl) {
        colorControl.touchable = editable;
        colorControl.grayed = !editable;
        if (editable) {
            disposers.push(bindColorInputWithPreset(colorControl, {
                eventOwner,
                getColor: () => currentColor,
                setColor: (hex) => { currentColor = hex; },
                ariaLabel: "3D 装载器颜色",
                presets: quickPresets?.colors,
                tooltipsPrefix: "颜色",
                onCommit: () => onCommit(),
            }));
        } else {
            const swatch = colorControl.asCom.getChild("n1")?.asGraph;
            if (swatch) swatch.fillColor = fairyGuiColorToRgbHex(currentColor, "#ffffff");
        }
    }

    const animItems = props.animationName ? [props.animationName, ""] : [""];
    const animLabels = props.animationName ? [props.animationName, "(空)"] : ["(空)"];
    if (onOpenDetails) {
        animLabels.push("编辑名称…");
        animItems.push("__edit__");
    }
    const animCombo = configureInlineCombo(
        panel,
        "animationName",
        animLabels,
        animItems,
        props.animationName,
        editable,
        eventOwner,
        () => {
            if (animCombo.value === "__edit__") {
                animCombo.value = props.animationName;
                onOpenDetails?.();
                return;
            }
            onCommit();
        },
    );

    const frameInput = configureInlineNumeric(panel, "frame", props.frame, editable, eventOwner, onCommit, { integer: true, min: 0 });
    const playingToggle = configureInlineToggle(panel, "playing", props.playing, editable, eventOwner, onCommit);
    const loopToggle = configureInlineToggle(panel, "loop", props.loop, editable, eventOwner, onCommit);

    const skinItems = props.skinName ? [props.skinName, ""] : [""];
    const skinLabels = props.skinName ? [props.skinName, "(空)"] : ["(空)"];
    if (onOpenDetails) {
        skinLabels.push("编辑名称…");
        skinItems.push("__edit__");
    }
    const skinCombo = configureInlineCombo(
        panel,
        "skinName",
        skinLabels,
        skinItems,
        props.skinName,
        editable,
        eventOwner,
        () => {
            if (skinCombo.value === "__edit__") {
                skinCombo.value = props.skinName;
                onOpenDetails?.();
                return;
            }
            onCommit();
        },
    );
    panel.setSize(lineWidth, 256);

    return {
        panel,
        editor: {
            read: (current) => ({
                ...current,
                url: urlInput.text.trim(),
                clearOnPublish: clearOnPublish.selected,
                autoSize: autoSize.selected,
                fill: Number(fillCombo.value || 0),
                shrinkOnly: shrinkOnly.selected,
                align: alignCtrl.selectedIndex,
                vAlign: vAlignCtrl.selectedIndex,
                color: currentColor,
                animationName: animCombo.value === "__edit__" ? current.animationName : animCombo.value,
                frame: Math.max(0, Math.round(frameInput.numberValue)),
                playing: playingToggle.selected,
                loop: loopToggle.selected,
                skinName: skinCombo.value === "__edit__" ? current.skinName : skinCombo.value,
            }),
        },
        disposers,
    };
}

export function buildInlineTextInputPanel(options: {
    selectedNode: ProjectSnapshotDisplayNode;
    editable: boolean;
    lineWidth: number;
    eventOwner: object;
    onCommit: () => void;
}): InlinePanelBuildResult<InlineTextInputEditorFields> {
    const { selectedNode, editable, lineWidth, eventOwner, onCommit } = options;
    const props = selectedNode.textInputProperties!;
    const disposers: Array<() => void> = [];
    const panel = fgui.UIPackage.createObject("Builder", "InputPropsPanel").asCom;
    panel.name = "commandTextInputPanel";
    const bg = panel.getChild("n0");
    if (bg) bg.visible = false;

    const maxLength = configureInlineNumeric(
        panel,
        "maxLength",
        props.maxLength,
        editable,
        eventOwner,
        onCommit,
        { integer: true, min: 0 },
    );
    const password = configureInlineToggle(panel, "password", props.password, editable, eventOwner, onCommit);
    const restrict = configureInlineTextInput(panel, "restrict", props.restrict, editable, eventOwner, onCommit);
    const keyboardType = configureInlineCombo(
        panel,
        "keyboardType",
        ["默认", "ASCII", "数字与符号", "URL", "数字键盘", "电话", "邮箱"],
        ["0", "1", "2", "3", "4", "5", "6"],
        String(props.keyboardType),
        editable,
        eventOwner,
        onCommit,
    );
    const promptText = configureInlineTextInput(panel, "promptText", props.promptText, editable, eventOwner, onCommit);
    panel.setSize(lineWidth, 184);

    return {
        panel,
        editor: {
            read: () => ({
                maxLength: Math.max(0, Math.round(maxLength.numberValue)),
                password: password.selected,
                restrict: restrict.text,
                keyboardType: Number(keyboardType.value || 0),
                promptText: promptText.text,
            }),
        },
        disposers,
    };
}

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
