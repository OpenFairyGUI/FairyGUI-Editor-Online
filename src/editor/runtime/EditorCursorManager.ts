export type EditorCursorTier = "drag" | "shortcut" | "hover" | "tool";

export interface EditorCursorSpec {
    readonly css: string;
    readonly name: string;
}

export interface EditorCursorHost {
    setCursor(css: string, name: string): void;
}

const CURSOR_TIER_ORDER: readonly EditorCursorTier[] = [
    "drag",
    "shortcut",
    "hover",
    "tool",
];

const ROTATE_CURSOR_SVG = [
    '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 20 20" fill="none">',
    '<path d="M4.5 12A6 6 0 0 1 15.5 12M2.4 9.5L4.5 12.6L7.4 10.6M12.6 10.6L15.5 12.6L17.6 9.5" stroke="#ffffff" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/>',
    '<path d="M4.5 12A6 6 0 0 1 15.5 12M2.4 9.5L4.5 12.6L7.4 10.6M12.6 10.6L15.5 12.6L17.6 9.5" stroke="#181818" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>',
    "</svg>",
].join("");

function createSvgCursorCss(svg: string, hotX: number, hotY: number, fallback: string): string {
    return `url("data:image/svg+xml,${encodeURIComponent(svg)}") ${hotX} ${hotY}, ${fallback}`;
}

export const EDITOR_CURSORS = {
    panReady: { css: "grab", name: "grab" },
    panActive: { css: "grabbing", name: "grabbing" },
    splitHorizontal: { css: "col-resize", name: "col-resize" },
    splitVertical: { css: "row-resize", name: "row-resize" },
    resizeNWSE: { css: "nwse-resize", name: "nwse-resize" },
    resizeNESW: { css: "nesw-resize", name: "nesw-resize" },
    resizeNS: { css: "ns-resize", name: "ns-resize" },
    resizeEW: { css: "ew-resize", name: "ew-resize" },
    rotateReady: {
        css: createSvgCursorCss(ROTATE_CURSOR_SVG, 10, 10, "grab"),
        name: "rotate",
    },
    rotateActive: {
        css: createSvgCursorCss(ROTATE_CURSOR_SVG, 10, 10, "grabbing"),
        name: "rotate-active",
    },
    move: { css: "move", name: "move" },
    grab: { css: "grab", name: "grab" },
    grabbing: { css: "grabbing", name: "grabbing" },
    crosshair: { css: "crosshair", name: "crosshair" },
    scrubHorizontal: { css: "ew-resize", name: "ew-resize" },
    scrubVertical: { css: "ns-resize", name: "ns-resize" },
    pointer: { css: "pointer", name: "pointer" },
    wait: { css: "wait", name: "wait" },
} as const satisfies Record<string, EditorCursorSpec>;

export function resolveResizeHandleCursor(cursor: string): EditorCursorSpec | null {
    switch (cursor) {
        case "nwse-resize":
            return EDITOR_CURSORS.resizeNWSE;
        case "nesw-resize":
            return EDITOR_CURSORS.resizeNESW;
        case "ns-resize":
            return EDITOR_CURSORS.resizeNS;
        case "ew-resize":
            return EDITOR_CURSORS.resizeEW;
        default:
            return cursor ? { css: cursor, name: cursor } : null;
    }
}

function createDomCursorHost(): EditorCursorHost {
    return {
        setCursor(css: string, name: string): void {
            if (typeof document === "undefined" || !document.body) return;
            if (document.body.style.cursor !== css) {
                document.body.style.cursor = css;
            }
            const attrValue = name || "default";
            if (document.body.getAttribute("data-fairy-editor-cursor") !== attrValue) {
                document.body.setAttribute("data-fairy-editor-cursor", attrValue);
            }
        },
    };
}

export class EditorCursorArbiter {
    private readonly layers: Record<EditorCursorTier, Map<string, EditorCursorSpec>> = {
        drag: new Map(),
        shortcut: new Map(),
        hover: new Map(),
        tool: new Map(),
    };
    private appliedCss: string | null = null;
    private appliedName: string | null = null;

    constructor(private readonly host: EditorCursorHost = createDomCursorHost()) {}

    set(tier: EditorCursorTier, owner: string, spec: EditorCursorSpec | null | undefined): void {
        const layer = this.layers[tier];
        if (!spec || !spec.css) {
            if (layer.delete(owner)) this.sync();
            return;
        }
        // Re-insert so the most recent owner within the same tier wins deterministically.
        const existing = layer.get(owner);
        const alreadyLatest = existing
            && existing.css === spec.css
            && existing.name === spec.name
            && this.getLatestOwner(layer) === owner;
        if (alreadyLatest) return;
        layer.delete(owner);
        layer.set(owner, spec);
        this.sync();
    }

    clear(tier: EditorCursorTier, owner: string): void {
        if (this.layers[tier].delete(owner)) {
            this.sync();
        }
    }

    clearOwner(owner: string): void {
        let changed = false;
        for (const tier of CURSOR_TIER_ORDER) {
            if (this.layers[tier].delete(owner)) changed = true;
        }
        if (changed) this.sync();
    }

    reset(): void {
        let changed = this.appliedCss !== null || this.appliedName !== null;
        for (const tier of CURSOR_TIER_ORDER) {
            if (this.layers[tier].size > 0) {
                this.layers[tier].clear();
                changed = true;
            }
        }
        if (changed) this.sync();
    }

    resolve(): EditorCursorSpec | null {
        for (const tier of CURSOR_TIER_ORDER) {
            const latest = this.getLatestSpec(this.layers[tier]);
            if (latest) return latest;
        }
        return null;
    }

    private getLatestOwner(layer: Map<string, EditorCursorSpec>): string | null {
        let latest: string | null = null;
        for (const key of layer.keys()) latest = key;
        return latest;
    }

    private getLatestSpec(layer: Map<string, EditorCursorSpec>): EditorCursorSpec | null {
        let latest: EditorCursorSpec | null = null;
        for (const spec of layer.values()) latest = spec;
        return latest;
    }

    private sync(): void {
        const active = this.resolve();
        const nextCss = active?.css ?? "";
        const nextName = active?.name ?? "default";
        if (this.appliedCss === nextCss && this.appliedName === nextName) return;
        this.appliedCss = nextCss;
        this.appliedName = nextName;
        this.host.setCursor(nextCss, nextName);
    }
}

const defaultEditorCursorArbiter = new EditorCursorArbiter();

export function setEditorCursor(
    tier: EditorCursorTier,
    owner: string,
    spec: EditorCursorSpec | null | undefined,
): void {
    defaultEditorCursorArbiter.set(tier, owner, spec);
}

export function clearEditorCursor(tier: EditorCursorTier, owner: string): void {
    defaultEditorCursorArbiter.clear(tier, owner);
}

export function clearEditorCursorOwner(owner: string): void {
    defaultEditorCursorArbiter.clearOwner(owner);
}

export function resetEditorCursors(): void {
    defaultEditorCursorArbiter.reset();
}

export function getActiveEditorCursor(): EditorCursorSpec | null {
    return defaultEditorCursorArbiter.resolve();
}
