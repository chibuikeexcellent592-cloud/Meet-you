import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Ban,
  BadgeCheck,
  Bookmark,
  Building2,
  CheckCircle2,
  Code,
  Download,
  Edit3,
  ExternalLink,
  Eye,
  FileClock,
  Flag,
  Globe,
  KeyRound,
  Layers,
  Link2,
  Lock,
  LogIn,
  Megaphone,
  MessageCircle,
  MessageSquare,
  Palette,
  Phone,
  Plus,
  Radio,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Send,
  ShieldCheck,
  Sliders,
  Sparkles,
  Sticker,
  Trash2,
  Upload,
  Users,
  Video,
  X,
} from 'lucide-react';
import {
  adminBroadcastApi,
  adminBulkVerifyUsersApi,
  adminClearConversationApi,
  adminCreateGroupApi,
  adminCreateUserApi,
  adminDeleteAllUsersApi,
  adminDeleteAnnouncementApi,
  adminDeleteCall,
  adminDeleteConversationApi,
  adminDeleteMessage,
  adminDeleteOfficialDropApi,
  adminDeleteUserApi,
  adminEditMessageApi,
  adminEditOfficialDropApi,
  adminEnterOfficialAccountApi,
  adminExportBackupApi,
  adminFetchConversationMessages,
  adminGetOfficialAccountApi,
  adminImpersonateUser,
  adminInjectMessage,
  adminInspectUser,
  adminJoinConversationApi,
  adminOfficialMessageAllApi,
  adminResetSiteConfigApi,
  adminSaveSiteConfigApi,
  adminUpdateConversationApi,
  adminUpdateReportApi,
  adminUpdateUserApi,
  apiFetch,
  createStickerApi,
  deleteStickerApi,
  fetchAdminOverview,
  type AdminOfficialAccountSummary,
  type AdminUserInspection,
} from '../lib/apiClient';
import {
  BUBBLE_COLOR_PRESETS,
  DEFAULT_CHAT_APPEARANCE,
  WALLPAPER_PRESETS,
  type BubbleCornerStyle,
  type ChatAppearanceSettings,
  type ChatWallpaperPreset,
  type MessageFontSize,
} from '../lib/appearance';
import { isVideoUrl, uploadMediaFile } from '../lib/media';
import { wsClient } from '../lib/wsClient';
import { Avatar } from './Avatar';
import { BrandLogo, downloadLogoToDevice } from './BrandLogo';
import {
  formatPrivateNumber,
  formatTimestampShort,
  formatTimestampTime,
  type AccountStatus,
  type ActivityEvent,
  type Announcement,
  type AuditLog,
  type CallRecord,
  type ChatMessage,
  type Conversation,
  type ConversationMember,
  type CustomSiteFeature,
  type FaqItem,
  type PendingGroupMember,
  type ReportRecord,
  type SavedLogoItem,
  type SiteConfig,
  type StickerItem,
  type UserProfile,
  type UserRole,
} from '../types/meetyou';

interface AdminDashboardProps {
  currentUser: UserProfile;
  siteConfig: SiteConfig;
  onSiteConfigUpdated: (cfg: SiteConfig) => void;
  onUserUpdated?: (user: UserProfile) => void;
  onImpersonated?: (user: UserProfile, siteConfig: SiteConfig) => void;
  onOpenConversation?: (convId: string) => void;
}

type AdminSection =
  | 'overview'
  | 'eyes'
  | 'users'
  | 'conversations'
  | 'content'
  | 'website'
  | 'moderation'
  | 'announcements'
  | 'logs';

interface HealthSnapshot {
  onlineUsers: number;
  activeConnections: number;
  uptimeSec: number;
  totalUsers?: number;
  callMetrics: { activeCalls: number; totalSignaled: number; failedSignals: number };
  infrastructure: {
    websocketSignaling: boolean;
    turnConfigured: boolean;
    vapidPushConfigured: boolean;
    persistentStore?: boolean;
  };
}

function randomTenDigitNumber(): string {
  const first = String(Math.floor(2 + Math.random() * 8));
  let rest = '';
  for (let i = 0; i < 9; i++) {
    rest += String(Math.floor(Math.random() * 10));
  }
  return first + rest;
}

const ACTIVITY_BADGE_COLORS: Record<ActivityEvent['category'], string> = {
  auth: 'bg-sky-100 text-sky-800 dark:bg-sky-900/40 dark:text-sky-300',
  message: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300',
  sticker: 'bg-fuchsia-100 text-fuchsia-800 dark:bg-fuchsia-900/40 dark:text-fuchsia-300',
  call: 'bg-indigo-100 text-indigo-800 dark:bg-indigo-900/40 dark:text-indigo-300',
  status: 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300',
  group: 'bg-cyan-100 text-cyan-800 dark:bg-cyan-900/40 dark:text-cyan-300',
  moderation: 'bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-300',
  system: 'bg-slate-200 text-slate-800 dark:bg-slate-800 dark:text-slate-300',
};

export const AdminDashboard: React.FC<AdminDashboardProps> = ({
  currentUser,
  siteConfig,
  onSiteConfigUpdated,
  onUserUpdated,
  onImpersonated,
  onOpenConversation,
}) => {
  const [section, setSection] = useState<AdminSection>('overview');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [users, setUsers] = useState<UserProfile[]>([]);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [reports, setReports] = useState<ReportRecord[]>([]);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [calls, setCalls] = useState<CallRecord[]>([]);
  const [stickers, setStickers] = useState<StickerItem[]>([]);
  const [totalMessages, setTotalMessages] = useState(0);
  const [activityFeed, setActivityFeed] = useState<ActivityEvent[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [callMetrics, setCallMetrics] = useState({
    activeCalls: 0,
    totalSignaled: 0,
    failedSignals: 0,
  });
  const [health, setHealth] = useState<HealthSnapshot | null>(null);

  // Live Eyes Filter
  const [eyesFilter, setEyesFilter] = useState<'all' | ActivityEvent['category']>('all');
  const [eyesSearch, setEyesSearch] = useState('');

  // Content Monitor Sub-tab
  const [contentSubTab, setContentSubTab] = useState<'groups' | 'calls' | 'stickers'>('groups');

  // User Search, Filter Pills & Inline Confirmations
  const [userSearch, setUserSearch] = useState('');
  const [userFilterPill, setUserFilterPill] = useState<'all' | 'verified' | 'unverified' | 'passwordless' | 'restricted'>('all');
  const [userDeptFilter, setUserDeptFilter] = useState<string>('all');
  const [confirmDeleteUid, setConfirmDeleteUid] = useState<string | null>(null);
  const [confirmWipeStep, setConfirmWipeStep] = useState(false);

  // Founder Live Diagnostics & Official Sticker Creator
  const [diagRunning, setDiagRunning] = useState(false);
  const [diagResult, setDiagResult] = useState<{ healthMs: number; configMs: number; wsConnected: boolean } | null>(null);
  const [stickerName, setStickerName] = useState('');
  const [stickerPack, setStickerPack] = useState('MEET YOU Official');
  const [stickerImgUrl, setStickerImgUrl] = useState('');
  const [stickerIsPublic, setStickerIsPublic] = useState(true);
  const [stickerUploading, setStickerUploading] = useState(false);
  const stickerFileInputRef = useRef<HTMLInputElement | null>(null);

  // User X-Ray Inspection Modal
  const [inspectingUser, setInspectingUser] = useState<AdminUserInspection | null>(null);
  const [inspectLoading, setInspectLoading] = useState(false);

  // Edit User Modal
  const [editingUser, setEditingUser] = useState<UserProfile | null>(null);
  const [editForm, setEditForm] = useState<{
    displayName: string;
    username: string;
    privateNumber: string;
    email: string;
    bio: string;
    department: string;
    jobTitle: string;
    photoURL: string;
    role: UserRole;
    accountStatus: AccountStatus;
    suspensionReason: string;
    verified: boolean;
    canMessageOfficial: 'inherit' | 'allow' | 'block';
    customCallVideoUrl: string;
    useCustomCallVideo: boolean;
    newPassword: string;
    clearPassword: boolean;
  }>({
    displayName: '',
    username: '',
    privateNumber: '',
    email: '',
    bio: '',
    department: '',
    jobTitle: '',
    photoURL: '',
    role: 'user',
    accountStatus: 'active',
    suspensionReason: '',
    verified: false,
    canMessageOfficial: 'inherit',
    customCallVideoUrl: '',
    useCustomCallVideo: false,
    newPassword: '',
    clearPassword: false,
  });
  const [uploadingTargetCallVideo, setUploadingTargetCallVideo] = useState(false);
  const [uploadingTargetCallVideoPct, setUploadingTargetCallVideoPct] = useState(0);
  const avatarInputRef = useRef<HTMLInputElement | null>(null);
  const targetCallVideoInputRef = useRef<HTMLInputElement | null>(null);

  // Create User Modal
  const [showCreateUser, setShowCreateUser] = useState(false);
  const [createForm, setCreateForm] = useState({
    displayName: '',
    password: '',
    username: '',
    privateNumber: '',
    email: '',
    bio: '',
    department: '',
    jobTitle: '',
    role: 'user' as UserRole,
    accountStatus: 'active' as AccountStatus,
    verified: false,
    canMessageOfficial: 'inherit' as 'inherit' | 'allow' | 'block',
  });

  // Website CMS Editor State
  const [cmsDraft, setCmsDraft] = useState<SiteConfig>(siteConfig);
  const [cmsSubTab, setCmsSubTab] = useState<'brand' | 'chatview' | 'welcome' | 'legal' | 'features' | 'controls' | 'json'>('brand');
  const [rawConfigJson, setRawConfigJson] = useState(() => JSON.stringify(siteConfig, null, 2));
  const [confirmResetSite, setConfirmResetSite] = useState(false);
  const [newFaqQ, setNewFaqQ] = useState('');
  const [newFaqA, setNewFaqA] = useState('');
  const [newFeature, setNewFeature] = useState({
    title: '',
    description: '',
    badge: '',
    ctaLabel: '',
    ctaUrl: '',
    placement: 'chats_banner' as CustomSiteFeature['placement'],
  });
  const [logoUploading, setLogoUploading] = useState(false);
  const [newLogoLabel, setNewLogoLabel] = useState('');
  const [chatWallpaperUploading, setChatWallpaperUploading] = useState(false);
  const logoInputRef = useRef<HTMLInputElement | null>(null);
  const chatWallpaperInputRef = useRef<HTMLInputElement | null>(null);

  // Admin Group Creation Modal
  const [showCreateGroup, setShowCreateGroup] = useState(false);
  const [newGroupTitle, setNewGroupTitle] = useState('');
  const [newGroupDesc, setNewGroupDesc] = useState('');
  const [newGroupMemberUids, setNewGroupMemberUids] = useState<string[]>([]);
  const [newGroupOnlyAdminsPost, setNewGroupOnlyAdminsPost] = useState(false);
  const [newGroupApproveMembers, setNewGroupApproveMembers] = useState(false);

  // Conversation Editor & Message Inspector State
  const [editingConv, setEditingConv] = useState<Conversation | null>(null);
  const [convForm, setConvForm] = useState({
    title: '',
    description: '',
    status: 'active' as 'active' | 'removed',
    onlyAdminsPost: false,
  });
  const [confirmDeleteConvId, setConfirmDeleteConvId] = useState<string | null>(null);

  const [inspectingConv, setInspectingConv] = useState<{
    conversation: Conversation;
    members: ConversationMember[];
    pendingMembers?: PendingGroupMember[];
    messages: ChatMessage[];
  } | null>(null);
  const [convInspectLoading, setConvInspectLoading] = useState(false);
  const [injectText, setInjectText] = useState('');
  const [injectType, setInjectType] = useState<'text' | 'system'>('text');
  const [editingMsgId, setEditingMsgId] = useState<string | null>(null);
  const [editMsgText, setEditMsgText] = useState('');
  const [savingEditMsg, setSavingEditMsg] = useState(false);

  // Report Resolution Notes
  const [reportNotes, setReportNotes] = useState<Record<string, string>>({});

  // Announcement & Official MEET YOU Account Form
  const [annTitle, setAnnTitle] = useState('');
  const [annBody, setAnnBody] = useState('');
  const [annType, setAnnType] = useState<'announcement' | 'maintenance' | 'update'>('announcement');
  const [annTarget, setAnnTarget] = useState<'all' | 'admins' | 'verified'>('all');
  const [officialSummary, setOfficialSummary] = useState<AdminOfficialAccountSummary | null>(null);
  const [officialDropTitle, setOfficialDropTitle] = useState('');
  const [officialMsgText, setOfficialMsgText] = useState('');
  const [officialCtaLabel, setOfficialCtaLabel] = useState('');
  const [officialCtaUrl, setOfficialCtaUrl] = useState('');
  const [officialMediaUrl, setOfficialMediaUrl] = useState('');
  const [officialMediaType, setOfficialMediaType] = useState<'image' | 'video' | ''>('');
  const [officialMediaUploading, setOfficialMediaUploading] = useState(false);
  const [officialAvatarUploading, setOfficialAvatarUploading] = useState(false);
  const [savingOfficialProfile, setSavingOfficialProfile] = useState(false);
  const officialMediaInputRef = useRef<HTMLInputElement | null>(null);
  const officialAvatarInputRef = useRef<HTMLInputElement | null>(null);
  const [officialSending, setOfficialSending] = useState(false);
  const [deletingDropId, setDeletingDropId] = useState<string | null>(null);
  const [editingDropId, setEditingDropId] = useState<string | null>(null);
  const [editDropForm, setEditDropForm] = useState<{
    title: string;
    text: string;
    mediaUrl: string;
    mediaType: 'image' | 'video' | '';
    ctaLabel: string;
    ctaUrl: string;
  }>({
    title: '',
    text: '',
    mediaUrl: '',
    mediaType: '',
    ctaLabel: '',
    ctaUrl: '',
  });
  const [savingEditDrop, setSavingEditDrop] = useState(false);
  const [editDropMediaUploading, setEditDropMediaUploading] = useState(false);
  const editDropMediaInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setCmsDraft(siteConfig);
    setRawConfigJson(JSON.stringify(siteConfig, null, 2));
  }, [siteConfig]);

  const flash = (msg: string) => {
    setNotice(msg);
    setTimeout(() => setNotice(null), 3200);
  };

  const refreshData = async () => {
    setLoading(true);
    setError(null);
    try {
      const [overview, healthRes, officialRes] = await Promise.all([
        fetchAdminOverview(),
        apiFetch<HealthSnapshot>('/api/health').catch(() => null),
        adminGetOfficialAccountApi().catch(() => null),
      ]);
      setUsers(overview.users);
      setConversations(overview.conversations);
      setReports(overview.reports);
      setAnnouncements(overview.announcements);
      setCalls(overview.calls || []);
      setStickers(overview.stickers || []);
      setTotalMessages(overview.totalMessages ?? 0);
      setActivityFeed(overview.activityFeed || []);
      setAuditLogs(overview.auditLogs);
      setCallMetrics(overview.callMetrics);
      if (overview.siteConfig) {
        setCmsDraft(overview.siteConfig);
        onSiteConfigUpdated(overview.siteConfig);
      }
      if (healthRes) {
        setHealth(healthRes);
      }
      if (officialRes) {
        setOfficialSummary(officialRes);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load administrative records.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void refreshData();
  }, []);

  // Subscribe to real-time Live Eyes feed via WebSocket
  useEffect(() => {
    const unsubActivity = wsClient.on('admin:activity', (payload) => {
      const evt = payload.activity as ActivityEvent | undefined;
      if (!evt || !evt.id) return;
      setActivityFeed((prev) => [evt, ...prev.filter((item) => item.id !== evt.id)].slice(0, 200));
    });
    const unsubSticker = wsClient.on('sticker:created', (payload) => {
      const st = payload.sticker as StickerItem | undefined;
      if (!st) return;
      setStickers((prev) => [st, ...prev.filter((item) => item.id !== st.id)]);
    });
    return () => {
      unsubActivity();
      unsubSticker();
    };
  }, []);

  // --- Account Actions ---
  const openEditUser = (u: UserProfile) => {
    setEditingUser(u);
    setEditForm({
      displayName: u.displayName || '',
      username: u.username || '',
      privateNumber: u.privateNumber || '',
      email: u.email || '',
      bio: u.bio || '',
      department: u.department || '',
      jobTitle: u.jobTitle || '',
      photoURL: u.photoURL || '',
      role: u.role || 'user',
      accountStatus: u.accountStatus || 'active',
      suspensionReason: u.suspensionReason || '',
      verified: Boolean(u.verified),
      canMessageOfficial:
        u.canMessageOfficial === true ? 'allow' : u.canMessageOfficial === false ? 'block' : 'inherit',
      customCallVideoUrl: u.customCallVideoUrl || '',
      useCustomCallVideo: Boolean(u.useCustomCallVideo),
      newPassword: '',
      clearPassword: false,
    });
  };

  const handleInspectUser = async (uid: string) => {
    setInspectLoading(true);
    setError(null);
    try {
      const data = await adminInspectUser(uid);
      setInspectingUser(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to inspect user account.');
    } finally {
      setInspectLoading(false);
    }
  };

  const handleImpersonate = async (target: UserProfile) => {
    setSaving(true);
    setError(null);
    try {
      const res = await adminImpersonateUser(target.uid);
      wsClient.disconnect();
      void wsClient.connect(res.token);
      setInspectingUser(null);
      onImpersonated?.(res.user, res.siteConfig);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to enter user account.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveEditedUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;
    setSaving(true);
    setError(null);
    try {
      const cleanDigits = editForm.privateNumber.replace(/\D/g, '');
      if (cleanDigits && cleanDigits.length !== 10) {
        throw new Error('Private Number must be exactly 10 digits.');
      }
      const payload: Omit<Partial<UserProfile>, 'canMessageOfficial'> & {
        canMessageOfficial?: boolean | null;
        newPassword?: string;
        clearPassword?: boolean;
      } = {
        displayName: editForm.displayName.trim(),
        username: editForm.username.trim(),
        privateNumber: cleanDigits || editingUser.privateNumber,
        email: editForm.email.trim(),
        bio: editForm.bio,
        department: editForm.department.trim(),
        jobTitle: editForm.jobTitle.trim(),
        photoURL: editForm.photoURL.trim(),
        role: editForm.role,
        accountStatus: editForm.accountStatus,
        suspensionReason: editForm.suspensionReason.trim(),
        verified: editForm.verified,
        customCallVideoUrl: editForm.customCallVideoUrl.trim(),
        useCustomCallVideo: editForm.useCustomCallVideo,
        canMessageOfficial:
          editForm.canMessageOfficial === 'allow'
            ? true
            : editForm.canMessageOfficial === 'block'
              ? false
              : null,
      };
      if (editForm.clearPassword && editingUser.uid !== currentUser.uid) {
        payload.clearPassword = true;
      } else if (editForm.newPassword.trim()) {
        if (editForm.newPassword.trim().length < 6) {
          throw new Error('New password must be at least 6 characters.');
        }
        payload.newPassword = editForm.newPassword.trim();
      }
      const updated = await adminUpdateUserApi(editingUser.uid, payload);
      setUsers((prev) => prev.map((u) => (u.uid === updated.uid ? updated : u)));
      onUserUpdated?.(updated);
      setEditingUser(null);
      flash(`Updated account ${updated.displayName} (${formatPrivateNumber(updated.privateNumber)})`);
      void refreshData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save account changes.');
    } finally {
      setSaving(false);
    }
  };

  const handleUploadUserAvatar = async (file: File) => {
    if (!editingUser) return;
    try {
      setSaving(true);
      const uploaded = await uploadMediaFile(file, file.name);
      setEditForm((f) => ({ ...f, photoURL: uploaded.mediaUrl }));
      flash('Uploaded new avatar preview. Save account to apply.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Avatar upload failed.');
    } finally {
      setSaving(false);
    }
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const cleanPass = createForm.password.trim();
      if (cleanPass && cleanPass.length < 6) {
        throw new Error('If setting a password, it must be at least 6 characters.');
      }
      if ((createForm.role === 'admin' || createForm.role === 'founder') && !cleanPass) {
        throw new Error('Admin and Founder accounts must have a password.');
      }
      const created = await adminCreateUserApi({
        displayName: createForm.displayName.trim(),
        password: cleanPass || undefined,
        username: createForm.username.trim() || undefined,
        privateNumber: createForm.privateNumber.replace(/\D/g, '') || undefined,
        email: createForm.email.trim() || undefined,
        bio: createForm.bio.trim() || undefined,
        department: createForm.department.trim() || undefined,
        jobTitle: createForm.jobTitle.trim() || undefined,
        role: createForm.role,
        accountStatus: createForm.accountStatus,
        verified: createForm.verified,
        canMessageOfficial:
          createForm.canMessageOfficial === 'allow'
            ? true
            : createForm.canMessageOfficial === 'block'
              ? false
              : undefined,
      });
      setShowCreateUser(false);
      setCreateForm({
        displayName: '',
        password: '',
        username: '',
        privateNumber: '',
        email: '',
        bio: '',
        department: '',
        jobTitle: '',
        role: 'user',
        accountStatus: 'active',
        verified: false,
        canMessageOfficial: 'inherit',
      });
      flash(`Created ${created.displayName} with number ${formatPrivateNumber(created.privateNumber)}`);
      void refreshData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create account.');
    } finally {
      setSaving(false);
    }
  };

  const handleQuickPatchUser = async (
    target: UserProfile,
    patch: Omit<Partial<UserProfile>, 'canMessageOfficial'> & { canMessageOfficial?: boolean | null },
    msg: string,
  ) => {
    setError(null);
    try {
      const updated = await adminUpdateUserApi(target.uid, patch);
      setUsers((prev) => prev.map((u) => (u.uid === updated.uid ? updated : u)));
      onUserUpdated?.(updated);
      flash(msg);
      void refreshData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed.');
    }
  };

  const handleDeleteUser = async (target: UserProfile) => {
    setError(null);
    try {
      await adminDeleteUserApi(target.uid);
      setConfirmDeleteUid(null);
      setUsers((prev) => prev.filter((u) => u.uid !== target.uid));
      flash(`Deleted account ${target.displayName}`);
      void refreshData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed.');
    }
  };

  const handleDeleteAllUsers = async () => {
    setSaving(true);
    setError(null);
    try {
      const res = await adminDeleteAllUsersApi();
      setConfirmWipeStep(false);
      flash(`Removed ${res.removed} user account(s).`);
      void refreshData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to clear accounts.');
    } finally {
      setSaving(false);
    }
  };

  // --- Website CMS Actions ---
  const handleSaveSiteConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const saved = await adminSaveSiteConfigApi(cmsDraft);
      setCmsDraft(saved);
      setRawConfigJson(JSON.stringify(saved, null, 2));
      onSiteConfigUpdated(saved);
      flash('Website settings saved and pushed live to all connected clients.');
      void refreshData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save website settings.');
    } finally {
      setSaving(false);
    }
  };

  const handleApplyRawJson = async () => {
    setSaving(true);
    setError(null);
    try {
      const parsed = JSON.parse(rawConfigJson) as Partial<SiteConfig>;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('JSON configuration must be a valid object.');
      }
      const saved = await adminSaveSiteConfigApi(parsed);
      setCmsDraft(saved);
      setRawConfigJson(JSON.stringify(saved, null, 2));
      onSiteConfigUpdated(saved);
      flash('Raw SiteConfig JSON applied live across the website!');
      void refreshData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid JSON configuration.');
    } finally {
      setSaving(false);
    }
  };

  const handleResetSiteDefaults = async () => {
    setSaving(true);
    setError(null);
    try {
      const saved = await adminResetSiteConfigApi();
      setCmsDraft(saved);
      setRawConfigJson(JSON.stringify(saved, null, 2));
      setConfirmResetSite(false);
      onSiteConfigUpdated(saved);
      flash('Website restored to factory defaults.');
      void refreshData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to restore website defaults.');
    } finally {
      setSaving(false);
    }
  };

  // --- Conversation & Message Inspector Actions ---
  const openEditConv = (conv: Conversation) => {
    setEditingConv(conv);
    setConvForm({
      title: conv.title || '',
      description: conv.description || '',
      status: conv.status || 'active',
      onlyAdminsPost: Boolean(conv.onlyAdminsPost),
    });
  };

  const openInspectConv = async (convId: string) => {
    setConvInspectLoading(true);
    setError(null);
    try {
      const data = await adminFetchConversationMessages(convId);
      setInspectingConv(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to inspect conversation messages.');
    } finally {
      setConvInspectLoading(false);
    }
  };

  const handleInjectMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inspectingConv || !injectText.trim()) return;
    setSaving(true);
    setError(null);
    try {
      const msg = await adminInjectMessage(inspectingConv.conversation.id, injectText.trim(), injectType);
      setInspectingConv((prev) =>
        prev ? { ...prev, messages: [...prev.messages, msg] } : null,
      );
      setInjectText('');
      flash('Message posted into conversation.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to post message.');
    } finally {
      setSaving(false);
    }
  };

  const handleAdminDeleteMsg = async (convId: string, msgId: string) => {
    setError(null);
    try {
      await adminDeleteMessage(convId, msgId);
      setInspectingConv((prev) =>
        prev ? { ...prev, messages: prev.messages.filter((m) => m.id !== msgId) } : null,
      );
      flash('Message deleted from conversation.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete message.');
    }
  };

  const handleAdminEditMsg = async (convId: string, msgId: string) => {
    const trimmed = editMsgText.trim();
    if (!trimmed) {
      setError('Message text cannot be empty.');
      return;
    }
    setSavingEditMsg(true);
    setError(null);
    try {
      const updated = await adminEditMessageApi(convId, msgId, { text: trimmed });
      setInspectingConv((prev) =>
        prev
          ? {
              ...prev,
              messages: prev.messages.map((m) => (m.id === msgId ? { ...m, ...updated } : m)),
            }
          : null,
      );
      setEditingMsgId(null);
      setEditMsgText('');
      flash('Message edited live in conversation.');
      void refreshData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to edit message.');
    } finally {
      setSavingEditMsg(false);
    }
  };

  const handleSaveConv = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingConv) return;
    setSaving(true);
    setError(null);
    try {
      const updated = await adminUpdateConversationApi(editingConv.id, convForm);
      setConversations((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
      setEditingConv(null);
      flash(`Updated conversation ${updated.title || updated.id}`);
      void refreshData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update conversation.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteConv = async (convId: string) => {
    setError(null);
    try {
      await adminDeleteConversationApi(convId);
      setConfirmDeleteConvId(null);
      setConversations((prev) => prev.filter((c) => c.id !== convId));
      flash('Conversation permanently deleted.');
      void refreshData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete conversation.');
    }
  };

  const handleOpenLiveConv = async (convId: string) => {
    setSaving(true);
    setError(null);
    try {
      await adminJoinConversationApi(convId);
      setInspectingConv(null);
      if (onOpenConversation) {
        onOpenConversation(convId);
      } else {
        flash('Joined conversation — switch to Chats to message live.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to open live conversation.');
    } finally {
      setSaving(false);
    }
  };

  const handleClearConv = async (convId: string) => {
    setSaving(true);
    setError(null);
    try {
      await adminClearConversationApi(convId);
      flash('Conversation messages cleared.');
      void refreshData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to clear conversation.');
    } finally {
      setSaving(false);
    }
  };

  const handleAdminCreateGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newGroupTitle.trim()) return;
    setSaving(true);
    setError(null);
    try {
      const res = await adminCreateGroupApi({
        title: newGroupTitle.trim(),
        description: newGroupDesc.trim(),
        memberUids: newGroupMemberUids,
        onlyAdminsPost: newGroupOnlyAdminsPost,
        approveNewMembers: newGroupApproveMembers,
      });
      setShowCreateGroup(false);
      setNewGroupTitle('');
      setNewGroupDesc('');
      setNewGroupMemberUids([]);
      setNewGroupOnlyAdminsPost(false);
      setNewGroupApproveMembers(false);
      flash(`Created group "${res.conversation.title}".`);
      void refreshData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create group.');
    } finally {
      setSaving(false);
    }
  };

  const handleAdminPendingMember = async (convId: string, action: 'approve' | 'decline', targetUid: string) => {
    setError(null);
    try {
      await adminUpdateConversationApi(convId, {
        pendingAction: action,
        targetUid,
      } as Partial<Conversation> & { pendingAction?: string; targetUid?: string });
      await openInspectConv(convId);
      flash(action === 'approve' ? 'Member approved into group.' : 'Request declined.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update join request.');
    }
  };

  const handleExportTranscript = () => {
    if (!inspectingConv) return;
    const lines = inspectingConv.messages.map((m) => {
      const ts = m.createdAt ? new Date(m.createdAt).toISOString() : '';
      const body = m.deletedForAll ? '[deleted]' : m.text || m.mediaUrl || `[${m.type}]`;
      return `[${ts}] ${m.senderName || m.senderId}: ${body}`;
    });
    const blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `transcript-${inspectingConv.conversation.id}.txt`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  // --- Content Monitor Actions ---

  const handleDeleteCall = async (callId: string) => {
    setError(null);
    try {
      await adminDeleteCall(callId);
      setCalls((prev) => prev.filter((c) => c.id !== callId));
      flash('Call record removed.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete call log.');
    }
  };

  const handleDeleteSticker = async (stickerId: string) => {
    setError(null);
    try {
      await deleteStickerApi(stickerId);
      setStickers((prev) => prev.filter((s) => s.id !== stickerId));
      flash('Sticker removed.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to remove sticker.');
    }
  };

  const handleRunDiagnostics = async () => {
    setDiagRunning(true);
    setError(null);
    try {
      const t0 = performance.now();
      const h = await apiFetch<HealthSnapshot>('/api/health');
      const healthMs = Math.max(1, Math.round(performance.now() - t0));
      setHealth(h);

      const t1 = performance.now();
      await apiFetch<Record<string, unknown>>('/api/site-config');
      const configMs = Math.max(1, Math.round(performance.now() - t1));

      setDiagResult({ healthMs, configMs, wsConnected: wsClient.connected });
      flash(`Endpoint diagnostics passed (/api/health ${healthMs}ms, /api/site-config ${configMs}ms).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Diagnostics probe failed.');
    } finally {
      setDiagRunning(false);
    }
  };

  const handleExportBackup = async () => {
    setSaving(true);
    setError(null);
    try {
      const data = await adminExportBackupApi();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `meetyou-backup-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      flash('Full platform JSON backup exported.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to export backup.');
    } finally {
      setSaving(false);
    }
  };

  const handleBulkVerifyActive = async () => {
    setSaving(true);
    setError(null);
    try {
      const res = await adminBulkVerifyUsersApi(true);
      flash(`Verified ${res.updated} active account(s).`);
      await refreshData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Bulk verification failed.');
    } finally {
      setSaving(false);
    }
  };

  const handleExportDirectory = (format: 'csv' | 'json') => {
    const rows = filteredUsers.map((u) => ({
      uid: u.uid,
      displayName: u.displayName,
      username: u.username,
      privateNumber: u.privateNumber,
      email: u.email || '',
      department: u.department || '',
      jobTitle: u.jobTitle || '',
      role: u.role,
      accountStatus: u.accountStatus,
      verified: Boolean(u.verified),
      canMessageOfficial:
        typeof u.canMessageOfficial === 'boolean'
          ? u.canMessageOfficial
            ? 'Allowed'
            : 'Blocked'
          : 'Default',
      createdAt: u.createdAt ? new Date(u.createdAt).toISOString() : '',
    }));

    const stamp = new Date().toISOString().slice(0, 10);
    let blob: Blob;
    let filename: string;
    if (format === 'json') {
      blob = new Blob([JSON.stringify(rows, null, 2)], { type: 'application/json' });
      filename = `meetyou-directory-${stamp}.json`;
    } else {
      const headers = Object.keys(rows[0] || {
        uid: '',
        displayName: '',
        username: '',
        privateNumber: '',
        email: '',
        department: '',
        jobTitle: '',
        role: '',
        accountStatus: '',
        verified: '',
        canMessageOfficial: '',
        createdAt: '',
      });
      const csvEscape = (v: unknown) => {
        const s = String(v ?? '');
        return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
      };
      const lines = [
        headers.join(','),
        ...rows.map((row) => headers.map((h) => csvEscape((row as Record<string, unknown>)[h])).join(',')),
      ];
      blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
      filename = `meetyou-directory-${stamp}.csv`;
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    flash(`Exported ${rows.length} directory record(s) as ${format.toUpperCase()}.`);
  };

  const handleCreateOfficialSticker = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!stickerName.trim() || !stickerImgUrl.trim()) {
      setError('Provide a sticker name and image.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const created = await createStickerApi({
        name: stickerName.trim(),
        packName: stickerPack.trim() || 'MEET YOU Official',
        imageUrl: stickerImgUrl.trim(),
        isPublic: stickerIsPublic,
      });
      setStickers((prev) => [created, ...prev.filter((s) => s.id !== created.id)]);
      setStickerName('');
      setStickerImgUrl('');
      flash(
        stickerIsPublic
          ? `Published official sticker "${created.name}".`
          : `Saved private admin sticker "${created.name}".`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create official sticker.');
    } finally {
      setSaving(false);
    }
  };

  // --- Reports & Broadcasts ---
  const handleUpdateReport = async (rep: ReportRecord, status: ReportRecord['status']) => {
    setError(null);
    try {
      const note = reportNotes[rep.id]?.trim();
      await adminUpdateReportApi(rep.id, {
        status,
        resolutionNote: note || `Marked ${status} by ${currentUser.displayName}`,
      });
      flash(`Report marked ${status}`);
      void refreshData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update report.');
    }
  };

  const handlePublishAnnouncement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!annTitle.trim() || !annBody.trim()) return;
    setSaving(true);
    setError(null);
    try {
      const res = await adminBroadcastApi({
        title: annTitle.trim(),
        body: annBody.trim(),
        type: annType,
        targetAudience: annTarget,
      });
      setAnnTitle('');
      setAnnBody('');
      flash(`Broadcast sent to ${res.recipients} active session(s).`);
      void refreshData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send broadcast.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteAnnouncement = async (id: string) => {
    try {
      await adminDeleteAnnouncementApi(id);
      setAnnouncements((prev) => prev.filter((a) => a.id !== id));
      flash('Announcement deleted.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete announcement.');
    }
  };

  const orgDepartments = Array.from(
    new Set(users.map((u) => (u.department || '').trim()).filter(Boolean)),
  ).sort((a, b) => a.localeCompare(b));

  const filteredUsers = users.filter((u) => {
    if (userFilterPill === 'verified' && !u.verified) return false;
    if (userFilterPill === 'unverified' && u.verified) return false;
    if (userFilterPill === 'passwordless' && u.hasPassword) return false;
    if (userFilterPill === 'restricted' && u.accountStatus === 'active') return false;
    if (userDeptFilter !== 'all' && (u.department || '').trim() !== userDeptFilter) return false;
    const q = userSearch.trim().toLowerCase();
    if (!q) return true;
    const digits = q.replace(/\D/g, '');
    return (
      u.displayName.toLowerCase().includes(q) ||
      u.username.toLowerCase().includes(q) ||
      (u.email || '').toLowerCase().includes(q) ||
      (u.department || '').toLowerCase().includes(q) ||
      (u.jobTitle || '').toLowerCase().includes(q) ||
      u.uid.toLowerCase().includes(q) ||
      (digits ? u.privateNumber.includes(digits) : u.privateNumber.includes(q))
    );
  });

  const filteredActivity = activityFeed.filter((evt) => {
    if (eyesFilter !== 'all' && evt.category !== eyesFilter) return false;
    const q = eyesSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      evt.actorName.toLowerCase().includes(q) ||
      evt.summary.toLowerCase().includes(q) ||
      (evt.detail || '').toLowerCase().includes(q)
    );
  });

  const handleSaveCurrentLogo = async () => {
    if (!cmsDraft.logoUrl?.trim()) {
      setError('Upload or paste a custom logo URL before saving it to your library.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const nextItem: SavedLogoItem = {
        id: `logo_${Date.now().toString(36)}`,
        label: newLogoLabel.trim() || `${cmsDraft.appName} Brand`,
        logoUrl: cmsDraft.logoUrl.trim(),
        accentColor: cmsDraft.accentColor,
        primarySkyColor: cmsDraft.primarySkyColor,
        createdAt: Date.now(),
      };
      const existing = cmsDraft.savedLogos || [];
      const nextSavedLogos = [nextItem, ...existing.filter((item) => item.logoUrl !== nextItem.logoUrl)].slice(0, 20);
      const saved = await adminSaveSiteConfigApi({ savedLogos: nextSavedLogos });
      setCmsDraft(saved);
      onSiteConfigUpdated(saved);
      setNewLogoLabel('');
      flash(`Saved "${nextItem.label}" to your Saved Logos library.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save logo to library.');
    } finally {
      setSaving(false);
    }
  };

  const handleApplySavedLogo = async (item: SavedLogoItem) => {
    setSaving(true);
    setError(null);
    try {
      const saved = await adminSaveSiteConfigApi({
        logoUrl: item.logoUrl,
        accentColor: item.accentColor || cmsDraft.accentColor,
        primarySkyColor: item.primarySkyColor || cmsDraft.primarySkyColor,
      });
      setCmsDraft(saved);
      onSiteConfigUpdated(saved);
      flash(`Applied saved logo "${item.label}" live across the platform.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to apply saved logo.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteSavedLogo = async (id: string) => {
    setSaving(true);
    setError(null);
    try {
      const nextSavedLogos = (cmsDraft.savedLogos || []).filter((item) => item.id !== id);
      const saved = await adminSaveSiteConfigApi({ savedLogos: nextSavedLogos });
      setCmsDraft(saved);
      onSiteConfigUpdated(saved);
      flash('Removed saved logo from library.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to remove saved logo.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveOfficialProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingOfficialProfile(true);
    setError(null);
    try {
      const saved = await adminSaveSiteConfigApi({
        officialDisplayName: cmsDraft.officialDisplayName || cmsDraft.appName,
        officialSubtitle: cmsDraft.officialSubtitle || '',
        officialAvatarUrl: cmsDraft.officialAvatarUrl || '',
        officialBio: cmsDraft.officialBio || '',
        officialNoticeText: cmsDraft.officialNoticeText || '',
        officialLearnMoreText: cmsDraft.officialLearnMoreText || 'Learn more',
        officialLearnMoreUrl: cmsDraft.officialLearnMoreUrl || '',
        officialWelcomeTitle: cmsDraft.officialWelcomeTitle || '',
        officialWelcomeBody: cmsDraft.officialWelcomeBody || '',
        officialBannerLink: cmsDraft.officialBannerLink || '',
      });
      setCmsDraft(saved);
      setRawConfigJson(JSON.stringify(saved, null, 2));
      onSiteConfigUpdated(saved);
      flash('Official account display & notice updated live for every member.');
      void refreshData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update official account profile.');
    } finally {
      setSavingOfficialProfile(false);
    }
  };

  const handleEnterOfficialAccount = async () => {
    setSaving(true);
    setError(null);
    try {
      const res = await adminEnterOfficialAccountApi();
      wsClient.disconnect();
      void wsClient.connect(res.token);
      onImpersonated?.(res.user, res.siteConfig);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to enter official MEET YOU account.');
    } finally {
      setSaving(false);
    }
  };

  const handleOfficialMessageAll = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!officialMsgText.trim() && !officialMediaUrl && !officialDropTitle.trim()) return;
    setOfficialSending(true);
    setError(null);
    try {
      const res = await adminOfficialMessageAllApi({
        title: officialDropTitle.trim() || undefined,
        text: officialMsgText.trim(),
        mediaUrl: officialMediaUrl || undefined,
        mediaType: officialMediaType || undefined,
        ctaLabel: officialCtaLabel.trim() || undefined,
        ctaUrl: officialCtaUrl.trim() || undefined,
      });
      setOfficialDropTitle('');
      setOfficialMsgText('');
      setOfficialCtaLabel('');
      setOfficialCtaUrl('');
      setOfficialMediaUrl('');
      setOfficialMediaType('');
      flash(`Official ${siteConfig.appName} drop delivered directly to ${res.deliveredCount} user(s) & new sign-ups.`);
      void refreshData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send official message to users.');
    } finally {
      setOfficialSending(false);
    }
  };

  const handleToggleGlobalOfficialReplies = async () => {
    const nextValue = !(officialSummary?.allowOfficialUserMessages ?? siteConfig.allowOfficialUserMessages ?? true);
    setSaving(true);
    setError(null);
    try {
      const saved = await adminSaveSiteConfigApi({ allowOfficialUserMessages: nextValue });
      setCmsDraft(saved);
      onSiteConfigUpdated(saved);
      setOfficialSummary((prev) => (prev ? { ...prev, allowOfficialUserMessages: nextValue } : prev));
      flash(
        nextValue
          ? `Users can now send replies to Official ${siteConfig.appName}.`
          : `User replies to Official ${siteConfig.appName} are now disabled globally.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update official messaging policy.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveEditedDrop = async (dropId: string) => {
    if (!editDropForm.text.trim() && !editDropForm.title.trim() && !editDropForm.mediaUrl.trim()) {
      setError('Official drop must have a headline, text, or media.');
      return;
    }
    setSavingEditDrop(true);
    setError(null);
    try {
      const res = await adminEditOfficialDropApi(dropId, {
        title: editDropForm.title.trim(),
        text: editDropForm.text.trim(),
        mediaUrl: editDropForm.mediaUrl.trim(),
        mediaType: editDropForm.mediaUrl.trim() ? editDropForm.mediaType || 'image' : undefined,
        ctaLabel: editDropForm.ctaLabel.trim(),
        ctaUrl: editDropForm.ctaUrl.trim(),
      });
      setOfficialSummary((prev) =>
        prev
          ? {
              ...prev,
              broadcastDrops: (prev.broadcastDrops || []).map((d) => (d.id === dropId ? res.drop : d)),
            }
          : prev,
      );
      setEditingDropId(null);
      flash(`Updated official drop across ${res.updatedMessages} chat message(s).`);
      void refreshData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update official drop.');
    } finally {
      setSavingEditDrop(false);
    }
  };

  const handleDeleteOfficialDrop = async (dropId: string) => {
    setDeletingDropId(dropId);
    setError(null);
    try {
      const res = await adminDeleteOfficialDropApi(dropId);
      setOfficialSummary((prev) =>
        prev
          ? {
              ...prev,
              broadcastDrops: (prev.broadcastDrops || []).filter((d) => d.id !== dropId),
            }
          : prev,
      );
      if (editingDropId === dropId) setEditingDropId(null);
      flash(`Removed official drop everywhere (${res.removedMessages} chat message(s) deleted).`);
      void refreshData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete official drop.');
    } finally {
      setDeletingDropId(null);
    }
  };

  const openReportsCount = reports.filter((r) => r.status === 'open' || r.status === 'reviewing').length;

  const navItems: Array<{ id: AdminSection; label: string; icon: React.ReactNode; badge?: number }> = [
    { id: 'overview', label: 'Founder Overview', icon: <Activity className="w-4 h-4" /> },
    { id: 'eyes', label: 'Live Eyes Feed', icon: <Eye className="w-4 h-4" />, badge: activityFeed.length },
    { id: 'users', label: 'Accounts & X-Ray', icon: <Users className="w-4 h-4" />, badge: users.length },
    { id: 'conversations', label: 'Chats & Messages', icon: <Layers className="w-4 h-4" />, badge: conversations.length },
    { id: 'content', label: 'Groups, Calls & Stickers', icon: <Sparkles className="w-4 h-4" /> },
    { id: 'website', label: 'Website Editor', icon: <Globe className="w-4 h-4" /> },
    { id: 'moderation', label: 'Safety & Reports', icon: <Flag className="w-4 h-4" />, badge: openReportsCount },
    { id: 'announcements', label: `Official ${siteConfig.appName} & Notices`, icon: <Megaphone className="w-4 h-4" /> },
    { id: 'logs', label: 'Audit Logs', icon: <FileClock className="w-4 h-4" /> },
  ];

  return (
    <div className="flex-1 h-full flex flex-col lg:flex-row bg-[#F4F6F8] dark:bg-[#0B1929] overflow-hidden">
      {/* Admin Sidebar */}
      <aside className="lg:w-64 bg-white dark:bg-[#102A43] border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-slate-800 p-3 lg:p-4 flex lg:flex-col gap-1.5 overflow-x-auto shrink-0">
        <div className="hidden lg:flex items-center gap-2.5 px-3 py-2.5 mb-2 border-b border-slate-100 dark:border-slate-800">
          <BrandLogo
            size="sm"
            showWordmark={false}
            appName={siteConfig.appName}
            logoUrl={siteConfig.logoUrl}
            accentColor={siteConfig.accentColor}
            downloadable
            onDownloaded={() => flash(`Saved ${siteConfig.appName} logo to your device.`)}
          />
          <div className="min-w-0">
            <div className="font-display font-bold text-sm text-[#102A43] dark:text-white truncate">
              {siteConfig.appName} Founder
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              Tap logo to save · God-Mode
            </div>
          </div>
        </div>
        {navItems.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setSection(item.id)}
            className={`min-h-[44px] px-3.5 py-2.5 rounded-xl text-xs font-semibold flex items-center justify-between gap-2 whitespace-nowrap transition-colors ${
              section === item.id
                ? 'bg-[#102A43] dark:bg-[#87CEEB] text-white dark:text-[#102A43]'
                : 'text-slate-600 dark:text-slate-300 hover:bg-[#EAF7FC] dark:hover:bg-[#16324F]'
            }`}
          >
            <span className="flex items-center gap-2.5">
              {item.icon}
              <span>{item.label}</span>
            </span>
            {typeof item.badge === 'number' && item.badge > 0 && (
              <span
                className={`px-1.5 py-0.5 rounded-full text-[10px] font-mono-tabular ${
                  section === item.id
                    ? 'bg-white/20 dark:bg-[#102A43]/20'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                }`}
              >
                {item.badge}
              </span>
            )}
          </button>
        ))}
      </aside>

      {/* Main Content */}
      <div className="flex-1 overflow-y-auto p-4 sm:p-6">
        <div className="max-w-6xl mx-auto space-y-6 pb-20 lg:pb-6">
          {/* Header */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="font-display text-2xl font-bold text-[#102A43] dark:text-white">
                {navItems.find((i) => i.id === section)?.label}
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Founder session: {currentUser.displayName} ({currentUser.role}) — full visibility and live authority across every account, chat, group, call, and sticker.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void refreshData()}
              className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#102A43] text-xs font-semibold text-[#102A43] dark:text-white flex items-center gap-2 hover:bg-slate-50 dark:hover:bg-[#16324F]"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>{loading ? 'Refreshing...' : 'Refresh'}</span>
            </button>
          </div>

          {error && (
            <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/50 text-red-700 dark:text-red-300 text-xs flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{error}</span>
              </div>
              <button type="button" onClick={() => setError(null)} className="p-1">
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {notice && (
            <div className="p-3.5 rounded-xl bg-[#EAF7FC] dark:bg-[#16324F] border border-sky-200 dark:border-sky-800 text-[#102A43] dark:text-[#87CEEB] text-xs flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{notice}</span>
            </div>
          )}

          {/* OVERVIEW */}
          {section === 'overview' && (
            <div className="space-y-6">
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                {[
                  { label: 'Total Accounts', val: users.length },
                  { label: 'Online Right Now', val: health?.onlineUsers ?? users.filter((u) => u.isOnline).length },
                  { label: 'Chats & Groups', val: conversations.length },
                  { label: 'Total Messages', val: totalMessages },
                  { label: 'Active Groups', val: conversations.filter((c) => c.type === 'group').length },
                  { label: 'Calls Logged', val: calls.length },
                  { label: 'Stickers Library', val: stickers.length },
                  { label: 'Open Reports', val: openReportsCount },
                ].map((k) => (
                  <div
                    key={k.label}
                    className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-slate-800 rounded-2xl p-4"
                  >
                    <div className="text-xs text-slate-500 dark:text-slate-400">{k.label}</div>
                    <div className="font-display font-bold text-2xl text-[#102A43] dark:text-white font-mono-tabular mt-1">
                      {k.val}
                    </div>
                  </div>
                ))}
              </div>

              {/* Live Eyes Quick Stream Preview */}
              <div className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Radio className="w-4 h-4 text-emerald-500 animate-pulse" />
                    <h2 className="font-display font-bold text-sm text-[#102A43] dark:text-white">
                      Real-Time Eyes Across Platform
                    </h2>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSection('eyes')}
                    className="text-xs font-semibold text-[#0284C7] dark:text-[#87CEEB] hover:underline"
                  >
                    Open Full Live Feed →
                  </button>
                </div>
                {activityFeed.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Waiting for live events — every sign-up, login, message, sticker, group, and call appears here instantaneously.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800">
                    {activityFeed.slice(0, 6).map((evt) => (
                      <div key={evt.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase shrink-0 ${
                              ACTIVITY_BADGE_COLORS[evt.category] || ACTIVITY_BADGE_COLORS.system
                            }`}
                          >
                            {evt.category}
                          </span>
                          <span className="font-semibold text-[#102A43] dark:text-white shrink-0">
                            {evt.actorName}
                          </span>
                          <span className="text-slate-600 dark:text-slate-300 truncate">{evt.summary}</span>
                        </div>
                        <span className="text-[11px] font-mono-tabular text-slate-400 shrink-0">
                          {formatTimestampTime(evt.createdAt)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="font-display font-bold text-sm text-[#102A43] dark:text-white">
                      Platform Infrastructure &amp; Live Diagnostics
                    </h2>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Probe live backend endpoints or download a complete JSON backup of accounts, chats, groups, and stickers.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={diagRunning}
                      onClick={() => void handleRunDiagnostics()}
                      className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-[#EAF7FC] dark:bg-[#16324F] text-[#0284C7] dark:text-[#87CEEB] text-xs font-semibold flex items-center gap-1.5 disabled:opacity-60"
                    >
                      <Activity className="w-3.5 h-3.5" />
                      <span>{diagRunning ? 'Testing...' : 'Run Endpoint Diagnostics'}</span>
                    </button>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => void handleExportBackup()}
                      className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-[#102A43] dark:bg-[#87CEEB] text-white dark:text-[#102A43] text-xs font-semibold flex items-center gap-1.5 disabled:opacity-60"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Download JSON Backup</span>
                    </button>
                  </div>
                </div>
                <div className="grid sm:grid-cols-3 gap-3 text-xs">
                  <div className="p-3.5 rounded-xl bg-[#F4F6F8] dark:bg-[#0B1929]">
                    <div className="font-semibold text-[#102A43] dark:text-white">Messaging &amp; Signaling</div>
                    <div className="text-emerald-600 dark:text-emerald-400 mt-1">
                      {health?.infrastructure.websocketSignaling ? 'WebSocket Active' : 'Initializing'}
                      {diagResult ? ` · Client ${diagResult.wsConnected ? 'Connected' : 'Standby'}` : ''}
                    </div>
                  </div>
                  <div className="p-3.5 rounded-xl bg-[#F4F6F8] dark:bg-[#0B1929]">
                    <div className="font-semibold text-[#102A43] dark:text-white">WebRTC Voice / Video</div>
                    <div className={health?.infrastructure.turnConfigured ? 'text-emerald-600 mt-1' : 'text-sky-600 dark:text-sky-400 mt-1'}>
                      {health?.infrastructure.turnConfigured ? 'TURN Relay Active' : 'STUN Direct P2P Active'} ({callMetrics.totalSignaled} signals)
                    </div>
                  </div>
                  <div className="p-3.5 rounded-xl bg-[#F4F6F8] dark:bg-[#0B1929]">
                    <div className="font-semibold text-[#102A43] dark:text-white">API &amp; Persistent Store</div>
                    <div className="text-emerald-600 dark:text-emerald-400 mt-1 font-mono-tabular">
                      {diagResult
                        ? `/api/health ${diagResult.healthMs}ms · /site-config ${diagResult.configMs}ms`
                        : `Store Active (${health?.activeConnections ?? 0} sockets)`}
                    </div>
                  </div>
                </div>
              </div>

              <div className="grid sm:grid-cols-3 gap-4">
                <button
                  type="button"
                  onClick={() => setSection('users')}
                  className="text-left p-5 rounded-2xl bg-white dark:bg-[#102A43] border border-slate-200 dark:border-slate-800 hover:border-[#0284C7] transition-colors"
                >
                  <div className="font-display font-bold text-sm text-[#102A43] dark:text-white">
                    Accounts, X-Ray &amp; Enter Account
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    Inspect any user&apos;s contacts/chats/calls, edit numbers, toggle passwords, or enter any account directly.
                  </p>
                </button>
                <button
                  type="button"
                  onClick={() => setSection('conversations')}
                  className="text-left p-5 rounded-2xl bg-white dark:bg-[#102A43] border border-slate-200 dark:border-slate-800 hover:border-[#0284C7] transition-colors"
                >
                  <div className="font-display font-bold text-sm text-[#102A43] dark:text-white">
                    Inspect Every Chat &amp; Group
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    Read messages inside any DM or group, post as Founder or System, or remove individual messages.
                  </p>
                </button>
                <button
                  type="button"
                  onClick={() => setSection('website')}
                  className="text-left p-5 rounded-2xl bg-white dark:bg-[#102A43] border border-slate-200 dark:border-slate-800 hover:border-[#0284C7] transition-colors"
                >
                  <div className="font-display font-bold text-sm text-[#102A43] dark:text-white">
                    Live Website Editor
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    Customize app name, theme colors, welcome copy, legal policies, and global feature toggles live.
                  </p>
                </button>
              </div>
            </div>
          )}

          {/* LIVE EYES REAL-TIME STREAM */}
          {section === 'eyes' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap gap-1.5">
                  {(
                    [
                      { id: 'all', label: 'All Events' },
                      { id: 'auth', label: 'Auth' },
                      { id: 'message', label: 'Messages' },
                      { id: 'sticker', label: 'Stickers' },
                      { id: 'call', label: 'Calls' },
                      { id: 'group', label: 'Groups' },
                      { id: 'moderation', label: 'Moderation' },
                    ] as const
                  ).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setEyesFilter(f.id)}
                      className={`min-h-[36px] px-3 py-1.5 rounded-full text-xs font-semibold transition-colors ${
                        eyesFilter === f.id
                          ? 'bg-[#102A43] dark:bg-[#87CEEB] text-white dark:text-[#102A43]'
                          : 'bg-white dark:bg-[#102A43] border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
                <div className="min-w-[220px] flex items-center gap-2 px-3.5 min-h-[38px] rounded-xl bg-white dark:bg-[#102A43] border border-slate-200 dark:border-slate-800">
                  <Search className="w-3.5 h-3.5 text-slate-400" />
                  <input
                    type="text"
                    value={eyesSearch}
                    onChange={(e) => setEyesSearch(e.target.value)}
                    placeholder="Filter actor or event..."
                    className="bg-transparent text-xs text-[#102A43] dark:text-white focus:outline-none w-full"
                  />
                </div>
              </div>

              <div className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-slate-800 rounded-2xl divide-y divide-slate-100 dark:divide-slate-800">
                {filteredActivity.length === 0 ? (
                  <div className="p-10 text-center text-xs text-slate-500 dark:text-slate-400">
                    No matching live activity events yet.
                  </div>
                ) : (
                  filteredActivity.map((evt) => (
                    <div key={evt.id} className="p-4 flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-start gap-3 min-w-0">
                        <span
                          className={`px-2.5 py-1 rounded-full text-[10px] font-bold uppercase shrink-0 mt-0.5 ${
                            ACTIVITY_BADGE_COLORS[evt.category] || ACTIVITY_BADGE_COLORS.system
                          }`}
                        >
                          {evt.category}
                        </span>
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-[#102A43] dark:text-white">
                            {evt.actorName}{' '}
                            <span className="font-normal text-slate-600 dark:text-slate-300">
                              — {evt.summary}
                            </span>
                          </div>
                          {evt.detail && (
                            <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate max-w-xl">
                              {evt.detail}
                            </div>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {evt.category === 'message' && evt.targetId && (
                          <button
                            type="button"
                            onClick={() => void openInspectConv(evt.targetId!)}
                            className="px-2.5 py-1 rounded-lg bg-[#EAF7FC] dark:bg-[#16324F] text-[#0284C7] dark:text-[#87CEEB] text-[11px] font-semibold"
                          >
                            View Chat
                          </button>
                        )}
                        <span className="text-[11px] font-mono-tabular text-slate-400">
                          {formatTimestampShort(evt.createdAt)}
                        </span>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {/* ACCOUNTS (UNLIMITED EDITOR + X-RAY + IMPERSONATE) */}
          {section === 'users' && (
            <div className="space-y-5">
              {/* Organization Quick Summary */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {[
                  { label: 'Total Members', value: users.length },
                  { label: 'Online Right Now', value: users.filter((u) => u.isOnline).length },
                  { label: 'Departments / Teams', value: orgDepartments.length },
                  { label: 'Verified Accounts', value: users.filter((u) => u.verified).length },
                ].map((stat) => (
                  <div
                    key={stat.label}
                    className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-slate-800 rounded-2xl px-4 py-3"
                  >
                    <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">{stat.label}</div>
                    <div className="font-display font-bold text-xl text-[#102A43] dark:text-white font-mono-tabular mt-0.5">
                      {stat.value}
                    </div>
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex-1 min-w-[240px] flex items-center gap-3 px-4 min-h-[44px] rounded-xl bg-white dark:bg-[#102A43] border border-slate-200 dark:border-slate-800">
                  <Search className="w-4 h-4 text-slate-400 shrink-0" />
                  <input
                    type="text"
                    value={userSearch}
                    onChange={(e) => setUserSearch(e.target.value)}
                    placeholder="Search by name, 10-digit number, department, title, username, email, or UID..."
                    className="flex-1 bg-transparent text-sm text-[#102A43] dark:text-white focus:outline-none"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleExportDirectory('csv')}
                    className="min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#102A43] text-[#102A43] dark:text-slate-200 text-xs font-semibold flex items-center gap-1.5 hover:bg-slate-50 dark:hover:bg-[#16324F]"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Export CSV</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleExportDirectory('json')}
                    className="min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#102A43] text-[#102A43] dark:text-slate-200 text-xs font-semibold flex items-center gap-1.5 hover:bg-slate-50 dark:hover:bg-[#16324F]"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Export JSON</span>
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void handleBulkVerifyActive()}
                    className="min-h-[44px] px-3.5 py-2 rounded-xl bg-[#EAF7FC] dark:bg-[#16324F] text-[#0284C7] dark:text-[#87CEEB] text-xs font-semibold flex items-center gap-1.5 disabled:opacity-60"
                  >
                    <BadgeCheck className="w-4 h-4" />
                    <span>Verify All Active</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowCreateUser(true)}
                    className="min-h-[44px] px-4 py-2 rounded-xl bg-[#0284C7] hover:bg-[#0369A1] text-white text-xs font-semibold flex items-center gap-2"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Create Account</span>
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap gap-1.5">
                  {(
                    [
                      { id: 'all', label: `All (${users.length})` },
                      { id: 'verified', label: `Verified (${users.filter((u) => u.verified).length})` },
                      { id: 'unverified', label: `Unverified (${users.filter((u) => !u.verified).length})` },
                      { id: 'passwordless', label: `Passwordless (${users.filter((u) => !u.hasPassword).length})` },
                      { id: 'restricted', label: `Restricted (${users.filter((u) => u.accountStatus !== 'active').length})` },
                    ] as const
                  ).map((pill) => (
                    <button
                      key={pill.id}
                      type="button"
                      onClick={() => setUserFilterPill(pill.id)}
                      className={`min-h-[34px] px-3 py-1 rounded-full text-xs font-semibold transition-colors ${
                        userFilterPill === pill.id
                          ? 'bg-[#102A43] dark:bg-[#87CEEB] text-white dark:text-[#102A43]'
                          : 'bg-white dark:bg-[#102A43] border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {pill.label}
                    </button>
                  ))}
                </div>

                {orgDepartments.length > 0 && (
                  <div className="flex items-center gap-2">
                    <Building2 className="w-3.5 h-3.5 text-slate-400" />
                    <select
                      value={userDeptFilter}
                      onChange={(e) => setUserDeptFilter(e.target.value)}
                      className="min-h-[34px] px-3 py-1 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#102A43] text-xs font-semibold text-[#102A43] dark:text-white"
                    >
                      <option value="all">All Departments ({orgDepartments.length})</option>
                      {orgDepartments.map((dept) => (
                        <option key={dept} value={dept}>
                          {dept} ({users.filter((u) => (u.department || '').trim() === dept).length})
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              <div className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden divide-y divide-slate-100 dark:divide-slate-800">
                {filteredUsers.length === 0 ? (
                  <div className="p-10 text-center text-xs text-slate-500 dark:text-slate-400">
                    No matching accounts found.
                  </div>
                ) : (
                  filteredUsers.map((u) => (
                    <div key={u.uid} className="p-4 flex flex-wrap items-center justify-between gap-4">
                      <div className="flex items-center gap-3 min-w-0">
                        <Avatar src={u.photoURL} name={u.displayName} size="md" online={u.isOnline} />
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-semibold text-sm text-[#102A43] dark:text-white truncate">
                              {u.displayName}
                            </span>
                            {u.verified && <BadgeCheck className="w-4 h-4 text-[#0284C7] dark:text-[#87CEEB] shrink-0" />}
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                                u.hasPassword
                                  ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                                  : 'bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300'
                              }`}
                            >
                              {u.hasPassword ? 'Password set' : 'Passwordless'}
                            </span>
                            {u.uid === currentUser.uid && (
                              <span className="text-[10px] font-semibold text-[#0284C7] dark:text-[#87CEEB]">
                                (You)
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-slate-600 dark:text-slate-300 font-mono-tabular mt-0.5">
                            {formatPrivateNumber(u.privateNumber)}
                          </div>
                          <div className="text-xs text-slate-500 dark:text-slate-400">
                            @{u.username} · {u.role} · <span className="capitalize">{u.accountStatus}</span>
                            {u.department || u.jobTitle ? ` · ${[u.jobTitle, u.department].filter(Boolean).join(' @ ')}` : ''}
                            {u.email ? ` · ${u.email}` : ''}
                            {u.canMessageOfficial === false ? ' · Official DM Blocked' : u.canMessageOfficial === true ? ' · Official DM Allowed' : ''}
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void handleInspectUser(u.uid)}
                          disabled={inspectLoading}
                          className="min-h-[38px] px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-[#0B1929] text-[#102A43] dark:text-slate-200 text-xs font-semibold flex items-center gap-1.5 hover:bg-slate-200 dark:hover:bg-[#16324F]"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>Inspect</span>
                        </button>

                        {u.uid !== currentUser.uid && (
                          <button
                            type="button"
                            onClick={() => void handleImpersonate(u)}
                            disabled={saving}
                            className="min-h-[38px] px-3 py-1.5 rounded-xl bg-[#102A43] dark:bg-[#87CEEB] text-white dark:text-[#102A43] text-xs font-semibold flex items-center gap-1.5"
                          >
                            <LogIn className="w-3.5 h-3.5" />
                            <span>Enter Account</span>
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => openEditUser(u)}
                          className="min-h-[38px] px-3 py-1.5 rounded-xl bg-[#EAF7FC] dark:bg-[#16324F] text-[#0284C7] dark:text-[#87CEEB] text-xs font-semibold flex items-center gap-1.5"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          <span>Edit</span>
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            void handleQuickPatchUser(
                              u,
                              { verified: !u.verified },
                              `${u.verified ? 'Removed badge from' : 'Verified'} ${u.displayName}`,
                            )
                          }
                          className="min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-[#102A43] dark:text-slate-200"
                        >
                          {u.verified ? 'Unverify' : 'Verify'}
                        </button>

                        {!u.isOfficialSystemAccount && (
                          <button
                            type="button"
                            onClick={() => {
                              const nextOfficial = u.canMessageOfficial === false ? true : false;
                              void handleQuickPatchUser(
                                u,
                                { canMessageOfficial: nextOfficial },
                                nextOfficial
                                  ? `${u.displayName} can now message Official ${siteConfig.appName}`
                                  : `Blocked ${u.displayName} from messaging Official ${siteConfig.appName}`,
                              );
                            }}
                            className={`min-h-[38px] px-3 py-1.5 rounded-xl border text-xs font-medium ${
                              u.canMessageOfficial === false
                                ? 'border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-950/30 text-red-700 dark:text-red-300'
                                : 'border-slate-200 dark:border-slate-700 text-[#102A43] dark:text-slate-200'
                            }`}
                          >
                            {u.canMessageOfficial === false ? 'Unblock Official DM' : 'Block Official DM'}
                          </button>
                        )}

                        {u.uid !== currentUser.uid && (
                          <>
                            {u.accountStatus !== 'active' ? (
                              <button
                                type="button"
                                onClick={() =>
                                  void handleQuickPatchUser(
                                    u,
                                    { accountStatus: 'active' },
                                    `Restored ${u.displayName} to active`,
                                  )
                                }
                                className="min-h-[38px] px-3 py-1.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 text-xs font-semibold flex items-center gap-1"
                              >
                                <RotateCcw className="w-3.5 h-3.5" />
                                <span>Restore</span>
                              </button>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  onClick={() =>
                                    void handleQuickPatchUser(
                                      u,
                                      { accountStatus: 'suspended' },
                                      `Suspended ${u.displayName}`,
                                    )
                                  }
                                  className="min-h-[38px] px-3 py-1.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 text-xs font-semibold"
                                >
                                  Suspend
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    void handleQuickPatchUser(
                                      u,
                                      { accountStatus: 'banned' },
                                      `Banned ${u.displayName}`,
                                    )
                                  }
                                  className="min-h-[38px] px-3 py-1.5 rounded-xl bg-red-50 dark:bg-red-950/40 text-red-600 dark:text-red-300 text-xs font-semibold flex items-center gap-1"
                                >
                                  <Ban className="w-3.5 h-3.5" />
                                  <span>Ban</span>
                                </button>
                              </>
                            )}

                            {confirmDeleteUid === u.uid ? (
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => void handleDeleteUser(u)}
                                  className="min-h-[38px] px-3 py-1.5 rounded-xl bg-red-600 text-white text-xs font-semibold"
                                >
                                  Confirm Delete
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteUid(null)}
                                  className="min-h-[38px] px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs"
                                >
                                  Cancel
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteUid(u.uid)}
                                title="Delete Account"
                                className="min-h-[38px] px-2.5 py-1.5 rounded-xl text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 text-xs font-semibold"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>

              {/* Delete All Non-Active-Admin Accounts */}
              <div className="bg-white dark:bg-[#102A43] border border-red-200 dark:border-red-900/50 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <div className="font-display font-bold text-sm text-red-600 dark:text-red-400">
                    Delete All Other Accounts
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Permanently removes every user account, message, and contact except your current admin session.
                  </p>
                </div>
                {confirmWipeStep ? (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => void handleDeleteAllUsers()}
                      className="min-h-[44px] px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-semibold"
                    >
                      {saving ? 'Deleting...' : 'Confirm Permanent Wipe'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmWipeStep(false)}
                      className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmWipeStep(true)}
                    className="min-h-[44px] px-4 py-2 rounded-xl bg-red-50 dark:bg-red-950/40 text-red-600 dark:text-red-300 text-xs font-semibold flex items-center gap-2"
                  >
                    <Trash2 className="w-4 h-4" />
                    <span>Delete All Accounts</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {/* CONVERSATIONS & MESSAGE INSPECTOR */}
          {section === 'conversations' && (
            <div className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-slate-800 rounded-2xl divide-y divide-slate-100 dark:divide-slate-800">
              {conversations.length === 0 ? (
                <div className="p-10 text-center text-xs text-slate-500 dark:text-slate-400">
                  No chats or groups created yet.
                </div>
              ) : (
                conversations.map((c) => (
                  <div key={c.id} className="p-4 flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="font-semibold text-sm text-[#102A43] dark:text-white truncate">
                        {c.title || (c.type === 'direct' ? 'Direct Conversation' : c.id)}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">
                        Type: {c.type} · Status: {c.status} · Members: {c.memberCount ?? 0}
                        {c.onlyAdminsPost ? ' · Admin-only posting' : ''}
                      </div>
                      {c.lastMessageText && (
                        <div className="text-xs text-slate-400 truncate mt-0.5 max-w-md">
                          Latest: {c.lastMessageText}
                        </div>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void handleOpenLiveConv(c.id)}
                        disabled={saving}
                        className="min-h-[38px] px-3 py-1.5 rounded-xl bg-[#0284C7] text-white text-xs font-semibold flex items-center gap-1.5"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>Open Live Chat</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void openInspectConv(c.id)}
                        disabled={convInspectLoading}
                        className="min-h-[38px] px-3 py-1.5 rounded-xl bg-[#102A43] dark:bg-[#87CEEB] text-white dark:text-[#102A43] text-xs font-semibold flex items-center gap-1.5"
                      >
                        <MessageSquare className="w-3.5 h-3.5" />
                        <span>Inspect</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditConv(c)}
                        className="min-h-[38px] px-3 py-1.5 rounded-xl bg-[#EAF7FC] dark:bg-[#16324F] text-[#0284C7] dark:text-[#87CEEB] text-xs font-semibold"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleClearConv(c.id)}
                        className="min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 text-xs font-semibold"
                      >
                        Clear
                      </button>
                      {confirmDeleteConvId === c.id ? (
                        <>
                          <button
                            type="button"
                            onClick={() => void handleDeleteConv(c.id)}
                            className="min-h-[38px] px-3 py-1.5 rounded-xl bg-red-600 text-white text-xs font-semibold"
                          >
                            Confirm
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteConvId(null)}
                            className="min-h-[38px] px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs"
                          >
                            Cancel
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteConvId(c.id)}
                          className="min-h-[38px] px-3 py-1.5 rounded-xl bg-red-50 dark:bg-red-950/40 text-red-600 dark:text-red-300 text-xs font-semibold"
                        >
                          Delete
                        </button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {/* GROUPS, CALLS & STICKERS MONITOR */}
          {section === 'content' && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap gap-2">
                  {[
                    {
                      id: 'groups' as const,
                      label: `Groups (${conversations.filter((c) => c.type === 'group').length})`,
                      icon: <Users className="w-3.5 h-3.5" />,
                    },
                    { id: 'calls' as const, label: `Calls & Recordings (${calls.length})`, icon: <Phone className="w-3.5 h-3.5" /> },
                    { id: 'stickers' as const, label: `Stickers (${stickers.length})`, icon: <Sticker className="w-3.5 h-3.5" /> },
                  ].map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setContentSubTab(tab.id)}
                      className={`min-h-[40px] px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 border ${
                        contentSubTab === tab.id
                          ? 'bg-[#102A43] dark:bg-[#87CEEB] text-white dark:text-[#102A43] border-transparent'
                          : 'bg-white dark:bg-[#102A43] border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {tab.icon}
                      <span>{tab.label}</span>
                    </button>
                  ))}
                </div>
                {contentSubTab === 'groups' && (
                  <button
                    type="button"
                    onClick={() => setShowCreateGroup(true)}
                    className="min-h-[40px] px-4 py-2 rounded-xl bg-[#0284C7] hover:bg-[#0369A1] text-white text-xs font-semibold flex items-center gap-1.5"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Create Group</span>
                  </button>
                )}
              </div>

              {contentSubTab === 'groups' && (
                <div className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-slate-800 rounded-2xl divide-y divide-slate-100 dark:divide-slate-800">
                  {conversations.filter((c) => c.type === 'group').length === 0 ? (
                    <div className="p-10 text-center text-xs text-slate-500 dark:text-slate-400">
                      No active groups created yet.
                    </div>
                  ) : (
                    conversations
                      .filter((c) => c.type === 'group')
                      .map((g) => (
                        <div key={g.id} className="p-4 flex flex-wrap items-center justify-between gap-3">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-semibold text-sm text-[#102A43] dark:text-white truncate">
                                {g.title || 'Untitled Group'}
                              </span>
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[#EAF7FC] dark:bg-[#16324F] text-[#0284C7] dark:text-[#87CEEB]">
                                {g.onlyAdminsPost ? 'Admins-Only' : 'Open Chat'}
                              </span>
                              {g.approveNewMembers && (
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300">
                                  Approval Required
                                </span>
                              )}
                            </div>
                            <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                              Members: {g.memberCount ?? 0} · Status: {g.status}
                              {g.disappearingSec ? ` · Auto-expire ${Math.round(g.disappearingSec / 3600)}h` : ''}
                            </div>
                            {g.description && (
                              <div className="text-xs text-slate-500 dark:text-slate-400 truncate max-w-lg mt-0.5">
                                {g.description}
                              </div>
                            )}
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => void handleOpenLiveConv(g.id)}
                              className="min-h-[38px] px-3 py-1.5 rounded-xl bg-[#0284C7] text-white text-xs font-semibold flex items-center gap-1.5"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                              <span>Open Live Chat</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => void openInspectConv(g.id)}
                              className="min-h-[38px] px-3 py-1.5 rounded-xl bg-[#102A43] dark:bg-[#87CEEB] text-white dark:text-[#102A43] text-xs font-semibold flex items-center gap-1.5"
                            >
                              <MessageSquare className="w-3.5 h-3.5" />
                              <span>Inspect</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => openEditConv(g)}
                              className="min-h-[38px] px-3 py-1.5 rounded-xl bg-[#EAF7FC] dark:bg-[#16324F] text-[#0284C7] dark:text-[#87CEEB] text-xs font-semibold"
                            >
                              Settings
                            </button>
                          </div>
                        </div>
                      ))
                  )}
                </div>
              )}

              {contentSubTab === 'calls' && (
                <div className="space-y-4">
                  <div className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-slate-800 rounded-2xl divide-y divide-slate-100 dark:divide-slate-800">
                    {calls.length === 0 ? (
                      <div className="p-10 text-center text-xs text-slate-500">No voice or video calls logged yet.</div>
                    ) : (
                      calls.map((c) => (
                        <div key={c.id} className="p-4 space-y-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-3">
                            <div className="flex items-center gap-3 min-w-0">
                              <div className="w-10 h-10 rounded-full bg-[#EAF7FC] dark:bg-[#16324F] flex items-center justify-center text-[#0284C7] dark:text-[#87CEEB] shrink-0">
                                {c.callType === 'video' ? <Video className="w-4 h-4" /> : <Phone className="w-4 h-4" />}
                              </div>
                              <div className="min-w-0">
                                <div className="text-sm font-semibold text-[#102A43] dark:text-white">
                                  {c.callerName || c.callerId} → {c.calleeName || c.calleeId}
                                </div>
                                <div className="text-xs text-slate-500 dark:text-slate-400">
                                  {c.callType.toUpperCase()} · <span className="capitalize">{c.status}</span>
                                  {c.durationSec ? ` · ${c.durationSec}s` : ''} · {formatTimestampShort(c.createdAt)}
                                  {c.recordingUrl ? ' · Recorded' : ''}
                                </div>
                              </div>
                            </div>
                            <div className="flex items-center gap-2">
                              {c.recordingUrl && (
                                <a
                                  href={`${c.recordingUrl}${c.recordingUrl.includes('?') ? '&' : '?'}download=1`}
                                  download={`call-${c.id}.webm`}
                                  className="min-h-[36px] px-3 py-1.5 rounded-xl bg-[#EAF7FC] dark:bg-[#16324F] text-[#0284C7] dark:text-[#87CEEB] text-xs font-semibold flex items-center gap-1.5"
                                >
                                  <Download className="w-3.5 h-3.5" />
                                  <span>Download</span>
                                </a>
                              )}
                              <button
                                type="button"
                                onClick={() => void handleDeleteCall(c.id)}
                                className="min-h-[36px] px-3 py-1.5 rounded-xl bg-red-50 dark:bg-red-950/40 text-red-600 dark:text-red-300 text-xs font-semibold"
                              >
                                Delete Log
                              </button>
                            </div>
                          </div>
                          {c.recordingUrl && (
                            <div className="pl-13">
                              {c.callType === 'video' || (c.recordingMime || '').startsWith('video') ? (
                                <video
                                  src={c.recordingUrl}
                                  controls
                                  playsInline
                                  preload="metadata"
                                  className="max-h-52 w-full max-w-sm rounded-xl bg-black border border-slate-200 dark:border-slate-700"
                                />
                              ) : (
                                <audio src={c.recordingUrl} controls preload="metadata" className="w-full max-w-sm" />
                              )}
                            </div>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}

              {contentSubTab === 'stickers' && (
                <div className="space-y-4">
                  <form
                    onSubmit={handleCreateOfficialSticker}
                    className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="font-display font-bold text-sm text-[#102A43] dark:text-white">
                        Create Official Photo or Video Sticker
                      </h3>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400">
                        Available immediately in every member&apos;s sticker drawer
                      </span>
                    </div>
                    <div className="grid sm:grid-cols-3 gap-3">
                      <input
                        type="text"
                        required
                        value={stickerName}
                        onChange={(e) => setStickerName(e.target.value)}
                        placeholder="Sticker name (e.g. Verified Wave)"
                        className="min-h-[40px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-[#0B1929] text-xs text-[#102A43] dark:text-white"
                      />
                      <input
                        type="text"
                        value={stickerPack}
                        onChange={(e) => setStickerPack(e.target.value)}
                        placeholder="Pack name (e.g. MEET YOU Official)"
                        className="min-h-[40px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-[#0B1929] text-xs text-[#102A43] dark:text-white"
                      />
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          required
                          value={stickerImgUrl}
                          onChange={(e) => setStickerImgUrl(e.target.value)}
                          placeholder="Photo/Video URL or upload file..."
                          className="flex-1 min-w-0 min-h-[40px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-[#0B1929] text-xs font-mono-tabular text-[#102A43] dark:text-white"
                        />
                        <input
                          ref={stickerFileInputRef}
                          type="file"
                          accept="image/*,video/*"
                          className="hidden"
                          onChange={async (e) => {
                            const file = e.target.files?.[0];
                            e.target.value = '';
                            if (!file) return;
                            setStickerUploading(true);
                            setError(null);
                            try {
                              const uploaded = await uploadMediaFile(file, file.name);
                              setStickerImgUrl(uploaded.mediaUrl);
                              if (!stickerName.trim()) {
                                setStickerName(file.name.replace(/\.[^.]+$/, ''));
                              }
                            } catch (err) {
                              setError(err instanceof Error ? err.message : 'Sticker upload failed.');
                            } finally {
                              setStickerUploading(false);
                            }
                          }}
                        />
                        <button
                          type="button"
                          disabled={stickerUploading}
                          onClick={() => stickerFileInputRef.current?.click()}
                          className="min-h-[40px] px-3 rounded-xl bg-slate-100 dark:bg-[#16324F] text-[#102A43] dark:text-[#87CEEB] text-xs font-semibold flex items-center gap-1 shrink-0"
                        >
                          <Upload className="w-3.5 h-3.5" />
                          <span>{stickerUploading ? '...' : 'File'}</span>
                        </button>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <label className="inline-flex items-center gap-2 text-xs text-[#102A43] dark:text-slate-200 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={stickerIsPublic}
                          onChange={(e) => setStickerIsPublic(e.target.checked)}
                          className="w-4 h-4 accent-[#0284C7]"
                        />
                        <span className="font-medium">
                          {stickerIsPublic ? 'Share publicly with all users' : 'Private (Admin only)'}
                        </span>
                      </label>
                      <div className="flex items-center gap-3 ml-auto">
                        {stickerImgUrl && (
                          isVideoUrl(stickerImgUrl) ? (
                            <video
                              src={stickerImgUrl}
                              autoPlay
                              loop
                              muted
                              playsInline
                              className="w-12 h-12 object-contain rounded-lg border border-slate-200 dark:border-slate-700 bg-black/5"
                            />
                          ) : (
                            <img
                              src={stickerImgUrl}
                              alt="Preview"
                              className="w-10 h-10 object-contain rounded-lg border border-slate-200 dark:border-slate-700"
                            />
                          )
                        )}
                        <button
                          type="submit"
                          disabled={saving || stickerUploading}
                          className="min-h-[38px] px-4 py-1.5 rounded-xl bg-[#0284C7] hover:bg-[#0369A1] text-white text-xs font-semibold flex items-center gap-1.5 disabled:opacity-60"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>{stickerIsPublic ? 'Publish Official Sticker' : 'Save Private Sticker'}</span>
                        </button>
                      </div>
                    </div>
                  </form>

                  <div className="grid sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
                    {stickers.map((st) => (
                      <div
                        key={st.id}
                        className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-slate-800 rounded-2xl p-4 flex flex-col items-center text-center gap-2"
                      >
                        {isVideoUrl(st.imageUrl) ? (
                          <video src={st.imageUrl} autoPlay loop muted playsInline className="w-24 h-24 object-contain rounded-lg" />
                        ) : (
                          <img src={st.imageUrl} alt={st.name} className="w-24 h-24 object-contain" />
                        )}
                        <div className="min-w-0 w-full">
                          <div className="font-semibold text-sm text-[#102A43] dark:text-white truncate">{st.name}</div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                            {st.packName} · by {st.creatorName}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleDeleteSticker(st.id)}
                          className="w-full min-h-[34px] rounded-xl bg-red-50 dark:bg-red-950/40 text-red-600 dark:text-red-300 text-xs font-semibold"
                        >
                          Delete Sticker
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* WEBSITE EDITOR (LIVE CMS) */}
          {section === 'website' && (
            <form onSubmit={handleSaveSiteConfig} className="space-y-5">
              <div className="flex flex-wrap gap-2">
                {[
                  { id: 'brand' as const, label: 'Branding & Saved Logos', icon: <Palette className="w-3.5 h-3.5" /> },
                  { id: 'chatview' as const, label: 'Chat View Designer', icon: <MessageCircle className="w-3.5 h-3.5" /> },
                  { id: 'welcome' as const, label: 'Welcome & Banner Copy', icon: <Globe className="w-3.5 h-3.5" /> },
                  { id: 'legal' as const, label: 'Terms & Privacy', icon: <Lock className="w-3.5 h-3.5" /> },
                  { id: 'features' as const, label: 'Welcome, FAQ & Features', icon: <Sparkles className="w-3.5 h-3.5" /> },
                  { id: 'controls' as const, label: 'Platform Controls', icon: <Sliders className="w-3.5 h-3.5" /> },
                  { id: 'json' as const, label: 'God-Mode JSON & Reset', icon: <Code className="w-3.5 h-3.5" /> },
                ].map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      setCmsSubTab(tab.id);
                      if (tab.id === 'json') {
                        setRawConfigJson(JSON.stringify(cmsDraft, null, 2));
                      }
                    }}
                    className={`min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 border ${
                      cmsSubTab === tab.id
                        ? 'bg-[#102A43] dark:bg-[#87CEEB] text-white dark:text-[#102A43] border-transparent'
                        : 'bg-white dark:bg-[#102A43] border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {tab.icon}
                    <span>{tab.label}</span>
                  </button>
                ))}
              </div>

              <div className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-5">
                {cmsSubTab === 'brand' && (
                  <div className="space-y-5">
                    {/* App Logo Upload, Live Preview, Direct Device Download & Saved Logos Library */}
                    <div className="p-4 rounded-2xl bg-[#F4F6F8] dark:bg-[#0B1929] border border-slate-200 dark:border-slate-800 space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-center gap-3">
                          <BrandLogo
                            size="lg"
                            appName={cmsDraft.appName}
                            logoUrl={cmsDraft.logoUrl}
                            accentColor={cmsDraft.accentColor}
                            downloadable
                            onDownloaded={() => flash(`Saved ${cmsDraft.appName} logo directly to your device.`)}
                          />
                          <div>
                            <div className="text-xs font-bold text-[#102A43] dark:text-white">
                              Custom App Logo (Tap Logo to Save)
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400">
                              Replaces the default emblem everywhere. Tap the logo above or Save to Device to download it directly.
                            </div>
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            ref={logoInputRef}
                            type="file"
                            accept="image/*"
                            className="hidden"
                            onChange={async (e) => {
                              const file = e.target.files?.[0];
                              e.target.value = '';
                              if (!file) return;
                              setLogoUploading(true);
                              setError(null);
                              try {
                                const uploaded = await uploadMediaFile(file, file.name);
                                setCmsDraft((prev) => ({ ...prev, logoUrl: uploaded.mediaUrl }));
                                flash('Logo uploaded — click "Save & Publish Website" or save it to your logo library.');
                              } catch (err) {
                                setError(err instanceof Error ? err.message : 'Unable to upload logo.');
                              } finally {
                                setLogoUploading(false);
                              }
                            }}
                          />
                          <button
                            type="button"
                            onClick={() =>
                              void downloadLogoToDevice(cmsDraft.appName, cmsDraft.logoUrl).then(() =>
                                flash(`Saved ${cmsDraft.appName} logo directly to your device.`),
                              )
                            }
                            className="min-h-[38px] px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center gap-1.5"
                          >
                            <Download className="w-3.5 h-3.5" />
                            <span>Save Logo to Device</span>
                          </button>
                          <button
                            type="button"
                            disabled={logoUploading}
                            onClick={() => logoInputRef.current?.click()}
                            className="min-h-[38px] px-3.5 py-2 rounded-xl bg-[#0284C7] text-white text-xs font-semibold flex items-center gap-1.5 hover:bg-[#0369A1] disabled:opacity-60"
                          >
                            <Upload className="w-3.5 h-3.5" />
                            <span>{logoUploading ? 'Uploading...' : 'Upload Logo'}</span>
                          </button>
                          {cmsDraft.logoUrl && (
                            <button
                              type="button"
                              onClick={() => setCmsDraft({ ...cmsDraft, logoUrl: '' })}
                              className="min-h-[38px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-[#102A43]"
                            >
                              Reset Default
                            </button>
                          )}
                        </div>
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
                          Or paste a Logo Image URL
                        </label>
                        <input
                          type="text"
                          value={cmsDraft.logoUrl || ''}
                          onChange={(e) => setCmsDraft({ ...cmsDraft, logoUrl: e.target.value })}
                          placeholder="https://... or /uploads/..."
                          className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#102A43] text-xs font-mono-tabular text-[#102A43] dark:text-white"
                        />
                      </div>

                      {/* Save Current Logo Snapshot & Saved Logos Vault */}
                      <div className="pt-3 border-t border-slate-200/80 dark:border-slate-800 space-y-3">
                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            type="text"
                            value={newLogoLabel}
                            onChange={(e) => setNewLogoLabel(e.target.value)}
                            placeholder="Label this logo (e.g. Holiday 2026 Logo)..."
                            className="flex-1 min-w-[180px] min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#102A43] text-xs text-[#102A43] dark:text-white"
                          />
                          <button
                            type="button"
                            disabled={saving || !cmsDraft.logoUrl?.trim()}
                            onClick={() => void handleSaveCurrentLogo()}
                            className="min-h-[38px] px-3.5 rounded-xl bg-[#102A43] dark:bg-[#87CEEB] text-white dark:text-[#102A43] text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50"
                          >
                            <Bookmark className="w-3.5 h-3.5" />
                            <span>Save Current Logo</span>
                          </button>
                        </div>

                        {(cmsDraft.savedLogos || []).length > 0 && (
                          <div className="space-y-2">
                            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                              Saved Logos Library ({(cmsDraft.savedLogos || []).length})
                            </div>
                            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                              {(cmsDraft.savedLogos || []).map((item) => {
                                const isActive = cmsDraft.logoUrl === item.logoUrl;
                                return (
                                  <div
                                    key={item.id}
                                    className={`p-2.5 rounded-xl bg-white dark:bg-[#102A43] border flex items-center justify-between gap-2.5 ${
                                      isActive
                                        ? 'border-[#0284C7] dark:border-[#87CEEB]'
                                        : 'border-slate-200 dark:border-slate-800'
                                    }`}
                                  >
                                    <div className="flex items-center gap-2.5 min-w-0">
                                      <img
                                        src={item.logoUrl}
                                        alt={item.label}
                                        className="w-10 h-10 rounded-lg object-cover border border-slate-200 dark:border-slate-700 shrink-0 bg-slate-50 dark:bg-[#0B1929]"
                                      />
                                      <div className="min-w-0">
                                        <div className="text-xs font-semibold text-[#102A43] dark:text-white truncate">
                                          {item.label}
                                        </div>
                                        <div className="text-[10px] text-slate-400 font-mono-tabular">
                                          {formatTimestampShort(item.createdAt)}
                                        </div>
                                      </div>
                                    </div>
                                    <div className="flex items-center gap-1 shrink-0">
                                      <button
                                        type="button"
                                        disabled={saving || isActive}
                                        onClick={() => void handleApplySavedLogo(item)}
                                        className="px-2.5 py-1 rounded-lg bg-[#EAF7FC] dark:bg-[#16324F] text-[#0284C7] dark:text-[#87CEEB] text-[11px] font-semibold disabled:opacity-50"
                                      >
                                        {isActive ? 'Active' : 'Use'}
                                      </button>
                                      <button
                                        type="button"
                                        disabled={saving}
                                        onClick={() => void handleDeleteSavedLogo(item.id)}
                                        className="p-1.5 rounded-lg text-red-500 hover:bg-red-50 dark:hover:bg-red-950/40"
                                        title="Remove saved logo"
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                      </button>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="grid sm:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-semibold text-[#102A43] dark:text-slate-200 mb-1.5">
                          Website / App Name
                        </label>
                        <input
                          type="text"
                          required
                          value={cmsDraft.appName}
                          onChange={(e) => setCmsDraft({ ...cmsDraft, appName: e.target.value })}
                          className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-[#0B1929] text-sm text-[#102A43] dark:text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-[#102A43] dark:text-slate-200 mb-1.5">
                          Welcome Tagline (above Register button)
                        </label>
                        <input
                          type="text"
                          value={cmsDraft.tagline}
                          onChange={(e) => setCmsDraft({ ...cmsDraft, tagline: e.target.value })}
                          className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-[#0B1929] text-sm text-[#102A43] dark:text-white"
                        />
                      </div>
                    </div>

                    <div className="grid sm:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-semibold text-[#102A43] dark:text-slate-200 mb-1.5">
                          Primary Accent Color
                        </label>
                        <div className="flex items-center gap-2.5">
                          <input
                            type="color"
                            value={cmsDraft.accentColor}
                            onChange={(e) => setCmsDraft({ ...cmsDraft, accentColor: e.target.value })}
                            className="w-12 h-11 rounded-xl border border-slate-200 dark:border-slate-700 cursor-pointer bg-transparent"
                          />
                          <input
                            type="text"
                            value={cmsDraft.accentColor}
                            onChange={(e) => setCmsDraft({ ...cmsDraft, accentColor: e.target.value })}
                            className="flex-1 min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-[#0B1929] text-sm font-mono-tabular"
                          />
                        </div>
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-[#102A43] dark:text-slate-200 mb-1.5">
                          Sky Brand Tint Color
                        </label>
                        <div className="flex items-center gap-2.5">
                          <input
                            type="color"
                            value={cmsDraft.primarySkyColor}
                            onChange={(e) => setCmsDraft({ ...cmsDraft, primarySkyColor: e.target.value })}
                            className="w-12 h-11 rounded-xl border border-slate-200 dark:border-slate-700 cursor-pointer bg-transparent"
                          />
                          <input
                            type="text"
                            value={cmsDraft.primarySkyColor}
                            onChange={(e) => setCmsDraft({ ...cmsDraft, primarySkyColor: e.target.value })}
                            className="flex-1 min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-[#0B1929] text-sm font-mono-tabular"
                          />
                        </div>
                      </div>
                    </div>

                    {/* Editable Navigation Tab Labels */}
                    <div className="space-y-2">
                      <label className="block text-xs font-semibold text-[#102A43] dark:text-slate-200">
                        Navigation Tab Labels
                      </label>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                        {(
                          [
                            { key: 'updates', fallback: 'Contacts' },
                            { key: 'calls', fallback: 'Calls' },
                            { key: 'chats', fallback: 'Chats' },
                            { key: 'settings', fallback: 'Settings' },
                          ] as const
                        ).map((item) => (
                          <div key={item.key}>
                            <span className="block text-[10px] uppercase tracking-wider text-slate-400 mb-1">
                              {item.fallback} tab
                            </span>
                            <input
                              type="text"
                              maxLength={18}
                              value={cmsDraft.navLabels?.[item.key] ?? item.fallback}
                              onChange={(e) =>
                                setCmsDraft({
                                  ...cmsDraft,
                                  navLabels: {
                                    updates: cmsDraft.navLabels?.updates ?? 'Contacts',
                                    calls: cmsDraft.navLabels?.calls ?? 'Calls',
                                    chats: cmsDraft.navLabels?.chats ?? 'Chats',
                                    settings: cmsDraft.navLabels?.settings ?? 'Settings',
                                    [item.key]: e.target.value,
                                  },
                                })
                              }
                              className="w-full min-h-[40px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-[#0B1929] text-xs font-medium text-[#102A43] dark:text-white"
                            />
                          </div>
                        ))}
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-[#102A43] dark:text-slate-200 mb-1.5">
                        Footer Text
                      </label>
                      <input
                        type="text"
                        value={cmsDraft.footerText}
                        onChange={(e) => setCmsDraft({ ...cmsDraft, footerText: e.target.value })}
                        className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-[#0B1929] text-sm"
                      />
                    </div>
                  </div>
                )}

                {cmsSubTab === 'welcome' && (
                  <div className="space-y-4">
                    <div>
                      <label className="block text-xs font-semibold text-[#102A43] dark:text-slate-200 mb-1.5">
                        Live Top Site Banner (leave empty to hide)
                      </label>
                      <input
                        type="text"
                        value={cmsDraft.customBannerText}
                        onChange={(e) => setCmsDraft({ ...cmsDraft, customBannerText: e.target.value })}
                        placeholder="Optional announcement bar shown across the website..."
                        className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-[#0B1929] text-sm"
                      />
                    </div>

                    <div className="grid sm:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-semibold text-[#102A43] dark:text-slate-200 mb-1.5">
                          Registration Heading
                        </label>
                        <input
                          type="text"
                          value={cmsDraft.heroTitle}
                          onChange={(e) => setCmsDraft({ ...cmsDraft, heroTitle: e.target.value })}
                          className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-[#0B1929] text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-[#102A43] dark:text-slate-200 mb-1.5">
                          Registration Subtitle
                        </label>
                        <input
                          type="text"
                          value={cmsDraft.heroSubtitle}
                          onChange={(e) => setCmsDraft({ ...cmsDraft, heroSubtitle: e.target.value })}
                          className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-[#0B1929] text-sm"
                        />
                      </div>
                    </div>

                    <div className="space-y-3">
                      <div className="text-xs font-semibold text-[#102A43] dark:text-slate-200">
                        Welcome Screen Privacy Points (3 bullets)
                      </div>
                      {[0, 1, 2].map((idx) => (
                        <input
                          key={idx}
                          type="text"
                          value={cmsDraft.welcomeBullets[idx] || ''}
                          onChange={(e) => {
                            const next: [string, string, string] = [...cmsDraft.welcomeBullets] as [
                              string,
                              string,
                              string,
                            ];
                            next[idx] = e.target.value;
                            setCmsDraft({ ...cmsDraft, welcomeBullets: next });
                          }}
                          placeholder={`Privacy bullet ${idx + 1}`}
                          className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-[#0B1929] text-sm"
                        />
                      ))}
                    </div>
                  </div>
                )}

                {cmsSubTab === 'legal' && (
                  <div className="space-y-4">
                    <div>
                      <label className="block text-xs font-semibold text-[#102A43] dark:text-slate-200 mb-1.5">
                        Terms of Use
                      </label>
                      <textarea
                        rows={5}
                        value={cmsDraft.termsText}
                        onChange={(e) => setCmsDraft({ ...cmsDraft, termsText: e.target.value })}
                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-[#0B1929] text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[#102A43] dark:text-slate-200 mb-1.5">
                        Privacy Policy
                      </label>
                      <textarea
                        rows={5}
                        value={cmsDraft.privacyText}
                        onChange={(e) => setCmsDraft({ ...cmsDraft, privacyText: e.target.value })}
                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-[#0B1929] text-sm"
                      />
                    </div>
                  </div>
                )}

                {cmsSubTab === 'features' && (
                  <div className="space-y-6">
                    {/* Official Welcome Card Copy */}
                    <div className="p-4 rounded-2xl bg-[#F4F6F8] dark:bg-[#0B1929] border border-slate-200 dark:border-slate-800 space-y-3">
                      <div className="text-xs font-bold text-[#102A43] dark:text-white uppercase tracking-wider">
                        Official {cmsDraft.appName} Account Welcome Card
                      </div>
                      <div className="grid sm:grid-cols-2 gap-3">
                        <input
                          type="text"
                          value={cmsDraft.officialWelcomeTitle || ''}
                          onChange={(e) => setCmsDraft({ ...cmsDraft, officialWelcomeTitle: e.target.value })}
                          placeholder={`Official ${cmsDraft.appName} Chat`}
                          className="min-h-[40px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#102A43] text-xs text-[#102A43] dark:text-white"
                        />
                        <input
                          type="text"
                          value={cmsDraft.officialBannerLink || ''}
                          onChange={(e) => setCmsDraft({ ...cmsDraft, officialBannerLink: e.target.value })}
                          placeholder="Website link shown in Official Info (e.g. https://...)"
                          className="min-h-[40px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#102A43] text-xs font-mono-tabular text-[#102A43] dark:text-white"
                        />
                      </div>
                      <textarea
                        rows={2}
                        value={cmsDraft.officialWelcomeBody || ''}
                        onChange={(e) => setCmsDraft({ ...cmsDraft, officialWelcomeBody: e.target.value })}
                        placeholder="Welcome message shown inside Official chat and info panel..."
                        className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#102A43] text-xs text-[#102A43] dark:text-white"
                      />
                    </div>

                    {/* Editable FAQ Items */}
                    <div className="p-4 rounded-2xl bg-[#F4F6F8] dark:bg-[#0B1929] border border-slate-200 dark:border-slate-800 space-y-3">
                      <div className="text-xs font-bold text-[#102A43] dark:text-white uppercase tracking-wider">
                        Website FAQ Manager ({(cmsDraft.faqItems || []).length})
                      </div>
                      <div className="space-y-2">
                        {(cmsDraft.faqItems || []).map((fq, i) => (
                          <div key={fq.id} className="p-3 rounded-xl bg-white dark:bg-[#102A43] border border-slate-200 dark:border-slate-800 space-y-2">
                            <div className="flex items-center gap-2">
                              <input
                                type="text"
                                value={fq.question}
                                onChange={(e) => {
                                  const next = [...(cmsDraft.faqItems || [])];
                                  next[i] = { ...fq, question: e.target.value };
                                  setCmsDraft({ ...cmsDraft, faqItems: next });
                                }}
                                className="flex-1 min-h-[36px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-[#0B1929] text-xs font-semibold text-[#102A43] dark:text-white"
                              />
                              <button
                                type="button"
                                onClick={() =>
                                  setCmsDraft({
                                    ...cmsDraft,
                                    faqItems: (cmsDraft.faqItems || []).filter((item) => item.id !== fq.id),
                                  })
                                }
                                className="px-2.5 py-1.5 rounded-lg bg-red-50 dark:bg-red-950/40 text-red-600 dark:text-red-300 text-xs font-semibold"
                              >
                                Remove
                              </button>
                            </div>
                            <textarea
                              rows={2}
                              value={fq.answer}
                              onChange={(e) => {
                                const next = [...(cmsDraft.faqItems || [])];
                                next[i] = { ...fq, answer: e.target.value };
                                setCmsDraft({ ...cmsDraft, faqItems: next });
                              }}
                              className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-[#0B1929] text-xs text-[#102A43] dark:text-white"
                            />
                          </div>
                        ))}
                      </div>
                      <div className="grid sm:grid-cols-2 gap-2 pt-2 border-t border-slate-200/70 dark:border-slate-800">
                        <input
                          type="text"
                          value={newFaqQ}
                          onChange={(e) => setNewFaqQ(e.target.value)}
                          placeholder="New FAQ question..."
                          className="min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#102A43] text-xs text-[#102A43] dark:text-white"
                        />
                        <div className="flex gap-2">
                          <input
                            type="text"
                            value={newFaqA}
                            onChange={(e) => setNewFaqA(e.target.value)}
                            placeholder="Short answer..."
                            className="flex-1 min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#102A43] text-xs text-[#102A43] dark:text-white"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              if (!newFaqQ.trim() || !newFaqA.trim()) return;
                              const item: FaqItem = {
                                id: `faq_${Date.now().toString(36)}`,
                                question: newFaqQ.trim(),
                                answer: newFaqA.trim(),
                              };
                              setCmsDraft({ ...cmsDraft, faqItems: [...(cmsDraft.faqItems || []), item] });
                              setNewFaqQ('');
                              setNewFaqA('');
                            }}
                            className="min-h-[38px] px-3.5 rounded-xl bg-[#0284C7] text-white text-xs font-semibold shrink-0"
                          >
                            + Add FAQ
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* Site-Wide Dynamic Feature Builder */}
                    <div className="p-4 rounded-2xl bg-[#F4F6F8] dark:bg-[#0B1929] border border-slate-200 dark:border-slate-800 space-y-3">
                      <div className="text-xs font-bold text-[#102A43] dark:text-white uppercase tracking-wider">
                        Live Feature Builder — Place Custom Cards Anywhere ({(cmsDraft.customFeatures || []).length})
                      </div>
                      <div className="space-y-2">
                        {(cmsDraft.customFeatures || []).map((feat, idx) => (
                          <div key={feat.id} className="p-3 rounded-xl bg-white dark:bg-[#102A43] border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                            <div className="min-w-0">
                              <div className="text-xs font-bold text-[#102A43] dark:text-white">
                                {feat.badge ? `[${feat.badge}] ` : ''}{feat.title}
                              </div>
                              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                Placement: <span className="font-mono-tabular">{feat.placement}</span> · {feat.description}
                              </div>
                            </div>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => {
                                  const next = [...(cmsDraft.customFeatures || [])];
                                  next[idx] = { ...feat, enabled: !feat.enabled };
                                  setCmsDraft({ ...cmsDraft, customFeatures: next });
                                }}
                                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold ${
                                  feat.enabled
                                    ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                                    : 'bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                                }`}
                              >
                                {feat.enabled ? 'Enabled' : 'Hidden'}
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setCmsDraft({
                                    ...cmsDraft,
                                    customFeatures: (cmsDraft.customFeatures || []).filter((f) => f.id !== feat.id),
                                  })
                                }
                                className="px-2.5 py-1 rounded-lg bg-red-50 dark:bg-red-950/40 text-red-600 dark:text-red-300 text-[11px] font-semibold"
                              >
                                Delete
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                      <div className="grid sm:grid-cols-2 gap-2.5 pt-2 border-t border-slate-200/70 dark:border-slate-800">
                        <input
                          type="text"
                          value={newFeature.title}
                          onChange={(e) => setNewFeature({ ...newFeature, title: e.target.value })}
                          placeholder="Feature card title"
                          className="min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#102A43] text-xs text-[#102A43] dark:text-white"
                        />
                        <select
                          value={newFeature.placement}
                          onChange={(e) =>
                            setNewFeature({ ...newFeature, placement: e.target.value as CustomSiteFeature['placement'] })
                          }
                          className="min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#102A43] text-xs text-[#102A43] dark:text-white"
                        >
                          <option value="chats_banner">Chats List Banner</option>
                          <option value="chat_welcome">Official Chat Welcome</option>
                          <option value="settings_card">Settings Feature Card</option>
                          <option value="faq">Help & FAQ Section</option>
                        </select>
                        <input
                          type="text"
                          value={newFeature.description}
                          onChange={(e) => setNewFeature({ ...newFeature, description: e.target.value })}
                          placeholder="Description text"
                          className="sm:col-span-2 min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#102A43] text-xs text-[#102A43] dark:text-white"
                        />
                        <input
                          type="text"
                          value={newFeature.badge}
                          onChange={(e) => setNewFeature({ ...newFeature, badge: e.target.value })}
                          placeholder="Badge (optional, e.g. NEW)"
                          className="min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#102A43] text-xs text-[#102A43] dark:text-white"
                        />
                        <div className="flex gap-2">
                          <input
                            type="text"
                            value={newFeature.ctaLabel}
                            onChange={(e) => setNewFeature({ ...newFeature, ctaLabel: e.target.value })}
                            placeholder="Button label (optional)"
                            className="flex-1 min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#102A43] text-xs text-[#102A43] dark:text-white"
                          />
                          <input
                            type="text"
                            value={newFeature.ctaUrl}
                            onChange={(e) => setNewFeature({ ...newFeature, ctaUrl: e.target.value })}
                            placeholder="Link URL"
                            className="flex-1 min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#102A43] text-xs text-[#102A43] dark:text-white"
                          />
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            if (!newFeature.title.trim() || !newFeature.description.trim()) return;
                            const created: CustomSiteFeature = {
                              id: `feat_${Date.now().toString(36)}`,
                              title: newFeature.title.trim(),
                              description: newFeature.description.trim(),
                              badge: newFeature.badge.trim() || undefined,
                              ctaLabel: newFeature.ctaLabel.trim() || undefined,
                              ctaUrl: newFeature.ctaUrl.trim() || undefined,
                              placement: newFeature.placement,
                              enabled: true,
                            };
                            setCmsDraft({ ...cmsDraft, customFeatures: [...(cmsDraft.customFeatures || []), created] });
                            setNewFeature({
                              title: '',
                              description: '',
                              badge: '',
                              ctaLabel: '',
                              ctaUrl: '',
                              placement: 'chats_banner',
                            });
                          }}
                          className="sm:col-span-2 min-h-[40px] px-4 rounded-xl bg-[#0284C7] text-white text-xs font-semibold"
                        >
                          + Add Feature Block (Remember to Click Save & Publish Below)
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {cmsSubTab === 'chatview' && (() => {
                  const chatDef: ChatAppearanceSettings = {
                    ...DEFAULT_CHAT_APPEARANCE,
                    ...(cmsDraft.chatViewDefaults || {}),
                  };
                  const updateChatDefaults = (patch: Partial<ChatAppearanceSettings>) => {
                    setCmsDraft({
                      ...cmsDraft,
                      chatViewDefaults: {
                        ...chatDef,
                        ...patch,
                      },
                    });
                  };
                  const activeWallpaper = WALLPAPER_PRESETS.find((p) => p.id === chatDef.wallpaperPreset) || WALLPAPER_PRESETS[0];
                  const bubbleRadius =
                    chatDef.bubbleCorner === 'classic'
                      ? 'rounded-md'
                      : chatDef.bubbleCorner === 'compact'
                        ? 'rounded-lg'
                        : 'rounded-2xl';
                  const previewFontClass =
                    chatDef.fontSize === 'lg' ? 'text-[15px]' : chatDef.fontSize === 'base' ? 'text-sm' : 'text-[13px]';

                  return (
                    <div className="space-y-5">
                      <div>
                        <h3 className="font-display font-bold text-sm text-[#102A43] dark:text-white">
                          Global Chat View Appearance Defaults
                        </h3>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                          Controls the default wallpaper background, bubble color, corner style, and font size across chat threads for users who keep platform defaults.
                        </p>
                      </div>

                      {/* Live Chat View Preview */}
                      <div
                        className="rounded-2xl border border-slate-200 dark:border-slate-700 p-4 space-y-3 bg-cover bg-center"
                        style={
                          chatDef.wallpaperPreset === 'custom' && chatDef.customWallpaperUrl
                            ? { backgroundImage: `url(${chatDef.customWallpaperUrl})` }
                            : { backgroundColor: activeWallpaper.darkBg }
                        }
                      >
                        <div className="flex items-center justify-between text-[11px] font-semibold text-white/80">
                          <span>Live Chat Preview</span>
                          <span>{chatDef.wallpaperPreset === 'custom' ? 'Custom Image' : activeWallpaper.label}</span>
                        </div>
                        <div className="space-y-2">
                          <div className="flex justify-start">
                            <div
                              className={`max-w-[78%] px-3.5 py-2 bg-[#16283B] text-white ${bubbleRadius} ${previewFontClass}`}
                            >
                              Welcome to {cmsDraft.appName}. How does this layout look?
                            </div>
                          </div>
                          <div className="flex justify-end">
                            <div
                              className={`max-w-[78%] px-3.5 py-2 text-white ${bubbleRadius} ${previewFontClass}`}
                              style={{ backgroundColor: chatDef.bubbleColor || '#0284C7' }}
                            >
                              Crisp, fast, and synced across every device!
                            </div>
                          </div>
                        </div>
                      </div>

                      {/* Wallpaper Presets */}
                      <div className="space-y-2">
                        <label className="block text-xs font-semibold text-[#102A43] dark:text-slate-200">
                          Default Wallpaper Preset
                        </label>
                        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-2.5">
                          {WALLPAPER_PRESETS.map((preset) => (
                            <button
                              key={preset.id}
                              type="button"
                              onClick={() => updateChatDefaults({ wallpaperPreset: preset.id })}
                              className={`p-2.5 rounded-xl border text-left transition-all ${
                                chatDef.wallpaperPreset === preset.id
                                  ? 'border-[#0284C7] ring-2 ring-[#0284C7]/20 bg-[#EAF7FC]/40 dark:bg-[#16324F]'
                                  : 'border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-[#0B1929]'
                              }`}
                            >
                              <div
                                className="w-full h-8 rounded-lg border border-slate-300/60 dark:border-slate-700 mb-1.5"
                                style={{ background: `linear-gradient(135deg, ${preset.lightBg} 50%, ${preset.darkBg} 50%)` }}
                              />
                              <div className="text-[11px] font-semibold text-[#102A43] dark:text-white truncate">
                                {preset.label}
                              </div>
                            </button>
                          ))}
                          <button
                            type="button"
                            onClick={() => updateChatDefaults({ wallpaperPreset: 'custom' })}
                            className={`p-2.5 rounded-xl border text-left transition-all ${
                              chatDef.wallpaperPreset === 'custom'
                                ? 'border-[#0284C7] ring-2 ring-[#0284C7]/20 bg-[#EAF7FC]/40 dark:bg-[#16324F]'
                                : 'border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-[#0B1929]'
                            }`}
                          >
                            <div className="w-full h-8 rounded-lg border border-dashed border-slate-300 dark:border-slate-600 mb-1.5 flex items-center justify-center text-[10px] font-semibold text-slate-500">
                              Custom
                            </div>
                            <div className="text-[11px] font-semibold text-[#102A43] dark:text-white truncate">
                              Custom Image
                            </div>
                          </button>
                        </div>
                      </div>

                      {/* Custom Wallpaper Upload */}
                      <div className="p-3.5 rounded-xl bg-[#F4F6F8] dark:bg-[#0B1929] border border-slate-200 dark:border-slate-800 space-y-2">
                        <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                          Custom Default Wallpaper Image (Upload or URL)
                        </label>
                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            type="text"
                            value={chatDef.customWallpaperUrl || ''}
                            onChange={(e) =>
                              updateChatDefaults({
                                customWallpaperUrl: e.target.value,
                                wallpaperPreset: e.target.value.trim() ? 'custom' : chatDef.wallpaperPreset,
                              })
                            }
                            placeholder="https://... or /uploads/wallpaper.jpg"
                            className="flex-1 min-w-[200px] min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#102A43] text-xs font-mono-tabular text-[#102A43] dark:text-white"
                          />
                          <input
                            ref={chatWallpaperInputRef}
                            type="file"
                            accept="image/*"
                            className="hidden"
                            onChange={async (e) => {
                              const file = e.target.files?.[0];
                              e.target.value = '';
                              if (!file) return;
                              setChatWallpaperUploading(true);
                              setError(null);
                              try {
                                const uploaded = await uploadMediaFile(file, file.name);
                                updateChatDefaults({
                                  wallpaperPreset: 'custom',
                                  customWallpaperUrl: uploaded.mediaUrl,
                                });
                                flash('Custom chat wallpaper uploaded — click "Save & Publish Website" to apply.');
                              } catch (err) {
                                setError(err instanceof Error ? err.message : 'Unable to upload wallpaper.');
                              } finally {
                                setChatWallpaperUploading(false);
                              }
                            }}
                          />
                          <button
                            type="button"
                            disabled={chatWallpaperUploading}
                            onClick={() => chatWallpaperInputRef.current?.click()}
                            className="min-h-[38px] px-3 rounded-xl bg-[#0284C7] text-white text-xs font-semibold flex items-center gap-1.5 disabled:opacity-60"
                          >
                            <Upload className="w-3.5 h-3.5" />
                            <span>{chatWallpaperUploading ? 'Uploading...' : 'Upload'}</span>
                          </button>
                          {chatDef.customWallpaperUrl && (
                            <button
                              type="button"
                              onClick={() => updateChatDefaults({ customWallpaperUrl: '', wallpaperPreset: 'clean' })}
                              className="min-h-[38px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold"
                            >
                              Clear
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Bubble Color, Corner Style & Font Size */}
                      <div className="grid sm:grid-cols-3 gap-4">
                        <div>
                          <label className="block text-xs font-semibold text-[#102A43] dark:text-slate-200 mb-2">
                            Outgoing Bubble Color
                          </label>
                          <div className="flex flex-wrap items-center gap-2">
                            {BUBBLE_COLOR_PRESETS.map((c) => (
                              <button
                                key={c.id}
                                type="button"
                                title={c.label}
                                onClick={() => updateChatDefaults({ bubbleColor: c.id })}
                                className={`w-7 h-7 rounded-full border-2 transition-transform ${
                                  chatDef.bubbleColor === c.id
                                    ? 'border-[#102A43] dark:border-white scale-110'
                                    : 'border-transparent'
                                }`}
                                style={{ backgroundColor: c.id }}
                              />
                            ))}
                            <input
                              type="color"
                              value={chatDef.bubbleColor}
                              onChange={(e) => updateChatDefaults({ bubbleColor: e.target.value })}
                              className="w-8 h-8 rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent cursor-pointer"
                            />
                          </div>
                        </div>

                        <div>
                          <label className="block text-xs font-semibold text-[#102A43] dark:text-slate-200 mb-2">
                            Bubble Corner Style
                          </label>
                          <select
                            value={chatDef.bubbleCorner}
                            onChange={(e) => updateChatDefaults({ bubbleCorner: e.target.value as BubbleCornerStyle })}
                            className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-[#0B1929] text-xs font-semibold text-[#102A43] dark:text-white"
                          >
                            <option value="rounded">Rounded (Modern)</option>
                            <option value="compact">Compact</option>
                            <option value="classic">Classic Crisp</option>
                          </select>
                        </div>

                        <div>
                          <label className="block text-xs font-semibold text-[#102A43] dark:text-slate-200 mb-2">
                            Default Message Font Size
                          </label>
                          <select
                            value={chatDef.fontSize}
                            onChange={(e) => updateChatDefaults({ fontSize: e.target.value as MessageFontSize })}
                            className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-[#0B1929] text-xs font-semibold text-[#102A43] dark:text-white"
                          >
                            <option value="sm">Standard (Compact)</option>
                            <option value="base">Medium</option>
                            <option value="lg">Large (Readable)</option>
                          </select>
                        </div>
                      </div>
                    </div>
                  );
                })()}

                {cmsSubTab === 'controls' && (
                  <div className="space-y-4">
                    <div className="grid sm:grid-cols-2 gap-3 text-xs">
                      <label className="flex items-center justify-between p-3.5 rounded-xl bg-[#F4F6F8] dark:bg-[#0B1929] cursor-pointer">
                        <span className="font-semibold text-[#102A43] dark:text-white">Maintenance Mode</span>
                        <input
                          type="checkbox"
                          checked={cmsDraft.maintenanceMode}
                          onChange={(e) => setCmsDraft({ ...cmsDraft, maintenanceMode: e.target.checked })}
                          className="w-4 h-4 accent-[#0284C7]"
                        />
                      </label>
                      <label className="flex items-center justify-between p-3.5 rounded-xl bg-[#F4F6F8] dark:bg-[#0B1929] cursor-pointer">
                        <span className="font-semibold text-[#102A43] dark:text-white">Allow New Registrations</span>
                        <input
                          type="checkbox"
                          checked={cmsDraft.allowRegistrations}
                          onChange={(e) => setCmsDraft({ ...cmsDraft, allowRegistrations: e.target.checked })}
                          className="w-4 h-4 accent-[#0284C7]"
                        />
                      </label>
                      <label className="flex items-center justify-between p-3.5 rounded-xl bg-[#F4F6F8] dark:bg-[#0B1929] cursor-pointer">
                        <span className="font-semibold text-[#102A43] dark:text-white">Allow Group Creation</span>
                        <input
                          type="checkbox"
                          checked={cmsDraft.allowGroupCreation}
                          onChange={(e) => setCmsDraft({ ...cmsDraft, allowGroupCreation: e.target.checked })}
                          className="w-4 h-4 accent-[#0284C7]"
                        />
                      </label>
                      <label className="flex items-center justify-between p-3.5 rounded-xl bg-[#F4F6F8] dark:bg-[#0B1929] cursor-pointer">
                        <span className="font-semibold text-[#102A43] dark:text-white">Allow Voice &amp; Video Calls</span>
                        <input
                          type="checkbox"
                          checked={cmsDraft.allowCalls}
                          onChange={(e) => setCmsDraft({ ...cmsDraft, allowCalls: e.target.checked })}
                          className="w-4 h-4 accent-[#0284C7]"
                        />
                      </label>
                      <label className="flex items-center justify-between p-3.5 rounded-xl bg-[#F4F6F8] dark:bg-[#0B1929] cursor-pointer">
                        <span className="font-semibold text-[#102A43] dark:text-white">Allow Replies to Official {cmsDraft.appName}</span>
                        <input
                          type="checkbox"
                          checked={cmsDraft.allowOfficialUserMessages !== false}
                          onChange={(e) => setCmsDraft({ ...cmsDraft, allowOfficialUserMessages: e.target.checked })}
                          className="w-4 h-4 accent-[#0284C7]"
                        />
                      </label>
                      <label className="flex items-center justify-between p-3.5 rounded-xl bg-[#F4F6F8] dark:bg-[#0B1929] cursor-pointer">
                        <span className="font-semibold text-[#102A43] dark:text-white">Allow Media &amp; File Uploads</span>
                        <input
                          type="checkbox"
                          checked={cmsDraft.allowMediaUploads !== false}
                          onChange={(e) => setCmsDraft({ ...cmsDraft, allowMediaUploads: e.target.checked })}
                          className="w-4 h-4 accent-[#0284C7]"
                        />
                      </label>
                      <label className="flex items-center justify-between p-3.5 rounded-xl bg-[#F4F6F8] dark:bg-[#0B1929] cursor-pointer">
                        <span className="font-semibold text-[#102A43] dark:text-white">Allow Stickers &amp; Custom Packs</span>
                        <input
                          type="checkbox"
                          checked={cmsDraft.allowStickers !== false}
                          onChange={(e) => setCmsDraft({ ...cmsDraft, allowStickers: e.target.checked })}
                          className="w-4 h-4 accent-[#0284C7]"
                        />
                      </label>
                    </div>

                    <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-4">
                      <div className="text-xs font-bold text-[#102A43] dark:text-white uppercase tracking-wider">
                        Organization Governance &amp; Defaults
                      </div>
                      <div className="grid sm:grid-cols-2 gap-4">
                        <div>
                          <label className="block text-xs font-semibold mb-1.5 text-[#102A43] dark:text-slate-200">
                            Organization Name
                          </label>
                          <input
                            type="text"
                            value={cmsDraft.orgName || ''}
                            onChange={(e) => setCmsDraft({ ...cmsDraft, orgName: e.target.value })}
                            placeholder={cmsDraft.appName}
                            className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-[#0B1929] text-sm text-[#102A43] dark:text-white"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-semibold mb-1.5 text-[#102A43] dark:text-slate-200">
                            Default Disappearing Messages Timer
                          </label>
                          <select
                            value={cmsDraft.defaultDisappearingSec ?? 0}
                            onChange={(e) =>
                              setCmsDraft({ ...cmsDraft, defaultDisappearingSec: Number(e.target.value) })
                            }
                            className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-[#0B1929] text-sm text-[#102A43] dark:text-white"
                          >
                            <option value={0}>Off</option>
                            <option value={86400}>24 Hours</option>
                            <option value={604800}>7 Days</option>
                            <option value={7776000}>90 Days</option>
                          </select>
                        </div>
                      </div>
                      <div>
                        <label className="block text-xs font-semibold mb-1.5 text-[#102A43] dark:text-slate-200">
                          Organization Compliance &amp; Messaging Notice
                        </label>
                        <textarea
                          rows={2}
                          value={cmsDraft.orgComplianceNotice || ''}
                          onChange={(e) => setCmsDraft({ ...cmsDraft, orgComplianceNotice: e.target.value })}
                          placeholder="Optional compliance or workplace policy banner shown to members..."
                          className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-[#0B1929] text-sm text-[#102A43] dark:text-white"
                        />
                      </div>
                    </div>

                    <div className="grid sm:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-semibold mb-1.5">Max Upload Size (MB)</label>
                        <input
                          type="number"
                          min={1}
                          max={100}
                          value={cmsDraft.maxUploadMb}
                          onChange={(e) => setCmsDraft({ ...cmsDraft, maxUploadMb: Number(e.target.value) })}
                          className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-[#0B1929] text-sm font-mono-tabular"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold mb-1.5">Message Rate Limit / Min</label>
                        <input
                          type="number"
                          min={5}
                          max={300}
                          value={cmsDraft.spamRateLimitPerMin}
                          onChange={(e) => setCmsDraft({ ...cmsDraft, spamRateLimitPerMin: Number(e.target.value) })}
                          className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-[#0B1929] text-sm font-mono-tabular"
                        />
                      </div>
                    </div>

                    <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-4">
                      <div className="text-xs font-bold text-[#102A43] dark:text-white uppercase tracking-wider">
                        Maintenance Lock &amp; Admin Portal Access
                      </div>
                      <div>
                        <label className="block text-xs font-semibold mb-1.5 text-[#102A43] dark:text-slate-200">
                          Maintenance Lock Headline
                        </label>
                        <input
                          type="text"
                          value={cmsDraft.maintenanceTitle || ''}
                          onChange={(e) => setCmsDraft({ ...cmsDraft, maintenanceTitle: e.target.value })}
                          placeholder={`${cmsDraft.appName || 'MEET YOU'} is Under Maintenance`}
                          className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-[#0B1929] text-sm text-[#102A43] dark:text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold mb-1.5 text-[#102A43] dark:text-slate-200">
                          Maintenance Notice Message
                        </label>
                        <input
                          type="text"
                          value={cmsDraft.maintenanceMessage}
                          onChange={(e) => setCmsDraft({ ...cmsDraft, maintenanceMessage: e.target.value })}
                          className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-[#0B1929] text-sm text-[#102A43] dark:text-white"
                        />
                      </div>
                      <div className="grid sm:grid-cols-2 gap-4">
                        <div>
                          <label className="block text-xs font-semibold mb-1.5 text-[#102A43] dark:text-slate-200">
                            Admin Portal Secret Tap Count
                          </label>
                          <input
                            type="number"
                            min={3}
                            max={50}
                            value={cmsDraft.adminSecretTapCount ?? 15}
                            onChange={(e) =>
                              setCmsDraft({
                                ...cmsDraft,
                                adminSecretTapCount: Math.max(3, Math.min(50, Number(e.target.value) || 15)),
                              })
                            }
                            className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-[#0B1929] text-sm font-mono-tabular text-[#102A43] dark:text-white"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-semibold mb-1.5 text-[#102A43] dark:text-slate-200">
                            Admin Portal Secret Tap Target
                          </label>
                          <select
                            value={cmsDraft.adminSecretTapTarget || 'app_name'}
                            onChange={(e) =>
                              setCmsDraft({
                                ...cmsDraft,
                                adminSecretTapTarget: e.target.value as SiteConfig['adminSecretTapTarget'],
                              })
                            }
                            className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-[#0B1929] text-sm text-[#102A43] dark:text-white"
                          >
                            <option value="app_name">App Name</option>
                            <option value="logo">App Logo</option>
                            <option value="headline">Headline / Tagline</option>
                            <option value="maintenance_badge">Maintenance Badge</option>
                            <option value="footer">Footer Text</option>
                          </select>
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {cmsSubTab === 'json' && (
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="font-display font-bold text-sm text-[#102A43] dark:text-white">
                          Supreme God-Mode Raw SiteConfig JSON Editor
                        </h3>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          Directly edit every single property of the website configuration in one place and push live instantly.
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            try {
                              const formatted = JSON.stringify(JSON.parse(rawConfigJson), null, 2);
                              setRawConfigJson(formatted);
                              flash('Formatted JSON.');
                            } catch {
                              setError('Cannot format: JSON syntax error.');
                            }
                          }}
                          className="min-h-[36px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-[#102A43] dark:text-white"
                        >
                          Format JSON
                        </button>
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => void handleApplyRawJson()}
                          className="min-h-[36px] px-4 rounded-xl bg-[#0284C7] hover:bg-[#0369A1] text-white text-xs font-semibold flex items-center gap-1.5"
                        >
                          <Save className="w-3.5 h-3.5" />
                          <span>Apply JSON Live</span>
                        </button>
                      </div>
                    </div>

                    <textarea
                      rows={18}
                      value={rawConfigJson}
                      onChange={(e) => setRawConfigJson(e.target.value)}
                      spellCheck={false}
                      className="w-full p-4 rounded-2xl border border-slate-200 dark:border-slate-700 bg-[#0B1929] text-sky-200 font-mono text-xs leading-relaxed focus:outline-none focus:ring-2 focus:ring-[#0284C7]"
                    />

                    <div className="p-4 rounded-2xl bg-red-50/70 dark:bg-red-950/30 border border-red-200 dark:border-red-900/50 flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <div className="text-xs font-bold text-red-700 dark:text-red-300">
                          Factory Reset Website Configuration
                        </div>
                        <div className="text-[11px] text-red-600/90 dark:text-red-300/80">
                          Restores app name, colors, chat defaults, Official Account texts, FAQ, and toggles to clean factory defaults without deleting users or chats.
                        </div>
                      </div>
                      {confirmResetSite ? (
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setConfirmResetSite(false)}
                            className="min-h-[36px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => void handleResetSiteDefaults()}
                            className="min-h-[36px] px-3.5 rounded-xl bg-red-600 text-white text-xs font-bold"
                          >
                            {saving ? 'Resetting...' : 'Confirm Factory Reset'}
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmResetSite(true)}
                          className="min-h-[36px] px-3.5 rounded-xl bg-red-600/90 hover:bg-red-600 text-white text-xs font-semibold flex items-center gap-1.5"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>Reset Website to Defaults</span>
                        </button>
                      )}
                    </div>
                  </div>
                )}

                <div className="pt-2 flex items-center justify-end gap-3 border-t border-slate-100 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => setCmsDraft(siteConfig)}
                    className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300"
                  >
                    Reset Changes
                  </button>
                  <button
                    type="submit"
                    disabled={saving}
                    className="min-h-[44px] px-5 py-2 rounded-xl bg-[#0284C7] hover:bg-[#0369A1] text-white text-xs font-semibold flex items-center gap-2"
                  >
                    <Save className="w-4 h-4" />
                    <span>{saving ? 'Saving...' : 'Save & Publish Website'}</span>
                  </button>
                </div>
              </div>
            </form>
          )}

          {/* MODERATION & REPORTS */}
          {section === 'moderation' && (
            <div className="space-y-4">
              <div className="p-4 rounded-2xl bg-[#EAF7FC] dark:bg-[#16324F] text-xs text-[#102A43] dark:text-[#87CEEB] flex items-center gap-2.5">
                <Lock className="w-4 h-4 shrink-0" />
                <span>
                  Moderation reviews user-submitted reports and excerpts across chats, groups, and profiles.
                </span>
              </div>

              <div className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-slate-800 rounded-2xl divide-y divide-slate-100 dark:divide-slate-800">
                {reports.length === 0 ? (
                  <div className="p-10 text-center text-xs text-slate-500 dark:text-slate-400">
                    No abuse reports submitted.
                  </div>
                ) : (
                  reports.map((r) => (
                    <div key={r.id} className="p-4 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="text-sm font-semibold text-[#102A43] dark:text-white">
                          [{r.targetType.toUpperCase()}] {r.targetLabel || r.targetId} — {r.reason}
                        </div>
                        <span className="text-xs font-mono-tabular uppercase text-[#0284C7] dark:text-[#87CEEB]">
                          {r.status}
                        </span>
                      </div>
                      {r.details && <p className="text-xs text-slate-600 dark:text-slate-300">{r.details}</p>}
                      {r.reportedExcerpt && (
                        <div className="p-2.5 rounded-xl bg-[#F4F6F8] dark:bg-[#0B1929] text-xs text-slate-600 dark:text-slate-300">
                          Excerpt: &ldquo;{r.reportedExcerpt}&rdquo;
                        </div>
                      )}
                      <input
                        type="text"
                        value={reportNotes[r.id] ?? r.resolutionNote ?? ''}
                        onChange={(e) => setReportNotes((prev) => ({ ...prev, [r.id]: e.target.value }))}
                        placeholder="Optional resolution note..."
                        className="w-full min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-[#0B1929] text-xs"
                      />
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void handleUpdateReport(r, 'reviewing')}
                          className="min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold"
                        >
                          Mark Reviewing
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleUpdateReport(r, 'resolved')}
                          className="min-h-[38px] px-3 py-1.5 rounded-xl bg-emerald-600 text-white text-xs font-semibold"
                        >
                          Resolve
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleUpdateReport(r, 'dismissed')}
                          className="min-h-[38px] px-3 py-1.5 rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold"
                        >
                          Dismiss
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {/* OFFICIAL MEET YOU ACCOUNT & PLATFORM NOTICES */}
          {section === 'announcements' && (
            <div className="space-y-6">
              {/* Dedicated Admin-Only Official MEET YOU Account Console */}
              <div className="bg-white dark:bg-[#102A43] border-2 border-[#0284C7]/40 dark:border-[#87CEEB]/30 rounded-2xl p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div className="flex items-center gap-3 min-w-0">
                    <Avatar
                      src={officialSummary?.account?.photoURL || siteConfig.logoUrl}
                      name={officialSummary?.account?.displayName || siteConfig.appName}
                      size="lg"
                      online
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <h2 className="font-display font-bold text-base text-[#102A43] dark:text-white truncate">
                          {officialSummary?.account?.displayName || siteConfig.appName} (Official Account)
                        </h2>
                        <BadgeCheck className="w-4.5 h-4.5 text-[#0284C7] dark:text-[#87CEEB] shrink-0" />
                      </div>
                      <div className="text-xs font-mono-tabular text-[#0284C7] dark:text-[#87CEEB]">
                        1000 000 000 · @meetyou · Admin-Only Access
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                        Protected system account ({officialSummary?.activeRecipientCount ?? Math.max(0, users.length - 1)} active users, {officialSummary?.totalDirectChats ?? 0} official DM threads). Regular users cannot sign into this account.
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => void handleToggleGlobalOfficialReplies()}
                      className={`min-h-[42px] px-3.5 py-2 rounded-xl border text-xs font-semibold flex items-center gap-2 ${
                        (officialSummary?.allowOfficialUserMessages ?? siteConfig.allowOfficialUserMessages ?? true)
                          ? 'border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300'
                          : 'border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-950/30 text-red-700 dark:text-red-300'
                      }`}
                    >
                      <ShieldCheck className="w-4 h-4" />
                      <span>
                        {(officialSummary?.allowOfficialUserMessages ?? siteConfig.allowOfficialUserMessages ?? true)
                          ? 'User Replies: Allowed'
                          : 'User Replies: Blocked'}
                      </span>
                    </button>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => void handleEnterOfficialAccount()}
                      className="min-h-[42px] px-4 py-2 rounded-xl bg-[#102A43] dark:bg-[#87CEEB] text-white dark:text-[#102A43] text-xs font-bold flex items-center gap-2 hover:opacity-95 shrink-0"
                    >
                      <LogIn className="w-4 h-4" />
                      <span>Enter Official {siteConfig.appName} Account</span>
                    </button>
                  </div>
                </div>

                {/* Official Account Display, Avatar, Notice Banner & Bio Customizer */}
                <form
                  onSubmit={handleSaveOfficialProfile}
                  className="space-y-3 pt-3 border-t border-slate-100 dark:border-slate-800"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="text-xs font-bold text-[#102A43] dark:text-white">
                        Official Account Display &amp; Notice Card Customizer
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Customize the verified Official pill header, avatar, top notice card, &ldquo;Learn more&rdquo; link, and bio shown inside every user&apos;s Official chat.
                      </p>
                    </div>
                  </div>

                  <div className="grid sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
                        Official Display Name
                      </label>
                      <input
                        type="text"
                        value={cmsDraft.officialDisplayName ?? ''}
                        onChange={(e) => setCmsDraft({ ...cmsDraft, officialDisplayName: e.target.value })}
                        placeholder={cmsDraft.appName || 'MEET YOU'}
                        className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-[#0B1929] text-xs text-[#102A43] dark:text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
                        Header Subtitle
                      </label>
                      <input
                        type="text"
                        value={cmsDraft.officialSubtitle ?? ''}
                        onChange={(e) => setCmsDraft({ ...cmsDraft, officialSubtitle: e.target.value })}
                        placeholder={`Official ${cmsDraft.appName} account`}
                        className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-[#0B1929] text-xs text-[#102A43] dark:text-white"
                      />
                    </div>
                  </div>

                  <div className="grid sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
                        Official Avatar Photo (Upload or URL)
                      </label>
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={cmsDraft.officialAvatarUrl ?? ''}
                          onChange={(e) => setCmsDraft({ ...cmsDraft, officialAvatarUrl: e.target.value })}
                          placeholder="Leave empty to use Website Logo"
                          className="flex-1 min-w-0 min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-[#0B1929] text-xs font-mono-tabular text-[#102A43] dark:text-white"
                        />
                        <input
                          ref={officialAvatarInputRef}
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={async (e) => {
                            const file = e.target.files?.[0];
                            e.target.value = '';
                            if (!file) return;
                            setOfficialAvatarUploading(true);
                            setError(null);
                            try {
                              const uploaded = await uploadMediaFile(file, file.name);
                              setCmsDraft((prev) => ({ ...prev, officialAvatarUrl: uploaded.mediaUrl }));
                              flash('Official avatar uploaded — click "Save Official Profile" to publish.');
                            } catch (err) {
                              setError(err instanceof Error ? err.message : 'Unable to upload official avatar.');
                            } finally {
                              setOfficialAvatarUploading(false);
                            }
                          }}
                        />
                        <button
                          type="button"
                          disabled={officialAvatarUploading}
                          onClick={() => officialAvatarInputRef.current?.click()}
                          className="min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-[#0B1929] text-xs font-semibold text-[#102A43] dark:text-[#87CEEB] flex items-center gap-1 shrink-0"
                        >
                          <Upload className="w-3.5 h-3.5" />
                          <span>{officialAvatarUploading ? '...' : 'Upload'}</span>
                        </button>
                      </div>
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
                        Official Bio
                      </label>
                      <input
                        type="text"
                        value={cmsDraft.officialBio ?? ''}
                        onChange={(e) => setCmsDraft({ ...cmsDraft, officialBio: e.target.value })}
                        placeholder="Verified platform updates, releases, and announcements."
                        className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-[#0B1929] text-xs text-[#102A43] dark:text-white"
                      />
                    </div>
                  </div>

                  <div className="grid sm:grid-cols-3 gap-3">
                    <div className="sm:col-span-2">
                      <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
                        Top Notice Card Text
                      </label>
                      <input
                        type="text"
                        value={cmsDraft.officialNoticeText ?? ''}
                        onChange={(e) => setCmsDraft({ ...cmsDraft, officialNoticeText: e.target.value })}
                        placeholder={`This is an official account of ${cmsDraft.appName}.`}
                        className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-[#0B1929] text-xs text-[#102A43] dark:text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
                        Learn More Link Label
                      </label>
                      <input
                        type="text"
                        value={cmsDraft.officialLearnMoreText ?? ''}
                        onChange={(e) => setCmsDraft({ ...cmsDraft, officialLearnMoreText: e.target.value })}
                        placeholder="Learn more"
                        className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-[#0B1929] text-xs text-[#102A43] dark:text-white"
                      />
                    </div>
                  </div>

                  <div className="grid sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
                        Welcome Card Title
                      </label>
                      <input
                        type="text"
                        value={cmsDraft.officialWelcomeTitle ?? ''}
                        onChange={(e) => setCmsDraft({ ...cmsDraft, officialWelcomeTitle: e.target.value })}
                        placeholder={`Official ${cmsDraft.appName} Chat`}
                        className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-[#0B1929] text-xs text-[#102A43] dark:text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
                        Official Website / Banner Link
                      </label>
                      <input
                        type="text"
                        value={cmsDraft.officialBannerLink ?? ''}
                        onChange={(e) => setCmsDraft({ ...cmsDraft, officialBannerLink: e.target.value })}
                        placeholder="https://... shown in Official Account Info"
                        className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-[#0B1929] text-xs font-mono-tabular text-[#102A43] dark:text-white"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
                      Official Welcome Card Message
                    </label>
                    <textarea
                      rows={2}
                      value={cmsDraft.officialWelcomeBody ?? ''}
                      onChange={(e) => setCmsDraft({ ...cmsDraft, officialWelcomeBody: e.target.value })}
                      placeholder="Welcome copy shown inside Official chat and info panel..."
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-[#0B1929] text-xs text-[#102A43] dark:text-white"
                    />
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex-1 min-w-[220px] flex items-center gap-2 px-3 min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-[#0B1929]">
                      <Link2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <input
                        type="text"
                        value={cmsDraft.officialLearnMoreUrl ?? ''}
                        onChange={(e) => setCmsDraft({ ...cmsDraft, officialLearnMoreUrl: e.target.value })}
                        placeholder="Optional URL for Learn more link (leave empty to open Platform FAQ)"
                        className="flex-1 bg-transparent text-xs font-mono-tabular text-[#102A43] dark:text-white focus:outline-none"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={savingOfficialProfile}
                      className="min-h-[40px] px-4 rounded-xl bg-[#0284C7] hover:bg-[#0369A1] text-white text-xs font-semibold flex items-center gap-1.5 disabled:opacity-60"
                    >
                      <Save className="w-3.5 h-3.5" />
                      <span>{savingOfficialProfile ? 'Saving...' : 'Save Official Profile'}</span>
                    </button>
                  </div>
                </form>

                {/* Rich Official Drop Composer */}
                <form onSubmit={handleOfficialMessageAll} className="space-y-3 pt-3 border-t border-slate-100 dark:border-slate-800">
                  <label className="block text-xs font-bold text-[#102A43] dark:text-white">
                    Send Rich Official Card Drop to All Users (Existing &amp; New Registrations — Headline, Text, Media &amp; CTA)
                  </label>
                  <input
                    type="text"
                    value={officialDropTitle}
                    onChange={(e) => setOfficialDropTitle(e.target.value)}
                    placeholder="Optional Bold Headline (e.g. Talk as long as you want for free)"
                    className="w-full min-h-[40px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-[#0B1929] text-sm font-semibold text-[#102A43] dark:text-white placeholder:text-slate-400"
                  />
                  <textarea
                    rows={3}
                    value={officialMsgText}
                    onChange={(e) => setOfficialMsgText(e.target.value)}
                    placeholder={`Write a verified message or caption from ${siteConfig.officialDisplayName || siteConfig.appName} to appear in every existing and newly registered user's Chats list...`}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-[#0B1929] text-sm text-[#102A43] dark:text-white placeholder:text-slate-400"
                  />
                  <div className="grid sm:grid-cols-2 gap-3">
                    <input
                      type="text"
                      value={officialCtaLabel}
                      onChange={(e) => setOfficialCtaLabel(e.target.value)}
                      placeholder="Optional Action Button Label (e.g. Get started)"
                      className="min-h-[40px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-[#0B1929] text-xs text-[#102A43] dark:text-white"
                    />
                    <input
                      type="text"
                      value={officialCtaUrl}
                      onChange={(e) => setOfficialCtaUrl(e.target.value)}
                      placeholder="Optional Action URL (https://... or /)"
                      className="min-h-[40px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-[#0B1929] text-xs font-mono-tabular text-[#102A43] dark:text-white"
                    />
                  </div>
                  <input
                    ref={officialMediaInputRef}
                    type="file"
                    accept="image/*,video/*"
                    className="hidden"
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      if (!file) return;
                      setOfficialMediaUploading(true);
                      setError(null);
                      try {
                        const uploaded = await uploadMediaFile(file, file.name);
                        setOfficialMediaUrl(uploaded.mediaUrl);
                        setOfficialMediaType(file.type.startsWith('video/') ? 'video' : 'image');
                        flash('Media attached to Official Drop preview.');
                      } catch (err) {
                        setError(err instanceof Error ? err.message : 'Unable to upload official drop media.');
                      } finally {
                        setOfficialMediaUploading(false);
                      }
                    }}
                  />
                  {officialMediaUrl && (
                    <div className="p-3 rounded-xl bg-[#F4F6F8] dark:bg-[#0B1929] border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
                      {officialMediaType === 'video' ? (
                        <video src={officialMediaUrl} controls className="max-h-32 rounded-lg bg-black" />
                      ) : (
                        <img src={officialMediaUrl} alt="Official drop preview" className="max-h-32 rounded-lg object-cover" />
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setOfficialMediaUrl('');
                          setOfficialMediaType('');
                        }}
                        className="px-3 py-1.5 rounded-xl bg-red-50 dark:bg-red-950/40 text-red-600 dark:text-red-300 text-xs font-semibold shrink-0"
                      >
                        Remove Media
                      </button>
                    </div>
                  )}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={officialMediaUploading}
                        onClick={() => officialMediaInputRef.current?.click()}
                        className="min-h-[38px] px-3.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-[#0B1929] text-xs font-semibold text-[#102A43] dark:text-[#87CEEB] flex items-center gap-1.5"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        <span>{officialMediaUploading ? 'Uploading...' : 'Attach Photo / Video'}</span>
                      </button>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400">
                        Persisted globally until deleted.
                      </span>
                    </div>
                    <button
                      type="submit"
                      disabled={officialSending || officialMediaUploading || (!officialMsgText.trim() && !officialMediaUrl && !officialDropTitle.trim())}
                      className="min-h-[42px] px-5 py-2 rounded-xl bg-[#0284C7] hover:bg-[#0369A1] text-white text-xs font-semibold flex items-center gap-2 disabled:opacity-50"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>{officialSending ? 'Sending to All Users...' : `Send as ${siteConfig.officialDisplayName || siteConfig.appName} ✓`}</span>
                    </button>
                  </div>
                </form>

                {officialSummary?.broadcastDrops && officialSummary.broadcastDrops.length > 0 && (
                  <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                      Official Broadcast Drops ({officialSummary.broadcastDrops.length}) — Edit or Delete Everywhere
                    </div>
                    <input
                      ref={editDropMediaInputRef}
                      type="file"
                      accept="image/*,video/*"
                      className="hidden"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        e.target.value = '';
                        if (!file) return;
                        setEditDropMediaUploading(true);
                        setError(null);
                        try {
                          const uploaded = await uploadMediaFile(file, file.name);
                          setEditDropForm((prev) => ({
                            ...prev,
                            mediaUrl: uploaded.mediaUrl,
                            mediaType: file.type.startsWith('video/') ? 'video' : 'image',
                          }));
                          flash('Replaced media on Official drop editor.');
                        } catch (err) {
                          setError(err instanceof Error ? err.message : 'Unable to upload drop media.');
                        } finally {
                          setEditDropMediaUploading(false);
                        }
                      }}
                    />
                    <div className="max-h-96 overflow-y-auto space-y-2">
                      {officialSummary.broadcastDrops.map((drop) => {
                        const isEditing = editingDropId === drop.id;
                        return (
                          <div
                            key={drop.id}
                            className="text-xs px-3 py-2.5 rounded-xl bg-[#F4F6F8] dark:bg-[#0B1929] border border-slate-200/70 dark:border-slate-800 space-y-2.5"
                          >
                            {isEditing ? (
                              <div className="space-y-2.5">
                                <input
                                  type="text"
                                  value={editDropForm.title}
                                  onChange={(e) => setEditDropForm({ ...editDropForm, title: e.target.value })}
                                  placeholder="Optional headline"
                                  className="w-full min-h-[36px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#102A43] text-xs font-semibold text-[#102A43] dark:text-white"
                                />
                                <textarea
                                  rows={2}
                                  value={editDropForm.text}
                                  onChange={(e) => setEditDropForm({ ...editDropForm, text: e.target.value })}
                                  placeholder="Drop message body..."
                                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#102A43] text-xs text-[#102A43] dark:text-white"
                                />
                                <div className="grid sm:grid-cols-2 gap-2">
                                  <input
                                    type="text"
                                    value={editDropForm.ctaLabel}
                                    onChange={(e) => setEditDropForm({ ...editDropForm, ctaLabel: e.target.value })}
                                    placeholder="CTA Button Label"
                                    className="min-h-[34px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#102A43] text-xs text-[#102A43] dark:text-white"
                                  />
                                  <input
                                    type="text"
                                    value={editDropForm.ctaUrl}
                                    onChange={(e) => setEditDropForm({ ...editDropForm, ctaUrl: e.target.value })}
                                    placeholder="CTA URL"
                                    className="min-h-[34px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#102A43] text-xs font-mono-tabular text-[#102A43] dark:text-white"
                                  />
                                </div>
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div className="flex items-center gap-2">
                                    <button
                                      type="button"
                                      disabled={editDropMediaUploading}
                                      onClick={() => editDropMediaInputRef.current?.click()}
                                      className="min-h-[32px] px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#102A43] text-[11px] font-semibold flex items-center gap-1"
                                    >
                                      <Upload className="w-3 h-3" />
                                      <span>{editDropMediaUploading ? 'Uploading...' : editDropForm.mediaUrl ? 'Replace Media' : 'Add Media'}</span>
                                    </button>
                                    {editDropForm.mediaUrl && (
                                      <button
                                        type="button"
                                        onClick={() => setEditDropForm({ ...editDropForm, mediaUrl: '', mediaType: '' })}
                                        className="min-h-[32px] px-2.5 py-1 rounded-lg bg-red-50 dark:bg-red-950/40 text-red-600 dark:text-red-300 text-[11px] font-semibold"
                                      >
                                        Clear Media
                                      </button>
                                    )}
                                  </div>
                                  <div className="flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => setEditingDropId(null)}
                                      className="min-h-[32px] px-3 py-1 rounded-lg border border-slate-300 dark:border-slate-700 text-[11px] font-semibold"
                                    >
                                      Cancel
                                    </button>
                                    <button
                                      type="button"
                                      disabled={savingEditDrop || editDropMediaUploading}
                                      onClick={() => void handleSaveEditedDrop(drop.id)}
                                      className="min-h-[32px] px-3 py-1 rounded-lg bg-[#0284C7] text-white text-[11px] font-semibold flex items-center gap-1 disabled:opacity-50"
                                    >
                                      <Save className="w-3 h-3" />
                                      <span>{savingEditDrop ? 'Saving...' : 'Save Drop'}</span>
                                    </button>
                                  </div>
                                </div>
                              </div>
                            ) : (
                              <div className="flex items-start justify-between gap-3">
                                <div className="flex items-start gap-2.5 min-w-0 flex-1">
                                  {drop.mediaUrl &&
                                    (drop.mediaType === 'video' ? (
                                      <video src={drop.mediaUrl} muted playsInline className="w-12 h-12 rounded-lg object-cover bg-black shrink-0" />
                                    ) : (
                                      <img src={drop.mediaUrl} alt="" className="w-12 h-12 rounded-lg object-cover shrink-0" />
                                    ))}
                                  <div className="min-w-0 flex-1">
                                    {drop.title && (
                                      <div className="font-bold text-[#102A43] dark:text-white truncate">{drop.title}</div>
                                    )}
                                    <div className="text-[#102A43] dark:text-slate-100 break-words">
                                      {drop.text || (drop.mediaType === 'video' ? 'Official Video Drop' : 'Official Photo Drop')}
                                    </div>
                                    {drop.ctaLabel && (
                                      <div className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 mt-0.5">
                                        CTA: {drop.ctaLabel} {drop.ctaUrl ? `(${drop.ctaUrl})` : ''}
                                      </div>
                                    )}
                                    <div className="text-[10px] font-mono-tabular text-slate-400 mt-0.5">
                                      {formatTimestampShort(drop.createdAt)} · Visible to all &amp; new users
                                    </div>
                                  </div>
                                </div>
                                <div className="flex items-center gap-1.5 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingDropId(drop.id);
                                      setEditDropForm({
                                        title: drop.title || '',
                                        text: drop.text || '',
                                        mediaUrl: drop.mediaUrl || '',
                                        mediaType: (drop.mediaType as 'image' | 'video' | undefined) || '',
                                        ctaLabel: drop.ctaLabel || '',
                                        ctaUrl: drop.ctaUrl || '',
                                      });
                                    }}
                                    className="min-h-[32px] px-2.5 py-1 rounded-lg bg-[#EAF7FC] dark:bg-[#16324F] text-[#0284C7] dark:text-[#87CEEB] text-[11px] font-semibold flex items-center gap-1"
                                  >
                                    <Edit3 className="w-3 h-3" />
                                    <span>Edit</span>
                                  </button>
                                  <button
                                    type="button"
                                    disabled={deletingDropId === drop.id}
                                    onClick={() => void handleDeleteOfficialDrop(drop.id)}
                                    className="min-h-[32px] px-2.5 py-1 rounded-lg bg-red-50 dark:bg-red-950/40 text-red-600 dark:text-red-300 text-[11px] font-semibold flex items-center gap-1 disabled:opacity-50"
                                  >
                                    <Trash2 className="w-3 h-3" />
                                    <span>{deletingDropId === drop.id ? 'Removing...' : 'Delete'}</span>
                                  </button>
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {officialSummary && officialSummary.recentDispatches.length > 0 && (
                  <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-1.5">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                      Recent Official DMs (Tap to Edit / Delete Messages)
                    </div>
                    <div className="max-h-40 overflow-y-auto space-y-1">
                      {officialSummary.recentDispatches.slice(0, 8).map((d) => (
                        <div
                          key={d.id}
                          className="flex items-center justify-between gap-2 text-xs px-3 py-1.5 rounded-lg bg-[#F4F6F8] dark:bg-[#0B1929]"
                        >
                          <span className="truncate text-[#102A43] dark:text-slate-200">
                            <span className="font-semibold text-[#0284C7] dark:text-[#87CEEB]">To {d.recipientName}:</span> {d.text}
                          </span>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className="text-[10px] font-mono-tabular text-slate-400">
                              {formatTimestampShort(d.createdAt)}
                            </span>
                            {d.convId && (
                              <button
                                type="button"
                                onClick={() => void openInspectConv(d.convId)}
                                className="px-2 py-0.5 rounded-md bg-[#EAF7FC] dark:bg-[#16324F] text-[#0284C7] dark:text-[#87CEEB] text-[10px] font-semibold"
                              >
                                Edit / Read
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              <form
                onSubmit={handlePublishAnnouncement}
                className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4"
              >
                <h2 className="font-display font-bold text-sm text-[#102A43] dark:text-white">
                  Broadcast Platform Notice Banner
                </h2>
                <div className="grid sm:grid-cols-2 gap-3">
                  <input
                    type="text"
                    required
                    value={annTitle}
                    onChange={(e) => setAnnTitle(e.target.value)}
                    placeholder="Announcement title"
                    className="min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-[#0B1929] text-sm text-[#102A43] dark:text-white placeholder:text-slate-400"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      value={annType}
                      onChange={(e) => setAnnType(e.target.value as Announcement['type'])}
                      className="min-h-[44px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-[#0B1929] text-xs text-[#102A43] dark:text-white"
                    >
                      <option value="announcement">Announcement</option>
                      <option value="maintenance">Maintenance</option>
                      <option value="update">Platform Update</option>
                    </select>
                    <select
                      value={annTarget}
                      onChange={(e) => setAnnTarget(e.target.value as Announcement['targetAudience'])}
                      className="min-h-[44px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-[#0B1929] text-xs text-[#102A43] dark:text-white"
                    >
                      <option value="all">All Users</option>
                      <option value="verified">Verified Users</option>
                      <option value="admins">Admins Only</option>
                    </select>
                  </div>
                </div>
                <textarea
                  rows={3}
                  required
                  value={annBody}
                  onChange={(e) => setAnnBody(e.target.value)}
                  placeholder="Write announcement or notice..."
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-[#0B1929] text-sm text-[#102A43] dark:text-white placeholder:text-slate-400"
                />
                <button
                  type="submit"
                  disabled={saving}
                  className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#0284C7] hover:bg-[#0369A1] text-white text-xs font-semibold"
                >
                  {saving ? 'Publishing...' : 'Publish Platform Notice'}
                </button>
              </form>

              <div className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-slate-800 rounded-2xl divide-y divide-slate-100 dark:divide-slate-800">
                {announcements.length === 0 ? (
                  <div className="p-8 text-center text-xs text-slate-500">No announcements published yet.</div>
                ) : (
                  announcements.map((a) => (
                    <div key={a.id} className="p-4 flex items-start justify-between gap-3">
                      <div>
                        <div className="font-semibold text-sm text-[#102A43] dark:text-white">{a.title}</div>
                        <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">{a.body}</p>
                        <div className="text-[11px] font-mono-tabular text-slate-400 mt-1">
                          {a.type} · {a.targetAudience} · {formatTimestampShort(a.createdAt)}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleDeleteAnnouncement(a.id)}
                        className="min-h-[38px] px-3 py-1.5 rounded-xl text-xs text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 font-semibold shrink-0"
                      >
                        Remove
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {/* AUDIT LOGS */}
          {section === 'logs' && (
            <div className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
              <div className="flex items-center gap-2 font-display font-bold text-sm text-[#102A43] dark:text-white">
                <FileClock className="w-4 h-4 text-[#0284C7] dark:text-[#87CEEB]" />
                <span>Administrative Audit Logs ({auditLogs.length})</span>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[600px] overflow-y-auto">
                {auditLogs.length === 0 ? (
                  <div className="py-8 text-center text-xs text-slate-500">No audit entries recorded yet.</div>
                ) : (
                  auditLogs.map((log) => (
                    <div key={log.id} className="py-3 text-xs flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="font-mono-tabular font-semibold text-[#0284C7] dark:text-[#87CEEB]">
                          {log.action}
                        </span>
                        <span className="text-slate-600 dark:text-slate-300 ml-2">
                          {log.targetType}:{log.targetId}
                          {log.details ? ` — ${log.details}` : ''}
                        </span>
                      </div>
                      <span className="text-[11px] font-mono-tabular text-slate-400">
                        {log.actorEmail || log.actorUid} ({log.actorRole}) · {formatTimestampShort(log.createdAt) || 'Just now'}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* USER X-RAY MODAL */}
      {inspectingUser && (
        <div className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-3xl max-h-[90vh] overflow-y-auto bg-white dark:bg-[#102A43] border border-slate-200 dark:border-slate-700 rounded-2xl p-6 space-y-5">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <Avatar src={inspectingUser.user.photoURL} name={inspectingUser.user.displayName} size="lg" online={inspectingUser.user.isOnline} />
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="font-display font-bold text-lg text-[#102A43] dark:text-white">
                      {inspectingUser.user.displayName}
                    </h3>
                    {inspectingUser.user.verified && <BadgeCheck className="w-4 h-4 text-[#0284C7]" />}
                  </div>
                  <div className="text-xs font-mono-tabular text-[#0284C7] dark:text-[#87CEEB]">
                    {formatPrivateNumber(inspectingUser.user.privateNumber)} · @{inspectingUser.user.username}
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    Role: {inspectingUser.user.role} · Status: {inspectingUser.user.accountStatus} ·{' '}
                    {inspectingUser.user.hasPassword ? 'Password Protected' : 'Passwordless'}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2">
                {inspectingUser.user.uid !== currentUser.uid && (
                  <button
                    type="button"
                    onClick={() => void handleImpersonate(inspectingUser.user)}
                    className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-[#0284C7] hover:bg-[#0369A1] text-white text-xs font-semibold flex items-center gap-1.5"
                  >
                    <LogIn className="w-3.5 h-3.5" />
                    <span>Enter Account</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setInspectingUser(null)}
                  className="w-9 h-9 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center">
              {[
                { label: 'Chats', count: inspectingUser.chats.length },
                { label: 'Contacts', count: inspectingUser.contacts.length },
                { label: 'Calls', count: inspectingUser.calls.length },
                { label: 'Stickers', count: inspectingUser.stickers.length },
              ].map((stat) => (
                <div key={stat.label} className="p-3 rounded-xl bg-[#F4F6F8] dark:bg-[#0B1929]">
                  <div className="font-mono-tabular font-bold text-lg text-[#102A43] dark:text-white">{stat.count}</div>
                  <div className="text-[11px] text-slate-500">{stat.label}</div>
                </div>
              ))}
            </div>

            <div className="grid md:grid-cols-2 gap-4">
              <div className="p-4 rounded-xl bg-[#F8FAFC] dark:bg-[#0B1929] space-y-2">
                <div className="text-xs font-bold text-[#102A43] dark:text-white">
                  Active Chats ({inspectingUser.chats.length})
                </div>
                {inspectingUser.chats.length === 0 ? (
                  <p className="text-xs text-slate-400">No conversations.</p>
                ) : (
                  <div className="space-y-1.5 max-h-48 overflow-y-auto">
                    {inspectingUser.chats.map((ch) => (
                      <div key={ch.convId} className="flex items-center justify-between gap-2 text-xs py-1">
                        <div className="min-w-0">
                          <div className="font-semibold truncate text-[#102A43] dark:text-white">{ch.title}</div>
                          <div className="text-[11px] text-slate-500 truncate">{ch.lastMessageText || 'No messages'}</div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setInspectingUser(null);
                            void openInspectConv(ch.convId);
                          }}
                          className="px-2 py-1 rounded-lg bg-[#EAF7FC] dark:bg-[#16324F] text-[#0284C7] dark:text-[#87CEEB] text-[11px] font-semibold shrink-0"
                        >
                          Read
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="p-4 rounded-xl bg-[#F8FAFC] dark:bg-[#0B1929] space-y-2">
                <div className="text-xs font-bold text-[#102A43] dark:text-white">
                  Saved Contacts ({inspectingUser.contacts.length}) &amp; Blocked ({inspectingUser.blocked.length})
                </div>
                {inspectingUser.contacts.length === 0 && inspectingUser.blocked.length === 0 ? (
                  <p className="text-xs text-slate-400">None saved.</p>
                ) : (
                  <div className="space-y-1 max-h-48 overflow-y-auto text-xs">
                    {inspectingUser.contacts.map((ct) => (
                      <div key={ct.contactUid} className="flex justify-between py-0.5">
                        <span className="font-medium text-[#102A43] dark:text-white">{ct.displayName}</span>
                        <span className="font-mono-tabular text-slate-400">{formatPrivateNumber(ct.privateNumber)}</span>
                      </div>
                    ))}
                    {inspectingUser.blocked.map((b) => (
                      <div key={b.blockedUid} className="flex justify-between py-0.5 text-red-500">
                        <span>Blocked: {b.blockedName || b.blockedUid}</span>
                        <span>{b.reason || 'Blocked'}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* CONVERSATION MESSAGE INSPECTOR MODAL */}
      {inspectingConv && (
        <div className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-2xl h-[85vh] flex flex-col bg-white dark:bg-[#102A43] border border-slate-200 dark:border-slate-700 rounded-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0">
              <div className="min-w-0">
                <h3 className="font-display font-bold text-base text-[#102A43] dark:text-white truncate">
                  {inspectingConv.conversation.title ||
                    inspectingConv.members.map((m) => m.displayName).join(' & ') ||
                    inspectingConv.conversation.id}
                </h3>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  {inspectingConv.conversation.type.toUpperCase()} · {inspectingConv.messages.length} message(s) ·{' '}
                  {inspectingConv.members.map((m) => `${m.displayName} (${m.privateNumber || ''})`).join(', ')}
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => void handleOpenLiveConv(inspectingConv.conversation.id)}
                  className="min-h-[34px] px-3 py-1 rounded-xl bg-[#0284C7] text-white text-xs font-semibold flex items-center gap-1"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Open Live</span>
                </button>
                <button
                  type="button"
                  onClick={handleExportTranscript}
                  className="min-h-[34px] px-3 py-1 rounded-xl bg-[#EAF7FC] dark:bg-[#16324F] text-[#0284C7] dark:text-[#87CEEB] text-xs font-semibold"
                >
                  Export
                </button>
                <button
                  type="button"
                  onClick={() => setInspectingConv(null)}
                  className="w-9 h-9 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {inspectingConv.pendingMembers && inspectingConv.pendingMembers.length > 0 && (
              <div className="px-4 py-3 bg-[#EAF7FC] dark:bg-[#16324F] border-b border-slate-200 dark:border-slate-800 space-y-2 shrink-0">
                <div className="text-xs font-bold text-[#102A43] dark:text-white">
                  Pending Group Join Requests ({inspectingConv.pendingMembers.length})
                </div>
                <div className="space-y-1.5 max-h-28 overflow-y-auto">
                  {inspectingConv.pendingMembers.map((pm) => (
                    <div key={pm.uid} className="flex items-center justify-between gap-2 text-xs">
                      <span className="text-[#102A43] dark:text-white truncate">
                        {pm.displayName} ({formatPrivateNumber(pm.privateNumber)})
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void handleAdminPendingMember(inspectingConv.conversation.id, 'approve', pm.uid)}
                          className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white font-semibold text-[11px]"
                        >
                          Approve
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleAdminPendingMember(inspectingConv.conversation.id, 'decline', pm.uid)}
                          className="px-2.5 py-1 rounded-lg bg-red-600 text-white font-semibold text-[11px]"
                        >
                          Decline
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="flex-1 overflow-y-auto p-4 space-y-2.5 bg-[#F8FAFC] dark:bg-[#0B1929]">
              {inspectingConv.messages.length === 0 ? (
                <div className="py-12 text-center text-xs text-slate-400">
                  No messages stored in this conversation yet.
                </div>
              ) : (
                inspectingConv.messages.map((m) => (
                  <div
                    key={m.id}
                    className="p-3 rounded-xl bg-white dark:bg-[#102A43] border border-slate-200 dark:border-slate-800 flex items-start justify-between gap-3"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 text-xs">
                        <span className="font-bold text-[#0284C7] dark:text-[#87CEEB]">
                          {m.senderName || m.senderId}
                        </span>
                        <span className="text-[10px] font-mono-tabular uppercase px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500">
                          {m.type}
                        </span>
                        <span className="text-[10px] font-mono-tabular text-slate-400">
                          {formatTimestampShort(m.createdAt)}
                        </span>
                      </div>

                      {m.deletedForAll ? (
                        <p className="text-xs italic text-slate-400 mt-1">Deleted message</p>
                      ) : m.type === 'sticker' && m.mediaUrl ? (
                        <div className="mt-1.5 flex items-center gap-2">
                          {isVideoUrl(m.mediaUrl) ? (
                            <video src={m.mediaUrl} autoPlay loop muted playsInline className="w-16 h-16 object-contain rounded-lg" />
                          ) : (
                            <img src={m.mediaUrl} alt={m.stickerName || 'Sticker'} className="w-16 h-16 object-contain" />
                          )}
                          <span className="text-xs text-slate-500">{m.stickerName}</span>
                        </div>
                      ) : m.type === 'video' && m.mediaUrl ? (
                        <div className="mt-1.5 space-y-1">
                          <video src={m.mediaUrl} controls playsInline className="max-h-40 rounded-lg bg-black" />
                          {m.text && <p className="text-xs text-[#102A43] dark:text-slate-200">{m.text}</p>}
                        </div>
                      ) : m.type === 'image' && m.mediaUrl ? (
                        <div className="mt-1.5 space-y-1">
                          <img src={m.mediaUrl} alt="" className="max-h-36 rounded-lg object-cover" />
                          {m.text && <p className="text-xs text-[#102A43] dark:text-slate-200">{m.text}</p>}
                        </div>
                      ) : (
                        <p className="text-xs text-[#102A43] dark:text-slate-200 mt-1 break-words">
                          {m.text || (m.e2ee ? '[End-to-End Encrypted Ciphertext Payload]' : m.mediaName || 'Attachment')}
                        </p>
                      )}
                      {editingMsgId === m.id && (
                        <div className="mt-2 flex flex-wrap items-center gap-2">
                          <input
                            type="text"
                            value={editMsgText}
                            onChange={(e) => setEditMsgText(e.target.value)}
                            placeholder="Edit message text..."
                            className="flex-1 min-w-[180px] min-h-[34px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-[#0B1929] text-xs text-[#102A43] dark:text-white"
                          />
                          <button
                            type="button"
                            disabled={savingEditMsg}
                            onClick={() => void handleAdminEditMsg(inspectingConv.conversation.id, m.id)}
                            className="min-h-[34px] px-3 rounded-lg bg-[#0284C7] text-white text-[11px] font-semibold"
                          >
                            {savingEditMsg ? 'Saving...' : 'Save'}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingMsgId(null);
                              setEditMsgText('');
                            }}
                            className="min-h-[34px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] font-semibold"
                          >
                            Cancel
                          </button>
                        </div>
                      )}
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      {!m.deletedForAll && (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingMsgId(m.id);
                            setEditMsgText(m.text || '');
                          }}
                          title="Edit message text"
                          className="p-2 rounded-lg text-[#0284C7] dark:text-[#87CEEB] hover:bg-[#EAF7FC] dark:hover:bg-[#16324F]"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void handleAdminDeleteMsg(inspectingConv.conversation.id, m.id)}
                        title="Delete message permanently"
                        className="p-2 rounded-lg text-red-500 hover:bg-red-50 dark:hover:bg-red-950/40 shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>

            <form
              onSubmit={handleInjectMessage}
              className="p-3.5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-[#102A43] flex flex-wrap items-center gap-2 shrink-0"
            >
              <select
                value={injectType}
                onChange={(e) => setInjectType(e.target.value as 'text' | 'system')}
                className="min-h-[40px] px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-[#0B1929] text-xs font-semibold"
              >
                <option value="text">Post as Founder</option>
                <option value="system">System Notice</option>
              </select>
              <input
                type="text"
                value={injectText}
                onChange={(e) => setInjectText(e.target.value)}
                placeholder="Write a message directly into this conversation..."
                className="flex-1 min-w-[180px] min-h-[40px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-[#0B1929] text-xs text-[#102A43] dark:text-white"
              />
              <button
                type="submit"
                disabled={saving || !injectText.trim()}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-[#0284C7] hover:bg-[#0369A1] text-white text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Send</span>
              </button>
            </form>
          </div>
        </div>
      )}

      {/* EDIT ACCOUNT MODAL */}
      {editingUser && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-xl max-h-[90vh] overflow-y-auto bg-white dark:bg-[#102A43] border border-slate-200 dark:border-slate-700 rounded-2xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display font-bold text-lg text-[#102A43] dark:text-white">
                Edit Account: {editingUser.displayName}
              </h3>
              <button
                type="button"
                onClick={() => setEditingUser(null)}
                className="w-10 h-10 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveEditedUser} className="space-y-4">
              <div className="flex items-center gap-4">
                <Avatar src={editForm.photoURL} name={editForm.displayName || 'User'} size="lg" />
                <div className="flex-1 space-y-2">
                  <input
                    ref={avatarInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void handleUploadUserAvatar(f);
                    }}
                  />
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => avatarInputRef.current?.click()}
                      className="min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold flex items-center gap-1.5"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      <span>Upload Photo</span>
                    </button>
                    {editForm.photoURL && (
                      <button
                        type="button"
                        onClick={() => setEditForm({ ...editForm, photoURL: '' })}
                        className="min-h-[38px] px-3 py-1.5 rounded-xl text-xs text-red-600"
                      >
                        Clear Photo
                      </button>
                    )}
                  </div>
                  <input
                    type="url"
                    value={editForm.photoURL}
                    onChange={(e) => setEditForm({ ...editForm, photoURL: e.target.value })}
                    placeholder="Or paste image URL..."
                    className="w-full min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-[#0B1929] text-xs"
                  />
                </div>
              </div>

              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold mb-1">Full Name</label>
                  <input
                    type="text"
                    required
                    value={editForm.displayName}
                    onChange={(e) => setEditForm({ ...editForm, displayName: e.target.value })}
                    className="w-full min-h-[42px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-[#0B1929] text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Username</label>
                  <input
                    type="text"
                    required
                    value={editForm.username}
                    onChange={(e) => setEditForm({ ...editForm, username: e.target.value })}
                    className="w-full min-h-[42px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-[#0B1929] text-sm"
                  />
                </div>
              </div>

              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold mb-1">10-Digit Private Number</label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      maxLength={10}
                      value={editForm.privateNumber}
                      onChange={(e) =>
                        setEditForm({ ...editForm, privateNumber: e.target.value.replace(/\D/g, '').slice(0, 10) })
                      }
                      className="flex-1 min-h-[42px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-[#0B1929] text-sm font-mono-tabular"
                    />
                    <button
                      type="button"
                      onClick={() => setEditForm({ ...editForm, privateNumber: randomTenDigitNumber() })}
                      className="min-h-[42px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold"
                    >
                      Random
                    </button>
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Admin / Recovery Email</label>
                  <input
                    type="email"
                    value={editForm.email}
                    onChange={(e) => setEditForm({ ...editForm, email: e.target.value })}
                    placeholder="Optional email..."
                    className="w-full min-h-[42px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-[#0B1929] text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold mb-1">Biography</label>
                <input
                  type="text"
                  value={editForm.bio}
                  onChange={(e) => setEditForm({ ...editForm, bio: e.target.value })}
                  className="w-full min-h-[42px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-[#0B1929] text-sm"
                />
              </div>

              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold mb-1">Department / Team</label>
                  <input
                    type="text"
                    value={editForm.department}
                    onChange={(e) => setEditForm({ ...editForm, department: e.target.value })}
                    placeholder="e.g. Operations, Engineering"
                    className="w-full min-h-[42px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-[#0B1929] text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Job Title / Role Label</label>
                  <input
                    type="text"
                    value={editForm.jobTitle}
                    onChange={(e) => setEditForm({ ...editForm, jobTitle: e.target.value })}
                    placeholder="e.g. Regional Lead"
                    className="w-full min-h-[42px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-[#0B1929] text-sm"
                  />
                </div>
              </div>

              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold mb-1">Role</label>
                  <select
                    value={editForm.role}
                    onChange={(e) => setEditForm({ ...editForm, role: e.target.value as UserRole })}
                    className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-[#0B1929] text-xs"
                  >
                    <option value="user">User</option>
                    <option value="admin">Admin</option>
                    <option value="founder">Founder</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Account Status</label>
                  <select
                    value={editForm.accountStatus}
                    onChange={(e) => setEditForm({ ...editForm, accountStatus: e.target.value as AccountStatus })}
                    className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-[#0B1929] text-xs"
                  >
                    <option value="active">Active</option>
                    <option value="suspended">Suspended</option>
                    <option value="banned">Banned</option>
                    <option value="deactivated">Deactivated</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Messaging Official {siteConfig.appName}</label>
                  <select
                    value={editForm.canMessageOfficial}
                    onChange={(e) =>
                      setEditForm({ ...editForm, canMessageOfficial: e.target.value as 'inherit' | 'allow' | 'block' })
                    }
                    className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-[#0B1929] text-xs"
                  >
                    <option value="inherit">Use Global Policy</option>
                    <option value="allow">Always Allowed</option>
                    <option value="block">Blocked</option>
                  </select>
                </div>
                <label className="flex items-center justify-between px-3.5 py-2 rounded-xl bg-[#F4F6F8] dark:bg-[#0B1929] text-xs font-semibold mt-5 cursor-pointer">
                  <span>Verified Badge</span>
                  <input
                    type="checkbox"
                    checked={editForm.verified}
                    onChange={(e) => setEditForm({ ...editForm, verified: e.target.checked })}
                    className="w-4 h-4 accent-[#0284C7]"
                  />
                </label>
              </div>

              {(editForm.accountStatus === 'suspended' || editForm.accountStatus === 'banned' || editForm.suspensionReason) && (
                <div>
                  <label className="block text-xs font-semibold mb-1">Suspension / Restriction Notice</label>
                  <input
                    type="text"
                    value={editForm.suspensionReason}
                    onChange={(e) => setEditForm({ ...editForm, suspensionReason: e.target.value })}
                    placeholder="Shown on the account restriction screen..."
                    className="w-full min-h-[42px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-[#0B1929] text-sm"
                  />
                </div>
              )}

              {/* Custom Call Video Feed Controls */}
              <div className="p-3.5 rounded-xl bg-[#F4F6F8] dark:bg-[#0B1929] border border-slate-200 dark:border-slate-800 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-[#102A43] dark:text-white flex items-center gap-1.5">
                    <Video className="w-3.5 h-3.5 text-[#0284C7]" />
                    Custom Call Video Feed
                  </span>
                  <input
                    ref={targetCallVideoInputRef}
                    type="file"
                    accept="video/mp4,video/quicktime,video/webm,video/*"
                    className="hidden"
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      if (!file) return;
                      setUploadingTargetCallVideo(true);
                      setUploadingTargetCallVideoPct(0);
                      setError(null);
                      try {
                        const safeName =
                          file.name && file.name.includes('.') ? file.name : `call-video-${Date.now()}.mp4`;
                        const uploaded = await uploadMediaFile(file, safeName, setUploadingTargetCallVideoPct);
                        setEditForm((f) => ({
                          ...f,
                          customCallVideoUrl: uploaded.mediaUrl,
                          useCustomCallVideo: true,
                        }));
                        flash('Custom call video uploaded. Save changes to apply.');
                      } catch (err) {
                        setError(err instanceof Error ? err.message : 'Unable to upload custom call video.');
                      } finally {
                        setUploadingTargetCallVideo(false);
                      }
                    }}
                  />
                  <button
                    type="button"
                    disabled={uploadingTargetCallVideo}
                    onClick={() => targetCallVideoInputRef.current?.click()}
                    className="min-h-[32px] px-3 py-1 rounded-lg bg-[#0284C7] text-white text-[11px] font-semibold"
                  >
                    {uploadingTargetCallVideo ? `Uploading ${uploadingTargetCallVideoPct}%...` : 'Upload Video'}
                  </button>
                </div>
                <input
                  type="text"
                  value={editForm.customCallVideoUrl}
                  onChange={(e) => setEditForm({ ...editForm, customCallVideoUrl: e.target.value })}
                  placeholder="Custom video URL played during calls..."
                  className="w-full min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#102A43] text-xs font-mono-tabular"
                />
                <label className="flex items-center justify-between text-xs font-medium cursor-pointer">
                  <span>Stream this video instead of live camera during calls</span>
                  <input
                    type="checkbox"
                    checked={editForm.useCustomCallVideo}
                    onChange={(e) => setEditForm({ ...editForm, useCustomCallVideo: e.target.checked })}
                    className="w-4 h-4 accent-[#0284C7]"
                  />
                </label>
              </div>

              <div className="space-y-2">
                <label className="block text-xs font-semibold">Reset Password (optional)</label>
                <input
                  type="password"
                  disabled={editForm.clearPassword}
                  value={editForm.newPassword}
                  onChange={(e) => setEditForm({ ...editForm, newPassword: e.target.value })}
                  placeholder="Leave blank to keep existing password (min 6 chars if setting)"
                  className="w-full min-h-[42px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-[#0B1929] text-sm disabled:opacity-50"
                />
                {editingUser.uid !== currentUser.uid && (
                  <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer pt-1">
                    <input
                      type="checkbox"
                      checked={editForm.clearPassword}
                      onChange={(e) => setEditForm({ ...editForm, clearPassword: e.target.checked })}
                      className="w-4 h-4 accent-[#0284C7]"
                    />
                    <KeyRound className="w-3.5 h-3.5 text-amber-500" />
                    <span>Clear password (make account passwordless)</span>
                  </label>
                )}
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setEditingUser(null)}
                  className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-[#102A43] dark:text-slate-200"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="min-h-[44px] px-5 py-2 rounded-xl bg-[#0284C7] hover:bg-[#0369A1] text-white text-xs font-semibold"
                >
                  {saving ? 'Saving...' : 'Save Account Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* CREATE ACCOUNT MODAL */}
      {showCreateUser && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-lg max-h-[90vh] overflow-y-auto bg-white dark:bg-[#102A43] border border-slate-200 dark:border-slate-700 rounded-2xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display font-bold text-lg text-[#102A43] dark:text-white">
                Create New Account
              </h3>
              <button
                type="button"
                onClick={() => setShowCreateUser(false)}
                className="w-10 h-10 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateUser} className="space-y-3.5">
              <div>
                <label className="block text-xs font-semibold mb-1">Full Name</label>
                <input
                  type="text"
                  required
                  minLength={2}
                  value={createForm.displayName}
                  onChange={(e) => setCreateForm({ ...createForm, displayName: e.target.value })}
                  placeholder="Account name"
                  className="w-full min-h-[42px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-[#0B1929] text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">
                  Password {createForm.role === 'user' ? '(Optional — leave blank to skip)' : '(Required for Admin/Founder)'}
                </label>
                <input
                  type="password"
                  required={createForm.role !== 'user'}
                  value={createForm.password}
                  onChange={(e) => setCreateForm({ ...createForm, password: e.target.value })}
                  placeholder={createForm.role === 'user' ? 'Leave blank for passwordless or min 6 chars' : 'Minimum 6 characters'}
                  className="w-full min-h-[42px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-[#0B1929] text-sm"
                />
              </div>
              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold mb-1">10-Digit Private Number (optional)</label>
                  <input
                    type="text"
                    maxLength={10}
                    value={createForm.privateNumber}
                    onChange={(e) =>
                      setCreateForm({ ...createForm, privateNumber: e.target.value.replace(/\D/g, '').slice(0, 10) })
                    }
                    placeholder="Auto-generated if empty"
                    className="w-full min-h-[42px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-[#0B1929] text-sm font-mono-tabular"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Email (optional / for admins)</label>
                  <input
                    type="email"
                    value={createForm.email}
                    onChange={(e) => setCreateForm({ ...createForm, email: e.target.value })}
                    placeholder="Optional email"
                    className="w-full min-h-[42px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-[#0B1929] text-sm"
                  />
                </div>
              </div>
              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold mb-1">Department / Team</label>
                  <input
                    type="text"
                    value={createForm.department}
                    onChange={(e) => setCreateForm({ ...createForm, department: e.target.value })}
                    placeholder="Optional department"
                    className="w-full min-h-[42px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-[#0B1929] text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Job Title</label>
                  <input
                    type="text"
                    value={createForm.jobTitle}
                    onChange={(e) => setCreateForm({ ...createForm, jobTitle: e.target.value })}
                    placeholder="Optional job title"
                    className="w-full min-h-[42px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-[#0B1929] text-sm"
                  />
                </div>
              </div>
              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold mb-1">Role</label>
                  <select
                    value={createForm.role}
                    onChange={(e) => setCreateForm({ ...createForm, role: e.target.value as UserRole })}
                    className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-[#0B1929] text-xs"
                  >
                    <option value="user">User</option>
                    <option value="admin">Admin</option>
                    <option value="founder">Founder</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Official {siteConfig.appName} DM</label>
                  <select
                    value={createForm.canMessageOfficial}
                    onChange={(e) =>
                      setCreateForm({
                        ...createForm,
                        canMessageOfficial: e.target.value as 'inherit' | 'allow' | 'block',
                      })
                    }
                    className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-[#0B1929] text-xs"
                  >
                    <option value="inherit">Use Global Policy</option>
                    <option value="allow">Allowed</option>
                    <option value="block">Blocked</option>
                  </select>
                </div>
              </div>
              <label className="flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-[#F4F6F8] dark:bg-[#0B1929] text-xs font-semibold cursor-pointer">
                <span>Verified Badge</span>
                <input
                  type="checkbox"
                  checked={createForm.verified}
                  onChange={(e) => setCreateForm({ ...createForm, verified: e.target.checked })}
                  className="w-4 h-4 accent-[#0284C7]"
                />
              </label>
              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreateUser(false)}
                  className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="min-h-[44px] px-5 py-2 rounded-xl bg-[#0284C7] hover:bg-[#0369A1] text-white text-xs font-semibold"
                >
                  {saving ? 'Creating...' : 'Create Account'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* EDIT CONVERSATION MODAL */}
      {editingConv && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white dark:bg-[#102A43] border border-slate-200 dark:border-slate-700 rounded-2xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display font-bold text-base text-[#102A43] dark:text-white">
                Edit Conversation
              </h3>
              <button
                type="button"
                onClick={() => setEditingConv(null)}
                className="w-9 h-9 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveConv} className="space-y-3.5">
              <div>
                <label className="block text-xs font-semibold mb-1">Title</label>
                <input
                  type="text"
                  value={convForm.title}
                  onChange={(e) => setConvForm({ ...convForm, title: e.target.value })}
                  className="w-full min-h-[42px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-[#0B1929] text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Description</label>
                <textarea
                  rows={2}
                  value={convForm.description}
                  onChange={(e) => setConvForm({ ...convForm, description: e.target.value })}
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-[#0B1929] text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold mb-1">Status</label>
                  <select
                    value={convForm.status}
                    onChange={(e) => setConvForm({ ...convForm, status: e.target.value as 'active' | 'removed' })}
                    className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-[#0B1929] text-xs"
                  >
                    <option value="active">Active</option>
                    <option value="removed">Removed</option>
                  </select>
                </div>
                <label className="flex items-center justify-between px-3 py-2 rounded-xl bg-[#F4F6F8] dark:bg-[#0B1929] text-xs font-semibold mt-5 cursor-pointer">
                  <span>Admins Only</span>
                  <input
                    type="checkbox"
                    checked={convForm.onlyAdminsPost}
                    onChange={(e) => setConvForm({ ...convForm, onlyAdminsPost: e.target.checked })}
                    className="w-4 h-4 accent-[#0284C7]"
                  />
                </label>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingConv(null)}
                  className="min-h-[42px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-[#102A43] dark:text-slate-200"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="min-h-[42px] px-5 py-2 rounded-xl bg-[#0284C7] hover:bg-[#0369A1] text-white text-xs font-semibold"
                >
                  Save
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ADMIN CREATE GROUP MODAL */}
      {showCreateGroup && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md max-h-[90vh] overflow-y-auto bg-white dark:bg-[#102A43] border border-slate-200 dark:border-slate-700 rounded-2xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display font-bold text-base text-[#102A43] dark:text-white">
                Create Organization Group
              </h3>
              <button
                type="button"
                onClick={() => setShowCreateGroup(false)}
                className="w-9 h-9 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleAdminCreateGroup} className="space-y-3.5">
              <div>
                <label className="block text-xs font-semibold mb-1">Group Name</label>
                <input
                  type="text"
                  required
                  value={newGroupTitle}
                  onChange={(e) => setNewGroupTitle(e.target.value)}
                  placeholder="e.g. Executive Updates"
                  className="w-full min-h-[42px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-[#0B1929] text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Description (optional)</label>
                <textarea
                  rows={2}
                  value={newGroupDesc}
                  onChange={(e) => setNewGroupDesc(e.target.value)}
                  placeholder="Purpose of this group..."
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-[#0B1929] text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">
                  Add Members ({newGroupMemberUids.length} selected)
                </label>
                <div className="max-h-36 overflow-y-auto border border-slate-200 dark:border-slate-700 rounded-xl divide-y divide-slate-100 dark:divide-slate-800 bg-[#F8FAFC] dark:bg-[#0B1929]">
                  {users
                    .filter((u) => !u.isOfficialSystemAccount && u.uid !== currentUser.uid)
                    .map((u) => {
                      const checked = newGroupMemberUids.includes(u.uid);
                      return (
                        <label key={u.uid} className="px-3 py-2 flex items-center justify-between gap-2 text-xs cursor-pointer">
                          <span className="truncate text-[#102A43] dark:text-white">
                            {u.displayName} ({formatPrivateNumber(u.privateNumber)})
                          </span>
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setNewGroupMemberUids((prev) =>
                                prev.includes(u.uid) ? prev.filter((id) => id !== u.uid) : [...prev, u.uid],
                              )
                            }
                            className="w-4 h-4 accent-[#0284C7]"
                          />
                        </label>
                      );
                    })}
                </div>
              </div>
              <label className="flex items-center justify-between px-3 py-2.5 rounded-xl bg-[#F4F6F8] dark:bg-[#0B1929] text-xs font-semibold cursor-pointer">
                <span>Only Admins Can Post</span>
                <input
                  type="checkbox"
                  checked={newGroupOnlyAdminsPost}
                  onChange={(e) => setNewGroupOnlyAdminsPost(e.target.checked)}
                  className="w-4 h-4 accent-[#0284C7]"
                />
              </label>
              <label className="flex items-center justify-between px-3 py-2.5 rounded-xl bg-[#F4F6F8] dark:bg-[#0B1929] text-xs font-semibold cursor-pointer">
                <span>Require Admin Approval to Join</span>
                <input
                  type="checkbox"
                  checked={newGroupApproveMembers}
                  onChange={(e) => setNewGroupApproveMembers(e.target.checked)}
                  className="w-4 h-4 accent-[#0284C7]"
                />
              </label>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreateGroup(false)}
                  className="min-h-[42px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving || !newGroupTitle.trim()}
                  className="min-h-[42px] px-5 py-2 rounded-xl bg-[#0284C7] hover:bg-[#0369A1] text-white text-xs font-semibold disabled:opacity-50"
                >
                  {saving ? 'Creating...' : 'Create Group'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
