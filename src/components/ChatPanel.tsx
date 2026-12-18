import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Ban,
  BarChart3,
  Bell,
  BellOff,
  Camera,
  Check,
  CheckCheck,
  CheckSquare,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  Database,
  Download,
  Edit3,
  ExternalLink,
  Eye,
  FileText,
  Flag,
  Forward,
  History,
  Image as ImageIcon,
  LayoutGrid,
  Link2,
  Loader2,
  Lock,
  LogOut,
  MapPin,
  Mic,
  Palette,
  Pause,
  Phone,
  Pin,
  Play,
  Plus,
  RefreshCw,
  Reply,
  Search,
  Send,
  Settings,
  Smile,
  Star,
  Sticker as StickerIcon,
  Timer,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  Video,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  addContactApi,
  addGroupMemberApi,
  blockUserApi,
  cancelScheduledMessageApi,
  clearChatApi,
  createOrOpenDirectChatApi,
  createStickerApi,
  deleteGroupConversationApi,
  deleteStickerApi,
  fetchConversationDetail,
  fetchMessagesApi,
  fetchScheduledMessagesApi,
  fetchStickersApi,
  fetchUserById,
  fetchUserDirectory,
  lookupUserByNumberApi,
  markViewOnceApi,
  patchMessageApi,
  removeGroupMemberApi,
  scheduleMessageApi,
  searchUsersApi,
  sendMessageApi,
  toggleFavouriteStickerApi,
  unblockUserApi,
  updateChatPrefsApi,
  updateConversationApi,
  updateGroupMemberRoleApi,
  votePollMessageApi,
} from '../lib/apiClient';
import {
  decryptE2EEText,
  ensureIdentityKeypair,
} from '../lib/crypto';
import {
  APPEARANCE_EVENT,
  WALLPAPER_PRESETS,
  loadChatAppearance,
  type ChatAppearanceSettings,
} from '../lib/appearance';
import { safeCopyText, safeRandomUUID } from '../lib/browserCompat';
import { formatDuration, formatFileSize, isVideoUrl, uploadMediaFile } from '../lib/media';
import { loadCachedMessages, removeCachedMessage, saveCachedMessages } from '../lib/offlineCache';
import {
  cancelBackgroundUpload,
  enqueueOfflineMessage,
  getPendingMessagesForConversation,
  getUploadSummaryForConversation,
  startBackgroundMediaUpload,
  subscribeUploadAndOutbox,
} from '../lib/uploadManager';
import { wsClient } from '../lib/wsClient';
import { Avatar } from './Avatar';
import { CameraCaptureModal, type MediaDraftPayload } from './CameraCaptureModal';
import { ForwardModal } from './ForwardModal';
import { LegalModal } from './LegalModal';
import { MediaViewerModal } from './MediaViewerModal';
import { ProfilePhotoModal, type ProfilePhotoTarget } from './ProfilePhotoModal';
import { ReportModal } from './ReportModal';
import { StickerCreatorModal } from './StickerCreatorModal';
import { StickerPicker } from './StickerPicker';
import { VerifiedBadge } from './VerifiedBadge';
import { VoiceRecorder } from './VoiceRecorder';
import {
  formatPrivateNumber,
  formatTimestampShort,
  formatTimestampTime,
  type ChatMessage,
  type ContactItem,
  type Conversation,
  type ConversationMember,
  type PendingGroupMember,
  type ScheduledMessageItem,
  type SiteConfig,
  type StickerItem,
  type UserChatPointer,
  type UserProfile,
} from '../types/meetyou';

const REACTION_EMOJIS = ['👍', '❤️', '😂', '😮', '😢', '🙏'];
const EXTRA_REACTIONS = ['🔥', '💯', '👏', '😍', '🥳', '💙', '🙌', '👌'];

interface CachedConversationState {
  conversation: Conversation | null;
  members: ConversationMember[];
  pendingMembers: PendingGroupMember[];
  messages: ChatMessage[];
  peerProfile: UserProfile | null;
  fetchedAt: number;
}

const MAX_CONVERSATION_CACHE = 25;
const conversationCache = new Map<string, CachedConversationState>();

function setConversationCache(convId: string, entry: CachedConversationState): void {
  if (conversationCache.has(convId)) {
    conversationCache.delete(convId);
  }
  conversationCache.set(convId, entry);
  if (conversationCache.size > MAX_CONVERSATION_CACHE) {
    const oldestKey = conversationCache.keys().next().value;
    if (oldestKey) conversationCache.delete(oldestKey);
  }
}

interface LocalConvSettings {
  nickname: string;
  theme: 'default' | 'sky' | 'midnight' | 'slate';
  saveToPhotos: 'Default' | 'Always' | 'Never';
  disappearing: 'Off' | '24h' | '7d' | '90d';
  locked: boolean;
}

const DEFAULT_CONV_SETTINGS: LocalConvSettings = {
  nickname: '',
  theme: 'default',
  saveToPhotos: 'Default',
  disappearing: 'Off',
  locked: false,
};

function loadLocalConvSettings(convId: string): LocalConvSettings {
  try {
    const raw = localStorage.getItem(`meetyou_conv_settings_${convId}`);
    return raw ? { ...DEFAULT_CONV_SETTINGS, ...(JSON.parse(raw) as Partial<LocalConvSettings>) } : DEFAULT_CONV_SETTINGS;
  } catch {
    return DEFAULT_CONV_SETTINGS;
  }
}

const DEFAULT_LEGAL_SITE_CONFIG: SiteConfig = {
  appName: 'MEET YOU',
  tagline: 'Be Private',
  accentColor: '#0284C7',
  primarySkyColor: '#87CEEB',
  heroTitle: 'Private messaging engineered for clarity.',
  heroSubtitle: 'Connect with your free 10-digit Private Number.',
  welcomeBullets: [
    "Get your free 10-digit Private Number. MEET YOU doesn't take your mobile number or email.",
    'Your Contacts, Text Messages, Images, Videos, and Files stay private and encrypted.',
    'Your Chats & HD Calls are fully End-to-End encrypted.',
  ],
  termsText:
    'MEET YOU Terms of Use: Every registered account and 10-digit Private Number persists permanently unless removed by the Platform Founder or Administrator. Direct 1-to-1 chats support end-to-end encryption.',
  privacyText:
    'MEET YOU Privacy Policy: Standard registration uses your display name and optional password—zero mobile phone or email required. Other users can start a chat only with your exact 10-digit Private Number or invite link.',
  footerText: 'MEET YOU Private Communication Platform',
  customBannerText: '',
  maintenanceMode: false,
  maintenanceMessage: '',
  allowRegistrations: true,
  allowGroupCreation: true,
  allowCalls: true,
  maxUploadMb: 100,
  spamRateLimitPerMin: 60,
};

const WAVEFORM_BARS = [
  24, 42, 68, 38, 86, 54, 92, 62, 46, 78, 88, 35, 72, 95, 58, 44, 80, 64, 48, 76, 40, 32, 26, 22, 28, 22, 18, 18,
];

function formatChatDateSeparator(ts?: number | null): string {
  if (!ts) return '';
  const d = new Date(ts);
  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const targetStart = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diffDays = Math.round((todayStart - targetStart) / 86_400_000);
  if (diffDays === 0) return 'Today';
  if (diffDays === 1) return 'Yesterday';
  return d.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' });
}

function isStandaloneEmojiText(text: string): boolean {
  const clean = text.trim();
  if (!clean || clean.length > 16 || /[a-zA-Z0-9]/.test(clean)) return false;
  try {
    const stripped = clean.replace(/[\s\uFE0F\u200D]/g, '');
    if (!stripped) return false;
    const withoutEmoji = stripped.replace(/\p{Extended_Pictographic}/gu, '');
    return withoutEmoji.length === 0;
  } catch {
    return false;
  }
}

function buildSmartQuickReplies(lastMsg: ChatMessage | undefined, text: string, myUid: string): string[] {
  if (!lastMsg || lastMsg.senderId === myUid || lastMsg.deletedForAll) return [];
  if (lastMsg.type === 'audio') return ['Heard you!', 'Call me?', 'On my way'];
  if (lastMsg.type === 'sticker') return ['Haha!', 'Nice one', 'Thanks!'];
  const lower = text.trim().toLowerCase();
  if (!lower) return [];
  if (lower.includes('how far') || lower.includes('how you') || lower.includes('hafa')) {
    return ['I just dey oo', 'All good boss!', 'Doing great'];
  }
  if (lower.endsWith('?')) return ['Yes, sure', 'Give me a minute', 'Let me check'];
  if (/(call|ring|meet|come|reach)/.test(lower)) return ['On my way', 'Call me now', 'Almost there'];
  return ['Okay', 'Sounds good', 'Got it 👍'];
}

function getDraftStorageKey(uid: string, convId: string): string {
  return `meetyou_draft_${uid}_${convId}`;
}

function extractFirstUrl(text: string): string | null {
  const match = text.match(/https?:\/\/[^\s<>"']+/i);
  if (!match) return null;
  return match[0].replace(/[),.;!?]+$/, '');
}

interface ParsedUrlPreview {
  url: string;
  hostname: string;
  platform: string;
  inviteNumber?: string;
  refName?: string;
}

function parseUrlPreview(rawUrl: string): ParsedUrlPreview | null {
  try {
    const parsed = new URL(rawUrl);
    const hostname = parsed.hostname.replace(/^www\./, '');
    const inviteDigits = (parsed.searchParams.get('invite') || '').replace(/\D/g, '');
    const refName = (parsed.searchParams.get('ref') || '').trim().slice(0, 40) || undefined;
    if (inviteDigits.length === 10) {
      return {
        url: rawUrl,
        hostname,
        platform: 'MEET YOU Invite',
        inviteNumber: inviteDigits,
        refName,
      };
    }
    let platform = hostname;
    if (hostname.includes('spotify.com')) platform = 'Spotify';
    else if (hostname.includes('music.apple.com')) platform = 'Apple Music';
    else if (hostname.includes('soundcloud.com')) platform = 'SoundCloud';
    else if (hostname.includes('youtube.com') || hostname.includes('youtu.be')) platform = 'YouTube';
    return { url: rawUrl, hostname, platform };
  } catch {
    return null;
  }
}

interface ChatPanelProps {
  currentUser: UserProfile;
  convId: string;
  chats: UserChatPointer[];
  contacts: ContactItem[];
  blockedUids: Set<string>;
  onlineUids: Set<string>;
  siteConfig?: SiteConfig;
  openInfoInitially?: boolean;
  onConsumedOpenInfo?: () => void;
  onOpenStorageSheet?: () => void;
  onOpenAppearanceSheet?: () => void;
  allowMediaUploads?: boolean;
  allowStickers?: boolean;
  onToggleLockChat?: (convId: string, currentlyLocked: boolean, title: string) => void | Promise<void>;
  onBackMobile: () => void;
  onStartCall: (peer: { uid: string; name: string; photo?: string }, callType: 'voice' | 'video', convId: string) => void;
  onStartGroupCall?: (
    group: { convId: string; title: string; photoURL?: string; participantUids: string[] },
    callType: 'voice' | 'video',
  ) => void;
  activeGroupCall?: {
    callId: string;
    convId: string;
    callType: 'voice' | 'video';
    groupTitle: string;
    groupPhoto?: string;
    participantCount?: number;
  } | null;
  onJoinGroupCall?: (call: {
    callId: string;
    convId: string;
    callType: 'voice' | 'video';
    groupTitle: string;
    groupPhoto?: string;
  }) => void;
  onOpenLegalPage?: (tab: 'terms' | 'privacy' | 'faq') => void;
  onOpenEditContactPage?: (peer: UserProfile, convId: string) => void;
  onOpenDisappearingPage?: (convId: string, currentSec: number, title: string) => void;
  onSelectConversation: (convId: string) => void;
  onDataChanged?: () => void;
}

const VoiceNotePlayer: React.FC<{
  url: string;
  durationSec?: number;
  isOwn: boolean;
  senderName?: string;
  senderPhoto?: string;
}> = ({ url, durationSec, isOwn, senderName = 'Member', senderPhoto }) => {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const [currentSec, setCurrentSec] = useState(0);
  const [totalSec, setTotalSec] = useState(durationSec || 0);
  const [playbackRate, setPlaybackRate] = useState<1 | 1.5 | 2>(1);

  const toggle = () => {
    const audio = audioRef.current;
    if (!audio) return;
    if (playing) {
      audio.pause();
      setPlaying(false);
    } else {
      audio.playbackRate = playbackRate;
      void audio
        .play()
        .then(() => setPlaying(true))
        .catch(() => setPlaying(false));
    }
  };

  const cycleRate = (e: React.MouseEvent) => {
    e.stopPropagation();
    const next: 1 | 1.5 | 2 = playbackRate === 1 ? 1.5 : playbackRate === 1.5 ? 2 : 1;
    setPlaybackRate(next);
    if (audioRef.current) {
      audioRef.current.playbackRate = next;
    }
  };

  const activeBars = Math.round((progress / 100) * WAVEFORM_BARS.length);

  return (
    <div className="flex items-center gap-2.5 w-full min-w-[180px] sm:min-w-[260px] max-w-full py-0.5">
      <audio
        ref={audioRef}
        src={url}
        playsInline
        preload="metadata"
        onLoadedMetadata={() => {
          if (audioRef.current && Number.isFinite(audioRef.current.duration) && audioRef.current.duration > 0) {
            setTotalSec(audioRef.current.duration);
          }
        }}
        onTimeUpdate={() => {
          if (!audioRef.current) return;
          const rawDur = audioRef.current.duration;
          const dur = Number.isFinite(rawDur) && rawDur > 0 ? rawDur : totalSec || 1;
          setCurrentSec(audioRef.current.currentTime);
          setProgress(Math.min(100, (audioRef.current.currentTime / dur) * 100));
        }}
        onEnded={() => {
          setPlaying(false);
          setProgress(0);
          setCurrentSec(0);
        }}
        className="hidden"
      />
      <button
        type="button"
        onClick={toggle}
        aria-label={playing ? 'Pause voice note' : 'Play voice note'}
        className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 transition-colors ${
          isOwn
            ? 'bg-white/20 text-white hover:bg-white/30'
            : 'bg-slate-100 dark:bg-[#2A3942] text-slate-700 dark:text-white hover:bg-slate-200 dark:hover:bg-[#32434D]'
        }`}
      >
        {playing ? <Pause className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current ml-0.5" />}
      </button>

      <div className="flex-1 min-w-0 space-y-1">
        <div
          className="relative h-7 flex items-center gap-[2px] cursor-pointer"
          onClick={(e) => {
            if (!audioRef.current) return;
            const rect = e.currentTarget.getBoundingClientRect();
            const pct = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
            const rawDur = audioRef.current.duration;
            const dur = Number.isFinite(rawDur) && rawDur > 0 ? rawDur : totalSec || 1;
            audioRef.current.currentTime = pct * dur;
            setProgress(pct * 100);
          }}
        >
          <span
            className="absolute top-1/2 -translate-y-1/2 w-2.5 h-2.5 rounded-full bg-[#38BDF8] shadow-xs pointer-events-none z-10"
            style={{ left: `calc(${Math.min(96, Math.max(0, progress))}% - 4px)` }}
          />
          {WAVEFORM_BARS.map((h, idx) => (
            <span
              key={idx}
              className={`flex-1 rounded-full transition-colors ${
                idx < activeBars
                  ? isOwn
                    ? 'bg-white'
                    : 'bg-[#0284C7] dark:bg-[#38BDF8]'
                  : isOwn
                    ? 'bg-white/40'
                    : 'bg-slate-400/50 dark:bg-slate-500/60'
              }`}
              style={{ height: `${Math.max(22, h)}%` }}
            />
          ))}
        </div>
        <div className="flex items-center justify-between text-[10px] font-mono tabular-nums opacity-85">
          <span>{formatDuration(playing ? currentSec : totalSec)}</span>
          <button
            type="button"
            onClick={cycleRate}
            title="Playback speed"
            className={`px-1.5 py-0.2 rounded-full font-bold text-[10px] transition-colors ${
              isOwn
                ? 'bg-white/20 text-white hover:bg-white/30'
                : 'bg-slate-200/80 dark:bg-[#2A3942] text-[#102A43] dark:text-[#87CEEB]'
            }`}
          >
            {playbackRate}x
          </button>
        </div>
      </div>

      <div className="relative shrink-0">
        <Avatar src={senderPhoto} name={senderName} size="sm" />
        <span className="absolute -bottom-0.5 -left-1 w-4 h-4 rounded-full bg-white dark:bg-[#1F2C34] flex items-center justify-center shadow-xs">
          <Mic className="w-2.5 h-2.5 text-[#0284C7] dark:text-[#38BDF8]" />
        </span>
      </div>
    </div>
  );
};

export const ChatPanel: React.FC<ChatPanelProps> = ({
  currentUser,
  convId,
  chats,
  contacts,
  blockedUids,
  onlineUids,
  siteConfig,
  openInfoInitially = false,
  onConsumedOpenInfo,
  onOpenStorageSheet,
  onOpenAppearanceSheet,
  allowMediaUploads = true,
  allowStickers = true,
  onToggleLockChat,
  onBackMobile,
  onStartCall,
  onStartGroupCall,
  activeGroupCall,
  onJoinGroupCall,
  onOpenLegalPage,
  onOpenEditContactPage,
  onOpenDisappearingPage,
  onSelectConversation,
  onDataChanged,
}) => {
  const [conversation, setConversation] = useState<Conversation | null>(null);
  const [members, setMembers] = useState<ConversationMember[]>([]);
  const [pendingMembers, setPendingMembers] = useState<PendingGroupMember[]>([]);
  const [rawMessages, setRawMessages] = useState<ChatMessage[]>([]);
  const [decryptedMap, setDecryptedMap] = useState<Record<string, string>>({});
  const [peerProfile, setPeerProfile] = useState<UserProfile | null>(null);
  const [pendingOutboxVersion, setPendingOutboxVersion] = useState(0);

  const [textInput, setTextInput] = useState('');
  const [replyingTo, setReplyingTo] = useState<ChatMessage | null>(null);
  const [editingMsg, setEditingMsg] = useState<ChatMessage | null>(null);
  const [forwardingMsg, setForwardingMsg] = useState<ChatMessage | null>(null);
  const [showVoiceRecorder, setShowVoiceRecorder] = useState(false);
  const [showAttachMenu, setShowAttachMenu] = useState(false);
  const [showStickerPicker, setShowStickerPicker] = useState(false);
  const [stickerPickerInitialPack, setStickerPickerInitialPack] = useState<string | null>(null);
  const [showStickerCreator, setShowStickerCreator] = useState(false);
  const [editingStickerDraft, setEditingStickerDraft] = useState<{
    name?: string;
    packName?: string;
    imageUrl?: string;
  } | null>(null);
  const [stickerActionMsg, setStickerActionMsg] = useState<ChatMessage | null>(null);
  const [favStickerIds, setFavStickerIds] = useState<string[]>(() => {
    const serverFavs = currentUser.favouriteStickerIds || [];
    try {
      const raw = localStorage.getItem(`meetyou_fav_stickers_${currentUser.uid}`);
      const localFavs = raw ? (JSON.parse(raw) as string[]) : [];
      return Array.from(new Set([...serverFavs, ...localFavs]));
    } catch {
      return serverFavs;
    }
  });
  const [stickers, setStickers] = useState<StickerItem[]>([]);

  useEffect(() => {
    const serverFavs = currentUser.favouriteStickerIds || [];
    if (serverFavs.length === 0) return;
    setFavStickerIds((prev) => {
      const merged = Array.from(new Set([...serverFavs, ...prev]));
      try {
        localStorage.setItem(`meetyou_fav_stickers_${currentUser.uid}`, JSON.stringify(merged));
      } catch {
        // ignore
      }
      return merged;
    });
  }, [currentUser.favouriteStickerIds, currentUser.uid]);
  const [showScrollDown, setShowScrollDown] = useState(false);
  const [showContactShare, setShowContactShare] = useState(false);
  const [showSearch, setShowSearch] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [showInfoDrawer, setShowInfoDrawer] = useState(false);
  const [infoSubView, setInfoSubView] = useState<'main' | 'media'>('main');
  const [infoMediaTab, setInfoMediaTab] = useState<'media' | 'docs' | 'links'>('media');
  const [editingNickname, setEditingNickname] = useState(false);
  const [convSettings, setConvSettings] = useState<LocalConvSettings>(() => loadLocalConvSettings(convId));
  const [legalModalTab, setLegalModalTab] = useState<'terms' | 'privacy' | null>(null);
  const [dismissedSmartMsgId, setDismissedSmartMsgId] = useState<string | null>(null);
  const [focusedMsg, setFocusedMsg] = useState<ChatMessage | null>(null);
  const [showMoreReactions, setShowMoreReactions] = useState(false);
  const [swipeOffset, setSwipeOffset] = useState<{ msgId: string; dx: number } | null>(null);
  const [viewerMedia, setViewerMedia] = useState<{
    url: string;
    type: 'image' | 'video' | 'document';
    name?: string;
    size?: number;
    viewOnce?: boolean;
  } | null>(null);
  const [typingUsers, setTypingUsers] = useState<Record<string, string>>({});
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [reportTarget, setReportTarget] = useState<{
    type: 'user' | 'group' | 'message';
    id: string;
    label: string;
    excerpt?: string;
  } | null>(null);

  const [copiedNotice, setCopiedNotice] = useState<string | null>(null);
  const [profilePhotoTarget, setProfilePhotoTarget] = useState<ProfilePhotoTarget | null>(null);
  const [savingContactState, setSavingContactState] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [showCameraModal, setShowCameraModal] = useState(false);
  const [mediaDraftPreview, setMediaDraftPreview] = useState<{
    file: File;
    previewUrl: string;
    mediaType: 'image' | 'video';
  } | null>(null);
  const [showGroupCallMenu, setShowGroupCallMenu] = useState(false);
  const [msgWindowCount, setMsgWindowCount] = useState(80);
  const [showPollModal, setShowPollModal] = useState(false);
  const [pollQuestion, setPollQuestion] = useState('');
  const [pollOptions, setPollOptions] = useState<string[]>(['', '']);
  const [pollAllowMultiple, setPollAllowMultiple] = useState(false);
  const [appearance, setAppearance] = useState<ChatAppearanceSettings>(() =>
    currentUser.chatAppearance || loadChatAppearance(currentUser.uid, siteConfig?.chatViewDefaults),
  );
  const [isDarkTheme, setIsDarkTheme] = useState<boolean>(() =>
    typeof document !== 'undefined' ? document.documentElement.classList.contains('dark') : false,
  );
  const [unreadDividerCount, setUnreadDividerCount] = useState(0);
  const [floatingUnreadCount, setFloatingUnreadCount] = useState(0);
  const [joiningInviteMsgId, setJoiningInviteMsgId] = useState<string | null>(null);

  // Telegram & Advanced WhatsApp features
  const [searchFilterType, setSearchFilterType] = useState<'all' | 'media' | 'docs' | 'links' | 'text'>('all');
  const [selectedMsgIds, setSelectedMsgIds] = useState<Set<string>>(new Set());
  const [sendSilently, setSendSilently] = useState(false);
  const [historyModalMsg, setHistoryModalMsg] = useState<ChatMessage | null>(null);
  const [deleteTargetMsg, setDeleteTargetMsg] = useState<ChatMessage | null>(null);
  const [showScheduleModal, setShowScheduleModal] = useState(false);
  const [scheduledList, setScheduledList] = useState<ScheduledMessageItem[]>([]);
  const [scheduleText, setScheduleText] = useState('');
  const [scheduleAtStr, setScheduleAtStr] = useState('');
  const [scheduleSilent, setScheduleSilent] = useState(false);
  const [scheduleBusy, setScheduleBusy] = useState(false);

  // Group Info edit / add member states
  const [editingGroupMeta, setEditingGroupMeta] = useState(false);
  const [groupTitleDraft, setGroupTitleDraft] = useState('');
  const [groupDescDraft, setGroupDescDraft] = useState('');
  const [groupPhotoUploading, setGroupPhotoUploading] = useState(false);
  const [confirmDeleteGroup, setConfirmDeleteGroup] = useState(false);
  const [showAddMemberModal, setShowAddMemberModal] = useState(false);
  const [addMemberSearch, setAddMemberSearch] = useState('');
  const [addMemberDirectory, setAddMemberDirectory] = useState<UserProfile[]>([]);

  const feedScrollRef = useRef<HTMLDivElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const docInputRef = useRef<HTMLInputElement | null>(null);
  const groupPhotoInputRef = useRef<HTMLInputElement | null>(null);
  const pendingMicStreamRef = useRef<Promise<MediaStream> | null>(null);
  const composerInputRef = useRef<HTMLInputElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const typingTimerRef = useRef<number | null>(null);
  const suppressNextClickRef = useRef(false);
  const gestureRef = useRef<{
    msgId: string;
    startX: number;
    startY: number;
    timer: number | null;
    swiped: boolean;
  } | null>(null);

  const loadConversation = async () => {
    try {
      const [detail, msgs] = await Promise.all([
        fetchConversationDetail(convId),
        fetchMessagesApi(convId),
      ]);
      const nextPending = detail.pendingMembers || [];
      setConversation(detail.conversation);
      setMembers(detail.members);
      setPendingMembers(nextPending);
      setRawMessages(msgs);
      saveCachedMessages(convId, msgs);
      setGroupTitleDraft(detail.conversation.title || '');
      setGroupDescDraft(detail.conversation.description || '');

      let resolvedPeer: UserProfile | null = null;
      if (detail.conversation.type === 'direct') {
        const peerMem = detail.members.find((m) => m.uid !== currentUser.uid);
        if (peerMem) {
          resolvedPeer = await fetchUserById(peerMem.uid);
          setPeerProfile(resolvedPeer);
        } else {
          resolvedPeer = currentUser;
          setPeerProfile(currentUser);
        }
      } else {
        setPeerProfile(null);
      }

      setConversationCache(convId, {
        conversation: detail.conversation,
        members: detail.members,
        pendingMembers: nextPending,
        messages: msgs,
        peerProfile: resolvedPeer,
        fetchedAt: Date.now(),
      });
      onDataChanged?.();
    } catch (err) {
      const cachedMsgs = loadCachedMessages(convId);
      if (cachedMsgs.length > 0 && rawMessages.length === 0) {
        setRawMessages(cachedMsgs);
      }
      if (typeof navigator !== 'undefined' && navigator.onLine) {
        const msg = err instanceof Error ? err.message : '';
        if (msg && !/failed to fetch|network|offline|load failed/i.test(msg)) {
          setErrorBanner(msg);
        }
      }
    }
  };

  const loadStickers = async () => {
    try {
      const list = await fetchStickersApi();
      setStickers(list);
    } catch {
      // ignore
    }
  };

  const loadScheduledQueue = async () => {
    try {
      const items = await fetchScheduledMessagesApi(convId);
      setScheduledList(items);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    const cached = conversationCache.get(convId);
    if (cached) {
      setConversation(cached.conversation);
      setMembers(cached.members);
      setPendingMembers(cached.pendingMembers);
      setRawMessages(cached.messages);
      setPeerProfile(cached.peerProfile);
      if (cached.conversation) {
        setGroupTitleDraft(cached.conversation.title || '');
        setGroupDescDraft(cached.conversation.description || '');
      }
    } else {
      setPendingMembers([]);
      const diskMsgs = loadCachedMessages(convId);
      if (diskMsgs.length > 0) {
        setRawMessages(diskMsgs);
      }
    }

    const initialUnread = chats.find((c) => c.convId === convId)?.unreadCount || 0;
    setUnreadDividerCount(initialUnread);
    setFloatingUnreadCount(0);
    setMsgWindowCount(80);
    setReplyingTo(null);
    setEditingMsg(null);
    setFocusedMsg(null);
    setShowMoreReactions(false);
    setShowVoiceRecorder(false);
    setShowStickerPicker(false);
    setShowSearch(false);
    setSearchQuery('');
    setSearchFilterType('all');
    setSelectedMsgIds(new Set());
    setEditingGroupMeta(false);
    setConfirmDeleteGroup(false);
    setShowGroupCallMenu(false);
    try {
      const savedDraft = localStorage.getItem(getDraftStorageKey(currentUser.uid, convId)) || '';
      setTextInput(savedDraft);
    } catch {
      setTextInput('');
    }
    setShowInfoDrawer(openInfoInitially);
    if (openInfoInitially) {
      onConsumedOpenInfo?.();
    }
    setInfoSubView('main');
    setEditingNickname(false);
    setConvSettings(loadLocalConvSettings(convId));
    setErrorBanner(null);
    void updateChatPrefsApi(convId, { unreadCount: 0 }).catch(() => {});
    void loadConversation();
    void loadStickers();
    void loadScheduledQueue();
  }, [convId, currentUser.uid]);

  useEffect(() => {
    if (rawMessages.length > 0) {
      saveCachedMessages(convId, rawMessages);
    }
    if (!conversation) return;
    setConversationCache(convId, {
      conversation,
      members,
      pendingMembers,
      messages: rawMessages,
      peerProfile,
      fetchedAt: Date.now(),
    });
  }, [convId, currentUser.uid, conversation, members, pendingMembers, rawMessages, peerProfile]);

  useEffect(() => {
    if (openInfoInitially) {
      setShowInfoDrawer(true);
      setInfoSubView('main');
      onConsumedOpenInfo?.();
    }
  }, [openInfoInitially]);

  useEffect(() => {
    if (!showAddMemberModal) return;
    let active = true;
    const loadDir = async () => {
      try {
        const list = addMemberSearch.trim()
          ? await searchUsersApi(addMemberSearch.trim())
          : await fetchUserDirectory();
        if (active) setAddMemberDirectory(list);
      } catch {
        if (active) setAddMemberDirectory([]);
      }
    };
    const timer = window.setTimeout(() => void loadDir(), addMemberSearch.trim() ? 200 : 0);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [showAddMemberModal, addMemberSearch]);

  useEffect(() => {
    if (currentUser.chatAppearance) {
      setAppearance(currentUser.chatAppearance);
    }
  }, [currentUser.chatAppearance]);

  useEffect(() => {
    setAppearance(
      currentUser.chatAppearance || loadChatAppearance(currentUser.uid, siteConfig?.chatViewDefaults),
    );
    const unsubOutbox = subscribeUploadAndOutbox(() => setPendingOutboxVersion((v) => v + 1));
    const handleAppearance = (ev: Event) => {
      const detail = (ev as CustomEvent<ChatAppearanceSettings>).detail;
      if (detail) setAppearance(detail);
      else setAppearance(loadChatAppearance(currentUser.uid, siteConfig?.chatViewDefaults));
    };
    window.addEventListener(APPEARANCE_EVENT, handleAppearance);
    const observer = new MutationObserver(() => {
      setIsDarkTheme(document.documentElement.classList.contains('dark'));
    });
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    return () => {
      unsubOutbox();
      window.removeEventListener(APPEARANCE_EVENT, handleAppearance);
      observer.disconnect();
      if (gestureRef.current?.timer) {
        clearTimeout(gestureRef.current.timer);
        gestureRef.current.timer = null;
      }
      if (typingTimerRef.current) {
        clearTimeout(typingTimerRef.current);
        typingTimerRef.current = null;
      }
    };
  }, [currentUser.uid, siteConfig?.chatViewDefaults]);

  // Real-time WebSocket handlers
  useEffect(() => {
    const unsubMsg = wsClient.on('chat:message', (data) => {
      if (data.convId !== convId) return;
      const incoming = data.message as ChatMessage | undefined;
      if (!incoming) return;
      setRawMessages((prev) => {
        if (prev.some((m) => m.id === incoming.id)) return prev;
        return [...prev, incoming];
      });
      if (incoming.senderId !== currentUser.uid) {
        if (showScrollDown) {
          setFloatingUnreadCount((c) => c + 1);
        }
        if (currentUser.privacy?.readReceipts !== false) {
          void fetchMessagesApi(convId).catch(() => {});
        }
      }
    });

    const unsubSync = wsClient.on('chat:sync', (data) => {
      if (data.convId !== convId) return;
      if (data.action === 'deleteForMe' && data.msgId) {
        setRawMessages((prev) => prev.filter((m) => m.id !== data.msgId));
        return;
      }
      const updatedMsg = data.message as ChatMessage | undefined;
      if (updatedMsg) {
        setRawMessages((prev) => prev.map((m) => (m.id === updatedMsg.id ? updatedMsg : m)));
        if (data.action === 'pin') {
          void fetchConversationDetail(convId).then((d) => setConversation(d.conversation)).catch(() => {});
        }
      } else {
        void loadConversation();
      }
    });

    const unsubReceipt = wsClient.on('chat:receipt', (data) => {
      if (data.convId !== convId) return;
      const msgId = String(data.msgId || '');
      const status = data.status as ChatMessage['deliveryStatus'];
      if (msgId && status) {
        setRawMessages((prev) => prev.map((m) => (m.id === msgId ? { ...m, deliveryStatus: status } : m)));
      }
    });

    const unsubTyping = wsClient.on('chat:typing', (data) => {
      if (data.convId !== convId) return;
      const uid = String(data.uid || '');
      const name = String(data.displayName || 'Someone');
      setTypingUsers((prev) => {
        const copy = { ...prev };
        if (data.isTyping) copy[uid] = name;
        else delete copy[uid];
        return copy;
      });
    });

    const unsubCleared = wsClient.on('chat:cleared', (data) => {
      if (data.convId !== convId) return;
      setRawMessages([]);
    });

    const unsubUser = wsClient.on('user:updated', (data) => {
      const updatedUser = data.user as UserProfile | undefined;
      if (updatedUser && peerProfile?.uid === updatedUser.uid) {
        setPeerProfile(updatedUser);
      }
    });

    const unsubReconnected = wsClient.on('ws:reconnected', () => {
      void loadConversation();
    });

    const syncInterval = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      void fetchMessagesApi(convId)
        .then((latest) => {
          setRawMessages((prev) => {
            const pendingOptimistic = prev.filter((m) => m.id.startsWith('tmp_'));
            if (pendingOptimistic.length === 0 && latest.length === prev.length) {
              const prevLast = prev[prev.length - 1];
              const nextLast = latest[latest.length - 1];
              if (
                prevLast?.id === nextLast?.id &&
                prevLast?.deliveryStatus === nextLast?.deliveryStatus &&
                prevLast?.updatedAt === nextLast?.updatedAt
              ) {
                return prev;
              }
            }
            const realIds = new Set(latest.map((m) => m.id));
            return [...latest, ...pendingOptimistic.filter((m) => !realIds.has(m.id))];
          });
        })
        .catch(() => {});
    }, 2500);

    return () => {
      clearInterval(syncInterval);
      unsubMsg();
      unsubSync();
      unsubReceipt();
      unsubTyping();
      unsubCleared();
      unsubUser();
      unsubReconnected();
    };
  }, [convId, currentUser.uid, peerProfile?.uid]);

  // Decrypt legacy E2EE messages silently only when needed and no plaintext exists
  useEffect(() => {
    let cancelled = false;
    const decryptAll = async () => {
      try {
        const { privateKey } = await ensureIdentityKeypair(currentUser.uid);
        const next: Record<string, string> = {};
        for (const m of rawMessages) {
          if (m.e2ee && m.ciphertext && m.iv && !m.text && !m.deletedForAll) {
            const peerPub =
              m.senderId === currentUser.uid
                ? peerProfile?.e2eePublicKey
                : m.senderPubKey || peerProfile?.e2eePublicKey;
            if (peerPub) {
              try {
                next[m.id] = await decryptE2EEText(m.ciphertext, m.iv, privateKey, peerPub, convId);
              } catch {
                // Skip showing broken placeholder text if old device key is unavailable
              }
            }
          }
        }
        if (!cancelled) setDecryptedMap(next);
      } catch {
        // ignore if crypto unavailable
      }
    };
    void decryptAll();
    return () => {
      cancelled = true;
    };
  }, [rawMessages, peerProfile?.e2eePublicKey, convId, currentUser.uid]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [rawMessages.length, convId]);

  const myMember = members.find((m) => m.uid === currentUser.uid);
  const isGroupOwner = myMember?.role === 'owner';
  const isGroupAdmin = isGroupOwner || myMember?.role === 'admin' || currentUser.role !== 'user';
  const isDirect = conversation?.type === 'direct';
  const isSelfChat =
    isDirect &&
    (peerProfile?.uid === currentUser.uid || convId === `dm_${currentUser.uid}_${currentUser.uid}`);
  const isOfficialChat = Boolean(peerProfile?.isOfficialSystemAccount);
  const canMessageOfficial =
    currentUser.role !== 'user' ||
    (siteConfig?.allowOfficialUserMessages !== false && currentUser.canMessageOfficial !== false);
  const isBlocked = !isSelfChat && peerProfile ? blockedUids.has(peerProfile.uid) : false;
  const peerOnline =
    !isSelfChat && peerProfile ? onlineUids.has(peerProfile.uid) || Boolean(peerProfile.isOnline) : false;
  const isMutedInGroup =
    !isDirect && !isGroupAdmin && Boolean(conversation?.mutedMemberUids?.includes(currentUser.uid));
  const canPost =
    (conversation?.onlyAdminsPost ? isGroupAdmin : true) &&
    !isMutedInGroup &&
    (!isOfficialChat || canMessageOfficial);
  const canShareMediaInConv =
    allowMediaUploads && (isDirect || isGroupAdmin || conversation?.allowMediaSharing !== false);
  const canShareStickersInConv =
    allowStickers && (isDirect || isGroupAdmin || conversation?.allowMediaSharing !== false);
  const canSharePollsInConv = isDirect || isGroupAdmin || conversation?.allowPollsAndEvents !== false;
  const memberUids = members.map((m) => m.uid);
  const chatPointer = chats.find((c) => c.convId === convId);
  const chatMuted = Boolean(chatPointer?.muted);
  const savedPeerContact = useMemo(
    () => (peerProfile ? contacts.find((c) => c.contactUid === peerProfile.uid) : undefined),
    [contacts, peerProfile],
  );
  const isPeerSavedContact = Boolean(savedPeerContact) || savingContactState === 'saved';
  const baseHeaderTitle = isSelfChat
    ? 'Saved Messages'
    : isDirect
      ? savedPeerContact?.displayName || peerProfile?.displayName || chatPointer?.title || 'Conversation'
      : conversation?.title || chatPointer?.title || 'Group';
  const headerTitle =
    isDirect && !isSelfChat && convSettings.nickname.trim() ? convSettings.nickname.trim() : baseHeaderTitle;
  const headerPhoto = isDirect
    ? savedPeerContact?.customPhotoURL || savedPeerContact?.photoURL || peerProfile?.photoURL || chatPointer?.photoURL
    : conversation?.photoURL || chatPointer?.photoURL;

  const isPeerVerified = isDirect ? Boolean(peerProfile?.verified ?? chatPointer?.peerVerified) : false;
  const disappearingSec = conversation?.disappearingSec || 0;
  const disappearingLabel =
    disappearingSec === 86400
      ? '24h'
      : disappearingSec === 604800
        ? '7d'
        : disappearingSec === 7776000
          ? '90d'
          : 'Off';

  const pendingOutboxMsgs = useMemo(
    () => getPendingMessagesForConversation(currentUser.uid, convId),
    [currentUser.uid, convId, pendingOutboxVersion],
  );
  const bgUploadSummary = useMemo(
    () => getUploadSummaryForConversation(currentUser.uid, convId),
    [currentUser.uid, convId, pendingOutboxVersion],
  );

  const updateConvSetting = <K extends keyof LocalConvSettings>(key: K, val: LocalConvSettings[K]) => {
    setConvSettings((prev) => {
      const next = { ...prev, [key]: val };
      try {
        localStorage.setItem(`meetyou_conv_settings_${convId}`, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  const getDisplayText = (m: ChatMessage): string => {
    if (m.deletedForAll) return 'This message was deleted';
    if (m.text && m.text.trim()) return m.text;
    if (m.e2ee && decryptedMap[m.id]) return decryptedMap[m.id];
    return m.text || '';
  };

  const renderSmartMessageBody = (text: string, isOwn: boolean) => {
    const tokenRegex = /(https?:\/\/[^\s]+|\b[2-9]\d{9}\b)/g;
    const parts = text.split(tokenRegex);
    return parts.map((part, idx) => {
      if (/^https?:\/\/[^\s]+$/i.test(part)) {
        return (
          <a
            key={idx}
            href={part}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(e) => e.stopPropagation()}
            className={`underline break-all font-medium ${
              isOwn ? 'text-[#E0F2FE]' : 'text-[#0284C7] dark:text-[#38BDF8]'
            }`}
          >
            {part}
          </a>
        );
      }
      if (/^[2-9]\d{9}$/.test(part)) {
        return (
          <button
            key={idx}
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              void safeCopyText(part);
              setCopiedNotice(`Copied Private Number ${formatPrivateNumber(part)}`);
              setTimeout(() => setCopiedNotice(null), 1800);
            }}
            title="Tap to copy 10-digit MEET YOU number"
            className={`inline-flex items-center gap-1 px-1.5 py-0.5 mx-0.5 rounded-md font-mono-tabular text-xs font-semibold underline decoration-dotted ${
              isOwn
                ? 'bg-white/20 text-white'
                : 'bg-[#EAF7FC] dark:bg-[#0C5E7B]/40 text-[#0284C7] dark:text-[#87CEEB]'
            }`}
          >
            {formatPrivateNumber(part)}
          </button>
        );
      }
      return <React.Fragment key={idx}>{part}</React.Fragment>;
    });
  };

  const mediaItems = useMemo(
    () => rawMessages.filter((m) => !m.deletedForAll && (m.type === 'image' || m.type === 'video')),
    [rawMessages],
  );
  const docItems = useMemo(
    () => rawMessages.filter((m) => !m.deletedForAll && m.type === 'document'),
    [rawMessages],
  );
  const linkItems = useMemo(
    () =>
      rawMessages.filter((m) => {
        if (m.deletedForAll) return false;
        const txt = m.e2ee && decryptedMap[m.id] ? decryptedMap[m.id] : m.text || '';
        return /https?:\/\/\S+/i.test(txt);
      }),
    [rawMessages, decryptedMap],
  );
  const totalChatMediaMb = useMemo(() => {
    const bytes = rawMessages.reduce((acc, m) => acc + (m.mediaSize || 0), 0);
    return Math.max(0, +(bytes / (1024 * 1024)).toFixed(1));
  }, [rawMessages]);

  const visibleMessages = useMemo(() => {
    const existingIds = new Set(rawMessages.map((m) => m.id));
    let list = [...rawMessages, ...pendingOutboxMsgs.filter((p) => !existingIds.has(p.id))];
    if (showSearch && searchFilterType !== 'all') {
      list = list.filter((m) => {
        if (m.deletedForAll) return false;
        const body = m.e2ee && decryptedMap[m.id] ? decryptedMap[m.id] : m.text || '';
        if (searchFilterType === 'media') return m.type === 'image' || m.type === 'video' || m.type === 'audio';
        if (searchFilterType === 'docs') return m.type === 'document';
        if (searchFilterType === 'links') return /https?:\/\/\S+/i.test(body);
        return m.type === 'text' && Boolean(body.trim());
      });
    }
    if (!searchQuery.trim()) return list;
    const q = searchQuery.toLowerCase();
    return list.filter((m) => {
      const body = getDisplayText(m).toLowerCase();
      return body.includes(q) || (m.mediaName || '').toLowerCase().includes(q);
    });
  }, [rawMessages, pendingOutboxMsgs, decryptedMap, searchQuery, showSearch, searchFilterType]);

  const mentionMatches = useMemo(() => {
    if (isDirect) return [];
    const match = textInput.match(/(?:^|\s)@([a-zA-Z0-9_ ]{0,24})$/);
    if (!match) return [];
    const q = match[1].toLowerCase().trim();
    return members
      .filter((m) => m.uid !== currentUser.uid)
      .filter((m) => !q || (m.displayName || '').toLowerCase().includes(q))
      .slice(0, 5);
  }, [isDirect, textInput, members, currentUser.uid]);

  const notifyTyping = (isTyping: boolean) => {
    wsClient.send({
      event: 'chat:typing',
      convId,
      recipientUids: memberUids,
      displayName: currentUser.displayName,
      isTyping,
    });
  };

  const handleSendText = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = textInput.trim();
    if (!trimmed) return;
    setErrorBanner(null);

    if (isBlocked) {
      setErrorBanner('Unblock this contact before sending a message.');
      return;
    }

    if (editingMsg) {
      try {
        const updated = await patchMessageApi(convId, editingMsg.id, { editText: trimmed });
        setRawMessages((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
        setEditingMsg(null);
        setTextInput('');
        onDataChanged?.();
      } catch (err) {
        setErrorBanner(err instanceof Error ? err.message : 'Unable to edit message.');
      }
      return;
    }

    setTextInput('');
    try {
      localStorage.removeItem(getDraftStorageKey(currentUser.uid, convId));
      window.dispatchEvent(new CustomEvent('meetyou:draft-changed', { detail: { convId } }));
    } catch {
      // ignore
    }
    notifyTyping(false);

    const optimisticId = `tmp_${safeRandomUUID()}`;
    const replySnapshot = replyingTo
      ? getDisplayText(replyingTo).slice(0, 120) || `[${replyingTo.type}]`
      : undefined;

    const payload: Partial<ChatMessage> & { type: 'text' } = {
      type: 'text',
      text: trimmed,
      e2ee: false,
      silent: sendSilently || undefined,
      replyToId: replyingTo?.id,
      replyPreview: replySnapshot,
    };

    setReplyingTo(null);
    setSendSilently(false);

    const optimisticMsg: ChatMessage = {
      id: optimisticId,
      convId,
      senderId: currentUser.uid,
      senderName: currentUser.displayName,
      senderNumber: currentUser.privateNumber,
      senderVerified: Boolean(currentUser.verified),
      type: 'text',
      text: trimmed,
      e2ee: false,
      replyToId: payload.replyToId,
      replyPreview: payload.replyPreview,
      silent: payload.silent,
      deliveryStatus: 'sent',
      pendingStatus: 'sending',
      createdAt: Date.now(),
    };

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      enqueueOfflineMessage(currentUser.uid, convId, payload, {
        ...optimisticMsg,
        pendingStatus: 'queued',
      });
      return;
    }

    setRawMessages((prev) => [...prev, optimisticMsg]);

    try {
      const sent = await sendMessageApi(convId, payload);
      setRawMessages((prev) => {
        const hasReal = prev.some((m) => m.id === sent.id);
        if (hasReal) return prev.filter((m) => m.id !== optimisticId);
        return prev.map((m) => (m.id === optimisticId ? sent : m));
      });
      onDataChanged?.();
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      const isNetworkIssue =
        (typeof navigator !== 'undefined' && !navigator.onLine) ||
        /failed to fetch|network|offline|load failed|timed out|abort/i.test(msg);
      setRawMessages((prev) => prev.filter((m) => m.id !== optimisticId));
      if (isNetworkIssue) {
        enqueueOfflineMessage(currentUser.uid, convId, payload, {
          ...optimisticMsg,
          pendingStatus: 'queued',
        });
      } else {
        setTextInput(trimmed);
        setErrorBanner(msg || 'Failed to send message.');
      }
    }
  };

  const handleSendMediaDraft = (draft: MediaDraftPayload) => {
    setErrorBanner(null);
    startBackgroundMediaUpload({
      uid: currentUser.uid,
      senderName: currentUser.displayName,
      senderNumber: currentUser.privateNumber,
      senderVerified: Boolean(currentUser.verified),
      convId,
      file: draft.file,
      fileName: draft.file.name || `${draft.mediaType}_${Date.now()}`,
      mimeType: draft.file.type || (draft.mediaType === 'video' ? 'video/mp4' : 'image/jpeg'),
      msgType: draft.mediaType,
      caption: draft.caption || undefined,
      viewOnce: draft.viewOnce,
      durationSec: draft.durationSec,
      silent: sendSilently || undefined,
      onSent: (_tempId, sent) => {
        setRawMessages((prev) => (prev.some((m) => m.id === sent.id) ? prev : [...prev, sent]));
        onDataChanged?.();
      },
      onError: (message) => {
        setErrorBanner(message);
      },
    });
    setSendSilently(false);
  };

  const handleFileSelection = async (files: FileList | null, forceDoc = false) => {
    if (!files || files.length === 0) return;
    setShowAttachMenu(false);
    setErrorBanner(null);
    const fileList = Array.from(files);

    if (!forceDoc && fileList.length === 1) {
      const file = fileList[0];
      const isImg = file.type.startsWith('image/') || /\.(png|jpe?g|gif|webp|heic|avif)$/i.test(file.name);
      const isVid = file.type.startsWith('video/') || /\.(mp4|webm|mov|m4v)$/i.test(file.name);
      if (isImg || isVid) {
        const previewUrl = URL.createObjectURL(file);
        setMediaDraftPreview({
          file,
          previewUrl,
          mediaType: isVid ? 'video' : 'image',
        });
        setShowCameraModal(true);
        return;
      }
    }

    for (const file of fileList) {
      const isImg = !forceDoc && (file.type.startsWith('image/') || /\.(png|jpe?g|gif|webp)$/i.test(file.name));
      const isVid = !forceDoc && (file.type.startsWith('video/') || /\.(mp4|webm|mov|m4v)$/i.test(file.name));
      const msgType: 'image' | 'video' | 'document' = isImg ? 'image' : isVid ? 'video' : 'document';
      startBackgroundMediaUpload({
        uid: currentUser.uid,
        senderName: currentUser.displayName,
        senderNumber: currentUser.privateNumber,
        senderVerified: Boolean(currentUser.verified),
        convId,
        file,
        fileName: file.name,
        mimeType: file.type || 'application/octet-stream',
        msgType,
        silent: sendSilently || undefined,
        onSent: (_tempId, sent) => {
          setRawMessages((prev) => (prev.some((m) => m.id === sent.id) ? prev : [...prev, sent]));
          onDataChanged?.();
        },
        onError: (message) => {
          setErrorBanner(message);
        },
      });
    }
  };

  const handleShareLocation = () => {
    setShowAttachMenu(false);
    if (!('geolocation' in navigator)) {
      setErrorBanner('Geolocation is not supported by your browser.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          const sent = await sendMessageApi(convId, {
            type: 'location',
            location: {
              lat: pos.coords.latitude,
              lng: pos.coords.longitude,
              label: 'Shared Current Location',
            },
          });
          setRawMessages((prev) => (prev.some((m) => m.id === sent.id) ? prev : [...prev, sent]));
          onDataChanged?.();
        } catch (err) {
          setErrorBanner(err instanceof Error ? err.message : 'Unable to send location.');
        }
      },
      (err) => {
        setErrorBanner(`Location permission denied: ${err.message}`);
      },
    );
  };

  const handleShareContact = async (c: ContactItem) => {
    setShowContactShare(false);
    try {
      const sent = await sendMessageApi(convId, {
        type: 'contact',
        sharedContact: {
          uid: c.contactUid,
          displayName: c.displayName,
          username: c.username || 'user',
          privateNumber: c.privateNumber,
          photoURL: c.photoURL || '',
        },
      });
      setRawMessages((prev) => (prev.some((m) => m.id === sent.id) ? prev : [...prev, sent]));
      onDataChanged?.();
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Unable to share contact.');
    }
  };

  const openCameraModal = () => {
    setShowAttachMenu(false);
    setMediaDraftPreview(null);
    setShowCameraModal(true);
  };

  const handleCreatePoll = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanQ = pollQuestion.trim();
    const cleanOpts = pollOptions.map((o) => o.trim()).filter(Boolean);
    if (!cleanQ || cleanOpts.length < 2) {
      setErrorBanner('Enter a poll question and at least 2 options.');
      return;
    }
    try {
      const sent = await sendMessageApi(convId, {
        type: 'poll',
        text: cleanQ,
        poll: {
          question: cleanQ,
          allowMultiple: pollAllowMultiple,
          options: cleanOpts.map((text, idx) => ({
            id: `opt_${idx + 1}_${Date.now().toString(36)}`,
            text,
            voterUids: [],
          })),
        },
      });
      setRawMessages((prev) => (prev.some((m) => m.id === sent.id) ? prev : [...prev, sent]));
      setShowPollModal(false);
      setPollQuestion('');
      setPollOptions(['', '']);
      setPollAllowMultiple(false);
      onDataChanged?.();
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Unable to send poll.');
    }
  };

  const handleVotePoll = async (msgId: string, optionId: string) => {
    try {
      const updated = await votePollMessageApi(convId, msgId, optionId);
      setRawMessages((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Unable to submit vote.');
    }
  };

  const handleToggleReaction = async (m: ChatMessage, emoji: string) => {
    setFocusedMsg(null);
    setShowMoreReactions(false);
    const snapshot = m;
    setRawMessages((prev) =>
      prev.map((item) => {
        if (item.id !== m.id) return item;
        const reactions = { ...(item.reactions || {}) };
        if (reactions[currentUser.uid] === emoji) {
          delete reactions[currentUser.uid];
        } else {
          reactions[currentUser.uid] = emoji;
        }
        return { ...item, reactions };
      }),
    );
    try {
      const updated = await patchMessageApi(convId, m.id, { reactionEmoji: emoji });
      setRawMessages((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
    } catch (err) {
      setRawMessages((prev) => prev.map((item) => (item.id === snapshot.id ? snapshot : item)));
      setErrorBanner(err instanceof Error ? err.message : 'Reaction failed.');
    }
  };

  const isPendingLocalMessage = (m: ChatMessage) =>
    Boolean(m.pendingStatus) || m.id.startsWith('tmp_') || m.id.startsWith('up_');

  const isNotFoundMessageError = (err: unknown) => {
    const msg = (err instanceof Error ? err.message : String(err || '')).toLowerCase();
    return msg.includes('404') || msg.includes('not found') || msg.includes('does not exist');
  };

  const handleDeleteForAll = async (m: ChatMessage) => {
    setFocusedMsg(null);
    setDeleteTargetMsg(null);
    if (isPendingLocalMessage(m)) {
      cancelBackgroundUpload(currentUser.uid, m.id);
      removeCachedMessage(convId, m.id);
      setRawMessages((prev) => prev.filter((item) => item.id !== m.id));
      return;
    }
    try {
      const updated = await patchMessageApi(convId, m.id, { deleteForAll: true });
      setRawMessages((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
    } catch (err) {
      if (isNotFoundMessageError(err)) {
        removeCachedMessage(convId, m.id);
        setRawMessages((prev) => prev.filter((item) => item.id !== m.id));
        return;
      }
      setErrorBanner(err instanceof Error ? err.message : 'Unable to delete message.');
    }
  };

  const handleDeleteForMe = async (m: ChatMessage) => {
    setFocusedMsg(null);
    setDeleteTargetMsg(null);
    if (isPendingLocalMessage(m)) {
      cancelBackgroundUpload(currentUser.uid, m.id);
      removeCachedMessage(convId, m.id);
      setRawMessages((prev) => prev.filter((item) => item.id !== m.id));
      return;
    }
    try {
      await patchMessageApi(convId, m.id, { deleteForMe: true });
      removeCachedMessage(convId, m.id);
      setRawMessages((prev) => prev.filter((item) => item.id !== m.id));
    } catch (err) {
      if (isNotFoundMessageError(err)) {
        removeCachedMessage(convId, m.id);
        setRawMessages((prev) => prev.filter((item) => item.id !== m.id));
        return;
      }
      setErrorBanner(err instanceof Error ? err.message : 'Unable to delete message.');
    }
  };

  const toggleSelectMessage = (msgId: string) => {
    setSelectedMsgIds((prev) => {
      const next = new Set(prev);
      if (next.has(msgId)) next.delete(msgId);
      else next.add(msgId);
      return next;
    });
  };

  const handleBatchCopySelected = async () => {
    const picked = rawMessages.filter((m) => selectedMsgIds.has(m.id));
    const text = picked
      .map((m) => `${m.senderName || 'Member'}: ${getDisplayText(m) || m.mediaName || `[${m.type}]`}`)
      .join('\n');
    if (text) {
      await safeCopyText(text);
      setCopiedNotice(`Copied ${picked.length} selected messages`);
      setTimeout(() => setCopiedNotice(null), 1600);
    }
    setSelectedMsgIds(new Set());
  };

  const handleBatchDeleteSelected = async () => {
    const picked = rawMessages.filter((m) => selectedMsgIds.has(m.id));
    for (const m of picked) {
      if (isPendingLocalMessage(m)) {
        cancelBackgroundUpload(currentUser.uid, m.id);
      } else {
        await patchMessageApi(convId, m.id, { deleteForMe: true }).catch(() => {});
      }
      removeCachedMessage(convId, m.id);
    }
    setRawMessages((prev) => prev.filter((m) => !selectedMsgIds.has(m.id)));
    setSelectedMsgIds(new Set());
  };

  const handleOpenViewOnce = async (m: ChatMessage) => {
    if (!m.mediaUrl) return;
    if ((m.viewedByUids || []).includes(currentUser.uid)) {
      setCopiedNotice('View-once media already opened');
      setTimeout(() => setCopiedNotice(null), 1600);
      return;
    }
    setViewerMedia({
      url: m.mediaUrl,
      type: m.type === 'video' ? 'video' : 'image',
      name: m.mediaName || 'View Once Media',
      size: m.mediaSize,
      viewOnce: true,
    });
    try {
      const updated = await markViewOnceApi(convId, m.id);
      setRawMessages((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
    } catch {
      // ignore
    }
  };

  const handleSetDisappearingSec = async (sec: number) => {
    try {
      const updated = await updateConversationApi(convId, { disappearingSec: sec });
      setConversation(updated);
      setCopiedNotice(sec === 0 ? 'Disappearing messages turned off' : 'Disappearing timer updated');
      setTimeout(() => setCopiedNotice(null), 1800);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Unable to update disappearing timer.');
    }
  };


  const handleTogglePin = async (m: ChatMessage) => {
    setFocusedMsg(null);
    const nextPinned = !m.pinned;
    try {
      const updated = await patchMessageApi(convId, m.id, { pinned: nextPinned });
      setRawMessages((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
      void loadConversation();
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Unable to update pin.');
    }
  };

  const handleSendSticker = async (stk: StickerItem) => {
    if (isBlocked) {
      setErrorBanner('Unblock this contact before sending a sticker.');
      return;
    }
    setShowStickerPicker(false);
    try {
      const sent = await sendMessageApi(convId, {
        type: 'sticker',
        mediaUrl: stk.imageUrl,
        stickerId: stk.id,
        stickerName: stk.name,
        replyToId: replyingTo?.id,
        replyPreview: replyingTo ? getDisplayText(replyingTo).slice(0, 120) || `[${replyingTo.type}]` : undefined,
      });
      setRawMessages((prev) => (prev.some((m) => m.id === sent.id) ? prev : [...prev, sent]));
      setReplyingTo(null);
      onDataChanged?.();
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Unable to send sticker.');
    }
  };

  const handleSaveAsMySticker = async (m: ChatMessage) => {
    setFocusedMsg(null);
    if (!m.mediaUrl) return;
    try {
      const created = await createStickerApi({
        name: m.stickerName || 'Saved Sticker',
        packName: 'My Stickers',
        imageUrl: m.mediaUrl,
        isPublic: false,
      });
      setStickers((prev) => [created, ...prev]);
      setCopiedNotice('Saved to My Stickers');
      setTimeout(() => setCopiedNotice(null), 1800);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Unable to save sticker.');
    }
  };

  const handleToggleStickerActionFavourite = async (m: ChatMessage) => {
    if (!m.mediaUrl) return;
    const matched = stickers.find((s) => s.id === m.stickerId || s.imageUrl === m.mediaUrl);
    let targetId = matched?.id || m.stickerId;
    try {
      if (!targetId) {
        const created = await createStickerApi({
          name: m.stickerName || 'Saved Sticker',
          packName: 'My Stickers',
          imageUrl: m.mediaUrl,
          isPublic: false,
        });
        setStickers((prev) => [created, ...prev]);
        targetId = created.id;
      }
      const res = await toggleFavouriteStickerApi(targetId);
      const nextFavs = Array.isArray(res.favouriteStickerIds)
        ? res.favouriteStickerIds
        : favStickerIds.includes(targetId)
          ? favStickerIds.filter((id) => id !== targetId)
          : [targetId, ...favStickerIds];
      setFavStickerIds(nextFavs);
      try {
        localStorage.setItem(`meetyou_fav_stickers_${currentUser.uid}`, JSON.stringify(nextFavs));
      } catch {
        // ignore
      }
      setCopiedNotice(res.isFavourite ? 'Added to Favourites' : 'Removed from Favourites');
      setTimeout(() => setCopiedNotice(null), 1600);
      setStickerActionMsg(null);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Unable to update favourite sticker.');
    }
  };

  const openHoldOverlay = (m: ChatMessage) => {
    setShowMoreReactions(false);
    setFocusedMsg(m);
  };

  const handleMsgPointerDown = (e: React.PointerEvent<HTMLDivElement>, m: ChatMessage) => {
    if (m.deletedForAll || e.button === 2) return;
    const tag = (e.target as HTMLElement).tagName.toLowerCase();
    if (tag === 'button' || tag === 'a' || tag === 'video' || tag === 'audio') return;
    suppressNextClickRef.current = false;
    const msgId = m.id;
    const startX = e.clientX;
    const startY = e.clientY;
    if (gestureRef.current?.timer) clearTimeout(gestureRef.current.timer);
    const timer = window.setTimeout(() => {
      if (gestureRef.current && gestureRef.current.msgId === msgId && !gestureRef.current.swiped) {
        gestureRef.current.timer = null;
        suppressNextClickRef.current = true;
        openHoldOverlay(m);
      }
    }, 420);
    gestureRef.current = { msgId, startX, startY, timer, swiped: false };
  };

  const handleMsgPointerMove = (e: React.PointerEvent<HTMLDivElement>, m: ChatMessage) => {
    const g = gestureRef.current;
    if (!g || g.msgId !== m.id) return;
    const dx = e.clientX - g.startX;
    const dy = e.clientY - g.startY;
    if (Math.abs(dx) > 8 || Math.abs(dy) > 8) {
      if (g.timer) {
        clearTimeout(g.timer);
        g.timer = null;
      }
    }
    if (dx > 10 && Math.abs(dx) > Math.abs(dy) * 1.15) {
      g.swiped = true;
      if (dx > 18) suppressNextClickRef.current = true;
      setSwipeOffset({ msgId: m.id, dx: Math.min(72, dx) });
    }
  };

  const handleMsgPointerEnd = (m: ChatMessage) => {
    const g = gestureRef.current;
    if (g?.timer) clearTimeout(g.timer);
    if (swipeOffset && swipeOffset.msgId === m.id && swipeOffset.dx >= 46) {
      suppressNextClickRef.current = true;
      setReplyingTo(m);
      setTimeout(() => composerInputRef.current?.focus(), 20);
    }
    setSwipeOffset(null);
    gestureRef.current = null;
  };

  const handleMsgPointerAbort = () => {
    const g = gestureRef.current;
    if (g?.timer) clearTimeout(g.timer);
    setSwipeOffset(null);
    gestureRef.current = null;
  };

  const typingList = Object.values(typingUsers);

  const activeWallpaperPreset = WALLPAPER_PRESETS.find((w) => w.id === appearance.wallpaperPreset);
  const hasCustomWallpaper =
    convSettings.theme === 'default' &&
    appearance.wallpaperPreset === 'custom' &&
    Boolean(appearance.customWallpaperUrl);
  const feedInlineStyle: React.CSSProperties | undefined =
    convSettings.theme !== 'default'
      ? undefined
      : hasCustomWallpaper
        ? {
            backgroundImage: `linear-gradient(${isDarkTheme ? 'rgba(7, 17, 26, 0.55)' : 'rgba(255, 255, 255, 0.35)'}, ${isDarkTheme ? 'rgba(7, 17, 26, 0.55)' : 'rgba(255, 255, 255, 0.35)'}), url("${appearance.customWallpaperUrl}")`,
            backgroundSize: 'cover',
            backgroundPosition: 'center',
          }
        : appearance.wallpaperPreset !== 'clean' && activeWallpaperPreset
          ? {
              backgroundColor: isDarkTheme ? activeWallpaperPreset.darkBg : activeWallpaperPreset.lightBg,
              backgroundImage:
                appearance.wallpaperPreset === 'soft-grid'
                  ? `radial-gradient(${isDarkTheme ? 'rgba(135,206,235,0.12)' : 'rgba(2,132,199,0.1)'} 1px, transparent 1px)`
                  : appearance.wallpaperPreset === 'slate-dots'
                    ? `radial-gradient(${isDarkTheme ? 'rgba(255,255,255,0.08)' : 'rgba(16,42,67,0.08)'} 1.5px, transparent 1.5px)`
                    : undefined,
              backgroundSize:
                appearance.wallpaperPreset === 'soft-grid' || appearance.wallpaperPreset === 'slate-dots'
                  ? '18px 18px'
                  : undefined,
            }
          : undefined;

  const bubbleCornerCls =
    appearance.bubbleCorner === 'compact'
      ? 'rounded-xl'
      : appearance.bubbleCorner === 'classic'
        ? 'rounded-md'
        : 'rounded-2xl';
  const msgFontCls =
    appearance.fontSize === 'lg'
      ? 'text-base'
      : appearance.fontSize === 'base'
        ? 'text-[15px]'
        : 'text-sm';

  return (
    <div className="flex-1 w-full max-w-full min-w-0 flex h-full bg-[#F4F6F8] dark:bg-[#0B141A] relative overflow-hidden">
      <div className="flex-1 w-full max-w-full flex flex-col min-w-0 h-full overflow-hidden">
        {/* Header OR Multi-Select Action Bar */}
        {selectedMsgIds.size > 0 ? (
          <header className="h-16 px-4 bg-[#0284C7] dark:bg-[#16324F] text-white flex items-center justify-between gap-3 shrink-0">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setSelectedMsgIds(new Set())}
                aria-label="Cancel selection"
                className="w-9 h-9 rounded-full hover:bg-white/15 flex items-center justify-center"
              >
                <X className="w-5 h-5" />
              </button>
              <span className="font-display font-bold text-base tabular-nums">
                {selectedMsgIds.size} selected
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => void handleBatchCopySelected()}
                title="Copy selected"
                className="w-9 h-9 rounded-full hover:bg-white/15 flex items-center justify-center"
              >
                <Copy className="w-4.5 h-4.5" />
              </button>
              <button
                type="button"
                onClick={() => void handleBatchDeleteSelected()}
                title="Delete for me"
                className="w-9 h-9 rounded-full hover:bg-white/15 flex items-center justify-center"
              >
                <Trash2 className="w-4.5 h-4.5" />
              </button>
            </div>
          </header>
        ) : (
          <header className="h-16 px-3 sm:px-4 bg-white/85 dark:bg-[#0B141A]/90 backdrop-blur-md border-b border-slate-200/70 dark:border-slate-800/80 flex items-center justify-between gap-2 shrink-0 relative z-20">
            <div className="flex items-center gap-2 min-w-0">
              <button
                type="button"
                onClick={onBackMobile}
                aria-label="Back to chats"
                style={{ touchAction: 'manipulation' }}
                className="md:hidden w-11 h-11 rounded-full bg-white/90 dark:bg-[#1F2C34] hover:bg-[#F4F6F8] dark:hover:bg-[#2A3942] flex items-center justify-center text-[#102A43] dark:text-white shrink-0 shadow-2xs"
              >
                <ArrowLeft className="w-5 h-5" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setInfoSubView('main');
                  setShowInfoDrawer(true);
                }}
                style={{ touchAction: 'manipulation' }}
                className="flex items-center gap-2.5 min-w-0 text-left px-2.5 py-1.5 rounded-full bg-white dark:bg-[#1F2C34] border border-slate-200/60 dark:border-slate-800 shadow-2xs hover:opacity-95 transition-opacity"
              >
                <Avatar src={headerPhoto} name={headerTitle} size="sm" online={isDirect && !isSelfChat ? peerOnline : undefined} />
                <div className="min-w-0 pr-2">
                  <div className="flex items-center gap-1">
                    <span className="font-display font-bold text-sm text-[#102A43] dark:text-white truncate">
                      {headerTitle}
                    </span>
                    <VerifiedBadge verified={isPeerVerified || isOfficialChat} size="xs" />
                    {disappearingSec > 0 && (
                      <Timer className="w-3 h-3 text-[#0284C7] dark:text-[#87CEEB] shrink-0" />
                    )}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate font-mono tabular-nums">
                    {typingList.length > 0
                      ? `${typingList.join(', ')} typing...`
                      : isSelfChat
                        ? 'Private personal cloud notes'
                        : isOfficialChat
                          ? siteConfig?.officialSubtitle || `Official ${siteConfig?.appName || 'MEET YOU'} account`
                          : isDirect
                            ? peerOnline
                              ? `Online · ${formatPrivateNumber(peerProfile?.privateNumber)}`
                              : formatPrivateNumber(peerProfile?.privateNumber) || 'Tap for info'
                            : members
                                .slice(0, 3)
                                .map((mem) => mem.displayName || formatPrivateNumber(mem.privateNumber))
                                .filter(Boolean)
                                .join(', ') || `${members.length} members`}
                  </div>
                </div>
              </button>
            </div>

            <div className="flex items-center gap-1.5 shrink-0 relative">
              {isDirect && !isSelfChat && !isOfficialChat && peerProfile && (
                <div className="flex items-center rounded-full bg-white dark:bg-[#1F2C34] border border-slate-200/60 dark:border-slate-800 p-0.5 shadow-2xs">
                  <button
                    type="button"
                    onClick={() =>
                      onStartCall(
                        { uid: peerProfile.uid, name: peerProfile.displayName, photo: peerProfile.photoURL },
                        'video',
                        convId,
                      )
                    }
                    title="Video call"
                    style={{ touchAction: 'manipulation' }}
                    className="w-10 h-10 rounded-full hover:bg-[#F4F6F8] dark:hover:bg-[#0B141A] text-[#102A43] dark:text-white flex items-center justify-center transition-colors"
                  >
                    <Video className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onStartCall(
                        { uid: peerProfile.uid, name: peerProfile.displayName, photo: peerProfile.photoURL },
                        'voice',
                        convId,
                      )
                    }
                    title="Voice call"
                    style={{ touchAction: 'manipulation' }}
                    className="w-10 h-10 rounded-full hover:bg-[#F4F6F8] dark:hover:bg-[#0B141A] text-[#102A43] dark:text-white flex items-center justify-center transition-colors"
                  >
                    <Phone className="w-4 h-4" />
                  </button>
                </div>
              )}

              {!isDirect && onStartGroupCall && (isGroupAdmin || currentUser.role !== 'user') && (
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setShowGroupCallMenu((v) => !v)}
                    title="Start Group Call"
                    style={{ touchAction: 'manipulation' }}
                    className="w-10 h-10 rounded-full bg-white dark:bg-[#1F2C34] border border-slate-200/60 dark:border-slate-800 hover:bg-[#EAF7FC] dark:hover:bg-[#2A3942] text-[#102A43] dark:text-white flex items-center justify-center transition-colors shadow-2xs"
                  >
                    <Phone className="w-4 h-4" />
                  </button>
                  {showGroupCallMenu && (
                    <div className="absolute right-0 top-12 w-48 rounded-2xl bg-white dark:bg-[#1F2C34] border border-slate-200 dark:border-slate-700 shadow-xl p-1.5 z-40">
                      <button
                        type="button"
                        onClick={() => {
                          setShowGroupCallMenu(false);
                          onStartGroupCall(
                            {
                              convId,
                              title: headerTitle,
                              photoURL: headerPhoto,
                              participantUids: memberUids.filter((id) => id !== currentUser.uid),
                            },
                            'voice',
                          );
                        }}
                        className="w-full px-3 py-2.5 rounded-xl hover:bg-[#EAF7FC] dark:hover:bg-[#2A3942] flex items-center gap-2.5 text-xs font-semibold text-[#102A43] dark:text-white text-left"
                      >
                        <Phone className="w-4 h-4 text-[#0284C7] dark:text-[#87CEEB]" />
                        <span>Host Voice Call</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setShowGroupCallMenu(false);
                          onStartGroupCall(
                            {
                              convId,
                              title: headerTitle,
                              photoURL: headerPhoto,
                              participantUids: memberUids.filter((id) => id !== currentUser.uid),
                            },
                            'video',
                          );
                        }}
                        className="w-full px-3 py-2.5 rounded-xl hover:bg-[#EAF7FC] dark:hover:bg-[#2A3942] flex items-center gap-2.5 text-xs font-semibold text-[#102A43] dark:text-white text-left"
                      >
                        <Video className="w-4 h-4 text-[#0284C7] dark:text-[#87CEEB]" />
                        <span>Host Video Call</span>
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          </header>
        )}

        {activeGroupCall && activeGroupCall.convId === convId && onJoinGroupCall && (
          <button
            type="button"
            onClick={() =>
              onJoinGroupCall({
                callId: activeGroupCall.callId,
                convId,
                callType: activeGroupCall.callType,
                groupTitle: activeGroupCall.groupTitle || headerTitle,
                groupPhoto: activeGroupCall.groupPhoto || headerPhoto,
              })
            }
            className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center justify-between gap-2 shrink-0 transition-colors"
          >
            <span className="flex items-center gap-2">
              {activeGroupCall.callType === 'video' ? <Video className="w-4 h-4" /> : <Phone className="w-4 h-4" />}
              <span>Ongoing Group {activeGroupCall.callType === 'video' ? 'Video' : 'Voice'} Call</span>
            </span>
            <span className="px-2.5 py-0.5 rounded-full bg-white text-emerald-700 text-[11px] font-bold">Join</span>
          </button>
        )}

        {showSearch && (
          <div className="px-4 py-2.5 bg-white dark:bg-[#111B21] border-b border-slate-200 dark:border-slate-800 space-y-2 shrink-0">
            <div className="flex items-center gap-2">
              <Search className="w-4 h-4 text-slate-400" />
              <input
                ref={searchInputRef}
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search inside this conversation..."
                className="flex-1 bg-transparent text-sm text-[#102A43] dark:text-white focus:outline-none"
              />
              {searchQuery && (
                <button type="button" onClick={() => setSearchQuery('')} className="text-xs text-slate-500">
                  Clear
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setShowSearch(false);
                  setSearchQuery('');
                  setSearchFilterType('all');
                }}
                aria-label="Close search"
                className="p-1 text-slate-400 hover:text-slate-600 dark:hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex items-center gap-1.5 overflow-x-auto">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'media', label: 'Media' },
                  { id: 'docs', label: 'Docs' },
                  { id: 'links', label: 'Links' },
                  { id: 'text', label: 'Text' },
                ] as const
              ).map((flt) => (
                <button
                  key={flt.id}
                  type="button"
                  onClick={() => setSearchFilterType(flt.id)}
                  className={`px-3 py-1 rounded-full text-xs font-semibold whitespace-nowrap ${
                    searchFilterType === flt.id
                      ? 'bg-[#0284C7] text-white dark:bg-[#87CEEB] dark:text-[#102A43]'
                      : 'bg-[#F4F6F8] dark:bg-[#1F2C34] text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {flt.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {conversation?.pinnedMessageId && conversation.pinnedMessagePreview && (
          <div className="px-4 py-2 bg-[#EAF7FC] dark:bg-[#162129] border-b border-[#87CEEB]/30 dark:border-slate-800 flex items-center justify-between gap-3 text-xs shrink-0">
            <div className="flex items-center gap-2 min-w-0 text-[#102A43] dark:text-slate-200">
              <Pin className="w-3.5 h-3.5 text-[#0284C7] dark:text-[#87CEEB] shrink-0" />
              <span className="truncate font-medium">Pinned: {conversation.pinnedMessagePreview}</span>
            </div>
            <button
              type="button"
              onClick={() =>
                void patchMessageApi(convId, conversation.pinnedMessageId!, { pinned: false })
                  .then(loadConversation)
                  .catch((err) => setErrorBanner(err instanceof Error ? err.message : 'Unable to unpin message.'))
              }
              className="text-slate-500 hover:text-[#102A43] dark:text-slate-300 shrink-0"
            >
              Unpin
            </button>
          </div>
        )}

        {errorBanner && (
          <div className="px-4 py-2 bg-red-50 dark:bg-red-950/50 text-red-700 dark:text-red-300 text-xs flex items-center justify-between">
            <span>{errorBanner}</span>
            <button type="button" onClick={() => setErrorBanner(null)}>
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {copiedNotice && (
          <div className="px-4 py-1.5 bg-[#102A43] text-white text-xs text-center">{copiedNotice}</div>
        )}

        {/* Messages Feed with subtle doodle wallpaper & appearance customization */}
        <div
          ref={feedScrollRef}
          onClick={() => {
            if (showStickerPicker) setShowStickerPicker(false);
            if (showAttachMenu) setShowAttachMenu(false);
            if (showGroupCallMenu) setShowGroupCallMenu(false);
          }}
          onScroll={(e) => {
            const el = e.currentTarget;
            const distFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
            const scrolledUp = distFromBottom > 240;
            setShowScrollDown(scrolledUp);
            if (!scrolledUp) setFloatingUnreadCount(0);
          }}
          style={feedInlineStyle}
          className={`flex-1 overflow-y-auto px-3 sm:px-6 py-4 space-y-2.5 relative ${
            convSettings.theme === 'sky'
              ? 'bg-[#E3F4FC] dark:bg-[#0D2131]'
              : convSettings.theme === 'midnight'
                ? 'bg-[#EAF0F6] dark:bg-[#07111A]'
                : convSettings.theme === 'slate'
                  ? 'bg-[#EEF2F5] dark:bg-[#131B22]'
                  : appearance.wallpaperPreset === 'clean'
                    ? 'bg-[#F4F6F8] dark:bg-[#0B141A] chat-wallpaper-doodle'
                    : ''
          }`}
        >
          {isDirect && isOfficialChat && (
            <div className="max-w-md mx-auto my-2 space-y-2.5">
              <div className="px-4 py-2.5 rounded-2xl bg-white/95 dark:bg-[#1F2C34]/95 border border-slate-200/80 dark:border-slate-700/70 text-center text-xs text-slate-700 dark:text-amber-200/95 shadow-2xs leading-relaxed">
                <span>
                  {siteConfig?.officialNoticeText ||
                    `This is an official account of ${siteConfig?.appName || 'MEET YOU'}.`}{' '}
                </span>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    const url = (siteConfig?.officialLearnMoreUrl || '').trim();
                    if (url && /^https?:\/\//i.test(url)) {
                      const link = document.createElement('a');
                      link.href = url;
                      link.target = '_blank';
                      link.rel = 'noopener noreferrer';
                      link.click();
                      return;
                    }
                    if (onOpenLegalPage) onOpenLegalPage('privacy');
                    else setLegalModalTab('privacy');
                  }}
                  className="font-bold text-[#0284C7] dark:text-[#FBBF24] hover:underline"
                >
                  {siteConfig?.officialLearnMoreText || 'Learn more'}
                </button>
              </div>
              {siteConfig?.officialWelcomeBody && (
                <div className="px-4 py-3 rounded-2xl bg-white/95 dark:bg-[#161F27]/95 border border-slate-200/80 dark:border-slate-800 text-xs text-[#102A43] dark:text-slate-200 space-y-1.5 shadow-xs">
                  <div className="font-display font-bold text-sm text-[#102A43] dark:text-white flex items-center gap-1.5">
                    <span>{siteConfig?.officialWelcomeTitle || `Welcome to ${siteConfig?.appName || 'MEET YOU'}`}</span>
                    <VerifiedBadge verified size="xs" />
                  </div>
                  <p className="leading-relaxed text-slate-600 dark:text-slate-300 whitespace-pre-line">
                    {siteConfig.officialWelcomeBody}
                  </p>
                  {siteConfig?.officialBannerLink && /^(https?:\/\/|\/)/i.test(siteConfig.officialBannerLink.trim()) && (
                    <a
                      href={siteConfig.officialBannerLink.trim()}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-semibold text-[#0284C7] dark:text-[#87CEEB] hover:underline pt-0.5"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>{siteConfig.officialBannerLink.trim()}</span>
                    </a>
                  )}
                </div>
              )}
              {(siteConfig?.customFeatures || [])
                .filter((f) => f.enabled && f.placement === 'chat_welcome')
                .map((feat) => (
                  <div
                    key={feat.id}
                    className="px-4 py-2.5 rounded-2xl bg-[#EAF7FC]/95 dark:bg-[#16324F]/95 border border-[#87CEEB]/40 text-xs space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-[#102A43] dark:text-white">{feat.title}</span>
                      {feat.badge && (
                        <span className="px-2 py-0.5 rounded-full bg-[#0284C7] text-white text-[10px] font-bold">
                          {feat.badge}
                        </span>
                      )}
                    </div>
                    {feat.description && <p className="text-slate-600 dark:text-slate-300">{feat.description}</p>}
                    {feat.ctaLabel && feat.ctaUrl && /^(https?:\/\/|\/)/i.test(feat.ctaUrl.trim()) && (
                      <a
                        href={feat.ctaUrl.trim()}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 font-semibold text-[#0284C7] dark:text-[#87CEEB] hover:underline"
                      >
                        <ExternalLink className="w-3 h-3" />
                        <span>{feat.ctaLabel}</span>
                      </a>
                    )}
                  </div>
                ))}
            </div>
          )}

          {(() => {
            const displayMessages =
              !showSearch && !searchQuery.trim() && visibleMessages.length > msgWindowCount
                ? visibleMessages.slice(-msgWindowCount)
                : visibleMessages;
            const hasEarlier = displayMessages.length < visibleMessages.length;
            const firstUnreadIdx =
              unreadDividerCount > 0 && displayMessages.length > 0 && !searchQuery.trim()
                ? Math.max(0, displayMessages.length - unreadDividerCount)
                : -1;
            return (
              <>
                {hasEarlier && (
                  <div className="flex justify-center py-1">
                    <button
                      type="button"
                      onClick={() => setMsgWindowCount((n) => n + 80)}
                      className="px-3.5 py-1.5 rounded-full bg-white/95 dark:bg-[#1C2A33] border border-slate-200 dark:border-slate-700 text-xs font-semibold text-[#0284C7] dark:text-[#87CEEB] shadow-2xs"
                    >
                      Load earlier messages ({visibleMessages.length - displayMessages.length} older)
                    </button>
                  </div>
                )}
                {displayMessages.map((m, msgIndex) => {
            const prevMsg = msgIndex > 0 ? displayMessages[msgIndex - 1] : null;
            const dayLabel = formatChatDateSeparator(m.createdAt);
            const prevDayLabel = prevMsg ? formatChatDateSeparator(prevMsg.createdAt) : '';
            const showDateHeader = Boolean(dayLabel && dayLabel !== prevDayLabel);
            const showUnreadBar = firstUnreadIdx >= 0 && msgIndex === firstUnreadIdx && m.senderId !== currentUser.uid;

            if (m.type === 'system') {
              return (
                <React.Fragment key={m.id}>
                  {showDateHeader && (
                    <div className="flex justify-center py-1">
                      <span className="px-3 py-1 rounded-full bg-white/90 dark:bg-[#1C2A33]/90 text-[11px] font-semibold text-[#102A43] dark:text-slate-300 shadow-2xs">
                        {dayLabel}
                      </span>
                    </div>
                  )}
                  <div className="text-center text-[11px] text-slate-500 dark:text-slate-400 py-1">
                    <span className="px-3 py-1 rounded-full bg-white/80 dark:bg-[#1C2A33]/80">{m.text}</span>
                  </div>
                </React.Fragment>
              );
            }

            const isOwn = m.senderId === currentUser.uid;
            const bodyText = getDisplayText(m);
            const reactionList = Object.entries(m.reactions || {});
            const isSticker = m.type === 'sticker' && !m.deletedForAll && Boolean(m.mediaUrl);
            const isStandaloneEmoji =
              m.type === 'text' &&
              !m.deletedForAll &&
              !m.replyPreview &&
              !m.forwardedFrom &&
              isStandaloneEmojiText(bodyText);
            const currentDx = swipeOffset?.msgId === m.id ? swipeOffset.dx : 0;

            return (
              <React.Fragment key={m.id}>
                {showDateHeader && (
                  <div className="flex justify-center py-1.5">
                    <span className="px-3.5 py-1 rounded-full bg-white/95 dark:bg-[#1C2A33]/90 text-[11px] font-semibold text-[#102A43] dark:text-slate-300 shadow-2xs">
                      {dayLabel}
                    </span>
                  </div>
                )}
                {showUnreadBar && (
                  <div className="flex items-center gap-3 py-1.5 px-2">
                    <div className="flex-1 h-px bg-[#0284C7]/40 dark:bg-[#87CEEB]/35" />
                    <span className="px-3 py-0.5 rounded-full bg-[#EAF7FC] dark:bg-[#16324F] text-[10.5px] font-semibold text-[#0284C7] dark:text-[#87CEEB] shadow-2xs">
                      Unread Messages
                    </span>
                    <div className="flex-1 h-px bg-[#0284C7]/40 dark:bg-[#87CEEB]/35" />
                  </div>
                )}
              <div
                style={{ touchAction: 'pan-y' }}
                onPointerDown={(e) => handleMsgPointerDown(e, m)}
                onPointerMove={(e) => handleMsgPointerMove(e, m)}
                onPointerUp={() => handleMsgPointerEnd(m)}
                onPointerCancel={handleMsgPointerAbort}
                onPointerLeave={handleMsgPointerAbort}
                onClickCapture={(e) => {
                  if (suppressNextClickRef.current) {
                    suppressNextClickRef.current = false;
                    e.stopPropagation();
                    e.preventDefault();
                  }
                }}
                onClick={() => {
                  if (selectedMsgIds.size > 0 && !m.deletedForAll) {
                    toggleSelectMessage(m.id);
                  }
                }}
                className={`flex flex-col ${isOwn ? 'items-end' : 'items-start'} group relative select-none sm:select-text ${
                  selectedMsgIds.has(m.id) ? 'bg-[#0284C7]/10 dark:bg-[#87CEEB]/10 rounded-xl px-1.5 py-0.5' : ''
                }`}
              >
                {/* Slide-right reply visual indicator */}
                {currentDx > 6 && (
                  <div
                    className="absolute left-1 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-[#0284C7] dark:bg-[#87CEEB] text-white dark:text-[#102A43] flex items-center justify-center shadow-sm pointer-events-none"
                    style={{
                      opacity: Math.min(1, currentDx / 44),
                      transform: `translateY(-50%) scale(${Math.min(1, 0.7 + currentDx / 120)})`,
                    }}
                  >
                    <Reply className="w-4 h-4" />
                  </div>
                )}

                <div
                  className="relative max-w-[82%] sm:max-w-[68%] transition-transform duration-75"
                  style={currentDx > 0 ? { transform: `translateX(${currentDx}px)` } : undefined}
                >
                  {isSticker ? (
                    <div
                      onContextMenu={(e) => {
                        e.preventDefault();
                        openHoldOverlay(m);
                      }}
                      className={`flex flex-col ${isOwn ? 'items-end' : 'items-start'}`}
                    >
                      {!isOwn && !isDirect && (() => {
                        const savedContact = contacts.find((c) => c.contactUid === m.senderId);
                        const memberInfo = members.find((mem) => mem.uid === m.senderId);
                        const phone = formatPrivateNumber(m.senderNumber || memberInfo?.privateNumber);
                        const label = savedContact ? savedContact.displayName : `~ ${m.senderName || 'Member'}`;
                        return (
                          <div className="w-full flex items-center justify-between gap-3 text-[11px] mb-1 px-2 py-0.5 rounded-lg bg-white/85 dark:bg-[#1C2A33]/85">
                            <span className="font-semibold text-[#0284C7] dark:text-[#38BDF8] flex items-center gap-1 truncate">
                              <span>{label}</span>
                              <VerifiedBadge verified={Boolean(m.senderVerified || savedContact?.verified)} size="xs" />
                            </span>
                            {!savedContact && phone && (
                              <span className="font-mono tabular-nums text-[10.5px] text-slate-400 shrink-0">
                                {phone}
                              </span>
                            )}
                          </div>
                        );
                      })()}
                      {isVideoUrl(m.mediaUrl!) ? (
                        <video
                          src={m.mediaUrl}
                          autoPlay
                          loop
                          muted
                          playsInline
                          onTimeUpdate={(e) => {
                            if (e.currentTarget.currentTime >= 15) {
                              e.currentTarget.currentTime = 0;
                            }
                          }}
                          className="w-36 h-36 object-contain drop-shadow-sm select-none cursor-pointer rounded-xl"
                          onClick={() => {
                            if (!suppressNextClickRef.current) setStickerActionMsg(m);
                          }}
                        />
                      ) : (
                        <img
                          src={m.mediaUrl}
                          alt={m.stickerName || 'Sticker'}
                          className="w-36 h-36 object-contain drop-shadow-sm select-none cursor-pointer"
                          onClick={() => {
                            if (!suppressNextClickRef.current) setStickerActionMsg(m);
                          }}
                        />
                      )}
                      <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white/90 dark:bg-[#1C2A33]/90 text-[10px] font-mono tabular-nums text-slate-600 dark:text-slate-300 mt-1 shadow-2xs">
                        <span>{formatTimestampTime(m.createdAt) || '...'}</span>
                        {isOwn &&
                          (m.pendingStatus ? (
                            <Loader2 className="w-3 h-3 animate-spin text-slate-400" />
                          ) : m.deliveryStatus === 'read' ? (
                            <CheckCheck className="w-3.5 h-3.5 text-[#0284C7] dark:text-[#38BDF8]" />
                          ) : m.deliveryStatus === 'delivered' ? (
                            <CheckCheck className="w-3.5 h-3.5 text-slate-400" />
                          ) : (
                            <Check className="w-3 h-3 text-slate-400" />
                          ))}
                      </div>
                    </div>
                  ) : isStandaloneEmoji ? (
                    <div
                      onContextMenu={(e) => {
                        e.preventDefault();
                        openHoldOverlay(m);
                      }}
                      className={`flex flex-col ${isOwn ? 'items-end' : 'items-start'} cursor-pointer`}
                      onClick={() => openHoldOverlay(m)}
                    >
                      <div className="text-5xl leading-none py-1 drop-shadow-xs select-none">{bodyText.trim()}</div>
                      <div
                        className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-mono tabular-nums mt-1 shadow-2xs ${
                          isOwn
                            ? 'bg-[#D9FDD3] dark:bg-[#0C5E7B] text-[#102A43] dark:text-white'
                            : 'bg-white/95 dark:bg-[#1F2C34] text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        <span>{formatTimestampTime(m.createdAt) || '...'}</span>
                        {isOwn &&
                          (m.pendingStatus ? (
                            <Loader2 className="w-3 h-3 animate-spin text-slate-400" />
                          ) : m.deliveryStatus === 'read' ? (
                            <CheckCheck className="w-3.5 h-3.5 text-[#0284C7] dark:text-[#38BDF8]" />
                          ) : m.deliveryStatus === 'delivered' ? (
                            <CheckCheck className="w-3.5 h-3.5 text-slate-400" />
                          ) : (
                            <Check className="w-3 h-3 text-slate-400" />
                          ))}
                      </div>
                    </div>
                  ) : isOfficialChat && !isOwn && (m.title || m.ctaLabel || m.mediaUrl) ? (
                    <div
                      onContextMenu={(e) => {
                        e.preventDefault();
                        openHoldOverlay(m);
                      }}
                      className="rounded-2xl overflow-hidden bg-white dark:bg-[#1F2C34] border border-slate-200/80 dark:border-slate-700/80 shadow-sm text-[#102A43] dark:text-slate-100 max-w-[330px]"
                    >
                      <div className="px-3.5 py-2 bg-slate-50/90 dark:bg-[#24323B] border-b border-slate-200/60 dark:border-slate-700/60 flex items-center gap-1.5 text-xs font-bold text-[#102A43] dark:text-white">
                        <span>{m.senderName || siteConfig?.officialDisplayName || siteConfig?.appName || 'MEET YOU'}</span>
                        <VerifiedBadge verified size="xs" />
                      </div>

                      {m.type === 'image' && m.mediaUrl && (
                        <button
                          type="button"
                          onClick={() =>
                            setViewerMedia({ url: m.mediaUrl!, type: 'image', name: m.mediaName, size: m.mediaSize })
                          }
                          className="block w-full bg-black/5"
                        >
                          <img src={m.mediaUrl} alt={m.title || 'Official broadcast'} className="w-full max-h-72 object-cover" />
                        </button>
                      )}

                      {m.type === 'video' && m.mediaUrl && (
                        <video src={m.mediaUrl} controls playsInline preload="metadata" className="w-full max-h-72 bg-black" />
                      )}

                      <div className="px-3.5 py-3 space-y-1.5">
                        {m.title && <div className="font-display font-bold text-sm text-[#102A43] dark:text-white">{m.title}</div>}
                        {bodyText && (
                          <p className={`${msgFontCls} whitespace-pre-wrap break-words leading-relaxed`}>
                            {renderSmartMessageBody(bodyText, false)}
                          </p>
                        )}
                        <div className="flex items-center justify-end text-[10px] opacity-65 font-mono tabular-nums pt-0.5">
                          <span>{formatTimestampTime(m.createdAt) || '...'}</span>
                        </div>
                      </div>

                      {m.ctaLabel && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            const targetUrl = (m.ctaUrl || '').trim();
                            if (targetUrl && /^https?:\/\//i.test(targetUrl)) {
                              const link = document.createElement('a');
                              link.href = targetUrl;
                              link.target = '_blank';
                              link.rel = 'noopener noreferrer';
                              link.click();
                            } else if (onOpenLegalPage) {
                              onOpenLegalPage('faq');
                            } else {
                              setShowInfoDrawer(true);
                            }
                          }}
                          className="w-full py-2.5 px-4 border-t border-slate-200/70 dark:border-slate-700/70 text-center text-xs font-bold text-[#059669] dark:text-[#34D399] hover:bg-slate-50 dark:hover:bg-white/5 transition-colors"
                        >
                          {m.ctaLabel}
                        </button>
                      )}
                    </div>
                  ) : (
                    <div
                      onContextMenu={(e) => {
                        e.preventDefault();
                        openHoldOverlay(m);
                      }}
                      style={isOwn ? { backgroundColor: appearance.bubbleColor || '#0284C7' } : undefined}
                      className={`${bubbleCornerCls} px-3.5 py-2 transition-colors shadow-2xs ${
                        isOwn
                          ? 'text-white rounded-br-sm'
                          : 'bg-white dark:bg-[#1F2C34] text-[#102A43] dark:text-slate-100 border border-slate-200/70 dark:border-slate-800 rounded-bl-sm'
                      }`}
                    >
                      {!isOwn && !isDirect && (() => {
                        const savedContact = contacts.find((c) => c.contactUid === m.senderId);
                        const memberInfo = members.find((mem) => mem.uid === m.senderId);
                        const phone = formatPrivateNumber(m.senderNumber || memberInfo?.privateNumber);
                        const label = savedContact ? savedContact.displayName : `~ ${m.senderName || 'Member'}`;
                        return (
                          <div className="w-full flex items-center justify-between gap-4 text-[11px] mb-1">
                            <span className="font-semibold text-[#0284C7] dark:text-[#38BDF8] flex items-center gap-1 truncate">
                              <span>{label}</span>
                              <VerifiedBadge verified={Boolean(m.senderVerified || savedContact?.verified)} size="xs" />
                            </span>
                            {!savedContact && phone && (
                              <span className="font-mono tabular-nums text-[10.5px] text-slate-400 shrink-0">
                                {phone}
                              </span>
                            )}
                          </div>
                        );
                      })()}

                      {m.forwardedFrom && !m.deletedForAll && (
                        <div className="text-[11px] italic opacity-75 mb-1 flex items-center gap-1">
                          <Forward className="w-3 h-3" /> Forwarded
                        </div>
                      )}

                      {m.replyPreview && !m.deletedForAll && (
                        <div
                          className={`mb-2 px-2.5 py-1.5 rounded-lg text-xs border-l-2 ${
                            isOwn
                              ? 'bg-white/10 border-[#87CEEB] text-slate-100'
                              : 'bg-[#F4F6F8] dark:bg-[#0B1929] border-[#0284C7] text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          <div className="truncate">{m.replyPreview}</div>
                        </div>
                      )}

                      {m.deletedForAll ? (
                        <div className="text-sm italic opacity-75">This message was deleted</div>
                      ) : (
                        <>
                          {m.viewOnce && (m.type === 'image' || m.type === 'video') && m.mediaUrl ? (
                            <button
                              type="button"
                              onClick={() => void handleOpenViewOnce(m)}
                              className={`flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-semibold mb-1 ${
                                (m.viewedByUids || []).includes(currentUser.uid)
                                  ? 'bg-black/10 opacity-65'
                                  : isOwn
                                    ? 'bg-white/15 hover:bg-white/25 text-white'
                                    : 'bg-[#EAF7FC] dark:bg-[#16324F] text-[#0284C7] dark:text-[#87CEEB]'
                              }`}
                            >
                              <Eye className="w-4 h-4 shrink-0" />
                              <span>
                                {(m.viewedByUids || []).includes(currentUser.uid)
                                  ? 'Opened'
                                  : `View once ${m.type === 'video' ? 'video' : 'photo'}`}
                              </span>
                            </button>
                          ) : (
                            <>
                              {m.type === 'image' && m.mediaUrl && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setViewerMedia({ url: m.mediaUrl!, type: 'image', name: m.mediaName, size: m.mediaSize })
                                  }
                                  className="block mb-1.5 overflow-hidden rounded-xl"
                                >
                                  <img
                                    src={m.mediaUrl}
                                    alt={m.mediaName || 'Photo'}
                                    className="max-h-72 w-auto rounded-xl object-cover"
                                  />
                                </button>
                              )}

                              {m.type === 'video' && m.mediaUrl && (
                                <div className="mb-1.5">
                                  <video src={m.mediaUrl} controls playsInline preload="metadata" className="max-h-72 rounded-xl bg-black" />
                                </div>
                              )}
                            </>
                          )}

                          {m.type === 'audio' && m.mediaUrl && (
                            <VoiceNotePlayer
                              url={m.mediaUrl}
                              durationSec={m.durationSec}
                              isOwn={isOwn}
                              senderName={isOwn ? currentUser.displayName : m.senderName || headerTitle}
                              senderPhoto={isOwn ? currentUser.photoURL : headerPhoto}
                            />
                          )}

                          {m.type === 'document' && m.mediaUrl && (
                            <div className="flex items-center gap-3 p-2.5 rounded-xl bg-black/5 dark:bg-white/5 mb-1">
                              <FileText className="w-6 h-6 shrink-0 text-[#87CEEB]" />
                              <div className="min-w-0 flex-1">
                                <div className="text-xs font-semibold truncate">{m.mediaName || 'Document'}</div>
                                <div className="text-[11px] opacity-75 font-mono-tabular">
                                  {formatFileSize(m.mediaSize)}
                                </div>
                              </div>
                              <a
                                href={`${m.mediaUrl}?download=1`}
                                download={m.mediaName || 'document'}
                                className="p-1.5 rounded-lg hover:bg-black/10"
                              >
                                <Download className="w-4 h-4" />
                              </a>
                            </div>
                          )}

                          {m.type === 'location' && m.location && (
                            <a
                              href={`https://www.openstreetmap.org/?mlat=${m.location.lat}&mlon=${m.location.lng}#map=15/${m.location.lat}/${m.location.lng}`}
                              target="_blank"
                              rel="noreferrer"
                              className="flex items-center gap-2.5 p-2.5 rounded-xl bg-black/5 dark:bg-white/5 hover:opacity-90"
                            >
                              <MapPin className="w-5 h-5 shrink-0 text-[#87CEEB]" />
                              <div className="text-xs">
                                <div className="font-semibold">{m.location.label || 'Shared Location'}</div>
                                <div className="font-mono-tabular opacity-75">
                                  {m.location.lat.toFixed(5)}, {m.location.lng.toFixed(5)}
                                </div>
                              </div>
                            </a>
                          )}

                          {m.type === 'contact' && m.sharedContact && (
                            <div className="flex items-center gap-3 p-2.5 rounded-xl bg-black/5 dark:bg-white/5">
                              <Avatar src={m.sharedContact.photoURL} name={m.sharedContact.displayName} size="sm" />
                              <div className="min-w-0">
                                <div className="text-xs font-semibold truncate">{m.sharedContact.displayName}</div>
                                <div className="text-[11px] font-mono-tabular opacity-75">
                                  {formatPrivateNumber(m.sharedContact.privateNumber) || `@${m.sharedContact.username}`}
                                </div>
                              </div>
                            </div>
                          )}

                          {m.type === 'poll' && m.poll && (() => {
                            const totalVotes = m.poll.options.reduce((sum, o) => sum + o.voterUids.length, 0);
                            return (
                              <div className="min-w-[190px] sm:min-w-[230px] max-w-full space-y-2 py-0.5">
                                <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide opacity-80">
                                  <BarChart3 className="w-3.5 h-3.5" />
                                  <span>{m.poll.allowMultiple ? 'Multi-choice poll' : 'Poll'}</span>
                                </div>
                                <div className="font-display font-bold text-sm">{m.poll.question}</div>
                                <div className="space-y-1.5">
                                  {m.poll.options.map((opt) => {
                                    const voted = opt.voterUids.includes(currentUser.uid);
                                    const pct = totalVotes > 0 ? Math.round((opt.voterUids.length / totalVotes) * 100) : 0;
                                    return (
                                      <button
                                        key={opt.id}
                                        type="button"
                                        onClick={() => void handleVotePoll(m.id, opt.id)}
                                        className={`w-full relative overflow-hidden rounded-xl border text-left px-3 py-2 text-xs transition-colors ${
                                          isOwn
                                            ? voted
                                              ? 'border-white bg-white/20 text-white'
                                              : 'border-white/30 bg-white/10 text-white hover:bg-white/15'
                                            : voted
                                              ? 'border-[#0284C7] dark:border-[#87CEEB] bg-[#EAF7FC] dark:bg-[#16324F]'
                                              : 'border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-[#162129]'
                                        }`}
                                      >
                                        <span
                                          className={`absolute inset-y-0 left-0 ${
                                            isOwn ? 'bg-white/20' : 'bg-[#0284C7]/15 dark:bg-[#87CEEB]/20'
                                          }`}
                                          style={{ width: `${pct}%` }}
                                        />
                                        <span className="relative flex items-center justify-between gap-2">
                                          <span className="font-medium flex items-center gap-1.5">
                                            {voted && <Check className="w-3.5 h-3.5 shrink-0" />}
                                            {opt.text}
                                          </span>
                                          <span className="font-mono-tabular text-[11px] opacity-80">
                                            {opt.voterUids.length}
                                          </span>
                                        </span>
                                      </button>
                                    );
                                  })}
                                </div>
                                <div className="text-[11px] opacity-75 font-mono-tabular">
                                  {totalVotes} {totalVotes === 1 ? 'vote' : 'votes'}
                                </div>
                              </div>
                            );
                          })()}

                          {bodyText && m.type !== 'poll' && (
                            <>
                              <p className={`${msgFontCls} whitespace-pre-wrap break-words leading-relaxed`}>
                                {renderSmartMessageBody(bodyText, isOwn)}
                              </p>
                              {(() => {
                                const firstUrl = extractFirstUrl(bodyText);
                                const preview = firstUrl ? parseUrlPreview(firstUrl) : null;
                                if (!preview) return null;
                                if (preview.inviteNumber) {
                                  return (
                                    <div
                                      className={`mt-2 p-2.5 rounded-xl border flex items-center justify-between gap-2.5 ${
                                        isOwn
                                          ? 'bg-white/15 border-white/25 text-white'
                                          : 'bg-[#EAF7FC] dark:bg-[#16324F] border-[#87CEEB]/40 text-[#102A43] dark:text-white'
                                      }`}
                                    >
                                      <div className="min-w-0">
                                        <div className="text-[11px] font-bold truncate">
                                          {preview.refName ? `${preview.refName} · Invite` : 'MEET YOU Invite'}
                                        </div>
                                        <div className="text-[11px] font-mono-tabular opacity-80">
                                          {formatPrivateNumber(preview.inviteNumber)}
                                        </div>
                                      </div>
                                      <button
                                        type="button"
                                        disabled={joiningInviteMsgId === m.id}
                                        onClick={async (e) => {
                                          e.stopPropagation();
                                          setJoiningInviteMsgId(m.id);
                                          try {
                                            const invited = await lookupUserByNumberApi(preview.inviteNumber!);
                                            if (!invited) {
                                              setErrorBanner(
                                                `No active account found for ${formatPrivateNumber(preview.inviteNumber)}.`,
                                              );
                                            } else {
                                              const targetConvId = await createOrOpenDirectChatApi(invited.uid);
                                              onDataChanged?.();
                                              onSelectConversation(targetConvId);
                                            }
                                          } catch (err) {
                                            setErrorBanner(err instanceof Error ? err.message : 'Unable to open invite chat.');
                                          } finally {
                                            setJoiningInviteMsgId(null);
                                          }
                                        }}
                                        className="px-2.5 py-1 rounded-lg bg-[#0284C7] text-white text-[11px] font-semibold shrink-0 disabled:opacity-60"
                                      >
                                        {joiningInviteMsgId === m.id ? 'Opening...' : 'Message'}
                                      </button>
                                    </div>
                                  );
                                }
                                return (
                                  <a
                                    href={preview.url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    onClick={(e) => e.stopPropagation()}
                                    className={`mt-2 p-2.5 rounded-xl border flex items-center justify-between gap-2 text-xs transition-opacity hover:opacity-90 ${
                                      isOwn
                                        ? 'bg-white/15 border-white/25 text-white'
                                        : 'bg-[#F4F6F8] dark:bg-[#162129] border-slate-200 dark:border-slate-700 text-[#102A43] dark:text-slate-100'
                                    }`}
                                  >
                                    <div className="min-w-0">
                                      <div className="text-[11px] font-bold truncate">{preview.platform}</div>
                                      <div className="text-[10.5px] opacity-75 truncate">{preview.hostname}</div>
                                    </div>
                                    <ExternalLink className="w-3.5 h-3.5 shrink-0 opacity-80" />
                                  </a>
                                );
                              })()}
                            </>
                          )}
                        </>
                      )}

                      <div className="flex items-center justify-end gap-1 mt-1 text-[10px] opacity-85 font-mono tabular-nums">
                        {m.silent && (
                          <span title="Sent silently" className="inline-flex">
                            <VolumeX className="w-3 h-3" />
                          </span>
                        )}
                        {m.pinned && <Pin className="w-3 h-3" />}
                        {m.editedAt && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setHistoryModalMsg(m);
                            }}
                            className="underline decoration-dotted hover:opacity-100"
                            title="View edit history"
                          >
                            Edited
                          </button>
                        )}
                        <span>{formatTimestampTime(m.createdAt) || '...'}</span>
                        {isOwn &&
                          (m.pendingStatus ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin opacity-90" />
                          ) : m.deliveryStatus === 'read' ? (
                            <CheckCheck className="w-3.5 h-3.5 text-[#BAE6FD]" />
                          ) : m.deliveryStatus === 'delivered' ? (
                            <CheckCheck className="w-3.5 h-3.5 opacity-80" />
                          ) : (
                            <Check className="w-3.5 h-3.5 opacity-80" />
                          ))}
                      </div>
                    </div>
                  )}

                  {!m.deletedForAll && (
                    <button
                      type="button"
                      onClick={() => openHoldOverlay(m)}
                      aria-label="Message actions"
                      className={`absolute top-1.5 ${
                        isOwn ? '-left-8' : '-right-8'
                      } opacity-0 group-hover:opacity-100 focus:opacity-100 w-7 h-7 rounded-full bg-white dark:bg-[#102A43] border border-slate-200 dark:border-slate-700 text-slate-500 flex items-center justify-center transition-opacity`}
                    >
                      <Smile className="w-3.5 h-3.5" />
                    </button>
                  )}

                  {reactionList.length > 0 && (
                    <div className="flex flex-wrap gap-1 mt-1">
                      {Array.from(new Set(reactionList.map(([, e]) => e))).map((em) => {
                        const count = reactionList.filter(([, e]) => e === em).length;
                        const reactedByMe = m.reactions?.[currentUser.uid] === em;
                        return (
                          <button
                            key={em}
                            type="button"
                            onClick={() => void handleToggleReaction(m, em)}
                            title={reactedByMe ? 'Tap to remove your reaction' : 'Tap to react'}
                            className={`px-1.5 py-0.5 rounded-full border text-xs flex items-center gap-1 transition-colors ${
                              reactedByMe
                                ? 'bg-[#EAF7FC] dark:bg-[#16324F] border-[#0284C7] dark:border-[#87CEEB] text-[#0284C7] dark:text-[#87CEEB] font-semibold'
                                : 'bg-white dark:bg-[#102A43] border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                            }`}
                          >
                            <span>{em}</span>
                            {count > 1 && <span className="text-[10px] font-mono-tabular">{count}</span>}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
              </React.Fragment>
            );
          })}
              </>
            );
          })()}
          {typingList.length > 0 && (
            <div className="flex items-start py-1">
              <div className="px-3.5 py-2 rounded-2xl rounded-bl-sm bg-white dark:bg-[#1F2C34] border border-slate-200/70 dark:border-slate-800 shadow-2xs flex items-center gap-2 text-xs text-slate-500 dark:text-slate-300">
                <span className="flex items-center gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#0284C7] dark:bg-[#38BDF8] animate-bounce" />
                  <span className="w-1.5 h-1.5 rounded-full bg-[#0284C7] dark:bg-[#38BDF8] animate-bounce [animation-delay:120ms]" />
                  <span className="w-1.5 h-1.5 rounded-full bg-[#0284C7] dark:bg-[#38BDF8] animate-bounce [animation-delay:240ms]" />
                </span>
                <span className="font-medium">
                  {typingList.length === 1
                    ? `${typingList[0]} is typing...`
                    : `${typingList.slice(0, 2).join(', ')} typing...`}
                </span>
              </div>
            </div>
          )}

          <div ref={messagesEndRef} />

          {showScrollDown && (
            <button
              type="button"
              onClick={() => {
                setFloatingUnreadCount(0);
                messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
              }}
              aria-label="Scroll to latest messages"
              className="sticky bottom-3 left-full w-10 h-10 rounded-full bg-white dark:bg-[#1C2A33] border border-slate-200/80 dark:border-slate-700 text-[#102A43] dark:text-white shadow-md flex items-center justify-center ml-auto hover:scale-105 transition-transform relative"
            >
              <ChevronDown className="w-4 h-4" />
              {floatingUnreadCount > 0 && (
                <span className="absolute -top-1.5 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-[#0284C7] dark:bg-[#87CEEB] text-white dark:text-[#102A43] text-[10px] font-bold flex items-center justify-center font-mono-tabular">
                  {floatingUnreadCount}
                </span>
              )}
            </button>
          )}
        </div>

        {bgUploadSummary.count > 0 && (
          <div className="px-4 py-2 bg-[#EAF7FC] dark:bg-[#16324F] border-t border-[#87CEEB]/40 text-xs flex items-center gap-3">
            <Loader2 className="w-3.5 h-3.5 animate-spin text-[#0284C7] dark:text-[#87CEEB]" />
            <span className="font-semibold text-[#102A43] dark:text-[#87CEEB]">
              Uploading {bgUploadSummary.count} media item{bgUploadSummary.count > 1 ? 's' : ''} in background...
            </span>
            <div className="flex-1 h-1.5 bg-white dark:bg-[#0B1929] rounded-full overflow-hidden">
              <div className="h-full bg-[#0284C7] dark:bg-[#87CEEB] transition-all" style={{ width: `${bgUploadSummary.avgProgress ?? 0}%` }} />
            </div>
            <span className="font-mono-tabular">{bgUploadSummary.avgProgress ?? 0}%</span>
          </div>
        )}

        {showStickerPicker && (
          <StickerPicker
            currentUser={currentUser}
            stickers={stickers}
            initialPackName={stickerPickerInitialPack}
            onSelectSticker={(stk) => {
              setStickerPickerInitialPack(null);
              void handleSendSticker(stk);
            }}
            onSelectEmoji={(em) => setTextInput((t) => t + em)}
            onOpenCreator={() => {
              setShowStickerPicker(false);
              setStickerPickerInitialPack(null);
              setEditingStickerDraft(null);
              setShowStickerCreator(true);
            }}
            onDeleteSticker={(id) =>
              void deleteStickerApi(id)
                .then(() => setStickers((prev) => prev.filter((s) => s.id !== id)))
                .catch((err) => setErrorBanner(err instanceof Error ? err.message : 'Unable to delete sticker.'))
            }
            onClose={() => {
              setShowStickerPicker(false);
              setStickerPickerInitialPack(null);
            }}
          />
        )}

        {/* Composer Bar & Smart Quick Replies matching IMG_7032 */}
        <footer className="w-full max-w-full min-w-0 overflow-hidden bg-white/95 dark:bg-[#0B141A]/95 border-t border-slate-200 dark:border-slate-800/80 px-2 sm:px-3 py-2 sm:py-2.5 space-y-2 shrink-0 relative">
          {(() => {
            const lastMsg = visibleMessages[visibleMessages.length - 1];
            const lastText = lastMsg ? getDisplayText(lastMsg) : '';
            const chips =
              canPost && !isBlocked && !replyingTo && !editingMsg && lastMsg && dismissedSmartMsgId !== lastMsg.id
                ? buildSmartQuickReplies(lastMsg, lastText, currentUser.uid)
                : [];
            if (chips.length === 0) return null;
            return (
              <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                {chips.map((chip) => (
                  <button
                    key={chip}
                    type="button"
                    onClick={() => {
                      setTextInput(chip);
                      setDismissedSmartMsgId(lastMsg.id);
                      setTimeout(() => composerInputRef.current?.focus(), 20);
                    }}
                    className="px-3 py-1 rounded-full bg-[#EAF7FC] dark:bg-[#1F2C34] text-xs font-medium text-[#0284C7] dark:text-[#87CEEB] border border-[#87CEEB]/40 dark:border-slate-700 whitespace-nowrap hover:opacity-90"
                  >
                    {chip}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setDismissedSmartMsgId(lastMsg.id)}
                  aria-label="Dismiss quick replies"
                  className="p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })()}

          {(replyingTo || editingMsg) && (
            <div className="flex items-center justify-between gap-3 px-3 py-2 rounded-xl bg-[#EAF7FC] dark:bg-[#162129] text-xs">
              <div className="min-w-0">
                <span className="font-semibold text-[#0284C7] dark:text-[#87CEEB]">
                  {editingMsg ? 'Editing message: ' : `Replying to ${replyingTo?.senderName || 'message'}: `}
                </span>
                <span className="text-slate-600 dark:text-slate-300 truncate">
                  {editingMsg ? getDisplayText(editingMsg) : getDisplayText(replyingTo!)}
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setReplyingTo(null);
                  setEditingMsg(null);
                  setTextInput('');
                }}
              >
                <X className="w-4 h-4 text-slate-500" />
              </button>
            </div>
          )}

          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept="image/*,video/*"
            onChange={(e) => void handleFileSelection(e.target.files, false)}
            className="hidden"
          />
          <input
            ref={docInputRef}
            type="file"
            multiple
            accept=".pdf,.doc,.docx,.txt,.csv,.zip"
            onChange={(e) => void handleFileSelection(e.target.files, true)}
            className="hidden"
          />

          {!canPost ? (
            <div className="py-2.5 text-center text-xs text-slate-500 dark:text-slate-400">
              {isOfficialChat
                ? `Only ${siteConfig?.officialDisplayName || siteConfig?.appName || 'MEET YOU'} can send messages`
                : isMutedInGroup
                  ? 'You have been muted in this group by an administrator.'
                  : 'Only administrators can send announcements here.'}
            </div>
          ) : showVoiceRecorder ? (
            <VoiceRecorder
              initialStreamPromise={pendingMicStreamRef.current}
              onCancel={() => {
                pendingMicStreamRef.current = null;
                setShowVoiceRecorder(false);
              }}
              onSendVoiceNote={async (res) => {
                pendingMicStreamRef.current = null;
                setShowVoiceRecorder(false);
                const sent = await sendMessageApi(convId, {
                  type: 'audio',
                  mediaUrl: res.mediaUrl,
                  mediaName: res.mediaName,
                  mediaMime: res.mediaMime,
                  mediaSize: res.mediaSize,
                  durationSec: res.durationSec,
                  silent: sendSilently || undefined,
                });
                setRawMessages((prev) => (prev.some((m) => m.id === sent.id) ? prev : [...prev, sent]));
                onDataChanged?.();
              }}
            />
          ) : (
            <div className="space-y-1.5 relative">
              {/* Group @mention Autocomplete Popup */}
              {mentionMatches.length > 0 && (
                <div className="bg-white dark:bg-[#1C2A33] border border-slate-200 dark:border-slate-700 rounded-2xl shadow-lg p-1.5 max-h-44 overflow-y-auto space-y-0.5">
                  {mentionMatches.map((mem) => (
                    <button
                      key={mem.uid}
                      type="button"
                      onClick={() => {
                        const updated = textInput.replace(/(?:^|\s)@([a-zA-Z0-9_ ]{0,24})$/, (full) => {
                          const lead = full.startsWith(' ') ? ' ' : '';
                          return `${lead}@${mem.displayName || mem.uid} `;
                        });
                        setTextInput(updated);
                        setTimeout(() => composerInputRef.current?.focus(), 10);
                      }}
                      className="w-full px-3 py-1.5 rounded-xl hover:bg-[#EAF7FC] dark:hover:bg-[#16324F] flex items-center gap-2 text-left"
                    >
                      <Avatar src={mem.photoURL} name={mem.displayName || 'Member'} size="sm" />
                      <span className="text-xs font-semibold text-[#102A43] dark:text-white truncate">
                        {mem.displayName || mem.uid}
                      </span>
                    </button>
                  ))}
                </div>
              )}

              <form onSubmit={handleSendText} className="w-full min-w-0 flex items-center gap-1 sm:gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowStickerPicker(false);
                    setShowAttachMenu((v) => !v);
                  }}
                  aria-label="Attachments"
                  className={`w-9 h-9 sm:w-10 sm:h-10 rounded-full flex items-center justify-center shrink-0 transition-colors ${
                    showAttachMenu
                      ? 'bg-[#0284C7] text-white dark:bg-[#87CEEB] dark:text-[#102A43]'
                      : 'hover:bg-[#F4F6F8] dark:hover:bg-[#1F2C34] text-[#102A43] dark:text-slate-200'
                  }`}
                >
                  {showAttachMenu ? <X className="w-5 h-5" /> : <Plus className="w-5 h-5 sm:w-6 sm:h-6" />}
                </button>

                <div className="flex-1 min-w-0 overflow-hidden flex items-center gap-1 rounded-full bg-[#F4F6F8] dark:bg-[#1F2C34] border border-transparent focus-within:border-[#87CEEB] pl-3 sm:pl-4 pr-1 sm:pr-1.5 py-1">
                  <input
                    ref={composerInputRef}
                    type="text"
                    size={1}
                    value={textInput}
                    onChange={(e) => {
                      const nextVal = e.target.value;
                      setTextInput(nextVal);
                      if (!editingMsg) {
                        try {
                          const key = getDraftStorageKey(currentUser.uid, convId);
                          if (nextVal.trim()) localStorage.setItem(key, nextVal);
                          else localStorage.removeItem(key);
                          window.dispatchEvent(new CustomEvent('meetyou:draft-changed', { detail: { convId } }));
                        } catch {
                          // ignore
                        }
                      }
                      notifyTyping(true);
                      if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
                      typingTimerRef.current = window.setTimeout(() => notifyTyping(false), 1800);
                    }}
                    placeholder="Message"
                    className="flex-1 w-full min-w-0 py-1.5 bg-transparent text-sm text-[#102A43] dark:text-white focus:outline-none"
                  />
                  {canShareStickersInConv && (
                    <button
                      type="button"
                      onClick={() => {
                        setShowAttachMenu(false);
                        setShowStickerPicker((v) => !v);
                      }}
                      aria-label="Stickers and Emoji"
                      style={{ touchAction: 'manipulation' }}
                      className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 transition-colors ${
                        showStickerPicker
                          ? 'bg-[#0284C7] text-white'
                          : 'text-slate-500 dark:text-slate-300 hover:bg-black/5 dark:hover:bg-white/10'
                      }`}
                    >
                      <StickerIcon className="w-5 h-5" />
                    </button>
                  )}
                </div>

                {textInput.trim() && (
                  <button
                    type="button"
                    onClick={() => setSendSilently((v) => !v)}
                    title={sendSilently ? 'Silent send active (tap to turn off)' : 'Send silently without notification chime'}
                    style={{ touchAction: 'manipulation' }}
                    className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 transition-colors ${
                      sendSilently
                        ? 'bg-[#EAF7FC] dark:bg-[#16324F] text-[#0284C7] dark:text-[#87CEEB]'
                        : 'hover:bg-[#F4F6F8] dark:hover:bg-[#1F2C34] text-slate-400 dark:text-slate-400'
                    }`}
                  >
                    <VolumeX className="w-4 h-4" />
                  </button>
                )}

                {canShareMediaInConv && !textInput.trim() && (
                  <button
                    type="button"
                    onClick={() => openCameraModal()}
                    aria-label="Camera"
                    style={{ touchAction: 'manipulation' }}
                    className="w-10 h-10 rounded-full hover:bg-[#F4F6F8] dark:hover:bg-[#1F2C34] text-[#102A43] dark:text-slate-200 flex items-center justify-center shrink-0"
                  >
                    <Camera className="w-5 h-5" />
                  </button>
                )}

                {textInput.trim() ? (
                  <button
                    type="submit"
                    aria-label="Send message"
                    style={{ touchAction: 'manipulation' }}
                    className="w-10 h-10 rounded-full bg-[#0284C7] dark:bg-[#87CEEB] text-white dark:text-[#102A43] flex items-center justify-center shrink-0 hover:opacity-95 transition-opacity"
                  >
                    <Send className="w-4.5 h-4.5" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      if (navigator.mediaDevices?.getUserMedia) {
                        pendingMicStreamRef.current = navigator.mediaDevices
                          .getUserMedia({
                            audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
                          })
                          .catch(() => navigator.mediaDevices.getUserMedia({ audio: true }));
                      } else {
                        pendingMicStreamRef.current = null;
                      }
                      setShowVoiceRecorder(true);
                    }}
                    aria-label="Record voice note"
                    style={{ touchAction: 'manipulation' }}
                    className="w-10 h-10 rounded-full bg-[#0284C7] dark:bg-[#87CEEB] text-white dark:text-[#102A43] flex items-center justify-center shrink-0 hover:opacity-90"
                  >
                    <Mic className="w-5 h-5" />
                  </button>
                )}
              </form>
            </div>
          )}

          {/* Attachment Tray */}
          {showAttachMenu && (
            <div className="pt-3 pb-2 border-t border-slate-200/70 dark:border-slate-800 bg-[#F8FAFC] dark:bg-[#0B141A] rounded-2xl px-2 space-y-3">
              <div className="grid grid-cols-4 gap-y-4 gap-x-2 max-w-md mx-auto">
                <button
                  type="button"
                  disabled={!canShareMediaInConv}
                  onClick={() => {
                    setShowAttachMenu(false);
                    fileInputRef.current?.click();
                  }}
                  className="flex flex-col items-center gap-1.5 disabled:opacity-40"
                >
                  <span className="w-13 h-13 rounded-full bg-slate-200/80 dark:bg-[#1F2C34] flex items-center justify-center">
                    <ImageIcon className="w-5.5 h-5.5 text-[#3B82F6] dark:text-[#60A5FA]" />
                  </span>
                  <span className="text-[11px] font-medium text-[#102A43] dark:text-slate-300">Photos</span>
                </button>

                <button
                  type="button"
                  disabled={!canShareMediaInConv}
                  onClick={() => void openCameraModal()}
                  className="flex flex-col items-center gap-1.5 disabled:opacity-40"
                >
                  <span className="w-13 h-13 rounded-full bg-slate-200/80 dark:bg-[#1F2C34] flex items-center justify-center">
                    <Camera className="w-5.5 h-5.5 text-[#102A43] dark:text-white" />
                  </span>
                  <span className="text-[11px] font-medium text-[#102A43] dark:text-slate-300">Camera</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setShowAttachMenu(false);
                    setScheduleText(textInput);
                    const soon = new Date(Date.now() + 10 * 60 * 1000);
                    setScheduleAtStr(new Date(soon.getTime() - soon.getTimezoneOffset() * 60000).toISOString().slice(0, 16));
                    setShowScheduleModal(true);
                  }}
                  className="flex flex-col items-center gap-1.5"
                >
                  <span className="w-13 h-13 rounded-full bg-slate-200/80 dark:bg-[#1F2C34] flex items-center justify-center">
                    <Clock className="w-5.5 h-5.5 text-[#0284C7] dark:text-[#87CEEB]" />
                  </span>
                  <span className="text-[11px] font-medium text-[#102A43] dark:text-slate-300">Schedule</span>
                </button>

                <button
                  type="button"
                  onClick={handleShareLocation}
                  className="flex flex-col items-center gap-1.5"
                >
                  <span className="w-13 h-13 rounded-full bg-slate-200/80 dark:bg-[#1F2C34] flex items-center justify-center">
                    <MapPin className="w-5.5 h-5.5 text-emerald-500 dark:text-emerald-400" />
                  </span>
                  <span className="text-[11px] font-medium text-[#102A43] dark:text-slate-300">Location</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setShowAttachMenu(false);
                    setShowContactShare(true);
                  }}
                  className="flex flex-col items-center gap-1.5"
                >
                  <span className="w-13 h-13 rounded-full bg-slate-200/80 dark:bg-[#1F2C34] flex items-center justify-center">
                    <UserCheck className="w-5.5 h-5.5 text-[#102A43] dark:text-slate-100" />
                  </span>
                  <span className="text-[11px] font-medium text-[#102A43] dark:text-slate-300">Contact</span>
                </button>

                <button
                  type="button"
                  disabled={!canShareMediaInConv}
                  onClick={() => {
                    setShowAttachMenu(false);
                    docInputRef.current?.click();
                  }}
                  className="flex flex-col items-center gap-1.5 disabled:opacity-40"
                >
                  <span className="w-13 h-13 rounded-full bg-slate-200/80 dark:bg-[#1F2C34] flex items-center justify-center">
                    <FileText className="w-5.5 h-5.5 text-[#0EA5E9] dark:text-[#38BDF8]" />
                  </span>
                  <span className="text-[11px] font-medium text-[#102A43] dark:text-slate-300">Document</span>
                </button>

                <button
                  type="button"
                  disabled={!canSharePollsInConv}
                  onClick={() => {
                    setShowAttachMenu(false);
                    setShowPollModal(true);
                  }}
                  className="flex flex-col items-center gap-1.5 disabled:opacity-40"
                >
                  <span className="w-13 h-13 rounded-full bg-slate-200/80 dark:bg-[#1F2C34] flex items-center justify-center">
                    <BarChart3 className="w-5.5 h-5.5 text-amber-500 dark:text-amber-400" />
                  </span>
                  <span className="text-[11px] font-medium text-[#102A43] dark:text-slate-300">Poll</span>
                </button>

                <button
                  type="button"
                  disabled={!canShareStickersInConv}
                  onClick={() => {
                    setShowAttachMenu(false);
                    setShowStickerPicker(true);
                  }}
                  className="flex flex-col items-center gap-1.5 disabled:opacity-40"
                >
                  <span className="w-13 h-13 rounded-full bg-slate-200/80 dark:bg-[#1F2C34] flex items-center justify-center">
                    <StickerIcon className="w-5.5 h-5.5 text-[#0284C7] dark:text-[#87CEEB]" />
                  </span>
                  <span className="text-[11px] font-medium text-[#102A43] dark:text-slate-300">Stickers</span>
                </button>
              </div>
            </div>
          )}
        </footer>
      </div>

      {/* Contact Info / Group Info Panel matching IMG_6999 */}
      {showInfoDrawer && (
        <aside className="w-full lg:w-[360px] bg-[#F4F6F8] dark:bg-[#0B141A] border-l border-slate-200 dark:border-slate-800 flex flex-col overflow-y-auto shrink-0 fixed inset-0 lg:static z-30">
          {infoSubView === 'main' ? (
            <>
              <div className="h-14 px-3 sm:px-4 flex items-center justify-between shrink-0 bg-[#F4F6F8] dark:bg-[#0B141A] sticky top-0 z-10">
                <button
                  type="button"
                  onClick={() => setShowInfoDrawer(false)}
                  aria-label="Back to chat"
                  className="w-9 h-9 rounded-full hover:bg-white dark:hover:bg-[#1C2A33] flex items-center justify-center text-[#102A43] dark:text-white"
                >
                  <ChevronLeft className="w-5 h-5" />
                </button>
                <span className="font-display font-bold text-sm text-[#102A43] dark:text-white">
                  {isDirect && !isOfficialChat ? 'Contact info' : 'Chat info'}
                </span>
                {isDirect && !isOfficialChat && peerProfile ? (
                  <button
                    type="button"
                    onClick={() => {
                      if (onOpenEditContactPage) {
                        setShowInfoDrawer(false);
                        onOpenEditContactPage(peerProfile, convId);
                      } else {
                        setEditingNickname((v) => !v);
                      }
                    }}
                    className="text-xs font-semibold text-[#0284C7] dark:text-[#87CEEB] px-2 py-1"
                  >
                    {onOpenEditContactPage ? 'Edit' : editingNickname ? 'Done' : 'Edit'}
                  </button>
                ) : (
                  <div className="w-9" />
                )}
              </div>

              <div className="px-4 pb-8 space-y-4">
                {/* Centered Avatar, Name & 10-Digit Number */}
                <div className="flex flex-col items-center text-center space-y-1.5 pt-2">
                  <div className="relative">
                    <button
                      type="button"
                      onClick={() =>
                        setProfilePhotoTarget({
                          src: headerPhoto,
                          name: headerTitle,
                          subtitle: isOfficialChat
                            ? siteConfig?.officialSubtitle || `Official ${siteConfig?.appName || 'MEET YOU'} account`
                            : undefined,
                          privateNumber: isDirect && !isOfficialChat ? peerProfile?.privateNumber : undefined,
                          verified: isPeerVerified || isOfficialChat,
                        })
                      }
                      aria-label={`View ${headerTitle} photo in full screen`}
                      className="rounded-full focus:outline-none focus:ring-2 focus:ring-[#87CEEB] cursor-zoom-in block"
                    >
                      <Avatar src={headerPhoto} name={headerTitle} size="xl" />
                    </button>
                    {!isDirect && (!conversation?.onlyAdminsEditInfo || isGroupAdmin) && (
                      <>
                        <input
                          ref={groupPhotoInputRef}
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            e.target.value = '';
                            if (!file) return;
                            setGroupPhotoUploading(true);
                            void uploadMediaFile(file, file.name)
                              .then((up) => updateConversationApi(convId, { photoURL: up.mediaUrl }))
                              .then((updated) => {
                                setConversation(updated);
                                onDataChanged?.();
                              })
                              .catch((err) =>
                                setErrorBanner(err instanceof Error ? err.message : 'Unable to update group photo.'),
                              )
                              .finally(() => setGroupPhotoUploading(false));
                          }}
                        />
                        <button
                          type="button"
                          disabled={groupPhotoUploading}
                          onClick={() => groupPhotoInputRef.current?.click()}
                          title="Change group photo"
                          className="absolute -bottom-1 -right-1 w-8 h-8 rounded-full bg-[#0284C7] text-white border-2 border-white dark:border-[#0B141A] flex items-center justify-center shadow-sm hover:opacity-90 disabled:opacity-50"
                        >
                          <Camera className="w-3.5 h-3.5" />
                        </button>
                      </>
                    )}
                  </div>
                  {editingNickname && isDirect ? (
                    <input
                      type="text"
                      value={convSettings.nickname}
                      onChange={(e) => updateConvSetting('nickname', e.target.value)}
                      placeholder={baseHeaderTitle}
                      className="mt-1 px-3 py-1.5 rounded-xl bg-white dark:bg-[#1C2A33] border border-[#87CEEB] text-sm font-bold text-center text-[#102A43] dark:text-white"
                    />
                  ) : (
                    <div className="font-display font-bold text-2xl text-[#102A43] dark:text-white pt-1 flex items-center justify-center gap-1.5">
                      <span>{headerTitle}</span>
                      <VerifiedBadge verified={isPeerVerified} size="md" />
                    </div>
                  )}
                  {isDirect && peerProfile && (
                    <>
                      <div className="text-sm font-mono-tabular text-slate-500 dark:text-slate-400">
                        {isOfficialChat
                          ? `Official ${siteConfig?.appName || 'MEET YOU'} account`
                          : formatPrivateNumber(peerProfile.privateNumber)}
                      </div>
                      {peerProfile.profileLinks && peerProfile.profileLinks.length > 0 && (
                        <div className="flex flex-wrap justify-center gap-1.5 pt-1">
                          {peerProfile.profileLinks.map((lnk) => (
                            <a
                              key={lnk}
                              href={/^https?:\/\//i.test(lnk) ? lnk : `https://${lnk}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white dark:bg-[#161F27] border border-slate-200 dark:border-slate-700 text-[11px] font-medium text-[#0284C7] dark:text-[#87CEEB] hover:underline"
                            >
                              <ExternalLink className="w-3 h-3" />
                              <span className="truncate max-w-[180px]">{lnk.replace(/^https?:\/\//i, '')}</span>
                            </a>
                          ))}
                        </div>
                      )}
                    </>
                  )}
                </div>

                {/* Official Chat centered Search tile OR normal 3 Rounded Tiles */}
                {isDirect && peerProfile && isOfficialChat ? (
                  <div className="space-y-3">
                    <div className="flex justify-center">
                      <button
                        type="button"
                        onClick={() => {
                          setShowInfoDrawer(false);
                          setShowSearch(true);
                          setTimeout(() => searchInputRef.current?.focus(), 40);
                        }}
                        className="w-28 py-3 rounded-2xl bg-white dark:bg-[#161F27] border border-slate-200 dark:border-slate-800 flex flex-col items-center justify-center gap-1 hover:border-[#87CEEB] transition-colors"
                      >
                        <Search className="w-5 h-5 text-[#0284C7] dark:text-[#87CEEB]" />
                        <span className="text-xs font-medium text-[#102A43] dark:text-white">Search</span>
                      </button>
                    </div>
                    <div className="bg-white dark:bg-[#161F27] border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-2.5 text-xs">
                      <div className="font-display font-bold text-sm text-[#102A43] dark:text-white">
                        {siteConfig?.officialWelcomeTitle || `Hi! Welcome to this official ${siteConfig?.appName || 'MEET YOU'} chat.`}
                      </div>
                      <p className="text-slate-600 dark:text-slate-300 leading-relaxed whitespace-pre-line">
                        {siteConfig?.officialWelcomeBody ||
                          `This is where you can get tips, see announcements, and hear about the newest features straight from us. Official chats from ${siteConfig?.appName || 'MEET YOU'} will always have a blue verified badge.`}
                      </p>
                      {siteConfig?.officialBannerLink && /^(https?:\/\/|\/)/i.test(siteConfig.officialBannerLink.trim()) && (
                        <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
                          <a
                            href={siteConfig.officialBannerLink.trim()}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-xs font-semibold text-[#0284C7] dark:text-[#87CEEB] hover:underline break-all"
                          >
                            {siteConfig.officialBannerLink.trim()}
                          </a>
                        </div>
                      )}
                    </div>
                  </div>
                ) : isDirect && peerProfile ? (
                  <div className={`grid ${isSelfChat ? 'grid-cols-1 max-w-[140px] mx-auto' : 'grid-cols-4'} gap-2`}>
                    {!isSelfChat && (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            onStartCall(
                              { uid: peerProfile.uid, name: headerTitle, photo: headerPhoto },
                              'voice',
                              convId,
                            )
                          }
                          className="py-3 rounded-2xl bg-white dark:bg-[#161F27] border border-slate-200 dark:border-slate-800 flex flex-col items-center justify-center gap-1 hover:border-[#87CEEB] transition-colors"
                        >
                          <Phone className="w-5 h-5 text-[#0284C7] dark:text-[#87CEEB]" />
                          <span className="text-xs font-medium text-[#102A43] dark:text-white">Voice</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            onStartCall(
                              { uid: peerProfile.uid, name: headerTitle, photo: headerPhoto },
                              'video',
                              convId,
                            )
                          }
                          className="py-3 rounded-2xl bg-white dark:bg-[#161F27] border border-slate-200 dark:border-slate-800 flex flex-col items-center justify-center gap-1 hover:border-[#87CEEB] transition-colors"
                        >
                          <Video className="w-5 h-5 text-[#0284C7] dark:text-[#87CEEB]" />
                          <span className="text-xs font-medium text-[#102A43] dark:text-white">Video</span>
                        </button>
                        <button
                          type="button"
                          disabled={savingContactState === 'saving'}
                          onClick={() => {
                            if (isPeerSavedContact) {
                              if (onOpenEditContactPage) {
                                setShowInfoDrawer(false);
                                onOpenEditContactPage(peerProfile, convId);
                              } else {
                                setCopiedNotice('Already saved in Contacts');
                                setTimeout(() => setCopiedNotice(null), 1600);
                              }
                              return;
                            }
                            setSavingContactState('saving');
                            const parts = peerProfile.displayName.trim().split(/\s+/);
                            void addContactApi(peerProfile.uid, {
                              firstName: parts[0] || peerProfile.displayName,
                              lastName: parts.slice(1).join(' '),
                            })
                              .then(async () => {
                                setSavingContactState('saved');
                                await Promise.resolve(onDataChanged?.());
                                setCopiedNotice('Saved to Contacts');
                                setTimeout(() => setCopiedNotice(null), 1800);
                              })
                              .catch((err) => {
                                setSavingContactState('idle');
                                setErrorBanner(err instanceof Error ? err.message : 'Unable to save contact.');
                              });
                          }}
                          className="py-3 rounded-2xl bg-white dark:bg-[#161F27] border border-slate-200 dark:border-slate-800 flex flex-col items-center justify-center gap-1 hover:border-[#87CEEB] transition-colors disabled:opacity-60"
                        >
                          {savingContactState === 'saving' ? (
                            <Loader2 className="w-5 h-5 text-[#0284C7] dark:text-[#87CEEB] animate-spin" />
                          ) : isPeerSavedContact ? (
                            <UserCheck className="w-5 h-5 text-emerald-500" />
                          ) : (
                            <UserPlus className="w-5 h-5 text-[#0284C7] dark:text-[#87CEEB]" />
                          )}
                          <span className="text-xs font-medium text-[#102A43] dark:text-white">
                            {isPeerSavedContact ? 'Saved' : 'Save'}
                          </span>
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setShowInfoDrawer(false);
                        setShowSearch(true);
                        setTimeout(() => searchInputRef.current?.focus(), 40);
                      }}
                      className="py-3 rounded-2xl bg-white dark:bg-[#161F27] border border-slate-200 dark:border-slate-800 flex flex-col items-center justify-center gap-1 hover:border-[#87CEEB] transition-colors"
                    >
                      <Search className="w-5 h-5 text-[#0284C7] dark:text-[#87CEEB]" />
                      <span className="text-xs font-medium text-[#102A43] dark:text-white">Search</span>
                    </button>
                  </div>
                ) : null}

                {/* Bio Section Card */}
                {isDirect &&
                  !isOfficialChat &&
                  peerProfile &&
                  peerProfile.privacy?.about !== 'nobody' &&
                  (peerProfile.privacy?.about !== 'contacts' ||
                    contacts.some((c) => c.contactUid === peerProfile.uid)) &&
                  Boolean(peerProfile.bio?.trim()) && (
                    <div className="bg-white dark:bg-[#161F27] border border-slate-200 dark:border-slate-800 rounded-2xl px-4 py-3.5 space-y-1.5">
                      <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-400">
                        Bio
                      </div>
                      <p className="text-sm text-[#102A43] dark:text-white leading-relaxed break-words">
                        {peerProfile.bio?.trim()}
                      </p>
                    </div>
                  )}

                {/* Grouped Card 1: Media, Free up storage */}
                <div className="bg-white dark:bg-[#161F27] border border-slate-200 dark:border-slate-800 rounded-2xl divide-y divide-slate-100 dark:divide-slate-800 overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setInfoSubView('media')}
                    className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-slate-50 dark:hover:bg-[#1C2A33]"
                  >
                    <div className="flex items-center gap-3 text-[#102A43] dark:text-white">
                      <ImageIcon className="w-4.5 h-4.5 text-slate-500 dark:text-slate-300" />
                      <span className="text-sm font-medium">Media, links and docs</span>
                    </div>
                    <div className="flex items-center gap-1.5 text-xs text-slate-400 font-mono-tabular">
                      <span>{mediaItems.length + docItems.length + linkItems.length}</span>
                      <ChevronRight className="w-4 h-4" />
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      if (onOpenStorageSheet) {
                        setShowInfoDrawer(false);
                        onOpenStorageSheet();
                      } else {
                        setCopiedNotice(`Chat uses ${totalChatMediaMb} MB`);
                        setTimeout(() => setCopiedNotice(null), 1800);
                      }
                    }}
                    className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-slate-50 dark:hover:bg-[#1C2A33]"
                  >
                    <div className="flex items-center gap-3 text-[#102A43] dark:text-white">
                      <Database className="w-4.5 h-4.5 text-slate-500 dark:text-slate-300" />
                      <span className="text-sm font-medium">Free up storage</span>
                    </div>
                    <div className="flex items-center gap-1.5 text-xs text-slate-400 font-mono-tabular">
                      <span>{totalChatMediaMb} MB</span>
                      <ChevronRight className="w-4 h-4" />
                    </div>
                  </button>
                </div>

                {/* Grouped Card 2: Notifications, Chat theme, Save to Photos */}
                <div className="bg-white dark:bg-[#161F27] border border-slate-200 dark:border-slate-800 rounded-2xl divide-y divide-slate-100 dark:divide-slate-800 overflow-hidden">
                  <button
                    type="button"
                    onClick={() =>
                      void updateChatPrefsApi(convId, { muted: !chatMuted })
                        .then(() => {
                          onDataChanged?.();
                          setCopiedNotice(!chatMuted ? 'Notifications muted' : 'Notifications enabled');
                          setTimeout(() => setCopiedNotice(null), 1500);
                        })
                        .catch((err) =>
                          setErrorBanner(err instanceof Error ? err.message : 'Unable to update notification settings.'),
                        )
                    }
                    className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-slate-50 dark:hover:bg-[#1C2A33]"
                  >
                    <div className="flex items-center gap-3 text-[#102A43] dark:text-white">
                      {chatMuted ? (
                        <BellOff className="w-4.5 h-4.5 text-slate-500 dark:text-slate-300" />
                      ) : (
                        <Bell className="w-4.5 h-4.5 text-slate-500 dark:text-slate-300" />
                      )}
                      <span className="text-sm font-medium">Notifications</span>
                    </div>
                    <div className="flex items-center gap-1.5 text-xs text-slate-400">
                      <span>{chatMuted ? 'Muted' : 'On'}</span>
                      <ChevronRight className="w-4 h-4" />
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      if (onOpenAppearanceSheet) {
                        setShowInfoDrawer(false);
                        onOpenAppearanceSheet();
                      } else {
                        const order: LocalConvSettings['theme'][] = ['default', 'sky', 'midnight', 'slate'];
                        const next = order[(order.indexOf(convSettings.theme) + 1) % order.length];
                        updateConvSetting('theme', next);
                      }
                    }}
                    className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-slate-50 dark:hover:bg-[#1C2A33]"
                  >
                    <div className="flex items-center gap-3 text-[#102A43] dark:text-white">
                      <Palette className="w-4.5 h-4.5 text-slate-500 dark:text-slate-300" />
                      <span className="text-sm font-medium">Chat appearance &amp; theme</span>
                    </div>
                    <div className="flex items-center gap-1.5 text-xs text-slate-400 capitalize">
                      <span>{convSettings.theme === 'default' ? appearance.wallpaperPreset : convSettings.theme}</span>
                      <ChevronRight className="w-4 h-4" />
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      const order: LocalConvSettings['saveToPhotos'][] = ['Default', 'Always', 'Never'];
                      const next = order[(order.indexOf(convSettings.saveToPhotos) + 1) % order.length];
                      updateConvSetting('saveToPhotos', next);
                    }}
                    className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-slate-50 dark:hover:bg-[#1C2A33]"
                  >
                    <div className="flex items-center gap-3 text-[#102A43] dark:text-white">
                      <Download className="w-4.5 h-4.5 text-slate-500 dark:text-slate-300" />
                      <span className="text-sm font-medium">Save to Photos</span>
                    </div>
                    <div className="flex items-center gap-1.5 text-xs text-slate-400">
                      <span>{convSettings.saveToPhotos}</span>
                      <ChevronRight className="w-4 h-4" />
                    </div>
                  </button>
                </div>

                {/* Grouped Card 3: Scheduled messages, Disappearing messages, Lock chat, Encryption */}
                <div className="bg-white dark:bg-[#161F27] border border-slate-200 dark:border-slate-800 rounded-2xl divide-y divide-slate-100 dark:divide-slate-800 overflow-hidden">
                  <button
                    type="button"
                    onClick={() => {
                      setShowInfoDrawer(false);
                      setScheduleText(textInput);
                      const soon = new Date(Date.now() + 10 * 60 * 1000);
                      setScheduleAtStr(new Date(soon.getTime() - soon.getTimezoneOffset() * 60000).toISOString().slice(0, 16));
                      setShowScheduleModal(true);
                    }}
                    className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-slate-50 dark:hover:bg-[#1C2A33]"
                  >
                    <div className="flex items-center gap-3 text-[#102A43] dark:text-white">
                      <Clock className="w-4.5 h-4.5 text-slate-500 dark:text-slate-300" />
                      <span className="text-sm font-medium">Scheduled messages</span>
                    </div>
                    <div className="flex items-center gap-1.5 text-xs text-slate-400 font-mono-tabular">
                      {scheduledList.length > 0 && (
                        <span className="px-1.5 py-0.5 rounded-full bg-[#EAF7FC] dark:bg-[#16324F] text-[#0284C7] dark:text-[#87CEEB] text-[10px]">
                          {scheduledList.length}
                        </span>
                      )}
                      <ChevronRight className="w-4 h-4" />
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      if (onOpenDisappearingPage) {
                        setShowInfoDrawer(false);
                        onOpenDisappearingPage(convId, disappearingSec, headerTitle);
                      } else {
                        const order = [0, 86400, 604800, 7776000];
                        const next = order[(order.indexOf(disappearingSec) + 1) % order.length];
                        void handleSetDisappearingSec(next);
                      }
                    }}
                    className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-slate-50 dark:hover:bg-[#1C2A33]"
                  >
                    <div className="flex items-center gap-3 text-[#102A43] dark:text-white">
                      <Timer className="w-4.5 h-4.5 text-slate-500 dark:text-slate-300" />
                      <span className="text-sm font-medium">Disappearing messages</span>
                    </div>
                    <div className="flex items-center gap-1.5 text-xs text-slate-400">
                      <span>{disappearingLabel}</span>
                      <ChevronRight className="w-4 h-4" />
                    </div>
                  </button>

                  <div className="w-full px-4 py-3.5 flex items-center justify-between gap-3">
                    <div className="flex items-start gap-3">
                      <Lock className="w-4.5 h-4.5 text-slate-500 dark:text-slate-300 mt-0.5 shrink-0" />
                      <div>
                        <div className="text-sm font-medium text-[#102A43] dark:text-white">Lock chat</div>
                        <div className="text-[11px] text-slate-400">
                          Lock and protect this chat with your PIN.
                        </div>
                      </div>
                    </div>
                    {(() => {
                      const isLocked = Boolean(chatPointer?.locked ?? convSettings.locked);
                      return (
                        <button
                          type="button"
                          role="switch"
                          aria-checked={isLocked}
                          onClick={() => {
                            if (onToggleLockChat) {
                              void onToggleLockChat(convId, isLocked, headerTitle);
                              return;
                            }
                            const next = !isLocked;
                            updateConvSetting('locked', next);
                            void updateChatPrefsApi(convId, { locked: next })
                              .then(() => onDataChanged?.())
                              .catch((err) =>
                                setErrorBanner(err instanceof Error ? err.message : 'Unable to update chat lock.'),
                              );
                          }}
                          className={`w-11 h-6 rounded-full transition-colors p-0.5 shrink-0 ${
                            isLocked ? 'bg-[#0284C7] dark:bg-[#87CEEB]' : 'bg-slate-300 dark:bg-slate-700'
                          }`}
                        >
                          <span
                            className={`block w-5 h-5 rounded-full bg-white transition-transform ${
                              isLocked ? 'translate-x-5' : 'translate-x-0'
                            }`}
                          />
                        </button>
                      );
                    })()}
                  </div>
                </div>

                {/* Actions Card: Save Contact, Block, Report (hidden on Official chat) */}
                {isDirect && !isOfficialChat && !isSelfChat && peerProfile && (
                  <div className="bg-white dark:bg-[#161F27] border border-slate-200 dark:border-slate-800 rounded-2xl divide-y divide-slate-100 dark:divide-slate-800 overflow-hidden">
                    <button
                      type="button"
                      disabled={savingContactState === 'saving'}
                      onClick={() => {
                        if (isPeerSavedContact && onOpenEditContactPage) {
                          setShowInfoDrawer(false);
                          onOpenEditContactPage(peerProfile, convId);
                          return;
                        }
                        setSavingContactState('saving');
                        const parts = peerProfile.displayName.trim().split(/\s+/);
                        void addContactApi(peerProfile.uid, {
                          firstName: parts[0] || peerProfile.displayName,
                          lastName: parts.slice(1).join(' '),
                        })
                          .then(async () => {
                            setSavingContactState('saved');
                            await Promise.resolve(onDataChanged?.());
                            setCopiedNotice('Saved to Contacts');
                            setTimeout(() => setCopiedNotice(null), 1800);
                          })
                          .catch((err) => {
                            setSavingContactState('idle');
                            setErrorBanner(err instanceof Error ? err.message : 'Unable to save contact.');
                          });
                      }}
                      className={`w-full px-4 py-3.5 flex items-center justify-between gap-3 text-sm font-medium hover:bg-slate-50 dark:hover:bg-[#1C2A33] ${
                        isPeerSavedContact
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-[#0284C7] dark:text-[#87CEEB]'
                      }`}
                    >
                      <span className="flex items-center gap-3">
                        {savingContactState === 'saving' ? (
                          <Loader2 className="w-4.5 h-4.5 animate-spin" />
                        ) : isPeerSavedContact ? (
                          <UserCheck className="w-4.5 h-4.5" />
                        ) : (
                          <UserPlus className="w-4.5 h-4.5" />
                        )}
                        <span>
                          {savingContactState === 'saving'
                            ? 'Saving contact...'
                            : isPeerSavedContact
                              ? 'Saved in Contacts'
                              : 'Save to Contacts'}
                        </span>
                      </span>
                      {isPeerSavedContact && onOpenEditContactPage && (
                        <span className="text-xs font-semibold text-[#0284C7] dark:text-[#87CEEB]">Edit</span>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void (isBlocked
                          ? unblockUserApi(peerProfile.uid)
                          : blockUserApi(peerProfile.uid, peerProfile.displayName)
                        )
                          .then(() => onDataChanged?.())
                          .catch((err) =>
                            setErrorBanner(err instanceof Error ? err.message : 'Unable to update block status.'),
                          )
                      }
                      className="w-full px-4 py-3.5 flex items-center gap-3 text-sm font-medium text-amber-600 dark:text-amber-400 hover:bg-slate-50 dark:hover:bg-[#1C2A33]"
                    >
                      <Ban className="w-4.5 h-4.5" /> {isBlocked ? `Unblock ${headerTitle}` : `Block ${headerTitle}`}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void clearChatApi(convId)
                          .then(() => {
                            setRawMessages([]);
                            setShowInfoDrawer(false);
                            onDataChanged?.();
                          })
                          .catch((err) => setErrorBanner(err instanceof Error ? err.message : 'Unable to clear chat.'))
                      }
                      className="w-full px-4 py-3.5 flex items-center gap-3 text-sm font-medium text-red-600 dark:text-red-400 hover:bg-slate-50 dark:hover:bg-[#1C2A33]"
                    >
                      <Trash2 className="w-4.5 h-4.5" /> Clear Chat
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setReportTarget({
                          type: 'user',
                          id: peerProfile.uid,
                          label: peerProfile.displayName,
                        })
                      }
                      className="w-full px-4 py-3.5 flex items-center gap-3 text-sm font-medium text-red-600 dark:text-red-400 hover:bg-slate-50 dark:hover:bg-[#1C2A33]"
                    >
                      <Flag className="w-4.5 h-4.5" /> Report {headerTitle}
                    </button>
                  </div>
                )}

                {!isDirect && conversation && (
                  <>
                    {/* Group Title & Description Management */}
                    <div className="bg-white dark:bg-[#161F27] border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                          Group details
                        </span>
                        {(!conversation.onlyAdminsEditInfo || isGroupAdmin) && (
                          <button
                            type="button"
                            onClick={() => setEditingGroupMeta((v) => !v)}
                            className="text-xs font-semibold text-[#0284C7] dark:text-[#87CEEB]"
                          >
                            {editingGroupMeta ? 'Cancel' : 'Edit'}
                          </button>
                        )}
                      </div>
                      {editingGroupMeta ? (
                        <div className="space-y-2">
                          <input
                            type="text"
                            value={groupTitleDraft}
                            onChange={(e) => setGroupTitleDraft(e.target.value)}
                            maxLength={64}
                            placeholder="Group title"
                            className="w-full px-3 py-2 rounded-xl bg-[#F4F6F8] dark:bg-[#0B1929] border border-slate-200 dark:border-slate-700 text-xs text-[#102A43] dark:text-white"
                          />
                          <textarea
                            rows={2}
                            value={groupDescDraft}
                            onChange={(e) => setGroupDescDraft(e.target.value)}
                            maxLength={280}
                            placeholder="Group description"
                            className="w-full px-3 py-2 rounded-xl bg-[#F4F6F8] dark:bg-[#0B1929] border border-slate-200 dark:border-slate-700 text-xs text-[#102A43] dark:text-white resize-none"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              void updateConversationApi(convId, {
                                title: groupTitleDraft.trim(),
                                description: groupDescDraft.trim(),
                              })
                                .then((updated) => {
                                  setConversation(updated);
                                  setEditingGroupMeta(false);
                                  onDataChanged?.();
                                })
                                .catch((err) =>
                                  setErrorBanner(err instanceof Error ? err.message : 'Unable to save group details.'),
                                )
                            }
                            className="w-full py-2 rounded-xl bg-[#0284C7] text-white text-xs font-semibold"
                          >
                            Save Group Details
                          </button>
                        </div>
                      ) : (
                        <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                          {conversation.description || 'Add a group description or guidelines.'}
                        </p>
                      )}
                    </div>

                    {/* Group Invite Link */}
                    {conversation.inviteCode && (conversation.allowMemberInvites !== false || isGroupAdmin) && (
                      <div className="bg-white dark:bg-[#161F27] border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-2.5">
                        <div className="text-xs font-semibold text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                          <Link2 className="w-3.5 h-3.5 text-[#0284C7] dark:text-[#87CEEB]" /> Invite Link &amp; Code
                        </div>
                        <div className="px-3 py-2 rounded-xl bg-[#F4F6F8] dark:bg-[#0B1929] font-mono text-xs text-[#0284C7] dark:text-[#87CEEB] flex items-center justify-between gap-2">
                          <span className="truncate">{conversation.inviteCode}</span>
                          <button
                            type="button"
                            onClick={() => {
                              const url = `${window.location.origin}/?joinGroup=${conversation.inviteCode}`;
                              void safeCopyText(url);
                              setCopiedNotice('Group invite link copied');
                              setTimeout(() => setCopiedNotice(null), 1600);
                            }}
                            className="font-sans font-semibold text-xs shrink-0 hover:underline"
                          >
                            Copy link
                          </button>
                        </div>
                        {isGroupAdmin && (
                          <button
                            type="button"
                            onClick={() =>
                              void updateConversationApi(convId, { regenerateInvite: true })
                                .then((updated) => {
                                  setConversation(updated);
                                  setCopiedNotice('New invite code generated');
                                  setTimeout(() => setCopiedNotice(null), 1600);
                                })
                                .catch(() => {})
                            }
                            className="text-xs font-semibold text-slate-500 dark:text-slate-400 hover:text-[#0284C7] flex items-center gap-1"
                          >
                            <RefreshCw className="w-3 h-3" /> Reset invite link
                          </button>
                        )}
                      </div>
                    )}

                    {/* Pending Member Join Requests */}
                    {isGroupAdmin && pendingMembers.length > 0 && (
                      <div className="bg-white dark:bg-[#161F27] border border-amber-200 dark:border-amber-800/60 rounded-2xl p-4 space-y-2.5">
                        <div className="text-xs font-semibold text-amber-700 dark:text-amber-300 flex items-center justify-between">
                          <span>Pending Join Requests</span>
                          <span className="font-mono tabular-nums px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-900/40 text-[10px]">
                            {pendingMembers.length}
                          </span>
                        </div>
                        <div className="divide-y divide-slate-100 dark:divide-slate-800">
                          {pendingMembers.map((req) => (
                            <div key={req.uid} className="py-2 flex items-center justify-between gap-2 text-xs">
                              <div className="flex items-center gap-2 min-w-0">
                                <Avatar src={req.photoURL} name={req.displayName} size="sm" />
                                <div className="min-w-0">
                                  <div className="font-semibold text-[#102A43] dark:text-white truncate">
                                    {req.displayName}
                                  </div>
                                  {req.privateNumber && (
                                    <div className="text-[10.5px] font-mono tabular-nums text-slate-400">
                                      {formatPrivateNumber(req.privateNumber)}
                                    </div>
                                  )}
                                </div>
                              </div>
                              <div className="flex items-center gap-1 shrink-0">
                                <button
                                  type="button"
                                  onClick={() =>
                                    void updateConversationApi(convId, {
                                      pendingAction: 'approve',
                                      targetUid: req.uid,
                                    })
                                      .then(loadConversation)
                                      .catch(() => {})
                                  }
                                  className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-[10.5px] font-semibold"
                                >
                                  Approve
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    void updateConversationApi(convId, {
                                      pendingAction: 'reject',
                                      targetUid: req.uid,
                                    })
                                      .then(loadConversation)
                                      .catch(() => {})
                                  }
                                  className="px-2 py-1 rounded-lg bg-red-50 dark:bg-red-950/30 text-red-600 dark:text-red-400 text-[10.5px] font-semibold"
                                >
                                  Decline
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Group Settings & Governance (WhatsApp + Telegram Style) */}
                    {isGroupAdmin ? (
                      <div className="bg-white dark:bg-[#161F27] border border-slate-200 dark:border-slate-800 rounded-2xl divide-y divide-slate-100 dark:divide-slate-800 overflow-hidden">
                        <div className="px-4 py-2.5 bg-[#F8FAFC] dark:bg-[#111B21] flex items-center gap-1.5 text-xs font-bold text-[#102A43] dark:text-white">
                          <Settings className="w-3.5 h-3.5 text-[#0284C7] dark:text-[#87CEEB]" /> Group Settings &amp; Permissions
                        </div>
                        <label className="px-4 py-3 flex items-center justify-between gap-2 text-xs text-[#102A43] dark:text-white cursor-pointer">
                          <span>Only admins can send messages</span>
                          <input
                            type="checkbox"
                            checked={Boolean(conversation.onlyAdminsPost)}
                            onChange={(e) =>
                              void updateConversationApi(convId, { onlyAdminsPost: e.target.checked })
                                .then(setConversation)
                                .catch(() => {})
                            }
                            className="accent-[#0284C7] w-4 h-4"
                          />
                        </label>
                        <label className="px-4 py-3 flex items-center justify-between gap-2 text-xs text-[#102A43] dark:text-white cursor-pointer">
                          <span>Only admins can edit group info</span>
                          <input
                            type="checkbox"
                            checked={Boolean(conversation.onlyAdminsEditInfo)}
                            onChange={(e) =>
                              void updateConversationApi(convId, { onlyAdminsEditInfo: e.target.checked })
                                .then(setConversation)
                                .catch(() => {})
                            }
                            className="accent-[#0284C7] w-4 h-4"
                          />
                        </label>
                        <label className="px-4 py-3 flex items-center justify-between gap-2 text-xs text-[#102A43] dark:text-white cursor-pointer">
                          <span>Members can invite &amp; add others</span>
                          <input
                            type="checkbox"
                            checked={conversation.allowMemberInvites !== false}
                            onChange={(e) =>
                              void updateConversationApi(convId, { allowMemberInvites: e.target.checked })
                                .then(setConversation)
                                .catch(() => {})
                            }
                            className="accent-[#0284C7] w-4 h-4"
                          />
                        </label>
                        <label className="px-4 py-3 flex items-center justify-between gap-2 text-xs text-[#102A43] dark:text-white cursor-pointer">
                          <span>Approve new members before joining</span>
                          <input
                            type="checkbox"
                            checked={Boolean(conversation.approveNewMembers)}
                            onChange={(e) =>
                              void updateConversationApi(convId, { approveNewMembers: e.target.checked })
                                .then(setConversation)
                                .catch(() => {})
                            }
                            className="accent-[#0284C7] w-4 h-4"
                          />
                        </label>
                        <label className="px-4 py-3 flex items-center justify-between gap-2 text-xs text-[#102A43] dark:text-white cursor-pointer">
                          <span>Allow photos, videos, files &amp; stickers</span>
                          <input
                            type="checkbox"
                            checked={conversation.allowMediaSharing !== false}
                            onChange={(e) =>
                              void updateConversationApi(convId, { allowMediaSharing: e.target.checked })
                                .then(setConversation)
                                .catch(() => {})
                            }
                            className="accent-[#0284C7] w-4 h-4"
                          />
                        </label>
                        <label className="px-4 py-3 flex items-center justify-between gap-2 text-xs text-[#102A43] dark:text-white cursor-pointer">
                          <span>Allow polls</span>
                          <input
                            type="checkbox"
                            checked={conversation.allowPollsAndEvents !== false}
                            onChange={(e) =>
                              void updateConversationApi(convId, { allowPollsAndEvents: e.target.checked })
                                .then(setConversation)
                                .catch(() => {})
                            }
                            className="accent-[#0284C7] w-4 h-4"
                          />
                        </label>
                        <div className="px-4 py-3 flex items-center justify-between gap-2 text-xs text-[#102A43] dark:text-white">
                          <span>Slow mode</span>
                          <select
                            value={conversation.slowModeSec || 0}
                            onChange={(e) =>
                              void updateConversationApi(convId, { slowModeSec: Number(e.target.value) })
                                .then(setConversation)
                                .catch(() => {})
                            }
                            className="px-2.5 py-1 rounded-lg bg-[#F4F6F8] dark:bg-[#0B1929] border border-slate-200 dark:border-slate-700 text-xs font-semibold text-[#102A43] dark:text-white"
                          >
                            <option value={0}>Off</option>
                            <option value={5}>5 seconds</option>
                            <option value={15}>15 seconds</option>
                            <option value={30}>30 seconds</option>
                            <option value={60}>1 minute</option>
                            <option value={300}>5 minutes</option>
                          </select>
                        </div>
                        <div className="px-4 py-3 flex items-center justify-between gap-2 text-xs text-[#102A43] dark:text-white">
                          <span>Disappearing messages</span>
                          <select
                            value={conversation.disappearingSec || 0}
                            onChange={(e) => void handleSetDisappearingSec(Number(e.target.value))}
                            className="px-2.5 py-1 rounded-lg bg-[#F4F6F8] dark:bg-[#0B1929] border border-slate-200 dark:border-slate-700 text-xs font-semibold text-[#102A43] dark:text-white"
                          >
                            <option value={0}>Off</option>
                            <option value={86400}>24 hours</option>
                            <option value={604800}>7 days</option>
                            <option value={7776000}>90 days</option>
                          </select>
                        </div>
                      </div>
                    ) : (
                      <div className="bg-white dark:bg-[#161F27] border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-2 text-xs">
                        <div className="font-semibold text-slate-500 dark:text-slate-400">Active Group Policies</div>
                        <div className="text-slate-600 dark:text-slate-300 space-y-1">
                          <div>Posting: {conversation.onlyAdminsPost ? 'Admins only' : 'All members'}</div>
                          <div>Slow mode: {(conversation.slowModeSec || 0) > 0 ? `${conversation.slowModeSec}s between messages` : 'Off'}</div>
                          <div>Media sharing: {conversation.allowMediaSharing === false ? 'Admins only' : 'Allowed'}</div>
                          <div>Disappearing timer: {disappearingLabel}</div>
                        </div>
                      </div>
                    )}

                    {/* Participants List with Add / Mute / Promote / Remove */}
                    <div className="bg-white dark:bg-[#161F27] border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-2.5">
                      <div className="flex items-center justify-between">
                        <div className="text-xs font-semibold text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                          <Users className="w-3.5 h-3.5" /> Participants ({members.length})
                        </div>
                        {(isGroupAdmin || conversation.allowMemberInvites !== false) && (
                          <button
                            type="button"
                            onClick={() => setShowAddMemberModal(true)}
                            className="text-xs font-semibold text-[#0284C7] dark:text-[#87CEEB] flex items-center gap-1"
                          >
                            <UserPlus className="w-3.5 h-3.5" /> Add
                          </button>
                        )}
                      </div>
                      <div className="divide-y divide-slate-100 dark:divide-slate-800/70">
                        {members.map((mem) => {
                          const memMuted = (conversation.mutedMemberUids || []).includes(mem.uid);
                          return (
                            <div key={mem.uid} className="flex items-center justify-between gap-2 text-xs py-2">
                              <button
                                type="button"
                                onClick={() =>
                                  setProfilePhotoTarget({
                                    src: mem.photoURL,
                                    name: mem.displayName || mem.uid,
                                    privateNumber: mem.privateNumber,
                                    verified: Boolean(mem.verified),
                                  })
                                }
                                className="flex items-center gap-2 min-w-0 text-left hover:opacity-90"
                              >
                                <Avatar src={mem.photoURL} name={mem.displayName || mem.uid} size="sm" />
                                <div className="min-w-0">
                                  <div className="font-medium text-[#102A43] dark:text-white truncate flex items-center gap-1">
                                    <span className="truncate">
                                      {mem.displayName || mem.uid}
                                      {mem.uid === currentUser.uid ? ' (You)' : ''}
                                    </span>
                                    {memMuted && (
                                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-300 shrink-0">
                                        Muted
                                      </span>
                                    )}
                                  </div>
                                  <div className="text-[10.5px] text-slate-400 capitalize">{mem.role}</div>
                                </div>
                              </button>
                              {isGroupAdmin && mem.uid !== currentUser.uid && mem.role !== 'owner' && (
                                <div className="flex items-center gap-1 shrink-0 flex-wrap justify-end">
                                  <button
                                    type="button"
                                    title={memMuted ? 'Unmute member' : 'Mute member'}
                                    onClick={() =>
                                      void updateConversationApi(convId, {
                                        memberMuteAction: memMuted ? 'unmute' : 'mute',
                                        targetUid: mem.uid,
                                      })
                                        .then(loadConversation)
                                        .catch(() => {})
                                    }
                                    className="px-2 py-1 rounded-lg bg-slate-100 dark:bg-[#1F2C34] text-slate-600 dark:text-slate-300 text-[10.5px] font-semibold flex items-center gap-1"
                                  >
                                    {memMuted ? <Volume2 className="w-3 h-3" /> : <VolumeX className="w-3 h-3" />}
                                    <span>{memMuted ? 'Unmute' : 'Mute'}</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void updateGroupMemberRoleApi(
                                        convId,
                                        mem.uid,
                                        mem.role === 'admin' ? 'member' : 'admin',
                                      )
                                        .then(loadConversation)
                                        .catch(() => {})
                                    }
                                    className="px-2 py-1 rounded-lg bg-[#EAF7FC] dark:bg-[#16324F] text-[#0284C7] dark:text-[#87CEEB] text-[10.5px] font-semibold"
                                  >
                                    {mem.role === 'admin' ? 'Demote' : 'Admin'}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void removeGroupMemberApi(convId, mem.uid)
                                        .then(loadConversation)
                                        .catch(() => {})
                                    }
                                    className="px-2 py-1 rounded-lg bg-red-50 dark:bg-red-950/30 text-red-600 dark:text-red-400 text-[10.5px] font-semibold"
                                  >
                                    Remove
                                  </button>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          void clearChatApi(convId)
                            .then(() => {
                              setRawMessages([]);
                              setShowInfoDrawer(false);
                              onDataChanged?.();
                            })
                            .catch((err) => setErrorBanner(err instanceof Error ? err.message : 'Unable to clear chat.'))
                        }
                        className="w-full pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-center gap-1.5 text-xs font-semibold text-amber-600 dark:text-amber-400 py-1.5"
                      >
                        <Trash2 className="w-3.5 h-3.5" /> Clear Chat
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          void removeGroupMemberApi(convId, currentUser.uid)
                            .then(() => {
                              setShowInfoDrawer(false);
                              onDataChanged?.();
                              onBackMobile();
                            })
                            .catch((err) => setErrorBanner(err instanceof Error ? err.message : 'Unable to leave group.'))
                        }
                        className="w-full pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-center gap-1.5 text-xs font-semibold text-red-600 dark:text-red-400 py-1.5"
                      >
                        <LogOut className="w-3.5 h-3.5" /> Leave Group
                      </button>

                      {(isGroupOwner || currentUser.role !== 'user') && (
                        <div className="pt-1 border-t border-slate-100 dark:border-slate-800">
                          {confirmDeleteGroup ? (
                            <div className="flex items-center justify-between gap-2 pt-1">
                              <span className="text-[11px] font-semibold text-red-600 dark:text-red-400">
                                Delete group for everyone?
                              </span>
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteGroup(false)}
                                  className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-[#1F2C34] text-[11px] font-semibold text-[#102A43] dark:text-white"
                                >
                                  Cancel
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    void deleteGroupConversationApi(convId)
                                      .then(() => {
                                        conversationCache.delete(convId);
                                        setShowInfoDrawer(false);
                                        onDataChanged?.();
                                        onBackMobile();
                                      })
                                      .catch((err) =>
                                        setErrorBanner(
                                          err instanceof Error ? err.message : 'Unable to delete group.',
                                        ),
                                      )
                                  }
                                  className="px-2.5 py-1 rounded-lg bg-red-600 text-white text-[11px] font-semibold"
                                >
                                  Delete
                                </button>
                              </div>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteGroup(true)}
                              className="w-full flex items-center justify-center gap-1.5 text-xs font-semibold text-red-600 dark:text-red-400 py-1.5"
                            >
                              <Trash2 className="w-3.5 h-3.5" /> Delete Group
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </>
                )}
              </div>
            </>
          ) : (
            <div className="flex flex-col h-full">
              <div className="h-14 px-3 flex items-center gap-2 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#102A43]">
                <button
                  type="button"
                  onClick={() => setInfoSubView('main')}
                  className="w-9 h-9 rounded-full text-[#102A43] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center"
                >
                  <ChevronLeft className="w-5 h-5" />
                </button>
                <span className="font-display font-bold text-sm text-[#102A43] dark:text-white">
                  Media, links and docs
                </span>
              </div>
              <div className="grid grid-cols-3 gap-1 p-2 bg-white dark:bg-[#102A43] border-b border-slate-200 dark:border-slate-800">
                {(['media', 'docs', 'links'] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setInfoMediaTab(t)}
                    className={`py-1.5 rounded-lg text-xs font-semibold capitalize ${
                      infoMediaTab === t
                        ? 'bg-[#EAF7FC] dark:bg-[#16324F] text-[#0284C7] dark:text-[#87CEEB]'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {t}
                  </button>
                ))}
              </div>
              <div className="flex-1 overflow-y-auto p-3">
                {infoMediaTab === 'media' &&
                  (mediaItems.length === 0 ? (
                    <div className="text-xs text-slate-400 text-center py-10">No shared photos or videos yet.</div>
                  ) : (
                    <div className="grid grid-cols-3 gap-1.5">
                      {mediaItems.map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() =>
                            setViewerMedia({
                              url: m.mediaUrl!,
                              type: m.type === 'video' ? 'video' : 'image',
                              name: m.mediaName,
                              size: m.mediaSize,
                            })
                          }
                          className="aspect-square rounded-lg overflow-hidden bg-slate-200 dark:bg-slate-800"
                        >
                          {m.type === 'image' ? (
                            <img src={m.mediaUrl} alt="" className="w-full h-full object-cover" />
                          ) : (
                            <video src={m.mediaUrl} playsInline muted preload="metadata" className="w-full h-full object-cover" />
                          )}
                        </button>
                      ))}
                    </div>
                  ))}
                {infoMediaTab === 'docs' &&
                  (docItems.length === 0 ? (
                    <div className="text-xs text-slate-400 text-center py-10">No documents shared yet.</div>
                  ) : (
                    <div className="space-y-2">
                      {docItems.map((m) => (
                        <a
                          key={m.id}
                          href={`${m.mediaUrl}?download=1`}
                          download={m.mediaName || 'doc'}
                          className="flex items-center gap-3 p-3 rounded-xl bg-white dark:bg-[#161F27] border border-slate-200 dark:border-slate-800 text-xs text-[#102A43] dark:text-white"
                        >
                          <FileText className="w-5 h-5 text-[#0284C7] dark:text-[#87CEEB]" />
                          <span className="flex-1 truncate font-medium">{m.mediaName || 'Document'}</span>
                          <Download className="w-4 h-4 text-slate-400" />
                        </a>
                      ))}
                    </div>
                  ))}
                {infoMediaTab === 'links' &&
                  (linkItems.length === 0 ? (
                    <div className="text-xs text-slate-400 text-center py-10">No links shared yet.</div>
                  ) : (
                    <div className="space-y-2">
                      {linkItems.map((m) => (
                        <div
                          key={m.id}
                          className="p-3 rounded-xl bg-white dark:bg-[#161F27] border border-slate-200 dark:border-slate-800 text-xs text-[#0284C7] dark:text-[#87CEEB] break-all"
                        >
                          {getDisplayText(m)}
                        </div>
                      ))}
                    </div>
                  ))}
              </div>
            </div>
          )}
        </aside>
      )}

      {/* Long-Press Blurred Focus Overlay matching IMG_7003 */}
      {focusedMsg && (
        <div
          onClick={() => {
            setFocusedMsg(null);
            setShowMoreReactions(false);
          }}
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-md flex flex-col justify-center items-center p-4 sm:p-8"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className={`w-full max-w-sm flex flex-col gap-3 ${
              focusedMsg.senderId === currentUser.uid ? 'items-end' : 'items-start'
            }`}
          >
            {/* Floating Reaction Pill Bar */}
            <div className="bg-white/95 dark:bg-[#233138]/95 rounded-full px-3 py-1.5 shadow-xl flex items-center gap-1.5 flex-wrap max-w-full">
              {(showMoreReactions ? [...REACTION_EMOJIS, ...EXTRA_REACTIONS] : REACTION_EMOJIS).map((em) => (
                <button
                  key={em}
                  type="button"
                  onClick={() => void handleToggleReaction(focusedMsg, em)}
                  className="w-9 h-9 rounded-full hover:bg-black/10 dark:hover:bg-white/10 text-xl flex items-center justify-center transition-transform hover:scale-115"
                >
                  {em}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setShowMoreReactions((v) => !v)}
                aria-label="More reactions"
                className="w-8 h-8 rounded-full bg-slate-200 dark:bg-white/15 text-[#102A43] dark:text-white flex items-center justify-center"
              >
                <Plus className="w-4 h-4" />
              </button>
            </div>

            {/* Focused Message Bubble */}
            {focusedMsg.type === 'sticker' && focusedMsg.mediaUrl ? (
              <div className="flex flex-col items-end">
                {isVideoUrl(focusedMsg.mediaUrl) ? (
                  <video
                    src={focusedMsg.mediaUrl}
                    autoPlay
                    loop
                    muted
                    playsInline
                    className="w-32 h-32 object-contain drop-shadow-xl rounded-xl"
                  />
                ) : (
                  <img
                    src={focusedMsg.mediaUrl}
                    alt={focusedMsg.stickerName || 'Sticker'}
                    className="w-32 h-32 object-contain drop-shadow-xl"
                  />
                )}
              </div>
            ) : (
              <div
                style={
                  focusedMsg.senderId === currentUser.uid
                    ? { backgroundColor: appearance.bubbleColor || '#0284C7' }
                    : undefined
                }
                className={`${bubbleCornerCls} px-4 py-3 shadow-2xl max-w-full ${
                  focusedMsg.senderId === currentUser.uid
                    ? 'text-white'
                    : 'bg-white dark:bg-[#1F2C34] text-[#102A43] dark:text-slate-100'
                }`}
              >
                {focusedMsg.replyPreview && (
                  <div className="mb-2 px-2.5 py-1 rounded-lg bg-black/15 border-l-2 border-[#87CEEB] text-xs opacity-90 truncate">
                    {focusedMsg.replyPreview}
                  </div>
                )}
                <p className={`${msgFontCls} whitespace-pre-wrap break-words`}>
                  {getDisplayText(focusedMsg) || focusedMsg.mediaName || `[${focusedMsg.type}]`}
                </p>
                <div className="flex items-center justify-end gap-1 mt-1 text-[10px] opacity-80 font-mono-tabular">
                  <span>{formatTimestampTime(focusedMsg.createdAt) || '...'}</span>
                  {focusedMsg.senderId === currentUser.uid &&
                    (focusedMsg.deliveryStatus === 'read' ? (
                      <CheckCheck className="w-3.5 h-3.5 text-[#87CEEB]" />
                    ) : (
                      <Check className="w-3.5 h-3.5" />
                    ))}
                </div>
              </div>
            )}

            {/* Vertical Action Menu matching IMG_7003 */}
            <div className="w-64 rounded-2xl bg-white/95 dark:bg-[#233138]/95 border border-slate-200/40 dark:border-white/10 shadow-2xl divide-y divide-slate-100 dark:divide-white/10 overflow-hidden">
              <button
                type="button"
                onClick={() => {
                  const target = focusedMsg;
                  setFocusedMsg(null);
                  setReplyingTo(target);
                  setTimeout(() => composerInputRef.current?.focus(), 20);
                }}
                className="w-full px-4 py-3 flex items-center justify-between text-sm text-[#102A43] dark:text-white hover:bg-black/5 dark:hover:bg-white/5"
              >
                <span>Reply</span>
                <Reply className="w-4 h-4 opacity-80" />
              </button>

              <button
                type="button"
                onClick={() => {
                  const target = focusedMsg;
                  setFocusedMsg(null);
                  setForwardingMsg(target);
                }}
                className="w-full px-4 py-3 flex items-center justify-between text-sm text-[#102A43] dark:text-white hover:bg-black/5 dark:hover:bg-white/5"
              >
                <span>Forward</span>
                <Forward className="w-4 h-4 opacity-80" />
              </button>

              {getDisplayText(focusedMsg) && (
                <button
                  type="button"
                  onClick={() => {
                    void safeCopyText(getDisplayText(focusedMsg));
                    setFocusedMsg(null);
                    setCopiedNotice('Copied to clipboard');
                    setTimeout(() => setCopiedNotice(null), 1500);
                  }}
                  className="w-full px-4 py-3 flex items-center justify-between text-sm text-[#102A43] dark:text-white hover:bg-black/5 dark:hover:bg-white/5"
                >
                  <span>Copy</span>
                  <Copy className="w-4 h-4 opacity-80" />
                </button>
              )}

              <button
                type="button"
                onClick={() => void handleTogglePin(focusedMsg)}
                className="w-full px-4 py-3 flex items-center justify-between text-sm text-[#102A43] dark:text-white hover:bg-black/5 dark:hover:bg-white/5"
              >
                <span>{focusedMsg.pinned ? 'Unpin' : 'Pin'}</span>
                <Pin className="w-4 h-4 opacity-80" />
              </button>

              {focusedMsg.type === 'sticker' && focusedMsg.mediaUrl && (
                <button
                  type="button"
                  onClick={() => void handleSaveAsMySticker(focusedMsg)}
                  className="w-full px-4 py-3 flex items-center justify-between text-sm text-[#0284C7] dark:text-[#87CEEB] hover:bg-black/5 dark:hover:bg-white/5"
                >
                  <span>Save to My Stickers</span>
                  <StickerIcon className="w-4 h-4" />
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  const target = focusedMsg;
                  setFocusedMsg(null);
                  setSelectedMsgIds(new Set([target.id]));
                }}
                className="w-full px-4 py-3 flex items-center justify-between text-sm text-[#102A43] dark:text-white hover:bg-black/5 dark:hover:bg-white/5"
              >
                <span>Select</span>
                <CheckSquare className="w-4 h-4 opacity-80" />
              </button>

              {focusedMsg.senderId === currentUser.uid && focusedMsg.type === 'text' && !focusedMsg.deletedForAll && (
                <button
                  type="button"
                  onClick={() => {
                    const target = focusedMsg;
                    setFocusedMsg(null);
                    setEditingMsg(target);
                    setTextInput(getDisplayText(target));
                    setTimeout(() => composerInputRef.current?.focus(), 20);
                  }}
                  className="w-full px-4 py-3 flex items-center justify-between text-sm text-[#102A43] dark:text-white hover:bg-black/5 dark:hover:bg-white/5"
                >
                  <span>Edit</span>
                  <Edit3 className="w-4 h-4 opacity-80" />
                </button>
              )}

              {!focusedMsg.deletedForAll && (
                <button
                  type="button"
                  onClick={() => {
                    const target = focusedMsg;
                    setFocusedMsg(null);
                    setDeleteTargetMsg(target);
                  }}
                  className="w-full px-4 py-3 flex items-center justify-between text-sm text-red-500 hover:bg-red-500/10"
                >
                  <span>Delete</span>
                  <Trash2 className="w-4 h-4" />
                </button>
              )}

              {focusedMsg.senderId !== currentUser.uid && (
                <button
                  type="button"
                  onClick={() => {
                    const target = focusedMsg;
                    setFocusedMsg(null);
                    setReportTarget({
                      type: 'message',
                      id: target.id,
                      label: `Message from ${target.senderName || 'User'}`,
                      excerpt: getDisplayText(target).slice(0, 300),
                    });
                  }}
                  className="w-full px-4 py-3 flex items-center justify-between text-sm text-red-500 hover:bg-red-500/10"
                >
                  <span>Report</span>
                  <Flag className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Share Contact Picker Modal */}
      {showContactShare && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#102A43] rounded-2xl max-w-sm w-full p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-display font-bold text-sm text-[#102A43] dark:text-white">Share Contact</h3>
              <button type="button" onClick={() => setShowContactShare(false)}>
                <X className="w-4 h-4 text-slate-500" />
              </button>
            </div>
            <div className="max-h-60 overflow-y-auto space-y-1">
              {contacts.length === 0 ? (
                <div className="text-xs text-slate-500 py-4 text-center">No saved contacts yet.</div>
              ) : (
                contacts.map((c) => (
                  <button
                    key={c.contactUid}
                    type="button"
                    onClick={() => void handleShareContact(c)}
                    className="w-full flex items-center gap-3 p-2 rounded-xl hover:bg-[#F4F6F8] dark:hover:bg-[#16324F]"
                  >
                    <Avatar src={c.photoURL} name={c.displayName} size="sm" />
                    <div className="text-left">
                      <div className="text-xs font-semibold text-[#102A43] dark:text-white">{c.displayName}</div>
                      <div className="text-[11px] font-mono-tabular text-slate-500">
                        {formatPrivateNumber(c.privateNumber) || `@${c.username}`}
                      </div>
                    </div>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      <MediaViewerModal
        media={viewerMedia}
        viewerLabel={`${currentUser.displayName} (${formatPrivateNumber(currentUser.privateNumber)})`}
        onClose={() => setViewerMedia(null)}
      />

      <ForwardModal
        open={Boolean(forwardingMsg)}
        chats={chats}
        previewText={forwardingMsg ? getDisplayText(forwardingMsg) || `[${forwardingMsg.type}]` : ''}
        onClose={() => setForwardingMsg(null)}
        onForward={async (targetChat) => {
          if (!forwardingMsg) return;
          const txt = getDisplayText(forwardingMsg);
          await sendMessageApi(targetChat.convId, {
            type: forwardingMsg.type,
            text: txt || undefined,
            mediaUrl: forwardingMsg.mediaUrl,
            mediaName: forwardingMsg.mediaName,
            mediaMime: forwardingMsg.mediaMime,
            mediaSize: forwardingMsg.mediaSize,
            durationSec: forwardingMsg.durationSec,
            forwardedFrom: forwardingMsg.senderName || 'MEET YOU',
          });
          onDataChanged?.();
        }}
      />

      {reportTarget && (
        <ReportModal
          open={Boolean(reportTarget)}
          reporterId={currentUser.uid}
          targetType={reportTarget.type}
          targetId={reportTarget.id}
          targetLabel={reportTarget.label}
          reportedExcerpt={reportTarget.excerpt}
          onClose={() => setReportTarget(null)}
          onSubmitted={() => {
            setCopiedNotice('Report submitted to moderation team');
            setTimeout(() => setCopiedNotice(null), 2200);
          }}
        />
      )}

      {showStickerCreator && (
        <StickerCreatorModal
          initialSticker={editingStickerDraft}
          onClose={() => {
            setShowStickerCreator(false);
            setEditingStickerDraft(null);
          }}
          onCreated={(created) => {
            setStickers((prev) => [created, ...prev]);
            setShowStickerCreator(false);
            setEditingStickerDraft(null);
            void handleSendSticker(created);
          }}
        />
      )}

      <CameraCaptureModal
        open={showCameraModal}
        recipientLabel={headerTitle}
        initialDraft={mediaDraftPreview}
        onClose={() => {
          setShowCameraModal(false);
          if (mediaDraftPreview?.previewUrl) {
            URL.revokeObjectURL(mediaDraftPreview.previewUrl);
          }
          setMediaDraftPreview(null);
        }}
        onSendMedia={handleSendMediaDraft}
      />

      {/* Create Poll Modal */}
      {showPollModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleCreatePoll}
            className="bg-white dark:bg-[#111B21] rounded-2xl max-w-sm w-full p-5 space-y-3 border border-slate-200 dark:border-slate-800"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display font-bold text-sm text-[#102A43] dark:text-white">Create Poll</h3>
              <button type="button" onClick={() => setShowPollModal(false)}>
                <X className="w-4 h-4 text-slate-500" />
              </button>
            </div>
            <input
              type="text"
              value={pollQuestion}
              onChange={(e) => setPollQuestion(e.target.value)}
              placeholder="Ask a question..."
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#F4F6F8] dark:bg-[#1F2C34] text-sm text-[#102A43] dark:text-white focus:outline-none"
            />
            <div className="space-y-2 max-h-48 overflow-y-auto">
              {pollOptions.map((opt, idx) => (
                <div key={idx} className="flex items-center gap-2">
                  <input
                    type="text"
                    value={opt}
                    onChange={(e) =>
                      setPollOptions((prev) => prev.map((v, i) => (i === idx ? e.target.value : v)))
                    }
                    placeholder={`Option ${idx + 1}`}
                    className="flex-1 px-3 py-2 rounded-xl bg-[#F4F6F8] dark:bg-[#1F2C34] text-xs text-[#102A43] dark:text-white focus:outline-none"
                  />
                  {pollOptions.length > 2 && (
                    <button
                      type="button"
                      onClick={() => setPollOptions((prev) => prev.filter((_, i) => i !== idx))}
                      className="p-1.5 text-slate-400 hover:text-red-500"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>
              ))}
            </div>
            {pollOptions.length < 5 && (
              <button
                type="button"
                onClick={() => setPollOptions((prev) => [...prev, ''])}
                className="text-xs font-semibold text-[#0284C7] dark:text-[#87CEEB]"
              >
                + Add option
              </button>
            )}
            <label className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-300 pt-1">
              <span>Allow multiple answers</span>
              <input
                type="checkbox"
                checked={pollAllowMultiple}
                onChange={(e) => setPollAllowMultiple(e.target.checked)}
              />
            </label>
            <button
              type="submit"
              className="w-full min-h-[42px] rounded-xl bg-[#0284C7] dark:bg-[#87CEEB] text-white dark:text-[#102A43] text-xs font-semibold"
            >
              Send Poll
            </button>
          </form>
        </div>
      )}

      {/* Poll modal ended cleanly; event creation removed */}

      {/* Sticker Tap Action Sheet matching IMG_7091 */}
      {stickerActionMsg && stickerActionMsg.mediaUrl && (() => {
        const matchedSticker = stickers.find(
          (s) => s.id === stickerActionMsg.stickerId || s.imageUrl === stickerActionMsg.mediaUrl,
        );
        const targetStickerId = matchedSticker?.id || stickerActionMsg.stickerId || '';
        const isFav = Boolean(targetStickerId && favStickerIds.includes(targetStickerId));
        const packName = matchedSticker?.packName || 'My Stickers';
        const creatorName = matchedSticker?.creatorName || stickerActionMsg.senderName || 'MEET YOU';

        return (
          <div
            className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex flex-col items-center justify-end sm:justify-center p-4 pb-6"
            onClick={() => setStickerActionMsg(null)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-sm flex flex-col items-center gap-4 relative"
            >
              <button
                type="button"
                onClick={() => setStickerActionMsg(null)}
                aria-label="Close sticker menu"
                className="self-end w-10 h-10 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center transition-colors"
              >
                <X className="w-5 h-5" />
              </button>

              <div className="flex flex-col items-center gap-2">
                {isVideoUrl(stickerActionMsg.mediaUrl) ? (
                  <video
                    src={stickerActionMsg.mediaUrl}
                    autoPlay
                    loop
                    muted
                    playsInline
                    onTimeUpdate={(e) => {
                      if (e.currentTarget.currentTime >= 15) {
                        e.currentTarget.currentTime = 0;
                      }
                    }}
                    className="w-36 h-36 sm:w-44 sm:h-44 object-contain drop-shadow-xl rounded-2xl"
                  />
                ) : (
                  <img
                    src={stickerActionMsg.mediaUrl}
                    alt={stickerActionMsg.stickerName || 'Sticker'}
                    className="w-36 h-36 sm:w-44 sm:h-44 object-contain drop-shadow-xl"
                  />
                )}
                <div className="text-xs font-medium text-slate-300 text-center">
                  {packName} · {creatorName}
                </div>
              </div>

              <div className="w-full rounded-2xl bg-white dark:bg-[#232D35] border border-slate-200 dark:border-white/10 divide-y divide-slate-100 dark:divide-white/10 shadow-2xl overflow-hidden">
                <button
                  type="button"
                  onClick={() => void handleToggleStickerActionFavourite(stickerActionMsg)}
                  className="w-full min-h-[50px] px-4 flex items-center justify-between text-sm font-medium text-[#102A43] dark:text-white hover:bg-slate-50 dark:hover:bg-white/5 transition-colors"
                >
                  <span>{isFav ? 'Remove from Favourites' : 'Add to Favourites'}</span>
                  <Star className={`w-5 h-5 ${isFav ? 'fill-amber-400 text-amber-400' : 'text-slate-500 dark:text-slate-300'}`} />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const target = stickerActionMsg;
                    setStickerActionMsg(null);
                    setEditingStickerDraft({
                      name: target.stickerName || matchedSticker?.name,
                      packName,
                      imageUrl: target.mediaUrl,
                    });
                    setShowStickerCreator(true);
                  }}
                  className="w-full min-h-[50px] px-4 flex items-center justify-between text-sm font-medium text-[#102A43] dark:text-white hover:bg-slate-50 dark:hover:bg-white/5 transition-colors"
                >
                  <span>Edit sticker</span>
                  <Edit3 className="w-5 h-5 text-slate-500 dark:text-slate-300" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setStickerActionMsg(null);
                    setEditingStickerDraft(null);
                    setShowStickerCreator(true);
                  }}
                  className="w-full min-h-[50px] px-4 flex items-center justify-between text-sm font-medium text-[#102A43] dark:text-white hover:bg-slate-50 dark:hover:bg-white/5 transition-colors"
                >
                  <span>Create your own</span>
                  <StickerIcon className="w-5 h-5 text-slate-500 dark:text-slate-300" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setStickerActionMsg(null);
                    setStickerPickerInitialPack(packName);
                    setShowStickerPicker(true);
                  }}
                  className="w-full min-h-[50px] px-4 flex items-center justify-between text-sm font-medium text-[#102A43] dark:text-white hover:bg-slate-50 dark:hover:bg-white/5 transition-colors"
                >
                  <span>View sticker pack</span>
                  <LayoutGrid className="w-5 h-5 text-slate-500 dark:text-slate-300" />
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Delete Options Modal (Delete for me / Delete for everyone) */}
      {deleteTargetMsg && (() => {
        const isUnsentLocal = isPendingLocalMessage(deleteTargetMsg);
        return (
          <div
            className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4"
            onClick={() => setDeleteTargetMsg(null)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-xs bg-white dark:bg-[#102A43] border border-slate-200 dark:border-slate-700 rounded-2xl p-5 space-y-3 shadow-2xl"
            >
              <h3 className="font-display font-bold text-sm text-[#102A43] dark:text-white">
                {isUnsentLocal ? 'Remove unsent message?' : 'Delete message?'}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-300">
                {isUnsentLocal
                  ? 'Cancel any pending upload and remove this unsent message from your chat.'
                  : deleteTargetMsg.senderId === currentUser.uid && !deleteTargetMsg.deletedForAll
                    ? 'Choose whether to remove this message just for you or for everyone in the chat.'
                    : 'This will remove the message from your device only. The sender will still keep their copy.'}
              </p>
              <div className="space-y-2 pt-1">
                {isUnsentLocal ? (
                  <button
                    type="button"
                    onClick={() => void handleDeleteForMe(deleteTargetMsg)}
                    className="w-full min-h-[44px] py-2.5 rounded-xl bg-red-600 text-white text-xs font-semibold"
                  >
                    Remove unsent message
                  </button>
                ) : (
                  <>
                    {deleteTargetMsg.senderId === currentUser.uid && !deleteTargetMsg.deletedForAll && (
                      <button
                        type="button"
                        onClick={() => void handleDeleteForAll(deleteTargetMsg)}
                        className="w-full min-h-[44px] py-2.5 rounded-xl bg-red-600 text-white text-xs font-semibold"
                      >
                        Delete for everyone
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void handleDeleteForMe(deleteTargetMsg)}
                      className="w-full min-h-[44px] py-2.5 rounded-xl bg-[#F4F6F8] dark:bg-[#1C2A33] text-red-600 dark:text-red-400 text-xs font-semibold"
                    >
                      Delete for me
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => setDeleteTargetMsg(null)}
                  className="w-full min-h-[44px] py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-[#102A43] dark:text-slate-200"
                >
                  Cancel
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Edit History Modal */}
      {historyModalMsg && (
        <div
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setHistoryModalMsg(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm bg-white dark:bg-[#102A43] border border-slate-200 dark:border-slate-700 rounded-2xl p-5 space-y-3 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display font-bold text-sm text-[#102A43] dark:text-white flex items-center gap-1.5">
                <History className="w-4 h-4 text-[#0284C7] dark:text-[#87CEEB]" /> Edit History
              </h3>
              <button type="button" onClick={() => setHistoryModalMsg(null)}>
                <X className="w-4 h-4 text-slate-500" />
              </button>
            </div>
            <div className="p-3 rounded-xl bg-[#EAF7FC] dark:bg-[#16324F] space-y-1">
              <div className="text-[10px] font-semibold text-[#0284C7] dark:text-[#87CEEB]">Current version</div>
              <div className="text-xs text-[#102A43] dark:text-white break-words">
                {getDisplayText(historyModalMsg)}
              </div>
            </div>
            <div className="max-h-56 overflow-y-auto space-y-2">
              {(historyModalMsg.editHistory || []).length === 0 ? (
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  Edited {historyModalMsg.editedAt ? formatTimestampShort(historyModalMsg.editedAt) : ''}
                </div>
              ) : (
                (historyModalMsg.editHistory || []).map((entry, idx) => (
                  <div key={idx} className="p-2.5 rounded-xl bg-[#F4F6F8] dark:bg-[#0B1929] space-y-1">
                    <div className="text-[10px] font-mono tabular-nums text-slate-400">
                      {formatTimestampShort(entry.editedAt)}
                    </div>
                    <div className="text-xs text-slate-600 dark:text-slate-300 break-words">{entry.text}</div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Scheduled Messages Modal */}
      {showScheduleModal && (
        <div
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setShowScheduleModal(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md max-h-[85vh] overflow-y-auto bg-white dark:bg-[#102A43] border border-slate-200 dark:border-slate-700 rounded-2xl p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display font-bold text-sm text-[#102A43] dark:text-white flex items-center gap-1.5">
                <Clock className="w-4 h-4 text-[#0284C7] dark:text-[#87CEEB]" /> Schedule Message
              </h3>
              <button type="button" onClick={() => setShowScheduleModal(false)}>
                <X className="w-4 h-4 text-slate-500" />
              </button>
            </div>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const clean = scheduleText.trim();
                const whenMs = new Date(scheduleAtStr).getTime();
                if (!clean || !Number.isFinite(whenMs) || whenMs <= Date.now()) {
                  setErrorBanner('Enter a message and a future date/time.');
                  return;
                }
                setScheduleBusy(true);
                try {
                  const created = await scheduleMessageApi(convId, {
                    type: 'text',
                    text: clean,
                    silent: scheduleSilent || undefined,
                    scheduledAt: whenMs,
                  });
                  setScheduledList((prev) => [...prev, created].sort((a, b) => a.scheduledAt - b.scheduledAt));
                  setScheduleText('');
                  setTextInput('');
                  setCopiedNotice('Message scheduled');
                  setTimeout(() => setCopiedNotice(null), 1600);
                } catch (err) {
                  setErrorBanner(err instanceof Error ? err.message : 'Unable to schedule message.');
                } finally {
                  setScheduleBusy(false);
                }
              }}
              className="space-y-3"
            >
              <textarea
                rows={2}
                required
                value={scheduleText}
                onChange={(e) => setScheduleText(e.target.value)}
                placeholder="Write message to send later..."
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#F4F6F8] dark:bg-[#0B1929] border border-slate-200 dark:border-slate-700 text-xs text-[#102A43] dark:text-white resize-none"
              />
              <input
                type="datetime-local"
                required
                value={scheduleAtStr}
                onChange={(e) => setScheduleAtStr(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#F4F6F8] dark:bg-[#0B1929] border border-slate-200 dark:border-slate-700 text-xs text-[#102A43] dark:text-white"
              />
              <label className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-300">
                <span>Send silently</span>
                <input
                  type="checkbox"
                  checked={scheduleSilent}
                  onChange={(e) => setScheduleSilent(e.target.checked)}
                  className="accent-[#0284C7]"
                />
              </label>
              <button
                type="submit"
                disabled={scheduleBusy}
                className="w-full min-h-[40px] rounded-xl bg-[#0284C7] text-white text-xs font-semibold disabled:opacity-60"
              >
                {scheduleBusy ? 'Scheduling...' : 'Queue Scheduled Message'}
              </button>
            </form>

            {scheduledList.length > 0 && (
              <div className="space-y-2 border-t border-slate-100 dark:border-slate-800 pt-3">
                <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                  Pending ({scheduledList.length})
                </div>
                {scheduledList.map((item) => (
                  <div
                    key={item.id}
                    className="p-2.5 rounded-xl bg-[#F4F6F8] dark:bg-[#0B1929] flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-medium text-[#102A43] dark:text-white truncate">{item.text}</div>
                      <div className="text-[10.5px] font-mono tabular-nums text-slate-400">
                        {formatTimestampShort(item.scheduledAt)}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        void cancelScheduledMessageApi(convId, item.id)
                          .then(() => setScheduledList((prev) => prev.filter((x) => x.id !== item.id)))
                          .catch(() => {})
                      }
                      className="text-red-500 font-semibold shrink-0"
                    >
                      Cancel
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Add Group Member Modal */}
      {showAddMemberModal && (
        <div
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setShowAddMemberModal(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm bg-white dark:bg-[#102A43] border border-slate-200 dark:border-slate-700 rounded-2xl p-5 space-y-3 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display font-bold text-sm text-[#102A43] dark:text-white">Add Participant</h3>
              <button type="button" onClick={() => setShowAddMemberModal(false)}>
                <X className="w-4 h-4 text-slate-500" />
              </button>
            </div>
            <input
              type="text"
              autoFocus
              value={addMemberSearch}
              onChange={(e) => setAddMemberSearch(e.target.value)}
              placeholder="Search name or 10-digit number"
              className="w-full px-3.5 py-2 rounded-xl bg-[#F4F6F8] dark:bg-[#0B1929] border border-slate-200 dark:border-slate-700 text-xs text-[#102A43] dark:text-white"
            />
            <div className="max-h-60 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
              {addMemberDirectory
                .filter((u) => !memberUids.includes(u.uid) && !u.isOfficialSystemAccount)
                .map((u) => (
                  <button
                    key={u.uid}
                    type="button"
                    onClick={() =>
                      void addGroupMemberApi(convId, u.uid)
                        .then(() => {
                          setShowAddMemberModal(false);
                          void loadConversation();
                        })
                        .catch((err) => setErrorBanner(err instanceof Error ? err.message : 'Unable to add member.'))
                    }
                    className="w-full py-2.5 flex items-center justify-between gap-2 text-left hover:bg-[#EAF7FC]/60 dark:hover:bg-[#16324F] px-2 rounded-xl"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Avatar src={u.photoURL} name={u.displayName} size="sm" />
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-[#102A43] dark:text-white truncate">
                          {u.displayName}
                        </div>
                        <div className="text-[10.5px] font-mono tabular-nums text-slate-400">
                          {formatPrivateNumber(u.privateNumber)}
                        </div>
                      </div>
                    </div>
                    <Plus className="w-4 h-4 text-[#0284C7] dark:text-[#87CEEB] shrink-0" />
                  </button>
                ))}
            </div>
          </div>
        </div>
      )}


      <LegalModal
        open={Boolean(legalModalTab)}
        initialTab={legalModalTab || 'privacy'}
        siteConfig={siteConfig || DEFAULT_LEGAL_SITE_CONFIG}
        onClose={() => setLegalModalTab(null)}
      />

      <ProfilePhotoModal
        target={profilePhotoTarget}
        onClose={() => setProfilePhotoTarget(null)}
      />
    </div>
  );
};
