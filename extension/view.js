(() => {
  const paths = {
    asterisk: 'M12 3v18M4.2 7.5l15.6 9M4.2 16.5l15.6-9',
    close: 'M6 6l12 12M6 18 18 6',
    left: 'M15 6l-6 6 6 6',
    right: 'M9 6l6 6-6 6',
    fold: 'M6 9l6 6 6-6',
    up: 'M6 15l6-6 6 6',
  };
  function el(tag, cls = '', text = '') {
    const e = document.createElement(tag);
    e.className = cls;
    if (text) e.textContent = text;
    return e;
  }
  // Recreate only text and whole-line formatting, never page HTML.
  function originalText(item) {
    if (!item.layout) return el('div', 'original', item.text);
    const original = el('div', 'original');
    const bold = new Set(item.layout.bold);
    const list = new Set(item.layout.list);
    item.text.split('\n').forEach((line, index) => {
      if (index) original.append('\n');
      const row = el(bold.has(index) ? 'strong' : 'span', list.has(index) ? 'source-bullet' : '', line);
      original.append(row);
    });
    return original;
  }

  function icon(name) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS(svg.namespaceURI, 'path');
    for (const [k, v] of Object.entries({
      d: paths[name],
      stroke: 'currentColor',
      'stroke-width': 1.8,
      fill: 'none',
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
    }))
      path.setAttribute(k, v);
    svg.append(path);
    return svg;
  }
  function btn(label, cls, fn, symbol, caption) {
    const b = el('button', cls);
    b.type = 'button';
    b.title = label;
    b.setAttribute('aria-label', label);
    if (symbol) b.append(icon(symbol));
    if (caption) b.append(caption);
    b.addEventListener('mousedown', (e) => e.preventDefault());
    b.addEventListener('click', fn);
    return b;
  }
  function mount(input, options) {
    const host = document.createElement('zeta-writer');
    const root = host.attachShadow({ mode: 'open' });
    const controller = new AbortController();
    const on = (node, type, fn, capture = false) =>
      node.addEventListener(type, fn, { signal: controller.signal, capture });
    const style = el('style', '', ZW.styles);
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
    const anchor = ZW.anchor(input);
    if (anchor) anchor.before(host);
    else {
      host.style.cssText = 'position:fixed;z-index:10000';
      document.body.append(host);
      function reposition() {
        const rect = input.parentElement.getBoundingClientRect();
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
      let node = input;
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
    let menu = null,
      composing = false,
      locked = false,
      folded = false,
      timer;
    const mark = btn('지문 넣기 또는 나가기', 'mark', () => toggle());
    const format = el('span', 'mark-label');
    format.append(icon('asterisk'), '지문', icon('asterisk'));
    const key = el('kbd', '', 'Tab');
    mark.append(format, key);
    const at = btn('등장인물 목록', '', () => openList(), null, '인물');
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
    advanceHint.title = '입력창이 비었을 때 Ctrl과 Enter를 함께 누르면 다음 장면으로 넘어가요. Mac에서는 Control 키를 써요.';
    let autoGap = -1;
    const roster = ZW.watchRoster(options, refresh);
    const fold = btn(
      '도구 접기',
      '',
      () => {
        folded = !folded;
        close();
        fold.replaceChildren(icon(folded ? 'up' : 'fold'));
        fold.title = folded ? '도구 펼치기' : '도구 접기';
        fold.setAttribute('aria-label', fold.title);
        redraw();
      },
      'fold',
    );
    bar.append(mark, at, state, advanceHint, fold);
    function notify(message) {
      toast.textContent = message;
      toast.hidden = false;
      clearTimeout(timer);
      timer = setTimeout(() => (toast.hidden = true), 2400);
    }
    function redraw() {
      const value = input.value;
      const pos = input.selectionStart;
      const span = ZW.currentSpan(value, pos);
      const inside = !!span;
      const selected = pos !== input.selectionEnd;
      mark.title = selected ? '선택한 부분에 지문 넣기 또는 빼기' : '지문 넣기 또는 나가기';
      mark.classList.toggle('active', inside);
      mark.setAttribute('aria-pressed', String(inside));
      key.hidden = !options.tab;
      mark.hidden = at.hidden = state.hidden = folded;
      fold.classList.toggle('end', true);
      at.classList.toggle('active', !!menu);
      const ready =
        span && span[1] === pos && pos === value.length - 1 && value.slice(span[0] + 1, pos).trim();
      state.hidden = folded || !!menu || !inside || selected;
      state.textContent = ready
        ? options.tab
          ? 'Enter 전송 · Tab 대사'
          : 'Enter 전송'
        : '지문 입력 중';
      advanceHint.hidden = !options.advance || !!value || !!menu || folded;
      searchKey.hidden = !options.shortcuts;
      count.textContent = String(cards().length);
      count.classList.toggle('fresh', roster.hasNew());
    }
    function refresh() {
      roster.merge(options.seen);
      if (menu && !menu.reading) {
        const selected = menu.matches[menu.index];
        renderRows(selected, menu.rows.scrollTop);
      } else redraw();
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

    let pendingReturn;
    function cancelReturn() {
      if (!pendingReturn) return;
      clearTimeout(pendingReturn.timer);
      pendingReturn = null;
    }
    function focusChat() {
      if (!pendingReturn) return;
      const { start, end, direction, waitForKeyUp } = pendingReturn;
      if (!waitForKeyUp) cancelReturn();
      if (menu || !input.isConnected || input.disabled || input.readOnly) return;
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
      const defer = !menu.reading;
      cancelReturn();
      const position = {
        start: input.selectionStart, end: input.selectionEnd,
        direction: input.selectionDirection, waitForKeyUp,
      };
      close();
      pendingReturn = position;
      // Let the search field's final composition/input events finish first.
      // Do not edit the draft or discard the next character the user types.
      if (defer) position.timer = setTimeout(focusChat, 0);
      else focusChat();
    }
    function write(edit) {
      close();
      locked = true;
      try {
        const error = ZW.applyEdit(input, edit);
        if (error) notify(error);
        return !error;
      } finally {
        locked = false;
        redraw();
      }
    }
    function toggle() {
      if (composing) return;
      const edit = ZW.actionEdit(
        input.value,
        input.selectionStart,
        input.selectionEnd,
        options.spacing !== false,
        autoGap,
        input.maxLength,
      );
      if (write(edit)) autoGap = edit?.autoGap ?? -1;
    }
    function cards() {
      return roster.cards();
    }
    function header(title) {
      const h = el('div', 'head');
      h.append(
        el('span', 'roster-title', title),
        btn(
          '닫기',
          '',
          () => returnToChat(),
          'close',
        ),
      );
      panel.replaceChildren(h);
      panel.hidden = false;
      panel.setAttribute('aria-label', title);
      return h;
    }
    function backToList() {
      const { search, matches, index, scroll } = menu;
      showList(search.value, matches[index], scroll, menu.quick);
    }
    function readCard(index) {
      const card = menu.matches[index];
      if (!card) return;
      const item = card.self || card.text ? card : ZW.detail(card);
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
        const move = (delta) => readCard((index + delta + total) % total);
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
    function biography(item) {
      const body = el('div', 'bio');
      body.setAttribute('tabindex', '0');
      body.setAttribute('role', 'region');
      body.setAttribute('aria-label', item.name + ' · ' + item.source);
      body.append(el('div', 'source', item.source));
      const split = ZW.readerSections(item);
      const formatted = el('div', 'formatted');
      const original = originalText(item);
      if (split.length) {
        // Keep the author's order, including unlabelled paragraphs and the opening metadata.
        for (const part of split) {
          const wide = Array.from(part.label).length > 5;
          const section = el('div', wide ? 'part stacked' : 'part');
          if (part.label) section.append(el('b', 'term', part.label));
          const items = ZW.bulletItems(part.body);
          if (items.length > 1) {
            const list = el('ul', 'description bullets');
            for (const value of items) list.append(el('li', 'bullet', value));
            section.append(list);
          } else if (part.body) section.append(el('div', 'description', part.body));
          formatted.append(section);
        }
        const switchView = btn('원문 보기', 'switch-view', () => {
          const raw = !formatted.hidden;
          formatted.hidden = raw;
          original.hidden = !raw;
          switchView.textContent = raw ? '항목별 보기' : '원문 보기';
          switchView.title = switchView.textContent;
          switchView.setAttribute('aria-label', switchView.textContent);
          body.scrollTop = 0;
        }, null, '원문 보기');
        original.hidden = true;
        body.querySelector('.source').append(switchView);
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
    function showList(query, selected, scroll, quick) {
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
      const back = btn('목록으로 돌아가기', 'back', () => {
        search.value = '';
        renderRows();
        search.focus({ preventScroll: true });
      }, 'left', '목록');
      top.prepend(back);
      const title = top.querySelector('.roster-title');
      title.setAttribute('aria-live', 'polite');
      menu = { search, rows, title, foot, back, quick, matches: [], index: 0 };
      panel.append(rows, foot);
      search.addEventListener('input', () => {
        if (menu?.search === search && !menu.reading) renderRows();
      });
      search.addEventListener('keydown', (e) => {
        if (menu?.search !== search || menu.reading || e.defaultPrevented) return;
        // A second slash in a fresh lookup writes one literal slash into the draft.
        if (menu.quick && !search.value && !e.ctrlKey &&
            ZW.isLookupKey(e, input.value, input.selectionStart, input.selectionEnd)) {
          e.preventDefault();
          e.stopImmediatePropagation();
          if (!e.repeat) write({ from: input.selectionStart, to: input.selectionEnd,
            text: '/', start: input.selectionStart + 1 });
          return;
        }
        const action = ZW.keyAction(e, true, false);
        if (!action) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        navigate(action);
      });
      renderRows(selected, scroll);
      search.focus({ preventScroll: true });
    }
    function renderRows(selected, scroll) {
      const { rows, search } = menu;
      const items = cards();
      const q = search.value.trim().toLowerCase();
      const player = options.player;
      const selfQuery = player && (q === '나' || q === '내');
      const byName = [];
      const byText = [];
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
      const hit = menu.quick && ZW.directMatch(matches, q);
      menu.back.hidden = !hit;
      rows.classList.toggle('direct', !!hit);
      if (hit) {
        const item = hit.self ? hit : ZW.detail(hit);
        if (!item.self) roster.read(item.name);
        menu.title.textContent = item.name;
        menu.foot.textContent = '↑ ↓ 스크롤　 Esc 채팅으로';
        const prior = menu.direct;
        if (!prior || prior.item.name !== item.name || prior.item.text !== item.text ||
            prior.item.source !== item.source) {
          const body = biography(item);
          rows.replaceChildren(body);
          menu.direct = { item, body };
        }
        redraw();
        return;
      }
      menu.direct = null;
      menu.title.textContent = '인물 도감 ' + items.length + (player ? ' · 나' : '');
      menu.foot.textContent = menu.quick && !search.value &&
        ZW.canStartLookup(input.value, input.selectionStart, input.selectionEnd)
        ? '이름으로 검색　 // → /　 Esc 채팅으로'
        : '↑ ↓ 이동　 Enter 상세 보기　 Esc 채팅으로';
      rows.replaceChildren();
      const quotes = ZW.recentLines(matches.filter((c) => !c.text).map((c) => c.name));
      matches.forEach((card, i) => {
        const item = card.self ? card : ZW.detail(card, quotes);
        const row = el('div', item.self ? 'row self' : 'row');
        const button = btn((item.self ? '내 설정' : item.name + ' 소개') + ' 보기', 'item', () =>
          readCard(i),
        );
        button.title = '';
        const copy = el('span', 'copy');
        const label = el('b', '', item.name);
        if (!item.self && roster.isNew(item.name)) label.append(el('em', 'badge', '새 인물'));
        const snippet = q && !item.self && card.text && !item.name.toLowerCase().includes(q)
          ? ZW.matchExcerpt(card.text, q) : '';
        const preview = snippet ? { label: '소개 일치', excerpt: snippet } : ZW.quickView(item);
        const basics = preview.hint;
        if (basics && basics !== preview.excerpt) label.append(el('em', 'basics', basics));
        if (item.self) label.append(el('em', '', item.source));
        if (preview.label !== '원문' || (!item.self && !basics)) label.append(el('em', 'cue', preview.label));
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
      const rows = panel.querySelectorAll('.row');
      rows.forEach((r, i) => r.classList.toggle('selected', i === menu.index));
      if (reveal) rows[menu.index]?.scrollIntoView({ block: 'nearest' });
    }
    function navigate(action) {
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
    function update() {
      if (locked) return;
      if (composing) {
        redraw();
        return;
      }
      if (autoGap >= 0 && input.value.slice(autoGap, autoGap + 2) !== ' *') autoGap = -1;
      close();
    }
    // Don't let bubbling events from the lookup field reach chat input handlers.
    for (const event of ['keydown', 'beforeinput', 'input', 'compositionstart', 'compositionupdate', 'compositionend'])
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
    const isEscape = (e) => e.key === 'Escape' || e.code === 'Escape';
    // Some IMEs swallow keydown. Also keep the matching keyup out of the
    // site's chat shortcuts, which can blur the newly focused textarea.
    on(window, 'keyup', (e) => {
      if (!isEscape(e)) return;
      const missedDown = menu && (e.target === host || e.target === input);
      if (!missedDown && !pendingReturn?.waitForKeyUp) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (missedDown) return returnToChat();
      pendingReturn.waitForKeyUp = false;
      focusChat();
    }, true);
    on(window, 'blur', cancelReturn);
    on(
      document,
      'keydown',
      (e) => {
        const inReader = menu && (e.target === host || e.target === input);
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
          navigate('Escape');
          return;
        }
        if (composing || e.isComposing || e.keyCode === 229) return;
        if (inReader && menu.reading) {
          if (e.target === input && e.key === 'Enter') {
            e.preventDefault();
            e.stopImmediatePropagation();
          }
          return;
        }
        if (e.target !== input || e.defaultPrevented) return;
        // Observe a normal send without consuming or replaying the key.
        if (!menu && e.key === 'Enter' && e.isTrusted && !e.repeat && !e.ctrlKey &&
            !e.altKey && !e.metaKey && !e.shiftKey && input.value.trim() &&
            document.activeElement === input) options.expectResume?.();
        if (options.advance && e.ctrlKey && e.key === 'Enter' &&
            !e.metaKey && !e.altKey && !e.shiftKey) {
          e.preventDefault();
          e.stopImmediatePropagation();
          if (menu || !e.isTrusted || e.repeat || input.value !== '') return;
          const button = ZW.advanceButton(input);
          if (!button) return notify('지금은 진행 버튼을 사용할 수 없어요.');
          const now = Date.now();
          if (now - lastAdvance < 800) return;
          lastAdvance = now;
          options.expectResume?.();
          button.click();
          return;
        }
        if (!menu && options.shortcuts &&
            ZW.isLookupKey(e, input.value, input.selectionStart, input.selectionEnd)) {
          e.preventDefault();
          e.stopImmediatePropagation();
          if (!e.repeat) openList(true);
          return;
        }
        const cancel =
          options.tab && !menu && !e.shiftKey && !e.altKey &&
          !e.ctrlKey &&
          !e.metaKey &&
          e.key === 'Backspace' &&
          ZW.isEmptyPair(input.value, input.selectionStart, input.selectionEnd);
        const action = cancel ? 'toggle' : ZW.keyAction(e, !!menu, options.tab);
        if (!action) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        if (action === 'toggle') {
          if (!e.repeat || cancel) toggle();
          return;
        }
        navigate(action);
      },
      true,
    );
    on(
      document,
      'pointerdown',
      (e) => {
        cancelReturn();
        if (e.target !== host && menu) close();
      },
      true,
    );
    on(document, 'focusin', (e) => {
      if (e.target !== host && e.target !== input) {
        cancelReturn();
        if (menu) close();
      }
    });
    on(document, 'pointerover', (e) => {
      tip.hidden = true;
      if (!options.hover || menu || !e.target.closest?.('[aria-label="Chat messages"]')) return;
      const target = e.target;
      const name =
        target.closest('button')?.querySelector('img[alt]')?.alt ||
        (target.childElementCount === 0 ? target.textContent.trim() : '');
      if (!name || name.length > 60) return;
      const match = cards().find((x) => x.name === name);
      if (!match) return;
      const card = ZW.detail(match);
      const line = el('div', 'line');
      const preview = ZW.quickView(card);
      const caption = card.source === '공개 소개' && preview.label !== card.source
        ? card.source + ' · ' + preview.label : card.source;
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
      lookup: (name) => openList(true, name),
      refresh,
      input,
      options,
      redraw,
      theme,
      close,
      notify,
      closeReader() { if (menu?.reading) returnToChat(); },
      destroy() {
        cancelReturn();
        roster.stop();
        controller.abort();
        clearTimeout(timer);
        host.remove();
      },
    };
  }
  ZW.mount = mount;
})();
