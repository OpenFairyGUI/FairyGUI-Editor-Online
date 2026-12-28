import assert from "node:assert/strict";
import { importTypeScriptModule } from "../import-typescript-module.mjs";

const {
    prepareCreateTransition,
    prepareRenameTransition,
} = await importTypeScriptModule(
    "src/editor/commands/HighRiskAuthoringTransactions.ts",
);

const project = {
    packages: [{
        id: "pkg",
        resources: [{
            id: "component",
            kind: "component",
            component: {
                displayList: [],
                controllers: [{
                    name: "page",
                    actions: [{ actionType: 0, transitionName: "t0" }],
                }],
                transitions: [
                    {
                        name: "t0",
                        autoPlay: false,
                        items: [{ actionType: 10, targetNodeId: "", startValue: ["t0"] }],
                    },
                    {
                        name: "t2",
                        autoPlay: true,
                        items: [{ actionType: 10, targetNodeId: "", startValue: ["t0"] }],
                    },
                ],
            },
        }],
    }, {
        id: "outer",
        resources: [{
            id: "host",
            kind: "component",
            component: {
                displayList: [{
                    id: "child",
                    kind: "component",
                    resource: { packageId: "pkg", resourceId: "component" },
                }],
                transitions: [{
                    name: "outerTransition",
                    items: [{ actionType: 10, targetNodeId: "child", startValue: ["t0"] }],
                }],
            },
        }],
    }],
};

const prepared = prepareCreateTransition(project, {
    packageId: "pkg",
    componentResourceId: "component",
});
assert.equal(prepared.ok, true);
if (!prepared.ok) throw new Error(prepared.message);
assert.equal(prepared.transaction.operation.kind, "addTransition");
assert.equal(prepared.transaction.operation.selector.transitionName, "t1");
assert.deepEqual(prepared.transaction.operation.transition, {
    name: "t1",
    autoPlay: false,
    items: [],
});
assert.equal(prepared.transaction.inverseOperation.kind, "removeTransition");
assert.equal(prepared.transaction.inverseOperation.selector.transitionName, "t1");
assert.equal(prepareCreateTransition(project, {
    packageId: "pkg",
    componentResourceId: "missing",
}).ok, false);

const renamed = prepareRenameTransition(project, {
    packageId: "pkg",
    componentResourceId: "component",
}, "t0", "renamed");
assert.equal(renamed.ok, true);
if (!renamed.ok) throw new Error(renamed.message);
assert.equal(renamed.transaction.operation.kind, "renameTransition");
assert.equal(renamed.transaction.operation.selector.transitionName, "t0");
assert.equal(renamed.transaction.operation.newName, "renamed");
assert.equal(renamed.transaction.inverseOperation.kind, "renameTransition");
assert.equal(renamed.transaction.inverseOperation.selector.transitionName, "renamed");
assert.equal(renamed.transaction.inverseOperation.newName, "t0");
assert.equal(prepareRenameTransition(project, {
    packageId: "pkg",
    componentResourceId: "component",
}, "t0", "t2").ok, false);

console.log("Desktop transition list verification passed.");
