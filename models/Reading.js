const mongoose = require('mongoose');

// Un document = un relevé. L'heure est stockée en UTC dans MongoDB.
const readingSchema = new mongoose.Schema({
  temperature: { type: Number, required: true, validate: Number.isFinite },
  humidity: { type: Number, required: true, min: 0, max: 100 },
  timestamp: { type: Date, required: true, index: true },
  source: { type: String, enum: ['manual', 'automatic', 'history'], required: true },
  // Les clics manuels n'ont pas de créneau et restent tous enregistrés.
  slot: { type: Number, unique: true, sparse: true, select: false }
}, { versionKey: false, collection: 'readings', bufferCommands: false });

module.exports = mongoose.model('Reading', readingSchema);
