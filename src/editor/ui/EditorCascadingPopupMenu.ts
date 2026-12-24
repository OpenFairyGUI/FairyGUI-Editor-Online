export interface PopupSubMenuConfig {
    name: string;
    title: string;
    buildMenu: () => fgui.PopupMenu;
    minWidth?: number;
    onShow?: (subMenu: fgui.PopupMenu) => void;
}

const HOVER_OPEN_DELAY_MS = 75;
const HOVER_CLOSE_DELAY_MS = 160;
const SUBMENU_OVERLAP_X = 3;
const VIEWPORT_MARGIN = 4;

const cascadingControllers = new WeakMap<fgui.PopupMenu, CascadingPopupMenuController>();

function isDisposedObject(target: { isDisposed?: boolean; disposed?: boolean } | null | undefined): boolean {
    return !target || target.isDisposed === true || target.disposed === true;
}

function isStagePointInsideObject(target: fgui.GObject | null | undefined, stageX: number, stageY: number): boolean {
    if (!target || isDisposedObject(target) || !target.parent || typeof target.globalToLocal !== "function") {
        return false;
    }
    const local = target.globalToLocal(stageX, stageY);
    return Number.isFinite(local.x)
        && Number.isFinite(local.y)
        && local.x >= -2
        && local.y >= -2
        && local.x <= target.width + 2
        && local.y <= target.height + 2;
}

function clearTimer(timerId: ReturnType<typeof setTimeout> | null): null {
    if (timerId !== null) clearTimeout(timerId);
    return null;
}

function hideAndDisposeMenu(menu: fgui.PopupMenu | null | undefined): void {
    if (!menu) return;
    const pane = menu.contentPane;
    if (pane && !isDisposedObject(pane)) {
        fgui.GRoot.inst?.hidePopup(pane);
        menu.dispose();
    }
}

export function clampContextMenuToRoot(menu: fgui.PopupMenu | null | undefined): void {
    const pane = menu?.contentPane;
    const root = typeof fgui !== "undefined" ? fgui.GRoot?.inst : null;
    if (!pane || !root || isDisposedObject(pane) || !pane.parent) return;
    if (typeof Laya === "undefined" || !Laya.stage) return;

    const rootWidth = Math.max(1, root.width);
    const rootHeight = Math.max(1, root.height);
    const pointer = root.globalToLocal(Laya.stage.mouseX, Laya.stage.mouseY);

    let x = pointer.x;
    if (x + pane.width > rootWidth - VIEWPORT_MARGIN) {
        const leftCandidate = pointer.x - pane.width;
        x = leftCandidate >= VIEWPORT_MARGIN
            ? leftCandidate
            : Math.max(VIEWPORT_MARGIN, rootWidth - pane.width - VIEWPORT_MARGIN);
    }
    x = Math.max(VIEWPORT_MARGIN, Math.min(x, Math.max(VIEWPORT_MARGIN, rootWidth - pane.width - VIEWPORT_MARGIN)));

    let y = pointer.y;
    if (y + pane.height > rootHeight - VIEWPORT_MARGIN) {
        const upCandidate = pointer.y - pane.height;
        y = upCandidate >= VIEWPORT_MARGIN
            ? upCandidate
            : Math.max(VIEWPORT_MARGIN, rootHeight - pane.height - VIEWPORT_MARGIN);
    }
    y = Math.max(VIEWPORT_MARGIN, Math.min(y, Math.max(VIEWPORT_MARGIN, rootHeight - pane.height - VIEWPORT_MARGIN)));

    pane.setXY(Math.round(x), Math.round(y));
}

function positionSubMenu(
    parentPane: fgui.GComponent,
    triggerItem: fgui.GObject,
    subPane: fgui.GComponent,
): void {
    const root = typeof fgui !== "undefined" ? fgui.GRoot?.inst : null;
    if (!root || isDisposedObject(parentPane) || isDisposedObject(triggerItem) || isDisposedObject(subPane)) return;

    const rootWidth = Math.max(1, root.width);
    const rootHeight = Math.max(1, root.height);
    const itemGlobal = triggerItem.localToGlobal(0, 0);
    const itemInRoot = root.globalToLocal(itemGlobal.x, itemGlobal.y);

    let x = parentPane.x + parentPane.width - SUBMENU_OVERLAP_X;
    if (x + subPane.width > rootWidth - VIEWPORT_MARGIN) {
        const leftCandidate = parentPane.x - subPane.width + SUBMENU_OVERLAP_X;
        x = leftCandidate >= VIEWPORT_MARGIN
            ? leftCandidate
            : Math.max(VIEWPORT_MARGIN, rootWidth - subPane.width - VIEWPORT_MARGIN);
    }
    x = Math.max(VIEWPORT_MARGIN, Math.min(x, Math.max(VIEWPORT_MARGIN, rootWidth - subPane.width - VIEWPORT_MARGIN)));

    let y = itemInRoot.y - 1;
    if (y + subPane.height > rootHeight - VIEWPORT_MARGIN) {
        y = Math.max(VIEWPORT_MARGIN, rootHeight - subPane.height - VIEWPORT_MARGIN);
    }
    if (y < VIEWPORT_MARGIN) {
        y = VIEWPORT_MARGIN;
    }

    subPane.setXY(Math.round(x), Math.round(y));
}

class CascadingPopupMenuController {
    private readonly subMenus = new Map<fgui.GObject, PopupSubMenuConfig>();
    private readonly boundHoverItems = new Set<fgui.GObject>();
    private parentController: CascadingPopupMenuController | null = null;
    private activeSubItem: fgui.GButton | null = null;
    private activeSubMenu: fgui.PopupMenu | null = null;
    private activeSubController: CascadingPopupMenuController | null = null;
    private pendingOpenItem: fgui.GButton | null = null;
    private hoverOpenTimer: ReturnType<typeof setTimeout> | null = null;
    private hoverCloseTimer: ReturnType<typeof setTimeout> | null = null;
    private disposed = false;

    constructor(readonly menu: fgui.PopupMenu) {
        const list = menu.list;
        const nativeClick = (menu as unknown as { __clickItem?: (item: fgui.GObject) => void }).__clickItem;
        if (list && typeof nativeClick === "function") {
            list.off(fgui.Events.CLICK_ITEM, menu, nativeClick);
        }
        list?.on(fgui.Events.CLICK_ITEM, this, this.onClickItem);

        const pane = menu.contentPane;
        if (pane) {
            pane.on(Laya.Event.DISPLAY, this, this.onDisplay);
            pane.on(Laya.Event.UNDISPLAY, this, this.onUndisplay);
            pane.on(Laya.Event.ROLL_OVER, this, this.onPaneRollOver);
            if (pane.displayObject?.displayedInStage) {
                this.bindHoverListeners();
            }
        }
    }

    setParent(parent: CascadingPopupMenuController | null): void {
        this.parentController = parent;
    }

    registerSubMenu(item: fgui.GButton, config: PopupSubMenuConfig): void {
        this.subMenus.set(item, config);
        if (this.menu.contentPane?.displayObject?.displayedInStage) {
            this.bindItemHover(item);
        }
    }

    private getRootController(): CascadingPopupMenuController {
        let current: CascadingPopupMenuController = this;
        while (current.parentController && !current.parentController.disposed) {
            current = current.parentController;
        }
        return current;
    }

    private cancelTimers(): void {
        this.hoverOpenTimer = clearTimer(this.hoverOpenTimer);
        this.hoverCloseTimer = clearTimer(this.hoverCloseTimer);
        this.pendingOpenItem = null;
    }

    cancelHoverCloseTimer(): void {
        this.hoverCloseTimer = clearTimer(this.hoverCloseTimer);
    }

    private cancelAncestorCloseTimers(): void {
        let ancestor = this.parentController;
        while (ancestor && !ancestor.disposed) {
            ancestor.cancelHoverCloseTimer();
            ancestor = ancestor.parentController;
        }
    }

    private isStagePointInsideSubtree(stageX: number, stageY: number): boolean {
        if (!this.activeSubMenu || !this.activeSubController) return false;
        if (isStagePointInsideObject(this.activeSubMenu.contentPane, stageX, stageY)) {
            return true;
        }
        return this.activeSubController.isStagePointInsideSubtree(stageX, stageY);
    }

    private bindHoverListeners(): void {
        this.unbindHoverListeners();
        const list = this.menu.list;
        if (!list || isDisposedObject(list)) return;
        for (let index = 0; index < list.numChildren; index += 1) {
            this.bindItemHover(list.getChildAt(index));
        }
    }

    private bindItemHover(item: fgui.GObject | null | undefined): void {
        if (!item || isDisposedObject(item) || this.boundHoverItems.has(item)) return;
        this.boundHoverItems.add(item);
        item.on(Laya.Event.ROLL_OVER, this, this.onItemRollOver, [item]);
        item.on(Laya.Event.ROLL_OUT, this, this.onItemRollOut, [item]);
    }

    private unbindHoverListeners(): void {
        for (const item of this.boundHoverItems) {
            if (!isDisposedObject(item)) {
                item.off(Laya.Event.ROLL_OVER, this, this.onItemRollOver);
                item.off(Laya.Event.ROLL_OUT, this, this.onItemRollOut);
            }
        }
        this.boundHoverItems.clear();
    }

    private onDisplay(): void {
        if (this.disposed) return;
        this.bindHoverListeners();
    }

    private onPaneRollOver(): void {
        if (this.disposed) return;
        this.cancelAncestorCloseTimers();
    }

    private onItemRollOver(item: fgui.GObject): void {
        if (this.disposed) return;
        this.cancelAncestorCloseTimers();

        const config = this.subMenus.get(item);
        if (config && item instanceof fgui.GButton) {
            this.hoverCloseTimer = clearTimer(this.hoverCloseTimer);
            if (item.grayed || !item.touchable) {
                this.hoverOpenTimer = clearTimer(this.hoverOpenTimer);
                this.pendingOpenItem = null;
                this.scheduleCloseActiveSubMenu();
                return;
            }
            if (this.activeSubItem === item && this.activeSubMenu?.contentPane?.parent) {
                item.selected = true;
                return;
            }
            this.hoverOpenTimer = clearTimer(this.hoverOpenTimer);
            this.pendingOpenItem = item;
            this.hoverOpenTimer = setTimeout(() => {
                this.hoverOpenTimer = null;
                if (this.disposed || this.pendingOpenItem !== item) return;
                this.pendingOpenItem = null;
                this.openSubMenu(item);
            }, HOVER_OPEN_DELAY_MS);
            return;
        }

        this.hoverOpenTimer = clearTimer(this.hoverOpenTimer);
        this.pendingOpenItem = null;
        if (this.activeSubMenu) {
            this.scheduleCloseActiveSubMenu();
        }
    }

    private onItemRollOut(item: fgui.GObject): void {
        if (this.disposed) return;
        if (this.pendingOpenItem === item) {
            this.hoverOpenTimer = clearTimer(this.hoverOpenTimer);
            this.pendingOpenItem = null;
        }
    }

    private scheduleCloseActiveSubMenu(): void {
        if (!this.activeSubMenu || this.hoverCloseTimer !== null) return;
        this.hoverCloseTimer = setTimeout(() => {
            this.hoverCloseTimer = null;
            if (this.disposed || !this.activeSubMenu) return;
            if (typeof Laya !== "undefined" && Laya.stage) {
                const mouseX = Laya.stage.mouseX;
                const mouseY = Laya.stage.mouseY;
                if (
                    isStagePointInsideObject(this.activeSubItem, mouseX, mouseY)
                    || this.isStagePointInsideSubtree(mouseX, mouseY)
                ) {
                    return;
                }
            }
            this.closeActiveSubMenu();
        }, HOVER_CLOSE_DELAY_MS);
    }

    private openSubMenu(triggerItem: fgui.GButton): void {
        if (this.disposed || triggerItem.grayed || !triggerItem.touchable) return;
        const pane = this.menu.contentPane;
        if (!pane || isDisposedObject(pane) || !pane.parent) return;

        const config = this.subMenus.get(triggerItem);
        if (!config) return;

        if (this.activeSubItem === triggerItem && this.activeSubMenu?.contentPane?.parent) {
            triggerItem.selected = true;
            return;
        }

        this.closeActiveSubMenu();

        const subMenu = config.buildMenu();
        const subController = attachCascadingPopupMenu(subMenu, this);
        const subPane = subMenu.contentPane;
        const targetWidth = Math.max(config.minWidth ?? 220, Math.ceil(subPane.width));
        subPane.setSize(targetWidth, subPane.height);

        this.activeSubItem = triggerItem;
        this.activeSubMenu = subMenu;
        this.activeSubController = subController;
        triggerItem.selected = true;

        const root = fgui.GRoot.inst;
        root.showPopup(subPane, triggerItem);
        positionSubMenu(pane, triggerItem, subPane);
        config.onShow?.(subMenu);
    }

    closeActiveSubMenu(): void {
        this.hoverOpenTimer = clearTimer(this.hoverOpenTimer);
        this.hoverCloseTimer = clearTimer(this.hoverCloseTimer);
        this.pendingOpenItem = null;

        const subMenu = this.activeSubMenu;
        const subController = this.activeSubController;
        const triggerItem = this.activeSubItem;
        this.activeSubMenu = null;
        this.activeSubController = null;
        this.activeSubItem = null;

        if (triggerItem && !isDisposedObject(triggerItem)) {
            triggerItem.selected = false;
        }
        if (this.menu.list && !isDisposedObject(this.menu.list)) {
            this.menu.list.selectedIndex = -1;
        }
        if (subController) {
            subController.setParent(null);
            subController.disposeTree();
        } else if (subMenu) {
            hideAndDisposeMenu(subMenu);
        }
    }

    private onChildMenuUndisplayed(childMenu: fgui.PopupMenu): void {
        if (this.activeSubMenu !== childMenu) return;
        const triggerItem = this.activeSubItem;
        const subController = this.activeSubController;
        this.activeSubMenu = null;
        this.activeSubController = null;
        this.activeSubItem = null;
        if (triggerItem && !isDisposedObject(triggerItem)) {
            triggerItem.selected = false;
        }
        if (this.menu.list && !isDisposedObject(this.menu.list)) {
            this.menu.list.selectedIndex = -1;
        }
        if (subController) {
            subController.setParent(null);
        }
        queueMicrotask(() => {
            if (subController) {
                subController.disposeTree();
            } else {
                hideAndDisposeMenu(childMenu);
            }
        });
    }

    private onClickItem(itemObject: fgui.GObject): void {
        if (this.disposed || !(itemObject instanceof fgui.GButton)) return;
        if (itemObject.grayed || !itemObject.touchable) {
            if (this.menu.list && !isDisposedObject(this.menu.list)) {
                this.menu.list.selectedIndex = -1;
            }
            return;
        }

        if (this.subMenus.has(itemObject)) {
            this.cancelTimers();
            this.openSubMenu(itemObject);
            return;
        }

        const checked = itemObject.asCom?.getController("checked");
        if (checked && checked.selectedIndex !== 0) {
            checked.selectedIndex = checked.selectedIndex === 1 ? 2 : 1;
        }

        const callback = itemObject.data;
        const root = this.getRootController();
        root.hideTree();

        if (typeof callback === "function") {
            callback();
        } else if (callback instanceof Laya.Handler) {
            callback.run();
        }
    }

    hideTree(): void {
        this.cancelTimers();
        this.closeActiveSubMenu();
        const pane = this.menu.contentPane;
        if (pane && !isDisposedObject(pane) && pane.parent) {
            fgui.GRoot.inst?.hidePopup(pane);
        }
    }

    private onUndisplay(): void {
        this.cancelTimers();
        this.unbindHoverListeners();
        this.closeActiveSubMenu();
        this.parentController?.onChildMenuUndisplayed(this.menu);
    }

    detachAndCloseChildren(): void {
        if (this.disposed) return;
        this.disposed = true;
        this.cancelTimers();
        this.unbindHoverListeners();
        this.closeActiveSubMenu();
        this.parentController = null;
        if (this.menu.list && !isDisposedObject(this.menu.list)) {
            this.menu.list.off(fgui.Events.CLICK_ITEM, this, this.onClickItem);
        }
        const pane = this.menu.contentPane;
        if (pane && !isDisposedObject(pane)) {
            pane.off(Laya.Event.DISPLAY, this, this.onDisplay);
            pane.off(Laya.Event.UNDISPLAY, this, this.onUndisplay);
            pane.off(Laya.Event.ROLL_OVER, this, this.onPaneRollOver);
        }
        this.subMenus.clear();
        cascadingControllers.delete(this.menu);
    }

    disposeTree(): void {
        this.detachAndCloseChildren();
        hideAndDisposeMenu(this.menu);
    }
}

function attachCascadingPopupMenu(
    menu: fgui.PopupMenu,
    parent: CascadingPopupMenuController | null = null,
): CascadingPopupMenuController {
    let controller = cascadingControllers.get(menu);
    if (!controller) {
        controller = new CascadingPopupMenuController(menu);
        cascadingControllers.set(menu, controller);
    }
    if (parent) {
        controller.setParent(parent);
    }
    return controller;
}

export function addPopupSubMenuItem(
    parentMenu: fgui.PopupMenu,
    config: PopupSubMenuConfig,
): fgui.GButton {
    const item = parentMenu.addItem(config.title, undefined as unknown as () => void);
    item.name = config.name;
    const shortcut = item.getChild("shortcut");
    if (shortcut) shortcut.text = "";
    const arrow = item.getChild("arrow");
    if (arrow) {
        arrow.visible = true;
        if (arrow.width > 12 || arrow.height > 12) {
            arrow.setSize(10, 10);
        }
    }
    const titleField = item.getTextField?.() || item.getChild("title")?.asTextField;
    if (titleField && parentMenu.contentPane) {
        const neededWidth = Math.min(420, Math.ceil(titleField.x + Math.max(titleField.textWidth || 0, config.title.length * 12) + 38));
        if (neededWidth > parentMenu.contentPane.width) {
            parentMenu.contentPane.width = neededWidth;
        }
    }
    const controller = attachCascadingPopupMenu(parentMenu);
    controller.registerSubMenu(item, config);
    return item;
}

export function disposeCascadingPopupMenu(menu: fgui.PopupMenu | null | undefined): void {
    if (!menu) return;
    const controller = cascadingControllers.get(menu);
    controller?.detachAndCloseChildren();
}
