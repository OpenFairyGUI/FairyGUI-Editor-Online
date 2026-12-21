import type {
    EditorDisplayNodeSelector,
    SetDisplayNodePropsCommand,
} from "../model/EditorCommand";

const STORAGE_KEY = "fairygui-editor-browser-plugins-v1";
const REMOVED_BUILT_IN_PLUGIN_ID = "fairygui.selection-summary";
const MAX_MANIFEST_BYTES = 64 * 1024;
const MAX_ENTRY_BYTES = 256 * 1024;
const FETCH_TIMEOUT_MS = 10_000;
const REQUEST_TIMEOUT_MS = 3000;
const MAX_INSTALLED_PLUGINS = 16;
const MAX_ERROR_MESSAGE_LENGTH = 500;
const MAX_PANEL_LINES = 200;
const MAX_PANEL_SECTIONS = 24;
const MAX_PANEL_SECTION_ITEMS = 64;
const MAX_PANEL_SECTION_LINES = 64;
const MAX_PANEL_TOTAL_ROWS = 400;
const MAX_PANEL_LINE_LENGTH = 500;
const MAX_PANEL_SUMMARY_LENGTH = 240;
const PERMISSIONS = ["project.read", "project.write", "ui.menu", "ui.panel"] as const;
export const BUILTIN_COMPONENT_EXTENSION_TYPES = [
    "Button",
    "Label",
    "ComboBox",
    "ProgressBar",
    "Slider",
    "ScrollBar",
] as const;
const BUILTIN_COMPONENT_EXTENSION_SET = new Set<string>(BUILTIN_COMPONENT_EXTENSION_TYPES);
const COMPONENT_EXTENSION_ID_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)*$/;
const MAX_COMPONENT_EXTENSIONS_PER_PLUGIN = 32;

export type BrowserPluginPermission = typeof PERMISSIONS[number];
export type BrowserPluginComponentExtensionBaseType = "" | typeof BUILTIN_COMPONENT_EXTENSION_TYPES[number];

export interface BrowserPluginComponentExtensionDefinition {
    id: string;
    displayName: string;
    baseExtensionType: BrowserPluginComponentExtensionBaseType;
}

export interface BrowserPluginContribution {
    id: string;
    title: string;
}

export interface BrowserPluginManifest {
    schemaVersion: 1;
    id: string;
    name: string;
    version: string;
    description: string;
    entry: string;
    permissions: BrowserPluginPermission[];
    contributes: {
        commands: BrowserPluginContribution[];
        panels: BrowserPluginContribution[];
        componentExtensions?: BrowserPluginComponentExtensionDefinition[];
    };
}

export interface BrowserPluginReloadDiff {
    previousVersion: string;
    nextVersion: string;
    versionChanged: boolean;
    addedPermissions: BrowserPluginPermission[];
    removedPermissions: BrowserPluginPermission[];
    unchangedPermissions: BrowserPluginPermission[];
    addedContributions: string[];
    removedContributions: string[];
    permissionsChanged: boolean;
    permissionsEscalated: boolean;
}

export interface BrowserPluginSummary {
    id: string;
    name: string;
    version: string;
    description: string;
    manifestUrl: string;
    permissions: BrowserPluginPermission[];
    commands: BrowserPluginContribution[];
    panels: BrowserPluginContribution[];
    componentExtensions: BrowserPluginComponentExtensionDefinition[];
    enabled: boolean;
    state: "disabled" | "ready" | "error";
    environment: { dom: boolean; opfs: boolean } | null;
    error: string;
    lastReloadDiff: BrowserPluginReloadDiff | null;
}

export interface BrowserPluginMenuContribution extends BrowserPluginContribution {
    pluginId: string;
    kind: "command" | "panel";
}

export interface BrowserPluginPanelItem {
    label: string;
    value: string;
}

export interface BrowserPluginPanelSection {
    heading: string;
    items?: BrowserPluginPanelItem[];
    lines?: string[];
}

export interface BrowserPluginPanel {
    title: string;
    summary?: string;
    lines: string[];
    sections?: BrowserPluginPanelSection[];
}

export interface BrowserPluginPanelRow {
    kind: "heading" | "item" | "line";
    text: string;
    label?: string;
    value?: string;
    copyText: string;
}

export interface BrowserPluginInvokeResult {
    panel?: BrowserPluginPanel;
    commands?: unknown[];
}

interface PersistedBrowserPlugin {
    manifestUrl: string;
    manifest: BrowserPluginManifest;
    source: string;
    enabled: boolean;
}

interface BrowserPluginRecord extends PersistedBrowserPlugin {
    state: BrowserPluginSummary["state"];
    environment: BrowserPluginSummary["environment"];
    error: string;
    lastReloadDiff: BrowserPluginReloadDiff | null;
    sandbox: BrowserPluginSandbox | null;
    activationGeneration: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function clampErrorMessage(value: unknown, fallback: string): string {
    const raw = value instanceof Error
        ? value.message
        : typeof value === "string"
            ? value
            : String(value ?? "");
    const normalized = raw.trim();
    return (normalized || fallback).slice(0, MAX_ERROR_MESSAGE_LENGTH);
}

function object(value: unknown): Record<string, unknown> {
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Expected an object.");
    return value as Record<string, unknown>;
}

function shortText(value: unknown, field: string, maxLength: number): string {
    if (typeof value !== "string" || !value.trim() || value.length > maxLength) {
        throw new Error(`${field} must be a non-empty string up to ${maxLength} characters.`);
    }
    return value.trim();
}

function contribution(value: unknown, pluginId: string): BrowserPluginContribution {
    const item = object(value);
    const id = shortText(item.id, "contribution.id", 96);
    if (!id.startsWith(`${pluginId}.`) || !/^[a-z][a-z0-9.-]+$/.test(id)) {
        throw new Error(`Contribution id ${id} must be namespaced by ${pluginId}.`);
    }
    return { id, title: shortText(item.title, "contribution.title", 96) };
}

export function validateBrowserPluginComponentExtensions(definitions: unknown): string[] {
    const issues: string[] = [];
    if (!Array.isArray(definitions)) {
        return ["componentExtensions must be an array of definitions."];
    }
    if (definitions.length > MAX_COMPONENT_EXTENSIONS_PER_PLUGIN) {
        issues.push(`Plugin componentExtensions are limited to ${MAX_COMPONENT_EXTENSIONS_PER_PLUGIN} entries.`);
    }
    const seenIds = new Set<string>();
    for (const [index, entry] of definitions.entries()) {
        const entryPath = `componentExtensions[${index}]`;
        if (!isRecord(entry)) {
            issues.push(`${entryPath} must be an object.`);
            continue;
        }
        for (const key of Object.keys(entry)) {
            if (key !== "id" && key !== "displayName" && key !== "baseExtensionType") {
                issues.push(`${entryPath}.${key} is not an allowed component extension field.`);
            }
        }
        const id = entry.id;
        if (typeof id !== "string" || id.length === 0 || id.length > 128 || !COMPONENT_EXTENSION_ID_PATTERN.test(id)) {
            issues.push(`${entryPath}.id must be dot-separated ASCII identifier segments (max 128 chars).`);
        } else if (BUILTIN_COMPONENT_EXTENSION_SET.has(id)) {
            issues.push(`${entryPath}.id "${id}" collides with a built-in extension type.`);
        } else if (seenIds.has(id)) {
            issues.push(`Duplicate component extension id "${id}".`);
        } else {
            seenIds.add(id);
        }
        const displayName = entry.displayName;
        if (typeof displayName !== "string" || displayName.trim().length === 0 || displayName.length > 128) {
            issues.push(`${entryPath}.displayName must be a non-empty string (max 128 chars).`);
        }
        const baseExtensionType = entry.baseExtensionType;
        if (
            typeof baseExtensionType !== "string"
            || (baseExtensionType !== "" && !BUILTIN_COMPONENT_EXTENSION_SET.has(baseExtensionType))
        ) {
            issues.push(
                `${entryPath}.baseExtensionType must be "" or one of ${BUILTIN_COMPONENT_EXTENSION_TYPES.join(", ")}.`,
            );
        }
    }
    return issues;
}

function parseComponentExtensions(value: unknown): BrowserPluginComponentExtensionDefinition[] {
    if (value === undefined) return [];
    const issues = validateBrowserPluginComponentExtensions(value);
    if (issues.length > 0) {
        throw new Error(`Invalid componentExtensions: ${issues[0]}`);
    }
    return (value as Array<Record<string, unknown>>).map((entry) => ({
        id: String(entry.id),
        displayName: String(entry.displayName).trim(),
        baseExtensionType: String(entry.baseExtensionType) as BrowserPluginComponentExtensionBaseType,
    }));
}

export function parseBrowserPluginManifest(value: unknown): BrowserPluginManifest {
    const manifest = object(value);
    if (manifest.schemaVersion !== 1) throw new Error("Only browser plugin schemaVersion 1 is supported.");
    const id = shortText(manifest.id, "id", 64);
    if (!/^[a-z][a-z0-9.-]{2,63}$/.test(id)) throw new Error("Plugin id is invalid.");
    const permissions = Array.isArray(manifest.permissions)
        ? manifest.permissions.map((permission) => {
            if (!PERMISSIONS.includes(permission as BrowserPluginPermission)) {
                throw new Error(`Unsupported plugin permission: ${String(permission)}.`);
            }
            return permission as BrowserPluginPermission;
        })
        : [];
    const contributes = object(manifest.contributes || {});
    const commands = (Array.isArray(contributes.commands) ? contributes.commands : []).map((item) => contribution(item, id));
    const panels = (Array.isArray(contributes.panels) ? contributes.panels : []).map((item) => contribution(item, id));
    const componentExtensions = parseComponentExtensions(contributes.componentExtensions);
    const contributionIds = [...commands, ...panels].map((item) => item.id);
    if (contributionIds.length > 32 || new Set(contributionIds).size !== contributionIds.length) {
        throw new Error("Plugin contributions must be unique and limited to 32 entries.");
    }
    if (commands.length > 0 && !permissions.includes("ui.menu")) throw new Error("Command contributions require ui.menu.");
    if (panels.length > 0 && !permissions.includes("ui.panel")) throw new Error("Panel contributions require ui.panel.");
    return {
        schemaVersion: 1,
        id,
        name: shortText(manifest.name, "name", 96),
        version: shortText(manifest.version, "version", 64),
        description: typeof manifest.description === "string" ? manifest.description.slice(0, 500) : "",
        entry: shortText(manifest.entry, "entry", 256),
        permissions: [...new Set(permissions)],
        contributes: {
            commands,
            panels,
            ...(componentExtensions.length > 0 ? { componentExtensions } : {}),
        },
    };
}

export function diffBrowserPluginManifests(
    previous: Pick<BrowserPluginManifest, "version" | "permissions" | "contributes">,
    next: Pick<BrowserPluginManifest, "version" | "permissions" | "contributes">,
): BrowserPluginReloadDiff {
    const previousPermissions = new Set(previous.permissions);
    const nextPermissions = new Set(next.permissions);
    const addedPermissions = PERMISSIONS.filter(
        (permission) => nextPermissions.has(permission) && !previousPermissions.has(permission),
    );
    const removedPermissions = PERMISSIONS.filter(
        (permission) => previousPermissions.has(permission) && !nextPermissions.has(permission),
    );
    const unchangedPermissions = PERMISSIONS.filter(
        (permission) => previousPermissions.has(permission) && nextPermissions.has(permission),
    );
    const previousContributionIds = new Set([
        ...previous.contributes.commands.map((item) => item.id),
        ...previous.contributes.panels.map((item) => item.id),
        ...(previous.contributes.componentExtensions || []).map((ext) => `ext:${ext.id}:${ext.baseExtensionType}`),
    ]);
    const nextContributionIds = new Set([
        ...next.contributes.commands.map((item) => item.id),
        ...next.contributes.panels.map((item) => item.id),
        ...(next.contributes.componentExtensions || []).map((ext) => `ext:${ext.id}:${ext.baseExtensionType}`),
    ]);
    const addedContributions = [...nextContributionIds].filter((id) => !previousContributionIds.has(id)).sort();
    const removedContributions = [...previousContributionIds].filter((id) => !nextContributionIds.has(id)).sort();
    return {
        previousVersion: previous.version,
        nextVersion: next.version,
        versionChanged: previous.version !== next.version,
        addedPermissions,
        removedPermissions,
        unchangedPermissions,
        addedContributions,
        removedContributions,
        permissionsChanged: addedPermissions.length > 0 || removedPermissions.length > 0,
        permissionsEscalated: addedPermissions.length > 0,
    };
}

export function formatBrowserPluginReloadDiff(diff: BrowserPluginReloadDiff): string {
    const parts: string[] = [];
    if (diff.addedPermissions.length > 0) parts.push(`新增权限：${diff.addedPermissions.join("、")}`);
    if (diff.removedPermissions.length > 0) parts.push(`移除权限：${diff.removedPermissions.join("、")}`);
    if (!diff.permissionsChanged) parts.push("权限无变化");
    if (diff.versionChanged) parts.push(`版本 ${diff.previousVersion} → ${diff.nextVersion}`);
    if (diff.addedContributions.length > 0) parts.push(`新增入口 ${diff.addedContributions.length} 项`);
    if (diff.removedContributions.length > 0) parts.push(`移除入口 ${diff.removedContributions.length} 项`);
    return parts.join("；");
}

function validateBrowserPluginPanel(value: unknown): BrowserPluginPanel {
    const panel = object(value);
    const title = shortText(panel.title, "panel.title", 96);
    if (panel.lines === undefined && panel.sections === undefined) {
        throw new Error("Plugin panel requires lines or sections.");
    }
    let summary: string | undefined;
    if (panel.summary !== undefined) {
        if (typeof panel.summary !== "string") throw new Error("Plugin panel summary must be a string.");
        summary = panel.summary.trim().slice(0, MAX_PANEL_SUMMARY_LENGTH);
    }
    let lines: string[] = [];
    if (panel.lines !== undefined) {
        if (!Array.isArray(panel.lines) || panel.lines.length > MAX_PANEL_LINES) {
            throw new Error("Plugin panel lines are invalid.");
        }
        lines = panel.lines.map((line) => String(line).slice(0, MAX_PANEL_LINE_LENGTH));
    }
    let totalRows = lines.length;
    let sections: BrowserPluginPanelSection[] | undefined;
    if (panel.sections !== undefined) {
        if (!Array.isArray(panel.sections) || panel.sections.length > MAX_PANEL_SECTIONS) {
            throw new Error("Plugin panel sections are invalid.");
        }
        sections = panel.sections.map((sectionValue) => {
            const section = object(sectionValue);
            const heading = shortText(section.heading, "panel.section.heading", 96);
            totalRows += 1;
            const parsed: BrowserPluginPanelSection = { heading };
            if (section.items !== undefined) {
                if (!Array.isArray(section.items) || section.items.length > MAX_PANEL_SECTION_ITEMS) {
                    throw new Error("Plugin panel section items are invalid.");
                }
                parsed.items = section.items.map((itemValue) => {
                    const item = object(itemValue);
                    totalRows += 1;
                    return {
                        label: shortText(item.label, "panel.item.label", 96),
                        value: String(item.value ?? "").slice(0, MAX_PANEL_LINE_LENGTH),
                    };
                });
            }
            if (section.lines !== undefined) {
                if (!Array.isArray(section.lines) || section.lines.length > MAX_PANEL_SECTION_LINES) {
                    throw new Error("Plugin panel section lines are invalid.");
                }
                totalRows += section.lines.length;
                parsed.lines = section.lines.map((line) => String(line).slice(0, MAX_PANEL_LINE_LENGTH));
            }
            return parsed;
        });
    }
    if (totalRows > MAX_PANEL_TOTAL_ROWS) {
        throw new Error(`Plugin panel exceeds the ${MAX_PANEL_TOTAL_ROWS}-row limit.`);
    }
    const output: BrowserPluginPanel = { title, lines };
    if (summary !== undefined) output.summary = summary;
    if (sections !== undefined) output.sections = sections;
    return output;
}

export function buildBrowserPluginPanelRows(panel: BrowserPluginPanel): BrowserPluginPanelRow[] {
    const rows: BrowserPluginPanelRow[] = [];
    for (const line of panel.lines) {
        rows.push({ kind: "line", text: line, copyText: line });
    }
    for (const section of panel.sections || []) {
        rows.push({
            kind: "heading",
            text: section.heading,
            copyText: `## ${section.heading}`,
        });
        for (const item of section.items || []) {
            const text = `${item.label}: ${item.value}`;
            rows.push({
                kind: "item",
                label: item.label,
                value: item.value,
                text,
                copyText: text,
            });
        }
        for (const line of section.lines || []) {
            rows.push({ kind: "line", text: line, copyText: line });
        }
    }
    return rows;
}

export function formatBrowserPluginPanelCopyText(
    panel: BrowserPluginPanel,
    selectedRowIndices?: readonly number[],
): string {
    const rows = buildBrowserPluginPanelRows(panel);
    if (selectedRowIndices && selectedRowIndices.length > 0) {
        const indices = [...new Set(selectedRowIndices)]
            .filter((index) => Number.isInteger(index) && index >= 0 && index < rows.length)
            .sort((left, right) => left - right);
        return indices.map((index) => rows[index].copyText).join("\n");
    }
    const blocks: string[] = [panel.title];
    if (panel.summary) blocks.push(panel.summary);
    if (panel.lines.length > 0) blocks.push(panel.lines.join("\n"));
    for (const section of panel.sections || []) {
        const sectionLines = [`## ${section.heading}`];
        for (const item of section.items || []) sectionLines.push(`${item.label}: ${item.value}`);
        for (const line of section.lines || []) sectionLines.push(line);
        blocks.push(sectionLines.join("\n"));
    }
    return blocks.join("\n\n");
}

export function validateBrowserPluginInvokeResult(value: unknown): BrowserPluginInvokeResult {
    if (value === undefined || value === null) return {};
    const result = object(value);
    const output: BrowserPluginInvokeResult = {};
    if (result.panel !== undefined) {
        output.panel = validateBrowserPluginPanel(result.panel);
    }
    if (result.commands !== undefined) {
        if (!Array.isArray(result.commands) || result.commands.length > 20) throw new Error("Plugin commands are invalid.");
        output.commands = result.commands;
    }
    return output;
}

export function validateBrowserPluginWriteCommands(
    result: BrowserPluginInvokeResult,
    selected: EditorDisplayNodeSelector | null,
): SetDisplayNodePropsCommand[] {
    if (!result.commands?.length) return [];
    if (!selected) throw new Error("Plugin write requires one selected display object.");
    return result.commands.map((value) => {
        if (!value || typeof value !== "object" || Array.isArray(value)) {
            throw new Error("Plugin command must be an object.");
        }
        const command = value as Record<string, unknown>;
        if (command.kind !== "setDisplayNodeProps") throw new Error("Plugin v1 only supports setDisplayNodeProps.");
        const selector = command.selector as Record<string, unknown> | null;
        if (!selector
            || selector.packageId !== selected.packageId
            || selector.componentResourceId !== selected.componentResourceId
            || selector.displayNodeId !== selected.displayNodeId) {
            throw new Error("Plugin v1 commands may target only the current selection.");
        }
        const props = command.props as Record<string, unknown> | null;
        const position = props?.position as Record<string, unknown> | null;
        if (!props || Object.keys(props).some((key) => key !== "position")
            || !position || Object.keys(position).some((key) => key !== "x" && key !== "y")
            || !Number.isFinite(position.x) || !Number.isFinite(position.y)) {
            throw new Error("Plugin v1 write supports only finite position.x/y.");
        }
        return {
            kind: "setDisplayNodeProps",
            selector: { ...selected },
            props: { position: { x: Number(position.x), y: Number(position.y) } },
        };
    });
}

export class BrowserPluginHost {
    private readonly plugins = new Map<string, BrowserPluginRecord>();
    private disposed = false;

    async initialize(): Promise<void> {
        this.assertActive();
        if (this.restore()) this.persist();
        for (const plugin of [...this.plugins.values()]) {
            if (this.disposed) return;
            if (!plugin.enabled) continue;
            try {
                await this.activate(plugin);
            } catch {
                // activate() already records plugin error state; keep initializing remaining plugins.
            }
        }
    }

    list(): BrowserPluginSummary[] {
        return [...this.plugins.values()].map((plugin) => this.summarize(plugin));
    }

    private summarize(plugin: BrowserPluginRecord): BrowserPluginSummary {
        return {
            id: plugin.manifest.id,
            name: plugin.manifest.name,
            version: plugin.manifest.version,
            description: plugin.manifest.description,
            manifestUrl: plugin.manifestUrl,
            permissions: plugin.manifest.permissions.slice(),
            commands: plugin.manifest.contributes.commands.slice(),
            panels: plugin.manifest.contributes.panels.slice(),
            componentExtensions: (plugin.manifest.contributes.componentExtensions || []).map((ext) => ({ ...ext })),
            enabled: plugin.enabled,
            state: plugin.state,
            environment: plugin.environment,
            error: plugin.error,
            lastReloadDiff: plugin.lastReloadDiff
                ? {
                    ...plugin.lastReloadDiff,
                    addedPermissions: plugin.lastReloadDiff.addedPermissions.slice(),
                    removedPermissions: plugin.lastReloadDiff.removedPermissions.slice(),
                    unchangedPermissions: plugin.lastReloadDiff.unchangedPermissions.slice(),
                    addedContributions: plugin.lastReloadDiff.addedContributions.slice(),
                    removedContributions: plugin.lastReloadDiff.removedContributions.slice(),
                }
                : null,
        };
    }

    menuContributions(): BrowserPluginMenuContribution[] {
        return this.list().flatMap((plugin) => plugin.enabled && plugin.state === "ready"
            ? [
                ...plugin.commands.map((item) => ({ ...item, pluginId: plugin.id, kind: "command" as const })),
                ...plugin.panels.map((item) => ({ ...item, pluginId: plugin.id, kind: "panel" as const })),
            ]
            : []);
    }

    activeComponentExtensions(): BrowserPluginComponentExtensionDefinition[] {
        const result: BrowserPluginComponentExtensionDefinition[] = [];
        const seenIds = new Set<string>();
        for (const plugin of this.plugins.values()) {
            if (!plugin.enabled || plugin.state !== "ready") continue;
            for (const ext of plugin.manifest.contributes.componentExtensions || []) {
                if (seenIds.has(ext.id)) continue;
                seenIds.add(ext.id);
                result.push({ ...ext });
            }
        }
        return result;
    }

    async install(manifestUrl: string, enabled = false): Promise<BrowserPluginSummary> {
        this.assertActive();
        const loaded = await loadBrowserPlugin(manifestUrl);
        this.assertActive();
        const existing = this.plugins.get(loaded.manifest.id);
        if (!existing && this.plugins.size >= MAX_INSTALLED_PLUGINS) {
            throw new Error(`At most ${MAX_INSTALLED_PLUGINS} browser plugins can be installed.`);
        }
        if (existing) {
            existing.activationGeneration += 1;
            existing.sandbox?.dispose();
        }
        const plugin: BrowserPluginRecord = {
            ...loaded,
            enabled,
            state: "disabled",
            environment: null,
            error: "",
            lastReloadDiff: null,
            sandbox: null,
            activationGeneration: (existing?.activationGeneration ?? 0) + 1,
        };
        this.plugins.set(plugin.manifest.id, plugin);
        if (enabled) await this.activate(plugin);
        if (this.disposed || this.plugins.get(plugin.manifest.id) !== plugin) {
            throw new Error(`Browser plugin ${plugin.manifest.id} is no longer installed.`);
        }
        this.persist();
        return this.summarize(plugin);
    }

    async reload(pluginId: string): Promise<BrowserPluginSummary> {
        this.assertActive();
        const current = this.require(pluginId);
        const previousManifest = current.manifest;
        const previousGeneration = current.activationGeneration;
        const loaded = await loadBrowserPlugin(current.manifestUrl);
        this.assertActive();
        if (this.plugins.get(pluginId) !== current || current.activationGeneration !== previousGeneration) {
            throw new Error("Browser plugin changed or was uninstalled while reloading.");
        }
        if (loaded.manifest.id !== pluginId) throw new Error("Reloaded plugin id does not match the installed plugin.");
        const reloadDiff = diffBrowserPluginManifests(previousManifest, loaded.manifest);
        current.activationGeneration += 1;
        current.sandbox?.dispose();
        Object.assign(current, loaded, {
            enabled: false,
            state: "disabled",
            environment: null,
            error: "",
            lastReloadDiff: reloadDiff,
            sandbox: null,
        });
        this.persist();
        return this.summarize(current);
    }

    uninstall(pluginId: string): BrowserPluginSummary {
        this.assertActive();
        const plugin = this.require(pluginId);
        const summary: BrowserPluginSummary = {
            ...this.summarize(plugin),
            enabled: false,
            state: "disabled",
            environment: null,
        };
        plugin.activationGeneration += 1;
        plugin.sandbox?.dispose();
        plugin.sandbox = null;
        this.plugins.delete(pluginId);
        this.persist();
        return summary;
    }

    async setEnabled(pluginId: string, enabled: boolean): Promise<BrowserPluginSummary> {
        this.assertActive();
        const plugin = this.require(pluginId);
        plugin.activationGeneration += 1;
        plugin.enabled = enabled;
        if (enabled) {
            await this.activate(plugin);
            if (this.disposed || this.plugins.get(pluginId) !== plugin) {
                throw new Error(`Browser plugin ${pluginId} is no longer installed.`);
            }
            if (plugin.state === "ready") plugin.lastReloadDiff = null;
        } else {
            plugin.sandbox?.dispose();
            plugin.sandbox = null;
            plugin.state = "disabled";
            plugin.environment = null;
            plugin.error = "";
        }
        this.persist();
        return this.summarize(plugin);
    }

    failPlugin(pluginId: string, error: unknown): void {
        if (this.disposed) return;
        const plugin = this.plugins.get(pluginId);
        if (!plugin) return;
        this.fail(plugin, error);
    }

    async invoke(pluginId: string, contributionId: string, context: unknown): Promise<BrowserPluginInvokeResult> {
        this.assertActive();
        const plugin = this.require(pluginId);
        if (!plugin.enabled) throw new Error("Plugin is disabled.");
        if (!plugin.sandbox) await this.activate(plugin);
        const contribution = [
            ...plugin.manifest.contributes.commands,
            ...plugin.manifest.contributes.panels,
        ].find((item) => item.id === contributionId);
        if (!contribution) throw new Error("Plugin contribution is not declared by its manifest.");
        try {
            const result = validateBrowserPluginInvokeResult(await plugin.sandbox!.invoke(
                contributionId,
                plugin.manifest.permissions.includes("project.read") ? context : {},
            ));
            if (result.commands?.length && !plugin.manifest.permissions.includes("project.write")) {
                throw new Error("Plugin returned commands without project.write permission.");
            }
            if (result.panel && !plugin.manifest.permissions.includes("ui.panel")) {
                throw new Error("Plugin returned a panel without ui.panel permission.");
            }
            return result;
        } catch (error) {
            this.fail(plugin, error);
            throw error;
        }
    }

    dispose(): void {
        if (this.disposed) return;
        this.disposed = true;
        for (const plugin of this.plugins.values()) {
            plugin.activationGeneration += 1;
            plugin.sandbox?.dispose();
        }
        this.plugins.clear();
    }

    private async activate(plugin: BrowserPluginRecord): Promise<void> {
        const generation = ++plugin.activationGeneration;
        plugin.sandbox?.dispose();
        plugin.sandbox = null;
        plugin.error = "";
        try {
            const declaredExtensions = plugin.manifest.contributes.componentExtensions || [];
            if (declaredExtensions.length > 0) {
                for (const other of this.plugins.values()) {
                    if (other === plugin || !other.enabled || other.state !== "ready") continue;
                    const otherIds = new Set((other.manifest.contributes.componentExtensions || []).map((ext) => ext.id));
                    const collision = declaredExtensions.find((ext) => otherIds.has(ext.id));
                    if (collision) {
                        throw new Error(
                            `Component extension "${collision.id}" is already registered by plugin "${other.manifest.id}".`,
                        );
                    }
                }
            }
            const sandbox = await BrowserPluginSandbox.create(plugin.source, plugin.manifest);
            if (
                this.disposed
                || !plugin.enabled
                || plugin.activationGeneration !== generation
                || this.plugins.get(plugin.manifest.id) !== plugin
            ) {
                sandbox.dispose();
                if (this.disposed) throw new Error("Browser plugin host was disposed during activation.");
                return;
            }
            plugin.sandbox = sandbox;
            plugin.environment = sandbox.environment;
            plugin.state = "ready";
        } catch (error) {
            if (
                !this.disposed
                && plugin.activationGeneration === generation
                && this.plugins.get(plugin.manifest.id) === plugin
            ) {
                this.fail(plugin, error);
            }
            throw error;
        }
    }

    private fail(plugin: BrowserPluginRecord, error: unknown): void {
        plugin.activationGeneration += 1;
        plugin.sandbox?.dispose();
        plugin.sandbox = null;
        plugin.enabled = false;
        plugin.state = "error";
        plugin.environment = null;
        plugin.error = clampErrorMessage(error, "Browser plugin failed.");
        this.persist();
    }

    private require(pluginId: string): BrowserPluginRecord {
        const plugin = this.plugins.get(pluginId);
        if (!plugin) throw new Error(`Browser plugin ${pluginId} is not installed.`);
        return plugin;
    }

    private assertActive(): void {
        if (this.disposed) throw new Error("Browser plugin host is disposed.");
    }

    private restore(): boolean {
        let values: unknown[] = [];
        let removedBuiltIn = false;
        try {
            const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
            values = Array.isArray(parsed) ? parsed : [];
        } catch {
            values = [];
        }
        for (const value of values) {
            try {
                const persisted = object(value);
                const manifest = parseBrowserPluginManifest(persisted.manifest);
                if (manifest.id === REMOVED_BUILT_IN_PLUGIN_ID) {
                    removedBuiltIn = true;
                    continue;
                }
                const manifestUrl = browserUrl(persisted.manifestUrl, "manifestUrl");
                const source = typeof persisted.source === "string" ? persisted.source : "";
                if (!source || new TextEncoder().encode(source).byteLength > MAX_ENTRY_BYTES) continue;
                if (this.plugins.size >= MAX_INSTALLED_PLUGINS) break;
                this.plugins.set(manifest.id, {
                    manifestUrl,
                    manifest,
                    source,
                    enabled: persisted.enabled === true,
                    state: "disabled",
                    environment: null,
                    error: "",
                    lastReloadDiff: null,
                    sandbox: null,
                    activationGeneration: 0,
                });
            } catch {
                // Ignore invalid persisted plugin records.
            }
        }
        return removedBuiltIn;
    }

    private persist(): void {
        if (this.disposed) return;
        try {
            const values: PersistedBrowserPlugin[] = [...this.plugins.values()].map((plugin) => ({
                manifestUrl: plugin.manifestUrl,
                manifest: plugin.manifest,
                source: plugin.source,
                enabled: plugin.enabled,
            }));
            localStorage.setItem(STORAGE_KEY, JSON.stringify(values));
        } catch {
            // Plugin persistence is optional; the active sandbox remains usable.
        }
    }
}

async function fetchPluginResource(url: string, label: string): Promise<Response> {
    const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timeoutId = controller
        ? setTimeout(() => controller.abort(new Error(`${label} request timed out.`)), FETCH_TIMEOUT_MS)
        : null;
    try {
        const response = await fetch(url, {
            cache: "no-store",
            credentials: "omit",
            ...(controller ? { signal: controller.signal } : {}),
        });
        if (!response.ok) throw new Error(`${label} request failed: ${response.status}.`);
        if (response.url) browserUrl(response.url, `${label} URL`);
        return response;
    } catch (error) {
        if (controller?.signal.aborted) {
            throw new Error(`${label} request timed out.`);
        }
        throw error;
    } finally {
        if (timeoutId !== null) clearTimeout(timeoutId);
    }
}

async function readResponseTextWithLimit(
    response: Response,
    maxBytes: number,
    tooLargeMessage: string,
): Promise<string> {
    const contentLengthHeader = response.headers?.get?.("content-length");
    if (contentLengthHeader) {
        const declared = Number(contentLengthHeader);
        if (Number.isFinite(declared) && declared > maxBytes) {
            await response.body?.cancel?.().catch(() => undefined);
            throw new Error(tooLargeMessage);
        }
    }
    const reader = response.body?.getReader?.();
    if (!reader) {
        const text = await response.text();
        if (new TextEncoder().encode(text).byteLength > maxBytes) throw new Error(tooLargeMessage);
        return text;
    }
    const chunks: Uint8Array[] = [];
    let totalBytes = 0;
    try {
        while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            if (!value) continue;
            totalBytes += value.byteLength;
            if (totalBytes > maxBytes) {
                await reader.cancel().catch(() => undefined);
                throw new Error(tooLargeMessage);
            }
            chunks.push(value);
        }
    } finally {
        reader.releaseLock?.();
    }
    const combined = new Uint8Array(totalBytes);
    let offset = 0;
    for (const chunk of chunks) {
        combined.set(chunk, offset);
        offset += chunk.byteLength;
    }
    return new TextDecoder().decode(combined);
}

async function loadBrowserPlugin(manifestUrlValue: string): Promise<PersistedBrowserPlugin> {
    const manifestUrl = browserUrl(manifestUrlValue, "manifest URL");
    const manifestResponse = await fetchPluginResource(manifestUrl, "Plugin manifest");
    const effectiveManifestUrl = manifestResponse.url ? browserUrl(manifestResponse.url, "manifest URL") : manifestUrl;
    const manifestOrigin = new URL(effectiveManifestUrl).origin;
    const manifestText = await readResponseTextWithLimit(
        manifestResponse,
        MAX_MANIFEST_BYTES,
        "Plugin manifest is too large.",
    );
    const manifest = parseBrowserPluginManifest(JSON.parse(manifestText));
    const entryUrl = browserUrl(new URL(manifest.entry, effectiveManifestUrl).href, "entry URL");
    if (new URL(entryUrl).origin !== manifestOrigin) {
        throw new Error("Plugin entry URL must share the same origin as its manifest URL.");
    }
    const sourceResponse = await fetchPluginResource(entryUrl, "Plugin entry");
    if (sourceResponse.url && new URL(browserUrl(sourceResponse.url, "entry URL")).origin !== manifestOrigin) {
        throw new Error("Plugin entry URL must share the same origin as its manifest URL.");
    }
    const source = await readResponseTextWithLimit(
        sourceResponse,
        MAX_ENTRY_BYTES,
        "Plugin entry is empty or too large.",
    );
    if (!source) throw new Error("Plugin entry is empty or too large.");
    return { manifestUrl, manifest, source, enabled: false };
}

function isLoopbackHost(hostname: string): boolean {
    const normalized = hostname.toLowerCase();
    return normalized === "localhost" || normalized === "127.0.0.1" || normalized === "[::1]" || normalized === "::1";
}

function browserUrl(value: unknown, field: string): string {
    if (typeof value !== "string" || !value.trim()) throw new Error(`${field} is required.`);
    const url = new URL(value, window.location.href);
    if (url.protocol === "https:") return url.href;
    if (url.protocol === "http:" && isLoopbackHost(url.hostname)) return url.href;
    throw new Error(`${field} must use HTTPS (HTTP is only allowed on localhost).`);
}

class BrowserPluginSandbox {
    readonly environment: { dom: boolean; opfs: boolean };
    private readonly frame: HTMLIFrameElement;
    private readonly token: string;
    private readonly pending = new Map<string, {
        resolve(value: unknown): void;
        reject(error: Error): void;
        timeout: number;
    }>();
    private readonly listener: (event: MessageEvent) => void;

    private constructor(frame: HTMLIFrameElement, token: string, environment: { dom: boolean; opfs: boolean }) {
        this.frame = frame;
        this.token = token;
        this.environment = environment;
        this.listener = (event) => this.onMessage(event);
        window.addEventListener("message", this.listener);
    }

    static async create(source: string, manifest: BrowserPluginManifest): Promise<BrowserPluginSandbox> {
        const frame = document.createElement("iframe");
        frame.sandbox.add("allow-scripts");
        frame.style.display = "none";
        frame.setAttribute("aria-hidden", "true");
        const token = crypto.randomUUID();
        const ready = waitForSandboxReady(frame, token, manifest);
        frame.srcdoc = sandboxDocument(token, source);
        document.body.appendChild(frame);
        const environment = await ready;
        return new BrowserPluginSandbox(frame, token, environment);
    }

    invoke(contributionId: string, context: unknown): Promise<unknown> {
        const requestId = crypto.randomUUID();
        return new Promise((resolve, reject) => {
            const timeout = window.setTimeout(() => {
                this.pending.delete(requestId);
                reject(new Error(`Plugin contribution ${contributionId} timed out.`));
            }, REQUEST_TIMEOUT_MS);
            this.pending.set(requestId, { resolve, reject, timeout });
            this.frame.contentWindow?.postMessage({
                token: this.token,
                payload: { type: "invoke", requestId, contributionId, context },
            }, "*");
        });
    }

    dispose(): void {
        window.removeEventListener("message", this.listener);
        for (const pending of this.pending.values()) {
            window.clearTimeout(pending.timeout);
            pending.reject(new Error("Plugin sandbox was disposed."));
        }
        this.pending.clear();
        this.frame.remove();
    }

    private onMessage(event: MessageEvent): void {
        if (event.source !== this.frame.contentWindow) return;
        const envelope = isRecord(event.data) ? event.data : null;
        if (!envelope || envelope.token !== this.token) return;
        if (!isRecord(envelope.payload)) return;
        const payload = envelope.payload;
        if (payload.type !== "result" || typeof payload.requestId !== "string") return;
        const pending = this.pending.get(payload.requestId);
        if (!pending) return;
        this.pending.delete(payload.requestId);
        window.clearTimeout(pending.timeout);
        if (payload.ok === true) pending.resolve(payload.result);
        else pending.reject(new Error(clampErrorMessage(payload.error, "Plugin command failed.")));
    }
}

function waitForSandboxReady(
    frame: HTMLIFrameElement,
    token: string,
    manifest: BrowserPluginManifest,
): Promise<{ dom: boolean; opfs: boolean }> {
    return new Promise((resolve, reject) => {
        const timeout = window.setTimeout(() => finish(new Error("Plugin activation timed out.")), REQUEST_TIMEOUT_MS);
        const finish = (error: Error | null, environment?: { dom: boolean; opfs: boolean }): void => {
            window.clearTimeout(timeout);
            window.removeEventListener("message", onMessage);
            if (error) {
                frame.remove();
                reject(error);
            } else resolve(environment!);
        };
        const onMessage = (event: MessageEvent): void => {
            if (event.source !== frame.contentWindow) return;
            const envelope = isRecord(event.data) ? event.data : null;
            if (!envelope || envelope.token !== token) return;
            if (!isRecord(envelope.payload)) {
                finish(new Error("Plugin sandbox sent an invalid message."));
                return;
            }
            const payload = envelope.payload;
            if (payload.type === "fatal") {
                finish(new Error(clampErrorMessage(payload.error, "Plugin activation failed.")));
                return;
            }
            if (payload.type !== "ready") return;
            const commands = Array.isArray(payload.commands) ? payload.commands.map(String).sort() : [];
            const panels = Array.isArray(payload.panels) ? payload.panels.map(String).sort() : [];
            const expectedCommands = manifest.contributes.commands.map((item) => item.id).sort();
            const expectedPanels = manifest.contributes.panels.map((item) => item.id).sort();
            if (commands.join("\0") !== expectedCommands.join("\0") || panels.join("\0") !== expectedPanels.join("\0")) {
                finish(new Error("Plugin registrations do not match its manifest contributions."));
                return;
            }
            if (!isRecord(payload.environment)) {
                finish(new Error("Plugin sandbox reported an invalid environment."));
                return;
            }
            finish(null, { dom: payload.environment.dom === true, opfs: payload.environment.opfs === true });
        };
        window.addEventListener("message", onMessage);
    });
}

export function createPluginSandboxDocument(token: string, source: string): string {
    return sandboxDocument(token, source);
}

function sandboxDocument(token: string, source: string): string {
    const sourceBase64 = base64(source);
    const workerChannel = crypto.randomUUID();
    const hostOrigin = typeof window !== "undefined" && window.location?.origin && window.location.origin !== "null"
        ? window.location.origin
        : "*";
    const workerSource = `(async () => {
const channel = ${JSON.stringify(workerChannel)};
const post = self.postMessage.bind(self);
const send = payload => post({ channel, payload });
const dom = typeof document !== "undefined";
let opfs = false;
try { opfs = Boolean(await navigator.storage?.getDirectory?.()); } catch {}
for (const key of ["postMessage", "Worker", "SharedWorker", "importScripts"]) {
  try { Object.defineProperty(self, key, { value: undefined, writable: false, configurable: false }); } catch {}
}
const handlers = new Map();
const panels = new Map();
const moduleUrl = "data:text/javascript;base64,${sourceBase64}";
const validId = value => typeof value === "string" && /^[a-z][a-z0-9.-]+$/.test(value);
const api = Object.freeze({
  registerCommand(id, handler) {
    if (!validId(id) || typeof handler !== "function" || handlers.has(id)) throw new Error("Invalid plugin command registration.");
    handlers.set(id, handler);
  },
  registerPanel(id, handler) {
    if (!validId(id) || typeof handler !== "function" || panels.has(id)) throw new Error("Invalid plugin panel registration.");
    panels.set(id, handler);
  },
});
try {
  const plugin = await import(moduleUrl);
  if (typeof plugin.activate !== "function") throw new Error("Plugin entry must export activate(api).");
  await plugin.activate(api);
  send({ type: "ready", commands: [...handlers.keys()], panels: [...panels.keys()], environment: { dom, opfs } });
} catch (error) {
  send({ type: "fatal", error: error instanceof Error ? error.message : String(error) });
}
self.addEventListener("message", async event => {
  const message = event.data && typeof event.data === "object" ? event.data : {};
  if (message.type !== "invoke" || typeof message.requestId !== "string") return;
  try {
    const handler = handlers.get(message.contributionId) || panels.get(message.contributionId);
    if (!handler) throw new Error("Plugin contribution is not registered.");
    const result = await handler(message.context);
    send({ type: "result", requestId: message.requestId, ok: true, result });
  } catch (error) {
    send({ type: "result", requestId: message.requestId, ok: false, error: error instanceof Error ? error.message : String(error) });
  }
});
})();`;
    const workerBase64 = base64(workerSource);
    return `<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' blob: data:; worker-src blob:; connect-src 'none'; img-src 'none'; style-src 'none'">
<script>
const token = ${JSON.stringify(token)};
const workerChannel = ${JSON.stringify(workerChannel)};
const hostOrigin = ${JSON.stringify(hostOrigin)};
const workerSource = new TextDecoder().decode(Uint8Array.from(atob(${JSON.stringify(workerBase64)}), character => character.charCodeAt(0)));
const workerUrl = URL.createObjectURL(new Blob([workerSource], { type: "text/javascript" }));
const worker = new Worker(workerUrl);
URL.revokeObjectURL(workerUrl);
worker.onmessage = event => {
  if (event.data && event.data.channel === workerChannel) parent.postMessage({ token, payload: event.data.payload }, hostOrigin);
};
worker.onerror = event => parent.postMessage({ token, payload: { type: "fatal", error: event.message || "Plugin worker failed." } }, hostOrigin);
addEventListener("message", event => {
  if (event.source === parent && event.data?.token === token) worker.postMessage(event.data.payload);
});
</script>`;
}

function base64(value: string): string {
    const bytes = new TextEncoder().encode(value);
    let binary = "";
    for (const byte of bytes) binary += String.fromCharCode(byte);
    return btoa(binary);
}
