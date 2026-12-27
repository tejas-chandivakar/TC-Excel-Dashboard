// Bundle src/ into a single offline dashboard.html (JS + CSS inlined).

import esbuild from 'esbuild';
import { readFile, writeFile } from 'node:fs/promises';

const result = await esbuild.build({
  entryPoints: ['src/main.js'],
  bundle: true,
  minify: true,
  format: 'iife',
  platform: 'browser',
  conditions: ['browser'],
  target: ['es2020'],
  write: false,
  outdir: 'out',
  charset: 'utf8',
  legalComments: 'none',
});

let js = '', css = '';
for (const f of result.outputFiles) {
  if (f.path.endsWith('.js')) js = f.text;
  else if (f.path.endsWith('.css')) css = f.text;
}

const html = `<!DOCTYPE html>
<html lang="gu">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Excel Dashboard</title>
<style>${css}</style>
</head>
<body>
<div id="app"></div>
<script>${js}</script>
</body>
</html>`;

await writeFile('dashboard.html', html, 'utf8');
const kb = (Buffer.byteLength(html) / 1024).toFixed(0);
console.log(`dashboard.html written — ${kb} KB (js ${(js.length / 1024).toFixed(0)} KB, css ${(css.length / 1024).toFixed(0)} KB)`);
