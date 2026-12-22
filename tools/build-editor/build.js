/**
* @description Builds the ScriptTask editor bundle and the licence file for the code it includes.
* Usage: npm install && npm run build   (run in tools/build-editor)
* @author Desmond Duval
* @license Apache-2.0
*/

"use strict";

const esbuild = require('esbuild');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const OUT_DIR = path.join(__dirname, '..', '..', 'includes', 'vendor');
const OUT = path.join(OUT_DIR, 'st-codemirror.min.js');
// The bundle is written in parts, which scripttask.js (serveEditorBundle) joins, so that every file in the plugin's zip
// stays under 64 KB compressed. See issue #14.
const PARTS = 3; // Same number as in scripttask.js
const MAX_COMPRESSED = 60000;

esbuild.build({
    entryPoints: [path.join(__dirname, 'src', 'editor.js')],
    bundle: true,
    minify: true,
    format: 'iife',
    target: ['es2020'],
    legalComments: 'none',
    metafile: true,
    write: false,
    banner: { js: '/* ScriptTask editor: CodeMirror 6 and code themes, MIT licensed (see LICENSE-codemirror). Built by tools/build-editor. */' },
    outfile: OUT
}).then((result) => {
    const bundle = Buffer.from(result.outputFiles[0].contents), size = Math.ceil(bundle.length / PARTS);
    for (let i = 0; i < PARTS; i++) {
        const part = bundle.subarray(i * size, (i + 1) * size);
        if (zlib.deflateRawSync(part).length > MAX_COMPRESSED) throw new Error('Part ' + (i + 1) + ' is too large: raise PARTS here and EDITOR_BUNDLE_PARTS in scripttask.js');
        fs.writeFileSync(OUT + '.part' + (i + 1), part);
    }
    // Collect the licence of every package that ended up in the bundle
    const packages = new Map();
    Object.keys(result.metafile.inputs).forEach((input) => {
        const m = /node_modules\/((?:@[^/]+\/)?[^/]+)\//.exec(input);
        if (m == null || packages.has(m[1])) return;
        const dir = path.join(__dirname, 'node_modules', m[1]);
        const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
        const licenceFile = fs.readdirSync(dir).find((f) => /^licen[cs]e/i.test(f));
        let text = licenceFile ? fs.readFileSync(path.join(dir, licenceFile), 'utf8').trim() : '';
        // Some packages declare a licence but don't ship its text; use the text from their source repository (licenses/)
        const repo = /github\.com\/([^/]+)\/([^/.]+)/.exec(JSON.stringify(pkg.repository || ''));
        const fallback = repo ? path.join(__dirname, 'licenses', repo[1] + '-' + repo[2] + '.LICENSE') : null;
        if (!text && fallback && fs.existsSync(fallback)) text = fs.readFileSync(fallback, 'utf8').trim();
        packages.set(m[1], { version: pkg.version, license: pkg.license, text: text });
    });
    let out = 'Third-party code in st-codemirror.min.js\n========================================\n\n';
    [...packages.keys()].sort().forEach((name) => { const p = packages.get(name); out += name + ' ' + p.version + ' (' + p.license + ')\n'; });
    // Print each distinct licence text once, with the packages it covers
    const byText = new Map();
    packages.forEach((p, name) => { const key = p.text || ('(' + p.license + ', no licence file in package)'); if (!byText.has(key)) byText.set(key, []); byText.get(key).push(name); });
    byText.forEach((names, text) => { out += '\n----------------------------------------\n' + names.sort().join(', ') + '\n\n' + text + '\n'; });
    fs.writeFileSync(path.join(OUT_DIR, 'LICENSE-codemirror'), out);
    console.log('Wrote ' + OUT + ' in ' + PARTS + ' parts (' + Math.round(bundle.length / 1024) + ' KB) with ' + packages.size + ' packages');
}).catch((e) => { console.error(e); process.exit(1); });
