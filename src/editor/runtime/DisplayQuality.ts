export const MAX_RETINAL_PIXEL_RATIO = 4;

export interface EditorRenderQualityConfig {
    readonly isAntialias: boolean;
    readonly useRetinalCanvas: boolean;
    readonly isSpriteRenderTextureAntialias: boolean;
    readonly pixelSnap: boolean;
}

/**
 * High-DPI rendering defaults for the desktop editor shell:
 * - `useRetinalCanvas`: backs the WebGL canvas with physical pixels and raises `TextRenderConfig.fontScale`.
 * - `isAntialias` + `isSpriteRenderTextureAntialias`: MSAA on main framebuffer and WebGL2 offscreen sprite RTs.
 * - `pixelSnap`: keeps 1px shell UI borders/dividers/text crisp while canvas preview subtrees opt out individually.
 */
export const EDITOR_RENDER_QUALITY_CONFIG: EditorRenderQualityConfig = {
    isAntialias: true,
    useRetinalCanvas: true,
    isSpriteRenderTextureAntialias: true,
    pixelSnap: true,
};

interface LayaPixelSnapRuntime {
    PixelSnapMode?: {
        Inherit?: number;
        On?: number;
        Off?: number;
    };
    PAL?: {
        browser?: {
            _pixelRatio?: number;
            getPixelRatio?: () => number;
        };
    };
}

interface PixelSnappableSprite {
    pixelSnap?: number;
    displayObject?: PixelSnappableSprite | null;
    numChildren?: number;
    getChildAt?: (index: number) => PixelSnappableSprite | null | undefined;
    repaint?: () => void;
}

export function resolveEffectiveDevicePixelRatio(): number {
    if (typeof window === "undefined") return 1;
    const raw = Number(window.devicePixelRatio || 1);
    if (!Number.isFinite(raw) || raw <= 1) return 1;
    return Math.min(MAX_RETINAL_PIXEL_RATIO, raw);
}

/**
 * Keeps LayaAir's cached `PAL.browser._pixelRatio` synchronized when a window moves across
 * displays with different DPI scaling or when browser zoom changes `window.devicePixelRatio`.
 */
export function syncLayaBrowserPixelRatio(): { ratio: number; changed: boolean } {
    const fallbackRatio = typeof Laya !== "undefined" ? Number(Laya.Browser?.pixelRatio || 1) : 1;
    const ratio = typeof window !== "undefined" ? resolveEffectiveDevicePixelRatio() : Math.max(1, fallbackRatio);
    if (typeof Laya === "undefined") {
        return { ratio, changed: false };
    }
    const palBrowser = (Laya as unknown as LayaPixelSnapRuntime).PAL?.browser;
    if (!palBrowser || typeof palBrowser._pixelRatio !== "number") {
        return { ratio: Math.max(1, Number(Laya.Browser?.pixelRatio || ratio)), changed: false };
    }
    const changed = Math.abs(palBrowser._pixelRatio - ratio) > 0.001;
    if (changed) {
        palBrowser._pixelRatio = ratio;
    }
    return { ratio, changed };
}

/**
 * Repaints the full Laya stage display subtree after a dynamic DPR / `TextRenderConfig.fontScale`
 * change so nested FairyGUI `GTextField` nodes re-rasterize glyphs at the updated scale.
 */
export function repaintStageDisplayTree(
    root: PixelSnappableSprite | null | undefined = (
        typeof Laya !== "undefined" ? (Laya.stage as unknown as PixelSnappableSprite | null | undefined) : null
    ),
): void {
    if (!root) return;
    const stack: PixelSnappableSprite[] = [root];
    while (stack.length > 0) {
        const node = stack.pop()!;
        if (typeof node.repaint === "function") {
            node.repaint();
        }
        const count = Number(node.numChildren || 0);
        if (count > 0 && typeof node.getChildAt === "function") {
            for (let index = 0; index < count; index += 1) {
                const child = node.getChildAt(index);
                if (child) stack.push(child);
            }
        }
    }
}

/**
 * Sets LayaAir 3.4+ `Sprite.pixelSnap` on a FairyGUI object's `displayObject` (or raw `Laya.Sprite`).
 * Disabling pixel snapping on authoring/test canvas subtrees avoids 1px stepping during zoom, pan, and animation
 * while keeping global `Laya.Config.pixelSnap = true` active for static editor shell chrome.
 */
export function setDisplayObjectPixelSnap(
    target: fgui.GObject | Laya.Sprite | null | undefined,
    enabled: boolean | "inherit",
): void {
    if (!target || typeof Laya === "undefined") return;
    const candidate = target as unknown as PixelSnappableSprite;
    const sprite = candidate.displayObject ?? candidate;
    if (!sprite || typeof sprite !== "object") return;
    const modes = (Laya as unknown as LayaPixelSnapRuntime).PixelSnapMode;
    const modeValue = enabled === "inherit"
        ? (modes?.Inherit ?? 0)
        : enabled
            ? (modes?.On ?? 1)
            : (modes?.Off ?? 2);
    if ("pixelSnap" in sprite) {
        sprite.pixelSnap = modeValue;
    }
}

/**
 * Watches `window.devicePixelRatio` transitions (e.g. moving a browser window between 1x and 2x displays)
 * using recursive `matchMedia('(resolution: ...dppx)')` subscriptions. Returns a symmetric disposer.
 */
export function observeDevicePixelRatioChanges(onChange: () => void): () => void {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
        return () => {};
    }
    let disposed = false;
    let activeMedia: MediaQueryList | null = null;
    let activeListener: (() => void) | null = null;

    const detach = (): void => {
        if (!activeMedia || !activeListener) return;
        if (typeof activeMedia.removeEventListener === "function") {
            activeMedia.removeEventListener("change", activeListener);
        } else if (typeof activeMedia.removeListener === "function") {
            activeMedia.removeListener(activeListener);
        }
        activeMedia = null;
        activeListener = null;
    };

    const arm = (): void => {
        detach();
        if (disposed) return;
        const dpr = Number(window.devicePixelRatio || 1);
        if (!Number.isFinite(dpr) || dpr <= 0) return;
        const media = window.matchMedia(`(resolution: ${dpr}dppx)`);
        const handleChange = (): void => {
            if (disposed) return;
            arm();
            onChange();
        };
        activeMedia = media;
        activeListener = handleChange;
        if (typeof media.addEventListener === "function") {
            media.addEventListener("change", handleChange);
        } else if (typeof media.addListener === "function") {
            media.addListener(handleChange);
        }
    };

    arm();
    return () => {
        disposed = true;
        detach();
    };
}
