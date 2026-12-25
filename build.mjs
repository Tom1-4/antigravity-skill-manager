import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_HTML = path.join(__dirname, 'ui', 'index.html');

const result = await esbuild.build({
  entryPoints: [path.join(__dirname, 'src', 'app.js')],
  bundle: true,
  minify: true,
  format: 'iife',
  target: ['es2020'],
  write: false,
});

const js = result.outputFiles[0].text;
const css = fs.readFileSync(path.join(__dirname, 'src', 'styles.css'), 'utf-8');
const template = fs.readFileSync(path.join(__dirname, 'src', 'template.html'), 'utf-8');

const html = template
  .replace('/*__INLINE_CSS__*/', () => css)
  .replace('/*__INLINE_JS__*/', () => js.replace(/<\/script/gi, '<\\/script'));

fs.mkdirSync(path.dirname(OUT_HTML), { recursive: true });
fs.writeFileSync(OUT_HTML, html, 'utf-8');
console.log(`Built ${OUT_HTML} (${(Buffer.byteLength(html, 'utf-8') / 1024).toFixed(1)} KB)`);
