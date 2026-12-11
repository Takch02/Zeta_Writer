// Discover names in the current chat. A quotation is read on demand, never sent to storage.
(() => {
  function recentLines(names, doc = document) {
    const linesByName = new Map();
    const wanted = new Set(names);
    if (!wanted.size) return linesByName;
    for (const { name, body } of ZW.speakerRows(doc).reverse()) {
      if (!wanted.has(name)) continue;
      const lines = body?.innerText
        ?.split(/\n+/)
        .map((s) => s.trim())
        .filter(Boolean);
      if (!lines || lines[0] !== name) continue;
      const quote = lines.slice(1).join(' ');
      if (!quote) continue;
      linesByName.set(name, quote);
      wanted.delete(name);
      if (!wanted.size) break;
    }
    return linesByName;
  }

  function watchRoster(options, changed) {
    const seen = new Set(options.seen || []);
    const fresh = new Set();
    let initialized = false;
    let timer;
    function scan() {
      clearTimeout(timer);
      timer = null;
      const added = [];
      const known = new Set(options.cards.map((c) => c.name));
      for (const name of ZW.speakers()) {
        if (name === options.player?.name && !known.has(name)) continue;
        if (seen.has(name) || seen.size >= 200) continue;
        seen.add(name);
        added.push(name);
        if (initialized && !known.has(name)) fresh.add(name);
      }
      initialized = true;
      if (!added.length) return;
      options.remember?.(added);
      changed();
    }
    const observer = new MutationObserver(() => {
      if (!timer) timer = setTimeout(scan, 100);
    });
    observer.observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
      characterData: true,
      attributeFilter: ['alt', 'data-speaker-name', 'data-character-name', 'data-role', 'data-testid'],
    });
    return {
      scan,
      isNew: (name) => fresh.has(name),
      hasNew: () => fresh.size > 0,
      read: (name) => fresh.delete(name),
      merge(names) {
        for (const name of names || []) seen.add(name);
        for (const card of options.cards) fresh.delete(card.name);
      },
      cards() {
        return ZW.combine(options.cards, seen);
      },
      stop() {
        clearTimeout(timer);
        observer.disconnect?.();
      },
    };
  }

  function detail(card, quotes) {
    if (card.text) return card;
    const quote = (quotes || recentLines([card.name])).get(card.name);
    if (quote) return { ...card, source: '최근 대사', text: '“' + quote + '”' };
    return { ...card, source: '자동 등록', text: '아직 연결된 공개 소개가 없어요.' };
  }
  Object.assign(ZW, { watchRoster, recentLines, detail });
})();
