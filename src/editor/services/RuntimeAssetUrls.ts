declare const __FAIRYGUI_RUNTIME_ASSET_VERSIONS__: Record<string, string> | undefined;

type LayaUrlFormatter = (url: string) => string;

const RUNTIME_ASSET_URL_FORMATTER_FLAG = Symbol.for("fairygui-editor-online.runtime-asset-url-formatter");

function hasUrlScheme(url: string): boolean {
    return /^[a-z][a-z0-9+.-]*:/i.test(url) || url.startsWith("//");
}

function normalizeRuntimeAssetPath(url: string): string {
    return url
        .split(/[?#]/, 1)[0]
        .replace(/\\/g, "/")
        .replace(/^(?:\.\/|\/)+/, "")
        .replace(/^assets\//, "");
}

export function getRuntimeAssetVersion(url: string): string {
    if (!url || hasUrlScheme(url) || typeof __FAIRYGUI_RUNTIME_ASSET_VERSIONS__ === "undefined") {
        return "";
    }
    const normalized = normalizeRuntimeAssetPath(url);
    return __FAIRYGUI_RUNTIME_ASSET_VERSIONS__[normalized] || "";
}

export function withRuntimeAssetVersion(url: string): string {
    if (!url || url.includes("?") || url.includes("#") || hasUrlScheme(url)) {
        return url;
    }
    const version = getRuntimeAssetVersion(url);
    if (!version) return url;
    return `${url}?v=${version}`;
}

export function installRuntimeAssetUrlFormatter(): boolean {
    if (typeof Laya === "undefined") return false;
    const layaRuntime = Laya as unknown as {
        URL?: {
            customFormat?: LayaUrlFormatter & { [RUNTIME_ASSET_URL_FORMATTER_FLAG]?: boolean };
        };
    };
    if (!layaRuntime.URL) return false;
    const existing = layaRuntime.URL.customFormat;
    if (existing?.[RUNTIME_ASSET_URL_FORMATTER_FLAG]) return true;

    const formatter = ((url: string): string => {
        const formatted = existing ? existing(url) : url;
        return withRuntimeAssetVersion(formatted);
    }) as LayaUrlFormatter & { [RUNTIME_ASSET_URL_FORMATTER_FLAG]?: boolean };
    formatter[RUNTIME_ASSET_URL_FORMATTER_FLAG] = true;
    layaRuntime.URL.customFormat = formatter;
    return true;
}
