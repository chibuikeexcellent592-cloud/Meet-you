import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ClipboardPaste,
  Delete,
  Info,
  Loader2,
  MessageSquare,
  Phone,
  UserPlus,
  Video,
  X,
} from 'lucide-react';
import {
  addContactApi,
  createOrOpenDirectChatApi,
  lookupUserByNumberApi,
} from '../lib/apiClient';
import { Avatar } from './Avatar';
import { VerifiedBadge } from './VerifiedBadge';
import { formatPrivateNumber, type ContactItem, type UserProfile } from '../types/meetyou';

interface NewChatModalProps {
  open: boolean;
  appName?: string;
  currentUser: UserProfile;
  contacts: ContactItem[];
  blockedUids: Set<string>;
  onClose: () => void;
  onOpenConversation: (convId: string) => void;
  onStartCall?: (peer: { uid: string; name: string; photo?: string }, callType: 'voice' | 'video', convId?: string) => void;
  onDataChanged?: () => void;
}

const KEYPAD_KEYS: Array<{ digit: string; letters: string }> = [
  { digit: '1', letters: '' },
  { digit: '2', letters: 'ABC' },
  { digit: '3', letters: 'DEF' },
  { digit: '4', letters: 'GHI' },
  { digit: '5', letters: 'JKL' },
  { digit: '6', letters: 'MNO' },
  { digit: '7', letters: 'PQRS' },
  { digit: '8', letters: 'TUV' },
  { digit: '9', letters: 'WXYZ' },
  { digit: '*', letters: '' },
  { digit: '0', letters: '+' },
  { digit: '#', letters: '' },
];

function extractPrivateNumberDigits(raw: string): string {
  const inviteMatch = raw.match(/invite=(\d{10})/i);
  if (inviteMatch?.[1]) return inviteMatch[1];

  const collapsed = raw.replace(/[-.\s()]/g, '');
  const tenMatch = collapsed.match(/[2-9]\d{9}/);
  if (tenMatch?.[0]) return tenMatch[0];

  const onlyDigits = raw.replace(/\D/g, '');
  if (onlyDigits.length <= 10) return onlyDigits;
  return onlyDigits.slice(-10);
}

function renderFormattedNumberSegments(digits: string): Array<{ char: string; filled: boolean }> {
  // Format as XXX-XXX-XXXX matching IMG_7018's live masked number display
  const template = '000-000-0000';
  const out: Array<{ char: string; filled: boolean }> = [];
  let di = 0;
  for (let i = 0; i < template.length; i++) {
    if (template[i] === '-') {
      out.push({ char: '-', filled: di > 0 });
    } else if (di < digits.length) {
      out.push({ char: digits[di], filled: true });
      di++;
    } else {
      out.push({ char: '0', filled: false });
      di++;
    }
  }
  return out;
}

export const NewChatModal: React.FC<NewChatModalProps> = ({
  open,
  appName = 'MEET YOU',
  currentUser,
  contacts,
  blockedUids,
  onClose,
  onOpenConversation,
  onStartCall,
  onDataChanged,
}) => {
  const [digits, setDigits] = useState('');
  const [matchedUser, setMatchedUser] = useState<UserProfile | null>(null);
  const [searchedOnce, setSearchedOnce] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showInfo, setShowInfo] = useState(false);
  const [pasteNotice, setPasteNotice] = useState<string | null>(null);
  const [showPasteBox, setShowPasteBox] = useState(false);
  const [pasteInputValue, setPasteInputValue] = useState('');
  const pasteBoxRef = useRef<HTMLInputElement | null>(null);

  const applyPastedText = (rawText: string) => {
    const extracted = extractPrivateNumberDigits(rawText);
    if (!extracted) {
      setError('No digits found in pasted text.');
      return false;
    }
    setError(null);
    setDigits(extracted);
    setShowPasteBox(false);
    setPasteInputValue('');
    setPasteNotice(`Pasted ${extracted.length}/10 digits`);
    window.setTimeout(() => setPasteNotice(null), 2000);
    return true;
  };

  useEffect(() => {
    if (open) {
      setDigits('');
      setMatchedUser(null);
      setSearchedOnce(false);
      setLoading(false);
      setError(null);
      setShowInfo(false);
      setPasteNotice(null);
      setShowPasteBox(false);
      setPasteInputValue('');
    }
  }, [open]);

  // Keyboard & Paste support for rapid desktop & mobile pasting
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) {
        if (e.key === 'Escape') onClose();
        return;
      }
      if (e.key === 'Escape') {
        onClose();
        return;
      }
      if (/^[0-9]$/.test(e.key)) {
        setDigits((prev) => (prev.length < 10 ? prev + e.key : prev));
      } else if (e.key === 'Backspace') {
        setDigits((prev) => prev.slice(0, -1));
      }
    };
    const onPaste = (e: ClipboardEvent) => {
      const text = e.clipboardData?.getData('text') || '';
      if (!text) return;
      e.preventDefault();
      applyPastedText(text);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('paste', onPaste);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('paste', onPaste);
    };
  }, [open, onClose]);

  const handlePasteButtonClick = async () => {
    setError(null);
    try {
      if (navigator.clipboard && typeof navigator.clipboard.readText === 'function') {
        const clip = await navigator.clipboard.readText();
        if (clip && clip.trim()) {
          applyPastedText(clip);
          return;
        }
      }
    } catch {
      // Clipboard API blocked in iframe/browser; open inline paste field
    }
    setShowPasteBox(true);
    window.setTimeout(() => pasteBoxRef.current?.focus(), 40);
  };

  // Strict privacy: zero suggestions until all 10 digits are entered
  useEffect(() => {
    if (!open) return;
    if (digits.length < 10) {
      setMatchedUser(null);
      setSearchedOnce(false);
      setError(null);
      return;
    }
    let active = true;
    setLoading(true);
    setError(null);
    void lookupUserByNumberApi(digits)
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
        setError(err instanceof Error ? err.message : 'Unable to look up Private Number.');
        setMatchedUser(null);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [digits, open, blockedUids]);

  if (!open) return null;

  const savedUids = new Set(contacts.map((c) => c.contactUid));
  const segments = renderFormattedNumberSegments(digits);

  const handleDigitPress = (key: string) => {
    if (!/^[0-9]$/.test(key)) return;
    setError(null);
    setDigits((prev) => (prev.length < 10 ? prev + key : prev));
  };

  const handleStartDirect = async (peer: UserProfile) => {
    setLoading(true);
    setError(null);
    try {
      const convId = await createOrOpenDirectChatApi(peer.uid);
      onDataChanged?.();
      onOpenConversation(convId);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not open conversation.');
    } finally {
      setLoading(false);
    }
  };

  const handleSaveContact = async (peer: UserProfile) => {
    try {
      await addContactApi(peer.uid);
      onDataChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save contact.');
    }
  };

  const handlePrimaryCircleAction = () => {
    if (matchedUser) {
      void handleStartDirect(matchedUser);
      return;
    }
    if (digits.length < 10) {
      setError('Enter all 10 digits of the recipient’s MEET YOU Private Number.');
      return;
    }
    if (digits === currentUser.privateNumber) {
      setError('That is your own MEET YOU number.');
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-[#F8FAFC] dark:bg-[#0D151E] text-[#102A43] dark:text-white flex flex-col justify-between px-5 pt-4 pb-6 select-none overflow-y-auto">
      {/* Top Bar */}
      <div className="flex items-center justify-between max-w-md w-full mx-auto">
        <button
          type="button"
          onClick={onClose}
          aria-label="Back"
          className="w-10 h-10 -ml-2 rounded-full flex items-center justify-center text-[#0284C7] dark:text-[#38BDF8] hover:bg-slate-200/60 dark:hover:bg-white/10"
        >
          <ChevronLeft className="w-7 h-7" />
        </button>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => void handlePasteButtonClick()}
            className="px-3 h-9 rounded-full bg-slate-200/80 dark:bg-[#19232E] text-xs font-semibold text-[#0284C7] dark:text-[#38BDF8] flex items-center gap-1.5 hover:bg-slate-300/80 dark:hover:bg-[#233140]"
          >
            <ClipboardPaste className="w-3.5 h-3.5" />
            <span>Paste</span>
          </button>
          {digits.length > 0 && (
            <>
              <button
                type="button"
                onClick={() => setDigits('')}
                className="px-2.5 h-9 rounded-full text-xs font-semibold text-slate-500 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-white/10"
              >
                Clear
              </button>
              <button
                type="button"
                onClick={() => setDigits((prev) => prev.slice(0, -1))}
                aria-label="Backspace"
                className="w-10 h-10 rounded-full flex items-center justify-center text-slate-500 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-white/10"
              >
                <Delete className="w-5 h-5" />
              </button>
            </>
          )}
        </div>
      </div>

      {/* Main Centered Dialpad Content */}
      <div className="flex-1 flex flex-col items-center justify-center max-w-sm w-full mx-auto py-2">
        {/* Prompt Title + Info Button */}
        <div className="relative flex items-center justify-center gap-2 mb-2">
          <h2 className="font-display text-lg font-medium tracking-tight text-[#102A43] dark:text-white">
            Enter a {appName} number
          </h2>
          <button
            type="button"
            onClick={() => setShowInfo((v) => !v)}
            aria-label="About MEET YOU Private Numbers"
            className="w-5 h-5 rounded-full bg-[#102A43] dark:bg-white text-white dark:text-[#0D151E] flex items-center justify-center"
          >
            <Info className="w-3.5 h-3.5" />
          </button>
        </div>

        {showInfo && (
          <div className="mb-3 w-full p-3 rounded-2xl bg-white dark:bg-[#162230] border border-slate-200 dark:border-white/10 text-xs text-slate-600 dark:text-slate-300 flex items-start justify-between gap-2 shadow-sm">
            <div>
              Paste or type an exact 10-digit Private Number—no suggestions are shown beforehand. Your number:{' '}
              <span className="font-mono-tabular font-bold text-[#0284C7] dark:text-[#38BDF8]">
                {formatPrivateNumber(currentUser.privateNumber)}
              </span>
            </div>
            <button type="button" onClick={() => setShowInfo(false)} className="text-slate-400">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {showPasteBox && (
          <div className="mb-3 w-full flex items-center gap-2 p-2 rounded-2xl bg-white dark:bg-[#162230] border border-slate-200 dark:border-white/10">
            <input
              ref={pasteBoxRef}
              type="text"
              value={pasteInputValue}
              onChange={(e) => {
                setPasteInputValue(e.target.value);
                const extracted = extractPrivateNumberDigits(e.target.value);
                if (extracted.length >= 10) {
                  applyPastedText(e.target.value);
                }
              }}
              onPaste={(e) => {
                const txt = e.clipboardData.getData('text');
                if (txt) {
                  e.preventDefault();
                  applyPastedText(txt);
                }
              }}
              placeholder="Paste copied number or invite link here..."
              className="flex-1 min-w-0 px-2 py-1 bg-transparent text-xs text-[#102A43] dark:text-white focus:outline-none select-text"
            />
            <button
              type="button"
              onClick={() => {
                if (pasteInputValue.trim()) applyPastedText(pasteInputValue);
                else setShowPasteBox(false);
              }}
              className="px-2.5 py-1 rounded-xl bg-[#2B7DE9] text-white text-[11px] font-semibold"
            >
              Use
            </button>
          </div>
        )}

        {/* Masked Live Number Display (000-000-0000) */}
        <div className="mb-2 min-h-[44px] flex items-center justify-center">
          <div className="font-mono-tabular text-[30px] sm:text-[34px] font-medium tracking-wider flex items-center">
            {segments.map((seg, idx) => (
              <span
                key={idx}
                className={
                  seg.filled
                    ? 'text-[#102A43] dark:text-white'
                    : 'text-slate-300 dark:text-slate-600'
                }
              >
                {seg.char}
              </span>
            ))}
          </div>
        </div>

        {pasteNotice && (
          <div className="mb-2 text-[11px] font-semibold text-[#0284C7] dark:text-[#38BDF8]">{pasteNotice}</div>
        )}

        {/* Lookup Result Area (empty/silent until 10 digits entered) */}
        <div className="w-full min-h-[72px] mb-4 flex items-center justify-center">
          {loading ? (
            <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <Loader2 className="w-4 h-4 animate-spin text-[#2B7DE9]" />
              <span>Finding {formatPrivateNumber(digits)}...</span>
            </div>
          ) : matchedUser ? (
            <div className="w-full p-3 rounded-2xl bg-white dark:bg-[#182430] border border-slate-200 dark:border-white/10 flex items-center justify-between gap-2.5 shadow-sm">
              <div className="flex items-center gap-2.5 min-w-0">
                <Avatar src={matchedUser.photoURL} name={matchedUser.displayName} size="md" online={matchedUser.isOnline} />
                <div className="min-w-0">
                  <div className="text-sm font-bold text-[#102A43] dark:text-white truncate flex items-center gap-1">
                    <span className="truncate">{matchedUser.displayName}</span>
                    <VerifiedBadge verified={matchedUser.verified} size="xs" />
                  </div>
                  <div className="text-[11px] font-mono-tabular text-[#0284C7] dark:text-[#38BDF8]">
                    {formatPrivateNumber(matchedUser.privateNumber)}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {!savedUids.has(matchedUser.uid) && (
                  <button
                    type="button"
                    onClick={() => void handleSaveContact(matchedUser)}
                    title="Save contact"
                    className="w-9 h-9 rounded-full bg-slate-100 dark:bg-[#233242] text-[#102A43] dark:text-slate-200 flex items-center justify-center"
                  >
                    <UserPlus className="w-4 h-4" />
                  </button>
                )}
                {onStartCall && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        onStartCall(
                          { uid: matchedUser.uid, name: matchedUser.displayName, photo: matchedUser.photoURL },
                          'voice',
                        );
                        onClose();
                      }}
                      title="Voice Call"
                      className="w-9 h-9 rounded-full bg-slate-100 dark:bg-[#233242] text-[#0284C7] dark:text-[#38BDF8] flex items-center justify-center"
                    >
                      <Phone className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onStartCall(
                          { uid: matchedUser.uid, name: matchedUser.displayName, photo: matchedUser.photoURL },
                          'video',
                        );
                        onClose();
                      }}
                      title="Video Call"
                      className="w-9 h-9 rounded-full bg-slate-100 dark:bg-[#233242] text-[#0284C7] dark:text-[#38BDF8] flex items-center justify-center"
                    >
                      <Video className="w-4 h-4" />
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => void handleStartDirect(matchedUser)}
                  className="px-3.5 h-9 rounded-full bg-[#2B7DE9] text-white text-xs font-semibold flex items-center gap-1"
                >
                  <MessageSquare className="w-3.5 h-3.5" />
                  <span>Chat</span>
                </button>
              </div>
            </div>
          ) : searchedOnce && digits.length === 10 ? (
            <div className="text-center text-xs text-red-500 dark:text-red-400 px-3 py-2 rounded-xl bg-red-500/10">
              No active account found for {formatPrivateNumber(digits)}.
            </div>
          ) : error ? (
            <div className="text-center text-xs text-red-500 dark:text-red-400 px-3 py-2 rounded-xl bg-red-500/10">
              {error}
            </div>
          ) : (
            <div className="text-center text-[11px] font-mono-tabular text-slate-400 dark:text-slate-500">
              {digits.length > 0 ? `${digits.length}/10 digits` : '\u00A0'}
            </div>
          )}
        </div>

        {/* 3x4 Circular Keypad */}
        <div className="grid grid-cols-3 gap-x-6 gap-y-4 mb-6">
          {KEYPAD_KEYS.map((k) => (
            <button
              key={k.digit}
              type="button"
              onClick={() => handleDigitPress(k.digit)}
              className="w-[72px] h-[72px] sm:w-[76px] sm:h-[76px] rounded-full bg-slate-200/80 dark:bg-[#19232E] hover:bg-slate-300/80 dark:hover:bg-[#233140] active:scale-95 transition-all flex flex-col items-center justify-center"
            >
              <span className="font-display text-[28px] leading-none font-normal text-[#102A43] dark:text-white">
                {k.digit}
              </span>
              {k.letters && (
                <span className="text-[10px] font-semibold tracking-[0.18em] text-slate-500 dark:text-slate-400 mt-1">
                  {k.letters}
                </span>
              )}
            </button>
          ))}
        </div>

        {/* Circular Primary Action Button */}
        <button
          type="button"
          onClick={handlePrimaryCircleAction}
          disabled={loading}
          aria-label="Start Chat"
          className="w-[70px] h-[70px] rounded-full bg-[#2B7DE9] hover:bg-[#1F6FD8] active:scale-95 text-white flex items-center justify-center shadow-lg shadow-sky-500/20 transition-all disabled:opacity-60"
        >
          {loading ? (
            <Loader2 className="w-7 h-7 animate-spin" />
          ) : (
            <MessageSquare className="w-7 h-7 fill-current" />
          )}
        </button>
      </div>

      {/* Bottom Right Close Action */}
      <div className="max-w-md w-full mx-auto flex justify-end pt-2">
        <button
          type="button"
          onClick={onClose}
          className="px-2 py-1 text-sm font-medium text-[#0284C7] dark:text-[#38BDF8] hover:underline"
        >
          Close
        </button>
      </div>
    </div>
  );
};
