import type {
  ActivityEvent,
  Announcement,
  AuditLog,
  BlockedUser,
  CallRecord,
  ChatMessage,
  ContactItem,
  Conversation,
  ConversationMember,
  MessageType,
  NotificationItem,
  OfficialBroadcastDrop,
  PendingGroupMember,
  ReportRecord,
  ScheduledCallItem,
  ScheduledMessageItem,
  SiteConfig,
  StarredMessage,
  StatusUpdate,
  StickerItem,
  StorageSummaryResponse,
  UserChatPointer,
  UserProfile,
} from '../types/meetyou';

// Session token stays strictly in JS memory (paired with HttpOnly cookie on server)
let memorySessionToken: string | null = null;

export function setSessionToken(token: string | null): void {
  memorySessionToken = token;
}

export function getSessionToken(): string | null {
  return memorySessionToken;
}

const ADMIN_RETURN_KEY = 'meetyou_admin_return_token';
const ADMIN_RETURN_LABEL_KEY = 'meetyou_admin_return_label';

export function saveAdminReturnToken(token: string, label = 'Founder Admin'): void {
  try {
    sessionStorage.setItem(ADMIN_RETURN_KEY, token);
    sessionStorage.setItem(ADMIN_RETURN_LABEL_KEY, label);
  } catch {
    // ignore storage restriction
  }
}

export function getAdminReturnSession(): { token: string; label: string } | null {
  try {
    const token = sessionStorage.getItem(ADMIN_RETURN_KEY);
    if (!token) return null;
    const label = sessionStorage.getItem(ADMIN_RETURN_LABEL_KEY) || 'Founder Admin';
    return { token, label };
  } catch {
    return null;
  }
}

export function clearAdminReturnToken(): void {
  try {
    sessionStorage.removeItem(ADMIN_RETURN_KEY);
    sessionStorage.removeItem(ADMIN_RETURN_LABEL_KEY);
  } catch {
    // ignore
  }
}

export async function restoreAdminReturnSession(): Promise<{ user: UserProfile; siteConfig: SiteConfig } | null> {
  const saved = getAdminReturnSession();
  if (!saved) return null;
  setSessionToken(saved.token);
  const res = await apiFetch<{ user: UserProfile; siteConfig: SiteConfig }>('/api/auth/me');
  clearAdminReturnToken();
  return res;
}

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/+$/, '');

function resolveApiUrl(url: string): string {
  const clean = url.startsWith('/') ? url : `/${url}`;
  return API_BASE_URL ? `${API_BASE_URL}${clean}` : clean;
}

export async function apiFetch<T = unknown>(url: string, options: RequestInit = {}): Promise<T> {
  const method = (options.method || 'GET').toUpperCase();
  const isFormData = typeof FormData !== 'undefined' && options.body instanceof FormData;
  const timeoutMs = isFormData ? 60_000 : 15_000;
  const maxAttempts = method === 'GET' ? 2 : 1;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const headers = new Headers(options.headers || {});
    if (!headers.has('Content-Type') && !isFormData) {
      headers.set('Content-Type', 'application/json');
    }
    headers.set('X-Requested-With', 'MeetYouWeb');
    if (memorySessionToken && !headers.has('Authorization')) {
      headers.set('Authorization', `Bearer ${memorySessionToken}`);
    }

    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), timeoutMs);
    const onExternalAbort = () => controller.abort();
    if (options.signal) {
      if (options.signal.aborted) {
        clearTimeout(timer);
        throw new Error('Request cancelled');
      }
      options.signal.addEventListener('abort', onExternalAbort, { once: true });
    }

    try {
      const res = await fetch(resolveApiUrl(url), {
        ...options,
        headers,
        credentials: 'include',
        signal: controller.signal,
      });

      const text = await res.text();
      let parsed: Record<string, unknown> = {};
      try {
        parsed = text ? (JSON.parse(text) as Record<string, unknown>) : {};
      } catch {
        parsed = {};
      }

      if (!res.ok) {
        if (attempt + 1 < maxAttempts && (res.status === 502 || res.status === 503 || res.status === 504)) {
          await new Promise((r) => setTimeout(r, 250));
          continue;
        }
        if (res.status === 405 && !parsed.error) {
          throw new Error(
            'Server rejected POST method (405). Ensure API backend / Cloudflare Worker routing is active for /api/*.',
          );
        }
        const err = new Error(
          typeof parsed.error === 'string' ? parsed.error : `Request failed (${res.status})`,
        ) as Error & {
          status?: number;
          accountStatus?: string;
          suspensionReason?: string;
          maintenanceMode?: boolean;
        };
        err.status = res.status;
        if (typeof parsed.accountStatus === 'string') err.accountStatus = parsed.accountStatus;
        if (typeof parsed.reason === 'string') err.suspensionReason = parsed.reason;
        if (parsed.maintenanceMode === true) err.maintenanceMode = true;
        throw err;
      }
      return parsed as T;
    } catch (err) {
      const isAbort = err instanceof Error && err.name === 'AbortError';
      if (attempt + 1 < maxAttempts && !options.signal?.aborted && (isAbort || err instanceof TypeError)) {
        await new Promise((r) => setTimeout(r, 250));
        continue;
      }
      if (isAbort) {
        throw new Error('Request timed out. Please check your connection and try again.');
      }
      throw err;
    } finally {
      clearTimeout(timer);
      if (options.signal) {
        options.signal.removeEventListener('abort', onExternalAbort);
      }
    }
  }
  throw new Error('Request failed');
}

// --- Public Site Config & Admin Status ---
export async function fetchSiteConfig(): Promise<SiteConfig> {
  const res = await apiFetch<{ siteConfig: SiteConfig }>('/api/site-config');
  return res.siteConfig;
}

export async function fetchAdminStatus(): Promise<{ envConfigured: boolean; claimed: boolean }> {
  return apiFetch('/api/admin/status');
}

// --- Auth ---
export async function registerAccount(payload: {
  displayName: string;
  password?: string;
  e2eePublicKey?: string;
  deviceLabel?: string;
}): Promise<{ token: string; user: UserProfile; siteConfig: SiteConfig }> {
  const res = await apiFetch<{ token: string; user: UserProfile; siteConfig: SiteConfig }>('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  setSessionToken(res.token);
  return res;
}

export interface LoginResult {
  requiresTwoStep?: boolean;
  hintName?: string;
  token?: string;
  user?: UserProfile;
  siteConfig?: SiteConfig;
}

export async function loginAccount(payload: {
  identifier: string;
  password?: string;
  twoStepPin?: string;
  deviceLabel?: string;
}): Promise<LoginResult> {
  const res = await apiFetch<LoginResult>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  if (res.token) {
    setSessionToken(res.token);
  }
  return res;
}

export async function loginAdminPortal(payload: {
  email: string;
  password: string;
}): Promise<{ token: string; user: UserProfile; siteConfig: SiteConfig }> {
  const res = await apiFetch<{ token: string; user: UserProfile; siteConfig: SiteConfig }>('/api/admin/login', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  setSessionToken(res.token);
  return res;
}

export async function submitSuspendedAppealApi(payload: {
  identifier: string;
  reason: string;
}): Promise<{ ok: boolean; id?: string }> {
  return apiFetch('/api/auth/appeal', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function restoreSession(): Promise<{
  token: string;
  user: UserProfile;
  siteConfig: SiteConfig;
} | {
  suspended: {
    accountStatus: 'suspended' | 'banned';
    reason: string;
    name?: string;
    number?: string;
    siteConfig: SiteConfig;
  };
} | null> {
  try {
    const res = await apiFetch<{
      authenticated?: boolean;
      token?: string;
      user?: UserProfile | null;
      accountStatus?: 'suspended' | 'banned';
      reason?: string;
      suspendedName?: string;
      suspendedNumber?: string;
      siteConfig: SiteConfig;
    }>('/api/auth/me');
    if (res.accountStatus === 'suspended' || res.accountStatus === 'banned') {
      setSessionToken(null);
      return {
        suspended: {
          accountStatus: res.accountStatus,
          reason: res.reason || 'Violation of platform community guidelines.',
          name: res.suspendedName,
          number: res.suspendedNumber,
          siteConfig: res.siteConfig,
        },
      };
    }
    if (res.authenticated === false || !res.token || !res.user) {
      setSessionToken(null);
      return null;
    }
    setSessionToken(res.token);
    return { token: res.token, user: res.user, siteConfig: res.siteConfig };
  } catch {
    setSessionToken(null);
    return null;
  }
}

export async function logoutAccount(): Promise<void> {
  try {
    await apiFetch('/api/auth/logout', { method: 'POST' });
  } finally {
    setSessionToken(null);
  }
}

export async function updateMyProfile(patch: Partial<UserProfile>): Promise<UserProfile> {
  const res = await apiFetch<{ user: UserProfile }>('/api/auth/me', {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
  return res.user;
}

export async function changeMyPassword(currentPassword: string | undefined, newPassword: string): Promise<UserProfile> {
  const res = await apiFetch<{ ok: boolean; user: UserProfile }>('/api/auth/change-password', {
    method: 'POST',
    body: JSON.stringify({ currentPassword, newPassword }),
  });
  return res.user;
}

export async function setTwoStepApi(enabled: boolean, pin?: string): Promise<UserProfile> {
  const res = await apiFetch<{ user: UserProfile }>('/api/auth/two-step', {
    method: 'POST',
    body: JSON.stringify({ enabled, pin }),
  });
  return res.user;
}

export async function addPasskeyApi(label: string): Promise<UserProfile> {
  const res = await apiFetch<{ user: UserProfile }>('/api/auth/passkeys', {
    method: 'POST',
    body: JSON.stringify({ label }),
  });
  return res.user;
}

export async function deletePasskeyApi(id: string): Promise<UserProfile> {
  const res = await apiFetch<{ user: UserProfile }>(`/api/auth/passkeys/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
  return res.user;
}

export async function rotatePrivateNumberApi(): Promise<UserProfile> {
  const res = await apiFetch<{ user: UserProfile }>('/api/auth/rotate-number', {
    method: 'POST',
  });
  return res.user;
}

export async function rotateQrTokenApi(): Promise<UserProfile> {
  const res = await apiFetch<{ user: UserProfile }>('/api/auth/rotate-qr', {
    method: 'POST',
  });
  return res.user;
}

export async function exportAccountBackupApi(): Promise<Record<string, unknown>> {
  return apiFetch('/api/account/backup');
}

export async function restoreAccountBackupApi(backupData: Record<string, unknown>): Promise<{
  ok: boolean;
  user: UserProfile;
  restoredContacts: number;
  restoredFavourites: number;
  restoredStickers: number;
}> {
  return apiFetch('/api/account/backup/restore', {
    method: 'POST',
    body: JSON.stringify(backupData),
  });
}

export async function deleteMyAccount(): Promise<void> {
  await apiFetch('/api/auth/me', { method: 'DELETE' });
  setSessionToken(null);
}

export async function chatLockPinApi(payload: {
  action: 'setup' | 'verify' | 'change';
  pin: string;
  currentPin?: string;
}): Promise<{ ok: boolean; verified: boolean; user: UserProfile }> {
  return apiFetch('/api/auth/chat-lock-pin', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function linkDeviceSessionApi(payload: {
  label: string;
  platform?: string;
}): Promise<{ device: { deviceId: string; label: string; platform: string; lastActiveAt: string }; user: UserProfile }> {
  return apiFetch('/api/auth/devices/link', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function removeDeviceSessionApi(deviceId: string): Promise<UserProfile> {
  const res = await apiFetch<{ ok: boolean; user: UserProfile }>(
    `/api/auth/devices/${encodeURIComponent(deviceId)}`,
    { method: 'DELETE' },
  );
  return res.user;
}

// --- Users, Contacts, Blocked, Starred ---
export async function lookupUserByNumberApi(number: string): Promise<UserProfile | null> {
  const clean = number.replace(/\D/g, '');
  if (clean.length !== 10) return null;
  const res = await apiFetch<{ user: UserProfile | null }>(
    `/api/users/lookup-number?number=${encodeURIComponent(clean)}`,
  );
  return res.user;
}

export async function searchUsersApi(q: string): Promise<UserProfile[]> {
  const res = await apiFetch<{ users: UserProfile[] }>(`/api/users/search?q=${encodeURIComponent(q)}`);
  return res.users;
}

export async function fetchUserDirectory(): Promise<UserProfile[]> {
  const res = await apiFetch<{ users: UserProfile[] }>('/api/users/directory');
  return res.users;
}

export async function fetchUserById(uid: string): Promise<UserProfile | null> {
  try {
    const res = await apiFetch<{ user: UserProfile }>(`/api/users/${encodeURIComponent(uid)}`);
    return res.user;
  } catch {
    return null;
  }
}

export async function fetchContacts(): Promise<ContactItem[]> {
  const res = await apiFetch<{ contacts: ContactItem[] }>('/api/contacts');
  return res.contacts;
}

export async function addContactApi(
  contactUid: string,
  extra?: {
    firstName?: string;
    lastName?: string;
    nickname?: string;
    notes?: string;
    customPhotoURL?: string;
  },
): Promise<ContactItem[]> {
  const res = await apiFetch<{ contacts: ContactItem[] }>('/api/contacts', {
    method: 'POST',
    body: JSON.stringify({ contactUid, ...(extra || {}) }),
  });
  return res.contacts;
}

export async function updateContactApi(
  contactUid: string,
  patch: {
    firstName?: string;
    lastName?: string;
    nickname?: string;
    notes?: string;
    customPhotoURL?: string;
  },
): Promise<{ contact: ContactItem; contacts: ContactItem[] }> {
  return apiFetch<{ contact: ContactItem; contacts: ContactItem[] }>(
    `/api/contacts/${encodeURIComponent(contactUid)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(patch),
    },
  );
}

export async function removeContactApi(contactUid: string): Promise<void> {
  await apiFetch(`/api/contacts/${encodeURIComponent(contactUid)}`, { method: 'DELETE' });
}

export async function fetchBlockedUsers(): Promise<BlockedUser[]> {
  const res = await apiFetch<{ blocked: BlockedUser[] }>('/api/blocked');
  return res.blocked;
}

export async function blockUserApi(blockedUid: string, blockedName?: string, reason?: string): Promise<BlockedUser[]> {
  const res = await apiFetch<{ blocked: BlockedUser[] }>('/api/blocked', {
    method: 'POST',
    body: JSON.stringify({ blockedUid, blockedName, reason }),
  });
  return res.blocked;
}

export async function unblockUserApi(blockedUid: string): Promise<void> {
  await apiFetch(`/api/blocked/${encodeURIComponent(blockedUid)}`, { method: 'DELETE' });
}

export async function fetchStarredMessages(): Promise<StarredMessage[]> {
  const res = await apiFetch<{ starred: StarredMessage[] }>('/api/starred');
  return res.starred;
}

export async function toggleStarMessageApi(payload: {
  msgId: string;
  convId: string;
  senderName?: string;
  previewText: string;
}): Promise<{ starred: boolean; items: StarredMessage[] }> {
  return apiFetch('/api/starred', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

// --- Favourites & Stickers ---
export async function fetchFavouritesApi(): Promise<string[]> {
  const res = await apiFetch<{ favourites: string[] }>('/api/favourites');
  return res.favourites;
}

export async function toggleFavouriteApi(targetId: string): Promise<{ isFavourite: boolean; favourites: string[] }> {
  return apiFetch('/api/favourites/toggle', {
    method: 'POST',
    body: JSON.stringify({ targetId }),
  });
}

export async function fetchStickersApi(): Promise<StickerItem[]> {
  const res = await apiFetch<{ stickers: StickerItem[] }>('/api/stickers');
  return res.stickers;
}

export async function createStickerApi(payload: {
  name: string;
  packName?: string;
  imageUrl: string;
  isPublic?: boolean;
}): Promise<StickerItem> {
  const res = await apiFetch<{ sticker: StickerItem }>('/api/stickers', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return res.sticker;
}

export async function deleteStickerApi(stickerId: string): Promise<void> {
  await apiFetch(`/api/stickers/${encodeURIComponent(stickerId)}`, { method: 'DELETE' });
}

export async function toggleFavouriteStickerApi(stickerId: string): Promise<{
  ok: boolean;
  isFavourite: boolean;
  favouriteStickerIds: string[];
  user: UserProfile;
}> {
  return apiFetch(`/api/stickers/${encodeURIComponent(stickerId)}/favourite`, { method: 'POST' });
}

// --- Chats & Messages ---
export async function fetchUserChats(): Promise<UserChatPointer[]> {
  const res = await apiFetch<{ chats: UserChatPointer[] }>('/api/chats');
  return res.chats;
}

export async function updateChatPrefsApi(
  convId: string,
  prefs: Partial<Pick<UserChatPointer, 'pinned' | 'archived' | 'muted' | 'locked' | 'unreadCount'>>,
): Promise<void> {
  await apiFetch(`/api/chats/${encodeURIComponent(convId)}`, {
    method: 'PATCH',
    body: JSON.stringify(prefs),
  });
}

export async function clearChatApi(convId: string): Promise<void> {
  await apiFetch(`/api/chats/${encodeURIComponent(convId)}/clear`, { method: 'POST' });
}

export async function deleteChatApi(convId: string): Promise<void> {
  await apiFetch(`/api/chats/${encodeURIComponent(convId)}`, { method: 'DELETE' });
}

export async function fetchStorageSummaryApi(): Promise<StorageSummaryResponse> {
  return apiFetch('/api/storage/summary');
}

export async function deleteConversationMediaApi(convId: string, msgId: string): Promise<void> {
  await apiFetch(`/api/conversations/${encodeURIComponent(convId)}/media/${encodeURIComponent(msgId)}`, {
    method: 'DELETE',
  });
}

export async function createOrOpenDirectChatApi(peerUid: string): Promise<string> {
  const res = await apiFetch<{ convId: string }>('/api/chats/direct', {
    method: 'POST',
    body: JSON.stringify({ peerUid }),
  });
  return res.convId;
}

export async function createGroupChatApi(payload: {
  title: string;
  description?: string;
  photoURL?: string;
  memberUids: string[];
  onlyAdminsPost?: boolean;
  onlyAdminsEditInfo?: boolean;
  allowMemberInvites?: boolean;
  approveNewMembers?: boolean;
  allowMediaSharing?: boolean;
  allowPollsAndEvents?: boolean;
  topicsEnabled?: boolean;
  slowModeSec?: number;
  disappearingSec?: number;
}): Promise<{ convId: string; inviteCode: string; conversation: Conversation }> {
  return apiFetch('/api/chats/group', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function joinGroupByCodeApi(
  inviteCode: string,
): Promise<{ convId: string; title?: string; pendingApproval?: boolean }> {
  return apiFetch('/api/chats/join', {
    method: 'POST',
    body: JSON.stringify({ inviteCode }),
  });
}

export async function fetchConversationDetail(convId: string): Promise<{
  conversation: Conversation;
  members: ConversationMember[];
  pendingMembers?: PendingGroupMember[];
}> {
  return apiFetch(`/api/conversations/${encodeURIComponent(convId)}`);
}

export async function updateConversationApi(
  convId: string,
  patch: Partial<Conversation> & {
    regenerateInvite?: boolean;
    topicAction?: 'add' | 'delete';
    topicId?: string;
    topicTitle?: string;
    pendingAction?: 'approve' | 'reject';
    targetUid?: string;
    memberMuteAction?: 'mute' | 'unmute';
  },
): Promise<Conversation> {
  const res = await apiFetch<{ conversation: Conversation }>(`/api/conversations/${encodeURIComponent(convId)}`, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
  return res.conversation;
}

export async function deleteGroupConversationApi(convId: string): Promise<void> {
  await apiFetch(`/api/conversations/${encodeURIComponent(convId)}`, {
    method: 'DELETE',
  });
}

export async function addGroupMemberApi(convId: string, uid: string): Promise<void> {
  await apiFetch(`/api/conversations/${encodeURIComponent(convId)}/members`, {
    method: 'POST',
    body: JSON.stringify({ uid }),
  });
}

export async function updateGroupMemberRoleApi(convId: string, uid: string, role: 'admin' | 'member'): Promise<void> {
  await apiFetch(`/api/conversations/${encodeURIComponent(convId)}/members/${encodeURIComponent(uid)}`, {
    method: 'PATCH',
    body: JSON.stringify({ role }),
  });
}

export async function removeGroupMemberApi(convId: string, uid: string): Promise<void> {
  await apiFetch(`/api/conversations/${encodeURIComponent(convId)}/members/${encodeURIComponent(uid)}`, {
    method: 'DELETE',
  });
}

export async function fetchMessagesApi(convId: string, topicId?: string): Promise<ChatMessage[]> {
  const qs = topicId ? `?topicId=${encodeURIComponent(topicId)}` : '';
  const res = await apiFetch<{ messages: ChatMessage[] }>(
    `/api/conversations/${encodeURIComponent(convId)}/messages${qs}`,
  );
  return res.messages;
}

export async function sendMessageApi(
  convId: string,
  payload: Partial<ChatMessage> & { type: MessageType },
): Promise<ChatMessage> {
  const res = await apiFetch<{ message: ChatMessage }>(
    `/api/conversations/${encodeURIComponent(convId)}/messages`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
  );
  return res.message;
}

export async function patchMessageApi(
  convId: string,
  msgId: string,
  patch: {
    reactionEmoji?: string;
    editText?: string;
    deleteForAll?: boolean;
    deleteForMe?: boolean;
    pinned?: boolean;
  },
): Promise<ChatMessage> {
  const res = await apiFetch<{ message: ChatMessage }>(
    `/api/conversations/${encodeURIComponent(convId)}/messages/${encodeURIComponent(msgId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(patch),
    },
  );
  return res.message;
}

export async function votePollMessageApi(convId: string, msgId: string, optionId: string): Promise<ChatMessage> {
  const res = await apiFetch<{ message: ChatMessage }>(
    `/api/conversations/${encodeURIComponent(convId)}/messages/${encodeURIComponent(msgId)}/vote`,
    {
      method: 'POST',
      body: JSON.stringify({ optionId }),
    },
  );
  return res.message;
}

export async function markViewOnceApi(convId: string, msgId: string): Promise<ChatMessage> {
  const res = await apiFetch<{ message: ChatMessage }>(
    `/api/conversations/${encodeURIComponent(convId)}/messages/${encodeURIComponent(msgId)}/view-once`,
    { method: 'POST' },
  );
  return res.message;
}

export async function fetchScheduledMessagesApi(convId: string): Promise<ScheduledMessageItem[]> {
  const res = await apiFetch<{ scheduled: ScheduledMessageItem[] }>(
    `/api/conversations/${encodeURIComponent(convId)}/scheduled`,
  );
  return res.scheduled;
}

export async function scheduleMessageApi(
  convId: string,
  payload: {
    type?: MessageType;
    text?: string;
    mediaUrl?: string;
    mediaName?: string;
    mediaMime?: string;
    mediaSize?: number;
    durationSec?: number;
    silent?: boolean;
    topicId?: string;
    topicTitle?: string;
    scheduledAt: number;
  },
): Promise<ScheduledMessageItem> {
  const res = await apiFetch<{ scheduledItem: ScheduledMessageItem }>(
    `/api/conversations/${encodeURIComponent(convId)}/scheduled`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
  );
  return res.scheduledItem;
}

export async function cancelScheduledMessageApi(convId: string, schedId: string): Promise<void> {
  await apiFetch(
    `/api/conversations/${encodeURIComponent(convId)}/scheduled/${encodeURIComponent(schedId)}`,
    { method: 'DELETE' },
  );
}

// --- Statuses ---
export async function fetchStatusesApi(): Promise<StatusUpdate[]> {
  const res = await apiFetch<{ statuses: StatusUpdate[] }>('/api/statuses');
  return res.statuses;
}

export async function postStatusApi(payload: {
  type: 'text' | 'image' | 'video';
  text?: string;
  bgColor?: string;
  mediaUrl?: string;
  caption?: string;
  filter?: string;
  textOverlay?: StatusUpdate['textOverlay'];
  stickerOverlay?: { imageUrl: string; name: string };
  textStyle?: 'sans' | 'serif' | 'mono';
  excludedUids?: string[];
  closeFriendsOnly?: boolean;
  resharedFrom?: { uid: string; authorName: string };
  visibility?: 'everyone' | 'contacts' | 'excluded' | 'close_friends';
}): Promise<StatusUpdate> {
  const res = await apiFetch<{ status: StatusUpdate }>('/api/statuses', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return res.status;
}

export async function viewStatusApi(statusId: string, reaction?: string): Promise<StatusUpdate> {
  const res = await apiFetch<{ status: StatusUpdate }>(`/api/statuses/${encodeURIComponent(statusId)}/view`, {
    method: 'POST',
    body: JSON.stringify({ reaction }),
  });
  return res.status;
}

export async function deleteStatusApi(statusId: string): Promise<void> {
  await apiFetch(`/api/statuses/${encodeURIComponent(statusId)}`, { method: 'DELETE' });
}

// --- Calls ---
export async function fetchCallsApi(): Promise<CallRecord[]> {
  const res = await apiFetch<{ calls: CallRecord[] }>('/api/calls');
  return res.calls;
}

export async function createCallRecordApi(payload: {
  id?: string;
  calleeId: string;
  convId?: string;
  callType: 'voice' | 'video';
}): Promise<CallRecord> {
  const res = await apiFetch<{ call: CallRecord }>('/api/calls', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return res.call;
}

let cachedRtcConfig: { iceServers: RTCIceServer[]; expiresAt: number } | null = null;
let rtcPrefetchPromise: Promise<{ iceServers: RTCIceServer[] }> | null = null;

export async function getRtcConfigCached(): Promise<{ iceServers: RTCIceServer[] }> {
  const now = Date.now();
  if (cachedRtcConfig && cachedRtcConfig.expiresAt > now) {
    return { iceServers: cachedRtcConfig.iceServers };
  }
  if (!rtcPrefetchPromise) {
    rtcPrefetchPromise = apiFetch<{ iceServers: RTCIceServer[] }>('/api/rtc-config')
      .then((res) => {
        const list =
          Array.isArray(res?.iceServers) && res.iceServers.length > 0
            ? res.iceServers
            : [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }];
        cachedRtcConfig = { iceServers: list, expiresAt: Date.now() + 5 * 60_000 };
        return { iceServers: list };
      })
      .catch(() => ({
        iceServers: [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }],
      }))
      .finally(() => {
        rtcPrefetchPromise = null;
      });
  }
  return rtcPrefetchPromise;
}

export function prefetchRtcConfig(): void {
  void getRtcConfigCached();
}

export async function pollPendingCallsApi(): Promise<{
  offers: Array<{ offer: Record<string, unknown>; candidates: Array<{ fromUid: string; candidate: unknown }> }>;
  signals: Array<Record<string, unknown>>;
}> {
  return apiFetch('/api/calls/pending');
}

export async function sendCallSignalFallbackApi(
  callId: string,
  payload: Record<string, unknown>,
): Promise<{ ok: boolean; delivered?: number; queued?: boolean }> {
  return apiFetch(`/api/calls/${encodeURIComponent(callId)}/signal`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function updateCallRecordApi(
  callId: string,
  patch: {
    status?: CallRecord['status'];
    durationSec?: number;
    recordingUrl?: string;
    recordingMime?: string;
    recordingSize?: number;
  },
): Promise<CallRecord> {
  const res = await apiFetch<{ call: CallRecord }>(`/api/calls/${encodeURIComponent(callId)}`, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
  return res.call;
}

export async function fetchScheduledCallsApi(): Promise<ScheduledCallItem[]> {
  const res = await apiFetch<{ scheduledCalls: ScheduledCallItem[] }>('/api/calls/scheduled');
  return res.scheduledCalls;
}

export async function createScheduledCallApi(payload: {
  peerUid: string;
  callType: 'voice' | 'video';
  title?: string;
  scheduledAt: number;
}): Promise<ScheduledCallItem> {
  const res = await apiFetch<{ scheduledCall: ScheduledCallItem }>('/api/calls/scheduled', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return res.scheduledCall;
}

export async function deleteScheduledCallApi(id: string): Promise<void> {
  await apiFetch(`/api/calls/scheduled/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

// --- Notifications & Reports ---
export async function fetchNotificationsApi(): Promise<NotificationItem[]> {
  const res = await apiFetch<{ notifications: NotificationItem[] }>('/api/notifications');
  return res.notifications;
}

export async function markNotificationReadApi(id: string): Promise<void> {
  await apiFetch(`/api/notifications/${encodeURIComponent(id)}/read`, { method: 'PATCH' });
}

export async function markAllNotificationsReadApi(): Promise<void> {
  await apiFetch('/api/notifications/read-all', { method: 'POST' });
}

export async function submitReportApi(payload: {
  targetType: 'user' | 'group' | 'message';
  targetId: string;
  targetLabel?: string;
  reason: string;
  details?: string;
  reportedExcerpt?: string;
}): Promise<ReportRecord> {
  const res = await apiFetch<{ report: ReportRecord }>('/api/reports', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return res.report;
}

// --- Admin Full Control, God-Mode Eyes & Website Editor ---
export interface AdminOverviewResponse {
  users: UserProfile[];
  conversations: Conversation[];
  reports: ReportRecord[];
  announcements: Announcement[];
  statuses: StatusUpdate[];
  calls: CallRecord[];
  stickers: StickerItem[];
  scheduledCalls: ScheduledCallItem[];
  totalMessages: number;
  activityFeed: ActivityEvent[];
  auditLogs: AuditLog[];
  siteConfig: SiteConfig;
  onlineUids: string[];
  callMetrics: { activeCalls: number; totalSignaled: number; failedSignals: number };
}

export interface AdminUserInspection {
  user: UserProfile;
  contacts: ContactItem[];
  blocked: BlockedUser[];
  starred: StarredMessage[];
  chats: UserChatPointer[];
  calls: CallRecord[];
  statuses: StatusUpdate[];
  stickers: StickerItem[];
}

export async function fetchAdminOverview(): Promise<AdminOverviewResponse> {
  return apiFetch('/api/admin/overview');
}

export async function adminFetchConversationMessages(convId: string): Promise<{
  conversation: Conversation;
  members: ConversationMember[];
  pendingMembers?: PendingGroupMember[];
  messages: ChatMessage[];
}> {
  return apiFetch(`/api/admin/conversations/${encodeURIComponent(convId)}/messages`);
}

export async function adminJoinConversationApi(convId: string): Promise<{ ok: boolean; conversation: Conversation }> {
  return apiFetch(`/api/admin/conversations/${encodeURIComponent(convId)}/join`, { method: 'POST' });
}

export async function adminCreateGroupApi(payload: {
  title: string;
  description?: string;
  photoURL?: string;
  memberUids?: string[];
  onlyAdminsPost?: boolean;
  approveNewMembers?: boolean;
  allowMediaSharing?: boolean;
  allowPollsAndEvents?: boolean;
  topicsEnabled?: boolean;
}): Promise<{ conversation: Conversation }> {
  return apiFetch('/api/admin/conversations', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function adminClearConversationApi(convId: string): Promise<{ ok: boolean }> {
  return apiFetch(`/api/admin/conversations/${encodeURIComponent(convId)}/clear`, { method: 'POST' });
}

export async function adminInjectMessage(
  convId: string,
  text: string,
  type: 'text' | 'system' = 'text',
): Promise<ChatMessage> {
  const res = await apiFetch<{ message: ChatMessage }>(
    `/api/admin/conversations/${encodeURIComponent(convId)}/messages`,
    {
      method: 'POST',
      body: JSON.stringify({ text, type }),
    },
  );
  return res.message;
}

export async function adminEditMessageApi(
  convId: string,
  msgId: string,
  patch: {
    text?: string;
    title?: string;
    ctaLabel?: string;
    ctaUrl?: string;
    mediaUrl?: string;
    mediaType?: 'image' | 'video';
  },
): Promise<ChatMessage> {
  const res = await apiFetch<{ ok: boolean; message: ChatMessage }>(
    `/api/admin/conversations/${encodeURIComponent(convId)}/messages/${encodeURIComponent(msgId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(patch),
    },
  );
  return res.message;
}

export async function adminDeleteMessage(convId: string, msgId: string): Promise<void> {
  await apiFetch(
    `/api/admin/conversations/${encodeURIComponent(convId)}/messages/${encodeURIComponent(msgId)}`,
    { method: 'DELETE' },
  );
}

export async function adminInspectUser(uid: string): Promise<AdminUserInspection> {
  return apiFetch(`/api/admin/users/${encodeURIComponent(uid)}/inspect`);
}

export async function adminImpersonateUser(uid: string): Promise<{
  token: string;
  user: UserProfile;
  siteConfig: SiteConfig;
}> {
  const prevToken = getSessionToken();
  const res = await apiFetch<{ token: string; user: UserProfile; siteConfig: SiteConfig }>(
    `/api/admin/impersonate/${encodeURIComponent(uid)}`,
    { method: 'POST' },
  );
  if (prevToken) saveAdminReturnToken(prevToken, 'Founder Admin');
  setSessionToken(res.token);
  return res;
}

export async function adminDeleteStatus(id: string): Promise<void> {
  await apiFetch(`/api/admin/statuses/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export async function adminDeleteCall(id: string): Promise<void> {
  await apiFetch(`/api/admin/calls/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export async function adminCreateUserApi(payload: {
  displayName: string;
  password?: string;
  username?: string;
  privateNumber?: string;
  email?: string;
  bio?: string;
  department?: string;
  jobTitle?: string;
  role?: 'user' | 'admin' | 'founder';
  accountStatus?: 'active' | 'suspended' | 'banned' | 'deactivated';
  verified?: boolean;
  canMessageOfficial?: boolean;
}): Promise<UserProfile> {
  const res = await apiFetch<{ user: UserProfile }>('/api/admin/users', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return res.user;
}

export async function adminUpdateUserApi(
  uid: string,
  patch: Omit<Partial<UserProfile>, 'canMessageOfficial'> & {
    canMessageOfficial?: boolean | null;
    newPassword?: string;
    clearPassword?: boolean;
  },
): Promise<UserProfile> {
  const res = await apiFetch<{ user: UserProfile }>(`/api/admin/users/${encodeURIComponent(uid)}`, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
  return res.user;
}

export async function adminDeleteUserApi(uid: string): Promise<void> {
  await apiFetch(`/api/admin/users/${encodeURIComponent(uid)}`, { method: 'DELETE' });
}

export async function adminDeleteAllUsersApi(): Promise<{ removed: number }> {
  return apiFetch('/api/admin/users/delete-all', { method: 'POST' });
}

export async function adminUpdateConversationApi(
  convId: string,
  patch: Partial<Conversation>,
): Promise<Conversation> {
  const res = await apiFetch<{ conversation: Conversation }>(`/api/admin/conversations/${encodeURIComponent(convId)}`, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
  return res.conversation;
}

export async function adminDeleteConversationApi(convId: string): Promise<void> {
  await apiFetch(`/api/admin/conversations/${encodeURIComponent(convId)}`, { method: 'DELETE' });
}

export async function adminUpdateReportApi(
  reportId: string,
  patch: { status?: ReportRecord['status']; resolutionNote?: string },
): Promise<ReportRecord> {
  const res = await apiFetch<{ report: ReportRecord }>(`/api/admin/reports/${encodeURIComponent(reportId)}`, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
  return res.report;
}

export async function adminSaveSiteConfigApi(config: Partial<SiteConfig>): Promise<SiteConfig> {
  const res = await apiFetch<{ siteConfig: SiteConfig }>('/api/admin/site-config', {
    method: 'PUT',
    body: JSON.stringify(config),
  });
  return res.siteConfig;
}

export async function adminResetSiteConfigApi(): Promise<SiteConfig> {
  const res = await apiFetch<{ siteConfig: SiteConfig }>('/api/admin/site-config', {
    method: 'PUT',
    body: JSON.stringify({ resetToDefaults: true }),
  });
  return res.siteConfig;
}

export async function adminBroadcastApi(payload: {
  title: string;
  body: string;
  type: 'announcement' | 'maintenance' | 'update';
  targetAudience: 'all' | 'admins' | 'verified';
}): Promise<{ announcement: Announcement; recipients: number }> {
  return apiFetch('/api/admin/broadcast', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function adminDeleteAnnouncementApi(id: string): Promise<void> {
  await apiFetch(`/api/admin/announcements/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export async function adminExportBackupApi(): Promise<Record<string, unknown>> {
  return apiFetch('/api/admin/export-backup');
}

export async function adminBulkVerifyUsersApi(verified: boolean): Promise<{ updated: number }> {
  return apiFetch('/api/admin/users/bulk-verify', {
    method: 'POST',
    body: JSON.stringify({ verified }),
  });
}

export async function adminPurgeExpiredStatusesApi(): Promise<{ removed: number }> {
  return apiFetch('/api/admin/statuses/purge-expired', {
    method: 'POST',
  });
}

export interface AdminOfficialAccountSummary {
  account: UserProfile;
  totalDirectChats: number;
  activeRecipientCount: number;
  allowOfficialUserMessages?: boolean;
  broadcastDrops?: OfficialBroadcastDrop[];
  recentDispatches: Array<{
    id: string;
    convId: string;
    text: string;
    recipientName: string;
    createdAt?: number | null;
  }>;
}

export async function adminGetOfficialAccountApi(): Promise<AdminOfficialAccountSummary> {
  return apiFetch<AdminOfficialAccountSummary>('/api/admin/official-account');
}

export async function adminEnterOfficialAccountApi(): Promise<{
  token: string;
  user: UserProfile;
  siteConfig: SiteConfig;
}> {
  const prevToken = getSessionToken();
  const res = await apiFetch<{ token: string; user: UserProfile; siteConfig: SiteConfig }>(
    '/api/admin/official-account/enter',
    { method: 'POST' },
  );
  if (prevToken) saveAdminReturnToken(prevToken, 'Founder Admin');
  setSessionToken(res.token);
  return res;
}

export async function adminOfficialMessageAllApi(payload: {
  title?: string;
  text: string;
  mediaUrl?: string;
  mediaType?: 'image' | 'video';
  ctaLabel?: string;
  ctaUrl?: string;
}): Promise<{ ok: boolean; deliveredCount: number; totalUsers: number; messageText: string; dropId?: string }> {
  return apiFetch('/api/admin/official-account/message-all', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function adminEditOfficialDropApi(
  dropId: string,
  payload: {
    title?: string;
    text?: string;
    mediaUrl?: string;
    mediaType?: 'image' | 'video';
    ctaLabel?: string;
    ctaUrl?: string;
  },
): Promise<{ ok: boolean; drop: OfficialBroadcastDrop; updatedMessages: number }> {
  return apiFetch(`/api/admin/official-account/drops/${encodeURIComponent(dropId)}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export async function adminDeleteOfficialDropApi(dropId: string): Promise<{ ok: boolean; removedMessages: number }> {
  return apiFetch(`/api/admin/official-account/drops/${encodeURIComponent(dropId)}`, {
    method: 'DELETE',
  });
}
