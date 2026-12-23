// Copies the files the browser loads by itself, outside the bundle.
/* global __dirname */
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const target = path.join(root, 'public', 'vendor');
fs.mkdirSync(target, { recursive: true });
for (const file of [
  'maplibre-gl/dist/maplibre-gl-worker.mjs',
  'maplibre-gl/dist/maplibre-gl-shared.mjs',
  'sql.js/dist/sql-wasm-browser.wasm',
]) {
  fs.copyFileSync(path.join(root, 'node_modules', file), path.join(target, path.basename(file)));
}
