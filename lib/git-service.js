'use strict';

const cp = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
const { moduleFiles } = require('./architecture-store');

class GitService {
  constructor(workspaceRoot, runner = cp.execFileSync) {
    this.workspaceRoot = workspaceRoot;
    this.runner = runner;
  }

  run(args, options = {}) {
    const { raw = false, ...execOptions } = options;
    try {
      const output = String(this.runner('git', args, {
        cwd: this.workspaceRoot,
        env: {...process.env, GIT_LITERAL_PATHSPECS:'1'},
        encoding: 'utf8',
        maxBuffer: 5 * 1024 * 1024,
        stdio: ['ignore', 'pipe', 'pipe'],
        ...execOptions
      }));
      return raw ? output : output.trim();
    } catch (error) {
      const detail = error.stderr?.toString().trim() || error.message;
      throw new Error(`git ${args[0]} failed: ${detail}`);
    }
  }

  info() {
    const repoRoot = this.run(['rev-parse', '--show-toplevel']);
    const branch = this.run(['branch', '--show-current']) || '(detached HEAD)';
    let remote = '(no remote)';
    try { remote = this.run(['remote', 'get-url', '--push', 'origin']); } catch { /* optional */ }
    let pendingCommits = [];
    try { pendingCommits = this.run(['log', '--oneline', '@{upstream}..HEAD']).split('\n').filter(Boolean); } catch { /* no upstream */ }
    return { repoRoot: path.resolve(repoRoot), branch, remote, pendingCommits };
  }

  changedFiles() {
    const entries = this.run(['status', '--porcelain=v1', '--no-renames', '-z', '-uall'], { raw: true }).split('\0').filter(Boolean);
    const files = [];
    for (let index = 0; index < entries.length; index += 1) {
      const entry = entries[index];
      const status = entry.slice(0, 2);
      files.push(entry.slice(3));
      if (status.includes('R') || status.includes('C')) index += 1;
    }
    return files;
  }

  preview(files) {
    if (!files.length) return '';
    let head = [];
    try { head = [this.run(['rev-parse','--verify','HEAD'])]; } catch { /* first commit */ }
    const trackedDiff = this.run(['diff', '--no-ext-diff', '--no-textconv', ...head, '--', ...files], {raw:true});
    const stagedDiff = head.length ? '' : this.run(['diff', '--cached', '--no-ext-diff', '--no-textconv', '--', ...files], {raw:true});
    const untracked = this.run(['ls-files', '-z', '--others', '--exclude-standard', '--', ...files], {raw:true}).split('\0').filter(Boolean);
    const untrackedSummary = untracked.map(file => {
      const target = path.join(this.workspaceRoot, file);
      const bytes = fs.lstatSync(target).isSymbolicLink() ? Buffer.from(fs.readlinkSync(target)) : fs.readFileSync(target);
      const content = bytes.includes(0) || bytes.length > 512 * 1024 ? '[binary or large file]' : bytes.toString('utf8');
      return `[new] ${file} (${crypto.createHash('sha256').update(bytes).digest('hex')})\n${content}`;
    }).join('\n');
    return [trackedDiff, stagedDiff && `[already staged]\n${stagedDiff}`, untrackedSummary].filter(Boolean).join('\n\n');
  }

  commit(files, message) {
    if (!files.length) throw new Error('No files selected.');
    if (!message || !message.trim()) throw new Error('Commit message is required.');
    this.run(['add', '--', ...files]);
    return this.run(['commit', '-m', message.trim(), '--', ...files]);
  }

  scopedFiles(model, scope, ids) {
    const changed = this.changedFiles();
    if (scope === 'all') return changed;
    if (!['completed','selected'].includes(scope)) throw new Error('Unknown upload scope.');
    const allowed = new Set(moduleFiles(model, scope, ids).map(file => path.normalize(file).split(path.sep).join('/')));
    return changed.filter(file => allowed.has(file));
  }

  pushPlan() {
    const {branch, remote} = this.info();
    if (branch === '(detached HEAD)' || remote === '(no remote)') throw new Error('A branch and origin remote are required.');
    const ref = 'refs/heads/' + branch;
    const head = this.run(['rev-parse','--verify','HEAD']);
    const base = this.run(['ls-remote','--refs','--',remote,ref], {timeout:10000}).split(/\s+/)[0];
    if (base) this.run(['merge-base','--is-ancestor',base,head]);
    const commits = this.run(['log','--oneline',base ? base + '..' + head : head]);
    return {branch, remote, ref, head, base, commits};
  }

  push(plan) {
    if (JSON.stringify(this.pushPlan()) !== JSON.stringify(plan)) throw new Error('Push target or commits changed. Review again.');
    return this.run(['push','--no-follow-tags','--',plan.remote,plan.head + ':' + plan.ref]);
  }

  syncStatus() {
    const info = this.info();
    const changed = this.changedFiles().length;
    let head;
    try { head = this.run(['rev-parse','--verify','HEAD']); } catch { /* unborn branch */ }
    let remoteState;
    if (!head) remoteState = 'No local commits';
    else if (info.remote === '(no remote)') remoteState = 'No origin configured';
    else if (info.branch === '(detached HEAD)') remoteState = 'Detached HEAD';
    else {
      try {
        const ref = 'refs/heads/' + info.branch;
        const base = this.run(['ls-remote','--refs','--',info.remote,ref], {timeout:10000}).split(/\s+/)[0];
        if (!base) remoteState = 'Remote branch not yet created';
        else if (base === head) remoteState = 'Synchronized';
        else {
          const [ahead, behind] = this.run(['rev-list','--left-right','--count',head+'...'+base]).split(/\s+/);
          remoteState = ahead + ' ahead, ' + behind + ' behind';
        }
      } catch { remoteState = 'Unknown — check connectivity or fetch remote history'; }
    }
    return info.branch + ' · ' + changed + ' changed file(s) · ' + remoteState;
  }
}

module.exports = { GitService };
