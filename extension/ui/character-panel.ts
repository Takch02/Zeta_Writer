import type { WriterOptions, Edit, Card } from '../types';
import { canStartLookup, isLookupKey, keyAction } from '../core/writing';
import {
  bulletItems,
  directMatch,
  matchExcerpt,
  quickView,
  readerSections,
} from '../core/characters';
import { detail, recentLines, watchRoster } from '../content/roster';
import { el, icon, btn } from './elements';

interface PanelOptions {
  panel: HTMLElement;
  tip: HTMLElement;
  input: HTMLTextAreaElement;
  roster: ReturnType<typeof watchRoster>;
  options: WriterOptions;
  redraw: () => void;
  returnToChat: (wait?: boolean) => void;
  cancelReturn: () => void;
  write: (edit: Edit) => boolean;
}
interface Menu {
  search: HTMLInputElement;
  rows: HTMLElement;
  title: HTMLElement;
  foot: HTMLElement;
  back: HTMLButtonElement;
  quick: boolean;
  matches: Card[];
  index: number;
  scroll?: number;
  reading?: boolean;
  direct?: { item: Card; body: HTMLElement } | null;
}
// Keep the search field, reading position and selected card local to one panel.
// Recreate only text and whole-line formatting, never page HTML.
function originalText(item: Card) {
  if (!item.layout) return el('div', 'original', item.text);
  const original = el('div', 'original');
  const bold = new Set(item.layout.bold);
  const list = new Set(item.layout.list);
  item.text.split('\n').forEach((line, index) => {
    if (index) original.append('\n');
    const row = el(
      bold.has(index) ? 'strong' : 'span',
      list.has(index) ? 'source-bullet' : '',
      line,
    );
    original.append(row);
  });
  return original;
}

function createCharacterPanel({
  panel,
  tip,
  input,
  roster,
  options,
  redraw,
  returnToChat,
  cancelReturn,
  write,
}: PanelOptions) {
  let menu: Menu | null = null;
  function refresh() {
    if (!menu || menu.reading) return redraw();
    renderRows(menu.matches[menu.index], menu.rows.scrollTop);
  }
  function close() {
    const search = menu?.search;
    menu = null;
    // Blur while the IME still has its original, connected editing target.
    // A final input event from this field must not reopen the reader.
    search?.blur();
    panel.replaceChildren();
    panel.hidden = true;
    redraw();
  }

  function header(title: string) {
    const h = el('div', 'head');
    h.append(
      el('span', 'roster-title', title),
      btn('닫기', '', () => returnToChat(), 'close'),
    );
    panel.replaceChildren(h);
    panel.hidden = false;
    panel.setAttribute('aria-label', title);
    return h;
  }
  function backToList() {
    if (!menu) return;
    const { search, matches, index, scroll } = menu;
    showList(search.value, matches[index], scroll, menu.quick);
  }
  function readCard(index: number) {
    if (!menu) return;
    const card = menu.matches[index];
    if (!card) return;
    const item = card.self || card.text ? card : detail(card);
    if (!menu.reading) menu.scroll = panel.querySelector('.rows')?.scrollTop || 0;
    menu.index = index;
    menu.reading = true;
    menu.search.blur();
    if (!item.self) roster.read(item.name);
    redraw();
    const top = header(item.name);
    top.prepend(btn('목록으로 돌아가기', 'back', backToList, 'left', '목록'));
    const body = biography(item);
    const actions = el('div', 'reader-actions');
    const total = menu.matches.length;
    if (total > 1) {
      const move = (delta: number) => readCard((index + delta + total) % total);
      actions.append(
        btn('이전 인물', 'nav', () => move(-1), 'left'),
        el('span', 'page', index + 1 + ' / ' + total),
        btn('다음 인물', 'nav', () => move(1), 'right'),
      );
    }
    panel.append(body);
    if (total > 1) panel.append(actions);
    body.focus({ preventScroll: true });
  }
  function biography(item: Card) {
    const body = el('div', 'bio');
    body.setAttribute('tabindex', '0');
    body.setAttribute('role', 'region');
    body.setAttribute('aria-label', item.name + ' · ' + item.source);
    body.append(el('div', 'source', item.source));
    const split = readerSections(item);
    const formatted = el('div', 'formatted');
    const original = originalText(item);
    if (split.length) {
      // Keep the author's order, including unlabelled paragraphs and the opening metadata.
      for (const part of split) {
        const wide = Array.from(part.label).length > 5;
        const section = el('div', wide ? 'part stacked' : 'part');
        if (part.label) section.append(el('b', 'term', part.label));
        const items = bulletItems(part.body);
        if (items.length > 1) {
          const list = el('ul', 'description bullets');
          for (const value of items) list.append(el('li', 'bullet', value));
          section.append(list);
        } else if (part.body) section.append(el('div', 'description', part.body));
        formatted.append(section);
      }
      const switchView = btn(
        '원문 보기',
        'switch-view',
        () => {
          const raw = !formatted.hidden;
          formatted.hidden = raw;
          original.hidden = !raw;
          switchView.textContent = raw ? '항목별 보기' : '원문 보기';
          switchView.title = switchView.textContent;
          switchView.setAttribute('aria-label', switchView.textContent);
          body.scrollTop = 0;
        },
        null,
        '원문 보기',
      );
      original.hidden = true;
      body.querySelector('.source')!.append(switchView);
      body.append(formatted);
    }
    if (!original.hidden) original.className = 'description original';
    body.append(original);
    return body;
  }
  function openList(quick = false, query = '') {
    if (menu) return returnToChat();
    cancelReturn();
    roster.scan();
    showList(query, undefined, undefined, quick);
  }
  function showList(
    query: string,
    selected: Card | undefined,
    scroll: number | undefined,
    quick: boolean,
  ) {
    tip.hidden = true;
    const top = header('인물 도감');
    const search = el('input', 'search');
    search.type = 'text';
    search.placeholder = quick ? '이름으로 바로 보기' : '이름 · 소개 검색';
    search.autocomplete = 'off';
    search.setAttribute('aria-label', '인물 검색');
    search.value = query;
    top.prepend(search);
    const rows = el('div', 'rows');
    const foot = el('div', 'foot');
    const back = btn(
      '목록으로 돌아가기',
      'back',
      () => {
        search.value = '';
        renderRows();
        search.focus({ preventScroll: true });
      },
      'left',
      '목록',
    );
    top.prepend(back);
    const title = top.querySelector<HTMLElement>('.roster-title')!;
    title.setAttribute('aria-live', 'polite');
    menu = { search, rows, title, foot, back, quick, matches: [], index: 0 };
    panel.append(rows, foot);
    search.addEventListener('input', () => {
      if (menu?.search === search && !menu.reading) renderRows();
    });
    search.addEventListener('keydown', (e) => {
      if (menu?.search !== search || menu.reading || e.defaultPrevented) return;
      // A second slash in a fresh lookup writes one literal slash into the draft.
      if (
        menu.quick &&
        !search.value &&
        !e.ctrlKey &&
        isLookupKey(e, input.value, input.selectionStart, input.selectionEnd)
      ) {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (!e.repeat)
          write({
            from: input.selectionStart,
            to: input.selectionEnd,
            text: '/',
            start: input.selectionStart + 1,
          });
        return;
      }
      const action = keyAction(e, true, false);
      if (!action) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      navigate(action);
    });
    renderRows(selected, scroll);
    search.focus({ preventScroll: true });
  }
  function renderRows(selected?: Card, scroll?: number) {
    if (!menu) return;
    const { rows, search } = menu;
    const items = roster.cards();
    const q = search.value.trim().toLowerCase();
    const player = options.player;
    const selfQuery = player && (q === '나' || q === '내');
    const byName: Card[] = [];
    const byText: Card[] = [];
    for (const item of items) {
      if (item.name.toLowerCase().includes(q)) byName.push(item);
      else if (!selfQuery && item.text && item.text.toLowerCase().includes(q)) byText.push(item);
    }
    const matches = [...byName, ...byText];
    if (player && (player.name.toLowerCase().includes(q) || selfQuery)) {
      matches.unshift({
        ...player,
        self: true,
        source: '나 · 대화 프로필',
        text: player.text || '대화 프로필을 열면 설정한 설명도 연결돼요.',
      });
    }
    const index = Math.max(
      0,
      matches.findIndex((x) => x.name === selected?.name && !!x.self === !!selected?.self),
    );
    Object.assign(menu, { matches, index });
    // Keep the search input mounted while the Korean IME updates the last syllable.
    const hit = menu.quick && directMatch(matches, q);
    menu.back.hidden = !hit;
    rows.classList.toggle('direct', !!hit);
    if (hit) {
      const item = hit.self ? hit : detail(hit);
      if (!item.self) roster.read(item.name);
      menu.title.textContent = item.name;
      menu.foot.textContent = '↑ ↓ 스크롤　 Esc 채팅으로';
      const prior = menu.direct;
      if (
        !prior ||
        prior.item.name !== item.name ||
        prior.item.text !== item.text ||
        prior.item.source !== item.source
      ) {
        const body = biography(item);
        rows.replaceChildren(body);
        menu.direct = { item, body };
      }
      redraw();
      return;
    }
    menu.direct = null;
    menu.title.textContent = '인물 도감 ' + items.length + (player ? ' · 나' : '');
    menu.foot.textContent =
      menu.quick &&
      !search.value &&
      canStartLookup(input.value, input.selectionStart, input.selectionEnd)
        ? '이름으로 검색　 // → /　 Esc 채팅으로'
        : '↑ ↓ 이동　 Enter 상세 보기　 Esc 채팅으로';
    rows.replaceChildren();
    const quotes = recentLines(matches.filter((c) => !c.text).map((c) => c.name));
    matches.forEach((card, i) => {
      const item = card.self ? card : detail(card, quotes);
      const row = el('div', item.self ? 'row self' : 'row');
      const button = btn((item.self ? '내 설정' : item.name + ' 소개') + ' 보기', 'item', () =>
        readCard(i),
      );
      button.title = '';
      const copy = el('span', 'copy');
      const label = el('b', '', item.name);
      if (!item.self && roster.isNew(item.name)) label.append(el('em', 'badge', '새 인물'));
      const snippet =
        q && !item.self && card.text && !item.name.toLowerCase().includes(q)
          ? matchExcerpt(card.text, q)
          : '';
      const preview: ReturnType<typeof quickView> = snippet
        ? { label: '소개 일치', excerpt: snippet }
        : quickView(item);
      const basics = preview.hint;
      if (basics && basics !== preview.excerpt) label.append(el('em', 'basics', basics));
      if (item.self) label.append(el('em', '', item.source));
      if (preview.label !== '원문' || (!item.self && !basics))
        label.append(el('em', 'cue', preview.label));
      copy.append(label);
      if (preview.excerpt) copy.append(el('span', 'excerpt', preview.excerpt));
      button.append(el('span', 'avatar', Array.from(item.name)[0]), copy, icon('right'));
      row.append(button);
      rows.append(row);
    });
    if (!matches.length)
      rows.append(
        el(
          'div',
          'empty',
          q ? '일치하는 인물이 없어요.' : '대화에 인물이 등장하면 여기에 자동으로 모여요.',
        ),
      );
    if (scroll != null) rows.scrollTop = scroll;
    highlight(scroll == null);
    redraw();
  }
  function highlight(reveal = true) {
    if (!menu) return;
    const { index } = menu;
    const rows = panel.querySelectorAll('.row');
    rows.forEach((r, i) => r.classList.toggle('selected', i === index));
    if (reveal) rows[menu.index]?.scrollIntoView({ block: 'nearest' });
  }
  function navigate(action: string) {
    if (!menu) return;
    if (action === 'Escape') {
      returnToChat(true);
    } else if (menu.direct) {
      const { body } = menu.direct;
      if (action === 'Enter') body.focus({ preventScroll: true });
      else body.scrollTop += action === 'ArrowDown' ? 56 : -56;
    } else if (action === 'Enter') {
      readCard(menu.index);
    } else if (menu.matches.length) {
      const n = menu.matches.length;
      menu.index = (menu.index + (action === 'ArrowDown' ? 1 : -1) + n) % n;
      highlight();
    }
  }

  return {
    get isOpen() {
      return !!menu;
    },
    get reading() {
      return !!menu?.reading;
    },
    open: openList,
    close,
    refresh,
    navigate,
  };
}

export { createCharacterPanel };
