const Reading = require('../models/Reading');
const { fetchWeather, fetchHistory, HOUR } = require('./fetchWeather');

async function fetchAndStore() {
  const current = await fetchWeather();
  return Reading.create({ ...current, source: 'manual' });
}

// Au plus une collecte automatique par heure civile, même après un redéploiement
// ou si le minuteur et le planificateur externe se déclenchent ensemble.
async function collectHourly() {
  const slot = Math.floor(Date.now() / HOUR);
  if (await Reading.exists({ slot })) return false;
  const sample = await fetchWeather();
  try {
    await Reading.create({
      ...sample, source: 'automatic', slot: Math.floor(sample.timestamp.getTime() / HOUR)
    });
    return true;
  } catch (err) {
    if (err.code === 11000) return false; // Un autre processus a déjà écrit ce créneau.
    throw err;
  }
}

async function importPreviousHours() {
  if (process.env.IMPORT_HISTORY === 'false' || await Reading.exists({})) return;
  const samples = await fetchHistory();
  for (const sample of samples) {
    const slot = Math.floor(sample.timestamp.getTime() / HOUR);
    await Reading.updateOne({ slot }, {
      $setOnInsert: { ...sample, source: 'history', slot }
    }, { upsert: true, runValidators: true });
  }
  console.log('Heures passées importées depuis Open-Meteo :', samples.length);
}

module.exports = { fetchAndStore, collectHourly, importPreviousHours };
