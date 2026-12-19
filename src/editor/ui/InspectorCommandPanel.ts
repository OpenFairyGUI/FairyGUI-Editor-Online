import type {
    ProjectSnapshotComponent,
    ProjectSnapshotDisplayNode,
    ProjectSnapshotPackage,
} from "../model/ProjectSnapshot";
import { resolveDesktopCanvasSharedValue } from "../runtime/DesktopCanvasInteraction";
import {
    addInspectorLine,
    createInspectorButton,
    createInspectorNumericInput,
    createTimelineComboBox,
    disposePopupMenu,
    openBrowserColorPicker,
    setActionEnabled,
    setOverflowButtonTitle,
} from "./EditorFormControls";
import { EDITOR_NUMERIC_COMMIT_EVENT } from "../runtime/DesktopNumericStep";
import type { ProjectQuickPresets } from "../runtime/ProjectSettingsQuickPresets";
import type { EditorNumericInput, EditorTextInput } from "./EditorUiExtensions";

const INSPECTOR_LINE_HEIGHT = 18;

export type InspectorPanelAction =
    | "command:apply"
    | "command:sourceSize"
    | "properties:common"
    | "properties:image"
    | "properties:movieClip"
    | "properties:text"
    | "properties:graph"
    | "properties:group"
    | "properties:loader"
    | "properties:loader3d"
    | "properties:list"
    | "properties:componentInstance"
    | "properties:componentCustomValues"
    | "component:properties"
    | "component:extension"
    | "component:customProperties"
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
};

type CommandEditorOptions = {
    selectedNode: ProjectSnapshotDisplayNode;
    selectedPackage: ProjectSnapshotPackage;
    liveSession: boolean;
    componentCustomPropertiesEditable: boolean;
    relationCount: number;
    gearCount: number;
    actionsEnabled: boolean;
    quickPresets?: ProjectQuickPresets;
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
        textEditor: null,
    };
}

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
    private readonly sectionPanels = new Set<fgui.GComponent>();

    constructor(
        private readonly list: fgui.GList,
        private readonly onAction: (action: InspectorPanelAction) => void,
        private readonly setDebugAttribute: (name: string, value: string) => void,
    ) {}

    clear(): void {
        this.disposeTextColorPicker?.();
        this.disposeTextColorPicker = null;
        disposePopupMenu(this.textFontMenu);
        this.textFontMenu = null;
        disposePopupMenu(this.textFontSizeMenu);
        this.textFontSizeMenu = null;
        disposePopupMenu(this.textColorPresetMenu);
        this.textColorPresetMenu = null;
        this.disposePivotPresetPopup();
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

    appendComponentEditor(component: ProjectSnapshotComponent, editable: boolean): void {
        const lineWidth = Math.max(120, this.list.width - 16);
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
            "ComponentExtension",
            "扩展属性",
            "类型与定义",
            "编辑…",
            "component:extension",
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
        for (let index = 0; index < this.list.numChildren; index += 1) {
            const child = this.list.getChildAt(index);
            if (child.name.indexOf("projectInspectorLine") === 0) {
                child.setSize(lineWidth, 20);
            } else if (child.name.startsWith("inspectorSectionTitle")) {
                child.setSize(lineWidth, 20);
            } else if (
                child.name === "inspectorInfoPanel"
                || child.name === "commandBasicPanel"
                || child.name === "commandTextPanel"
                || child.name === "commandEffectPanel"
                || child.name === "commandOtherPanel"
                || child.name === "multiSelectionPanel"
            ) {
                child.setSize(lineWidth, child.height);
                if (child.name === "inspectorInfoPanel") {
                    const title = child.asCom.getChild("title");
                    title?.setSize(Math.max(40, lineWidth - (title?.x || 0) - 6), title.height);
                }
            } else if (child.name.startsWith("inspectorActionPanel")) {
                child.setSize(lineWidth, child.height);
                const label = child.asCom.getChild("label");
                const action = child.asCom.getChild("action");
                label?.setSize(76, 20);
                action?.setXY(87, 5);
                action?.setSize(Math.max(72, lineWidth - 97), 22);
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
        }
    }

    private appendSection(name: string, title: string, panel: fgui.GComponent, lineWidth: number): void {
        const titleBar = fgui.UIPackage.createObject("Builder", "TitleBar").asButton;
        titleBar.name = `inspectorSectionTitle${name}`;
        titleBar.title = title;
        titleBar.changeStateOnClick = false;
        titleBar.setSize(lineWidth, 20);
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

    private appendActionSection(
        name: string,
        title: string,
        label: string,
        actionTitle: string,
        action: InspectorPanelAction,
        enabled: boolean,
        lineWidth: number,
    ): void {
        const panel = new fgui.GComponent();
        panel.name = `inspectorActionPanel${name}`;
        panel.setSize(lineWidth, 32);
        addInspectorLine(panel, "label", label, 4, 9, 76, "#bdbdbd");
        const button = createInspectorButton(panel, "action", actionTitle, 87, 5, Math.max(72, lineWidth - 97));
        button.tooltips = actionTitle;
        setActionEnabled(button, enabled);
        this.bind(button, action);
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
            const title = infoPanel.getChild("title").asButton;
            setOverflowButtonTitle(title, `${selectedNode.type} · ${selectedNode.name || selectedNode.id}`);
            title.setSize(Math.max(40, infoPanel.width - title.x - 6), title.height);
            this.list.addChild(infoPanel);
        }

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

        const nonGroupEditable = liveSession && !groupEditable;
        this.fields.x = configurePanelNumericInput(basicPanel, "x", selectedNode.x, liveSession);
        this.fields.y = configurePanelNumericInput(basicPanel, "y", selectedNode.y, liveSession);
        this.fields.width = configurePanelNumericInput(basicPanel, "width", selectedNode.width, liveSession, { min: 0 });
        this.fields.height = configurePanelNumericInput(basicPanel, "height", selectedNode.height, liveSession, { min: 0 });
        this.fields.minWidth = configurePanelNumericInput(basicPanel, "minWidth", selectedNode.minSize.width, nonGroupEditable, { min: 0 });
        this.fields.minHeight = configurePanelNumericInput(basicPanel, "minHeight", selectedNode.minSize.height, nonGroupEditable, { min: 0 });
        this.fields.maxWidth = configurePanelNumericInput(basicPanel, "maxWidth", selectedNode.maxSize.width, nonGroupEditable, { min: 0 });
        this.fields.maxHeight = configurePanelNumericInput(basicPanel, "maxHeight", selectedNode.maxSize.height, nonGroupEditable, { min: 0 });
        this.fields.scaleX = configurePanelNumericInput(basicPanel, "scaleX", selectedNode.scale.x, nonGroupEditable, { step: 0.1 });
        this.fields.scaleY = configurePanelNumericInput(basicPanel, "scaleY", selectedNode.scale.y, nonGroupEditable, { step: 0.1 });
        this.fields.skewX = configurePanelNumericInput(basicPanel, "skewX", selectedNode.skew.x, nonGroupEditable);
        this.fields.skewY = configurePanelNumericInput(basicPanel, "skewY", selectedNode.skew.y, nonGroupEditable);
        this.fields.pivotX = configurePanelNumericInput(basicPanel, "pivotX", selectedNode.pivotX, liveSession && pivotEditable, { min: 0, max: 1, step: 0.05 });
        this.fields.pivotY = configurePanelNumericInput(basicPanel, "pivotY", selectedNode.pivotY, liveSession && pivotEditable, { min: 0, max: 1, step: 0.05 });
        this.fields.alpha = configurePanelNumericInput(basicPanel, "alpha", selectedNode.alpha, nonGroupEditable, { min: 0, max: 1, step: 0.05 });
        this.fields.rotation = configurePanelNumericInput(basicPanel, "rotation", selectedNode.rotation, nonGroupEditable);
        this.fields.aspect = configurePanelButton(basicPanel, "aspectLocked", "保持比例", selectedNode.aspect, nonGroupEditable);
        this.fields.visible = configurePanelButton(basicPanel, "visible", "不可见", !selectedNode.visible, liveSession);
        this.fields.grayed = configurePanelButton(basicPanel, "grayed", "变灰", selectedNode.grayed, nonGroupEditable);
        this.fields.touchable = configurePanelButton(basicPanel, "touchable", "不可触摸", !selectedNode.touchable, nonGroupEditable);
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
            pivotPresetButton.visible = !groupEditable;
            pivotPresetButton.touchable = pivotPresetEnabled;
            pivotPresetButton.grayed = !pivotPresetEnabled;
            pivotPresetButton.tooltips = pivotPresetEnabled
                ? "常用轴心预设 (3×3 九宫格)"
                : "当前对象不支持轴心编辑。";
            if (pivotPresetEnabled) {
                pivotPresetButton.onClick(this, () => this.showPivotPresetPopup(pivotPresetButton));
            }
        }
        if (groupEditable) {
            for (const hiddenName of ["n39", "pivotX", "pivotY", "anchor", "showRestrictSize"]) {
                const child = basicPanel.getChild(hiddenName);
                if (child) child.visible = false;
            }
        }
        const useSourceSize = basicPanel.getChild("useSourceSize");
        useSourceSize.visible = !groupEditable;
        useSourceSize.touchable = nonGroupEditable && Boolean(selectedNode.src);
        useSourceSize.grayed = !useSourceSize.touchable;
        useSourceSize.tooltips = selectedNode.src ? "恢复为资源原始尺寸" : "当前对象没有源资源。";
        if (useSourceSize.touchable) this.bind(useSourceSize.asButton, "command:sourceSize");
        basicPanel.getController("showRestrictSize").selectedIndex = !groupEditable && (
            selectedNode.minSize.width
            || selectedNode.minSize.height
            || selectedNode.maxSize.width
            || selectedNode.maxSize.height
        ) ? 1 : 0;
        this.appendSection("Basic", "基本属性", basicPanel, lineWidth);

        if (!groupEditable && selectedNode.width > 0 && selectedNode.height > 0) {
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

        if (textEditable) {
            const textPanel = this.appendTextEditor(
                selectedPackage,
                selectedNode,
                liveSession,
                lineWidth,
                options.quickPresets,
            );
            this.appendSection("Text", "文本", textPanel, lineWidth);
        } else if (imageEditable) {
            const image = selectedNode.imageProperties;
            const fill = image ? ["无", "水平", "垂直", "径向 90°", "径向 180°", "径向 360°"][image.fillMethod] : "";
            this.appendActionSection("Image", "图片", "颜色、翻转与填充", image ? `${image.color} · ${fill} · 编辑…` : "编辑…", "properties:image", liveSession, lineWidth);
        } else if (movieClipEditable) {
            const movieClip = selectedNode.movieClipProperties;
            this.appendActionSection("MovieClip", "动画剪辑", "播放、帧与颜色", movieClip ? `${movieClip.playing ? "播放" : `帧 ${movieClip.frame}`} · ${movieClip.color} · 编辑…` : "编辑…", "properties:movieClip", liveSession, lineWidth);
        } else if (graphEditable) {
            const graph = selectedNode.graphProperties;
            const shape = graph ? ["空白", "矩形", "椭圆", "多边形", "正多边形"][graph.graphType] || `类型 ${graph.graphType}` : "";
            this.appendActionSection("Graph", "图形", "形状与颜色", graph ? `${shape} · ${graph.fillColor} · 编辑…` : "编辑…", "properties:graph", liveSession, lineWidth);
        } else if (groupEditable) {
            const group = selectedNode.groupProperties;
            const layout = group ? ["无布局", "水平", "垂直"][group.layout] || `布局 ${group.layout}` : "";
            this.appendActionSection("Group", "组", "布局与包围", group ? `${layout} · ${group.lineGap}/${group.columnGap} · 编辑…` : "编辑…", "properties:group", liveSession, lineWidth);
        } else if (loaderEditable) {
            const loader = selectedNode.loaderProperties;
            const fill = loader ? ["无", "缩放", "适配高", "适配宽", "自由", "无边框"][loader.fill] || `填充 ${loader.fill}` : "";
            this.appendActionSection("Loader", "装载器", "内容与填充", loader ? `${fill} · ${loader.autoSize ? "自动尺寸" : "固定尺寸"} · 编辑…` : "编辑…", "properties:loader", liveSession, lineWidth);
        } else if (loader3DEditable) {
            const loader = selectedNode.loader3DProperties;
            const animation = loader?.animationName || "默认动画";
            this.appendActionSection("Loader3D", "3D 装载器", "播放与填充", loader ? `${animation} · ${loader.playing ? "播放" : `帧 ${loader.frame}`} · 编辑…` : "编辑…", "properties:loader3d", liveSession, lineWidth);
        } else if (listEditable) {
            const list = selectedNode.listProperties;
            const layout = list ? ["单列", "单行", "横向流", "纵向流", "分页"][list.layout] || `布局 ${list.layout}` : "";
            const treeMode = list && "clickToExpand" in list
                ? ` · ${["不展开", "单击展开", "双击展开"][list.clickToExpand] || `展开 ${list.clickToExpand}`}`
                : "";
            this.appendActionSection("List", selectedNode.type === "GTree" ? "树" : "列表", "内容与滚动", list ? `${layout} · ${list.listItems?.length || 0} 项${treeMode} · 编辑…` : "编辑…", "properties:list", liveSession, lineWidth);
        } else if (componentInstanceEditable) {
            const instance = selectedNode.componentInstanceProperties!;
            const summary = instance.extensionType === "ComboBox"
                ? `${instance.items?.length || 0} 项`
                : instance.extensionType === "ProgressBar" || instance.extensionType === "Slider"
                    ? `${instance.value} / ${instance.max}`
                    : "title" in instance
                        ? instance.title || "无标题"
                        : "滚动条";
            this.appendActionSection("ComponentInstance", instance.extensionType, "实例属性", `${summary} · 编辑…`, "properties:componentInstance", liveSession, lineWidth);
        }

        if (componentCustomPropertiesEditable) {
            this.appendActionSection("Custom", "自定义属性", "组件属性值", "编辑…", "properties:componentCustomValues", liveSession, lineWidth);
        }

        this.appendActionSection("Gear", "齿轮", `${gearCount} 个齿轮`, "编辑…", "display:gears", actionsEnabled && liveSession, lineWidth);
        this.appendActionSection("Relation", "关联", `${relationCount} 个关联`, "编辑…", "display:relations", actionsEnabled && liveSession, lineWidth);

        if (!groupEditable) {
            const effectPanel = fgui.UIPackage.createObject("Builder", "EffectPropsPanel").asCom;
            effectPanel.name = "commandEffectPanel";
            const blendModes = ["normal", "none", "add", "multiply", "screen", "erase"];
            this.fields.blendMode = effectPanel.getChild("blendMode").asComboBox;
            this.fields.blendMode.items = ["正常", "无", "叠加", "正片叠底", "屏幕", "擦除"];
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
            setActionEnabled(filterEdit, liveSession);
            this.bind(filterEdit, "properties:common");
            this.appendSection("Effect", "效果", effectPanel, lineWidth);
        }

        if (!groupEditable || selectedNode.groupProperties?.advanced) {
            const otherPanel = fgui.UIPackage.createObject("Builder", "EtcPropsPanel").asCom;
            otherPanel.name = "commandOtherPanel";
            otherPanel.getController("noTips").selectedIndex = 0;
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
        leading.text = String(selectedNode.textProperties.leading);
        letterSpacing.text = String(selectedNode.textProperties.letterSpacing);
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
        if (selectedNode.type === "GRichTextField") {
            const varsEnabled = panel.getChild("varsEnabled");
            varsEnabled.touchable = false;
            varsEnabled.grayed = true;
            varsEnabled.tooltips = "富文本节点不支持模板变量。";
        }

        const color = /^#[0-9a-f]{6}$/i.test(selectedNode.color) ? selectedNode.color : "#000000";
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

        for (const field of [textEditor.text, textEditor.font, textEditor.fontSize]) {
            const input = field.getTextField();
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
        const fontControl = panel.getChild("font").asCom;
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
        const fontSizeControl = panel.getChild("fontSize").asCom;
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
