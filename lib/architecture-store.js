'use strict';

const fs = require('node:fs');
const path = require('node:path');

const VALID_STATUSES = new Set(['planned', 'in-progress', 'completed', 'blocked']);

function insideWorkspace(workspaceRoot, relativePath) {
  const root = path.resolve(workspaceRoot);
  const absolute = path.resolve(root, relativePath);
  return absolute === root || absolute.startsWith(root + path.sep);
}

function validateArchitecture(value) {
  const errors = [];
  if (!value || typeof value !== 'object' || Array.isArray(value)) return ['Root must be an object.'];
  if (value.version !== 1) errors.push('version must be 1.');
  if (typeof value.name !== 'string' || !value.name.trim()) errors.push('name is required.');
  if (!Array.isArray(value.modules)) errors.push('modules must be an array.');
  const ids = new Set();
  for (const [index, module] of (value.modules || []).entries()) {
    const prefix = `modules[${index}]`;
    if (!module || typeof module !== 'object') { errors.push(`${prefix} must be an object.`); continue; }
    if (typeof module.id !== 'string' || !/^[A-Za-z0-9._-]+$/.test(module.id)) errors.push(`${prefix}.id is invalid.`);
    else if (ids.has(module.id)) errors.push(`${prefix}.id is duplicated.`);
    else ids.add(module.id);
    if (typeof module.name !== 'string' || !module.name.trim()) errors.push(`${prefix}.name is required.`);
    if (!Array.isArray(module.files) || module.files.length === 0 || module.files.some(file => typeof file !== 'string' || !file.trim())) errors.push(`${prefix}.files must contain paths.`);
    if (module.status && !VALID_STATUSES.has(module.status)) errors.push(`${prefix}.status is invalid.`);
    if (module.dependsOn && !Array.isArray(module.dependsOn)) errors.push(`${prefix}.dependsOn must be an array.`);
  }
  for (const [index, module] of (value.modules || []).entries()) {
    for (const dependency of (module.dependsOn || [])) {
      if (!ids.has(dependency)) errors.push(`modules[${index}].dependsOn references unknown module "${dependency}".`);
      if (dependency === module.id) errors.push(`modules[${index}] cannot depend on itself.`);
    }
  }
  const declared = new Set();
  for (const m of value.modules) {
    if (!Array.isArray(m.files)) continue;
    for (const file of m.files) declared.add(file);
    if (m.group !== undefined && (typeof m.group !== 'string' || !m.group.trim())) errors.push('group must be a nonempty name.');
    if (m.fileStatus !== undefined) {
      if (!m.fileStatus || typeof m.fileStatus !== 'object' || Array.isArray(m.fileStatus)) errors.push('fileStatus must be an object.');
      else for (const [file,status] of Object.entries(m.fileStatus)) {
        if (!m.files.includes(file) || !VALID_STATUSES.has(status)) errors.push('Invalid fileStatus for '+file);
      }
    }
  }
  if (value.fileDependencies !== undefined) {
    if (!Array.isArray(value.fileDependencies)) errors.push('fileDependencies must be an array.');
    else for (const edge of value.fileDependencies) {
      if (!declared.has(edge?.from) || !declared.has(edge?.to) || edge.from===edge.to) errors.push('File dependency requires two distinct declared files.');
    }
  }
  return errors;
}

function workspaceFile(root, file) {
  if (!file || path.isAbsolute(file) || !insideWorkspace(root,file)) throw new Error('Expected a workspace-relative file.');
  const absolute = path.resolve(root,file);
  const existing = fs.existsSync(absolute) ? absolute : path.dirname(absolute);
  if (!insideWorkspace(fs.realpathSync(root),fs.realpathSync(existing))) throw new Error('File resolves outside workspace.');
  return absolute;
}

function deriveStatus(module, workspaceRoot, autoStatus = true) {
  if (!autoStatus || module.statusMode === 'manual' || module.status === 'blocked') return module.status || 'planned';
  const files = module.files.filter(file => insideWorkspace(workspaceRoot, file));
  const count = files.filter(file => fs.existsSync(path.resolve(workspaceRoot, file))).length;
  if (count === 0) return 'planned';
  if (count === files.length && files.length > 0) return 'completed';
  return 'in-progress';
}

function loadArchitecture(filePath, workspaceRoot, autoStatus = true, persist = false) {
  const source = fs.readFileSync(filePath, 'utf8');
  const model = JSON.parse(source.replace(/^\uFEFF/, ''));
  const errors = validateArchitecture(model);
  if (errors.length) throw new Error(errors.join('\n'));
  const result = {
    ...model,
    modules: model.modules.map(module => ({ ...module, status: deriveStatus(module, workspaceRoot, autoStatus) }))
  };
  if (persist && autoStatus && model.modules.some((m, i) => m.statusMode !== 'manual' && m.status !== result.modules[i].status)) {
    const target = fs.realpathSync(filePath);
    if (!insideWorkspace(fs.realpathSync(workspaceRoot), target)) throw new Error('Architecture file is outside the workspace.');
    for (const [i, module] of model.modules.entries()) {
      if (module.statusMode !== 'manual') module.status = result.modules[i].status;
    }
    const temp = target + '.' + require('node:crypto').randomUUID() + '.tmp';
    try {
      const newline = source.includes('\r\n') ? '\r\n' : '\n';
      const indent = source.match(/\n([ \t]+)"/)?.[1] || 2;
      const output = JSON.stringify(model, null, indent).replace(/\n/g, newline);
      fs.writeFileSync(temp, (source.startsWith('\uFEFF') ? '\uFEFF' : '') + output + (source.endsWith('\n') ? newline : ''), { flag: 'wx', mode: fs.statSync(target).mode });
      if (fs.readFileSync(target, 'utf8') !== source) throw new Error('Architecture changed during synchronization. Refresh to retry.');
      fs.renameSync(temp, target);
    } finally {
      fs.rmSync(temp, { force: true });
    }
  }
  return result;
}

function moduleFiles(model, scope, selectedIds = []) {
  const selected = new Set(selectedIds);
  return [...new Set(model.modules
    .filter(module => scope === 'all' || (scope === 'completed' && module.status === 'completed') || (scope === 'selected' && selected.has(module.id)))
    .flatMap(module => module.files))];
}

module.exports = { deriveStatus, insideWorkspace, workspaceFile, loadArchitecture, moduleFiles, validateArchitecture };
