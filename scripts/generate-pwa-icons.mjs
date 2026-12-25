import { mkdirSync, readFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const require = createRequire(import.meta.url);
const sharp = require('sharp');

const SOURCE_SVG_PATH = path.resolve('assets/resources/editor/editor-icon.svg');
const OUTPUT_DIR = path.resolve('assets/resources/editor/icons');

/**
 * Builds a full-bleed 1024x1024 SVG suitable for maskable / iOS touch icons
 * by removing the outer rounded-tile transparent margin and scaling the
 * selection frame + OpenFairyGUI emblem inside the W3C 80% safe zone.
 */
function buildFullBleedIconSvg(scaleFactor) {
	return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024">
  <defs>
    <linearGradient id="bg-full" x1="120" y1="88" x2="904" y2="940" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#222a31" />
      <stop offset="55%" stop-color="#171d22" />
      <stop offset="100%" stop-color="#101418" />
    </linearGradient>
    <radialGradient id="teal-full" cx="76%" cy="22%" r="60%">
      <stop offset="0%" stop-color="#2dd4bf" stop-opacity="0.28" />
      <stop offset="55%" stop-color="#0f766e" stop-opacity="0.08" />
      <stop offset="100%" stop-color="#0f766e" stop-opacity="0" />
    </radialGradient>
    <radialGradient id="amber-full" cx="46%" cy="62%" r="50%">
      <stop offset="0%" stop-color="#ff9b24" stop-opacity="0.24" />
      <stop offset="100%" stop-color="#ff9b24" stop-opacity="0" />
    </radialGradient>
    <linearGradient id="frame-full" x1="168" y1="168" x2="856" y2="856" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#5eead4" stop-opacity="0.9" />
      <stop offset="55%" stop-color="#2dd4bf" stop-opacity="0.58" />
      <stop offset="100%" stop-color="#7dd3fc" stop-opacity="0.88" />
    </linearGradient>
  </defs>

  <rect x="0" y="0" width="1024" height="1024" fill="url(#bg-full)" />
  <rect x="0" y="0" width="1024" height="1024" fill="url(#teal-full)" />
  <rect x="0" y="0" width="1024" height="1024" fill="url(#amber-full)" />

  <g stroke="#5eead4" stroke-opacity="0.09" stroke-width="4">
    <line x1="256" y1="0" x2="256" y2="1024" />
    <line x1="512" y1="0" x2="512" y2="1024" />
    <line x1="768" y1="0" x2="768" y2="1024" />
    <line x1="0" y1="256" x2="1024" y2="256" />
    <line x1="0" y1="512" x2="1024" y2="512" />
    <line x1="0" y1="768" x2="1024" y2="768" />
  </g>

  <g transform="translate(512 512) scale(${scaleFactor}) translate(-512 -512)">
    <g fill="none">
      <rect x="172" y="172" width="680" height="680" rx="44" stroke="url(#frame-full)" stroke-width="16" stroke-dasharray="30 20" stroke-opacity="0.76" />
      <rect x="146" y="146" width="56" height="56" rx="14" fill="#171d22" stroke="#5eead4" stroke-width="15" />
      <rect x="822" y="146" width="56" height="56" rx="14" fill="#171d22" stroke="#7dd3fc" stroke-width="15" />
      <rect x="146" y="822" width="56" height="56" rx="14" fill="#171d22" stroke="#2dd4bf" stroke-width="15" />
      <rect x="822" y="822" width="56" height="56" rx="14" fill="#171d22" stroke="#ffc127" stroke-width="15" />
    </g>

    <g transform="translate(512 518) scale(0.84) translate(-512 -512)">
      <path fill="#ff9b24" d="M215 320c-11 0-20 9-20 20v268c0 17 9 32 24 40l284 160V490c0-37-20-71-52-90L235 325c-6-3-13-5-20-5Z" />
      <path fill="#e87d07" d="M330 420l122 75c31 19 51 53 51 90v180L345 676c-9-5-15-15-15-26V420Z" />
      <path fill="#ffa41f" d="M195 608c0 17 9 32 24 40l284 160v-57L233 600c-17-10-38-3-38 8Z" />
      <path fill="#ffc127" d="M523 804V550c0-57 31-111 81-141l247-148c0 114-44 221-123 300-57 57-133 104-205 135Z" />
      <path fill="none" stroke="#e87d07" stroke-linecap="round" stroke-width="25" d="M541 673c72-31 140-73 194-126 52-51 88-112 105-180" />
      <path fill="#ffb20e" d="M523 804V647c38-42 93-66 150-68l119 7c-63 91-163 160-269 218Z" />
      <path fill="#f7be4b" d="M523 804V700c50-29 95-63 135-102-41 44-86 82-135 113Z" />
      <path fill="#fff3d1" d="M513 223c9 81 17 89 98 98-81 9-89 17-98 98-9-81-17-89-98-98 81-9 89-17 98-98Z" />
    </g>
  </g>
</svg>`;
}

mkdirSync(OUTPUT_DIR, { recursive: true });
const standardSvgBuffer = readFileSync(SOURCE_SVG_PATH);
const maskableSvgBuffer = Buffer.from(buildFullBleedIconSvg(0.74), 'utf8');
const appleTouchSvgBuffer = Buffer.from(buildFullBleedIconSvg(0.86), 'utf8');

const targets = [
	{ name: 'icon-192.png', size: 192, input: standardSvgBuffer },
	{ name: 'icon-512.png', size: 512, input: standardSvgBuffer },
	{ name: 'icon-maskable-512.png', size: 512, input: maskableSvgBuffer },
	{ name: 'apple-touch-icon.png', size: 180, input: appleTouchSvgBuffer },
];

const summary = [];
for (const target of targets) {
	const outPath = path.join(OUTPUT_DIR, target.name);
	await sharp(target.input, { density: 288 })
		.resize(target.size, target.size, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
		.png({ compressionLevel: 9, adaptiveFiltering: true })
		.toFile(outPath);
	summary.push({
		file: path.relative(process.cwd(), outPath).replaceAll(path.sep, '/'),
		size: `${target.size}x${target.size}`,
		bytes: statSync(outPath).size,
	});
}

console.log(JSON.stringify({ ok: true, icons: summary }));
