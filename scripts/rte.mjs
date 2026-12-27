const API = 'https://digital.iservices.rte-france.com/open_api/actual_generation/v1/actual_generations_per_unit';
const TOKEN = 'https://digital.iservices.rte-france.com/token/oauth/';
const DAY = 24 * 60 * 60 * 1000;

function parisDate(date) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit'
  }).format(date);
}

function midnightInParis(dateString) {
  const approximate = new Date(`${dateString}T00:00:00Z`);
  const offset = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Europe/Paris', timeZoneName: 'shortOffset'
  }).formatToParts(approximate).find(part => part.type === 'timeZoneName').value;
  const match = /^GMT([+-])(\d{1,2})(?::(\d{2}))?$/.exec(offset);
  if (!match) throw new Error(`Fuseau horaire inattendu : ${offset}`);
  const minutes = (Number(match[2]) * 60 + Number(match[3] || 0)) * (match[1] === '+' ? 1 : -1);
  return new Date(approximate.getTime() - minutes * 60_000);
}

export function queryWindow(now = new Date()) {
  const today = parisDate(now);
  const calendarDay = new Date(`${today}T00:00:00Z`).getTime();
  const dayString = offset => new Date(calendarDay + offset * DAY).toISOString().slice(0, 10);
  const end = midnightInParis(dayString(1));
  let start = midnightInParis(dayString(-6));
  // The RTE endpoint rejects periods longer than 7 days, including the autumn DST change.
  if (end - start > 7 * DAY) start = midnightInParis(dayString(-5));
  const asRteDate = date => `${date.toISOString().slice(0, 19)}+00:00`;
  return { start: asRteDate(start), end: asRteDate(end) };
}

export function normalize(payload, fetchedAt = new Date()) {
  if (!Array.isArray(payload?.actual_generations_per_unit)) {
    throw new Error('Réponse RTE inattendue : liste des groupes absente.');
  }
  const units = new Map();
  for (const entry of payload.actual_generations_per_unit) {
    if (!entry?.unit?.eic_code || !entry.unit.name || !Array.isArray(entry.values)) {
      throw new Error('Réponse RTE inattendue : groupe ou mesures invalides.');
    }
    for (const value of entry.values) {
      if ((value.production_type ?? entry.unit.production_type) !== 'NUCLEAR') continue;
      if (!Number.isFinite(value.value) || !Number.isFinite(Date.parse(value.start_date)) ||
          !Number.isFinite(Date.parse(value.end_date)) || !Number.isFinite(Date.parse(value.updated_date))) {
        throw new Error(`Mesure nucléaire invalide pour ${entry.unit.eic_code}.`);
      }
      const id = entry.unit.eic_code;
      if (!units.has(id)) units.set(id, { id, name: entry.unit.name, points: new Map() });
      const points = units.get(id).points;
      const key = new Date(value.start_date).toISOString();
      const previous = points.get(key);
      if (!previous || Date.parse(value.updated_date) > Date.parse(previous.updatedAt)) {
        points.set(key, { start: key, end: new Date(value.end_date).toISOString(),
          updatedAt: new Date(value.updated_date).toISOString(), mw: value.value });
      }
    }
  }
  const result = [...units.values()].map(unit => ({
    id: unit.id, name: unit.name,
    points: [...unit.points.values()].sort((a, b) => a.start.localeCompare(b.start))
  })).sort((a, b) => a.name.localeCompare(b.name, 'fr'));
  if (!result.length) {
    throw new Error('Aucune mesure nucléaire reconnue dans la réponse RTE ; vérifier le format et les données.');
  }
  return { fetchedAt: fetchedAt.toISOString(), units: result };
}

async function jsonResponse(response, description) {
  if (!response.ok) throw new Error(`${description} : HTTP ${response.status}.`);
  try {
    return await response.json();
  } catch {
    throw new Error(`${description} : réponse JSON invalide.`);
  }
}

export async function fetchProduction(clientId, clientSecret, fetchFn = fetch, now = new Date()) {
  if (!clientId || !clientSecret) throw new Error('RTE_CLIENT_ID et RTE_CLIENT_SECRET sont requis.');
  const tokenResponse = await fetchFn(TOKEN, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString('base64')}`,
      'Content-Type': 'application/x-www-form-urlencoded'
    },
    body: 'grant_type=client_credentials',
    signal: AbortSignal.timeout(30_000)
  });
  const token = await jsonResponse(tokenResponse, 'Authentification RTE');
  if (typeof token.access_token !== 'string' || !token.access_token) {
    throw new Error('Authentification RTE : jeton absent.');
  }
  const { start, end } = queryWindow(now);
  const url = new URL(API);
  url.searchParams.set('start_date', start);
  url.searchParams.set('end_date', end);
  const response = await fetchFn(url, {
    headers: { Authorization: `Bearer ${token.access_token}`, Accept: 'application/json' },
    signal: AbortSignal.timeout(120_000)
  });
  return normalize(await jsonResponse(response, 'Récupération des données RTE'), new Date());
}
