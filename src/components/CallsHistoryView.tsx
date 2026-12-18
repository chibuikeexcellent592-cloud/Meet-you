import React, { useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  Delete,
  Heart,
  Info,
  MoreHorizontal,
  Phone,
  PhoneIncoming,
  PhoneMissed,
  PhoneOutgoing,
  Plus,
  Search,
  Trash2,
  Video,
  X,
} from 'lucide-react';
import {
  createScheduledCallApi,
  deleteScheduledCallApi,
  fetchCallsApi,
  fetchScheduledCallsApi,
  lookupUserByNumberApi,
  toggleFavouriteApi,
} from '../lib/apiClient';
import { formatDuration } from '../lib/media';
import { Avatar } from './Avatar';
import { VerifiedBadge } from './VerifiedBadge';
import {
  formatPrivateNumber,
  formatTimestampShort,
  type CallRecord,
  type ContactItem,
  type ScheduledCallItem,
  type UserProfile,
} from '../types/meetyou';

interface CallsHistoryViewProps {
  currentUser: UserProfile;
  contacts?: ContactItem[];
  favourites?: string[];
  initialShowKeypad?: boolean;
  onConsumeInitialKeypad?: () => void;
  onStartCall: (peer: { uid: string; name: string; photo?: string }, callType: 'voice' | 'video', convId?: string) => void;
  onDataChanged?: () => void;
}

export const CallsHistoryView: React.FC<CallsHistoryViewProps> = ({
  currentUser,
  contacts = [],
  favourites = [],
  initialShowKeypad = false,
  onConsumeInitialKeypad,
  onStartCall,
  onDataChanged,
}) => {
  const [calls, setCalls] = useState<CallRecord[]>([]);
  const [scheduledCalls, setScheduledCalls] = useState<ScheduledCallItem[]>([]);
  const [search, setSearch] = useState('');
  const [onlyFavourites, setOnlyFavourites] = useState(false);

  // Modals matching IMG_6994 quick action buttons
  const [showNewCallModal, setShowNewCallModal] = useState(false);
  const [showScheduleModal, setShowScheduleModal] = useState(false);
  const [showKeypadModal, setShowKeypadModal] = useState(initialShowKeypad);
  const [detailCall, setDetailCall] = useState<CallRecord | null>(null);

  // Keypad dialer state
  const [dialDigits, setDialDigits] = useState('');
  const [dialMatch, setDialMatch] = useState<UserProfile | null>(null);
  const [dialSearching, setDialSearching] = useState(false);

  // New Call directory search
  const [callDirQuery, setCallDirQuery] = useState('');
  const [callDirUsers, setCallDirUsers] = useState<UserProfile[]>([]);

  // Schedule Call state
  const [schedPeerUid, setSchedPeerUid] = useState(contacts[0]?.contactUid || '');
  const [schedTitle, setSchedTitle] = useState('');
  const [schedType, setSchedType] = useState<'voice' | 'video'>('voice');
  const [schedDateTime, setSchedDateTime] = useState(() => {
    const d = new Date(Date.now() + 3600 * 1000);
    return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  });
  const [schedError, setSchedError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const favSet = useMemo(() => new Set(favourites), [favourites]);

  const loadData = async () => {
    const [c, s] = await Promise.all([
      fetchCallsApi().catch(() => [] as CallRecord[]),
      fetchScheduledCallsApi().catch(() => [] as ScheduledCallItem[]),
    ]);
    setCalls(c);
    setScheduledCalls(s);
  };

  useEffect(() => {
    void loadData();
  }, [currentUser.uid]);

  useEffect(() => {
    if (initialShowKeypad) {
      setShowKeypadModal(true);
      onConsumeInitialKeypad?.();
    }
  }, [initialShowKeypad]);

  // Live 10-digit lookup in Keypad (requires full 10 digits)
  useEffect(() => {
    const digits = dialDigits.replace(/\D/g, '');
    if (digits.length !== 10) {
      setDialMatch(null);
      setDialSearching(false);
      return;
    }
    let active = true;
    setDialSearching(true);
    void lookupUserByNumberApi(digits)
      .then((user) => {
        if (!active) return;
        setDialMatch(user);
      })
      .catch(() => {
        if (active) setDialMatch(null);
      })
      .finally(() => {
        if (active) setDialSearching(false);
      });
    return () => {
      active = false;
    };
  }, [dialDigits]);

  const openCallDirectory = async (q = '') => {
    const clean = q.replace(/\D/g, '').slice(0, 10);
    setCallDirQuery(clean);
    setShowNewCallModal(true);
    if (clean.length !== 10) {
      setCallDirUsers([]);
      return;
    }
    try {
      const user = await lookupUserByNumberApi(clean);
      setCallDirUsers(user && user.uid !== currentUser.uid ? [user] : []);
    } catch {
      setCallDirUsers([]);
    }
  };

  const handleCreateScheduledCall = async (e: React.FormEvent) => {
    e.preventDefault();
    setSchedError(null);
    if (!schedPeerUid) {
      setSchedError('Select a contact or search in Contacts first.');
      return;
    }
    const ts = new Date(schedDateTime).getTime();
    if (!Number.isFinite(ts) || ts <= Date.now() - 60_000) {
      setSchedError('Choose a valid upcoming date and time.');
      return;
    }
    try {
      const created = await createScheduledCallApi({
        peerUid: schedPeerUid,
        callType: schedType,
        title: schedTitle.trim() || undefined,
        scheduledAt: ts,
      });
      setScheduledCalls((prev) => [...prev, created].sort((a, b) => a.scheduledAt - b.scheduledAt));
      setShowScheduleModal(false);
      setSchedTitle('');
      onDataChanged?.();
    } catch (err) {
      setSchedError(err instanceof Error ? err.message : 'Unable to schedule call.');
    }
  };

  const filteredCalls = useMemo(() => {
    const q = search.trim().toLowerCase();
    return calls.filter((c) => {
      const isOutgoing = c.callerId === currentUser.uid;
      const peerUid = isOutgoing ? c.calleeId : c.callerId;
      const peerName = (isOutgoing ? c.calleeName : c.callerName) || 'Member';
      if (onlyFavourites && !favSet.has(peerUid)) return false;
      if (q && !peerName.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [calls, search, onlyFavourites, favSet, currentUser.uid]);

  return (
    <div className="flex-1 h-full overflow-y-auto bg-[#F4F6F8] dark:bg-[#0B141A] p-4 sm:p-6">
      <div className="max-w-3xl mx-auto space-y-5 pb-24 md:pb-8">
        {/* Top utility row matching IMG_6994 */}
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={() => setOnlyFavourites((v) => !v)}
              aria-label="Filter calls"
              className="w-9 h-9 rounded-full bg-white dark:bg-[#1C2A33] border border-slate-200 dark:border-slate-800 flex items-center justify-center text-[#102A43] dark:text-white"
            >
              <MoreHorizontal className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => void openCallDirectory('')}
              aria-label="Start new call"
              className="w-9 h-9 rounded-full bg-[#0284C7] text-white flex items-center justify-center hover:opacity-95"
            >
              <Plus className="w-5 h-5" />
            </button>
          </div>

          <h1 className="font-display text-3xl font-extrabold tracking-tight text-[#102A43] dark:text-white">
            Calls
          </h1>

          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Name, number, @username"
              className="w-full min-h-[42px] pl-10 pr-4 py-2 rounded-xl bg-white dark:bg-[#1C2A33] border border-slate-200 dark:border-slate-800 text-sm text-[#102A43] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#87CEEB]"
            />
          </div>
        </div>

        {actionError && (
          <div className="px-3.5 py-2.5 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60 text-xs text-red-700 dark:text-red-300 flex items-center justify-between gap-2">
            <span>{actionError}</span>
            <button type="button" onClick={() => setActionError(null)} className="shrink-0">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* 4 Circular Quick Actions matching IMG_6994 */}
        <div className="grid grid-cols-4 gap-3 pt-1">
          <button
            type="button"
            onClick={() => void openCallDirectory('')}
            className="flex flex-col items-center gap-1.5 group"
          >
            <span className="w-13 h-13 rounded-full bg-white dark:bg-[#1C2A33] border border-slate-200 dark:border-slate-800 flex items-center justify-center text-[#102A43] dark:text-white group-hover:border-[#87CEEB]">
              <Phone className="w-5 h-5" />
            </span>
            <span className="text-xs font-medium text-slate-600 dark:text-slate-300">Call</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setSchedError(null);
              if (!schedPeerUid && contacts[0]) setSchedPeerUid(contacts[0].contactUid);
              setShowScheduleModal(true);
            }}
            className="flex flex-col items-center gap-1.5 group"
          >
            <span className="w-13 h-13 rounded-full bg-white dark:bg-[#1C2A33] border border-slate-200 dark:border-slate-800 flex items-center justify-center text-[#102A43] dark:text-white group-hover:border-[#87CEEB]">
              <Calendar className="w-5 h-5" />
            </span>
            <span className="text-xs font-medium text-slate-600 dark:text-slate-300">Schedule</span>
          </button>

          <button
            type="button"
            onClick={() => setShowKeypadModal(true)}
            className="flex flex-col items-center gap-1.5 group"
          >
            <span className="w-13 h-13 rounded-full bg-white dark:bg-[#1C2A33] border border-slate-200 dark:border-slate-800 flex items-center justify-center text-[#102A43] dark:text-white group-hover:border-[#87CEEB]">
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
              className={`w-13 h-13 rounded-full border flex items-center justify-center transition-colors ${
                onlyFavourites
                  ? 'bg-[#0284C7] border-transparent text-white'
                  : 'bg-white dark:bg-[#1C2A33] border-slate-200 dark:border-slate-800 text-[#102A43] dark:text-white'
              }`}
            >
              <Heart className={`w-5 h-5 ${onlyFavourites ? 'fill-current' : ''}`} />
            </span>
            <span className="text-xs font-medium text-slate-600 dark:text-slate-300">Favourites</span>
          </button>
        </div>

        {/* Upcoming Scheduled Calls (if any) */}
        {scheduledCalls.length > 0 && (
          <section className="space-y-2">
            <h2 className="font-display text-sm font-bold text-[#102A43] dark:text-white">Scheduled</h2>
            <div className="bg-white dark:bg-[#111B21] border border-slate-200 dark:border-slate-800 rounded-2xl divide-y divide-slate-100 dark:divide-slate-800">
              {scheduledCalls.map((sc) => (
                <div key={sc.id} className="p-3.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-[#102A43] dark:text-white truncate">{sc.title}</div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      With {sc.peerName} · {new Date(sc.scheduledAt).toLocaleString()}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        onStartCall({ uid: sc.peerUid, name: sc.peerName }, sc.callType)
                      }
                      className="min-h-[34px] px-3 rounded-xl bg-[#EAF7FC] dark:bg-[#16324F] text-[#0284C7] dark:text-[#87CEEB] text-xs font-semibold"
                    >
                      Join
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void deleteScheduledCallApi(sc.id)
                          .then(() =>
                            setScheduledCalls((prev) => prev.filter((item) => item.id !== sc.id)),
                          )
                          .catch((err) =>
                            setActionError(err instanceof Error ? err.message : 'Unable to delete scheduled call.'),
                          )
                      }
                      className="w-8 h-8 rounded-lg text-slate-400 hover:text-red-500 flex items-center justify-center"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Recent Calls List matching IMG_6994 */}
        <section className="space-y-2.5">
          <h2 className="font-display text-lg font-bold text-[#102A43] dark:text-white">Recent</h2>
          <div className="bg-white dark:bg-[#111B21] border border-slate-200 dark:border-slate-800 rounded-2xl divide-y divide-slate-100 dark:divide-slate-800">
            {filteredCalls.length === 0 ? (
              <div className="p-10 text-center space-y-2">
                <Phone className="w-9 h-9 mx-auto text-[#87CEEB]" />
                <div className="text-sm font-semibold text-[#102A43] dark:text-white">
                  {onlyFavourites ? 'No favourite calls yet' : 'No call history yet'}
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Tap Call or Keypad above to place an encrypted voice or video call.
                </p>
              </div>
            ) : (
              filteredCalls.map((c) => {
                const isOutgoing = c.callerId === currentUser.uid;
                const peerUid = isOutgoing ? c.calleeId : c.callerId;
                const peerName = isOutgoing ? c.calleeName || 'Member' : c.callerName || 'Member';
                const peerPhoto = isOutgoing ? c.calleePhoto : c.callerPhoto;
                const peerVerified = isOutgoing ? c.calleeVerified : c.callerVerified;
                const missed = c.status === 'missed' || c.status === 'rejected' || c.status === 'failed';

                return (
                  <div
                    key={c.id}
                    className="px-4 py-3 flex items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-[#1C2A33] transition-colors"
                  >
                    <button
                      type="button"
                      onClick={() => onStartCall({ uid: peerUid, name: peerName, photo: peerPhoto }, c.callType, c.convId)}
                      className="flex items-center gap-3 min-w-0 flex-1 text-left"
                    >
                      <Avatar src={peerPhoto} name={peerName} size="md" />
                      <div className="min-w-0">
                        <div
                          className={`text-sm font-semibold truncate flex items-center gap-1 ${
                            missed ? 'text-red-500 dark:text-red-400' : 'text-[#102A43] dark:text-white'
                          }`}
                        >
                          <span className="truncate">{peerName}</span>
                          <VerifiedBadge verified={peerVerified} size="xs" />
                        </div>
                        <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                          {c.callType === 'video' ? (
                            <Video className={`w-3.5 h-3.5 ${missed ? 'text-red-500' : ''}`} />
                          ) : missed ? (
                            <PhoneMissed className="w-3.5 h-3.5 text-red-500" />
                          ) : isOutgoing ? (
                            <PhoneOutgoing className="w-3.5 h-3.5" />
                          ) : (
                            <PhoneIncoming className="w-3.5 h-3.5" />
                          )}
                          <span>{missed ? 'Missed' : isOutgoing ? 'Outgoing' : 'Incoming'}</span>
                        </div>
                      </div>
                    </button>

                    <div className="flex items-center gap-3 shrink-0">
                      <span className="text-xs font-mono-tabular text-slate-500 dark:text-slate-400">
                        {formatTimestampShort(c.createdAt) || 'Now'}
                      </span>
                      <button
                        type="button"
                        onClick={() => setDetailCall(c)}
                        aria-label="Call info"
                        className="w-8 h-8 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 dark:text-slate-300 flex items-center justify-center"
                      >
                        <Info className="w-4.5 h-4.5" />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </section>
      </div>

      {/* Keypad Modal (10-Digit Private Number Dialer) */}
      {showKeypadModal && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setShowKeypadModal(false)}
        >
          <div
            className="w-full max-w-xs bg-white dark:bg-[#102A43] border border-slate-200 dark:border-slate-700 rounded-3xl p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <span className="font-display font-bold text-sm text-[#102A43] dark:text-white">
                10-Digit Keypad
              </span>
              <button
                type="button"
                onClick={() => setShowKeypadModal(false)}
                className="w-8 h-8 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="text-center space-y-1 min-h-[60px] flex flex-col justify-center">
              <div className="font-mono-tabular text-2xl font-bold tracking-wider text-[#102A43] dark:text-white">
                {dialDigits ? formatPrivateNumber(dialDigits) : 'Enter 10 digits'}
              </div>
              <div className="text-xs text-[#0284C7] dark:text-[#87CEEB] h-4">
                {dialSearching
                  ? 'Searching directory...'
                  : dialMatch?.uid === currentUser.uid
                    ? 'Own number · Calls unavailable in Saved Messages'
                    : dialMatch
                      ? `Matched: ${dialMatch.displayName}`
                      : dialDigits.length === 10
                        ? 'No member found with this number'
                        : ''}
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2.5">
              {['1', '2', '3', '4', '5', '6', '7', '8', '9', '*', '0', 'del'].map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => {
                    if (key === 'del') setDialDigits((d) => d.slice(0, -1));
                    else if (key !== '*') setDialDigits((d) => (d + key).slice(0, 10));
                  }}
                  className="h-13 rounded-2xl bg-[#F4F6F8] dark:bg-[#0D1B2A] hover:bg-[#EAF7FC] dark:hover:bg-[#16324F] font-display font-bold text-lg text-[#102A43] dark:text-white flex items-center justify-center"
                >
                  {key === 'del' ? <Delete className="w-5 h-5" /> : key}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-2.5 pt-1">
              <button
                type="button"
                disabled={!dialMatch || dialMatch.uid === currentUser.uid}
                onClick={() => {
                  if (!dialMatch || dialMatch.uid === currentUser.uid) return;
                  setShowKeypadModal(false);
                  onStartCall(
                    { uid: dialMatch.uid, name: dialMatch.displayName, photo: dialMatch.photoURL },
                    'voice',
                  );
                }}
                className="min-h-[46px] rounded-2xl bg-[#0284C7] text-white font-semibold text-xs flex items-center justify-center gap-1.5 disabled:opacity-40"
              >
                <Phone className="w-4 h-4" /> Voice
              </button>
              <button
                type="button"
                disabled={!dialMatch || dialMatch.uid === currentUser.uid}
                onClick={() => {
                  if (!dialMatch || dialMatch.uid === currentUser.uid) return;
                  setShowKeypadModal(false);
                  onStartCall(
                    { uid: dialMatch.uid, name: dialMatch.displayName, photo: dialMatch.photoURL },
                    'video',
                  );
                }}
                className="min-h-[46px] rounded-2xl bg-[#102A43] dark:bg-[#87CEEB] text-white dark:text-[#102A43] font-semibold text-xs flex items-center justify-center gap-1.5 disabled:opacity-40"
              >
                <Video className="w-4 h-4" /> Video
              </button>
            </div>
          </div>
        </div>
      )}

      {/* New Call Picker Modal */}
      {showNewCallModal && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setShowNewCallModal(false)}
        >
          <div
            className="w-full max-w-md bg-white dark:bg-[#102A43] border border-slate-200 dark:border-slate-700 rounded-2xl p-5 space-y-4 max-h-[85vh] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display font-bold text-base text-[#102A43] dark:text-white">New Call</h3>
              <button type="button" onClick={() => setShowNewCallModal(false)}>
                <X className="w-4 h-4 text-slate-500" />
              </button>
            </div>
            <input
              type="tel"
              inputMode="numeric"
              autoFocus
              value={callDirQuery}
              onChange={(e) => void openCallDirectory(e.target.value)}
              placeholder="Enter 10-digit Private Number..."
              className="w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-[#F4F6F8] dark:bg-[#0D1B2A] border border-slate-200 dark:border-slate-700 font-mono-tabular text-sm text-[#102A43] dark:text-white placeholder:text-slate-400"
            />
            <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
              {callDirQuery.length < 10 ? (
                <div className="p-6 text-center text-xs text-slate-500">
                  Enter a full 10-digit Private Number to place a call.
                </div>
              ) : callDirUsers.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-500">
                  No MEET YOU member found with this 10-digit number.
                </div>
              ) : null}
              {callDirUsers.map((u) => (
                <div key={u.uid} className="py-3 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <Avatar src={u.photoURL} name={u.displayName} size="sm" online={u.isOnline} />
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-[#102A43] dark:text-white truncate flex items-center gap-1">
                        <span className="truncate">{u.displayName}</span>
                        <VerifiedBadge verified={u.verified} size="xs" />
                      </div>
                      <div className="text-xs font-mono-tabular text-slate-500">
                        {formatPrivateNumber(u.privateNumber)}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setShowNewCallModal(false);
                        onStartCall({ uid: u.uid, name: u.displayName, photo: u.photoURL }, 'voice');
                      }}
                      className="w-9 h-9 rounded-xl bg-[#EAF7FC] dark:bg-[#16324F] text-[#0284C7] dark:text-[#87CEEB] flex items-center justify-center"
                    >
                      <Phone className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setShowNewCallModal(false);
                        onStartCall({ uid: u.uid, name: u.displayName, photo: u.photoURL }, 'video');
                      }}
                      className="w-9 h-9 rounded-xl bg-[#EAF7FC] dark:bg-[#16324F] text-[#0284C7] dark:text-[#87CEEB] flex items-center justify-center"
                    >
                      <Video className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Schedule Call Modal */}
      {showScheduleModal && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setShowScheduleModal(false)}
        >
          <div
            className="w-full max-w-md bg-white dark:bg-[#102A43] border border-slate-200 dark:border-slate-700 rounded-2xl p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display font-bold text-base text-[#102A43] dark:text-white">Schedule Call</h3>
              <button type="button" onClick={() => setShowScheduleModal(false)}>
                <X className="w-4 h-4 text-slate-500" />
              </button>
            </div>
            {schedError && <div className="p-2.5 rounded-xl bg-red-50 dark:bg-red-950/40 text-red-600 dark:text-red-300 text-xs">{schedError}</div>}
            <form onSubmit={handleCreateScheduledCall} className="space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-[#102A43] dark:text-slate-200 mb-1">Contact</label>
                <select
                  value={schedPeerUid}
                  onChange={(e) => setSchedPeerUid(e.target.value)}
                  className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F4F6F8] dark:bg-[#0D1B2A] text-sm text-[#102A43] dark:text-white"
                >
                  <option value="">Select a contact...</option>
                  {contacts.map((c) => (
                    <option key={c.contactUid} value={c.contactUid}>
                      {c.displayName} ({formatPrivateNumber(c.privateNumber)})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#102A43] dark:text-slate-200 mb-1">Title (optional)</label>
                <input
                  type="text"
                  value={schedTitle}
                  onChange={(e) => setSchedTitle(e.target.value)}
                  placeholder="Weekly Sync"
                  className="w-full min-h-[42px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F4F6F8] dark:bg-[#0D1B2A] text-sm text-[#102A43] dark:text-white placeholder:text-slate-400"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#102A43] dark:text-slate-200 mb-1">Call Type</label>
                  <select
                    value={schedType}
                    onChange={(e) => setSchedType(e.target.value as 'voice' | 'video')}
                    className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F4F6F8] dark:bg-[#0D1B2A] text-sm text-[#102A43] dark:text-white"
                  >
                    <option value="voice">Voice Call</option>
                    <option value="video">Video Call</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#102A43] dark:text-slate-200 mb-1">Date &amp; Time</label>
                  <input
                    type="datetime-local"
                    required
                    value={schedDateTime}
                    onChange={(e) => setSchedDateTime(e.target.value)}
                    className="w-full min-h-[42px] px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F4F6F8] dark:bg-[#0D1B2A] text-xs text-[#102A43] dark:text-white"
                  />
                </div>
              </div>
              <button
                type="submit"
                className="w-full min-h-[44px] rounded-xl bg-[#0284C7] text-white text-xs font-semibold"
              >
                Schedule &amp; Notify Contact
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Call Detail Drawer */}
      {detailCall && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setDetailCall(null)}
        >
          <div
            className="w-full max-w-sm bg-white dark:bg-[#102A43] border border-slate-200 dark:border-slate-700 rounded-2xl p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            {(() => {
              const isOut = detailCall.callerId === currentUser.uid;
              const pUid = isOut ? detailCall.calleeId : detailCall.callerId;
              const pName = (isOut ? detailCall.calleeName : detailCall.callerName) || 'Member';
              const pPhoto = isOut ? detailCall.calleePhoto : detailCall.callerPhoto;
              const isFav = favSet.has(pUid);
              return (
                <>
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <Avatar src={pPhoto} name={pName} size="md" />
                      <div>
                        <div className="font-display font-bold text-base text-[#102A43] dark:text-white">
                          {pName}
                        </div>
                        <div className="text-xs text-slate-500 capitalize">
                          {detailCall.callType} · {detailCall.status}
                        </div>
                      </div>
                    </div>
                    <button type="button" onClick={() => setDetailCall(null)}>
                      <X className="w-4 h-4 text-slate-500" />
                    </button>
                  </div>
                  <div className="p-3.5 rounded-xl bg-[#F4F6F8] dark:bg-[#0D1B2A] text-xs space-y-1.5">
                    <div className="flex justify-between">
                      <span className="text-slate-500 dark:text-slate-400">Time</span>
                      <span className="font-mono-tabular text-[#102A43] dark:text-white">{formatTimestampShort(detailCall.createdAt)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500 dark:text-slate-400">Duration</span>
                      <span className="font-mono-tabular text-[#102A43] dark:text-white">
                        {detailCall.durationSec ? formatDuration(detailCall.durationSec) : 'Unanswered'}
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setDetailCall(null);
                        onStartCall({ uid: pUid, name: pName, photo: pPhoto }, 'voice', detailCall.convId);
                      }}
                      className="flex-1 min-h-[42px] rounded-xl bg-[#0284C7] text-white text-xs font-semibold flex items-center justify-center gap-1.5"
                    >
                      <Phone className="w-4 h-4" /> Call Back
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void toggleFavouriteApi(pUid)
                          .then(() => onDataChanged?.())
                          .catch((err) =>
                            setActionError(err instanceof Error ? err.message : 'Unable to update favourite.'),
                          )
                      }
                      className="min-h-[42px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-[#102A43] dark:text-white hover:bg-slate-50 dark:hover:bg-[#16324F] flex items-center gap-1.5"
                    >
                      <Heart className={`w-4 h-4 ${isFav ? 'text-rose-500 fill-current' : ''}`} />
                      <span>{isFav ? 'Favourited' : 'Favourite'}</span>
                    </button>
                  </div>
                </>
              );
            })()}
          </div>
        </div>
      )}
    </div>
  );
};
