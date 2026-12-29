import { findResource } from "../commands/AuthoringTransactionSupport";
import {
    MAX_BROWSER_IMAGE_SOURCE_BYTES,
    MAX_BROWSER_IMAGE_SOURCE_PIXELS,
    detectImageSourceFormat,
    findOpaqueBounds,
    getPackageMaxAtlasIndex,
    imageSourceFormatFromFileName,
    prepareReplaceImageSource,
    prepareSetImageResourceProps,
    probeImageSourceDimensions,
    readImageResourceProps,
} from "../commands/HighRiskAuthoringTransactions";
import type { ImageResourceEditableProps } from "../model/EditorCommand";
import { pickBrowserFile } from "../services/BrowserProjectImport";
import {
    addDialogBackground,
    bindModalDialogLifecycle,
    createInspectorButton,
    createTimelineComboBox,
    reflowNestedGroups,
} from "../ui/EditorFormControls";
import {
    clampScale9GridDrag,
    computeImagePreviewLayout,
    type Scale9GridInsets,
} from "../runtime/ResourceEditorHelpers";
import {
    createScale9Guide,
    detectImageMimeType,
    encodeCanvasPng,
    prepareSafeSvgImage,
    releaseLayaObjectUrl,
    type ResourceEditorContext,
} from "./ResourceEditorShared";
import {
    clearEditorCursor,
    clearEditorCursorOwner,
    EDITOR_CURSORS,
    setEditorCursor,
} from "../runtime/EditorCursorManager";

const SCALE9_GUIDE_CURSOR_OWNER = "image-scale9-guide";

export function showImageEditor(options: ResourceEditorContext): void {
    const resource = options.resource;
    const selectedPackage = options.selectedPackage;
    const liveResource = resource && selectedPackage
        ? findResource(options.getWorkingProject(), {
            packageId: selectedPackage.id,
            resourceId: resource.id,
        })
        : null;
    if (!resource || !selectedPackage || resource.type !== "ImageResource" || liveResource?.kind !== "image") {
        options.setStatus("Image editor unavailable: choose an image resource.");
        return;
    }

    const current = readImageResourceProps(liveResource);
    const width = Number(liveResource.dimensions?.width || 0);
    const height = Number(liveResource.dimensions?.height || 0);
    const initialGrid = current.scale9Grid || [
        Math.floor(width / 3),
        Math.floor(height / 3),
        Math.max(1, Math.floor(width / 3)),
        Math.max(1, Math.floor(height / 3)),
    ] as [number, number, number, number];

    options.getActiveDialog()?.dispose();
    const dialog = new fgui.Window();
    dialog.modal = true;
    dialog.name = "desktopImageEditDialog";
    const content = fgui.UIPackage.createObject("Builder", "ImageEditDialog").asCom;
    addDialogBackground(content);
    dialog.contentPane = content;
    const frame = content.getChild("frame");
    if (frame) frame.asLabel.title = `${resource.name || resource.id} - 图片属性`;

    const widthInput = content.getChild("width").asLabel;
    const heightInput = content.getChild("height").asLabel;
    widthInput.title = String(width);
    heightInput.title = String(height);
    widthInput.enabled = false;
    heightInput.enabled = false;
    content.getChild("fileSize").text = liveResource.sourceBytes instanceof Uint8Array
        ? `${liveResource.sourceBytes.byteLength} bytes`
        : "Not hydrated";

    const scaleController = content.getController("scaleOption");
    scaleController.selectedIndex = current.scaleOption;
    const grid0 = content.getChild("grid0").asLabel;
    const grid1 = content.getChild("grid1").asLabel;
    const grid2 = content.getChild("grid2").asLabel;
    const grid3 = content.getChild("grid3").asLabel;
    grid0.title = String(initialGrid[1]);
    grid1.title = String(Math.max(0, height - initialGrid[1] - initialGrid[3]));
    grid2.title = String(initialGrid[0]);
    grid3.title = String(Math.max(0, width - initialGrid[0] - initialGrid[2]));

    const tileController = content.getController("tileGrid");
    tileController.selectedIndex = current.tileGridIndice === 0 ? 0 : 1;
    for (let index = 0; index < 5; index += 1) {
        const tileCheck = content.getChild(`gridTile${index}`).asButton;
        tileCheck.title = "";
        tileCheck.selected = (current.tileGridIndice & (1 << index)) !== 0;
    }
    const smoothing = content.getChild("smoothing").asButton;
    smoothing.title = "";
    smoothing.selected = current.smoothing;
    const duplicatePadding = content.getChild("duplicatePadding").asButton;
    duplicatePadding.selected = current.duplicatePadding;

    const quality = content.getChild("qualityOption").asComboBox;
    const qualityValues = ["", "source", "custom"];
    quality.items = ["默认", "使用原始数据", "自定义"];
    quality.values = [...qualityValues];
    if (current.qualityOption && !qualityValues.includes(current.qualityOption)) {
        quality.items = [...quality.items, `当前：${current.qualityOption}`];
        quality.values = [...quality.values, current.qualityOption];
    }
    quality.selectedIndex = Math.max(0, quality.values.indexOf(current.qualityOption));
    content.getController("qualityOption").selectedIndex = quality.selectedIndex;
    const qualityValue = content.getChild("quality").asLabel;
    qualityValue.title = String(current.quality);
    qualityValue.enabled = quality.value === "custom";
    quality.on(fgui.Events.STATE_CHANGED, options.eventOwner, () => {
        content.getController("qualityOption").selectedIndex = quality.selectedIndex;
        qualityValue.enabled = quality.value === "custom";
    });

    const atlas = content.getChild("atlas").asComboBox;
    const atlasValues = ["", "alone", "alone_npot", "alone_mof", ...Array.from({ length: 11 }, (_, index) => String(index))];
    atlas.items = ["默认", "单独打包", "单独打包 (NPOT)", "单独打包 (4 的倍数)", ...Array.from({ length: 11 }, (_, index) => `图集页 ${index}`)];
    atlas.values = [...atlasValues];
    if (current.textureSetMode && !atlasValues.includes(current.textureSetMode)) {
        atlas.items = [...atlas.items, `当前：${current.textureSetMode}`];
        atlas.values = [...atlas.values, current.textureSetMode];
    }
    atlas.selectedIndex = Math.max(0, atlas.values.indexOf(current.textureSetMode));
    const reflowImageGroups = (): void => {
        const scaleMode = content.getController("scaleOption").selectedIndex;
        const nineSliceVisible = scaleMode === 1;
        const tileGridVisible = nineSliceVisible && tileController.selectedIndex === 1;
        const atlasVisible = content.getController("noAtlas").selectedIndex === 0;
        for (const groupName of ["n113", "n73", "n62", "n60", "n110", "n28", "n112", "n72"]) {
            const group = content.getChild(groupName) as unknown as { layout?: number } | null;
            if (group && typeof group.layout === "number") group.layout = 0;
        }
        const nineSliceControls = ["n6", "n7", "n8", "n9", "n10", "n11", "n12", "n13", "grid0", "grid1", "grid2", "grid3", "tileGrid"];
        const tileGridControls = [
            "n46", "n47", "n48", "n49", "n50", "n51", "n52", "n53", "n54", "n61",
            "gridTile0", "gridTile1", "gridTile2", "gridTile3", "gridTile4",
        ];
        for (const name of nineSliceControls) {
            const child = content.getChild(name);
            if (child) child.visible = nineSliceVisible;
        }
        for (const name of tileGridControls) {
            const child = content.getChild(name);
            if (child) child.visible = tileGridVisible;
        }
        const sections: Array<{ members: string[]; visible: boolean }> = [
            { members: ["n1", "width", "height", "n3", "fileSize", "n27", "n79", "n80", "n81"], visible: true },
            { members: nineSliceControls, visible: nineSliceVisible },
            { members: tileGridControls, visible: tileGridVisible },
            { members: ["n32", "smoothing", "n17", "qualityOption", "quality"], visible: true },
            { members: ["n19", "atlas", "duplicatePadding", "n74", "disableTrim", "n117"], visible: atlasVisible },
        ];
        let curY = 28;
        for (const section of sections) {
            if (!section.visible) continue;
            const nodes = section.members
                .map((name) => content.getChild(name))
                .filter((child): child is fgui.GObject => Boolean(child));
            let minY = Number.POSITIVE_INFINITY;
            let maxBottom = Number.NEGATIVE_INFINITY;
            for (const node of nodes) {
                minY = Math.min(minY, node.y);
                maxBottom = Math.max(maxBottom, node.y + Math.max(1, node.height));
            }
            if (!Number.isFinite(minY)) continue;
            const dy = curY - minY;
            if (Math.abs(dy) > 0.5) {
                for (const node of nodes) node.y += dy;
            }
            curY += Math.ceil(maxBottom - minY) + 8;
        }
    };
    content.getController("scaleOption").on(fgui.Events.STATE_CHANGED, options.eventOwner, reflowImageGroups);
    tileController.on(fgui.Events.STATE_CHANGED, options.eventOwner, reflowImageGroups);
    content.getController("noAtlas").on(fgui.Events.STATE_CHANGED, options.eventOwner, reflowImageGroups);
    void reflowNestedGroups;

    const sourceBytes = liveResource.sourceBytes instanceof Uint8Array ? liveResource.sourceBytes : null;
    const sourceFileName = String(liveResource.fileName || liveResource.file || "");
    const sourceFormat = imageSourceFormatFromFileName(sourceFileName);
    const detectedSourceFormat = sourceBytes ? detectImageSourceFormat(sourceBytes) : null;
    const sourceUpdateEnabled = Boolean(sourceBytes && sourceFormat && detectedSourceFormat === sourceFormat);
    const updateSource = content.getChild("import").asButton;
    updateSource.enabled = sourceUpdateEnabled;
    updateSource.tooltips = sourceUpdateEnabled
        ? `Replace ${sourceFileName} with a decoded ${sourceFormat === "png" ? "PNG" : "JPEG"} file.`
        : "Source update requires a hydrated PNG or JPEG resource.";
    const sourceDimensions = sourceBytes ? probeImageSourceDimensions(sourceBytes) : null;
    const sourceWithinPixelLimit = Boolean(
        sourceDimensions
        && sourceDimensions.width <= Math.floor(MAX_BROWSER_IMAGE_SOURCE_PIXELS / sourceDimensions.height),
    );
    const cutAlphaBaseEnabled = Boolean(
        sourceUpdateEnabled
        && sourceFormat === "png"
        && sourceBytes
        && sourceBytes.byteLength <= MAX_BROWSER_IMAGE_SOURCE_BYTES
        && sourceWithinPixelLimit,
    );
    const cutAlpha = content.getChild("cutAlpha").asButton;
    const disableTrim = content.getChild("disableTrim").asButton;
    disableTrim.enabled = true;
    disableTrim.selected = current.disableTrim === true;
    disableTrim.tooltips = "Keep transparent edge pixels instead of trimming this image during atlas packing.";

    let previewUrl = "";
    let preview: fgui.GLoader | null = null;
    const previewHost = content.getChild("imageContainer").asCom;
    const zoomController = content.getController("c2");
    const previewCanvas = new fgui.GComponent();
    previewCanvas.name = "imagePreviewCanvas";
    previewCanvas.setSize(previewHost.width, previewHost.height);
    previewHost.addChild(previewCanvas);
    if (liveResource.sourceBytes instanceof Uint8Array) {
        previewUrl = URL.createObjectURL(new Blob(
            [new Uint8Array(liveResource.sourceBytes)],
            { type: detectImageMimeType(liveResource.sourceBytes) },
        ));
        preview = new fgui.GLoader();
        preview.name = "imageResourcePreview";
        preview.fill = fgui.LoaderFillType.ScaleFree;
        preview.shrinkOnly = false;
        preview.touchable = false;
        preview.url = previewUrl;
        previewCanvas.addChild(preview);
    }

    type Scale9Edge = "top" | "bottom" | "left" | "right";
    const guideHandles: Record<Scale9Edge, { host: fgui.GComponent; line: fgui.GGraph }> = {
        top: createScale9Guide("scale9GuideTop", true),
        bottom: createScale9Guide("scale9GuideBottom", true),
        left: createScale9Guide("scale9GuideLeft", false),
        right: createScale9Guide("scale9GuideRight", false),
    };
    for (const edge of ["top", "bottom", "left", "right"] as const) {
        previewCanvas.addChild(guideHandles[edge].host);
    }

    let currentLayout = computeImagePreviewLayout(previewHost.width, previewHost.height, Math.max(1, width), Math.max(1, height), zoomController ? zoomController.selectedIndex : 0);
    let draggingEdge: Scale9Edge | null = null;
    let hoveredGuideEdge: Scale9Edge | null = null;
    const readInsetsFromInputs = (): Scale9GridInsets => ({
        top: Math.max(0, Math.round(Number(grid0.title.trim()) || 0)),
        bottom: Math.max(0, Math.round(Number(grid1.title.trim()) || 0)),
        left: Math.max(0, Math.round(Number(grid2.title.trim()) || 0)),
        right: Math.max(0, Math.round(Number(grid3.title.trim()) || 0)),
    });
    const writeInsetsToInputs = (insets: Scale9GridInsets): void => {
        grid0.title = String(insets.top);
        grid1.title = String(insets.bottom);
        grid2.title = String(insets.left);
        grid3.title = String(insets.right);
    };
    const renderPreviewAndGuides = (): void => {
        const zoomIndex = zoomController ? zoomController.selectedIndex : 0;
        currentLayout = computeImagePreviewLayout(
            previewHost.width,
            previewHost.height,
            Math.max(1, width),
            Math.max(1, height),
            zoomIndex,
        );
        previewCanvas.setSize(currentLayout.canvasWidth, currentLayout.canvasHeight);
        if (preview) {
            preview.setXY(currentLayout.offsetX, currentLayout.offsetY);
            preview.setSize(currentLayout.drawWidth, currentLayout.drawHeight);
        }
        const showGuides = scaleController.selectedIndex === 1 && width > 1 && height > 1;
        const insets = readInsetsFromInputs();
        const clampedTop = Math.max(0, Math.min(height, insets.top));
        const clampedBottom = Math.max(0, Math.min(height, insets.bottom));
        const clampedLeft = Math.max(0, Math.min(width, insets.left));
        const clampedRight = Math.max(0, Math.min(width, insets.right));
        const topY = currentLayout.offsetY + Math.round(clampedTop * currentLayout.scale);
        const bottomY = currentLayout.offsetY + Math.round((height - clampedBottom) * currentLayout.scale);
        const leftX = currentLayout.offsetX + Math.round(clampedLeft * currentLayout.scale);
        const rightX = currentLayout.offsetX + Math.round((width - clampedRight) * currentLayout.scale);

        const placeHorizontal = (edge: "top" | "bottom", y: number): void => {
            const handle = guideHandles[edge];
            handle.host.visible = showGuides;
            handle.host.setXY(currentLayout.offsetX, y - 5);
            handle.host.setSize(currentLayout.drawWidth, 10);
            handle.line.setXY(0, 4);
            handle.line.setSize(currentLayout.drawWidth, 2);
            handle.line.fillColor = draggingEdge === edge ? "#ffde59" : "#33d6ff";
        };
        const placeVertical = (edge: "left" | "right", x: number): void => {
            const handle = guideHandles[edge];
            handle.host.visible = showGuides;
            handle.host.setXY(x - 5, currentLayout.offsetY);
            handle.host.setSize(10, currentLayout.drawHeight);
            handle.line.setXY(4, 0);
            handle.line.setSize(2, currentLayout.drawHeight);
            handle.line.fillColor = draggingEdge === edge ? "#ffde59" : "#33d6ff";
        };
        placeHorizontal("top", topY);
        placeHorizontal("bottom", bottomY);
        placeVertical("left", leftX);
        placeVertical("right", rightX);
        if (!showGuides && hoveredGuideEdge) {
            hoveredGuideEdge = null;
            clearEditorCursor("hover", SCALE9_GUIDE_CURSOR_OWNER);
        }
        options.setDebugAttribute(
            "data-fairy-editor-image-zoom",
            `${["fit", "100%", "200%", "400%"][zoomIndex] || "fit"}:${currentLayout.drawWidth}x${currentLayout.drawHeight}`,
        );
        if (showGuides) {
            options.setDebugAttribute(
                "data-fairy-editor-image-scale9-guide",
                `${clampedLeft},${clampedTop},${Math.max(0, width - clampedLeft - clampedRight)},${Math.max(0, height - clampedTop - clampedBottom)}`,
            );
        }
    };
    const onGuideStageMove = (): void => {
        if (!draggingEdge || disposed || width <= 1 || height <= 1) return;
        const point = previewCanvas.globalToLocal(Laya.stage.mouseX, Laya.stage.mouseY);
        const imageCoord = draggingEdge === "left" || draggingEdge === "right"
            ? (point.x - currentLayout.offsetX) / currentLayout.scale
            : (point.y - currentLayout.offsetY) / currentLayout.scale;
        const next = clampScale9GridDrag(draggingEdge, imageCoord, readInsetsFromInputs(), width, height);
        writeInsetsToInputs(next);
        renderPreviewAndGuides();
    };
    const getGuideCursor = (edge: Scale9Edge) => (
        edge === "left" || edge === "right"
            ? EDITOR_CURSORS.splitHorizontal
            : EDITOR_CURSORS.splitVertical
    );
    const stopGuideDrag = (): void => {
        if (!draggingEdge) return;
        draggingEdge = null;
        clearEditorCursor("drag", SCALE9_GUIDE_CURSOR_OWNER);
        Laya.stage.off(Laya.Event.MOUSE_MOVE, options.eventOwner, onGuideStageMove);
        Laya.stage.off(Laya.Event.MOUSE_UP, options.eventOwner, stopGuideDrag);
        renderPreviewAndGuides();
    };
    for (const edge of ["top", "bottom", "left", "right"] as const) {
        guideHandles[edge].host.on(Laya.Event.ROLL_OVER, options.eventOwner, () => {
            if (scaleController.selectedIndex !== 1 || width <= 1 || height <= 1) return;
            hoveredGuideEdge = edge;
            setEditorCursor("hover", SCALE9_GUIDE_CURSOR_OWNER, getGuideCursor(edge));
        });
        guideHandles[edge].host.on(Laya.Event.ROLL_OUT, options.eventOwner, () => {
            if (hoveredGuideEdge !== edge) return;
            hoveredGuideEdge = null;
            clearEditorCursor("hover", SCALE9_GUIDE_CURSOR_OWNER);
        });
        guideHandles[edge].host.on(Laya.Event.MOUSE_DOWN, options.eventOwner, (event?: Laya.Event) => {
            event?.stopPropagation?.();
            if (scaleController.selectedIndex !== 1 || width <= 1 || height <= 1) return;
            draggingEdge = edge;
            setEditorCursor("drag", SCALE9_GUIDE_CURSOR_OWNER, getGuideCursor(edge));
            renderPreviewAndGuides();
            Laya.stage.on(Laya.Event.MOUSE_MOVE, options.eventOwner, onGuideStageMove);
            Laya.stage.on(Laya.Event.MOUSE_UP, options.eventOwner, stopGuideDrag);
        });
    }
    for (const gridField of [grid0, grid1, grid2, grid3]) {
        const textField = gridField.getTextField();
        textField?.on(Laya.Event.INPUT, options.eventOwner, renderPreviewAndGuides);
        textField?.on(Laya.Event.BLUR, options.eventOwner, renderPreviewAndGuides);
    }
    zoomController?.on(fgui.Events.STATE_CHANGED, options.eventOwner, renderPreviewAndGuides);

    let busy = false;
    let disposed = false;
    let appliedProps = structuredClone(current);
    const readInteger = (input: fgui.GLabel): number => Number(input.title.trim());
    const readProps = (): ImageResourceEditableProps => {
        const scaleOption = scaleController.selectedIndex as 0 | 1 | 2;
        const left = readInteger(grid2);
        const top = readInteger(grid0);
        const right = readInteger(grid3);
        const bottom = readInteger(grid1);
        const customQuality = readInteger(qualityValue);
        let tileGridIndice = 0;
        if (scaleOption === 1 && tileController.selectedIndex === 1) {
            for (let index = 0; index < 5; index += 1) {
                if (content.getChild(`gridTile${index}`).asButton.selected) tileGridIndice |= 1 << index;
            }
        }
        return {
            textureSetMode: atlas.value || "",
            qualityOption: quality.value || "",
            quality: customQuality,
            smoothing: smoothing.selected,
            duplicatePadding: duplicatePadding.selected,
            ...(disableTrim.selected ? { disableTrim: true } : {}),
            scaleOption,
            scale9Grid: scaleOption === 1
                ? [left, top, width - left - right, height - top - bottom]
                : null,
            tileGridIndice,
        };
    };
    const propsAreEqual = (left: ImageResourceEditableProps, right: ImageResourceEditableProps): boolean => (
        left.textureSetMode === right.textureSetMode
        && left.qualityOption === right.qualityOption
        && left.quality === right.quality
        && left.smoothing === right.smoothing
        && left.duplicatePadding === right.duplicatePadding
        && Boolean(left.disableTrim) === Boolean(right.disableTrim)
        && left.scaleOption === right.scaleOption
        && left.tileGridIndice === right.tileGridIndice
        && JSON.stringify(left.scale9Grid) === JSON.stringify(right.scale9Grid)
    );
    const requireAppliedProps = (action: string): boolean => {
        if (propsAreEqual(readProps(), appliedProps)) return true;
        options.setStatus(`${action} unavailable: Apply image properties before changing source bytes.`);
        return false;
    };
    const refreshCutAlphaState = (): void => {
        cutAlpha.enabled = cutAlphaBaseEnabled && scaleController.selectedIndex === 0;
        cutAlpha.tooltips = cutAlpha.enabled
            ? "Crop fully transparent edge pixels and re-encode this PNG."
            : scaleController.selectedIndex !== 0
                ? "Alpha crop is disabled for scale9 and tiled images. Apply None before cropping."
                : "Alpha crop requires a hydrated PNG within the browser byte and pixel limits.";
    };
    scaleController.on(fgui.Events.STATE_CHANGED, options.eventOwner, () => {
        refreshCutAlphaState();
        renderPreviewAndGuides();
    });
    refreshCutAlphaState();
    renderPreviewAndGuides();
    const apply = async (close: boolean): Promise<void> => {
        if (busy || disposed) return;
        busy = true;
        try {
            const props = readProps();
            const preparation = prepareSetImageResourceProps(
                options.getWorkingProject(),
                { packageId: selectedPackage.id, resourceId: resource.id },
                props,
            );
            if (preparation.ok === false && preparation.code === "image_properties_unchanged") {
                options.setStatus("Image properties are unchanged.");
                if (close) dialog.dispose();
                return;
            }
            if (disposed) return;
            const applied = await options.applyPreparation(preparation);
            if (disposed || !applied) return;
            appliedProps = structuredClone(props);
            options.setDebugAttribute(
                "data-fairy-editor-image-edit",
                `${resource.id}:${props.scaleOption}:${props.scale9Grid?.join(",") || "none"}:${props.textureSetMode || "default"}:${props.smoothing}:${props.duplicatePadding}`,
            );
            if (close) dialog.dispose();
        } finally {
            busy = false;
        }
    };
    const applySourceUpdate = async (): Promise<void> => {
        if (busy || disposed || !sourceFormat || !requireAppliedProps("Image source update")) return;
        busy = true;
        let bitmap: ImageBitmap | null = null;
        try {
            const file = await pickBrowserFile(
                sourceFormat === "png" ? ".png,image/png" : ".jpg,.jpeg,image/jpeg",
                "Image source update was cancelled.",
                "image-source-update",
            );
            if (disposed) return;
            if (file.size > MAX_BROWSER_IMAGE_SOURCE_BYTES) {
                options.setStatus("Image source update skipped: browser image updates are limited to 8 MiB.");
                return;
            }
            const replacementBytes = new Uint8Array(await file.arrayBuffer());
            if (disposed) return;
            const selectedFormat = imageSourceFormatFromFileName(file.name);
            const detectedFormat = detectImageSourceFormat(replacementBytes);
            const headerDimensions = probeImageSourceDimensions(replacementBytes);
            if (selectedFormat !== sourceFormat || detectedFormat !== sourceFormat || !headerDimensions) {
                options.setStatus(`Image source update skipped: choose a valid ${sourceFormat === "png" ? "PNG" : "JPEG"} file.`);
                return;
            }
            if (headerDimensions.width > Math.floor(MAX_BROWSER_IMAGE_SOURCE_PIXELS / headerDimensions.height)) {
                options.setStatus(`Image source update skipped: decoded images are limited to ${MAX_BROWSER_IMAGE_SOURCE_PIXELS} pixels.`);
                return;
            }
            const replacementBlob = new Blob(
                [replacementBytes],
                { type: sourceFormat === "png" ? "image/png" : "image/jpeg" },
            );
            bitmap = sourceFormat === "jpeg"
                ? await createImageBitmap(replacementBlob, { imageOrientation: "none" })
                : await createImageBitmap(replacementBlob);
            if (disposed) return;
            if (bitmap.width !== headerDimensions.width || bitmap.height !== headerDimensions.height) {
                options.setStatus(
                    `Image source update skipped: decoded dimensions ${bitmap.width}×${bitmap.height} do not match image bytes ${headerDimensions.width}×${headerDimensions.height}.`,
                );
                return;
            }
            const preparation = prepareReplaceImageSource(
                options.getWorkingProject(),
                { packageId: selectedPackage.id, resourceId: resource.id },
                {
                    fileName: file.name,
                    sourceBytes: replacementBytes,
                    dimensions: { width: bitmap.width, height: bitmap.height },
                },
            );
            if (preparation.ok === false) {
                options.setStatus(`Image source update unavailable: ${preparation.code}. ${preparation.message}`);
                return;
            }
            if (disposed) return;
            const applied = await options.applyPreparation(preparation);
            if (disposed || !applied) return;
            options.setDebugAttribute(
                "data-fairy-editor-image-source-update",
                `${resource.id}:${sourceFormat}:${bitmap.width}x${bitmap.height}`,
            );
            dialog.dispose();
        } catch (error) {
            if (!disposed) {
                options.setStatus(`Image source update skipped: ${error instanceof Error ? error.message : String(error)}`);
            }
        } finally {
            bitmap?.close();
            busy = false;
        }
    };
    const applyAlphaCrop = async (): Promise<void> => {
        if (
            busy
            || disposed
            || sourceFormat !== "png"
            || !sourceBytes
            || !requireAppliedProps("Image alpha crop")
        ) return;
        if (scaleController.selectedIndex !== 0) {
            options.setStatus("Image alpha crop unavailable: scale9 and tiled images must use None before cropping.");
            return;
        }
        busy = true;
        let bitmap: ImageBitmap | null = null;
        try {
            const headerDimensions = probeImageSourceDimensions(sourceBytes);
            if (
                sourceBytes.byteLength > MAX_BROWSER_IMAGE_SOURCE_BYTES
                || !headerDimensions
                || headerDimensions.width > Math.floor(MAX_BROWSER_IMAGE_SOURCE_PIXELS / headerDimensions.height)
            ) {
                options.setStatus("Image alpha crop skipped: source bytes exceed browser image limits or have invalid dimensions.");
                return;
            }
            bitmap = await createImageBitmap(new Blob([new Uint8Array(sourceBytes)], { type: "image/png" }));
            if (disposed) return;
            if (
                bitmap.width !== headerDimensions.width
                || bitmap.height !== headerDimensions.height
                || bitmap.width !== width
                || bitmap.height !== height
            ) {
                options.setStatus("Image alpha crop skipped: source header, decoded, and resource dimensions do not match.");
                return;
            }
            const canvas = document.createElement("canvas");
            canvas.width = bitmap.width;
            canvas.height = bitmap.height;
            const context = canvas.getContext("2d", { willReadFrequently: true });
            if (!context) throw new Error("Browser canvas is unavailable for image alpha crop.");
            context.drawImage(bitmap, 0, 0);
            const bounds = findOpaqueBounds(
                context.getImageData(0, 0, bitmap.width, bitmap.height).data,
                bitmap.width,
                bitmap.height,
            );
            if (bounds.width === 0 || bounds.height === 0) {
                options.setStatus("Image alpha crop skipped: the PNG is fully transparent.");
                return;
            }
            if (
                bounds.x === 0
                && bounds.y === 0
                && bounds.width === bitmap.width
                && bounds.height === bitmap.height
            ) {
                options.setStatus("Image alpha crop skipped: transparent edge bounds are unchanged.");
                return;
            }

            const cropped = document.createElement("canvas");
            cropped.width = bounds.width;
            cropped.height = bounds.height;
            const croppedContext = cropped.getContext("2d");
            if (!croppedContext) throw new Error("Browser canvas is unavailable for image alpha crop.");
            croppedContext.drawImage(
                canvas,
                bounds.x,
                bounds.y,
                bounds.width,
                bounds.height,
                0,
                0,
                bounds.width,
                bounds.height,
            );
            const croppedBytes = await encodeCanvasPng(cropped, "Image alpha-crop PNG encoding failed.");
            if (disposed) return;
            const preparation = prepareReplaceImageSource(
                options.getWorkingProject(),
                { packageId: selectedPackage.id, resourceId: resource.id },
                {
                    fileName: sourceFileName,
                    sourceBytes: croppedBytes,
                    dimensions: { width: bounds.width, height: bounds.height },
                },
            );
            if (preparation.ok === false) {
                options.setStatus(`Image alpha crop unavailable: ${preparation.code}. ${preparation.message}`);
                return;
            }
            if (disposed) return;
            const applied = await options.applyPreparation(preparation);
            if (disposed || !applied) return;
            options.setDebugAttribute(
                "data-fairy-editor-image-cut-alpha",
                `${resource.id}:${bounds.x},${bounds.y},${bounds.width},${bounds.height}`,
            );
            dialog.dispose();
        } catch (error) {
            if (!disposed) {
                options.setStatus(`Image alpha crop skipped: ${error instanceof Error ? error.message : String(error)}`);
            }
        } finally {
            bitmap?.close();
            busy = false;
        }
    };
    const lifecycle = bindModalDialogLifecycle(dialog, {
        eventOwner: options.eventOwner,
        getActiveDialog: options.getActiveDialog,
        setActiveDialog: options.setActiveDialog,
        onDispose: () => {
            disposed = true;
            stopGuideDrag();
            hoveredGuideEdge = null;
            clearEditorCursorOwner(SCALE9_GUIDE_CURSOR_OWNER);
            if (preview) preview.url = "";
            if (previewUrl) {
                releaseLayaObjectUrl(previewUrl);
                previewUrl = "";
            }
        },
    });
    updateSource.onClick(options.eventOwner, () => void applySourceUpdate());
    cutAlpha.onClick(options.eventOwner, () => void applyAlphaCrop());
    content.getChild("apply").asButton.onClick(options.eventOwner, () => void apply(false));
    content.getChild("save").asButton.onClick(options.eventOwner, () => void apply(true));
    content.getChild("close").asButton.onClick(options.eventOwner, () => {
        if (busy) {
            options.setStatus("Image operation is still running; wait for it to finish before closing.");
            return;
        }
        options.setStatus("Image edit cancelled.");
        lifecycle.close();
    });
    dialog.show();
    reflowImageGroups();
    dialog.centerOn(fgui.GRoot.inst, true);
    options.setActiveDialog(dialog);
    options.setDebugAttribute(
        "data-fairy-editor-image-editor",
        `${resource.id}:${width}x${height}:${current.scaleOption}:${current.textureSetMode || "default"}`,
    );
    options.setStatus(`正在编辑图片资源：${resource.name || resource.id}。`);
}
