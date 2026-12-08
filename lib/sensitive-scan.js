'use strict';

const fs = require('node:fs');
const path = require('node:path');

const SENSITIVE_NAME = /(^|[/\\])(\.env(?:\..+)?|id_(?:rsa|dsa|ecdsa|ed25519)|.*\.(?:pem|p12|pfx|key)|credentials(?:\..+)?|secrets?(?:\..+)?)$/i;
const CONTENT_PATTERNS = [
  ['private key', /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/],
  ['GitHub token', /\bgh[opusr]_[A-Za-z0-9_]{20,}\b/],
  ['AWS access key', /\bAKIA[0-9A-Z]{16}\b/],
  ['generic secret assignment', /\b(?:api[_-]?key|secret|password|token)\s*[:=]\s*["'][^"'\r\n]{8,}["']/i]
];

function scanSensitive(workspaceRoot, relativeFiles, maxBytes = 512 * 1024) {
  const findings = [];
  for (const relativeFile of relativeFiles) {
    if (SENSITIVE_NAME.test(relativeFile)) findings.push({ file: relativeFile, reason: 'sensitive filename' });
    const absolute = path.resolve(workspaceRoot, relativeFile);
    if (!absolute.startsWith(path.resolve(workspaceRoot) + path.sep) || !fs.existsSync(absolute)) continue;
    const stat = fs.lstatSync(absolute);
    if (!stat.isFile() || stat.size > maxBytes) continue;
    const content = fs.readFileSync(absolute, 'utf8');
    for (const [reason, pattern] of CONTENT_PATTERNS) {
      if (pattern.test(content)) findings.push({ file: relativeFile, reason });
    }
  }
  return findings;
}

function redactDiff(diff) {
  return diff.split('\n').map(line => CONTENT_PATTERNS.some(([, pattern]) => pattern.test(line))
    ? '[sensitive line hidden]' : line).join('\n');
}

module.exports = { scanSensitive, redactDiff };
