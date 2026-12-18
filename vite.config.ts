import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, rmSync } from "node:fs";
import path from "node:path";
import { defineConfig, type Plugin } from "vite";

const VERSIONED_RUNTIME_ASSETS = [
    "resources/editor/project-snapshot.json",
    "resources/editor/runtime/uam-baseline.json",
    "resources/editor/runtime/openfairygui-backend-browser.js",
    "resources/editor/runtime/image-validation-worker.js",
];

function computeRuntimeAssetVersions(publicDir: string): Record<string, string> {
    const versions: Record<string, string> = {};
    for (const relativePath of VERSIONED_RUNTIME_ASSETS) {
        const fullPath = path.resolve(publicDir, relativePath);
        if (!existsSync(fullPath)) continue;
        versions[relativePath] = createHash("sha256")
            .update(readFileSync(fullPath))
            .digest("hex")
            .slice(0, 12);
    }
    return versions;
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
            if (
                entry.name.endsWith(".meta")
                || entry.name.endsWith(".map")
                || entry.name.endsWith(".d.ts")
            ) {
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

export default defineConfig({
    // UI packages and the frozen Laya/FairyGUI runtime are static inputs.
    publicDir: "assets",
    base: "./",
    define: {
        __FAIRYGUI_RUNTIME_ASSET_VERSIONS__: JSON.stringify(computeRuntimeAssetVersions("assets")),
    },
    plugins: [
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
