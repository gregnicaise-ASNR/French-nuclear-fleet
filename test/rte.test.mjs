import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchProduction, normalize, queryWindow } from '../scripts/rte.mjs';

const point = (start, mw, updated = start, type = 'NUCLEAR') => ({
  start_date: start, end_date: new Date(Date.parse(start) + 3_600_000).toISOString(),
  updated_date: updated, production_type: type, value: mw
});
const entry = (id, name, values) => ({ unit: { eic_code: id, name }, values });

test('conserve les mesures nucléaires, les valeurs négatives et les dernières corrections', () => {
  const t = '2026-01-02T10:00:00Z';
  const payload = { actual_generations_per_unit: [
    entry('a', 'Groupe A', [point(t, -2), point(t, 12, '2026-01-02T11:00:00Z'), point(t, 900, t, 'FOSSIL_GAS')]),
    entry('b', 'Groupe B', [point(t, -4)]),
    entry('c', 'Gaz', [point(t, 100, t, 'FOSSIL_GAS')])
  ] };
  const data = normalize(payload, new Date('2026-01-02T12:00:00Z'));
  assert.equal(data.fetchedAt, '2026-01-02T12:00:00.000Z');
  assert.deepEqual(data.units.map(unit => [unit.id, unit.points[0].mw]), [['a', 12], ['b', -4]]);
});

test('identifie la filière portée par le groupe dans la réponse RTE', () => {
  const t = '2026-01-02T10:00:00Z';
  const nuclear = entry('a', 'Groupe A', [{ ...point(t, -3), production_type: undefined }]);
  nuclear.unit.production_type = 'NUCLEAR';
  const gas = entry('b', 'Groupe B', [{ ...point(t, 600), production_type: undefined }]);
  gas.unit.production_type = 'FOSSIL_GAS';
  const data = normalize({ actual_generations_per_unit: [nuclear, gas] });
  assert.deepEqual(data.units.map(unit => [unit.id, unit.points[0].mw]), [['a', -3]]);
});

test('refuse une réponse vide ou invalide sans fabriquer des données', () => {
  assert.throws(() => normalize({}), /liste des groupes absente/);
  assert.throws(() => normalize({ actual_generations_per_unit: [entry('a', 'A', [point('2026-01-02T10:00:00Z', 20, undefined, 'SOLAR')])] }), /Aucune mesure nucléaire/);
  assert.throws(() => normalize({ actual_generations_per_unit: [entry('a', 'A', [{ ...point('2026-01-02T10:00:00Z', 20), value: null }])] }), /Mesure nucléaire invalide/);
});

test('respecte la limite de sept jours autour des changements d’heure à Paris', () => {
  for (const date of ['2026-01-20T12:00:00Z', '2026-03-29T12:00:00Z', '2026-10-25T12:00:00Z']) {
    const { start, end } = queryWindow(new Date(date));
    assert.ok(Date.parse(end) - Date.parse(start) <= 7 * 24 * 3_600_000);
    assert.ok(Date.parse(end) > Date.parse(date));
  }
  assert.equal(queryWindow(new Date('2026-10-25T12:00:00Z')).start, '2026-10-19T22:00:00+00:00');
});

test('authentifie puis interroge RTE et ne retourne que les données nucléaires', async () => {
  const requests = [];
  const mockFetch = async (url, options) => {
    requests.push({ url: String(url), options });
    if (requests.length === 1) return new Response(JSON.stringify({ access_token: 'token-test' }), { status: 200 });
    return new Response(JSON.stringify({ actual_generations_per_unit: [entry('a', 'A', [point('2026-01-02T10:00:00Z', 42)])] }), { status: 200 });
  };
  const result = await fetchProduction('client', 'secret', mockFetch, new Date('2026-01-02T12:00:00Z'));
  assert.equal(requests.length, 2);
  assert.equal(requests[0].options.headers.Authorization, `Basic ${Buffer.from('client:secret').toString('base64')}`);
  assert.equal(requests[1].options.headers.Authorization, 'Bearer token-test');
  assert.match(requests[1].url, /actual_generations_per_unit\?/);
  assert.equal(result.units[0].points[0].mw, 42);
});

test('signale les échecs HTTP et les secrets absents', async () => {
  await assert.rejects(fetchProduction('', '', async () => { throw new Error('appel inattendu'); }), /requis/);
  await assert.rejects(fetchProduction('id', 'secret', async () => new Response('', { status: 403 })), /HTTP 403/);
});

