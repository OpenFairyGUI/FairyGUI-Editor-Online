const SPLASH_ELEMENT_ID = "editor-splash";
const SPLASH_PROGRESS_ID = "editor-splash-progress";
const SPLASH_STATUS_ID = "editor-splash-status";
const SPLASH_PERCENT_ID = "editor-splash-percent";
const SPLASH_RELOAD_ID = "editor-splash-reload";
const SPLASH_EXIT_TIMEOUT_MS = 600;

let currentProgress = 12;
let dismissPromise: Promise<void> | null = null;
let supportsDisplayTransition: boolean | undefined;

function setSplashDebugState(state: "loading" | "closing" | "hidden" | "error"): void {
    if (typeof document === "undefined" || !document.body) return;
    document.body.setAttribute("data-fairy-editor-splash", state);
}

function getSplashElement(): HTMLElement | null {
    if (typeof document === "undefined") return null;
    return document.getElementById(SPLASH_ELEMENT_ID);
}

/**
 * Probes whether discrete `display` transitions actually animate (guards Firefox 129+,
 * which parses `transition-behavior: allow-discrete` without delaying `display: none`).
 */
function canTransitionDisplay(): boolean {
    if (supportsDisplayTransition !== undefined) return supportsDisplayTransition;
    if (
        typeof window === "undefined"
        || typeof document === "undefined"
        || !window.CSS?.supports?.("transition-behavior", "allow-discrete")
        || !document.body
    ) {
        supportsDisplayTransition = false;
        return false;
    }
    const probe = document.createElement("div");
    probe.style.cssText = "transition: display 1s allow-discrete !important; display: block;";
    document.body.appendChild(probe);
    window.getComputedStyle(probe).display;
    probe.style.display = "none";
    supportsDisplayTransition = window.getComputedStyle(probe).display === "block";
    probe.remove();
    return supportsDisplayTransition;
}

function waitAnimationFrames(count: number): Promise<void> {
    if (typeof window === "undefined" || typeof window.requestAnimationFrame !== "function") {
        return Promise.resolve();
    }
    return new Promise((resolve) => {
        let remaining = Math.max(1, count);
        const step = (): void => {
            remaining -= 1;
            if (remaining <= 0) resolve();
            else window.requestAnimationFrame(step);
        };
        window.requestAnimationFrame(step);
    });
}

export function updateEditorSplash(progress: number, statusMessage: string): void {
    const splash = getSplashElement();
    if (!splash || splash.dataset.state === "error" || dismissPromise) return;

    const clamped = Math.max(currentProgress, Math.min(100, Math.round(progress)));
    currentProgress = clamped;

    const bar = document.getElementById(SPLASH_PROGRESS_ID) as HTMLProgressElement | null;
    if (bar) bar.value = clamped;

    const status = document.getElementById(SPLASH_STATUS_ID);
    if (status && statusMessage) status.textContent = statusMessage;

    const percent = document.getElementById(SPLASH_PERCENT_ID);
    if (percent) percent.textContent = `${clamped}%`;

    setSplashDebugState("loading");
}

export function failEditorSplash(errorMessage: string): void {
    const splash = getSplashElement();
    if (!splash) return;

    splash.hidden = false;
    splash.removeAttribute("data-closing");
    splash.dataset.state = "error";
    splash.setAttribute("aria-busy", "false");

    const status = document.getElementById(SPLASH_STATUS_ID);
    if (status) status.textContent = errorMessage || "编辑器初始化失败，请刷新重试。";

    const reloadBtn = document.getElementById(SPLASH_RELOAD_ID) as HTMLButtonElement | null;
    if (reloadBtn && !reloadBtn.dataset.bound) {
        reloadBtn.dataset.bound = "true";
        reloadBtn.addEventListener("click", () => {
            window.location.reload();
        });
    }

    setSplashDebugState("error");
}

export function dismissEditorSplash(): Promise<void> {
    if (dismissPromise) return dismissPromise;
    const splash = getSplashElement();
    if (!splash) {
        setSplashDebugState("hidden");
        return Promise.resolve();
    }

    updateEditorSplash(100, "工作台已就绪");
    dismissPromise = (async () => {
        // Wait two frames so the mounted WebGL MainView paints underneath before revealing it.
        await waitAnimationFrames(2);
        if (!splash.isConnected || splash.dataset.state === "error") return;

        splash.setAttribute("aria-busy", "false");
        setSplashDebugState("closing");

        if (canTransitionDisplay()) {
            splash.hidden = true;
        } else {
            splash.setAttribute("data-closing", "");
        }

        const animations = typeof splash.getAnimations === "function" ? splash.getAnimations() : [];
        if (animations.length > 0) {
            await Promise.race([
                Promise.allSettled(animations.map((animation) => animation.finished)),
                new Promise<void>((resolve) => {
                    setTimeout(resolve, SPLASH_EXIT_TIMEOUT_MS);
                }),
            ]);
        }

        if (splash.isConnected && splash.dataset.state !== "error") {
            splash.remove();
            setSplashDebugState("hidden");
        }
    })();

    return dismissPromise;
}
