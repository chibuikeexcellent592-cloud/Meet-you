import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Clock,
  Eye,
  Film,
  Heart,
  Pencil,
  Pin,
  Plus,
  Search,
  Smile,
  Sticker as StickerIcon,
  Trash2,
  TrendingUp,
  X,
} from 'lucide-react';
import { toggleFavouriteStickerApi } from '../lib/apiClient';
import { isVideoUrl } from '../lib/media';
import type { StickerItem, UserProfile } from '../types/meetyou';

interface StickerPickerProps {
  currentUser: UserProfile;
  stickers: StickerItem[];
  initialPackName?: string | null;
  onSelectSticker: (sticker: StickerItem) => void;
  onSelectEmoji: (emoji: string) => void;
  onOpenCreator: () => void;
  onDeleteSticker: (stickerId: string) => void;
  onClose: () => void;
}

interface EmojiEntry {
  char: string;
  keywords: string;
}

interface EmojiCategory {
  id: string;
  label: string;
  icon: string;
  items: EmojiEntry[];
}

const EMOJI_CATEGORIES: EmojiCategory[] = [
  {
    id: 'smileys',
    label: 'Smileys & Emotion',
    icon: '😀',
    items: [
      { char: '😀', keywords: 'grinning happy smile face' },
      { char: '😃', keywords: 'smiley happy big eyes' },
      { char: '😄', keywords: 'laugh happy smile' },
      { char: '😁', keywords: 'grin beam happy' },
      { char: '😆', keywords: 'laughing haha lol' },
      { char: '😅', keywords: 'sweat smile nervous laugh' },
      { char: '🤣', keywords: 'rofl laughing tears' },
      { char: '😂', keywords: 'joy tears laugh crying lol' },
      { char: '🙂', keywords: 'slightly smiling' },
      { char: '🙃', keywords: 'upside down silly' },
      { char: '😉', keywords: 'wink flirt' },
      { char: '😊', keywords: 'blush smile warm' },
      { char: '😇', keywords: 'innocent angel halo' },
      { char: '🥰', keywords: 'love hearts smiling' },
      { char: '😍', keywords: 'heart eyes love' },
      { char: '🤩', keywords: 'star struck excited' },
      { char: '😘', keywords: 'kiss blowing heart' },
      { char: '😗', keywords: 'kissing' },
      { char: '😚', keywords: 'kissing closed eyes' },
      { char: '😋', keywords: 'yum delicious tongue' },
      { char: '😛', keywords: 'tongue silly' },
      { char: '😜', keywords: 'wink tongue crazy' },
      { char: '🤪', keywords: 'zany goofy crazy' },
      { char: '😝', keywords: 'squinting tongue' },
      { char: '🤑', keywords: 'money rich dollar' },
      { char: '🤗', keywords: 'hugging hug warm' },
      { char: '🤭', keywords: 'hand over mouth giggle' },
      { char: '🤫', keywords: 'shushing quiet secret' },
      { char: '🤔', keywords: 'thinking hmm wonder' },
      { char: '🫡', keywords: 'salute respect yes sir' },
      { char: '🤐', keywords: 'zipper mouth secret' },
      { char: '🤨', keywords: 'raised eyebrow skeptic' },
      { char: '😐', keywords: 'neutral straight face' },
      { char: '😑', keywords: 'expressionless blank' },
      { char: '😶', keywords: 'no mouth speechless' },
      { char: '🫠', keywords: 'melting hot shy' },
      { char: '😏', keywords: 'smirk confident' },
      { char: '😒', keywords: 'unamused side eye' },
      { char: '🙄', keywords: 'rolling eyes whatever' },
      { char: '😬', keywords: 'grimacing awkward' },
      { char: '😮‍💨', keywords: 'exhale relief sigh' },
      { char: '😌', keywords: 'relieved peaceful' },
      { char: '😔', keywords: 'pensive sad down' },
      { char: '😪', keywords: 'sleepy tired' },
      { char: '😴', keywords: 'sleeping zzz nap' },
      { char: '😷', keywords: 'mask sick' },
      { char: '🤒', keywords: 'thermometer fever sick' },
      { char: '🤕', keywords: 'bandage hurt' },
      { char: '🤢', keywords: 'nauseated sick' },
      { char: '🥵', keywords: 'hot sweating' },
      { char: '🥶', keywords: 'cold freezing' },
      { char: '🥴', keywords: 'woozy dizzy' },
      { char: '😵', keywords: 'dizzy shocked' },
      { char: '🤯', keywords: 'mind blown exploding' },
      { char: '🤠', keywords: 'cowboy hat' },
      { char: '🥳', keywords: 'party celebrate birthday' },
      { char: '🥸', keywords: 'disguise glasses' },
      { char: '😎', keywords: 'cool sunglasses' },
      { char: '🤓', keywords: 'nerd glasses smart' },
      { char: '🧐', keywords: 'monocle inspect' },
      { char: '😕', keywords: 'confused unsure' },
      { char: '😟', keywords: 'worried concern' },
      { char: '🙁', keywords: 'frown sad' },
      { char: '😮', keywords: 'open mouth surprised' },
      { char: '😯', keywords: 'hushed shocked' },
      { char: '😲', keywords: 'astonished omg' },
      { char: '😳', keywords: 'flushed embarrassed' },
      { char: '🥺', keywords: 'pleading puppy eyes cute' },
      { char: '🥹', keywords: 'holding back tears touched' },
      { char: '😦', keywords: 'frowning shock' },
      { char: '😧', keywords: 'anguished' },
      { char: '😨', keywords: 'fearful scared' },
      { char: '😰', keywords: 'anxious sweat' },
      { char: '😥', keywords: 'sad relieved' },
      { char: '😢', keywords: 'cry sad tear' },
      { char: '😭', keywords: 'sob crying loud' },
      { char: '😱', keywords: 'scream omg scared' },
      { char: '😖', keywords: 'confounded' },
      { char: '😣', keywords: 'persevere' },
      { char: '😞', keywords: 'disappointed' },
      { char: '😓', keywords: 'downcast sweat' },
      { char: '😩', keywords: 'weary tired' },
      { char: '😫', keywords: 'tired exhausted' },
      { char: '😤', keywords: 'triumph hmph mad' },
      { char: '😡', keywords: 'rage angry red' },
      { char: '😠', keywords: 'angry mad' },
      { char: '🤬', keywords: 'cursing mad furious' },
      { char: '😈', keywords: 'devil purple smile' },
      { char: '💀', keywords: 'skull dead lmao' },
      { char: '👻', keywords: 'ghost boo' },
      { char: '👽', keywords: 'alien ufo' },
      { char: '🤖', keywords: 'robot ai' },
      { char: '💩', keywords: 'poop funny' },
      { char: '🤡', keywords: 'clown funny' },
    ],
  },
  {
    id: 'gestures',
    label: 'Gestures & People',
    icon: '🙌',
    items: [
      { char: '👋', keywords: 'wave hello hi bye' },
      { char: '🤚', keywords: 'raised back hand' },
      { char: '✋', keywords: 'stop hand high five' },
      { char: '👌', keywords: 'ok perfect' },
      { char: '🤌', keywords: 'pinched fingers chef kiss' },
      { char: '✌️', keywords: 'peace victory two' },
      { char: '🤞', keywords: 'crossed fingers luck' },
      { char: '🫶', keywords: 'heart hands love' },
      { char: '🤟', keywords: 'love you gesture' },
      { char: '🤘', keywords: 'rock on metal' },
      { char: '🤙', keywords: 'call me shaka' },
      { char: '👈', keywords: 'point left' },
      { char: '👉', keywords: 'point right' },
      { char: '👆', keywords: 'point up' },
      { char: '👇', keywords: 'point down' },
      { char: '☝️', keywords: 'index up one' },
      { char: '👍', keywords: 'thumbs up yes like approve' },
      { char: '👎', keywords: 'thumbs down no dislike' },
      { char: '✊', keywords: 'fist power' },
      { char: '👊', keywords: 'fist bump punch' },
      { char: '👏', keywords: 'clap applause congrats' },
      { char: '🙌', keywords: 'raising hands celebrate hooray' },
      { char: '👐', keywords: 'open hands' },
      { char: '🤲', keywords: 'palms up prayer' },
      { char: '🤝', keywords: 'handshake deal agree' },
      { char: '🙏', keywords: 'pray please thank you blessed' },
      { char: '💪', keywords: 'muscle strong gym flex' },
      { char: '🫂', keywords: 'people hugging' },
      { char: '👀', keywords: 'eyes look watching' },
      { char: '🧠', keywords: 'brain smart think' },
      { char: '🗣️', keywords: 'speaking voice' },
      { char: '👑', keywords: 'crown king queen boss' },
      { char: '🫡', keywords: 'salute respect' },
    ],
  },
  {
    id: 'hearts',
    label: 'Hearts & Love',
    icon: '❤️',
    items: [
      { char: '❤️', keywords: 'red heart love' },
      { char: '🧡', keywords: 'orange heart' },
      { char: '💛', keywords: 'yellow heart' },
      { char: '💚', keywords: 'green heart' },
      { char: '💙', keywords: 'blue heart' },
      { char: '🩵', keywords: 'light blue sky heart' },
      { char: '💜', keywords: 'purple heart' },
      { char: '🤎', keywords: 'brown heart' },
      { char: '🖤', keywords: 'black heart' },
      { char: '🩶', keywords: 'grey heart' },
      { char: '🤍', keywords: 'white heart' },
      { char: '🩷', keywords: 'pink heart' },
      { char: '💔', keywords: 'broken heart' },
      { char: '❤️‍🔥', keywords: 'heart on fire passion' },
      { char: '💕', keywords: 'two hearts' },
      { char: '💞', keywords: 'revolving hearts' },
      { char: '💓', keywords: 'beating heart' },
      { char: '💗', keywords: 'growing heart' },
      { char: '💖', keywords: 'sparkling heart' },
      { char: '💘', keywords: 'cupid arrow heart' },
      { char: '💝', keywords: 'gift heart ribbon' },
      { char: '💋', keywords: 'kiss mark lips' },
      { char: '💌', keywords: 'love letter' },
      { char: '💐', keywords: 'bouquet flowers' },
      { char: '🌹', keywords: 'rose flower' },
    ],
  },
  {
    id: 'nature',
    label: 'Animals & Nature',
    icon: '🦁',
    items: [
      { char: '🐶', keywords: 'dog puppy' },
      { char: '🐱', keywords: 'cat kitty' },
      { char: '🐭', keywords: 'mouse' },
      { char: '🐰', keywords: 'rabbit bunny' },
      { char: '🦊', keywords: 'fox' },
      { char: '🐻', keywords: 'bear' },
      { char: '🐼', keywords: 'panda' },
      { char: '🦁', keywords: 'lion king' },
      { char: '🐯', keywords: 'tiger' },
      { char: '🐸', keywords: 'frog' },
      { char: '🐵', keywords: 'monkey' },
      { char: '🦅', keywords: 'eagle' },
      { char: '🦋', keywords: 'butterfly' },
      { char: '🐝', keywords: 'bee honey' },
      { char: '🐬', keywords: 'dolphin' },
      { char: '🦈', keywords: 'shark' },
      { char: '🌸', keywords: 'cherry blossom flower' },
      { char: '🌻', keywords: 'sunflower' },
      { char: '🌴', keywords: 'palm tree beach' },
      { char: '🌍', keywords: 'earth globe world' },
      { char: '🌙', keywords: 'moon night' },
      { char: '☀️', keywords: 'sun sunny bright' },
      { char: '⭐', keywords: 'star' },
      { char: '🌟', keywords: 'glowing star' },
      { char: '⚡', keywords: 'lightning bolt fast' },
      { char: '🔥', keywords: 'fire flame hot lit' },
      { char: '💧', keywords: 'water drop' },
      { char: '🌈', keywords: 'rainbow' },
      { char: '❄️', keywords: 'snowflake cold' },
      { char: '🌊', keywords: 'ocean wave' },
    ],
  },
  {
    id: 'food',
    label: 'Food & Drink',
    icon: '🍕',
    items: [
      { char: '🍎', keywords: 'apple fruit' },
      { char: '🍉', keywords: 'watermelon' },
      { char: '🍇', keywords: 'grapes' },
      { char: '🍓', keywords: 'strawberry' },
      { char: '🥭', keywords: 'mango' },
      { char: '🍍', keywords: 'pineapple' },
      { char: '🥑', keywords: 'avocado' },
      { char: '🍔', keywords: 'burger' },
      { char: '🍟', keywords: 'fries' },
      { char: '🍕', keywords: 'pizza' },
      { char: '🌮', keywords: 'taco' },
      { char: '🍗', keywords: 'chicken drumstick' },
      { char: '🍖', keywords: 'meat' },
      { char: '🍚', keywords: 'rice' },
      { char: '🍜', keywords: 'noodles ramen' },
      { char: '🍣', keywords: 'sushi' },
      { char: '🍰', keywords: 'cake slice' },
      { char: '🎂', keywords: 'birthday cake' },
      { char: '🍫', keywords: 'chocolate' },
      { char: '🍩', keywords: 'donut' },
      { char: '🍦', keywords: 'ice cream' },
      { char: '☕', keywords: 'coffee tea cup' },
      { char: '🥤', keywords: 'drink soda' },
      { char: '🧃', keywords: 'juice box' },
      { char: '🥂', keywords: 'cheers toast celebrate' },
      { char: '🍾', keywords: 'champagne bottle celebrate' },
    ],
  },
  {
    id: 'activities',
    label: 'Activities & Objects',
    icon: '🎉',
    items: [
      { char: '🎉', keywords: 'party popper confetti' },
      { char: '🎊', keywords: 'confetti ball' },
      { char: '🎈', keywords: 'balloon' },
      { char: '🎁', keywords: 'gift present' },
      { char: '🏆', keywords: 'trophy winner champion' },
      { char: '🥇', keywords: 'gold medal first' },
      { char: '⚽', keywords: 'soccer football' },
      { char: '🏀', keywords: 'basketball' },
      { char: '🎮', keywords: 'gaming controller' },
      { char: '🎬', keywords: 'movie clapper film' },
      { char: '🎤', keywords: 'microphone sing' },
      { char: '🎧', keywords: 'headphones audio' },
      { char: '📸', keywords: 'camera photo' },
      { char: '📱', keywords: 'phone mobile' },
      { char: '💻', keywords: 'laptop computer' },
      { char: '📞', keywords: 'telephone call' },
      { char: '🚀', keywords: 'rocket launch space fast' },
      { char: '✈️', keywords: 'airplane travel flight' },
      { char: '🚗', keywords: 'car drive' },
      { char: '🏠', keywords: 'house home' },
      { char: '💎', keywords: 'diamond gem vip' },
      { char: '💰', keywords: 'money bag cash' },
      { char: '💵', keywords: 'dollar cash' },
      { char: '🔒', keywords: 'lock secure private' },
      { char: '🔑', keywords: 'key access' },
      { char: '📌', keywords: 'pin' },
      { char: '📝', keywords: 'memo note write' },
      { char: '⏰', keywords: 'alarm clock time' },
    ],
  },
  {
    id: 'symbols',
    label: 'Symbols & Status',
    icon: '💯',
    items: [
      { char: '💯', keywords: '100 hundred perfect' },
      { char: '✨', keywords: 'sparkles magic shine' },
      { char: '💥', keywords: 'boom explosion' },
      { char: '💫', keywords: 'dizzy star' },
      { char: '💬', keywords: 'speech bubble chat' },
      { char: '💭', keywords: 'thought bubble' },
      { char: '✅', keywords: 'check mark done yes' },
      { char: '❌', keywords: 'cross x no cancel' },
      { char: '⚠️', keywords: 'warning alert' },
      { char: '❓', keywords: 'question' },
      { char: '❗', keywords: 'exclamation' },
      { char: '🔴', keywords: 'red circle' },
      { char: '🟢', keywords: 'green circle' },
      { char: '🔵', keywords: 'blue circle' },
      { char: '➕', keywords: 'plus add' },
      { char: '➡️', keywords: 'arrow right' },
      { char: '⬅️', keywords: 'arrow left' },
      { char: '🔄', keywords: 'refresh cycle' },
      { char: '♾️', keywords: 'infinity forever' },
      { char: '🏁', keywords: 'checkered flag finish' },
    ],
  },
];

const RECENT_KEY = 'meetyou_recent_stickers';
const RECENT_EMOJIS_KEY = 'meetyou_recent_emojis';
const FAV_KEY = 'meetyou_fav_stickers';
const PINNED_PACKS_KEY = 'meetyou_pinned_sticker_packs';

function readIds(key: string): string[] {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as string[]) : [];
  } catch {
    return [];
  }
}

function saveIds(key: string, list: string[]) {
  try {
    localStorage.setItem(key, JSON.stringify(list));
  } catch {
    // ignore
  }
}

interface PackSection {
  key: string;
  title: string;
  items: StickerItem[];
  isMyPack?: boolean;
}

export const StickerPicker: React.FC<StickerPickerProps> = ({
  currentUser,
  stickers,
  initialPackName = null,
  onSelectSticker,
  onSelectEmoji,
  onOpenCreator,
  onDeleteSticker,
}) => {
  const recentStorageKey = `${RECENT_KEY}_${currentUser.uid}`;
  const recentEmojiStorageKey = `${RECENT_EMOJIS_KEY}_${currentUser.uid}`;
  const favStorageKey = `${FAV_KEY}_${currentUser.uid}`;
  const pinnedStorageKey = `${PINNED_PACKS_KEY}_${currentUser.uid}`;

  const [tab, setTab] = useState<'emoji' | 'stickers'>('stickers');
  const [activeJump, setActiveJump] = useState<string>('Trending');
  const [showSearch, setShowSearch] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [emojiSearch, setEmojiSearch] = useState('');
  const [activeEmojiCat, setActiveEmojiCat] = useState<string>('smileys');
  const [manageMode, setManageMode] = useState(false);
  const [expandedPacks, setExpandedPacks] = useState<Record<string, boolean>>({});
  const [previewPackKey, setPreviewPackKey] = useState<string | null>(initialPackName || null);
  const [recentIds, setRecentIds] = useState<string[]>(() => {
    const perUser = readIds(recentStorageKey);
    return perUser.length > 0 ? perUser : readIds(RECENT_KEY);
  });
  const [recentEmojis, setRecentEmojis] = useState<string[]>(() => readIds(recentEmojiStorageKey));
  const [favIds, setFavIds] = useState<string[]>(() => {
    const serverFavs = currentUser.favouriteStickerIds || [];
    const perUser = readIds(favStorageKey);
    return Array.from(new Set([...serverFavs, ...(perUser.length > 0 ? perUser : readIds(FAV_KEY))]));
  });
  const [pinnedPacks, setPinnedPacks] = useState<string[]>(() => readIds(pinnedStorageKey));

  const scrollBodyRef = useRef<HTMLDivElement | null>(null);
  const emojiScrollRef = useRef<HTMLDivElement | null>(null);
  const emojiCatRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const sectionRefs = useRef<Record<string, HTMLDivElement | null>>({});

  useEffect(() => {
    if (!initialPackName) return;
    setTab('stickers');
    setActiveJump(initialPackName);
    setPreviewPackKey(initialPackName);
  }, [initialPackName]);

  useEffect(() => {
    const serverFavs = currentUser.favouriteStickerIds || [];
    if (serverFavs.length === 0) return;
    setFavIds((prev) => {
      const merged = Array.from(new Set([...serverFavs, ...prev]));
      saveIds(favStorageKey, merged);
      return merged;
    });
  }, [currentUser.favouriteStickerIds, favStorageKey]);

  const packSections = useMemo<PackSection[]>(() => {
    const q = searchTerm.trim().toLowerCase();
    const filtered = q
      ? stickers.filter(
          (s) => s.name.toLowerCase().includes(q) || (s.packName || '').toLowerCase().includes(q),
        )
      : stickers;

    const mapById = new Map(filtered.map((s) => [s.id, s]));
    const sections: PackSection[] = [];

    if (activeJump === 'Recent') {
      const recentList = recentIds.map((id) => mapById.get(id)).filter((x): x is StickerItem => Boolean(x));
      return [{ key: 'Recent', title: 'Recently Used', items: recentList }];
    }

    if (activeJump === 'Favourites') {
      const favList = favIds.map((id) => mapById.get(id)).filter((x): x is StickerItem => Boolean(x));
      return [{ key: 'Favourites', title: 'Favourites', items: favList }];
    }

    const myStickers = filtered.filter(
      (s) => !s.isBuiltIn && (s.creatorUid === currentUser.uid || s.packName === 'My Stickers'),
    );
    sections.push({
      key: 'My Stickers',
      title: 'My Stickers',
      items: myStickers,
      isMyPack: true,
    });

    const videoStickers = filtered.filter(
      (s) =>
        (s.packName || '').toLowerCase() === 'video stickers' ||
        isVideoUrl(s.imageUrl) ||
        s.imageUrl.includes('<animate'),
    );
    if (videoStickers.length > 0) {
      sections.push({
        key: 'Video Stickers',
        title: 'Video Stickers',
        items: videoStickers,
      });
    }

    const trendingItems = filtered.filter((s) => s.isBuiltIn).slice(0, 15);
    if (trendingItems.length > 0) {
      sections.push({
        key: 'Trending',
        title: 'Trending',
        items: trendingItems,
      });
    }

    const usedPackKeys = new Set(['My Stickers', 'Video Stickers']);
    const namedPacks = Array.from(
      new Set(
        filtered
          .map((s) => (s.packName || '').trim())
          .filter((name) => Boolean(name) && !usedPackKeys.has(name)),
      ),
    );

    const priorityOrder = ['Hi', 'Haha', 'Love', 'Wow', 'Sad'];
    namedPacks.sort((a, b) => {
      const ap = pinnedPacks.includes(a);
      const bp = pinnedPacks.includes(b);
      if (ap !== bp) return ap ? -1 : 1;
      const ia = priorityOrder.indexOf(a);
      const ib = priorityOrder.indexOf(b);
      if (ia !== -1 && ib !== -1) return ia - ib;
      if (ia !== -1) return -1;
      if (ib !== -1) return 1;
      return a.localeCompare(b);
    });

    for (const packName of namedPacks) {
      const items = filtered.filter((s) => (s.packName || '').trim() === packName);
      if (items.length > 0) {
        sections.push({
          key: packName,
          title: packName,
          items,
        });
      }
    }

    // Reorder non-MyStickers sections so any pinned section (including Video Stickers or Trending) bubbles right after My Stickers
    const pinnedSet = new Set(pinnedPacks);
    const pinnedSecs = sections.filter((s) => !s.isMyPack && pinnedSet.has(s.key));
    const unpinnedSecs = sections.filter((s) => !s.isMyPack && !pinnedSet.has(s.key));
    const mySec = sections.filter((s) => s.isMyPack);

    return [...mySec, ...pinnedSecs, ...unpinnedSecs];
  }, [stickers, searchTerm, activeJump, recentIds, favIds, pinnedPacks, currentUser.uid]);

  const jumpToPack = (packKey: string) => {
    setActiveJump(packKey);
    if (packKey === 'Recent' || packKey === 'Favourites') {
      scrollBodyRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    requestAnimationFrame(() => {
      const target = sectionRefs.current[packKey];
      if (target) {
        target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    });
  };

  const handlePickSticker = (stk: StickerItem) => {
    const next = [stk.id, ...recentIds.filter((id) => id !== stk.id)].slice(0, 20);
    setRecentIds(next);
    saveIds(recentStorageKey, next);
    onSelectSticker(stk);
  };

  const toggleFavSticker = (stickerId: string) => {
    setFavIds((prev) => {
      const exists = prev.includes(stickerId);
      const next = exists ? prev.filter((id) => id !== stickerId) : [stickerId, ...prev];
      saveIds(favStorageKey, next);
      return next;
    });
    void toggleFavouriteStickerApi(stickerId)
      .then((res) => {
        if (Array.isArray(res.favouriteStickerIds)) {
          setFavIds(res.favouriteStickerIds);
          saveIds(favStorageKey, res.favouriteStickerIds);
        }
      })
      .catch(() => {});
  };

  const handlePickEmoji = (em: string) => {
    const next = [em, ...recentEmojis.filter((x) => x !== em)].slice(0, 24);
    setRecentEmojis(next);
    saveIds(recentEmojiStorageKey, next);
    onSelectEmoji(em);
  };

  const filteredEmojiCategories = useMemo(() => {
    const q = emojiSearch.trim().toLowerCase();
    if (!q) return EMOJI_CATEGORIES;
    return EMOJI_CATEGORIES.map((cat) => ({
      ...cat,
      items: cat.items.filter(
        (item) => item.keywords.includes(q) || cat.label.toLowerCase().includes(q) || item.char === q,
      ),
    })).filter((cat) => cat.items.length > 0);
  }, [emojiSearch]);

  const togglePinPack = (packKey: string) => {
    setPinnedPacks((prev) => {
      const exists = prev.includes(packKey);
      const next = exists ? prev.filter((k) => k !== packKey) : [packKey, ...prev];
      saveIds(pinnedStorageKey, next);
      return next;
    });
  };

  const clearRecentStickers = () => {
    setRecentIds([]);
    saveIds(recentStorageKey, []);
    saveIds(RECENT_KEY, []);
  };

  const previewSection = useMemo(
    () => (previewPackKey ? packSections.find((s) => s.key === previewPackKey) || null : null),
    [previewPackKey, packSections],
  );

  const bottomPackThumbs = useMemo(() => {
    const seen = new Set<string>();
    const out: Array<{ key: string; sample?: StickerItem }> = [];
    const order = ['My Stickers', 'Video Stickers', 'Hi', 'Haha', 'Love', 'Wow', 'Sad'];
    for (const key of order) {
      const sample = stickers.find((s) =>
        key === 'My Stickers'
          ? !s.isBuiltIn && (s.creatorUid === currentUser.uid || s.packName === 'My Stickers')
          : key === 'Video Stickers'
            ? (s.packName || '').toLowerCase() === 'video stickers' || isVideoUrl(s.imageUrl)
            : (s.packName || '').trim() === key,
      );
      if (sample && !seen.has(key)) {
        seen.add(key);
        out.push({ key, sample });
      }
    }
    for (const s of stickers) {
      const k = (s.packName || '').trim();
      if (k && !seen.has(k)) {
        seen.add(k);
        out.push({ key: k, sample: s });
      }
    }
    return out;
  }, [stickers, currentUser.uid]);

  return (
    <div className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111B21] px-3 sm:px-4 pt-2 pb-2 space-y-2 shrink-0">
      {/* Top Drag Handle */}
      <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-slate-600 mx-auto" />

      {/* Photo 2 Header: Search icon (left) | Emoji / Stickers pill (center) | Pencil manage icon (right) */}
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => {
            if (tab !== 'stickers') setTab('stickers');
            setShowSearch((v) => !v);
          }}
          aria-label="Search stickers"
          className={`w-10 h-10 rounded-full flex items-center justify-center transition-colors ${
            showSearch
              ? 'bg-[#EAF7FC] dark:bg-[#1F2C34] text-[#0284C7] dark:text-[#87CEEB]'
              : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#1F2C34]'
          }`}
        >
          <Search className="w-4.5 h-4.5" />
        </button>

        <div className="grid grid-cols-2 bg-[#F1F4F7] dark:bg-[#1F2C34] p-0.5 rounded-full w-48">
          <button
            type="button"
            onClick={() => setTab('emoji')}
            className={`min-h-[32px] rounded-full text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
              tab === 'emoji'
                ? 'bg-white dark:bg-[#2F3E46] text-[#102A43] dark:text-white shadow-xs'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <Smile className="w-3.5 h-3.5" />
            <span>Emoji</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('stickers')}
            className={`min-h-[32px] rounded-full text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
              tab === 'stickers'
                ? 'bg-white dark:bg-[#2F3E46] text-[#102A43] dark:text-white shadow-xs'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <StickerIcon className="w-3.5 h-3.5" />
            <span>Stickers</span>
          </button>
        </div>

        <button
          type="button"
          onClick={() => {
            if (tab !== 'stickers') setTab('stickers');
            setManageMode((v) => !v);
          }}
          aria-label={manageMode ? 'Done managing stickers' : 'Edit stickers'}
          className={`w-9 h-9 rounded-full flex items-center justify-center transition-colors ${
            manageMode
              ? 'bg-[#0284C7] text-white'
              : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#1F2C34]'
          }`}
        >
          {manageMode ? <Check className="w-4.5 h-4.5" /> : <Pencil className="w-4 h-4" />}
        </button>
      </div>

      {tab === 'stickers' ? (
        <>
          {showSearch && (
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                autoFocus
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search sticker packs..."
                className="w-full pl-8 pr-8 py-2 rounded-xl bg-[#F4F6F8] dark:bg-[#1F2C34] text-xs text-[#102A43] dark:text-white focus:outline-none focus:ring-1 focus:ring-[#87CEEB]"
              />
              {searchTerm && (
                <button
                  type="button"
                  onClick={() => setSearchTerm('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          )}

          {/* Scrollable Telegram-style Pack Sections matching Photo 2 */}
          <div ref={scrollBodyRef} className="max-h-60 overflow-y-auto space-y-4 pr-0.5 py-1">
            {packSections.map((sec) => {
              const isExpanded = Boolean(expandedPacks[sec.key]) || Boolean(searchTerm.trim());
              const cap = sec.isMyPack ? 9 : 10;
              const visible = isExpanded ? sec.items : sec.items.slice(0, cap);
              const hiddenCount = Math.max(0, sec.items.length - visible.length);

              return (
                <div
                  key={sec.key}
                  ref={(el) => {
                    sectionRefs.current[sec.key] = el;
                  }}
                  className="space-y-2"
                >
                  <div className="flex items-center justify-between gap-2 px-0.5">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <button
                        type="button"
                        onClick={() => {
                          if (sec.key !== 'Recent' && sec.key !== 'Favourites') {
                            setPreviewPackKey(sec.key);
                          }
                        }}
                        className="text-sm font-bold text-[#102A43] dark:text-white hover:text-[#0284C7] dark:hover:text-[#87CEEB] truncate flex items-center gap-1.5"
                      >
                        <span>{sec.title}</span>
                        <span className="text-[11px] font-medium text-slate-400">({sec.items.length})</span>
                      </button>
                      {pinnedPacks.includes(sec.key) && (
                        <span className="px-1.5 py-0.5 rounded-full bg-[#EAF7FC] dark:bg-[#1F2C34] text-[10px] font-semibold text-[#0284C7] dark:text-[#87CEEB]">
                          Pinned
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {sec.key === 'Recent' && sec.items.length > 0 && (
                        <button
                          type="button"
                          onClick={clearRecentStickers}
                          className="px-2 py-0.5 rounded-full bg-red-50 dark:bg-red-950/30 text-[11px] font-semibold text-red-600 dark:text-red-400"
                        >
                          Clear
                        </button>
                      )}
                      {sec.key !== 'Recent' && sec.key !== 'Favourites' && (
                        <>
                          <button
                            type="button"
                            onClick={() => setPreviewPackKey(sec.key)}
                            title="Preview pack"
                            className="w-6 h-6 rounded-full hover:bg-slate-100 dark:hover:bg-[#1F2C34] text-slate-400 hover:text-[#0284C7] flex items-center justify-center"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>
                          {!sec.isMyPack && (
                            <button
                              type="button"
                              onClick={() => togglePinPack(sec.key)}
                              title={pinnedPacks.includes(sec.key) ? 'Unpin pack' : 'Pin pack to top'}
                              className={`w-6 h-6 rounded-full flex items-center justify-center transition-colors ${
                                pinnedPacks.includes(sec.key)
                                  ? 'bg-[#EAF7FC] dark:bg-[#1F2C34] text-[#0284C7] dark:text-[#87CEEB]'
                                  : 'text-slate-400 hover:bg-slate-100 dark:hover:bg-[#1F2C34]'
                              }`}
                            >
                              <Pin className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </>
                      )}

                      {hiddenCount > 0 ? (
                        <button
                          type="button"
                          onClick={() => setExpandedPacks((prev) => ({ ...prev, [sec.key]: true }))}
                          className="px-2 py-0.5 rounded-full bg-[#F1F4F7] dark:bg-[#1F2C34] text-[11px] font-semibold text-slate-500 dark:text-slate-300"
                        >
                          +{hiddenCount}
                        </button>
                      ) : sec.items.length > cap && isExpanded ? (
                        <button
                          type="button"
                          onClick={() => setExpandedPacks((prev) => ({ ...prev, [sec.key]: false }))}
                          className="text-[11px] font-semibold text-[#0284C7] dark:text-[#87CEEB]"
                        >
                          Less
                        </button>
                      ) : null}
                    </div>
                  </div>

                  <div className="grid grid-cols-5 gap-2">
                    {sec.isMyPack && (
                      <button
                        type="button"
                        onClick={onOpenCreator}
                        className="aspect-square rounded-2xl bg-[#F4F6F8] dark:bg-[#1C2A33] hover:bg-[#EAF7FC] dark:hover:bg-[#16324F] flex flex-col items-center justify-center gap-0.5 text-[#0284C7] dark:text-[#87CEEB] transition-colors"
                      >
                        <Plus className="w-5 h-5" />
                        <span className="text-[10px] font-semibold">Create</span>
                      </button>
                    )}

                    {visible.map((stk) => {
                      const canDelete =
                        !stk.isBuiltIn && (stk.creatorUid === currentUser.uid || currentUser.role !== 'user');
                      const isFav = favIds.includes(stk.id);
                      const isVideoFile = isVideoUrl(stk.imageUrl);

                      return (
                        <div key={stk.id} className="relative group">
                          <button
                            type="button"
                            onClick={() => handlePickSticker(stk)}
                            title={stk.name}
                            className="w-full aspect-square rounded-xl p-1 hover:bg-slate-100/80 dark:hover:bg-white/5 transition-transform active:scale-95 flex items-center justify-center relative overflow-hidden"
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
                                className="w-full h-full object-contain pointer-events-none"
                              />
                            ) : (
                              <img
                                src={stk.imageUrl}
                                alt={stk.name}
                                className="w-full h-full object-contain drop-shadow-xs"
                              />
                            )}
                          </button>

                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleFavSticker(stk.id);
                            }}
                            title={isFav ? 'Remove from favourites' : 'Add to favourites'}
                            className={`${
                              manageMode || isFav ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                            } absolute -top-1 -left-1 w-5 h-5 rounded-full flex items-center justify-center transition-opacity shadow-xs ${
                              isFav
                                ? 'bg-rose-500 text-white'
                                : 'bg-white/90 dark:bg-[#1F2C34] text-slate-400 hover:text-rose-500'
                            }`}
                          >
                            <Heart className={`w-2.5 h-2.5 ${isFav ? 'fill-current' : ''}`} />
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

                    {sec.isMyPack && sec.items.length === 0 && (
                      <div className="col-span-4 flex items-center text-xs text-slate-400 dark:text-slate-500 pl-2">
                        Tap Create to turn any photo or video into a sticker.
                      </div>
                    )}

                    {(sec.key === 'Recent' || sec.key === 'Favourites') && sec.items.length === 0 && (
                      <div className="col-span-5 py-6 text-center text-xs text-slate-400 dark:text-slate-500">
                        {sec.key === 'Recent'
                          ? 'No recently sent stickers yet.'
                          : 'Tap the heart on any sticker to save it to Favourites.'}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Bottom Sticky Pack-Jump Bar matching Photo 2 */}
          <div className="flex items-center justify-between gap-1.5 pt-1.5 border-t border-slate-100 dark:border-slate-800">
            <div className="flex items-center gap-1 overflow-x-auto pb-0.5 flex-1">
              <button
                type="button"
                onClick={() => jumpToPack('Recent')}
                title="Recent stickers"
                className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 transition-colors ${
                  activeJump === 'Recent'
                    ? 'bg-[#EAF7FC] dark:bg-[#1F2C34] text-[#0284C7] dark:text-[#87CEEB]'
                    : 'text-slate-400 hover:text-slate-600 dark:hover:text-slate-200'
                }`}
              >
                <Clock className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => jumpToPack('Favourites')}
                title="Favourites"
                className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 transition-colors ${
                  activeJump === 'Favourites'
                    ? 'bg-[#EAF7FC] dark:bg-[#1F2C34] text-[#0284C7] dark:text-[#87CEEB]'
                    : 'text-slate-400 hover:text-slate-600 dark:hover:text-slate-200'
                }`}
              >
                <Heart className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => jumpToPack('Trending')}
                title="Trending"
                className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 transition-colors ${
                  activeJump === 'Trending'
                    ? 'bg-[#EAF7FC] dark:bg-[#1F2C34] text-[#0284C7] dark:text-[#87CEEB]'
                    : 'text-slate-400 hover:text-slate-600 dark:hover:text-slate-200'
                }`}
              >
                <TrendingUp className="w-4 h-4" />
              </button>

              {bottomPackThumbs.map(({ key, sample }) => {
                const isActive = activeJump === key;
                const isVid = sample ? isVideoUrl(sample.imageUrl) : false;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => jumpToPack(key)}
                    title={key}
                    className={`relative w-8 h-8 rounded-lg p-1 flex items-center justify-center shrink-0 transition-colors ${
                      isActive ? 'bg-[#EAF7FC] dark:bg-[#1F2C34] ring-1 ring-[#0284C7]/50' : 'hover:bg-slate-100 dark:hover:bg-white/5'
                    }`}
                  >
                    {!sample || isVid ? (
                      <Film className="w-4 h-4 text-slate-400" />
                    ) : (
                      <img src={sample.imageUrl} alt={key} className="w-full h-full object-contain" />
                    )}
                    <span className="absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-full bg-[#0284C7] text-white text-[9px] font-bold flex items-center justify-center border border-white dark:border-[#111B21]">
                      +
                    </span>
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={onOpenCreator}
              title="Create new sticker"
              className="w-8 h-8 rounded-lg bg-[#F1F4F7] dark:bg-[#1F2C34] text-[#0284C7] dark:text-[#87CEEB] flex items-center justify-center shrink-0"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>
          {/* Pack Preview Drawer */}
          {previewSection && (
            <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
              <div className="w-full sm:max-w-md bg-white dark:bg-[#111B21] rounded-t-3xl sm:rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden flex flex-col max-h-[82vh]">
                <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200 dark:border-slate-800">
                  <div>
                    <h3 className="text-sm font-bold text-[#102A43] dark:text-white">{previewSection.title}</h3>
                    <p className="text-[11px] text-slate-500">{previewSection.items.length} stickers in pack</p>
                  </div>
                  <div className="flex items-center gap-2">
                    {!previewSection.isMyPack && (
                      <button
                        type="button"
                        onClick={() => togglePinPack(previewSection.key)}
                        className={`px-3 py-1.5 rounded-full text-xs font-semibold flex items-center gap-1 ${
                          pinnedPacks.includes(previewSection.key)
                            ? 'bg-[#0284C7] text-white'
                            : 'bg-[#F1F4F7] dark:bg-[#1F2C34] text-[#102A43] dark:text-white'
                        }`}
                      >
                        <Pin className="w-3.5 h-3.5" />
                        <span>{pinnedPacks.includes(previewSection.key) ? 'Pinned' : 'Pin Pack'}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setPreviewPackKey(null)}
                      aria-label="Close pack preview"
                      className="w-8 h-8 rounded-full hover:bg-slate-100 dark:hover:bg-[#1F2C34] flex items-center justify-center text-slate-500"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>
                <div className="p-4 overflow-y-auto grid grid-cols-4 gap-3">
                  {previewSection.items.map((stk) => {
                    const isVideoFile = isVideoUrl(stk.imageUrl);
                    return (
                      <button
                        key={stk.id}
                        type="button"
                        onClick={() => {
                          handlePickSticker(stk);
                          setPreviewPackKey(null);
                        }}
                        className="aspect-square rounded-2xl p-2 bg-[#F8FAFC] dark:bg-[#1A262E] hover:bg-[#EAF7FC] dark:hover:bg-[#23323C] flex flex-col items-center justify-center gap-1"
                      >
                        {isVideoFile ? (
                          <video src={stk.imageUrl} autoPlay loop muted playsInline className="w-12 h-12 object-contain" />
                        ) : (
                          <img src={stk.imageUrl} alt={stk.name} className="w-12 h-12 object-contain" />
                        )}
                      </button>
                    );
                  })}
                </div>
                <div className="px-4 py-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between">
                  <button
                    type="button"
                    onClick={() => {
                      setPreviewPackKey(null);
                      onOpenCreator();
                    }}
                    className="text-xs font-semibold text-[#0284C7] dark:text-[#87CEEB] flex items-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Create Custom Sticker</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewPackKey(null)}
                    className="px-4 py-1.5 rounded-xl bg-[#0284C7] text-white text-xs font-semibold"
                  >
                    Done
                  </button>
                </div>
              </div>
            </div>
          )}
        </>
      ) : (
        <div className="space-y-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={emojiSearch}
              onChange={(e) => setEmojiSearch(e.target.value)}
              placeholder="Search emojis (love, fire, laugh, party...)"
              className="w-full pl-8 pr-8 py-2 rounded-xl bg-[#F4F6F8] dark:bg-[#1F2C34] text-xs text-[#102A43] dark:text-white focus:outline-none focus:ring-1 focus:ring-[#87CEEB]"
            />
            {emojiSearch && (
              <button
                type="button"
                onClick={() => setEmojiSearch('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div ref={emojiScrollRef} className="max-h-56 overflow-y-auto space-y-3 pr-0.5 py-0.5">
            {!emojiSearch.trim() && recentEmojis.length > 0 && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between px-1">
                  <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400">Recently Used</span>
                  <button
                    type="button"
                    onClick={() => {
                      setRecentEmojis([]);
                      saveIds(recentEmojiStorageKey, []);
                    }}
                    className="text-[11px] font-semibold text-red-500"
                  >
                    Clear
                  </button>
                </div>
                <div className="grid grid-cols-7 sm:grid-cols-8 gap-1">
                  {recentEmojis.map((em) => (
                    <button
                      key={`rec-${em}`}
                      type="button"
                      onClick={() => handlePickEmoji(em)}
                      className="min-h-[44px] rounded-xl text-2xl hover:bg-[#EAF7FC] dark:hover:bg-[#16324F] flex items-center justify-center active:scale-95 transition-transform"
                    >
                      {em}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {filteredEmojiCategories.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-400">No emojis match "{emojiSearch}"</div>
            ) : (
              filteredEmojiCategories.map((cat) => (
                <div
                  key={cat.id}
                  ref={(el) => {
                    emojiCatRefs.current[cat.id] = el;
                  }}
                  className="space-y-1.5"
                >
                  <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400 px-1">{cat.label}</div>
                  <div className="grid grid-cols-7 sm:grid-cols-8 gap-1">
                    {cat.items.map((item) => (
                      <button
                        key={`${cat.id}-${item.char}`}
                        type="button"
                        onClick={() => handlePickEmoji(item.char)}
                        title={item.keywords}
                        className="min-h-[44px] rounded-xl text-2xl hover:bg-[#EAF7FC] dark:hover:bg-[#16324F] flex items-center justify-center active:scale-95 transition-transform"
                      >
                        {item.char}
                      </button>
                    ))}
                  </div>
                </div>
              ))
            )}
          </div>

          <div className="flex items-center gap-1 pt-1.5 border-t border-slate-100 dark:border-slate-800 overflow-x-auto">
            {EMOJI_CATEGORIES.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => {
                  setEmojiSearch('');
                  setActiveEmojiCat(cat.id);
                  requestAnimationFrame(() => {
                    emojiCatRefs.current[cat.id]?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                  });
                }}
                title={cat.label}
                className={`min-w-[40px] h-9 rounded-lg text-base flex items-center justify-center shrink-0 transition-colors ${
                  activeEmojiCat === cat.id
                    ? 'bg-[#EAF7FC] dark:bg-[#1F2C34]'
                    : 'hover:bg-slate-100 dark:hover:bg-[#1F2C34]'
                }`}
              >
                {cat.icon}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
