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

const RESOURCE_ICONS: Record<string, string> = {
    Component: "icon_component",
    FontResource: "icon_font",
    ImageResource: "icon_image",
    MiscResource: "icon_misc",
    MovieClipResource: "icon_movieclip",
    SoundResource: "icon_sound",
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
    private readonly thumbnailCache = new Map<string, { bytes: Uint8Array; url: string }>();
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
    }

    get packageId(): string { return this.currentPackageId; }
    get folderPath(): string | null { return this.currentFolderPath; }
    get resourceSelectors(): EditorResourceSelector[] {
        return this.selectedResourceSelectors.map((selector) => ({ ...selector }));
    }

    dispose(): void {
        this.clearThumbnailCache();
        this.favoritesEmptyState.removeFromParent();
        this.favoritesEmptyState.dispose();
    }

    clearThumbnailCache(): void {
        const list = this.libraryView?.getChild("listView")?.asList;
        if (list) {
            for (let index = 0; index < list.numChildren; index += 1) {
                const child = list.getChildAt(index);
                if (child instanceof fgui.GButton && child.icon?.startsWith("blob:")) {
                    child.icon = "";
                }
            }
        }
        if (!this.thumbnailCache) return;
        for (const entry of this.thumbnailCache.values()) {
            this.revokeThumbnailUrl(entry.url);
        }
        this.thumbnailCache.clear();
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
        this.activeBranch = branch;
    }

    setIconSizeStep(step: number): void {
        this.iconSizeStep = Math.max(0, Math.min(5, Math.trunc(step)));
        this.options.onViewStateChanged();
    }

    getLocalPackageIds(): string[] { return this.localPackageIds.slice(); }
    setLocalPackageIds(ids: string[]): void {
        this.localPackageIds = [...new Set(ids)];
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
        list.removeChildrenToPool();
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
        if (!snapshot.packages.some((pkg) => pkg.id === this.currentPackageId)) {
            const selectedPackageId = this.options.getSelectedPackageId();
            this.currentPackageId = snapshot.packages.some((pkg) => pkg.id === selectedPackageId)
                ? selectedPackageId
                : snapshot.packages[0]?.id || "";
        }

        const groups = readPackageGroups(this.options.getWorkingProject());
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
        this.treeInteraction.resetTree(tree);
        this.treeInteraction.configureLibraryTree(tree);
        const selectedKeys = this.getSelectedKeys();
        const selectedTreeNodes: fgui.GTreeNode[] = [];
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
        for (const pkg of visiblePackages) {
            const packageNode = this.createTreeNode(
                true,
                `${pkg.name} (${pkg.resources.length})`,
                "icon_package",
                "icon_package_open",
            );
            packageNode.data = { kind: "package", packageId: pkg.id } as LibraryItemData;
            packageNode.expanded = this.isExpanded(packageNode.data as LibraryItemData, pkg.id === this.currentPackageId);

            const folderPathKey = (path: string): string => {
                const segments = path.split("/").filter(Boolean);
                return segments.length ? `/${segments.join("/")}/` : "/";
            };
            const parentFolderPathKey = (path: string): string => {
                const segments = path.split("/").filter(Boolean);
                segments.pop();
                return segments.length ? `/${segments.join("/")}/` : "/";
            };
            const appendedResourceIds = new Set<string>();
            const appendResourceNode = (parent: fgui.GTreeNode, resource: ProjectSnapshotResource): void => {
                const component = resource.type === "Component"
                    ? pkg.components.find((candidate) => candidate.id === resource.id)
                    : null;
                const node = this.createTreeLeaf(resource.name || resource.id, this.resourceIcon(resource));
                node.data = component
                    ? { kind: "component", packageId: pkg.id, componentId: component.id } as LibraryItemData
                    : { kind: "resource", packageId: pkg.id, resourceId: resource.id } as LibraryItemData;
                if (selectedKeys.has(`${pkg.id}/${resource.id}`)) selectedTreeNodes.push(node);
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
                const folderKey = folderPathKey(folder.path);
                for (const child of (pkg.folders || []).filter((candidate) => (
                    (!candidate.branch || candidate.branch === this.activeBranch)
                    && candidate.branch === folder.branch
                    && parentFolderPathKey(candidate.path) === folderKey
                ))) appendFolderNode(node, child);
                for (const resource of pkg.resources.filter((candidate) => (
                    (!candidate.branch || candidate.branch === this.activeBranch)
                    && candidate.branch === folder.branch
                    && folderPathKey(candidate.path) === folderKey
                ))) appendResourceNode(node, resource);
                parent.addChild(node);
            }
            for (const folder of (pkg.folders || []).filter((candidate) => (
                (!candidate.branch || candidate.branch === this.activeBranch)
                && parentFolderPathKey(candidate.path) === "/"
            ))) {
                appendFolderNode(packageNode, folder);
            }
            for (const resource of pkg.resources.filter((candidate) => (
                !candidate.branch || candidate.branch === this.activeBranch
            ))) {
                if (!appendedResourceIds.has(resource.id)) appendResourceNode(packageNode, resource);
            }
            tree.rootNode.addChild(packageNode);
        }
        for (const node of selectedTreeNodes) tree.selectNode(node, scrollSelectionIntoView);

        const selectedPackage = visiblePackages.find((pkg) => pkg.id === this.currentPackageId);
        const list = this.libraryView.getChild("listView").asList;
        list.removeChildrenToPool();
        this.treeInteraction.resetLibrarySelection(list);
        if (!selectedPackage) {
            this.pruneThumbnailCache(new Set());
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

        const selectedIndexes: number[] = [];
        const { folders: visibleFolders, resources: visibleResources } = filterLibraryListEntries(
            selectedPackage,
            this.activeBranch,
            this.currentFolderPath,
        );
        const iconSizes = [20, 28, 36, 48, 64, 88];
        const iconSize = iconSizes[this.iconSizeStep];
        const configureIconSize = (item: fgui.GButton): void => {
            const rowHeight = Math.max(24, iconSize + 6);
            const rowWidth = Math.max(96, list.width - 14);
            item.setSize(rowWidth, rowHeight);
            const icon = item.getChild("icon");
            if (icon) {
                icon.setXY(2, Math.floor((rowHeight - iconSize) / 2));
                icon.setSize(iconSize, iconSize);
                if (icon.asLoader) {
                    icon.asLoader.fill = fgui.LoaderFillType.Scale;
                    icon.asLoader.shrinkOnly = true;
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
        const activeThumbnailKeys = new Set<string>();
        let thumbnailCount = 0;
        for (const [index, resource] of visibleResources.entries()) {
            const component = resource.type === "Component"
                ? selectedPackage.components.find((candidate) => candidate.id === resource.id)
                : null;
            const item = list.addItemFromPool().asButton;
            item.title = resource.name || resource.id;
            const thumbnailUrl = this.resolveImageThumbnailUrl(selectedPackage.id, resource, activeThumbnailKeys);
            if (thumbnailUrl) thumbnailCount += 1;
            item.icon = thumbnailUrl || this.iconUrl(this.resourceIcon(resource));
            configureIconSize(item);
            item.selected = false;
            if (selectedKeys.has(`${selectedPackage.id}/${resource.id}`)) selectedIndexes.push(itemOffset + index);
            item.data = component
                ? { kind: "component", packageId: selectedPackage.id, componentId: component.id } as LibraryItemData
                : { kind: "resource", packageId: selectedPackage.id, resourceId: resource.id } as LibraryItemData;
            this.treeInteraction.configureLibraryCell(item, item.data as LibraryItemData);
        }
        this.pruneThumbnailCache(activeThumbnailKeys);
        this.options.setDebugAttribute("data-fairy-editor-library-thumbnails", String(thumbnailCount));
        for (const index of selectedIndexes) list.addSelection(index, scrollSelectionIntoView);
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
            const appendResourceNode = (parent: fgui.GTreeNode, resource: ProjectSnapshotResource): void => {
                const component = resource.type === "Component"
                    ? pkg.components.find((candidate) => candidate.id === resource.id)
                    : null;
                const node = this.createTreeLeaf(resource.name || resource.id, this.resourceIcon(resource));
                node.data = component
                    ? { kind: "component", packageId: pkg.id, componentId: component.id } as LibraryItemData
                    : { kind: "resource", packageId: pkg.id, resourceId: resource.id } as LibraryItemData;
                if (selectedKeys.has(`${pkg.id}/${resource.id}`)) selectedTreeNodes.push(node);
                parent.addChild(node);
            };
            const appendFolderContents = (parent: fgui.GTreeNode, folder: ProjectSnapshotResourceFolder): void => {
                const folderKey = folderPathKey(folder.path);
                for (const childFolder of (pkg.folders || []).filter((candidate) => (
                    candidate.branch === folder.branch
                    && parentFolderPathKey(candidate.path) === folderKey
                ))) {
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
                for (const resource of pkg.resources.filter((candidate) => (
                    candidate.branch === folder.branch && folderPathKey(candidate.path) === folderKey
                ))) appendResourceNode(parent, resource);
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
        const iconSize = iconSizes[this.iconSizeStep] || 28;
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

    private resolveImageThumbnailUrl(
        packageId: string,
        resource: ProjectSnapshotResource,
        activeKeys: Set<string>,
    ): string {
        if (
            resource.type !== "ImageResource"
            || typeof URL === "undefined"
            || typeof URL.createObjectURL !== "function"
        ) {
            return "";
        }
        const liveResource = findResource(this.options.getWorkingProject(), {
            packageId,
            resourceId: resource.id,
        });
        const bytes = liveResource?.sourceBytes;
        if (!(bytes instanceof Uint8Array) || bytes.byteLength === 0) return "";
        const mimeType = detectImageMimeType(bytes, resource.fileName || "");
        if (!mimeType) return "";
        const key = `${packageId}/${resource.id}`;
        activeKeys.add(key);
        const existing = this.thumbnailCache.get(key);
        if (existing && existing.bytes === bytes) return existing.url;
        if (existing) {
            this.revokeThumbnailUrl(existing.url);
            this.thumbnailCache.delete(key);
        }
        const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: mimeType }));
        this.thumbnailCache.set(key, { bytes, url });
        return url;
    }

    private pruneThumbnailCache(activeKeys: Set<string>): void {
        if (!this.thumbnailCache) return;
        for (const [key, entry] of this.thumbnailCache) {
            if (activeKeys.has(key)) continue;
            this.revokeThumbnailUrl(entry.url);
            this.thumbnailCache.delete(key);
        }
    }

    private revokeThumbnailUrl(url: string): void {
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
