import { sendToWorker } from '../messaging';
import type { Card, Room, WorkerMessage } from '../types';
import { publicIntro, withHeadings } from '../core/characters';

// Runs only in the outer Zeta page. Never request an unseen profile.
const trim = (s?: string | null) => (s || '').replace(/\s+/g, ' ').trim();
// Keep style flags on the line that produced them, even with duplicate text.
function formattedLines(bio: Element | null) {
  const lines: { text: string; bold: boolean; list: boolean }[] = [];
  let line = { text: '', bold: true, list: true };
  function flush() {
    lines.push(line);
    line = { text: '', bold: true, list: true };
  }
  function visit(childNode: Node, bold = false, list = false) {
    const node = childNode as HTMLElement;
    if (node.nodeType === 3) {
      const chunks = (node.textContent || '').split(/\r?\n/);
      chunks.forEach((part, i) => {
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
    const strong =
      bold || /^(H[1-6]|B|STRONG)$/.test(tag) || node.getAttribute?.('role') === 'heading';
    for (const child of node.childNodes) visit(child, strong, list || tag === 'LI');
    if (block && line.text) flush();
  }
  if (bio) visit(bio);
  if (line.text) flush();
  const visible = lines.filter((row) => !row.text.trim() || publicIntro(row.text));
  const start = visible.findIndex((row) => row.text.trim());
  const kept = start < 0 ? [] : visible.slice(start);
  const headings: number[] = [],
    list: number[] = [];
  kept.forEach((row, i) => {
    if (!row.text.trim()) return;
    if (row.bold) headings.push(i);
    if (row.list) list.push(i);
  });
  return {
    text: kept
      .map((row) => row.text)
      .join('\n')
      .trim(),
    headings,
    list,
  };
}
function readProfile(doc: Document) {
  const title = trim(doc.querySelector('header h3, nav h3, [role=banner] h3')?.textContent);
  const heading = [...doc.querySelectorAll('main h3')].find(
    (h) => trim(h.textContent) === '캐릭터',
  );
  if (!heading?.parentElement || !title) return;
  const cards: Card[] = [];
  for (const row of heading.parentElement.children) {
    const avatar = row.querySelector<HTMLImageElement>('img[alt^="Profile image of "]');
    if (!avatar) continue;
    const name = trim(avatar.alt.slice('Profile image of '.length));
    const info = [...row.children].find(
      (child) => trim(child.textContent) === name && !child.contains(avatar),
    );
    if (!info || !name || name.length > 60 || cards.some((c) => c.name === name)) continue;
    const bio = info.nextElementSibling;
    const { text, headings, list } = formattedLines(bio);
    const card: Card = { name, text };
    if (headings.length) card.headings = headings;
    // Preserve the author's own formatting separately from inferred headings.
    if (headings.length || list.length) card.layout = { bold: headings, list };
    cards.push(card);
    if (cards.length === 80) break;
  }
  if (cards.length) return { title, cards: withHeadings(cards) };
}
const trigger = 'button[aria-label="Open plot profile"]';
const plotPath = /\/plots\/([\w-]+)\/profile\/?$/;
function context(): Room {
  const button = document.querySelector(trigger);
  const link = button?.closest?.('a[href]') || button?.querySelector?.('a[href]');
  const path = link?.getAttribute('href')?.split(/[?#]/)[0] || '';
  const plot = button?.getAttribute?.('data-plot-id') || path.match(plotPath)?.[1];
  return {
    room: location.pathname.match(/\/rooms\/([\w-]+)\/?$/)?.[1] || '',
    title: trim(button?.textContent),
    ...(plot ? { plot } : {}),
  };
}

// Each sender has its own current request, receipt and bounded retry budget.
function delivery(
  send: (payload: Exclude<WorkerMessage, { type: 'context' }>) => Promise<boolean | null>,
) {
  type Job = { signature: string; attempts: number; timer?: number };
  let current: Job | undefined,
    confirmed = '';
  function reset() {
    clearTimeout(current?.timer);
    current = undefined;
    confirmed = '';
  }
  function submit(signature: string, payload: Exclude<WorkerMessage, { type: 'context' }>) {
    if (current?.signature === signature) return;
    if (!current && confirmed === signature) return;
    reset();
    const job: Job = { signature, attempts: 0, timer: undefined };
    current = job;
    async function attempt() {
      let ok = false;
      try {
        ok = (await send(payload)) === true;
      } catch {}
      if (job !== current) return;
      if (ok === true) {
        confirmed = signature;
        current = undefined;
      } else if (++job.attempts <= 3) {
        job.timer = setTimeout(attempt, 250 * 2 ** (job.attempts - 1));
      }
    }
    attempt();
  }
  return { submit, reset };
}

(() => {
  if (location.hostname !== 'zeta-ai.io' || window !== top) return;
  const roomDelivery = delivery(sendToWorker);
  const profileDelivery = delivery(sendToWorker);
  let candidate = '';
  let settleTimer: number | undefined;
  function cancelCheck() {
    clearTimeout(settleTimer);
    settleTimer = undefined;
    candidate = '';
  }
  let timer: number, opening: (Room & { until: number }) | undefined, source: Room | undefined;
  document.addEventListener(
    'click',
    (e) => {
      if (!e.isTrusted) return;
      const current = context();
      opening =
        current.room && (e.target as Element | null)?.closest?.(trigger)
          ? { ...current, until: Date.now() + 10000 }
          : undefined;
      if (opening) inspect();
    },
    true,
  );
  function inspect() {
    if (!chrome.runtime?.id) return;
    const current = context();
    roomDelivery.submit(JSON.stringify(current), { type: 'roomChanged' });
    const plot = location.pathname.match(plotPath)?.[1];
    if (!plot) {
      source = undefined;
      if (current.room !== opening?.room) opening = undefined;
      cancelCheck();
      profileDelivery.reset();
      return;
    }
    if (opening) {
      if (Date.now() < opening.until && (!opening.plot || opening.plot === plot))
        source = { plot, room: opening.room, title: opening.title };
      opening = undefined;
    }
    const profile = readProfile(document);
    if (!profile) {
      cancelCheck();
      profileDelivery.reset();
      return;
    }
    const fromRoom =
      source?.plot === plot && source.title === profile.title ? source.room : undefined;
    // A blank bio is tentative until the same snapshot is seen without loading indicators.
    const signature = JSON.stringify([plot, fromRoom, profile]);
    const busy = document.querySelector('main[aria-busy="true"],main [aria-busy="true"],main [role="progressbar"]');
    if (busy || !profile.cards.some((card) => !card.text.trim())) cancelCheck();
    else if (signature !== candidate) {
      cancelCheck();
      candidate = signature;
      settleTimer = setTimeout(() => {
        settleTimer = undefined;
        inspect();
      }, 800);
    }
    const complete = !busy && settleTimer === undefined && candidate === signature;
    const message: WorkerMessage = { type: 'profile', plot, ...profile, fromRoom, complete };
    profileDelivery.submit(JSON.stringify(message), message);
  }
  chrome.runtime.onMessage.addListener((message, _sender, respond) => {
    if (message.type === 'readRoom') respond(context());
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (changes.rosterReset || changes.profiles || changes.enabled) {
      cancelCheck();
      profileDelivery.reset();
      if (changes.rosterReset) {
        opening = source = undefined;
        return;
      }
      if (changes.profiles?.newValue || changes.enabled?.newValue) inspect();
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
    attributeFilter: ['alt', 'data-plot-id', 'href', 'aria-busy', 'role'],
  });
  window.addEventListener('pagehide', () => {
    clearTimeout(timer);
    timer = 0;
    cancelCheck();
    roomDelivery.reset();
    profileDelivery.reset();
  });
  window.addEventListener('pageshow', inspect);
  window.addEventListener('popstate', inspect);
  setTimeout(inspect, 100);
})();

export { readProfile, context, formattedLines, delivery };
