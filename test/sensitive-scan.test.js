'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { scanSensitive } = require('../lib/sensitive-scan');

test('finds sensitive names and credential-like content', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'architecture-sensitive-'));
  fs.writeFileSync(path.join(root, '.env'), 'SAFE=value');
  fs.writeFileSync(path.join(root, 'config.js'), "const apiKey = '123456789-secret';");
  const findings = scanSensitive(root, ['.env', 'config.js']);
  assert.ok(findings.some(item => item.file === '.env' && item.reason === 'sensitive filename'));
  assert.ok(findings.some(item => item.file === 'config.js' && item.reason === 'generic secret assignment'));
  fs.rmSync(root, { recursive: true, force: true });
});

test('ignores ordinary source', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'architecture-sensitive-'));
  fs.writeFileSync(path.join(root, 'index.js'), "console.log('hello');");
  assert.deepEqual(scanSensitive(root, ['index.js']), []);
  fs.rmSync(root, { recursive: true, force: true });
});
