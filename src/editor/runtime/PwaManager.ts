declare const __FAIRYGUI_PWA_ENABLED__: boolean | undefined;

export interface BeforeInstallPromptEvent extends Event {
    readonly platforms: string[];
    readonly userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
    prompt(): Promise<void>;
}

export type PwaRegistrationStatus =
    | "unsupported"
    | "dev-skipped"
    | "insecure-context"
    | "registering"
    | "registered"
    | "failed";

export type PwaDisplayMode = "browser" | "standalone";

export interface PwaStateSnapshot {
    readonly registrationStatus: PwaRegistrationStatus;
    readonly displayMode: PwaDisplayMode;
    readonly canInstall: boolean;
    readonly updateAvailable: boolean;
    readonly offline: boolean;
}

export interface EditorPwaManagerOptions {
    readonly onUpdateAvailable?: () => void;
    readonly onInstallAvailable?: () => void;
    readonly onInstalled?: () => void;
    readonly onNetworkChange?: (offline: boolean) => void;
    readonly setDebugAttribute?: (name: string, value: string) => void;
    readonly allowInDev?: boolean;
}

export interface EditorPwaManager {
    getState(): PwaStateSnapshot;
    promptInstall(): Promise<"accepted" | "dismissed" | "unavailable">;
    checkForUpdate(): Promise<boolean>;
    applyUpdate(): boolean;
    dispose(): void;
}

function isProductionBuild(): boolean {
    return typeof __FAIRYGUI_PWA_ENABLED__ !== "undefined" && __FAIRYGUI_PWA_ENABLED__ === true;
}

function isSecurePwaContext(win: Window): boolean {
    if (win.isSecureContext) return true;
    const protocol = win.location?.protocol || "";
    const host = win.location?.hostname || "";
    return protocol === "https:"
        || host === "localhost"
        || host === "127.0.0.1"
        || host === "[::1]";
}

function detectStandaloneDisplayMode(win: Window): PwaDisplayMode {
    const nav = win.navigator as Navigator & { standalone?: boolean };
    if (nav.standalone === true) return "standalone";
    if (typeof win.matchMedia === "function") {
        if (
            win.matchMedia("(display-mode: standalone)").matches
            || win.matchMedia("(display-mode: window-controls-overlay)").matches
        ) {
            return "standalone";
        }
    }
    return "browser";
}

function bindMediaQueryChange(mql: MediaQueryList, listener: () => void): () => void {
    if (typeof mql.addEventListener === "function") {
        mql.addEventListener("change", listener);
        return () => mql.removeEventListener("change", listener);
    }
    if (typeof mql.addListener === "function") {
        mql.addListener(listener);
        return () => mql.removeListener(listener);
    }
    return () => {};
}

export function createEditorPwaManager(options: EditorPwaManagerOptions = {}): EditorPwaManager {
    const disposers: Array<() => void> = [];
    let disposed = false;
    let registrationStatus: PwaRegistrationStatus = "unsupported";
    let displayMode: PwaDisplayMode = "browser";
    let offline = false;
    let updateAvailable = false;
    let reloadRequested = false;
    let hasReloaded = false;
    let deferredInstallPrompt: BeforeInstallPromptEvent | null = null;
    let registration: ServiceWorkerRegistration | null = null;

    const writeDebugAttribute = (name: string, value: string): void => {
        if (options.setDebugAttribute) {
            options.setDebugAttribute(name, value);
            return;
        }
        if (typeof document !== "undefined" && document.body) {
            document.body.setAttribute(name, value);
        }
    };

    const syncDebugAttributes = (): void => {
        if (disposed) return;
        writeDebugAttribute("data-fairy-editor-pwa", registrationStatus);
        writeDebugAttribute("data-fairy-editor-pwa-display", displayMode);
        writeDebugAttribute(
            "data-fairy-editor-pwa-install",
            displayMode === "standalone"
                ? "installed"
                : deferredInstallPrompt
                    ? "available"
                    : "unavailable",
        );
        writeDebugAttribute("data-fairy-editor-pwa-update", updateAvailable ? "available" : "none");
        writeDebugAttribute("data-fairy-editor-pwa-network", offline ? "offline" : "online");
    };

    const markUpdateAvailable = (): void => {
        if (disposed || updateAvailable) return;
        updateAvailable = true;
        syncDebugAttributes();
        options.onUpdateAvailable?.();
    };

    if (typeof window !== "undefined" && typeof navigator !== "undefined") {
        displayMode = detectStandaloneDisplayMode(window);
        offline = navigator.onLine === false;

        if (typeof window.matchMedia === "function") {
            const onDisplayModeChange = (): void => {
                if (disposed) return;
                displayMode = detectStandaloneDisplayMode(window);
                syncDebugAttributes();
            };
            disposers.push(
                bindMediaQueryChange(window.matchMedia("(display-mode: standalone)"), onDisplayModeChange),
            );
            disposers.push(
                bindMediaQueryChange(
                    window.matchMedia("(display-mode: window-controls-overlay)"),
                    onDisplayModeChange,
                ),
            );
        }

        const onOnline = (): void => {
            if (disposed) return;
            offline = false;
            syncDebugAttributes();
            options.onNetworkChange?.(false);
        };
        const onOffline = (): void => {
            if (disposed) return;
            offline = true;
            syncDebugAttributes();
            options.onNetworkChange?.(true);
        };
        window.addEventListener("online", onOnline);
        window.addEventListener("offline", onOffline);
        disposers.push(() => window.removeEventListener("offline", onOffline));
        disposers.push(() => window.removeEventListener("online", onOnline));

        const onBeforeInstallPrompt = (event: Event): void => {
            if (disposed) return;
            const installEvent = event as BeforeInstallPromptEvent;
            if (typeof installEvent.prompt !== "function") return;
            event.preventDefault();
            deferredInstallPrompt = installEvent;
            syncDebugAttributes();
            options.onInstallAvailable?.();
        };
        const onAppInstalled = (): void => {
            if (disposed) return;
            deferredInstallPrompt = null;
            displayMode = detectStandaloneDisplayMode(window);
            syncDebugAttributes();
            options.onInstalled?.();
        };
        window.addEventListener("beforeinstallprompt", onBeforeInstallPrompt);
        window.addEventListener("appinstalled", onAppInstalled);
        disposers.push(() => window.removeEventListener("appinstalled", onAppInstalled));
        disposers.push(() => window.removeEventListener("beforeinstallprompt", onBeforeInstallPrompt));

        const swContainer = navigator.serviceWorker;
        if (!swContainer || typeof swContainer.register !== "function") {
            registrationStatus = "unsupported";
        } else if (!options.allowInDev && !isProductionBuild()) {
            registrationStatus = "dev-skipped";
        } else if (!isSecurePwaContext(window)) {
            registrationStatus = "insecure-context";
        } else {
            registrationStatus = "registering";
            const onControllerChange = (): void => {
                if (disposed || !reloadRequested || hasReloaded) return;
                hasReloaded = true;
                window.location.reload();
            };
            swContainer.addEventListener("controllerchange", onControllerChange);
            disposers.push(() => swContainer.removeEventListener("controllerchange", onControllerChange));

            const swUrl = new URL("./sw.js", window.location.href).href;
            void swContainer
                .register(swUrl, { scope: "./" })
                .then((reg) => {
                    if (disposed) return;
                    registration = reg;
                    registrationStatus = "registered";
                    if (reg.waiting && swContainer.controller) {
                        markUpdateAvailable();
                    }

                    const trackInstallingWorker = (worker: ServiceWorker | null): void => {
                        if (!worker || disposed) return;
                        const onStateChange = (): void => {
                            if (disposed) return;
                            if (worker.state === "installed" && swContainer.controller) {
                                markUpdateAvailable();
                            }
                        };
                        worker.addEventListener("statechange", onStateChange);
                        disposers.push(() => worker.removeEventListener("statechange", onStateChange));
                    };

                    if (reg.installing) {
                        trackInstallingWorker(reg.installing);
                    }

                    const onUpdateFound = (): void => {
                        trackInstallingWorker(reg.installing);
                    };
                    reg.addEventListener("updatefound", onUpdateFound);
                    disposers.push(() => reg.removeEventListener("updatefound", onUpdateFound));
                    syncDebugAttributes();
                })
                .catch((error) => {
                    if (disposed) return;
                    registrationStatus = "failed";
                    syncDebugAttributes();
                    console.warn("[PWA] Service Worker registration failed.", error);
                });
        }

        syncDebugAttributes();
    }

    return {
        getState(): PwaStateSnapshot {
            return {
                registrationStatus,
                displayMode,
                canInstall: deferredInstallPrompt !== null,
                updateAvailable,
                offline,
            };
        },

        async promptInstall(): Promise<"accepted" | "dismissed" | "unavailable"> {
            if (disposed || !deferredInstallPrompt) return "unavailable";
            const promptEvent = deferredInstallPrompt;
            deferredInstallPrompt = null;
            syncDebugAttributes();
            try {
                await promptEvent.prompt();
                const choice = await promptEvent.userChoice;
                syncDebugAttributes();
                return choice.outcome === "accepted" ? "accepted" : "dismissed";
            } catch (error) {
                console.warn("[PWA] Install prompt failed.", error);
                syncDebugAttributes();
                return "dismissed";
            }
        },

        async checkForUpdate(): Promise<boolean> {
            if (disposed || !registration) return false;
            try {
                await registration.update();
                if (registration.waiting && typeof navigator !== "undefined" && navigator.serviceWorker?.controller) {
                    markUpdateAvailable();
                }
                return updateAvailable || Boolean(registration.waiting);
            } catch (error) {
                console.warn("[PWA] Service Worker update check failed.", error);
                return false;
            }
        },

        applyUpdate(): boolean {
            if (disposed || !registration?.waiting) return false;
            reloadRequested = true;
            registration.waiting.postMessage({ type: "SKIP_WAITING" });
            return true;
        },

        dispose(): void {
            if (disposed) return;
            disposed = true;
            deferredInstallPrompt = null;
            registration = null;
            for (let i = disposers.length - 1; i >= 0; i--) {
                disposers[i]?.();
            }
            disposers.length = 0;
        },
    };
}
