// Builds the static site into dist/: minifies the JS and CSS, copies the HTML.
// script.js relies on global functions (inline onclick="..." handlers), so files are
// minified one by one and NOT bundled/wrapped, which keeps top-level names intact.
const esbuild = require('esbuild');
const fs = require('fs');
const path = require('path');

const out = path.join(__dirname, 'dist');
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });

for (const f of ['script.js', 'qrcode.js', 'logo.js', 'bg.js']) {
  const r = esbuild.transformSync(fs.readFileSync(f, 'utf8'), { minify: true, loader: 'js', legalComments: 'none' });
  fs.writeFileSync(path.join(out, f), r.code);
}
const css = esbuild.transformSync(fs.readFileSync('style.css', 'utf8'), { minify: true, loader: 'css' });
fs.writeFileSync(path.join(out, 'style.css'), css.code);
for (const f of ['index.html', 'app.html']) fs.copyFileSync(f, path.join(out, f));
console.log('Built to dist/:', fs.readdirSync(out).join(', '));
