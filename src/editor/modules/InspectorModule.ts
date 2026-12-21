import {
    InspectorController,
    type InspectorPanelAction,
} from "../ui/InspectorController";
import { createCommonDisplayNodePropsCommands } from "../commands/DisplayNodePropsLogic";
import {
    prepareSetComponentProperties,
    prepareSetComponentRelations,
    prepareUpdateDisplayNodeGears,
    prepareUpdateDisplayNodeRelations,
    type DisplayNodeRelationModel,
    type TypedGearModel,
} from "../commands/HighRiskAuthoringTransactions";
import type { ComponentEditableProperties } from "../model/EditorCommand";
import type { ObjectPickRequest } from "../runtime/RelationTypeMapping";
import type { EditorModule } from "../workbench/EditorWorkbench";
import type { FairyGuiEditorWorkbenchHost } from "../workbench/EditorShellModuleHost";
import { DOCUMENT_AUTHORING_SERVICE, EditorDocumentAuthoring } from "./DocumentAuthoringModule";
import { EditorProjectExplorer, PROJECT_EXPLORER_SERVICE } from "./ProjectExplorerModule";
import { EditorProjectSession, PROJECT_SESSION_SERVICE } from "./ProjectSessionModule";
import { EditorShellChrome, SHELL_CHROME_SERVICE } from "./ShellChromeModule";

export const INSPECTOR_SERVICE = "fairygui.inspector";

export class EditorInspector extends InspectorController {
    private actionHandler: ((action: InspectorPanelAction) => void) | null = null;
    private objectPickHandler: ((request: ObjectPickRequest) => void) | null = null;
    private readonly pendingRelationTargets = new Map<string, string[]>();
    private componentCustomPropertiesEditable = false;

    constructor(
        private readonly chrome: EditorShellChrome,
        private readonly session: EditorProjectSession,
        private readonly document: EditorDocumentAuthoring,
        private readonly explorer: EditorProjectExplorer,
    ) {
        super(
            chrome.panels.inspector.getChild("list").asList,
            (action) => this.handleAction(action),
            (name, value) => chrome.setDebugAttribute(name, value),
        );
    }

    renderCurrent(componentCustomPropertiesEditable: boolean): void {
        this.componentCustomPropertiesEditable = componentCustomPropertiesEditable;
        const snapshot = this.session.snapshot;
        if (!snapshot) return;
        const selection = this.explorer.library.getInspectorSelection();
        if (selection?.kind === "resource") {
            this.renderResource(
                this.explorer.findResource(selection.packageId, selection.resourceId),
                this.session.commandAdapter.getSessionState().liveSession,
            );
            return;
        }
        if (selection?.kind === "folder") {
            const folder = snapshot.packages.find((pkg) => pkg.id === selection.packageId)?.folders?.find(
                (candidate) => candidate.branch === selection.branch && candidate.path === selection.path,
            ) || null;
            this.renderResourceFolder(folder, this.session.commandAdapter.getSessionState().liveSession);
            return;
        }
        const selectedPackage = this.document.getSelectedPackage();
        const selectedComponent = this.document.getSelectedComponent();
        const selectedNode = this.document.getSelectedNode();
        const pendingKey = selectedPackage && selectedComponent
            ? this.getPendingRelationKey(
                selectedPackage.id,
                selectedComponent.id,
                selectedNode ? selectedNode.id : "__component__",
            )
            : "";
        this.renderSnapshot({
            snapshot,
            workingProject: this.session.liveSessionBridge.getWorkingProject(),
            selectedPackage,
            selectedComponent,
            selectedNode,
            selectedNodes: this.document.getSelectedNodes(),
            commandSession: this.session.commandAdapter.getSessionState(),
            componentCustomPropertiesEditable,
            componentExtensions: this.session.liveSessionBridge.getComponentExtensions(),
            pendingRelationTargetIds: pendingKey ? (this.pendingRelationTargets.get(pendingKey) || []) : [],
            onCommitComponent: (size, properties) => {
                void this.applyInlineComponentProperties(size, properties);
            },
            onCommitComponentRelations: (relations) => {
                void this.applyInlineComponentRelations(relations);
            },
            onCommitRelations: (relations) => {
                void this.applyInlineRelations(relations);
            },
            onCommitGears: (gears) => {
                void this.applyInlineGears(gears);
            },
            onPickObject: this.objectPickHandler ? (request) => this.objectPickHandler?.(request) : undefined,
            onAddPendingRelationTarget: pendingKey
                ? (targetId) => this.addPendingRelationTarget(pendingKey, targetId)
                : undefined,
            onRemovePendingRelationTarget: pendingKey
                ? (targetId) => this.removePendingRelationTarget(pendingKey, targetId, true)
                : undefined,
            onReplacePendingRelationTarget: pendingKey
                ? (previousTargetId, nextTargetId) => this.replacePendingRelationTarget(pendingKey, previousTargetId, nextTargetId)
                : undefined,
        });
    }

    bindActions(handler: (action: InspectorPanelAction) => void): () => void {
        if (this.actionHandler) throw new Error("Inspector actions are already bound.");
        this.actionHandler = handler;
        return () => {
            if (this.actionHandler === handler) this.actionHandler = null;
        };
    }

    bindObjectPick(handler: (request: ObjectPickRequest) => void): () => void {
        if (this.objectPickHandler) throw new Error("Inspector object pick handler is already bound.");
        this.objectPickHandler = handler;
        return () => {
            if (this.objectPickHandler === handler) this.objectPickHandler = null;
        };
    }

    clearPendingRelationTargets(): void {
        this.pendingRelationTargets.clear();
    }

    dispose(): void {
        this.actionHandler = null;
        this.objectPickHandler = null;
        this.pendingRelationTargets.clear();
        this.clear();
    }

    private getPendingRelationKey(packageId: string, componentId: string, nodeId: string): string {
        return `${packageId}/${componentId}/${nodeId}`;
    }

    private addPendingRelationTarget(key: string, targetId: string): void {
        if (!targetId) return;
        const current = this.pendingRelationTargets.get(key) || [];
        if (!current.includes(targetId)) {
            this.pendingRelationTargets.set(key, [...current, targetId]);
        }
        this.renderCurrent(this.componentCustomPropertiesEditable);
    }

    private removePendingRelationTarget(key: string, targetId: string, reRender: boolean): void {
        const current = this.pendingRelationTargets.get(key);
        if (!current || !current.includes(targetId)) return;
        const next = current.filter((id) => id !== targetId);
        if (next.length > 0) this.pendingRelationTargets.set(key, next);
        else this.pendingRelationTargets.delete(key);
        if (reRender) this.renderCurrent(this.componentCustomPropertiesEditable);
    }

    private replacePendingRelationTarget(key: string, previousTargetId: string, nextTargetId: string): void {
        if (!nextTargetId || previousTargetId === nextTargetId) return;
        const current = this.pendingRelationTargets.get(key) || [];
        const next = current.map((id) => (id === previousTargetId ? nextTargetId : id));
        if (!next.includes(nextTargetId)) next.push(nextTargetId);
        this.pendingRelationTargets.set(key, [...new Set(next)]);
        this.renderCurrent(this.componentCustomPropertiesEditable);
    }

    private handleAction(action: InspectorPanelAction): void {
        if (action === "command:apply") {
            void (this.document.nodeIds.length > 1
                ? this.applyMultiSelectionCommand()
                : this.applyInspectorCommand());
            return;
        }
        this.actionHandler?.(action);
    }

    private async applyMultiSelectionCommand(): Promise<void> {
        const selectedPackage = this.document.getSelectedPackage();
        const selectedComponent = this.document.getSelectedComponent();
        const selectedIds = this.document.nodeIds;
        if (!selectedPackage || !selectedComponent || selectedIds.length < 2) {
            this.chrome.setStatus("Multi-selection command skipped: select at least two display nodes.");
            return;
        }
        const readResult = this.readMultiSelectionValues();
        if (!readResult.ok) {
            this.chrome.setStatus(readResult.message);
            return;
        }
        await this.session.runExclusive(async () => {
            if (!this.sameSelection(selectedIds, this.document.nodeIds)) {
                this.chrome.setStatus("Multi-selection command cancelled because the selection changed.");
                return false;
            }
            const selectedNodes = this.document.getSelectedNodes();
            if (selectedNodes.length !== selectedIds.length) return false;
            const { commands, changedFields } = createCommonDisplayNodePropsCommands(
                selectedPackage.id,
                selectedComponent.id,
                selectedNodes,
                readResult.values,
            );
            if (commands.length === 0) {
                this.chrome.setStatus("Multi-selection common properties are unchanged.");
                this.chrome.setDebugAttribute("data-fairy-editor-multi-inspector", "unchanged");
                return true;
            }
            const applied = await this.applyCommands(
                commands,
                `multi-selection common properties (${commands.length} nodes)`,
            );
            if (applied) {
                this.chrome.setDebugAttribute(
                    "data-fairy-editor-multi-inspector",
                    `${commands.length}:${changedFields.join(",")}`,
                );
                this.chrome.setDebugAttribute("data-fairy-editor-multi-inspector-selection", selectedIds.join(","));
            }
            return applied;
        });
    }

    private async applyInspectorCommand(): Promise<void> {
        const selectedPackage = this.document.getSelectedPackage();
        const selectedComponent = this.document.getSelectedComponent();
        const selectedNode = this.document.getSelectedNode();
        if (!selectedPackage || !selectedComponent || !selectedNode) {
            this.chrome.setStatus("Command skipped: no display node selected.");
            return;
        }
        const command = this.createDisplayNodeCommand(selectedPackage, selectedComponent, selectedNode);
        if (Object.keys(command.props).length === 0) return;
        await this.session.runExclusive(() => this.applyCommands([command], "已更新元件属性"));
    }

    private async applyCommands(
        commands: Parameters<EditorProjectSession["applyDisplayNodePropsNow"]>[0],
        summary: string,
    ): Promise<boolean> {
        try {
            const { result } = await this.session.applyDisplayNodePropsNow(commands, summary);
            if (result.ok) {
                this.chrome.setStatus(`${summary}.`);
                return true;
            }
            this.document.refreshPreview();
            this.renderCurrent(this.componentCustomPropertiesEditable);
            this.chrome.setStatus(`Command failed: ${result.error?.code || "unknown_error"}.`);
            return false;
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            this.document.refreshPreview();
            this.renderCurrent(this.componentCustomPropertiesEditable);
            this.chrome.setStatus(`Command failed: ${message}`, "error");
            console.error("[Editor Session] inspector command apply failed", error);
            return false;
        }
    }

    private async applyInlineComponentProperties(
        size: { width: number; height: number },
        properties: ComponentEditableProperties,
    ): Promise<void> {
        const selectedPackage = this.document.getSelectedPackage();
        const selectedComponent = this.document.getSelectedComponent();
        if (!selectedPackage || !selectedComponent) return;
        const targetPackageId = selectedPackage.id;
        const targetComponentId = selectedComponent.id;
        const identity = this.session.liveSessionBridge.captureSessionIdentity();
        await this.session.runExclusive(async () => {
            if (
                this.document.getSelectedPackage()?.id !== targetPackageId
                || this.document.getSelectedComponent()?.id !== targetComponentId
            ) {
                return false;
            }
            const preparation = prepareSetComponentProperties(
                this.session.liveSessionBridge.getWorkingProject(),
                { packageId: targetPackageId, componentResourceId: targetComponentId },
                size,
                properties,
            );
            if (preparation.ok === false) {
                if (preparation.code === "component_properties_unchanged") return true;
                this.renderCurrent(this.componentCustomPropertiesEditable);
                this.chrome.setStatus(`组件属性修改未生效：${preparation.message}`, "warning");
                return false;
            }
            const outcome = await this.session.applyPreparationNow(preparation, identity);
            if (outcome.ok) {
                this.chrome.setStatus("已更新组件属性。");
                return true;
            }
            this.document.refreshPreview();
            this.renderCurrent(this.componentCustomPropertiesEditable);
            this.chrome.setStatus(`组件属性更新失败：${outcome.kind}`, "error");
            return false;
        });
    }

    private async applyInlineComponentRelations(relations: DisplayNodeRelationModel["relations"]): Promise<void> {
        const selectedPackage = this.document.getSelectedPackage();
        const selectedComponent = this.document.getSelectedComponent();
        if (!selectedPackage || !selectedComponent) return;
        const targetPackageId = selectedPackage.id;
        const targetComponentId = selectedComponent.id;
        const identity = this.session.liveSessionBridge.captureSessionIdentity();
        await this.session.runExclusive(async () => {
            if (
                this.document.getSelectedPackage()?.id !== targetPackageId
                || this.document.getSelectedComponent()?.id !== targetComponentId
            ) {
                return false;
            }
            const preparation = prepareSetComponentRelations(
                this.session.liveSessionBridge.getWorkingProject(),
                { packageId: targetPackageId, componentResourceId: targetComponentId },
                relations,
            );
            if (preparation.ok === false) {
                if (preparation.code === "component_relations_unchanged") return true;
                this.renderCurrent(this.componentCustomPropertiesEditable);
                this.chrome.setStatus(`组件关联设置未生效：${preparation.message}`, "warning");
                return false;
            }
            const outcome = await this.session.applyPreparationNow(preparation, identity);
            if (outcome.ok) {
                this.chrome.setStatus("已更新组件根级关联。");
                return true;
            }
            this.document.refreshPreview();
            this.renderCurrent(this.componentCustomPropertiesEditable);
            this.chrome.setStatus(`组件关联更新失败：${outcome.kind}`, "error");
            return false;
        });
    }

    private async applyInlineRelations(relations: DisplayNodeRelationModel["relations"]): Promise<void> {
        const selectedPackage = this.document.getSelectedPackage();
        const selectedComponent = this.document.getSelectedComponent();
        const selectedNode = this.document.getSelectedNode();
        if (!selectedPackage || !selectedComponent || !selectedNode) return;
        const selector = {
            packageId: selectedPackage.id,
            componentResourceId: selectedComponent.id,
            displayNodeId: selectedNode.id,
        };
        const identity = this.session.liveSessionBridge.captureSessionIdentity();
        await this.session.runExclusive(async () => {
            if (
                this.document.getSelectedPackage()?.id !== selector.packageId
                || this.document.getSelectedComponent()?.id !== selector.componentResourceId
                || this.document.getSelectedNode()?.id !== selector.displayNodeId
            ) {
                return false;
            }
            const preparation = prepareUpdateDisplayNodeRelations(
                this.session.liveSessionBridge.getWorkingProject(),
                selector,
                relations,
            );
            if (preparation.ok === false) {
                if (preparation.code === "relations_unchanged") return true;
                this.renderCurrent(this.componentCustomPropertiesEditable);
                this.chrome.setStatus(`关联设置未生效：${preparation.message}`, "warning");
                return false;
            }
            const outcome = await this.session.applyPreparationNow(preparation, identity);
            if (outcome.ok) {
                const pendingKey = this.getPendingRelationKey(
                    selector.packageId,
                    selector.componentResourceId,
                    selector.displayNodeId,
                );
                for (const rel of relations) {
                    if (rel.targetNodeId) this.removePendingRelationTarget(pendingKey, rel.targetNodeId, false);
                }
                this.chrome.setStatus("已更新关联设置。");
                return true;
            }
            this.document.refreshPreview();
            this.renderCurrent(this.componentCustomPropertiesEditable);
            this.chrome.setStatus(`关联设置更新失败：${outcome.kind}`, "error");
            return false;
        });
    }

    private async applyInlineGears(gears: TypedGearModel[]): Promise<void> {
        const selectedPackage = this.document.getSelectedPackage();
        const selectedComponent = this.document.getSelectedComponent();
        const selectedNode = this.document.getSelectedNode();
        if (!selectedPackage || !selectedComponent || !selectedNode) return;
        const selector = {
            packageId: selectedPackage.id,
            componentResourceId: selectedComponent.id,
            displayNodeId: selectedNode.id,
        };
        const identity = this.session.liveSessionBridge.captureSessionIdentity();
        await this.session.runExclusive(async () => {
            if (
                this.document.getSelectedPackage()?.id !== selector.packageId
                || this.document.getSelectedComponent()?.id !== selector.componentResourceId
                || this.document.getSelectedNode()?.id !== selector.displayNodeId
            ) {
                return false;
            }
            const preparation = prepareUpdateDisplayNodeGears(
                this.session.liveSessionBridge.getWorkingProject(),
                selector,
                gears,
            );
            if (preparation.ok === false) {
                if (preparation.code === "gears_unchanged") return true;
                this.renderCurrent(this.componentCustomPropertiesEditable);
                this.chrome.setStatus(`齿轮设置未生效：${preparation.message}`, "warning");
                return false;
            }
            const outcome = await this.session.applyPreparationNow(preparation, identity);
            if (outcome.ok) {
                this.chrome.setStatus("已更新齿轮设置。");
                return true;
            }
            this.document.refreshPreview();
            this.renderCurrent(this.componentCustomPropertiesEditable);
            this.chrome.setStatus(`齿轮设置更新失败：${outcome.kind}`, "error");
            return false;
        });
    }

    private sameSelection(left: string[], right: string[]): boolean {
        return left.length === right.length && left.every((nodeId) => right.includes(nodeId));
    }
}

export function createInspectorModule(): EditorModule<FairyGuiEditorWorkbenchHost> {
    return {
        id: "fairygui.inspector",
        hotReloadable: false,
        activate(context) {
            const inspector = new EditorInspector(
                context.requireService<EditorShellChrome>(SHELL_CHROME_SERVICE),
                context.requireService<EditorProjectSession>(PROJECT_SESSION_SERVICE),
                context.requireService<EditorDocumentAuthoring>(DOCUMENT_AUTHORING_SERVICE),
                context.requireService<EditorProjectExplorer>(PROJECT_EXPLORER_SERVICE),
            );
            context.provideService(INSPECTOR_SERVICE, inspector);
            return () => inspector.dispose();
        },
    };
}
