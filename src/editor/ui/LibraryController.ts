import type {
    EditorProjectSnapshot,
    ProjectSnapshotPackage,
    ProjectSnapshotResource,
    ProjectSnapshotResourceFolder,
} from "../model/ProjectSnapshot";
import type { EditorResourceSelector } from "../model/EditorCommand";
import { findResource } from "../commands/AuthoringTransactionSupport";
import {
    type LibraryItemData,
    type ProjectTreeInteractionController,
} from "./ProjectTreeInteractionController";
import { readPackageGroups } from "../dialogs/PackageGroupsEditor";
import { setOverflowText } from "./EditorFormControls";
import { detectImageMimeType } from "./ResourcePreviewController";

interface LibraryControllerOptions {
    getSnapshot: () => EditorProjectSnapshot | null;
    getSelectedPackageId: () => string;
    getWorkingProject: () => unknown;
    getPackageGroupsSource?: () => unknown;
    getResourceSourceBytes?: (packageId: string, resourceId: string) => Uint8Array | null;
    editPackageGroups: () => void;
    applySelection: (data: LibraryItemData, preserveResourceSelection: boolean) => void;
    clearSelection: () => void;
    setDebugAttribute: (name: string, value: string) => void;
    setStatus: (message: string) => void;
    onViewStateChanged: () => void;
}

export type LibraryResourceFolderSelector = {
    packageId: string;
    branch: string;
    path: string;
};

export type LibraryInspectorSelection =
    | { kind: "resource"; packageId: string; resourceId: string }
    | ({ kind: "folder" } & LibraryResourceFolderSelector)
    | null;

const MAX_THUMBNAIL_CACHE_ENTRIES = 128;

const RESOURCE_ICONS: Record<string, string> = {
    Component: "icon_component",
    DragonBonesResource: "icon_misc",
    FontResource: "icon_font",
    ImageResource: "icon_image",
    MiscResource: "icon_misc",
    MovieClipResource: "icon_movieclip",
    SoundResource: "icon_sound",
    SpineResource: "icon_misc",
};

export function normalizeLibraryFolderKey(path: string): string {
    const segments = String(path || "").split("/").filter(Boolean);
    return segments.length ? `/${segments.join("/")}/` : "/";
}

export function getParentLibraryFolderKey(path: string): string {
    const segments = String(path || "").split("/").filter(Boolean);
    segments.pop();
    return segments.length ? `/${segments.join("/")}/` : "/";
}

export function filterLibraryListEntries(
    pkg: Pick<ProjectSnapshotPackage, "folders" | "resources">,
    activeBranch: string,
    folderPath: string | null,
): {
    folders: ProjectSnapshotResourceFolder[];
    resources: ProjectSnapshotResource[];
} {
    const branchResources = pkg.resources.filter((resource) => (
        !resource.branch || resource.branch === activeBranch
    ));
    if (folderPath === null) {
        return { folders: [], resources: branchResources };
    }
    const targetKey = normalizeLibraryFolderKey(folderPath);
    const folders = (pkg.folders || []).filter((folder) => (
        (!folder.branch || folder.branch === activeBranch)
        && getParentLibraryFolderKey(folder.path) === targetKey
    ));
    const resources = branchResources.filter((resource) => (
        normalizeLibraryFolderKey(resource.path) === targetKey
    ));
    return { folders, resources };
}

export class LibraryController {
    private currentPackageId = "";
    private currentFolderPath: string | null = null;
    private currentFilter = "all";
    private localPackageIds: string[] = [];
    private activeBranch = "";
    private iconSizeStep = 0;
    private restoredExpandedKeys: Set<string> | null = null;
    private selectedResourceSelectors: EditorResourceSelector[] = [];
    private inspectorSelection: LibraryInspectorSelection = null;
    private treeBuildSnapshot: EditorProjectSnapshot | null = null;
    private treeBuildKey = "";
    private readonly treeNodesByResourceKey = new Map<string, fgui.GTreeNode>();
    private listBuildSnapshot: EditorProjectSnapshot | null = null;
    private listBuildKey = "";
    private listThumbnailTargets: Array<{
        item: fgui.GButton;
        rowIndex: number;
        packageId: string;
        resource: ProjectSnapshotResource;
    }> = [];
    private workingResourceIndexProject: unknown = null;
    private readonly workingResourceIndex = new Map<string, Map<string, Uint8Array>>();
    private cachedPackageGroupsSnapshot: EditorProjectSnapshot | null = null;
    private cachedPackageGroups: ReturnType<typeof readPackageGroups> = [];
    private readonly thumbnailCache = new Map<string, { bytes: Uint8Array; url: string }>();
    private readonly inflightThumbnailLoads = new Map<string, Promise<unknown>>();
    private readonly deferredRevokeUrls = new Set<string>();
    private readonly favoritesEmptyState = new fgui.GTextField();

    constructor(
        private readonly libraryView: fgui.GComponent,
        private readonly favoritesView: fgui.GComponent,
        private readonly treeInteraction: ProjectTreeInteractionController,
        private readonly options: LibraryControllerOptions,
    ) {
        this.favoritesEmptyState.name = "favoritesEmptyState";
        this.favoritesEmptyState.text = "暂无收藏\n可在资源右键菜单中添加收藏";
        this.favoritesEmptyState.fontSize = 12;
        this.favoritesEmptyState.color = "#878787";
        this.favoritesEmptyState.align = "center";
        this.favoritesEmptyState.valign = "middle";
        this.favoritesEmptyState.touchable = false;
        this.favoritesEmptyState.visible = false;
        this.favoritesEmptyState.setXY(16, 64);
        this.favoritesEmptyState.setSize(Math.max(1, this.favoritesView.width - 32), 44);
        this.favoritesEmptyState.addRelation(this.favoritesView, fgui.RelationType.Width);
        this.favoritesView.addChild(this.favoritesEmptyState);
        const list = this.libraryView?.getChild("listView")?.asList;
        if (list && typeof list.on === "function") {
            list.on(fgui.Events.SCROLL, this, this.onListViewScroll);
        }
    }

    get packageId(): string { return this.currentPackageId; }
    get folderPath(): string | null { return this.currentFolderPath; }
    get resourceSelectors(): EditorResourceSelector[] {
        return this.selectedResourceSelectors.map((selector) => ({ ...selector }));
    }

    dispose(): void {
        const list = this.libraryView?.getChild("listView")?.asList;
        if (list && typeof list.off === "function") {
            list.off(fgui.Events.SCROLL, this, this.onListViewScroll);
        }
        this.clearThumbnailCache(true);
        this.invalidateStructureCaches();
        this.favoritesEmptyState.removeFromParent();
        this.favoritesEmptyState.dispose();
    }

    clearThumbnailCache(immediate = false): void {
        const list = this.libraryView?.getChild("listView")?.asList;
        if (list) {
            for (let index = 0; index < list.numChildren; index += 1) {
                const child = list.getChildAt(index);
                if (child instanceof fgui.GButton && child.icon?.startsWith("blob:")) {
                    child.icon = "";
                }
            }
        }
        this.workingResourceIndexProject = null;
        this.workingResourceIndex?.clear();
        if (this.thumbnailCache) {
            for (const entry of this.thumbnailCache.values()) {
                this.revokeThumbnailUrl(entry.url, immediate);
            }
            this.thumbnailCache.clear();
        }
        if (immediate && this.deferredRevokeUrls) {
            for (const url of this.deferredRevokeUrls) {
                this.finalizeRevokeThumbnailUrl(url);
            }
            this.deferredRevokeUrls.clear();
            this.inflightThumbnailLoads?.clear();
        }
    }

    setPackageId(packageId: string): void {
        if (this.currentPackageId !== packageId) {
            this.currentFolderPath = null;
        }
        this.currentPackageId = packageId;
    }

    setFolderPath(packageId: string, path: string | null): void {
        this.currentPackageId = packageId;
        this.currentFolderPath = path === null ? null : normalizeLibraryFolderKey(path);
    }

    setActiveBranch(branch: string): void {
        if (this.activeBranch !== branch) {
            this.activeBranch = branch;
            this.treeBuildKey = "";
            this.listBuildKey = "";
        }
    }

    setIconSizeStep(step: number): void {
        this.iconSizeStep = Math.max(0, Math.min(5, Math.trunc(step)));
        this.options.onViewStateChanged();
    }

    getLocalPackageIds(): string[] { return this.localPackageIds.slice(); }
    setLocalPackageIds(ids: string[]): void {
        this.localPackageIds = [...new Set(ids)];
        this.treeBuildKey = "";
        this.options.onViewStateChanged();
    }

    getViewState(): { filter: string; localPackageIds: string[]; iconSizeStep: number; expandedKeys: string[] } {
        return {
            filter: this.currentFilter,
            localPackageIds: [...this.localPackageIds],
            iconSizeStep: this.iconSizeStep,
            expandedKeys: this.collectExpandedKeys(),
        };
    }

    restoreViewState(state: { filter?: unknown; localPackageIds?: unknown; iconSizeStep?: unknown; expandedKeys?: unknown }): void {
        this.currentFilter = typeof state.filter === "string" ? state.filter : "all";
        this.localPackageIds = Array.isArray(state.localPackageIds) ? state.localPackageIds.filter((id): id is string => typeof id === "string") : [];
        this.iconSizeStep = Math.max(0, Math.min(5, Number(state.iconSizeStep) || 0));
        this.restoredExpandedKeys = Array.isArray(state.expandedKeys)
            ? new Set(state.expandedKeys.filter((key): key is string => typeof key === "string"))
            : null;
        this.invalidateStructureCaches();
    }

    getInspectorSelection(): LibraryInspectorSelection {
        return this.inspectorSelection ? { ...this.inspectorSelection } : null;
    }

    setInspectorSelection(selection: LibraryInspectorSelection): void {
        this.inspectorSelection = selection ? { ...selection } : null;
    }

    clearInspectorSelection(): void {
        this.inspectorSelection = null;
    }

    reconcileInspectorSelection(snapshot: EditorProjectSnapshot): void {
        const selection = this.inspectorSelection;
        if (!selection) return;
        const pkg = snapshot.packages.find((candidate) => candidate.id === selection.packageId);
        const survives = selection.kind === "resource"
            ? pkg?.resources.some((resource) => resource.id === selection.resourceId)
            : pkg?.folders?.some((folder) => (
                folder.branch === selection.branch && folder.path === selection.path
            ));
        if (!survives) this.clearInspectorSelection();
    }

    populateFallback(): void {
        this.invalidateStructureCaches();
        const tree = this.libraryView.getChild("treeView").asTree;
        this.treeInteraction.resetTree(tree);
        this.treeInteraction.configureLibraryTree(tree);

        const basicNode = this.createTreeNode(true, "Basic", "icon_package", "icon_package_open");
        basicNode.expanded = true;
        basicNode.addChild(this.createTreeLeaf("Buttons"));
        basicNode.addChild(this.createTreeLeaf("Inputs"));
        basicNode.addChild(this.createTreeLeaf("Lists"));

        const builderNode = this.createTreeNode(true, "Builder", "icon_package", "icon_package_open");
        builderNode.expanded = true;
        for (const name of ["MainView", "LibraryView", "DocumentView", "HierarchyView", "InspectorView", "PreviewView"]) {
            builderNode.addChild(this.createTreeLeaf(name));
        }
        tree.rootNode.addChild(basicNode);
        tree.rootNode.addChild(builderNode);

        const list = this.libraryView.getChild("listView").asList;
        this.clearListViewItems(list);
        for (const resource of ["MainView", "LibraryView", "DocumentView", "HierarchyView", "InspectorView", "PreviewView"]) {
            const item = list.addItemFromPool().asButton;
            item.title = resource;
            item.icon = this.iconUrl("icon_component");
            item.data = null;
        }
    }

    populate(scrollSelectionIntoView = false): void {
        const snapshot = this.options.getSnapshot();
        if (!snapshot) return;
        if (this.treeBuildSnapshot !== snapshot) {
            this.workingResourceIndexProject = null;
            this.workingResourceIndex?.clear();
            this.cachedPackageGroupsSnapshot = null;
        }
        if (!snapshot.packages.some((pkg) => pkg.id === this.currentPackageId)) {
            const selectedPackageId = this.options.getSelectedPackageId();
            this.currentPackageId = snapshot.packages.some((pkg) => pkg.id === selectedPackageId)
                ? selectedPackageId
                : snapshot.packages[0]?.id || "";
        }

        if (this.cachedPackageGroupsSnapshot !== snapshot) {
            const groupsSource = typeof this.options.getPackageGroupsSource === "function"
                ? this.options.getPackageGroupsSource()
                : this.options.getWorkingProject();
            this.cachedPackageGroups = readPackageGroups(groupsSource);
            this.cachedPackageGroupsSnapshot = snapshot;
        }
        const groups = this.cachedPackageGroups;
        const packageSelector = this.libraryView.getChild("group").asComboBox;
        packageSelector.items = ["所有包", "我的工作区(本地)", ...groups.map((group) => group.name), "编辑分组…"];
        packageSelector.values = ["all", "local", ...groups.map((_, index) => `group:${index}`), "edit"];
        if (!packageSelector.values.includes(this.currentFilter)) this.currentFilter = "all";
        packageSelector.selectedIndex = packageSelector.values.indexOf(this.currentFilter);
        setOverflowText(packageSelector.getTextField(), packageSelector.text);
        packageSelector.tooltips = packageSelector.text;
        this.options.setDebugAttribute("data-fairy-editor-library-package", this.currentPackageId);
        this.options.setDebugAttribute("data-fairy-editor-library-filter", this.currentFilter);

        const tree = this.libraryView.getChild("treeView").asTree;
        const selectedKeys = this.getSelectedKeys();
        const groupIndex = this.currentFilter.startsWith("group:") ? Number(this.currentFilter.slice(6)) : -1;
        const visiblePackageIds = this.currentFilter === "local"
            ? new Set(this.localPackageIds.length > 0 ? this.localPackageIds : snapshot.packages.map((pkg) => pkg.id))
            : groupIndex >= 0
                ? new Set(groups[groupIndex]?.pkgs || [])
                : null;
        const visiblePackages = visiblePackageIds
            ? snapshot.packages.filter((pkg) => visiblePackageIds.has(pkg.id))
            : snapshot.packages;
        if (!visiblePackages.some((pkg) => pkg.id === this.currentPackageId)) {
            this.currentPackageId = visiblePackages[0]?.id || "";
        }

        const nextTreeBuildKey = `${this.currentFilter}\0${this.activeBranch}\0${visiblePackages.map((pkg) => pkg.id).join(",")}`;
        const needsTreeRebuild = this.treeBuildSnapshot !== snapshot
            || this.treeBuildKey !== nextTreeBuildKey
            || tree.rootNode.numChildren === 0;
        if (needsTreeRebuild) {
            this.treeInteraction.resetTree(tree);
            this.treeInteraction.configureLibraryTree(tree);
            this.treeNodesByResourceKey?.clear();
            const selectedTreeNodes: fgui.GTreeNode[] = [];
            for (const pkg of visiblePackages) {
                const packageNode = this.createTreeNode(
                    true,
                    `${pkg.name} (${pkg.resources.length})`,
                    "icon_package",
                    "icon_package_open",
                );
                packageNode.data = { kind: "package", packageId: pkg.id } as LibraryItemData;
                packageNode.expanded = this.isExpanded(packageNode.data as LibraryItemData, pkg.id === this.currentPackageId);

                const componentIds = new Set(pkg.components.map((candidate) => candidate.id));
                const foldersByParent = new Map<string, ProjectSnapshotResourceFolder[]>();
                const rootFolders: ProjectSnapshotResourceFolder[] = [];
                for (const folder of pkg.folders || []) {
                    if (folder.branch && folder.branch !== this.activeBranch) continue;
                    const parentKey = getParentLibraryFolderKey(folder.path);
                    if (parentKey === "/") {
                        rootFolders.push(folder);
                    } else {
                        const bucketKey = `${folder.branch}\0${parentKey}`;
                        const bucket = foldersByParent.get(bucketKey);
                        if (bucket) bucket.push(folder);
                        else foldersByParent.set(bucketKey, [folder]);
                    }
                }
                const activeResources: ProjectSnapshotResource[] = [];
                const resourcesByFolder = new Map<string, ProjectSnapshotResource[]>();
                for (const resource of pkg.resources) {
                    if (resource.branch && resource.branch !== this.activeBranch) continue;
                    activeResources.push(resource);
                    const bucketKey = `${resource.branch}\0${normalizeLibraryFolderKey(resource.path)}`;
                    const bucket = resourcesByFolder.get(bucketKey);
                    if (bucket) bucket.push(resource);
                    else resourcesByFolder.set(bucketKey, [resource]);
                }

                const appendedResourceIds = new Set<string>();
                const appendResourceNode = (parent: fgui.GTreeNode, resource: ProjectSnapshotResource): void => {
                    const isComponent = resource.type === "Component" && componentIds.has(resource.id);
                    const node = this.createTreeLeaf(resource.name || resource.id, this.resourceIcon(resource));
                    node.data = isComponent
                        ? { kind: "component", packageId: pkg.id, componentId: resource.id } as LibraryItemData
                        : { kind: "resource", packageId: pkg.id, resourceId: resource.id } as LibraryItemData;
                    const resourceKey = `${pkg.id}/${resource.id}`;
                    this.treeNodesByResourceKey?.set(resourceKey, node);
                    if (selectedKeys.has(resourceKey)) selectedTreeNodes.push(node);
                    appendedResourceIds.add(resource.id);
                    parent.addChild(node);
                };
                const appendFolderNode = (parent: fgui.GTreeNode, folder: ProjectSnapshotResourceFolder): void => {
                    const node = this.createTreeNode(
                        true,
                        `${folder.path.split("/").filter(Boolean).pop() || folder.path}${folder.favorite ? " ★" : ""}`,
                    );
                    node.data = {
                        kind: "folder",
                        packageId: pkg.id,
                        branch: folder.branch,
                        path: folder.path,
                    } as LibraryItemData;
                    node.expanded = this.isExpanded(node.data as LibraryItemData, pkg.id === this.currentPackageId);
                    const folderKey = normalizeLibraryFolderKey(folder.path);
                    const bucketKey = `${folder.branch}\0${folderKey}`;
                    for (const child of foldersByParent.get(bucketKey) || []) {
                        appendFolderNode(node, child);
                    }
                    for (const resource of resourcesByFolder.get(bucketKey) || []) {
                        appendResourceNode(node, resource);
                    }
                    parent.addChild(node);
                };
                for (const folder of rootFolders) {
                    appendFolderNode(packageNode, folder);
                }
                for (const resource of activeResources) {
                    if (!appendedResourceIds.has(resource.id)) appendResourceNode(packageNode, resource);
                }
                tree.rootNode.addChild(packageNode);
            }
            for (const node of selectedTreeNodes) tree.selectNode(node, scrollSelectionIntoView);
            this.treeBuildSnapshot = snapshot;
            this.treeBuildKey = nextTreeBuildKey;
        } else if (selectedKeys.size > 0) {
            this.syncExistingTreeSelection(tree, selectedKeys, scrollSelectionIntoView);
        }

        this.populateList(snapshot, visiblePackages, selectedKeys, scrollSelectionIntoView);
    }

    private populateList(
        snapshot: EditorProjectSnapshot,
        visiblePackages: ProjectSnapshotPackage[],
        selectedKeys: Set<string>,
        scrollSelectionIntoView: boolean,
    ): void {
        const selectedPackage = visiblePackages.find((pkg) => pkg.id === this.currentPackageId);
        const list = this.libraryView.getChild("listView").asList;
        if (!selectedPackage) {
            this.clearListViewItems(list);
            this.listBuildSnapshot = null;
            this.listBuildKey = "";
            this.options.setDebugAttribute("data-fairy-editor-library-folder", "");
            this.options.setDebugAttribute("data-fairy-editor-library-thumbnails", "0");
            return;
        }

        if (
            this.currentFolderPath !== null
            && this.currentFolderPath !== "/"
            && !(selectedPackage.folders || []).some((folder) => (
                (!folder.branch || folder.branch === this.activeBranch)
                && normalizeLibraryFolderKey(folder.path) === this.currentFolderPath
            ))
        ) {
            this.currentFolderPath = null;
        }
        this.options.setDebugAttribute("data-fairy-editor-library-folder", this.currentFolderPath || "");

        if (!this.isTwoColumnMode()) {
            if (list.numChildren > 0 || (this.listThumbnailTargets && this.listThumbnailTargets.length > 0)) {
                this.clearListViewItems(list);
                this.clearThumbnailCache(false);
            }
            this.listBuildSnapshot = null;
            this.listBuildKey = "";
            this.options.setDebugAttribute("data-fairy-editor-library-thumbnails", "0");
            return;
        }

        const nextListBuildKey = `${selectedPackage.id}\0${this.activeBranch}\0${this.currentFolderPath ?? ""}`;
        if (this.listBuildSnapshot === snapshot && this.listBuildKey === nextListBuildKey) {
            this.relayoutTwoColumnList();
            if (selectedKeys.size > 0 && scrollSelectionIntoView) {
                list.clearSelection();
                for (let index = 0; index < list.numChildren; index += 1) {
                    const data = list.getChildAt(index)?.data as LibraryItemData | null;
                    const key = data?.kind === "component"
                        ? `${data.packageId}/${data.componentId}`
                        : data?.kind === "resource"
                            ? `${data.packageId}/${data.resourceId}`
                            : "";
                    if (key && selectedKeys.has(key)) list.addSelection(index, scrollSelectionIntoView);
                }
                this.updateVisibleThumbnails();
            }
            return;
        }

        this.clearListViewItems(list);

        const selectedIndexes: number[] = [];
        const { folders: visibleFolders, resources: visibleResources } = filterLibraryListEntries(
            selectedPackage,
            this.activeBranch,
            this.currentFolderPath,
        );
        const componentIds = new Set(selectedPackage.components.map((candidate) => candidate.id));
        const iconSizes = [20, 28, 36, 48, 64, 88];
        const iconSize = iconSizes[this.iconSizeStep] || 20;
        const rowHeight = Math.max(24, iconSize + 6);
        const rowWidth = Math.max(96, list.width - 14);
        const configureIconSize = (item: fgui.GButton): void => {
            item.setSize(rowWidth, rowHeight);
            const icon = item.getChild("icon");
            if (icon) {
                icon.setXY(2, Math.floor((rowHeight - iconSize) / 2));
                icon.setSize(iconSize, iconSize);
                if (icon.asLoader) {
                    if (icon.asLoader.fill !== fgui.LoaderFillType.Scale) {
                        icon.asLoader.fill = fgui.LoaderFillType.Scale;
                    }
                    if (!icon.asLoader.shrinkOnly) icon.asLoader.shrinkOnly = true;
                }
            }
            const title = item.getChild("title");
            if (title) {
                title.touchable = false;
                title.setXY(iconSize + 6, Math.floor((rowHeight - 20) / 2));
                title.setSize(Math.max(24, rowWidth - iconSize - 10), 20);
            }
            const sign = item.getChild("sign");
            if (sign) {
                sign.setXY(Math.max(2, iconSize - 6), Math.max(2, Math.floor((rowHeight + iconSize) / 2) - 8));
            }
        };

        if (this.currentFolderPath !== null && this.currentFolderPath !== "/") {
            const parentPath = getParentLibraryFolderKey(this.currentFolderPath);
            const upItem = list.addItemFromPool().asButton;
            upItem.title = "..";
            upItem.icon = this.iconUrl("icon_folder_open");
            configureIconSize(upItem);
            upItem.selected = false;
            upItem.data = {
                kind: "folder",
                packageId: selectedPackage.id,
                branch: this.activeBranch,
                path: parentPath,
            } as LibraryItemData;
            this.treeInteraction.configureLibraryCell(upItem, upItem.data as LibraryItemData);
        }

        for (const folder of visibleFolders) {
            const item = list.addItemFromPool().asButton;
            const folderName = folder.path.split("/").filter(Boolean).pop() || folder.path;
            item.title = `${folderName}${folder.favorite ? " ★" : ""}`;
            item.icon = this.iconUrl("icon_folder");
            configureIconSize(item);
            item.selected = false;
            item.data = {
                kind: "folder",
                packageId: selectedPackage.id,
                branch: folder.branch,
                path: folder.path,
            } as LibraryItemData;
            this.treeInteraction.configureLibraryCell(item, item.data as LibraryItemData);
        }

        const itemOffset = list.numChildren;
        for (const [index, resource] of visibleResources.entries()) {
            const isComponent = resource.type === "Component" && componentIds.has(resource.id);
            const item = list.addItemFromPool().asButton;
            item.title = resource.name || resource.id;
            item.icon = this.iconUrl(this.resourceIcon(resource));
            configureIconSize(item);
            item.selected = false;
            const rowIndex = itemOffset + index;
            if (resource.type === "ImageResource") {
                this.listThumbnailTargets.push({
                    item,
                    rowIndex,
                    packageId: selectedPackage.id,
                    resource,
                });
            }
            if (selectedKeys.has(`${selectedPackage.id}/${resource.id}`)) selectedIndexes.push(rowIndex);
            item.data = isComponent
                ? { kind: "component", packageId: selectedPackage.id, componentId: resource.id } as LibraryItemData
                : { kind: "resource", packageId: selectedPackage.id, resourceId: resource.id } as LibraryItemData;
            this.treeInteraction.configureLibraryCell(item, item.data as LibraryItemData);
        }
        this.listBuildSnapshot = snapshot;
        this.listBuildKey = nextListBuildKey;
        for (const index of selectedIndexes) list.addSelection(index, scrollSelectionIntoView);
        this.updateVisibleThumbnails();
    }

    populateFavorites(): void {
        const tree = this.favoritesView.getChild("treeView").asTree;
        this.treeInteraction.resetTree(tree);
        this.treeInteraction.configureLibraryTree(tree);
        const selectedKeys = this.getSelectedKeys();
        const selectedTreeNodes: fgui.GTreeNode[] = [];
        let favoriteCount = 0;
        for (const pkg of this.options.getSnapshot()?.packages || []) {
            const folderPathKey = (path: string): string => {
                const segments = path.split("/").filter(Boolean);
                return segments.length ? `/${segments.join("/")}/` : "/";
            };
            const parentFolderPathKey = (path: string): string => {
                const segments = path.split("/").filter(Boolean);
                segments.pop();
                return `/${segments.join("/")}${segments.length ? "/" : ""}`;
            };
            const favoriteFolders = (pkg.folders || []).filter((folder) => (
                folder.favorite && (!folder.branch || folder.branch === this.activeBranch)
            ));
            const folders = favoriteFolders.filter((folder) => !favoriteFolders.some((ancestor) => (
                ancestor.branch === folder.branch
                && ancestor.path !== folder.path
                && folderPathKey(folder.path).startsWith(folderPathKey(ancestor.path))
            )));
            const resources = pkg.resources.filter((resource) => (
                resource.favorite
                && (!resource.branch || resource.branch === this.activeBranch)
                && !favoriteFolders.some((folder) => (
                    folder.branch === resource.branch && folderPathKey(resource.path).startsWith(folderPathKey(folder.path))
                ))
            ));
            if (folders.length + resources.length === 0) continue;
            favoriteCount += folders.length + resources.length;
            const packageNode = this.createTreeNode(
                true,
                `${pkg.name} (${folders.length + resources.length})`,
                "icon_package",
                "icon_package_open",
            );
            packageNode.expanded = true;
            packageNode.data = { kind: "package", packageId: pkg.id } as LibraryItemData;
            const componentIds = new Set(pkg.components.map((candidate) => candidate.id));
            const foldersByParent = new Map<string, ProjectSnapshotResourceFolder[]>();
            for (const folder of pkg.folders || []) {
                const bucketKey = `${folder.branch}\0${parentFolderPathKey(folder.path)}`;
                const bucket = foldersByParent.get(bucketKey);
                if (bucket) bucket.push(folder);
                else foldersByParent.set(bucketKey, [folder]);
            }
            const resourcesByFolder = new Map<string, ProjectSnapshotResource[]>();
            for (const resource of pkg.resources) {
                const bucketKey = `${resource.branch}\0${folderPathKey(resource.path)}`;
                const bucket = resourcesByFolder.get(bucketKey);
                if (bucket) bucket.push(resource);
                else resourcesByFolder.set(bucketKey, [resource]);
            }
            const appendResourceNode = (parent: fgui.GTreeNode, resource: ProjectSnapshotResource): void => {
                const isComponent = resource.type === "Component" && componentIds.has(resource.id);
                const node = this.createTreeLeaf(resource.name || resource.id, this.resourceIcon(resource));
                node.data = isComponent
                    ? { kind: "component", packageId: pkg.id, componentId: resource.id } as LibraryItemData
                    : { kind: "resource", packageId: pkg.id, resourceId: resource.id } as LibraryItemData;
                if (selectedKeys.has(`${pkg.id}/${resource.id}`)) selectedTreeNodes.push(node);
                parent.addChild(node);
            };
            const appendFolderContents = (parent: fgui.GTreeNode, folder: ProjectSnapshotResourceFolder): void => {
                const folderKey = folderPathKey(folder.path);
                const bucketKey = `${folder.branch}\0${folderKey}`;
                for (const childFolder of foldersByParent.get(bucketKey) || []) {
                    const node = this.createTreeNode(
                        true,
                        childFolder.path.split("/").filter(Boolean).pop() || childFolder.path,
                    );
                    node.data = {
                        kind: "folder",
                        packageId: pkg.id,
                        branch: childFolder.branch,
                        path: childFolder.path,
                    } as LibraryItemData;
                    appendFolderContents(node, childFolder);
                    parent.addChild(node);
                }
                for (const resource of resourcesByFolder.get(bucketKey) || []) {
                    appendResourceNode(parent, resource);
                }
            };
            for (const folder of folders) {
                const node = this.createTreeNode(true, folder.path);
                node.data = {
                    kind: "folder",
                    packageId: pkg.id,
                    branch: folder.branch,
                    path: folder.path,
                } as LibraryItemData;
                node.expanded = true;
                appendFolderContents(node, folder);
                packageNode.addChild(node);
            }
            for (const resource of resources) appendResourceNode(packageNode, resource);
            tree.rootNode.addChild(packageNode);
        }
        for (const node of selectedTreeNodes) tree.selectNode(node);
        this.favoritesEmptyState.visible = favoriteCount === 0;
        this.options.setDebugAttribute("data-fairy-editor-favorites-count", String(favoriteCount));
    }

    relayoutTwoColumnList(): void {
        const list = this.libraryView.getChild("listView").asList;
        if (!list.visible) return;
        const iconSizes = [20, 28, 36, 48, 64, 88];
        const iconSize = iconSizes[this.iconSizeStep] || 20;
        const rowHeight = Math.max(24, iconSize + 6);
        const rowWidth = Math.max(96, list.width - 14);
        for (let index = 0; index < list.numChildren; index += 1) {
            const item = list.getChildAt(index).asButton;
            item.setSize(rowWidth, rowHeight);
            const icon = item.getChild("icon");
            if (icon) {
                icon.setXY(2, Math.floor((rowHeight - iconSize) / 2));
                icon.setSize(iconSize, iconSize);
            }
            const title = item.getChild("title");
            if (title) {
                title.touchable = false;
                title.setXY(iconSize + 6, Math.floor((rowHeight - 20) / 2));
                title.setSize(Math.max(24, rowWidth - iconSize - 10), 20);
            }
            const sign = item.getChild("sign");
            if (sign) {
                sign.setXY(Math.max(2, iconSize - 6), Math.max(2, Math.floor((rowHeight + iconSize) / 2) - 8));
            }
        }
        this.updateVisibleThumbnails();
    }

    getSelectedResourceSelectors(leftPanelMode: string): EditorResourceSelector[] {
        if (leftPanelMode !== "library" && leftPanelMode !== "favorites") return [];
        return this.selectedResourceSelectors.filter((selector) => {
            const pkg = this.options.getSnapshot()?.packages.find((candidate) => candidate.id === selector.packageId);
            return Boolean(pkg?.components.some((component) => component.id === selector.resourceId)
                || pkg?.resources.some((resource) => resource.id === selector.resourceId));
        }).map((selector) => ({ ...selector }));
    }

    handleItemClick(data: LibraryItemData | null, list: fgui.GList): void {
        const selectors = this.captureResourceSelection(list);
        const clickedSelector = data?.kind === "resource"
            ? { packageId: data.packageId, resourceId: data.resourceId }
            : data?.kind === "component"
                ? { packageId: data.packageId, resourceId: data.componentId }
                : null;
        if (!clickedSelector || selectors.some((selector) => (
            selector.packageId === clickedSelector.packageId && selector.resourceId === clickedSelector.resourceId
        ))) {
            if (data) this.options.applySelection(data, true);
            return;
        }
        const surviving = selectors[0];
        const pkg = surviving && this.options.getSnapshot()?.packages.find(
            (candidate) => candidate.id === surviving.packageId,
        );
        const component = pkg?.components.find((candidate) => candidate.id === surviving?.resourceId);
        if (surviving) {
            this.options.applySelection(component
                ? { kind: "component", packageId: surviving.packageId, componentId: surviving.resourceId }
                : { kind: "resource", packageId: surviving.packageId, resourceId: surviving.resourceId }, true);
            return;
        }
        this.options.clearSelection();
    }

    handleFilterChanged(): void {
        const filter = this.libraryView.getChild("group").asComboBox.value;
        if (filter === "edit") {
            this.libraryView.getChild("group").asComboBox.value = this.currentFilter;
            this.options.editPackageGroups();
            return;
        }
        if (!filter || filter === this.currentFilter) return;
        this.currentFilter = filter;
        this.options.onViewStateChanged();
        this.populate();
        const label = this.libraryView.getChild("group").asComboBox.text;
        this.options.setStatus(`资源筛选：${label}。`);
    }

    setResourceSelection(selectors: EditorResourceSelector[]): void {
        this.selectedResourceSelectors = [...new Map(selectors.map((selector) => [
            `${selector.packageId}/${selector.resourceId}`,
            { ...selector },
        ])).values()];
        this.options.setDebugAttribute(
            "data-fairy-editor-library-resource-selection",
            this.selectedResourceSelectors.map((selector) => `${selector.packageId}/${selector.resourceId}`).join("|"),
        );
    }

    prepareSelection(data: LibraryItemData, preserveResourceSelection: boolean): void {
        if (preserveResourceSelection) return;
        this.setResourceSelection(data.kind === "resource"
            ? [{ packageId: data.packageId, resourceId: data.resourceId }]
            : data.kind === "component"
                ? [{ packageId: data.packageId, resourceId: data.componentId }]
                : []);
    }

    clearResourceSelection(): void {
        this.setResourceSelection([]);
    }

    collapseLibrary(): void {
        this.libraryView.getChild("treeView").asTree.collapseAll();
        this.restoredExpandedKeys = new Set();
        this.options.onViewStateChanged();
        this.options.setDebugAttribute("data-fairy-editor-library-collapse", "collapsed");
    }

    captureExpansionState(): void {
        this.restoredExpandedKeys = new Set(this.collectExpandedKeys());
        this.options.onViewStateChanged();
    }

    collapseFavorites(): void {
        this.favoritesView.getChild("treeView").asTree.collapseAll();
    }

    expandFavorites(): void {
        this.favoritesView.getChild("treeView").asTree.expandAll();
    }

    private captureResourceSelection(list: fgui.GList): EditorResourceSelector[] {
        const selectors = list.getSelection().flatMap((index): EditorResourceSelector[] => {
            const item = list.getChildAt(index);
            const data = (item.treeNode?.data || item.data) as LibraryItemData | null;
            if (data?.kind === "resource") return [{ packageId: data.packageId, resourceId: data.resourceId }];
            if (data?.kind === "component") return [{ packageId: data.packageId, resourceId: data.componentId }];
            return [];
        });
        this.setResourceSelection(selectors);
        return this.resourceSelectors;
    }

    private getSelectedKeys(): Set<string> {
        return new Set(this.selectedResourceSelectors.map((selector) => `${selector.packageId}/${selector.resourceId}`));
    }

    private createTreeNode(
        hasChildren: boolean,
        text: string,
        icon = "icon_folder",
        expandedIcon = "icon_folder_open",
    ): fgui.GTreeNode {
        const node = new fgui.GTreeNode(hasChildren);
        this.treeInteraction.setNodeLabel(node, text);
        this.treeInteraction.setNodeIcon(node, icon, expandedIcon);
        return node;
    }

    private createTreeLeaf(text: string, icon = "icon_folder"): fgui.GTreeNode {
        return this.createTreeNode(false, text, icon);
    }

    private isExpanded(data: LibraryItemData, fallback: boolean): boolean {
        return this.restoredExpandedKeys?.has(this.getExpansionKey(data)) ?? fallback;
    }

    private collectExpandedKeys(): string[] {
        const keys: string[] = [];
        const visit = (node: fgui.GTreeNode): void => {
            if (!node.isFolder) return;
            const data = node.data as LibraryItemData | null;
            if (node.expanded && data) keys.push(this.getExpansionKey(data));
            for (let index = 0; index < node.numChildren; index += 1) visit(node.getChildAt(index));
        };
        const root = this.libraryView.getChild("treeView").asTree.rootNode;
        for (let index = 0; index < root.numChildren; index += 1) visit(root.getChildAt(index));
        return keys.sort();
    }

    private getExpansionKey(data: LibraryItemData): string {
        if (data.kind === "package") return `package:${data.packageId}`;
        if (data.kind === "folder") return `folder:${data.packageId}:${data.branch}:${data.path}`;
        return `${data.kind}:${data.packageId}:${data.kind === "component" ? data.componentId : data.resourceId}`;
    }

    private invalidateStructureCaches(): void {
        this.treeBuildSnapshot = null;
        this.treeBuildKey = "";
        this.treeNodesByResourceKey?.clear();
        this.listBuildSnapshot = null;
        this.listBuildKey = "";
        this.listThumbnailTargets = [];
        this.cachedPackageGroupsSnapshot = null;
    }

    private isTwoColumnMode(): boolean {
        return Boolean(this.libraryView?.getChild("btnTwoColumn")?.asButton?.selected);
    }

    private clearListViewItems(list: fgui.GList): void {
        for (let index = 0; index < list.numChildren; index += 1) {
            const child = list.getChildAt(index);
            if (child instanceof fgui.GButton && child.icon?.startsWith("blob:")) {
                child.icon = "";
            }
        }
        list.removeChildrenToPool();
        this.treeInteraction.resetLibrarySelection(list);
        this.listThumbnailTargets = [];
    }

    private syncExistingTreeSelection(
        tree: fgui.GTree,
        selectedKeys: Set<string>,
        scrollSelectionIntoView: boolean,
    ): void {
        if (!this.treeNodesByResourceKey || selectedKeys.size === 0) return;
        const currentSelected = new Set<string>();
        for (const index of tree.getSelection()) {
            const data = tree.getChildAt(index)?.treeNode?.data as LibraryItemData | null;
            if (data?.kind === "component") currentSelected.add(`${data.packageId}/${data.componentId}`);
            else if (data?.kind === "resource") currentSelected.add(`${data.packageId}/${data.resourceId}`);
        }
        const matches = !scrollSelectionIntoView
            && currentSelected.size === selectedKeys.size
            && [...selectedKeys].every((key) => currentSelected.has(key));
        if (matches) return;
        tree.clearSelection();
        let selectedAny = false;
        for (const key of selectedKeys) {
            const node = this.treeNodesByResourceKey.get(key);
            if (!node) continue;
            tree.selectNode(node, scrollSelectionIntoView);
            selectedAny = true;
        }
        if (selectedAny) {
            this.restoredExpandedKeys = new Set(this.collectExpandedKeys());
        }
    }

    private onListViewScroll(): void {
        this.updateVisibleThumbnails();
    }

    private updateVisibleThumbnails(): void {
        if (!this.isTwoColumnMode() || !this.listThumbnailTargets || this.listThumbnailTargets.length === 0) {
            this.options.setDebugAttribute("data-fairy-editor-library-thumbnails", "0");
            return;
        }
        const list = this.libraryView?.getChild("listView")?.asList;
        if (!list) return;
        const iconSizes = [20, 28, 36, 48, 64, 88];
        const iconSize = iconSizes[this.iconSizeStep] || 20;
        const rowHeight = Math.max(24, iconSize + 6);
        const stride = rowHeight + (list.lineGap || 0);
        const scrollY = list.scrollPane ? list.scrollPane.posY : 0;
        const viewHeight = Math.max(120, list.scrollPane?.viewHeight || list.height || 300);
        const buffer = Math.max(rowHeight * 4, 160);
        const minY = scrollY - buffer;
        const maxY = scrollY + viewHeight + buffer;
        let thumbnailCount = 0;
        for (const target of this.listThumbnailTargets) {
            const rowTop = target.rowIndex * stride;
            const rowBottom = rowTop + rowHeight;
            if (rowBottom < minY || rowTop > maxY) {
                if (target.item.icon?.startsWith("blob:")) thumbnailCount += 1;
                continue;
            }
            const thumbnailUrl = this.resolveImageThumbnailUrl(target.packageId, target.resource);
            if (!thumbnailUrl) continue;
            thumbnailCount += 1;
            if (target.item.icon !== thumbnailUrl) {
                target.item.icon = thumbnailUrl;
                this.trackThumbnailLoad(thumbnailUrl);
            }
        }
        this.options.setDebugAttribute("data-fairy-editor-library-thumbnails", String(thumbnailCount));
    }

    private findLiveResourceBytes(packageId: string, resourceId: string): Uint8Array | null {
        if (typeof this.options.getResourceSourceBytes === "function") {
            const direct = this.options.getResourceSourceBytes(packageId, resourceId);
            return direct instanceof Uint8Array && direct.byteLength > 0 ? direct : null;
        }
        const workingProject = this.options.getWorkingProject();
        if (!workingProject || typeof workingProject !== "object") return null;
        if (this.workingResourceIndex && this.workingResourceIndexProject !== workingProject) {
            this.workingResourceIndexProject = workingProject;
            this.workingResourceIndex.clear();
            const packages = (workingProject as {
                packages?: Array<{ id?: string; resources?: Array<{ id?: string; sourceBytes?: unknown }> }>;
            }).packages;
            if (Array.isArray(packages)) {
                for (const pkg of packages) {
                    if (!pkg?.id || !Array.isArray(pkg.resources)) continue;
                    const map = new Map<string, Uint8Array>();
                    for (const res of pkg.resources) {
                        if (res?.id && res.sourceBytes instanceof Uint8Array && res.sourceBytes.byteLength > 0) {
                            map.set(res.id, res.sourceBytes);
                        }
                    }
                    this.workingResourceIndex.set(pkg.id, map);
                }
            }
        }
        const indexed = this.workingResourceIndex?.get(packageId)?.get(resourceId);
        if (indexed) return indexed;
        const liveResource = findResource(workingProject, { packageId, resourceId });
        return liveResource?.sourceBytes instanceof Uint8Array && liveResource.sourceBytes.byteLength > 0
            ? liveResource.sourceBytes
            : null;
    }

    private resolveImageThumbnailUrl(
        packageId: string,
        resource: ProjectSnapshotResource,
    ): string {
        if (
            resource.type !== "ImageResource"
            || typeof URL === "undefined"
            || typeof URL.createObjectURL !== "function"
            || !this.thumbnailCache
        ) {
            return "";
        }
        const bytes = this.findLiveResourceBytes(packageId, resource.id);
        if (!bytes) return "";
        const mimeType = detectImageMimeType(bytes, resource.fileName || "");
        if (!mimeType) return "";
        const key = `${packageId}/${resource.id}`;
        const existing = this.thumbnailCache.get(key);
        if (existing && (existing.bytes === bytes || uint8ArraysEqual(existing.bytes, bytes))) {
            existing.bytes = bytes;
            // Refresh LRU order.
            this.thumbnailCache.delete(key);
            this.thumbnailCache.set(key, existing);
            return existing.url;
        }
        if (existing) {
            this.thumbnailCache.delete(key);
            this.revokeThumbnailUrl(existing.url);
        }
        this.evictOldestThumbnailIfNeeded();
        const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: mimeType }));
        this.thumbnailCache.set(key, { bytes, url });
        return url;
    }

    private evictOldestThumbnailIfNeeded(): void {
        if (!this.thumbnailCache || this.thumbnailCache.size < MAX_THUMBNAIL_CACHE_ENTRIES) return;
        const oldest = this.thumbnailCache.entries().next().value;
        if (!oldest) return;
        const [oldestKey, oldestEntry] = oldest;
        this.thumbnailCache.delete(oldestKey);
        this.revokeThumbnailUrl(oldestEntry.url);
    }

    private trackThumbnailLoad(url: string): void {
        if (!url || !this.inflightThumbnailLoads || this.inflightThumbnailLoads.has(url)) return;
        if (
            typeof fgui === "undefined"
            || typeof fgui.AssetProxy?.inst?.load !== "function"
            || typeof Laya === "undefined"
            || !Laya.Loader?.IMAGE
        ) {
            return;
        }
        if (Laya.loader?.getRes?.(url, Laya.Loader.IMAGE)) return;
        const loadPromise = Promise.resolve(fgui.AssetProxy.inst.load(url, Laya.Loader.IMAGE))
            .catch(() => null)
            .finally(() => {
                this.inflightThumbnailLoads?.delete(url);
                if (this.deferredRevokeUrls?.delete(url)) {
                    this.finalizeRevokeThumbnailUrl(url);
                }
            });
        this.inflightThumbnailLoads.set(url, loadPromise);
    }

    private layaNeedsImageBitmap(): boolean {
        try {
            return Boolean((Laya as unknown as { LayaGL?: { textureContext?: { needBitmap?: boolean } } }).LayaGL?.textureContext?.needBitmap);
        } catch {
            return false;
        }
    }

    private revokeThumbnailUrl(url: string, immediate = false): void {
        const list = this.libraryView?.getChild("listView")?.asList;
        if (list) {
            const fallbackIcon = this.iconUrl("icon_image");
            for (let index = 0; index < list.numChildren; index += 1) {
                const child = list.getChildAt(index);
                if (child instanceof fgui.GButton && child.icon === url) {
                    child.icon = fallbackIcon;
                }
            }
        }
        if (!immediate && this.inflightThumbnailLoads?.has(url)) {
            this.deferredRevokeUrls?.add(url);
            try {
                if (!this.layaNeedsImageBitmap() && typeof Laya !== "undefined" && typeof Laya.loader?.cancelLoadByUrl === "function") {
                    Laya.loader.cancelLoadByUrl(url);
                }
            } catch {
                // ignore cancellation errors when headless
            }
            return;
        }
        this.finalizeRevokeThumbnailUrl(url);
    }

    private finalizeRevokeThumbnailUrl(url: string): void {
        try {
            if (typeof Laya !== "undefined" && Laya.loader?.clearRes) {
                Laya.loader.clearRes(url);
            }
        } catch {
            // ignore loader cleanup errors when headless or already cleared
        }
        if (typeof URL !== "undefined" && typeof URL.revokeObjectURL === "function") {
            URL.revokeObjectURL(url);
        }
    }

    private resourceIcon(resource: ProjectSnapshotResource): string {
        return RESOURCE_ICONS[resource.type] || "icon_misc";
    }

    private iconUrl(name: string): string {
        return fgui.UIPackage.getItemURL("Builder", name);
    }
}

function uint8ArraysEqual(left: Uint8Array, right: Uint8Array): boolean {
    if (left === right) return true;
    if (left.byteLength !== right.byteLength) return false;
    for (let index = 0; index < left.byteLength; index += 1) {
        if (left[index] !== right[index]) return false;
    }
    return true;
}
