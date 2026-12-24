import type {
    UamComponentLike,
    UamDisplayNodeLike,
    UamGearLike,
} from "../commands/AuthoringTransactionSupport";

export interface AuthoringNodeVisualOverride {
    visible?: boolean;
    x?: number;
    y?: number;
    width?: number;
    height?: number;
    scaleX?: number;
    scaleY?: number;
    skewX?: number;
    skewY?: number;
    pivotX?: number;
    pivotY?: number;
    alpha?: number;
    rotation?: number;
    grayed?: boolean;
    touchable?: boolean;
    color?: string;
    outlineColor?: string | null;
    text?: string;
    icon?: string;
    fontSize?: number;
    frame?: number;
    playing?: boolean;
    filterData?: string;
}

interface GearStateEntry {
    pageId?: string;
    value?: Record<string, unknown> | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function resolveGearValueForPage(
    gear: UamGearLike,
    pageId: string,
): Record<string, unknown> | null {
    const states = Array.isArray(gear.states) ? (gear.states as GearStateEntry[]) : [];
    const matched = states.find((entry) => entry && entry.pageId === pageId);
    if (matched && isRecord(matched.value)) return matched.value;
    if (isRecord(gear.defaultValue)) return gear.defaultValue;
    return null;
}

function readDisplayGearPages(gear: UamGearLike): string[] {
    const candidate = gear as UamGearLike & { visibleOnPageIds?: unknown; pages?: unknown };
    if (Array.isArray(candidate.visibleOnPageIds)) {
        return candidate.visibleOnPageIds.map((entry) => String(entry));
    }
    if (Array.isArray(candidate.pages)) {
        return candidate.pages.map((entry) => String(entry));
    }
    if (Array.isArray(gear.states)) {
        return (gear.states as GearStateEntry[])
            .map((entry) => (entry?.pageId ? String(entry.pageId) : ""))
            .filter(Boolean);
    }
    return [];
}

export function resolveComponentPreviewControllerPages(
    component: UamComponentLike | null | undefined,
    previewIndexByController: ReadonlyMap<string, number>,
): Map<string, string> {
    const pageIds = new Map<string, string>();
    for (const controller of component?.controllers || []) {
        const name = String(controller.name || "");
        const pages = controller.pages || [];
        if (!name || pages.length === 0) continue;
        const requested = previewIndexByController.has(name)
            ? previewIndexByController.get(name)!
            : Number(controller.selectedIndex || 0);
        const clamped = Math.max(0, Math.min(pages.length - 1, Math.trunc(requested)));
        const pageId = String(pages[clamped]?.id || "");
        if (pageId) pageIds.set(name, pageId);
    }
    return pageIds;
}

export function evaluateDisplayNodeGears(
    node: UamDisplayNodeLike,
    activePageIdsByController: ReadonlyMap<string, string>,
): AuthoringNodeVisualOverride | null {
    const gears = node.gears || [];
    if (gears.length === 0) return null;

    const override: AuthoringNodeVisualOverride = {};
    let hasOverride = false;
    let displayVisible: boolean | null = null;
    let display2Gear: UamGearLike | null = null;

    for (const gear of gears) {
        const kind = String(gear.kind || "");
        const controllerName = String(gear.controllerName || "");
        if (!kind || !controllerName) continue;
        const pageId = activePageIdsByController.get(controllerName);
        if (pageId === undefined) continue;

        if (kind === "display") {
            const pages = readDisplayGearPages(gear);
            displayVisible = pages.length === 0 ? true : pages.includes(pageId);
            continue;
        }
        if (kind === "display2") {
            display2Gear = gear;
            continue;
        }

        const value = resolveGearValueForPage(gear, pageId);
        if (!value) continue;

        if (kind === "xy") {
            if (typeof value.x === "number" && Number.isFinite(value.x)) override.x = value.x;
            if (typeof value.y === "number" && Number.isFinite(value.y)) override.y = value.y;
            hasOverride = true;
        } else if (kind === "size") {
            if (typeof value.width === "number" && Number.isFinite(value.width)) override.width = value.width;
            if (typeof value.height === "number" && Number.isFinite(value.height)) override.height = value.height;
            if (typeof value.scaleX === "number" && Number.isFinite(value.scaleX)) override.scaleX = value.scaleX;
            if (typeof value.scaleY === "number" && Number.isFinite(value.scaleY)) override.scaleY = value.scaleY;
            hasOverride = true;
        } else if (kind === "look") {
            if (typeof value.alpha === "number" && Number.isFinite(value.alpha)) override.alpha = value.alpha;
            if (typeof value.rotation === "number" && Number.isFinite(value.rotation)) override.rotation = value.rotation;
            if (typeof value.grayed === "boolean") override.grayed = value.grayed;
            if (typeof value.touchable === "boolean") override.touchable = value.touchable;
            hasOverride = true;
        } else if (kind === "color") {
            if (typeof value.color === "string" && value.color) override.color = value.color;
            if (value.outlineColor === null || typeof value.outlineColor === "string") {
                override.outlineColor = value.outlineColor;
            }
            hasOverride = true;
        } else if (kind === "text") {
            if (typeof value.text === "string") override.text = value.text;
            hasOverride = true;
        } else if (kind === "icon") {
            if (typeof value.icon === "string") override.icon = value.icon;
            hasOverride = true;
        } else if (kind === "fontSize") {
            if (typeof value.fontSize === "number" && Number.isFinite(value.fontSize) && value.fontSize > 0) {
                override.fontSize = value.fontSize;
                hasOverride = true;
            }
        } else if (kind === "animation") {
            if (typeof value.frame === "number" && Number.isInteger(value.frame) && value.frame >= 0) {
                override.frame = value.frame;
            }
            if (typeof value.playing === "boolean") override.playing = value.playing;
            hasOverride = true;
        }
    }

    if (display2Gear) {
        const pageId = activePageIdsByController.get(String(display2Gear.controllerName || ""));
        if (pageId !== undefined) {
            const pages = readDisplayGearPages(display2Gear);
            const match2 = pages.length === 0 ? true : pages.includes(pageId);
            const isOr = String(display2Gear.condition || "0") === "1";
            const combined = displayVisible === null
                ? match2
                : (isOr ? (displayVisible || match2) : (displayVisible && match2));
            override.visible = combined;
            hasOverride = true;
        }
    } else if (displayVisible !== null) {
        override.visible = displayVisible;
        hasOverride = true;
    }

    return hasOverride ? override : null;
}

export function evaluateComponentGearsForPreview(
    component: UamComponentLike | null | undefined,
    activePageIdsByController: ReadonlyMap<string, string>,
): Map<string, AuthoringNodeVisualOverride> {
    const overrides = new Map<string, AuthoringNodeVisualOverride>();
    if (!component || activePageIdsByController.size === 0) return overrides;
    for (const node of component.displayList || []) {
        const nodeId = String(node.id || "");
        if (!nodeId) continue;
        const override = evaluateDisplayNodeGears(node, activePageIdsByController);
        if (override) overrides.set(nodeId, override);
    }
    return overrides;
}
