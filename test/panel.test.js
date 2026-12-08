'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {spawn} = require('node:child_process');
const {once} = require('node:events');

test('each C source opens its own URL and newly created files become available', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(),'studio-files-'));
  t.after(() => fs.rmSync(root,{recursive:true,force:true}));
  const files = ['main.c','worker.c','timer.c'];
  fs.writeFileSync(path.join(root,'architecture.json'), JSON.stringify({version:1,name:'Test',modules:[{id:'server',name:'Server',files}]}));
  for (const file of files.slice(0,2)) fs.writeFileSync(path.join(root,file),'// '+file);
  const child = spawn(process.execPath,[path.resolve(__dirname,'../panel.js'),root],{stdio:['ignore','pipe','inherit']});
  t.after(() => child.kill());
  const [chunk] = await once(child.stdout,'data');
  const base = chunk.toString().trim();
  const read = async route => {
    const response = await fetch(base+route);
    assert.equal(response.status,200);
    return response.text();
  };
  const graph = await read('');
  assert.match(graph,/target="_blank" rel="noopener" href="code\?id=server&amp;file=worker.c"/);
  assert.match(graph,/○ timer.c/);
  assert.doesNotMatch(graph,/href="[^"]*file=timer.c"/);
  const source = await read('code?id=server&file=worker.c');
  assert.match(source,/<title>worker.c<\/title>/);
  assert.match(source,/<code>\/\/ worker.c<\/code>/);
  fs.writeFileSync(path.join(root,'timer.c'),'// timer');
  assert.match(await read('nodes'),/● timer.c/);
});
