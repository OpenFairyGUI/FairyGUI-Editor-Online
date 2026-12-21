import { findComponent } from "../commands/AuthoringTransactionSupport";
import {
    readLoader3DProperties,
    readLoaderProperties,
} from "../commands/HighRiskAuthoringTransactions";
import type {
    Loader3DEditableProperties,
    LoaderEditableProperties,
} from "../model/EditorCommand";
import {
    fairyGuiColorToRgbHex,
    replaceFairyGuiColorRgb,
} from "../runtime/FairyGuiColor";
import {
    addDialogBackground,
    addInspectorLine,
    bindColorInputWithPreset,
    bindModalDialogLifecycle,
    createInspectorButton,
    createInspectorTextInput,
    openBrowserColorPicker,
} from "../ui/EditorFormControls";
import type { PropertyEditorContext } from "./PropertyEditorContext";

export function showLoaderPropertiesEditor(options: PropertyEditorContext): void {
    const { selector, selectedNode } = options;
    const findLiveNode = () => selector
        ? findComponent(options.getWorkingProject(), selector)
            ?.displayList?.find((node) => node.id === selector.displayNodeId) || null
        : null;
    const liveNode = findLiveNode();
    if (!selector || !selectedNode || liveNode?.kind !== "loader") {
        options.setStatus("装载器属性不可用：请先选中一个装载器元件。");
        return;
    }

    const current = readLoaderProperties(liveNode);
    options.getActiveDialog()?.dispose();
    const dialog = new fgui.Window();
    dialog.modal = true;
    dialog.name = "desktopLoaderPropertiesDialog";
    const content = fgui.UIPackage.createObject("Builder", "ConfirmDialog").asCom;
    content.setSize(310, 450);
    addDialogBackground(content);
    const frame = content.getChild("frame");
    if (frame) frame.asLabel.title = `${selectedNode.name || selectedNode.id} · 装载器`;
    content.getChild("n2").visible = false;

    const panel = fgui.UIPackage.createObject("Builder", "LoaderPropsPanel").asCom;
    panel.name = "loaderPropertiesPanel";
    panel.setXY(20, 34);
    content.addChild(panel);
    const label = (name: string): fgui.GLabel => panel.getChild(name).asLabel;
    label("url").title = current.url;
    panel.getChild("clearOnPublish").asButton.selected = current.clearOnPublish;
    panel.getChild("autoSize").asButton.selected = current.autoSize;
    const fill = panel.getChild("fill").asComboBox;
    fill.items = ["无", "等比缩放", "等比缩放匹配高", "等比缩放匹配宽", "自由缩放", "等比缩放无黑边"];
    fill.selectedIndex = current.fill;
    panel.getChild("shrinkOnly").asButton.selected = current.shrinkOnly;
    panel.getController("align").selectedIndex = current.align;
    panel.getController("verticalAlign").selectedIndex = current.vAlign;
    label("frame").title = String(current.frame);
    panel.getChild("playing").asButton.selected = current.playing;
    const colorControl = panel.getChild("color").asButton;
    const colorSwatch = colorControl.getChild("n1").asGraph;
    colorControl.enabled = true;
    colorControl.tooltips = "点击选择颜色，或编辑右侧十六进制色值。";
    colorSwatch.fillColor = fairyGuiColorToRgbHex(current.color, "#ffffff");
    const colorInput = createInspectorTextInput(
        content,
        "loaderColorInput",
        165,
        196,
        120,
        current.color,
        true,
    );
    let disposeColorPicker: (() => void) | null = null;
    colorInput.on(Laya.Event.INPUT, options.eventOwner, () => {
        const value = colorInput.text.trim();
        if (/^#[0-9a-f]{6}(?:[0-9a-f]{2})?$/i.test(value)) {
            colorSwatch.fillColor = fairyGuiColorToRgbHex(value, "#ffffff");
        }
    });
    colorControl.onClick(options.eventOwner, () => {
        disposeColorPicker?.();
        const raw = colorInput.text.trim();
        const initialHex = fairyGuiColorToRgbHex(raw, "#ffffff");
        const dispose = openBrowserColorPicker({
            initialColor: initialHex,
            ariaLabel: "Loader color",
            anchor: colorControl,
            onInput: (nextColor) => {
                colorSwatch.fillColor = nextColor;
                colorInput.text = replaceFairyGuiColorRgb(raw, nextColor);
            },
            onClose: () => {
                if (disposeColorPicker === dispose) disposeColorPicker = null;
            },
        });
        disposeColorPicker = dispose;
    });
    const fillMethod = panel.getChild("fillMethod").asComboBox;
    fillMethod.items = ["无", "水平", "垂直", "90° 扇形", "180° 扇形", "360° 扇形"];
    fillMethod.selectedIndex = current.fillMethod;
    const fillOrigin = panel.getChild("fillOrigin").asComboBox;
    const fillClockwise = panel.getChild("fillClockwise").asButton;
    fillClockwise.selected = current.fillClockwise;
    label("fillAmount").title = String(current.fillMethod === 0 ? 100 : current.fillAmount * 100);
    const configureOrigin = (selectedIndex: number): void => {
        const method = fillMethod.selectedIndex;
        fillOrigin.items = method === 1
            ? ["左", "右"]
            : method === 2
                ? ["上", "下"]
                : method === 3
                    ? ["左上", "右上", "左下", "右下"]
                    : method >= 4
                        ? ["上", "下", "左", "右"]
                        : ["默认"];
        fillOrigin.selectedIndex = Math.min(Math.max(0, selectedIndex), fillOrigin.items.length - 1);
        fillClockwise.enabled = method >= 3;
    };
    configureOrigin(current.fillOrigin);
    fillMethod.on(fgui.Events.STATE_CHANGED, options.eventOwner, () => configureOrigin(0));

    const useResize = fgui.UIPackage.createObject("Basic", "Checkbox").asButton;
    useResize.name = "loaderUseResize";
    useResize.title = "自动调整大小";
    useResize.selected = current.useResize;
    useResize.setXY(20, 360);
    useResize.setSize(120, 20);
    content.addChild(useResize);
    const showErrorSign = fgui.UIPackage.createObject("Basic", "Checkbox").asButton;
    showErrorSign.name = "loaderShowErrorSign";
    showErrorSign.title = "显示错误标志";
    showErrorSign.selected = current.showErrorSign;
    showErrorSign.setXY(150, 360);
    showErrorSign.setSize(140, 20);
    content.addChild(showErrorSign);
    addInspectorLine(content, "loaderCommonBoundary", "缩放与滤镜请直接在右侧基本/效果面板中编辑。", 20, 388, 270, "#8ccf7e");

    const applyButton = createInspectorButton(content, "loaderPropertiesApply", "应用", 20, 418, 80);
    const saveButton = content.getChild("n1").asButton;
    saveButton.title = "保存";
    saveButton.setXY(115, 418);
    saveButton.setSize(80, 22);
    const closeButton = content.getChild("n3").asButton;
    closeButton.title = "关闭";
    closeButton.setXY(210, 418);
    closeButton.setSize(80, 22);
    content.setChildIndex(saveButton, content.numChildren - 1);
    content.setChildIndex(closeButton, content.numChildren - 1);

    const readProperties = (): LoaderEditableProperties | null => {
        const method = fillMethod.selectedIndex;
        const amountPercent = Number(label("fillAmount").title.trim());
        const properties: LoaderEditableProperties = {
            url: label("url").title.trim(),
            fill: fill.selectedIndex,
            shrinkOnly: panel.getChild("shrinkOnly").asButton.selected,
            autoSize: panel.getChild("autoSize").asButton.selected,
            useResize: useResize.selected,
            showErrorSign: showErrorSign.selected,
            align: panel.getController("align").selectedIndex,
            vAlign: panel.getController("verticalAlign").selectedIndex,
            frame: Number(label("frame").title.trim()),
            playing: panel.getChild("playing").asButton.selected,
            color: colorInput.text.trim(),
            fillMethod: method,
            fillOrigin: method === 0 ? 0 : fillOrigin.selectedIndex,
            fillClockwise: method === 0 || fillClockwise.selected,
            fillAmount: method === 0 ? 1 : amountPercent / 100,
            clearOnPublish: panel.getChild("clearOnPublish").asButton.selected,
        };
        if (
            properties.fill < 0
            || properties.align < 0
            || properties.vAlign < 0
            || !Number.isInteger(properties.frame)
            || properties.frame < 0
            || !/^#[0-9a-f]{6}(?:[0-9a-f]{2})?$/i.test(properties.color)
            || properties.fillMethod < 0
            || properties.fillOrigin < 0
            || !Number.isFinite(amountPercent)
            || amountPercent < 0
            || amountPercent > 100
        ) {
            options.setStatus("装载器的填充、对齐、帧号、颜色或填充比例无效。");
            return null;
        }
        return properties;
    };

    let busy = false;
    const apply = async (close: boolean): Promise<void> => {
        if (busy) return;
        const updated = readProperties();
        const node = findLiveNode();
        if (!updated || node?.kind !== "loader") return;
        if (JSON.stringify(readLoaderProperties(node)) === JSON.stringify(updated)) {
            options.setStatus("装载器属性未发生变更。");
            if (close) dialog.dispose();
            return;
        }
        busy = true;
        try {
            const applied = await options.applyCommand({
                kind: "setDisplayNodeProps",
                selector,
                props: { loaderProperties: updated },
            }, `loader properties ${selector.displayNodeId}`);
            if (!applied) return;
            options.setDebugAttribute(
                "data-fairy-editor-loader-properties",
                `${selector.displayNodeId}:${updated.fill}:${updated.fillMethod}:${updated.fillAmount}`,
            );
            if (close) dialog.dispose();
        } finally {
            busy = false;
        }
    };
    const loaderLifecycle = bindModalDialogLifecycle(dialog, {
        eventOwner: options.eventOwner,
        getActiveDialog: options.getActiveDialog,
        setActiveDialog: options.setActiveDialog,
        onDispose: () => {
            disposeColorPicker?.();
            disposeColorPicker = null;
        },
    });
    applyButton.onClick(options.eventOwner, () => void apply(false));
    saveButton.onClick(options.eventOwner, () => void apply(true));
    closeButton.onClick(options.eventOwner, () => {
        options.setStatus("已取消编辑装载器属性。");
        loaderLifecycle.close();
    });
    dialog.contentPane = content;
    dialog.show();
    dialog.centerOn(fgui.GRoot.inst, true);
    options.setActiveDialog(dialog);
    options.setDebugAttribute("data-fairy-editor-loader-properties-editor", selector.displayNodeId);
    options.setStatus(`正在编辑“${selectedNode.name || selectedNode.id}”的装载器属性。`);
}

export function showLoader3DPropertiesEditor(options: PropertyEditorContext): void {
    const { selector, selectedNode } = options;
    const findLiveNode = () => selector
        ? findComponent(options.getWorkingProject(), selector)
            ?.displayList?.find((node) => node.id === selector.displayNodeId) || null
        : null;
    const liveNode = findLiveNode();
    if (!selector || !selectedNode || liveNode?.kind !== "loader3D") {
        options.setStatus("3D 装载器属性不可用：请先选中一个 3D 装载器元件。");
        return;
    }

    const current = readLoader3DProperties(liveNode);
    options.getActiveDialog()?.dispose();
    const dialog = new fgui.Window();
    dialog.modal = true;
    dialog.name = "desktopLoader3DPropertiesDialog";
    const content = fgui.UIPackage.createObject("Builder", "ConfirmDialog").asCom;
    content.setSize(310, 348);
    addDialogBackground(content);
    const frame = content.getChild("frame");
    if (frame) frame.asLabel.title = `${selectedNode.name || selectedNode.id} · 3D 装载器`;
    content.getChild("n2").visible = false;

    const panel = fgui.UIPackage.createObject("Builder", "Loader3DPropsPanel").asCom;
    panel.name = "loader3DPropertiesPanel";
    panel.setXY(20, 34);
    content.addChild(panel);
    const urlLabel = panel.getChild("url").asLabel;
    urlLabel.title = current.url;
    panel.getChild("clearOnPublish").asButton.selected = current.clearOnPublish;
    panel.getChild("autoSize").asButton.selected = current.autoSize;
    const fill = panel.getChild("fill").asComboBox;
    fill.items = ["无", "等比缩放", "等比缩放匹配高", "等比缩放匹配宽", "自由缩放", "等比缩放无黑边"];
    fill.selectedIndex = current.fill;
    panel.getChild("shrinkOnly").asButton.selected = current.shrinkOnly;
    panel.getController("align").selectedIndex = current.align;
    panel.getController("verticalAlign").selectedIndex = current.vAlign;
    panel.getChild("playing").asButton.selected = current.playing;
    panel.getChild("loop").asButton.selected = current.loop;
    let colorValue = current.color || "#FFFFFF";
    const disposeColor = bindColorInputWithPreset(panel.getChild("color"), {
        eventOwner: options.eventOwner,
        getColor: () => colorValue,
        setColor: (hex) => { colorValue = hex; },
        ariaLabel: "3D 装载器颜色",
        tooltipsPrefix: "颜色",
    });
    for (const name of ["animationName", "frame", "skinName"]) {
        panel.getChild(name).visible = false;
    }
    const animationInput = createInspectorTextInput(
        content,
        "loader3DAnimationName",
        107,
        198,
        152,
        current.animationName,
        true,
    );
    const frameInput = createInspectorTextInput(content, "loader3DFrame", 107, 227, 58, String(current.frame), true);
    const skinInput = createInspectorTextInput(content, "loader3DSkinName", 107, 257, 152, current.skinName, true);

    const applyButton = createInspectorButton(content, "loader3DPropertiesApply", "应用", 20, 308, 80);
    const saveButton = content.getChild("n1").asButton;
    saveButton.title = "保存";
    saveButton.setXY(115, 308);
    saveButton.setSize(80, 22);
    const closeButton = content.getChild("n3").asButton;
    closeButton.title = "关闭";
    closeButton.setXY(210, 308);
    closeButton.setSize(80, 22);
    content.setChildIndex(saveButton, content.numChildren - 1);
    content.setChildIndex(closeButton, content.numChildren - 1);

    const readProperties = (): Loader3DEditableProperties | null => {
        const properties: Loader3DEditableProperties = {
            url: urlLabel.title.trim(),
            fill: fill.selectedIndex,
            shrinkOnly: panel.getChild("shrinkOnly").asButton.selected,
            autoSize: panel.getChild("autoSize").asButton.selected,
            align: panel.getController("align").selectedIndex,
            vAlign: panel.getController("verticalAlign").selectedIndex,
            animationName: animationInput.text.trim(),
            skinName: skinInput.text.trim(),
            playing: panel.getChild("playing").asButton.selected,
            frame: Number(frameInput.text.trim()),
            loop: panel.getChild("loop").asButton.selected,
            color: colorValue.trim(),
            clearOnPublish: panel.getChild("clearOnPublish").asButton.selected,
        };
        if (
            properties.fill < 0
            || properties.align < 0
            || properties.vAlign < 0
            || !Number.isInteger(properties.frame)
            || properties.frame < 0
            || !/^#[0-9a-f]{6}(?:[0-9a-f]{2})?$/i.test(properties.color)
        ) {
            options.setStatus("3D 装载器的填充、对齐、帧号或颜色无效。");
            return null;
        }
        return properties;
    };

    let busy = false;
    const apply = async (close: boolean): Promise<void> => {
        if (busy) return;
        const updated = readProperties();
        const node = findLiveNode();
        if (!updated || node?.kind !== "loader3D") return;
        if (JSON.stringify(readLoader3DProperties(node)) === JSON.stringify(updated)) {
            options.setStatus("3D 装载器属性未发生变更。");
            if (close) dialog.dispose();
            return;
        }
        busy = true;
        try {
            const applied = await options.applyCommand({
                kind: "setDisplayNodeProps",
                selector,
                props: { loader3DProperties: updated },
            }, `Loader3D properties ${selector.displayNodeId}`);
            if (!applied) return;
            options.setDebugAttribute(
                "data-fairy-editor-loader3d-properties",
                `${selector.displayNodeId}:${updated.fill}:${updated.animationName}:${updated.frame}:${updated.clearOnPublish}`,
            );
            if (close) dialog.dispose();
        } finally {
            busy = false;
        }
    };
    const loader3DLifecycle = bindModalDialogLifecycle(dialog, {
        eventOwner: options.eventOwner,
        getActiveDialog: options.getActiveDialog,
        setActiveDialog: options.setActiveDialog,
        onDispose: disposeColor,
    });
    applyButton.onClick(options.eventOwner, () => void apply(false));
    saveButton.onClick(options.eventOwner, () => void apply(true));
    closeButton.onClick(options.eventOwner, () => {
        options.setStatus("已取消编辑 3D 装载器属性。");
        loader3DLifecycle.close();
    });
    dialog.contentPane = content;
    dialog.show();
    dialog.centerOn(fgui.GRoot.inst, true);
    options.setActiveDialog(dialog);
    options.setDebugAttribute("data-fairy-editor-loader3d-properties-editor", selector.displayNodeId);
    options.setStatus(`正在编辑“${selectedNode.name || selectedNode.id}”的 3D 装载器属性。`);
}
