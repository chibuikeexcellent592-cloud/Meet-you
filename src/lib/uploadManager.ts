import { sendMessageApi } from './apiClient';
import { safeRandomUUID, safeStorageGet, safeStorageSet } from './browserCompat';
import { uploadMediaFile } from './media';
import type { ChatMessage, MessageType } from '../types/meetyou';

const OUTBOX_KEY_PREFIX = 'meetyou_offline_outbox_v1_';

export interface OutboxEntry {
  tempId: string;
  uid: string;
  convId: string;
  payload: Partial<ChatMessage> & { type: MessageType };
  optimisticMsg: ChatMessage;
  createdAt: number;
}

export interface BackgroundUploadItem {
  tempId: string;
  uid: string;
  convId: string;
  fileName: string;
  msgType: 'image' | 'video' | 'document';
  progress: number;
  status: 'uploading' | 'sending' | 'queued' | 'failed';
  error?: string;
  optimisticMsg: ChatMessage;
}

type QueueListener = (convId?: string) => void;

const listeners = new Set<QueueListener>();
const activeUploads = new Map<string, BackgroundUploadItem>();
let flushPromise: Promise<void> | null = null;

function notify(convId?: string): void {
  listeners.forEach((fn) => {
    try {
      fn(convId);
    } catch {
      // ignore subscriber errors
    }
  });
}

export function subscribeUploadAndOutbox(listener: QueueListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function readOutboxEntries(uid: string): OutboxEntry[] {
  if (!uid) return [];
  try {
    const raw = safeStorageGet(`${OUTBOX_KEY_PREFIX}${uid}`, 'local');
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as OutboxEntry[]) : [];
  } catch {
    return [];
  }
}

function writeOutboxEntries(uid: string, list: OutboxEntry[]): void {
  if (!uid) return;
  try {
    safeStorageSet(`${OUTBOX_KEY_PREFIX}${uid}`, JSON.stringify(list.slice(-80)), 'local');
  } catch {
    // ignore storage quota errors
  }
}

export function getPendingMessagesForConversation(uid: string, convId: string): ChatMessage[] {
  const outbox = readOutboxEntries(uid)
    .filter((entry) => entry.convId === convId)
    .map((entry) => ({
      ...entry.optimisticMsg,
      pendingStatus: 'queued' as const,
    }));

  const uploading = Array.from(activeUploads.values())
    .filter((u) => u.uid === uid && u.convId === convId && u.status !== 'failed')
    .map((u) => ({
      ...u.optimisticMsg,
      pendingStatus: (u.status === 'sending' ? 'sending' : u.status === 'queued' ? 'queued' : 'uploading') as ChatMessage['pendingStatus'],
      uploadProgress: u.progress,
    }));

  const combined = [...outbox, ...uploading];
  const dedup = new Map<string, ChatMessage>();
  for (const m of combined) dedup.set(m.id, m);
  return Array.from(dedup.values()).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
}

export function getUploadSummaryForConversation(uid: string, convId: string): {
  count: number;
  avgProgress: number | null;
} {
  const list = Array.from(activeUploads.values()).filter(
    (u) => u.uid === uid && u.convId === convId && (u.status === 'uploading' || u.status === 'sending'),
  );
  if (list.length === 0) return { count: 0, avgProgress: null };
  const total = list.reduce((sum, u) => sum + u.progress, 0);
  return { count: list.length, avgProgress: Math.round(total / list.length) };
}

export function enqueueOfflineMessage(
  uid: string,
  convId: string,
  payload: Partial<ChatMessage> & { type: MessageType },
  optimisticMsg: ChatMessage,
): OutboxEntry {
  const entry: OutboxEntry = {
    tempId: optimisticMsg.id,
    uid,
    convId,
    payload,
    optimisticMsg: {
      ...optimisticMsg,
      pendingStatus: 'queued',
    },
    createdAt: Date.now(),
  };
  const current = readOutboxEntries(uid).filter((item) => item.tempId !== entry.tempId);
  current.push(entry);
  writeOutboxEntries(uid, current);
  notify(convId);
  return entry;
}

export function removeOfflineMessage(uid: string, tempId: string): void {
  const current = readOutboxEntries(uid);
  const target = current.find((item) => item.tempId === tempId);
  const next = current.filter((item) => item.tempId !== tempId);
  writeOutboxEntries(uid, next);
  if (target) notify(target.convId);
}

export function cancelBackgroundUpload(uid: string, tempId: string): void {
  const active = activeUploads.get(tempId);
  if (active) {
    activeUploads.delete(tempId);
    const previewUrl = active.optimisticMsg?.mediaUrl;
    if (previewUrl && previewUrl.startsWith('blob:')) {
      try {
        URL.revokeObjectURL(previewUrl);
      } catch {
        // ignore
      }
    }
    notify(active.convId);
  }
  removeOfflineMessage(uid, tempId);
}

export async function flushOfflineOutbox(
  uid: string,
  onDelivered?: (convId: string, tempId: string, realMsg: ChatMessage) => void,
): Promise<number> {
  if (!uid) return 0;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return 0;
  if (flushPromise) {
    await flushPromise;
    return 0;
  }

  let flushed = 0;
  flushPromise = (async () => {
    const queue = readOutboxEntries(uid);
    if (queue.length === 0) return;

    const remaining: OutboxEntry[] = [];
    for (let i = 0; i < queue.length; i++) {
      const entry = queue[i];
      try {
        const sent = await sendMessageApi(entry.convId, entry.payload);
        flushed++;
        onDelivered?.(entry.convId, entry.tempId, sent);
        notify(entry.convId);
      } catch (err) {
        const statusCode = (err as Error & { status?: number })?.status;
        // Drop permanent 4xx rejections (blocked/muted/forbidden) so they don't loop forever
        if (typeof statusCode === 'number' && statusCode >= 400 && statusCode < 500 && statusCode !== 429) {
          notify(entry.convId);
          continue;
        }
        // Network still unstable: keep this item and any following items queued
        remaining.push(entry, ...queue.slice(i + 1));
        break;
      }
    }
    writeOutboxEntries(uid, remaining);
  })();

  try {
    await flushPromise;
  } finally {
    flushPromise = null;
  }
  return flushed;
}

export interface BackgroundMediaTaskInput {
  uid: string;
  convId: string;
  senderName: string;
  senderNumber?: string;
  senderVerified?: boolean;
  file: Blob | File;
  fileName: string;
  mimeType: string;
  msgType: 'image' | 'video' | 'document';
  caption?: string;
  viewOnce?: boolean;
  silent?: boolean;
  durationSec?: number;
  replyToId?: string;
  replyPreview?: string;
  onSent?: (tempId: string, sent: ChatMessage) => void;
  onError?: (errMessage: string) => void;
}

export function startBackgroundMediaUpload(input: BackgroundMediaTaskInput): ChatMessage {
  const tempId = `tmp_${safeRandomUUID()}`;
  let previewUrl = '';
  try {
    if (input.msgType === 'image' || input.msgType === 'video') {
      previewUrl = URL.createObjectURL(input.file);
    }
  } catch {
    previewUrl = '';
  }

  const optimisticMsg: ChatMessage = {
    id: tempId,
    convId: input.convId,
    senderId: input.uid,
    senderName: input.senderName,
    senderNumber: input.senderNumber,
    senderVerified: input.senderVerified,
    type: input.msgType,
    text: input.caption?.trim() || undefined,
    mediaUrl: previewUrl || undefined,
    mediaName: input.fileName,
    mediaMime: input.mimeType,
    mediaSize: input.file.size,
    durationSec: input.durationSec,
    viewOnce: input.viewOnce ? true : undefined,
    silent: input.silent ? true : undefined,
    replyToId: input.replyToId,
    replyPreview: input.replyPreview,
    deliveryStatus: 'sent',
    pendingStatus: 'uploading',
    uploadProgress: 0,
    createdAt: Date.now(),
  };

  const item: BackgroundUploadItem = {
    tempId,
    uid: input.uid,
    convId: input.convId,
    fileName: input.fileName,
    msgType: input.msgType,
    progress: 0,
    status: 'uploading',
    optimisticMsg,
  };
  activeUploads.set(tempId, item);
  notify(input.convId);

  void (async () => {
    try {
      const uploaded = await uploadMediaFile(input.file, input.fileName, (pct) => {
        const current = activeUploads.get(tempId);
        if (!current) return;
        current.progress = pct;
        current.optimisticMsg = {
          ...current.optimisticMsg,
          uploadProgress: pct,
          pendingStatus: 'uploading',
        };
        notify(input.convId);
      });

      const current = activeUploads.get(tempId);
      if (current) {
        current.status = 'sending';
        current.progress = 100;
        current.optimisticMsg = {
          ...current.optimisticMsg,
          mediaUrl: uploaded.mediaUrl,
          mediaSize: uploaded.size,
          pendingStatus: 'sending',
          uploadProgress: 100,
        };
        notify(input.convId);
      }

      const payload: Partial<ChatMessage> & { type: MessageType } = {
        type: input.msgType,
        text: input.caption?.trim() || undefined,
        mediaUrl: uploaded.mediaUrl,
        mediaName: uploaded.fileName,
        mediaMime: uploaded.mimeType,
        mediaSize: uploaded.size,
        durationSec: input.durationSec,
        viewOnce: (input.msgType === 'image' || input.msgType === 'video') && input.viewOnce ? true : undefined,
        silent: input.silent || undefined,
        replyToId: input.replyToId,
        replyPreview: input.replyPreview,
      };

      try {
        const sent = await sendMessageApi(input.convId, payload);
        activeUploads.delete(tempId);
        if (previewUrl) {
          try {
            URL.revokeObjectURL(previewUrl);
          } catch {
            // ignore
          }
        }
        input.onSent?.(tempId, sent);
        notify(input.convId);
      } catch (sendErr) {
        const statusCode = (sendErr as Error & { status?: number })?.status;
        if (!statusCode || statusCode >= 500 || statusCode === 429) {
          // Uploaded to storage successfully; queue message send in offline outbox
          activeUploads.delete(tempId);
          enqueueOfflineMessage(input.uid, input.convId, payload, {
            ...optimisticMsg,
            mediaUrl: uploaded.mediaUrl,
            mediaSize: uploaded.size,
            pendingStatus: 'queued',
          });
        } else {
          throw sendErr;
        }
      }
    } catch (err) {
      activeUploads.delete(tempId);
      if (previewUrl) {
        try {
          URL.revokeObjectURL(previewUrl);
        } catch {
          // ignore
        }
      }
      const errMsg = err instanceof Error ? err.message : `Upload failed for ${input.fileName}`;
      input.onError?.(errMsg);
      notify(input.convId);
    }
  })();

  return optimisticMsg;
}
