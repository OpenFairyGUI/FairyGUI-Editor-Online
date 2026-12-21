export const UAM_RELATION_TYPE = {
    Left_Left: 0,
    Left_Center: 1,
    Left_Right: 2,
    Center_Center: 3,
    Right_Left: 4,
    Right_Center: 5,
    Right_Right: 6,
    Top_Top: 7,
    Top_Middle: 8,
    Top_Bottom: 9,
    Middle_Middle: 10,
    Bottom_Top: 11,
    Bottom_Middle: 12,
    Bottom_Bottom: 13,
    Width: 14,
    Height: 15,
    LeftExt_Left: 16,
    LeftExt_Right: 17,
    RightExt_Left: 18,
    RightExt_Right: 19,
    TopExt_Top: 20,
    TopExt_Bottom: 21,
    BottomExt_Top: 22,
    BottomExt_Bottom: 23,
} as const;

export interface RelationTypeDefinition {
    /** Canonical OpenFairyGUI UAM / FairyGUI runtime RelationType (0..23). */
    readonly uamType: number;
    /** Child button name inside native Builder/RelationTypePopup(.xml) & RelationTypePopup2(.xml) (AIR FRelationType 0..23). */
    readonly popupChildName: string;
    /** FairyGUI XML sidePair token. */
    readonly sidePair: string;
    /** Native Chinese label matching RelationPropsPanel / RelationTypePopup. */
    readonly labelZh: string;
}

/**
 * Canonical mapping between OpenFairyGUI UAM / runtime RelationType (0..23)
 * and native FairyGUI Editor Builder/RelationTypePopup child names (FRelationType 0..23).
 */
export const RELATION_TYPE_DEFINITIONS: readonly RelationTypeDefinition[] = [
    { uamType: UAM_RELATION_TYPE.Left_Left, popupChildName: "0", sidePair: "left-left", labelZh: "左→左" },
    { uamType: UAM_RELATION_TYPE.Left_Center, popupChildName: "1", sidePair: "left-center", labelZh: "左→中" },
    { uamType: UAM_RELATION_TYPE.Left_Right, popupChildName: "2", sidePair: "left-right", labelZh: "左→右" },
    { uamType: UAM_RELATION_TYPE.Center_Center, popupChildName: "3", sidePair: "center-center", labelZh: "左右居中" },
    { uamType: UAM_RELATION_TYPE.Right_Left, popupChildName: "4", sidePair: "right-left", labelZh: "右→左" },
    { uamType: UAM_RELATION_TYPE.Right_Center, popupChildName: "5", sidePair: "right-center", labelZh: "右→中" },
    { uamType: UAM_RELATION_TYPE.Right_Right, popupChildName: "6", sidePair: "right-right", labelZh: "右→右" },
    { uamType: UAM_RELATION_TYPE.Top_Top, popupChildName: "12", sidePair: "top-top", labelZh: "顶→顶" },
    { uamType: UAM_RELATION_TYPE.Top_Middle, popupChildName: "13", sidePair: "top-middle", labelZh: "顶→中" },
    { uamType: UAM_RELATION_TYPE.Top_Bottom, popupChildName: "14", sidePair: "top-bottom", labelZh: "顶→底" },
    { uamType: UAM_RELATION_TYPE.Middle_Middle, popupChildName: "15", sidePair: "middle-middle", labelZh: "上下居中" },
    { uamType: UAM_RELATION_TYPE.Bottom_Top, popupChildName: "16", sidePair: "bottom-top", labelZh: "底→顶" },
    { uamType: UAM_RELATION_TYPE.Bottom_Middle, popupChildName: "17", sidePair: "bottom-middle", labelZh: "底→中" },
    { uamType: UAM_RELATION_TYPE.Bottom_Bottom, popupChildName: "18", sidePair: "bottom-bottom", labelZh: "底→底" },
    { uamType: UAM_RELATION_TYPE.Width, popupChildName: "11", sidePair: "width-width", labelZh: "宽→宽" },
    { uamType: UAM_RELATION_TYPE.Height, popupChildName: "23", sidePair: "height-height", labelZh: "高→高" },
    { uamType: UAM_RELATION_TYPE.LeftExt_Left, popupChildName: "7", sidePair: "leftext-left", labelZh: "左延展→左" },
    { uamType: UAM_RELATION_TYPE.LeftExt_Right, popupChildName: "8", sidePair: "leftext-right", labelZh: "左延展→右" },
    { uamType: UAM_RELATION_TYPE.RightExt_Left, popupChildName: "9", sidePair: "rightext-left", labelZh: "右延展→左" },
    { uamType: UAM_RELATION_TYPE.RightExt_Right, popupChildName: "10", sidePair: "rightext-right", labelZh: "右延展→右" },
    { uamType: UAM_RELATION_TYPE.TopExt_Top, popupChildName: "19", sidePair: "topext-top", labelZh: "顶延展→顶" },
    { uamType: UAM_RELATION_TYPE.TopExt_Bottom, popupChildName: "20", sidePair: "topext-bottom", labelZh: "顶延展→底" },
    { uamType: UAM_RELATION_TYPE.BottomExt_Top, popupChildName: "21", sidePair: "bottomext-top", labelZh: "底延展→顶" },
    { uamType: UAM_RELATION_TYPE.BottomExt_Bottom, popupChildName: "22", sidePair: "bottomext-bottom", labelZh: "底延展→底" },
] as const;

export const CONTAINER_SIZE_RELATION_TYPES: readonly number[] = [
    UAM_RELATION_TYPE.Width,
    UAM_RELATION_TYPE.Height,
];

export const CONTAINER_CENTER_RELATION_TYPES: readonly number[] = [
    UAM_RELATION_TYPE.Center_Center,
    UAM_RELATION_TYPE.Middle_Middle,
];

const DEF_BY_UAM_TYPE = new Map<number, RelationTypeDefinition>(
    RELATION_TYPE_DEFINITIONS.map((def) => [def.uamType, def]),
);
const DEF_BY_POPUP_NAME = new Map<string, RelationTypeDefinition>(
    RELATION_TYPE_DEFINITIONS.map((def) => [def.popupChildName, def]),
);

export function getRelationTypeDefinition(uamType: number): RelationTypeDefinition | null {
    return DEF_BY_UAM_TYPE.get(uamType) || null;
}

export function uamRelationTypeToPopupName(uamType: number): string | null {
    return DEF_BY_UAM_TYPE.get(uamType)?.popupChildName ?? null;
}

export function popupNameToUamRelationType(popupName: string | number): number | null {
    return DEF_BY_POPUP_NAME.get(String(popupName))?.uamType ?? null;
}

export function formatRelationTypeLabelZh(uamType: number, usePercent = false): string {
    const label = DEF_BY_UAM_TYPE.get(uamType)?.labelZh || `#${uamType}`;
    return usePercent ? `${label}%` : label;
}

export function formatRelationSummaryZh(
    relations: ReadonlyArray<{ type: number; usePercent: boolean }>,
    emptyLabel = "（无）",
): string {
    if (relations.length === 0) return emptyLabel;
    return relations
        .map((entry) => formatRelationTypeLabelZh(entry.type, entry.usePercent))
        .join(", ");
}

/**
 * Matches native RelationLabel.as click behavior for the title button:
 * - If currently active (either absolute or percent), clears the relation.
 * - Otherwise enables the relation in absolute (non-percent) mode.
 */
export function toggleRelationTitleState(currentUsePercent: boolean | undefined): boolean | undefined {
    return currentUsePercent === undefined ? false : undefined;
}

/**
 * Matches native RelationLabel.as click behavior for the percent ("%") button:
 * - If currently in percent mode, switches to absolute (non-percent) mode.
 * - Otherwise enables the relation in percent mode.
 */
export function toggleRelationPercentState(currentUsePercent: boolean | undefined): boolean | undefined {
    return currentUsePercent === true ? false : true;
}

export interface RelationEntryLike {
    targetNodeId: string;
    type: number;
    usePercent: boolean;
}

export function replaceRelationsForTarget(
    allRelations: readonly RelationEntryLike[],
    targetNodeId: string,
    nextEntries: ReadonlyArray<{ type: number; usePercent: boolean }>,
): RelationEntryLike[] {
    const result: RelationEntryLike[] = [];
    let inserted = false;
    const appendNext = (): void => {
        if (inserted) return;
        inserted = true;
        const seen = new Set<number>();
        for (const entry of nextEntries) {
            if (seen.has(entry.type)) continue;
            seen.add(entry.type);
            result.push({ targetNodeId, type: entry.type, usePercent: entry.usePercent });
        }
    };
    for (const rel of allRelations) {
        if ((rel.targetNodeId || "") === targetNodeId) {
            appendNext();
            continue;
        }
        result.push({
            targetNodeId: rel.targetNodeId || "",
            type: rel.type,
            usePercent: rel.usePercent,
        });
    }
    if (!inserted) appendNext();
    return result;
}

export function retargetRelationsRow(
    allRelations: readonly RelationEntryLike[],
    previousTargetNodeId: string,
    nextTargetNodeId: string,
): RelationEntryLike[] {
    if (previousTargetNodeId === nextTargetNodeId) {
        return allRelations.map((rel) => ({
            targetNodeId: rel.targetNodeId || "",
            type: rel.type,
            usePercent: rel.usePercent,
        }));
    }
    const result: RelationEntryLike[] = [];
    const seen = new Set<string>();
    for (const rel of allRelations) {
        const currentTarget = rel.targetNodeId || "";
        const targetNodeId = currentTarget === previousTargetNodeId ? nextTargetNodeId : currentTarget;
        const key = `${targetNodeId}\0${rel.type}`;
        if (seen.has(key)) continue;
        seen.add(key);
        result.push({ targetNodeId, type: rel.type, usePercent: rel.usePercent });
    }
    return result;
}

export interface ObjectPickCandidate {
    id: string;
    name: string;
    kind: string;
}

export interface ObjectPickRequest {
    label: string;
    initialNodeId?: string;
    excludeNodeId?: string;
    allowedKinds?: readonly string[];
    disallowedNodeIds?: readonly string[];
    onConfirm: (pickedNodeId: string) => void;
    onCancel?: () => void;
}

export function snapshotNodeTypeToKind(type: string): string {
    switch (type) {
        case "GImage": return "image";
        case "GMovieClip": return "movieClip";
        case "GLoader": return "loader";
        case "GLoader3D": return "loader3D";
        case "GComponent": return "component";
        case "GList": return "list";
        case "GTree": return "tree";
        case "GGraph": return "graph";
        case "GGroup": return "group";
        case "GTextField": return "text";
        case "GRichTextField": return "richText";
        case "GTextInput": return "textInput";
        default: return type || "component";
    }
}

export function validateObjectPickCandidate(
    candidate: ObjectPickCandidate | null,
    request: Pick<ObjectPickRequest, "excludeNodeId" | "allowedKinds" | "disallowedNodeIds">,
): { ok: true } | { ok: false; message: string } {
    if (!candidate) {
        return { ok: false, message: "请先在画布或显示列表中点选一个元件。" };
    }
    if (request.excludeNodeId && candidate.id === request.excludeNodeId) {
        return { ok: false, message: "不能选择元件自身作为目标。" };
    }
    if (request.disallowedNodeIds?.includes(candidate.id)) {
        return { ok: false, message: `已存在对 ${candidate.name || candidate.id} 的关联。` };
    }
    if (request.allowedKinds && request.allowedKinds.length > 0 && !request.allowedKinds.includes(candidate.kind)) {
        const onlyImageOrGraph = request.allowedKinds.every((kind) => kind === "image" || kind === "graph");
        return {
            ok: false,
            message: onlyImageOrGraph
                ? "只能选择容器内的图片或图形元件。"
                : `不能选择当前类型的元件（${candidate.kind}）。`,
        };
    }
    return { ok: true };
}
