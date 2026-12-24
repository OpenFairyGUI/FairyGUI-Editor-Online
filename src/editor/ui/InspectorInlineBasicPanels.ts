import type {
    GraphEditableProperties,
    GroupEditableProperties,
    ImageEditableProperties,
    Loader3DEditableProperties,
    LoaderEditableProperties,
    MovieClipEditableProperties,
    TextInputEditableProperties,
} from "../model/EditorCommand";
import type {
    ProjectSnapshotComponent,
    ProjectSnapshotDisplayNode,
} from "../model/ProjectSnapshot";
import { fairyGuiColorToRgbHex } from "../runtime/FairyGuiColor";
import type { ProjectQuickPresets } from "../runtime/ProjectSettingsQuickPresets";
import {
    bindColorInputWithPreset,
    bindDropdownPickerButton,
    createInspectorButton,
    setActionEnabled,
} from "./EditorFormControls";
import type { EditorNumericInput, EditorTextInput } from "./EditorUiExtensions";
import {
    LOADER_FILL_TYPE_LABELS,
    LOADER_FILL_TYPE_VALUES,
    configureInlineCombo,
    configureInlineNumeric,
    configureInlineTextInput,
    configureInlineToggle,
    syncFillControls,
    type InlineDisplayPageControllerFields,
    type InlineGraphEditorFields,
    type InlineGroupEditorFields,
    type InlineImageEditorFields,
    type InlineLoader3DEditorFields,
    type InlineLoaderEditorFields,
    type InlineMovieClipEditorFields,
    type InlinePanelBuildResult,
    type InlineTextInputEditorFields,
} from "./InspectorInlineControls";
import {
    openNativeInputPropsPopup,
    type NativeInspectorPopupHandle,
} from "./InspectorInlinePopups";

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
