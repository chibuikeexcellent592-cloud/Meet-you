import type { ChatMessage, UserChatPointer } from '../types/meetyou';
import { safeStorageGet, safeStorageSet } from './browserCompat';

const CHATS_CACHE_PREFIX = 'meetyou_cache_chats_v1_';
const MSGS_CACHE_PREFIX = 'meetyou_cache_msgs_v1_';
const MAX_CACHED_MESSAGES = 80;

export function saveCachedChats(uid: string, chats: UserChatPointer[]): void {
  if (!uid) return;
  try {
    safeStorageSet(`${CHATS_CACHE_PREFIX}${uid}`, JSON.stringify(chats.slice(0, 120)));
  } catch {
    // ignore quota errors
  }
}

export function loadCachedChats(uid: string): UserChatPointer[] {
  if (!uid) return [];
  try {
    const raw = safeStorageGet(`${CHATS_CACHE_PREFIX}${uid}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveCachedMessages(convId: string, messages: ChatMessage[]): void {
  if (!convId) return;
  try {
    const trimmed = messages.slice(-MAX_CACHED_MESSAGES);
    safeStorageSet(`${MSGS_CACHE_PREFIX}${convId}`, JSON.stringify(trimmed));
  } catch {
    // ignore quota errors
  }
}

export function loadCachedMessages(convId: string): ChatMessage[] {
  if (!convId) return [];
  try {
    const raw = safeStorageGet(`${MSGS_CACHE_PREFIX}${convId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function removeCachedMessage(convId: string, msgId: string): void {
  if (!convId || !msgId) return;
  try {
    const current = loadCachedMessages(convId);
    const next = current.filter((m) => m.id !== msgId);
    if (next.length !== current.length) {
      saveCachedMessages(convId, next);
    }
  } catch {
    // ignore storage errors
  }
}
