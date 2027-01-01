#!/usr/bin/env node
// Extract HIGH/CRITICAL finding IDs from npm audit JSON and diff head vs an
// optional base (empty base = hard gate). The OSV-Scanner workflow covers the
// dependencies too; Trivy scans only the images (#538).
'use strict';

const fs = require('fs');

function loadJson(path) {
  return JSON.parse(fs.readFileSync(path, 'utf8'));
}

function isHigh(sev) {
  const s = String(sev || '').toLowerCase();
  return s === 'high' || s === 'critical';
}

function ghsaFromUrl(url) {
  const m = String(url || '').match(/GHSA-[0-9a-z-]+/i);
  return m ? m[0].toLowerCase() : '';
}

function fixLabel(fixAvailable) {
  if (fixAvailable === true) return 'available';
  if (!fixAvailable || typeof fixAvailable !== 'object' || !fixAvailable.version) return '';
  return fixAvailable.name
    ? `${fixAvailable.name}@${fixAvailable.version}`
    : String(fixAvailable.version);
}

function extractAudit(data) {
  const byId = new Map();
  for (const [pkg, v] of Object.entries(data.vulnerabilities || {})) {
    const fix = fixLabel(v.fixAvailable);
    for (const via of v.via || []) {
      if (!via || typeof via !== 'object') continue;
      if (!isHigh(via.severity || v.severity)) continue;
      const id = ghsaFromUrl(via.url);
      if (!id || byId.has(id)) continue;
      byId.set(id, {
        id,
        name: via.name || pkg,
        version: via.range || '',
        fix,
      });
    }
  }
  return [...byId.values()].sort((a, b) => a.id.localeCompare(b.id));
}

function formatFinding(finding) {
  const parts = [finding.id];
  if (finding.name) parts.push(finding.name);
  if (finding.version) parts.push(finding.version);
  if (finding.fix) parts.push(`fix ${finding.fix}`);
  return parts.join(' ');
}

function diff(head, base) {
  const have = new Set(base);
  return head.filter((id) => !have.has(id));
}

function parseGateArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i += 2) {
    const key = argv[i];
    const val = argv[i + 1];
    if (!key || !key.startsWith('--') || val === undefined) {
      throw new Error(`usage: sca-ids.js gate --audit-head FILE [--audit-base FILE]`);
    }
    out[key.slice(2)] = val;
  }
  return out;
}

function gate(args) {
  const headPath = args['audit-head'];
  if (!headPath) throw new Error('missing --audit-head');
  const head = extractAudit(loadJson(headPath));
  const basePath = args['audit-base'];
  const base = basePath ? extractAudit(loadJson(basePath)) : [];
  const headIds = head.map((finding) => finding.id);
  const baseIds = base.map((finding) => finding.id);
  const added = diff(headIds, baseIds);
  const removed = diff(baseIds, headIds);
  const headById = new Map(head.map((finding) => [finding.id, finding]));
  const baseById = new Map(base.map((finding) => [finding.id, finding]));
  const mode = basePath ? 'vs base' : 'absolute';
  console.log(
    `sca audit (${mode}): head=${head.length} base=${base.length} new=${added.length} removed=${removed.length}`,
  );
  if (removed.length) {
    console.log(
      `removed audit findings:\n${removed.map((id) => formatFinding(baseById.get(id))).join('\n')}`,
    );
  }
  if (added.length) {
    console.error(
      `new audit findings:\n${added.map((id) => formatFinding(headById.get(id))).join('\n')}`,
    );
    process.exit(1);
  }
}

function assertEqual(actual, expected, label) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) {
    console.error(`${label}: expected ${e}, got ${a}`);
    process.exit(1);
  }
}

function selfcheck() {
  const audit = extractAudit({
    vulnerabilities: {
      multer: {
        severity: 'high',
        fixAvailable: { name: 'multer', version: '2.4.0', isSemVerMajor: false },
        via: [
          {
            severity: 'high',
            name: 'multer',
            range: '<2.4.0',
            url: 'https://github.com/advisories/GHSA-wc9g-mqfw-jrwm',
          },
          'nestjs',
        ],
      },
      hono: {
        severity: 'moderate',
        via: [
          {
            severity: 'moderate',
            url: 'https://github.com/advisories/GHSA-gqvv-2mrq-wpjv',
          },
        ],
      },
    },
  });
  assertEqual(
    audit,
    [{ id: 'ghsa-wc9g-mqfw-jrwm', name: 'multer', version: '<2.4.0', fix: 'multer@2.4.0' }],
    'extractAudit',
  );

  assertEqual(diff(['a', 'b'], ['a']), ['b'], 'diff new');
  assertEqual(diff(['a'], ['a', 'b']), [], 'diff subset');
  assertEqual(diff(['a'], []), ['a'], 'diff no base');
  assertEqual(
    formatFinding(audit[0]),
    'ghsa-wc9g-mqfw-jrwm multer <2.4.0 fix multer@2.4.0',
    'formatFinding',
  );
  console.log('sca-ids selfcheck ok');
}

const [cmd, ...rest] = process.argv.slice(2);
if (cmd === 'selfcheck' || cmd === '--selfcheck') {
  selfcheck();
} else if (cmd === 'gate') {
  gate(parseGateArgs(rest));
} else {
  console.error('usage: sca-ids.js selfcheck | gate --audit-head FILE [--audit-base FILE]');
  process.exit(2);
}
