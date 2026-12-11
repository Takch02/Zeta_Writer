// Runs only in the outer Zeta page. Never request an unseen profile.
(() => {
  const trim = (s) => (s || '').replace(/\s+/g, ' ').trim();
  // Keep style flags on the line that produced them, even with duplicate text.
  function formattedLines(bio) {
    const lines = [];
    let line = {text:'', bold:true, list:true};
    function flush() {
      lines.push(line);
      line = {text:'', bold:true, list:true};
    }
    function visit(node, bold = false, list = false) {
      if (node.nodeType === 3) {
        const chunks = (node.textContent || '').split(/\r?\n/);
        chunks.forEach((part,i) => {
          if (i) flush();
          line.text += part;
          if (part.trim()) {
            line.bold &&= bold;
            line.list &&= list;
          }
        });
        return;
      }
      if (node.nodeType !== 1 || node.hidden) return;
      const css = node.ownerDocument?.defaultView?.getComputedStyle(node);
      if (css?.display === 'none' || css?.visibility === 'hidden') return;
      const tag = node.tagName;
      if (tag === 'BR') return flush();
      if (/^(SCRIPT|STYLE|TEMPLATE)$/.test(tag)) return;
      const block = /^(P|DIV|LI|UL|OL|H[1-6]|SECTION|BLOCKQUOTE|PRE)$/.test(tag);
      if (block && line.text) flush();
      const strong = bold || /^(H[1-6]|B|STRONG)$/.test(tag) || node.getAttribute?.('role') === 'heading';
      for (const child of node.childNodes) visit(child, strong, list || tag === 'LI');
      if (block && line.text) flush();
    }
    if (bio) visit(bio);
    if (line.text) flush();
    const visible = lines.filter(row => !row.text.trim() || ZW.publicIntro(row.text));
    const start = visible.findIndex(row => row.text.trim());
    const kept = start < 0 ? [] : visible.slice(start);
    const headings = [], list = [];
    kept.forEach((row,i) => {
      if (!row.text.trim()) return;
      if (row.bold) headings.push(i);
      if (row.list) list.push(i);
    });
    return {text:kept.map(row=>row.text).join('\n').trim(),headings,list};
  }
  function readProfile(doc) {
    const title = trim(doc.querySelector('header h3, nav h3, [role=banner] h3')?.textContent);
    const heading = [...doc.querySelectorAll('main h3')].find((h) => trim(h.textContent) === '캐릭터');
    if (!heading || !title) return;
    const cards = [];
    for (const row of heading.parentElement.children) {
      const avatar = row.querySelector('img[alt^="Profile image of "]');
      if (!avatar) continue;
      const name = trim(avatar.alt.slice('Profile image of '.length));
      const info = [...row.children].find(
        (child) => trim(child.textContent) === name && !child.contains(avatar),
      );
      if (!info || !name || name.length > 60 || cards.some((c) => c.name === name)) continue;
      const bio = info.nextElementSibling;
      const {text, headings, list} = formattedLines(bio);
      const card = { name, text };
      if (headings.length) card.headings = headings;
      // Preserve the author's own formatting separately from inferred headings.
      if (headings.length || list.length) card.layout = { bold: headings, list };
      cards.push(card);
      if (cards.length === 80) break;
    }
    if (cards.length) return { title, cards: ZW.withHeadings(cards) };
  }
  const context = () => ({
    room: location.pathname.match(/\/rooms\/([\w-]+)\/?$/)?.[1] || '',
    title: trim(document.querySelector('button[aria-label="Open plot profile"]')?.textContent),
  });
  globalThis.ZWProfile = { readProfile, context, formattedLines };
  if (location.hostname !== 'zeta-ai.io' || window !== top) return;
  let lastRoom = '',
    lastProfile = '',
    timer;
  function inspect() {
    if (!chrome.runtime?.id || !globalThis.ZW) return;
    const current = context();
    const identity = JSON.stringify(current);
    if (lastRoom !== identity) {
      lastRoom = identity;
      chrome.runtime.sendMessage({ type: 'roomChanged' }).catch(() => {});
    }
    const plot = location.pathname.match(/\/plots\/([\w-]+)\/profile\/?$/)?.[1];
    if (!plot) {
      lastProfile = '';
      return;
    }
    const profile = readProfile(document);
    if (!profile) return;
    const signature = JSON.stringify({ plot, ...profile });
    if (signature === lastProfile) return;
    lastProfile = signature;
    chrome.runtime.sendMessage({ type: 'profile', plot, ...profile }).catch(() => {});
  }
  chrome.runtime.onMessage.addListener((message, sender, respond) => {
    if (message.type === 'readRoom') respond(context());
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && (changes.profiles?.newValue || changes.enabled?.newValue)) {
      lastProfile = '';
      inspect();
    }
  });
  const observer = new MutationObserver(() => {
    if (!timer)
      timer = setTimeout(() => {
        timer = 0;
        inspect();
      }, 250);
  });
  observer.observe(document.body, {
    childList: true,
    subtree: true,
    characterData: true,
    attributes: true,
    attributeFilter: ['alt'],
  });
  window.addEventListener('pageshow', inspect);
  window.addEventListener('popstate', inspect);
  setTimeout(inspect, 100);
})();
