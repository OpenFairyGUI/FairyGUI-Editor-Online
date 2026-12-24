import {
    TRANSITION_ACTIONS,
    TRANSITION_EASES,
    createTransitionItemModel,
    getTransitionModel,
    prepareAddTransitionItemModel,
    prepareUpdateTransition,
    prepareUpdateTransitionItemModel,
    transitionActionSupportsTween,
    type HighRiskTransactionPreparation,
    type TransitionItemModel,
} from "../commands/HighRiskAuthoringTransactions";
import type { EditorComponentSelector } from "../model/EditorCommand";
import type { ProjectSnapshotComponent, ProjectSnapshotResource } from "../model/ProjectSnapshot";
import { createDefaultCustomEasePath, createDefaultTimelinePath } from "../model/TimelinePathData";
import { showTimelinePathEditor } from "../TimelinePathEditor";
import {
    addDialogFooterDivider,
    addInspectorLine,
    bindModalDialogLifecycle,
    createInspectorButton,
    createInspectorCheckButton,
    createInspectorTextInput,
    createTimelineComboBox,
    disposeGObject,
    openBrowserColorPicker,
    prepareFixedConfirmDialog,
    setActionEnabled,
} from "../ui/EditorFormControls";
import type { EditorResourceInput } from "../ui/EditorUiExtensions";

export type TimelineItemEditorContext = {
    selector: EditorComponentSelector | null;
    component: ProjectSnapshotComponent | null;
    transitionName: string;
    soundResources: ProjectSnapshotResource[];
    getWorkingProject(): unknown | null;
    getActiveDialog(): fgui.Window | null;
    setActiveDialog(dialog: fgui.Window | null): void;
    applyPreparation(preparation: HighRiskTransactionPreparation): Promise<boolean>;
    onApplied(itemIndex: number): void;
    setStatus(message: string): void;
    setDebugAttribute(name: string, value: string): void;
    eventOwner: object;
};

export function showTimelineItemEditor(
    options: TimelineItemEditorContext,
    mode: "add" | "edit",
    sourceModel: TransitionItemModel,
    itemIndex: number,
): void {
    const createCheckButton = (
        list: fgui.GComponent,
        controlName: string,
        title: string,
        x: number,
        y: number,
        width: number,
        selected: boolean,
        onToggle: () => void,
    ) => createInspectorCheckButton(
        list,
        controlName,
        title,
        x,
        y,
        width,
        selected,
        onToggle,
        options.eventOwner,
    );
    const selector = options.selector;
    const component = options.component;
    const transitionName = options.transitionName;
    if (!selector || !component || !transitionName) return;
    const soundResources = options.soundResources;
    const sourceSoundUrl = Number(sourceModel.actionType) === 9
        ? String(sourceModel.startValue?.[0] ?? "")
        : "";
    const soundItems = ["(select sound)", ...soundResources.map((resource) => resource.name || resource.id)];
    const soundValues = ["", ...soundResources.map((resource) => `ui://${selector.packageId}${resource.id}`)];
    if (sourceSoundUrl && !soundValues.includes(sourceSoundUrl)) {
        soundItems.push(`Current: ${sourceSoundUrl}`);
        soundValues.push(sourceSoundUrl);
    }

    disposeGObject(options.getActiveDialog());
    const dialog = new fgui.Window();
    dialog.modal = true;
    dialog.name = "timelineItemEditorDialog";
    const content = prepareFixedConfirmDialog(
        `${mode === "add" ? "Add" : "Edit"} ${transitionName} action`,
        640,
        390,
        { keepHint: true, keepButtons: true },
    );
    const hint = content.getChild("n2").asTextField;
    hint.setXY(16, 34);
    hint.setSize(608, 18);
    hint.color = "#8ccf7e";

    addInspectorLine(content, "timelineActionTypeLabel", "动作", 16, 62, 52, "#bdbdbd");
    const actionInput = createTimelineComboBox(
        content,
        "timelineActionType",
        70,
        58,
        150,
        [...TRANSITION_ACTIONS],
        TRANSITION_ACTIONS.map((_, index) => String(index)),
        Math.max(0, Math.min(TRANSITION_ACTIONS.length - 1, Number(sourceModel.actionType || 0))),
    );
    addInspectorLine(content, "timelineActionTargetLabel", "目标", 236, 62, 48, "#bdbdbd");
    const targetItems = ["(component root)", ...component.children.map((node) => node.name || node.id)];
    const targetValues = ["", ...component.children.map((node) => node.id)];
    const targetInput = createTimelineComboBox(
        content,
        "timelineActionTarget",
        284,
        58,
        340,
        targetItems,
        targetValues,
        Math.max(0, targetValues.indexOf(String(sourceModel.targetNodeId || ""))),
    );

    addInspectorLine(content, "timelineActionTimeLabel", "时间", 16, 90, 40, "#bdbdbd");
    const timeInput = createInspectorTextInput(content, "timelineActionTime", 58, 86, 62, String(sourceModel.time ?? 0), true);
    addInspectorLine(content, "timelineActionDurationLabel", "时长", 132, 90, 54, "#bdbdbd");
    const durationInput = createInspectorTextInput(content, "timelineActionDuration", 188, 86, 62, String(sourceModel.duration ?? 0), true);
    let tweenControl!: ReturnType<typeof createCheckButton>;
    tweenControl = createCheckButton(
        content,
        "timelineActionTween",
        "Tween",
        270,
        86,
        96,
        Boolean(sourceModel.tween),
        () => {
            if (!transitionActionSupportsTween(Number(actionInput.value))) return;
            tweenControl.button.selected = !tweenControl.button.selected;
            updateActionState(false);
        },
    );

    const startValueLabel = addInspectorLine(content, "timelineActionStartLabel", "起始值", 16, 118, 72, "#bdbdbd");
    const startInput = createInspectorTextInput(
        content,
        "timelineActionStart",
        90,
        114,
        482,
        formatTransitionActionValue(Number(sourceModel.actionType || 0), sourceModel.startValue || []),
        true,
    );
    const startColorButton = createInspectorButton(content, "timelineActionStartColorPick", "拾色", 576, 113, 48);
    const startVisibleToggle = createCheckButton(
        content,
        "timelineActionStartVisible",
        "显示对象可见",
        90,
        114,
        140,
        String(sourceModel.startValue?.[0] ?? "true").toLowerCase() !== "false",
        () => {
            startVisibleToggle.button.selected = !startVisibleToggle.button.selected;
            startInput.text = startVisibleToggle.button.selected ? "true" : "false";
        },
    );
    const startIconInput = fgui.UIPackage.createObject("Basic", "ResourceInput") as EditorResourceInput;
    startIconInput.name = "timelineActionStartIcon";
    startIconInput.setXY(90, 114);
    startIconInput.setSize(534, 20);
    startIconInput.title = String(sourceModel.startValue?.[0] ?? "");
    content.addChild(startIconInput);
    startIconInput.input.on(Laya.Event.INPUT, options.eventOwner, () => {
        startInput.text = startIconInput.title;
    });
    const startPairXLabel = addInspectorLine(content, "timelineStartPairALabel", "X", 90, 118, 22, "#bdbdbd");
    const startPairX = createInspectorTextInput(content, "timelineStartPairA", 112, 114, 110, "", true);
    const startPairYLabel = addInspectorLine(content, "timelineStartPairBLabel", "Y", 232, 118, 22, "#bdbdbd");
    const startPairY = createInspectorTextInput(content, "timelineStartPairB", 254, 114, 110, "", true);

    const soundInput = createTimelineComboBox(
        content,
        "timelineActionSound",
        90,
        114,
        354,
        soundItems,
        soundValues,
        Math.max(0, soundValues.indexOf(sourceSoundUrl)),
    );
    const soundVolumeLabel = addInspectorLine(content, "timelineActionSoundVolumeLabel", "音量", 456, 118, 48, "#bdbdbd");
    const soundVolumeInput = createInspectorTextInput(
        content,
        "timelineActionSoundVolume",
        506,
        114,
        118,
        String(sourceModel.startValue?.[1] ?? 100),
        true,
    );
    addInspectorLine(content, "timelineActionEndLabel", "结束值", 16, 146, 72, "#bdbdbd");
    const endInput = createInspectorTextInput(
        content,
        "timelineActionEnd",
        90,
        142,
        482,
        formatTransitionActionValue(Number(sourceModel.actionType || 0), sourceModel.endValue || []),
        Boolean(sourceModel.tween),
    );
    const endColorButton = createInspectorButton(content, "timelineActionEndColorPick", "拾色", 576, 141, 48);
    const endPairXLabel = addInspectorLine(content, "timelineEndPairALabel", "X", 90, 146, 22, "#bdbdbd");
    const endPairX = createInspectorTextInput(content, "timelineEndPairA", 112, 142, 110, "", Boolean(sourceModel.tween));
    const endPairYLabel = addInspectorLine(content, "timelineEndPairBLabel", "Y", 232, 146, 22, "#bdbdbd");
    const endPairY = createInspectorTextInput(content, "timelineEndPairB", 254, 142, 110, "", Boolean(sourceModel.tween));

    let disposeColorPicker: (() => void) | null = null;
    const syncPairToRaw = (a: fgui.GTextInput, b: fgui.GTextInput, raw: fgui.GTextInput): void => {
        const rest = raw.text.split(",").slice(2);
        raw.text = [a.text.trim(), b.text.trim(), ...rest].join(",");
    };
    const syncRawToPair = (raw: fgui.GTextInput, a: fgui.GTextInput, b: fgui.GTextInput): void => {
        const parts = raw.text.split(",").map((part) => part.trim());
        a.text = parts[0] ?? "0";
        b.text = parts[1] ?? "0";
    };
    startPairX.on(Laya.Event.INPUT, options.eventOwner, () => syncPairToRaw(startPairX, startPairY, startInput));
    startPairY.on(Laya.Event.INPUT, options.eventOwner, () => syncPairToRaw(startPairX, startPairY, startInput));
    endPairX.on(Laya.Event.INPUT, options.eventOwner, () => syncPairToRaw(endPairX, endPairY, endInput));
    endPairY.on(Laya.Event.INPUT, options.eventOwner, () => syncPairToRaw(endPairX, endPairY, endInput));
    const bindTimelineColorPicker = (button: fgui.GButton, input: fgui.GTextInput, ariaLabel: string): void => {
        button.onClick(options.eventOwner, () => {
            disposeColorPicker?.();
            const current = input.text.trim();
            const initialColor = /^#[0-9a-f]{6}$/i.test(current) ? current : "#ffffff";
            const dispose = openBrowserColorPicker({
                initialColor,
                ariaLabel,
                anchor: button,
                onInput: (nextColor) => {
                    input.text = nextColor;
                },
                onClose: () => {
                    if (disposeColorPicker === dispose) disposeColorPicker = null;
                },
            });
            disposeColorPicker = dispose;
        });
    };
    bindTimelineColorPicker(startColorButton, startInput, "Timeline start color");
    bindTimelineColorPicker(endColorButton, endInput, "Timeline end color");

    addInspectorLine(content, "timelineActionEaseLabel", "缓动", 16, 174, 40, "#bdbdbd");
    const easeInput = createTimelineComboBox(
        content,
        "timelineActionEase",
        58,
        170,
        150,
        [...TRANSITION_EASES],
        TRANSITION_EASES.map((_, index) => String(index)),
        Math.max(0, Math.min(TRANSITION_EASES.length - 1, Number(sourceModel.easeType || 0))),
    );
    addInspectorLine(content, "timelineActionRepeatLabel", "重复", 222, 174, 46, "#bdbdbd");
    const repeatInput = createInspectorTextInput(content, "timelineActionRepeat", 270, 170, 62, String(sourceModel.repeat ?? 0), true);
    let yoyoControl!: ReturnType<typeof createCheckButton>;
    yoyoControl = createCheckButton(
        content,
        "timelineActionYoyo",
        "Yoyo",
        350,
        170,
        90,
        Boolean(sourceModel.yoyo),
        () => {
            yoyoControl.button.selected = !yoyoControl.button.selected;
        },
    );

    addInspectorLine(content, "timelineActionLabelLabel", "标签", 16, 202, 40, "#bdbdbd");
    const labelInput = createInspectorTextInput(content, "timelineActionLabel", 58, 198, 248, String(sourceModel.label || ""), true);
    addInspectorLine(content, "timelineActionEndLabelLabel", "结束标签", 320, 202, 62, "#bdbdbd");
    const endLabelInput = createInspectorTextInput(content, "timelineActionEndLabel", 384, 198, 240, String(sourceModel.endLabel || ""), true);
    addInspectorLine(content, "timelineActionPathLabel", "路径", 16, 230, 40, "#bdbdbd");
    const pathInput = createInspectorTextInput(content, "timelineActionPath", 58, 226, 486, String(sourceModel.path || ""), true);
    const pathEditButton = createInspectorButton(content, "timelineActionPathEdit", "编辑…", 552, 225, 72);
    addInspectorLine(content, "timelineActionCustomEaseLabel", "自定义缓动", 16, 258, 76, "#bdbdbd");
    const customEaseInput = createInspectorTextInput(content, "timelineActionCustomEase", 94, 254, 450, String(sourceModel.customEasePath || ""), true);
    const customEaseEditButton = createInspectorButton(content, "timelineActionCustomEaseEdit", "编辑…", 552, 253, 72);
    let activeCurveDialog: fgui.Window | null = null;
    const timelineLifecycle = bindModalDialogLifecycle(dialog, {
        eventOwner: options.eventOwner,
        getActiveDialog: options.getActiveDialog,
        setActiveDialog: options.setActiveDialog,
        onDispose: () => {
            disposeColorPicker?.();
            disposeColorPicker = null;
            disposeGObject(activeCurveDialog);
            activeCurveDialog = null;
        },
    });
    pathEditButton.onClick(options.eventOwner, () => {
        const startX = Number(startInput.text.split(",")[0]) || 0;
        const startY = Number(startInput.text.split(",")[1]) || 0;
        const endX = Number(endInput.text.split(",")[0]) || 0;
        const endY = Number(endInput.text.split(",")[1]) || 0;
        disposeGObject(activeCurveDialog);
        let opened: fgui.Window | null = null;
        opened = showTimelinePathEditor({
            mode: "path",
            value: pathInput.text,
            defaultPoints: createDefaultTimelinePath(endX - startX, endY - startY),
            onApply: (value) => {
                if (timelineLifecycle.isDisposed()) return;
                pathInput.text = value;
                options.setDebugAttribute("data-fairy-editor-timeline-curve-draft", value ? "path" : "path-cleared");
                hint.text = "Motion path draft updated. Apply the outer Timeline action to save it.";
            },
            onDispose: () => {
                if (activeCurveDialog === opened) activeCurveDialog = null;
            },
        });
        activeCurveDialog = opened;
    });
    customEaseEditButton.onClick(options.eventOwner, () => {
        disposeGObject(activeCurveDialog);
        let opened: fgui.Window | null = null;
        opened = showTimelinePathEditor({
            mode: "ease",
            value: customEaseInput.text,
            defaultPoints: createDefaultCustomEasePath(),
            onApply: (value) => {
                if (timelineLifecycle.isDisposed()) return;
                customEaseInput.text = value;
                options.setDebugAttribute("data-fairy-editor-timeline-curve-draft", "ease");
                hint.text = "Custom ease draft updated. Apply the outer Timeline action to save it.";
            },
            onDispose: () => {
                if (activeCurveDialog === opened) activeCurveDialog = null;
            },
        });
        activeCurveDialog = opened;
    });

    const updateActionState = (resetValues: boolean): void => {
        const actionType = Number(actionInput.value);
        const tweenEnabled = transitionActionSupportsTween(actionType);
        if (resetValues) {
            const defaults = createTransitionItemModel(actionType, targetInput.value, readTimelineInteger(timeInput));
            tweenControl.button.selected = Boolean(defaults.tween);
            durationInput.text = String(defaults.duration);
            startInput.text = formatTransitionActionValue(actionType, defaults.startValue || []);
            endInput.text = formatTransitionActionValue(actionType, defaults.endValue || []);
            if (actionType === 9) {
                targetInput.selectedIndex = 0;
                soundInput.selectedIndex = 0;
                soundVolumeInput.text = "100";
            }
        }
        const soundAction = actionType === 9;
        const colorAction = actionType === 6;
        const visibleAction = actionType === 8;
        const iconAction = actionType === 15;
        const pairLabels: Record<number, [string, string]> = {
            0: ["X", "Y"],
            1: ["W", "H"],
            2: ["SX", "SY"],
            3: ["PX", "PY"],
            13: ["KX", "KY"],
        };
        const pairSpec = pairLabels[actionType] || null;
        const usePairControls = Boolean(pairSpec) && startInput.text.split(",").length <= 2 && endInput.text.split(",").length <= 2;

        const setTextInputVisible = (input: fgui.GTextInput, visible: boolean): void => {
            input.visible = visible;
            if (input.parent) input.parent.visible = visible;
        };

        startValueLabel.text = soundAction ? "Sound" : iconAction ? "Icon" : "Start value";
        setTextInputVisible(startInput, !soundAction && !visibleAction && !iconAction && !usePairControls);
        startColorButton.visible = colorAction;
        startVisibleToggle.host.visible = visibleAction;
        if (visibleAction) {
            startVisibleToggle.button.selected = startInput.text.trim().toLowerCase() !== "false";
        }
        startIconInput.visible = iconAction;
        if (iconAction) startIconInput.title = startInput.text;
        startPairXLabel.visible = usePairControls;
        startPairYLabel.visible = usePairControls;
        setTextInputVisible(startPairX, usePairControls);
        setTextInputVisible(startPairY, usePairControls);
        if (usePairControls && pairSpec) {
            startPairXLabel.text = pairSpec[0];
            startPairYLabel.text = pairSpec[1];
            syncRawToPair(startInput, startPairX, startPairY);
        }
        soundInput.visible = soundAction;
        soundVolumeLabel.visible = soundAction;
        setTextInputVisible(soundVolumeInput, soundAction);
        targetInput.grayed = soundAction;
        targetInput.touchable = !soundAction;
        tweenControl.host.grayed = !tweenEnabled;
        tweenControl.host.touchable = tweenEnabled;
        if (!tweenEnabled) tweenControl.button.selected = false;
        const endActive = tweenEnabled && tweenControl.button.selected;
        durationInput.editable = endActive;
        durationInput.grayed = !endActive;
        setTextInputVisible(endInput, !usePairControls);
        endInput.editable = endActive;
        endInput.grayed = !endActive;
        endColorButton.visible = colorAction && endActive;
        endPairXLabel.visible = usePairControls;
        endPairYLabel.visible = usePairControls;
        setTextInputVisible(endPairX, usePairControls);
        setTextInputVisible(endPairY, usePairControls);
        endPairX.editable = endActive;
        endPairX.grayed = !endActive;
        endPairY.editable = endActive;
        endPairY.grayed = !endActive;
        if (usePairControls && pairSpec) {
            endPairXLabel.text = pairSpec[0];
            endPairYLabel.text = pairSpec[1];
            syncRawToPair(endInput, endPairX, endPairY);
        }
        easeInput.grayed = !tweenEnabled;
        easeInput.touchable = tweenEnabled;
        repeatInput.editable = tweenEnabled;
        repeatInput.grayed = !tweenEnabled;
        yoyoControl.host.grayed = !tweenEnabled;
        yoyoControl.host.touchable = tweenEnabled;
        pathInput.editable = tweenEnabled && actionType === 0;
        pathInput.grayed = !pathInput.editable;
        pathEditButton.grayed = !pathInput.editable;
        pathEditButton.touchable = pathInput.editable;
        customEaseInput.editable = tweenEnabled && Number(easeInput.value) === 31;
        customEaseInput.grayed = !customEaseInput.editable;
        customEaseEditButton.grayed = !customEaseInput.editable;
        customEaseEditButton.touchable = customEaseInput.editable;
        hint.text = soundAction && soundResources.length === 0
            ? "Sound value: import a sound into this package first."
            : `${TRANSITION_ACTIONS[actionType]} value: ${describeTransitionActionValue(actionType)}. One Apply creates one reversible updateTransition.`;
    };
    actionInput.on(fgui.Events.STATE_CHANGED, options.eventOwner, () => updateActionState(true));
    easeInput.on(fgui.Events.STATE_CHANGED, options.eventOwner, () => updateActionState(false));
    updateActionState(false);

    addDialogFooterDivider(content, "timelineItemFooterDivider", 16, 334, 608);
    const confirm = content.getChild("n1").asButton;
    const cancel = content.getChild("n3").asButton;
    confirm.title = mode === "add" ? "添加动作" : "应用";
    confirm.setXY(430, 344);
    confirm.setSize(92, 25);
    cancel.title = "取消";
    cancel.setXY(532, 344);
    cancel.setSize(92, 25);
    content.setChildIndex(confirm, content.numChildren - 1);
    content.setChildIndex(cancel, content.numChildren - 1);
    confirm.onClick(options.eventOwner, () => {
        const actionType = Number(actionInput.value);
        const tween = transitionActionSupportsTween(actionType) && tweenControl.button.selected;
        const item: TransitionItemModel = {
            ...sourceModel,
            actionType,
            targetNodeId: actionType === 9 ? "" : targetInput.value,
            time: readTimelineInteger(timeInput),
            duration: tween ? readTimelineInteger(durationInput) : 0,
            tween,
            startValue: actionType === 9
                ? [soundInput.value, String(readTimelineInteger(soundVolumeInput))]
                : parseTransitionActionValue(actionType, startInput.text),
            endValue: tween ? parseTransitionActionValue(actionType, endInput.text) : [],
            easeType: Number(easeInput.value),
            repeat: tween ? readTimelineInteger(repeatInput) : 0,
            yoyo: tween && yoyoControl.button.selected,
            label: labelInput.text,
            endLabel: endLabelInput.text,
            path: tween && actionType === 0 ? pathInput.text : "",
            customEasePath: tween && Number(easeInput.value) === 31 ? customEaseInput.text : "",
        };
        const preparation = mode === "add"
            ? prepareAddTransitionItemModel(
                options.getWorkingProject(),
                selector,
                transitionName,
                item,
            )
            : prepareUpdateTransitionItemModel(
                options.getWorkingProject(),
                selector,
                transitionName,
                itemIndex,
                item,
            );
        if (preparation.ok === false) {
            options.setStatus(`Timeline action unavailable: ${preparation.code}. ${preparation.message}`);
            return;
        }
        setActionEnabled(confirm, false);
        void options.applyPreparation(preparation).then((applied) => {
            if (timelineLifecycle.isDisposed()) return;
            if (!applied) {
                setActionEnabled(confirm, true);
                return;
            }
            options.onApplied(itemIndex);
            options.setDebugAttribute(
                "data-fairy-editor-timeline-item",
                `${transitionName}:${itemIndex}:${mode}`,
            );
            timelineLifecycle.close();
        });
    });
    cancel.onClick(options.eventOwner, () => {
        timelineLifecycle.close();
        options.setStatus("Timeline action edit cancelled.");
    });
    dialog.contentPane = content;
    dialog.show();
    options.setActiveDialog(dialog);
    options.setDebugAttribute("data-fairy-editor-timeline-editor", `${transitionName}:${itemIndex}:${mode}`);
    options.setStatus(`${mode === "add" ? "Adding" : "Editing"} ${transitionName} action ${itemIndex}.`);
}

const TRANSITION_OPTION_IGNORE_DISPLAY_CONTROLLER = 1;
const TRANSITION_OPTION_AUTO_STOP_DISABLED = 2;
const TRANSITION_OPTION_AUTO_STOP_AT_END = 4;

export function showTransitionPropertiesEditor(options: TimelineItemEditorContext): void {
    const { selector, transitionName } = options;
    if (!selector || !transitionName) {
        options.setStatus("Transition properties unavailable: select a transition first.");
        return;
    }
    const model = getTransitionModel(
        options.getWorkingProject(),
        selector,
        transitionName,
    ) as {
        fps?: number;
        autoPlay?: boolean;
        autoPlayTimes?: number;
        autoPlayDelay?: number;
        options?: number;
    } | null;
    if (!model) {
        options.setStatus(`Transition "${transitionName}" was not found.`);
        return;
    }

    disposeGObject(options.getActiveDialog());
    const dialog = new fgui.Window();
    dialog.modal = true;
    dialog.name = "desktopTransitionPropertiesDialog";
    const content = prepareFixedConfirmDialog(`过渡属性 — ${transitionName}`, 310, 260, { keepButtons: true });

    const panel = fgui.UIPackage.createObject("Builder", "TransitionPropsPanel").asCom;
    panel.name = "desktopTransitionPropsPanel";
    panel.setXY(20, 34);
    content.addChild(panel);

    const frameRate = panel.getChild("frameRate").asComboBox;
    const currentFps = Math.max(1, Math.round(Number(model.fps ?? 24)));
    const fpsChoices = [...new Set([24, 30, 60, currentFps])].sort((a, b) => a - b).map(String);
    frameRate.items = fpsChoices;
    frameRate.values = fpsChoices;
    frameRate.selectedIndex = fpsChoices.indexOf(String(currentFps));

    const currentOptions = Number(model.options ?? 0);
    const ignoreDisplayController = panel.getChild("ignoreDisplayController").asButton;
    ignoreDisplayController.selected = (currentOptions & TRANSITION_OPTION_IGNORE_DISPLAY_CONTROLLER) !== 0;
    const autoStop = panel.getChild("autoStop").asButton;
    autoStop.selected = (currentOptions & TRANSITION_OPTION_AUTO_STOP_DISABLED) === 0;
    const autoStopAtEnd = panel.getChild("autoStopAtEnd").asComboBox;
    autoStopAtEnd.selectedIndex = (currentOptions & TRANSITION_OPTION_AUTO_STOP_AT_END) !== 0 ? 1 : 0;

    const autoPlay = panel.getChild("autoPlay").asButton;
    const autoPlayController = panel.getController("c2");
    const autoPlayRepeat = panel.getChild("autoPlayRepeat").asLabel;
    const autoPlayDelay = panel.getChild("autoPlayDelay").asLabel;
    autoPlay.selected = model.autoPlay === true;
    autoPlayController.selectedIndex = autoPlay.selected ? 1 : 0;
    autoPlayRepeat.title = String(model.autoPlayTimes ?? 1);
    autoPlayDelay.title = String(model.autoPlayDelay ?? 0);
    const syncAutoStopState = (): void => {
        autoStopAtEnd.enabled = autoStop.selected;
        autoStopAtEnd.grayed = !autoStop.selected;
    };
    const syncAutoPlayState = (): void => {
        autoPlayController.selectedIndex = autoPlay.selected ? 1 : 0;
    };
    syncAutoStopState();
    syncAutoPlayState();
    autoStop.on(fgui.Events.STATE_CHANGED, options.eventOwner, syncAutoStopState);
    autoPlay.on(fgui.Events.STATE_CHANGED, options.eventOwner, syncAutoPlayState);

    addDialogFooterDivider(content, "transitionPropsFooterDivider", 16, 210, 278);
    const save = content.getChild("n1").asButton;
    const cancel = content.getChild("n3").asButton;
    save.title = "保存";
    cancel.title = "取消";
    save.setXY(116, 220);
    save.setSize(80, 25);
    cancel.setXY(208, 220);
    cancel.setSize(80, 25);
    content.setChildIndex(save, content.numChildren - 1);
    content.setChildIndex(cancel, content.numChildren - 1);

    const lifecycle = bindModalDialogLifecycle(dialog, {
        eventOwner: options.eventOwner,
        getActiveDialog: options.getActiveDialog,
        setActiveDialog: options.setActiveDialog,
    });
    let saving = false;
    save.onClick(options.eventOwner, () => void (async () => {
        if (saving || lifecycle.isDisposed()) return;
        const nextFps = Number(frameRate.value || frameRate.text);
        const nextRepeat = Number(autoPlayRepeat.title.trim());
        const nextDelay = Number(autoPlayDelay.title.trim());
        if (!Number.isInteger(nextFps) || nextFps < 1 || nextFps > 240) {
            options.setStatus("Transition FPS must be an integer from 1 to 240.");
            return;
        }
        if (!Number.isInteger(nextRepeat) || nextRepeat < -1) {
            options.setStatus("Auto-play repeat count must be an integer >= -1.");
            return;
        }
        if (!Number.isFinite(nextDelay) || nextDelay < 0) {
            options.setStatus("Auto-play delay must be a non-negative number.");
            return;
        }
        let nextOptions = 0;
        if (ignoreDisplayController.selected) nextOptions |= TRANSITION_OPTION_IGNORE_DISPLAY_CONTROLLER;
        if (!autoStop.selected) nextOptions |= TRANSITION_OPTION_AUTO_STOP_DISABLED;
        if (autoStopAtEnd.selectedIndex === 1) nextOptions |= TRANSITION_OPTION_AUTO_STOP_AT_END;

        saving = true;
        try {
            const preparation = prepareUpdateTransition(
                options.getWorkingProject(),
                selector,
                transitionName,
                {
                    fps: nextFps,
                    autoPlay: autoPlay.selected,
                    autoPlayTimes: nextRepeat,
                    autoPlayDelay: nextDelay,
                    options: nextOptions,
                },
            );
            const applied = await options.applyPreparation(preparation);
            if (lifecycle.isDisposed() || !applied) return;
            options.setDebugAttribute(
                "data-fairy-editor-transition-props",
                `${transitionName}:fps=${nextFps}:autoPlay=${autoPlay.selected}:opt=${nextOptions}`,
            );
            options.setStatus(`Updated transition ${transitionName} properties (fps=${nextFps}).`);
            lifecycle.close();
        } finally {
            saving = false;
        }
    })());
    cancel.onClick(options.eventOwner, () => {
        lifecycle.close();
        options.setStatus("Transition properties edit cancelled.");
    });
    dialog.contentPane = content;
    dialog.show();
    dialog.centerOn(fgui.GRoot.inst, true);
    options.setActiveDialog(dialog);
    options.setDebugAttribute("data-fairy-editor-transition-props-editor", transitionName);
    options.setStatus(`Editing transition ${transitionName} properties.`);
}

function formatTransitionActionValue(actionType: number, values: unknown[]): string {
    if (actionType === 14 || actionType === 15) return String(values[0] ?? "");
    return values.map((value) => String(value)).join(",");
}

function parseTransitionActionValue(actionType: number, text: string): string[] {
    if (actionType === 14 || actionType === 15) return [text];
    return text.split(",").map((value) => value.trim());
}

function describeTransitionActionValue(actionType: number): string {
    return [
        "x,y or x,y,percentX,percentY", "width,height", "scaleX,scaleY", "pivotX,pivotY",
        "alpha", "degrees", "#RRGGBB", "frame,p|s[,animation,skin]",
        "true|false", "ui-url[,volume]", "transition[,playTimes]", "amplitude,duration",
        "brightness,contrast,saturation,hue", "skewX,skewY", "text", "ui-url",
    ][actionType] || "encoded values";
}

function readTimelineInteger(input: fgui.GTextInput): number {
    const text = input.text.trim();
    return text ? Number(text) : Number.NaN;
}
