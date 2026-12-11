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
  // Return a minimal replacement. null means the operation would split existing markup.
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
  // Keep the public text for the reader. Normalization below is for display only.
  function publicIntro(source) {
    return source.split(/\r?\n/)
      .filter((line) => !/^\s*[-•·\s]*(?:비공개|공개하지 않음|비공개 설정)[.!\s]*$/.test(line))
      .join('\n').trim();
  }

  // Only exact headings qualify. Do not infer a relationship from another person's name.
  const personalityHeadings = ['성격과 말투', '성격 및 말투', '성격·말투', '성격/말투', '성격 & 말투'];
  const priority = [
    [...personalityHeadings, '성격', '성향'],
    ['역할', '직업', '포지션'],
    ['나와의 관계', '유저와의 관계'],
    ['특징', '특이사항', '특이 사항'],
    ['말투'],
    ['소속', '학교', '문파'],
  ];
  const known = [
    ...priority.flat(), '정보', '기본 정보', '인물 정보', '외모 및 복장', '실명', '활동명', '관계', '인간관계', '가족관계', '배경', '이름', '성별', '나이',
    '학년', '학년·반', '외모', '외형', '취미', '좋아하는 것', '싫어하는 것',
    '생일', '신장', '키', '몸무게', '체중', '기타', '설정', '소개',
  ].join('|');
  const heading = new RegExp('^(' + known + ')(?:\\s+[-–—]\\s+(.+))?$', 'u');
  const marked = new RegExp('^(?:\\*\\*|【|\\[)(' + known + ')[:：]?(?:\\*\\*|】|\\])\\s*[:：]?\\s*(.*)$', 'u');
  // Treat a named relationship as one field, even in a single-line profile.
  const field = new RegExp(
    '(?:^|[ \\t·•|])(' + known +
    '|[\\p{L}\\d]{1,24}(?:과의|와의|의)\\s*(?:관계|성격|역할|직업|특징|말투|소속|성향)|[\\p{L}\\d]{1,16})[ \\t]*[:：]', 'gu',
  );
  // Detect the shape of a heading separately from the choice of preview field.
  const cleanLine = (s) => s.replace(/[\u200B\uFEFF]/gu, '').trim();
  const divider = /^(?:-{3,}|\*{3,}|_{3,}|─{3,})$/u;
  const titleLike = (s) => s.length <= 24 &&
    /^[\p{L}][\p{L}\d /·&_-]*$/u.test(s) && !/(?:이다|한다|했다|였다|입니다|해요)$/u.test(s);
  const markupTitle = /^(?:#{1,6}\s+(.+?)|\*\*(.+?)\*\*|【(.+?)】|\[(.+?)\])$/u;
  const basicLine = /^(?:\d{1,3}\s*(?:살|세)\s*(?:\([^()\n]{1,15}\)|[초중고대]\d(?:학년)?)?|\d{1,3}\s*(?:살|세)?\s*[|｜]\s*(?:남|여|남성|여성|남자|여자)(?:\s*[|｜]\s*[^|｜\n]{1,18})?)$/u;
  function plainLine(raw) {
    return cleanLine(raw).replace(/^>\s*/u, '').replace(/^\*\*(.+)\*\*$/u, '$1').trim();
  }
  function basicInfo(text) {
    const first = plainLine((text || '').trim().split('\n', 1)[0]);
    return basicLine.test(first) ? first : '';
  }

  // HTML marks survive as line numbers only. Do not store HTML or reuse headings across plots.
  // For plain text require at least two different cards and two different following values.
  function withHeadings(cards) {
    const evidence = new Map();
    const separated = new Set();
    const candidates = cards.map(({ text = '', name }) => {
      const lines = text.split(/\r?\n/u).map(cleanLine);
      const hits = [];
      for (let i = 0; i < lines.length - 1; i++) {
        const label = lines[i];
        if (!titleLike(label) || label === name || label.length > 12) continue;
        const boundary = !i || !lines[i - 1] || divider.test(lines[i - 1]);
        if (!boundary && heading.test(lines[i - 1])) continue;
        let next = i + 1;
        while (next < lines.length && !lines[next]) next++;
        const value = lines[next];
        if (!value || divider.test(value) || heading.test(value) || label === value) continue;
        if (boundary) separated.add(label);
        if (!evidence.has(label)) evidence.set(label, new Map());
        evidence.get(label).set(name, value);
        hits.push([i, label]);
      }
      return hits;
    });
    const shared = new Set();
    for (const [label, values] of evidence) {
      // If the site removed blank lines, require a third independent card.
      const threshold = separated.has(label) ? 2 : 3;
      if (values.size >= threshold && new Set(values.values()).size >= 2) shared.add(label);
    }
    return cards.map((card, i) => {
      const lines = new Set(card.headings || []);
      for (const [line, label] of candidates[i]) if (shared.has(label)) lines.add(line);
      return lines.size ? { ...card, headings: [...lines] } : card;
    });
  }

  // A colon supplies a clear boundary even for a title we have never seen.
  // Without it, require a complete known title, not a prefix like "성격은".
  const icon = /[\p{So}\p{Sk}•‣※][\p{So}\p{Sk}\uFE0F\u200D•‣※]{0,11}[ \t]*/gu;
  const colonTitle = /^(?:\*\*)?(\p{L}[\p{L}\d \t·/&／_-]{0,39}?)(?:\*\*)?[ \t]*[:：](?:\*\*)?/u;
  const bareTitle = new RegExp(
    '^(?:\\*\\*)?(' + known + '|성별[/／]나이)(?:\\*\\*)?(?=\\s|[-–—]|$)', 'u',
  );
  function iconFields(line) {
    const markers = [...line.matchAll(icon)];
    if (!markers.length || markers[0].index !== 0) return [];
    const parts = [];
    let start = 0;
    for (const [i, marker] of markers.entries()) {
      const offset = marker.index + marker[0].length;
      const segment = line.slice(offset, markers[i + 1]?.index);
      const key = colonTitle.exec(segment) || bareTitle.exec(segment);
      if (!key) {
        if (!i) return [];
        continue; // Ordinary symbols in a value stay in the text slice.
      }
      if (parts.length) parts.at(-1).body = line.slice(start, marker.index).trim();
      parts.push({ label: key[1].trim(), body: '' });
      start = offset + key[0].length;
    }
    parts.at(-1).body = line.slice(start).trim();
    return parts;
  }

  // Only a leading bullet starts a list. Preserve negative numbers and internal hyphens.
  function bulletItems(body) {
    const prefix = /^[-•‣–—][ \t]*(?=\p{L})/u;
    const trimmed = body.trim();
    if (!prefix.test(trimmed)) return [];
    return trimmed.replace(prefix, '').split(/\s+[-•‣–—][ \t]*(?=\p{L})/u);
  }

  function sections(text, headings = []) {
    const parts = [];
    const hints = new Set(headings);
    const lines = text.split(/\r?\n/u);
    function add(label, body) {
      parts.push({ label, body });
    }
    let gap = false;
    for (const [index, raw] of lines.entries()) {
      const line = cleanLine(raw).replace(/^학년\s*[./·]\s*반(?=\s*[:：]|$)/u, '학년·반');
      if (!line || divider.test(line)) {
        gap = true;
        continue;
      }
      const decorated = iconFields(line);
      if (decorated.length) {
        gap = false;
        parts.push(...decorated);
        continue;
      }
      const afterGap = gap;
      gap = false;
      const stripped = line.replace(/^(?:#{1,6}\s*|[-•·]\s+)/u, '');
      const title = marked.exec(stripped) || heading.exec(stripped);
      if (title) {
        add(title[1], title[2] || '');
        continue;
      }
      const styled = markupTitle.exec(line);
      const label = styled ? styled.slice(1).find(Boolean).replace(/[:：]$/u, '').trim() : line;
      if ((styled || hints.has(index)) && titleLike(label) && index < lines.length - 1) {
        add(label, '');
        continue;
      }
      // A compound key must not collapse to the last word before the colon.
      const compound = /^([\p{L}\d][\p{L}\d ·/／&_-]{0,38}?)\s*[:：]\s*(.*)$/u.exec(stripped);
      const fields = [...stripped.matchAll(field)];
      const isCompound = compound && (
        /[/／]|(?:을|를|에|에게|에게서|에서|와|과)\s+\S+\s+/u.test(compound[1]) ||
        /(?:의|와|과|대한|보는)\s*(?:관계|성격|역할|직업|특징|말투|소속|성향)$/u.test(compound[1])
      );
      if (compound && (!fields.length || (fields[0].index && isCompound))) {
        add(compound[1], compound[2]);
      } else if (fields.length) {
        if (fields[0].index) add('', stripped.slice(0, fields[0].index).replace(/[·•|]\s*$/u, ''));
        fields.forEach((m, i) => add(m[1], stripped.slice(m.index + m[0].length, fields[i + 1]?.index)));
      } else {
        const previous = parts.at(-1);
        const content = plainLine(raw);
        // An unclassified paragraph is independent. Never attach it to the previous heading.
        if (!previous || (afterGap && previous.body.trim() && previous.label)) add('', content);
        else previous.body += (afterGap ? '\n\n' : '\n') + content;
      }
    }
    return parts.map(({ label, body }) => ({ label, body: body.trim().replace(/\s+[·•|]$/u, '') }));
  }
  function sentences(text) {
    return text.split(/(?:\n+|(?<=[.!?。？！])\s+|(?<=다\.)(?=[가-힣]))/u)
      .map((s) => s.trim().replace(/^[-•·*]\s+/u, ''))
      .filter(Boolean);
  }

  function shorten(sentence, limit = 58) {
    const chars = Array.from(sentence);
    if (chars.length <= limit) return sentence;
    const prefix = chars.slice(0, limit - 1).join('');
    const stop = prefix.lastIndexOf(' ');
    return (stop > prefix.length / 2 ? prefix.slice(0, stop) : prefix).trimEnd() + '…';
  }

  function extract(body, pair = false) {
    const items = pair ? bulletItems(body) : [];
    if (items.length > 1) {
      const two = items.slice(0, 2).join(' · ');
      return Array.from(two).length <= 58 ? two : shorten(items[0]);
    }
    if (items.length === 1) body = items[0];
    const content = pair ? body.split(/(?:^|\s)[가-힣]{2,12}[-–—]\s/u)[0] : body;
    const [first = '', second] = sentences(content);
    const both = first + ' ' + second;
    return pair && second && Array.from(both).length <= 58 ? both : shorten(first);
  }

  // Reject whole metadata lines only. Never strip fragments from narrative sentences.
  function metadata(line, name) {
    const value = line.replace(/[.。]$/u, '').trim();
    if (value === name || basicLine.test(value)) return true;
    // A separate full name can precede the age line in a profile.
    const specs = /(?:남성|여성|남자|여자|남|여)|(?:만\s*)?\d+(?:\.\d+)?\s*(?:세|살|cm|kg|㎝|㎏|센티|킬로)/giu;
    if (!name || !value.startsWith(name + ' ')) {
      return !value.replace(specs, '').replace(/[\s,·/|()，\\]+/gu, '');
    }
    const suffix = value.slice(name.length).trim();
    const tail = suffix.replace(specs, '').replace(/[\s,·/|()，\\]+/gu, '');
    return !tail || (/[\d]/u.test(suffix) && /^[\p{L}·-]{1,16}$/u.test(tail));
  }

  const unavailable = /^(?:없음|미상|비공개|[-?]+)[.]?$/u;
  function overview(card, parsed) {
    const { text = '', name = '', source } = card;
    if (source === '최근 대사') {
      const line = extract(text.replace(/^“|”$/gu, ''));
      return { label: source, excerpt: '“' + line + '”' };
    }
    if (source === '자동 등록') return { label: source, excerpt: text };
    const parts = parsed || sections(text, card.headings);
    for (const group of priority) {
      for (const label of group) {
        const part = parts.find((p) => p.label === label && p.body && !unavailable.test(p.body));
        if (!part) continue;
        // The first bullet often contains both personality and speech style.
        const excerpt = personalityHeadings.includes(label)
          ? extract(part.body.split('\n')[0]) : extract(part.body, true);
        if (excerpt) return { label, excerpt };
      }
    }
    for (const part of parts) {
      if (!['', '소개', '기타', '배경', '설정', '취미', '좋아하는 것'].includes(part.label)) continue;
      const lines = sentences(part.body);
      const line = lines.find((s, i) => {
        if (metadata(s, name) || /^#{1,6}\s/u.test(s)) return false;
        const next = lines[i + 1];
        return !(name && s.startsWith(name + ' ') && /^[\p{L}·-]{1,16}$/u.test(s.slice(name.length + 1))
          && next && metadata(next, '') && /\d/u.test(next));
      });
      if (line) return { label: part.label || '원문', excerpt: shorten(line) };
    }
    // Prose sometimes continues below an age or appearance field.
    for (const part of parts) {
      if (!/^(이름|나이|성별|키|신장|몸무게|체중|외형|외모)$/u.test(part.label)) continue;
      const lines = sentences(part.body);
      const prose = lines.slice(1).find((s) => !metadata(s, name) && !/관계\s*[:：]/u.test(s));
      if (prose) return { label: '원문', excerpt: shorten(prose) };
    }
    return { label: '공개 소개', excerpt: '소개 전체 보기' };
  }

  // Preview and reader are independent. One useful field can make a good
  // preview even when the whole introduction is better read as prose.
  function structured(parts) {
    const labels = new Set();
    for (const [index, { label, body }] of parts.entries()) {
      if (!label && index === 0) continue; // optional opening line
      if (!label || !body || labels.has(label) || !titleLike(label)) return false;
      labels.add(label);
    }
    return labels.size >= 2;
  }

  function readerSections(card) {
    if (card.source === '최근 대사' || card.source === '자동 등록' || card.layout?.list?.length)
      return [];
    const parts = sections(card.text || '', card.headings);
    return structured(parts) ? parts : [];
  }

  // A single short, explicit role helps tell similar personalities apart.
  // Do not shorten it or lift a relationship out of someone else's bio.
  function quickView(card) {
    const parts = card.source === '공개 소개' ? sections(card.text || '', card.headings) : undefined;
    const preview = overview(card, parts);
    if (!parts) return preview;
    // For uncertain fields keep the whole source line, not an isolated fragment.
    const clear = structured(parts);
    if (!clear && (preview.label === '공개 소개' || preview.label === '원문') &&
        parts.some((p) => p.label && !heading.test(p.label))) {
      const titles = new Set(parts.map((p) => p.label).filter(Boolean));
      const raw = sentences(card.text).find((line) =>
        !metadata(line, card.name) && !titles.has(plainLine(line)) &&
        !heading.test(line) && !/^#{1,6}\s/u.test(line) && !divider.test(line));
      if (raw) return { label: '원문', excerpt: shorten(raw) };
    }
    let hint = basicInfo(card.text);
    if (priority[0].includes(preview.label) && clear) {
      const role = parts.find(({ label, body }) =>
        priority[1].includes(label) && Array.from(body).length <= 14 &&
        !body.includes('\n') && !preview.excerpt.includes(body) && !unavailable.test(body));
      if (role) hint = role.body;
    }
    return { ...preview, hint };
  }

  // Search a visible introduction without treating the term as the owner's role.
  function matchExcerpt(text, query) {
    const line = text.split(/\r?\n/).find((s) => s.toLowerCase().includes(query));
    if (line === undefined) return '';
    const index = line.toLowerCase().indexOf(query);
    // Case folding can change UTF-16 length. Count original code points for context.
    const chars = Array.from(line);
    let start = 0;
    let offset = 0;
    while (start < chars.length) {
      offset += chars[start].toLowerCase().length;
      if (offset > index) break;
      start++;
    }
    return shorten((start > 18 ? '…' : '') + chars.slice(Math.max(0, start - 18)).join(''));
  }
  // Only a declared name identifies a character. A mention in prose is a search hit.
  function directMatch(matches, query) {
    if (!query) return;
    const exact = matches.filter((card) => {
      if (card.name.trim().toLowerCase() === query) return true;
      if (card.self) return query === '나' || query === '내';
      if (card.source !== '공개 소개' || !card.text) return false;
      return sections(card.text, card.headings).some(({ label, body }) =>
        ['이름', '실명', '활동명'].includes(label) && body.toLowerCase() === query);
    });
    if (exact.length === 1) return exact[0];
  }

  function combine(profile, speakers) {
    const cards = new Map();
    for (const name of speakers) cards.set(name, { name, text: '', source: '대화 중' });
    for (const card of profile) cards.set(card.name, { ...card, source: '공개 소개' });
    return [...cards.values()];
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
  globalThis.ZW = {
    pairs,
    currentSpan,
    toggle,
    actionEdit,
    isEmptyPair,
    canStartLookup,
    isLookupKey,
    splitDialogue,
    publicIntro,
    basicInfo,
    withHeadings,
    sections,
    bulletItems,
    matchExcerpt,
    overview,
    quickView,
    readerSections,
    directMatch,
    combine,
    keyAction,
  };
})();
