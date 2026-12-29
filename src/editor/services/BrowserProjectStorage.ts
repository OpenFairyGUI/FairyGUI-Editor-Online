import { zip, type AsyncZippable } from "fflate";
import type {
    BrowserProjectStorageKind,
    BrowserProjectStorageState,
    BrowserWorkspaceExport,
    BrowserWorkspaceFile,
} from "../model/BrowserWorkspace";

interface BrowserStorageStatLike {
    kind: "file" | "directory";
}

export interface BrowserStorageSummaryStats {
    fileCount: number;
    directoryCount: number;
    totalBytes: number;
    projectFileExists: boolean;
}

export interface BrowserSessionLock {
    writeMetadata(content: string): Promise<void>;
    release(): Promise<void>;
}

export interface BrowserProjectStorageAdapter {
    readFile(filePath: string): Promise<string>;
    readFileRaw(filePath: string): Promise<Uint8Array>;
    writeFile(filePath: string, content: string): Promise<void>;
    writeFileRaw(filePath: string, data: Uint8Array): Promise<void>;
    mkdir(dirPath: string, options?: { recursive?: boolean }): Promise<void>;
    readdir(dirPath: string): Promise<string[]>;
    exists(filePath: string): Promise<boolean>;
    stat(filePath: string): Promise<BrowserStorageStatLike>;
    acquireSessionLock?(lockPath: string): Promise<BrowserSessionLock>;
    unlink(filePath: string): Promise<void>;
    rmdir(dirPath: string): Promise<void>;
    join(...paths: string[]): string;
    dirname(filePath: string): string;
    resolve(...paths: string[]): string;
    getWriteCount?(): number;
    getSummaryStats?(fairyPath: string): Promise<BrowserStorageSummaryStats>;
    getMutationVersion?(): number;
    clear?(): Promise<void>;
    dispose?(): void;
}

export class BrowserWorkspaceRollbackError extends Error {
    readonly code = "BROWSER_WORKSPACE_ROLLBACK_FAILED";
}

interface IndexedDbFileRecord {
    path: string;
    data: ArrayBuffer;
    updatedAt: number;
}

interface IndexedDbDirectoryRecord {
    path: string;
    updatedAt: number;
}

interface OpfsStorageManager {
    getDirectory?: () => Promise<FileSystemDirectoryHandle>;
}

const TEXT_ENCODER = new TextEncoder();
const TEXT_DECODER = new TextDecoder();
const MAX_FILE_BYTES_CACHE_BYTES = 96 * 1024 * 1024;
const MAX_SINGLE_CACHED_FILE_BYTES = 16 * 1024 * 1024;

// Persisted namespace. Changing this would orphan existing browser workspaces.
const LEGACY_DEFAULT_WORKSPACE_NAME = "fairygui-editor-online-phase8";
const DEFAULT_FAIRY_PATH = "FairyGUI-layabox-demo.fairy";

export class BrowserProjectStorage {
    private status: BrowserProjectStorageState["status"] = "idle";
    private adapter: BrowserProjectStorageAdapter | null = null;
    private kind: BrowserProjectStorageKind = "indexeddb";
    private error = "";
    private initializePromise: Promise<BrowserProjectStorageState> | null = null;
    private cachedSummary: {
        adapter: BrowserProjectStorageAdapter;
        fairyPath: string;
        mutationVersion: number;
        state: BrowserProjectStorageState;
    } | null = null;

    constructor(
        private workspaceName: string = LEGACY_DEFAULT_WORKSPACE_NAME,
        private fairyPath: string = DEFAULT_FAIRY_PATH,
    ) {}

    getWorkspaceName(): string {
        return this.workspaceName;
    }

    async switchWorkspace(workspaceName: string, fairyPath: string): Promise<BrowserProjectStorageState> {
        if (this.initializePromise) await this.initializePromise;
        this.adapter?.dispose?.();
        this.workspaceName = workspaceName;
        this.fairyPath = normalizeStoragePath(fairyPath || DEFAULT_FAIRY_PATH);
        this.status = "idle";
        this.adapter = null;
        this.cachedSummary = null;
        this.error = "";
        return await this.initialize();
    }

    getFairyPath(): string {
        return this.fairyPath;
    }

    setFairyPath(fairyPath: string): void {
        const nextFairyPath = normalizeStoragePath(fairyPath || DEFAULT_FAIRY_PATH);
        if (nextFairyPath !== this.fairyPath) {
            this.fairyPath = nextFairyPath;
            this.cachedSummary = null;
        }
    }

    async initialize(): Promise<BrowserProjectStorageState> {
        if (this.status === "ready" && this.adapter) return this.getState();
        if (this.initializePromise) return this.initializePromise;

        this.initializePromise = this.initializeInternal();
        try {
            return await this.initializePromise;
        } finally {
            this.initializePromise = null;
        }
    }

    private async initializeInternal(): Promise<BrowserProjectStorageState> {
        this.status = "initializing";
        this.cachedSummary = null;
        this.error = "";

        try {
            const opfs = await this.tryCreateOpfsAdapter();
            if (opfs) {
                this.adapter = opfs;
                this.kind = "opfs";
            } else {
                this.adapter = await IndexedDbBrowserStorageAdapter.open(this.workspaceName);
                this.kind = "indexeddb";
            }
            await this.adapter.mkdir(".", { recursive: true });
            this.status = "ready";
        } catch (error) {
            this.adapter = null;
            this.status = typeof indexedDB === "undefined" ? "unsupported" : "failed";
            this.error = error instanceof Error ? error.message : String(error);
        }

        return this.getState();
    }

    getAdapter(): BrowserProjectStorageAdapter | null {
        return this.adapter;
    }

    async getState(): Promise<BrowserProjectStorageState> {
        if (!this.adapter || this.status !== "ready") {
            this.cachedSummary = null;
            return this.createState(0, 0, 0, 0);
        }

        const adapter = this.adapter;
        const fairyPath = this.fairyPath;
        const mutationVersion = adapter.getMutationVersion?.();
        if (
            mutationVersion !== undefined
            && this.cachedSummary
            && this.cachedSummary.adapter === adapter
            && this.cachedSummary.fairyPath === fairyPath
            && this.cachedSummary.mutationVersion === mutationVersion
        ) {
            return { ...this.cachedSummary.state };
        }

        const state = await this.createSummaryState();
        if (
            mutationVersion !== undefined
            && this.adapter === adapter
            && this.status === "ready"
            && this.fairyPath === fairyPath
            && adapter.getMutationVersion?.() === mutationVersion
        ) {
            this.cachedSummary = {
                adapter,
                fairyPath,
                mutationVersion,
                state,
            };
        }
        return { ...state };
    }

    async clearWorkspace(): Promise<BrowserProjectStorageState> {
        const state = await this.initialize();
        if (!state.available || !this.adapter) return state;

        this.cachedSummary = null;
        if (this.adapter.clear) {
            await this.adapter.clear();
        } else {
            await this.clearFilesOnly(this.adapter, ".");
        }
        await this.adapter.mkdir(".", { recursive: true });
        return await this.getState();
    }

    async replaceWorkspaceFiles(files: BrowserWorkspaceFile[]): Promise<BrowserProjectStorageState> {
        const state = await this.initialize();
        if (!state.available || !this.adapter) return state;
        this.cachedSummary = null;
        const previousFiles = await this.collectFiles(this.adapter, ".");
        const replace = async (nextFiles: readonly BrowserWorkspaceFile[]): Promise<void> => {
            this.cachedSummary = null;
            if (this.adapter?.clear) await this.adapter.clear();
            else if (this.adapter) await this.clearFilesOnly(this.adapter, ".");
            if (!this.adapter) throw new Error("Browser workspace storage is unavailable.");
            await this.adapter.mkdir(".", { recursive: true });
            for (const file of nextFiles) {
                const normalizedPath = normalizeStoragePath(file.path);
                if (normalizedPath !== ".") await this.adapter.writeFileRaw(normalizedPath, file.data);
            }
        };
        try {
            await replace(files);
            const replaced = await this.getState();
            if (!replaced.projectFileExists) {
                throw new Error(`Imported workspace does not contain ${this.fairyPath}.`);
            }
            return replaced;
        } catch (error) {
            try {
                await replace(previousFiles);
            } catch (rollbackError) {
                const failed = error instanceof Error ? error.message : String(error);
                const rollbackFailed = rollbackError instanceof Error ? rollbackError.message : String(rollbackError);
                throw new BrowserWorkspaceRollbackError(
                    `Workspace replacement failed: ${failed} Rollback also failed: ${rollbackFailed}`,
                );
            }
            throw error;
        }
    }

    async exportWorkspaceManifest(): Promise<BrowserWorkspaceExport> {
        const state = await this.initialize();
        if (!state.available || !this.adapter) {
            throw new Error(state.error || "Browser workspace storage is unavailable.");
        }

        const files = await this.readWorkspaceFiles();
        const manifest = {
            schemaVersion: 1,
            generatedAt: new Date().toISOString(),
            kind: "fairygui-editor-online-browser-workspace",
            storage: {
                workspaceName: state.workspaceName,
                fairyPath: state.fairyPath,
                storageKind: state.kind,
            },
            files: files.map((file) => ({
                path: file.path,
                bytes: file.data.byteLength,
                encoding: "base64",
                contentBase64: bytesToBase64(file.data),
            })),
        };
        const json = `${JSON.stringify(manifest, null, 2)}\n`;
        const blob = new Blob([json], { type: "application/json" });
        const totalBytes = files.reduce((total, file) => total + file.data.byteLength, 0);

        return {
            format: "manifest",
            fileName: `${this.workspaceName}-${formatExportTimestamp(new Date())}.fairygui-workspace.json`,
            mimeType: "application/json",
            bytes: blob.size,
            fileCount: files.length,
            totalBytes,
            blob,
        };
    }

    async exportWorkspaceZip(): Promise<BrowserWorkspaceExport> {
        const files = await this.readWorkspaceFiles();
        const blob = await createStoredZipBlob(files);
        const totalBytes = files.reduce((total, file) => total + file.data.byteLength, 0);
        const projectName = basenameStoragePath(this.fairyPath).replace(/\.fairy$/i, "") || "fairygui-project";

        return {
            format: "zip",
            fileName: `${projectName}-${formatExportTimestamp(new Date())}.zip`,
            mimeType: "application/zip",
            bytes: blob.size,
            fileCount: files.length,
            totalBytes,
            blob,
        };
    }

    async exportFilesAsZip(
        files: Array<{ path: string; data: Uint8Array }>,
        labelSuffix: string,
    ): Promise<BrowserWorkspaceExport> {
        if (files.length === 0) throw new Error("Published output archive is empty.");
        const normalizedFiles: BrowserWorkspaceFile[] = files.map((file) => ({
            path: file.path.replaceAll("\\", "/").replace(/^\/+/, ""),
            data: file.data,
        }));
        const blob = await createStoredZipBlob(normalizedFiles);
        const totalBytes = normalizedFiles.reduce((total, file) => total + file.data.byteLength, 0);
        const projectName = basenameStoragePath(this.fairyPath).replace(/\.fairy$/i, "") || "fairygui-project";
        const safeSuffix = labelSuffix.replace(/[^A-Za-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "") || "publish";

        return {
            format: "zip",
            fileName: `${projectName}-${safeSuffix}-${formatExportTimestamp(new Date())}.zip`,
            mimeType: "application/zip",
            bytes: blob.size,
            fileCount: normalizedFiles.length,
            totalBytes,
            blob,
        };
    }

    async exportRuntimeBundleZip(
        extraFiles: readonly Array<{ path: string; data: Uint8Array }>[number][] = [],
    ): Promise<BrowserWorkspaceExport> {
        const adapter = await this.ensureReadyAdapter();
        let runtimeFiles: BrowserWorkspaceFile[] = [];
        if (await adapter.exists(".fairygui-runtime")) {
            const runtimeStat = await adapter.stat(".fairygui-runtime");
            if (runtimeStat.kind === "directory") {
                runtimeFiles = await this.collectFiles(adapter, ".fairygui-runtime");
            }
        }
        const normalizedExtraFiles: BrowserWorkspaceFile[] = extraFiles.map((file) => ({
            path: file.path.replaceAll("\\", "/").replace(/^\/+/, ""),
            data: file.data,
        }));
        const files = [...runtimeFiles, ...normalizedExtraFiles];
        if (files.length === 0) throw new Error("Published runtime bundle is empty.");
        const blob = await createStoredZipBlob(files);
        const totalBytes = files.reduce((total, file) => total + file.data.byteLength, 0);
        const projectName = basenameStoragePath(this.fairyPath).replace(/\.fairy$/i, "") || "fairygui-project";

        return {
            format: "zip",
            fileName: `${projectName}-runtime-${formatExportTimestamp(new Date())}.zip`,
            mimeType: "application/zip",
            bytes: blob.size,
            fileCount: files.length,
            totalBytes,
            blob,
        };
    }

    async readWorkspaceFiles(): Promise<BrowserWorkspaceFile[]> {
        const adapter = await this.ensureReadyAdapter();
        return await this.collectFiles(adapter, ".");
    }

    async hasFile(filePath: string): Promise<boolean> {
        const adapter = await this.ensureReadyAdapter();
        try {
            return (await adapter.stat(filePath)).kind === "file";
        } catch {
            return false;
        }
    }

    private async ensureReadyAdapter(): Promise<BrowserProjectStorageAdapter> {
        if (this.status === "ready" && this.adapter) return this.adapter;
        const state = await this.initialize();
        if (!state.available || !this.adapter) {
            throw new Error(state.error || "Browser workspace storage is unavailable.");
        }
        return this.adapter;
    }

    private async tryCreateOpfsAdapter(): Promise<BrowserProjectStorageAdapter | null> {
        const storageManager = navigator.storage as unknown as OpfsStorageManager | undefined;
        if (!storageManager || typeof storageManager.getDirectory !== "function") {
            return null;
        }

        try {
            const root = await storageManager.getDirectory();
            const workspaceRoot = await root.getDirectoryHandle(this.workspaceName, { create: true });
            return new OpfsBrowserStorageAdapter(workspaceRoot, this.workspaceName);
        } catch {
            return null;
        }
    }

    private async createSummaryState(): Promise<BrowserProjectStorageState> {
        const adapter = this.adapter;
        if (!adapter) return this.createState(0, 0, 0, 0);

        if (typeof adapter.getSummaryStats === "function") {
            try {
                const summary = await adapter.getSummaryStats(this.fairyPath);
                return this.createState(
                    summary.fileCount,
                    summary.directoryCount,
                    summary.totalBytes,
                    adapter.getWriteCount ? adapter.getWriteCount() : 0,
                    summary.projectFileExists,
                );
            } catch (error) {
                this.error = error instanceof Error ? error.message : String(error);
                return this.createState(
                    0,
                    0,
                    0,
                    adapter.getWriteCount ? adapter.getWriteCount() : 0,
                    false,
                    "unknown",
                );
            }
        }

        let fileCount = 0;
        let directoryCount = 0;
        let totalBytes = 0;
        let projectFileExists = false;

        const visit = async (dirPath: string): Promise<void> => {
            directoryCount += 1;
            const names = await adapter.readdir(dirPath);
            for (const name of names) {
                const childPath = dirPath === "." ? name : adapter.join(dirPath, name);
                const stat = await adapter.stat(childPath);
                if (stat.kind === "directory") {
                    await visit(childPath);
                } else {
                    fileCount += 1;
                    totalBytes += (await adapter.readFileRaw(childPath)).byteLength;
                }
            }
        };

        try {
            await visit(".");
            projectFileExists = await adapter.exists(this.fairyPath);
            return this.createState(
                fileCount,
                directoryCount,
                totalBytes,
                adapter.getWriteCount ? adapter.getWriteCount() : 0,
                projectFileExists,
            );
        } catch (error) {
            this.error = error instanceof Error ? error.message : String(error);
            return this.createState(
                fileCount,
                directoryCount,
                totalBytes,
                adapter.getWriteCount ? adapter.getWriteCount() : 0,
                projectFileExists,
                "unknown",
            );
        }
    }

    private async collectFiles(
        adapter: BrowserProjectStorageAdapter,
        dirPath: string,
    ): Promise<Array<{ path: string; data: Uint8Array }>> {
        const names = await adapter.readdir(dirPath);
        const nested = await Promise.all(names.map(async (name) => {
            const childPath = dirPath === "." ? name : adapter.join(dirPath, name);
            const stat = await adapter.stat(childPath);
            if (stat.kind === "directory") {
                return await this.collectFiles(adapter, childPath);
            }
            return [{
                path: childPath,
                data: await adapter.readFileRaw(childPath),
            }];
        }));
        const files = nested.flat();
        return files.sort((a, b) => a.path.localeCompare(b.path));
    }

    private async clearFilesOnly(adapter: BrowserProjectStorageAdapter, dirPath: string): Promise<void> {
        const names = await adapter.readdir(dirPath);
        for (const name of names) {
            const childPath = dirPath === "." ? name : adapter.join(dirPath, name);
            const stat = await adapter.stat(childPath);
            if (stat.kind === "directory") {
                await this.clearFilesOnly(adapter, childPath);
            } else {
                await adapter.unlink(childPath);
            }
        }
    }

    private createState(
        fileCount: number,
        directoryCount: number,
        totalBytes: number,
        writeCount: number,
        projectFileExists = false,
        workspaceState?: BrowserProjectStorageState["workspaceState"],
    ): BrowserProjectStorageState {
        return {
            kind: this.kind,
            status: this.status,
            workspaceName: this.workspaceName,
            fairyPath: this.fairyPath,
            available: this.status === "ready" && Boolean(this.adapter),
            projectFileExists,
            workspaceState: workspaceState || (projectFileExists ? "project_file_present" : fileCount > 0 ? "unknown" : "empty"),
            fileCount,
            directoryCount,
            totalBytes,
            writeCount,
            error: this.error || undefined,
        };
    }
}

class BoundedFileBytesCache {
    private readonly entries = new Map<string, Uint8Array>();
    private readonly unverifiedWrittenPaths = new Set<string>();
    private totalBytes = 0;

    getForRead(path: string): Uint8Array | undefined {
        if (this.unverifiedWrittenPaths.has(path)) return undefined;
        const existing = this.entries.get(path);
        if (existing === undefined) return undefined;
        this.entries.delete(path);
        this.entries.set(path, existing);
        return existing;
    }

    getForWriteCompare(path: string): Uint8Array | undefined {
        return this.entries.get(path);
    }

    hasVerifiedFile(path: string): boolean {
        return this.entries.has(path) && !this.unverifiedWrittenPaths.has(path);
    }

    getByteLength(path: string): number | undefined {
        return this.entries.get(path)?.byteLength;
    }

    setVerified(path: string, data: Uint8Array): void {
        this.unverifiedWrittenPaths.delete(path);
        this.store(path, data);
    }

    setWritten(path: string, data: Uint8Array): void {
        this.unverifiedWrittenPaths.add(path);
        this.store(path, data);
    }

    delete(path: string): void {
        this.unverifiedWrittenPaths.delete(path);
        const existing = this.entries.get(path);
        if (existing !== undefined) {
            this.totalBytes -= existing.byteLength;
            this.entries.delete(path);
        }
    }

    deleteSubtree(dirPath: string): void {
        const prefix = dirPath === "." ? "" : `${dirPath}/`;
        for (const key of [...this.entries.keys()]) {
            if (dirPath === "." || key === dirPath || key.startsWith(prefix)) {
                this.delete(key);
            }
        }
        for (const key of [...this.unverifiedWrittenPaths]) {
            if (dirPath === "." || key === dirPath || key.startsWith(prefix)) {
                this.unverifiedWrittenPaths.delete(key);
            }
        }
    }

    clear(): void {
        this.entries.clear();
        this.unverifiedWrittenPaths.clear();
        this.totalBytes = 0;
    }

    private store(path: string, data: Uint8Array): void {
        const existing = this.entries.get(path);
        if (existing !== undefined) {
            this.totalBytes -= existing.byteLength;
            this.entries.delete(path);
        }
        if (data.byteLength > MAX_SINGLE_CACHED_FILE_BYTES) return;
        const copy = data.slice();
        this.entries.set(path, copy);
        this.totalBytes += copy.byteLength;
        while (this.totalBytes > MAX_FILE_BYTES_CACHE_BYTES && this.entries.size > 1) {
            const oldestKey = this.entries.keys().next().value;
            if (oldestKey === undefined) break;
            const oldest = this.entries.get(oldestKey);
            this.entries.delete(oldestKey);
            if (oldest !== undefined) this.totalBytes -= oldest.byteLength;
        }
    }
}

class IndexedDbBrowserStorageAdapter implements BrowserProjectStorageAdapter {
    private writeCount = 0;
    private mutationVersion = 0;
    private readonly fileCache = new BoundedFileBytesCache();

    private constructor(
        private readonly db: IDBDatabase,
        private readonly workspaceName: string,
    ) {}

    static open(workspaceName: string): Promise<IndexedDbBrowserStorageAdapter> {
        if (typeof indexedDB === "undefined") {
            return Promise.reject(new Error("IndexedDB is not available in this browser context."));
        }

        return new Promise((resolve, reject) => {
            const request = indexedDB.open(`${workspaceName}-db`, 1);
            request.onupgradeneeded = () => {
                const db = request.result;
                if (!db.objectStoreNames.contains("files")) {
                    db.createObjectStore("files", { keyPath: "path" });
                }
                if (!db.objectStoreNames.contains("directories")) {
                    db.createObjectStore("directories", { keyPath: "path" });
                }
            };
            request.onerror = () => reject(request.error || new Error("Failed to open IndexedDB workspace."));
            request.onsuccess = () => {
                const adapter = new IndexedDbBrowserStorageAdapter(request.result, workspaceName);
                void adapter.mkdir(".", { recursive: true }).then(
                    () => resolve(adapter),
                    (error) => {
                        adapter.dispose();
                        reject(error);
                    },
                );
            };
        });
    }

    dispose(): void {
        this.fileCache.clear();
        this.db.close();
    }

    async readFile(filePath: string): Promise<string> {
        return TEXT_DECODER.decode(await this.readFileBytesInternal(filePath));
    }

    async readFileRaw(filePath: string): Promise<Uint8Array> {
        return (await this.readFileBytesInternal(filePath)).slice();
    }

    async writeFile(filePath: string, content: string): Promise<void> {
        await this.writeFileRaw(filePath, TEXT_ENCODER.encode(content));
    }

    async writeFileRaw(filePath: string, data: Uint8Array): Promise<void> {
        const path = normalizeStoragePath(filePath);
        const cached = this.fileCache.getForWriteCompare(path);
        if (cached !== undefined && bytesEqual(cached, data)) {
            return;
        }
        if (path === "." || await this.getRecord("directories", path)) {
            throw createPathError("EISDIR", `Cannot write file over directory: ${path}`);
        }
        try {
            await this.mkdir(dirnameStoragePath(path), { recursive: true });
            await this.putRecord("files", {
                path,
                data: copyArrayBuffer(data),
                updatedAt: Date.now(),
            });
        } catch (error) {
            this.fileCache.delete(path);
            throw error;
        }
        this.fileCache.setWritten(path, data);
        this.writeCount += 1;
        this.mutationVersion += 1;
    }

    async mkdir(dirPath: string, _options: { recursive?: boolean } = {}): Promise<void> {
        const path = normalizeStoragePath(dirPath);
        const parts = path === "." ? [] : path.split("/");
        let cursor = ".";
        await this.putRecord("directories", { path: cursor, updatedAt: Date.now() });
        for (const part of parts) {
            cursor = cursor === "." ? part : `${cursor}/${part}`;
            if (await this.getRecord("files", cursor)) {
                throw createPathError("ENOTDIR", `Cannot create directory over file: ${cursor}`);
            }
            await this.putRecord("directories", { path: cursor, updatedAt: Date.now() });
        }
        this.mutationVersion += 1;
    }

    async readdir(dirPath: string): Promise<string[]> {
        const path = normalizeStoragePath(dirPath);
        if (await this.getRecord("files", path)) throw createPathError("ENOTDIR", `Not a directory: ${path}`);
        if (!(await this.getRecord("directories", path))) throw createPathError("ENOENT", `Directory not found: ${path}`);
        const prefix = path === "." ? "" : `${path}/`;
        const names = new Set<string>();
        const [directoryPaths, filePaths] = await Promise.all([
            this.getAllPaths("directories"),
            this.getAllPaths("files"),
        ]);

        for (const directoryPath of directoryPaths) {
            if (directoryPath === path || !directoryPath.startsWith(prefix)) continue;
            const rest = directoryPath.slice(prefix.length);
            if (rest) names.add(rest.split("/")[0]);
        }
        for (const filePathEntry of filePaths) {
            if (!filePathEntry.startsWith(prefix)) continue;
            const rest = filePathEntry.slice(prefix.length);
            if (rest) names.add(rest.split("/")[0]);
        }
        return Array.from(names).sort();
    }

    async exists(filePath: string): Promise<boolean> {
        const path = normalizeStoragePath(filePath);
        if (this.fileCache.hasVerifiedFile(path)) return true;
        return Boolean(await this.getRecord("files", path) || await this.getRecord("directories", path));
    }

    async stat(filePath: string): Promise<BrowserStorageStatLike> {
        const path = normalizeStoragePath(filePath);
        if (this.fileCache.hasVerifiedFile(path)) return { kind: "file" };
        if (await this.getRecord("files", path)) return { kind: "file" };
        if (await this.getRecord("directories", path)) return { kind: "directory" };
        throw createPathError("ENOENT", `Path not found: ${path}`);
    }

    acquireSessionLock(lockPath: string): Promise<BrowserSessionLock> {
        return acquireWorkspaceWebSessionLock("indexeddb", this.workspaceName, lockPath);
    }

    async unlink(filePath: string): Promise<void> {
        const path = normalizeStoragePath(filePath);
        await this.deleteRecord("files", path);
        this.fileCache.delete(path);
        this.mutationVersion += 1;
    }

    async rmdir(dirPath: string): Promise<void> {
        const path = normalizeStoragePath(dirPath);
        if (path === ".") throw createPathError("EBUSY", "Cannot remove the storage root.");
        if (!await this.getRecord("directories", path)) {
            throw createPathError("ENOENT", `Directory not found: ${path}`);
        }
        const prefix = `${path}/`;
        const [directoryPaths, filePaths] = await Promise.all([
            this.getAllPaths("directories"),
            this.getAllPaths("files"),
        ]);
        if (directoryPaths.some((directoryPath) => directoryPath.startsWith(prefix))
            || filePaths.some((filePathEntry) => filePathEntry.startsWith(prefix))) {
            throw createPathError("ENOTEMPTY", `Directory is not empty: ${path}`);
        }
        await this.deleteRecord("directories", path);
        this.fileCache.deleteSubtree(path);
        this.writeCount += 1;
        this.mutationVersion += 1;
    }

    async clear(): Promise<void> {
        await Promise.all([
            this.clearStore("files"),
            this.clearStore("directories"),
        ]);
        this.fileCache.clear();
        this.writeCount += 1;
        this.mutationVersion += 1;
        await this.mkdir(".", { recursive: true });
    }

    async getSummaryStats(fairyPath: string): Promise<BrowserStorageSummaryStats> {
        const targetFairyPath = normalizeStoragePath(fairyPath);
        const [directories, files] = await Promise.all([
            this.getAllPaths("directories"),
            this.getAllRecords<IndexedDbFileRecord>("files"),
        ]);
        let totalBytes = 0;
        let projectFileExists = false;
        for (const file of files) {
            totalBytes += file.data.byteLength;
            if (file.path === targetFairyPath) projectFileExists = true;
        }
        if (!projectFileExists && directories.includes(targetFairyPath)) {
            projectFileExists = true;
        }
        return {
            fileCount: files.length,
            directoryCount: directories.length,
            totalBytes,
            projectFileExists,
        };
    }

    join(...paths: string[]): string {
        return joinStoragePath(...paths);
    }

    dirname(filePath: string): string {
        return dirnameStoragePath(filePath);
    }

    resolve(...paths: string[]): string {
        return joinStoragePath(...paths);
    }

    getWriteCount(): number {
        return this.writeCount;
    }

    getMutationVersion(): number {
        return this.mutationVersion;
    }

    private async readFileBytesInternal(filePath: string): Promise<Uint8Array> {
        const path = normalizeStoragePath(filePath);
        const cached = this.fileCache.getForRead(path);
        if (cached !== undefined) return cached;
        const record = await this.getRecord<IndexedDbFileRecord>("files", path);
        if (!record) {
            this.fileCache.delete(path);
            throw createPathError("ENOENT", `File not found: ${path}`);
        }
        const bytes = new Uint8Array(record.data);
        this.fileCache.setVerified(path, bytes);
        return bytes;
    }

    private transaction(storeName: string, mode: IDBTransactionMode): IDBObjectStore {
        return this.db.transaction(storeName, mode).objectStore(storeName);
    }

    private getRecord<T>(storeName: string, key: string): Promise<T | undefined> {
        return new Promise((resolve, reject) => {
            const request = this.transaction(storeName, "readonly").get(key);
            request.onerror = () => reject(request.error || new Error(`IndexedDB get failed: ${key}`));
            request.onsuccess = () => resolve(request.result as T | undefined);
        });
    }

    private getAllRecords<T>(storeName: string): Promise<T[]> {
        return new Promise((resolve, reject) => {
            const request = this.transaction(storeName, "readonly").getAll();
            request.onerror = () => reject(request.error || new Error(`IndexedDB getAll failed: ${storeName}`));
            request.onsuccess = () => resolve(request.result as T[]);
        });
    }

    private getAllPaths(storeName: string): Promise<string[]> {
        const store = this.transaction(storeName, "readonly") as IDBObjectStore & {
            getAllKeys?: () => IDBRequest<IDBValidKey[]>;
        };
        if (typeof store.getAllKeys === "function") {
            return new Promise((resolve, reject) => {
                const request = store.getAllKeys!();
                request.onerror = () => reject(request.error || new Error(`IndexedDB getAllKeys failed: ${storeName}`));
                request.onsuccess = () => resolve(request.result.map((key) => String(key)));
            });
        }
        return this.getAllRecords<{ path: string }>(storeName).then((records) => records.map((record) => record.path));
    }

    private runWriteTransaction(
        storeName: string,
        label: string,
        operation: (store: IDBObjectStore) => IDBRequest,
    ): Promise<void> {
        return new Promise((resolve, reject) => {
            const tx = this.db.transaction(storeName, "readwrite");
            let requestError: DOMException | null = null;
            const request = operation(tx.objectStore(storeName));
            request.onerror = () => {
                requestError = request.error;
            };
            tx.oncomplete = () => resolve();
            tx.onabort = () => reject(requestError || tx.error || new Error(`IndexedDB ${label} aborted: ${storeName}`));
            tx.onerror = () => reject(requestError || tx.error || new Error(`IndexedDB ${label} failed: ${storeName}`));
        });
    }

    private putRecord(storeName: string, value: unknown): Promise<void> {
        return this.runWriteTransaction(storeName, "put", (store) => store.put(value));
    }

    private deleteRecord(storeName: string, key: string): Promise<void> {
        return this.runWriteTransaction(storeName, `delete(${key})`, (store) => store.delete(key));
    }

    private clearStore(storeName: string): Promise<void> {
        return this.runWriteTransaction(storeName, "clear", (store) => store.clear());
    }
}

class OpfsBrowserStorageAdapter implements BrowserProjectStorageAdapter {
    private writeCount = 0;
    private mutationVersion = 0;
    private readonly dirCache = new Map<string, FileSystemDirectoryHandle>();
    private readonly fileCache = new BoundedFileBytesCache();

    constructor(
        private readonly root: FileSystemDirectoryHandle,
        private readonly workspaceName: string,
    ) {
        this.dirCache.set(".", root);
    }

    dispose(): void {
        this.dirCache.clear();
        this.dirCache.set(".", this.root);
        this.fileCache.clear();
    }

    async readFile(filePath: string): Promise<string> {
        return TEXT_DECODER.decode(await this.readFileBytesInternal(filePath));
    }

    async readFileRaw(filePath: string): Promise<Uint8Array> {
        return (await this.readFileBytesInternal(filePath)).slice();
    }

    async writeFile(filePath: string, content: string): Promise<void> {
        await this.writeFileRaw(filePath, TEXT_ENCODER.encode(content));
    }

    async writeFileRaw(filePath: string, data: Uint8Array): Promise<void> {
        const path = normalizeStoragePath(filePath);
        const cached = this.fileCache.getForWriteCompare(path);
        if (cached !== undefined && bytesEqual(cached, data)) {
            return;
        }
        const directory = await this.getDirectory(dirnameStoragePath(path), true);
        const file = await directory.getFileHandle(basenameStoragePath(path), { create: true });
        const writable = await file.createWritable();
        try {
            await writable.write(copyArrayBuffer(data));
            await writable.close();
        } catch (error) {
            this.fileCache.delete(path);
            try {
                await writable.abort();
            } catch {
                // Preserve the primary write error if aborting an errored stream also fails.
            }
            throw error;
        }
        this.fileCache.setWritten(path, data);
        this.writeCount += 1;
        this.mutationVersion += 1;
    }

    async mkdir(dirPath: string, _options: { recursive?: boolean } = {}): Promise<void> {
        const path = normalizeStoragePath(dirPath);
        if (this.dirCache.has(path)) return;
        await this.getDirectory(path, true);
        this.mutationVersion += 1;
    }

    async readdir(dirPath: string): Promise<string[]> {
        const directory = await this.getDirectory(dirPath, false);
        const keys = (directory as unknown as { keys(): { next(): Promise<{ done?: boolean; value: string }> } }).keys();
        const names: string[] = [];
        while (true) {
            const next = await keys.next();
            if (next.done) break;
            names.push(next.value);
        }
        return names.sort();
    }

    async exists(filePath: string): Promise<boolean> {
        try {
            await this.stat(filePath);
            return true;
        } catch {
            return false;
        }
    }

    async stat(filePath: string): Promise<BrowserStorageStatLike> {
        const path = normalizeStoragePath(filePath);
        if (path === "." || this.dirCache.has(path)) return { kind: "directory" };
        if (this.fileCache.hasVerifiedFile(path)) return { kind: "file" };
        const parent = await this.getDirectory(dirnameStoragePath(path), false);
        const name = basenameStoragePath(path);
        try {
            await parent.getFileHandle(name);
            return { kind: "file" };
        } catch {
            const childDir = await parent.getDirectoryHandle(name);
            this.dirCache.set(path, childDir);
            return { kind: "directory" };
        }
    }

    acquireSessionLock(lockPath: string): Promise<BrowserSessionLock> {
        return acquireWorkspaceWebSessionLock("opfs", this.workspaceName, lockPath);
    }

    async unlink(filePath: string): Promise<void> {
        const path = normalizeStoragePath(filePath);
        const parent = await this.getDirectory(dirnameStoragePath(path), false);
        await parent.removeEntry(basenameStoragePath(path));
        this.fileCache.delete(path);
        this.mutationVersion += 1;
    }

    async rmdir(dirPath: string): Promise<void> {
        const path = normalizeStoragePath(dirPath);
        if (path === ".") throw createPathError("EBUSY", "Cannot remove the storage root.");
        const parent = await this.getDirectory(dirnameStoragePath(path), false);
        await parent.removeEntry(basenameStoragePath(path));
        this.evictDirCacheSubtree(path);
        this.fileCache.deleteSubtree(path);
        this.writeCount += 1;
        this.mutationVersion += 1;
    }

    async clear(): Promise<void> {
        const names = await this.readdir(".");
        const removableRoot = this.root as unknown as {
            removeEntry(name: string, options?: { recursive?: boolean }): Promise<void>;
        };
        for (const name of names) {
            await removableRoot.removeEntry(name, { recursive: true });
        }
        this.dirCache.clear();
        this.dirCache.set(".", this.root);
        this.fileCache.clear();
        this.writeCount += 1;
        this.mutationVersion += 1;
    }

    async getSummaryStats(fairyPath: string): Promise<BrowserStorageSummaryStats> {
        const targetFairyPath = normalizeStoragePath(fairyPath);
        let fileCount = 0;
        let directoryCount = 0;
        let totalBytes = 0;
        let projectFileExists = false;

        const visitDir = async (dirPath: string, directory: FileSystemDirectoryHandle): Promise<void> => {
            directoryCount += 1;
            const iterable = directory as unknown as {
                entries?: () => AsyncIterableIterator<[string, FileSystemHandle]>;
                keys?: () => { next(): Promise<{ done?: boolean; value: string }> };
            };
            if (typeof iterable.entries === "function") {
                const tasks: Array<Promise<void>> = [];
                for await (const [name, handle] of iterable.entries()) {
                    const childPath = dirPath === "." ? name : joinStoragePath(dirPath, name);
                    if (handle.kind === "directory") {
                        const childDir = handle as FileSystemDirectoryHandle;
                        this.dirCache.set(childPath, childDir);
                        tasks.push(visitDir(childPath, childDir));
                    } else {
                        fileCount += 1;
                        if (childPath === targetFairyPath) projectFileExists = true;
                        const cachedLength = this.fileCache.getByteLength(childPath);
                        if (cachedLength !== undefined) {
                            totalBytes += cachedLength;
                        } else {
                            tasks.push(
                                (handle as FileSystemFileHandle).getFile().then((file) => {
                                    totalBytes += file.size;
                                }),
                            );
                        }
                    }
                }
                if (tasks.length > 0) await Promise.all(tasks);
                return;
            }
            if (typeof iterable.keys === "function") {
                const names = await this.readdir(dirPath);
                for (const name of names) {
                    const childPath = dirPath === "." ? name : joinStoragePath(dirPath, name);
                    const stat = await this.stat(childPath);
                    if (stat.kind === "directory") {
                        await visitDir(childPath, await this.getDirectory(childPath, false));
                    } else {
                        fileCount += 1;
                        if (childPath === targetFairyPath) projectFileExists = true;
                        const cachedLength = this.fileCache.getByteLength(childPath);
                        if (cachedLength !== undefined) {
                            totalBytes += cachedLength;
                        } else {
                            totalBytes += (await this.getFile(childPath)).size;
                        }
                    }
                }
            }
        };

        await visitDir(".", this.root);
        return { fileCount, directoryCount, totalBytes, projectFileExists };
    }

    join(...paths: string[]): string {
        return joinStoragePath(...paths);
    }

    dirname(filePath: string): string {
        return dirnameStoragePath(filePath);
    }

    resolve(...paths: string[]): string {
        return joinStoragePath(...paths);
    }

    getWriteCount(): number {
        return this.writeCount;
    }

    getMutationVersion(): number {
        return this.mutationVersion;
    }

    private async readFileBytesInternal(filePath: string): Promise<Uint8Array> {
        const path = normalizeStoragePath(filePath);
        const cached = this.fileCache.getForRead(path);
        if (cached !== undefined) return cached;
        const buffer = await (await this.getFile(path)).arrayBuffer();
        const bytes = new Uint8Array(buffer);
        this.fileCache.setVerified(path, bytes);
        return bytes;
    }

    private async getFile(filePath: string): Promise<File> {
        const path = normalizeStoragePath(filePath);
        const dirPath = dirnameStoragePath(path);
        try {
            const directory = await this.getDirectory(dirPath, false);
            return await (await directory.getFileHandle(basenameStoragePath(path))).getFile();
        } catch (error) {
            this.fileCache.delete(path);
            if (isNotFoundError(error) && dirPath !== ".") {
                this.evictDirCacheSubtree(dirPath);
            }
            const message = error instanceof Error ? error.message : String(error);
            throw new Error(`OPFS read failed for ${path}: ${message}`);
        }
    }

    private async getDirectory(dirPath: string, create: boolean): Promise<FileSystemDirectoryHandle> {
        const path = normalizeStoragePath(dirPath);
        const cached = this.dirCache.get(path);
        if (cached) return cached;

        const parts = path.split("/");
        let current = this.root;
        let startIndex = 0;
        let prefix = "";
        for (let index = parts.length - 1; index >= 1; index -= 1) {
            const ancestor = parts.slice(0, index).join("/");
            const ancestorHandle = this.dirCache.get(ancestor);
            if (ancestorHandle) {
                current = ancestorHandle;
                prefix = ancestor;
                startIndex = index;
                break;
            }
        }

        for (let index = startIndex; index < parts.length; index += 1) {
            const part = parts[index];
            try {
                current = await current.getDirectoryHandle(part, { create });
            } catch (error) {
                if (isNotFoundError(error) && prefix) {
                    this.evictDirCacheSubtree(prefix);
                }
                throw error;
            }
            prefix = prefix ? `${prefix}/${part}` : part;
            this.dirCache.set(prefix, current);
        }
        return current;
    }

    private evictDirCacheSubtree(dirPath: string): void {
        if (dirPath === ".") return;
        const prefix = `${dirPath}/`;
        for (const key of [...this.dirCache.keys()]) {
            if (key === dirPath || key.startsWith(prefix)) {
                this.dirCache.delete(key);
            }
        }
    }
}

export function createWorkspaceSessionLockName(
    storageKind: BrowserProjectStorageKind,
    workspaceName: string,
    lockPath: string,
): string {
    const normalizedLockPath = normalizeStoragePath(lockPath);
    return `@openfairygui/backend:${storageKind}://${workspaceName}/${normalizedLockPath}`;
}

function getWebLockManager(): LockManager | null {
    if (typeof navigator === "undefined") return null;
    const lockManager = (navigator as Navigator & { locks?: LockManager }).locks;
    return lockManager && typeof lockManager.request === "function" ? lockManager : null;
}

function acquireWorkspaceWebSessionLock(
    storageKind: BrowserProjectStorageKind,
    workspaceName: string,
    lockPath: string,
): Promise<BrowserSessionLock> {
    const lockManager = getWebLockManager();
    if (!lockManager) {
        return Promise.reject(createPathError(
            "ENOTSUP",
            "Browser openSession requires Web Locks or BackendAsyncStorageAdapter.acquireSessionLock().",
        ));
    }
    const lockName = createWorkspaceSessionLockName(storageKind, workspaceName, lockPath);
    return new Promise((resolve, reject) => {
        let releasePlatformLock = (): void => undefined;
        const held = new Promise<void>((release) => {
            releasePlatformLock = release;
        });
        void lockManager
            .request(lockName, { mode: "exclusive", ifAvailable: true }, async (lock) => {
                if (!lock) {
                    reject(createPathError("EEXIST", `Browser session lock is already held: ${lockName}`));
                    return;
                }
                let released = false;
                resolve({
                    writeMetadata(): Promise<void> {
                        return Promise.resolve();
                    },
                    release(): Promise<void> {
                        if (!released) {
                            released = true;
                            releasePlatformLock();
                        }
                        return Promise.resolve();
                    },
                });
                await held;
            })
            .catch(reject);
    });
}

function normalizeStoragePath(value: string): string {
    const normalized = String(value || ".").replace(/\\/g, "/").replace(/\/+/g, "/");
    const segments: string[] = [];
    for (const segment of normalized.split("/")) {
        if (!segment || segment === ".") continue;
        if (segment === "..") {
            if (segments.length > 0) segments.pop();
            continue;
        }
        segments.push(segment);
    }
    return segments.join("/") || ".";
}

function joinStoragePath(...paths: string[]): string {
    return normalizeStoragePath(paths.filter((part) => part && part !== ".").join("/"));
}

function dirnameStoragePath(filePath: string): string {
    const path = normalizeStoragePath(filePath);
    if (path === ".") return ".";
    const parts = path.split("/");
    parts.pop();
    return parts.join("/") || ".";
}

function basenameStoragePath(filePath: string): string {
    const path = normalizeStoragePath(filePath);
    if (path === ".") return ".";
    const parts = path.split("/");
    return parts[parts.length - 1];
}

function createPathError(code: string, message: string): Error & { code: string } {
    const error = new Error(message) as Error & { code: string };
    error.code = code;
    return error;
}

function copyArrayBuffer(data: Uint8Array): ArrayBuffer {
    const copy = new Uint8Array(data.byteLength);
    copy.set(data);
    return copy.buffer;
}

function bytesEqual(left: Uint8Array, right: Uint8Array): boolean {
    if (left.byteLength !== right.byteLength) return false;
    for (let index = 0; index < left.byteLength; index += 1) {
        if (left[index] !== right[index]) return false;
    }
    return true;
}

function isNotFoundError(error: unknown): boolean {
    if (!error || typeof error !== "object") return false;
    const candidate = error as { name?: unknown; code?: unknown };
    return candidate.name === "NotFoundError" || candidate.code === "ENOENT";
}

function bytesToBase64(bytes: Uint8Array): string {
    let binary = "";
    const chunkSize = 0x8000;
    for (let offset = 0; offset < bytes.byteLength; offset += chunkSize) {
        const chunk = bytes.subarray(offset, offset + chunkSize);
        binary += String.fromCharCode(...Array.from(chunk));
    }
    return btoa(binary);
}

export async function createStoredZipBlob(files: BrowserWorkspaceFile[]): Promise<Blob> {
    if (files.length > 0xffff) {
        throw new Error("ZIP export supports at most 65535 files.");
    }

    const entries: AsyncZippable = {};
    for (const file of files) {
        const path = normalizeStoragePath(file.path);
        if (path === ".") continue;
        if (TEXT_ENCODER.encode(path).byteLength > 0xffff || file.data.byteLength > 0xffffffff) {
            throw new Error(`ZIP export entry is too large: ${path}`);
        }
        if (entries[path]) throw new Error(`ZIP export contains a duplicate path: ${path}`);
        entries[path] = file.data;
    }

    const archive = await new Promise<Uint8Array>((resolve, reject) => {
        zip(entries, { level: 0, mtime: new Date() }, (error, data) => {
            if (error) reject(error);
            else resolve(data);
        });
    });
    return new Blob([copyArrayBuffer(archive)], { type: "application/zip" });
}

function formatExportTimestamp(date: Date): string {
    return date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}
