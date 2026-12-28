import {
    prepareSetImageResourceProps,
    prepareSetMovieClipResourceProps,
    prepareUpdateSettingsBatch,
    readImageResourceProps,
    type HighRiskTransactionPreparation,
} from "../commands/HighRiskAuthoringTransactions";
import type { EditorHighRiskTransaction } from "../model/EditorCommand";
import {
    BROWSER_PUBLISH_PROJECT_TYPE_LIST,
    type BrowserPublishProjectType,
} from "../model/BrowserLiveSession";
import {
    addDialogBackground,
    addInspectorLine,
    bindModalDialogLifecycle,
    createInspectorButton,
    createTimelineComboBox,
    reflowNestedGroups,
} from "../ui/EditorFormControls";
import { requestNestedEditorTextInput } from "./EditorDialogs";

type JsonObject = Record<string, unknown>;
type PackageLike = JsonObject & {
    id: string;
    name: string;
    compressPNG?: boolean | null;
    jpegQuality?: number | null;
    publish?: JsonObject | null;
    folders?: JsonObject[];
    resources?: JsonObject[];
};

export interface PublishSettingsEditorContext {
    getWorkingProject(): unknown | null;
    getActiveDialog(): fgui.Window | null;
    setActiveDialog(dialog: fgui.Window | null): void;
    getSupportedPublishProjectTypes?: () => readonly BrowserPublishProjectType[];
    applyPreparation(preparation: HighRiskTransactionPreparation): Promise<boolean>;
    publish(mode: "current" | "modified" | "all", projectType?: BrowserPublishProjectType): Promise<void>;
    setStatus(message: string): void;
    eventOwner: object;
}

const PUBLISH_TARGET_LABELS: Record<BrowserPublishProjectType, string> = {
    layabox: "LayaBox (预览+导出)",
    unity: "Unity (导出 ZIP)",
    cocoscreator: "CocosCreator (导出 ZIP)",
    threejs: "ThreeJS (导出 ZIP)",
    egret: "Egret (导出 ZIP)",
};

function object(value: unknown): JsonObject {
    return value && typeof value === "object" && !Array.isArray(value) ? value as JsonObject : {};
}

function text(panel: fgui.GComponent, name: string): string {
    return panel.getChild(name).asLabel.title.trim();
}

function setText(panel: fgui.GComponent, name: string, value: unknown): void {
    panel.getChild(name).asLabel.title = String(value ?? "");
}

function packagePublish(pkg: PackageLike): JsonObject {
    return structuredClone(pkg.publish || {
        name: pkg.name,
        path: "",
        branchPath: "",
        packageCount: 1,
        genCode: false,
        codePath: "",
        useGlobalAtlasSettings: true,
        maxAtlasSize: 2048,
        sizeOption: "pot",
        forceSquare: false,
        allowRotation: false,
        paging: true,
        extractAlpha: false,
        maxAtlasIndex: 0,
        atlases: [],
        excludedResourceIds: [],
    });
}

function layoutPublishSectionStack(
    panel: fgui.GComponent,
    groupNames: string[],
    sections: Array<{ members: string[]; visible?: boolean }>,
    startY = 6,
    gap = 10,
): void {
    for (const groupName of groupNames) {
        const group = panel.getChild(groupName) as unknown as { layout?: number } | null;
        if (group && typeof group.layout === "number") group.layout = 0;
    }
    let curY = startY;
    for (const section of sections) {
        const nodes = section.members
            .map((name) => panel.getChild(name))
            .filter((child): child is fgui.GObject => Boolean(child));
        if (nodes.length === 0) continue;
        if (section.visible === false) {
            for (const node of nodes) node.visible = false;
            continue;
        }
        let minY = Number.POSITIVE_INFINITY;
        let maxBottom = Number.NEGATIVE_INFINITY;
        for (const node of nodes) {
            if (!node.visible) continue;
            minY = Math.min(minY, node.y);
            maxBottom = Math.max(maxBottom, node.y + Math.max(1, node.height));
        }
        if (!Number.isFinite(minY)) continue;
        const dy = curY - minY;
        if (Math.abs(dy) > 0.5) {
            for (const node of nodes) node.y += dy;
        }
        curY += Math.max(18, Math.ceil(maxBottom - minY)) + gap;
    }
    if (typeof fgui.GGraph === "function") {
        let spacer = panel.getChild("publishLayoutBottomSpacer");
        if (!spacer) {
            spacer = new fgui.GGraph();
            spacer.name = "publishLayoutBottomSpacer";
            spacer.touchable = false;
            panel.addChild(spacer);
        }
        spacer.setXY(0, curY);
        spacer.setSize(1, 18);
    }
    (panel as unknown as { ensureBoundsCorrect?: () => void }).ensureBoundsCorrect?.();
}

export function showPublishSettingsEditor(options: PublishSettingsEditorContext): void {
    const project = options.getWorkingProject() as (JsonObject & { settings?: JsonObject; packages?: PackageLike[] }) | null;
    if (!project?.settings || !project.packages?.length) {
        options.setStatus("Publish settings unavailable: open a live browser workspace first.");
        return;
    }
    options.getActiveDialog()?.dispose();
    const dialog = new fgui.Window();
    dialog.modal = true;
    dialog.name = "desktopPublishSettingsDialog";
    const content = fgui.UIPackage.createObject("Builder", "PublishDialog").asCom;
    content.setSize(750, 588);
    content.getChild("n1")?.setSize(196, 518);
    content.getChild("pkgs")?.setSize(194, 516);
    content.getChild("n132")?.setSize(1, 519);
    content.getChild("n119")?.setXY(0, 542);
    for (const footerName of ["publishAll", "publishDesc", "publish", "close"]) {
        const btn = content.getChild(footerName);
        if (btn) btn.y = 553;
    }
    addDialogBackground(content);
    dialog.contentPane = content;
    const controller = content.getController("global");
    const globalPanel = content.getChild("globalSettings").asCom;
    const packagePanel = content.getChild("packageSettings").asCom;
    globalPanel.setSize(544, 484);
    packagePanel.setSize(544, 484);
    globalPanel.getController("support_atlas").selectedIndex = 1;
    packagePanel.getController("support_atlas").selectedIndex = 1;
    const layoutGlobalSections = (): void => {
        layoutPublishSectionStack(
            globalPanel,
            ["n56", "n52", "n53", "n54", "image"],
            [
                { members: ["n30"] },
                {
                    members: [
                        "n0", "n78", "n7", "n5", "n75", "n60", "path", "browse1", "branchPath", "browse3",
                        "fileExtension", "binaryFormat", "compressDesc", "twoPackages", "branchProcessing",
                        "2x", "3x", "4x", "seperatedAtlasForBranch",
                    ],
                },
                { members: ["image_bar", "n68", "n70", "jpegQuality", "compressPNG"], visible: false },
                { members: ["n38"] },
                {
                    members: [
                        "n31", "n49", "n73", "maxAtlasSize", "paging", "sizeOption",
                        "square", "rotation", "trimImage",
                    ],
                },
                { members: ["n44"] },
                {
                    members: [
                        "allowGenCode", "n12", "n14", "n16", "n18", "codePath", "browse2",
                        "classNamePrefix", "memberNamePrefix", "ignoreNoname", "getMemberByName", "codePackageName",
                    ],
                },
            ],
            6,
            8,
        );
    };
    const layoutPackageSections = (): void => {
        layoutPublishSectionStack(
            packagePanel,
            ["n69", "pack", "atlas", "code", "exclude"],
            [
                { members: ["pack_bar"] },
                {
                    members: [
                        "n29", "n170", "n191", "n195", "fileName", "path", "browse1",
                        "branchPath", "browse3", "pathOption", "n177", "n197", "twoPackages",
                    ],
                },
                { members: ["atlas_bar"] },
                {
                    members: [
                        "atlasOption", "openDefinition", "n187", "n188", "maxAtlasSize",
                        "paging", "sizeOption", "square", "rotation", "extractAlpha",
                    ],
                },
                { members: ["code_bar"] },
                { members: ["genCode", "t0", "codePath", "browse2", "codePathOption"] },
                { members: ["exclude_bar"] },
                { members: ["n183", "n180", "excludedList", "removeExcluded", "addExcluded"] },
            ],
            6,
            8,
        );
    };
    reflowNestedGroups(globalPanel);
    reflowNestedGroups(packagePanel);
    const projectSettings = structuredClone(project.settings);
    const publish = object(projectSettings.publish);
    const atlas = object(publish.atlasSetting);
    setText(globalPanel, "path", publish.path);
    setText(globalPanel, "branchPath", publish.branchPath);
    setText(globalPanel, "fileExtension", publish.fileExtension ?? "fui");
    globalPanel.getChild("binaryFormat").asButton.selected = publish.binaryFormat !== false;
    globalPanel.getChild("compressDesc").asButton.selected = publish.compressDesc === true;
    globalPanel.getChild("twoPackages").asButton.selected = Number(publish.packageCount ?? 1) === 2;
    globalPanel.getChild("branchProcessing").asComboBox.value = String(publish.branchProcessing ?? 0);
    globalPanel.getChild("seperatedAtlasForBranch").asButton.selected = publish.seperatedAtlasForBranch === true;
    const highResolution = Number(publish.includeHighResolution ?? 0);
    globalPanel.getChild("2x").asButton.selected = (highResolution & 1) !== 0;
    globalPanel.getChild("3x").asButton.selected = (highResolution & 2) !== 0;
    globalPanel.getChild("4x").asButton.selected = (highResolution & 4) !== 0;
    setText(globalPanel, "jpegQuality", publish.jpegQuality ?? 80);
    globalPanel.getChild("compressPNG").asComboBox.selectedIndex = publish.compressPNG === true ? 1 : 0;
    globalPanel.getChild("maxAtlasSize").asComboBox.value = String(atlas.maxSize ?? 2048);
    globalPanel.getChild("paging").asButton.selected = atlas.paging !== false;
    globalPanel.getChild("sizeOption").asComboBox.value = String(atlas.sizeOption ?? "pot");
    globalPanel.getChild("square").asButton.selected = atlas.forceSquare === true;
    globalPanel.getChild("rotation").asButton.selected = atlas.allowRotation === true;
    globalPanel.getChild("trimImage").asButton.selected = atlas.trimImage === true;
    const codeGen = object(publish.codeGeneration);
    const allowGenCode = globalPanel.getChild("allowGenCode").asButton;
    allowGenCode.selected = codeGen.allowGenCode === true;
    allowGenCode.enabled = true;
    allowGenCode.tooltips = "启用浏览器内置代码生成（输出至导出 ZIP 内的 code/ 隔离目录，不写入本地磁盘路径）。";
    setText(globalPanel, "codePath", codeGen.codePath ?? "code");
    globalPanel.getChild("codePath").enabled = false;
    globalPanel.getChild("codePath").tooltips = "浏览器发布固定将代码写入导出 ZIP 内的 code/ 隔离目录，忽略主机本地路径。";
    setText(globalPanel, "classNamePrefix", codeGen.classNamePrefix ?? "UI_");
    setText(globalPanel, "memberNamePrefix", codeGen.memberNamePrefix ?? "m_");
    globalPanel.getChild("ignoreNoname").asButton.selected = codeGen.ignoreNoname === true;
    globalPanel.getChild("getMemberByName").asButton.selected = codeGen.getMemberByName === true;
    setText(globalPanel, "codePackageName", codeGen.packageName ?? "");
    const syncGlobalCodeGenFields = (): void => {
        const enabled = allowGenCode.selected;
        for (const name of ["classNamePrefix", "memberNamePrefix", "ignoreNoname", "getMemberByName", "codePackageName"]) {
            globalPanel.getChild(name).enabled = enabled;
        }
    };
    syncGlobalCodeGenFields();
    allowGenCode.on(fgui.Events.STATE_CHANGED, options.eventOwner, syncGlobalCodeGenFields);
    for (const name of ["browse1", "browse2", "browse3"]) {
        const globalBrowse = globalPanel.getChild(name);
        if (globalBrowse) globalBrowse.visible = false;
        const pkgBrowse = packagePanel.getChild(name);
        if (pkgBrowse) pkgBrowse.visible = false;
    }
    for (const name of ["path", "branchPath", "codePath"]) {
        const input = globalPanel.getChild(name);
        if (input) {
            input.x = 113;
            input.setSize(400, 20);
        }
    }
    for (const [name, infoName] of [["path", "n177"], ["branchPath", "n197"]] as const) {
        const input = packagePanel.getChild(name);
        if (input) {
            input.x = 113;
            input.setSize(372, 20);
        }
        const info = packagePanel.getChild(infoName);
        if (info) info.x = 493;
    }
    const pkgCodePath = packagePanel.getChild("codePath");
    if (pkgCodePath) {
        pkgCodePath.x = 113;
        pkgCodePath.setSize(400, 20);
    }
    for (const name of ["n187", "n188"]) {
        const labelNode = packagePanel.getChild(name);
        if (labelNode) labelNode.x = 11;
    }
    for (const name of ["maxAtlasSize", "sizeOption"]) {
        const combo = packagePanel.getChild(name);
        if (combo) combo.x = 113;
    }
    for (const name of ["paging", "square"]) {
        const checkbox = packagePanel.getChild(name);
        if (checkbox) checkbox.x = 234;
    }
    const pkgRotation = packagePanel.getChild("rotation");
    if (pkgRotation) pkgRotation.x = 329;
    const pkgOpenDef = packagePanel.getChild("openDefinition");
    if (pkgOpenDef) pkgOpenDef.x = 397;
    const pkgPathOption = packagePanel.getChild("pathOption");
    if (pkgPathOption) pkgPathOption.x = 113;
    const pkgCodePathOption = packagePanel.getChild("codePathOption");
    if (pkgCodePathOption) pkgCodePathOption.x = 113;
    const pkgAtlasOption = packagePanel.getChild("atlasOption");
    if (pkgAtlasOption) pkgAtlasOption.x = 113;
    const pkgExtractAlpha = packagePanel.getChild("extractAlpha");
    if (pkgExtractAlpha) pkgExtractAlpha.x = 113;
    const pkgGenCode = packagePanel.getChild("genCode");
    if (pkgGenCode) pkgGenCode.x = 113;
    for (const name of ["n30", "n38", "n44"]) {
        const sectionBar = globalPanel.getChild(name);
        if (sectionBar) sectionBar.touchable = false;
    }
    for (const name of ["pathOption", "codePathOption"]) {
        const optionCheck = packagePanel.getChild(name);
        if (optionCheck) {
            optionCheck.enabled = false;
            optionCheck.tooltips = "浏览器端发布统一输出至工作区运行时目录，无需覆盖本地路径。";
        }
    }

    const drafts = new Map(project.packages.map((pkg) => [pkg.id, {
        compressPNG: pkg.compressPNG ?? null,
        jpegQuality: pkg.jpegQuality ?? null,
        publish: packagePublish(pkg),
    }]));
    const pendingResourceAtlasModes = new Map<string, string>();
    const resourceAtlasKey = (packageId: string, resourceId: string): string => `${packageId}\0${resourceId}`;
    const resourceAtlasMode = (pkg: PackageLike, resource: JsonObject): string => {
        const pending = pendingResourceAtlasModes.get(resourceAtlasKey(pkg.id, String(resource.id || "")));
        if (pending !== undefined) return pending;
        if (resource.kind === "image") return String(object(resource.image).textureSetMode || "");
        if (resource.kind === "movieClip") return String(object(resource.movieClip).textureSetMode || "");
        return "";
    };
    let selectedPackageId = "";
    const excludedList = packagePanel.getChild("excludedList").asList;
    const renderExcluded = (): void => {
        excludedList.removeChildrenToPool();
        const pkg = project.packages!.find((candidate) => candidate.id === selectedPackageId);
        const excluded = object(drafts.get(selectedPackageId)?.publish).excludedResourceIds;
        const ids = Array.isArray(excluded) ? excluded.map(String) : [];
        const resources = Array.isArray(pkg?.resources) ? pkg.resources.map(object) : [];
        for (const id of ids) {
            const resource = resources.find((candidate) => candidate.id === id);
            const item = excludedList.addItemFromPool().asButton;
            item.getChild("title").asLabel.title = String(resource?.name || id);
            item.data = id;
        }
        if (excludedList.numChildren) excludedList.selectedIndex = 0;
    };
    const storePackagePanel = (): void => {
        if (!selectedPackageId) return;
        const draft = drafts.get(selectedPackageId);
        if (!draft) return;
        const current = object(draft.publish);
        draft.publish = {
            ...current,
            name: text(packagePanel, "fileName"),
            path: text(packagePanel, "path"),
            branchPath: text(packagePanel, "branchPath"),
            packageCount: packagePanel.getChild("twoPackages").asButton.selected ? 2 : 1,
            genCode: packagePanel.getChild("genCode").asButton.selected,
            codePath: text(packagePanel, "codePath"),
            useGlobalAtlasSettings: packagePanel.getChild("atlasOption").asButton.selected,
            maxAtlasSize: Number(packagePanel.getChild("maxAtlasSize").asComboBox.value),
            sizeOption: packagePanel.getChild("sizeOption").asComboBox.value,
            forceSquare: packagePanel.getChild("square").asButton.selected,
            allowRotation: packagePanel.getChild("rotation").asButton.selected,
            paging: packagePanel.getChild("paging").asButton.selected,
            extractAlpha: packagePanel.getChild("extractAlpha").asButton.selected,
        };
    };
    const showPackage = (packageId: string): void => {
        storePackagePanel();
        selectedPackageId = packageId;
        const draft = drafts.get(packageId);
        const current = object(draft?.publish);
        setText(packagePanel, "fileName", current.name);
        setText(packagePanel, "path", current.path);
        setText(packagePanel, "branchPath", current.branchPath);
        packagePanel.getChild("twoPackages").asButton.selected = Number(current.packageCount ?? 1) === 2;
        packagePanel.getChild("atlasOption").asButton.selected = current.useGlobalAtlasSettings !== false;
        packagePanel.getChild("maxAtlasSize").asComboBox.value = String(current.maxAtlasSize ?? 2048);
        packagePanel.getChild("sizeOption").asComboBox.value = String(current.sizeOption ?? "pot");
        packagePanel.getChild("square").asButton.selected = current.forceSquare === true;
        packagePanel.getChild("rotation").asButton.selected = current.allowRotation === true;
        packagePanel.getChild("paging").asButton.selected = current.paging !== false;
        packagePanel.getChild("extractAlpha").asButton.selected = current.extractAlpha === true;
        const genCode = packagePanel.getChild("genCode").asButton;
        genCode.selected = current.genCode === true;
        genCode.enabled = true;
        genCode.tooltips = "为此包生成绑定代码（需同时勾选全局“允许发布代码”，随发布 ZIP 输出至 code/ 目录）。";
        setText(packagePanel, "codePath", current.codePath);
        packagePanel.getChild("codePath").enabled = false;
        renderExcluded();
        layoutPackageSections();
        syncAddExcludedPosition();
        controller.selectedIndex = 0;
    };

    const removeExcludedButton = packagePanel.getChild("removeExcluded").asButton;
    const addExcluded = createInspectorButton(
        packagePanel,
        "addExcluded",
        "+",
        Math.max(8, removeExcludedButton.x - 28),
        removeExcludedButton.y,
        23,
    );
    const syncAddExcludedPosition = (): void => {
        addExcluded.setXY(Math.max(8, removeExcludedButton.x - 28), removeExcludedButton.y);
    };
    syncAddExcludedPosition();
    addExcluded.tooltips = "添加发布时排除的资源";
    addExcluded.onClick(options.eventOwner, () => void (async () => {
        const pkg = project.packages!.find((candidate) => candidate.id === selectedPackageId);
        const resources = Array.isArray(pkg?.resources) ? pkg.resources.map(object) : [];
        const answer = (await requestNestedEditorTextInput(
            { eventOwner: options.eventOwner, setStatus: options.setStatus, parentDialog: dialog },
            "desktopPublishAddExcludedDialog",
            "添加排除资源",
            `输入要排除的资源名称或 ID：${resources.slice(0, 20).map((resource) => `${resource.name || resource.id}(${resource.id})`).join(", ")}`,
            "",
            "添加",
            (value) => {
                const trimmed = value.trim();
                if (!trimmed) return "请输入资源名称或 ID。";
                const matched = resources.find((candidate) => candidate.id === trimmed || candidate.name === trimmed);
                if (!matched) return "Excluded resource was not found in the selected package.";
                return null;
            },
        ))?.trim();
        if (!answer || dialog.isDisposed) return;
        const resource = resources.find((candidate) => candidate.id === answer || candidate.name === answer);
        if (!resource) {
            options.setStatus("Excluded resource was not found in the selected package.");
            return;
        }
        const draft = drafts.get(selectedPackageId);
        if (!draft) return;
        const current = object(draft.publish);
        const ids = Array.isArray(current.excludedResourceIds) ? current.excludedResourceIds.map(String) : [];
        if (!ids.includes(String(resource.id))) ids.push(String(resource.id));
        draft.publish = { ...current, excludedResourceIds: ids };
        renderExcluded();
    })());
    packagePanel.getChild("removeExcluded").asButton.onClick(options.eventOwner, () => {
        const item = excludedList.selectedIndex >= 0 ? excludedList.getChildAt(excludedList.selectedIndex) : null;
        const draft = drafts.get(selectedPackageId);
        if (!item || !draft) return;
        const current = object(draft.publish);
        draft.publish = {
            ...current,
            excludedResourceIds: (Array.isArray(current.excludedResourceIds) ? current.excludedResourceIds.map(String) : [])
                .filter((id) => id !== String(item.data || "")),
        };
        renderExcluded();
    });

    packagePanel.getChild("openDefinition").asButton.onClick(options.eventOwner, () => {
        storePackagePanel();
        const draft = drafts.get(selectedPackageId);
        const pkg = project.packages!.find((candidate) => candidate.id === selectedPackageId);
        if (!draft || !pkg) return;
        const atlasDialog = new fgui.Window();
        atlasDialog.modal = true;
        const atlasContent = fgui.UIPackage.createObject("Builder", "AtlasDefinitionDialog").asCom;
        addDialogBackground(atlasContent);
        const atlasList = atlasContent.getChild("atlasList").asList;
        const resourceList = atlasContent.getChild("resList").asList;
        const max = atlasContent.getChild("max").asLabel;
        const compression = atlasContent.getChild("compression").asButton;
        let currentPublish = object(draft.publish);
        let atlases = (Array.isArray(currentPublish.atlases) ? currentPublish.atlases : []).map((entry) => ({
            index: Number(object(entry).index),
            name: String(object(entry).name || ""),
            compression: object(entry).compression === true,
        })).filter((entry) => Number.isInteger(entry.index));
        let selectedAtlas = 0;
        max.title = String(Number(currentPublish.maxAtlasIndex ?? 10));
        const storeAtlas = (): void => {
            for (let index = 0; index < atlasList.numChildren && index < atlases.length; index += 1) {
                const row = atlasList.getChildAt(index).asButton;
                const editedName = row.getChild("name")?.asLabel?.title?.trim();
                if (editedName) atlases[index].name = editedName;
            }
            const atlas = atlases[selectedAtlas];
            if (atlas) atlas.compression = compression.selected;
        };
        const renderResources = (): void => {
            resourceList.removeChildrenToPool();
            const atlas = atlases[selectedAtlas];
            const resources = Array.isArray(pkg.resources) ? pkg.resources.map(object) : [];
            for (const resource of resources.filter((candidate) => candidate.kind === "image" || candidate.kind === "movieClip" || candidate.kind === "font")) {
                const item = resourceList.addItemFromPool().asButton;
                const assignable = resource.kind === "image" || resource.kind === "movieClip";
                item.title = String(resource.name || resource.id || "resource");
                item.data = { resourceId: String(resource.id || ""), kind: String(resource.kind || "") };
                item.selected = Boolean(atlas && assignable && resourceAtlasMode(pkg, resource) === String(atlas.index));
                item.touchable = Boolean(atlas && assignable);
                item.grayed = !assignable;
                item.tooltips = resource.kind === "image"
                    ? "点击切换该图片是否属于当前 Atlas 页。"
                    : resource.kind === "movieClip"
                        ? "点击切换该动画是否属于当前 Atlas 页。"
                        : "位图字体的图集归属由其关联图片资源的纹理集决定（可在字体编辑器修改关联纹理）。";
            }
        };
        const renderAtlases = (): void => {
            atlasList.removeChildrenToPool();
            atlases.sort((left, right) => left.index - right.index);
            atlases.forEach((atlas) => {
                const item = atlasList.addItemFromPool().asButton;
                item.getChild("index").text = String(atlas.index);
                item.getChild("name").asLabel.title = atlas.name;
            });
            selectedAtlas = Math.max(0, Math.min(selectedAtlas, atlases.length - 1));
            atlasList.selectedIndex = atlases.length ? selectedAtlas : -1;
            compression.selected = atlases[selectedAtlas]?.compression === true;
            renderResources();
        };
        atlasList.on(fgui.Events.CLICK_ITEM, options.eventOwner, () => {
            storeAtlas();
            selectedAtlas = atlasList.selectedIndex;
            compression.selected = atlases[selectedAtlas]?.compression === true;
            renderResources();
        });
        resourceList.on(fgui.Events.CLICK_ITEM, options.eventOwner, (itemObject: fgui.GObject) => {
            const atlas = atlases[selectedAtlas];
            const data = itemObject.data as { resourceId?: string; kind?: string } | null;
            if (!atlas || (data?.kind !== "image" && data?.kind !== "movieClip") || !data.resourceId) return;
            const resource = (pkg.resources || []).map(object).find((candidate) => candidate.id === data.resourceId);
            if (!resource) return;
            const key = resourceAtlasKey(pkg.id, data.resourceId);
            pendingResourceAtlasModes.set(
                key,
                resourceAtlasMode(pkg, resource) === String(atlas.index) ? "" : String(atlas.index),
            );
            renderResources();
        });
        const addAtlas = createInspectorButton(atlasContent, "addAtlas", "新建", 200, 449, 48);
        const removeAtlas = createInspectorButton(atlasContent, "removeAtlas", "删除", 254, 449, 48);
        const renameAtlas = createInspectorButton(atlasContent, "renameAtlas", "重命名", 308, 449, 60);
        addAtlas.onClick(options.eventOwner, () => void (async () => {
            storeAtlas();
            const used = new Set(atlases.map((atlas) => atlas.index));
            let index = 0;
            while (used.has(index)) index += 1;
            const name = (await requestNestedEditorTextInput(
                { eventOwner: options.eventOwner, setStatus: options.setStatus, parentDialog: atlasDialog },
                "desktopAddAtlasDialog",
                "新建纹理集",
                "请输入纹理集名称：",
                `atlas-${index}`,
                "确定",
                (value) => (value.trim() ? null : "纹理集名称不能为空。"),
            ))?.trim();
            if (!name || atlasDialog.isDisposed) return;
            atlases.push({ index, name, compression: false });
            selectedAtlas = atlases.length - 1;
            renderAtlases();
        })());
        removeAtlas.onClick(options.eventOwner, () => {
            const removed = atlases[selectedAtlas];
            if (!removed) return;
            for (const resource of (pkg.resources || []).map(object).filter((candidate) => (
                candidate.kind === "image" || candidate.kind === "movieClip"
            ))) {
                if (resourceAtlasMode(pkg, resource) === String(removed.index)) {
                    pendingResourceAtlasModes.set(resourceAtlasKey(pkg.id, String(resource.id || "")), "");
                }
            }
            atlases.splice(selectedAtlas, 1);
            selectedAtlas = Math.max(0, selectedAtlas - 1);
            renderAtlases();
        });
        renameAtlas.onClick(options.eventOwner, () => void (async () => {
            const atlas = atlases[selectedAtlas];
            if (!atlas) return;
            const name = (await requestNestedEditorTextInput(
                { eventOwner: options.eventOwner, setStatus: options.setStatus, parentDialog: atlasDialog },
                "desktopRenameAtlasDialog",
                "重命名纹理集",
                "请输入新的纹理集名称：",
                atlas.name,
                "确定",
                (value) => (value.trim() ? null : "纹理集名称不能为空。"),
            ))?.trim();
            if (!name || atlasDialog.isDisposed) return;
            atlas.name = name;
            renderAtlases();
        })());
        atlasContent.getChild("close").asButton.onClick(options.eventOwner, () => {
            storeAtlas();
            const maxAtlasIndex = Number(max.title);
            if (!Number.isInteger(maxAtlasIndex) || maxAtlasIndex < 0 || maxAtlasIndex > 255
                || atlases.some((atlas) => atlas.index < 0 || atlas.index > maxAtlasIndex)) {
                options.setStatus("纹理集索引必须是 0 到最大索引之间的整数。");
                return;
            }
            currentPublish = { ...currentPublish, maxAtlasIndex, atlases };
            draft.publish = currentPublish;
            atlasDialog.dispose();
        });
        renderAtlases();
        atlasDialog.contentPane = atlasContent;
        atlasDialog.show();
        atlasDialog.centerOn(fgui.GRoot.inst, true);
    });

    const packageList = content.getChild("pkgs").asList;
    packageList.removeChildrenToPool();
    const globalItem = packageList.addItemFromPool().asButton;
    globalItem.title = "全局设置";
    globalItem.data = "";
    for (const pkg of project.packages) {
        const item = packageList.addItemFromPool().asButton;
        item.title = pkg.name;
        item.data = pkg.id;
    }
    packageList.on(fgui.Events.CLICK_ITEM, options.eventOwner, (itemObject: fgui.GObject) => {
        const packageId = String(itemObject.data ?? "");
        if (packageId) showPackage(packageId);
        else {
            storePackagePanel();
            selectedPackageId = "";
            controller.selectedIndex = 1;
        }
    });
    controller.on?.(fgui.Events.STATE_CHANGED, options.eventOwner, () => {
        if (controller.selectedIndex === 0 && !selectedPackageId && project.packages && project.packages.length > 0) {
            packageList.selectedIndex = 1;
            showPackage(project.packages[0].id);
        } else if (controller.selectedIndex === 0) {
            syncAddExcludedPosition();
        } else if (controller.selectedIndex === 1) {
            storePackagePanel();
            selectedPackageId = "";
            packageList.selectedIndex = 0;
        }
    });
    packageList.selectedIndex = 0;
    controller.selectedIndex = 1;
    content.getChild("publishDesc").asButton.title = "发布已修改";
    content.getChild("publishDesc").enabled = true;
    content.getChild("publishDesc").tooltips = "仅重新发布本次浏览器会话中修改过的包。";

    const supportedTargets = options.getSupportedPublishProjectTypes?.().length
        ? options.getSupportedPublishProjectTypes()
        : BROWSER_PUBLISH_PROJECT_TYPE_LIST;
    addInspectorLine(content, "publishTargetEngineLabel", "目标引擎", 398, 556, 58, "#bdbdbd");
    const targetEngineSelect = createTimelineComboBox(
        content,
        "publishTargetEngine",
        458,
        554,
        180,
        supportedTargets.map((target) => PUBLISH_TARGET_LABELS[target] || target),
        [...supportedTargets],
        Math.max(0, supportedTargets.indexOf("layabox")),
    );
    targetEngineSelect.tooltips = "选择浏览器发布目标引擎：LayaBox 会同步更新画布与测试预览；其他引擎直接打包对应格式 ZIP 下载，不覆盖编辑器预览包。";

    const commitAndPublish = async (mode: "current" | "modified" | "all"): Promise<void> => {
        storePackagePanel();
        const jpegQuality = Number(text(globalPanel, "jpegQuality"));
        if (!Number.isInteger(jpegQuality) || jpegQuality < 0 || jpegQuality > 100) {
            options.setStatus("Publish settings skipped: JPEG quality must be an integer from 0 to 100.");
            return;
        }
        const hasCodeGeneration = Boolean(
            publish.codeGeneration
            && typeof publish.codeGeneration === "object"
            && !Array.isArray(publish.codeGeneration),
        );
        const nextCodeGeneration = hasCodeGeneration || allowGenCode.selected
            ? {
                ...object(publish.codeGeneration),
                allowGenCode: allowGenCode.selected,
                ...(allowGenCode.selected ? {
                    classNamePrefix: text(globalPanel, "classNamePrefix"),
                    memberNamePrefix: text(globalPanel, "memberNamePrefix"),
                    ignoreNoname: globalPanel.getChild("ignoreNoname").asButton.selected,
                    getMemberByName: globalPanel.getChild("getMemberByName").asButton.selected,
                    packageName: text(globalPanel, "codePackageName"),
                } : {}),
            }
            : undefined;
        projectSettings.publish = {
            ...publish,
            path: text(globalPanel, "path"),
            branchPath: text(globalPanel, "branchPath"),
            fileExtension: text(globalPanel, "fileExtension"),
            binaryFormat: globalPanel.getChild("binaryFormat").asButton.selected,
            compressDesc: globalPanel.getChild("compressDesc").asButton.selected,
            packageCount: globalPanel.getChild("twoPackages").asButton.selected ? 2 : 1,
            branchProcessing: Number(globalPanel.getChild("branchProcessing").asComboBox.value),
            seperatedAtlasForBranch: globalPanel.getChild("seperatedAtlasForBranch").asButton.selected,
            includeHighResolution: (globalPanel.getChild("2x").asButton.selected ? 1 : 0)
                | (globalPanel.getChild("3x").asButton.selected ? 2 : 0)
                | (globalPanel.getChild("4x").asButton.selected ? 4 : 0),
            jpegQuality,
            compressPNG: globalPanel.getChild("compressPNG").asComboBox.selectedIndex === 1,
            ...(nextCodeGeneration ? { codeGeneration: nextCodeGeneration } : {}),
            atlasSetting: {
                ...atlas,
                maxSize: Number(globalPanel.getChild("maxAtlasSize").asComboBox.value),
                paging: globalPanel.getChild("paging").asButton.selected,
                sizeOption: globalPanel.getChild("sizeOption").asComboBox.value,
                forceSquare: globalPanel.getChild("square").asButton.selected,
                allowRotation: globalPanel.getChild("rotation").asButton.selected,
                trimImage: globalPanel.getChild("trimImage").asButton.selected,
            },
        };
        const workingProject = options.getWorkingProject();
        const preparation = prepareUpdateSettingsBatch(
            workingProject,
            projectSettings,
            project.packages!.map((pkg) => ({ selector: { packageId: pkg.id }, settings: drafts.get(pkg.id)! })),
        );
        if (preparation.ok === false && preparation.code !== "settings_unchanged") {
            await options.applyPreparation(preparation);
            return;
        }
        const transactions: EditorHighRiskTransaction[] = preparation.ok ? [preparation.transaction] : [];
        for (const [key, textureSetMode] of pendingResourceAtlasModes) {
            const [packageId, resourceId] = key.split("\0");
            const currentProject = workingProject as { packages?: PackageLike[] } | null;
            const resource = currentProject?.packages?.find((pkg) => pkg.id === packageId)
                ?.resources?.map(object).find((candidate) => candidate.id === resourceId);
            if (!resource) continue;
            if (resource.kind === "image") {
                const imagePreparation = prepareSetImageResourceProps(
                    workingProject,
                    { packageId, resourceId },
                    { ...readImageResourceProps(resource), textureSetMode },
                );
                if (imagePreparation.ok) transactions.push(imagePreparation.transaction);
                else if (imagePreparation.code !== "image_properties_unchanged") {
                    await options.applyPreparation(imagePreparation);
                    return;
                }
            } else if (resource.kind === "movieClip") {
                const draftMaxAtlas = Number(object(drafts.get(packageId)?.publish).maxAtlasIndex ?? 10);
                const movieClipPreparation = prepareSetMovieClipResourceProps(
                    workingProject,
                    { packageId, resourceId },
                    { textureSetMode },
                    { maxAtlasIndex: Number.isInteger(draftMaxAtlas) ? draftMaxAtlas : undefined },
                );
                if (movieClipPreparation.ok) transactions.push(movieClipPreparation.transaction);
                else if (movieClipPreparation.code !== "movieclip_properties_unchanged") {
                    await options.applyPreparation(movieClipPreparation);
                    return;
                }
            }
        }
        if (transactions.length) {
            const operations = transactions.flatMap((transaction) => transaction.operations || [transaction.operation]);
            const inverseOperations = transactions.slice().reverse()
                .flatMap((transaction) => transaction.inverseOperations || [transaction.inverseOperation]);
            if (!await options.applyPreparation({
                ok: true,
                transaction: {
                    summary: "Update publish settings and Atlas membership",
                    operation: operations[0] as EditorHighRiskTransaction["operation"],
                    inverseOperation: inverseOperations[0],
                    operations,
                    inverseOperations,
                },
            })) return;
        }
        const selectedTarget = (targetEngineSelect.value || "layabox") as BrowserPublishProjectType;
        dialog.dispose();
        await options.publish(mode, selectedTarget);
    };
    content.getChild("publish").asButton.onClick(options.eventOwner, () => void commitAndPublish("current"));
    content.getChild("publishDesc").asButton.onClick(options.eventOwner, () => void commitAndPublish("modified"));
    content.getChild("publishAll").asButton.onClick(options.eventOwner, () => void commitAndPublish("all"));
    const publishLifecycle = bindModalDialogLifecycle(dialog, {
        eventOwner: options.eventOwner,
        getActiveDialog: options.getActiveDialog,
        setActiveDialog: options.setActiveDialog,
    });
    content.getChild("close").asButton.onClick(options.eventOwner, () => publishLifecycle.close());
    options.setActiveDialog(dialog);
    dialog.show();
    layoutGlobalSections();
    layoutPackageSections();
    syncAddExcludedPosition();
    options.setStatus("正在编辑发布设置，修改后请先保存工作区再发布。");
}
