'use strict';
const fs = require('node:fs');
const path = require('node:path');
const {insideWorkspace} = require('./architecture-store');

const source = /\.(?:[cm]?[jt]sx?|c|cc|cpp|h|hpp|py|go|rs|java|cs|rb|swift|kt)$/i;
const ignored = new Set(['node_modules','dist','build','coverage','target','vendor','__pycache__']);
const normalize = f => path.normalize(f).split(path.sep).join('/');

function inspectSources(root, model) {
  const declared = new Set(model.modules.flatMap(m => m.files.map(normalize)));
  const missing = [], relations = [];
  function walk(dir) {
    for (const entry of fs.readdirSync(dir,{withFileTypes:true})) {
      if (entry.name.startsWith('.') || entry.isSymbolicLink()) continue;
      const full = path.join(dir,entry.name);
      if (entry.isDirectory() && !ignored.has(entry.name)) walk(full);
      if (entry.isFile() && source.test(entry.name)) {
        const file = normalize(path.relative(root,full));
        if (!declared.has(file)) missing.push(file);
      }
    }
  }
  walk(root);
  for (const file of declared) {
    const full = path.resolve(root,file);
    if (!insideWorkspace(root,full) || !fs.existsSync(full) || !insideWorkspace(fs.realpathSync(root),fs.realpathSync(full))) continue;
    const stat = fs.statSync(full);
    if (!stat.isFile() || stat.size>1024*1024) continue;
    const js = /\.[cm]?js$/i.test(file);
    if (!js && !/\.(c|h|cpp|hpp|cc)$/i.test(file)) continue;
    const text = fs.readFileSync(full,'utf8');
    // Consume comments and quoted strings before looking for a standalone literal require.
    const pattern = js ? /\/\*[\s\S]*?\*\/|\/\/[^\n]*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|(?<![\w$.])require\s*\(\s*(['"])(\.[^'"\n]+)\1\s*\)/g
      : /\/\*[\s\S]*?\*\/|\/\/[^\n]*|^\s*#\s*include\s*["<]([^">\n]+)[">]/gm;
    for (const match of text.matchAll(pattern)) {
      const spec = match[js?2:1];
      if (!spec) continue;
      const relative = path.join(path.dirname(file),spec);
      const candidates = js ? [relative,relative+'.js',path.join(relative,'index.js')] : [relative,path.join('include',spec),spec];
      const target = candidates.map(normalize).find(f=>declared.has(f) && fs.existsSync(path.join(root,f)));
      if (target && !relations.some(r=>r.from===file && r.to===target)) relations.push({from:file,to:target,kind:js?'require':'#include'});
    }
  }
  return {missing:missing.sort(),relations};
}
module.exports={inspectSources,normalize};
