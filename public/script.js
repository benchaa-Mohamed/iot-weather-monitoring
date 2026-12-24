'use strict';

const byId = id => document.getElementById(id);
const HOUR = 60 * 60 * 1000;
const PAGE_SIZE = 8;
const origins = { manual: 'Manuel', automatic: 'Auto', history: 'Importé' };
const format = options => new Intl.DateTimeFormat('fr-FR', { timeZone: 'Africa/Algiers', ...options });
const day = format({ day: '2-digit', month: '2-digit', year: 'numeric' });
const clock = format({ hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
const hour = format({ hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const number = (n, decimals = 1) => n.toLocaleString('fr-FR', {
  minimumFractionDigits: decimals, maximumFractionDigits: decimals
});
const value = (n, metric) => metric === 'temperature' ? number(n) + ' °C' : number(n, 0) + ' %';

let recent = [];
let selected = [];
let period = 'last24';
let metric = 'temperature';
let page = 1;
let chart;
let busy = false;
let toDelete;
let noticeTimer;

async function api(path, options = {}) {
  const res = await fetch('/api/readings' + path, {
    ...options, cache: 'no-store', signal: AbortSignal.timeout(30000)
  });
  if (res.status === 204) return;
  const data = await res.json().catch(() => undefined);
  if (!res.ok || data === undefined) {
    throw new Error(data?.error || 'Réponse du serveur indisponible.');
  }
  return data;
}

function notify(message, error = false) {
  clearTimeout(noticeTimer);
  const el = byId('notice');
  el.textContent = message;
  el.classList.toggle('error', error);
  el.hidden = !message;
  if (message && !error) noticeTimer = setTimeout(() => { el.hidden = true; }, 5000);
}

function connection(up) {
  const el = byId('connection');
  el.className = 'status ' + (up ? 'ok' : 'error');
  el.textContent = up ? 'En ligne' : 'Hors ligne';
}

function showCurrent(sample) {
  byId('temperature').textContent = sample ? number(sample.temperature) : '—';
  byId('humidity').textContent = sample ? number(sample.humidity, 0) : '—';
  const time = byId('timestamp');
  if (!sample) {
    time.removeAttribute('datetime');
    time.textContent = 'Aucun relevé';
    return;
  }
  const date = new Date(sample.timestamp);
  time.dateTime = sample.timestamp;
  time.textContent = day.format(date) === day.format(new Date())
    ? 'Aujourd’hui à ' + clock.format(date)
    : day.format(date) + ' à ' + clock.format(date);
}

// Le graphique et les statistiques portent toujours sur les 24 dernières heures.
// L'axe X est numérique pour conserver la durée réelle entre les clics.
function showChart() {
  const temp = metric === 'temperature';
  byId('showTemp').setAttribute('aria-pressed', temp);
  byId('showHumidity').setAttribute('aria-pressed', !temp);
  const points = recent.map(row => ({ x: Date.parse(row.timestamp), y: row[metric] })).reverse();
  const values = points.map(point => point.y);
  const mean = values.reduce((sum, v) => sum + v, 0) / values.length;
  byId('min').textContent = points.length ? value(Math.min(...values), metric) : '—';
  byId('mean').textContent = points.length ? number(mean) + (temp ? ' °C' : ' %') : '—';
  byId('max').textContent = points.length ? value(Math.max(...values), metric) : '—';

  chart?.destroy();
  const noChart = byId('noChart');
  const canvas = byId('trend');
  noChart.hidden = points.length > 0 && Boolean(window.Chart);
  canvas.hidden = !noChart.hidden;
  if (!noChart.hidden) {
    noChart.textContent = points.length ? 'Graphique indisponible. Consulte le tableau.'
      : 'Aucun relevé au cours des dernières 24 h.';
    return;
  }

  const color = temp ? '#eb7236' : '#1b88bd';
  const last = points.at(-1);
  const end = Math.max(Date.now(), last.x);
  const ctx = canvas.getContext('2d');
  const gradient = ctx.createLinearGradient(0, 0, 0, canvas.parentElement.clientHeight);
  gradient.addColorStop(0, color + '42');
  gradient.addColorStop(1, color + '02');
  const mobile = window.innerWidth < 610;
  Chart.defaults.font.family = '"DM Sans", system-ui, sans-serif';
  chart = new Chart(ctx, {
    type: 'line',
    data: { datasets: [{
      data: points, fill: true, backgroundColor: gradient, borderColor: color,
      clip: 6, borderWidth: 2.5, pointBackgroundColor: color, pointBorderColor: '#fff',
      pointBorderWidth: 1.4, pointHoverRadius: 5,
      pointRadius: p => p.dataIndex === points.length - 1 ? 4.5 : (points.length > 60 ? 0 : 2.7),
      cubicInterpolationMode: 'monotone',
      // Une longue coupure ne doit pas ressembler à une série continue.
      segment: { borderDash: s => s.p1.parsed.x - s.p0.parsed.x > 1.6 * HOUR ? [5, 6] : undefined }
    }] },
    options: {
      responsive: true, maintainAspectRatio: false, animation: false,
      interaction: { intersect: false, mode: 'nearest', axis: 'x' },
      layout: { padding: { right: 3 } },
      scales: {
        x: {
          type: 'linear', min: end - 24 * HOUR, max: end,
          grid: { display: false }, border: { display: false },
          ticks: {
            count: mobile ? 5 : 9, color: '#5d7385', maxRotation: 0, padding: 7,
            callback: x => hour.format(new Date(x))
          }
        },
        y: {
          grace: '7%', border: { display: false, dash: [4, 4] },
          grid: { color: '#e3e9ef', drawTicks: false },
          ticks: {
            maxTicksLimit: 6, padding: 9, color: '#5d7385', precision: temp ? 1 : 0,
            callback: y => y.toLocaleString('fr-FR', { maximumFractionDigits: 1 }) + (temp ? '°C' : '%')
          }
        }
      },
      plugins: {
        legend: { display: false },
        tooltip: {
          displayColors: false, backgroundColor: '#142f43', padding: 12,
          callbacks: {
            title: list => day.format(list[0].parsed.x) + ' · ' + clock.format(list[0].parsed.x),
            label: item => value(item.parsed.y, metric)
          }
        }
      }
    }
  });
}

function renderTable() {
  const n = selected.length;
  const pages = Math.max(1, Math.ceil(n / PAGE_SIZE));
  page = Math.max(1, Math.min(page, pages));
  const start = (page - 1) * PAGE_SIZE;
  byId('count').textContent = n;
  byId('lastDay').setAttribute('aria-pressed', period === 'last24');
  byId('all').setAttribute('aria-pressed', period === 'all');
  byId('empty').hidden = n > 0;
  byId('empty').textContent = 'Aucun relevé pour cette période.';
  byId('downloadCsv').disabled = !n;
  byId('pagination').hidden = pages === 1;
  byId('range').textContent = (start + 1) + ' – ' + Math.min(start + PAGE_SIZE, n) + ' sur ' + n;
  byId('page').textContent = page + ' / ' + pages;
  byId('prev').disabled = page === 1;
  byId('next').disabled = page === pages;

  const rows = byId('rows');
  rows.replaceChildren();
  for (const data of selected.slice(start, start + PAGE_SIZE)) {
    const date = new Date(data.timestamp);
    const tr = rows.insertRow();
    const time = document.createElement('time');
    time.dateTime = data.timestamp;
    time.textContent = clock.format(date);
    tr.insertCell().append(day.format(date), ' ', time);
    tr.insertCell().textContent = value(data.temperature, 'temperature');
    tr.insertCell().textContent = value(data.humidity, 'humidity');
    const label = document.createElement('span');
    label.textContent = origins[data.source] || 'Relevé';
    label.className = 'source ' + data.source;
    if (data.source === 'history') label.title = 'Heure passée importée depuis Open-Meteo';
    tr.insertCell().append(label);
    const remove = document.createElement('button');
    remove.className = 'remove';
    remove.type = 'button';
    remove.title = 'Supprimer le relevé du ' + day.format(date) + ' à ' + clock.format(date);
    remove.setAttribute('aria-label', remove.title);
    remove.innerHTML = '<svg class="icon" aria-hidden="true"><use href="#trash"/></svg>';
    remove.addEventListener('click', () => openDelete(data));
    tr.insertCell().append(remove);
  }
}

function errorText(error) {
  if (error.name === 'TimeoutError') return 'Délai dépassé. Actualise la page pour vérifier la collecte.';
  if (error.name === 'TypeError') return 'Connexion perdue. Vérifie le réseau et réessaie.';
  return error.message;
}

async function refresh({ collect = false, filter = period, resetPage = false } = {}) {
  if (busy) return;
  busy = true;
  for (const id of ['fetchNow', 'lastDay', 'all']) byId(id).disabled = true;
  byId('fetchNow').classList.toggle('busy', collect);
  byId('fetchNow').setAttribute('aria-busy', collect);
  let saved = false;
  try {
    if (collect) {
      await api('/fetch-now', { method: 'POST' });
      saved = true;
    }
    const [current, last24, all] = await Promise.all([
      api('/current'), api('/last24'), filter === 'all' ? api('') : null
    ]);
    connection(true);
    recent = last24;
    period = filter;
    selected = all || recent;
    if (collect || resetPage) page = 1;
    showCurrent(current);
    renderTable();
    showChart();
    if (saved) notify('Nouveau relevé enregistré dans MongoDB.');
    else if (byId('notice').classList.contains('error')) notify('');
  } catch (error) {
    if (!collect || saved || error.name === 'TypeError') connection(false);
    notify((saved ? 'Relevé enregistré, affichage à actualiser. ' : '') + errorText(error), true);
    if (!byId('empty').hidden) byId('empty').textContent = 'Pas de données à afficher.';
  } finally {
    busy = false;
    for (const id of ['fetchNow', 'lastDay', 'all']) byId(id).disabled = false;
    byId('fetchNow').classList.remove('busy');
    byId('fetchNow').setAttribute('aria-busy', 'false');
  }
}

function openDelete(data) {
  toDelete = data._id;
  const date = new Date(data.timestamp);
  byId('deleteDetails').textContent = day.format(date) + ' à ' + clock.format(date)
    + ' · ' + value(data.temperature, 'temperature') + ' · ' + value(data.humidity, 'humidity');
  byId('deleteError').textContent = '';
  byId('deleteDialog').showModal();
  byId('token').focus();
}

byId('cancel').onclick = () => byId('deleteDialog').close();
byId('deleteDialog').onclose = () => { byId('token').value = ''; };
byId('deleteForm').onsubmit = async event => {
  event.preventDefault();
  if (busy) {
    byId('deleteError').textContent = 'Actualisation en cours. Réessaie dans un instant.';
    return;
  }
  byId('confirmDelete').disabled = true;
  try {
    await api('/' + toDelete, {
      method: 'DELETE', headers: { Authorization: 'Bearer ' + byId('token').value.trim() }
    });
    byId('deleteDialog').close();
    notify('Relevé supprimé.');
    await refresh();
  } catch (error) {
    byId('deleteError').textContent = errorText(error);
  } finally {
    byId('confirmDelete').disabled = false;
  }
};

function exportCsv() {
  const lines = ['Date (Alger);Heure;Température (°C);Humidité (%);Origine'];
  for (const row of selected) {
    const d = new Date(row.timestamp);
    lines.push([day.format(d), clock.format(d), number(row.temperature), number(row.humidity, 0),
      origins[row.source] || 'Relevé'].join(';'));
  }
  const file = new Blob(['\uFEFF', lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(file);
  link.download = 'alger-' + (period === 'last24' ? '24h' : 'historique') + '.csv';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

byId('fetchNow').onclick = () => refresh({ collect: true });
byId('showTemp').onclick = () => { metric = 'temperature'; showChart(); };
byId('showHumidity').onclick = () => { metric = 'humidity'; showChart(); };
byId('lastDay').onclick = () => refresh({ filter: 'last24', resetPage: true });
byId('all').onclick = () => refresh({ filter: 'all', resetPage: true });
byId('prev').onclick = () => { page--; renderTable(); };
byId('next').onclick = () => { page++; renderTable(); };
byId('downloadCsv').onclick = exportCsv;
refresh();
// Actualiser la vue n'ajoute aucune mesure. C'est le serveur qui pilote la collecte.
setInterval(() => {
  if (!document.hidden && !byId('deleteDialog').open) refresh();
}, 60000);
