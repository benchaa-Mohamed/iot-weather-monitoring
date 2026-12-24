const express = require('express');
const mongoose = require('mongoose');
const { timingSafeEqual } = require('node:crypto');
const { rateLimit } = require('express-rate-limit');
const Reading = require('../models/Reading');
const { fetchAndStore, collectHourly } = require('../utils/collector');
const { HOUR } = require('../utils/fetchWeather');

const router = express.Router();
const newestFirst = { timestamp: -1, _id: -1 };
const limitWrites = rateLimit({
  windowMs: 60000, limit: 20, standardHeaders: true, legacyHeaders: false,
  message: { error: 'Trop de demandes. Réessaie dans une minute.' }
});

// Express 5 transmet les erreurs des fonctions async au gestionnaire de server.js.
router.post('/readings/fetch-now', limitWrites, async (_req, res) => {
  const reading = await fetchAndStore();
  res.status(201).json(reading);
});

router.get('/readings/current', async (_req, res) => {
  const current = await Reading.findOne().sort(newestFirst).lean();
  res.json(current); // null si la base est vide
});

router.get('/readings/last24', async (_req, res) => {
  const now = Date.now();
  const timestamp = { $gte: new Date(now - 24 * HOUR), $lte: new Date(now) };
  res.json(await Reading.find({ timestamp }).sort(newestFirst).lean());
});

router.get('/readings', async (_req, res) => {
  res.json(await Reading.find().sort(newestFirst).lean());
});

// Seule la suppression nécessite une clé. Aucun secret n'est livré au navigateur.
router.delete('/readings/:id', limitWrites, async (req, res) => {
  const key = process.env.DELETE_TOKEN;
  if (!key) return res.status(403).json({ error: 'Suppression désactivée sur ce serveur.' });
  const provided = Buffer.from(req.get('Authorization') || '');
  const expected = Buffer.from('Bearer ' + key);
  if (provided.length !== expected.length || !timingSafeEqual(provided, expected)) {
    return res.status(401).json({ error: 'Clé de suppression incorrecte.' });
  }
  if (!mongoose.isObjectIdOrHexString(req.params.id)) {
    return res.status(400).json({ error: 'Identifiant invalide.' });
  }
  const removed = await Reading.findByIdAndDelete(req.params.id);
  if (!removed) return res.status(404).json({ error: 'Relevé introuvable.' });
  res.status(204).end();
});

// Relais facultatif pour les hébergements qui se mettent en veille.
router.post('/readings/hourly', limitWrites, async (_req, res) => {
  const created = await collectHourly();
  res.json({ ok: true, created });
});

module.exports = router;
