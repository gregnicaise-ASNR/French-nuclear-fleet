import test from 'node:test';
import assert from 'node:assert/strict';
import { checkUpdate } from '../scripts/update-guard.mjs';

const now = Date.parse('2026-12-27T22:00:00Z');
const hour = 60 * 60 * 1000;
const date = offset => new Date(now + offset).toISOString();
const base = {
  repository: 'owner/repo',
  runId: '100',
  runAttempt: 1,
  token: 'test-token',
  pagesUrl: 'https://owner.github.io/repo',
  now
};
const run = (id, updatedAt = date(-1000), runAttempt = 1) => ({
  id, updated_at: updatedAt, run_attempt: runAttempt
});
const step = (name, completedAt, conclusion = 'success') => ({
  name, started_at: completedAt, completed_at: completedAt, status: 'completed', conclusion
});
const fetchStep = (offset, conclusion) => step('Récupérer les données RTE', date(offset), conclusion);
const alertStep = offset => step('Signaler le retard des données', date(offset), 'failure');

function fakeFetch({ fetchedAt = date(-hour), runs = [], jobs = {}, status = 200 } = {}) {
  return async url => {
    if (url.hostname === 'owner.github.io') {
      return Response.json({ fetchedAt }, { status });
    }
    if (url.pathname.endsWith('/workflows/pages.yml/runs')) {
      const page = Number(url.searchParams.get('page'));
      return Response.json({ workflow_runs: runs.slice((page - 1) * 100, page * 100) });
    }
    const match = url.pathname.match(/\/runs\/(\d+)\/attempts\/(\d+)\/jobs$/);
    assert.ok(match, `Unexpected URL: ${url}`);
    return Response.json({ jobs: [{ steps: jobs[`${match[1]}-${match[2]}`] ?? [] }] });
  };
}

test('recent, failed or unfinished RTE attempts do not affect the alert', async () => {
  const running = { ...fetchStep(-1000), status: 'in_progress', conclusion: null, completed_at: null };
  const fetchFn = fakeFetch({
    runs: [run(100, date(-1000), 2), run(99)],
    jobs: { '100-1': [fetchStep(-1000, 'failure')], '99-1': [running] }
  });
  assert.deepEqual(await checkUpdate({ ...base, runAttempt: 2, fetchFn }), { alert: false });
});

test('excludes the current run from its own history', async () => {
  const fetchFn = fakeFetch({ fetchedAt: date(-2 * hour), runs: [run(100)], jobs: { '100-1': [alertStep(-1000)] } });
  assert.deepEqual(await checkUpdate({ ...base, fetchFn }), { alert: true });
});

test('reports stale published data and avoids repeated alerts for two hours', async () => {
  const fetchedAt = date(-2 * hour);
  assert.deepEqual(await checkUpdate({ ...base, fetchFn: fakeFetch({ fetchedAt }) }), {
    alert: true
  });
  const fetchFn = fakeFetch({ fetchedAt, runs: [run(99)], jobs: { '99-1': [alertStep(-hour)] } });
  assert.deepEqual(await checkUpdate({ ...base, fetchFn }), { alert: false });
  const boundaryFetch = fakeFetch({ fetchedAt, runs: [run(99)], jobs: { '99-1': [alertStep(-2 * hour)] } });
  assert.deepEqual(await checkUpdate({ ...base, fetchFn: boundaryFetch }), { alert: true });
});

test('checks older rerun records on subsequent API pages', async () => {
  const oldRuns = Array.from({ length: 100 }, (_, index) => run(index + 200, date(-3 * hour)));
  const fetchFn = fakeFetch({
    fetchedAt: date(-2 * hour),
    runs: [...oldRuns, run(99)],
    jobs: { '99-1': [alertStep(-30 * 60 * 1000)] }
  });
  assert.equal((await checkUpdate({ ...base, fetchFn })).alert, false);
});

test('reports errors when published data or alert history cannot be verified', async () => {
  await assert.rejects(checkUpdate({ ...base, fetchFn: fakeFetch({ status: 503 }) }), /HTTP 503/);
  const githubFailure = async url => url.hostname === 'api.github.com'
    ? new Response(null, { status: 403 })
    : fakeFetch()(url);
  await assert.rejects(checkUpdate({ ...base, fetchFn: githubFailure }), /HTTP 403/);
  await assert.rejects(checkUpdate({ ...base, fetchFn: fakeFetch({ fetchedAt: 'invalid' }) }), /date invalide/);
});
