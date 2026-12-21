import type { HighRiskTransactionPreparation } from "../commands/AuthoringTransactionTypes";
import {
    collectPackageFolderPaths,
    prepareAddButtonComponent,
    prepareAddComboBoxComponent,
    prepareAddLabelComponent,
    prepareAddPopupMenuComponent,
    prepareAddProgressBarComponent,
    prepareAddScrollBarComponent,
    prepareAddSliderComponent,
    prepareAddWindowFrameComponent,
    type ButtonStateResourceUrls,
} from "../commands/PackageComponentTransactions";
import { addDialogBackground, bindModalDialogLifecycle, createDialogButton, disposePopupMenu } from "../ui/EditorFormControls";

export type ComponentTemplateEditorContext = {
    packageId: string | null;
    packageName: string;
    getWorkingProject(): unknown;
    getActiveDialog(): fgui.Window | null;
    setActiveDialog(dialog: fgui.Window | null): void;
    createAvailableName(baseName: string): string;
    applyPreparation(preparation: HighRiskTransactionPreparation): Promise<boolean>;
    onApplied(componentId: string, templateKind: string): void;
    setStatus(message: string): void;
    setDebugAttribute(name: string, value: string): void;
    eventOwner: object;
};

type TemplateResourceSlotConfig = {
    childName: string;
    kinds: Array<"image" | "component">;
    hint?: string;
};

type TemplateDialogOptions = {
    templateKind: string;
    dialogResource: string;
    submitChild: string;
    cancelChild?: string;
    nameChild?: string;
    pathChild?: string;
    pathBrowseChild?: string;
    resourceSlots?: TemplateResourceSlotConfig[];
    wizard?: {
        controllerName: string;
        prevChild: string;
        nextChild: string;
        getSteps(content: fgui.GComponent): number[];
        pageMembers?: Record<number, string[]>;
    };
    configure?(content: fgui.GComponent): void;
    prepare(content: fgui.GComponent, name: string, path: string): HighRiskTransactionPreparation;
};

export function showLabelTemplateEditor(options: ComponentTemplateEditorContext): void {
    showTemplateDialog(options, {
        templateKind: "Label",
        dialogResource: "CreateLabelDialog",
        submitChild: "n6",
        pathBrowseChild: "n14",
        configure: (content) => {
            content.getChild("n3")?.setSize(262, 20);
            const widthInput = getEmbeddedTextInput(content, "n8");
            const heightInput = getEmbeddedTextInput(content, "n10");
            widthInput.text = "400";
            heightInput.text = "400";
            widthInput.editable = true;
            heightInput.editable = true;
        },
        prepare: (content, name, path) => prepareAddLabelComponent(
            options.getWorkingProject(),
            { packageId: options.packageId! },
            {
                name,
                path,
                width: Number(getEmbeddedTextInput(content, "n8").text),
                height: Number(getEmbeddedTextInput(content, "n10").text),
            },
        ),
    });
}

export function showButtonTemplateEditor(options: ComponentTemplateEditorContext): void {
    showTemplateDialog(options, {
        templateKind: "Button",
        dialogResource: "CreateButtonDialog",
        submitChild: "n13",
        cancelChild: "n14",
        nameChild: "n2",
        pathChild: "n16",
        pathBrowseChild: "n17",
        resourceSlots: [
            { childName: "n7", kinds: ["image"], hint: "拖入或右键选择正常状态图片（可选）" },
            { childName: "n8", kinds: ["image"], hint: "拖入或右键选择按下状态图片（可选）" },
            { childName: "n9", kinds: ["image"], hint: "拖入或右键选择悬浮状态图片（可选）" },
            { childName: "n10", kinds: ["image"], hint: "拖入或右键选择按下悬浮图片（可选）" },
        ],
        configure: (content) => {
            content.getChild("n2")?.setSize(304, 20);
            for (const labelName of ["n3", "n4", "n5", "n6"]) {
                const labelNode = content.getChild(labelName)?.asTextField;
                if (!labelNode) continue;
                labelNode.singleLine = true;
                labelNode.x = 22;
                labelNode.setSize(143, 19);
            }
            content.getController("c1").selectedIndex = 1;
            const widthInput = getEmbeddedTextInput(content, "n19");
            const heightInput = getEmbeddedTextInput(content, "n21");
            widthInput.text = "200";
            heightInput.text = "100";
            widthInput.editable = true;
            heightInput.editable = true;
            const mode = content.getChild("mode").asComboBox;
            mode.items = ["Common", "Check", "Radio"];
            mode.values = ["0", "1", "2"];
            mode.selectedIndex = 0;
            content.getChild("n11").asButton.selected = true;
            content.getChild("n12").asButton.selected = false;
        },
        prepare: (content, name, path) => prepareAddButtonComponent(
            options.getWorkingProject(),
            { packageId: options.packageId! },
            {
                name,
                path,
                width: Number(getEmbeddedTextInput(content, "n19").text),
                height: Number(getEmbeddedTextInput(content, "n21").text),
                buttonMode: Number(content.getChild("mode").asComboBox.value),
                includeTitle: content.getChild("n11").asButton.selected,
                includeIcon: content.getChild("n12").asButton.selected,
                autoSize: content.getController("c1").selectedIndex === 0,
                images: readButtonSlots(content, "n7", "n8", "n9", "n10"),
            },
        ),
    });
}

export function showComboBoxTemplateEditor(options: ComponentTemplateEditorContext): void {
    showTemplateDialog(options, {
        templateKind: "ComboBox",
        dialogResource: "CreateComboBoxDialog",
        submitChild: "n6",
        pathBrowseChild: "n14",
        resourceSlots: [
            { childName: "n23", kinds: ["image"], hint: "按钮正常状态图片（可选）" },
            { childName: "n24", kinds: ["image"], hint: "按钮按下状态图片（可选）" },
            { childName: "n25", kinds: ["image"], hint: "按钮悬浮状态图片（可选）" },
            { childName: "n26", kinds: ["image"], hint: "按钮按下悬浮图片（可选）" },
            { childName: "n38", kinds: ["image"], hint: "弹出面板背景图片（可选）" },
            { childName: "n53", kinds: ["image"], hint: "列表项正常图片（可选）" },
            { childName: "n54", kinds: ["image"], hint: "列表项按下图片（可选）" },
            { childName: "n55", kinds: ["image"], hint: "列表项悬浮图片（可选）" },
            { childName: "n56", kinds: ["image"], hint: "列表项按下悬浮图片（可选）" },
        ],
        wizard: {
            controllerName: "c1",
            prevChild: "n63",
            nextChild: "n18",
            getSteps: () => [0, 1, 2, 3],
            pageMembers: {
                0: ["n17", "n31"],
                1: ["n32", "n30", "n19", "n20", "n21", "n22", "n23", "n24", "n25", "n26", "n62", "n35"],
                2: ["n36", "n64", "n38", "n41"],
                3: ["n42", "n60", "n49", "n50", "n51", "n52", "n53", "n54", "n55", "n56", "n59", "n61", "n44"],
            },
        },
        configure: (content) => {
            content.getChild("n3")?.setSize(277, 20);
        },
        prepare: (content, name, path) => prepareAddComboBoxComponent(
            options.getWorkingProject(),
            { packageId: options.packageId! },
            {
                name,
                path,
                buttonImages: readButtonSlots(content, "n23", "n24", "n25", "n26"),
                backgroundImage: readResourceSlot(content, "n38"),
                itemImages: readButtonSlots(content, "n53", "n54", "n55", "n56"),
            },
        ),
    });
}

export function showProgressBarTemplateEditor(options: ComponentTemplateEditorContext): void {
    showTemplateDialog(options, {
        templateKind: "ProgressBar",
        dialogResource: "CreateProgressBarDialog",
        submitChild: "n6",
        pathBrowseChild: "n14",
        resourceSlots: [
            { childName: "n38", kinds: ["image"], hint: "拖入或右键选择进度条背景图片（可选）" },
            { childName: "n83", kinds: ["image"], hint: "拖入或右键选择进度条伸缩图片（可选）" },
        ],
        configure: (content) => {
            content.getChild("n3")?.setSize(284, 20);
            for (const labelName of ["n36", "n82", "n87"]) {
                const labelNode = content.getChild(labelName)?.asTextField;
                if (!labelNode) continue;
                labelNode.x = 218;
                labelNode.setSize(84, 18);
                labelNode.singleLine = true;
            }
            content.getChild("n38")?.setXY(306, 181);
            content.getChild("n38")?.setSize(284, 20);
            content.getChild("n83")?.setXY(306, 208);
            content.getChild("n83")?.setSize(284, 20);
            const titleType = content.getChild("titleType").asComboBox;
            titleType.setXY(306, 235);
            content.getChild("reverse")?.setXY(306, 267);
            titleType.items = ["None", "Percent", "Value / Max", "Value", "Max"];
            titleType.values = ["0", "1", "2", "3", "4"];
            titleType.selectedIndex = 0;
        },
        prepare: (content, name, path) => prepareAddProgressBarComponent(
            options.getWorkingProject(),
            { packageId: options.packageId! },
            {
                name,
                path,
                titleType: Number(content.getChild("titleType").asComboBox.value),
                reverse: content.getChild("reverse").asButton.selected,
                backgroundImage: readResourceSlot(content, "n38"),
                barImage: readResourceSlot(content, "n83"),
            },
        ),
    });
}

export function showSliderTemplateEditor(options: ComponentTemplateEditorContext): void {
    showTemplateDialog(options, {
        templateKind: "Slider",
        dialogResource: "CreateSliderDialog",
        submitChild: "n6",
        pathBrowseChild: "n14",
        resourceSlots: [
            { childName: "n38", kinds: ["image"], hint: "滑动条背景图片（可选）" },
            { childName: "n84", kinds: ["image"], hint: "滑动条伸缩部分图片（可选）" },
            { childName: "n75", kinds: ["image"], hint: "滑块正常状态图片（可选）" },
            { childName: "n76", kinds: ["image"], hint: "滑块按下状态图片（可选）" },
            { childName: "n77", kinds: ["image"], hint: "滑块悬浮状态图片（可选）" },
            { childName: "n78", kinds: ["image"], hint: "滑块按下悬浮图片（可选）" },
        ],
        wizard: {
            controllerName: "c1",
            prevChild: "n63",
            nextChild: "n18",
            getSteps: () => [0, 1, 2, 3],
            pageMembers: {
                0: ["n17", "n64", "n65", "n90", "titleType", "n31"],
                1: ["n36", "n38", "n92", "n41"],
                2: ["n83", "n84", "n88", "n87"],
                3: ["n68", "n70", "n71", "n72", "n73", "n74", "n75", "n76", "n77", "n78", "n79", "n80"],
            },
        },
        configure: (content) => {
            content.getChild("n3")?.setSize(283, 20);
            const titleType = content.getChild("titleType").asComboBox;
            titleType.items = ["None", "Percent", "Value / Max", "Value", "Max"];
            titleType.values = ["0", "1", "2", "3", "4"];
            titleType.selectedIndex = 0;
        },
        prepare: (content, name, path) => prepareAddSliderComponent(
            options.getWorkingProject(),
            { packageId: options.packageId! },
            {
                name,
                path,
                orientation: content.getController("c4").selectedIndex,
                titleType: Number(content.getChild("titleType").asComboBox.value),
                backgroundImage: readResourceSlot(content, "n38"),
                barImage: readResourceSlot(content, "n84"),
                gripImages: readButtonSlots(content, "n75", "n76", "n77", "n78"),
            },
        ),
    });
}

export function showScrollBarTemplateEditor(options: ComponentTemplateEditorContext): void {
    showTemplateDialog(options, {
        templateKind: "ScrollBar",
        dialogResource: "CreateScrollBarDialog",
        submitChild: "n6",
        pathBrowseChild: "n14",
        resourceSlots: [
            { childName: "n23", kinds: ["image"], hint: "箭头1 正常状态图片（可选）" },
            { childName: "n24", kinds: ["image"], hint: "箭头1 按下状态图片（可选）" },
            { childName: "n25", kinds: ["image"], hint: "箭头1 悬浮状态图片（可选）" },
            { childName: "n26", kinds: ["image"], hint: "箭头1 按下悬浮图片（可选）" },
            { childName: "n53", kinds: ["image"], hint: "箭头2 正常状态图片（可选）" },
            { childName: "n54", kinds: ["image"], hint: "箭头2 按下状态图片（可选）" },
            { childName: "n55", kinds: ["image"], hint: "箭头2 悬浮状态图片（可选）" },
            { childName: "n56", kinds: ["image"], hint: "箭头2 按下悬浮图片（可选）" },
            { childName: "n38", kinds: ["image"], hint: "滚动条背景图片（可选）" },
            { childName: "n75", kinds: ["image"], hint: "把手正常状态图片（可选）" },
            { childName: "n76", kinds: ["image"], hint: "把手按下状态图片（可选）" },
            { childName: "n77", kinds: ["image"], hint: "把手悬浮状态图片（可选）" },
            { childName: "n78", kinds: ["image"], hint: "把手按下悬浮图片（可选）" },
        ],
        wizard: {
            controllerName: "c1",
            prevChild: "n63",
            nextChild: "n18",
            getSteps: (content) => (content.getChild("n66").asButton.selected ? [0, 3, 4] : [0, 1, 2, 3, 4]),
            pageMembers: {
                0: ["n17", "n64", "n65", "n66", "n31"],
                1: ["n32", "n30", "n19", "n20", "n21", "n22", "n23", "n24", "n25", "n26", "n62", "n35"],
                2: ["n42", "n60", "n49", "n50", "n51", "n52", "n53", "n54", "n55", "n56", "n59", "n61", "n44"],
                3: ["n36", "n38", "n81", "n41"],
                4: ["n68", "n70", "n71", "n72", "n73", "n74", "n75", "n76", "n77", "n78", "n79", "n80"],
            },
        },
        configure: (content) => {
            content.getChild("n3")?.setSize(280, 20);
        },
        prepare: (content, name, path) => prepareAddScrollBarComponent(
            options.getWorkingProject(),
            { packageId: options.packageId! },
            {
                name,
                path,
                orientation: content.getController("c4").selectedIndex,
                includeArrows: !content.getChild("n66").asButton.selected,
                arrow1Images: readButtonSlots(content, "n23", "n24", "n25", "n26"),
                arrow2Images: readButtonSlots(content, "n53", "n54", "n55", "n56"),
                backgroundImage: readResourceSlot(content, "n38"),
                gripImages: readButtonSlots(content, "n75", "n76", "n77", "n78"),
            },
        ),
    });
}

export function showWindowFrameTemplateEditor(options: ComponentTemplateEditorContext): void {
    showTemplateDialog(options, {
        templateKind: "WindowFrame",
        dialogResource: "CreateWindowFrameDialog",
        submitChild: "n6",
        pathBrowseChild: "n14",
        resourceSlots: [
            { childName: "n38", kinds: ["image"], hint: "拖入或右键选择窗口背景图片（可选）" },
            { childName: "n105", kinds: ["component", "image"], hint: "拖入或右键选择关闭按钮组件或图片（可选）" },
        ],
        configure: (content) => {
            content.getChild("n107").asButton.selected = true;
            content.getChild("n108").asButton.selected = false;
        },
        prepare: (content, name, path) => prepareAddWindowFrameComponent(
            options.getWorkingProject(),
            { packageId: options.packageId! },
            {
                name,
                path,
                titleKind: content.getChild("n107").asButton.selected
                    ? "text"
                    : content.getChild("n108").asButton.selected ? "graph" : "none",
                includeCloseButton: true,
                backgroundImage: readResourceSlot(content, "n38"),
                closeButtonResource: readResourceSlot(content, "n105"),
            },
        ),
    });
}

export function showPopupMenuTemplateEditor(options: ComponentTemplateEditorContext): void {
    showTemplateDialog(options, {
        templateKind: "PopupMenu",
        dialogResource: "CreatePopupMenuDialog",
        submitChild: "n6",
        pathBrowseChild: "n14",
        resourceSlots: [
            { childName: "n38", kinds: ["image"], hint: "拖入或右键选择菜单背景图片（可选）" },
            { childName: "n97", kinds: ["image"], hint: "菜单项正常状态图片（可选）" },
            { childName: "n98", kinds: ["image"], hint: "菜单项按下状态图片（可选）" },
            { childName: "n99", kinds: ["image"], hint: "菜单项悬浮状态图片（可选）" },
            { childName: "n100", kinds: ["image"], hint: "菜单项按下悬浮图片（可选）" },
        ],
        prepare: (content, name, path) => prepareAddPopupMenuComponent(
            options.getWorkingProject(),
            { packageId: options.packageId! },
            {
                name,
                path,
                backgroundImage: readResourceSlot(content, "n38"),
                itemImages: readButtonSlots(content, "n97", "n98", "n99", "n100"),
            },
        ),
    });
}

function showTemplateDialog(options: ComponentTemplateEditorContext, config: TemplateDialogOptions): void {
    const templateKindLabels: Record<string, string> = {
        Button: "按钮",
        Label: "标签",
        ComboBox: "下拉框",
        ProgressBar: "进度条",
        Slider: "滑动条",
        ScrollBar: "滚动条",
    };
    const kindLabel = templateKindLabels[config.templateKind] || config.templateKind;
    if (!options.packageId) {
        options.setStatus(`新建${kindLabel}需要先选中资源包并连接浏览器编辑会话。`);
        return;
    }
    const packageId = options.packageId;
    options.getActiveDialog()?.dispose();
    const dialog = new fgui.Window();
    dialog.modal = true;
    dialog.name = `desktopCreate${config.templateKind}Dialog`;
    const content = fgui.UIPackage.createObject("Builder", config.dialogResource).asCom;
    addDialogBackground(content);
    dialog.contentPane = content;
    content.getChild("frame").asLabel.title = `在 ${options.packageName} 中新建${kindLabel}`;
    const nameInput = getEmbeddedTextInput(content, config.nameChild || "n3");
    const pathInput = getEmbeddedTextInput(content, config.pathChild || "n13");
    nameInput.text = options.createAvailableName(config.templateKind);
    pathInput.text = "/";
    nameInput.editable = true;
    pathInput.editable = true;
    config.configure?.(content);

    let activePopup: fgui.PopupMenu | null = null;
    const clearActivePopup = (): void => {
        disposePopupMenu(activePopup);
        activePopup = null;
    };

    const browseButton = config.pathBrowseChild ? content.getChild(config.pathBrowseChild)?.asButton : null;
    if (browseButton) {
        browseButton.visible = true;
        browseButton.tooltips = "从当前资源包现有文件夹中选择目标路径";
        browseButton.onClick(options.eventOwner, () => {
            clearActivePopup();
            const menu = new fgui.PopupMenu();
            activePopup = menu;
            const folderPaths = collectPackageFolderPaths(options.getWorkingProject(), packageId);
            for (const folderPath of folderPaths) {
                menu.addItem(folderPath, () => {
                    pathInput.text = folderPath;
                });
            }
            menu.show(browseButton);
        });
    }

    for (const slot of config.resourceSlots || []) {
        const slotHost = content.getChild(slot.childName)?.asCom;
        if (!slotHost) continue;
        const slotInput = slotHost.getChild("title")?.asTextInput;
        if (slotInput) {
            slotInput.editable = true;
            slotInput.promptText = slot.hint || "拖入资源或右键选择";
        }
        slotHost.tooltips = `${slot.hint || "拖入资源库资源"}（右键可从当前包选择）`;
        slotHost.on(Laya.Event.RIGHT_MOUSE_DOWN, options.eventOwner, () => {
            clearActivePopup();
            const menu = new fgui.PopupMenu();
            activePopup = menu;
            menu.addItem("清空（使用默认占位图形）", () => {
                if (slotInput) slotInput.text = "";
            });
            const candidates = collectPackageResourcesByKinds(options.getWorkingProject(), packageId, slot.kinds);
            if (candidates.length > 0) {
                menu.addSeperator();
                for (const candidate of candidates.slice(0, 60)) {
                    menu.addItem(candidate.label, () => {
                        if (slotInput) slotInput.text = candidate.url;
                    });
                }
            }
            menu.show(slotHost);
        });
    }

    const submit = async (): Promise<void> => {
        const preparation = config.prepare(content, nameInput.text, pathInput.text);
        const operation = preparation.ok ? preparation.transaction.operation : null;
        const componentId = operation?.kind === "addComponent"
            ? String((operation.component as { id?: unknown }).id || "")
            : "";
        if (!await options.applyPreparation(preparation)) return;
        close();
        options.onApplied(componentId, config.templateKind);
    };

    if (config.wizard) {
        const wizard = config.wizard;
        const controller = content.getController(wizard.controllerName);
        controller.selectedIndex = 0;
        const prevBtn = content.getChild(wizard.prevChild)?.asButton;
        const nextBtn = content.getChild(wizard.nextChild)?.asButton;
        const submitBtn = content.getChild(config.submitChild)?.asButton;
        const quickCreateBtn = createDialogButton(
            content,
            "templateQuickCreate",
            "直接创建",
            14,
            submitBtn ? submitBtn.y : content.height - 40,
            88,
            25,
        );
        quickCreateBtn.tooltips = "跳过图片配置步骤，立即使用默认样式创建";
        quickCreateBtn.onClick(options.eventOwner, () => void submit());
        const syncWizardPageVisibility = (): void => {
            const steps = wizard.getSteps(content);
            const activeIndex = controller.selectedIndex;
            quickCreateBtn.visible = activeIndex !== steps[steps.length - 1];
            if (!wizard.pageMembers) return;
            for (const [pageIndexKey, names] of Object.entries(wizard.pageMembers)) {
                const visible = Number(pageIndexKey) === activeIndex;
                for (const childName of names) {
                    const child = content.getChild(childName);
                    if (child) child.visible = visible;
                }
            }
        };
        controller.on(fgui.Events.STATE_CHANGED, options.eventOwner, syncWizardPageVisibility);
        syncWizardPageVisibility();
        nextBtn?.onClick(options.eventOwner, () => {
            const steps = wizard.getSteps(content);
            const currentPos = steps.indexOf(controller.selectedIndex);
            const nextStep = currentPos >= 0 && currentPos + 1 < steps.length
                ? steps[currentPos + 1]
                : steps[steps.length - 1];
            controller.selectedIndex = nextStep;
        });
        prevBtn?.onClick(options.eventOwner, () => {
            const steps = wizard.getSteps(content);
            const currentPos = steps.indexOf(controller.selectedIndex);
            const prevStep = currentPos > 0 ? steps[currentPos - 1] : steps[0];
            controller.selectedIndex = prevStep;
        });
    }

    const lifecycle = bindModalDialogLifecycle(dialog, {
        eventOwner: options.eventOwner,
        getActiveDialog: options.getActiveDialog,
        setActiveDialog: options.setActiveDialog,
        onDispose: clearActivePopup,
    });
    const close = lifecycle.close;
    content.getChild(config.cancelChild || "n7").asButton.onClick(options.eventOwner, close);
    content.getChild(config.submitChild).asButton.onClick(options.eventOwner, () => void submit());
    options.setActiveDialog(dialog);
    dialog.show();
    dialog.centerOn(fgui.GRoot.inst, true);
    nameInput.requestFocus();
    options.setDebugAttribute("data-fairy-editor-component-template-dialog", `${config.templateKind}:open`);
    options.setStatus(`正在配置${kindLabel}模板。`);
}

function readResourceSlot(content: fgui.GComponent, childName: string): string {
    return content.getChild(childName)?.asCom?.getChild("title")?.asTextInput?.text.trim() || "";
}

function readButtonSlots(
    content: fgui.GComponent,
    upChild: string,
    downChild: string,
    overChild: string,
    selectedOverChild: string,
): ButtonStateResourceUrls {
    return {
        upImage: readResourceSlot(content, upChild),
        downImage: readResourceSlot(content, downChild),
        overImage: readResourceSlot(content, overChild),
        selectedOverImage: readResourceSlot(content, selectedOverChild),
    };
}

function collectPackageResourcesByKinds(
    workingProject: unknown,
    packageId: string,
    kinds: Array<"image" | "component">,
): Array<{ label: string; url: string }> {
    const project = workingProject as {
        packages?: Array<{
            id?: string;
            resources?: Array<{ id?: string; name?: string; kind?: string; path?: string }>;
        }>;
    } | null;
    const pkg = project?.packages?.find((candidate) => candidate.id === packageId);
    if (!pkg?.resources) return [];
    const allowed = new Set<string>(kinds);
    return pkg.resources
        .filter((resource) => resource.id && resource.kind && allowed.has(resource.kind))
        .map((resource) => ({
            label: `${resource.path && resource.path !== "/" ? resource.path : ""}${resource.name || resource.id} (${resource.kind})`,
            url: `ui://${packageId}${resource.id}`,
        }));
}

function getEmbeddedTextInput(content: fgui.GComponent, childName: string): fgui.GTextInput {
    return content.getChild(childName).asCom.getChild("title").asTextInput;
}

export function hideChildren(content: fgui.GComponent, childNames: string[]): void {
    for (const childName of childNames) {
        const child = content.getChild(childName);
        if (child) child.visible = false;
    }
}
