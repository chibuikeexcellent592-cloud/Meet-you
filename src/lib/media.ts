import { getSessionToken } from './apiClient';

export interface UploadedMediaResult {
  mediaUrl: string;
  fileName: string;
  mimeType: string;
  size: number;
}

export async function uploadMediaFile(
  file: Blob | File,
  fileName: string,
  onProgress?: (percent: number) => void,
): Promise<UploadedMediaResult> {
  const token = getSessionToken();

  return new Promise((resolve, reject) => {
    const formData = new FormData();
    formData.append('file', file, fileName);

    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/media/upload');
    xhr.withCredentials = true;
    xhr.setRequestHeader('X-Requested-With', 'MeetYouWeb');
    if (token) {
      xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    }

    xhr.upload.onprogress = (evt) => {
      if (evt.lengthComputable && onProgress) {
        onProgress(Math.round((evt.loaded / evt.total) * 100));
      }
    };

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          resolve(JSON.parse(xhr.responseText) as UploadedMediaResult);
        } catch {
          reject(new Error('Invalid server response during upload.'));
        }
      } else {
        try {
          const err = JSON.parse(xhr.responseText);
          reject(new Error(err.error || `Upload failed (${xhr.status})`));
        } catch {
          reject(new Error(`Upload failed (${xhr.status})`));
        }
      }
    };

    xhr.onerror = () => reject(new Error('Network error while uploading media.'));
    xhr.send(formData);
  });
}

export function formatFileSize(bytes?: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let idx = 0;
  let val = bytes;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx++;
  }
  return `${val.toFixed(val >= 10 || idx === 0 ? 0 : 1)} ${units[idx]}`;
}

export function formatDuration(seconds?: number): string {
  const total = Math.max(0, Math.floor(seconds || 0));
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function isVideoUrl(url?: string): boolean {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (/^data:video\//i.test(trimmed)) return true;
  return /\.(mp4|webm|mov|m4v|ogv|3gp|3g2|mkv|avi)(\?|#|$)/i.test(trimmed);
}

export const MAX_STICKER_VIDEO_SECONDS = 15;

export async function trimVideoStickerTo15Seconds(file: File): Promise<File> {
  if (typeof document === 'undefined' || typeof window === 'undefined') return file;
  const safeName = file.name && file.name.includes('.') ? file.name : `sticker-clip-${Date.now()}.mp4`;

  let metadata: { duration: number; width: number; height: number } | null = null;
  const probeUrl = URL.createObjectURL(file);
  try {
    metadata = await new Promise<{ duration: number; width: number; height: number } | null>((resolve) => {
      const video = document.createElement('video');
      video.muted = true;
      video.playsInline = true;
      video.preload = 'metadata';
      const timer = window.setTimeout(() => resolve(null), 6000);
      video.onloadedmetadata = () => {
        clearTimeout(timer);
        resolve({
          duration: Number.isFinite(video.duration) ? video.duration : 0,
          width: video.videoWidth || 480,
          height: video.videoHeight || 480,
        });
      };
      video.onerror = () => {
        clearTimeout(timer);
        resolve(null);
      };
      video.src = probeUrl;
    });
  } finally {
    URL.revokeObjectURL(probeUrl);
  }

  if (!metadata) return file;
  const needsTrim = metadata.duration > MAX_STICKER_VIDEO_SECONDS + 0.2;
  const needsCompress = file.size > 14 * 1024 * 1024;
  if (!needsTrim && !needsCompress) {
    return file;
  }

  if (typeof MediaRecorder === 'undefined') {
    return file;
  }

  const targetDurationSec =
    metadata.duration > 0 ? Math.min(MAX_STICKER_VIDEO_SECONDS, metadata.duration) : MAX_STICKER_VIDEO_SECONDS;

  const workUrl = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.setAttribute('playsinline', '');
  video.setAttribute('webkit-playsinline', '');
  video.preload = 'auto';
  video.style.position = 'fixed';
  video.style.left = '-9999px';
  video.style.top = '-9999px';
  video.style.width = '2px';
  video.style.height = '2px';
  video.style.opacity = '0.01';
  video.style.pointerEvents = 'none';
  document.body?.appendChild(video);

  let rafId: number | null = null;
  let stopTimer: number | null = null;
  let canvasStream: MediaStream | null = null;

  try {
    await new Promise<void>((resolve, reject) => {
      const timeout = window.setTimeout(() => reject(new Error('load timeout')), 10000);
      video.onloadeddata = () => {
        clearTimeout(timeout);
        resolve();
      };
      video.onerror = () => {
        clearTimeout(timeout);
        reject(new Error('video decode failed'));
      };
      video.src = workUrl;
    });

    const maxSide = 480;
    const rawW = video.videoWidth || metadata.width || 480;
    const rawH = video.videoHeight || metadata.height || 480;
    const scale = Math.min(1, maxSide / Math.max(rawW, rawH));
    const outW = Math.max(120, Math.round((rawW * scale) / 2) * 2);
    const outH = Math.max(120, Math.round((rawH * scale) / 2) * 2);

    const canvas = document.createElement('canvas');
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext('2d');
    if (!ctx || typeof canvas.captureStream !== 'function') {
      return file;
    }

    video.currentTime = 0;
    await video.play();

    canvasStream = canvas.captureStream(24);
    const mimeCandidates = ['video/webm;codecs=vp8', 'video/webm', 'video/mp4'];
    const pickedMime = mimeCandidates.find((m) => MediaRecorder.isTypeSupported?.(m)) || '';

    let recorder: MediaRecorder;
    try {
      recorder = pickedMime
        ? new MediaRecorder(canvasStream, { mimeType: pickedMime, videoBitsPerSecond: 850_000 })
        : new MediaRecorder(canvasStream);
    } catch {
      recorder = new MediaRecorder(canvasStream);
    }

    const chunks: Blob[] = [];
    recorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) chunks.push(e.data);
    };

    const recordedBlob = await new Promise<Blob | null>((resolve) => {
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        if (rafId !== null) {
          cancelAnimationFrame(rafId);
          rafId = null;
        }
        if (stopTimer !== null) {
          clearTimeout(stopTimer);
          stopTimer = null;
        }
        const outType = recorder.mimeType || pickedMime || 'video/webm';
        const blob = new Blob(chunks, { type: outType });
        resolve(blob.size > 0 ? blob : null);
      };

      recorder.onstop = finish;
      recorder.onerror = () => {
        if (settled) return;
        settled = true;
        resolve(null);
      };

      const drawFrame = () => {
        if (settled) return;
        if (video.readyState >= 2) {
          ctx.drawImage(video, 0, 0, outW, outH);
        }
        if (video.currentTime >= MAX_STICKER_VIDEO_SECONDS || video.ended) {
          if (recorder.state !== 'inactive') {
            try {
              recorder.stop();
            } catch {
              finish();
            }
          }
          return;
        }
        rafId = requestAnimationFrame(drawFrame);
      };

      try {
        recorder.start(250);
      } catch {
        recorder.start();
      }
      drawFrame();

      stopTimer = window.setTimeout(() => {
        if (recorder.state !== 'inactive') {
          try {
            recorder.stop();
          } catch {
            finish();
          }
        }
      }, Math.ceil(targetDurationSec * 1000));
    });

    if (recordedBlob && recordedBlob.size > 0) {
      const ext = (recordedBlob.type || '').includes('mp4') ? 'mp4' : 'webm';
      const stem = safeName.replace(/\.[^.]+$/, '');
      return new File([recordedBlob], `${stem}.${ext}`, { type: recordedBlob.type || `video/${ext}` });
    }
    return file;
  } catch {
    return file;
  } finally {
    if (rafId !== null) cancelAnimationFrame(rafId);
    if (stopTimer !== null) clearTimeout(stopTimer);
    if (canvasStream) canvasStream.getTracks().forEach((t) => t.stop());
    try {
      video.pause();
      video.removeAttribute('src');
      video.load();
      video.remove();
    } catch {
      // ignore
    }
    URL.revokeObjectURL(workUrl);
  }
}
