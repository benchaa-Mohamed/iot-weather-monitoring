const axios = require('axios');

// Station d'Alger, coordonnées de l'énoncé. Les deux valeurs sont prises à 2 m.
const endpoint = 'https://api.open-meteo.com/v1/forecast';
const location = { latitude: 36.75, longitude: 3.06 };
const fields = 'temperature_2m,relative_humidity_2m';
const HOUR = 60 * 60 * 1000;

function isValid(temperature, humidity) {
  return Number.isFinite(temperature) && Number.isFinite(humidity)
    && humidity >= 0 && humidity <= 100;
}



async function requestWeather(params) {
  try {
    const { data } = await axios.get(endpoint, {
      params: { ...location, ...params },
      timeout: 10000,
      maxRedirects: 0
    });
    return data;
  } catch (error) {
    if (error.response?.status === 429) {
      throw new WeatherError(
        'Limite quotidienne Open-Meteo dépassée. Les derniers relevés restent disponibles.'
      );
    }

    throw new WeatherError(
      'Open-Meteo est temporairement indisponible. Réessaie plus tard.'
    );
  }
}



class WeatherError extends Error {}

async function fetchWeather() {
  const data = await requestWeather({ current: fields });
  const { temperature_2m: temperature, relative_humidity_2m: humidity } = data?.current || {};
  if (!isValid(temperature, humidity)) {
    throw new WeatherError('Réponse météo incomplète. Aucun relevé enregistré.');
  }
  // L'heure du clic distingue deux collectes de la même valeur météo.
  return { temperature, humidity, timestamp: new Date() };
}

// Au premier démarrage seulement, on peut compléter le graphique avec les
// heures passées publiées par Open-Meteo. On exclut le créneau actuel et le futur.
async function fetchHistory() {
  const data = await requestWeather({
    hourly: fields, past_hours: 24, forecast_hours: 1, timeformat: 'unixtime'
  });
  const h = data?.hourly;
  if (!Array.isArray(h?.time)) throw new WeatherError('Historique indisponible.');
  const now = Date.now();
  const startOfHour = Math.floor(now / HOUR) * HOUR;
  const records = [];
  for (const [i, seconds] of h.time.entries()) {
    const temperature = h.temperature_2m?.[i];
    const humidity = h.relative_humidity_2m?.[i];
    const ms = seconds * 1000;
    if (Number.isFinite(seconds) && ms >= now - 24 * HOUR && ms < startOfHour
        && isValid(temperature, humidity)) {
      records.push({ temperature, humidity, timestamp: new Date(ms) });
    }
  }
  return records;
}

module.exports = { fetchWeather, fetchHistory, WeatherError, HOUR };
