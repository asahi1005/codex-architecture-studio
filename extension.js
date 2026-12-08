'use strict';

const vscode = require('vscode');
const fs = require('node:fs');
const path = require('node:path');
const { GitService } = require('./lib/git-service');
const { insideWorkspace, workspaceFile, loadArchitecture, moduleFiles } = require('./lib/architecture-store');
const { scanSensitive } = require('./lib/sensitive-scan');
const { review, displayRemote } = require('./lib/review');

const TEMPLATE = {
  version: 1,
  name: 'My Project',
  description: 'Describe the system before implementing it.',
  modules: [
    { id: 'core', name: 'Core', description: 'Main application logic', files: ['src/core.js'], dependsOn: [], status: 'planned', statusMode: 'auto' },
    { id: 'ui', name: 'UI', description: 'User interface', files: ['src/ui.js'], dependsOn: ['core'], status: 'planned', statusMode: 'auto' }
  ]
};

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
}

class ArchitectureViewProvider {
  constructor(context) {
    this.context = context;
    this.view = undefined;
    this.model = undefined;
    this.error = undefined;
    this.lastGitPreview = undefined;
    this.workspaceRoot = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
    this.reload();
  }

  resolveWebviewView(view) {
    this.view = view;
    view.webview.options = { enableScripts: true };
    view.webview.onDidReceiveMessage(message => this.onMessage(message));
    this.render();
  }

  architecturePath() {
    const configured = vscode.workspace.getConfiguration('architectureStudio').get('architectureFile', 'architecture.json');
    return workspaceFile(this.workspaceRoot, configured);
  }

  reload() {
    this.error = undefined;
    if (!this.workspaceRoot) { this.error = 'Open a workspace folder to use Architecture Studio.'; return; }
    let file;
    try { file = this.architecturePath(); } catch (error) { this.error = error.message; return; }
    if (!insideWorkspace(this.workspaceRoot, path.relative(this.workspaceRoot, file))) { this.error = 'architectureFile must remain inside the workspace.'; return; }
    if (!fs.existsSync(file)) { this.model = undefined; return; }
    try {
      const autoStatus = vscode.workspace.getConfiguration('architectureStudio').get('autoStatus', true);
      const dirty = vscode.workspace.textDocuments.some(doc => doc.isDirty && path.relative(file, doc.uri.fsPath) === '');
      this.model = loadArchitecture(file, this.workspaceRoot, autoStatus, !dirty && vscode.workspace.isTrusted);
    } catch (error) { this.error = error.message; }
  }

  refresh() { this.reload(); this.render(); }

  async onMessage(message) {
    try {
      if (message.type === 'checkSync') return this.checkSync();
      if (message.type === 'openFile') return await this.openModule(message.moduleId);
      if (message.type === 'openArchitecture') return await vscode.window.showTextDocument(vscode.Uri.file(this.architecturePath()));
      if (message.type === 'create') return await this.createArchitecture();
      if (message.type === 'refresh') return this.refresh();
      if (message.type === 'previewGit') return await this.previewGit(message);
      if (message.type === 'commitGit') return await this.commitGit(message, false);
      if (message.type === 'pushPending') return await this.confirmPush(new GitService(this.workspaceRoot));
      if (message.type === 'commitPushGit') return await this.commitGit(message, true);
    } catch (error) {
      vscode.window.showErrorMessage(`Architecture Studio: ${error.message}`);
    }
  }

  async createArchitecture() {
    const file = this.architecturePath();
    if (fs.existsSync(file)) return vscode.window.showWarningMessage('architecture.json already exists; it was not overwritten.');
    fs.writeFileSync(file, JSON.stringify(TEMPLATE, null, 2) + '\n', {flag:'wx'});
    this.refresh();
    await vscode.window.showTextDocument(vscode.Uri.file(file));
  }

  async openModule(moduleId) {
    const module = this.model?.modules.find(item => item.id === moduleId);
    if (!module) return;
    const existing = module.files.find(file => fs.existsSync(path.resolve(this.workspaceRoot, file)));
    if (!existing) {
      const create = await vscode.window.showInformationMessage(`${module.name} has no files yet. Open architecture.json?`, 'Open architecture.json');
      if (create) await vscode.window.showTextDocument(vscode.Uri.file(this.architecturePath()));
      return;
    }
    await vscode.window.showTextDocument(vscode.Uri.file(workspaceFile(this.workspaceRoot, existing)));
  }

  selectedFiles(message) {
    if (!this.model) throw new Error('No architecture model loaded.');
    if (message.scope === 'all') return undefined;
    const files = moduleFiles(this.model, message.scope, message.selectedIds || []);
    return files.filter(file => insideWorkspace(this.workspaceRoot, file));
  }

  gitContext(message) {
    const git = new GitService(this.workspaceRoot);
    const info = git.info();
    if (path.resolve(info.repoRoot) !== path.resolve(this.workspaceRoot)) {
      throw new Error('For safety, open the Git repository root as the VS Code workspace before committing.');
    }
    const changedFiles = git.scopedFiles(this.model, message.scope, message.selectedIds);
    const findings = scanSensitive(this.workspaceRoot, changedFiles);
    return { git, info, files: changedFiles, findings, diff: git.preview(changedFiles) };
  }

  async previewGit(message) {
    const context = this.gitContext(message);
    this.lastGitPreview = this.previewSignature(context, message);
    this.view?.webview.postMessage({type:'gitPreview', ...review(context.git, this.model, message, context)});
  }

  previewSignature(context, message) {
    return JSON.stringify([message.scope, message.selectedIds, this.model.modules, context.info.branch, context.info.remote, context.files, context.findings, context.diff, message.commitMessage || '']);
  }

  async commitGit(message, shouldPush) {
    const context = this.gitContext(message);
    if (!this.lastGitPreview || this.lastGitPreview !== this.previewSignature(context, message)) {
      throw new Error('Run Preview changes again. The previous preview is missing or no longer matches the current files, branch, remote, or commit message.');
    }
    if (!context.files.length) throw new Error('No changed files in the selected scope.');
    if (context.findings.length) throw new Error('Sensitive-information findings must be resolved before commit.');
    const reviewed = this.lastGitPreview;
    const detail = [context.info.repoRoot, context.info.branch, message.commitMessage, ...context.files].join('\n');
    const confirmed = await vscode.window.showWarningMessage('Commit the previewed Architecture Studio selection?', { modal: true, detail }, 'Commit');
    if (confirmed !== 'Commit') return;
    if (this.lastGitPreview !== reviewed || this.previewSignature(this.gitContext(message), message) !== reviewed) throw new Error('Changes detected. Preview again.');
    const output = context.git.commit(context.files, message.commitMessage);
    this.lastGitPreview = undefined;
    this.checkSync();
    vscode.window.showInformationMessage(`Commit created: ${output.split('\n')[0]}`);
    if (shouldPush) await this.confirmPush(context.git);
    this.refresh();
  }

  async confirmPush(git) {
    if (path.relative(this.workspaceRoot, git.info().repoRoot)) throw new Error('Open the repository root first.');
    const plan = git.pushPlan();
    if (!plan.commits) return vscode.window.showInformationMessage('Branch is already synchronized.');
    const detail = [displayRemote(plan.remote), plan.ref, '', plan.commits].join('\n');
    if (await vscode.window.showWarningMessage('Push all listed commits?', {modal:true, detail}, 'Push') === 'Push') {
      git.push(plan);
      this.checkSync();
      vscode.window.showInformationMessage('Push completed.');
    }
  }

  checkSync() {
    try {
      this.syncSnapshot = new GitService(this.workspaceRoot).syncStatus();
    } catch {
      this.syncSnapshot = 'Git repository unavailable';
    }
    this.syncSnapshot += ' · ' + new Date().toLocaleTimeString();
    this.view?.webview.postMessage({type:'syncStatus', text:this.syncSnapshot});
  }

  render() {
    if (!this.view) return;
    this.view.webview.html = this.html();
  }

  html() {
    const nonce = Math.random().toString(36).slice(2);
    const baseCss = `body{font-family:var(--vscode-font-family);color:var(--vscode-foreground);padding:10px}button,select,input{box-sizing:border-box;margin:3px 0;padding:6px;width:100%}.toolbar{display:flex;gap:5px}.toolbar button{width:auto;flex:1}.node{cursor:pointer}.node rect{stroke:var(--vscode-panel-border);stroke-width:2}.planned rect{fill:var(--vscode-editor-inactiveSelectionBackground)}.in-progress rect{fill:#9b7b16}.completed rect{fill:#217346}.blocked rect{fill:#a1260d}.node text{fill:var(--vscode-foreground);font-size:12px}.edge{stroke:var(--vscode-descriptionForeground);stroke-width:1.5}.muted{color:var(--vscode-descriptionForeground);font-size:12px}.error{color:var(--vscode-errorForeground);white-space:pre-wrap}.git{border-top:1px solid var(--vscode-panel-border);margin-top:12px;padding-top:8px}pre{max-height:250px;overflow:auto;background:var(--vscode-textCodeBlock-background);padding:6px;white-space:pre-wrap}.finding{color:var(--vscode-errorForeground)}`;
    if (this.error) return `<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'"><style>${baseCss}</style></head><body><p class="error">${escapeHtml(this.error)}</p></body></html>`;
    if (!this.model) return `<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'"><style>${baseCss}</style></head><body><p>No architecture.json found.</p><button id="create">Create starter architecture</button><script nonce="${nonce}">const vscode=acquireVsCodeApi();document.getElementById('create').onclick=()=>vscode.postMessage({type:'create'});</script></body></html>`;
    const width = 320;
    const rowHeight = 86;
    const modules = this.model.modules;
    const byId = new Map(modules.map((module, index) => [module.id, index]));
    const edges = modules.flatMap((module, index) => (module.dependsOn || []).map(dep => {
      const from = byId.get(dep); if (from === undefined) return '';
      return `<line class="edge" x1="160" y1="${from * rowHeight + 62}" x2="160" y2="${index * rowHeight + 18}"/>`;
    })).join('');
    const nodes = modules.map((module, index) => `<g class="node ${escapeHtml(module.status)}" data-id="${escapeHtml(module.id)}" transform="translate(10 ${index * rowHeight + 10})"><rect width="300" height="60" rx="7"/><text x="12" y="23">${escapeHtml(module.name)}</text><text x="12" y="44">${escapeHtml(module.status)} · ${module.files.length} file(s)</text></g>`).join('');
    const checks = modules.map(module => `<label><input class="module-check" type="checkbox" value="${escapeHtml(module.id)}"> ${escapeHtml(module.name)}</label>`).join('<br>');
    const dependencies = modules.map(module => `${escapeHtml(module.name)} ← ${escapeHtml((module.dependsOn || []).join(', ') || 'none')}`).join('<br>');
    return `<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'"><style>${baseCss}</style></head><body>
      <h3>${escapeHtml(this.model.name)}</h3><p class="muted">${escapeHtml(this.model.description || '')}</p>
      <div class="toolbar"><button id="refresh">Refresh</button><button id="openModel">Open model</button></div>
      <svg viewBox="0 0 ${width} ${Math.max(80, modules.length * rowHeight)}" role="img" aria-label="Architecture modules">${edges}${nodes}</svg>
      <p class="muted">Click a node to open its first existing source file.</p>
      <details><summary>Dependencies</summary><p>${dependencies}</p></details>
      <button id="pushPending">Review and push existing commits</button>
      <h3>Git synchronization</h3>
      <p id="syncStatus" aria-live="polite">Last check: ${escapeHtml(this.syncSnapshot || 'Not checked')}</p>
      <button id="checkSync">Check synchronization</button>
      <section class="git"><h3>GitHub / Git preview</h3><select id="scope"><option value="all">All project changes</option><option value="completed">Completed modules</option><option value="selected">Selected modules</option></select><div id="checks">${checks}</div><input id="message" placeholder="Commit message"><button id="preview">Preview changes</button><button id="commit">Confirm commit</button><button id="commitPush">Confirm commit, then ask to push</button><div id="gitInfo" class="muted"></div><div id="findings"></div><pre id="diff">Preview has not run.</pre></section>
      <script nonce="${nonce}">const vscode=acquireVsCodeApi();document.getElementById('pushPending').onclick=()=>vscode.postMessage({type:'pushPending'});const selected=()=>[...document.querySelectorAll('.module-check:checked')].map(x=>x.value);const payload=type=>({type,scope:document.getElementById('scope').value,selectedIds:selected(),commitMessage:document.getElementById('message').value});document.querySelectorAll('.node').forEach(n=>n.onclick=()=>vscode.postMessage({type:'openFile',moduleId:n.dataset.id}));document.getElementById('refresh').onclick=()=>vscode.postMessage({type:'refresh'});document.getElementById('openModel').onclick=()=>vscode.postMessage({type:'openArchitecture'});document.getElementById('preview').onclick=()=>vscode.postMessage(payload('previewGit'));document.getElementById('commit').onclick=()=>vscode.postMessage(payload('commitGit'));document.getElementById('commitPush').onclick=()=>vscode.postMessage(payload('commitPushGit'));
      const gitInfo = document.getElementById('gitInfo');
      document.getElementById('checkSync').onclick = () => vscode.postMessage({type:'checkSync'});
      gitInfo.style.whiteSpace = 'pre-wrap';
      for (const input of document.querySelectorAll('#scope, #message, .module-check')) {
        input.addEventListener('input', () => {
          gitInfo.textContent = 'Selection or message changed. Preview again.';
          document.getElementById('findings').textContent = '';
          document.getElementById('diff').textContent = '';
        });
      }
      window.addEventListener('message', event => {
        const m = event.data;
        if (m.type === 'syncStatus') {
          document.getElementById('syncStatus').textContent = 'Last check: ' + m.text;
          return;
        }
        if (m.type !== 'gitPreview') return;
        gitInfo.textContent = [
          'Repository: ' + m.repoRoot, 'Branch: ' + m.branch, 'Destination: ' + m.remote,
          'Commit message: ' + (m.commitMessage || '(empty)'),
          'Selected files:', ...m.files, 'Module dependencies:', ...m.dependencies,
          'Pending commits to destination:', m.pending
        ].join('\\n');
        document.getElementById('findings').textContent = m.findings.length
          ? m.findings.map(f => f.file + ' — ' + f.reason).join(' · ')
          : 'No sensitive patterns detected by the scanner.';
        document.getElementById('diff').textContent = m.diff || '(no diff)';
      });</script></body></html>`;
  }
}

function activate(context) {
  const provider = new ArchitectureViewProvider(context);
  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider('architectureStudio.diagram', provider),
    vscode.commands.registerCommand('architectureStudio.createArchitecture', () => provider.createArchitecture()),
    vscode.commands.registerCommand('architectureStudio.refresh', () => provider.refresh()),
    vscode.workspace.onDidChangeConfiguration(event => { if (event.affectsConfiguration('architectureStudio')) provider.refresh(); })
  );
  if (provider.workspaceRoot) {
    const watcher = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(provider.workspaceRoot, '**/*'));
    let timer;
    const schedule = () => { clearTimeout(timer); timer = setTimeout(() => provider.refresh(), 250); };
    watcher.onDidCreate(schedule); watcher.onDidChange(schedule); watcher.onDidDelete(schedule);
    context.subscriptions.push(watcher, { dispose: () => clearTimeout(timer) });
  }
}

function deactivate() {}

module.exports = { activate, deactivate, ArchitectureViewProvider };
