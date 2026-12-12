import type { Card, WriterOptions } from '../types';
import { combine } from '../core/characters';
import { speakerRows } from './editor';

// Discover names in the current chat. A quotation is read on demand, never sent to storage.
function recentLines(names: string[], doc = document) {
  const linesByName = new Map<string, string>();
  const wanted = new Set(names);
  if (!wanted.size) return linesByName;
  for (const { name, body } of speakerRows(doc).reverse()) {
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

function watchRoster(options: WriterOptions, changed: () => void) {
  const seen = new Set(options.seen || []);
  let inferredName = '';
  const player = () => options.player || (inferredName ? { name: inferredName, text: '' } : null);
  const fresh = new Set<string>();
  let initialized = false;
  let timer: number | undefined;
  // Local discovery is immediate. Only a worker acknowledgement commits a batch.
  const pending = new Set<string>();
  let saving = false,
    stopped = false,
    retry: number | undefined;
  async function flush(attempt = 0) {
    if (stopped || saving || retry || !pending.size || !options.remember) return;
    const batch = [...pending];
    saving = true;
    let saved = false;
    try {
      saved = (await options.remember(batch)) === true;
    } catch {
      // A temporarily unavailable worker may reject the request.
    } finally {
      saving = false;
    }
    if (stopped) return;
    if (saved) {
      for (const name of batch) pending.delete(name);
      flush();
    } else if (attempt < 3) {
      retry = setTimeout(
        () => {
          retry = undefined;
          flush(attempt + 1);
        },
        250 * 2 ** attempt,
      );
    }
  }
  function scan() {
    clearTimeout(timer);
    timer = undefined;
    const added = [];
    const known = new Set(options.cards.map((c) => c.name));
    // In our own rows the message precedes the avatar. Require a matching
    // speaker label, never infer a role from names mentioned in dialogue.
    const rows = speakerRows();
    const before = inferredName;
    for (const { name, node } of rows) {
      const button = node.closest?.('button');
      const previous = button?.previousElementSibling as HTMLElement | null;
      if (!previous || button?.nextElementSibling) continue;
      const first = previous.innerText?.trim().split(/\n/, 1)[0].trim();
      if (first === name || previous.previousElementSibling?.textContent?.trim() === name)
        inferredName = name;
    }
    const self = player()?.name;
    if (self) fresh.delete(self);
    for (const { name } of rows) {
      if (name === self && !known.has(name)) continue;
      if (seen.has(name) || seen.size >= 200) continue;
      seen.add(name);
      added.push(name);
      if (initialized && !known.has(name)) fresh.add(name);
    }
    initialized = true;
    if (!added.length) {
      if (before !== inferredName) changed();
      return;
    }
    for (const name of added) pending.add(name);
    flush();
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
    attributeFilter: [
      'alt',
      'data-speaker-name',
      'data-character-name',
      'data-role',
      'data-testid',
    ],
  });
  return {
    scan,
    player,
    isNew: (name: string) => fresh.has(name),
    hasNew: () => fresh.size > 0,
    read: (name: string) => fresh.delete(name),
    merge(names?: string[]) {
      for (const name of names || []) {
        seen.add(name);
        pending.delete(name);
      }
      if (options.player) fresh.delete(options.player.name);
      for (const card of options.cards) fresh.delete(card.name);
    },
    cards() {
      // A speaker may have been seen before the player profile was connected.
      // Keep the session history intact when switching profiles.
      const cards = combine(options.cards, seen);
      const self = player()?.name;
      return self ? cards.filter((card) => card.name !== self || card.source === '공개 소개') : cards;
    },
    stop() {
      stopped = true;
      clearTimeout(retry);
      clearTimeout(timer);
      observer.disconnect?.();
    },
  };
}

function detail(card: Card, quotes?: Map<string, string>): Card {
  if (card.text) return card;
  const quote = (quotes || recentLines([card.name])).get(card.name);
  if (quote) return { ...card, source: '최근 대사', text: '“' + quote + '”' };
  return { ...card, source: '자동 등록', text: '아직 연결된 공개 소개가 없어요.' };
}

export { watchRoster, recentLines, detail };
