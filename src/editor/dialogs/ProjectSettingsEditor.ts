import {
    prepareAddProjectBranch,
    prepareRemoveProjectBranch,
    prepareRenameProjectBranch,
    prepareUpdateDisplayNodeGears,
    prepareUpdateProjectSettings,
    type HighRiskTransactionPreparation,
} from "../commands/HighRiskAuthoringTransactions";
import {
    collectBrowserLanguageEntries,
    createBrowserLanguageCommands,
    createBrowserLanguageXml,
    formatBrowserLanguageAuditCopyText,
    formatBrowserLanguageAuditItemLine,
    formatBrowserLanguageAuditSummary,
    inspectBrowserLanguageCoverage,
    normalizeBrowserLanguagePath,
    readBrowserLanguageValues,
    type BrowserLanguageAuditFilter,
    type BrowserLanguageAuditReport,
} from "../services/BrowserLanguageFiles";
import { pickBrowserFile } from "../services/BrowserProjectImport";
import type { SetDisplayNodePropsCommand } from "../model/EditorCommand";
import type {
    ComponentInstanceEditableProperties,
    DisplayNodeEditableProps,
    EditorCommandOperation,
    EditorHighRiskTransaction,
} from "../model/EditorCommand";
import { createOpId, findDisplayNode } from "../commands/AuthoringTransactionSupport";
import { readListProperties, readTextInputProperties } from "../commands/DisplayListReaders";
import {
    addDialogBackground,
    addInspectorLine,
    bindModalDialogLifecycle,
    createDialogButton,
    createInspectorButton,
    disposePopupMenu,
    openBrowserColorPicker,
    setActionEnabled,
    setOverflowText,
} from "../ui/EditorFormControls";
import {
    PROJECT_SETTINGS_PAGE_TO_TAB,
    PROJECT_SETTINGS_TAB_PAGES,
    normalizeHexColor,
    type ProjectSettingsTabId,
} from "../runtime/ProjectSettingsQuickPresets";
import { requestNestedEditorConfirm, requestNestedEditorTextInput } from "./EditorDialogs";

type JsonObject = Record<string, unknown>;

export interface ProjectSettingsEditorContext {
    getWorkingProject(): unknown | null;
    getActiveDialog(): fgui.Window | null;
    setActiveDialog(dialog: fgui.Window | null): void;
    applyPreparation(preparation: HighRiskTransactionPreparation): Promise<boolean>;
    applyDisplayNodeCommands(commands: SetDisplayNodePropsCommand[], summary: string): Promise<boolean>;
    download(blob: Blob, fileName: string): void;
    runWorkspaceTextFileTask(task: (files: {
        read(path: string): Promise<string | null>;
        write(path: string, content: string): Promise<void>;
    }) => Promise<void>): Promise<void>;
    setStatus(message: string): void;
    setDebugAttribute?: (name: string, value: string) => void;
    initialTab?: ProjectSettingsTabId;
    eventOwner: object;
}

function showBrowserLanguageAuditPreviewDialog(
    options: Pick<ProjectSettingsEditorContext, "setStatus" | "eventOwner">,
    title: string,
    report: BrowserLanguageAuditReport,
    sourceOnly: boolean,
    registerChildDialog: (dialog: fgui.Window | null) => void,
): void {
    const previewDialog = new fgui.Window();
    previewDialog.modal = true;
    previewDialog.name = "desktopLanguageAuditPreviewDialog";
    const content = fgui.UIPackage.createObject("Builder", "ConfirmDialog").asCom;
    content.setSize(660, 500);
    previewDialog.contentPane = content;
    content.getChild("frame").asLabel.title = title;
    content.getChild("n1").visible = false;
    content.getChild("n2").visible = false;
    content.getChild("n3").visible = false;

    const summaryText = formatBrowserLanguageAuditSummary(report, sourceOnly);
    const summaryLine = addInspectorLine(content, "languageAuditSummary", summaryText, 14, 30, 632, "#bdbdbd");
    setOverflowText(summaryLine, summaryText);

    const filters: Array<{ key: BrowserLanguageAuditFilter; label: string }> = sourceOnly
        ? [{ key: "all", label: `全部 (${report.totalSource})` }]
        : [
            { key: "all", label: `全部 (${report.items.length})` },
            { key: "missing", label: `缺失 (${report.missing})` },
            { key: "empty", label: `空值 (${report.empty})` },
            { key: "unchanged", label: `同源文 (${report.unchanged})` },
            { key: "extra", label: `冗余 (${report.extra})` },
        ];
    let activeFilter: BrowserLanguageAuditFilter = !sourceOnly && report.missing > 0 ? "missing" : "all";
    const filterButtons = new Map<BrowserLanguageAuditFilter, fgui.GButton>();
    let filterX = 12;
    for (const entry of filters) {
        const width = Math.max(88, Math.min(126, 40 + entry.label.length * 7));
        const button = createInspectorButton(content, `languageAuditFilter_${entry.key}`, entry.label, filterX, 54, width);
        filterButtons.set(entry.key, button);
        filterX += width + 6;
    }

    const listHost = fgui.UIPackage.createObject("Builder", "ConsoleView").asCom;
    listHost.name = "languageAuditListHost";
    listHost.setXY(12, 84);
    listHost.setSize(636, 360);
    for (const childName of ["btnCopy", "btnClear", "n12", "n9"]) {
        const child = listHost.getChild(childName);
        if (child) child.visible = false;
    }
    const list = listHost.getChild("list").asList;
    list.name = "languageAuditList";
    list.setXY(0, 0);
    list.setSize(636, 360);
    list.selectionMode = fgui.ListSelectionMode.Multiple;
    content.addChild(listHost);

    const emptyLine = addInspectorLine(content, "languageAuditEmpty", "当前筛选条件下没有条目。", 24, 102, 580, "#878787");
    const copyButton = createInspectorButton(content, "languageAuditCopy", "复制当前列表", 12, 458, 120);
    const closeButton = createInspectorButton(content, "languageAuditClose", "关闭", 552, 458, 96);

    const renderList = (): void => {
        for (const [key, button] of filterButtons.entries()) {
            button.selected = key === activeFilter;
        }
        list.removeChildrenToPool();
        const items = activeFilter === "all"
            ? report.items
            : report.items.filter((item) => item.status === activeFilter);
        const rowWidth = Math.max(240, list.width - 18);
        const visibleLimit = 300;
        const shown = items.slice(0, visibleLimit);
        for (const [index, item] of shown.entries()) {
            const row = list.addItemFromPool().asButton;
            const icon = row.asCom.getChild("icon");
            if (icon) icon.visible = false;
            const bg = row.asCom.getController("bg");
            if (bg) bg.selectedIndex = index % 2;
            const titleField = row.asCom.getChild("title").asRichTextField;
            titleField.ubbEnabled = false;
            titleField.setXY(8, 3);
            titleField.setSize(rowWidth - 16, 18);
            titleField.color = item.status === "missing" || item.status === "empty"
                ? "#f0c36d"
                : item.status === "extra"
                    ? "#ff9b9b"
                    : item.status === "unchanged"
                        ? "#9ecbff"
                        : "#bdbdbd";
            const lineText = formatBrowserLanguageAuditItemLine(item, sourceOnly);
            titleField.text = lineText;
            titleField.ensureSizeCorrect();
            row.setSize(rowWidth, Math.max(22, Math.ceil(titleField.height) + 6));
            row.tooltips = lineText;
        }
        if (items.length > visibleLimit) {
            const noteRow = list.addItemFromPool().asButton;
            const icon = noteRow.asCom.getChild("icon");
            if (icon) icon.visible = false;
            const titleField = noteRow.asCom.getChild("title").asRichTextField;
            titleField.ubbEnabled = false;
            titleField.setXY(8, 3);
            titleField.setSize(rowWidth - 16, 18);
            titleField.color = "#878787";
            titleField.text = `… 已显示前 ${visibleLimit} 条（共 ${items.length} 条），点击“复制当前列表”可获取全部条目。`;
            titleField.ensureSizeCorrect();
            noteRow.setSize(rowWidth, Math.max(22, Math.ceil(titleField.height) + 6));
        }
        emptyLine.visible = items.length === 0;
        setActionEnabled(copyButton, items.length > 0);
    };

    for (const [key, button] of filterButtons.entries()) {
        button.onClick(options.eventOwner, () => {
            activeFilter = key;
            renderList();
        });
    }
    copyButton.onClick(options.eventOwner, () => {
        const text = formatBrowserLanguageAuditCopyText(title, report, activeFilter, sourceOnly);
        if (!navigator.clipboard?.writeText) {
            options.setStatus("当前浏览器环境不支持剪贴板写入。");
            return;
        }
        void navigator.clipboard.writeText(text).then(
            () => options.setStatus("已复制当前语言检查列表到剪贴板。"),
            (error) => options.setStatus(`复制失败：${error instanceof Error ? error.message : String(error)}`),
        );
    });
    const lifecycle = bindModalDialogLifecycle(previewDialog, {
        eventOwner: options.eventOwner,
        onDispose: () => registerChildDialog(null),
    });
    closeButton.onClick(options.eventOwner, lifecycle.close);
    registerChildDialog(previewDialog);
    renderList();
    previewDialog.show();
    previewDialog.centerOn(fgui.GRoot.inst, true);
}

export function showStringsFunctionDialog(options: ProjectSettingsEditorContext): void {
    const project = options.getWorkingProject() as (JsonObject & { packages?: Array<JsonObject & { id?: string; name?: string }> }) | null;
    if (!project?.packages?.length) {
        options.setStatus("String import/export unavailable: open a live browser workspace first.");
        return;
    }
    options.getActiveDialog()?.dispose();
    const dialog = new fgui.Window();
    dialog.modal = true;
    dialog.name = "desktopStringsFunctionDialog";
    const content = fgui.UIPackage.createObject("Builder", "StringsFunctionDialog").asCom;
    addDialogBackground(content);
    const mode = content.getController("c2");
    const page = content.getController("c1");
    const packageIds = new Set(project.packages.map((pkg) => String(pkg.id || "")).filter(Boolean));
    const packageNames = new Map(project.packages.map((pkg) => [String(pkg.name || pkg.id || ""), String(pkg.id || "")]));
    const packagePrompt = content.getChild("pkgsPrompt").asTextField;
    const renderPackagePrompt = (): void => {
        packagePrompt.text = packageIds.size === project.packages!.length
            ? "全部包"
            : project.packages!.filter((pkg) => packageIds.has(String(pkg.id || ""))).map((pkg) => pkg.name || pkg.id).join(", ");
    };
    renderPackagePrompt();
    content.getChild("choosePkgs").asButton.onClick(options.eventOwner, () => void (async () => {
        const answer = await requestNestedEditorTextInput(
            { eventOwner: options.eventOwner, setStatus: options.setStatus, parentDialog: dialog },
            "desktopStringsChoosePackagesDialog",
            "选择导出包",
            `输入要导出的包名（逗号分隔）。可用：${[...packageNames.keys()].join(", ")}`,
            [...packageNames.entries()].filter(([, id]) => packageIds.has(id)).map(([name]) => name).join(", "),
            "确定",
            (value) => {
                const names = value.split(/[,，]/).map((item) => item.trim()).filter(Boolean);
                const ids = names.map((name) => packageNames.get(name)).filter((id): id is string => Boolean(id));
                if (!ids.length || ids.length !== names.length) {
                    return "Package selection contains an unknown package name.";
                }
                return null;
            },
        );
        if (answer === null || dialog.isDisposed) return;
        const names = answer.split(/[,，]/).map((value) => value.trim()).filter(Boolean);
        const ids = names.map((name) => packageNames.get(name)).filter((id): id is string => Boolean(id));
        if (!ids.length || ids.length !== names.length) {
            options.setStatus("Package selection contains an unknown package name.");
            return;
        }
        packageIds.clear();
        ids.forEach((id) => packageIds.add(id));
        renderPackagePrompt();
    })());

    let importFile: File | null = null;
    let importedValues = new Map<string, string>();
    let childPreviewDialog: fgui.Window | null = null;
    const setChildPreviewDialog = (next: fgui.Window | null): void => {
        if (childPreviewDialog && childPreviewDialog !== next) childPreviewDialog.dispose();
        childPreviewDialog = next;
    };
    const chooseImportFile = async (): Promise<void> => {
        importFile = await pickBrowserFile(".xml,text/xml,application/xml", "String import was cancelled.", "strings-import");
        content.getChild("importFile").asLabel.title = importFile.name;
    };
    content.getChild("browse").asButton.onClick(options.eventOwner, () => void chooseImportFile().catch((error) => {
        options.setStatus(error instanceof Error ? error.message : String(error));
    }));

    const importPkgList = content.getChild("importPkgList").asList;
    importPkgList.selectionMode = fgui.ListSelectionMode.Multiple_SingleClick;
    const ignoreDiscardedCheck = content.getChild("ignoreDiscarded").asButton;
    const getIgnoreDiscarded = (): boolean => ignoreDiscardedCheck.selected;
    const importSummaryLine = addInspectorLine(content, "stringsImportSummary", "", 198, 27, 270, "#8ccf7e");
    importSummaryLine.visible = false;
    const previewButton = createDialogButton(content, "stringsPreviewEntries", "预览条目…", 18, 355, 96, 25);
    const syncPreviewControls = (): void => {
        const onImportPage = page.selectedPage === "2";
        previewButton.title = onImportPage ? "预览差异…" : "预览条目…";
        importSummaryLine.visible = onImportPage && Boolean(importSummaryLine.text);
        for (const name of ["n54", "importPkgList", "n56", "n57", "import", "n60"]) {
            const child = content.getChild(name);
            if (child) child.visible = onImportPage;
        }
    };
    page.on(fgui.Events.STATE_CHANGED, options.eventOwner, syncPreviewControls);
    syncPreviewControls();
    const getSelectedImportPackageIds = (): Set<string> => {
        return new Set(Array.from({ length: importPkgList.numChildren }, (_, index) => importPkgList.getChildAt(index).asButton)
            .filter((item) => item.selected)
            .map((item) => String(item.data || "")));
    };
    const updateImportSummary = (): void => {
        const selectedIds = getSelectedImportPackageIds();
        const report = inspectBrowserLanguageCoverage(
            options.getWorkingProject(),
            importedValues,
            selectedIds.size > 0 ? selectedIds : undefined,
        );
        const text = `已译 ${report.translated} · 缺失 ${report.missing} · 同源 ${report.unchanged} · 冗余 ${report.extra}`;
        setOverflowText(importSummaryLine, text);
        importSummaryLine.color = report.missing > 0 || report.empty > 0 ? "#f0c36d" : "#8ccf7e";
        syncPreviewControls();
    };
    importPkgList.on(fgui.Events.CLICK_ITEM, options.eventOwner, updateImportSummary);
    previewButton.onClick(options.eventOwner, () => void (async () => {
        if (page.selectedPage === "2") {
            const selectedIds = getSelectedImportPackageIds();
            const report = inspectBrowserLanguageCoverage(
                options.getWorkingProject(),
                importedValues,
                selectedIds.size > 0 ? selectedIds : undefined,
            );
            showBrowserLanguageAuditPreviewDialog(
                options,
                `导入译文差异预览（${importFile?.name || "strings.xml"}）`,
                report,
                false,
                setChildPreviewDialog,
            );
            return;
        }
        if (mode.selectedIndex === 0) {
            const report = inspectBrowserLanguageCoverage(
                options.getWorkingProject(),
                new Map(),
                packageIds,
                getIgnoreDiscarded(),
            );
            showBrowserLanguageAuditPreviewDialog(
                options,
                "导出字符串条目预览",
                report,
                true,
                setChildPreviewDialog,
            );
            return;
        }
        if (!importFile) await chooseImportFile();
        importedValues = readBrowserLanguageValues(await importFile!.text());
        const report = inspectBrowserLanguageCoverage(options.getWorkingProject(), importedValues);
        showBrowserLanguageAuditPreviewDialog(
            options,
            `译文检查（${importFile!.name}）`,
            report,
            false,
            setChildPreviewDialog,
        );
    })().catch((error) => options.setStatus(`语言条目预览失败：${error instanceof Error ? error.message : String(error)}`)));

    const showImportPackages = (): void => {
        importPkgList.removeChildrenToPool();
        for (const pkg of project.packages || []) {
            const id = String(pkg.id || "");
            if (!id || ![...importedValues.keys()].some((name) => name.startsWith(id))) continue;
            const item = importPkgList.addItemFromPool().asButton;
            item.title = String(pkg.name || id);
            item.data = id;
            item.selected = true;
        }
        page.selectedPage = "2";
        updateImportSummary();
    };
    content.getChild("next").asButton.onClick(options.eventOwner, () => void (async () => {
        if (mode.selectedIndex === 0) {
            let preserved = new Map<string, string>();
            if (content.getChild("merge").asButton.selected) {
                try {
                    const existing = await pickBrowserFile(".xml,text/xml,application/xml", "已取消合并源文件选择。", "strings-merge");
                    preserved = readBrowserLanguageValues(await existing.text());
                } catch (error) {
                    options.setStatus(error instanceof Error ? error.message : String(error));
                    return;
                }
            }
            const ignoreDiscarded = getIgnoreDiscarded();
            const xml = createBrowserLanguageXml(options.getWorkingProject(), preserved, packageIds, ignoreDiscarded);
            options.download(new Blob([xml], { type: "application/xml;charset=utf-8" }), "strings.xml");
            options.setStatus(`已导出 ${collectBrowserLanguageEntries(options.getWorkingProject(), packageIds, ignoreDiscarded).length} 条字符串。`);
            dialog.dispose();
            return;
        }
        if (!importFile) await chooseImportFile();
        importedValues = readBrowserLanguageValues(await importFile!.text());
        showImportPackages();
    })().catch((error) => options.setStatus(`字符串导入/导出失败：${error instanceof Error ? error.message : String(error)}`)));
    content.getChild("import").asButton.onClick(options.eventOwner, () => void (async () => {
        const list = content.getChild("importPkgList").asList;
        const selectedIds = new Set(Array.from({ length: list.numChildren }, (_, index) => list.getChildAt(index).asButton)
            .filter((item) => item.selected)
            .map((item) => String(item.data || "")));
        if (!selectedIds.size) {
            options.setStatus("Select at least one package to import.");
            return;
        }
        const result = createBrowserLanguageCommands(options.getWorkingProject(), importedValues, selectedIds);
        if (!result.commands.length && !result.gearUpdates.length) {
            options.setStatus("The selected language file has no matching editable strings.");
            return;
        }
        if (result.gearUpdates.length) {
            const workingProject = options.getWorkingProject();
            const gearTransactions: EditorHighRiskTransaction[] = [];
            for (const update of result.gearUpdates) {
                const preparation = prepareUpdateDisplayNodeGears(workingProject, update.selector, update.gears);
                if (!preparation.ok) {
                    await options.applyPreparation(preparation);
                    return;
                }
                gearTransactions.push(preparation.transaction);
            }
            const displayOperations: EditorCommandOperation[] = [];
            const displayInverseOperations: EditorCommandOperation[] = [];
            for (const command of result.commands) {
                const node = findDisplayNode(workingProject, command.selector);
                if (!node) continue;
                const inverse: DisplayNodeEditableProps = {};
                if (command.props.tooltips !== undefined) inverse.tooltips = String(node.tooltips || "");
                if (command.props.text !== undefined) inverse.text = String(node.text || "");
                if (command.props.textInputProperties !== undefined) inverse.textInputProperties = readTextInputProperties(node);
                if (command.props.listProperties !== undefined) inverse.listProperties = readListProperties(node);
                if (command.props.componentInstanceProperties !== undefined) {
                    inverse.componentInstanceProperties = structuredClone(node.instanceProperties) as ComponentInstanceEditableProperties;
                }
                displayOperations.push({
                    opId: createOpId("import-language-text"),
                    kind: "setDisplayNodeProps",
                    selector: command.selector,
                    props: command.props,
                });
                displayInverseOperations.unshift({
                    opId: createOpId("import-language-text-undo"),
                    kind: "setDisplayNodeProps",
                    selector: command.selector,
                    props: inverse,
                });
            }
            const gearOperations = gearTransactions.flatMap((transaction) => transaction.operations || [transaction.operation]);
            const gearInverseOperations = gearTransactions.slice().reverse()
                .flatMap((transaction) => transaction.inverseOperations || [transaction.inverseOperation]);
            const operations = [...gearOperations, ...displayOperations];
            const inverseOperations = [...displayInverseOperations, ...gearInverseOperations];
            if (!await options.applyPreparation({
                ok: true,
                transaction: {
                    summary: `Import ${result.matched} strings`,
                    operation: gearOperations[0] as EditorHighRiskTransaction["operation"],
                    inverseOperation: inverseOperations[0],
                    operations,
                    inverseOperations,
                },
            })) return;
        } else if (!await options.applyDisplayNodeCommands(result.commands, `Import ${result.matched} strings`)) return;
        options.setStatus(`Imported ${result.matched} strings across ${result.commands.length + result.gearUpdates.length} display nodes.`);
        dialog.dispose();
    })());
    const stringsLifecycle = bindModalDialogLifecycle(dialog, {
        eventOwner: options.eventOwner,
        getActiveDialog: options.getActiveDialog,
        setActiveDialog: options.setActiveDialog,
        onDispose: () => {
            setChildPreviewDialog(null);
        },
    });
    content.getChild("close").asButton.onClick(options.eventOwner, stringsLifecycle.close);
    dialog.contentPane = content;
    options.setActiveDialog(dialog);
    dialog.show();
    dialog.centerOn(fgui.GRoot.inst, true);
    options.setStatus("String import/export supports XML export, merge, and browser-side project updates.");
}

function object(value: unknown): JsonObject {
    return value && typeof value === "object" && !Array.isArray(value) ? value as JsonObject : {};
}

function label(component: fgui.GComponent, name: string): fgui.GLabel {
    return component.getChild(name).asLabel;
}

function fillRows(
    list: fgui.GList,
    values: Array<Record<string, string>>,
): void {
    list.removeChildrenToPool();
    for (const value of values) {
        const row = list.addItemFromPool().asButton;
        for (const [name, text] of Object.entries(value)) row.getChild(name).asLabel.title = text;
    }
    if (list.numChildren > 0) list.selectedIndex = 0;
}

function readRows(list: fgui.GList, fields: string[]): Array<Record<string, string>> {
    return Array.from({ length: list.numChildren }, (_, index) => {
        const row = list.getChildAt(index).asButton;
        return Object.fromEntries(fields.map((name) => [name, row.getChild(name).asLabel.title.trim()]));
    });
}

export function parseProjectAdaptationDevices(rows: Array<Record<string, string>>):
    | { ok: true; devices: Array<{ name: string; resolutionX: number; resolutionY: number }> }
    | { ok: false } {
    const devices = rows.map((item) => ({
        name: item.name.trim(),
        resolutionX: Number(item.x),
        resolutionY: Number(item.y),
    }));
    const names = new Set<string>();
    for (const device of devices) {
        const key = device.name.toLocaleLowerCase();
        if (!device.name
            || !Number.isInteger(device.resolutionX)
            || device.resolutionX <= 0
            || !Number.isInteger(device.resolutionY)
            || device.resolutionY <= 0
            || names.has(key)) return { ok: false };
        names.add(key);
    }
    return { ok: true, devices };
}

export function nextProjectBranchName(branches: string[]): string {
    const existing = new Set(branches.map((name) => name.toLocaleLowerCase()));
    for (let index = 1; ; index += 1) {
        const candidate = `branch-${index}`;
        if (!existing.has(candidate)) return candidate;
    }
}

export function showProjectSettingsEditor(options: ProjectSettingsEditorContext): void {
    const project = options.getWorkingProject() as (JsonObject & {
        projectId?: string;
        projectType?: number | string;
        branches?: string[];
        packages?: Array<{
            id?: string;
            name?: string;
            resources?: Array<{ id?: string; name?: string; kind?: string }>;
        }>;
        settings?: JsonObject;
    }) | null;
    if (!project?.settings) {
        options.setStatus("Project settings unavailable: open a live browser workspace first.");
        return;
    }

    options.getActiveDialog()?.dispose();
    const dialog = new fgui.Window();
    dialog.modal = true;
    dialog.name = "desktopProjectSettingsDialog";
    const content = fgui.UIPackage.createObject("Builder", "ProjectSettingsDialog").asCom;
    addDialogBackground(content);
    dialog.contentPane = content;
    const tabController = content.getController("c1");
    const initialTab: ProjectSettingsTabId = options.initialTab || "basic";
    tabController.selectedPageId = PROJECT_SETTINGS_TAB_PAGES[initialTab];
    const updateTabDebugAttr = (): void => {
        const activeTab = PROJECT_SETTINGS_PAGE_TO_TAB[tabController.selectedPageId] || "basic";
        options.setDebugAttribute?.("data-fairy-editor-project-settings-tab", activeTab);
    };
    tabController.on(fgui.Events.STATE_CHANGED, options.eventOwner, updateTabDebugAttr);
    updateTabDebugAttr();
    const settings = structuredClone(project.settings);
    const common = object(settings.common);
    const adaptation = object(settings.adaptation);

    const basic = content.getChild("basic").asCom;
    const projectId = String(project.projectId || "");
    const projectDisplayName = String((project as { name?: unknown }).name || "").trim() || projectId;
    const projectName = label(basic, "projectName");
    projectName.setSize(268, 20);
    projectName.title = projectDisplayName;
    projectName.tooltips = projectId ? `${projectDisplayName} (ID: ${projectId})` : projectDisplayName;
    setOverflowText(projectName.getTextField(), projectId);
    if (projectDisplayName !== projectId) {
        setOverflowText(projectName.getTextField(), projectDisplayName);
        projectName.tooltips = `${projectDisplayName} (ID: ${projectId})`;
    }
    const PROJECT_TYPE_LABELS: Record<string, string> = {
        "0": "Flash",
        "1": "Starling",
        "2": "Unity",
        "3": "Egret",
        "4": "LayaBox",
        "5": "Cocos2dx",
        "6": "CryEngine",
        "7": "MonoGame",
        "8": "Vision",
        "9": "Pixi",
        "10": "CocosCreator",
        "11": "ThreeJS",
        "12": "Unreal",
        "13": "Godot",
        "14": "Defold",
        "15": "OpenFL",
    };
    const rawProjectType = String(project.projectType ?? "");
    const projectType = basic.getChild("projectType").asComboBox;
    projectType.setSize(268, 20);
    projectType.items = [PROJECT_TYPE_LABELS[rawProjectType] ? `${PROJECT_TYPE_LABELS[rawProjectType]} (${rawProjectType})` : rawProjectType];
    projectType.values = [rawProjectType];
    projectType.selectedIndex = 0;
    projectName.enabled = false;
    projectType.enabled = false;

    const commonPanel = content.getChild("common").asCom;
    const fontNameField = label(commonPanel, "fontName");
    fontNameField.setSize(264, 20);
    fontNameField.title = String(common.font ?? "");
    label(commonPanel, "fontSize").title = String(common.fontSize ?? 12);
    let currentTextColor = normalizeHexColor(common.textColor) || "#000000";
    const textColorButton = commonPanel.getChild("textColor").asButton;
    const textColorSwatch = textColorButton.getChild("n1")?.asGraph || null;
    const syncTextColorSwatch = (hex: string): void => {
        currentTextColor = hex;
        if (textColorSwatch) textColorSwatch.fillColor = hex;
        textColorButton.title = hex;
        textColorButton.tooltips = `默认字体颜色：${hex}（点击取色）`;
    };
    syncTextColorSwatch(currentTextColor);
    let disposeCommonColorPicker: (() => void) | null = null;
    let disposeQuickColorPicker: (() => void) | null = null;
    let commonFontMenu: fgui.PopupMenu | null = null;
    textColorButton.onClick(options.eventOwner, () => {
        disposeCommonColorPicker?.();
        const dispose = openBrowserColorPicker({
            initialColor: currentTextColor,
            ariaLabel: "Project default text color",
            anchor: textColorButton,
            dataAttributes: { "data-fairy-editor-project-text-color": "common" },
            onInput: (nextColor) => syncTextColorSwatch(nextColor),
            onChange: (nextColor) => syncTextColorSwatch(nextColor),
            onClose: () => {
                if (disposeCommonColorPicker === dispose) disposeCommonColorPicker = null;
            },
        });
        disposeCommonColorPicker = dispose;
    });
    const chooseFontButton = commonPanel.getChild("chooseFont");
    if (chooseFontButton) {
        chooseFontButton.setXY(396, 6);
        chooseFontButton.tooltips = "选择工程位图字体或常用字体";
        chooseFontButton.onClick(options.eventOwner, () => {
            disposePopupMenu(commonFontMenu);
            const menu = new fgui.PopupMenu();
            commonFontMenu = menu;
            const liveProject = options.getWorkingProject() as {
                packages?: Array<{
                    id?: string;
                    name?: string;
                    resources?: Array<{ id?: string; name?: string; kind?: string }>;
                }>;
            } | null;
            for (const pkg of liveProject?.packages || []) {
                for (const res of pkg.resources || []) {
                    if (res.kind !== "font" || !pkg.id || !res.id) continue;
                    menu.addItem(`${pkg.name || pkg.id}/${res.name || res.id}`, () => {
                        fontNameField.title = `ui://${pkg.id}${res.id}`;
                    });
                }
            }
            for (const systemFont of ["Arial", "Microsoft YaHei", "PingFang SC", "SimHei", "Helvetica"]) {
                menu.addItem(`系统字体：${systemFont}`, () => {
                    fontNameField.title = systemFont;
                });
            }
            menu.show(chooseFontButton);
        });
    }
    const pivotCombo = commonPanel.getChild("pivot").asComboBox;
    pivotCombo.setSize(288, 20);
    pivotCombo.value = String(common.pivot ?? "default");
    const scrollBars = object(common.scrollBars);
    const scrollDisplay = commonPanel.getChild("scrollBarDisplay").asComboBox;
    scrollDisplay.setSize(288, 20);
    scrollDisplay.items = ["默认", "总是显示", "自动隐藏", "隐藏"];
    scrollDisplay.values = ["default", "visible", "auto", "hidden"];
    scrollDisplay.value = String(scrollBars.defaultDisplay ?? "default");
    for (const fieldName of ["vtScrollBarRes", "hzScrollBarRes", "tipsRes", "buttonClickSound"]) {
        commonPanel.getChild(fieldName)?.setSize(288, 20);
    }
    label(commonPanel, "vtScrollBarRes").title = String(scrollBars.vertical ?? "");
    label(commonPanel, "hzScrollBarRes").title = String(scrollBars.horizontal ?? "");
    label(commonPanel, "tipsRes").title = String(common.tipsRes ?? "");
    label(commonPanel, "buttonClickSound").title = String(common.buttonClickSound ?? "");

    const quickPanel = content.getChild("quick").asCom;
    const setScheme = (name: string, value: unknown): void => {
        quickPanel.getChild(name).asLabel.title = Array.isArray(value) ? value.map(String).join("\n") : "";
    };
    setScheme("fontSizeScheme", common.fontSizeScheme);
    setScheme("fontScheme", common.fontScheme);
    setScheme("colorScheme", common.colorScheme);
    quickPanel.getChild("n33")?.setXY(8, 6);
    quickPanel.getChild("fontSizeScheme")?.setXY(8, 26);
    quickPanel.getChild("fontSizeScheme")?.setSize(412, 106);
    quickPanel.getChild("n84")?.setXY(8, 140);
    quickPanel.getChild("fontScheme")?.setXY(8, 162);
    quickPanel.getChild("fontScheme")?.setSize(412, 106);
    const colorSchemeLabel = quickPanel.getChild("n32");
    if (colorSchemeLabel) {
        colorSchemeLabel.setXY(8, 276);
        colorSchemeLabel.setSize(320, 18);
    }
    quickPanel.getChild("colorScheme")?.setXY(8, 298);
    quickPanel.getChild("colorScheme")?.setSize(412, 110);
    const quickPickColorButton = createInspectorButton(quickPanel, "quickPickColor", "+ 取色追加", 336, 273, 84);
    quickPickColorButton.tooltips = "使用取色器向颜色快捷方案追加一行记录";
    quickPickColorButton.onClick(options.eventOwner, () => {
        disposeQuickColorPicker?.();
        const dispose = openBrowserColorPicker({
            initialColor: currentTextColor,
            ariaLabel: "Quick color scheme entry",
            anchor: quickPickColorButton,
            dataAttributes: { "data-fairy-editor-project-quick-color": "append" },
            onInput: () => undefined,
            onChange: (nextColor) => {
                if (dialog.isDisposed) return;
                const field = quickPanel.getChild("colorScheme").asLabel;
                const existingLines = field.title.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
                existingLines.push(`颜色${existingLines.length + 1} ${nextColor}`);
                field.title = existingLines.join("\n");
            },
            onClose: () => {
                if (disposeQuickColorPicker === dispose) disposeQuickColorPicker = null;
            },
        });
        disposeQuickColorPicker = dispose;
    });

    const adaptationPanel = content.getChild("adaptation").asCom;
    adaptationPanel.getChild("scaleMode").asComboBox.value = String(adaptation.scaleMode ?? "ConstantPixelSize");
    adaptationPanel.getChild("screenMatchMode").asComboBox.value = String(adaptation.screenMathMode ?? "MatchWidthOrHeight");
    label(adaptationPanel, "designResolutionX").title = String(adaptation.designResolutionX ?? 0);
    label(adaptationPanel, "designResolutionY").title = String(adaptation.designResolutionY ?? 0);
    const deviceList = adaptationPanel.getChild("list").asList;
    const deviceRows = Array.isArray(adaptation.devices)
        ? adaptation.devices.map((value) => object(value)).map((device) => ({
            name: String(device.name ?? ""),
            x: String(device.resolutionX ?? ""),
            y: String(device.resolutionY ?? ""),
        }))
        : [];
    fillRows(deviceList, deviceRows);
    const replaceDevices = (rows: Array<Record<string, string>>, selectedIndex: number): void => {
        fillRows(deviceList, rows);
        deviceList.selectedIndex = rows.length === 0 ? -1 : Math.max(0, Math.min(selectedIndex, rows.length - 1));
    };
    adaptationPanel.getChild("add").asButton.onClick(options.eventOwner, () => {
        const rows = readRows(deviceList, ["name", "x", "y"]);
        rows.push({ name: "Device", x: "1280", y: "720" });
        replaceDevices(rows, rows.length - 1);
    });
    adaptationPanel.getChild("insert").asButton.onClick(options.eventOwner, () => {
        const rows = readRows(deviceList, ["name", "x", "y"]);
        const index = deviceList.selectedIndex < 0 ? 0 : deviceList.selectedIndex;
        rows.splice(index, 0, { name: "Device", x: "1280", y: "720" });
        replaceDevices(rows, index);
    });
    adaptationPanel.getChild("remove").asButton.onClick(options.eventOwner, () => {
        const rows = readRows(deviceList, ["name", "x", "y"]);
        const index = deviceList.selectedIndex;
        if (index < 0) return;
        rows.splice(index, 1);
        replaceDevices(rows, index);
    });
    const moveDevice = (offset: -1 | 1): void => {
        const rows = readRows(deviceList, ["name", "x", "y"]);
        const index = deviceList.selectedIndex;
        const next = index + offset;
        if (index < 0 || next < 0 || next >= rows.length) return;
        [rows[index], rows[next]] = [rows[next], rows[index]];
        replaceDevices(rows, next);
    };
    adaptationPanel.getChild("moveUp").asButton.onClick(options.eventOwner, () => moveDevice(-1));
    adaptationPanel.getChild("moveDown").asButton.onClick(options.eventOwner, () => moveDevice(1));

    const branchPanel = content.getChild("branch").asCom;
    const branchEmptySeparator = branchPanel.getChild("n140");
    if (branchEmptySeparator) branchEmptySeparator.visible = false;
    const branchNameHeader = branchPanel.getChild("n141");
    if (branchNameHeader) {
        branchNameHeader.setXY(13, 91);
        branchNameHeader.setSize(396, 18);
    }
    const branchList = branchPanel.getChild("branches").asList;
    const getLiveBranches = (): string[] => {
        const liveProject = options.getWorkingProject() as { branches?: unknown } | null;
        return Array.isArray(liveProject?.branches) ? liveProject.branches.map(String) : [];
    };
    const refreshBranchList = (selectedName?: string): void => {
        const currentBranches = getLiveBranches();
        fillRows(branchList, currentBranches.map((branchName) => ({ branchName })));
        if (selectedName) {
            const index = currentBranches.indexOf(selectedName);
            if (index >= 0) branchList.selectedIndex = index;
        }
        options.setDebugAttribute?.("data-fairy-editor-project-branches-count", String(currentBranches.length));
    };
    refreshBranchList();
    const runBranch = async (
        preparation: HighRiskTransactionPreparation,
        nextSelectedBranch?: string,
    ): Promise<void> => {
        if (!await options.applyPreparation(preparation)) return;
        if (dialog.isDisposed) return;
        refreshBranchList(nextSelectedBranch);
        options.setStatus("项目分支列表已原地更新。");
    };
    const requestBranchName = (title: string, prompt: string, placeholder: string): Promise<string | null> =>
        new Promise((resolve) => {
            const inputDialog = new fgui.Window();
            inputDialog.modal = true;
            inputDialog.name = "desktopProjectBranchNameDialog";
            inputDialog.contentPane = fgui.UIPackage.createObject("Builder", "InputDialog").asCom;
            const inputContent = inputDialog.contentPane;
            inputContent.getChild("frame").asLabel.title = title;
            inputContent.getChild("prompt").text = prompt;
            const input = inputContent.getChild("input").asCom.getChild("title").asTextInput;
            input.text = "";
            input.promptText = placeholder;
            let settled = false;
            const close = (value: string | null): void => {
                if (settled) return;
                settled = true;
                if (!inputDialog.isDisposed) inputDialog.dispose();
                resolve(value);
            };
            const confirm = (): void => {
                const value = input.text.trim();
                if (value) close(value);
                else inputContent.getChild("prompt").text = "请输入分支名称。";
            };
            inputContent.getChild("ok").asButton.onClick(options.eventOwner, confirm);
            inputContent.getChild("cancel").asButton.onClick(options.eventOwner, () => close(null));
            inputDialog.on(Laya.Event.UNDISPLAY, options.eventOwner, () => close(null));
            input.on(Laya.Event.KEY_DOWN, options.eventOwner, (event: Laya.Event) => {
                if (event.key === "Enter") confirm();
                else if (event.key === "Escape") close(null);
            });
            inputDialog.show();
            input.requestFocus();
        });
    branchPanel.getChild("addBranch").asButton.onClick(options.eventOwner, () => void (async () => {
        const suggestion = nextProjectBranchName(getLiveBranches());
        const name = await requestBranchName("新建分支", `请输入分支名称（建议：${suggestion}）`, suggestion);
        if (name && !dialog.isDisposed) {
            await runBranch(prepareAddProjectBranch(options.getWorkingProject(), name), name);
        }
    })());
    branchPanel.getChild("editBranch").asButton.onClick(options.eventOwner, () => void (async () => {
        const current = getLiveBranches()[branchList.selectedIndex];
        if (!current) return;
        const next = await requestBranchName("重命名分支", `请输入分支“${current}”的新名称`, current);
        if (next && current !== next && !dialog.isDisposed) {
            await runBranch(prepareRenameProjectBranch(options.getWorkingProject(), current, next), next);
        }
    })());
    branchPanel.getChild("removeBranch").asButton.onClick(options.eventOwner, () => void (async () => {
        const current = readRows(branchList, ["branchName"])[branchList.selectedIndex]?.branchName;
        if (!current) return;
        const confirmed = await requestNestedEditorConfirm(
            { eventOwner: options.eventOwner, setStatus: options.setStatus, parentDialog: dialog },
            "desktopRemoveBranchConfirmDialog",
            "删除分支",
            `确定要删除分支“${current}”吗？若仍有被引用的分支数据，前置校验将拒绝删除。`,
            "删除",
            "取消",
        );
        if (!confirmed || dialog.isDisposed) return;
        await runBranch(prepareRemoveProjectBranch(options.getWorkingProject(), current));
    })());

    const i18nPanel = content.getChild("i18n").asCom;
    const languageList = i18nPanel.getChild("langs").asList;
    let languageAuditChildDialog: fgui.Window | null = null;
    const setLanguageAuditChildDialog = (next: fgui.Window | null): void => {
        if (languageAuditChildDialog && languageAuditChildDialog !== next) languageAuditChildDialog.dispose();
        languageAuditChildDialog = next;
    };
    const languageFiles = Array.isArray(object(settings.i18n).langFiles)
        ? object(settings.i18n).langFiles as Array<{ name?: unknown; path?: unknown }>
        : [];
    fillRows(languageList, languageFiles.map((item) => ({ name: String(item.name ?? ""), path: String(item.path ?? "") }))
        .map(({ name, path }) => ({ title: name, path })));
    const inspectLanguageButton = createInspectorButton(i18nPanel, "inspectLangFile", "检查译文…", 134, 6, 92);
    const i18nAuditSummary = addInspectorLine(
        i18nPanel,
        "i18nAuditSummary",
        "选择语言行后点击“检查译文…”可预览条目与缺失译文；未选择时预览源工程条目。",
        6,
        360,
        427,
        "#bdbdbd",
    );
    i18nAuditSummary.singleLine = false;
    i18nAuditSummary.setSize(427, 48);
    inspectLanguageButton.onClick(options.eventOwner, () => void (async () => {
        const row = readRows(languageList, ["title", "path"])[languageList.selectedIndex];
        const workingProject = options.getWorkingProject();
        if (!row || !row.path.trim()) {
            const report = inspectBrowserLanguageCoverage(workingProject, new Map());
            const summary = formatBrowserLanguageAuditSummary(report, true);
            i18nAuditSummary.color = "#bdbdbd";
            i18nAuditSummary.text = summary;
            options.setStatus(summary);
            showBrowserLanguageAuditPreviewDialog(
                options,
                "源工程可本地化字符串预览",
                report,
                true,
                setLanguageAuditChildDialog,
            );
            return;
        }
        try {
            const normalizedPath = normalizeBrowserLanguagePath(row.path.trim());
            await options.runWorkspaceTextFileTask(async (files) => {
                const existing = await files.read(normalizedPath);
                const values = existing !== null ? readBrowserLanguageValues(existing) : new Map<string, string>();
                const report = inspectBrowserLanguageCoverage(workingProject, values);
                const summary = existing === null
                    ? `${normalizedPath} 尚未生成 · ${formatBrowserLanguageAuditSummary(report, false)}`
                    : `${row.title || normalizedPath}：${formatBrowserLanguageAuditSummary(report, false)}`;
                i18nAuditSummary.color = report.missing > 0 || report.empty > 0 ? "#f0c36d" : "#8ccf7e";
                i18nAuditSummary.text = summary;
                options.setStatus(summary);
                showBrowserLanguageAuditPreviewDialog(
                    options,
                    `译文覆盖检查（${row.title || normalizedPath}）`,
                    report,
                    false,
                    setLanguageAuditChildDialog,
                );
            });
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            i18nAuditSummary.color = "#ff9b9b";
            i18nAuditSummary.text = `译文检查失败：${message}`;
            options.setStatus(`译文检查失败：${message}`);
        }
    })());
    i18nPanel.getChild("addLang").asButton.onClick(options.eventOwner, () => {
        const suffix = languageList.numChildren + 1;
        const row = languageList.addItemFromPool().asButton;
        row.getChild("title").asLabel.title = `language-${suffix}`;
        row.getChild("path").asLabel.title = `i18n/language-${suffix}.xml`;
        languageList.selectedIndex = languageList.numChildren - 1;
    });
    i18nPanel.getChild("removeLang").asButton.onClick(options.eventOwner, () => {
        if (languageList.selectedIndex >= 0) languageList.removeChildToPoolAt(languageList.selectedIndex);
    });
    const writeLanguageFile = async (
        files: { read(path: string): Promise<string | null>; write(path: string, content: string): Promise<void> },
        rawPath: string,
        preserve: boolean,
    ): Promise<{ path: string; count: number }> => {
        const path = normalizeBrowserLanguagePath(rawPath.trim());
        const existing = await files.read(path);
        const preserved = preserve && existing !== null ? readBrowserLanguageValues(existing) : new Map<string, string>();
        const workingProject = options.getWorkingProject();
        const count = collectBrowserLanguageEntries(workingProject).length;
        await files.write(path, createBrowserLanguageXml(workingProject, preserved));
        return { path, count };
    };
    i18nPanel.getChild("newLangFile").asButton.onClick(options.eventOwner, () => void (async () => {
        const selectedIndex = languageList.selectedIndex;
        const row = readRows(languageList, ["title", "path"])[selectedIndex];
        if (!row) {
            options.setStatus("Language generation skipped: select or add a language row first.");
            return;
        }
        const rawPath = row.path.trim();
        if (!rawPath) {
            options.setStatus("Language generation skipped: enter a project-relative .xml path in the selected row first.");
            return;
        }
        try {
            const path = normalizeBrowserLanguagePath(rawPath);
            await options.runWorkspaceTextFileTask(async (files) => {
                const existing = await files.read(path);
                if (existing !== null) {
                    const confirmed = await requestNestedEditorConfirm(
                        { eventOwner: options.eventOwner, setStatus: options.setStatus, parentDialog: dialog },
                        "desktopReplaceLanguageFileConfirmDialog",
                        "Replace language file",
                        `Replace ${path} with fresh source-language values?`,
                        "Replace",
                        "Cancel",
                    );
                    if (!confirmed || dialog.isDisposed) return;
                }
                const result = await writeLanguageFile(files, path, false);
                options.setStatus(`Generated ${result.count} language entries in ${result.path}. Click Save for Folder write-back.`);
            });
        } catch (error) {
            options.setStatus(`Language generation failed: ${error instanceof Error ? error.message : String(error)}`);
        }
    })());
    i18nPanel.getChild("syncLangFiles").asButton.onClick(options.eventOwner, () => void (async () => {
        try {
            await options.runWorkspaceTextFileTask(async (files) => {
                const rows = readRows(languageList, ["title", "path"]);
                if (rows.length === 0) throw new Error("请先至少添加一行语言文件配置。");
                const paths = rows.map((row) => normalizeBrowserLanguagePath(row.path));
                if (new Set(paths.map((path) => path.toLocaleLowerCase())).size !== paths.length) {
                    throw new Error("Language file paths must be unique.");
                }
                let count = 0;
                for (const path of paths) count += (await writeLanguageFile(files, path, true)).count;
                options.setStatus(`Synchronized ${paths.length} language file(s), ${count} entries total. Click Save for Folder write-back.`);
            });
        } catch (error) {
            options.setStatus(`Language synchronization failed: ${error instanceof Error ? error.message : String(error)}`);
        }
    })());

    const customPanel = content.getChild("customprops").asCom;
    const customList = customPanel.getChild("customProps").asList;
    fillRows(customList, Object.entries(object(settings.customProperties)).map(([text, value]) => ({
        text,
        value: typeof value === "string" ? value : JSON.stringify(value),
    })));
    customPanel.getChild("addProp").asButton.onClick(options.eventOwner, () => {
        const row = customList.addItemFromPool().asButton;
        row.getChild("text").asLabel.title = "key";
        row.getChild("value").asLabel.title = "";
        customList.selectedIndex = customList.numChildren - 1;
    });
    customPanel.getChild("removeProp").asButton.onClick(options.eventOwner, () => {
        if (customList.selectedIndex >= 0) customList.removeChildToPoolAt(customList.selectedIndex);
    });

    const commit = async (close: boolean): Promise<void> => {
        const fontSize = Number(label(commonPanel, "fontSize").title);
        const designResolutionX = Number(label(adaptationPanel, "designResolutionX").title);
        const designResolutionY = Number(label(adaptationPanel, "designResolutionY").title);
        if (![fontSize, designResolutionX, designResolutionY].every(Number.isFinite)) {
            options.setStatus("Project settings skipped: font size and design resolution must be numeric.");
            return;
        }
        const parsedDevices = parseProjectAdaptationDevices(readRows(deviceList, ["name", "x", "y"]));
        if (!parsedDevices.ok) {
            options.setStatus("Project settings skipped: device names must be unique and resolutions must be positive integers.");
            return;
        }
        settings.common = {
            ...common,
            font: fontNameField.title.trim(),
            fontSize,
            textColor: currentTextColor,
            pivot: commonPanel.getChild("pivot").asComboBox.value,
            scrollBars: {
                ...scrollBars,
                defaultDisplay: scrollDisplay.value,
                vertical: label(commonPanel, "vtScrollBarRes").title.trim(),
                horizontal: label(commonPanel, "hzScrollBarRes").title.trim(),
            },
            tipsRes: label(commonPanel, "tipsRes").title.trim(),
            buttonClickSound: label(commonPanel, "buttonClickSound").title.trim(),
            fontSizeScheme: quickPanel.getChild("fontSizeScheme").asLabel.title.split(/\r?\n/).map((value) => value.trim()).filter(Boolean),
            fontScheme: quickPanel.getChild("fontScheme").asLabel.title.split(/\r?\n/).map((value) => value.trim()).filter(Boolean),
            colorScheme: quickPanel.getChild("colorScheme").asLabel.title.split(/\r?\n/).map((value) => value.trim()).filter(Boolean),
        };
        settings.adaptation = {
            ...adaptation,
            scaleMode: adaptationPanel.getChild("scaleMode").asComboBox.value,
            screenMathMode: adaptationPanel.getChild("screenMatchMode").asComboBox.value,
            designResolutionX,
            designResolutionY,
            devices: parsedDevices.devices,
        };
        settings.i18n = { langFiles: readRows(languageList, ["title", "path"]).map((item) => ({ name: item.title, path: item.path })) };
        const nextCustom: JsonObject = {};
        for (const item of readRows(customList, ["text", "value"])) {
            if (!item.text) continue;
            try { nextCustom[item.text] = JSON.parse(item.value); } catch { nextCustom[item.text] = item.value; }
        }
        settings.customProperties = nextCustom;
        const preparation = prepareUpdateProjectSettings(options.getWorkingProject(), settings);
        if (preparation.ok === false && preparation.code === "project_settings_unchanged") {
            options.setStatus("Project settings are unchanged.");
            if (close) dialog.dispose();
            return;
        }
        if (await options.applyPreparation(preparation)) {
            options.setStatus("Project settings applied.");
            if (close) dialog.dispose();
        }
    };
    const settingsLifecycle = bindModalDialogLifecycle(dialog, {
        eventOwner: options.eventOwner,
        getActiveDialog: options.getActiveDialog,
        setActiveDialog: options.setActiveDialog,
        onDispose: () => {
            disposeCommonColorPicker?.();
            disposeCommonColorPicker = null;
            disposeQuickColorPicker?.();
            disposeQuickColorPicker = null;
            disposePopupMenu(commonFontMenu);
            commonFontMenu = null;
            setLanguageAuditChildDialog(null);
        },
    });
    content.getChild("ok").asButton.onClick(options.eventOwner, () => void commit(true));
    content.getChild("apply").asButton.onClick(options.eventOwner, () => void commit(false));
    content.getChild("cancel").asButton.onClick(options.eventOwner, settingsLifecycle.close);
    options.setActiveDialog(dialog);
    dialog.show();
    dialog.centerOn(fgui.GRoot.inst, true);
    options.setStatus("Editing project settings.");
}
