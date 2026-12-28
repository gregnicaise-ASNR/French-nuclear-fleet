# Suivi de la puissance nucléaire

Site statique présentant la **puissance électrique nette injectée sur le réseau**, en MW, par groupe nucléaire, à partir de l'API [Actual Generation de RTE](https://data.rte-france.com/catalog/-/api/production/Actual+Generation/v1.1). Il ne calcule pas la puissance thermique.

Le workflow GitHub Actions récupère et publie les données à la 17e minute de chaque heure. Il s'exécute aussi après un push sur `main` et peut être lancé manuellement : ces lancements supplémentaires ne sont pas espacés artificiellement. Les horaires programmés peuvent être retardés ou manqués par GitHub Actions.
