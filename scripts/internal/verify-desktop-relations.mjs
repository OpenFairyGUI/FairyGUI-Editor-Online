import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { applyUamTransaction } from "../../assets/resources/editor/runtime/openfairygui-backend-browser.js";
import { importTypeScriptModule } from "../import-typescript-module.mjs";

const {
    getDisplayNodeRelationModel,
    prepareSetComponentRelations,
    prepareUpdateDisplayNodeRelations,
} = await importTypeScriptModule("src/editor/commands/HighRiskAuthoringTransactions.ts");
const {
    CONTAINER_CENTER_RELATION_TYPES,
    CONTAINER_SIZE_RELATION_TYPES,
    RELATION_TYPE_DEFINITIONS,
    UAM_RELATION_TYPE,
    formatRelationSummaryZh,
    popupNameToUamRelationType,
    replaceRelationsForTarget,
    retargetRelationsRow,
    snapshotNodeTypeToKind,
    toggleRelationPercentState,
    toggleRelationTitleState,
    uamRelationTypeToPopupName,
    validateObjectPickCandidate,
} = await importTypeScriptModule("src/editor/runtime/RelationTypeMapping.ts");
const { createTransactionSaveTarget } = await importTypeScriptModule(
    "src/editor/services/BrowserLiveSessionBridge.ts",
);
const baseline = JSON.parse(readFileSync(
    new URL("../../assets/resources/editor/runtime/uam-baseline.json", import.meta.url),
    "utf8",
)).uamProject;
const pkg = baseline.packages.find((candidate) => candidate.name === "Bag");
const component = pkg.resources.find((resource) => resource.name === "BagWin");
const selector = {
    packageId: pkg.id,
    componentResourceId: component.id,
    displayNodeId: "n12",
};
const relations = [
    { targetNodeId: "", type: 11, usePercent: true },
    { targetNodeId: "n11", type: 0, usePercent: false },
];

const model = getDisplayNodeRelationModel(baseline, selector);
assert(model);
assert.equal(model.targets.some((target) => target.id === "n11"), true);

const prepared = prepareUpdateDisplayNodeRelations(baseline, selector, relations);
assert.equal(prepared.ok, true, JSON.stringify(prepared));
if (!prepared.ok) throw new Error(prepared.message);
assert.deepEqual(prepared.transaction.operations.map((operation) => operation.kind), [
    "detachDisplayNode",
    "attachDisplayNode",
]);

const updated = applyUamTransaction(baseline, prepared.transaction.operations);
const updatedNode = updated.packages
    .find((candidate) => candidate.id === selector.packageId).resources
    .find((resource) => resource.id === selector.componentResourceId).component.displayList
    .find((node) => node.id === selector.displayNodeId);
assert.deepEqual(updatedNode.relations, relations);

const saveTarget = createTransactionSaveTarget(updated, prepared.transaction.operations);
assert.equal(saveTarget.kind, "transactionBatch");
assert.deepEqual(saveTarget.expected[1].value.relations, relations);

const restored = applyUamTransaction(updated, prepared.transaction.inverseOperations);
const restoredNode = restored.packages
    .find((candidate) => candidate.id === selector.packageId).resources
    .find((resource) => resource.id === selector.componentResourceId).component.displayList
    .find((node) => node.id === selector.displayNodeId);
assert.deepEqual(restoredNode.relations, []);

assert.equal(prepareUpdateDisplayNodeRelations(baseline, selector, [
    { targetNodeId: selector.displayNodeId, type: 0, usePercent: false },
]).code, "invalid_relation_target");
assert.equal(prepareUpdateDisplayNodeRelations(baseline, selector, [
    relations[0],
    relations[0],
]).code, "duplicate_relation");
assert.equal(prepareUpdateDisplayNodeRelations(baseline, selector, [
    { targetNodeId: "", type: 24, usePercent: false },
]).code, "invalid_relation");
assert.equal(prepareUpdateDisplayNodeRelations(baseline, selector, [
    { targetNodeId: "", type: "0", usePercent: false },
]).code, "invalid_relation");
assert.equal(prepareUpdateDisplayNodeRelations(baseline, selector, [
    { targetNodeId: 0, type: 0, usePercent: false },
]).code, "invalid_relation_target");

// Verify canonical 1-to-1 bijection between OpenFairyGUI UAM RelationType (0..23)
// and native Builder/RelationTypePopup child names (AIR FRelationType 0..23).
assert.equal(RELATION_TYPE_DEFINITIONS.length, 24);
assert.equal(new Set(RELATION_TYPE_DEFINITIONS.map((def) => def.uamType)).size, 24);
assert.equal(new Set(RELATION_TYPE_DEFINITIONS.map((def) => def.popupChildName)).size, 24);
for (const def of RELATION_TYPE_DEFINITIONS) {
    assert.equal(uamRelationTypeToPopupName(def.uamType), def.popupChildName);
    assert.equal(popupNameToUamRelationType(def.popupChildName), def.uamType);
}
assert.deepEqual([...CONTAINER_SIZE_RELATION_TYPES], [UAM_RELATION_TYPE.Width, UAM_RELATION_TYPE.Height]);
assert.deepEqual([...CONTAINER_SIZE_RELATION_TYPES], [14, 15]);
assert.deepEqual([...CONTAINER_CENTER_RELATION_TYPES], [UAM_RELATION_TYPE.Center_Center, UAM_RELATION_TYPE.Middle_Middle]);
assert.deepEqual([...CONTAINER_CENTER_RELATION_TYPES], [3, 10]);
assert.equal(uamRelationTypeToPopupName(14), "11", "Width (UAM 14) must map to RelationTypePopup child '11'.");
assert.equal(uamRelationTypeToPopupName(15), "23", "Height (UAM 15) must map to RelationTypePopup child '23'.");
assert.equal(uamRelationTypeToPopupName(10), "15", "Middle_Middle (UAM 10) must map to RelationTypePopup child '15'.");
assert.equal(uamRelationTypeToPopupName(7), "12", "Top_Top (UAM 7) must map to RelationTypePopup child '12'.");
assert.equal(uamRelationTypeToPopupName(19), "10", "RightExt_Right (UAM 19) must map to RelationTypePopup child '10'.");
assert.equal(uamRelationTypeToPopupName(23), "22", "BottomExt_Bottom (UAM 23) must map to RelationTypePopup child '22'.");

// Verify real sample assets from uam-baseline.json render accurate native labels.
const transitionPkg = baseline.packages.find((candidate) => candidate.name === "Transition");
const bossComponent = transitionPkg.resources.find((resource) => resource.name === "BOSS");
const bossN4Model = getDisplayNodeRelationModel(baseline, {
    packageId: transitionPkg.id,
    componentResourceId: bossComponent.id,
    displayNodeId: "n4",
});
assert.equal(
    formatRelationSummaryZh(bossN4Model.relations),
    "左右居中, 上下居中",
    "Transition/BOSS n4 (center-center,middle-middle) must display '左右居中, 上下居中' rather than mis-mapped labels.",
);
const basicsPkg = baseline.packages.find((candidate) => candidate.name === "Basics");
const dropdown2 = basicsPkg.resources.find((resource) => resource.name === "Dropdown2");
const dropdownN0Model = getDisplayNodeRelationModel(baseline, {
    packageId: basicsPkg.id,
    componentResourceId: dropdown2.id,
    displayNodeId: "n0",
});
assert.equal(
    formatRelationSummaryZh(dropdownN0Model.relations),
    "宽→宽, 高→高",
    "Basics/Dropdown2 n0 (width-width,height-height) must display '宽→宽, 高→高'.",
);
assert.equal(
    formatRelationSummaryZh(dropdown2.component.relations),
    "宽→宽, 高→高",
    "Basics/Dropdown2 component-level relation must also format accurately as '宽→宽, 高→高'.",
);

// Verify native RelationLabel.as click state machine & row retarget helpers.
assert.equal(toggleRelationTitleState(undefined), false);
assert.equal(toggleRelationTitleState(false), undefined);
assert.equal(toggleRelationTitleState(true), undefined);
assert.equal(toggleRelationPercentState(undefined), true);
assert.equal(toggleRelationPercentState(false), true);
assert.equal(toggleRelationPercentState(true), false);
assert.deepEqual(
    replaceRelationsForTarget(
        [
            { targetNodeId: "", type: 3, usePercent: false },
            { targetNodeId: "n1", type: 0, usePercent: false },
        ],
        "",
        [
            { type: 14, usePercent: false },
            { type: 15, usePercent: true },
        ],
    ),
    [
        { targetNodeId: "", type: 14, usePercent: false },
        { targetNodeId: "", type: 15, usePercent: true },
        { targetNodeId: "n1", type: 0, usePercent: false },
    ],
);
assert.deepEqual(
    retargetRelationsRow(
        [
            { targetNodeId: "n1", type: 0, usePercent: false },
            { targetNodeId: "n2", type: 0, usePercent: false },
            { targetNodeId: "n1", type: 7, usePercent: true },
        ],
        "n1",
        "n2",
    ),
    [
        { targetNodeId: "n2", type: 0, usePercent: false },
        { targetNodeId: "n2", type: 7, usePercent: true },
    ],
);

// Verify native object picking candidate validation rules (relations + mask/hitTestSource).
assert.equal(snapshotNodeTypeToKind("GImage"), "image");
assert.equal(snapshotNodeTypeToKind("GGraph"), "graph");
assert.equal(snapshotNodeTypeToKind("GTextField"), "text");
assert.equal(
    validateObjectPickCandidate(null, {}).ok,
    false,
    "Confirming object pick without any selected candidate must fail validation.",
);
assert.equal(
    validateObjectPickCandidate({ id: "n11", name: "n11", kind: "image" }, { excludeNodeId: "n11" }).ok,
    false,
    "Relation object pick must reject picking the element itself.",
);
assert.equal(
    validateObjectPickCandidate({ id: "n10", name: "n10", kind: "image" }, { disallowedNodeIds: ["n10"] }).ok,
    false,
    "Adding a sibling relation must reject targets that already have a relation row.",
);
assert.equal(
    validateObjectPickCandidate({ id: "n10", name: "n10", kind: "text" }, { allowedKinds: ["image", "graph"] }).ok,
    false,
    "Component mask/hitTestSource pick must reject non-image/non-graph elements.",
);
assert.equal(
    validateObjectPickCandidate({ id: "n9", name: "n9", kind: "image" }, { allowedKinds: ["image", "graph"] }).ok,
    true,
    "Component mask/hitTestSource pick must accept image elements.",
);
assert.equal(
    validateObjectPickCandidate({ id: "n5", name: "n5", kind: "graph" }, { allowedKinds: ["image", "graph"] }).ok,
    true,
    "Component mask/hitTestSource pick must accept graph elements.",
);

// Verify OpenFairyGUI 0.12.0 component root relations transaction & inverse undo.
const componentSelector = { packageId: pkg.id, componentResourceId: component.id };
const compRelations = [
    { targetNodeId: "n10", type: UAM_RELATION_TYPE.Width, usePercent: false },
    { targetNodeId: "n10", type: UAM_RELATION_TYPE.BottomExt_Bottom, usePercent: false },
];
const preparedCompRel = prepareSetComponentRelations(baseline, componentSelector, compRelations);
assert.equal(preparedCompRel.ok, true, JSON.stringify(preparedCompRel));
if (!preparedCompRel.ok) throw new Error(preparedCompRel.message);
const updatedCompProject = applyUamTransaction(baseline, [preparedCompRel.transaction.operation]);
const updatedComp = updatedCompProject.packages
    .find((candidate) => candidate.id === pkg.id).resources
    .find((resource) => resource.id === component.id).component;
assert.deepEqual(updatedComp.relations, compRelations);
const restoredCompProject = applyUamTransaction(updatedCompProject, [preparedCompRel.transaction.inverseOperation]);
const restoredComp = restoredCompProject.packages
    .find((candidate) => candidate.id === pkg.id).resources
    .find((resource) => resource.id === component.id).component;
assert.deepEqual(restoredComp.relations || [], component.component.relations || []);
assert.equal(
    prepareSetComponentRelations(baseline, componentSelector, [
        { targetNodeId: "", type: UAM_RELATION_TYPE.Width, usePercent: false },
    ]).code,
    "invalid_component_relation_target",
);

console.log(JSON.stringify({
    ok: true,
    selector,
    relations,
    operations: prepared.transaction.operations.map((operation) => operation.kind),
    inverseRestored: restoredNode.relations.length === 0,
    mappedRelationTypes: RELATION_TYPE_DEFINITIONS.length,
}));
