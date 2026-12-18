import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bookmark,
  Camera,
  Check,
  ChevronLeft,
  ClipboardPaste,
  Link2,
  Loader2,
  MessageSquare,
  Phone,
  PhoneCall,
  Plus,
  Search,
  UserPlus,
  Users,
  Video,
  X,
} from 'lucide-react';
import {
  addContactApi,
  createGroupChatApi,
  createOrOpenDirectChatApi,
  joinGroupByCodeApi,
  lookupUserByNumberApi,
} from '../lib/apiClient';
import { uploadMediaFile } from '../lib/media';
import { Avatar } from './Avatar';
import { VerifiedBadge } from './VerifiedBadge';
import { formatPrivateNumber, type ContactItem, type UserProfile } from '../types/meetyou';

export type StartChatInitialView = 'menu' | 'add-contact' | 'create-group' | 'join-group' | 'group-call';

interface NewChatModalProps {
  open: boolean;
  appName?: string;
  currentUser: UserProfile;
  contacts: ContactItem[];
  blockedUids: Set<string>;
  allowGroupCreation?: boolean;
  initialView?: StartChatInitialView;
  pendingJoinCode?: string | null;
  onConsumedPendingJoinCode?: () => void;
  onClose: () => void;
  onOpenConversation: (convId: string) => void;
  onStartCall?: (peer: { uid: string; name: string; photo?: string }, callType: 'voice' | 'video', convId?: string) => void;
  onDataChanged?: () => void;
}

function extractPrivateNumberDigits(raw: string): string {
  const inviteMatch = raw.match(/invite=(\d{10})/i);
  if (inviteMatch?.[1]) return inviteMatch[1];
  const collapsed = raw.replace(/[-.\s()]/g, '');
  const tenMatch = collapsed.match(/[2-9]\d{9}/);
  if (tenMatch?.[0]) return tenMatch[0];
  const onlyDigits = raw.replace(/\D/g, '');
  return onlyDigits.length <= 10 ? onlyDigits : onlyDigits.slice(-10);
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
    // ignore
  }
  const parts = trimmed.split('/').filter(Boolean);
  return (parts[parts.length - 1] || trimmed).replace(/[^a-zA-Z0-9_-]/g, '').toUpperCase();
}

export const NewChatModal: React.FC<NewChatModalProps> = ({
  open,
  appName = 'MEET YOU',
  currentUser,
  contacts,
  blockedUids,
  allowGroupCreation = true,
  initialView = 'menu',
  pendingJoinCode,
  onConsumedPendingJoinCode,
  onClose,
  onOpenConversation,
  onStartCall,
  onDataChanged,
}) => {
  const [view, setView] = useState<StartChatInitialView>(initialView);
  const [dirSearch, setDirSearch] = useState('');

  // Add Contact fields (IMG_7069)
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [numberDigits, setNumberDigits] = useState('');
  const [matchedUser, setMatchedUser] = useState<UserProfile | null>(null);
  const [lookupLoading, setLookupLoading] = useState(false);
  const [searchedOnce, setSearchedOnce] = useState(false);

  // Create Group fields
  const [groupTitle, setGroupTitle] = useState('');
  const [groupDesc, setGroupDesc] = useState('');
  const [groupPhotoURL, setGroupPhotoURL] = useState('');
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [selectedMemberUids, setSelectedMemberUids] = useState<string[]>([]);
  const [onlyAdminsPost, setOnlyAdminsPost] = useState(false);
  const [approveNewMembers, setApproveNewMembers] = useState(false);
  const [allowMediaSharing, setAllowMediaSharing] = useState(true);
  const [disappearingSec, setDisappearingSec] = useState(0);
  const groupPhotoInputRef = useRef<HTMLInputElement | null>(null);

  // Join Group fields
  const [joinInput, setJoinInput] = useState('');
  const [joinNotice, setJoinNotice] = useState<string | null>(null);

  // Group Call selection
  const [callSelectedUid, setCallSelectedUid] = useState<string>('');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setView(pendingJoinCode ? 'join-group' : initialView);
      if (pendingJoinCode) {
        setJoinInput(pendingJoinCode);
        onConsumedPendingJoinCode?.();
      } else {
        setJoinInput('');
      }
      setDirSearch('');
      setFirstName('');
      setLastName('');
      setNumberDigits('');
      setMatchedUser(null);
      setSearchedOnce(false);
      setError(null);
      setJoinNotice(null);
      setSelectedMemberUids([]);
      setCallSelectedUid('');
    }
  }, [open, initialView, pendingJoinCode, onConsumedPendingJoinCode]);

  // Strict privacy: zero lookup until all 10 digits entered
  useEffect(() => {
    if (!open || view !== 'add-contact') return;
    if (numberDigits.length < 10) {
      setMatchedUser(null);
      setSearchedOnce(false);
      return;
    }
    let active = true;
    setLookupLoading(true);
    setError(null);
    void lookupUserByNumberApi(numberDigits)
      .then((user) => {
        if (!active) return;
        setSearchedOnce(true);
        if (user && !blockedUids.has(user.uid)) {
          setMatchedUser(user);
        } else {
          setMatchedUser(null);
        }
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Unable to look up MEET YOU Number.');
        setMatchedUser(null);
      })
      .finally(() => {
        if (active) setLookupLoading(false);
      });
    return () => {
      active = false;
    };
  }, [numberDigits, open, view, blockedUids]);

  const filteredContacts = useMemo(() => {
    const q = dirSearch.trim().toLowerCase();
    const qDigits = q.replace(/\D/g, '');
    return contacts
      .filter((c) => !blockedUids.has(c.contactUid))
      .filter((c) => {
        if (!q) return true;
        return (
          c.displayName.toLowerCase().includes(q) ||
          (c.nickname || '').toLowerCase().includes(q) ||
          (qDigits.length > 0 && (c.privateNumber || '').includes(qDigits))
        );
      })
      .sort((a, b) => a.displayName.localeCompare(b.displayName));
  }, [contacts, blockedUids, dirSearch]);

  if (!open) return null;

  const canCreateGroup = allowGroupCreation || currentUser.role !== 'user';

  const handleOpenContactChat = async (peerUid: string) => {
    setSubmitting(true);
    setError(null);
    try {
      const convId = await createOrOpenDirectChatApi(peerUid);
      onDataChanged?.();
      onOpenConversation(convId);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not open chat.');
    } finally {
      setSubmitting(false);
    }
  };

  const handlePasteNumber = async () => {
    setError(null);
    try {
      if (navigator.clipboard && typeof navigator.clipboard.readText === 'function') {
        const clip = await navigator.clipboard.readText();
        const extracted = extractPrivateNumberDigits(clip || '');
        if (extracted) {
          setNumberDigits(extracted);
          return;
        }
      }
    } catch {
      // clipboard restricted
    }
    setError('Paste the 10-digit MEET YOU Number directly into the Number field.');
  };

  const handleSaveNewContact = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!matchedUser) {
      setError(`Enter a valid 10-digit ${appName} Number first.`);
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      if (matchedUser.uid !== currentUser.uid) {
        await addContactApi(matchedUser.uid);
      }
      const convId = await createOrOpenDirectChatApi(matchedUser.uid);
      onDataChanged?.();
      onOpenConversation(convId);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save contact.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleGroupPhotoUpload = async (file: File) => {
    setUploadingPhoto(true);
    setError(null);
    try {
      const res = await uploadMediaFile(file, file.name);
      setGroupPhotoURL(res.mediaUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to upload group photo.');
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleCreateGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!groupTitle.trim()) {
      setError('Please enter a group name.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const created = await createGroupChatApi({
        title: groupTitle.trim().slice(0, 64),
        description: groupDesc.trim().slice(0, 280),
        photoURL: groupPhotoURL || undefined,
        memberUids: selectedMemberUids,
        onlyAdminsPost,
        onlyAdminsEditInfo: true,
        allowMemberInvites: true,
        approveNewMembers,
        allowMediaSharing,
        allowPollsAndEvents: false,
        topicsEnabled: true,
        disappearingSec,
      });
      onDataChanged?.();
      onOpenConversation(created.convId);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create group.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleJoinGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    const code = extractInviteCode(joinInput);
    if (!code) {
      setError('Enter a valid invite code or invite link.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const res = await joinGroupByCodeApi(code);
      onDataChanged?.();
      if (res.pendingApproval) {
        setJoinNotice(`Join request sent to ${res.title || 'the group'}. You will join once an admin approves.`);
      } else {
        onOpenConversation(res.convId);
        onClose();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to join group.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleStartGroupCall = (callType: 'voice' | 'video') => {
    if (!onStartCall) return;
    const target = contacts.find((c) => c.contactUid === callSelectedUid);
    if (!target) {
      setError('Select a contact to start calling.');
      return;
    }
    onStartCall(
      { uid: target.contactUid, name: target.displayName, photo: target.photoURL },
      callType,
    );
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-md h-[92vh] sm:h-[82vh] bg-[#F4F6F8] dark:bg-[#0D151E] text-[#102A43] dark:text-white rounded-t-3xl sm:rounded-3xl border border-slate-200 dark:border-slate-800 flex flex-col overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Sheet Header */}
        <div className="px-4 py-3.5 bg-white dark:bg-[#111B21] border-b border-slate-200 dark:border-slate-800 flex items-center justify-between shrink-0">
          {view === 'menu' ? (
            <div className="w-9" />
          ) : (
            <button
              type="button"
              onClick={() => {
                setError(null);
                setView('menu');
              }}
              className="min-h-[36px] inline-flex items-center gap-1 text-xs font-semibold text-[#0284C7] dark:text-[#38BDF8]"
            >
              <ChevronLeft className="w-5 h-5" />
              <span>Back</span>
            </button>
          )}

          <h2 className="font-display font-bold text-base text-[#102A43] dark:text-white">
            {view === 'menu' && 'New Chat'}
            {view === 'add-contact' && 'Add Contact'}
            {view === 'create-group' && 'Create Group'}
            {view === 'join-group' && 'Join Group'}
            {view === 'group-call' && 'New Group Call'}
          </h2>

          {view === 'add-contact' ? (
            <button
              type="button"
              disabled={!matchedUser || submitting}
              onClick={() => void handleSaveNewContact()}
              className="min-h-[36px] px-2 text-xs font-bold text-[#0284C7] dark:text-[#38BDF8] disabled:opacity-40"
            >
              {submitting ? 'Saving...' : 'Done'}
            </button>
          ) : (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="w-9 h-9 rounded-full bg-slate-100 dark:bg-[#1F2C34] flex items-center justify-center text-slate-500 dark:text-slate-300"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Sheet Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {error && (
            <div className="p-3 rounded-2xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900/60 text-red-700 dark:text-red-300 text-xs">
              {error}
            </div>
          )}

          {view === 'menu' && (
            <>
              {/* Action List (IMG_7068) */}
              <div className="rounded-2xl bg-white dark:bg-[#162230] border border-slate-200/80 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800 overflow-hidden">
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setView('group-call');
                  }}
                  className="w-full px-4 py-3.5 flex items-center gap-3.5 hover:bg-slate-50 dark:hover:bg-[#1C2C3E] text-left transition-colors"
                >
                  <PhoneCall className="w-5 h-5 text-[#0284C7] dark:text-[#87CEEB] shrink-0" />
                  <span className="text-sm font-medium">New Group Call</span>
                </button>

                {canCreateGroup && (
                  <button
                    type="button"
                    onClick={() => {
                      setError(null);
                      setView('create-group');
                    }}
                    className="w-full px-4 py-3.5 flex items-center gap-3.5 hover:bg-slate-50 dark:hover:bg-[#1C2C3E] text-left transition-colors"
                  >
                    <Users className="w-5 h-5 text-[#0284C7] dark:text-[#87CEEB] shrink-0" />
                    <span className="text-sm font-medium">Create Group</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setView('join-group');
                  }}
                  className="w-full px-4 py-3.5 flex items-center gap-3.5 hover:bg-slate-50 dark:hover:bg-[#1C2C3E] text-left transition-colors"
                >
                  <Link2 className="w-5 h-5 text-[#0284C7] dark:text-[#87CEEB] shrink-0" />
                  <span className="text-sm font-medium">Join Group with Link or Code</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setView('add-contact');
                  }}
                  className="w-full px-4 py-3.5 flex items-center gap-3.5 hover:bg-slate-50 dark:hover:bg-[#1C2C3E] text-left transition-colors"
                >
                  <UserPlus className="w-5 h-5 text-[#0284C7] dark:text-[#87CEEB] shrink-0" />
                  <span className="text-sm font-medium">Add Contact</span>
                </button>
              </div>

              {/* Contact Directory inside Start Chat */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between px-1">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Contact Directory ({contacts.length})
                  </h3>
                  <span className="text-[11px] font-mono-tabular text-slate-400">
                    My ID: {formatPrivateNumber(currentUser.privateNumber)}
                  </span>
                </div>

                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={dirSearch}
                    onChange={(e) => setDirSearch(e.target.value)}
                    placeholder="Search saved contacts or paste your 10-digit number"
                    className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-white dark:bg-[#162230] border border-slate-200 dark:border-slate-800 text-xs text-[#102A43] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#87CEEB]"
                  />
                </div>

                {dirSearch.replace(/\D/g, '').length === 10 &&
                  dirSearch.replace(/\D/g, '') === currentUser.privateNumber && (
                    <button
                      type="button"
                      onClick={() => void handleOpenContactChat(currentUser.uid)}
                      className="w-full p-3.5 rounded-2xl bg-[#EAF7FC] dark:bg-[#16324F] border border-[#0284C7]/40 flex items-center justify-between gap-3 text-left"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="w-10 h-10 rounded-full bg-[#0284C7] text-white flex items-center justify-center shrink-0">
                          <Bookmark className="w-5 h-5" />
                        </span>
                        <div className="min-w-0">
                          <div className="text-sm font-bold text-[#102A43] dark:text-white">
                            Saved Messages
                          </div>
                          <div className="text-[11px] font-mono-tabular text-[#0284C7] dark:text-[#87CEEB]">
                            {formatPrivateNumber(currentUser.privateNumber)} · Message yourself
                          </div>
                        </div>
                      </div>
                      <MessageSquare className="w-4 h-4 text-[#0284C7] dark:text-[#87CEEB] shrink-0" />
                    </button>
                  )}

                {filteredContacts.length === 0 ? (
                  <div className="p-6 rounded-2xl bg-white dark:bg-[#162230] border border-slate-200 dark:border-slate-800 text-center space-y-3">
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {contacts.length === 0
                        ? `No saved contacts yet. Tap Add Contact above to add someone with their 10-digit ${appName} Number.`
                        : 'No matching contacts in your directory.'}
                    </p>
                    <button
                      type="button"
                      onClick={() => setView('add-contact')}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0284C7] text-white text-xs font-semibold"
                    >
                      <UserPlus className="w-3.5 h-3.5" />
                      <span>Add Contact</span>
                    </button>
                  </div>
                ) : (
                  <div className="rounded-2xl bg-white dark:bg-[#162230] border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800 overflow-hidden">
                    {filteredContacts.map((c) => (
                      <div
                        key={c.contactUid}
                        className="px-3.5 py-2.5 flex items-center justify-between gap-2.5 hover:bg-slate-50 dark:hover:bg-[#1C2C3E]"
                      >
                        <button
                          type="button"
                          onClick={() => void handleOpenContactChat(c.contactUid)}
                          className="flex-1 min-w-0 flex items-center gap-3 text-left"
                        >
                          <Avatar src={c.photoURL} name={c.displayName} size="md" />
                          <div className="min-w-0">
                            <div className="text-sm font-semibold text-[#102A43] dark:text-white truncate flex items-center gap-1">
                              <span className="truncate">{c.displayName}</span>
                              <VerifiedBadge verified={c.verified} size="xs" />
                            </div>
                            <div className="text-[11px] font-mono-tabular text-slate-500 dark:text-slate-400 truncate">
                              {c.privateNumber ? formatPrivateNumber(c.privateNumber) : `@${c.username || 'member'}`}
                            </div>
                          </div>
                        </button>
                        <div className="flex items-center gap-1 shrink-0">
                          {onStartCall && (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  onStartCall(
                                    { uid: c.contactUid, name: c.displayName, photo: c.photoURL },
                                    'voice',
                                  );
                                  onClose();
                                }}
                                title="Voice Call"
                                className="w-8 h-8 rounded-full bg-slate-100 dark:bg-[#233242] text-[#0284C7] dark:text-[#87CEEB] flex items-center justify-center"
                              >
                                <Phone className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  onStartCall(
                                    { uid: c.contactUid, name: c.displayName, photo: c.photoURL },
                                    'video',
                                  );
                                  onClose();
                                }}
                                title="Video Call"
                                className="w-8 h-8 rounded-full bg-slate-100 dark:bg-[#233242] text-[#0284C7] dark:text-[#87CEEB] flex items-center justify-center"
                              >
                                <Video className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            onClick={() => void handleOpenContactChat(c.contactUid)}
                            title="Chat"
                            className="w-8 h-8 rounded-full bg-[#EAF7FC] dark:bg-[#1E3A5F] text-[#0284C7] dark:text-[#87CEEB] flex items-center justify-center"
                          >
                            <MessageSquare className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}

          {/* Add Contact View matching IMG_7069 */}
          {view === 'add-contact' && (
            <form onSubmit={handleSaveNewContact} className="space-y-4">
              <div className="flex items-start gap-4 px-1 pt-2">
                <div className="flex flex-col items-center gap-1 shrink-0">
                  {matchedUser ? (
                    <Avatar src={matchedUser.photoURL} name={matchedUser.displayName} size="lg" />
                  ) : (
                    <div className="w-16 h-16 rounded-full bg-slate-200 dark:bg-[#1E2E3E] flex items-center justify-center text-slate-400">
                      <Camera className="w-6 h-6" />
                    </div>
                  )}
                </div>

                <div className="flex-1 rounded-2xl bg-white dark:bg-[#162230] border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800 overflow-hidden">
                  <input
                    type="text"
                    value={firstName}
                    onChange={(e) => setFirstName(e.target.value)}
                    placeholder="First name"
                    className="w-full px-3.5 py-3 bg-transparent text-sm text-[#102A43] dark:text-white placeholder:text-slate-400 focus:outline-none"
                  />
                  <input
                    type="text"
                    value={lastName}
                    onChange={(e) => setLastName(e.target.value)}
                    placeholder="Last name"
                    className="w-full px-3.5 py-3 bg-transparent text-sm text-[#102A43] dark:text-white placeholder:text-slate-400 focus:outline-none"
                  />
                </div>
              </div>

              <div className="rounded-2xl bg-white dark:bg-[#162230] border border-slate-200 dark:border-slate-800 overflow-hidden">
                <div className="px-3.5 py-3 flex items-center gap-3">
                  <span className="text-xs font-semibold text-[#0284C7] dark:text-[#38BDF8] whitespace-nowrap">
                    {appName} Number
                  </span>
                  <input
                    type="tel"
                    inputMode="numeric"
                    autoFocus
                    maxLength={14}
                    value={numberDigits}
                    onChange={(e) => setNumberDigits(extractPrivateNumberDigits(e.target.value))}
                    onPaste={(e) => {
                      const txt = e.clipboardData.getData('text');
                      if (txt) {
                        e.preventDefault();
                        setNumberDigits(extractPrivateNumberDigits(txt));
                      }
                    }}
                    placeholder="10-digit Number"
                    className="flex-1 min-w-0 bg-transparent text-sm font-mono-tabular text-[#102A43] dark:text-white placeholder:text-slate-400 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => void handlePasteNumber()}
                    className="px-2.5 py-1 rounded-lg bg-[#EAF7FC] dark:bg-[#1E3A5F] text-[11px] font-semibold text-[#0284C7] dark:text-[#38BDF8] flex items-center gap-1"
                  >
                    <ClipboardPaste className="w-3 h-3" />
                    <span>Paste</span>
                  </button>
                </div>
              </div>

              {lookupLoading && (
                <div className="flex items-center gap-2 text-xs text-slate-500 px-1">
                  <Loader2 className="w-4 h-4 animate-spin text-[#0284C7]" />
                  <span>Looking up {formatPrivateNumber(numberDigits)}...</span>
                </div>
              )}

              {matchedUser && (
                <div className="p-3.5 rounded-2xl bg-white dark:bg-[#162230] border border-[#0284C7]/40 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    {matchedUser.uid === currentUser.uid ? (
                      <span className="w-10 h-10 rounded-full bg-[#0284C7] text-white flex items-center justify-center shrink-0">
                        <Bookmark className="w-5 h-5" />
                      </span>
                    ) : (
                      <Avatar src={matchedUser.photoURL} name={matchedUser.displayName} size="md" />
                    )}
                    <div className="min-w-0">
                      <div className="text-sm font-bold text-[#102A43] dark:text-white truncate flex items-center gap-1">
                        <span className="truncate">
                          {matchedUser.uid === currentUser.uid ? 'Saved Messages' : matchedUser.displayName}
                        </span>
                        {matchedUser.uid !== currentUser.uid && (
                          <VerifiedBadge verified={matchedUser.verified} size="xs" />
                        )}
                      </div>
                      <div className="text-[11px] font-mono-tabular text-[#0284C7] dark:text-[#38BDF8]">
                        {formatPrivateNumber(matchedUser.privateNumber)}
                        {matchedUser.uid === currentUser.uid ? ' · Note to self' : ''}
                      </div>
                    </div>
                  </div>
                  <Check className="w-5 h-5 text-emerald-500 shrink-0" />
                </div>
              )}

              {searchedOnce && numberDigits.length === 10 && !matchedUser && !lookupLoading && (
                <div className="p-3 rounded-xl bg-amber-500/10 text-amber-600 dark:text-amber-300 text-xs">
                  No account found for {formatPrivateNumber(numberDigits)}. Check the 10 digits and try again.
                </div>
              )}

              <button
                type="submit"
                disabled={!matchedUser || submitting}
                className="w-full min-h-[46px] rounded-2xl bg-[#0284C7] hover:bg-[#0369A1] text-white text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-50"
              >
                {submitting ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : matchedUser?.uid === currentUser.uid ? (
                  <Bookmark className="w-4 h-4" />
                ) : (
                  <UserPlus className="w-4 h-4" />
                )}
                <span>
                  {matchedUser?.uid === currentUser.uid ? 'Open Saved Messages' : 'Save Contact & Start Chat'}
                </span>
              </button>
            </form>
          )}

          {/* Create Group View */}
          {view === 'create-group' && (
            <form onSubmit={handleCreateGroup} className="space-y-4">
              <div className="flex items-center gap-3">
                <input
                  ref={groupPhotoInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleGroupPhotoUpload(f);
                  }}
                />
                <button
                  type="button"
                  onClick={() => groupPhotoInputRef.current?.click()}
                  className="w-16 h-16 rounded-full bg-white dark:bg-[#162230] border border-slate-200 dark:border-slate-700 flex items-center justify-center overflow-hidden shrink-0"
                >
                  {uploadingPhoto ? (
                    <Loader2 className="w-5 h-5 animate-spin text-[#0284C7]" />
                  ) : groupPhotoURL ? (
                    <img src={groupPhotoURL} alt="Group avatar" className="w-full h-full object-cover" />
                  ) : (
                    <Camera className="w-5 h-5 text-slate-400" />
                  )}
                </button>
                <div className="flex-1 space-y-2">
                  <input
                    type="text"
                    required
                    maxLength={64}
                    value={groupTitle}
                    onChange={(e) => setGroupTitle(e.target.value)}
                    placeholder="Group name"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-[#162230] border border-slate-200 dark:border-slate-800 text-sm text-[#102A43] dark:text-white"
                  />
                  <input
                    type="text"
                    maxLength={280}
                    value={groupDesc}
                    onChange={(e) => setGroupDesc(e.target.value)}
                    placeholder="Description (optional)"
                    className="w-full px-3.5 py-2 rounded-xl bg-white dark:bg-[#162230] border border-slate-200 dark:border-slate-800 text-xs text-[#102A43] dark:text-white"
                  />
                </div>
              </div>

              <div className="rounded-2xl bg-white dark:bg-[#162230] border border-slate-200 dark:border-slate-800 p-3 space-y-2.5 text-xs">
                <div className="font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider text-[11px]">
                  Group Permissions
                </div>
                <label className="flex items-center justify-between cursor-pointer">
                  <span>Only admins can send messages</span>
                  <input
                    type="checkbox"
                    checked={onlyAdminsPost}
                    onChange={(e) => setOnlyAdminsPost(e.target.checked)}
                    className="w-4 h-4 accent-[#0284C7]"
                  />
                </label>
                <label className="flex items-center justify-between cursor-pointer">
                  <span>Approve new members before joining</span>
                  <input
                    type="checkbox"
                    checked={approveNewMembers}
                    onChange={(e) => setApproveNewMembers(e.target.checked)}
                    className="w-4 h-4 accent-[#0284C7]"
                  />
                </label>
                <label className="flex items-center justify-between cursor-pointer">
                  <span>Allow media sharing</span>
                  <input
                    type="checkbox"
                    checked={allowMediaSharing}
                    onChange={(e) => setAllowMediaSharing(e.target.checked)}
                    className="w-4 h-4 accent-[#0284C7]"
                  />
                </label>
                <div className="flex items-center justify-between">
                  <span>Disappearing messages</span>
                  <select
                    value={disappearingSec}
                    onChange={(e) => setDisappearingSec(Number(e.target.value))}
                    className="px-2 py-1 rounded-lg bg-[#F4F6F8] dark:bg-[#0D1B2A] border border-slate-200 dark:border-slate-700 text-xs"
                  >
                    <option value={0}>Off</option>
                    <option value={86400}>24 hours</option>
                    <option value={604800}>7 days</option>
                    <option value={7776000}>90 days</option>
                  </select>
                </div>
              </div>

              {contacts.length > 0 && (
                <div className="rounded-2xl bg-white dark:bg-[#162230] border border-slate-200 dark:border-slate-800 p-3 space-y-2">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Add Contacts ({selectedMemberUids.length} selected)
                  </div>
                  <div className="max-h-40 overflow-y-auto space-y-1">
                    {contacts.map((c) => {
                      const picked = selectedMemberUids.includes(c.contactUid);
                      return (
                        <button
                          key={c.contactUid}
                          type="button"
                          onClick={() =>
                            setSelectedMemberUids((prev) =>
                              prev.includes(c.contactUid)
                                ? prev.filter((id) => id !== c.contactUid)
                                : [...prev, c.contactUid],
                            )
                          }
                          className={`w-full px-2.5 py-2 rounded-xl flex items-center justify-between text-xs ${
                            picked ? 'bg-[#EAF7FC] dark:bg-[#1E3A5F]' : 'hover:bg-slate-50 dark:hover:bg-[#1C2C3E]'
                          }`}
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <Avatar src={c.photoURL} name={c.displayName} size="sm" />
                            <span className="font-semibold truncate">{c.displayName}</span>
                          </div>
                          {picked && <Check className="w-4 h-4 text-[#0284C7] shrink-0" />}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full min-h-[46px] rounded-2xl bg-[#0284C7] hover:bg-[#0369A1] text-white text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-60"
              >
                {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
                <span>Create Group</span>
              </button>
            </form>
          )}

          {/* Join Group View */}
          {view === 'join-group' && (
            <form onSubmit={handleJoinGroup} className="space-y-4">
              {joinNotice && (
                <div className="p-3.5 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-600 dark:text-emerald-300 text-xs">
                  {joinNotice}
                </div>
              )}
              <div className="rounded-2xl bg-white dark:bg-[#162230] border border-slate-200 dark:border-slate-800 p-4 space-y-3">
                <label className="block text-xs font-semibold text-[#102A43] dark:text-slate-200">
                  Paste Group Invite Link or Code
                </label>
                <input
                  type="text"
                  required
                  autoFocus
                  value={joinInput}
                  onChange={(e) => setJoinInput(e.target.value)}
                  placeholder="e.g. GRP-AB12CD or https://..."
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#F4F6F8] dark:bg-[#0D1B2A] border border-slate-200 dark:border-slate-700 text-sm font-mono-tabular"
                />
                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full min-h-[44px] rounded-xl bg-[#0284C7] hover:bg-[#0369A1] text-white text-sm font-semibold flex items-center justify-center gap-2"
                >
                  {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Link2 className="w-4 h-4" />}
                  <span>Join Group</span>
                </button>
              </div>
            </form>
          )}

          {/* New Group Call View */}
          {view === 'group-call' && (
            <div className="space-y-4">
              <div className="rounded-2xl bg-white dark:bg-[#162230] border border-slate-200 dark:border-slate-800 p-3 space-y-2">
                <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                  Pick a contact to call
                </div>
                {contacts.length === 0 ? (
                  <p className="text-xs text-slate-400 py-4 text-center">
                    Add a contact first to start a voice or video call.
                  </p>
                ) : (
                  <div className="max-h-64 overflow-y-auto space-y-1">
                    {contacts.map((c) => (
                      <button
                        key={c.contactUid}
                        type="button"
                        onClick={() => setCallSelectedUid(c.contactUid)}
                        className={`w-full px-3 py-2 rounded-xl flex items-center justify-between text-xs ${
                          callSelectedUid === c.contactUid
                            ? 'bg-[#EAF7FC] dark:bg-[#1E3A5F]'
                            : 'hover:bg-slate-50 dark:hover:bg-[#1C2C3E]'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <Avatar src={c.photoURL} name={c.displayName} size="sm" />
                          <div className="text-left min-w-0">
                            <div className="font-semibold truncate">{c.displayName}</div>
                            {c.privateNumber && (
                              <div className="text-[11px] font-mono-tabular text-slate-400">
                                {formatPrivateNumber(c.privateNumber)}
                              </div>
                            )}
                          </div>
                        </div>
                        {callSelectedUid === c.contactUid && <Check className="w-4 h-4 text-[#0284C7]" />}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  disabled={!callSelectedUid}
                  onClick={() => handleStartGroupCall('voice')}
                  className="min-h-[46px] rounded-2xl bg-[#0284C7] hover:bg-[#0369A1] text-white text-xs font-semibold flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  <Phone className="w-4 h-4" />
                  <span>Voice Call</span>
                </button>
                <button
                  type="button"
                  disabled={!callSelectedUid}
                  onClick={() => handleStartGroupCall('video')}
                  className="min-h-[46px] rounded-2xl bg-[#102A43] dark:bg-[#38BDF8] text-white dark:text-[#0D151E] text-xs font-semibold flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  <Video className="w-4 h-4" />
                  <span>Video Call</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
