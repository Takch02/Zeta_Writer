// Pure text operations. Offsets are UTF-16, just like textarea.selectionStart.
(() => {
  function pairs(value) {
    const spans = [];
    let open = -1;
    for (let i = 0; i < value.length; i++) {
      if (value[i] !== '*' || value[i - 1] === '\\') continue;
      if (open >= 0) {
        spans.push([open, i]);
        open = -1;
      } else open = i;
    }
    return { spans, open };
  }
  function currentSpan(value, cursor) {
    return pairs(value).spans.find(([a, b]) => a < cursor && cursor <= b);
  }
  /**
   * Offsets use the textarea's UTF-16 indices. A move changes only the caret.
   * @typedef {{start: number, end?: number}} Caret
   * @typedef {Caret & {from: number, to: number, text: string, autoGap?: number}} Replacement
   * @typedef {Caret | Replacement} Edit
   */
  /** @returns {Edit | null} null when the selection splits existing markup. */
  function toggle(value, start, end = start) {
    const { spans, open } = pairs(value);
    const inside = currentSpan(value, start);
    if (start !== end) {
      // A drag may include both markers or just the entire text between them.
      const chosen = spans.find(
        ([a, b]) => (a === start && b + 1 === end) || (a + 1 === start && b === end),
      );
      if (chosen) {
        const [a, b] = chosen;
        return { from: a, to: b + 1, text: value.slice(a + 1, b), start: a, end: b - 1 };
      }
      if (inside || (open >= 0 && start > open) || value.slice(start, end).includes('*')) return null;
      // Neither marker can be escaped under the same rules used by pairs().
      if (value[start - 1] === '\\' || value[end - 1] === '\\') return null;
      return { from: start, to: end, text: '*' + value.slice(start, end) + '*', start: end + 2 };
    }
    if (inside) {
      const [a, b] = inside;
      return b === a + 1 ? { from: a, to: b + 1, text: '', start: a } : { start: b + 1 };
    }
    if (value[start - 1] === '\\') return null;
    if (open >= 0 && open < start) return { from: start, to: start, text: '*', start: start + 1 };
    return { from: start, to: start, text: '**', start: start + 1 };
  }
  // Tab inserts both marks before typing. Enter remains entirely under the site's control.
  /** @returns {Edit | null} */
  function actionEdit(value, start, end, spacing, autoGap = -1, limit = -1) {
    const edit = toggle(value, start, end);
    if (!edit || start !== end) return edit;
    const span = currentSpan(value, start);
    if (span && edit.text === '' && span[0] === autoGap + 1 && value[autoGap] === ' ') {
      // Cancel only the extra space that was inserted with this pair.
      return { ...edit, from: autoGap, start: autoGap };
    }
    if (!spacing) return edit;
    const fits = (n) => limit < 0 || value.length + n <= limit;
    const atEnd = start === value.length;
    if (atEnd && edit.text === '**' && start && !/\s$/.test(value) && fits(3)) {
      return { ...edit, text: ' **', start: start + 2, autoGap: start };
    }
    if (!span || start !== span[1] || edit.text !== undefined) return edit;
    const after = span[1] + 1;
    if (value[after] === ' ') return { start: after + 1 };
    if (after === value.length && fits(1)) {
      return { from: after, to: after, text: ' ', start: after + 1 };
    }
    return edit;
  }

  function isEmptyPair(value, start, end) {
    if (start !== end || value[start - 1] !== '*' || value[start] !== '*') return false;
    const span = currentSpan(value, start);
    return !!span && span[1] === span[0] + 1;
  }

  // Keep punctuation in URLs, dates, fractions and selections intact.
  function canStartLookup(value, start, end) {
    return start === end && (start === 0 || /\s/u.test(value[start - 1]));
  }
  function isLookupKey(event, value = '', start = 0, end = start) {
    if (event.metaKey || event.altKey || event.shiftKey || event.isComposing || event.keyCode === 229)
      return false;
    if (event.ctrlKey) return event.code === 'Slash' || event.key === '/';
    return event.key === '/' && canStartLookup(value, start, end);
  }
  function splitDialogue(value) {
    let pos = 0;
    const parts = [];
    for (const [a, b] of pairs(value).spans) {
      if (a > pos) parts.push({ text: value.slice(pos, a) });
      parts.push({ action: true, text: value.slice(a + 1, b) || '지문 입력' });
      pos = b + 1;
    }
    if (pos < value.length) parts.push({ text: value.slice(pos) });
    return parts;
  }
  function keyAction(event, menu, tabEnabled) {
    if (
      event.isComposing ||
      event.keyCode === 229 ||
      event.altKey ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey
    )
      return;
    if (menu)
      return ['Escape', 'ArrowUp', 'ArrowDown', 'Enter'].includes(event.key) ? event.key : undefined;
    if (event.key === 'Tab' && tabEnabled) return 'toggle';
  }
  // Shared by Chrome content scripts and the standalone demo in script order.
  globalThis.ZW = {
    pairs, currentSpan, toggle, actionEdit, isEmptyPair, splitDialogue,
    canStartLookup, isLookupKey, keyAction,
  };
})();
