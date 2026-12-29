import type {
    DesktopCanvasCustomArrangeMode,
    DesktopCanvasCustomArrangeOptions,
} from "../runtime/DesktopCanvasInteraction";
import type { DesktopConsoleEntry, DesktopConsoleLevel } from "../runtime/DesktopConsoleLog";
import {
    EDITOR_NUMERIC_COMMIT_EVENT,
    stepEditorNumericValue,
    type EditorNumericStepOptions,
} from "../runtime/DesktopNumericStep";
import {
    registerEditorResourceDropTarget,
    resolveEditorResourceUrl,
    type EditorResourceDescriptor,
    type EditorResourceUrlResolver,
} from "../runtime/EditorResourceInputBridge";
import {
    createEditorLoadingSpinner,
    type EditorLoadingSpinnerHandle,
} from "./EditorFormControls";
import {
    clearEditorCursor,
    clearEditorCursorOwner,
    EDITOR_CURSORS,
    setEditorCursor,
} from "../runtime/EditorCursorManager";

let numericInputCursorOwnerSequence = 0;

export type EditorNumericInputOptions = EditorNumericStepOptions;
export {
    createEditorLoadingSpinner,
    EDITOR_NUMERIC_COMMIT_EVENT,
    stepEditorNumericValue,
    type EditorLoadingSpinnerHandle,
    type EditorResourceDescriptor,
    type EditorResourceUrlResolver,
};

export class EditorTextInput extends fgui.GLabel {
    private clearButton: fgui.GObject | null = null;
    private editButton: fgui.GObject | null = null;
    private expandedDialog: fgui.Window | null = null;

    get input(): fgui.GTextInput {
        const textField = this.getTextField();
        if (!(textField instanceof fgui.GTextInput)) {
            throw new Error(`${this.name || "EditorTextInput"} must contain a GTextInput title.`);
        }
        return textField;
    }

    get trimmedText(): string {
        return this.text.trim();
    }

    get promptText(): string {
        return this.input.promptText;
    }

    set promptText(value: string) {
        this.input.promptText = value;
    }

    protected override constructExtension(buffer: fgui.ByteBuffer): void {
        super.constructExtension(buffer);
        this.clearButton = this.getChild("clear");
        if (this.clearButton) {
            this.clearButton.onClick(this, this.clear);
            this.input.on(Laya.Event.INPUT, this, this.syncClearButton);
            this.syncClearButton();
        }
        this.editButton = this.getChild("textEdit");
        if (this.editButton) {
            this.editButton.tooltips = "展开编辑多行文本";
            this.editButton.onClick(this, this.openExpandedTextDialog);
        }
    }

    override dispose(): void {
        this.disposeExpandedDialog();
        if (this.clearButton) {
            this.clearButton.offClick(this, this.clear);
            this.input.off(Laya.Event.INPUT, this, this.syncClearButton);
        }
        if (this.editButton) {
            this.editButton.offClick(this, this.openExpandedTextDialog);
            this.editButton = null;
        }
        super.dispose();
    }

    private clear(): void {
        this.text = "";
        this.syncClearButton();
        this.input.displayObject.event(Laya.Event.INPUT);
        this.input.displayObject.event(Laya.Event.BLUR);
    }

    private syncClearButton(): void {
        if (this.clearButton) this.clearButton.visible = this.text.length > 0;
    }

    private disposeExpandedDialog(): void {
        const dialog = this.expandedDialog;
        if (!dialog) return;
        this.expandedDialog = null;
        if (!dialog.isDisposed) dialog.dispose();
    }

    private openExpandedTextDialog(event?: Laya.Event): void {
        event?.stopPropagation?.();
        if (!this.touchable || this.grayed || !this.input.editable) return;
        this.disposeExpandedDialog();
        const dialog = new fgui.Window();
        dialog.modal = true;
        dialog.name = "desktopExpandedTextInputDialog";
        const content = fgui.UIPackage.createObject("Builder", "TextInputDialog").asCom;
        dialog.contentPane = content;
        content.getController("c1").selectedIndex = 1;
        content.setSize(442, 453);
        const frame = content.getChild("frame");
        if (frame) frame.asLabel.title = "编辑文本";
        const editorHost = content.getChild("input") as EditorTextInput;
        const editorInput = editorHost.input;
        editorInput.text = this.text;
        let closed = false;
        const close = (commit: boolean): void => {
            if (closed) return;
            closed = true;
            const nextValue = editorInput.text;
            if (this.expandedDialog === dialog) this.expandedDialog = null;
            if (!dialog.isDisposed) dialog.dispose();
            if (commit && !this.isDisposed && this.text !== nextValue) {
                this.text = nextValue;
                this.syncClearButton();
                this.input.displayObject.event(Laya.Event.INPUT);
                this.input.displayObject.event(Laya.Event.BLUR);
            }
        };
        content.getChild("ok").asButton.onClick(this, () => close(true));
        content.getChild("cancel").asButton.onClick(this, () => close(false));
        editorInput.on(Laya.Event.KEY_DOWN, this, (keyEvent: Laya.Event) => {
            if (keyEvent.key === "Escape") {
                keyEvent.stopPropagation();
                close(false);
            } else if (keyEvent.key === "Enter" && (keyEvent.ctrlKey || keyEvent.metaKey)) {
                keyEvent.stopPropagation();
                close(true);
            }
        });
        dialog.on(Laya.Event.UNDISPLAY, this, () => close(false));
        this.expandedDialog = dialog;
        dialog.show();
        editorInput.requestFocus();
    }
}

export class EditorListItemInput extends fgui.GLabel {
    private editController: fgui.Controller | null = null;
    private editInput: fgui.GTextInput | null = null;
    private valueBeforeEdit = "";

    override get title(): string {
        if (this.editController?.selectedIndex === 1 && this.editInput) {
            return this.editInput.text;
        }
        return super.title;
    }

    override set title(value: string) {
        const next = String(value ?? "");
        super.title = next;
        if (this.editInput && this.editInput.text !== next) {
            this.editInput.text = next;
        }
    }

    override get text(): string {
        return this.title;
    }

    override set text(value: string) {
        this.title = value;
    }

    protected override constructExtension(buffer: fgui.ByteBuffer): void {
        super.constructExtension(buffer);
        this.editController = this.getController("c1");
        const inputChild = this.getChild("input");
        this.editInput = inputChild instanceof fgui.GTextInput ? inputChild : null;
        if (this.editController && this.editInput) {
            this.onClick(this, this.beginEdit);
            this.editInput.on(Laya.Event.INPUT, this, this.onInputChanged);
            this.editInput.on(Laya.Event.BLUR, this, this.commitEdit);
            this.editInput.on(Laya.Event.KEY_DOWN, this, this.onInputKeyDown);
        }
    }

    override dispose(): void {
        if (this.editInput) {
            this.offClick(this, this.beginEdit);
            this.editInput.off(Laya.Event.INPUT, this, this.onInputChanged);
            this.editInput.off(Laya.Event.BLUR, this, this.commitEdit);
            this.editInput.off(Laya.Event.KEY_DOWN, this, this.onInputKeyDown);
        }
        super.dispose();
    }

    private beginEdit(): void {
        if (!this.editController || !this.editInput) return;
        if (this.editController.selectedIndex === 1) return;
        this.valueBeforeEdit = super.title;
        this.editInput.text = super.title;
        this.editController.selectedIndex = 1;
        this.editInput.requestFocus();
    }

    private onInputChanged(): void {
        if (!this.editInput) return;
        super.title = this.editInput.text;
    }

    private onInputKeyDown(event: Laya.Event): void {
        if (!this.editController || !this.editInput) return;
        if (event.key === "Enter") {
            event.stopPropagation();
            this.commitEdit();
        } else if (event.key === "Escape") {
            event.stopPropagation();
            this.editInput.text = this.valueBeforeEdit;
            super.title = this.valueBeforeEdit;
            this.editController.selectedIndex = 0;
        }
    }

    private commitEdit(): void {
        if (!this.editController || !this.editInput) return;
        super.title = this.editInput.text;
        this.editController.selectedIndex = 0;
    }
}

interface NumericScrubState {
    touchId: number;
    startStageX: number;
    startValue: number;
    startText: string;
    moved: boolean;
}

export class EditorNumericInput extends EditorTextInput {
    private integer = false;
    private min = Number.NEGATIVE_INFINITY;
    private max = Number.POSITIVE_INFINITY;
    private step = 0;
    private prefixLabel: fgui.GObject | null = null;
    private scrubState: NumericScrubState | null = null;
    private readonly cursorOwner = `numeric-scrub-${++numericInputCursorOwnerSequence}`;

    get optionalNumber(): number | undefined {
        if (!this.trimmedText) return undefined;
        const value = Number(this.trimmedText);
        if (
            !Number.isFinite(value)
            || (this.integer && !Number.isInteger(value))
            || value < this.min
            || value > this.max
        ) {
            return Number.NaN;
        }
        return value;
    }

    get numberValue(): number {
        return this.optionalNumber ?? Number.NaN;
    }

    configure(options: EditorNumericInputOptions = {}): this {
        this.integer = options.integer ?? false;
        this.min = options.min ?? Number.NEGATIVE_INFINITY;
        this.max = options.max ?? Number.POSITIVE_INFINITY;
        this.step = options.step ?? 0;
        return this;
    }

    setNumber(value: number): void {
        this.text = String(value);
    }

    protected override constructExtension(buffer: fgui.ByteBuffer): void {
        super.constructExtension(buffer);
        this.on(Laya.Event.MOUSE_WHEEL, this, this.onNumericMouseWheel);
        this.on(Laya.Event.MOUSE_DOWN, this, this.onNumericMouseDown);
        this.on(Laya.Event.MOUSE_MOVE, this, this.onNumericMouseMove);
        this.on(Laya.Event.ROLL_OUT, this, this.onPrefixOut);
        this.prefixLabel = this.getChild("n5");
    }

    override dispose(): void {
        this.cancelScrub(false);
        clearEditorCursorOwner(this.cursorOwner);
        this.off(Laya.Event.MOUSE_WHEEL, this, this.onNumericMouseWheel);
        this.off(Laya.Event.MOUSE_DOWN, this, this.onNumericMouseDown);
        this.off(Laya.Event.MOUSE_MOVE, this, this.onNumericMouseMove);
        this.off(Laya.Event.ROLL_OUT, this, this.onPrefixOut);
        this.prefixLabel = null;
        super.dispose();
    }

    private isInteractive(): boolean {
        return this.touchable && !this.grayed && this.input.editable;
    }

    private getStepOptions(): EditorNumericInputOptions {
        return {
            integer: this.integer,
            min: this.min,
            max: this.max,
            step: this.step > 0 ? this.step : undefined,
        };
    }

    private isScrubHoverZone(event: Laya.Event): boolean {
        if (!this.isInteractive()) return false;
        if (event.altKey) return true;
        if (!this.prefixLabel) return false;
        const local = this.globalToLocal(event.stageX, event.stageY);
        return local.x >= 0 && local.x <= 18 && local.y >= 0 && local.y <= this.height;
    }

    private onNumericMouseMove(event: Laya.Event): void {
        if (this.scrubState) return;
        if (this.isScrubHoverZone(event)) {
            setEditorCursor("hover", this.cursorOwner, EDITOR_CURSORS.scrubHorizontal);
        } else {
            clearEditorCursor("hover", this.cursorOwner);
        }
    }

    private onPrefixOut(): void {
        clearEditorCursor("hover", this.cursorOwner);
    }

    private onNumericMouseWheel(event: Laya.Event): void {
        if (!this.isInteractive()) return;
        const focused = fgui.GRoot.inst.focus === this.input;
        if (!focused && !event.altKey) return;
        const delta = Number(event.delta || 0);
        if (!delta) return;
        event.preventDefault();
        event.stopPropagation();
        const direction = delta < 0 ? 1 : -1;
        const multiplier = event.shiftKey ? 10 : 1;
        const current = Number.isFinite(this.numberValue) ? this.numberValue : 0;
        const next = stepEditorNumericValue(current, direction * multiplier, this.getStepOptions());
        if (next === current && this.trimmedText !== "") return;
        this.setNumber(next);
        this.input.displayObject.event(Laya.Event.INPUT);
        this.displayObject.event(EDITOR_NUMERIC_COMMIT_EVENT);
    }

    private onNumericMouseDown(event: Laya.Event): void {
        if (!this.isInteractive() || event.button !== 0) return;
        const local = this.globalToLocal(event.stageX, event.stageY);
        const onPrefix = Boolean(this.prefixLabel && local.x >= 0 && local.x <= 18);
        if (!onPrefix && !event.altKey) return;
        event.stopPropagation();
        const current = Number.isFinite(this.numberValue) ? this.numberValue : 0;
        this.scrubState = {
            touchId: event.touchId,
            startStageX: event.stageX,
            startValue: current,
            startText: this.text,
            moved: false,
        };
        setEditorCursor("drag", this.cursorOwner, EDITOR_CURSORS.scrubHorizontal);
        Laya.stage.on(Laya.Event.MOUSE_MOVE, this, this.onScrubMove);
        Laya.stage.on(Laya.Event.MOUSE_UP, this, this.onScrubUp);
        Laya.stage.on(Laya.Event.KEY_DOWN, this, this.onScrubKeyDown);
    }

    private onScrubMove(event: Laya.Event): void {
        const state = this.scrubState;
        if (!state || event.touchId !== state.touchId) return;
        const dx = event.stageX - state.startStageX;
        if (!state.moved && Math.abs(dx) < 3) return;
        state.moved = true;
        const pixelsPerStep = event.shiftKey ? 1 : 3;
        const steps = Math.trunc(dx / pixelsPerStep);
        const next = stepEditorNumericValue(state.startValue, steps, this.getStepOptions());
        if (this.text !== String(next)) {
            this.setNumber(next);
            this.input.displayObject.event(Laya.Event.INPUT);
        }
    }

    private onScrubUp(event: Laya.Event): void {
        const state = this.scrubState;
        if (!state || event.touchId !== state.touchId) return;
        const moved = state.moved;
        const changed = this.text !== state.startText;
        this.cancelScrub(false);
        if (moved && changed) {
            this.displayObject.event(EDITOR_NUMERIC_COMMIT_EVENT);
        }
    }

    private onScrubKeyDown(event: Laya.Event): void {
        if (event.key !== "Escape" || !this.scrubState) return;
        event.preventDefault();
        event.stopPropagation();
        this.cancelScrub(true);
    }

    private cancelScrub(restore: boolean): void {
        const state = this.scrubState;
        if (!state) return;
        this.scrubState = null;
        clearEditorCursor("drag", this.cursorOwner);
        Laya.stage.off(Laya.Event.MOUSE_MOVE, this, this.onScrubMove);
        Laya.stage.off(Laya.Event.MOUSE_UP, this, this.onScrubUp);
        Laya.stage.off(Laya.Event.KEY_DOWN, this, this.onScrubKeyDown);
        if (restore) {
            this.text = state.startText;
            this.input.displayObject.event(Laya.Event.INPUT);
        }
    }
}

export class EditorResourceInput extends EditorTextInput {
    private unregisterDropTarget: (() => void) | null = null;

    override get text(): string {
        return super.text;
    }

    override set text(value: string) {
        super.text = value;
        this.refreshResourceTooltip();
    }

    override get title(): string {
        return super.title;
    }

    override set title(value: string) {
        super.title = value;
        this.refreshResourceTooltip();
    }

    getDropBounds(): { x: number; y: number; width: number; height: number } | null {
        if (!this.displayObject.displayedInStage || !this.visible || !this.touchable || this.grayed) return null;
        if (!this.input.editable) return null;
        const bounds = this.localToGlobalRect(0, 0, this.width, this.height);
        return { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height };
    }

    applyDroppedResourceUrl(url: string): void {
        this.title = url;
        this.input.displayObject.event(Laya.Event.INPUT);
        this.input.displayObject.event(Laya.Event.BLUR);
    }

    protected override constructExtension(buffer: fgui.ByteBuffer): void {
        super.constructExtension(buffer);
        this.unregisterDropTarget = registerEditorResourceDropTarget(this);
        this.input.on(Laya.Event.INPUT, this, this.refreshResourceTooltip);
        this.input.on(Laya.Event.BLUR, this, this.refreshResourceTooltip);
        this.refreshResourceTooltip();
    }

    override dispose(): void {
        this.unregisterDropTarget?.();
        this.unregisterDropTarget = null;
        this.input.off(Laya.Event.INPUT, this, this.refreshResourceTooltip);
        this.input.off(Laya.Event.BLUR, this, this.refreshResourceTooltip);
        super.dispose();
    }

    refreshResourceTooltip(): void {
        const raw = this.trimmedText;
        if (!raw) {
            this.tooltips = "拖入资源库资源或输入 ui:// 资源 URL";
            return;
        }
        const resolved = resolveEditorResourceUrl(raw);
        this.tooltips = resolved ? resolved.tooltip : raw;
    }
}

export class EditorTooltipsWin extends fgui.GLabel {
    override get text(): string {
        return super.text;
    }

    override set text(value: string) {
        super.text = value;
        const title = this.getTextField();
        title.ensureSizeCorrect();
        this.setSize(
            Math.max(40, Math.ceil(title.textWidth) + 10),
            Math.max(30, Math.ceil(title.height) + 10),
        );
    }
}

export class EditorIconLoader extends fgui.GLoader {
    override setup_beforeAdd(buffer: fgui.ByteBuffer, beginPos: number): void {
        super.setup_beforeAdd(buffer, beginPos);
        if (this.name !== "icon") return;
        this.fill = fgui.LoaderFillType.Scale;
        this.shrinkOnly = true;
    }

    protected override loadExternal(): void {
        const targetUrl = this.url;
        if (!targetUrl) return;
        void fgui.AssetProxy.inst.load(targetUrl, Laya.Loader.IMAGE).then((tex: Laya.Texture | null) => {
            if (this.isDisposed || this.url !== targetUrl) return;
            if (tex != null) this.onExternalLoadSuccess(tex);
            else this.onExternalLoadFailed();
        }).catch(() => {
            if (!this.isDisposed && this.url === targetUrl) {
                this.onExternalLoadFailed();
            }
        });
    }
}

export class EditorCustomArrangePanel extends fgui.GComponent {
    private modeController!: fgui.Controller;
    private lineSpacingInput!: EditorNumericInput;
    private columnSpacingInput!: EditorNumericInput;
    private columnCountInput!: EditorNumericInput;

    get okButton(): fgui.GObject {
        return this.getChild("ok");
    }

    get mode(): DesktopCanvasCustomArrangeMode {
        return (["rows", "columns", "table"] as const)[this.modeController.selectedIndex] || "rows";
    }

    protected override onConstruct(): void {
        super.onConstruct();
        this.modeController = this.getController("c1");
        this.lineSpacingInput = this.requireNumericInput("lineSpacing").configure({ integer: true });
        this.columnSpacingInput = this.requireNumericInput("columnSpacing").configure({ integer: true });
        this.columnCountInput = this.requireNumericInput("columnCount").configure({ integer: true, min: 1 });
    }

    setOptions(mode: DesktopCanvasCustomArrangeMode, options: DesktopCanvasCustomArrangeOptions): void {
        this.modeController.selectedIndex = ["rows", "columns", "table"].indexOf(mode);
        this.lineSpacingInput.setNumber(options.lineSpacing);
        this.columnSpacingInput.setNumber(options.columnSpacing);
        this.columnCountInput.setNumber(options.columnCount);
    }

    readOptions(): DesktopCanvasCustomArrangeOptions | null {
        const options = {
            columnCount: this.columnCountInput.numberValue,
            columnSpacing: this.columnSpacingInput.numberValue,
            lineSpacing: this.lineSpacingInput.numberValue,
        };
        return Object.values(options).every(Number.isFinite) ? options : null;
    }

    private requireNumericInput(name: string): EditorNumericInput {
        const child = this.getChild(name);
        if (!(child instanceof EditorNumericInput)) {
            throw new Error(`CustomArrangePanel/${name} must use the registered NumericInput extension.`);
        }
        return child;
    }
}

const CONSOLE_LEVEL_INDEX: Record<DesktopConsoleLevel, number> = {
    info: 0,
    warning: 1,
    error: 2,
};

let editorWindowAutoCenterRegistered = false;
let editorPopupMenuShortcutPatched = false;

export class EditorPopupMenuItem extends fgui.GButton {
    protected override constructExtension(buffer: fgui.ByteBuffer): void {
        super.constructExtension(buffer);
        const shortcut = this.getChild("shortcut");
        if (shortcut) shortcut.text = "";
        const arrow = this.getChild("arrow");
        if (arrow) arrow.visible = false;
    }
}

const WAITING_DIALOG_COMPACT_WIDTH = 400;
const WAITING_DIALOG_COMPACT_HEIGHT = 80;
const WAITING_DIALOG_CARD_HEIGHT = 56;
const WAITING_DIALOG_DEFAULT_TEXT = "正在加载，请稍候…";

/**
 * Runtime extension for Builder/WaitingDialog. Supports both:
 * 1) Native FairyGUI modal wait overlays (GRoot.showModalWait / Window.showModalWait),
 *    where the component is stretched to fill the root or window contentArea with a dimmed scrim.
 * 2) Direct compact waiting dialogs (400x80) used by publish/import actions.
 */
export class EditorWaitingDialog extends fgui.GComponent {
    private scrim: fgui.GGraph | null = null;
    private cardBackground: fgui.GGraph | null = null;
    private borderGraph: fgui.GObject | null = null;
    private titleField: fgui.GTextField | null = null;
    private cancelButton: fgui.GButton | null = null;
    private spinner: EditorLoadingSpinnerHandle | null = null;
    private messageText = WAITING_DIALOG_DEFAULT_TEXT;
    private overlayMode = false;

    override get text(): string {
        return this.titleField?.text ?? this.messageText;
    }

    override set text(value: string) {
        const normalized = typeof value === "string" && value.trim()
            ? value.trim()
            : WAITING_DIALOG_DEFAULT_TEXT;
        this.messageText = normalized;
        this.applyTitleText(normalized);
    }

    protected override onConstruct(): void {
        super.onConstruct();
        this.borderGraph = this.getChild("n1");
        this.titleField = this.getChild("title")?.asTextField || null;
        this.cancelButton = this.getChild("cancel")?.asButton || null;
        if (this.titleField) {
            this.titleField.relations?.clearAll?.();
            this.titleField.fontSize = 13;
            this.titleField.color = "#e6e6e6";
            this.titleField.singleLine = true;
            if (typeof fgui.AutoSizeType?.None === "number") {
                this.titleField.autoSize = fgui.AutoSizeType.None;
            }
            if (this.titleField.displayObject && typeof Laya !== "undefined" && Laya.Text?.ELLIPSIS) {
                this.titleField.displayObject.overflow = Laya.Text.ELLIPSIS;
            }
            if (this.titleField.text) {
                this.messageText = this.titleField.text;
            }
        }

        const scrim = new fgui.GGraph();
        scrim.name = "waitingModalScrim";
        scrim.visible = false;
        this.addChildAt(scrim, 0);
        this.scrim = scrim;

        const cardBg = new fgui.GGraph();
        cardBg.name = "waitingCardBackground";
        this.addChildAt(cardBg, 1);
        this.cardBackground = cardBg;

        this.spinner = createEditorLoadingSpinner(22);
        this.addChild(this.spinner.object);

        this.displayObject?.on?.(Laya.Event.DISPLAY, this, this.onWaitingDisplay);
        this.displayObject?.on?.(Laya.Event.UNDISPLAY, this, this.onWaitingUndisplay);
        this.syncWaitingLayout();
        if (this.onStage) {
            this.spinner.start();
        }
    }

    protected override handleSizeChanged(): void {
        super.handleSizeChanged();
        this.syncWaitingLayout();
    }

    override dispose(): void {
        this.displayObject?.off?.(Laya.Event.DISPLAY, this, this.onWaitingDisplay);
        this.displayObject?.off?.(Laya.Event.UNDISPLAY, this, this.onWaitingUndisplay);
        this.spinner?.dispose();
        this.spinner = null;
        this.scrim = null;
        this.cardBackground = null;
        this.borderGraph = null;
        this.titleField = null;
        this.cancelButton = null;
        super.dispose();
    }

    private onWaitingDisplay(): void {
        this.syncWaitingLayout();
        this.spinner?.start();
    }

    private onWaitingUndisplay(): void {
        this.spinner?.stop();
    }

    private applyTitleText(value: string): void {
        if (!this.titleField) return;
        this.titleField.text = value;
        this.titleField.tooltips = value;
    }

    refreshWaitingLayout(): void {
        this.syncWaitingLayout();
    }

    private syncWaitingLayout(): void {
        const w = Math.max(1, Math.round(this.width || WAITING_DIALOG_COMPACT_WIDTH));
        const h = Math.max(1, Math.round(this.height || WAITING_DIALOG_COMPACT_HEIGHT));
        const isOverlay = w > WAITING_DIALOG_COMPACT_WIDTH + 20 || h > WAITING_DIALOG_COMPACT_HEIGHT + 30;
        this.overlayMode = isOverlay;
        this.opaque = isOverlay;

        if (this.scrim) {
            this.scrim.visible = isOverlay;
            if (isOverlay) {
                this.scrim.setXY(0, 0);
                this.scrim.setSize(w, h);
                this.scrim.drawRect(0, "rgba(0,0,0,0)", "rgba(0,0,0,0.45)");
            }
        }

        const cardWidth = isOverlay ? Math.min(420, Math.max(260, w - 40)) : w;
        const cardHeight = isOverlay ? 58 : Math.min(WAITING_DIALOG_CARD_HEIGHT, h);
        const cardX = isOverlay ? Math.round((w - cardWidth) / 2) : 0;
        const cardY = Math.round((h - cardHeight) / 2);

        if (this.cardBackground) {
            this.cardBackground.setXY(cardX, cardY);
            this.cardBackground.setSize(cardWidth, cardHeight);
            this.cardBackground.drawRect(1, "#666666", "#2b2b2b", [4, 4, 4, 4]);
        }

        // Hide the stock white-filled XML rect `n1` so light text/spinner never clash against #ffffff.
        if (this.borderGraph) {
            this.borderGraph.visible = false;
        }

        if (this.cancelButton) {
            if (isOverlay) {
                this.cancelButton.visible = false;
            } else {
                const cancelSize = 30;
                this.cancelButton.setSize(cancelSize, cancelSize);
                this.cancelButton.setXY(
                    cardX + cardWidth - cancelSize - 8,
                    cardY + Math.round((cardHeight - cancelSize) / 2),
                );
            }
        }

        const spinnerX = cardX + (isOverlay ? 28 : 26);
        const spinnerY = cardY + Math.round(cardHeight / 2);
        if (this.spinner) {
            this.spinner.object.setXY(spinnerX, spinnerY);
        }

        if (this.titleField) {
            const showCancel = Boolean(this.cancelButton && this.cancelButton.visible && !isOverlay);
            const textX = cardX + (isOverlay ? 50 : 46);
            const rightReserve = showCancel ? 46 : 16;
            const textWidth = Math.max(80, cardWidth - (textX - cardX) - rightReserve);
            const textY = cardY + Math.round((cardHeight - 24) / 2);
            this.titleField.setXY(textX, textY);
            this.titleField.setSize(textWidth, 24);
            this.titleField.valign = "middle";
        }
    }

    isOverlayMode(): boolean {
        return this.overlayMode;
    }
}

export class EditorConsoleItem extends fgui.GButton {
    private typeController!: fgui.Controller;
    private backgroundController!: fgui.Controller;

    protected override constructExtension(buffer: fgui.ByteBuffer): void {
        super.constructExtension(buffer);
        this.typeController = this.getController("type");
        this.backgroundController = this.getController("bg");
    }

    setLevel(level: DesktopConsoleLevel): void {
        if (this.typeController) {
            this.typeController.selectedIndex = CONSOLE_LEVEL_INDEX[level];
        }
    }

    render(entry: DesktopConsoleEntry, index: number, width: number): void {
        const singleLineMessage = entry.message.replace(/\s+/g, " ").trim();
        this.title = singleLineMessage;
        this.tooltips = entry.message;
        this.data = entry;
        this.setSize(width, 22);
        const titleField = this.getTextField?.();
        if (titleField) {
            titleField.singleLine = true;
            if (titleField.displayObject && typeof Laya !== "undefined" && Laya.Text?.ELLIPSIS) {
                titleField.displayObject.overflow = Laya.Text.ELLIPSIS;
            }
        }
        this.typeController.selectedIndex = CONSOLE_LEVEL_INDEX[entry.level];
        this.backgroundController.selectedIndex = index % 2;
    }
}

export function registerEditorUiExtensions(): void {
    if (!editorWindowAutoCenterRegistered) {
        const showWindow = fgui.Window.prototype.show;
        fgui.Window.prototype.show = function(this: fgui.Window): void {
            showWindow.call(this);
            this.centerOn(fgui.GRoot.inst, true);
        };
        editorWindowAutoCenterRegistered = true;
    }
    if (!editorPopupMenuShortcutPatched && fgui.PopupMenu?.prototype?.addItem) {
        const originalAddItem = fgui.PopupMenu.prototype.addItem;
        fgui.PopupMenu.prototype.addItem = function(
            this: fgui.PopupMenu,
            caption: string,
            handler?: ((item?: fgui.GObject) => void) | Laya.Handler,
        ): fgui.GButton {
            const item = originalAddItem.call(this, caption, handler as any);
            const shortcut = item?.getChild("shortcut");
            if (shortcut) shortcut.text = "";
            const arrow = item?.getChild("arrow");
            if (arrow) arrow.visible = false;
            const titleField = item?.getTextField?.() || item?.getChild("title")?.asTextField;
            if (titleField && this.contentPane) {
                const prevAutoSize = titleField.autoSize;
                const prevOverflow = titleField.displayObject?.overflow;
                if (titleField.displayObject && typeof Laya !== "undefined" && Laya.Text?.VISIBLE) {
                    titleField.displayObject.overflow = Laya.Text.VISIBLE;
                }
                if (typeof fgui.AutoSizeType?.Both === "number") {
                    titleField.autoSize = fgui.AutoSizeType.Both;
                }
                titleField.ensureSizeCorrect?.();
                const measured = Number.isFinite(titleField.textWidth) ? Math.ceil(titleField.textWidth) : 0;
                if (prevAutoSize !== undefined) titleField.autoSize = prevAutoSize;
                if (titleField.displayObject && prevOverflow !== undefined) {
                    titleField.displayObject.overflow = prevOverflow;
                }
                const neededWidth = Math.min(420, Math.ceil(titleField.x + Math.max(measured, caption.length * 9) + 28));
                if (neededWidth > this.contentPane.width) {
                    this.contentPane.width = neededWidth;
                }
            }
            return item;
        };
        editorPopupMenuShortcutPatched = true;
    }
    fgui.UIObjectFactory.setLoaderExtension(EditorIconLoader);
    fgui.UIObjectFactory.setExtension("ui://Basic/PopupMenuItem", EditorPopupMenuItem);
    fgui.UIObjectFactory.setExtension("ui://Basic/TextInput", EditorTextInput);
    fgui.UIObjectFactory.setExtension("ui://Basic/TextArea", EditorTextInput);
    fgui.UIObjectFactory.setExtension("ui://Basic/ResourceInput", EditorResourceInput);
    fgui.UIObjectFactory.setExtension("ui://Basic/ListItemResourceInput", EditorResourceInput);
    fgui.UIObjectFactory.setExtension("ui://Basic/ListItemInput", EditorListItemInput);
    fgui.UIObjectFactory.setExtension("ui://Basic/ListItemInputCenter", EditorListItemInput);
    fgui.UIObjectFactory.setExtension("ui://Basic/NumericInput", EditorNumericInput);
    fgui.UIObjectFactory.setExtension("ui://Basic/XYInput", EditorNumericInput);
    fgui.UIObjectFactory.setExtension("ui://Basic/TooltipsWin", EditorTooltipsWin);
    fgui.UIObjectFactory.setExtension("ui://Builder/CustomArrangePanel", EditorCustomArrangePanel);
    fgui.UIObjectFactory.setExtension("ui://Builder/ConsoleView_item", EditorConsoleItem);
    fgui.UIObjectFactory.setExtension("ui://Builder/WaitingDialog", EditorWaitingDialog);
}
