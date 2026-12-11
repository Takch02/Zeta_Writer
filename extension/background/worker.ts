import { settings, sessionValue } from '../storage';
import type { WorkerMessage, Room, Card, Player, RoomContext } from '../types';

type ProfileEntry = { plot: string; cards: Card[] };
// Relay only between isolated extension scripts in the same tab.
// Public profiles expire at the end of the browser session.
async function route(
  message: WorkerMessage,
  sender: chrome.runtime.MessageSender,
): Promise<RoomContext | boolean | null | undefined> {
  // Popup actions share the same queue as profile/roster writes. Content
  // scripts cannot issue destructive commands on behalf of the popup.
  if (message.type === 'clearRecords' || message.type === 'setSync') {
    if (sender.id !== chrome.runtime.id || sender.url !== chrome.runtime.getURL('popup/popup.html'))
      return false;
    const { local, session } = chrome.storage;
    if (message.type === 'clearRecords') {
      const { rosterReset } = await settings({ rosterReset: 0 });
      await session.clear();
      const keys = Object.keys(await local.get(null));
      await local.remove(keys.filter((k) => k.startsWith('notes:') || k === 'phrases'));
      await local.set({ rosterReset: rosterReset + 1 });
      return true;
    }
    const { name, value } = message;
    if (!['profiles', 'playerSync'].includes(name) || typeof value !== 'boolean') return false;
    await local.set({ [name]: value });
    if (!value) {
      const prefix = name === 'profiles' ? 'profile:' : 'player:';
      const keys = Object.keys(await session.get(null));
      await session.remove(
        keys.filter(
          (k) => k.startsWith(prefix) || (name === 'profiles' && k.startsWith('roomPlot:')),
        ),
      );
    }
    return true;
  }
  const tab = sender.tab?.id;
  if (tab == null) return;
  const outer = sender.frameId === 0 && sender.origin === 'https://zeta-ai.io';
  if (outer && message.type === 'player') {
    const { enabled, playerSync } = await settings({ enabled: true, playerSync: true });
    if (!enabled || !playerSync) return false;
    const current: Room | undefined = await chrome.tabs.sendMessage(
      tab,
      { type: 'readRoom' },
      { frameId: 0 },
    );
    const player = message.player;
    if (
      !current?.room ||
      message.room !== current.room ||
      typeof player?.name !== 'string' ||
      !player.name.trim() ||
      player.name.length > 60 ||
      typeof player.text !== 'string'
    )
      return false;
    const key = 'player:' + current.room;
    const stored = await sessionValue<Player>(key);
    const name = player.name.trim();
    // The chat menu only gives a name. Do not erase a verified bio with that partial record.
    const text = player.partial && stored?.name === name ? stored.text : player.text.slice(0, 1000);
    if (stored?.name !== name || stored?.text !== text) {
      await chrome.storage.session.set({ [key]: { name, text } });
      await chrome.tabs.sendMessage(tab, { type: 'refreshWriter' }).catch(() => {});
    }
    return true;
  }
  if (outer && message.type === 'profile') {
    const options = await settings({ profiles: true, enabled: true, profileRevision: 0 });
    if (!options.enabled || !options.profiles) return false;
    const { plot, title, cards } = message;
    const key = 'profile:' + title;
    const saved = (await sessionValue<ProfileEntry[]>(key)) || [];
    const entries = saved.filter((entry) => entry.plot !== plot);
    entries.push({ plot, cards });
    if (!plot || !title || !Array.isArray(cards)) return false;
    const record: Record<string, unknown> = { [key]: entries.slice(-3) };
    if (message.fromRoom) record['roomPlot:' + message.fromRoom] = { title, plot };
    await chrome.storage.session.set(record);
    // Only a counter crosses into local storage. Profile data stays session-only.
    await chrome.storage.local.set({ profileRevision: options.profileRevision + 1 });
    return true;
  }
  if (outer && message.type === 'roomChanged') {
    return (await chrome.tabs.sendMessage(tab, { type: 'refreshWriter' })) === true;
  }
  if (
    (message.type !== 'context' && message.type !== 'remember') ||
    !(outer || sender.origin === 'https://frame.pingpong.ai')
  )
    return;
  const room: Room | undefined = await chrome.tabs.sendMessage(
    tab,
    { type: 'readRoom' },
    { frameId: 0 },
  );
  if (!room?.room) return null;
  const castKey = 'seen:' + room.room;
  if (message.type === 'remember') {
    const { rosterReset, enabled } = await settings({ rosterReset: 0, enabled: true });
    if (
      !enabled ||
      message.epoch !== rosterReset ||
      message.room !== room.room ||
      !Array.isArray(message.names)
    )
      return false;
    const names = message.names.filter((n) => typeof n === 'string' && n.length && n.length <= 60);
    const previous = (await sessionValue<string[]>(castKey)) || [];
    const seen = [...new Set([...previous, ...names])].slice(0, 200);
    await chrome.storage.session.set({ [castKey]: seen });
    return true;
  }
  const seen = (await sessionValue<string[]>(castKey)) || [];
  const key = 'profile:' + room.title;
  const { profiles, playerSync, enabled, rosterReset } = await settings({
    profiles: true,
    rosterReset: 0,
    playerSync: true,
    enabled: true,
  });
  const playerKey = 'player:' + room.room;
  const player: Player | undefined =
    enabled && playerSync ? await sessionValue<Player>(playerKey) : undefined;
  // A room ID is not a plot ID. Never infer plot identity from a title.
  const linkKey = 'roomPlot:' + room.room;
  const link: Pick<Room, 'title' | 'plot'> | undefined =
    enabled && profiles ? await sessionValue<Pick<Room, 'plot' | 'title'>>(linkKey) : undefined;
  const plot = room.plot || (link && link.title === room.title ? link.plot : '');
  const entries =
    enabled && profiles && plot && room.title ? await sessionValue<ProfileEntry[]>(key) : [];
  return {
    room: room.room,
    epoch: rosterReset,
    player: player || null,
    seen,
    cards: entries?.find((entry) => entry.plot === plot)?.cards || [],
  };
}
// Serialize read-modify-write across frames and across multiple tabs of one room.
let pending: Promise<unknown> = Promise.resolve();
chrome.runtime.onMessage.addListener((message, sender, respond) => {
  pending = pending.then(() => route(message, sender)).catch(() => null);
  pending.then(respond);
  return true;
});
