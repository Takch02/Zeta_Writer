import type { Edit } from '../types';

function findInput(doc = document) {
  const inputs = [...doc.querySelectorAll('textarea')].filter(
    (t) =>
      !t.readOnly &&
      !t.disabled &&
      t.getBoundingClientRect().width > 60 &&
      !t.closest('[role="dialog"], dialog') &&
      getComputedStyle(t).visibility !== 'hidden',
  );
  const exact = inputs.filter((t) => t.placeholder === '내용 입력하기');
  if (exact.length === 1) return exact[0];
  if (
    inputs.length === 1 &&
    doc.querySelector('[aria-label="Chat messages"]') &&
    /메시지 입력|대화 입력|내용을 입력|type a message|send a message|メッセージを入力/i.test(
      inputs[0].placeholder,
    )
  )
    return inputs[0];
}
const log = '[aria-label="Chat messages"]';
// Only consider a designated speaker or an avatar. Do not mine dialogue for names.
const speakerLabels = [
  '[data-speaker-name]',
  '[data-character-name]',
  '[data-testid="speaker-name"]',
  '[data-testid="character-name"]',
  '[data-role="speaker-name"]',
  '.speaker-name',
  '.character-name',
  '.message > div > b:first-child:has(+ p)',
];
const labels = speakerLabels.map((selector) => log + ' ' + selector).join(',');
function speakerRows(doc = document) {
  const rows: { name: string; body: HTMLElement | null | undefined; node: Element }[] = [];
  const add = (raw: string | null, body: Element | null | undefined, node: Element) => {
    const name = raw?.trim();
    if (
      !name ||
      name.length > 60 ||
      /[\r\n]/.test(name) ||
      /^(?:avatar|profile|프로필|image|이미지|user|나|me|guest|사용자|내레이션|나레이션|시스템|system)$/i.test(
        name,
      )
    )
      return;
    rows.push({ name, body: body as HTMLElement | null | undefined, node });
  };
  for (const img of doc.querySelectorAll<HTMLImageElement>(log + ' button img[alt]')) {
    add(img.alt, img.closest?.('button')?.nextElementSibling, img);
  }
  for (const label of doc.querySelectorAll(labels)) {
    const raw =
      label.getAttribute('data-speaker-name') ||
      label.getAttribute('data-character-name') ||
      label.textContent;
    if (label.closest?.('[data-author="user"],[data-role="user"],[data-is-user="true"]')) continue;
    add(raw, label.parentElement, label);
  }
  // The two selectors can alternate in a single conversation.
  return rows.sort((a, b) => {
    const position = a.node.compareDocumentPosition?.(b.node) || 0;
    return position & 4 ? -1 : position & 2 ? 1 : 0;
  });
}
function speakers(doc = document) {
  return [...new Set(speakerRows(doc).map((row) => row.name))];
}
// Prefer a sibling of the native input row so the chat reflows naturally.
function anchor(input: HTMLTextAreaElement) {
  let row = input.parentElement;
  for (let i = 0; i < 4 && row?.parentElement; i++, row = row.parentElement) {
    const parent = row.parentElement;
    const css = getComputedStyle(parent);
    if (
      css.display.includes('flex') &&
      css.flexDirection === 'column' &&
      row.offsetWidth >= input.offsetWidth &&
      !parent.querySelector('[aria-label="Chat messages"]')
    )
      return row;
  }
}
// The blank composer's play icon is the native Send button. Never rely on
// button order or fall back to the adjacent Suggested replies control.
function advanceButton(input: HTMLTextAreaElement) {
  if (
    !input.isConnected ||
    input.disabled ||
    input.readOnly ||
    input.value !== '' ||
    document.activeElement !== input
  )
    return;
  const box = input.closest('[data-testid="composer-input-box"]');
  if (!box || box.querySelectorAll('textarea').length !== 1) return;
  const buttons = box.querySelectorAll<HTMLButtonElement>('button[data-testid="chat-send-button"]');
  if (buttons.length !== 1) return;
  const button = buttons[0];
  if (
    button.getAttribute('aria-label') !== 'Send' ||
    button.disabled ||
    button.getAttribute('aria-disabled') === 'true' ||
    button.getAttribute('aria-busy') === 'true'
  )
    return;
  const rect = button.getBoundingClientRect();
  if (!rect.width || !rect.height) return;
  const visible = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
  if (visible && button.contains(visible)) return button;
}
function applyEdit(input: HTMLTextAreaElement, edit: Edit | null) {
  if (!input.isConnected || input.disabled || input.readOnly) return '입력창을 다시 확인해 주세요.';
  if (!edit) return '일반 문장이나 지문 한 개를 통째로 선택해 주세요.';
  const { from, to, text, start, end = start } = edit;
  const value = input.value;
  input.focus({ preventScroll: true });
  if (text !== undefined) {
    const next = value.slice(0, from) + text + value.slice(to);
    if (input.maxLength >= 0 && next.length > input.maxLength)
      return '입력 가능한 길이를 초과했어요.';
    input.setSelectionRange(from, to);
    // Chrome keeps the user's undo history with insertText, unlike assigning .value.
    try {
      document.execCommand('insertText', false, text);
    } catch {}
    if (input.value === value && next !== value) {
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
      if (!setter) return '입력창을 다시 확인해 주세요.';
      setter.call(input, next);
      input.dispatchEvent(
        new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }),
      );
    }
    if (input.value !== next) return '제타가 내용을 변경했어요. 입력창을 확인해 주세요.';
  }
  input.setSelectionRange(start, end);
}

export { findInput, speakers, speakerRows, anchor, advanceButton, applyEdit };
