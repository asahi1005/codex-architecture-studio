'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { GitService } = require('../lib/git-service');

test('commit stages and commits only selected paths', () => {
  const calls = [];
  const runner = (_command, args) => { calls.push(args); return Buffer.from('ok'); };
  const git = new GitService(process.cwd(), runner);
  git.commit(['src/a.js', 'test/a.test.js'], 'finish module');
  assert.deepEqual(calls[0], ['add', '--', 'src/a.js', 'test/a.test.js']);
  assert.deepEqual(calls[1], ['commit', '-m', 'finish module', '--', 'src/a.js', 'test/a.test.js']);
});

test('requires a commit message before running git', () => {
  let called = false;
  const git = new GitService(process.cwd(), () => { called = true; });
  assert.throws(() => git.commit(['a.js'], '  '), /required/);
  assert.equal(called, false);
});

test('parses spaces and rename destinations from porcelain status', () => {
  const output = ' M src/file with spaces.js\0R  src/new.js\0src/old.js\0?? notes.txt\0';
  const git = new GitService(process.cwd(), () => output);
  assert.deepEqual(git.changedFiles(), ['src/file with spaces.js', 'src/new.js', 'notes.txt']);
});
