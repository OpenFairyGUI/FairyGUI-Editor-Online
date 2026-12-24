import { findResource } from "../commands/AuthoringTransactionSupport";
import {
    createTypedGearModel,
    displayNodeSupportsGearKind,
    getDisplayNodeGearEditorModel,
    getDisplayNodeRelationModel,
    readComponentProperties,
    rebindTypedGearController,
    type DisplayNodeRelationModel,
    type TypedGearModel,
} from "../commands/HighRiskAuthoringTransactions";
import type { EditorComponentSelector, EditorDisplayNodeSelector } from "../model/EditorCommand";
import type { ProjectSnapshotComponent, ProjectSnapshotDisplayNode } from "../model/ProjectSnapshot";
import {
    CONTAINER_CENTER_RELATION_TYPES,
    CONTAINER_SIZE_RELATION_TYPES,
    formatRelationSummaryZh,
    replaceRelationsForTarget,
    retargetRelationsRow,
    toggleRelationPercentState,
    toggleRelationTitleState,
    type ObjectPickCandidate,
    type ObjectPickRequest,
} from "../runtime/RelationTypeMapping";
import {
    bindDropdownPickerButton,
    createInspectorButton,
    disposeGObject,
    disposePopupMenu,
    setActionEnabled,
    setOverflowButtonTitle,
} from "./EditorFormControls";
import {
    configureChildObjectInput,
    type InlinePanelBuildResult,
} from "./InspectorInlineControls";
import {
    layoutRelationPropsItemRow,
    openNativeGearSettingsPopup,
    openNativeRelationTypePopup,
    type NativeInspectorPopupHandle,
    type NativeRelationTypePopupHandle,
} from "./InspectorInlinePopups";

const GEAR_KINDS = [
    "display", "display2", "xy", "size", "look", "color", "animation", "text", "icon", "fontSize",
] as const;

const GEAR_LABELS_ZH: Record<string, string> = {
    display: "显示控制",
    display2: "显示控制 2",
    xy: "位置控制",
    size: "大小控制",
    look: "外观控制",
    color: "颜色控制",
    animation: "动画控制",
    text: "文本控制",
    icon: "图标控制",
    fontSize: "字号控制",
};

export function buildInlineRelationPanel(options: {
    workingProject: unknown;
    selector: EditorDisplayNodeSelector;
    editable: boolean;
    lineWidth: number;
    eventOwner: object;
    pendingTargetIds?: readonly string[];
    onCommitRelations: (relations: DisplayNodeRelationModel["relations"]) => void;
    onPickObject?: (request: ObjectPickRequest) => void;
    onAddPendingTarget?: (targetId: string) => void;
    onRemovePendingTarget?: (targetId: string) => void;
    onReplacePendingTarget?: (previousTargetId: string, nextTargetId: string) => void;
    onOpenRelationDialog?: () => void;
}): InlinePanelBuildResult<undefined> | null {
    const {
        workingProject,
        selector,
        editable,
        lineWidth,
        eventOwner,
        pendingTargetIds = [],
        onCommitRelations,
        onPickObject,
        onAddPendingTarget,
        onRemovePendingTarget,
        onReplacePendingTarget,
    } = options;
    const model = getDisplayNodeRelationModel(workingProject, selector);
    if (!model) return null;

    const panel = fgui.UIPackage.createObject("Builder", "RelationPropsPanel").asCom;
    panel.name = "commandRelationPanel";
    panel.relations.clearAll();
    const list = panel.getChild("list").asList;
    list.removeChildrenToPool();
    const addBtn = panel.getChild("add").asButton;
    addBtn.relations.clearAll();
    const disposers: Array<() => void> = [];
    let activePopup: NativeRelationTypePopupHandle | null = null;
    let lastRelationPopupClosedAt = 0;

    const closePopups = (commit = false): void => {
        if (activePopup) {
            const current = activePopup;
            activePopup = null;
            current.close(commit);
        }
    };
    disposers.push(() => closePopups(false));

    const targetById = new Map(model.targets.map((target) => [target.id, target]));
    const grouped = new Map<string, Array<{ type: number; usePercent: boolean }>>();
    grouped.set("", []);
    for (const rel of model.relations) {
        const key = rel.targetNodeId || "";
        const existing = grouped.get(key) || [];
        existing.push({ type: rel.type, usePercent: rel.usePercent });
        grouped.set(key, existing);
    }
    for (const pendingId of pendingTargetIds) {
        if (!pendingId || pendingId === selector.displayNodeId || !targetById.has(pendingId) || grouped.has(pendingId)) {
            continue;
        }
        grouped.set(pendingId, []);
    }

    const toggleContainerPair = (pairTypes: readonly number[]): void => {
        if (!editable) return;
        closePopups(false);
        const containerRelations = model.relations.filter((rel) => !rel.targetNodeId);
        const hasAll = pairTypes.every((type) => containerRelations.some((rel) => rel.type === type));
        const nextContainer = hasAll
            ? containerRelations.filter((rel) => !pairTypes.includes(rel.type))
            : [
                ...containerRelations,
                ...pairTypes
                    .filter((type) => !containerRelations.some((rel) => rel.type === type))
                    .map((type) => ({ type, usePercent: false })),
            ];
        onCommitRelations(replaceRelationsForTarget(model.relations, "", nextContainer));
    };

    const removeTarget = (targetId: string): void => {
        if (!editable) return;
        closePopups(false);
        if (targetId) onRemovePendingTarget?.(targetId);
        const next = model.relations.filter((rel) => (rel.targetNodeId || "") !== targetId);
        if (next.length !== model.relations.length) onCommitRelations(next);
    };

    const openPopupForTarget = (
        targetId: string,
        anchor: fgui.GObject,
        initialItems: ReadonlyArray<{ type: number; usePercent: boolean }>,
        summaryTarget?: fgui.GButton | null,
    ): void => {
        if (!editable) return;
        if (Date.now() - lastRelationPopupClosedAt < 120) return;
        closePopups(false);
        const handle = openNativeRelationTypePopup({
            anchor,
            eventOwner,
            initialRelations: initialItems,
            onDraftChange: (draftItems) => {
                if (summaryTarget && !summaryTarget.isDisposed) {
                    setOverflowButtonTitle(summaryTarget, formatRelationSummaryZh(draftItems));
                }
            },
            onCommit: (nextItems) => {
                if (targetId && nextItems.length > 0) {
                    onRemovePendingTarget?.(targetId);
                } else if (targetId && nextItems.length === 0 && initialItems.length > 0) {
                    onRemovePendingTarget?.(targetId);
                } else if (targetId && nextItems.length === 0 && initialItems.length === 0) {
                    return;
                }
                onCommitRelations(replaceRelationsForTarget(model.relations, targetId, nextItems));
            },
            onClose: () => {
                if (activePopup === handle) activePopup = null;
                lastRelationPopupClosedAt = Date.now();
            },
        });
        activePopup = handle;
    };

    for (const [targetId, items] of grouped.entries()) {
        const isContainer = targetId === "";
        const row = list.addItemFromPool().asCom;
        row.name = `inlineRelationRow_${targetId || "container"}`;
        layoutRelationPropsItemRow(row, lineWidth);
        row.getController("c1").selectedIndex = isContainer ? 1 : 0;
        row.getController("valid").selectedIndex = items.length > 0 ? 1 : 0;

        if (!isContainer) {
            const targetControl = row.getChild("target")?.asCom;
            if (targetControl) {
                const targetInfo = targetById.get(targetId);
                disposers.push(configureChildObjectInput(targetControl, {
                    value: targetInfo
                        ? { id: targetInfo.id, name: targetInfo.name, kind: targetInfo.kind }
                        : { id: targetId, name: targetId, kind: "component" },
                    editable,
                    hideClear: true,
                    tooltips: editable
                        ? `目标元件：${targetInfo ? `${targetInfo.name} (${targetInfo.id})` : targetId}（点击从画布或显示列表切换目标）`
                        : `目标元件：${targetInfo ? `${targetInfo.name} (${targetInfo.id})` : targetId}`,
                    eventOwner,
                    onPick: onPickObject
                        ? () => {
                            closePopups(false);
                            const otherUsedTargets = [...grouped.keys()].filter((id) => Boolean(id) && id !== targetId);
                            onPickObject({
                                label: "切换关联目标元件",
                                initialNodeId: targetId,
                                excludeNodeId: selector.displayNodeId,
                                disallowedNodeIds: otherUsedTargets,
                                onConfirm: (pickedNodeId) => {
                                    if (pickedNodeId === targetId) return;
                                    if (items.length > 0) {
                                        onRemovePendingTarget?.(targetId);
                                        onCommitRelations(retargetRelationsRow(model.relations, targetId, pickedNodeId));
                                    } else {
                                        onReplacePendingTarget?.(targetId, pickedNodeId);
                                    }
                                },
                            });
                        }
                        : undefined,
                }));
            }
        } else {
            const sizeBtn = row.getChild("sizeRelation")?.asButton;
            const centerBtn = row.getChild("centerRelation")?.asButton;
            if (sizeBtn) {
                sizeBtn.tooltips = "设置宽高关联（宽→宽, 高→高）";
                setActionEnabled(sizeBtn, editable);
                const onSizeClick = () => toggleContainerPair(CONTAINER_SIZE_RELATION_TYPES);
                if (editable) {
                    sizeBtn.onClick(eventOwner, onSizeClick);
                    disposers.push(() => sizeBtn.offClick(eventOwner, onSizeClick));
                }
            }
            if (centerBtn) {
                centerBtn.tooltips = "设置居中关联（左右居中, 上下居中）";
                setActionEnabled(centerBtn, editable);
                const onCenterClick = () => toggleContainerPair(CONTAINER_CENTER_RELATION_TYPES);
                if (editable) {
                    centerBtn.onClick(eventOwner, onCenterClick);
                    disposers.push(() => centerBtn.offClick(eventOwner, onCenterClick));
                }
            }
        }

        const clearBtn = row.getChild("clear")?.asButton;
        if (clearBtn) {
            clearBtn.tooltips = isContainer ? "清除容器关联" : "移除对此元件的关联";
            const canClear = editable && (isContainer ? items.length > 0 : true);
            setActionEnabled(clearBtn, canClear);
            const onClearClick = () => removeTarget(targetId);
            if (canClear) {
                clearBtn.onClick(eventOwner, onClearClick);
                disposers.push(() => clearBtn.offClick(eventOwner, onClearClick));
            }
        }

        const relBtn = row.getChild("relations")?.asButton;
        if (relBtn) {
            const summary = formatRelationSummaryZh(items);
            setOverflowButtonTitle(relBtn, summary);
            setActionEnabled(relBtn, editable);
            if (editable) {
                const onOpenPopup = () => openPopupForTarget(targetId, relBtn, items, relBtn);
                relBtn.onClick(eventOwner, onOpenPopup);
                disposers.push(() => relBtn.offClick(eventOwner, onOpenPopup));
            }
        }
    }

    const rowHeight = Math.max(55, grouped.size * 55);
    list.setXY(0, 0);
    list.setSize(lineWidth, rowHeight);
    panel.setSize(lineWidth, rowHeight + 30);
    addBtn.setXY(10, rowHeight + 4);
    addBtn.tooltips = "点击进入对象选择模式，从画布或显示列表中点选关联目标元件";
    setActionEnabled(addBtn, editable);
    if (editable && onPickObject) {
        const onAddTarget = (): void => {
            closePopups(false);
            const usedTargets = [...grouped.keys()].filter(Boolean);
            onPickObject({
                label: "关联目标元件",
                excludeNodeId: selector.displayNodeId,
                disallowedNodeIds: usedTargets,
                onConfirm: (pickedNodeId) => {
                    onAddPendingTarget?.(pickedNodeId);
                },
            });
        };
        addBtn.onClick(eventOwner, onAddTarget);
        disposers.push(() => addBtn.offClick(eventOwner, onAddTarget));
    }

    return { panel, editor: undefined, disposers };
}

export function buildInlineComponentRelationPanel(options: {
    workingProject: unknown;
    selector: EditorComponentSelector;
    editable: boolean;
    lineWidth: number;
    eventOwner: object;
    pendingTargetIds?: readonly string[];
    onCommitRelations: (relations: DisplayNodeRelationModel["relations"]) => void;
    onPickObject?: (request: ObjectPickRequest) => void;
    onAddPendingTarget?: (targetId: string) => void;
    onRemovePendingTarget?: (targetId: string) => void;
    onReplacePendingTarget?: (previousTargetId: string, nextTargetId: string) => void;
}): InlinePanelBuildResult<undefined> | null {
    const {
        workingProject,
        selector,
        editable,
        lineWidth,
        eventOwner,
        pendingTargetIds = [],
        onCommitRelations,
        onPickObject,
        onAddPendingTarget,
        onRemovePendingTarget,
        onReplacePendingTarget,
    } = options;
    const resource = findResource(workingProject, {
        packageId: selector.packageId,
        resourceId: selector.componentResourceId,
    });
    const component = resource?.kind === "component" ? resource.component : null;
    if (!component) return null;

    const rawRelations = (component.relations || [])
        .filter((rel) => typeof rel.targetNodeId === "string" && rel.targetNodeId.length > 0)
        .map((rel) => ({
            targetNodeId: String(rel.targetNodeId),
            type: Number(rel.type),
            usePercent: Boolean(rel.usePercent),
        }));
    const targetById = new Map(
        (component.displayList || []).flatMap((node) => (
            node.id ? [[String(node.id), { id: String(node.id), name: String(node.name || node.id), kind: String(node.kind || "component") }]] : []
        )),
    );
    const grouped = new Map<string, Array<{ type: number; usePercent: boolean }>>();
    for (const rel of rawRelations) {
        if (!rel.targetNodeId) continue;
        const listForTarget = grouped.get(rel.targetNodeId) || [];
        listForTarget.push({ type: rel.type, usePercent: rel.usePercent });
        grouped.set(rel.targetNodeId, listForTarget);
    }
    for (const pendingId of pendingTargetIds) {
        if (!pendingId || !targetById.has(pendingId) || grouped.has(pendingId)) continue;
        grouped.set(pendingId, []);
    }

    const panel = fgui.UIPackage.createObject("Builder", "RelationPropsPanel").asCom;
    panel.name = "commandRelationPanel";
    panel.relations.clearAll();
    const list = panel.getChild("list").asList;
    list.removeChildrenToPool();
    const addBtn = panel.getChild("add").asButton;
    addBtn.relations.clearAll();
    const disposers: Array<() => void> = [];
    let activePopup: NativeInspectorPopupHandle | null = null;
    let activeMenu: fgui.PopupMenu | null = null;
    let lastRelationPopupClosedAt = 0;

    const closePopups = (commit = false): void => {
        if (activePopup) {
            const current = activePopup;
            activePopup = null;
            current.close(commit);
        }
        disposePopupMenu(activeMenu);
        activeMenu = null;
    };
    disposers.push(() => closePopups(false));

    const removeTarget = (targetId: string): void => {
        if (!editable) return;
        closePopups(false);
        onRemovePendingTarget?.(targetId);
        const next = rawRelations.filter((rel) => rel.targetNodeId !== targetId);
        if (next.length !== rawRelations.length) onCommitRelations(next);
    };

    const openPopupForTarget = (
        targetId: string,
        anchor: fgui.GObject,
        initialItems: ReadonlyArray<{ type: number; usePercent: boolean }>,
        summaryTarget?: fgui.GButton | null,
    ): void => {
        if (!editable) return;
        if (Date.now() - lastRelationPopupClosedAt < 120) return;
        closePopups(false);
        const handle = openNativeRelationTypePopup({
            anchor,
            eventOwner,
            initialRelations: initialItems,
            componentRoot: true,
            onDraftChange: (draftItems) => {
                if (summaryTarget && !summaryTarget.isDisposed) {
                    setOverflowButtonTitle(summaryTarget, formatRelationSummaryZh(draftItems));
                }
            },
            onCommit: (nextItems) => {
                if (nextItems.length > 0 || initialItems.length > 0) {
                    onRemovePendingTarget?.(targetId);
                } else {
                    return;
                }
                onCommitRelations(replaceRelationsForTarget(rawRelations, targetId, nextItems));
            },
            onClose: () => {
                if (activePopup === handle) activePopup = null;
                lastRelationPopupClosedAt = Date.now();
            },
        });
        activePopup = handle;
    };

    for (const [targetId, items] of grouped.entries()) {
        const row = list.addItemFromPool().asCom;
        row.name = `inlineComponentRelationRow_${targetId}`;
        layoutRelationPropsItemRow(row, lineWidth);
        row.getController("c1").selectedIndex = 0;
        row.getController("valid").selectedIndex = items.length > 0 ? 1 : 0;
        const targetControl = row.getChild("target")?.asCom;
        if (targetControl) {
            const targetInfo = targetById.get(targetId);
            disposers.push(configureChildObjectInput(targetControl, {
                value: targetInfo
                    ? { id: targetInfo.id, name: targetInfo.name, kind: targetInfo.kind }
                    : { id: targetId, name: targetId, kind: "component" },
                editable,
                hideClear: true,
                tooltips: editable
                    ? `目标子元件：${targetInfo ? `${targetInfo.name} (${targetInfo.id})` : targetId}（点击切换目标）`
                    : `目标子元件：${targetInfo ? `${targetInfo.name} (${targetInfo.id})` : targetId}`,
                eventOwner,
                onPick: () => {
                    closePopups(false);
                    const otherUsedTargets = [...grouped.keys()].filter((id) => id !== targetId);
                    if (onPickObject) {
                        onPickObject({
                            label: "切换组件关联目标子元件",
                            initialNodeId: targetId,
                            disallowedNodeIds: otherUsedTargets,
                            onConfirm: (pickedNodeId) => {
                                if (!pickedNodeId || pickedNodeId === targetId) return;
                                if (items.length > 0) {
                                    onRemovePendingTarget?.(targetId);
                                    onCommitRelations(retargetRelationsRow(rawRelations, targetId, pickedNodeId));
                                } else {
                                    onReplacePendingTarget?.(targetId, pickedNodeId);
                                }
                            },
                        });
                        return;
                    }
                    const available = [...targetById.values()].filter((candidate) => !otherUsedTargets.includes(candidate.id) && candidate.id !== targetId);
                    if (available.length === 0) return;
                    const menu = new fgui.PopupMenu();
                    activeMenu = menu;
                    for (const candidate of available) {
                        menu.addItem(`${candidate.name} (${candidate.id})`, () => {
                            if (items.length > 0) {
                                onRemovePendingTarget?.(targetId);
                                onCommitRelations(retargetRelationsRow(rawRelations, targetId, candidate.id));
                            } else {
                                onReplacePendingTarget?.(targetId, candidate.id);
                            }
                        });
                    }
                    menu.show(targetControl);
                },
            }));
        }
        const clearBtn = row.getChild("clear")?.asButton;
        if (clearBtn) {
            clearBtn.tooltips = "移除对此子元件的关联";
            setActionEnabled(clearBtn, editable);
            if (editable) {
                const onClearClick = () => removeTarget(targetId);
                clearBtn.onClick(eventOwner, onClearClick);
                disposers.push(() => clearBtn.offClick(eventOwner, onClearClick));
            }
        }
        const relBtn = row.getChild("relations")?.asButton;
        if (relBtn) {
            setOverflowButtonTitle(relBtn, formatRelationSummaryZh(items));
            setActionEnabled(relBtn, editable);
            if (editable) {
                const onOpenPopup = () => openPopupForTarget(targetId, relBtn, items, relBtn);
                relBtn.onClick(eventOwner, onOpenPopup);
                disposers.push(() => relBtn.offClick(eventOwner, onOpenPopup));
            }
        }
    }

    const rowHeight = grouped.size * 55;
    list.setXY(0, 0);
    list.setSize(lineWidth, rowHeight);
    panel.setSize(lineWidth, rowHeight + 30);
    addBtn.setXY(10, rowHeight + 4);
    const hasUnusedChildren = [...targetById.keys()].some((id) => !grouped.has(id));
    addBtn.tooltips = hasUnusedChildren
        ? "添加组件根级关联（关联到当前组件的子元件）"
        : "当前组件没有可新增关联的子元件";
    setActionEnabled(addBtn, editable && hasUnusedChildren);
    if (editable && hasUnusedChildren) {
        const onAddTarget = (): void => {
            closePopups(false);
            const usedTargets = [...grouped.keys()];
            if (onPickObject && onAddPendingTarget) {
                onPickObject({
                    label: "组件根级关联目标子元件",
                    disallowedNodeIds: usedTargets,
                    onConfirm: (pickedNodeId) => {
                        if (pickedNodeId) onAddPendingTarget(pickedNodeId);
                    },
                });
                return;
            }
            const available = [...targetById.values()].filter((candidate) => !usedTargets.includes(candidate.id));
            if (available.length === 0) return;
            const menu = new fgui.PopupMenu();
            activeMenu = menu;
            for (const candidate of available) {
                menu.addItem(`${candidate.name} (${candidate.id})`, () => {
                    if (onAddPendingTarget) {
                        onAddPendingTarget(candidate.id);
                    } else {
                        openPopupForTarget(candidate.id, addBtn, []);
                    }
                });
            }
            menu.show(addBtn);
        };
        addBtn.onClick(eventOwner, onAddTarget);
        disposers.push(() => addBtn.offClick(eventOwner, onAddTarget));
    }
    return { panel, editor: undefined, disposers };
}

export function buildInlineGearPanel(options: {
    workingProject: unknown;
    selector: EditorDisplayNodeSelector;
    editable: boolean;
    lineWidth: number;
    eventOwner: object;
    onCommitGears: (gears: TypedGearModel[]) => void;
    onOpenGearDialog: () => void;
}): InlinePanelBuildResult<undefined> | null {
    const { workingProject, selector, editable, lineWidth, eventOwner, onCommitGears, onOpenGearDialog } = options;
    const model = getDisplayNodeGearEditorModel(workingProject, selector);
    if (!model) return null;

    const panel = fgui.UIPackage.createObject("Builder", "GearPropsPanel").asCom;
    panel.name = "commandGearPanel";
    panel.relations.clearAll();
    const list = panel.getChild("list").asList;
    list.removeChildrenToPool();
    const addBtn = panel.getChild("add").asButton;
    addBtn.relations.clearAll();
    const disposers: Array<() => void> = [];

    const controllerOptions = model.controllers.map((ctrl) => ({ label: ctrl.name, value: ctrl.name }));
    const controllerByName = new Map(model.controllers.map((ctrl) => [ctrl.name, ctrl]));

    for (const [index, gear] of model.gears.entries()) {
        const displayGear = gear.kind === "display" || gear.kind === "display2";
        const row = list.addItemFromPool(displayGear ? "ui://Builder/GearPropsItem2" : "ui://Builder/GearPropsItem").asCom;
        row.setSize(lineWidth, 30);
        if (displayGear) {
            row.getController("second").selectedIndex = gear.kind === "display2" ? 1 : 0;
        } else {
            row.getController("gearType").selectedPage = String(gear.kind || "display");
        }
        const icon = row.getChild("image")?.asLoader;
        if (icon) {
            icon.fill = fgui.LoaderFillType.Scale;
            icon.shrinkOnly = true;
            icon.tooltips = GEAR_LABELS_ZH[String(gear.kind || "")] || String(gear.kind || "");
        }

        const ctrlControl = row.getChild("controller");
        ctrlControl.asLabel.title = String(gear.controllerName || "");
        ctrlControl.touchable = editable && controllerOptions.length > 0;
        ctrlControl.grayed = !ctrlControl.touchable;
        if (ctrlControl.touchable) {
            disposers.push(bindDropdownPickerButton(ctrlControl, {
                eventOwner,
                getOptions: () => controllerOptions,
                getValue: () => String(gear.controllerName || ""),
                onSelect: (nextCtrl) => {
                    if (nextCtrl === gear.controllerName) return;
                    const nextGears = structuredClone(model.gears);
                    if (!nextCtrl) {
                        nextGears.splice(index, 1);
                        onCommitGears(nextGears);
                        return;
                    }
                    const targetController = controllerByName.get(nextCtrl);
                    if (!targetController || targetController.pages.length === 0) return;
                    nextGears[index] = rebindTypedGearController(nextGears[index], targetController);
                    onCommitGears(nextGears);
                },
                emptyLabel: "(无 · 移除)",
                tooltips: "切换齿轮绑定的控制器，选择(无)可移除此齿轮",
            }));
        }

        if (displayGear) {
            const boundController = controllerByName.get(String(gear.controllerName || ""));
            const selectedIds = new Set(gear.visibleOnPageIds || []);
            const pagesHost = row.getChild("pages");
            if (pagesHost) {
                const selectedLabels = (boundController?.pages || [])
                    .map((page, pageIndex) => ({
                        id: page.id,
                        label: `${pageIndex}:${page.name || page.id}`,
                    }))
                    .filter((entry) => selectedIds.has(entry.id))
                    .map((entry) => entry.label);
                pagesHost.asLabel.title = selectedLabels.length > 0 ? selectedLabels.join(",") : "(无)";
                pagesHost.touchable = editable && Boolean(boundController?.pages.length);
                pagesHost.grayed = !pagesHost.touchable;
                pagesHost.tooltips = selectedLabels.length > 0
                    ? `可见页面：${selectedLabels.join(", ")}`
                    : "点击选择在哪些页面显示";
                let pagesMenu: fgui.PopupMenu | null = null;
                if (pagesHost.touchable && boundController) {
                    const onPagesClick = (event?: Laya.Event): void => {
                        event?.stopPropagation?.();
                        disposePopupMenu(pagesMenu);
                        const menu = new fgui.PopupMenu();
                        pagesMenu = menu;
                        const commitPageIds = (nextIds: string[]): void => {
                            const nextGears = structuredClone(model.gears);
                            nextGears[index].visibleOnPageIds = nextIds;
                            onCommitGears(nextGears);
                        };
                        for (const [pageIndex, page] of boundController.pages.entries()) {
                            const item = menu.addItem(`${pageIndex}:${page.name || page.id}`, () => {
                                const updated = new Set(gear.visibleOnPageIds || []);
                                if (updated.has(page.id)) updated.delete(page.id);
                                else updated.add(page.id);
                                const ordered = boundController.pages
                                    .map((candidate) => candidate.id)
                                    .filter((id) => updated.has(id));
                                commitPageIds(ordered);
                            });
                            item.name = `gearDisplayPage_${page.id}`;
                            menu.setItemCheckable(item.name, true);
                            menu.setItemChecked(item.name, selectedIds.has(page.id));
                        }
                        menu.addSeperator();
                        menu.addItem("全选", () => commitPageIds(boundController.pages.map((page) => page.id)));
                        menu.addItem("反选", () => commitPageIds(
                            boundController.pages.map((page) => page.id).filter((id) => !selectedIds.has(id)),
                        ));
                        menu.addItem("全不选", () => commitPageIds([]));
                        menu.show(pagesHost);
                    };
                    pagesHost.onClick(eventOwner, onPagesClick);
                    disposers.push(() => {
                        pagesHost.offClick(eventOwner, onPagesClick);
                        disposePopupMenu(pagesMenu);
                        pagesMenu = null;
                    });
                }
            }
            if (gear.kind === "display2") {
                const condBtn = row.getChild("cond")?.asButton;
                if (condBtn) {
                    condBtn.selected = gear.condition === "1";
                    condBtn.tooltips = condBtn.selected ? "条件：或 (OR)" : "条件：与 (AND)";
                    setActionEnabled(condBtn, editable);
                    const onCond = () => {
                        const nextGears = structuredClone(model.gears);
                        nextGears[index].condition = condBtn.selected ? "1" : "0";
                        onCommitGears(nextGears);
                    };
                    if (editable) {
                        condBtn.on(fgui.Events.STATE_CHANGED, eventOwner, onCond);
                        disposers.push(() => condBtn.off(fgui.Events.STATE_CHANGED, eventOwner, onCond));
                    }
                }
            }
        } else {
            const tweenBtn = row.getChild("tween")?.asButton;
            if (tweenBtn) {
                tweenBtn.selected = Boolean(gear.tween);
                setActionEnabled(tweenBtn, editable);
                const onTween = () => {
                    const nextGears = structuredClone(model.gears);
                    nextGears[index].tween = tweenBtn.selected;
                    onCommitGears(nextGears);
                };
                if (editable) {
                    tweenBtn.on(fgui.Events.STATE_CHANGED, eventOwner, onTween);
                    disposers.push(() => tweenBtn.off(fgui.Events.STATE_CHANGED, eventOwner, onTween));
                }
            }
            const settingsBtn = row.getChild("gearSettings")?.asButton;
            if (settingsBtn) {
                settingsBtn.tooltips = "缓动参数设置（持续时间、延迟与缓动函数）";
                setActionEnabled(settingsBtn, editable);
                if (editable) {
                    let activeGearSettingsPopup: NativeInspectorPopupHandle | null = null;
                    let lastGearSettingsClosedAt = 0;
                    const onGearSettingsClick = (): void => {
                        if (Date.now() - lastGearSettingsClosedAt < 120) return;
                        if (activeGearSettingsPopup) {
                            const existing = activeGearSettingsPopup;
                            activeGearSettingsPopup = null;
                            existing.close(false);
                        }
                        const handle = openNativeGearSettingsPopup({
                            anchor: settingsBtn,
                            eventOwner,
                            initial: {
                                tweenDuration: Number(gear.tweenDuration ?? 0.3),
                                tweenDelay: Number(gear.tweenDelay ?? 0),
                                easeType: Number(gear.easeType ?? 5),
                            },
                            onOpenCustomCurve: onOpenGearDialog,
                            onCommit: (next) => {
                                const nextGears = structuredClone(model.gears);
                                nextGears[index].tweenDuration = next.tweenDuration;
                                nextGears[index].tweenDelay = next.tweenDelay;
                                nextGears[index].easeType = next.easeType;
                                onCommitGears(nextGears);
                            },
                            onClose: () => {
                                if (activeGearSettingsPopup === handle) activeGearSettingsPopup = null;
                                lastGearSettingsClosedAt = Date.now();
                            },
                        });
                        activeGearSettingsPopup = handle;
                    };
                    settingsBtn.onClick(eventOwner, onGearSettingsClick);
                    disposers.push(() => {
                        settingsBtn.offClick(eventOwner, onGearSettingsClick);
                        if (activeGearSettingsPopup) {
                            const existing = activeGearSettingsPopup;
                            activeGearSettingsPopup = null;
                            existing.close(false);
                        }
                    });
                }
            }
            const percentBtn = row.getChild("positionsInPercent")?.asButton;
            if (percentBtn) {
                percentBtn.selected = Boolean(gear.positionsInPercent);
                setActionEnabled(percentBtn, editable);
                const onPercent = () => {
                    const nextGears = structuredClone(model.gears);
                    nextGears[index].positionsInPercent = percentBtn.selected;
                    onCommitGears(nextGears);
                };
                if (editable) {
                    percentBtn.on(fgui.Events.STATE_CHANGED, eventOwner, onPercent);
                    disposers.push(() => percentBtn.off(fgui.Events.STATE_CHANGED, eventOwner, onPercent));
                }
            }
        }

        const deleteBtn = row.getChild("delete")?.asButton;
        if (deleteBtn) {
            deleteBtn.tooltips = "删除此齿轮";
            setActionEnabled(deleteBtn, editable);
            const onDelete = () => {
                const nextGears = structuredClone(model.gears);
                nextGears.splice(index, 1);
                onCommitGears(nextGears);
            };
            if (editable) {
                deleteBtn.onClick(eventOwner, onDelete);
                disposers.push(() => deleteBtn.offClick(eventOwner, onDelete));
            }
        }
    }

    const rowHeight = model.gears.length * 30;
    list.setXY(0, 0);
    list.setSize(lineWidth, rowHeight);
    panel.setSize(lineWidth, rowHeight + 30);

    let addMenu: fgui.PopupMenu | null = null;
    addBtn.setXY(10, rowHeight + 4);
    const usedKinds = new Set(model.gears.map((gear) => String(gear.kind || "")));
    const availableKinds = GEAR_KINDS.filter((kind) => (
        !usedKinds.has(kind) && displayNodeSupportsGearKind(model.nodeKind, kind, model.extensionType)
    ));
    const canAdd = editable && model.controllers.length > 0 && availableKinds.length > 0;
    setActionEnabled(addBtn, editable && model.controllers.length > 0);
    addBtn.tooltips = model.controllers.length === 0
        ? "当前组件没有控制器，请先在画布上方创建控制器。"
        : "添加或编辑齿轮控制";
    if (editable && model.controllers.length > 0) {
        const onAddClick = () => {
            if (!canAdd) {
                onOpenGearDialog();
                return;
            }
            disposePopupMenu(addMenu);
            const menu = new fgui.PopupMenu();
            addMenu = menu;
            for (const kind of availableKinds) {
                menu.addItem(GEAR_LABELS_ZH[kind] || kind, () => {
                    const created = createTypedGearModel(workingProject, selector, kind, model.controllers[0].name);
                    if (created.ok) {
                        onCommitGears([...structuredClone(model.gears), created.gear]);
                    }
                });
            }
            menu.addSeperator();
            menu.addItem("打开完整齿轮编辑器…", onOpenGearDialog);
            menu.show(addBtn);
        };
        addBtn.onClick(eventOwner, onAddClick);
        disposers.push(() => {
            addBtn.offClick(eventOwner, onAddClick);
            disposePopupMenu(addMenu);
            addMenu = null;
        });
    }

    return { panel, editor: undefined, disposers };
}
