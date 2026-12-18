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
  officialDisplayName: 'MEET YOU',
  officialSubtitle: 'Official MEET YOU account',
  officialAvatarUrl: '',
  officialBio: 'Official MEET YOU Verified Broadcast & Support Account',
  officialNoticeText: 'This is an official account of MEET YOU.',
  officialLearnMoreText: 'Learn more',
  officialLearnMoreUrl: '',
  officialBannerLink: 'https://meetyou.app',
  officialWelcomeTitle: 'Hi! Welcome to this official MEET YOU chat.',
  officialWelcomeBody: 'This is where you can get tips, see announcements, and hear about the newest features straight from us.\n\nOfficial chats from MEET YOU always carry a verified badge, and we will never ask for your password or passcode.',
  chatViewDefaults: {
    wallpaperPreset: 'clean',
    customWallpaperUrl: '',
    bubbleColor: '#0284C7',
    bubbleCorner: 'rounded',
    fontSize: 'sm',
  },
  savedLogos: [],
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

export function buildDefaultStickers(): Record<string, StickerItem> {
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
        merged.termsText.includes('Permanent Account Persistence') ||
        merged.termsText.includes('ECDH P-256') ||
        merged.termsText.trim().length < 220
      ) {
        merged.termsText = DEFAULT_SITE_CONFIG.termsText;
        migrated = true;
      }
      if (
        !merged.privacyText ||
        merged.privacyText.startsWith('MEET YOU Privacy Policy: Standard registration') ||
        merged.privacyText.includes('Zero-Phone / Zero-Email Architecture') ||
        merged.privacyText.includes('Permanent Storage & Founder Governance') ||
        merged.privacyText.trim().length < 220
      ) {
        merged.privacyText = DEFAULT_SITE_CONFIG.privacyText;
        migrated = true;
      }
      if (!Array.isArray(merged.faqItems) || merged.faqItems.length === 0) {
        merged.faqItems = DEFAULT_SITE_CONFIG.faqItems;
        migrated = true;
      }
      if (!Array.isArray(merged.customFeatures)) {
        merged.customFeatures = [];
        migrated = true;
      }
      if (!merged.maxUploadMb || merged.maxUploadMb === 25) {
        merged.maxUploadMb = 100;
        migrated = true;
      }
      if (!merged.navLabels || merged.navLabels.updates === 'Updates' || merged.navLabels.updates === 'Groups') {
        merged.navLabels = {
          ...(DEFAULT_SITE_CONFIG.navLabels!),
          ...(merged.navLabels || {}),
          updates: 'Contacts',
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
      const { config, migrated: cfgMigrated } = migrateSiteConfig(parsed.siteConfig);
      let migrated = cfgMigrated;
      const loadedStickers: Record<string, StickerItem> = { ...(parsed.stickers || {}) };
      for (const st of Object.values(loadedStickers)) {
        if (st && (st.packName === 'Animated GIF' || st.packName === 'GIF')) {
          st.packName = 'Video Stickers';
          migrated = true;
        }
        if (st?.imageUrl && st.imageUrl.includes('%3EGIF%3C')) {
          st.imageUrl = st.imageUrl.replace(/%3EGIF%3C/g, '%3EVID%3C');
          migrated = true;
        }
      }
      return {
        migrated,
        schema: {
          ...base,
          ...parsed,
          stickers: { ...loadedStickers, ...buildDefaultStickers() },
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
