// Runs only in the outer Zeta page. Never request an unseen profile.
(() => {
  const trim = (s) => (s || '').replace(/\s+/g, ' ').trim();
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
      const text = ZW.publicIntro(bio?.innerText || '');
      // Only accept an entire visible line. Inline emphasis in a sentence is not a heading.
      const marks = bio?.querySelectorAll?.('h1,h2,h3,h4,h5,h6,[role="heading"],strong,b') || [];
      const labels = new Set([...marks].map((node) => trim(node.innerText)).filter(Boolean));
      const listItems = bio?.querySelectorAll?.('li') || [];
      const listLabels = new Set([...listItems].map((node) => trim(node.innerText)).filter(Boolean));
      const list = [];
      const headings = [];
      if (labels.size || listLabels.size) {
        text.split('\n').forEach((line, i) => {
          if (labels.has(trim(line))) headings.push(i);
          if (listLabels.has(trim(line))) list.push(i);
        });
      }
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
  globalThis.ZWProfile = { readProfile, context };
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
