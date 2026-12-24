import { Inflate } from "fflate";
import type {
    BrowserWorkspaceFile,
    BrowserWorkspaceImport,
} from "../model/BrowserWorkspace";

interface DirectoryPickerWindow {
    showDirectoryPicker?: (options?: { mode?: "read" | "readwrite" }) => Promise<FileSystemDirectoryHandle>;
}

interface FileSystemDirectoryHandleWithKeys extends FileSystemDirectoryHandle {
    keys(): { next(): Promise<{ done?: boolean; value: string }> };
}

type DirectoryInputElement = HTMLInputElement & {
    webkitdirectory: boolean;
    directory?: boolean;
};

type BrowserDirectoryFile = File & { webkitRelativePath: string };

export interface ProjectImportCandidate {
    source: BrowserWorkspaceImport["source"];
    sourceName: string;
    sourceUrl?: string;
    remoteFormat?: BrowserWorkspaceImport["remoteFormat"];
    projectKey?: string;
    missingExternalPackageIds?: string[];
    manifestPackages?: BrowserWorkspaceImport["manifestPackages"];
    files: BrowserWorkspaceFile[];
    directoryHandle?: FileSystemDirectoryHandle;
}

export interface BrowserProjectImportResult {
    imported: BrowserWorkspaceImport;
    files: BrowserWorkspaceFile[];
    directoryHandle?: FileSystemDirectoryHandle;
}

export class BrowserProjectImport {
    async pickDirectoryProject(): Promise<BrowserProjectImportResult> {
        const picker = (window as unknown as DirectoryPickerWindow).showDirectoryPicker;
        if (typeof picker === "function") {
            let directory: FileSystemDirectoryHandle | null = null;
            try {
                directory = await picker.call(window, { mode: "readwrite" });
            } catch (error) {
                if (isDirectoryPickerCancelled(error)) throw error;
                // The File System Access API can exist yet be unavailable in an
                // embedded/browser-automation context. Keep Folder import usable
                // through the standard directory-input fallback in that case.
            }
            if (directory) {
                const stats = { fileCount: 0, totalBytes: 0 };
                const files = await this.readDirectoryFiles(directory, ".", 0, stats);
                return createProjectImportResult({
                    source: "directory",
                    sourceName: directory.name || "selected-folder",
                    files,
                    directoryHandle: directory,
                });
            }
        }

        return this.pickDirectoryProjectCompat();
    }

    async pickDirectoryProjectCompat(): Promise<BrowserProjectImportResult> {
        const fallback = await pickDirectoryFilesFallback();
        return createProjectImportResult({
            source: "directory",
            sourceName: fallback.sourceName,
            files: fallback.files,
        });
    }

    async pickZipProject(): Promise<BrowserProjectImportResult> {
        const file = await pickZipFile();
        const files = await readZipProjectFiles(file);
        return createProjectImportResult({
            source: "zip",
            sourceName: file.name || "selected-project.zip",
            files,
        });
    }

    private async readDirectoryFiles(
        directory: FileSystemDirectoryHandle,
        dirPath: string,
        depth: number,
        stats: { fileCount: number; totalBytes: number },
    ): Promise<BrowserWorkspaceFile[]> {
        if (depth > FOLDER_MAX_DEPTH) {
            throw new Error(`Folder import exceeds the maximum nesting depth of ${FOLDER_MAX_DEPTH}.`);
        }
        const files: BrowserWorkspaceFile[] = [];
        const names = await readDirectoryHandleNames(directory);
        for (const name of names) {
            if (IGNORED_IMPORT_DIRECTORY_NAMES.has(name) || IGNORED_IMPORT_FILE_NAMES.has(name)) {
                continue;
            }
            const childPath = joinImportPath(dirPath, name);
            let fileHandle: FileSystemFileHandle | null = null;
            try {
                fileHandle = await directory.getFileHandle(name);
            } catch {
                // Continue as directory. File System Access has no stable stat call.
            }
            if (fileHandle) {
                const file = await fileHandle.getFile();
                assertImportFileBudget(childPath, file.size, stats);
                files.push({
                    path: childPath,
                    data: new Uint8Array(await file.arrayBuffer()),
                });
                continue;
            }

            let childDirectory: FileSystemDirectoryHandle | null = null;
            try {
                childDirectory = await directory.getDirectoryHandle(name);
            } catch (error) {
                if (isSkippableDirectoryEntryError(error)) continue;
                throw error;
            }
            files.push(...await this.readDirectoryFiles(childDirectory, childPath, depth + 1, stats));
        }
        return files;
    }
}

export function createProjectImportResult(candidate: ProjectImportCandidate): BrowserProjectImportResult {
    const normalizedFiles = candidate.files
        .map((file) => ({ path: normalizeImportPath(file.path), data: file.data }))
        .filter((file) => file.path !== "." && !file.path.startsWith("__MACOSX/"));
    const fairyPath = findFairyProjectPath(normalizedFiles);
    const projectRoot = dirnameImportPath(fairyPath);
    const importedFiles = normalizedFiles
        .filter((file) => projectRoot === "." || file.path === projectRoot || file.path.startsWith(`${projectRoot}/`))
        .map((file) => ({
            path: projectRoot === "." ? file.path : file.path.slice(projectRoot.length + 1),
            data: file.data,
        }))
        .filter((file) => file.path && file.path !== ".");
    const importedFairyPath = projectRoot === "." ? fairyPath : fairyPath.slice(projectRoot.length + 1);
    const totalBytes = importedFiles.reduce((total, file) => total + file.data.byteLength, 0);

    return {
        files: importedFiles,
        imported: {
            source: candidate.source,
            sourceName: candidate.sourceName,
            ...(candidate.sourceUrl ? { sourceUrl: candidate.sourceUrl } : {}),
            ...(candidate.remoteFormat ? { remoteFormat: candidate.remoteFormat } : {}),
            ...(candidate.projectKey ? { projectKey: candidate.projectKey } : {}),
            ...(candidate.missingExternalPackageIds?.length
                ? { missingExternalPackageIds: [...candidate.missingExternalPackageIds] }
                : {}),
            ...(candidate.manifestPackages?.length
                ? { manifestPackages: candidate.manifestPackages.map((pkg) => ({ ...pkg })) }
                : {}),
            projectRoot,
            fairyPath: importedFairyPath,
            fileCount: importedFiles.length,
            totalBytes,
        },
        directoryHandle: candidate.directoryHandle,
    };
}

const LEGACY_FILE_PICKER_FOCUS_CANCEL_DELAY_MS = 1500;
const IGNORED_IMPORT_DIRECTORY_NAMES = new Set([
    ".git",
    ".svn",
    ".hg",
    ".objs",
    "node_modules",
    "__MACOSX",
]);
const IGNORED_IMPORT_FILE_NAMES = new Set([
    ".DS_Store",
    "Thumbs.db",
    "desktop.ini",
]);
let activeFileInputDisposer: (() => void) | null = null;

export function isIgnoredImportRelativePath(relativePath: string): boolean {
    const normalized = normalizeImportPath(relativePath);
    if (normalized === ".") return false;
    const segments = normalized.split("/");
    const fileName = segments[segments.length - 1];
    if (IGNORED_IMPORT_FILE_NAMES.has(fileName)) return true;
    return segments.some((segment) => IGNORED_IMPORT_DIRECTORY_NAMES.has(segment));
}

function isSkippableDirectoryEntryError(error: unknown): boolean {
    if (!error || typeof error !== "object") return false;
    const name = (error as { name?: unknown }).name;
    return name === "TypeMismatchError" || name === "NotFoundError";
}

async function pickDirectoryFilesFallback(): Promise<{
    sourceName: string;
    files: BrowserWorkspaceFile[];
}> {
    return await new Promise((resolve, reject) => {
        activeFileInputDisposer?.();
        const input = document.createElement("input") as DirectoryInputElement;
        input.type = "file";
        input.multiple = true;
        input.webkitdirectory = true;
        input.directory = true;
        input.style.display = "none";

        let settled = false;
        let blurred = false;
        let focusTimer: number | null = null;
        const supportsNativeCancel = "oncancel" in input;
        const cleanup = (): void => {
            if (activeFileInputDisposer === cancelAsSuperseded) {
                activeFileInputDisposer = null;
            }
            if (focusTimer !== null) {
                window.clearTimeout(focusTimer);
                focusTimer = null;
            }
            input.removeEventListener?.("cancel", onCancel);
            if (!supportsNativeCancel) {
                window.removeEventListener("blur", onBlur);
                window.removeEventListener("focus", onFocus);
            }
            input.remove();
        };
        const rejectCancelled = (): void => {
            if (settled) return;
            settled = true;
            cleanup();
            reject(new Error("Folder import was cancelled."));
        };
        const cancelAsSuperseded = (): void => {
            rejectCancelled();
        };
        const onCancel = (): void => {
            rejectCancelled();
        };
        const onBlur = (): void => {
            blurred = true;
        };
        const onFocus = (): void => {
            if (!blurred) return;
            if (focusTimer !== null) window.clearTimeout(focusTimer);
            focusTimer = window.setTimeout(() => {
                focusTimer = null;
                if (!settled && (!input.files || input.files.length === 0)) {
                    rejectCancelled();
                }
            }, LEGACY_FILE_PICKER_FOCUS_CANCEL_DELAY_MS);
        };

        input.addEventListener?.("cancel", onCancel);
        input.onchange = async () => {
            if (settled) return;
            settled = true;
            try {
                const selected = Array.from(input.files || []) as BrowserDirectoryFile[];
                cleanup();
                if (selected.length === 0) {
                    reject(new Error("Folder import was cancelled."));
                    return;
                }

                const stats = { fileCount: 0, totalBytes: 0 };
                const files: BrowserWorkspaceFile[] = [];
                let firstRelevantPath = "";
                for (const file of selected) {
                    const relativePath = file.webkitRelativePath || file.name;
                    if (isIgnoredImportRelativePath(relativePath)) continue;
                    if (!firstRelevantPath) firstRelevantPath = relativePath;
                    assertImportFileBudget(relativePath, file.size, stats);
                    files.push({
                        path: relativePath,
                        data: new Uint8Array(await file.arrayBuffer()),
                    });
                }
                const firstPath = normalizeImportPath(
                    firstRelevantPath || selected[0].webkitRelativePath || selected[0].name,
                );
                resolve({
                    sourceName: firstPath.split("/")[0] || "selected-folder",
                    files,
                });
            } catch (error) {
                cleanup();
                reject(error);
            }
        };

        document.body.appendChild(input);
        if (!supportsNativeCancel) {
            window.addEventListener("blur", onBlur);
            window.addEventListener("focus", onFocus);
        }
        activeFileInputDisposer = cancelAsSuperseded;
        try {
            input.click();
        } catch (error) {
            settled = true;
            cleanup();
            reject(error);
        }
    });
}

export async function pickBrowserFile(
    accept: string,
    cancelledMessage: string,
    debugName = "",
): Promise<File> {
    return (await pickBrowserFiles(accept, cancelledMessage, debugName, false))[0];
}

export async function pickBrowserFiles(
    accept: string,
    cancelledMessage: string,
    debugName = "",
    multiple = true,
): Promise<File[]> {
    return await new Promise<File[]>((resolve, reject) => {
        activeFileInputDisposer?.();
        const input = document.createElement("input");
        input.type = "file";
        input.accept = accept;
        input.multiple = multiple;
        if (debugName) input.dataset.fairyEditorFilePicker = debugName;
        input.style.display = "none";

        let settled = false;
        let blurred = false;
        let focusTimer: number | null = null;
        const supportsNativeCancel = "oncancel" in input;
        const cleanup = (): void => {
            if (activeFileInputDisposer === cancelAsSuperseded) {
                activeFileInputDisposer = null;
            }
            if (focusTimer !== null) {
                window.clearTimeout(focusTimer);
                focusTimer = null;
            }
            input.removeEventListener?.("cancel", onCancel);
            if (!supportsNativeCancel) {
                window.removeEventListener("blur", onBlur);
                window.removeEventListener("focus", onFocus);
            }
            input.remove();
        };
        const rejectCancelled = (): void => {
            if (settled) return;
            settled = true;
            cleanup();
            reject(new Error(cancelledMessage));
        };
        const cancelAsSuperseded = (): void => {
            rejectCancelled();
        };
        const onCancel = (): void => {
            rejectCancelled();
        };
        const onBlur = (): void => {
            blurred = true;
        };
        const onFocus = (): void => {
            if (!blurred) return;
            if (focusTimer !== null) window.clearTimeout(focusTimer);
            focusTimer = window.setTimeout(() => {
                focusTimer = null;
                if (!settled && (!input.files || input.files.length === 0)) {
                    rejectCancelled();
                }
            }, LEGACY_FILE_PICKER_FOCUS_CANCEL_DELAY_MS);
        };

        input.addEventListener?.("cancel", onCancel);
        input.onchange = () => {
            if (settled) return;
            settled = true;
            const files = input.files ? Array.from(input.files) : [];
            cleanup();
            if (files.length === 0) {
                reject(new Error(cancelledMessage));
                return;
            }
            resolve(files);
        };

        document.body.appendChild(input);
        if (!supportsNativeCancel) {
            window.addEventListener("blur", onBlur);
            window.addEventListener("focus", onFocus);
        }
        activeFileInputDisposer = cancelAsSuperseded;
        try {
            input.click();
        } catch (error) {
            settled = true;
            cleanup();
            reject(error);
        }
    });
}

async function pickZipFile(): Promise<File> {
    return pickBrowserFile(
        ".zip,application/zip,application/x-zip-compressed",
        "ZIP import was cancelled.",
        "zip-project",
    );
}

export async function readZipProjectFiles(file: File): Promise<BrowserWorkspaceFile[]> {
    if (file.size > ZIP_MAX_ARCHIVE_BYTES) {
        throw new Error(`ZIP archive exceeds the ${ZIP_MAX_ARCHIVE_BYTES / 1024 / 1024} MB limit.`);
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    return readZipProjectBytes(bytes);
}

export function readZipProjectBytes(bytes: Uint8Array): BrowserWorkspaceFile[] {
    if (bytes.byteLength > ZIP_MAX_ARCHIVE_BYTES) {
        throw new Error(`ZIP archive exceeds the ${ZIP_MAX_ARCHIVE_BYTES / 1024 / 1024} MB limit.`);
    }
    const entries = readZipEntries(bytes);
    const files: BrowserWorkspaceFile[] = [];
    for (const entry of entries) {
        if (entry.directory || entry.path.startsWith("__MACOSX/")) continue;
        files.push({ path: entry.path, data: extractZipEntry(bytes, entry) });
    }

    if (files.length === 0) {
        throw new Error("ZIP archive does not contain project files.");
    }
    return files.sort((a, b) => a.path.localeCompare(b.path));
}

export const PROJECT_IMPORT_MAX_ARCHIVE_BYTES = 128 * 1024 * 1024;
export const PROJECT_IMPORT_MAX_ENTRY_COUNT = 10_000;
export const PROJECT_IMPORT_MAX_ENTRY_BYTES = 64 * 1024 * 1024;
export const PROJECT_IMPORT_MAX_TOTAL_BYTES = 256 * 1024 * 1024;
const ZIP_MAX_ARCHIVE_BYTES = PROJECT_IMPORT_MAX_ARCHIVE_BYTES;
const ZIP_MAX_ENTRY_COUNT = PROJECT_IMPORT_MAX_ENTRY_COUNT;
const ZIP_MAX_ENTRY_BYTES = PROJECT_IMPORT_MAX_ENTRY_BYTES;
const ZIP_MAX_TOTAL_BYTES = PROJECT_IMPORT_MAX_TOTAL_BYTES;
const ZIP_INFLATE_LARGE_CHUNK_BYTES = 4 * 1024;
const FOLDER_MAX_DEPTH = 32;

function assertImportFileBudget(
    filePath: string,
    fileBytes: number,
    stats: { fileCount: number; totalBytes: number },
): void {
    stats.fileCount += 1;
    if (stats.fileCount > ZIP_MAX_ENTRY_COUNT) {
        throw new Error(`Folder import exceeds the ${ZIP_MAX_ENTRY_COUNT} file limit.`);
    }
    if (fileBytes > ZIP_MAX_ENTRY_BYTES) {
        throw new Error(`Folder import file ${filePath} exceeds the ${ZIP_MAX_ENTRY_BYTES / 1024 / 1024} MB limit.`);
    }
    stats.totalBytes += fileBytes;
    if (stats.totalBytes > ZIP_MAX_TOTAL_BYTES) {
        throw new Error(`Folder import contents exceed the ${ZIP_MAX_TOTAL_BYTES / 1024 / 1024} MB limit.`);
    }
}
const ZIP_CRC_TABLE = Uint32Array.from({ length: 256 }, (_, value) => {
    let crc = value;
    for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
    return crc >>> 0;
});

interface ZipEntry {
    path: string;
    directory: boolean;
    flags: number;
    compression: number;
    crc: number;
    compressedSize: number;
    size: number;
    localHeaderOffset: number;
    centralOffset: number;
}

function readZipEntries(bytes: Uint8Array): ZipEntry[] {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const eocdOffset = findZipEndOfCentralDirectory(view);
    const entryCount = view.getUint16(eocdOffset + 10, true);
    const centralSize = view.getUint32(eocdOffset + 12, true);
    const centralOffset = view.getUint32(eocdOffset + 16, true);
    if (entryCount === 0xffff || centralSize === 0xffffffff || centralOffset === 0xffffffff) {
        throw new Error("ZIP64 archives are not supported.");
    }
    if (entryCount > ZIP_MAX_ENTRY_COUNT) throw new Error(`ZIP archive exceeds the ${ZIP_MAX_ENTRY_COUNT} entry limit.`);
    if (centralOffset + centralSize > eocdOffset) throw new Error("ZIP central directory is out of bounds.");

    const entries: ZipEntry[] = [];
    const paths = new Set<string>();
    let offset = centralOffset;
    let totalSize = 0;
    for (let index = 0; index < entryCount; index += 1) {
        if (offset + 46 > bytes.byteLength || view.getUint32(offset, true) !== 0x02014b50) {
            throw new Error("ZIP central directory entry is invalid.");
        }
        const flags = view.getUint16(offset + 8, true);
        const compression = view.getUint16(offset + 10, true);
        const crc = view.getUint32(offset + 16, true);
        const compressedSize = view.getUint32(offset + 20, true);
        const size = view.getUint32(offset + 24, true);
        const nameLength = view.getUint16(offset + 28, true);
        const extraLength = view.getUint16(offset + 30, true);
        const commentLength = view.getUint16(offset + 32, true);
        const localHeaderOffset = view.getUint32(offset + 42, true);
        const entryEnd = offset + 46 + nameLength + extraLength + commentLength;
        if (entryEnd > bytes.byteLength) throw new Error("ZIP central directory entry is truncated.");
        if ((flags & 1) !== 0) throw new Error("Encrypted ZIP entries are not supported.");
        if (compression !== 0 && compression !== 8) throw new Error(`ZIP compression method ${compression} is not supported.`);
        if (size > ZIP_MAX_ENTRY_BYTES) throw new Error(`ZIP entry exceeds the ${ZIP_MAX_ENTRY_BYTES / 1024 / 1024} MB limit.`);
        if (compression === 0 && compressedSize !== size) {
            throw new Error("ZIP stored entry compressed size does not match declared size.");
        }
        totalSize += size;
        if (totalSize > ZIP_MAX_TOTAL_BYTES) throw new Error(`ZIP contents exceed the ${ZIP_MAX_TOTAL_BYTES / 1024 / 1024} MB limit.`);

        const nameBytes = bytes.subarray(offset + 46, offset + 46 + nameLength);
        const extraBytes = bytes.subarray(offset + 46 + nameLength, offset + 46 + nameLength + extraLength);
        const rawName = decodeZipEntryName(nameBytes, extraBytes, (flags & 0x0800) !== 0);
        const normalized = normalizeZipEntryPath(rawName);
        const duplicateKey = normalized.path.replace(/\/$/, "");
        if (paths.has(duplicateKey)) throw new Error(`ZIP archive contains a duplicate path: ${duplicateKey}`);
        paths.add(duplicateKey);
        entries.push({
            path: normalized.path,
            directory: normalized.directory,
            flags,
            compression,
            crc,
            compressedSize,
            size,
            localHeaderOffset,
            centralOffset,
        });
        offset = entryEnd;
    }
    if (offset !== centralOffset + centralSize) throw new Error("ZIP central directory size does not match its entries.");
    return entries;
}

function findZipEndOfCentralDirectory(view: DataView): number {
    const minimum = Math.max(0, view.byteLength - 22 - 0xffff);
    for (let offset = view.byteLength - 22; offset >= minimum; offset -= 1) {
        if (view.getUint32(offset, true) !== 0x06054b50) continue;
        const commentLength = view.getUint16(offset + 20, true);
        if (offset + 22 + commentLength !== view.byteLength) continue;
        if (view.getUint16(offset + 4, true) !== 0 || view.getUint16(offset + 6, true) !== 0) {
            throw new Error("Multi-disk ZIP archives are not supported.");
        }
        if (view.getUint16(offset + 8, true) !== view.getUint16(offset + 10, true)) {
            throw new Error("ZIP central directory entry count is inconsistent.");
        }
        return offset;
    }
    throw new Error("ZIP end-of-central-directory record was not found.");
}

function decodeZipEntryName(nameBytes: Uint8Array, extraBytes: Uint8Array, utf8: boolean): string {
    for (let offset = 0; offset + 4 <= extraBytes.byteLength;) {
        const view = new DataView(extraBytes.buffer, extraBytes.byteOffset + offset, extraBytes.byteLength - offset);
        const id = view.getUint16(0, true);
        const size = view.getUint16(2, true);
        if (offset + 4 + size > extraBytes.byteLength) throw new Error("ZIP extra field is truncated.");
        if (id === 0x7075 && size >= 5 && extraBytes[offset + 4] === 1) {
            const expectedCrc = view.getUint32(5, true);
            if (expectedCrc === crc32(nameBytes)) {
                return new TextDecoder("utf-8", { fatal: true }).decode(extraBytes.subarray(offset + 9, offset + 4 + size));
            }
        }
        offset += 4 + size;
    }
    return new TextDecoder(utf8 ? "utf-8" : "gbk", { fatal: true }).decode(nameBytes);
}

function normalizeZipEntryPath(value: string): { path: string; directory: boolean } {
    if (!value || value.includes("\0") || /^[\\/]/.test(value) || /^[A-Za-z]:/.test(value)) {
        throw new Error(`ZIP archive contains an invalid absolute path: ${value || "(empty)"}`);
    }
    const normalized = value.replace(/\\/g, "/");
    const directory = normalized.endsWith("/");
    const segments = normalized.split("/");
    if (directory) segments.pop();
    if (segments.length === 0 || segments.some((segment) => !segment || segment === "." || segment === "..")) {
        throw new Error(`ZIP archive contains an unsafe path: ${value}`);
    }
    return { path: `${segments.join("/")}${directory ? "/" : ""}`, directory };
}

function extractZipEntry(bytes: Uint8Array, entry: ZipEntry): Uint8Array {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const offset = entry.localHeaderOffset;
    if (offset + 30 > bytes.byteLength || view.getUint32(offset, true) !== 0x04034b50) {
        throw new Error(`ZIP local header is invalid for ${entry.path}.`);
    }
    const nameLength = view.getUint16(offset + 26, true);
    const extraLength = view.getUint16(offset + 28, true);
    const dataOffset = offset + 30 + nameLength + extraLength;
    if (dataOffset + entry.compressedSize > entry.centralOffset || dataOffset + entry.compressedSize > bytes.byteLength) {
        throw new Error(`ZIP entry data is truncated for ${entry.path}.`);
    }
    const compressed = bytes.subarray(dataOffset, dataOffset + entry.compressedSize);
    const data = entry.compression === 0
        ? new Uint8Array(compressed)
        : inflateZipEntry(compressed, entry);
    if (data.byteLength !== entry.size || crc32(data) !== entry.crc) {
        throw new Error(`ZIP entry integrity check failed for ${entry.path}.`);
    }
    return data;
}

function inflateZipEntry(compressed: Uint8Array, entry: ZipEntry): Uint8Array {
    const chunks: Uint8Array[] = [];
    let size = 0;
    const inflater = new Inflate((chunk) => {
        size += chunk.byteLength;
        if (size > entry.size) {
            throw new Error(`ZIP entry inflated size exceeds its declared size for ${entry.path}.`);
        }
        chunks.push(chunk);
    });
    const chunkSize = entry.size <= 1024 * 1024 ? 1024 : ZIP_INFLATE_LARGE_CHUNK_BYTES;
    if (compressed.byteLength === 0) {
        inflater.push(compressed, true);
    } else {
        for (let offset = 0; offset < compressed.byteLength; offset += chunkSize) {
            inflater.push(compressed.subarray(offset, offset + chunkSize), offset + chunkSize >= compressed.byteLength);
        }
    }
    if (size !== entry.size) {
        throw new Error(`ZIP entry inflated size does not match its declared size for ${entry.path}.`);
    }
    const data = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
        data.set(chunk, offset);
        offset += chunk.byteLength;
    }
    return data;
}

function crc32(bytes: Uint8Array): number {
    let crc = 0xffffffff;
    for (const byte of bytes) crc = (crc >>> 8) ^ ZIP_CRC_TABLE[(crc ^ byte) & 0xff];
    return (crc ^ 0xffffffff) >>> 0;
}

async function readDirectoryHandleNames(directory: FileSystemDirectoryHandle): Promise<string[]> {
    const names: string[] = [];
    const keys = (directory as FileSystemDirectoryHandleWithKeys).keys();
    while (true) {
        const next = await keys.next();
        if (next.done) break;
        names.push(next.value);
    }
    return names.sort();
}

function findFairyProjectPath(files: BrowserWorkspaceFile[]): string {
    const fairyPaths = files
        .map((file) => file.path)
        .filter((path) => path.toLowerCase().endsWith(".fairy"))
        .sort((a, b) => slashCount(a) - slashCount(b) || a.localeCompare(b));
    if (fairyPaths.length === 0) {
        throw new Error("Imported files do not contain a .fairy project file.");
    }
    return fairyPaths[0];
}

function normalizeImportPath(value: string): string {
    const normalized = String(value || ".").replace(/\\/g, "/").replace(/\/+/g, "/");
    const segments: string[] = [];
    for (const segment of normalized.split("/")) {
        if (!segment || segment === ".") continue;
        if (segment === "..") continue;
        segments.push(segment);
    }
    return segments.join("/") || ".";
}

function joinImportPath(...paths: string[]): string {
    return normalizeImportPath(paths.filter((part) => part && part !== ".").join("/"));
}

function dirnameImportPath(filePath: string): string {
    const path = normalizeImportPath(filePath);
    if (path === ".") return ".";
    const parts = path.split("/");
    parts.pop();
    return parts.join("/") || ".";
}

function slashCount(value: string): number {
    return value.split("/").length - 1;
}

export function isDirectoryPickerAbortError(error: unknown): boolean {
    return isDirectoryPickerCancelled(error);
}

export function isProjectImportCancelledError(error: unknown): boolean {
    if (isDirectoryPickerCancelled(error)) return true;
    if (!error || typeof error !== "object") return false;
    const code = (error as { code?: unknown }).code;
    if (code === "cancelled") return true;
    const message = (error as { message?: unknown }).message;
    return message === "ZIP import was cancelled."
        || message === "Folder import was cancelled."
        || message === "URL import was cancelled.";
}

function isDirectoryPickerCancelled(error: unknown): boolean {
    if (!error || typeof error !== "object") return false;
    const name = (error as { name?: unknown }).name;
    const message = typeof (error as { message?: unknown }).message === "string"
        ? (error as { message: string }).message
        : "";
    if (name !== "AbortError") return false;
    // Chromium reports an AbortError when an embedded automation host intercepts
    // the native picker. That is an availability failure, not a user cancel, so
    // it must still reach the directory-input fallback.
    return !message.includes("Intercepted by Page.setInterceptFileChooserDialog");
}
