import React, { useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Heart,
  Info,
  MessageSquare,
  Phone,
  Plus,
  QrCode,
  Search,
  UserPlus,
  Users,
  Video,
  X,
} from 'lucide-react';
import {
  addContactApi,
  createOrOpenDirectChatApi,
  lookupUserByNumberApi,
  removeContactApi,
  toggleFavouriteApi,
} from '../lib/apiClient';
import { safeCopyText } from '../lib/browserCompat';
import { Avatar } from './Avatar';
import { ProfilePhotoModal, type ProfilePhotoTarget } from './ProfilePhotoModal';
import { VerifiedBadge } from './VerifiedBadge';
import {
  formatPrivateNumber,
  type ContactItem,
  type UserProfile,
} from '../types/meetyou';

interface ContactsViewProps {
  currentUser: UserProfile;
  contacts: ContactItem[];
  favourites: string[];
  onlineUids: Set<string>;
  onOpenChat: (convId: string) => void;
  onStartCall: (peer: { uid: string; name: string; photo?: string }, callType: 'voice' | 'video', convId?: string) => void;
  onOpenKeypad?: () => void;
  onDataChanged: () => void;
}

export const ContactsView: React.FC<ContactsViewProps> = ({
  currentUser,
  contacts,
  favourites,
  onlineUids,
  onOpenChat,
  onStartCall,
  onOpenKeypad,
  onDataChanged,
}) => {
  const [search, setSearch] = useState('');
  const [onlyFavourites, setOnlyFavourites] = useState(false);
  const [showBanner, setShowBanner] = useState(true);
  const [showAddModal, setShowAddModal] = useState(false);
  const [showMyCardModal, setShowMyCardModal] = useState(false);
  const [profilePhotoTarget, setProfilePhotoTarget] = useState<ProfilePhotoTarget | null>(null);
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [copiedNum, setCopiedNum] = useState(false);

  // Directory search inside Add Contact modal (IMG_7069 layout)
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [dirQuery, setDirQuery] = useState('');
  const [dirResults, setDirResults] = useState<UserProfile[]>([]);
  const [searching, setSearching] = useState(false);
  const [savingAdd, setSavingAdd] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const favSet = useMemo(() => new Set(favourites), [favourites]);
  const contactSet = useMemo(() => new Set(contacts.map((c) => c.contactUid)), [contacts]);

  const filteredContacts = useMemo(() => {
    const q = search.trim().toLowerCase();
    const digits = q.replace(/\D/g, '');
    return contacts
      .filter((c) => (!onlyFavourites ? true : favSet.has(c.contactUid)))
      .filter((c) => {
        if (!q) return true;
        if (c.displayName.toLowerCase().includes(q)) return true;
        if ((c.username || '').toLowerCase().includes(q)) return true;
        if (digits && (c.privateNumber || '').includes(digits)) return true;
        return false;
      });
  }, [contacts, onlyFavourites, favSet, search]);

  const handleCopyInvite = async () => {
    const text = `Join me on MEET YOU! Add my 10-digit Private Number: ${formatPrivateNumber(currentUser.privateNumber)}`;
    const ok = await safeCopyText(text);
    if (ok) {
      setCopiedInvite(true);
      window.setTimeout(() => setCopiedInvite(false), 2000);
    }
  };

  const handleCopyMyNumber = async () => {
    const ok = await safeCopyText(currentUser.privateNumber);
    if (ok) {
      setCopiedNum(true);
      window.setTimeout(() => setCopiedNum(false), 1800);
    }
  };

  const handleRunDirectorySearch = async (raw: string) => {
    const clean = raw.replace(/\D/g, '').slice(0, 10);
    setDirQuery(clean);
    if (clean.length < 10) {
      setDirResults([]);
      setSearching(false);
      return;
    }
    setSearching(true);
    try {
      const user = await lookupUserByNumberApi(clean);
      setDirResults(user ? [user] : []);
    } catch {
      setDirResults([]);
    } finally {
      setSearching(false);
    }
  };

  const openAddModal = () => {
    setFirstName('');
    setLastName('');
    setDirQuery('');
    setDirResults([]);
    setSearching(false);
    setSavingAdd(false);
    setShowAddModal(true);
  };

  const handleChatContact = async (uid: string) => {
    try {
      setActionError(null);
      const convId = await createOrOpenDirectChatApi(uid);
      onDataChanged();
      onOpenChat(convId);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to open chat.');
    }
  };

  return (
    <div className="flex-1 h-full overflow-y-auto bg-[#F4F6F8] dark:bg-[#0D1B2A] p-4 sm:p-6">
      <div className="max-w-3xl mx-auto space-y-5 pb-24 md:pb-8">
        {/* IMG_6998 Top Header: Invite | Contacts | + */}
        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => void handleCopyInvite()}
            className="min-h-[40px] px-2 text-sm font-semibold text-[#0284C7] dark:text-[#87CEEB] hover:opacity-80"
          >
            {copiedInvite ? 'Copied!' : 'Invite'}
          </button>
          <h1 className="font-display text-lg sm:text-xl font-bold text-[#102A43] dark:text-white">
            Contacts
          </h1>
          <button
            type="button"
            onClick={openAddModal}
            aria-label="Add contact"
            className="w-9 h-9 rounded-full bg-[#0284C7] text-white flex items-center justify-center hover:opacity-95"
          >
            <Plus className="w-5 h-5" />
          </button>
        </div>

        {/* Search bar */}
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name or 10-digit number"
            className="w-full min-h-[42px] pl-10 pr-4 py-2 rounded-xl bg-white dark:bg-[#102A43] border border-slate-200 dark:border-slate-800 text-sm text-[#102A43] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#87CEEB]"
          />
        </div>

        {actionError && (
          <div className="px-3.5 py-2.5 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60 text-xs text-red-700 dark:text-red-300 flex items-center justify-between gap-2">
            <span>{actionError}</span>
            <button type="button" onClick={() => setActionError(null)} className="shrink-0">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Own Identity Card Row (matching IMG_6998) */}
        <div className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-slate-800 rounded-2xl p-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3.5 min-w-0">
            <button
              type="button"
              onClick={() =>
                setProfilePhotoTarget({
                  src: currentUser.photoURL,
                  name: currentUser.displayName,
                  privateNumber: currentUser.privateNumber,
                  verified: currentUser.verified,
                })
              }
              aria-label="View your profile photo full screen"
              className="rounded-full shrink-0 focus:outline-none focus:ring-2 focus:ring-[#87CEEB]"
            >
              <Avatar src={currentUser.photoURL} name={currentUser.displayName} size="lg" />
            </button>
            <div className="min-w-0">
              <div className="font-display font-bold text-base text-[#102A43] dark:text-white truncate flex items-center gap-1.5">
                <span className="truncate">{currentUser.displayName}</span>
                <VerifiedBadge verified={currentUser.verified} size="sm" />
              </div>
              <div className="text-sm font-mono-tabular font-semibold text-[#0284C7] dark:text-[#87CEEB]">
                {formatPrivateNumber(currentUser.privateNumber)}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setShowMyCardModal(true)}
            aria-label="My private number details"
            className="w-10 h-10 rounded-full hover:bg-slate-100 dark:hover:bg-[#16324F] text-[#0284C7] dark:text-[#87CEEB] flex items-center justify-center shrink-0"
          >
            <Info className="w-5 h-5" />
          </button>
        </div>

        {/* Quick Circular Buttons: Keypad & Favourites */}
        <div className="flex items-center gap-6 px-2">
          <button
            type="button"
            onClick={() => (onOpenKeypad ? onOpenKeypad() : openAddModal())}
            className="flex flex-col items-center gap-1.5 group"
          >
            <span className="w-12 h-12 rounded-full bg-white dark:bg-[#16324F] border border-slate-200 dark:border-slate-700 flex items-center justify-center text-[#102A43] dark:text-white group-hover:border-[#87CEEB]">
              <svg viewBox="0 0 24 24" className="w-5 h-5 fill-current">
                {[4, 11, 18].map((y) =>
                  [5, 12, 19].map((x) => <circle key={`${x}-${y}`} cx={x} cy={y} r="1.7" />),
                )}
              </svg>
            </span>
            <span className="text-xs font-medium text-slate-600 dark:text-slate-300">Keypad</span>
          </button>

          <button
            type="button"
            onClick={() => setOnlyFavourites((v) => !v)}
            className="flex flex-col items-center gap-1.5 group"
          >
            <span
              className={`w-12 h-12 rounded-full border flex items-center justify-center transition-colors ${
                onlyFavourites
                  ? 'bg-[#0284C7] border-transparent text-white'
                  : 'bg-white dark:bg-[#16324F] border-slate-200 dark:border-slate-700 text-[#102A43] dark:text-white'
              }`}
            >
              <Heart className={`w-5 h-5 ${onlyFavourites ? 'fill-current' : ''}`} />
            </span>
            <span className="text-xs font-medium text-slate-600 dark:text-slate-300">Favourites</span>
          </button>
        </div>

        {/* Dismissible Info Banner */}
        {showBanner && (
          <div className="bg-white dark:bg-[#13293D] border border-slate-200 dark:border-slate-800 rounded-2xl p-4 flex items-start gap-3">
            <div className="w-6 h-6 rounded-full bg-slate-100 dark:bg-white/10 flex items-center justify-center shrink-0 mt-0.5 text-[#102A43] dark:text-white">
              <Info className="w-3.5 h-3.5" />
            </div>
            <div className="flex-1 min-w-0 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              <div className="font-display font-bold text-sm text-[#102A43] dark:text-white mb-0.5">
                Private Number Directory
              </div>
              Search members by their 10-digit Private Number or display name to add them here without exposing personal phone numbers.{' '}
              <button
                type="button"
                onClick={openAddModal}
                className="font-semibold text-[#0284C7] dark:text-[#87CEEB] hover:underline"
              >
                Find People
              </button>
            </div>
            <button
              type="button"
              onClick={() => setShowBanner(false)}
              aria-label="Dismiss banner"
              className="p-1 text-slate-400 hover:text-slate-600 dark:hover:text-white"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Contacts List */}
        <div className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-slate-800 rounded-2xl divide-y divide-slate-100 dark:divide-slate-800">
          {filteredContacts.length === 0 ? (
            <div className="p-8 text-center space-y-3">
              <Users className="w-9 h-9 mx-auto text-[#87CEEB]" />
              <div className="text-sm font-semibold text-[#102A43] dark:text-white">
                {onlyFavourites ? 'No favourite contacts yet' : 'No saved contacts yet'}
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Tap the + button at the top right to add friends by 10-digit Private Number.
              </p>
              <button
                type="button"
                onClick={openAddModal}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-[#EAF7FC] dark:bg-[#16324F] text-[#0284C7] dark:text-[#87CEEB] text-xs font-semibold"
              >
                Browse Members
              </button>
            </div>
          ) : (
            filteredContacts.map((c) => {
              const isFav = favSet.has(c.contactUid);
              const isOnline = onlineUids.has(c.contactUid);
              return (
                <div key={c.contactUid} className="p-3.5 sm:p-4 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <button
                      type="button"
                      onClick={() =>
                        setProfilePhotoTarget({
                          src: c.customPhotoURL || c.photoURL,
                          name: c.displayName,
                          privateNumber: c.privateNumber,
                          verified: c.verified,
                        })
                      }
                      aria-label={`View ${c.displayName} profile photo full screen`}
                      className="rounded-full shrink-0 focus:outline-none focus:ring-2 focus:ring-[#87CEEB]"
                    >
                      <Avatar src={c.customPhotoURL || c.photoURL} name={c.displayName} size="md" online={isOnline} />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleChatContact(c.contactUid)}
                      className="min-w-0 flex-1 text-left"
                    >
                      <div className="font-semibold text-sm text-[#102A43] dark:text-white truncate flex items-center gap-1">
                        <span className="truncate">{c.displayName}</span>
                        <VerifiedBadge verified={c.verified} size="xs" />
                      </div>
                      <div className="text-xs font-mono-tabular text-slate-500 dark:text-slate-400 truncate">
                        {formatPrivateNumber(c.privateNumber) || `@${c.username}`}
                      </div>
                    </button>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        void toggleFavouriteApi(c.contactUid)
                          .then(() => onDataChanged())
                          .catch((err) =>
                            setActionError(err instanceof Error ? err.message : 'Unable to update favourite.'),
                          )
                      }
                      title={isFav ? 'Remove favourite' : 'Add to favourites'}
                      className={`w-9 h-9 rounded-xl flex items-center justify-center ${
                        isFav
                          ? 'text-rose-500 bg-rose-50 dark:bg-rose-950/40'
                          : 'text-slate-400 hover:bg-slate-100 dark:hover:bg-[#16324F]'
                      }`}
                    >
                      <Heart className={`w-4 h-4 ${isFav ? 'fill-current' : ''}`} />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleChatContact(c.contactUid)}
                      title="Message"
                      className="w-9 h-9 rounded-xl text-[#0284C7] dark:text-[#87CEEB] hover:bg-[#EAF7FC] dark:hover:bg-[#16324F] flex items-center justify-center"
                    >
                      <MessageSquare className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onStartCall({ uid: c.contactUid, name: c.displayName, photo: c.photoURL }, 'voice')}
                      title="Voice call"
                      className="w-9 h-9 rounded-xl text-[#0284C7] dark:text-[#87CEEB] hover:bg-[#EAF7FC] dark:hover:bg-[#16324F] flex items-center justify-center"
                    >
                      <Phone className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onStartCall({ uid: c.contactUid, name: c.displayName, photo: c.photoURL }, 'video')}
                      title="Video call"
                      className="w-9 h-9 rounded-xl text-[#0284C7] dark:text-[#87CEEB] hover:bg-[#EAF7FC] dark:hover:bg-[#16324F] flex items-center justify-center"
                    >
                      <Video className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void removeContactApi(c.contactUid)
                          .then(() => onDataChanged())
                          .catch((err) =>
                            setActionError(err instanceof Error ? err.message : 'Unable to remove contact.'),
                          )
                      }
                      title="Remove contact"
                      className="w-9 h-9 rounded-xl text-slate-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-950/30 flex items-center justify-center"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Add Contact Modal (IMG_7069 style) */}
      {showAddModal && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setShowAddModal(false)}
        >
          <div
            className="w-full max-w-md bg-white dark:bg-[#0D1F2D] border border-slate-200 dark:border-slate-800 rounded-t-3xl sm:rounded-3xl overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header: < | Info | Done */}
            <div className="px-4 py-3.5 bg-[#F8FAFC] dark:bg-[#13293D] border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="w-9 h-9 rounded-full hover:bg-slate-200/70 dark:hover:bg-white/10 flex items-center justify-center text-[#0284C7] dark:text-[#87CEEB]"
                aria-label="Back"
              >
                <X className="w-5 h-5" />
              </button>
              <h2 className="font-display font-bold text-base text-[#102A43] dark:text-white">
                Add Contact
              </h2>
              <button
                type="button"
                disabled={savingAdd || dirResults.length === 0}
                onClick={async () => {
                  const target = dirResults[0];
                  if (!target) return;
                  setSavingAdd(true);
                  try {
                    if (!contactSet.has(target.uid)) {
                      await addContactApi(target.uid);
                      onDataChanged();
                    }
                    setShowAddModal(false);
                  } catch (err) {
                    setActionError(err instanceof Error ? err.message : 'Unable to add contact.');
                  } finally {
                    setSavingAdd(false);
                  }
                }}
                className="px-2 py-1 text-sm font-semibold text-[#0284C7] dark:text-[#87CEEB] disabled:opacity-40"
              >
                {savingAdd ? 'Saving...' : 'Done'}
              </button>
            </div>

            <div className="p-5 space-y-5">
              {/* Avatar Preview + First / Last Name fields */}
              <div className="flex items-center gap-4">
                <div className="w-16 h-16 rounded-full bg-slate-100 dark:bg-[#16324F] flex items-center justify-center shrink-0 overflow-hidden border border-slate-200 dark:border-slate-700">
                  {dirResults[0] ? (
                    <Avatar src={dirResults[0].photoURL} name={dirResults[0].displayName} size="lg" />
                  ) : (
                    <UserPlus className="w-7 h-7 text-slate-400 dark:text-slate-300" />
                  )}
                </div>
                <div className="flex-1 divide-y divide-slate-200 dark:divide-slate-700 border-b border-slate-200 dark:border-slate-700">
                  <input
                    type="text"
                    value={firstName}
                    onChange={(e) => setFirstName(e.target.value)}
                    placeholder="First name (optional)"
                    className="w-full py-2 bg-transparent text-sm text-[#102A43] dark:text-white placeholder:text-slate-400 focus:outline-none"
                  />
                  <input
                    type="text"
                    value={lastName}
                    onChange={(e) => setLastName(e.target.value)}
                    placeholder="Last name (optional)"
                    className="w-full py-2 bg-transparent text-sm text-[#102A43] dark:text-white placeholder:text-slate-400 focus:outline-none"
                  />
                </div>
              </div>

              {/* 10-Digit MEET YOU Number Box */}
              <div className="rounded-2xl bg-[#F4F6F8] dark:bg-[#13293D] border border-slate-200 dark:border-slate-800 divide-y divide-slate-200 dark:divide-slate-800 overflow-hidden">
                <div className="px-4 py-3 flex items-center gap-3">
                  <span className="w-6 h-6 rounded-full bg-red-500 text-white flex items-center justify-center text-xs font-bold shrink-0">
                    –
                  </span>
                  <span className="text-xs font-semibold text-[#102A43] dark:text-white whitespace-nowrap">
                    MEET YOU Number
                  </span>
                  <input
                    type="tel"
                    inputMode="numeric"
                    autoFocus
                    value={dirQuery}
                    onChange={(e) => void handleRunDirectorySearch(e.target.value)}
                    placeholder="10 digits..."
                    className="flex-1 min-w-0 bg-transparent text-sm font-mono-tabular text-[#102A43] dark:text-white placeholder:text-slate-400 focus:outline-none text-right"
                  />
                </div>
                <div className="px-4 py-2.5 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                  <span>Enter all 10 digits to find a member</span>
                  <span className="font-mono-tabular">{dirQuery.length}/10</span>
                </div>
              </div>

              {/* Lookup Result */}
              <div className="min-h-[84px]">
                {searching ? (
                  <div className="p-5 text-center text-xs text-slate-500 dark:text-slate-400">
                    Looking up MEET YOU Number...
                  </div>
                ) : dirQuery.length < 10 ? (
                  <div className="p-5 text-center text-xs text-slate-500 dark:text-slate-400">
                    Type a member&apos;s 10-digit MEET YOU Number above to connect.
                  </div>
                ) : dirResults.length === 0 ? (
                  <div className="p-5 text-center text-xs text-red-500 dark:text-red-400">
                    No MEET YOU account found for {formatPrivateNumber(dirQuery)}.
                  </div>
                ) : (
                  dirResults.map((u) => {
                    const added = contactSet.has(u.uid);
                    return (
                      <div
                        key={u.uid}
                        className="p-3.5 rounded-2xl bg-[#F4F6F8] dark:bg-[#13293D] border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <Avatar src={u.photoURL} name={u.displayName} size="md" online={u.isOnline} />
                          <div className="min-w-0">
                            <div className="text-sm font-semibold text-[#102A43] dark:text-white truncate flex items-center gap-1">
                              <span className="truncate">{u.displayName}</span>
                              <VerifiedBadge verified={u.verified} size="xs" />
                            </div>
                            <div className="text-xs font-mono-tabular text-[#0284C7] dark:text-[#87CEEB]">
                              {formatPrivateNumber(u.privateNumber)}
                            </div>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              if (!added) {
                                await addContactApi(u.uid);
                                onDataChanged();
                              }
                              await handleChatContact(u.uid);
                              setShowAddModal(false);
                            } catch (err) {
                              setActionError(err instanceof Error ? err.message : 'Unable to add contact.');
                            }
                          }}
                          className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-[#0284C7] dark:bg-[#87CEEB] text-white dark:text-[#102A43] text-xs font-semibold flex items-center gap-1.5 shrink-0"
                        >
                          {added ? <MessageSquare className="w-3.5 h-3.5" /> : <UserPlus className="w-3.5 h-3.5" />}
                          <span>{added ? 'Chat' : 'Add & Chat'}</span>
                        </button>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* My Identity QR / Number Modal */}
      {showMyCardModal && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setShowMyCardModal(false)}
        >
          <div
            className="w-full max-w-sm bg-white dark:bg-[#102A43] border border-slate-200 dark:border-slate-700 rounded-2xl p-6 text-center space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <Avatar src={currentUser.photoURL} name={currentUser.displayName} size="xl" className="mx-auto" />
            <div>
              <h3 className="font-display font-bold text-lg text-[#102A43] dark:text-white flex items-center justify-center gap-1.5">
                <span>{currentUser.displayName}</span>
                <VerifiedBadge verified={currentUser.verified} size="sm" />
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">@{currentUser.username}</p>
            </div>
            <div className="p-4 rounded-2xl bg-[#F4F6F8] dark:bg-[#0D1B2A] space-y-2">
              <QrCode className="w-16 h-16 mx-auto text-[#0284C7] dark:text-[#87CEEB]" />
              <div className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold">
                10-Digit Private Number
              </div>
              <div className="font-mono-tabular text-2xl font-bold text-[#102A43] dark:text-white">
                {formatPrivateNumber(currentUser.privateNumber)}
              </div>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => void handleCopyMyNumber()}
                className="flex-1 min-h-[42px] rounded-xl bg-[#0284C7] text-white text-xs font-semibold flex items-center justify-center gap-1.5"
              >
                {copiedNum ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                <span>{copiedNum ? 'Copied' : 'Copy Number'}</span>
              </button>
              <button
                type="button"
                onClick={() => setShowMyCardModal(false)}
                className="min-h-[42px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-[#102A43] dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#16324F]"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      <ProfilePhotoModal
        target={profilePhotoTarget}
        onClose={() => setProfilePhotoTarget(null)}
      />
    </div>
  );
};
