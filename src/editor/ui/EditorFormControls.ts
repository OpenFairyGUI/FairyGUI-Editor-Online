import {
    fairyGuiColorToRgbHex,
    replaceFairyGuiColorRgb,
} from "../runtime/FairyGuiColor";
import { disposeCascadingPopupMenu } from "./EditorCascadingPopupMenu";
import {
    EditorNumericInput,
    EditorTextInput,
    type EditorNumericInputOptions,
} from "./EditorUiExtensions";

export function addDialogBackground(content: fgui.GComponent, color = "#303030"): void {
    const frameBackground = content.getChild("frame")?.asCom?.getChild("n0");
    if (frameBackground) {
        frameBackground.visible = true;
    }
    const background = new fgui.GGraph();
    background.name = "desktopDialogBackground";
    background.touchable = false;
    if (frameBackground) {
        background.setXY(1, 23);
        background.setSize(Math.max(1, content.width - 2), Math.max(1, content.height - 24));
    } else {
        background.setSize(content.width, content.height);
    }
    background.drawRect(0, "#000000", color);
    content.addChildAt(background, 0);
}

export function prepareFixedConfirmDialog(
    title: string,
    width: number,
    height: number,
    options?: string | {
        backgroundColor?: string;
        keepHint?: boolean;
        keepButtons?: boolean;
    },
): fgui.GComponent {
    const resolved = typeof options === "string"
        ? { backgroundColor: options, keepHint: false, keepButtons: false }
        : {
            backgroundColor: options?.backgroundColor ?? "#303030",
            keepHint: options?.keepHint ?? false,
            keepButtons: options?.keepButtons ?? false,
        };
    const content = fgui.UIPackage.createObject("Builder", "ConfirmDialog").asCom;
    content.relations?.clearAll?.();
    content.setSize(width, height);
    const frame = content.getChild("frame");
    if (frame) {
        frame.relations?.clearAll?.();
        frame.setXY(0, 0);
        frame.setSize(width, height);
        frame.asLabel.title = title;
    }
    addDialogBackground(content, resolved.backgroundColor);
    for (const childName of ["n1", "n2", "n3"]) {
        const child = content.getChild(childName);
        if (!child) continue;
        child.relations?.clearAll?.();
        if (childName === "n2") {
            child.visible = resolved.keepHint;
        } else {
            child.visible = resolved.keepButtons;
        }
    }
    return content;
}

export function createDialogSectionCard(
    parent: fgui.GComponent,
    name: string,
    title: string,
    x: number,
    y: number,
    width: number,
    height: number,
): fgui.GComponent {
    const card = new fgui.GComponent();
    card.name = name;
    card.setXY(x, y);
    card.setSize(width, height);

    const borderBg = new fgui.GGraph();
    borderBg.name = `${name}Bg`;
    borderBg.touchable = false;
    borderBg.setXY(0, 0);
    borderBg.setSize(width, height);
    borderBg.drawRect(1, "#262626", "#383838");
    card.addChild(borderBg);

    const headerBg = new fgui.GGraph();
    headerBg.name = `${name}HeaderBg`;
    headerBg.touchable = false;
    headerBg.setXY(1, 1);
    headerBg.setSize(Math.max(1, width - 2), 23);
    headerBg.drawRect(0, "#000000", "#424242");
    card.addChild(headerBg);

    const headerDivider = new fgui.GGraph();
    headerDivider.name = `${name}HeaderDivider`;
    headerDivider.touchable = false;
    headerDivider.setXY(1, 24);
    headerDivider.setSize(Math.max(1, width - 2), 1);
    headerDivider.drawRect(0, "#000000", "#292828");
    card.addChild(headerDivider);

    const titleField = new fgui.GTextField();
    titleField.name = `${name}Title`;
    titleField.touchable = false;
    titleField.fontSize = 12;
    titleField.bold = true;
    titleField.color = "#d8d8d8";
    titleField.singleLine = true;
    titleField.valign = "middle";
    titleField.setXY(10, 2);
    titleField.setSize(Math.max(1, width - 20), 20);
    titleField.text = title;
    card.addChild(titleField);

    parent.addChild(card);
    return card;
}

export function addDialogFooterDivider(
    parent: fgui.GComponent,
    name: string,
    x: number,
    y: number,
    width: number,
): fgui.GGraph {
    const divider = new fgui.GGraph();
    divider.name = name;
    divider.touchable = false;
    divider.setXY(x, y);
    divider.setSize(width, 1);
    divider.drawRect(0, "#292828", "#292828");
    parent.addChild(divider);
    return divider;
}

export function addInspectorLine(
    list: fgui.GComponent,
    name: string,
    text: string,
    x: number,
    y: number,
    width: number,
    color: string,
): fgui.GTextField {
    const line = new fgui.GTextField();
    line.name = name;
    line.fontSize = 12;
    line.color = color;
    line.singleLine = true;
    line.text = text;
    line.setXY(x, y);
    line.setSize(width, 20);
    list.addChild(line);
    return line;
}

export function createInspectorTextInput(
    list: fgui.GComponent,
    name: string,
    x: number,
    y: number,
    width: number,
    text: string,
    editable: boolean,
): fgui.GTextInput {
    const inputHost = fgui.UIPackage.createObject("Basic", "TextInput") as EditorTextInput;
    inputHost.name = name;
    inputHost.setXY(x, y);
    inputHost.setSize(width, 20);
    inputHost.touchable = editable;
    inputHost.grayed = !editable;
    list.addChild(inputHost);

    const input = inputHost.input;
    input.text = text;
    input.fontSize = 12;
    input.color = editable ? "#bdbdbd" : "#878787";
    input.editable = editable;
    return input;
}

export function createInspectorNumericInput(
    list: fgui.GComponent,
    name: string,
    x: number,
    y: number,
    width: number,
    text: string,
    editable: boolean,
    options: EditorNumericInputOptions = {},
): EditorNumericInput {
    const input = fgui.UIPackage.createObject("Basic", "NumericInput") as EditorNumericInput;
    input.name = name;
    input.setXY(x, y);
    input.setSize(width, 20);
    input.touchable = editable;
    input.grayed = !editable;
    input.text = text;
    input.titleFontSize = 12;
    input.titleColor = editable ? "#bdbdbd" : "#878787";
    input.editable = editable;
    input.configure(options);
    list.addChild(input);
    return input;
}

export function createInspectorButton(
    list: fgui.GComponent,
    name: string,
    title: string,
    x: number,
    y: number,
    width: number,
): fgui.GButton {
    const button = fgui.UIPackage.createObject("Basic", "TextButton").asButton;
    button.name = name;
    button.title = title;
    button.setXY(x, y);
    button.setSize(width, 22);
    const titleField = button.getTextField?.() || button.getChild("title")?.asTextField;
    if (titleField) {
        if (typeof fgui.AutoSizeType?.None === "number") {
            titleField.autoSize = fgui.AutoSizeType.None;
        }
        titleField.singleLine = true;
        titleField.align = "center";
        titleField.valign = "middle";
        titleField.setXY(2, 1);
        titleField.setSize(Math.max(1, width - 4), 20);
        if (titleField.displayObject && typeof Laya !== "undefined" && Laya.Text?.ELLIPSIS) {
            titleField.displayObject.overflow = Laya.Text.ELLIPSIS;
        }
    }
    list.addChild(button);
    return button;
}

export function createDialogButton(
    list: fgui.GComponent,
    name: string,
    title: string,
    x: number,
    y: number,
    width: number,
    height = 25,
): fgui.GButton {
    const button = fgui.UIPackage.createObject("Basic", "Button").asButton;
    button.name = name;
    button.title = title;
    button.setXY(x, y);
    button.setSize(width, height);
    list.addChild(button);
    return button;
}

export function setOverflowText(target: fgui.GTextField, value: string): void {
    const maybeLabel = target as unknown as { getTextField?: () => fgui.GTextField };
    const textField = typeof maybeLabel.getTextField === "function" ? maybeLabel.getTextField() : target;
    const fixedWidth = textField.width;
    const fixedHeight = textField.height;
    if (
        typeof fgui !== "undefined"
        && typeof fgui.AutoSizeType?.None === "number"
        && fixedWidth > 0
        && (
            textField.autoSize === fgui.AutoSizeType.Both
            || textField.autoSize === fgui.AutoSizeType.Height
        )
    ) {
        textField.autoSize = fgui.AutoSizeType.None;
        if (fixedHeight > 0 && typeof textField.setSize === "function") {
            textField.setSize(fixedWidth, fixedHeight);
        }
    }
    if (!textField.singleLine) textField.singleLine = true;
    if (textField.displayObject && typeof Laya !== "undefined" && Laya.Text?.ELLIPSIS) {
        if (textField.displayObject.overflow !== Laya.Text.ELLIPSIS) {
            textField.displayObject.overflow = Laya.Text.ELLIPSIS;
        }
    }
    if (target.text !== value) target.text = value;
    target.tooltips = value;
}

export function setOverflowButtonTitle(button: fgui.GButton, value: string): void {
    button.title = value;
    button.tooltips = value;
    const rawTitle = button.getChild("title") as (fgui.GObject & { getTextField?: () => fgui.GTextField }) | null;
    const title = rawTitle && typeof rawTitle.getTextField === "function"
        ? rawTitle.getTextField()
        : rawTitle?.asTextField;
    if (title) title.displayObject.overflow = Laya.Text.ELLIPSIS;
}

function estimateSingleLineTextWidth(target: fgui.GTextField, value: string): number {
    const fontSize = target.fontSize || 12;
    let units = 0;
    for (const character of value) {
        if (/\s/.test(character)) units += 0.45;
        else if (/[\u2e80-\u9fff\uf900-\ufaff]/u.test(character)) units += 1.15;
        else if (/[A-Z0-9]/.test(character)) units += 0.78;
        else units += 0.68;
    }
    return Math.ceil(units * fontSize);
}

export function measureButtonTextWidth(title: fgui.GTextField, value: string): number {
    const prevAutoSize = title.autoSize;
    const prevOverflow = title.displayObject?.overflow;
    if (title.displayObject && typeof Laya !== "undefined" && Laya.Text?.VISIBLE) {
        title.displayObject.overflow = Laya.Text.VISIBLE;
    }
    title.autoSize = fgui.AutoSizeType.Both;
    title.ensureSizeCorrect?.();
    const measured = Number.isFinite(title.textWidth) ? Math.ceil(title.textWidth) : 0;
    title.autoSize = prevAutoSize;
    if (title.displayObject && prevOverflow !== undefined) {
        title.displayObject.overflow = prevOverflow;
    }
    return Math.max(measured, estimateSingleLineTextWidth(title, value));
}

export function sizeButtonToTitle(button: fgui.GButton, value: string, minWidth = 0): void {
    button.relations?.clearAll?.();
    setOverflowButtonTitle(button, value);
    const title = button.getChild("title")?.asTextField;
    if (!title) return;
    title.singleLine = true;
    const textWidth = measureButtonTextWidth(title, value);
    title.autoSize = fgui.AutoSizeType.None;
    const width = Math.max(minWidth, title.x + textWidth + 16);
    button.setSize(width, button.height);
    title.setSize(Math.max(1, width - title.x - 4), title.height);
    title.displayObject.overflow = Laya.Text.ELLIPSIS;
    title.ensureSizeCorrect?.();
}

export function fitSingleRowButtons(list: fgui.GList, gap = 2): void {
    list.layout = fgui.ListLayoutType.SingleRow;
    list.columnGap = gap;
    const buttons = Array.from({ length: list.numChildren }, (_, index) => list.getChildAt(index).asButton);
    if (buttons.length === 0) return;
    const naturalWidths = buttons.map((button) => {
        button.relations?.clearAll?.();
        const title = button.getChild("title")?.asTextField;
        return title
            ? title.x + measureButtonTextWidth(title, button.title || "") + 16
            : button.width;
    });
    const available = Math.max(1, list.width - gap * (buttons.length - 1));
    const cap = naturalWidths.reduce((sum, width) => sum + width, 0) > available
        ? Math.max(1, Math.floor(available / buttons.length))
        : Number.POSITIVE_INFINITY;
    for (let index = 0; index < buttons.length; index += 1) {
        const button = buttons[index];
        const width = Math.min(naturalWidths[index], cap);
        button.setSize(width, button.height);
        const title = button.getChild("title")?.asTextField;
        if (title) {
            title.autoSize = fgui.AutoSizeType.None;
            title.singleLine = true;
            title.setSize(Math.max(1, width - title.x - 4), title.height);
            title.displayObject.overflow = Laya.Text.ELLIPSIS;
            title.ensureSizeCorrect?.();
        }
    }
}

export function reflowNestedGroups(container: fgui.GComponent): void {
    const groups: fgui.GGroup[] = [];
    for (let index = 0; index < container.numChildren; index += 1) {
        const child = container.getChildAt(index) as unknown as Partial<fgui.GGroup>;
        if (
            child
            && typeof child.setBoundsChangedFlag === "function"
            && typeof child.ensureBoundsCorrect === "function"
        ) {
            groups.push(child as fgui.GGroup);
        }
    }
    for (let pass = 0; pass < 2; pass += 1) {
        for (const group of groups) {
            group.setBoundsChangedFlag(true);
            group.ensureBoundsCorrect();
        }
    }
}

export function setActionEnabled(button: fgui.GButton, enabled: boolean): void {
    button.grayed = !enabled;
    button.touchable = enabled;
}

export function createInspectorCheckButton(
    list: fgui.GComponent,
    name: string,
    title: string,
    x: number,
    y: number,
    width: number,
    selected: boolean,
    onToggle: () => void,
    eventOwner: object,
): { host: fgui.GComponent; button: fgui.GButton } {
    const host = new fgui.GComponent();
    host.name = `${name}Host`;
    host.opaque = true;
    host.touchable = true;
    host.setXY(x, y);
    host.setSize(width, 20);
    host.onClick(eventOwner, onToggle);
    list.addChild(host);

    const button = fgui.UIPackage.createObject("Basic", "Checkbox").asButton;
    button.name = name;
    button.title = title;
    button.selected = selected;
    button.touchable = false;
    button.setXY(0, 0);
    button.setSize(width, 20);
    host.addChild(button);
    return { host, button };
}

export function createTimelineComboBox(
    parent: fgui.GComponent,
    name: string,
    x: number,
    y: number,
    width: number,
    items: string[],
    values: string[],
    selectedIndex: number,
): fgui.GComboBox {
    const combo = fgui.UIPackage.createObject("Basic", "ComboBox").asComboBox;
    combo.name = name;
    combo.setXY(x, y);
    combo.setSize(width, 20);
    combo.items = items;
    combo.values = values;
    combo.selectedIndex = selectedIndex;
    combo.visibleItemCount = Math.min(12, items.length);
    parent.addChild(combo);
    return combo;
}

export function disposePopupMenu(menu: fgui.PopupMenu | null | undefined): void {
    if (!menu) return;
    disposeCascadingPopupMenu(menu);
    if (menu.contentPane) {
        fgui.GRoot.inst?.hidePopup(menu.contentPane);
    }
    menu.dispose();
}

export interface BrowserColorPickerOptions {
    initialColor: string;
    ariaLabel: string;
    anchor?: fgui.GObject | null;
    dataAttributes?: Record<string, string>;
    onInput: (color: string) => void;
    onChange?: (color: string) => void;
    onClose?: () => void;
}

function resolveColorPickerViewportRect(
    anchor?: fgui.GObject | null,
): { left: number; top: number; width: number; height: number } | null {
    const stage = typeof Laya !== "undefined" ? Laya.stage : null;
    const stageWidth = Number(stage?.width || 0);
    const stageHeight = Number(stage?.height || 0);
    const canvas = (
        typeof Laya !== "undefined"
        && (Laya as unknown as { Browser?: { mainCanvas?: { source?: HTMLCanvasElement } } }).Browser?.mainCanvas?.source
    ) || (
        typeof document !== "undefined" && typeof document.querySelector === "function"
            ? document.querySelector("canvas")
            : null
    );
    const canvasRect = canvas && typeof canvas.getBoundingClientRect === "function"
        ? canvas.getBoundingClientRect()
        : null;
    const viewportWidth = typeof window !== "undefined" && Number.isFinite(window.innerWidth) && window.innerWidth > 0
        ? window.innerWidth
        : (canvasRect?.width || stageWidth || 0);
    const viewportHeight = typeof window !== "undefined" && Number.isFinite(window.innerHeight) && window.innerHeight > 0
        ? window.innerHeight
        : (canvasRect?.height || stageHeight || 0);

    const scaleX = canvasRect && stageWidth > 0 ? canvasRect.width / stageWidth : 1;
    const scaleY = canvasRect && stageHeight > 0 ? canvasRect.height / stageHeight : 1;
    const offsetLeft = canvasRect ? canvasRect.left : 0;
    const offsetTop = canvasRect ? canvasRect.top : 0;

    let stageX: number | null = null;
    let stageY: number | null = null;
    let width = 24;
    let height = 20;

    if (anchor && !isObjectDisposed(anchor) && typeof anchor.localToGlobal === "function") {
        const topLeft = anchor.localToGlobal(0, 0);
        const anchorWidth = Math.max(1, Number(anchor.width || 0));
        const anchorHeight = Math.max(1, Number(anchor.height || 0));
        const bottomRight = anchor.localToGlobal(anchorWidth, anchorHeight);
        if (topLeft && Number.isFinite(topLeft.x) && Number.isFinite(topLeft.y)) {
            stageX = topLeft.x;
            stageY = topLeft.y;
            if (bottomRight && Number.isFinite(bottomRight.x) && Number.isFinite(bottomRight.y)) {
                width = Math.max(16, Math.round(Math.abs(bottomRight.x - topLeft.x) * scaleX));
                height = Math.max(16, Math.round(Math.abs(bottomRight.y - topLeft.y) * scaleY));
            } else {
                width = Math.max(16, Math.round(anchorWidth * scaleX));
                height = Math.max(16, Math.round(anchorHeight * scaleY));
            }
        }
    }

    if (stageX === null || stageY === null) {
        const mouseX = Number(stage?.mouseX);
        const mouseY = Number(stage?.mouseY);
        if (Number.isFinite(mouseX) && Number.isFinite(mouseY) && (mouseX > 0 || mouseY > 0)) {
            stageX = mouseX - 12;
            stageY = mouseY - 10;
        }
    }

    if (stageX === null || stageY === null) return null;

    let left = Math.round(offsetLeft + stageX * scaleX);
    let top = Math.round(offsetTop + stageY * scaleY);
    if (viewportWidth > 0) {
        left = Math.max(8, Math.min(Math.max(8, viewportWidth - width - 8), left));
    }
    if (viewportHeight > 0) {
        top = Math.max(8, Math.min(Math.max(8, viewportHeight - height - 8), top));
    }
    return { left, top, width, height };
}

export function openBrowserColorPicker(options: BrowserColorPickerOptions): () => void {
    const input = document.createElement("input");
    input.type = "color";
    input.value = fairyGuiColorToRgbHex(options.initialColor, "#000000");
    input.setAttribute("aria-label", options.ariaLabel);
    for (const [attribute, value] of Object.entries(options.dataAttributes || {})) {
        input.setAttribute(attribute, value);
    }
    const rect = resolveColorPickerViewportRect(options.anchor);
    input.style.position = "fixed";
    input.style.left = `${rect ? rect.left : 8}px`;
    input.style.top = `${rect ? rect.top : 8}px`;
    input.style.width = `${rect ? rect.width : 24}px`;
    input.style.height = `${rect ? rect.height : 20}px`;
    input.style.opacity = "0";
    input.style.pointerEvents = "none";
    input.style.padding = "0";
    input.style.margin = "0";
    input.style.border = "0";
    input.style.zIndex = "2147483647";

    let disposed = false;
    const cleanup = (): void => {
        if (disposed) return;
        disposed = true;
        input.removeEventListener("input", onInput);
        input.removeEventListener("change", onChange);
        input.removeEventListener("cancel", onCancel);
        input.remove();
        options.onClose?.();
    };
    const onInput = (): void => {
        if (disposed) return;
        options.onInput(input.value);
    };
    const onChange = (): void => {
        if (disposed) return;
        const color = input.value;
        cleanup();
        options.onChange?.(color);
    };
    const onCancel = (): void => {
        cleanup();
    };
    input.addEventListener("input", onInput);
    input.addEventListener("change", onChange);
    input.addEventListener("cancel", onCancel);
    document.body.appendChild(input);
    if (typeof input.offsetWidth === "number") void input.offsetWidth;
    input.click();
    return cleanup;
}

export interface ModalDialogLifecycleOptions {
    eventOwner: object;
    getActiveDialog?: () => fgui.Window | null;
    setActiveDialog?: (dialog: fgui.Window | null) => void;
    onDispose?: () => void;
}

export interface ModalDialogLifecycle {
    isDisposed(): boolean;
    close(): void;
}

function isObjectDisposed(target: fgui.GObject): boolean {
    return target.isDisposed === true
        || (target as unknown as { disposed?: boolean }).disposed === true;
}

export function disposeGObject(target: fgui.GObject | null | undefined): void {
    if (target && !isObjectDisposed(target)) {
        target.dispose();
    }
}

export function bindModalDialogLifecycle(
    dialog: fgui.Window,
    options: ModalDialogLifecycleOptions,
): ModalDialogLifecycle {
    let closed = false;
    const hasStageKeyEvents = typeof Laya !== "undefined"
        && Boolean(Laya.stage)
        && Boolean(Laya.Event?.KEY_DOWN);
    const onStageKeyDown = (event: Laya.Event): void => {
        if (closed || event.key !== "Escape") return;
        if (typeof fgui !== "undefined" && fgui.GRoot?.inst?.hasAnyPopup) {
            fgui.GRoot.inst.hidePopup();
            event.preventDefault?.();
            event.stopPropagation?.();
            return;
        }
        if (typeof fgui !== "undefined" && fgui.GRoot?.inst?.getTopWindow?.() === dialog) {
            event.preventDefault?.();
            event.stopPropagation?.();
            close();
        }
    };
    const runCleanup = (): void => {
        if (hasStageKeyEvents) Laya.stage.off(Laya.Event.KEY_DOWN, options.eventOwner, onStageKeyDown);
        if (options.getActiveDialog?.() === dialog) {
            options.setActiveDialog?.(null);
        }
        options.onDispose?.();
    };
    const close = (): void => {
        if (closed) return;
        closed = true;
        try {
            runCleanup();
        } finally {
            disposeGObject(dialog);
        }
    };
    const onUndisplay = (): void => {
        if (closed) return;
        closed = true;
        try {
            runCleanup();
        } finally {
            queueMicrotask(() => {
                disposeGObject(dialog);
            });
        }
    };
    dialog.on(Laya.Event.UNDISPLAY, options.eventOwner, onUndisplay);
    if (hasStageKeyEvents) Laya.stage.on(Laya.Event.KEY_DOWN, options.eventOwner, onStageKeyDown);
    return {
        isDisposed: () => closed || isObjectDisposed(dialog),
        close,
    };
}

export interface DropdownPickerOption {
    label: string;
    value: string;
}

export function bindDropdownPickerButton(
    host: fgui.GObject | null | undefined,
    options: {
        eventOwner: object;
        getOptions: () => DropdownPickerOption[];
        getValue: () => string;
        onSelect: (value: string) => void;
        emptyLabel?: string;
        tooltips?: string;
    },
): () => void {
    if (!host) return () => undefined;
    let activeMenu: fgui.PopupMenu | null = null;
    const label = host.asLabel;
    const emptyLabel = options.emptyLabel ?? "(无)";
    const syncDisplay = (value: string): void => {
        if (label) label.title = value;
        host.tooltips = options.tooltips || value || emptyLabel;
    };
    syncDisplay(options.getValue());
    const onClick = (event?: Laya.Event): void => {
        event?.stopPropagation?.();
        if (!host.touchable || host.grayed) return;
        disposePopupMenu(activeMenu);
        const menu = new fgui.PopupMenu();
        activeMenu = menu;
        const current = options.getValue();
        const entries = options.getOptions();
        const hasEmpty = entries.some((entry) => entry.value === "");
        const allEntries = hasEmpty ? entries : [{ label: emptyLabel, value: "" }, ...entries];
        for (const entry of allEntries) {
            const item = menu.addItem(entry.label, () => {
                syncDisplay(entry.value);
                options.onSelect(entry.value);
            });
            item.name = `pickerOption_${entry.value || "empty"}`;
            menu.setItemCheckable(item.name, true);
            menu.setItemChecked(item.name, entry.value === current);
        }
        menu.show(host);
    };
    host.onClick(options.eventOwner, onClick);
    return () => {
        host.offClick(options.eventOwner, onClick);
        disposePopupMenu(activeMenu);
        activeMenu = null;
    };
}

const DEFAULT_COLOR_PRESETS: Array<{ label: string; value: string }> = [
    { label: "纯黑 (#000000)", value: "#000000" },
    { label: "纯白 (#ffffff)", value: "#ffffff" },
    { label: "暖灰 (#bdbdbd)", value: "#bdbdbd" },
    { label: "强调蓝 (#3399ff)", value: "#3399ff" },
    { label: "警示红 (#e06c75)", value: "#e06c75" },
    { label: "成功绿 (#6cc070)", value: "#6cc070" },
];

export function bindFontSizeInput(
    host: fgui.GObject | null | undefined,
    options: {
        eventOwner: object;
        value: number;
        editable: boolean;
        presets?: number[];
        onCommit?: (fontSize: number) => void;
    },
): {
    getValue: () => number;
    setValue: (value: number) => void;
    dispose: () => void;
} {
    const fallback = {
        getValue: () => options.value,
        setValue: () => undefined,
        dispose: () => undefined,
    };
    if (!host) return fallback;
    const com = host.asCom;
    const titleObj = com.getChild("title");
    const btn = com.getChild("btn");
    let current = Math.max(1, Math.round(options.value || 12));
    let activeMenu: fgui.PopupMenu | null = null;
    const syncText = (next: number): void => {
        current = Math.max(1, Math.min(512, Math.round(next || 12)));
        if (titleObj) titleObj.text = String(current);
        else com.text = String(current);
    };
    syncText(current);
    host.touchable = options.editable;
    host.grayed = !options.editable;
    const numericInput = titleObj as unknown as {
        configure?: (cfg: { integer?: boolean; min?: number; max?: number }) => void;
        editable?: boolean;
        titleColor?: string;
        input?: fgui.GTextInput;
        displayObject?: Laya.Sprite;
    } | null;
    if (numericInput) {
        numericInput.configure?.({ integer: true, min: 1, max: 512 });
        if ("editable" in numericInput) numericInput.editable = options.editable;
        if ("titleColor" in numericInput) numericInput.titleColor = options.editable ? "#bdbdbd" : "#878787";
    }
    const readFromText = (): void => {
        const parsed = Number((titleObj?.text ?? com.text ?? "").trim());
        if (Number.isFinite(parsed) && parsed > 0) {
            current = Math.max(1, Math.min(512, Math.round(parsed)));
            syncText(current);
            options.onCommit?.(current);
        } else {
            syncText(current);
        }
    };
    const onKeyDown = (event: Laya.Event): void => {
        if (event.key === "Enter" && numericInput?.input?.nativeInput) {
            numericInput.input.nativeInput.focus = false;
        }
    };
    const onBtnClick = (event?: Laya.Event): void => {
        event?.stopPropagation?.();
        if (!options.editable) return;
        disposePopupMenu(activeMenu);
        const menu = new fgui.PopupMenu();
        activeMenu = menu;
        const sizes = options.presets?.length ? options.presets : [...DEFAULT_FONT_SIZE_PRESETS];
        for (const size of sizes) {
            menu.addItem(`${size} px`, () => {
                syncText(size);
                options.onCommit?.(current);
            });
        }
        menu.show(btn || host);
    };
    if (options.editable) {
        numericInput?.input?.on(Laya.Event.BLUR, options.eventOwner, readFromText);
        numericInput?.input?.on(Laya.Event.KEY_DOWN, options.eventOwner, onKeyDown);
        numericInput?.displayObject?.on("editorNumericCommit", options.eventOwner, readFromText);
        btn?.onClick(options.eventOwner, onBtnClick);
    }
    return {
        getValue: () => {
            const parsed = Number((titleObj?.text ?? com.text ?? "").trim());
            return Number.isFinite(parsed) && parsed > 0 ? Math.max(1, Math.min(512, Math.round(parsed))) : current;
        },
        setValue: syncText,
        dispose: () => {
            numericInput?.input?.off(Laya.Event.BLUR, options.eventOwner, readFromText);
            numericInput?.input?.off(Laya.Event.KEY_DOWN, options.eventOwner, onKeyDown);
            numericInput?.displayObject?.off("editorNumericCommit", options.eventOwner, readFromText);
            btn?.offClick(options.eventOwner, onBtnClick);
            disposePopupMenu(activeMenu);
            activeMenu = null;
        },
    };
}

export function bindColorInputWithPreset(
    colorControl: fgui.GObject | null | undefined,
    options: {
        eventOwner: object;
        getColor: () => string;
        setColor: (hex: string) => void;
        ariaLabel: string;
        presets?: Array<{ label: string; value: string }>;
        dataAttributes?: Record<string, string>;
        onCommit?: (hex: string) => void;
        tooltipsPrefix?: string;
    },
): () => void {
    if (!colorControl) return () => undefined;
    const colorCom = colorControl.asCom;
    const swatch = colorCom.getChild("n1")?.asGraph || null;
    const arrow = colorCom.getChild("arrow");
    let activeMenu: fgui.PopupMenu | null = null;
    let disposePicker: (() => void) | null = null;
    let suppressButtonClick = false;
    const applySwatch = (hex: string): void => {
        if (swatch) swatch.fillColor = fairyGuiColorToRgbHex(hex, "#ffffff");
        colorControl.tooltips = options.tooltipsPrefix ? `${options.tooltipsPrefix}：${hex}` : hex;
    };
    applySwatch(options.getColor());
    const openPicker = (): void => {
        disposePicker?.();
        const cleanup = openBrowserColorPicker({
            initialColor: fairyGuiColorToRgbHex(options.getColor(), "#000000"),
            ariaLabel: options.ariaLabel,
            anchor: colorControl,
            dataAttributes: options.dataAttributes,
            onInput: (nextColor) => {
                const merged = replaceFairyGuiColorRgb(options.getColor(), nextColor);
                options.setColor(merged);
                applySwatch(merged);
            },
            onChange: (nextColor) => {
                const merged = replaceFairyGuiColorRgb(options.getColor(), nextColor);
                options.setColor(merged);
                applySwatch(merged);
                options.onCommit?.(merged);
            },
            onClose: () => {
                if (disposePicker === cleanup) disposePicker = null;
            },
        });
        disposePicker = cleanup;
    };
    const onArrowClick = (event?: Laya.Event): void => {
        event?.stopPropagation?.();
        if (!colorControl.touchable || colorControl.grayed) return;
        suppressButtonClick = true;
        disposePopupMenu(activeMenu);
        const menu = new fgui.PopupMenu();
        activeMenu = menu;
        const presets = options.presets?.length ? options.presets : DEFAULT_COLOR_PRESETS;
        for (const preset of presets) {
            menu.addItem(preset.label, () => {
                const merged = replaceFairyGuiColorRgb(options.getColor(), preset.value);
                options.setColor(merged);
                applySwatch(merged);
                options.onCommit?.(merged);
            });
        }
        menu.addSeperator();
        menu.addItem("打开浏览器取色器…", openPicker);
        menu.show(arrow || colorControl);
    };
    const onButtonClick = (): void => {
        if (suppressButtonClick) {
            suppressButtonClick = false;
            return;
        }
        if (!colorControl.touchable || colorControl.grayed) return;
        openPicker();
    };
    if (arrow) {
        arrow.tooltips = "颜色快捷预设";
        arrow.onClick(options.eventOwner, onArrowClick);
    }
    colorControl.onClick(options.eventOwner, onButtonClick);
    return () => {
        arrow?.offClick(options.eventOwner, onArrowClick);
        colorControl.offClick(options.eventOwner, onButtonClick);
        disposePopupMenu(activeMenu);
        activeMenu = null;
        disposePicker?.();
        disposePicker = null;
    };
}

export const DEFAULT_FONT_SIZE_PRESETS = [12, 14, 16, 18, 20, 24, 28, 32, 36, 48];

export function bindFontSizePresetButton(
    fontSizeControl: fgui.GObject | null | undefined,
    options: {
        eventOwner: object;
        presets?: number[];
        onSelect: (size: number) => void;
    },
): () => void {
    const arrow = fontSizeControl?.asCom?.getChild("btn");
    if (!fontSizeControl || !arrow) return () => undefined;
    let activeMenu: fgui.PopupMenu | null = null;
    arrow.tooltips = "字号快捷预设";
    const onClick = (event?: Laya.Event): void => {
        event?.stopPropagation?.();
        if (!fontSizeControl.touchable || fontSizeControl.grayed) return;
        disposePopupMenu(activeMenu);
        const menu = new fgui.PopupMenu();
        activeMenu = menu;
        const sizes = options.presets?.length ? options.presets : DEFAULT_FONT_SIZE_PRESETS;
        for (const size of sizes) {
            menu.addItem(`${size}`, () => {
                fontSizeControl.asLabel.title = String(size);
                options.onSelect(size);
            });
        }
        menu.show(arrow);
    };
    arrow.onClick(options.eventOwner, onClick);
    return () => {
        arrow.offClick(options.eventOwner, onClick);
        disposePopupMenu(activeMenu);
        activeMenu = null;
    };
}

const SPINNER_DOT_COUNT = 8;
const SPINNER_ROTATION_STEP_DEG = 6;

export interface EditorLoadingSpinnerHandle {
    readonly object: fgui.GGraph;
    start(): void;
    stop(): void;
    dispose(): void;
}

/**
 * Draws a crisp segmented circular spinner in FairyGUI/Laya WebGL graphics
 * and rotates it on Laya.timer.frameLoop with symmetric teardown.
 */
export function createEditorLoadingSpinner(size = 24): EditorLoadingSpinnerHandle {
    const spinner = new fgui.GGraph();
    spinner.name = "editorLoadingSpinner";
    spinner.touchable = false;
    spinner.setSize(size, size);
    spinner.setPivot(0.5, 0.5, true);

    const graphics = (spinner.displayObject as unknown as {
        graphics?: {
            clear?: () => void;
            drawCircle?: (x: number, y: number, radius: number, fillColor: string) => void;
        };
    })?.graphics;
    if (graphics && typeof graphics.drawCircle === "function") {
        graphics.clear?.();
        const center = size / 2;
        const orbitRadius = Math.max(4, size * 0.34);
        const dotRadius = Math.max(1.4, size * 0.095);
        for (let i = 0; i < SPINNER_DOT_COUNT; i += 1) {
            const angle = (i / SPINNER_DOT_COUNT) * Math.PI * 2;
            const x = center + Math.cos(angle) * orbitRadius;
            const y = center + Math.sin(angle) * orbitRadius;
            const alpha = (0.2 + ((i + 1) / SPINNER_DOT_COUNT) * 0.8).toFixed(2);
            graphics.drawCircle(x, y, dotRadius, `rgba(224,232,240,${alpha})`);
        }
    }

    let running = false;
    let disposed = false;
    const owner = {};
    const tick = (): void => {
        if (disposed || spinner.isDisposed) {
            stop();
            return;
        }
        spinner.rotation = (spinner.rotation + SPINNER_ROTATION_STEP_DEG) % 360;
    };
    const start = (): void => {
        if (disposed || running || typeof Laya === "undefined" || typeof Laya.timer?.frameLoop !== "function") return;
        running = true;
        Laya.timer.frameLoop(1, owner, tick);
    };
    const stop = (): void => {
        if (!running) return;
        running = false;
        if (typeof Laya !== "undefined" && typeof Laya.timer?.clear === "function") {
            Laya.timer.clear(owner, tick);
        }
    };
    const dispose = (): void => {
        if (disposed) return;
        stop();
        disposed = true;
    };
    return { object: spinner, start, stop, dispose };
}
