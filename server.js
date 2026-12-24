const path = require('node:path');
const { once } = require('node:events');
const express = require('express');
const mongoose = require('mongoose');
const readingRoutes = require('./routes/readingRoutes');
const Reading = require('./models/Reading');
const { HOUR, WeatherError } = require('./utils/fetchWeather');
const { collectHourly, importPreviousHours } = require('./utils/collector');

function createApp() {
  const app = express();
  app.disable('x-powered-by');
  if (process.env.RENDER === 'true') app.set('trust proxy', 1);
  app.use((_req, res, next) => {
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('Referrer-Policy', 'no-referrer');
    res.set('Content-Security-Policy',
      "default-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'");
    next();
  });
  app.use(express.json({ limit: '4kb' }));
  app.use(express.static(path.join(__dirname, 'public')));

  // Deux ressources locales, sans CDN ni clé publique.
  const chart = path.join(path.dirname(require.resolve('chart.js')), 'chart.umd.min.js');
  const font = require.resolve('@fontsource-variable/dm-sans/files/dm-sans-latin-wght-normal.woff2');
  app.get('/vendor/chart.js', (_req, res) => res.sendFile(chart));
  app.get('/vendor/dm-sans.woff2', (_req, res) => res.sendFile(font));

  app.use('/api', (_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (mongoose.connection.readyState !== 1) {
      return res.status(503).json({ error: 'Connexion à MongoDB indisponible.' });
    }
    next();
  });
  app.get('/api/health', async (_req, res) => {
    await mongoose.connection.db.command({ ping: 1 });
    res.json({ ok: true, database: 'connected' });
  });
  app.use('/api', readingRoutes);
  app.use((_req, res) => res.status(404).json({ error: 'Adresse inconnue.' }));
  app.use((err, _req, res, _next) => {
    if (err instanceof WeatherError) return res.status(502).json({ error: err.message });
    if (err.status === 400 || err.status === 413) {
      return res.status(err.status).json({ error: 'Corps de requête invalide.' });
    }
    // Ne jamais publier une URI MongoDB ni les détails internes dans la réponse.
    console.error('Erreur API :', err.name, err.code || '');
    res.status(503).json({ error: 'Service temporairement indisponible. Réessaie.' });
  });
  return app;
}

async function automaticTask() {
  try {
    if (await collectHourly()) console.log('Collecte automatique enregistrée.', new Date().toISOString());
  } catch (error) {
    console.warn('Collecte horaire impossible.', error instanceof WeatherError ? error.message : error.name);
  }
}

function scheduleHourly(task) {
  return setInterval(task, HOUR);
}

async function start({ uri, host = '0.0.0.0', port = Number(process.env.PORT || 3000) }) {
  if (!uri || uri.includes('<') || uri.includes('>')) {
    throw new Error('URI_INCOMPLETE');
  }
  await mongoose.connect(uri, {
    dbName: 'WeatherDB', serverSelectionTimeoutMS: 12000, maxPoolSize: 8
  });
  await Reading.init();
  console.log('MongoDB connecté à WeatherDB.readings');
  try {
    await importPreviousHours();
  } catch (error) {
    console.warn('Historique initial indisponible.', error.name);
  }
  // La page et les données existantes restent disponibles si l'API météo est en panne.
  await automaticTask();
  const app = createApp();
  const http = app.listen(port, host);
  await once(http, 'listening');
  const timer = scheduleHourly(automaticTask);
  console.log('Serveur prêt sur le port ' + http.address().port + '.');
  if (!process.env.RENDER) console.log('Ouvrir http://localhost:' + http.address().port);
  return async function stop() {
    clearInterval(timer);
    await new Promise(resolve => http.close(resolve));
    await mongoose.disconnect();
  };
}

function explainStartupError(err) {
  if (err.message === 'URI_INCOMPLETE') {
    console.error('Configure MONGODB_URI dans .env ou sur Render. Sans Atlas, lance npm run local.');
  } else if (err.code === 'EADDRINUSE') {
    console.error('Port occupé. Arrête le premier serveur avec Ctrl+C ou change PORT.');
  } else if (err.code === 18 || err.code === 8000) {
    console.error('Accès refusé. Vérifie le Database User Atlas et le mot de passe encodé dans MONGODB_URI.');
  } else {
    console.error('Démarrage impossible :', err.name, err.code || '');
    console.error('Vérifie MONGODB_URI, les droits sur WeatherDB et la liste des IP autorisées dans Atlas.');
  }
}

function onShutdown(stop) {
  let stopping = false;
  const finish = async () => {
    if (stopping) return;
    stopping = true;
    await stop();
  };
  process.once('SIGINT', finish);
  process.once('SIGTERM', finish);
}

if (require.main === module) {
  require('dotenv').config({ quiet: true });
  start({ uri: process.env.MONGODB_URI }).then(onShutdown).catch(async err => {
    explainStartupError(err);
    await mongoose.disconnect();
    process.exitCode = 1;
  });
}

module.exports = { start, createApp, scheduleHourly, onShutdown, explainStartupError };
