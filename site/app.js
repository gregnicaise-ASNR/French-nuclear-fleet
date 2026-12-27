import { HOUR, groupUnitsBySite, latestSnapshot, nearestReading, pointsForPeriod, timeTicks, unitStatus } from './logic.js?v=3';
import { franceOutline, sites } from './sites.js?v=1';
import { translate } from './i18n.js?v=13';
import { reactorModel } from './models.js?v=1';

const $ = id => document.getElementById(id);
let language = 'fr';
let dateFormat, shortDate, axisDate, axisTime, clockTime, clockDate, numberFormat;
const t = (key, values) => translate(language, key, values);
const displayDate = value => dateFormat.format(new Date(value));
const formatPower = value => `${numberFormat.format(value)} MWe`;
const modelLabel = unit => {
  const model = reactorModel(unit);
  return model ? t('reactorModel', { model }) : t('unknownModel');
};
let data;
let snapshot;
let selectedUnit;
let selectedSite;
let loadError;
const seriesColors = ['#6bd4ff', '#ffd376', '#8ff0b2', '#ec9dff', '#ff9e90', '#b6baff', '#f4ed9b'];

function updateClock() {
  const now = new Date();
  $('clock-time').dateTime = now.toISOString();
  $('clock-time').textContent = clockTime.format(now);
  $('clock-date').textContent = clockDate.format(now);
}
function node(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function svgElement(name, attributes) {
  const element = document.createElementNS('http://www.w3.org/2000/svg', name);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
  return element;
}

function chart(container, series, period, detail = false) {
  const points = series.flatMap(line => line.points).sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
  const multi = series.length > 1;
  const width = detail ? Math.max(container.clientWidth, 250) : 250;
  const height = detail ? 260 : 78;
  const left = detail ? 62 : 2, right = detail ? 14 : 2, top = detail ? 12 : 4, bottom = detail ? 30 : 20;
  const svg = svgElement('svg', { viewBox: `0 0 ${width} ${height}`, preserveAspectRatio: 'none', 'aria-hidden': 'true' });
  const first = Date.parse(points[0].start);
  const last = Date.parse(points.at(-1).start);
  const min = Math.min(0, ...points.map(point => point.mw));
  const max = Math.max(1, ...points.map(point => point.mw));
  const x = time => left + (time - first) / Math.max(last - first, 1) * (width - left - right);
  const y = value => top + (max - value) / (max - min) * (height - top - bottom);
  if (detail) {
    for (const value of [min, (min + max) / 2, max]) {
      svg.append(svgElement('line', { x1: left, x2: width - right, y1: y(value), y2: y(value), class: 'chart-grid-line' }));
      const label = svgElement('text', { x: left - 12, y: y(value) + 4, 'text-anchor': 'end', class: 'chart-axis' });
      label.textContent = numberFormat.format(value);
      svg.append(label);
    }
  }
  const axisY = height - bottom;
  svg.append(svgElement('line', { x1: left, x2: width - right, y1: axisY, y2: axisY, class: detail ? 'chart-grid-line' : 'spark-baseline' }));
  const formatter = period === '24' ? axisTime : axisDate;
  const ticks = timeTicks(first, last, period, detail ? (width < 500 ? 4 : 7) : period === '24' ? 4 : 3);
  for (const time of ticks) {
    const tickX = x(time);
    const anchor = tickX < left + 22 ? 'start' : tickX > width - right - 22 ? 'end' : 'middle';
    svg.append(svgElement('line', { x1: tickX, x2: tickX, y1: axisY, y2: axisY + 4, class: 'chart-tick' }));
    const label = svgElement('text', { x: tickX, y: height - 4, 'text-anchor': anchor, class: detail ? 'chart-axis' : 'spark-axis' });
    label.textContent = formatter.format(new Date(time));
    svg.append(label);
  }
  for (const line of series) {
    let path = '', previous;
    for (const point of line.points) {
      const time = Date.parse(point.start);
      const command = previous === undefined || time - previous > 90 * 60_000 ? 'M' : 'L';
      path += `${command}${x(time).toFixed(1)} ${y(point.mw).toFixed(1)} `;
      previous = time;
    }
    const lineAttributes = { d: path, fill: 'none', class: detail ? 'detail-line' : 'spark-line', 'vector-effect': 'non-scaling-stroke' };
    if (line.color) lineAttributes.style = `stroke:${line.color}`;
    svg.append(svgElement('path', lineAttributes));
    const marked = detail ? line.points : line.points.slice(-1);
    for (const point of marked) {
      const attributes = { cx: x(Date.parse(point.start)), cy: y(point.mw), r: detail ? '3' : '2.5', class: detail ? 'detail-point' : 'spark-point' };
      if (line.color) attributes.style = `fill:${line.color}`;
      svg.append(svgElement('circle', attributes));
    }
  }
  const guide = svgElement('line', { y1: top, y2: axisY, class: 'chart-hover-guide', visibility: 'hidden' });
  const markers = series.map(line => svgElement('circle', { r: detail ? '5' : '4', class: 'chart-hover-point', visibility: 'hidden' }));
  svg.append(guide, ...markers);

  const tooltip = node('span', 'chart-tooltip');
  tooltip.hidden = true;
  tooltip.setAttribute('aria-hidden', 'true');
  const tooltipTime = node('span', 'chart-tooltip-time');
  const tooltipPower = node('span', 'chart-tooltip-power');
  tooltip.append(tooltipTime, tooltipPower);
  container.append(svg, tooltip);

  const hideTooltip = () => {
    tooltip.hidden = true;
    guide.setAttribute('visibility', 'hidden');
    markers.forEach(marker => marker.setAttribute('visibility', 'hidden'));
  };
  svg.addEventListener('pointermove', event => {
    const bounds = svg.getBoundingClientRect();
    const svgX = (event.clientX - bounds.left) / bounds.width * width;
    if (svgX < left || svgX > width - right || (first === last && Math.abs(svgX - left) > 10)) {
      hideTooltip();
      return;
    }
    const time = first + (svgX - left) / (width - left - right) * (last - first);
    const point = nearestReading(points, time);
    if (!point) {
      hideTooltip();
      return;
    }
    const pointX = x(Date.parse(point.start));
    guide.setAttribute('x1', pointX);
    guide.setAttribute('x2', pointX);
    guide.setAttribute('visibility', 'visible');
    const selectedTime = Date.parse(point.start);
    tooltipPower.replaceChildren();
    series.forEach((line, index) => {
      const reading = line.points.find(item => Date.parse(item.start) === selectedTime);
      const marker = markers[index];
      marker.setAttribute('visibility', reading ? 'visible' : 'hidden');
      if (reading) {
        marker.setAttribute('cx', pointX);
        marker.setAttribute('cy', y(reading.mw));
        if (line.color) marker.style.fill = line.color;
      }
      const row = node('span', multi ? 'tooltip-series' : '');
      if (multi) {
        const label = node('span', '', line.name);
        label.style.color = line.color;
        row.append(label, node('strong', '', reading ? formatPower(reading.mw) : t('noReading')));
      } else {
        row.append(node('strong', '', formatPower(point.mw)));
      }
      tooltipPower.append(row);
    });
    tooltipTime.textContent = `${shortDate.format(new Date(point.start))} · Paris`;
    tooltip.hidden = false;
    const center = bounds.left - container.getBoundingClientRect().left + pointX / width * bounds.width;
    const halfWidth = tooltip.offsetWidth / 2;
    tooltip.style.left = `${Math.max(halfWidth, Math.min(container.clientWidth - halfWidth, center))}px`;
  });
  svg.addEventListener('pointerleave', hideTooltip);
}

function renderSummary() {
  const { latest, readings } = snapshot;
  $('total').textContent = formatPower(readings.reduce((sum, point) => sum + point.mw, 0));
  $('count').textContent = `${readings.length} / ${data.units.length}`;
  $('above').textContent = readings.filter(point => point.mw > 30).length;
  $('measurement').textContent = displayDate(latest);
  $('total-note').textContent = t('totalNote', { count: readings.length, total: data.units.length });
  const stale = Date.now() - latest > 4 * HOUR || Date.now() - Date.parse(data.fetchedAt) > 3 * HOUR;
  $('status-text').textContent = `${stale ? t('stale') : ''}${t('status', { date: displayDate(data.fetchedAt) })}`;
  $('status').classList.toggle('warning', stale);
}

function renderTable(units) {
  const rows = $('rows');
  rows.replaceChildren();
  for (const unit of units) {
    const point = unit.points.at(-1);
    const row = node('tr');
    for (const text of [unit.name, unit.id, `${displayDate(point.start)} – ${displayDate(point.end)}`, formatPower(point.mw)]) {
      row.append(node('td', '', text));
    }
    rows.append(row);
  }
  if (!units.length) {
    const row = node('tr');
    const cell = node('td', '', t('noMatches'));
    cell.colSpan = 4;
    row.append(cell);
    rows.append(row);
  }
}

function renderGrid() {
  const query = $('search').value.toLocaleLowerCase('en');
  const units = data.units.filter(unit => `${unit.name} ${unit.id}`.toLocaleLowerCase('en').includes(query));
  const grid = $('grid');
  grid.replaceChildren();
  $('empty').hidden = units.length > 0;
  $('grid-count').textContent = t('showing', { count: units.length, total: data.units.length });
  for (const unit of units) {
    const latest = unit.points.at(-1);
    const status = unitStatus(latest, snapshot.latest);
    const model = modelLabel(unit);
    const card = node('button', `unit-card ${status}`);
    card.type = 'button';
    card.setAttribute('aria-label', t('unitLabel', { name: `${unit.name}, ${model}`, status: t(status), power: formatPower(latest.mw) }));
    const top = node('span', 'unit-card-top');
    const identity = node('span', 'unit-identity');
    identity.append(node('span', 'unit-name', unit.name), node('span', 'unit-model', model));
    top.append(identity, node('span', 'unit-arrow', '↗'));
    const power = node('span', 'unit-power');
    power.append(node('strong', '', numberFormat.format(latest.mw)), node('span', 'power-unit', 'MWe'));
    const chartWrap = node('span', 'spark-wrap');
    const points = pointsForPeriod(unit.points, snapshot.latest, $('period').value);
    if (points.length) chart(chartWrap, [{ name: unit.name, points }], $('period').value);
    else chartWrap.append(node('span', 'no-chart', t('noRange')));
    const bottom = node('span', 'unit-card-bottom');
    bottom.append(node('span', 'unit-time', shortDate.format(new Date(latest.start))));
    card.append(top, power, chartWrap, bottom);
    card.addEventListener('click', () => openDialog(unit));
    grid.append(card);
  }
  renderTable(units);
}

function renderDialogChart() {
  const points = pointsForPeriod(selectedUnit.points, snapshot.latest, $('dialog-period').value);
  const container = $('dialog-chart');
  container.replaceChildren();
  container.setAttribute('aria-label', t('unitChartAria', { name: selectedUnit.name }));
  if (!points.length) {
    container.append(node('p', 'no-detail', t('noDetail')));
    $('dialog-chart-note').textContent = t('tryHistory');
    return;
  }
  chart(container, [{ name: selectedUnit.name, points }], $('dialog-period').value, true);
  $('dialog-chart-note').textContent = `${displayDate(points[0].start)} – ${displayDate(points.at(-1).end)} · ${t('parisTime')}`;
}

function renderDialogDetails() {
  const unit = selectedUnit;
  const point = unit.points.at(-1);
  const status = unitStatus(point, snapshot.latest);
  $('dialog-title').textContent = unit.name;
  $('dialog-id').textContent = `EIC ${unit.id}`;
  $('dialog-power').textContent = formatPower(point.mw);
  $('unit-dialog').className = status;
  $('unit-dialog').setAttribute('aria-description', t(status));
}

function openDialog(unit) {
  selectedUnit = unit;
  renderDialogDetails();
  $('dialog-period').value = $('period').value;
  $('unit-dialog').showModal();
  renderDialogChart();
  $('dialog-close').focus();
}

function mapPosition(lon, lat) {
  return { x: (lon + 5.4) / 15.4 * 600, y: (51.7 - lat) / 10.5 * 650 };
}

function unitSquares(units, showReading = false) {
  const squares = node('span', 'unit-squares');
  squares.setAttribute('aria-hidden', 'true');
  for (const unit of units) {
    const point = unit.points.at(-1);
    const status = unitStatus(point, snapshot.latest);
    const square = node('span', `unit-square ${status}`);
    if (showReading) {
      const target = node('span', 'unit-square-target');
      const tooltip = node('span', 'unit-reading');
      tooltip.append(
        node('strong', '', unit.name),
        node('span', 'unit-model', modelLabel(unit)),
        node('span', '', `${t('latestReading')} ${formatPower(point.mw)}`),
        node('span', 'unit-reading-time', `${displayDate(point.start)} · ${t('parisTime')}`)
      );
      if (status === 'unknown') tooltip.append(node('span', 'unit-reading-time', t('notCurrent')));
      target.append(square, tooltip);
      squares.append(target);
    } else {
      squares.append(square);
    }
  }
  return squares;
}

function renderMap() {
  const { sites: grouped, unmapped } = groupUnitsBySite(data.units, sites);
  const svg = $('map-outline');
  const markers = $('map-sites');
  const index = $('site-index');
  svg.replaceChildren();
  markers.replaceChildren();
  index.replaceChildren();
  for (const polygon of franceOutline) {
    const path = polygon.map(([lon, lat], i) => {
      const { x, y } = mapPosition(lon, lat);
      return `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`;
    }).join(' ') + ' Z';
    svg.append(svgElement('path', { d: path, class: 'france-shape' }));
  }
  for (const site of grouped) {
    const { x, y } = mapPosition(site.lon, site.lat);
    const labelX = x + site.dx, labelY = y + site.dy;
    svg.append(svgElement('line', { x1: x, y1: y, x2: labelX, y2: labelY, class: 'site-leader' }));
    svg.append(svgElement('circle', { cx: x, cy: y, r: 3, class: 'site-location' }));
    const marker = node('button', 'map-site');
    marker.type = 'button';
    marker.style.left = `${labelX / 600 * 100}%`;
    marker.style.top = `${labelY / 650 * 100}%`;
    const accessibleLabel = site.units.length
      ? `${site.name}: ${site.units.map(unit => {
        const point = unit.points.at(-1);
        return `${unit.name}, ${modelLabel(unit)}, ${t(unitStatus(point, snapshot.latest))}, ${t('latestReading')} ${formatPower(point.mw)}, ${displayDate(point.start)} · ${t('parisTime')}`;
      }).join('; ')}. ${t('viewSite')}`
      : `${site.name}: ${t('noUnits')}`;
    marker.setAttribute('aria-label', accessibleLabel);
    marker.append(node('span', 'map-site-name', site.name), unitSquares(site.units));
    marker.disabled = !site.units.length;
    marker.addEventListener('click', () => openSiteDialog(site));
    markers.append(marker);
    const row = node('button', 'site-index-row');
    row.type = 'button';
    row.append(node('span', '', site.name), unitSquares(site.units, true), node('span', 'site-index-arrow', '↗'));
    row.setAttribute('aria-label', accessibleLabel);
    row.disabled = !site.units.length;
    row.addEventListener('click', () => openSiteDialog(site));
    index.append(row);
  }
  $('unmapped').hidden = !unmapped.length;
  $('unmapped').textContent = unmapped.length
    ? t('unmapped', { names: unmapped.map(unit => unit.name).join(', ') })
    : '';
}

function renderSiteChart() {
  const period = $('site-dialog-period').value;
  const lines = selectedSite.units.map((unit, index) => ({
    name: unit.name,
    color: seriesColors[index % seriesColors.length],
    points: pointsForPeriod(unit.points, snapshot.latest, period)
  }));
  const container = $('site-chart');
  const legend = $('site-chart-legend');
  container.replaceChildren();
  legend.replaceChildren();
  container.setAttribute('aria-label', t('siteChartAria', { name: selectedSite.name }));
  for (const line of lines) {
    const item = node('span', 'series-legend-item');
    const swatch = node('i', 'series-swatch');
    swatch.style.backgroundColor = line.color;
    item.append(swatch, node('span', '', line.name));
    legend.append(item);
  }
  const points = lines.flatMap(line => line.points).sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
  if (!points.length) {
    container.append(node('p', 'no-detail', t('noDetail')));
    $('site-chart-note').textContent = t('tryHistory');
    return;
  }
  chart(container, lines, period, true);
  const end = points.reduce((latest, point) => Date.parse(point.end) > Date.parse(latest) ? point.end : latest, points[0].end);
  $('site-chart-note').textContent = `${displayDate(points[0].start)} – ${displayDate(end)} · ${t('parisTime')}`;
}

function openSiteDialog(site) {
  selectedSite = site;
  $('site-dialog-title').textContent = site.name;
  $('site-dialog-period').value = $('period').value;
  $('site-dialog').showModal();
  renderSiteChart();
  $('site-dialog-close').focus();
}

function renderLoadError() {
  const error = loadError.message === 'INVALID_DATA' ? t('invalidData') : loadError.message;
  $('status-text').textContent = t('loadError', { error });
  $('status').classList.add('warning');
}

function setLanguage(nextLanguage) {
  language = nextLanguage;
  const locale = language === 'fr' ? 'fr-FR' : 'en-GB';
  const date = options => new Intl.DateTimeFormat(locale, { timeZone: 'Europe/Paris', ...options });
  dateFormat = date({ dateStyle: 'medium', timeStyle: 'short' });
  shortDate = date({ day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
  axisDate = date({ day: '2-digit', month: 'short' });
  axisTime = date({ hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  clockTime = date({ hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
  clockDate = date({ weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZoneName: 'short' });
  numberFormat = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
  document.documentElement.lang = language;
  document.querySelectorAll('[data-i18n]').forEach(element => { element.textContent = t(element.dataset.i18n); });
  for (const [attribute, dataAttribute, dataset] of [
    ['aria-label', 'data-i18n-aria-label', 'i18nAriaLabel'],
    ['placeholder', 'data-i18n-placeholder', 'i18nPlaceholder'],
    ['content', 'data-i18n-content', 'i18nContent']
  ]) {
    document.querySelectorAll(`[${dataAttribute}]`).forEach(element => {
      element.setAttribute(attribute, t(element.dataset[dataset]));
    });
  }
  $('language-fr').setAttribute('aria-pressed', String(language === 'fr'));
  $('language-en').setAttribute('aria-pressed', String(language === 'en'));
  document.querySelector('.language-switch').classList.toggle('is-en', language === 'en');
  updateClock();
  if (snapshot) {
    renderSummary();
    renderGrid();
    renderMap();
    if ($('unit-dialog').open) {
      renderDialogDetails();
      renderDialogChart();
    }
    if ($('site-dialog').open) {
      renderSiteChart();
    }
  } else if (loadError) {
    renderLoadError();
  } else {
    $('status-text').textContent = t('loading');
  }
}

async function main() {
  const response = await fetch('data/production.json', { cache: 'no-store' });
  if (!response.ok) throw new Error(`HTTP ${response.status}.`);
  const result = await response.json();
  if (!Number.isFinite(Date.parse(result.fetchedAt)) || !Array.isArray(result.units) || !result.units.length ||
      result.units.some(unit => !unit.id || !unit.name || !Array.isArray(unit.points) || !unit.points.length ||
        unit.points.some(point => !Number.isFinite(point.mw) || !Number.isFinite(Date.parse(point.start)) || !Number.isFinite(Date.parse(point.end))))) {
    throw new Error('INVALID_DATA');
  }
  data = result;
  snapshot = latestSnapshot(data.units);
  $('period').disabled = false;
  $('search').disabled = false;
  renderSummary();
  renderGrid();
  renderMap();
}

$('language-fr').addEventListener('click', () => setLanguage('fr'));
$('language-en').addEventListener('click', () => setLanguage('en'));
$('search').addEventListener('input', renderGrid);
$('period').addEventListener('change', renderGrid);
$('dialog-period').addEventListener('change', renderDialogChart);
$('site-dialog-period').addEventListener('change', renderSiteChart);
window.addEventListener('resize', () => {
  if ($('unit-dialog').open) renderDialogChart();
  if ($('site-dialog').open) renderSiteChart();
});
for (const [dialogId, closeId] of [['site-dialog', 'site-dialog-close'], ['unit-dialog', 'dialog-close']]) {
  const dialog = $(dialogId);
  $(closeId).addEventListener('click', () => dialog.close());
  dialog.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      event.preventDefault();
      dialog.close();
    }
  });
  dialog.addEventListener('click', event => {
    if (event.target === dialog) dialog.close();
  });
}
setLanguage('fr');
setInterval(updateClock, 1000);
main().catch(error => {
  loadError = error;
  renderLoadError();
});
