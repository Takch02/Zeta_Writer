import type { WorkerMessage, RoomContext } from './types';

export function sendToWorker(message: { type: 'context' }): Promise<RoomContext | null>;
export function sendToWorker(
  message: Exclude<WorkerMessage, { type: 'context' }>,
): Promise<boolean | null>;
export function sendToWorker(message: WorkerMessage) {
  return chrome.runtime.sendMessage<WorkerMessage, RoomContext | boolean | null>(message);
}
