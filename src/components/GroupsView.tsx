import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  BellOff,
  Camera,
  Check,
  CheckCheck,
  Clock,
  Link2,
  Loader2,
  Pin,
  Plus,
  Search,
  Settings,
  Shield,
  Users,
  X,
} from 'lucide-react';
import {
  createGroupChatApi,
  fetchUserDirectory,
  joinGroupByCodeApi,
  searchUsersApi,
} from '../lib/apiClient';
import { uploadMediaFile } from '../lib/media';
import { formatPrivateNumber, formatTimestampTime, type ContactItem, type UserChatPointer, type UserProfile } from '../types/meetyou';
import { Avatar } from './Avatar';
import { VerifiedBadge } from './VerifiedBadge';

interface GroupsViewProps {
  currentUser: UserProfile;
  chats: UserChatPointer[];
  contacts: ContactItem[];
  allowGroupCreation?: boolean;
  pendingJoinCode?: string | null;
  onConsumedPendingJoinCode?: () => void;
  onOpenGroupChat: (convId: string) => void;
  onDataChanged: () => void;
}

function extractInviteCode(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  try {
    if (trimmed.includes('://') || trimmed.includes('joinGroup=')) {
      const url = new URL(trimmed.startsWith('http') ? trimmed : `https://meetyou.app/?${trimmed.replace(/^\?/, '')}`);
      const code = url.searchParams.get('joinGroup') || url.searchParams.get('code') || '';
      if (code) return code.trim().toUpperCase();
    }
  } catch {
    // ignore URL parse error and fall back to string extraction
  }
  const parts = trimmed.split('/').filter(Boolean);
  return (parts[parts.length - 1] || trimmed).replace(/[^a-zA-Z0-9_-]/g, '').toUpperCase();
}

export const GroupsView: React.FC<GroupsViewProps> = ({
  currentUser,
  chats,
  contacts,
  allowGroupCreation = true,
  pendingJoinCode,
  onConsumedPendingJoinCode,
  onOpenGroupChat,
  onDataChanged,
}) => {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'unread' | 'pinned' | 'archived'>('all');

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [groupTitle, setGroupTitle] = useState('');
  const [groupDesc, setGroupDesc] = useState('');
  const [groupPhotoURL, setGroupPhotoURL] = useState('');
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [onlyAdminsPost, setOnlyAdminsPost] = useState(false);
  const [onlyAdminsEditInfo, setOnlyAdminsEditInfo] = useState(true);
  const [allowMemberInvites, setAllowMemberInvites] = useState(true);
  const [approveNewMembers, setApproveNewMembers] = useState(false);
  const [allowMediaSharing, setAllowMediaSharing] = useState(true);
  const [allowPollsAndEvents, setAllowPollsAndEvents] = useState(true);
  const [topicsEnabled, setTopicsEnabled] = useState(true);
  const [slowModeSec, setSlowModeSec] = useState(0);
  const [disappearingSec, setDisappearingSec] = useState(0);
  const [memberSearch, setMemberSearch] = useState('');
  const [directoryUsers, setDirectoryUsers] = useState<UserProfile[]>([]);
  const [selectedMemberUids, setSelectedMemberUids] = useState<string[]>([]);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  const [showJoinModal, setShowJoinModal] = useState(false);
  const [joinInput, setJoinInput] = useState('');
  const [joining, setJoining] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);
  const [joinNotice, setJoinNotice] = useState<string | null>(null);
  const photoInputRef = useRef<HTMLInputElement | null>(null);

  const groupChats = useMemo(() => chats.filter((c) => c.type === 'group'), [chats]);

  const filteredGroups = useMemo(() => {
    const q = search.trim().toLowerCase();
    return groupChats
      .filter((g) => {
        if (filter === 'archived') return Boolean(g.archived);
        if (g.archived) return false;
        if (filter === 'unread') return (g.unreadCount || 0) > 0;
        if (filter === 'pinned') return Boolean(g.pinned);
        return true;
      })
      .filter((g) => {
        if (!q) return true;
        return g.title.toLowerCase().includes(q) || (g.lastMessageText || '').toLowerCase().includes(q);
      });
  }, [groupChats, filter, search]);

  useEffect(() => {
    if (pendingJoinCode) {
      setJoinInput(pendingJoinCode);
      setShowJoinModal(true);
      onConsumedPendingJoinCode?.();
    }
  }, [pendingJoinCode, onConsumedPendingJoinCode]);

  useEffect(() => {
    if (!showCreateModal) return;
    let active = true;
    const loadDir = async () => {
      try {
        const users = memberSearch.trim()
          ? await searchUsersApi(memberSearch.trim())
          : await fetchUserDirectory();
        if (active) {
          setDirectoryUsers(users.filter((u) => u.uid !== currentUser.uid && !u.isOfficialSystemAccount));
        }
      } catch {
        if (active) setDirectoryUsers([]);
      }
    };
    const timer = window.setTimeout(() => void loadDir(), memberSearch.trim() ? 200 : 0);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [showCreateModal, memberSearch, currentUser.uid]);

  const candidateMembers = useMemo(() => {
    const seen = new Set<string>();
    const list: Array<{
      uid: string;
      displayName: string;
      privateNumber?: string;
      photoURL?: string;
      verified?: boolean;
      subtitle?: string;
    }> = [];

    for (const c of contacts) {
      if (c.contactUid === currentUser.uid || seen.has(c.contactUid)) continue;
      seen.add(c.contactUid);
      list.push({
        uid: c.contactUid,
        displayName: c.displayName,
        privateNumber: c.privateNumber,
        photoURL: c.photoURL,
        verified: c.verified,
        subtitle: c.privateNumber ? formatPrivateNumber(c.privateNumber) : c.username,
      });
    }

    for (const u of directoryUsers) {
      if (u.uid === currentUser.uid || seen.has(u.uid)) continue;
      seen.add(u.uid);
      list.push({
        uid: u.uid,
        displayName: u.displayName,
        privateNumber: u.privateNumber,
        photoURL: u.photoURL,
        verified: u.verified,
        subtitle: u.jobTitle || (u.privateNumber ? formatPrivateNumber(u.privateNumber) : `@${u.username}`),
      });
    }

    const q = memberSearch.trim().toLowerCase();
    const digits = q.replace(/\D/g, '');
    if (!q) return list;
    return list.filter(
      (m) =>
        m.displayName.toLowerCase().includes(q) ||
        (m.subtitle || '').toLowerCase().includes(q) ||
        (digits && (m.privateNumber || '').includes(digits)),
    );
  }, [contacts, directoryUsers, memberSearch, currentUser.uid]);

  const toggleMember = (uid: string) => {
    setSelectedMemberUids((prev) => (prev.includes(uid) ? prev.filter((id) => id !== uid) : [...prev, uid]));
  };

  const handleCreateGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!groupTitle.trim()) {
      setCreateError('Please enter a group name.');
      return;
    }
    setCreating(true);
    setCreateError(null);
    try {
      const created = await createGroupChatApi({
        title: groupTitle.trim().slice(0, 64),
        description: groupDesc.trim().slice(0, 280),
        photoURL: groupPhotoURL || undefined,
        memberUids: selectedMemberUids,
        onlyAdminsPost,
        onlyAdminsEditInfo,
        allowMemberInvites,
        approveNewMembers,
        allowMediaSharing,
        allowPollsAndEvents,
        topicsEnabled,
        slowModeSec,
        disappearingSec,
      });
      setGroupTitle('');
      setGroupDesc('');
      setGroupPhotoURL('');
      setSelectedMemberUids([]);
      setOnlyAdminsPost(false);
      setOnlyAdminsEditInfo(true);
      setAllowMemberInvites(true);
      setApproveNewMembers(false);
      setAllowMediaSharing(true);
      setAllowPollsAndEvents(true);
      setTopicsEnabled(true);
      setSlowModeSec(0);
      setDisappearingSec(0);
      setShowCreateModal(false);
      onDataChanged();
      onOpenGroupChat(created.convId);
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : 'Unable to create group.');
    } finally {
      setCreating(false);
    }
  };

  const handleJoinGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    const code = extractInviteCode(joinInput);
    if (!code) {
      setJoinError('Enter a valid invite code or invite link.');
      return;
    }
    setJoining(true);
    setJoinError(null);
    try {
      const res = await joinGroupByCodeApi(code);
      setJoinInput('');
      setShowJoinModal(false);
      onDataChanged();
      if (res.pendingApproval) {
        setJoinNotice(
          `Join request sent to ${res.title || 'the group'}. You will get access once a group admin approves your request.`,
        );
      } else {
        setJoinNotice(null);
        onOpenGroupChat(res.convId);
      }
    } catch (err) {
      setJoinError(err instanceof Error ? err.message : 'Invalid or expired invite code.');
    } finally {
      setJoining(false);
    }
  };

  const canCreateGroup = allowGroupCreation || currentUser.role !== 'user';
  const unreadGroupsCount = groupChats.filter((g) => !g.archived && (g.unreadCount || 0) > 0).length;
  const archivedGroupsCount = groupChats.filter((g) => g.archived).length;

  return (
    <div className="flex-1 h-full flex flex-col bg-white dark:bg-[#0B141A] overflow-hidden">
      {/* Top Bar */}
      <div className="px-4 sm:px-6 pt-4 pb-3 border-b border-slate-200 dark:border-slate-800 space-y-3 shrink-0 bg-white dark:bg-[#0B141A]">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-[#102A43] dark:text-white">
              Groups
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Channels, team rooms, and topic threads
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                setJoinError(null);
                setShowJoinModal(true);
              }}
              className="min-h-[40px] px-3.5 py-2 rounded-xl bg-[#F4F6F8] dark:bg-[#1C2A33] text-[#102A43] dark:text-white text-xs font-semibold flex items-center gap-1.5 hover:bg-slate-200/70 dark:hover:bg-[#23323C] transition-colors whitespace-nowrap"
            >
              <Link2 className="w-4 h-4 text-[#0284C7] dark:text-[#87CEEB]" />
              <span>Join code</span>
            </button>
            {canCreateGroup && (
              <button
                type="button"
                onClick={() => {
                  setCreateError(null);
                  setShowCreateModal(true);
                }}
                className="min-h-[40px] px-3.5 py-2 rounded-xl bg-[#0284C7] text-white text-xs font-semibold flex items-center gap-1.5 hover:opacity-95 transition-opacity whitespace-nowrap"
              >
                <Plus className="w-4 h-4" />
                <span>New group</span>
              </button>
            )}
          </div>
        </div>

        {/* Search Input */}
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search groups or recent group messages"
            className="w-full min-h-[40px] pl-10 pr-3 py-2 rounded-xl bg-[#F4F6F8] dark:bg-[#1C2A33] text-sm text-[#102A43] dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#87CEEB]"
          />
        </div>

        {/* Filter Buttons */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
          {(
            [
              { id: 'all', label: `All (${groupChats.filter((g) => !g.archived).length})` },
              { id: 'unread', label: unreadGroupsCount ? `Unread (${unreadGroupsCount})` : 'Unread' },
              { id: 'pinned', label: 'Pinned' },
              { id: 'archived', label: archivedGroupsCount ? `Archived (${archivedGroupsCount})` : 'Archived' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`px-3.5 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition-colors shrink-0 ${
                filter === tab.id
                  ? 'bg-[#EAF7FC] dark:bg-[#0C5E7B]/40 text-[#0284C7] dark:text-[#87CEEB]'
                  : 'bg-[#F4F6F8] dark:bg-[#1C2A33] text-slate-600 dark:text-slate-300'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Group List */}
      <div className="flex-1 overflow-y-auto pb-24 md:pb-6">
        {joinNotice && (
          <div className="mx-4 sm:mx-6 mt-3 px-4 py-3 rounded-2xl bg-[#EAF7FC] dark:bg-[#16324F] border border-[#87CEEB]/40 text-xs text-[#102A43] dark:text-white flex items-center justify-between gap-2">
            <span className="flex items-center gap-2">
              <Clock className="w-4 h-4 text-[#0284C7] dark:text-[#87CEEB] shrink-0" />
              <span>{joinNotice}</span>
            </span>
            <button type="button" onClick={() => setJoinNotice(null)} aria-label="Dismiss notice">
              <X className="w-4 h-4 text-slate-500 dark:text-slate-300" />
            </button>
          </div>
        )}
        {canCreateGroup && filter === 'all' && !search.trim() && (
          <button
            type="button"
            onClick={() => {
              setCreateError(null);
              setShowCreateModal(true);
            }}
            className="w-full px-4 sm:px-6 py-3.5 flex items-center gap-3.5 border-b border-slate-100 dark:border-slate-800/70 hover:bg-[#F4F6F8] dark:hover:bg-[#161F27] text-left transition-colors"
          >
            <span className="w-11 h-11 rounded-full bg-[#EAF7FC] dark:bg-[#16324F] text-[#0284C7] dark:text-[#87CEEB] flex items-center justify-center shrink-0">
              <Users className="w-5 h-5" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="font-display font-bold text-sm text-[#0284C7] dark:text-[#87CEEB]">
                Create a new group
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400">
                Add participants, organize with topics, and share an invite link
              </div>
            </div>
          </button>
        )}

        {filteredGroups.length === 0 ? (
          <div className="max-w-md mx-auto p-10 text-center space-y-3">
            <div className="w-14 h-14 mx-auto rounded-full bg-[#EAF7FC] dark:bg-[#16324F] text-[#0284C7] dark:text-[#87CEEB] flex items-center justify-center">
              <Users className="w-7 h-7" />
            </div>
            <h2 className="font-display font-bold text-base text-[#102A43] dark:text-white">
              {search.trim()
                ? 'No matching groups'
                : filter === 'archived'
                  ? 'No archived groups'
                  : 'No groups yet'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              Start a WhatsApp-style group with admin controls and Telegram-style topic threads, or join one with an invite code.
            </p>
            <div className="flex items-center justify-center gap-2 pt-1">
              {canCreateGroup && (
                <button
                  type="button"
                  onClick={() => {
                    setCreateError(null);
                    setShowCreateModal(true);
                  }}
                  className="px-4 py-2 rounded-xl bg-[#0284C7] text-white text-xs font-semibold"
                >
                  New Group
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setJoinError(null);
                  setShowJoinModal(true);
                }}
                className="px-4 py-2 rounded-xl bg-[#F4F6F8] dark:bg-[#1C2A33] text-[#102A43] dark:text-white text-xs font-semibold"
              >
                Join by Code
              </button>
            </div>
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800/60">
            {filteredGroups.map((g) => {
              const isLastOwn = g.lastMessageSenderId === currentUser.uid;
              return (
                <button
                  key={g.convId}
                  type="button"
                  onClick={() => onOpenGroupChat(g.convId)}
                  className="w-full px-4 sm:px-6 py-3.5 flex items-center justify-between gap-3 hover:bg-[#F4F6F8] dark:hover:bg-[#161F27] text-left transition-colors"
                >
                  <div className="flex items-center gap-3.5 min-w-0 flex-1">
                    {g.photoURL ? (
                      <Avatar src={g.photoURL} name={g.title} size="md" />
                    ) : (
                      <span className="w-11 h-11 rounded-full bg-[#102A43] dark:bg-[#16324F] text-[#87CEEB] flex items-center justify-center shrink-0">
                        <Users className="w-5 h-5" />
                      </span>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-display font-bold text-sm text-[#102A43] dark:text-white truncate">
                          {g.title || 'Untitled Group'}
                        </span>
                        <span
                          className={`text-[11px] font-mono tabular-nums shrink-0 ${
                            (g.unreadCount || 0) > 0
                              ? 'text-[#0284C7] dark:text-[#87CEEB] font-semibold'
                              : 'text-slate-400'
                          }`}
                        >
                          {formatTimestampTime(g.lastMessageAt || g.updatedAt)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2 mt-0.5">
                        <span className="text-xs text-slate-500 dark:text-slate-400 truncate flex items-center gap-1">
                          {isLastOwn &&
                            (g.lastMessageStatus === 'read' ? (
                              <CheckCheck className="w-3.5 h-3.5 text-[#0284C7] dark:text-[#87CEEB] shrink-0" />
                            ) : g.lastMessageStatus === 'delivered' ? (
                              <CheckCheck className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            ) : (
                              <Check className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            ))}
                          <span className="truncate">{g.lastMessageText || 'Group created'}</span>
                        </span>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {g.muted && <BellOff className="w-3.5 h-3.5 text-slate-400" />}
                          {g.pinned && <Pin className="w-3.5 h-3.5 text-[#0284C7] dark:text-[#87CEEB]" />}
                          {g.archived && <Archive className="w-3.5 h-3.5 text-slate-400" />}
                          {(g.unreadCount || 0) > 0 && (
                            <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-[#0284C7] dark:bg-[#87CEEB] text-white dark:text-[#102A43] text-[10px] font-bold flex items-center justify-center font-mono tabular-nums">
                              {g.unreadCount}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Create Group Modal */}
      {showCreateModal && (
        <div
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setShowCreateModal(false)}
        >
          <form
            onSubmit={handleCreateGroup}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg max-h-[88vh] overflow-y-auto bg-white dark:bg-[#102A43] border border-slate-200 dark:border-slate-700 rounded-2xl p-5 sm:p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <Users className="w-5 h-5 text-[#0284C7] dark:text-[#87CEEB]" />
                <h2 className="font-display font-bold text-base text-[#102A43] dark:text-white">
                  New Group
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="w-8 h-8 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center text-slate-500 dark:text-slate-300"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {createError && (
              <div className="p-2.5 rounded-xl bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 text-xs">
                {createError}
              </div>
            )}

            <div className="space-y-3">
              {/* Group Photo & Subject */}
              <div className="flex items-center gap-3">
                <input
                  ref={photoInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (!file) return;
                    setUploadingPhoto(true);
                    void uploadMediaFile(file, file.name)
                      .then((res) => setGroupPhotoURL(res.mediaUrl))
                      .catch((err) => setCreateError(err instanceof Error ? err.message : 'Unable to upload photo.'))
                      .finally(() => setUploadingPhoto(false));
                  }}
                />
                <button
                  type="button"
                  disabled={uploadingPhoto}
                  onClick={() => photoInputRef.current?.click()}
                  title="Upload group photo"
                  className="w-14 h-14 rounded-full bg-[#EAF7FC] dark:bg-[#0B1929] border border-slate-200 dark:border-slate-700 flex items-center justify-center shrink-0 overflow-hidden hover:opacity-90 disabled:opacity-50"
                >
                  {groupPhotoURL ? (
                    <img src={groupPhotoURL} alt="Group avatar" className="w-full h-full object-cover" />
                  ) : uploadingPhoto ? (
                    <Loader2 className="w-5 h-5 animate-spin text-[#0284C7]" />
                  ) : (
                    <Camera className="w-5 h-5 text-[#0284C7] dark:text-[#87CEEB]" />
                  )}
                </button>
                <div className="flex-1 min-w-0">
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Group subject
                  </label>
                  <input
                    type="text"
                    required
                    autoFocus
                    maxLength={64}
                    value={groupTitle}
                    onChange={(e) => setGroupTitle(e.target.value)}
                    placeholder="e.g. Lagos Product Team, Family Circle"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#F4F6F8] dark:bg-[#0B1929] border border-slate-200 dark:border-slate-700 text-sm text-[#102A43] dark:text-white"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Group description (optional)
                </label>
                <textarea
                  rows={2}
                  maxLength={280}
                  value={groupDesc}
                  onChange={(e) => setGroupDesc(e.target.value)}
                  placeholder="Group rules, agenda, or announcement..."
                  className="w-full px-3.5 py-2 rounded-xl bg-[#F4F6F8] dark:bg-[#0B1929] border border-slate-200 dark:border-slate-700 text-xs text-[#102A43] dark:text-white resize-none"
                />
              </div>

              {/* Group Permissions & Settings */}
              <div className="rounded-xl bg-[#F4F6F8] dark:bg-[#0B1929] border border-slate-200 dark:border-slate-800 divide-y divide-slate-200/70 dark:divide-slate-800">
                <div className="px-3.5 py-2 flex items-center gap-1.5 text-[11px] font-bold text-[#0284C7] dark:text-[#87CEEB]">
                  <Settings className="w-3.5 h-3.5" /> Group Permissions &amp; Settings
                </div>
                <label className="px-3.5 py-2.5 flex items-center justify-between gap-2 cursor-pointer">
                  <span className="text-xs font-medium text-[#102A43] dark:text-white flex items-center gap-2">
                    <Shield className="w-3.5 h-3.5 text-[#0284C7] dark:text-[#87CEEB]" />
                    Only admins can send messages
                  </span>
                  <input
                    type="checkbox"
                    checked={onlyAdminsPost}
                    onChange={(e) => setOnlyAdminsPost(e.target.checked)}
                    className="accent-[#0284C7] w-4 h-4"
                  />
                </label>
                <label className="px-3.5 py-2.5 flex items-center justify-between gap-2 cursor-pointer">
                  <span className="text-xs font-medium text-[#102A43] dark:text-white">
                    Only admins can edit group info
                  </span>
                  <input
                    type="checkbox"
                    checked={onlyAdminsEditInfo}
                    onChange={(e) => setOnlyAdminsEditInfo(e.target.checked)}
                    className="accent-[#0284C7] w-4 h-4"
                  />
                </label>
                <label className="px-3.5 py-2.5 flex items-center justify-between gap-2 cursor-pointer">
                  <span className="text-xs font-medium text-[#102A43] dark:text-white">
                    Members can invite &amp; add others
                  </span>
                  <input
                    type="checkbox"
                    checked={allowMemberInvites}
                    onChange={(e) => setAllowMemberInvites(e.target.checked)}
                    className="accent-[#0284C7] w-4 h-4"
                  />
                </label>
                <label className="px-3.5 py-2.5 flex items-center justify-between gap-2 cursor-pointer">
                  <span className="text-xs font-medium text-[#102A43] dark:text-white">
                    Approve new members before joining
                  </span>
                  <input
                    type="checkbox"
                    checked={approveNewMembers}
                    onChange={(e) => setApproveNewMembers(e.target.checked)}
                    className="accent-[#0284C7] w-4 h-4"
                  />
                </label>
                <label className="px-3.5 py-2.5 flex items-center justify-between gap-2 cursor-pointer">
                  <span className="text-xs font-medium text-[#102A43] dark:text-white">
                    Allow photos, videos, files &amp; stickers
                  </span>
                  <input
                    type="checkbox"
                    checked={allowMediaSharing}
                    onChange={(e) => setAllowMediaSharing(e.target.checked)}
                    className="accent-[#0284C7] w-4 h-4"
                  />
                </label>
                <label className="px-3.5 py-2.5 flex items-center justify-between gap-2 cursor-pointer">
                  <span className="text-xs font-medium text-[#102A43] dark:text-white">
                    Allow polls &amp; group events
                  </span>
                  <input
                    type="checkbox"
                    checked={allowPollsAndEvents}
                    onChange={(e) => setAllowPollsAndEvents(e.target.checked)}
                    className="accent-[#0284C7] w-4 h-4"
                  />
                </label>
                <label className="px-3.5 py-2.5 flex items-center justify-between gap-2 cursor-pointer">
                  <span className="text-xs font-medium text-[#102A43] dark:text-white">
                    Enable topic channels
                  </span>
                  <input
                    type="checkbox"
                    checked={topicsEnabled}
                    onChange={(e) => setTopicsEnabled(e.target.checked)}
                    className="accent-[#0284C7] w-4 h-4"
                  />
                </label>
                <div className="px-3.5 py-2.5 flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-[#102A43] dark:text-white">Slow mode</span>
                  <select
                    value={slowModeSec}
                    onChange={(e) => setSlowModeSec(Number(e.target.value))}
                    className="px-2.5 py-1 rounded-lg bg-white dark:bg-[#102A43] border border-slate-200 dark:border-slate-700 text-xs font-semibold text-[#102A43] dark:text-white"
                  >
                    <option value={0}>Off</option>
                    <option value={5}>5 seconds</option>
                    <option value={15}>15 seconds</option>
                    <option value={30}>30 seconds</option>
                    <option value={60}>1 minute</option>
                    <option value={300}>5 minutes</option>
                  </select>
                </div>
                <div className="px-3.5 py-2.5 flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-[#102A43] dark:text-white">Disappearing messages</span>
                  <select
                    value={disappearingSec}
                    onChange={(e) => setDisappearingSec(Number(e.target.value))}
                    className="px-2.5 py-1 rounded-lg bg-white dark:bg-[#102A43] border border-slate-200 dark:border-slate-700 text-xs font-semibold text-[#102A43] dark:text-white"
                  >
                    <option value={0}>Off</option>
                    <option value={86400}>24 hours</option>
                    <option value={604800}>7 days</option>
                    <option value={7776000}>90 days</option>
                  </select>
                </div>
              </div>

              {/* Add Participants */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                    Add participants ({selectedMemberUids.length} selected)
                  </span>
                </div>
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={memberSearch}
                    onChange={(e) => setMemberSearch(e.target.value)}
                    placeholder="Search people by name or 10-digit number"
                    className="w-full pl-9 pr-3 py-2 rounded-xl bg-[#F4F6F8] dark:bg-[#0B1929] border border-slate-200 dark:border-slate-700 text-xs text-[#102A43] dark:text-white"
                  />
                </div>
                <div className="max-h-52 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1929]">
                  {candidateMembers.length === 0 ? (
                    <div className="p-4 text-center text-xs text-slate-500 dark:text-slate-400">
                      No matching users found. You can still create the group and share the invite link.
                    </div>
                  ) : (
                    candidateMembers.map((m) => {
                      const picked = selectedMemberUids.includes(m.uid);
                      return (
                        <button
                          key={m.uid}
                          type="button"
                          onClick={() => toggleMember(m.uid)}
                          className="w-full px-3 py-2.5 flex items-center justify-between gap-3 hover:bg-[#EAF7FC]/60 dark:hover:bg-[#16324F] text-left"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <Avatar src={m.photoURL} name={m.displayName} size="sm" />
                            <div className="min-w-0">
                              <div className="text-xs font-bold text-[#102A43] dark:text-white truncate flex items-center gap-1">
                                <span className="truncate">{m.displayName}</span>
                                <VerifiedBadge verified={m.verified} size="xs" />
                              </div>
                              {m.subtitle && (
                                <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 truncate">
                                  {m.subtitle}
                                </div>
                              )}
                            </div>
                          </div>
                          <span
                            className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 ${
                              picked
                                ? 'bg-[#0284C7] text-white'
                                : 'border border-slate-300 dark:border-slate-600'
                            }`}
                          >
                            {picked && <Check className="w-3 h-3" />}
                          </span>
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
            </div>

            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="flex-1 min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-[#102A43] dark:text-slate-200"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={creating}
                className="flex-1 min-h-[42px] rounded-xl bg-[#0284C7] text-white text-xs font-semibold flex items-center justify-center gap-1.5 disabled:opacity-60"
              >
                {creating && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                {creating ? 'Creating...' : 'Create Group'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Join Group by Invite Code / Link Modal */}
      {showJoinModal && (
        <div
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setShowJoinModal(false)}
        >
          <form
            onSubmit={handleJoinGroup}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm bg-white dark:bg-[#102A43] border border-slate-200 dark:border-slate-700 rounded-2xl p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h2 className="font-display font-bold text-base text-[#102A43] dark:text-white">
                Join Group via Invite
              </h2>
              <button
                type="button"
                onClick={() => setShowJoinModal(false)}
                className="w-8 h-8 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center text-slate-500 dark:text-slate-300"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {joinError && (
              <div className="p-2.5 rounded-xl bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 text-xs">
                {joinError}
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Paste group invite link or code
              </label>
              <input
                type="text"
                required
                autoFocus
                value={joinInput}
                onChange={(e) => setJoinInput(e.target.value)}
                placeholder="e.g. A7K9P2Q8 or ?joinGroup=..."
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#F4F6F8] dark:bg-[#0B1929] border border-slate-200 dark:border-slate-700 text-sm font-mono text-[#102A43] dark:text-white"
              />
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setShowJoinModal(false)}
                className="flex-1 min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-[#102A43] dark:text-slate-200"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={joining}
                className="flex-1 min-h-[40px] rounded-xl bg-[#0284C7] text-white text-xs font-semibold flex items-center justify-center gap-1.5 disabled:opacity-60"
              >
                {joining && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                {joining ? 'Joining...' : 'Join Group'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
