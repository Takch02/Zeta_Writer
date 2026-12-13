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

// Wait for release so the same Enter cannot submit a draft, even on key repeat.
export function onIdleEnter(available: () => boolean, focus: () => void) {
  let pending = false;
  const cancel = () => { pending = false; };
  window.addEventListener('blur', cancel);
  document.addEventListener('pointerdown', cancel, true);
  document.addEventListener('focusin', cancel, true);
  function handle(e: KeyboardEvent) {
    const release = e.type === 'keyup';
    if (release && (e.key !== 'Enter' || !pending)) return;
    if (e.key !== 'Enter' || !plainKey(e) || !chrome.runtime?.id ||
        document.body.isContentEditable ||
        document.hidden || !available() || overlayOpen()) return cancel();
    e.preventDefault();
    e.stopImmediatePropagation();
    if (!release) {
      if (!e.repeat) pending = true;
      return;
    }
    cancel();
    focus();
  }
  document.addEventListener('keydown', handle, true);
  document.addEventListener('keyup', handle, true);
}

function visibleScene(source?: MessageEventSource | null) {
  return [...document.querySelectorAll<HTMLIFrameElement>('iframe[name^="zeta-scene-"]')]
    .find((scene) => {
      if (source !== undefined && scene.contentWindow !== source) return false;
      const r = scene.getBoundingClientRect();
      return r.width && r.height &&
        document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === scene;
    });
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
      if (!enabled) { reset(); stopWatching(); }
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

  // An overlay can disappear without changing the iframe's intersection.
  // Ask the now-visible frame to confirm it still wants focus before moving it.
  const blocked = new Set<HTMLIFrameElement>();
  const changes = new MutationObserver(recheck);
  function stopWatching() {
    blocked.clear();
    changes.disconnect();
  }
  function recheck() {
    if (!enabled || !roomPath.test(location.pathname)) return stopWatching();
    for (const frame of blocked) if (!frame.isConnected) blocked.delete(frame);
    if (!blocked.size) return stopWatching();
    if (document.hidden || !document.hasFocus() || overlayOpen()) return;
    const scene = visibleScene();
    if (!scene || !blocked.has(scene)) return;
    stopWatching();
    scene.contentWindow?.postMessage('zw:retry-entry', frameOrigin);
  }
  document.addEventListener('pointerdown', stopWatching, true);
  document.addEventListener('keydown', stopWatching, true);
  window.addEventListener('pagehide', stopWatching);
  window.addEventListener('focus', recheck);
  window.addEventListener('popstate', recheck);
  window.addEventListener('message', (e) => {
    if (!enabled || e.origin !== frameOrigin || e.data !== 'zw:composer-ready' ||
        !roomPath.test(location.pathname) || document.hidden) return;
    const scene = [...document.querySelectorAll<HTMLIFrameElement>('iframe[name^="zeta-scene-"]')]
      .find(frame => frame.contentWindow === e.source);
    if (!scene || (document.activeElement !== document.body && document.activeElement !== scene)) return;
    if (!document.hasFocus() || overlayOpen() || !visibleScene(e.source)) {
      blocked.add(scene);
      changes.observe(document.body, {subtree:true, childList:true, attributes:true,
        attributeFilter:['class', 'style', 'hidden', 'aria-hidden', 'open']});
      return;
    }
    stopWatching();
    scene.focus({ preventScroll: true });
    scene.contentWindow?.postMessage('zw:focus-composer', frameOrigin);
  });

  onIdleEnter(
    () => {
      if (!enabled || !roomPath.test(location.pathname)) return false;
      const scene = visibleScene();
      // Chrome can route Enter to the parent after an ad with a stale
      // activeElement. Only accept that state for the visible chat frame.
      return !!scene && (document.activeElement === document.body ||
        (document.activeElement === scene && !document.hasFocus()));
    },
    () => {
      const scene = visibleScene();
      if (!scene) return;
      // Focusing the already-active iframe can be a no-op.
      if (document.activeElement === scene && !document.hasFocus()) scene.blur();
      scene.focus({ preventScroll: true });
      scene.contentWindow?.postMessage('zw:restore-composer', frameOrigin);
    },
  );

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
