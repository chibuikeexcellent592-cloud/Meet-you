import React, { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  Ban,
  BellOff,
  Bookmark,
  Check,
  CheckCheck,
  ChevronLeft,
  Contact2,
  Copy,
  Flag,
  Forward,
  Heart,
  Info,
  KeyRound,
  ListPlus,
  Lock,
  Megaphone,
  MessageSquare,
  Moon,
  MoreHorizontal,
  Phone,
  Pin,
  Plus,
  QrCode,
  Search,
  Settings as SettingsIcon,
  Share2,
  ShieldCheck,
  Sticker,
  Sun,
  Trash2,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import {
  blockUserApi,
  chatLockPinApi,
  clearAdminReturnToken,
  clearChatApi,
  createOrOpenDirectChatApi,
  deleteChatApi,
  fetchBlockedUsers,
  fetchContacts,
  fetchFavouritesApi,
  fetchSiteConfig,
  fetchUserChats,
  getAdminReturnSession,
  getSessionToken,
  logoutAccount,
  lookupUserByNumberApi,
  pollPendingCallsApi,
  prefetchRtcConfig,
  restoreAdminReturnSession,
  restoreSession,
  sendMessageApi,
  toggleFavouriteApi,
  unblockUserApi,
  updateChatPrefsApi,
  updateMyProfile,
} from './lib/apiClient';
import { saveChatAppearance } from './lib/appearance';
import { safeCopyText, safeRandomUUID, safeStorageGet, safeStorageSet } from './lib/browserCompat';
import { ensureIdentityKeypair } from './lib/crypto';
import { normalizeLanguageCode, setAppLanguage, tr, useAppLanguage } from './lib/i18n';
import {
  registerNotificationServiceWorker,
  showNativeNotification,
  toneEngine,
} from './lib/notifications';
import { loadCachedChats, saveCachedChats } from './lib/offlineCache';
import { flushOfflineOutbox } from './lib/uploadManager';
import { wsClient } from './lib/wsClient';
import { AuthScreen, type SuspendedBannerState } from './components/AuthScreen';
import { Avatar } from './components/Avatar';
import { BrandLogo } from './components/BrandLogo';
import { CallOverlay, createCallId, type ActiveCallSession } from './components/CallOverlay';
import { ChatPanel } from './components/ChatPanel';
import { DisappearingMessagesPage } from './components/DisappearingMessagesPage';
import { EditContactPage } from './components/EditContactPage';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LegalPage } from './components/LegalPage';
import { ListsFavouritesPage } from './components/ListsFavouritesPage';
import { NewChatModal, type StartChatInitialView } from './components/NewChatModal';
import { ReportModal } from './components/ReportModal';
import { VerifiedBadge } from './components/VerifiedBadge';
import {
  formatPrivateNumber,
  formatTimestampTime,
  type Announcement,
  type BlockedUser,
  type ContactItem,
  type CustomChatList,
  type SiteConfig,
  type UserChatPointer,
  type UserProfile,
} from './types/meetyou';

const AdminDashboard = lazy(() =>
  import('./components/AdminDashboard').then((m) => ({ default: m.AdminDashboard })),
);
const CallsHistoryView = lazy(() =>
  import('./components/CallsHistoryView').then((m) => ({ default: m.CallsHistoryView })),
);
const ContactsView = lazy(() =>
  import('./components/ContactsView').then((m) => ({ default: m.ContactsView })),
);
const SettingsView = lazy(() =>
  import('./components/SettingsView').then((m) => ({ default: m.SettingsView })),
);

type MainNav = 'calls' | 'chats' | 'settings' | 'contacts' | 'admin';

const FALLBACK_SITE_CONFIG: SiteConfig = {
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
  heroTitle: 'Private messaging engineered for clarity.',
  heroSubtitle: 'Connect with your free 10-digit Private Number—no mobile number or email required.',
  welcomeBullets: [
    "Get your free 10-digit Private Number. MEET YOU doesn't take your mobile number or email.",
    'Your Contacts, Text Messages, Images, Videos, and Files stay private and encrypted.',
    'Your Chats & HD Calls are fully End-to-End encrypted.',
  ],
  termsText: 'MEET YOU Terms of Use (Effective 2026)',
  privacyText: 'MEET YOU Privacy Policy (Zero-Phone / Zero-Email Architecture)',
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
  maxUploadMb: 100,
  spamRateLimitPerMin: 60,
};

function MeetYouApp() {
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    return safeStorageGet('meetyou_theme', 'local') === 'dark';
  });

  const [booting, setBooting] = useState(true);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [siteConfig, setSiteConfig] = useState<SiteConfig>(FALLBACK_SITE_CONFIG);

  const [nav, setNav] = useState<MainNav>('chats');
  const [selectedConvId, setSelectedConvId] = useState<string>('');
  const [chatFilter, setChatFilter] = useState<string>('all');
  const [sidebarSearch, setSidebarSearch] = useState('');
  const [showChatsMenu, setShowChatsMenu] = useState(false);

  const [chats, setChats] = useState<UserChatPointer[]>([]);
  const [contacts, setContacts] = useState<ContactItem[]>([]);
  const [favourites, setFavourites] = useState<string[]>([]);
  const [blockedUsers, setBlockedUsers] = useState<BlockedUser[]>([]);
  const [, setAnnouncements] = useState<Announcement[]>([]);
  const [onlineUids, setOnlineUids] = useState<Set<string>>(new Set());

  const [swipedConvId, setSwipedConvId] = useState<string>('');
  const [actionSheetChat, setActionSheetChat] = useState<UserChatPointer | null>(null);
  const [showCreateListModal, setShowCreateListModal] = useState(false);
  const [newListName, setNewListName] = useState('');
  const [listPickerChat, setListPickerChat] = useState<UserChatPointer | null>(null);
  const [confirmClearChat, setConfirmClearChat] = useState<UserChatPointer | null>(null);
  const [confirmDeleteChat, setConfirmDeleteChat] = useState<UserChatPointer | null>(null);
  const [reportChatUser, setReportChatUser] = useState<{ uid: string; name: string } | null>(null);
  const [openInfoConvId, setOpenInfoConvId] = useState<string>('');
  const [openStorageInSettings, setOpenStorageInSettings] = useState(false);
  const [openAppearanceInSettings, setOpenAppearanceInSettings] = useState(false);
  const [lockedVaultUnlocked, setLockedVaultUnlocked] = useState(false);
  const [showVaultSubMenu, setShowVaultSubMenu] = useState(false);
  const [lockModal, setLockModal] = useState<{
    mode: 'create' | 'verify_vault' | 'unlock_chat' | 'change';
    convId?: string;
    title?: string;
    pendingAction?: 'lock_chat' | 'open_vault';
  } | null>(null);
  const [lockCurrentPin, setLockCurrentPin] = useState('');
  const [lockPinInput, setLockPinInput] = useState('');
  const [lockPinConfirm, setLockPinConfirm] = useState('');
  const [lockPinError, setLockPinError] = useState<string | null>(null);
  const [lockSubmitting, setLockSubmitting] = useState(false);

  const touchRowRef = useRef<{
    convId: string;
    startX: number;
    startY: number;
    timer: number | null;
    longPressed: boolean;
  }>({ convId: '', startX: 0, startY: 0, timer: null, longPressed: false });

  const appLang = useAppLanguage();
  const [showNewModal, setShowNewModal] = useState(false);
  const [newChatInitialView, setNewChatInitialView] = useState<StartChatInitialView>('menu');
  const [showMethodsModal, setShowMethodsModal] = useState(false);
  const [methodsCopied, setMethodsCopied] = useState<string | null>(null);
  const [suspendedNotice, setSuspendedNotice] = useState<SuspendedBannerState | null>(null);
  const [openKeypadOnCalls, setOpenKeypadOnCalls] = useState(false);
  const [activeCall, setActiveCall] = useState<ActiveCallSession | null>(null);
  const activeCallRef = useRef<ActiveCallSession | null>(null);
  activeCallRef.current = activeCall;
  const [activeGroupCall, setActiveGroupCall] = useState<{
    callId: string;
    convId: string;
    callType: 'voice' | 'video';
    groupTitle: string;
    groupPhoto?: string;
    participantCount?: number;
  } | null>(null);
  const [legalPageTab, setLegalPageTab] = useState<'terms' | 'privacy' | 'faq' | null>(null);
  const [editContactPage, setEditContactPage] = useState<{ peer: UserProfile; convId: string } | null>(null);
  const [disappearingPage, setDisappearingPage] = useState<{
    convId: string;
    currentSec: number;
    title: string;
  } | null>(null);
  const [showListsFavouritesPage, setShowListsFavouritesPage] = useState(false);
  const [liveBanner, setLiveBanner] = useState<{ title: string; body: string } | null>(null);

  const openStartChat = useCallback((view: StartChatInitialView = 'menu') => {
    setNewChatInitialView(view);
    setShowNewModal(true);
  }, []);

  useEffect(() => {
    if (profile?.language) {
      setAppLanguage(normalizeLanguageCode(profile.language));
    }
  }, [profile?.uid]);
  const [pendingJoinGroupCode, setPendingJoinGroupCode] = useState<string | null>(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const code = (params.get('joinGroup') || '').trim().toUpperCase();
      return code || null;
    } catch {
      return null;
    }
  });
  const [pendingInvite, setPendingInvite] = useState<{ number: string; refName?: string } | null>(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const rawNum = (params.get('invite') || '').replace(/\D/g, '');
      const refName = (params.get('ref') || '').trim().slice(0, 48);
      if (rawNum.length === 10) {
        const parsed = { number: rawNum, refName: refName || undefined };
        sessionStorage.setItem('meetyou_pending_invite', JSON.stringify(parsed));
        return parsed;
      }
      const saved = sessionStorage.getItem('meetyou_pending_invite');
      return saved ? (JSON.parse(saved) as { number: string; refName?: string }) : null;
    } catch {
      return null;
    }
  });
  const [connectingInvite, setConnectingInvite] = useState(false);

  const [adminReturnSession, setAdminReturnSession] = useState<{ token: string; label: string } | null>(() =>
    getAdminReturnSession(),
  );
  const [returningToAdmin, setReturningToAdmin] = useState(false);
  const [openAdminOnAuth, setOpenAdminOnAuth] = useState(false);
  const maintenanceTapRef = useRef(0);
  const maintenanceTapTimerRef = useRef<number | null>(null);
  const [draftVersion, setDraftVersion] = useState(0);
  const refreshTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) root.classList.add('dark');
    else root.classList.remove('dark');
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', darkMode ? '#0B141A' : '#FFFFFF');
    safeStorageSet('meetyou_theme', darkMode ? 'dark' : 'light', 'local');
  }, [darkMode]);

  useEffect(() => {
    const handleDraftChanged = () => setDraftVersion((v) => v + 1);
    const handleOnline = () => {
      if (profile?.uid) {
        void flushOfflineOutbox(profile.uid).then((count) => {
          if (count > 0) scheduleWorkspaceRefresh();
        });
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (profile) setShowNewModal(true);
      }
    };
    window.addEventListener('meetyou:draft-changed', handleDraftChanged);
    window.addEventListener('online', handleOnline);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('meetyou:draft-changed', handleDraftChanged);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [profile?.uid]);

  // Strict Locked Chats auto-relock whenever leaving the vault or backgrounding the app
  useEffect(() => {
    if (nav !== 'chats' || chatFilter !== 'locked') {
      setLockedVaultUnlocked(false);
      return;
    }
    if (selectedConvId) {
      const sel = chats.find((c) => c.convId === selectedConvId);
      if (sel && !sel.locked) {
        setLockedVaultUnlocked(false);
      }
    }
  }, [nav, chatFilter, selectedConvId, chats]);

  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        setLockedVaultUnlocked(false);
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  useEffect(() => {
    document.title = `${siteConfig.appName} — ${siteConfig.tagline}`;
  }, [siteConfig.appName, siteConfig.tagline]);

  useEffect(() => {
    void registerNotificationServiceWorker();
    try {
      const params = new URLSearchParams(window.location.search);
      if (params.has('invite') || params.has('joinGroup')) {
        if (params.has('joinGroup')) {
          setNewChatInitialView('join-group');
          setShowNewModal(true);
        }
        window.history.replaceState({}, '', window.location.pathname);
      }
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    let active = true;
    const init = async () => {
      try {
        const cfg = await fetchSiteConfig().catch(() => null);
        if (cfg && active) setSiteConfig(cfg);

        let restored: Awaited<ReturnType<typeof restoreSession>> = null;
        try {
          restored = await restoreSession();
        } catch (err) {
          const e = err as Error & { accountStatus?: string; suspensionReason?: string };
          if ((e.accountStatus === 'suspended' || e.accountStatus === 'banned') && active) {
            setSuspendedNotice({
              accountStatus: e.accountStatus,
              reason: e.suspensionReason || 'Access to this account is currently restricted.',
            });
          }
        }
        if (restored && active) {
          if ('suspended' in restored) {
            setSiteConfig(restored.suspended.siteConfig);
            setSuspendedNotice({
              accountStatus: restored.suspended.accountStatus,
              reason: restored.suspended.reason,
              identifier: restored.suspended.number,
            });
          } else {
            setSiteConfig(restored.siteConfig);
            let syncedUser = restored.user;
            try {
              const identity = await ensureIdentityKeypair(restored.user.uid);
              if (syncedUser.e2eePublicKey !== identity.publicKeyString) {
                syncedUser = await updateMyProfile({ e2eePublicKey: identity.publicKeyString });
              }
            } catch {
              // ignore
            }
            const cached = loadCachedChats(syncedUser.uid);
            if (cached.length > 0) setChats(cached);
            setProfile(syncedUser);
            void prefetchRtcConfig();
            if (syncedUser.themePreference === 'dark' || syncedUser.themePreference === 'light') {
              setDarkMode(syncedUser.themePreference === 'dark');
            }
            if (syncedUser.chatAppearance) {
              saveChatAppearance(syncedUser.chatAppearance, syncedUser.uid);
            }
            void wsClient.connect(restored.token);
          }
        }
      } finally {
        if (active) setBooting(false);
      }
    };
    void init();
    return () => {
      active = false;
    };
  }, []);

  const refreshWorkspaceData = useCallback(async () => {
    if (!profile) return;
    try {
      const [c, ct, favs, blk] = await Promise.all([
        fetchUserChats(),
        fetchContacts(),
        fetchFavouritesApi().catch(() => []),
        fetchBlockedUsers(),
      ]);
      setChats(c);
      saveCachedChats(profile.uid, c);
      setContacts(ct);
      setFavourites(favs);
      setBlockedUsers(blk);
    } catch {
      // ignore transient errors
    }
  }, [profile?.uid]);

  const scheduleWorkspaceRefresh = useCallback(() => {
    if (refreshTimerRef.current) return;
    refreshTimerRef.current = window.setTimeout(() => {
      refreshTimerRef.current = null;
      void refreshWorkspaceData();
    }, 120);
  }, [refreshWorkspaceData]);

  useEffect(() => {
    if (!profile) return;
    void refreshWorkspaceData();
  }, [profile?.uid, refreshWorkspaceData]);

  useEffect(() => {
    if (!profile) return;

    const unsubAuthOk = wsClient.on('auth:ok', (data) => {
      const uids = Array.isArray(data.onlineUids) ? (data.onlineUids as string[]) : [];
      setOnlineUids(new Set(uids));
    });

    const unsubReconnected = wsClient.on('ws:reconnected', () => {
      if (profile?.uid) {
        void flushOfflineOutbox(profile.uid).then(() => {
          scheduleWorkspaceRefresh();
        });
      } else {
        scheduleWorkspaceRefresh();
      }
    });

    const unsubPresence = wsClient.on('presence:update', (data) => {
      const uid = String(data.uid || '');
      if (!uid) return;
      setOnlineUids((prev) => {
        const next = new Set(prev);
        if (data.isOnline) next.add(uid);
        else next.delete(uid);
        return next;
      });
    });

    const unsubMsg = wsClient.on('chat:message', (data) => {
      const senderId = String(data.senderId || '');
      const convId = String(data.convId || '');
      scheduleWorkspaceRefresh();
      if (senderId !== profile.uid && convId !== selectedConvId) {
        toneEngine.playMessageChime();
        const msg = data.message as { senderName?: string; text?: string } | undefined;
        void showNativeNotification(
          msg?.senderName || 'New Message',
          msg?.text || 'Sent you a message',
          `msg-${convId}`,
        );
      }
    });

    const unsubChatsRefresh = wsClient.on('chats:refresh', () => {
      scheduleWorkspaceRefresh();
    });

    const unsubReceipt = wsClient.on('chat:receipt', () => {
      scheduleWorkspaceRefresh();
    });

    const unsubSync = wsClient.on('chat:sync', (data) => {
      if (data.action === 'deleteForAll' || data.action === 'edit' || data.action === 'pin') {
        scheduleWorkspaceRefresh();
      }
    });

    const unsubUserUpdated = wsClient.on('user:updated', (data) => {
      const updated = data.user as UserProfile | undefined;
      if (updated && updated.uid === profile.uid) {
        setProfile(updated);
        if (updated.themePreference === 'dark' || updated.themePreference === 'light') {
          setDarkMode(updated.themePreference === 'dark');
        }
        if (updated.chatAppearance) {
          saveChatAppearance(updated.chatAppearance, updated.uid);
        }
      }
      scheduleWorkspaceRefresh();
    });

    const unsubSiteConfig = wsClient.on('site:config-updated', (data) => {
      const cfg = data.siteConfig as SiteConfig | undefined;
      if (cfg) setSiteConfig(cfg);
    });

    const unsubNotif = wsClient.on('notification:new', () => {
      scheduleWorkspaceRefresh();
    });

    const unsubCallOffer = wsClient.on('call:offer', (data) => {
      setActiveCall((curr) => {
        if (curr) {
          wsClient.send({
            event: 'call:busy',
            callId: data.callId,
            targetUid: data.callerId,
          });
          return curr;
        }
        return {
          callId: String(data.callId),
          direction: 'incoming',
          callType: data.callType === 'video' ? 'video' : 'voice',
          peerUid: String(data.callerId),
          peerName: String(data.callerName || 'Member'),
          peerPhoto: String(data.callerPhoto || ''),
          convId: String(data.convId || ''),
          remoteOfferSdp: data.sdp as RTCSessionDescriptionInit,
        };
      });
    });

    const unsubGroupOffer = wsClient.on('call:group-offer', (data) => {
      const callId = String(data.callId || '');
      const convId = String(data.convId || '');
      const callType = data.callType === 'video' ? 'video' : 'voice';
      const groupTitle = String(data.groupTitle || 'Group Call');
      const groupPhoto = String(data.groupPhoto || '');
      if (!callId || !convId) return;

      setActiveGroupCall({
        callId,
        convId,
        callType,
        groupTitle,
        groupPhoto,
      });

      setActiveCall((curr) => {
        if (curr) return curr;
        return {
          callId,
          direction: 'incoming',
          callType,
          peerUid: String(data.hostUid || 'group'),
          peerName: String(data.hostName || groupTitle),
          peerPhoto: groupPhoto || String(data.hostPhoto || ''),
          convId,
          isGroupCall: true,
          isGroupHost: false,
          groupTitle,
          groupPhoto,
        };
      });
    });

    const unsubGroupEnd = wsClient.on('call:group-end', (data) => {
      const callId = String(data.callId || '');
      setActiveGroupCall((curr) => (curr && curr.callId === callId ? null : curr));
    });

    const unsubAnn = wsClient.on('platform:announcement', (data) => {
      const ann: Announcement = {
        id: String(data.id || safeRandomUUID()),
        title: String(data.title || 'Announcement'),
        body: String(data.body || ''),
        type: (data.type as Announcement['type']) || 'announcement',
        targetAudience: (data.targetAudience as Announcement['targetAudience']) || 'all',
        createdBy: String(data.createdBy || 'admin'),
        createdAt: Number(data.createdAt || Date.now()),
      };
      setAnnouncements((prev) => [ann, ...prev.filter((a) => a.id !== ann.id)]);
      setLiveBanner({ title: ann.title, body: ann.body });
    });

    const pullPendingIncomingCalls = async () => {
      if (activeCallRef.current) return;
      try {
        const pending = await pollPendingCallsApi();
        if (!Array.isArray(pending?.offers) || pending.offers.length === 0) return;
        const latest = pending.offers[pending.offers.length - 1];
        const offerData = (latest?.offer || {}) as Record<string, unknown>;
        const callId = String(offerData.callId || '');
        if (!callId) return;

        const cands: RTCIceCandidateInit[] = Array.isArray(latest?.candidates)
          ? latest.candidates
              .map((c) => c?.candidate as RTCIceCandidateInit | undefined)
              .filter((c): c is RTCIceCandidateInit => Boolean(c && typeof c === 'object'))
          : [];

        if (offerData.event === 'call:group-offer') {
          const convId = String(offerData.convId || '');
          const callType = offerData.callType === 'video' ? 'video' : 'voice';
          const groupTitle = String(offerData.groupTitle || 'Group Call');
          const groupPhoto = String(offerData.groupPhoto || '');
          setActiveGroupCall({ callId, convId, callType, groupTitle, groupPhoto });
          setActiveCall((curr) =>
            curr
              ? curr
              : {
                  callId,
                  direction: 'incoming',
                  callType,
                  peerUid: String(offerData.hostUid || 'group'),
                  peerName: String(offerData.hostName || groupTitle),
                  peerPhoto: groupPhoto || String(offerData.hostPhoto || ''),
                  convId,
                  isGroupCall: true,
                  isGroupHost: false,
                  groupTitle,
                  groupPhoto,
                  initialIceCandidates: cands,
                },
          );
          return;
        }

        const callerId = String(offerData.callerId || '');
        if (!callerId || callerId === profile.uid) return;
        setActiveCall((curr) =>
          curr
            ? curr
            : {
                callId,
                direction: 'incoming',
                callType: offerData.callType === 'video' ? 'video' : 'voice',
                peerUid: callerId,
                peerName: String(offerData.callerName || 'Member'),
                peerPhoto: String(offerData.callerPhoto || ''),
                convId: String(offerData.convId || ''),
                remoteOfferSdp: offerData.sdp as RTCSessionDescriptionInit,
                initialIceCandidates: cands,
              },
        );
      } catch {
        // ignore transient polling failure
      }
    };

    void pullPendingIncomingCalls();

    const onVisibilityPullCalls = () => {
      if (document.visibilityState === 'visible') {
        void pullPendingIncomingCalls();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityPullCalls);

    const pendingCallPoll = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      if (!activeCallRef.current) {
        void pullPendingIncomingCalls();
      }
    }, 2000);

    const fallbackPoll = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      if (!wsClient.connected) {
        void wsClient.connect();
        scheduleWorkspaceRefresh();
      }
    }, 4000);

    return () => {
      clearInterval(pendingCallPoll);
      clearInterval(fallbackPoll);
      document.removeEventListener('visibilitychange', onVisibilityPullCalls);
      if (refreshTimerRef.current) {
        clearTimeout(refreshTimerRef.current);
        refreshTimerRef.current = null;
      }
      unsubAuthOk();
      unsubReconnected();
      unsubPresence();
      unsubMsg();
      unsubChatsRefresh();
      unsubReceipt();
      unsubSync();
      unsubUserUpdated();
      unsubSiteConfig();
      unsubNotif();
      unsubCallOffer();
      unsubGroupOffer();
      unsubGroupEnd();
      unsubAnn();
    };
  }, [profile?.uid, selectedConvId, refreshWorkspaceData, scheduleWorkspaceRefresh]);

  const blockedUids = useMemo(() => new Set(blockedUsers.map((b) => b.blockedUid)), [blockedUsers]);
  const favSet = useMemo(() => new Set(favourites), [favourites]);
  const lockedChats = useMemo(() => chats.filter((c) => Boolean(c.locked)), [chats]);
  const unreadChatsCount = chats.reduce(
    (acc, c) => acc + ((c.unreadCount || 0) > 0 && !c.archived && !c.locked ? 1 : 0),
    0,
  );
  const archivedCount = chats.filter((c) => c.archived && !c.locked).length;
  const lockedCount = lockedChats.length;

  const isFounder = profile?.role === 'founder';
  const hasAdminAccess = isFounder || profile?.role === 'admin';

  const customLists = useMemo(() => profile?.customLists || [], [profile?.customLists]);
  const hasStartedUserChat = useMemo(
    () =>
      chats.some(
        (c) =>
          c.peerUid !== 'meetyou_official' &&
          c.peerNumber !== '0000000000' &&
          !c.isOfficialSystemAccount,
      ),
    [chats],
  );

  const filteredChats = useMemo(() => {
    const q = sidebarSearch.trim().toLowerCase();
    const digits = q.replace(/\D/g, '');
    const activeCustomList = customLists.find((l) => l.id === chatFilter);
    const listSet = activeCustomList ? new Set(activeCustomList.convIds) : null;

    return chats
      .filter((c) => {
        if (chatFilter === 'locked') return Boolean(c.locked);
        if (c.locked) return false;
        if (chatFilter === 'archived') return Boolean(c.archived);
        if (c.archived) return false;
        if (chatFilter === 'unread') return (c.unreadCount || 0) > 0;
        if (chatFilter === 'groups') return c.type === 'group';
        if (chatFilter === 'favourites') return Boolean(c.peerUid && favSet.has(c.peerUid));
        if (listSet) return listSet.has(c.convId);
        return true;
      })
      .filter((c) => {
        if (!q) return true;
        if (c.title.toLowerCase().includes(q)) return true;
        if (digits && c.peerNumber?.includes(digits)) return true;
        return false;
      });
  }, [chats, chatFilter, favSet, customLists, sidebarSearch]);

  const handleToggleDarkMode = () => {
    setDarkMode((prev) => {
      const next = !prev;
      if (profile) {
        void updateMyProfile({ themePreference: next ? 'dark' : 'light' })
          .then(setProfile)
          .catch(() => {});
      }
      return next;
    });
  };

  const resetLockModalFields = () => {
    setLockCurrentPin('');
    setLockPinInput('');
    setLockPinConfirm('');
    setLockPinError(null);
    setLockSubmitting(false);
  };

  const handleOpenLockedVault = () => {
    setShowChatsMenu(false);
    if (!profile?.hasChatLockPin) {
      resetLockModalFields();
      setLockModal({ mode: 'create', pendingAction: 'open_vault' });
      return;
    }
    if (lockedVaultUnlocked) {
      setChatFilter('locked');
      return;
    }
    resetLockModalFields();
    setLockModal({ mode: 'verify_vault', pendingAction: 'open_vault' });
  };

  const handleRequestToggleLockChat = async (convId: string, currentlyLocked: boolean, title: string) => {
    if (!profile) return;
    if (!currentlyLocked) {
      if (!profile.hasChatLockPin) {
        resetLockModalFields();
        setLockModal({ mode: 'create', convId, title, pendingAction: 'lock_chat' });
        return;
      }
      try {
        await updateChatPrefsApi(convId, { locked: true });
        if (selectedConvId === convId && chatFilter !== 'locked') {
          setSelectedConvId('');
        }
        await refreshWorkspaceData();
        setLiveBanner({
          title: 'Chat Locked',
          body: `${title} moved to your private Locked chats page.`,
        });
      } catch (err) {
        setLiveBanner({
          title: 'Lock Failed',
          body: err instanceof Error ? err.message : 'Unable to lock chat.',
        });
      }
      return;
    }

    resetLockModalFields();
    setLockModal({ mode: 'unlock_chat', convId, title });
  };

  const openChatWithLockCheck = (chat: UserChatPointer, openInfo = false) => {
    if (chat.locked && !lockedVaultUnlocked) {
      resetLockModalFields();
      setLockModal({ mode: 'verify_vault', convId: chat.convId, title: chat.title, pendingAction: 'open_vault' });
      return;
    }
    setSwipedConvId('');
    setSelectedConvId(chat.convId);
    if (openInfo) setOpenInfoConvId(chat.convId);
  };

  const handleSubmitChatLockModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !lockModal) return;
    const pin = lockPinInput.replace(/\D/g, '');
    if (!/^\d{4}$/.test(pin)) {
      setLockPinError('Passcode must be exactly 4 digits.');
      return;
    }

    if (lockModal.mode === 'create' || lockModal.mode === 'change') {
      if (pin !== lockPinConfirm.replace(/\D/g, '')) {
        setLockPinError('The two 4-digit passcodes do not match.');
        return;
      }
    }

    setLockSubmitting(true);
    setLockPinError(null);
    try {
      if (lockModal.mode === 'create') {
        const res = await chatLockPinApi({ action: 'setup', pin });
        setProfile(res.user);
        setLockedVaultUnlocked(true);
        if (lockModal.pendingAction === 'lock_chat' && lockModal.convId) {
          await updateChatPrefsApi(lockModal.convId, { locked: true });
          if (selectedConvId === lockModal.convId) setSelectedConvId('');
          await refreshWorkspaceData();
          setLiveBanner({
            title: 'Passcode Created & Chat Locked',
            body: `${lockModal.title || 'Chat'} is now hidden in Locked chats.`,
          });
        } else {
          setChatFilter('locked');
        }
        setLockModal(null);
        return;
      }

      if (lockModal.mode === 'change') {
        const currentPin = lockCurrentPin.replace(/\D/g, '');
        if (!/^\d{4}$/.test(currentPin)) {
          setLockPinError('Enter your current 4-digit passcode.');
          setLockSubmitting(false);
          return;
        }
        const res = await chatLockPinApi({ action: 'change', pin, currentPin });
        setProfile(res.user);
        setLockModal(null);
        setLiveBanner({ title: 'Passcode Updated', body: 'Your 4-digit Locked chats passcode has been updated.' });
        return;
      }

      if (lockModal.mode === 'verify_vault') {
        await chatLockPinApi({ action: 'verify', pin });
        setLockedVaultUnlocked(true);
        const convId = lockModal.convId;
        setLockModal(null);
        setChatFilter('locked');
        if (convId) setSelectedConvId(convId);
        return;
      }

      if (lockModal.mode === 'unlock_chat' && lockModal.convId) {
        await chatLockPinApi({ action: 'verify', pin });
        await updateChatPrefsApi(lockModal.convId, { locked: false });
        await refreshWorkspaceData();
        setLockModal(null);
        setLiveBanner({
          title: 'Chat Unlocked',
          body: `${lockModal.title || 'Chat'} returned to your main Chats list.`,
        });
      }
    } catch (err) {
      setLockPinError(err instanceof Error ? err.message : 'Passcode check failed.');
    } finally {
      setLockSubmitting(false);
    }
  };

  const handleCreateCustomList = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    const clean = newListName.trim().slice(0, 32);
    if (!clean) return;
    const nextList: CustomChatList = {
      id: `lst_${Date.now().toString(36)}`,
      name: clean,
      convIds: [],
    };
    try {
      const updated = await updateMyProfile({ customLists: [...(profile.customLists || []), nextList] });
      setProfile(updated);
      setChatFilter(nextList.id);
      setNewListName('');
      setShowCreateListModal(false);
    } catch (err) {
      setLiveBanner({
        title: 'Unable to Create List',
        body: err instanceof Error ? err.message : 'Please try again.',
      });
    }
  };

  const handleToggleChatInList = async (listId: string, convId: string) => {
    if (!profile) return;
    const nextLists = (profile.customLists || []).map((lst) => {
      if (lst.id !== listId) return lst;
      const exists = lst.convIds.includes(convId);
      return {
        ...lst,
        convIds: exists ? lst.convIds.filter((id) => id !== convId) : [...lst.convIds, convId],
      };
    });
    try {
      const updated = await updateMyProfile({ customLists: nextLists });
      setProfile(updated);
    } catch (err) {
      setLiveBanner({
        title: 'Unable to Update List',
        body: err instanceof Error ? err.message : 'Please try again.',
      });
    }
  };

  if (booting) {
    return (
      <div className="min-h-app-screen flex items-center justify-center bg-white dark:bg-[#0B1929]">
        <BrandLogo
          size="lg"
          appName={siteConfig.appName}
          logoUrl={siteConfig.logoUrl}
          accentColor={siteConfig.accentColor}
        />
      </div>
    );
  }

  if (!profile) {
    return (
      <AuthScreen
        darkMode={darkMode}
        onToggleDarkMode={handleToggleDarkMode}
        siteConfig={siteConfig}
        pendingInvite={pendingInvite}
        suspendedNotice={suspendedNotice}
        initialAdminView={openAdminOnAuth}
        onClearSuspendedNotice={() => setSuspendedNotice(null)}
        onAuthenticated={(user, cfg, openAdmin) => {
          setOpenAdminOnAuth(false);
          setSuspendedNotice(null);
          setSiteConfig(cfg);
          setProfile(user);
          void prefetchRtcConfig();
          if (user.themePreference === 'dark' || user.themePreference === 'light') {
            setDarkMode(user.themePreference === 'dark');
          }
          if (user.chatAppearance) {
            saveChatAppearance(user.chatAppearance, user.uid);
          }
          if (openAdmin && (user.role === 'founder' || user.role === 'admin')) {
            setNav('admin');
          } else {
            setNav('chats');
          }
        }}
      />
    );
  }

  if (profile.accountStatus === 'suspended' || profile.accountStatus === 'banned') {
    return (
      <AuthScreen
        darkMode={darkMode}
        onToggleDarkMode={handleToggleDarkMode}
        siteConfig={siteConfig}
        pendingInvite={pendingInvite}
        suspendedNotice={{
          accountStatus: profile.accountStatus,
          reason: profile.suspensionReason || 'This account cannot use MEET YOU right now.',
          identifier: profile.privateNumber,
        }}
        onClearSuspendedNotice={async () => {
          try {
            await logoutAccount();
          } catch {
            // Ensure local session clears even if offline
          } finally {
            clearAdminReturnToken();
            setAdminReturnSession(null);
            wsClient.disconnect();
            setProfile(null);
            setSuspendedNotice(null);
          }
        }}
        onAuthenticated={(user, cfg, openAdmin) => {
          setSuspendedNotice(null);
          setSiteConfig(cfg);
          setProfile(user);
          if (openAdmin && (user.role === 'founder' || user.role === 'admin')) {
            setNav('admin');
          } else {
            setNav('chats');
          }
        }}
      />
    );
  }

  if (siteConfig.maintenanceMode && !hasAdminAccess) {
    const appName = siteConfig.appName || 'MEET YOU';
    const accent = siteConfig.accentColor || '#0284C7';
    const secretTapThreshold = Math.max(3, Math.min(50, siteConfig.adminSecretTapCount || 15));
    const secretTapTarget = siteConfig.adminSecretTapTarget || 'app_name';
    const isTapTarget = (target: NonNullable<SiteConfig['adminSecretTapTarget']>) => secretTapTarget === target;

    const handleMaintenanceSecretTap = () => {
      maintenanceTapRef.current += 1;
      if (maintenanceTapTimerRef.current) clearTimeout(maintenanceTapTimerRef.current);
      if (maintenanceTapRef.current >= secretTapThreshold) {
        maintenanceTapRef.current = 0;
        void logoutAccount().catch(() => {});
        clearAdminReturnToken();
        setAdminReturnSession(null);
        wsClient.disconnect();
        setOpenAdminOnAuth(true);
        setProfile(null);
        return;
      }
      maintenanceTapTimerRef.current = window.setTimeout(() => {
        maintenanceTapRef.current = 0;
      }, 4000);
    };

    return (
      <div className="min-h-app-screen flex flex-col bg-[#F4F6F8] dark:bg-[#0D1B2A] text-[#102A43] dark:text-white transition-colors">
        <header className="px-5 pt-4 flex items-center justify-between shrink-0">
          <button
            type="button"
            onClick={async () => {
              await logoutAccount().catch(() => {});
              clearAdminReturnToken();
              setAdminReturnSession(null);
              wsClient.disconnect();
              setOpenAdminOnAuth(false);
              setProfile(null);
            }}
            className="min-h-[44px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#102A43] text-xs font-semibold text-[#102A43] dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#16324F]"
          >
            Sign out &amp; switch account
          </button>

          <button
            type="button"
            onClick={handleToggleDarkMode}
            aria-label="Toggle theme"
            className="min-w-[44px] min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#102A43] flex items-center justify-center text-[#102A43] dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#16324F]"
          >
            {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        </header>

        <main className="flex-1 flex flex-col items-center justify-center px-6 py-6">
          <div className="w-full max-w-md bg-white dark:bg-[#111B21] border border-slate-200 dark:border-slate-800 rounded-3xl p-7 sm:p-9 text-center space-y-5 shadow-lg">
            <div className="flex flex-col items-center gap-3">
              <div
                onClick={isTapTarget('logo') ? handleMaintenanceSecretTap : undefined}
                className={isTapTarget('logo') ? 'cursor-pointer select-none active:scale-95 transition-transform' : 'select-none'}
              >
                <BrandLogo
                  size="lg"
                  showWordmark={false}
                  logoUrl={siteConfig.logoUrl}
                  appName={appName}
                  accentColor={accent}
                />
              </div>
              <button
                type="button"
                onClick={isTapTarget('app_name') ? handleMaintenanceSecretTap : undefined}
                style={{ color: darkMode ? '#87CEEB' : accent }}
                className="font-display text-2xl font-extrabold tracking-tight select-none focus:outline-none"
              >
                {appName}
              </button>
            </div>

            <div className="space-y-3">
              <button
                type="button"
                onClick={isTapTarget('maintenance_badge') ? handleMaintenanceSecretTap : undefined}
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-amber-500/15 border border-amber-500/30 text-amber-700 dark:text-amber-300 text-xs font-semibold select-none"
              >
                <Lock className="w-3.5 h-3.5" />
                <span>Scheduled Maintenance</span>
              </button>

              <h1
                onClick={isTapTarget('headline') ? handleMaintenanceSecretTap : undefined}
                style={{ textWrap: 'balance' }}
                className="font-display text-2xl font-bold text-[#102A43] dark:text-white leading-tight select-none"
              >
                {siteConfig.maintenanceTitle?.trim() || `${appName} is Under Maintenance`}
              </h1>

              <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                {siteConfig.maintenanceMessage ||
                  `${appName} is undergoing planned infrastructure upgrades. Your chats and media remain safely preserved and service will resume shortly.`}
              </p>
            </div>

            <div className="pt-2 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
              Service will automatically unlock as soon as maintenance finishes.
            </div>
          </div>
        </main>

        <footer
          onClick={isTapTarget('footer') ? handleMaintenanceSecretTap : undefined}
          className="pb-5 px-6 text-center text-[11px] text-slate-400 select-none"
        >
          {siteConfig.footerText || `${appName} Communication Platform`}
        </footer>
      </div>
    );
  }

  const startCall = (
    peer: { uid: string; name: string; photo?: string },
    callType: 'voice' | 'video',
    convId?: string,
  ) => {
    if (peer.uid === profile?.uid || convId === `dm_${profile?.uid}_${profile?.uid}`) {
      setLiveBanner({
        title: 'Saved Messages',
        body: 'Voice and video calls are disabled in Saved Messages.',
      });
      return;
    }
    if (siteConfig.allowCalls === false && !hasAdminAccess) {
      setLiveBanner({
        title: 'Calls Temporarily Disabled',
        body: 'Voice and video calling is currently paused by platform administration.',
      });
      return;
    }
    setActiveCall({
      callId: createCallId(),
      direction: 'outgoing',
      callType,
      peerUid: peer.uid,
      peerName: peer.name,
      peerPhoto: peer.photo,
      convId,
    });
  };

  const startGroupCall = (
    group: { convId: string; title: string; photoURL?: string; participantUids: string[] },
    callType: 'voice' | 'video',
  ) => {
    if (siteConfig.allowCalls === false && !hasAdminAccess) {
      setLiveBanner({
        title: 'Calls Temporarily Disabled',
        body: 'Voice and video calling is currently paused by platform administration.',
      });
      return;
    }
    const callId = createCallId();
    setActiveGroupCall({
      callId,
      convId: group.convId,
      callType,
      groupTitle: group.title,
      groupPhoto: group.photoURL,
      participantCount: group.participantUids.length,
    });
    setActiveCall({
      callId,
      direction: 'outgoing',
      callType,
      peerUid: group.convId,
      peerName: group.title,
      peerPhoto: group.photoURL,
      convId: group.convId,
      isGroupCall: true,
      isGroupHost: true,
      groupTitle: group.title,
      groupPhoto: group.photoURL,
      participantUids: group.participantUids,
    });
  };

  const handleJoinGroupCall = (call: {
    callId: string;
    convId: string;
    callType: 'voice' | 'video';
    groupTitle: string;
    groupPhoto?: string;
  }) => {
    setActiveCall({
      callId: call.callId,
      direction: 'outgoing',
      callType: call.callType,
      peerUid: call.convId,
      peerName: call.groupTitle,
      peerPhoto: call.groupPhoto,
      convId: call.convId,
      isGroupCall: true,
      isGroupHost: false,
      groupTitle: call.groupTitle,
      groupPhoto: call.groupPhoto,
    });
  };

  const navLabels = siteConfig.navLabels || {
    updates: 'Contacts',
    calls: 'Calls',
    chats: 'Chats',
    settings: 'Settings',
  };
  const contactsLabel =
    navLabels.updates === 'Updates' || navLabels.updates === 'Groups'
      ? 'Contacts'
      : navLabels.updates || 'Contacts';

  const handleSharePrivateNumberCard = async () => {
    if (!profile) return;
    const formatted = formatPrivateNumber(profile.privateNumber);
    const inviteUrl = `${window.location.origin}/?invite=${profile.privateNumber}&ref=${encodeURIComponent(profile.displayName)}`;
    const shareText = `Add me on ${siteConfig.appName || 'MEET YOU'} with my Private Number: ${formatted}`;
    if (navigator.share) {
      try {
        await navigator.share({
          title: `${profile.displayName} · ${siteConfig.appName || 'MEET YOU'}`,
          text: shareText,
          url: inviteUrl,
        });
        return;
      } catch {
        // fallback to clipboard
      }
    }
    await safeCopyText(`${shareText}\n${inviteUrl}`);
    setMethodsCopied('Private Number & invite link copied');
    setTimeout(() => setMethodsCopied(null), 2000);
  };

  // Bottom tabs: Contacts, Calls, Chats, Settings
  const mobileTabs: Array<{ id: MainNav; label: string; badge?: number; icon: React.ReactNode }> = [
    { id: 'contacts', label: appLang === 'en' ? contactsLabel : tr(appLang, 'contacts'), icon: <Contact2 className="w-5 h-5" /> },
    { id: 'calls', label: appLang === 'en' ? (navLabels.calls || 'Calls') : tr(appLang, 'calls'), icon: <Phone className="w-5 h-5" /> },
    { id: 'chats', label: appLang === 'en' ? (navLabels.chats || 'Chats') : tr(appLang, 'chats'), badge: unreadChatsCount, icon: <MessageSquare className="w-5 h-5" /> },
    { id: 'settings', label: appLang === 'en' ? (navLabels.settings || 'Settings') : tr(appLang, 'settings'), icon: <SettingsIcon className="w-5 h-5" /> },
  ];

  const desktopRailItems: Array<{ id: MainNav; label: string; icon: React.ReactNode }> = [
    { id: 'chats', label: appLang === 'en' ? (navLabels.chats || 'Chats') : tr(appLang, 'chats'), icon: <MessageSquare className="w-5 h-5" /> },
    { id: 'contacts', label: appLang === 'en' ? contactsLabel : tr(appLang, 'contacts'), icon: <Contact2 className="w-5 h-5" /> },
    { id: 'calls', label: appLang === 'en' ? (navLabels.calls || 'Calls') : tr(appLang, 'calls'), icon: <Phone className="w-5 h-5" /> },
    { id: 'settings', label: appLang === 'en' ? (navLabels.settings || 'Settings') : tr(appLang, 'settings'), icon: <SettingsIcon className="w-5 h-5" /> },
  ];

  const showMobileChatPane = nav === 'chats' && Boolean(selectedConvId);

  return (
    <div className="h-app-screen w-full flex flex-col bg-white dark:bg-[#0B141A] overflow-hidden">
      {adminReturnSession && (
        <div className="px-4 py-2 bg-[#102A43] dark:bg-[#16324F] border-b border-[#0284C7]/40 text-white text-xs flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <ShieldCheck className="w-4 h-4 text-[#87CEEB] shrink-0" />
            <span className="truncate font-medium">
              Viewing as <strong>{profile.displayName}</strong>
              {profile.isOfficialSystemAccount ? ' (Official MEET YOU Account)' : ''}
            </span>
          </div>
          <button
            type="button"
            disabled={returningToAdmin}
            onClick={async () => {
              setReturningToAdmin(true);
              try {
                const restored = await restoreAdminReturnSession();
                if (restored) {
                  setSiteConfig(restored.siteConfig);
                  setProfile(restored.user);
                  setSelectedConvId('');
                  setAdminReturnSession(null);
                  wsClient.disconnect();
                  void wsClient.connect(getSessionToken() || undefined);
                  setNav('admin');
                }
              } catch (err) {
                setLiveBanner({
                  title: 'Return Failed',
                  body: err instanceof Error ? err.message : 'Unable to return to Founder Admin.',
                });
              } finally {
                setReturningToAdmin(false);
              }
            }}
            className="px-3 py-1 rounded-full bg-[#0284C7] hover:bg-[#0369A1] text-white text-[11px] font-semibold shrink-0 disabled:opacity-60"
          >
            {returningToAdmin ? 'Returning...' : `Return to ${adminReturnSession.label}`}
          </button>
        </div>
      )}
      {siteConfig.customBannerText && (
        <div
          style={{ backgroundColor: siteConfig.accentColor }}
          className="px-4 py-1.5 text-white text-xs font-medium text-center shrink-0"
        >
          {siteConfig.customBannerText}
        </div>
      )}
      {liveBanner && (
        <div className="px-4 py-2 bg-[#102A43] dark:bg-[#87CEEB] text-white dark:text-[#102A43] text-xs flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <Megaphone className="w-4 h-4 shrink-0" />
            <span className="font-semibold truncate">{liveBanner.title}:</span>
            <span className="truncate">{liveBanner.body}</span>
          </div>
          <button type="button" onClick={() => setLiveBanner(null)}>
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
      {pendingInvite && pendingInvite.number !== profile.privateNumber && (
        <div className="px-4 py-2 bg-[#EAF7FC] dark:bg-[#16324F] border-b border-[#87CEEB]/30 text-[#102A43] dark:text-white text-xs flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <ShieldCheck className="w-4 h-4 text-[#0284C7] dark:text-[#87CEEB] shrink-0" />
            <span className="truncate">
              Invite from <strong>{pendingInvite.refName || 'a friend'}</strong> (
              <span className="font-mono-tabular">{formatPrivateNumber(pendingInvite.number)}</span>)
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={connectingInvite}
              onClick={async () => {
                setConnectingInvite(true);
                try {
                  const inviter = await lookupUserByNumberApi(pendingInvite.number);
                  if (!inviter) {
                    setLiveBanner({
                      title: 'Invite Unavailable',
                      body: `No active account found for ${formatPrivateNumber(pendingInvite.number)}.`,
                    });
                  } else {
                    const cid = await createOrOpenDirectChatApi(inviter.uid);
                    await refreshWorkspaceData();
                    setSelectedConvId(cid);
                    setNav('chats');
                  }
                  setPendingInvite(null);
                  try {
                    sessionStorage.removeItem('meetyou_pending_invite');
                  } catch {
                    // ignore
                  }
                } catch (err) {
                  setLiveBanner({
                    title: 'Unable to Connect',
                    body: err instanceof Error ? err.message : 'Please try entering the number in New Chat.',
                  });
                } finally {
                  setConnectingInvite(false);
                }
              }}
              className="px-3 py-1 rounded-full bg-[#0284C7] text-white text-[11px] font-semibold disabled:opacity-60"
            >
              {connectingInvite ? 'Opening...' : 'Open Chat'}
            </button>
            <button
              type="button"
              onClick={() => {
                setPendingInvite(null);
                try {
                  sessionStorage.removeItem('meetyou_pending_invite');
                } catch {
                  // ignore
                }
              }}
              aria-label="Dismiss invite"
              className="p-1 text-slate-500 hover:text-slate-700 dark:text-slate-300"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* Desktop Telegram-Style Frosted Navigation Rail */}
        <nav
          aria-label="Primary navigation"
          className="hidden md:flex flex-col items-center justify-between w-[72px] py-4 bg-white/95 dark:bg-[#17212B]/95 backdrop-blur-2xl border-r border-slate-200/80 dark:border-white/10 shrink-0"
        >
          <div className="flex flex-col items-center gap-5 w-full">
            <BrandLogo
              size="sm"
              showWordmark={false}
              appName={siteConfig.appName}
              logoUrl={siteConfig.logoUrl}
              accentColor={siteConfig.accentColor}
            />
            <div className="flex flex-col items-center gap-1.5 w-full px-1.5">
              {desktopRailItems.map((item) => {
                const isActive = nav === item.id;
                const badgeCount = item.id === 'chats' ? unreadChatsCount : 0;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setNav(item.id)}
                    title={item.label}
                    className={`relative w-full min-h-[52px] py-1.5 rounded-xl flex flex-col items-center justify-center gap-1 transition-colors ${
                      isActive
                        ? 'text-[#007AFF] dark:text-[#50A8EB]'
                        : 'text-[#8E8E93] dark:text-[#788A99] hover:text-[#102A43] dark:hover:text-white hover:bg-slate-100/70 dark:hover:bg-white/5'
                    }`}
                  >
                    {isActive && (
                      <span
                        aria-hidden="true"
                        className="absolute left-0 top-2.5 bottom-2.5 w-[3px] rounded-r-full bg-[#007AFF] dark:bg-[#50A8EB]"
                      />
                    )}
                    <div className="relative flex items-center justify-center">
                      {item.icon}
                      {badgeCount > 0 && (
                        <span className="absolute -top-1.5 -right-2.5 min-w-[17px] h-[17px] px-1 rounded-full bg-[#007AFF] dark:bg-[#50A8EB] text-white text-[9.5px] font-bold flex items-center justify-center font-mono-tabular shadow-xs">
                          {badgeCount}
                        </span>
                      )}
                    </div>
                    <span className={`text-[10px] leading-none tracking-tight ${isActive ? 'font-bold' : 'font-medium'}`}>
                      {item.label}
                    </span>
                  </button>
                );
              })}
              {hasAdminAccess && (
                <button
                  type="button"
                  onClick={() => setNav('admin')}
                  title={isFounder ? 'Founder God Console' : 'Admin Console'}
                  className={`relative w-full min-h-[52px] py-1.5 rounded-xl flex flex-col items-center justify-center gap-1 transition-colors ${
                    nav === 'admin'
                      ? 'text-[#007AFF] dark:text-[#50A8EB]'
                      : 'text-[#8E8E93] dark:text-[#788A99] hover:text-[#007AFF] dark:hover:text-[#50A8EB] hover:bg-slate-100/70 dark:hover:bg-white/5'
                  }`}
                >
                  {nav === 'admin' && (
                    <span
                      aria-hidden="true"
                      className="absolute left-0 top-2.5 bottom-2.5 w-[3px] rounded-r-full bg-[#007AFF] dark:bg-[#50A8EB]"
                    />
                  )}
                  <ShieldCheck className="w-5 h-5" />
                  <span className={`text-[10px] leading-none tracking-tight ${nav === 'admin' ? 'font-bold' : 'font-medium'}`}>
                    God Mode
                  </span>
                </button>
              )}
            </div>
          </div>

          <div className="flex flex-col items-center gap-2.5">
            <button
              type="button"
              onClick={handleToggleDarkMode}
              title="Toggle theme"
              className="w-11 h-11 rounded-full hover:bg-slate-100 dark:hover:bg-white/10 text-[#8E8E93] dark:text-[#788A99] hover:text-[#102A43] dark:hover:text-white flex items-center justify-center transition-colors"
            >
              {darkMode ? <Sun className="w-5 h-5" /> : <Moon className="w-5 h-5" />}
            </button>
            <button type="button" onClick={() => setNav('settings')} title={profile.displayName} className="rounded-full ring-2 ring-[#007AFF]/25 dark:ring-[#50A8EB]/30">
              <Avatar src={profile.photoURL} name={profile.displayName} size="sm" online />
            </button>
          </div>
        </nav>

        {/* CHATS LIST + PANE (matching IMG_6991) */}
        {nav === 'chats' && (
          <>
            <aside
              className={`relative ${
                showMobileChatPane ? 'hidden md:flex' : 'flex'
              } w-full md:w-[350px] lg:w-[380px] flex-col bg-white dark:bg-[#0B141A] border-r border-slate-200 dark:border-slate-800 shrink-0 h-full`}
            >
              {chatFilter === 'archived' || chatFilter === 'locked' ? (
                /* Dedicated Vault / Archived Subpage Header matching IMG_7019 */
                <div className="shrink-0 border-b border-slate-200 dark:border-slate-800/80">
                  <div className="px-4 py-3 flex items-center justify-between gap-2 relative">
                    <button
                      type="button"
                      onClick={() => {
                        setShowVaultSubMenu(false);
                        setChatFilter('all');
                      }}
                      aria-label="Back to Chats"
                      className="w-9 h-9 -ml-1 rounded-full flex items-center justify-center text-[#102A43] dark:text-white hover:bg-slate-100 dark:hover:bg-[#1C2A33]"
                    >
                      <ChevronLeft className="w-6 h-6" />
                    </button>
                    <h2 className="font-display text-base font-bold text-[#102A43] dark:text-white flex items-center gap-1.5">
                      {chatFilter === 'locked' && <Lock className="w-4 h-4 text-[#0284C7] dark:text-[#87CEEB]" />}
                      <span>{chatFilter === 'locked' ? 'Locked chats' : 'Archived'}</span>
                    </h2>
                    <div className="relative">
                      <button
                        type="button"
                        onClick={() => setShowVaultSubMenu((v) => !v)}
                        aria-label="Folder options"
                        className="w-9 h-9 rounded-full bg-[#F4F6F8] dark:bg-[#1C2A33] flex items-center justify-center text-[#102A43] dark:text-white"
                      >
                        <MoreHorizontal className="w-4.5 h-4.5" />
                      </button>
                      {showVaultSubMenu && (
                        <div className="absolute right-0 top-11 z-30 w-52 bg-white dark:bg-[#1C2A33] border border-slate-200 dark:border-slate-700 rounded-2xl shadow-lg p-1.5 space-y-1">
                          {chatFilter === 'locked' ? (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  setShowVaultSubMenu(false);
                                  resetLockModalFields();
                                  setLockModal({ mode: 'change' });
                                }}
                                className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-medium text-[#102A43] dark:text-white hover:bg-slate-100 dark:hover:bg-[#102A43]"
                              >
                                <KeyRound className="w-4 h-4 text-[#0284C7]" /> Change 4-digit passcode
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setShowVaultSubMenu(false);
                                  setLockedVaultUnlocked(false);
                                  setSelectedConvId('');
                                  setChatFilter('all');
                                }}
                                className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-medium text-amber-600 dark:text-amber-400 hover:bg-slate-100 dark:hover:bg-[#102A43]"
                              >
                                <Lock className="w-4 h-4" /> Lock & exit folder
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                setShowVaultSubMenu(false);
                                setChatFilter('all');
                              }}
                              className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-medium text-[#102A43] dark:text-white hover:bg-slate-100 dark:hover:bg-[#102A43]"
                            >
                              <ChevronLeft className="w-4 h-4 text-[#0284C7]" /> Back to Active Chats
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="px-6 pb-3 text-center text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                    {chatFilter === 'locked'
                      ? 'These chats are hidden from your main list and require your 4-digit passcode.'
                      : 'These chats stay archived when new messages are received.'}
                  </div>
                </div>
              ) : (
                /* Top utility bar matching IMG_6991 */
                <div className="px-4 pt-3 pb-2 space-y-2.5 shrink-0 relative">
                  <div className="flex items-center justify-between gap-2">
                    <div className="relative">
                      <button
                        type="button"
                        onClick={() => setShowChatsMenu((v) => !v)}
                        aria-label="Chats menu"
                        className="w-9 h-9 rounded-full bg-[#F4F6F8] dark:bg-[#1C2A33] flex items-center justify-center text-[#102A43] dark:text-white"
                      >
                        <MoreHorizontal className="w-4.5 h-4.5" />
                      </button>
                      {showChatsMenu && (
                        <div className="absolute left-0 top-11 z-30 w-56 bg-white dark:bg-[#1C2A33] border border-slate-200 dark:border-slate-700 rounded-2xl shadow-lg p-1.5 space-y-1">
                          <button
                            type="button"
                            onClick={() => {
                              setShowChatsMenu(false);
                              void createOrOpenDirectChatApi(profile.uid)
                                .then(async (cid) => {
                                  await refreshWorkspaceData();
                                  setSelectedConvId(cid);
                                })
                                .catch((err) =>
                                  setLiveBanner({
                                    title: 'Saved Messages',
                                    body: err instanceof Error ? err.message : 'Unable to open Saved Messages.',
                                  }),
                                );
                            }}
                            className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-medium text-[#102A43] dark:text-white hover:bg-slate-100 dark:hover:bg-[#102A43]"
                          >
                            <Bookmark className="w-4 h-4 text-[#0284C7]" /> Saved Messages
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setShowChatsMenu(false);
                              openStartChat('create-group');
                            }}
                            className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-medium text-[#102A43] dark:text-white hover:bg-slate-100 dark:hover:bg-[#102A43]"
                          >
                            <Users className="w-4 h-4 text-[#0284C7]" /> Create Group
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setShowChatsMenu(false);
                              setNav('contacts');
                            }}
                            className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-medium text-[#102A43] dark:text-white hover:bg-slate-100 dark:hover:bg-[#102A43]"
                          >
                            <Contact2 className="w-4 h-4 text-[#0284C7]" /> Contacts Directory
                          </button>
                          <button
                            type="button"
                            onClick={handleOpenLockedVault}
                            className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-xs font-medium text-[#102A43] dark:text-white hover:bg-slate-100 dark:hover:bg-[#102A43]"
                          >
                            <span className="flex items-center gap-2">
                              <Lock className="w-4 h-4 text-[#0284C7]" /> Locked chats
                            </span>
                            {lockedCount > 0 && (
                              <span className="text-[10px] font-mono-tabular px-1.5 py-0.5 rounded-full bg-[#EAF7FC] dark:bg-[#0C5E7B]/40 text-[#0284C7] dark:text-[#87CEEB]">
                                {lockedCount}
                              </span>
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setShowChatsMenu(false);
                              setChatFilter('archived');
                            }}
                            className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-xs font-medium text-[#102A43] dark:text-white hover:bg-slate-100 dark:hover:bg-[#102A43]"
                          >
                            <span className="flex items-center gap-2">
                              <Archive className="w-4 h-4 text-[#0284C7]" /> Archived Chats
                            </span>
                            {archivedCount > 0 && (
                              <span className="text-[10px] font-mono-tabular text-slate-400">{archivedCount}</span>
                            )}
                          </button>
                        </div>
                      )}
                    </div>

                    <div className="flex items-center gap-2">
                      {hasAdminAccess && (
                        <button
                          type="button"
                          onClick={() => setNav('admin')}
                          title="Founder God Console"
                          className="md:hidden w-9 h-9 rounded-full bg-[#EAF7FC] dark:bg-[#16324F] text-[#0284C7] dark:text-[#87CEEB] flex items-center justify-center"
                        >
                          <ShieldCheck className="w-4.5 h-4.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={handleToggleDarkMode}
                        title={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
                        className="md:hidden w-9 h-9 rounded-full bg-[#F4F6F8] dark:bg-[#1C2A33] flex items-center justify-center text-[#102A43] dark:text-white"
                      >
                        {darkMode ? <Sun className="w-4.5 h-4.5" /> : <Moon className="w-4.5 h-4.5" />}
                      </button>
                      <button
                        type="button"
                        onClick={() => openStartChat('menu')}
                        title="Start Chat"
                        className="w-9 h-9 rounded-full bg-[#0284C7] text-white flex items-center justify-center hover:opacity-95"
                      >
                        <Plus className="w-5 h-5" />
                      </button>
                    </div>
                  </div>

                  {/* Large Bold Chats Title */}
                  <h1 className="font-display text-3xl font-extrabold tracking-tight text-[#102A43] dark:text-white">
                    {tr(appLang, 'chats')}
                  </h1>

                  {/* Search Bar */}
                  <div className="relative">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={sidebarSearch}
                      onChange={(e) => setSidebarSearch(e.target.value)}
                      placeholder={tr(appLang, 'searchChats')}
                      className="w-full min-h-[40px] pl-10 pr-3 py-2 rounded-xl bg-[#F4F6F8] dark:bg-[#1C2A33] text-sm text-[#102A43] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#87CEEB]"
                    />
                  </div>

                  {/* Filter Bar: All | Unread | Groups | Favourites | Custom Lists | + */}
                  <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                    {(
                      [
                        { id: 'all', label: tr(appLang, 'all') },
                        { id: 'unread', label: tr(appLang, 'unread') },
                        { id: 'groups', label: tr(appLang, 'groups') },
                        { id: 'favourites', label: tr(appLang, 'favourites') },
                      ] as const
                    ).map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setChatFilter(f.id)}
                        className={`px-3.5 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition-colors ${
                          chatFilter === f.id
                            ? 'bg-[#EAF7FC] dark:bg-[#0C5E7B]/40 text-[#0284C7] dark:text-[#87CEEB]'
                            : 'bg-[#F4F6F8] dark:bg-[#1C2A33] text-slate-500 dark:text-slate-300'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                    {customLists.map((lst) => (
                      <button
                        key={lst.id}
                        type="button"
                        onClick={() => setChatFilter(lst.id)}
                        className={`px-3.5 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition-colors ${
                          chatFilter === lst.id
                            ? 'bg-[#EAF7FC] dark:bg-[#0C5E7B]/40 text-[#0284C7] dark:text-[#87CEEB]'
                            : 'bg-[#F4F6F8] dark:bg-[#1C2A33] text-slate-500 dark:text-slate-300'
                        }`}
                      >
                        {lst.name}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => setShowCreateListModal(true)}
                      title="Create list"
                      className="w-7 h-7 rounded-full bg-[#F4F6F8] dark:bg-[#1C2A33] text-slate-500 dark:text-slate-300 flex items-center justify-center shrink-0 hover:bg-[#EAF7FC] hover:text-[#0284C7]"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {(siteConfig.customFeatures || []).filter((f) => f.enabled && f.placement === 'chats_banner').map((feat) => (
                    <div
                      key={feat.id}
                      className="p-3 rounded-2xl bg-[#EAF7FC] dark:bg-[#16324F] border border-[#0284C7]/25 flex items-center justify-between gap-2.5"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 text-xs font-bold text-[#102A43] dark:text-white truncate">
                          {feat.badge && (
                            <span className="px-1.5 py-0.5 rounded bg-[#0284C7] text-white text-[9px] uppercase">
                              {feat.badge}
                            </span>
                          )}
                          <span className="truncate">{feat.title}</span>
                        </div>
                        <p className="text-[11px] text-slate-600 dark:text-slate-300 line-clamp-2 mt-0.5">
                          {feat.description}
                        </p>
                      </div>
                      {feat.ctaLabel && feat.ctaUrl && /^(https?:\/\/|\/)/i.test(feat.ctaUrl) && (
                        <a
                          href={feat.ctaUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-3 py-1.5 rounded-xl bg-[#0284C7] text-white text-[11px] font-semibold shrink-0"
                        >
                          {feat.ctaLabel}
                        </a>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {/* Chat Rows */}
              <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/60 pb-20 md:pb-4">
                {/* Locked Chats Folder Row (opens separate 4-digit passcode vault page) */}
                {chatFilter !== 'locked' && chatFilter !== 'archived' && lockedCount > 0 && (
                  <button
                    type="button"
                    onClick={handleOpenLockedVault}
                    className="w-full px-5 py-3 flex items-center justify-between gap-3 text-left hover:bg-[#F4F6F8] dark:hover:bg-[#1C2A33]/60"
                  >
                    <div className="flex items-center gap-4">
                      <Lock className="w-4.5 h-4.5 text-[#0284C7] dark:text-[#87CEEB]" />
                      <span className="text-sm font-semibold text-[#102A43] dark:text-slate-200">
                        Locked chats
                      </span>
                    </div>
                    <span className="text-xs font-mono-tabular font-semibold text-[#0284C7] dark:text-[#87CEEB]">
                      {lockedCount}
                    </span>
                  </button>
                )}

                {/* Archived Row matching IMG_6991 */}
                {chatFilter !== 'locked' && chatFilter !== 'archived' && archivedCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setChatFilter('archived')}
                    className="w-full px-5 py-3 flex items-center justify-between gap-3 text-left hover:bg-[#F4F6F8] dark:hover:bg-[#1C2A33]/60"
                  >
                    <div className="flex items-center gap-4">
                      <Archive className="w-4.5 h-4.5 text-slate-400" />
                      <span className="text-sm font-semibold text-slate-600 dark:text-slate-300">
                        Archived
                      </span>
                    </div>
                    <span className="text-xs font-mono-tabular text-[#0284C7] dark:text-[#87CEEB]">
                      {archivedCount}
                    </span>
                  </button>
                )}

                {filteredChats.length === 0 ? (
                  <div className="p-8 text-center space-y-3">
                    {chatFilter === 'locked' ? (
                      <>
                        <Lock className="w-9 h-9 mx-auto text-[#87CEEB]" />
                        <div className="text-sm font-semibold text-[#102A43] dark:text-white">No locked chats yet</div>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          Tap and hold any chat or open Contact info → Lock chat to hide it here behind your 4-digit passcode.
                        </p>
                      </>
                    ) : chatFilter === 'archived' ? (
                      <>
                        <Archive className="w-9 h-9 mx-auto text-[#87CEEB]" />
                        <div className="text-sm font-semibold text-[#102A43] dark:text-white">No archived chats</div>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          Swipe left on any conversation to archive it.
                        </p>
                      </>
                    ) : !hasStartedUserChat && chatFilter === 'all' && !sidebarSearch.trim() ? null : (
                      <>
                        <MessageSquare className="w-9 h-9 mx-auto text-[#87CEEB]" />
                        <div className="text-sm font-semibold text-[#102A43] dark:text-white">No conversations yet</div>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          Your 10-digit number is{' '}
                          <span className="font-mono-tabular font-semibold text-[#0284C7] dark:text-[#87CEEB]">
                            {formatPrivateNumber(profile.privateNumber)}
                          </span>
                          . Enter someone&apos;s 10-digit number to start chatting.
                        </p>
                        <button
                          type="button"
                          onClick={() => openStartChat('menu')}
                          className="px-4 py-2 rounded-xl bg-[#EAF7FC] dark:bg-[#16324F] text-[#0284C7] dark:text-[#87CEEB] text-xs font-semibold"
                        >
                          {tr(appLang, 'startChat')}
                        </button>
                      </>
                    )}
                  </div>
                ) : (
                  filteredChats.map((c) => {
                    const active = selectedConvId === c.convId;
                    const isSwiped = swipedConvId === c.convId;
                    const peerOnline = c.peerUid ? onlineUids.has(c.peerUid) : undefined;
                    const isLastOwn = c.lastMessageSenderId === profile.uid;
                    const isStickerSnippet = (c.lastMessageText || '').startsWith('Sticker');
                    const isDeletedSnippet = c.lastMessageText === 'This message was deleted';
                    let draftText = '';
                    if (!active && !(c.locked && !lockedVaultUnlocked) && draftVersion >= 0) {
                      draftText = (safeStorageGet(`meetyou_draft_${profile.uid}_${c.convId}`, 'local') || '').trim();
                    }
                    return (
                      <div key={c.convId} className="relative overflow-hidden">
                        {/* Revealed Swipe-Left Action Strip matching IMG_7009 (More, Delete, Archive) */}
                        <div className="absolute inset-y-0 right-0 flex items-stretch z-0">
                          <button
                            type="button"
                            onClick={() => {
                              setSwipedConvId('');
                              setActionSheetChat(c);
                            }}
                            className="w-[68px] bg-slate-600 dark:bg-[#2F3B43] text-white flex flex-col items-center justify-center gap-1 text-[11px] font-semibold"
                          >
                            <MoreHorizontal className="w-4.5 h-4.5" />
                            <span>More</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setSwipedConvId('');
                              setConfirmDeleteChat(c);
                            }}
                            className="w-[68px] bg-red-500 text-white flex flex-col items-center justify-center gap-1 text-[11px] font-semibold"
                          >
                            <Trash2 className="w-4.5 h-4.5" />
                            <span>Delete</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setSwipedConvId('');
                              void updateChatPrefsApi(c.convId, { archived: !c.archived })
                                .then(refreshWorkspaceData)
                                .catch((err) =>
                                  setLiveBanner({
                                    title: 'Action Failed',
                                    body: err instanceof Error ? err.message : 'Unable to update archive status.',
                                  }),
                                );
                            }}
                            className="w-[72px] bg-[#0284C7] text-white flex flex-col items-center justify-center gap-1 text-[11px] font-semibold"
                          >
                            <Archive className="w-4.5 h-4.5" />
                            <span>{c.archived ? 'Unarchive' : 'Archive'}</span>
                          </button>
                        </div>

                        {/* Foreground Sliding Chat Row */}
                        <div
                          onTouchStart={(e) => {
                            const t = e.touches[0];
                            if (touchRowRef.current.timer) clearTimeout(touchRowRef.current.timer);
                            const timer = window.setTimeout(() => {
                              touchRowRef.current.longPressed = true;
                              setActionSheetChat(c);
                            }, 500);
                            touchRowRef.current = {
                              convId: c.convId,
                              startX: t.clientX,
                              startY: t.clientY,
                              timer,
                              longPressed: false,
                            };
                          }}
                          onTouchMove={(e) => {
                            const t = e.touches[0];
                            const dx = t.clientX - touchRowRef.current.startX;
                            const dy = t.clientY - touchRowRef.current.startY;
                            if (Math.abs(dx) > 12 || Math.abs(dy) > 12) {
                              if (touchRowRef.current.timer) {
                                clearTimeout(touchRowRef.current.timer);
                                touchRowRef.current.timer = null;
                              }
                            }
                            if (dx < -40 && Math.abs(dx) > Math.abs(dy) * 1.3) {
                              setSwipedConvId(c.convId);
                            } else if (dx > 28 && isSwiped) {
                              setSwipedConvId('');
                            }
                          }}
                          onTouchEnd={() => {
                            if (touchRowRef.current.timer) {
                              clearTimeout(touchRowRef.current.timer);
                              touchRowRef.current.timer = null;
                            }
                          }}
                          onTouchCancel={() => {
                            if (touchRowRef.current.timer) {
                              clearTimeout(touchRowRef.current.timer);
                              touchRowRef.current.timer = null;
                            }
                            touchRowRef.current.longPressed = false;
                          }}
                          onContextMenu={(e) => {
                            e.preventDefault();
                            setActionSheetChat(c);
                          }}
                          onClick={() => {
                            if (touchRowRef.current.longPressed) {
                              touchRowRef.current.longPressed = false;
                              return;
                            }
                            if (isSwiped) {
                              setSwipedConvId('');
                              return;
                            }
                            openChatWithLockCheck(c);
                          }}
                          style={{ transform: isSwiped ? 'translateX(-208px)' : 'translateX(0px)' }}
                          className={`relative z-10 group flex items-center justify-between gap-3 px-4 py-3 cursor-pointer transition-transform duration-200 ${
                            active
                              ? 'bg-[#EAF7FC] dark:bg-[#1C2A33]'
                              : 'bg-white dark:bg-[#0B141A] hover:bg-[#F4F6F8] dark:hover:bg-[#161F27]'
                          }`}
                        >
                          <div className="flex items-center gap-3 min-w-0 flex-1">
                            <Avatar src={c.photoURL} name={c.title} size="md" online={peerOnline} />
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-display font-bold text-sm text-[#102A43] dark:text-white truncate flex items-center gap-1.5">
                                  {c.locked && <Lock className="w-3.5 h-3.5 text-[#0284C7] dark:text-[#87CEEB] shrink-0" />}
                                  <span className="truncate">{c.title}</span>
                                  <VerifiedBadge verified={c.peerVerified} size="xs" />
                                </span>
                                <span
                                  className={`text-[11px] font-mono-tabular shrink-0 ${
                                    (c.unreadCount || 0) > 0
                                      ? 'text-[#0284C7] dark:text-[#87CEEB] font-semibold'
                                      : 'text-slate-400'
                                  }`}
                                >
                                  {formatTimestampTime(c.lastMessageAt)}
                                </span>
                              </div>
                              <div className="flex items-center justify-between gap-2 mt-0.5">
                                <span className="text-xs text-slate-500 dark:text-slate-400 truncate flex items-center gap-1">
                                  {draftText ? (
                                    <span className="truncate">
                                      <span className="font-semibold text-amber-600 dark:text-amber-400">Draft: </span>
                                      {draftText}
                                    </span>
                                  ) : (
                                    <>
                                      {isLastOwn &&
                                        !isDeletedSnippet &&
                                        (c.lastMessageStatus === 'read' ? (
                                          <CheckCheck className="w-3.5 h-3.5 text-[#0284C7] dark:text-[#87CEEB] shrink-0" />
                                        ) : c.lastMessageStatus === 'delivered' ? (
                                          <CheckCheck className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                        ) : (
                                          <Check className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                        ))}
                                      {isDeletedSnippet && !(c.locked && !lockedVaultUnlocked) && (
                                        <Ban className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                      )}
                                      {isStickerSnippet && <Sticker className="w-3.5 h-3.5 shrink-0" />}
                                      <span className={`truncate ${isDeletedSnippet ? 'italic' : ''}`}>
                                        {c.locked && !lockedVaultUnlocked
                                          ? 'Locked chat — tap to unlock'
                                          : isDeletedSnippet
                                            ? isLastOwn
                                              ? 'You deleted this message.'
                                              : 'This message was deleted'
                                            : c.lastMessageText || formatPrivateNumber(c.peerNumber) || 'No messages yet'}
                                      </span>
                                    </>
                                  )}
                                </span>
                                <div className="flex items-center gap-1 shrink-0">
                                  {c.muted && <BellOff className="w-3 h-3 text-slate-400" />}
                                  {c.pinned && <Pin className="w-3 h-3 text-[#0284C7] dark:text-[#87CEEB]" />}
                                  {(c.unreadCount || 0) > 0 && (
                                    <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-[#0284C7] dark:bg-[#87CEEB] text-white dark:text-[#102A43] text-[10px] font-bold flex items-center justify-center font-mono-tabular">
                                      {c.unreadCount}
                                    </span>
                                  )}
                                </div>
                              </div>
                            </div>
                          </div>

                        </div>
                      </div>
                    );
                  })
                )}

                {!hasStartedUserChat && chatFilter === 'all' && !sidebarSearch.trim() && (
                  <div className="px-4 py-4">
                    <div className="rounded-3xl bg-[#F0F7FB] dark:bg-[#132535] border border-slate-200/80 dark:border-white/10 p-4 space-y-3 shadow-xs">
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-11 h-11 rounded-full bg-white flex items-center justify-center shadow-xs shrink-0">
                            <span className="w-9 h-9 rounded-full bg-[#0284C7] text-white flex items-center justify-center">
                              <Phone className="w-4.5 h-4.5 fill-current" />
                            </span>
                          </div>
                          <div className="text-xl font-bold font-mono tabular-nums tracking-tight text-[#102A43] dark:text-white truncate">
                            {formatPrivateNumber(profile.privateNumber)}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleSharePrivateNumberCard()}
                          aria-label="Share Private Number"
                          className="w-10 h-10 rounded-full bg-[#DCEAF4] dark:bg-[#22384A] text-[#102A43] dark:text-white flex items-center justify-center shrink-0 hover:opacity-90 transition-opacity"
                        >
                          <Forward className="w-4.5 h-4.5" />
                        </button>
                      </div>

                      <div className="space-y-1.5 text-[13.5px] leading-snug">
                        <p className="text-[#102A43] dark:text-white">
                          {tr(appLang, 'sharePrivateNumberLead', { app: siteConfig.appName || 'MEET YOU' })}
                        </p>
                        <p className="text-slate-500 dark:text-[#6B88A1]">
                          {tr(appLang, 'sharePrivateNumberSub')}
                        </p>
                      </div>

                      {methodsCopied && (
                        <div className="text-xs font-medium text-emerald-600 dark:text-emerald-400">
                          {methodsCopied}
                        </div>
                      )}

                      <div className="flex items-center justify-between gap-3 pt-1">
                        <button
                          type="button"
                          onClick={() => setShowMethodsModal(true)}
                          className="px-4 py-2 rounded-full bg-[#DCEAF4] dark:bg-[#22384A] text-[#0284C7] dark:text-[#38BDF8] text-sm font-semibold hover:opacity-90 transition-opacity"
                        >
                          {tr(appLang, 'methods')}
                        </button>
                        <button
                          type="button"
                          onClick={() => openStartChat('menu')}
                          className="px-4 py-2 rounded-full bg-[#DCEAF4] dark:bg-[#22384A] text-[#0284C7] dark:text-[#38BDF8] text-sm font-semibold hover:opacity-90 transition-opacity"
                        >
                          {tr(appLang, 'startChat')}
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </aside>

            <main className={`${showMobileChatPane ? 'flex' : 'hidden md:flex'} flex-1 h-full min-w-0`}>
              {selectedConvId ? (
                <ChatPanel
                  currentUser={profile}
                  convId={selectedConvId}
                  chats={chats}
                  contacts={contacts}
                  blockedUids={blockedUids}
                  onlineUids={onlineUids}
                  siteConfig={siteConfig}
                  openInfoInitially={openInfoConvId === selectedConvId}
                  onConsumedOpenInfo={() => setOpenInfoConvId('')}
                  onOpenStorageSheet={() => {
                    setOpenStorageInSettings(true);
                    setNav('settings');
                  }}
                  onOpenAppearanceSheet={() => {
                    setOpenAppearanceInSettings(true);
                    setNav('settings');
                  }}
                  allowMediaUploads={siteConfig.allowMediaUploads !== false}
                  allowStickers={siteConfig.allowStickers !== false}
                  onToggleLockChat={handleRequestToggleLockChat}
                  onBackMobile={() => setSelectedConvId('')}
                  onStartCall={startCall}
                  onStartGroupCall={startGroupCall}
                  activeGroupCall={activeGroupCall}
                  onJoinGroupCall={handleJoinGroupCall}
                  onOpenLegalPage={(tab) => setLegalPageTab(tab)}
                  onOpenEditContactPage={(peer, cid) => setEditContactPage({ peer, convId: cid })}
                  onOpenDisappearingPage={(cid, currentSec, title) =>
                    setDisappearingPage({ convId: cid, currentSec, title })
                  }
                  onSelectConversation={(id) => setSelectedConvId(id)}
                  onDataChanged={() => void refreshWorkspaceData()}
                />
              ) : (
                <div className="flex-1 flex flex-col items-center justify-center p-8 text-center bg-[#F4F6F8] dark:bg-[#0B141A]">
                  <div className="max-w-md space-y-4">
                    <BrandLogo
                      size="lg"
                      className="justify-center"
                      appName={siteConfig.appName}
                      logoUrl={siteConfig.logoUrl}
                      accentColor={siteConfig.accentColor}
                    />
                    <h2 className="font-display text-2xl font-bold text-[#102A43] dark:text-white">
                      {siteConfig.heroTitle || 'Select a conversation to begin'}
                    </h2>
                    <p className="text-sm text-slate-500 dark:text-slate-400 leading-relaxed">
                      {siteConfig.heroSubtitle}
                    </p>
                    <div className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white dark:bg-[#102A43] border border-slate-200 dark:border-slate-800 text-xs">
                      <span className="text-slate-500 dark:text-slate-400">Your Private Number:</span>
                      <span className="font-mono-tabular font-bold text-[#0284C7] dark:text-[#87CEEB]">
                        {formatPrivateNumber(profile.privateNumber)}
                      </span>
                    </div>
                    <div className="flex items-center justify-center pt-2">
                      <button
                        type="button"
                        onClick={() => openStartChat('menu')}
                        className="min-h-[44px] px-6 py-2.5 rounded-xl bg-[#0284C7] text-white text-xs font-semibold"
                      >
                        Start New Chat
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </main>
          </>
        )}

        {nav === 'calls' && (
          <Suspense
            fallback={
              <div className="flex-1 flex items-center justify-center bg-white dark:bg-[#0B141A]">
                <div className="w-7 h-7 rounded-full border-2 border-[#0284C7] border-t-transparent animate-spin" />
              </div>
            }
          >
            <CallsHistoryView
              currentUser={profile}
              contacts={contacts}
              favourites={favourites}
              initialShowKeypad={openKeypadOnCalls}
              onConsumeInitialKeypad={() => setOpenKeypadOnCalls(false)}
              onStartCall={startCall}
              onDataChanged={() => void refreshWorkspaceData()}
            />
          </Suspense>
        )}

        {nav === 'contacts' && (
          <Suspense
            fallback={
              <div className="flex-1 flex items-center justify-center bg-white dark:bg-[#0B141A]">
                <div className="w-7 h-7 rounded-full border-2 border-[#0284C7] border-t-transparent animate-spin" />
              </div>
            }
          >
            <ContactsView
              currentUser={profile}
              contacts={contacts}
              favourites={favourites}
              onlineUids={onlineUids}
              onOpenChat={(convId) => {
                setSelectedConvId(convId);
                setNav('chats');
              }}
              onStartCall={startCall}
              onOpenKeypad={() => {
                setOpenKeypadOnCalls(true);
                setNav('calls');
              }}
              onDataChanged={() => void refreshWorkspaceData()}
            />
          </Suspense>
        )}

        {nav === 'settings' && (
          <Suspense
            fallback={
              <div className="flex-1 flex items-center justify-center bg-white dark:bg-[#0B141A]">
                <div className="w-7 h-7 rounded-full border-2 border-[#0284C7] border-t-transparent animate-spin" />
              </div>
            }
          >
            <SettingsView
              currentUser={profile}
              siteConfig={siteConfig}
              contacts={contacts}
              favourites={favourites}
              darkMode={darkMode}
              initialOpenStorage={openStorageInSettings}
              onConsumedInitialStorage={() => setOpenStorageInSettings(false)}
              initialOpenAppearance={openAppearanceInSettings}
              onConsumedInitialAppearance={() => setOpenAppearanceInSettings(false)}
              onToggleDarkMode={handleToggleDarkMode}
              onProfileUpdated={setProfile}
              onOpenContacts={() => setNav('contacts')}
              onOpenCalls={() => setNav('calls')}
              onOpenListsFavourites={() => setShowListsFavouritesPage(true)}
              onOpenAdmin={hasAdminAccess ? () => setNav('admin') : undefined}
              onOpenChat={(convId) => {
                setSelectedConvId(convId);
                setNav('chats');
              }}
              onOpenLegalPage={(tab) => setLegalPageTab(tab)}
              onLoggedOut={() => {
                clearAdminReturnToken();
                setAdminReturnSession(null);
                wsClient.disconnect();
                setProfile(null);
                setSelectedConvId('');
                setChats([]);
              }}
            />
          </Suspense>
        )}

        {nav === 'admin' && hasAdminAccess && (
          <Suspense
            fallback={
              <div className="flex-1 flex items-center justify-center bg-[#F4F6F8] dark:bg-[#0B141A]">
                <div className="w-7 h-7 rounded-full border-2 border-[#0284C7] border-t-transparent animate-spin" />
              </div>
            }
          >
            <AdminDashboard
              currentUser={profile}
              siteConfig={siteConfig}
              onSiteConfigUpdated={setSiteConfig}
              onUserUpdated={(updated) => {
                if (updated.uid === profile.uid) setProfile(updated);
                void refreshWorkspaceData();
              }}
              onImpersonated={(impersonatedUser, cfg) => {
                setSiteConfig(cfg);
                setProfile(impersonatedUser);
                setSelectedConvId('');
                setAdminReturnSession(getAdminReturnSession());
                wsClient.disconnect();
                void wsClient.connect(getSessionToken() || undefined);
                setNav('chats');
              }}
              onOpenConversation={(convId) => {
                setSelectedConvId(convId);
                setNav('chats');
                void refreshWorkspaceData();
              }}
            />
          </Suspense>
        )}
      </div>

      {/* Telegram-Exact Translucent Edge-to-Edge Bottom Tab Bar */}
      {!showMobileChatPane && (
        <nav
          aria-label="Mobile navigation"
          className="md:hidden w-full border-t border-slate-200/80 dark:border-white/10 bg-white/85 dark:bg-[#17212B]/90 backdrop-blur-2xl pb-safe shrink-0"
        >
          <div className="grid grid-cols-4 items-center h-[54px] px-1">
            {mobileTabs.map((item) => {
              const isActive = nav === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setNav(item.id)}
                  className={`min-h-[48px] relative flex flex-col items-center justify-center gap-0.5 transition-colors ${
                    isActive
                      ? 'text-[#007AFF] dark:text-[#50A8EB]'
                      : 'text-[#8E8E93] dark:text-[#788A99] hover:text-[#102A43] dark:hover:text-white'
                  }`}
                >
                  <div className="relative flex items-center justify-center">
                    {item.icon}
                    {item.badge && item.badge > 0 ? (
                      <span className="absolute -top-1.5 -right-2.5 min-w-[17px] h-[17px] px-1 rounded-full bg-[#007AFF] dark:bg-[#50A8EB] text-white text-[9.5px] font-bold flex items-center justify-center font-mono-tabular">
                        {item.badge}
                      </span>
                    ) : null}
                  </div>
                  <span className={`text-[10.5px] leading-tight tracking-tight ${isActive ? 'font-semibold' : 'font-medium'}`}>
                    {item.label}
                  </span>
                </button>
              );
            })}
          </div>
        </nav>
      )}


      {/* IMG_7008 Chat More / Long-Press Action Sheet */}
      {actionSheetChat && (
        <div
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-end sm:items-center justify-center p-3 sm:p-4"
          onClick={() => setActionSheetChat(null)}
        >
          <div
            className="w-full max-w-md bg-[#F4F6F8] dark:bg-[#1C242A] border border-slate-200 dark:border-white/10 rounded-3xl p-4 space-y-3 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-1">
              <div className="flex items-center gap-3 min-w-0">
                <Avatar src={actionSheetChat.photoURL} name={actionSheetChat.title} size="md" />
                <div className="min-w-0">
                  <div className="font-display font-bold text-base text-[#102A43] dark:text-white truncate">
                    {actionSheetChat.title}
                  </div>
                  {actionSheetChat.peerNumber && (
                    <div className="text-xs font-mono-tabular text-[#0284C7] dark:text-[#87CEEB]">
                      {formatPrivateNumber(actionSheetChat.peerNumber)}
                    </div>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setActionSheetChat(null)}
                className="w-8 h-8 rounded-full bg-slate-200/70 dark:bg-white/10 flex items-center justify-center text-slate-600 dark:text-slate-300"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="bg-white dark:bg-[#232D35] rounded-2xl divide-y divide-slate-100 dark:divide-white/10 overflow-hidden">
              <button
                type="button"
                onClick={() => {
                  const target = actionSheetChat;
                  setActionSheetChat(null);
                  void updateChatPrefsApi(target.convId, { muted: !target.muted })
                    .then(refreshWorkspaceData)
                    .catch((err) =>
                      setLiveBanner({
                        title: 'Action Failed',
                        body: err instanceof Error ? err.message : 'Unable to update mute setting.',
                      }),
                    );
                }}
                className="w-full px-4 py-3 flex items-center justify-between text-sm font-medium text-[#102A43] dark:text-white hover:bg-slate-50 dark:hover:bg-white/5"
              >
                <span>{actionSheetChat.muted ? 'Unmute' : 'Mute'}</span>
                <BellOff className="w-4.5 h-4.5 opacity-80" />
              </button>

              <button
                type="button"
                onClick={() => {
                  const target = actionSheetChat;
                  const nextUnread = (target.unreadCount || 0) > 0 ? 0 : 1;
                  setActionSheetChat(null);
                  void updateChatPrefsApi(target.convId, { unreadCount: nextUnread })
                    .then(refreshWorkspaceData)
                    .catch((err) =>
                      setLiveBanner({
                        title: 'Action Failed',
                        body: err instanceof Error ? err.message : 'Unable to update unread state.',
                      }),
                    );
                }}
                className="w-full px-4 py-3 flex items-center justify-between text-sm font-medium text-[#102A43] dark:text-white hover:bg-slate-50 dark:hover:bg-white/5"
              >
                <span>{(actionSheetChat.unreadCount || 0) > 0 ? 'Mark as read' : 'Mark as unread'}</span>
                <MessageSquare className="w-4.5 h-4.5 opacity-80" />
              </button>

              <button
                type="button"
                onClick={() => {
                  const target = actionSheetChat;
                  setActionSheetChat(null);
                  openChatWithLockCheck(target, true);
                }}
                className="w-full px-4 py-3 flex items-center justify-between text-sm font-medium text-[#102A43] dark:text-white hover:bg-slate-50 dark:hover:bg-white/5"
              >
                <span>Contact info</span>
                <Info className="w-4.5 h-4.5 opacity-80" />
              </button>

              <button
                type="button"
                onClick={() => {
                  const target = actionSheetChat;
                  setActionSheetChat(null);
                  void handleRequestToggleLockChat(target.convId, Boolean(target.locked), target.title);
                }}
                className="w-full px-4 py-3 flex items-center justify-between text-sm font-medium text-[#102A43] dark:text-white hover:bg-slate-50 dark:hover:bg-white/5"
              >
                <span>{actionSheetChat.locked ? 'Unlock chat' : 'Lock chat'}</span>
                <Lock className="w-4.5 h-4.5 opacity-80" />
              </button>

              {actionSheetChat.peerUid && (
                <button
                  type="button"
                  onClick={() => {
                    const targetUid = actionSheetChat.peerUid!;
                    setActionSheetChat(null);
                    void toggleFavouriteApi(targetUid)
                      .then(refreshWorkspaceData)
                      .catch((err) =>
                        setLiveBanner({
                          title: 'Action Failed',
                          body: err instanceof Error ? err.message : 'Unable to update favourites.',
                        }),
                      );
                  }}
                  className="w-full px-4 py-3 flex items-center justify-between text-sm font-medium text-[#102A43] dark:text-white hover:bg-slate-50 dark:hover:bg-white/5"
                >
                  <span>
                    {favSet.has(actionSheetChat.peerUid) ? 'Remove from Favourites' : 'Add to Favourites'}
                  </span>
                  <Heart
                    className={`w-4.5 h-4.5 ${
                      favSet.has(actionSheetChat.peerUid) ? 'text-rose-500 fill-current' : 'opacity-80'
                    }`}
                  />
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  const target = actionSheetChat;
                  setActionSheetChat(null);
                  setListPickerChat(target);
                }}
                className="w-full px-4 py-3 flex items-center justify-between text-sm font-medium text-[#102A43] dark:text-white hover:bg-slate-50 dark:hover:bg-white/5"
              >
                <span>Add to list</span>
                <ListPlus className="w-4.5 h-4.5 opacity-80" />
              </button>

              <button
                type="button"
                onClick={() => {
                  const target = actionSheetChat;
                  setActionSheetChat(null);
                  setConfirmClearChat(target);
                }}
                className="w-full px-4 py-3 flex items-center justify-between text-sm font-medium text-[#102A43] dark:text-white hover:bg-slate-50 dark:hover:bg-white/5"
              >
                <span>Clear chat</span>
                <XCircle className="w-4.5 h-4.5 opacity-80" />
              </button>
            </div>

            <div className="bg-white dark:bg-[#232D35] rounded-2xl divide-y divide-slate-100 dark:divide-white/10 overflow-hidden">
              {actionSheetChat.peerUid && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      const target = actionSheetChat;
                      setActionSheetChat(null);
                      setReportChatUser({ uid: target.peerUid!, name: target.title });
                    }}
                    className="w-full px-4 py-3 flex items-center justify-between text-sm font-medium text-[#102A43] dark:text-white hover:bg-slate-50 dark:hover:bg-white/5"
                  >
                    <span>Report to {siteConfig.appName}</span>
                    <Flag className="w-4.5 h-4.5 opacity-80" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const target = actionSheetChat;
                      const isBlk = blockedUids.has(target.peerUid!);
                      setActionSheetChat(null);
                      void (isBlk
                        ? unblockUserApi(target.peerUid!)
                        : blockUserApi(target.peerUid!, target.title)
                      )
                        .then(refreshWorkspaceData)
                        .catch((err) =>
                          setLiveBanner({
                            title: 'Action Failed',
                            body: err instanceof Error ? err.message : 'Unable to update block status.',
                          }),
                        );
                    }}
                    className="w-full px-4 py-3 flex items-center justify-between text-sm font-medium text-[#102A43] dark:text-white hover:bg-slate-50 dark:hover:bg-white/5"
                  >
                    <span>
                      {blockedUids.has(actionSheetChat.peerUid) ? 'Unblock' : 'Block'} {actionSheetChat.title}
                    </span>
                    <Ban className="w-4.5 h-4.5 opacity-80" />
                  </button>
                </>
              )}

              <button
                type="button"
                onClick={() => {
                  const target = actionSheetChat;
                  setActionSheetChat(null);
                  setConfirmDeleteChat(target);
                }}
                className="w-full px-4 py-3 flex items-center justify-between text-sm font-semibold text-red-500 hover:bg-red-500/10"
              >
                <span>Delete chat</span>
                <Trash2 className="w-4.5 h-4.5" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Create Custom Chat List Modal */}
      {showCreateListModal && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setShowCreateListModal(false)}
        >
          <form
            onSubmit={handleCreateCustomList}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm bg-white dark:bg-[#102A43] border border-slate-200 dark:border-slate-700 rounded-2xl p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display font-bold text-base text-[#102A43] dark:text-white">New Chat List</h3>
              <button type="button" onClick={() => setShowCreateListModal(false)}>
                <X className="w-4 h-4 text-slate-500" />
              </button>
            </div>
            <input
              type="text"
              required
              autoFocus
              maxLength={32}
              value={newListName}
              onChange={(e) => setNewListName(e.target.value)}
              placeholder="e.g. Family, Work, VIP"
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#F4F6F8] dark:bg-[#0D1B2A] border border-slate-200 dark:border-slate-700 text-sm text-[#102A43] dark:text-white placeholder:text-slate-400"
            />
            <button
              type="submit"
              className="w-full min-h-[42px] rounded-xl bg-[#0284C7] text-white text-xs font-semibold"
            >
              Create List
            </button>
          </form>
        </div>
      )}

      {/* Add Chat To Custom List Modal */}
      {listPickerChat && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setListPickerChat(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm bg-white dark:bg-[#102A43] border border-slate-200 dark:border-slate-700 rounded-2xl p-5 space-y-3"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display font-bold text-base text-[#102A43] dark:text-white">
                Add {listPickerChat.title} to list
              </h3>
              <button type="button" onClick={() => setListPickerChat(null)}>
                <X className="w-4 h-4 text-slate-500" />
              </button>
            </div>
            {customLists.length === 0 ? (
              <div className="text-xs text-slate-500 py-3">
                No custom lists yet. Create one below to organize chats.
              </div>
            ) : (
              <div className="space-y-1.5 max-h-56 overflow-y-auto">
                {customLists.map((lst) => {
                  const inList = lst.convIds.includes(listPickerChat.convId);
                  return (
                    <button
                      key={lst.id}
                      type="button"
                      onClick={() => void handleToggleChatInList(lst.id, listPickerChat.convId)}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-[#F4F6F8] dark:bg-[#0D1B2A] text-[#102A43] dark:text-white flex items-center justify-between text-xs font-semibold"
                    >
                      <span>{lst.name}</span>
                      <span
                        className={`w-5 h-5 rounded-full flex items-center justify-center ${
                          inList ? 'bg-[#0284C7] text-white' : 'border border-slate-400 dark:border-slate-500'
                        }`}
                      >
                        {inList && <Check className="w-3 h-3" />}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
            <button
              type="button"
              onClick={() => {
                setListPickerChat(null);
                setShowCreateListModal(true);
              }}
              className="w-full min-h-[40px] rounded-xl bg-[#EAF7FC] dark:bg-[#16324F] text-[#0284C7] dark:text-[#87CEEB] text-xs font-semibold"
            >
              + Create New List
            </button>
          </div>
        </div>
      )}

      {/* Clear Chat Confirmation Modal */}
      {confirmClearChat && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setConfirmClearChat(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm bg-white dark:bg-[#102A43] border border-slate-200 dark:border-slate-700 rounded-2xl p-5 space-y-4"
          >
            <h3 className="font-display font-bold text-base text-[#102A43] dark:text-white">
              Clear chat with {confirmClearChat.title}?
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-300">
              This removes all messages in this conversation while keeping the chat row in your list.
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setConfirmClearChat(null)}
                className="flex-1 min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-[#102A43] dark:text-slate-200"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = confirmClearChat;
                  setConfirmClearChat(null);
                  void clearChatApi(target.convId)
                    .then(refreshWorkspaceData)
                    .catch((err) =>
                      setLiveBanner({
                        title: 'Clear Chat Failed',
                        body: err instanceof Error ? err.message : 'Unable to clear chat.',
                      }),
                    );
                }}
                className="flex-1 min-h-[40px] rounded-xl bg-amber-500 text-white text-xs font-semibold"
              >
                Clear Chat
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Chat Confirmation Modal */}
      {confirmDeleteChat && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setConfirmDeleteChat(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm bg-white dark:bg-[#102A43] border border-slate-200 dark:border-slate-700 rounded-2xl p-5 space-y-4"
          >
            <h3 className="font-display font-bold text-base text-[#102A43] dark:text-white">
              Delete chat with {confirmDeleteChat.title}?
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-300">
              This removes the chat from your Chats list. You can reopen it anytime using their 10-digit Private Number.
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteChat(null)}
                className="flex-1 min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-[#102A43] dark:text-slate-200"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = confirmDeleteChat;
                  setConfirmDeleteChat(null);
                  if (selectedConvId === target.convId) setSelectedConvId('');
                  void deleteChatApi(target.convId)
                    .then(refreshWorkspaceData)
                    .catch((err) =>
                      setLiveBanner({
                        title: 'Delete Chat Failed',
                        body: err instanceof Error ? err.message : 'Unable to delete chat.',
                      }),
                    );
                }}
                className="flex-1 min-h-[40px] rounded-xl bg-red-500 text-white text-xs font-semibold"
              >
                Delete Chat
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 4-Digit Locked Chats Passcode Creation / Verification Modal */}
      {lockModal && (
        <div
          className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setLockModal(null)}
        >
          <form
            onSubmit={handleSubmitChatLockModal}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xs bg-white dark:bg-[#102A43] border border-slate-200 dark:border-slate-700 rounded-3xl p-6 space-y-4 text-center shadow-2xl"
          >
            <div className="w-14 h-14 mx-auto rounded-2xl bg-[#0284C7]/15 dark:bg-[#0C5E7B]/40 border border-[#0284C7]/30 dark:border-[#87CEEB]/30 flex items-center justify-center text-[#0284C7] dark:text-[#87CEEB]">
              <ShieldCheck className="w-7 h-7" />
            </div>
            <div>
              <h3 className="font-display font-bold text-base text-[#102A43] dark:text-white">
                {lockModal.mode === 'create'
                  ? 'Create 4-Digit Lock Code'
                  : lockModal.mode === 'change'
                    ? 'Change 4-Digit Lock Code'
                    : lockModal.mode === 'unlock_chat'
                      ? 'Unlock Chat'
                      : 'Open Locked Chats'}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                {lockModal.mode === 'create'
                  ? 'Create a 4-digit passcode to hide and protect your Locked chats.'
                  : lockModal.mode === 'change'
                    ? 'Enter your current 4-digit passcode and choose a new one.'
                    : lockModal.mode === 'unlock_chat'
                      ? `Enter your 4-digit passcode to move ${lockModal.title || 'this chat'} back to Chats.`
                      : 'Enter your 4-digit passcode to view Locked chats.'}
              </p>
            </div>
            {lockPinError && <div className="text-xs text-red-500 font-medium">{lockPinError}</div>}

            {lockModal.mode === 'change' && (
              <div className="space-y-1 text-left">
                <label className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  Current 4-digit passcode
                </label>
                <input
                  type="password"
                  inputMode="numeric"
                  maxLength={4}
                  value={lockCurrentPin}
                  onChange={(e) => setLockCurrentPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                  placeholder="••••"
                  className="w-full px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F4F6F8] dark:bg-[#0D1B2A] text-center font-mono-tabular text-lg tracking-[0.5em] text-[#102A43] dark:text-white"
                />
              </div>
            )}

            <div className="space-y-1 text-left">
              {(lockModal.mode === 'create' || lockModal.mode === 'change') && (
                <label className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  {lockModal.mode === 'change' ? 'New 4-digit passcode' : '4-digit passcode'}
                </label>
              )}
              <input
                type="password"
                inputMode="numeric"
                maxLength={4}
                autoFocus
                value={lockPinInput}
                onChange={(e) => setLockPinInput(e.target.value.replace(/\D/g, '').slice(0, 4))}
                placeholder="••••"
                className="w-full px-4 py-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F4F6F8] dark:bg-[#0D1B2A] text-center font-mono-tabular text-xl tracking-[0.55em] text-[#102A43] dark:text-white"
              />
            </div>

            {(lockModal.mode === 'create' || lockModal.mode === 'change') && (
              <div className="space-y-1 text-left">
                <label className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  Confirm 4-digit passcode
                </label>
                <input
                  type="password"
                  inputMode="numeric"
                  maxLength={4}
                  value={lockPinConfirm}
                  onChange={(e) => setLockPinConfirm(e.target.value.replace(/\D/g, '').slice(0, 4))}
                  placeholder="••••"
                  className="w-full px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F4F6F8] dark:bg-[#0D1B2A] text-center font-mono-tabular text-lg tracking-[0.5em] text-[#102A43] dark:text-white"
                />
              </div>
            )}

            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={() => setLockModal(null)}
                className="flex-1 min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-[#102A43] dark:text-slate-200"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={lockSubmitting}
                className="flex-1 min-h-[42px] rounded-xl bg-[#0284C7] text-white text-xs font-semibold disabled:opacity-60"
              >
                {lockSubmitting
                  ? 'Checking...'
                  : lockModal.mode === 'create'
                    ? 'Save & Lock'
                    : lockModal.mode === 'change'
                      ? 'Update Code'
                      : 'Confirm'}
              </button>
            </div>
          </form>
        </div>
      )}

      {reportChatUser && (
        <ReportModal
          open={Boolean(reportChatUser)}
          reporterId={profile.uid}
          targetType="user"
          targetId={reportChatUser.uid}
          targetLabel={reportChatUser.name}
          onClose={() => setReportChatUser(null)}
          onSubmitted={() => {
            const reportedName = reportChatUser?.name || 'member';
            setLiveBanner({
              title: 'Report Submitted',
              body: `Your report for ${reportedName} has been sent to moderation.`,
            });
          }}
        />
      )}

      <NewChatModal
        open={showNewModal}
        appName={siteConfig.appName}
        currentUser={profile}
        contacts={contacts}
        blockedUids={blockedUids}
        allowGroupCreation={siteConfig.allowGroupCreation !== false}
        initialView={newChatInitialView}
        pendingJoinCode={pendingJoinGroupCode}
        onConsumedPendingJoinCode={() => setPendingJoinGroupCode(null)}
        onClose={() => setShowNewModal(false)}
        onStartCall={startCall}
        onOpenConversation={(convId) => {
          setSelectedConvId(convId);
          setNav('chats');
        }}
        onDataChanged={() => void refreshWorkspaceData()}
      />

      {showMethodsModal && (
        <div
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-end sm:items-center justify-center p-3 sm:p-4"
          onClick={() => setShowMethodsModal(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm bg-white dark:bg-[#102A43] border border-slate-200 dark:border-slate-700 rounded-3xl p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display font-bold text-base text-[#102A43] dark:text-white">
                Connection Methods
              </h3>
              <button
                type="button"
                onClick={() => setShowMethodsModal(false)}
                aria-label="Close"
                className="w-8 h-8 rounded-full bg-slate-100 dark:bg-[#1C2A33] flex items-center justify-center text-slate-500 dark:text-slate-300"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3.5 rounded-2xl bg-[#F4F6F8] dark:bg-[#0D1B2A] border border-slate-200/70 dark:border-slate-800 space-y-2">
              <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                Your {siteConfig.appName || 'MEET YOU'} Private Number
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono tabular-nums text-lg font-bold text-[#102A43] dark:text-white">
                  {formatPrivateNumber(profile.privateNumber)}
                </span>
                <button
                  type="button"
                  onClick={async () => {
                    await safeCopyText(profile.privateNumber);
                    setMethodsCopied('Private Number copied');
                    setTimeout(() => setMethodsCopied(null), 1800);
                  }}
                  className="px-3 py-1.5 rounded-xl bg-[#0284C7] text-white text-xs font-semibold flex items-center gap-1"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copy</span>
                </button>
              </div>
              {methodsCopied && (
                <div className="text-xs font-medium text-emerald-600 dark:text-emerald-400">{methodsCopied}</div>
              )}
            </div>

            <div className="space-y-2">
              <button
                type="button"
                onClick={() => void handleSharePrivateNumberCard()}
                className="w-full px-4 py-3 rounded-2xl bg-[#EAF7FC] dark:bg-[#16324F] text-[#0284C7] dark:text-[#87CEEB] text-xs font-semibold flex items-center justify-between"
              >
                <span className="flex items-center gap-2">
                  <Share2 className="w-4 h-4" /> Share Private Invite Link
                </span>
                <Forward className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowMethodsModal(false);
                  openStartChat('add-contact');
                }}
                className="w-full px-4 py-3 rounded-2xl bg-[#F4F6F8] dark:bg-[#1C2A33] text-[#102A43] dark:text-white text-xs font-semibold flex items-center justify-between"
              >
                <span className="flex items-center gap-2">
                  <Phone className="w-4 h-4 text-[#0284C7]" /> Enter Friend&apos;s Private Number
                </span>
                <Plus className="w-4 h-4 text-slate-400" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowMethodsModal(false);
                  setNav('settings');
                }}
                className="w-full px-4 py-3 rounded-2xl bg-[#F4F6F8] dark:bg-[#1C2A33] text-[#102A43] dark:text-white text-xs font-semibold flex items-center justify-between"
              >
                <span className="flex items-center gap-2">
                  <QrCode className="w-4 h-4 text-[#0284C7]" /> QR Code &amp; Profile Sharing
                </span>
                <SettingsIcon className="w-4 h-4 text-slate-400" />
              </button>
            </div>
          </div>
        </div>
      )}

      {legalPageTab && (
        <LegalPage
          initialTab={legalPageTab}
          siteConfig={siteConfig}
          onBack={() => setLegalPageTab(null)}
        />
      )}

      {editContactPage && (
        <EditContactPage
          peer={editContactPage.peer}
          convId={editContactPage.convId}
          existingContact={contacts.find((c) => c.contactUid === editContactPage.peer.uid)}
          isFavourite={favSet.has(editContactPage.peer.uid)}
          isBlocked={blockedUids.has(editContactPage.peer.uid)}
          appName={siteConfig.appName}
          onBack={() => setEditContactPage(null)}
          onSaved={async () => {
            await refreshWorkspaceData();
          }}
          onReportPeer={(peer) => {
            setEditContactPage(null);
            setReportChatUser(peer);
          }}
        />
      )}

      {disappearingPage && (
        <DisappearingMessagesPage
          convId={disappearingPage.convId}
          currentSec={disappearingPage.currentSec}
          title={disappearingPage.title}
          onBack={() => setDisappearingPage(null)}
          onUpdated={() => void refreshWorkspaceData()}
        />
      )}

      {showListsFavouritesPage && profile && (
        <ListsFavouritesPage
          currentUser={profile}
          chats={chats}
          contacts={contacts}
          favourites={favourites}
          onlineUids={onlineUids}
          onBack={() => setShowListsFavouritesPage(false)}
          onProfileUpdated={setProfile}
          onDataChanged={() => refreshWorkspaceData()}
          onOpenChat={(convId) => {
            setShowListsFavouritesPage(false);
            setSelectedConvId(convId);
            setNav('chats');
          }}
          onOpenListInChats={(listId) => {
            setShowListsFavouritesPage(false);
            setChatFilter(listId);
            setNav('chats');
          }}
          onStartCall={startCall}
        />
      )}

      <CallOverlay
        currentUser={profile}
        callSession={activeCall}
        onCloseCall={() => setActiveCall(null)}
      />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <MeetYouApp />
    </ErrorBoundary>
  );
}
