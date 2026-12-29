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

interface DrawCallOptimizableSprite {
    drawCallOptimize?: boolean;
    displayObject?: DrawCallOptimizableSprite | null;
}

/**
 * Enables or disables LayaAir 3.4+ `Sprite.drawCallOptimize` on a FairyGUI object's `displayObject`
 * (or raw `Laya.Sprite`). Enabling this on static/scrollable editor shell chrome containers lets
 * Laya's 2D batcher group non-overlapping elements sharing textures/atlases across interleaved rows
 * (such as text titles and icon loaders), cutting WebGL draw calls without altering the authoring canvas.
 */
export function setDisplayObjectDrawCallOptimize(
    target: fgui.GObject | Laya.Sprite | null | undefined,
    enabled: boolean,
): void {
    if (!target || typeof Laya === "undefined") return;
    const candidate = target as unknown as DrawCallOptimizableSprite;
    const sprite = candidate.displayObject ?? candidate;
    if (!sprite || typeof sprite !== "object") return;
    if ("drawCallOptimize" in sprite) {
        sprite.drawCallOptimize = enabled;
    }
}

interface HitTestPriorSprite {
    hitTestPrior?: boolean;
    displayObject?: HitTestPriorSprite | null;
}

/**
 * Enables or disables LayaAir 3.4's `Sprite.hitTestPrior` bounding-box early-out on a FairyGUI
 * object's `displayObject` (or raw `Laya.Sprite`). On bounded opaque (`mouseThrough = false`)
 * editor docks, toolbars, inspector sections, and list/tree rows, this lets
 * `Laya.InputManager.getSpriteUnderPoint` reject non-hovered subtrees in a single O(1) bounds check.
 */
export function setDisplayObjectHitTestPrior(
    target: fgui.GObject | Laya.Sprite | null | undefined,
    enabled: boolean,
): void {
    if (!target || typeof Laya === "undefined") return;
    const candidate = target as unknown as HitTestPriorSprite;
    const sprite = candidate.displayObject ?? candidate;
    if (!sprite || typeof sprite !== "object") return;
    if ("hitTestPrior" in sprite) {
        sprite.hitTestPrior = enabled;
    }
}

/**
 * Prunes pointer hit-testing inside an editor shell chrome button/row cell:
 * enables `hitTestPrior` on the button itself and disables `touchable` on its purely decorative
 * `icon`, `sign`, and `title` children while leaving interactive sub-controls (`expandButton`,
 * `lock`, `status`, `button`) completely untouched.
 */
export function setButtonChromeDecorativeUntouchable(
    target: fgui.GObject | null | undefined,
): void {
    if (!target) return;
    setDisplayObjectHitTestPrior(target, true);
    const com = target.asCom;
    if (!com || typeof com.getChild !== "function") return;
    for (const childName of ["icon", "sign", "title"] as const) {
        const child = com.getChild(childName);
        if (child && child.touchable) {
            child.touchable = false;
        }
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

interface LayaWorldMatrixStore {
    dirtyM?: boolean;
    readWorldMatrix?: (slot: number, out: Float32Array) => void;
    computeWorldMatrix?: (slot: number, out: Float32Array) => void;
}

interface LayaGraphicsRendererLike {
    _transformMask?: number;
    _render?: (runner: unknown) => void;
    _onOwnerWorldTransformChanged?: () => void;
    owner?: {
        _globalTrans?: { slot?: number } | null;
    } | null;
}

interface LayaTranslationGuardRuntime {
    GraphicsRenderer?: { prototype?: LayaGraphicsRendererLike };
    Transform2DStore?: { instance?: LayaWorldMatrixStore };
    TransformKind?: { Scale?: number };
}

const WORLD_MATRIX_SCRATCH = new Float32Array(6);
const WORLD_LINEAR_EPSILON = 1e-5;

let translationRepaintGuardRefCount = 0;
let translationRepaintGuardTeardown: (() => void) | null = null;

function readOwnerWorldLinear(
    renderer: LayaGraphicsRendererLike,
    store: LayaWorldMatrixStore,
): boolean {
    const slot = renderer.owner?._globalTrans?.slot;
    if (typeof slot !== "number" || slot < 0) return false;
    if (store.dirtyM) {
        if (typeof store.computeWorldMatrix !== "function") return false;
        store.computeWorldMatrix(slot, WORLD_MATRIX_SCRATCH);
        return true;
    }
    if (typeof store.readWorldMatrix !== "function") return false;
    store.readWorldMatrix(slot, WORLD_MATRIX_SCRATCH);
    return true;
}

/**
 * Prevents LayaAir 3.4's `GraphicsRenderer._onOwnerWorldTransformChanged()` from triggering
 * full `GraphicsCommandStreamMode` rebuilds and root `WebRender2DPass.repaint = true` on pure
 * `(tx, ty)` translation changes (such as panning a container). `SpriteGlobalTransform.CHANGED`
 * is only subscribed by `GraphicsRenderer` for `ScaleTessellation`, so rebuilds are only needed
 * when the 2x2 linear transform `(a, b, c, d)` actually changes.
 */
export function installLayaTranslationRepaintGuard(): () => void {
    if (typeof Laya === "undefined") return () => {};
    translationRepaintGuardRefCount += 1;
    if (!translationRepaintGuardTeardown) {
        const runtime = Laya as unknown as LayaTranslationGuardRuntime;
        const proto = runtime.GraphicsRenderer?.prototype;
        const origTransformChanged = proto?._onOwnerWorldTransformChanged;
        const origRender = proto?._render;
        if (proto && typeof origTransformChanged === "function" && typeof origRender === "function") {
            const scaleBit = runtime.TransformKind?.Scale ?? 4;
            const lastLinearByRenderer = new WeakMap<object, Float32Array>();

            const captureLinear = (renderer: LayaGraphicsRendererLike): void => {
                const store = runtime.Transform2DStore?.instance;
                if (!store || !readOwnerWorldLinear(renderer, store)) return;
                let cached = lastLinearByRenderer.get(renderer);
                if (!cached) {
                    cached = new Float32Array(4);
                    lastLinearByRenderer.set(renderer, cached);
                }
                cached[0] = WORLD_MATRIX_SCRATCH[0];
                cached[1] = WORLD_MATRIX_SCRATCH[1];
                cached[2] = WORLD_MATRIX_SCRATCH[2];
                cached[3] = WORLD_MATRIX_SCRATCH[3];
            };

            const guardedRender = function (this: LayaGraphicsRendererLike, runner: unknown): void {
                origRender.call(this, runner);
                if (((this._transformMask ?? 0) & scaleBit) !== 0) {
                    captureLinear(this);
                }
            };

            const guardedOnOwnerWorldTransformChanged = function (
                this: LayaGraphicsRendererLike,
            ): void {
                const store = runtime.Transform2DStore?.instance;
                if (store && readOwnerWorldLinear(this, store)) {
                    const cached = lastLinearByRenderer.get(this);
                    if (
                        cached
                        && Math.abs(WORLD_MATRIX_SCRATCH[0] - cached[0]) <= WORLD_LINEAR_EPSILON
                        && Math.abs(WORLD_MATRIX_SCRATCH[1] - cached[1]) <= WORLD_LINEAR_EPSILON
                        && Math.abs(WORLD_MATRIX_SCRATCH[2] - cached[2]) <= WORLD_LINEAR_EPSILON
                        && Math.abs(WORLD_MATRIX_SCRATCH[3] - cached[3]) <= WORLD_LINEAR_EPSILON
                    ) {
                        return;
                    }
                    let next = cached;
                    if (!next) {
                        next = new Float32Array(4);
                        lastLinearByRenderer.set(this, next);
                    }
                    next[0] = WORLD_MATRIX_SCRATCH[0];
                    next[1] = WORLD_MATRIX_SCRATCH[1];
                    next[2] = WORLD_MATRIX_SCRATCH[2];
                    next[3] = WORLD_MATRIX_SCRATCH[3];
                }
                origTransformChanged.call(this);
            };

            proto._render = guardedRender;
            proto._onOwnerWorldTransformChanged = guardedOnOwnerWorldTransformChanged;

            translationRepaintGuardTeardown = () => {
                if (proto._render === guardedRender) proto._render = origRender;
                if (proto._onOwnerWorldTransformChanged === guardedOnOwnerWorldTransformChanged) {
                    proto._onOwnerWorldTransformChanged = origTransformChanged;
                }
            };
        }
    }

    let released = false;
    return () => {
        if (released) return;
        released = true;
        translationRepaintGuardRefCount = Math.max(0, translationRepaintGuardRefCount - 1);
        if (translationRepaintGuardRefCount === 0 && translationRepaintGuardTeardown) {
            const teardown = translationRepaintGuardTeardown;
            translationRepaintGuardTeardown = null;
            teardown();
        }
    };
}

export interface AdaptiveIdleRenderThrottleOptions {
    /** Keep full frame rate for this many ms after the latest user interaction. Defaults to 2000ms. */
    readonly activeWindowMs?: number;
    /** Keep full frame rate for this many ms after a dirty/repaint frame so multi-frame async updates stay smooth. Defaults to 250ms. */
    readonly dirtyTailMs?: number;
    /** Minimum ms between renders while visible and completely idle. Defaults to 150ms (~6.6 FPS). */
    readonly idleIntervalMs?: number;
    /** Minimum ms between renders while the document tab is hidden. Defaults to 1000ms (1 FPS). */
    readonly hiddenIntervalMs?: number;
    /** Return true while continuous playback/animation requires full frame rate even without user input. */
    readonly isAnimationActive?: () => boolean;
}

interface LayaAdaptiveRenderRuntime {
    Render?: {
        predicate?: ((timestamp: number) => boolean) | null;
    };
    InputManager?: {
        lastMouseTime?: number;
    };
    stage?: {
        _struct?: {
            pass?: {
                repaint?: boolean;
            } | null;
        } | null;
        _graphicUpdateList?: { size?: number } | null;
        _tranMatrixUpdateList?: { size?: number } | null;
        _subpassUpdateList?: { size?: number } | null;
    } | null;
    Timer?: {
        callLaters?: {
            _handlers?: Array<{ method?: unknown } | null> | null;
        } | null;
    } | null;
}

const IDLE_WAKE_WINDOW_EVENTS = [
    "pointerdown",
    "pointermove",
    "pointerup",
    "pointercancel",
    "mousedown",
    "mousemove",
    "mouseup",
    "wheel",
    "keydown",
    "keyup",
    "touchstart",
    "touchmove",
    "touchend",
    "input",
    "resize",
    "focus",
    "blur",
] as const;

/**
 * Installs an adaptive frame-rate predicate on `Laya.Render.predicate` so the editor runs at full
 * 60 FPS during user input, pending stage repaints/callLaters, or active playback/animations,
 * drops to low idle FPS when completely untouched, and drops to 1 FPS while the tab is hidden.
 * Returns a symmetric disposer restoring the previous predicate and detaching all DOM listeners.
 */
export function installAdaptiveIdleRenderThrottle(
    options: AdaptiveIdleRenderThrottleOptions = {},
): () => void {
    if (typeof Laya === "undefined") return () => {};
    const runtime = Laya as unknown as LayaAdaptiveRenderRuntime;
    const renderCtor = runtime.Render;
    if (!renderCtor) return () => {};

    const activeWindowMs = Math.max(200, options.activeWindowMs ?? 2000);
    const dirtyTailMs = Math.max(0, options.dirtyTailMs ?? 250);
    const idleIntervalMs = Math.max(33, options.idleIntervalMs ?? 150);
    const hiddenIntervalMs = Math.max(250, options.hiddenIntervalMs ?? 1000);

    const nowMs = (): number => (typeof performance !== "undefined" ? performance.now() : Date.now());
    let lastActivityAt = nowMs();
    let dirtyTailUntil = 0;
    let lastAllowedTimestamp = -Infinity;
    let disposed = false;

    const markActive = (): void => {
        lastActivityAt = nowMs();
    };

    const hasStageDirtyWork = (): boolean => {
        const stage = runtime.stage;
        if (!stage) return false;
        if (stage._struct?.pass?.repaint) return true;
        if ((stage._graphicUpdateList?.size ?? 0) > 0) return true;
        if ((stage._tranMatrixUpdateList?.size ?? 0) > 0) return true;
        if ((stage._subpassUpdateList?.size ?? 0) > 0) return true;
        const callLaterHandlers = runtime.Timer?.callLaters?._handlers;
        if (Array.isArray(callLaterHandlers)) {
            for (let index = 0; index < callLaterHandlers.length; index += 1) {
                if (callLaterHandlers[index]?.method != null) return true;
            }
        }
        return false;
    };

    const prevPredicate = renderCtor.predicate ?? null;
    const adaptivePredicate = (timestamp: number): boolean => {
        if (prevPredicate && !prevPredicate(timestamp)) return false;

        const isHidden = typeof document !== "undefined" && document.hidden === true;
        if (isHidden) {
            if (timestamp < lastAllowedTimestamp || timestamp - lastAllowedTimestamp >= hiddenIntervalMs) {
                lastAllowedTimestamp = timestamp;
                return true;
            }
            return false;
        }

        const lastInputAt = Math.max(
            lastActivityAt,
            Number(runtime.InputManager?.lastMouseTime || 0),
        );
        if (timestamp - lastInputAt < activeWindowMs) {
            lastAllowedTimestamp = timestamp;
            return true;
        }

        if (hasStageDirtyWork()) {
            dirtyTailUntil = Math.max(dirtyTailUntil, timestamp + dirtyTailMs);
            lastAllowedTimestamp = timestamp;
            return true;
        }

        if (timestamp < dirtyTailUntil || options.isAnimationActive?.()) {
            lastAllowedTimestamp = timestamp;
            return true;
        }

        if (timestamp < lastAllowedTimestamp || timestamp - lastAllowedTimestamp >= idleIntervalMs) {
            lastAllowedTimestamp = timestamp;
            return true;
        }

        return false;
    };

    renderCtor.predicate = adaptivePredicate;

    const listenerOptions: AddEventListenerOptions = { capture: true, passive: true };
    if (typeof window !== "undefined") {
        for (const eventName of IDLE_WAKE_WINDOW_EVENTS) {
            window.addEventListener(eventName, markActive, listenerOptions);
        }
    }
    if (typeof document !== "undefined") {
        document.addEventListener("visibilitychange", markActive, { passive: true });
    }

    return () => {
        if (disposed) return;
        disposed = true;
        if (renderCtor.predicate === adaptivePredicate) {
            renderCtor.predicate = prevPredicate;
        }
        if (typeof window !== "undefined") {
            for (const eventName of IDLE_WAKE_WINDOW_EVENTS) {
                window.removeEventListener(eventName, markActive, listenerOptions);
            }
        }
        if (typeof document !== "undefined") {
            document.removeEventListener("visibilitychange", markActive);
        }
    };
}
