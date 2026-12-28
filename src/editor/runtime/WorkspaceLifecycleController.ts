import type { BrowserProjectImportResult } from "../services/BrowserProjectImport";
import { BrowserProjectImport } from "../services/BrowserProjectImport";
import {
    importProjectFromUrl,
    type RemoteProjectImportOptions,
} from "../services/BrowserRemoteProjectImport";
import { BrowserSaveCoordinator } from "../services/BrowserSaveCoordinator";
import type { BrowserLiveSessionBridge } from "../services/BrowserLiveSessionBridge";
import type { BrowserProjectStorage } from "../services/BrowserProjectStorage";
import type {
    BrowserSaveTarget,
    BrowserWorkspaceRemoteSource,
} from "../model/BrowserWorkspace";
import {
    BROWSER_WORKSPACE_REGISTRY_STORAGE_KEY,
    activateBrowserWorkspace,
    addBrowserWorkspace,
    clearBrowserWorkspaceQuarantine,
    findBrowserWorkspaceByRemoteSource,
    parseBrowserWorkspaceRegistry,
    readBrowserWorkspaceQuarantine,
    type BrowserWorkspaceRegistry,
    type BrowserWorkspaceRegistryEntry,
    updateBrowserWorkspaceRemoteSource,
    writeBrowserWorkspaceQuarantine,
} from "./BrowserWorkspaceRegistry";

export function loadBrowserWorkspaceRegistry(): BrowserWorkspaceRegistry {
    try {
        return parseBrowserWorkspaceRegistry(
            typeof localStorage === "undefined"
                ? null
                : localStorage.getItem(BROWSER_WORKSPACE_REGISTRY_STORAGE_KEY),
        );
    } catch {
        return parseBrowserWorkspaceRegistry(null);
    }
}

export class WorkspaceLifecycleController {
    private readonly coordinator: BrowserSaveCoordinator;
    private readonly importer = new BrowserProjectImport();
    private readonly quarantineFallback = new Map<string, string>();
    private currentRegistry: BrowserWorkspaceRegistry;

    constructor(
        private readonly liveSession: BrowserLiveSessionBridge,
        storage: BrowserProjectStorage,
        initialRegistry: BrowserWorkspaceRegistry,
    ) {
        this.coordinator = new BrowserSaveCoordinator(liveSession, storage);
        this.currentRegistry = initialRegistry;
    }

    get registry(): BrowserWorkspaceRegistry {
        return this.currentRegistry;
    }

    pickDirectoryProject(): Promise<BrowserProjectImportResult> {
        return this.importer.pickDirectoryProject();
    }

    pickDirectoryProjectCompat(): Promise<BrowserProjectImportResult> {
        return this.importer.pickDirectoryProjectCompat();
    }

    pickZipProject(): Promise<BrowserProjectImportResult> {
        return this.importer.pickZipProject();
    }

    importProjectFromUrl(
        rawUrl: string,
        options: RemoteProjectImportOptions = {},
    ): Promise<BrowserProjectImportResult> {
        return importProjectFromUrl(rawUrl, {
            ...options,
            backend: options.backend !== undefined ? options.backend : this.liveSession.getFairyPackageBackend(),
            parseManifest: options.parseManifest !== undefined
                ? options.parseManifest
                : this.liveSession.getProjectManifestParser(),
        });
    }

    findWorkspaceByRemoteSource(
        remoteKey: string,
        remoteUrl?: string,
    ): BrowserWorkspaceRegistryEntry | null {
        return findBrowserWorkspaceByRemoteSource(this.currentRegistry, remoteKey, remoteUrl);
    }

    restoreWorkspaceBinding() {
        return this.coordinator.restoreWorkspaceBinding();
    }

    hasDirectoryBinding(): boolean {
        return this.coordinator.hasDirectoryBinding();
    }

    save(target?: BrowserSaveTarget) {
        return this.coordinator.save(target);
    }

    async createWorkspace(name: string): Promise<BrowserWorkspaceRegistryEntry> {
        const added = addBrowserWorkspace(this.currentRegistry, name);
        const state = await this.coordinator.switchWorkspace(added.entry.id, added.entry.fairyPath);
        this.currentRegistry = activateBrowserWorkspace(
            added.registry,
            added.entry.id,
            state.fairyPath,
        );
        this.persistRegistry();
        return this.currentRegistry.entries.find((entry) => entry.id === added.entry.id) || added.entry;
    }

    async switchWorkspace(entry: BrowserWorkspaceRegistryEntry) {
        const state = await this.coordinator.switchWorkspace(entry.id, entry.fairyPath);
        this.currentRegistry = activateBrowserWorkspace(
            this.currentRegistry,
            entry.id,
            state.fairyPath,
        );
        this.persistRegistry();
        return state;
    }

    closeWorkspace() {
        return this.liveSession.reset();
    }

    reauthorizeDirectoryBinding() {
        return this.coordinator.reauthorizeDirectoryBinding();
    }

    async checkExternalChanges() {
        return this.coordinator.checkExternalChanges();
    }

    async importWorkspace(
        picked: BrowserProjectImportResult,
        options?: { remoteSource?: BrowserWorkspaceRemoteSource },
    ) {
        const result = await this.coordinator.importWorkspaceFiles(
            picked.imported,
            picked.files,
            picked.directoryHandle,
        );
        if (result.ok) {
            if (options && "remoteSource" in options) {
                this.currentRegistry = updateBrowserWorkspaceRemoteSource(
                    this.currentRegistry,
                    this.currentRegistry.activeId,
                    options.remoteSource,
                    result.storage.fairyPath,
                );
            } else if (picked.imported.source !== "url") {
                this.currentRegistry = updateBrowserWorkspaceRemoteSource(
                    this.currentRegistry,
                    this.currentRegistry.activeId,
                    undefined,
                    result.storage.fairyPath,
                );
            } else {
                this.currentRegistry = activateBrowserWorkspace(
                    this.currentRegistry,
                    this.currentRegistry.activeId,
                    result.storage.fairyPath,
                );
            }
            this.persistRegistry();
        }
        return result;
    }

    async createAndImportWorkspace(
        name: string,
        picked: BrowserProjectImportResult,
        remoteSource?: BrowserWorkspaceRemoteSource,
    ) {
        const previousEntry = this.currentRegistry.entries.find(
            (entry) => entry.id === this.currentRegistry.activeId,
        );
        const now = new Date().toISOString();
        const added = addBrowserWorkspace(this.currentRegistry, name, now, {
            fairyPath: picked.imported.fairyPath,
            remoteSource,
        });
        await this.coordinator.switchWorkspace(added.entry.id, added.entry.fairyPath);
        let result;
        try {
            result = await this.coordinator.importWorkspaceFiles(
                picked.imported,
                picked.files,
                picked.directoryHandle,
            );
        } catch (error) {
            if (previousEntry) {
                await this.coordinator.switchWorkspace(previousEntry.id, previousEntry.fairyPath).catch(() => undefined);
            }
            throw error;
        }
        if (result.ok) {
            this.currentRegistry = updateBrowserWorkspaceRemoteSource(
                added.registry,
                added.entry.id,
                remoteSource,
                result.storage.fairyPath,
                now,
            );
            this.persistRegistry();
            const entry = this.currentRegistry.entries.find((item) => item.id === added.entry.id) || added.entry;
            return { entry, result };
        }
        if (previousEntry) {
            await this.coordinator.switchWorkspace(previousEntry.id, previousEntry.fairyPath).catch(() => undefined);
        }
        return { entry: null, result };
    }

    async getActiveWorkspaceQuarantine(): Promise<string | null> {
        const workspaceId = this.currentRegistry.activeId;
        return this.quarantineFallback.get(workspaceId)
            || await readBrowserWorkspaceQuarantine(workspaceId);
    }

    async quarantineActiveWorkspace(reason: string): Promise<void> {
        const workspaceId = this.currentRegistry.activeId;
        this.quarantineFallback.set(workspaceId, reason);
        await writeBrowserWorkspaceQuarantine(workspaceId, reason);
        this.quarantineFallback.delete(workspaceId);
    }

    async clearActiveWorkspaceQuarantine(): Promise<void> {
        const workspaceId = this.currentRegistry.activeId;
        await clearBrowserWorkspaceQuarantine(workspaceId);
        this.quarantineFallback.delete(workspaceId);
    }

    async exportWorkspaceZip() {
        return this.coordinator.exportWorkspaceZip();
    }

    private persistRegistry(): void {
        try {
            localStorage.setItem(
                BROWSER_WORKSPACE_REGISTRY_STORAGE_KEY,
                JSON.stringify(this.currentRegistry),
            );
        } catch {
            // Recent workspace persistence is optional and must not block authoring.
        }
    }
}
