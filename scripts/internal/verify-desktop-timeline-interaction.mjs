import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { importTypeScriptModule } from "../import-typescript-module.mjs";

const {
    createTransitionItemModel,
    getTransitionItemModel,
    getTransitionModel,
    prepareAddTransitionItemModel,
    prepareDuplicateTransitionItem,
    prepareRemoveTransitionItem,
    prepareUpdateTransition,
    prepareUpdateTransitionItemModel,
    prepareUpdateTransitionItemTiming,
} = await importTypeScriptModule(
    "src/editor/commands/HighRiskAuthoringTransactions.ts",
);
const { applyUamTransaction } = await import(pathToFileURL(path.resolve(
    process.argv[2] ?? "assets/resources/editor/runtime/openfairygui-backend-browser.js",
)).href);
const baseline = JSON.parse(
    await readFile("assets/resources/editor/runtime/uam-baseline.json", "utf8"),
).uamProject;
const selector = { packageId: "c0hnre6o", componentResourceId: "espx1h" };
const original = structuredClone(baseline);
const prepared = prepareUpdateTransitionItemTiming(
    baseline,
    selector,
    "t0",
    1,
    { time: 12, duration: 144, tween: true },
);

assert.equal(prepared.ok, true);
assert.deepEqual(baseline, original, "preparing a drag must not mutate the live project");
assert.equal(prepared.transaction.operation.kind, "updateTransition");
assert.deepEqual(prepared.transaction.operation.selector, {
    ...selector,
    transitionName: "t0",
});
assert.deepEqual(
    prepared.transaction.operation.transition.items[1],
    {
        ...prepared.transaction.inverseOperation.transition.items[1],
        time: 12,
        duration: 144,
    },
);
assert.equal(
    prepareUpdateTransitionItemTiming(
        baseline,
        selector,
        "t0",
        1,
        { time: -1, duration: 144, tween: true },
    ).code,
    "invalid_transition_item_timing",
);
assert.equal(
    prepareUpdateTransitionItemTiming(
        baseline,
        { packageId: "c0hnre6o", componentResourceId: "lvxry" },
        "t0",
        1,
        { time: 1, duration: 12, tween: true },
    ).code,
    "transition_dangling_target",
    "editing must retain the existing dangling-target preflight guard",
);

const duplicate = prepareDuplicateTransitionItem(baseline, selector, "t0", 1);
assert.equal(duplicate.ok, true);
const duplicatedProject = applyUamTransaction(
    structuredClone(baseline),
    [duplicate.transaction.operation],
);
const findTransition = (project) => project.packages
    .find((pkg) => pkg.id === selector.packageId).resources
    .find((resource) => resource.id === selector.componentResourceId).component.transitions
    .find((transition) => transition.name === "t0");
const baselineTransition = findTransition(baseline);
const duplicatedTransition = findTransition(duplicatedProject);
assert.equal(duplicatedTransition.items.length, baselineTransition.items.length + 1);
assert.equal(
    duplicatedTransition.items[2].time,
    baselineTransition.items[1].time + Math.max(1, baselineTransition.items[1].duration),
);
const duplicateRestored = applyUamTransaction(
    duplicatedProject,
    [duplicate.transaction.inverseOperation],
);
assert.deepEqual(findTransition(duplicateRestored), baselineTransition);

const remove = prepareRemoveTransitionItem(baseline, selector, "t0", 1);
assert.equal(remove.ok, true);
assert.equal(remove.transaction.operation.transition.items.length, baselineTransition.items.length - 1);

const addedItem = createTransitionItemModel(14, baselineTransition.items[0].targetNodeId, 6);
addedItem.startValue = ["Typed timeline text"];
const add = prepareAddTransitionItemModel(baseline, selector, "t0", addedItem);
assert.equal(add.ok, true);
assert.equal(add.transaction.operation.transition.items.length, baselineTransition.items.length + 1);
assert.deepEqual(add.transaction.operation.transition.items.at(-1), addedItem);
assert.equal(
    prepareAddTransitionItemModel(baseline, selector, "t0", {
        ...addedItem,
        tween: true,
    }).code,
    "invalid_transition_item_model",
    "non-tween transition action types must reject tween state",
);

const soundItem = createTransitionItemModel(9, "", 8);
soundItem.startValue = ["ui://c0hnre6olvxrs", "75"];
const addSound = prepareAddTransitionItemModel(baseline, selector, "t0", soundItem);
assert.equal(addSound.ok, true);
assert.deepEqual(addSound.transaction.operation.transition.items.at(-1).startValue, soundItem.startValue);
assert.equal(
    prepareAddTransitionItemModel(baseline, selector, "t0", {
        ...soundItem,
        startValue: ["", "75"],
    }).code,
    "invalid_transition_item_model",
);
assert.equal(
    prepareAddTransitionItemModel(baseline, selector, "t0", {
        ...soundItem,
        startValue: ["ui://c0hnre6olvxrs", "101"],
    }).code,
    "invalid_transition_item_model",
);

const editedItem = getTransitionItemModel(baseline, selector, "t0", 1);
editedItem.startValue = ["42", "24"];
editedItem.endValue = ["84", "48"];
editedItem.easeType = 31;
editedItem.path = "2,0,0,14,8,28,16,1,0,42,24";
editedItem.customEasePath = "2,0,0,0.5375,0.28,0.7575,0.865,1,0,1,1";
const edit = prepareUpdateTransitionItemModel(baseline, selector, "t0", 1, editedItem);
assert.equal(edit.ok, true);
assert.deepEqual(edit.transaction.operation.transition.items[1].startValue, ["42", "24"]);
assert.equal(edit.transaction.operation.transition.items[1].easeType, 31);
assert.equal(edit.transaction.operation.transition.items[1].path, editedItem.path);
assert.equal(edit.transaction.operation.transition.items[1].customEasePath, editedItem.customEasePath);
assert.equal(
    prepareUpdateTransitionItemModel(baseline, selector, "t0", 1, {
        ...editedItem,
        path: "M0,0 L1,1",
    }).code,
    "invalid_transition_item_model",
    "motion paths must use FairyGUI GPathPoint data",
);
assert.equal(
    prepareUpdateTransitionItemModel(baseline, selector, "t0", 1, {
        ...editedItem,
        customEasePath: "2,0,0,0.25,0.1,0.25,1,1,0,2,1",
    }).code,
    "invalid_transition_item_model",
    "custom ease must end at 1,1",
);
assert.equal(
    prepareUpdateTransitionItemModel(baseline, selector, "t0", 1, {
        ...editedItem,
        startValue: "invalid",
    }).code,
    "invalid_transition_item_model",
);

const propsUpdate = prepareUpdateTransition(baseline, selector, "t0", {
    fps: 60,
    autoPlay: true,
    autoPlayTimes: -1,
    autoPlayDelay: 0.5,
    options: 5,
});
assert.equal(propsUpdate.ok, true);
assert.equal(propsUpdate.transaction.operation.transition.fps, 60);
assert.equal(propsUpdate.transaction.operation.transition.autoPlay, true);
assert.equal(propsUpdate.transaction.operation.transition.autoPlayTimes, -1);
assert.equal(propsUpdate.transaction.operation.transition.autoPlayDelay, 0.5);
assert.equal(propsUpdate.transaction.operation.transition.options, 5);
const propsUpdatedProject = applyUamTransaction(baseline, [propsUpdate.transaction.operation]);
const updatedTransition = getTransitionModel(propsUpdatedProject, selector, "t0");
assert.equal(updatedTransition.fps, 60);
assert.equal(updatedTransition.autoPlay, true);
assert.equal(updatedTransition.autoPlayTimes, -1);
assert.equal(updatedTransition.autoPlayDelay, 0.5);
assert.equal(updatedTransition.options, 5);
const propsRestoredProject = applyUamTransaction(propsUpdatedProject, [propsUpdate.transaction.inverseOperation]);
assert.deepEqual(
    getTransitionModel(propsRestoredProject, selector, "t0"),
    getTransitionModel(original, selector, "t0"),
    "Transition properties inverse must restore original transition.",
);
assert.equal(
    prepareUpdateTransition(baseline, selector, "t0", { fps: 0 }).code,
    "invalid_transition_model",
);
assert.equal(
    prepareUpdateTransition(baseline, selector, "t0", { options: 8 }).code,
    "invalid_transition_model",
);

const {
    evaluateCustomEaseProgress,
    evaluateEaseProgress,
    evaluateTransitionAtFrame,
    evaluateTransitionPathPoint,
    groupTimelineTracks,
} = await importTypeScriptModule("src/editor/runtime/AuthoringTransitionPreview.ts");

const tracks = groupTimelineTracks(
    [
        { transitionName: "t0", itemIndex: 0, targetNodeId: "n1", actionType: 0, time: 12, duration: 10, tween: true },
        { transitionName: "t0", itemIndex: 1, targetNodeId: "n1", actionType: 4, time: 0, duration: 10, tween: true },
        { transitionName: "t0", itemIndex: 2, targetNodeId: "n1", actionType: 0, time: 0, duration: 10, tween: true },
    ],
    new Map([["n1", "hero"]]),
);
assert.equal(tracks.length, 2, "Items with same (targetNodeId, actionType) must group into one track.");
assert.equal(tracks[0].targetName, "hero");
assert.equal(tracks[0].actionLabel, "位置");
assert.deepEqual(tracks[0].items.map((item) => item.itemIndex), [2, 0]);
assert.equal(tracks[1].actionLabel, "透明度");

assert.equal(evaluateEaseProgress(0, 0.5), 0.5);
assert.equal(evaluateEaseProgress(4, 0.5), 0.25);

const previewTransition = {
    fps: 24,
    items: [
        {
            targetNodeId: "n1",
            actionType: 0,
            time: 0,
            duration: 10,
            tween: true,
            startValue: ["0", "100"],
            endValue: ["100", "200"],
            easeType: 0,
            repeat: 0,
            yoyo: false,
        },
        {
            targetNodeId: "n1",
            actionType: 6,
            time: 0,
            duration: 10,
            tween: true,
            startValue: ["#000000"],
            endValue: ["#ffffff"],
            easeType: 0,
            repeat: 0,
            yoyo: false,
        },
        {
            targetNodeId: "n1",
            actionType: 8,
            time: 6,
            duration: 0,
            tween: false,
            startValue: ["false"],
            endValue: [],
            easeType: 0,
        },
    ],
};
const frame5 = evaluateTransitionAtFrame(previewTransition, 5, new Map()).get("n1");
assert.equal(frame5.x, 50);
assert.equal(frame5.y, 150);
assert.equal(frame5.color, "#808080");
assert.equal(frame5.visible, undefined, "Future keyframe at frame 6 must not affect frame 5.");
const frame6 = evaluateTransitionAtFrame(previewTransition, 6, new Map()).get("n1");
assert.equal(frame6.x, 60);
assert.equal(frame6.visible, false);

// P3: Cubic/Quadratic Bezier path evaluation, Custom ease (31), Elastic/Bounce easing, Shake (11), and ColorFilter (12)
const cubicMid = evaluateTransitionPathPoint("2,0,0,0,100,100,100,1,0,100,0", 0.5);
assert.ok(cubicMid && Math.abs(cubicMid[0] - 50) < 0.01 && Math.abs(cubicMid[1] - 75) < 0.01, "Cubic Bezier path must evaluate curve peak.");
const quadMid = evaluateTransitionPathPoint("1,0,0,50,100,0,100,0", 0.5);
assert.ok(quadMid && Math.abs(quadMid[0] - 50) < 0.01 && Math.abs(quadMid[1] - 50) < 0.01, "Quadratic Bezier path must evaluate control midpoint.");
const customEaseMid = evaluateCustomEaseProgress("2,0,0,0.25,0.1,0.25,1,1,0,1,1", 0.5);
assert.ok(customEaseMid !== null && customEaseMid > 0.7 && customEaseMid < 0.9, `Custom ease curve must evaluate CSS ease-out y(0.5), got ${customEaseMid}`);
assert.equal(evaluateEaseProgress(31, 0.5, "2,0,0,0.25,0.1,0.25,1,1,0,1,1"), customEaseMid);
assert.ok(evaluateEaseProgress(29, 0.5) > 0.5, "Bounce.Out easing must evaluate standard bounce curve.");
assert.ok(Math.abs(evaluateEaseProgress(23, 1) - 1) < 0.001, "Elastic.Out easing must settle at 1.");

const p3Transition = {
    fps: 24,
    items: [
        { targetNodeId: "n1", actionType: 11, time: 0, duration: 0, tween: false, startValue: ["12", "0.5"], endValue: [] },
        { targetNodeId: "n1", actionType: 12, time: 0, duration: 10, tween: true, startValue: ["0", "0", "0", "0"], endValue: ["0.5", "0.2", "-0.4", "1"], easeType: 0 },
    ],
};
const baseNodeMap = new Map([["n1", { id: "n1", x: 100, y: 200 }]]);
const p3Frame2 = evaluateTransitionAtFrame(p3Transition, 2, baseNodeMap).get("n1");
assert.ok(p3Frame2.x !== 100 || p3Frame2.y !== 200, "Shake action must offset position while active.");
assert.equal(p3Frame2.filterData, "0.1,0.04,-0.08,0.2", "ColorFilter tween must interpolate all 4 channels.");
const p3Frame20 = evaluateTransitionAtFrame(p3Transition, 20, baseNodeMap).get("n1");
assert.equal(p3Frame20.x, undefined, "Shake action must not offset position after duration expires.");
assert.equal(p3Frame20.filterData, "0.5,0.2,-0.4,1");

console.log(JSON.stringify({
    ok: true,
    verified: [
        "timeline drag prepares one public updateTransition operation",
        "timeline item duplicate/remove use one reversible updateTransition",
        "typed timeline item add uses one reversible updateTransition",
        "sound actions require a FairyGUI resource URL and integer volume from 0 to 100",
        "timeline item values, FairyGUI path data, and custom ease are editable through validated UAM JSON",
        "inverse retains the original timing",
        "preparation does not mutate the live project",
        "negative timing is rejected",
        "dangling transition targets remain rejected",
        "track grouping and frame-accurate transition scrubbing preview",
    ],
}, null, 2));
