# Suivi de la puissance nucléaire

Site statique présentant la **puissance électrique nette injectée sur le réseau**, en MW, par groupe nucléaire, à partir de l'API [Actual Generation de RTE](https://data.rte-france.com/catalog/-/api/production/Actual+Generation/v1.1). Il ne calcule pas la puissance thermique.

Le workflow GitHub Actions récupère et publie les données. Il n'a plus de planning GitHub : il est déclenché chaque heure par un service externe (cron-job.org) via l'API GitHub, après un push sur `main`, ou manuellement. Ces lancements ne sont pas espacés artificiellement.
