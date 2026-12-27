import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { messages, translate } from '../site/i18n.js';

test('all interface translations exist in both languages with matching placeholders', async () => {
  const html = await readFile(new URL('../site/index.html', import.meta.url), 'utf8');
  for (const match of html.matchAll(/data-i18n(?:-aria-label|-placeholder|-content)?="([^"]+)"/g)) {
    assert.ok(Object.hasOwn(messages, match[1]), `Missing HTML translation: ${match[1]}`);
  }
  for (const [key, translations] of Object.entries(messages)) {
    assert.equal(translations.length, 2, key);
    assert.ok(translations.every(value => typeof value === 'string' && value.trim()), key);
    const placeholders = value => [...value.matchAll(/\{(\w+)\}/g)].map(match => match[1]).sort();
    assert.deepEqual(placeholders(translations[0]), placeholders(translations[1]), key);
  }
});

test('interpolates translated dynamic messages and reports missing values', () => {
  assert.equal(translate('fr', 'showing', { count: 2, total: 57 }), '2 RÉACTEURS AFFICHÉS SUR 57');
  assert.equal(translate('en', 'showing', { count: 2, total: 57 }), 'SHOWING 2 OF 57 REACTORS');
  assert.equal(translate('fr', 'reactorModel', { model: 'P4' }), 'Modèle P4');
  assert.equal(translate('en', 'reactorModel', { model: 'P4' }), 'Model P4');
  assert.equal(translate('fr', 'unknownModel'), 'Modèle inconnu');
  assert.equal(translate('en', 'unknownModel'), 'Unknown model');
  assert.throws(() => translate('fr', 'showing', { count: 2 }), /Missing translation value/);
  assert.throws(() => translate('en', 'missingKey'), /Missing translation/);
  assert.throws(() => translate('de', 'aboutHeading'), /Unsupported language/);
});
