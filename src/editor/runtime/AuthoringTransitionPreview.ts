import {
    getTimelineActionLabel as getSharedTimelineActionLabel,
    groupTimelineTracks as groupSharedTimelineTracks,
    type TimelineTrack,
    type TimelineTrackItem,
} from "@openfairygui/preview-kit";

export {
    evaluateCustomEaseProgress,
    evaluateEaseProgress,
    evaluateTransitionAtFrame,
    evaluateTransitionPathPoint,
    type TimelineTrack,
    type TimelineTrackItem,
    type TransitionPreviewItemLike,
    type TransitionPreviewModelLike,
} from "@openfairygui/preview-kit";

export const TIMELINE_ACTION_TYPE_LABELS: readonly string[] = [
    "位置",
    "尺寸",
    "缩放",
    "轴心",
    "透明度",
    "旋转",
    "颜色",
    "动画",
    "可见",
    "音效",
    "动效",
    "抖动",
    "颜色滤镜",
    "倾斜",
    "文本",
    "图标",
];

const ZH_TIMELINE_LABEL_OPTIONS = {
    actionLabels: TIMELINE_ACTION_TYPE_LABELS,
    formatUnknownAction: (actionType: number) => `动作 #${actionType}`,
    rootLabel: "(组件根)",
} as const;

export function getTimelineActionLabel(actionType: number): string {
    return getSharedTimelineActionLabel(actionType, ZH_TIMELINE_LABEL_OPTIONS);
}

export function groupTimelineTracks(
    items: readonly TimelineTrackItem[],
    nodeNames: ReadonlyMap<string, string> = new Map(),
): TimelineTrack[] {
    return groupSharedTimelineTracks(items, nodeNames, ZH_TIMELINE_LABEL_OPTIONS);
}
