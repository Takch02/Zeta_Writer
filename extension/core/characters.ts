import type { Card } from '../types';

type Section = { label: string; body: string };
type Preview = { label: string; excerpt: string; hint?: string };
// Character descriptions, matching and excerpts. No DOM or storage calls.
// Keep the public text for the reader. Normalization below is for display only.
function publicIntro(source: string) {
  return source
    .split(/\r?\n/)
    .filter((line) => !/^\s*[-•·\s]*(?:비공개|공개하지 않음|비공개 설정)[.!\s]*$/.test(line))
    .join('\n')
    .trim();
}

// Only exact headings qualify. Do not infer a relationship from another person's name.
const personalityHeadings = [
  '성격과 말투',
  '성격 및 말투',
  '성격·말투',
  '성격/말투',
  '성격 & 말투',
];
const priority = [
  [...personalityHeadings, '성격', '성향'],
  ['역할', '직업', '포지션'],
  ['나와의 관계', '유저와의 관계'],
  ['특징', '특이사항', '특이 사항'],
  ['말투'],
  ['소속', '소속 및 신분', '학교', '문파'],
];
const fieldNames = [
  ...priority.flat(),
  '정보',
  '기본 정보',
  '인물 정보',
  '외모 및 복장',
  '실명',
  '활동명',
  '관계',
  '인간관계',
  '가족관계',
  '배경',
  '이름',
  '성별',
  '나이',
  '학년',
  '학년·반',
  '외모',
  '외형',
  '취미',
  '좋아하는 것',
  '싫어하는 것',
  '생일',
  '신장',
  '키',
  '몸무게',
  '체중',
  '기타',
  '설정',
  '소개',
];
const known = fieldNames.join('|');
// Normalize only the heading candidate. Never normalize the author's prose.
const nameByKey = new Map<string, string>();
for (const name of fieldNames) {
  const key = name.replace(/\s/g, '');
  if (!nameByKey.has(key)) nameByKey.set(key, name);
}
function canonicalTitle(candidate: string) {
  return nameByKey.get(candidate.replace(/\s/g, '')) ?? candidate.trim();
}
const heading = new RegExp('^(' + known + ')(?:\\s+[-–—]\\s+(.+))?$', 'u');
const marked = /^(?:\*\*([^*]+?)\*\*|【([^】]+)】|\[([^\]]+)\])\s*[:：]?\s*(.*)$/u;
function markedField(line: string): Section | undefined {
  const match = marked.exec(line);
  if (!match) return;
  const label = canonicalTitle((match[1] || match[2] || match[3]).replace(/[:：]$/u, ''));
  if (heading.test(label)) return { label, body: match[4] };
}
// Treat a named relationship as one field, even in a single-line profile.
const field = new RegExp(
  '(?:^|[ \\t·•|])(' +
    known +
    '|[\\p{L}\\d]{1,24}(?:과의|와의|의)\\s*(?:관계|성격|역할|직업|특징|말투|소속|성향)|[\\p{L}\\d]{1,16})[ \\t]*[:：]',
  'gu',
);
// Detect the shape of a heading separately from the choice of preview field.
const cleanLine = (s: string) => s.replace(/[\u200B\uFEFF]/gu, '').trim();
const divider = /^(?:-{3,}|\*{3,}|_{3,}|─{3,})$/u;
const titleLike = (s: string) =>
  s.length <= 24 &&
  /^[\p{L}][\p{L}\d /·&_-]*$/u.test(s) &&
  !/(?:이다|한다|했다|였다|입니다|해요)$/u.test(s);
const markupTitle = /^(?:#{1,6}\s+(.+?)|\*\*(.+?)\*\*|【(.+?)】|\[(.+?)\])$/u;
const basicLine =
  /^(?:\d{1,3}\s*(?:살|세)\s*(?:\([^()\n]{1,15}\)|[초중고대]\d(?:학년)?)?|\d{1,3}\s*(?:살|세)?\s*[|｜]\s*(?:남|여|남성|여성|남자|여자)(?:\s*[|｜]\s*[^|｜\n]{1,18})?)$/u;
function plainLine(raw: string) {
  return cleanLine(raw)
    .replace(/^>\s*/u, '')
    .replace(/^\*\*(.+)\*\*$/u, '$1')
    .trim();
}
function basicInfo(text: string) {
  const first = plainLine((text || '').trim().split('\n', 1)[0]);
  return basicLine.test(first) ? first : '';
}

// HTML marks survive as line numbers only. Do not store HTML or reuse headings across plots.
// For plain text require at least two different cards and two different following values.
function withHeadings(cards: Card[]) {
  const evidence = new Map<string, Map<string, string>>();
  const separated = new Set();
  const candidates = cards.map(({ text = '', name }) => {
    const lines = text.split(/\r?\n/u).map(cleanLine);
    const hits: [number, string][] = [];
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
      evidence.get(label)!.set(name, value);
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
  '^(?:\\*\\*)?(' + known + '|성별[/／]나이)(?:\\*\\*)?(?=\\s|[-–—]|$)',
  'u',
);
function iconFields(line: string) {
  const markers = [...line.matchAll(icon)];
  if (!markers.length || markers[0].index !== 0) return [];
  const parts: Section[] = [];
  let start = 0;
  for (const [i, marker] of markers.entries()) {
    const offset = marker.index + marker[0].length;
    const segment = line.slice(offset, markers[i + 1]?.index);
    const wrapped = markedField(segment);
    const key = colonTitle.exec(segment) || bareTitle.exec(segment);
    if (!wrapped && !key) {
      if (!i) return [];
      continue; // Ordinary symbols in a value stay in the text slice.
    }
    if (parts.length) parts.at(-1)!.body = line.slice(start, marker.index).trim();
    const label = wrapped?.label ?? canonicalTitle(key![1]);
    parts.push({ label, body: '' });
    start = offset + (wrapped ? segment.length - wrapped.body.length : key![0].length);
  }
  parts.at(-1)!.body = line.slice(start).trim();
  return parts;
}

// Only a leading bullet starts a list. Preserve negative numbers and internal hyphens.
function bulletItems(body: string) {
  const prefix = /^[-•‣–—][ \t]*(?=\p{L})/u;
  const trimmed = body.trim();
  if (!prefix.test(trimmed)) return [];
  return trimmed.replace(prefix, '').split(/\s+[-•‣–—][ \t]*(?=\p{L})/u);
}

// Look past leading decoration only when the remainder identifies a field.
function headingCandidate(line: string) {
  const candidate = line.replace(/^(?:#{1,6}|>|[-–—•·‣])\s*/u, '');
  return colonTitle.test(candidate) || marked.test(candidate) || heading.test(candidate)
    ? candidate
    : line;
}

function sections(text: string, headings: number[] = []) {
  const parts: Section[] = [];
  const hints = new Set(headings);
  const lines = text.split(/\r?\n/u);
  function add(label: string, body: string) {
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
    const stripped = headingCandidate(line);
    const wrapped = markedField(stripped);
    const title = heading.exec(stripped);
    if (wrapped) {
      parts.push(wrapped);
      continue;
    }
    if (title) {
      add(title[1], title[2] || '');
      continue;
    }
    const styled = markupTitle.exec(line);
    const label = styled
      ? styled
          .slice(1)
          .find(Boolean)!
          .replace(/[:：]$/u, '')
          .trim()
      : line;
    if ((styled || hints.has(index)) && titleLike(label) && index < lines.length - 1) {
      add(label, '');
      continue;
    }
    // A compound key must not collapse to the last word before the colon.
    const compound = /^([\p{L}\d][\p{L}\d ·/／&_-]{0,38}?)\s*[:：]\s*(.*)$/u.exec(stripped);
    const fields = [...stripped.matchAll(field)].filter(m => /\p{L}/u.test(m[1]));
    const prefix = fields[0]?.index ? stripped.slice(0, fields[0].index).trim() : '';
    // A separator inside an unfamiliar compound heading's value does not
    // tell us whether the following traits still describe the same person.
    const unknownCompound = compound && /\s/u.test(compound[1]) &&
      !heading.test(canonicalTitle(compound[1]));
    if (compound && (!fields.length || (prefix && !metadata(prefix, '')) || (!prefix && unknownCompound))) {
      add(compound[1], compound[2]);
    } else if (fields.length) {
      if (fields[0].index) add('', stripped.slice(0, fields[0].index).replace(/[·•|]\s*$/u, ''));
      fields.forEach((m, i) =>
        add(m[1], stripped.slice(m.index + m[0].length, fields[i + 1]?.index)),
      );
    } else {
      const previous = parts.at(-1);
      const content = plainLine(raw);
      // An unclassified paragraph is independent. Never attach it to the previous heading.
      if (!previous || (previous.label && previous.body.trim() &&
          (afterGap || unavailable.test(previous.body.trim())))) add('', content);
      else previous.body += (afterGap ? '\n\n' : '\n') + content;
    }
  }
  return parts.map(({ label, body }) => ({ label: canonicalTitle(label), body: body.trim().replace(/\s+[·•|]$/u, '') }));
}
function sentences(text: string) {
  return text
    .split(/(?:\n+|(?<=[.!?。？！])\s+|(?<=다\.)(?=[가-힣]))/u)
    .map((s: string) => s.trim().replace(/^[-•·*]\s+/u, ''))
    .filter(Boolean);
}

function shorten(sentence: string, limit = 58) {
  const chars = Array.from(sentence);
  if (chars.length <= limit) return sentence;
  const prefix = chars.slice(0, limit - 1).join('');
  const stop = prefix.lastIndexOf(' ');
  return (stop > prefix.length / 2 ? prefix.slice(0, stop) : prefix).trimEnd() + '…';
}

function extract(body: string, pair = false) {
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
function metadata(line: string, name: string) {
  const value = line.replace(/[.。]$/u, '').trim();
  if (value === name || basicLine.test(value)) return true;
  // A separate full name can precede the age line in a profile.
  const specs =
    /(?:남성|여성|남자|여자|남|여)|(?:만\s*)?\d+(?:\.\d+)?\s*(?:세|살|cm|kg|㎝|㎏|센티|킬로)/giu;
  if (!name || !value.startsWith(name + ' ')) {
    return !value.replace(specs, '').replace(/[\s,·/|()，\\]+/gu, '');
  }
  const suffix = value.slice(name.length).trim();
  const tail = suffix.replace(specs, '').replace(/[\s,·/|()，\\]+/gu, '');
  return !tail || (/[\d]/u.test(suffix) && /^[\p{L}·-]{1,16}$/u.test(tail));
}

const unavailable = /^(?:없음|미상|비공개|[-?]+)[.]?$/u;
// Choose only an unambiguous value. A repeated heading may describe different timelines.
function explicitPreview(parts: Section[]): Preview | undefined {
  const values = new Map<string, Set<string>>();
  for (const { label, body } of parts) {
    if (!label || !body || unavailable.test(body)) continue;
    if (!values.has(label)) values.set(label, new Set());
    values.get(label)!.add(body);
  }
  for (const group of priority) {
    for (const label of group) {
      const choices = values.get(label);
      if (choices?.size !== 1) continue;
      const [body] = choices;
      const excerpt = personalityHeadings.includes(label)
        ? extract(body.split('\n')[0])
        : extract(body, true);
      if (excerpt && !unavailable.test(excerpt)) return { label, excerpt };
    }
  }
}

function descriptiveLine(line: string, name: string) {
  return !metadata(line, name) && !unavailable.test(line) && !heading.test(line) &&
    !divider.test(line) && !/^#{1,6}\s/u.test(line) && /[\p{L}\d]/u.test(line);
}

function overview(card: Card, parsed?: Section[]): Preview {
  const { text = '', name = '', source } = card;
  if (source === '최근 대사') {
    const line = extract(text.replace(/^“|”$/gu, ''));
    return { label: source, excerpt: '“' + line + '”' };
  }
  if (source === '자동 등록') return { label: source, excerpt: text };
  const parts = parsed || sections(text, card.headings);
  const explicit = explicitPreview(parts);
  if (explicit) return explicit;
  for (const part of parts) {
    if (!['', '소개', '기타', '배경', '설정', '취미', '좋아하는 것'].includes(part.label)) continue;
    const lines = sentences(part.body);
    const line = lines.find((s, i) => {
      if (!descriptiveLine(s, name)) return false;
      const next = lines[i + 1];
      return !(
        name &&
        s.startsWith(name + ' ') &&
        /^[\p{L}·-]{1,16}$/u.test(s.slice(name.length + 1)) &&
        next &&
        metadata(next, '') &&
        /\d/u.test(next)
      );
    });
    if (line) return { label: part.label || '원문', excerpt: shorten(line) };
  }
  // Only known metadata can safely lend its following prose to this character.
  for (const part of parts) {
    const lines = sentences(part.body);
    const profileField = /^(이름|나이|성별|키|신장|몸무게|체중|외형|외모)$/u.test(part.label);
    if (!profileField && !['기본 정보', '정보', '인물 정보', '별호', '별명'].includes(part.label)) continue;
    const start = profileField ? 0 : lines.findIndex((line) => basicLine.test(line));
    if (start < 0) continue;
    const prose = lines.slice(start + 1).find((s) => descriptiveLine(s, name) && !/관계\s*[:：]/u.test(s));
    if (prose) return { label: '원문', excerpt: shorten(prose) };
  }
  return { label: '공개 소개', excerpt: '소개 전체 보기' };
}

// Preview and reader are independent. One useful field can make a good
// preview even when the whole introduction is better read as prose.
function structured(parts: Section[]) {
  const labels = new Set();
  for (const [index, { label, body }] of parts.entries()) {
    if (!label && index === 0) continue; // optional opening line
    if (!label || !body || labels.has(label) || !titleLike(label)) return false;
    labels.add(label);
  }
  return labels.size >= 2;
}

function readerSections(card: Card) {
  if (card.source === '최근 대사' || card.source === '자동 등록' || card.layout?.list?.length)
    return [];
  const parts = sections(card.text || '', card.headings);
  return structured(parts) ? parts : [];
}

// A single short, explicit role helps tell similar personalities apart.
// Do not shorten it or lift a relationship out of someone else's bio.
function quickView(card: Card): Preview {
  const parts = card.source === '공개 소개' ? sections(card.text || '', card.headings) : undefined;
  const preview = overview(card, parts);
  if (!parts) return preview;
  // Unknown fields are a last resort. Keep the label with its value so a
  // relationship or quote cannot be mistaken for the character's own role.
  const clear = structured(parts);
  if (preview.label === '공개 소개') {
    const unknown = parts.find(({ label, body }) =>
      label && !heading.test(label) && body && !unavailable.test(body));
    if (unknown) {
      const [value, next] = unknown.body.split('\n', 2);
      if (basicLine.test(value) && next) {
        return { label: '원문', excerpt: shorten(unknown.label + ': ' + value + ' · ' + next) };
      }
      for (const line of card.text.split(/\r?\n/u)) {
        const start = line.indexOf(unknown.label);
        if (start < 0) continue;
        const end = line.indexOf(value, start + unknown.label.length);
        if (end >= 0) return { label: '원문', excerpt: shorten(line.slice(start, end + value.length)) };
      }
      return { label: '원문', excerpt: shorten(unknown.label + ' · ' + value) };
    }
  }
  let hint = basicInfo(card.text);
  if (priority[0].includes(preview.label) && clear) {
    const role = parts.find(
      ({ label, body }) =>
        priority[1].includes(label) &&
        Array.from(body).length <= 14 &&
        !body.includes('\n') &&
        !preview.excerpt.includes(body) &&
        !unavailable.test(body),
    );
    if (role) hint = role.body;
  }
  return { ...preview, hint };
}

function lookupKey(value: string) {
  return cleanLine(value).toLowerCase();
}

// Search a visible introduction without treating the term as the owner's role.
function matchExcerpt(text: string, query: string) {
  const line = text.split(/\r?\n/).map(cleanLine).find(s => s.toLowerCase().includes(query));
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
function directMatch(matches: Card[], query: string) {
  const q = lookupKey(query);
  if (!q) return;
  const exact = matches.filter(card => lookupKey(card.name) === q ||
    (card.self && (q === '나' || q === '내')));
  if (exact.length) return exact.length === 1 ? exact[0] : undefined;

  const partial = matches.filter(card => lookupKey(card.name).includes(q));
  if (partial.length) return partial.length === 1 ? partial[0] : undefined;

  // Only consult aliases when the displayed names give no candidates.
  const aliases = matches.filter(card =>
    !card.self && card.source === '공개 소개' && card.text &&
    sections(card.text, card.headings).some(({ label, body }) =>
      ['이름', '실명', '활동명'].includes(label) && lookupKey(body) === q));
  if (aliases.length === 1) return aliases[0];
}

function combine(profile: Card[], speakers: Iterable<string>) {
  const cards = new Map<string, Card>();
  for (const name of speakers) cards.set(name, { name, text: '', source: '대화 중' });
  for (const card of profile) cards.set(card.name, { ...card, source: '공개 소개' });
  return [...cards.values()];
}

export {
  publicIntro,
  basicInfo,
  withHeadings,
  sections,
  bulletItems,
  lookupKey,
  matchExcerpt,
  overview,
  quickView,
  readerSections,
  directMatch,
  combine,
};
