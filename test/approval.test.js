'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const fs = require('node:fs');

function fixture(answers) {
  const file = require.resolve('../extension');
  const host = new Module(file, module);
  host.filename = file;
  const prompts = [];
  const calls = [];
  const window = {
    showWarningMessage: async (_, options, action) => {
      assert.ok(options.modal);
      prompts.push(action);
      const answer = answers.shift();
      return typeof answer === 'function' ? answer() : answer;
    },
    showInformationMessage() {}
  };
  const load = Module.createRequire(file);
  host.require = id => id === 'vscode' ? {window} : load(id);
  host._compile(fs.readFileSync(file, 'utf8'), file);
  const provider = Object.create(host.exports.ArchitectureViewProvider.prototype);
  const info = {repoRoot:process.cwd(), branch:'main', remote:'origin'};
  const git = {
    info: () => info, commit: () => {calls.push('commit'); return 'ok';},
    pushPlan: () => ({commits:'abc local work',ref:'refs/heads/main',remote:'origin'}),
    push: () => calls.push('push')
  };
  const context = {info, git, files:['a.js'], findings:[], diff:'change'};
  const message = {scope:'all',commitMessage:'finish module'};
  Object.assign(provider, {workspaceRoot:info.repoRoot, model:{modules:[]}, gitContext:()=>context,
    refresh() {}, checkSync() {}});
  provider.lastGitPreview = provider.previewSignature(context, message);
  return {calls, prompts, context, run:()=>provider.commitGit(message,true)};
}

test('cancel commit, cancel push, and approve both independently', async () => {
  for (const [answers, expected, prompts] of [
    [[undefined],[],['Commit']],
    [['Commit',undefined],['commit'],['Commit','Push']],
    [['Commit','Push'],['commit','push'],['Commit','Push']]
  ]) {
    const f = fixture(answers);
    await f.run();
    assert.deepEqual(f.calls,expected);
    assert.deepEqual(f.prompts,prompts);
  }
});

test('changed content invalidates approval while dialog is open', async () => {
  const f = fixture([()=>{f.context.diff='edited'; return 'Commit';}]);
  await assert.rejects(f.run(),/Preview again/);
  assert.deepEqual(f.calls,[]);
});
