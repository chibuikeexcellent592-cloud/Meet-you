import type { ChatAppearanceConfig } from '../types/meetyou';
import { safeStorageGet, safeStorageSet } from './browserCompat';

export type ChatWallpaperPreset = ChatAppearanceConfig['wallpaperPreset'];
export type BubbleCornerStyle = ChatAppearanceConfig['bubbleCorner'];
export type MessageFontSize = ChatAppearanceConfig['fontSize'];
export type ChatAppearanceSettings = ChatAppearanceConfig;

export const DEFAULT_CHAT_APPEARANCE: ChatAppearanceSettings = {
  wallpaperPreset: 'clean',
  customWallpaperUrl: '',
  bubbleColor: '#0284C7',
  bubbleCorner: 'rounded',
  fontSize: 'sm',
};

export const BUBBLE_COLOR_PRESETS = [
  { id: '#0284C7', label: 'Sky Blue' },
  { id: '#2563EB', label: 'Royal Blue' },
  { id: '#059669', label: 'Emerald' },
  { id: '#4F46E5', label: 'Indigo' },
  { id: '#E11D48', label: 'Crimson Rose' },
  { id: '#0F766E', label: 'Teal' },
];

export const WALLPAPER_PRESETS: Array<{
  id: Exclude<ChatWallpaperPreset, 'custom'>;
  label: string;
  lightBg: string;
  darkBg: string;
}> = [
  { id: 'clean', label: 'Clean Crisp', lightBg: '#F4F6F8', darkBg: '#0B141A' },
  { id: 'sky-mist', label: 'Sky Mist', lightBg: '#E3F4FC', darkBg: '#0D2131' },
  { id: 'soft-grid', label: 'Soft Grid', lightBg: '#EFF4F8', darkBg: '#0E1A24' },
  { id: 'midnight-ocean', label: 'Deep Ocean', lightBg: '#E6EEF6', darkBg: '#07111A' },
  { id: 'slate-dots', label: 'Slate Dots', lightBg: '#EEF2F5', darkBg: '#131B22' },
];

export const APPEARANCE_EVENT = 'meetyou:appearance-changed';

export function getAppearanceStorageKey(uid?: string): string {
  return uid ? `meetyou_chat_appearance_${uid}` : 'meetyou_chat_appearance';
}

export function loadChatAppearance(
  uid?: string,
  siteDefaults?: Partial<ChatAppearanceSettings> | null,
): ChatAppearanceSettings {
  const base = { ...DEFAULT_CHAT_APPEARANCE, ...(siteDefaults || {}) };
  try {
    const raw =
      (uid ? safeStorageGet(getAppearanceStorageKey(uid), 'local') : null) ||
      safeStorageGet('meetyou_chat_appearance', 'local');
    if (!raw) return base;
    const parsed = JSON.parse(raw) as Partial<ChatAppearanceSettings>;
    return { ...base, ...parsed };
  } catch {
    return base;
  }
}

export function saveChatAppearance(next: ChatAppearanceSettings, uid?: string): void {
  try {
    const json = JSON.stringify(next);
    if (uid) safeStorageSet(getAppearanceStorageKey(uid), json, 'local');
    safeStorageSet('meetyou_chat_appearance', json, 'local');
    window.dispatchEvent(new CustomEvent(APPEARANCE_EVENT, { detail: next }));
  } catch {
    // ignore storage failures
  }
}
