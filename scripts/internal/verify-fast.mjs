import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { relativeWorkspacePath, resolveOpenFairyGuiModuleRoot } from '../project-boundary.mjs';
import {
	assertOpenFairyGuiPackageVersions,
	resolveExpectedOpenFairyGuiVersion,
} from '../verification-helpers.mjs';

const expectedVersion = resolveExpectedOpenFairyGuiVersion();
const moduleRoot = resolveOpenFairyGuiModuleRoot(process.argv[2]);
const suiteStartedAt = Date.now();

assertOpenFairyGuiPackageVersions(moduleRoot, expectedVersion);

const steps = [
	['typecheck', process.execPath, ['node_modules/typescript/bin/tsc', '--noEmit', '-p', 'tsconfig.json', '--pretty', 'false'], 0],
	['Browser backend package', process.execPath, ['scripts/internal/verify-openfairygui-backend-browser.mjs', path.join(moduleRoot, 'backend')], 0],
	['Browser session lifecycle', process.execPath, ['scripts/internal/verify-browser-session-lifecycle-race.mjs'], 0],
	['P0 batch 1 regressions', process.execPath, ['scripts/internal/verify-p0-batch1-regressions.mjs'], 0],
	['Batch 2 security & lifecycle', process.execPath, ['scripts/internal/verify-batch2-security-lifecycle.mjs'], 0],
	['Browser project ZIP', process.execPath, ['scripts/internal/verify-browser-project-zip.mjs'], 0],
	['URL project import', process.execPath, ['scripts/internal/verify-url-import.mjs'], 0],
	['Phase 8 write-back policy', process.execPath, ['scripts/internal/verify-phase8-directory-writeback-policy.mjs'], 0],
	['Resource reference query', process.execPath, ['scripts/internal/verify-resource-reference-query.mjs'], 0],
	['Phase 9 reference rewrite', process.execPath, ['scripts/internal/verify-phase9-component-reference-rewrite.mjs'], 0],
	['Command history', process.execPath, ['scripts/internal/verify-command-history.mjs'], 0],
	['Preview projection', process.execPath, ['scripts/internal/verify-authoring-preview-projection.mjs'], 0],
	['Runtime preview source lifecycle', process.execPath, ['scripts/internal/verify-runtime-preview-source-lifecycle.mjs'], 0],
	['Spine runtime loader', process.execPath, ['scripts/internal/verify-spine-runtime.mjs'], 0],
	['OpenFairyGUI 0.14 UI features', process.execPath, ['scripts/internal/verify-openfairygui-014-ui-features.mjs'], 0],
	['OpenFairyGUI 0.15 capabilities', process.execPath, ['scripts/internal/verify-openfairygui-015-capabilities.mjs'], 0],
	['OpenFairyGUI 0.16 capabilities', process.execPath, ['scripts/internal/verify-openfairygui-016-capabilities.mjs'], 0],
	['OpenFairyGUI 0.17 capabilities', process.execPath, ['scripts/internal/verify-openfairygui-017-capabilities.mjs'], 0],
	['Editor workbench', process.execPath, ['scripts/internal/verify-editor-workbench.mjs'], 0],
	['Desktop console', process.execPath, ['scripts/internal/verify-desktop-console-log.mjs'], 0],
	['Project search', process.execPath, ['scripts/internal/verify-desktop-project-search.mjs'], 0],
	['Canvas interaction', process.execPath, ['scripts/internal/verify-desktop-canvas-interaction.mjs'], 0],
	['Hierarchy interaction', process.execPath, ['scripts/internal/verify-desktop-hierarchy-interaction.mjs'], 0],
	['Group membership', process.execPath, ['scripts/internal/verify-group-membership.mjs'], 0],
	['Group layout solver', process.execPath, ['scripts/internal/verify-group-layout-solver.mjs'], 0],
	['Copy and paste', process.execPath, ['scripts/internal/verify-desktop-copy-paste.mjs'], 0],
	['Library placement', process.execPath, ['scripts/internal/verify-desktop-library-placement.mjs'], 0],
	['Object creation', process.execPath, ['scripts/internal/verify-desktop-object-creation.mjs'], 0],
	['Component templates', process.execPath, ['scripts/internal/verify-desktop-component-templates.mjs'], 0],
	['Controller pages', process.execPath, ['scripts/internal/verify-desktop-controller-pages.mjs'], 0],
	['Relations', process.execPath, ['scripts/internal/verify-desktop-relations.mjs'], 0],
	['Typed gears', process.execPath, ['scripts/internal/verify-desktop-typed-gears.mjs'], 0],
	['Transition list', process.execPath, ['scripts/internal/verify-desktop-transition-list.mjs'], 0],
	['Timeline interaction', process.execPath, ['scripts/internal/verify-desktop-timeline-interaction.mjs'], 0],
	['Timeline path data', process.execPath, ['scripts/internal/verify-timeline-path-data.mjs'], 0],
	['Document tabs', process.execPath, ['scripts/internal/verify-desktop-document-tabs.mjs'], 0],
	['Phase 9 dialogs', process.execPath, ['scripts/internal/verify-phase9-dialogs.mjs'], 0],
	['Phase 10 UI interactions', process.execPath, ['scripts/internal/verify-phase10-ui-interactions.mjs'], 0],
	['Inspector host layouts', process.execPath, ['scripts/internal/verify-inspector-host-layouts.mjs'], 0],
	['build', process.execPath, ['node_modules/vite/bin/vite.js', 'build'], 0],
	['Build hygiene', process.execPath, ['scripts/internal/verify-build-hygiene.mjs', moduleRoot], 0],
];

for (const [label, command, args, expectedStatus] of steps) {
	const startedAt = Date.now();
	const result = spawnSync(command, args, {
		cwd: process.cwd(),
		encoding: 'utf8',
		stdio: ['ignore', 'pipe', 'pipe'],
	});
	if (result.status !== expectedStatus) {
		process.stdout.write(result.stdout ?? '');
		process.stderr.write(result.stderr ?? '');
		throw new Error(`${label} exited ${result.status}; expected ${expectedStatus}${result.error ? ` (${result.error.message})` : ''}`);
	}
	console.log(`ok ${label} (${Date.now() - startedAt} ms)`);
}

console.log(
	JSON.stringify({
		ok: true,
		mode: 'fast',
		openfairyguiVersion: expectedVersion,
		moduleRoot: relativeWorkspacePath(moduleRoot),
		steps: steps.length,
		durationMs: Date.now() - suiteStartedAt,
	}),
);
