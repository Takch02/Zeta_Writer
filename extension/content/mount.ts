import { onIdleEnter, overlayOpen } from './navigation';
import type { WriterOptions } from '../types';
import { settings } from '../storage';
import { sendToWorker } from '../messaging';
import { findInput } from './editor';
import { mount } from '../ui/view';

(() => {
  if (window !== top && location.hostname !== 'frame.pingpong.ai') return;
  // A remount drops only the old element. Completion and user cancellation
  // belong to the room, and survive replacements of its composer.
  let entry: { room: string; state: 'waiting' | 'focused' | 'cancelled' } | undefined;
  let pendingFocus: HTMLTextAreaElement | undefined;
  let visibility: IntersectionObserver | undefined;
  let retries: number[] = [];
  function detachEntry() {
    pendingFocus = undefined;
    visibility?.disconnect();
    visibility = undefined;
    retries.forEach(id => clearTimeout(id));
    retries = [];
  }
  function cancelEntry() {
    if (entry?.state === 'waiting') entry.state = 'cancelled';
    detachEntry();
  }
  function signalReady() {
    if (pendingFocus?.isConnected && !document.hidden)
      window.top?.postMessage('zw:composer-ready', 'https://zeta-ai.io');
  }
  function requestEntryFocus(input: HTMLTextAreaElement) {
    if (window === top) return;
    if (entry?.room !== roomId) entry = { room: roomId, state: 'waiting' };
    if (entry.state !== 'waiting') return;
    pendingFocus = input;
    // Intersection changes also cover a preloaded iframe entering the viewport.
    visibility = new IntersectionObserver(records => {
      if (pendingFocus === input && records.some(r => r.isIntersecting)) signalReady();
    });
    visibility.observe(input);
    signalReady();
    if (window.top) retries = [120, 400, 900].map(delay => setTimeout(signalReady, delay));
  }
  document.addEventListener('pointerdown', cancelEntry, true);
  document.addEventListener('keydown', cancelEntry, true);
  let retryDelay = 250,
    retryTimer: number | undefined;
  const defaults = {
    enabled: true,
    tab: true,
    shortcuts: true,
    hover: true,
  };
  let instance: ReturnType<typeof mount> | null = null,
    roomId = '',
    candidate: HTMLTextAreaElement | null = null,
    revision = 0,
    timer: number | undefined;
  // A transient disabled state can destroy the view. Keep only the room and
  // a deadline across remounts, never a draft, a keystroke or a stale element.
  let resume: { room: string; until: number; queued?: boolean } | null;
  function cancelResume() {
    resume = null;
  }
  function expectResume(afterLookup = false) {
    resume = { room: roomId, until: Date.now() + (afterLookup ? 650 : 8000) };
    checkAfterBlur();
  }
  function checkAfterBlur() {
    const ticket = resume;
    if (!ticket || ticket.queued) return;
    ticket.queued = true;
    setTimeout(() => {
      ticket.queued = false;
      if (ticket !== resume || document.activeElement !== document.body) return;
      if (Date.now() >= ticket.until) return cancelResume();
      // Confirm the room again before touching a replacement composer.
      inspect(true);
    }, 0);
  }
  function resumeIfIdle(input: HTMLTextAreaElement, entering = false) {
    if (!resume) return;
    if (
      resume.room !== roomId ||
      Date.now() >= resume.until ||
      document.hidden ||
      (!entering && !document.hasFocus())
    )
      return cancelResume();
    if (document.activeElement === input) return;
    if (
      document.activeElement !== document.body ||
      document.querySelector(
        'dialog[open], [aria-modal="true"], [role="dialog"]:not([aria-hidden="true"])',
      )
    )
      return cancelResume();
    if (input.disabled || input.readOnly || !input.isConnected) return;
    const { left, top, width, height } = input.getBoundingClientRect();
    cancelResume();
    if (width && height && document.elementFromPoint(left + width / 2, top + height / 2) === input)
      input.focus({ preventScroll: true });
  }
  // Pointer events outside the embedded chat never reach its document.
  // Only send a fixed dismissal signal, without chat data or pointer coordinates.
  const dismiss = 'zeta-writer:outside-pointer';
  if (window === top && location.hostname === 'zeta-ai.io') {
    document.addEventListener('pointerdown', (event) => {
      if (!event.isTrusted || !location.pathname.includes('/rooms/')) return;
      for (const frame of document.querySelectorAll<HTMLIFrameElement>('iframe')) {
        frame.contentWindow?.postMessage(dismiss, 'https://frame.pingpong.ai');
      }
    }, true);
  } else if (window !== top) {
    const canRestore = () => !!instance && !instance.panelOpen() &&
      !instance.input.disabled && !instance.input.readOnly && instance.input.isConnected;
    function restoreComposer() {
      if (!instance || !canRestore() || overlayOpen()) return;
      cancelEntry();
      resume = { room: roomId, until: Date.now() + 500 };
      resumeIfIdle(instance.input, true);
    }
    onIdleEnter(() => document.activeElement === document.body && canRestore(), restoreComposer);
    window.addEventListener('message', (event) => {
      if (event.source !== top || event.origin !== 'https://zeta-ai.io') return;
      if (event.data === 'zw:retry-entry') return signalReady();
      if (event.data === 'zw:restore-composer') return restoreComposer();
      if (event.data === 'zw:focus-composer' && pendingFocus) {
        const input = pendingFocus;
        if (instance?.input !== input || !input.isConnected || entry?.room !== roomId) return;
        if (document.activeElement === document.body && canRestore() && !overlayOpen()) {
          resume = { room: roomId, until: Date.now() + 500 };
          resumeIfIdle(input, true);
        }
        if (document.activeElement === input) {
          entry.state = 'focused';
          detachEntry();
        }
        return;
      }
      if (event.data !== dismiss) return;
      cancelEntry();
      cancelResume();
      instance?.dismissPanel();
    });
  }

  // Any new navigation or an intentional move to another control wins.
  document.addEventListener('pointerdown', cancelResume, true);
  document.addEventListener('keydown', cancelResume, true);
  document.addEventListener(
    'focusin',
    (e) => {
      if (e.target !== instance?.input && e.target !== document.body) cancelResume();
    },
    true,
  );
  document.addEventListener(
    'focusout',
    (e) => {
      if (e.target === instance?.input) checkAfterBlur();
    },
    true,
  );
  window.addEventListener('blur', cancelResume);
  document.addEventListener('visibilitychange', cancelResume);

  function clear() {
    detachEntry();
    instance?.destroy();
    instance = null;
    roomId = '';
  }
  function scheduleRetry() {
    if (retryDelay <= 4000 && !retryTimer) {
      retryTimer = setTimeout(() => {
        retryTimer = 0;
        inspect(true);
      }, retryDelay);
      retryDelay *= 2;
    }
  }
  async function inspect(force = false) {
    if (!chrome.runtime?.id) {
      cancelResume();
      clear();
      observer.disconnect();
      return;
    }
    const input = findInput();
    if (!input) {
      revision++;
      candidate = null;
      retryDelay = 250;
      clear();
      return;
    }
    if (!force && input === candidate && instance?.input === input && instance.host.isConnected)
      return;
    candidate = input;
    const version = ++revision;
    const ctx = await sendToWorker({ type: 'context' }).catch(() => null);
    if (version !== revision || !input.isConnected) return;
    if (!ctx?.room) {
      cancelResume();
      clear();
      // The outer page may still be hydrating when its iframe first becomes ready.
      scheduleRetry();
      return;
    }
    const saved = await settings(defaults).catch(() => null);
    if (version !== revision || !input.isConnected) return;
    if (!saved) {
      scheduleRetry();
      return;
    }
    clearTimeout(retryTimer);
    retryTimer = 0;
    retryDelay = 250;
    if (!saved.enabled) {
      cancelResume();
      clear();
      return;
    }
    const next: WriterOptions = {
      ...saved,
      expectResume,
      roomBack() {
        cancelResume();
        sendToWorker({ type: 'roomBack', room: ctx.room }).catch(() => {});
      },
      player: ctx.player,
      cards: ctx.cards,
      seen: ctx.seen || [],
      remember(names) {
        return sendToWorker({ type: 'remember', room: ctx.room, epoch: ctx.epoch, names })
          .then((ok) => ok === true)
          .catch(() => false);
      },
    };
    if (instance?.host.isConnected && instance.input === input && roomId === ctx.room) {
      if (
        JSON.stringify(instance.options.cards) !== JSON.stringify(next.cards) ||
        JSON.stringify(instance.options.player) !== JSON.stringify(next.player)
      )
        instance.closeReader?.();
      Object.assign(instance.options, next);
      instance.theme();
      instance.refresh();
      resumeIfIdle(input);
      return;
    }
    clear();
    roomId = ctx.room;
    instance = mount(input, next);
    requestEntryFocus(input);
    resumeIfIdle(input);
  }
  function schedule() {
    if (!timer)
      timer = setTimeout(() => {
        timer = 0;
        inspect();
      }, 160);
  }
  const observer = new MutationObserver(schedule);
  observer.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['disabled', 'readonly', 'placeholder'],
  });
  chrome.runtime.onMessage.addListener((message, _sender, respond) => {
    if (message.type === 'refreshWriter') {
      respond?.(true);
      inspect(true);
    }
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.rosterReset) {
      clear();
      inspect(true);
      return;
    }
    if (area === 'local' && changes.profiles) instance?.close();
    if (
      area === 'local' &&
      Object.keys(changes).some(
        (k) => k in defaults || k === 'profiles' || k === 'profileRevision',
      )
    )
      inspect(true);
  });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) {
      signalReady();
      inspect(true);
    }
  });
  window.addEventListener('pageshow', () => inspect(true));
  window.addEventListener('focus', () => inspect(true));
  // Room changes are announced by the top frame, so no idle polling is needed.
  window.addEventListener('pagehide', () => {
    revision++;
    clearTimeout(retryTimer);
    clearTimeout(timer);
    retryTimer = timer = 0;
    cancelResume();
    clear();
  });
  inspect();
})();
