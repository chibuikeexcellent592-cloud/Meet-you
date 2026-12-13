import React, { useState } from 'react';
import { X, Send, Search } from 'lucide-react';
import { Avatar } from './Avatar';
import type { UserChatPointer } from '../types/meetyou';

interface ForwardModalProps {
  open: boolean;
  chats: UserChatPointer[];
  previewText: string;
  onForward: (targetChat: UserChatPointer) => Promise<void>;
  onClose: () => void;
}

export const ForwardModal: React.FC<ForwardModalProps> = ({
  open,
  chats,
  previewText,
  onForward,
  onClose,
}) => {
  const [queryText, setQueryText] = useState('');
  const [sendingId, setSendingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const filtered = chats.filter((c) =>
    c.title.toLowerCase().includes(queryText.trim().toLowerCase()),
  );

  return (
    <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-white dark:bg-[#102A43] border border-slate-200 dark:border-slate-800 rounded-2xl w-full max-w-md max-h-[80vh] flex flex-col overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <h3 className="font-display font-bold text-base text-[#102A43] dark:text-white">
            Forward Message
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full hover:bg-[#F4F6F8] dark:hover:bg-[#16324F] flex items-center justify-center text-slate-500"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3 border-b border-slate-200 dark:border-slate-800">
          {error && (
            <div className="p-2.5 rounded-xl bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 text-xs">
              {error}
            </div>
          )}
          <div className="p-2.5 rounded-xl bg-[#EAF7FC] dark:bg-[#16324F] text-xs text-[#102A43] dark:text-slate-200 truncate">
            {previewText}
          </div>
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={queryText}
              onChange={(e) => setQueryText(e.target.value)}
              placeholder="Filter conversations..."
              className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B1929] text-xs text-[#102A43] dark:text-white"
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-3 space-y-1">
          {filtered.map((c) => (
            <div
              key={c.convId}
              className="flex items-center justify-between gap-3 p-2.5 rounded-xl hover:bg-[#F4F6F8] dark:hover:bg-[#16324F]"
            >
              <div className="flex items-center gap-3 min-w-0">
                <Avatar src={c.photoURL} name={c.title} size="sm" />
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-[#102A43] dark:text-white truncate">{c.title}</div>
                  <div className="text-[11px] text-slate-500 capitalize">{c.type}</div>
                </div>
              </div>
              <button
                type="button"
                disabled={sendingId === c.convId}
                onClick={async () => {
                  setError(null);
                  setSendingId(c.convId);
                  try {
                    await onForward(c);
                    onClose();
                  } catch (err) {
                    setError(err instanceof Error ? err.message : 'Unable to forward message.');
                  } finally {
                    setSendingId(null);
                  }
                }}
                className="px-3 py-1.5 rounded-lg bg-[#102A43] dark:bg-[#87CEEB] text-white dark:text-[#102A43] text-xs font-semibold flex items-center gap-1 disabled:opacity-60"
              >
                <Send className="w-3 h-3" />
                Send
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
