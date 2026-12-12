// The keys and the fallback values determine the shape read from chrome.storage.
export function settings<T extends Record<string, boolean | number>>(defaults: T) {
  return chrome.storage.local.get<T>(defaults) as Promise<{
    [K in keyof T]: T[K] extends boolean ? boolean : number;
  }>;
}
export async function sessionValue<T>(key: string) {
  const data = await chrome.storage.session.get<Record<string, T | undefined>>(key);
  return data[key];
}
export async function localValue<T>(key: string) {
  const data = await chrome.storage.local.get<Record<string, T | undefined>>(key);
  return data[key];
}
