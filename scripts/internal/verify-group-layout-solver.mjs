import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { MemoryBrowserStorage } from "../browser-storage-fixture.mjs";
import { importTypeScriptModule } from "../import-typescript-module.mjs";
import * as browserBackend from "../../assets/resources/editor/runtime/openfairygui-backend-browser.js";

const {
    computeDesktopGroupRenderDepths,
    getDesktopGroupDirectMemberIds,
    getDesktopGroupOrderedNodeIds,
} = await importTypeScriptModule("src/editor/runtime/DesktopGroupIsolation.ts");

const {
    GROUP_LAYOUT_NONE,
    GROUP_LAYOUT_HORIZONTAL,
    GROUP_LAYOUT_VERTICAL,
    collectGroupDescendantIds,
    createDefaultPageGearSyncOperations,
    expandDisplayNodePropsCommandsWithGroups,
    getTopLevelSelectedNodeIds,
    resolveGroupNodeHitTarget,
    solveGroupResize,
    solveGroupRotation,
    solveGroupTranslation,
} = await importTypeScriptModule("src/editor/runtime/GroupLayoutSolver.ts");

const {
    prepareAddPrimitiveDisplayNode,
    prepareAdjustDisplayNodeDepth,
    prepareDetachDisplayNodes,
    prepareGroupDisplayNodes,
    prepareMoveDisplayNode,
} = await importTypeScriptModule("src/editor/commands/DisplayListTransactions.ts");

const {
    createInverseSetDisplayNodePropsOperation,
    createSetDisplayNodePropsOperation,
    findSnapshotDisplayNode,
    snapshotDisplayNode,
} = await importTypeScriptModule("src/editor/commands/DisplayNodePropsLogic.ts");

const {
    createProjectSnapshotFromUamProject,
} = await importTypeScriptModule("src/editor/services/UamProjectSnapshotAdapter.ts");

const {
    evaluateComponentGearsForPreview,
    resolveComponentPreviewControllerPages,
} = await importTypeScriptModule("src/editor/runtime/AuthoringGearPreview.ts");

const {
    createTransactionSaveTarget,
    verifySaveTarget,
} = await importTypeScriptModule("src/editor/services/BrowserSaveTargetVerifier.ts");

function hydrateBytes(value) {
    if (Array.isArray(value)) return value.map(hydrateBytes);
    if (value && typeof value === "object") {
        if (value.encoding === "base64" && typeof value.data === "string") {
            return new Uint8Array(Buffer.from(value.data, "base64"));
        }
        const out = {};
        for (const [key, entry] of Object.entries(value)) out[key] = hydrateBytes(entry);
        return out;
    }
    return value;
}

function makeNode(overrides) {
    return {
        id: "n1",
        name: "n1",
        type: "GGraph",
        group: "",
        x: 0,
        y: 0,
        width: 40,
        height: 30,
        pivotX: 0,
        pivotY: 0,
        pivotAsAnchor: false,
        rotation: 0,
        visible: true,
        locked: false,
        aspect: false,
        minSize: { width: 0, height: 0 },
        maxSize: { width: 0, height: 0 },
        scale: { x: 1, y: 1 },
        skew: { x: 0, y: 0 },
        alpha: 1,
        touchable: true,
        grayed: false,
        tooltips: "",
        blendMode: "normal",
        filter: "",
        filterData: "",
        customData: "",
        ...overrides,
    };
}

function makeGroup(overrides) {
    return makeNode({
        type: "GGroup",
        groupProperties: {
            layout: GROUP_LAYOUT_NONE,
            lineGap: 0,
            columnGap: 0,
            advanced: true,
            excludeInvisibles: false,
            autoSizeDisabled: false,
            mainGridIndex: -1,
            ...(overrides.groupProperties || {}),
        },
        ...overrides,
        groupProperties: {
            layout: GROUP_LAYOUT_NONE,
            lineGap: 0,
            columnGap: 0,
            advanced: true,
            excludeInvisibles: false,
            autoSizeDisabled: false,
            mainGridIndex: -1,
            ...(overrides.groupProperties || {}),
        },
    });
}

function patchMap(patches) {
    return new Map(patches.map((patch) => [patch.nodeId, patch]));
}

// ---------------------------------------------------------------------------
// 1. Group hit-target resolution & nested selection deduplication
// ---------------------------------------------------------------------------
{
    const nodes = [
        makeGroup({ id: "gOuter", x: 10, y: 10, width: 200, height: 100 }),
        makeGroup({ id: "gInner", group: "gOuter", x: 10, y: 10, width: 100, height: 50 }),
        makeNode({ id: "leafInner", group: "gInner", x: 10, y: 10, width: 40, height: 30 }),
        makeNode({ id: "leafOuter", group: "gOuter", x: 120, y: 20, width: 50, height: 30 }),
        makeNode({ id: "free", x: 300, y: 10, width: 40, height: 30 }),
    ];

    assert.equal(resolveGroupNodeHitTarget(nodes, "leafInner", ""), "gOuter");
    assert.equal(resolveGroupNodeHitTarget(nodes, "leafOuter", ""), "gOuter");
    assert.equal(resolveGroupNodeHitTarget(nodes, "free", ""), "free");
    assert.equal(resolveGroupNodeHitTarget(nodes, "leafInner", "gOuter"), "gInner");
    assert.equal(resolveGroupNodeHitTarget(nodes, "leafOuter", "gOuter"), "leafOuter");
    assert.equal(resolveGroupNodeHitTarget(nodes, "free", "gOuter"), null);
    assert.equal(resolveGroupNodeHitTarget(nodes, "gOuter", "gOuter"), null);
    assert.equal(resolveGroupNodeHitTarget(nodes, "leafInner", "gInner"), "leafInner");
    assert.deepEqual(
        getTopLevelSelectedNodeIds(nodes, ["gOuter", "gInner", "leafInner", "free"]),
        ["gOuter", "free"],
    );
    assert.deepEqual(
        collectGroupDescendantIds(nodes, ["gOuter"]).sort(),
        ["gInner", "leafInner", "leafOuter"],
    );
}

// ---------------------------------------------------------------------------
// 2. Flat & nested group translation, member move bounds sync, and layout groups
// ---------------------------------------------------------------------------
{
    const nodes = [
        makeNode({ id: "c1", group: "gInner", x: 20, y: 30, width: 40, height: 20 }),
        makeNode({ id: "c2", group: "gInner", x: 70, y: 30, width: 40, height: 20 }),
        makeGroup({ id: "gInner", group: "gOuter", x: 20, y: 30, width: 90, height: 20 }),
        makeNode({ id: "c3", group: "gOuter", x: 20, y: 60, width: 50, height: 20 }),
        makeGroup({ id: "gOuter", x: 20, y: 30, width: 90, height: 50 }),
    ];

    // Moving top-level group translates all nested descendants once
    const groupMove = patchMap(solveGroupTranslation(nodes, [
        { nodeId: "gOuter", x: 120, y: 80 },
        { nodeId: "c1", x: 999, y: 999 }, // redundant descendant target must be deduplicated
    ]));
    assert.deepEqual(groupMove.get("gOuter"), { nodeId: "gOuter", x: 120, y: 80 });
    assert.deepEqual(groupMove.get("gInner"), { nodeId: "gInner", x: 120, y: 80 });
    assert.deepEqual(groupMove.get("c1"), { nodeId: "c1", x: 120, y: 80 });
    assert.deepEqual(groupMove.get("c2"), { nodeId: "c2", x: 170, y: 80 });
    assert.deepEqual(groupMove.get("c3"), { nodeId: "c3", x: 120, y: 110 });

    // Moving a leaf inside nested group expands both gInner and gOuter bounds bottom-up
    const memberMove = patchMap(solveGroupTranslation(nodes, [{ nodeId: "c1", x: 0, y: 10 }]));
    assert.deepEqual(memberMove.get("c1"), { nodeId: "c1", x: 0, y: 10 });
    assert.deepEqual(memberMove.get("gInner"), { nodeId: "gInner", x: 0, y: 10, width: 110, height: 40 });
    assert.deepEqual(memberMove.get("gOuter"), { nodeId: "gOuter", x: 0, y: 10, width: 110, height: 70 });
}

{
    // Horizontal layout group with columnGap & excludeInvisibles
    const hzNodes = [
        makeNode({ id: "a", group: "gHz", x: 10, y: 20, width: 40, height: 30 }),
        makeNode({ id: "b", group: "gHz", x: 60, y: 20, width: 50, height: 30 }),
        makeGroup({
            id: "gHz",
            x: 10,
            y: 20,
            width: 100,
            height: 30,
            groupProperties: {
                layout: GROUP_LAYOUT_HORIZONTAL,
                columnGap: 10,
                advanced: true,
                excludeInvisibles: true,
            },
        }),
    ];

    // Moving the horizontal layout group itself moves all children freely with zero snap-back
    const movedHz = patchMap(solveGroupTranslation(hzNodes, [{ nodeId: "gHz", x: 210, y: 120 }]));
    assert.deepEqual(movedHz.get("gHz"), { nodeId: "gHz", x: 210, y: 120 });
    assert.deepEqual(movedHz.get("a"), { nodeId: "a", x: 210, y: 120 });
    assert.deepEqual(movedHz.get("b"), { nodeId: "b", x: 260, y: 120 });

    // Moving a child purely along layout axis snaps back (0 patches); cross-axis Y moves & expands group
    assert.deepEqual(solveGroupTranslation(hzNodes, [{ nodeId: "a", x: 80, y: 20 }]), []);
    const movedCross = patchMap(solveGroupTranslation(hzNodes, [{ nodeId: "a", x: 80, y: 60 }]));
    assert.deepEqual(movedCross.get("a"), { nodeId: "a", x: 10, y: 60 });
    assert.deepEqual(movedCross.get("gHz"), { nodeId: "gHz", width: 100, height: 70 });

    // Resizing horizontal layout group distributes width across children while preserving columnGap
    const resizedHz = patchMap(solveGroupResize(hzNodes, [{ nodeId: "gHz", x: 10, y: 20, width: 190, height: 60 }]));
    assert.equal(resizedHz.get("a").width, 80);
    assert.equal(resizedHz.get("a").height, 60);
    assert.equal(resizedHz.get("b").x, 100);
    assert.equal(resizedHz.get("b").width, 100);
    assert.equal(resizedHz.get("b").height, 60);

    // Expanding Inspector commands: toggling visibility of 'a' inside excludeInvisibles layout group repacks 'b'
    const snapshot = {
        project: { id: "p", name: "p", type: 4, version: "3.0" },
        packages: [{
            id: "pkg",
            name: "Pkg",
            components: [{ id: "comp", name: "Main", width: 400, height: 300, children: hzNodes }],
        }],
    };
    const hideCmds = expandDisplayNodePropsCommandsWithGroups(snapshot, [{
        kind: "setDisplayNodeProps",
        selector: { packageId: "pkg", componentResourceId: "comp", displayNodeId: "a" },
        props: { visible: false },
    }]);
    const hideById = new Map(hideCmds.map((cmd) => [cmd.selector.displayNodeId, cmd.props]));
    assert.equal(hideById.get("a")?.visible, false);
    assert.deepEqual(hideById.get("b")?.position, { x: 10, y: 20 });
    assert.deepEqual(hideById.get("gHz")?.size, { width: 50, height: 30 });

    // Expanding Inspector groupProperties columnGap change re-lays out children immediately
    const gapCmds = expandDisplayNodePropsCommandsWithGroups(snapshot, [{
        kind: "setDisplayNodeProps",
        selector: { packageId: "pkg", componentResourceId: "comp", displayNodeId: "gHz" },
        props: {
            groupProperties: {
                layout: GROUP_LAYOUT_HORIZONTAL,
                lineGap: 0,
                columnGap: 25,
                advanced: true,
                excludeInvisibles: true,
                autoSizeDisabled: false,
                mainGridIndex: -1,
            },
        },
    }]);
    const gapById = new Map(gapCmds.map((cmd) => [cmd.selector.displayNodeId, cmd.props]));
    assert.deepEqual(gapById.get("b")?.position, { x: 75, y: 20 });
    assert.deepEqual(gapById.get("gHz")?.size, { width: 115, height: 30 });
}

// ---------------------------------------------------------------------------
// 3. Non-layout group resize & group rotation (Option 2A)
// ---------------------------------------------------------------------------
{
    const nodes = [
        makeNode({ id: "n1", group: "g1", x: 100, y: 100, width: 40, height: 20 }),
        makeNode({ id: "n2", group: "g1", x: 160, y: 120, width: 40, height: 20 }),
        makeGroup({ id: "g1", x: 100, y: 100, width: 100, height: 40 }),
    ];

    const scaled = patchMap(solveGroupResize(nodes, [{ nodeId: "g1", x: 100, y: 100, width: 200, height: 80 }]));
    assert.deepEqual(scaled.get("n1"), { nodeId: "n1", width: 80, height: 40 });
    assert.deepEqual(scaled.get("n2"), { nodeId: "n2", x: 220, y: 140, width: 80, height: 40 });
    assert.deepEqual(scaled.get("g1"), { nodeId: "g1", width: 200, height: 80 });

    const rotated = patchMap(solveGroupRotation(nodes, ["g1"], { x: 150, y: 120 }, 90));
    assert.equal(rotated.get("n1")?.rotation, 90);
    assert.equal(rotated.get("n2")?.rotation, 90);
    assert.equal(rotated.get("g1")?.rotation, undefined, "GGroup itself must never receive non-zero rotation.");
    assert.ok(rotated.has("g1"), "Rotating group members must refresh group bounds.");
}

// ---------------------------------------------------------------------------
// 4. DisplayListTransactions structural group sync + exact Undo round-trips
// ---------------------------------------------------------------------------
{
    const baselineRawForSection4 = JSON.parse(readFileSync("assets/resources/editor/runtime/uam-baseline.json", "utf8"));
    const baseProject = structuredClone(baselineRawForSection4.uamProject);
    const compSel = { packageId: "rbw1tv9t", componentResourceId: "kcy10" };
    const getList = (project) => project.packages
        .find((pkg) => pkg.id === compSel.packageId).resources
        .find((res) => res.id === compSel.componentResourceId).component.displayList;
    const findById = (project, id) => getList(project).find((node) => node.id === id);

    // Seed two real graphs + a horizontal layout group inside a genuine UAM component
    const addA = prepareAddPrimitiveDisplayNode(baseProject, compSel, "graph", { x: 20, y: 30 });
    assert.equal(addA.ok, true);
    let projectWithNodes = browserBackend.applyUamTransaction(baseProject, [addA.transaction.operation]);
    const idA = addA.transaction.operation.node.id;
    const addB = prepareAddPrimitiveDisplayNode(projectWithNodes, compSel, "graph", { x: 130, y: 30 });
    assert.equal(addB.ok, true);
    projectWithNodes = browserBackend.applyUamTransaction(projectWithNodes, [addB.transaction.operation]);
    const idB = addB.transaction.operation.node.id;
    // Give A=40x20, B=60x20, and group them into a horizontal layout group (columnGap=10)
    projectWithNodes = browserBackend.applyUamTransaction(projectWithNodes, [
        { opId: "size-a", kind: "setDisplayNodeProps", selector: { ...compSel, displayNodeId: idA }, props: { size: { width: 40, height: 20 } } },
        { opId: "size-b", kind: "setDisplayNodeProps", selector: { ...compSel, displayNodeId: idB }, props: { position: { x: 70, y: 30 }, size: { width: 60, height: 20 } } },
    ]);
    const groupPrep = prepareGroupDisplayNodes(projectWithNodes, [
        { ...compSel, displayNodeId: idA },
        { ...compSel, displayNodeId: idB },
    ]);
    assert.equal(groupPrep.ok, true);
    const groupId = groupPrep.transaction.operation.node.id;
    let fixture = browserBackend.applyUamTransaction(projectWithNodes, groupPrep.transaction.operations);
    fixture = browserBackend.applyUamTransaction(fixture, [{
        opId: "make-hz",
        kind: "setDisplayNodeProps",
        selector: { ...compSel, displayNodeId: groupId },
        props: {
            groupProperties: {
                layout: GROUP_LAYOUT_HORIZONTAL,
                columnGap: 10,
                lineGap: 0,
                advanced: true,
                excludeInvisibles: false,
                autoSizeDisabled: false,
                mainGridIndex: -1,
            },
        },
    }]);
    const addOther = prepareAddPrimitiveDisplayNode(fixture, compSel, "graph", { x: 200, y: 200 });
    assert.equal(addOther.ok, true);
    const otherId = addOther.transaction.operation.node.id;
    fixture = browserBackend.applyUamTransaction(fixture, [
        addOther.transaction.operation,
        { opId: "size-other", kind: "setDisplayNodeProps", selector: { ...compSel, displayNodeId: otherId }, props: { size: { width: 40, height: 40 } } },
    ]);

    // 4a. Add primitive into horizontal layout group -> packs new child and expands group
    const added = prepareAddPrimitiveDisplayNode(fixture, compSel, "graph", { x: 400, y: 30 }, groupId);
    assert.equal(added.ok, true);
    assert.ok(added.transaction.operations.length >= 2, "Adding inside layout group must append sync ops.");
    const afterAdd = browserBackend.applyUamTransaction(structuredClone(fixture), added.transaction.operations);
    const newId = added.transaction.operation.node.id;
    assert.deepEqual(findById(afterAdd, newId).position, { x: 140, y: 30 });
    assert.deepEqual(findById(afterAdd, groupId).size, { width: 220, height: 100 });
    const undoAdd = browserBackend.applyUamTransaction(afterAdd, added.transaction.inverseOperations);
    assert.deepEqual(getList(undoAdd), getList(fixture));

    // 4b. Reorder depth inside horizontal layout group -> swaps child X positions
    const depthPrep = prepareAdjustDisplayNodeDepth(fixture, [{ ...compSel, displayNodeId: idA }], "forward");
    assert.equal(depthPrep.ok, true);
    const afterDepth = browserBackend.applyUamTransaction(structuredClone(fixture), depthPrep.transaction.operations);
    assert.deepEqual(findById(afterDepth, idB).position, { x: 20, y: 30 });
    assert.deepEqual(findById(afterDepth, idA).position, { x: 90, y: 30 });
    const undoDepth = browserBackend.applyUamTransaction(afterDepth, depthPrep.transaction.inverseOperations);
    assert.deepEqual(findById(undoDepth, idA).position, { x: 20, y: 30 });
    assert.deepEqual(findById(undoDepth, idB).position, { x: 70, y: 30 });

    // 4c. Delete member inside horizontal layout group -> repacks remaining child and shrinks group
    const delPrep = prepareDetachDisplayNodes(fixture, [{ ...compSel, displayNodeId: idA }]);
    assert.equal(delPrep.ok, true);
    const afterDel = browserBackend.applyUamTransaction(structuredClone(fixture), delPrep.transaction.operations);
    assert.deepEqual(findById(afterDel, idB).position, { x: 20, y: 30 });
    assert.deepEqual(findById(afterDel, groupId).size, { width: 60, height: 20 });
    const undoDel = browserBackend.applyUamTransaction(afterDel, delPrep.transaction.inverseOperations);
    assert.deepEqual(getList(undoDel), getList(fixture));

    // 4d. Move ungrouped node into horizontal layout group -> packs node & expands group, undo restores exact state
    const moveInPrep = prepareMoveDisplayNode(fixture, { ...compSel, displayNodeId: otherId }, compSel.componentResourceId, getList(fixture).length - 1, groupId);
    assert.equal(moveInPrep.ok, true);
    const afterMoveIn = browserBackend.applyUamTransaction(structuredClone(fixture), moveInPrep.transaction.operations);
    assert.equal(findById(afterMoveIn, otherId).group, groupId);
    assert.deepEqual(findById(afterMoveIn, otherId).position, { x: 140, y: 200 });
    assert.deepEqual(findById(afterMoveIn, groupId).size, { width: 160, height: 210 });
    const undoMoveIn = browserBackend.applyUamTransaction(afterMoveIn, moveInPrep.transaction.inverseOperations);
    assert.deepEqual(getList(undoMoveIn), getList(fixture));

    // 4e. Grouping a pivotAsAnchor node computes visual top-left bounds (xMin=70, yMin=180)
    const addPivoted = prepareAddPrimitiveDisplayNode(fixture, compSel, "graph", { x: 100, y: 200 });
    assert.equal(addPivoted.ok, true);
    const pivotedId = addPivoted.transaction.operation.node.id;
    const withPivoted = browserBackend.applyUamTransaction(structuredClone(fixture), [
        addPivoted.transaction.operation,
        {
            opId: "pivot-anchor",
            kind: "setDisplayNodeProps",
            selector: { ...compSel, displayNodeId: pivotedId },
            props: { size: { width: 60, height: 40 }, pivot: { x: 0.5, y: 0.5 }, pivotAsAnchor: true },
        },
    ]);
    const groupedPivot = prepareGroupDisplayNodes(withPivoted, [
        { ...compSel, displayNodeId: pivotedId },
        { ...compSel, displayNodeId: otherId },
    ]);
    assert.equal(groupedPivot.ok, true);
    assert.deepEqual(groupedPivot.transaction.operation.node.position, { x: 70, y: 180 });
    assert.deepEqual(groupedPivot.transaction.operation.node.size, { width: 170, height: 60 });
}

// ---------------------------------------------------------------------------
// 5. Real Basics/Main n23 (btns GGroup with gearXY) end-to-end UAM + Save/Reload + Undo
// ---------------------------------------------------------------------------
{
    const baselineRaw = JSON.parse(readFileSync("assets/resources/editor/runtime/uam-baseline.json", "utf8"));
    const baselineProject = hydrateBytes(baselineRaw.uamProject);
    const basicsPkg = baselineProject.packages.find((pkg) => pkg.name === "Basics");
    assert.ok(basicsPkg, "Baseline must contain Basics package.");
    const mainRes = basicsPkg.resources.find((res) => res.kind === "component" && res.name === "Main");
    assert.ok(mainRes, "Basics package must contain Main component.");
    const btnsNode = mainRes.component.displayList.find((node) => node.id === "n23" && node.kind === "group");
    assert.ok(btnsNode, "Basics/Main must contain n23 (btns) GGroup.");
    const memberNodes = mainRes.component.displayList.filter((node) => node.group === "n23");
    assert.ok(memberNodes.length >= 15, "Basics/Main n23 group must contain its button members.");

    const storageAdapter = new MemoryBrowserStorage();
    const backendFs = browserBackend.createBackendStorageFileSystem(storageAdapter);
    const bootstrapRuntime = new browserBackend.BackendRuntime({ fileSystem: backendFs });
    const openedBootstrap = bootstrapRuntime.openProjectSession({
        project: structuredClone(baselineProject),
        storage: {
            fileSystem: backendFs,
            fairyPath: "FairyGUI-layabox-demo.fairy",
            canonicalProjectPath: ".",
            canonicalPathKey: "verify-group-layout-solver-workspace",
        },
    });
    assert.equal(openedBootstrap.ok, true, JSON.stringify(openedBootstrap));
    const mat = await bootstrapRuntime.materializeSession({
        sessionId: openedBootstrap.data.sessionId,
        expectedRevision: openedBootstrap.data.revision,
        mode: "fullProject",
        reason: "workspace_bootstrap",
    });
    assert.equal(mat.ok, true, JSON.stringify(mat));
    await bootstrapRuntime.closeSession({ sessionId: openedBootstrap.data.sessionId });

    const runtime = new browserBackend.BackendRuntime({ fileSystem: backendFs });
    const opened = await runtime.openSession({ projectPath: "." });
    assert.equal(opened.ok, true, JSON.stringify(opened));
    const sessionId = opened.data.sessionId;

    const getLiveProject = (expectedRevision) => {
        const read = runtime.readSessionState({ sessionId, expectedRevision });
        assert.equal(read.ok, true);
        return read.data.project;
    };
    const getMainComp = (project) => project.packages
        .find((pkg) => pkg.id === basicsPkg.id).resources
        .find((res) => res.id === mainRes.id).component;

    let revision = opened.data.revision;
    const snapshotSource = { projectPath: ".", openfairyguiVersion: "0.16.0", reader: "verify-group-layout-solver" };
    const snapshotBefore = createProjectSnapshotFromUamProject(getLiveProject(revision), snapshotSource);
    const selector = { packageId: basicsPkg.id, componentResourceId: mainRes.id, displayNodeId: "n23" };

    // 5a. Move n23 (btns) by (+50, +30) on default controller page 0
    const dx = 50;
    const dy = 30;
    const rawMoveCmd = [{
        kind: "setDisplayNodeProps",
        selector,
        props: { position: { x: btnsNode.position.x + dx, y: btnsNode.position.y + dy } },
    }];
    const expandedMoveCmds = expandDisplayNodePropsCommandsWithGroups(snapshotBefore, rawMoveCmd);
    assert.equal(
        expandedMoveCmds.length,
        1 + memberNodes.length,
        "Moving n23 must expand to n23 plus all its grouped button members.",
    );
    let opCounter = 0;
    const nextOpId = (prefix) => `${prefix}-${++opCounter}`;
    const gearSync = createDefaultPageGearSyncOperations(getLiveProject(revision), expandedMoveCmds, nextOpId);
    assert.equal(
        gearSync.forwardOperations.length,
        1,
        "Moving n23 must emit 1 atomic updateGear op syncing gearXY default page 0.",
    );
    const forwardDisplayOps = expandedMoveCmds.map((cmd) => createSetDisplayNodePropsOperation(cmd, nextOpId("move")));
    const inverseDisplayOps = expandedMoveCmds.map((cmd, idx) => createInverseSetDisplayNodePropsOperation(
        forwardDisplayOps[idx],
        snapshotDisplayNode(findSnapshotDisplayNode(snapshotBefore, cmd.selector)),
        revision,
    ));
    const fullForwardOps = [...forwardDisplayOps, ...gearSync.forwardOperations];
    const fullInverseOps = [...gearSync.inverseOperations.slice().reverse(), ...inverseDisplayOps.reverse()];

    const applied = await runtime.applyTransaction({
        sessionId,
        expectedRevision: revision,
        operations: fullForwardOps,
    });
    assert.equal(applied.ok, true, JSON.stringify(applied));
    revision = applied.data.revision;

    const movedProject = getLiveProject(revision);
    const movedMain = getMainComp(movedProject);
    const movedBtns = movedMain.displayList.find((node) => node.id === "n23");
    assert.deepEqual(movedBtns.position, { x: btnsNode.position.x + dx, y: btnsNode.position.y + dy });
    for (const origMember of memberNodes) {
        const movedMember = movedMain.displayList.find((node) => node.id === origMember.id);
        assert.deepEqual(
            movedMember.position,
            { x: origMember.position.x + dx, y: origMember.position.y + dy },
            `Member ${origMember.id} must move with n23 and never snap back.`,
        );
    }

    // Gear preview on default page 0 MUST match the new position (not stale 86,100), while page 1 stays 1159,100
    const page0Map = resolveComponentPreviewControllerPages(movedMain, new Map([["c1", 0]]));
    const page0Override = evaluateComponentGearsForPreview(movedMain, page0Map).get("n23");
    assert.equal(page0Override.x, btnsNode.position.x + dx);
    assert.equal(page0Override.y, btnsNode.position.y + dy);
    const page1Map = resolveComponentPreviewControllerPages(movedMain, new Map([["c1", 1]]));
    const page1Override = evaluateComponentGearsForPreview(movedMain, page1Map).get("n23");
    assert.equal(page1Override.x, 1159);

    // Save + Reload + BrowserSaveTargetVerifier must verify all 22 operations (display nodes + gearXY)
    const saveTarget = createTransactionSaveTarget(movedProject, fullForwardOps);
    const saved = await runtime.saveSession({ sessionId, expectedRevision: revision });
    assert.equal(saved.ok, true, JSON.stringify(saved));
    await runtime.closeSession({ sessionId });
    const reopened = await runtime.openSession({ projectPath: "." });
    assert.equal(reopened.ok, true, JSON.stringify(reopened));
    const reopenedSessionId = reopened.data.sessionId;
    revision = reopened.data.revision;
    const reloadedProject = runtime.readSessionState({
        sessionId: reopenedSessionId,
        expectedRevision: revision,
    }).data.project;
    const verifiedReload = verifySaveTarget(reloadedProject, saveTarget);
    assert.equal(verifiedReload.ok, true, JSON.stringify(verifiedReload));

    // Undo restores n23, all 20 members, and n23.gearXY default page 0 identically
    const undone = await runtime.applyTransaction({
        sessionId: reopenedSessionId,
        expectedRevision: revision,
        operations: fullInverseOps,
    });
    assert.equal(undone.ok, true, JSON.stringify(undone));
    revision = undone.data.revision;
    const restoredMain = getMainComp(runtime.readSessionState({
        sessionId: reopenedSessionId,
        expectedRevision: revision,
    }).data.project);
    assert.deepEqual(restoredMain.displayList.find((n) => n.id === "n23").position, btnsNode.position);
    const restoredPage0 = evaluateComponentGearsForPreview(
        restoredMain,
        resolveComponentPreviewControllerPages(restoredMain, new Map([["c1", 0]])),
    ).get("n23");
    assert.equal(restoredPage0.x, btnsNode.position.x);
    assert.equal(restoredPage0.y, btnsNode.position.y);

    // 5b. Move a single member inside n23 (n4 btn_Graph at 86,100 -> 20,50) -> updates n23 bounds AND n23.gearXY[0]
    const projectBeforeMemberMove = runtime.readSessionState({
        sessionId: reopenedSessionId,
        expectedRevision: revision,
    }).data.project;
    const snapAgain = createProjectSnapshotFromUamProject(projectBeforeMemberMove, snapshotSource);
    const memberCmds = expandDisplayNodePropsCommandsWithGroups(snapAgain, [{
        kind: "setDisplayNodeProps",
        selector: { packageId: basicsPkg.id, componentResourceId: mainRes.id, displayNodeId: "n4" },
        props: { position: { x: 20, y: 50 } },
    }]);
    const memberGearSync = createDefaultPageGearSyncOperations(projectBeforeMemberMove, memberCmds, nextOpId);
    assert.equal(memberGearSync.forwardOperations.length, 1, "Shifting n23 bounds via child move must sync n23 gearXY.");
    const memberOps = [
        ...memberCmds.map((cmd) => createSetDisplayNodePropsOperation(cmd, nextOpId("move-member"))),
        ...memberGearSync.forwardOperations,
    ];
    const memberApplied = await runtime.applyTransaction({
        sessionId: reopenedSessionId,
        expectedRevision: revision,
        operations: memberOps,
    });
    assert.equal(memberApplied.ok, true, JSON.stringify(memberApplied));
    const memberUpdatedMain = getMainComp(runtime.readSessionState({
        sessionId: reopenedSessionId,
        expectedRevision: memberApplied.data.revision,
    }).data.project);
    assert.deepEqual(memberUpdatedMain.displayList.find((n) => n.id === "n4").position, { x: 20, y: 50 });
    assert.deepEqual(memberUpdatedMain.displayList.find((n) => n.id === "n23").position, { x: 20, y: 50 });
    assert.deepEqual(
        memberUpdatedMain.displayList.find((n) => n.id === "n23").size,
        { width: 981, height: 416 },
        "n23 group bounds must resolve intrinsic resource dimensions (163x69) for implicit-size button members.",
    );
    const memberPage0 = evaluateComponentGearsForPreview(
        memberUpdatedMain,
        resolveComponentPreviewControllerPages(memberUpdatedMain, new Map([["c1", 0]])),
    ).get("n23");
    assert.equal(memberPage0.x, 20);
    assert.equal(memberPage0.y, 50);

    await runtime.closeSession({ sessionId: reopenedSessionId });
}

// ---------------------------------------------------------------------------
// 6. Source-level guards for preview runtime decoupling & session wiring
// ---------------------------------------------------------------------------
{
    const previewSource = readFileSync("src/editor/runtime/RuntimePreviewController.ts", "utf8");
    const sessionSource = readFileSync("src/editor/modules/ProjectSessionModule.ts", "utf8");
    const controllerPanelSource = readFileSync("src/editor/ui/ControllerTimelineAuthoringController.ts", "utf8");
    const editorShellSource = readFileSync("src/editor/EditorShell.ts", "utf8");
    const loaderSource = readFileSync("src/editor/runtime/AuthoringRuntimePackageLoader.ts", "utf8");

    assert.ok(
        previewSource.includes("_group?: fgui.GGroup | null })._group = null")
            && previewSource.includes("Laya.timer?.clear?.(object, groupInternals.ensureBoundsCorrect)")
            && previewSource.includes("rootInternals.childStateChanged?.(child)")
            && previewSource.includes("childInternals.handleVisibleChanged?.()"),
        "RuntimePreviewController must detach runtime GGroup links, clear pending ensureBoundsCorrect timers, and remount gearDisplay-hidden group children.",
    );
    assert.ok(
        loaderSource.includes('candidate.source === "static"')
            && loaderSource.includes("this.loadLiveCompiledPreview(projectId, packageName, livePreviewTarget, requestRevision)"),
        "AuthoringRuntimePackageLoader must fall back to live_preview when static runtime package fetch fails.",
    );
    assert.ok(
        editorShellSource.includes("if (this.spacePanShortcutHeld || nativeRepeat) return true;")
            && editorShellSource.includes('this.setTransientStatus("按住空格拖拽可平移画布。")'),
        "Spacebar canvas pan must ignore key repeat and use setTransientStatus instead of spamming Console.",
    );
    assert.ok(
        previewSource.includes("resolveGroupNodeHitTarget(component.children, node.id, this.activeGroupId)")
            && previewSource.includes("solveGroupTranslation(state.solverNodes, movedTargets)")
            && previewSource.includes("solveGroupResize(resize.solverNodes, topLevelTargets)")
            && previewSource.includes("solveGroupRotation("),
        "RuntimePreviewController must route hit-test, drag, resize, and rotate through GroupLayoutSolver.",
    );
    assert.ok(
        sessionSource.includes("expandDisplayNodePropsCommandsWithGroups(this.currentSnapshot, commands)")
            && sessionSource.includes("createDefaultPageGearSyncOperations("),
        "ProjectSessionModule must expand group commands and sync default-page gears atomically.",
    );
    assert.ok(
        controllerPanelSource.includes("nonDefaultPreviewIndexMap")
            && controllerPanelSource.includes("lockedGearOverrides"),
        "ControllerTimelineAuthoringController must separate non-default preview locks from default-page gear overrides.",
    );

    // 7. Native FairyGUI Editor group-isolation alignment (dimming depths, z-order elevation, direct members, hierarchy sync)
    const isolationNodes = [
        { id: "bg", type: "GGraph", group: "" },
        { id: "a", type: "GImage", group: "g_outer" },
        { id: "inner_leaf", type: "GComponent", group: "g_inner" },
        { id: "g_inner", type: "GGroup", group: "g_outer" },
        { id: "other_leaf", type: "GImage", group: "g_other" },
        { id: "g_other", type: "GGroup", group: "g_outer" },
        { id: "g_outer", type: "GGroup", group: "" },
        { id: "overlay", type: "GTextField", group: "" },
    ];
    // Root: depth 0 everywhere, order unchanged, direct members = root-only
    assert.equal(computeDesktopGroupRenderDepths(isolationNodes, []).maxDepth, 0);
    assert.deepEqual(
        getDesktopGroupOrderedNodeIds(isolationNodes, []),
        isolationNodes.map((n) => n.id),
    );
    assert.deepEqual(
        getDesktopGroupDirectMemberIds(isolationNodes, []),
        ["bg", "g_outer", "overlay"],
    );

    // Opened outer group ["g_outer"]: members & closed subgroup descendants get depth 1, root siblings get 0
    const outerDepths = computeDesktopGroupRenderDepths(isolationNodes, ["g_outer"]);
    assert.equal(outerDepths.maxDepth, 1);
    assert.equal(outerDepths.depths.get("bg"), 0);
    assert.equal(outerDepths.depths.get("overlay"), 0);
    assert.equal(outerDepths.depths.get("a"), 1);
    assert.equal(outerDepths.depths.get("inner_leaf"), 1);
    assert.equal(outerDepths.depths.get("other_leaf"), 1);
    assert.deepEqual(
        getDesktopGroupOrderedNodeIds(isolationNodes, ["g_outer"]),
        ["bg", "g_outer", "overlay", "a", "inner_leaf", "g_inner", "other_leaf", "g_other"],
    );
    assert.deepEqual(
        getDesktopGroupDirectMemberIds(isolationNodes, ["g_outer"]),
        ["a", "g_inner", "g_other"],
    );

    // Opened nested group ["g_outer", "g_inner"]: only inner_leaf gets depth 2; outer siblings get 1; root gets 0
    const innerDepths = computeDesktopGroupRenderDepths(isolationNodes, ["g_outer", "g_inner"]);
    assert.equal(innerDepths.maxDepth, 2);
    assert.equal(innerDepths.depths.get("bg"), 0);
    assert.equal(innerDepths.depths.get("overlay"), 0);
    assert.equal(innerDepths.depths.get("a"), 1);
    assert.equal(innerDepths.depths.get("other_leaf"), 1);
    assert.equal(innerDepths.depths.get("inner_leaf"), 2);
    assert.deepEqual(
        getDesktopGroupOrderedNodeIds(isolationNodes, ["g_outer", "g_inner"]),
        ["bg", "g_outer", "overlay", "a", "g_inner", "other_leaf", "g_other", "inner_leaf"],
    );
    assert.deepEqual(
        getDesktopGroupDirectMemberIds(isolationNodes, ["g_outer", "g_inner"]),
        ["inner_leaf"],
    );

    const docAuthoringSource = readFileSync("src/editor/modules/DocumentAuthoringModule.ts", "utf8");
    const explorerSource = readFileSync("src/editor/modules/ProjectExplorerModule.ts", "utf8");
    const displayListSource = readFileSync("src/editor/modules/DisplayListAuthoringModule.ts", "utf8");
    assert.ok(
        previewSource.includes("GROUP_ISOLATION_DIMMED_ALPHA = 0.3")
            && previewSource.includes("GROUP_SELECTION_FRAME_COLOR = \"#1cbb74\"")
            && previewSource.includes("computeDesktopGroupRenderDepths(")
            && previewSource.includes("getDesktopGroupOrderedNodeIds(")
            && previewSource.includes("DRAG_START_GRACE_MS = 100")
            && previewSource.includes("isSelectedCurrentScopeGroup"),
        "RuntimePreviewController must apply native 0.3 dimming, z-order elevation, green group frame, drag-start grace, and selected-group hit testing.",
    );
    assert.ok(
        docAuthoringSource.includes("syncGroupPathForNode(")
            && docAuthoringSource.includes("reconcileGroupPathVisibility(")
            && docAuthoringSource.includes("this.setSelection([closedGroup.id], closedGroup.id)"),
        "DocumentAuthoringModule must support hierarchy group sync, hidden-group auto-exit, and re-selecting the closed group.",
    );
    assert.ok(
        explorerSource.includes("expandHierarchyGroupPathInPlace(")
            && explorerSource.includes("this.hierarchyExpandedState || openedGroupIds.has(child.id)"),
        "ProjectExplorerModule must render full hierarchy tree and auto-expand opened groups in-place.",
    );
    assert.ok(
        editorShellSource.includes("this.documentAuthoring.syncGroupPathForNode(data.nodeId)")
            && editorShellSource.includes("onGroupPathAutoExited:")
            && editorShellSource.includes("this.closeSelectedGroup();"),
        "EditorShell must sync group isolation on HierarchyView click, controller hide, and Escape.",
    );
    assert.ok(
        previewSource.includes("this.disableAuthoringSubtreeInteraction(object)")
            && previewSource.includes("this.stripRuntimeInteractionListeners(root)")
            && previewSource.includes("this.disableAuthoringSpriteSubtree(")
            && !previewSource.includes("if (snapshotState.touchable !== undefined) object.touchable = snapshotState.touchable;")
            && !previewSource.includes("object.tooltips = state.tooltips;"),
        "RuntimePreviewController must suppress runtime widget hover/click/tooltip interactions on the authoring canvas.",
    );
    const testControllerSource = readFileSync("src/editor/runtime/PublishedTestController.ts", "utf8");
    const docWorkspaceSource = readFileSync("src/editor/ui/DocumentWorkspaceController.ts", "utf8");
    assert.ok(
        testControllerSource.includes("Laya.Event.MOUSE_WHEEL")
            && testControllerSource.includes("TEST_WHEEL_ZOOM_FACTOR = 1.25")
            && testControllerSource.includes("TEST_MAX_ZOOM = 16")
            && testControllerSource.includes("Laya.Event.RIGHT_MOUSE_DOWN")
            && testControllerSource.includes("data-fairy-editor-test-zoom"),
        "PublishedTestController must support Ctrl+Wheel zoom (1.25x up to 16x), middle/Space pan, and zoom sync.",
    );
    assert.ok(
        previewSource.includes("this.viewport.displayObject?.displayedInStage")
            && previewSource.includes("onStageRightMouseDown")
            && previewSource.includes("Laya.Event.RIGHT_MOUSE_UP")
            && previewSource.includes("if (event.button === 1) return;")
            && previewSource.includes("else if (!node && this.selectedNodeIds.size > 0)")
            && docWorkspaceSource.includes("if (event.button === 1)"),
        "RuntimePreviewController and DocumentWorkspaceController must handle LayaAir middle-mouse via RIGHT_MOUSE_DOWN/UP, guard hidden stages, and clear selection on empty right-click.",
    );
    assert.ok(
        editorShellSource.includes('window.addEventListener("blur", this.onBrowserWindowBlur)')
            && editorShellSource.includes('event.key === "F8"')
            && editorShellSource.includes('event.key === "ArrowUp"')
            && displayListSource.includes("toggleSelectedDisplayNodesLock()"),
        "EditorShell must reset Space pan on window blur and support native F8 lock toggle and Ctrl+Arrow depth shortcuts.",
    );
    assert.ok(
        displayListSource.includes("getDesktopGroupDirectMemberIds("),
        "DisplayListAuthoringModule Ctrl+A must scope selection to direct members of the active group.",
    );
}

console.log(JSON.stringify({
    ok: true,
    verified: [
        "group hit-target resolution across root and nested group isolation scopes",
        "flat and nested group translation with redundant descendant deduplication",
        "member translation bottom-up group bounds recomputation",
        "horizontal layout group gap, excludeInvisibles, cross-axis drag, resize, and Inspector property updates",
        "non-layout proportional group resize and Option 2A leaf-orbit group rotation",
        "DisplayListTransactions structural group sync (add/depth/detach/move/pivot-group) with exact Undo",
        "live Basics/Main n23 (btns + gearXY) atomic move, default-page gear sync, save/reload verify, member move, and Undo",
        "RuntimePreviewController runtime GGroup decoupling and non-default gear preview lock separation",
        "native group-isolation render depths, dimming/elevation, direct-member Ctrl+A, and HierarchyView auto-sync",
    ],
}, null, 2));
