import { appendFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const HOUR = 60 * 60 * 1000;
const FETCH_STEP = 'Récupérer les données RTE';
const ALERT_STEP = 'Signaler le retard des données';

function timestamp(value, description) {
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed)) throw new Error(`${description} : date invalide.`);
  return parsed;
}

async function requestJson(fetchFn, url, headers) {
  const response = await fetchFn(url, {
    headers,
    signal: AbortSignal.timeout(30_000)
  });
  if (!response.ok) throw new Error(`Impossible de consulter ${url.origin} : HTTP ${response.status}.`);
  return response.json();
}

async function paginated(fetchFn, url, headers, field) {
  const items = [];
  for (let page = 1; ; page++) {
    url.searchParams.set('per_page', '100');
    url.searchParams.set('page', String(page));
    const data = await requestJson(fetchFn, url, headers);
    if (!Array.isArray(data[field])) throw new Error(`Réponse GitHub invalide : ${field} absent.`);
    items.push(...data[field]);
    if (data[field].length < 100) return items;
  }
}

export async function checkUpdate({ repository, runId, runAttempt, token, pagesUrl, now = Date.now(), fetchFn = fetch }) {
  if (!/^[\w.-]+\/[\w.-]+$/.test(repository || '') || !/^\d+$/.test(runId || '') ||
      !Number.isSafeInteger(runAttempt) || runAttempt < 1 || !token || !Number.isFinite(now)) {
    throw new Error('Configuration GitHub Actions invalide.');
  }
  const dataUrl = new URL('data/production.json', `${pagesUrl.replace(/\/+$/, '')}/`);
  if (dataUrl.protocol !== 'https:') throw new Error('L’URL GitHub Pages doit utiliser HTTPS.');
  dataUrl.searchParams.set('check', String(now));
  const data = await requestJson(fetchFn, dataUrl, { 'Cache-Control': 'no-cache' });
  const fetchedAt = timestamp(data.fetchedAt, 'Données publiées');
  if (fetchedAt > now) throw new Error('La date des données publiées est dans le futur.');

  const api = new URL(`https://api.github.com/repos/${repository}/actions/workflows/pages.yml/runs`);
  const headers = {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${token}`,
    'User-Agent': 'french-nuclear-update-guard',
    'X-GitHub-Api-Version': '2022-11-28'
  };
  const runs = await paginated(fetchFn, api, headers, 'workflow_runs');
  let latestAttempt = null;
  let latestAlert = null;
  for (const run of runs) {
    if (!Number.isSafeInteger(run.id) || !Number.isSafeInteger(run.run_attempt) || run.run_attempt < 1) {
      throw new Error('Réponse GitHub invalide : exécution ou tentative invalide.');
    }
    const updatedAt = timestamp(run.updated_at, 'Exécution GitHub');
    if (updatedAt < now - 2 * HOUR && String(run.id) !== runId) continue;
    for (let attempt = 1; attempt <= run.run_attempt; attempt++) {
      if (String(run.id) === runId && attempt === runAttempt) continue;
      const jobsUrl = new URL(`https://api.github.com/repos/${repository}/actions/runs/${run.id}/attempts/${attempt}/jobs`);
      const jobs = await paginated(fetchFn, jobsUrl, headers, 'jobs');
      for (const job of jobs) {
        if (!Array.isArray(job.steps)) throw new Error('Réponse GitHub invalide : étapes absentes.');
        for (const step of job.steps) {
          if (step.name === FETCH_STEP && step.conclusion !== 'skipped' &&
              (step.started_at || step.status === 'completed')) {
            if (!step.started_at) throw new Error('Une tentative RTE antérieure n’a pas de date de début.');
            if (step.status !== 'completed' || !step.completed_at) {
              throw new Error('Une tentative RTE antérieure est encore en cours ou son état est inconnu.');
            }
            const end = timestamp(step.completed_at, 'Tentative RTE');
            latestAttempt = Math.max(latestAttempt ?? 0, end);
          }
          if (step.name === ALERT_STEP && step.conclusion === 'failure' && step.completed_at) {
            const end = timestamp(step.completed_at, 'Alerte précédente');
            latestAlert = Math.max(latestAlert ?? 0, end);
          }
        }
      }
    }
  }
  if (latestAttempt > now || latestAlert > now) throw new Error('Une date GitHub est dans le futur.');
  return {
    fetchAllowed: latestAttempt === null || now - latestAttempt >= HOUR,
    alert: now - fetchedAt >= 2 * HOUR && (latestAlert === null || now - latestAlert >= 2 * HOUR)
  };
}

async function main() {
  const result = await checkUpdate({
    repository: process.env.GITHUB_REPOSITORY,
    runId: process.env.GITHUB_RUN_ID,
    runAttempt: Number(process.env.GITHUB_RUN_ATTEMPT),
    token: process.env.GITHUB_TOKEN,
    pagesUrl: process.env.PAGES_URL
  });
  if (!process.env.GITHUB_OUTPUT) throw new Error('GITHUB_OUTPUT est requis.');
  await appendFile(process.env.GITHUB_OUTPUT, `fetch_allowed=${result.fetchAllowed}\nalert=${result.alert}\n`);
  console.log(result.fetchAllowed
    ? 'Une récupération RTE peut être lancée.'
    : 'Dernière tentative RTE il y a moins d’une heure : récupération et publication différées.');
  if (result.alert) console.log('Les données publiées ont plus de deux heures.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => {
    console.error(`Échec de la vérification : ${error.message}`);
    process.exitCode = 1;
  });
}
