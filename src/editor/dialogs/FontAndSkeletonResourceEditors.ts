import { findPackage, findResource } from "../commands/AuthoringTransactionSupport";
import {
    FONT_RESOURCE_RENDER_MODES,
    isExternalFontResource,
    isSkeletonResourceKind,
    prepareReplaceAssetBytes,
    prepareSetFontResourceProps,
    prepareSetSkeletonResourceProps,
    readFontResourceProps,
    readSkeletonResourceProps,
    type HighRiskTransactionPreparation,
} from "../commands/HighRiskAuthoringTransactions";
import type {
    EditorCommandOperation,
    EditorHighRiskTransaction,
    FontResourceRenderMode,
} from "../model/EditorCommand";
import type { ProjectSnapshotPackage, ProjectSnapshotResource } from "../model/ProjectSnapshot";
import {
    addDialogBackground,
    addInspectorLine,
    bindModalDialogLifecycle,
    createInspectorButton,
    createInspectorTextInput,
    createTimelineComboBox,
    prepareFixedConfirmDialog,
} from "../ui/EditorFormControls";
import {
    createBitmapFontCharRecord,
    formatBitmapFontDocument,
} from "../runtime/ResourceEditorHelpers";
import {
    detectImageMimeType,
    releaseLayaObjectUrl,
    type ResourceEditorContext,
} from "./ResourceEditorShared";

type BitmapFontChar = {
    id: number;
    imageId: string;
    xoffset: number;
    yoffset: number;
    xadvance: number;
};

export function parseBitmapFont(source: string): {
    lines: string[];
    ttf: boolean;
    size: number;
    xadvance: number;
    resizable: boolean;
    colored: boolean;
    chars: BitmapFontChar[];
} {
    const lines = source.split(/\r?\n/);
    const fields = (line: string): Record<string, string> => Object.fromEntries(
        [...line.matchAll(/([A-Za-z][A-Za-z0-9]*)=(?:"([^"]*)"|(\S+))/g)]
            .map((match) => [match[1], match[2] ?? match[3]]),
    );
    const infoLine = lines.find((line) => line.trimStart().startsWith("info ")) || "";
    const commonLine = lines.find((line) => line.trimStart().startsWith("common ")) || "";
    const info = fields(infoLine);
    const common = fields(commonLine);
    const ttf = "face" in info;
    return {
        lines,
        ttf,
        size: Number(info.size || common.lineHeight || 0),
        xadvance: Number(common.xadvance || 0),
        resizable: info.resizable === "true",
        colored: info.colored === undefined ? ttf : info.colored === "true",
        chars: lines.flatMap((line): BitmapFontChar[] => {
            if (!line.trimStart().startsWith("char ")) return [];
            const value = fields(line);
            return [{
                id: Number(value.id || 0),
                imageId: value.img || "",
                xoffset: Number(value.xoffset || 0),
                yoffset: Number(value.yoffset || 0),
                xadvance: Number(value.xadvance || 0),
            }];
        }),
    };
}

function setBitmapFontFlag(line: string, name: string, value: boolean): string {
    const expression = new RegExp(`(^|\\s)${name}=\\S+`);
    return expression.test(line)
        ? line.replace(expression, `$1${name}=${value}`)
        : `${line} ${name}=${value}`;
}

export function showFontEditor(options: ResourceEditorContext): void {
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
        || resource.type !== "FontResource"
        || liveResource?.kind !== "font"
    ) {
        options.setStatus("Font editor unavailable: choose a font resource.");
        return;
    }

    if (isExternalFontResource(liveResource)) {
        showExternalFontEditor(options, resource, selectedPackage, liveResource);
        return;
    }

    if (!(liveResource.sourceBytes instanceof Uint8Array)) {
        options.setStatus("Font editor unavailable: choose a hydrated bitmap font resource.");
        return;
    }

    let source = "";
    try {
        source = new TextDecoder("utf-8", { fatal: true }).decode(liveResource.sourceBytes);
    } catch {
        options.setStatus("Font editor unavailable: the FNT file is not UTF-8 text.");
        return;
    }
    const font = parseBitmapFont(source);

    options.getActiveDialog()?.dispose();
    const dialog = new fgui.Window();
    dialog.modal = true;
    dialog.name = "desktopFontEditDialog";
    const content = fgui.UIPackage.createObject("Builder", "FontEditDialog").asCom;
    addDialogBackground(content);
    dialog.contentPane = content;
    content.getChild("frame").asLabel.title = `${resource.name || resource.id} - Font`;
    content.getController("ttf").selectedIndex = font.ttf ? 1 : 0;

    const list = content.getChild("list").asList;
    list.removeChildrenToPool();
    const appendFontCharRow = (character: BitmapFontChar): void => {
        const row = list.addItemFromPool().asCom;
        row.data = character;
        row.getChild("res").text = character.imageId
            ? selectedPackage.resources.find((candidate) => candidate.id === character.imageId)?.name || character.imageId
            : "";
        row.getChild("char").text = Number.isInteger(character.id) && character.id > 0 && character.id <= 0x10ffff
            ? String.fromCodePoint(character.id)
            : "";
        row.getChild("char").enabled = !font.ttf;
        row.getChild("xoffset").text = String(character.xoffset);
        row.getChild("yoffset").text = String(character.yoffset);
        row.getChild("xadvance").text = String(character.xadvance);
    };
    for (const character of font.chars) {
        appendFontCharRow(character);
    }

    const size = content.getChild("size").asLabel;
    const xadvance = content.getChild("xadvance").asLabel;
    const resizable = content.getChild("resizable").asButton;
    const colored = content.getChild("colored").asButton;
    size.title = String(font.size);
    xadvance.title = String(font.xadvance);
    size.enabled = !font.ttf;
    xadvance.enabled = !font.ttf;
    resizable.selected = font.resizable;
    colored.selected = font.colored;
    content.getChild("deleteChar").visible = !font.ttf;

    let currentTextureId = readFontResourceProps(liveResource).textureId;
    const findTextureResource = (id: string) => (
        id ? findResource(options.getWorkingProject(), { packageId: selectedPackage.id, resourceId: id }) : null
    );
    const atlasGroup = content.getChild("atlas");
    if (atlasGroup) atlasGroup.visible = true;
    const fontTextureField = content.getChild("fontTexture");
    fontTextureField.enabled = false;
    fontTextureField.tooltips = "当前绑定的同包位图纹理（其图集归属决定该位图字体的打包图集）";
    const syncFontTextureDisplay = (id: string): void => {
        fontTextureField.text = id ? `ui://${selectedPackage.id}${id}` : "（未绑定）";
    };
    syncFontTextureDisplay(currentTextureId);
    const packageImages = selectedPackage.resources.filter((candidate) => candidate.type === "ImageResource");
    const textureOptionItems = ["（未绑定）", ...packageImages.map((candidate) => candidate.name || candidate.id)];
    const textureOptionValues = ["", ...packageImages.map((candidate) => candidate.id)];
    if (currentTextureId && !textureOptionValues.includes(currentTextureId)) {
        textureOptionItems.push(`当前：${currentTextureId}`);
        textureOptionValues.push(currentTextureId);
    }
    addInspectorLine(content, "fontTexturePickerLabel", "切换纹理", 332, 446, 80, "#bdbdbd");
    const fontTextureSelect = createTimelineComboBox(
        content,
        "fontTextureSelect",
        417,
        444,
        223,
        textureOptionItems,
        textureOptionValues,
        Math.max(0, textureOptionValues.indexOf(currentTextureId)),
    );
    fontTextureSelect.tooltips = "通过 setFontResourceProps 修改位图字体绑定的同包图片资源";
    const preview = new fgui.GLoader();
    const previewHost = content.getChild("imageContainer").asCom;
    if (!font.ttf) previewHost.setSize(previewHost.width, Math.min(previewHost.height, 274));
    preview.touchable = false;
    preview.fill = fgui.LoaderFillType.Scale;
    preview.shrinkOnly = true;
    preview.setSize(previewHost.width, previewHost.height);
    previewHost.addChild(preview);
    let addCharDialog: fgui.Window | null = null;
    const closeAddCharDialog = (): void => {
        if (addCharDialog && !addCharDialog.isDisposed) addCharDialog.dispose();
        addCharDialog = null;
    };
    if (!font.ttf) {
        const addCharButton = createInspectorButton(content, "addFontChar", "添加字符…", 508, 334, 92);
        addCharButton.tooltips = "将当前资源包中的图片绑定为位图字体字形";
        addCharButton.onClick(options.eventOwner, () => {
            const imageResources = selectedPackage.resources.filter((candidate) => candidate.type === "ImageResource");
            if (imageResources.length === 0) {
                options.setStatus("当前包没有可用图片资源，请先导入图片再添加字形。");
                return;
            }
            closeAddCharDialog();
            const childDialog = new fgui.Window();
            childDialog.modal = true;
            childDialog.name = "desktopAddFontCharDialog";
            const childContent = prepareFixedConfirmDialog("添加位图字体字形", 380, 236);
            childDialog.contentPane = childContent;

            addInspectorLine(childContent, "addFontCharLbl", "字符", 16, 40, 68, "#bdbdbd");
            const charInput = createInspectorTextInput(childContent, "addFontCharInput", 88, 38, 84, "", true);
            charInput.promptText = "单字符，如 0";
            addInspectorLine(childContent, "addFontImgLbl", "图片资源", 16, 72, 68, "#bdbdbd");
            const imageItems = imageResources.map((candidate) => (
                candidate.width && candidate.height
                    ? `${candidate.name || candidate.id} (${candidate.width}×${candidate.height})`
                    : (candidate.name || candidate.id)
            ));
            const imageValues = imageResources.map((candidate) => candidate.id);
            const imageCombo = createTimelineComboBox(childContent, "addFontImageCombo", 88, 70, 272, imageItems, imageValues, 0);
            addInspectorLine(childContent, "addFontOffLbl", "偏移 X/Y", 16, 106, 68, "#bdbdbd");
            const xOffInput = createInspectorTextInput(childContent, "addFontXOffInput", 88, 104, 72, "0", true);
            const yOffInput = createInspectorTextInput(childContent, "addFontYOffInput", 172, 104, 72, "0", true);
            addInspectorLine(childContent, "addFontAdvLbl", "占位宽度", 16, 138, 68, "#bdbdbd");
            const firstWidth = imageResources[0]?.width || font.xadvance || 0;
            const advInput = createInspectorTextInput(childContent, "addFontAdvInput", 88, 136, 96, String(firstWidth), true);
            const errorLine = addInspectorLine(childContent, "addFontCharError", "", 16, 168, 348, "#ff9b9b");
            imageCombo.on(fgui.Events.STATE_CHANGED, options.eventOwner, () => {
                const picked = imageResources.find((candidate) => candidate.id === imageCombo.value);
                if (picked?.width) advInput.text = String(picked.width);
            });
            const okButton = createInspectorButton(childContent, "addFontCharOk", "添加", 198, 196, 76);
            const cancelButton = createInspectorButton(childContent, "addFontCharCancel", "取消", 284, 196, 76);
            const childLifecycle = bindModalDialogLifecycle(childDialog, {
                eventOwner: options.eventOwner,
                onDispose: () => {
                    if (addCharDialog === childDialog) addCharDialog = null;
                },
            });
            okButton.onClick(options.eventOwner, () => {
                const parsed = createBitmapFontCharRecord(
                    charInput.text,
                    imageCombo.value,
                    Number(advInput.text.trim() || "0"),
                    Number(xOffInput.text.trim() || "0"),
                    Number(yOffInput.text.trim() || "0"),
                );
                if (!parsed.ok) {
                    errorLine.text = parsed.message;
                    return;
                }
                appendFontCharRow(parsed.record);
                list.selectedIndex = list.numChildren - 1;
                showPreview(findResource(options.getWorkingProject(), {
                    packageId: selectedPackage.id,
                    resourceId: parsed.record.imageId,
                }));
                options.setDebugAttribute("data-fairy-editor-font-char-added", `${parsed.record.id}:${parsed.record.imageId}`);
                childLifecycle.close();
            });
            cancelButton.onClick(options.eventOwner, childLifecycle.close);
            addCharDialog = childDialog;
            childDialog.show();
            childDialog.centerOn(fgui.GRoot.inst, true);
            charInput.requestFocus();
        });
    }
    let previewUrl = "";
    const showPreview = (candidate: ReturnType<typeof findResource>): void => {
        preview.url = "";
        if (previewUrl) releaseLayaObjectUrl(previewUrl);
        previewUrl = "";
        if (!(candidate?.sourceBytes instanceof Uint8Array)) {
            content.getChild("imageInfo").text = "";
            return;
        }
        previewUrl = URL.createObjectURL(new Blob(
            [new Uint8Array(candidate.sourceBytes)],
            { type: detectImageMimeType(candidate.sourceBytes) },
        ));
        preview.url = previewUrl;
        content.getChild("imageInfo").text = candidate.dimensions
            ? `${candidate.dimensions.width}x${candidate.dimensions.height}`
            : "";
    };
    showPreview(findTextureResource(currentTextureId));
    fontTextureSelect.on(fgui.Events.STATE_CHANGED, options.eventOwner, () => {
        const pickedId = fontTextureSelect.value || "";
        syncFontTextureDisplay(pickedId);
        showPreview(findTextureResource(pickedId));
    });
    list.on(fgui.Events.CLICK_ITEM, options.eventOwner, (item: fgui.GObject) => {
        if (font.ttf) return;
        const character = item.data as BitmapFontChar;
        showPreview(character.imageId
            ? findResource(options.getWorkingProject(), {
                packageId: selectedPackage.id,
                resourceId: character.imageId,
            })
            : null);
    });
    content.getChild("deleteChar").asButton.onClick(options.eventOwner, () => {
        if (list.selectedIndex >= 0) list.removeChildToPoolAt(list.selectedIndex);
    });

    let busy = false;
    const readInteger = (value: string, label: string): number | null => {
        const parsed = Number(value.trim());
        if (!Number.isInteger(parsed)) {
            options.setStatus(`${label} must be an integer.`);
            return null;
        }
        return parsed;
    };
    const apply = async (close: boolean): Promise<void> => {
        if (busy) return;
        let nextSource = source;
        if (font.ttf) {
            const infoIndex = font.lines.findIndex((line) => line.trimStart().startsWith("info "));
            if (infoIndex < 0) return;
            const lines = [...font.lines];
            lines[infoIndex] = setBitmapFontFlag(
                setBitmapFontFlag(lines[infoIndex], "resizable", resizable.selected),
                "colored",
                colored.selected,
            );
            nextSource = lines.join(source.includes("\r\n") ? "\r\n" : "\n");
        } else {
            const fontSize = readInteger(size.title, "Font size");
            const defaultAdvance = readInteger(xadvance.title, "Default advance");
            if (fontSize === null || defaultAdvance === null) return;
            const charRecords: BitmapFontChar[] = [];
            for (let index = 0; index < list.numChildren; index += 1) {
                const row = list.getChildAt(index).asCom;
                const original = row.data as BitmapFontChar;
                const character = row.getChild("char").text;
                const xoffsetValue = readInteger(row.getChild("xoffset").text, "X offset");
                const yoffsetValue = readInteger(row.getChild("yoffset").text, "Y offset");
                const advanceValue = readInteger(row.getChild("xadvance").text, "Character advance");
                const codePoint = character ? character.codePointAt(0) : undefined;
                if (!codePoint || xoffsetValue === null || yoffsetValue === null || advanceValue === null) return;
                charRecords.push({
                    id: codePoint,
                    imageId: original.imageId,
                    xoffset: xoffsetValue,
                    yoffset: yoffsetValue,
                    xadvance: advanceValue,
                });
            }
            nextSource = formatBitmapFontDocument({
                size: fontSize,
                defaultAdvance,
                resizable: resizable.selected,
                colored: colored.selected,
                chars: charRecords,
                lineEnding: source.includes("\r\n") ? "\r\n" : "\n",
            });
        }
        const selectedTextureId = fontTextureSelect.value || "";
        const sourceChanged = nextSource !== source;
        const textureChanged = selectedTextureId !== currentTextureId;
        if (!sourceChanged && !textureChanged) {
            options.setStatus("Font properties are unchanged.");
            if (close) dialog.dispose();
            return;
        }
        busy = true;
        try {
            const selector = { packageId: selectedPackage.id, resourceId: resource.id };
            const workingProject = options.getWorkingProject();
            const preparations: HighRiskTransactionPreparation[] = [];
            if (sourceChanged) {
                preparations.push(prepareReplaceAssetBytes(
                    workingProject,
                    selector,
                    {
                        fileName: resource.fileName || `${resource.name || resource.id}.fnt`,
                        sourceBytes: new TextEncoder().encode(nextSource),
                    },
                ));
            }
            if (textureChanged) {
                preparations.push(prepareSetFontResourceProps(
                    workingProject,
                    selector,
                    { textureId: selectedTextureId },
                ));
            }
            const failed = preparations.find((item) => item.ok === false);
            let combined: HighRiskTransactionPreparation;
            if (failed) {
                combined = failed;
            } else if (preparations.length === 1) {
                combined = preparations[0];
            } else {
                const transactions = preparations
                    .filter((item): item is Extract<HighRiskTransactionPreparation, { ok: true }> => item.ok)
                    .map((item) => item.transaction);
                const operations: EditorCommandOperation[] = transactions.flatMap((tx) => tx.operations || [tx.operation]);
                const inverseOperations: EditorCommandOperation[] = transactions.slice().reverse()
                    .flatMap((tx) => tx.inverseOperations || [tx.inverseOperation]);
                combined = {
                    ok: true,
                    transaction: {
                        summary: `Update bitmap font ${resource.name || resource.id} and texture binding`,
                        operation: operations[0] as EditorHighRiskTransaction["operation"],
                        inverseOperation: inverseOperations[0],
                        operations,
                        inverseOperations,
                    },
                };
            }
            const applied = await options.applyPreparation(combined);
            if (lifecycle.isDisposed() || !applied) return;
            source = nextSource;
            currentTextureId = selectedTextureId;
            options.setStatus(`Updated bitmap font ${resource.name || resource.id}.`);
            if (close) lifecycle.close();
        } finally {
            busy = false;
        }
    };
    const lifecycle = bindModalDialogLifecycle(dialog, {
        eventOwner: options.eventOwner,
        getActiveDialog: options.getActiveDialog,
        setActiveDialog: options.setActiveDialog,
        onDispose: () => {
            closeAddCharDialog();
            preview.url = "";
            if (previewUrl) {
                releaseLayaObjectUrl(previewUrl);
                previewUrl = "";
            }
        },
    });
    content.getChild("apply").asButton.onClick(options.eventOwner, () => void apply(false));
    content.getChild("save").asButton.onClick(options.eventOwner, () => void apply(true));
    content.getChild("cancel").asButton.onClick(options.eventOwner, () => lifecycle.close());
    dialog.show();
    dialog.centerOn(fgui.GRoot.inst, true);
    options.setActiveDialog(dialog);
    options.setDebugAttribute("data-fairy-editor-font-editor", `${resource.id}:${font.chars.length}:${font.ttf ? "ttf" : "images"}`);
    options.setStatus(`Editing bitmap font ${resource.name || resource.id}.`);
}

function showExternalFontEditor(
    options: ResourceEditorContext,
    resource: ProjectSnapshotResource,
    selectedPackage: ProjectSnapshotPackage,
    liveResource: NonNullable<ReturnType<typeof findResource>>,
): void {
    const current = readFontResourceProps(liveResource);
    options.getActiveDialog()?.dispose();
    const dialog = new fgui.Window();
    dialog.modal = true;
    dialog.name = "desktopExternalFontEditDialog";
    const content = prepareFixedConfirmDialog(`${resource.name || resource.id} · 外部字体属性`, 400, 210);
    dialog.contentPane = content;

    const renderModeLabels = ["默认", "Smooth", "Smooth Hinted", "Raster Hinted", "SDFAA"];
    addInspectorLine(content, "extFontRenderModeLbl", "渲染模式", 18, 46, 86, "#bdbdbd");
    const renderModeCombo = createTimelineComboBox(
        content,
        "extFontRenderMode",
        112,
        44,
        262,
        renderModeLabels,
        [...FONT_RESOURCE_RENDER_MODES],
        Math.max(0, FONT_RESOURCE_RENDER_MODES.indexOf(current.renderMode)),
    );
    addInspectorLine(content, "extFontSampleSizeLbl", "采样字号", 18, 84, 86, "#bdbdbd");
    const sampleSizeInput = createInspectorTextInput(
        content,
        "extFontSampleSize",
        112,
        82,
        120,
        String(current.samplePointSize),
        true,
    );
    sampleSizeInput.promptText = "0 表示默认";
    const hintLine = addInspectorLine(
        content,
        "extFontHint",
        "外部 TTF/TTC/OTF 字体通过 setFontResourceProps 持久化，0 表示清除采样覆盖。",
        18,
        118,
        358,
        "#9ea7b3",
    );
    const saveButton = createInspectorButton(content, "extFontSave", "保存", 214, 166, 76);
    const cancelButton = createInspectorButton(content, "extFontCancel", "取消", 298, 166, 76);
    const lifecycle = bindModalDialogLifecycle(dialog, {
        eventOwner: options.eventOwner,
        getActiveDialog: options.getActiveDialog,
        setActiveDialog: options.setActiveDialog,
    });
    let busy = false;
    saveButton.onClick(options.eventOwner, () => void (async () => {
        if (busy) return;
        const parsedSize = Number(sampleSizeInput.text.trim() || "0");
        if (!Number.isInteger(parsedSize) || parsedSize < 0) {
            hintLine.text = "采样字号必须为非负整数。";
            return;
        }
        const preparation = prepareSetFontResourceProps(
            options.getWorkingProject(),
            { packageId: selectedPackage.id, resourceId: resource.id },
            {
                renderMode: (renderModeCombo.value || "") as FontResourceRenderMode,
                samplePointSize: parsedSize,
            },
        );
        if (preparation.ok === false && preparation.code === "font_properties_unchanged") {
            options.setStatus("外部字体属性未发生变化。");
            lifecycle.close();
            return;
        }
        busy = true;
        try {
            const applied = await options.applyPreparation(preparation);
            if (lifecycle.isDisposed() || !applied) return;
            options.setStatus(`已更新外部字体 ${resource.name || resource.id}。`);
            lifecycle.close();
        } finally {
            busy = false;
        }
    })());
    cancelButton.onClick(options.eventOwner, () => lifecycle.close());
    options.setActiveDialog(dialog);
    dialog.show();
    dialog.centerOn(fgui.GRoot.inst, true);
    options.setDebugAttribute(
        "data-fairy-editor-font-editor",
        `${resource.id}:external:${current.renderMode || "default"}:${current.samplePointSize}`,
    );
    options.setStatus(`正在编辑外部字体 ${resource.name || resource.id}。`);
}

export function showSkeletonEditor(options: ResourceEditorContext): void {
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
        || (resource.type !== "SpineResource" && resource.type !== "DragonBonesResource")
        || !liveResource
        || !isSkeletonResourceKind(liveResource.kind)
    ) {
        options.setStatus("骨骼属性编辑器不可用：请先选择一个 Spine 或 DragonBones 骨骼资源。");
        return;
    }

    const current = readSkeletonResourceProps(liveResource);
    const kindLabel = current.kind === "dragonBones" ? "DragonBones" : "Spine";

    options.getActiveDialog()?.dispose();
    const dialog = new fgui.Window();
    dialog.modal = true;
    dialog.name = "desktopSkeletonEditDialog";
    const dialogWidth = 468;
    const dialogHeight = 320;
    const content = prepareFixedConfirmDialog(
        `${resource.name || resource.id} · ${kindLabel} 骨骼属性`,
        dialogWidth,
        dialogHeight,
    );
    dialog.contentPane = content;

    addInspectorLine(content, "skeletonWidthLbl", "宽度", 18, 44, 72, "#bdbdbd");
    const widthInput = createInspectorTextInput(content, "skeletonWidth", 98, 42, 116, String(current.width), true);
    addInspectorLine(content, "skeletonHeightLbl", "高度", 232, 44, 62, "#bdbdbd");
    const heightInput = createInspectorTextInput(content, "skeletonHeight", 302, 42, 144, String(current.height), true);

    addInspectorLine(content, "skeletonAnchorXLbl", "锚点 X", 18, 82, 72, "#bdbdbd");
    const anchorXInput = createInspectorTextInput(content, "skeletonAnchorX", 98, 80, 116, String(current.anchorX), true);
    addInspectorLine(content, "skeletonAnchorYLbl", "锚点 Y", 232, 82, 62, "#bdbdbd");
    const anchorYInput = createInspectorTextInput(content, "skeletonAnchorY", 302, 80, 144, String(current.anchorY), true);

    addInspectorLine(content, "skeletonRequireIdsLbl", "依赖资源 ID", 18, 122, 76, "#bdbdbd");
    const requireIdsInput = createInspectorTextInput(
        content,
        "skeletonRequireIds",
        98,
        120,
        348,
        current.requireIds.join(", "),
        true,
    );
    requireIdsInput.promptText = "逗号分隔同包资源 ID，留空表示清空";

    addInspectorLine(content, "skeletonAtlasNamesLbl", "图集名称", 18, 162, 76, "#bdbdbd");
    const atlasNamesInput = createInspectorTextInput(
        content,
        "skeletonAtlasNames",
        98,
        160,
        348,
        current.atlasNames.join(", "),
        true,
    );
    atlasNamesInput.promptText = "逗号分隔关联图集名称，留空表示清空";

    const hintLine = new fgui.GTextField();
    hintLine.name = "skeletonHint";
    hintLine.fontSize = 12;
    hintLine.color = "#9ea7b3";
    if (typeof fgui.AutoSizeType?.None === "number") {
        hintLine.autoSize = fgui.AutoSizeType.None;
    }
    hintLine.singleLine = false;
    hintLine.setXY(18, 198);
    hintLine.setSize(dialogWidth - 36, 48);
    hintLine.text = `通过 setSkeletonResourceProps 原子持久化尺寸、锚点、同包依赖资源与图集名（支持撤销/重做与保存后验）。`;
    content.addChild(hintLine);

    const saveButton = createInspectorButton(content, "skeletonSave", "保存", dialogWidth - 180, dialogHeight - 48, 76);
    const cancelButton = createInspectorButton(content, "skeletonCancel", "取消", dialogWidth - 96, dialogHeight - 48, 76);
    const lifecycle = bindModalDialogLifecycle(dialog, {
        eventOwner: options.eventOwner,
        getActiveDialog: options.getActiveDialog,
        setActiveDialog: options.setActiveDialog,
    });

    const parseCsv = (value: string): string[] => value
        .split(/[\s,，]+/)
        .map((token) => token.trim())
        .filter(Boolean);

    let busy = false;
    saveButton.onClick(options.eventOwner, () => void (async () => {
        if (busy) return;
        const width = Number(widthInput.text.trim());
        const height = Number(heightInput.text.trim());
        const anchorX = Number(anchorXInput.text.trim());
        const anchorY = Number(anchorYInput.text.trim());
        if (!Number.isFinite(width) || width < 0 || !Number.isFinite(height) || height < 0) {
            hintLine.color = "#ff9b9b";
            hintLine.text = "宽度和高度必须为非负数值。";
            return;
        }
        if (!Number.isFinite(anchorX) || !Number.isFinite(anchorY)) {
            hintLine.color = "#ff9b9b";
            hintLine.text = "锚点 X/Y 必须为有效数值。";
            return;
        }
        const preparation = prepareSetSkeletonResourceProps(
            options.getWorkingProject(),
            { packageId: selectedPackage.id, resourceId: resource.id },
            {
                dimensions: { width, height },
                anchorX,
                anchorY,
                requireIds: parseCsv(requireIdsInput.text),
                atlasNames: parseCsv(atlasNamesInput.text),
            },
        );
        if (preparation.ok === false) {
            if (preparation.code === "skeleton_properties_unchanged") {
                options.setStatus("骨骼资源属性未发生变化。");
                lifecycle.close();
                return;
            }
            hintLine.color = "#ff9b9b";
            hintLine.text = preparation.message;
            options.setStatus(`骨骼属性校验失败：${preparation.message}`);
            return;
        }
        busy = true;
        try {
            const applied = await options.applyPreparation(preparation);
            if (lifecycle.isDisposed() || !applied) return;
            options.setStatus(`已更新 ${kindLabel} 骨骼资源 ${resource.name || resource.id}。`);
            lifecycle.close();
        } finally {
            busy = false;
        }
    })());
    cancelButton.onClick(options.eventOwner, () => lifecycle.close());

    options.setActiveDialog(dialog);
    dialog.show();
    dialog.centerOn(fgui.GRoot.inst, true);
    options.setDebugAttribute(
        "data-fairy-editor-skeleton-editor",
        `${resource.id}:${current.kind}:${current.width}x${current.height}:${current.anchorX},${current.anchorY}`,
    );
    options.setStatus(`正在编辑 ${kindLabel} 骨骼资源 ${resource.name || resource.id}。`);
}
