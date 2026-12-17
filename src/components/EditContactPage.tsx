import React, { useState } from 'react';
import {
  Ban,
  Check,
  ChevronLeft,
  Copy,
  Flag,
  Heart,
  Loader2,
  Trash2,
} from 'lucide-react';
import {
  addContactApi,
  blockUserApi,
  clearChatApi,
  toggleFavouriteApi,
  unblockUserApi,
  updateContactApi,
} from '../lib/apiClient';
import { safeCopyText } from '../lib/browserCompat';
import { Avatar } from './Avatar';
import { VerifiedBadge } from './VerifiedBadge';
import {
  formatPrivateNumber,
  type ContactItem,
  type UserProfile,
} from '../types/meetyou';

interface EditContactPageProps {
  peer: UserProfile;
  convId: string;
  existingContact?: ContactItem;
  isFavourite: boolean;
  isBlocked: boolean;
  appName: string;
  onBack: () => void;
  onSaved: () => Promise<void> | void;
  onReportPeer: (peer: { uid: string; name: string }) => void;
}

export const EditContactPage: React.FC<EditContactPageProps> = ({
  peer,
  convId,
  existingContact,
  isFavourite: initialFavourite,
  isBlocked: initialBlocked,
  appName,
  onBack,
  onSaved,
  onReportPeer,
}) => {
  const initialFirst =
    existingContact?.firstName ||
    existingContact?.nickname ||
    peer.displayName.split(/\s+/)[0] ||
    peer.displayName;
  const initialLast =
    existingContact?.lastName ||
    (existingContact?.firstName ? '' : peer.displayName.split(/\s+/).slice(1).join(' '));

  const [firstName, setFirstName] = useState(initialFirst);
  const [lastName, setLastName] = useState(initialLast);
  const [nickname, setNickname] = useState(existingContact?.nickname || '');
  const [notes, setNotes] = useState(existingContact?.notes || '');
  const [isFavourite, setIsFavourite] = useState(initialFavourite);
  const [isBlocked, setIsBlocked] = useState(initialBlocked);
  const [saving, setSaving] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [copiedNum, setCopiedNum] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    const derivedNickname =
      nickname.trim() || [firstName.trim(), lastName.trim()].filter(Boolean).join(' ') || peer.displayName;
    try {
      if (existingContact) {
        await updateContactApi(peer.uid, {
          firstName: firstName.trim(),
          lastName: lastName.trim(),
          nickname: derivedNickname,
          notes: notes.trim(),
        });
      } else {
        await addContactApi(peer.uid, {
          firstName: firstName.trim(),
          lastName: lastName.trim(),
          nickname: derivedNickname,
          notes: notes.trim(),
        });
      }
      await onSaved();
      onBack();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save contact details.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleFav = async () => {
    setActionBusy(true);
    setError(null);
    try {
      const res = await toggleFavouriteApi(peer.uid);
      setIsFavourite(res.isFavourite);
      await onSaved();
      setNotice(res.isFavourite ? 'Added to Favourites.' : 'Removed from Favourites.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update Favourites.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleToggleBlock = async () => {
    setActionBusy(true);
    setError(null);
    try {
      if (isBlocked) {
        await unblockUserApi(peer.uid);
        setIsBlocked(false);
        setNotice(`${peer.displayName} unblocked.`);
      } else {
        await blockUserApi(peer.uid, peer.displayName);
        setIsBlocked(true);
        setNotice(`${peer.displayName} blocked.`);
      }
      await onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update block state.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleClearChat = async () => {
    if (!convId) return;
    setActionBusy(true);
    setError(null);
    try {
      await clearChatApi(convId);
      setConfirmClear(false);
      await onSaved();
      setNotice('Chat history cleared.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to clear chat.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleCopyNumber = async () => {
    const ok = await safeCopyText(peer.privateNumber);
    if (ok) {
      setCopiedNum(true);
      window.setTimeout(() => setCopiedNum(false), 1800);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-[#F4F6F8] dark:bg-[#0B141A] text-[#102A43] dark:text-white flex flex-col">
      {/* Header */}
      <header className="sticky top-0 z-20 bg-white/95 dark:bg-[#111B21]/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 px-3 sm:px-6 h-14 flex items-center justify-between gap-3 shrink-0">
        <button
          type="button"
          onClick={onBack}
          className="min-h-[40px] px-2.5 rounded-xl hover:bg-slate-100 dark:hover:bg-[#1F2C34] flex items-center gap-1 text-xs font-semibold text-[#0284C7] dark:text-[#87CEEB]"
        >
          <ChevronLeft className="w-5 h-5" />
          <span>Cancel</span>
        </button>

        <h1 className="font-display font-bold text-sm sm:text-base text-[#102A43] dark:text-white">
          Edit contact
        </h1>

        <button
          type="submit"
          form="edit-contact-form"
          disabled={saving}
          className="min-h-[38px] px-4 rounded-xl bg-[#0284C7] hover:bg-[#0369A1] text-white text-xs font-bold flex items-center gap-1.5 disabled:opacity-50"
        >
          {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'Save'}
        </button>
      </header>

      <main className="flex-1 overflow-y-auto px-4 sm:px-6 py-6 pb-safe">
        <div className="max-w-lg mx-auto space-y-5">
          {/* Contact Identity Card */}
          <div className="p-5 rounded-3xl bg-white dark:bg-[#111B21] border border-slate-200 dark:border-slate-800 flex flex-col items-center text-center space-y-2.5">
            <Avatar src={peer.photoURL} name={peer.displayName} size="xl" />
            <div className="flex items-center gap-1.5">
              <span className="font-display text-lg font-bold text-[#102A43] dark:text-white">
                {peer.displayName}
              </span>
              <VerifiedBadge verified={peer.verified} size="sm" />
            </div>
            <button
              type="button"
              onClick={() => void handleCopyNumber()}
              className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[#EAF7FC] dark:bg-[#16324F] text-[#0284C7] dark:text-[#87CEEB] text-xs font-mono-tabular font-semibold"
            >
              <span>{formatPrivateNumber(peer.privateNumber)}</span>
              {copiedNum ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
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

          {/* Form Fields */}
          <form
            id="edit-contact-form"
            onSubmit={handleSave}
            className="bg-white dark:bg-[#111B21] border border-slate-200 dark:border-slate-800 rounded-3xl p-4 sm:p-5 space-y-4"
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1.5">
                  First name
                </label>
                <input
                  type="text"
                  maxLength={40}
                  value={firstName}
                  onChange={(e) => setFirstName(e.target.value)}
                  placeholder="First name"
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-[#F4F6F8] dark:bg-[#1A262E] border border-slate-200 dark:border-slate-700 text-sm text-[#102A43] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#87CEEB]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1.5">
                  Last name
                </label>
                <input
                  type="text"
                  maxLength={40}
                  value={lastName}
                  onChange={(e) => setLastName(e.target.value)}
                  placeholder="Last name"
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-[#F4F6F8] dark:bg-[#1A262E] border border-slate-200 dark:border-slate-700 text-sm text-[#102A43] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#87CEEB]"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1.5">
                Custom Display Nickname
              </label>
              <input
                type="text"
                maxLength={48}
                value={nickname}
                onChange={(e) => setNickname(e.target.value)}
                placeholder={peer.displayName}
                className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-[#F4F6F8] dark:bg-[#1A262E] border border-slate-200 dark:border-slate-700 text-sm text-[#102A43] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#87CEEB]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1.5">
                Private Number
              </label>
              <input
                type="text"
                readOnly
                value={formatPrivateNumber(peer.privateNumber)}
                className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-[#0D161C] border border-slate-200 dark:border-slate-800 text-sm font-mono-tabular text-slate-500 dark:text-slate-400"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1.5">
                Notes
              </label>
              <textarea
                rows={3}
                maxLength={240}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Add private notes about this contact..."
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#F4F6F8] dark:bg-[#1A262E] border border-slate-200 dark:border-slate-700 text-sm text-[#102A43] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#87CEEB]"
              />
            </div>
          </form>

          {/* Actions Section */}
          <div className="bg-white dark:bg-[#111B21] border border-slate-200 dark:border-slate-800 rounded-3xl divide-y divide-slate-100 dark:divide-slate-800 overflow-hidden">
            <button
              type="button"
              disabled={actionBusy}
              onClick={() => void handleToggleFav()}
              className="w-full min-h-[50px] px-4 py-3 flex items-center justify-between text-sm font-medium hover:bg-slate-50 dark:hover:bg-[#1A262E]"
            >
              <span className="flex items-center gap-3">
                <Heart className={`w-4.5 h-4.5 ${isFavourite ? 'text-rose-500 fill-current' : 'text-slate-400'}`} />
                <span>{isFavourite ? 'Remove from Favourites' : 'Add to Favourites'}</span>
              </span>
            </button>

            {convId && (
              confirmClear ? (
                <div className="p-4 flex items-center justify-between gap-2 bg-amber-50/70 dark:bg-amber-950/20">
                  <span className="text-xs font-semibold text-amber-800 dark:text-amber-300">
                    Clear all messages in this chat?
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setConfirmClear(false)}
                      className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={() => void handleClearChat()}
                      className="px-3 py-1.5 rounded-xl bg-red-600 text-white text-xs font-semibold"
                    >
                      Clear
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={actionBusy}
                  onClick={() => setConfirmClear(true)}
                  className="w-full min-h-[50px] px-4 py-3 flex items-center gap-3 text-sm font-medium text-amber-600 dark:text-amber-400 hover:bg-slate-50 dark:hover:bg-[#1A262E]"
                >
                  <Trash2 className="w-4.5 h-4.5" />
                  <span>Clear Chat</span>
                </button>
              )
            )}

            <button
              type="button"
              disabled={actionBusy}
              onClick={() => void handleToggleBlock()}
              className="w-full min-h-[50px] px-4 py-3 flex items-center gap-3 text-sm font-medium text-red-600 dark:text-red-400 hover:bg-slate-50 dark:hover:bg-[#1A262E]"
            >
              <Ban className="w-4.5 h-4.5" />
              <span>{isBlocked ? `Unblock ${peer.displayName}` : `Block ${peer.displayName}`}</span>
            </button>

            <button
              type="button"
              onClick={() => onReportPeer({ uid: peer.uid, name: peer.displayName })}
              className="w-full min-h-[50px] px-4 py-3 flex items-center gap-3 text-sm font-medium text-red-600 dark:text-red-400 hover:bg-slate-50 dark:hover:bg-[#1A262E]"
            >
              <Flag className="w-4.5 h-4.5" />
              <span>Report to {appName}</span>
            </button>
          </div>
        </div>
      </main>
    </div>
  );
};
