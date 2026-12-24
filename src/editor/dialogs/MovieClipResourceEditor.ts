import { findPackage, findResource } from "../commands/AuthoringTransactionSupport";
import {
    detectImageSourceFormat,
    findOpaqueBounds,
    getPackageMaxAtlasIndex,
    imageSourceFormatFromFileName,
    parseMovieClipJta,
    parseMovieClipSpriteSheetDescriptor,
    prepareReplaceMovieClipResource,
    prepareReplaceMovieClipSpriteSheetResource,
    prepareUpdateMovieClipResource,
    probeImageSourceDimensions,
    type HighRiskTransactionPreparation,
    type MovieClipFrameInput,
    type MovieClipJta,
    type MovieClipSpriteSheetFrame,
    type MovieClipSpriteSheetFrameInput,
    type MovieClipTimingUpdate,
} from "../commands/HighRiskAuthoringTransactions";
import {
    MAX_MOVIECLIP_DESCRIPTOR_BYTES,
    MAX_MOVIECLIP_FRAME_COUNT,
    MAX_MOVIECLIP_IMAGE_SOURCE_BYTES,
    MAX_MOVIECLIP_IMAGE_SOURCE_PIXELS,
    MAX_MOVIECLIP_TOTAL_DECODED_PIXELS,
    MAX_MOVIECLIP_TOTAL_SOURCE_BYTES,
    probeMovieClipPngDimensions,
} from "../commands/MovieClipTransactions";
import { pickBrowserFile, pickBrowserFiles } from "../services/BrowserProjectImport";
import { createStoredZipBlob } from "../services/BrowserProjectStorage";
import {
    addDialogBackground,
    bindModalDialogLifecycle,
    createTimelineComboBox,
    reflowNestedGroups,
} from "../ui/EditorFormControls";
import { requestNestedEditorConfirm } from "./EditorDialogs";
import {
    detectImageMimeType,
    encodeCanvasPng,
    releaseLayaObjectUrl,
    type ResourceEditorContext,
} from "./ResourceEditorShared";

export function showMovieClipEditor(options: ResourceEditorContext): void {
    const resource = options.resource;
    const selectedPackage = options.selectedPackage;
    const liveResource = resource && selectedPackage
        ? findResource(options.getWorkingProject(), {
            packageId: selectedPackage.id,
            resourceId: resource.id,
        })
        : null;
    if (
        !resource
        || !selectedPackage
        || resource.type !== "MovieClipResource"
        || !(liveResource?.sourceBytes instanceof Uint8Array)
    ) {
        options.setStatus("MovieClip editor unavailable: choose a hydrated MovieClip resource.");
        return;
    }

    let movieClip: MovieClipJta;
    try {
        movieClip = parseMovieClipJta(liveResource.sourceBytes);
    } catch (error) {
        options.setStatus(`MovieClip editor unavailable: ${error instanceof Error ? error.message : String(error)}`);
        return;
    }
    if (movieClip.frames.length === 0) {
        options.setStatus("MovieClip editor unavailable: the selected JTA has no frames.");
        return;
    }

    options.getActiveDialog()?.dispose();
    const dialog = new fgui.Window();
    dialog.modal = true;
    dialog.name = "desktopMovieClipEditDialog";
    const content = fgui.UIPackage.createObject("Builder", "MovieClipEditDialog").asCom;
    addDialogBackground(content);
    dialog.contentPane = content;
    const frame = content.getChild("frame");
    if (frame) frame.asLabel.title = `${resource.name || resource.id} · 动画属性`;

    const fps = content.getChild("fps").asComboBox;
    const fpsValues = [...new Set([movieClip.fps, 24, 30, 60])].sort((a, b) => a - b).map(String);
    fps.items = fpsValues;
    fps.values = fpsValues;
    fps.selectedIndex = fpsValues.indexOf(String(movieClip.fps));
    const speed = content.getChild("speed").asLabel;
    const repeatDelay = content.getChild("repeatDelay").asLabel;
    const frameDelay = content.getChild("frameDelay").asLabel;
    const swing = content.getChild("swing").asButton;
    const smoothing = content.getChild("smoothing").asButton;
    speed.title = String(movieClip.speed);
    repeatDelay.title = String(movieClip.repeatDelay);
    swing.selected = movieClip.swing;
    swing.title = "";
    smoothing.selected = liveResource.movieClip?.smoothing ?? true;
    smoothing.title = "";
    smoothing.enabled = true;

    const atlas = content.getChild("atlas").asComboBox;
    const croppedCount = movieClip.frames.filter((item) =>
        item.rectX !== 0
        || item.rectY !== 0
        || item.rectWidth !== movieClip.boundsWidth
        || item.rectHeight !== movieClip.boundsHeight
    ).length;
    const livePackage = findPackage(options.getWorkingProject(), selectedPackage.id);
    const maxAtlasIndex = getPackageMaxAtlasIndex(livePackage);
    const currentTextureSetMode = String(liveResource.movieClip?.textureSetMode || "");
    const atlasValues = [
        "",
        "alone",
        "alone_npot",
        "alone_mof",
        ...Array.from({ length: maxAtlasIndex + 1 }, (_, index) => String(index)),
    ];
    atlas.items = [
        "默认",
        "单独打包",
        "单独打包 (NPOT)",
        "单独打包 (4 的倍数)",
        ...Array.from({ length: maxAtlasIndex + 1 }, (_, index) => `图集页 ${index}`),
    ];
    atlas.values = [...atlasValues];
    if (currentTextureSetMode && !atlasValues.includes(currentTextureSetMode)) {
        atlas.items = [...atlas.items, `当前：${currentTextureSetMode}`];
        atlas.values = [...atlas.values, currentTextureSetMode];
    }
    atlas.selectedIndex = Math.max(0, atlas.values.indexOf(currentTextureSetMode));
    atlas.enabled = true;
    atlas.tooltips = `设置动画的纹理集归属（当前透明裁切：${croppedCount}/${movieClip.frames.length} 帧）`;
    content.getChild("n19").text = "纹理集";
    content.getChild("btnExport").visible = true;
    const dropHint = content.getChild("n88");
    if (dropHint) dropHint.visible = false;

    const previewHost = content.getChild("container").asCom;
    const preview = new fgui.GLoader();
    preview.name = "movieClipFramePreview";
    preview.touchable = false;
    preview.shrinkOnly = true;
    previewHost.addChild(preview);
    const previewUrls = movieClip.textures.map((texture) =>
        texture.byteLength > 0
            ? URL.createObjectURL(new Blob([new Uint8Array(texture)], { type: detectImageMimeType(texture) }))
            : ""
    );
    const currentFrame = content.getChild("currentFrame").asLabel;
    currentFrame.touchable = false;
    const currentFrameText = currentFrame.getChild("title") as fgui.GTextInput | null;
    if (currentFrameText && "editable" in currentFrameText) currentFrameText.editable = false;
    const play = content.getChild("play").asButton;
    const frameDelays = movieClip.frames.map((item) => item.delay);
    let frameIndex = 0;
    let direction: 1 | -1 = 1;
    let repeated = false;
    let timer: number | null = null;
    let cleaned = false;
    let replacementBusy = false;
    const clearTimer = (): void => {
        if (timer !== null) window.clearTimeout(timer);
        timer = null;
    };
    const readInteger = (label: fgui.GLabel): number => Number(label.title.trim());
    const commitFrameDelay = (): boolean => {
        const value = readInteger(frameDelay);
        if (!Number.isInteger(value) || value < 0 || value > 32767) {
            options.setStatus("动画帧延迟必须是 0 到 32767 之间的整数。");
            return false;
        }
        frameDelays[frameIndex] = value;
        return true;
    };
    const renderFrame = (): void => {
        const item = movieClip.frames[frameIndex];
        const scale = Math.min(
            1,
            previewHost.width / Math.max(1, movieClip.boundsWidth),
            previewHost.height / Math.max(1, movieClip.boundsHeight),
        );
        preview.setXY(
            (previewHost.width - movieClip.boundsWidth * scale) / 2 + (item.rectX - movieClip.boundsX) * scale,
            (previewHost.height - movieClip.boundsHeight * scale) / 2 + (item.rectY - movieClip.boundsY) * scale,
        );
        preview.setSize(Math.max(1, item.rectWidth * scale), Math.max(1, item.rectHeight * scale));
        preview.url = item.textureIndex >= 0 ? previewUrls[item.textureIndex] || "" : "";
        preview.visible = Boolean(preview.url && item.rectWidth > 0 && item.rectHeight > 0);
        currentFrame.title = `${frameIndex + 1}/${movieClip.frames.length}`;
        frameDelay.title = String(frameDelays[frameIndex]);
        options.setDebugAttribute(
            "data-fairy-editor-movieclip-frame",
            `${frameIndex + 1}/${movieClip.frames.length}:${item.rectX},${item.rectY},${item.rectWidth},${item.rectHeight}`,
        );
    };
    const advance = (delta: 1 | -1): void => {
        if (movieClip.frames.length < 2) return;
        if (swing.selected && delta === 1) {
            let next = frameIndex + direction;
            if (next >= movieClip.frames.length) {
                direction = -1;
                next = movieClip.frames.length - 2;
                repeated = true;
            } else if (next < 0) {
                direction = 1;
                next = 1;
                repeated = true;
            }
            frameIndex = next;
        } else {
            frameIndex = (frameIndex + delta + movieClip.frames.length) % movieClip.frames.length;
            if (delta === 1 && frameIndex === 0) repeated = true;
        }
        renderFrame();
    };
    const schedule = (): void => {
        clearTimer();
        if (!play.selected || cleaned || movieClip.frames.length === 0) return;
        const currentFps = Number(fps.value);
        const currentSpeed = readInteger(speed);
        const currentRepeatDelay = readInteger(repeatDelay);
        const speedUnits = Number.isInteger(currentSpeed) && currentSpeed > 0 ? currentSpeed : 1;
        const repeatUnits = Number.isInteger(currentRepeatDelay) && currentRepeatDelay >= 0 ? currentRepeatDelay : 0;
        const delayUnits = Math.max(1, speedUnits + frameDelays[frameIndex]
            + (frameIndex === 0 && repeated ? repeatUnits : 0));
        const delay = Number.isFinite(currentFps) && currentFps > 0
            ? Math.max(1, Math.trunc(1000 / currentFps * delayUnits))
            : 42;
        timer = window.setTimeout(() => {
            advance(1);
            schedule();
        }, delay);
    };
    bindModalDialogLifecycle(dialog, {
        eventOwner: options.eventOwner,
        getActiveDialog: options.getActiveDialog,
        setActiveDialog: options.setActiveDialog,
        onDispose: () => {
            if (cleaned) return;
            cleaned = true;
            clearTimer();
            preview.url = "";
            for (const url of previewUrls) if (url) releaseLayaObjectUrl(url);
        },
    });
    content.getChild("btnExport").asButton.onClick(options.eventOwner, () => {
        void exportMovieClipFrames(movieClip).then((blob) => {
            options.download(blob, `${resource.name || resource.id}-frames.zip`);
            options.setDebugAttribute("data-fairy-editor-movieclip-export", `${resource.id}:${movieClip.frames.length}`);
            options.setStatus(`Exported ${movieClip.frames.length} MovieClip frames.`);
        }).catch((error) => {
            options.setStatus(`MovieClip export failed: ${error instanceof Error ? error.message : String(error)}`);
        });
    });
    play.selected = true;
    play.onClick(options.eventOwner, schedule);
    const readReplacementTiming = (): MovieClipTimingUpdate | null => {
        if (!commitFrameDelay()) return null;
        return {
            fps: Number(fps.value),
            speed: readInteger(speed),
            repeatDelay: readInteger(repeatDelay),
            swing: swing.selected,
            smoothing: smoothing.selected,
            textureSetMode: atlas.value || "",
            frameDelays: [...frameDelays],
        };
    };
    const confirmFrameCountChange = async (nextFrameCount: number): Promise<boolean> => {
        if (nextFrameCount === frameDelays.length) return true;
        const detail = nextFrameCount > frameDelays.length
            ? `${nextFrameCount - frameDelays.length} new frame delay(s) will start at 0.`
            : `${frameDelays.length - nextFrameCount} trailing frame delay(s) will be removed.`;
        return requestNestedEditorConfirm(
            { eventOwner: options.eventOwner, setStatus: options.setStatus, parentDialog: dialog },
            "desktopMovieClipReplaceConfirmDialog",
            "Replace MovieClip frames",
            `Replace ${frameDelays.length} MovieClip frames with ${nextFrameCount}?\n\n`
            + `Existing delays are preserved by frame index. ${detail}`,
            "Replace",
            "Cancel",
        );
    };
    const applyReplacement = async (
        preparation: HighRiskTransactionPreparation,
        source: "frames" | "sprite-sheet",
        nextFrameCount: number,
    ): Promise<void> => {
        if (cleaned) return;
        const applied = await options.applyPreparation(preparation);
        if (cleaned || !applied) return;
        options.setDebugAttribute(
            "data-fairy-editor-movieclip-replace",
            `${resource.id}:${source}:${frameDelays.length}->${nextFrameCount}`,
        );
        options.setStatus(`Replaced MovieClip ${resource.name || resource.id} from ${source} (${nextFrameCount} frames).`);
        showMovieClipEditor(options);
    };
    content.getChild("btnImport").asButton.onClick(options.eventOwner, () => {
        void (async () => {
            if (cleaned) return;
            if (replacementBusy) {
                options.setStatus("A MovieClip replacement is already running.");
                return;
            }
            replacementBusy = true;
            try {
                const timing = readReplacementTiming();
                if (!timing || cleaned) return;
                const files = await pickBrowserFiles(
                    ".png,.jpg,.jpeg,image/png,image/jpeg",
                    "MovieClip frame replacement was cancelled.",
                    "movieclip-resource-replace",
                );
                if (cleaned) return;
                if (files.length === 0 || files.length > MAX_MOVIECLIP_FRAME_COUNT) {
                    throw new Error(`Choose 1 to ${MAX_MOVIECLIP_FRAME_COUNT} PNG or JPEG frames.`);
                }
                let totalSourceBytes = 0;
                for (const file of files) {
                    const format = imageSourceFormatFromFileName(file.name);
                    if (!format || file.type && file.type !== (format === "png" ? "image/png" : "image/jpeg")) {
                        throw new Error(`${file.name} is not a PNG or JPEG frame.`);
                    }
                    if (file.size > MAX_MOVIECLIP_IMAGE_SOURCE_BYTES) {
                        throw new Error(`${file.name} exceeds the 8 MiB per-frame limit.`);
                    }
                    totalSourceBytes += file.size;
                    if (totalSourceBytes > MAX_MOVIECLIP_TOTAL_SOURCE_BYTES) {
                        throw new Error("MovieClip frame source bytes exceed the 64 MiB total limit.");
                    }
                }
                const frames: MovieClipFrameInput[] = [];
                let totalDecodedPixels = 0;
                for (const file of files) {
                    if (cleaned) return;
                    const prepared = await prepareMovieClipFrame(
                        file,
                        () => cleaned,
                        MAX_MOVIECLIP_TOTAL_DECODED_PIXELS - totalDecodedPixels,
                    );
                    if (cleaned) return;
                    totalDecodedPixels += prepared.dimensions.width * prepared.dimensions.height;
                    frames.push(prepared);
                }
                if (cleaned) return;
                if (!await confirmFrameCountChange(frames.length)) {
                    if (!cleaned) options.setStatus("MovieClip frame replacement cancelled.");
                    return;
                }
                if (cleaned) return;
                await applyReplacement(
                    prepareReplaceMovieClipResource(
                        options.getWorkingProject(),
                        { packageId: selectedPackage.id, resourceId: resource.id },
                        frames,
                        timing,
                    ),
                    "frames",
                    frames.length,
                );
                if (cleaned) return;
            } catch (error) {
                if (!cleaned) {
                    options.setStatus(`MovieClip frame replacement skipped: ${error instanceof Error ? error.message : String(error)}`);
                }
            } finally {
                replacementBusy = false;
            }
        })();
    });
    content.getChild("btnImport2").asButton.onClick(options.eventOwner, () => {
        void (async () => {
            if (cleaned) return;
            if (replacementBusy) {
                options.setStatus("A MovieClip replacement is already running.");
                return;
            }
            replacementBusy = true;
            try {
                const timing = readReplacementTiming();
                if (!timing || cleaned) return;
                const files = await pickBrowserFiles(
                    ".json,.eas,.xml,.plist,.png,application/json,text/xml,application/xml,image/png",
                    "MovieClip Sprite Sheet replacement was cancelled.",
                    "movieclip-sprite-sheet-replace",
                );
                if (cleaned) return;
                const descriptors = files.filter((file) => /\.(?:json|eas|xml|plist)$/i.test(file.name));
                const images = files.filter((file) => /\.png$/i.test(file.name));
                if (files.length !== 2 || descriptors.length !== 1 || images.length !== 1) {
                    throw new Error("Choose exactly one TexturePacker JSON/EAS/XML/plist descriptor and one PNG atlas.");
                }
                const descriptorFile = descriptors[0];
                if (descriptorFile.size > MAX_MOVIECLIP_DESCRIPTOR_BYTES) {
                    throw new Error("Sprite Sheet descriptor exceeds the 2 MiB limit.");
                }
                if (images[0].size > MAX_MOVIECLIP_IMAGE_SOURCE_BYTES) {
                    throw new Error("Sprite Sheet PNG exceeds the 8 MiB limit.");
                }
                const descriptorText = await descriptorFile.text();
                if (cleaned) return;
                const parsed = parseMovieClipSpriteSheetDescriptor(descriptorFile.name, descriptorText);
                if (parsed.ok === false) {
                    options.setStatus(`MovieClip Sprite Sheet replacement unavailable: ${parsed.code}. ${parsed.message}`);
                    return;
                }
                if (parsed.frames.length === 0 || parsed.frames.length > MAX_MOVIECLIP_FRAME_COUNT) {
                    throw new Error(`Sprite Sheet must contain 1 to ${MAX_MOVIECLIP_FRAME_COUNT} frames.`);
                }
                if (cleaned) return;
                if (!await confirmFrameCountChange(parsed.frames.length)) {
                    if (!cleaned) options.setStatus("MovieClip Sprite Sheet replacement cancelled.");
                    return;
                }
                if (cleaned) return;
                const frames = await prepareMovieClipSpriteSheetFrames(images[0], parsed.frames, () => cleaned);
                if (cleaned) return;
                await applyReplacement(
                    prepareReplaceMovieClipSpriteSheetResource(
                        options.getWorkingProject(),
                        { packageId: selectedPackage.id, resourceId: resource.id },
                        descriptorFile.name,
                        frames,
                        timing,
                    ),
                    "sprite-sheet",
                    frames.length,
                );
                if (cleaned) return;
            } catch (error) {
                if (!cleaned) {
                    options.setStatus(`MovieClip Sprite Sheet replacement skipped: ${error instanceof Error ? error.message : String(error)}`);
                }
            } finally {
                replacementBusy = false;
            }
        })();
    });
    content.getChild("prevFrame").asButton.onClick(options.eventOwner, () => {
        if (!commitFrameDelay()) return;
        play.selected = false;
        clearTimer();
        advance(-1);
    });
    content.getChild("nextFrame").asButton.onClick(options.eventOwner, () => {
        if (!commitFrameDelay()) return;
        play.selected = false;
        clearTimer();
        advance(1);
    });
    content.getChild("btnSave").asButton.onClick(options.eventOwner, () => {
        if (replacementBusy) {
            options.setStatus("A MovieClip replacement is still running.");
            return;
        }
        if (!commitFrameDelay()) return;
        const preparation = prepareUpdateMovieClipResource(
            options.getWorkingProject(),
            { packageId: selectedPackage.id, resourceId: resource.id },
            {
                fps: Number(fps.value),
                speed: readInteger(speed),
                repeatDelay: readInteger(repeatDelay),
                swing: swing.selected,
                smoothing: smoothing.selected,
                textureSetMode: atlas.value || "",
                frameDelays,
            },
        );
        if (
            preparation.ok === false
            && (preparation.code === "movieclip_timing_unchanged" || preparation.code === "movieclip_properties_unchanged")
        ) {
            options.setStatus("动画属性未发生变化。");
            dialog.dispose();
            return;
        }
        replacementBusy = true;
        void (async () => {
            try {
                const applied = await options.applyPreparation(preparation);
                if (cleaned || !applied) return;
                options.setDebugAttribute(
                    "data-fairy-editor-movieclip-edit",
                    `${resource.id}:${fps.value}:${speed.title}:${repeatDelay.title}:${swing.selected}`,
                );
                dialog.dispose();
            } catch (error) {
                if (!cleaned) {
                    options.setStatus(`MovieClip timing update skipped: ${error instanceof Error ? error.message : String(error)}`);
                }
            } finally {
                replacementBusy = false;
            }
        })();
    });
    content.getChild("btnClose").asButton.onClick(options.eventOwner, () => {
        if (replacementBusy) {
            options.setStatus("MovieClip replacement is still running; wait for it to finish before closing.");
            return;
        }
        options.setStatus("MovieClip edit cancelled.");
        dialog.dispose();
    });
    renderFrame();
    schedule();
    dialog.show();
    dialog.centerOn(fgui.GRoot.inst, true);
    options.setActiveDialog(dialog);
    options.setDebugAttribute(
        "data-fairy-editor-movieclip-editor",
        `${resource.id}:${movieClip.frames.length}:cropped=${croppedCount}`,
    );
    options.setStatus(`Editing MovieClip ${resource.name || resource.id}.`);
}

async function exportMovieClipFrames(movieClip: MovieClipJta): Promise<Blob> {
    const digits = String(movieClip.frames.length).length;
    const files = [];
    for (let index = 0; index < movieClip.frames.length; index++) {
        const frame = movieClip.frames[index];
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, movieClip.boundsWidth);
        canvas.height = Math.max(1, movieClip.boundsHeight);
        const context = canvas.getContext("2d");
        if (!context) throw new Error("Browser canvas is unavailable for MovieClip export.");
        const texture = movieClip.textures[frame.textureIndex];
        if (texture?.byteLength) {
            const bitmap = await createImageBitmap(new Blob([new Uint8Array(texture)], { type: detectImageMimeType(texture) }));
            try {
                context.drawImage(
                    bitmap,
                    frame.rectX - movieClip.boundsX,
                    frame.rectY - movieClip.boundsY,
                    frame.rectWidth,
                    frame.rectHeight,
                );
            } finally {
                bitmap.close();
            }
        }
        files.push({
            path: `frame_${String(index + 1).padStart(digits, "0")}.png`,
            data: await encodeCanvasPng(canvas, "MovieClip frame PNG encoding failed."),
        });
        canvas.width = canvas.height = 1;
    }
    return createStoredZipBlob(files);
}

export async function prepareMovieClipSpriteSheetFrames(
    imageFile: File,
    frames: MovieClipSpriteSheetFrame[],
    isCancelled: () => boolean = () => false,
    report: (completed: number, total: number, label?: string) => void = () => undefined,
): Promise<MovieClipSpriteSheetFrameInput[]> {
    throwIfMovieClipPreparationCancelled(isCancelled);
    if (!/\.png$/i.test(imageFile.name) || imageFile.type && imageFile.type !== "image/png") {
        throw new Error("Sprite Sheet atlas must be a PNG image.");
    }
    if (imageFile.size > MAX_MOVIECLIP_IMAGE_SOURCE_BYTES) {
        throw new Error("Sprite Sheet PNG exceeds the 8 MiB limit.");
    }
    if (frames.length === 0 || frames.length > MAX_MOVIECLIP_FRAME_COUNT) {
        throw new Error(`Sprite Sheet must contain 1 to ${MAX_MOVIECLIP_FRAME_COUNT} frames.`);
    }
    const imageBytes = new Uint8Array(await imageFile.arrayBuffer());
    throwIfMovieClipPreparationCancelled(isCancelled);
    if (imageBytes.byteLength > MAX_MOVIECLIP_IMAGE_SOURCE_BYTES) {
        throw new Error("Sprite Sheet PNG exceeds the 8 MiB limit.");
    }
    const declaredDimensions = probeMovieClipPngDimensions(imageBytes);
    if (!declaredDimensions) throw new Error("Sprite Sheet atlas bytes are not a valid PNG header.");
    const atlasPixels = declaredDimensions.width * declaredDimensions.height;
    if (atlasPixels > MAX_MOVIECLIP_IMAGE_SOURCE_PIXELS || atlasPixels > MAX_MOVIECLIP_TOTAL_DECODED_PIXELS) {
        throw new Error("Sprite Sheet decoded pixels exceed the 8 Mi-pixel limit.");
    }
    const bitmap = await createImageBitmap(new Blob([imageBytes], { type: "image/png" }));
    try {
        throwIfMovieClipPreparationCancelled(isCancelled);
        if (bitmap.width !== declaredDimensions.width || bitmap.height !== declaredDimensions.height) {
            throw new Error("Sprite Sheet decoded dimensions do not match its PNG header.");
        }
        const textures = new Map<string, Uint8Array>();
        const result: MovieClipSpriteSheetFrameInput[] = [];
        let totalTextureBytes = 0;
        let totalDecodedPixels = atlasPixels;
        for (const frame of frames) {
            throwIfMovieClipPreparationCancelled(isCancelled);
            const { x, y, width, height } = frame.atlas;
            const sourceWidth = frame.rotated ? height : width;
            const sourceHeight = frame.rotated ? width : height;
            if (
                x < 0
                || y < 0
                || x + sourceWidth > bitmap.width
                || y + sourceHeight > bitmap.height
            ) {
                throw new Error(`Sprite Sheet frame ${frame.name} lies outside ${imageFile.name}.`);
            }
            const textureKey = `${x},${y},${width},${height},${frame.rotated}`;
            let sourceBytes = textures.get(textureKey);
            if (!sourceBytes) {
                if (width === 0 || height === 0) {
                    sourceBytes = new Uint8Array();
                } else {
                    const framePixels = width * height;
                    if (framePixels > MAX_MOVIECLIP_IMAGE_SOURCE_PIXELS) {
                        throw new Error(`Sprite Sheet frame ${frame.name} exceeds the 8 Mi-pixel limit.`);
                    }
                    totalDecodedPixels += framePixels;
                    if (totalDecodedPixels > MAX_MOVIECLIP_TOTAL_DECODED_PIXELS) {
                        throw new Error("Sprite Sheet decoded pixels exceed the 64 Mi-pixel total limit.");
                    }
                    const canvas = document.createElement("canvas");
                    canvas.width = width;
                    canvas.height = height;
                    const context = canvas.getContext("2d");
                    if (!context) throw new Error("Browser canvas is unavailable for Sprite Sheet slicing.");
                    if (frame.rotated) {
                        context.setTransform(0, -1, 1, 0, -y, x + height);
                        context.drawImage(bitmap, 0, 0);
                    } else {
                        context.drawImage(bitmap, x, y, width, height, 0, 0, width, height);
                    }
                    sourceBytes = await encodeCanvasPng(canvas, "Sprite Sheet frame PNG encoding failed.");
                    throwIfMovieClipPreparationCancelled(isCancelled);
                    if (sourceBytes.byteLength > MAX_MOVIECLIP_IMAGE_SOURCE_BYTES) {
                        throw new Error(`Sprite Sheet frame ${frame.name} exceeds the 8 MiB encoded limit.`);
                    }
                    totalTextureBytes += sourceBytes.byteLength;
                    if (totalTextureBytes > MAX_MOVIECLIP_TOTAL_SOURCE_BYTES) {
                        throw new Error("Sprite Sheet frame bytes exceed the 64 MiB total limit.");
                    }
                }
                textures.set(textureKey, sourceBytes);
            }
            result.push({
                name: frame.name,
                textureKey,
                sourceBytes,
                rect: { ...frame.rect },
            });
            report(result.length, frames.length, frame.name);
        }
        return result;
    } finally {
        bitmap.close();
    }
}

export async function prepareMovieClipFrame(
    file: File,
    isCancelled: () => boolean = () => false,
    remainingDecodedPixels = MAX_MOVIECLIP_TOTAL_DECODED_PIXELS,
): Promise<MovieClipFrameInput> {
    throwIfMovieClipPreparationCancelled(isCancelled);
    const format = imageSourceFormatFromFileName(file.name);
    if (!format || file.type && file.type !== (format === "png" ? "image/png" : "image/jpeg")) {
        throw new Error(`${file.name} is not a PNG or JPEG frame.`);
    }
    if (file.size > MAX_MOVIECLIP_IMAGE_SOURCE_BYTES) {
        throw new Error(`${file.name} exceeds the 8 MiB per-frame limit.`);
    }
    const fileBytes = new Uint8Array(await file.arrayBuffer());
    throwIfMovieClipPreparationCancelled(isCancelled);
    if (fileBytes.byteLength > MAX_MOVIECLIP_IMAGE_SOURCE_BYTES) {
        throw new Error(`${file.name} exceeds the 8 MiB per-frame limit.`);
    }
    if (detectImageSourceFormat(fileBytes) !== format) throw new Error(`${file.name} bytes do not match its extension.`);
    const declaredDimensions = probeImageSourceDimensions(fileBytes);
    if (!declaredDimensions) throw new Error(`${file.name} does not contain a valid PNG or JPEG header.`);
    const decodedPixels = declaredDimensions.width * declaredDimensions.height;
    if (decodedPixels > MAX_MOVIECLIP_IMAGE_SOURCE_PIXELS) {
        throw new Error(`${file.name} exceeds the 8 Mi-pixel per-frame limit.`);
    }
    if (decodedPixels > remainingDecodedPixels) {
        throw new Error("MovieClip decoded pixels exceed the 64 Mi-pixel total limit.");
    }
    const bitmap = await createImageBitmap(new Blob([fileBytes], { type: format === "png" ? "image/png" : "image/jpeg" }));
    try {
        throwIfMovieClipPreparationCancelled(isCancelled);
        if (bitmap.width !== declaredDimensions.width || bitmap.height !== declaredDimensions.height) {
            throw new Error(`${file.name} decoded dimensions do not match its image header.`);
        }
        const canvas = document.createElement("canvas");
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
        const context = canvas.getContext("2d", { willReadFrequently: true });
        if (!context) throw new Error("Browser canvas is unavailable for MovieClip trimming.");
        context.drawImage(bitmap, 0, 0);
        const crop = findOpaqueBounds(
            context.getImageData(0, 0, bitmap.width, bitmap.height).data,
            bitmap.width,
            bitmap.height,
        );
        const fullFrame = crop.x === 0
            && crop.y === 0
            && crop.width === bitmap.width
            && crop.height === bitmap.height;
        let sourceBytes = fileBytes;
        if (!fullFrame) {
            if (crop.width === 0 || crop.height === 0) {
                sourceBytes = new Uint8Array();
            } else {
                const trimmed = document.createElement("canvas");
                trimmed.width = crop.width;
                trimmed.height = crop.height;
                const trimmedContext = trimmed.getContext("2d");
                if (!trimmedContext) throw new Error("Browser canvas is unavailable for MovieClip trimming.");
                trimmedContext.drawImage(
                    canvas,
                    crop.x,
                    crop.y,
                    crop.width,
                    crop.height,
                    0,
                    0,
                    crop.width,
                    crop.height,
                );
                sourceBytes = await encodeCanvasPng(trimmed, "MovieClip frame PNG encoding failed.");
                throwIfMovieClipPreparationCancelled(isCancelled);
                if (sourceBytes.byteLength > MAX_MOVIECLIP_IMAGE_SOURCE_BYTES) {
                    throw new Error(`${file.name} exceeds the 8 MiB encoded frame limit.`);
                }
            }
        }
        return {
            fileName: file.name,
            sourceBytes,
            dimensions: { width: bitmap.width, height: bitmap.height },
            crop,
        };
    } finally {
        bitmap.close();
    }
}

type BrowserDecodedImage = CanvasImageSource & {
    displayWidth?: number;
    displayHeight?: number;
    codedWidth?: number;
    codedHeight?: number;
    duration?: number | null;
    close(): void;
};

type BrowserImageDecoder = {
    tracks: {
        ready: Promise<void>;
        selectedTrack?: { frameCount: number };
    };
    decode(options: { frameIndex: number; completeFramesOnly: boolean }): Promise<{
        image: BrowserDecodedImage;
        complete?: boolean;
    }>;
    close(): void;
};

type BrowserImageDecoderConstructor = {
    new(options: { data: Uint8Array; type: string; preferAnimation: boolean }): BrowserImageDecoder;
    isTypeSupported?(type: string): Promise<boolean>;
};

export async function prepareGifMovieClipFrames(
    file: File,
    isCancelled: () => boolean = () => false,
    report: (completed: number, total: number, label?: string) => void = () => undefined,
): Promise<MovieClipFrameInput[]> {
    if (!/\.gif$/i.test(file.name) || file.type && file.type !== "image/gif") {
        throw new Error(`${file.name} is not a GIF file.`);
    }
    if (file.size > MAX_MOVIECLIP_IMAGE_SOURCE_BYTES) throw new Error(`${file.name} exceeds the 8 MiB GIF limit.`);
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (bytes.byteLength < 6 || new TextDecoder("ascii").decode(bytes.subarray(0, 6)) !== "GIF87a"
        && new TextDecoder("ascii").decode(bytes.subarray(0, 6)) !== "GIF89a") {
        throw new Error(`${file.name} does not contain a GIF87a/GIF89a header.`);
    }
    const Decoder = (globalThis as unknown as { ImageDecoder?: BrowserImageDecoderConstructor }).ImageDecoder;
    if (!Decoder || Decoder.isTypeSupported && !await Decoder.isTypeSupported("image/gif")) {
        throw new Error("This browser does not provide native animated GIF decoding.");
    }
    const decoder = new Decoder({ data: bytes, type: "image/gif", preferAnimation: true });
    try {
        await decoder.tracks.ready;
        const frameCount = decoder.tracks.selectedTrack?.frameCount || 0;
        if (frameCount < 1 || frameCount > MAX_MOVIECLIP_FRAME_COUNT) {
            throw new Error(`GIF must contain 1 to ${MAX_MOVIECLIP_FRAME_COUNT} frames.`);
        }
        const frames: MovieClipFrameInput[] = [];
        let decodedPixels = 0;
        const digits = String(frameCount).length;
        const baseName = file.name.replace(/\.gif$/i, "") || "gif";
        for (let index = 0; index < frameCount; index += 1) {
            throwIfMovieClipPreparationCancelled(isCancelled);
            const decoded = await decoder.decode({ frameIndex: index, completeFramesOnly: true });
            const image = decoded.image;
            try {
                if (decoded.complete === false) throw new Error(`GIF frame ${index + 1} is incomplete.`);
                const width = image.displayWidth || image.codedWidth || 0;
                const height = image.displayHeight || image.codedHeight || 0;
                if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) {
                    throw new Error(`GIF frame ${index + 1} has invalid dimensions.`);
                }
                decodedPixels += width * height;
                if (width * height > MAX_MOVIECLIP_IMAGE_SOURCE_PIXELS || decodedPixels > MAX_MOVIECLIP_TOTAL_DECODED_PIXELS) {
                    throw new Error("GIF decoded pixels exceed the MovieClip browser limit.");
                }
                const canvas = document.createElement("canvas");
                canvas.width = width;
                canvas.height = height;
                const context = canvas.getContext("2d");
                if (!context) throw new Error("Browser canvas is unavailable for GIF decoding.");
                context.drawImage(image, 0, 0);
                const png = await encodeCanvasPng(canvas, `GIF frame ${index + 1} PNG encoding failed.`);
                const prepared = await prepareMovieClipFrame(
                    new File([png], `${baseName}-${String(index + 1).padStart(digits, "0")}.png`, { type: "image/png" }),
                    isCancelled,
                    MAX_MOVIECLIP_TOTAL_DECODED_PIXELS - (decodedPixels - width * height),
                );
                const durationUnits = Math.max(1, Math.round(Number(image.duration || 100_000) / 10_000));
                prepared.delay = durationUnits - 1;
                frames.push(prepared);
                report(frames.length, frameCount, prepared.fileName);
            } finally {
                image.close();
            }
        }
        return frames;
    } finally {
        decoder.close();
    }
}

function throwIfMovieClipPreparationCancelled(isCancelled: () => boolean): void {
    if (isCancelled()) throw new Error("MovieClip replacement was cancelled because its editor was closed.");
}
