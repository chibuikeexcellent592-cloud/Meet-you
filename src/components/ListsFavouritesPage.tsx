import React, { useMemo, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronUp,
  FolderOpen,
  Heart,
  ListChecks,
  Loader2,
  MessageSquare,
  Phone,
  Plus,
  Trash2,
  UserPlus,
  Video,
} from 'lucide-react';
import {
  createOrOpenDirectChatApi,
  toggleFavouriteApi,
  updateMyProfile,
} from '../lib/apiClient';
import { Avatar } from './Avatar';
import { ProfilePhotoModal, type ProfilePhotoTarget } from './ProfilePhotoModal';
import { VerifiedBadge } from './VerifiedBadge';
import {
  formatPrivateNumber,
  type ContactItem,
  type CustomChatList,
  type UserChatPointer,
  type UserProfile,
} from '../types/meetyou';

interface ListsFavouritesPageProps {
  currentUser: UserProfile;
  contacts: ContactItem[];
  favourites: string[];
  chats: UserChatPointer[];
  onlineUids?: Set<string>;
  onBack: () => void;
  onProfileUpdated: (profile: UserProfile) => void;
  onDataChanged: () => Promise<void> | void;
  onOpenChat: (convId: string) => void;
  onOpenListInChats: (listId: string) => void;
  onStartCall: (peer: { uid: string; name: string; photo?: string }, callType: 'voice' | 'video', convId?: string) => void;
}

export const ListsFavouritesPage: React.FC<ListsFavouritesPageProps> = ({
  currentUser,
  contacts,
  favourites,
  chats,
  onlineUids,
  onBack,
  onProfileUpdated,
  onDataChanged,
  onOpenChat,
  onOpenListInChats,
  onStartCall,
}) => {
  const [tab, setTab] = useState<'lists' | 'favourites'>('lists');
  const [newListName, setNewListName] = useState('');
  const [creatingList, setCreatingList] = useState(false);
  const [expandedListId, setExpandedListId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [profilePhotoTarget, setProfilePhotoTarget] = useState<ProfilePhotoTarget | null>(null);

  const customLists = useMemo(() => currentUser.customLists || [], [currentUser.customLists]);
  const favSet = useMemo(() => new Set(favourites), [favourites]);

  const favouriteContacts = useMemo(
    () => contacts.filter((c) => favSet.has(c.contactUid)),
    [contacts, favSet],
  );
  const otherContacts = useMemo(
    () => contacts.filter((c) => !favSet.has(c.contactUid)),
    [contacts, favSet],
  );

  const flash = (msg: string) => {
    setNotice(msg);
    window.setTimeout(() => setNotice(null), 2400);
  };

  const handleCreateList = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newListName.trim().slice(0, 32);
    if (!clean) return;
    setCreatingList(true);
    setError(null);
    const nextList: CustomChatList = {
      id: `lst_${Date.now().toString(36)}`,
      name: clean,
      convIds: [],
    };
    try {
      const updated = await updateMyProfile({
        customLists: [...customLists, nextList],
      });
      onProfileUpdated(updated);
      setNewListName('');
      setExpandedListId(nextList.id);
      flash(`Created "${clean}" list.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create list.');
    } finally {
      setCreatingList(false);
    }
  };

  const handleDeleteList = async (listId: string) => {
    setBusyId(listId);
    setError(null);
    try {
      const next = customLists.filter((l) => l.id !== listId);
      const updated = await updateMyProfile({ customLists: next });
      onProfileUpdated(updated);
      if (expandedListId === listId) setExpandedListId(null);
      flash('List deleted.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete list.');
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleConvInList = async (listId: string, convId: string) => {
    setBusyId(`${listId}:${convId}`);
    setError(null);
    const next = customLists.map((lst) => {
      if (lst.id !== listId) return lst;
      const exists = lst.convIds.includes(convId);
      return {
        ...lst,
        convIds: exists ? lst.convIds.filter((id) => id !== convId) : [...lst.convIds, convId],
      };
    });
    try {
      const updated = await updateMyProfile({ customLists: next });
      onProfileUpdated(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update list.');
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleFavourite = async (contactUid: string) => {
    setBusyId(`fav:${contactUid}`);
    setError(null);
    try {
      await toggleFavouriteApi(contactUid);
      await Promise.resolve(onDataChanged());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update Favourites.');
    } finally {
      setBusyId(null);
    }
  };

  const handleOpenPeerChat = async (contactUid: string) => {
    setBusyId(`chat:${contactUid}`);
    setError(null);
    try {
      const cid = await createOrOpenDirectChatApi(contactUid);
      onBack();
      onOpenChat(cid);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to open chat.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-[#F4F6F8] dark:bg-[#0B141A] text-[#102A43] dark:text-white flex flex-col">
      {/* Header */}
      <header className="sticky top-0 z-20 bg-white/95 dark:bg-[#111B21]/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 px-3 sm:px-6 h-14 flex items-center justify-between gap-3 shrink-0">
        <button
          type="button"
          onClick={onBack}
          className="min-h-[44px] px-2 rounded-xl hover:bg-slate-100 dark:hover:bg-[#1F2C34] flex items-center gap-1 text-xs font-semibold text-[#0284C7] dark:text-[#87CEEB]"
        >
          <ChevronLeft className="w-5 h-5" />
          <span>Settings</span>
        </button>

        <h1 className="font-display font-bold text-sm sm:text-base text-[#102A43] dark:text-white truncate">
          Lists &amp; Favourites
        </h1>

        <div className="w-20" />
      </header>

      <main className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 pb-safe">
        <div className="max-w-2xl mx-auto space-y-5">
          {/* Segmented Page Tabs */}
          <div className="grid grid-cols-2 p-1 rounded-2xl bg-white dark:bg-[#161F27] border border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setTab('lists')}
              className={`min-h-[44px] rounded-xl text-xs font-semibold flex items-center justify-center gap-2 transition-colors ${
                tab === 'lists'
                  ? 'bg-[#0284C7] text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-[#1C2A33]'
              }`}
            >
              <ListChecks className="w-4 h-4" />
              <span>Chat Lists ({customLists.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('favourites')}
              className={`min-h-[44px] rounded-xl text-xs font-semibold flex items-center justify-center gap-2 transition-colors ${
                tab === 'favourites'
                  ? 'bg-[#0284C7] text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-[#1C2A33]'
              }`}
            >
              <Heart className="w-4 h-4" />
              <span>Favourites ({favouriteContacts.length})</span>
            </button>
          </div>

          {error && (
            <div className="p-3 rounded-2xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/50 text-xs text-red-700 dark:text-red-300">
              {error}
            </div>
          )}
          {notice && (
            <div className="p-3 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900/50 text-xs text-emerald-700 dark:text-emerald-300">
              {notice}
            </div>
          )}

          {tab === 'lists' ? (
            <div className="space-y-4">
              {/* Create List Card */}
              <form
                onSubmit={(e) => void handleCreateList(e)}
                className="p-4 rounded-2xl bg-white dark:bg-[#161F27] border border-slate-200 dark:border-slate-800 space-y-2.5"
              >
                <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                  Create a new chat filter list (Work, Family, VIP...)
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    maxLength={32}
                    value={newListName}
                    onChange={(e) => setNewListName(e.target.value)}
                    placeholder="List name..."
                    className="flex-1 min-h-[44px] px-3.5 py-2 rounded-xl bg-[#F4F6F8] dark:bg-[#0B141A] border border-slate-200 dark:border-slate-700 text-sm text-[#102A43] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#87CEEB]"
                  />
                  <button
                    type="submit"
                    disabled={!newListName.trim() || creatingList}
                    className="min-h-[44px] px-4 rounded-xl bg-[#0284C7] hover:bg-[#0369A1] text-white text-xs font-bold flex items-center gap-1.5 disabled:opacity-50 shrink-0"
                  >
                    {creatingList ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
                    <span>Create</span>
                  </button>
                </div>
              </form>

              {/* Existing Lists */}
              {customLists.length === 0 ? (
                <div className="p-8 rounded-2xl bg-white dark:bg-[#161F27] border border-slate-200 dark:border-slate-800 text-center space-y-2">
                  <ListChecks className="w-9 h-9 mx-auto text-[#87CEEB]" />
                  <div className="text-sm font-bold text-[#102A43] dark:text-white">No custom lists yet</div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Organize conversations into dedicated filter tabs at the top of your Chats screen.
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {customLists.map((lst) => {
                    const isExpanded = expandedListId === lst.id;
                    const activeChatsInList = chats.filter((c) => lst.convIds.includes(c.convId));
                    return (
                      <div
                        key={lst.id}
                        className="rounded-2xl bg-white dark:bg-[#161F27] border border-slate-200 dark:border-slate-800 overflow-hidden"
                      >
                        <div className="p-4 flex items-center justify-between gap-3">
                          <button
                            type="button"
                            onClick={() => setExpandedListId(isExpanded ? null : lst.id)}
                            className="flex-1 min-w-0 flex items-center gap-3 text-left"
                          >
                            <div className="w-10 h-10 rounded-xl bg-[#EAF7FC] dark:bg-[#16324F] text-[#0284C7] dark:text-[#87CEEB] flex items-center justify-center shrink-0">
                              <ListChecks className="w-5 h-5" />
                            </div>
                            <div className="min-w-0">
                              <div className="font-display font-bold text-sm text-[#102A43] dark:text-white truncate">
                                {lst.name}
                              </div>
                              <div className="text-xs text-slate-500 dark:text-slate-400 font-mono-tabular">
                                {activeChatsInList.length} chat{activeChatsInList.length === 1 ? '' : 's'}
                              </div>
                            </div>
                          </button>

                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                onBack();
                                onOpenListInChats(lst.id);
                              }}
                              className="min-h-[38px] px-3 rounded-xl bg-[#EAF7FC] dark:bg-[#16324F] text-[#0284C7] dark:text-[#87CEEB] text-xs font-semibold flex items-center gap-1"
                            >
                              <FolderOpen className="w-3.5 h-3.5" />
                              <span className="hidden sm:inline">Open</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setExpandedListId(isExpanded ? null : lst.id)}
                              aria-label="Manage chats in list"
                              className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-[#1F2C34] flex items-center justify-center text-slate-600 dark:text-slate-300"
                            >
                              {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                            </button>
                            <button
                              type="button"
                              disabled={busyId === lst.id}
                              onClick={() => void handleDeleteList(lst.id)}
                              aria-label={`Delete ${lst.name} list`}
                              className="w-9 h-9 rounded-xl bg-red-50 dark:bg-red-950/30 text-red-600 dark:text-red-400 flex items-center justify-center disabled:opacity-50"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>

                        {isExpanded && (
                          <div className="border-t border-slate-100 dark:border-slate-800 px-4 py-3 bg-[#F8FAFC] dark:bg-[#101920] space-y-2">
                            <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                              Select chats to include in &ldquo;{lst.name}&rdquo;:
                            </div>
                            {chats.length === 0 ? (
                              <p className="text-xs text-slate-400 py-2">No chats available yet.</p>
                            ) : (
                              <div className="max-h-64 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 rounded-xl bg-white dark:bg-[#161F27] border border-slate-200/80 dark:border-slate-800">
                                {chats.map((c) => {
                                  const included = lst.convIds.includes(c.convId);
                                  return (
                                    <button
                                      key={c.convId}
                                      type="button"
                                      disabled={busyId === `${lst.id}:${c.convId}`}
                                      onClick={() => void handleToggleConvInList(lst.id, c.convId)}
                                      className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2.5 text-left hover:bg-slate-50 dark:hover:bg-[#1C2A33]"
                                    >
                                      <div className="flex items-center gap-2.5 min-w-0">
                                        <Avatar src={c.photoURL} name={c.title} size="sm" />
                                        <div className="min-w-0">
                                          <div className="text-xs font-semibold text-[#102A43] dark:text-white truncate flex items-center gap-1">
                                            <span className="truncate">{c.title}</span>
                                            <VerifiedBadge verified={c.peerVerified || c.isOfficialSystemAccount} size="xs" />
                                          </div>
                                          <div className="text-[11px] text-slate-400 truncate">
                                            {c.type === 'group' ? 'Group' : formatPrivateNumber(c.peerNumber) || 'Direct chat'}
                                          </div>
                                        </div>
                                      </div>
                                      <span
                                        className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 ${
                                          included
                                            ? 'bg-[#0284C7] text-white'
                                            : 'border border-slate-300 dark:border-slate-600'
                                        }`}
                                      >
                                        {included && <Check className="w-3.5 h-3.5" />}
                                      </span>
                                    </button>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-4">
              {/* Favourite Contacts Card */}
              <div className="rounded-2xl bg-white dark:bg-[#161F27] border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800 overflow-hidden">
                <div className="px-4 py-3 flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                    Starred Favourites
                  </span>
                  <span className="text-xs font-mono-tabular text-[#0284C7] dark:text-[#87CEEB] font-semibold">
                    {favouriteContacts.length}
                  </span>
                </div>

                {favouriteContacts.length === 0 ? (
                  <div className="p-8 text-center space-y-2">
                    <Heart className="w-9 h-9 mx-auto text-rose-400" />
                    <div className="text-sm font-bold text-[#102A43] dark:text-white">No favourite contacts yet</div>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Add people below to keep them pinned in your Favourites list and filter bar.
                    </p>
                  </div>
                ) : (
                  favouriteContacts.map((c) => {
                    const photo = c.customPhotoURL || c.photoURL;
                    return (
                      <div key={c.contactUid} className="p-3.5 sm:px-4 flex items-center justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0 flex-1">
                          <button
                            type="button"
                            onClick={() =>
                              setProfilePhotoTarget({
                                src: photo,
                                name: c.displayName,
                                privateNumber: c.privateNumber,
                                verified: c.verified,
                              })
                            }
                            aria-label={`View ${c.displayName} photo full screen`}
                            className="rounded-full shrink-0"
                          >
                            <Avatar src={photo} name={c.displayName} size="md" online={Boolean(onlineUids?.has(c.contactUid))} />
                          </button>
                          <div className="min-w-0">
                            <div className="font-semibold text-sm text-[#102A43] dark:text-white truncate flex items-center gap-1">
                              <span className="truncate">{c.displayName}</span>
                              <VerifiedBadge verified={c.verified} size="xs" />
                            </div>
                            <div className="text-xs font-mono-tabular text-slate-500 dark:text-slate-400 truncate">
                              {formatPrivateNumber(c.privateNumber) || `@${c.username}`}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            disabled={busyId === `chat:${c.contactUid}`}
                            onClick={() => void handleOpenPeerChat(c.contactUid)}
                            title="Open chat"
                            className="w-9 h-9 rounded-xl bg-[#EAF7FC] dark:bg-[#16324F] text-[#0284C7] dark:text-[#87CEEB] flex items-center justify-center"
                          >
                            <MessageSquare className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onStartCall(
                                { uid: c.contactUid, name: c.displayName, photo },
                                'voice',
                              )
                            }
                            title="Voice call"
                            className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-[#1F2C34] text-[#102A43] dark:text-white flex items-center justify-center"
                          >
                            <Phone className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onStartCall(
                                { uid: c.contactUid, name: c.displayName, photo },
                                'video',
                              )
                            }
                            title="Video call"
                            className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-[#1F2C34] text-[#102A43] dark:text-white flex items-center justify-center"
                          >
                            <Video className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            disabled={busyId === `fav:${c.contactUid}`}
                            onClick={() => void handleToggleFavourite(c.contactUid)}
                            title="Remove from Favourites"
                            className="w-9 h-9 rounded-xl bg-rose-50 dark:bg-rose-950/40 text-rose-500 flex items-center justify-center"
                          >
                            <Heart className="w-4 h-4 fill-current" />
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              {/* Add Contacts to Favourites */}
              {otherContacts.length > 0 && (
                <div className="rounded-2xl bg-white dark:bg-[#161F27] border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800 overflow-hidden">
                  <div className="px-4 py-3 text-xs font-semibold text-slate-500 dark:text-slate-400">
                    Add from Saved Contacts
                  </div>
                  {otherContacts.map((c) => {
                    const photo = c.customPhotoURL || c.photoURL;
                    return (
                      <div key={c.contactUid} className="p-3.5 sm:px-4 flex items-center justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <Avatar src={photo} name={c.displayName} size="sm" online={Boolean(onlineUids?.has(c.contactUid))} />
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-[#102A43] dark:text-white truncate">
                              {c.displayName}
                            </div>
                            <div className="text-[11px] font-mono-tabular text-slate-400 truncate">
                              {formatPrivateNumber(c.privateNumber)}
                            </div>
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={busyId === `fav:${c.contactUid}`}
                          onClick={() => void handleToggleFavourite(c.contactUid)}
                          className="min-h-[36px] px-3 rounded-xl bg-[#EAF7FC] dark:bg-[#16324F] text-[#0284C7] dark:text-[#87CEEB] text-xs font-semibold flex items-center gap-1.5 shrink-0"
                        >
                          <UserPlus className="w-3.5 h-3.5" />
                          <span>Add</span>
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </main>

      <ProfilePhotoModal
        target={profilePhotoTarget}
        onClose={() => setProfilePhotoTarget(null)}
      />
    </div>
  );
};
