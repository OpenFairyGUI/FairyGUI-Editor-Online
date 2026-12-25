import { readFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const OPENFAIRYGUI_PACKAGES = ["core", "functions", "backend", "cli", "preview-kit"];

export function readJson(filePath) {
    return JSON.parse(readFileSync(filePath, "utf8"));
}

export function resolveExpectedOpenFairyGuiVersion(packageJsonPath = "package.json") {
    const pkg = readJson(packageJsonPath);
    const devDeps = pkg.devDependencies ?? {};
    const versions = new Map();
    for (const name of OPENFAIRYGUI_PACKAGES) {
        const key = `@openfairygui/${name}`;
        const raw = devDeps[key];
        if (typeof raw !== "string" || !raw.trim()) {
            throw new Error(`Missing ${key} version in ${packageJsonPath}.`);
        }
        const trimmed = raw.trim();
        if (/^[~^<>=\s*]/.test(trimmed)) {
            throw new Error(`${key} must pin an exact version in ${packageJsonPath}, got "${raw}".`);
        }
        versions.set(key, trimmed);
    }
    const unique = [...new Set(versions.values())];
    if (unique.length !== 1) {
        throw new Error(
            `Mismatched @openfairygui/* versions in ${packageJsonPath}: ${JSON.stringify(Object.fromEntries(versions))}`,
        );
    }
    return unique[0];
}

export function assertOpenFairyGuiPackageVersions(
    moduleRoot,
    expectedVersion = resolveExpectedOpenFairyGuiVersion(),
) {
    for (const name of OPENFAIRYGUI_PACKAGES) {
        const packageJson = readJson(path.join(moduleRoot, name, "package.json"));
        if (packageJson.version !== expectedVersion) {
            throw new Error(`@openfairygui/${name} must be ${expectedVersion}, got ${packageJson.version}.`);
        }
    }
    return expectedVersion;
}

export function importFile(filePath) {
    return import(pathToFileURL(filePath).href);
}

export function cloneJson(value) {
    return structuredClone(value);
}

export function findDisplayNode(project, target) {
    const pkg = project.packages?.find((candidate) => candidate.id === target.packageId);
    const resource = pkg?.resources?.find((candidate) => candidate.id === target.componentResourceId);
    return resource?.component?.displayList?.find((node) => node.id === target.displayNodeId) ?? null;
}
