import type { WriterOptions, Edit } from '../types';
import { actionEdit, currentSpan, isEmptyPair, isLookupKey, keyAction } from '../core/writing';
import { quickView } from '../core/characters';
import { advanceButton, anchor as findAnchor, applyEdit } from '../content/editor';
import { detail, watchRoster } from '../content/roster';
import { el, icon, btn } from './elements';
import { styles } from './style';
import { overlayOpen, plainKey } from '../content/navigation';
import { createCharacterPanel } from './character-panel';

// Connect the chat input, toolbar and character panel for a single composer.
function mount(input: HTMLTextAreaElement, options: WriterOptions) {
  const host = document.createElement('zeta-writer');
  const root = host.attachShadow({ mode: 'open' });
  const controller = new AbortController();
  const on = <K extends keyof GlobalEventHandlersEventMap>(
    node: EventTarget,
    type: K,
    fn: (event: GlobalEventHandlersEventMap[K]) => void,
    capture = false,
  ) => node.addEventListener(type, fn as EventListener, { signal: controller.signal, capture });
  const style = el('style', '', styles);
  const bar = el('div', 'bar'),
    panel = el('div', 'panel'),
    tip = el('div', 'tip'),
    toast = el('div', 'toast');
  tip.setAttribute('role', 'tooltip');
  panel.setAttribute('role', 'region');
  toast.setAttribute('role', 'status');
  bar.setAttribute('role', 'group');
  bar.setAttribute('aria-label', 'Zeta Writer 채팅 도구');
  panel.hidden = tip.hidden = toast.hidden = true;
  root.append(style, panel, tip, toast, bar);
  const anchor = findAnchor(input);
  if (anchor) anchor.before(host);
  else {
    host.style.cssText = 'position:fixed;z-index:10000';
    document.body.append(host);
    function reposition() {
      const rect = (input.parentElement ?? input).getBoundingClientRect();
      host.style.left = Math.max(0, rect.left) + 'px';
      host.style.width = rect.width + 'px';
      host.style.bottom = innerHeight - rect.top + 3 + 'px';
    }
    reposition();
    const size = new ResizeObserver(reposition);
    size.observe(input);
    controller.signal.addEventListener('abort', () => size.disconnect());
    on(window, 'resize', reposition);
  }
  function theme() {
    let node: HTMLElement | null = input;
    while (node) {
      const bg = getComputedStyle(node).backgroundColor;
      if (!/rgba\(.*, 0\)$/.test(bg)) {
        const [r, g, b] = bg.match(/\d+/g)?.map(Number) || [];
        host.toggleAttribute('data-light', r * 0.3 + g * 0.59 + b * 0.11 > 150);
        return;
      }
      node = node.parentElement;
    }
  }
  theme();
  let composing = false,
    locked = false,
    folded = false,
    timer: number;
  const mark = btn('지문 넣기 또는 나가기', 'mark', () => toggle());
  const format = el('span', 'mark-label');
  format.append(icon('asterisk'), '지문', icon('asterisk'));
  const key = el('kbd', '', 'Tab');
  mark.append(format, key);
  const at = btn('등장인물 목록', '', () => reader.open(), null, '인물');
  const count = el('span', 'count');
  const searchKey = el('kbd', '', '/');
  let lastAdvance = 0;
  at.prepend(searchKey);
  at.append(count);
  const state = el('span', 'state');
  // Informational only. Keep the native ▶ as the only clickable action.
  const advanceHint = el('span', 'advance-hint');
  const advanceLabel = el('span', 'advance-label', '내 대사 없이 진행');
  const advanceKeys = el('span', 'advance-keys');
  advanceKeys.append(el('kbd', '', 'Ctrl'), el('span', '', '+'), el('kbd', '', 'Enter'));
  advanceHint.append(advanceLabel, advanceKeys);
  advanceHint.title =
    '입력창이 비었을 때 Ctrl과 Enter를 함께 누르면 다음 장면으로 넘어가요. Mac에서는 Control 키를 써요.';
  let autoGap = -1;
  const roster = watchRoster(options, refresh);
  const reader = createCharacterPanel({
    panel,
    tip,
    input,
    roster,
    redraw,
    returnToChat,
    cancelReturn,
    write,
  });
  const fold = btn(
    '도구 접기',
    '',
    () => {
      folded = !folded;
      reader.close();
      fold.replaceChildren(icon(folded ? 'up' : 'fold'));
      fold.title = folded ? '도구 펼치기' : '도구 접기';
      fold.setAttribute('aria-label', fold.title);
      redraw();
    },
    'fold',
  );
  bar.append(mark, at, state, advanceHint, fold);
  function notify(message: string) {
    toast.textContent = message;
    toast.hidden = false;
    clearTimeout(timer);
    timer = setTimeout(() => (toast.hidden = true), 2400);
  }
  function redraw() {
    const value = input.value;
    const pos = input.selectionStart;
    const span = currentSpan(value, pos);
    const inside = !!span;
    const selected = pos !== input.selectionEnd;
    mark.title = selected ? '선택한 부분에 지문 넣기 또는 빼기' : '지문 넣기 또는 나가기';
    mark.classList.toggle('active', inside);
    mark.setAttribute('aria-pressed', String(inside));
    key.hidden = !options.tab;
    mark.hidden = at.hidden = state.hidden = folded;
    fold.classList.toggle('end', true);
    at.classList.toggle('active', reader.isOpen);
    const ready =
      span && span[1] === pos && pos === value.length - 1 && value.slice(span[0] + 1, pos).trim();
    state.hidden = folded || reader.isOpen || !inside || selected;
    state.textContent = ready
      ? options.tab
        ? 'Enter 전송 · Tab 대사'
        : 'Enter 전송'
      : '지문 입력 중';
    advanceHint.hidden = !options.advance || !!value || reader.isOpen || folded;
    searchKey.hidden = !options.shortcuts;
    count.textContent = String(roster.cards().length);
    count.classList.toggle('fresh', roster.hasNew());
  }
  function refresh() {
    roster.merge(options.seen);
    reader.refresh();
  }

  type ReturnPosition = {
    start: number;
    end: number;
    direction: HTMLTextAreaElement['selectionDirection'];
    waitForKeyUp: boolean;
    timer?: number;
  };
  let pendingReturn: ReturnPosition | null;
  function cancelReturn() {
    if (!pendingReturn) return;
    clearTimeout(pendingReturn.timer);
    pendingReturn = null;
  }
  function focusChat() {
    if (!pendingReturn) return;
    const { start, end, direction, waitForKeyUp } = pendingReturn;
    if (!waitForKeyUp) cancelReturn();
    if (reader.isOpen || !input.isConnected || input.disabled || input.readOnly) return;
    // A new click, tab change or a different editor takes precedence.
    const active = document.activeElement;
    if (active && active !== document.body && active !== input && active !== host) return;
    if (active !== input) {
      input.focus({ preventScroll: true });
      if (document.activeElement === input && !composing)
        input.setSelectionRange(start, end, direction);
    }
    if (document.activeElement === input) options.expectResume?.(true);
  }
  function returnToChat(waitForKeyUp = false) {
    const defer = !reader.reading;
    cancelReturn();
    const position: ReturnPosition = {
      start: input.selectionStart,
      end: input.selectionEnd,
      direction: input.selectionDirection,
      waitForKeyUp,
    };
    reader.close();
    pendingReturn = position;
    // Let the search field's final composition/input events finish first.
    // Do not edit the draft or discard the next character the user types.
    if (defer) position.timer = setTimeout(focusChat, 0);
    else focusChat();
  }
  function write(edit: Edit | null) {
    reader.close();
    locked = true;
    try {
      const error = applyEdit(input, edit);
      if (error) notify(error);
      return !error;
    } finally {
      locked = false;
      redraw();
    }
  }
  function toggle() {
    if (composing) return;
    const edit = actionEdit(
      input.value,
      input.selectionStart,
      input.selectionEnd,
      autoGap,
      input.maxLength,
    );
    if (write(edit)) autoGap = edit?.autoGap ?? -1;
  }
  function update() {
    if (locked) return;
    if (composing) {
      redraw();
      return;
    }
    if (autoGap >= 0 && input.value.slice(autoGap, autoGap + 2) !== ' *') autoGap = -1;
    reader.close();
  }
  // Don't let bubbling events from the lookup field reach chat input handlers.
  for (const event of [
    'keydown',
    'beforeinput',
    'input',
    'compositionstart',
    'compositionupdate',
    'compositionend',
  ])
    root.addEventListener(event, (e) => e.stopPropagation());
  on(input, 'input', () => {
    cancelReturn();
    update();
  });
  on(input, 'compositionstart', () => {
    composing = true;
  });
  on(input, 'compositionend', () => {
    composing = false;
    update();
  });
  on(input, 'click', update);
  on(input, 'keyup', (e) => {
    if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) update();
    if (e.key === 'Enter') redraw();
  });
  on(input, 'pointerup', redraw);
  on(input, 'selectionchange', () => {
    if (!locked && !composing) redraw();
  });
  on(input, 'focus', redraw);
  on(input, 'select', redraw);
  let confirmUntil = 0;
  function cancelBack() { confirmUntil = 0; }
  on(input, 'input', cancelBack);
  on(window, 'blur', cancelBack);
  on(document, 'pointerdown', cancelBack, true);
  const isEscape = (e: KeyboardEvent) => e.key === 'Escape' || e.code === 'Escape';
  // Some IMEs swallow keydown. Also keep the matching keyup out of the
  // site's chat shortcuts, which can blur the newly focused textarea.
  on(
    window,
    'keyup',
    (e) => {
      if (!isEscape(e)) return;
      const missedDown = reader.isOpen && (e.target === host || e.target === input);
      if (!missedDown && !pendingReturn?.waitForKeyUp) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (missedDown) return returnToChat();
      if (pendingReturn) pendingReturn.waitForKeyUp = false;
      focusChat();
    },
    true,
  );
  on(window, 'blur', cancelReturn);
  on(
    document,
    'keydown',
    (e) => {
      const inReader = reader.isOpen && (e.target === host || e.target === input);
      if (pendingReturn && !isEscape(e)) {
        focusChat();
        cancelReturn();
      }
      if (isEscape(e) && e.repeat && pendingReturn?.waitForKeyUp) {
        e.preventDefault();
        e.stopImmediatePropagation();
        return;
      }
      if (inReader && isEscape(e)) {
        e.preventDefault();
        e.stopImmediatePropagation();
        reader.navigate('Escape');
        return;
      }
      if (composing || e.isComposing || e.keyCode === 229) return;
      if (!isEscape(e)) cancelBack();
      if (e.key === 'Escape' && !reader.isOpen && options.roomBack && plainKey(e) &&
          (e.target === input || e.target === document.body) && !overlayOpen()) {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (e.repeat) return;
        if (input.value && Date.now() >= confirmUntil) {
          confirmUntil = Date.now() + 2400;
          notify('작성 중인 글이 사라질 수 있어요. 나가려면 Esc를 한 번 더 누르세요.');
          return;
        }
        cancelBack();
        options.roomBack();
        return;
      }
      if (inReader && reader.reading) {
        if (e.target === input && e.key === 'Enter') {
          e.preventDefault();
          e.stopImmediatePropagation();
        }
        return;
      }
      if (e.target !== input || e.defaultPrevented) return;
      // Observe a normal send without consuming or replaying the key.
      if (
        !reader.isOpen &&
        e.key === 'Enter' &&
        e.isTrusted &&
        !e.repeat &&
        !e.ctrlKey &&
        !e.altKey &&
        !e.metaKey &&
        !e.shiftKey &&
        input.value.trim() &&
        document.activeElement === input
      )
        options.expectResume?.();
      if (
        options.advance &&
        e.ctrlKey &&
        e.key === 'Enter' &&
        !e.metaKey &&
        !e.altKey &&
        !e.shiftKey
      ) {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (reader.isOpen || !e.isTrusted || e.repeat || input.value !== '') return;
        const button = advanceButton(input);
        if (!button) return notify('지금은 진행 버튼을 사용할 수 없어요.');
        const now = Date.now();
        if (now - lastAdvance < 800) return;
        lastAdvance = now;
        options.expectResume?.();
        button.click();
        return;
      }
      if (
        !reader.isOpen &&
        options.shortcuts &&
        isLookupKey(e, input.value, input.selectionStart, input.selectionEnd)
      ) {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (!e.repeat) reader.open(true);
        return;
      }
      const cancel =
        options.tab &&
        !reader.isOpen &&
        !e.shiftKey &&
        !e.altKey &&
        !e.ctrlKey &&
        !e.metaKey &&
        e.key === 'Backspace' &&
        isEmptyPair(input.value, input.selectionStart, input.selectionEnd);
      const action = cancel ? 'toggle' : keyAction(e, reader.isOpen, options.tab);
      if (!action) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (action === 'toggle') {
        if (!e.repeat || cancel) toggle();
        return;
      }
      reader.navigate(action);
    },
    true,
  );
  function dismissPanel() {
    cancelReturn();
    if (reader.isOpen) reader.close();
  }
  on(
    document,
    'pointerdown',
    (e) => {
      const path = e.composedPath();
      // Let the trigger toggle on click, otherwise it would reopen immediately.
      if (path.includes(panel) || path.includes(at)) return;
      dismissPanel();
    },
    true,
  );
  on(document, 'focusin', (e) => {
    if (e.target !== host && e.target !== input) {
      cancelReturn();
      if (reader.isOpen) reader.close();
    }
  });
  on(document, 'pointerover', (e) => {
    tip.hidden = true;
    const target = e.target as Element | null;
    if (!options.hover || reader.isOpen || !target?.closest?.('[aria-label="Chat messages"]'))
      return;
    const name =
      target.closest('button')?.querySelector<HTMLImageElement>('img[alt]')?.alt ||
      (target.childElementCount === 0 ? target.textContent?.trim() : '');
    if (!name || name.length > 60) return;
    const match = roster.cards().find((x) => x.name === name);
    if (!match) return;
    const card = detail(match);
    const line = el('div', 'line');
    const preview = quickView(card);
    const caption =
      card.source === '공개 소개' && preview.label !== card.source
        ? card.source + ' · ' + preview.label
        : card.source;
    const title = preview.hint ? name + ' · ' + preview.hint : name;
    line.append(el('strong', '', title), el('small', '', caption));
    tip.replaceChildren(line, el('div', '', preview.excerpt));
    const rect = target.getBoundingClientRect();
    tip.hidden = false;
    tip.style.left = Math.max(6, Math.min(rect.left, innerWidth - tip.offsetWidth - 8)) + 'px';
    tip.style.top =
      Math.max(
        6,
        rect.top > tip.offsetHeight + 15
          ? rect.top - tip.offsetHeight - 6
          : Math.min(rect.bottom + 6, innerHeight - tip.offsetHeight - 6),
      ) + 'px';
  });
  on(document, 'pointerout', () => {
    tip.hidden = true;
  });
  on(
    document,
    'scroll',
    () => {
      tip.hidden = true;
    },
    true,
  );
  roster.scan();
  redraw();
  return {
    host,
    panelOpen: () => reader.isOpen,
    lookup: (name: string) => reader.open(true, name),
    refresh,
    input,
    options,
    redraw,
    theme,
    close: reader.close,
    dismissPanel,
    notify,
    closeReader() {
      if (reader.reading) returnToChat();
    },
    destroy() {
      cancelReturn();
      roster.stop();
      controller.abort();
      clearTimeout(timer);
      host.remove();
    },
  };
}

export { mount };
