const HEX6_RE = /^#[0-9a-f]{6}$/i;
const HEX8_RE = /^#[0-9a-f]{8}$/i;

/**
 * Convert a FairyGUI/UAM color string (`#RRGGBB` or `#AARRGGBB`) into a color
 * accepted by Laya 3's graphics renderer (`#RRGGBB` or `#RRGGBBAA`).
 *
 * FairyGUI XML and OpenFairyGUI UAM store 8-digit hex colors in `#AARRGGBB`
 * order, whereas Laya 3 `Color.parse` interprets 8-digit hex as CSS `#RRGGBBAA`.
 */
export function fairyGuiColorToRuntimeColor(
    value: string | null | undefined,
    fallback = "#ffffff",
): string {
    const raw = typeof value === "string" ? value.trim() : "";
    if (!raw) return fallback;
    if (HEX6_RE.test(raw)) return raw;
    if (HEX8_RE.test(raw)) {
        const alpha = raw.slice(1, 3);
        const rgb = raw.slice(3, 9);
        if (alpha.toLowerCase() === "ff") return `#${rgb}`;
        return `#${rgb}${alpha}`;
    }
    if (/^rgba?\(/i.test(raw)) return raw;
    return fallback;
}

/**
 * Extract an opaque 6-digit `#RRGGBB` hex color from a FairyGUI/UAM color
 * (`#RRGGBB` or `#AARRGGBB`) for swatches, HTML `<input type="color">`, and
 * `GObject.color` / `titleColor` / `strokeColor`.
 */
export function fairyGuiColorToRgbHex(
    value: string | null | undefined,
    fallback = "#ffffff",
): string {
    const raw = typeof value === "string" ? value.trim() : "";
    if (!raw) return fallback;
    if (HEX6_RE.test(raw)) return raw;
    if (HEX8_RE.test(raw)) return `#${raw.slice(3, 9)}`;
    return fallback;
}

/**
 * Replace the RGB portion of a FairyGUI/UAM color while preserving its leading
 * `#AA` alpha channel when the original value is an 8-digit `#AARRGGBB` color.
 */
export function replaceFairyGuiColorRgb(
    originalValue: string | null | undefined,
    nextColor: string,
): string {
    const next = nextColor.trim();
    if (HEX8_RE.test(next)) return next;
    const orig = typeof originalValue === "string" ? originalValue.trim() : "";
    if (HEX8_RE.test(orig) && HEX6_RE.test(next)) {
        return `#${orig.slice(1, 3)}${next.slice(1)}`;
    }
    return next;
}
