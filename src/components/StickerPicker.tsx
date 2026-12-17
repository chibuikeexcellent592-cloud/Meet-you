import React, { useMemo, useState } from 'react';
import {
  Clock,
  Film,
  Heart,
  Laugh,
  Plus,
  Search,
  Smile,
  Sparkles,
  Star,
  Sticker as StickerIcon,
  Trash2,
  X,
} from 'lucide-react';
import { isVideoUrl } from '../lib/media';
import type { StickerItem, UserProfile } from '../types/meetyou';

interface StickerPickerProps {
  currentUser: UserProfile;
  stickers: StickerItem[];
  onSelectSticker: (sticker: StickerItem) => void;
  onSelectEmoji: (emoji: string) => void;
  onOpenCreator: () => void;
  onDeleteSticker: (stickerId: string) => void;
  onClose: () => void;
}

const CHAT_EMOJIS = [
  '😀', '😂', '🥹', '😍', '😎', '🥳', '🤩', '😇',
  '🫡', '🙏', '👏', '🙌', '🤝', '💯', '🔥', '✨',
  '💙', '❤️', '🩵', '🎉', '🚀', '⚡', '🫶', '👌',
  '🤔', '😅', '😭', '🤯', '😴', '👑', '💎', '🌟',
];

const RECENT_KEY = 'meetyou_recent_stickers';

function readRecentIds(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_KEY);
    return raw ? (JSON.parse(raw) as string[]) : [];
  } catch {
    return [];
  }
}

export const StickerPicker: React.FC<StickerPickerProps> = ({
  currentUser,
  stickers,
  onSelectSticker,
  onSelectEmoji,
  onOpenCreator,
  onDeleteSticker,
  onClose,
}) => {
  const [tab, setTab] = useState<'emoji' | 'stickers'>('stickers');
  const [packFilter, setPackFilter] = useState<string>('All');
  const [searchTerm, setSearchTerm] = useState('');
  const [manageMode, setManageMode] = useState(false);
  const [recentIds, setRecentIds] = useState<string[]>(readRecentIds);

  const categoryTabs = useMemo(() => {
    const base = ['All', 'Video Stickers', 'Hi', 'Haha', 'Love', 'Sad', 'Wow', 'My Stickers'];
    const extras = Array.from(
      new Set(stickers.map((s) => s.packName).filter((p) => Boolean(p) && !base.includes(p))),
    );
    return [...base, ...extras];
  }, [stickers]);

  const visibleStickers = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    let list = stickers;
    if (packFilter === 'Recent') {
      const map = new Map(stickers.map((s) => [s.id, s]));
      list = recentIds.map((id) => map.get(id)).filter((x): x is StickerItem => Boolean(x));
    } else if (packFilter === 'My Stickers') {
      list = stickers.filter((s) => s.creatorUid === currentUser.uid || s.packName === 'My Stickers');
    } else if (packFilter === 'Video Stickers') {
      list = stickers.filter(
        (s) =>
          (s.packName || '').toLowerCase() === 'video stickers' ||
          isVideoUrl(s.imageUrl) ||
          s.imageUrl.includes('<animate'),
      );
    } else if (packFilter !== 'All') {
      list = stickers.filter(
        (s) =>
          (s.packName || '').toLowerCase() === packFilter.toLowerCase() ||
          s.name.toLowerCase().includes(packFilter.toLowerCase()),
      );
    }
    if (q) {
      list = list.filter(
        (s) => s.name.toLowerCase().includes(q) || (s.packName || '').toLowerCase().includes(q),
      );
    }
    return list;
  }, [stickers, packFilter, searchTerm, currentUser.uid, recentIds]);

  const handlePickSticker = (stk: StickerItem) => {
    const next = [stk.id, ...recentIds.filter((id) => id !== stk.id)].slice(0, 16);
    setRecentIds(next);
    try {
      localStorage.setItem(RECENT_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
    onSelectSticker(stk);
  };

  return (
    <div className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111B21] px-3 sm:px-4 pt-2 pb-2.5 space-y-2.5 shrink-0">
      <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-slate-600 mx-auto" />

      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onClose}
          aria-label="Close sticker tray"
          className="w-8 h-8 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center text-slate-500 dark:text-slate-400"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="grid grid-cols-2 bg-[#F4F6F8] dark:bg-[#1F2C34] p-0.5 rounded-xl w-44">
          <button
            type="button"
            onClick={() => setTab('emoji')}
            className={`min-h-[32px] rounded-lg text-xs font-semibold flex items-center justify-center gap-1 transition-colors ${
              tab === 'emoji'
                ? 'bg-white dark:bg-[#2A3942] text-[#102A43] dark:text-white shadow-xs'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <Smile className="w-3.5 h-3.5" />
            <span>Emoji</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('stickers')}
            className={`min-h-[32px] rounded-lg text-xs font-semibold flex items-center justify-center gap-1 transition-colors ${
              tab === 'stickers'
                ? 'bg-white dark:bg-[#2A3942] text-[#102A43] dark:text-white shadow-xs'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <StickerIcon className="w-3.5 h-3.5" />
            <span>Stickers</span>
          </button>
        </div>

        <button
          type="button"
          onClick={() => (tab === 'stickers' ? setManageMode((v) => !v) : setTab('stickers'))}
          className={`text-xs font-semibold px-2.5 py-1.5 rounded-lg transition-colors ${
            manageMode
              ? 'bg-[#0284C7] text-white'
              : 'text-[#0284C7] dark:text-[#87CEEB] hover:bg-[#EAF7FC] dark:hover:bg-[#1F2C34]'
          }`}
        >
          {manageMode ? 'Done' : 'Manage'}
        </button>
      </div>

      {tab === 'stickers' ? (
        <>
          <div className="flex items-center gap-2 overflow-x-auto pb-0.5">
            <div className="relative shrink-0 w-28 sm:w-36">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search"
                className="w-full pl-8 pr-2.5 py-1.5 rounded-full bg-[#F4F6F8] dark:bg-[#1F2C34] text-xs text-[#102A43] dark:text-white focus:outline-none focus:ring-1 focus:ring-[#87CEEB]"
              />
            </div>

            {categoryTabs.map((pack) => (
              <button
                key={pack}
                type="button"
                onClick={() => setPackFilter(pack)}
                className={`px-3.5 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition-colors shrink-0 ${
                  packFilter === pack
                    ? 'bg-[#102A43] dark:bg-[#87CEEB] text-white dark:text-[#102A43]'
                    : 'bg-[#F4F6F8] dark:bg-[#1F2C34] text-slate-600 dark:text-slate-300'
                }`}
              >
                {pack}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-5 sm:grid-cols-6 gap-2 max-h-52 overflow-y-auto pr-0.5">
            <button
              type="button"
              onClick={onOpenCreator}
              className="aspect-square rounded-2xl bg-[#102A43] dark:bg-[#1F2C34] border border-slate-200 dark:border-slate-700/80 flex flex-col items-center justify-center gap-1 p-1.5 text-white hover:opacity-90 transition-opacity"
            >
              <span className="w-7 h-7 rounded-xl bg-[#0284C7] dark:bg-[#87CEEB] text-white dark:text-[#102A43] flex items-center justify-center">
                <Plus className="w-4 h-4" />
              </span>
              <span className="text-[10px] font-semibold leading-tight text-center">Create sticker</span>
            </button>

            {visibleStickers.map((stk) => {
              const canDelete =
                !stk.isBuiltIn && (stk.creatorUid === currentUser.uid || currentUser.role !== 'user');
              const isVideoFile = isVideoUrl(stk.imageUrl);
              const isVideoPack =
                isVideoFile ||
                (stk.packName || '').toLowerCase() === 'video stickers' ||
                stk.imageUrl.includes('<animate');
              return (
                <div key={stk.id} className="relative group">
                  <button
                    type="button"
                    onClick={() => handlePickSticker(stk)}
                    title={stk.name}
                    className="w-full aspect-square rounded-2xl p-1.5 bg-[#F4F6F8]/60 dark:bg-[#1A252D] hover:bg-[#EAF7FC] dark:hover:bg-[#16324F] transition-colors flex items-center justify-center relative overflow-hidden"
                  >
                    {isVideoFile ? (
                      <video
                        src={stk.imageUrl}
                        autoPlay
                        loop
                        muted
                        playsInline
                        onTimeUpdate={(e) => {
                          if (e.currentTarget.currentTime >= 15) {
                            e.currentTarget.currentTime = 0;
                          }
                        }}
                        className="w-full h-full object-contain rounded-lg pointer-events-none"
                      />
                    ) : (
                      <img
                        src={stk.imageUrl}
                        alt={stk.name}
                        className="w-full h-full object-contain drop-shadow-xs"
                      />
                    )}
                    {isVideoPack && (
                      <span className="absolute bottom-1 right-1 px-1 py-0.2 rounded bg-black/65 text-[9px] font-bold text-white leading-tight">
                        VID
                      </span>
                    )}
                  </button>
                  {canDelete && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteSticker(stk.id);
                      }}
                      title="Delete sticker"
                      className={`${
                        manageMode ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                      } absolute -top-1 -right-1 w-5 h-5 rounded-full bg-red-600 text-white flex items-center justify-center transition-opacity shadow-xs`}
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>

          <div className="flex items-center justify-between gap-1 pt-1.5 border-t border-slate-100 dark:border-slate-800 overflow-x-auto">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setPackFilter('Recent')}
                title="Recent stickers"
                className={`w-8 h-8 rounded-lg flex items-center justify-center ${
                  packFilter === 'Recent'
                    ? 'bg-[#EAF7FC] dark:bg-[#1F2C34] text-[#0284C7] dark:text-[#87CEEB]'
                    : 'text-slate-400 hover:text-slate-600 dark:hover:text-slate-200'
                }`}
              >
                <Clock className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setPackFilter('My Stickers')}
                title="My Stickers"
                className={`w-8 h-8 rounded-lg flex items-center justify-center ${
                  packFilter === 'My Stickers'
                    ? 'bg-[#EAF7FC] dark:bg-[#1F2C34] text-[#0284C7] dark:text-[#87CEEB]'
                    : 'text-slate-400 hover:text-slate-600 dark:hover:text-slate-200'
                }`}
              >
                <Star className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setPackFilter('Video Stickers')}
                title="Video Stickers"
                className={`w-8 h-8 rounded-lg flex items-center justify-center ${
                  packFilter === 'Video Stickers'
                    ? 'bg-[#EAF7FC] dark:bg-[#1F2C34] text-[#0284C7] dark:text-[#87CEEB]'
                    : 'text-slate-400 hover:text-slate-600 dark:hover:text-slate-200'
                }`}
              >
                <Film className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setPackFilter('Hi')}
                title="Hi pack"
                className={`w-8 h-8 rounded-lg flex items-center justify-center ${
                  packFilter === 'Hi'
                    ? 'bg-[#EAF7FC] dark:bg-[#1F2C34] text-[#0284C7] dark:text-[#87CEEB]'
                    : 'text-slate-400 hover:text-slate-600 dark:hover:text-slate-200'
                }`}
              >
                <Smile className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setPackFilter('Haha')}
                title="Haha pack"
                className={`w-8 h-8 rounded-lg flex items-center justify-center ${
                  packFilter === 'Haha'
                    ? 'bg-[#EAF7FC] dark:bg-[#1F2C34] text-[#0284C7] dark:text-[#87CEEB]'
                    : 'text-slate-400 hover:text-slate-600 dark:hover:text-slate-200'
                }`}
              >
                <Laugh className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setPackFilter('Love')}
                title="Love pack"
                className={`w-8 h-8 rounded-lg flex items-center justify-center ${
                  packFilter === 'Love'
                    ? 'bg-[#EAF7FC] dark:bg-[#1F2C34] text-[#0284C7] dark:text-[#87CEEB]'
                    : 'text-slate-400 hover:text-slate-600 dark:hover:text-slate-200'
                }`}
              >
                <Heart className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setPackFilter('Wow')}
                title="Wow pack"
                className={`w-8 h-8 rounded-lg flex items-center justify-center ${
                  packFilter === 'Wow'
                    ? 'bg-[#EAF7FC] dark:bg-[#1F2C34] text-[#0284C7] dark:text-[#87CEEB]'
                    : 'text-slate-400 hover:text-slate-600 dark:hover:text-slate-200'
                }`}
              >
                <Sparkles className="w-4 h-4" />
              </button>
            </div>

            <button
              type="button"
              onClick={onOpenCreator}
              title="Create new sticker"
              className="w-8 h-8 rounded-lg bg-[#F4F6F8] dark:bg-[#1F2C34] text-[#0284C7] dark:text-[#87CEEB] flex items-center justify-center shrink-0"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>
        </>
      ) : (
        <div className="grid grid-cols-8 gap-1.5 max-h-52 overflow-y-auto">
          {CHAT_EMOJIS.map((em) => (
            <button
              key={em}
              type="button"
              onClick={() => onSelectEmoji(em)}
              className="h-10 rounded-xl text-xl hover:bg-[#EAF7FC] dark:hover:bg-[#16324F] flex items-center justify-center"
            >
              {em}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
