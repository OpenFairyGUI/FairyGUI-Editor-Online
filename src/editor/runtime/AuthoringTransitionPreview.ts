import type { ProjectSnapshotDisplayNode } from "../model/ProjectSnapshot";
import type { AuthoringNodeVisualOverride } from "./AuthoringGearPreview";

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

export function getTimelineActionLabel(actionType: number): string {
    return TIMELINE_ACTION_TYPE_LABELS[actionType] || `动作 #${actionType}`;
}

export interface TimelineTrackItem {
    transitionName: string;
    itemIndex: number;
    targetNodeId: string;
    actionType: number;
    time: number;
    duration: number;
    tween: boolean;
    label?: string;
}

export interface TimelineTrack {
    key: string;
    targetNodeId: string;
    targetName: string;
    actionType: number;
    actionLabel: string;
    items: TimelineTrackItem[];
}

export function groupTimelineTracks(
    items: TimelineTrackItem[],
    nodeNames: ReadonlyMap<string, string> = new Map(),
): TimelineTrack[] {
    const tracks: TimelineTrack[] = [];
    const byKey = new Map<string, TimelineTrack>();
    for (const item of items) {
        const key = `${item.targetNodeId}\0${item.actionType}`;
        let track = byKey.get(key);
        if (!track) {
            const targetName = item.targetNodeId
                ? (nodeNames.get(item.targetNodeId) || item.targetNodeId)
                : "(组件根)";
            track = {
                key,
                targetNodeId: item.targetNodeId,
                targetName,
                actionType: item.actionType,
                actionLabel: getTimelineActionLabel(item.actionType),
                items: [],
            };
            byKey.set(key, track);
            tracks.push(track);
        }
        track.items.push(item);
    }
    for (const track of tracks) {
        track.items.sort((a, b) => a.time - b.time || a.itemIndex - b.itemIndex);
    }
    return tracks;
}

export interface TransitionPreviewItemLike {
    targetNodeId?: string;
    actionType?: number;
    time?: number;
    duration?: number;
    tween?: boolean;
    startValue?: unknown[];
    endValue?: unknown[];
    easeType?: number;
    repeat?: number;
    yoyo?: boolean;
}

export interface TransitionPreviewModelLike {
    fps?: number;
    items?: TransitionPreviewItemLike[];
}

export function evaluateEaseProgress(easeType: number, rawT: number): number {
    const t = Math.max(0, Math.min(1, rawT));
    if (t === 0 || t === 1 || easeType === 0) return t;
    switch (easeType) {
        case 1: return 1 - Math.cos((t * Math.PI) / 2); // Sine.In
        case 2: return Math.sin((t * Math.PI) / 2); // Sine.Out
        case 3: return -(Math.cos(Math.PI * t) - 1) / 2; // Sine.InOut
        case 4: return t * t; // Quad.In
        case 5: return 1 - (1 - t) * (1 - t); // Quad.Out
        case 6: return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2; // Quad.InOut
        case 7: return t * t * t; // Cubic.In
        case 8: return 1 - Math.pow(1 - t, 3); // Cubic.Out
        case 9: return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; // Cubic.InOut
        case 10: return t * t * t * t; // Quart.In
        case 11: return 1 - Math.pow(1 - t, 4); // Quart.Out
        case 12: return t < 0.5 ? 8 * Math.pow(t, 4) : 1 - Math.pow(-2 * t + 2, 4) / 2; // Quart.InOut
        case 13: return Math.pow(t, 5); // Quint.In
        case 14: return 1 - Math.pow(1 - t, 5); // Quint.Out
        case 15: return t < 0.5 ? 16 * Math.pow(t, 5) : 1 - Math.pow(-2 * t + 2, 5) / 2; // Quint.InOut
        case 16: return Math.pow(2, 10 * t - 10); // Expo.In
        case 17: return 1 - Math.pow(2, -10 * t); // Expo.Out
        case 18: return t < 0.5 ? Math.pow(2, 20 * t - 10) / 2 : (2 - Math.pow(2, -20 * t + 10)) / 2; // Expo.InOut
        case 19: return 1 - Math.sqrt(1 - t * t); // Circ.In
        case 20: return Math.sqrt(1 - Math.pow(t - 1, 2)); // Circ.Out
        case 21: return t < 0.5
            ? (1 - Math.sqrt(1 - Math.pow(2 * t, 2))) / 2
            : (Math.sqrt(1 - Math.pow(-2 * t + 2, 2)) + 1) / 2;
        case 25: { // Back.In
            const c1 = 1.70158;
            return (c1 + 1) * t * t * t - c1 * t * t;
        }
        case 26: { // Back.Out
            const c1 = 1.70158;
            return 1 + (c1 + 1) * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
        }
        case 27: { // Back.InOut
            const c2 = 1.70158 * 1.525;
            return t < 0.5
                ? (Math.pow(2 * t, 2) * ((c2 + 1) * 2 * t - c2)) / 2
                : (Math.pow(2 * t - 2, 2) * ((c2 + 1) * (t * 2 - 2) + c2) + 2) / 2;
        }
        default:
            // Elastic/Bounce/Custom smooth fallback
            return t * t * (3 - 2 * t);
    }
}

function parseNumericToken(token: unknown, fallback: number): number {
    const raw = String(token ?? "").trim();
    if (!raw || raw === "-") return fallback;
    const numeric = Number(raw);
    return Number.isFinite(numeric) ? numeric : fallback;
}

function parseHexRgb(hex: string): [number, number, number] | null {
    const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i.exec(hex.trim());
    if (!match) return null;
    return [parseInt(match[1], 16), parseInt(match[2], 16), parseInt(match[3], 16)];
}

function interpolateHexColor(startHex: string, endHex: string, progress: number): string {
    const start = parseHexRgb(startHex);
    const end = parseHexRgb(endHex);
    if (!start || !end) return progress >= 1 ? endHex : startHex;
    const lerpChannel = (a: number, b: number): string => (
        Math.max(0, Math.min(255, Math.round(a + (b - a) * progress)))
            .toString(16)
            .padStart(2, "0")
    );
    return `#${lerpChannel(start[0], end[0])}${lerpChannel(start[1], end[1])}${lerpChannel(start[2], end[2])}`;
}

function computeTweenProgress(
    frame: number,
    time: number,
    duration: number,
    repeat: number,
    yoyo: boolean,
    easeType: number,
): number {
    if (duration <= 0) return 1;
    const elapsed = Math.max(0, frame - time);
    if (repeat === 0) {
        return evaluateEaseProgress(easeType, Math.min(1, elapsed / duration));
    }
    const totalCycles = repeat < 0 ? Number.POSITIVE_INFINITY : repeat + 1;
    const cycleFloat = elapsed / duration;
    if (cycleFloat >= totalCycles) {
        const finalT = yoyo && totalCycles % 2 === 0 ? 0 : 1;
        return evaluateEaseProgress(easeType, finalT);
    }
    const cycleIndex = Math.floor(cycleFloat);
    const localT = cycleFloat - cycleIndex;
    const directedT = yoyo && cycleIndex % 2 === 1 ? 1 - localT : localT;
    return evaluateEaseProgress(easeType, directedT);
}

export function evaluateTransitionAtFrame(
    transition: TransitionPreviewModelLike | null | undefined,
    frame: number,
    baseNodes: ReadonlyMap<string, ProjectSnapshotDisplayNode>,
): Map<string, AuthoringNodeVisualOverride> {
    const overrides = new Map<string, AuthoringNodeVisualOverride>();
    const items = transition?.items || [];
    if (items.length === 0) return overrides;

    const ordered = items
        .map((item, index) => ({ item, index }))
        .sort((a, b) => Number(a.item.time || 0) - Number(b.item.time || 0) || a.index - b.index);

    for (const { item } of ordered) {
        const targetNodeId = String(item.targetNodeId || "");
        if (!targetNodeId) continue;
        const time = Math.max(0, Number(item.time || 0));
        if (frame < time) continue;

        const base = baseNodes.get(targetNodeId);
        const actionType = Number(item.actionType || 0);
        const tween = Boolean(item.tween) && Number(item.duration || 0) > 0;
        const duration = Math.max(0, Number(item.duration || 0));
        const startValues = Array.isArray(item.startValue) ? item.startValue : [];
        const endValues = Array.isArray(item.endValue) ? item.endValue : [];
        const progress = tween
            ? computeTweenProgress(
                frame,
                time,
                duration,
                Number(item.repeat || 0),
                Boolean(item.yoyo),
                Number(item.easeType || 0),
            )
            : 0;

        let target = overrides.get(targetNodeId);
        if (!target) {
            target = {};
            overrides.set(targetNodeId, target);
        }

        const lerpPair = (
            baseA: number,
            baseB: number,
        ): [number, number] => {
            const sA = parseNumericToken(startValues[0], baseA);
            const sB = parseNumericToken(startValues[1], baseB);
            if (!tween) return [sA, sB];
            const eA = parseNumericToken(endValues[0], sA);
            const eB = parseNumericToken(endValues[1], sB);
            return [
                Math.round((sA + (eA - sA) * progress) * 1000) / 1000,
                Math.round((sB + (eB - sB) * progress) * 1000) / 1000,
            ];
        };

        switch (actionType) {
            case 0: { // XY
                const [x, y] = lerpPair(target.x ?? base?.x ?? 0, target.y ?? base?.y ?? 0);
                target.x = Math.round(x);
                target.y = Math.round(y);
                break;
            }
            case 1: { // Size
                const [w, h] = lerpPair(target.width ?? base?.width ?? 1, target.height ?? base?.height ?? 1);
                target.width = Math.max(1, Math.round(w));
                target.height = Math.max(1, Math.round(h));
                break;
            }
            case 2: { // Scale
                const [sx, sy] = lerpPair(target.scaleX ?? base?.scale.x ?? 1, target.scaleY ?? base?.scale.y ?? 1);
                target.scaleX = sx;
                target.scaleY = sy;
                break;
            }
            case 3: { // Pivot
                const [px, py] = lerpPair(target.pivotX ?? base?.pivotX ?? 0, target.pivotY ?? base?.pivotY ?? 0);
                target.pivotX = Math.max(0, Math.min(1, px));
                target.pivotY = Math.max(0, Math.min(1, py));
                break;
            }
            case 4: { // Alpha
                const s = parseNumericToken(startValues[0], target.alpha ?? base?.alpha ?? 1);
                const e = tween ? parseNumericToken(endValues[0], s) : s;
                target.alpha = Math.max(0, Math.min(1, Math.round((s + (e - s) * progress) * 1000) / 1000));
                break;
            }
            case 5: { // Rotation
                const s = parseNumericToken(startValues[0], target.rotation ?? base?.rotation ?? 0);
                const e = tween ? parseNumericToken(endValues[0], s) : s;
                target.rotation = Math.round((s + (e - s) * progress) * 100) / 100;
                break;
            }
            case 6: { // Color
                const s = String(startValues[0] || target.color || base?.color || "#ffffff");
                const e = tween ? String(endValues[0] || s) : s;
                target.color = tween ? interpolateHexColor(s, e, progress) : s;
                break;
            }
            case 7: { // Animation
                const frameNum = parseNumericToken(startValues[0], 0);
                target.frame = Math.max(0, Math.trunc(frameNum));
                target.playing = String(startValues[1] || "p") !== "s";
                break;
            }
            case 8: { // Visible
                target.visible = String(startValues[0] ?? "true").toLowerCase() !== "false";
                break;
            }
            case 13: { // Skew
                const [kx, ky] = lerpPair(target.skewX ?? base?.skew.x ?? 0, target.skewY ?? base?.skew.y ?? 0);
                target.skewX = kx;
                target.skewY = ky;
                break;
            }
            case 14: { // Text
                target.text = String(startValues[0] ?? "");
                break;
            }
            case 15: { // Icon
                target.icon = String(startValues[0] ?? "");
                break;
            }
            default:
                break;
        }
    }

    return overrides;
}
