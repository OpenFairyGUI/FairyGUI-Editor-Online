import {
    disposePopupMenu,
    setActionEnabled,
} from "./EditorFormControls";
import {
    groupTimelineTracks,
    type TimelineTrack,
} from "../runtime/AuthoringTransitionPreview";
import {
    clearEditorCursor,
    clearEditorCursorOwner,
    EDITOR_CURSORS,
    setEditorCursor,
    type EditorCursorSpec,
} from "../runtime/EditorCursorManager";

const TIMELINE_DRAG_CURSOR_OWNER = "timeline-drag";
const TIMELINE_HOVER_CURSOR_OWNER = "timeline-hover";

const TIMELINE_ACTION_ICONS = {
    add: "ui://2pshu6oie4cx7iue7",
    edit: "ui://nk9ejx23olcx8n",
    remove: "ui://2pshu6oipsdnu6r",
    properties: "ui://2pshu6oix5ao5k",
    play: "ui://2pshu6oig1zau6f",
    stop: "ui://2pshu6oiqilr7iuf5",
    record: "ui://nk9ejx23j5yv93",
} as const;

const TIMELINE_ACTION_BUTTON_WIDTH = 22;
const TIMELINE_ACTION_BUTTON_HEIGHT = 20;
const TIMELINE_RECORD_ACTIVE_COLOR = "#ff5a5a";
const TIMELINE_RECORD_IDLE_COLOR = "#ffffff";

const TIMELINE_NODE_TYPE_ICONS: Record<string, string> = {
    GImage: "icon_image",
    GMovieClip: "icon_movieclip",
    GLoader: "icon_loader",
    GLoader3D: "icon_loader",
    GComponent: "icon_component",
    GList: "icon_list",
    GTree: "icon_list",
    GGraph: "icon_graph",
    GGroup: "icon_group",
    GTextField: "icon_text",
    GRichTextField: "icon_richtext",
    GTextInput: "icon_inputtext",
};

export interface TimelineTransitionData {
    name: string;
    autoPlay: boolean;
    itemCount: number;
}

export interface TimelineItemData {
    transitionName: string;
    itemIndex: number;
    targetNodeId: string;
    actionType: number;
    time: number;
    duration: number;
    tween: boolean;
}

export interface TimelineModel {
    fps?: number;
    autoPlayRepeat?: number;
    items?: Array<{
        targetNodeId?: string;
        actionType?: number;
        time?: number;
        duration?: number;
        tween?: boolean;
        label?: string;
    }>;
}

export interface TimelineTimingChange {
    item: TimelineItemData;
    targetTime: number;
    targetDuration: number;
}

type TimelinePanelCallbacks = {
    onAdd: () => void;
    onEdit: () => void;
    onRemove: () => void;
    onDuplicate?: () => void;
    onCopyItem?: () => void;
    onPasteItem?: (atFrame: number) => void;
    canPasteItem?: () => boolean;
    onEditTransitionProperties: () => void;
    onSelection: () => void;
    onTimingChange: (change: TimelineTimingChange) => void;
    onScrubFrame?: (frame: number | null) => void;
    setDebugAttribute: (name: string, value: string) => void;
    setStatus: (message: string) => void;
};

type TimelineDragState = TimelineTimingChange & {
    row: fgui.GButton;
    range: fgui.GObject;
    mode: "time" | "duration";
    startStageX: number;
    moved: boolean;
};

type TimelineScrubState = {
    touchId: number;
};

const DEFAULT_TIMELINE_PIXELS_PER_FRAME = 10;
const TIMELINE_SCALE_STEPS = [5, 6, 8, 10, 12, 16, 20] as const;

export class TimelinePanelController {
    private selectedItemIndex = -1;
    private keyboardActive = false;
    private dragState: TimelineDragState | null = null;
    private scrubState: TimelineScrubState | null = null;
    private liveSession = false;
    private pixelsPerFrame = DEFAULT_TIMELINE_PIXELS_PER_FRAME;
    private currentFrame = 0;
    private maxFrame = 0;
    private currentFps = 24;
    private autoPlayRepeat = 1;
    private playLoopRemaining = 1;
    private activeTransitionName = "";
    private playing = false;
    private recording = false;
    private playStartMs = 0;
    private playStartFrame = 0;
    private playRafId: number | null = null;
    private scrubRafId: number | null = null;
    private pendingScrubStageX: number | null = null;
    private trackMenu: fgui.PopupMenu | null = null;
    private readonly dynamicRowOverlays: fgui.GObject[] = [];
    private syncingScroll = false;

    constructor(
        private readonly view: fgui.GComponent,
        private readonly callbacks: TimelinePanelCallbacks,
    ) {
        this.ensureOpaqueBackground();
        this.hideAuxiliaryScrollBars();
        this.configureActionBar();
        const nameList = this.view.getChild("nameList").asList;
        const timelineList = this.view.getChild("list").asList;
        nameList.on(fgui.Events.CLICK_ITEM, this, this.onTimelineNameItemClick);
        timelineList.on(fgui.Events.CLICK_ITEM, this, this.onTimelineRowItemClick);
        timelineList.on(fgui.Events.SCROLL, this, this.onTimelineListScroll);
        nameList.on(fgui.Events.SCROLL, this, this.onTimelineNameScroll);
        const numBar = this.view.getChild("numBar");
        if (numBar) {
            numBar.touchable = true;
            numBar.on(Laya.Event.MOUSE_DOWN, this, this.onRulerMouseDown);
            numBar.on(Laya.Event.ROLL_OVER, this, this.onRulerRollOver);
            numBar.on(Laya.Event.ROLL_OUT, this, this.onRulerRollOut);
        }
        const maxFrameSlider = this.view.getChild("maxFrame")?.asSlider;
        if (maxFrameSlider) {
            maxFrameSlider.value = 10;
            maxFrameSlider.tooltips = "调整时间轴帧刻度缩放";
            maxFrameSlider.on(fgui.Events.STATE_CHANGED, this, this.onMaxFrameSliderChanged);
        }
        const frameLabel = this.view.getChild("n24");
        if (frameLabel) frameLabel.text = "帧:";
        const timeLabel = this.view.getChild("n26");
        if (timeLabel) timeLabel.text = "时间:";
    }

    private ensureOpaqueBackground(): void {
        if (this.view.getChild("timelineOpaqueBackground")) return;
        const bg = new fgui.GGraph();
        bg.name = "timelineOpaqueBackground";
        bg.touchable = true;
        bg.setSize(this.view.width, this.view.height);
        bg.drawRect(0, "#292828", "#383838");
        bg.addRelation(this.view, fgui.RelationType.Size);
        this.view.addChildAt(bg, 0);
    }

    private hideAuxiliaryScrollBars(): void {
        const detach = (target: fgui.GComponent | null | undefined): void => {
            const scrollPane = target?.scrollPane as unknown as {
                _hzScrollBar?: fgui.GObject | null;
                _vtScrollBar?: fgui.GObject | null;
            } | null;
            if (!scrollPane) return;
            if (scrollPane._hzScrollBar) {
                scrollPane._hzScrollBar.displayObject?.removeSelf?.();
                scrollPane._hzScrollBar.dispose?.();
                scrollPane._hzScrollBar = null;
            }
            if (scrollPane._vtScrollBar) {
                scrollPane._vtScrollBar.displayObject?.removeSelf?.();
                scrollPane._vtScrollBar.dispose?.();
                scrollPane._vtScrollBar = null;
            }
        };
        detach(this.view);
        for (const childName of ["timeTitles", "inner", "nameList"]) {
            detach(this.view.getChild(childName)?.asCom);
        }
    }

    dispose(): void {
        this.stopPlayback(false);
        this.cancelScrub();
        this.cancelDrag(true);
        disposePopupMenu(this.trackMenu);
        this.trackMenu = null;
        this.clearDynamicRowOverlays();
        clearEditorCursorOwner(TIMELINE_DRAG_CURSOR_OWNER);
        clearEditorCursorOwner(TIMELINE_HOVER_CURSOR_OWNER);
        Laya.stage.off(Laya.Event.MOUSE_MOVE, this, this.onTimelineDragMouseMove);
        Laya.stage.off(Laya.Event.MOUSE_UP, this, this.onTimelineDragMouseUp);
        const nameList = this.view.getChild("nameList").asList;
        const timelineList = this.view.getChild("list").asList;
        nameList.off(fgui.Events.CLICK_ITEM, this, this.onTimelineNameItemClick);
        timelineList.off(fgui.Events.CLICK_ITEM, this, this.onTimelineRowItemClick);
        timelineList.off(fgui.Events.SCROLL, this, this.onTimelineListScroll);
        nameList.off(fgui.Events.SCROLL, this, this.onTimelineNameScroll);
        const numBar = this.view.getChild("numBar");
        if (numBar) {
            numBar.off(Laya.Event.MOUSE_DOWN, this, this.onRulerMouseDown);
            numBar.off(Laya.Event.ROLL_OVER, this, this.onRulerRollOver);
            numBar.off(Laya.Event.ROLL_OUT, this, this.onRulerRollOut);
        }
        const maxFrameSlider = this.view.getChild("maxFrame")?.asSlider;
        if (maxFrameSlider) maxFrameSlider.off(fgui.Events.STATE_CHANGED, this, this.onMaxFrameSliderChanged);
        for (const [name, handler] of [
            ["timelineAddAction", this.callbacks.onAdd],
            ["timelineEditAction", this.callbacks.onEdit],
            ["timelineRemoveAction", this.callbacks.onRemove],
            ["timelineTransitionProps", this.callbacks.onEditTransitionProperties],
            ["timelinePlayAction", this.onPlayToggleClick],
            ["timelineRecordAction", this.onRecordToggleClick],
        ] as const) {
            const button = this.view.getChild(name);
            if (!button) continue;
            button.offClick(this, handler);
            this.view.removeChild(button, true);
        }
        for (const dividerName of ["timelineActionDivider", "timelineHeaderDivider"] as const) {
            const divider = this.view.getChild(dividerName);
            if (divider) this.view.removeChild(divider, true);
        }
        for (const name of ["nameList", "list", "timeTitles"] as const) {
            const list = this.view.getChild(name).asList;
            list.removeChildrenToPool();
            list.itemPool.clear();
        }
        this.keyboardActive = false;
        this.liveSession = false;
    }

    getSelectedItemIndex(): number {
        return this.selectedItemIndex;
    }

    setSelectedItemIndex(index: number): void {
        this.selectedItemIndex = index;
    }

    getCurrentFrame(): number {
        return this.currentFrame;
    }

    isPlaying(): boolean {
        return this.playing;
    }

    isRecording(): boolean {
        return this.recording && this.liveSession && Boolean(this.activeTransitionName);
    }

    setRecording(enabled: boolean): void {
        this.recording = enabled;
        this.updateRecordButtonLabel();
        this.callbacks.setDebugAttribute("data-fairy-editor-timeline-recording", enabled ? "on" : "off");
    }

    togglePlay(): boolean {
        if (this.playing) {
            this.stopPlayback(true);
            return false;
        }
        if (!this.activeTransitionName) return false;
        this.playing = true;
        this.playStartFrame = this.currentFrame >= this.maxFrame ? 0 : this.currentFrame;
        this.playLoopRemaining = this.autoPlayRepeat < 0
            ? Number.POSITIVE_INFINITY
            : Math.max(1, this.autoPlayRepeat);
        this.playStartMs = typeof performance !== "undefined" ? performance.now() : Date.now();
        this.updatePlayButtonLabel();
        this.setCurrentFrame(this.playStartFrame, true);
        this.schedulePlayStep();
        return true;
    }

    stopPlayback(clearPreview = false): void {
        if (this.playRafId !== null && typeof cancelAnimationFrame === "function") {
            cancelAnimationFrame(this.playRafId);
        }
        this.playRafId = null;
        const wasPlaying = this.playing;
        this.playing = false;
        this.updatePlayButtonLabel();
        if (clearPreview) {
            this.callbacks.onScrubFrame?.(null);
            if (wasPlaying) this.callbacks.setStatus(`动效 ${this.activeTransitionName} 预览已停止。`);
        }
    }

    setKeyboardActive(active: boolean): void {
        this.keyboardActive = active;
    }

    isFocused(visible: boolean, canvasFocused: boolean): boolean {
        return visible && this.keyboardActive && !canvasFocused;
    }

    cancelDrag(restore: boolean): boolean {
        const state = this.dragState;
        if (!state) return false;
        this.dragState = null;
        this.setTimelineDragCursor(null);
        Laya.stage.off(Laya.Event.MOUSE_MOVE, this, this.onTimelineDragMouseMove);
        Laya.stage.off(Laya.Event.MOUSE_UP, this, this.onTimelineDragMouseUp);
        if (restore) {
            state.range.x = state.item.time * this.pixelsPerFrame;
            state.range.width = state.item.tween
                ? Math.max(8, state.item.duration * this.pixelsPerFrame)
                : 8;
        }
        return true;
    }

    render(
        transitions: TimelineTransitionData[],
        selectedTransitionName: string,
        selectedModel: TimelineModel | undefined,
        liveSession: boolean,
        visible: boolean,
        editingBar: fgui.GLabel,
        nodeNames: ReadonlyMap<string, string> = new Map(),
        nodeTypes: ReadonlyMap<string, string> = new Map(),
    ): void {
        if (selectedTransitionName !== this.activeTransitionName) {
            this.stopPlayback(false);
            this.currentFrame = 0;
        }
        this.activeTransitionName = selectedTransitionName;
        this.cancelDrag(true);
        this.clearDynamicRowOverlays();
        this.liveSession = liveSession;
        const nameList = this.view.getChild("nameList").asList;
        const timelineList = this.view.getChild("list").asList;
        const timeTitles = this.view.getChild("timeTitles").asList;
        nameList.removeChildrenToPool();
        timelineList.removeChildrenToPool();
        timeTitles.removeChildrenToPool();

        const items = (selectedModel?.items || []).map((item, itemIndex) => ({
            transitionName: selectedTransitionName,
            itemIndex,
            targetNodeId: String(item.targetNodeId || ""),
            actionType: Number(item.actionType || 0),
            time: Math.max(0, Math.round(Number(item.time || 0))),
            duration: Math.max(0, Math.round(Number(item.duration || 0))),
            tween: Boolean(item.tween),
            label: typeof item.label === "string" ? item.label : "",
        }));
        if (this.selectedItemIndex < 0 || this.selectedItemIndex >= items.length) {
            this.selectedItemIndex = items.length > 0 ? 0 : -1;
        }
        const maxFrame = items.reduce(
            (maximum, item) => Math.max(
                maximum,
                item.time + (item.tween ? item.duration : 0),
            ),
            0,
        );
        this.maxFrame = maxFrame;
        this.currentFps = Math.max(1, Math.round(Number(selectedModel?.fps || 24)));
        this.autoPlayRepeat = Number.isInteger(selectedModel?.autoPlayRepeat)
            ? Number(selectedModel?.autoPlayRepeat)
            : 1;
        if (!selectedTransitionName || !liveSession) {
            this.recording = false;
        }
        if (this.currentFrame > Math.max(maxFrame, 60)) {
            this.currentFrame = maxFrame;
        }

        const tracks: TimelineTrack[] = groupTimelineTracks(items, nodeNames);
        const rowWidth = Math.max(460, (maxFrame + 20) * this.pixelsPerFrame);
        for (const track of tracks) {
            const activeTrackItem = track.items.find((entry) => entry.itemIndex === this.selectedItemIndex)
                || track.items[0];
            const trackSelected = track.items.some((entry) => entry.itemIndex === this.selectedItemIndex);

            const nameItem = nameList.addItemFromPool().asButton;
            nameItem.title = track.targetName;
            const nodeType = nodeTypes.get(track.targetNodeId) || "";
            const iconKey = TIMELINE_NODE_TYPE_ICONS[nodeType] || "icon_component";
            nameItem.icon = fgui.UIPackage.getItemURL("Builder", iconKey);
            nameItem.selected = trackSelected;
            nameItem.data = activeTrackItem;
            nameItem.tooltips = `${track.targetName} · ${track.actionLabel}（${track.items.length} 个关键帧/补间）\n单击选中，双击编辑，右键打开轨道菜单。`;
            const type = nameItem.getChild("type");
            if (type) type.text = track.actionLabel;
            nameItem.off(Laya.Event.RIGHT_MOUSE_DOWN, this, this.onTrackRightClick);
            nameItem.on(Laya.Event.RIGHT_MOUSE_DOWN, this, this.onTrackRightClick, [nameItem]);
            nameItem.off(Laya.Event.DOUBLE_CLICK, this, this.onTrackDoubleClick);
            nameItem.on(Laya.Event.DOUBLE_CLICK, this, this.onTrackDoubleClick, [nameItem]);

            const row = timelineList.addItemFromPool().asButton;
            row.width = rowWidth;
            row.selected = trackSelected;
            row.data = activeTrackItem;
            row.tooltips = activeTrackItem.tween
                ? "拖动色条调整起始帧，拖动右边缘调整时长；双击编辑动作，点击其他关键帧点可切换选中。"
                : "拖动关键帧调整起始帧；双击编辑动作，右键打开轨道菜单。";
            const range = row.getChild("range");
            if (range) {
                range.x = activeTrackItem.time * this.pixelsPerFrame;
                range.width = activeTrackItem.tween
                    ? Math.max(8, activeTrackItem.duration * this.pixelsPerFrame)
                    : 8;
            }
            this.renderTrackMarkers(row, track);
            row.off(Laya.Event.MOUSE_DOWN, this, this.onTimelineRowMouseDown);
            row.on(Laya.Event.MOUSE_DOWN, this, this.onTimelineRowMouseDown, [row]);
            row.off(Laya.Event.MOUSE_MOVE, this, this.onTimelineRowMouseMove);
            row.on(Laya.Event.MOUSE_MOVE, this, this.onTimelineRowMouseMove, [row]);
            row.off(Laya.Event.ROLL_OUT, this, this.onTimelineRowRollOut);
            row.on(Laya.Event.ROLL_OUT, this, this.onTimelineRowRollOut);
            row.off(Laya.Event.RIGHT_MOUSE_DOWN, this, this.onTrackRightClick);
            row.on(Laya.Event.RIGHT_MOUSE_DOWN, this, this.onTrackRightClick, [row]);
            row.off(Laya.Event.DOUBLE_CLICK, this, this.onTrackDoubleClick);
            row.on(Laya.Event.DOUBLE_CLICK, this, this.onTrackDoubleClick, [row]);
        }

        const titleMaxFrame = Math.max(60, Math.ceil((maxFrame + 10) / 10) * 10);
        for (let frame = 0; frame <= titleMaxFrame; frame += 10) {
            const title = timeTitles.addItemFromPool().asCom;
            title.width = this.pixelsPerFrame * 10;
            const label = title.getChild("t0");
            if (label) label.text = String(frame);
        }
        this.view.getChild("fps").text = String(this.currentFps);
        this.hideAuxiliaryScrollBars();
        this.updatePlayheadVisual();
        this.view.getController("status").selectedIndex = items.length > 0 ? 2 : 0;
        this.setActionState("timelineAddAction", liveSession && Boolean(selectedTransitionName));
        this.setActionState("timelineEditAction", liveSession && this.selectedItemIndex >= 0);
        this.setActionState("timelineRemoveAction", liveSession && this.selectedItemIndex >= 0);
        this.setActionState("timelineTransitionProps", liveSession && Boolean(selectedTransitionName));
        this.setActionState("timelinePlayAction", Boolean(selectedTransitionName) && items.length > 0);
        this.setActionState("timelineRecordAction", liveSession && Boolean(selectedTransitionName));
        this.updatePlayButtonLabel();
        this.updateRecordButtonLabel();
        const prompt = this.view.getChild("prompt");
        if (prompt) {
            prompt.text = transitions.length > 0
                ? "当前过渡没有时间轴动作。"
                : "当前组件没有可用的过渡。";
        }
        this.fitEditingBar(editingBar, selectedTransitionName || "无过渡");
        this.callbacks.setDebugAttribute(
            "data-fairy-editor-timeline-tracks",
            `${tracks.length}:${items.length}`,
        );
        this.callbacks.setDebugAttribute(
            "data-fairy-editor-timeline-model",
            `${selectedTransitionName || "none"}:${items.map((item) => (
                `${item.itemIndex}@${item.time}+${item.duration}:${item.tween ? "tween" : "key"}`
            )).join("|") || "empty"}`,
        );
        this.callbacks.setDebugAttribute(
            "data-fairy-editor-timeline",
            `${visible ? "open" : "closed"}:${selectedTransitionName || "none"}`,
        );
    }

    private configureActionBar(): void {
        const actions: Array<{
            name: string;
            component: "FlatIconButton" | "ToggleIconButton" | "FlatIconButton_Check";
            icon: string;
            selectedIcon?: string;
            iconSize: number;
            tooltip: string;
            x: number;
            handler: (event?: Laya.Event) => void;
            toggle?: boolean;
        }> = [
            {
                name: "timelineAddAction",
                component: "FlatIconButton",
                icon: TIMELINE_ACTION_ICONS.add,
                iconSize: 16,
                tooltip: "添加时间轴动作",
                x: 4,
                handler: this.callbacks.onAdd,
            },
            {
                name: "timelineEditAction",
                component: "FlatIconButton",
                icon: TIMELINE_ACTION_ICONS.edit,
                iconSize: 16,
                tooltip: "编辑选中动作 (Enter)",
                x: 28,
                handler: this.callbacks.onEdit,
            },
            {
                name: "timelineRemoveAction",
                component: "FlatIconButton",
                icon: TIMELINE_ACTION_ICONS.remove,
                iconSize: 16,
                tooltip: "删除选中动作 (Delete)",
                x: 52,
                handler: this.callbacks.onRemove,
            },
            {
                name: "timelineTransitionProps",
                component: "FlatIconButton",
                icon: TIMELINE_ACTION_ICONS.properties,
                iconSize: 16,
                tooltip: "编辑动效属性…",
                x: 76,
                handler: this.callbacks.onEditTransitionProperties,
            },
            {
                name: "timelinePlayAction",
                component: "ToggleIconButton",
                icon: TIMELINE_ACTION_ICONS.play,
                selectedIcon: TIMELINE_ACTION_ICONS.stop,
                iconSize: 16,
                tooltip: "播放动效预览 (Space)",
                x: 118,
                handler: this.onPlayToggleClick,
                toggle: true,
            },
            {
                name: "timelineRecordAction",
                component: "FlatIconButton_Check",
                icon: TIMELINE_ACTION_ICONS.record,
                iconSize: 10,
                tooltip: "开启关键帧录制：画布拖拽/缩放/旋转时在当前帧自动录制关键帧",
                x: 144,
                handler: this.onRecordToggleClick,
                toggle: true,
            },
        ];
        for (const action of actions) {
            const button = this.createTimelineIconButton(
                action.component,
                action.name,
                action.x,
                action.icon,
                action.iconSize,
                action.selectedIcon,
                action.toggle,
            );
            button.tooltips = action.tooltip;
            button.onClick(this, action.handler);
        }
        this.addHeaderDivider("timelineActionDivider", 108);
        this.addHeaderDivider("timelineHeaderDivider", 170);
        this.updatePlayButtonLabel();
        this.updateRecordButtonLabel();
    }

    private createTimelineIconButton(
        component: "FlatIconButton" | "ToggleIconButton" | "FlatIconButton_Check",
        name: string,
        x: number,
        icon: string,
        iconSize: number,
        selectedIcon?: string,
        toggle = false,
    ): fgui.GButton {
        const button = fgui.UIPackage.createObject("Basic", component).asButton;
        button.name = name;
        button.setXY(x, 1);
        button.setSize(TIMELINE_ACTION_BUTTON_WIDTH, TIMELINE_ACTION_BUTTON_HEIGHT);
        if (toggle) button.changeStateOnClick = false;
        button.icon = icon;
        if (selectedIcon) button.selectedIcon = selectedIcon;
        const iconLoader = button.getChild("icon")?.asLoader;
        if (iconLoader) {
            iconLoader.relations?.clearAll?.();
            iconLoader.align = "center";
            iconLoader.verticalAlign = "middle";
            iconLoader.fill = fgui.LoaderFillType.Scale;
            iconLoader.shrinkOnly = true;
            iconLoader.setSize(iconSize, iconSize);
            iconLoader.setXY(
                Math.round((TIMELINE_ACTION_BUTTON_WIDTH - iconSize) / 2),
                Math.round((TIMELINE_ACTION_BUTTON_HEIGHT - iconSize) / 2),
            );
        }
        this.view.addChild(button);
        return button;
    }

    private addHeaderDivider(name: string, x: number): void {
        const divider = new fgui.GGraph();
        divider.name = name;
        divider.touchable = false;
        divider.setXY(x, 0);
        divider.setSize(1, 22);
        divider.drawRect(0, "#292828", "#292828");
        this.view.addChild(divider);
    }

    private onRecordToggleClick(event?: Laya.Event): void {
        event?.stopPropagation?.();
        if (!this.liveSession || !this.activeTransitionName) return;
        this.setRecording(!this.recording);
        this.callbacks.setStatus(
            this.recording
                ? `已开启时间轴关键帧录制（当前帧：${this.currentFrame}）。`
                : "已关闭时间轴关键帧录制。",
        );
    }

    private updateRecordButtonLabel(): void {
        const button = this.view.getChild("timelineRecordAction")?.asButton;
        if (!button) return;
        button.selected = this.recording;
        button.tooltips = this.recording
            ? "关键帧录制中：画布拖拽/缩放/旋转将在当前帧自动写入关键帧（点击关闭）"
            : "开启关键帧录制：画布拖拽/缩放/旋转时在当前帧自动录制关键帧";
        const iconLoader = button.getChild("icon")?.asLoader;
        if (iconLoader) {
            iconLoader.color = this.recording ? TIMELINE_RECORD_ACTIVE_COLOR : TIMELINE_RECORD_IDLE_COLOR;
        }
    }

    private onPlayToggleClick(): void {
        this.togglePlay();
    }

    private updatePlayButtonLabel(): void {
        const button = this.view.getChild("timelinePlayAction")?.asButton;
        if (button) {
            button.selected = this.playing;
            button.tooltips = this.playing ? "停止动效预览 (Space)" : "播放动效预览 (Space)";
        }
    }

    private schedulePlayStep(): void {
        if (!this.playing || typeof requestAnimationFrame !== "function") return;
        this.playRafId = requestAnimationFrame((now) => {
            if (!this.playing) return;
            const elapsedSeconds = Math.max(0, (now - this.playStartMs) / 1000);
            const nextFrame = this.playStartFrame + Math.floor(elapsedSeconds * this.currentFps);
            if (nextFrame >= this.maxFrame) {
                if (this.playLoopRemaining > 1) {
                    if (Number.isFinite(this.playLoopRemaining)) this.playLoopRemaining -= 1;
                    this.playStartFrame = 0;
                    this.playStartMs = now;
                    this.setCurrentFrame(0, true);
                    this.schedulePlayStep();
                    return;
                }
                this.setCurrentFrame(this.maxFrame, true);
                this.stopPlayback(false);
                this.callbacks.setStatus(`动效 ${this.activeTransitionName} 预览播放完成（${this.maxFrame} 帧）。`);
                return;
            }
            if (nextFrame !== this.currentFrame) {
                this.setCurrentFrame(nextFrame, true);
            }
            this.schedulePlayStep();
        });
    }

    private renderTrackMarkers(row: fgui.GButton, track: TimelineTrack): void {
        if (this.pixelsPerFrame !== DEFAULT_TIMELINE_PIXELS_PER_FRAME) {
            const majorStep = this.pixelsPerFrame * 10;
            const rowWidth = Math.max(0, row.width);
            const rowHeight = Math.max(18, row.height);
            const tickCount = majorStep > 0 ? Math.floor((rowWidth - 0.001) / majorStep) : 0;
            if (tickCount > 0) {
                const tickLayer = new fgui.GGraph();
                tickLayer.name = "timelineGridTicks";
                tickLayer.touchable = false;
                tickLayer.setXY(0, 0);
                tickLayer.setSize(Math.max(1, Math.round(rowWidth)), Math.round(rowHeight));
                tickLayer.alpha = 0.08;
                const graphics = tickLayer.displayObject?.graphics;
                const drawTriangles = (graphics as unknown as {
                    drawTriangles?: (
                        texture: Laya.Texture | null,
                        x: number,
                        y: number,
                        vertices: Float32Array,
                        uvs: Float32Array,
                        indices: Uint16Array,
                        matrix?: Laya.Matrix | null,
                        alpha?: number,
                        color?: string | null,
                        blendMode?: string | null,
                    ) => void;
                } | undefined)?.drawTriangles;
                if (graphics && typeof drawTriangles === "function") {
                    const vertices = new Float32Array(tickCount * 8);
                    const uvs = new Float32Array(tickCount * 8);
                    const indices = new Uint16Array(tickCount * 6);
                    for (let index = 0; index < tickCount; index += 1) {
                        const gx = (index + 1) * majorStep;
                        const vOff = index * 8;
                        vertices[vOff] = gx;
                        vertices[vOff + 1] = 0;
                        vertices[vOff + 2] = gx + 1;
                        vertices[vOff + 3] = 0;
                        vertices[vOff + 4] = gx + 1;
                        vertices[vOff + 5] = rowHeight;
                        vertices[vOff + 6] = gx;
                        vertices[vOff + 7] = rowHeight;
                        const baseVert = index * 4;
                        const iOff = index * 6;
                        indices[iOff] = baseVert;
                        indices[iOff + 1] = baseVert + 1;
                        indices[iOff + 2] = baseVert + 2;
                        indices[iOff + 3] = baseVert;
                        indices[iOff + 4] = baseVert + 2;
                        indices[iOff + 5] = baseVert + 3;
                    }
                    drawTriangles.call(graphics, null, 0, 0, vertices, uvs, indices, null, 1, "#ffffff", null);
                } else if (graphics) {
                    for (let index = 0; index < tickCount; index += 1) {
                        const gx = (index + 1) * majorStep;
                        graphics.drawRect(gx, 0, 1, rowHeight, "#ffffff");
                    }
                }
                row.addChildAt(tickLayer, 0);
                this.dynamicRowOverlays.push(tickLayer);
            }
        }
        for (const entry of track.items) {
            const selected = entry.itemIndex === this.selectedItemIndex;
            const markerX = entry.time * this.pixelsPerFrame;
            if (entry.tween) {
                const barWidth = Math.max(8, entry.duration * this.pixelsPerFrame);
                if (!selected) {
                    const bar = new fgui.GGraph();
                    bar.name = `timelineTrackBar_${entry.itemIndex}`;
                    bar.touchable = true;
                    bar.setXY(markerX, 3);
                    bar.setSize(barWidth, 14);
                    bar.drawRect(1, "#4e89c4", "rgba(78,137,196,0.35)");
                    bar.on(Laya.Event.MOUSE_DOWN, this, (event: Laya.Event) => {
                        event.stopPropagation();
                        this.select(entry);
                    });
                    bar.on(Laya.Event.ROLL_OVER, this, this.onTimelineMarkerRollOver);
                    bar.on(Laya.Event.ROLL_OUT, this, this.onTimelineMarkerRollOut);
                    row.addChild(bar);
                    this.dynamicRowOverlays.push(bar);
                }
                const endDot = new fgui.GGraph();
                endDot.name = `timelineTweenEnd_${entry.itemIndex}`;
                endDot.touchable = false;
                endDot.setXY(Math.max(0, markerX + barWidth - 3), 6);
                endDot.setSize(6, 6);
                endDot.drawRect(1, selected ? "#ffffff" : "#8ac6ff", selected ? "#57d6ff" : "#4e89c4");
                row.addChild(endDot);
                this.dynamicRowOverlays.push(endDot);
            }
            const dot = new fgui.GGraph();
            dot.name = `timelineKeyDot_${entry.itemIndex}`;
            dot.touchable = true;
            dot.setXY(Math.max(0, markerX - 2), 6);
            dot.setSize(7, 7);
            dot.drawRect(
                1,
                selected ? "#ffffff" : "#ffd17a",
                entry.label ? "#e84e40" : (selected ? "#57d6ff" : "#d19036"),
            );
            dot.tooltips = `${track.targetName} · ${track.actionLabel} @ 帧 ${entry.time}${entry.tween ? ` (+${entry.duration})` : ""}${entry.label ? ` [${entry.label}]` : ""}`;
            dot.on(Laya.Event.MOUSE_DOWN, this, (event: Laya.Event) => {
                if (entry.itemIndex !== this.selectedItemIndex) {
                    event.stopPropagation();
                    this.select(entry);
                }
            });
            dot.on(Laya.Event.ROLL_OVER, this, this.onTimelineMarkerRollOver);
            dot.on(Laya.Event.ROLL_OUT, this, this.onTimelineMarkerRollOut);
            row.addChild(dot);
            this.dynamicRowOverlays.push(dot);
        }
    }

    private clearDynamicRowOverlays(): void {
        this.setTimelineHoverCursor(null);
        for (const overlay of this.dynamicRowOverlays.splice(0)) {
            overlay.removeFromParent();
            overlay.dispose();
        }
    }

    private setTimelineHoverCursor(spec: EditorCursorSpec | null): void {
        if (spec) setEditorCursor("hover", TIMELINE_HOVER_CURSOR_OWNER, spec);
        else clearEditorCursor("hover", TIMELINE_HOVER_CURSOR_OWNER);
    }

    private setTimelineDragCursor(spec: EditorCursorSpec | null): void {
        if (spec) setEditorCursor("drag", TIMELINE_DRAG_CURSOR_OWNER, spec);
        else clearEditorCursor("drag", TIMELINE_DRAG_CURSOR_OWNER);
    }

    private onRulerRollOver(): void {
        if (this.activeTransitionName) {
            this.setTimelineHoverCursor(EDITOR_CURSORS.scrubHorizontal);
        }
    }

    private onRulerRollOut(): void {
        this.setTimelineHoverCursor(null);
    }

    private onTimelineMarkerRollOver(): void {
        if (this.liveSession) {
            this.setTimelineHoverCursor(EDITOR_CURSORS.grab);
        }
    }

    private onTimelineMarkerRollOut(): void {
        this.setTimelineHoverCursor(null);
    }

    private onTimelineRowMouseMove(row: fgui.GButton, event: Laya.Event): void {
        if (!this.liveSession || this.dragState || this.scrubState) return;
        const item = row.data as TimelineItemData | null;
        const range = row.getChild("range");
        if (!item || !range) {
            this.setTimelineHoverCursor(null);
            return;
        }
        const rangeStart = range.localToGlobal(0, 0).x;
        const rangeEnd = range.localToGlobal(range.width, 0).x;
        if (item.tween && Math.abs(event.stageX - rangeEnd) <= 10) {
            this.setTimelineHoverCursor(EDITOR_CURSORS.scrubHorizontal);
        } else if (event.stageX >= rangeStart - 4 && event.stageX <= rangeEnd + 10) {
            this.setTimelineHoverCursor(EDITOR_CURSORS.grab);
        } else {
            this.setTimelineHoverCursor(null);
        }
    }

    private onTimelineRowRollOut(): void {
        this.setTimelineHoverCursor(null);
    }

    private updatePlayheadVisual(): void {
        const displayFrame = this.currentFrame;
        this.view.getChild("frame").text = String(displayFrame);
        this.view.getChild("time").text = `${(displayFrame / this.currentFps).toFixed(2)}s`;
        const inner = this.view.getChild("inner")?.asCom;
        const head = inner?.getChild("head");
        if (head) {
            const scrollX = this.view.getChild("list").asList.scrollPane?.posX || 0;
            head.visible = Boolean(this.activeTransitionName);
            head.x = Math.round(this.currentFrame * this.pixelsPerFrame - scrollX - 4);
        }
    }

    private setCurrentFrame(frame: number, emitPreview: boolean): void {
        const clamped = Math.max(0, Math.round(frame));
        this.currentFrame = clamped;
        this.updatePlayheadVisual();
        if (emitPreview) this.callbacks.onScrubFrame?.(clamped);
    }

    private resolveFrameFromStageX(stageX: number): number {
        const timelineList = this.view.getChild("list").asList;
        const local = timelineList.globalToLocal(stageX, 0);
        const scrollX = timelineList.scrollPane?.posX || 0;
        return Math.max(0, Math.round((local.x + scrollX) / this.pixelsPerFrame));
    }

    private onRulerMouseDown(event: Laya.Event): void {
        if (event.button !== 0 || !this.activeTransitionName) return;
        const timelineList = this.view.getChild("list").asList;
        const local = timelineList.globalToLocal(event.stageX, event.stageY);
        if (local.x < 0) return;
        event.stopPropagation();
        this.stopPlayback(false);
        this.scrubState = { touchId: event.touchId };
        this.setTimelineDragCursor(EDITOR_CURSORS.scrubHorizontal);
        this.setCurrentFrame(this.resolveFrameFromStageX(event.stageX), true);
        Laya.stage.on(Laya.Event.MOUSE_MOVE, this, this.onRulerMouseMove);
        Laya.stage.on(Laya.Event.MOUSE_UP, this, this.onRulerMouseUp);
    }

    private onRulerMouseMove(event: Laya.Event): void {
        if (!this.scrubState || event.touchId !== this.scrubState.touchId) return;
        this.pendingScrubStageX = event.stageX;
        if (typeof requestAnimationFrame === "function") {
            if (this.scrubRafId === null) {
                this.scrubRafId = requestAnimationFrame(() => {
                    this.scrubRafId = null;
                    this.flushPendingRulerScrub();
                });
            }
            return;
        }
        this.flushPendingRulerScrub();
    }

    private flushPendingRulerScrub(): void {
        const stageX = this.pendingScrubStageX;
        this.cancelPendingScrubFrame();
        if (stageX === null || !this.scrubState) return;
        const nextFrame = this.resolveFrameFromStageX(stageX);
        if (nextFrame === this.currentFrame) return;
        this.setCurrentFrame(nextFrame, true);
    }

    private cancelPendingScrubFrame(): void {
        this.pendingScrubStageX = null;
        if (this.scrubRafId !== null && typeof cancelAnimationFrame === "function") {
            cancelAnimationFrame(this.scrubRafId);
        }
        this.scrubRafId = null;
    }

    private onRulerMouseUp(event: Laya.Event): void {
        if (!this.scrubState || event.touchId !== this.scrubState.touchId) return;
        this.flushPendingRulerScrub();
        this.cancelScrub();
    }

    private cancelScrub(): void {
        this.cancelPendingScrubFrame();
        if (!this.scrubState) return;
        this.scrubState = null;
        this.setTimelineDragCursor(null);
        Laya.stage.off(Laya.Event.MOUSE_MOVE, this, this.onRulerMouseMove);
        Laya.stage.off(Laya.Event.MOUSE_UP, this, this.onRulerMouseUp);
    }

    private onMaxFrameSliderChanged(): void {
        const slider = this.view.getChild("maxFrame")?.asSlider;
        if (!slider) return;
        const ratio = Math.max(0, Math.min(1, slider.value / Math.max(1, slider.max || 20)));
        const stepIndex = Math.min(
            TIMELINE_SCALE_STEPS.length - 1,
            Math.round(ratio * (TIMELINE_SCALE_STEPS.length - 1)),
        );
        const nextScale = TIMELINE_SCALE_STEPS[stepIndex];
        if (nextScale === this.pixelsPerFrame) return;
        this.pixelsPerFrame = nextScale;
        this.callbacks.onSelection();
    }

    private onTimelineListScroll(): void {
        if (this.syncingScroll) return;
        this.syncingScroll = true;
        try {
            const timelineList = this.view.getChild("list").asList;
            const nameList = this.view.getChild("nameList").asList;
            const timeTitles = this.view.getChild("timeTitles").asList;
            if (timelineList.scrollPane) {
                if (timeTitles.scrollPane) timeTitles.scrollPane.posX = timelineList.scrollPane.posX;
                if (nameList.scrollPane) nameList.scrollPane.posY = timelineList.scrollPane.posY;
            }
            this.updatePlayheadVisual();
        } finally {
            this.syncingScroll = false;
        }
    }

    private onTimelineNameScroll(): void {
        if (this.syncingScroll) return;
        this.syncingScroll = true;
        try {
            const timelineList = this.view.getChild("list").asList;
            const nameList = this.view.getChild("nameList").asList;
            if (nameList.scrollPane && timelineList.scrollPane) {
                timelineList.scrollPane.posY = nameList.scrollPane.posY;
            }
        } finally {
            this.syncingScroll = false;
        }
    }

    private onTrackDoubleClick(anchor: fgui.GObject, event: Laya.Event): void {
        event.stopPropagation();
        const data = anchor.data as TimelineItemData | null;
        if (data) this.select(data);
        if (this.liveSession && this.selectedItemIndex >= 0) {
            this.callbacks.onEdit();
        }
    }

    private onTrackRightClick(anchor: fgui.GObject, event: Laya.Event): void {
        const data = anchor.data as TimelineItemData | null;
        if (data) this.select(data);
        if (!this.liveSession || !this.activeTransitionName) return;
        event.preventDefault();
        event.stopPropagation();
        disposePopupMenu(this.trackMenu);
        const menu = new fgui.PopupMenu();
        this.trackMenu = menu;
        menu.addItem("添加时间轴动作…", () => this.callbacks.onAdd());
        const editItem = menu.addItem("编辑选中动作…", () => this.callbacks.onEdit());
        setActionEnabled(editItem, this.selectedItemIndex >= 0);
        const dupItem = menu.addItem("创建副本 (Insert)", () => this.callbacks.onDuplicate?.());
        setActionEnabled(dupItem, this.selectedItemIndex >= 0);
        const copyItem = menu.addItem("复制选中动作", () => this.callbacks.onCopyItem?.());
        setActionEnabled(copyItem, this.selectedItemIndex >= 0);
        const pasteItem = menu.addItem(`粘贴动作到帧 ${this.currentFrame}`, () => {
            this.callbacks.onPasteItem?.(this.currentFrame);
        });
        setActionEnabled(pasteItem, Boolean(this.callbacks.canPasteItem?.()));
        menu.addSeperator();
        const delItem = menu.addItem("删除选中动作 (Delete)", () => this.callbacks.onRemove());
        setActionEnabled(delItem, this.selectedItemIndex >= 0);
        menu.addItem("过渡属性…", () => this.callbacks.onEditTransitionProperties());
        menu.show(anchor);
    }

    private setActionState(name: string, enabled: boolean): void {
        const button = this.view.getChild(name)?.asButton;
        if (!button) return;
        setActionEnabled(button, enabled);
        const grayedController = button.getController("grayed");
        if (grayedController) grayedController.selectedIndex = enabled ? 0 : 1;
        button.alpha = enabled ? 1 : 0.45;
    }

    private fitEditingBar(editingBar: fgui.GLabel, value: string): void {
        const right = editingBar.x + editingBar.width;
        editingBar.title = value;
        const title = editingBar.getTextField();
        title.ensureSizeCorrect();
        const naturalTextWidth = Math.max(
            Math.ceil(title.textWidth),
            Array.from(value).length * title.fontSize,
        );
        const width = Math.max(79, Math.min(280, naturalTextWidth + 58));
        editingBar.setSize(width, editingBar.height);
        editingBar.x = right - width;
        title.setSize(Math.max(15, width - 58), title.height);
        title.displayObject.overflow = Laya.Text.ELLIPSIS;
        editingBar.tooltips = `编辑过渡：${value}\n点击退出时间轴编辑。`;
    }

    private onTimelineNameItemClick(itemObject: fgui.GObject): void {
        const data = itemObject.data as TimelineItemData | null;
        if (!data) return;
        this.select(data);
    }

    private onTimelineRowItemClick(itemObject: fgui.GObject): void {
        const data = itemObject.data as TimelineItemData | null;
        if (data) this.select(data);
    }

    private select(data: TimelineItemData): void {
        this.selectedItemIndex = data.itemIndex;
        this.keyboardActive = true;
        this.callbacks.setDebugAttribute("data-fairy-editor-timeline-keyboard", "active");
        this.callbacks.setDebugAttribute(
            "data-fairy-editor-timeline-selection",
            `${data.transitionName}:${data.itemIndex}`,
        );
        this.callbacks.onSelection();
    }

    private onTimelineRowMouseDown(row: fgui.GButton, event: Laya.Event): void {
        if (event.button !== 0 || !this.liveSession) return;
        const item = row.data as TimelineItemData | null;
        const range = row.getChild("range");
        if (!item || !range) return;
        const rangeStart = range.localToGlobal(0, 0).x;
        const rangeEnd = range.localToGlobal(range.width, 0).x;
        if (event.stageX < rangeStart - 4 || event.stageX > rangeEnd + 10) return;
        event.stopPropagation();
        this.cancelDrag(true);
        this.selectedItemIndex = item.itemIndex;
        this.dragState = {
            row,
            range,
            item,
            mode: item.tween && Math.abs(event.stageX - rangeEnd) <= 10 ? "duration" : "time",
            startStageX: event.stageX,
            targetTime: item.time,
            targetDuration: item.duration,
            moved: false,
        };
        this.setTimelineDragCursor(
            this.dragState.mode === "duration"
                ? EDITOR_CURSORS.scrubHorizontal
                : EDITOR_CURSORS.grabbing,
        );
        Laya.stage.on(Laya.Event.MOUSE_MOVE, this, this.onTimelineDragMouseMove);
        Laya.stage.on(Laya.Event.MOUSE_UP, this, this.onTimelineDragMouseUp);
    }

    private onTimelineDragMouseMove(event: Laya.Event): void {
        const state = this.dragState;
        if (!state) return;
        const frameDelta = Math.round(
            (event.stageX - state.startStageX) / this.pixelsPerFrame,
        );
        if (state.mode === "time") {
            const nextTime = Math.max(0, state.item.time + frameDelta);
            if (nextTime === state.targetTime) return;
            state.targetTime = nextTime;
            state.range.x = nextTime * this.pixelsPerFrame;
        } else {
            const nextDuration = Math.max(1, state.item.duration + frameDelta);
            if (nextDuration === state.targetDuration) return;
            state.targetDuration = nextDuration;
            state.range.width = Math.max(
                8,
                nextDuration * this.pixelsPerFrame,
            );
        }
        state.moved = state.targetTime !== state.item.time
            || state.targetDuration !== state.item.duration;
    }

    private onTimelineDragMouseUp(): void {
        const state = this.dragState;
        if (!state) return;
        this.dragState = null;
        this.setTimelineDragCursor(null);
        Laya.stage.off(Laya.Event.MOUSE_MOVE, this, this.onTimelineDragMouseMove);
        Laya.stage.off(Laya.Event.MOUSE_UP, this, this.onTimelineDragMouseUp);
        if (state.moved) this.callbacks.onTimingChange(state);
    }
}
