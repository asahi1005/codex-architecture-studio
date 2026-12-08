'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const {execFileSync} = require('node:child_process');
const {GitService} = require('../lib/git-service');

test('completed, selected and whole-project commits reach a local remote in order', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-upload-'));
  t.after(() => fs.rmSync(dir, {recursive:true, force:true}));
  const work = path.join(dir,'work');
  const remote = path.join(dir,'remote.git');
  const git = (...args) => execFileSync('git',args,{cwd:dir,encoding:'utf8'}).trim();
  git('init','--bare',remote);
  git('init','-b','main',work);
  const service = new GitService(work);
  service.run(['config','user.name','Studio Test']);
  service.run(['config','user.email','studio@example.invalid']);
  service.run(['remote','add','origin',remote]);
  const modules = ['core','ui'].map((id,i) => ({id,files:[id+'.js'],status:i?'in-progress':'completed'}));
  for (const file of ['core.js','ui.js','notes.txt']) fs.writeFileSync(path.join(work,file),file);
  service.run(['add','--','notes.txt']);
  assert.match(service.syncStatus(), /3 changed file\(s\) · No local commits/);
  for (const [scope,file] of [['completed','core.js'],['selected','ui.js'],['all','notes.txt']]) {
    const files = service.scopedFiles({modules},scope,['ui']);
    assert.deepEqual(files,[file]);
    service.commit(files,scope);
    assert.match(service.syncStatus(), /Remote branch not yet created|1 ahead, 0 behind/);
    const plan = service.pushPlan();
    assert.match(plan.commits,new RegExp(scope));
    service.push(plan);
    assert.equal(git('--git-dir',remote,'diff-tree','--root','--no-commit-id','--name-only','-r','main'),file);
    assert.equal(service.pushPlan().commits,'');
    assert.match(service.syncStatus(), /Synchronized/);
  }
});
