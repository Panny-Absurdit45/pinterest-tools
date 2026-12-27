(() => {
  if (window.__pinterestTools) return;
  window.__pinterestTools = true;

  const PIN = 'a[href*="/pin/"]';
  // Heading that separates board pins from suggestions (matches Italian and English pages).
  const SUGGESTED = /^(altre idee|più idee|more ideas|more like this|altri contenuti simili|esplora altro)/i;
  const selected = new Map();
  let selecting = false;

  function pinFrom(a) {
    const id = a.getAttribute('href')?.match(/\/pin\/(\d+)/)?.[1];
    const img = a.querySelector('img') || a.closest('[data-test-id="pin"]')?.querySelector('img');
    const src = img?.currentSrc || img?.src || '';
    return id && src.startsWith('https://i.pinimg.com/') ? { id, src } : null;
  }

  function visiblePins() {
    const onBoard = location.pathname.split('/').filter(Boolean).length >= 2 && !location.pathname.startsWith('/pin/');
    const cut = onBoard && [...document.querySelectorAll('h1, h2, h3')].find((h) => SUGGESTED.test(h.textContent.trim()));
    const pins = new Map();
    for (const a of document.querySelectorAll(PIN)) {
      if (cut && cut.compareDocumentPosition(a) & Node.DOCUMENT_POSITION_FOLLOWING) continue;
      const pin = pinFrom(a);
      if (pin) pins.set(pin.id, pin);
    }
    return [...pins.values()];
  }

  function sections() {
    const board = location.pathname.split('/').filter(Boolean).slice(0, 2);
    const found = new Map();
    for (const a of document.querySelectorAll('a[href]')) {
      const url = new URL(a.href, location.origin);
      const parts = url.pathname.split('/').filter(Boolean);
      if (url.origin !== location.origin || parts.length !== 3) continue;
      if (parts[0] !== board[0] || parts[1] !== board[1] || /^(_|more-ideas|more_ideas)/.test(parts[2])) continue;
      let name = parts[2];
      try { name = decodeURIComponent(name); } catch { /* keep the slug as is */ }
      found.set(url.href, { url: url.href, name: name.replace(/-/g, ' ') });
    }
    return [...found.values()];
  }

  // ---- Selection ----
  const style = document.createElement('style');
  // Neon green cover (50% opacity) with a thick solid border, exactly as big as the pin.
  style.textContent =
    '.pt-selected{position:relative !important} ' +
    '.pt-selected::after{content:"";position:absolute;inset:0;box-sizing:border-box;border:8px solid #39ff14;' +
    'border-radius:16px;background:rgba(57,255,20,.5);pointer-events:none;z-index:100}';
  document.documentElement.append(style);

  function paint() {
    for (const a of document.querySelectorAll(PIN)) {
      const id = a.getAttribute('href')?.match(/\/pin\/(\d+)/)?.[1];
      (a.closest('[data-test-id="pin"]') || a).classList.toggle('pt-selected', selected.has(id));
    }
  }

  let paintQueued = false;
  new MutationObserver(() => {
    if (!selected.size || paintQueued) return;
    paintQueued = true;
    setTimeout(() => { paintQueued = false; paint(); }, 200);
  }).observe(document.body, { childList: true, subtree: true });

  document.addEventListener('click', (e) => {
    if (!selecting) return;
    const a = e.target.closest(PIN) || e.target.closest('[data-test-id="pin"]')?.querySelector(PIN);
    const pin = a && pinFrom(a);
    if (!pin) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    selected.has(pin.id) ? selected.delete(pin.id) : selected.set(pin.id, pin);
    paint();
    chrome.runtime.sendMessage({ action: 'SELECTION', count: selected.size }).catch(() => {});
  }, true);

  // ---- Internal Pinterest APIs (undocumented: they may change) ----
  async function api(resource, verb, options) {
    const data = JSON.stringify({ options, context: {} });
    const headers = {
      Accept: 'application/json',
      'X-Requested-With': 'XMLHttpRequest',
      'X-CSRFToken': document.cookie.match(/csrftoken=([^;]+)/)?.[1] || '',
      'X-Pinterest-PWS-Handler': 'www/[username].js'
    };
    const params = new URLSearchParams({ source_url: location.pathname, data });
    const res = verb === 'get'
      ? await fetch(`/resource/${resource}/get/?${params}`, { headers })
      : await fetch(`/resource/${resource}/create/`, { method: 'POST', headers, body: params });
    const json = await res.json().catch(() => null);
    const out = json?.resource_response;
    if (!res.ok || !out || out.error) throw new Error(out?.error?.message || `Pinterest replied ${res.status}`);
    return out;
  }

  async function paged(resource, options) {
    const all = [];
    let bookmark;
    for (let i = 0; i < 20; i++) {
      const out = await api(resource, 'get', bookmark ? { ...options, bookmarks: [bookmark] } : options);
      all.push(...(Array.isArray(out.data) ? out.data : out.data?.all_boards || []));
      bookmark = out.bookmark;
      if (!bookmark || bookmark === '-end-') break;
    }
    return all;
  }

  async function boards() {
    const settings = await api('UserSettingsResource', 'get', {});
    const username = settings.data?.username;
    if (!username) throw new Error('Log in to Pinterest and reload the page.');
    const list = await paged('BoardsResource', { username, page_size: 100, privacy_filter: 'all', sort: 'alphabetical' });
    return list.filter((b) => b.id && b.name).map((b) => ({ id: b.id, name: b.name }));
  }

  const handlers = {
    PING: () => ({}),
    TOP: () => window.scrollTo(0, 0),
    // Returns the visible pins, then scrolls down one screen.
    STEP: () => {
      const pins = visiblePins();
      window.scrollBy(0, window.innerHeight * 0.8);
      return { pins };
    },
    BOARD_INFO: () => ({
      name: (document.querySelector('h1')?.textContent || document.title.split('|')[0]).trim(),
      url: location.origin + location.pathname,
      sections: sections()
    }),
    SELECT_MODE: ({ on }) => { selecting = on; },
    CLEAR: () => { selected.clear(); paint(); },
    SELECTED: () => ({ ids: [...selected.keys()], selecting }),
    BOARDS: async () => ({ boards: await boards() }),
    SECTIONS: async ({ boardId }) => ({
      sections: (await paged('BoardSectionsResource', { board_id: boardId })).map((s) => ({ id: s.id, name: s.title }))
    }),
    REPIN: async ({ pinId, boardId, sectionId }) => {
      await api('RepinResource', 'create', { pin_id: pinId, board_id: boardId, ...(sectionId && { section: sectionId }) });
    }
  };

  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    const handler = handlers[msg.action];
    if (!handler) return;
    Promise.resolve()
      .then(() => handler(msg))
      .then((out) => sendResponse({ ok: true, ...out }))
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  });
})();
