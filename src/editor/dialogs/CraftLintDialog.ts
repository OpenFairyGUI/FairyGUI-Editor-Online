import type {
    UamCraftDiagnostic,
    UamCraftRule,
} from "../model/BrowserLiveSession";
import type { EditorProjectSnapshot } from "../model/ProjectSnapshot";
import {
    addDialogBackground,
    addInspectorLine,
    bindModalDialogLifecycle,
    createDialogButton,
    createInspectorButton,
    createInspectorCheckButton,
    createTimelineComboBox,
    setActionEnabled,
    setOverflowText,
} from "../ui/EditorFormControls";

export interface CraftRuleOption {
    readonly rule: "all" | UamCraftRule;
    readonly label: string;
    readonly badge: string;
    readonly description: string;
}

export const CRAFT_RULE_OPTIONS: readonly CraftRuleOption[] = [
    {
        rule: "all",
        label: "全部规则",
        badge: "全部",
        description: "检查所有 FairyGUI UI 工艺规范与启发式提示。",
    },
    {
        rule: "css-stretch-trap",
        label: "拉伸关联陷阱 (css-stretch-trap)",
        badge: "拉伸陷阱",
        description: "同一元件对同一目标同时绑定 Left_Left+Right_Right（或 Top_Top+Bottom_Bottom），在 FairyGUI 中会产生位移而非拉伸，应改用 Width/Height/Size 或 *Ext_* 关联。",
    },
    {
        rule: "relation-cycle",
        label: "关联环路 (relation-cycle)",
        badge: "关联环路",
        description: "组件与元件之间的 Relation 存在循环依赖，可能引起布局抖动或失效。",
    },
    {
        rule: "button-scale-pivot-zero",
        label: "按钮缩放原点 (button-scale-pivot-zero)",
        badge: "按钮原点",
        description: "按钮启用 downEffect=scale 但根轴心为 (0, 0)，运行时会隐式改写为 (0.5, 0.5)。",
    },
    {
        rule: "scaled-node-pivot-zero",
        label: "动效缩放原点 (scaled-node-pivot-zero)",
        badge: "动效原点",
        description: "启发式规则：由缩放/旋转动效（Transition）或 GearSize 驱动的元件使用 (0, 0) 轴心，缩放或旋转会围绕左上角进行。",
    },
    {
        rule: "gear-text-icon-missing-default",
        label: "文本/图标齿轮缺省值 (gear-text-icon-missing-default)",
        badge: "齿轮缺省",
        description: "元件绑定了 GearText 或 GearIcon 且缺少 defaultValue 并存在未覆盖控制器页面，运行时切到未覆盖页会清空初始文本或图标。",
    },
] as const;

export const CRAFT_CODE_TO_RULE: Readonly<Record<string, UamCraftRule>> = {
    craft_css_stretch_trap: "css-stretch-trap",
    craft_relation_cycle: "relation-cycle",
    craft_button_scale_pivot_zero: "button-scale-pivot-zero",
    craft_scaled_node_pivot_zero: "scaled-node-pivot-zero",
    craft_gear_text_icon_missing_default: "gear-text-icon-missing-default",
};

const CRAFT_RULE_OPTION_MAP = new Map<string, CraftRuleOption>(
    CRAFT_RULE_OPTIONS.map((option) => [option.rule, option]),
);

export interface CraftDiagnosticLocation {
    packageId: string;
    packageName: string;
    componentId: string;
    componentName: string;
    nodeId?: string;
    nodeName?: string;
}

export interface FormattedCraftDiagnosticRow {
    rule: UamCraftRule | null;
    ruleBadge: string;
    ruleLabel: string;
    location: CraftDiagnosticLocation | null;
    locationLabel: string;
    summary: string;
}

export interface CraftLintDialogContext {
    getSnapshot(): EditorProjectSnapshot | null;
    lintWorkingProject(options?: {
        rules?: readonly UamCraftRule[];
        includeHeuristics?: boolean;
    }): UamCraftDiagnostic[] | null;
    getActiveDialog(): fgui.Window | null;
    setActiveDialog(dialog: fgui.Window | null): void;
    locate(target: CraftDiagnosticLocation): boolean;
    setDebugAttribute(name: string, value: string): void;
    setStatus(message: string): void;
    eventOwner: object;
}

export function resolveCraftDiagnosticTarget(
    diagnostic: UamCraftDiagnostic,
    snapshot: EditorProjectSnapshot | null,
): CraftDiagnosticLocation | null {
    if (!snapshot) return null;
    let pkg = diagnostic.packageId
        ? snapshot.packages.find((candidate) => candidate.id === diagnostic.packageId) || null
        : null;
    if (!pkg) {
        const pkgIndexMatch = diagnostic.path.match(/^packages\[(\d+)\]/);
        if (pkgIndexMatch) {
            pkg = snapshot.packages[Number(pkgIndexMatch[1])] || null;
        }
    }
    if (!pkg) {
        const pkgIdMatch = diagnostic.path.match(/^packages\.([^.[\]]+)/);
        if (pkgIdMatch) {
            pkg = snapshot.packages.find((candidate) => candidate.id === pkgIdMatch[1]) || null;
        }
    }
    if (!pkg) return null;

    let component = diagnostic.resourceId
        ? pkg.components.find((candidate) => candidate.id === diagnostic.resourceId) || null
        : null;
    if (!component) {
        const resIdMatch = diagnostic.path.match(/\.resources\.([^.[\]]+)/);
        if (resIdMatch) {
            component = pkg.components.find((candidate) => candidate.id === resIdMatch[1]) || null;
        }
    }
    if (!component) return null;

    let node = diagnostic.nodeId
        ? component.children.find((candidate) => candidate.id === diagnostic.nodeId) || null
        : null;
    if (!node) {
        const displayIndexMatch = diagnostic.path.match(/\.displayList\[(\d+)\]/);
        if (displayIndexMatch) {
            node = component.children[Number(displayIndexMatch[1])] || null;
        }
    }
    if (!node && diagnostic.code === "craft_relation_cycle") {
        const cycleMatches = diagnostic.message.matchAll(/->\s*([A-Za-z0-9_]+)/g);
        for (const match of cycleMatches) {
            const candidateId = match[1];
            if (!candidateId || candidateId === "__self__") continue;
            const found = component.children.find((candidate) => candidate.id === candidateId) || null;
            if (found) {
                node = found;
                break;
            }
        }
    }

    return {
        packageId: pkg.id,
        packageName: pkg.name,
        componentId: component.id,
        componentName: component.name,
        ...(node ? { nodeId: node.id, nodeName: node.name || node.id } : {}),
    };
}

export function formatCraftDiagnosticRow(
    diagnostic: UamCraftDiagnostic,
    snapshot: EditorProjectSnapshot | null,
): FormattedCraftDiagnosticRow {
    const rule = CRAFT_CODE_TO_RULE[diagnostic.code] || null;
    const option = rule ? CRAFT_RULE_OPTION_MAP.get(rule) : undefined;
    const ruleBadge = option?.badge || diagnostic.code;
    const ruleLabel = option?.label || diagnostic.code;
    const location = resolveCraftDiagnosticTarget(diagnostic, snapshot);
    const locationLabel = location
        ? `${location.packageName}/${location.componentName}${location.nodeName ? `/${location.nodeName}` : ""}`
        : [diagnostic.packageId, diagnostic.resourceId, diagnostic.nodeId].filter(Boolean).join("/")
            || diagnostic.path
            || "(未知位置)";
    return {
        rule,
        ruleBadge,
        ruleLabel,
        location,
        locationLabel,
        summary: `[${ruleBadge}] ${locationLabel} · ${diagnostic.message}`,
    };
}

export function showCraftLintDialog(context: CraftLintDialogContext): void {
    context.getActiveDialog()?.dispose();
    const dialog = new fgui.Window();
    dialog.modal = true;
    dialog.name = "desktopCraftLintDialog";
    const content = fgui.UIPackage.createObject("Builder", "ConfirmDialog").asCom;
    const dialogWidth = 660;
    const dialogHeight = 520;
    content.relations?.clearAll?.();
    content.setSize(dialogWidth, dialogHeight);
    const frame = content.getChild("frame");
    if (frame) {
        frame.relations?.clearAll?.();
        frame.setXY(0, 0);
        frame.setSize(dialogWidth, dialogHeight);
        frame.asLabel.title = "UI 工艺检查 (Craft Lint)";
    }
    addDialogBackground(content, "#303030");
    dialog.contentPane = content;
    for (const name of ["n1", "n2", "n3"]) {
        const child = content.getChild(name);
        if (child) child.visible = false;
    }

    let selectedRule: "all" | UamCraftRule = "all";
    let includeHeuristics = true;
    let currentDiagnostics: UamCraftDiagnostic[] = [];
    let selectedDiagnostic: UamCraftDiagnostic | null = null;

    addInspectorLine(content, "craftLintRuleLabel", "规则", 14, 38, 36, "#bdbdbd");
    const ruleCombo = createTimelineComboBox(
        content,
        "craftLintRuleFilter",
        52,
        36,
        256,
        CRAFT_RULE_OPTIONS.map((option) => option.label),
        CRAFT_RULE_OPTIONS.map((option) => option.rule),
        0,
    );

    const heuristicsToggle = createInspectorCheckButton(
        content,
        "craftLintIncludeHeuristics",
        "启用启发式规则",
        322,
        36,
        150,
        includeHeuristics,
        () => {
            includeHeuristics = !includeHeuristics;
            heuristicsToggle.button.selected = includeHeuristics;
            runLint();
        },
        context.eventOwner,
    );
    const rescanButton = createInspectorButton(content, "craftLintRescan", "重新检查", 548, 35, 98);

    const summaryLine = addInspectorLine(content, "craftLintSummary", "正在检查当前工程…", 14, 66, 632, "#bdbdbd");
    if (typeof fgui.AutoSizeType?.None === "number") {
        summaryLine.autoSize = fgui.AutoSizeType.None;
    }
    summaryLine.setSize(632, 20);

    const listBg = new fgui.GGraph();
    listBg.name = "craftLintListBg";
    listBg.setXY(14, 92);
    listBg.setSize(632, 258);
    listBg.drawRect(1, "#292828", "#383838");
    content.addChild(listBg);

    const list = new fgui.GList();
    list.name = "craftLintList";
    list.setXY(15, 93);
    list.setSize(630, 256);
    list.layout = fgui.ListLayoutType.SingleColumn;
    list.defaultItem = fgui.UIPackage.getItemURL("Builder", "RecentItem");
    (list as fgui.GList & { setupOverflow(value: fgui.OverflowType): void })
        .setupOverflow(fgui.OverflowType.Scroll);
    list.selectionMode = fgui.ListSelectionMode.Single;
    content.addChild(list);

    const emptyLine = addInspectorLine(content, "craftLintEmpty", "未发现 UI 工艺警告。", 26, 112, 600, "#8f99a6");
    if (typeof fgui.AutoSizeType?.None === "number") {
        emptyLine.autoSize = fgui.AutoSizeType.None;
    }
    emptyLine.setSize(600, 20);
    emptyLine.visible = false;

    const detailBg = new fgui.GGraph();
    detailBg.name = "craftLintDetailBg";
    detailBg.setXY(14, 358);
    detailBg.setSize(632, 108);
    detailBg.drawRect(1, "#292828", "#262626");
    content.addChild(detailBg);

    const detailText = new fgui.GTextField();
    detailText.name = "craftLintDetail";
    detailText.fontSize = 12;
    detailText.color = "#d0d0d0";
    detailText.singleLine = false;
    if (detailText.displayObject) {
        detailText.displayObject.wordWrap = true;
    }
    if (typeof fgui.AutoSizeType?.None === "number") {
        detailText.autoSize = fgui.AutoSizeType.None;
    }
    detailText.setXY(22, 366);
    detailText.setSize(616, 92);
    detailText.text = "选择上方诊断条目以查看详情与定位目标。";
    content.addChild(detailText);

    const hintLine = addInspectorLine(
        content,
        "craftLintHint",
        "提示：工艺检查为可选诊断，不会阻断保存与发布。",
        14,
        482,
        360,
        "#8f99a6",
    );
    if (typeof fgui.AutoSizeType?.None === "number") {
        hintLine.autoSize = fgui.AutoSizeType.None;
    }
    hintLine.setSize(360, 20);

    const locateButton = createDialogButton(content, "craftLintLocate", "定位到画布元件", 398, 476, 140, 26);
    const closeButton = createDialogButton(content, "craftLintClose", "关闭", 548, 476, 98, 26);
    setActionEnabled(locateButton, false);

    const lifecycle = bindModalDialogLifecycle(dialog, {
        eventOwner: context.eventOwner,
        getActiveDialog: () => context.getActiveDialog(),
        setActiveDialog: (active) => context.setActiveDialog(active),
        onDispose: () => {
            context.setDebugAttribute("data-fairy-editor-craft-lint-dialog", "closed");
        },
    });

    const updateSelectionDetail = (): void => {
        const snapshot = context.getSnapshot();
        const item = list.selectedIndex >= 0 && list.selectedIndex < list.numChildren
            ? list.getChildAt(list.selectedIndex)
            : null;
        selectedDiagnostic = (item?.data as UamCraftDiagnostic | undefined) || null;
        if (!selectedDiagnostic) {
            detailText.text = currentDiagnostics.length === 0
                ? "当前筛选条件下未发现 UI 工艺警告。"
                : "选择上方诊断条目以查看详情与定位目标。";
            setActionEnabled(locateButton, false);
            return;
        }
        const formatted = formatCraftDiagnosticRow(selectedDiagnostic, snapshot);
        const option = formatted.rule ? CRAFT_RULE_OPTION_MAP.get(formatted.rule) : undefined;
        detailText.text = [
            `规则：${formatted.ruleLabel} (${selectedDiagnostic.code})`,
            `目标：${formatted.locationLabel} · 路径：${selectedDiagnostic.path}`,
            `详情：${selectedDiagnostic.message}`,
            option ? `说明：${option.description}` : "",
        ].filter(Boolean).join("\n");
        setActionEnabled(locateButton, Boolean(formatted.location));
    };

    const runLint = (): void => {
        const snapshot = context.getSnapshot();
        const rules = selectedRule === "all" ? undefined : [selectedRule];
        const diagnostics = context.lintWorkingProject({
            ...(rules ? { rules } : {}),
            includeHeuristics,
        });
        list.removeChildrenToPool();
        if (!diagnostics) {
            currentDiagnostics = [];
            emptyLine.text = "当前会话未就绪或运行时不支持 UI 工艺检查。";
            emptyLine.visible = true;
            setOverflowText(summaryLine, "UI 工艺检查不可用：请先连接活动工作区会话。");
            context.setDebugAttribute("data-fairy-editor-craft-lint-count", "unavailable");
            updateSelectionDetail();
            return;
        }

        currentDiagnostics = diagnostics;
        const rowWidth = Math.max(240, list.width - 14);
        for (const diagnostic of diagnostics) {
            const formatted = formatCraftDiagnosticRow(diagnostic, snapshot);
            const item = list.addItemFromPool().asButton;
            item.setSize(rowWidth, 30);
            item.data = diagnostic;
            const title = item.asCom.getChild("title")?.asRichTextField;
            if (title) {
                if (typeof fgui.AutoSizeType?.None === "number") {
                    title.autoSize = fgui.AutoSizeType.None;
                }
                title.singleLine = true;
                title.setXY(8, 4);
                title.setSize(230, 22);
                setOverflowText(title, `[${formatted.ruleBadge}] ${formatted.locationLabel}`);
            }
            const pathField = item.asCom.getChild("path")?.asTextField;
            if (pathField) {
                if (typeof fgui.AutoSizeType?.None === "number") {
                    pathField.autoSize = fgui.AutoSizeType.None;
                }
                pathField.singleLine = true;
                pathField.setXY(244, 6);
                pathField.setSize(Math.max(120, rowWidth - 252), 20);
                setOverflowText(pathField, diagnostic.message);
            }
            const deleteBtn = item.asCom.getChild("delete");
            if (deleteBtn) deleteBtn.visible = false;
            item.tooltips = `${formatted.summary}\n${diagnostic.path}`;
        }

        emptyLine.text = "当前筛选条件下未发现 UI 工艺警告。";
        emptyLine.visible = diagnostics.length === 0;
        const ruleSummary = CRAFT_RULE_OPTION_MAP.get(selectedRule)?.badge || selectedRule;
        const heuristicLabel = includeHeuristics ? "含启发式" : "仅核心规则";
        const summaryText = diagnostics.length > 0
            ? `共发现 ${diagnostics.length} 条 UI 工艺警告（规则：${ruleSummary} · ${heuristicLabel}）`
            : `检查通过，未发现 UI 工艺警告（规则：${ruleSummary} · ${heuristicLabel}）`;
        setOverflowText(summaryLine, summaryText);
        context.setDebugAttribute("data-fairy-editor-craft-lint-count", String(diagnostics.length));
        context.setDebugAttribute("data-fairy-editor-craft-lint-rule", selectedRule);
        context.setDebugAttribute("data-fairy-editor-craft-lint-heuristics", includeHeuristics ? "1" : "0");
        if (list.numChildren > 0) list.selectedIndex = 0;
        updateSelectionDetail();
        context.setStatus(`UI 工艺检查完成：共 ${diagnostics.length} 条警告。`);
    };

    const locateSelected = (): void => {
        if (!selectedDiagnostic) return;
        const target = resolveCraftDiagnosticTarget(selectedDiagnostic, context.getSnapshot());
        if (!target) {
            context.setStatus("当前诊断条目无法解析到工程组件。");
            return;
        }
        const located = context.locate(target);
        if (!located) {
            context.setStatus(`未能定位到 ${target.packageName}/${target.componentName}。`);
            return;
        }
        const locateKey = `${target.packageId}/${target.componentId}${target.nodeId ? `/${target.nodeId}` : ""}`;
        context.setDebugAttribute("data-fairy-editor-craft-lint-locate", locateKey);
        context.setStatus(
            `已定位到 ${target.packageName}/${target.componentName}${target.nodeName ? `/${target.nodeName}` : ""}。`,
        );
        lifecycle.close();
    };

    ruleCombo.on(fgui.Events.STATE_CHANGED, context.eventOwner, () => {
        const value = ruleCombo.value as "all" | UamCraftRule;
        selectedRule = CRAFT_RULE_OPTION_MAP.has(value) ? value : "all";
        runLint();
    });
    rescanButton.onClick(context.eventOwner, () => runLint());
    list.on(fgui.Events.CLICK_ITEM, context.eventOwner, () => updateSelectionDetail());
    locateButton.onClick(context.eventOwner, () => locateSelected());
    closeButton.onClick(context.eventOwner, () => lifecycle.close());

    context.setActiveDialog(dialog);
    context.setDebugAttribute("data-fairy-editor-craft-lint-dialog", "open");
    dialog.show();
    dialog.centerOn(fgui.GRoot.inst, true);
    runLint();
}
