declare const __FAIRYGUI_RUNTIME_ASSET_VERSIONS__: Record<string, string> | undefined;

export function getRuntimeAssetVersion(url: string): string {
    if (typeof __FAIRYGUI_RUNTIME_ASSET_VERSIONS__ === "undefined") return "";
    const normalized = url.replace(/^\.?\//, "").replace(/^assets\//, "");
    return __FAIRYGUI_RUNTIME_ASSET_VERSIONS__[normalized] || "";
}

export function withRuntimeAssetVersion(url: string): string {
    const version = getRuntimeAssetVersion(url);
    if (!version || url.includes("?")) return url;
    return `${url}?v=${version}`;
}
