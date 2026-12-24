// Pour le développement uniquement. Démarre un véritable serveur MongoDB
// limité au PC et conserve ses fichiers dans .local-data/ entre deux exécutions.
const fs = require('node:fs');
const path = require('node:path');
const { randomBytes } = require('node:crypto');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server-core');
const { start, onShutdown, explainStartupError } = require('../server');

async function run() {
  const dbPath = path.resolve(__dirname, '../.local-data');
  fs.mkdirSync(dbPath, { recursive: true });
  console.log('Préparation de MongoDB local. Le premier téléchargement peut prendre quelques minutes.');
  const db = await MongoMemoryServer.create({
    binary: { version: '7.0.28' },
    instance: { ip: '127.0.0.1', dbPath, storageEngine: 'wiredTiger',
      args: process.platform === 'win32' ? [] : ['--nounixsocket'] }
  });
  try {
    process.env.DELETE_TOKEN = randomBytes(24).toString('hex');
    const stop = await start({ uri: db.getUri('WeatherDB'), host: '127.0.0.1' });
    console.log('Clé de suppression pour cette session locale uniquement :', process.env.DELETE_TOKEN);
    onShutdown(async () => {
      await stop();
      await db.stop({ doCleanup: false });
    });
  } catch (err) {
    explainStartupError(err);
    await mongoose.disconnect();
    await db.stop({ doCleanup: false });
    process.exitCode = 1;
  }
}

run().catch(err => {
  console.error('MongoDB local indisponible :', err.message);
  console.error('Vérifie Internet et ferme toute autre session locale, ou utilise Atlas puis npm start.');
  process.exitCode = 1;
});
