import {
    buildBrowserPluginPanelRows,
    formatBrowserPluginPanelCopyText,
    formatBrowserPluginReloadDiff,
    type BrowserPluginPanel,
    type BrowserPluginSummary,
} from "../runtime/BrowserPluginHost";
import {
    addInspectorLine,
    bindModalDialogLifecycle,
    createDialogButton,
    createInspectorButton,
    setActionEnabled,
    setOverflowText,
} from "../ui/EditorFormControls";

export interface BrowserPluginDialogContext {
    list(): BrowserPluginSummary[];
    install(): void;
    reload(pluginId: string): Promise<BrowserPluginSummary>;
    setEnabled(pluginId: string, enabled: boolean): Promise<void>;
    confirmEscalatedEnable(plugin: BrowserPluginSummary): void;
    uninstall(plugin: BrowserPluginSummary): void;
    getActiveDialog(): fgui.Window | null;
    setActiveDialog(dialog: fgui.Window | null): void;
    setDebugAttribute(name: string, value: string): void;
    setStatus(message: string): void;
    eventOwner: object;
}

type BrowserPluginPanelContext = Pick<
    BrowserPluginDialogContext,
    "getActiveDialog" | "setActiveDialog" | "setDebugAttribute" | "setStatus" | "eventOwner"
>;

async function writePanelTextToClipboard(
    context: BrowserPluginPanelContext,
    text: string,
    label: string,
): Promise<void> {
    if (!text) {
        context.setStatus("当前没有可复制的面板内容。");
        return;
    }
    if (!navigator.clipboard?.writeText) {
        context.setDebugAttribute("data-fairy-editor-plugin-panel-copy", "unavailable");
        context.setStatus("当前浏览器环境不支持剪贴板写入。");
        return;
    }
    try {
        await navigator.clipboard.writeText(text);
        context.setDebugAttribute("data-fairy-editor-plugin-panel-copy", `ok:${text.length}`);
        context.setStatus(`已复制${label}。`);
    } catch (error) {
        context.setDebugAttribute("data-fairy-editor-plugin-panel-copy", "failed");
        context.setStatus(`复制失败：${error instanceof Error ? error.message : String(error)}`);
    }
}

export function showBrowserPluginPanel(
    context: BrowserPluginPanelContext,
    panel: BrowserPluginPanel,
): void {
    context.getActiveDialog()?.dispose();
    const dialog = new fgui.Window();
    dialog.modal = true;
    dialog.name = "browserPluginPanelDialog";
    const content = fgui.UIPackage.createObject("Builder", "ConfirmDialog").asCom;
    content.setSize(600, 480);
    dialog.contentPane = content;
    content.getChild("frame").asLabel.title = panel.title;
    content.getChild("n1").visible = false;
    content.getChild("n2").visible = false;
    content.getChild("n3").visible = false;

    const rows = buildBrowserPluginPanelRows(panel);
    const summaryText = panel.summary
        ? panel.summary
        : rows.length > 0
            ? `共 ${rows.length} 行 · 支持滚动查看与多选复制`
            : "面板暂无内容。";
    const summaryLine = addInspectorLine(content, "browserPluginPanelSummary", summaryText, 14, 32, 572, "#bdbdbd");
    setOverflowText(summaryLine, summaryText);

    const panelHost = fgui.UIPackage.createObject("Builder", "ConsoleView").asCom;
    panelHost.name = "browserPluginPanelScrollHost";
    panelHost.setXY(12, 56);
    panelHost.setSize(576, 366);
    for (const childName of ["btnCopy", "btnClear", "n12", "n9"]) {
        const child = panelHost.getChild(childName);
        if (child) child.visible = false;
    }
    const list = panelHost.getChild("list").asList;
    list.name = "browserPluginPanelList";
    list.setXY(0, 0);
    list.setSize(576, 366);
    list.selectionMode = fgui.ListSelectionMode.Multiple;
    list.removeChildrenToPool();
    content.addChild(panelHost);

    const rowWidth = Math.max(240, list.width - 18);
    for (const [index, row] of rows.entries()) {
        const item = list.addItemFromPool().asButton;
        item.data = row;
        const icon = item.asCom.getChild("icon");
        if (icon) icon.visible = false;
        const bgController = item.asCom.getController("bg");
        if (bgController) bgController.selectedIndex = row.kind === "heading" ? 1 : index % 2;
        const titleField = item.asCom.getChild("title").asRichTextField;
        titleField.ubbEnabled = false;
        const indent = row.kind === "heading" ? 8 : row.kind === "item" ? 18 : 10;
        titleField.setXY(indent, 3);
        titleField.setSize(Math.max(120, rowWidth - indent - 8), 18);
        titleField.color = row.kind === "heading"
            ? "#f0c36d"
            : row.kind === "item"
                ? "#dcdcdc"
                : "#bdbdbd";
        titleField.text = row.text;
        titleField.ensureSizeCorrect();
        item.setSize(rowWidth, Math.max(22, Math.ceil(titleField.height) + 6));
        item.tooltips = row.copyText;
    }

    const emptyLine = addInspectorLine(content, "browserPluginPanelEmpty", "面板暂无可显示条目。", 24, 72, 540, "#878787");
    emptyLine.visible = rows.length === 0;

    const copySelected = createInspectorButton(content, "browserPluginPanelCopySelected", "复制所选", 12, 438, 96);
    const copyAll = createInspectorButton(content, "browserPluginPanelCopyAll", "复制全部", 116, 438, 96);
    const closeButton = createInspectorButton(content, "browserPluginPanelClose", "关闭", 492, 438, 96);
    const updateCopyActions = (): void => {
        setActionEnabled(copySelected, list.getSelection().length > 0);
        setActionEnabled(copyAll, rows.length > 0 || Boolean(panel.summary));
    };
    updateCopyActions();

    const panelLifecycle = bindModalDialogLifecycle(dialog, {
        eventOwner: context.eventOwner,
        getActiveDialog: context.getActiveDialog,
        setActiveDialog: context.setActiveDialog,
    });
    list.on(fgui.Events.CLICK_ITEM, context.eventOwner, updateCopyActions);
    copySelected.onClick(context.eventOwner, () => {
        const selectedText = formatBrowserPluginPanelCopyText(panel, list.getSelection());
        void writePanelTextToClipboard(context, selectedText, "所选面板内容");
    });
    copyAll.onClick(context.eventOwner, () => {
        const fullText = formatBrowserPluginPanelCopyText(panel);
        void writePanelTextToClipboard(context, fullText, "全部面板内容");
    });
    closeButton.onClick(context.eventOwner, panelLifecycle.close);
    context.setActiveDialog(dialog);
    dialog.show();
    dialog.centerOn(fgui.GRoot.inst, true);
    context.setDebugAttribute("data-fairy-editor-plugin-panel", panel.title);
    context.setDebugAttribute("data-fairy-editor-plugin-panel-rows", String(rows.length));
}

export function showBrowserPluginDialog(context: BrowserPluginDialogContext): void {
    context.getActiveDialog()?.dispose();
    const dialog = new fgui.Window();
    dialog.modal = true;
    dialog.name = "browserPluginDialog";
    const content = fgui.UIPackage.createObject("Builder", "ConfirmDialog").asCom;
    content.setSize(560, 580);
    dialog.contentPane = content;
    content.getChild("frame").asLabel.title = "浏览器插件";
    content.getChild("n2").visible = false;
    content.getChild("n1").visible = false;
    content.getChild("n3").visible = false;

    const pluginView = fgui.UIPackage.createObject("Builder", "PlugInView").asCom;
    pluginView.name = "browserPluginView";
    pluginView.setXY(12, 30);
    pluginView.setSize(536, 434);
    pluginView.getChild("pluginFolder").visible = false;
    pluginView.getChild("newPlugin").visible = false;
    pluginView.getChild("reload").visible = false;
    content.addChild(pluginView);
    const list = pluginView.getChild("list").asList;
    list.setXY(0, 0);
    list.setSize(536, 434);
    list.selectionMode = fgui.ListSelectionMode.Single;

    const statusBox = new fgui.GGraph();
    statusBox.name = "browserPluginStatusBox";
    statusBox.touchable = false;
    statusBox.setXY(12, 472);
    statusBox.setSize(536, 48);
    statusBox.drawRect(1, "#292828", "#303030");
    content.addChild(statusBox);

    const description = addInspectorLine(
        content,
        "browserPluginDescription",
        "安装带版本号的 ESM 插件清单；新插件默认停用。",
        20,
        478,
        520,
        "#bdbdbd",
    );
    description.singleLine = false;
    description.setSize(520, 36);

    const footerDivider = new fgui.GGraph();
    footerDivider.name = "browserPluginFooterDivider";
    footerDivider.touchable = false;
    footerDivider.setXY(12, 529);
    footerDivider.setSize(536, 1);
    footerDivider.drawRect(0, "#292828", "#292828");
    content.addChild(footerDivider);

    const install = createDialogButton(content, "browserPluginInstall", "安装插件…", 12, 540, 92, 25);
    const reload = createDialogButton(content, "browserPluginReload", "重新载入", 112, 540, 84, 25);
    const toggle = createDialogButton(content, "browserPluginToggle", "启用", 204, 540, 76, 25);
    const uninstall = createDialogButton(content, "browserPluginUninstall", "卸载", 288, 540, 76, 25);
    const cancel = createDialogButton(content, "browserPluginClose", "关闭", 464, 540, 84, 25);
    let busy = false;

    const selected = (): BrowserPluginSummary | null => {
        if (list.selectedIndex < 0) return null;
        return list.getChildAt(list.selectedIndex).data as BrowserPluginSummary | null;
    };
    const render = (selectedId = selected()?.id || ""): void => {
        list.removeChildrenToPool();
        const plugins = context.list();
        for (const plugin of plugins) {
            const item = list.addItemFromPool().asButton;
            item.data = plugin;
            const nameField = item.asCom.getChild("name").asTextField;
            const descField = item.asCom.getChild("desc").asTextField;
            const authorField = item.asCom.getChild("author").asTextField;
            nameField.text = `${plugin.name}  ${plugin.version}`;
            descField.singleLine = false;
            descField.autoSize = fgui.AutoSizeType.Height;
            descField.width = Math.max(200, list.width - descField.x - 24);
            descField.text = plugin.error
                ? `错误：${plugin.error}`
                : plugin.lastReloadDiff
                    ? `${plugin.lastReloadDiff.permissionsEscalated ? "⚠ " : ""}已重载：${formatBrowserPluginReloadDiff(plugin.lastReloadDiff)}`
                    : plugin.description || "无说明";
            descField.ensureSizeCorrect();
            authorField.text = [
                plugin.enabled ? "已启用" : "已停用",
                `权限：${plugin.permissions.join("、") || "无"}`,
                plugin.componentExtensions.length > 0
                    ? `自定义扩展：${plugin.componentExtensions.length} 项`
                    : "",
                `来源：${formatPluginSource(plugin.manifestUrl)}`,
            ].filter(Boolean).join(" · ");
            authorField.y = Math.max(52, Math.ceil(descField.y + descField.height + 4));
            item.setSize(list.width, Math.max(76, Math.ceil(authorField.y + authorField.height + 8)));
            item.tooltips = [
                `ID: ${plugin.id}`,
                `清单：${plugin.manifestUrl}`,
                `权限：${plugin.permissions.join("、") || "无"}`,
                plugin.componentExtensions.length > 0
                    ? `自定义组件扩展：${plugin.componentExtensions.map((ext) => `${ext.displayName} (${ext.id} -> ${ext.baseExtensionType || "Component"})`).join("、")}`
                    : "",
                plugin.lastReloadDiff ? `重载变化：${formatBrowserPluginReloadDiff(plugin.lastReloadDiff)}` : "",
            ].filter(Boolean).join("\n");
            if (plugin.id === selectedId) list.selectedIndex = list.numChildren - 1;
        }
        if (list.selectedIndex < 0 && list.numChildren > 0) list.selectedIndex = 0;
        const plugin = selected();
        toggle.title = plugin?.enabled ? "停用" : "启用";
        setActionEnabled(toggle, Boolean(plugin) && !busy);
        setActionEnabled(reload, Boolean(plugin) && !busy);
        setActionEnabled(uninstall, Boolean(plugin) && !busy);
        setActionEnabled(install, !busy);
        if (!plugin) {
            description.color = "#bdbdbd";
            description.text = "尚未安装插件。点击“安装插件…”添加清单 URL。";
        } else if (busy) {
            description.color = "#bdbdbd";
            description.text = `正在处理 ${plugin.name}…`;
        } else if (plugin.lastReloadDiff) {
            const diffText = formatBrowserPluginReloadDiff(plugin.lastReloadDiff);
            description.color = plugin.lastReloadDiff.permissionsEscalated ? "#f0c36d" : "#bdbdbd";
            description.text = plugin.lastReloadDiff.permissionsEscalated
                ? `⚠ ${plugin.name} 重载后权限扩大（${diffText}）。请核实来源并确认后再启用。`
                : `${plugin.name} 已重载并保持停用（${diffText}）。`;
        } else {
            description.color = plugin.error ? "#ff9b9b" : "#bdbdbd";
            description.text = `${plugin.name}：${formatPluginState(plugin)}`;
        }
        context.setDebugAttribute("data-fairy-editor-plugin-count", String(plugins.length));
        context.setDebugAttribute("data-fairy-editor-plugin-selected", plugin?.id || "");
        context.setDebugAttribute("data-fairy-editor-plugin-state", plugin?.state || "none");
        context.setDebugAttribute(
            "data-fairy-editor-plugin-sandbox",
            plugin?.environment ? `dom:${plugin.environment.dom};opfs:${plugin.environment.opfs}` : "none",
        );
    };
    const lifecycle = bindModalDialogLifecycle(dialog, {
        eventOwner: context.eventOwner,
        getActiveDialog: context.getActiveDialog,
        setActiveDialog: context.setActiveDialog,
    });
    const close = (): void => lifecycle.close();
    const perform = async (
        label: string,
        action: (plugin: BrowserPluginSummary) => Promise<string | void>,
    ): Promise<void> => {
        const plugin = selected();
        if (!plugin || busy || lifecycle.isDisposed()) return;
        busy = true;
        render(plugin.id);
        try {
            const detail = await action(plugin);
            context.setStatus(detail || `${label}: ${plugin.name}.`);
        } catch (error) {
            context.setStatus(`${label} failed: ${error instanceof Error ? error.message : String(error)}`);
        } finally {
            busy = false;
            if (!lifecycle.isDisposed()) render(plugin.id);
        }
    };

    list.on(fgui.Events.CLICK_ITEM, context.eventOwner, () => render());
    install.onClick(context.eventOwner, () => {
        close();
        context.install();
    });
    reload.onClick(context.eventOwner, () => void perform(
        "插件重新载入",
        async (plugin) => {
            const reloaded = await context.reload(plugin.id);
            const diffSummary = reloaded.lastReloadDiff
                ? formatBrowserPluginReloadDiff(reloaded.lastReloadDiff)
                : "权限无变化";
            return `插件 ${reloaded.name} 已重新载入并保持停用（${diffSummary}），请复查权限后再启用。`;
        },
    ));
    toggle.onClick(context.eventOwner, () => {
        const plugin = selected();
        if (!plugin || busy || lifecycle.isDisposed()) return;
        if (!plugin.enabled && plugin.lastReloadDiff?.permissionsEscalated) {
            close();
            context.confirmEscalatedEnable(plugin);
            return;
        }
        void perform(
            plugin.enabled ? "插件已停用" : "插件已启用",
            (target) => context.setEnabled(target.id, !target.enabled),
        );
    });
    uninstall.onClick(context.eventOwner, () => {
        const plugin = selected();
        if (!plugin || busy || lifecycle.isDisposed()) return;
        close();
        context.uninstall(plugin);
    });
    cancel.onClick(context.eventOwner, close);
    context.setActiveDialog(dialog);
    dialog.show();
    dialog.centerOn(fgui.GRoot.inst, true);
    render();
    context.setDebugAttribute("data-fairy-editor-plugin-dialog", "open");
    context.setStatus("已打开浏览器插件管理器。");
}

function formatPluginSource(manifestUrl: string): string {
    try {
        return new URL(manifestUrl).host || manifestUrl;
    } catch {
        return manifestUrl;
    }
}

function formatPluginState(plugin: BrowserPluginSummary): string {
    if (plugin.error) return `加载错误：${plugin.error}`;
    if (!plugin.enabled) return "已停用";
    return plugin.state === "ready" ? "运行中" : "正在加载";
}
