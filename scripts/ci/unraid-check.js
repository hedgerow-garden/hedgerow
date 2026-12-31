#!/usr/bin/env node
// Checks the Unraid templates in deploy/unraid (ADR 0064), so they keep up
// with the app: hedgerow-app and hedgerow-api offer the same settings, every
// API setting in docs/deploy.md is among them, Database URL is required and
// masked, and each template runs an image this repository builds.
//
//   node scripts/ci/unraid-check.js check
//   node scripts/ci/unraid-check.js selfcheck
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
// Settings of deploy/compose.yaml itself, not of the API.
const COMPOSE_ONLY = new Set([
  'POSTGRES_PASSWORD',
  'POSTGRES_USER',
  'POSTGRES_DB',
  'WEB_HOST',
  'WEB_PORT',
]);

/** A template's image name and its Variable settings, by target. */
function readTemplate(xml) {
  const repository = /<Repository>ghcr\.io\/hedgerow-garden\/([\w-]+):[\w.-]+<\/Repository>/.exec(
    xml,
  )?.[1];
  const settings = new Map();
  for (const [tag] of xml.matchAll(/<Config\b[^>]*>/g)) {
    const attr = (name) => new RegExp(`\\b${name}="([^"]*)"`).exec(tag)?.[1];
    if (attr('Type') === 'Variable') {
      settings.set(attr('Target'), { required: attr('Required'), mask: attr('Mask') });
    }
  }
  return { repository, settings };
}

/** The variables the deploy guide's Configuration table names. */
function documentedSettings(markdown) {
  const table = markdown.split('## Configuration')[1]?.split('\n## ')[0] ?? '';
  const names = new Set();
  for (const line of table.split('\n')) {
    if (!line.startsWith('| `')) continue;
    for (const [, name] of line.split('|')[1].matchAll(/`([A-Z0-9_]+)`/g)) names.add(name);
  }
  return names;
}

/** Problems, as messages; empty when the templates are fine. */
function problems({ templates, guide, dockerfiles }) {
  const out = [];
  const app = templates['hedgerow-app'];
  const api = templates['hedgerow-api'];
  const web = templates['hedgerow-web'];
  if (!app || !api || !web)
    return ['deploy/unraid needs hedgerow-app, hedgerow-api, and hedgerow-web'];
  for (const [name, t] of Object.entries(templates)) {
    if (
      !t.repository ||
      !dockerfiles.includes(`Dockerfile.${t.repository.replace(/^hedgerow-/, '')}`)
    ) {
      out.push(
        `${name}.xml runs ${t.repository ?? 'no hedgerow image'}, which no Dockerfile builds`,
      );
    }
  }
  const same = (a, b) => [...a.settings.keys()].filter((k) => !b.settings.has(k));
  for (const k of same(app, api)) out.push(`${k} is in hedgerow-app.xml but not hedgerow-api.xml`);
  for (const k of same(api, app)) out.push(`${k} is in hedgerow-api.xml but not hedgerow-app.xml`);
  for (const k of guide) {
    if (!COMPOSE_ONLY.has(k) && !app.settings.has(k)) {
      out.push(
        `docs/deploy.md documents ${k}, which the hedgerow-app and hedgerow-api templates lack`,
      );
    }
  }
  for (const [name, t] of [
    ['hedgerow-app', app],
    ['hedgerow-api', api],
  ]) {
    const db = t.settings.get('DATABASE_URL');
    if (db?.required !== 'true' || db?.mask !== 'true') {
      out.push(`${name}.xml must ask for DATABASE_URL, required and masked`);
    }
  }
  if (!web.settings.has('API_ADDRESS')) out.push('hedgerow-web.xml must ask for API_ADDRESS');
  return out;
}

function check() {
  const dir = path.join(ROOT, 'deploy', 'unraid');
  const templates = {};
  for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.xml'))) {
    templates[file.replace(/\.xml$/, '')] = readTemplate(
      fs.readFileSync(path.join(dir, file), 'utf8'),
    );
  }
  const found = problems({
    templates,
    guide: documentedSettings(fs.readFileSync(path.join(ROOT, 'docs', 'deploy.md'), 'utf8')),
    dockerfiles: fs.readdirSync(ROOT).filter((f) => f.startsWith('Dockerfile.')),
  });
  for (const p of found) console.error(`::error::${p}`);
  if (found.length) process.exit(1);
  console.log(`Unraid templates match: ${Object.keys(templates).join(', ')}`);
}

function selfcheck() {
  const assert = (ok, message) => {
    if (!ok) {
      console.error(`selfcheck failed: ${message}`);
      process.exit(1);
    }
  };
  const xml = (repo, configs) =>
    `<Container><Repository>ghcr.io/hedgerow-garden/${repo}:latest</Repository>${configs}</Container>`;
  const db =
    '<Config Name="Database URL" Target="DATABASE_URL" Type="Variable" Required="true" Mask="true"></Config>';
  const tz =
    '<Config Name="Time zone" Target="TZ" Type="Variable" Required="false" Mask="false">UTC</Config>';
  const port =
    '<Config Name="Web port" Target="8080" Type="Port" Required="true" Mask="false">8080</Config>';
  const address =
    '<Config Name="API address" Target="API_ADDRESS" Type="Variable" Required="true" Mask="false"></Config>';
  const good = {
    templates: {
      'hedgerow-app': readTemplate(xml('hedgerow-app', port + db + tz)),
      'hedgerow-api': readTemplate(xml('hedgerow-api', db + tz)),
      'hedgerow-web': readTemplate(xml('hedgerow-web', port + address)),
    },
    guide: documentedSettings(
      '## Configuration\n\n| `TZ` | `UTC` | x |\n| `WEB_PORT`, `POSTGRES_DB` | x | x |\n\n## Next\n| `NOT_A_SETTING` | |',
    ),
    dockerfiles: ['Dockerfile.api', 'Dockerfile.web', 'Dockerfile.app'],
  };
  assert(problems(good).length === 0, `good templates: ${problems(good).join('; ')}`);
  assert(!good.guide.has('NOT_A_SETTING'), 'only the Configuration table counts');

  const drift = {
    ...good,
    templates: { ...good.templates, 'hedgerow-api': readTemplate(xml('hedgerow-api', db)) },
  };
  assert(
    problems(drift).some((p) => p.includes('TZ is in hedgerow-app.xml but not hedgerow-api.xml')),
    'drift',
  );

  const missing = { ...good, guide: new Set(['TZ', 'LOG_LEVEL']) };
  assert(
    problems(missing).some((p) => p.includes('documents LOG_LEVEL')),
    'undocumented setting',
  );

  const plainDb = db.replace('Mask="true"', 'Mask="false"');
  const unmasked = {
    ...good,
    templates: {
      ...good.templates,
      'hedgerow-app': readTemplate(xml('hedgerow-app', plainDb + tz)),
    },
  };
  assert(
    problems(unmasked).some((p) => p.includes('hedgerow-app.xml must ask for DATABASE_URL')),
    'masked password',
  );

  const noImage = { ...good, dockerfiles: ['Dockerfile.api', 'Dockerfile.web'] };
  assert(
    problems(noImage).some((p) => p.includes('hedgerow-app.xml runs hedgerow-app')),
    'unbuilt image',
  );
  console.log('unraid-check selfcheck passed');
}

if (process.argv[2] === 'selfcheck') selfcheck();
else if (process.argv[2] === 'check') check();
else {
  console.error('usage: unraid-check.js check | selfcheck');
  process.exit(2);
}
