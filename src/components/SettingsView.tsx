import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Ban,
  Bell,
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  Database,
  Download,
  ExternalLink,
  Fingerprint,
  Globe,
  Heart,
  HelpCircle,
  KeyRound,
  Laptop,
  Link2,
  ListChecks,
  Lock,
  LogOut,
  Mail,
  MessageSquare,
  Palette,
  PenLine,
  Phone,
  QrCode,
  RefreshCw,
  RotateCcw,
  ScanLine,
  Search,
  Share2,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Sticker as StickerIcon,
  Sun,
  Timer,
  Trash2,
  Upload,
  UserPlus,
  Users,
  Video,
  X,
} from 'lucide-react';
import {
  addPasskeyApi,
  changeMyPassword,
  createOrOpenDirectChatApi,
  deleteConversationMediaApi,
  deletePasskeyApi,
  deleteStickerApi,
  fetchBlockedUsers,
  fetchStickersApi,
  fetchStorageSummaryApi,
  linkDeviceSessionApi,
  logoutAccount,
  lookupUserByNumberApi,
  removeDeviceSessionApi,
  rotatePrivateNumberApi,
  rotateQrTokenApi,
  setTwoStepApi,
  unblockUserApi,
  updateMyProfile,
} from '../lib/apiClient';
import {
  BUBBLE_COLOR_PRESETS,
  DEFAULT_CHAT_APPEARANCE,
  WALLPAPER_PRESETS,
  loadChatAppearance,
  saveChatAppearance,
  type BubbleCornerStyle,
  type ChatAppearanceSettings,
  type ChatWallpaperPreset,
  type MessageFontSize,
} from '../lib/appearance';
import { safeCopyText } from '../lib/browserCompat';
import {
  SUPPORTED_LANGUAGES,
  getLanguageLabel,
  normalizeLanguageCode,
  setAppLanguage,
  tr,
  useAppLanguage,
  type AppLanguageCode,
} from '../lib/i18n';
import { formatFileSize, isVideoUrl, uploadMediaFile } from '../lib/media';
import { requestBrowserNotificationPermission } from '../lib/notifications';
import { wsClient } from '../lib/wsClient';
import { Avatar } from './Avatar';
import { StickerCreatorModal } from './StickerCreatorModal';
import { VerifiedBadge } from './VerifiedBadge';
import {
  formatPrivateNumber,
  type BlockedUser,
  type ContactItem,
  type PrivacySettings,
  type SiteConfig,
  type StickerItem,
  type StorageLargeFileItem,
  type StorageSummaryResponse,
  type UserProfile,
} from '../types/meetyou';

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

function buildQrMatrix(seedText: string): boolean[][] {
  const size = 25;
  const grid: boolean[][] = Array.from({ length: size }, () => Array(size).fill(false));
  const reserved: boolean[][] = Array.from({ length: size }, () => Array(size).fill(false));

  const placeFinder = (row: number, col: number) => {
    for (let r = -1; r <= 7; r++) {
      for (let c = -1; c <= 7; c++) {
        const rr = row + r;
        const cc = col + c;
        if (rr < 0 || rr >= size || cc < 0 || cc >= size) continue;
        reserved[rr][cc] = true;
        if (r === -1 || r === 7 || c === -1 || c === 7) {
          grid[rr][cc] = false;
        } else if (r === 0 || r === 6 || c === 0 || c === 6 || (r >= 2 && r <= 4 && c >= 2 && c <= 4)) {
          grid[rr][cc] = true;
        } else {
          grid[rr][cc] = false;
        }
      }
    }
  };

  placeFinder(0, 0);
  placeFinder(0, size - 7);
  placeFinder(size - 7, 0);

  for (let i = 8; i < size - 8; i++) {
    reserved[6][i] = true;
    reserved[i][6] = true;
    grid[6][i] = i % 2 === 0;
    grid[i][6] = i % 2 === 0;
  }

  for (let r = 9; r <= 15; r++) {
    for (let c = 9; c <= 15; c++) {
      reserved[r][c] = true;
    }
  }

  let hash = 2166136261;
  for (let i = 0; i < seedText.length; i++) {
    hash ^= seedText.charCodeAt(i);
    hash = Math.imul(hash, 16777619) >>> 0;
  }

  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (reserved[r][c]) continue;
      hash ^= (r * 31 + c * 17 + 7) >>> 0;
      hash = Math.imul(hash, 16777619) >>> 0;
      grid[r][c] = (hash & 1) === 1;
    }
  }
  return grid;
}

interface SettingsViewProps {
  currentUser: UserProfile;
  siteConfig?: SiteConfig;
  contacts?: ContactItem[];
  favourites?: string[];
  darkMode: boolean;
  initialOpenStorage?: boolean;
  onConsumedInitialStorage?: () => void;
  initialOpenAppearance?: boolean;
  onConsumedInitialAppearance?: () => void;
  onToggleDarkMode: () => void;
  onProfileUpdated: (profile: UserProfile) => void;
  onOpenContacts?: () => void;
  onOpenCalls?: () => void;
  onOpenAdmin?: () => void;
  onOpenChat?: (convId: string) => void;
  onLoggedOut: () => void;
}

type ActiveSubSheet =
  | null
  | 'profile'
  | 'qr'
  | 'mood'
  | 'favourites'
  | 'devices'
  | 'account'
  | 'privacy'
  | 'stickers'
  | 'appearance'
  | 'notifications'
  | 'language'
  | 'storage'
  | 'free-up-storage'
  | 'invite'
  | 'help';

export const SettingsView: React.FC<SettingsViewProps> = ({
  currentUser,
  siteConfig,
  contacts = [],
  favourites = [],
  darkMode,
  initialOpenStorage = false,
  onConsumedInitialStorage,
  initialOpenAppearance = false,
  onConsumedInitialAppearance,
  onToggleDarkMode,
  onProfileUpdated,
  onOpenContacts,
  onOpenCalls,
  onOpenAdmin,
  onOpenChat,
  onLoggedOut,
}) => {
  const appLang = useAppLanguage();
  const [activeSheet, setActiveSheet] = useState<ActiveSubSheet>(() =>
    initialOpenStorage ? 'free-up-storage' : initialOpenAppearance ? 'appearance' : null,
  );
  const [savingLang, setSavingLang] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [showSearchBar, setShowSearchBar] = useState(false);

  const [displayName, setDisplayName] = useState(currentUser.displayName);
  const [username, setUsername] = useState(currentUser.username);
  const [bio, setBio] = useState(currentUser.bio || '');
  const [moodNote, setMoodNote] = useState(currentUser.moodNote || '');
  const [privacy, setPrivacy] = useState<PrivacySettings>(currentUser.privacy || DEFAULT_PRIVACY);

  const [blockedUsers, setBlockedUsers] = useState<BlockedUser[]>([]);
  const [stickers, setStickers] = useState<StickerItem[]>([]);
  const [showStickerCreator, setShowStickerCreator] = useState(false);
  const [uploadingCallVideo, setUploadingCallVideo] = useState(false);
  const [uploadingCallVideoPct, setUploadingCallVideoPct] = useState(0);

  const [copiedNumber, setCopiedNumber] = useState(false);
  const [notifPerm, setNotifPerm] = useState<NotificationPermission>(
    typeof Notification !== 'undefined' ? Notification.permission : 'default',
  );

  // Account & Security states (IMG_7011)
  const [accountSection, setAccountSection] = useState<'none' | 'passkeys' | 'password' | 'email' | 'two-step' | 'rotate-num'>('none');
  const [currPass, setCurrPass] = useState('');
  const [newPass, setNewPass] = useState('');
  const [passkeyLabel, setPasskeyLabel] = useState('');
  const [recoveryEmailInput, setRecoveryEmailInput] = useState(currentUser.recoveryEmail || '');
  const [twoStepPinInput, setTwoStepPinInput] = useState('');
  const [accountBusy, setAccountBusy] = useState(false);

  // QR Sharing & Scanner states (IMG_7012)
  const [qrTab, setQrTab] = useState<'share' | 'scan'>('share');
  const [qrScanInput, setQrScanInput] = useState('');
  const [qrScanBusy, setQrScanBusy] = useState(false);
  const [cameraScanActive, setCameraScanActive] = useState(false);
  const qrVideoRef = useRef<HTMLVideoElement | null>(null);
  const qrStreamRef = useRef<MediaStream | null>(null);

  // Free up storage states (IMG_7010)
  const [storageSummary, setStorageSummary] = useState<StorageSummaryResponse | null>(null);
  const [storageLoading, setStorageLoading] = useState(false);
  const [storageFilter, setStorageFilter] = useState<'all' | 'media'>('all');
  const [storageSearchOpen, setStorageSearchOpen] = useState(false);
  const [storageSearch, setStorageSearch] = useState('');
  const [showDisappearingPicker, setShowDisappearingPicker] = useState(false);
  const [selectedLargeFilesView, setSelectedLargeFilesView] = useState(false);
  const [selectedChatStorageConvId, setSelectedChatStorageConvId] = useState<string | null>(null);

  // Chat Appearance Customizer state
  const [chatAppearance, setChatAppearance] = useState<ChatAppearanceSettings>(() =>
    currentUser.chatAppearance || loadChatAppearance(currentUser.uid),
  );
  const [uploadingWallpaper, setUploadingWallpaper] = useState(false);

  // Privacy sub-page states (IMG_7020)
  const [privacySubView, setPrivacySubView] = useState<
    'main' | 'checkup' | 'lastSeen' | 'photo' | 'about' | 'links' | 'groupInvites' | 'calls' | 'blocked' | 'disappearing'
  >('main');

  // Linked devices sub-page states (IMG_7021)
  const [showLinkDeviceForm, setShowLinkDeviceForm] = useState(false);
  const [linkDeviceLabel, setLinkDeviceLabel] = useState('');
  const [linkDevicePlatform, setLinkDevicePlatform] = useState('Web Desktop');
  const [linkingDeviceBusy, setLinkingDeviceBusy] = useState(false);
  const [showDevicesLearnMore, setShowDevicesLearnMore] = useState(false);

  // Profile editing (IMG_7001)
  const [editingProfileField, setEditingProfileField] = useState<'name' | 'bio' | 'username' | 'links' | null>(null);
  const [profileLink, setProfileLink] = useState<string>(() => {
    if (currentUser.profileLinks?.[0]) return currentUser.profileLinks[0];
    try {
      return localStorage.getItem(`meetyou_profile_link_${currentUser.uid}`) || '';
    } catch {
      return '';
    }
  });

  // Storage and data preferences (IMG_7005)
  const STORAGE_PREFS_KEY = `meetyou_storage_prefs_${currentUser.uid}`;
  const DEFAULT_STORAGE_PREFS = {
    useLessDataCalls: false,
    proxyEnabled: false,
    uploadQuality: 'Standard' as 'Standard' | 'HD',
    downloadQuality: 'Standard' as 'Standard' | 'High',
    autoPhotos: 'Wi-Fi and cellular' as 'Wi-Fi and cellular' | 'Wi-Fi' | 'Never',
    autoAudio: 'Wi-Fi' as 'Wi-Fi and cellular' | 'Wi-Fi' | 'Never',
    autoVideo: 'Wi-Fi' as 'Wi-Fi and cellular' | 'Wi-Fi' | 'Never',
    autoDocs: 'Wi-Fi' as 'Wi-Fi and cellular' | 'Wi-Fi' | 'Never',
  };
  const [storagePrefs, setStoragePrefs] = useState(() => {
    try {
      const raw = localStorage.getItem(STORAGE_PREFS_KEY);
      return raw ? { ...DEFAULT_STORAGE_PREFS, ...(JSON.parse(raw) as Partial<typeof DEFAULT_STORAGE_PREFS>) } : DEFAULT_STORAGE_PREFS;
    } catch {
      return DEFAULT_STORAGE_PREFS;
    }
  });
  const [showNetworkStats, setShowNetworkStats] = useState(false);

  const updateStoragePref = <K extends keyof typeof DEFAULT_STORAGE_PREFS>(
    key: K,
    value: (typeof DEFAULT_STORAGE_PREFS)[K],
  ) => {
    setStoragePrefs((prev) => {
      const next = { ...prev, [key]: value };
      try {
        localStorage.setItem(STORAGE_PREFS_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  const cycleAutoDl = (val: 'Wi-Fi and cellular' | 'Wi-Fi' | 'Never'): 'Wi-Fi and cellular' | 'Wi-Fi' | 'Never' => {
    if (val === 'Wi-Fi and cellular') return 'Wi-Fi';
    if (val === 'Wi-Fi') return 'Never';
    return 'Wi-Fi and cellular';
  };

  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [helpTab, setHelpTab] = useState<'terms' | 'privacy' | 'faq'>('terms');

  const inviteUrl = useMemo(() => {
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    return `${origin}/?invite=${currentUser.privateNumber}&ref=${encodeURIComponent(currentUser.displayName)}`;
  }, [currentUser.privateNumber, currentUser.displayName]);

  useEffect(() => {
    if (initialOpenStorage) {
      setActiveSheet('free-up-storage');
      onConsumedInitialStorage?.();
    }
  }, [initialOpenStorage, onConsumedInitialStorage]);

  useEffect(() => {
    if (initialOpenAppearance) {
      setActiveSheet('appearance');
      onConsumedInitialAppearance?.();
    }
  }, [initialOpenAppearance, onConsumedInitialAppearance]);

  useEffect(() => {
    setDisplayName(currentUser.displayName);
    setUsername(currentUser.username);
    setBio(currentUser.bio || '');
    setMoodNote(currentUser.moodNote || '');
    setPrivacy({ ...DEFAULT_PRIVACY, ...(currentUser.privacy || {}) });
    setRecoveryEmailInput(currentUser.recoveryEmail || '');
    setChatAppearance(currentUser.chatAppearance || loadChatAppearance(currentUser.uid));
    if (currentUser.profileLinks && currentUser.profileLinks.length > 0) {
      setProfileLink(currentUser.profileLinks[0]);
    }
  }, [currentUser]);

  const loadAuxData = async () => {
    try {
      const [b, stk] = await Promise.all([
        fetchBlockedUsers().catch(() => []),
        fetchStickersApi().catch(() => []),
      ]);
      setBlockedUsers(b);
      setStickers(stk);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    void loadAuxData();
  }, [currentUser.uid]);

  const loadStorageSummary = async () => {
    setStorageLoading(true);
    try {
      const summary = await fetchStorageSummaryApi();
      setStorageSummary(summary);
    } catch {
      // ignore
    } finally {
      setStorageLoading(false);
    }
  };

  useEffect(() => {
    if (activeSheet === 'free-up-storage') {
      void loadStorageSummary();
    }
  }, [activeSheet]);

  const stopQrCamera = () => {
    if (qrStreamRef.current) {
      qrStreamRef.current.getTracks().forEach((t) => t.stop());
      qrStreamRef.current = null;
    }
    setCameraScanActive(false);
  };

  useEffect(() => {
    if (activeSheet !== 'qr' || qrTab !== 'scan') {
      stopQrCamera();
    }
    return () => {
      stopQrCamera();
    };
  }, [activeSheet, qrTab]);

  const flash = (msg: string) => {
    setNotice(msg);
    setTimeout(() => setNotice(null), 2600);
  };

  const handleCopyNumber = async () => {
    const ok = await safeCopyText(currentUser.privateNumber);
    if (ok) {
      setCopiedNumber(true);
      window.setTimeout(() => setCopiedNumber(false), 1800);
    }
  };

  const handleCopyInvite = async (linkOnly = false) => {
    const appTitle = siteConfig?.appName || 'MEET YOU';
    const textToCopy = linkOnly
      ? inviteUrl
      : `Join me on ${appTitle}! Tap my personal invite link: ${inviteUrl} (or enter my 10-digit Private Number: ${formatPrivateNumber(currentUser.privateNumber)})`;
    const ok = await safeCopyText(textToCopy);
    if (ok) {
      flash(linkOnly ? 'Invite link copied to clipboard.' : 'Invite link & message copied.');
    } else {
      flash(`Share link: ${inviteUrl}`);
    }
  };

  const handleNativeShareInvite = async () => {
    const appTitle = siteConfig?.appName || 'MEET YOU';
    const shareText = `Chat privately with ${currentUser.displayName} on ${appTitle}. Tap to connect (${formatPrivateNumber(currentUser.privateNumber)}):`;
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: `Join me on ${appTitle}`,
          text: shareText,
          url: inviteUrl,
        });
        return;
      } catch {
        // user cancelled or share unsupported in iframe -> fall back to clipboard
      }
    }
    await handleCopyInvite(false);
  };

  const handlePhotoChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError(null);
    try {
      const uploaded = await uploadMediaFile(file, file.name);
      const updated = await updateMyProfile({ photoURL: uploaded.mediaUrl });
      onProfileUpdated(updated);
      flash('Profile photo updated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to upload photo.');
    }
  };

  const handleRemovePhoto = async () => {
    setError(null);
    try {
      const updated = await updateMyProfile({ photoURL: '' });
      onProfileUpdated(updated);
      flash('Profile photo removed.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to remove photo.');
    }
  };

  const handleSelectLanguage = async (code: AppLanguageCode) => {
    setError(null);
    setAppLanguage(code);
    setSavingLang(true);
    try {
      const updated = await updateMyProfile({ language: code });
      onProfileUpdated(updated);
      flash(`Language changed to ${getLanguageLabel(code)}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Saved language locally.');
    } finally {
      setSavingLang(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const cleanUser = username.trim().replace(/[^a-zA-Z0-9_]/g, '');
    if (cleanUser.length < 2) {
      setError('Username must be at least 2 alphanumeric characters.');
      return;
    }
    try {
      const cleanLink = profileLink.trim();
      try {
        localStorage.setItem(`meetyou_profile_link_${currentUser.uid}`, cleanLink);
      } catch {
        // ignore
      }
      const updated = await updateMyProfile({
        displayName: displayName.trim().slice(0, 48),
        username: cleanUser,
        bio: bio.trim().slice(0, 240),
        moodNote: moodNote.trim().slice(0, 80),
        profileLinks: cleanLink ? [cleanLink] : [],
        privacy,
      });
      onProfileUpdated(updated);
      setEditingProfileField(null);
      setActiveSheet(null);
      flash('Profile & privacy updated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update profile.');
    }
  };

  const handleSaveMood = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const updated = await updateMyProfile({ moodNote: moodNote.trim().slice(0, 80) });
      onProfileUpdated(updated);
      setActiveSheet(null);
      flash('Thought bubble note updated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save note.');
    }
  };

  const handleEnableNotifications = async () => {
    const perm = await requestBrowserNotificationPermission();
    setNotifPerm(perm);
    try {
      const updated = await updateMyProfile({ notificationsEnabled: perm === 'granted' });
      onProfileUpdated(updated);
    } catch {
      // ignore
    }
    flash(perm === 'granted' ? 'Browser notifications enabled.' : 'Permission not granted.');
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const updated = await changeMyPassword(currentUser.hasPassword ? currPass : undefined, newPass);
      onProfileUpdated(updated);
      setCurrPass('');
      setNewPass('');
      flash(currentUser.hasPassword ? 'Password updated.' : 'Password added to your account.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update password.');
    }
  };

  const handleExportAccountData = () => {
    const exportObj = {
      exportedAt: new Date().toISOString(),
      profile: currentUser,
      blockedUsers,
    };
    const blob = new Blob([JSON.stringify(exportObj, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `meetyou-account-${currentUser.privateNumber}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleSignOut = async () => {
    try {
      await logoutAccount();
    } catch {
      // Ensure local session clears even if offline
    } finally {
      wsClient.disconnect();
      onLoggedOut();
    }
  };

  const handleQrConnectTarget = async (rawValue: string) => {
    const inviteMatch = rawValue.match(/invite=(\d{10})/i);
    const collapsed = rawValue.replace(/[-.\s()]/g, '');
    const tenMatch = collapsed.match(/([2-9]\d{9})/);
    const digitsOnly = rawValue.replace(/\D/g, '');
    const match10 =
      inviteMatch?.[1] || tenMatch?.[1] || (digitsOnly.length >= 10 ? digitsOnly.slice(-10) : '');
    if (match10.length !== 10) {
      setError('Enter or scan a valid 10-digit Private Number or profile QR link.');
      return;
    }
    setError(null);
    setQrScanBusy(true);
    try {
      const found = await lookupUserByNumberApi(match10);
      if (!found) {
        setError('No account found with that 10-digit number.');
        return;
      }
      if (found.uid === currentUser.uid) {
        setError('That is your own Private Number.');
        return;
      }
      const cid = await createOrOpenDirectChatApi(found.uid);
      stopQrCamera();
      setActiveSheet(null);
      onOpenChat?.(cid);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to start chat from QR code.');
    } finally {
      setQrScanBusy(false);
    }
  };

  const handleStartQrCamera = async () => {
    setError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setError('Camera scanning is unavailable in this browser. Paste or type the 10-digit number below.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      qrStreamRef.current = stream;
      setCameraScanActive(true);
      setTimeout(() => {
        if (qrVideoRef.current) {
          qrVideoRef.current.srcObject = stream;
          void qrVideoRef.current.play().catch(() => {});
        }
      }, 40);

      const BarcodeCtor = (window as unknown as { BarcodeDetector?: new (opts: { formats: string[] }) => { detect: (src: HTMLVideoElement) => Promise<Array<{ rawValue: string }>> } }).BarcodeDetector;
      if (BarcodeCtor) {
        const detector = new BarcodeCtor({ formats: ['qr_code'] });
        const scanTick = async () => {
          if (!qrStreamRef.current || !qrVideoRef.current) return;
          try {
            const codes = await detector.detect(qrVideoRef.current);
            if (codes.length > 0 && codes[0].rawValue) {
              setQrScanInput(codes[0].rawValue);
              await handleQrConnectTarget(codes[0].rawValue);
              return;
            }
          } catch {
            // continue scanning
          }
          if (qrStreamRef.current) {
            window.setTimeout(() => void scanTick(), 450);
          }
        };
        window.setTimeout(() => void scanTick(), 500);
      }
    } catch {
      setError('Camera access denied. Paste or enter the 10-digit Private Number below.');
    }
  };

  const handleDeleteStorageItem = async (item: StorageLargeFileItem) => {
    try {
      await deleteConversationMediaApi(item.convId, item.msgId);
      await loadStorageSummary();
      flash(`Removed ${item.mediaName || 'media'} to free up space.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to remove file.');
    }
  };

  const updateAppearanceState = (patch: Partial<ChatAppearanceSettings>) => {
    const next = { ...chatAppearance, ...patch };
    setChatAppearance(next);
    saveChatAppearance(next, currentUser.uid);
    void updateMyProfile({ chatAppearance: next })
      .then((updated) => onProfileUpdated(updated))
      .catch(() => {});
  };

  const handleUploadWallpaper = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingWallpaper(true);
    setError(null);
    try {
      const uploaded = await uploadMediaFile(file, file.name);
      updateAppearanceState({
        wallpaperPreset: 'custom',
        customWallpaperUrl: uploaded.mediaUrl,
      });
      flash('Custom chat wallpaper applied.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to upload wallpaper.');
    } finally {
      setUploadingWallpaper(false);
    }
  };

  const qrShareUri = `meetyou://u/${currentUser.privateNumber}?t=${currentUser.qrToken || 'v1'}`;
  const qrDisplayUrl = `${(siteConfig?.appName || 'meetyou').toLowerCase().replace(/[^a-z0-9]/g, '')}.app/${currentUser.privateNumber}`;
  const qrMatrix = useMemo(() => buildQrMatrix(qrShareUri), [qrShareUri]);

  const handleSaveQrPng = () => {
    const canvas = document.createElement('canvas');
    const size = 400;
    canvas.width = size;
    canvas.height = 460;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    const pad = 44;
    const cell = (size - pad * 2) / qrMatrix.length;
    ctx.fillStyle = '#0B141A';
    qrMatrix.forEach((row, r) =>
      row.forEach((on, c) => {
        if (on) ctx.fillRect(pad + c * cell, pad + r * cell, Math.ceil(cell), Math.ceil(cell));
      }),
    );
    ctx.fillStyle = '#0284C7';
    ctx.font = 'bold 20px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(currentUser.displayName, size / 2, 412);
    ctx.fillStyle = '#475569';
    ctx.font = '15px monospace';
    ctx.fillText(formatPrivateNumber(currentUser.privateNumber), size / 2, 438);
    const a = document.createElement('a');
    a.href = canvas.toDataURL('image/png');
    a.download = `meetyou-qr-${currentUser.privateNumber}.png`;
    a.click();
    flash('QR code image saved.');
  };

  const myCustomStickers = stickers.filter((s) => s.creatorUid === currentUser.uid);

  interface MenuItem {
    id: string;
    label: string;
    detail?: string;
    icon: React.ReactNode;
    onClick: () => void;
    accent?: boolean;
  }

  const group1: MenuItem[] = [
    {
      id: 'favourites',
      label: tr(appLang, 'listsFavourites'),
      detail: favourites.length ? `${favourites.length}` : undefined,
      icon: <ListChecks className="w-4.5 h-4.5" />,
      onClick: () => setActiveSheet('favourites'),
    },
    {
      id: 'devices',
      label: tr(appLang, 'linkedDevices'),
      detail: `${currentUser.sessions?.length || 1}`,
      icon: <Laptop className="w-4.5 h-4.5" />,
      onClick: () => {
        setShowLinkDeviceForm(false);
        setActiveSheet('devices');
      },
    },
  ];

  const group2: MenuItem[] = [
    {
      id: 'account',
      label: tr(appLang, 'account'),
      detail: currentUser.twoStepEnabled ? '2FA On' : currentUser.hasPassword ? 'Protected' : 'No password',
      icon: <Lock className="w-4.5 h-4.5" />,
      onClick: () => setActiveSheet('account'),
    },
    {
      id: 'privacy',
      label: tr(appLang, 'privacy'),
      icon: <Shield className="w-4.5 h-4.5" />,
      onClick: () => {
        setPrivacySubView('main');
        setActiveSheet('privacy');
      },
    },
    {
      id: 'appearance',
      label: tr(appLang, 'appearance'),
      detail: darkMode ? 'Dark' : 'Light',
      icon: <Palette className="w-4.5 h-4.5" />,
      onClick: () => setActiveSheet('appearance'),
    },
    {
      id: 'language',
      label: tr(appLang, 'language'),
      detail: getLanguageLabel(currentUser.language || appLang),
      icon: <Globe className="w-4.5 h-4.5" />,
      onClick: () => setActiveSheet('language'),
    },
    {
      id: 'stickers',
      label: tr(appLang, 'stickerStudio'),
      detail: `${myCustomStickers.length} custom`,
      icon: <StickerIcon className="w-4.5 h-4.5" />,
      onClick: () => setActiveSheet('stickers'),
    },
    {
      id: 'notifications',
      label: tr(appLang, 'notifications'),
      detail: notifPerm === 'granted' ? 'On' : 'Off',
      icon: <Bell className="w-4.5 h-4.5" />,
      onClick: () => setActiveSheet('notifications'),
    },
    {
      id: 'storage',
      label: tr(appLang, 'storageData'),
      icon: <Database className="w-4.5 h-4.5" />,
      onClick: () => setActiveSheet('storage'),
    },
    ...(onOpenContacts
      ? [
          {
            id: 'contacts',
            label: tr(appLang, 'contactsDir'),
            detail: `${contacts.length}`,
            icon: <Users className="w-4.5 h-4.5" />,
            onClick: onOpenContacts,
          },
        ]
      : []),
  ];

  const filterRow = (item: MenuItem) => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return true;
    return item.label.toLowerCase().includes(q);
  };

  return (
    <div className="flex-1 h-full overflow-y-auto bg-[#F4F6F8] dark:bg-[#0B141A] p-4 sm:p-6">
      <div className="max-w-xl mx-auto space-y-5 pb-24 md:pb-8">
        {/* Top utility icons matching IMG_6992 */}
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={() => setShowSearchBar((v) => !v)}
            aria-label="Search settings"
            className="w-10 h-10 rounded-full bg-white dark:bg-[#1C2A33] border border-slate-200 dark:border-slate-800 flex items-center justify-center text-[#102A43] dark:text-white"
          >
            <Search className="w-4.5 h-4.5" />
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveSheet('qr')}
              aria-label="Show QR and Private Number"
              className="w-10 h-10 rounded-full bg-white dark:bg-[#1C2A33] border border-slate-200 dark:border-slate-800 flex items-center justify-center text-[#102A43] dark:text-white"
            >
              <QrCode className="w-4.5 h-4.5" />
            </button>
            <button
              type="button"
              onClick={() => setActiveSheet('profile')}
              aria-label="Edit profile"
              className="w-10 h-10 rounded-full bg-white dark:bg-[#1C2A33] border border-slate-200 dark:border-slate-800 flex items-center justify-center text-[#102A43] dark:text-white"
            >
              <PenLine className="w-4.5 h-4.5" />
            </button>
          </div>
        </div>

        {showSearchBar && (
          <input
            type="text"
            autoFocus
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search settings..."
            className="w-full min-h-[42px] px-4 py-2 rounded-xl bg-white dark:bg-[#1C2A33] border border-slate-200 dark:border-slate-800 text-sm"
          />
        )}

        {error && (
          <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 text-xs flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}
        {notice && (
          <div className="p-3 rounded-xl bg-[#EAF7FC] dark:bg-[#16324F] text-[#102A43] dark:text-[#87CEEB] text-xs flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{notice}</span>
          </div>
        )}

        {/* Centered Profile Header + Thought-Bubble Note (matching IMG_6992) */}
        <div className="flex flex-col items-center text-center pt-1 pb-2 space-y-2">
          <button
            type="button"
            onClick={() => setActiveSheet('mood')}
            className="px-4 py-1.5 rounded-full bg-white dark:bg-[#1C2A33] border border-slate-200 dark:border-slate-700 text-xs text-slate-500 dark:text-slate-300 hover:border-[#87CEEB] transition-colors"
          >
            {currentUser.moodNote || "Right now I'm..."}
          </button>

          <div className="relative inline-block">
            <label className="relative cursor-pointer group block">
              <Avatar src={currentUser.photoURL} name={currentUser.displayName} size="xl" />
              <span className="absolute bottom-0 right-0 w-7 h-7 rounded-full bg-[#0284C7] text-white border-2 border-white dark:border-[#0B141A] flex items-center justify-center">
                <Camera className="w-3.5 h-3.5" />
              </span>
              <input type="file" accept="image/*" onChange={handlePhotoChange} className="hidden" />
            </label>
            {currentUser.photoURL && (
              <button
                type="button"
                onClick={() => void handleRemovePhoto()}
                title={tr(appLang, 'removePhoto')}
                aria-label={tr(appLang, 'removePhoto')}
                className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-semibold text-red-500 dark:text-red-400 hover:underline"
              >
                <Trash2 className="w-3 h-3" />
                <span>{tr(appLang, 'removePhoto')}</span>
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => setActiveSheet('profile')}
            className="inline-flex items-center gap-1.5 font-display text-2xl font-bold text-[#102A43] dark:text-white"
          >
            <span>{currentUser.displayName}</span>
            <VerifiedBadge verified={currentUser.verified} size="md" />
            <ChevronDown className="w-4 h-4 text-slate-400" />
          </button>

          <button
            type="button"
            onClick={() => void handleCopyNumber()}
            className="inline-flex items-center gap-1.5 text-xs font-mono-tabular text-[#0284C7] dark:text-[#87CEEB] hover:underline"
          >
            <span>{formatPrivateNumber(currentUser.privateNumber)}</span>
            {copiedNumber ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3 h-3" />}
          </button>

          <button
            type="button"
            onClick={() => {
              setEditingProfileField('bio');
              setActiveSheet('profile');
            }}
            className="max-w-sm px-3 py-1 rounded-lg text-xs text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-[#1C2A33] transition-colors inline-flex items-center gap-1.5"
          >
            <span className="truncate">
              {currentUser.bio?.trim() ? currentUser.bio.trim() : 'Add bio'}
            </span>
            <PenLine className="w-3 h-3 text-[#0284C7] dark:text-[#87CEEB] shrink-0" />
          </button>
        </div>

        {/* Founder / Admin Console Card (when admin or founder) */}
        {currentUser.role !== 'user' && onOpenAdmin && (
          <button
            type="button"
            onClick={onOpenAdmin}
            className="w-full p-4 rounded-2xl bg-[#102A43] dark:bg-[#16324F] text-white flex items-center justify-between gap-3 hover:opacity-95 transition-opacity"
          >
            <div className="flex items-center gap-3 text-left">
              <ShieldCheck className="w-5 h-5 text-[#87CEEB] shrink-0" />
              <div>
                <div className="font-display font-bold text-sm">Founder God Console</div>
                <div className="text-xs text-slate-300">
                  Live eyes, edit any account, inspect chats, manage website
                </div>
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-[#87CEEB]" />
          </button>
        )}

        {/* Founder-only Custom Video Call Stream */}
        {currentUser.role === 'founder' && (
          <div className="bg-white dark:bg-[#161F27] border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <Video className="w-4.5 h-4.5 text-[#0284C7] dark:text-[#87CEEB] shrink-0" />
                <div>
                  <div className="text-sm font-semibold text-[#102A43] dark:text-white">
                    Founder Video Call Stream
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    Plays your uploaded video while ringing and during video calls instead of live camera.
                  </div>
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={Boolean(currentUser.useCustomCallVideo)}
                onClick={async () => {
                  try {
                    const updated = await updateMyProfile({
                      useCustomCallVideo: !currentUser.useCustomCallVideo,
                    });
                    onProfileUpdated(updated);
                  } catch (err) {
                    setError(err instanceof Error ? err.message : 'Unable to toggle call video.');
                  }
                }}
                className={`w-11 h-6 rounded-full transition-colors p-0.5 shrink-0 ${
                  currentUser.useCustomCallVideo ? 'bg-[#0284C7] dark:bg-[#87CEEB]' : 'bg-slate-300 dark:bg-slate-700'
                }`}
              >
                <span
                  className={`block w-5 h-5 rounded-full bg-white transition-transform ${
                    currentUser.useCustomCallVideo ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>
            {currentUser.customCallVideoUrl && (
              <video
                src={currentUser.customCallVideoUrl}
                controls
                muted
                playsInline
                className="w-full max-h-40 rounded-xl bg-black object-cover"
              />
            )}
            <div className="flex items-center gap-2">
              <label className="flex-1 min-h-[38px] px-3 py-2 rounded-xl bg-[#EAF7FC] dark:bg-[#16324F] text-[#0284C7] dark:text-[#87CEEB] text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer">
                <Upload className="w-3.5 h-3.5" />
                <span>
                  {uploadingCallVideo ? `Uploading video ${uploadingCallVideoPct}%...` : 'Upload Call Video'}
                </span>
                <input
                  type="file"
                  accept="video/mp4,video/quicktime,video/webm,video/*"
                  className="hidden"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (!file) return;
                    setUploadingCallVideo(true);
                    setUploadingCallVideoPct(0);
                    setError(null);
                    try {
                      const safeName =
                        file.name && file.name.includes('.') ? file.name : `call-video-${Date.now()}.mp4`;
                      const uploaded = await uploadMediaFile(file, safeName, setUploadingCallVideoPct);
                      const updated = await updateMyProfile({
                        customCallVideoUrl: uploaded.mediaUrl,
                        useCustomCallVideo: true,
                      });
                      onProfileUpdated(updated);
                      flash('Founder video call stream saved.');
                    } catch (err) {
                      setError(err instanceof Error ? err.message : 'Unable to upload call video.');
                    } finally {
                      setUploadingCallVideo(false);
                    }
                  }}
                />
              </label>
              {currentUser.customCallVideoUrl && (
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      const updated = await updateMyProfile({ customCallVideoUrl: '', useCustomCallVideo: false });
                      onProfileUpdated(updated);
                      flash('Cleared custom call video.');
                    } catch (err) {
                      setError(err instanceof Error ? err.message : 'Unable to clear call video.');
                    }
                  }}
                  className="min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-red-500"
                >
                  Clear
                </button>
              )}
            </div>
          </div>
        )}

        {/* Admin CMS Custom Features (settings_card) */}
        {(siteConfig?.customFeatures || [])
          .filter((f) => f.enabled && f.placement === 'settings_card')
          .map((feat) => {
            const safeUrl = feat.ctaUrl && /^(https?:\/\/|\/)/i.test(feat.ctaUrl.trim()) ? feat.ctaUrl.trim() : '';
            return (
              <div
                key={feat.id}
                className="p-4 rounded-2xl bg-white dark:bg-[#161F27] border border-slate-200 dark:border-slate-800 space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 font-display font-bold text-sm text-[#102A43] dark:text-white">
                    <Sparkles className="w-4 h-4 text-[#0284C7] dark:text-[#87CEEB]" />
                    <span>{feat.title}</span>
                  </div>
                  {feat.badge && (
                    <span className="px-2 py-0.5 rounded-full bg-[#EAF7FC] dark:bg-[#16324F] text-[#0284C7] dark:text-[#87CEEB] text-[10px] font-semibold">
                      {feat.badge}
                    </span>
                  )}
                </div>
                {feat.description && (
                  <p className="text-xs text-slate-500 dark:text-slate-300 leading-relaxed">{feat.description}</p>
                )}
                {safeUrl && (
                  <a
                    href={safeUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#0284C7] dark:text-[#87CEEB] hover:underline"
                  >
                    <span>{feat.ctaLabel || 'Open link'}</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )}
              </div>
            );
          })}

        {/* Group 1 Card (matching IMG_6992) */}
        <div className="bg-white dark:bg-[#161F27] border border-slate-200 dark:border-slate-800 rounded-2xl divide-y divide-slate-100 dark:divide-slate-800 overflow-hidden">
          {group1.filter(filterRow).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={item.onClick}
              className="w-full px-4 py-3.5 flex items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-[#1C2A33] text-left transition-colors"
            >
              <div className="flex items-center gap-3.5 text-[#102A43] dark:text-white">
                <span className="text-slate-500 dark:text-slate-300">{item.icon}</span>
                <span className="text-sm font-medium">{item.label}</span>
              </div>
              <div className="flex items-center gap-2 text-xs text-slate-400">
                {item.detail && (
                  <span
                    className={
                      item.detail === 'New'
                        ? 'px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-500 font-semibold'
                        : 'font-mono-tabular'
                    }
                  >
                    {item.detail}
                  </span>
                )}
                <ChevronRight className="w-4 h-4" />
              </div>
            </button>
          ))}
        </div>

        {/* Group 2 Card (matching IMG_6993) */}
        <div className="bg-white dark:bg-[#161F27] border border-slate-200 dark:border-slate-800 rounded-2xl divide-y divide-slate-100 dark:divide-slate-800 overflow-hidden">
          {group2.filter(filterRow).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={item.onClick}
              className="w-full px-4 py-3.5 flex items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-[#1C2A33] text-left transition-colors"
            >
              <div className="flex items-center gap-3.5 text-[#102A43] dark:text-white">
                <span className="text-slate-500 dark:text-slate-300">{item.icon}</span>
                <span className="text-sm font-medium">{item.label}</span>
              </div>
              <div className="flex items-center gap-2 text-xs text-slate-400">
                {item.detail && <span>{item.detail}</span>}
                <ChevronRight className="w-4 h-4" />
              </div>
            </button>
          ))}
        </div>

        {/* Group 3: Invite, Help, Sign Out (matching IMG_6993) */}
        <div className="space-y-3">
          <button
            type="button"
            onClick={() => setActiveSheet('invite')}
            className="w-full px-4 py-3.5 rounded-2xl bg-white dark:bg-[#161F27] border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-[#1C2A33] text-left"
          >
            <div className="flex items-center gap-3.5 text-[#102A43] dark:text-white">
              <Heart className="w-4.5 h-4.5 text-slate-500 dark:text-slate-300" />
              <span className="text-sm font-medium">{tr(appLang, 'inviteFriend')}</span>
            </div>
            <ChevronRight className="w-4 h-4 text-slate-400" />
          </button>

          <button
            type="button"
            onClick={() => setActiveSheet('help')}
            className="w-full px-4 py-3.5 rounded-2xl bg-white dark:bg-[#161F27] border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-[#1C2A33] text-left"
          >
            <div className="flex items-center gap-3.5 text-[#102A43] dark:text-white">
              <HelpCircle className="w-4.5 h-4.5 text-slate-500 dark:text-slate-300" />
              <span className="text-sm font-medium">{tr(appLang, 'helpPolicies')}</span>
            </div>
            <ChevronRight className="w-4 h-4 text-slate-400" />
          </button>

          <button
            type="button"
            onClick={() => void handleSignOut()}
            className="w-full px-4 py-3.5 rounded-2xl bg-white dark:bg-[#161F27] border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 hover:bg-red-50 dark:hover:bg-red-950/30 text-left text-red-600 dark:text-red-400"
          >
            <div className="flex items-center gap-3.5">
              <LogOut className="w-4.5 h-4.5" />
              <span className="text-sm font-semibold">{tr(appLang, 'signOut')}</span>
            </div>
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Sub-sheets / Modals for every menu row */}
      {activeSheet && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setActiveSheet(null)}
        >
          <div
            className="w-full max-w-lg max-h-[88vh] overflow-y-auto bg-white dark:bg-[#102A43] border border-slate-200 dark:border-slate-700 rounded-2xl p-5 sm:p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <button
                type="button"
                onClick={() => {
                  if (activeSheet === 'privacy' && privacySubView !== 'main') {
                    setPrivacySubView('main');
                  } else {
                    setActiveSheet(null);
                  }
                }}
                aria-label="Back"
                className="w-8 h-8 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center text-[#102A43] dark:text-white"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
              <h2 className="font-display font-bold text-base text-[#102A43] dark:text-white">
                {activeSheet === 'qr'
                  ? 'Profile sharing'
                  : activeSheet === 'mood'
                    ? 'Thought Bubble Note'
                    : activeSheet === 'devices'
                      ? 'Linked devices'
                      : activeSheet === 'stickers'
                        ? 'Sticker Studio'
                        : activeSheet === 'appearance'
                          ? tr(appLang, 'appearance')
                          : activeSheet === 'language'
                            ? tr(appLang, 'language')
                            : activeSheet === 'storage'
                              ? tr(appLang, 'storageData')
                              : activeSheet === 'free-up-storage'
                                ? 'Free up storage'
                                : activeSheet === 'profile'
                                  ? tr(appLang, 'profile')
                                  : activeSheet === 'invite'
                                    ? 'Invite Friends'
                                    : activeSheet === 'help'
                                      ? 'Terms & Privacy'
                                      : activeSheet.charAt(0).toUpperCase() + activeSheet.slice(1)}
              </h2>
              <button
                type="button"
                onClick={() => setActiveSheet(null)}
                aria-label="Close"
                className="w-8 h-8 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {activeSheet === 'mood' && (
              <form onSubmit={handleSaveMood} className="space-y-4">
                <input
                  type="text"
                  autoFocus
                  maxLength={80}
                  value={moodNote}
                  onChange={(e) => setMoodNote(e.target.value)}
                  placeholder="Right now I'm..."
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F4F6F8] dark:bg-[#0B1929] text-sm"
                />
                <div className="flex flex-wrap gap-2">
                  {['Working ⚡', 'Available 💬', 'At the gym 💪', 'Busy 🔕', 'Creating stickers ✨'].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setMoodNote(preset)}
                      className="px-3 py-1 rounded-full bg-[#EAF7FC] dark:bg-[#16324F] text-xs font-medium text-[#0284C7] dark:text-[#87CEEB]"
                    >
                      {preset}
                    </button>
                  ))}
                </div>
                <button type="submit" className="w-full min-h-[44px] rounded-xl bg-[#0284C7] text-white text-xs font-semibold">
                  Save Note
                </button>
              </form>
            )}

            {activeSheet === 'qr' && (
              <div className="space-y-5 py-1">
                {/* Segmented Pill Toggle matching IMG_7012: Share profile | Scan code */}
                <div className="grid grid-cols-2 p-1 rounded-full bg-[#F4F6F8] dark:bg-[#0B1929] border border-slate-200 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => setQrTab('share')}
                    className={`py-2 rounded-full text-xs font-semibold transition-colors ${
                      qrTab === 'share'
                        ? 'bg-white dark:bg-[#1C2A33] text-[#102A43] dark:text-white shadow-xs'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    Share profile
                  </button>
                  <button
                    type="button"
                    onClick={() => setQrTab('scan')}
                    className={`py-2 rounded-full text-xs font-semibold transition-colors ${
                      qrTab === 'scan'
                        ? 'bg-white dark:bg-[#1C2A33] text-[#102A43] dark:text-white shadow-xs'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    Scan code
                  </button>
                </div>

                {qrTab === 'share' ? (
                  <div className="space-y-4">
                    {/* Profile QR Card */}
                    <div className="rounded-3xl bg-[#F4F6F8] dark:bg-[#0B1929] border border-slate-200 dark:border-slate-800 p-6 flex flex-col items-center text-center space-y-4">
                      <div className="p-4 rounded-2xl bg-white shadow-xs relative">
                        <svg
                          viewBox={`0 0 ${qrMatrix.length} ${qrMatrix.length}`}
                          className="w-48 h-48 block"
                          shapeRendering="crispEdges"
                        >
                          <rect width={qrMatrix.length} height={qrMatrix.length} fill="#FFFFFF" />
                          {qrMatrix.map((row, r) =>
                            row.map((on, c) =>
                              on ? (
                                <rect key={`${r}-${c}`} x={c} y={r} width={1} height={1} fill="#0B141A" />
                              ) : null,
                            ),
                          )}
                        </svg>
                        <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                          <div className="w-11 h-11 rounded-full bg-white p-0.5 shadow-md flex items-center justify-center">
                            <Avatar src={currentUser.photoURL} name={currentUser.displayName} size="sm" />
                          </div>
                        </div>
                      </div>

                      <div className="space-y-1">
                        <div className="font-display text-lg font-bold text-[#102A43] dark:text-white">
                          {currentUser.displayName}
                        </div>
                        <div className="text-xs font-mono-tabular text-[#0284C7] dark:text-[#87CEEB]">
                          {qrDisplayUrl}
                        </div>
                        <div className="text-xs font-mono-tabular text-slate-500">
                          {formatPrivateNumber(currentUser.privateNumber)}
                        </div>
                      </div>
                    </div>

                    {/* Share link via row matching IMG_7012 */}
                    <div className="space-y-2">
                      <div className="text-xs font-semibold text-slate-500 dark:text-slate-400 px-1">Share link via</div>
                      <div className="grid grid-cols-4 gap-2">
                        <button
                          type="button"
                          onClick={async () => {
                            if (navigator.share) {
                              try {
                                await navigator.share({
                                  title: `${currentUser.displayName} on ${siteConfig?.appName || 'MEET YOU'}`,
                                  text: `Message me on ${siteConfig?.appName || 'MEET YOU'}! Private Number: ${formatPrivateNumber(currentUser.privateNumber)}`,
                                  url: `https://${qrDisplayUrl}`,
                                });
                                return;
                              } catch {
                                // fall through to clipboard
                              }
                            }
                            await handleCopyInvite();
                          }}
                          className="py-3 rounded-2xl bg-[#F4F6F8] dark:bg-[#0B1929] border border-slate-200 dark:border-slate-800 flex flex-col items-center gap-1.5 text-[11px] font-semibold hover:border-[#87CEEB]"
                        >
                          <Share2 className="w-4.5 h-4.5 text-[#0284C7] dark:text-[#87CEEB]" />
                          <span>Share</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleCopyInvite()}
                          className="py-3 rounded-2xl bg-[#F4F6F8] dark:bg-[#0B1929] border border-slate-200 dark:border-slate-800 flex flex-col items-center gap-1.5 text-[11px] font-semibold hover:border-[#87CEEB]"
                        >
                          <MessageSquare className="w-4.5 h-4.5 text-[#0284C7] dark:text-[#87CEEB]" />
                          <span>Invite</span>
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            const ok = await safeCopyText(qrShareUri);
                            if (ok) {
                              flash('Profile QR link copied.');
                            } else {
                              await handleCopyNumber();
                            }
                          }}
                          className="py-3 rounded-2xl bg-[#F4F6F8] dark:bg-[#0B1929] border border-slate-200 dark:border-slate-800 flex flex-col items-center gap-1.5 text-[11px] font-semibold hover:border-[#87CEEB]"
                        >
                          <Link2 className="w-4.5 h-4.5 text-[#0284C7] dark:text-[#87CEEB]" />
                          <span>Copy link</span>
                        </button>
                        <button
                          type="button"
                          onClick={handleSaveQrPng}
                          className="py-3 rounded-2xl bg-[#F4F6F8] dark:bg-[#0B1929] border border-slate-200 dark:border-slate-800 flex flex-col items-center gap-1.5 text-[11px] font-semibold hover:border-[#87CEEB]"
                        >
                          <Download className="w-4.5 h-4.5 text-[#0284C7] dark:text-[#87CEEB]" />
                          <span>Save QR</span>
                        </button>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          const updated = await rotateQrTokenApi();
                          onProfileUpdated(updated);
                          flash('QR code reset. Previous QR links are invalidated.');
                        } catch (err) {
                          setError(err instanceof Error ? err.message : 'Unable to reset QR code.');
                        }
                      }}
                      className="w-full min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 flex items-center justify-center gap-2 hover:bg-slate-50 dark:hover:bg-[#16324F]"
                    >
                      <RefreshCw className="w-3.5 h-3.5" /> Reset QR code
                    </button>
                  </div>
                ) : (
                  <div className="space-y-4">
                    <div className="rounded-2xl bg-[#0B141A] border border-slate-800 overflow-hidden aspect-square max-h-64 w-full flex flex-col items-center justify-center relative">
                      {cameraScanActive ? (
                        <video ref={qrVideoRef} className="w-full h-full object-cover" muted playsInline />
                      ) : (
                        <div className="text-center p-6 space-y-3">
                          <ScanLine className="w-12 h-12 mx-auto text-[#87CEEB]" />
                          <p className="text-xs text-slate-300">
                            Scan another member&apos;s QR code or paste their profile link / 10-digit number below.
                          </p>
                          <button
                            type="button"
                            onClick={() => void handleStartQrCamera()}
                            className="px-4 py-2 rounded-xl bg-[#0284C7] text-white text-xs font-semibold"
                          >
                            Start Camera Scanner
                          </button>
                        </div>
                      )}
                    </div>

                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        void handleQrConnectTarget(qrScanInput);
                      }}
                      className="space-y-2.5"
                    >
                      <input
                        type="text"
                        value={qrScanInput}
                        onChange={(e) => setQrScanInput(e.target.value)}
                        placeholder="Paste QR link or enter 10-digit number..."
                        className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F4F6F8] dark:bg-[#0B1929] text-sm font-mono-tabular"
                      />
                      <button
                        type="submit"
                        disabled={qrScanBusy || qrScanInput.replace(/\D/g, '').length < 10}
                        className="w-full min-h-[44px] rounded-xl bg-[#0284C7] text-white text-xs font-semibold disabled:opacity-50"
                      >
                        {qrScanBusy ? 'Looking up number...' : 'Open Private Chat'}
                      </button>
                    </form>
                  </div>
                )}
              </div>
            )}

            {activeSheet === 'profile' && (
              <form onSubmit={handleSaveProfile} className="space-y-5">
                {/* Centered Avatar + Edit photo + Remove photo */}
                <div className="flex flex-col items-center gap-2.5 pt-1">
                  <Avatar src={currentUser.photoURL} name={displayName || currentUser.displayName} size="xl" />
                  <div className="flex items-center gap-4">
                    <label className="text-sm font-semibold text-[#0284C7] dark:text-[#87CEEB] cursor-pointer hover:underline">
                      {tr(appLang, 'editPhoto')}
                      <input type="file" accept="image/*" onChange={handlePhotoChange} className="hidden" />
                    </label>
                    {currentUser.photoURL && (
                      <button
                        type="button"
                        onClick={() => void handleRemovePhoto()}
                        className="text-sm font-semibold text-red-500 dark:text-red-400 hover:underline flex items-center gap-1"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>{tr(appLang, 'removePhoto')}</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Grouped Profile Card matching IMG_7001 */}
                <div className="bg-[#F4F6F8] dark:bg-[#0B1929] border border-slate-200 dark:border-slate-800 rounded-2xl divide-y divide-slate-200/70 dark:divide-slate-800 overflow-hidden">
                  {/* Name */}
                  <div className="px-4 py-3.5">
                    <button
                      type="button"
                      onClick={() => setEditingProfileField(editingProfileField === 'name' ? null : 'name')}
                      className="w-full flex items-center justify-between gap-3 text-left"
                    >
                      <span className="text-sm font-medium text-[#102A43] dark:text-white">Name</span>
                      <span className="flex items-center gap-1.5 text-sm text-slate-600 dark:text-slate-300 truncate max-w-[60%]">
                        <span className="truncate">{displayName}</span>
                        <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                      </span>
                    </button>
                    {editingProfileField === 'name' && (
                      <input
                        type="text"
                        required
                        autoFocus
                        value={displayName}
                        onChange={(e) => setDisplayName(e.target.value)}
                        className="mt-2.5 w-full px-3 py-2 rounded-xl border border-[#87CEEB] bg-white dark:bg-[#102A43] text-sm"
                      />
                    )}
                  </div>

                  {/* Bio */}
                  <div className="px-4 py-3.5">
                    <button
                      type="button"
                      onClick={() => setEditingProfileField(editingProfileField === 'bio' ? null : 'bio')}
                      className="w-full flex items-center justify-between gap-3 text-left"
                    >
                      <span className="text-sm font-medium text-[#102A43] dark:text-white">Bio</span>
                      <span className="flex items-center gap-1.5 text-sm truncate max-w-[65%]">
                        <span className={bio.trim() ? 'text-slate-600 dark:text-slate-300 truncate' : 'text-[#0284C7] dark:text-[#87CEEB]'}>
                          {bio.trim() || 'Add a bio'}
                        </span>
                        <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                      </span>
                    </button>
                    {editingProfileField === 'bio' && (
                      <div className="mt-2.5 space-y-1.5">
                        <textarea
                          rows={3}
                          autoFocus
                          maxLength={240}
                          value={bio}
                          onChange={(e) => setBio(e.target.value)}
                          placeholder="Write your bio..."
                          className="w-full px-3 py-2 rounded-xl border border-[#87CEEB] bg-white dark:bg-[#102A43] text-sm text-[#102A43] dark:text-white resize-none focus:outline-none"
                        />
                        <div className="flex items-center justify-between text-[11px] text-slate-400 px-0.5">
                          <span className="tabular-nums">{bio.length}/240</span>
                          {bio.trim() && (
                            <button
                              type="button"
                              onClick={() => setBio('')}
                              className="text-red-500 dark:text-red-400 font-semibold hover:underline"
                            >
                              Clear bio
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Username */}
                  <div className="px-4 py-3.5">
                    <button
                      type="button"
                      onClick={() => setEditingProfileField(editingProfileField === 'username' ? null : 'username')}
                      className="w-full flex items-center justify-between gap-3 text-left"
                    >
                      <span className="text-sm font-medium text-[#102A43] dark:text-white">Username</span>
                      <span className="flex items-center gap-1.5 text-sm truncate max-w-[65%]">
                        <span className={username.trim() ? 'text-slate-600 dark:text-slate-300 truncate' : 'text-[#0284C7] dark:text-[#87CEEB]'}>
                          {username.trim() ? `@${username}` : 'Reserve username'}
                        </span>
                        <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                      </span>
                    </button>
                    {editingProfileField === 'username' && (
                      <input
                        type="text"
                        required
                        autoFocus
                        value={username}
                        onChange={(e) => setUsername(e.target.value)}
                        className="mt-2.5 w-full px-3 py-2 rounded-xl border border-[#87CEEB] bg-white dark:bg-[#102A43] text-sm"
                      />
                    )}
                  </div>

                  {/* Private number */}
                  <button
                    type="button"
                    onClick={() => void handleCopyNumber()}
                    className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-white/60 dark:hover:bg-[#16324F]/40"
                  >
                    <span className="text-sm font-medium text-[#102A43] dark:text-white">Private number</span>
                    <span className="flex items-center gap-1.5 text-sm font-mono-tabular text-slate-500 dark:text-slate-300">
                      <span>{copiedNumber ? 'Copied!' : formatPrivateNumber(currentUser.privateNumber)}</span>
                      <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                    </span>
                  </button>

                  {/* Links */}
                  <div className="px-4 py-3.5">
                    <button
                      type="button"
                      onClick={() => setEditingProfileField(editingProfileField === 'links' ? null : 'links')}
                      className="w-full flex items-center justify-between gap-3 text-left"
                    >
                      <span className="text-sm font-medium text-[#102A43] dark:text-white">Links</span>
                      <span className="flex items-center gap-1.5 text-sm truncate max-w-[65%]">
                        <span className={profileLink.trim() ? 'text-slate-600 dark:text-slate-300 truncate' : 'text-[#0284C7] dark:text-[#87CEEB]'}>
                          {profileLink.trim() || 'Add links'}
                        </span>
                        <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                      </span>
                    </button>
                    {editingProfileField === 'links' && (
                      <input
                        type="url"
                        autoFocus
                        value={profileLink}
                        onChange={(e) => setProfileLink(e.target.value)}
                        placeholder="https://example.com"
                        className="mt-2.5 w-full px-3 py-2 rounded-xl border border-[#87CEEB] bg-white dark:bg-[#102A43] text-sm"
                      />
                    )}
                  </div>
                </div>

                <button type="submit" className="w-full min-h-[44px] rounded-xl bg-[#0284C7] text-white text-xs font-semibold">
                  {tr(appLang, 'saveProfile')}
                </button>
              </form>
            )}

            {activeSheet === 'language' && (
              <div className="space-y-3">
                <p className="text-xs text-slate-500 dark:text-slate-400 px-1">
                  Choose your preferred language for MEET YOU menus, chats, and settings.
                </p>
                <div className="bg-[#F4F6F8] dark:bg-[#0B1929] border border-slate-200 dark:border-slate-800 rounded-2xl divide-y divide-slate-200/70 dark:divide-slate-800 overflow-hidden max-h-[55vh] overflow-y-auto">
                  {SUPPORTED_LANGUAGES.map((langOpt) => {
                    const currentCode = normalizeLanguageCode(currentUser.language || appLang);
                    const isSelected = currentCode === langOpt.code;
                    return (
                      <button
                        key={langOpt.code}
                        type="button"
                        disabled={savingLang}
                        onClick={() => void handleSelectLanguage(langOpt.code)}
                        className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-white/60 dark:hover:bg-[#16324F]/40 transition-colors"
                      >
                        <div>
                          <div className="text-sm font-semibold text-[#102A43] dark:text-white">
                            {langOpt.nativeName}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            {langOpt.name}
                          </div>
                        </div>
                        {isSelected && <Check className="w-4.5 h-4.5 text-[#0284C7] dark:text-[#87CEEB] shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {activeSheet === 'favourites' && (
              <div className="space-y-3">
                {favourites.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    Star favourite people from Contacts or Calls to see them grouped here.
                  </p>
                ) : (
                  contacts
                    .filter((c) => favourites.includes(c.contactUid))
                    .map((c) => (
                      <div key={c.contactUid} className="flex items-center justify-between p-2.5 rounded-xl bg-[#F4F6F8] dark:bg-[#0B1929]">
                        <div className="flex items-center gap-2.5">
                          <Avatar src={c.photoURL} name={c.displayName} size="sm" />
                          <div>
                            <div className="text-xs font-semibold">{c.displayName}</div>
                            <div className="text-[11px] font-mono-tabular text-slate-500">
                              {formatPrivateNumber(c.privateNumber)}
                            </div>
                          </div>
                        </div>
                        {onOpenChat && (
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                const cid = await createOrOpenDirectChatApi(c.contactUid);
                                setActiveSheet(null);
                                onOpenChat(cid);
                              } catch (err) {
                                setError(err instanceof Error ? err.message : 'Unable to open chat.');
                              }
                            }}
                            className="px-3 py-1 rounded-lg bg-[#0284C7] text-white text-xs font-semibold"
                          >
                            Chat
                          </button>
                        )}
                      </div>
                    ))
                )}
              </div>
            )}

            {activeSheet === 'devices' && (
              <div className="space-y-5 pt-1">
                {/* Illustration matching IMG_7021 */}
                <div className="flex flex-col items-center text-center space-y-3">
                  <svg viewBox="0 0 220 120" className="w-48 h-28" aria-hidden="true">
                    <rect x="26" y="24" width="44" height="72" rx="8" fill="#E0F2FE" stroke="#0284C7" strokeWidth="2.5" />
                    <circle cx="48" cy="88" r="2.5" fill="#0284C7" />
                    <path d="M126 30h60l-8 44h-58z" fill="#0284C7" opacity="0.9" />
                    <path d="M108 74h76l8 16h-88z" fill="#0369A1" />
                    <rect x="82" y="34" width="46" height="32" rx="10" fill="#FFFFFF" stroke="#0F172A" strokeWidth="2" />
                    <path
                      d="M105 56s-8-5.2-8-10.5c0-2.8 2.2-5 4.8-5 1.5 0 2.7.7 3.2 1.8.5-1.1 1.7-1.8 3.2-1.8 2.6 0 4.8 2.2 4.8 5 0 5.3-8 10.5-8 10.5z"
                      fill="#10B981"
                    />
                  </svg>
                  <div className="space-y-1.5 max-w-xs">
                    <h3 className="font-display text-xl font-bold text-[#102A43] dark:text-white leading-snug">
                      Use {siteConfig?.appName || 'MEET YOU'} on other devices
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                      You can link other devices to this account, including Windows, Mac and Web.{' '}
                      <button
                        type="button"
                        onClick={() => setShowDevicesLearnMore((v) => !v)}
                        className="text-[#0284C7] dark:text-[#87CEEB] font-semibold hover:underline"
                      >
                        Learn more
                      </button>
                    </p>
                    {showDevicesLearnMore && (
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 bg-[#F4F6F8] dark:bg-[#0B1929] rounded-xl p-2.5">
                        Linked devices stay synced in real time so you can continue your chats anywhere.
                      </p>
                    )}
                  </div>
                </div>

                {/* Active sessions */}
                {(currentUser.sessions || []).length > 0 && (
                  <div className="space-y-1.5">
                    <div className="text-xs font-semibold text-slate-500 dark:text-slate-400 px-1">
                      Linked devices ({currentUser.sessions?.length || 0})
                    </div>
                    <div className="bg-[#F4F6F8] dark:bg-[#0B1929] border border-slate-200 dark:border-slate-800 rounded-2xl divide-y divide-slate-200/70 dark:divide-slate-800 overflow-hidden">
                      {(currentUser.sessions || []).map((s) => (
                        <div key={s.deviceId} className="px-4 py-3 flex items-center justify-between gap-2 text-xs">
                          <div className="min-w-0">
                            <div className="font-semibold text-[#102A43] dark:text-white truncate">{s.label}</div>
                            <div className="text-slate-500 truncate max-w-[200px]">
                              {s.platform} · {new Date(s.lastActiveAt).toLocaleDateString()}
                            </div>
                          </div>
                          {(currentUser.sessions?.length || 0) > 1 && (
                            <button
                              type="button"
                              onClick={async () => {
                                try {
                                  const updated = await removeDeviceSessionApi(s.deviceId);
                                  onProfileUpdated(updated);
                                  flash(`Removed "${s.label}".`);
                                } catch (err) {
                                  setError(err instanceof Error ? err.message : 'Unable to remove device.');
                                }
                              }}
                              className="px-2.5 py-1 rounded-lg bg-red-500/10 text-red-500 font-semibold shrink-0"
                            >
                              Remove
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {showLinkDeviceForm ? (
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      if (!linkDeviceLabel.trim()) return;
                      setLinkingDeviceBusy(true);
                      try {
                        const res = await linkDeviceSessionApi({
                          label: linkDeviceLabel.trim(),
                          platform: linkDevicePlatform,
                        });
                        onProfileUpdated(res.user);
                        setLinkDeviceLabel('');
                        setShowLinkDeviceForm(false);
                        flash(`Linked "${res.device.label}".`);
                      } catch (err) {
                        setError(err instanceof Error ? err.message : 'Unable to link device.');
                      } finally {
                        setLinkingDeviceBusy(false);
                      }
                    }}
                    className="p-3.5 rounded-2xl bg-[#F4F6F8] dark:bg-[#0B1929] border border-slate-200 dark:border-slate-800 space-y-2.5"
                  >
                    <input
                      type="text"
                      required
                      value={linkDeviceLabel}
                      onChange={(e) => setLinkDeviceLabel(e.target.value)}
                      placeholder="Device name (e.g. MacBook Pro)"
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#102A43] text-xs"
                    />
                    <select
                      value={linkDevicePlatform}
                      onChange={(e) => setLinkDevicePlatform(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#102A43] text-xs"
                    >
                      <option value="Web Desktop">Web Desktop</option>
                      <option value="macOS App">macOS App</option>
                      <option value="Windows App">Windows App</option>
                      <option value="Tablet Companion">Tablet Companion</option>
                    </select>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => setShowLinkDeviceForm(false)}
                        className="flex-1 min-h-[38px] rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={linkingDeviceBusy}
                        className="flex-1 min-h-[38px] rounded-xl bg-[#0284C7] text-white text-xs font-semibold disabled:opacity-50"
                      >
                        {linkingDeviceBusy ? 'Linking...' : 'Confirm Link'}
                      </button>
                    </div>
                  </form>
                ) : (
                  <button
                    type="button"
                    onClick={() => setShowLinkDeviceForm(true)}
                    className="w-full min-h-[44px] rounded-xl bg-[#0284C7] dark:bg-[#87CEEB] text-white dark:text-[#102A43] text-sm font-semibold"
                  >
                    Link a device
                  </button>
                )}

                <p className="text-[11px] text-slate-400 text-center flex items-center justify-center gap-1.5">
                  <Lock className="w-3 h-3 shrink-0" />
                  <span>Your personal messages are end-to-end encrypted on all of your devices.</span>
                </p>
              </div>
            )}

            {activeSheet === 'account' && (
              <div className="space-y-5">
                {/* Add account card matching IMG_7011 */}
                <button
                  type="button"
                  onClick={() => void handleSignOut()}
                  className="w-full px-4 py-3.5 rounded-2xl bg-[#F4F6F8] dark:bg-[#0B1929] border border-slate-200 dark:border-slate-800 flex items-center justify-between text-sm font-medium text-[#102A43] dark:text-white hover:bg-slate-100 dark:hover:bg-[#16324F]"
                >
                  <span>Add or switch account</span>
                  <ChevronRight className="w-4 h-4 text-slate-400" />
                </button>

                {/* Login and security */}
                <div className="space-y-1.5">
                  <div className="text-xs font-semibold text-slate-500 dark:text-slate-400 px-1">Login and security</div>
                  <div className="bg-[#F4F6F8] dark:bg-[#0B1929] border border-slate-200 dark:border-slate-800 rounded-2xl divide-y divide-slate-200/70 dark:divide-slate-800 overflow-hidden">
                    {/* Passkeys */}
                    <div>
                      <button
                        type="button"
                        onClick={() => setAccountSection(accountSection === 'passkeys' ? 'none' : 'passkeys')}
                        className="w-full px-4 py-3.5 flex items-center justify-between text-sm text-[#102A43] dark:text-white hover:bg-white/60 dark:hover:bg-[#16324F]/40"
                      >
                        <span className="flex items-center gap-2.5">
                          <Fingerprint className="w-4 h-4 text-slate-500" />
                          <span>Passkeys</span>
                        </span>
                        <span className="flex items-center gap-1.5 text-xs text-slate-400">
                          <span>{(currentUser.passkeys || []).length || 'None'}</span>
                          <ChevronRight className="w-4 h-4" />
                        </span>
                      </button>
                      {accountSection === 'passkeys' && (
                        <div className="px-4 pb-3.5 space-y-2.5">
                          {(currentUser.passkeys || []).map((pk) => (
                            <div key={pk.id} className="flex items-center justify-between p-2.5 rounded-xl bg-white dark:bg-[#102A43] text-xs">
                              <div>
                                <div className="font-semibold">{pk.label}</div>
                                <div className="text-[10px] text-slate-400">{new Date(pk.createdAt).toLocaleDateString()}</div>
                              </div>
                              <button
                                type="button"
                                onClick={async () => {
                                  try {
                                    const updated = await deletePasskeyApi(pk.id);
                                    onProfileUpdated(updated);
                                    flash('Passkey removed.');
                                  } catch (err) {
                                    setError(err instanceof Error ? err.message : 'Unable to remove passkey.');
                                  }
                                }}
                                className="text-red-500 p-1"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ))}
                          <div className="flex gap-2">
                            <input
                              type="text"
                              value={passkeyLabel}
                              onChange={(e) => setPasskeyLabel(e.target.value)}
                              placeholder="Passkey device label (e.g. My Phone)"
                              className="flex-1 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#102A43] text-xs"
                            />
                            <button
                              type="button"
                              disabled={accountBusy}
                              onClick={async () => {
                                setAccountBusy(true);
                                try {
                                  const updated = await addPasskeyApi(passkeyLabel.trim() || 'Trusted Device');
                                  onProfileUpdated(updated);
                                  setPasskeyLabel('');
                                  flash('Device passkey registered.');
                                } catch (err) {
                                  setError(err instanceof Error ? err.message : 'Unable to register passkey.');
                                } finally {
                                  setAccountBusy(false);
                                }
                              }}
                              className="px-3.5 py-2 rounded-xl bg-[#0284C7] text-white text-xs font-semibold"
                            >
                              Add
                            </button>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Password */}
                    <div>
                      <button
                        type="button"
                        onClick={() => setAccountSection(accountSection === 'password' ? 'none' : 'password')}
                        className="w-full px-4 py-3.5 flex items-center justify-between text-sm text-[#102A43] dark:text-white hover:bg-white/60 dark:hover:bg-[#16324F]/40"
                      >
                        <span className="flex items-center gap-2.5">
                          <KeyRound className="w-4 h-4 text-slate-500" />
                          <span>Password</span>
                        </span>
                        <span className="flex items-center gap-1.5 text-xs text-slate-400">
                          <span>{currentUser.hasPassword ? 'Set' : 'Skipped'}</span>
                          <ChevronRight className="w-4 h-4" />
                        </span>
                      </button>
                      {accountSection === 'password' && (
                        <form onSubmit={handleChangePassword} className="px-4 pb-3.5 space-y-2.5">
                          {currentUser.hasPassword && (
                            <input
                              type="password"
                              required
                              value={currPass}
                              onChange={(e) => setCurrPass(e.target.value)}
                              placeholder="Current password"
                              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#102A43] text-xs"
                            />
                          )}
                          <input
                            type="password"
                            required
                            minLength={6}
                            value={newPass}
                            onChange={(e) => setNewPass(e.target.value)}
                            placeholder="New password (min 6 chars)"
                            className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#102A43] text-xs"
                          />
                          <button type="submit" className="w-full min-h-[38px] rounded-xl bg-[#0284C7] text-white text-xs font-semibold">
                            {currentUser.hasPassword ? 'Update Password' : 'Set Password'}
                          </button>
                        </form>
                      )}
                    </div>

                    {/* Email address */}
                    <div>
                      <button
                        type="button"
                        onClick={() => setAccountSection(accountSection === 'email' ? 'none' : 'email')}
                        className="w-full px-4 py-3.5 flex items-center justify-between text-sm text-[#102A43] dark:text-white hover:bg-white/60 dark:hover:bg-[#16324F]/40"
                      >
                        <span className="flex items-center gap-2.5">
                          <Mail className="w-4 h-4 text-slate-500" />
                          <span>Email address</span>
                        </span>
                        <span className="flex items-center gap-1.5 text-xs text-slate-400 truncate max-w-[50%]">
                          <span className="truncate">{currentUser.recoveryEmail || currentUser.email || 'Add'}</span>
                          <ChevronRight className="w-4 h-4 shrink-0" />
                        </span>
                      </button>
                      {accountSection === 'email' && (
                        <form
                          onSubmit={async (e) => {
                            e.preventDefault();
                            setAccountBusy(true);
                            try {
                              const updated = await updateMyProfile({ recoveryEmail: recoveryEmailInput.trim() });
                              onProfileUpdated(updated);
                              setAccountSection('none');
                              flash('Recovery email saved.');
                            } catch (err) {
                              setError(err instanceof Error ? err.message : 'Unable to save recovery email.');
                            } finally {
                              setAccountBusy(false);
                            }
                          }}
                          className="px-4 pb-3.5 flex gap-2"
                        >
                          <input
                            type="email"
                            value={recoveryEmailInput}
                            onChange={(e) => setRecoveryEmailInput(e.target.value)}
                            placeholder="Optional recovery email..."
                            className="flex-1 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#102A43] text-xs"
                          />
                          <button type="submit" disabled={accountBusy} className="px-3.5 py-2 rounded-xl bg-[#0284C7] text-white text-xs font-semibold">
                            Save
                          </button>
                        </form>
                      )}
                    </div>

                    {/* Two-step verification */}
                    <div>
                      <button
                        type="button"
                        onClick={() => setAccountSection(accountSection === 'two-step' ? 'none' : 'two-step')}
                        className="w-full px-4 py-3.5 flex items-center justify-between text-sm text-[#102A43] dark:text-white hover:bg-white/60 dark:hover:bg-[#16324F]/40"
                      >
                        <span className="flex items-center gap-2.5">
                          <ShieldCheck className="w-4 h-4 text-slate-500" />
                          <span>Two-step verification</span>
                        </span>
                        <span className="flex items-center gap-1.5 text-xs text-slate-400">
                          <span className={currentUser.twoStepEnabled ? 'text-emerald-500 font-semibold' : ''}>
                            {currentUser.twoStepEnabled ? 'On' : 'Off'}
                          </span>
                          <ChevronRight className="w-4 h-4" />
                        </span>
                      </button>
                      {accountSection === 'two-step' && (
                        <div className="px-4 pb-3.5 space-y-2.5">
                          <input
                            type="password"
                            inputMode="numeric"
                            maxLength={6}
                            value={twoStepPinInput}
                            onChange={(e) => setTwoStepPinInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
                            placeholder="Enter 6-digit PIN"
                            className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#102A43] text-xs font-mono-tabular tracking-widest"
                          />
                          <div className="flex gap-2">
                            <button
                              type="button"
                              disabled={accountBusy || twoStepPinInput.length !== 6}
                              onClick={async () => {
                                setAccountBusy(true);
                                try {
                                  const updated = await setTwoStepApi(true, twoStepPinInput);
                                  onProfileUpdated(updated);
                                  setTwoStepPinInput('');
                                  setAccountSection('none');
                                  flash('Two-step verification enabled.');
                                } catch (err) {
                                  setError(err instanceof Error ? err.message : 'Unable to enable 2FA.');
                                } finally {
                                  setAccountBusy(false);
                                }
                              }}
                              className="flex-1 min-h-[38px] rounded-xl bg-[#0284C7] text-white text-xs font-semibold disabled:opacity-50"
                            >
                              {currentUser.twoStepEnabled ? 'Update PIN' : 'Turn On PIN'}
                            </button>
                            {currentUser.twoStepEnabled && (
                              <button
                                type="button"
                                disabled={accountBusy}
                                onClick={async () => {
                                  setAccountBusy(true);
                                  try {
                                    const updated = await setTwoStepApi(false);
                                    onProfileUpdated(updated);
                                    setAccountSection('none');
                                    flash('Two-step verification turned off.');
                                  } catch (err) {
                                    setError(err instanceof Error ? err.message : 'Unable to disable two-step verification.');
                                  } finally {
                                    setAccountBusy(false);
                                  }
                                }}
                                className="px-3 min-h-[38px] rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold"
                              >
                                Turn Off
                              </button>
                            )}
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Security notifications */}
                    <div className="w-full px-4 py-3 flex items-center justify-between gap-3">
                      <span className="flex items-center gap-2.5 text-sm text-[#102A43] dark:text-white">
                        <Bell className="w-4 h-4 text-slate-500" />
                        <span>Security notifications</span>
                      </span>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={currentUser.securityNotifications !== false}
                        onClick={async () => {
                          try {
                            const updated = await updateMyProfile({
                              securityNotifications: currentUser.securityNotifications === false,
                            });
                            onProfileUpdated(updated);
                          } catch (err) {
                            setError(err instanceof Error ? err.message : 'Unable to update security notifications.');
                          }
                        }}
                        className={`w-11 h-6 rounded-full transition-colors p-0.5 shrink-0 ${
                          currentUser.securityNotifications !== false ? 'bg-[#0284C7] dark:bg-[#87CEEB]' : 'bg-slate-300 dark:bg-slate-700'
                        }`}
                      >
                        <span
                          className={`block w-5 h-5 rounded-full bg-white transition-transform ${
                            currentUser.securityNotifications !== false ? 'translate-x-5' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>

                    {/* Scam Alert */}
                    <div className="w-full px-4 py-3 flex items-center justify-between gap-3">
                      <span className="flex items-center gap-2.5 text-sm text-[#102A43] dark:text-white">
                        <ShieldAlert className="w-4 h-4 text-slate-500" />
                        <span>Scam Alert</span>
                      </span>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={currentUser.scamAlert !== false}
                        onClick={async () => {
                          try {
                            const updated = await updateMyProfile({
                              scamAlert: currentUser.scamAlert === false,
                            });
                            onProfileUpdated(updated);
                          } catch (err) {
                            setError(err instanceof Error ? err.message : 'Unable to update Scam Alert.');
                          }
                        }}
                        className={`w-11 h-6 rounded-full transition-colors p-0.5 shrink-0 ${
                          currentUser.scamAlert !== false ? 'bg-[#0284C7] dark:bg-[#87CEEB]' : 'bg-slate-300 dark:bg-slate-700'
                        }`}
                      >
                        <span
                          className={`block w-5 h-5 rounded-full bg-white transition-transform ${
                            currentUser.scamAlert !== false ? 'translate-x-5' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>
                  </div>
                </div>

                {/* Your account */}
                <div className="space-y-1.5">
                  <div className="text-xs font-semibold text-slate-500 dark:text-slate-400 px-1">Your account</div>
                  <div className="bg-[#F4F6F8] dark:bg-[#0B1929] border border-slate-200 dark:border-slate-800 rounded-2xl divide-y divide-slate-200/70 dark:divide-slate-800 overflow-hidden">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingProfileField('username');
                        setActiveSheet('profile');
                      }}
                      className="w-full px-4 py-3.5 flex items-center justify-between text-sm text-[#102A43] dark:text-white hover:bg-white/60 dark:hover:bg-[#16324F]/40"
                    >
                      <span>Username</span>
                      <span className="flex items-center gap-1.5 text-xs text-slate-400">
                        <span>@{currentUser.username}</span>
                        <ChevronRight className="w-4 h-4" />
                      </span>
                    </button>

                    <div>
                      <button
                        type="button"
                        onClick={() => setAccountSection(accountSection === 'rotate-num' ? 'none' : 'rotate-num')}
                        className="w-full px-4 py-3.5 flex items-center justify-between text-sm text-[#102A43] dark:text-white hover:bg-white/60 dark:hover:bg-[#16324F]/40"
                      >
                        <span>Change private number</span>
                        <span className="flex items-center gap-1.5 text-xs font-mono-tabular text-slate-400">
                          <span>{formatPrivateNumber(currentUser.privateNumber)}</span>
                          <ChevronRight className="w-4 h-4" />
                        </span>
                      </button>
                      {accountSection === 'rotate-num' && (
                        <div className="px-4 pb-3.5 space-y-2">
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            Generate a fresh 10-digit Private Number while keeping all your existing chats and contacts.
                          </p>
                          <button
                            type="button"
                            disabled={accountBusy}
                            onClick={async () => {
                              setAccountBusy(true);
                              try {
                                const updated = await rotatePrivateNumberApi();
                                onProfileUpdated(updated);
                                setAccountSection('none');
                                flash(`New Private Number: ${formatPrivateNumber(updated.privateNumber)}`);
                              } catch (err) {
                                setError(err instanceof Error ? err.message : 'Unable to rotate number.');
                              } finally {
                                setAccountBusy(false);
                              }
                            }}
                            className="w-full min-h-[38px] rounded-xl bg-[#0284C7] text-white text-xs font-semibold"
                          >
                            Generate New 10-Digit Number
                          </button>
                        </div>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={handleExportAccountData}
                      className="w-full px-4 py-3.5 flex items-center justify-between text-sm text-[#102A43] dark:text-white hover:bg-white/60 dark:hover:bg-[#16324F]/40"
                    >
                      <span>Request account info</span>
                      <ChevronRight className="w-4 h-4 text-slate-400" />
                    </button>

                    <button
                      type="button"
                      onClick={() => void handleSignOut()}
                      className="w-full px-4 py-3.5 flex items-center justify-between text-sm font-semibold text-red-500 hover:bg-red-500/10"
                    >
                      <span>Log out</span>
                      <LogOut className="w-4 h-4" />
                    </button>
                  </div>
                  <p className="text-[11px] text-slate-400 px-1 pt-1">
                    Accounts are stored permanently unless removed by platform administration.
                  </p>
                </div>
              </div>
            )}

            {activeSheet === 'privacy' && (() => {
              const formatVis = (v?: string) => (v === 'contacts' ? 'My contacts' : v === 'nobody' ? 'Nobody' : 'Everyone');
              const savePrivacyPatch = async (patch: Partial<PrivacySettings>, msg?: string) => {
                const next = { ...privacy, ...patch };
                setPrivacy(next);
                try {
                  const updated = await updateMyProfile({ privacy: next });
                  onProfileUpdated(updated);
                  if (msg) flash(msg);
                } catch (err) {
                  setError(err instanceof Error ? err.message : 'Unable to save privacy setting.');
                }
              };

              if (privacySubView === 'checkup') {
                return (
                  <div className="space-y-4">
                    <div className="text-xs text-slate-500 dark:text-slate-300 leading-relaxed">
                      Choose a recommended privacy level or customize individual controls below.
                    </div>
                    <div className="space-y-2">
                      {(
                        [
                          {
                            id: 'strict',
                            title: 'Maximum Privacy',
                            desc: 'Hide last seen, photo, bio, and links from strangers.',
                            settings: { lastSeen: 'nobody', online: 'nobody', photo: 'contacts', about: 'contacts', links: 'contacts', groupInvites: 'contacts' } as Partial<PrivacySettings>,
                          },
                          {
                            id: 'balanced',
                            title: 'Contacts Only (Balanced)',
                            desc: 'Share profile info only with saved contacts.',
                            settings: { lastSeen: 'contacts', online: 'contacts', photo: 'contacts', about: 'contacts', links: 'contacts', groupInvites: 'contacts' } as Partial<PrivacySettings>,
                          },
                          {
                            id: 'open',
                            title: 'Standard Open',
                            desc: 'Let everyone you chat with see your profile details.',
                            settings: { lastSeen: 'everyone', online: 'everyone', photo: 'everyone', about: 'everyone', links: 'everyone', groupInvites: 'everyone' } as Partial<PrivacySettings>,
                          },
                        ] as const
                      ).map((preset) => (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={async () => {
                            await savePrivacyPatch(preset.settings, `${preset.title} applied.`);
                            setPrivacySubView('main');
                          }}
                          className="w-full p-3.5 rounded-2xl bg-[#F4F6F8] dark:bg-[#0B1929] border border-slate-200 dark:border-slate-800 text-left hover:border-[#87CEEB]"
                        >
                          <div className="text-sm font-semibold text-[#102A43] dark:text-white">{preset.title}</div>
                          <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{preset.desc}</div>
                        </button>
                      ))}
                    </div>
                  </div>
                );
              }

              if (
                privacySubView === 'lastSeen' ||
                privacySubView === 'photo' ||
                privacySubView === 'about' ||
                privacySubView === 'links' ||
                privacySubView === 'groupInvites'
              ) {
                const options: Array<{ val: 'everyone' | 'contacts' | 'nobody'; label: string }> =
                  privacySubView === 'groupInvites'
                    ? [
                        { val: 'everyone', label: 'Everyone' },
                        { val: 'contacts', label: 'My contacts' },
                      ]
                    : [
                        { val: 'everyone', label: 'Everyone' },
                        { val: 'contacts', label: 'My contacts' },
                        { val: 'nobody', label: 'Nobody' },
                      ];
                const activeVal = privacy[privacySubView] || 'everyone';
                return (
                  <div className="space-y-4">
                    <div className="text-xs font-semibold text-slate-500 dark:text-slate-400 px-1">
                      {privacySubView === 'groupInvites'
                        ? 'Who can add me to groups'
                        : `Who can see my ${privacySubView === 'lastSeen' ? 'last seen & online' : privacySubView === 'about' ? 'bio' : privacySubView}`}
                    </div>
                    <div className="bg-[#F4F6F8] dark:bg-[#0B1929] border border-slate-200 dark:border-slate-800 rounded-2xl divide-y divide-slate-200/70 dark:divide-slate-800 overflow-hidden">
                      {options.map((opt) => (
                        <button
                          key={opt.val}
                          type="button"
                          onClick={async () => {
                            const patch: Partial<PrivacySettings> =
                              privacySubView === 'lastSeen'
                                ? { lastSeen: opt.val, online: opt.val }
                                : { [privacySubView]: opt.val };
                            await savePrivacyPatch(patch, 'Privacy preference updated.');
                            setPrivacySubView('main');
                          }}
                          className="w-full px-4 py-3.5 flex items-center justify-between text-sm text-[#102A43] dark:text-white hover:bg-white/60 dark:hover:bg-[#16324F]/40"
                        >
                          <span>{opt.label}</span>
                          {activeVal === opt.val && <Check className="w-4 h-4 text-[#0284C7] dark:text-[#87CEEB]" />}
                        </button>
                      ))}
                    </div>
                  </div>
                );
              }

              if (privacySubView === 'calls') {
                const silenced = Boolean(currentUser.silenceUnknownCallers);
                return (
                  <div className="space-y-4">
                    <div className="p-4 rounded-2xl bg-[#F4F6F8] dark:bg-[#0B1929] border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
                      <div>
                        <div className="text-sm font-semibold text-[#102A43] dark:text-white">
                          Silence unknown callers
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                          Calls from numbers not in your contacts will be silenced and shown in Calls.
                        </div>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={silenced}
                        onClick={async () => {
                          try {
                            const updated = await updateMyProfile({ silenceUnknownCallers: !silenced });
                            onProfileUpdated(updated);
                          } catch (err) {
                            setError(err instanceof Error ? err.message : 'Unable to update call setting.');
                          }
                        }}
                        className={`w-11 h-6 rounded-full transition-colors p-0.5 shrink-0 ${
                          silenced ? 'bg-[#0284C7] dark:bg-[#87CEEB]' : 'bg-slate-300 dark:bg-slate-700'
                        }`}
                      >
                        <span
                          className={`block w-5 h-5 rounded-full bg-white transition-transform ${
                            silenced ? 'translate-x-5' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>
                  </div>
                );
              }

              if (privacySubView === 'blocked') {
                return (
                  <div className="space-y-3">
                    <div className="text-xs font-semibold text-slate-500 dark:text-slate-400 px-1">
                      Blocked contacts ({blockedUsers.length})
                    </div>
                    {blockedUsers.length === 0 ? (
                      <div className="py-8 text-center text-xs text-slate-500 bg-[#F4F6F8] dark:bg-[#0B1929] rounded-2xl">
                        You have not blocked any contacts.
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {blockedUsers.map((b) => (
                          <div
                            key={b.blockedUid}
                            className="flex items-center justify-between text-xs p-3 rounded-xl bg-[#F4F6F8] dark:bg-[#0B1929] border border-slate-200 dark:border-slate-800"
                          >
                            <span className="font-medium text-[#102A43] dark:text-white">
                              {b.blockedName || b.blockedUid}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                void unblockUserApi(b.blockedUid)
                                  .then(loadAuxData)
                                  .catch((err) => setError(err instanceof Error ? err.message : 'Unable to unblock user.'))
                              }
                              className="text-[#0284C7] dark:text-[#87CEEB] font-semibold"
                            >
                              Unblock
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              }

              if (privacySubView === 'disappearing') {
                return (
                  <div className="space-y-3">
                    <div className="text-xs text-slate-500 dark:text-slate-400 px-1">
                      Start new chats with disappearing messages set to your selected timer.
                    </div>
                    <div className="bg-[#F4F6F8] dark:bg-[#0B1929] border border-slate-200 dark:border-slate-800 rounded-2xl divide-y divide-slate-200/70 dark:divide-slate-800 overflow-hidden">
                      {[
                        { sec: 0, label: 'Off' },
                        { sec: 86400, label: '24 hours' },
                        { sec: 604800, label: '7 days' },
                        { sec: 7776000, label: '90 days' },
                      ].map((opt) => (
                        <button
                          key={opt.sec}
                          type="button"
                          onClick={async () => {
                            try {
                              const updated = await updateMyProfile({ defaultDisappearingSec: opt.sec });
                              onProfileUpdated(updated);
                              setPrivacySubView('main');
                              flash(`Default timer set to ${opt.label}.`);
                            } catch (err) {
                              setError(err instanceof Error ? err.message : 'Unable to update timer.');
                            }
                          }}
                          className="w-full px-4 py-3.5 flex items-center justify-between text-sm text-[#102A43] dark:text-white hover:bg-white/60 dark:hover:bg-[#16324F]/40"
                        >
                          <span>{opt.label}</span>
                          {(currentUser.defaultDisappearingSec || 0) === opt.sec && (
                            <Check className="w-4 h-4 text-[#0284C7] dark:text-[#87CEEB]" />
                          )}
                        </button>
                      ))}
                    </div>
                  </div>
                );
              }

              const timerLabel = currentUser.defaultDisappearingSec
                ? currentUser.defaultDisappearingSec === 86400
                  ? '24h'
                  : currentUser.defaultDisappearingSec === 604800
                    ? '7d'
                    : '90d'
                : 'Off';

              return (
                <div className="space-y-4">
                  {/* Privacy Checkup Banner matching IMG_7020 */}
                  {!currentUser.privacyCheckupDismissed && (
                    <div className="p-4 rounded-2xl bg-[#F4F6F8] dark:bg-[#0B1929] border border-slate-200 dark:border-slate-800 flex items-start gap-3">
                      <div className="w-10 h-10 rounded-xl bg-[#0284C7]/15 dark:bg-[#87CEEB]/15 flex items-center justify-center shrink-0">
                        <Lock className="w-5 h-5 text-[#0284C7] dark:text-[#87CEEB]" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="text-sm font-bold text-[#102A43] dark:text-white">Privacy checkup</div>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                          Control your privacy and choose the right settings for you.{' '}
                          <button
                            type="button"
                            onClick={() => setPrivacySubView('checkup')}
                            className="font-semibold text-[#0284C7] dark:text-[#87CEEB] hover:underline"
                          >
                            Start checkup
                          </button>
                        </p>
                      </div>
                      <button
                        type="button"
                        aria-label="Dismiss privacy checkup"
                        onClick={async () => {
                          try {
                            const updated = await updateMyProfile({ privacyCheckupDismissed: true });
                            onProfileUpdated(updated);
                          } catch {
                            // ignore
                          }
                        }}
                        className="text-slate-400 hover:text-slate-600 dark:hover:text-white"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  )}

                  {/* Card 1: Last seen & online, Profile picture, About, Links, Groups */}
                  <div className="bg-[#F4F6F8] dark:bg-[#0B1929] border border-slate-200 dark:border-slate-800 rounded-2xl divide-y divide-slate-200/70 dark:divide-slate-800 overflow-hidden">
                    {(
                      [
                        ['lastSeen', 'Last seen & online', formatVis(privacy.lastSeen)],
                        ['photo', 'Profile picture', formatVis(privacy.photo)],
                        ['about', 'Bio', formatVis(privacy.about)],
                        ['links', 'Links', formatVis(privacy.links || 'contacts')],
                        ['groupInvites', 'Groups', formatVis(privacy.groupInvites || 'everyone')],
                      ] as const
                    ).map(([key, label, valueLabel]) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setPrivacySubView(key)}
                        className="w-full px-4 py-3.5 flex items-center justify-between text-sm text-[#102A43] dark:text-white hover:bg-white/60 dark:hover:bg-[#16324F]/40"
                      >
                        <span>{label}</span>
                        <span className="flex items-center gap-1.5 text-xs text-slate-400">
                          <span>{valueLabel}</span>
                          <ChevronRight className="w-4 h-4" />
                        </span>
                      </button>
                    ))}
                  </div>

                  {/* Read receipts */}
                  <div className="px-4 py-3.5 rounded-2xl bg-[#F4F6F8] dark:bg-[#0B1929] border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
                    <span className="text-sm text-[#102A43] dark:text-white">Read receipts</span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={privacy.readReceipts}
                      onClick={() => void savePrivacyPatch({ readReceipts: !privacy.readReceipts })}
                      className={`w-11 h-6 rounded-full transition-colors p-0.5 shrink-0 ${
                        privacy.readReceipts ? 'bg-[#0284C7] dark:bg-[#87CEEB]' : 'bg-slate-300 dark:bg-slate-700'
                      }`}
                    >
                      <span
                        className={`block w-5 h-5 rounded-full bg-white transition-transform ${
                          privacy.readReceipts ? 'translate-x-5' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>

                  {/* Calls card */}
                  <button
                    type="button"
                    onClick={() => setPrivacySubView('calls')}
                    className="w-full px-4 py-3.5 rounded-2xl bg-[#F4F6F8] dark:bg-[#0B1929] border border-slate-200 dark:border-slate-800 flex items-center justify-between text-sm text-[#102A43] dark:text-white hover:border-[#87CEEB]"
                  >
                    <span>Calls</span>
                    <span className="flex items-center gap-1.5 text-xs text-slate-400">
                      <span>{currentUser.silenceUnknownCallers ? 'Silenced' : 'Default'}</span>
                      <ChevronRight className="w-4 h-4" />
                    </span>
                  </button>

                  {/* Contacts card */}
                  <button
                    type="button"
                    onClick={() => setPrivacySubView('blocked')}
                    className="w-full px-4 py-3.5 rounded-2xl bg-[#F4F6F8] dark:bg-[#0B1929] border border-slate-200 dark:border-slate-800 flex items-center justify-between text-sm text-[#102A43] dark:text-white hover:border-[#87CEEB]"
                  >
                    <span>Contacts</span>
                    <span className="flex items-center gap-1.5 text-xs text-slate-400">
                      <span>{blockedUsers.length > 0 ? `${blockedUsers.length} blocked` : 'Blocked'}</span>
                      <ChevronRight className="w-4 h-4" />
                    </span>
                  </button>

                  {/* Disappearing messages */}
                  <div className="space-y-1.5">
                    <div className="text-xs font-semibold text-slate-500 dark:text-slate-400 px-1">
                      Disappearing messages
                    </div>
                    <button
                      type="button"
                      onClick={() => setPrivacySubView('disappearing')}
                      className="w-full px-4 py-3.5 rounded-2xl bg-[#F4F6F8] dark:bg-[#0B1929] border border-slate-200 dark:border-slate-800 flex items-center justify-between text-sm text-[#102A43] dark:text-white hover:border-[#87CEEB]"
                    >
                      <span>Default message timer</span>
                      <span className="flex items-center gap-1.5 text-xs text-slate-400">
                        <span>{timerLabel}</span>
                        <ChevronRight className="w-4 h-4" />
                      </span>
                    </button>
                    <p className="text-[11px] text-slate-400 px-1">
                      Start new chats with disappearing messages set to your timer.
                    </p>
                  </div>
                </div>
              );
            })()}

            {activeSheet === 'stickers' && (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    Turn photos or short videos into custom chat stickers.
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowStickerCreator(true)}
                    className="min-h-[38px] px-3.5 rounded-xl bg-[#0284C7] text-white text-xs font-semibold flex items-center gap-1.5"
                  >
                    <UserPlus className="w-3.5 h-3.5" /> Create Sticker
                  </button>
                </div>
                <div className="grid grid-cols-4 gap-2 max-h-64 overflow-y-auto">
                  {stickers.map((s) => (
                    <div key={s.id} className="relative group p-2 rounded-xl bg-[#F4F6F8] dark:bg-[#0B1929] flex flex-col items-center">
                      {isVideoUrl(s.imageUrl) ? (
                        <video
                          src={s.imageUrl}
                          autoPlay
                          loop
                          muted
                          playsInline
                          className="w-16 h-16 object-contain rounded"
                        />
                      ) : (
                        <img src={s.imageUrl} alt={s.name} className="w-16 h-16 object-contain" />
                      )}
                      <span className="text-[10px] truncate w-full text-center mt-1 text-[#102A43] dark:text-slate-200">{s.name}</span>
                      {!s.isBuiltIn && (s.creatorUid === currentUser.uid || currentUser.role !== 'user') && (
                        <button
                          type="button"
                          onClick={() =>
                            void deleteStickerApi(s.id)
                              .then(() => setStickers((prev) => prev.filter((item) => item.id !== s.id)))
                              .catch((err) => setError(err instanceof Error ? err.message : 'Unable to delete sticker.'))
                          }
                          className="opacity-0 group-hover:opacity-100 absolute top-1 right-1 w-6 h-6 rounded-full bg-red-600 text-white flex items-center justify-center"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {activeSheet === 'appearance' && (
              <div className="space-y-5">
                {/* Live Chat Preview */}
                {(() => {
                  const presetObj = WALLPAPER_PRESETS.find((w) => w.id === chatAppearance.wallpaperPreset);
                  const previewBg =
                    chatAppearance.wallpaperPreset === 'custom' && chatAppearance.customWallpaperUrl
                      ? undefined
                      : darkMode
                        ? presetObj?.darkBg || '#0B141A'
                        : presetObj?.lightBg || '#F4F6F8';
                  const cornerClass =
                    chatAppearance.bubbleCorner === 'compact'
                      ? 'rounded-xl'
                      : chatAppearance.bubbleCorner === 'classic'
                        ? 'rounded-md'
                        : 'rounded-2xl';
                  const fontClass =
                    chatAppearance.fontSize === 'lg'
                      ? 'text-base'
                      : chatAppearance.fontSize === 'base'
                        ? 'text-[15px]'
                        : 'text-sm';
                  return (
                    <div
                      className="p-4 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-2.5 bg-cover bg-center"
                      style={{
                        backgroundColor: previewBg,
                        backgroundImage:
                          chatAppearance.wallpaperPreset === 'custom' && chatAppearance.customWallpaperUrl
                            ? `url(${chatAppearance.customWallpaperUrl})`
                            : undefined,
                      }}
                    >
                      <div className="flex justify-start">
                        <div className={`${cornerClass} px-3.5 py-2 bg-white dark:bg-[#1F2C34] text-[#102A43] dark:text-white shadow-xs max-w-[78%]`}>
                          <div className={fontClass}>Hey! Love the custom chat theme.</div>
                          <div className="text-[10px] opacity-60 text-right mt-0.5 font-mono-tabular">11:20 AM</div>
                        </div>
                      </div>
                      <div className="flex justify-end">
                        <div
                          className={`${cornerClass} px-3.5 py-2 text-white shadow-xs max-w-[78%]`}
                          style={{ backgroundColor: chatAppearance.bubbleColor }}
                        >
                          <div className={fontClass}>Looks super crisp and clean!</div>
                          <div className="text-[10px] opacity-80 text-right mt-0.5 font-mono-tabular">11:21 AM</div>
                        </div>
                      </div>
                    </div>
                  );
                })()}

                {/* Light / Dark Mode */}
                <div className="flex items-center justify-between p-3.5 rounded-2xl bg-[#F4F6F8] dark:bg-[#0B1929]">
                  <div className="flex items-center gap-2.5 text-sm font-medium">
                    <Sun className="w-4 h-4 text-[#0284C7]" />
                    <span>{darkMode ? 'Dark Mode Active' : 'Light Mode Active'}</span>
                  </div>
                  <button
                    type="button"
                    onClick={onToggleDarkMode}
                    className="min-h-[36px] px-4 rounded-xl bg-[#0284C7] text-white text-xs font-semibold"
                  >
                    Switch to {darkMode ? 'Light' : 'Dark'}
                  </button>
                </div>

                {/* Chat Wallpaper */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">Chat wallpaper</span>
                    <label className="text-xs font-semibold text-[#0284C7] dark:text-[#87CEEB] cursor-pointer hover:underline flex items-center gap-1">
                      <Upload className="w-3.5 h-3.5" />
                      <span>{uploadingWallpaper ? 'Uploading...' : 'Custom image'}</span>
                      <input type="file" accept="image/*" onChange={handleUploadWallpaper} className="hidden" />
                    </label>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    {WALLPAPER_PRESETS.map((wp) => {
                      const active = chatAppearance.wallpaperPreset === wp.id;
                      return (
                        <button
                          key={wp.id}
                          type="button"
                          onClick={() => updateAppearanceState({ wallpaperPreset: wp.id as ChatWallpaperPreset })}
                          className={`p-2.5 rounded-xl border text-xs font-semibold text-left transition-all ${
                            active
                              ? 'border-[#0284C7] ring-2 ring-[#87CEEB]/50'
                              : 'border-slate-200 dark:border-slate-800'
                          }`}
                          style={{ backgroundColor: darkMode ? wp.darkBg : wp.lightBg }}
                        >
                          <div className="truncate">{wp.label}</div>
                        </button>
                      );
                    })}
                    {chatAppearance.customWallpaperUrl && (
                      <button
                        type="button"
                        onClick={() => updateAppearanceState({ wallpaperPreset: 'custom' })}
                        className={`p-2.5 rounded-xl border text-xs font-semibold text-left bg-cover bg-center text-white ${
                          chatAppearance.wallpaperPreset === 'custom'
                            ? 'border-[#0284C7] ring-2 ring-[#87CEEB]/50'
                            : 'border-slate-200 dark:border-slate-800'
                        }`}
                        style={{ backgroundImage: `url(${chatAppearance.customWallpaperUrl})` }}
                      >
                        Custom
                      </button>
                    )}
                  </div>
                </div>

                {/* Outgoing Bubble Color */}
                <div className="space-y-2">
                  <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">Chat bubble color</div>
                  <div className="flex flex-wrap items-center gap-2.5">
                    {BUBBLE_COLOR_PRESETS.map((c) => {
                      const selected = chatAppearance.bubbleColor.toLowerCase() === c.id.toLowerCase();
                      return (
                        <button
                          key={c.id}
                          type="button"
                          title={c.label}
                          onClick={() => updateAppearanceState({ bubbleColor: c.id })}
                          className={`w-9 h-9 rounded-full flex items-center justify-center transition-transform ${
                            selected ? 'scale-110 ring-2 ring-offset-2 ring-[#87CEEB]' : ''
                          }`}
                          style={{ backgroundColor: c.id }}
                        >
                          {selected && <Check className="w-4 h-4 text-white" />}
                        </button>
                      );
                    })}
                    <input
                      type="color"
                      aria-label="Custom bubble color"
                      value={chatAppearance.bubbleColor}
                      onChange={(e) => updateAppearanceState({ bubbleColor: e.target.value })}
                      className="w-9 h-9 rounded-full overflow-hidden border border-slate-300 dark:border-slate-700 cursor-pointer bg-transparent"
                    />
                  </div>
                </div>

                {/* Bubble Shape & Message Font Size */}
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">Bubble style</div>
                    <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[#F4F6F8] dark:bg-[#0B1929]">
                      {(['rounded', 'compact', 'classic'] as BubbleCornerStyle[]).map((style) => (
                        <button
                          key={style}
                          type="button"
                          onClick={() => updateAppearanceState({ bubbleCorner: style })}
                          className={`py-1.5 rounded-lg text-[11px] font-semibold capitalize ${
                            chatAppearance.bubbleCorner === style
                              ? 'bg-white dark:bg-[#1C2A33] text-[#102A43] dark:text-white shadow-xs'
                              : 'text-slate-500'
                          }`}
                        >
                          {style}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">Text size</div>
                    <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[#F4F6F8] dark:bg-[#0B1929]">
                      {(
                        [
                          ['sm', 'Small'],
                          ['base', 'Medium'],
                          ['lg', 'Large'],
                        ] as Array<[MessageFontSize, string]>
                      ).map(([sz, label]) => (
                        <button
                          key={sz}
                          type="button"
                          onClick={() => updateAppearanceState({ fontSize: sz })}
                          className={`py-1.5 rounded-lg text-[11px] font-semibold ${
                            chatAppearance.fontSize === sz
                              ? 'bg-white dark:bg-[#1C2A33] text-[#102A43] dark:text-white shadow-xs'
                              : 'text-slate-500'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    saveChatAppearance(DEFAULT_CHAT_APPEARANCE, currentUser.uid);
                    setChatAppearance(DEFAULT_CHAT_APPEARANCE);
                    void updateMyProfile({ chatAppearance: DEFAULT_CHAT_APPEARANCE })
                      .then((updated) => onProfileUpdated(updated))
                      .catch(() => {});
                    flash('Chat appearance reset to default.');
                  }}
                  className="w-full min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-500 flex items-center justify-center gap-1.5"
                >
                  <RotateCcw className="w-3.5 h-3.5" /> Reset Appearance
                </button>
              </div>
            )}

            {activeSheet === 'notifications' && (
              <div className="space-y-3">
                <p className="text-xs text-slate-500">
                  Browser push permission: <strong className="capitalize">{notifPerm}</strong>
                </p>
                <button
                  type="button"
                  onClick={() => void handleEnableNotifications()}
                  className="w-full min-h-[44px] rounded-xl bg-[#0284C7] text-white text-xs font-semibold"
                >
                  Enable Push &amp; Call Alerts
                </button>
              </div>
            )}

            {activeSheet === 'free-up-storage' && (
              <div className="space-y-5">
                {storageLoading && !storageSummary ? (
                  <div className="py-10 text-center text-xs text-slate-500">Calculating storage usage...</div>
                ) : (
                  (() => {
                    const total = storageSummary?.totalBytes || 0;
                    const mediaB = storageSummary?.mediaBytes || 0;
                    const docB = storageSummary?.docBytes || 0;
                    const stickerB = storageSummary?.stickerBytes || 0;
                    const safeTotal = Math.max(1, total);
                    const largeList = storageSummary?.largeFiles || [];
                    const largerThan5Mb = largeList.filter((f) => f.sizeBytes >= 5 * 1024 * 1024);
                    const displayedLarge = largerThan5Mb.length > 0 ? largerThan5Mb : largeList;
                    const largeTotalBytes = displayedLarge.reduce((a, b) => a + b.sizeBytes, 0);

                    const filteredChats = (storageSummary?.perChat || []).filter((c) => {
                      if (storageFilter === 'media' && c.mediaCount === 0) return false;
                      if (storageSearch.trim() && !c.title.toLowerCase().includes(storageSearch.trim().toLowerCase())) {
                        return false;
                      }
                      return true;
                    });

                    const selectedChat = selectedChatStorageConvId
                      ? storageSummary?.perChat.find((c) => c.convId === selectedChatStorageConvId) || null
                      : null;

                    if (selectedChat) {
                      const chatMedia = largeList.filter((f) => f.convId === selectedChat.convId);
                      return (
                        <div className="space-y-4">
                          <div className="flex items-center justify-between">
                            <button
                              type="button"
                              onClick={() => setSelectedChatStorageConvId(null)}
                              className="inline-flex items-center gap-1 text-xs font-semibold text-[#0284C7] dark:text-[#87CEEB]"
                            >
                              <ChevronLeft className="w-4 h-4" /> All chats
                            </button>
                            <span className="text-xs font-mono-tabular text-slate-500">
                              {formatFileSize(selectedChat.totalBytes)}
                            </span>
                          </div>
                          <div className="flex items-center gap-3 p-3 rounded-2xl bg-[#F4F6F8] dark:bg-[#0B1929]">
                            <Avatar src={selectedChat.photoURL} name={selectedChat.title} size="md" />
                            <div>
                              <div className="text-sm font-bold">{selectedChat.title}</div>
                              <div className="text-xs text-slate-500">
                                {selectedChat.mediaCount} media files · {selectedChat.messageCount} messages
                              </div>
                            </div>
                          </div>
                          {chatMedia.length === 0 ? (
                            <p className="text-xs text-slate-500 text-center py-6">No media files stored in this chat.</p>
                          ) : (
                            <div className="space-y-2 max-h-64 overflow-y-auto">
                              {chatMedia.map((item) => (
                                <div key={item.msgId} className="flex items-center justify-between gap-3 p-2.5 rounded-xl bg-[#F4F6F8] dark:bg-[#0B1929]">
                                  <div className="flex items-center gap-2.5 min-w-0">
                                    {item.type === 'image' ? (
                                      <img src={item.mediaUrl} alt="" className="w-11 h-11 rounded-lg object-cover shrink-0" />
                                    ) : (
                                      <div className="w-11 h-11 rounded-lg bg-[#16324F] text-[#87CEEB] flex items-center justify-center text-[10px] font-bold uppercase shrink-0">
                                        {item.type}
                                      </div>
                                    )}
                                    <div className="min-w-0">
                                      <div className="text-xs font-semibold truncate">{item.mediaName}</div>
                                      <div className="text-[11px] font-mono-tabular text-slate-500">{formatFileSize(item.sizeBytes)}</div>
                                    </div>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => void handleDeleteStorageItem(item)}
                                    className="px-2.5 py-1.5 rounded-lg bg-red-500/10 text-red-500 text-xs font-semibold shrink-0"
                                  >
                                    Delete
                                  </button>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    }

                    return (
                      <>
                        {/* Storage Usage Card matching IMG_7010 */}
                        <div className="space-y-1.5">
                          <div className="text-xs font-semibold text-slate-500 dark:text-slate-400 px-1">App storage</div>
                          <div className="p-4 rounded-2xl bg-[#F4F6F8] dark:bg-[#0B1929] border border-slate-200 dark:border-slate-800 space-y-3">
                            <div className="flex items-end justify-between">
                              <div>
                                <div className="text-xs text-slate-500">Used</div>
                                <div className="font-display text-3xl font-extrabold font-mono-tabular text-[#102A43] dark:text-white">
                                  {formatFileSize(total)}
                                </div>
                              </div>
                              <div className="text-xs text-slate-500 font-mono-tabular">
                                {storageSummary?.perChat.length || 0} chat(s)
                              </div>
                            </div>

                            <div className="h-3 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden flex">
                              <div className="h-full bg-[#0284C7]" style={{ width: `${(mediaB / safeTotal) * 100}%` }} />
                              <div className="h-full bg-amber-400" style={{ width: `${(docB / safeTotal) * 100}%` }} />
                              <div className="h-full bg-violet-500" style={{ width: `${(stickerB / safeTotal) * 100}%` }} />
                            </div>

                            <div className="flex flex-wrap items-center gap-4 text-[11px] text-slate-500 dark:text-slate-300">
                              <span className="flex items-center gap-1.5">
                                <span className="w-2.5 h-2.5 rounded-full bg-[#0284C7]" />
                                Media ({formatFileSize(mediaB)})
                              </span>
                              <span className="flex items-center gap-1.5">
                                <span className="w-2.5 h-2.5 rounded-full bg-amber-400" />
                                Docs ({formatFileSize(docB)})
                              </span>
                              <span className="flex items-center gap-1.5">
                                <span className="w-2.5 h-2.5 rounded-full bg-violet-500" />
                                Stickers ({formatFileSize(stickerB)})
                              </span>
                            </div>
                          </div>
                        </div>

                        {/* Tools to save space -> Larger than 5 MB */}
                        <div className="space-y-1.5">
                          <div className="text-xs font-semibold text-slate-500 dark:text-slate-400 px-1">Tools to save space</div>
                          <div className="p-3.5 rounded-2xl bg-[#F4F6F8] dark:bg-[#0B1929] border border-slate-200 dark:border-slate-800 space-y-3">
                            <button
                              type="button"
                              onClick={() => setSelectedLargeFilesView((v) => !v)}
                              className="w-full flex items-center justify-between text-sm font-medium text-[#102A43] dark:text-white"
                            >
                              <span>{largerThan5Mb.length > 0 ? 'Larger than 5 MB' : 'Largest media & files'}</span>
                              <span className="flex items-center gap-1 text-xs font-mono-tabular text-slate-400">
                                <span>{formatFileSize(largeTotalBytes)}</span>
                                <ChevronRight className="w-4 h-4" />
                              </span>
                            </button>

                            {displayedLarge.length > 0 && (
                              <div className="grid grid-cols-4 gap-1.5">
                                {displayedLarge.slice(0, selectedLargeFilesView ? 12 : 4).map((item) => (
                                  <div
                                    key={item.msgId}
                                    className="relative aspect-square rounded-lg overflow-hidden bg-slate-800 group"
                                  >
                                    {item.type === 'image' ? (
                                      <img src={item.mediaUrl} alt="" className="w-full h-full object-cover" />
                                    ) : item.type === 'video' ? (
                                      <video src={item.mediaUrl} playsInline muted preload="metadata" className="w-full h-full object-cover" />
                                    ) : (
                                      <div className="w-full h-full flex items-center justify-center text-[10px] font-bold text-white p-1 text-center">
                                        {item.mediaName}
                                      </div>
                                    )}
                                    <span className="absolute top-1 right-1 px-1 py-0.5 rounded bg-black/70 text-[9px] text-white font-mono-tabular">
                                      {formatFileSize(item.sizeBytes)}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() => void handleDeleteStorageItem(item)}
                                      title="Delete file"
                                      className="opacity-0 group-hover:opacity-100 absolute bottom-1 right-1 w-6 h-6 rounded-full bg-red-600 text-white flex items-center justify-center transition-opacity"
                                    >
                                      <Trash2 className="w-3 h-3" />
                                    </button>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        </div>

                        {/* Disappearing messages default */}
                        <div className="rounded-2xl bg-[#F4F6F8] dark:bg-[#0B1929] border border-slate-200 dark:border-slate-800 overflow-hidden">
                          <button
                            type="button"
                            onClick={() => setShowDisappearingPicker((v) => !v)}
                            className="w-full p-3.5 flex items-center justify-between gap-3 text-left"
                          >
                            <div className="flex items-center gap-3">
                              <Timer className="w-5 h-5 text-[#0284C7] dark:text-[#87CEEB] shrink-0" />
                              <div>
                                <div className="text-sm font-semibold text-[#102A43] dark:text-white">
                                  Turn on disappearing messages
                                </div>
                                <div className="text-[11px] text-slate-500">
                                  Default timer:{' '}
                                  {currentUser.defaultDisappearingSec
                                    ? currentUser.defaultDisappearingSec === 86400
                                      ? '24 hours'
                                      : currentUser.defaultDisappearingSec === 604800
                                        ? '7 days'
                                        : '90 days'
                                    : 'Off'}
                                </div>
                              </div>
                            </div>
                            <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                          </button>
                          {showDisappearingPicker && (
                            <div className="px-3.5 pb-3.5 grid grid-cols-4 gap-1.5">
                              {[
                                { sec: 0, label: 'Off' },
                                { sec: 86400, label: '24h' },
                                { sec: 604800, label: '7d' },
                                { sec: 7776000, label: '90d' },
                              ].map((opt) => (
                                <button
                                  key={opt.sec}
                                  type="button"
                                  onClick={async () => {
                                    try {
                                      const updated = await updateMyProfile({ defaultDisappearingSec: opt.sec });
                                      onProfileUpdated(updated);
                                      setShowDisappearingPicker(false);
                                      flash(`Default disappearing messages set to ${opt.label}.`);
                                    } catch (err) {
                                      setError(err instanceof Error ? err.message : 'Unable to update timer.');
                                    }
                                  }}
                                  className={`py-2 rounded-xl text-xs font-semibold ${
                                    (currentUser.defaultDisappearingSec || 0) === opt.sec
                                      ? 'bg-[#0284C7] text-white'
                                      : 'bg-white dark:bg-[#102A43] text-slate-500'
                                  }`}
                                >
                                  {opt.label}
                                </button>
                              ))}
                            </div>
                          )}
                        </div>

                        {/* Storage details per chat (All | Media — NO Channels) */}
                        <div className="space-y-2">
                          <div className="flex items-center justify-between px-1">
                            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">Storage details</span>
                            <button
                              type="button"
                              onClick={() => setStorageSearchOpen((v) => !v)}
                              className="w-7 h-7 rounded-full bg-[#F4F6F8] dark:bg-[#0B1929] flex items-center justify-center text-slate-500"
                            >
                              <Search className="w-3.5 h-3.5" />
                            </button>
                          </div>

                          {storageSearchOpen && (
                            <input
                              type="text"
                              value={storageSearch}
                              onChange={(e) => setStorageSearch(e.target.value)}
                              placeholder="Filter chats..."
                              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F4F6F8] dark:bg-[#0B1929] text-xs"
                            />
                          )}

                          <div className="rounded-2xl bg-[#F4F6F8] dark:bg-[#0B1929] border border-slate-200 dark:border-slate-800 p-3 space-y-2">
                            <div className="flex items-center gap-1.5">
                              {(
                                [
                                  { id: 'all', label: 'All' },
                                  { id: 'media', label: 'Media' },
                                ] as const
                              ).map((tab) => (
                                <button
                                  key={tab.id}
                                  type="button"
                                  onClick={() => setStorageFilter(tab.id)}
                                  className={`px-3.5 py-1 rounded-full text-xs font-semibold ${
                                    storageFilter === tab.id
                                      ? 'bg-[#0284C7] text-white'
                                      : 'bg-white dark:bg-[#102A43] text-slate-500'
                                  }`}
                                >
                                  {tab.label}
                                </button>
                              ))}
                            </div>

                            {filteredChats.length === 0 ? (
                              <div className="text-xs text-slate-400 text-center py-6">No chat storage recorded yet.</div>
                            ) : (
                              <div className="divide-y divide-slate-200/70 dark:divide-slate-800">
                                {filteredChats.map((chat) => (
                                  <button
                                    key={chat.convId}
                                    type="button"
                                    onClick={() => setSelectedChatStorageConvId(chat.convId)}
                                    className="w-full py-2.5 flex items-center justify-between gap-3 text-left hover:opacity-80"
                                  >
                                    <div className="flex items-center gap-3 min-w-0">
                                      <Avatar src={chat.photoURL} name={chat.title} size="sm" />
                                      <span className="text-sm font-medium truncate text-[#102A43] dark:text-white">
                                        {chat.title}
                                      </span>
                                    </div>
                                    <span className="flex items-center gap-1 text-xs font-mono-tabular text-slate-400 shrink-0">
                                      <span>{formatFileSize(chat.totalBytes)}</span>
                                      <ChevronRight className="w-4 h-4" />
                                    </span>
                                  </button>
                                ))}
                              </div>
                            )}
                          </div>
                        </div>
                      </>
                    );
                  })()
                )}
              </div>
            )}

            {activeSheet === 'storage' && (
              <div className="space-y-5">
                {/* Storage section matching IMG_7005 */}
                <div className="space-y-1.5">
                  <div className="text-xs font-semibold text-slate-500 dark:text-slate-400 px-1">Storage</div>
                  <div className="bg-[#F4F6F8] dark:bg-[#0B1929] border border-slate-200 dark:border-slate-800 rounded-2xl divide-y divide-slate-200/70 dark:divide-slate-800 overflow-hidden">
                    <button
                      type="button"
                      onClick={() => setActiveSheet('free-up-storage')}
                      className="w-full px-4 py-3.5 flex items-center justify-between text-sm text-[#102A43] dark:text-white hover:bg-white/60 dark:hover:bg-[#16324F]/40"
                    >
                      <span>Free up storage</span>
                      <ChevronRight className="w-4 h-4 text-slate-400" />
                    </button>
                    <button
                      type="button"
                      onClick={handleExportAccountData}
                      className="w-full px-4 py-3.5 flex items-center justify-between text-sm text-[#102A43] dark:text-white hover:bg-white/60 dark:hover:bg-[#16324F]/40"
                    >
                      <span>Chat backup (Export JSON)</span>
                      <ChevronRight className="w-4 h-4 text-slate-400" />
                    </button>
                  </div>
                </div>

                {/* Network section */}
                <div className="space-y-1.5">
                  <div className="text-xs font-semibold text-slate-500 dark:text-slate-400 px-1">Network</div>
                  <div className="bg-[#F4F6F8] dark:bg-[#0B1929] border border-slate-200 dark:border-slate-800 rounded-2xl divide-y divide-slate-200/70 dark:divide-slate-800 overflow-hidden">
                    <button
                      type="button"
                      onClick={() => setShowNetworkStats((v) => !v)}
                      className="w-full px-4 py-3.5 text-left hover:bg-white/60 dark:hover:bg-[#16324F]/40"
                    >
                      <div className="flex items-center justify-between text-sm text-[#102A43] dark:text-white">
                        <span>Network usage</span>
                        <ChevronRight className="w-4 h-4 text-slate-400" />
                      </div>
                      {showNetworkStats && (
                        <div className="mt-2 text-xs text-slate-500 dark:text-slate-300 space-y-1 font-mono-tabular">
                          <div>Active sessions: {currentUser.sessions?.length || 1}</div>
                          <div>Saved contacts: {contacts.length} · Favourites: {favourites.length}</div>
                          <div>Custom stickers synced: {myCustomStickers.length}</div>
                        </div>
                      )}
                    </button>

                    <div className="w-full px-4 py-3 flex items-center justify-between gap-3">
                      <span className="text-sm text-[#102A43] dark:text-white">Use less data for calls</span>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={storagePrefs.useLessDataCalls}
                        onClick={() => updateStoragePref('useLessDataCalls', !storagePrefs.useLessDataCalls)}
                        className={`w-11 h-6 rounded-full transition-colors p-0.5 shrink-0 ${
                          storagePrefs.useLessDataCalls ? 'bg-[#0284C7] dark:bg-[#87CEEB]' : 'bg-slate-300 dark:bg-slate-700'
                        }`}
                      >
                        <span
                          className={`block w-5 h-5 rounded-full bg-white transition-transform ${
                            storagePrefs.useLessDataCalls ? 'translate-x-5' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => updateStoragePref('proxyEnabled', !storagePrefs.proxyEnabled)}
                      className="w-full px-4 py-3.5 flex items-center justify-between text-sm text-[#102A43] dark:text-white hover:bg-white/60 dark:hover:bg-[#16324F]/40"
                    >
                      <span>Proxy</span>
                      <span className="flex items-center gap-1.5 text-xs text-slate-400">
                        <span>{storagePrefs.proxyEnabled ? 'TLS Relay' : 'Off'}</span>
                        <ChevronRight className="w-4 h-4" />
                      </span>
                    </button>
                  </div>
                </div>

                {/* Media quality section */}
                <div className="space-y-1.5">
                  <div className="text-xs font-semibold text-slate-500 dark:text-slate-400 px-1">Media quality</div>
                  <div className="bg-[#F4F6F8] dark:bg-[#0B1929] border border-slate-200 dark:border-slate-800 rounded-2xl divide-y divide-slate-200/70 dark:divide-slate-800 overflow-hidden">
                    <button
                      type="button"
                      onClick={() =>
                        updateStoragePref('uploadQuality', storagePrefs.uploadQuality === 'Standard' ? 'HD' : 'Standard')
                      }
                      className="w-full px-4 py-3.5 flex items-center justify-between text-sm text-[#102A43] dark:text-white hover:bg-white/60 dark:hover:bg-[#16324F]/40"
                    >
                      <span>Upload quality</span>
                      <span className="flex items-center gap-1.5 text-xs text-slate-400">
                        <span>{storagePrefs.uploadQuality}</span>
                        <ChevronRight className="w-4 h-4" />
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        updateStoragePref('downloadQuality', storagePrefs.downloadQuality === 'Standard' ? 'High' : 'Standard')
                      }
                      className="w-full px-4 py-3.5 flex items-center justify-between text-sm text-[#102A43] dark:text-white hover:bg-white/60 dark:hover:bg-[#16324F]/40"
                    >
                      <span>Auto-download quality</span>
                      <span className="flex items-center gap-1.5 text-xs text-slate-400">
                        <span>{storagePrefs.downloadQuality}</span>
                        <ChevronRight className="w-4 h-4" />
                      </span>
                    </button>
                  </div>
                </div>

                {/* Media auto-download section */}
                <div className="space-y-1.5">
                  <div className="text-xs font-semibold text-slate-500 dark:text-slate-400 px-1">Media auto-download</div>
                  <div className="bg-[#F4F6F8] dark:bg-[#0B1929] border border-slate-200 dark:border-slate-800 rounded-2xl divide-y divide-slate-200/70 dark:divide-slate-800 overflow-hidden">
                    {(
                      [
                        ['autoPhotos', 'Photos'],
                        ['autoAudio', 'Audio'],
                        ['autoVideo', 'Video'],
                        ['autoDocs', 'Documents'],
                      ] as const
                    ).map(([key, label]) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => updateStoragePref(key, cycleAutoDl(storagePrefs[key]))}
                        className="w-full px-4 py-3.5 flex items-center justify-between text-sm text-[#102A43] dark:text-white hover:bg-white/60 dark:hover:bg-[#16324F]/40"
                      >
                        <span>{label}</span>
                        <span className="flex items-center gap-1.5 text-xs text-slate-400">
                          <span>{storagePrefs[key]}</span>
                          <ChevronRight className="w-4 h-4" />
                        </span>
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => {
                        setStoragePrefs(DEFAULT_STORAGE_PREFS);
                        try {
                          localStorage.setItem(STORAGE_PREFS_KEY, JSON.stringify(DEFAULT_STORAGE_PREFS));
                        } catch {
                          // ignore
                        }
                        flash('Auto-download settings reset to defaults.');
                      }}
                      className="w-full px-4 py-3.5 text-left text-sm font-medium text-slate-500 dark:text-slate-400 hover:bg-white/60 dark:hover:bg-[#16324F]/40"
                    >
                      Reset auto-download settings
                    </button>
                  </div>
                </div>
              </div>
            )}

            {activeSheet === 'invite' && (
              <div className="space-y-4">
                <div className="p-4 rounded-2xl bg-gradient-to-br from-[#0284C7]/10 to-[#87CEEB]/15 border border-[#87CEEB]/30 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold uppercase tracking-wider text-[#0284C7] dark:text-[#87CEEB]">
                      Personal Invite Link
                    </span>
                    <span className="text-[11px] font-mono-tabular font-semibold text-slate-500 dark:text-slate-300">
                      {formatPrivateNumber(currentUser.privateNumber)}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                    Anyone who opens your link can register or sign in on {siteConfig?.appName || 'MEET YOU'} and start an encrypted chat with you in one tap.
                  </p>
                  <div className="flex items-center gap-2 p-2.5 rounded-xl bg-white dark:bg-[#0B1929] border border-slate-200 dark:border-slate-700">
                    <Link2 className="w-4 h-4 text-[#0284C7] dark:text-[#87CEEB] shrink-0" />
                    <span className="text-xs font-mono-tabular text-[#102A43] dark:text-white truncate flex-1 select-all">
                      {inviteUrl}
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleCopyInvite(true)}
                      className="px-2.5 py-1 rounded-lg bg-[#0284C7] text-white text-[11px] font-semibold shrink-0"
                    >
                      Copy link
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => void handleNativeShareInvite()}
                    className="w-full min-h-[44px] px-4 rounded-xl bg-[#0284C7] text-white text-xs font-semibold flex items-center justify-center gap-2 hover:opacity-95"
                  >
                    <Share2 className="w-4 h-4" />
                    <span>Share Invite Link</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleCopyInvite(false)}
                    className="w-full min-h-[44px] px-4 rounded-xl bg-[#EAF7FC] dark:bg-[#16324F] text-[#0284C7] dark:text-[#87CEEB] text-xs font-semibold flex items-center justify-center gap-2"
                  >
                    <Copy className="w-4 h-4" />
                    <span>Copy Message + Link</span>
                  </button>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <a
                    href={`sms:?body=${encodeURIComponent(`Join me on ${siteConfig?.appName || 'MEET YOU'}! ${inviteUrl}`)}`}
                    className="py-2.5 rounded-xl bg-[#F4F6F8] dark:bg-[#0B1929] border border-slate-200 dark:border-slate-800 text-xs font-medium text-[#102A43] dark:text-white flex flex-col items-center justify-center gap-1"
                  >
                    <MessageSquare className="w-4 h-4 text-[#0284C7] dark:text-[#87CEEB]" />
                    <span>SMS</span>
                  </a>
                  <a
                    href={`mailto:?subject=${encodeURIComponent(`Join me on ${siteConfig?.appName || 'MEET YOU'}`)}&body=${encodeURIComponent(`Tap this link to chat with me privately on ${siteConfig?.appName || 'MEET YOU'}:\n${inviteUrl}\n\nOr enter my 10-digit Private Number: ${formatPrivateNumber(currentUser.privateNumber)}`)}`}
                    className="py-2.5 rounded-xl bg-[#F4F6F8] dark:bg-[#0B1929] border border-slate-200 dark:border-slate-800 text-xs font-medium text-[#102A43] dark:text-white flex flex-col items-center justify-center gap-1"
                  >
                    <Mail className="w-4 h-4 text-[#0284C7] dark:text-[#87CEEB]" />
                    <span>Email</span>
                  </a>
                  <button
                    type="button"
                    onClick={() => setActiveSheet('qr')}
                    className="py-2.5 rounded-xl bg-[#F4F6F8] dark:bg-[#0B1929] border border-slate-200 dark:border-slate-800 text-xs font-medium text-[#102A43] dark:text-white flex flex-col items-center justify-center gap-1"
                  >
                    <QrCode className="w-4 h-4 text-[#0284C7] dark:text-[#87CEEB]" />
                    <span>QR Code</span>
                  </button>
                </div>
              </div>
            )}

            {activeSheet === 'help' && (
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div className="p-2.5 rounded-xl bg-[#EAF7FC] dark:bg-[#0B1929] border border-[#87CEEB]/30 flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-[#0284C7] dark:text-[#87CEEB] shrink-0" />
                    <span className="font-semibold text-[#102A43] dark:text-white">Private Messaging</span>
                  </div>
                  <div className="p-2.5 rounded-xl bg-[#EAF7FC] dark:bg-[#0B1929] border border-[#87CEEB]/30 flex items-center gap-2">
                    <Lock className="w-4 h-4 text-[#0284C7] dark:text-[#87CEEB] shrink-0" />
                    <span className="font-semibold text-[#102A43] dark:text-white">Safe Community</span>
                  </div>
                </div>

                <div className="grid grid-cols-3 p-1 rounded-xl bg-[#F4F6F8] dark:bg-[#0B1929] border border-slate-200 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => setHelpTab('terms')}
                    className={`py-2 rounded-lg text-xs font-semibold transition-colors ${
                      helpTab === 'terms'
                        ? 'bg-white dark:bg-[#1C2A33] text-[#102A43] dark:text-white shadow-xs'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    Terms of Use
                  </button>
                  <button
                    type="button"
                    onClick={() => setHelpTab('privacy')}
                    className={`py-2 rounded-lg text-xs font-semibold transition-colors ${
                      helpTab === 'privacy'
                        ? 'bg-white dark:bg-[#1C2A33] text-[#102A43] dark:text-white shadow-xs'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    Privacy Policy
                  </button>
                  <button
                    type="button"
                    onClick={() => setHelpTab('faq')}
                    className={`py-2 rounded-lg text-xs font-semibold transition-colors ${
                      helpTab === 'faq'
                        ? 'bg-white dark:bg-[#1C2A33] text-[#102A43] dark:text-white shadow-xs'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    FAQ
                  </button>
                </div>

                <div className="space-y-2.5 max-h-[48vh] overflow-y-auto pr-1">
                  {helpTab === 'faq' ? (
                    <>
                      {(siteConfig?.faqItems && siteConfig.faqItems.length > 0
                        ? siteConfig.faqItems
                        : [
                            {
                              id: 'faq_1',
                              question: 'How do I add a friend?',
                              answer: 'Tap the Start Chat button on the Chats tab and select Add Contact, then enter their 10-digit Private Number.',
                            },
                            {
                              id: 'faq_2',
                              question: 'How do I send photos or videos?',
                              answer: 'Tap the camera button next to the message box to take a photo or record a video immediately, or tap + to pick from your gallery.',
                            },
                          ]
                      ).map((item) => (
                        <div
                          key={item.id}
                          className="p-3.5 rounded-xl bg-[#F4F6F8] dark:bg-[#0B1929] border border-slate-200/70 dark:border-slate-800 space-y-1"
                        >
                          <div className="text-xs font-bold text-[#102A43] dark:text-white">{item.question}</div>
                          <div className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed whitespace-pre-wrap">
                            {item.answer}
                          </div>
                        </div>
                      ))}
                      {(siteConfig?.customFeatures || [])
                        .filter((f) => f.enabled && f.placement === 'faq')
                        .map((feat) => {
                          const safeUrl = feat.ctaUrl && /^(https?:\/\/|\/)/i.test(feat.ctaUrl.trim()) ? feat.ctaUrl.trim() : '';
                          return (
                            <div
                              key={feat.id}
                              className="p-3.5 rounded-xl bg-[#EAF7FC] dark:bg-[#16324F] border border-[#87CEEB]/30 space-y-1"
                            >
                              <div className="text-xs font-bold text-[#102A43] dark:text-white">{feat.title}</div>
                              {feat.description && (
                                <div className="text-xs text-slate-600 dark:text-slate-300">{feat.description}</div>
                              )}
                              {safeUrl && (
                                <a
                                  href={safeUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#0284C7] dark:text-[#87CEEB] hover:underline"
                                >
                                  <span>{feat.ctaLabel || 'Learn more'}</span>
                                  <ExternalLink className="w-3 h-3" />
                                </a>
                              )}
                            </div>
                          );
                        })}
                    </>
                  ) : (
                    (helpTab === 'terms'
                      ? siteConfig?.termsText || 'Welcome to MEET YOU. Be respectful and enjoy staying connected.'
                      : siteConfig?.privacyText || 'MEET YOU respects your privacy and keeps your profile controls in your hands.'
                    )
                      .split(/\n{2,}/)
                      .filter(Boolean)
                      .map((para, idx) => (
                        <div
                          key={idx}
                          className="p-3 rounded-xl bg-[#F4F6F8] dark:bg-[#0B1929] border border-slate-200/70 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-300 leading-relaxed whitespace-pre-wrap"
                        >
                          {para}
                        </div>
                      ))
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {showStickerCreator && (
        <StickerCreatorModal
          onClose={() => setShowStickerCreator(false)}
          onCreated={(created) => {
            setStickers((prev) => [created, ...prev]);
            setShowStickerCreator(false);
            flash(`Created sticker "${created.name}"`);
          }}
        />
      )}
    </div>
  );
};
