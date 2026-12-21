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
const {
    createTypedGearModel,
    displayNodeSupportsGearKind,
    getDisplayNodeGearEditorModel,
    prepareGroupDisplayNodes,
    prepareSetComponentProperties,
    prepareUpdateDisplayNodeGears,
    readComponentProperties,
    rebindTypedGearController,
} = await importTypeScriptModule(
    "src/editor/commands/HighRiskAuthoringTransactions.ts",
);
const {
    DISPLAY_NODE_BLEND_MODES,
    normalizeDisplayNodeBlendMode,
} = await importTypeScriptModule("src/editor/model/EditorCommand.ts");
const { createProjectSnapshotFromUamProject } = await importTypeScriptModule(
    "src/editor/services/UamProjectSnapshotAdapter.ts",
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

// Inspector P0 regressions:
// 1) designImageAlpha 0..100 integer scale contract
const defaultCompProps = readComponentProperties({});
assert.equal(defaultCompProps.designImageAlpha, 50, "Default designImageAlpha must match OpenFairyGUI 0..100 scale (50).");
const validCompPrep = prepareSetComponentProperties(
    baselineReport.uamProject,
    liveOwner,
    { width: 800, height: 600 },
    { ...defaultCompProps, designImageAlpha: 75 },
);
assert.equal(validCompPrep.ok, true);
const updatedCompProject = applyUamTransaction(structuredClone(baselineReport.uamProject), [validCompPrep.transaction.operation]);
const updatedComp = updatedCompProject.packages.find((pkg) => pkg.id === liveOwner.packageId).resources
    .find((resource) => resource.id === liveOwner.componentResourceId).component;
assert.equal(updatedComp.properties.designImageAlpha, 75);
const invalidFloatAlphaPrep = prepareSetComponentProperties(
    baselineReport.uamProject,
    liveOwner,
    { width: 800, height: 600 },
    { ...defaultCompProps, designImageAlpha: 0.5 },
);
assert.equal(invalidFloatAlphaPrep.ok, false, "Fractional 0..1 designImageAlpha must be rejected.");
const invalidHighAlphaPrep = prepareSetComponentProperties(
    baselineReport.uamProject,
    liveOwner,
    { width: 800, height: 600 },
    { ...defaultCompProps, designImageAlpha: 101 },
);
assert.equal(invalidHighAlphaPrep.ok, false, "designImageAlpha > 100 must be rejected.");

// 2) Full 13 UamBlendMode values pass validation, snapshot mapping, and live UAM transaction
assert.equal(DISPLAY_NODE_BLEND_MODES.length, 13);
for (const mode of DISPLAY_NODE_BLEND_MODES) {
    assert.equal(normalizeDisplayNodeBlendMode(mode), mode);
    assert.equal(
        validateSetDisplayNodeProps(renameSnapshot, { ...renameCmd, props: { blendMode: mode } }),
        null,
        `Blend mode ${mode} must pass display-node command validation.`,
    );
}
const customBlendProject = applyUamTransaction(structuredClone(baselineReport.uamProject), [{
    opId: "op-blend-custom1",
    kind: "setDisplayNodeProps",
    selector: { ...liveOwner, displayNodeId: "n12" },
    props: { blendMode: "one_oneminussrcalpha" },
}]);
assert.equal(findLiveNode(customBlendProject, "n12").blendMode, "one_oneminussrcalpha");
const customBlendSnapshot = createProjectSnapshotFromUamProject(customBlendProject, {
    projectPath: "test.fairy",
    openfairyguiVersion: "0.11.0",
    reader: "UamBaseline",
});
const mappedBlendNode = customBlendSnapshot.packages.find((pkg) => pkg.id === liveOwner.packageId)
    .components.find((comp) => comp.id === liveOwner.componentResourceId)
    .children.find((child) => child.id === "n12");
assert.equal(mappedBlendNode.blendMode, "one_oneminussrcalpha", "UamProjectSnapshotAdapter must preserve all 13 UAM blend modes.");

// 3) UamProjectSnapshotAdapter reads real UAM propertyOverrides and controllerOverrides
const projectWithOverrides = structuredClone(baselineReport.uamProject);
const pkg0 = projectWithOverrides.packages.find((pkg) => pkg.id === liveOwner.packageId);
const mainComp = pkg0.resources.find((resource) => resource.id === liveOwner.componentResourceId).component;
const compRefNode = mainComp.displayList.find((node) => node.kind === "component");
assert(compRefNode, "Baseline component must contain a component reference node.");
compRefNode.propertyOverrides = [{ target: "title", propertyId: 0, value: "CustomTitle" }];
compRefNode.controllerOverrides = "c1,1,c2,0";
const overridesSnapshot = createProjectSnapshotFromUamProject(projectWithOverrides, {
    projectPath: "test.fairy",
    openfairyguiVersion: "0.11.0",
    reader: "UamBaseline",
});
const mappedCompRef = overridesSnapshot.packages.find((pkg) => pkg.id === liveOwner.packageId)
    .components.find((comp) => comp.id === liveOwner.componentResourceId)
    .children.find((child) => child.id === compRefNode.id);
assert.deepEqual(mappedCompRef.componentCustomPropertyValues, [{ target: "title", propertyId: 0, value: "CustomTitle" }]);
assert.deepEqual(mappedCompRef.componentControllerPageOverrides, [
    { controllerName: "c1", pageId: "1" },
    { controllerName: "c2", pageId: "0" },
]);

// 4) Button/Label component instance gear support + controller rebind page normalization
assert.equal(displayNodeSupportsGearKind("component", "color", "Button"), true);
assert.equal(displayNodeSupportsGearKind("component", "fontSize", "Button"), true);
assert.equal(displayNodeSupportsGearKind("component", "color", "Label"), true);
assert.equal(displayNodeSupportsGearKind("component", "fontSize", "Label"), true);
assert.equal(displayNodeSupportsGearKind("component", "color", ""), false);
assert.equal(displayNodeSupportsGearKind("component", "fontSize", ""), false);
const gearFixture = {
    packages: [{
        id: "pkg1",
        resources: [
            { kind: "component", id: "btnComp", component: { properties: readComponentProperties({ properties: { extensionType: "Button" } }), displayList: [], controllers: [], transitions: [] } },
            {
                kind: "component",
                id: "hostComp",
                component: {
                    size: { width: 200, height: 100 },
                    properties: readComponentProperties({}),
                    controllers: [
                        { name: "c1", pages: [{ id: "pA", name: "A" }, { id: "pB", name: "B" }] },
                        { name: "c2", pages: [{ id: "x0", name: "Zero" }, { id: "x1", name: "One" }] },
                    ],
                    displayList: [{
                        kind: "component",
                        id: "btnInst",
                        name: "btnInst",
                        resource: { resourceId: "btnComp" },
                        instanceProperties: { extensionType: "Button", titleColor: "#112233", titleFontSize: 20 },
                        gears: [],
                    }],
                },
            },
        ],
    }],
};
const btnSelector = { packageId: "pkg1", componentResourceId: "hostComp", displayNodeId: "btnInst" };
const gearModel = getDisplayNodeGearEditorModel(gearFixture, btnSelector);
assert.equal(gearModel.extensionType, "Button");
const btnColorGear = createTypedGearModel(gearFixture, btnSelector, "color", "c1");
assert.equal(btnColorGear.ok, true);
assert.equal(btnColorGear.gear.defaultValue.color, "#112233");
const btnFontGear = createTypedGearModel(gearFixture, btnSelector, "fontSize", "c1");
assert.equal(btnFontGear.ok, true);
assert.equal(btnFontGear.gear.defaultValue.fontSize, 20);
const reboundColorGear = rebindTypedGearController(btnColorGear.gear, gearModel.controllers[1]);
assert.equal(reboundColorGear.controllerName, "c2");
assert.deepEqual(reboundColorGear.states.map((s) => s.pageId), ["x0"]);
const btnDisplayGear = createTypedGearModel(gearFixture, btnSelector, "display", "c1");
assert.equal(btnDisplayGear.ok, true);
const reboundDisplayGear = rebindTypedGearController(btnDisplayGear.gear, gearModel.controllers[1]);
assert.equal(reboundDisplayGear.controllerName, "c2");
assert.deepEqual(reboundDisplayGear.visibleOnPageIds, ["x0"]);
const gearUpdatePrep = prepareUpdateDisplayNodeGears(gearFixture, btnSelector, [reboundDisplayGear, reboundColorGear, btnFontGear.gear]);
assert.equal(gearUpdatePrep.ok, true, "Rebound Button gears must pass prepareUpdateDisplayNodeGears validation.");

// 5) Static UI wiring guards for P0 fixes
const [cmdPanelSrc, inlinePanelsSrc, shellSrc] = await Promise.all([
    readFile(path.resolve("src/editor/ui/InspectorCommandPanel.ts"), "utf8"),
    readFile(path.resolve("src/editor/ui/InspectorInlinePanels.ts"), "utf8"),
    readFile(path.resolve("src/editor/EditorShell.ts"), "utf8"),
]);
for (const panelName of [
    "commandMovieClipPanel",
    "commandLoader3DPanel",
    "commandTextInputPanel",
    "commandButtonInstancePanel",
    "commandLabelInstancePanel",
    "commandSliderInstancePanel",
    "commandProgressBarInstancePanel",
    "commandComboBoxInstancePanel",
]) {
    assert(cmdPanelSrc.includes(`child.name === "${panelName}"`), `InspectorCommandPanel.layout() must include ${panelName}.`);
}
assert(cmdPanelSrc.includes("for (const panel of this.sectionPanels)"), "InspectorCommandPanel.layout() must resize collapsed section panels.");
assert(inlinePanelsSrc.includes('const LOADER_FILL_TYPE_LABELS = ["无", "等比缩放", "等比缩放匹配高", "等比缩放匹配宽", "自由缩放", "等比缩放无黑边"]'), "Loader/Loader3D fill labels must match LoaderFillType 0..5.");
assert(inlinePanelsSrc.includes('"ui://Builder/GearPropsItem2"'), "Inline gear panel must render GearPropsItem2 for display/display2.");
assert(inlinePanelsSrc.includes("{ integer: true, min: 0, max: 100 }"), "ComDesignPropsPanel alpha must use 0..100 integer range.");
assert(shellSrc.includes("renderResource(resource, this.commandAdapter.getSessionState().liveSession)"), "renderResourceInspector must pass liveSession editable state.");

console.log(JSON.stringify({
    ok: true,
    inspectorReaders: 15,
}));
