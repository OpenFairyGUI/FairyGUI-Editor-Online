import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { importTypeScriptModule } from "../import-typescript-module.mjs";

const {
    InspectorController,
    resolveAspectLockedSize,
} = await importTypeScriptModule("src/editor/ui/InspectorController.ts");
const { normalizeProjectSnapshot } = await importTypeScriptModule("src/editor/services/ProjectSnapshotLoader.ts");
const { stepEditorNumericValue } = await importTypeScriptModule("src/editor/runtime/DesktopNumericStep.ts");
const {
    applyDisplayNodeProps,
    createInverseDisplayNodeProps,
    validateSetDisplayNodeProps,
} = await importTypeScriptModule("src/editor/commands/DisplayNodePropsLogic.ts");
const { prepareGroupDisplayNodes } = await importTypeScriptModule(
    "src/editor/commands/HighRiskAuthoringTransactions.ts",
);

const legacySnapshot = {
    project: {},
    packages: [{ components: [{ children: [{ type: "GTextField" }] }] }],
};
normalizeProjectSnapshot(legacySnapshot);
assert.deepEqual(legacySnapshot.packages[0].components[0].customProperties, []);
assert.deepEqual(legacySnapshot.packages[0].components[0].children[0].textProperties.leading, 3);

const inspector = new InspectorController({}, () => undefined, () => undefined);
Object.assign(inspector.fields, {
    x: { numberValue: 11, optionalNumber: 11 },
    y: { numberValue: 12, optionalNumber: 12 },
    width: { numberValue: 30, optionalNumber: 30 },
    height: { numberValue: 40, optionalNumber: 40 },
    minWidth: { numberValue: 2 },
    minHeight: { numberValue: 3 },
    maxWidth: { numberValue: 80 },
    maxHeight: { numberValue: 90 },
    scaleX: { numberValue: 1.5 },
    scaleY: { numberValue: 0.5 },
    skewX: { numberValue: 3 },
    skewY: { numberValue: 4 },
    aspect: { selected: true },
    alpha: { numberValue: 0.5, optionalNumber: 0.5 },
    rotation: { numberValue: 15, optionalNumber: 15 },
    visible: { selected: true },
    touchable: { selected: false },
    grayed: { selected: true },
    multiVisible: { value: "false" },
    multiTouchable: { value: "true" },
    multiGrayed: { value: "" },
    pivotX: { numberValue: 0.25 },
    pivotY: { numberValue: 0.75 },
    pivotAnchor: { selected: true },
    tooltips: { text: "tip" },
    customData: { text: "custom" },
    blendMode: { value: "add" },
    filter: { value: "color" },
});
assert.deepEqual(inspector.readMultiSelectionValues(), {
    ok: true,
    values: {
        x: 11,
        y: 12,
        width: 30,
        height: 40,
        alpha: 0.5,
        rotation: 15,
        visible: false,
        touchable: true,
        grayed: undefined,
    },
});
const textNode = {
    id: "node",
    type: "GTextField",
    x: 1,
    y: 2,
    width: 20,
    height: 10,
    visible: true,
    touchable: false,
    grayed: false,
    alpha: 1,
    rotation: 0,
    aspect: false,
    minSize: { width: 0, height: 0 },
    maxSize: { width: 0, height: 0 },
    scale: { x: 1, y: 1 },
    skew: { x: 0, y: 0 },
    tooltips: "",
    blendMode: "normal",
    filter: "",
    filterData: "1,0,0,0",
    pivotX: 0,
    pivotY: 0,
    pivotAsAnchor: false,
    customData: "",
    text: "Original",
    font: "",
    fontSize: 12,
    color: "#000000",
    textProperties: {
        text: "Original",
        font: "",
        fontSize: 12,
        color: "#000000",
        align: 0,
        vAlign: 0,
        leading: 0,
        letterSpacing: 0,
        autoSize: 0,
        singleLine: false,
        autoClearText: false,
        outlineSoftness: 0,
        underlaySoftness: 0,
        ubbEnabled: false,
        underline: false,
        italic: false,
        bold: false,
        strikethrough: false,
        strokeColor: null,
        strokeSize: 0,
        shadowColor: null,
        shadowOffset: { x: 0, y: 0 },
    },
};
assert.deepEqual(
    inspector.createDisplayNodeCommand({ id: "package" }, { id: "component" }, textNode),
    {
        kind: "setDisplayNodeProps",
        selector: {
            packageId: "package",
            componentResourceId: "component",
            displayNodeId: "node",
        },
        props: {
            position: { x: 11, y: 12 },
            size: { width: 30, height: 40 },
            minSize: { width: 2, height: 3 },
            maxSize: { width: 80, height: 90 },
            scale: { x: 1.5, y: 0.5 },
            skew: { x: 3, y: 4 },
            aspect: true,
            visible: false,
            touchable: true,
            grayed: true,
            alpha: 0.5,
            rotation: 15,
            tooltips: "tip",
            blendMode: "add",
            filter: "color",
            filterData: "1,0,0,0",
            customData: "custom",
            pivot: { x: 0.25, y: 0.75 },
            pivotAsAnchor: true,
        },
    },
);
assert.equal(
    inspector.createDisplayNodeCommand(
        { id: "package" },
        { id: "component" },
        { ...textNode, filterData: "" },
    ).props.filterData,
    "0,0,0,0",
);
inspector.fields.textEditor = {
    text: { title: "Updated" },
    font: { title: "Arial" },
    fontSize: { title: "18" },
    color: "#123456",
    leading: { numberValue: 3 },
    letterSpacing: { numberValue: 2 },
    align: { selectedIndex: 1 },
    verticalAlign: { selectedIndex: 2 },
    autoSize: { selectedIndex: 3 },
    ubbEnabled: { selected: true },
    varsEnabled: { selected: true },
    singleLine: { selected: true },
    bold: { selected: true },
    italic: { selected: false },
    underline: { selected: true },
    strike: { selected: false },
    clearOnPublish: { selected: false },
};
const textCommand = inspector.createDisplayNodeCommand({ id: "package" }, { id: "component" }, textNode);
assert.deepEqual(textCommand.props.text, "Updated");
assert.deepEqual(textCommand.props.font, "Arial");
assert.deepEqual(textCommand.props.fontSize, 18);
assert.deepEqual(textCommand.props.color, "#123456");
assert.deepEqual(textCommand.props.textProperties, {
    ...textNode.textProperties,
    text: "Updated",
    font: "Arial",
    fontSize: 18,
    color: "#123456",
    align: 1,
    vAlign: 2,
    leading: 3,
    letterSpacing: 2,
    autoSize: 3,
    singleLine: true,
    templateVarsEnabled: true,
    ubbEnabled: true,
    underline: true,
    italic: false,
    bold: true,
    strikethrough: false,
});
inspector.fields.width.optionalNumber = 0;
assert.deepEqual(inspector.readMultiSelectionValues(), {
    ok: false,
    message: "Multi-selection width and height must be greater than zero.",
});

// Pillar C: BasicPropsPanel name edit, aspectLocked linkage, GGroup basic subset, numeric stepping
assert.deepEqual(
    resolveAspectLockedSize({ width: 200, height: 100 }, { width: 300, height: 100 }, true),
    { width: 300, height: 150 },
    "Aspect-locked width edit must proportionally update height.",
);
assert.deepEqual(
    resolveAspectLockedSize({ width: 200, height: 100 }, { width: 200, height: 50 }, true),
    { width: 100, height: 50 },
    "Aspect-locked height edit must proportionally update width.",
);
assert.deepEqual(
    resolveAspectLockedSize({ width: 200, height: 100 }, { width: 300, height: 100 }, false),
    { width: 300, height: 100 },
    "Unlocked width edit must leave height unchanged.",
);
assert.equal(stepEditorNumericValue(10, 3, { integer: true, min: 0 }), 13);
assert.equal(stepEditorNumericValue(0.1, 2, { min: 0, max: 1 }), 0.2);
assert.equal(stepEditorNumericValue(0.95, 4, { min: 0, max: 1 }), 1);
assert.equal(stepEditorNumericValue(2, -5, { min: 0 }), 0);

const groupInspector = new InspectorController({}, () => undefined, () => undefined);
Object.assign(groupInspector.fields, {
    name: { text: "btnGroup" },
    x: { numberValue: 50 },
    y: { numberValue: 60 },
    width: { numberValue: 120 },
    height: { numberValue: 80 },
    visible: { selected: true },
    scaleX: { numberValue: 2 },
    rotation: { numberValue: 45 },
    pivotX: { numberValue: 0.5 },
});
const groupNode = {
    ...textNode,
    id: "g1",
    name: "n1",
    type: "GGroup",
    x: 10,
    y: 20,
    width: 100,
    height: 40,
    visible: true,
};
assert.deepEqual(
    groupInspector.createDisplayNodeCommand({ id: "package" }, { id: "component" }, groupNode).props,
    {
        name: "btnGroup",
        position: { x: 50, y: 60 },
        size: { width: 120, height: 80 },
        visible: false,
    },
    "GGroup BasicPropsPanel command must only emit group-supported fields (name, position, size, visible).",
);

const renameSnapshot = {
    packages: [{
        id: "package",
        components: [{ id: "component", children: [textNode] }],
    }],
};
const renameCmd = {
    kind: "setDisplayNodeProps",
    selector: { packageId: "package", componentResourceId: "component", displayNodeId: "node" },
    props: { name: "title" },
};
assert.equal(validateSetDisplayNodeProps(renameSnapshot, renameCmd), null);
assert.equal(
    validateSetDisplayNodeProps(renameSnapshot, { ...renameCmd, props: { name: "   " } })?.code,
    "invalid_name",
);
const mutableNode = structuredClone({ ...textNode, name: "n0" });
const inverseName = createInverseDisplayNodeProps(mutableNode, { name: "title" });
applyDisplayNodeProps(mutableNode, { name: "title" });
assert.equal(mutableNode.name, "title");
applyDisplayNodeProps(mutableNode, inverseName);
assert.equal(mutableNode.name, "n0");

// Verify live OpenFairyGUI 0.10.0 UAM accepts BasicPropsPanel name edit and GGroup basic subset
const baselineReport = JSON.parse(await readFile(
    path.resolve("assets/resources/editor/runtime/uam-baseline.json"),
    "utf8",
));
const { applyUamTransaction } = await import(pathToFileURL(path.resolve(
    "assets/resources/editor/runtime/openfairygui-backend-browser.js",
)).href);
const liveOwner = { packageId: "rbw1tv9t", componentResourceId: "kcy10" };
const renamedProject = applyUamTransaction(structuredClone(baselineReport.uamProject), [{
    opId: "op-rename-basic",
    kind: "setDisplayNodeProps",
    selector: { ...liveOwner, displayNodeId: "n12" },
    props: { name: "title" },
}]);
const findLiveNode = (project, id) => project.packages.find((pkg) => pkg.id === liveOwner.packageId).resources
    .find((resource) => resource.id === liveOwner.componentResourceId).component.displayList
    .find((node) => node.id === id);
assert.equal(findLiveNode(renamedProject, "n12").name, "title");

const groupPrep = prepareGroupDisplayNodes(baselineReport.uamProject, [
    { ...liveOwner, displayNodeId: "n8" },
    { ...liveOwner, displayNodeId: "n9" },
]);
assert.equal(groupPrep.ok, true);
const projectWithGroup = applyUamTransaction(structuredClone(baselineReport.uamProject), groupPrep.transaction.operations);
const liveGroupId = groupPrep.transaction.operation.node.id;
const editedGroupProject = applyUamTransaction(structuredClone(projectWithGroup), [{
    opId: "op-group-basic",
    kind: "setDisplayNodeProps",
    selector: { ...liveOwner, displayNodeId: liveGroupId },
    props: {
        name: "panelGroup",
        position: { x: 42, y: 84 },
        size: { width: 160, height: 90 },
        visible: false,
    },
}]);
const liveGroup = findLiveNode(editedGroupProject, liveGroupId);
assert.equal(liveGroup.name, "panelGroup");
assert.deepEqual(liveGroup.position, { x: 42, y: 84 });
assert.deepEqual(liveGroup.size, { width: 160, height: 90 });
assert.equal(liveGroup.visible, false);

console.log(JSON.stringify({
    ok: true,
    inspectorReaders: 10,
}));
