import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, rmSync } from "node:fs";
import path from "node:path";
import { defineConfig, type Plugin } from "vite";

function isNonRuntimePublicFile(fileName: string): boolean {
    return fileName.endsWith(".meta")
        || fileName.endsWith(".map")
        || fileName.endsWith(".d.ts");
}

function isIgnoredPublicFile(fileName: string): boolean {
    return isNonRuntimePublicFile(fileName)
        || fileName === "_headers"
        || fileName === "_redirects"
        || fileName.startsWith(".")
        || fileName === "Thumbs.db"
        || fileName === "desktop.ini";
}

function collectRuntimePublicAssets(rootDir: string, currentDir = rootDir, results: string[] = []): string[] {
    if (!existsSync(currentDir)) return results;
    for (const entry of readdirSync(currentDir, { withFileTypes: true })) {
        const fullPath = path.join(currentDir, entry.name);
        if (entry.isDirectory()) {
            if (entry.name.startsWith(".")) continue;
            collectRuntimePublicAssets(rootDir, fullPath, results);
            continue;
        }
        if (!entry.isFile() || isIgnoredPublicFile(entry.name)) continue;
        results.push(path.relative(rootDir, fullPath).replaceAll(path.sep, "/"));
    }
    return results;
}

function computeRuntimeAssetVersions(publicDir: string): Record<string, string> {
    const resolvedRoot = path.resolve(publicDir);
    const versions: Record<string, string> = {};
    for (const relativePath of collectRuntimePublicAssets(resolvedRoot).sort()) {
        const fullPath = path.join(resolvedRoot, relativePath);
        versions[relativePath] = createHash("sha256")
            .update(readFileSync(fullPath))
            .digest("hex")
            .slice(0, 12);
    }
    return versions;
}

function versionIndexHtmlPublicAssets(versions: Record<string, string>): Plugin {
    return {
        name: "version-index-html-public-assets",
        transformIndexHtml: {
            order: "post",
            handler(html: string): string {
                return html.replace(
                    /(<(?:script|link)\b[^>]*?\b(?:src|href)=["'])([^"'?#]+)(["'])/gi,
                    (match, prefix: string, rawUrl: string, suffix: string) => {
                        if (/^[a-z][a-z0-9+.-]*:/i.test(rawUrl) || rawUrl.startsWith("//")) return match;
                        const normalized = rawUrl.replace(/^(?:\.\/|\/)+/, "").replace(/^assets\//, "");
                        const version = versions[normalized];
                        return version ? `${prefix}${rawUrl}?v=${version}${suffix}` : match;
                    },
                );
            },
        },
    };
}

function pruneNonRuntimePublicAssets(outDir: string): Plugin {
    const removeNonRuntimeFiles = (dir: string): void => {
        if (!existsSync(dir)) return;
        for (const entry of readdirSync(dir, { withFileTypes: true })) {
            const fullPath = path.join(dir, entry.name);
            if (entry.isDirectory()) {
                removeNonRuntimeFiles(fullPath);
                continue;
            }
            if (isNonRuntimePublicFile(entry.name)) {
                rmSync(fullPath, { force: true });
            }
        }
    };
    return {
        name: "prune-non-runtime-public-assets",
        apply: "build",
        closeBundle() {
            removeNonRuntimeFiles(path.resolve(outDir));
        },
    };
}

const runtimeAssetVersions = computeRuntimeAssetVersions("assets");

export default defineConfig({
    // UI packages and the frozen Laya/FairyGUI runtime are static inputs.
    publicDir: "assets",
    base: "./",
    define: {
        __FAIRYGUI_RUNTIME_ASSET_VERSIONS__: JSON.stringify(runtimeAssetVersions),
    },
    plugins: [
        versionIndexHtmlPublicAssets(runtimeAssetVersions),
        pruneNonRuntimePublicAssets("vite-dist"),
    ],
    build: {
        outDir: "vite-dist",
        emptyOutDir: true,
        target: "es2021",
        rolldownOptions: {
            output: {
                codeSplitting: {
                    groups: [
                        { name: "vendor-fflate", test: /[\\/]node_modules[\\/]fflate[\\/]/ },
                        { name: "editor-commands", test: /[\\/]src[\\/]editor[\\/]commands[\\/]/ },
                        { name: "editor-dialogs", test: /[\\/]src[\\/]editor[\\/]dialogs[\\/]/ },
                        { name: "editor-services", test: /[\\/]src[\\/]editor[\\/]services[\\/]/ },
                        { name: "editor-runtime", test: /[\\/]src[\\/]editor[\\/]runtime[\\/]/ },
                        { name: "editor-ui", test: /[\\/]src[\\/]editor[\\/]ui[\\/]/ },
                    ],
                },
            },
        },
    },
});
