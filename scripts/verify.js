// Vérification de bout en bout. Un vrai relevé manuel est ajouté, sans suppression.
const assert = require('node:assert/strict');

async function main() {
  const target = new URL(process.argv[2] || 'http://localhost:3000');
  if (!['localhost', '127.0.0.1'].includes(target.hostname)) {
    assert.equal(target.protocol, 'https:', 'Utilise une URL publique HTTPS.');
    assert(target.hostname.includes('benchaa'), 'Le nom BENCHAA manque dans le domaine.');
  }
  assert(!target.username && !target.password, 'URL sans identifiants requise.');
  assert(target.pathname === '/' && !target.search && !target.hash, 'Donne l’adresse de la page d’accueil.');
  const origin = target.origin;
  async function call(route, method = 'GET') {
    const res = await fetch(origin + route, { method, signal: AbortSignal.timeout(120000) });
    if (!res.ok) throw new Error(route + ' — erreur HTTP ' + res.status);
    return route === '/' ? res.text() : res.json();
  }

  console.log('Vérification de ' + origin);
  assert.match(await call('/'), /Fetch Now/, 'Le tableau de bord ne s’ouvre pas directement.');
  assert.equal((await call('/api/health')).ok, true);
  console.log('OK  Page et connexion MongoDB');
  const sample = await call('/api/readings/fetch-now', 'POST');
  assert(sample._id && sample.source === 'manual' && Number.isFinite(sample.temperature));
  assert(Number.isFinite(sample.humidity) && sample.humidity >= 0 && sample.humidity <= 100);
  console.log('OK  Fetch Now :', sample.temperature, '°C /', sample.humidity, '% à', sample.timestamp);
  const [current, day, all] = await Promise.all(
    ['/current', '/last24', ''].map(path => call('/api/readings' + path))
  );
  assert(current && Date.parse(current.timestamp) >= Date.parse(sample.timestamp));
  for (const rows of [day, all]) {
    assert(rows.some(row => row._id === sample._id), 'Relevé absent dans une des listes.');
  }
  console.log('OK  Relevé retrouvé :', day.length, 'sur 24 h et', all.length, 'au total.');
  console.log('Contrôle API réussi. Teste aussi le bouton dans un navigateur en navigation privée.');
}

main().catch(err => {
  console.error('ÉCHEC —', err.message, err.cause?.code || '');
  process.exitCode = 1;
});
