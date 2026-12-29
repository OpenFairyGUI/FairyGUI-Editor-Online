export interface PublishedTestOverlayBounds {
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
}

export interface PublishedTestRootOptions {
    getOverlayBounds(allowOutsideViewport: boolean): PublishedTestOverlayBounds;
    isAdaptationEnabled(): boolean;
    getPreviewRoot(): fgui.GComponent | null;
    onPopupStateChanged?(open: boolean): void;
    onTooltipsStateChanged?(visible: boolean, text: string): void;
    onUnresolvedTipsRes?(url: string): void;
}

export interface PublishedTestRoot extends fgui.GRoot {
    bindStage(): void;
    unbindStage(): void;
    setTipsRes(url: string): void;
    getTipsRes(): string;
    clearOverlays(disposeTooltipCache?: boolean): void;
}

type PublishedTestRootConstructor = new (options: PublishedTestRootOptions) => PublishedTestRoot;

let cachedPublishedTestRootCtor: PublishedTestRootConstructor | null = null;

function getPublishedTestRootConstructor(): PublishedTestRootConstructor {
    if (cachedPublishedTestRootCtor) return cachedPublishedTestRootCtor;

    /**
     * Isolated GRoot hosted inside TestView's scaled viewport.
     *
     * Constructed lazily so importing editor modules in Node verification
     * scripts (where global `fgui` is absent) does not evaluate `extends fgui.GRoot`
     * at module load time.
     *
     * Because GObject.prototype.root walks ancestors for the nearest `fgui.GRoot`,
     * every published widget inside TestView automatically routes its native
     * ComboBox dropdowns, linked popups, PopupMenus, and hover tooltips here
     * instead of mutating or leaking into the editor shell's global GRoot.inst.
     */
    class RuntimePublishedTestRoot extends fgui.GRoot implements PublishedTestRoot {
        private readonly popups: fgui.GObject[] = [];
        private readonly justClosed: fgui.GObject[] = [];
        private checkPopupsGuard = false;
        private activeTooltip: fgui.GObject | null = null;
        private tipsResUrl = "";
        private tipsWin: fgui.GObject | null = null;
        private reportedUnresolvedTipsRes = "";
        private stageBound = false;

        constructor(private readonly options: PublishedTestRootOptions) {
            super();
            this.name = "desktopPublishedTestRootContainer";
            this.opaque = false;
            // Prevent GRoot.__addedToStage from resizing this root to Laya.stage
            // or registering unmanaged global listeners.
            this.displayObject.offAll(Laya.Event.DISPLAY);
            const modalLayer = new fgui.GGraph();
            modalLayer.name = "desktopPublishedTestModalLayer";
            modalLayer.touchable = false;
            modalLayer.drawRect(0, "", fgui.UIConfig.modalLayerColor);
            (this as unknown as { _modalLayer?: fgui.GGraph })._modalLayer = modalLayer;
        }

        bindStage(): void {
            if (this.stageBound || typeof Laya === "undefined" || !Laya.stage) return;
            this.stageBound = true;
            Laya.stage.on(Laya.Event.MOUSE_DOWN, this, this.onStageMouseDown);
            Laya.stage.on(Laya.Event.MOUSE_UP, this, this.onStageMouseUp);
        }

        unbindStage(): void {
            if (!this.stageBound) return;
            this.stageBound = false;
            if (typeof Laya !== "undefined" && Laya.stage) {
                Laya.stage.off(Laya.Event.MOUSE_DOWN, this, this.onStageMouseDown);
                Laya.stage.off(Laya.Event.MOUSE_UP, this, this.onStageMouseUp);
            }
        }

        setTipsRes(url: string): void {
            const normalized = url.trim();
            if (normalized === this.tipsResUrl) return;
            this.disposeCachedTipsWin();
            this.tipsResUrl = normalized;
            this.reportedUnresolvedTipsRes = "";
        }

        getTipsRes(): string {
            return this.tipsResUrl;
        }

        override get hasAnyPopup(): boolean {
            return this.popups.length > 0;
        }

        override showPopup(
            popup: fgui.GObject,
            target?: fgui.GObject,
            dir?: fgui.PopupDirection | boolean,
        ): void {
            if (!popup) return;
            const existingIndex = this.popups.indexOf(popup);
            if (existingIndex !== -1) {
                for (let i = this.popups.length - 1; i >= existingIndex; i -= 1) {
                    const popped = this.popups.pop();
                    if (popped) this.closeSinglePopup(popped);
                }
            }
            this.popups.push(popup);
            if (target) {
                let current: fgui.GObject | null = target;
                while (current) {
                    if (current.parent === this) {
                        if (popup.sortingOrder < current.sortingOrder) {
                            popup.sortingOrder = current.sortingOrder;
                        }
                        break;
                    }
                    current = current.parent;
                }
            }
            this.addChild(popup);
            popup.ensureSizeCorrect?.();

            let anchorX = 0;
            let anchorY = 0;
            let anchorWidth = 0;
            let anchorHeight = 0;
            if (target) {
                const globalRect = target.localToGlobalRect(0, 0, target.width, target.height);
                const localRect = this.globalToLocalRect(
                    globalRect.x,
                    globalRect.y,
                    globalRect.width,
                    globalRect.height,
                );
                anchorX = localRect.x;
                anchorY = localRect.y;
                anchorWidth = localRect.width;
                anchorHeight = localRect.height;
            } else {
                const mouseX = typeof Laya !== "undefined" && Laya.stage ? Laya.stage.mouseX : 0;
                const mouseY = typeof Laya !== "undefined" && Laya.stage ? Laya.stage.mouseY : 0;
                const localPt = this.globalToLocal(mouseX, mouseY);
                anchorX = localPt.x;
                anchorY = localPt.y;
            }

            const allowOutsideViewport = !this.options.isAdaptationEnabled()
                || target === this.options.getPreviewRoot();
            const bounds = this.options.getOverlayBounds(allowOutsideViewport);
            const popupWidth = Math.max(0, popup.width);
            const popupHeight = Math.max(0, popup.height);

            let xx = anchorX;
            if (xx + popupWidth > bounds.maxX) {
                xx = anchorX + anchorWidth - popupWidth;
            }
            if (xx < bounds.minX) {
                xx = bounds.minX;
            }

            let yy = anchorY + anchorHeight;
            const autoDir = dir === undefined || dir === null || dir === fgui.PopupDirection.Auto;
            const preferUp = dir === false || dir === fgui.PopupDirection.Up;
            if ((autoDir && yy + popupHeight > bounds.maxY) || preferUp) {
                yy = anchorY - popupHeight - 1;
                if (yy < bounds.minY) {
                    yy = bounds.minY;
                    xx += anchorWidth / 2;
                }
            }
            popup.setXY(Math.round(xx), Math.round(yy));
            this.options.onPopupStateChanged?.(this.popups.length > 0);
        }

        override togglePopup(
            popup: fgui.GObject,
            target?: fgui.GObject,
            dir?: fgui.PopupDirection | boolean,
        ): void {
            if (!popup || this.justClosed.includes(popup)) return;
            this.showPopup(popup, target, dir);
        }

        override hidePopup(popup?: fgui.GObject): void {
            const hadPopups = this.popups.length > 0;
            if (popup) {
                const index = this.popups.indexOf(popup);
                if (index !== -1) {
                    for (let i = this.popups.length - 1; i >= index; i -= 1) {
                        const popped = this.popups.pop();
                        if (popped) this.closeSinglePopup(popped);
                    }
                }
            } else {
                for (let i = this.popups.length - 1; i >= 0; i -= 1) {
                    this.closeSinglePopup(this.popups[i]);
                }
                this.popups.length = 0;
            }
            if (hadPopups !== (this.popups.length > 0)) {
                this.options.onPopupStateChanged?.(this.popups.length > 0);
            }
        }

        override checkPopups(clickTarget: Laya.Sprite): void {
            if (this.checkPopupsGuard) return;
            this.checkPopupsGuard = true;
            this.justClosed.length = 0;
            if (this.popups.length === 0) return;

            const stage = this.displayObject.stage;
            let current: Laya.Node | null = clickTarget;
            while (current && current !== stage) {
                const owner = (current as unknown as { $owner?: fgui.GObject }).$owner;
                if (owner) {
                    const index = this.popups.indexOf(owner);
                    if (index !== -1) {
                        for (let i = this.popups.length - 1; i > index; i -= 1) {
                            const popped = this.popups.pop();
                            if (popped) {
                                this.closeSinglePopup(popped);
                                this.justClosed.push(popped);
                            }
                        }
                        this.options.onPopupStateChanged?.(this.popups.length > 0);
                        return;
                    }
                }
                current = current.parent;
            }

            for (let i = this.popups.length - 1; i >= 0; i -= 1) {
                const popped = this.popups[i];
                this.closeSinglePopup(popped);
                this.justClosed.push(popped);
            }
            this.popups.length = 0;
            this.options.onPopupStateChanged?.(false);
        }

        override showTooltips(msg: string): void {
            if (!msg) {
                this.hideTooltips();
                return;
            }
            if (!this.tipsResUrl) {
                // Match AIR TestView: do not leak the editor shell's Basic/TooltipsWin
                // when the project itself has no settings.common.tipsRes configured.
                this.hideTooltips();
                return;
            }
            if (!this.tipsWin) {
                const created = this.instantiateTipsWin(this.tipsResUrl);
                if (!created) {
                    if (this.reportedUnresolvedTipsRes !== this.tipsResUrl) {
                        this.reportedUnresolvedTipsRes = this.tipsResUrl;
                        this.options.onUnresolvedTipsRes?.(this.tipsResUrl);
                    }
                    return;
                }
                created.touchable = false;
                this.tipsWin = created;
            }
            this.tipsWin.text = msg;
            this.tipsWin.ensureSizeCorrect?.();
            this.showTooltipsWin(this.tipsWin);
        }

        override showTooltipsWin(tooltipWin: fgui.GObject, position?: Laya.Point): void {
            this.hideTooltips();
            if (!tooltipWin) return;
            this.activeTooltip = tooltipWin;
            tooltipWin.ensureSizeCorrect?.();

            const stageX = position
                ? position.x
                : (typeof Laya !== "undefined" && Laya.stage ? Laya.stage.mouseX : 0) + 10;
            const stageY = position
                ? position.y
                : (typeof Laya !== "undefined" && Laya.stage ? Laya.stage.mouseY : 0) + 20;
            const localPt = this.globalToLocal(stageX, stageY);
            const bounds = this.options.getOverlayBounds(!this.options.isAdaptationEnabled());
            const tipWidth = Math.max(0, tooltipWin.width);
            const tipHeight = Math.max(0, tooltipWin.height);

            let xx = localPt.x;
            let yy = localPt.y;
            let flippedX = false;
            if (xx + tipWidth > bounds.maxX) {
                xx = Math.min(xx - tipWidth - 1, bounds.maxX - tipWidth);
                if (xx < bounds.minX) xx = bounds.minX + 10;
                flippedX = true;
            }
            if (yy + tipHeight > bounds.maxY) {
                yy = Math.min(yy - tipHeight - 1, bounds.maxY - tipHeight);
                if (!flippedX && xx - tipWidth - 1 > bounds.minX) {
                    xx = xx - tipWidth - 1;
                }
                if (yy < bounds.minY) yy = bounds.minY + 10;
            }
            tooltipWin.setXY(Math.round(xx), Math.round(yy));
            this.addChild(tooltipWin);
            this.options.onTooltipsStateChanged?.(true, tooltipWin.text || "");
        }

        override hideTooltips(): void {
            if (!this.activeTooltip) return;
            if (this.activeTooltip.parent) {
                this.activeTooltip.parent.removeChild(this.activeTooltip);
            }
            this.activeTooltip = null;
            this.options.onTooltipsStateChanged?.(false, "");
        }

        clearOverlays(disposeTooltipCache = false): void {
            this.hidePopup();
            this.hideTooltips();
            this.justClosed.length = 0;
            if (disposeTooltipCache) {
                this.disposeCachedTipsWin();
                this.reportedUnresolvedTipsRes = "";
            }
        }

        override dispose(): void {
            this.unbindStage();
            this.clearOverlays(true);
            super.dispose();
        }

        private onStageMouseDown(event: Laya.Event): void {
            if (this.activeTooltip) this.hideTooltips();
            this.checkPopups(event.target as Laya.Sprite);
        }

        private onStageMouseUp(): void {
            this.checkPopupsGuard = false;
        }

        private closeSinglePopup(target: fgui.GObject): void {
            if (!target.parent) return;
            if (target instanceof fgui.Window) {
                target.hide();
            } else {
                this.removeChild(target);
            }
        }

        private instantiateTipsWin(url: string): fgui.GObject | null {
            const uiPackageCtor = fgui.UIPackage as unknown as { _constructing?: number };
            const prevConstructing = typeof uiPackageCtor._constructing === "number"
                ? uiPackageCtor._constructing
                : null;
            try {
                return fgui.UIPackage.createObjectFromURL(url) || null;
            } catch {
                if (prevConstructing !== null && uiPackageCtor._constructing !== prevConstructing) {
                    uiPackageCtor._constructing = prevConstructing;
                }
                return null;
            }
        }

        private disposeCachedTipsWin(): void {
            if (!this.tipsWin) return;
            if (this.activeTooltip === this.tipsWin) {
                this.hideTooltips();
            }
            if (this.tipsWin.parent) {
                this.tipsWin.parent.removeChild(this.tipsWin);
            }
            this.tipsWin.dispose();
            this.tipsWin = null;
        }
    }

    cachedPublishedTestRootCtor = RuntimePublishedTestRoot;
    return RuntimePublishedTestRoot;
}

export function createPublishedTestRoot(options: PublishedTestRootOptions): PublishedTestRoot {
    const Ctor = getPublishedTestRootConstructor();
    return new Ctor(options);
}
