export interface ProjectQuickPresetEntry {
    label: string;
    value: string;
}

export interface ProjectQuickPresets {
    fontSizes: ProjectQuickPresetEntry[];
    fonts: ProjectQuickPresetEntry[];
    colors: ProjectQuickPresetEntry[];
}

export const PROJECT_SETTINGS_TAB_PAGES = {
    basic: "0",
    common: "1",
    quick: "2",
    adaptation: "4",
    branch: "7",
    i18n: "6",
    customprops: "5",
} as const;

export type ProjectSettingsTabId = keyof typeof PROJECT_SETTINGS_TAB_PAGES;

export const PROJECT_SETTINGS_PAGE_TO_TAB: Record<string, ProjectSettingsTabId> = {
    "0": "basic",
    "1": "common",
    "2": "quick",
    "4": "adaptation",
    "5": "customprops",
    "6": "i18n",
    "7": "branch",
};

export function normalizeHexColor(raw: unknown): string | null {
    const value = String(raw ?? "").trim();
    if (/^#[0-9a-f]{6}$/i.test(value)) return value.toLowerCase();
    if (/^#[0-9a-f]{3}$/i.test(value)) {
        return `#${value[1]}${value[1]}${value[2]}${value[2]}${value[3]}${value[3]}`.toLowerCase();
    }
    if (/^#[0-9a-f]{8}$/i.test(value)) {
        return `#${value.slice(3)}`.toLowerCase();
    }
    return null;
}

export function parseProjectQuickScheme(lines: unknown): ProjectQuickPresetEntry[] {
    if (!Array.isArray(lines)) return [];
    const entries: ProjectQuickPresetEntry[] = [];
    for (const rawLine of lines) {
        const trimmed = String(rawLine ?? "").trim();
        if (!trimmed) continue;
        const spaceIndex = trimmed.search(/\s+/);
        if (spaceIndex < 0) {
            entries.push({ label: trimmed, value: trimmed });
            continue;
        }
        const label = trimmed.slice(0, spaceIndex).trim();
        const value = trimmed.slice(spaceIndex).trim();
        if (!value) continue;
        entries.push({ label: label || value, value });
    }
    return entries;
}

export function readProjectQuickPresets(workingProject: unknown): ProjectQuickPresets {
    const common = (workingProject as {
        settings?: {
            common?: {
                fontSizeScheme?: unknown;
                fontScheme?: unknown;
                colorScheme?: unknown;
            };
        };
    } | null | undefined)?.settings?.common;
    const fontSizes = parseProjectQuickScheme(common?.fontSizeScheme)
        .filter((entry) => {
            const parsed = Number(entry.value);
            return Number.isFinite(parsed) && parsed > 0;
        })
        .map((entry) => ({
            label: entry.label === entry.value ? `${Number(entry.value)} px` : `${entry.label} (${Number(entry.value)})`,
            value: String(Number(entry.value)),
        }));
    const fonts = parseProjectQuickScheme(common?.fontScheme)
        .map((entry) => ({
            label: entry.label === entry.value ? entry.value : `${entry.label} (${entry.value})`,
            value: entry.value,
        }));
    const colors = parseProjectQuickScheme(common?.colorScheme)
        .flatMap((entry): ProjectQuickPresetEntry[] => {
            const normalized = normalizeHexColor(entry.value);
            if (!normalized) return [];
            return [{
                label: entry.label === entry.value ? normalized : `${entry.label} (${normalized})`,
                value: normalized,
            }];
        });
    return { fontSizes, fonts, colors };
}
