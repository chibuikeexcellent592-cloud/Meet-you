import type {
  ActivityEvent,
  Announcement,
  AuditLog,
  BlockedUser,
  CallRecord,
  ChatAppearanceConfig,
  ChatMessage,
  ContactItem,
  Conversation,
  ConversationMember,
  ConversationTopic,
  CustomChatList,
  DeviceSession,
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
  StorageLargeFileItem,
  StoragePerChatItem,
  StorageSummaryResponse,
  UserChatPointer,
  UserProfile,
} from './src/types/meetyou';

// --- Ambient Cloudflare Worker & Durable Object Type Definitions ---
interface DOStorage {
  get<T = unknown>(key: string): Promise<T | undefined>;
  put<T = unknown>(key: string, value: T): Promise<void>;
  delete(key: string): Promise<boolean>;
}

interface DOState {
  storage: DOStorage;
  blockConcurrencyWhile<T>(fn: () => Promise<T>): Promise<T>;
}

interface DOStub {
  fetch(input: Request | string, init?: RequestInit): Promise<Response>;
}

interface DONamespace {
  idFromName(name: string): unknown;
  get(id: unknown): DOStub;
}

interface Fetcher {
  fetch(input: Request | string, init?: RequestInit): Promise<Response>;
}

interface WorkerEnv {
  ASSETS?: Fetcher;
  MEETYOU_STORE: DONamespace;
  SESSION_SECRET?: string;
  FOUNDER_SESSION_SECRET?: string;
  FOUNDER_EMAIL?: string;
  FOUNDER_PASSWORD?: string;
  TURN_URL?: string;
  TURN_URLS?: string;
  TURN_USERNAME?: string;
  TURN_CREDENTIAL?: string;
  VAPID_PUBLIC_KEY?: string;
  VAPID_PRIVATE_KEY?: string;
}

interface WorkerWebSocket extends WebSocket {
  accept(): void;
}

declare const WebSocketPair: {
  new (): { 0: WorkerWebSocket; 1: WorkerWebSocket };
};

interface StoredUser extends UserProfile {
  passwordHash: string;
  passwordSalt: string;
  twoStepPinHash?: string;
  twoStepPinSalt?: string;
  chatLockPinHash?: string;
  chatLockPinSalt?: string;
  sessions: DeviceSession[];
}

interface StoredConversation extends Conversation {
  members: Record<string, ConversationMember>;
}

interface StoredChatPrefs {
  pinned: boolean;
  archived: boolean;
  muted: boolean;
  locked?: boolean;
  unreadCount: number;
}

interface GroupInviteRecord {
  inviteCode: string;
  convId: string;
  title: string;
  description?: string;
  createdBy: string;
  active: boolean;
  createdAt: number;
}

interface FounderCredentialRecord {
  email: string;
  salt: string;
  hash: string;
  claimedAt: number;
}

interface MediaMeta {
  fileId: string;
  mimeType: string;
  size: number;
  fileName: string;
  createdAt: number;
  chunkCount?: number;
  chunkSize?: number;
}

interface SessionPayload {
  uid: string;
  role: 'user' | 'admin' | 'founder';
  iat: number;
  exp: number;
}

interface ClientSocketRecord {
  ws: WorkerWebSocket;
  uid: string;
  displayName: string;
  role: 'user' | 'admin' | 'founder';
  deviceId: string;
  connectedAt: number;
}

const SESSION_COOKIE = 'meetyou_session';

const DEFAULT_PRIVACY: PrivacySettings = {
  lastSeen: 'everyone',
  online: 'everyone',
  photo: 'everyone',
  about: 'everyone',
  links: 'contacts',
  status: 'everyone',
  readReceipts: true,
  groupInvites: 'everyone',
};

const DEFAULT_SITE_CONFIG: SiteConfig = {
  appName: 'MEET YOU',
  tagline: 'Be Private',
  logoUrl: '',
  accentColor: '#0284C7',
  primarySkyColor: '#87CEEB',
  navLabels: {
    updates: 'Contacts',
    calls: 'Calls',
    chats: 'Chats',
    settings: 'Settings',
  },
  heroTitle: 'Private messaging built for everyone.',
  heroSubtitle: 'Connect using your personal 10-digit MEET YOU Number with fast chats, groups, and HD calls.',
  welcomeBullets: [
    'Get your own 10-digit MEET YOU Number instantly when you create your account.',
    'Share messages, photos, videos, voice notes, stickers, and files cleanly with contacts and groups.',
    'Enjoy fast voice and video calls built to stay connected on both new and older devices.',
  ],
  termsText: [
    'MEET YOU Terms of Use',
    '1. Your Account: When you create a MEET YOU account, you receive a personal 10-digit MEET YOU Number that friends and teammates can use to reach you. Please keep your password, passcode lock, and two-step verification code private.',
    '2. Respectful Conduct: Please use MEET YOU responsibly. Harassment, impersonation, spam, illegal content, and abusive behavior are not allowed and may result in account suspension or removal.',
    '3. Your Content: You keep ownership of the photos, videos, voice notes, documents, and custom stickers you share on MEET YOU. Only share content you have permission to send.',
    '4. Official Updates & Groups: Official announcements come exclusively from the verified MEET YOU account. Group admins manage participation rules and membership within their groups.',
    '5. Service Availability: We may update features, apply safety limits, or pause service temporarily for maintenance to keep MEET YOU reliable for everyone.',
  ].join('\n\n'),
  privacyText: [
    'MEET YOU Privacy Policy',
    '1. Information We Collect: To create your account, we collect your chosen display name, optional password, and any profile photo or bio you decide to add.',
    '2. Connecting with People: Your 10-digit MEET YOU Number and QR code allow people you choose to add you as a contact, start a chat, or invite you to a group.',
    '3. Your Privacy Controls: Inside Settings > Privacy, you decide who can view your last seen, online status, profile photo, about bio, and read receipts, and you can block unwanted contacts anytime.',
    '4. Messaging & Media: Messages, media attachments, stickers, and voice notes are delivered so you and your recipients can view them seamlessly across your active sessions.',
    '5. Safety & Support: Reports and suspension appeals are reviewed carefully to keep the community safe and assist users when an account needs attention.',
  ].join('\n\n'),
  faqItems: [
    {
      id: 'faq_number',
      question: 'How do people find and add me on MEET YOU?',
      answer: 'Every account comes with a unique 10-digit MEET YOU Number and personal QR code. Share your number or let a friend scan your QR code inside Settings or New Chat > Add Contact.',
    },
    {
      id: 'faq_groups',
      question: 'How do I create or join a group?',
      answer: 'Tap the + button on the Chats screen and select Create Group or Join Group with an invite link or code.',
    },
    {
      id: 'faq_stickers',
      question: 'How can I turn my photos or videos into stickers?',
      answer: 'Open the sticker tray in any chat, tap Create Sticker, and choose either Photo Cutout or Video to Sticker.',
    },
    {
      id: 'faq_calls',
      question: 'Why are voice and video calls designed for slow connections?',
      answer: 'Calls automatically adapt video quality for lower-bandwidth networks and you can toggle Data Saver anytime during a call.',
    },
    {
      id: 'faq_official',
      question: 'How do I recognize the official MEET YOU account?',
      answer: 'Official messages always display the verified badge next to MEET YOU and appear right in your Chats list.',
    },
  ],
  customFeatures: [],
  officialBannerLink: 'https://meetyou.app',
  officialWelcomeTitle: 'Hi! Welcome to this official MEET YOU chat.',
  officialWelcomeBody: 'This is where you can get tips, see announcements, and hear about the newest features straight from us.\n\nOfficial chats from MEET YOU always carry a verified badge, and we will never ask for your password or passcode.',
  footerText: 'MEET YOU Private Communication Platform',
  customBannerText: '',
  maintenanceMode: false,
  maintenanceTitle: 'Scheduled Maintenance',
  maintenanceMessage: 'MEET YOU is undergoing scheduled maintenance.',
  adminSecretTapCount: 15,
  adminSecretTapTarget: 'app_name',
  reservedFeatures: {
    enabled: false,
    notes: 'Reserved unreleased feature staging store',
    flags: {},
  },
  allowRegistrations: true,
  allowGroupCreation: true,
  allowCalls: true,
  allowStatusPosting: false,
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

function illustratedStickerSvg(kind: string, motion?: 'pulse' | 'bounce' | 'spin' | 'wave'): string {
  const animWrapStart =
    motion === 'pulse'
      ? '<g transform-origin="110 110"><animateTransform attributeName="transform" type="scale" values="1;1.07;1" dur="1.1s" repeatCount="indefinite"/>'
      : motion === 'bounce'
        ? '<g transform-origin="110 110"><animateTransform attributeName="transform" type="translate" values="0,0;0,-10;0,0" dur="0.9s" repeatCount="indefinite"/>'
        : motion === 'spin'
          ? '<g transform-origin="110 110"><animateTransform attributeName="transform" type="rotate" values="-6 110 110;6 110 110;-6 110 110" dur="1.1s" repeatCount="indefinite"/>'
          : motion === 'wave'
            ? '<g transform-origin="110 110"><animateTransform attributeName="transform" type="rotate" values="-10 110 120;10 110 120;-10 110 120" dur="0.85s" repeatCount="indefinite"/>'
            : '<g>';

  let artwork = '';
  switch (kind) {
    case 'hey':
      artwork = `
        <circle cx="110" cy="116" r="76" fill="#FDE047" stroke="#FFFFFF" stroke-width="8"/>
        <circle cx="84" cy="100" r="9" fill="#1E293B"/>
        <circle cx="136" cy="100" r="9" fill="#1E293B"/>
        <circle cx="81" cy="97" r="3" fill="#FFFFFF"/>
        <circle cx="133" cy="97" r="3" fill="#FFFFFF"/>
        <ellipse cx="68" cy="118" rx="10" ry="6" fill="#FB7185" opacity="0.55"/>
        <ellipse cx="152" cy="118" rx="10" ry="6" fill="#FB7185" opacity="0.55"/>
        <path d="M84 128 Q110 154 136 128" fill="none" stroke="#1E293B" stroke-width="8" stroke-linecap="round"/>
        <path d="M168 68 C178 52 196 58 188 76 C183 88 171 95 162 92 Z" fill="#FBBF24" stroke="#FFFFFF" stroke-width="5"/>`;
      break;
    case 'hi':
      artwork = `
        <circle cx="110" cy="112" r="78" fill="#38BDF8" stroke="#FFFFFF" stroke-width="8"/>
        <path d="M74 98 Q86 84 98 98" fill="none" stroke="#0F172A" stroke-width="7" stroke-linecap="round"/>
        <path d="M122 98 Q134 84 146 98" fill="none" stroke="#0F172A" stroke-width="7" stroke-linecap="round"/>
        <path d="M82 124 Q110 156 138 124 Z" fill="#FFFFFF" stroke="#0F172A" stroke-width="6" stroke-linejoin="round"/>
        <circle cx="52" cy="48" r="10" fill="#FDE047"/>
        <circle cx="174" cy="54" r="7" fill="#F472B6"/>`;
      break;
    case 'omw':
      artwork = `
        <ellipse cx="110" cy="178" rx="64" ry="12" fill="#0F172A" opacity="0.18"/>
        <path d="M48 136 L142 74 L178 106 L94 166 Z" fill="#0EA5E9" stroke="#FFFFFF" stroke-width="7" stroke-linejoin="round"/>
        <circle cx="144" cy="96" r="14" fill="#FDE047" stroke="#FFFFFF" stroke-width="4"/>
        <path d="M32 108 L64 96 M24 128 L54 118 M40 148 L66 138" stroke="#38BDF8" stroke-width="7" stroke-linecap="round"/>`;
      break;
    case 'haha':
      artwork = `
        <circle cx="110" cy="112" r="78" fill="#FBBF24" stroke="#FFFFFF" stroke-width="8"/>
        <path d="M68 92 L92 102 L68 112" fill="none" stroke="#1E293B" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M152 92 L128 102 L152 112" fill="none" stroke="#1E293B" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M74 126 Q110 172 146 126 Z" fill="#EF4444" stroke="#1E293B" stroke-width="6" stroke-linejoin="round"/>
        <path d="M84 128 Q110 138 136 128" stroke="#FFFFFF" stroke-width="8" stroke-linecap="round"/>
        <path d="M48 112 C34 124 38 140 50 136 C56 134 56 122 48 112 Z" fill="#38BDF8"/>
        <path d="M172 112 C186 124 182 140 170 136 C164 134 164 122 172 112 Z" fill="#38BDF8"/>`;
      break;
    case 'cool':
      artwork = `
        <circle cx="110" cy="112" r="78" fill="#FDE047" stroke="#FFFFFF" stroke-width="8"/>
        <rect x="52" y="84" width="52" height="30" rx="8" fill="#0F172A" stroke="#FFFFFF" stroke-width="4"/>
        <rect x="116" y="84" width="52" height="30" rx="8" fill="#0F172A" stroke="#FFFFFF" stroke-width="4"/>
        <line x1="104" y1="95" x2="116" y2="95" stroke="#0F172A" stroke-width="6"/>
        <line x1="62" y1="92" x2="78" y2="106" stroke="#38BDF8" stroke-width="4" stroke-linecap="round"/>
        <line x1="126" y1="92" x2="142" y2="106" stroke="#38BDF8" stroke-width="4" stroke-linecap="round"/>
        <path d="M84 136 Q114 152 142 128" fill="none" stroke="#1E293B" stroke-width="7" stroke-linecap="round"/>`;
      break;
    case 'love':
      artwork = `
        <path d="M110 184 C110 184 32 136 32 80 C32 52 54 34 78 34 C94 34 104 44 110 56 C116 44 126 34 142 34 C166 34 188 52 188 80 C188 136 110 184 110 184 Z" fill="#F43F5E" stroke="#FFFFFF" stroke-width="8" stroke-linejoin="round"/>
        <circle cx="72" cy="70" r="10" fill="#FDA4AF" opacity="0.7"/>
        <path d="M86 106 Q110 130 134 106" fill="none" stroke="#FFFFFF" stroke-width="7" stroke-linecap="round"/>
        <circle cx="84" cy="90" r="6" fill="#FFFFFF"/>
        <circle cx="136" cy="90" r="6" fill="#FFFFFF"/>`;
      break;
    case 'thanks':
      artwork = `
        <circle cx="110" cy="112" r="80" fill="#10B981" stroke="#FFFFFF" stroke-width="8"/>
        <path d="M74 128 Q84 74 106 74 L106 122 L106 58 Q116 58 118 110 L122 66 Q132 68 130 116 L138 82 Q146 86 142 128 C140 156 80 158 74 128 Z" fill="#FDE68A" stroke="#064E3B" stroke-width="5" stroke-linejoin="round"/>
        <path d="M52 60 L60 44 L68 60 L84 68 L68 76 L60 92 L52 76 L36 68 Z" fill="#FDE047"/>`;
      break;
    case 'respect':
      artwork = `
        <circle cx="110" cy="112" r="78" fill="#1E3A8A" stroke="#FFFFFF" stroke-width="8"/>
        <path d="M74 108 L106 62 C112 52 124 58 120 72 L114 96 L152 96 C162 96 168 106 164 116 L154 148 C150 158 142 162 130 162 L84 162 L74 150 Z" fill="#FBBF24" stroke="#FFFFFF" stroke-width="5" stroke-linejoin="round"/>
        <rect x="52" y="106" width="24" height="56" rx="8" fill="#38BDF8" stroke="#FFFFFF" stroke-width="5"/>`;
      break;
    case 'sad':
      artwork = `
        <circle cx="110" cy="112" r="78" fill="#94A3B8" stroke="#FFFFFF" stroke-width="8"/>
        <path d="M72 96 Q84 106 96 96" fill="none" stroke="#0F172A" stroke-width="7" stroke-linecap="round"/>
        <path d="M124 96 Q136 106 148 96" fill="none" stroke="#0F172A" stroke-width="7" stroke-linecap="round"/>
        <path d="M84 142 Q110 120 136 142" fill="none" stroke="#0F172A" stroke-width="7" stroke-linecap="round"/>
        <path d="M76 112 C68 126 74 138 82 132 C88 128 84 118 76 112 Z" fill="#38BDF8"/>`;
      break;
    case 'wait':
      artwork = `
        <circle cx="110" cy="112" r="78" fill="#6366F1" stroke="#FFFFFF" stroke-width="8"/>
        <circle cx="110" cy="112" r="52" fill="#FFFFFF"/>
        <line x1="110" y1="112" x2="110" y2="76" stroke="#312E81" stroke-width="8" stroke-linecap="round"/>
        <line x1="110" y1="112" x2="138" y2="124" stroke="#F43F5E" stroke-width="7" stroke-linecap="round"/>
        <circle cx="110" cy="112" r="7" fill="#312E81"/>`;
      break;
    case 'fire':
      artwork = `
        <path d="M114 26 C140 58 168 82 168 124 C168 162 142 188 110 188 C78 188 52 162 52 124 C52 94 70 72 82 58 C82 78 96 84 102 72 C108 58 106 40 114 26 Z" fill="#F97316" stroke="#FFFFFF" stroke-width="8" stroke-linejoin="round"/>
        <path d="M112 88 C128 106 140 120 140 142 C140 162 126 174 110 174 C94 174 80 162 80 142 C80 122 96 106 112 88 Z" fill="#FDE047"/>`;
      break;
    case 'ok':
      artwork = `
        <circle cx="110" cy="112" r="78" fill="#0D9488" stroke="#FFFFFF" stroke-width="8"/>
        <path d="M72 114 L98 140 L152 84" fill="none" stroke="#FFFFFF" stroke-width="14" stroke-linecap="round" stroke-linejoin="round"/>`;
      break;
    case 'wave':
      artwork = `
        <circle cx="110" cy="112" r="80" fill="#0284C7" stroke="#FFFFFF" stroke-width="8"/>
        <path d="M76 132 C68 100 72 72 82 70 C90 68 92 94 94 104 L98 54 C106 50 112 58 112 102 L120 58 C128 56 134 64 130 106 L142 74 C150 76 152 88 144 126 C138 156 84 160 76 132 Z" fill="#FDE047" stroke="#0F172A" stroke-width="5" stroke-linejoin="round"/>
        <path d="M46 72 Q36 56 48 44 M174 72 Q184 56 172 44" fill="none" stroke="#BAE6FD" stroke-width="6" stroke-linecap="round"/>`;
      break;
    case 'heart_anim':
      artwork = `
        <path d="M110 184 C110 184 30 134 30 78 C30 48 54 30 80 30 C96 30 104 42 110 54 C116 42 124 30 140 30 C166 30 190 48 190 78 C190 134 110 184 110 184 Z" fill="#E11D48" stroke="#FFFFFF" stroke-width="8"/>
        <circle cx="70" cy="68" r="11" fill="#FECDD3" opacity="0.7"/>
        <path d="M160 40 L166 28 L172 40 L184 46 L172 52 L166 64 L160 52 L148 46 Z" fill="#FDE047"/>`;
      break;
    case 'rocket':
      artwork = `
        <circle cx="110" cy="112" r="82" fill="#0F172A" stroke="#38BDF8" stroke-width="8"/>
        <path d="M110 42 C134 68 140 104 132 138 L88 138 C80 104 86 68 110 42 Z" fill="#F8FAFC" stroke="#38BDF8" stroke-width="5"/>
        <circle cx="110" cy="94" r="14" fill="#0EA5E9" stroke="#0F172A" stroke-width="4"/>
        <path d="M88 122 L66 144 L88 142 Z M132 122 L154 144 L132 142 Z" fill="#F43F5E"/>
        <path d="M96 142 Q110 182 124 142 Z" fill="#F97316"/>`;
      break;
    case 'party':
    default:
      artwork = `
        <circle cx="110" cy="112" r="80" fill="#7C3AED" stroke="#FFFFFF" stroke-width="8"/>
        <polygon points="56,162 94,76 144,126" fill="#FBBF24" stroke="#FFFFFF" stroke-width="5" stroke-linejoin="round"/>
        <circle cx="144" cy="68" r="9" fill="#38BDF8"/>
        <circle cx="168" cy="96" r="8" fill="#F43F5E"/>
        <circle cx="118" cy="52" r="7" fill="#34D399"/>
        <path d="M148 110 Q168 118 174 136" fill="none" stroke="#FDE047" stroke-width="6" stroke-linecap="round"/>`;
      break;
  }

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 220 220" width="220" height="220">${animWrapStart}${artwork}</g></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

function buildDefaultStickers(): Record<string, StickerItem> {
  const now = 1700000000000;
  const defs: Array<{ id: string; name: string; packName: string; kind: string }> = [
    { id: 'stk_hey', name: 'Wave Smile', packName: 'Hi', kind: 'hey' },
    { id: 'stk_hi', name: 'Cheerful Hi', packName: 'Hi', kind: 'hi' },
    { id: 'stk_onmyway', name: 'Zooming', packName: 'Hi', kind: 'omw' },
    { id: 'stk_haha', name: 'Tears of Joy', packName: 'Haha', kind: 'haha' },
    { id: 'stk_lol', name: 'Cool Shades', packName: 'Haha', kind: 'cool' },
    { id: 'stk_love', name: 'Big Heart', packName: 'Love', kind: 'love' },
    { id: 'stk_thanks', name: 'High Five', packName: 'Love', kind: 'thanks' },
    { id: 'stk_respect', name: 'Thumbs Up', packName: 'Love', kind: 'respect' },
    { id: 'stk_sad', name: 'Sad Tear', packName: 'Sad', kind: 'sad' },
    { id: 'stk_wait', name: 'Clock', packName: 'Sad', kind: 'wait' },
    { id: 'stk_fire', name: 'Flame', packName: 'Wow', kind: 'fire' },
    { id: 'stk_ok', name: 'Checkmark', packName: 'Wow', kind: 'ok' },
  ];
  const map: Record<string, StickerItem> = {};
  for (const d of defs) {
    map[d.id] = {
      id: d.id,
      name: d.name,
      packName: d.packName,
      imageUrl: illustratedStickerSvg(d.kind),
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
    kind: string;
    motion: 'pulse' | 'bounce' | 'spin' | 'wave';
  }> = [
    { id: 'stk_gif_wave', name: 'Waving Hand', kind: 'wave', motion: 'wave' },
    { id: 'stk_gif_heart', name: 'Sparkle Heart', kind: 'heart_anim', motion: 'pulse' },
    { id: 'stk_gif_rocket', name: 'Rocket Boost', kind: 'rocket', motion: 'bounce' },
    { id: 'stk_gif_party', name: 'Party Popper', kind: 'party', motion: 'spin' },
  ];
  for (const a of animatedDefs) {
    map[a.id] = {
      id: a.id,
      name: a.name,
      packName: 'Motion Stickers',
      imageUrl: illustratedStickerSvg(a.kind, a.motion),
      creatorUid: 'system',
      creatorName: 'MEET YOU',
      isPublic: true,
      isBuiltIn: true,
      createdAt: now,
    };
  }
  return map;
}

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

// --- Encoding & Web Crypto Helpers ---
const encoder = new TextEncoder();
const decoder = new TextDecoder();

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(str: string): Uint8Array<ArrayBuffer> {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4);
  const binary = atob(padded);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function randomHex(byteCount = 16): string {
  const buf = new Uint8Array(byteCount);
  crypto.getRandomValues(buf);
  return bytesToHex(buf);
}

function randomInt(min: number, maxExclusive: number): number {
  const range = maxExclusive - min;
  const arr = new Uint32Array(1);
  crypto.getRandomValues(arr);
  return min + (arr[0] % range);
}

function timingSafeEqualStr(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function hashSecretPbkdf2(secret: string, saltHex?: string): Promise<{ salt: string; hash: string }> {
  const salt = saltHex || randomHex(16);
  const keyMaterial = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'PBKDF2' }, false, [
    'deriveBits',
  ]);
  const derived = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: encoder.encode(salt),
      iterations: 60000,
      hash: 'SHA-256',
    },
    keyMaterial,
    256,
  );
  return { salt, hash: `pbkdf2:${bytesToHex(new Uint8Array(derived))}` };
}

async function verifySecretPbkdf2(secret: string, salt: string, storedHash: string): Promise<boolean> {
  if (!secret || !salt || !storedHash) return false;
  if (storedHash.startsWith('pbkdf2:')) {
    const { hash } = await hashSecretPbkdf2(secret, salt);
    return timingSafeEqualStr(hash, storedHash);
  }
  return false;
}

async function signHmacToken(
  secret: string,
  uid: string,
  role: 'user' | 'admin' | 'founder',
  ttlMs = 14 * 24 * 60 * 60 * 1000,
): Promise<string> {
  const payload = toBase64Url(
    encoder.encode(JSON.stringify({ uid, role, iat: Date.now(), exp: Date.now() + ttlMs })),
  );
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = await crypto.subtle.sign('HMAC', key, encoder.encode(payload));
  return `${payload}.${toBase64Url(new Uint8Array(sig))}`;
}

async function verifyHmacToken(secret: string, token: string): Promise<SessionPayload | null> {
  if (!token) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  try {
    const key = await crypto.subtle.importKey(
      'raw',
      encoder.encode(secret),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['verify'],
    );
    const sigBytes = fromBase64Url(sig);
    const valid = await crypto.subtle.verify('HMAC', key, sigBytes, encoder.encode(payload));
    if (!valid) return null;
    const parsed = JSON.parse(decoder.decode(fromBase64Url(payload))) as SessionPayload;
    if (!parsed || typeof parsed.uid !== 'string' || typeof parsed.exp !== 'number') return null;
    if (parsed.exp <= Date.now()) return null;
    return parsed;
  } catch {
    return null;
  }
}

function normalizeDigits(raw: string): string {
  return raw.replace(/\D/g, '');
}

function slugifyUsername(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, '')
    .slice(0, 18);
  return base.length >= 2 ? base : `member${randomInt(100, 999)}`;
}

function sanitizeUser(u: StoredUser): UserProfile {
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

function parseCookies(req: Request): Record<string, string> {
  const header = req.headers.get('cookie') || '';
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

function extractToken(req: Request): { token: string; fromHeader: boolean } {
  const authHeader = req.headers.get('authorization') || '';
  if (authHeader.startsWith('Bearer ')) {
    const t = authHeader.slice('Bearer '.length).trim();
    if (t) return { token: t, fromHeader: true };
  }
  const cookies = parseCookies(req);
  return { token: cookies[SESSION_COOKIE] || '', fromHeader: false };
}

function buildCookieHeader(req: Request, token: string, clear = false): string {
  const isHttps =
    req.url.startsWith('https://') ||
    (req.headers.get('x-forwarded-proto') || '').toLowerCase().includes('https');
  const parts = [
    `${SESSION_COOKIE}=${clear ? '' : encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${clear ? 0 : 14 * 24 * 60 * 60}`,
  ];
  if (isHttps) {
    parts.push('SameSite=None', 'Secure', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  return parts.join('; ');
}

function corsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get('origin');
  if (!origin) return {};
  return {
    'Access-Control-Allow-Origin': origin,
    Vary: 'Origin',
    'Access-Control-Allow-Credentials': 'true',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Requested-With',
  };
}

function jsonResponse(
  req: Request,
  data: unknown,
  status = 200,
  extraHeaders?: Record<string, string>,
): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...corsHeaders(req),
      ...(extraHeaders || {}),
    },
  });
}

async function readJsonBody(req: Request): Promise<Record<string, unknown>> {
  try {
    const text = await req.text();
    if (!text) return {};
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

const OFFICIAL_MEETYOU_UID = 'meetyou_official';
const OFFICIAL_MEETYOU_NUMBER = '1000000000';

// --- Durable Object Persistent State + WebSocket Hub ---
export class MeetYouStoreDO {
  private state: DOState;
  private env: WorkerEnv;
  private initialized = false;
  private startedAt = Date.now();
  private sessionSecret = '';

  private siteConfig: SiteConfig = { ...DEFAULT_SITE_CONFIG };
  private founderCredential: FounderCredentialRecord | null = null;
  private users: Record<string, StoredUser> = {};
  private contacts: Record<string, ContactItem[]> = {};
  private favourites: Record<string, string[]> = {};
  private blocked: Record<string, BlockedUser[]> = {};
  private starred: Record<string, StarredMessage[]> = {};
  private conversations: Record<string, StoredConversation> = {};
  private chatPrefs: Record<string, StoredChatPrefs> = {};
  private groupInvites: Record<string, GroupInviteRecord> = {};
  private statuses: Record<string, StatusUpdate> = {};
  private calls: Record<string, CallRecord> = {};
  private scheduledCalls: Record<string, ScheduledCallItem> = {};
  private scheduledMessages: Record<string, ScheduledMessageItem[]> = {};
  private stickers: Record<string, StickerItem> = buildDefaultStickers();
  private notifications: Record<string, NotificationItem[]> = {};
  private reports: Record<string, ReportRecord> = {};
  private announcements: Record<string, Announcement> = {};
  private auditLogs: AuditLog[] = [];
  private activityFeed: ActivityEvent[] = [];
  private officialBroadcastHistory: OfficialBroadcastDrop[] = [];
  private messagesCache: Map<string, ChatMessage[]> = new Map();
  private groupSlowModeLastPost: Map<string, number> = new Map();

  private userSockets = new Map<string, Set<ClientSocketRecord>>();
  private callMetrics = { activeCalls: 0, totalSignaled: 0, failedSignals: 0 };
  private pendingCallOffers = new Map<
    string,
    {
      callId: string;
      callerId: string;
      calleeId: string;
      offerPayload: Record<string, unknown>;
      candidates: Array<{ fromUid: string; candidate: unknown }>;
      expiresAt: number;
    }
  >();
  private pendingCallSignals = new Map<string, Array<{ payload: Record<string, unknown>; expiresAt: number }>>();

  private pruneExpiredCallQueues(now = Date.now()): void {
    for (const [cid, entry] of this.pendingCallOffers.entries()) {
      if (entry.expiresAt <= now) this.pendingCallOffers.delete(cid);
    }
    for (const [uid, items] of this.pendingCallSignals.entries()) {
      const active = items.filter((item) => item.expiresAt > now);
      if (active.length === 0) this.pendingCallSignals.delete(uid);
      else if (active.length !== items.length) this.pendingCallSignals.set(uid, active);
    }
  }

  private queuePendingCallSignal(targetUid: string, payload: Record<string, unknown>, ttlMs = 65_000): void {
    this.pruneExpiredCallQueues();
    const list = this.pendingCallSignals.get(targetUid) || [];
    list.push({ payload, expiresAt: Date.now() + ttlMs });
    if (list.length > 64) list.splice(0, list.length - 64);
    this.pendingCallSignals.set(targetUid, list);
  }

  constructor(state: DOState, env: WorkerEnv) {
    this.state = state;
    this.env = env;
  }

  private async ensureOfficialAccount(persist = false): Promise<StoredUser> {
    const existing = this.users[OFFICIAL_MEETYOU_UID];
    const cfg = this.siteConfig || DEFAULT_SITE_CONFIG;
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
      if (dirty) {
        existing.updatedAt = now;
        if (persist) await this.state.storage.put('users', this.users);
      }
      return existing;
    }

    const { salt, hash } = await hashSecretPbkdf2(randomHex(24));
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
      qrToken: randomHex(8),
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
    this.users[OFFICIAL_MEETYOU_UID] = official;
    if (persist) await this.state.storage.put('users', this.users);
    return official;
  }

  private async ensureLoaded(): Promise<void> {
    if (this.initialized) return;
    await this.state.blockConcurrencyWhile(async () => {
      if (this.initialized) return;
      const st = this.state.storage;
    const [
        cfg,
        founder,
        secret,
        users,
        contacts,
        favourites,
        blocked,
        starred,
        conversations,
        chatPrefs,
        groupInvites,
        statuses,
        calls,
        scheduledCalls,
        scheduledMessages,
        stickers,
        notifications,
        reports,
        announcements,
        auditLogs,
        activityFeed,
        officialDrops,
      ] = await Promise.all([
        st.get<SiteConfig>('meta:cfg'),
        st.get<FounderCredentialRecord | null>('meta:founder'),
        st.get<string>('meta:secret'),
        st.get<Record<string, StoredUser>>('users'),
        st.get<Record<string, ContactItem[]>>('contacts'),
        st.get<Record<string, string[]>>('favourites'),
        st.get<Record<string, BlockedUser[]>>('blocked'),
        st.get<Record<string, StarredMessage[]>>('starred'),
        st.get<Record<string, StoredConversation>>('conversations'),
        st.get<Record<string, StoredChatPrefs>>('chatPrefs'),
        st.get<Record<string, GroupInviteRecord>>('groupInvites'),
        st.get<Record<string, StatusUpdate>>('statuses'),
        st.get<Record<string, CallRecord>>('calls'),
        st.get<Record<string, ScheduledCallItem>>('scheduledCalls'),
        st.get<Record<string, ScheduledMessageItem[]>>('scheduledMessages'),
        st.get<Record<string, StickerItem>>('stickers'),
        st.get<Record<string, NotificationItem[]>>('notifications'),
        st.get<Record<string, ReportRecord>>('reports'),
        st.get<Record<string, Announcement>>('announcements'),
        st.get<AuditLog[]>('auditLogs'),
        st.get<ActivityEvent[]>('activityFeed'),
        st.get<OfficialBroadcastDrop[]>('meta:officialDrops'),
      ]);

      this.siteConfig = { ...DEFAULT_SITE_CONFIG, ...(cfg || {}) };
      if (
        !this.siteConfig.termsText ||
        this.siteConfig.termsText.includes('Permanent Account Persistence') ||
        this.siteConfig.termsText.includes('ECDH P-256')
      ) {
        this.siteConfig.termsText = DEFAULT_SITE_CONFIG.termsText;
      }
      if (
        !this.siteConfig.privacyText ||
        this.siteConfig.privacyText.includes('Zero-Phone / Zero-Email Architecture') ||
        this.siteConfig.privacyText.includes('Permanent Storage & Founder Governance')
      ) {
        this.siteConfig.privacyText = DEFAULT_SITE_CONFIG.privacyText;
      }
      if (!Array.isArray(this.siteConfig.faqItems) || this.siteConfig.faqItems.length === 0) {
        this.siteConfig.faqItems = DEFAULT_SITE_CONFIG.faqItems;
      }
      if (!Array.isArray(this.siteConfig.customFeatures)) {
        this.siteConfig.customFeatures = [];
      }
      if (
        !this.siteConfig.navLabels ||
        this.siteConfig.navLabels.updates === 'Updates' ||
        this.siteConfig.navLabels.updates === 'Groups'
      ) {
        this.siteConfig.navLabels = {
          ...(DEFAULT_SITE_CONFIG.navLabels!),
          ...(this.siteConfig.navLabels || {}),
          updates: 'Contacts',
        };
      }
      this.founderCredential = founder || null;
      this.sessionSecret =
        this.env.SESSION_SECRET ||
        this.env.FOUNDER_SESSION_SECRET ||
        secret ||
        `${randomHex(24)}${randomHex(24)}`;
      if (!secret && !this.env.SESSION_SECRET && !this.env.FOUNDER_SESSION_SECRET) {
        await st.put('meta:secret', this.sessionSecret);
      }

      this.users = users || {};
      this.contacts = contacts || {};
      this.favourites = favourites || {};
      this.blocked = blocked || {};
      this.starred = starred || {};
      this.conversations = conversations || {};
      this.chatPrefs = chatPrefs || {};
      this.groupInvites = groupInvites || {};
      this.statuses = statuses || {};
      this.calls = calls || {};
      this.scheduledCalls = scheduledCalls || {};
      this.scheduledMessages = scheduledMessages || {};
      const loadedStickers: Record<string, StickerItem> = { ...(stickers || {}) };
      for (const stItem of Object.values(loadedStickers)) {
        if (stItem && (stItem.packName === 'Animated GIF' || stItem.packName === 'GIF')) {
          stItem.packName = 'Video Stickers';
        }
        if (stItem?.imageUrl && stItem.imageUrl.includes('%3EGIF%3C')) {
          stItem.imageUrl = stItem.imageUrl.replace(/%3EGIF%3C/g, '%3EVID%3C');
        }
      }
      this.stickers = { ...loadedStickers, ...buildDefaultStickers() };
      this.notifications = notifications || {};
      this.reports = reports || {};
      this.announcements = announcements || {};
      this.auditLogs = Array.isArray(auditLogs) ? auditLogs : [];
      this.activityFeed = Array.isArray(activityFeed) ? activityFeed : [];
      this.officialBroadcastHistory = Array.isArray(officialDrops) ? officialDrops : [];
      await this.ensureOfficialAccount(true);
      await this.ensureOfficialBroadcastHistory();
      this.initialized = true;
    });
  }

  private async ensureOfficialBroadcastHistory(): Promise<OfficialBroadcastDrop[]> {
    if (this.officialBroadcastHistory.length === 0) {
      const reconstructed: OfficialBroadcastDrop[] = [];
      const seenKey = new Set<string>();
      for (const conv of Object.values(this.conversations)) {
        if (conv.type !== 'direct' || !conv.members?.[OFFICIAL_MEETYOU_UID]) continue;
        const msgs = await this.getMessages(conv.id);
        for (const m of msgs) {
          if (m.senderId !== OFFICIAL_MEETYOU_UID || m.deletedForAll) continue;
          const k = `${m.createdAt || 0}__${m.text || ''}__${m.mediaUrl || ''}`;
          if (seenKey.has(k)) continue;
          seenKey.add(k);
          const dropId = m.officialDropId || `drop_${randomHex(5)}`;
          m.officialDropId = dropId;
          reconstructed.push({
            id: dropId,
            text: m.text || undefined,
            mediaUrl: m.mediaUrl || undefined,
            mediaType: m.type === 'video' ? 'video' : m.type === 'image' ? 'image' : undefined,
            createdAt: m.createdAt || Date.now(),
            deleted: false,
          });
        }
      }
      if (reconstructed.length > 0) {
        reconstructed.sort((a, b) => a.createdAt - b.createdAt);
        this.officialBroadcastHistory = reconstructed;
        await this.state.storage.put('meta:officialDrops', this.officialBroadcastHistory);
      }
    }
    return this.officialBroadcastHistory;
  }

  private async seedOfficialDropsForUser(user: StoredUser): Promise<void> {
    if (!user || user.uid === OFFICIAL_MEETYOU_UID || user.accountStatus !== 'active') return;
    const official = await this.ensureOfficialAccount(true);
    const drops = (await this.ensureOfficialBroadcastHistory()).filter((d) => !d.deleted);
    if (drops.length === 0) return;

    let conv = Object.values(this.conversations).find(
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
      this.conversations[convId] = conv;
    }

    const list = await this.getMessages(conv.id);
    const existingDropIds = new Set(list.map((m) => m.officialDropId).filter((v): v is string => Boolean(v)));
    let seededCount = 0;
    let lastPreview = conv.lastMessageText || '';
    let lastTs = conv.lastMessageAt || firstTs;

    for (const drop of drops) {
      if (existingDropIds.has(drop.id)) continue;
      list.push({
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
      });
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
      const existingPref = this.chatPrefs[prefKey] || {
        pinned: false,
        archived: false,
        muted: false,
        unreadCount: 0,
      };
      this.chatPrefs[prefKey] = {
        ...existingPref,
        archived: false,
        unreadCount: (existingPref.unreadCount || 0) + seededCount,
      };
      await Promise.all([
        this.saveMessages(conv.id, list),
        this.state.storage.put('conversations', this.conversations),
        this.state.storage.put('chatPrefs', this.chatPrefs),
      ]);
    }
  }

  private async flushDueScheduledMessages(filterConvId?: string): Promise<number> {
    const now = Date.now();
    const convIds = filterConvId ? [filterConvId] : Object.keys(this.scheduledMessages);
    let delivered = 0;

    for (const cid of convIds) {
      const queue = this.scheduledMessages[cid];
      if (!Array.isArray(queue) || queue.length === 0) continue;
      const due = queue.filter((q) => q.scheduledAt <= now).sort((a, b) => a.scheduledAt - b.scheduledAt);
      if (due.length === 0) continue;
      this.scheduledMessages[cid] = queue.filter((q) => q.scheduledAt > now);

      const conv = this.conversations[cid];
      if (!conv || conv.status !== 'active') continue;
      const msgs = await this.getMessages(cid);

      for (const item of due) {
        const sender = this.users[item.senderId];
        const timerSec = conv.disappearingSec || sender?.defaultDisappearingSec || this.siteConfig.defaultDisappearingSec || 0;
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
          expiresAt: timerSec > 0 ? now + timerSec * 1000 : null,
          reactions: {},
          pinned: false,
          deletedForAll: false,
          deliveryStatus: 'sent',
          createdAt: now,
          updatedAt: now,
        };
        msgs.push(msg);

        const preview = (msg.text || msg.mediaName || `[${msg.type}]`).slice(0, 90);
        conv.lastMessageText = preview;
        conv.lastMessageSenderId = item.senderId;
        conv.lastMessageAt = now;
        conv.updatedAt = now;

        const recipients = Object.keys(conv.members || {}).filter((u) => u !== item.senderId);
        for (const targetUid of recipients) {
          const prefKey = `${targetUid}__${cid}`;
          const existing = this.chatPrefs[prefKey] || { pinned: false, archived: false, muted: false, unreadCount: 0 };
          this.chatPrefs[prefKey] = {
            ...existing,
            archived: false,
            unreadCount: (existing.unreadCount || 0) + 1,
          };
          this.sendToUser(targetUid, { event: 'chat:message', convId: cid, message: msg, senderId: item.senderId });
          if (!existing.muted && !msg.silent) {
            await this.pushUserNotification(targetUid, {
              senderId: item.senderId,
              type: 'message',
              title: conv.type === 'group' ? `${conv.title}: ${msg.senderName}` : msg.senderName || 'Message',
              body: preview,
              refId: cid,
            });
          }
        }
        this.sendToUser(item.senderId, { event: 'chat:message', convId: cid, message: msg, senderId: item.senderId });
        this.sendToUser(item.senderId, { event: 'chat:scheduled-updated', convId: cid });
        delivered++;
      }
      await this.saveMessages(cid, msgs);
    }

    if (delivered > 0) {
      await Promise.all([
        this.state.storage.put('scheduledMessages', this.scheduledMessages),
        this.state.storage.put('conversations', this.conversations),
        this.state.storage.put('chatPrefs', this.chatPrefs),
      ]);
    }
    return delivered;
  }

  private async getMessages(convId: string): Promise<ChatMessage[]> {
    const cached = this.messagesCache.get(convId);
    if (cached) return cached;
    const loaded = (await this.state.storage.get<ChatMessage[]>(`msgs:${convId}`)) || [];
    this.messagesCache.set(convId, loaded);
    return loaded;
  }

  private async saveMessages(convId: string, list: ChatMessage[]): Promise<void> {
    this.messagesCache.set(convId, list);
    await this.state.storage.put(`msgs:${convId}`, list);
  }

  private generateUniquePrivateNumber(): string {
    const used = new Set(Object.values(this.users).map((u) => u.privateNumber));
    for (let i = 0; i < 1000; i++) {
      const first = randomInt(2, 10);
      const rest = String(randomInt(0, 1_000_000_000)).padStart(9, '0');
      const candidate = `${first}${rest}`;
      if (!used.has(candidate)) return candidate;
    }
    return `${randomInt(2, 10)}${String(Date.now()).slice(-9)}`;
  }

  private generateUniqueUsername(displayName: string, excludeUid?: string): string {
    const base = slugifyUsername(displayName);
    const used = new Set(
      Object.values(this.users)
        .filter((u) => u.uid !== excludeUid)
        .map((u) => u.usernameLower),
    );
    if (!used.has(base)) return base;
    for (let i = 0; i < 500; i++) {
      const candidate = `${base}${randomInt(10, 9999)}`;
      if (!used.has(candidate)) return candidate;
    }
    return `${base}${Date.now().toString().slice(-4)}`;
  }

  private sendToUser(uid: string, payload: Record<string, unknown>, exclude?: WorkerWebSocket): number {
    const set = this.userSockets.get(uid);
    if (!set || set.size === 0) return 0;
    const raw = JSON.stringify(payload);
    let sent = 0;
    for (const client of set) {
      if (client.ws !== exclude) {
        try {
          client.ws.send(raw);
          sent++;
        } catch {
          // ignore broken socket
        }
      }
    }
    return sent;
  }

  private sendToAdmins(payload: Record<string, unknown>): void {
    const raw = JSON.stringify(payload);
    for (const [uid, set] of this.userSockets.entries()) {
      const u = this.users[uid];
      if (!u || (u.role !== 'admin' && u.role !== 'founder')) continue;
      for (const client of set) {
        try {
          client.ws.send(raw);
        } catch {
          // ignore
        }
      }
    }
  }

  private broadcastAll(payload: Record<string, unknown>, excludeUid?: string): void {
    const raw = JSON.stringify(payload);
    for (const [uid, set] of this.userSockets.entries()) {
      if (excludeUid && uid === excludeUid) continue;
      for (const client of set) {
        try {
          client.ws.send(raw);
        } catch {
          // ignore
        }
      }
    }
  }

  private async addAuditLog(
    actor: StoredUser,
    action: string,
    targetType: string,
    targetId: string,
    details = '',
  ): Promise<void> {
    this.auditLogs.unshift({
      id: crypto.randomUUID(),
      actorUid: actor.uid,
      actorEmail: actor.email || actor.displayName,
      actorRole: actor.role === 'founder' ? 'founder' : 'admin',
      action,
      targetType,
      targetId,
      details,
      createdAt: Date.now(),
    });
    if (this.auditLogs.length > 500) this.auditLogs.length = 500;
    await this.state.storage.put('auditLogs', this.auditLogs);
  }

  private async recordActivity(
    category: ActivityEvent['category'],
    actorUid: string,
    actorName: string,
    summary: string,
    targetId?: string,
    detail?: string,
  ): Promise<void> {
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
    this.activityFeed.unshift(evt);
    if (this.activityFeed.length > 400) this.activityFeed.length = 400;
    this.sendToAdmins({ event: 'admin:activity', activity: evt });
    await this.state.storage.put('activityFeed', this.activityFeed);
  }

  private async pushUserNotification(
    uid: string,
    notif: Omit<NotificationItem, 'id' | 'uid' | 'read' | 'createdAt'>,
  ): Promise<void> {
    if (!this.notifications[uid]) this.notifications[uid] = [];
    const item: NotificationItem = {
      id: crypto.randomUUID(),
      uid,
      read: false,
      createdAt: Date.now(),
      ...notif,
    };
    this.notifications[uid].unshift(item);
    if (this.notifications[uid].length > 150) this.notifications[uid].length = 150;
    this.sendToUser(uid, { event: 'notification:new', notification: item });
    await this.state.storage.put('notifications', this.notifications);
  }

  private async buildUserChatPointers(uid: string): Promise<UserChatPointer[]> {
    const list: UserChatPointer[] = [];
    for (const conv of Object.values(this.conversations)) {
      if (conv.status !== 'active') continue;
      if (!conv.members || !conv.members[uid]) continue;
      const prefKey = `${uid}__${conv.id}`;
      const prefs = this.chatPrefs[prefKey] || {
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
          const peer = this.users[otherUid];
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
            const self = this.users[uid];
            peerUid = uid;
            title = 'Saved Messages';
            photoURL = self?.photoURL || '';
            peerNumber = self?.privateNumber;
            peerVerified = Boolean(self?.verified);
          }
        }
      const convMsgs = await this.getMessages(conv.id);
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

  private async authenticateRequest(
    req: Request,
  ): Promise<{ user: StoredUser; token: string } | { error: Response }> {
    const { token, fromHeader } = extractToken(req);
    if (!token) {
      return { error: jsonResponse(req, { error: 'Unauthorized: Sign in required.' }, 401) };
    }
    if (req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'OPTIONS' && !fromHeader) {
      if (req.headers.get('x-requested-with') !== 'MeetYouWeb') {
        const origin = req.headers.get('origin');
        const host = (req.headers.get('x-forwarded-host') || req.headers.get('host') || '').split(':')[0];
        let sameOrigin = false;
        if (origin && host) {
          try {
            sameOrigin = new URL(origin).hostname === host;
          } catch {
            sameOrigin = false;
          }
        }
        if (!sameOrigin) {
          return { error: jsonResponse(req, { error: 'Blocked by CSRF check.' }, 403) };
        }
      }
    }
    const decoded = await verifyHmacToken(this.sessionSecret, token);
    if (!decoded) {
      return { error: jsonResponse(req, { error: 'Session expired. Please sign in again.' }, 401) };
    }
    const user = this.users[decoded.uid];
    if (!user) {
      return { error: jsonResponse(req, { error: 'Account no longer exists.' }, 401) };
    }
    if (user.accountStatus === 'banned' || user.accountStatus === 'suspended') {
      return {
        error: jsonResponse(req, { error: `Account is ${user.accountStatus}. Contact an administrator.` }, 403),
      };
    }
    if (this.siteConfig.maintenanceMode && user.role === 'user') {
      return {
        error: jsonResponse(
          req,
          {
            error: this.siteConfig.maintenanceMessage || 'Platform is currently undergoing scheduled maintenance.',
            maintenanceMode: true,
          },
          503,
        ),
      };
    }
    return { user, token };
  }

  private async removeUserEverywhere(uid: string): Promise<void> {
    delete this.users[uid];
    delete this.contacts[uid];
    delete this.blocked[uid];
    delete this.starred[uid];
    delete this.notifications[uid];
    for (const ownerUid of Object.keys(this.contacts)) {
      this.contacts[ownerUid] = (this.contacts[ownerUid] || []).filter((c) => c.contactUid !== uid);
    }
    for (const ownerUid of Object.keys(this.blocked)) {
      this.blocked[ownerUid] = (this.blocked[ownerUid] || []).filter((b) => b.blockedUid !== uid);
    }
    for (const key of Object.keys(this.chatPrefs)) {
      if (key.startsWith(`${uid}__`)) delete this.chatPrefs[key];
    }
    for (const conv of Object.values(this.conversations)) {
      if (conv.members && conv.members[uid]) {
        delete conv.members[uid];
        conv.memberCount = Object.keys(conv.members).length;
        if (conv.type === 'direct' || conv.memberCount === 0) conv.status = 'removed';
      }
    }
    for (const [statusId, st] of Object.entries(this.statuses)) {
      if (st.uid === uid) delete this.statuses[statusId];
    }
    const sockets = this.userSockets.get(uid);
    if (sockets) {
      for (const s of sockets) {
        try {
          s.ws.close(4003, 'Account removed');
        } catch {
          // ignore
        }
      }
      this.userSockets.delete(uid);
    }
    await Promise.all([
      this.state.storage.put('users', this.users),
      this.state.storage.put('contacts', this.contacts),
      this.state.storage.put('blocked', this.blocked),
      this.state.storage.put('starred', this.starred),
      this.state.storage.put('notifications', this.notifications),
      this.state.storage.put('chatPrefs', this.chatPrefs),
      this.state.storage.put('conversations', this.conversations),
      this.state.storage.put('statuses', this.statuses),
    ]);
  }

  private handleWebSocketUpgrade(req: Request): Response {
    const pair = new WebSocketPair();
    const [client, server] = [pair[0], pair[1]];
    server.accept();

    let clientRecord: ClientSocketRecord | null = null;
    const authTimer = setTimeout(() => {
      if (!clientRecord) {
        try {
          server.close(4001, 'Authentication timeout');
        } catch {
          // ignore
        }
      }
    }, 10000);

    server.addEventListener('message', async (evt) => {
      await this.ensureLoaded();
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(typeof evt.data === 'string' ? evt.data : decoder.decode(evt.data as ArrayBuffer));
      } catch {
        return;
      }

      if (msg.event === 'auth') {
        const token = typeof msg.token === 'string' ? msg.token : '';
        const deviceId = typeof msg.deviceId === 'string' ? msg.deviceId.slice(0, 64) : crypto.randomUUID();
        const decoded = await verifyHmacToken(this.sessionSecret, token);
        const user = decoded ? this.users[decoded.uid] : undefined;
        if (!decoded || !user || user.accountStatus === 'banned' || user.accountStatus === 'suspended') {
          server.close(4003, 'Invalid authentication token');
          return;
        }
        clearTimeout(authTimer);
        if (clientRecord) {
          this.userSockets.get(clientRecord.uid)?.delete(clientRecord);
        }
        clientRecord = {
          ws: server,
          uid: user.uid,
          displayName: user.displayName,
          role: user.role,
          deviceId,
          connectedAt: Date.now(),
        };
        if (!this.userSockets.has(user.uid)) {
          this.userSockets.set(user.uid, new Set());
        }
        this.userSockets.get(user.uid)!.add(clientRecord);
        user.isOnline = true;
        user.lastSeen = Date.now();
        server.send(
          JSON.stringify({
            event: 'auth:ok',
            uid: user.uid,
            onlineUids: Array.from(this.userSockets.keys()),
          }),
        );
        this.pruneExpiredCallQueues();
        for (const [cid, entry] of this.pendingCallOffers.entries()) {
          if (entry.calleeId === user.uid) {
            server.send(JSON.stringify(entry.offerPayload));
            for (const cand of entry.candidates) {
              server.send(
                JSON.stringify({
                  event: 'call:ice-candidate',
                  callId: entry.callId,
                  fromUid: cand.fromUid,
                  candidate: cand.candidate,
                }),
              );
            }
            this.pendingCallOffers.delete(cid);
          }
        }
        const queuedSignals = this.pendingCallSignals.get(user.uid);
        if (queuedSignals && queuedSignals.length > 0) {
          for (const item of queuedSignals) server.send(JSON.stringify(item.payload));
          this.pendingCallSignals.delete(user.uid);
        }
        this.broadcastAll({ event: 'presence:update', uid: user.uid, isOnline: true }, user.uid);
        return;
      }

      if (!clientRecord) {
        server.send(JSON.stringify({ event: 'error', error: 'Unauthenticated socket' }));
        return;
      }
      const uid = clientRecord.uid;
      switch (msg.event) {
        case 'ping':
          server.send(JSON.stringify({ event: 'pong', ts: Date.now() }));
          break;
        case 'chat:message': {
          const recipientUids = Array.isArray(msg.recipientUids)
            ? msg.recipientUids.filter((r): r is string => typeof r === 'string')
            : [];
          const payload = { event: 'chat:message', convId: msg.convId, message: msg.message, senderId: uid };
          for (const targetUid of recipientUids) this.sendToUser(targetUid, payload, server);
          this.sendToUser(uid, payload, server);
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
            if (targetUid !== uid) this.sendToUser(targetUid, payload);
          }
          break;
        }
        case 'chat:receipt': {
          const targetUid = typeof msg.targetUid === 'string' ? msg.targetUid : '';
          if (targetUid) {
            this.sendToUser(targetUid, {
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
          for (const targetUid of recipientUids) this.sendToUser(targetUid, payload, server);
          this.sendToUser(uid, payload, server);
          break;
        }
        case 'call:offer': {
          const calleeId = typeof msg.calleeId === 'string' ? msg.calleeId : '';
          const callId = typeof msg.callId === 'string' ? msg.callId : '';
          if (!calleeId || !callId) return;
          if (calleeId === uid || msg.convId === `dm_${uid}_${uid}`) {
            server.send(
              JSON.stringify({
                event: 'call:unavailable',
                callId,
                calleeId,
                reason: 'Calls are not available in Saved Messages',
              }),
            );
            return;
          }
          this.callMetrics.totalSignaled++;
          const targetUser = this.users[calleeId];
          if (
            !targetUser ||
            targetUser.accountStatus === 'banned' ||
            targetUser.accountStatus === 'suspended' ||
            targetUser.uid === OFFICIAL_MEETYOU_UID ||
            targetUser.isOfficialSystemAccount
          ) {
            this.callMetrics.failedSignals++;
            server.send(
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
          const delivered = this.sendToUser(calleeId, offerPayload);
          if (delivered === 0) {
            this.pendingCallOffers.set(callId, {
              callId,
              callerId: uid,
              calleeId,
              offerPayload,
              candidates: [],
              expiresAt: Date.now() + 65_000,
            });
            await this.pushUserNotification(calleeId, {
              senderId: uid,
              type: 'call_incoming',
              title: `Incoming ${offerPayload.callType === 'video' ? 'video' : 'voice'} call`,
              body: `${String(offerPayload.callerName || clientRecord.displayName)} is calling you`,
              refId: callId,
            });
            server.send(
              JSON.stringify({
                event: 'call:waking',
                callId,
                calleeId,
                reason: 'Ringing recipient...',
              }),
            );
          } else {
            this.callMetrics.activeCalls++;
          }
          break;
        }
        case 'call:ringing': {
          const callerId = typeof msg.callerId === 'string' ? msg.callerId : '';
          if (callerId) {
            const payload = { event: 'call:ringing', callId: msg.callId, byUid: uid };
            if (this.sendToUser(callerId, payload) === 0) this.queuePendingCallSignal(callerId, payload, 15_000);
          }
          break;
        }
        case 'call:answer': {
          const callerId = typeof msg.callerId === 'string' ? msg.callerId : '';
          const callId = typeof msg.callId === 'string' ? msg.callId : '';
          if (callId) this.pendingCallOffers.delete(callId);
          if (callerId) {
            const payload = { event: 'call:answer', callId, calleeId: uid, sdp: msg.sdp };
            if (this.sendToUser(callerId, payload) === 0) this.queuePendingCallSignal(callerId, payload);
          }
          this.sendToUser(uid, { event: 'call:answered-elsewhere', callId }, server);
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
            if (this.sendToUser(targetUid, payload) === 0) {
              const pendingOffer = callId ? this.pendingCallOffers.get(callId) : undefined;
              if (pendingOffer && pendingOffer.calleeId === targetUid) {
                pendingOffer.candidates.push({ fromUid: uid, candidate: msg.candidate });
              } else {
                this.queuePendingCallSignal(targetUid, payload);
              }
            }
          }
          break;
        }
        case 'call:renegotiate':
        case 'call:renegotiate-answer': {
          const targetUid = typeof msg.targetUid === 'string' ? msg.targetUid : '';
          if (targetUid && msg.sdp) {
            const payload = { event: msg.event, callId: msg.callId, fromUid: uid, sdp: msg.sdp };
            if (this.sendToUser(targetUid, payload) === 0) this.queuePendingCallSignal(targetUid, payload);
          }
          break;
        }
        case 'call:reject':
        case 'call:busy':
        case 'call:end': {
          const targetUid = typeof msg.targetUid === 'string' ? msg.targetUid : '';
          const callId = typeof msg.callId === 'string' ? msg.callId : '';
          if (callId) this.pendingCallOffers.delete(callId);
          if (this.callMetrics.activeCalls > 0) this.callMetrics.activeCalls--;
          if (targetUid) {
            const payload = {
              event: msg.event,
              callId,
              fromUid: uid,
              reason: msg.reason || '',
            };
            if (this.sendToUser(targetUid, payload) === 0) this.queuePendingCallSignal(targetUid, payload, 15_000);
          }
          this.sendToUser(uid, { event: msg.event, callId, fromUid: uid }, server);
          break;
        }
        case 'call:group-offer': {
          const callId = typeof msg.callId === 'string' ? msg.callId : '';
          const convId = typeof msg.convId === 'string' ? msg.convId : '';
          const conv = convId ? this.conversations[convId] : undefined;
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
            if (this.sendToUser(memberUid, payload) === 0) {
              this.queuePendingCallSignal(memberUid, payload, 45_000);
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
          const conv = convId ? this.conversations[convId] : undefined;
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
            if (this.sendToUser(targetUid, payload) === 0) {
              this.queuePendingCallSignal(targetUid, payload, 20_000);
            }
          } else if (conv) {
            for (const memberUid of Object.keys(conv.members)) {
              if (memberUid === uid) continue;
              this.sendToUser(memberUid, payload);
            }
          }
          break;
        }
      }
    });

    const handleClose = () => {
      clearTimeout(authTimer);
      if (clientRecord) {
        const set = this.userSockets.get(clientRecord.uid);
        if (set) {
          set.delete(clientRecord);
          if (set.size === 0) {
            this.userSockets.delete(clientRecord.uid);
            const u = this.users[clientRecord.uid];
            if (u) {
              u.isOnline = false;
              u.lastSeen = Date.now();
              void this.state.storage.put('users', this.users);
            }
            this.broadcastAll({ event: 'presence:update', uid: clientRecord.uid, isOnline: false });
          }
        }
      }
    };
    server.addEventListener('close', handleClose);
    server.addEventListener('error', handleClose);

    return new Response(null, {
      status: 101,
      webSocket: client,
    } as ResponseInit & { webSocket: unknown });
  }

  async fetch(req: Request): Promise<Response> {
    if (req.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders(req) });
    }

    const url = new URL(req.url);
    const rawPath = url.pathname.length > 1 ? url.pathname.replace(/\/+$/, '') : url.pathname;
    const method = req.method.toUpperCase();

    if (rawPath === '/ws' && (req.headers.get('upgrade') || '').toLowerCase() === 'websocket') {
      await this.ensureLoaded();
      return this.handleWebSocketUpgrade(req);
    }

    await this.ensureLoaded();
    const designatedFounderEmail = (this.env.FOUNDER_EMAIL || 'chibuikeexcellent592@gmail.com').trim().toLowerCase();

    try {
      // --- Health & Public Config ---
      if (method === 'GET' && (rawPath === '/api/health' || rawPath === '/health')) {
        let totalSockets = 0;
        for (const set of this.userSockets.values()) totalSockets += set.size;
        return jsonResponse(req, {
          status: 'healthy',
          runtime: 'cloudflare-workers',
          uptimeSec: Math.floor((Date.now() - this.startedAt) / 1000),
          onlineUsers: this.userSockets.size,
          activeConnections: totalSockets,
          totalUsers: Object.keys(this.users).length,
          totalConversations: Object.keys(this.conversations).length,
          callMetrics: this.callMetrics,
          infrastructure: {
            websocketSignaling: true,
            turnConfigured: Boolean(this.env.TURN_URL),
            vapidPushConfigured: Boolean(this.env.VAPID_PUBLIC_KEY && this.env.VAPID_PRIVATE_KEY),
          },
        });
      }

      if (method === 'GET' && rawPath === '/api/site-config') {
        return jsonResponse(req, { siteConfig: this.siteConfig });
      }

      if (method === 'GET' && rawPath === '/api/admin/status') {
        const envConfigured = Boolean(this.env.FOUNDER_EMAIL && this.env.FOUNDER_PASSWORD);
        const hasAdminUser = Object.values(this.users).some((u) => u.role === 'founder' || u.role === 'admin');
        return jsonResponse(req, {
          envConfigured,
          claimed: Boolean(this.founderCredential) || hasAdminUser,
        });
      }

      if (method === 'GET' && rawPath === '/api/push/config') {
        return jsonResponse(req, {
          vapidPublicKey: this.env.VAPID_PUBLIC_KEY || null,
          vapidConfigured: Boolean(this.env.VAPID_PUBLIC_KEY && this.env.VAPID_PRIVATE_KEY),
        });
      }

      // --- Registration (Name + Optional Password / Skip Password -> Unique 10-digit Private Number) ---
      if (method === 'POST' && rawPath === '/api/auth/register') {
        if (this.siteConfig.maintenanceMode) {
          return jsonResponse(
            req,
            {
              error: this.siteConfig.maintenanceMessage || 'Platform is currently undergoing scheduled maintenance.',
              maintenanceMode: true,
            },
            503,
          );
        }
        if (!this.siteConfig.allowRegistrations) {
          return jsonResponse(req, { error: 'New registrations are currently paused by the administrator.' }, 403);
        }
        const body = await readJsonBody(req);
        const cleanName = typeof body.displayName === 'string' ? body.displayName.trim().replace(/\s+/g, ' ') : '';
        const cleanPassword = typeof body.password === 'string' ? body.password : '';
        if (cleanName.length < 2 || cleanName.length > 48) {
          return jsonResponse(req, { error: 'Please enter a display name between 2 and 48 characters.' }, 400);
        }
        if (cleanPassword.length > 0 && (cleanPassword.length < 6 || cleanPassword.length > 128)) {
          return jsonResponse(req, { error: 'If setting a password, it must be at least 6 characters long.' }, 400);
        }

        const uid = `u_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
        const privateNumber = this.generateUniquePrivateNumber();
        const username = this.generateUniqueUsername(cleanName);
        const hasPwd = cleanPassword.length >= 6;
        const { salt, hash } = hasPwd ? await hashSecretPbkdf2(cleanPassword) : { salt: '', hash: '' };
        const now = Date.now();
        const deviceLabel =
          typeof body.deviceLabel === 'string' && body.deviceLabel.trim()
            ? body.deviceLabel.trim().slice(0, 60)
            : 'Web Browser';

        const newUser: StoredUser = {
          uid,
          displayName: cleanName,
          username,
          usernameLower: username.toLowerCase(),
          privateNumber,
          bio: `Private ${this.siteConfig.appName} member`,
          moodNote: '',
          photoURL: '',
          isOnline: true,
          lastSeen: now,
          verified: false,
          role: 'user',
          accountStatus: 'active',
          e2eePublicKey: typeof body.e2eePublicKey === 'string' ? body.e2eePublicKey : undefined,
          privacy: { ...DEFAULT_PRIVACY },
          notificationsEnabled: true,
          securityNotifications: true,
          scamAlert: true,
          twoStepEnabled: false,
          passkeys: [],
          qrToken: randomHex(8),
          profileLinks: [],
          customLists: [],
          closeFriendUids: [],
          defaultDisappearingSec: 0,
          sessions: [
            {
              deviceId: crypto.randomUUID(),
              label: deviceLabel,
              platform: (req.headers.get('user-agent') || 'Web').slice(0, 48),
              lastActiveAt: new Date(now).toISOString(),
            },
          ],
          passwordHash: hash,
          passwordSalt: salt,
          createdAt: now,
          updatedAt: now,
        };

        this.users[uid] = newUser;
        await this.state.storage.put('users', this.users);
        await this.seedOfficialDropsForUser(newUser);
        await this.recordActivity(
          'auth',
          uid,
          cleanName,
          `New member registered (${privateNumber})${hasPwd ? '' : ' [skipped password]'}`,
          uid,
        );

        const token = await signHmacToken(this.sessionSecret, uid, newUser.role);
        return jsonResponse(
          req,
          { token, user: sanitizeUser(newUser), siteConfig: this.siteConfig },
          201,
          { 'Set-Cookie': buildCookieHeader(req, token) },
        );
      }

      // --- Login ---
      if (method === 'POST' && rawPath === '/api/auth/login') {
        const body = await readJsonBody(req);
        const rawIdent =
          typeof body.identifier === 'string' ? body.identifier : typeof body.name === 'string' ? body.name : '';
        const cleanIdent = rawIdent.trim();
        const cleanPassword = typeof body.password === 'string' ? body.password : '';
        const cleanPin = typeof body.twoStepPin === 'string' ? body.twoStepPin.trim() : '';
        if (!cleanIdent) {
          return jsonResponse(req, { error: 'Name or 10-digit Private Number is required.' }, 400);
        }
        const digits = normalizeDigits(cleanIdent);
        const lower = cleanIdent.toLowerCase().replace(/^@/, '');
        let user: StoredUser | undefined = Object.values(this.users).find(
          (u) => (digits.length === 10 && u.privateNumber === digits) || u.usernameLower === lower,
        );
        if (!user) {
          const nameMatches = Object.values(this.users).filter(
            (u) => u.displayName.trim().toLowerCase() === cleanIdent.toLowerCase(),
          );
          if (nameMatches.length === 1) {
            user = nameMatches[0];
          } else if (nameMatches.length > 1) {
            const matchedByPwd: StoredUser[] = [];
            for (const cand of nameMatches) {
              if (cand.role === 'admin' || cand.role === 'founder' || Boolean(cand.passwordHash)) {
                if (cleanPassword && (await verifySecretPbkdf2(cleanPassword, cand.passwordSalt, cand.passwordHash))) {
                  matchedByPwd.push(cand);
                }
              } else if (!cleanPassword) {
                matchedByPwd.push(cand);
              }
            }
            if (matchedByPwd.length === 1) {
              user = matchedByPwd[0];
            } else if (matchedByPwd.length > 1) {
              return jsonResponse(
                req,
                { error: 'Multiple accounts use this display name. Please sign in with your unique 10-digit MEET YOU Number.' },
                409,
              );
            }
          }
        }
        if (!user) {
          return jsonResponse(
            req,
            { error: 'Account not found. Check your name or 10-digit Private Number.' },
            401,
          );
        }
        if (user.uid === OFFICIAL_MEETYOU_UID || user.isOfficialSystemAccount) {
          return jsonResponse(
            req,
            {
              error:
                'The official MEET YOU system account can only be entered by an administrator from the Admin Console.',
            },
            403,
          );
        }
        if (user.role === 'admin' || user.role === 'founder' || Boolean(user.passwordHash)) {
          const ok = await verifySecretPbkdf2(cleanPassword, user.passwordSalt, user.passwordHash);
          if (!ok) {
            return jsonResponse(req, { error: 'Incorrect name/number or password.' }, 401);
          }
        }
        if (user.accountStatus === 'banned' || user.accountStatus === 'suspended') {
          return jsonResponse(
            req,
            {
              error: `This account is not allowed to use ${this.siteConfig.appName}.`,
              accountStatus: user.accountStatus,
              reason: user.suspensionReason || 'Violation of platform community guidelines.',
            },
            403,
          );
        }
        if (this.siteConfig.maintenanceMode && user.role === 'user') {
          return jsonResponse(
            req,
            {
              error: this.siteConfig.maintenanceMessage || 'Platform is currently undergoing scheduled maintenance.',
              maintenanceMode: true,
            },
            503,
          );
        }
        if (user.twoStepEnabled && user.twoStepPinHash && user.twoStepPinSalt) {
          if (!cleanPin) {
            return jsonResponse(req, { requiresTwoStep: true, hintName: user.displayName });
          }
          const pinOk = await verifySecretPbkdf2(cleanPin, user.twoStepPinSalt, user.twoStepPinHash);
          if (!pinOk) {
            return jsonResponse(req, { error: 'Incorrect two-step verification PIN.' }, 401);
          }
        }
        const now = Date.now();
        if (user.accountStatus === 'deactivated') user.accountStatus = 'active';
        user.lastSeen = now;
        user.updatedAt = now;
        user.sessions = [
          {
            deviceId: crypto.randomUUID(),
            label:
              typeof body.deviceLabel === 'string' && body.deviceLabel.trim()
                ? body.deviceLabel.trim().slice(0, 60)
                : 'Web Browser',
            platform: (req.headers.get('user-agent') || 'Web').slice(0, 48),
            lastActiveAt: new Date(now).toISOString(),
          },
          ...(user.sessions || []),
        ].slice(0, 10);
        await this.state.storage.put('users', this.users);
        await this.seedOfficialDropsForUser(user);
        await this.recordActivity('auth', user.uid, user.displayName, `Signed in (${user.privateNumber})`, user.uid);
        const token = await signHmacToken(this.sessionSecret, user.uid, user.role);
        return jsonResponse(
          req,
          { token, user: sanitizeUser(user), siteConfig: this.siteConfig },
          200,
          { 'Set-Cookie': buildCookieHeader(req, token) },
        );
      }

      if (method === 'POST' && rawPath === '/api/auth/appeal') {
        const body = await readJsonBody(req);
        const cleanIdent = typeof body.identifier === 'string' ? body.identifier.trim().slice(0, 80) : '';
        const cleanReason = typeof body.reason === 'string' ? body.reason.trim().slice(0, 600) : '';
        if (!cleanReason) {
          return jsonResponse(req, { error: 'Please explain why your account should be reviewed.' }, 400);
        }
        const digits = normalizeDigits(cleanIdent);
        const matched = Object.values(this.users).find(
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
        this.reports[report.id] = report;
        await this.state.storage.put('reports', this.reports);
        return jsonResponse(req, { ok: true, id: report.id }, 201);
      }

      // --- Hidden 15-Tap Founder / Admin Login ---
      if (method === 'POST' && rawPath === '/api/admin/login') {
        const body = await readJsonBody(req);
        const cleanEmail = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
        const cleanPassword = typeof body.password === 'string' ? body.password : '';
        if (!cleanEmail || !cleanEmail.includes('@') || !cleanPassword) {
          return jsonResponse(req, { error: 'Valid administrator email and password are required.' }, 400);
        }

        const envPassword = this.env.FOUNDER_PASSWORD || '';
        let authenticatedAs: 'founder' | 'admin' | null = null;
        let matchedAdminUser: StoredUser | undefined;

        if (envPassword && cleanEmail === designatedFounderEmail && timingSafeEqualStr(cleanPassword, envPassword)) {
          authenticatedAs = 'founder';
        }
        if (
          !authenticatedAs &&
          this.founderCredential &&
          cleanEmail === this.founderCredential.email &&
          (await verifySecretPbkdf2(cleanPassword, this.founderCredential.salt, this.founderCredential.hash))
        ) {
          authenticatedAs = 'founder';
        }
        if (!authenticatedAs && !envPassword && !this.founderCredential && cleanEmail === designatedFounderEmail) {
          if (cleanPassword.length < 6) {
            return jsonResponse(req, { error: 'Administrator password must be at least 6 characters.' }, 400);
          }
          const { salt, hash } = await hashSecretPbkdf2(cleanPassword);
          this.founderCredential = { email: cleanEmail, salt, hash, claimedAt: Date.now() };
          await this.state.storage.put('meta:founder', this.founderCredential);
          authenticatedAs = 'founder';
        }
        if (!authenticatedAs) {
          for (const u of Object.values(this.users)) {
            if (
              (u.role === 'admin' || u.role === 'founder') &&
              u.email?.trim().toLowerCase() === cleanEmail &&
              (await verifySecretPbkdf2(cleanPassword, u.passwordSalt, u.passwordHash))
            ) {
              matchedAdminUser = u;
              authenticatedAs = u.role === 'founder' ? 'founder' : 'admin';
              break;
            }
          }
        }
        if (!authenticatedAs) {
          return jsonResponse(req, { error: 'Invalid administrator email or password.' }, 401);
        }

        const now = Date.now();
        let adminUser =
          matchedAdminUser ||
          Object.values(this.users).find(
            (u) => u.email?.trim().toLowerCase() === cleanEmail || u.role === 'founder',
          );
        if (!adminUser) {
          const { salt, hash } = await hashSecretPbkdf2(cleanPassword);
          adminUser = {
            uid: 'founder_admin',
            displayName: 'Founder Admin',
            username: 'founder',
            usernameLower: 'founder',
            privateNumber: this.generateUniquePrivateNumber(),
            email: cleanEmail,
            bio: `${this.siteConfig.appName} Platform Administrator`,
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
                platform: (req.headers.get('user-agent') || 'Web').slice(0, 48),
                lastActiveAt: new Date(now).toISOString(),
              },
            ],
            passwordHash: hash,
            passwordSalt: salt,
            createdAt: now,
            updatedAt: now,
          };
          this.users[adminUser.uid] = adminUser;
        } else {
          adminUser.role = authenticatedAs;
          adminUser.verified = true;
          adminUser.accountStatus = 'active';
          adminUser.email = cleanEmail;
          adminUser.lastSeen = now;
          adminUser.updatedAt = now;
        }
        await this.state.storage.put('users', this.users);
        await this.addAuditLog(adminUser, 'ADMIN_PORTAL_SIGNIN', 'auth', adminUser.uid, `Signed in as ${authenticatedAs}`);
        const token = await signHmacToken(this.sessionSecret, adminUser.uid, adminUser.role);
        return jsonResponse(
          req,
          { token, user: sanitizeUser(adminUser), siteConfig: this.siteConfig },
          200,
          { 'Set-Cookie': buildCookieHeader(req, token) },
        );
      }

      if (method === 'GET' && rawPath === '/api/auth/me') {
        const { token } = extractToken(req);
        const decoded = await verifyHmacToken(this.sessionSecret, token);
        if (!decoded) {
          return jsonResponse(req, { authenticated: false, user: null, siteConfig: this.siteConfig });
        }
        const user = this.users[decoded.uid];
        if (!user) {
          return jsonResponse(
            req,
            { authenticated: false, user: null, siteConfig: this.siteConfig },
            200,
            { 'Set-Cookie': buildCookieHeader(req, '', true) },
          );
        }
        if (user.accountStatus === 'banned' || user.accountStatus === 'suspended') {
          return jsonResponse(
            req,
            {
              authenticated: false,
              user: null,
              accountStatus: user.accountStatus,
              reason: user.suspensionReason || 'Violation of platform community guidelines.',
              suspendedName: user.displayName,
              suspendedNumber: user.privateNumber,
              siteConfig: this.siteConfig,
            },
            200,
            { 'Set-Cookie': buildCookieHeader(req, '', true) },
          );
        }
        if (this.siteConfig.maintenanceMode && user.role === 'user') {
          return jsonResponse(
            req,
            {
              authenticated: false,
              user: null,
              maintenanceMode: true,
              siteConfig: this.siteConfig,
            },
          );
        }
        const refreshedToken = await signHmacToken(this.sessionSecret, user.uid, user.role);
        return jsonResponse(
          req,
          { authenticated: true, token: refreshedToken, user: sanitizeUser(user), siteConfig: this.siteConfig },
          200,
          { 'Set-Cookie': buildCookieHeader(req, refreshedToken) },
        );
      }

      if (method === 'POST' && rawPath === '/api/auth/logout') {
        return jsonResponse(req, { ok: true }, 200, { 'Set-Cookie': buildCookieHeader(req, '', true) });
      }

      // --- Public Media Read (DO Storage with chunked + range support) ---
      if ((method === 'GET' || method === 'HEAD') && (rawPath.startsWith('/api/media/') || rawPath.startsWith('/uploads/'))) {
        const fileId = decodeURIComponent(rawPath.split('/').pop() || '');
        if (!fileId || !/^[a-zA-Z0-9_\-]+\.[a-z0-9]+$/.test(fileId)) {
          return jsonResponse(req, { error: 'Invalid media identifier' }, 400);
        }
        const meta = await this.state.storage.get<MediaMeta>(`media_meta:${fileId}`);
        if (!meta) {
          return jsonResponse(req, { error: 'Media not found' }, 404);
        }
        const total = meta.size;
        const headers: Record<string, string> = {
          'Content-Type': meta.mimeType || 'application/octet-stream',
          'Cache-Control': 'private, max-age=31536000',
          'Accept-Ranges': 'bytes',
          'Access-Control-Expose-Headers': 'Content-Length, Content-Range, Accept-Ranges',
          'Cross-Origin-Resource-Policy': 'cross-origin',
          ...corsHeaders(req),
        };
        if (url.searchParams.get('download') === '1') {
          headers['Content-Disposition'] = `attachment; filename="${fileId}"`;
        }

        const readByteRange = async (start: number, end: number): Promise<ArrayBuffer | null> => {
          const wantedLen = end - start + 1;
          if (!meta.chunkCount || !meta.chunkSize) {
            const legacy = await this.state.storage.get<ArrayBuffer>(`media:${fileId}`);
            if (!legacy) return null;
            return legacy.slice(start, end + 1);
          }
          const cSize = meta.chunkSize;
          const startChunk = Math.floor(start / cSize);
          const endChunk = Math.floor(end / cSize);
          const out = new Uint8Array(wantedLen);
          let writeOffset = 0;
          const chunkKeys: number[] = [];
          for (let i = startChunk; i <= endChunk; i++) chunkKeys.push(i);
          const parts = await Promise.all(
            chunkKeys.map((idx) => this.state.storage.get<ArrayBuffer>(`media:${fileId}:chunk:${idx}`)),
          );
          for (let idx = 0; idx < chunkKeys.length; idx++) {
            const chunkBuf = parts[idx];
            if (!chunkBuf) return null;
            const chunkIndex = chunkKeys[idx];
            const chunkStartGlobal = chunkIndex * cSize;
            const sliceFrom = Math.max(0, start - chunkStartGlobal);
            const sliceTo = Math.min(chunkBuf.byteLength, end - chunkStartGlobal + 1);
            if (sliceTo > sliceFrom) {
              out.set(new Uint8Array(chunkBuf, sliceFrom, sliceTo - sliceFrom), writeOffset);
              writeOffset += sliceTo - sliceFrom;
            }
          }
          return out.buffer.slice(0, writeOffset);
        };

        const range = req.headers.get('range');
        if (range) {
          const match = /^bytes=(\d*)-(\d*)$/i.exec(range.trim());
          if (!match) {
            return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${total}`, ...corsHeaders(req) } });
          }
          let start = match[1] ? parseInt(match[1], 10) : 0;
          let end = match[2] ? parseInt(match[2], 10) : total - 1;
          if (!match[1] && match[2]) {
            const suffixLen = parseInt(match[2], 10);
            start = Math.max(0, total - suffixLen);
            end = total - 1;
          }
          if (Number.isNaN(start) || Number.isNaN(end) || start < 0 || start >= total) {
            return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${total}`, ...corsHeaders(req) } });
          }
          end = Math.min(total - 1, Math.max(start, end));
          const len = end - start + 1;
          if (method === 'HEAD') {
            return new Response(null, {
              status: 206,
              headers: {
                ...headers,
                'Content-Range': `bytes ${start}-${end}/${total}`,
                'Content-Length': String(len),
              },
            });
          }
          const slice = await readByteRange(start, end);
          if (!slice) return jsonResponse(req, { error: 'Media not found' }, 404);
          return new Response(slice, {
            status: 206,
            headers: {
              ...headers,
              'Content-Range': `bytes ${start}-${end}/${total}`,
              'Content-Length': String(slice.byteLength),
            },
          });
        }

        if (method === 'HEAD') {
          return new Response(null, {
            status: 200,
            headers: { ...headers, 'Content-Length': String(total) },
          });
        }
        const fullBytes = total > 0 ? await readByteRange(0, total - 1) : new ArrayBuffer(0);
        if (!fullBytes) return jsonResponse(req, { error: 'Media not found' }, 404);
        return new Response(fullBytes, {
          status: 200,
          headers: { ...headers, 'Content-Length': String(fullBytes.byteLength) },
        });
      }

      // --- Authenticated Routes Below ---
      const auth = await this.authenticateRequest(req);
      if ('error' in auth) return auth.error;
      const me = auth.user;

      if (method === 'POST' && rawPath === '/api/auth/change-password') {
        const body = await readJsonBody(req);
        const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';
        const currentPassword = typeof body.currentPassword === 'string' ? body.currentPassword : '';
        if (newPassword.length < 6) {
          return jsonResponse(req, { error: 'New password must be at least 6 characters.' }, 400);
        }
        if (me.passwordHash) {
          const ok = await verifySecretPbkdf2(currentPassword, me.passwordSalt, me.passwordHash);
          if (!ok) return jsonResponse(req, { error: 'Current password is incorrect.' }, 401);
        }
        const { salt, hash } = await hashSecretPbkdf2(newPassword);
        me.passwordSalt = salt;
        me.passwordHash = hash;
        me.updatedAt = Date.now();
        await this.state.storage.put('users', this.users);
        return jsonResponse(req, { ok: true, user: sanitizeUser(me) });
      }

      if (method === 'PATCH' && rawPath === '/api/auth/me') {
        const body = await readJsonBody(req);
        if (typeof body.displayName === 'string') {
          const cleanName = body.displayName.trim().replace(/\s+/g, ' ');
          if (cleanName.length >= 2 && cleanName.length <= 48) {
            me.displayName = cleanName;
          }
        }
        if (typeof body.username === 'string') {
          const cleanUser = body.username.trim().toLowerCase().replace(/[^a-z0-9_]/g, '');
          if (cleanUser.length >= 2 && cleanUser.length <= 24) {
            const dup = Object.values(this.users).find((u) => u.uid !== me.uid && u.usernameLower === cleanUser);
            if (dup) return jsonResponse(req, { error: 'Username is already taken.' }, 409);
            me.username = cleanUser;
            me.usernameLower = cleanUser;
          }
        }
        if (typeof body.bio === 'string') me.bio = body.bio.slice(0, 240);
        if (typeof body.moodNote === 'string') me.moodNote = body.moodNote.slice(0, 80);
        if (typeof body.photoURL === 'string') me.photoURL = body.photoURL.slice(0, 500);
        if (typeof body.recoveryEmail === 'string') {
          const cleanRec = body.recoveryEmail.trim().toLowerCase().slice(0, 120);
          if (cleanRec && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanRec)) {
            return jsonResponse(req, { error: 'Please enter a valid email address.' }, 400);
          }
          me.recoveryEmail = cleanRec;
        }
        if (typeof body.e2eePublicKey === 'string') me.e2eePublicKey = body.e2eePublicKey;
        if (typeof body.notificationsEnabled === 'boolean') me.notificationsEnabled = body.notificationsEnabled;
        if (typeof body.securityNotifications === 'boolean') me.securityNotifications = body.securityNotifications;
        if (typeof body.scamAlert === 'boolean') me.scamAlert = body.scamAlert;
        if (typeof body.silenceUnknownCallers === 'boolean') me.silenceUnknownCallers = body.silenceUnknownCallers;
        if (typeof body.privacyCheckupDismissed === 'boolean') me.privacyCheckupDismissed = body.privacyCheckupDismissed;
        if (typeof body.countryCode === 'string' && /^[a-zA-Z]{2}$/.test(body.countryCode.trim())) {
          me.countryCode = body.countryCode.trim().toUpperCase();
        }
        if (typeof body.language === 'string' && /^[a-z]{2,5}$/i.test(body.language.trim())) {
          me.language = body.language.trim().toLowerCase();
        }
        if (body.themePreference === 'light' || body.themePreference === 'dark') {
          me.themePreference = body.themePreference;
        }
        if (body.chatAppearance && typeof body.chatAppearance === 'object') {
          const ca = body.chatAppearance as Record<string, unknown>;
          const presets = ['clean', 'sky-mist', 'soft-grid', 'midnight-ocean', 'slate-dots', 'custom'] as const;
          const corners = ['rounded', 'compact', 'classic'] as const;
          const sizes = ['sm', 'base', 'lg'] as const;
          me.chatAppearance = {
            wallpaperPreset: presets.includes(ca.wallpaperPreset as (typeof presets)[number])
              ? (ca.wallpaperPreset as (typeof presets)[number])
              : 'clean',
            customWallpaperUrl: typeof ca.customWallpaperUrl === 'string' ? ca.customWallpaperUrl.slice(0, 500) : '',
            bubbleColor:
              typeof ca.bubbleColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(ca.bubbleColor)
                ? ca.bubbleColor
                : '#0284C7',
            bubbleCorner: corners.includes(ca.bubbleCorner as (typeof corners)[number])
              ? (ca.bubbleCorner as (typeof corners)[number])
              : 'rounded',
            fontSize: sizes.includes(ca.fontSize as (typeof sizes)[number])
              ? (ca.fontSize as (typeof sizes)[number])
              : 'sm',
          };
        }
        if (me.role === 'founder' || me.role === 'admin') {
          if (typeof body.customCallVideoUrl === 'string') {
            const vUrl = body.customCallVideoUrl.trim().slice(0, 600);
            if (!vUrl || /^(https?:\/\/|\/uploads\/|\/api\/media\/|data:video\/)/i.test(vUrl)) {
              me.customCallVideoUrl = vUrl;
            }
          }
          if (typeof body.useCustomCallVideo === 'boolean') {
            me.useCustomCallVideo = body.useCustomCallVideo;
          }
        }
        if (Array.isArray(body.favouriteStickerIds)) {
          me.favouriteStickerIds = body.favouriteStickerIds
            .filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
            .slice(0, 200);
        }
        if (typeof body.defaultDisappearingSec === 'number') {
          me.defaultDisappearingSec = Math.max(0, Math.min(7776000, Math.floor(body.defaultDisappearingSec)));
        }
        if (Array.isArray(body.profileLinks)) {
          me.profileLinks = body.profileLinks
            .filter((l): l is string => typeof l === 'string' && l.trim().length > 0)
            .map((l) => l.trim().slice(0, 180))
            .slice(0, 5);
        }
        if (Array.isArray(body.customLists)) {
          me.customLists = body.customLists
            .filter((item): item is CustomChatList => Boolean(item && typeof item === 'object'))
            .map((item) => ({
              id: typeof item.id === 'string' && item.id ? item.id.slice(0, 40) : crypto.randomUUID(),
              name: typeof item.name === 'string' ? item.name.trim().slice(0, 32) : 'List',
              convIds: Array.isArray(item.convIds)
                ? item.convIds.filter((cid): cid is string => typeof cid === 'string').slice(0, 200)
                : [],
            }))
            .filter((item) => item.name.length > 0)
            .slice(0, 15);
        }
        if (Array.isArray(body.closeFriendUids)) {
          me.closeFriendUids = body.closeFriendUids
            .filter((id): id is string => typeof id === 'string' && id !== me.uid)
            .slice(0, 200);
        }
        if (body.privacy && typeof body.privacy === 'object') {
          me.privacy = { ...(me.privacy || DEFAULT_PRIVACY), ...(body.privacy as Partial<PrivacySettings>) };
        }
        if (Array.isArray(body.sessions)) {
          me.sessions = (body.sessions as DeviceSession[]).slice(0, 10);
        }
        me.updatedAt = Date.now();
        await this.state.storage.put('users', this.users);
        const sanitized = sanitizeUser(me);
        this.broadcastAll({ event: 'user:updated', user: sanitized });
        return jsonResponse(req, { user: sanitized });
      }

      if (method === 'POST' && rawPath === '/api/auth/chat-lock-pin') {
        const body = await readJsonBody(req);
        const action = body.action;
        const pin = typeof body.pin === 'string' ? body.pin.trim() : '';
        const currentPin = typeof body.currentPin === 'string' ? body.currentPin.trim() : '';
        if (!/^\d{4}$/.test(pin)) {
          return jsonResponse(req, { error: 'Chat lock passcode must be exactly 4 digits.' }, 400);
        }
        if (action === 'setup') {
          if (me.chatLockPinHash) {
            return jsonResponse(req, { error: 'A 4-digit lock passcode is already set.' }, 409);
          }
          const { salt, hash } = await hashSecretPbkdf2(pin);
          me.chatLockPinSalt = salt;
          me.chatLockPinHash = hash;
          me.updatedAt = Date.now();
          await this.state.storage.put('users', this.users);
          const sanitized = sanitizeUser(me);
          this.broadcastAll({ event: 'user:updated', user: sanitized });
          return jsonResponse(req, { ok: true, verified: true, user: sanitized });
        }
        if (action === 'change') {
          if (me.chatLockPinHash) {
            const ok = await verifySecretPbkdf2(currentPin, me.chatLockPinSalt || '', me.chatLockPinHash);
            if (!ok) return jsonResponse(req, { error: 'Current 4-digit passcode is incorrect.' }, 401);
          }
          const { salt, hash } = await hashSecretPbkdf2(pin);
          me.chatLockPinSalt = salt;
          me.chatLockPinHash = hash;
          me.updatedAt = Date.now();
          await this.state.storage.put('users', this.users);
          const sanitized = sanitizeUser(me);
          this.broadcastAll({ event: 'user:updated', user: sanitized });
          return jsonResponse(req, { ok: true, verified: true, user: sanitized });
        }
        if (!me.chatLockPinHash) {
          return jsonResponse(
            req,
            { error: 'No 4-digit lock passcode has been created yet.', requiresPinSetup: true },
            400,
          );
        }
        const verified = await verifySecretPbkdf2(pin, me.chatLockPinSalt || '', me.chatLockPinHash);
        if (!verified) {
          return jsonResponse(req, { error: 'Incorrect 4-digit lock passcode.', verified: false }, 401);
        }
        return jsonResponse(req, { ok: true, verified: true, user: sanitizeUser(me) });
      }

      if (method === 'POST' && rawPath === '/api/auth/devices/link') {
        const body = await readJsonBody(req);
        const label =
          typeof body.label === 'string' && body.label.trim() ? body.label.trim().slice(0, 48) : 'MEET YOU Desktop / Web';
        const platform =
          typeof body.platform === 'string' && body.platform.trim() ? body.platform.trim().slice(0, 48) : 'Web Companion';
        if (!me.sessions) me.sessions = [];
        const newDevice: DeviceSession = {
          deviceId: `dev_${randomHex(6)}`,
          label,
          platform,
          lastActiveAt: new Date().toISOString(),
        };
        me.sessions.unshift(newDevice);
        me.sessions = me.sessions.slice(0, 10);
        me.updatedAt = Date.now();
        await this.state.storage.put('users', this.users);
        const sanitized = sanitizeUser(me);
        this.broadcastAll({ event: 'user:updated', user: sanitized });
        return jsonResponse(req, { device: newDevice, user: sanitized }, 201);
      }

      if (method === 'DELETE' && rawPath.startsWith('/api/auth/devices/')) {
        const deviceId = decodeURIComponent(rawPath.slice('/api/auth/devices/'.length));
        me.sessions = (me.sessions || []).filter((s) => s.deviceId !== deviceId);
        me.updatedAt = Date.now();
        await this.state.storage.put('users', this.users);
        const sanitized = sanitizeUser(me);
        this.broadcastAll({ event: 'user:updated', user: sanitized });
        return jsonResponse(req, { ok: true, user: sanitized });
      }

      if (method === 'POST' && rawPath === '/api/auth/two-step') {
        const body = await readJsonBody(req);
        if (body.enabled === false) {
          me.twoStepEnabled = false;
          me.twoStepPinHash = '';
          me.twoStepPinSalt = '';
          me.updatedAt = Date.now();
          await this.state.storage.put('users', this.users);
          return jsonResponse(req, { user: sanitizeUser(me) });
        }
        const cleanPin = typeof body.pin === 'string' ? body.pin.trim() : '';
        if (!/^\d{6}$/.test(cleanPin)) {
          return jsonResponse(req, { error: 'Two-step verification requires a 6-digit PIN.' }, 400);
        }
        const { salt, hash } = await hashSecretPbkdf2(cleanPin);
        me.twoStepEnabled = true;
        me.twoStepPinSalt = salt;
        me.twoStepPinHash = hash;
        me.updatedAt = Date.now();
        await this.state.storage.put('users', this.users);
        return jsonResponse(req, { user: sanitizeUser(me) });
      }

      if (method === 'POST' && rawPath === '/api/auth/passkeys') {
        const body = await readJsonBody(req);
        const label =
          typeof body.label === 'string' && body.label.trim() ? body.label.trim().slice(0, 48) : 'This Device Passkey';
        if (!me.passkeys) me.passkeys = [];
        me.passkeys.unshift({ id: `pk_${randomHex(6)}`, label, createdAt: Date.now() });
        me.passkeys = me.passkeys.slice(0, 10);
        me.updatedAt = Date.now();
        await this.state.storage.put('users', this.users);
        return jsonResponse(req, { user: sanitizeUser(me) });
      }

      if (method === 'DELETE' && rawPath.startsWith('/api/auth/passkeys/')) {
        const id = decodeURIComponent(rawPath.slice('/api/auth/passkeys/'.length));
        me.passkeys = (me.passkeys || []).filter((p) => p.id !== id);
        me.updatedAt = Date.now();
        await this.state.storage.put('users', this.users);
        return jsonResponse(req, { user: sanitizeUser(me) });
      }

      if (method === 'POST' && rawPath === '/api/auth/rotate-number') {
        const newNumber = this.generateUniquePrivateNumber();
        me.privateNumber = newNumber;
        me.updatedAt = Date.now();
        for (const conv of Object.values(this.conversations)) {
          if (conv.members && conv.members[me.uid]) {
            conv.members[me.uid].privateNumber = newNumber;
          }
        }
        await Promise.all([
          this.state.storage.put('users', this.users),
          this.state.storage.put('conversations', this.conversations),
        ]);
        await this.recordActivity('auth', me.uid, me.displayName, `Rotated Private Number to ${newNumber}`, me.uid);
        const sanitized = sanitizeUser(me);
        this.broadcastAll({ event: 'user:updated', user: sanitized });
        return jsonResponse(req, { user: sanitized });
      }

      if (method === 'POST' && rawPath === '/api/auth/rotate-qr') {
        me.qrToken = randomHex(8);
        me.updatedAt = Date.now();
        await this.state.storage.put('users', this.users);
        return jsonResponse(req, { user: sanitizeUser(me) });
      }

      if (method === 'GET' && rawPath === '/api/account/backup') {
        const userChats = await this.buildUserChatPointers(me.uid);
        const convMessages: Record<string, ChatMessage[]> = {};
        for (const c of userChats) {
          const list = await this.getMessages(c.convId);
          convMessages[c.convId] = list
            .filter((m) => !(m.deletedForUids || []).includes(me.uid))
            .slice(-250);
        }
        const myStickers = Object.values(this.stickers).filter((s) => s.creatorUid === me.uid);
        return jsonResponse(req, {
          version: 1,
          exportedAt: new Date().toISOString(),
          appName: this.siteConfig.appName,
          user: sanitizeUser(me),
          contacts: this.contacts[me.uid] || [],
          favourites: this.favourites[me.uid] || [],
          blocked: this.blocked[me.uid] || [],
          starred: this.starred[me.uid] || [],
          stickers: myStickers,
          chats: userChats,
          messages: convMessages,
        });
      }

      if (method === 'POST' && rawPath === '/api/account/backup/restore') {
        const body = await readJsonBody(req);
        let restoredContacts = 0;
        let restoredFavourites = 0;
        let restoredStickers = 0;

        if (body.user && typeof body.user === 'object') {
          const u = body.user as Record<string, unknown>;
          if (typeof u.bio === 'string') me.bio = u.bio.slice(0, 240);
          if (typeof u.language === 'string' && /^[a-z]{2,5}$/i.test(u.language)) me.language = u.language.toLowerCase();
          if (u.themePreference === 'light' || u.themePreference === 'dark') me.themePreference = u.themePreference;
          if (Array.isArray(u.customLists)) me.customLists = (u.customLists as CustomChatList[]).slice(0, 15);
          if (Array.isArray(u.favouriteStickerIds)) {
            me.favouriteStickerIds = u.favouriteStickerIds
              .filter((id): id is string => typeof id === 'string')
              .slice(0, 200);
          }
          if (u.chatAppearance && typeof u.chatAppearance === 'object') {
            me.chatAppearance = u.chatAppearance as UserProfile['chatAppearance'];
          }
        }
        if (Array.isArray(body.contacts)) {
          const existing = this.contacts[me.uid] || [];
          const seen = new Set(existing.map((c) => c.contactUid));
          for (const item of body.contacts as ContactItem[]) {
            if (item?.contactUid && item.contactUid !== me.uid && this.users[item.contactUid] && !seen.has(item.contactUid)) {
              existing.push({ ...item, uid: me.uid });
              seen.add(item.contactUid);
              restoredContacts++;
            }
          }
          this.contacts[me.uid] = existing;
          await this.state.storage.put('contacts', this.contacts);
        }
        if (Array.isArray(body.favourites)) {
          const existingFavs = new Set(this.favourites[me.uid] || []);
          for (const fid of body.favourites) {
            if (typeof fid === 'string' && fid && !existingFavs.has(fid)) {
              existingFavs.add(fid);
              restoredFavourites++;
            }
          }
          this.favourites[me.uid] = Array.from(existingFavs);
          await this.state.storage.put('favourites', this.favourites);
        }
        if (Array.isArray(body.stickers)) {
          for (const st of body.stickers as StickerItem[]) {
            if (st && typeof st.id === 'string' && typeof st.imageUrl === 'string' && !this.stickers[st.id]) {
              this.stickers[st.id] = {
                ...st,
                creatorUid: me.uid,
                creatorName: me.displayName,
                isPublic: false,
                isBuiltIn: false,
              };
              restoredStickers++;
            }
          }
          await this.state.storage.put('stickers', this.stickers);
        }
        me.updatedAt = Date.now();
        await this.state.storage.put('users', this.users);
        return jsonResponse(req, {
          ok: true,
          user: sanitizeUser(me),
          restoredContacts,
          restoredFavourites,
          restoredStickers,
        });
      }

      if (method === 'DELETE' && rawPath === '/api/auth/me') {
        if (me.role === 'user') {
          return jsonResponse(
            req,
            { error: 'Accounts are permanently saved on MEET YOU. Only an administrator can delete an account.' },
            403,
          );
        }
        await this.removeUserEverywhere(me.uid);
        this.broadcastAll({ event: 'user:deleted', uid: me.uid });
        return jsonResponse(req, { ok: true }, 200, { 'Set-Cookie': buildCookieHeader(req, '', true) });
      }

      if (method === 'GET' && rawPath === '/api/rtc-config') {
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
        const extraTurnUrls = (this.env.TURN_URLS || this.env.TURN_URL || '')
          .split(',')
          .map((u) => u.trim())
          .filter(Boolean);
        if (extraTurnUrls.length > 0) {
          iceServers.push({
            urls: extraTurnUrls.length === 1 ? extraTurnUrls[0] : extraTurnUrls,
            username: this.env.TURN_USERNAME || undefined,
            credential: this.env.TURN_CREDENTIAL || undefined,
          });
        }
        return jsonResponse(req, { iceServers, turnConfigured: extraTurnUrls.length > 0 });
      }

      if (method === 'POST' && rawPath === '/api/media/upload') {
        if (this.siteConfig.allowMediaUploads === false && me.role === 'user') {
          return jsonResponse(req, { error: 'Media uploads are currently paused by the administrator.' }, 403);
        }
        const form = await req.formData();
        const uploaded = form.get('file');
        if (!uploaded || typeof uploaded === 'string') {
          return jsonResponse(req, { error: 'No file attached' }, 400);
        }
        const fileObj = uploaded as unknown as File;
        const cleanMime = (fileObj.type || '').split(';')[0].trim().toLowerCase();
        const origName = fileObj.name || 'upload';
        const dotIdx = origName.lastIndexOf('.');
        const origExt = dotIdx >= 0 ? origName.slice(dotIdx).toLowerCase() : '';
        const ext =
          ALLOWED_MIME_EXT[cleanMime] ||
          (SAFE_EXT_MIME[origExt] ? origExt : '') ||
          (cleanMime.startsWith('video/')
            ? '.mp4'
            : cleanMime.startsWith('audio/')
              ? '.m4a'
              : cleanMime.startsWith('image/')
                ? '.jpg'
                : '');
        if (!ext) {
          return jsonResponse(req, { error: `Unsupported file type: ${cleanMime || origExt || 'unknown'}` }, 400);
        }
        const buf = await fileObj.arrayBuffer();
        const maxBytes = Math.min(45 * 1024 * 1024, (this.siteConfig.maxUploadMb || 100) * 1024 * 1024);
        if (buf.byteLength > maxBytes) {
          return jsonResponse(req, { error: 'File exceeds upload size limit.' }, 400);
        }
        const fileId = `${crypto.randomUUID()}${ext}`;
        const mimeType = cleanMime || SAFE_EXT_MIME[ext] || 'application/octet-stream';
        const chunkSize = 128 * 1024;
        const chunkCount = Math.max(1, Math.ceil(buf.byteLength / chunkSize));
        const meta: MediaMeta = {
          fileId,
          mimeType,
          size: buf.byteLength,
          fileName: origName,
          createdAt: Date.now(),
          chunkCount,
          chunkSize,
        };
        await this.state.storage.put(`media_meta:${fileId}`, meta);
        for (let batchStart = 0; batchStart < chunkCount; batchStart += 12) {
          const ops: Array<Promise<void>> = [];
          const batchEnd = Math.min(chunkCount, batchStart + 12);
          for (let i = batchStart; i < batchEnd; i++) {
            const start = i * chunkSize;
            const end = Math.min(buf.byteLength, start + chunkSize);
            ops.push(this.state.storage.put(`media:${fileId}:chunk:${i}`, buf.slice(start, end)));
          }
          await Promise.all(ops);
        }
        return jsonResponse(req, {
          mediaUrl: `/api/media/${fileId}`,
          fileName: origName,
          mimeType,
          size: buf.byteLength,
        });
      }

      // --- Presence & Users ---
      if (method === 'GET' && rawPath === '/api/presence/online') {
        return jsonResponse(req, { onlineUids: Array.from(this.userSockets.keys()) });
      }

      if (method === 'GET' && rawPath === '/api/users/lookup-number') {
        const digits = normalizeDigits(url.searchParams.get('number') || '');
        if (digits.length !== 10) return jsonResponse(req, { user: null });
        const found = Object.values(this.users).find(
          (u) =>
            u.accountStatus !== 'banned' &&
            u.accountStatus !== 'deactivated' &&
            u.privateNumber === digits,
        );
        return jsonResponse(req, {
          user: found ? { ...sanitizeUser(found), isOnline: found.uid === me.uid || this.userSockets.has(found.uid) } : null,
        });
      }

      if (method === 'GET' && rawPath === '/api/users/search') {
        const digits = normalizeDigits(url.searchParams.get('q') || '');
        if (digits.length !== 10) return jsonResponse(req, { users: [] });
        const found = Object.values(this.users)
          .filter(
            (u) =>
              u.accountStatus !== 'banned' &&
              u.accountStatus !== 'deactivated' &&
              u.privateNumber === digits,
          )
          .map((u) => ({ ...sanitizeUser(u), isOnline: u.uid === me.uid || this.userSockets.has(u.uid) }));
        return jsonResponse(req, { users: found });
      }

      if (method === 'GET' && rawPath === '/api/users/directory') {
        if (me.role === 'user') return jsonResponse(req, { users: [] });
        const list = Object.values(this.users)
          .filter((u) => u.accountStatus !== 'banned' && u.accountStatus !== 'deactivated')
          .map((u) => ({ ...sanitizeUser(u), isOnline: this.userSockets.has(u.uid) }));
        return jsonResponse(req, { users: list });
      }

      if (method === 'GET' && rawPath.startsWith('/api/users/') && rawPath.split('/').length === 4) {
        const targetUid = decodeURIComponent(rawPath.slice('/api/users/'.length));
        const u = this.users[targetUid];
        if (!u) return jsonResponse(req, { error: 'User not found' }, 404);
        return jsonResponse(req, { user: { ...sanitizeUser(u), isOnline: this.userSockets.has(u.uid) } });
      }

      // --- Contacts, Blocked, Starred, Favourites, Stickers ---
      if (method === 'GET' && rawPath === '/api/contacts') {
        const list = (this.contacts[me.uid] || []).map((c) => {
          const target = this.users[c.contactUid];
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
        return jsonResponse(req, { contacts: list });
      }

      if (method === 'POST' && rawPath === '/api/contacts') {
        const body = await readJsonBody(req);
        const contactUid = typeof body.contactUid === 'string' ? body.contactUid : '';
        const target = this.users[contactUid];
        if (!target || target.uid === me.uid) {
          return jsonResponse(req, { error: 'Invalid contact user.' }, 400);
        }
        if (!this.contacts[me.uid]) this.contacts[me.uid] = [];
        const existing = this.contacts[me.uid].find((c) => c.contactUid === target.uid);
        const fn = typeof body.firstName === 'string' ? body.firstName.trim().slice(0, 48) : existing?.firstName;
        const ln = typeof body.lastName === 'string' ? body.lastName.trim().slice(0, 48) : existing?.lastName;
        const nn = typeof body.nickname === 'string' ? body.nickname.trim().slice(0, 64) : existing?.nickname;
        const nt = typeof body.notes === 'string' ? body.notes.trim().slice(0, 500) : existing?.notes;
        const rawPhoto =
          typeof body.customPhotoURL === 'string'
            ? body.customPhotoURL
            : typeof body.photoURL === 'string'
              ? body.photoURL
              : undefined;
        const cp = rawPhoto !== undefined ? rawPhoto.trim().slice(0, 120000) : existing?.customPhotoURL;
        const fullName = [fn, ln].filter(Boolean).join(' ').trim();
        const effectiveName = nn || fullName || target.displayName;
        if (!existing) {
          this.contacts[me.uid].unshift({
            uid: me.uid,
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
        await this.state.storage.put('contacts', this.contacts);
        return jsonResponse(req, { ok: true, contacts: this.contacts[me.uid] });
      }

      if (method === 'PATCH' && rawPath.startsWith('/api/contacts/')) {
        const contactUid = decodeURIComponent(rawPath.slice('/api/contacts/'.length));
        const target = this.users[contactUid];
        if (!target || target.uid === me.uid) {
          return jsonResponse(req, { error: 'Contact user not found.' }, 404);
        }
        const body = await readJsonBody(req);
        if (!this.contacts[me.uid]) this.contacts[me.uid] = [];
        let existing = this.contacts[me.uid].find((c) => c.contactUid === contactUid);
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
            uid: me.uid,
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
          this.contacts[me.uid].unshift(existing);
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
        await this.state.storage.put('contacts', this.contacts);
        return jsonResponse(req, { ok: true, contact: existing, contacts: this.contacts[me.uid] });
      }

      if (method === 'DELETE' && rawPath.startsWith('/api/contacts/')) {
        const contactUid = decodeURIComponent(rawPath.slice('/api/contacts/'.length));
        this.contacts[me.uid] = (this.contacts[me.uid] || []).filter((c) => c.contactUid !== contactUid);
        await this.state.storage.put('contacts', this.contacts);
        return jsonResponse(req, { ok: true });
      }

      if (method === 'GET' && rawPath === '/api/blocked') {
        return jsonResponse(req, { blocked: this.blocked[me.uid] || [] });
      }

      if (method === 'POST' && rawPath === '/api/blocked') {
        const body = await readJsonBody(req);
        const blockedUid = typeof body.blockedUid === 'string' ? body.blockedUid : '';
        if (!blockedUid || blockedUid === me.uid) return jsonResponse(req, { error: 'Invalid user to block.' }, 400);
        if (!this.blocked[me.uid]) this.blocked[me.uid] = [];
        if (!this.blocked[me.uid].some((b) => b.blockedUid === blockedUid)) {
          this.blocked[me.uid].unshift({
            uid: me.uid,
            blockedUid,
            blockedName:
              typeof body.blockedName === 'string' ? body.blockedName : this.users[blockedUid]?.displayName || 'User',
            reason: typeof body.reason === 'string' ? body.reason : undefined,
            createdAt: Date.now(),
          });
          await this.state.storage.put('blocked', this.blocked);
        }
        return jsonResponse(req, { ok: true, blocked: this.blocked[me.uid] });
      }

      if (method === 'DELETE' && rawPath.startsWith('/api/blocked/')) {
        const blockedUid = decodeURIComponent(rawPath.slice('/api/blocked/'.length));
        this.blocked[me.uid] = (this.blocked[me.uid] || []).filter((b) => b.blockedUid !== blockedUid);
        await this.state.storage.put('blocked', this.blocked);
        return jsonResponse(req, { ok: true });
      }

      if (method === 'GET' && rawPath === '/api/starred') {
        return jsonResponse(req, { starred: this.starred[me.uid] || [] });
      }

      if (method === 'POST' && rawPath === '/api/starred') {
        const body = await readJsonBody(req);
        const msgId = typeof body.msgId === 'string' ? body.msgId : '';
        const convId = typeof body.convId === 'string' ? body.convId : '';
        if (!msgId || !convId) return jsonResponse(req, { error: 'Message ID and Conversation ID required.' }, 400);
        if (!this.starred[me.uid]) this.starred[me.uid] = [];
        const idx = this.starred[me.uid].findIndex((s) => s.msgId === msgId);
        let starred = false;
        if (idx >= 0) {
          this.starred[me.uid].splice(idx, 1);
        } else {
          this.starred[me.uid].unshift({
            msgId,
            convId,
            senderName: typeof body.senderName === 'string' ? body.senderName : 'Member',
            previewText: typeof body.previewText === 'string' ? body.previewText.slice(0, 140) : '',
            createdAt: Date.now(),
          });
          starred = true;
        }
        await this.state.storage.put('starred', this.starred);
        return jsonResponse(req, { ok: true, starred, items: this.starred[me.uid] });
      }

      if (method === 'GET' && rawPath === '/api/favourites') {
        return jsonResponse(req, { favourites: this.favourites[me.uid] || [] });
      }

      if (method === 'POST' && rawPath === '/api/favourites/toggle') {
        const body = await readJsonBody(req);
        const targetId = typeof body.targetId === 'string' ? body.targetId.trim() : '';
        if (!targetId) return jsonResponse(req, { error: 'targetId is required.' }, 400);
        if (!this.favourites[me.uid]) this.favourites[me.uid] = [];
        const list = this.favourites[me.uid];
        const idx = list.indexOf(targetId);
        let isFavourite = false;
        if (idx >= 0) {
          list.splice(idx, 1);
        } else {
          list.unshift(targetId);
          isFavourite = true;
        }
        await this.state.storage.put('favourites', this.favourites);
        return jsonResponse(req, { ok: true, isFavourite, favourites: list });
      }

      if (method === 'GET' && rawPath === '/api/stickers') {
        const all = Object.values(this.stickers)
          .filter((s) => s.isBuiltIn || s.isPublic || s.creatorUid === me.uid)
          .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
        return jsonResponse(req, { stickers: all });
      }

      if (method === 'POST' && rawPath === '/api/stickers') {
        if (this.siteConfig.allowStickers === false && me.role === 'user') {
          return jsonResponse(req, { error: 'Sticker creation is currently paused by the administrator.' }, 403);
        }
        const body = await readJsonBody(req);
        const name = typeof body.name === 'string' && body.name.trim() ? body.name.trim().slice(0, 32) : 'Custom Sticker';
        const packName =
          typeof body.packName === 'string' && body.packName.trim() ? body.packName.trim().slice(0, 32) : 'My Stickers';
        const imageUrl = typeof body.imageUrl === 'string' ? body.imageUrl.trim() : '';
        if (
          !imageUrl ||
          (!imageUrl.startsWith('/api/media/') && !imageUrl.startsWith('data:image/') && !imageUrl.startsWith('data:video/'))
        ) {
          return jsonResponse(req, { error: 'Valid sticker image or video URL is required.' }, 400);
        }
        const isPublic = me.role === 'user' ? false : body.isPublic === true;
        const sticker: StickerItem = {
          id: `stk_${randomHex(6)}`,
          name,
          packName,
          imageUrl,
          creatorUid: me.uid,
          creatorName: me.displayName,
          isPublic,
          isBuiltIn: false,
          createdAt: Date.now(),
        };
        this.stickers[sticker.id] = sticker;
        await this.state.storage.put('stickers', this.stickers);
        await this.recordActivity('sticker', me.uid, me.displayName, `Created custom sticker "${sticker.name}"`, sticker.id);
        if (sticker.isPublic) {
          this.broadcastAll({ event: 'sticker:created', sticker });
        } else {
          this.sendToUser(me.uid, { event: 'sticker:created', sticker });
        }
        return jsonResponse(req, { sticker }, 201);
      }

      if (method === 'POST' && rawPath.startsWith('/api/stickers/') && rawPath.endsWith('/favourite')) {
        const stickerId = decodeURIComponent(rawPath.slice('/api/stickers/'.length, -'/favourite'.length));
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
        await this.state.storage.put('users', this.users);
        return jsonResponse(req, { ok: true, isFavourite, favouriteStickerIds: me.favouriteStickerIds, user: sanitizeUser(me) });
      }

      if (method === 'DELETE' && rawPath.startsWith('/api/stickers/')) {
        const id = decodeURIComponent(rawPath.slice('/api/stickers/'.length));
        const st = this.stickers[id];
        if (!st) return jsonResponse(req, { error: 'Sticker not found.' }, 404);
        if (st.creatorUid !== me.uid && me.role === 'user') {
          return jsonResponse(req, { error: 'Only the sticker creator or founder/admin can delete this sticker.' }, 403);
        }
        delete this.stickers[id];
        await this.state.storage.put('stickers', this.stickers);
        return jsonResponse(req, { ok: true });
      }

      // --- Chats & Conversations ---
      if (method === 'GET' && rawPath === '/api/chats') {
        await this.seedOfficialDropsForUser(me);
        return jsonResponse(req, { chats: await this.buildUserChatPointers(me.uid) });
      }

      if (method === 'POST' && rawPath === '/api/chats/direct') {
        const body = await readJsonBody(req);
        const peerUid = typeof body.peerUid === 'string' ? body.peerUid : '';
        const peer = this.users[peerUid];
        if (!peer) {
          return jsonResponse(req, { error: 'Valid recipient user required.' }, 400);
        }
        const isSelfChat = peer.uid === me.uid;
        let conv: StoredConversation | undefined;
        if (isSelfChat) {
          conv = this.conversations[`${me.uid}__${me.uid}`];
        } else {
          conv = Object.values(this.conversations).find(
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
        if (!conv) conv = this.conversations[convId];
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
          this.conversations[convId] = conv;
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
        }
        await this.state.storage.put('conversations', this.conversations);
        if (!isSelfChat) {
          this.sendToUser(peer.uid, { event: 'chats:refresh', convId });
        } else {
          this.sendToUser(me.uid, { event: 'chats:refresh', convId });
        }
        return jsonResponse(req, { convId, conversation: conv });
      }

      if (method === 'POST' && rawPath === '/api/chats/group') {
        if (!this.siteConfig.allowGroupCreation && me.role === 'user') {
          return jsonResponse(req, { error: 'Group creation is temporarily disabled by the administrator.' }, 403);
        }
        const body = await readJsonBody(req);
        const cleanTitle = typeof body.title === 'string' ? body.title.trim().slice(0, 60) : '';
        if (cleanTitle.length < 2) return jsonResponse(req, { error: 'Group name must be at least 2 characters.' }, 400);
        const convId = `grp_${randomHex(7)}`;
        const inviteCode = randomHex(4).toUpperCase();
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
        const extraUids = Array.isArray(body.memberUids)
          ? body.memberUids.filter((id): id is string => typeof id === 'string')
          : [];
        for (const uid of extraUids) {
          const target = this.users[uid];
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
          description: typeof body.description === 'string' ? body.description.trim().slice(0, 240) : '',
          photoURL: typeof body.photoURL === 'string' ? body.photoURL.slice(0, 500) : '',
          createdBy: me.uid,
          e2eeEnabled: false,
          inviteCode,
          onlyAdminsPost: Boolean(body.onlyAdminsPost),
          onlyAdminsEditInfo: typeof body.onlyAdminsEditInfo === 'boolean' ? body.onlyAdminsEditInfo : true,
          allowMemberInvites: typeof body.allowMemberInvites === 'boolean' ? body.allowMemberInvites : true,
          approveNewMembers: Boolean(body.approveNewMembers),
          allowMediaSharing: typeof body.allowMediaSharing === 'boolean' ? body.allowMediaSharing : true,
          allowPollsAndEvents: typeof body.allowPollsAndEvents === 'boolean' ? body.allowPollsAndEvents : true,
          topicsEnabled: typeof body.topicsEnabled === 'boolean' ? body.topicsEnabled : true,
          slowModeSec:
            typeof body.slowModeSec === 'number' && Number.isFinite(body.slowModeSec)
              ? Math.max(0, Math.min(900, Math.floor(body.slowModeSec)))
              : 0,
          disappearingSec:
            typeof body.disappearingSec === 'number' && Number.isFinite(body.disappearingSec)
              ? Math.max(0, Math.min(90 * 24 * 3600, Math.floor(body.disappearingSec)))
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
        this.conversations[convId] = conv;
        this.groupInvites[inviteCode] = {
          inviteCode,
          convId,
          title: cleanTitle,
          description: conv.description,
          createdBy: me.uid,
          active: true,
          createdAt: now,
        };
        await this.saveMessages(convId, [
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
        ]);
        await Promise.all([
          this.state.storage.put('conversations', this.conversations),
          this.state.storage.put('groupInvites', this.groupInvites),
        ]);
        for (const targetUid of Object.keys(members)) this.sendToUser(targetUid, { event: 'chats:refresh', convId });
        return jsonResponse(req, { convId, inviteCode, conversation: conv }, 201);
      }

      if (method === 'POST' && rawPath === '/api/chats/join') {
        const body = await readJsonBody(req);
        const rawCode = typeof body.inviteCode === 'string' ? body.inviteCode.trim().toUpperCase() : '';
        const invite = this.groupInvites[rawCode];
        if (!invite || !invite.active) return jsonResponse(req, { error: 'Invite code not found or expired.' }, 404);
        const conv = this.conversations[invite.convId];
        if (!conv || conv.status !== 'active') return jsonResponse(req, { error: 'Group is no longer active.' }, 404);
        const now = Date.now();
        if (!conv.members[me.uid]) {
          if (conv.approveNewMembers) {
            if (!Array.isArray(conv.pendingMemberUids)) conv.pendingMemberUids = [];
            if (!conv.pendingMemberUids.includes(me.uid)) {
              conv.pendingMemberUids.push(me.uid);
              conv.updatedAt = now;
              await this.state.storage.put('conversations', this.conversations);
              for (const m of Object.values(conv.members)) {
                if (m.role === 'owner' || m.role === 'admin') {
                  this.sendToUser(m.uid, { event: 'chat:sync', convId: conv.id, action: 'group-updated' });
                  this.sendToUser(m.uid, { event: 'chats:refresh', convId: conv.id });
                }
              }
            }
            return jsonResponse(req, { convId: conv.id, title: conv.title, pendingApproval: true });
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
          const msgs = await this.getMessages(conv.id);
          msgs.push({
            id: crypto.randomUUID(),
            convId: conv.id,
            senderId: me.uid,
            senderName: me.displayName,
            type: 'system',
            text: `${me.displayName} joined via invite code`,
            deliveryStatus: 'read',
            createdAt: now,
          });
          await Promise.all([
            this.state.storage.put('conversations', this.conversations),
            this.saveMessages(conv.id, msgs),
          ]);
          for (const uid of Object.keys(conv.members)) {
            this.sendToUser(uid, { event: 'chats:refresh', convId: conv.id });
          }
        }
        return jsonResponse(req, { convId: conv.id, title: conv.title });
      }

      // /api/chats/:convId & /api/chats/:convId/clear
      if (rawPath.startsWith('/api/chats/')) {
        const rest = rawPath.slice('/api/chats/'.length);
        const parts = rest.split('/');
        const convId = decodeURIComponent(parts[0] || '');
        if (method === 'PATCH' && parts.length === 1) {
          const prefKey = `${me.uid}__${convId}`;
          const existing = this.chatPrefs[prefKey] || {
            pinned: false,
            archived: false,
            muted: false,
            locked: false,
            unreadCount: 0,
          };
          const body = await readJsonBody(req);
          if (body.locked === true && !me.chatLockPinHash) {
            return jsonResponse(req, { error: 'Create your 4-digit lock passcode first.', requiresPinSetup: true }, 400);
          }
          this.chatPrefs[prefKey] = {
            pinned: typeof body.pinned === 'boolean' ? body.pinned : existing.pinned,
            archived: typeof body.archived === 'boolean' ? body.archived : existing.archived,
            muted: typeof body.muted === 'boolean' ? body.muted : existing.muted,
            locked: typeof body.locked === 'boolean' ? body.locked : Boolean(existing.locked),
            unreadCount: typeof body.unreadCount === 'number' ? Math.max(0, body.unreadCount) : existing.unreadCount,
          };
          await this.state.storage.put('chatPrefs', this.chatPrefs);
          this.sendToUser(me.uid, { event: 'chats:refresh', convId });
          return jsonResponse(req, { ok: true, prefs: this.chatPrefs[prefKey] });
        }
        if (method === 'POST' && parts.length === 2 && parts[1] === 'clear') {
          const conv = this.conversations[convId];
          if (!conv || (!conv.members[me.uid] && me.role === 'user')) return jsonResponse(req, { error: 'Conversation not found.' }, 404);
          await this.saveMessages(conv.id, []);
          conv.lastMessageText = '';
          conv.lastMessageSenderId = '';
          conv.lastMessageAt = Date.now();
          conv.pinnedMessageId = undefined;
          conv.pinnedMessagePreview = undefined;
          conv.updatedAt = Date.now();
          const prefKey = `${me.uid}__${conv.id}`;
          if (this.chatPrefs[prefKey]) this.chatPrefs[prefKey].unreadCount = 0;
          await Promise.all([
            this.state.storage.put('conversations', this.conversations),
            this.state.storage.put('chatPrefs', this.chatPrefs),
          ]);
          for (const uid of Object.keys(conv.members)) {
            this.sendToUser(uid, { event: 'chat:cleared', convId: conv.id });
            this.sendToUser(uid, { event: 'chats:refresh', convId: conv.id });
          }
          return jsonResponse(req, { ok: true });
        }
        if (method === 'DELETE' && parts.length === 1) {
          const conv = this.conversations[convId];
          if (!conv) return jsonResponse(req, { error: 'Conversation not found.' }, 404);
          delete this.chatPrefs[`${me.uid}__${conv.id}`];
          if (conv.members && conv.members[me.uid]) {
            delete conv.members[me.uid];
            conv.memberCount = Object.keys(conv.members).length;
            if (conv.memberCount === 0) conv.status = 'removed';
            conv.updatedAt = Date.now();
          }
          await Promise.all([
            this.state.storage.put('chatPrefs', this.chatPrefs),
            this.state.storage.put('conversations', this.conversations),
          ]);
          return jsonResponse(req, { ok: true });
        }
      }

      // --- Storage Summary ---
      if (method === 'GET' && rawPath === '/api/storage/summary') {
        const pointers = await this.buildUserChatPointers(me.uid);
        let mediaBytes = 0;
        let docBytes = 0;
        let stickerBytes = 0;
        const largeFiles: StorageLargeFileItem[] = [];
        const perChat: StoragePerChatItem[] = [];
        for (const ptr of pointers) {
          const msgs = await this.getMessages(ptr.convId);
          let chatBytes = 0;
          let mediaCount = 0;
          for (const m of msgs) {
            if (m.deletedForAll) continue;
            let size = typeof m.mediaSize === 'number' && m.mediaSize > 0 ? m.mediaSize : 0;
            if (size === 0 && m.type === 'sticker') size = 12 * 1024;
            if (size === 0 && m.text) size = encoder.encode(m.text).byteLength;
            chatBytes += size;
            if (m.type === 'image' || m.type === 'video' || m.type === 'audio') {
              mediaBytes += size;
              mediaCount++;
            } else if (m.type === 'document') {
              docBytes += size;
              mediaCount++;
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
        const summary: StorageSummaryResponse = {
          totalBytes: mediaBytes + docBytes + stickerBytes,
          mediaBytes,
          docBytes,
          stickerBytes,
          largeFiles: largeFiles.slice(0, 40),
          perChat,
        };
        return jsonResponse(req, summary);
      }

      // --- Conversations & Messages ---
      if (rawPath.startsWith('/api/conversations/')) {
        const segs = rawPath.slice('/api/conversations/'.length).split('/');
        const convId = decodeURIComponent(segs[0] || '');
        const conv = this.conversations[convId];

        if (segs.length === 1 && method === 'GET') {
          if (!conv) return jsonResponse(req, { error: 'Conversation not found.' }, 404);
          if (!conv.members[me.uid] && me.role === 'user') return jsonResponse(req, { error: 'Access denied.' }, 403);
          const members = Object.values(conv.members).map((m) => {
            const u = this.users[m.uid];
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
          const myRole = conv.members[me.uid]?.role;
          const isAdmin = myRole === 'owner' || myRole === 'admin' || me.role !== 'user';
          const pendingMembers = isAdmin
            ? (conv.pendingMemberUids || [])
                .map((uid) => this.users[uid])
                .filter((u): u is StoredUser => Boolean(u))
                .map((u) => ({
                  uid: u.uid,
                  displayName: u.displayName,
                  privateNumber: u.privateNumber,
                  photoURL: u.photoURL || '',
                  verified: Boolean(u.verified),
                }))
            : [];
          return jsonResponse(req, { conversation: conv, members, pendingMembers });
        }

        if (segs.length === 1 && method === 'PATCH') {
          if (!conv || (!conv.members[me.uid] && me.role === 'user')) return jsonResponse(req, { error: 'Conversation not found.' }, 404);
          const memberRole = conv.members[me.uid]?.role;
          const isAdmin = memberRole === 'owner' || memberRole === 'admin' || me.role !== 'user';
          if (conv.onlyAdminsEditInfo && !isAdmin) {
            return jsonResponse(req, { error: 'Only group admins can edit group details.' }, 403);
          }
          const body = await readJsonBody(req);
          if (typeof body.title === 'string' && body.title.trim()) conv.title = body.title.trim().slice(0, 60);
          if (typeof body.description === 'string') conv.description = body.description.trim().slice(0, 240);
          if (typeof body.photoURL === 'string') conv.photoURL = body.photoURL.slice(0, 500);
          let sysAdded = false;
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
            if (
              (body.pendingAction === 'approve' || body.pendingAction === 'reject') &&
              typeof body.targetUid === 'string'
            ) {
              const targetUid = body.targetUid;
              conv.pendingMemberUids = (conv.pendingMemberUids || []).filter((id) => id !== targetUid);
              if (body.pendingAction === 'approve') {
                const target = this.users[targetUid];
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
                  const msgs = await this.getMessages(conv.id);
                  msgs.push({
                    id: crypto.randomUUID(),
                    convId: conv.id,
                    senderId: target.uid,
                    senderName: target.displayName,
                    type: 'system',
                    text: `${target.displayName} joined the group`,
                    deliveryStatus: 'read',
                    createdAt: now,
                  });
                  await this.saveMessages(conv.id, msgs);
                  sysAdded = true;
                }
              }
            }
            if (
              (body.memberMuteAction === 'mute' || body.memberMuteAction === 'unmute') &&
              typeof body.targetUid === 'string'
            ) {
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
                  id: `top_${randomHex(4)}`,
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
              if (conv.inviteCode && this.groupInvites[conv.inviteCode]) {
                this.groupInvites[conv.inviteCode].active = false;
              }
              const newCode = randomHex(4).toUpperCase();
              conv.inviteCode = newCode;
              this.groupInvites[newCode] = {
                inviteCode: newCode,
                convId: conv.id,
                title: conv.title || 'Group',
                description: conv.description,
                createdBy: me.uid,
                active: true,
                createdAt: Date.now(),
              };
              await this.state.storage.put('groupInvites', this.groupInvites);
            }
          }
          conv.updatedAt = Date.now();
          await this.state.storage.put('conversations', this.conversations);
          for (const uid of Object.keys(conv.members)) {
            this.sendToUser(uid, { event: 'chat:sync', convId: conv.id, action: sysAdded ? 'refresh' : 'group-updated' });
            this.sendToUser(uid, { event: 'chats:refresh', convId: conv.id });
          }
          if (typeof body.targetUid === 'string') {
            this.sendToUser(body.targetUid, { event: 'chats:refresh', convId: conv.id });
          }
          return jsonResponse(req, { conversation: conv });
        }

        if (segs.length === 1 && method === 'DELETE') {
          if (!conv) return jsonResponse(req, { error: 'Conversation not found.' }, 404);
          const myRole = conv.members[me.uid]?.role;
          if (myRole !== 'owner' && me.role === 'user') {
            return jsonResponse(req, { error: 'Only the group owner can delete this group.' }, 403);
          }
          const memberIds = Object.keys(conv.members || {});
          if (conv.inviteCode && this.groupInvites[conv.inviteCode]) {
            this.groupInvites[conv.inviteCode].active = false;
            await this.state.storage.put('groupInvites', this.groupInvites);
          }
          conv.status = 'removed';
          conv.members = {};
          conv.memberCount = 0;
          conv.updatedAt = Date.now();
          await this.state.storage.put('conversations', this.conversations);
          for (const uid of memberIds) {
            this.sendToUser(uid, { event: 'chats:refresh', convId: conv.id });
            this.sendToUser(uid, { event: 'chat:sync', convId: conv.id, action: 'group-updated' });
          }
          return jsonResponse(req, { ok: true });
        }

        if (segs.length === 2 && segs[1] === 'members' && method === 'POST') {
          if (!conv || (!conv.members[me.uid] && me.role === 'user') || conv.type !== 'group') {
            return jsonResponse(req, { error: 'Group not found.' }, 404);
          }
          const myRole = conv.members[me.uid]?.role;
          const isAdmin = myRole === 'owner' || myRole === 'admin' || me.role !== 'user';
          if (conv.allowMemberInvites === false && !isAdmin) {
            return jsonResponse(req, { error: 'Only group admins can add new members.' }, 403);
          }
          const body = await readJsonBody(req);
          const targetUid = typeof body.uid === 'string' ? body.uid : '';
          const target = this.users[targetUid];
          if (!target) return jsonResponse(req, { error: 'User not found.' }, 404);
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
          await this.state.storage.put('conversations', this.conversations);
          for (const uid of Object.keys(conv.members)) {
            this.sendToUser(uid, { event: 'chats:refresh', convId: conv.id });
            this.sendToUser(uid, { event: 'chat:sync', convId: conv.id, action: 'group-updated' });
          }
          return jsonResponse(req, { ok: true, memberCount: conv.memberCount });
        }

        if (segs.length === 3 && segs[1] === 'members' && method === 'PATCH') {
          if (!conv || (!conv.members[me.uid] && me.role === 'user')) return jsonResponse(req, { error: 'Conversation not found.' }, 404);
          const myRole = conv.members[me.uid]?.role;
          if (myRole !== 'owner' && myRole !== 'admin' && me.role === 'user') {
            return jsonResponse(req, { error: 'Only group admins can update member roles.' }, 403);
          }
          const targetUid = decodeURIComponent(segs[2]);
          const targetMember = conv.members[targetUid];
          if (!targetMember) return jsonResponse(req, { error: 'Member not found.' }, 404);
          const body = await readJsonBody(req);
          const nextRole = body.role === 'admin' ? 'admin' : 'member';
          if (targetMember.role !== 'owner') {
            targetMember.role = nextRole;
            targetMember.updatedAt = Date.now();
            await this.state.storage.put('conversations', this.conversations);
            for (const uid of Object.keys(conv.members)) {
              this.sendToUser(uid, { event: 'chat:sync', convId: conv.id, action: 'group-updated' });
            }
          }
          return jsonResponse(req, { ok: true, member: targetMember });
        }

        if (segs.length === 3 && segs[1] === 'members' && method === 'DELETE') {
          if (!conv || (!conv.members[me.uid] && me.role === 'user')) return jsonResponse(req, { error: 'Conversation not found.' }, 404);
          const targetUid = decodeURIComponent(segs[2]);
          const isSelf = targetUid === me.uid;
          const myRole = conv.members[me.uid]?.role;
          if (!isSelf && myRole !== 'owner' && myRole !== 'admin' && me.role === 'user') {
            return jsonResponse(req, { error: 'Permission denied.' }, 403);
          }
          delete conv.members[targetUid];
          conv.mutedMemberUids = (conv.mutedMemberUids || []).filter((id) => id !== targetUid);
          conv.memberCount = Object.keys(conv.members).length;
          if (conv.memberCount === 0) conv.status = 'removed';
          conv.updatedAt = Date.now();
          await this.state.storage.put('conversations', this.conversations);
          this.sendToUser(targetUid, { event: 'chats:refresh', convId: conv.id });
          for (const uid of Object.keys(conv.members)) {
            this.sendToUser(uid, { event: 'chat:sync', convId: conv.id, action: 'group-updated' });
          }
          return jsonResponse(req, { ok: true });
        }

        if (segs.length === 2 && segs[1] === 'messages' && method === 'GET') {
          if (!conv) return jsonResponse(req, { error: 'Conversation not found.' }, 404);
          if (!conv.members[me.uid] && me.role === 'user') return jsonResponse(req, { error: 'Access denied.' }, 403);
          await this.flushDueScheduledMessages(conv.id);
          const now = Date.now();
          const rawMsgs = await this.getMessages(conv.id);
          const activeMsgs = rawMsgs.filter(
            (m) => (!m.expiresAt || m.expiresAt > now) && !(m.deletedForUids || []).includes(me.uid),
          );
          const prunedGlobal = rawMsgs.filter((m) => !m.expiresAt || m.expiresAt > now);
          const topicFilter = (url.searchParams.get('topicId') || '').trim();
          const msgs = topicFilter
            ? activeMsgs.filter((m) =>
                topicFilter === 'general' ? !m.topicId || m.topicId === 'general' : m.topicId === topicFilter,
              )
            : activeMsgs;

          const prefKey = `${me.uid}__${conv.id}`;
          if (this.chatPrefs[prefKey]) {
            this.chatPrefs[prefKey].unreadCount = 0;
            await this.state.storage.put('chatPrefs', this.chatPrefs);
          }
          let changed = prunedGlobal.length < rawMsgs.length;
          const readSenders = new Set<string>();
          if (me.privacy?.readReceipts !== false) {
            for (const m of msgs) {
              if (m.senderId !== me.uid && m.deliveryStatus !== 'read') {
                m.deliveryStatus = 'read';
                changed = true;
                readSenders.add(m.senderId);
                this.sendToUser(m.senderId, {
                  event: 'chat:receipt',
                  convId: conv.id,
                  msgId: m.id,
                  status: 'read',
                  byUid: me.uid,
                });
              }
            }
            for (const senderUid of readSenders) this.sendToUser(senderUid, { event: 'chats:refresh', convId: conv.id });
          }
          if (changed) await this.saveMessages(conv.id, prunedGlobal);
          const enrichedMsgs = msgs.map((m) => {
            const senderUser = this.users[m.senderId];
            return {
              ...m,
              senderNumber: m.senderNumber || senderUser?.privateNumber || conv.members?.[m.senderId]?.privateNumber,
              senderVerified: typeof m.senderVerified === 'boolean' ? m.senderVerified : Boolean(senderUser?.verified),
            };
          });
          return jsonResponse(req, { messages: enrichedMsgs });
        }

        if (segs.length === 2 && segs[1] === 'messages' && method === 'POST') {
          if (!conv || (!conv.members[me.uid] && me.role === 'user')) return jsonResponse(req, { error: 'Conversation not found.' }, 404);
          const body = await readJsonBody(req);
          const msgType = (body.type as ChatMessage['type']) || 'text';
          const now = Date.now();
          if (conv.type === 'group') {
            const memberRole = conv.members[me.uid]?.role;
            const isGroupAdmin = memberRole === 'owner' || memberRole === 'admin' || me.role !== 'user';
            if (!isGroupAdmin && (conv.mutedMemberUids || []).includes(me.uid)) {
              return jsonResponse(req, { error: 'You have been muted in this group by an administrator.' }, 403);
            }
            if (conv.onlyAdminsPost && !isGroupAdmin) {
              return jsonResponse(req, { error: 'Only group admins can send messages in this group.' }, 403);
            }
            if (
              conv.allowMediaSharing === false &&
              !isGroupAdmin &&
              (msgType === 'image' || msgType === 'video' || msgType === 'audio' || msgType === 'document' || msgType === 'sticker')
            ) {
              return jsonResponse(req, { error: 'Media and sticker sharing is disabled in this group.' }, 403);
            }
            if (conv.allowPollsAndEvents === false && !isGroupAdmin && (msgType === 'poll' || msgType === 'event')) {
              return jsonResponse(req, { error: 'Polls and events are restricted to group admins.' }, 403);
            }
            if (conv.slowModeSec && conv.slowModeSec > 0 && !isGroupAdmin) {
              const slowKey = `${conv.id}__${me.uid}`;
              const lastAt = this.groupSlowModeLastPost.get(slowKey) || 0;
              const elapsedMs = now - lastAt;
              const cooldownMs = conv.slowModeSec * 1000;
              if (elapsedMs < cooldownMs) {
                const waitSec = Math.ceil((cooldownMs - elapsedMs) / 1000);
                return jsonResponse(req, { error: `Slow mode enabled: please wait ${waitSec}s before sending again.` }, 429);
              }
              this.groupSlowModeLastPost.set(slowKey, now);
            }
          }
          const recipientUids = Object.keys(conv.members).filter((uid) => uid !== me.uid);
          if (conv.type === 'direct' && recipientUids.length === 1) {
            const peerUid = recipientUids[0];
            if (peerUid === OFFICIAL_MEETYOU_UID && me.role === 'user') {
              const allowed =
                typeof me.canMessageOfficial === 'boolean'
                  ? me.canMessageOfficial
                  : this.siteConfig.allowOfficialUserMessages !== false;
              if (!allowed) {
                return jsonResponse(
                  req,
                  { error: `Sending messages to ${this.siteConfig.appName} is currently disabled by the administrator.` },
                  403,
                );
              }
            }
            const iBlockedPeer = (this.blocked[me.uid] || []).some((b) => b.blockedUid === peerUid);
            const peerBlockedMe = (this.blocked[peerUid] || []).some((b) => b.blockedUid === me.uid);
            if (iBlockedPeer || peerBlockedMe) {
              return jsonResponse(req, { error: 'Messaging is blocked between these accounts.' }, 403);
            }
          }
          const isViewOnceMedia = Boolean(body.viewOnce && (body.type === 'image' || body.type === 'video'));
          const effectiveTimerSec =
            conv.disappearingSec || me.defaultDisappearingSec || this.siteConfig.defaultDisappearingSec || 0;
          const msg: ChatMessage = {
            id: typeof body.id === 'string' && body.id ? body.id : crypto.randomUUID(),
            convId: conv.id,
            senderId: me.uid,
            senderName: me.displayName,
            senderNumber: me.privateNumber,
            senderVerified: Boolean(me.verified),
            type: (body.type as ChatMessage['type']) || 'text',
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
            location: body.location && typeof body.location === 'object' ? (body.location as ChatMessage['location']) : undefined,
            sharedContact:
              body.sharedContact && typeof body.sharedContact === 'object'
                ? (body.sharedContact as ChatMessage['sharedContact'])
                : undefined,
            poll:
              body.type === 'poll' && body.poll && typeof body.poll === 'object'
                ? (body.poll as ChatMessage['poll'])
                : undefined,
            eventPayload:
              body.type === 'event' && body.eventPayload && typeof body.eventPayload === 'object'
                ? (body.eventPayload as ChatMessage['eventPayload'])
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
          const msgs = await this.getMessages(conv.id);
          msgs.push(msg);
          await this.saveMessages(conv.id, msgs);

          const preview = msg.viewOnce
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

          for (const targetUid of recipientUids) {
            const prefKey = `${targetUid}__${conv.id}`;
            const existing = this.chatPrefs[prefKey] || { pinned: false, archived: false, muted: false, unreadCount: 0 };
            this.chatPrefs[prefKey] = {
              ...existing,
              archived: false,
              unreadCount: (existing.unreadCount || 0) + 1,
            };
            this.sendToUser(targetUid, { event: 'chat:message', convId: conv.id, message: msg, senderId: me.uid });
            if (!existing.muted && !msg.silent) {
              await this.pushUserNotification(targetUid, {
                senderId: me.uid,
                type: 'message',
                title: conv.type === 'group' ? `${conv.title}: ${me.displayName}` : me.displayName,
                body: preview,
                refId: conv.id,
              });
            }
          }
          this.sendToUser(me.uid, { event: 'chat:message', convId: conv.id, message: msg, senderId: me.uid });
          await Promise.all([
            this.state.storage.put('conversations', this.conversations),
            this.state.storage.put('chatPrefs', this.chatPrefs),
          ]);
          return jsonResponse(req, { message: msg }, 201);
        }

        if (segs.length === 3 && segs[1] === 'messages' && method === 'PATCH') {
          if (!conv || (!conv.members[me.uid] && me.role === 'user')) return jsonResponse(req, { error: 'Conversation not found.' }, 404);
          const msgId = decodeURIComponent(segs[2]);
          const msgs = await this.getMessages(conv.id);
          const msg = msgs.find((m) => m.id === msgId);
          if (!msg) return jsonResponse(req, { error: 'Message not found.' }, 404);
          const body = await readJsonBody(req);
          const now = Date.now();
          let syncAction = 'update';
          const syncData: Record<string, unknown> = {};
          if (typeof body.reactionEmoji === 'string') {
            if (msg.deletedForAll) {
              return jsonResponse(req, { error: 'Cannot react to a deleted message.' }, 400);
            }
            const emojiVal = body.reactionEmoji.trim().slice(0, 16);
            if (!emojiVal) {
              return jsonResponse(req, { error: 'Reaction emoji is required.' }, 400);
            }
            const nextReactions: Record<string, string> = { ...(msg.reactions || {}) };
            if (nextReactions[me.uid] === emojiVal) delete nextReactions[me.uid];
            else nextReactions[me.uid] = emojiVal;
            msg.reactions = nextReactions;
            syncAction = 'react';
            syncData.reactions = msg.reactions;
          }
          if (typeof body.editText === 'string') {
            if (msg.senderId !== me.uid && me.role === 'user') {
              return jsonResponse(req, { error: 'You can only edit your own messages.' }, 403);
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
            if (!msg.deletedForUids.includes(me.uid)) msg.deletedForUids.push(me.uid);
            msg.updatedAt = now;
            await this.saveMessages(conv.id, msgs);
            this.sendToUser(me.uid, { event: 'chat:sync', convId: conv.id, action: 'deleteForMe', msgId: msg.id, byUid: me.uid });
            return jsonResponse(req, { ok: true, deletedForMe: true });
          }
          if (body.deleteForAll === true) {
            const isOfficialDropDelete =
              Boolean(msg.officialDropId) && (me.uid === OFFICIAL_MEETYOU_UID || me.role !== 'user');
            if (msg.senderId !== me.uid && !isOfficialDropDelete) {
              return jsonResponse(req, { error: 'You can only delete your own messages for everyone.' }, 403);
            }
            msg.deletedForAll = true;
            msg.text = '';
            msg.ciphertext = undefined;
            msg.mediaUrl = undefined;
            syncAction = 'deleteForAll';
            if (msg.officialDropId && (me.uid === OFFICIAL_MEETYOU_UID || me.role !== 'user')) {
              const drop = this.officialBroadcastHistory.find((d) => d.id === msg.officialDropId);
              if (drop) {
                drop.deleted = true;
                await this.state.storage.put('meta:officialDrops', this.officialBroadcastHistory);
              }
            }
            if (msgs[msgs.length - 1]?.id === msg.id) {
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
          await Promise.all([
            this.saveMessages(conv.id, msgs),
            this.state.storage.put('conversations', this.conversations),
          ]);
          for (const uid of Object.keys(conv.members)) {
            this.sendToUser(uid, {
              event: 'chat:sync',
              convId: conv.id,
              action: syncAction,
              msgId: msg.id,
              data: syncData,
              message: msg,
              byUid: me.uid,
            });
          }
          return jsonResponse(req, { message: msg });
        }

        if (segs.length === 4 && segs[1] === 'messages' && segs[3] === 'vote' && method === 'POST') {
          if (!conv || (!conv.members[me.uid] && me.role === 'user')) return jsonResponse(req, { error: 'Conversation not found.' }, 404);
          const msgId = decodeURIComponent(segs[2]);
          const msgs = await this.getMessages(conv.id);
          const msg = msgs.find((m) => m.id === msgId);
          if (!msg || msg.type !== 'poll' || !msg.poll) return jsonResponse(req, { error: 'Poll message not found.' }, 404);
          const body = await readJsonBody(req);
          const optionId = typeof body.optionId === 'string' ? body.optionId : '';
          const targetOption = msg.poll.options.find((o) => o.id === optionId);
          if (!targetOption) return jsonResponse(req, { error: 'Invalid poll option.' }, 400);
          const alreadyVoted = targetOption.voterUids.includes(me.uid);
          if (!msg.poll.allowMultiple) {
            for (const opt of msg.poll.options) opt.voterUids = opt.voterUids.filter((u) => u !== me.uid);
            if (!alreadyVoted) targetOption.voterUids.push(me.uid);
          } else if (alreadyVoted) {
            targetOption.voterUids = targetOption.voterUids.filter((u) => u !== me.uid);
          } else {
            targetOption.voterUids.push(me.uid);
          }
          msg.updatedAt = Date.now();
          await this.saveMessages(conv.id, msgs);
          return jsonResponse(req, { message: msg });
        }

        if (segs.length === 4 && segs[1] === 'messages' && segs[3] === 'view-once' && method === 'POST') {
          if (!conv || (!conv.members[me.uid] && me.role === 'user')) return jsonResponse(req, { error: 'Conversation not found.' }, 404);
          const msgId = decodeURIComponent(segs[2]);
          const msgs = await this.getMessages(conv.id);
          const msg = msgs.find((m) => m.id === msgId);
          if (!msg || !msg.viewOnce) return jsonResponse(req, { error: 'View-once message not found.' }, 404);
          if (!Array.isArray(msg.viewedByUids)) msg.viewedByUids = [];
          if (!msg.viewedByUids.includes(me.uid)) msg.viewedByUids.push(me.uid);
          if (me.uid !== msg.senderId) {
            msg.mediaUrl = undefined;
            msg.text = undefined;
          }
          msg.updatedAt = Date.now();
          await this.saveMessages(conv.id, msgs);
          for (const uid of Object.keys(conv.members)) {
            this.sendToUser(uid, {
              event: 'chat:sync',
              convId: conv.id,
              action: 'update',
              msgId: msg.id,
              message: msg,
              byUid: me.uid,
            });
          }
          return jsonResponse(req, { message: msg });
        }

        if (segs.length === 2 && segs[1] === 'scheduled' && method === 'GET') {
          if (!conv || (!conv.members[me.uid] && me.role === 'user')) return jsonResponse(req, { error: 'Conversation not found.' }, 404);
          await this.flushDueScheduledMessages(conv.id);
          const items = (this.scheduledMessages[conv.id] || [])
            .filter((s) => s.senderId === me.uid)
            .slice()
            .sort((a, b) => a.scheduledAt - b.scheduledAt);
          return jsonResponse(req, { scheduled: items });
        }

        if (segs.length === 2 && segs[1] === 'scheduled' && method === 'POST') {
          if (!conv || (!conv.members[me.uid] && me.role === 'user')) return jsonResponse(req, { error: 'Conversation not found.' }, 404);
          if (conv.type === 'group' && conv.onlyAdminsPost) {
            const role = conv.members[me.uid]?.role;
            if (role !== 'owner' && role !== 'admin' && me.role === 'user') {
              return jsonResponse(req, { error: 'Only group admins can send messages in this group.' }, 403);
            }
          }
          const body = await readJsonBody(req);
          const scheduledAt = Number(body.scheduledAt || 0);
          if (!Number.isFinite(scheduledAt) || scheduledAt < Date.now() - 5000) {
            return jsonResponse(req, { error: 'Choose a valid future date and time to schedule your message.' }, 400);
          }
          const cleanText = typeof body.text === 'string' ? body.text.trim().slice(0, 2000) : '';
          const mediaUrl = typeof body.mediaUrl === 'string' ? body.mediaUrl.trim() : undefined;
          if (!cleanText && !mediaUrl) {
            return jsonResponse(req, { error: 'Enter a message or attach media to schedule.' }, 400);
          }
          if (!this.scheduledMessages[conv.id]) this.scheduledMessages[conv.id] = [];
          const item: ScheduledMessageItem = {
            id: `sched_${randomHex(6)}`,
            convId: conv.id,
            senderId: me.uid,
            senderName: me.displayName,
            type: (body.type as ChatMessage['type']) || 'text',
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
          this.scheduledMessages[conv.id].push(item);
          await this.state.storage.put('scheduledMessages', this.scheduledMessages);
          return jsonResponse(req, { item }, 201);
        }

        if (segs.length === 3 && segs[1] === 'scheduled' && method === 'DELETE') {
          const schedId = decodeURIComponent(segs[2]);
          const queue = this.scheduledMessages[convId] || [];
          const target = queue.find((s) => s.id === schedId);
          if (!target) return jsonResponse(req, { error: 'Scheduled message not found.' }, 404);
          if (target.senderId !== me.uid && me.role === 'user') {
            return jsonResponse(req, { error: 'Only the sender can cancel this scheduled message.' }, 403);
          }
          this.scheduledMessages[convId] = queue.filter((s) => s.id !== schedId);
          await this.state.storage.put('scheduledMessages', this.scheduledMessages);
          return jsonResponse(req, { ok: true });
        }

        if (segs.length === 3 && segs[1] === 'media' && method === 'DELETE') {
          if (!conv || !conv.members[me.uid]) return jsonResponse(req, { error: 'Conversation not found.' }, 404);
          const msgId = decodeURIComponent(segs[2]);
          const msgs = await this.getMessages(conv.id);
          const target = msgs.find((m) => m.id === msgId);
          if (!target) return jsonResponse(req, { error: 'Media message not found.' }, 404);
          if (target.mediaUrl && target.mediaUrl.startsWith('/api/media/')) {
            const fileId = target.mediaUrl.replace('/api/media/', '');
            const meta = await this.state.storage.get<MediaMeta>(`media_meta:${fileId}`);
            const deletions: Array<Promise<boolean>> = [
              this.state.storage.delete(`media:${fileId}`),
              this.state.storage.delete(`media_meta:${fileId}`),
            ];
            if (meta?.chunkCount) {
              for (let i = 0; i < meta.chunkCount; i++) {
                deletions.push(this.state.storage.delete(`media:${fileId}:chunk:${i}`));
              }
            }
            await Promise.all(deletions);
          }
          target.deletedForAll = true;
          target.mediaUrl = undefined;
          target.mediaSize = 0;
          target.text = '';
          target.updatedAt = Date.now();
          if (msgs[msgs.length - 1]?.id === target.id) {
            conv.lastMessageText = 'This message was deleted';
            conv.updatedAt = Date.now();
            await this.state.storage.put('conversations', this.conversations);
          }
          await this.saveMessages(conv.id, msgs);
          return jsonResponse(req, { ok: true });
        }
      }

      // --- Statuses & Music ---
      if (method === 'GET' && rawPath === '/api/statuses') {
        const now = Date.now();
        const myContacts = new Set((this.contacts[me.uid] || []).map((c) => c.contactUid));
        const list = Object.values(this.statuses)
          .filter((s) => {
            if (s.expiresAt && s.expiresAt <= now) return false;
            if (s.uid === me.uid) return true;
            if (Array.isArray(s.excludedUids) && s.excludedUids.includes(me.uid)) return false;
            const author = this.users[s.uid];
            if (s.closeFriendsOnly || s.visibility === 'close_friends') {
              return Boolean(author?.closeFriendUids?.includes(me.uid));
            }
            if (s.visibility === 'everyone' || s.visibility === 'excluded') return true;
            return myContacts.has(s.uid);
          })
          .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
          .map((s) => ({ ...s, authorVerified: Boolean(this.users[s.uid]?.verified) }));
        return jsonResponse(req, { statuses: list });
      }

      if (method === 'POST' && rawPath === '/api/statuses') {
        if (this.siteConfig.allowStatusPosting === false && me.role === 'user') {
          return jsonResponse(req, { error: 'Status posting is currently paused by the administrator.' }, 403);
        }
        const body = await readJsonBody(req);
        const now = Date.now();
        const excludedUids = Array.isArray(body.excludedUids)
          ? body.excludedUids.filter((id): id is string => typeof id === 'string').slice(0, 200)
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
          textOverlay: body.textOverlay && typeof body.textOverlay === 'object' ? (body.textOverlay as StatusUpdate['textOverlay']) : undefined,
          stickerOverlay:
            body.stickerOverlay && typeof body.stickerOverlay === 'object'
              ? (body.stickerOverlay as StatusUpdate['stickerOverlay'])
              : undefined,
          textStyle: body.textStyle === 'serif' || body.textStyle === 'mono' ? body.textStyle : 'sans',
          excludedUids,
          closeFriendsOnly,
          visibility: vis,
          expiresAt: now + 24 * 60 * 60 * 1000,
          viewCount: 0,
          viewers: [],
          createdAt: now,
        };
        this.statuses[st.id] = st;
        await this.state.storage.put('statuses', this.statuses);
        await this.recordActivity('status', me.uid, me.displayName, `Posted a ${st.type} status`, st.id);
        this.broadcastAll({ event: 'status:new', status: st });
        return jsonResponse(req, { status: st }, 201);
      }

      if (method === 'POST' && rawPath.startsWith('/api/statuses/') && rawPath.endsWith('/view')) {
        const id = decodeURIComponent(rawPath.slice('/api/statuses/'.length, -'/view'.length));
        const st = this.statuses[id];
        if (!st) return jsonResponse(req, { error: 'Status not found.' }, 404);
        const body = await readJsonBody(req);
        if (st.uid !== me.uid) {
          if (!st.viewers) st.viewers = [];
          const existing = st.viewers.find((v) => v.uid === me.uid);
          const reaction = typeof body.reaction === 'string' ? body.reaction : undefined;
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
          await this.state.storage.put('statuses', this.statuses);
        }
        return jsonResponse(req, { status: st });
      }

      if (method === 'DELETE' && rawPath.startsWith('/api/statuses/')) {
        const id = decodeURIComponent(rawPath.slice('/api/statuses/'.length));
        const st = this.statuses[id];
        if (!st) return jsonResponse(req, { error: 'Status not found.' }, 404);
        if (st.uid !== me.uid && me.role === 'user') {
          return jsonResponse(req, { error: 'Cannot delete another user status.' }, 403);
        }
        delete this.statuses[id];
        await this.state.storage.put('statuses', this.statuses);
        return jsonResponse(req, { ok: true });
      }

      // --- Calls & Scheduled Calls ---
      if (method === 'GET' && rawPath === '/api/calls') {
        const list = Object.values(this.calls)
          .filter((c) => c.participantIds.includes(me.uid))
          .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
          .map((c) => ({
            ...c,
            callerVerified: Boolean(this.users[c.callerId]?.verified),
            calleeVerified: Boolean(this.users[c.calleeId]?.verified),
          }));
        return jsonResponse(req, { calls: list });
      }

      if (method === 'POST' && rawPath === '/api/calls') {
        if (!this.siteConfig.allowCalls && me.role === 'user') {
          return jsonResponse(req, { error: 'Calling is currently disabled by the administrator.' }, 403);
        }
        const body = await readJsonBody(req);
        const callee = typeof body.calleeId === 'string' ? this.users[body.calleeId] : undefined;
        if (!callee) return jsonResponse(req, { error: 'Recipient not found.' }, 404);
        if (callee.uid === me.uid || body.convId === `dm_${me.uid}_${me.uid}`) {
          return jsonResponse(req, { error: 'Calls are not available in Saved Messages.' }, 400);
        }
        if (callee.uid === OFFICIAL_MEETYOU_UID || callee.isOfficialSystemAccount) {
          return jsonResponse(req, { error: 'The official MEET YOU account does not accept calls.' }, 403);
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
        this.calls[record.id] = record;
        await this.state.storage.put('calls', this.calls);
        if (!this.userSockets.has(callee.uid)) {
          await this.pushUserNotification(callee.uid, {
            senderId: me.uid,
            type: 'call_incoming',
            title: `Incoming ${record.callType} call`,
            body: `${me.displayName} is calling you`,
            refId: record.id,
          });
        }
        return jsonResponse(req, { call: record }, 201);
      }

      if (method === 'GET' && rawPath === '/api/calls/scheduled') {
        const list = Object.values(this.scheduledCalls)
          .filter((s) => s.creatorUid === me.uid || s.peerUid === me.uid)
          .sort((a, b) => a.scheduledAt - b.scheduledAt);
        return jsonResponse(req, { scheduledCalls: list });
      }

      if (method === 'POST' && rawPath === '/api/calls/scheduled') {
        const body = await readJsonBody(req);
        const peer = typeof body.peerUid === 'string' ? this.users[body.peerUid] : undefined;
        if (!peer) return jsonResponse(req, { error: 'Selected contact not found.' }, 404);
        const scheduledAt = Number(body.scheduledAt);
        if (!Number.isFinite(scheduledAt) || scheduledAt <= 0) {
          return jsonResponse(req, { error: 'Valid scheduled date/time is required.' }, 400);
        }
        const item: ScheduledCallItem = {
          id: crypto.randomUUID(),
          creatorUid: me.uid,
          peerUid: peer.uid,
          peerName: peer.displayName,
          peerNumber: peer.privateNumber,
          callType: body.callType === 'video' ? 'video' : 'voice',
          title:
            typeof body.title === 'string' && body.title.trim()
              ? body.title.trim().slice(0, 80)
              : `Scheduled ${body.callType === 'video' ? 'Video' : 'Voice'} Call`,
          scheduledAt,
          createdAt: Date.now(),
        };
        this.scheduledCalls[item.id] = item;
        await this.state.storage.put('scheduledCalls', this.scheduledCalls);
        return jsonResponse(req, { scheduledCall: item }, 201);
      }

      if (method === 'DELETE' && rawPath.startsWith('/api/calls/scheduled/')) {
        const id = decodeURIComponent(rawPath.slice('/api/calls/scheduled/'.length));
        const item = this.scheduledCalls[id];
        if (!item) return jsonResponse(req, { error: 'Scheduled call not found.' }, 404);
        if (item.creatorUid !== me.uid && item.peerUid !== me.uid && me.role === 'user') {
          return jsonResponse(req, { error: 'Not authorized to remove this scheduled call.' }, 403);
        }
        delete this.scheduledCalls[id];
        await this.state.storage.put('scheduledCalls', this.scheduledCalls);
        return jsonResponse(req, { ok: true });
      }

      if (method === 'GET' && rawPath === '/api/calls/pending') {
        this.pruneExpiredCallQueues();
        const offers: Array<{ offer: Record<string, unknown>; candidates: Array<{ fromUid: string; candidate: unknown }> }> = [];
        for (const [cid, entry] of this.pendingCallOffers.entries()) {
          if (entry.calleeId === me.uid) {
            offers.push({ offer: entry.offerPayload, candidates: [...entry.candidates] });
            this.pendingCallOffers.delete(cid);
          }
        }
        const signals = (this.pendingCallSignals.get(me.uid) || []).map((item) => item.payload);
        this.pendingCallSignals.delete(me.uid);
        return jsonResponse(req, { offers, signals });
      }

      if (method === 'POST' && rawPath.startsWith('/api/calls/') && rawPath.endsWith('/signal')) {
        const callId = decodeURIComponent(rawPath.slice('/api/calls/'.length, -'/signal'.length));
        const body = await readJsonBody(req);
        const event = typeof body.event === 'string' ? body.event : '';
        const targetUid = typeof body.targetUid === 'string' ? body.targetUid : '';
        if (!callId || !event || !targetUid) {
          return jsonResponse(req, { error: 'callId, event, and targetUid are required.' }, 400);
        }
        if (event === 'call:offer') {
          const targetUser = this.users[targetUid];
          if (
            !targetUser ||
            targetUser.uid === me.uid ||
            targetUser.accountStatus === 'banned' ||
            targetUser.accountStatus === 'suspended' ||
            targetUser.uid === OFFICIAL_MEETYOU_UID ||
            targetUser.isOfficialSystemAccount
          ) {
            return jsonResponse(req, { error: 'Recipient is unavailable' }, 404);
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
          const delivered = this.sendToUser(targetUid, offerPayload);
          if (delivered === 0) {
            this.pendingCallOffers.set(callId, {
              callId,
              callerId: me.uid,
              calleeId: targetUid,
              offerPayload,
              candidates: [],
              expiresAt: Date.now() + 65_000,
            });
            await this.pushUserNotification(targetUid, {
              senderId: me.uid,
              type: 'call_incoming',
              title: `Incoming ${offerPayload.callType === 'video' ? 'video' : 'voice'} call`,
              body: `${String(offerPayload.callerName || me.displayName)} is calling you`,
              refId: callId,
            });
          }
          return jsonResponse(req, { ok: true, delivered, queued: delivered === 0 });
        }
        if (event === 'call:ice-candidate' && body.candidate) {
          const payload = { event: 'call:ice-candidate', callId, fromUid: me.uid, candidate: body.candidate };
          const delivered = this.sendToUser(targetUid, payload);
          if (delivered === 0) {
            const pendingOffer = this.pendingCallOffers.get(callId);
            if (pendingOffer && pendingOffer.calleeId === targetUid) {
              pendingOffer.candidates.push({ fromUid: me.uid, candidate: body.candidate });
            } else {
              this.queuePendingCallSignal(targetUid, payload);
            }
          }
          return jsonResponse(req, { ok: true, delivered });
        }
        if (event === 'call:answer') {
          this.pendingCallOffers.delete(callId);
          const payload = { event: 'call:answer', callId, calleeId: me.uid, sdp: body.sdp };
          const delivered = this.sendToUser(targetUid, payload);
          if (delivered === 0) this.queuePendingCallSignal(targetUid, payload);
          this.sendToUser(me.uid, { event: 'call:answered-elsewhere', callId });
          return jsonResponse(req, { ok: true, delivered });
        }
        if (event === 'call:ringing') {
          const payload = { event: 'call:ringing', callId, byUid: me.uid };
          const delivered = this.sendToUser(targetUid, payload);
          if (delivered === 0) this.queuePendingCallSignal(targetUid, payload, 15_000);
          return jsonResponse(req, { ok: true, delivered });
        }
        if (event === 'call:renegotiate' || event === 'call:renegotiate-answer') {
          const payload = { event, callId, fromUid: me.uid, sdp: body.sdp };
          const delivered = this.sendToUser(targetUid, payload);
          if (delivered === 0) this.queuePendingCallSignal(targetUid, payload);
          return jsonResponse(req, { ok: true, delivered });
        }
        if (event === 'call:reject' || event === 'call:busy' || event === 'call:end') {
          this.pendingCallOffers.delete(callId);
          const payload = { event, callId, fromUid: me.uid, reason: typeof body.reason === 'string' ? body.reason : '' };
          const delivered = this.sendToUser(targetUid, payload);
          if (delivered === 0) this.queuePendingCallSignal(targetUid, payload, 15_000);
          this.sendToUser(me.uid, { event, callId, fromUid: me.uid });
          return jsonResponse(req, { ok: true, delivered });
        }
        if (event === 'call:group-offer') {
          const convId = typeof body.convId === 'string' ? body.convId : '';
          const conv = this.conversations[convId];
          if (!conv || (!conv.members[me.uid] && me.role === 'user')) {
            return jsonResponse(req, { error: 'Group not found.' }, 404);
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
            const d = this.sendToUser(uid, offerPayload);
            if (d > 0) delivered++;
            else this.queuePendingCallSignal(uid, offerPayload, 45_000);
          }
          return jsonResponse(req, { ok: true, delivered, targetCount: targets.length });
        }
        if (
          event === 'call:group-join' ||
          event === 'call:group-leave' ||
          event === 'call:group-end' ||
          event === 'call:group-signal'
        ) {
          const convId = typeof body.convId === 'string' ? body.convId : '';
          const conv = convId ? this.conversations[convId] : undefined;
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
            const delivered = this.sendToUser(targetUid, payload);
            if (delivered === 0) this.queuePendingCallSignal(targetUid, payload, 20_000);
            return jsonResponse(req, { ok: true, delivered });
          }
          let delivered = 0;
          const recipients = conv ? Object.keys(conv.members).filter((uid) => uid !== me.uid) : [];
          for (const uid of recipients) {
            const d = this.sendToUser(uid, payload);
            if (d > 0) delivered++;
          }
          return jsonResponse(req, { ok: true, delivered });
        }
        return jsonResponse(req, { error: 'Unsupported signal event' }, 400);
      }

      if (method === 'PATCH' && rawPath.startsWith('/api/calls/')) {
        const id = decodeURIComponent(rawPath.slice('/api/calls/'.length));
        const record = this.calls[id];
        if (!record || !record.participantIds.includes(me.uid)) {
          return jsonResponse(req, { error: 'Call record not found.' }, 404);
        }
        const body = await readJsonBody(req);
        if (typeof body.status === 'string') record.status = body.status as CallRecord['status'];
        if (typeof body.durationSec === 'number') record.durationSec = Math.max(0, Math.floor(body.durationSec));
        if (typeof body.recordingUrl === 'string' && body.recordingUrl.trim()) {
          const rUrl = body.recordingUrl.trim().slice(0, 600);
          if (/^(https?:\/\/|\/uploads\/|\/api\/media\/)/i.test(rUrl)) {
            record.recordingUrl = rUrl;
            record.recordedByUid = me.uid;
          }
        }
        if (typeof body.recordingMime === 'string') record.recordingMime = body.recordingMime.trim().slice(0, 80);
        if (typeof body.recordingSize === 'number' && Number.isFinite(body.recordingSize)) {
          record.recordingSize = Math.max(0, Math.floor(body.recordingSize));
        }
        record.updatedAt = Date.now();
        await this.state.storage.put('calls', this.calls);
        return jsonResponse(req, { call: record });
      }

      // --- Notifications & Reports ---
      if (method === 'GET' && rawPath === '/api/notifications') {
        return jsonResponse(req, { notifications: this.notifications[me.uid] || [] });
      }

      if (method === 'PATCH' && rawPath.startsWith('/api/notifications/') && rawPath.endsWith('/read')) {
        const id = decodeURIComponent(rawPath.slice('/api/notifications/'.length, -'/read'.length));
        const item = (this.notifications[me.uid] || []).find((n) => n.id === id);
        if (item) {
          item.read = true;
          await this.state.storage.put('notifications', this.notifications);
        }
        return jsonResponse(req, { ok: true });
      }

      if (method === 'POST' && rawPath === '/api/notifications/read-all') {
        (this.notifications[me.uid] || []).forEach((n) => {
          n.read = true;
        });
        await this.state.storage.put('notifications', this.notifications);
        return jsonResponse(req, { ok: true });
      }

      if (method === 'POST' && rawPath === '/api/reports') {
        const body = await readJsonBody(req);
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
        this.reports[report.id] = report;
        await this.state.storage.put('reports', this.reports);
        return jsonResponse(req, { report }, 201);
      }

      // --- Admin / Founder God-Mode Routes ---
      if (rawPath.startsWith('/api/admin/')) {
        if (me.role !== 'admin' && me.role !== 'founder') {
          return jsonResponse(req, { error: 'Administrator privileges required.' }, 403);
        }

        if (method === 'GET' && rawPath === '/api/admin/overview') {
          let totalMessages = 0;
          for (const conv of Object.values(this.conversations)) {
            totalMessages += (await this.getMessages(conv.id)).length;
          }
          return jsonResponse(req, {
            users: Object.values(this.users)
              .map((u) => ({ ...sanitizeUser(u), isOnline: this.userSockets.has(u.uid) }))
              .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)),
            conversations: Object.values(this.conversations).sort(
              (a, b) => (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0),
            ),
            reports: Object.values(this.reports).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)),
            announcements: Object.values(this.announcements).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)),
            statuses: Object.values(this.statuses).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)),
            calls: Object.values(this.calls).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)),
            stickers: Object.values(this.stickers).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)),
            scheduledCalls: Object.values(this.scheduledCalls).sort((a, b) => a.scheduledAt - b.scheduledAt),
            totalMessages,
            activityFeed: this.activityFeed,
            auditLogs: this.auditLogs,
            siteConfig: this.siteConfig,
            onlineUids: Array.from(this.userSockets.keys()),
            callMetrics: this.callMetrics,
          });
        }

        if (method === 'GET' && rawPath === '/api/admin/export-backup') {
          let messagesCount = 0;
          for (const conv of Object.values(this.conversations)) {
            messagesCount += (await this.getMessages(conv.id)).length;
          }
          await this.addAuditLog(me, 'ADMIN_EXPORT_BACKUP', 'system', 'backup', 'Exported backup JSON');
          return jsonResponse(req, {
            exportedAt: new Date().toISOString(),
            appName: this.siteConfig.appName,
            siteConfig: this.siteConfig,
            users: Object.values(this.users).map((u) => sanitizeUser(u)),
            conversations: Object.values(this.conversations),
            messagesCount,
            statuses: Object.values(this.statuses),
            calls: Object.values(this.calls),
            stickers: Object.values(this.stickers),
            reports: Object.values(this.reports),
            announcements: Object.values(this.announcements),
            auditLogs: this.auditLogs,
          });
        }

        if (method === 'POST' && rawPath === '/api/admin/users/bulk-verify') {
          const body = await readJsonBody(req);
          const verified = Boolean(body.verified);
          let updated = 0;
          for (const u of Object.values(this.users)) {
            if (u.accountStatus === 'active' && u.verified !== verified) {
              u.verified = verified;
              u.updatedAt = Date.now();
              updated++;
              this.broadcastAll({ event: 'user:updated', user: sanitizeUser(u) });
            }
          }
          await this.state.storage.put('users', this.users);
          await this.addAuditLog(me, 'ADMIN_BULK_VERIFY', 'users', 'bulk', `Set verified=${verified} on ${updated} accounts`);
          return jsonResponse(req, { ok: true, updated });
        }

        if (method === 'POST' && rawPath === '/api/admin/statuses/purge-expired') {
          const now = Date.now();
          let removed = 0;
          for (const [id, st] of Object.entries(this.statuses)) {
            if (st.expiresAt && st.expiresAt <= now) {
              delete this.statuses[id];
              removed++;
            }
          }
          await this.state.storage.put('statuses', this.statuses);
          await this.addAuditLog(me, 'ADMIN_PURGE_STATUSES', 'statuses', 'expired', `Purged ${removed} expired statuses`);
          return jsonResponse(req, { ok: true, removed });
        }

        if (method === 'POST' && rawPath === '/api/admin/users/delete-all') {
          let removed = 0;
          for (const uid of Object.keys(this.users)) {
            if (uid === me.uid || uid === OFFICIAL_MEETYOU_UID) continue;
            await this.removeUserEverywhere(uid);
            removed++;
          }
          await this.addAuditLog(me, 'ADMIN_WIPE_ACCOUNTS', 'system', 'users', `Deleted ${removed} accounts`);
          return jsonResponse(req, { ok: true, removed });
        }

        if (method === 'GET' && rawPath === '/api/admin/official-account') {
          const official = await this.ensureOfficialAccount(true);
          const activeRecipientCount = Object.values(this.users).filter(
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
          for (const conv of Object.values(this.conversations)) {
            if (conv.status !== 'active' || conv.type !== 'direct' || !conv.members?.[OFFICIAL_MEETYOU_UID]) continue;
            totalDirectChats++;
            const otherUid = Object.keys(conv.members).find((id) => id !== OFFICIAL_MEETYOU_UID);
            const otherName = (otherUid && this.users[otherUid]?.displayName) || 'Member';
            const msgs = await this.getMessages(conv.id);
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
          return jsonResponse(req, {
            account: sanitizeUser(official),
            totalDirectChats,
            activeRecipientCount,
            allowOfficialUserMessages: this.siteConfig.allowOfficialUserMessages !== false,
            broadcastDrops: this.officialBroadcastHistory.filter((d) => !d.deleted).slice().reverse(),
            recentDispatches: recentDispatches.slice(0, 15),
          });
        }

        if (method === 'POST' && rawPath === '/api/admin/official-account/enter') {
          const official = await this.ensureOfficialAccount(true);
          const now = Date.now();
          official.isOnline = true;
          official.lastSeen = now;
          official.updatedAt = now;
          await this.state.storage.put('users', this.users);
          await this.addAuditLog(me, 'ADMIN_ENTER_OFFICIAL_ACCOUNT', 'user', official.uid, `Entered official ${official.displayName} account`);
          const token = await signHmacToken(this.sessionSecret, official.uid, 'user');
          return jsonResponse(
            req,
            { token, user: sanitizeUser(official), siteConfig: this.siteConfig },
            200,
            { 'Set-Cookie': buildCookieHeader(req, token) },
          );
        }

        if (method === 'POST' && rawPath === '/api/admin/official-account/message-all') {
          const official = await this.ensureOfficialAccount(true);
          await this.ensureOfficialBroadcastHistory();
          const body = await readJsonBody(req);
          const cleanTitle = typeof body.title === 'string' ? body.title.trim().slice(0, 140) : '';
          const cleanText = typeof body.text === 'string' ? body.text.trim().slice(0, 2000) : '';
          const mediaUrl = typeof body.mediaUrl === 'string' ? body.mediaUrl.trim().slice(0, 600) : '';
          const mediaType = body.mediaType === 'video' ? 'video' : body.mediaType === 'image' ? 'image' : undefined;
          const ctaLabel = typeof body.ctaLabel === 'string' ? body.ctaLabel.trim().slice(0, 48) : '';
          const rawCtaUrl = typeof body.ctaUrl === 'string' ? body.ctaUrl.trim().slice(0, 400) : '';
          const ctaUrl = /^(https?:\/\/|\/|#)/i.test(rawCtaUrl) ? rawCtaUrl : '';
          if (!cleanTitle && !cleanText && !mediaUrl) {
            return jsonResponse(req, { error: 'Enter an official message, card title, or attach media to send to all users.' }, 400);
          }

          const recipients = Object.values(this.users).filter(
            (u) => u.uid !== OFFICIAL_MEETYOU_UID && u.accountStatus === 'active',
          );
          const now = Date.now();
          const dropId = `drop_${randomHex(6)}`;
          this.officialBroadcastHistory.push({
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
            let conv = Object.values(this.conversations).find(
              (c) =>
                c.type === 'direct' &&
                c.status === 'active' &&
                Boolean(c.members?.[OFFICIAL_MEETYOU_UID]) &&
                Boolean(c.members?.[user.uid]),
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
              this.conversations[convId] = conv;
              await this.saveMessages(convId, []);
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
              deliveryStatus: this.userSockets.has(user.uid) ? 'delivered' : 'sent',
              createdAt: now,
              updatedAt: now,
            };
            const list = await this.getMessages(conv.id);
            list.push(msg);
            await this.saveMessages(conv.id, list);

            conv.lastMessageText = previewSnippet;
            conv.lastMessageSenderId = OFFICIAL_MEETYOU_UID;
            conv.lastMessageAt = now;
            conv.updatedAt = now;

            const userPrefKey = `${user.uid}__${conv.id}`;
            const existingPref = this.chatPrefs[userPrefKey] || {
              pinned: false,
              archived: false,
              muted: false,
              unreadCount: 0,
            };
            this.chatPrefs[userPrefKey] = {
              ...existingPref,
              archived: false,
              unreadCount: (existingPref.unreadCount || 0) + 1,
            };
            const offPrefKey = `${OFFICIAL_MEETYOU_UID}__${conv.id}`;
            if (!this.chatPrefs[offPrefKey]) {
              this.chatPrefs[offPrefKey] = { pinned: false, archived: false, muted: false, unreadCount: 0 };
            }

            await this.pushUserNotification(user.uid, {
              senderId: OFFICIAL_MEETYOU_UID,
              type: 'announcement',
              title: `${official.displayName} (Official)`,
              body: previewSnippet,
              refId: conv.id,
            });
            this.sendToUser(user.uid, {
              event: 'chat:message',
              convId: conv.id,
              message: msg,
              senderId: OFFICIAL_MEETYOU_UID,
            });
            this.sendToUser(user.uid, { event: 'chats:refresh', convId: conv.id });
            deliveredCount++;
          }

          await Promise.all([
            this.state.storage.put('meta:officialDrops', this.officialBroadcastHistory),
            this.state.storage.put('conversations', this.conversations),
            this.state.storage.put('chatPrefs', this.chatPrefs),
          ]);
          await this.addAuditLog(
            me,
            'OFFICIAL_MESSAGE_ALL',
            'official_account',
            OFFICIAL_MEETYOU_UID,
            `Sent official DM (${dropId}) to ${deliveredCount} user(s): ${previewSnippet}`,
          );
          return jsonResponse(req, {
            ok: true,
            deliveredCount,
            totalUsers: recipients.length,
            messageText: previewSnippet,
            dropId,
          });
        }

        if (method === 'PATCH' && rawPath.startsWith('/api/admin/official-account/drops/')) {
          const dropId = decodeURIComponent(rawPath.slice('/api/admin/official-account/drops/'.length));
          await this.ensureOfficialBroadcastHistory();
          const drop = this.officialBroadcastHistory.find((d) => d.id === dropId && !d.deleted);
          if (!drop) return jsonResponse(req, { error: 'Official drop not found.' }, 404);
          const body = await readJsonBody(req);
          const prevCreatedAt = drop.createdAt;
          const prevText = drop.text || '';
          const nextTitle = typeof body.title === 'string' ? body.title.trim().slice(0, 140) : drop.title || '';
          const nextText = typeof body.text === 'string' ? body.text.trim().slice(0, 2000) : drop.text || '';
          const nextMediaUrl = typeof body.mediaUrl === 'string' ? body.mediaUrl.trim().slice(0, 600) : drop.mediaUrl || '';
          const nextMediaType = !nextMediaUrl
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
            return jsonResponse(req, { error: 'Official drop must keep at least a headline, message text, or media.' }, 400);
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
          for (const conv of Object.values(this.conversations)) {
            if (conv.type !== 'direct' || !conv.members?.[OFFICIAL_MEETYOU_UID]) continue;
            const list = await this.getMessages(conv.id);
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
              await this.saveMessages(conv.id, list);
              const last = list[list.length - 1];
              if (last && last.officialDropId === dropId) {
                conv.lastMessageText = previewSnippet;
                conv.updatedAt = now;
              }
              for (const uid of Object.keys(conv.members)) {
                this.sendToUser(uid, { event: 'chat:sync', convId: conv.id, action: 'reload' });
                this.sendToUser(uid, { event: 'chats:refresh', convId: conv.id });
              }
            }
          }

          await Promise.all([
            this.state.storage.put('meta:officialDrops', this.officialBroadcastHistory),
            this.state.storage.put('conversations', this.conversations),
          ]);
          await this.addAuditLog(
            me,
            'OFFICIAL_EDIT_DROP',
            'official_account',
            dropId,
            `Edited drop everywhere (${updatedMessages} copy/copies)`,
          );
          return jsonResponse(req, { ok: true, drop, updatedMessages });
        }

        if (method === 'DELETE' && rawPath.startsWith('/api/admin/official-account/drops/')) {
          const dropId = decodeURIComponent(rawPath.slice('/api/admin/official-account/drops/'.length));
          await this.ensureOfficialBroadcastHistory();
          const drop = this.officialBroadcastHistory.find((d) => d.id === dropId);
          if (!drop) return jsonResponse(req, { error: 'Official drop not found.' }, 404);
          drop.deleted = true;
          let removedMessages = 0;
          for (const conv of Object.values(this.conversations)) {
            if (conv.type !== 'direct' || !conv.members?.[OFFICIAL_MEETYOU_UID]) continue;
            const list = await this.getMessages(conv.id);
            const filtered = list.filter((m) => {
              if (m.officialDropId === dropId) return false;
              if (!m.officialDropId && m.senderId === OFFICIAL_MEETYOU_UID && m.createdAt === drop.createdAt && (m.text || '') === (drop.text || '')) {
                return false;
              }
              return true;
            });
            if (filtered.length !== list.length) {
              removedMessages += list.length - filtered.length;
              await this.saveMessages(conv.id, filtered);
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
                this.sendToUser(uid, { event: 'chat:sync', convId: conv.id, action: 'reload' });
                this.sendToUser(uid, { event: 'chats:refresh', convId: conv.id });
              }
            }
          }
          await Promise.all([
            this.state.storage.put('meta:officialDrops', this.officialBroadcastHistory),
            this.state.storage.put('conversations', this.conversations),
          ]);
          await this.addAuditLog(me, 'OFFICIAL_DELETE_DROP', 'official_account', dropId, `Deleted drop everywhere (${removedMessages})`);
          return jsonResponse(req, { ok: true, removedMessages });
        }

        if (method === 'POST' && rawPath === '/api/admin/users') {
          const body = await readJsonBody(req);
          const displayName = typeof body.displayName === 'string' ? body.displayName.trim() : '';
          const password = typeof body.password === 'string' ? body.password : '';
          if (displayName.length < 2) return jsonResponse(req, { error: 'Display name (min 2 chars) is required.' }, 400);
          if (password.length > 0 && password.length < 6) {
            return jsonResponse(req, { error: 'If setting a password, it must be at least 6 characters.' }, 400);
          }
          let privateNumber = typeof body.privateNumber === 'string' ? normalizeDigits(body.privateNumber) : '';
          if (privateNumber) {
            if (privateNumber.length !== 10) return jsonResponse(req, { error: 'Private Number must be exactly 10 digits.' }, 400);
            if (Object.values(this.users).some((u) => u.privateNumber === privateNumber)) {
              return jsonResponse(req, { error: 'That 10-digit Private Number is already assigned.' }, 409);
            }
          } else {
            privateNumber = this.generateUniquePrivateNumber();
          }
          const uid = `u_${randomHex(8)}`;
          const username =
            typeof body.username === 'string' && body.username.trim()
              ? body.username.trim().toLowerCase().replace(/[^a-z0-9_]/g, '')
              : this.generateUniqueUsername(displayName);
          const { salt, hash } = password.length >= 6 ? await hashSecretPbkdf2(password) : { salt: '', hash: '' };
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
          this.users[uid] = newUser;
          await this.state.storage.put('users', this.users);
          await this.seedOfficialDropsForUser(newUser);
          await this.addAuditLog(me, 'ADMIN_CREATE_USER', 'user', uid, `Created ${displayName} (${privateNumber})`);
          return jsonResponse(req, { user: sanitizeUser(newUser) }, 201);
        }

        if (rawPath.startsWith('/api/admin/users/')) {
          const rest = rawPath.slice('/api/admin/users/'.length);
          const segs = rest.split('/');
          const targetUid = decodeURIComponent(segs[0] || '');
          const target = this.users[targetUid];
          if (!target) return jsonResponse(req, { error: 'Account not found.' }, 404);

          if (method === 'GET' && segs[1] === 'inspect') {
            return jsonResponse(req, {
              user: { ...sanitizeUser(target), isOnline: this.userSockets.has(targetUid) },
              contacts: this.contacts[targetUid] || [],
              blocked: this.blocked[targetUid] || [],
              starred: this.starred[targetUid] || [],
              chats: await this.buildUserChatPointers(targetUid),
              calls: Object.values(this.calls).filter((c) => c.participantIds.includes(targetUid)),
              statuses: Object.values(this.statuses).filter((s) => s.uid === targetUid),
              stickers: Object.values(this.stickers).filter((s) => s.creatorUid === targetUid),
            });
          }

          if (method === 'PATCH' && segs.length === 1) {
            const body = await readJsonBody(req);
            if (typeof body.displayName === 'string' && body.displayName.trim().length >= 2) {
              target.displayName = body.displayName.trim().slice(0, 48);
            }
            if (typeof body.username === 'string' && body.username.trim().length >= 2) {
              const cleanUser = body.username.trim().toLowerCase().replace(/[^a-z0-9_]/g, '');
              if (Object.values(this.users).some((u) => u.uid !== target.uid && u.usernameLower === cleanUser)) {
                return jsonResponse(req, { error: 'Username already belongs to another account.' }, 409);
              }
              target.username = cleanUser;
              target.usernameLower = cleanUser;
            }
            if (typeof body.privateNumber === 'string' && body.privateNumber.trim()) {
              const digits = normalizeDigits(body.privateNumber);
              if (digits.length !== 10) return jsonResponse(req, { error: 'Private Number must be exactly 10 digits.' }, 400);
              if (Object.values(this.users).some((u) => u.uid !== target.uid && u.privateNumber === digits)) {
                return jsonResponse(req, { error: 'That 10-digit Private Number is already in use.' }, 409);
              }
              target.privateNumber = digits;
            }
            if (typeof body.email === 'string') target.email = body.email.trim().toLowerCase() || undefined;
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
            if (body.role === 'user' || body.role === 'admin' || body.role === 'founder') target.role = body.role;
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
              const { salt, hash } = await hashSecretPbkdf2(body.newPassword);
              target.passwordSalt = salt;
              target.passwordHash = hash;
            }
            target.updatedAt = Date.now();
            await this.state.storage.put('users', this.users);
            await this.addAuditLog(me, 'ADMIN_EDIT_USER', 'user', target.uid, `Updated ${target.displayName}`);
            const sanitized = sanitizeUser(target);
            this.broadcastAll({ event: 'user:updated', user: sanitized });
            return jsonResponse(req, { user: sanitized });
          }

          if (method === 'DELETE' && segs.length === 1) {
            if (targetUid === me.uid) {
              return jsonResponse(req, { error: 'Use Account Settings to delete your own active admin account.' }, 400);
            }
            if (targetUid === OFFICIAL_MEETYOU_UID) {
              return jsonResponse(req, { error: 'The dedicated official MEET YOU system account is protected and cannot be deleted.' }, 400);
            }
            const label = `${target.displayName} (${target.privateNumber})`;
            await this.removeUserEverywhere(targetUid);
            await this.addAuditLog(me, 'ADMIN_DELETE_USER', 'user', targetUid, `Deleted ${label}`);
            this.broadcastAll({ event: 'user:deleted', uid: targetUid });
            return jsonResponse(req, { ok: true });
          }
        }

        if (method === 'POST' && rawPath.startsWith('/api/admin/impersonate/')) {
          const targetUid = decodeURIComponent(rawPath.slice('/api/admin/impersonate/'.length));
          const target = this.users[targetUid];
          if (!target) return jsonResponse(req, { error: 'Target account not found.' }, 404);
          await this.addAuditLog(me, 'FOUNDER_ENTER_ACCOUNT', 'user', target.uid, `Entered account ${target.displayName}`);
          const token = await signHmacToken(this.sessionSecret, target.uid, target.role);
          return jsonResponse(
            req,
            { token, user: sanitizeUser(target), siteConfig: this.siteConfig },
            200,
            { 'Set-Cookie': buildCookieHeader(req, token) },
          );
        }

        if (method === 'POST' && rawPath === '/api/admin/conversations') {
          const body = await readJsonBody(req);
          const title = typeof body.title === 'string' && body.title.trim() ? body.title.trim().slice(0, 60) : '';
          if (!title) return jsonResponse(req, { error: 'Group title is required.' }, 400);
          const now = Date.now();
          const convId = `grp_${randomHex(7)}`;
          const inviteCode = randomHex(4).toUpperCase();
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
          const memberUids = Array.isArray(body.memberUids)
            ? body.memberUids.filter((id: unknown): id is string => typeof id === 'string')
            : [];
          for (const uid of memberUids) {
            if (uid === me.uid) continue;
            const u = this.users[uid];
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
            createdBy: me.uid,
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
            slowModeSec:
              typeof body.slowModeSec === 'number' ? Math.max(0, Math.min(900, Math.floor(body.slowModeSec))) : 0,
            disappearingSec:
              typeof body.disappearingSec === 'number' ? Math.max(0, Math.floor(body.disappearingSec)) : 0,
            status: 'active',
            lastMessageText: `Group created by ${me.displayName}`,
            lastMessageSenderId: me.uid,
            lastMessageAt: now,
            createdAt: now,
            updatedAt: now,
          };
          this.conversations[convId] = conv;
          this.groupInvites[inviteCode] = {
            inviteCode,
            convId,
            title: conv.title || 'Group',
            description: conv.description,
            createdBy: me.uid,
            active: true,
            createdAt: now,
          };
          await Promise.all([
            this.state.storage.put('conversations', this.conversations),
            this.state.storage.put('groupInvites', this.groupInvites),
            this.saveMessages(convId, [
              {
                id: crypto.randomUUID(),
                convId,
                senderId: me.uid,
                senderName: me.displayName,
                type: 'system',
                text: `${me.displayName} created group "${title}"`,
                deliveryStatus: 'read',
                createdAt: now,
              },
            ]),
          ]);
          await this.addAuditLog(me, 'ADMIN_CREATE_GROUP', 'conversation', convId, `Created group "${title}"`);
          for (const uid of Object.keys(members)) this.sendToUser(uid, { event: 'chats:refresh', convId });
          return jsonResponse(req, { conversation: conv }, 201);
        }

        if (rawPath.startsWith('/api/admin/conversations/')) {
          const segs = rawPath.slice('/api/admin/conversations/'.length).split('/');
          const convId = decodeURIComponent(segs[0] || '');
          const conv = this.conversations[convId];
          if (!conv) return jsonResponse(req, { error: 'Conversation not found.' }, 404);

          if (method === 'POST' && segs[1] === 'join') {
            const now = Date.now();
            if (!conv.members[me.uid]) {
              conv.members[me.uid] = {
                uid: me.uid,
                displayName: me.displayName,
                privateNumber: me.privateNumber,
                photoURL: me.photoURL || '',
                role: 'admin',
                joinedAt: now,
              };
              conv.pendingMemberUids = (conv.pendingMemberUids || []).filter((id) => id !== me.uid);
              conv.memberCount = Object.keys(conv.members).length;
              conv.updatedAt = now;
              await this.state.storage.put('conversations', this.conversations);
              await this.addAuditLog(me, 'ADMIN_ENTER_GROUP', 'conversation', conv.id, `Admin entered "${conv.title || conv.id}"`);
              for (const uid of Object.keys(conv.members)) {
                this.sendToUser(uid, { event: 'chats:refresh', convId: conv.id });
                this.sendToUser(uid, { event: 'chat:sync', convId: conv.id, action: 'group-updated' });
              }
            }
            return jsonResponse(req, { convId: conv.id, conversation: conv });
          }

          if (method === 'POST' && segs[1] === 'clear') {
            await this.saveMessages(conv.id, []);
            conv.lastMessageText = '';
            conv.lastMessageSenderId = '';
            conv.pinnedMessageId = undefined;
            conv.pinnedMessagePreview = undefined;
            conv.updatedAt = Date.now();
            await this.state.storage.put('conversations', this.conversations);
            await this.addAuditLog(me, 'ADMIN_CLEAR_CONVERSATION', 'conversation', conv.id, `Cleared "${conv.title || conv.id}"`);
            for (const uid of Object.keys(conv.members || {})) {
              this.sendToUser(uid, { event: 'chat:cleared', convId: conv.id });
              this.sendToUser(uid, { event: 'chat:sync', convId: conv.id, action: 'reload' });
              this.sendToUser(uid, { event: 'chats:refresh', convId: conv.id });
            }
            return jsonResponse(req, { ok: true });
          }

          if (method === 'GET' && segs[1] === 'messages') {
            const messages = await this.getMessages(conv.id);
            const members = Object.values(conv.members || {}).map((m) => {
              const u = this.users[m.uid];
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
              .map((uid) => this.users[uid])
              .filter((u): u is StoredUser => Boolean(u))
              .map((u) => ({
                uid: u.uid,
                displayName: u.displayName,
                privateNumber: u.privateNumber,
                photoURL: u.photoURL || '',
                verified: Boolean(u.verified),
              }));
            return jsonResponse(req, { conversation: conv, members, pendingMembers, messages });
          }

          if (method === 'POST' && segs[1] === 'messages') {
            const body = await readJsonBody(req);
            const text = typeof body.text === 'string' ? body.text.trim() : '';
            if (!text) return jsonResponse(req, { error: 'Message text is required.' }, 400);
            const msgType = body.type === 'system' ? 'system' : 'text';
            const now = Date.now();
            const msg: ChatMessage = {
              id: crypto.randomUUID(),
              convId: conv.id,
              senderId: me.uid,
              senderName: msgType === 'system' ? this.siteConfig.appName : `${me.displayName} (Founder)`,
              type: msgType,
              text,
              deliveryStatus: 'delivered',
              createdAt: now,
              updatedAt: now,
            };
            const list = await this.getMessages(conv.id);
            list.push(msg);
            await this.saveMessages(conv.id, list);
            conv.lastMessageText = text.slice(0, 90);
            conv.lastMessageSenderId = me.uid;
            conv.lastMessageAt = now;
            conv.updatedAt = now;
            await this.state.storage.put('conversations', this.conversations);
            for (const uid of Object.keys(conv.members || {})) {
              this.sendToUser(uid, { event: 'chat:message', convId: conv.id, message: msg, senderId: me.uid });
            }
            return jsonResponse(req, { message: msg }, 201);
          }

          if (method === 'PATCH' && segs[1] === 'messages' && segs[2]) {
            const msgId = decodeURIComponent(segs[2]);
            const list = await this.getMessages(conv.id);
            const msg = list.find((m) => m.id === msgId);
            if (!msg) return jsonResponse(req, { error: 'Message not found.' }, 404);
            const body = await readJsonBody(req);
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
            await this.saveMessages(conv.id, list);
            const last = list[list.length - 1];
            if (last && last.id === msg.id) {
              conv.lastMessageText = (msg.title || msg.text || msg.mediaName || `[${msg.type}]`).slice(0, 90);
              conv.updatedAt = now;
              await this.state.storage.put('conversations', this.conversations);
            }
            await this.addAuditLog(me, 'FOUNDER_EDIT_MESSAGE', 'message', msg.id, `Edited in ${conv.id}`);
            for (const uid of Object.keys(conv.members || {})) {
              this.sendToUser(uid, { event: 'chat:sync', convId: conv.id, action: 'edit', message: msg });
              this.sendToUser(uid, { event: 'chats:refresh', convId: conv.id });
            }
            return jsonResponse(req, { ok: true, message: msg });
          }

          if (method === 'DELETE' && segs[1] === 'messages' && segs[2]) {
            const msgId = decodeURIComponent(segs[2]);
            const list = await this.getMessages(conv.id);
            const idx = list.findIndex((m) => m.id === msgId);
            if (idx < 0) return jsonResponse(req, { error: 'Message not found.' }, 404);
            const [removed] = list.splice(idx, 1);
            if (removed?.officialDropId) {
              await this.ensureOfficialBroadcastHistory();
              const drop = this.officialBroadcastHistory.find((d) => d.id === removed.officialDropId);
              if (drop) {
                drop.deleted = true;
                await this.state.storage.put('meta:officialDrops', this.officialBroadcastHistory);
              }
            }
            const lastRemaining = list[list.length - 1];
            conv.lastMessageText = lastRemaining
              ? lastRemaining.deletedForAll
                ? 'This message was deleted'
                : (lastRemaining.text || lastRemaining.mediaName || `[${lastRemaining.type}]`).slice(0, 90)
              : '';
            conv.lastMessageAt = lastRemaining?.createdAt || conv.createdAt;
            conv.updatedAt = Date.now();
            await Promise.all([
              this.saveMessages(conv.id, list),
              this.state.storage.put('conversations', this.conversations),
            ]);
            for (const uid of Object.keys(conv.members || {})) {
              this.sendToUser(uid, { event: 'chat:sync', convId: conv.id, action: 'reload' });
              this.sendToUser(uid, { event: 'chats:refresh', convId: conv.id });
            }
            return jsonResponse(req, { ok: true });
          }

          if (method === 'PATCH' && segs.length === 1) {
            const body = await readJsonBody(req);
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
              const target = this.users[body.addMemberUid];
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
              this.sendToUser(body.removeMemberUid, { event: 'chats:refresh', convId: conv.id });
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
                const target = this.users[targetUid];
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
              this.sendToUser(targetUid, { event: 'chats:refresh', convId: conv.id });
            }
            if (body.regenerateInvite) {
              if (conv.inviteCode && this.groupInvites[conv.inviteCode]) {
                this.groupInvites[conv.inviteCode].active = false;
              }
              const newCode = randomHex(4).toUpperCase();
              conv.inviteCode = newCode;
              this.groupInvites[newCode] = {
                inviteCode: newCode,
                convId: conv.id,
                title: conv.title || 'Group',
                description: conv.description,
                createdBy: me.uid,
                active: true,
                createdAt: now,
              };
              await this.state.storage.put('groupInvites', this.groupInvites);
            }
            conv.updatedAt = now;
            await this.state.storage.put('conversations', this.conversations);
            await this.addAuditLog(me, 'ADMIN_EDIT_CONVERSATION', 'conversation', conv.id, `Updated ${conv.title || conv.id}`);
            for (const uid of Object.keys(conv.members || {})) {
              this.sendToUser(uid, { event: 'chat:sync', convId: conv.id, action: 'group-updated' });
              this.sendToUser(uid, { event: 'chats:refresh', convId: conv.id });
            }
            return jsonResponse(req, { conversation: conv });
          }

          if (method === 'DELETE' && segs.length === 1) {
            const memberIds = Object.keys(conv.members || {});
            delete this.conversations[conv.id];
            this.messagesCache.delete(conv.id);
            await Promise.all([
              this.state.storage.put('conversations', this.conversations),
              this.state.storage.delete(`msgs:${conv.id}`),
            ]);
            for (const uid of memberIds) this.sendToUser(uid, { event: 'chats:refresh', convId: conv.id });
            return jsonResponse(req, { ok: true });
          }
        }

        if (method === 'DELETE' && rawPath.startsWith('/api/admin/statuses/')) {
          const id = decodeURIComponent(rawPath.slice('/api/admin/statuses/'.length));
          if (!this.statuses[id]) return jsonResponse(req, { error: 'Status not found.' }, 404);
          delete this.statuses[id];
          await this.state.storage.put('statuses', this.statuses);
          this.broadcastAll({ event: 'status:new' });
          return jsonResponse(req, { ok: true });
        }

        if (method === 'DELETE' && rawPath.startsWith('/api/admin/calls/')) {
          const id = decodeURIComponent(rawPath.slice('/api/admin/calls/'.length));
          delete this.calls[id];
          await this.state.storage.put('calls', this.calls);
          return jsonResponse(req, { ok: true });
        }

        if (method === 'PATCH' && rawPath.startsWith('/api/admin/reports/')) {
          const id = decodeURIComponent(rawPath.slice('/api/admin/reports/'.length));
          const report = this.reports[id];
          if (!report) return jsonResponse(req, { error: 'Report not found.' }, 404);
          const body = await readJsonBody(req);
          if (
            body.status === 'open' ||
            body.status === 'reviewing' ||
            body.status === 'resolved' ||
            body.status === 'dismissed'
          ) {
            report.status = body.status;
          }
          if (typeof body.resolutionNote === 'string') report.resolutionNote = body.resolutionNote.slice(0, 500);
          report.reviewedBy = me.uid;
          report.updatedAt = Date.now();
          await this.state.storage.put('reports', this.reports);
          return jsonResponse(req, { report });
        }

        if (method === 'PUT' && rawPath === '/api/admin/site-config') {
          const body = await readJsonBody(req);
          if (body.resetToDefaults === true) {
            const resetCfg: SiteConfig = {
              ...DEFAULT_SITE_CONFIG,
              updatedBy: me.displayName,
              updatedAt: Date.now(),
            };
            this.siteConfig = resetCfg;
            await this.state.storage.put('meta:cfg', resetCfg);
            await this.ensureOfficialAccount(true);
            await this.addAuditLog(me, 'ADMIN_RESET_SITE_CONFIG', 'siteConfig', 'global', 'Reset website configuration to defaults');
            this.broadcastAll({ event: 'site:config-updated', siteConfig: resetCfg });
            return jsonResponse(req, { siteConfig: resetCfg });
          }
          const current = this.siteConfig || DEFAULT_SITE_CONFIG;
          const bodyNav = (body.navLabels && typeof body.navLabels === 'object' ? body.navLabels : {}) as Record<
            string,
            unknown
          >;
          const currNav = current.navLabels || DEFAULT_SITE_CONFIG.navLabels!;
          const nextBullets: [string, string, string] =
            Array.isArray(body.welcomeBullets) && body.welcomeBullets.length === 3
              ? [
                  String(body.welcomeBullets[0] || current.welcomeBullets[0]).slice(0, 220),
                  String(body.welcomeBullets[1] || current.welcomeBullets[1]).slice(0, 220),
                  String(body.welcomeBullets[2] || current.welcomeBullets[2]).slice(0, 220),
                ]
              : current.welcomeBullets;
          const updated: SiteConfig = {
            appName:
              typeof body.appName === 'string' && body.appName.trim() ? body.appName.trim().slice(0, 40) : current.appName,
            tagline: typeof body.tagline === 'string' ? body.tagline.trim().slice(0, 60) : current.tagline,
            logoUrl: typeof body.logoUrl === 'string' ? body.logoUrl.trim().slice(0, 600) : current.logoUrl || '',
            accentColor:
              typeof body.accentColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(body.accentColor)
                ? body.accentColor
                : current.accentColor,
            primarySkyColor:
              typeof body.primarySkyColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(body.primarySkyColor)
                ? body.primarySkyColor
                : current.primarySkyColor,
            navLabels: {
              updates:
                typeof bodyNav.updates === 'string' && bodyNav.updates.trim()
                  ? bodyNav.updates.trim().slice(0, 20)
                  : currNav.updates,
              calls:
                typeof bodyNav.calls === 'string' && bodyNav.calls.trim()
                  ? bodyNav.calls.trim().slice(0, 20)
                  : currNav.calls,
              chats:
                typeof bodyNav.chats === 'string' && bodyNav.chats.trim()
                  ? bodyNav.chats.trim().slice(0, 20)
                  : currNav.chats,
              settings:
                typeof bodyNav.settings === 'string' && bodyNav.settings.trim()
                  ? bodyNav.settings.trim().slice(0, 20)
                  : currNav.settings,
            },
            heroTitle: typeof body.heroTitle === 'string' ? body.heroTitle.slice(0, 160) : current.heroTitle,
            heroSubtitle: typeof body.heroSubtitle === 'string' ? body.heroSubtitle.slice(0, 280) : current.heroSubtitle,
            welcomeBullets: nextBullets,
            termsText: typeof body.termsText === 'string' ? body.termsText.slice(0, 12000) : current.termsText,
            privacyText: typeof body.privacyText === 'string' ? body.privacyText.slice(0, 12000) : current.privacyText,
            faqItems: Array.isArray(body.faqItems)
              ? body.faqItems
                  .filter((item): item is { id?: string; question?: string; answer?: string } =>
                    Boolean(item && typeof item === 'object'),
                  )
                  .map((item) => ({
                    id: typeof item.id === 'string' && item.id.trim() ? item.id.trim().slice(0, 40) : crypto.randomUUID(),
                    question: typeof item.question === 'string' ? item.question.trim().slice(0, 220) : '',
                    answer: typeof item.answer === 'string' ? item.answer.trim().slice(0, 1200) : '',
                  }))
                  .filter((item) => item.question.length > 0 && item.answer.length > 0)
                  .slice(0, 40)
              : current.faqItems || DEFAULT_SITE_CONFIG.faqItems,
            customFeatures: Array.isArray(body.customFeatures)
              ? body.customFeatures
                  .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
                  .map((item) => {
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
                  .filter((item) => item.title.length > 0)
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
                      (body.chatViewDefaults as Record<string, unknown>).wallpaperPreset === 'sky-mist' ||
                      (body.chatViewDefaults as Record<string, unknown>).wallpaperPreset === 'soft-grid' ||
                      (body.chatViewDefaults as Record<string, unknown>).wallpaperPreset === 'midnight-ocean' ||
                      (body.chatViewDefaults as Record<string, unknown>).wallpaperPreset === 'slate-dots' ||
                      (body.chatViewDefaults as Record<string, unknown>).wallpaperPreset === 'custom'
                        ? ((body.chatViewDefaults as Record<string, unknown>).wallpaperPreset as ChatAppearanceConfig['wallpaperPreset'])
                        : 'clean',
                    customWallpaperUrl:
                      typeof (body.chatViewDefaults as Record<string, unknown>).customWallpaperUrl === 'string'
                        ? String((body.chatViewDefaults as Record<string, unknown>).customWallpaperUrl).trim().slice(0, 600)
                        : '',
                    bubbleColor:
                      typeof (body.chatViewDefaults as Record<string, unknown>).bubbleColor === 'string' &&
                      /^#[0-9a-fA-F]{6}$/.test(String((body.chatViewDefaults as Record<string, unknown>).bubbleColor))
                        ? String((body.chatViewDefaults as Record<string, unknown>).bubbleColor)
                        : '#0284C7',
                    bubbleCorner:
                      (body.chatViewDefaults as Record<string, unknown>).bubbleCorner === 'compact' ||
                      (body.chatViewDefaults as Record<string, unknown>).bubbleCorner === 'classic'
                        ? ((body.chatViewDefaults as Record<string, unknown>).bubbleCorner as ChatAppearanceConfig['bubbleCorner'])
                        : 'rounded',
                    fontSize:
                      (body.chatViewDefaults as Record<string, unknown>).fontSize === 'base' ||
                      (body.chatViewDefaults as Record<string, unknown>).fontSize === 'lg'
                        ? ((body.chatViewDefaults as Record<string, unknown>).fontSize as ChatAppearanceConfig['fontSize'])
                        : 'sm',
                  }
                : current.chatViewDefaults ?? DEFAULT_SITE_CONFIG.chatViewDefaults,
            savedLogos: Array.isArray(body.savedLogos)
              ? body.savedLogos
                  .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
                  .map((item) => ({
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
                  .filter((item) => item.logoUrl.length > 0)
                  .slice(0, 24)
              : current.savedLogos || [],
            footerText: typeof body.footerText === 'string' ? body.footerText.slice(0, 140) : current.footerText,
            customBannerText:
              typeof body.customBannerText === 'string' ? body.customBannerText.slice(0, 200) : current.customBannerText,
            maintenanceMode:
              typeof body.maintenanceMode === 'boolean' ? body.maintenanceMode : current.maintenanceMode,
            maintenanceTitle:
              typeof body.maintenanceTitle === 'string' && body.maintenanceTitle.trim()
                ? body.maintenanceTitle.trim().slice(0, 80)
                : current.maintenanceTitle ?? 'Scheduled Maintenance',
            maintenanceMessage:
              typeof body.maintenanceMessage === 'string'
                ? body.maintenanceMessage.slice(0, 240)
                : current.maintenanceMessage,
            adminSecretTapCount:
              typeof body.adminSecretTapCount === 'number' && Number.isFinite(body.adminSecretTapCount)
                ? Math.max(3, Math.min(30, Math.floor(body.adminSecretTapCount)))
                : current.adminSecretTapCount ?? 15,
            adminSecretTapTarget:
              body.adminSecretTapTarget === 'logo' ||
              body.adminSecretTapTarget === 'headline' ||
              body.adminSecretTapTarget === 'maintenance_badge' ||
              body.adminSecretTapTarget === 'footer'
                ? body.adminSecretTapTarget
                : body.adminSecretTapTarget === 'app_name'
                  ? 'app_name'
                  : current.adminSecretTapTarget ?? 'app_name',
            reservedFeatures:
              body.reservedFeatures && typeof body.reservedFeatures === 'object'
                ? {
                    enabled: Boolean((body.reservedFeatures as Record<string, unknown>).enabled),
                    notes:
                      typeof (body.reservedFeatures as Record<string, unknown>).notes === 'string'
                        ? String((body.reservedFeatures as Record<string, unknown>).notes).slice(0, 240)
                        : current.reservedFeatures?.notes || '',
                    flags:
                      (body.reservedFeatures as Record<string, unknown>).flags &&
                      typeof (body.reservedFeatures as Record<string, unknown>).flags === 'object'
                        ? ((body.reservedFeatures as Record<string, unknown>).flags as Record<string, boolean>)
                        : current.reservedFeatures?.flags || {},
                  }
                : current.reservedFeatures ?? DEFAULT_SITE_CONFIG.reservedFeatures,
            allowRegistrations:
              typeof body.allowRegistrations === 'boolean' ? body.allowRegistrations : current.allowRegistrations,
            allowGroupCreation:
              typeof body.allowGroupCreation === 'boolean' ? body.allowGroupCreation : current.allowGroupCreation,
            allowCalls: typeof body.allowCalls === 'boolean' ? body.allowCalls : current.allowCalls,
            allowStatusPosting:
              typeof body.allowStatusPosting === 'boolean'
                ? body.allowStatusPosting
                : current.allowStatusPosting ?? true,
            allowMediaUploads:
              typeof body.allowMediaUploads === 'boolean'
                ? body.allowMediaUploads
                : current.allowMediaUploads ?? true,
            allowStickers:
              typeof body.allowStickers === 'boolean' ? body.allowStickers : current.allowStickers ?? true,
            allowOfficialUserMessages:
              typeof body.allowOfficialUserMessages === 'boolean'
                ? body.allowOfficialUserMessages
                : current.allowOfficialUserMessages ?? true,
            orgName:
              typeof body.orgName === 'string' ? body.orgName.trim().slice(0, 60) : current.orgName || current.appName,
            orgComplianceNotice:
              typeof body.orgComplianceNotice === 'string'
                ? body.orgComplianceNotice.trim().slice(0, 400)
                : current.orgComplianceNotice || '',
            defaultDisappearingSec:
              typeof body.defaultDisappearingSec === 'number' && Number.isFinite(body.defaultDisappearingSec)
                ? Math.max(0, Math.min(90 * 24 * 3600, Math.floor(body.defaultDisappearingSec)))
                : current.defaultDisappearingSec || 0,
            maxUploadMb:
              typeof body.maxUploadMb === 'number' ? Math.max(1, Math.min(150, body.maxUploadMb)) : current.maxUploadMb,
            spamRateLimitPerMin:
              typeof body.spamRateLimitPerMin === 'number'
                ? Math.max(5, Math.min(300, body.spamRateLimitPerMin))
                : current.spamRateLimitPerMin,
            updatedBy: me.displayName,
            updatedAt: Date.now(),
          };
          this.siteConfig = updated;
          await this.state.storage.put('meta:cfg', updated);
          await this.ensureOfficialAccount(true);
          this.broadcastAll({ event: 'site:config-updated', siteConfig: updated });
          return jsonResponse(req, { siteConfig: updated });
        }

        if (method === 'GET' && rawPath === '/api/admin/reserved-features') {
          return jsonResponse(req, {
            reservedFeatures: this.siteConfig.reservedFeatures || {
              enabled: false,
              notes: 'Reserved unreleased feature staging store',
              flags: {},
            },
          });
        }

        if (method === 'PUT' && rawPath === '/api/admin/reserved-features') {
          const body = await readJsonBody(req);
          const prev = this.siteConfig.reservedFeatures || { enabled: false, notes: '', flags: {} };
          const next = {
            enabled: typeof body.enabled === 'boolean' ? body.enabled : prev.enabled,
            notes: typeof body.notes === 'string' ? body.notes.slice(0, 240) : prev.notes,
            flags:
              body.flags && typeof body.flags === 'object' ? (body.flags as Record<string, boolean>) : prev.flags,
          };
          this.siteConfig.reservedFeatures = next;
          this.siteConfig.updatedBy = me.displayName;
          this.siteConfig.updatedAt = Date.now();
          await this.state.storage.put('meta:cfg', this.siteConfig);
          return jsonResponse(req, { reservedFeatures: next });
        }

        if (method === 'POST' && rawPath === '/api/admin/broadcast') {
          const body = await readJsonBody(req);
          const cleanTitle = String(body.title || 'Announcement').trim().slice(0, 160);
          const cleanBody = String(body.body || '').trim().slice(0, 1200);
          if (!cleanTitle || !cleanBody) {
            return jsonResponse(req, { error: 'Announcement title and body are required.' }, 400);
          }
          const ann: Announcement = {
            id: crypto.randomUUID(),
            title: cleanTitle,
            body: cleanBody,
            type: body.type === 'maintenance' || body.type === 'update' ? body.type : 'announcement',
            targetAudience:
              body.targetAudience === 'admins' || body.targetAudience === 'verified' ? body.targetAudience : 'all',
            createdBy: me.uid,
            createdAt: Date.now(),
          };
          this.announcements[ann.id] = ann;
          await this.state.storage.put('announcements', this.announcements);
          for (const user of Object.values(this.users)) {
            if (ann.targetAudience === 'admins' && user.role === 'user') continue;
            if (ann.targetAudience === 'verified' && !user.verified) continue;
            await this.pushUserNotification(user.uid, {
              senderId: me.uid,
              type: 'announcement',
              title: ann.title,
              body: ann.body,
              refId: ann.id,
            });
          }
          this.broadcastAll({ event: 'platform:announcement', ...ann });
          return jsonResponse(req, { ok: true, announcement: ann, recipients: this.userSockets.size });
        }

        if (method === 'DELETE' && rawPath.startsWith('/api/admin/announcements/')) {
          const id = decodeURIComponent(rawPath.slice('/api/admin/announcements/'.length));
          delete this.announcements[id];
          await this.state.storage.put('announcements', this.announcements);
          return jsonResponse(req, { ok: true });
        }
      }

      return jsonResponse(req, { error: `API endpoint not found: ${method} ${rawPath}` }, 404);
    } catch (err) {
      return jsonResponse(req, { error: err instanceof Error ? err.message : 'Unexpected server error' }, 500);
    }
  }
}

export default {
  async fetch(request: Request, env: WorkerEnv, _ctx: unknown): Promise<Response> {
    const url = new URL(request.url);
    const pathname = url.pathname;

    if (
      pathname.startsWith('/api/') ||
      pathname === '/api' ||
      pathname.startsWith('/uploads/') ||
      pathname === '/ws' ||
      pathname === '/health'
    ) {
      const id = env.MEETYOU_STORE.idFromName('global-meetyou-store');
      const stub = env.MEETYOU_STORE.get(id);
      return stub.fetch(request);
    }

    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    return new Response('Not found', { status: 404 });
  },
};
