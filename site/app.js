const $ = id => document.getElementById(id);
const dateFormat = new Intl.DateTimeFormat('fr-FR', {
  timeZone: 'Europe/Paris', dateStyle: 'short', timeStyle: 'short'
});
const numberFormat = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 });
const displayDate = value => dateFormat.format(new Date(value));
let data;

function renderTable() {
  const search = $('search').value.toLocaleLowerCase('fr');
  const matches = data.units.filter(unit => `${unit.name} ${unit.id}`.toLocaleLowerCase('fr').includes(search));
  const rows = $('rows');
  rows.replaceChildren();
  for (const unit of matches) {
    const point = unit.points.at(-1);
    const row = document.createElement('tr');
    for (const text of [unit.name, unit.id, `${displayDate(point.start)} – ${displayDate(point.end)}`, `${numberFormat.format(point.mw)} MW`]) {
      const cell = document.createElement('td');
      cell.textContent = text;
      row.append(cell);
    }
    row.lastElementChild.className = 'right';
    rows.append(row);
  }
  if (!matches.length) {
    const cell = document.createElement('td');
    cell.colSpan = 4;
    cell.textContent = 'Aucun groupe ne correspond à la recherche.';
    const row = document.createElement('tr');
    row.append(cell);
    rows.append(row);
  }
}

function svgElement(name, attributes) {
  const element = document.createElementNS('http://www.w3.org/2000/svg', name);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
  return element;
}

function renderChart() {
  const unit = data.units.find(item => item.id === $('unit-select').value);
  const latest = Date.parse(unit.points.at(-1).start);
  const points = $('period').value === '24'
    ? unit.points.filter(point => Date.parse(point.start) >= latest - 23 * 3_600_000)
    : unit.points;
  const chart = $('chart');
  chart.replaceChildren();
  const width = 900, height = 220, left = 60, right = 12, top = 12, bottom = 25;
  const start = Date.parse(points[0].start);
  const end = Date.parse(points.at(-1).start);
  const min = Math.min(0, ...points.map(point => point.mw));
  const max = Math.max(1, ...points.map(point => point.mw));
  const x = time => left + (time - start) / Math.max(end - start, 1) * (width - left - right);
  const y = mw => top + (max - mw) / (max - min) * (height - top - bottom);
  const svg = svgElement('svg', { viewBox: `0 0 ${width} ${height}`, preserveAspectRatio: 'none', 'aria-hidden': 'true' });
  for (const value of [min, (min + max) / 2, max]) {
    svg.append(svgElement('line', { x1: left, x2: width - right, y1: y(value), y2: y(value), stroke: '#e5eee8' }));
    const label = svgElement('text', { x: left - 8, y: y(value) + 4, 'text-anchor': 'end', fill: '#718682', 'font-size': '11' });
    label.textContent = numberFormat.format(value);
    svg.append(label);
  }
  let path = '', previous;
  for (const point of points) {
    const time = Date.parse(point.start);
    const command = previous === undefined || time - previous > 90 * 60_000 ? 'M' : 'L';
    path += `${command}${x(time).toFixed(1)} ${y(point.mw).toFixed(1)} `;
    previous = time;
  }
  svg.append(svgElement('path', { d: path, fill: 'none', stroke: '#168a68', 'stroke-width': '3', 'vector-effect': 'non-scaling-stroke' }));
  for (const point of points) {
    const circle = svgElement('circle', { cx: x(Date.parse(point.start)), cy: y(point.mw), r: '2', fill: '#168a68' });
    const title = svgElement('title', {});
    title.textContent = `${displayDate(point.start)} – ${displayDate(point.end)} : ${numberFormat.format(point.mw)} MW`;
    circle.append(title);
    svg.append(circle);
  }
  chart.append(svg);
  $('chart-note').textContent = `${unit.name} · du ${displayDate(points[0].start)} au ${displayDate(points.at(-1).end)} (heure de Paris). Les interruptions représentent des données absentes.`;
}

function renderSummary() {
  const points = data.units.flatMap(unit => unit.points);
  const latest = Math.max(...points.map(point => Date.parse(point.start)));
  const snapshot = data.units.map(unit => unit.points.find(point => Date.parse(point.start) === latest)).filter(Boolean);
  $('total').textContent = `${numberFormat.format(snapshot.reduce((sum, point) => sum + point.mw, 0))} MW`;
  $('count').textContent = `${snapshot.length} / ${data.units.length}`;
  $('measurement').textContent = displayDate(latest);
  $('total-note').textContent = `Somme de ${snapshot.length} groupe${snapshot.length > 1 ? 's' : ''} sur ${data.units.length} connus dans la période`;
  const stale = Date.now() - latest > 4 * 3_600_000 || Date.now() - Date.parse(data.fetchedAt) > 3 * 3_600_000;
  $('status').textContent = `${stale ? 'Attention : données anciennes. ' : ''}Dernière récupération : ${displayDate(data.fetchedAt)} (heure de Paris).`;
  $('status').classList.toggle('warning', stale);
}

async function main() {
  const response = await fetch('data/production.json', { cache: 'no-store' });
  if (!response.ok) throw new Error(`Données indisponibles (HTTP ${response.status}).`);
  data = await response.json();
  if (!Number.isFinite(Date.parse(data.fetchedAt)) || !Array.isArray(data.units) || !data.units.length ||
      data.units.some(unit => !unit.id || !unit.name || !Array.isArray(unit.points) || !unit.points.length ||
        unit.points.some(point => !Number.isFinite(point.mw) || !Number.isFinite(Date.parse(point.start)) || !Number.isFinite(Date.parse(point.end))))) {
    throw new Error('Le fichier de données est invalide.');
  }
  const select = $('unit-select');
  select.replaceChildren();
  for (const unit of data.units) select.add(new Option(unit.name, unit.id));
  select.disabled = false;
  $('period').disabled = false;
  $('search').disabled = false;
  select.addEventListener('change', renderChart);
  $('period').addEventListener('change', renderChart);
  $('search').addEventListener('input', renderTable);
  renderSummary();
  renderChart();
  renderTable();
}

main().catch(error => {
  $('status').textContent = `Impossible d’afficher les données : ${error.message} La première mise à jour RTE est peut-être en attente.`;
  $('status').classList.add('warning');
});
