import express, { type Request, type Response, type NextFunction } from 'express';
import http from 'http';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import dotenv from 'dotenv';
import multer from 'multer';
import { WebSocketServer, WebSocket } from 'ws';
import { createServer as createViteServer } from 'vite';
import {
  DEFAULT_PRIVACY,
  DEFAULT_SITE_CONFIG,
  hashPasswordScrypt,
  store,
  verifyPasswordScrypt,
  type StoredConversation,
  type StoredUser,
} from './serverStore.ts';
import type {
  ActivityEvent,
  Announcement,
  AuditLog,
  CallRecord,
  ChatMessage,
  ContactItem,
  ConversationMember,
  ConversationTopic,
  CustomChatList,
  NotificationItem,
  OfficialBroadcastDrop,
  ReportRecord,
  ScheduledCallItem,
  ScheduledMessageItem,
  SiteConfig,
  StatusUpdate,
  StickerItem,
  StorageLargeFileItem,
  StoragePerChatItem,
  StorageSummaryResponse,
  UserChatPointer,
  UserProfile,
} from './src/types/meetyou.ts';

dotenv.config();

const PORT = 3000;
const UPLOADS_DIR = path.resolve(process.cwd(), 'uploads');
const DATA_DIR = path.resolve(process.cwd(), 'data');
const SESSION_SECRET_FILE = path.resolve(DATA_DIR, '.session_secret');
const SESSION_COOKIE = 'meetyou_session';
const DESIGNATED_FOUNDER_EMAIL = (process.env.FOUNDER_EMAIL || 'chibuikeexcellent592@gmail.com').trim().toLowerCase();

if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

function loadOrCreateSessionSecret(): string {
  if (process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 32) {
    return process.env.SESSION_SECRET;
  }
  if (process.env.FOUNDER_SESSION_SECRET && process.env.FOUNDER_SESSION_SECRET.length >= 32) {
    return process.env.FOUNDER_SESSION_SECRET;
  }
  try {
    if (fs.existsSync(SESSION_SECRET_FILE)) {
      const existing = fs.readFileSync(SESSION_SECRET_FILE, 'utf8').trim();
      if (existing.length >= 32) return existing;
    }
    const generated = crypto.randomBytes(48).toString('hex');
    fs.writeFileSync(SESSION_SECRET_FILE, generated, { mode: 0o600 });
    return generated;
  } catch {
    return crypto.randomBytes(48).toString('hex');
  }
}

const SESSION_SECRET = loadOrCreateSessionSecret();

interface SessionPayload {
  uid: string;
  role: 'user' | 'admin' | 'founder';
  iat: number;
  exp: number;
}

interface AuthenticatedRequest extends Request {
  currentUser?: StoredUser;
  sessionToken?: string;
}

function signSessionToken(uid: string, role: 'user' | 'admin' | 'founder', ttlMs = 14 * 24 * 60 * 60 * 1000): string {
  const payload = Buffer.from(
    JSON.stringify({ uid, role, iat: Date.now(), exp: Date.now() + ttlMs }),
    'utf8',
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifySessionToken(token: string): SessionPayload | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  if (sig.length !== expectedSig.length) return null;
  if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expectedSig))) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as SessionPayload;
    if (!parsed || typeof parsed.uid !== 'string' || typeof parsed.exp !== 'number') return null;
    if (parsed.exp <= Date.now()) return null;
    return parsed;
  } catch {
    return null;
  }
}

function parseCookies(req: Request): Record<string, string> {
  const header = req.headers.cookie;
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

function isHttpsRequest(req: Request): boolean {
  if (req.secure) return true;
  const proto = String(req.headers['x-forwarded-proto'] || '').toLowerCase();
  return proto.includes('https');
}

function setSessionCookie(req: Request, res: Response, token: string): void {
  const isHttps = isHttpsRequest(req);
  const parts = [
    `${SESSION_COOKIE}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${14 * 24 * 60 * 60}`,
  ];
  if (isHttps) {
    parts.push('SameSite=None', 'Secure', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

function clearSessionCookie(req: Request, res: Response): void {
  const isHttps = isHttpsRequest(req);
  const parts = [`${SESSION_COOKIE}=`, 'Path=/', 'HttpOnly', 'Max-Age=0'];
  if (isHttps) {
    parts.push('SameSite=None', 'Secure', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

function extractToken(req: Request): { token: string; fromHeader: boolean } {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const t = authHeader.slice('Bearer '.length).trim();
    if (t) return { token: t, fromHeader: true };
  }
  const cookies = parseCookies(req);
  return { token: cookies[SESSION_COOKIE] || '', fromHeader: false };
}

function passesCsrfCheck(req: Request, fromHeader: boolean): boolean {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return true;
  if (fromHeader) return true;
  if (req.headers['x-requested-with'] === 'MeetYouWeb') return true;
  const origin = req.headers.origin;
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(':')[0];
  if (origin && host) {
    try {
      const originHost = new URL(origin).hostname;
      if (originHost === host) return true;
    } catch {
      return false;
    }
  }
  return false;
}

// --- Sliding Window Rate Limiter ---
const rateBuckets = new Map<string, number[]>();
function rateLimit(maxRequests: number | (() => number), windowMs: number) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const limit = typeof maxRequests === 'function' ? maxRequests() : maxRequests;
    const key = `${req.ip || 'unknown'}:${req.baseUrl}${req.path}`;
    const now = Date.now();
    const timestamps = (rateBuckets.get(key) || []).filter((t) => now - t < windowMs);
    if (timestamps.length >= limit) {
      res.status(429).json({ error: 'Too many requests. Please slow down.' });
      return;
    }
    timestamps.push(now);
    rateBuckets.set(key, timestamps);
    next();
  };
}

function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const { token, fromHeader } = extractToken(req);
  if (!token) {
    res.status(401).json({ error: 'Unauthorized: Sign in required.' });
    return;
  }
  if (!passesCsrfCheck(req, fromHeader)) {
    res.status(403).json({ error: 'Blocked by CSRF check.' });
    return;
  }
  const decoded = verifySessionToken(token);
  if (!decoded) {
    res.status(401).json({ error: 'Session expired. Please sign in again.' });
    return;
  }
  const user = store.data.users[decoded.uid];
  if (!user) {
    res.status(401).json({ error: 'Account no longer exists.' });
    return;
  }
  if (user.accountStatus === 'banned' || user.accountStatus === 'suspended') {
    res.status(403).json({ error: `Account is ${user.accountStatus}. Contact an administrator.` });
    return;
  }
  if (store.data.siteConfig.maintenanceMode && user.role === 'user') {
    res.status(503).json({
      error: store.data.siteConfig.maintenanceMessage || 'Platform is currently undergoing scheduled maintenance.',
      maintenanceMode: true,
    });
    return;
  }
  req.currentUser = user;
  req.sessionToken = token;
  next();
}

function requireAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  requireAuth(req, res, () => {
    const u = req.currentUser;
    if (!u || (u.role !== 'admin' && u.role !== 'founder')) {
      res.status(403).json({ error: 'Administrator privileges required.' });
      return;
    }
    next();
  });
}

// --- Safe Media Upload Storage ---
const ALLOWED_MIME_EXT: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'image/heic': '.heic',
  'image/heif': '.heif',
  'image/avif': '.avif',
  'audio/webm': '.webm',
  'audio/ogg': '.ogg',
  'audio/opus': '.opus',
  'audio/mp4': '.m4a',
  'audio/x-m4a': '.m4a',
  'audio/mpeg': '.mp3',
  'audio/mp3': '.mp3',
  'audio/aac': '.aac',
  'audio/wav': '.wav',
  'audio/x-wav': '.wav',
  'audio/flac': '.flac',
  'audio/3gpp': '.3gp',
  'audio/3gpp2': '.3g2',
  'audio/amr': '.amr',
  'video/mp4': '.mp4',
  'video/x-m4v': '.m4v',
  'video/webm': '.webm',
  'video/quicktime': '.mov',
  'video/3gpp': '.3gp',
  'video/3gpp2': '.3g2',
  'video/mpeg': '.mpeg',
  'video/ogg': '.ogv',
  'video/x-matroska': '.mkv',
  'video/avi': '.avi',
  'video/x-msvideo': '.avi',
  'application/pdf': '.pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': '.docx',
  'application/msword': '.doc',
  'text/plain': '.txt',
  'text/csv': '.csv',
  'application/zip': '.zip',
};

const SAFE_EXT_MIME: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.heic': 'image/heic',
  '.heif': 'image/heif',
  '.avif': 'image/avif',
  '.webm': 'video/webm',
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.mov': 'video/quicktime',
  '.3gp': 'video/3gpp',
  '.3g2': 'video/3gpp2',
  '.mpeg': 'video/mpeg',
  '.mpg': 'video/mpeg',
  '.ogv': 'video/ogg',
  '.mkv': 'video/x-matroska',
  '.avi': 'video/x-msvideo',
  '.ogg': 'audio/ogg',
  '.opus': 'audio/opus',
  '.m4a': 'audio/mp4',
  '.mp3': 'audio/mpeg',
  '.aac': 'audio/aac',
  '.wav': 'audio/wav',
  '.flac': 'audio/flac',
  '.amr': 'audio/amr',
  '.pdf': 'application/pdf',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.doc': 'application/msword',
  '.txt': 'text/plain',
  '.csv': 'text/csv',
  '.zip': 'application/zip',
};

function resolveSafeUploadExt(file: Express.Multer.File): string | null {
  const cleanMime = (file.mimetype || '').split(';')[0].trim().toLowerCase();
  if (ALLOWED_MIME_EXT[cleanMime]) {
    return ALLOWED_MIME_EXT[cleanMime];
  }
  const origExt = path.extname(file.originalname || '').toLowerCase();
  if (origExt && SAFE_EXT_MIME[origExt]) {
    return origExt;
  }
  if (cleanMime.startsWith('video/')) return '.mp4';
  if (cleanMime.startsWith('audio/')) return '.m4a';
  if (cleanMime.startsWith('image/')) return '.jpg';
  return null;
}

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    cb(null, UPLOADS_DIR);
  },
  filename: (_req, file, cb) => {
    const ext = resolveSafeUploadExt(file) || '.bin';
    cb(null, `${crypto.randomUUID()}${ext}`);
  },
});

function createUploadMiddleware() {
  const maxBytes = Math.max(1, Math.min(150, store.data.siteConfig.maxUploadMb || 100)) * 1024 * 1024;
  return multer({
    storage,
    limits: { fileSize: maxBytes },
    fileFilter: (_req, file, cb) => {
      if (resolveSafeUploadExt(file)) {
        cb(null, true);
      } else {
        const cleanMime = (file.mimetype || '').split(';')[0].trim().toLowerCase();
        cb(new Error(`Unsupported file type: ${cleanMime || path.extname(file.originalname || '') || 'unknown'}`));
      }
    },
  }).single('file');
}

// --- Username & Helper Utilities ---
function slugifyUsername(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, '')
    .slice(0, 18);
  return base.length >= 2 ? base : `member${crypto.randomInt(100, 999)}`;
}

function generateUniqueUsername(displayName: string, excludeUid?: string): string {
  const base = slugifyUsername(displayName);
  const used = new Set(
    Object.values(store.data.users)
      .filter((u) => u.uid !== excludeUid)
      .map((u) => u.usernameLower),
  );
  if (!used.has(base)) return base;
  for (let i = 0; i < 500; i++) {
    const candidate = `${base}${crypto.randomInt(10, 9999)}`;
    if (!used.has(candidate)) return candidate;
  }
  return `${base}${Date.now().toString().slice(-4)}`;
}

function normalizeDigits(raw: string): string {
  return raw.replace(/\D/g, '');
}

function addAuditLog(actor: StoredUser, action: string, targetType: string, targetId: string, details = ''): void {
  const entry: AuditLog = {
    id: crypto.randomUUID(),
    actorUid: actor.uid,
    actorEmail: actor.email || actor.displayName,
    actorRole: actor.role === 'founder' ? 'founder' : 'admin',
    action,
    targetType,
    targetId,
    details,
    createdAt: Date.now(),
  };
  store.data.auditLogs.unshift(entry);
  if (store.data.auditLogs.length > 500) {
    store.data.auditLogs.length = 500;
  }
}

function sendToAdmins(payload: Record<string, unknown>): void {
  const raw = JSON.stringify(payload);
  for (const [uid, set] of userSockets.entries()) {
    const u = store.data.users[uid];
    if (!u || (u.role !== 'admin' && u.role !== 'founder')) continue;
    for (const client of set) {
      if (client.ws.readyState === WebSocket.OPEN) {
        client.ws.send(raw);
      }
    }
  }
}

function recordActivity(
  category: ActivityEvent['category'],
  actorUid: string,
  actorName: string,
  summary: string,
  targetId?: string,
  detail?: string,
): void {
  const evt: ActivityEvent = {
    id: crypto.randomUUID(),
    category,
    actorUid,
    actorName,
    summary,
    targetId,
    detail,
    createdAt: Date.now(),
  };
  store.data.activityFeed.unshift(evt);
  if (store.data.activityFeed.length > 400) {
    store.data.activityFeed.length = 400;
  }
  sendToAdmins({ event: 'admin:activity', activity: evt });
}

function pushUserNotification(uid: string, notif: Omit<NotificationItem, 'id' | 'uid' | 'read' | 'createdAt'>): void {
  if (!store.data.notifications[uid]) store.data.notifications[uid] = [];
  const item: NotificationItem = {
    id: crypto.randomUUID(),
    uid,
    read: false,
    createdAt: Date.now(),
    ...notif,
  };
  store.data.notifications[uid].unshift(item);
  if (store.data.notifications[uid].length > 150) {
    store.data.notifications[uid].length = 150;
  }
  sendToUser(uid, { event: 'notification:new', notification: item });
}

function buildUserChatPointers(uid: string): UserChatPointer[] {
  const list: UserChatPointer[] = [];
  for (const conv of Object.values(store.data.conversations)) {
    if (conv.status !== 'active') continue;
    if (!conv.members || !conv.members[uid]) continue;
    const prefKey = `${uid}__${conv.id}`;
    const prefs = store.data.chatPrefs[prefKey] || {
      pinned: false,
      archived: false,
      muted: false,
      unreadCount: 0,
    };

    let title = conv.title || 'Group Chat';
    let photoURL = conv.photoURL || '';
    let peerUid: string | undefined;
    let peerNumber: string | undefined;
    let peerVerified = false;

    if (conv.type === 'direct') {
      const otherUid = Object.keys(conv.members).find((id) => id !== uid);
      if (otherUid) {
        peerUid = otherUid;
        const peer = store.data.users[otherUid];
        if (peer) {
          title = peer.displayName;
          photoURL = peer.photoURL || '';
          peerNumber = peer.privateNumber;
          peerVerified = Boolean(peer.verified);
        } else {
          const memberMeta = conv.members[otherUid];
          title = memberMeta?.displayName || 'Deleted Account';
          photoURL = memberMeta?.photoURL || '';
          peerNumber = memberMeta?.privateNumber;
        }
      } else if (conv.members[uid]) {
        const self = store.data.users[uid];
        peerUid = uid;
        title = 'Saved Messages';
        photoURL = self?.photoURL || '';
        peerNumber = self?.privateNumber;
        peerVerified = Boolean(self?.verified);
      }
    }

    const convMsgs = store.data.messages[conv.id] || [];
    const lastMsg = convMsgs.length > 0 ? convMsgs[convMsgs.length - 1] : null;

    list.push({
      convId: conv.id,
      uid,
      type: conv.type,
      title,
      photoURL,
      peerUid,
      peerNumber,
      peerVerified,
      lastMessageText:
        conv.lastMessageText === 'Encrypted message' && lastMsg?.text
          ? lastMsg.text.slice(0, 90)
          : conv.lastMessageText || (lastMsg?.text ? lastMsg.text.slice(0, 90) : ''),
      lastMessageSenderId: conv.lastMessageSenderId || '',
      lastMessageStatus: lastMsg ? lastMsg.deliveryStatus : undefined,
      lastMessageAt: conv.lastMessageAt || conv.updatedAt || conv.createdAt || null,
      unreadCount: prefs.unreadCount || 0,
      pinned: Boolean(prefs.pinned),
      archived: Boolean(prefs.archived),
      muted: Boolean(prefs.muted),
      locked: Boolean(prefs.locked),
      updatedAt: conv.updatedAt || conv.createdAt || null,
    });
  }

  list.sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    return (b.lastMessageAt || b.updatedAt || 0) - (a.lastMessageAt || a.updatedAt || 0);
  });
  return list;
}

// --- Real-Time WebSocket Hub & Call Telemetry ---
interface ClientSocket {
  ws: WebSocket;
  uid: string;
  displayName: string;
  role: 'user' | 'admin' | 'founder';
  deviceId: string;
  userAgent: string;
  connectedAt: number;
  lastHeartbeat: number;
}

const userSockets = new Map<string, Set<ClientSocket>>();
const callMetrics = {
  activeCalls: 0,
  totalSignaled: 0,
  failedSignals: 0,
};

interface PendingCallOfferEntry {
  callId: string;
  callerId: string;
  calleeId: string;
  offerPayload: Record<string, unknown>;
  candidates: Array<{ fromUid: string; candidate: unknown }>;
  expiresAt: number;
}

const pendingCallOffers = new Map<string, PendingCallOfferEntry>();
const pendingCallSignals = new Map<string, Array<{ payload: Record<string, unknown>; expiresAt: number }>>();

function pruneExpiredCallQueues(now = Date.now()): void {
  for (const [cid, entry] of pendingCallOffers.entries()) {
    if (entry.expiresAt <= now) pendingCallOffers.delete(cid);
  }
  for (const [uid, items] of pendingCallSignals.entries()) {
    const active = items.filter((item) => item.expiresAt > now);
    if (active.length === 0) pendingCallSignals.delete(uid);
    else if (active.length !== items.length) pendingCallSignals.set(uid, active);
  }
}

function queuePendingCallSignal(targetUid: string, payload: Record<string, unknown>, ttlMs = 65_000): void {
  pruneExpiredCallQueues();
  const list = pendingCallSignals.get(targetUid) || [];
  list.push({ payload, expiresAt: Date.now() + ttlMs });
  if (list.length > 64) list.splice(0, list.length - 64);
  pendingCallSignals.set(targetUid, list);
}

function sendToUser(uid: string, payload: Record<string, unknown>, excludeSocket?: WebSocket): number {
  const set = userSockets.get(uid);
  if (!set || set.size === 0) return 0;
  const raw = JSON.stringify(payload);
  let sent = 0;
  for (const client of set) {
    if (client.ws !== excludeSocket && client.ws.readyState === WebSocket.OPEN) {
      client.ws.send(raw);
      sent++;
    }
  }
  return sent;
}

function broadcastAll(payload: Record<string, unknown>, excludeUid?: string): void {
  const raw = JSON.stringify(payload);
  for (const [uid, set] of userSockets.entries()) {
    if (excludeUid && uid === excludeUid) continue;
    for (const client of set) {
      if (client.ws.readyState === WebSocket.OPEN) {
        client.ws.send(raw);
      }
    }
  }
}

function removeUserEverywhere(uid: string): void {
  delete store.data.users[uid];
  delete store.data.contacts[uid];
  delete store.data.blocked[uid];
  delete store.data.starred[uid];
  delete store.data.notifications[uid];

  for (const ownerUid of Object.keys(store.data.contacts)) {
    store.data.contacts[ownerUid] = (store.data.contacts[ownerUid] || []).filter((c) => c.contactUid !== uid);
  }
  for (const ownerUid of Object.keys(store.data.blocked)) {
    store.data.blocked[ownerUid] = (store.data.blocked[ownerUid] || []).filter((b) => b.blockedUid !== uid);
  }
  for (const key of Object.keys(store.data.chatPrefs)) {
    if (key.startsWith(`${uid}__`)) {
      delete store.data.chatPrefs[key];
    }
  }
  for (const conv of Object.values(store.data.conversations)) {
    if (conv.members && conv.members[uid]) {
      delete conv.members[uid];
      conv.memberCount = Object.keys(conv.members).length;
      if (conv.type === 'direct' || conv.memberCount === 0) {
        conv.status = 'removed';
      }
    }
  }
  for (const [statusId, st] of Object.entries(store.data.statuses)) {
    if (st.uid === uid) delete store.data.statuses[statusId];
  }
  const sockets = userSockets.get(uid);
  if (sockets) {
    for (const s of sockets) {
      try {
        s.ws.close(4003, 'Account removed');
      } catch {
        // ignore
      }
    }
    userSockets.delete(uid);
  }
}

const OFFICIAL_MEETYOU_UID = 'meetyou_official';
const OFFICIAL_MEETYOU_NUMBER = '1000000000';
const groupSlowModeLastPost = new Map<string, number>();

function ensureOfficialAccount(): StoredUser {
  const existing = store.data.users[OFFICIAL_MEETYOU_UID];
  const cfg = store.data.siteConfig || DEFAULT_SITE_CONFIG;
  const appName = (cfg.appName || 'MEET YOU').trim() || 'MEET YOU';
  const officialName = (cfg.officialDisplayName || '').trim() || appName;
  const officialAvatar = (cfg.officialAvatarUrl || '').trim() || cfg.logoUrl || '';
  const officialBio =
    (cfg.officialBio || '').trim() || `Official ${appName} Verified Broadcast & Support Account`;
  const officialSubtitle = (cfg.officialSubtitle || '').trim() || `Official ${appName} account`;
  const now = Date.now();
  if (existing) {
    let dirty = false;
    if (!existing.isOfficialSystemAccount) {
      existing.isOfficialSystemAccount = true;
      dirty = true;
    }
    if (!existing.verified) {
      existing.verified = true;
      dirty = true;
    }
    if (existing.privateNumber !== OFFICIAL_MEETYOU_NUMBER) {
      existing.privateNumber = OFFICIAL_MEETYOU_NUMBER;
      dirty = true;
    }
    if (existing.displayName !== officialName) {
      existing.displayName = officialName;
      dirty = true;
    }
    if ((existing.photoURL || '') !== officialAvatar) {
      existing.photoURL = officialAvatar;
      dirty = true;
    }
    if ((existing.bio || '') !== officialBio) {
      existing.bio = officialBio;
      dirty = true;
    }
    if ((existing.moodNote || '') !== officialSubtitle) {
      existing.moodNote = officialSubtitle;
      dirty = true;
    }
    if (!existing.passwordHash) {
      const { salt, hash } = hashPasswordScrypt(crypto.randomBytes(24).toString('hex'));
      existing.passwordSalt = salt;
      existing.passwordHash = hash;
      dirty = true;
    }
    if (dirty) {
      existing.updatedAt = now;
      store.save();
    }
    return existing;
  }

  const { salt, hash } = hashPasswordScrypt(crypto.randomBytes(24).toString('hex'));
  const official: StoredUser = {
    uid: OFFICIAL_MEETYOU_UID,
    displayName: officialName,
    username: 'meetyou',
    usernameLower: 'meetyou',
    privateNumber: OFFICIAL_MEETYOU_NUMBER,
    bio: officialBio,
    moodNote: officialSubtitle,
    photoURL: officialAvatar,
    isOnline: true,
    lastSeen: now,
    verified: true,
    isOfficialSystemAccount: true,
    role: 'user',
    accountStatus: 'active',
    privacy: { ...DEFAULT_PRIVACY },
    notificationsEnabled: true,
    securityNotifications: true,
    scamAlert: true,
    twoStepEnabled: false,
    passkeys: [],
    qrToken: crypto.randomBytes(8).toString('hex'),
    profileLinks: [],
    customLists: [],
    closeFriendUids: [],
    defaultDisappearingSec: 0,
    sessions: [],
    passwordHash: hash,
    passwordSalt: salt,
    createdAt: now,
    updatedAt: now,
  };
  store.data.users[OFFICIAL_MEETYOU_UID] = official;
  store.saveImmediate();
  return official;
}

function ensureOfficialBroadcastHistory(): void {
  if (!Array.isArray(store.data.officialBroadcastHistory)) {
    store.data.officialBroadcastHistory = [];
  }
  if (store.data.officialBroadcastHistory.length === 0) {
    const legacyByKey = new Map<string, OfficialBroadcastDrop>();
    let changed = false;
    for (const conv of Object.values(store.data.conversations)) {
      if (conv.type !== 'direct' || conv.status !== 'active' || !conv.members?.[OFFICIAL_MEETYOU_UID]) continue;
      const msgs = store.data.messages[conv.id] || [];
      for (const m of msgs) {
        if (m.senderId !== OFFICIAL_MEETYOU_UID || m.deletedForAll) continue;
        const key = `${m.createdAt || 0}__${m.text || ''}__${m.mediaUrl || ''}`;
        let drop = legacyByKey.get(key);
        if (!drop) {
          drop = {
            id: m.officialDropId || `drop_${crypto.randomUUID().slice(0, 12)}`,
            text: m.text || undefined,
            mediaUrl: m.mediaUrl || undefined,
            mediaType: m.type === 'video' ? 'video' : m.type === 'image' ? 'image' : undefined,
            createdAt: m.createdAt || Date.now(),
            deleted: false,
          };
          legacyByKey.set(key, drop);
        }
        if (!m.officialDropId) {
          m.officialDropId = drop.id;
          changed = true;
        }
      }
    }
    if (legacyByKey.size > 0) {
      store.data.officialBroadcastHistory = Array.from(legacyByKey.values()).sort((a, b) => a.createdAt - b.createdAt);
      changed = true;
    }
    if (changed) store.save();
  }
}

function seedOfficialDropsForUser(user: StoredUser): void {
  if (!user || user.uid === OFFICIAL_MEETYOU_UID) return;
  const drops = (store.data.officialBroadcastHistory || [])
    .filter((d) => !d.deleted && (d.text || d.mediaUrl))
    .slice()
    .sort((a, b) => a.createdAt - b.createdAt);
  if (drops.length === 0) return;

  const official = ensureOfficialAccount();
  let conv = Object.values(store.data.conversations).find(
    (c) =>
      c.type === 'direct' &&
      c.status === 'active' &&
      Boolean(c.members?.[OFFICIAL_MEETYOU_UID]) &&
      Boolean(c.members?.[user.uid]),
  );
  const firstTs = drops[0].createdAt || Date.now();
  if (!conv) {
    const convId = [OFFICIAL_MEETYOU_UID, user.uid].sort().join('__');
    conv = {
      id: convId,
      type: 'direct',
      members: {
        [OFFICIAL_MEETYOU_UID]: {
          uid: OFFICIAL_MEETYOU_UID,
          role: 'member',
          displayName: official.displayName,
          privateNumber: official.privateNumber,
          photoURL: official.photoURL || '',
          joinedAt: firstTs,
        },
        [user.uid]: {
          uid: user.uid,
          role: 'member',
          displayName: user.displayName,
          privateNumber: user.privateNumber,
          photoURL: user.photoURL || '',
          joinedAt: firstTs,
        },
      },
      memberCount: 2,
      status: 'active',
      createdBy: OFFICIAL_MEETYOU_UID,
      lastMessageText: '',
      lastMessageSenderId: OFFICIAL_MEETYOU_UID,
      lastMessageAt: firstTs,
      createdAt: firstTs,
      updatedAt: firstTs,
    };
    store.data.conversations[convId] = conv;
  }

  if (!store.data.messages[conv.id]) store.data.messages[conv.id] = [];
  const existingDropIds = new Set(
    store.data.messages[conv.id].map((m) => m.officialDropId).filter((v): v is string => Boolean(v)),
  );
  let seededCount = 0;
  let lastPreview = conv.lastMessageText || '';
  let lastTs = conv.lastMessageAt || firstTs;

  for (const drop of drops) {
    if (existingDropIds.has(drop.id)) continue;
    const msg: ChatMessage = {
      id: crypto.randomUUID(),
      convId: conv.id,
      senderId: OFFICIAL_MEETYOU_UID,
      senderName: official.displayName,
      senderNumber: official.privateNumber,
      senderVerified: true,
      type: drop.mediaUrl && drop.mediaType ? drop.mediaType : 'text',
      title: drop.title || undefined,
      text: drop.text || undefined,
      mediaUrl: drop.mediaUrl || undefined,
      ctaLabel: drop.ctaLabel || undefined,
      ctaUrl: drop.ctaUrl || undefined,
      officialDropId: drop.id,
      deliveryStatus: 'sent',
      createdAt: drop.createdAt,
      updatedAt: drop.createdAt,
    };
    store.data.messages[conv.id].push(msg);
    lastPreview = (drop.title || drop.text || (drop.mediaType === 'video' ? 'Official Video' : 'Official Photo')).slice(0, 90);
    lastTs = drop.createdAt;
    seededCount++;
  }

  if (seededCount > 0) {
    conv.lastMessageText = lastPreview;
    conv.lastMessageSenderId = OFFICIAL_MEETYOU_UID;
    conv.lastMessageAt = lastTs;
    conv.updatedAt = lastTs;
    const prefKey = `${user.uid}__${conv.id}`;
    const existingPref = store.data.chatPrefs[prefKey] || {
      pinned: false,
      archived: false,
      muted: false,
      unreadCount: 0,
    };
    store.data.chatPrefs[prefKey] = {
      ...existingPref,
      archived: false,
      unreadCount: (existingPref.unreadCount || 0) + seededCount,
    };
  }
}

function flushDueScheduledMessages(filterConvId?: string): number {
  const now = Date.now();
  const schedMap = store.data.scheduledMessages || {};
  const convIds = filterConvId ? [filterConvId] : Object.keys(schedMap);
  let deliveredCount = 0;

  for (const cid of convIds) {
    const queue = schedMap[cid];
    if (!Array.isArray(queue) || queue.length === 0) continue;
    const due = queue.filter((q) => q.scheduledAt <= now).sort((a, b) => a.scheduledAt - b.scheduledAt);
    if (due.length === 0) continue;
    const remaining = queue.filter((q) => q.scheduledAt > now);
    schedMap[cid] = remaining;

    const conv = store.data.conversations[cid];
    if (!conv || conv.status !== 'active') continue;
    if (!store.data.messages[cid]) store.data.messages[cid] = [];

    for (const item of due) {
      const sender = store.data.users[item.senderId];
      const msg: ChatMessage = {
        id: crypto.randomUUID(),
        convId: cid,
        senderId: item.senderId,
        senderName: item.senderName || sender?.displayName || 'Member',
        type: item.type || 'text',
        text: item.text,
        mediaUrl: item.mediaUrl,
        mediaName: item.mediaName,
        mediaMime: item.mediaMime,
        mediaSize: item.mediaSize,
        durationSec: item.durationSec,
        silent: Boolean(item.silent),
        topicId: item.topicId,
        topicTitle: item.topicTitle,
        expiresAt:
          (conv.disappearingSec || sender?.defaultDisappearingSec || store.data.siteConfig.defaultDisappearingSec || 0) > 0
            ? now + (conv.disappearingSec || sender?.defaultDisappearingSec || store.data.siteConfig.defaultDisappearingSec || 0) * 1000
            : null,
        reactions: {},
        pinned: false,
        deletedForAll: false,
        deliveryStatus: 'sent',
        createdAt: now,
        updatedAt: now,
      };
      store.data.messages[cid].push(msg);

      const preview = (msg.text || msg.mediaName || `[${msg.type}]`).slice(0, 90);
      conv.lastMessageText = preview;
      conv.lastMessageSenderId = item.senderId;
      conv.lastMessageAt = now;
      conv.updatedAt = now;

      const recipients = Object.keys(conv.members || {}).filter((u) => u !== item.senderId);
      for (const targetUid of recipients) {
        const prefKey = `${targetUid}__${cid}`;
        const existing = store.data.chatPrefs[prefKey] || {
          pinned: false,
          archived: false,
          muted: false,
          unreadCount: 0,
        };
        store.data.chatPrefs[prefKey] = {
          ...existing,
          archived: false,
          unreadCount: (existing.unreadCount || 0) + 1,
        };
        sendToUser(targetUid, {
          event: 'chat:message',
          convId: cid,
          message: msg,
          senderId: item.senderId,
        });
        if (!existing.muted && !msg.silent) {
          pushUserNotification(targetUid, {
            senderId: item.senderId,
            type: 'message',
            title: conv.type === 'group' ? `${conv.title}: ${msg.senderName}` : msg.senderName || 'Message',
            body: preview,
            refId: cid,
          });
        }
      }
      sendToUser(item.senderId, {
        event: 'chat:message',
        convId: cid,
        message: msg,
        senderId: item.senderId,
      });
      sendToUser(item.senderId, { event: 'chat:scheduled-updated', convId: cid });
      deliveredCount++;
    }
  }

  if (deliveredCount > 0) {
    store.save();
  }
  return deliveredCount;
}

async function startServer() {
  ensureOfficialAccount();
  ensureOfficialBroadcastHistory();
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '2mb' }));

  // Harden API routing: handle CORS preflight & strip trailing slashes on /api/*
  app.use('/api', (req: Request, res: Response, next: NextFunction) => {
    const origin = req.headers.origin;
    if (origin) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With');
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    if (req.url.length > 1 && req.url.includes('?')) {
      const [p, qs] = req.url.split('?');
      if (p.length > 1 && p.endsWith('/')) {
        req.url = `${p.replace(/\/+$/, '')}?${qs}`;
      }
    } else if (req.url.length > 1 && req.url.endsWith('/')) {
      req.url = req.url.replace(/\/+$/, '');
    }
    next();
  });

  // --- Health & Infrastructure Status ---
  app.get('/api/health', (_req, res) => {
    let totalSockets = 0;
    for (const set of userSockets.values()) totalSockets += set.size;
    res.json({
      status: 'healthy',
      uptimeSec: Math.floor(process.uptime()),
      onlineUsers: userSockets.size,
      activeConnections: totalSockets,
      totalUsers: Object.keys(store.data.users).length,
      totalConversations: Object.keys(store.data.conversations).length,
      callMetrics,
      infrastructure: {
        websocketSignaling: true,
        turnConfigured: Boolean(process.env.TURN_URL),
        vapidPushConfigured: Boolean(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY),
      },
    });
  });

  // --- Public Site Config & Admin Claim Status ---
  app.get('/api/site-config', (_req, res) => {
    res.json({ siteConfig: store.data.siteConfig });
  });

  app.get('/api/admin/status', (_req, res) => {
    const envConfigured = Boolean(process.env.FOUNDER_EMAIL && process.env.FOUNDER_PASSWORD);
    const hasAdminUser = Object.values(store.data.users).some((u) => u.role === 'founder' || u.role === 'admin');
    res.json({
      envConfigured,
      claimed: Boolean(store.data.founderCredential) || hasAdminUser,
    });
  });

  // --- Authentication: Name + Optional Password Registration (Auto-generates 10-digit Private Number) ---
  app.post('/api/auth/register', rateLimit(20, 60_000), (req: Request, res: Response) => {
    if (store.data.siteConfig.maintenanceMode) {
      res.status(503).json({
        error: store.data.siteConfig.maintenanceMessage || 'Platform is currently undergoing scheduled maintenance.',
        maintenanceMode: true,
      });
      return;
    }
    if (!store.data.siteConfig.allowRegistrations) {
      res.status(403).json({ error: 'New registrations are currently paused by the administrator.' });
      return;
    }
    const { displayName, password, e2eePublicKey, deviceLabel } = req.body || {};
    const cleanName = typeof displayName === 'string' ? displayName.trim().replace(/\s+/g, ' ') : '';
    const cleanPassword = typeof password === 'string' ? password : '';

    if (cleanName.length < 2 || cleanName.length > 48) {
      res.status(400).json({ error: 'Please enter a display name between 2 and 48 characters.' });
      return;
    }
    if (cleanPassword.length > 0 && (cleanPassword.length < 6 || cleanPassword.length > 128)) {
      res.status(400).json({ error: 'If setting a password, it must be at least 6 characters long.' });
      return;
    }

    const uid = `u_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
    const privateNumber = store.generateUniquePrivateNumber();
    const username = generateUniqueUsername(cleanName);
    const hasPwd = cleanPassword.length >= 6;
    const { salt, hash } = hasPwd ? hashPasswordScrypt(cleanPassword) : { salt: '', hash: '' };
    const now = Date.now();
    const sessionDeviceId = crypto.randomUUID();

    const newUser: StoredUser = {
      uid,
      displayName: cleanName,
      username,
      usernameLower: username.toLowerCase(),
      privateNumber,
      bio: `Private ${store.data.siteConfig.appName} member`,
      moodNote: '',
      photoURL: '',
      isOnline: true,
      lastSeen: now,
      verified: false,
      role: 'user',
      accountStatus: 'active',
      e2eePublicKey: typeof e2eePublicKey === 'string' ? e2eePublicKey : undefined,
      privacy: { ...DEFAULT_PRIVACY },
      notificationsEnabled: true,
      securityNotifications: true,
      scamAlert: true,
      twoStepEnabled: false,
      passkeys: [],
      qrToken: crypto.randomBytes(8).toString('hex'),
      profileLinks: [],
      customLists: [],
      closeFriendUids: [],
      defaultDisappearingSec: 0,
      sessions: [
        {
          deviceId: sessionDeviceId,
          label: typeof deviceLabel === 'string' && deviceLabel.trim() ? deviceLabel.trim().slice(0, 60) : 'Web Browser',
          platform: String(req.headers['user-agent'] || 'Web').slice(0, 48),
          lastActiveAt: new Date(now).toISOString(),
        },
      ],
      passwordHash: hash,
      passwordSalt: salt,
      createdAt: now,
      updatedAt: now,
    };

    store.data.users[uid] = newUser;
    seedOfficialDropsForUser(newUser);
    recordActivity(
      'auth',
      uid,
      cleanName,
      `New member registered (${privateNumber})${hasPwd ? '' : ' [skipped password]'}`,
      uid,
    );
    store.saveImmediate();

    const token = signSessionToken(uid, newUser.role);
    setSessionCookie(req, res, token);

    res.status(201).json({
      token,
      user: store.sanitizeUser(newUser),
      siteConfig: store.data.siteConfig,
    });
  });

  // --- Authentication: Sign In with Name (or 10-digit Private Number) + Optional Password + Optional 2FA ---
  app.post('/api/auth/login', rateLimit(30, 60_000), (req: Request, res: Response) => {
    const { identifier, name, password, twoStepPin, deviceLabel } = req.body || {};
    const rawIdentifier = typeof identifier === 'string' ? identifier : typeof name === 'string' ? name : '';
    const cleanIdent = rawIdentifier.trim();
    const cleanPassword = typeof password === 'string' ? password : '';
    const cleanPin = typeof twoStepPin === 'string' ? twoStepPin.trim() : '';

    if (!cleanIdent) {
      res.status(400).json({ error: 'Name or 10-digit Private Number is required.' });
      return;
    }

    const digits = normalizeDigits(cleanIdent);
    const lower = cleanIdent.toLowerCase().replace(/^@/, '');

    let user: StoredUser | undefined = Object.values(store.data.users).find(
      (u) => (digits.length === 10 && u.privateNumber === digits) || u.usernameLower === lower,
    );
    if (!user) {
      const nameMatches = Object.values(store.data.users).filter(
        (u) => u.displayName.trim().toLowerCase() === cleanIdent.toLowerCase(),
      );
      if (nameMatches.length === 1) {
        user = nameMatches[0];
      } else if (nameMatches.length > 1) {
        const verifiedMatches = nameMatches.filter((u) => {
          if (u.role === 'admin' || u.role === 'founder' || Boolean(u.passwordHash)) {
            return Boolean(cleanPassword) && verifyPasswordScrypt(cleanPassword, u.passwordSalt, u.passwordHash);
          }
          return !cleanPassword;
        });
        if (verifiedMatches.length === 1) {
          user = verifiedMatches[0];
        } else if (verifiedMatches.length > 1) {
          res.status(409).json({
            error: 'Multiple accounts use this display name. Please sign in with your unique 10-digit MEET YOU Number.',
          });
          return;
        }
      }
    }

    if (!user) {
      res.status(401).json({ error: 'Account not found. Check your name or 10-digit Private Number.' });
      return;
    }

    if (user.uid === OFFICIAL_MEETYOU_UID || user.isOfficialSystemAccount) {
      res.status(403).json({
        error: 'The official MEET YOU system account can only be entered by an administrator from the Admin Console.',
      });
      return;
    }

    // Never permit passwordless login for admin/founder accounts
    if (user.role === 'admin' || user.role === 'founder' || Boolean(user.passwordHash)) {
      if (!cleanPassword || !verifyPasswordScrypt(cleanPassword, user.passwordSalt, user.passwordHash)) {
        res.status(401).json({ error: 'Incorrect name/number or password.' });
        return;
      }
    }

    if (user.accountStatus === 'banned' || user.accountStatus === 'suspended') {
      res.status(403).json({
        error: `This account is not allowed to use ${store.data.siteConfig.appName}.`,
        accountStatus: user.accountStatus,
        reason: user.suspensionReason || 'Violation of platform community guidelines.',
      });
      return;
    }

    if (store.data.siteConfig.maintenanceMode && user.role === 'user') {
      res.status(503).json({
        error: store.data.siteConfig.maintenanceMessage || 'Platform is currently undergoing scheduled maintenance.',
        maintenanceMode: true,
      });
      return;
    }

    // Two-step verification challenge
    if (user.twoStepEnabled && user.twoStepPinHash && user.twoStepPinSalt) {
      if (!cleanPin) {
        res.status(200).json({ requiresTwoStep: true, hintName: user.displayName });
        return;
      }
      if (!verifyPasswordScrypt(cleanPin, user.twoStepPinSalt, user.twoStepPinHash)) {
        res.status(401).json({ error: 'Incorrect two-step verification PIN.' });
        return;
      }
    }

    const now = Date.now();
    if (user.accountStatus === 'deactivated') {
      user.accountStatus = 'active';
    }
    user.lastSeen = now;
    user.updatedAt = now;
    user.sessions = [
      {
        deviceId: crypto.randomUUID(),
        label: typeof deviceLabel === 'string' && deviceLabel.trim() ? deviceLabel.trim().slice(0, 60) : 'Web Browser',
        platform: String(req.headers['user-agent'] || 'Web').slice(0, 48),
        lastActiveAt: new Date(now).toISOString(),
      },
      ...(user.sessions || []),
    ].slice(0, 10);
    recordActivity('auth', user.uid, user.displayName, `Signed in (${user.privateNumber})`, user.uid);
    store.saveImmediate();

    const token = signSessionToken(user.uid, user.role);
    setSessionCookie(req, res, token);

    res.json({
      token,
      user: store.sanitizeUser(user),
      siteConfig: store.data.siteConfig,
    });
  });

  app.post('/api/auth/appeal', rateLimit(10, 60_000), (req: Request, res: Response) => {
    const cleanIdent = typeof req.body?.identifier === 'string' ? req.body.identifier.trim().slice(0, 80) : '';
    const cleanReason = typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 600) : '';
    if (!cleanReason) {
      res.status(400).json({ error: 'Please explain why your account should be reviewed.' });
      return;
    }
    const digits = normalizeDigits(cleanIdent);
    const matched = Object.values(store.data.users).find(
      (u) =>
        (digits.length === 10 && u.privateNumber === digits) ||
        (cleanIdent && u.displayName.trim().toLowerCase() === cleanIdent.toLowerCase()),
    );
    const now = Date.now();
    const report: ReportRecord = {
      id: crypto.randomUUID(),
      reporterId: matched?.uid || 'suspended_appeal',
      targetType: 'user',
      targetId: matched?.uid || cleanIdent || 'unknown',
      targetLabel: matched ? `${matched.displayName} (${matched.privateNumber})` : cleanIdent || 'Suspended Account',
      reason: 'Suspended Account Review Request',
      details: cleanReason,
      status: 'open',
      createdAt: now,
      updatedAt: now,
    };
    store.data.reports[report.id] = report;
    recordActivity(
      'moderation',
      report.reporterId,
      report.targetLabel || 'Member',
      'Submitted suspended account review request',
      report.id,
    );
    store.save();
    res.status(201).json({ ok: true, id: report.id });
  });

  // --- Hidden 15-Tap Admin Login (Email + Password) ---
  app.post('/api/admin/login', rateLimit(15, 60_000), (req: Request, res: Response) => {
    const { email, password } = req.body || {};
    const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
    const cleanPassword = typeof password === 'string' ? password : '';

    if (!cleanEmail || !cleanEmail.includes('@') || !cleanPassword) {
      res.status(400).json({ error: 'Valid administrator email and password are required.' });
      return;
    }

    const envEmail = DESIGNATED_FOUNDER_EMAIL;
    const envPassword = process.env.FOUNDER_PASSWORD;
    let authenticatedAs: 'founder' | 'admin' | null = null;
    let matchedAdminUser: StoredUser | undefined;

    // 1. Check environment secret founder credentials if explicitly provided
    if (envPassword) {
      const actualBuf = Buffer.from(cleanPassword);
      const expectedBuf = Buffer.from(envPassword);
      const passOk = actualBuf.length === expectedBuf.length && crypto.timingSafeEqual(actualBuf, expectedBuf);
      if (cleanEmail === envEmail && passOk) {
        authenticatedAs = 'founder';
      }
    }

    // 2. Check existing claimed founder credential in persistent store
    if (!authenticatedAs && store.data.founderCredential) {
      if (
        cleanEmail === store.data.founderCredential.email &&
        verifyPasswordScrypt(cleanPassword, store.data.founderCredential.salt, store.data.founderCredential.hash)
      ) {
        authenticatedAs = 'founder';
      }
    }

    // 3. First-run bootstrap claim for the designated founder email when no founderCredential exists yet
    if (!authenticatedAs && !envPassword && !store.data.founderCredential && cleanEmail === envEmail) {
      if (cleanPassword.length < 6) {
        res.status(400).json({ error: 'Administrator password must be at least 6 characters.' });
        return;
      }
      const { salt, hash } = hashPasswordScrypt(cleanPassword);
      store.data.founderCredential = {
        email: cleanEmail,
        salt,
        hash,
        claimedAt: Date.now(),
      };
      authenticatedAs = 'founder';
    }

    // 4. Otherwise allow any user account promoted to 'admin' or 'founder' with matching email + password
    if (!authenticatedAs) {
      matchedAdminUser = Object.values(store.data.users).find(
        (u) =>
          (u.role === 'admin' || u.role === 'founder') &&
          u.email?.trim().toLowerCase() === cleanEmail &&
          verifyPasswordScrypt(cleanPassword, u.passwordSalt, u.passwordHash),
      );
      if (matchedAdminUser) {
        authenticatedAs = matchedAdminUser.role === 'founder' ? 'founder' : 'admin';
      }
    }

    if (!authenticatedAs) {
      res.status(401).json({ error: 'Invalid administrator email or password.' });
      return;
    }

    const now = Date.now();
    let adminUser = matchedAdminUser;
    if (!adminUser) {
      adminUser = Object.values(store.data.users).find(
        (u) => u.email?.trim().toLowerCase() === cleanEmail || u.role === 'founder',
      );
    }

    if (!adminUser) {
      const { salt, hash } = hashPasswordScrypt(cleanPassword);
      const uid = 'founder_admin';
      adminUser = {
        uid,
        displayName: 'Founder Admin',
        username: 'founder',
        usernameLower: 'founder',
        privateNumber: store.generateUniquePrivateNumber(),
        email: cleanEmail,
        bio: `${store.data.siteConfig.appName} Platform Administrator`,
        photoURL: '',
        isOnline: true,
        lastSeen: now,
        verified: true,
        role: 'founder',
        accountStatus: 'active',
        privacy: { ...DEFAULT_PRIVACY },
        notificationsEnabled: true,
        sessions: [
          {
            deviceId: crypto.randomUUID(),
            label: 'Admin Console',
            platform: String(req.headers['user-agent'] || 'Web').slice(0, 48),
            lastActiveAt: new Date(now).toISOString(),
          },
        ],
        passwordHash: hash,
        passwordSalt: salt,
        createdAt: now,
        updatedAt: now,
      };
      store.data.users[uid] = adminUser;
    } else {
      adminUser.role = authenticatedAs;
      adminUser.verified = true;
      adminUser.accountStatus = 'active';
      adminUser.email = cleanEmail;
      adminUser.lastSeen = now;
      adminUser.updatedAt = now;
    }

    addAuditLog(adminUser, 'ADMIN_PORTAL_SIGNIN', 'auth', adminUser.uid, `Signed in as ${authenticatedAs}`);
    store.saveImmediate();

    const token = signSessionToken(adminUser.uid, adminUser.role);
    setSessionCookie(req, res, token);

    res.json({
      token,
      user: store.sanitizeUser(adminUser),
      siteConfig: store.data.siteConfig,
    });
  });

  // --- Session Restore / Logout / Profile / Password ---
  app.get('/api/auth/me', (req: Request, res: Response) => {
    const { token } = extractToken(req);
    const decoded = verifySessionToken(token);
    if (!decoded) {
      res.json({ authenticated: false, user: null, siteConfig: store.data.siteConfig });
      return;
    }
    const user = store.data.users[decoded.uid];
    if (!user) {
      clearSessionCookie(req, res);
      res.json({ authenticated: false, user: null, siteConfig: store.data.siteConfig });
      return;
    }
    if (user.accountStatus === 'banned' || user.accountStatus === 'suspended') {
      clearSessionCookie(req, res);
      res.json({
        authenticated: false,
        user: null,
        accountStatus: user.accountStatus,
        reason: user.suspensionReason || 'Violation of platform community guidelines.',
        suspendedName: user.displayName,
        suspendedNumber: user.privateNumber,
        siteConfig: store.data.siteConfig,
      });
      return;
    }
    if (store.data.siteConfig.maintenanceMode && user.role === 'user') {
      res.json({
        authenticated: false,
        user: null,
        maintenanceMode: true,
        siteConfig: store.data.siteConfig,
      });
      return;
    }
    const refreshedToken = signSessionToken(user.uid, user.role);
    setSessionCookie(req, res, refreshedToken);
    res.json({
      authenticated: true,
      token: refreshedToken,
      user: store.sanitizeUser(user),
      siteConfig: store.data.siteConfig,
    });
  });

  app.post('/api/auth/logout', (req: Request, res: Response) => {
    clearSessionCookie(req, res);
    res.json({ ok: true });
  });

  app.post('/api/auth/change-password', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const user = req.currentUser!;
    const { currentPassword, newPassword } = req.body || {};
    if (typeof newPassword !== 'string' || newPassword.length < 6) {
      res.status(400).json({ error: 'New password must be at least 6 characters.' });
      return;
    }
    if (user.passwordHash) {
      if (typeof currentPassword !== 'string' || !verifyPasswordScrypt(currentPassword, user.passwordSalt, user.passwordHash)) {
        res.status(401).json({ error: 'Current password is incorrect.' });
        return;
      }
    }
    const { salt, hash } = hashPasswordScrypt(newPassword);
    user.passwordSalt = salt;
    user.passwordHash = hash;
    user.updatedAt = Date.now();
    store.saveImmediate();
    res.json({ ok: true, user: store.sanitizeUser(user) });
  });

  app.patch('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const user = req.currentUser!;
    const body = req.body || {};
    const now = Date.now();

    if (typeof body.displayName === 'string') {
      const cleanName = body.displayName.trim().replace(/\s+/g, ' ');
      if (cleanName.length >= 2 && cleanName.length <= 48) {
        user.displayName = cleanName;
      }
    }

    if (typeof body.username === 'string') {
      const cleanUser = body.username.trim().toLowerCase().replace(/[^a-z0-9_]/g, '');
      if (cleanUser.length >= 2 && cleanUser.length <= 24) {
        const dup = Object.values(store.data.users).find(
          (u) => u.uid !== user.uid && u.usernameLower === cleanUser,
        );
        if (dup) {
          res.status(409).json({ error: 'Username is already taken.' });
          return;
        }
        user.username = cleanUser;
        user.usernameLower = cleanUser;
      }
    }

    if (typeof body.bio === 'string') user.bio = body.bio.slice(0, 240);
    if (typeof body.moodNote === 'string') user.moodNote = body.moodNote.slice(0, 80);
    if (typeof body.photoURL === 'string') user.photoURL = body.photoURL.slice(0, 500);
    if (typeof body.recoveryEmail === 'string') {
      const cleanRec = body.recoveryEmail.trim().toLowerCase().slice(0, 120);
      if (cleanRec && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanRec)) {
        res.status(400).json({ error: 'Please enter a valid email address.' });
        return;
      }
      user.recoveryEmail = cleanRec;
    }
    if (typeof body.e2eePublicKey === 'string') user.e2eePublicKey = body.e2eePublicKey;
    if (typeof body.notificationsEnabled === 'boolean') user.notificationsEnabled = body.notificationsEnabled;
    if (typeof body.securityNotifications === 'boolean') user.securityNotifications = body.securityNotifications;
    if (typeof body.scamAlert === 'boolean') user.scamAlert = body.scamAlert;
    if (typeof body.silenceUnknownCallers === 'boolean') user.silenceUnknownCallers = body.silenceUnknownCallers;
    if (typeof body.privacyCheckupDismissed === 'boolean') user.privacyCheckupDismissed = body.privacyCheckupDismissed;
    if (typeof body.countryCode === 'string' && /^[a-zA-Z]{2}$/.test(body.countryCode.trim())) {
      user.countryCode = body.countryCode.trim().toUpperCase();
    }
    if (typeof body.language === 'string' && /^[a-z]{2,5}$/i.test(body.language.trim())) {
      user.language = body.language.trim().toLowerCase();
    }
    if (body.themePreference === 'light' || body.themePreference === 'dark') {
      user.themePreference = body.themePreference;
    }
    if (body.chatAppearance && typeof body.chatAppearance === 'object') {
      const ca = body.chatAppearance;
      const presets = ['clean', 'sky-mist', 'soft-grid', 'midnight-ocean', 'slate-dots', 'custom'] as const;
      const corners = ['rounded', 'compact', 'classic'] as const;
      const sizes = ['sm', 'base', 'lg'] as const;
      user.chatAppearance = {
        wallpaperPreset: presets.includes(ca.wallpaperPreset) ? ca.wallpaperPreset : 'clean',
        customWallpaperUrl: typeof ca.customWallpaperUrl === 'string' ? ca.customWallpaperUrl.slice(0, 500) : '',
        bubbleColor: typeof ca.bubbleColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(ca.bubbleColor) ? ca.bubbleColor : '#0284C7',
        bubbleCorner: corners.includes(ca.bubbleCorner) ? ca.bubbleCorner : 'rounded',
        fontSize: sizes.includes(ca.fontSize) ? ca.fontSize : 'sm',
      };
    }
    if (user.role === 'founder' || user.role === 'admin') {
      if (typeof body.customCallVideoUrl === 'string') {
        const vUrl = body.customCallVideoUrl.trim().slice(0, 600);
        if (!vUrl || /^(https?:\/\/|\/uploads\/|\/api\/media\/|data:video\/)/i.test(vUrl)) {
          user.customCallVideoUrl = vUrl;
        }
      }
      if (typeof body.useCustomCallVideo === 'boolean') {
        user.useCustomCallVideo = body.useCustomCallVideo;
      }
    }
    if (Array.isArray(body.favouriteStickerIds)) {
      user.favouriteStickerIds = body.favouriteStickerIds
        .filter((id: unknown): id is string => typeof id === 'string' && id.trim().length > 0)
        .slice(0, 200);
    }
    if (typeof body.defaultDisappearingSec === 'number') {
      user.defaultDisappearingSec = Math.max(0, Math.min(7776000, Math.floor(body.defaultDisappearingSec)));
    }
    if (Array.isArray(body.profileLinks)) {
      user.profileLinks = body.profileLinks
        .filter((l: unknown): l is string => typeof l === 'string' && l.trim().length > 0)
        .map((l: string) => l.trim().slice(0, 180))
        .slice(0, 5);
    }
    if (Array.isArray(body.customLists)) {
      user.customLists = body.customLists
        .filter((item: unknown): item is CustomChatList => Boolean(item && typeof item === 'object'))
        .map((item: CustomChatList) => ({
          id: typeof item.id === 'string' && item.id ? item.id.slice(0, 40) : crypto.randomUUID(),
          name: typeof item.name === 'string' ? item.name.trim().slice(0, 32) : 'List',
          convIds: Array.isArray(item.convIds)
            ? item.convIds.filter((cid): cid is string => typeof cid === 'string').slice(0, 200)
            : [],
        }))
        .filter((item: CustomChatList) => item.name.length > 0)
        .slice(0, 15);
    }
    if (Array.isArray(body.closeFriendUids)) {
      user.closeFriendUids = body.closeFriendUids
        .filter((id: unknown): id is string => typeof id === 'string' && id !== user.uid)
        .slice(0, 200);
    }
    if (body.privacy && typeof body.privacy === 'object') {
      user.privacy = { ...(user.privacy || DEFAULT_PRIVACY), ...body.privacy };
    }
    if (Array.isArray(body.sessions)) {
      user.sessions = body.sessions.slice(0, 10);
    }

    user.updatedAt = now;
    store.saveImmediate();

    const sanitized = store.sanitizeUser(user);
    broadcastAll({ event: 'user:updated', user: sanitized });
    res.json({ user: sanitized });
  });

  app.post('/api/auth/chat-lock-pin', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const user = req.currentUser!;
    const action = req.body?.action;
    const pin = typeof req.body?.pin === 'string' ? req.body.pin.trim() : '';
    const currentPin = typeof req.body?.currentPin === 'string' ? req.body.currentPin.trim() : '';

    if (!/^\d{4}$/.test(pin)) {
      res.status(400).json({ error: 'Chat lock passcode must be exactly 4 digits.' });
      return;
    }

    if (action === 'setup') {
      if (user.chatLockPinHash) {
        res.status(409).json({ error: 'A 4-digit lock passcode is already set.' });
        return;
      }
      const { salt, hash } = hashPasswordScrypt(pin);
      user.chatLockPinSalt = salt;
      user.chatLockPinHash = hash;
      user.updatedAt = Date.now();
      store.saveImmediate();
      const sanitized = store.sanitizeUser(user);
      broadcastAll({ event: 'user:updated', user: sanitized });
      res.json({ ok: true, verified: true, user: sanitized });
      return;
    }

    if (action === 'change') {
      if (user.chatLockPinHash) {
        const ok = verifyPasswordScrypt(currentPin, user.chatLockPinSalt || '', user.chatLockPinHash);
        if (!ok) {
          res.status(401).json({ error: 'Current 4-digit passcode is incorrect.' });
          return;
        }
      }
      const { salt, hash } = hashPasswordScrypt(pin);
      user.chatLockPinSalt = salt;
      user.chatLockPinHash = hash;
      user.updatedAt = Date.now();
      store.saveImmediate();
      const sanitized = store.sanitizeUser(user);
      broadcastAll({ event: 'user:updated', user: sanitized });
      res.json({ ok: true, verified: true, user: sanitized });
      return;
    }

    if (!user.chatLockPinHash) {
      res.status(400).json({ error: 'No 4-digit lock passcode has been created yet.', requiresPinSetup: true });
      return;
    }

    const verified = verifyPasswordScrypt(pin, user.chatLockPinSalt || '', user.chatLockPinHash);
    if (!verified) {
      res.status(401).json({ error: 'Incorrect 4-digit lock passcode.', verified: false });
      return;
    }
    res.json({ ok: true, verified: true, user: store.sanitizeUser(user) });
  });

  app.post('/api/auth/devices/link', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const user = req.currentUser!;
    const label = typeof req.body?.label === 'string' && req.body.label.trim()
      ? req.body.label.trim().slice(0, 48)
      : 'MEET YOU Desktop / Web';
    const platform = typeof req.body?.platform === 'string' && req.body.platform.trim()
      ? req.body.platform.trim().slice(0, 48)
      : 'Web Companion';
    if (!user.sessions) user.sessions = [];
    const newDevice = {
      deviceId: `dev_${crypto.randomBytes(6).toString('hex')}`,
      label,
      platform,
      lastActiveAt: new Date().toISOString(),
    };
    user.sessions.unshift(newDevice);
    user.sessions = user.sessions.slice(0, 10);
    user.updatedAt = Date.now();
    store.saveImmediate();
    const sanitized = store.sanitizeUser(user);
    broadcastAll({ event: 'user:updated', user: sanitized });
    res.status(201).json({ device: newDevice, user: sanitized });
  });

  app.delete('/api/auth/devices/:deviceId', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const user = req.currentUser!;
    user.sessions = (user.sessions || []).filter((s) => s.deviceId !== req.params.deviceId);
    user.updatedAt = Date.now();
    store.saveImmediate();
    const sanitized = store.sanitizeUser(user);
    broadcastAll({ event: 'user:updated', user: sanitized });
    res.json({ ok: true, user: sanitized });
  });

  app.post('/api/auth/two-step', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const user = req.currentUser!;
    const { enabled, pin } = req.body || {};
    if (enabled === false) {
      user.twoStepEnabled = false;
      user.twoStepPinHash = '';
      user.twoStepPinSalt = '';
      user.updatedAt = Date.now();
      store.saveImmediate();
      res.json({ user: store.sanitizeUser(user) });
      return;
    }
    const cleanPin = typeof pin === 'string' ? pin.trim() : '';
    if (!/^\d{6}$/.test(cleanPin)) {
      res.status(400).json({ error: 'Two-step verification requires a 6-digit PIN.' });
      return;
    }
    const { salt, hash } = hashPasswordScrypt(cleanPin);
    user.twoStepEnabled = true;
    user.twoStepPinSalt = salt;
    user.twoStepPinHash = hash;
    user.updatedAt = Date.now();
    store.saveImmediate();
    res.json({ user: store.sanitizeUser(user) });
  });

  app.post('/api/auth/passkeys', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const user = req.currentUser!;
    const label = typeof req.body?.label === 'string' && req.body.label.trim()
      ? req.body.label.trim().slice(0, 48)
      : 'This Device Passkey';
    if (!user.passkeys) user.passkeys = [];
    user.passkeys.unshift({
      id: `pk_${crypto.randomBytes(6).toString('hex')}`,
      label,
      createdAt: Date.now(),
    });
    user.passkeys = user.passkeys.slice(0, 10);
    user.updatedAt = Date.now();
    store.saveImmediate();
    res.json({ user: store.sanitizeUser(user) });
  });

  app.delete('/api/auth/passkeys/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const user = req.currentUser!;
    user.passkeys = (user.passkeys || []).filter((p) => p.id !== req.params.id);
    user.updatedAt = Date.now();
    store.saveImmediate();
    res.json({ user: store.sanitizeUser(user) });
  });

  app.post('/api/auth/rotate-number', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const user = req.currentUser!;
    const newNumber = store.generateUniquePrivateNumber();
    user.privateNumber = newNumber;
    user.updatedAt = Date.now();
    for (const conv of Object.values(store.data.conversations)) {
      if (conv.members && conv.members[user.uid]) {
        conv.members[user.uid].privateNumber = newNumber;
      }
    }
    recordActivity('auth', user.uid, user.displayName, `Rotated Private Number to ${newNumber}`, user.uid);
    store.saveImmediate();
    const sanitized = store.sanitizeUser(user);
    broadcastAll({ event: 'user:updated', user: sanitized });
    res.json({ user: sanitized });
  });

  app.post('/api/auth/rotate-qr', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const user = req.currentUser!;
    user.qrToken = crypto.randomBytes(8).toString('hex');
    user.updatedAt = Date.now();
    store.saveImmediate();
    res.json({ user: store.sanitizeUser(user) });
  });

  app.get('/api/account/backup', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const me = req.currentUser!;
    const userChats = buildUserChatPointers(me.uid);
    const convMessages: Record<string, ChatMessage[]> = {};
    for (const c of userChats) {
      convMessages[c.convId] = (store.data.messages[c.convId] || [])
        .filter((m) => !(m.deletedForUids || []).includes(me.uid))
        .slice(-250);
    }
    const myStickers = Object.values(store.data.stickers).filter((s) => s.creatorUid === me.uid);
    res.json({
      version: 1,
      exportedAt: new Date().toISOString(),
      appName: store.data.siteConfig.appName,
      user: store.sanitizeUser(me),
      contacts: store.data.contacts[me.uid] || [],
      favourites: store.data.favourites[me.uid] || [],
      blocked: store.data.blocked[me.uid] || [],
      starred: store.data.starred[me.uid] || [],
      stickers: myStickers,
      chats: userChats,
      messages: convMessages,
    });
  });

  app.post('/api/account/backup/restore', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const me = req.currentUser!;
    const body = req.body || {};
    let restoredContacts = 0;
    let restoredFavourites = 0;
    let restoredStickers = 0;

    if (body.user && typeof body.user === 'object') {
      const u = body.user as Record<string, unknown>;
      if (typeof u.bio === 'string') me.bio = u.bio.slice(0, 240);
      if (typeof u.language === 'string' && /^[a-z]{2,5}$/i.test(u.language)) me.language = u.language.toLowerCase();
      if (u.themePreference === 'light' || u.themePreference === 'dark') me.themePreference = u.themePreference;
      if (Array.isArray(u.customLists)) me.customLists = u.customLists.slice(0, 15);
      if (Array.isArray(u.favouriteStickerIds)) {
        me.favouriteStickerIds = u.favouriteStickerIds
          .filter((id: unknown): id is string => typeof id === 'string')
          .slice(0, 200);
      }
      if (u.chatAppearance && typeof u.chatAppearance === 'object') {
        me.chatAppearance = u.chatAppearance as UserProfile['chatAppearance'];
      }
    }
    if (Array.isArray(body.contacts)) {
      const existing = store.data.contacts[me.uid] || [];
      const seen = new Set(existing.map((c) => c.contactUid));
      for (const item of body.contacts as ContactItem[]) {
        if (item?.contactUid && item.contactUid !== me.uid && store.data.users[item.contactUid] && !seen.has(item.contactUid)) {
          existing.push({ ...item, uid: me.uid });
          seen.add(item.contactUid);
          restoredContacts++;
        }
      }
      store.data.contacts[me.uid] = existing;
    }
    if (Array.isArray(body.favourites)) {
      const existingFavs = new Set(store.data.favourites[me.uid] || []);
      for (const fid of body.favourites) {
        if (typeof fid === 'string' && fid && !existingFavs.has(fid)) {
          existingFavs.add(fid);
          restoredFavourites++;
        }
      }
      store.data.favourites[me.uid] = Array.from(existingFavs);
    }
    if (Array.isArray(body.stickers)) {
      for (const st of body.stickers as StickerItem[]) {
        if (st && typeof st.id === 'string' && typeof st.imageUrl === 'string' && !store.data.stickers[st.id]) {
          store.data.stickers[st.id] = {
            ...st,
            creatorUid: me.uid,
            creatorName: me.displayName,
            isPublic: false,
            isBuiltIn: false,
          };
          restoredStickers++;
        }
      }
    }
    me.updatedAt = Date.now();
    store.saveImmediate();
    res.json({
      ok: true,
      user: store.sanitizeUser(me),
      restoredContacts,
      restoredFavourites,
      restoredStickers,
    });
  });

  // Accounts are permanent unless deleted by an Admin/Founder
  app.delete('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const user = req.currentUser!;
    if (user.role === 'user') {
      res.status(403).json({
        error: 'Accounts are permanently saved on MEET YOU. Only an administrator can delete an account.',
      });
      return;
    }
    removeUserEverywhere(user.uid);
    store.saveImmediate();
    clearSessionCookie(req, res);
    broadcastAll({ event: 'user:deleted', uid: user.uid });
    res.json({ ok: true });
  });

  // --- WebRTC & Push Config ---
  app.get('/api/rtc-config', requireAuth, (_req, res) => {
    const iceServers: Array<{ urls: string | string[]; username?: string; credential?: string }> = [
      {
        urls: [
          'stun:stun.l.google.com:19302',
          'stun:stun1.l.google.com:19302',
          'stun:stun2.l.google.com:19302',
          'stun:stun.cloudflare.com:3478',
          'stun:global.stun.twilio.com:3478',
        ],
      },
    ];
    const extraTurnUrls = (process.env.TURN_URLS || process.env.TURN_URL || '')
      .split(',')
      .map((u) => u.trim())
      .filter(Boolean);
    if (extraTurnUrls.length > 0) {
      iceServers.push({
        urls: extraTurnUrls.length === 1 ? extraTurnUrls[0] : extraTurnUrls,
        username: process.env.TURN_USERNAME || undefined,
        credential: process.env.TURN_CREDENTIAL || undefined,
      });
    }
    res.json({ iceServers, turnConfigured: extraTurnUrls.length > 0 });
  });

  app.get('/api/push/config', (_req, res) => {
    res.json({
      vapidPublicKey: process.env.VAPID_PUBLIC_KEY || null,
      vapidConfigured: Boolean(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY),
    });
  });

  // --- Media Upload & Streaming ---
  app.post('/api/media/upload', rateLimit(60, 60_000), requireAuth, (req: AuthenticatedRequest, res: Response) => {
    if (store.data.siteConfig.allowMediaUploads === false && req.currentUser!.role === 'user') {
      res.status(403).json({ error: 'Media uploads are currently paused by the administrator.' });
      return;
    }
    const uploadHandler = createUploadMiddleware();
    uploadHandler(req, res, (err) => {
      if (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Upload failed' });
        return;
      }
      if (!req.file) {
        res.status(400).json({ error: 'No file attached' });
        return;
      }
      res.json({
        mediaUrl: `/api/media/${req.file.filename}`,
        fileName: req.file.originalname,
        mimeType: req.file.mimetype,
        size: req.file.size,
      });
    });
  });

  app.get('/api/media/:fileId', (req: Request, res: Response) => {
    const fileId = req.params.fileId;
    if (!fileId || !/^[a-zA-Z0-9_\-]+\.[a-z0-9]+$/.test(fileId)) {
      res.status(400).json({ error: 'Invalid media identifier' });
      return;
    }
    const resolved = path.resolve(UPLOADS_DIR, fileId);
    if (!resolved.startsWith(UPLOADS_DIR + path.sep)) {
      res.status(403).json({ error: 'Forbidden' });
      return;
    }
    if (!fs.existsSync(resolved)) {
      res.status(404).json({ error: 'Media not found' });
      return;
    }

    const stat = fs.statSync(resolved);
    const ext = path.extname(resolved).toLowerCase();
    const mimeEntry = Object.entries(ALLOWED_MIME_EXT).find(([, e]) => e === ext);
    const contentType = SAFE_EXT_MIME[ext] || (mimeEntry ? mimeEntry[0] : 'application/octet-stream');

    if (req.query.download === '1') {
      res.setHeader('Content-Disposition', `attachment; filename="${fileId}"`);
    }
    res.setHeader('Cache-Control', 'private, max-age=31536000');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Expose-Headers', 'Content-Length, Content-Range, Accept-Ranges');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');

    const range = req.headers.range;
    if (range) {
      const match = /^bytes=(\d*)-(\d*)$/i.exec(range.trim());
      if (!match) {
        res.status(416).setHeader('Content-Range', `bytes */${stat.size}`).end();
        return;
      }
      let start = match[1] ? parseInt(match[1], 10) : 0;
      let end = match[2] ? parseInt(match[2], 10) : stat.size - 1;
      if (!match[1] && match[2]) {
        const suffixLen = parseInt(match[2], 10);
        start = Math.max(0, stat.size - suffixLen);
        end = stat.size - 1;
      }
      if (Number.isNaN(start) || Number.isNaN(end) || start < 0 || start >= stat.size) {
        res.status(416).setHeader('Content-Range', `bytes */${stat.size}`).end();
        return;
      }
      end = Math.min(stat.size - 1, Math.max(start, end));
      const chunksize = end - start + 1;
      res.writeHead(206, {
        'Content-Range': `bytes ${start}-${end}/${stat.size}`,
        'Accept-Ranges': 'bytes',
        'Content-Length': chunksize,
        'Content-Type': contentType,
      });
      if (req.method === 'HEAD') {
        res.end();
        return;
      }
      fs.createReadStream(resolved, { start, end }).pipe(res);
    } else {
      res.writeHead(200, {
        'Content-Length': stat.size,
        'Content-Type': contentType,
        'Accept-Ranges': 'bytes',
      });
      if (req.method === 'HEAD') {
        res.end();
        return;
      }
      fs.createReadStream(resolved).pipe(res);
    }
  });

  // --- Users, Search, Directory, Contacts, Blocked, Starred ---
  app.get('/api/presence/online', requireAuth, (_req, res) => {
    res.json({ onlineUids: Array.from(userSockets.keys()) });
  });

  // Strict exact 10-digit Private Number lookup (returns null unless all 10 digits match)
  app.get('/api/users/lookup-number', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const raw = String(req.query.number || '');
    const digits = normalizeDigits(raw);
    if (digits.length !== 10) {
      res.json({ user: null });
      return;
    }
    const found = Object.values(store.data.users).find(
      (u) =>
        u.accountStatus !== 'banned' &&
        u.accountStatus !== 'deactivated' &&
        u.privateNumber === digits,
    );
    if (!found) {
      res.json({ user: null });
      return;
    }
    res.json({
      user: {
        ...store.sanitizeUser(found),
        isOnline: found.uid === req.currentUser!.uid ? true : userSockets.has(found.uid),
      },
    });
  });

  app.get('/api/users/search', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const q = String(req.query.q || '').trim();
    const digits = normalizeDigits(q);
    // Strict number-only search: require at least 10 digits for member discovery
    if (digits.length !== 10) {
      res.json({ users: [] });
      return;
    }
    const found = Object.values(store.data.users)
      .filter(
        (u) =>
          u.accountStatus !== 'banned' &&
          u.accountStatus !== 'deactivated' &&
          u.privateNumber === digits,
      )
      .map((u) => ({
        ...store.sanitizeUser(u),
        isOnline: u.uid === req.currentUser!.uid ? true : userSockets.has(u.uid),
      }));
    res.json({ users: found });
  });

  app.get('/api/users/directory', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    if (req.currentUser!.role === 'user') {
      res.json({ users: [] });
      return;
    }
    const list = Object.values(store.data.users)
      .filter((u) => u.accountStatus !== 'banned' && u.accountStatus !== 'deactivated')
      .map((u) => ({
        ...store.sanitizeUser(u),
        isOnline: userSockets.has(u.uid),
      }));
    res.json({ users: list });
  });

  app.get('/api/users/:uid', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const u = store.data.users[req.params.uid];
    if (!u) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    res.json({
      user: {
        ...store.sanitizeUser(u),
        isOnline: userSockets.has(u.uid),
      },
    });
  });

  app.get('/api/contacts', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const list = (store.data.contacts[req.currentUser!.uid] || []).map((c) => {
      const target = store.data.users[c.contactUid];
      const fullCustom = [c.firstName, c.lastName].filter(Boolean).join(' ').trim();
      return target
        ? {
            ...c,
            displayName: (c.nickname || fullCustom || target.displayName).trim(),
            username: target.username,
            privateNumber: target.privateNumber,
            photoURL: c.customPhotoURL || target.photoURL || '',
            customPhotoURL: c.customPhotoURL || '',
            verified: Boolean(target.verified),
          }
        : c;
    });
    res.json({ contacts: list });
  });

  app.post('/api/contacts', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const uid = req.currentUser!.uid;
    const { contactUid, firstName, lastName, nickname, notes, customPhotoURL, photoURL } = req.body || {};
    const target = typeof contactUid === 'string' ? store.data.users[contactUid] : undefined;
    if (!target || target.uid === uid) {
      res.status(400).json({ error: 'Invalid contact user.' });
      return;
    }
    if (!store.data.contacts[uid]) store.data.contacts[uid] = [];
    const existing = store.data.contacts[uid].find((c) => c.contactUid === target.uid);
    const fn = typeof firstName === 'string' ? firstName.trim().slice(0, 48) : existing?.firstName;
    const ln = typeof lastName === 'string' ? lastName.trim().slice(0, 48) : existing?.lastName;
    const nn = typeof nickname === 'string' ? nickname.trim().slice(0, 64) : existing?.nickname;
    const nt = typeof notes === 'string' ? notes.trim().slice(0, 500) : existing?.notes;
    const rawPhoto = typeof customPhotoURL === 'string' ? customPhotoURL : typeof photoURL === 'string' ? photoURL : undefined;
    const cp = rawPhoto !== undefined ? rawPhoto.trim().slice(0, 120000) : existing?.customPhotoURL;
    const fullName = [fn, ln].filter(Boolean).join(' ').trim();
    const effectiveName = nn || fullName || target.displayName;
    if (!existing) {
      store.data.contacts[uid].unshift({
        uid,
        contactUid: target.uid,
        displayName: effectiveName,
        firstName: fn,
        lastName: ln,
        nickname: nn,
        notes: nt,
        customPhotoURL: cp || undefined,
        username: target.username,
        privateNumber: target.privateNumber,
        photoURL: cp || target.photoURL || '',
        verified: Boolean(target.verified),
        createdAt: Date.now(),
        updatedAt: Date.now(),
      });
    } else {
      existing.firstName = fn;
      existing.lastName = ln;
      existing.nickname = nn;
      existing.notes = nt;
      existing.customPhotoURL = cp || undefined;
      existing.photoURL = cp || target.photoURL || '';
      existing.displayName = effectiveName;
      existing.updatedAt = Date.now();
    }
    store.save();
    res.json({ ok: true, contacts: store.data.contacts[uid] });
  });

  app.patch('/api/contacts/:contactUid', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const uid = req.currentUser!.uid;
    const contactUid = req.params.contactUid;
    const target = store.data.users[contactUid];
    if (!target || target.uid === uid) {
      res.status(404).json({ error: 'Contact user not found.' });
      return;
    }
    if (!store.data.contacts[uid]) store.data.contacts[uid] = [];
    const body = req.body || {};
    let existing = store.data.contacts[uid].find((c) => c.contactUid === contactUid);
    const fn = typeof body.firstName === 'string' ? body.firstName.trim().slice(0, 48) : existing?.firstName || '';
    const ln = typeof body.lastName === 'string' ? body.lastName.trim().slice(0, 48) : existing?.lastName || '';
    const nn = typeof body.nickname === 'string' ? body.nickname.trim().slice(0, 64) : existing?.nickname || '';
    const nt = typeof body.notes === 'string' ? body.notes.trim().slice(0, 500) : existing?.notes || '';
    const rawPhoto =
      typeof body.customPhotoURL === 'string'
        ? body.customPhotoURL
        : typeof body.photoURL === 'string'
          ? body.photoURL
          : undefined;
    const cp = rawPhoto !== undefined ? rawPhoto.trim().slice(0, 120000) : existing?.customPhotoURL || '';
    const fullName = [fn, ln].filter(Boolean).join(' ').trim();
    const effectiveName = nn || fullName || target.displayName;
    if (!existing) {
      existing = {
        uid,
        contactUid: target.uid,
        displayName: effectiveName,
        firstName: fn || undefined,
        lastName: ln || undefined,
        nickname: nn || undefined,
        notes: nt || undefined,
        customPhotoURL: cp || undefined,
        username: target.username,
        privateNumber: target.privateNumber,
        photoURL: cp || target.photoURL || '',
        verified: Boolean(target.verified),
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      store.data.contacts[uid].unshift(existing);
    } else {
      existing.firstName = fn || undefined;
      existing.lastName = ln || undefined;
      existing.nickname = nn || undefined;
      existing.notes = nt || undefined;
      existing.customPhotoURL = cp || undefined;
      existing.photoURL = cp || target.photoURL || '';
      existing.displayName = effectiveName;
      existing.updatedAt = Date.now();
    }
    store.save();
    res.json({ ok: true, contact: existing, contacts: store.data.contacts[uid] });
  });

  app.delete('/api/contacts/:contactUid', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const uid = req.currentUser!.uid;
    store.data.contacts[uid] = (store.data.contacts[uid] || []).filter((c) => c.contactUid !== req.params.contactUid);
    store.save();
    res.json({ ok: true });
  });

  app.get('/api/blocked', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    res.json({ blocked: store.data.blocked[req.currentUser!.uid] || [] });
  });

  app.post('/api/blocked', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const uid = req.currentUser!.uid;
    const { blockedUid, blockedName, reason } = req.body || {};
    if (typeof blockedUid !== 'string' || !blockedUid || blockedUid === uid) {
      res.status(400).json({ error: 'Invalid user to block.' });
      return;
    }
    if (!store.data.blocked[uid]) store.data.blocked[uid] = [];
    if (!store.data.blocked[uid].some((b) => b.blockedUid === blockedUid)) {
      store.data.blocked[uid].unshift({
        uid,
        blockedUid,
        blockedName: typeof blockedName === 'string' ? blockedName : store.data.users[blockedUid]?.displayName || 'User',
        reason: typeof reason === 'string' ? reason : undefined,
        createdAt: Date.now(),
      });
      store.save();
    }
    res.json({ ok: true, blocked: store.data.blocked[uid] });
  });

  app.delete('/api/blocked/:blockedUid', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const uid = req.currentUser!.uid;
    store.data.blocked[uid] = (store.data.blocked[uid] || []).filter((b) => b.blockedUid !== req.params.blockedUid);
    store.save();
    res.json({ ok: true });
  });

  app.get('/api/starred', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    res.json({ starred: store.data.starred[req.currentUser!.uid] || [] });
  });

  app.post('/api/starred', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const uid = req.currentUser!.uid;
    const { msgId, convId, senderName, previewText } = req.body || {};
    if (typeof msgId !== 'string' || typeof convId !== 'string') {
      res.status(400).json({ error: 'Message ID and Conversation ID required.' });
      return;
    }
    if (!store.data.starred[uid]) store.data.starred[uid] = [];
    const idx = store.data.starred[uid].findIndex((s) => s.msgId === msgId);
    let starred = false;
    if (idx >= 0) {
      store.data.starred[uid].splice(idx, 1);
      starred = false;
    } else {
      store.data.starred[uid].unshift({
        msgId,
        convId,
        senderName: typeof senderName === 'string' ? senderName : 'Member',
        previewText: typeof previewText === 'string' ? previewText.slice(0, 140) : '',
        createdAt: Date.now(),
      });
      starred = true;
    }
    store.save();
    res.json({ ok: true, starred, items: store.data.starred[uid] });
  });

  // --- Favourites & Stickers ---
  app.get('/api/favourites', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    res.json({ favourites: store.data.favourites[req.currentUser!.uid] || [] });
  });

  app.post('/api/favourites/toggle', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const uid = req.currentUser!.uid;
    const targetId = typeof req.body?.targetId === 'string' ? req.body.targetId.trim() : '';
    if (!targetId) {
      res.status(400).json({ error: 'targetId is required.' });
      return;
    }
    if (!store.data.favourites[uid]) store.data.favourites[uid] = [];
    const list = store.data.favourites[uid];
    const idx = list.indexOf(targetId);
    let isFavourite = false;
    if (idx >= 0) {
      list.splice(idx, 1);
    } else {
      list.unshift(targetId);
      isFavourite = true;
    }
    store.save();
    res.json({ ok: true, isFavourite, favourites: list });
  });

  app.get('/api/stickers', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const uid = req.currentUser!.uid;
    const all = Object.values(store.data.stickers)
      .filter((s) => s.isBuiltIn || s.isPublic || s.creatorUid === uid)
      .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    res.json({ stickers: all });
  });

  app.post('/api/stickers', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const me = req.currentUser!;
    if (store.data.siteConfig.allowStickers === false && me.role === 'user') {
      res.status(403).json({ error: 'Sticker creation is currently paused by the administrator.' });
      return;
    }
    const body = req.body || {};
    const name = typeof body.name === 'string' && body.name.trim() ? body.name.trim().slice(0, 32) : 'Custom Sticker';
    const packName = typeof body.packName === 'string' && body.packName.trim() ? body.packName.trim().slice(0, 32) : 'My Stickers';
    const imageUrl = typeof body.imageUrl === 'string' ? body.imageUrl.trim() : '';

    if (
      !imageUrl ||
      (!imageUrl.startsWith('/api/media/') && !imageUrl.startsWith('data:image/') && !imageUrl.startsWith('data:video/'))
    ) {
      res.status(400).json({ error: 'Valid sticker image or video URL is required.' });
      return;
    }

    // Normal users' created stickers are strictly private to their creator; only admins/founders can publish public stickers.
    const isPublic = me.role === 'user' ? false : body.isPublic === true;

    const sticker: StickerItem = {
      id: `stk_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`,
      name,
      packName,
      imageUrl,
      creatorUid: me.uid,
      creatorName: me.displayName,
      isPublic,
      isBuiltIn: false,
      createdAt: Date.now(),
    };
    store.data.stickers[sticker.id] = sticker;
    recordActivity('sticker', me.uid, me.displayName, `Created custom sticker "${sticker.name}"`, sticker.id);
    store.saveImmediate();
    if (sticker.isPublic) {
      broadcastAll({ event: 'sticker:created', sticker });
    } else {
      sendToUser(me.uid, { event: 'sticker:created', sticker });
    }
    res.status(201).json({ sticker });
  });

  app.post('/api/stickers/:id/favourite', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const me = req.currentUser!;
    const stickerId = req.params.id;
    const current = Array.isArray(me.favouriteStickerIds) ? [...me.favouriteStickerIds] : [];
    const idx = current.indexOf(stickerId);
    let isFavourite = false;
    if (idx >= 0) {
      current.splice(idx, 1);
    } else {
      current.unshift(stickerId);
      isFavourite = true;
    }
    me.favouriteStickerIds = current.slice(0, 200);
    me.updatedAt = Date.now();
    store.saveImmediate();
    res.json({ ok: true, isFavourite, favouriteStickerIds: me.favouriteStickerIds, user: store.sanitizeUser(me) });
  });

  app.delete('/api/stickers/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const me = req.currentUser!;
    const st = store.data.stickers[req.params.id];
    if (!st) {
      res.status(404).json({ error: 'Sticker not found.' });
      return;
    }
    if (st.creatorUid !== me.uid && me.role === 'user') {
      res.status(403).json({ error: 'Only the sticker creator or founder/admin can delete this sticker.' });
      return;
    }
    delete store.data.stickers[st.id];
    store.save();
    res.json({ ok: true });
  });

  // --- Chats & Conversations ---
  app.get('/api/chats', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    res.json({ chats: buildUserChatPointers(req.currentUser!.uid) });
  });

  app.patch('/api/chats/:convId', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const uid = req.currentUser!.uid;
    const convId = req.params.convId;
    const prefKey = `${uid}__${convId}`;
    const existing = store.data.chatPrefs[prefKey] || {
      pinned: false,
      archived: false,
      muted: false,
      locked: false,
      unreadCount: 0,
    };
    const body = req.body || {};
    if (body.locked === true && !req.currentUser!.chatLockPinHash) {
      res.status(400).json({ error: 'Create your 4-digit lock passcode first.', requiresPinSetup: true });
      return;
    }
    store.data.chatPrefs[prefKey] = {
      pinned: typeof body.pinned === 'boolean' ? body.pinned : existing.pinned,
      archived: typeof body.archived === 'boolean' ? body.archived : existing.archived,
      muted: typeof body.muted === 'boolean' ? body.muted : existing.muted,
      locked: typeof body.locked === 'boolean' ? body.locked : Boolean(existing.locked),
      unreadCount: typeof body.unreadCount === 'number' ? Math.max(0, body.unreadCount) : existing.unreadCount,
    };
    store.save();
    sendToUser(uid, { event: 'chats:refresh', convId });
    res.json({ ok: true, prefs: store.data.chatPrefs[prefKey] });
  });

  app.post('/api/chats/:convId/clear', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const me = req.currentUser!;
    const conv = store.data.conversations[req.params.convId];
    if (!conv || (!conv.members[me.uid] && me.role === 'user')) {
      res.status(404).json({ error: 'Conversation not found.' });
      return;
    }
    store.data.messages[conv.id] = [];
    conv.lastMessageText = '';
    conv.lastMessageSenderId = '';
    conv.lastMessageAt = Date.now();
    conv.pinnedMessageId = undefined;
    conv.pinnedMessagePreview = undefined;
    conv.updatedAt = Date.now();
    const prefKey = `${me.uid}__${conv.id}`;
    if (store.data.chatPrefs[prefKey]) {
      store.data.chatPrefs[prefKey].unreadCount = 0;
    }
    store.saveImmediate();
    for (const uid of Object.keys(conv.members)) {
      sendToUser(uid, { event: 'chat:cleared', convId: conv.id });
      sendToUser(uid, { event: 'chats:refresh', convId: conv.id });
    }
    res.json({ ok: true });
  });

  app.delete('/api/chats/:convId', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const me = req.currentUser!;
    const conv = store.data.conversations[req.params.convId];
    if (!conv) {
      res.status(404).json({ error: 'Conversation not found.' });
      return;
    }
    delete store.data.chatPrefs[`${me.uid}__${conv.id}`];
    if (conv.members && conv.members[me.uid]) {
      delete conv.members[me.uid];
      conv.memberCount = Object.keys(conv.members).length;
      if (conv.memberCount === 0) {
        conv.status = 'removed';
      }
      conv.updatedAt = Date.now();
    }
    store.save();
    res.json({ ok: true });
  });

  app.post('/api/chats/direct', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const me = req.currentUser!;
    const { peerUid } = req.body || {};
    const peer = typeof peerUid === 'string' ? store.data.users[peerUid] : undefined;
    if (!peer) {
      res.status(400).json({ error: 'Valid recipient user required.' });
      return;
    }

    const isSelfChat = peer.uid === me.uid;
    let conv: StoredConversation | undefined;
    if (isSelfChat) {
      conv = store.data.conversations[`${me.uid}__${me.uid}`];
    } else {
      conv = Object.values(store.data.conversations).find(
        (c) =>
          c.type === 'direct' &&
          c.status === 'active' &&
          Boolean(c.members?.[me.uid]) &&
          Boolean(c.members?.[peer.uid]) &&
          Object.keys(c.members).length === 2,
      );
    }

    const sorted = [me.uid, peer.uid].sort();
    const convId = conv?.id || `${sorted[0]}__${sorted[1]}`;
    const now = Date.now();
    if (!conv) conv = store.data.conversations[convId];

    if (!conv) {
      const members: Record<string, ConversationMember> = {
        [me.uid]: {
          uid: me.uid,
          displayName: me.displayName,
          privateNumber: me.privateNumber,
          photoURL: me.photoURL || '',
          role: 'member',
          joinedAt: now,
        },
      };
      if (!isSelfChat) {
        members[peer.uid] = {
          uid: peer.uid,
          displayName: peer.displayName,
          privateNumber: peer.privateNumber,
          photoURL: peer.photoURL || '',
          role: 'member',
          joinedAt: now,
        };
      }
      conv = {
        id: convId,
        type: 'direct',
        title: isSelfChat ? 'Saved Messages' : undefined,
        createdBy: me.uid,
        e2eeEnabled: !isSelfChat,
        memberCount: Object.keys(members).length,
        lastMessageText: '',
        lastMessageSenderId: '',
        lastMessageAt: now,
        status: 'active',
        createdAt: now,
        updatedAt: now,
        members,
      };
      store.data.conversations[convId] = conv;
      store.save();
    } else {
      conv.status = 'active';
      if (!conv.members) conv.members = {};
      if (!conv.members[me.uid]) {
        conv.members[me.uid] = {
          uid: me.uid,
          displayName: me.displayName,
          privateNumber: me.privateNumber,
          photoURL: me.photoURL || '',
          role: 'member',
          joinedAt: now,
        };
      }
      if (!isSelfChat && !conv.members[peer.uid]) {
        conv.members[peer.uid] = {
          uid: peer.uid,
          displayName: peer.displayName,
          privateNumber: peer.privateNumber,
          photoURL: peer.photoURL || '',
          role: 'member',
          joinedAt: now,
        };
      }
      conv.memberCount = Object.keys(conv.members).length;
      conv.updatedAt = now;
      store.save();
    }

    if (!isSelfChat) {
      sendToUser(peer.uid, { event: 'chats:refresh', convId });
    } else {
      sendToUser(me.uid, { event: 'chats:refresh', convId });
    }
    res.json({ convId, conversation: conv });
  });

  app.post('/api/chats/group', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const me = req.currentUser!;
    if (!store.data.siteConfig.allowGroupCreation && me.role === 'user') {
      res.status(403).json({ error: 'Group creation is temporarily disabled by the administrator.' });
      return;
    }
    const {
      title,
      description,
      photoURL,
      memberUids,
      onlyAdminsPost,
      onlyAdminsEditInfo,
      allowMemberInvites,
      approveNewMembers,
      allowMediaSharing,
      allowPollsAndEvents,
      topicsEnabled,
      slowModeSec,
      disappearingSec,
    } = req.body || {};
    const cleanTitle = typeof title === 'string' ? title.trim().slice(0, 60) : '';
    if (cleanTitle.length < 2) {
      res.status(400).json({ error: 'Group name must be at least 2 characters.' });
      return;
    }

    const convId = `grp_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;
    const inviteCode = crypto.randomBytes(4).toString('hex').toUpperCase();
    const now = Date.now();
    const members: Record<string, ConversationMember> = {
      [me.uid]: {
        uid: me.uid,
        displayName: me.displayName,
        privateNumber: me.privateNumber,
        photoURL: me.photoURL || '',
        role: 'owner',
        joinedAt: now,
      },
    };

    const extraUids = Array.isArray(memberUids) ? memberUids.filter((id): id is string => typeof id === 'string') : [];
    for (const uid of extraUids) {
      const target = store.data.users[uid];
      if (target && !members[uid]) {
        members[uid] = {
          uid: target.uid,
          displayName: target.displayName,
          privateNumber: target.privateNumber,
          photoURL: target.photoURL || '',
          role: 'member',
          joinedAt: now,
        };
      }
    }

    const conv: StoredConversation = {
      id: convId,
      type: 'group',
      title: cleanTitle,
      description: typeof description === 'string' ? description.trim().slice(0, 240) : '',
      photoURL: typeof photoURL === 'string' ? photoURL.slice(0, 500) : '',
      createdBy: me.uid,
      e2eeEnabled: false,
      inviteCode,
      onlyAdminsPost: Boolean(onlyAdminsPost),
      onlyAdminsEditInfo: typeof onlyAdminsEditInfo === 'boolean' ? onlyAdminsEditInfo : true,
      allowMemberInvites: typeof allowMemberInvites === 'boolean' ? allowMemberInvites : true,
      approveNewMembers: Boolean(approveNewMembers),
      allowMediaSharing: typeof allowMediaSharing === 'boolean' ? allowMediaSharing : true,
      allowPollsAndEvents: typeof allowPollsAndEvents === 'boolean' ? allowPollsAndEvents : true,
      topicsEnabled: typeof topicsEnabled === 'boolean' ? topicsEnabled : true,
      slowModeSec:
        typeof slowModeSec === 'number' && Number.isFinite(slowModeSec)
          ? Math.max(0, Math.min(900, Math.floor(slowModeSec)))
          : 0,
      disappearingSec:
        typeof disappearingSec === 'number' && Number.isFinite(disappearingSec)
          ? Math.max(0, Math.min(90 * 24 * 3600, Math.floor(disappearingSec)))
          : 0,
      pendingMemberUids: [],
      mutedMemberUids: [],
      memberCount: Object.keys(members).length,
      lastMessageText: `Group "${cleanTitle}" created`,
      lastMessageSenderId: me.uid,
      lastMessageAt: now,
      status: 'active',
      createdAt: now,
      updatedAt: now,
      members,
    };

    store.data.conversations[convId] = conv;
    store.data.groupInvites[inviteCode] = {
      inviteCode,
      convId,
      title: cleanTitle,
      description: conv.description,
      createdBy: me.uid,
      active: true,
      createdAt: now,
    };
    store.data.messages[convId] = [
      {
        id: crypto.randomUUID(),
        convId,
        senderId: me.uid,
        senderName: me.displayName,
        type: 'system',
        text: `${me.displayName} created group "${cleanTitle}"`,
        deliveryStatus: 'read',
        createdAt: now,
      },
    ];
    store.save();
    recordActivity('group', me.uid, me.displayName, `Created group "${cleanTitle}" (${Object.keys(members).length} members)`, convId);

    for (const targetUid of Object.keys(members)) {
      sendToUser(targetUid, { event: 'chats:refresh', convId });
    }
    res.status(201).json({ convId, inviteCode, conversation: conv });
  });

  app.post('/api/chats/join', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const me = req.currentUser!;
    const rawCode = typeof req.body?.inviteCode === 'string' ? req.body.inviteCode.trim().toUpperCase() : '';
    const invite = store.data.groupInvites[rawCode];
    if (!invite || !invite.active) {
      res.status(404).json({ error: 'Invite code not found or expired.' });
      return;
    }
    const conv = store.data.conversations[invite.convId];
    if (!conv || conv.status !== 'active') {
      res.status(404).json({ error: 'Group is no longer active.' });
      return;
    }
    const now = Date.now();
    if (!conv.members[me.uid]) {
      if (conv.approveNewMembers) {
        if (!Array.isArray(conv.pendingMemberUids)) conv.pendingMemberUids = [];
        if (!conv.pendingMemberUids.includes(me.uid)) {
          conv.pendingMemberUids.push(me.uid);
          conv.updatedAt = now;
          store.save();
          for (const m of Object.values(conv.members)) {
            if (m.role === 'owner' || m.role === 'admin') {
              sendToUser(m.uid, { event: 'chat:sync', convId: conv.id, action: 'group-updated' });
              sendToUser(m.uid, { event: 'chats:refresh', convId: conv.id });
            }
          }
        }
        res.json({ convId: conv.id, title: conv.title, pendingApproval: true });
        return;
      }

      conv.members[me.uid] = {
        uid: me.uid,
        displayName: me.displayName,
        privateNumber: me.privateNumber,
        photoURL: me.photoURL || '',
        role: 'member',
        inviteCode: rawCode,
        joinedAt: now,
      };
      conv.memberCount = Object.keys(conv.members).length;
      conv.updatedAt = now;
      if (!store.data.messages[conv.id]) store.data.messages[conv.id] = [];
      store.data.messages[conv.id].push({
        id: crypto.randomUUID(),
        convId: conv.id,
        senderId: me.uid,
        senderName: me.displayName,
        type: 'system',
        text: `${me.displayName} joined via invite code`,
        deliveryStatus: 'read',
        createdAt: now,
      });
      store.save();
      for (const uid of Object.keys(conv.members)) {
        sendToUser(uid, { event: 'chats:refresh', convId: conv.id });
      }
    }
    res.json({ convId: conv.id, title: conv.title });
  });

  app.get('/api/conversations/:convId', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const me = req.currentUser!;
    const conv = store.data.conversations[req.params.convId];
    if (!conv) {
      res.status(404).json({ error: 'Conversation not found.' });
      return;
    }
    if (!conv.members[me.uid] && me.role === 'user') {
      res.status(403).json({ error: 'Access denied.' });
      return;
    }
    const members = Object.values(conv.members).map((m) => {
      const liveUser = store.data.users[m.uid];
      return liveUser
        ? {
            ...m,
            displayName: liveUser.displayName,
            privateNumber: liveUser.privateNumber,
            photoURL: liveUser.photoURL || '',
            verified: Boolean(liveUser.verified),
          }
        : m;
    });
    const myRole = conv.members[me.uid]?.role;
    const isAdmin = myRole === 'owner' || myRole === 'admin' || me.role !== 'user';
    const pendingMembers = isAdmin
      ? (conv.pendingMemberUids || [])
          .map((uid) => store.data.users[uid])
          .filter((u): u is StoredUser => Boolean(u))
          .map((u) => ({
            uid: u.uid,
            displayName: u.displayName,
            privateNumber: u.privateNumber,
            photoURL: u.photoURL || '',
            verified: Boolean(u.verified),
          }))
      : [];
    res.json({ conversation: conv, members, pendingMembers });
  });

  app.patch('/api/conversations/:convId', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const me = req.currentUser!;
    const conv = store.data.conversations[req.params.convId];
    if (!conv || (!conv.members[me.uid] && me.role === 'user')) {
      res.status(404).json({ error: 'Conversation not found.' });
      return;
    }
    const memberRole = conv.members[me.uid]?.role;
    const isAdmin = memberRole === 'owner' || memberRole === 'admin' || me.role !== 'user';
    if (conv.onlyAdminsEditInfo && !isAdmin) {
      res.status(403).json({ error: 'Only group admins can edit group details.' });
      return;
    }
    const body = req.body || {};
    if (typeof body.title === 'string' && body.title.trim()) conv.title = body.title.trim().slice(0, 60);
    if (typeof body.description === 'string') conv.description = body.description.trim().slice(0, 240);
    if (typeof body.photoURL === 'string') conv.photoURL = body.photoURL.slice(0, 500);
    if (isAdmin) {
      if (typeof body.onlyAdminsPost === 'boolean') conv.onlyAdminsPost = body.onlyAdminsPost;
      if (typeof body.onlyAdminsEditInfo === 'boolean') conv.onlyAdminsEditInfo = body.onlyAdminsEditInfo;
      if (typeof body.allowMemberInvites === 'boolean') conv.allowMemberInvites = body.allowMemberInvites;
      if (typeof body.approveNewMembers === 'boolean') conv.approveNewMembers = body.approveNewMembers;
      if (typeof body.allowMediaSharing === 'boolean') conv.allowMediaSharing = body.allowMediaSharing;
      if (typeof body.allowPollsAndEvents === 'boolean') conv.allowPollsAndEvents = body.allowPollsAndEvents;
      if (typeof body.topicsEnabled === 'boolean') conv.topicsEnabled = body.topicsEnabled;
      if (typeof body.groupColor === 'string') conv.groupColor = body.groupColor.slice(0, 32);
      if (typeof body.slowModeSec === 'number' && Number.isFinite(body.slowModeSec)) {
        conv.slowModeSec = Math.max(0, Math.min(900, Math.floor(body.slowModeSec)));
      }
      if (typeof body.disappearingSec === 'number' && Number.isFinite(body.disappearingSec)) {
        conv.disappearingSec = Math.max(0, Math.min(90 * 24 * 3600, Math.floor(body.disappearingSec)));
      }
      if ((body.pendingAction === 'approve' || body.pendingAction === 'reject') && typeof body.targetUid === 'string') {
        const targetUid = body.targetUid;
        conv.pendingMemberUids = (conv.pendingMemberUids || []).filter((id) => id !== targetUid);
        if (body.pendingAction === 'approve') {
          const target = store.data.users[targetUid];
          if (target && !conv.members[targetUid]) {
            const now = Date.now();
            conv.members[targetUid] = {
              uid: target.uid,
              displayName: target.displayName,
              privateNumber: target.privateNumber,
              photoURL: target.photoURL || '',
              role: 'member',
              joinedAt: now,
            };
            conv.memberCount = Object.keys(conv.members).length;
            if (!store.data.messages[conv.id]) store.data.messages[conv.id] = [];
            store.data.messages[conv.id].push({
              id: crypto.randomUUID(),
              convId: conv.id,
              senderId: target.uid,
              senderName: target.displayName,
              type: 'system',
              text: `${target.displayName} joined the group`,
              deliveryStatus: 'read',
              createdAt: now,
            });
          }
        }
      }
      if ((body.memberMuteAction === 'mute' || body.memberMuteAction === 'unmute') && typeof body.targetUid === 'string') {
        const targetUid = body.targetUid;
        const targetMem = conv.members[targetUid];
        if (targetMem && targetMem.role !== 'owner' && targetUid !== me.uid) {
          const muted = new Set(conv.mutedMemberUids || []);
          if (body.memberMuteAction === 'mute') muted.add(targetUid);
          else muted.delete(targetUid);
          conv.mutedMemberUids = Array.from(muted);
        }
      }
      if (body.topicAction === 'add' && typeof body.topicTitle === 'string' && body.topicTitle.trim()) {
        if (!Array.isArray(conv.topics)) conv.topics = [];
        const cleanTopic = body.topicTitle.trim().slice(0, 36);
        if (!conv.topics.some((t) => t.title.toLowerCase() === cleanTopic.toLowerCase())) {
          const nextTopic: ConversationTopic = {
            id: `top_${crypto.randomUUID().slice(0, 8)}`,
            title: cleanTopic,
            createdBy: me.uid,
            createdAt: Date.now(),
          };
          conv.topics.push(nextTopic);
        }
      } else if (body.topicAction === 'delete' && typeof body.topicId === 'string') {
        conv.topics = (conv.topics || []).filter((t) => t.id !== body.topicId);
      }
      if (body.regenerateInvite) {
        if (conv.inviteCode && store.data.groupInvites[conv.inviteCode]) {
          store.data.groupInvites[conv.inviteCode].active = false;
        }
        const newCode = crypto.randomBytes(4).toString('hex').toUpperCase();
        conv.inviteCode = newCode;
        store.data.groupInvites[newCode] = {
          inviteCode: newCode,
          convId: conv.id,
          title: conv.title || 'Group',
          description: conv.description,
          createdBy: me.uid,
          active: true,
          createdAt: Date.now(),
        };
      }
    }
    conv.updatedAt = Date.now();
    store.save();

    for (const uid of Object.keys(conv.members)) {
      sendToUser(uid, { event: 'chat:sync', convId: conv.id, action: 'group-updated' });
      sendToUser(uid, { event: 'chats:refresh', convId: conv.id });
    }
    if (typeof body.targetUid === 'string') {
      sendToUser(body.targetUid, { event: 'chats:refresh', convId: conv.id });
    }
    res.json({ conversation: conv });
  });

  app.delete('/api/conversations/:convId', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const me = req.currentUser!;
    const conv = store.data.conversations[req.params.convId];
    if (!conv) {
      res.status(404).json({ error: 'Conversation not found.' });
      return;
    }
    const myRole = conv.members[me.uid]?.role;
    if (myRole !== 'owner' && me.role === 'user') {
      res.status(403).json({ error: 'Only the group owner can delete this group.' });
      return;
    }
    const memberIds = Object.keys(conv.members || {});
    if (conv.inviteCode && store.data.groupInvites[conv.inviteCode]) {
      store.data.groupInvites[conv.inviteCode].active = false;
    }
    conv.status = 'removed';
    conv.members = {};
    conv.memberCount = 0;
    conv.updatedAt = Date.now();
    store.save();
    for (const uid of memberIds) {
      sendToUser(uid, { event: 'chats:refresh', convId: conv.id });
      sendToUser(uid, { event: 'chat:sync', convId: conv.id, action: 'group-updated' });
    }
    res.json({ ok: true });
  });

  app.post('/api/conversations/:convId/members', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const me = req.currentUser!;
    const conv = store.data.conversations[req.params.convId];
    if (!conv || (!conv.members[me.uid] && me.role === 'user') || conv.type !== 'group') {
      res.status(404).json({ error: 'Group not found.' });
      return;
    }
    const myRole = conv.members[me.uid]?.role;
    const isAdmin = myRole === 'owner' || myRole === 'admin' || me.role !== 'user';
    if (conv.allowMemberInvites === false && !isAdmin) {
      res.status(403).json({ error: 'Only group admins can add new members.' });
      return;
    }
    const targetUid = typeof req.body?.uid === 'string' ? req.body.uid : '';
    const target = store.data.users[targetUid];
    if (!target) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    const now = Date.now();
    conv.members[target.uid] = {
      uid: target.uid,
      displayName: target.displayName,
      privateNumber: target.privateNumber,
      photoURL: target.photoURL || '',
      role: 'member',
      joinedAt: now,
    };
    conv.pendingMemberUids = (conv.pendingMemberUids || []).filter((id) => id !== target.uid);
    conv.memberCount = Object.keys(conv.members).length;
    conv.updatedAt = now;
    store.save();
    for (const uid of Object.keys(conv.members)) {
      sendToUser(uid, { event: 'chats:refresh', convId: conv.id });
      sendToUser(uid, { event: 'chat:sync', convId: conv.id, action: 'group-updated' });
    }
    res.json({ ok: true, memberCount: conv.memberCount });
  });

  app.patch('/api/conversations/:convId/members/:uid', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const me = req.currentUser!;
    const conv = store.data.conversations[req.params.convId];
    if (!conv || (!conv.members[me.uid] && me.role === 'user')) {
      res.status(404).json({ error: 'Conversation not found.' });
      return;
    }
    const myRole = conv.members[me.uid]?.role;
    if (myRole !== 'owner' && myRole !== 'admin' && me.role === 'user') {
      res.status(403).json({ error: 'Only group admins can update member roles.' });
      return;
    }
    const targetMember = conv.members[req.params.uid];
    if (!targetMember) {
      res.status(404).json({ error: 'Member not found.' });
      return;
    }
    const nextRole = req.body?.role === 'admin' ? 'admin' : 'member';
    if (targetMember.role !== 'owner') {
      targetMember.role = nextRole;
      targetMember.updatedAt = Date.now();
      store.save();
      for (const uid of Object.keys(conv.members)) {
        sendToUser(uid, { event: 'chat:sync', convId: conv.id, action: 'group-updated' });
      }
    }
    res.json({ ok: true, member: targetMember });
  });

  app.delete('/api/conversations/:convId/members/:uid', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const me = req.currentUser!;
    const conv = store.data.conversations[req.params.convId];
    if (!conv || (!conv.members[me.uid] && me.role === 'user')) {
      res.status(404).json({ error: 'Conversation not found.' });
      return;
    }
    const targetUid = req.params.uid;
    const isSelf = targetUid === me.uid;
    const myRole = conv.members[me.uid]?.role;
    if (!isSelf && myRole !== 'owner' && myRole !== 'admin' && me.role === 'user') {
      res.status(403).json({ error: 'Permission denied.' });
      return;
    }
    delete conv.members[targetUid];
    conv.mutedMemberUids = (conv.mutedMemberUids || []).filter((id) => id !== targetUid);
    conv.memberCount = Object.keys(conv.members).length;
    if (conv.memberCount === 0) conv.status = 'removed';
    conv.updatedAt = Date.now();
    store.save();
    sendToUser(targetUid, { event: 'chats:refresh', convId: conv.id });
    for (const uid of Object.keys(conv.members)) {
      sendToUser(uid, { event: 'chat:sync', convId: conv.id, action: 'group-updated' });
    }
    res.json({ ok: true });
  });

  // --- Messages ---
  app.get('/api/conversations/:convId/messages', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const me = req.currentUser!;
    const conv = store.data.conversations[req.params.convId];
    if (!conv) {
      res.status(404).json({ error: 'Conversation not found.' });
      return;
    }
    if (!conv.members[me.uid] && me.role === 'user') {
      res.status(403).json({ error: 'Access denied.' });
      return;
    }
    flushDueScheduledMessages(conv.id);
    const now = Date.now();
    const rawMsgs = store.data.messages[conv.id] || [];
    const activeMsgs = rawMsgs.filter(
      (m) => (!m.expiresAt || m.expiresAt > now) && !(m.deletedForUids || []).includes(me.uid),
    );
    if (activeMsgs.length < rawMsgs.length) {
      // Prune only globally expired messages; keep per-user hidden ones for other recipients
      store.data.messages[conv.id] = rawMsgs.filter((m) => !m.expiresAt || m.expiresAt > now);
    }
    const topicFilter = typeof req.query.topicId === 'string' ? req.query.topicId.trim() : '';
    const msgs = topicFilter
      ? activeMsgs.filter((m) =>
          topicFilter === 'general' ? !m.topicId || m.topicId === 'general' : m.topicId === topicFilter,
        )
      : activeMsgs;

    // Clear unread count & mark incoming messages read if reader respects readReceipts
    const prefKey = `${me.uid}__${conv.id}`;
    if (store.data.chatPrefs[prefKey]) {
      store.data.chatPrefs[prefKey].unreadCount = 0;
    }
    let changed = activeMsgs.length < rawMsgs.length;
    const readSenders = new Set<string>();
    if (me.privacy?.readReceipts !== false) {
      for (const m of msgs) {
        if (m.senderId !== me.uid && m.deliveryStatus !== 'read') {
          m.deliveryStatus = 'read';
          changed = true;
          readSenders.add(m.senderId);
          sendToUser(m.senderId, {
            event: 'chat:receipt',
            convId: conv.id,
            msgId: m.id,
            status: 'read',
            byUid: me.uid,
          });
        }
      }
      for (const senderUid of readSenders) {
        sendToUser(senderUid, { event: 'chats:refresh', convId: conv.id });
      }
    }
    if (changed) store.save();

    const enrichedMsgs = msgs.map((m) => {
      const senderUser = store.data.users[m.senderId];
      return {
        ...m,
        senderNumber: m.senderNumber || senderUser?.privateNumber || conv.members?.[m.senderId]?.privateNumber,
        senderVerified: typeof m.senderVerified === 'boolean' ? m.senderVerified : Boolean(senderUser?.verified),
      };
    });
    res.json({ messages: enrichedMsgs });
  });

  app.post(
    '/api/conversations/:convId/messages',
    rateLimit(() => Math.max(10, store.data.siteConfig.spamRateLimitPerMin || 60), 60_000),
    requireAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const me = req.currentUser!;
      const conv = store.data.conversations[req.params.convId];
      if (!conv || (!conv.members[me.uid] && me.role === 'user')) {
        res.status(404).json({ error: 'Conversation not found.' });
        return;
      }
      const body = req.body || {};
      const msgType = (body.type || 'text') as ChatMessage['type'];
      const now = Date.now();
      if (conv.type === 'group') {
        const memberRole = conv.members[me.uid]?.role;
        const isGroupAdmin = memberRole === 'owner' || memberRole === 'admin' || me.role !== 'user';
        if (!isGroupAdmin && (conv.mutedMemberUids || []).includes(me.uid)) {
          res.status(403).json({ error: 'You have been muted in this group by an administrator.' });
          return;
        }
        if (conv.onlyAdminsPost && !isGroupAdmin) {
          res.status(403).json({ error: 'Only group admins can send messages in this group.' });
          return;
        }
        if (
          conv.allowMediaSharing === false &&
          !isGroupAdmin &&
          (msgType === 'image' || msgType === 'video' || msgType === 'audio' || msgType === 'document' || msgType === 'sticker')
        ) {
          res.status(403).json({ error: 'Media and sticker sharing is disabled in this group.' });
          return;
        }
        if (conv.allowPollsAndEvents === false && !isGroupAdmin && (msgType === 'poll' || msgType === 'event')) {
          res.status(403).json({ error: 'Polls and events are restricted to group admins.' });
          return;
        }
        if (conv.slowModeSec && conv.slowModeSec > 0 && !isGroupAdmin) {
          const slowKey = `${conv.id}__${me.uid}`;
          const lastAt = groupSlowModeLastPost.get(slowKey) || 0;
          const elapsedMs = now - lastAt;
          const cooldownMs = conv.slowModeSec * 1000;
          if (elapsedMs < cooldownMs) {
            const waitSec = Math.ceil((cooldownMs - elapsedMs) / 1000);
            res.status(429).json({ error: `Slow mode enabled: please wait ${waitSec}s before sending again.` });
            return;
          }
          groupSlowModeLastPost.set(slowKey, now);
        }
      }

      // Check block status & official reply permissions for direct chats
      const recipientUids = Object.keys(conv.members).filter((uid) => uid !== me.uid);
      if (conv.type === 'direct' && recipientUids.length === 1) {
        const peerUid = recipientUids[0];
        if (peerUid === OFFICIAL_MEETYOU_UID && me.role === 'user') {
          const allowed =
            typeof me.canMessageOfficial === 'boolean'
              ? me.canMessageOfficial
              : store.data.siteConfig.allowOfficialUserMessages !== false;
          if (!allowed) {
            res.status(403).json({
              error: `Sending messages to ${store.data.siteConfig.appName} is currently disabled by the administrator.`,
            });
            return;
          }
        }
        const iBlockedPeer = (store.data.blocked[me.uid] || []).some((b) => b.blockedUid === peerUid);
        const peerBlockedMe = (store.data.blocked[peerUid] || []).some((b) => b.blockedUid === me.uid);
        if (iBlockedPeer || peerBlockedMe) {
          res.status(403).json({ error: 'Messaging is blocked between these accounts.' });
          return;
        }
      }

      const isViewOnceMedia = Boolean(body.viewOnce && (body.type === 'image' || body.type === 'video'));
      const effectiveTimerSec =
        conv.disappearingSec || me.defaultDisappearingSec || store.data.siteConfig.defaultDisappearingSec || 0;
      const msg: ChatMessage = {
        id: typeof body.id === 'string' && body.id ? body.id : crypto.randomUUID(),
        convId: conv.id,
        senderId: me.uid,
        senderName: me.displayName,
        senderNumber: me.privateNumber,
        senderVerified: Boolean(me.verified),
        type: body.type || 'text',
        title: typeof body.title === 'string' ? body.title.trim().slice(0, 140) : undefined,
        text: typeof body.text === 'string' ? body.text : undefined,
        ctaLabel: typeof body.ctaLabel === 'string' ? body.ctaLabel.trim().slice(0, 48) : undefined,
        ctaUrl: typeof body.ctaUrl === 'string' ? body.ctaUrl.trim().slice(0, 400) : undefined,
        ciphertext: typeof body.ciphertext === 'string' ? body.ciphertext : undefined,
        iv: typeof body.iv === 'string' ? body.iv : undefined,
        e2ee: Boolean(body.e2ee),
        senderPubKey: typeof body.senderPubKey === 'string' ? body.senderPubKey : undefined,
        replyToId: typeof body.replyToId === 'string' ? body.replyToId : undefined,
        replyPreview: typeof body.replyPreview === 'string' ? body.replyPreview : undefined,
        forwardedFrom: typeof body.forwardedFrom === 'string' ? body.forwardedFrom : undefined,
        mediaUrl: typeof body.mediaUrl === 'string' ? body.mediaUrl : undefined,
        mediaName: typeof body.mediaName === 'string' ? body.mediaName : undefined,
        mediaMime: typeof body.mediaMime === 'string' ? body.mediaMime : undefined,
        mediaSize: typeof body.mediaSize === 'number' ? body.mediaSize : undefined,
        durationSec: typeof body.durationSec === 'number' ? body.durationSec : undefined,
        stickerId: typeof body.stickerId === 'string' ? body.stickerId : undefined,
        stickerName: typeof body.stickerName === 'string' ? body.stickerName : undefined,
        location: body.location && typeof body.location === 'object' ? body.location : undefined,
        sharedContact: body.sharedContact && typeof body.sharedContact === 'object' ? body.sharedContact : undefined,
        poll:
          body.type === 'poll' && body.poll && typeof body.poll === 'object' && typeof body.poll.question === 'string'
            ? {
                question: String(body.poll.question).trim().slice(0, 180),
                allowMultiple: Boolean(body.poll.allowMultiple),
                options: Array.isArray(body.poll.options)
                  ? body.poll.options
                      .slice(0, 8)
                      .map((opt: { id?: string; text?: string }) => ({
                        id: typeof opt?.id === 'string' && opt.id ? opt.id : crypto.randomUUID().slice(0, 8),
                        text: String(opt?.text || '').trim().slice(0, 80),
                        voterUids: [],
                      }))
                      .filter((o: { text: string }) => o.text.length > 0)
                  : [],
              }
            : undefined,
        eventPayload:
          body.type === 'event' && body.eventPayload && typeof body.eventPayload === 'object'
            ? {
                title: String(body.eventPayload.title || 'Event').trim().slice(0, 100),
                startsAt: String(body.eventPayload.startsAt || '').slice(0, 64),
                location: typeof body.eventPayload.location === 'string' ? body.eventPayload.location.trim().slice(0, 120) : '',
                description: typeof body.eventPayload.description === 'string' ? body.eventPayload.description.trim().slice(0, 300) : '',
              }
            : undefined,
        reactions: {},
        pinned: false,
        silent: Boolean(body.silent),
        viewOnce: isViewOnceMedia,
        viewedByUids: isViewOnceMedia ? [] : undefined,
        topicId: typeof body.topicId === 'string' && body.topicId.trim() ? body.topicId.trim().slice(0, 48) : undefined,
        topicTitle: typeof body.topicTitle === 'string' && body.topicTitle.trim() ? body.topicTitle.trim().slice(0, 48) : undefined,
        expiresAt: effectiveTimerSec > 0 ? now + effectiveTimerSec * 1000 : null,
        deletedForAll: false,
        deliveryStatus: recipientUids.length === 0 ? 'read' : 'sent',
        createdAt: now,
        updatedAt: now,
      };

      if (!store.data.messages[conv.id]) store.data.messages[conv.id] = [];
      store.data.messages[conv.id].push(msg);

      const preview =
        msg.viewOnce
          ? msg.type === 'video'
            ? 'View-once video'
            : 'View-once photo'
          : msg.type === 'sticker'
            ? `Sticker${msg.stickerName ? `: ${msg.stickerName}` : ''}`
            : msg.type === 'image'
              ? 'Photo'
              : msg.type === 'video'
                ? 'Video'
                : msg.type === 'audio'
                  ? 'Voice note'
                  : msg.type === 'document'
                    ? msg.mediaName || 'Document'
                    : msg.type === 'location'
                      ? 'Location'
                      : msg.type === 'poll'
                        ? `Poll: ${msg.poll?.question || 'Vote now'}`
                        : msg.type === 'event'
                          ? `Event: ${msg.eventPayload?.title || 'Upcoming event'}`
                          : msg.type === 'contact'
                            ? `Contact: ${msg.sharedContact?.displayName || 'Shared'}`
                            : (msg.text || '').slice(0, 90) || 'Message';

      conv.lastMessageText = preview;
      conv.lastMessageSenderId = me.uid;
      conv.lastMessageAt = now;
      conv.updatedAt = now;

      recordActivity(
        'message',
        me.uid,
        me.displayName,
        `${conv.type === 'group' ? `[${conv.title || 'Group'}]` : 'Direct'} ${msg.type === 'sticker' ? 'sent a sticker' : `sent: "${preview}"`}`,
        conv.id,
      );

      for (const targetUid of recipientUids) {
        const prefKey = `${targetUid}__${conv.id}`;
        const existing = store.data.chatPrefs[prefKey] || {
          pinned: false,
          archived: false,
          muted: false,
          unreadCount: 0,
        };
        store.data.chatPrefs[prefKey] = {
          ...existing,
          archived: false,
          unreadCount: (existing.unreadCount || 0) + 1,
        };

        sendToUser(targetUid, {
          event: 'chat:message',
          convId: conv.id,
          message: msg,
          senderId: me.uid,
        });

        if (!existing.muted && !msg.silent) {
          pushUserNotification(targetUid, {
            senderId: me.uid,
            type: 'message',
            title: conv.type === 'group' ? `${conv.title}: ${me.displayName}` : me.displayName,
            body: preview,
            refId: conv.id,
          });
        }
      }

      // Sync to sender's other devices
      sendToUser(me.uid, {
        event: 'chat:message',
        convId: conv.id,
        message: msg,
        senderId: me.uid,
      });

      store.save();
      res.status(201).json({ message: msg });
    },
  );

  app.patch('/api/conversations/:convId/messages/:msgId', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const me = req.currentUser!;
    const conv = store.data.conversations[req.params.convId];
    if (!conv || (!conv.members[me.uid] && me.role === 'user')) {
      res.status(404).json({ error: 'Conversation not found.' });
      return;
    }
    const msgs = store.data.messages[conv.id] || [];
    const msg = msgs.find((m) => m.id === req.params.msgId);
    if (!msg) {
      res.status(404).json({ error: 'Message not found.' });
      return;
    }

    const body = req.body || {};
    const now = Date.now();
    let syncAction = 'update';
    const syncData: Record<string, unknown> = {};

    if (typeof body.reactionEmoji === 'string') {
      if (msg.deletedForAll) {
        res.status(400).json({ error: 'Cannot react to a deleted message.' });
        return;
      }
      const emojiVal = body.reactionEmoji.trim().slice(0, 16);
      if (!emojiVal) {
        res.status(400).json({ error: 'Reaction emoji is required.' });
        return;
      }
      const nextReactions: Record<string, string> = { ...(msg.reactions || {}) };
      if (nextReactions[me.uid] === emojiVal) {
        delete nextReactions[me.uid];
      } else {
        nextReactions[me.uid] = emojiVal;
      }
      msg.reactions = nextReactions;
      syncAction = 'react';
      syncData.reactions = msg.reactions;
    }

    if (typeof body.editText === 'string') {
      if (msg.senderId !== me.uid && me.role === 'user') {
        res.status(403).json({ error: 'You can only edit your own messages.' });
        return;
      }
      if (typeof msg.text === 'string' && msg.text.trim()) {
        if (!Array.isArray(msg.editHistory)) msg.editHistory = [];
        msg.editHistory.push({ text: msg.text, editedAt: now });
        if (msg.editHistory.length > 15) msg.editHistory = msg.editHistory.slice(-15);
      }
      msg.text = body.editText;
      msg.e2ee = false;
      msg.ciphertext = undefined;
      msg.iv = undefined;
      msg.editedAt = now;
      syncAction = 'edit';
      syncData.text = msg.text;
      syncData.editHistory = msg.editHistory;
    }

    if (body.deleteForMe === true) {
      if (!Array.isArray(msg.deletedForUids)) msg.deletedForUids = [];
      if (!msg.deletedForUids.includes(me.uid)) {
        msg.deletedForUids.push(me.uid);
      }
      msg.updatedAt = now;
      store.save();
      sendToUser(me.uid, {
        event: 'chat:sync',
        convId: conv.id,
        action: 'deleteForMe',
        msgId: msg.id,
        byUid: me.uid,
      });
      res.json({ ok: true, deletedForMe: true });
      return;
    }

    if (body.deleteForAll === true) {
      const isOfficialDropDelete =
        Boolean(msg.officialDropId) && (me.uid === OFFICIAL_MEETYOU_UID || me.role !== 'user');
      if (msg.senderId !== me.uid && !isOfficialDropDelete) {
        res.status(403).json({ error: 'You can only delete your own messages for everyone.' });
        return;
      }
      msg.deletedForAll = true;
      msg.text = '';
      msg.ciphertext = undefined;
      msg.mediaUrl = undefined;
      syncAction = 'deleteForAll';
      if (msg.officialDropId && (me.uid === OFFICIAL_MEETYOU_UID || me.role !== 'user')) {
        const drop = (store.data.officialBroadcastHistory || []).find((d) => d.id === msg.officialDropId);
        if (drop) drop.deleted = true;
      }
      const convMsgs = store.data.messages[conv.id] || [];
      if (convMsgs[convMsgs.length - 1]?.id === msg.id) {
        conv.lastMessageText = 'This message was deleted';
      }
    }

    if (typeof body.pinned === 'boolean') {
      msg.pinned = body.pinned;
      conv.pinnedMessageId = body.pinned ? msg.id : undefined;
      conv.pinnedMessagePreview = body.pinned ? (msg.text || msg.mediaName || 'Pinned message').slice(0, 90) : undefined;
      syncAction = 'pin';
      syncData.pinned = msg.pinned;
    }

    msg.updatedAt = now;
    conv.updatedAt = now;
    store.save();

    for (const uid of Object.keys(conv.members)) {
      sendToUser(uid, {
        event: 'chat:sync',
        convId: conv.id,
        action: syncAction,
        msgId: msg.id,
        data: syncData,
        message: msg,
        byUid: me.uid,
      });
    }

    res.json({ message: msg });
  });

  app.post('/api/conversations/:convId/messages/:msgId/vote', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const me = req.currentUser!;
    const conv = store.data.conversations[req.params.convId];
    if (!conv || (!conv.members[me.uid] && me.role === 'user')) {
      res.status(404).json({ error: 'Conversation not found.' });
      return;
    }
    const msgs = store.data.messages[conv.id] || [];
    const msg = msgs.find((m) => m.id === req.params.msgId);
    if (!msg || msg.type !== 'poll' || !msg.poll) {
      res.status(404).json({ error: 'Poll message not found.' });
      return;
    }
    const optionId = typeof req.body?.optionId === 'string' ? req.body.optionId : '';
    const targetOption = msg.poll.options.find((o) => o.id === optionId);
    if (!targetOption) {
      res.status(400).json({ error: 'Invalid poll option.' });
      return;
    }
    const alreadyVoted = targetOption.voterUids.includes(me.uid);
    if (!msg.poll.allowMultiple) {
      for (const opt of msg.poll.options) {
        opt.voterUids = opt.voterUids.filter((u) => u !== me.uid);
      }
      if (!alreadyVoted) targetOption.voterUids.push(me.uid);
    } else {
      if (alreadyVoted) {
        targetOption.voterUids = targetOption.voterUids.filter((u) => u !== me.uid);
      } else {
        targetOption.voterUids.push(me.uid);
      }
    }
    msg.updatedAt = Date.now();
    store.save();
    for (const uid of Object.keys(conv.members)) {
      sendToUser(uid, {
        event: 'chat:sync',
        convId: conv.id,
        action: 'update',
        msgId: msg.id,
        message: msg,
        byUid: me.uid,
      });
    }
    res.json({ message: msg });
  });

  app.post('/api/conversations/:convId/messages/:msgId/view-once', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const me = req.currentUser!;
    const conv = store.data.conversations[req.params.convId];
    if (!conv || (!conv.members[me.uid] && me.role === 'user')) {
      res.status(404).json({ error: 'Conversation not found.' });
      return;
    }
    const msgs = store.data.messages[conv.id] || [];
    const msg = msgs.find((m) => m.id === req.params.msgId);
    if (!msg || !msg.viewOnce) {
      res.status(404).json({ error: 'View-once message not found.' });
      return;
    }
    if (!Array.isArray(msg.viewedByUids)) msg.viewedByUids = [];
    if (!msg.viewedByUids.includes(me.uid)) {
      msg.viewedByUids.push(me.uid);
    }
    if (me.uid !== msg.senderId) {
      msg.mediaUrl = undefined;
      msg.text = undefined;
    }
    msg.updatedAt = Date.now();
    store.save();
    for (const uid of Object.keys(conv.members)) {
      sendToUser(uid, {
        event: 'chat:sync',
        convId: conv.id,
        action: 'update',
        msgId: msg.id,
        message: msg,
        byUid: me.uid,
      });
    }
    res.json({ message: msg });
  });

  // --- Scheduled Messages Queue ---
  app.get('/api/conversations/:convId/scheduled', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const me = req.currentUser!;
    const conv = store.data.conversations[req.params.convId];
    if (!conv || (!conv.members[me.uid] && me.role === 'user')) {
      res.status(404).json({ error: 'Conversation not found.' });
      return;
    }
    flushDueScheduledMessages(conv.id);
    const items = (store.data.scheduledMessages?.[conv.id] || [])
      .filter((s) => s.senderId === me.uid)
      .slice()
      .sort((a, b) => a.scheduledAt - b.scheduledAt);
    res.json({ scheduled: items });
  });

  app.post('/api/conversations/:convId/scheduled', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const me = req.currentUser!;
    const conv = store.data.conversations[req.params.convId];
    if (!conv || (!conv.members[me.uid] && me.role === 'user')) {
      res.status(404).json({ error: 'Conversation not found.' });
      return;
    }
    if (conv.type === 'group' && conv.onlyAdminsPost) {
      const role = conv.members[me.uid]?.role;
      if (role !== 'owner' && role !== 'admin' && me.role === 'user') {
        res.status(403).json({ error: 'Only group admins can send messages in this group.' });
        return;
      }
    }
    const body = req.body || {};
    const scheduledAt = Number(body.scheduledAt || 0);
    if (!Number.isFinite(scheduledAt) || scheduledAt < Date.now() - 5000) {
      res.status(400).json({ error: 'Choose a valid future date and time to schedule your message.' });
      return;
    }
    const cleanText = typeof body.text === 'string' ? body.text.trim().slice(0, 2000) : '';
    const mediaUrl = typeof body.mediaUrl === 'string' ? body.mediaUrl.trim() : undefined;
    if (!cleanText && !mediaUrl) {
      res.status(400).json({ error: 'Enter a message or attach media to schedule.' });
      return;
    }
    if (!store.data.scheduledMessages) store.data.scheduledMessages = {};
    if (!store.data.scheduledMessages[conv.id]) store.data.scheduledMessages[conv.id] = [];

    const item: ScheduledMessageItem = {
      id: `sched_${crypto.randomUUID().slice(0, 12)}`,
      convId: conv.id,
      senderId: me.uid,
      senderName: me.displayName,
      type: body.type || 'text',
      text: cleanText || undefined,
      mediaUrl,
      mediaName: typeof body.mediaName === 'string' ? body.mediaName : undefined,
      mediaMime: typeof body.mediaMime === 'string' ? body.mediaMime : undefined,
      mediaSize: typeof body.mediaSize === 'number' ? body.mediaSize : undefined,
      durationSec: typeof body.durationSec === 'number' ? body.durationSec : undefined,
      silent: Boolean(body.silent),
      topicId: typeof body.topicId === 'string' && body.topicId ? body.topicId : undefined,
      topicTitle: typeof body.topicTitle === 'string' && body.topicTitle ? body.topicTitle : undefined,
      scheduledAt,
      createdAt: Date.now(),
    };
    store.data.scheduledMessages[conv.id].push(item);
    store.save();
    res.status(201).json({ item });
  });

  app.delete('/api/conversations/:convId/scheduled/:schedId', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const me = req.currentUser!;
    const queue = store.data.scheduledMessages?.[req.params.convId] || [];
    const target = queue.find((s) => s.id === req.params.schedId);
    if (!target) {
      res.status(404).json({ error: 'Scheduled message not found.' });
      return;
    }
    if (target.senderId !== me.uid && me.role === 'user') {
      res.status(403).json({ error: 'Only the sender can cancel this scheduled message.' });
      return;
    }
    store.data.scheduledMessages[req.params.convId] = queue.filter((s) => s.id !== req.params.schedId);
    store.save();
    res.json({ ok: true });
  });

  // --- Storage Summary & Cleanup ---
  app.get('/api/storage/summary', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const me = req.currentUser!;
    const pointers = buildUserChatPointers(me.uid);
    let mediaBytes = 0;
    let docBytes = 0;
    let stickerBytes = 0;
    const largeFiles: StorageLargeFileItem[] = [];
    const perChat: StoragePerChatItem[] = [];

    for (const ptr of pointers) {
      const msgs = store.data.messages[ptr.convId] || [];
      let chatBytes = 0;
      let mediaCount = 0;
      for (const m of msgs) {
        if (m.deletedForAll) continue;
        let size = typeof m.mediaSize === 'number' && m.mediaSize > 0 ? m.mediaSize : 0;
        if (size === 0 && m.mediaUrl && m.mediaUrl.startsWith('/api/media/')) {
          const fileId = m.mediaUrl.replace('/api/media/', '');
          if (/^[a-zA-Z0-9_\-]+\.[a-z0-9]+$/.test(fileId)) {
            const p = path.resolve(UPLOADS_DIR, fileId);
            if (p.startsWith(UPLOADS_DIR + path.sep) && fs.existsSync(p)) {
              try {
                size = fs.statSync(p).size;
              } catch {
                size = 0;
              }
            }
          }
        }
        if (size === 0 && m.type === 'sticker') size = 12 * 1024;
        if (size === 0 && m.text) size = Buffer.byteLength(m.text, 'utf8');

        chatBytes += size;
        if (m.type === 'image' || m.type === 'video' || m.type === 'audio') {
          mediaBytes += size;
          mediaCount += 1;
        } else if (m.type === 'document') {
          docBytes += size;
          mediaCount += 1;
        } else if (m.type === 'sticker') {
          stickerBytes += size;
        }

        if (m.mediaUrl && (m.type === 'image' || m.type === 'video' || m.type === 'document' || m.type === 'audio')) {
          largeFiles.push({
            msgId: m.id,
            convId: ptr.convId,
            chatTitle: ptr.title,
            mediaUrl: m.mediaUrl,
            mediaName: m.mediaName || (m.type === 'video' ? 'Video' : m.type === 'image' ? 'Photo' : 'Attachment'),
            mediaMime: m.mediaMime || '',
            type: m.type,
            sizeBytes: size,
            createdAt: m.createdAt || null,
          });
        }
      }
      perChat.push({
        convId: ptr.convId,
        title: ptr.title,
        photoURL: ptr.photoURL,
        peerUid: ptr.peerUid,
        totalBytes: chatBytes,
        mediaCount,
        messageCount: msgs.length,
      });
    }

    largeFiles.sort((a, b) => b.sizeBytes - a.sizeBytes);
    perChat.sort((a, b) => b.totalBytes - a.totalBytes);
    const totalBytes = mediaBytes + docBytes + stickerBytes;
    const summary: StorageSummaryResponse = {
      totalBytes,
      mediaBytes,
      docBytes,
      stickerBytes,
      largeFiles: largeFiles.slice(0, 40),
      perChat,
    };
    res.json(summary);
  });

  app.delete('/api/conversations/:convId/media/:msgId', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const me = req.currentUser!;
    const conv = store.data.conversations[req.params.convId];
    if (!conv || !conv.members[me.uid]) {
      res.status(404).json({ error: 'Conversation not found.' });
      return;
    }
    const msgs = store.data.messages[conv.id] || [];
    const idx = msgs.findIndex((m) => m.id === req.params.msgId);
    if (idx === -1) {
      res.status(404).json({ error: 'Media message not found.' });
      return;
    }
    const target = msgs[idx];
    if (target.mediaUrl && target.mediaUrl.startsWith('/api/media/')) {
      const fileId = target.mediaUrl.replace('/api/media/', '');
      if (/^[a-zA-Z0-9_\-]+\.[a-z0-9]+$/.test(fileId)) {
        const resolved = path.resolve(UPLOADS_DIR, fileId);
        if (resolved.startsWith(UPLOADS_DIR + path.sep) && fs.existsSync(resolved)) {
          try {
            fs.unlinkSync(resolved);
          } catch {
            // ignore unlink errors
          }
        }
      }
    }
    target.deletedForAll = true;
    target.mediaUrl = undefined;
    target.mediaSize = 0;
    target.text = '';
    target.updatedAt = Date.now();
    if (msgs[msgs.length - 1]?.id === target.id) {
      conv.lastMessageText = 'This message was deleted';
      conv.updatedAt = Date.now();
    }
    store.saveImmediate();
    for (const uid of Object.keys(conv.members)) {
      sendToUser(uid, {
        event: 'chat:sync',
        convId: conv.id,
        action: 'deleteForAll',
        msgId: target.id,
        message: target,
        byUid: me.uid,
      });
    }
    res.json({ ok: true });
  });

  // --- Status Updates ---
  app.get('/api/statuses', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const me = req.currentUser!;
    const now = Date.now();
    const myContacts = new Set((store.data.contacts[me.uid] || []).map((c) => c.contactUid));
    const list = Object.values(store.data.statuses)
      .filter((s) => {
        if (s.expiresAt && s.expiresAt <= now) return false;
        if (s.uid === me.uid) return true;
        if (Array.isArray(s.excludedUids) && s.excludedUids.includes(me.uid)) return false;
        const author = store.data.users[s.uid];
        if (s.closeFriendsOnly || s.visibility === 'close_friends') {
          return Boolean(author?.closeFriendUids?.includes(me.uid));
        }
        if (s.visibility === 'everyone' || s.visibility === 'excluded') return true;
        return myContacts.has(s.uid);
      })
      .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
      .map((s) => ({
        ...s,
        authorVerified: Boolean(store.data.users[s.uid]?.verified),
      }));
    res.json({ statuses: list });
  });

  app.post('/api/statuses', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const me = req.currentUser!;
    if (store.data.siteConfig.allowStatusPosting === false && me.role === 'user') {
      res.status(403).json({ error: 'Status posting is currently paused by the administrator.' });
      return;
    }
    const body = req.body || {};
    const now = Date.now();
    const excludedUids = Array.isArray(body.excludedUids)
      ? body.excludedUids.filter((id: unknown): id is string => typeof id === 'string').slice(0, 200)
      : undefined;
    const closeFriendsOnly = Boolean(body.closeFriendsOnly || body.visibility === 'close_friends');
    const vis: StatusUpdate['visibility'] = closeFriendsOnly
      ? 'close_friends'
      : body.visibility === 'contacts'
        ? 'contacts'
        : excludedUids && excludedUids.length > 0
          ? 'excluded'
          : 'everyone';

    const st: StatusUpdate = {
      id: crypto.randomUUID(),
      uid: me.uid,
      authorName: me.displayName,
      authorPhoto: me.photoURL || '',
      authorVerified: Boolean(me.verified),
      type: body.type === 'image' || body.type === 'video' ? body.type : 'text',
      text: typeof body.text === 'string' ? body.text.slice(0, 500) : undefined,
      bgColor: typeof body.bgColor === 'string' ? body.bgColor : '#0284C7',
      mediaUrl: typeof body.mediaUrl === 'string' ? body.mediaUrl : undefined,
      caption: typeof body.caption === 'string' ? body.caption.slice(0, 200) : undefined,
      filter: typeof body.filter === 'string' ? body.filter.slice(0, 32) : undefined,
      textOverlay:
        body.textOverlay && typeof body.textOverlay === 'object' && typeof body.textOverlay.text === 'string' && body.textOverlay.text.trim()
          ? {
              text: String(body.textOverlay.text).slice(0, 140),
              color: typeof body.textOverlay.color === 'string' ? body.textOverlay.color.slice(0, 24) : '#FFFFFF',
              style: body.textOverlay.style === 'serif' || body.textOverlay.style === 'mono' ? body.textOverlay.style : 'sans',
              xPct: Number.isFinite(Number(body.textOverlay.xPct)) ? Math.max(10, Math.min(90, Number(body.textOverlay.xPct))) : 50,
              yPct: Number.isFinite(Number(body.textOverlay.yPct)) ? Math.max(10, Math.min(90, Number(body.textOverlay.yPct))) : 50,
              size: body.textOverlay.size === 'sm' || body.textOverlay.size === 'lg' ? body.textOverlay.size : 'md',
            }
          : undefined,
      stickerOverlay:
        body.stickerOverlay &&
        typeof body.stickerOverlay === 'object' &&
        typeof body.stickerOverlay.imageUrl === 'string'
          ? {
              imageUrl: body.stickerOverlay.imageUrl.slice(0, 600),
              name: typeof body.stickerOverlay.name === 'string' ? body.stickerOverlay.name.slice(0, 32) : 'Sticker',
            }
          : undefined,
      textStyle: body.textStyle === 'serif' || body.textStyle === 'mono' ? body.textStyle : 'sans',
      excludedUids,
      closeFriendsOnly,
      resharedFrom:
        body.resharedFrom && typeof body.resharedFrom === 'object' && typeof body.resharedFrom.uid === 'string'
          ? {
              uid: body.resharedFrom.uid,
              authorName:
                typeof body.resharedFrom.authorName === 'string' ? body.resharedFrom.authorName.slice(0, 48) : 'Member',
            }
          : undefined,
      visibility: vis,
      expiresAt: now + 24 * 60 * 60 * 1000,
      viewCount: 0,
      viewers: [],
      createdAt: now,
    };
    store.data.statuses[st.id] = st;
    recordActivity('status', me.uid, me.displayName, `Posted a ${st.type} status${st.caption || st.text ? `: "${(st.caption || st.text || '').slice(0, 60)}"` : ''}`, st.id);
    store.save();
    broadcastAll({ event: 'status:new', status: st });
    res.status(201).json({ status: st });
  });

  app.post('/api/statuses/:id/view', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const me = req.currentUser!;
    const st = store.data.statuses[req.params.id];
    if (!st) {
      res.status(404).json({ error: 'Status not found.' });
      return;
    }
    if (st.uid !== me.uid) {
      if (!st.viewers) st.viewers = [];
      const existing = st.viewers.find((v) => v.uid === me.uid);
      const reaction = typeof req.body?.reaction === 'string' ? req.body.reaction : undefined;
      if (!existing) {
        st.viewers.push({
          uid: me.uid,
          displayName: me.displayName,
          photoURL: me.photoURL || '',
          reaction,
          viewedAt: Date.now(),
        });
        st.viewCount = st.viewers.length;
      } else if (reaction) {
        existing.reaction = reaction;
      }
      store.save();
    }
    res.json({ status: st });
  });

  app.delete('/api/statuses/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const me = req.currentUser!;
    const st = store.data.statuses[req.params.id];
    if (!st) {
      res.status(404).json({ error: 'Status not found.' });
      return;
    }
    if (st.uid !== me.uid && me.role === 'user') {
      res.status(403).json({ error: 'Cannot delete another user status.' });
      return;
    }
    delete store.data.statuses[req.params.id];
    store.save();
    res.json({ ok: true });
  });

  // --- Calls ---
  app.get('/api/calls', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const uid = req.currentUser!.uid;
    const calls = Object.values(store.data.calls)
      .filter((c) => c.participantIds.includes(uid))
      .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
      .map((c) => ({
        ...c,
        callerVerified: Boolean(store.data.users[c.callerId]?.verified),
        calleeVerified: Boolean(store.data.users[c.calleeId]?.verified),
      }));
    res.json({ calls });
  });

  app.post('/api/calls', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const me = req.currentUser!;
    if (!store.data.siteConfig.allowCalls && me.role === 'user') {
      res.status(403).json({ error: 'Calling is currently disabled by the administrator.' });
      return;
    }
    const body = req.body || {};
    const callee = typeof body.calleeId === 'string' ? store.data.users[body.calleeId] : undefined;
    if (!callee) {
      res.status(404).json({ error: 'Recipient not found.' });
      return;
    }
    if (callee.uid === me.uid || body.convId === `dm_${me.uid}_${me.uid}`) {
      res.status(400).json({ error: 'Calls are not available in Saved Messages.' });
      return;
    }
    const now = Date.now();
    const record: CallRecord = {
      id: typeof body.id === 'string' && body.id ? body.id : crypto.randomUUID(),
      callerId: me.uid,
      callerName: me.displayName,
      callerPhoto: me.photoURL || '',
      callerVerified: Boolean(me.verified),
      calleeId: callee.uid,
      calleeName: callee.displayName,
      calleePhoto: callee.photoURL || '',
      calleeVerified: Boolean(callee.verified),
      convId: typeof body.convId === 'string' ? body.convId : '',
      callType: body.callType === 'video' ? 'video' : 'voice',
      status: 'ringing',
      participantIds: [me.uid, callee.uid],
      durationSec: 0,
      createdAt: now,
      updatedAt: now,
    };
    store.data.calls[record.id] = record;
    if (!userSockets.has(callee.uid)) {
      pushUserNotification(callee.uid, {
        senderId: me.uid,
        type: 'call_incoming',
        title: `Incoming ${record.callType} call`,
        body: `${me.displayName} is calling you`,
        refId: record.id,
      });
    }
    recordActivity('call', me.uid, me.displayName, `Started ${record.callType} call to ${callee.displayName}`, record.id);
    store.save();
    res.status(201).json({ call: record });
  });

  app.patch('/api/calls/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const me = req.currentUser!;
    const record = store.data.calls[req.params.id];
    if (!record || !record.participantIds.includes(me.uid)) {
      res.status(404).json({ error: 'Call record not found.' });
      return;
    }
    const body = req.body || {};
    if (typeof body.status === 'string') {
      record.status = body.status as CallRecord['status'];
    }
    if (typeof body.durationSec === 'number') {
      record.durationSec = Math.max(0, Math.floor(body.durationSec));
    }
    record.updatedAt = Date.now();
    if (record.status === 'missed') {
      pushUserNotification(record.calleeId, {
        senderId: record.callerId,
        type: 'call_missed',
        title: 'Missed call',
        body: `Missed ${record.callType} call from ${record.callerName || 'Member'}`,
        refId: record.id,
      });
    }
    store.save();
    res.json({ call: record });
  });

  app.get('/api/calls/pending', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const me = req.currentUser!;
    pruneExpiredCallQueues();
    const offers: Array<{ offer: Record<string, unknown>; candidates: Array<{ fromUid: string; candidate: unknown }> }> = [];
    for (const [cid, entry] of pendingCallOffers.entries()) {
      if (entry.calleeId === me.uid) {
        offers.push({ offer: entry.offerPayload, candidates: [...entry.candidates] });
        pendingCallOffers.delete(cid);
      }
    }
    const signals = (pendingCallSignals.get(me.uid) || []).map((item) => item.payload);
    pendingCallSignals.delete(me.uid);
    res.json({ offers, signals });
  });

  app.post('/api/calls/:callId/signal', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const me = req.currentUser!;
    const callId = req.params.callId;
    const body = req.body || {};
    const event = typeof body.event === 'string' ? body.event : '';
    const targetUid = typeof body.targetUid === 'string' ? body.targetUid : '';
    if (!callId || !event || !targetUid) {
      res.status(400).json({ error: 'callId, event, and targetUid are required.' });
      return;
    }

    if (event === 'call:offer') {
      const targetUser = store.data.users[targetUid];
      if (!targetUser || targetUser.uid === me.uid || targetUser.accountStatus === 'banned' || targetUser.accountStatus === 'suspended') {
        res.status(404).json({ error: 'Recipient is unavailable' });
        return;
      }
      const offerPayload: Record<string, unknown> = {
        event: 'call:offer',
        callId,
        callerId: me.uid,
        callerName: typeof body.callerName === 'string' && body.callerName ? body.callerName : me.displayName,
        callerPhoto: typeof body.callerPhoto === 'string' ? body.callerPhoto : me.photoURL || '',
        convId: typeof body.convId === 'string' ? body.convId : '',
        callType: body.callType === 'video' ? 'video' : 'voice',
        sdp: body.sdp,
      };
      const delivered = sendToUser(targetUid, offerPayload);
      if (delivered === 0) {
        pendingCallOffers.set(callId, {
          callId,
          callerId: me.uid,
          calleeId: targetUid,
          offerPayload,
          candidates: [],
          expiresAt: Date.now() + 65_000,
        });
      }
      res.json({ ok: true, delivered, queued: delivered === 0 });
      return;
    }

    if (event === 'call:ice-candidate' && body.candidate) {
      const payload = {
        event: 'call:ice-candidate',
        callId,
        fromUid: me.uid,
        candidate: body.candidate,
      };
      const delivered = sendToUser(targetUid, payload);
      if (delivered === 0) {
        const pendingOffer = pendingCallOffers.get(callId);
        if (pendingOffer && pendingOffer.calleeId === targetUid) {
          pendingOffer.candidates.push({ fromUid: me.uid, candidate: body.candidate });
        } else {
          queuePendingCallSignal(targetUid, payload);
        }
      }
      res.json({ ok: true, delivered });
      return;
    }

    if (event === 'call:answer') {
      pendingCallOffers.delete(callId);
      const payload = {
        event: 'call:answer',
        callId,
        calleeId: me.uid,
        sdp: body.sdp,
      };
      const delivered = sendToUser(targetUid, payload);
      if (delivered === 0) queuePendingCallSignal(targetUid, payload);
      sendToUser(me.uid, { event: 'call:answered-elsewhere', callId });
      res.json({ ok: true, delivered });
      return;
    }

    if (event === 'call:ringing') {
      const payload = { event: 'call:ringing', callId, byUid: me.uid };
      const delivered = sendToUser(targetUid, payload);
      if (delivered === 0) queuePendingCallSignal(targetUid, payload, 15_000);
      res.json({ ok: true, delivered });
      return;
    }

    if (event === 'call:renegotiate' || event === 'call:renegotiate-answer') {
      const payload = { event, callId, fromUid: me.uid, sdp: body.sdp };
      const delivered = sendToUser(targetUid, payload);
      if (delivered === 0) queuePendingCallSignal(targetUid, payload);
      res.json({ ok: true, delivered });
      return;
    }

    if (event === 'call:reject' || event === 'call:busy' || event === 'call:end') {
      pendingCallOffers.delete(callId);
      const payload = {
        event,
        callId,
        fromUid: me.uid,
        reason: typeof body.reason === 'string' ? body.reason : '',
      };
      const delivered = sendToUser(targetUid, payload);
      if (delivered === 0) queuePendingCallSignal(targetUid, payload, 15_000);
      sendToUser(me.uid, { event, callId, fromUid: me.uid });
      res.json({ ok: true, delivered });
      return;
    }

    if (event === 'call:group-offer') {
      const convId = typeof body.convId === 'string' ? body.convId : '';
      const conv = store.data.conversations[convId];
      if (!conv || (!conv.members[me.uid] && me.role === 'user')) {
        res.status(404).json({ error: 'Group not found.' });
        return;
      }
      const targets = Object.keys(conv.members).filter((uid) => uid !== me.uid);
      const offerPayload: Record<string, unknown> = {
        event: 'call:group-offer',
        callId,
        convId,
        groupTitle: typeof body.groupTitle === 'string' && body.groupTitle ? body.groupTitle : conv.title || 'Group Call',
        groupPhoto: typeof body.groupPhoto === 'string' ? body.groupPhoto : conv.photoURL || '',
        hostUid: me.uid,
        hostName: me.displayName,
        hostPhoto: me.photoURL || '',
        callType: body.callType === 'video' ? 'video' : 'voice',
        participants: Array.isArray(body.participants) ? body.participants : undefined,
      };
      let delivered = 0;
      for (const uid of targets) {
        const d = sendToUser(uid, offerPayload);
        if (d > 0) delivered++;
        else queuePendingCallSignal(uid, offerPayload, 45_000);
      }
      res.json({ ok: true, delivered, targetCount: targets.length });
      return;
    }

    if (
      event === 'call:group-join' ||
      event === 'call:group-leave' ||
      event === 'call:group-end' ||
      event === 'call:group-signal'
    ) {
      const convId = typeof body.convId === 'string' ? body.convId : '';
      const conv = convId ? store.data.conversations[convId] : undefined;
      const payload: Record<string, unknown> = {
        event,
        callId,
        convId,
        fromUid: me.uid,
        fromName: me.displayName,
        fromPhoto: me.photoURL || '',
        callType: body.callType === 'video' ? 'video' : 'voice',
        signalType: body.signalType,
        sdp: body.sdp,
        candidate: body.candidate,
        reason: typeof body.reason === 'string' ? body.reason : '',
      };
      if (targetUid && targetUid !== 'group') {
        const delivered = sendToUser(targetUid, payload);
        if (delivered === 0) queuePendingCallSignal(targetUid, payload, 20_000);
        res.json({ ok: true, delivered });
        return;
      }
      let delivered = 0;
      const recipients = conv ? Object.keys(conv.members).filter((uid) => uid !== me.uid) : [];
      for (const uid of recipients) {
        const d = sendToUser(uid, payload);
        if (d > 0) delivered++;
      }
      res.json({ ok: true, delivered });
      return;
    }

    res.status(400).json({ error: 'Unsupported signal event' });
  });

  // --- Notifications & Reports ---
  app.get('/api/notifications', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    res.json({ notifications: store.data.notifications[req.currentUser!.uid] || [] });
  });

  app.patch('/api/notifications/:id/read', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const list = store.data.notifications[req.currentUser!.uid] || [];
    const item = list.find((n) => n.id === req.params.id);
    if (item) {
      item.read = true;
      store.save();
    }
    res.json({ ok: true });
  });

  app.post('/api/notifications/read-all', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const list = store.data.notifications[req.currentUser!.uid] || [];
    list.forEach((n) => {
      n.read = true;
    });
    store.save();
    res.json({ ok: true });
  });

  app.post('/api/reports', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const me = req.currentUser!;
    const body = req.body || {};
    const now = Date.now();
    const report: ReportRecord = {
      id: crypto.randomUUID(),
      reporterId: me.uid,
      targetType: body.targetType === 'group' || body.targetType === 'message' ? body.targetType : 'user',
      targetId: String(body.targetId || ''),
      targetLabel: typeof body.targetLabel === 'string' ? body.targetLabel.slice(0, 100) : '',
      reason: String(body.reason || 'Safety concern').slice(0, 120),
      details: typeof body.details === 'string' ? body.details.slice(0, 800) : '',
      reportedExcerpt: typeof body.reportedExcerpt === 'string' ? body.reportedExcerpt.slice(0, 240) : '',
      status: 'open',
      createdAt: now,
      updatedAt: now,
    };
    store.data.reports[report.id] = report;
    recordActivity('moderation', me.uid, me.displayName, `Submitted report (${report.targetType}): ${report.reason}`, report.id);
    store.save();
    res.status(201).json({ report });
  });

  // --- Scheduled Calls ---
  app.get('/api/calls/scheduled', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const uid = req.currentUser!.uid;
    const list = Object.values(store.data.scheduledCalls)
      .filter((s) => s.creatorUid === uid || s.peerUid === uid)
      .sort((a, b) => a.scheduledAt - b.scheduledAt);
    res.json({ scheduledCalls: list });
  });

  app.post('/api/calls/scheduled', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const me = req.currentUser!;
    const body = req.body || {};
    const peer = typeof body.peerUid === 'string' ? store.data.users[body.peerUid] : undefined;
    if (!peer) {
      res.status(404).json({ error: 'Selected contact not found.' });
      return;
    }
    const scheduledAt = Number(body.scheduledAt);
    if (!Number.isFinite(scheduledAt) || scheduledAt <= 0) {
      res.status(400).json({ error: 'Valid scheduled date/time is required.' });
      return;
    }
    const item: ScheduledCallItem = {
      id: crypto.randomUUID(),
      creatorUid: me.uid,
      peerUid: peer.uid,
      peerName: peer.displayName,
      peerNumber: peer.privateNumber,
      callType: body.callType === 'video' ? 'video' : 'voice',
      title: typeof body.title === 'string' && body.title.trim() ? body.title.trim().slice(0, 80) : `Scheduled ${body.callType === 'video' ? 'Video' : 'Voice'} Call`,
      scheduledAt,
      createdAt: Date.now(),
    };
    store.data.scheduledCalls[item.id] = item;
    pushUserNotification(peer.uid, {
      senderId: me.uid,
      type: 'call_incoming',
      title: item.title,
      body: `${me.displayName} scheduled a ${item.callType} call for ${new Date(scheduledAt).toLocaleString()}`,
      refId: item.id,
    });
    recordActivity('call', me.uid, me.displayName, `Scheduled ${item.callType} call with ${peer.displayName}`, item.id);
    store.save();
    res.status(201).json({ scheduledCall: item });
  });

  app.delete('/api/calls/scheduled/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const me = req.currentUser!;
    const item = store.data.scheduledCalls[req.params.id];
    if (!item) {
      res.status(404).json({ error: 'Scheduled call not found.' });
      return;
    }
    if (item.creatorUid !== me.uid && item.peerUid !== me.uid && me.role === 'user') {
      res.status(403).json({ error: 'Not authorized to remove this scheduled call.' });
      return;
    }
    delete store.data.scheduledCalls[item.id];
    store.save();
    res.json({ ok: true });
  });

  // --- Unlimited Founder / God-Mode Oversight & Live Platform Control ---
  app.get('/api/admin/overview', requireAdmin, (_req: AuthenticatedRequest, res: Response) => {
    const users = Object.values(store.data.users)
      .map((u) => ({
        ...store.sanitizeUser(u),
        isOnline: userSockets.has(u.uid),
      }))
      .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));

    const conversations = Object.values(store.data.conversations).sort(
      (a, b) => (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0),
    );
    const reports = Object.values(store.data.reports).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    const announcements = Object.values(store.data.announcements).sort(
      (a, b) => (b.createdAt || 0) - (a.createdAt || 0),
    );
    const statuses = Object.values(store.data.statuses).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    const calls = Object.values(store.data.calls).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    const stickers = Object.values(store.data.stickers).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    const scheduledCalls = Object.values(store.data.scheduledCalls).sort((a, b) => a.scheduledAt - b.scheduledAt);
    const totalMessages = Object.values(store.data.messages).reduce((acc, arr) => acc + arr.length, 0);

    res.json({
      users,
      conversations,
      reports,
      announcements,
      statuses,
      calls,
      stickers,
      scheduledCalls,
      totalMessages,
      activityFeed: store.data.activityFeed,
      auditLogs: store.data.auditLogs,
      siteConfig: store.data.siteConfig,
      onlineUids: Array.from(userSockets.keys()),
      callMetrics,
    });
  });

  // Admin Group Creation, Full Live Access & Message Moderation
  app.post('/api/admin/conversations', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
    const actor = req.currentUser!;
    const body = req.body || {};
    const title = typeof body.title === 'string' && body.title.trim() ? body.title.trim().slice(0, 60) : '';
    if (!title) {
      res.status(400).json({ error: 'Group title is required.' });
      return;
    }
    const now = Date.now();
    const convId = `grp_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;
    const inviteCode = crypto.randomBytes(4).toString('hex').toUpperCase();
    const members: Record<string, ConversationMember> = {
      [actor.uid]: {
        uid: actor.uid,
        displayName: actor.displayName,
        privateNumber: actor.privateNumber,
        photoURL: actor.photoURL || '',
        role: 'owner',
        joinedAt: now,
      },
    };
    const memberUids = Array.isArray(body.memberUids)
      ? body.memberUids.filter((id: unknown): id is string => typeof id === 'string')
      : [];
    for (const uid of memberUids) {
      if (uid === actor.uid) continue;
      const u = store.data.users[uid];
      if (!u) continue;
      members[uid] = {
        uid: u.uid,
        displayName: u.displayName,
        privateNumber: u.privateNumber,
        photoURL: u.photoURL || '',
        role: 'member',
        joinedAt: now,
      };
    }
    const conv: StoredConversation = {
      id: convId,
      type: 'group',
      title,
      description: typeof body.description === 'string' ? body.description.trim().slice(0, 240) : '',
      photoURL: typeof body.photoURL === 'string' ? body.photoURL.slice(0, 500) : '',
      createdBy: actor.uid,
      inviteCode,
      members,
      memberCount: Object.keys(members).length,
      onlyAdminsPost: Boolean(body.onlyAdminsPost),
      onlyAdminsEditInfo: body.onlyAdminsEditInfo !== false,
      allowMemberInvites: body.allowMemberInvites !== false,
      approveNewMembers: Boolean(body.approveNewMembers),
      allowMediaSharing: body.allowMediaSharing !== false,
      allowPollsAndEvents: body.allowPollsAndEvents !== false,
      topicsEnabled: Boolean(body.topicsEnabled),
      slowModeSec: typeof body.slowModeSec === 'number' ? Math.max(0, Math.min(900, Math.floor(body.slowModeSec))) : 0,
      disappearingSec: typeof body.disappearingSec === 'number' ? Math.max(0, Math.floor(body.disappearingSec)) : 0,
      status: 'active',
      lastMessageText: `Group created by ${actor.displayName}`,
      lastMessageSenderId: actor.uid,
      lastMessageAt: now,
      createdAt: now,
      updatedAt: now,
    };
    store.data.conversations[convId] = conv;
    store.data.groupInvites[inviteCode] = {
      inviteCode,
      convId,
      title: conv.title || 'Group',
      description: conv.description,
      createdBy: actor.uid,
      active: true,
      createdAt: now,
    };
    store.data.messages[convId] = [
      {
        id: crypto.randomUUID(),
        convId,
        senderId: actor.uid,
        senderName: actor.displayName,
        type: 'system',
        text: `${actor.displayName} created group "${title}"`,
        deliveryStatus: 'read',
        createdAt: now,
      },
    ];
    addAuditLog(actor, 'ADMIN_CREATE_GROUP', 'conversation', convId, `Created group "${title}" (${conv.memberCount} members)`);
    store.saveImmediate();
    for (const uid of Object.keys(members)) {
      sendToUser(uid, { event: 'chats:refresh', convId });
    }
    res.status(201).json({ conversation: conv });
  });

  app.post('/api/admin/conversations/:convId/join', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
    const actor = req.currentUser!;
    const conv = store.data.conversations[req.params.convId];
    if (!conv) {
      res.status(404).json({ error: 'Conversation not found.' });
      return;
    }
    const now = Date.now();
    if (!conv.members[actor.uid]) {
      conv.members[actor.uid] = {
        uid: actor.uid,
        displayName: actor.displayName,
        privateNumber: actor.privateNumber,
        photoURL: actor.photoURL || '',
        role: 'admin',
        joinedAt: now,
      };
      conv.pendingMemberUids = (conv.pendingMemberUids || []).filter((id) => id !== actor.uid);
      conv.memberCount = Object.keys(conv.members).length;
      conv.updatedAt = now;
      addAuditLog(actor, 'ADMIN_ENTER_GROUP', 'conversation', conv.id, `Admin entered "${conv.title || conv.id}"`);
      store.saveImmediate();
      for (const uid of Object.keys(conv.members)) {
        sendToUser(uid, { event: 'chats:refresh', convId: conv.id });
        sendToUser(uid, { event: 'chat:sync', convId: conv.id, action: 'group-updated' });
      }
    }
    res.json({ convId: conv.id, conversation: conv });
  });

  app.post('/api/admin/conversations/:convId/clear', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
    const actor = req.currentUser!;
    const conv = store.data.conversations[req.params.convId];
    if (!conv) {
      res.status(404).json({ error: 'Conversation not found.' });
      return;
    }
    store.data.messages[conv.id] = [];
    conv.lastMessageText = '';
    conv.lastMessageSenderId = '';
    conv.pinnedMessageId = undefined;
    conv.pinnedMessagePreview = undefined;
    conv.updatedAt = Date.now();
    addAuditLog(actor, 'ADMIN_CLEAR_CONVERSATION', 'conversation', conv.id, `Cleared messages in "${conv.title || conv.id}"`);
    store.saveImmediate();
    for (const uid of Object.keys(conv.members || {})) {
      sendToUser(uid, { event: 'chat:cleared', convId: conv.id });
      sendToUser(uid, { event: 'chat:sync', convId: conv.id, action: 'reload' });
      sendToUser(uid, { event: 'chats:refresh', convId: conv.id });
    }
    res.json({ ok: true });
  });

  // Founder God-Mode: Read / Post / Edit / Delete messages in ANY conversation
  app.get('/api/admin/conversations/:convId/messages', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
    const conv = store.data.conversations[req.params.convId];
    if (!conv) {
      res.status(404).json({ error: 'Conversation not found.' });
      return;
    }
    const messages = store.data.messages[conv.id] || [];
    const members = Object.values(conv.members || {}).map((m) => {
      const u = store.data.users[m.uid];
      return u
        ? {
            ...m,
            displayName: u.displayName,
            privateNumber: u.privateNumber,
            photoURL: u.photoURL || '',
            verified: Boolean(u.verified),
          }
        : m;
    });
    const pendingMembers = (conv.pendingMemberUids || [])
      .map((uid) => store.data.users[uid])
      .filter((u): u is StoredUser => Boolean(u))
      .map((u) => ({
        uid: u.uid,
        displayName: u.displayName,
        privateNumber: u.privateNumber,
        photoURL: u.photoURL || '',
        verified: Boolean(u.verified),
      }));
    res.json({ conversation: conv, members, pendingMembers, messages });
  });

  app.post('/api/admin/conversations/:convId/messages', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
    const actor = req.currentUser!;
    const conv = store.data.conversations[req.params.convId];
    if (!conv) {
      res.status(404).json({ error: 'Conversation not found.' });
      return;
    }
    const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
    const msgType = req.body?.type === 'system' ? 'system' : 'text';
    if (!text) {
      res.status(400).json({ error: 'Message text is required.' });
      return;
    }
    const now = Date.now();
    const msg: ChatMessage = {
      id: crypto.randomUUID(),
      convId: conv.id,
      senderId: actor.uid,
      senderName: msgType === 'system' ? store.data.siteConfig.appName : `${actor.displayName} (Founder)`,
      type: msgType,
      text,
      deliveryStatus: 'delivered',
      createdAt: now,
      updatedAt: now,
    };
    if (!store.data.messages[conv.id]) store.data.messages[conv.id] = [];
    store.data.messages[conv.id].push(msg);
    conv.lastMessageText = text.slice(0, 90);
    conv.lastMessageSenderId = actor.uid;
    conv.lastMessageAt = now;
    conv.updatedAt = now;
    addAuditLog(actor, 'FOUNDER_MESSAGE_INJECT', 'conversation', conv.id, text.slice(0, 80));
    store.saveImmediate();
    for (const uid of Object.keys(conv.members || {})) {
      sendToUser(uid, { event: 'chat:message', convId: conv.id, message: msg, senderId: actor.uid });
    }
    res.status(201).json({ message: msg });
  });

  app.patch(
    '/api/admin/conversations/:convId/messages/:msgId',
    requireAdmin,
    (req: AuthenticatedRequest, res: Response) => {
      const actor = req.currentUser!;
      const conv = store.data.conversations[req.params.convId];
      if (!conv) {
        res.status(404).json({ error: 'Conversation not found.' });
        return;
      }
      const list = store.data.messages[conv.id] || [];
      const msg = list.find((m) => m.id === req.params.msgId);
      if (!msg) {
        res.status(404).json({ error: 'Message not found.' });
        return;
      }
      const body = req.body || {};
      const now = Date.now();
      if (typeof body.text === 'string') {
        msg.text = body.text.trim().slice(0, 2000) || undefined;
        msg.e2ee = false;
        msg.ciphertext = undefined;
        msg.iv = undefined;
        msg.editedAt = now;
      }
      if (typeof body.title === 'string') {
        msg.title = body.title.trim().slice(0, 140) || undefined;
        msg.editedAt = now;
      }
      if (typeof body.ctaLabel === 'string') {
        msg.ctaLabel = body.ctaLabel.trim().slice(0, 48) || undefined;
      }
      if (typeof body.ctaUrl === 'string') {
        const cleanUrl = body.ctaUrl.trim().slice(0, 400);
        msg.ctaUrl = /^(https?:\/\/|\/|#)/i.test(cleanUrl) ? cleanUrl : undefined;
      }
      if (typeof body.mediaUrl === 'string') {
        msg.mediaUrl = body.mediaUrl.trim().slice(0, 600) || undefined;
        if (!msg.mediaUrl && msg.type !== 'text') msg.type = 'text';
      }
      if (body.mediaType === 'image' || body.mediaType === 'video') {
        msg.type = msg.mediaUrl ? body.mediaType : 'text';
      }
      msg.updatedAt = now;
      const last = list[list.length - 1];
      if (last && last.id === msg.id) {
        conv.lastMessageText = (msg.title || msg.text || msg.mediaName || `[${msg.type}]`).slice(0, 90);
        conv.updatedAt = now;
      }
      addAuditLog(actor, 'FOUNDER_EDIT_MESSAGE', 'message', msg.id, `Edited in ${conv.id}`);
      store.saveImmediate();
      for (const uid of Object.keys(conv.members || {})) {
        sendToUser(uid, { event: 'chat:sync', convId: conv.id, action: 'edit', message: msg });
        sendToUser(uid, { event: 'chats:refresh', convId: conv.id });
      }
      res.json({ ok: true, message: msg });
    },
  );

  app.delete(
    '/api/admin/conversations/:convId/messages/:msgId',
    requireAdmin,
    (req: AuthenticatedRequest, res: Response) => {
      const actor = req.currentUser!;
      const conv = store.data.conversations[req.params.convId];
      if (!conv) {
        res.status(404).json({ error: 'Conversation not found.' });
        return;
      }
      const list = store.data.messages[conv.id] || [];
      const idx = list.findIndex((m) => m.id === req.params.msgId);
      if (idx < 0) {
        res.status(404).json({ error: 'Message not found.' });
        return;
      }
      const [removed] = list.splice(idx, 1);
      if (removed?.officialDropId) {
        const drop = (store.data.officialBroadcastHistory || []).find((d) => d.id === removed.officialDropId);
        if (drop) drop.deleted = true;
      }
      const lastRemaining = list[list.length - 1];
      conv.lastMessageText = lastRemaining
        ? lastRemaining.deletedForAll
          ? 'This message was deleted'
          : (lastRemaining.text || lastRemaining.mediaName || `[${lastRemaining.type}]`).slice(0, 90)
        : '';
      conv.lastMessageAt = lastRemaining?.createdAt || conv.createdAt;
      conv.updatedAt = Date.now();
      addAuditLog(actor, 'FOUNDER_DELETE_MESSAGE', 'message', req.params.msgId, `Conversation ${conv.id}`);
      store.saveImmediate();
      for (const uid of Object.keys(conv.members || {})) {
        sendToUser(uid, { event: 'chat:sync', convId: conv.id, action: 'reload' });
        sendToUser(uid, { event: 'chats:refresh', convId: conv.id });
      }
      res.json({ ok: true });
    },
  );

  // Founder God-Mode: Inspect everything about ANY user + enter/impersonate any user account
  app.get('/api/admin/users/:uid/inspect', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
    const target = store.data.users[req.params.uid];
    if (!target) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    const uid = target.uid;
    const contacts = store.data.contacts[uid] || [];
    const blocked = store.data.blocked[uid] || [];
    const starred = store.data.starred[uid] || [];
    const chats = buildUserChatPointers(uid);
    const calls = Object.values(store.data.calls)
      .filter((c) => c.participantIds.includes(uid))
      .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    const statuses = Object.values(store.data.statuses).filter((s) => s.uid === uid);
    const stickers = Object.values(store.data.stickers).filter((s) => s.creatorUid === uid);
    res.json({
      user: { ...store.sanitizeUser(target), isOnline: userSockets.has(uid) },
      contacts,
      blocked,
      starred,
      chats,
      calls,
      statuses,
      stickers,
    });
  });

  app.post('/api/admin/impersonate/:uid', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
    const actor = req.currentUser!;
    const target = store.data.users[req.params.uid];
    if (!target) {
      res.status(404).json({ error: 'Target account not found.' });
      return;
    }
    addAuditLog(actor, 'FOUNDER_ENTER_ACCOUNT', 'user', target.uid, `Entered account ${target.displayName}`);
    store.saveImmediate();
    const token = signSessionToken(target.uid, target.role);
    setSessionCookie(req, res, token);
    res.json({
      token,
      user: store.sanitizeUser(target),
      siteConfig: store.data.siteConfig,
    });
  });

  app.delete('/api/admin/statuses/:id', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
    const actor = req.currentUser!;
    if (!store.data.statuses[req.params.id]) {
      res.status(404).json({ error: 'Status not found.' });
      return;
    }
    delete store.data.statuses[req.params.id];
    addAuditLog(actor, 'FOUNDER_DELETE_STATUS', 'status', req.params.id);
    store.saveImmediate();
    broadcastAll({ event: 'status:new' });
    res.json({ ok: true });
  });

  app.delete('/api/admin/calls/:id', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
    const actor = req.currentUser!;
    delete store.data.calls[req.params.id];
    addAuditLog(actor, 'FOUNDER_DELETE_CALL', 'call', req.params.id);
    store.saveImmediate();
    res.json({ ok: true });
  });

  app.post('/api/admin/users', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
    const actor = req.currentUser!;
    const body = req.body || {};
    const displayName = typeof body.displayName === 'string' ? body.displayName.trim() : '';
    const password = typeof body.password === 'string' ? body.password : '';
    if (displayName.length < 2) {
      res.status(400).json({ error: 'Display name (min 2 chars) is required.' });
      return;
    }
    if (password.length > 0 && password.length < 6) {
      res.status(400).json({ error: 'If setting a password, it must be at least 6 characters.' });
      return;
    }

    let privateNumber = typeof body.privateNumber === 'string' ? normalizeDigits(body.privateNumber) : '';
    if (privateNumber) {
      if (privateNumber.length !== 10) {
        res.status(400).json({ error: 'Private Number must be exactly 10 digits.' });
        return;
      }
      if (Object.values(store.data.users).some((u) => u.privateNumber === privateNumber)) {
        res.status(409).json({ error: 'That 10-digit Private Number is already assigned.' });
        return;
      }
    } else {
      privateNumber = store.generateUniquePrivateNumber();
    }

    const uid = `u_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
    const username =
      typeof body.username === 'string' && body.username.trim()
        ? body.username.trim().toLowerCase().replace(/[^a-z0-9_]/g, '')
        : generateUniqueUsername(displayName);
    const { salt, hash } = password.length >= 6 ? hashPasswordScrypt(password) : { salt: '', hash: '' };
    const now = Date.now();

    const newUser: StoredUser = {
      uid,
      displayName,
      username,
      usernameLower: username.toLowerCase(),
      privateNumber,
      email: typeof body.email === 'string' ? body.email.trim().toLowerCase() : undefined,
      bio: typeof body.bio === 'string' ? body.bio.slice(0, 240) : '',
      department: typeof body.department === 'string' ? body.department.trim().slice(0, 80) : '',
      jobTitle: typeof body.jobTitle === 'string' ? body.jobTitle.trim().slice(0, 80) : '',
      photoURL: typeof body.photoURL === 'string' ? body.photoURL.slice(0, 500) : '',
      isOnline: false,
      lastSeen: now,
      verified: Boolean(body.verified),
      canMessageOfficial:
        typeof body.canMessageOfficial === 'boolean' ? body.canMessageOfficial : undefined,
      role: body.role === 'admin' || body.role === 'founder' ? body.role : 'user',
      accountStatus:
        body.accountStatus === 'suspended' || body.accountStatus === 'banned' || body.accountStatus === 'deactivated'
          ? body.accountStatus
          : 'active',
      privacy: { ...DEFAULT_PRIVACY },
      notificationsEnabled: true,
      sessions: [],
      passwordHash: hash,
      passwordSalt: salt,
      createdAt: now,
      updatedAt: now,
    };

    store.data.users[uid] = newUser;
    seedOfficialDropsForUser(newUser);
    addAuditLog(actor, 'ADMIN_CREATE_USER', 'user', uid, `Created ${displayName} (${privateNumber})`);
    store.saveImmediate();
    res.status(201).json({ user: store.sanitizeUser(newUser) });
  });

  app.patch('/api/admin/users/:uid', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
    const actor = req.currentUser!;
    const target = store.data.users[req.params.uid];
    if (!target) {
      res.status(404).json({ error: 'Account not found.' });
      return;
    }
    const body = req.body || {};

    if (typeof body.displayName === 'string' && body.displayName.trim().length >= 2) {
      target.displayName = body.displayName.trim().slice(0, 48);
    }
    if (typeof body.username === 'string' && body.username.trim().length >= 2) {
      const cleanUser = body.username.trim().toLowerCase().replace(/[^a-z0-9_]/g, '');
      const dup = Object.values(store.data.users).find((u) => u.uid !== target.uid && u.usernameLower === cleanUser);
      if (dup) {
        res.status(409).json({ error: 'Username already belongs to another account.' });
        return;
      }
      target.username = cleanUser;
      target.usernameLower = cleanUser;
    }
    if (typeof body.privateNumber === 'string' && body.privateNumber.trim()) {
      const digits = normalizeDigits(body.privateNumber);
      if (digits.length !== 10) {
        res.status(400).json({ error: 'Private Number must be exactly 10 digits.' });
        return;
      }
      const dup = Object.values(store.data.users).find((u) => u.uid !== target.uid && u.privateNumber === digits);
      if (dup) {
        res.status(409).json({ error: 'That 10-digit Private Number is already in use.' });
        return;
      }
      target.privateNumber = digits;
    }
    if (typeof body.email === 'string') {
      target.email = body.email.trim().toLowerCase() || undefined;
    }
    if (typeof body.bio === 'string') target.bio = body.bio.slice(0, 240);
    if (typeof body.department === 'string') target.department = body.department.trim().slice(0, 80);
    if (typeof body.jobTitle === 'string') target.jobTitle = body.jobTitle.trim().slice(0, 80);
    if (typeof body.photoURL === 'string') target.photoURL = body.photoURL.slice(0, 500);
    if (typeof body.customCallVideoUrl === 'string') {
      const vUrl = body.customCallVideoUrl.trim().slice(0, 600);
      if (!vUrl || /^(https?:\/\/|\/uploads\/|\/api\/media\/|data:video\/)/i.test(vUrl)) {
        target.customCallVideoUrl = vUrl;
      }
    }
    if (typeof body.useCustomCallVideo === 'boolean') target.useCustomCallVideo = body.useCustomCallVideo;
    if (typeof body.suspensionReason === 'string') target.suspensionReason = body.suspensionReason.trim().slice(0, 300);
    if (typeof body.verified === 'boolean') target.verified = body.verified;
    if (body.canMessageOfficial === null) {
      delete target.canMessageOfficial;
    } else if (typeof body.canMessageOfficial === 'boolean') {
      target.canMessageOfficial = body.canMessageOfficial;
    }
    if (body.role === 'user' || body.role === 'admin' || body.role === 'founder') {
      target.role = body.role;
    }
    if (
      body.accountStatus === 'active' ||
      body.accountStatus === 'suspended' ||
      body.accountStatus === 'banned' ||
      body.accountStatus === 'deactivated'
    ) {
      target.accountStatus = body.accountStatus;
    }
    if (body.clearPassword === true && target.role === 'user') {
      target.passwordSalt = '';
      target.passwordHash = '';
    } else if (typeof body.newPassword === 'string' && body.newPassword.length >= 6) {
      const { salt, hash } = hashPasswordScrypt(body.newPassword);
      target.passwordSalt = salt;
      target.passwordHash = hash;
    }

    target.updatedAt = Date.now();
    addAuditLog(actor, 'ADMIN_EDIT_USER', 'user', target.uid, `Updated profile/number/permissions for ${target.displayName}`);
    store.saveImmediate();

    const sanitized = store.sanitizeUser(target);
    broadcastAll({ event: 'user:updated', user: sanitized });
    if (target.accountStatus === 'banned' || target.accountStatus === 'suspended') {
      const sockets = userSockets.get(target.uid);
      if (sockets) {
        for (const s of sockets) {
          s.ws.close(4003, `Account ${target.accountStatus}`);
        }
      }
    }
    res.json({ user: sanitized });
  });

  app.delete('/api/admin/users/:uid', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
    const actor = req.currentUser!;
    const targetUid = req.params.uid;
    if (targetUid === actor.uid) {
      res.status(400).json({ error: 'Use Account Settings to delete your own active admin account.' });
      return;
    }
    if (targetUid === OFFICIAL_MEETYOU_UID) {
      res.status(400).json({ error: 'The dedicated official MEET YOU system account is protected and cannot be deleted.' });
      return;
    }
    const target = store.data.users[targetUid];
    if (!target) {
      res.status(404).json({ error: 'Account not found.' });
      return;
    }
    const label = `${target.displayName} (${target.privateNumber})`;
    removeUserEverywhere(targetUid);
    addAuditLog(actor, 'ADMIN_DELETE_USER', 'user', targetUid, `Deleted ${label}`);
    store.saveImmediate();
    broadcastAll({ event: 'user:deleted', uid: targetUid });
    res.json({ ok: true });
  });

  app.post('/api/admin/users/delete-all', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
    const actor = req.currentUser!;
    let removed = 0;
    for (const uid of Object.keys(store.data.users)) {
      if (uid === actor.uid || uid === OFFICIAL_MEETYOU_UID) continue;
      removeUserEverywhere(uid);
      removed++;
    }
    addAuditLog(actor, 'ADMIN_WIPE_ACCOUNTS', 'system', 'users', `Deleted ${removed} accounts`);
    store.saveImmediate();
    res.json({ ok: true, removed });
  });

  // --- Dedicated Admin-Only Official MEET YOU Account ---
  app.get('/api/admin/official-account', requireAdmin, (_req: AuthenticatedRequest, res: Response) => {
    const official = ensureOfficialAccount();
    const activeRecipientCount = Object.values(store.data.users).filter(
      (u) => u.uid !== OFFICIAL_MEETYOU_UID && u.accountStatus === 'active',
    ).length;
    let totalDirectChats = 0;
    const recentDispatches: Array<{
      id: string;
      convId: string;
      text: string;
      recipientName: string;
      createdAt?: number | null;
    }> = [];

    for (const conv of Object.values(store.data.conversations)) {
      if (conv.status !== 'active' || conv.type !== 'direct' || !conv.members?.[OFFICIAL_MEETYOU_UID]) continue;
      totalDirectChats++;
      const otherUid = Object.keys(conv.members).find((id) => id !== OFFICIAL_MEETYOU_UID);
      const otherName = (otherUid && store.data.users[otherUid]?.displayName) || 'Member';
      const msgs = store.data.messages[conv.id] || [];
      for (let i = msgs.length - 1; i >= Math.max(0, msgs.length - 2); i--) {
        const m = msgs[i];
        if (m.senderId === OFFICIAL_MEETYOU_UID && !m.deletedForAll) {
          recentDispatches.push({
            id: m.id,
            convId: conv.id,
            text: m.text || m.mediaName || `[${m.type}]`,
            recipientName: otherName,
            createdAt: m.createdAt,
          });
        }
      }
    }
    recentDispatches.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));

    res.json({
      account: store.sanitizeUser(official),
      totalDirectChats,
      activeRecipientCount,
      allowOfficialUserMessages: store.data.siteConfig.allowOfficialUserMessages !== false,
      broadcastDrops: (store.data.officialBroadcastHistory || []).filter((d) => !d.deleted).slice().reverse(),
      recentDispatches: recentDispatches.slice(0, 15),
    });
  });

  app.post('/api/admin/official-account/enter', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
    const actor = req.currentUser!;
    const official = ensureOfficialAccount();
    const now = Date.now();
    official.isOnline = true;
    official.lastSeen = now;
    official.updatedAt = now;
    addAuditLog(actor, 'ADMIN_ENTER_OFFICIAL_ACCOUNT', 'user', official.uid, `Entered official ${official.displayName} account`);
    store.saveImmediate();
    const token = signSessionToken(official.uid, 'user');
    setSessionCookie(req, res, token);
    res.json({
      token,
      user: store.sanitizeUser(official),
      siteConfig: store.data.siteConfig,
    });
  });

  app.post('/api/admin/official-account/message-all', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
    const actor = req.currentUser!;
    const official = ensureOfficialAccount();
    ensureOfficialBroadcastHistory();
    const body = req.body || {};
    const cleanTitle = typeof body.title === 'string' ? body.title.trim().slice(0, 140) : '';
    const cleanText = typeof body.text === 'string' ? body.text.trim().slice(0, 2000) : '';
    const mediaUrl = typeof body.mediaUrl === 'string' ? body.mediaUrl.trim().slice(0, 600) : '';
    const mediaType = body.mediaType === 'video' ? 'video' : body.mediaType === 'image' ? 'image' : undefined;
    const ctaLabel = typeof body.ctaLabel === 'string' ? body.ctaLabel.trim().slice(0, 48) : '';
    const rawCtaUrl = typeof body.ctaUrl === 'string' ? body.ctaUrl.trim().slice(0, 400) : '';
    const ctaUrl = /^(https?:\/\/|\/|#)/i.test(rawCtaUrl) ? rawCtaUrl : '';

    if (!cleanTitle && !cleanText && !mediaUrl) {
      res.status(400).json({ error: 'Enter an official message, card title, or attach media to send to all users.' });
      return;
    }

    const recipients = Object.values(store.data.users).filter(
      (u) => u.uid !== OFFICIAL_MEETYOU_UID && u.accountStatus === 'active',
    );
    const now = Date.now();
    const dropId = `drop_${crypto.randomUUID().slice(0, 12)}`;
    store.data.officialBroadcastHistory!.push({
      id: dropId,
      title: cleanTitle || undefined,
      text: cleanText || undefined,
      mediaUrl: mediaUrl || undefined,
      mediaType,
      ctaLabel: ctaLabel || undefined,
      ctaUrl: ctaUrl || undefined,
      createdAt: now,
      deleted: false,
    });
    const previewSnippet = (cleanTitle || cleanText || (mediaType === 'video' ? 'Official Video' : 'Official Photo')).slice(0, 90);
    let deliveredCount = 0;

    for (const user of recipients) {
      let conv = Object.values(store.data.conversations).find(
        (c) => c.type === 'direct' && c.status === 'active' && Boolean(c.members?.[OFFICIAL_MEETYOU_UID]) && Boolean(c.members?.[user.uid]),
      );
      if (!conv) {
        const convId = [OFFICIAL_MEETYOU_UID, user.uid].sort().join('__');
        const members: Record<string, ConversationMember> = {
          [OFFICIAL_MEETYOU_UID]: {
            uid: OFFICIAL_MEETYOU_UID,
            role: 'member',
            displayName: official.displayName,
            privateNumber: official.privateNumber,
            photoURL: official.photoURL || '',
            joinedAt: now,
          },
          [user.uid]: {
            uid: user.uid,
            role: 'member',
            displayName: user.displayName,
            privateNumber: user.privateNumber,
            photoURL: user.photoURL || '',
            joinedAt: now,
          },
        };
        conv = {
          id: convId,
          type: 'direct',
          members,
          memberCount: 2,
          status: 'active',
          createdBy: OFFICIAL_MEETYOU_UID,
          lastMessageText: previewSnippet,
          lastMessageSenderId: OFFICIAL_MEETYOU_UID,
          lastMessageAt: now,
          createdAt: now,
          updatedAt: now,
        };
        store.data.conversations[convId] = conv;
        store.data.messages[convId] = [];
      }

      const msg: ChatMessage = {
        id: crypto.randomUUID(),
        convId: conv.id,
        senderId: OFFICIAL_MEETYOU_UID,
        senderName: official.displayName,
        senderNumber: official.privateNumber,
        senderVerified: true,
        type: mediaUrl && mediaType ? mediaType : 'text',
        title: cleanTitle || undefined,
        text: cleanText || undefined,
        mediaUrl: mediaUrl || undefined,
        ctaLabel: ctaLabel || undefined,
        ctaUrl: ctaUrl || undefined,
        officialDropId: dropId,
        deliveryStatus: userSockets.has(user.uid) ? 'delivered' : 'sent',
        createdAt: now,
        updatedAt: now,
      };
      if (!store.data.messages[conv.id]) store.data.messages[conv.id] = [];
      store.data.messages[conv.id].push(msg);

      conv.lastMessageText = previewSnippet;
      conv.lastMessageSenderId = OFFICIAL_MEETYOU_UID;
      conv.lastMessageAt = now;
      conv.updatedAt = now;

      const userPrefKey = `${user.uid}__${conv.id}`;
      const existingPref = store.data.chatPrefs[userPrefKey] || {
        pinned: false,
        archived: false,
        muted: false,
        unreadCount: 0,
      };
      store.data.chatPrefs[userPrefKey] = {
        ...existingPref,
        archived: false,
        unreadCount: (existingPref.unreadCount || 0) + 1,
      };
      const offPrefKey = `${OFFICIAL_MEETYOU_UID}__${conv.id}`;
      if (!store.data.chatPrefs[offPrefKey]) {
        store.data.chatPrefs[offPrefKey] = { pinned: false, archived: false, muted: false, unreadCount: 0 };
      }

      pushUserNotification(user.uid, {
        senderId: OFFICIAL_MEETYOU_UID,
        type: 'announcement',
        title: `${official.displayName} (Official)`,
        body: previewSnippet,
        refId: conv.id,
      });

      sendToUser(user.uid, {
        event: 'chat:message',
        convId: conv.id,
        message: msg,
        senderId: OFFICIAL_MEETYOU_UID,
      });
      sendToUser(user.uid, { event: 'chats:refresh', convId: conv.id });
      deliveredCount++;
    }

    addAuditLog(
      actor,
      'OFFICIAL_MESSAGE_ALL',
      'official_account',
      OFFICIAL_MEETYOU_UID,
      `Sent official DM (${dropId}) to ${deliveredCount} user(s): ${previewSnippet}`,
    );
    store.saveImmediate();
    res.json({
      ok: true,
      deliveredCount,
      totalUsers: recipients.length,
      messageText: previewSnippet,
      dropId,
    });
  });

  app.patch('/api/admin/official-account/drops/:dropId', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
    const actor = req.currentUser!;
    ensureOfficialBroadcastHistory();
    const dropId = req.params.dropId;
    const drop = (store.data.officialBroadcastHistory || []).find((d) => d.id === dropId && !d.deleted);
    if (!drop) {
      res.status(404).json({ error: 'Official drop not found.' });
      return;
    }
    const body = req.body || {};
    const prevCreatedAt = drop.createdAt;
    const prevText = drop.text || '';
    const nextTitle = typeof body.title === 'string' ? body.title.trim().slice(0, 140) : drop.title || '';
    const nextText = typeof body.text === 'string' ? body.text.trim().slice(0, 2000) : drop.text || '';
    const nextMediaUrl = typeof body.mediaUrl === 'string' ? body.mediaUrl.trim().slice(0, 600) : drop.mediaUrl || '';
    const nextMediaType =
      !nextMediaUrl
        ? undefined
        : body.mediaType === 'video'
          ? 'video'
          : body.mediaType === 'image'
            ? 'image'
            : drop.mediaType;
    const nextCtaLabel = typeof body.ctaLabel === 'string' ? body.ctaLabel.trim().slice(0, 48) : drop.ctaLabel || '';
    const rawCtaUrl = typeof body.ctaUrl === 'string' ? body.ctaUrl.trim().slice(0, 400) : drop.ctaUrl || '';
    const nextCtaUrl = /^(https?:\/\/|\/|#)/i.test(rawCtaUrl) ? rawCtaUrl : '';

    if (!nextTitle && !nextText && !nextMediaUrl) {
      res.status(400).json({ error: 'Official drop must keep at least a headline, message text, or media.' });
      return;
    }

    drop.title = nextTitle || undefined;
    drop.text = nextText || undefined;
    drop.mediaUrl = nextMediaUrl || undefined;
    drop.mediaType = nextMediaType;
    drop.ctaLabel = nextCtaLabel || undefined;
    drop.ctaUrl = nextCtaUrl || undefined;

    const now = Date.now();
    const previewSnippet = (
      drop.title ||
      drop.text ||
      (drop.mediaType === 'video' ? 'Official Video' : 'Official Photo')
    ).slice(0, 90);

    let updatedMessages = 0;
    for (const conv of Object.values(store.data.conversations)) {
      if (conv.type !== 'direct' || !conv.members?.[OFFICIAL_MEETYOU_UID]) continue;
      const list = store.data.messages[conv.id];
      if (!Array.isArray(list)) continue;
      let touched = false;
      for (const m of list) {
        const matches =
          m.officialDropId === dropId ||
          (!m.officialDropId &&
            m.senderId === OFFICIAL_MEETYOU_UID &&
            m.createdAt === prevCreatedAt &&
            (m.text || '') === prevText);
        if (!matches) continue;
        m.officialDropId = dropId;
        m.title = drop.title;
        m.text = drop.text;
        m.mediaUrl = drop.mediaUrl;
        m.type = drop.mediaUrl && drop.mediaType ? drop.mediaType : 'text';
        m.ctaLabel = drop.ctaLabel;
        m.ctaUrl = drop.ctaUrl;
        m.editedAt = now;
        m.updatedAt = now;
        updatedMessages++;
        touched = true;
      }
      if (touched) {
        const last = list[list.length - 1];
        if (last && last.officialDropId === dropId) {
          conv.lastMessageText = previewSnippet;
          conv.updatedAt = now;
        }
        for (const uid of Object.keys(conv.members)) {
          sendToUser(uid, { event: 'chat:sync', convId: conv.id, action: 'reload' });
          sendToUser(uid, { event: 'chats:refresh', convId: conv.id });
        }
      }
    }

    addAuditLog(
      actor,
      'OFFICIAL_EDIT_DROP',
      'official_account',
      dropId,
      `Edited official drop everywhere (${updatedMessages} copy/copies updated)`,
    );
    store.saveImmediate();
    res.json({ ok: true, drop, updatedMessages });
  });

  app.delete('/api/admin/official-account/drops/:dropId', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
    const actor = req.currentUser!;
    ensureOfficialBroadcastHistory();
    const dropId = req.params.dropId;
    const drop = (store.data.officialBroadcastHistory || []).find((d) => d.id === dropId);
    if (!drop) {
      res.status(404).json({ error: 'Official drop not found.' });
      return;
    }
    drop.deleted = true;

    let removedMessages = 0;
    for (const conv of Object.values(store.data.conversations)) {
      if (conv.type !== 'direct' || !conv.members?.[OFFICIAL_MEETYOU_UID]) continue;
      const list = store.data.messages[conv.id];
      if (!Array.isArray(list) || list.length === 0) continue;
      const before = list.length;
      const filtered = list.filter((m) => {
        if (m.officialDropId === dropId) return false;
        if (
          !m.officialDropId &&
          m.senderId === OFFICIAL_MEETYOU_UID &&
          m.createdAt === drop.createdAt &&
          (m.text || '') === (drop.text || '')
        ) {
          return false;
        }
        return true;
      });
      if (filtered.length !== before) {
        removedMessages += before - filtered.length;
        store.data.messages[conv.id] = filtered;
        const lastRemaining = filtered[filtered.length - 1];
        conv.lastMessageText = lastRemaining
          ? lastRemaining.deletedForAll
            ? 'This message was deleted'
            : (lastRemaining.text || lastRemaining.mediaName || `[${lastRemaining.type}]`).slice(0, 90)
          : '';
        conv.lastMessageAt = lastRemaining?.createdAt || conv.createdAt;
        conv.lastMessageSenderId = lastRemaining?.senderId || '';
        conv.updatedAt = Date.now();
        for (const uid of Object.keys(conv.members)) {
          sendToUser(uid, { event: 'chat:sync', convId: conv.id, action: 'reload' });
          sendToUser(uid, { event: 'chats:refresh', convId: conv.id });
        }
      }
    }

    addAuditLog(
      actor,
      'OFFICIAL_DELETE_DROP',
      'official_account',
      dropId,
      `Deleted official drop everywhere (${removedMessages} message copies removed)`,
    );
    store.saveImmediate();
    res.json({ ok: true, removedMessages });
  });

  app.patch('/api/admin/conversations/:convId', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
    const actor = req.currentUser!;
    const conv = store.data.conversations[req.params.convId];
    if (!conv) {
      res.status(404).json({ error: 'Conversation not found.' });
      return;
    }
    const body = req.body || {};
    const now = Date.now();
    if (typeof body.title === 'string' && body.title.trim()) conv.title = body.title.trim().slice(0, 60);
    if (typeof body.description === 'string') conv.description = body.description.trim().slice(0, 240);
    if (body.status === 'active' || body.status === 'removed') conv.status = body.status;
    if (typeof body.onlyAdminsPost === 'boolean') conv.onlyAdminsPost = body.onlyAdminsPost;
    if (typeof body.onlyAdminsEditInfo === 'boolean') conv.onlyAdminsEditInfo = body.onlyAdminsEditInfo;
    if (typeof body.allowMemberInvites === 'boolean') conv.allowMemberInvites = body.allowMemberInvites;
    if (typeof body.approveNewMembers === 'boolean') conv.approveNewMembers = body.approveNewMembers;
    if (typeof body.allowMediaSharing === 'boolean') conv.allowMediaSharing = body.allowMediaSharing;
    if (typeof body.allowPollsAndEvents === 'boolean') conv.allowPollsAndEvents = body.allowPollsAndEvents;
    if (typeof body.topicsEnabled === 'boolean') conv.topicsEnabled = body.topicsEnabled;
    if (typeof body.slowModeSec === 'number' && Number.isFinite(body.slowModeSec)) {
      conv.slowModeSec = Math.max(0, Math.min(900, Math.floor(body.slowModeSec)));
    }
    if (typeof body.disappearingSec === 'number' && Number.isFinite(body.disappearingSec)) {
      conv.disappearingSec = Math.max(0, Math.min(90 * 24 * 3600, Math.floor(body.disappearingSec)));
    }
    if (typeof body.addMemberUid === 'string' && body.addMemberUid) {
      const target = store.data.users[body.addMemberUid];
      if (target) {
        conv.members[target.uid] = {
          uid: target.uid,
          displayName: target.displayName,
          privateNumber: target.privateNumber,
          photoURL: target.photoURL || '',
          role: 'member',
          joinedAt: now,
        };
        conv.pendingMemberUids = (conv.pendingMemberUids || []).filter((id) => id !== target.uid);
        conv.memberCount = Object.keys(conv.members).length;
      }
    }
    if (typeof body.removeMemberUid === 'string' && body.removeMemberUid) {
      delete conv.members[body.removeMemberUid];
      conv.mutedMemberUids = (conv.mutedMemberUids || []).filter((id) => id !== body.removeMemberUid);
      conv.memberCount = Object.keys(conv.members).length;
      sendToUser(body.removeMemberUid, { event: 'chats:refresh', convId: conv.id });
    }
    if ((body.memberRoleAction === 'admin' || body.memberRoleAction === 'member') && typeof body.targetUid === 'string') {
      const targetMem = conv.members[body.targetUid];
      if (targetMem && targetMem.role !== 'owner') {
        targetMem.role = body.memberRoleAction;
        targetMem.updatedAt = now;
      }
    }
    if ((body.memberMuteAction === 'mute' || body.memberMuteAction === 'unmute') && typeof body.targetUid === 'string') {
      const muted = new Set(conv.mutedMemberUids || []);
      if (body.memberMuteAction === 'mute') muted.add(body.targetUid);
      else muted.delete(body.targetUid);
      conv.mutedMemberUids = Array.from(muted);
    }
    if ((body.pendingAction === 'approve' || body.pendingAction === 'reject') && typeof body.targetUid === 'string') {
      const targetUid = body.targetUid;
      conv.pendingMemberUids = (conv.pendingMemberUids || []).filter((id) => id !== targetUid);
      if (body.pendingAction === 'approve') {
        const target = store.data.users[targetUid];
        if (target && !conv.members[targetUid]) {
          conv.members[targetUid] = {
            uid: target.uid,
            displayName: target.displayName,
            privateNumber: target.privateNumber,
            photoURL: target.photoURL || '',
            role: 'member',
            joinedAt: now,
          };
          conv.memberCount = Object.keys(conv.members).length;
        }
      }
      sendToUser(targetUid, { event: 'chats:refresh', convId: conv.id });
    }
    if (body.regenerateInvite) {
      if (conv.inviteCode && store.data.groupInvites[conv.inviteCode]) {
        store.data.groupInvites[conv.inviteCode].active = false;
      }
      const newCode = crypto.randomBytes(4).toString('hex').toUpperCase();
      conv.inviteCode = newCode;
      store.data.groupInvites[newCode] = {
        inviteCode: newCode,
        convId: conv.id,
        title: conv.title || 'Group',
        description: conv.description,
        createdBy: actor.uid,
        active: true,
        createdAt: now,
      };
    }
    conv.updatedAt = now;
    addAuditLog(actor, 'ADMIN_EDIT_CONVERSATION', 'conversation', conv.id, `Updated ${conv.title || conv.id}`);
    store.saveImmediate();
    for (const uid of Object.keys(conv.members || {})) {
      sendToUser(uid, { event: 'chat:sync', convId: conv.id, action: 'group-updated' });
      sendToUser(uid, { event: 'chats:refresh', convId: conv.id });
    }
    res.json({ conversation: conv });
  });

  app.delete('/api/admin/conversations/:convId', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
    const actor = req.currentUser!;
    const conv = store.data.conversations[req.params.convId];
    if (!conv) {
      res.status(404).json({ error: 'Conversation not found.' });
      return;
    }
    const memberIds = Object.keys(conv.members || {});
    delete store.data.conversations[conv.id];
    delete store.data.messages[conv.id];
    addAuditLog(actor, 'ADMIN_DELETE_CONVERSATION', 'conversation', conv.id, `Deleted ${conv.title || conv.id}`);
    store.saveImmediate();
    for (const uid of memberIds) {
      sendToUser(uid, { event: 'chats:refresh', convId: conv.id });
    }
    res.json({ ok: true });
  });

  app.patch('/api/admin/reports/:id', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
    const actor = req.currentUser!;
    const report = store.data.reports[req.params.id];
    if (!report) {
      res.status(404).json({ error: 'Report not found.' });
      return;
    }
    const body = req.body || {};
    if (body.status === 'open' || body.status === 'reviewing' || body.status === 'resolved' || body.status === 'dismissed') {
      report.status = body.status;
    }
    if (typeof body.resolutionNote === 'string') report.resolutionNote = body.resolutionNote.slice(0, 500);
    report.reviewedBy = actor.uid;
    report.updatedAt = Date.now();
    addAuditLog(actor, `REPORT_${report.status.toUpperCase()}`, 'report', report.id, report.reason);
    store.saveImmediate();
    res.json({ report });
  });

  app.put('/api/admin/site-config', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
    const actor = req.currentUser!;
    const body = req.body || {};
    if (body.resetToDefaults === true) {
      const resetCfg: SiteConfig = {
        ...DEFAULT_SITE_CONFIG,
        updatedBy: actor.uid,
        updatedAt: Date.now(),
      };
      store.data.siteConfig = resetCfg;
      addAuditLog(actor, 'ADMIN_RESET_SITE_CONFIG', 'siteConfig', 'global', 'Reset website configuration to defaults');
      store.saveImmediate();
      broadcastAll({ event: 'site:config', siteConfig: resetCfg });
      res.json({ siteConfig: resetCfg });
      return;
    }
    const current = store.data.siteConfig || DEFAULT_SITE_CONFIG;

    const nextBullets: [string, string, string] = Array.isArray(body.welcomeBullets) && body.welcomeBullets.length === 3
      ? [
          String(body.welcomeBullets[0] || current.welcomeBullets[0]).slice(0, 220),
          String(body.welcomeBullets[1] || current.welcomeBullets[1]).slice(0, 220),
          String(body.welcomeBullets[2] || current.welcomeBullets[2]).slice(0, 220),
        ]
      : current.welcomeBullets;

    const bodyNav = body.navLabels && typeof body.navLabels === 'object' ? body.navLabels : {};
    const currNav = current.navLabels || DEFAULT_SITE_CONFIG.navLabels!;
    const cleanLogoUrl =
      typeof body.logoUrl === 'string' ? body.logoUrl.trim().slice(0, 600) : current.logoUrl || '';

    const updated: SiteConfig = {
      appName: typeof body.appName === 'string' && body.appName.trim() ? body.appName.trim().slice(0, 40) : current.appName,
      tagline: typeof body.tagline === 'string' ? body.tagline.trim().slice(0, 60) : current.tagline,
      logoUrl: cleanLogoUrl,
      accentColor: typeof body.accentColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(body.accentColor) ? body.accentColor : current.accentColor,
      primarySkyColor: typeof body.primarySkyColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(body.primarySkyColor) ? body.primarySkyColor : current.primarySkyColor,
      navLabels: {
        updates: typeof bodyNav.updates === 'string' && bodyNav.updates.trim() ? bodyNav.updates.trim().slice(0, 20) : currNav.updates,
        calls: typeof bodyNav.calls === 'string' && bodyNav.calls.trim() ? bodyNav.calls.trim().slice(0, 20) : currNav.calls,
        chats: typeof bodyNav.chats === 'string' && bodyNav.chats.trim() ? bodyNav.chats.trim().slice(0, 20) : currNav.chats,
        settings: typeof bodyNav.settings === 'string' && bodyNav.settings.trim() ? bodyNav.settings.trim().slice(0, 20) : currNav.settings,
      },
      heroTitle: typeof body.heroTitle === 'string' ? body.heroTitle.slice(0, 160) : current.heroTitle,
      heroSubtitle: typeof body.heroSubtitle === 'string' ? body.heroSubtitle.slice(0, 280) : current.heroSubtitle,
      welcomeBullets: nextBullets,
      termsText: typeof body.termsText === 'string' ? body.termsText.slice(0, 12000) : current.termsText,
      privacyText: typeof body.privacyText === 'string' ? body.privacyText.slice(0, 12000) : current.privacyText,
      faqItems: Array.isArray(body.faqItems)
        ? body.faqItems
            .filter((item: unknown): item is { id?: string; question?: string; answer?: string } =>
              Boolean(item && typeof item === 'object'),
            )
            .map((item: { id?: string; question?: string; answer?: string }) => ({
              id: typeof item.id === 'string' && item.id.trim() ? item.id.trim().slice(0, 40) : crypto.randomUUID(),
              question: typeof item.question === 'string' ? item.question.trim().slice(0, 220) : '',
              answer: typeof item.answer === 'string' ? item.answer.trim().slice(0, 1200) : '',
            }))
            .filter((item: { question: string; answer: string }) => item.question.length > 0 && item.answer.length > 0)
            .slice(0, 40)
        : current.faqItems || DEFAULT_SITE_CONFIG.faqItems,
      customFeatures: Array.isArray(body.customFeatures)
        ? body.customFeatures
            .filter((item: unknown): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
            .map((item: Record<string, unknown>) => {
              const rawUrl = typeof item.ctaUrl === 'string' ? item.ctaUrl.trim().slice(0, 400) : '';
              const safeUrl = /^(https?:\/\/|\/)/i.test(rawUrl) ? rawUrl : '';
              const placement: 'chats_banner' | 'chat_welcome' | 'settings_card' | 'faq' =
                item.placement === 'chat_welcome' || item.placement === 'settings_card' || item.placement === 'faq'
                  ? item.placement
                  : 'chats_banner';
              return {
                id: typeof item.id === 'string' && item.id.trim() ? item.id.trim().slice(0, 40) : crypto.randomUUID(),
                title: typeof item.title === 'string' ? item.title.trim().slice(0, 100) : '',
                description: typeof item.description === 'string' ? item.description.trim().slice(0, 400) : '',
                badge: typeof item.badge === 'string' ? item.badge.trim().slice(0, 30) : '',
                ctaLabel: typeof item.ctaLabel === 'string' ? item.ctaLabel.trim().slice(0, 40) : '',
                ctaUrl: safeUrl,
                placement,
                enabled: item.enabled !== false,
              };
            })
            .filter((item: { title: string }) => item.title.length > 0)
            .slice(0, 24)
        : current.customFeatures || [],
      officialBannerLink:
        typeof body.officialBannerLink === 'string'
          ? (/^(https?:\/\/|\/|#)/i.test(body.officialBannerLink.trim())
              ? body.officialBannerLink.trim().slice(0, 300)
              : '')
          : current.officialBannerLink ?? DEFAULT_SITE_CONFIG.officialBannerLink,
      officialWelcomeTitle:
        typeof body.officialWelcomeTitle === 'string'
          ? body.officialWelcomeTitle.trim().slice(0, 160)
          : current.officialWelcomeTitle ?? DEFAULT_SITE_CONFIG.officialWelcomeTitle,
      officialWelcomeBody:
        typeof body.officialWelcomeBody === 'string'
          ? body.officialWelcomeBody.trim().slice(0, 900)
          : current.officialWelcomeBody ?? DEFAULT_SITE_CONFIG.officialWelcomeBody,
      officialDisplayName:
        typeof body.officialDisplayName === 'string'
          ? body.officialDisplayName.trim().slice(0, 50)
          : current.officialDisplayName ?? '',
      officialSubtitle:
        typeof body.officialSubtitle === 'string'
          ? body.officialSubtitle.trim().slice(0, 80)
          : current.officialSubtitle ?? DEFAULT_SITE_CONFIG.officialSubtitle,
      officialAvatarUrl:
        typeof body.officialAvatarUrl === 'string'
          ? body.officialAvatarUrl.trim().slice(0, 600)
          : current.officialAvatarUrl ?? '',
      officialBio:
        typeof body.officialBio === 'string'
          ? body.officialBio.trim().slice(0, 320)
          : current.officialBio ?? DEFAULT_SITE_CONFIG.officialBio,
      officialNoticeText:
        typeof body.officialNoticeText === 'string'
          ? body.officialNoticeText.trim().slice(0, 280)
          : current.officialNoticeText ?? DEFAULT_SITE_CONFIG.officialNoticeText,
      officialLearnMoreText:
        typeof body.officialLearnMoreText === 'string'
          ? body.officialLearnMoreText.trim().slice(0, 60)
          : current.officialLearnMoreText ?? DEFAULT_SITE_CONFIG.officialLearnMoreText,
      officialLearnMoreUrl:
        typeof body.officialLearnMoreUrl === 'string'
          ? (/^(https?:\/\/|\/|#)/i.test(body.officialLearnMoreUrl.trim())
              ? body.officialLearnMoreUrl.trim().slice(0, 300)
              : '')
          : current.officialLearnMoreUrl ?? DEFAULT_SITE_CONFIG.officialLearnMoreUrl,
      chatViewDefaults:
        body.chatViewDefaults && typeof body.chatViewDefaults === 'object'
          ? {
              wallpaperPreset:
                body.chatViewDefaults.wallpaperPreset === 'sky-mist' ||
                body.chatViewDefaults.wallpaperPreset === 'soft-grid' ||
                body.chatViewDefaults.wallpaperPreset === 'midnight-ocean' ||
                body.chatViewDefaults.wallpaperPreset === 'slate-dots' ||
                body.chatViewDefaults.wallpaperPreset === 'custom'
                  ? body.chatViewDefaults.wallpaperPreset
                  : 'clean',
              customWallpaperUrl:
                typeof body.chatViewDefaults.customWallpaperUrl === 'string'
                  ? body.chatViewDefaults.customWallpaperUrl.trim().slice(0, 600)
                  : '',
              bubbleColor:
                typeof body.chatViewDefaults.bubbleColor === 'string' &&
                /^#[0-9a-fA-F]{6}$/.test(body.chatViewDefaults.bubbleColor)
                  ? body.chatViewDefaults.bubbleColor
                  : '#0284C7',
              bubbleCorner:
                body.chatViewDefaults.bubbleCorner === 'compact' || body.chatViewDefaults.bubbleCorner === 'classic'
                  ? body.chatViewDefaults.bubbleCorner
                  : 'rounded',
              fontSize:
                body.chatViewDefaults.fontSize === 'base' || body.chatViewDefaults.fontSize === 'lg'
                  ? body.chatViewDefaults.fontSize
                  : 'sm',
            }
          : current.chatViewDefaults ?? DEFAULT_SITE_CONFIG.chatViewDefaults,
      savedLogos: Array.isArray(body.savedLogos)
        ? body.savedLogos
            .filter((item: unknown): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
            .map((item: Record<string, unknown>) => ({
              id: typeof item.id === 'string' && item.id.trim() ? item.id.trim().slice(0, 40) : crypto.randomUUID(),
              label:
                typeof item.label === 'string' && item.label.trim()
                  ? item.label.trim().slice(0, 60)
                  : typeof item.name === 'string' && item.name.trim()
                    ? item.name.trim().slice(0, 60)
                    : 'Saved Logo',
              logoUrl: typeof item.logoUrl === 'string' ? item.logoUrl.trim().slice(0, 600) : '',
              accentColor:
                typeof item.accentColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(item.accentColor)
                  ? item.accentColor
                  : current.accentColor,
              primarySkyColor:
                typeof item.primarySkyColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(item.primarySkyColor)
                  ? item.primarySkyColor
                  : current.primarySkyColor,
              createdAt:
                typeof item.createdAt === 'number'
                  ? item.createdAt
                  : typeof item.savedAt === 'number'
                    ? item.savedAt
                    : Date.now(),
            }))
            .filter((item: { logoUrl: string }) => item.logoUrl.length > 0)
            .slice(0, 24)
        : current.savedLogos || [],
      footerText: typeof body.footerText === 'string' ? body.footerText.slice(0, 140) : current.footerText,
      customBannerText: typeof body.customBannerText === 'string' ? body.customBannerText.slice(0, 200) : current.customBannerText,
      maintenanceMode: typeof body.maintenanceMode === 'boolean' ? body.maintenanceMode : current.maintenanceMode,
      maintenanceTitle:
        typeof body.maintenanceTitle === 'string'
          ? body.maintenanceTitle.trim().slice(0, 120)
          : current.maintenanceTitle || 'Scheduled Maintenance',
      maintenanceMessage: typeof body.maintenanceMessage === 'string' ? body.maintenanceMessage.slice(0, 240) : current.maintenanceMessage,
      adminSecretTapCount:
        typeof body.adminSecretTapCount === 'number' && Number.isFinite(body.adminSecretTapCount)
          ? Math.max(3, Math.min(50, Math.floor(body.adminSecretTapCount)))
          : current.adminSecretTapCount ?? 15,
      adminSecretTapTarget:
        body.adminSecretTapTarget === 'logo' ||
        body.adminSecretTapTarget === 'headline' ||
        body.adminSecretTapTarget === 'maintenance_badge' ||
        body.adminSecretTapTarget === 'footer'
          ? body.adminSecretTapTarget
          : body.adminSecretTapTarget === 'app_name'
            ? 'app_name'
            : current.adminSecretTapTarget || 'app_name',
      reservedFeatures:
        body.reservedFeatures && typeof body.reservedFeatures === 'object'
          ? {
              enabled: Boolean((body.reservedFeatures as { enabled?: unknown }).enabled),
              notes:
                typeof (body.reservedFeatures as { notes?: unknown }).notes === 'string'
                  ? String((body.reservedFeatures as { notes?: unknown }).notes).slice(0, 240)
                  : current.reservedFeatures?.notes || '',
              flags:
                (body.reservedFeatures as { flags?: unknown }).flags &&
                typeof (body.reservedFeatures as { flags?: unknown }).flags === 'object'
                  ? ((body.reservedFeatures as { flags?: Record<string, boolean> }).flags || {})
                  : current.reservedFeatures?.flags || {},
            }
          : current.reservedFeatures ?? { enabled: false, notes: 'Reserved unreleased feature staging store', flags: {} },
      allowRegistrations: typeof body.allowRegistrations === 'boolean' ? body.allowRegistrations : current.allowRegistrations,
      allowGroupCreation: typeof body.allowGroupCreation === 'boolean' ? body.allowGroupCreation : current.allowGroupCreation,
      allowCalls: typeof body.allowCalls === 'boolean' ? body.allowCalls : current.allowCalls,
      allowStatusPosting: typeof body.allowStatusPosting === 'boolean' ? body.allowStatusPosting : current.allowStatusPosting ?? true,
      allowMediaUploads: typeof body.allowMediaUploads === 'boolean' ? body.allowMediaUploads : current.allowMediaUploads ?? true,
      allowStickers: typeof body.allowStickers === 'boolean' ? body.allowStickers : current.allowStickers ?? true,
      allowOfficialUserMessages:
        typeof body.allowOfficialUserMessages === 'boolean'
          ? body.allowOfficialUserMessages
          : current.allowOfficialUserMessages ?? true,
      orgName: typeof body.orgName === 'string' ? body.orgName.trim().slice(0, 60) : current.orgName || current.appName,
      orgComplianceNotice:
        typeof body.orgComplianceNotice === 'string'
          ? body.orgComplianceNotice.trim().slice(0, 400)
          : current.orgComplianceNotice || '',
      defaultDisappearingSec:
        typeof body.defaultDisappearingSec === 'number' && Number.isFinite(body.defaultDisappearingSec)
          ? Math.max(0, Math.min(90 * 24 * 3600, Math.floor(body.defaultDisappearingSec)))
          : current.defaultDisappearingSec || 0,
      maxUploadMb: typeof body.maxUploadMb === 'number' ? Math.max(1, Math.min(150, body.maxUploadMb)) : current.maxUploadMb,
      spamRateLimitPerMin: typeof body.spamRateLimitPerMin === 'number' ? Math.max(5, Math.min(300, body.spamRateLimitPerMin)) : current.spamRateLimitPerMin,
      updatedBy: actor.displayName,
      updatedAt: Date.now(),
    };

    store.data.siteConfig = updated;
    ensureOfficialAccount();
    addAuditLog(actor, 'ADMIN_UPDATE_WEBSITE', 'siteConfig', 'global', `Updated ${updated.appName} website settings`);
    store.saveImmediate();
    broadcastAll({ event: 'site:config-updated', siteConfig: updated });
    res.json({ siteConfig: updated });
  });

  app.get('/api/admin/reserved-features', requireAdmin, (_req: AuthenticatedRequest, res: Response) => {
    res.json({
      reservedFeatures: store.data.siteConfig.reservedFeatures || {
        enabled: false,
        notes: 'Reserved unreleased feature staging store',
        flags: {},
      },
    });
  });

  app.put('/api/admin/reserved-features', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
    const actor = req.currentUser!;
    const body = req.body || {};
    const prev = store.data.siteConfig.reservedFeatures || { enabled: false, notes: '', flags: {} };
    const next = {
      enabled: typeof body.enabled === 'boolean' ? body.enabled : prev.enabled,
      notes: typeof body.notes === 'string' ? body.notes.slice(0, 240) : prev.notes,
      flags: body.flags && typeof body.flags === 'object' ? (body.flags as Record<string, boolean>) : prev.flags,
    };
    store.data.siteConfig.reservedFeatures = next;
    store.data.siteConfig.updatedBy = actor.displayName;
    store.data.siteConfig.updatedAt = Date.now();
    store.saveImmediate();
    res.json({ reservedFeatures: next });
  });

  app.post('/api/admin/broadcast', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
    const actor = req.currentUser!;
    const { title, body, type, targetAudience } = req.body || {};
    const cleanTitle = String(title || 'Announcement').trim().slice(0, 160);
    const cleanBody = String(body || '').trim().slice(0, 1200);
    if (!cleanTitle || !cleanBody) {
      res.status(400).json({ error: 'Announcement title and body are required.' });
      return;
    }

    const ann: Announcement = {
      id: crypto.randomUUID(),
      title: cleanTitle,
      body: cleanBody,
      type: type === 'maintenance' || type === 'update' ? type : 'announcement',
      targetAudience: targetAudience === 'admins' || targetAudience === 'verified' ? targetAudience : 'all',
      createdBy: actor.uid,
      createdAt: Date.now(),
    };
    store.data.announcements[ann.id] = ann;

    for (const user of Object.values(store.data.users)) {
      if (ann.targetAudience === 'admins' && user.role === 'user') continue;
      if (ann.targetAudience === 'verified' && !user.verified) continue;
      pushUserNotification(user.uid, {
        senderId: actor.uid,
        type: 'announcement',
        title: ann.title,
        body: ann.body,
        refId: ann.id,
      });
    }

    addAuditLog(actor, 'ADMIN_BROADCAST', 'announcement', ann.id, cleanTitle);
    store.saveImmediate();
    broadcastAll({ event: 'platform:announcement', ...ann });
    res.json({ ok: true, announcement: ann, recipients: userSockets.size });
  });

  app.delete('/api/admin/announcements/:id', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
    delete store.data.announcements[req.params.id];
    store.save();
    res.json({ ok: true });
  });

  app.get('/api/admin/export-backup', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
    const actor = req.currentUser!;
    addAuditLog(actor, 'ADMIN_EXPORT_BACKUP', 'system', 'backup', 'Exported sanitized platform backup JSON');
    store.save();
    res.json({
      exportedAt: new Date().toISOString(),
      appName: store.data.siteConfig.appName,
      siteConfig: store.data.siteConfig,
      users: Object.values(store.data.users).map((u) => store.sanitizeUser(u)),
      conversations: Object.values(store.data.conversations),
      messagesCount: Object.values(store.data.messages).reduce((acc, arr) => acc + arr.length, 0),
      statuses: Object.values(store.data.statuses),
      calls: Object.values(store.data.calls),
      stickers: Object.values(store.data.stickers),
      reports: Object.values(store.data.reports),
      announcements: Object.values(store.data.announcements),
      auditLogs: store.data.auditLogs,
    });
  });

  app.post('/api/admin/users/bulk-verify', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
    const actor = req.currentUser!;
    const verified = Boolean(req.body?.verified);
    let updated = 0;
    for (const u of Object.values(store.data.users)) {
      if (u.accountStatus === 'active' && u.verified !== verified) {
        u.verified = verified;
        u.updatedAt = Date.now();
        updated++;
        broadcastAll({ event: 'user:updated', user: store.sanitizeUser(u) });
      }
    }
    addAuditLog(actor, 'ADMIN_BULK_VERIFY', 'users', 'bulk', `Set verified=${verified} on ${updated} accounts`);
    store.saveImmediate();
    res.json({ ok: true, updated });
  });

  app.post('/api/admin/statuses/purge-expired', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
    const actor = req.currentUser!;
    const now = Date.now();
    let removed = 0;
    for (const [id, st] of Object.entries(store.data.statuses)) {
      if (st.expiresAt && st.expiresAt <= now) {
        delete store.data.statuses[id];
        removed++;
      }
    }
    addAuditLog(actor, 'ADMIN_PURGE_STATUSES', 'statuses', 'expired', `Purged ${removed} expired statuses`);
    store.save();
    res.json({ ok: true, removed });
  });

  // Ensure unmatched /api/* endpoints return JSON 404 rather than falling through to Vite/static assets (which can trigger 405)
  app.all('/api/*', (req: Request, res: Response) => {
    res.status(404).json({ error: `API endpoint not found: ${req.method} ${req.originalUrl}` });
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (res.headersSent) return;
    if (err instanceof multer.MulterError) {
      res.status(400).json({ error: err.message });
      return;
    }
    const msg = err instanceof Error ? err.message : 'Unexpected server error';
    res.status(500).json({ error: msg });
  });

  const server = http.createServer(app);

  // --- Vite / Static Frontend Serving (preserving /vite-hmr fix) ---
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ws: { server, path: '/vite-hmr' },
        allowedHosts: true,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  // --- WebSocket Server for Messaging, Presence, Live Site Updates & WebRTC Signaling ---
  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (req, socket, head) => {
    try {
      const url = new URL(req.url || '/', 'http://localhost');
      if (url.pathname === '/ws') {
        wss.handleUpgrade(req, socket, head, (ws) => {
          wss.emit('connection', ws, req);
        });
      } else if (process.env.NODE_ENV === 'production') {
        socket.destroy();
      }
    } catch {
      socket.destroy();
    }
  });

  wss.on('connection', (ws, req) => {
    let clientRecord: ClientSocket | null = null;
    const userAgent = String(req.headers['user-agent'] || 'Web Browser').slice(0, 120);

    const authTimeout = setTimeout(() => {
      if (!clientRecord) {
        ws.close(4001, 'Authentication timeout');
      }
    }, 10000);

    ws.on('message', (raw) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(raw.toString());
      } catch {
        return;
      }

      if (msg.event === 'auth') {
        const token = typeof msg.token === 'string' ? msg.token : '';
        const deviceId = typeof msg.deviceId === 'string' ? msg.deviceId.slice(0, 64) : crypto.randomUUID();
        const decoded = verifySessionToken(token);
        const user = decoded ? store.data.users[decoded.uid] : undefined;

        if (!decoded || !user || user.accountStatus === 'banned' || user.accountStatus === 'suspended') {
          ws.close(4003, 'Invalid authentication token');
          return;
        }

        clearTimeout(authTimeout);
        if (clientRecord) {
          userSockets.get(clientRecord.uid)?.delete(clientRecord);
        }

        clientRecord = {
          ws,
          uid: user.uid,
          displayName: user.displayName,
          role: user.role,
          deviceId,
          userAgent,
          connectedAt: Date.now(),
          lastHeartbeat: Date.now(),
        };

        if (!userSockets.has(user.uid)) {
          userSockets.set(user.uid, new Set());
        }
        userSockets.get(user.uid)!.add(clientRecord);
        user.isOnline = true;
        user.lastSeen = Date.now();

        ws.send(
          JSON.stringify({
            event: 'auth:ok',
            uid: user.uid,
            onlineUids: Array.from(userSockets.keys()),
          }),
        );

        // Immediately deliver any waking call offers & buffered call signals to this socket
        pruneExpiredCallQueues();
        for (const [cid, entry] of pendingCallOffers.entries()) {
          if (entry.calleeId === user.uid) {
            ws.send(JSON.stringify(entry.offerPayload));
            for (const cand of entry.candidates) {
              ws.send(
                JSON.stringify({
                  event: 'call:ice-candidate',
                  callId: entry.callId,
                  fromUid: cand.fromUid,
                  candidate: cand.candidate,
                }),
              );
            }
            pendingCallOffers.delete(cid);
          }
        }
        const queuedSignals = pendingCallSignals.get(user.uid);
        if (queuedSignals && queuedSignals.length > 0) {
          for (const item of queuedSignals) {
            ws.send(JSON.stringify(item.payload));
          }
          pendingCallSignals.delete(user.uid);
        }

        broadcastAll({ event: 'presence:update', uid: user.uid, isOnline: true }, user.uid);
        return;
      }

      if (!clientRecord) {
        ws.send(JSON.stringify({ event: 'error', error: 'Unauthenticated socket' }));
        return;
      }

      clientRecord.lastHeartbeat = Date.now();
      const uid = clientRecord.uid;

      switch (msg.event) {
        case 'ping': {
          ws.send(JSON.stringify({ event: 'pong', ts: Date.now() }));
          break;
        }
        case 'chat:message': {
          const recipientUids = Array.isArray(msg.recipientUids)
            ? msg.recipientUids.filter((r): r is string => typeof r === 'string')
            : [];
          const payload = {
            event: 'chat:message',
            convId: msg.convId,
            message: msg.message,
            senderId: uid,
          };
          for (const targetUid of recipientUids) {
            sendToUser(targetUid, payload, ws);
          }
          sendToUser(uid, payload, ws);
          break;
        }
        case 'chat:typing': {
          const recipientUids = Array.isArray(msg.recipientUids)
            ? msg.recipientUids.filter((r): r is string => typeof r === 'string')
            : [];
          const payload = {
            event: 'chat:typing',
            convId: msg.convId,
            uid,
            displayName: msg.displayName || clientRecord.displayName,
            isTyping: Boolean(msg.isTyping),
          };
          for (const targetUid of recipientUids) {
            if (targetUid !== uid) sendToUser(targetUid, payload);
          }
          break;
        }
        case 'chat:receipt': {
          const targetUid = typeof msg.targetUid === 'string' ? msg.targetUid : '';
          if (targetUid) {
            sendToUser(targetUid, {
              event: 'chat:receipt',
              convId: msg.convId,
              msgId: msg.msgId,
              status: msg.status,
              byUid: uid,
            });
          }
          break;
        }
        case 'chat:sync': {
          const recipientUids = Array.isArray(msg.recipientUids)
            ? msg.recipientUids.filter((r): r is string => typeof r === 'string')
            : [];
          const payload = {
            event: 'chat:sync',
            convId: msg.convId,
            action: msg.action,
            msgId: msg.msgId,
            data: msg.data,
            byUid: uid,
          };
          for (const targetUid of recipientUids) {
            sendToUser(targetUid, payload, ws);
          }
          sendToUser(uid, payload, ws);
          break;
        }
        case 'call:offer': {
          const calleeId = typeof msg.calleeId === 'string' ? msg.calleeId : '';
          const callId = typeof msg.callId === 'string' ? msg.callId : '';
          if (!calleeId || !callId) return;
          callMetrics.totalSignaled++;
          const targetUser = store.data.users[calleeId];
          if (!targetUser || calleeId === uid || targetUser.accountStatus === 'banned' || targetUser.accountStatus === 'suspended') {
            callMetrics.failedSignals++;
            ws.send(
              JSON.stringify({
                event: 'call:unavailable',
                callId,
                calleeId,
                reason: 'Recipient is currently unavailable',
              }),
            );
            return;
          }
          const offerPayload: Record<string, unknown> = {
            event: 'call:offer',
            callId,
            callerId: uid,
            callerName: msg.callerName || clientRecord.displayName,
            callerPhoto: msg.callerPhoto || '',
            convId: msg.convId || '',
            callType: msg.callType === 'video' ? 'video' : 'voice',
            sdp: msg.sdp,
          };
          const delivered = sendToUser(calleeId, offerPayload);
          if (delivered === 0) {
            pendingCallOffers.set(callId, {
              callId,
              callerId: uid,
              calleeId,
              offerPayload,
              candidates: [],
              expiresAt: Date.now() + 65_000,
            });
            ws.send(
              JSON.stringify({
                event: 'call:waking',
                callId,
                calleeId,
                reason: 'Ringing recipient...',
              }),
            );
          } else {
            callMetrics.activeCalls++;
          }
          break;
        }
        case 'call:ringing': {
          const callerId = typeof msg.callerId === 'string' ? msg.callerId : '';
          if (callerId) {
            const payload = { event: 'call:ringing', callId: msg.callId, byUid: uid };
            if (sendToUser(callerId, payload) === 0) {
              queuePendingCallSignal(callerId, payload, 15_000);
            }
          }
          break;
        }
        case 'call:answer': {
          const callerId = typeof msg.callerId === 'string' ? msg.callerId : '';
          const callId = typeof msg.callId === 'string' ? msg.callId : '';
          if (callId) pendingCallOffers.delete(callId);
          if (callerId) {
            const payload = {
              event: 'call:answer',
              callId,
              calleeId: uid,
              sdp: msg.sdp,
            };
            if (sendToUser(callerId, payload) === 0) {
              queuePendingCallSignal(callerId, payload);
            }
          }
          sendToUser(uid, { event: 'call:answered-elsewhere', callId }, ws);
          break;
        }
        case 'call:ice-candidate': {
          const targetUid = typeof msg.targetUid === 'string' ? msg.targetUid : '';
          const callId = typeof msg.callId === 'string' ? msg.callId : '';
          if (targetUid && msg.candidate) {
            const payload = {
              event: 'call:ice-candidate',
              callId,
              fromUid: uid,
              candidate: msg.candidate,
            };
            const delivered = sendToUser(targetUid, payload);
            if (delivered === 0) {
              const pendingOffer = callId ? pendingCallOffers.get(callId) : undefined;
              if (pendingOffer && pendingOffer.calleeId === targetUid) {
                pendingOffer.candidates.push({ fromUid: uid, candidate: msg.candidate });
              } else {
                queuePendingCallSignal(targetUid, payload);
              }
            }
          }
          break;
        }
        case 'call:renegotiate': {
          const targetUid = typeof msg.targetUid === 'string' ? msg.targetUid : '';
          if (targetUid && msg.sdp) {
            const payload = {
              event: 'call:renegotiate',
              callId: msg.callId,
              fromUid: uid,
              sdp: msg.sdp,
            };
            if (sendToUser(targetUid, payload) === 0) {
              queuePendingCallSignal(targetUid, payload);
            }
          }
          break;
        }
        case 'call:renegotiate-answer': {
          const targetUid = typeof msg.targetUid === 'string' ? msg.targetUid : '';
          if (targetUid && msg.sdp) {
            const payload = {
              event: 'call:renegotiate-answer',
              callId: msg.callId,
              fromUid: uid,
              sdp: msg.sdp,
            };
            if (sendToUser(targetUid, payload) === 0) {
              queuePendingCallSignal(targetUid, payload);
            }
          }
          break;
        }
        case 'call:reject':
        case 'call:busy':
        case 'call:end': {
          const targetUid = typeof msg.targetUid === 'string' ? msg.targetUid : '';
          const callId = typeof msg.callId === 'string' ? msg.callId : '';
          if (callId) pendingCallOffers.delete(callId);
          if (callMetrics.activeCalls > 0) callMetrics.activeCalls--;
          if (targetUid) {
            const payload = {
              event: msg.event,
              callId,
              fromUid: uid,
              reason: msg.reason || '',
            };
            if (sendToUser(targetUid, payload) === 0) {
              queuePendingCallSignal(targetUid, payload, 15_000);
            }
          }
          sendToUser(uid, { event: msg.event, callId, fromUid: uid }, ws);
          break;
        }
        case 'call:group-offer': {
          const callId = typeof msg.callId === 'string' ? msg.callId : '';
          const convId = typeof msg.convId === 'string' ? msg.convId : '';
          const conv = convId ? store.data.conversations[convId] : undefined;
          if (!callId || !conv || (!conv.members[uid] && clientRecord.role === 'user')) return;
          const payload: Record<string, unknown> = {
            event: 'call:group-offer',
            callId,
            convId,
            groupTitle: typeof msg.groupTitle === 'string' && msg.groupTitle ? msg.groupTitle : conv.title || 'Group Call',
            groupPhoto: typeof msg.groupPhoto === 'string' ? msg.groupPhoto : conv.photoURL || '',
            hostUid: uid,
            hostName: msg.hostName || clientRecord.displayName,
            hostPhoto: msg.hostPhoto || '',
            callType: msg.callType === 'video' ? 'video' : 'voice',
            participants: Array.isArray(msg.participants) ? msg.participants : undefined,
          };
          for (const memberUid of Object.keys(conv.members)) {
            if (memberUid === uid) continue;
            if (sendToUser(memberUid, payload) === 0) {
              queuePendingCallSignal(memberUid, payload, 45_000);
            }
          }
          break;
        }
        case 'call:group-join':
        case 'call:group-leave':
        case 'call:group-end':
        case 'call:group-signal': {
          const callId = typeof msg.callId === 'string' ? msg.callId : '';
          const convId = typeof msg.convId === 'string' ? msg.convId : '';
          const targetUid = typeof msg.targetUid === 'string' ? msg.targetUid : '';
          const conv = convId ? store.data.conversations[convId] : undefined;
          if (!callId) return;
          const payload: Record<string, unknown> = {
            event: msg.event,
            callId,
            convId,
            fromUid: uid,
            fromName: msg.fromName || clientRecord.displayName,
            fromPhoto: msg.fromPhoto || '',
            callType: msg.callType === 'video' ? 'video' : 'voice',
            signalType: msg.signalType,
            sdp: msg.sdp,
            candidate: msg.candidate,
            reason: msg.reason || '',
          };
          if (targetUid && targetUid !== 'group') {
            if (sendToUser(targetUid, payload) === 0) {
              queuePendingCallSignal(targetUid, payload, 20_000);
            }
          } else if (conv) {
            for (const memberUid of Object.keys(conv.members)) {
              if (memberUid === uid) continue;
              sendToUser(memberUid, payload);
            }
          }
          break;
        }
      }
    });

    ws.on('close', () => {
      clearTimeout(authTimeout);
      if (clientRecord) {
        const set = userSockets.get(clientRecord.uid);
        if (set) {
          set.delete(clientRecord);
          if (set.size === 0) {
            userSockets.delete(clientRecord.uid);
            const u = store.data.users[clientRecord.uid];
            if (u) {
              u.isOnline = false;
              u.lastSeen = Date.now();
              store.save();
            }
            broadcastAll({ event: 'presence:update', uid: clientRecord.uid, isOnline: false });
          }
        }
      }
    });
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`MEET YOU server running on http://0.0.0.0:${PORT}`);
    const schedTimer = setInterval(() => {
      try {
        flushDueScheduledMessages();
      } catch {
        // ignore scheduled flush tick error
      }
    }, 5000);
    schedTimer.unref?.();
  });
}

startServer().catch((err) => {
  console.error('Failed to start MEET YOU server:', err);
  process.exit(1);
});
