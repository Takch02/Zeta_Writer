import { settings, sessionValue, localValue } from '../storage';
import type { WorkerMessage, Room, Card, Player, RoomContext } from '../types';

type ProfileEntry = { plot: string; cards: Card[] };
function isProfileKey(key: string) {
  return key.startsWith('profile:') || key.startsWith('roomPlot:') || key.startsWith('player:');
}

// Relay only between isolated extension scripts in the same tab.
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
      await local.remove(keys.filter((k) => isProfileKey(k) || k.startsWith('notes:') || k === 'phrases'));
      await local.set({ rosterReset: rosterReset + 1 });
      return true;
    }
    const { name, value } = message;
    if (name !== 'profiles' || typeof value !== 'boolean') return false;
    if (value && !(await settings({ profiles: true })).profiles) {
      // Publish the setting and profiles together so refreshes see a consistent snapshot.
      const players = Object.fromEntries(
        Object.entries(await session.get(null)).filter(([key]) => key.startsWith('player:')),
      );
      await local.set({ ...players, profiles: true });
      await session.remove(Object.keys(players));
      return true;
    }
    await local.set({ profiles: value });
    if (!value) {
      await local.remove(Object.keys(await local.get(null)).filter(isProfileKey));
      await session.remove(Object.keys(await session.get(null)).filter(isProfileKey));
    }
    return true;
  }
  const tab = sender.tab?.id;
  if (tab == null) return;
  const outer = sender.frameId === 0 && sender.origin === 'https://zeta-ai.io';
  if (outer && message.type === 'player') {
    const { enabled, profiles } = await settings({ enabled: true, profiles: true });
    if (!enabled) return false;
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
    const area = profiles ? chrome.storage.local : chrome.storage.session;
    const stored = profiles ? await localValue<Player>(key) : await sessionValue<Player>(key);
    const name = player.name.trim();
    // The chat menu only gives a name. Do not erase a verified bio with that partial record.
    const text = player.partial && stored?.name === name ? stored.text : player.text.slice(0, 1000);
    if (stored?.name !== name || stored?.text !== text) {
      await area.set({ [key]: { name, text } });
      await chrome.tabs.sendMessage(tab, { type: 'refreshWriter' }).catch(() => {});
    }
    return true;
  }
  if (outer && message.type === 'profile') {
    const options = await settings({ profiles: true, enabled: true, profileRevision: 0 });
    if (!options.enabled || !options.profiles) return false;
    const { plot, title, cards } = message;
    if (!plot || !title || !Array.isArray(cards) || !cards.length) return false;
    const key = 'profile:' + title;
    const saved = (await localValue<ProfileEntry[]>(key)) || [];
    const entries = saved.filter((entry) => entry.plot !== plot);
    const previous = saved.find((entry) => entry.plot === plot)?.cards;
    // The profile page may render names before the descriptions arrive.
    const updated = cards.map((card) =>
      message.complete || card.text?.trim() ? card : previous?.find((old) => old.name === card.name) ?? card,
    );
    entries.push({ plot, cards: updated });
    const record: Record<string, unknown> = { [key]: entries.slice(-3) };
    if (message.fromRoom) record['roomPlot:' + message.fromRoom] = { title, plot };
    await chrome.storage.local.set({ ...record, profileRevision: options.profileRevision + 1 });
    return true;
  }
  if (message.type === 'roomBack') {
    if (sender.origin !== 'https://frame.pingpong.ai' || !sender.frameId) return false;
    return chrome.tabs.sendMessage(tab, message, { frameId: 0 });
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
  const { profiles, enabled, rosterReset } = await settings({
    profiles: true,
    rosterReset: 0,
    enabled: true,
  });
  const playerKey = 'player:' + room.room;
  const player: Player | undefined =
    !enabled ? undefined : profiles ? await localValue<Player>(playerKey) : await sessionValue<Player>(playerKey);
  // A room ID is not a plot ID. Never infer plot identity from a title.
  const linkKey = 'roomPlot:' + room.room;
  const link = enabled && profiles
    ? await localValue<Pick<Room, 'plot' | 'title'>>(linkKey)
    : undefined;
  // During remount the room URL can be ready before the plot button.
  const title = room.title || (room.plot && room.plot !== link?.plot ? '' : link?.title);
  const plot = room.plot || (link && link.title === title ? link.plot : undefined);
  const entries = enabled && profiles && plot && title
    ? await localValue<ProfileEntry[]>('profile:' + title)
    : undefined;
  const cards = entries?.find((entry) => entry.plot === plot)?.cards || [];
  if (cards.length && room.plot && room.title && (link?.plot !== plot || link?.title !== title)) {
    await chrome.storage.local.set({ [linkKey]: { title, plot } });
  }
  return {
    room: room.room,
    epoch: rosterReset,
    player: player || null,
    seen,
    cards,
  };
}
// Serialize read-modify-write across frames and across multiple tabs of one room.
let pending: Promise<unknown> = Promise.resolve();
chrome.runtime.onMessage.addListener((message, sender, respond) => {
  pending = pending.then(() => route(message, sender)).catch(() => null);
  pending.then(respond);
  return true;
});
