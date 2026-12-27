# Suivi de la puissance nucléaire

Site statique présentant la **puissance électrique nette injectée sur le réseau**, en MW, par groupe nucléaire, à partir de l'API [Actual Generation de RTE](https://data.rte-france.com/catalog/-/api/production/Actual+Generation/v1.1). Il ne calcule pas la puissance thermique.

## Mettre en ligne

1. Créer un dépôt GitHub et y envoyer les fichiers de ce dossier. Le workflow suppose que la branche principale s'appelle `main` ; adapter `.github/workflows/pages.yml` sinon.
2. Créer un compte sur le [portail RTE](https://data.rte-france.com/), une application Web/Serveur et l'abonner à **Actual Generation**. Vérifier les conditions d'accès, quotas et conditions de réutilisation avant publication.
3. Dans les paramètres du dépôt GitHub, sous **Secrets and variables > Actions**, créer les deux secrets `RTE_CLIENT_ID` et `RTE_CLIENT_SECRET` à partir des identifiants de l'application RTE. Ne pas les mettre dans le code ou les transmettre dans une conversation.
4. Dans **Settings > Pages > Build and deployment**, choisir **GitHub Actions**.
5. Dans l'onglet **Actions**, lancer le workflow « Mettre à jour et publier » avec **Run workflow**. Il s'exécute ensuite chaque heure, à la minute 17, et lors d'un push sur `main`. Consulter ses journaux en cas d'erreur.

La page est publiée à l'adresse indiquée par GitHub Pages : `https://<compte>.github.io/<dépôt>/`, ou à la racine pour un dépôt nommé `<compte>.github.io`. Tant que les secrets et l'abonnement ne sont pas opérationnels, le workflow échoue et ne publie pas de nouvelles données. Après un premier déploiement, un échec ultérieur laisse en place la dernière publication ; la page signale les données anciennes.

GitHub peut retarder ou manquer une exécution planifiée ; dans un dépôt public, les tâches planifiées peuvent être désactivées après 60 jours sans activité. Voir la [documentation GitHub](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule).

## Exécution locale

Node.js 20 ou plus récent est nécessaire. Dans PowerShell, depuis ce dossier :

```powershell
$env:RTE_CLIENT_ID = "identifiant fourni par RTE"
$env:RTE_CLIENT_SECRET = "secret fourni par RTE"
npm test
npm run update
```

Le fichier généré `site/data/production.json` n'est pas suivi par Git. Servir ensuite le dossier `site` avec un serveur HTTP local ; ouvrir directement `index.html` en `file://` ne permet généralement pas de charger le JSON. Les variables d'environnement restent dans la session PowerShell courante.

## Méthode et limites

- L'interface s'ouvre en français et le sélecteur FR/EN permet de passer en anglais. La section « À propos » présente la méthode, les sources et les coordonnées de contact.
- Une requête par exécution, pour une fenêtre de sept jours calendaires au maximum, suivant les [préconisations RTE](https://data.rte-france.com/catalog/-/api/doc/user-guide/Actual+Generation/1.1). La fenêtre peut être réduite lors du changement d'heure d'automne. L'historique effectivement retourné peut être plus court.
- Seules les mesures associées à la filière `NUCLEAR` sont retenues. RTE indique actuellement cette filière dans le champ `production_type` du groupe. Les noms et les codes EIC proviennent de RTE ; il n'y a pas de référentiel de puissance nominale.
- Les données sont construites en H+1. Les dernières mesures de groupes différents peuvent ne pas être contemporaines : le total additionne uniquement les groupes ayant une mesure pour le dernier intervalle observé, et peut être incomplet.
- La vue d'ensemble nomme « réacteurs » les groupes reçus de RTE et affiche un graphique par groupe reçu. Au dernier intervalle disponible, le fond est vert strictement au-dessus de 30 MWe, gris à 30 MWe ou moins et bleu si le groupe n'a pas de mesure pour cet intervalle. Les couleurs décrivent la puissance mesurée, pas l'état technique du réacteur.
- Les modèles affichés correspondent aux paliers de la [liste des réacteurs français](https://fr.wikipedia.org/wiki/Liste_des_r%C3%A9acteurs_nucl%C3%A9aires_en_France), associés aux noms et codes EIC reçus de RTE. Cette correspondance est statique : un réacteur nouveau ou dont l'identifiant ou le nom change est indiqué « modèle inconnu » jusqu'à sa vérification et sa mise à jour.
- Le survol des graphiques affiche la mesure horaire la plus proche ; aucune valeur n'est inventée lorsque les données manquent. Les repères utilisent l'heure de Paris : heures pour les dernières 24 heures, jours et mois pour l'historique disponible.
- La carte regroupe les unités par nom de site RTE et utilise des positions approximatives issues de [Wikidata](https://query.wikidata.org/) (données CC0). Son contour provient de [Natural Earth](https://www.naturalearthdata.com/about/terms-of-use/) (domaine public) ; elle ne représente que la France métropolitaine. Si un nom de groupe ne correspond à aucun site connu, il reste affiché dans la vue d'ensemble et est signalé à côté de la carte. Les noms de groupes sont ceux de RTE et ne constituent pas une correspondance garantie avec la numérotation physique des tranches.
- Dans la liste des centrales, le survol d'un carré indique la dernière puissance observée pour le réacteur et son horaire. Une mesure ancienne est signalée si elle ne correspond pas au dernier intervalle observé.
- Les mesures négatives sont conservées. Les absences ne sont pas remplacées par zéro et les lignes du graphique sont interrompues lorsqu'il manque au moins une heure.
- Les heures sont affichées en heure de Paris. RTE indique que sa ressource par groupe ne gère pas le changement d'heure et retourne 24 valeurs par jour calendaire : les journées de transition demandent donc une interprétation prudente.
- Le site utilise des données © RTE. Vérifier les modalités de réutilisation applicables avant la mise en ligne.
