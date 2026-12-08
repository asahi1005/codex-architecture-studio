'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { review } = require('../lib/review');

const model = {modules:[{id:'ui',dependsOn:['core']},{id:'core'}]};
const message = {scope:'selected',selectedIds:['ui'],commitMessage:'Update UI'};
const context = {
  info:{repoRoot:'/project',branch:'main',remote:'https://user:credential@example.com/project.git'},
  files:['ui.js'], findings:[], diff:'+updated'
};

test('renders scoped dependencies, actual destination history and commit details', () => {
  const preview = review({pushPlan:() => ({commits:'abc Previous change'})}, model, message, context);
  assert.deepEqual(preview,{repoRoot:'/project',branch:'main',remote:'https://example.com/project.git',
    files:['ui.js'],diff:'+updated',findings:[],dependencies:['ui ← core (outside selection)'],
    pending:'abc Previous change',commitMessage:'Update UI'});
});

test('offline status is explicit and sensitive content stays out of the preview', () => {
  const result = review({pushPlan:() => {throw Error();}},model,message,{
    ...context,findings:[{file:'ui.js',reason:'private key'}],diff:'private data'
  });
  assert.match(result.pending,/Unavailable/);
  assert.doesNotMatch(result.diff,/private data/);
  assert.equal(result.findings.length,1);
});
