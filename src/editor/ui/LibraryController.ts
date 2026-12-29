import type {
    EditorProjectSnapshot,
    ProjectSnapshotPackage,
    ProjectSnapshotResource,
    ProjectSnapshotResourceFolder,
} from "../model/ProjectSnapshot";
import type { EditorResourceSelector } from "../model/EditorCommand";
import { findResource } from "../commands/AuthoringTransactionSupport";
import { probeImageSourceDimensions } from "../commands/ImageSourceProbe";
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

type LibraryListEntry = {
    data: LibraryItemData | null;
    title: string;
    fallbackIcon: string;
    packageId: string;
    resource?: ProjectSnapshotResource;
};

const MAX_THUMBNAIL_CACHE_ENTRIES = 128;
const MAX_THUMBNAIL_EDGE_PX = 128;
const THUMBNAIL_RASTER_MIME_TYPES = new Set([
    "image/png",
    "image/jpeg",
    "image/webp",
    "image/gif",
]);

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
    private snapshotResourcesSnapshot: EditorProjectSnapshot | null = null;
    private readonly snapshotResourcesByKey = new Map<string, ProjectSnapshotResource>();
    private pendingTreeThumbnailTrees = new Set<fgui.GTree>();
    private treeThumbnailMicrotaskScheduled = false;
    private listBuildSnapshot: EditorProjectSnapshot | null = null;
    private listBuildKey = "";
    private listEntries: LibraryListEntry[] = [];
    private listVirtualEnabled = false;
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
    private readonly thumbnailCache = new Map<string, { signature: string; url: string }>();
    private readonly inflightThumbnailLoads = new Map<string, Promise<unknown>>();
    private readonly inflightThumbnailEncodes = new Map<string, Promise<void>>();
    private readonly deferredRevokeUrls = new Set<string>();
    private thumbnailGeneration = 0;
    private thumbnailRefreshMicrotaskScheduled = false;
    private disposed = false;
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
            this.initializeVirtualListIfSupported(list);
            list.on(fgui.Events.SCROLL, this, this.onListViewScroll);
        }
        for (const tree of this.getManagedTrees()) {
            if (typeof tree.on === "function") {
                tree.on(fgui.Events.SCROLL, this, this.onTreeViewScroll);
                tree.on(fgui.Events.SIZE_CHANGED, this, this.onTreeViewScroll);
            }
        }
        this.treeInteraction?.setLibraryNodeIconResolver?.((tree, node, cell) => (
            this.resolveTreeNodeIcon(tree, node, cell)
        ));
    }

    get packageId(): string { return this.currentPackageId; }
    get folderPath(): string | null { return this.currentFolderPath; }
    get resourceSelectors(): EditorResourceSelector[] {
        return this.selectedResourceSelectors.map((selector) => ({ ...selector }));
    }

    dispose(): void {
        this.disposed = true;
        this.thumbnailGeneration += 1;
        this.thumbnailRefreshMicrotaskScheduled = false;
        this.inflightThumbnailEncodes?.clear();
        this.treeInteraction?.setLibraryNodeIconResolver?.(null);
        this.pendingTreeThumbnailTrees?.clear();
        this.treeThumbnailMicrotaskScheduled = false;
        const list = this.libraryView?.getChild("listView")?.asList;
        if (list && typeof list.off === "function") {
            list.off(fgui.Events.SCROLL, this, this.onListViewScroll);
        }
        if (list && this.listVirtualEnabled) {
            this.clearBlobIconsInList(list, "");
            this.listEntries = [];
            list.numItems = 0;
            list.itemRenderer = null as unknown as typeof list.itemRenderer;
            this.listVirtualEnabled = false;
        }
        for (const tree of this.getManagedTrees()) {
            if (typeof tree.off === "function") {
                tree.off(fgui.Events.SCROLL, this, this.onTreeViewScroll);
                tree.off(fgui.Events.SIZE_CHANGED, this, this.onTreeViewScroll);
            }
        }
        this.clearThumbnailCache(true);
        this.invalidateStructureCaches();
        this.favoritesEmptyState.removeFromParent();
        this.favoritesEmptyState.dispose();
    }

    clearThumbnailCache(immediate = false): void {
        this.thumbnailGeneration += 1;
        this.thumbnailRefreshMicrotaskScheduled = false;
        this.inflightThumbnailEncodes?.clear();
        const list = this.libraryView?.getChild("listView")?.asList;
        if (list) {
            this.clearBlobIconsInList(list, "");
        }
        for (const tree of this.getManagedTrees()) {
            this.clearBlobIconsInTree(tree, this.iconUrl("icon_image"));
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
        const fallbackResources = ["MainView", "LibraryView", "DocumentView", "HierarchyView", "InspectorView", "PreviewView"];
        if (this.listVirtualEnabled) {
            this.listEntries = fallbackResources.map((resource) => ({
                title: resource,
                fallbackIcon: this.iconUrl("icon_component"),
                packageId: "",
                data: null,
            }));
            const { rowWidth, rowHeight } = this.computeTwoColumnItemMetrics(list);
            this.syncVirtualListItemSize(list, rowWidth, rowHeight);
            list.numItems = this.listEntries.length;
            return;
        }
        for (const resource of fallbackResources) {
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
        this.syncSnapshotResourceIndex(snapshot);
        if (needsTreeRebuild) {
            this.clearBlobIconsInTree(tree, "");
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
            this.updateVisibleThumbnails();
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
            if (
                list.numChildren > 0
                || this.listEntries.length > 0
                || (this.listThumbnailTargets && this.listThumbnailTargets.length > 0)
            ) {
                this.clearListViewItems(list);
            }
            this.listBuildSnapshot = null;
            this.listBuildKey = "";
            this.updateVisibleThumbnails();
            return;
        }

        const nextListBuildKey = `${selectedPackage.id}\0${this.activeBranch}\0${this.currentFolderPath ?? ""}`;
        if (this.listBuildSnapshot === snapshot && this.listBuildKey === nextListBuildKey) {
            this.relayoutTwoColumnList();
            if (selectedKeys.size > 0 && scrollSelectionIntoView) {
                list.clearSelection();
                if (this.listVirtualEnabled) {
                    for (let index = 0; index < this.listEntries.length; index += 1) {
                        const data = this.listEntries[index].data;
                        const key = data?.kind === "component"
                            ? `${data.packageId}/${data.componentId}`
                            : data?.kind === "resource"
                                ? `${data.packageId}/${data.resourceId}`
                                : "";
                        if (key && selectedKeys.has(key)) list.addSelection(index, scrollSelectionIntoView);
                    }
                } else {
                    for (let index = 0; index < list.numChildren; index += 1) {
                        const data = list.getChildAt(index)?.data as LibraryItemData | null;
                        const key = data?.kind === "component"
                            ? `${data.packageId}/${data.componentId}`
                            : data?.kind === "resource"
                                ? `${data.packageId}/${data.resourceId}`
                                : "";
                        if (key && selectedKeys.has(key)) list.addSelection(index, scrollSelectionIntoView);
                    }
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
        const { iconSize, rowWidth, rowHeight } = this.computeTwoColumnItemMetrics(list);

        const entries: LibraryListEntry[] = [];
        if (this.currentFolderPath !== null && this.currentFolderPath !== "/") {
            const parentPath = getParentLibraryFolderKey(this.currentFolderPath);
            entries.push({
                title: "..",
                fallbackIcon: this.iconUrl("icon_folder_open"),
                packageId: selectedPackage.id,
                data: {
                    kind: "folder",
                    packageId: selectedPackage.id,
                    branch: this.activeBranch,
                    path: parentPath,
                },
            });
        }
        for (const folder of visibleFolders) {
            const folderName = folder.path.split("/").filter(Boolean).pop() || folder.path;
            entries.push({
                title: `${folderName}${folder.favorite ? " ★" : ""}`,
                fallbackIcon: this.iconUrl("icon_folder"),
                packageId: selectedPackage.id,
                data: {
                    kind: "folder",
                    packageId: selectedPackage.id,
                    branch: folder.branch,
                    path: folder.path,
                },
            });
        }
        for (const resource of visibleResources) {
            const isComponent = resource.type === "Component" && componentIds.has(resource.id);
            const rowIndex = entries.length;
            if (selectedKeys.has(`${selectedPackage.id}/${resource.id}`)) selectedIndexes.push(rowIndex);
            entries.push({
                title: resource.name || resource.id,
                fallbackIcon: this.iconUrl(this.resourceIcon(resource)),
                packageId: selectedPackage.id,
                resource,
                data: isComponent
                    ? { kind: "component", packageId: selectedPackage.id, componentId: resource.id }
                    : { kind: "resource", packageId: selectedPackage.id, resourceId: resource.id },
            });
        }

        this.listEntries = entries;
        if (this.listVirtualEnabled) {
            this.syncVirtualListItemSize(list, rowWidth, rowHeight);
            list.numItems = entries.length;
            this.listBuildSnapshot = snapshot;
            this.listBuildKey = nextListBuildKey;
            for (const index of selectedIndexes) list.addSelection(index, scrollSelectionIntoView);
            this.updateVisibleThumbnails();
            return;
        }

        for (let rowIndex = 0; rowIndex < entries.length; rowIndex += 1) {
            const entry = entries[rowIndex];
            const item = list.addItemFromPool().asButton;
            item.title = entry.title;
            item.icon = entry.fallbackIcon;
            this.configureTwoColumnItemSize(item, rowWidth, rowHeight, iconSize);
            item.selected = false;
            if (entry.resource?.type === "ImageResource") {
                this.listThumbnailTargets.push({
                    item,
                    rowIndex,
                    packageId: entry.packageId,
                    resource: entry.resource,
                });
            }
            item.data = entry.data;
            this.treeInteraction.configureLibraryCell(item, entry.data, false, true);
        }
        this.listBuildSnapshot = snapshot;
        this.listBuildKey = nextListBuildKey;
        for (const index of selectedIndexes) list.addSelection(index, scrollSelectionIntoView);
        this.updateVisibleThumbnails();
    }

    populateFavorites(): void {
        const snapshot = this.options.getSnapshot();
        this.syncSnapshotResourceIndex(snapshot);
        const tree = this.favoritesView.getChild("treeView").asTree;
        this.clearBlobIconsInTree(tree, "");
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
        this.updateVisibleTreeThumbnails(tree);
    }

    relayoutTwoColumnList(): void {
        const list = this.libraryView.getChild("listView").asList;
        if (!list.visible) return;
        const { iconSize, rowWidth, rowHeight } = this.computeTwoColumnItemMetrics(list);
        if (this.listVirtualEnabled) {
            this.syncVirtualListItemSize(list, rowWidth, rowHeight);
            list.refreshVirtualList();
            if (typeof (list as unknown as { checkVirtualList?: () => void }).checkVirtualList === "function") {
                (list as unknown as { checkVirtualList: () => void }).checkVirtualList();
            }
        }
        for (let index = 0; index < list.numChildren; index += 1) {
            const item = list.getChildAt(index).asButton;
            this.configureTwoColumnItemSize(item, rowWidth, rowHeight, iconSize);
        }
        this.updateVisibleThumbnails();
    }

    private computeTwoColumnItemMetrics(list: fgui.GList): {
        iconSize: number;
        rowWidth: number;
        rowHeight: number;
    } {
        const iconSizes = [20, 28, 36, 48, 64, 88];
        const iconSize = iconSizes[this.iconSizeStep] || 20;
        const rowHeight = Math.max(24, iconSize + 6);
        const rowWidth = Math.max(96, list.width - 14);
        return { iconSize, rowWidth, rowHeight };
    }

    private configureTwoColumnItemSize(
        item: fgui.GButton,
        rowWidth: number,
        rowHeight: number,
        iconSize: number,
    ): void {
        item.setSize(rowWidth, rowHeight);
        const icon = item.getChild("icon");
        if (icon) {
            icon.touchable = false;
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
            sign.touchable = false;
            sign.setXY(Math.max(2, iconSize - 6), Math.max(2, Math.floor((rowHeight + iconSize) / 2) - 8));
        }
    }

    private initializeVirtualListIfSupported(list: fgui.GList): void {
        if (this.listVirtualEnabled) return;
        if (
            typeof list.setVirtual !== "function"
            || !list.scrollPane
            || !list.defaultItem
        ) {
            return;
        }
        list.itemRenderer = (index: number, obj: fgui.GObject) => this.renderVirtualListItem(index, obj);
        list.setVirtual();
        this.listVirtualEnabled = true;
    }

    private syncVirtualListItemSize(list: fgui.GList, rowWidth: number, rowHeight: number): void {
        if (!this.listVirtualEnabled) return;
        if (typeof Laya !== "undefined" && typeof Laya.Point === "function") {
            list.virtualItemSize = new Laya.Point(rowWidth, rowHeight);
        }
        const virtualItems = (list as unknown as {
            _virtualItems?: Array<{ width: number; height: number }>;
        })._virtualItems;
        if (Array.isArray(virtualItems)) {
            for (let index = 0; index < virtualItems.length; index += 1) {
                virtualItems[index].width = rowWidth;
                virtualItems[index].height = rowHeight;
            }
        }
    }

    private renderVirtualListItem(index: number, obj: fgui.GObject): void {
        const entry = this.listEntries[index];
        const item = obj.asButton;
        if (!entry || !item) return;
        const list = this.libraryView?.getChild("listView")?.asList;
        const { iconSize, rowWidth, rowHeight } = list
            ? this.computeTwoColumnItemMetrics(list)
            : { iconSize: 20, rowWidth: 120, rowHeight: 26 };
        item.title = entry.title;
        let resolvedIcon = entry.fallbackIcon;
        if (entry.resource?.type === "ImageResource") {
            const thumbUrl = this.resolveImageThumbnailUrl(entry.packageId, entry.resource);
            if (thumbUrl) {
                resolvedIcon = thumbUrl;
                this.trackThumbnailLoad(thumbUrl);
            }
        }
        if (item.icon !== resolvedIcon) item.icon = resolvedIcon;
        this.configureTwoColumnItemSize(item, rowWidth, rowHeight, iconSize);
        item.data = entry.data;
        this.treeInteraction.configureLibraryCell(item, entry.data, false, true);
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
        this.updateVisibleThumbnails();
    }

    collapseFavorites(): void {
        this.favoritesView.getChild("treeView").asTree.collapseAll();
    }

    expandFavorites(): void {
        const tree = this.favoritesView.getChild("treeView").asTree;
        tree.expandAll();
        this.updateVisibleTreeThumbnails(tree);
    }

    private captureResourceSelection(list: fgui.GList): EditorResourceSelector[] {
        const libraryList = this.libraryView?.getChild("listView")?.asList;
        const useVirtualEntries = this.listVirtualEnabled && list === libraryList;
        const selectors = list.getSelection().flatMap((index): EditorResourceSelector[] => {
            const data = useVirtualEntries
                ? (this.listEntries[index]?.data || null)
                : ((list.getChildAt(index)?.treeNode?.data || list.getChildAt(index)?.data) as LibraryItemData | null);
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
        this.snapshotResourcesSnapshot = null;
        this.snapshotResourcesByKey?.clear();
        this.listBuildSnapshot = null;
        this.listBuildKey = "";
        this.listThumbnailTargets = [];
        this.cachedPackageGroupsSnapshot = null;
    }

    private isTwoColumnMode(): boolean {
        return Boolean(this.libraryView?.getChild("btnTwoColumn")?.asButton?.selected);
    }

    private getManagedTrees(): fgui.GTree[] {
        const trees: fgui.GTree[] = [];
        const libraryTree = this.libraryView?.getChild("treeView")?.asTree;
        if (libraryTree) trees.push(libraryTree);
        const favoritesTree = this.favoritesView?.getChild("treeView")?.asTree;
        if (favoritesTree) trees.push(favoritesTree);
        return trees;
    }

    private clearBlobIconsInList(list: fgui.GList, replacement: string): void {
        for (let index = 0; index < list.numChildren; index += 1) {
            const child = list.getChildAt(index);
            if (child instanceof fgui.GButton && child.icon?.startsWith("blob:")) {
                child.icon = replacement;
            }
        }
    }

    private visitTreeCells(tree: fgui.GTree, visitor: (cell: fgui.GComponent) => void): void {
        const visited = new Set<fgui.GComponent>();
        const visitNode = (node: fgui.GTreeNode): void => {
            const cell = node.cell;
            if (cell && !visited.has(cell)) {
                visited.add(cell);
                visitor(cell);
            }
            if (!node.isFolder) return;
            for (let index = 0; index < node.numChildren; index += 1) {
                visitNode(node.getChildAt(index));
            }
        };
        if (tree.rootNode) visitNode(tree.rootNode);
        for (let index = 0; index < tree.numChildren; index += 1) {
            const child = tree.getChildAt(index)?.asCom;
            if (child && !visited.has(child)) {
                visited.add(child);
                visitor(child);
            }
        }
    }

    private clearBlobIconsInTree(tree: fgui.GTree, replacement: string): void {
        this.visitTreeCells(tree, (cell) => {
            if (cell instanceof fgui.GButton && cell.icon?.startsWith("blob:")) {
                cell.icon = replacement;
            }
        });
    }

    private syncSnapshotResourceIndex(snapshot: EditorProjectSnapshot | null): void {
        if (!this.snapshotResourcesByKey) return;
        if (this.snapshotResourcesSnapshot === snapshot) return;
        this.snapshotResourcesSnapshot = snapshot;
        this.snapshotResourcesByKey.clear();
        if (!snapshot) return;
        for (const pkg of snapshot.packages) {
            for (const resource of pkg.resources) {
                this.snapshotResourcesByKey.set(`${pkg.id}/${resource.id}`, resource);
            }
        }
    }

    private findSnapshotResource(packageId: string, resourceId: string): ProjectSnapshotResource | null {
        const snapshot = this.options.getSnapshot();
        this.syncSnapshotResourceIndex(snapshot);
        return this.snapshotResourcesByKey?.get(`${packageId}/${resourceId}`) || null;
    }

    private clearListViewItems(list: fgui.GList): void {
        this.clearBlobIconsInList(list, "");
        this.listEntries = [];
        if (this.listVirtualEnabled) {
            list.numItems = 0;
        } else {
            list.removeChildrenToPool();
        }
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

    private onTreeViewScroll(): void {
        this.updateVisibleThumbnails();
    }

    private resolveTreeNodeIcon(
        tree: fgui.GTree,
        node: fgui.GTreeNode,
        _cell: fgui.GComponent,
    ): string | null {
        if (node.isFolder) {
            if (node.expanded) this.scheduleTreeThumbnailUpdate(tree);
            return null;
        }
        const data = node.data as LibraryItemData | null;
        if (data?.kind !== "resource") return null;
        const resource = this.findSnapshotResource(data.packageId, data.resourceId);
        if (resource?.type !== "ImageResource") return null;
        const cached = this.getCachedImageThumbnailUrl(data.packageId, resource);
        if (cached) {
            this.trackThumbnailLoad(cached);
            return cached;
        }
        this.scheduleTreeThumbnailUpdate(tree);
        return null;
    }

    private scheduleTreeThumbnailUpdate(tree: fgui.GTree): void {
        if (!this.pendingTreeThumbnailTrees) return;
        this.pendingTreeThumbnailTrees.add(tree);
        if (this.treeThumbnailMicrotaskScheduled) return;
        this.treeThumbnailMicrotaskScheduled = true;
        queueMicrotask(() => {
            this.treeThumbnailMicrotaskScheduled = false;
            const trees = [...this.pendingTreeThumbnailTrees];
            this.pendingTreeThumbnailTrees.clear();
            const libraryTree = this.libraryView?.getChild("treeView")?.asTree;
            let touchedLibraryTree = false;
            for (const candidate of trees) {
                if (candidate.isDisposed) continue;
                if (candidate === libraryTree) {
                    touchedLibraryTree = true;
                } else {
                    this.updateVisibleTreeThumbnails(candidate);
                }
            }
            if (touchedLibraryTree) {
                this.updateVisibleThumbnails();
            }
        });
    }

    private updateVisibleTreeThumbnails(tree: fgui.GTree | null | undefined): number {
        if (!tree || tree.isDisposed || tree.numChildren === 0) return 0;
        tree.ensureBoundsCorrect?.();
        const scrollY = tree.scrollPane ? tree.scrollPane.posY : 0;
        const viewHeight = Math.max(120, tree.scrollPane?.viewHeight || tree.height || 300);
        const defaultRowHeight = 22;
        const stride = defaultRowHeight + (tree.lineGap || 0);
        const buffer = Math.max(defaultRowHeight * 6, 160);
        const minY = scrollY - buffer;
        const maxY = scrollY + viewHeight + buffer;
        let thumbnailCount = 0;

        for (let index = 0; index < tree.numChildren; index += 1) {
            const cell = tree.getChildAt(index);
            const data = cell.treeNode?.data as LibraryItemData | null;
            if (data?.kind !== "resource") continue;
            const resource = this.findSnapshotResource(data.packageId, data.resourceId);
            if (resource?.type !== "ImageResource") continue;
            const rowHeight = cell.height > 0 ? cell.height : defaultRowHeight;
            const rowTop = index > 0 && cell.y === 0 ? index * stride : cell.y;
            const rowBottom = rowTop + rowHeight;
            if (rowBottom < minY || rowTop > maxY) {
                if (cell.icon?.startsWith("blob:")) thumbnailCount += 1;
                continue;
            }
            const thumbnailUrl = this.resolveImageThumbnailUrl(data.packageId, resource);
            if (!thumbnailUrl) continue;
            thumbnailCount += 1;
            const iconLoader = cell.asCom?.getChild("icon")?.asLoader;
            if (iconLoader) {
                if (iconLoader.fill !== fgui.LoaderFillType.Scale) iconLoader.fill = fgui.LoaderFillType.Scale;
                if (!iconLoader.shrinkOnly) iconLoader.shrinkOnly = true;
            }
            if (cell.icon !== thumbnailUrl) {
                cell.icon = thumbnailUrl;
                this.trackThumbnailLoad(thumbnailUrl);
            }
        }
        return thumbnailCount;
    }

    private updateVisibleListThumbnails(): number {
        if (!this.isTwoColumnMode()) return 0;
        const list = this.libraryView?.getChild("listView")?.asList;
        if (!list) return 0;
        if (this.listVirtualEnabled) {
            let thumbnailCount = 0;
            for (let index = 0; index < list.numChildren; index += 1) {
                const item = list.getChildAt(index).asButton;
                const data = item?.data as LibraryItemData | null;
                if (data?.kind !== "resource") continue;
                const resource = this.findSnapshotResource(data.packageId, data.resourceId);
                if (resource?.type !== "ImageResource") continue;
                const thumbnailUrl = this.resolveImageThumbnailUrl(data.packageId, resource);
                if (!thumbnailUrl) continue;
                thumbnailCount += 1;
                if (item.icon !== thumbnailUrl) {
                    item.icon = thumbnailUrl;
                    this.trackThumbnailLoad(thumbnailUrl);
                }
            }
            return thumbnailCount;
        }
        if (!this.listThumbnailTargets || this.listThumbnailTargets.length === 0) {
            return 0;
        }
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
        return thumbnailCount;
    }

    private updateVisibleThumbnails(): void {
        const libraryTree = this.libraryView?.getChild("treeView")?.asTree;
        const treeThumbnailCount = this.updateVisibleTreeThumbnails(libraryTree);
        const listThumbnailCount = this.updateVisibleListThumbnails();
        const favoritesTree = this.favoritesView?.getChild("treeView")?.asTree;
        if (favoritesTree?.visible && favoritesTree.numChildren > 0) {
            this.updateVisibleTreeThumbnails(favoritesTree);
        }
        this.options.setDebugAttribute("data-fairy-editor-library-tree-thumbnails", String(treeThumbnailCount));
        this.options.setDebugAttribute(
            "data-fairy-editor-library-thumbnails",
            String(this.isTwoColumnMode() ? listThumbnailCount : treeThumbnailCount),
        );
    }

    private getCachedImageThumbnailUrl(
        packageId: string,
        resource: ProjectSnapshotResource,
    ): string {
        if (resource.type !== "ImageResource" || !this.thumbnailCache) return "";
        const key = `${packageId}/${resource.id}`;
        const existing = this.thumbnailCache.get(key);
        if (!existing) return "";
        const bytes = this.findLiveResourceBytes(packageId, resource.id);
        if (!bytes) return "";
        const signature = computeBytesFingerprint(bytes);
        if (existing.signature !== signature) return "";
        this.thumbnailCache.delete(key);
        this.thumbnailCache.set(key, existing);
        return existing.url;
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
        const signature = computeBytesFingerprint(bytes);
        const existing = this.thumbnailCache.get(key);
        if (existing && existing.signature === signature) {
            // Refresh LRU order without holding strong references to raw Uint8Array buffers.
            this.thumbnailCache.delete(key);
            this.thumbnailCache.set(key, existing);
            return existing.url;
        }
        if (existing) {
            this.thumbnailCache.delete(key);
            this.revokeThumbnailUrl(existing.url);
        }

        const probed = probeImageSourceDimensions(bytes);
        const alreadySmall = Boolean(
            probed
            && probed.width <= MAX_THUMBNAIL_EDGE_PX
            && probed.height <= MAX_THUMBNAIL_EDGE_PX,
        );
        if (
            !alreadySmall
            && THUMBNAIL_RASTER_MIME_TYPES.has(mimeType)
            && canDownsampleThumbnailsInBrowser()
        ) {
            this.scheduleDownsampledThumbnail(key, bytes, mimeType, signature);
            return "";
        }

        this.evictOldestThumbnailIfNeeded();
        const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: mimeType }));
        this.thumbnailCache.set(key, { signature, url });
        return url;
    }

    private scheduleDownsampledThumbnail(
        key: string,
        bytes: Uint8Array,
        mimeType: string,
        signature: string,
    ): void {
        if (!this.inflightThumbnailEncodes) return;
        const encodeKey = `${key}\0${signature}`;
        if (this.inflightThumbnailEncodes.has(encodeKey)) return;
        const generation = this.thumbnailGeneration;
        const sourceCopy = new Uint8Array(bytes);
        const task = downsampleImageBytesToBlob(sourceCopy, mimeType, MAX_THUMBNAIL_EDGE_PX)
            .catch(() => new Blob([sourceCopy], { type: mimeType }))
            .then((blob) => {
                if (this.disposed || generation !== this.thumbnailGeneration || !this.thumbnailCache) {
                    return;
                }
                const current = this.thumbnailCache.get(key);
                if (current && current.signature === signature) {
                    return;
                }
                if (current) {
                    this.thumbnailCache.delete(key);
                    this.revokeThumbnailUrl(current.url);
                }
                this.evictOldestThumbnailIfNeeded();
                const url = URL.createObjectURL(blob);
                this.thumbnailCache.set(key, { signature, url });
                this.schedulePostEncodeThumbnailRefresh(generation);
            })
            .finally(() => {
                this.inflightThumbnailEncodes?.delete(encodeKey);
            });
        this.inflightThumbnailEncodes.set(encodeKey, task);
    }

    private schedulePostEncodeThumbnailRefresh(generation: number): void {
        if (this.thumbnailRefreshMicrotaskScheduled) return;
        this.thumbnailRefreshMicrotaskScheduled = true;
        queueMicrotask(() => {
            this.thumbnailRefreshMicrotaskScheduled = false;
            if (this.disposed || generation !== this.thumbnailGeneration) return;
            this.updateVisibleThumbnails();
        });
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
        const fallbackIcon = this.iconUrl("icon_image");
        const list = this.libraryView?.getChild("listView")?.asList;
        if (list) {
            for (let index = 0; index < list.numChildren; index += 1) {
                const child = list.getChildAt(index);
                if (child instanceof fgui.GButton && child.icon === url) {
                    child.icon = fallbackIcon;
                }
            }
        }
        for (const tree of this.getManagedTrees()) {
            this.visitTreeCells(tree, (cell) => {
                if (cell instanceof fgui.GButton && cell.icon === url) {
                    cell.icon = fallbackIcon;
                }
            });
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

function computeBytesFingerprint(bytes: Uint8Array): string {
    const length = bytes.byteLength;
    let hash = 0x811c9dc5;
    const mix = (start: number, end: number): void => {
        for (let index = start; index < end; index += 1) {
            hash ^= bytes[index];
            hash = Math.imul(hash, 0x01000193);
        }
    };
    if (length <= 512) {
        mix(0, length);
    } else {
        const windowSize = 64;
        mix(0, windowSize);
        const q1 = Math.floor(length * 0.25);
        const q2 = Math.floor(length * 0.5);
        const q3 = Math.floor(length * 0.75);
        mix(q1, Math.min(length, q1 + windowSize));
        mix(q2, Math.min(length, q2 + windowSize));
        mix(q3, Math.min(length, q3 + windowSize));
        mix(length - windowSize, length);
    }
    return `${length}:${(hash >>> 0).toString(36)}`;
}

function canDownsampleThumbnailsInBrowser(): boolean {
    return typeof createImageBitmap === "function"
        && typeof document !== "undefined"
        && typeof document.createElement === "function";
}

async function downsampleImageBytesToBlob(
    bytes: Uint8Array,
    mimeType: string,
    maxEdgePx: number,
): Promise<Blob> {
    const sourceBlob = new Blob([bytes.buffer as ArrayBuffer], { type: mimeType });
    const bitmap = await createImageBitmap(sourceBlob);
    try {
        const sourceWidth = bitmap.width;
        const sourceHeight = bitmap.height;
        if (sourceWidth <= 0 || sourceHeight <= 0 || Math.max(sourceWidth, sourceHeight) <= maxEdgePx) {
            return sourceBlob;
        }
        const scale = maxEdgePx / Math.max(sourceWidth, sourceHeight);
        const targetWidth = Math.max(1, Math.round(sourceWidth * scale));
        const targetHeight = Math.max(1, Math.round(sourceHeight * scale));
        const canvas = document.createElement("canvas");
        canvas.width = targetWidth;
        canvas.height = targetHeight;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
            canvas.width = 0;
            canvas.height = 0;
            return sourceBlob;
        }
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = "high";
        ctx.drawImage(bitmap, 0, 0, targetWidth, targetHeight);
        const blob = await new Promise<Blob | null>((resolve) => {
            canvas.toBlob((result) => resolve(result), "image/png");
        });
        canvas.width = 0;
        canvas.height = 0;
        return blob || sourceBlob;
    } finally {
        bitmap.close?.();
    }
}
