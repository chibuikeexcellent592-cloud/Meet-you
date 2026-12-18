export type UserRole = 'user' | 'admin' | 'founder';
export type AccountStatus = 'active' | 'suspended' | 'banned' | 'deactivated';
export type VisibilitySetting = 'everyone' | 'contacts' | 'nobody';

export interface PrivacySettings {
  lastSeen: VisibilitySetting;
  online: VisibilitySetting;
  photo: VisibilitySetting;
  about: VisibilitySetting;
  links?: VisibilitySetting;
  status: 'everyone' | 'contacts';
  readReceipts: boolean;
  groupInvites: 'everyone' | 'contacts';
}

export interface ChatAppearanceConfig {
  wallpaperPreset: 'clean' | 'sky-mist' | 'soft-grid' | 'midnight-ocean' | 'slate-dots' | 'custom';
  customWallpaperUrl?: string;
  bubbleColor: string;
  bubbleCorner: 'rounded' | 'compact' | 'classic';
  fontSize: 'sm' | 'base' | 'lg';
}

export interface DeviceSession {
  deviceId: string;
  label: string;
  platform: string;
  lastActiveAt: string;
}

export interface UserPasskeyItem {
  id: string;
  label: string;
  createdAt: number;
}

export interface CustomChatList {
  id: string;
  name: string;
  convIds: string[];
}

export interface UserProfile {
  uid: string;
  displayName: string;
  username: string;
  usernameLower: string;
  privateNumber: string; // Unique 10-digit MEET YOU chat number
  email?: string;
  recoveryEmail?: string;
  photoURL?: string;
  bio?: string;
  isOnline?: boolean;
  lastSeen?: number | null;
  verified: boolean;
  isOfficialSystemAccount?: boolean;
  canMessageOfficial?: boolean;
  department?: string;
  jobTitle?: string;
  role: UserRole;
  accountStatus: AccountStatus;
  e2eePublicKey?: string;
  hasPassword?: boolean;
  hasChatLockPin?: boolean;
  twoStepEnabled?: boolean;
  securityNotifications?: boolean;
  scamAlert?: boolean;
  silenceUnknownCallers?: boolean;
  privacyCheckupDismissed?: boolean;
  countryCode?: string;
  language?: string;
  themePreference?: 'light' | 'dark';
  chatAppearance?: ChatAppearanceConfig;
  customCallVideoUrl?: string;
  useCustomCallVideo?: boolean;
  suspensionReason?: string;
  passkeys?: UserPasskeyItem[];
  qrToken?: string;
  profileLinks?: string[];
  customLists?: CustomChatList[];
  closeFriendUids?: string[];
  favouriteStickerIds?: string[];
  defaultDisappearingSec?: number;
  moodNote?: string;
  privacy?: PrivacySettings;
  notificationsEnabled?: boolean;
  sessions?: DeviceSession[];
  createdAt?: number | null;
  updatedAt?: number | null;
}

export interface ContactItem {
  uid: string;
  contactUid: string;
  displayName: string;
  username?: string;
  privateNumber?: string;
  photoURL?: string;
  customPhotoURL?: string;
  verified?: boolean;
  nickname?: string;
  firstName?: string;
  lastName?: string;
  notes?: string;
  createdAt?: number | null;
  updatedAt?: number | null;
}

export interface BlockedUser {
  uid: string;
  blockedUid: string;
  blockedName?: string;
  reason?: string;
  createdAt?: number | null;
}

export interface UserChatPointer {
  convId: string;
  uid: string;
  type: 'direct' | 'group';
  title: string;
  photoURL?: string;
  peerUid?: string;
  peerNumber?: string;
  peerVerified?: boolean;
  isOfficialSystemAccount?: boolean;
  lastMessageText?: string;
  lastMessageSenderId?: string;
  lastMessageStatus?: 'sent' | 'delivered' | 'read';
  lastMessageAt?: number | null;
  unreadCount?: number;
  pinned?: boolean;
  archived?: boolean;
  muted?: boolean;
  locked?: boolean;
  updatedAt?: number | null;
}

export interface ConversationTopic {
  id: string;
  title: string;
  createdBy: string;
  createdAt: number;
}

export interface Conversation {
  id: string;
  type: 'direct' | 'group';
  title?: string;
  description?: string;
  photoURL?: string;
  createdBy: string;
  e2eeEnabled?: boolean;
  inviteCode?: string;
  onlyAdminsPost?: boolean;
  onlyAdminsEditInfo?: boolean;
  allowMemberInvites?: boolean;
  approveNewMembers?: boolean;
  allowMediaSharing?: boolean;
  allowPollsAndEvents?: boolean;
  topicsEnabled?: boolean;
  slowModeSec?: number;
  groupColor?: string;
  pendingMemberUids?: string[];
  mutedMemberUids?: string[];
  disappearingSec?: number;
  topics?: ConversationTopic[];
  memberCount?: number;
  lastMessageText?: string;
  lastMessageSenderId?: string;
  lastMessageAt?: number | null;
  pinnedMessageId?: string;
  pinnedMessagePreview?: string;
  status: 'active' | 'removed';
  createdAt?: number | null;
  updatedAt?: number | null;
}

export interface PendingGroupMember {
  uid: string;
  displayName: string;
  privateNumber?: string;
  photoURL?: string;
  verified?: boolean;
}

export interface ConversationMember {
  uid: string;
  displayName?: string;
  privateNumber?: string;
  photoURL?: string;
  verified?: boolean;
  role: 'owner' | 'admin' | 'member';
  inviteCode?: string;
  joinedAt?: number | null;
  updatedAt?: number | null;
}

export type MessageType =
  | 'text'
  | 'image'
  | 'video'
  | 'audio'
  | 'document'
  | 'location'
  | 'contact'
  | 'sticker'
  | 'poll'
  | 'event'
  | 'system';

export interface MessageLocation {
  lat: number;
  lng: number;
  label?: string;
}

export interface SharedContactPayload {
  uid: string;
  displayName: string;
  username: string;
  privateNumber?: string;
  photoURL?: string;
}

export interface PollOption {
  id: string;
  text: string;
  voterUids: string[];
}

export interface MessagePoll {
  question: string;
  allowMultiple?: boolean;
  options: PollOption[];
}

export interface EventPayload {
  title: string;
  startsAt: string;
  location?: string;
  description?: string;
}

export interface StickerItem {
  id: string;
  name: string;
  packName: string;
  imageUrl: string;
  creatorUid: string;
  creatorName: string;
  isPublic: boolean;
  isBuiltIn?: boolean;
  createdAt: number;
}

export interface ChatMessage {
  id: string;
  convId: string;
  senderId: string;
  senderName?: string;
  type: MessageType;
  text?: string;
  ciphertext?: string;
  iv?: string;
  e2ee?: boolean;
  senderPubKey?: string;
  replyToId?: string;
  replyPreview?: string;
  forwardedFrom?: string;
  mediaUrl?: string;
  mediaName?: string;
  mediaMime?: string;
  mediaSize?: number;
  durationSec?: number;
  stickerId?: string;
  stickerName?: string;
  location?: MessageLocation;
  sharedContact?: SharedContactPayload;
  poll?: MessagePoll;
  eventPayload?: EventPayload;
  title?: string;
  ctaLabel?: string;
  ctaUrl?: string;
  reactions?: Record<string, string>;
  pinned?: boolean;
  silent?: boolean;
  viewOnce?: boolean;
  viewedByUids?: string[];
  officialDropId?: string;
  editedAt?: number | null;
  editHistory?: Array<{ text: string; editedAt: number }>;
  deletedForAll?: boolean;
  deletedForUids?: string[];
  topicId?: string;
  topicTitle?: string;
  expiresAt?: number | null;
  deliveryStatus: 'sent' | 'delivered' | 'read';
  pendingStatus?: 'sending' | 'queued' | 'uploading';
  uploadProgress?: number;
  senderNumber?: string;
  senderVerified?: boolean;
  createdAt?: number | null;
  updatedAt?: number | null;
  decryptedText?: string;
  decryptionError?: boolean;
}

export interface ScheduledMessageItem {
  id: string;
  convId: string;
  senderId: string;
  senderName?: string;
  type: MessageType;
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
  createdAt: number;
}

export interface OfficialBroadcastDrop {
  id: string;
  title?: string;
  text?: string;
  mediaUrl?: string;
  mediaType?: 'image' | 'video';
  ctaLabel?: string;
  ctaUrl?: string;
  createdAt: number;
  deleted?: boolean;
}

export interface SavedLogoItem {
  id: string;
  label: string;
  logoUrl: string;
  accentColor?: string;
  primarySkyColor?: string;
  createdAt: number;
}

export interface GroupCallParticipant {
  uid: string;
  displayName: string;
  photoURL?: string;
  muted?: boolean;
  cameraOff?: boolean;
}

export interface GroupCallRoom {
  callId: string;
  convId: string;
  groupTitle: string;
  groupPhoto?: string;
  callType: 'voice' | 'video';
  hostUid: string;
  hostName: string;
  participants: GroupCallParticipant[];
  startedAt: number;
}

export interface ScheduledCallItem {
  id: string;
  creatorUid: string;
  peerUid: string;
  peerName: string;
  peerNumber?: string;
  callType: 'voice' | 'video';
  title: string;
  scheduledAt: number;
  createdAt: number;
}

export interface ActivityEvent {
  id: string;
  category: 'auth' | 'message' | 'call' | 'status' | 'group' | 'sticker' | 'moderation' | 'system';
  actorUid: string;
  actorName: string;
  summary: string;
  targetId?: string;
  detail?: string;
  createdAt: number;
}

export interface StarredMessage {
  msgId: string;
  convId: string;
  senderName?: string;
  previewText: string;
  createdAt?: number | null;
}

export interface StatusViewer {
  uid: string;
  displayName: string;
  photoURL?: string;
  reaction?: string;
  viewedAt?: number | null;
}

export interface StatusTextOverlay {
  text: string;
  color: string;
  style: 'sans' | 'serif' | 'mono';
  xPct: number;
  yPct: number;
  size: 'sm' | 'md' | 'lg';
}

export interface StatusUpdate {
  id: string;
  uid: string;
  authorName: string;
  authorPhoto?: string;
  authorVerified?: boolean;
  type: 'text' | 'image' | 'video';
  text?: string;
  bgColor?: string;
  mediaUrl?: string;
  caption?: string;
  filter?: string;
  textOverlay?: StatusTextOverlay;
  stickerOverlay?: { imageUrl: string; name: string };
  textStyle?: 'sans' | 'serif' | 'mono';
  excludedUids?: string[];
  closeFriendsOnly?: boolean;
  resharedFrom?: { uid: string; authorName: string };
  visibility: 'everyone' | 'contacts' | 'excluded' | 'close_friends';
  expiresAt?: number | null;
  viewCount?: number;
  viewers?: StatusViewer[];
  createdAt?: number | null;
}

export interface StorageLargeFileItem {
  msgId: string;
  convId: string;
  chatTitle: string;
  mediaUrl: string;
  mediaName: string;
  mediaMime: string;
  type: MessageType;
  sizeBytes: number;
  createdAt: number | null;
}

export interface StoragePerChatItem {
  convId: string;
  title: string;
  photoURL?: string;
  peerUid?: string;
  totalBytes: number;
  mediaCount: number;
  messageCount: number;
}

export interface StorageSummaryResponse {
  totalBytes: number;
  mediaBytes: number;
  docBytes: number;
  stickerBytes: number;
  largeFiles: StorageLargeFileItem[];
  perChat: StoragePerChatItem[];
}

export interface CallRecord {
  id: string;
  callerId: string;
  callerName?: string;
  callerPhoto?: string;
  callerVerified?: boolean;
  calleeId: string;
  calleeName?: string;
  calleePhoto?: string;
  calleeVerified?: boolean;
  convId?: string;
  callType: 'voice' | 'video';
  status: 'ringing' | 'connected' | 'ended' | 'missed' | 'rejected' | 'failed';
  participantIds: string[];
  durationSec?: number;
  recordingUrl?: string;
  recordingMime?: string;
  recordingSize?: number;
  recordedByUid?: string;
  createdAt?: number | null;
  updatedAt?: number | null;
}

export interface NotificationItem {
  id: string;
  uid: string;
  senderId?: string;
  type: 'message' | 'call_missed' | 'call_incoming' | 'group_invite' | 'status_reply' | 'announcement' | 'security';
  title: string;
  body: string;
  refId?: string;
  read: boolean;
  createdAt?: number | null;
}

export interface ReportRecord {
  id: string;
  reporterId: string;
  targetType: 'user' | 'group' | 'message';
  targetId: string;
  targetLabel?: string;
  reason: string;
  details?: string;
  reportedExcerpt?: string;
  status: 'open' | 'reviewing' | 'resolved' | 'dismissed';
  reviewedBy?: string;
  resolutionNote?: string;
  createdAt?: number | null;
  updatedAt?: number | null;
}

export interface Announcement {
  id: string;
  title: string;
  body: string;
  type: 'announcement' | 'maintenance' | 'update';
  targetAudience: 'all' | 'admins' | 'verified';
  createdBy: string;
  createdAt?: number | null;
}

export interface FaqItem {
  id: string;
  question: string;
  answer: string;
}

export interface CustomSiteFeature {
  id: string;
  title: string;
  description: string;
  badge?: string;
  ctaLabel?: string;
  ctaUrl?: string;
  placement: 'chats_banner' | 'chat_welcome' | 'settings_card' | 'faq';
  enabled: boolean;
}

export interface SiteConfig {
  appName: string;
  tagline: string;
  logoUrl?: string;
  accentColor: string;
  primarySkyColor: string;
  navLabels?: {
    updates: string;
    calls: string;
    chats: string;
    settings: string;
  };
  heroTitle: string;
  heroSubtitle: string;
  welcomeBullets: [string, string, string];
  termsText: string;
  privacyText: string;
  faqItems?: FaqItem[];
  customFeatures?: CustomSiteFeature[];
  officialDisplayName?: string;
  officialSubtitle?: string;
  officialAvatarUrl?: string;
  officialBio?: string;
  officialNoticeText?: string;
  officialLearnMoreText?: string;
  officialLearnMoreUrl?: string;
  officialBannerLink?: string;
  officialWelcomeTitle?: string;
  officialWelcomeBody?: string;
  chatViewDefaults?: Partial<ChatAppearanceConfig>;
  savedLogos?: SavedLogoItem[];
  footerText: string;
  customBannerText: string;
  maintenanceMode: boolean;
  maintenanceTitle?: string;
  maintenanceMessage: string;
  adminSecretTapCount?: number;
  adminSecretTapTarget?: 'app_name' | 'logo' | 'headline' | 'maintenance_badge' | 'footer';
  reservedFeatures?: {
    enabled: boolean;
    notes?: string;
    flags?: Record<string, boolean>;
  };
  allowRegistrations: boolean;
  allowGroupCreation: boolean;
  allowCalls: boolean;
  allowStatusPosting?: boolean;
  allowMediaUploads?: boolean;
  allowStickers?: boolean;
  allowOfficialUserMessages?: boolean;
  orgName?: string;
  orgComplianceNotice?: string;
  defaultDisappearingSec?: number;
  maxUploadMb: number;
  spamRateLimitPerMin: number;
  updatedBy?: string;
  updatedAt?: number | null;
}

export type PlatformConfig = SiteConfig;

export interface AuditLog {
  id: string;
  actorUid: string;
  actorEmail?: string;
  actorRole: 'founder' | 'admin';
  action: string;
  targetType: string;
  targetId: string;
  details?: string;
  createdAt?: number | null;
}

export function formatPrivateNumber(num?: string | null): string {
  if (!num) return '';
  const digits = num.replace(/\D/g, '');
  if (digits.length === 10) {
    return `${digits.slice(0, 3)} ${digits.slice(3, 6)} ${digits.slice(6)}`;
  }
  return num;
}

export function formatTimestampTime(ts?: number | null): string {
  if (!ts) return '';
  return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function formatTimestampShort(ts?: number | null): string {
  if (!ts) return '';
  return new Date(ts).toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}
