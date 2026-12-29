import type { EditorProjectSnapshot, ProjectSnapshotComponent } from "../model/ProjectSnapshot";
import {
    getDesktopGroupPath,
    getDesktopGroupScopeNodeIds,
    reconcileDesktopGroupPath,
} from "../runtime/DesktopGroupIsolation";
import {
    closeDesktopDocumentTab,
    cycleDesktopDocumentTab,
    getDesktopDocumentTabId,
    openDesktopDocumentTab,
    reconcileDesktopDocumentTabs,
    type DesktopDocumentTab,
} from "../runtime/DesktopDocumentTabs";
import {
    disposePopupMenu,
    measureButtonTextWidth,
    setOverflowButtonTitle,
} from "./EditorFormControls";
import {
    clearEditorCursor,
    EDITOR_CURSORS,
    setEditorCursor,
} from "../runtime/EditorCursorManager";

const DOCUMENT_TAB_DRAG_CURSOR_OWNER = "document-tab-drag";

export type DocumentNodeSelection = { nodeIds: string[]; primaryNodeId: string };
export type PersistedDocumentGroupPath = DesktopDocumentTab & { groupIds: string[] };

export type DocumentWorkspaceContext = {
    activateDocument(documentTab: DesktopDocumentTab): void;
    closeDocument(documentTab: DesktopDocumentTab, event?: Laya.Event): void;
    closeOtherDocuments?(documentTab: DesktopDocumentTab): void;
    closeAllDocuments?(): void;
    changeGroupPathDepth(targetDepth: number): void;
    setDebugAttribute(name: string, value: string): void;
};

export class DocumentWorkspaceController {
    private openTabs: DesktopDocumentTab[] = [];
    private readonly nodeSelections = new Map<string, DocumentNodeSelection>();
    private readonly groupPaths = new Map<string, string[]>();
    private readonly tabs: fgui.GList;
    private readonly groupPathBar: fgui.GComponent;
    private readonly groupPathList: fgui.GList;
    private tabContextMenu: fgui.PopupMenu | null = null;
    private lastRenderSnapshot: EditorProjectSnapshot | null = null;
    private lastRenderActive: DesktopDocumentTab | null = null;
    private lastRenderDirtyDocuments: ReadonlySet<string> = new Set();
    private draggingTabId: string | null = null;
    private dragStartStageX = 0;
    private dragMoved = false;

    constructor(documentPanel: fgui.GComponent, private readonly context: DocumentWorkspaceContext) {
        this.tabs = documentPanel.getChild("tabs").asList;
        this.groupPathBar = documentPanel.getChild("groupPathBar").asCom;
        this.groupPathList = this.groupPathBar.getChild("list").asList;
        this.groupPathBar.visible = false;
        this.tabs.on(fgui.Events.CLICK_ITEM, this, this.onTabClick);
        this.groupPathList.on(fgui.Events.CLICK_ITEM, this, this.onGroupPathClick);
    }

    get count(): number {
        return this.openTabs.length;
    }

    getOpenTabs(): DesktopDocumentTab[] {
        return this.openTabs.map((tab) => ({ ...tab }));
    }

    clear(): void {
        this.openTabs = [];
        this.nodeSelections.clear();
        this.groupPaths.clear();
        this.lastRenderDirtyDocuments = new Set();
        this.tabs.removeChildrenToPool();
        this.tabs.selectedIndex = -1;
        this.groupPathList.removeChildrenToPool();
        this.groupPathBar.visible = false;
        this.context.setDebugAttribute("data-fairy-editor-document-tabs", "");
        this.context.setDebugAttribute("data-fairy-editor-document-tab-count", "0");
        this.context.setDebugAttribute("data-fairy-editor-active-document", "");
        this.context.setDebugAttribute("data-fairy-editor-dirty-document-tabs", "");
        this.context.setDebugAttribute("data-fairy-editor-group-path", "root");
    }

    dispose(): void {
        this.cancelTabDrag();
        disposePopupMenu(this.tabContextMenu);
        this.tabContextMenu = null;
        this.tabs.off(fgui.Events.CLICK_ITEM, this, this.onTabClick);
        this.groupPathList.off(fgui.Events.CLICK_ITEM, this, this.onGroupPathClick);
        this.clear();
    }

    render(
        snapshot: EditorProjectSnapshot,
        activeDocument: DesktopDocumentTab | null,
        dirtyDocuments: ReadonlySet<string> = new Set(),
    ): void {
        this.lastRenderSnapshot = snapshot;
        this.lastRenderActive = activeDocument ? { ...activeDocument } : null;
        this.lastRenderDirtyDocuments = new Set(dirtyDocuments);
        const availableDocuments = this.getAvailableDocuments(snapshot);
        this.openTabs = reconcileDesktopDocumentTabs(
            this.openTabs,
            availableDocuments,
            activeDocument,
        ).tabs;
        this.tabs.removeChildrenToPool();
        const componentIcon = fgui.UIPackage.getItemURL("Builder", "icon_component");
        const dirtyOpenTabIds: string[] = [];
        for (const documentTab of this.openTabs) {
            const pkg = snapshot.packages.find((candidate) => candidate.id === documentTab.packageId);
            const component = pkg?.components.find((candidate) => candidate.id === documentTab.componentId);
            if (!pkg || !component) continue;
            const tab = this.tabs.addItemFromPool().asButton;
            tab.relations?.clearAll?.();
            tab.name = `desktopDocumentTab-${component.id}`;
            const tabLabel = `${pkg.name}/${component.name}`;
            tab.icon = componentIcon;
            tab.data = documentTab;
            const closeButton = tab.asCom.getChild("closeButton");
            const titleField = tab.getChild("title")?.asTextField || null;
            const titleX = titleField ? Math.max(24, titleField.x) : 26;
            const closeWidth = closeButton ? Math.max(16, closeButton.width) : 20;
            const rightPadding = closeWidth + 10;
            tab.title = tabLabel;
            tab.tooltips = tabLabel;
            const textWidth = titleField
                ? measureButtonTextWidth(titleField, tabLabel)
                : tabLabel.length * 8;
            const tabWidth = Math.min(248, Math.max(96, titleX + textWidth + rightPadding));
            tab.setSize(tabWidth, 28);
            if (titleField) {
                titleField.autoSize = fgui.AutoSizeType.None;
                titleField.singleLine = true;
                titleField.setSize(Math.max(24, tabWidth - titleX - rightPadding + 4), Math.max(18, titleField.height));
                titleField.displayObject.overflow = Laya.Text.ELLIPSIS;
                titleField.ensureSizeCorrect?.();
            } else {
                setOverflowButtonTitle(tab, tabLabel);
            }
            if (closeButton) {
                closeButton.x = Math.max(titleX + 18, tabWidth - closeWidth - 4);
                closeButton.tooltips = `关闭 ${tabLabel}`;
                closeButton.offClick(this, this.onTabClose);
                closeButton.onClick(this, this.onTabClose, [documentTab]);
            }
            const tabId = getDesktopDocumentTabId(documentTab);
            const isActive = tabId === (
                activeDocument ? getDesktopDocumentTabId(activeDocument) : ""
            );
            const isModified = dirtyDocuments.has(tabId);
            if (isModified) dirtyOpenTabIds.push(tabId);
            tab.selected = isActive;
            const modifiedController = tab.asCom.getController("modified");
            if (modifiedController) modifiedController.selectedIndex = isModified ? 1 : 0;
            // FileTabButton.xml overrides closeButton's initial modified controller to 1 while tab.modified starts at 0.
            // Explicitly sync closeButton so clean active/hovered or pooled tabs never stay stuck on dot3.png.
            const closeModifiedController = closeButton?.asCom?.getController("modified") || null;
            if (closeModifiedController) closeModifiedController.selectedIndex = isModified ? 1 : 0;
            tab.off(Laya.Event.MOUSE_DOWN, this, this.onTabMouseDown);
            tab.on(Laya.Event.MOUSE_DOWN, this, this.onTabMouseDown, [documentTab]);
            tab.off(Laya.Event.RIGHT_MOUSE_DOWN, this, this.onTabRightMouseDown);
            tab.on(Laya.Event.RIGHT_MOUSE_DOWN, this, this.onTabRightMouseDown, [documentTab, tab]);
        }
        this.tabs.setBoundsChangedFlag();
        this.tabs.ensureBoundsCorrect();
        this.tabs.selectedIndex = this.openTabs.findIndex((tab) => (
            activeDocument && getDesktopDocumentTabId(tab) === getDesktopDocumentTabId(activeDocument)
        ));
        this.context.setDebugAttribute("data-fairy-editor-document-tabs", this.openTabs.map(getDesktopDocumentTabId).join("|"));
        this.context.setDebugAttribute("data-fairy-editor-document-tab-count", String(this.openTabs.length));
        this.context.setDebugAttribute("data-fairy-editor-active-document", activeDocument ? getDesktopDocumentTabId(activeDocument) : "");
        this.context.setDebugAttribute("data-fairy-editor-dirty-document-tabs", dirtyOpenTabIds.join("|"));
        const activeComponent = activeDocument
            ? snapshot.packages.find((pkg) => pkg.id === activeDocument.packageId)?.components
                .find((component) => component.id === activeDocument.componentId) || null
            : null;
        this.renderGroupPath(activeDocument, activeComponent);
    }

    open(documentTab: DesktopDocumentTab): void {
        this.openTabs = openDesktopDocumentTab(this.openTabs, documentTab);
    }

    close(documentTab: DesktopDocumentTab, activeDocument: DesktopDocumentTab | null): DesktopDocumentTab | null {
        const state = closeDesktopDocumentTab(this.openTabs, documentTab, activeDocument);
        this.openTabs = state.tabs;
        const key = getDesktopDocumentTabId(documentTab);
        this.nodeSelections.delete(key);
        this.groupPaths.delete(key);
        return state.active;
    }

    cycle(activeDocument: DesktopDocumentTab | null, delta: number): DesktopDocumentTab | null {
        return cycleDesktopDocumentTab(this.openTabs, activeDocument, delta);
    }

    rememberSelection(documentTab: DesktopDocumentTab | null, selection: DocumentNodeSelection): void {
        if (!documentTab) return;
        this.nodeSelections.set(getDesktopDocumentTabId(documentTab), {
            nodeIds: selection.nodeIds.slice(),
            primaryNodeId: selection.primaryNodeId,
        });
    }

    getSelection(documentTab: DesktopDocumentTab): DocumentNodeSelection | null {
        const selection = this.nodeSelections.get(getDesktopDocumentTabId(documentTab));
        return selection ? { nodeIds: selection.nodeIds.slice(), primaryNodeId: selection.primaryNodeId } : null;
    }

    getGroupPath(documentTab: DesktopDocumentTab | null, component: ProjectSnapshotComponent | null): string[] {
        if (!documentTab || !component) return [];
        const key = getDesktopDocumentTabId(documentTab);
        const requested = this.groupPaths.get(key) || [];
        const reconciled = reconcileDesktopGroupPath(component.children, requested);
        if (reconciled.length !== requested.length) this.setGroupPath(documentTab, reconciled);
        return reconciled;
    }

    setGroupPath(documentTab: DesktopDocumentTab | null, groupIds: string[]): void {
        if (!documentTab) return;
        const key = getDesktopDocumentTabId(documentTab);
        if (groupIds.length > 0) this.groupPaths.set(key, [...groupIds]);
        else this.groupPaths.delete(key);
    }

    getScopedNodeIds(documentTab: DesktopDocumentTab | null, component: ProjectSnapshotComponent): string[] {
        return getDesktopGroupScopeNodeIds(component.children, this.getGroupPath(documentTab, component));
    }

    getPathForGroup(component: ProjectSnapshotComponent, groupId: string): string[] {
        return getDesktopGroupPath(component.children, groupId);
    }

    restore(
        snapshot: EditorProjectSnapshot,
        requestedTabs: DesktopDocumentTab[],
        requestedGroupPaths: PersistedDocumentGroupPath[],
        activeDocument: DesktopDocumentTab | null,
    ): DesktopDocumentTab | null {
        const reconciled = reconcileDesktopDocumentTabs(
            requestedTabs,
            this.getAvailableDocuments(snapshot),
            activeDocument,
        );
        this.openTabs = reconciled.tabs;
        this.groupPaths.clear();
        for (const entry of requestedGroupPaths) {
            const component = snapshot.packages
                .find((pkg) => pkg.id === entry.packageId)?.components
                .find((candidate) => candidate.id === entry.componentId);
            if (!component) continue;
            const groupIds = reconcileDesktopGroupPath(component.children, entry.groupIds);
            if (groupIds.length > 0) this.groupPaths.set(getDesktopDocumentTabId(entry), groupIds);
        }
        return reconciled.active;
    }

    getPersistedGroupPaths(): PersistedDocumentGroupPath[] {
        return this.openTabs.flatMap((tab) => {
            const groupIds = this.groupPaths.get(getDesktopDocumentTabId(tab));
            return groupIds?.length ? [{ ...tab, groupIds: [...groupIds] }] : [];
        });
    }

    syncGroupPathBar(
        activeDocument: DesktopDocumentTab | null,
        component: ProjectSnapshotComponent | null,
    ): void {
        this.renderGroupPath(activeDocument, component);
    }

    private renderGroupPath(
        activeDocument: DesktopDocumentTab | null,
        component: ProjectSnapshotComponent | null,
    ): void {
        this.groupPathList.removeChildrenToPool();
        const path = this.getGroupPath(activeDocument, component);
        this.groupPathBar.visible = path.length > 0;
        if (!component || path.length === 0) {
            this.context.setDebugAttribute("data-fairy-editor-group-path", "root");
            return;
        }
        const root = this.groupPathList.addItemFromPool().asButton;
        root.name = "desktopGroupPathRoot";
        root.data = 0;
        root.icon = fgui.UIPackage.getItemURL("Builder", "icon_component");
        root.touchable = true;
        root.grayed = false;
        root.tooltips = `返回组件根级：${component.name}`;
        const groupIcon = fgui.UIPackage.getItemURL("Builder", "icon_group");
        path.forEach((groupId, index) => {
            const group = component.children.find((node) => node.id === groupId);
            const item = this.groupPathList.addItemFromPool().asButton;
            const isLeaf = index === path.length - 1;
            item.name = `desktopGroupPath-${groupId}`;
            item.data = index + 1;
            item.icon = groupIcon;
            item.touchable = !isLeaf;
            item.grayed = isLeaf;
            item.tooltips = isLeaf
                ? `当前所在组：${group?.name || groupId}（双击空白处或点击左侧按钮退出）`
                : `返回组：${group?.name || groupId}`;
        });
        this.groupPathList.resizeToFit();
        this.groupPathBar.setSize(Math.max(102, this.groupPathList.x + this.groupPathList.width + 6), this.groupPathBar.height);
        this.context.setDebugAttribute("data-fairy-editor-group-path", path.join("/"));
    }

    private getAvailableDocuments(snapshot: EditorProjectSnapshot): DesktopDocumentTab[] {
        return snapshot.packages.flatMap((pkg) => (
            pkg.components.map((component) => ({ packageId: pkg.id, componentId: component.id }))
        ));
    }

    private onTabClick(itemObject: fgui.GObject): void {
        const documentTab = itemObject.data as DesktopDocumentTab | null;
        if (documentTab) this.context.activateDocument(documentTab);
    }

    private onTabClose(documentTab: DesktopDocumentTab, event?: Laya.Event): void {
        this.context.closeDocument(documentTab, event);
    }

    private onTabMouseDown(documentTab: DesktopDocumentTab, event: Laya.Event): void {
        if (event.button === 1) {
            event.preventDefault();
            event.stopPropagation();
            this.context.closeDocument(documentTab, event);
            return;
        }
        if (event.button === 0 && this.openTabs.length > 1 && typeof Laya !== "undefined" && Laya.stage) {
            this.cancelTabDrag();
            this.draggingTabId = getDesktopDocumentTabId(documentTab);
            this.dragStartStageX = event.stageX;
            this.dragMoved = false;
            Laya.stage.on(Laya.Event.MOUSE_MOVE, this, this.onTabDragMove);
            Laya.stage.on(Laya.Event.MOUSE_UP, this, this.onTabDragUp);
        }
    }

    private onTabDragMove(event: Laya.Event): void {
        if (!this.draggingTabId) return;
        if (!this.dragMoved && Math.abs(event.stageX - this.dragStartStageX) < 10) return;
        if (!this.dragMoved) {
            this.dragMoved = true;
            setEditorCursor("drag", DOCUMENT_TAB_DRAG_CURSOR_OWNER, EDITOR_CURSORS.grabbing);
        }
        const fromIndex = this.openTabs.findIndex((tab) => getDesktopDocumentTabId(tab) === this.draggingTabId);
        if (fromIndex < 0) return;
        const localPoint = this.tabs.globalToLocal(event.stageX, event.stageY);
        let targetIndex = fromIndex;
        for (let index = 0; index < this.tabs.numChildren && index < this.openTabs.length; index += 1) {
            const child = this.tabs.getChildAt(index);
            const midX = child.x + child.width / 2;
            if (localPoint.x >= child.x && localPoint.x <= child.x + child.width) {
                targetIndex = index;
                if (fromIndex < index && localPoint.x < midX) targetIndex = Math.max(0, index - 1);
                if (fromIndex > index && localPoint.x > midX) targetIndex = Math.min(this.openTabs.length - 1, index + 1);
                break;
            }
        }
        if (targetIndex !== fromIndex) {
            const [moved] = this.openTabs.splice(fromIndex, 1);
            this.openTabs.splice(targetIndex, 0, moved);
            if (this.lastRenderSnapshot) {
                this.render(this.lastRenderSnapshot, this.lastRenderActive, this.lastRenderDirtyDocuments);
            }
        }
    }

    private onTabDragUp(): void {
        this.cancelTabDrag();
    }

    private cancelTabDrag(): void {
        this.draggingTabId = null;
        this.dragMoved = false;
        clearEditorCursor("drag", DOCUMENT_TAB_DRAG_CURSOR_OWNER);
        if (typeof Laya !== "undefined" && Laya.stage) {
            Laya.stage.off(Laya.Event.MOUSE_MOVE, this, this.onTabDragMove);
            Laya.stage.off(Laya.Event.MOUSE_UP, this, this.onTabDragUp);
        }
    }

    private onTabRightMouseDown(documentTab: DesktopDocumentTab, anchor: fgui.GObject, event: Laya.Event): void {
        event.preventDefault();
        event.stopPropagation();
        if (event.button === 1) {
            this.context.closeDocument(documentTab, event);
            return;
        }
        disposePopupMenu(this.tabContextMenu);
        const menu = new fgui.PopupMenu();
        this.tabContextMenu = menu;
        menu.addItem("关闭标签页", () => this.context.closeDocument(documentTab));
        if (this.context.closeOtherDocuments) {
            const other = menu.addItem("关闭其他标签页", () => this.context.closeOtherDocuments?.(documentTab));
            other.enabled = this.openTabs.length > 1;
        }
        if (this.context.closeAllDocuments) {
            menu.addItem("关闭全部标签页", () => this.context.closeAllDocuments?.());
        }
        menu.show(anchor);
    }

    private onGroupPathClick(itemObject: fgui.GObject): void {
        const targetDepth = Number(itemObject.data);
        if (Number.isInteger(targetDepth)) this.context.changeGroupPathDepth(targetDepth);
    }
}
