#!/usr/bin/env node
// Every package in package-lock.json comes from the public npm registry over
// HTTPS, with a sha512 integrity hash. A pull request could otherwise point one
// package at another server, and a collapsed lockfile diff would hide it.
//
//   node scripts/ci/lockfile-check.js selfcheck
//   node scripts/ci/lockfile-check.js check [package-lock.json]
'use strict';

const fs = require('fs');

const REGISTRY = 'https://registry.npmjs.org/';

/** What is wrong with a parsed package-lock.json, as messages; empty when it is fine. */
function lockfileProblems(lock) {
  const out = [];
  if (!(lock.lockfileVersion >= 2)) out.push('package-lock.json: lockfileVersion must be 2 or 3');
  for (const [path, pkg] of Object.entries(lock.packages ?? {})) {
    // The root project and workspace links have no download.
    if (path === '' || pkg.link) continue;
    if (!pkg.resolved?.startsWith(REGISTRY)) {
      out.push(`${path}: resolved from ${pkg.resolved ?? 'nowhere'}, not ${REGISTRY}`);
    }
    if (!/^sha512-[A-Za-z0-9+/]+=*$/.test(pkg.integrity ?? '')) {
      out.push(`${path}: needs a sha512 integrity hash`);
    }
  }
  return out;
}

function selfcheck() {
  const pkg = (resolved, integrity = 'sha512-AAAA') => ({ version: '1.0.0', resolved, integrity });
  const found = lockfileProblems({
    lockfileVersion: 3,
    packages: {
      '': { name: 'x' },
      'node_modules/ok': pkg('https://registry.npmjs.org/ok/-/ok-1.0.0.tgz'),
      'node_modules/elsewhere': pkg('https://evil.example/ok-1.0.0.tgz'),
      'node_modules/plain': pkg('http://registry.npmjs.org/plain/-/plain-1.0.0.tgz'),
      'node_modules/git': pkg('git+https://github.com/x/y.git'),
      'node_modules/sha1': pkg('https://registry.npmjs.org/s/-/s-1.0.0.tgz', 'sha1-AAAA'),
      'node_modules/none': { version: '1.0.0' },
      'libs/local': { link: true, resolved: 'libs/local' },
    },
  }).map((p) => p.split(':')[0]);
  const want = [
    'node_modules/elsewhere',
    'node_modules/plain',
    'node_modules/git',
    'node_modules/sha1',
    'node_modules/none',
    'node_modules/none',
  ];
  const oldFormat = lockfileProblems({ lockfileVersion: 1, dependencies: {} });
  if (JSON.stringify(found) !== JSON.stringify(want) || oldFormat.length !== 1) {
    console.error('lockfile-check selfcheck failed', found, oldFormat);
    process.exit(1);
  }
  console.log('lockfile-check selfcheck ok');
}

function check(file) {
  const problems = lockfileProblems(JSON.parse(fs.readFileSync(file, 'utf8')));
  for (const problem of problems) console.error(problem);
  if (problems.length) process.exit(1);
  console.log(`${file}: every package comes from ${REGISTRY} with a sha512 hash.`);
}

if (require.main === module) {
  const [command, file = 'package-lock.json'] = process.argv.slice(2);
  if (command === 'selfcheck') selfcheck();
  else if (command === 'check') check(file);
  else {
    console.error('usage: lockfile-check.js selfcheck | check [package-lock.json]');
    process.exit(2);
  }
}
