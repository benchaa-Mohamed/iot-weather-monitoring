# MétéoLab · Station d’Alger

**BENCHAA Mohamed** · Technologies Web · PSet 5, partie 3

Application Node.js, Express, Mongoose et MongoDB. La station utilise [Open-Meteo](https://open-meteo.com/en/docs) pour simuler une mesure à Alger (36,75° N, 3,06° E). L’interface est en HTML, CSS et JavaScript, avec Chart.js et DM Sans servis localement.

Le guide PDF joint à l’archive donne les étapes détaillées. Ce dépôt contient le code de l’application. Sur Moodle, dépose uniquement l’URL publique vérifiée.

## 1. Essai sans compte Atlas

Installe [Node.js 24 LTS](https://nodejs.org/en/download) et ouvre le dossier qui contient ce fichier dans VS Code. Ouvre un terminal. Sous Windows, choisis « Invite de commandes » si PowerShell bloque npm.

```sh
npm ci
npm run local
```

Attends le message de démarrage et ouvre [http://localhost:3000](http://localhost:3000). Le premier lancement télécharge un serveur MongoDB 7.0.28. Prévois de l’espace disque et une connexion Internet. Le serveur local et la base écoutent uniquement sur ton PC. Les données restent dans `.local-data/` après l’arrêt. L’outil de développement mongodb-memory-server-core utilise ici un dossier persistant.

- Clique sur **Fetch Now** et cherche une nouvelle ligne « Manuel ». Deux mesures proches peuvent avoir la même valeur. Compare leurs heures ou leurs identifiants.
- Dans un deuxième terminal du projet, lance `npm run verify` pour créer une mesure réelle et la rechercher dans les deux listes.
- Tu peux tester la suppression avec la clé temporaire affichée uniquement par le lanceur local.
- Arrête avec **Ctrl + C**. Pour relancer le projet, utilise `npm run local` ou le premier profil F5 de VS Code.
- En cas d’échec du téléchargement, utilise la connexion Atlas ci-dessous. Lancer le fichier HTML directement ne démarre pas les routes Express.

## 2. Mode Atlas

1. Crée un cluster dans [MongoDB Atlas](https://cloud.mongodb.com/), un utilisateur de base autorisé en lecture et écriture sur `WeatherDB` et une entrée IP pour le PC.
2. Dans **Connect > Drivers > Node.js**, copie l’URI. Remplace le mot de passe et encode les caractères réservés dans ce mot de passe. Conserve les options de l’URI.
3. Avec le serveur arrêté, copie `.env.example` vers `.env` à la racine. Remplace la valeur de `MONGODB_URI` par l’URI Atlas complète. Le serveur sélectionne `WeatherDB` et la collection `readings`. Ne publie jamais ton fichier `.env`.
4. Pour la suppression, exécute `npm run key` et copie la valeur aléatoire dans `DELETE_TOKEN`. Si la clé est absente, la corbeille est désactivée côté serveur. La consultation et Fetch Now restent publics.
5. Lance `npm start` ou le second profil F5. Pour le redémarrage automatique après modification du code, utilise `npm run dev`.
6. Clique sur **Fetch Now** et retrouve le document dans **Data Explorer > WeatherDB > readings**. Arrête ensuite ton serveur avant de tester le site distant.

Les modes local et Atlas utilisent des bases distinctes. Les données de test de ton PC ne sont pas transférées à Atlas.

## 3. Mise en ligne

- Publie ce dossier dans un dépôt GitHub, de préférence privé. Vérifie la présence de package.json à la racine et l’absence de .env, .local-data et node_modules.
- Dans [Render](https://dashboard.render.com/), sélectionne **New > Web Service**, connecte le dépôt et choisis Node. Donne un nom disponible contenant **benchaa**, par exemple `benchaa-mohamed-weather`.
- Mets `npm ci --omit=dev` dans Build Command, `npm start` dans Start Command et `/api/health` dans Health Check Path. Ajoute `MONGODB_URI` et `NODE_ENV=production`, éventuellement `DELETE_TOKEN`. Render attribue le port.
- Dans **Connect > Outbound**, copie toutes les plages sortantes et ajoute-les à l’IP Access List d’Atlas. Attends leur activation, puis relance le déploiement si nécessaire.
- L’offre gratuite peut se mettre en veille. Pour demander une collecte horaire pendant la veille, définis la variable de dépôt GitHub Actions `WEATHER_URL` avec l’URL HTTPS de la racine de ton service Render contenant benchaa. Le workflow inclus se lance à la minute 17 de chaque heure et peut être testé depuis Actions. Il n’utilise aucune clé Atlas. La planification peut être retardée ou omise. Pour assurer la continuité du processus Node, choisis une instance toujours active.
- Teste le site en navigation privée, puis lance la commande suivante avec ta véritable URL à la place du texte en majuscules. Elle ajoute un document réel.

```sh
npm run verify -- URL_HTTPS_COPIEE
```

## 4. Comportement des données

La première ouverture d’une base vide importe les mesures horaires passées disponibles sur Open-Meteo, marquées « Importé ». Aucune prévision future n’est ajoutée. Pour partir sans import, règle `IMPORT_HISTORY=false` dans l’environnement avant le premier lancement du serveur Atlas.

Le serveur essaie ensuite d’ajouter le relevé de l’heure courante et relance la tâche toutes les 3 600 000 ms. Un index unique sur le créneau empêche les doublons automatiques. Chaque clic manuel est indépendant. L’heure de collecte est enregistrée en UTC, puis affichée dans le fuseau Africa/Algiers. Le rafraîchissement de la page ne crée aucun document.

| Méthode | Chemin | Fonction |
| --- | --- | --- |
| POST | /api/readings/fetch-now | Mesure immédiate avec Open-Meteo, HTTP 201 |
| GET | /api/readings/current | Dernière mesure ou null |
| GET | /api/readings/last24 | Mesures sur les 24 dernières heures glissantes |
| GET | /api/readings | Historique complet |
| DELETE | /api/readings/:id | Suppression avec l’en-tête Authorization de type Bearer et la clé de suppression, HTTP 204 |
| POST | /api/readings/hourly | Collecte du créneau si nécessaire |
| GET | /api/health | Vérification de la connexion à MongoDB |

Les requêtes d’écriture sont limitées à 20 par minute et par IP. Une erreur météo retourne 502 sans inventer de mesure. Un échec d’accès à la base peut retourner 503.

## 5. Tests

`npm test` démarre sa propre instance temporaire de MongoDB et utilise des réponses météo simulées. Les huit tests ne modifient ni les données locales ni Atlas. Le test du minuteur utilise une horloge accélérée. Pour vérifier une heure réelle, laisse le serveur actif, note le dernier relevé automatique et vérifie la ligne Auto de l’heure suivante.

Les fichiers du sujet se trouvent dans server.js, models/Reading.js, routes/readingRoutes.js, utils/fetchWeather.js et public/. La logique des collectes est dans utils/collector.js. Seuls les fichiers publics et deux ressources graphiques sont envoyés au navigateur.

## Documentation

- [MongoDB Atlas et les connexions](https://www.mongodb.com/docs/atlas/connect-to-database-deployment/)
- [Render pour Node.js](https://render.com/docs/deploy-node-express-app) · [IP sortantes](https://render.com/docs/outbound-ip-addresses) · [Offre gratuite](https://render.com/docs/free)
- [Variables GitHub Actions](https://docs.github.com/en/actions/how-tos/write-workflows/choose-what-workflows-do/use-variables) · [Planification](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule)
