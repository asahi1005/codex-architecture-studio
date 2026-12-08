'use strict';

const { redactDiff } = require('./sensitive-scan');

function displayRemote(remote) {
  return remote.replace(/(https?:\/\/)[^/@\s]+@/gi, '$1').split(/[?#]/)[0];
}

function review(git, model, message, context) {
  const {info, files, findings, diff} = context;
  const selected = model.modules.filter(m => message.scope === 'all' ||
    (message.scope === 'completed' ? m.status === 'completed' : message.selectedIds?.includes(m.id)));
  const ids = new Set(selected.map(m => m.id));
  const dependencies = selected.map(m => {
    const deps = (m.dependsOn || []).map(id => id + (ids.has(id) ? '' : ' (outside selection)'));
    return m.id + ' ← ' + (deps.join(', ') || 'none');
  });
  let pending;
  if (info.remote === '(no remote)') pending = 'No origin configured';
  else {
    try { pending = git.pushPlan().commits || 'None'; }
    catch { pending = 'Unavailable. Check branch history, remote access and authentication.'; }
  }
  return {
    repoRoot: info.repoRoot, branch: info.branch, remote: displayRemote(info.remote),
    dependencies, pending, files, findings, commitMessage: message.commitMessage || '',
    diff: findings.length || /BEGIN [^\n]*PRIVATE KEY/.test(diff)
      ? 'Diff hidden because sensitive material was detected.' : redactDiff(diff)
  };
}

module.exports = {review, displayRemote};
