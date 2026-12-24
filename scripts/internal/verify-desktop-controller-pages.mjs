import assert from "node:assert/strict";
import { importTypeScriptModule } from "../import-typescript-module.mjs";

const {
    createControllerActionDraft,
    insertControllerPageDraft,
    moveControllerActionDraft,
    moveControllerPageDraft,
    prepareUpdateControllerModel,
    prepareCreateController,
    removeControllerActionDraft,
    removeControllerPageDraft,
} = await importTypeScriptModule("src/editor/commands/HighRiskAuthoringTransactions.ts");

const originalController = {
    name: "page",
    selectedIndex: 1,
    autoRadioGroupDepth: false,
    alias: "",
    exported: false,
    homePageType: "default",
    homePage: "",
    pages: [
        { id: "0", name: "up", remark: "" },
        { id: "1", name: "down", remark: "" },
        { id: "2", name: "over", remark: "" },
    ],
    actions: [],
};
const project = {
    packages: [{
        id: "pkg",
        resources: [{
            id: "component",
            kind: "component",
            component: {
                controllers: [
                    structuredClone(originalController),
                    {
                        ...structuredClone(originalController),
                        name: "target",
                        selectedIndex: 0,
                        pages: [{ id: "target-page", name: "target page", remark: "" }],
                    },
                ],
                transitions: [{ name: "t0", items: [] }],
                displayList: [{
                    id: "node",
                    kind: "text",
                    gears: [{
                        kind: "xy",
                        controllerName: "page",
                        states: [{ pageId: "1", value: { x: 0, y: 0 } }],
                    }],
                }],
            },
        }],
    }],
};
const selector = { packageId: "pkg", componentResourceId: "component" };

const emptyControllerProject = structuredClone(project);
emptyControllerProject.packages[0].resources[0].component.controllers = [];
const createPrepared = prepareCreateController(emptyControllerProject, selector);
assert.equal(createPrepared.ok, true);
assert.equal(createPrepared.transaction.operation.kind, "addController");
assert.equal(createPrepared.transaction.operation.controller.pages.length, 2);
assert.equal(createPrepared.transaction.inverseOperation.kind, "removeController");

const draft = structuredClone(originalController);
const insertedId = insertControllerPageDraft(draft, 1);
assert.equal(insertedId, "3");
assert.deepEqual(draft.pages.map((page) => page.id), ["0", "3", "1", "2"]);
assert.equal(draft.selectedIndex, 1);
draft.pages[1].name = "pressed";
assert.equal(moveControllerPageDraft(draft, insertedId, 1), true);
assert.deepEqual(draft.pages.map((page) => page.id), ["0", "1", "3", "2"]);
assert.equal(draft.selectedIndex, 2);
assert.equal(removeControllerPageDraft(draft, insertedId), true);
assert.deepEqual(draft.pages.map((page) => page.id), ["0", "1", "2"]);
draft.autoRadioGroupDepth = true;

const prepared = prepareUpdateControllerModel(project, selector, "page", draft);
assert.equal(prepared.ok, true);
if (!prepared.ok) throw new Error(prepared.message);
assert.equal(prepared.transaction.operation.kind, "updateController");
assert.equal(prepared.transaction.operation.controller.autoRadioGroupDepth, true);
assert.deepEqual(prepared.transaction.inverseOperation.controller, originalController);

const referencedRemoval = structuredClone(originalController);
assert.equal(removeControllerPageDraft(referencedRemoval, "1"), true);
const rejectedRemoval = prepareUpdateControllerModel(project, selector, "page", referencedRemoval);
assert.equal(rejectedRemoval.ok, false);
assert.equal(rejectedRemoval.code, "controller_page_in_use");

const invalidAction = structuredClone(originalController);
invalidAction.actions = [{
    ...createControllerActionDraft(0),
    fromPageIds: ["missing"],
    transitionName: "t0",
}];
const rejectedAction = prepareUpdateControllerModel(project, selector, "page", invalidAction);
assert.equal(rejectedAction.ok, false);
assert.equal(rejectedAction.code, "invalid_controller_action_pages");

const actionDraft = structuredClone(originalController);
const playTransition = {
    ...createControllerActionDraft(0),
    fromPageIds: ["0"],
    toPageIds: ["1"],
    transitionName: "t0",
    playTimes: 2,
    delay: 0.25,
    stopOnExit: true,
};
const changePage = {
    ...createControllerActionDraft(1),
    controllerName: "target",
    targetPage: "target-page",
};
actionDraft.actions.push(playTransition, changePage);
assert.equal(moveControllerActionDraft(actionDraft, 1, -1), true);
assert.deepEqual(actionDraft.actions.map((action) => action.actionType), [1, 0]);
assert.equal(removeControllerActionDraft(actionDraft, 0), true);
assert.deepEqual(actionDraft.actions, [playTransition]);
const preparedAction = prepareUpdateControllerModel(project, selector, "page", actionDraft);
assert.equal(preparedAction.ok, true);
if (!preparedAction.ok) throw new Error(preparedAction.message);
assert.equal(preparedAction.transaction.operation.controller.actions[0].transitionName, "t0");

const invalidTarget = structuredClone(originalController);
invalidTarget.actions = [{
    ...createControllerActionDraft(1),
    targetNodeId: "missing",
    controllerName: "target",
    targetPage: "target-page",
}];
const rejectedTarget = prepareUpdateControllerModel(project, selector, "page", invalidTarget);
assert.equal(rejectedTarget.ok, false);
assert.equal(rejectedTarget.code, "invalid_controller_action_target");

const malformedAction = structuredClone(originalController);
malformedAction.actions = [null];
const rejectedMalformedAction = prepareUpdateControllerModel(project, selector, "page", malformedAction);
assert.equal(rejectedMalformedAction.ok, false);
assert.equal(rejectedMalformedAction.code, "invalid_controller_actions");

const singlePage = {
    ...structuredClone(originalController),
    pages: [{ id: "0", name: "only", remark: "" }],
    selectedIndex: 0,
};
assert.equal(removeControllerPageDraft(singlePage, "0"), false);

const {
    evaluateComponentGearsForPreview,
    resolveComponentPreviewControllerPages,
} = await importTypeScriptModule("src/editor/runtime/AuthoringGearPreview.ts");

const previewComponent = {
    controllers: [
        {
            name: "c1",
            selectedIndex: 0,
            pages: [{ id: "0", name: "normal" }, { id: "1", name: "active" }],
        },
        {
            name: "c2",
            selectedIndex: 0,
            pages: [{ id: "a", name: "off" }, { id: "b", name: "on" }],
        },
    ],
    displayList: [
        {
            id: "n1",
            kind: "text",
            gears: [
                { kind: "display", controllerName: "c1", pages: ["1"] },
                { kind: "display2", controllerName: "c2", pages: ["b"], condition: "1" },
                {
                    kind: "xy",
                    controllerName: "c1",
                    states: [{ pageId: "1", value: { x: 120, y: 80 } }],
                    defaultValue: { x: 10, y: 20 },
                },
                {
                    kind: "look",
                    controllerName: "c1",
                    states: [{ pageId: "1", value: { alpha: 0.5, rotation: 15, grayed: true, touchable: false } }],
                    defaultValue: { alpha: 1, rotation: 0, grayed: false, touchable: true },
                },
                {
                    kind: "text",
                    controllerName: "c1",
                    states: [{ pageId: "1", value: { text: "Active" } }],
                    defaultValue: { text: "Normal" },
                },
                {
                    kind: "color",
                    controllerName: "c1",
                    states: [{ pageId: "1", value: { color: "#ff8800", outlineColor: null } }],
                    defaultValue: { color: "#ffffff", outlineColor: null },
                },
            ],
        },
    ],
};
const page0Map = resolveComponentPreviewControllerPages(previewComponent, new Map([["c1", 0], ["c2", 0]]));
const previewPage0 = evaluateComponentGearsForPreview(previewComponent, page0Map).get("n1");
assert.equal(previewPage0.visible, false, "display + OR display2 must be false when neither page matches.");
assert.equal(previewPage0.x, 10);
assert.equal(previewPage0.text, "Normal");

const pageOrMap = resolveComponentPreviewControllerPages(previewComponent, new Map([["c1", 0], ["c2", 1]]));
const previewOr = evaluateComponentGearsForPreview(previewComponent, pageOrMap).get("n1");
assert.equal(previewOr.visible, true, "OR display2 must make node visible when c2 matches.");

const page1Map = resolveComponentPreviewControllerPages(previewComponent, new Map([["c1", 1], ["c2", 0]]));
const previewPage1 = evaluateComponentGearsForPreview(previewComponent, page1Map).get("n1");
assert.equal(previewPage1.visible, true);
assert.equal(previewPage1.x, 120);
assert.equal(previewPage1.y, 80);
assert.equal(previewPage1.alpha, 0.5);
assert.equal(previewPage1.rotation, 15);
assert.equal(previewPage1.grayed, true);
assert.equal(previewPage1.touchable, false);
assert.equal(previewPage1.text, "Active");
assert.equal(previewPage1.color, "#ff8800");

const uamDisplayComponent = {
    controllers: [
        {
            name: "dayState",
            selectedIndex: 0,
            pages: [{ id: "0", name: "locked" }, { id: "1", name: "claimable" }, { id: "2", name: "claimed" }],
        },
    ],
    displayList: [
        {
            id: "bgNormal",
            kind: "component",
            gears: [{ kind: "display", controllerName: "dayState", visibleOnPageIds: ["0"] }],
        },
        {
            id: "bgHighlight",
            kind: "component",
            gears: [{ kind: "display", controllerName: "dayState", visibleOnPageIds: ["1"] }],
        },
    ],
};
const dayPage0 = resolveComponentPreviewControllerPages(uamDisplayComponent, new Map([["dayState", 0]]));
const dayOverrides0 = evaluateComponentGearsForPreview(uamDisplayComponent, dayPage0);
assert.equal(dayOverrides0.get("bgNormal")?.visible, true, "UAM visibleOnPageIds must show matching page node.");
assert.equal(dayOverrides0.get("bgHighlight")?.visible, false, "UAM visibleOnPageIds must hide non-matching page node.");

const dayPage1 = resolveComponentPreviewControllerPages(uamDisplayComponent, new Map([["dayState", 1]]));
const dayOverrides1 = evaluateComponentGearsForPreview(uamDisplayComponent, dayPage1);
assert.equal(dayOverrides1.get("bgNormal")?.visible, false);
assert.equal(dayOverrides1.get("bgHighlight")?.visible, true);

console.log(JSON.stringify({
    ok: true,
    verified: [
        "page insert with unique id",
        "page reorder preserves selected page",
        "page removal keeps one-page minimum",
        "one reversible updateController model",
        "referenced page removal rejection",
        "dangling controller action page rejection",
        "typed controller action add/reorder/remove",
        "controller action target rejection",
        "malformed controller action rejection",
        "pure-UI live Gear authoring preview evaluator (including UAM visibleOnPageIds)",
    ],
}, null, 2));
