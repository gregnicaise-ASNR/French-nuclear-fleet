export const HOUR = 3_600_000;

export function isDataStale(latest, fetchedAt, now = Date.now()) {
  return now - latest > 12 * HOUR || now - fetchedAt > 12 * HOUR;
}

export function latestSnapshot(units) {
  const latest = Math.max(...units.flatMap(unit => unit.points.map(point => Date.parse(point.start))));
  const readings = units.map(unit => unit.points.find(point => Date.parse(point.start) === latest)).filter(Boolean);
  return { latest, readings };
}

export function unitStatus(point, latest) {
  if (!point || Date.parse(point.start) !== latest) return 'unknown';
  return point.mw > 30 ? 'above' : 'below';
}

export function pointsForPeriod(points, latest, period) {
  return period === '24' ? points.filter(point => {
    const time = Date.parse(point.start);
    return time >= latest - 23 * HOUR && time <= latest;
  }) : points;
}

export function nearestReading(points, time) {
  let nearest = null;
  let distance = Infinity;
  for (const point of points) {
    const difference = Math.abs(Date.parse(point.start) - time);
    if (difference < distance) {
      nearest = point;
      distance = difference;
    }
  }
  return distance <= HOUR / 2 ? nearest : null;
}

export function timeTicks(first, last, period, maxTicks) {
  const hourFormat = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Paris', hour: '2-digit', hourCycle: 'h23'
  });
  const ticks = [];
  for (let time = Math.ceil(first / HOUR) * HOUR; time <= last; time += HOUR) {
    const hour = Number(hourFormat.format(new Date(time)));
    if (period === '24' ? hour % 6 === 0 : hour === 0) ticks.push(time);
  }

  if (!ticks.length) return [first];
  const step = Math.ceil(ticks.length / maxTicks);
  return ticks.filter((_, index) => index % step === 0);
}

export function groupUnitsBySite(units, sites) {
  const grouped = sites.map(site => ({ ...site, units: [] }));
  const byKey = new Map(grouped.map(site => [site.key, site]));
  const unmapped = [];
  for (const unit of units) {
    const key = unit.name.trim().toUpperCase().replace(/\s+\d+$/, '');
    const site = byKey.get(key);
    if (site) site.units.push(unit);
    else unmapped.push(unit);
  }
  return { sites: grouped, unmapped };
}
