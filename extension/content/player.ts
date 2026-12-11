import { settings } from '../storage';
import { sendToWorker } from '../messaging';
import type { Player, Room } from '../types';
import { context } from './profile';

// Read only the current room's selected role-play profile in the outer Zeta UI.
// Never click, edit, or query the account profile.
const label = (el: Element) => el?.getAttribute('aria-label') || '';
const clean = (s?: string | null) => (s || '').trim();
const dialogSelector = '[role="dialog"],dialog';
const profileTitle = /^(?:내 |추천 )?대화 프로필(?: 선택| 설정| 편집| 추가| 만들기)?$/;
const confirm =
  /^(?:이 프로필 선택하기|선택하기|이 프로필로 시작하기|대화 시작하기|대화 시작|시작하기|적용하기|적용|저장하기|저장|완료)$/;
function card(name: string, description: string, partial = false) {
  name = clean(name);
  if (!name || name.length > 60 || /[\r\n]/.test(name)) return null;
  return { name, text: clean(description).slice(0, 1000), partial };
}
function parseCard(button: HTMLButtonElement) {
  if (!button || !button.querySelector('img') || label(button).startsWith('edit-')) return null;
  const [name, ...lines] = (button.innerText || '').split(/\n+/).map(clean).filter(Boolean);
  return card(name, lines.join('\n'));
}
function activeProfile(dialog: Element) {
  const title = label(dialog);
  if (title === 'Chat menu') {
    for (const button of dialog.querySelectorAll('button')) {
      const fields = [...button.children]
        .map((el) => clean((el as HTMLElement).innerText))
        .filter(Boolean);
      if (fields.length === 2 && fields[0] === '대화 프로필') return card(fields[1], '', true);
    }
  }
  if (!profileTitle.test(title)) return null;
  // The selected card is disabled on the observed Korean page. Never choose by position or name.
  const buttons = [...dialog.querySelectorAll('button')];
  const selected = buttons
    .filter((b) =>
      ['aria-checked', 'aria-pressed', 'aria-selected'].some(
        (attr) => b.getAttribute(attr) === 'true',
      ),
    )
    .map(parseCard)
    .filter(Boolean);
  if (selected.length) return selected.length === 1 ? selected[0] : null;
  const marked = buttons
    .filter((b) => b.disabled && b.querySelector('svg'))
    .map(parseCard)
    .filter(Boolean);
  return marked.length === 1 ? marked[0] : null;
}

function confirmedProfile(dialog: Element, button: HTMLButtonElement | null | undefined) {
  if (!profileTitle.test(label(dialog)) || !button || button.disabled) return null;
  if (!confirm.test(clean(button.innerText))) return parseCard(button);
  const name = dialog.querySelector<HTMLInputElement>('input[placeholder*="이름"]');
  const descriptions = [...dialog.querySelectorAll('textarea')];
  if (!name || descriptions.length !== 1) return null;
  return card(name.value, descriptions[0].value);
}

(() => {
  if (location.hostname !== 'zeta-ai.io' || window !== top) return;

  let last = '',
    pending: (Room & { dialog: Element; player: Player }) | null = null,
    enabled = false,
    timer: number;
  function send(room: string, player: Player) {
    if (!enabled || !room || !player || !chrome.runtime?.id) return;
    const signature = JSON.stringify([room, player]);
    if (last === signature) return;
    last = signature;
    sendToWorker({ type: 'player', room, player })
      .then((ok) => {
        if (!ok && last === signature) last = '';
      })
      .catch(() => {
        last = '';
      });
  }
  function discard() {
    clearTimeout(timer);
    pending = null;
  }
  function inspect() {
    if (!enabled || !chrome.runtime?.id) return;
    const { room, title } = context();
    if (pending && !pending.dialog.isConnected) {
      const candidate = pending;
      if (candidate.room && room !== candidate.room) discard();
      else if (room && (candidate.room === room || (title && candidate.title === title))) {
        discard();
        send(room, candidate.player);
      } else if (room && title && title !== candidate.title) discard();
    }
    if (!room) return;
    const dialogs = [...document.querySelectorAll(dialogSelector)].filter(
      (d) => d.getClientRects().length,
    );
    if (!dialogs.length) last = '';
    for (const d of dialogs.reverse()) {
      const player = activeProfile(d);
      if (player) {
        send(room, player);
        break;
      }
    }
  }
  document.addEventListener(
    'click',
    (e) => {
      if (!enabled || !e.isTrusted) return;
      const button = (e.target as Element | null)?.closest?.('button');
      const dialog = button?.closest(dialogSelector);
      if (!dialog) return;
      discard();
      const player = confirmedProfile(dialog, button);
      if (!player) return;
      const { room, title } = context();
      const plotTitle = clean(
        document.querySelector('header h3, nav h3, [role=banner] h3')?.textContent,
      );
      if (!room && (!/\/plots\/[\w-]+\/profile\/?$/.test(location.pathname) || !plotTitle)) return;
      // A click alone isn't enough. Wait for dismissal, and bind only to the same room or plot.
      pending = { dialog, room, title: title || plotTitle, player };
      timer = setTimeout(discard, 12000);
    },
    true,
  );
  document.addEventListener(
    'keydown',
    (e) => {
      if (e.key === 'Escape') discard();
    },
    true,
  );
  document.addEventListener(
    'input',
    (e) => {
      if (pending?.dialog.contains(e.target as Node | null)) discard();
    },
    true,
  );
  const observer = new MutationObserver(inspect);
  async function configure() {
    const prefs = await settings({ enabled: true, playerSync: true });
    enabled = prefs.enabled && prefs.playerSync;
    observer.disconnect();
    discard();
    last = '';
    if (!enabled) return;
    observer.observe(document.body, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
      attributeFilter: ['disabled', 'aria-pressed', 'aria-checked', 'aria-selected', 'aria-label'],
    });
    inspect();
  }
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && (changes.enabled || changes.playerSync || changes.rosterReset))
      configure();
  });
  window.addEventListener('pagehide', discard);
  configure();
})();

export { activeProfile, confirmedProfile };
