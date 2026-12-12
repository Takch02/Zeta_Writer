import { settings } from '../storage';

const overlays = 'dialog[open],[aria-modal="true"],[role="dialog"],[role="menu"],[role="listbox"]';
const roomPath = /\/rooms\/([\w-]+)\/?$/;
const frameOrigin = 'https://frame.pingpong.ai';

export function plainKey(e: KeyboardEvent) {
  return e.isTrusted && !e.defaultPrevented && !e.isComposing && e.keyCode !== 229 &&
    !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey;
}

export function overlayOpen() {
  return [...document.querySelectorAll<HTMLElement>(overlays)].some(
    (node) => node.getAttribute('aria-hidden') !== 'true' && node.getClientRects().length > 0,
  );
}

// Use the site's links in visual list order. Adjacent pin and leave buttons are excluded.
export function roomLinks() {
  const prefix = location.pathname.replace(/\/$/, '') + '/';
  return [...document.querySelectorAll<HTMLAnchorElement>('main a[href]')].filter((link) =>
    link.origin === location.origin && link.pathname.startsWith(prefix) &&
    /^[\w-]+\/?$/.test(link.pathname.slice(prefix.length)) &&
    link.getClientRects().length && getComputedStyle(link).visibility === 'visible' &&
    !link.closest('[inert],[aria-hidden="true"],[aria-disabled="true"]'),
  );
}

export function installNavigation() {
  let enabled = false;
  let selected: HTMLAnchorElement | undefined;
  let entering: HTMLAnchorElement | undefined;
  const style = document.createElement('style');
  style.textContent = 'main a[data-zw-room]:focus{outline:2px solid #a289ff!important;outline-offset:-3px;background-color:rgba(151,119,255,.14)!important;border-radius:10px}';
  document.head.append(style);
  function reset() {
    selected?.removeAttribute('data-zw-room');
    selected = entering = undefined;
  }
  settings({ enabled: true }).then((s) => { enabled = s.enabled; });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.enabled) {
      enabled = changes.enabled.newValue !== false;
      if (!enabled) reset();
    }
  });
  const list = () => /\/rooms\/?$/.test(location.pathname) && !new URLSearchParams(location.search).has('query');
  document.addEventListener('pointerdown', reset, true);
  document.addEventListener('focusin', (e) => {
    if (e.target !== selected) reset();
  }, true);
  window.addEventListener('blur', reset);
  window.addEventListener('pagehide', reset);
  document.addEventListener('keydown', (e) => {
    if (!enabled || !chrome.runtime?.id || !plainKey(e) || !list() ||
        !['ArrowDown', 'ArrowUp', 'Enter'].includes(e.key) || overlayOpen()) return;
    const links = roomLinks();
    const current = links.findIndex((link) => link === document.activeElement);
    if (!links.length || (current < 0 && document.activeElement !== document.body)) return;
    if (e.key === 'Enter') {
      if (current < 0) return;
      // Open on release so holding Enter cannot send a message in the new room.
      if (!e.repeat) entering = links[current];
    } else {
      const step = e.key === 'ArrowDown' ? 1 : -1;
      const index = current < 0 ? (step > 0 ? 0 : links.length - 1) : current + step;
      reset();
      selected = links[Math.max(0, Math.min(index, links.length - 1))];
      selected.setAttribute('data-zw-room', '');
      selected.focus({ preventScroll: true });
      selected.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
    e.preventDefault();
    e.stopImmediatePropagation();
  }, true);
  document.addEventListener('keyup', (e) => {
    if (e.key !== 'Enter' || !entering) return;
    const link = entering;
    entering = undefined;
    if (!enabled || !plainKey(e) || !list() || overlayOpen() ||
        document.activeElement !== link || !roomLinks().includes(link)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    reset();
    link.blur();
    link.click();
  }, true);

  // Several scenes can be mounted at once, including hidden preloaded frames.
  window.addEventListener('message', (e) => {
    if (!enabled || e.origin !== frameOrigin || e.data !== 'zw:composer-ready' ||
        !roomPath.test(location.pathname) || document.hidden || !document.hasFocus() || overlayOpen()) return;
    const scene = [...document.querySelectorAll<HTMLIFrameElement>('iframe[name^="zeta-scene-"]')]
      .find((frame) => frame.contentWindow === e.source);
    if (!scene || (document.activeElement !== document.body && document.activeElement !== scene)) return;
    const r = scene.getBoundingClientRect();
    if (!r.width || !r.height || document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) !== scene) return;
    scene.focus({ preventScroll: true });
    scene.contentWindow?.postMessage('zw:focus-composer', frameOrigin);
  });

  chrome.runtime.onMessage.addListener((message, _sender, respond) => {
    if (message.type !== 'roomBack') return;
    const current = location.pathname.match(roomPath)?.[1];
    if (!enabled || !current || message.room !== current || document.hidden || overlayOpen())
      return respond(false);
    const buttons = [...document.querySelectorAll<HTMLButtonElement>('nav button[aria-label="Go back"]')]
      .filter((b) => !b.disabled && b.getClientRects().length);
    if (buttons.length !== 1) return respond(false);
    buttons[0].click();
    respond(true);
  });
}
