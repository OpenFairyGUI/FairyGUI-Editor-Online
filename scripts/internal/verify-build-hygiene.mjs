import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { resolveOpenFairyGuiModuleRoot } from '../project-boundary.mjs';
import {
	assertOpenFairyGuiPackageVersions,
	importFile,
	resolveExpectedOpenFairyGuiVersion,
} from '../verification-helpers.mjs';

const REQUIRED_VERSIONED_RUNTIME_ASSETS = [
	'laya/laya.core.js',
	'laya/laya.webgl_2D.js',
	'laya/laya.spine.js',
	'laya/spine-core-3.8.js',
	'laya/spine-core-4.0.js',
	'laya/spine-core-4.1.js',
	'laya/spine-core-4.2.js',
	'fairygui/fairygui.js',
	'fairygui/rawinflate.min.js',
	'resources/ui/Basic.fui',
	'resources/ui/Basic_atlas0.png',
	'resources/ui/Builder.fui',
	'resources/ui/Builder_atlas0.png',
	'resources/editor/authoring-runtime/manifest.json',
	'resources/editor/authoring-runtime/Basics.fui',
	'resources/editor/authoring-runtime/Basics_atlas0.png',
	'resources/editor/project-snapshot.json',
	'resources/editor/editor-icon.svg',
	'resources/editor/icons/icon-192.png',
	'resources/editor/icons/icon-512.png',
	'resources/editor/icons/icon-maskable-512.png',
	'resources/editor/icons/apple-touch-icon.png',
	'manifest.webmanifest',
	'resources/editor/runtime/uam-baseline.json',
	'resources/editor/runtime/openfairygui-backend-browser.js',
	'resources/editor/runtime/image-validation-worker.js',
];

const VERSIONED_INDEX_HTML_SCRIPTS = [
	'laya/laya.core.js',
	'laya/laya.webgl_2D.js',
	'fairygui/fairygui.js',
];

const MAX_CHUNK_BYTES = 500 * 1024;
// OpenFairyGUI 0.17.0 bundles browser-safe codegen emitters, 52 UAM ops, scoped save/revert, incremental saveSession, and fast browser atlas publishing.
const MAX_BACKEND_BUNDLE_BYTES = 1_200_000;
const MAX_WORKER_BUNDLE_BYTES = 150_000;

function sha256Hex(buffer) {
	return createHash('sha256').update(buffer).digest('hex');
}

function walkRuntimePublicAssets(rootDir, currentDir = rootDir, results = []) {
	for (const entry of readdirSync(currentDir, { withFileTypes: true })) {
		const fullPath = path.join(currentDir, entry.name);
		if (entry.isDirectory()) {
			if (entry.name.startsWith('.')) continue;
			walkRuntimePublicAssets(rootDir, fullPath, results);
		} else if (
			entry.isFile()
			&& entry.name !== '_headers'
			&& entry.name !== '_redirects'
			&& !entry.name.startsWith('.')
			&& entry.name !== 'Thumbs.db'
			&& entry.name !== 'desktop.ini'
			&& !/\.(meta|map)$|\.d\.ts$/.test(entry.name)
		) {
			results.push(path.relative(rootDir, fullPath).replaceAll(path.sep, '/'));
		}
	}
	return results;
}

function walkFiles(dir, results = []) {
	for (const entry of readdirSync(dir, { withFileTypes: true })) {
		const fullPath = path.join(dir, entry.name);
		if (entry.isDirectory()) {
			walkFiles(fullPath, results);
		} else {
			results.push(fullPath);
		}
	}
	return results;
}

const moduleRoot = resolveOpenFairyGuiModuleRoot(process.argv[2]);
const expectedVersion = resolveExpectedOpenFairyGuiVersion();
assertOpenFairyGuiPackageVersions(moduleRoot, expectedVersion);

// 1. Compact runtime JSON artifacts
for (const relPath of [
	'assets/resources/editor/project-snapshot.json',
	'assets/resources/editor/runtime/uam-baseline.json',
]) {
	assert(existsSync(relPath), `Missing static runtime JSON: ${relPath}`);
	const raw = readFileSync(relPath, 'utf8');
	assert(
		!/\r?\n\s+/.test(raw),
		`${relPath} must be compact JSON without pretty-print indentation.`,
	);
	JSON.parse(raw);
}

// 2. Offline minified browser runtime and worker bundles
const prepareScript = readFileSync('scripts/prepare-browser-runtime.mjs', 'utf8');
assert(
	!/\bnpx\b|esbuild@/.test(prepareScript),
	'scripts/prepare-browser-runtime.mjs must bundle locally without shelling out to npx/esbuild.',
);

const backendBundlePath = path.resolve('assets/resources/editor/runtime/openfairygui-backend-browser.js');
const workerBundlePath = path.resolve('assets/resources/editor/runtime/image-validation-worker.js');
assert(existsSync(backendBundlePath), 'Missing openfairygui-backend-browser.js bundle.');
assert(existsSync(workerBundlePath), 'Missing image-validation-worker.js bundle.');

const backendBundleSource = readFileSync(backendBundlePath, 'utf8');
const workerBundleSource = readFileSync(workerBundlePath, 'utf8');
const backendBundleBytes = statSync(backendBundlePath).size;
const workerBundleBytes = statSync(workerBundlePath).size;

assert(
	backendBundleBytes > 100_000 && backendBundleBytes < MAX_BACKEND_BUNDLE_BYTES,
	`openfairygui-backend-browser.js size (${backendBundleBytes}) out of expected minified range.`,
);
assert(
	backendBundleSource.split(/\r?\n/).length < 200,
	'openfairygui-backend-browser.js must stay minified.',
);
assert(
	backendBundleSource.includes('./image-validation-worker.js'),
	'openfairygui-backend-browser.js must preserve relative ./image-validation-worker.js reference.',
);
assert(
	!backendBundleSource.includes('/assets/image-validation-worker-'),
	'openfairygui-backend-browser.js must not contain rewritten /assets/image-validation-worker-* URL.',
);

assert(
	workerBundleBytes > 1_000 && workerBundleBytes < MAX_WORKER_BUNDLE_BYTES,
	`image-validation-worker.js size (${workerBundleBytes}) out of expected minified range.`,
);
assert(
	workerBundleSource.split(/\r?\n/).length < 100,
	'image-validation-worker.js must stay minified.',
);
assert(
	!/^\s*import\s/m.test(workerBundleSource),
	'image-validation-worker.js must remain self-contained without static imports.',
);

const backendModule = await importFile(backendBundlePath);
for (const exportName of [
	'BackendRuntime',
	'createBackendStorageFileSystem',
	'compileBackendSessionComponentPreview',
	'createBackendHostController',
	'ProjectReader',
	'liftDocumentToUamProject',
	'parseProjectManifest',
	'validateProjectManifest',
	'encodeJta',
	'parseJta',
	'extractTranslationStrings',
	'parseStringsXml',
	'serializeStringsXml',
	'applyUamTransaction',
	'applyUamTransactionAsync',
	'lintUamProject',
	'publishBrowser',
]) {
	assert.equal(
		typeof backendModule[exportName],
		'function',
		`openfairygui-backend-browser.js must export ${exportName}.`,
	);
}
assert(
	Array.isArray(backendModule.BROWSER_PUBLISH_PROJECT_TYPES)
		&& backendModule.BROWSER_PUBLISH_PROJECT_TYPES.includes('layabox'),
	'openfairygui-backend-browser.js must export BROWSER_PUBLISH_PROJECT_TYPES.',
);

// 3. CSP-safe dynamic import & versioned asset URLs in source
const bridgeSource = readFileSync('src/editor/services/BrowserLiveSessionBridge.ts', 'utf8');
assert(
	!/new Function\s*\(/.test(bridgeSource),
	'BrowserLiveSessionBridge.ts must not use new Function() for dynamic import.',
);
assert(
	bridgeSource.includes('import(/* @vite-ignore */ bundleUrl)'),
	'BrowserLiveSessionBridge.ts must use native import(/* @vite-ignore */ bundleUrl).',
);
assert(
	bridgeSource.includes('method: "HEAD"'),
	'BrowserLiveSessionBridge.ts must probe backend bundle with HEAD before importing.',
);
assert(
	bridgeSource.includes('withRuntimeAssetVersion'),
	'BrowserLiveSessionBridge.ts must append runtime asset versions.',
);

const snapshotLoaderSource = readFileSync('src/editor/services/ProjectSnapshotLoader.ts', 'utf8');
assert(
	snapshotLoaderSource.includes('withRuntimeAssetVersion'),
	'ProjectSnapshotLoader.ts must append runtime asset versions.',
);

const mainSource = readFileSync('src/Main.ts', 'utf8');
assert(
	mainSource.includes('installRuntimeAssetUrlFormatter()'),
	'Main.ts must install Laya.URL static asset versioning before loading UI packages.',
);
assert(
	mainSource.includes('withRuntimeAssetVersion("fairygui/rawinflate.min.js")'),
	'Main.ts must version fairygui/rawinflate.min.js.',
);

const runtimeLoaderSource = readFileSync('src/editor/runtime/AuthoringRuntimePackageLoader.ts', 'utf8');
assert(
	runtimeLoaderSource.includes('withRuntimeAssetVersion'),
	'AuthoringRuntimePackageLoader.ts must append runtime asset versions to static manifest and package descriptors.',
);

const spineLoaderSource = readFileSync('src/editor/runtime/SpineRuntimeLoader.ts', 'utf8');
assert(
	spineLoaderSource.includes('withRuntimeAssetVersion'),
	'SpineRuntimeLoader.ts must append runtime asset versions to lazy-loaded Spine runtime scripts.',
);

// 4. Built vite-dist hygiene
const viteDistDir = path.resolve('vite-dist');
const viteDistAssetsDir = path.join(viteDistDir, 'assets');
assert(existsSync(path.join(viteDistDir, 'index.html')), 'Missing vite-dist/index.html; run npm run build first.');
assert(existsSync(viteDistAssetsDir), 'Missing vite-dist/assets directory; run npm run build first.');

const distFiles = walkFiles(viteDistDir);
const forbiddenFiles = distFiles.filter((filePath) => /\.(meta|map)$|\.d\.ts$/.test(filePath));
assert.deepEqual(
	forbiddenFiles,
	[],
	`vite-dist must not ship non-runtime metadata/maps/d.ts files: ${forbiddenFiles.join(', ')}`,
);

const viteDistBytes = distFiles.reduce((total, filePath) => total + statSync(filePath).size, 0);
const jsChunks = readdirSync(viteDistAssetsDir)
	.filter((name) => name.endsWith('.js'))
	.map((name) => {
		const fullPath = path.join(viteDistAssetsDir, name);
		return {
			name,
			bytes: statSync(fullPath).size,
			source: readFileSync(fullPath, 'utf8'),
		};
	});

assert(jsChunks.length >= 2, `Expected code-split chunks in vite-dist/assets, found ${jsChunks.length}.`);
let maxChunkBytes = 0;
for (const chunk of jsChunks) {
	maxChunkBytes = Math.max(maxChunkBytes, chunk.bytes);
	assert(
		chunk.bytes < MAX_CHUNK_BYTES,
		`Chunk ${chunk.name} (${chunk.bytes} bytes) exceeds 500 KiB budget.`,
	);
	assert(
		!/new Function\s*\([^)]*import/.test(chunk.source),
		`Chunk ${chunk.name} must not contain new Function(...) dynamic import.`,
	);
}

function escapeRegExp(value) {
	return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const combinedChunks = jsChunks.map((chunk) => chunk.source).join('\n');
const indexHtmlSource = readFileSync(path.join(viteDistDir, 'index.html'), 'utf8');
const runtimePublicAssets = walkRuntimePublicAssets(path.resolve('assets')).sort();
for (const requiredRelPath of REQUIRED_VERSIONED_RUNTIME_ASSETS) {
	assert(
		runtimePublicAssets.includes(requiredRelPath),
		`Missing required static runtime asset under assets/: ${requiredRelPath}`,
	);
}
const runtimeAssetVersions = {};
for (const relPath of runtimePublicAssets) {
	const srcPath = path.resolve('assets', relPath);
	const distPath = path.resolve(viteDistDir, relPath);
	assert(existsSync(srcPath), `Missing source runtime asset: ${srcPath}`);
	assert(existsSync(distPath), `Missing built runtime asset: ${distPath}`);
	const srcHash = sha256Hex(readFileSync(srcPath));
	const distHash = sha256Hex(readFileSync(distPath));
	assert.equal(distHash, srcHash, `vite-dist/${relPath} is out of sync with assets/${relPath}; rerun npm run build.`);
	const shortVersion = srcHash.slice(0, 12);
	runtimeAssetVersions[relPath] = shortVersion;
	const entryPattern = new RegExp(`['"\`]${escapeRegExp(relPath)}['"\`]\\s*:\\s*['"\`]${shortVersion}['"\`]`);
	assert(
		entryPattern.test(combinedChunks),
		`Built JS chunks are missing version entry ${relPath} -> ${shortVersion}.`,
	);
}
for (const scriptRelPath of VERSIONED_INDEX_HTML_SCRIPTS) {
	const shortVersion = runtimeAssetVersions[scriptRelPath];
	assert(
		indexHtmlSource.includes(`./${scriptRelPath}?v=${shortVersion}`),
		`vite-dist/index.html must reference ./${scriptRelPath}?v=${shortVersion} to prevent stale engine cache skew.`,
	);
}

// 5. Cloudflare Pages _headers hygiene
const srcHeadersPath = path.resolve('assets', '_headers');
const distHeadersPath = path.resolve(viteDistDir, '_headers');
assert(existsSync(srcHeadersPath), 'Missing Cloudflare Pages headers file: assets/_headers');
assert(existsSync(distHeadersPath), 'Missing built Cloudflare Pages headers file: vite-dist/_headers');
const srcHeadersBytes = readFileSync(srcHeadersPath);
const distHeadersBytes = readFileSync(distHeadersPath);
assert.equal(
	sha256Hex(distHeadersBytes),
	sha256Hex(srcHeadersBytes),
	'vite-dist/_headers is out of sync with assets/_headers; rerun npm run build.',
);
assert(
	!/['"`]_headers['"`]\s*:/.test(combinedChunks),
	'Built JS chunks must not include Cloudflare Pages _headers inside __FAIRYGUI_RUNTIME_ASSET_VERSIONS__.',
);
const headersText = distHeadersBytes.toString('utf8');
for (const requiredBlock of [
	/^\s*\/\r?\n\s+Cache-Control:\s*no-cache\s*$/m,
	/^\s*\/index\.html\r?\n\s+Cache-Control:\s*no-cache\s*$/m,
	/^\s*\/sw\.js\r?\n\s+Cache-Control:\s*no-cache\s*$/m,
	/^\s*\/manifest\.webmanifest\r?\n\s+Cache-Control:\s*no-cache\s*$/m,
	/^\s*\/assets\/\*\r?\n\s+Cache-Control:\s*public,\s*max-age=31536000,\s*immutable\s*$/m,
	/^\s*\/laya\/\*\r?\n\s+Cache-Control:\s*public,\s*max-age=31536000,\s*immutable\s*$/m,
	/^\s*\/fairygui\/\*\r?\n\s+Cache-Control:\s*public,\s*max-age=31536000,\s*immutable\s*$/m,
	/^\s*\/resources\/\*\r?\n\s+Cache-Control:\s*public,\s*max-age=31536000,\s*immutable\s*$/m,
	/^\s*\/resources\/editor\/runtime\/image-validation-worker\.js\r?\n\s+!\sCache-Control\r?\n\s+Cache-Control:\s*no-cache\s*$/m,
	/^\s*\/resources\/editor\/icons\/\*\r?\n\s+!\sCache-Control\r?\n\s+Cache-Control:\s*public,\s*max-age=86400\s*$/m,
]) {
	assert(
		requiredBlock.test(headersText),
		`vite-dist/_headers is missing expected Cache-Control rule matching ${requiredBlock}.`,
	);
}

// 6. PWA manifest, PNG icons, and generated Service Worker hygiene
for (const linkedRelPath of [
	'manifest.webmanifest',
	'resources/editor/editor-icon.svg',
	'resources/editor/icons/icon-192.png',
	'resources/editor/icons/apple-touch-icon.png',
]) {
	const shortVersion = runtimeAssetVersions[linkedRelPath];
	assert(
		indexHtmlSource.includes(`./${linkedRelPath}?v=${shortVersion}`),
		`vite-dist/index.html must reference ./${linkedRelPath}?v=${shortVersion}.`,
	);
}

const manifestPath = path.join(viteDistDir, 'manifest.webmanifest');
assert(existsSync(manifestPath), 'Missing built PWA manifest: vite-dist/manifest.webmanifest');
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
assert.equal(manifest.name, 'FairyGUI Editor Online', 'PWA manifest name mismatch.');
assert.equal(manifest.display, 'standalone', 'PWA manifest display must be standalone.');
assert.equal(manifest.start_url, './', 'PWA manifest start_url must be ./ for subpath compatibility.');
assert.equal(manifest.scope, './', 'PWA manifest scope must be ./ for subpath compatibility.');
assert(Array.isArray(manifest.icons) && manifest.icons.length >= 3, 'PWA manifest must declare icons.');
for (const icon of manifest.icons) {
	assert(typeof icon.src === 'string' && icon.src.length > 0, 'PWA manifest icon must declare src.');
	const iconRelPath = icon.src.replace(/^\.\//, '');
	const iconFile = path.join(viteDistDir, iconRelPath);
	assert(existsSync(iconFile), `PWA manifest icon file missing in vite-dist: ${iconRelPath}`);
}
assert(
	manifest.icons.some((icon) => icon.sizes === '192x192' && icon.type === 'image/png' && icon.purpose === 'any'),
	'PWA manifest must include a 192x192 PNG icon with purpose "any".',
);
assert(
	manifest.icons.some((icon) => icon.sizes === '512x512' && icon.type === 'image/png' && icon.purpose === 'any'),
	'PWA manifest must include a 512x512 PNG icon with purpose "any".',
);
assert(
	manifest.icons.some((icon) => icon.sizes === '512x512' && icon.type === 'image/png' && icon.purpose === 'maskable'),
	'PWA manifest must include a 512x512 PNG icon with purpose "maskable".',
);

function readPngDimensions(filePath) {
	const bytes = readFileSync(filePath);
	assert(
		bytes.length >= 24 && bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
		`Invalid PNG signature in ${filePath}`,
	);
	return {
		width: bytes.readUInt32BE(16),
		height: bytes.readUInt32BE(20),
	};
}

for (const [iconRelPath, expectedSize] of [
	['resources/editor/icons/icon-192.png', 192],
	['resources/editor/icons/icon-512.png', 512],
	['resources/editor/icons/icon-maskable-512.png', 512],
	['resources/editor/icons/apple-touch-icon.png', 180],
]) {
	const dims = readPngDimensions(path.join(viteDistDir, iconRelPath));
	assert.deepEqual(
		dims,
		{ width: expectedSize, height: expectedSize },
		`${iconRelPath} PNG dimensions must be ${expectedSize}x${expectedSize}.`,
	);
}

const swPath = path.join(viteDistDir, 'sw.js');
assert(existsSync(swPath), 'Missing generated PWA Service Worker: vite-dist/sw.js');
const swSource = readFileSync(swPath, 'utf8');
new Function(swSource);
assert(
	!/['"`]sw\.js['"`]\s*:/.test(combinedChunks),
	'Built JS chunks must not include generated sw.js inside __FAIRYGUI_RUNTIME_ASSET_VERSIONS__.',
);
assert(
	!combinedChunks.includes('__FAIRYGUI_PWA_ENABLED__'),
	'Built JS chunks must statically inline __FAIRYGUI_PWA_ENABLED__ during vite build.',
);
const precacheUrlsMatch = swSource.match(/const PRECACHE_URLS = (\[[\s\S]*?\]);/);
assert(precacheUrlsMatch, 'vite-dist/sw.js must define PRECACHE_URLS.');
const precacheUrls = JSON.parse(precacheUrlsMatch[1]);
assert(precacheUrls.includes('./'), 'vite-dist/sw.js must precache ./ navigation shell.');
assert(
	precacheUrls.includes('./resources/editor/runtime/image-validation-worker.js'),
	'vite-dist/sw.js must precache unversioned image-validation-worker.js.',
);
assert(
	precacheUrls.includes(
		`./resources/editor/runtime/openfairygui-backend-browser.js?v=${runtimeAssetVersions['resources/editor/runtime/openfairygui-backend-browser.js']}`,
	),
	'vite-dist/sw.js must precache versioned openfairygui-backend-browser.js.',
);
for (const chunk of jsChunks) {
	assert(
		precacheUrls.includes(`./assets/${chunk.name}`),
		`vite-dist/sw.js must precache built chunk ./assets/${chunk.name}.`,
	);
}
for (const lazyOrOptionalPattern of [/laya\.spine\.js/, /spine-core-/, /uam-baseline\.json/, /authoring-runtime\//]) {
	assert(
		!precacheUrls.some((entry) => lazyOrOptionalPattern.test(entry)),
		`vite-dist/sw.js must not eagerly precache lazy/optional asset matching ${lazyOrOptionalPattern}.`,
	);
}
assert(
	swSource.includes('request.method !== "GET" && request.method !== "HEAD"'),
	'vite-dist/sw.js must skip non-GET/HEAD requests.',
);
assert(
	swSource.includes('ignoreVary: true'),
	'vite-dist/sw.js must pass ignoreVary: true so CORS module scripts match precached entries.',
);
assert(
	swSource.includes('event.data.type === "SKIP_WAITING"'),
	'vite-dist/sw.js must gate skipWaiting() behind explicit SKIP_WAITING message.',
);

console.log(
	JSON.stringify({
		ok: true,
		openfairyguiVersion: expectedVersion,
		viteDistBytes,
		viteDistFiles: distFiles.length,
		chunkCount: jsChunks.length,
		maxChunkBytes,
		backendBundleBytes,
		workerBundleBytes,
		versionedRuntimeAssetCount: runtimePublicAssets.length,
		pwaPrecacheCount: precacheUrls.length,
	}),
);
