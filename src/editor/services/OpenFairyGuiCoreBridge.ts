import type { BrowserPublishProjectType } from "../model/BrowserLiveSession";

export interface OpenFairyGuiEncodeJtaFrameInput {
    delay?: number;
    addDelayMs?: number;
    rectX: number;
    rectY: number;
    rectWidth: number;
    rectHeight: number;
    textureIndex?: number;
    texture?: Uint8Array | null;
}

export interface OpenFairyGuiEncodeJtaInput {
    fps?: number;
    speed?: number;
    intervalMs?: number;
    repeatDelay?: number;
    repeatDelayMs?: number;
    swing?: boolean;
    boundsWidth: number;
    boundsHeight: number;
    frames: readonly OpenFairyGuiEncodeJtaFrameInput[];
    textures?: readonly Uint8Array[];
    deduplicateTextures?: boolean;
}

export interface OpenFairyGuiStringsEntry {
    key: string;
    value: string;
    packageId?: string;
    packageName?: string;
    componentId?: string;
    componentName?: string;
    nodeId?: string;
    nodeName?: string;
    field?: string;
}

export interface OpenFairyGuiCoreUtilities {
    encodeJta?: (spec: OpenFairyGuiEncodeJtaInput) => Uint8Array;
    parseJta?: (data: Uint8Array) => unknown;
    extractTranslationStrings?: (
        project: unknown,
        options?: { packageIds?: readonly string[]; includeEmpty?: boolean; includeUnexported?: boolean },
    ) => OpenFairyGuiStringsEntry[];
    parseStringsXml?: (xml: string) => {
        entries: OpenFairyGuiStringsEntry[];
        byComponent: Record<string, Record<string, string>>;
    };
    serializeStringsXml?: (
        entries: readonly Pick<OpenFairyGuiStringsEntry, "key" | "value" | "packageName" | "componentName" | "nodeName">[],
        options?: { includeComments?: boolean; includeNodeNameAttr?: boolean },
    ) => string;
    browserPublishProjectTypes?: readonly BrowserPublishProjectType[];
}

const GLOBAL_CORE_UTILITIES_KEY = Symbol.for("fairygui.openfairygui-core-utilities.v1");

function readGlobalRegistry(): OpenFairyGuiCoreUtilities {
    const holder = globalThis as Record<symbol, OpenFairyGuiCoreUtilities | undefined>;
    return holder[GLOBAL_CORE_UTILITIES_KEY] ?? {};
}

function writeGlobalRegistry(value: OpenFairyGuiCoreUtilities): void {
    const holder = globalThis as Record<symbol, OpenFairyGuiCoreUtilities | undefined>;
    holder[GLOBAL_CORE_UTILITIES_KEY] = value;
}

export function registerOpenFairyGuiCoreUtilities(utilities: OpenFairyGuiCoreUtilities): void {
    writeGlobalRegistry({
        ...readGlobalRegistry(),
        ...utilities,
    });
}

export function getOpenFairyGuiCoreUtilities(): Readonly<OpenFairyGuiCoreUtilities> {
    return readGlobalRegistry();
}

export function clearOpenFairyGuiCoreUtilitiesForTest(): void {
    writeGlobalRegistry({});
}
