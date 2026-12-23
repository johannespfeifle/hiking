// Prepares the built site for hosts that know nothing about the app's own addresses.
const fs = require('fs');

const base = process.env.BASE_PATH ?? '';
const html = fs
  .readFileSync('dist/index.html', 'utf8')
  .replace('href="/manifest.json"', `href="${base}/manifest.json"`)
  .replaceAll('url(/fonts/', `url(${base}/fonts/`);
fs.writeFileSync('dist/index.html', html);
// GitHub Pages shows this file for unknown addresses, and the app then opens the right page.
fs.writeFileSync('dist/404.html', html);
