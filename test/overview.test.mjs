import test from 'node:test';
import assert from 'node:assert/strict';
import { groupUnitsBySite, isDataStale, latestSnapshot, nearestReading, pointsForPeriod, timeTicks, unitStatus } from '../site/logic.js';
import { reactorModel } from '../site/models.js';
import { sites } from '../site/sites.js';

const point = (start, mw) => ({ start, mw });

test('marks data as stale only when either timestamp is over 12 hours old', () => {
  const now = Date.parse('2026-01-02T12:00:00Z');
  const boundary = now - 12 * 60 * 60 * 1000;
  assert.equal(isDataStale(boundary, boundary, now), false);
  assert.equal(isDataStale(boundary - 1, now, now), true);
  assert.equal(isDataStale(now, boundary - 1, now), true);
});

test('identifies reactor models, including different models at Flamanville', () => {
  const examples = [
    ['17W100P100P00966', 'BUGEY 2', 'CP0'],
    ['17W100P100P0136K', 'GRAVELINES 6', 'CP1'],
    ['17W100P100P0106T', 'CHINON 1', 'CP2'],
    ['17W100P100P0126N', 'FLAMANVILLE 1', 'P4'],
    ['17W100P100P0127L', 'FLAMANVILLE 2', 'P4'],
    ['17W100P100P0137I', 'NOGENT 1', "P'4"],
    ['17W100P100P01101', 'CHOOZ 1', 'N4'],
    ['17W100P100P03639', 'FLAMANVILLE 3', 'EPR']
  ];
  for (const [id, name, model] of examples) {
    assert.equal(reactorModel({ id, name }), model, name);
  }
});

test('does not infer a model for unknown or mismatched identifiers and names', () => {
  assert.equal(reactorModel({ id: 'unknown', name: 'FLAMANVILLE 3' }), null);
  assert.equal(reactorModel({ id: '17W100P100P03639', name: 'FLAMANVILLE 1' }), null);
  assert.equal(reactorModel({ id: 'unknown', name: 'PENLY 3' }), null);
});

test('colours only values strictly above 30 MWe green', () => {
  const time = Date.parse('2026-01-02T10:00:00Z');
  assert.equal(unitStatus(point('2026-01-02T10:00:00Z', 30.1), time), 'above');
  assert.equal(unitStatus(point('2026-01-02T10:00:00Z', 30), time), 'below');
  assert.equal(unitStatus(point('2026-01-02T10:00:00Z', -3), time), 'below');
  assert.equal(unitStatus(point('2026-01-02T09:00:00Z', 900), time), 'unknown');
  assert.equal(unitStatus(undefined, time), 'unknown');
});

test('summary uses only readings from the most recent shared interval', () => {
  const units = [
    { points: [point('2026-01-02T10:00:00Z', 20), point('2026-01-02T11:00:00Z', 40)] },
    { points: [point('2026-01-02T10:00:00Z', 100)] }
  ];
  const snapshot = latestSnapshot(units);
  assert.equal(snapshot.latest, Date.parse('2026-01-02T11:00:00Z'));
  assert.deepEqual(snapshot.readings.map(reading => reading.mw), [40]);
});

test('24-hour charts do not substitute missing or older readings', () => {
  const latest = Date.parse('2026-01-02T12:00:00Z');
  const points = [point('2026-01-01T12:00:00Z', 50), point('2026-01-01T13:00:00Z', 51), point('2026-01-02T12:00:00Z', 52)];
  assert.deepEqual(pointsForPeriod(points, latest, '24').map(reading => reading.mw), [51, 52]);
  assert.equal(pointsForPeriod(points, latest, 'all'), points);
});

test('hover selects the closest hourly measurement without filling gaps', () => {
  const points = [point('2026-01-02T10:00:00Z', 20), point('2026-01-02T14:00:00Z', 40)];
  assert.equal(nearestReading(points, Date.parse('2026-01-02T10:20:00Z')).mw, 20);
  assert.equal(nearestReading(points, Date.parse('2026-01-02T12:00:00Z')), null);
  assert.equal(nearestReading([], Date.parse('2026-01-02T10:00:00Z')), null);
});

test('time ticks use six-hour marks or local midnights, including DST changes', () => {
  const first = Date.parse('2026-03-28T23:00:00Z');
  const last = Date.parse('2026-03-30T00:00:00Z');
  assert.deepEqual(timeTicks(first, last, 'all', 7).map(time => new Date(time).toISOString()), [
    '2026-03-28T23:00:00.000Z', '2026-03-29T22:00:00.000Z'
  ]);
  assert.deepEqual(timeTicks(first, Date.parse('2026-03-29T12:00:00Z'), '24', 7).map(time => new Date(time).toISOString()), [
    '2026-03-28T23:00:00.000Z', '2026-03-29T04:00:00.000Z', '2026-03-29T10:00:00.000Z'
  ]);
});

test('maps RTE unit names to their site and reports unrecognised names', () => {
  const units = [{ name: 'ST LAURENT 1' }, { name: 'ST LAURENT 2' }, { name: 'FLAMANVILLE 3' }, { name: 'UNKNOWN 1' }];
  const result = groupUnitsBySite(units, sites);
  assert.deepEqual(result.sites.find(site => site.key === 'ST LAURENT').units, units.slice(0, 2));
  assert.deepEqual(result.sites.find(site => site.key === 'FLAMANVILLE').units, [units[2]]);
  assert.deepEqual(result.unmapped, [units[3]]);
  assert.equal(result.sites.length, 18);
});
