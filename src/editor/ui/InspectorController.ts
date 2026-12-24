import {
    inspectDisplayNode,
    type DisplayNodeRelationModel,
    type TypedGearModel,
} from "../commands/HighRiskAuthoringTransactions";
import type {
    ComponentEditableProperties,
    DisplayNodeEditableProps,
    EditorCommandSessionState,
    SetDisplayNodePropsCommand,
} from "../model/EditorCommand";
import type {
    EditorProjectSnapshot,
    ProjectSnapshotComponent,
    ProjectSnapshotDisplayNode,
    ProjectSnapshotPackage,
    ProjectSnapshotResource,
    ProjectSnapshotResourceFolder,
} from "../model/ProjectSnapshot";
import {
    InspectorCommandPanel,
    type InspectorPanelAction,
} from "./InspectorCommandPanel";
import { buildSnapshotInspectorPresentation } from "./InspectorPresentation";
import type { CommonDisplayNodePropsValues } from "../commands/DisplayNodePropsLogic";
import type { BrowserPluginComponentExtensionDefinition } from "../runtime/BrowserPluginHost";
import { readProjectQuickPresets } from "../runtime/ProjectSettingsQuickPresets";
import type { ObjectPickCandidate, ObjectPickRequest } from "../runtime/RelationTypeMapping";

interface InspectorSnapshotOptions {
    snapshot: EditorProjectSnapshot;
    workingProject: Parameters<typeof inspectDisplayNode>[0];
    selectedPackage: ProjectSnapshotPackage | null;
    selectedComponent: ProjectSnapshotComponent | null;
    selectedNode: ProjectSnapshotDisplayNode | null;
    selectedNodes: ProjectSnapshotDisplayNode[];
    commandSession: EditorCommandSessionState;
    componentCustomPropertiesEditable: boolean;
    componentExtensions?: readonly BrowserPluginComponentExtensionDefinition[];
    pendingRelationTargetIds?: readonly string[];
    onCommitComponent?: (
        size: { width: number; height: number },
        properties: ComponentEditableProperties,
    ) => void;
    onCommitComponentRelations?: (relations: DisplayNodeRelationModel["relations"]) => void;
    onCommitRelations?: (relations: DisplayNodeRelationModel["relations"]) => void;
    onCommitGears?: (gears: TypedGearModel[]) => void;
    onPickObject?: (request: ObjectPickRequest) => void;
    onAddPendingRelationTarget?: (targetId: string) => void;
    onRemovePendingRelationTarget?: (targetId: string) => void;
    onReplacePendingRelationTarget?: (previousTargetId: string, nextTargetId: string) => void;
}

export type InspectorMultiSelectionValuesResult =
    | { ok: true; values: CommonDisplayNodePropsValues }
    | { ok: false; message: string };

export function resolveAspectLockedSize(
    currentSize: { width: number; height: number },
    editedSize: { width: number; height: number },
    aspectLocked: boolean,
): { width: number; height: number } {
    if (!aspectLocked || currentSize.width <= 0 || currentSize.height <= 0) {
        return { width: editedSize.width, height: editedSize.height };
    }
    const widthChanged = editedSize.width !== currentSize.width;
    const heightChanged = editedSize.height !== currentSize.height;
    if (widthChanged && !heightChanged && Number.isFinite(editedSize.width) && editedSize.width > 0) {
        return {
            width: editedSize.width,
            height: Math.max(1, Math.round(editedSize.width * currentSize.height / currentSize.width)),
        };
    }
    if (heightChanged && !widthChanged && Number.isFinite(editedSize.height) && editedSize.height > 0) {
        return {
            width: Math.max(1, Math.round(editedSize.height * currentSize.width / currentSize.height)),
            height: editedSize.height,
        };
    }
    return { width: editedSize.width, height: editedSize.height };
}

export class InspectorController {
    private readonly panel: InspectorCommandPanel;

    constructor(
        list: fgui.GList,
        onAction: (action: InspectorPanelAction) => void,
        setDebugAttribute: (name: string, value: string) => void,
    ) {
        this.panel = new InspectorCommandPanel(list, onAction, setDebugAttribute);
    }

    get fields(): InspectorCommandPanel["fields"] {
        return this.panel.fields;
    }

    clear(): void {
        this.panel.clear();
    }

    renderLines(details: string[]): void {
        this.panel.renderLines(details);
    }

    appendLines(details: string[], namePrefix: string, y: number, firstColor: string): number {
        return this.panel.appendLines(details, namePrefix, y, firstColor);
    }

    layout(): void {
        this.panel.layout();
    }

    renderObjectPicker(options: {
        label: string;
        candidate: ObjectPickCandidate | null;
        hint?: string;
        onConfirm: () => void;
        onCancel: () => void;
    }): void {
        this.panel.renderObjectPicker(options);
        this.layout();
    }

    updateObjectPickerCandidate(candidate: ObjectPickCandidate | null, hint?: string): void {
        this.panel.updateObjectPickerCandidate(candidate, hint);
    }

    readMultiSelectionValues(): InspectorMultiSelectionValuesResult {
        const readOptionalBoolean = (input: fgui.GComboBox | null): boolean | undefined => {
            if (input?.value === "true") return true;
            if (input?.value === "false") return false;
            return undefined;
        };
        const values: CommonDisplayNodePropsValues = {
            x: this.fields.x?.optionalNumber,
            y: this.fields.y?.optionalNumber,
            width: this.fields.width?.optionalNumber,
            height: this.fields.height?.optionalNumber,
            alpha: this.fields.alpha?.optionalNumber,
            rotation: this.fields.rotation?.optionalNumber,
            visible: readOptionalBoolean(this.fields.multiVisible),
            touchable: readOptionalBoolean(this.fields.multiTouchable),
            grayed: readOptionalBoolean(this.fields.multiGrayed),
        };
        const numbers = [
            ["X", values.x],
            ["Y", values.y],
            ["Width", values.width],
            ["Height", values.height],
            ["Alpha", values.alpha],
            ["Rotation", values.rotation],
        ] as const;
        const invalidNumber = numbers.find(([, value]) => value !== undefined && !Number.isFinite(value));
        if (invalidNumber) return { ok: false, message: `Multi-selection ${invalidNumber[0]} must be a finite number.` };
        if ((values.width !== undefined && values.width <= 0) || (values.height !== undefined && values.height <= 0)) {
            return { ok: false, message: "Multi-selection width and height must be greater than zero." };
        }
        if (values.alpha !== undefined && (values.alpha < 0 || values.alpha > 1)) {
            return { ok: false, message: "Multi-selection alpha must be between 0 and 1." };
        }
        return { ok: true, values };
    }

    createDisplayNodeCommand(
        selectedPackage: ProjectSnapshotPackage,
        selectedComponent: ProjectSnapshotComponent,
        selectedNode: ProjectSnapshotDisplayNode,
    ): SetDisplayNodePropsCommand {
        const props: DisplayNodeEditableProps = {};
        const name = this.fields.groupEditor?.name.text.trim() ?? this.fields.name?.text?.trim();
        if (name && name !== selectedNode.name) props.name = name;
        const position = {
            x: this.fields.x?.numberValue ?? selectedNode.x,
            y: this.fields.y?.numberValue ?? selectedNode.y,
        };
        if (position.x !== selectedNode.x || position.y !== selectedNode.y) props.position = position;
        const aspect = this.fields.aspect?.selected ?? selectedNode.aspect;
        const rawSize = {
            width: this.fields.width?.numberValue ?? selectedNode.width,
            height: this.fields.height?.numberValue ?? selectedNode.height,
        };
        const size = selectedNode.type === "GGroup"
            ? rawSize
            : resolveAspectLockedSize(
                { width: selectedNode.width, height: selectedNode.height },
                rawSize,
                selectedNode.aspect && aspect,
            );
        if (size.width !== selectedNode.width || size.height !== selectedNode.height) props.size = size;
        const visible = this.fields.visible ? !this.fields.visible.selected : selectedNode.visible;
        if (visible !== selectedNode.visible) props.visible = visible;
        const tooltips = this.fields.tooltips?.text ?? selectedNode.tooltips;
        if (tooltips !== selectedNode.tooltips) props.tooltips = tooltips;
        const customData = this.fields.customData?.text ?? selectedNode.customData;
        if (customData !== selectedNode.customData) props.customData = customData;

        if (selectedNode.type === "GGroup") {
            if (this.fields.groupEditor && selectedNode.groupProperties) {
                const groupProps = this.fields.groupEditor.read(selectedNode.groupProperties);
                if (groupProps && JSON.stringify(groupProps) !== JSON.stringify(selectedNode.groupProperties)) {
                    props.groupProperties = groupProps;
                }
            }
            return {
                kind: "setDisplayNodeProps",
                selector: {
                    packageId: selectedPackage.id,
                    componentResourceId: selectedComponent.id,
                    displayNodeId: selectedNode.id,
                },
                props,
            };
        }

        const minSize = {
            width: this.fields.minWidth?.numberValue ?? selectedNode.minSize.width,
            height: this.fields.minHeight?.numberValue ?? selectedNode.minSize.height,
        };
        if (minSize.width !== selectedNode.minSize.width || minSize.height !== selectedNode.minSize.height) props.minSize = minSize;
        const maxSize = {
            width: this.fields.maxWidth?.numberValue ?? selectedNode.maxSize.width,
            height: this.fields.maxHeight?.numberValue ?? selectedNode.maxSize.height,
        };
        if (maxSize.width !== selectedNode.maxSize.width || maxSize.height !== selectedNode.maxSize.height) props.maxSize = maxSize;
        const scale = {
            x: this.fields.scaleX?.numberValue ?? selectedNode.scale.x,
            y: this.fields.scaleY?.numberValue ?? selectedNode.scale.y,
        };
        if (scale.x !== selectedNode.scale.x || scale.y !== selectedNode.scale.y) props.scale = scale;
        const skew = {
            x: this.fields.skewX?.numberValue ?? selectedNode.skew.x,
            y: this.fields.skewY?.numberValue ?? selectedNode.skew.y,
        };
        if (skew.x !== selectedNode.skew.x || skew.y !== selectedNode.skew.y) props.skew = skew;
        if (aspect !== selectedNode.aspect) props.aspect = aspect;
        const touchable = this.fields.touchable ? !this.fields.touchable.selected : selectedNode.touchable;
        if (touchable !== selectedNode.touchable) props.touchable = touchable;
        const grayed = this.fields.grayed?.selected ?? selectedNode.grayed;
        if (grayed !== selectedNode.grayed) props.grayed = grayed;
        const alpha = this.fields.alpha?.numberValue ?? selectedNode.alpha;
        if (alpha !== selectedNode.alpha) props.alpha = alpha;
        const rotation = this.fields.rotation?.numberValue ?? selectedNode.rotation;
        if (rotation !== selectedNode.rotation) props.rotation = rotation;
        const blendMode = (this.fields.blendMode?.value || selectedNode.blendMode) as ProjectSnapshotDisplayNode["blendMode"];
        if (blendMode !== selectedNode.blendMode) props.blendMode = blendMode;
        const filter = this.fields.filter?.value ?? selectedNode.filter;
        if (filter !== selectedNode.filter) {
            props.filter = filter;
            const sourceData = this.fields.filterData ?? selectedNode.filterData;
            const values = sourceData.split(",").map((value) => Number(value.trim()));
            props.filterData = filter === "color"
                ? values.length === 4 && values.every(Number.isFinite) ? sourceData : "0,0,0,0"
                : "";
        } else if (
            filter === "color"
            && this.fields.filterData !== null
            && this.fields.filterData !== selectedNode.filterData
        ) {
            props.filterData = this.fields.filterData;
        }
        const textEditor = this.fields.textEditor;
        if (textEditor) {
            const text = textEditor.text.title;
            const font = textEditor.font.title.trim();
            const parsedFontSize = Number(textEditor.fontSize.title.trim());
            const fontSize = Number.isFinite(parsedFontSize) && parsedFontSize > 0
                ? parsedFontSize
                : selectedNode.fontSize;
            if (text !== selectedNode.text) props.text = text;
            if (font !== selectedNode.font) props.font = font;
            if (fontSize !== selectedNode.fontSize) props.fontSize = fontSize;
            if (textEditor.color !== selectedNode.color) props.color = textEditor.color;
            const textProperties = {
                ...structuredClone(selectedNode.textProperties),
                text,
                font,
                fontSize,
                color: textEditor.color,
                align: textEditor.align.selectedIndex,
                vAlign: textEditor.verticalAlign.selectedIndex,
                leading: textEditor.leading.numberValue,
                letterSpacing: textEditor.letterSpacing.numberValue,
                autoSize: textEditor.autoSize.selectedIndex,
                singleLine: textEditor.singleLine.selected,
                autoClearText: textEditor.clearOnPublish.selected,
                templateVarsEnabled: textEditor.varsEnabled.selected,
                ubbEnabled: textEditor.ubbEnabled.selected,
                underline: textEditor.underline.selected,
                italic: textEditor.italic.selected,
                bold: textEditor.bold.selected,
                strikethrough: textEditor.strike.selected,
            };
            if (JSON.stringify(textProperties) !== JSON.stringify(selectedNode.textProperties)) {
                props.textProperties = textProperties;
            }
        }
        if (this.fields.textInputEditor && selectedNode.textInputProperties) {
            const textInputProps = this.fields.textInputEditor.read(selectedNode.textInputProperties);
            if (JSON.stringify(textInputProps) !== JSON.stringify(selectedNode.textInputProperties)) {
                props.textInputProperties = textInputProps;
            }
        }
        if (this.fields.imageEditor && selectedNode.imageProperties) {
            const imageProps = this.fields.imageEditor.read(selectedNode.imageProperties);
            if (JSON.stringify(imageProps) !== JSON.stringify(selectedNode.imageProperties)) {
                props.imageProperties = imageProps;
            }
        }
        if (this.fields.movieClipEditor && selectedNode.movieClipProperties) {
            const mcProps = this.fields.movieClipEditor.read(selectedNode.movieClipProperties);
            if (JSON.stringify(mcProps) !== JSON.stringify(selectedNode.movieClipProperties)) {
                props.movieClipProperties = mcProps;
            }
        }
        if (this.fields.graphEditor && selectedNode.graphProperties) {
            const graphProps = this.fields.graphEditor.read(selectedNode.graphProperties);
            if (graphProps && JSON.stringify(graphProps) !== JSON.stringify(selectedNode.graphProperties)) {
                props.graphProperties = graphProps;
            }
        }
        if (this.fields.loaderEditor && selectedNode.loaderProperties) {
            const loaderProps = this.fields.loaderEditor.read(selectedNode.loaderProperties);
            if (loaderProps && JSON.stringify(loaderProps) !== JSON.stringify(selectedNode.loaderProperties)) {
                props.loaderProperties = loaderProps;
            }
        }
        if (this.fields.loader3DEditor && selectedNode.loader3DProperties) {
            const loader3DProps = this.fields.loader3DEditor.read(selectedNode.loader3DProperties);
            if (loader3DProps && JSON.stringify(loader3DProps) !== JSON.stringify(selectedNode.loader3DProperties)) {
                props.loader3DProperties = loader3DProps;
            }
        }
        if (this.fields.listEditor && selectedNode.listProperties) {
            const listProps = this.fields.listEditor.read(selectedNode.listProperties);
            if (listProps && JSON.stringify(listProps) !== JSON.stringify(selectedNode.listProperties)) {
                props.listProperties = listProps;
            }
        }
        if (this.fields.componentInstanceEditor && selectedNode.componentInstanceProperties) {
            const instanceProps = this.fields.componentInstanceEditor.read(selectedNode.componentInstanceProperties);
            if (instanceProps && JSON.stringify(instanceProps) !== JSON.stringify(selectedNode.componentInstanceProperties)) {
                props.componentInstanceProperties = instanceProps;
            }
        }
        if (this.fields.pageControllerEditor) {
            const nextPageController = this.fields.pageControllerEditor.read();
            if (nextPageController !== (selectedNode.pageController || "")) {
                props.pageController = nextPageController;
            }
        }
        const pivotEditable = selectedNode.type !== "GGroup" && selectedNode.type !== "GLoader3D";
        if (pivotEditable) {
            const pivot = {
                x: this.fields.pivotX?.numberValue ?? selectedNode.pivotX,
                y: this.fields.pivotY?.numberValue ?? selectedNode.pivotY,
            };
            if (pivot.x !== selectedNode.pivotX || pivot.y !== selectedNode.pivotY) props.pivot = pivot;
            if (selectedNode.type !== "GMovieClip") {
                const pivotAsAnchor = this.fields.pivotAnchor
                    ? this.fields.pivotAnchor.selected
                    : selectedNode.pivotAsAnchor;
                if (pivotAsAnchor !== selectedNode.pivotAsAnchor) props.pivotAsAnchor = pivotAsAnchor;
            }
        }
        return {
            kind: "setDisplayNodeProps",
            selector: {
                packageId: selectedPackage.id,
                componentResourceId: selectedComponent.id,
                displayNodeId: selectedNode.id,
            },
            props,
        };
    }

    renderResource(resource: ProjectSnapshotResource | null, editable = false): void {
        if (!resource) {
            this.renderLines(["未选择资源"]);
            return;
        }
        const typeLabels: Record<string, string> = {
            ImageResource: "图片资源",
            MovieClipResource: "动画资源",
            FontResource: "字体资源",
            SoundResource: "声音资源",
            SpineResource: "Spine 骨骼资源",
            DragonBonesResource: "DragonBones 骨骼资源",
            Component: "组件资源",
            MiscResource: "其他资源",
        };
        const lines = [
            resource.name || "未命名资源",
            `${typeLabels[resource.type] || resource.type} · 路径 ${resource.path || "/"}`,
            `导出状态：${resource.exported ? "已导出" : "未导出"}${resource.branch ? ` · 分支 ${resource.branch}` : ""}`,
        ];
        if (resource.width !== undefined || resource.height !== undefined) {
            lines.push(`尺寸：${resource.width ?? "-"} × ${resource.height ?? "-"}`);
        }
        if (resource.fileName && resource.fileName !== resource.name) {
            lines.push(`文件名：${resource.fileName}`);
        }
        this.panel.renderSummary("资源属性", lines);
        if (
            resource.type === "ImageResource"
            || resource.type === "MovieClipResource"
            || resource.type === "FontResource"
            || resource.type === "SpineResource"
            || resource.type === "DragonBonesResource"
        ) {
            this.panel.appendResourceEditAction(resource.type, editable);
        }
        this.layout();
    }

    renderResourceFolder(folder: ProjectSnapshotResourceFolder | null, editable = false): void {
        if (!folder) {
            this.renderLines(["未选择资源文件夹"]);
            return;
        }
        const lines = [
            folder.path || "根目录",
            `分支：${folder.branch || "main"}${folder.atlas ? ` · 图集：${folder.atlas}` : ""}`,
        ];
        this.panel.renderSummary("文件夹", lines);
        this.panel.appendFolderAtlasProperty(folder.atlas, editable);
        this.layout();
    }

    renderSnapshot(options: InspectorSnapshotOptions): void {
        const {
            snapshot,
            workingProject,
            selectedPackage,
            selectedComponent,
            selectedNode,
            selectedNodes,
            commandSession,
        } = options;
        const { leadingLines } = buildSnapshotInspectorPresentation({
            snapshot,
            selectedPackage,
            selectedComponent,
            selectedNode,
            selectedNodeCount: selectedNodes.length,
        });
        if (selectedNode) this.renderLines([]);
        else this.panel.renderSummary(selectedComponent ? "组件" : selectedPackage ? "资源包" : "项目", leadingLines);
        if (selectedPackage && selectedComponent && !selectedNode) {
            this.panel.appendComponentEditor(selectedComponent, commandSession.liveSession, {
                workingProject,
                selectedPackageId: selectedPackage.id,
                quickPresets: readProjectQuickPresets(workingProject),
                componentExtensions: options.componentExtensions,
                pendingRelationTargetIds: options.pendingRelationTargetIds,
                onCommitComponent: options.onCommitComponent,
                onCommitComponentRelations: options.onCommitComponentRelations,
                onPickObject: options.onPickObject,
                onAddPendingRelationTarget: options.onAddPendingRelationTarget,
                onRemovePendingRelationTarget: options.onRemovePendingRelationTarget,
                onReplacePendingRelationTarget: options.onReplacePendingRelationTarget,
            });
        } else if (selectedPackage && selectedComponent && selectedNode && selectedNodes.length === 1) {
            const inspection = inspectDisplayNode(workingProject, {
                packageId: selectedPackage.id,
                componentResourceId: selectedComponent.id,
                displayNodeId: selectedNode.id,
            });
            this.panel.appendCommandEditor({
                selectedNode,
                selectedPackage,
                selectedComponent,
                workingProject,
                liveSession: commandSession.liveSession,
                componentCustomPropertiesEditable: options.componentCustomPropertiesEditable,
                relationCount: inspection?.relationCount || 0,
                gearCount: inspection?.gears.length || 0,
                actionsEnabled: Boolean(inspection?.duplicateEnabled),
                quickPresets: readProjectQuickPresets(workingProject),
                pendingRelationTargetIds: options.pendingRelationTargetIds,
                onCommitRelations: options.onCommitRelations,
                onCommitGears: options.onCommitGears,
                onPickObject: options.onPickObject,
                onAddPendingRelationTarget: options.onAddPendingRelationTarget,
                onRemovePendingRelationTarget: options.onRemovePendingRelationTarget,
                onReplacePendingRelationTarget: options.onReplacePendingRelationTarget,
            });
        } else if (selectedPackage && selectedComponent && selectedNode) {
            this.panel.appendMultiSelectionEditor({
                selectedNodes,
                liveSession: commandSession.liveSession,
            });
        }
        this.layout();
    }
}

export {
    isInspectorTextEditable,
    type InspectorPanelAction,
} from "./InspectorCommandPanel";
