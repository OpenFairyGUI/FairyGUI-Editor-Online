import { createBrowserPluginsModule } from "../modules/BrowserPluginsModule";
import {
    createFairyPackageExportModule,
    createFairyPackageImportModule,
    createRuntimePublishModule,
    createWorkspaceExportModule,
    createWorkspaceImportModule,
} from "../modules/ProjectTransferModules";
import { createResourceHealthModule } from "../modules/ResourceHealthModule";
import { EditorWorkbench, type EditorModule } from "../workbench/EditorWorkbench";
import type { FairyGuiEditorWorkbenchHost } from "../workbench/EditorShellModuleHost";
import { createFairyGuiEditorCoreModules } from "./FairyGuiEditorCoreProduct";

export {
    createEditorShellModule,
    createFairyGuiEditorCoreModules,
    EDITOR_SHELL_MODULE_ID,
} from "./FairyGuiEditorCoreProduct";

export interface FairyGuiEditorProductFeatures {
    fairyPackageImport?: boolean;
    fairyPackageExport?: boolean;
    workspaceImport?: boolean;
    workspaceExport?: boolean;
    runtimePublish?: boolean;
    browserPlugins?: boolean;
    resourceHealth?: boolean;
}

export function createFairyGuiEditorProductModulesForFeatures(
    features: FairyGuiEditorProductFeatures,
): EditorModule<FairyGuiEditorWorkbenchHost>[] {
    const modules: EditorModule<FairyGuiEditorWorkbenchHost>[] = [
        ...createFairyGuiEditorCoreModules(),
    ];
    if (features.fairyPackageImport) modules.push(createFairyPackageImportModule());
    if (features.fairyPackageExport) modules.push(createFairyPackageExportModule());
    if (features.workspaceImport) modules.push(createWorkspaceImportModule());
    if (features.workspaceExport) modules.push(createWorkspaceExportModule());
    if (features.runtimePublish) modules.push(createRuntimePublishModule());
    if (features.browserPlugins) modules.push(createBrowserPluginsModule());
    if (features.resourceHealth) modules.push(createResourceHealthModule());
    return modules;
}

export function createFairyGuiEditorTrimmedModules(): EditorModule<FairyGuiEditorWorkbenchHost>[] {
    return createFairyGuiEditorProductModulesForFeatures({
        workspaceImport: true,
        runtimePublish: true,
    });
}

export function createFairyGuiEditorProductModules(): EditorModule<FairyGuiEditorWorkbenchHost>[] {
    return [
        ...createFairyGuiEditorCoreModules(),
        createFairyPackageImportModule(),
        createFairyPackageExportModule(),
        createWorkspaceImportModule(),
        createWorkspaceExportModule(),
        createRuntimePublishModule(),
        createBrowserPluginsModule(),
        createResourceHealthModule(),
    ];
}

export function createFairyGuiEditorWorkbenchFromModules(
    mainView: fgui.GComponent,
    modules: EditorModule<FairyGuiEditorWorkbenchHost>[],
): EditorWorkbench<FairyGuiEditorWorkbenchHost> {
    const workbench = new EditorWorkbench<FairyGuiEditorWorkbenchHost>({ mainView });
    workbench.install(modules);
    return workbench;
}

export function createFairyGuiEditorWorkbench(mainView: fgui.GComponent): EditorWorkbench<FairyGuiEditorWorkbenchHost> {
    return createFairyGuiEditorWorkbenchFromModules(mainView, createFairyGuiEditorProductModules());
}
