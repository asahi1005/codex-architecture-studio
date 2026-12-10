'use strict';
const test=require('node:test'), assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {inspectSources}=require('../lib/source-map');
const {renderDiagram}=require('../lib/diagram');

test('distinguishes declared module edges, literal imports and unlisted source',t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'studio-map-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const files={'a.js':"// require('./ghost')\nrequire('./b')",'b.js':'','ghost.js':'','new.py':'','main.c':'#include "core.h"','core.h':''};
  for(const [file,content] of Object.entries(files))fs.writeFileSync(path.join(root,file),content);
  const model={modules:[{id:'a',name:'App',files:['a.js','main.c'],dependsOn:['b']},{id:'b',name:'Core',files:['ghost.js','b.js','core.h']}]};
  const {relations,missing}=inspectSources(root,model);
  assert.deepEqual(missing,['new.py']);
  assert.deepEqual(relations,[{from:'a.js',to:'b.js',kind:'require'},{from:'main.c',to:'core.h',kind:'#include'}]);
  const html=renderDiagram(model,root);
  assert.equal((html.match(/<line /g)||[]).length,3);
  assert.match(html,/stroke-dasharray/);
  assert.match(html,/尚未納入架構/);
  model.modules[0].group='執行核心';
  model.modules[0].fileStatus={'main.c':'blocked'};
  model.fileDependencies=[{from:'main.c',to:'b.js'}];
  const custom=renderDiagram(model,root);
  assert.match(custom,/執行核心/);
  assert.match(custom,/● main.c<small>受阻/);
  assert.match(custom,/main.c → b.js \(手動宣告\)/);
  assert.equal((custom.match(/<line /g)||[]).length,4);
});
