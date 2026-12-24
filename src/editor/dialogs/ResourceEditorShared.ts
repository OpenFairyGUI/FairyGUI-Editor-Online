import {
    MAX_BROWSER_IMAGE_SOURCE_BYTES,
    MAX_BROWSER_IMAGE_SOURCE_PIXELS,
    type HighRiskTransactionPreparation,
} from "../commands/HighRiskAuthoringTransactions";
import type { ProjectSnapshotPackage, ProjectSnapshotResource } from "../model/ProjectSnapshot";

export type ResourceEditorContext = {
    resource: ProjectSnapshotResource | null;
    selectedPackage: ProjectSnapshotPackage | null;
    getWorkingProject(): unknown | null;
    getActiveDialog(): fgui.Window | null;
    setActiveDialog(dialog: fgui.Window | null): void;
    applyPreparation(preparation: HighRiskTransactionPreparation): Promise<boolean>;
    download(blob: Blob, fileName: string): void;
    setStatus(message: string): void;
    setDebugAttribute(name: string, value: string): void;
    eventOwner: object;
};

export function createScale9Guide(name: string, horizontal: boolean): { host: fgui.GComponent; line: fgui.GGraph } {
    const host = new fgui.GComponent();
    host.name = name;
    host.opaque = true;
    host.tooltips = horizontal ? "拖动调整水平九宫格分割线" : "拖动调整垂直九宫格分割线";
    const hitArea = new fgui.GGraph();
    hitArea.name = `${name}_hit`;
    hitArea.drawRect(0, "#00000000", "#01000000");
    hitArea.addRelation(host, fgui.RelationType.Size);
    host.addChild(hitArea);
    const line = new fgui.GGraph();
    line.name = `${name}_line`;
    line.touchable = false;
    line.drawRect(0, "#00000000", "#33d6ff");
    host.addChild(line);
    return { host, line };
}

export function detectImageMimeType(bytes: Uint8Array): string {
return bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47
    ? "image/png"
    : bytes[0] === 0xff && bytes[1] === 0xd8
        ? "image/jpeg"
        : "application/octet-stream";
}

export function releaseLayaObjectUrl(url: string): void {
    Laya.loader.clearRes(url);
    window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

export async function encodeCanvasPng(
    canvas: HTMLCanvasElement,
    errorMessage: string,
): Promise<Uint8Array<ArrayBuffer>> {
    const blob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob(
            (value) => value ? resolve(value) : reject(new Error(errorMessage)),
            "image/png",
        );
    });
    return new Uint8Array(await blob.arrayBuffer());
}

export async function prepareSafeSvgImage(file: File): Promise<{
    sourceBytes: Uint8Array;
    dimensions: { width: number; height: number };
}> {
    if (!/\.svg$/i.test(file.name) || file.type && file.type !== "image/svg+xml") {
        throw new Error(`${file.name} is not an SVG file.`);
    }
    if (file.size > MAX_BROWSER_IMAGE_SOURCE_BYTES) throw new Error(`${file.name} exceeds the 8 MiB image limit.`);
    const sourceBytes = new Uint8Array(await file.arrayBuffer());
    const source = new TextDecoder("utf-8", { fatal: true }).decode(sourceBytes);
    if (/<!DOCTYPE|<!ENTITY|<\?xml-stylesheet/i.test(source)) {
        throw new Error("SVG must not contain DTDs, entities, or external stylesheets.");
    }
    const document = new DOMParser().parseFromString(source, "image/svg+xml");
    if (document.querySelector("parsererror") || document.documentElement.localName.toLowerCase() !== "svg") {
        throw new Error("SVG XML is invalid.");
    }
    const elements = Array.from(document.querySelectorAll("*"));
    if (elements.length > 50_000) throw new Error("SVG exceeds the 50,000-element browser limit.");
    const forbidden = new Set([
        "script", "foreignobject", "iframe", "object", "embed", "style", "link",
        "animate", "animatemotion", "animatetransform", "set", "audio", "video",
    ]);
    for (const element of elements) {
        if (forbidden.has(element.localName.toLowerCase())) throw new Error(`SVG element <${element.localName}> is not allowed.`);
        for (const attribute of Array.from(element.attributes)) {
            const name = attribute.localName.toLowerCase();
            const value = attribute.value.trim();
            if (name.startsWith("on")) throw new Error(`SVG event attribute ${attribute.name} is not allowed.`);
            if (attribute.name === "xmlns" || attribute.prefix === "xmlns") continue;
            if (name === "href") {
                if (!value || value.startsWith("#") || /^data:image\/(?:png|jpeg|webp|gif);base64,[a-z0-9+/=\s]+$/i.test(value)) continue;
                throw new Error("SVG references must be local fragments or embedded raster images.");
            }
            if (/(?:javascript|vbscript)\s*:|@import|https?:\/\/|(^|[^:])\/\//i.test(value)) {
                throw new Error(`SVG attribute ${attribute.name} contains an external or active reference.`);
            }
            for (const match of value.matchAll(/url\(([^)]*)\)/gi)) {
                const target = match[1].trim().replace(/^['"]|['"]$/g, "");
                if (!target.startsWith("#")) throw new Error(`SVG attribute ${attribute.name} contains an external URL.`);
            }
        }
    }
    const blob = new Blob([sourceBytes], { type: "image/svg+xml" });
    let width = 0;
    let height = 0;
    try {
        const bitmap = await createImageBitmap(blob);
        width = bitmap.width;
        height = bitmap.height;
        bitmap.close();
    } catch {
        const url = URL.createObjectURL(blob);
        try {
            const image = new Image();
            await new Promise<void>((resolve, reject) => {
                image.onload = () => resolve();
                image.onerror = () => reject(new Error("The source SVG could not be decoded."));
                image.src = url;
            });
            width = image.naturalWidth;
            height = image.naturalHeight;
        } finally {
            URL.revokeObjectURL(url);
        }
    }
    if (width <= 0 || height <= 0
        || width > Math.floor(MAX_BROWSER_IMAGE_SOURCE_PIXELS / height)) {
            throw new Error("SVG decoded dimensions exceed the 8 Mi-pixel browser limit.");
    }
    return { sourceBytes, dimensions: { width, height } };
}
