// Cross-browser compatibility helpers for Chrome, Safari (iOS & macOS), Firefox, Edge, Samsung Internet, Opera, and WebViews

const memoryFallbackStorage = new Map<string, string>();

export function isWebCryptoAvailable(): boolean {
  return (
    typeof globalThis !== 'undefined' &&
    typeof globalThis.crypto !== 'undefined' &&
    typeof globalThis.crypto.subtle !== 'undefined'
  );
}

export function safeRandomUUID(): string {
  try {
    if (typeof globalThis !== 'undefined' && globalThis.crypto) {
      if (typeof globalThis.crypto.randomUUID === 'function') {
        return globalThis.crypto.randomUUID();
      }
      if (typeof globalThis.crypto.getRandomValues === 'function') {
        const bytes = new Uint8Array(16);
        globalThis.crypto.getRandomValues(bytes);
        bytes[6] = (bytes[6] & 0x0f) | 0x40;
        bytes[8] = (bytes[8] & 0x3f) | 0x80;
        const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
        return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
      }
    }
  } catch {
    // Fall back to deterministic-length pseudo-UUID below
  }
  const ts = Date.now().toString(16).padStart(12, '0').slice(-12);
  const rand = () => Math.floor(Math.random() * 0x10000).toString(16).padStart(4, '0');
  return `${rand()}${rand()}-${rand()}-4${rand().slice(1)}-8${rand().slice(1)}-${ts}`;
}

export async function safeCopyText(text: string): Promise<boolean> {
  if (!text) return false;
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall back to textarea + execCommand (Safari/Firefox iframe or non-HTTPS LAN preview)
  }

  try {
    if (typeof document === 'undefined' || !document.body) return false;
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', 'true');
    textarea.style.position = 'fixed';
    textarea.style.top = '-9999px';
    textarea.style.left = '-9999px';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);

    const selection = document.getSelection();
    const savedRange = selection && selection.rangeCount > 0 ? selection.getRangeAt(0) : null;

    textarea.focus();
    textarea.select();
    textarea.setSelectionRange(0, textarea.value.length);

    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);

    if (savedRange && selection) {
      selection.removeAllRanges();
      selection.addRange(savedRange);
    }
    return ok;
  } catch {
    return false;
  }
}

export function safeStorageGet(key: string, kind: 'local' | 'session' = 'local'): string | null {
  try {
    const store = kind === 'session' ? window.sessionStorage : window.localStorage;
    return store.getItem(key);
  } catch {
    return memoryFallbackStorage.get(`${kind}:${key}`) ?? null;
  }
}

export function safeStorageSet(key: string, value: string, kind: 'local' | 'session' = 'local'): void {
  memoryFallbackStorage.set(`${kind}:${key}`, value);
  try {
    const store = kind === 'session' ? window.sessionStorage : window.localStorage;
    store.setItem(key, value);
  } catch {
    // Safari private mode / restricted WebView fallback stays in memoryFallbackStorage
  }
}

export function safeStorageRemove(key: string, kind: 'local' | 'session' = 'local'): void {
  memoryFallbackStorage.delete(`${kind}:${key}`);
  try {
    const store = kind === 'session' ? window.sessionStorage : window.localStorage;
    store.removeItem(key);
  } catch {
    // ignore
  }
}

export function pickSupportedAudioRecordingMime(): { mimeType: string; ext: string } {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return { mimeType: '', ext: 'webm' };
  }
  const candidates: Array<{ mimeType: string; ext: string }> = [
    { mimeType: 'audio/webm;codecs=opus', ext: 'webm' },
    { mimeType: 'audio/webm', ext: 'webm' },
    { mimeType: 'audio/mp4;codecs=mp4a.40.2', ext: 'm4a' },
    { mimeType: 'audio/mp4', ext: 'm4a' },
    { mimeType: 'audio/ogg;codecs=opus', ext: 'ogg' },
    { mimeType: 'audio/ogg', ext: 'ogg' },
    { mimeType: 'audio/3gpp', ext: '3gp' },
    { mimeType: 'audio/aac', ext: 'aac' },
  ];
  for (const item of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(item.mimeType)) {
        return item;
      }
    } catch {
      // continue probing
    }
  }
  return { mimeType: '', ext: 'webm' };
}

export function resolveAudioExtFromMime(mimeType: string): string {
  const lower = (mimeType || '').toLowerCase();
  if (lower.includes('ogg') || lower.includes('opus')) return 'ogg';
  if (lower.includes('mp4') || lower.includes('m4a')) return 'm4a';
  if (lower.includes('3gpp2')) return '3g2';
  if (lower.includes('3gp')) return '3gp';
  if (lower.includes('amr')) return 'amr';
  if (lower.includes('aac')) return 'aac';
  if (lower.includes('mpeg') || lower.includes('mp3')) return 'mp3';
  if (lower.includes('flac')) return 'flac';
  if (lower.includes('wav')) return 'wav';
  return 'webm';
}

export function getSupportedVideoRecorderMime(): string {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return '';
  }
  const candidates = [
    'video/webm;codecs=vp8,opus',
    'video/webm;codecs=h264,opus',
    'video/webm',
    'video/mp4;codecs=avc1,mp4a.40.2',
    'video/mp4',
  ];
  for (const mime of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(mime)) return mime;
    } catch {
      // continue probing
    }
  }
  return '';
}
