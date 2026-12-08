'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { deriveStatus, insideWorkspace, moduleFiles, validateArchitecture } = require('../lib/architecture-store');

test('persists progress across reloads while preserving module metadata and manual status', t => {
  const { loadArchitecture } = require('../lib/architecture-store');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'architecture-persist-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const file = path.join(root, 'architecture.json');
  const auto = { id: 'core', name: 'Core', files: ['a', 'b'], status: 'planned' };
  const manual = { id: 'api', name: 'API', files: ['a'], dependsOn: ['core'], statusMode: 'manual', status: 'blocked' };
  const model = { version: 1, name: 'Demo', modules: [auto, manual] };
  fs.writeFileSync(file, JSON.stringify(model));
  const sync = () => loadArchitecture(file, root, true, true);
  const read = () => JSON.parse(fs.readFileSync(file));
  fs.writeFileSync(path.join(root, 'a'), '');
  loadArchitecture(file, root, false, true);
  assert.deepEqual(read(), model);
  sync();
  assert.deepEqual(read().modules, [{ ...auto, status: 'in-progress' }, manual]);
  fs.writeFileSync(path.join(root, 'b'), '');
  sync();
  assert.equal(read().modules[0].status, 'completed');
  const inode = fs.statSync(file).ino;
  sync();
  assert.equal(fs.statSync(file).ino, inode);
  fs.unlinkSync(path.join(root, 'a'));
  fs.unlinkSync(path.join(root, 'b'));
  sync();
  assert.deepEqual(read(), model);
});

test('validates IDs, duplicates and dependency references', () => {
  const model = { version: 1, name: 'x', modules: [
    { id: 'core', name: 'Core', files: ['core.js'], dependsOn: [] },
    { id: 'core', name: 'API', files: ['api.js'], dependsOn: ['missing'] }
  ] };
  const errors = validateArchitecture(model);
  assert.ok(errors.some(error => error.includes('duplicated')));
  assert.ok(errors.some(error => error.includes('unknown module')));
});

test('derives planned, in-progress and completed from declared files', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'architecture-studio-'));
  const module = { files: ['a.js', 'b.js'], status: 'planned', statusMode: 'auto' };
  assert.equal(deriveStatus(module, root), 'planned');
  fs.writeFileSync(path.join(root, 'a.js'), 'a');
  assert.equal(deriveStatus(module, root), 'in-progress');
  fs.writeFileSync(path.join(root, 'b.js'), 'b');
  assert.equal(deriveStatus(module, root), 'completed');
  fs.rmSync(root, { recursive: true, force: true });
});

test('manual and blocked status are preserved', () => {
  assert.equal(deriveStatus({ files: ['x'], status: 'in-progress', statusMode: 'manual' }, process.cwd()), 'in-progress');
  assert.equal(deriveStatus({ files: ['x'], status: 'blocked', statusMode: 'auto' }, process.cwd()), 'blocked');
});

test('selects unique files for all, completed and selected scopes', () => {
  const model = { modules: [
    { id: 'a', status: 'completed', files: ['a.js', 'shared.js'] },
    { id: 'b', status: 'in-progress', files: ['b.js', 'shared.js'] }
  ] };
  assert.deepEqual(moduleFiles(model, 'all').sort(), ['a.js', 'b.js', 'shared.js']);
  assert.deepEqual(moduleFiles(model, 'completed'), ['a.js', 'shared.js']);
  assert.deepEqual(moduleFiles(model, 'selected', ['b']), ['b.js', 'shared.js']);
});

test('rejects paths escaping the workspace', () => {
  const root = path.resolve('workspace');
  assert.equal(insideWorkspace(root, 'src/a.js'), true);
  assert.equal(insideWorkspace(root, '../outside.txt'), false);
});
