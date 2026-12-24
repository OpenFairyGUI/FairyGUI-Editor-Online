import path from "node:path";
import { resolveOpenFairyGuiModuleRoot } from "./project-boundary.mjs";
import { importFile, readJson } from "./verification-helpers.mjs";

function usage() {
    console.error(
        "Usage: node scripts/generate-project-manifest.mjs <projectDir> [outputManifestPath] [--base-url=./] [--name=<ProjectName>] [--strict] [--no-hash] [--omit-generator] [--dry-run] [--json]",
    );
    console.error("Tip: You can also run `npx ofgui manifest <projectDir>` directly from @openfairygui/cli.");
    process.exit(2);
}

const positional = [];
let explicitOutput = undefined;
let baseUrl = "./";
let explicitName = undefined;
let strict = false;
let hash = true;
let omitGenerator = false;
let dryRun = false;
let jsonOutput = false;

const rawArgs = process.argv.slice(2);
for (let index = 0; index < rawArgs.length; index += 1) {
    const arg = rawArgs[index];
    if (arg === "-h" || arg === "--help") {
        usage();
    } else if (arg === "-o" || arg === "--output") {
        explicitOutput = rawArgs[index + 1];
        index += 1;
    } else if (arg.startsWith("--output=")) {
        explicitOutput = arg.slice("--output=".length);
    } else if (arg === "--base-url") {
        baseUrl = rawArgs[index + 1] || "./";
        index += 1;
    } else if (arg.startsWith("--base-url=")) {
        baseUrl = arg.slice("--base-url=".length).trim() || "./";
    } else if (arg === "--name") {
        explicitName = rawArgs[index + 1];
        index += 1;
    } else if (arg.startsWith("--name=")) {
        explicitName = arg.slice("--name=".length).trim() || undefined;
    } else if (arg === "--strict") {
        strict = true;
    } else if (arg === "--no-hash") {
        hash = false;
    } else if (arg === "--omit-generator") {
        omitGenerator = true;
    } else if (arg === "--dry-run") {
        dryRun = true;
    } else if (arg === "--json") {
        jsonOutput = true;
    } else if (arg.startsWith("-")) {
        console.error(`Unknown option: ${arg}`);
        usage();
    } else {
        positional.push(arg);
    }
}

if (positional.length === 0) usage();

const projectDir = path.resolve(positional[0]);
const resolvedOutput = explicitOutput ?? (positional[1] ? path.resolve(positional[1]) : undefined);
const moduleRoot = resolveOpenFairyGuiModuleRoot();
const functionsNodeEntry = path.join(moduleRoot, "functions", "dist", "node.js");
const cliPackageJson = readJson(path.join(moduleRoot, "cli", "package.json"));
const { generateProjectManifestNode } = await importFile(functionsNodeEntry);

const result = await generateProjectManifestNode(projectDir, {
    ...(resolvedOutput !== undefined ? { outputPath: resolvedOutput === "-" ? null : path.resolve(resolvedOutput) } : {}),
    baseUrl,
    ...(explicitName ? { name: explicitName } : {}),
    hash,
    strict,
    dryRun,
    omitGenerator,
    ...(!omitGenerator ? {
        generator: {
            name: "@openfairygui/cli",
            version: cliPackageJson.version,
        },
    } : {}),
});

if (resolvedOutput === "-") {
    process.stdout.write(`${JSON.stringify(result.manifest, null, 2)}\n`);
} else if (jsonOutput) {
    console.log(JSON.stringify({
        schemaVersion: 1,
        command: "manifest",
        success: true,
        result,
    }));
} else {
    console.log(JSON.stringify({
        ok: true,
        generator: "@openfairygui/functions",
        outputPath: result.outputPath,
        written: result.written,
        name: result.manifest.name,
        fairyPath: result.fairyPath,
        fileCount: result.fileCount,
        totalBytes: result.totalBytes,
        packages: result.packages.length,
        validation: result.validation.status,
    }));
}
