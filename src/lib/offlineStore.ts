import { Conversation, Group, Message, MusicTrack, QueuedMessage } from '../types.ts';

const DB_NAME = 'kj-connect-offline-v1';
const DB_VERSION = 1;

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('kv')) {
        db.createObjectStore('kv');
      }
      if (!db.objectStoreNames.contains('outbox')) {
        db.createObjectStore('outbox', { keyPath: 'clientMsgId' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function kvSet<T>(key: string, value: T): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('kv', 'readwrite');
      tx.objectStore('kv').put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Ignore offline storage write errors in restricted contexts
  }
}

async function kvGet<T>(key: string): Promise<T | null> {
  try {
    const db = await openDb();
    return await new Promise<T | null>((resolve, reject) => {
      const tx = db.transaction('kv', 'readonly');
      const req = tx.objectStore('kv').get(key);
      req.onsuccess = () => resolve((req.result as T) ?? null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export const offlineStore = {
  saveConversations: (userId: number, data: Conversation[]) =>
    kvSet(`conversations_${userId}`, data),
  getConversations: (userId: number) =>
    kvGet<Conversation[]>(`conversations_${userId}`),

  saveGroups: (userId: number, data: Group[]) =>
    kvSet(`groups_${userId}`, data),
  getGroups: (userId: number) =>
    kvGet<Group[]>(`groups_${userId}`),

  saveMessages: (threadKey: string, msgs: Message[]) =>
    kvSet(`messages_${threadKey}`, msgs.slice(-150)),
  getMessages: (threadKey: string) =>
    kvGet<Message[]>(`messages_${threadKey}`),

  saveMusicTracks: (tracks: MusicTrack[]) =>
    kvSet('music_tracks', tracks),
  getMusicTracks: () =>
    kvGet<MusicTrack[]>('music_tracks'),

  async enqueueMessage(item: QueuedMessage): Promise<void> {
    try {
      const db = await openDb();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction('outbox', 'readwrite');
        tx.objectStore('outbox').put(item);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } catch {
      // ignore
    }
  },

  async getOutbox(): Promise<QueuedMessage[]> {
    try {
      const db = await openDb();
      return await new Promise<QueuedMessage[]>((resolve, reject) => {
        const tx = db.transaction('outbox', 'readonly');
        const req = tx.objectStore('outbox').getAll();
        req.onsuccess = () => resolve((req.result as QueuedMessage[]) || []);
        req.onerror = () => reject(req.error);
      });
    } catch {
      return [];
    }
  },

  async removeFromOutbox(clientMsgId: string): Promise<void> {
    try {
      const db = await openDb();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction('outbox', 'readwrite');
        tx.objectStore('outbox').delete(clientMsgId);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } catch {
      // ignore
    }
  },

  async cacheMediaUrl(url: string): Promise<boolean> {
    if (typeof caches === 'undefined' || !url) return false;
    try {
      const cache = await caches.open('kj-media-cache');
      const existing = await cache.match(url);
      if (existing) return true;
      const response = await fetch(url);
      if (response.ok) {
        await cache.put(url, response.clone());
        return true;
      }
      return false;
    } catch {
      return false;
    }
  },

  async isMediaCached(url: string): Promise<boolean> {
    if (typeof caches === 'undefined' || !url) return false;
    try {
      const cache = await caches.open('kj-media-cache');
      const match = await cache.match(url);
      return Boolean(match);
    } catch {
      return false;
    }
  },
};
