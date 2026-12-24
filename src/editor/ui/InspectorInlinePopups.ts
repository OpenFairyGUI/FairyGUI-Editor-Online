import type { ComponentEditableProperties } from "../model/EditorCommand";
import {
    RELATION_TYPE_DEFINITIONS,
    formatRelationSummaryZh,
    toggleRelationPercentState,
    toggleRelationTitleState,
    type ObjectPickCandidate,
} from "../runtime/RelationTypeMapping";
import {
    bindDropdownPickerButton,
    createInspectorButton,
    disposeGObject,
    setActionEnabled,
} from "./EditorFormControls";
import type { EditorNumericInput } from "./EditorUiExtensions";
import {
    clampPopupInsideRoot,
    configureInlineCombo,
    configureInlineNumeric,
    configureInlineTextInput,
    configureInlineToggle,
    getDisplayNodeKindIconUrl,
} from "./InspectorInlineControls";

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
