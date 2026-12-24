import type {
    ComponentInstanceEditableProperties,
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
import { EDITOR_NUMERIC_COMMIT_EVENT } from "../runtime/DesktopNumericStep";
import type { ObjectPickCandidate, ObjectPickRequest } from "../runtime/RelationTypeMapping";
import { bindDropdownPickerButton, setActionEnabled, setOverflowButtonTitle } from "./EditorFormControls";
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

export interface InlineDisplayPageControllerFields {
    read: () => string;
}

export function configureInlineNumeric(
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

export function configureInlineTextInput(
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

export function configureInlineToggle(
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

export function configureInlineCombo(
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

export function getFillOriginItems(method: number): string[] {
    if (method === 0) return ["(无)"];
    if (method === 1) return ["左", "右"];
    if (method === 2) return ["上", "下"];
    if (method === 3) return ["左上", "右上", "左下", "右下"];
    return ["上", "下", "左", "右"];
}

export const LOADER_FILL_TYPE_LABELS = ["无", "等比缩放", "等比缩放匹配高", "等比缩放匹配宽", "自由缩放", "等比缩放无黑边"];
export const LOADER_FILL_TYPE_VALUES = ["0", "1", "2", "3", "4", "5"];

export function syncFillControls(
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

export function formatMarginSummary(margin: { top: number; bottom: number; left: number; right: number }): string {
    return `${margin.top},${margin.bottom},${margin.left},${margin.right}`;
}

export function clampPopupInsideRoot(popup: fgui.GComponent): void {
    const maxX = Math.max(4, fgui.GRoot.inst.width - popup.width - 4);
    const maxY = Math.max(4, fgui.GRoot.inst.height - popup.height - 4);
    popup.setXY(
        Math.max(4, Math.min(Math.round(popup.x), maxX)),
        Math.max(4, Math.min(Math.round(popup.y), maxY)),
    );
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

export function getDisplayNodeKindIconUrl(kind: string): string {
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
