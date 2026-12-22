import * as SecureStore from 'expo-secure-store';
import { AppState, Platform } from 'react-native';

const CHUNK_SIZE = 1800;
const MAX_CHUNKS = 128;

const options: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
};

async function read(key: string): Promise<string | null> {
  try {
    return await SecureStore.getItemAsync(key, options);
  } catch (error) {
    if (Platform.OS !== 'ios' || !/user interaction is not allowed/i.test(String(error))) {
      throw error;
    }
    // A locked Keychain is not a missing session. Resume the same read on unlock.
    if (AppState.currentState !== 'active') {
      await new Promise<void>(resolve => {
        const listener = AppState.addEventListener('change', state => {
          if (state !== 'active') return;
          listener.remove();
          resolve();
        });
      });
    }
    return SecureStore.getItemAsync(key, options);
  }
}

const write = (key: string, value: string) =>
  SecureStore.setItemAsync(key, value, options);

const remove = (key: string) =>
  SecureStore.deleteItemAsync(key, options);

const pointerKey = (key: string) => `${key}.__active_v2`;
const countKey = (key: string) => `${key}.__count`;
const slotKey = (key: string, slot: string) => `${key}.v2.${slot}`;

let storageWork: Promise<unknown> = Promise.resolve();

function serialize<T>(work: () => Promise<T>): Promise<T> {
  const next = storageWork.then(work, work);
  storageWork = next.catch(() => undefined);
  return next;
}

function splitValue(value: string): string[] {
  const chunks: string[] = [];
  let current = '';
  let bytes = 0;

  for (const character of value) {
    const code = character.codePointAt(0)!;
    const size =
      code <= 0x7f ? 1 :
      code <= 0x7ff ? 2 :
      code <= 0xffff ? 3 : 4;

    if (bytes + size > CHUNK_SIZE) {
      chunks.push(current);
      current = '';
      bytes = 0;
    }

    current += character;
    bytes += size;
  }

  if (current || chunks.length === 0) {
    chunks.push(current);
  }

  if (chunks.length > MAX_CHUNKS) {
    throw new Error('Secure session exceeds storage limit.');
  }

  return chunks;
}

async function getCount(key: string): Promise<number> {
  const raw = await read(countKey(key));

  if (raw === null) return 0;

  if (!/^[1-9]\d*$/.test(raw)) {
    throw new Error('Invalid secure session metadata.');
  }

  const count = Number(raw);

  if (!Number.isSafeInteger(count) || count > MAX_CHUNKS) {
    throw new Error('Invalid secure session size.');
  }

  return count;
}

async function readChunks(key: string): Promise<string | null> {
  const count = await getCount(key);

  if (!count) return null;

  const parts = await Promise.all(
    Array.from({ length: count }, (_, i) => read(`${key}.${i}`)),
  );

  if (parts.some(part => part === null)) {
    throw new Error('Incomplete secure session.');
  }

  return parts.join('');
}

async function clearChunks(key: string): Promise<void> {
  const count = await getCount(key);

  for (let i = 0; i < count; i++) {
    await remove(`${key}.${i}`);
  }

  await remove(countKey(key));
}

async function activeSlot(key: string): Promise<string | null> {
  const active = await read(pointerKey(key));

  if (
    active !== null &&
    active !== 'a' &&
    active !== 'b' &&
    active !== 'deleted'
  ) {
    throw new Error('Invalid secure session pointer.');
  }

  return active;
}

export const SecureStoreAdapter = {
  async getItem(key: string): Promise<string | null> {
    return serialize(async () => {
      if (Platform.OS === 'web') {
        return globalThis.localStorage.getItem(key);
      }

      const active = await activeSlot(key);

      if (active === 'deleted') return null;

      if (active === 'a' || active === 'b') {
        return readChunks(slotKey(key, active));
      }

      // Read sessions written by previous app versions.
      return readChunks(key);
    });
  },

  async setItem(key: string, value: string): Promise<void> {
    return serialize(async () => {
      if (Platform.OS === 'web') {
        globalThis.localStorage.setItem(key, value);
        return;
      }

      const chunks = splitValue(value);
      const active = await activeSlot(key);
      const next = active === 'a' ? 'b' : 'a';
      const target = slotKey(key, next);

      await clearChunks(target);

      // Record the count first so interrupted writes can be cleaned up.
      await write(countKey(target), String(chunks.length));

      for (let i = 0; i < chunks.length; i++) {
        await write(`${target}.${i}`, chunks[i]);
      }

      // Verify the complete replacement before making it active.
      if (await readChunks(target) !== value) {
        throw new Error('Secure session verification failed.');
      }

      await write(pointerKey(key), next);

      // The replacement is now active. Old data is no longer readable
      // through this adapter.
      await clearChunks(key).catch(() => undefined);

      if (active === 'a' || active === 'b') {
        await clearChunks(slotKey(key, active)).catch(() => undefined);
      }
    });
  },

  async removeItem(key: string): Promise<void> {
    return serialize(async () => {
      if (Platform.OS === 'web') {
        globalThis.localStorage.removeItem(key);
        return;
      }

      // Prevent an old session from being restored during cleanup.
      await write(pointerKey(key), 'deleted');

      await clearChunks(key);
      await clearChunks(slotKey(key, 'a'));
      await clearChunks(slotKey(key, 'b'));

      // Retain the deletion marker to prevent legacy fallback.
    });
  },
};
