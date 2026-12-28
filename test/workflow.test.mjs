import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const workflow = await readFile(new URL('../.github/workflows/pages.yml', import.meta.url), 'utf8');

function step(header) {
  const lines = workflow.split(/\r?\n/);
  const start = lines.indexOf(`      - ${header}`);
  assert.notEqual(start, -1, `Missing workflow step: ${header}`);
  const end = lines.findIndex((line, index) => index > start && line.startsWith('      - '));
  return lines.slice(start, end === -1 ? undefined : end).join('\n');
}

test('schedules one hourly update while retaining push and manual triggers', () => {
  assert.match(workflow, /^  workflow_dispatch:$/m);
  assert.match(workflow, /^  push:$/m);
  assert.deepEqual([...workflow.matchAll(/^\s+- cron: '([^']+)'$/gm)].map(match => match[1]), ['19 * * * *']);
});

test('fetching and publication do not depend on the age of previous attempts', () => {
  for (const header of [
    'name: Récupérer les données RTE',
    'uses: actions/upload-pages-artifact@v3',
    'id: deployment'
  ]) {
    assert.doesNotMatch(step(header), /^\s+if:/m);
  }
  assert.match(step('id: guard'), /^\s+continue-on-error: true$/m);
  assert.match(step("name: Signaler l'échec de la vérification"), /steps\.guard\.outcome == 'failure'/);
});
