import { mkdir, writeFile } from 'node:fs/promises';
import { fetchProduction } from './rte.mjs';

try {
  const data = await fetchProduction(process.env.RTE_CLIENT_ID, process.env.RTE_CLIENT_SECRET);
  await mkdir('site/data', { recursive: true });
  await writeFile('site/data/production.json', `${JSON.stringify(data)}\n`);
  console.log(`${data.units.length} groupes nucléaires enregistrés.`);
} catch (error) {
  console.error(`Échec de la mise à jour : ${error.message}`);
  process.exitCode = 1;
}
