import { readListProperties, readTextInputProperties } from "../commands/DisplayListReaders";
import type { UamDisplayNodeLike } from "../commands/AuthoringTransactionSupport";
import type {
    ComponentInstanceEditableProperties,
    DisplayNodeEditableProps,
    SetDisplayNodePropsCommand,
} from "../model/EditorCommand";
import { getOpenFairyGuiCoreUtilities } from "./OpenFairyGuiCoreBridge";

type JsonObject = Record<string, unknown>;

export interface BrowserLanguageEntry {
    name: string;
    nodeName: string;
    text: string;
}

export interface BrowserLanguageAuditEntry extends BrowserLanguageEntry {
    packageId: string;
    packageName: string;
    componentId: string;
    componentName: string;
    field: string;
}

export type BrowserLanguageAuditStatus = "translated" | "missing" | "empty" | "unchanged" | "extra";

export type BrowserLanguageAuditFilter = "all" | BrowserLanguageAuditStatus;

export interface BrowserLanguageAuditItem {
    name: string;
    status: BrowserLanguageAuditStatus;
    packageId: string;
    packageName: string;
    componentName: string;
    nodeName: string;
    field: string;
    sourceText: string;
    translatedText: string | null;
}

export interface BrowserLanguageAuditReport {
    totalSource: number;
    translated: number;
    missing: number;
    empty: number;
    unchanged: number;
    extra: number;
    coverageRatio: number;
    items: BrowserLanguageAuditItem[];
}

export interface BrowserLanguageGearUpdate {
    selector: { packageId: string; componentResourceId: string; displayNodeId: string };
    gears: unknown[];
}

function object(value: unknown): JsonObject {
    return value && typeof value === "object" && !Array.isArray(value) ? value as JsonObject : {};
}

function values(value: unknown): unknown[] {
    return Array.isArray(value) ? value : [];
}

function text(value: unknown): string {
    return typeof value === "string" ? value : "";
}

function isLocalizable(value: string): boolean {
    return Array.from(value).some((character) => (character.codePointAt(0) ?? 0) >= 65);
}

function appendAuditEntry(
    entries: BrowserLanguageAuditEntry[],
    location: {
        packageId: string;
        packageName: string;
        componentId: string;
        componentName: string;
        prefix: string;
        nodeName: string;
    },
    suffix: string,
    field: string,
    value: unknown,
): void {
    const source = text(value);
    if (!isLocalizable(source)) return;
    entries.push({
        name: `${location.prefix}${suffix ? `-${suffix}` : ""}`,
        nodeName: location.nodeName,
        text: source,
        packageId: location.packageId,
        packageName: location.packageName,
        componentId: location.componentId,
        componentName: location.componentName,
        field,
    });
}

export function collectBrowserLanguageAuditEntries(
    project: unknown,
    packageIds?: ReadonlySet<string>,
    ignoreDiscarded = true,
): BrowserLanguageAuditEntry[] {
    const entries: BrowserLanguageAuditEntry[] = [];
    for (const packageValue of values(object(project).packages)) {
        const pkg = object(packageValue);
        const packageId = text(pkg.id);
        if (!packageId || packageIds && !packageIds.has(packageId)) continue;
        const packageName = text(pkg.name) || packageId;
        const components = values(pkg.resources)
            .map(object)
            .filter((resource) => resource.kind === "component")
            .sort((left, right) => text(left.name).localeCompare(text(right.name)) || text(left.id).localeCompare(text(right.id)));
        for (const resource of components) {
            const resourceId = text(resource.id);
            if (!resourceId) continue;
            const componentName = text(resource.name) || resourceId;
            for (const nodeValue of values(object(resource.component).displayList)) {
                const node = object(nodeValue);
                const nodeId = text(node.id);
                if (!nodeId) continue;
                const location = {
                    packageId,
                    packageName,
                    componentId: resourceId,
                    componentName,
                    prefix: `${packageId}${resourceId}-${nodeId}`,
                    nodeName: text(node.name),
                };
                appendAuditEntry(entries, location, "tips", "tooltips", node.tooltips);

                if (["text", "richText", "textInput"].includes(text(node.kind))) {
                    if (!ignoreDiscarded || node.autoClearText !== true) appendAuditEntry(entries, location, "", "text", node.text);
                    if (node.kind === "textInput") appendAuditEntry(entries, location, "prompt", "promptText", node.promptText);
                }

                if (node.kind === "list" || node.kind === "tree") {
                    if (!ignoreDiscarded || node.autoClearItems !== true) {
                        values(node.listItems).forEach((itemValue, index) => {
                            const item = object(itemValue);
                            appendAuditEntry(entries, location, String(index), `listItem[${index}].title`, item.title);
                            appendAuditEntry(entries, location, `${index}-0`, `listItem[${index}].selectedTitle`, item.selectedTitle);
                        });
                    }
                }

                const instance = object(node.instanceProperties);
                const extensionType = text(instance.extensionType);
                if (node.kind === "component" && extensionType) {
                    appendAuditEntry(entries, location, "", "title", instance.title);
                    if (extensionType === "Button") appendAuditEntry(entries, location, "0", "selectedTitle", instance.selectedTitle);
                    if (extensionType === "Label") {
                        appendAuditEntry(entries, location, "prompt", "promptText", object(instance.inputSettings).promptText);
                    }
                    if (extensionType === "ComboBox") {
                        values(instance.items).forEach((itemValue, index) => {
                            appendAuditEntry(entries, location, String(index), `item[${index}].title`, object(itemValue).title);
                        });
                    }
                } else if (["button", "label", "comboBox"].includes(text(node.kind))) {
                    appendAuditEntry(entries, location, "", "title", node.title);
                    if (node.kind === "button") appendAuditEntry(entries, location, "0", "selectedTitle", node.selectedTitle);
                    if (node.kind === "comboBox") {
                        values(node.items).forEach((item, index) => appendAuditEntry(entries, location, String(index), `item[${index}]`, item));
                    }
                }

                for (const gearValue of values(node.gears)) {
                    const gear = object(gearValue);
                    if (gear.kind !== "text") continue;
                    values(gear.states).forEach((stateValue, index) => {
                        appendAuditEntry(entries, location, `texts_${index}`, `gearText[${index}]`, object(object(stateValue).value).text);
                    });
                    appendAuditEntry(entries, location, "texts_def", "gearText.default", object(gear.defaultValue).text);
                }
            }
        }
    }
    return entries;
}

export function collectBrowserLanguageEntries(
    project: unknown,
    packageIds?: ReadonlySet<string>,
    ignoreDiscarded = true,
): BrowserLanguageEntry[] {
    return collectBrowserLanguageAuditEntries(project, packageIds, ignoreDiscarded).map(({ name, nodeName, text: entryText }) => ({
        name,
        nodeName,
        text: entryText,
    }));
}

export function inspectBrowserLanguageCoverage(
    project: unknown,
    targetValues: ReadonlyMap<string, string>,
    packageIds?: ReadonlySet<string>,
    ignoreDiscarded = true,
): BrowserLanguageAuditReport {
    const sourceEntries = collectBrowserLanguageAuditEntries(project, packageIds, ignoreDiscarded);
    const sourceKeys = new Set<string>();
    const items: BrowserLanguageAuditItem[] = [];
    let translated = 0;
    let missing = 0;
    let empty = 0;
    let unchanged = 0;

    for (const entry of sourceEntries) {
        sourceKeys.add(entry.name);
        if (!targetValues.has(entry.name)) {
            missing += 1;
            items.push({
                name: entry.name,
                status: "missing",
                packageId: entry.packageId,
                packageName: entry.packageName,
                componentName: entry.componentName,
                nodeName: entry.nodeName,
                field: entry.field,
                sourceText: entry.text,
                translatedText: null,
            });
            continue;
        }
        const value = targetValues.get(entry.name) ?? "";
        if (value.trim() === "") {
            empty += 1;
            items.push({
                name: entry.name,
                status: "empty",
                packageId: entry.packageId,
                packageName: entry.packageName,
                componentName: entry.componentName,
                nodeName: entry.nodeName,
                field: entry.field,
                sourceText: entry.text,
                translatedText: value,
            });
            continue;
        }
        if (value === entry.text) {
            unchanged += 1;
            items.push({
                name: entry.name,
                status: "unchanged",
                packageId: entry.packageId,
                packageName: entry.packageName,
                componentName: entry.componentName,
                nodeName: entry.nodeName,
                field: entry.field,
                sourceText: entry.text,
                translatedText: value,
            });
            continue;
        }
        translated += 1;
        items.push({
            name: entry.name,
            status: "translated",
            packageId: entry.packageId,
            packageName: entry.packageName,
            componentName: entry.componentName,
            nodeName: entry.nodeName,
            field: entry.field,
            sourceText: entry.text,
            translatedText: value,
        });
    }

    let extra = 0;
    const packagePrefixes = packageIds ? [...packageIds] : null;
    for (const [name, value] of targetValues.entries()) {
        if (sourceKeys.has(name)) continue;
        if (packagePrefixes && !packagePrefixes.some((id) => name.startsWith(id))) continue;
        extra += 1;
        items.push({
            name,
            status: "extra",
            packageId: "",
            packageName: "语言文件",
            componentName: "-",
            nodeName: "-",
            field: "unused",
            sourceText: "",
            translatedText: value,
        });
    }

    const totalSource = sourceEntries.length;
    return {
        totalSource,
        translated,
        missing,
        empty,
        unchanged,
        extra,
        coverageRatio: totalSource === 0 ? 1 : translated / totalSource,
        items,
    };
}

const AUDIT_STATUS_LABELS: Record<BrowserLanguageAuditStatus, string> = {
    translated: "已译",
    missing: "缺失",
    empty: "空值",
    unchanged: "同源文",
    extra: "冗余",
};

export function formatBrowserLanguageAuditSummary(
    report: BrowserLanguageAuditReport,
    sourceOnly = false,
): string {
    if (sourceOnly) {
        return `共 ${report.totalSource} 条可本地化字符串（当前仅预览源工程条目）`;
    }
    const percent = Math.round(report.coverageRatio * 100);
    return `共 ${report.totalSource} 条 · 已译 ${report.translated}（${percent}%）· 缺失 ${report.missing} · 空值 ${report.empty} · 同源文 ${report.unchanged} · 冗余 ${report.extra}`;
}

export function formatBrowserLanguageAuditItemLine(
    item: BrowserLanguageAuditItem,
    sourceOnly = false,
): string {
    const location = item.status === "extra"
        ? item.name
        : `${item.packageName}/${item.componentName}/${item.nodeName || item.name} (${item.field})`;
    const compact = (value: string): string => value.replace(/\r?\n/g, "\\n");
    if (sourceOnly) {
        return `[源文] ${location} · ${item.name} = ${compact(item.sourceText)}`;
    }
    const badge = AUDIT_STATUS_LABELS[item.status];
    if (item.status === "missing") {
        return `[${badge}] ${location} · ${item.name} | 源文：${compact(item.sourceText)}`;
    }
    if (item.status === "extra") {
        return `[${badge}] ${item.name} | 译文：${compact(item.translatedText ?? "")}`;
    }
    return `[${badge}] ${location} · ${item.name} | ${compact(item.sourceText)} => ${compact(item.translatedText ?? "")}`;
}

export function formatBrowserLanguageAuditCopyText(
    title: string,
    report: BrowserLanguageAuditReport,
    filter: BrowserLanguageAuditFilter = "all",
    sourceOnly = false,
): string {
    const filtered = filter === "all"
        ? report.items
        : report.items.filter((item) => item.status === filter);
    const lines = [
        title,
        formatBrowserLanguageAuditSummary(report, sourceOnly),
        "",
        ...filtered.map((item) => formatBrowserLanguageAuditItemLine(item, sourceOnly)),
    ];
    return lines.join("\n");
}

export function readBrowserLanguageValues(xml: string): Map<string, string> {
    if (xml.length > 8 * 1024 * 1024) throw new Error("Language file exceeds the 8 MiB browser limit.");
    const upstreamParseStringsXml = getOpenFairyGuiCoreUtilities().parseStringsXml;
    if (typeof upstreamParseStringsXml === "function") {
        const parsed = upstreamParseStringsXml(xml);
        const result = new Map<string, string>();
        for (const entry of parsed.entries) {
            if (entry.key) result.set(entry.key, entry.value);
        }
        return result;
    }
    const document = new DOMParser().parseFromString(xml, "application/xml");
    if (document.querySelector("parsererror") || document.documentElement.localName !== "resources") {
        throw new Error("Language file is not valid <resources> XML.");
    }
    const result = new Map<string, string>();
    for (const element of Array.from(document.documentElement.children)) {
        if (element.localName !== "string") continue;
        const name = element.getAttribute("name") || "";
        if (name) result.set(name, element.textContent || "");
    }
    return result;
}

export function createBrowserLanguageXml(
    project: unknown,
    preservedValues: ReadonlyMap<string, string> = new Map(),
    packageIds?: ReadonlySet<string>,
    ignoreDiscarded = true,
): string {
    const entries = collectBrowserLanguageAuditEntries(project, packageIds, ignoreDiscarded);
    const upstreamSerializeStringsXml = getOpenFairyGuiCoreUtilities().serializeStringsXml;
    if (typeof upstreamSerializeStringsXml === "function") {
        return upstreamSerializeStringsXml(
            entries.map((entry) => ({
                key: entry.name,
                value: preservedValues.get(entry.name) ?? entry.text,
                packageName: entry.packageName,
                componentName: entry.componentName,
                nodeName: entry.nodeName,
            })),
            { includeComments: true, includeNodeNameAttr: true },
        );
    }
    const rows = entries.map((entry) => {
        const value = preservedValues.get(entry.name) ?? entry.text;
        return `  <string name="${escapeXml(entry.name)}" mz="${escapeXml(entry.nodeName)}">${escapeXml(value)}</string>`;
    });
    return `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n${rows.join("\n")}\n</resources>\n`;
}

export function createBrowserLanguageCommands(
    project: unknown,
    importedValues: ReadonlyMap<string, string>,
    packageIds?: ReadonlySet<string>,
): { commands: SetDisplayNodePropsCommand[]; gearUpdates: BrowserLanguageGearUpdate[]; matched: number } {
    const commands: SetDisplayNodePropsCommand[] = [];
    const gearUpdates: BrowserLanguageGearUpdate[] = [];
    const matchedNames = new Set<string>();
    for (const packageValue of values(object(project).packages)) {
        const pkg = object(packageValue);
        const packageId = text(pkg.id);
        if (!packageId || packageIds && !packageIds.has(packageId)) continue;
        for (const resourceValue of values(pkg.resources)) {
            const resource = object(resourceValue);
            if (resource.kind !== "component") continue;
            const componentResourceId = text(resource.id);
            if (!componentResourceId) continue;
            for (const nodeValue of values(object(resource.component).displayList)) {
                const node = object(nodeValue) as UamDisplayNodeLike;
                const displayNodeId = text(node.id);
                if (!displayNodeId) continue;
                const prefix = `${packageId}${componentResourceId}-${displayNodeId}`;
                const props: DisplayNodeEditableProps = {};
                const imported = (suffix: string): string | undefined => {
                    const name = `${prefix}${suffix ? `-${suffix}` : ""}`;
                    const value = importedValues.get(name);
                    if (value !== undefined) matchedNames.add(name);
                    return value;
                };
                const tooltips = imported("tips");
                if (tooltips !== undefined) props.tooltips = tooltips;
                if (["text", "richText", "textInput"].includes(text(node.kind))) {
                    const value = imported("");
                    if (value !== undefined) props.text = value;
                    if (node.kind === "textInput") {
                        const promptText = imported("prompt");
                        if (promptText !== undefined) props.textInputProperties = {
                            ...readTextInputProperties(node),
                            promptText,
                        };
                    }
                }
                if (node.kind === "list" || node.kind === "tree") {
                    const listProperties = readListProperties(node);
                    let changed = false;
                    listProperties.listItems = listProperties.listItems.map((item, index) => {
                        const title = imported(String(index));
                        const selectedTitle = imported(`${index}-0`);
                        changed ||= title !== undefined || selectedTitle !== undefined;
                        return {
                            ...item,
                            title: title ?? item.title,
                            selectedTitle: selectedTitle ?? item.selectedTitle,
                        };
                    });
                    if (changed) props.listProperties = listProperties;
                }
                const instance = object(node.instanceProperties);
                const extensionType = text(instance.extensionType);
                if (node.kind === "component" && extensionType) {
                    const next = structuredClone(instance);
                    let changed = false;
                    const set = (key: string, suffix: string): void => {
                        const value = imported(suffix);
                        if (value === undefined) return;
                        next[key] = value;
                        changed = true;
                    };
                    set("title", "");
                    if (extensionType === "Button") set("selectedTitle", "0");
                    if (extensionType === "Label") {
                        const promptValue = imported("prompt");
                        if (promptValue !== undefined) {
                            const existing = instance.inputSettings && typeof instance.inputSettings === "object"
                                ? object(instance.inputSettings)
                                : null;
                            const hasOtherInput = Boolean(
                                existing
                                && (
                                    (typeof existing.restrict === "string" && existing.restrict !== null)
                                    || (typeof existing.maxLength === "number" && existing.maxLength !== 0)
                                    || (typeof existing.keyboardType === "number" && existing.keyboardType !== 0)
                                    || existing.password === true
                                ),
                            );
                            next.inputSettings = promptValue.length > 0 || hasOtherInput
                                ? {
                                    restrict: typeof existing?.restrict === "string" ? existing.restrict : null,
                                    maxLength: typeof existing?.maxLength === "number" ? existing.maxLength : 0,
                                    keyboardType: typeof existing?.keyboardType === "number" ? existing.keyboardType : 0,
                                    password: existing?.password === true,
                                    promptText: promptValue,
                                }
                                : null;
                            changed = true;
                        }
                    }
                    if (extensionType === "ComboBox" && Array.isArray(next.items)) {
                        next.items = next.items.map((itemValue, index) => {
                            const title = imported(String(index));
                            if (title === undefined) return itemValue;
                            changed = true;
                            return { ...object(itemValue), title };
                        });
                    }
                    if (changed) props.componentInstanceProperties = next as unknown as ComponentInstanceEditableProperties;
                }
                const selector = { packageId, componentResourceId, displayNodeId };
                const gears = structuredClone(values(node.gears));
                let gearsChanged = false;
                for (const gearValue of gears) {
                    const gear = object(gearValue);
                    if (gear.kind !== "text") continue;
                    const states = values(gear.states);
                    states.forEach((stateValue, index) => {
                        const value = imported(`texts_${index}`);
                        if (value === undefined) return;
                        const state = object(stateValue);
                        state.value = { ...object(state.value), text: value };
                        gearsChanged = true;
                    });
                    const defaultValue = imported("texts_def");
                    if (defaultValue !== undefined) {
                        gear.defaultValue = { ...object(gear.defaultValue), text: defaultValue };
                        gearsChanged = true;
                    }
                }
                if (Object.keys(props).length) commands.push({ kind: "setDisplayNodeProps", selector, props });
                if (gearsChanged) gearUpdates.push({ selector, gears });
            }
        }
    }
    return { commands, gearUpdates, matched: matchedNames.size };
}

export function normalizeBrowserLanguagePath(value: string): string {
    if (!value || value.includes("\0") || /^[\\/]/.test(value) || /^[A-Za-z]:/.test(value)) {
        throw new Error("Language file path must be relative to the project root.");
    }
    const parts = value.replace(/\\/g, "/").split("/");
    if (parts.some((part) => !part || part === "." || part === "..")) {
        throw new Error("Language file path contains an unsafe segment.");
    }
    const path = parts.join("/");
    if (!path.toLowerCase().endsWith(".xml")) throw new Error("Language file path must end with .xml.");
    return path;
}

function escapeXml(value: string): string {
    return value
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&apos;");
}
