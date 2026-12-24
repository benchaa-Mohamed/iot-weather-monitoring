// MongoDB temporaire et isolé. Les valeurs météo de ce fichier sont uniquement
// des données de test. Ni .env, ni Atlas, ni la base locale ne sont utilisés.
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { randomBytes } = require('node:crypto');
const axios = require('axios');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server-core');
const { createApp, scheduleHourly } = require('../server');
const { importPreviousHours } = require('../utils/collector');
const Reading = require('../models/Reading');
const { HOUR } = require('../utils/fetchWeather');

let db, server, base;
const key = randomBytes(24).toString('hex');
const fakeResponse = { data: { current: { temperature_2m: 18.5, relative_humidity_2m: 65 } } };
const req = (path, method = 'GET', token) => fetch(base + path, {
  method, headers: token ? { Authorization: 'Bearer ' + token } : {}
});

before(async () => {
  process.env.DELETE_TOKEN = key;
  process.env.IMPORT_HISTORY = 'true';
  db = await MongoMemoryServer.create({
    binary: { version: '7.0.28' },
    instance: { args: process.platform === 'win32' ? [] : ['--nounixsocket'] }
  });
  await mongoose.connect(db.getUri('WeatherTest'));
  await Reading.init();
  server = createApp().listen(0, '127.0.0.1');
  await once(server, 'listening');
  base = 'http://127.0.0.1:' + server.address().port;
});
beforeEach(async () => { await Reading.deleteMany({}); });
after(async () => {
  if (server) await new Promise(resolve => server.close(resolve));
  await mongoose.disconnect();
  if (db) await db.stop();
});

test('Accueil, ressources locales, santé et base vide', async () => {
  assert.match(await (await req('/')).text(), /Fetch Now/);
  for (const url of ['/style.css','/script.js','/vendor/chart.js','/vendor/dm-sans.woff2','/alger.svg']) {
    const response = await req(url);
    assert.equal(response.status, 200);
    await response.arrayBuffer();
  }
  assert.equal((await req('/.env')).status, 404);
  assert.equal((await req('/api/health')).status, 200);
  assert.equal(await (await req('/api/readings/current')).json(), null);
  assert.deepEqual(await (await req('/api/readings/last24')).json(), []);
});

test('Fetch Now enregistre deux documents distincts même si les valeurs sont identiques', async t => {
  t.mock.method(axios, 'get', async () => fakeResponse);
  const first = await req('/api/readings/fetch-now', 'POST');
  assert.equal(first.status, 201);
  const a = await first.json();
  const b = await (await req('/api/readings/fetch-now', 'POST')).json();
  assert.notEqual(a._id, b._id);
  assert.equal(a.humidity, 65);
  assert.equal(a.temperature, 18.5);
  assert.equal(b.source, 'manual');
  assert.equal((await (await req('/api/readings/current')).json())._id, b._id);
  assert.equal(await Reading.countDocuments(), 2);
});

test('Les dernières 24 heures excluent les relevés anciens. Tout garde les deux.', async () => {
  const baseRow = { temperature: 12, humidity: 60, source: 'manual' };
  for (const hours of [27, 23]) {
    await Reading.create({ ...baseRow, timestamp: new Date(Date.now() - hours * HOUR) });
  }
  const full = await (await req('/api/readings')).json();
  const recent = await (await req('/api/readings/last24')).json();
  assert.equal(full.length, 2);
  assert.equal(recent.length, 1);
  assert.equal(full[0]._id, recent[0]._id);
  assert(Date.parse(full[0].timestamp) > Date.parse(full[1].timestamp));
});

test('Suppression réservée au responsable, ID invalide et relevé absent', async () => {
  const doc = await Reading.create({ temperature: 2, humidity: 36, timestamp: new Date(), source: 'manual' });
  const path = '/api/readings/' + doc.id;
  assert.equal((await req(path, 'DELETE')).status, 401);
  assert.equal((await req('/api/readings/abc', 'DELETE', key)).status, 400);
  assert.equal((await req(path, 'DELETE', key)).status, 204);
  assert.equal((await req(path, 'DELETE', key)).status, 404);
});

test('Collectes automatiques simultanées sans doublon', async t => {
  t.mock.method(axios, 'get', async () => fakeResponse);
  const results = await Promise.all([1,2,3].map(async () =>
    (await req('/api/readings/hourly', 'POST')).json()
  ));
  assert.equal(results.filter(r => r.created).length, 1);
  assert.equal(await Reading.countDocuments({ source: 'automatic' }), 1);
});

test('Données invalides ou panne météo : HTTP 502 sans insertion', async t => {
  const get = t.mock.method(axios, 'get', async () => ({ data: {
    current: { temperature_2m: null, relative_humidity_2m: 125 }
  }}));
  assert.equal((await req('/api/readings/fetch-now', 'POST')).status, 502);
  get.mock.mockImplementation(async () => { throw new Error('Panne simulée'); });
  assert.equal((await req('/api/readings/fetch-now', 'POST')).status, 502);
  assert.equal(await Reading.countDocuments(), 0);
});

test('Import initial limité aux heures passées et effectué une seule fois', async t => {
  const now = Math.floor(Date.now() / HOUR) * HOUR;
  const get = t.mock.method(axios, 'get', async () => ({ data: { hourly: {
    time: [-25, -2, -1, 0, 1].map(i => (now + i * HOUR) / 1000),
    temperature_2m: [12, 14, null, 16, 0], relative_humidity_2m: [50, 70, 15, 66, 90]
  }}}));
  await importPreviousHours();
  await importPreviousHours();
  assert.equal(get.mock.callCount(), 1);
  assert.equal(await Reading.countDocuments({ source: 'history' }), 1);
  assert.equal((await Reading.findOne()).temperature, 14);
});

test('Minuteur de 3 600 000 ms contrôlé avec une horloge accélérée', t => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  let calls = 0;
  const timer = scheduleHourly(() => { calls++; });
  t.mock.timers.tick(3599999);
  assert.equal(calls, 0);
  t.mock.timers.tick(1);
  assert.equal(calls, 1);
  t.mock.timers.tick(3600000);
  assert.equal(calls, 2);
  clearInterval(timer);
});
