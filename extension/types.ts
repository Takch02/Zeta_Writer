// Textarea offsets use UTF-16. A caret-only move cannot include replacement text.
type Selection = { start: number; end?: number; autoGap?: number };
export type Edit = Selection &
  ({ from?: never; to?: never; text?: never } | { from: number; to: number; text: string });
export interface Card {
  name: string;
  text: string;
  headings?: number[];
  layout?: { bold: number[]; list: number[] };
  source?: string;
  self?: boolean;
}
export interface Player {
  name: string;
  text: string;
  partial?: boolean;
}
export interface Room {
  room: string;
  title: string;
  plot?: string;
}
export interface RoomContext {
  room: string;
  epoch: number;
  seen: string[];
  cards: Card[];
  player: Player | null;
}
export interface WriterOptions {
  tab: boolean;
  shortcuts: boolean;
  advance: boolean;
  hover: boolean;
  cards: Card[];
  player?: Player | null;
  seen?: string[];
  remember?: (names: string[]) => Promise<boolean>;
  roomBack?: () => void;
  expectResume?: (afterLookup?: boolean) => void;
}
export type WorkerMessage =
  | { type: 'clearRecords' }
  | { type: 'setSync'; name: 'profiles'; value: boolean }
  | { type: 'player'; room: string; player: Player }
  | { type: 'profile'; plot: string; title: string; cards: Card[]; fromRoom?: string }
  | { type: 'roomBack'; room: string }
  | { type: 'roomChanged' }
  | { type: 'context' }
  | { type: 'remember'; room: string; epoch: number; names: string[] };
