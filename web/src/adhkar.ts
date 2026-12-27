import { me } from "./state";

// Adhkar people keep for themselves: words, a recording or sound, and a picture. They are kept in this browser's own storage
// and nowhere else, apart for each account that uses the device. Nothing here may be sent to the server, except the name of one
// that has a reminder. The privacy notice promises that.

export interface Dhikr {
  id: string;
  /** The email address of the account it belongs to. */
  owner: string;
  name: string;
  words: string;
  hasSound: boolean;
  hasPicture: boolean;
  createdAt: number;
}
export type Part = "sound" | "picture";
/** A file to keep, null to take it away. A part that is left out stays as it was. */
export type Files = Partial<Record<Part, Blob | null>>;

let opening: Promise<IDBDatabase> | null = null;
function open(): Promise<IDBDatabase> {
  opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    const asked = indexedDB.open("adhkar", 1);
    asked.onupgradeneeded = () => {
      asked.result.createObjectStore("items", { keyPath: "id" }).createIndex("owner", "owner");
      asked.result.createObjectStore("files");
    };
    asked.onsuccess = () => {
      // Lets a newer version of the app change the storage, and opens it again next time if the browser closed it.
      asked.result.onversionchange = () => { asked.result.close(); opening = null; };
      asked.result.onclose = () => { opening = null; };
      resolve(asked.result);
    };
    asked.onerror = () => reject(asked.error);
  }).catch((error) => { opening = null; throw error; });
  return opening;
}

const answer = <T>(request: IDBRequest<T>) => new Promise<T>((resolve, reject) => { request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
const finished = (work: IDBTransaction) => new Promise<void>((resolve, reject) => { work.oncomplete = () => resolve(); work.onabort = () => reject(work.error); });
const fileKey = (id: string, part: Part) => `${id}/${part}`;

/** Everything this account keeps on this device, newest first. */
export async function listAdhkar(): Promise<Dhikr[]> {
  const owner = me.get()?.email;
  if (!owner) return [];
  const items = await answer<Dhikr[]>((await open()).transaction("items").objectStore("items").index("owner").getAll(owner));
  return items.sort((a, b) => b.createdAt - a.createdAt);
}

export async function readFile(id: string, part: Part): Promise<Blob | null> {
  return (await answer<Blob | undefined>((await open()).transaction("files").objectStore("files").get(fileKey(id, part)))) ?? null;
}

export async function saveDhikr(dhikr: Omit<Dhikr, "hasSound" | "hasPicture">, files: Files): Promise<void> {
  const work = (await open()).transaction(["items", "files"], "readwrite");
  const [items, kept] = [work.objectStore("items"), work.objectStore("files")];
  const done = finished(work);
  const before = items.get(dhikr.id) as IDBRequest<Dhikr | undefined>;
  before.onsuccess = () => {
    const has = (part: Part, was: boolean | undefined) => (files[part] === undefined ? was ?? false : files[part] !== null);
    items.put({ ...dhikr, hasSound: has("sound", before.result?.hasSound), hasPicture: has("picture", before.result?.hasPicture) } satisfies Dhikr);
    for (const part of ["sound", "picture"] as const) {
      const file = files[part];
      if (file) kept.put(file, fileKey(dhikr.id, part));
      else if (file === null) kept.delete(fileKey(dhikr.id, part));
    }
  };
  await done;
  // Asks the browser not to clear it when the device runs low on space.
  void navigator.storage?.persist?.();
}

async function remove(ids: string[]): Promise<void> {
  const work = (await open()).transaction(["items", "files"], "readwrite");
  for (const id of ids) {
    work.objectStore("items").delete(id);
    for (const part of ["sound", "picture"] as const) work.objectStore("files").delete(fileKey(id, part));
  }
  await finished(work);
}
export const removeDhikr = (id: string) => remove([id]);

/** Deletes everything this account kept here. */
export async function forgetAdhkar(owner: string): Promise<void> {
  await remove(await answer((await open()).transaction("items").objectStore("items").index("owner").getAllKeys(owner)) as string[]);
}
