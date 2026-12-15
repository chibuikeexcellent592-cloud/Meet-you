import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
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
  DeviceSession,
  LiveMusicFeed,
  NotificationItem,
  OfficialBroadcastDrop,
  PrivacySettings,
  ReportRecord,
  ScheduledCallItem,
  ScheduledMessageItem,
  SiteConfig,
  StarredMessage,
  StatusUpdate,
  StickerItem,
  UserProfile,
} from './src/types/meetyou.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const STORE_FILE = path.resolve(DATA_DIR, 'store.json');
const STORE_BACKUP_FILE = path.resolve(DATA_DIR, 'store.backup.json');

export interface StoredUser extends UserProfile {
  passwordHash: string;
  passwordSalt: string;
  twoStepPinHash?: string;
  twoStepPinSalt?: string;
  chatLockPinHash?: string;
  chatLockPinSalt?: string;
  sessions: DeviceSession[];
}

export interface StoredConversation extends Conversation {
  members: Record<string, ConversationMember>;
}

export interface StoredChatPrefs {
  pinned: boolean;
  archived: boolean;
  muted: boolean;
  locked?: boolean;
  unreadCount: number;
}

export interface GroupInviteRecord {
  inviteCode: string;
  convId: string;
  title: string;
  description?: string;
  createdBy: string;
  active: boolean;
  createdAt: number;
}

export interface FounderCredentialRecord {
  email: string;
  salt: string;
  hash: string;
  claimedAt: number;
}

export interface StoreSchema {
  users: Record<string, StoredUser>;
  contacts: Record<string, ContactItem[]>;
  favourites: Record<string, string[]>; // key: uid -> array of favourite target UIDs/convIds
  blocked: Record<string, BlockedUser[]>;
  starred: Record<string, StarredMessage[]>;
  conversations: Record<string, StoredConversation>;
  chatPrefs: Record<string, StoredChatPrefs>; // key: `${uid}__${convId}`
  messages: Record<string, ChatMessage[]>; // key: convId
  groupInvites: Record<string, GroupInviteRecord>;
  statuses: Record<string, StatusUpdate>;
  calls: Record<string, CallRecord>;
  scheduledCalls: Record<string, ScheduledCallItem>;
  scheduledMessages: Record<string, ScheduledMessageItem[]>;
  stickers: Record<string, StickerItem>;
  notifications: Record<string, NotificationItem[]>; // key: uid
  reports: Record<string, ReportRecord>;
  announcements: Record<string, Announcement>;
  auditLogs: AuditLog[];
  activityFeed: ActivityEvent[];
  founderCredential: FounderCredentialRecord | null;
  siteConfig: SiteConfig;
  liveMusicFeed?: LiveMusicFeed;
  officialBroadcastHistory?: OfficialBroadcastDrop[];
}

export const DEFAULT_PRIVACY: PrivacySettings = {
  lastSeen: 'everyone',
  online: 'everyone',
  photo: 'everyone',
  about: 'everyone',
  links: 'contacts',
  status: 'everyone',
  readReceipts: true,
  groupInvites: 'everyone',
};

export const DEFAULT_SITE_CONFIG: SiteConfig = {
  appName: 'MEET YOU',
  tagline: 'Be Private',
  logoUrl: '',
  accentColor: '#0284C7',
  primarySkyColor: '#87CEEB',
  navLabels: {
    updates: 'Groups',
    calls: 'Calls',
    chats: 'Chats',
    settings: 'Settings',
  },
  heroTitle: 'Private messaging engineered for clarity.',
  heroSubtitle: 'Connect with your free 10-digit Private Number—no mobile number or email required.',
  welcomeBullets: [
    "Get your free 10-digit Private Number. MEET YOU doesn't take your mobile number or email.",
    'Your Contacts, Text Messages, Images, Videos, and Files stay private and encrypted.',
    'Your Chats & HD Calls are fully End-to-End encrypted.',
  ],
  termsText: [
    'MEET YOU Terms of Use (Effective 2026)',
    '1. 10-Digit Private Number Identity: Your MEET YOU account is anchored to an automatically assigned 10-digit Private Number and your chosen display name. You are responsible for safeguarding your account password, optional 2-step verification PIN, and 4-digit Locked Chats vault code.',
    '2. Permanent Account Persistence: Every registered MEET YOU account and its associated profile settings remain saved permanently on the platform across sessions and server restarts. Accounts are never automatically purged; only an authorized Administrator or the Platform Founder may suspend, edit, delete, or wipe accounts.',
    '3. End-to-End Encryption & Vault Security: Direct 1-to-1 chats support device-level ECDH P-256 + AES-GCM-256 encryption. You acknowledge that locking a chat moves it exclusively into your private 4-digit PIN vault and that losing device keys or passwords without recovery setup may limit local decryption of older ciphertexts.',
    '4. Status Media, Stickers & Worldwide Music: You retain ownership of photos, videos, text overlays, and custom stickers you upload, while granting MEET YOU a limited technical license to stream and deliver them to your permitted audience. Status updates automatically expire after 24 hours unless removed earlier.',
    '5. Acceptable Use & Safety: Do not use MEET YOU for spam, harassment, impersonation, malware, or unlawful distribution. Administrators and the Founder may investigate user reports, pause features, or remove violating content and accounts.',
  ].join('\n\n'),
  privacyText: [
    'MEET YOU Privacy Policy (Zero-Phone / Zero-Email Architecture)',
    '1. Minimal Identity Collection: Standard registration requires only your display name and an optional password—MEET YOU never asks for your mobile phone number or email address to register or chat.',
    '2. Strict Number-Only Discovery: Other members cannot browse a public directory or receive unsolicited contact suggestions; they can initiate a new chat only by entering or pasting your exact 10-digit Private Number or opening your direct invite link.',
    '3. Granular Privacy Controls: Under Settings -> Privacy, you control who can see your Last Seen & Online status, Profile Photo, About bio, Status updates, and Read Receipts, and you can enable Disappearing Message Timers or lock individual conversations behind a 4-digit code.',
    '4. Encryption & Media Handling: Uploaded status videos, images, voice notes, and attachments are stored strictly for authenticated delivery and HTTP range streaming. Status stories auto-expire after 24 hours; custom stickers remain in your chosen library.',
    '5. Worldwide Music Discovery: Location-aware music browsing uses only your chosen region/country selector to query public track previews and never shares your exact GPS coordinates or identity with third-party catalogs.',
    '6. Permanent Storage & Founder Governance: Registered accounts and chat history remain persistently stored until deleted by an Administrator or the Platform Founder.',
  ].join('\n\n'),
  footerText: 'MEET YOU Private Communication Platform',
  customBannerText: '',
  maintenanceMode: false,
  maintenanceMessage: 'MEET YOU is undergoing scheduled maintenance.',
  allowRegistrations: true,
  allowGroupCreation: true,
  allowCalls: true,
  allowStatusPosting: true,
  allowMediaUploads: true,
  allowStickers: true,
  allowOfficialUserMessages: true,
  orgName: 'MEET YOU',
  orgComplianceNotice: '',
  defaultDisappearingSec: 0,
  maxUploadMb: 100,
  spamRateLimitPerMin: 60,
  updatedBy: '',
  updatedAt: Date.now(),
};

function svgStickerUrl(bg: string, border: string, title: string, accent: string, shape: 'circle' | 'pill' | 'badge'): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 220 220" width="220" height="220">
    ${
      shape === 'circle'
        ? `<circle cx="110" cy="110" r="96" fill="${bg}" stroke="${border}" stroke-width="10"/>`
        : shape === 'pill'
          ? `<rect x="14" y="42" width="192" height="136" rx="44" fill="${bg}" stroke="${border}" stroke-width="10"/>`
          : `<polygon points="110,12 138,62 195,52 178,108 206,158 148,168 110,208 72,168 14,158 42,108 25,52 82,62" fill="${bg}" stroke="${border}" stroke-width="8" stroke-linejoin="round"/>`
    }
    <circle cx="110" cy="64" r="10" fill="${accent}" opacity="0.22"/>
    <text x="110" y="122" text-anchor="middle" font-family="Plus Jakarta Sans, Arial, sans-serif" font-weight="800" font-size="30" fill="${accent}">${title}</text>
  </svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

function animatedSvgStickerUrl(
  bg: string,
  border: string,
  title: string,
  accent: string,
  motion: 'pulse' | 'bounce' | 'spin' | 'wave'
): string {
  const anim =
    motion === 'pulse'
      ? `<animateTransform attributeName="transform" type="scale" values="1;1.07;1" dur="1.1s" repeatCount="indefinite" additive="sum"/>`
      : motion === 'bounce'
        ? `<animateTransform attributeName="transform" type="translate" values="0,0;0,-9;0,0" dur="0.9s" repeatCount="indefinite"/>`
        : motion === 'spin'
          ? `<animateTransform attributeName="transform" type="rotate" values="-5 110 110;5 110 110;-5 110 110" dur="1.2s" repeatCount="indefinite"/>`
          : `<animateTransform attributeName="transform" type="rotate" values="-8 110 110;8 110 110;-8 110 110" dur="0.8s" repeatCount="indefinite"/>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 220 220" width="220" height="220">
    <g transform-origin="110 110">
      ${anim}
      <rect x="18" y="34" width="184" height="152" rx="48" fill="${bg}" stroke="${border}" stroke-width="10"/>
      <circle cx="48" cy="64" r="10" fill="${accent}" opacity="0.35">
        <animate attributeName="opacity" values="0.2;0.85;0.2" dur="1.1s" repeatCount="indefinite"/>
      </circle>
      <circle cx="172" cy="156" r="8" fill="${accent}" opacity="0.35">
        <animate attributeName="opacity" values="0.85;0.2;0.85" dur="1.1s" repeatCount="indefinite"/>
      </circle>
      <text x="110" y="122" text-anchor="middle" font-family="Plus Jakarta Sans, Arial, sans-serif" font-weight="800" font-size="30" fill="${accent}">${title}</text>
      <rect x="74" y="144" width="72" height="18" rx="9" fill="${accent}" opacity="0.18"/>
      <text x="110" y="157" text-anchor="middle" font-family="JetBrains Mono, monospace" font-weight="700" font-size="11" fill="${accent}">GIF</text>
    </g>
  </svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

export function buildDefaultStickers(): Record<string, StickerItem> {
  const now = 1700000000000;
  const defs: Array<{ id: string; name: string; packName: string; bg: string; border: string; text: string; accent: string; shape: 'circle' | 'pill' | 'badge' }> = [
    { id: 'stk_hey', name: 'HEY!', packName: 'Hi', bg: '#0284C7', border: '#FFFFFF', text: 'HEY!', accent: '#FFFFFF', shape: 'pill' },
    { id: 'stk_hi', name: 'HELLO', packName: 'Hi', bg: '#0EA5E9', border: '#FFFFFF', text: 'HELLO', accent: '#FFFFFF', shape: 'circle' },
    { id: 'stk_onmyway', name: 'ON MY WAY', packName: 'Hi', bg: '#0F766E', border: '#FFFFFF', text: 'OMW!', accent: '#FFFFFF', shape: 'pill' },
    { id: 'stk_haha', name: 'HAHA!', packName: 'Haha', bg: '#F59E0B', border: '#102A43', text: 'HAHA!', accent: '#102A43', shape: 'circle' },
    { id: 'stk_lol', name: 'LMAO', packName: 'Haha', bg: '#FBBF24', border: '#FFFFFF', text: 'LMAO', accent: '#102A43', shape: 'pill' },
    { id: 'stk_love', name: 'LOVE IT', packName: 'Love', bg: '#E11D48', border: '#FFFFFF', text: 'LOVE IT', accent: '#FFFFFF', shape: 'badge' },
    { id: 'stk_thanks', name: 'THANKS!', packName: 'Love', bg: '#16A34A', border: '#FFFFFF', text: 'THANKS', accent: '#FFFFFF', shape: 'pill' },
    { id: 'stk_respect', name: 'RESPECT', packName: 'Love', bg: '#102A43', border: '#87CEEB', text: 'RESPECT', accent: '#87CEEB', shape: 'pill' },
    { id: 'stk_sad', name: 'OOF...', packName: 'Sad', bg: '#475569', border: '#FFFFFF', text: 'OOF...', accent: '#FFFFFF', shape: 'circle' },
    { id: 'stk_wait', name: 'HOLD ON', packName: 'Sad', bg: '#4338CA', border: '#FFFFFF', text: 'WAIT', accent: '#FFFFFF', shape: 'pill' },
    { id: 'stk_fire', name: '100%', packName: 'Wow', bg: '#EA580C', border: '#FFFFFF', text: '100%', accent: '#FFFFFF', shape: 'badge' },
    { id: 'stk_ok', name: 'GOT IT', packName: 'Wow', bg: '#102A43', border: '#87CEEB', text: 'GOT IT', accent: '#87CEEB', shape: 'circle' },
  ];
  const map: Record<string, StickerItem> = {};
  for (const d of defs) {
    map[d.id] = {
      id: d.id,
      name: d.name,
      packName: d.packName,
      imageUrl: svgStickerUrl(d.bg, d.border, d.text, d.accent, d.shape),
      creatorUid: 'system',
      creatorName: 'MEET YOU',
      isPublic: true,
      isBuiltIn: true,
      createdAt: now,
    };
  }
  const animatedDefs: Array<{
    id: string;
    name: string;
    bg: string;
    border: string;
    text: string;
    accent: string;
    motion: 'pulse' | 'bounce' | 'spin' | 'wave';
  }> = [
    { id: 'stk_gif_wave', name: 'WAVE!', bg: '#0284C7', border: '#FFFFFF', text: 'WAVE!', accent: '#FFFFFF', motion: 'wave' },
    { id: 'stk_gif_heart', name: 'HEART', bg: '#E11D48', border: '#FFFFFF', text: 'HEART', accent: '#FFFFFF', motion: 'pulse' },
    { id: 'stk_gif_rocket', name: 'ROCKET', bg: '#102A43', border: '#87CEEB', text: 'ROCKET', accent: '#87CEEB', motion: 'bounce' },
    { id: 'stk_gif_party', name: 'PARTY!', bg: '#7C3AED', border: '#FFFFFF', text: 'PARTY!', accent: '#FFFFFF', motion: 'spin' },
  ];
  for (const a of animatedDefs) {
    map[a.id] = {
      id: a.id,
      name: a.name,
      packName: 'Animated GIF',
      imageUrl: animatedSvgStickerUrl(a.bg, a.border, a.text, a.accent, a.motion),
      creatorUid: 'system',
      creatorName: 'MEET YOU',
      isPublic: true,
      isBuiltIn: true,
      createdAt: now,
    };
  }
  return map;
}

function createInitialStore(): StoreSchema {
  return {
    users: {},
    contacts: {},
    favourites: {},
    blocked: {},
    starred: {},
    conversations: {},
    chatPrefs: {},
    messages: {},
    groupInvites: {},
    statuses: {},
    calls: {},
    scheduledCalls: {},
    scheduledMessages: {},
    stickers: buildDefaultStickers(),
    notifications: {},
    reports: {},
    announcements: {},
    auditLogs: [],
    activityFeed: [],
    founderCredential: null,
    siteConfig: { ...DEFAULT_SITE_CONFIG, updatedAt: Date.now() },
    officialBroadcastHistory: [],
  };
}

class MeetYouStore {
  public data: StoreSchema;
  private saveTimer: NodeJS.Timeout | null = null;

  constructor() {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    this.data = this.load();
  }

  private load(): StoreSchema {
    const migrateSiteConfig = (rawConfig?: Partial<SiteConfig>): { config: SiteConfig; migrated: boolean } => {
      const merged: SiteConfig = { ...DEFAULT_SITE_CONFIG, ...(rawConfig || {}) };
      let migrated = false;
      if (
        !merged.termsText ||
        merged.termsText.startsWith('MEET YOU Terms of Use: Respect other members') ||
        merged.termsText.trim().length < 260
      ) {
        merged.termsText = DEFAULT_SITE_CONFIG.termsText;
        migrated = true;
      }
      if (
        !merged.privacyText ||
        merged.privacyText.startsWith('MEET YOU Privacy Policy: Standard registration') ||
        merged.privacyText.trim().length < 260
      ) {
        merged.privacyText = DEFAULT_SITE_CONFIG.privacyText;
        migrated = true;
      }
      if (!merged.maxUploadMb || merged.maxUploadMb === 25) {
        merged.maxUploadMb = 100;
        migrated = true;
      }
      if (!merged.navLabels || merged.navLabels.updates === 'Updates') {
        merged.navLabels = {
          ...(DEFAULT_SITE_CONFIG.navLabels!),
          ...(merged.navLabels || {}),
          updates: 'Groups',
        };
        migrated = true;
      }
      return { config: merged, migrated };
    };

    const tryParse = (filePath: string): { schema: StoreSchema; migrated: boolean } | null => {
      if (!fs.existsSync(filePath)) return null;
      const raw = fs.readFileSync(filePath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<StoreSchema>;
      const base = createInitialStore();
      const { config, migrated } = migrateSiteConfig(parsed.siteConfig);
      return {
        migrated,
        schema: {
          ...base,
          ...parsed,
          stickers: { ...(parsed.stickers || {}), ...buildDefaultStickers() },
          favourites: parsed.favourites || {},
          scheduledCalls: parsed.scheduledCalls || {},
          scheduledMessages: parsed.scheduledMessages || {},
          activityFeed: Array.isArray(parsed.activityFeed) ? parsed.activityFeed : [],
          officialBroadcastHistory: Array.isArray(parsed.officialBroadcastHistory)
            ? parsed.officialBroadcastHistory
            : [],
          siteConfig: config,
        },
      };
    };

    try {
      const primary = tryParse(STORE_FILE);
      if (primary) {
        if (primary.migrated) {
          this.persistSync(primary.schema);
        }
        return primary.schema;
      }
      const backup = tryParse(STORE_BACKUP_FILE);
      if (backup) {
        this.persistSync(backup.schema);
        return backup.schema;
      }
      const fresh = createInitialStore();
      this.persistSync(fresh);
      return fresh;
    } catch {
      try {
        const backup = tryParse(STORE_BACKUP_FILE);
        if (backup) {
          this.persistSync(backup.schema);
          return backup.schema;
        }
      } catch {
        // fallback to fresh
      }
      const fresh = createInitialStore();
      this.persistSync(fresh);
      return fresh;
    }
  }

  private persistSync(snapshot: StoreSchema = this.data): void {
    const serialized = JSON.stringify(snapshot, null, 2);
    const tmpFile = `${STORE_FILE}.${process.pid}.tmp`;
    fs.writeFileSync(tmpFile, serialized, 'utf8');
    fs.renameSync(tmpFile, STORE_FILE);
    const tmpBackup = `${STORE_BACKUP_FILE}.${process.pid}.tmp`;
    fs.writeFileSync(tmpBackup, serialized, 'utf8');
    fs.renameSync(tmpBackup, STORE_BACKUP_FILE);
  }

  public save(): void {
    if (this.saveTimer) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      try {
        this.persistSync(this.data);
      } catch (err) {
        console.error('Failed to persist store:', err);
      }
    }, 50);
  }

  public saveImmediate(): void {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    this.persistSync(this.data);
  }

  public generateUniquePrivateNumber(): string {
    const used = new Set(Object.values(this.data.users).map((u) => u.privateNumber));
    for (let i = 0; i < 1000; i++) {
      const first = crypto.randomInt(2, 10); // 2..9 so it looks like a crisp 10-digit number without leading 0
      const rest = String(crypto.randomInt(0, 1_000_000_000)).padStart(9, '0');
      const candidate = `${first}${rest}`;
      if (!used.has(candidate)) return candidate;
    }
    return `${crypto.randomInt(2, 10)}${String(Date.now()).slice(-9)}`;
  }

  public sanitizeUser(u: StoredUser): UserProfile {
    const {
      passwordHash,
      passwordSalt: _ps,
      twoStepPinHash,
      twoStepPinSalt: _ts,
      chatLockPinHash,
      chatLockPinSalt: _cs,
      ...pub
    } = u;
    return {
      ...pub,
      hasPassword: Boolean(passwordHash),
      hasChatLockPin: Boolean(chatLockPinHash),
      twoStepEnabled: Boolean(u.twoStepEnabled && twoStepPinHash),
    };
  }

  public resetAllAccounts(keepFounderCredential = true): void {
    const founderCred = keepFounderCredential ? this.data.founderCredential : null;
    const siteConfig = this.data.siteConfig;
    const fresh = createInitialStore();
    fresh.founderCredential = founderCred;
    fresh.siteConfig = siteConfig;
    this.data = fresh;
    this.saveImmediate();
  }
}

export const store = new MeetYouStore();

export function hashPasswordScrypt(password: string, salt?: string): { salt: string; hash: string } {
  const s = salt || crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, s, 64).toString('hex');
  return { salt: s, hash };
}

export function verifyPasswordScrypt(password: string, salt: string, expectedHex: string): boolean {
  if (!salt || !expectedHex) return false;
  const actual = Buffer.from(crypto.scryptSync(password, salt, 64).toString('hex'), 'hex');
  const expected = Buffer.from(expectedHex, 'hex');
  if (actual.length !== expected.length) return false;
  return crypto.timingSafeEqual(actual, expected);
}
