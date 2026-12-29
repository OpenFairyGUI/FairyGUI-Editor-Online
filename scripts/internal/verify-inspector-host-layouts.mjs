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
    prepareSetComponentCustomData,
    prepareSetComponentProperties,
    prepareSetComponentRelations,
    prepareUpdateDisplayNodeGears,
    readComponentProperties,
    readTextProperties,
    rebindTypedGearController,
} = await importTypeScriptModule(
    "src/editor/commands/HighRiskAuthoringTransactions.ts",
);
const { normalizeLatestTransactionOperations } = await importTypeScriptModule(
    "src/editor/services/LatestTransactionNormalizer.ts",
);
const {
    createDisplayNodeSaveTarget,
    createTransactionSaveTarget,
} = await importTypeScriptModule(
    "src/editor/services/BrowserSaveTargetVerifier.ts",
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
    openfairyguiVersion: "0.12.0",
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
    openfairyguiVersion: "0.12.0",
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
const [cmdPanelSrc, inlinePanelsParts, shellSrc] = await Promise.all([
    readFile(path.resolve("src/editor/ui/InspectorCommandPanel.ts"), "utf8"),
    Promise.all([
        "InspectorInlinePanels",
        "InspectorInlineControls",
        "InspectorInlinePopups",
        "InspectorInlineBasicPanels",
        "InspectorInlineListAndComponentPanels",
        "InspectorInlineComponentInstancePanel",
        "InspectorInlineRelationGearPanels",
    ].map((name) => readFile(path.resolve(`src/editor/ui/${name}.ts`), "utf8"))),
    readFile(path.resolve("src/editor/EditorShell.ts"), "utf8"),
]);
const inlinePanelsSrc = inlinePanelsParts.join("\n");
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
assert(cmdPanelSrc.includes('child.name === "commandDisplayPageControllerPanel"'), "InspectorCommandPanel.layout() must include commandDisplayPageControllerPanel.");
assert(!inlinePanelsSrc.includes("OpenFairyGUI 0.11.0 暂未开放"), "Component root relation panel must be unlocked on OpenFairyGUI 0.12.0.");

// 6) OpenFairyGUI 0.12.0 unlocked Inspector transactions: RichText vars/faceDilate, TextInput, component overrides/pageController, root relations & customData
const richTextFixture = structuredClone(baselineReport.uamProject);
let richTextSelector = null;
let textInputSelector = null;
let componentRefSelector = null;
let componentRefTargetCtrl = null;
let componentRefParentCtrl = null;
for (const pkg of richTextFixture.packages) {
    for (const resource of pkg.resources) {
        if (resource.kind !== "component" || !resource.component) continue;
        for (const node of resource.component.displayList || []) {
            if (!richTextSelector && node.kind === "richText") {
                richTextSelector = { packageId: pkg.id, componentResourceId: resource.id, displayNodeId: node.id };
            }
            if (!textInputSelector && node.kind === "textInput") {
                textInputSelector = { packageId: pkg.id, componentResourceId: resource.id, displayNodeId: node.id };
            }
            if (!componentRefSelector && node.kind === "component" && (resource.component.controllers || []).length > 0) {
                const targetPkgId = node.resource?.packageId || pkg.id;
                const targetPkg = richTextFixture.packages.find((candidate) => candidate.id === targetPkgId);
                const targetRes = targetPkg?.resources.find((candidate) => candidate.id === node.resource?.resourceId && candidate.kind === "component");
                const targetCtrl = targetRes?.component?.controllers?.find((ctrl) => (ctrl.pages || []).length > 0);
                if (targetCtrl) {
                    componentRefSelector = { packageId: pkg.id, componentResourceId: resource.id, displayNodeId: node.id };
                    componentRefTargetCtrl = { name: targetCtrl.name, pageId: targetCtrl.pages[0].id };
                    componentRefParentCtrl = resource.component.controllers[0].name;
                }
            }
        }
    }
}
assert(richTextSelector, "Baseline project must contain a richText node.");
assert(textInputSelector, "Baseline project must contain a textInput node.");
assert(componentRefSelector && componentRefTargetCtrl && componentRefParentCtrl, "Baseline project must contain a component reference node with resolvable target/parent controllers.");

// 6a) RichText templateVarsEnabled + faceDilate through LatestTransactionNormalizer
const findNodeBySelector = (project, sel) => project.packages
    .find((p) => p.id === sel.packageId).resources
    .find((r) => r.id === sel.componentResourceId).component.displayList
    .find((n) => n.id === sel.displayNodeId);
const richBefore = findNodeBySelector(richTextFixture, richTextSelector);
const richProps = {
    ...readTextProperties(richBefore),
    templateVarsEnabled: true,
    faceDilate: 0.25,
};
const normalizedRichOps = normalizeLatestTransactionOperations(richTextFixture, [{
    opId: "op-richtext-vars",
    kind: "setDisplayNodeProps",
    selector: richTextSelector,
    props: { textProperties: richProps },
}]);
assert.equal(normalizedRichOps[0].props.textProperties.templateVarsEnabled, true);
assert.equal(normalizedRichOps[0].props.textProperties.faceDilate, 0.25);
assert.equal("demoText" in normalizedRichOps[0].props.textProperties, false);
const richCommitted = applyUamTransaction(structuredClone(richTextFixture), normalizedRichOps);
const richAfter = findNodeBySelector(richCommitted, richTextSelector);
assert.equal(richAfter.templateVarsEnabled, true);
assert.equal(richAfter.faceDilate, 0.25);

// 6a-2) Text edit from InspectorController / TextGraphPropertyEditors combining top-level text/font/fontSize/color + textProperties
let plainTextSelector = null;
for (const pkg of richTextFixture.packages) {
    for (const res of pkg.resources) {
        if (res.kind !== "component" || !res.component) continue;
        for (const node of res.component.displayList || []) {
            if (!plainTextSelector && node.kind === "text") {
                plainTextSelector = { packageId: pkg.id, componentResourceId: res.id, displayNodeId: node.id };
            }
        }
    }
}
assert(plainTextSelector, "Baseline project must contain a plain text node.");
const plainTextBefore = findNodeBySelector(richTextFixture, plainTextSelector);
const combinedTextProps = {
    text: "已修改文本内容",
    font: plainTextBefore.font || "",
    fontSize: Number(plainTextBefore.fontSize || 12),
    color: String(plainTextBefore.color || "#000000"),
    textProperties: {
        ...readTextProperties(plainTextBefore),
        text: "已修改文本内容",
    },
};
const normalizedPlainTextOps = normalizeLatestTransactionOperations(richTextFixture, [{
    opId: "op-plain-text-combined",
    kind: "setDisplayNodeProps",
    selector: plainTextSelector,
    props: combinedTextProps,
}]);
assert.equal("text" in normalizedPlainTextOps[0].props, false, "Normalizer must strip top-level text when textProperties is present.");
assert.equal("font" in normalizedPlainTextOps[0].props, false, "Normalizer must strip top-level font when textProperties is present.");
assert.equal("fontSize" in normalizedPlainTextOps[0].props, false, "Normalizer must strip top-level fontSize when textProperties is present.");
assert.equal("color" in normalizedPlainTextOps[0].props, false, "Normalizer must strip top-level color when textProperties is present.");
assert.equal(normalizedPlainTextOps[0].props.textProperties.text, "已修改文本内容");
const plainTextCommitted = applyUamTransaction(structuredClone(richTextFixture), normalizedPlainTextOps);
assert.equal(findNodeBySelector(plainTextCommitted, plainTextSelector).text, "已修改文本内容");

// End-to-end backend session dirty check for plain text edit + undo
const { BackendRuntime, createBackendHostController } = await import("@openfairygui/backend");
const textEditRuntime = new BackendRuntime();
const textEditHost = createBackendHostController(textEditRuntime);
const textEditOpened = textEditRuntime.openProjectSession({
    project: structuredClone(richTextFixture),
    canonicalProjectPath: "memory://verify-text-edit-dirty",
});
assert.equal(textEditOpened.ok, true, "Backend test session must open.");
const textEditSessionId = textEditOpened.data.sessionId;
const textEditApplied = await textEditRuntime.applyTransaction({
    sessionId: textEditSessionId,
    expectedRevision: textEditOpened.data.revision,
    operations: normalizedPlainTextOps,
    noopPolicy: "ignore",
});
assert.equal(textEditApplied.ok, true, `Combined text edit must succeed in backend: ${textEditApplied.error?.message || ""}`);
assert.equal(textEditApplied.data.dirty, true, "Editing text content must mark the session dirty.");
const dirtyAfterTextEdit = textEditHost.getSessionDirtySummary({ sessionId: textEditSessionId });
assert.equal(dirtyAfterTextEdit.ok, true);
assert.equal(dirtyAfterTextEdit.data.dirty, true);
assert(
    dirtyAfterTextEdit.data.changedResources.some((entry) => (
        entry.kind === "component"
        && entry.packageId === plainTextSelector.packageId
        && entry.resourceId === plainTextSelector.componentResourceId
        && entry.change === "updated"
    )),
    "Editing text content must mark the owning component dirty in session dirty summary.",
);
const normalizedUndoOps = normalizeLatestTransactionOperations(plainTextCommitted, [{
    opId: "op-plain-text-undo",
    kind: "setDisplayNodeProps",
    selector: plainTextSelector,
    props: {
        text: plainTextBefore.text,
        textProperties: readTextProperties(plainTextBefore),
    },
}]);
const textEditUndone = await textEditRuntime.applyTransaction({
    sessionId: textEditSessionId,
    expectedRevision: textEditApplied.data.revision,
    operations: normalizedUndoOps,
    noopPolicy: "ignore",
});
assert.equal(textEditUndone.ok, true, "Undo of combined text edit must succeed.");
const dirtyAfterUndo = textEditHost.getSessionDirtySummary({ sessionId: textEditSessionId });
assert.equal(dirtyAfterUndo.ok, true);
assert.equal(dirtyAfterUndo.data.changedResources.length, 0, "Undoing back to original text must clear component changedResources.");
await textEditRuntime.closeSession({ sessionId: textEditSessionId });

// 6b) TextInput textInputProperties transaction + Save target summary
const nextInputProps = {
    promptText: "Enter name",
    maxLength: 32,
    restrict: "0-9A-Za-z",
    password: true,
    keyboardType: 4,
};
const textInputOp = {
    opId: "op-textinput-props",
    kind: "setDisplayNodeProps",
    selector: textInputSelector,
    props: { textInputProperties: nextInputProps },
};
const textInputCommitted = applyUamTransaction(structuredClone(richTextFixture), [textInputOp]);
const textInputAfter = findNodeBySelector(textInputCommitted, textInputSelector);
assert.equal(textInputAfter.promptText, "Enter name");
assert.equal(textInputAfter.maxLength, 32);
assert.equal(textInputAfter.password, true);
const textInputSaveTarget = createDisplayNodeSaveTarget(textInputCommitted, textInputSelector);
assert(textInputSaveTarget && textInputSaveTarget.kind === "displayNode");
assert.deepEqual(textInputSaveTarget.expected.textInputProperties, nextInputProps);

// 6c) Component propertyOverrides + controllerOverrides + pageController write & clear
const overrideOp = {
    opId: "op-comp-overrides",
    kind: "setDisplayNodeProps",
    selector: componentRefSelector,
    props: {
        propertyOverrides: [{ target: "title", propertyId: 0, value: "OverrideText" }],
        controllerOverrides: `${componentRefTargetCtrl.name},${componentRefTargetCtrl.pageId}`,
        pageController: componentRefParentCtrl,
    },
};
const overrideCommitted = applyUamTransaction(structuredClone(richTextFixture), [overrideOp]);
const overrideNodeAfter = findNodeBySelector(overrideCommitted, componentRefSelector);
assert.deepEqual(overrideNodeAfter.propertyOverrides, [{ target: "title", propertyId: 0, value: "OverrideText" }]);
assert.equal(overrideNodeAfter.controllerOverrides, `${componentRefTargetCtrl.name},${componentRefTargetCtrl.pageId}`);
assert.equal(overrideNodeAfter.pageController, componentRefParentCtrl);
const overrideSaveTarget = createDisplayNodeSaveTarget(overrideCommitted, componentRefSelector);
assert(overrideSaveTarget && overrideSaveTarget.kind === "displayNode");
assert.deepEqual(overrideSaveTarget.expected.propertyOverrides, [{ target: "title", propertyId: 0, value: "OverrideText" }]);
assert.equal(overrideSaveTarget.expected.controllerOverrides, `${componentRefTargetCtrl.name},${componentRefTargetCtrl.pageId}`);
assert.equal(overrideSaveTarget.expected.pageController, componentRefParentCtrl);
const overrideCleared = applyUamTransaction(overrideCommitted, [{
    opId: "op-comp-overrides-clear",
    kind: "setDisplayNodeProps",
    selector: componentRefSelector,
    props: { propertyOverrides: [], controllerOverrides: "", pageController: "" },
}]);
const overrideNodeCleared = findNodeBySelector(overrideCleared, componentRefSelector);
assert.equal(overrideNodeCleared.propertyOverrides, undefined);
assert.equal(overrideNodeCleared.controllerOverrides, undefined);
assert.equal(overrideNodeCleared.pageController, undefined);

// 6d) Component root relations + customData via prepareSetComponentRelations / prepareSetComponentCustomData
const compRelPrep = prepareSetComponentRelations(richTextFixture, liveOwner, [
    { targetNodeId: "n12", type: 14, usePercent: false },
]);
assert.equal(compRelPrep.ok, true, JSON.stringify(compRelPrep));
const compRelCommitted = applyUamTransaction(structuredClone(richTextFixture), [compRelPrep.transaction.operation]);
const compRelTarget = compRelCommitted.packages
    .find((p) => p.id === liveOwner.packageId).resources
    .find((r) => r.id === liveOwner.componentResourceId).component;
assert.deepEqual(compRelTarget.relations, [{ targetNodeId: "n12", type: 14, usePercent: false }]);
const compRelSaveTarget = createTransactionSaveTarget(compRelCommitted, [compRelPrep.transaction.operation]);
assert(compRelSaveTarget && compRelSaveTarget.kind === "transaction");
assert.deepEqual(compRelSaveTarget.expected.value.relations, [{ targetNodeId: "n12", type: 14, usePercent: false }]);
const compRelRestored = applyUamTransaction(compRelCommitted, [compRelPrep.transaction.inverseOperation]);
const compRelRestoredComp = compRelRestored.packages
    .find((p) => p.id === liveOwner.packageId).resources
    .find((r) => r.id === liveOwner.componentResourceId).component;
assert.equal(compRelRestoredComp.relations, undefined);

const compCustomDataPrep = prepareSetComponentCustomData(richTextFixture, liveOwner, "meta=v12");
assert.equal(compCustomDataPrep.ok, true, JSON.stringify(compCustomDataPrep));
const compCustomDataCommitted = applyUamTransaction(structuredClone(richTextFixture), [compCustomDataPrep.transaction.operation]);
const compCustomDataAfter = compCustomDataCommitted.packages
    .find((p) => p.id === liveOwner.packageId).resources
    .find((r) => r.id === liveOwner.componentResourceId).component;
assert.equal(compCustomDataAfter.customData, "meta=v12");
const compCustomDataRestored = applyUamTransaction(compCustomDataCommitted, [compCustomDataPrep.transaction.inverseOperation]);
const compCustomDataRestoredComp = compCustomDataRestored.packages
    .find((p) => p.id === liveOwner.packageId).resources
    .find((r) => r.id === liveOwner.componentResourceId).component;
assert.equal(compCustomDataRestoredComp.customData, "");

console.log(JSON.stringify({
    ok: true,
    inspectorReaders: 15,
    openfairygui012InspectorTransactions: 4,
}));
