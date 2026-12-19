export interface Scale9GridInsets {
    top: number;
    bottom: number;
    left: number;
    right: number;
}

export interface ImagePreviewLayout {
    scale: number;
    drawWidth: number;
    drawHeight: number;
    offsetX: number;
    offsetY: number;
    canvasWidth: number;
    canvasHeight: number;
}

export interface BitmapFontCharRecord {
    id: number;
    imageId: string;
    xoffset: number;
    yoffset: number;
    xadvance: number;
}

const IMAGE_ZOOM_FACTORS = [0, 1, 2, 4] as const;

export function computeImagePreviewLayout(
    containerWidth: number,
    containerHeight: number,
    imageWidth: number,
    imageHeight: number,
    zoomModeIndex: number,
): ImagePreviewLayout {
    const safeContainerW = Math.max(1, Math.round(containerWidth));
    const safeContainerH = Math.max(1, Math.round(containerHeight));
    const safeImageW = Math.max(1, Math.round(imageWidth));
    const safeImageH = Math.max(1, Math.round(imageHeight));
    const factor = IMAGE_ZOOM_FACTORS[zoomModeIndex] ?? 0;
    const scale = factor === 0
        ? Math.min(1, safeContainerW / safeImageW, safeContainerH / safeImageH)
        : factor;
    const drawWidth = Math.max(1, Math.round(safeImageW * scale));
    const drawHeight = Math.max(1, Math.round(safeImageH * scale));
    const canvasWidth = Math.max(safeContainerW, drawWidth);
    const canvasHeight = Math.max(safeContainerH, drawHeight);
    return {
        scale,
        drawWidth,
        drawHeight,
        offsetX: Math.max(0, Math.round((canvasWidth - drawWidth) / 2)),
        offsetY: Math.max(0, Math.round((canvasHeight - drawHeight) / 2)),
        canvasWidth,
        canvasHeight,
    };
}

export function clampScale9GridDrag(
    edge: "top" | "bottom" | "left" | "right",
    imageCoord: number,
    insets: Scale9GridInsets,
    imageWidth: number,
    imageHeight: number,
): Scale9GridInsets {
    const safeW = Math.max(1, Math.round(imageWidth));
    const safeH = Math.max(1, Math.round(imageHeight));
    const maxHorizontalSum = Math.max(0, safeW - 1);
    const maxVerticalSum = Math.max(0, safeH - 1);
    const next: Scale9GridInsets = {
        top: Math.max(0, Math.min(maxVerticalSum, Math.round(insets.top))),
        bottom: Math.max(0, Math.min(maxVerticalSum, Math.round(insets.bottom))),
        left: Math.max(0, Math.min(maxHorizontalSum, Math.round(insets.left))),
        right: Math.max(0, Math.min(maxHorizontalSum, Math.round(insets.right))),
    };
    const rounded = Math.round(imageCoord);
    if (edge === "left") {
        const maxLeft = Math.max(0, maxHorizontalSum - next.right);
        next.left = Math.max(0, Math.min(maxLeft, rounded));
    } else if (edge === "right") {
        const maxRight = Math.max(0, maxHorizontalSum - next.left);
        next.right = Math.max(0, Math.min(maxRight, safeW - rounded));
    } else if (edge === "top") {
        const maxTop = Math.max(0, maxVerticalSum - next.bottom);
        next.top = Math.max(0, Math.min(maxTop, rounded));
    } else {
        const maxBottom = Math.max(0, maxVerticalSum - next.top);
        next.bottom = Math.max(0, Math.min(maxBottom, safeH - rounded));
    }
    return next;
}

export function createBitmapFontCharRecord(
    charText: string,
    imageId: string,
    xadvance: number,
    xoffset = 0,
    yoffset = 0,
): { ok: true; record: BitmapFontCharRecord } | { ok: false; message: string } {
    const codePoints = Array.from(charText);
    if (codePoints.length !== 1) {
        return { ok: false, message: "请输入单个字符。" };
    }
    const codePoint = codePoints[0].codePointAt(0);
    if (!codePoint || codePoint <= 0 || codePoint > 0x10ffff) {
        return { ok: false, message: "字符编码无效。" };
    }
    if (!imageId.trim()) {
        return { ok: false, message: "请选择关联图片资源。" };
    }
    if (!Number.isInteger(xoffset) || !Number.isInteger(yoffset) || !Number.isInteger(xadvance)) {
        return { ok: false, message: "偏移与占位必须为整数。" };
    }
    return {
        ok: true,
        record: {
            id: codePoint,
            imageId: imageId.trim(),
            xoffset,
            yoffset,
            xadvance,
        },
    };
}

export function formatBitmapFontDocument(input: {
    size: number;
    defaultAdvance: number;
    resizable: boolean;
    colored: boolean;
    chars: BitmapFontCharRecord[];
    lineEnding?: "\n" | "\r\n";
}): string {
    const lineEnding = input.lineEnding ?? "\n";
    const charLines = input.chars.map(
        (item) => `char id=${item.id} img=${item.imageId} xoffset=${item.xoffset} yoffset=${item.yoffset} xadvance=${item.xadvance}`,
    );
    return [
        `info creator=UIBuilder${input.size ? ` size=${input.size}` : ""}`
            + `${input.resizable ? " resizable=true" : ""}`
            + `${input.colored ? " colored=true" : ""}`,
        ...(input.defaultAdvance ? [`common xadvance=${input.defaultAdvance}`] : []),
        ...charLines,
        "",
    ].join(lineEnding);
}
