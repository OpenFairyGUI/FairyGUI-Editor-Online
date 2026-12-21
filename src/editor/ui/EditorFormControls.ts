import {
    EditorNumericInput,
    EditorTextInput,
    type EditorNumericInputOptions,
} from "./EditorUiExtensions";

export function addDialogBackground(content: fgui.GComponent, color = "#303030"): void {
    const frameBackground = content.getChild("frame")?.asCom?.getChild("n0");
    if (frameBackground)
        frameBackground.visible = false;
    const background = new fgui.GGraph();
    background.name = "desktopDialogBackground";
    background.touchable = false;
    background.setSize(content.width, content.height);
    background.drawRect(0, "#000000", color);
    content.addChildAt(background, 0);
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
    list.addChild(button);
    return button;
}

export function setOverflowText(target: fgui.GTextField, value: string): void {
    const maybeLabel = target as unknown as { getTextField?: () => fgui.GTextField };
    const textField = typeof maybeLabel.getTextField === "function" ? maybeLabel.getTextField() : target;
    target.text = value;
    textField.singleLine = true;
    textField.displayObject.overflow = Laya.Text.ELLIPSIS;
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

function measureButtonTextWidth(title: fgui.GTextField, value: string): number {
    const prevAutoSize = title.autoSize;
    title.autoSize = fgui.AutoSizeType.Both;
    title.ensureSizeCorrect?.();
    const measured = Number.isFinite(title.textWidth) ? Math.ceil(title.textWidth) : 0;
    title.autoSize = prevAutoSize;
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
    if (menu.contentPane) {
        fgui.GRoot.inst?.hidePopup(menu.contentPane);
    }
    menu.dispose();
}

export interface BrowserColorPickerOptions {
    initialColor: string;
    ariaLabel: string;
    dataAttributes?: Record<string, string>;
    onInput: (color: string) => void;
    onChange?: (color: string) => void;
    onClose?: () => void;
}

export function openBrowserColorPicker(options: BrowserColorPickerOptions): () => void {
    const input = document.createElement("input");
    input.type = "color";
    input.value = /^#[0-9a-f]{6}$/i.test(options.initialColor) ? options.initialColor : "#000000";
    input.setAttribute("aria-label", options.ariaLabel);
    for (const [attribute, value] of Object.entries(options.dataAttributes || {})) {
        input.setAttribute(attribute, value);
    }
    input.style.position = "fixed";
    input.style.left = "-100px";
    input.style.top = "-100px";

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
            if (!isObjectDisposed(dialog)) dialog.dispose();
        }
    };
    const onUndisplay = (): void => {
        if (closed) return;
        closed = true;
        try {
            runCleanup();
        } finally {
            queueMicrotask(() => {
                if (!isObjectDisposed(dialog)) dialog.dispose();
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
        if (swatch) swatch.fillColor = hex;
        colorControl.tooltips = options.tooltipsPrefix ? `${options.tooltipsPrefix}：${hex}` : hex;
    };
    applySwatch(options.getColor());
    const openPicker = (): void => {
        disposePicker?.();
        const cleanup = openBrowserColorPicker({
            initialColor: options.getColor(),
            ariaLabel: options.ariaLabel,
            dataAttributes: options.dataAttributes,
            onInput: (nextColor) => {
                options.setColor(nextColor);
                applySwatch(nextColor);
            },
            onChange: (nextColor) => {
                options.setColor(nextColor);
                applySwatch(nextColor);
                options.onCommit?.(nextColor);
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
                options.setColor(preset.value);
                applySwatch(preset.value);
                options.onCommit?.(preset.value);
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
