const $ = (id) => document.getElementById(id);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const say = (text) => ($('status').textContent = text);
let stopped = false;
let jobTab = null; // a job stays on the tab it started from

async function pinterestTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  // Without the "tabs" permission, the URL is readable only for sites in host_permissions.
  if (!/^https:\/\/([\w-]+\.)?pinterest\.(com|it)\//.test(tab?.url || '')) throw new Error('Open a Pinterest page.');
  return tab.id;
}

async function send(action, extra = {}, tabId = null) {
  const id = tabId ?? jobTab ?? (await pinterestTab());
  let res;
  try {
    res = await chrome.tabs.sendMessage(id, { action, ...extra });
  } catch {
    await chrome.scripting.executeScript({ target: { tabId: id }, files: ['content.js'] });
    res = await chrome.tabs.sendMessage(id, { action, ...extra });
  }
  if (!res?.ok) throw new Error(res?.error || 'The page is not responding.');
  return res;
}

async function job(run) {
  stopped = false;
  document.querySelectorAll('.job').forEach((b) => (b.disabled = true));
  $('stop').hidden = false;
  try {
    jobTab = await pinterestTab();
    await run();
  } catch (err) {
    say(`Error: ${err.message}`);
  } finally {
    jobTab = null;
    $('stop').hidden = true;
    document.querySelectorAll('.job').forEach((b) => (b.disabled = false));
  }
}

// Scrolls the page and passes each new pin to onPin. Stops if onPin returns false.
async function scan(onPin) {
  await send('TOP');
  await sleep(1200);
  const seen = new Set();
  for (let idle = 0; idle < 6 && !stopped; ) {
    const { pins } = await send('STEP');
    const fresh = pins.filter((p) => !seen.has(p.id));
    idle = fresh.length ? 0 : idle + 1;
    for (const pin of fresh) {
      seen.add(pin.id);
      if (stopped || (await onPin(pin)) === false) return;
    }
    await sleep(1000);
  }
}

const sized = (src, size) => src.replace(/(i\.pinimg\.com\/)[^/]+\//, `$1${size}/`);

async function bestImage(src) {
  const original = sized(src, 'originals');
  for (const url of [original, original.replace(/\.jpg$/, '.png'), original.replace(/\.jpg$/, '.gif')]) {
    if ((await fetch(url, { method: 'HEAD' })).ok) return url;
  }
  return sized(src, '736x');
}

const cleanName = (s) => s.replace(/[\\/:*?"<>|~\x00-\x1f]/g, '-').replace(/^[.\s]+|[.\s]+$/g, '').slice(0, 60);
const getHistory = async () => (await chrome.storage.local.get('history')).history || [];
const saveHistory = (set) => chrome.storage.local.set({ history: [...set] });

async function saveBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  await chrome.downloads.download({ url, filename, conflictAction: 'uniquify' });
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

// ---- Download ----
$('download').addEventListener('click', () => job(async () => {
  const folder = cleanName($('folder').value) || 'Pinterest';
  const limit = Number($('limit').value);
  const history = new Set(await getHistory());
  let done = 0;
  let failed = 0;
  await chrome.storage.local.set({ folder, limit: $('limit').value });
  const full = () => limit && done >= limit;

  // On a board's main page: its own pins first, then each section.
  await send('TOP');
  await sleep(1200);
  const board = await send('BOARD_INFO');
  const isBoard = new URL(board.url).pathname.split('/').filter(Boolean).length === 2;
  const pages = isBoard ? [{ url: board.url }, ...board.sections] : [{ url: board.url }];

  let dir = folder; // changes for each section
  const onPin = async (pin) => {
    if (history.has(pin.id)) return;
    try {
      const url = await bestImage(pin.src);
      const ext = url.match(/\.(jpe?g|png|gif|webp)$/i)?.[1] || 'jpg';
      await chrome.downloads.download({ url, filename: `${dir}/${pin.id}.${ext}`, conflictAction: 'uniquify' });
      history.add(pin.id);
      await saveHistory(history);
      say(`Downloaded: ${++done}`);
    } catch (err) {
      failed++;
      console.error(pin.id, err);
    }
    return !full();
  };

  for (const page of pages) {
    if (stopped || full()) break;
    if ((await chrome.tabs.get(jobTab)).url.split('?')[0] !== page.url) await openPage(page.url);
    dir = page.name ? `${folder}/${cleanName(page.name).trim() || 'section'}` : folder;
    await scan(onPin);
  }
  say(`Finished. Downloaded: ${done}. Failed: ${failed}.`);
}));

// ---- PDF ----
async function openPage(url) {
  await chrome.tabs.update(jobTab, { url });
  for (let i = 0; i < 40; i++) {
    await sleep(500);
    if ((await chrome.tabs.get(jobTab)).status === 'complete') break;
  }
  await sleep(2500);
}

$('pdf').addEventListener('click', () => job(async () => {
  await send('TOP'); // section tiles are at the top
  await sleep(1200);
  const board = await send('BOARD_INFO');
  if (new URL(board.url).pathname.split('/').filter(Boolean).length !== 2) {
    throw new Error('Open a board\'s main page.');
  }
  const groups = [{ name: '', url: board.url }, ...board.sections];
  const pages = [await titlePage(board.name)];
  const used = new Set();
  let images = 0;

  // Sections first, so their pins don't end up in the main group too.
  const collected = [];
  for (const group of [...groups.slice(1), groups[0]]) {
    if (stopped) break;
    if ((await chrome.tabs.get(jobTab)).url.split('?')[0] !== group.url) await openPage(group.url);
    const pins = [];
    await scan((pin) => {
      if (used.has(pin.id)) return;
      used.add(pin.id);
      pins.push(pin);
      say(`${group.name || 'Board'}: ${pins.length} pins`);
    });
    collected.push({ ...group, pins });
  }

  for (const group of [...collected.slice(-1), ...collected.slice(0, -1)]) {
    if (!group.pins.length) continue;
    if (group.name) pages.push(await titlePage(group.name));
    for (const pin of group.pins) {
      try {
        const res = await fetch(sized(pin.src, '736x'));
        if (!res.ok) throw new Error(res.status);
        pages.push(await imagePage(await res.blob()));
        say(`Building pages: ${++images} of ${used.size}`);
      } catch (err) {
        console.error(pin.id, err);
      }
    }
  }
  if (!images) throw new Error('No images collected.');
  await saveBlob(buildPdf(pages), `${cleanName(board.name) || 'board'}.pdf`);
  say(`PDF created: ${images} images from ${used.size} pins${stopped ? ' (scan stopped)' : ''}.`);
}));

// ---- Selection and saving ----
function fill(select, items, placeholder) {
  select.replaceChildren(new Option(placeholder, ''), ...items.map((i) => new Option(i.name, i.id)));
}

async function refreshSelection() {
  try {
    const { ids, selecting } = await send('SELECTED');
    $('count').textContent = `${ids.length} pins selected`;
    $('selectMode').checked = selecting;
  } catch {
    $('count').textContent = '0 pins selected';
  }
}

chrome.runtime.onMessage.addListener((msg) => {
  if (msg.action === 'SELECTION') $('count').textContent = `${msg.count} pins selected`;
});
chrome.tabs.onActivated.addListener(refreshSelection);

$('selectMode').addEventListener('change', (e) =>
  send('SELECT_MODE', { on: e.target.checked }).catch((err) => { e.target.checked = false; say(err.message); }));

$('clear').addEventListener('click', () => send('CLEAR').then(refreshSelection).catch((e) => say(e.message)));

$('loadBoards').addEventListener('click', () => job(async () => {
  say('Loading boards...');
  const { boards } = await send('BOARDS');
  fill($('board'), boards, 'Choose a board');
  fill($('section'), [], 'No section');
  say(`${boards.length} boards.`);
}));
$('loadBoards').classList.add('job');

$('board').addEventListener('change', async () => {
  fill($('section'), [], 'No section');
  const boardId = $('board').value;
  if (!boardId) return;
  try {
    const { sections } = await send('SECTIONS', { boardId });
    if ($('board').value === boardId) fill($('section'), sections, 'No section');
  } catch (err) {
    say(`Error: ${err.message}`);
  }
});

$('save').addEventListener('click', () => job(async () => {
  const boardId = $('board').value;
  if (!boardId) throw new Error('Choose a board.');
  const { ids } = await send('SELECTED');
  if (!ids.length) throw new Error('No pins selected.');
  await send('SELECT_MODE', { on: false });
  $('selectMode').checked = false;
  let done = 0;
  const errors = [];
  for (const pinId of ids) {
    if (stopped) break;
    try {
      await send('REPIN', { pinId, boardId, sectionId: $('section').value || null });
      done++;
    } catch (err) {
      errors.push(err.message);
      if (errors.length >= 3 && !done) break;
    }
    say(`Saved ${done} of ${ids.length}`);
    await sleep(1500);
  }
  if (done === ids.length) await send('CLEAR');
  await refreshSelection();
  say(`Saved ${done} of ${ids.length}.${errors.length ? `\nError: ${errors[0]}` : ''}`);
}));

// ---- History ----
$('export').addEventListener('click', async () => {
  const rows = (await getHistory()).map((id) => `${id},https://www.pinterest.com/pin/${id}/`);
  await saveBlob(new Blob([['id,url', ...rows].join('\n')], { type: 'text/csv' }), 'pinterest-history.csv');
});

$('import').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  const ids = (await file.text()).split(/[\n,\[\]]/).map((s) => s.trim().replace(/^"|"$/g, '')).filter((s) => /^\d{6,}$/.test(s));
  await saveHistory(new Set([...(await getHistory()), ...ids]));
  e.target.value = '';
  say(`Imported ${ids.length} IDs.`);
});

$('reset').addEventListener('click', async () => {
  await saveHistory(new Set());
  say('History cleared.');
});

$('stop').addEventListener('click', () => { stopped = true; say('Stopping...'); });

fill($('board'), [], 'Load your boards first');
fill($('section'), [], 'No section');
chrome.storage.local.get(['folder', 'limit']).then(({ folder, limit }) => {
  if (folder) $('folder').value = folder;
  if (limit) $('limit').value = limit;
});
refreshSelection();
