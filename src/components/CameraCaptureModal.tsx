import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Camera,
  Check,
  Crop,
  Image as ImageIcon,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Send,
  Smile,
  Sparkles,
  Trash2,
  Type,
  Undo2,
  X,
  Zap,
  ZapOff,
} from 'lucide-react';
import { getSupportedVideoRecorderMime } from '../lib/browserCompat';

export type CameraCaptureMode = 'video' | 'photo' | 'video-note';

export interface MediaDraftPayload {
  file: File;
  mediaType: 'image' | 'video';
  caption: string;
  viewOnce: boolean;
  durationSec?: number;
}

interface CameraCaptureModalProps {
  open: boolean;
  recipientLabel: string;
  initialMode?: CameraCaptureMode;
  initialDraft?: { file: File; previewUrl: string; mediaType: 'image' | 'video' } | null;
  onClose: () => void;
  onSendMedia: (payload: MediaDraftPayload) => void;
}

const EFFECTS = [
  { id: 'none', label: 'Normal', css: '' },
  { id: 'vivid', label: 'Vivid', css: 'contrast(1.14) saturate(1.28)' },
  { id: 'warm', label: 'Warm', css: 'sepia(0.22) saturate(1.18) brightness(1.04)' },
  { id: 'cool', label: 'Cool', css: 'hue-rotate(-10deg) saturate(1.1) brightness(1.03)' },
  { id: 'lowlight', label: 'Night', css: 'brightness(1.36) contrast(1.08)' },
  { id: 'bw', label: 'Mono', css: 'grayscale(1) contrast(1.15)' },
] as const;

type EditorTool = 'none' | 'crop' | 'draw' | 'text' | 'sticker';
type CropPreset = 'free' | 'orig' | '1:1' | '4:3' | '16:9' | '3:4';
type TextFontStyle = 'classic' | 'modern' | 'neon' | 'typewriter' | 'strong';
type TextBgStyle = 'solid' | 'translucent' | 'outline' | 'none';
type CropDragMode = 'move' | 'nw' | 'ne' | 'sw' | 'se' | 'n' | 's' | 'w' | 'e';

interface CropBox {
  x: number; // 0..1
  y: number; // 0..1
  w: number; // 0..1
  h: number; // 0..1
}

interface DrawStroke {
  color: string;
  width: number;
  points: Array<{ x: number; y: number }>;
}

interface OverlayTextItem {
  id: string;
  text: string;
  color: string;
  bgStyle: TextBgStyle;
  fontStyle: TextFontStyle;
  align: 'left' | 'center' | 'right';
  x: number; // 0..1
  y: number; // 0..1
}

interface OverlayStickerItem {
  id: string;
  emoji: string;
  x: number; // 0..1
  y: number; // 0..1
  size: number;
}

interface StoredRecentItem {
  id: string;
  name: string;
  mediaType: 'image' | 'video';
  durationSec?: number;
  blob: Blob;
  createdAt: number;
}

interface DisplayRecentItem extends StoredRecentItem {
  previewUrl: string;
}

const DRAW_COLORS = [
  '#FFFFFF',
  '#0F172A',
  '#EF4444',
  '#F97316',
  '#FACC15',
  '#22C55E',
  '#38BDF8',
  '#3B82F6',
  '#A855F7',
  '#EC4899',
];

const EDITOR_STICKERS = ['❤️', '🔥', '😂', '👍', '😍', '🎉', '✨', '💯', '🙌', '🥳', '😎', '💙'];

const CROP_PRESETS: Array<{ id: CropPreset; label: string; ratio: number | null }> = [
  { id: 'free', label: 'Free', ratio: null },
  { id: 'orig', label: 'Original', ratio: null },
  { id: '1:1', label: '1:1', ratio: 1 },
  { id: '4:3', label: '4:3', ratio: 4 / 3 },
  { id: '16:9', label: '16:9', ratio: 16 / 9 },
  { id: '3:4', label: '3:4', ratio: 3 / 4 },
];

const TEXT_FONTS: Array<{ id: TextFontStyle; label: string; cssFont: string; canvasFontPrefix: string }> = [
  {
    id: 'classic',
    label: 'Classic',
    cssFont: 'system-ui, -apple-system, BlinkMacSystemFont, sans-serif',
    canvasFontPrefix: '700',
  },
  {
    id: 'modern',
    label: 'Modern',
    cssFont: '"Plus Jakarta Sans", "Inter", system-ui, sans-serif',
    canvasFontPrefix: '600',
  },
  {
    id: 'neon',
    label: 'Neon',
    cssFont: '"Trebuchet MS", system-ui, sans-serif',
    canvasFontPrefix: '700',
  },
  {
    id: 'typewriter',
    label: 'Typewriter',
    cssFont: 'ui-monospace, SFMono-Regular, Menlo, Monaco, monospace',
    canvasFontPrefix: '700',
  },
  {
    id: 'strong',
    label: 'Strong',
    cssFont: 'Impact, "Arial Black", system-ui, sans-serif',
    canvasFontPrefix: '900',
  },
];

const RECENTS_DB_NAME = 'meetyou_camera_recents';
const RECENTS_STORE = 'recents';

function openRecentsDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(RECENTS_DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(RECENTS_STORE)) {
        db.createObjectStore(RECENTS_STORE, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('IndexedDB error'));
  });
}

async function loadCameraRecents(): Promise<StoredRecentItem[]> {
  try {
    const db = await openRecentsDb();
    return await new Promise((resolve) => {
      const tx = db.transaction(RECENTS_STORE, 'readonly');
      const store = tx.objectStore(RECENTS_STORE);
      const getAll = store.getAll();
      getAll.onsuccess = () => {
        const items = (Array.isArray(getAll.result) ? getAll.result : []) as StoredRecentItem[];
        items.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
        resolve(items.slice(0, 18));
      };
      getAll.onerror = () => resolve([]);
    });
  } catch {
    return [];
  }
}

async function probeVideoDurationSec(blob: Blob): Promise<number | undefined> {
  return new Promise((resolve) => {
    try {
      const url = URL.createObjectURL(blob);
      const v = document.createElement('video');
      v.preload = 'metadata';
      v.muted = true;
      const timer = window.setTimeout(() => {
        URL.revokeObjectURL(url);
        resolve(undefined);
      }, 1500);
      v.onloadedmetadata = () => {
        window.clearTimeout(timer);
        const dur = Number.isFinite(v.duration) && v.duration > 0 ? Math.round(v.duration) : undefined;
        URL.revokeObjectURL(url);
        resolve(dur);
      };
      v.onerror = () => {
        window.clearTimeout(timer);
        URL.revokeObjectURL(url);
        resolve(undefined);
      };
      v.src = url;
    } catch {
      resolve(undefined);
    }
  });
}

async function saveCameraRecent(
  file: File,
  mediaType: 'image' | 'video',
  knownDurationSec?: number,
): Promise<void> {
  try {
    if (file.size > 16 * 1024 * 1024) return;
    const durationSec =
      mediaType === 'video' ? knownDurationSec ?? (await probeVideoDurationSec(file)) : undefined;
    const db = await openRecentsDb();
    const item: StoredRecentItem = {
      id: `rec_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      name: file.name,
      mediaType,
      durationSec,
      blob: file,
      createdAt: Date.now(),
    };
    await new Promise<void>((resolve) => {
      const tx = db.transaction(RECENTS_STORE, 'readwrite');
      const store = tx.objectStore(RECENTS_STORE);
      store.put(item);
      const getAll = store.getAll();
      getAll.onsuccess = () => {
        const all = (Array.isArray(getAll.result) ? getAll.result : []) as StoredRecentItem[];
        all.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
        for (const extra of all.slice(18)) {
          store.delete(extra.id);
        }
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // ignore storage errors
  }
}

function formatShortVideoDuration(sec?: number): string {
  const safe = Math.max(0, Math.round(sec || 0));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export const CameraCaptureModal: React.FC<CameraCaptureModalProps> = ({
  open,
  recipientLabel,
  initialMode = 'photo',
  initialDraft = null,
  onClose,
  onSendMedia,
}) => {
  const [mode, setMode] = useState<CameraCaptureMode>(initialMode);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [flashOn, setFlashOn] = useState(false);
  const [torchSupported, setTorchSupported] = useState(false);
  const [effectIndex, setEffectIndex] = useState(0);
  const [recording, setRecording] = useState(false);
  const [recordSec, setRecordSec] = useState(0);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [cameraReady, setCameraReady] = useState(false);

  const [recentItems, setRecentItems] = useState<DisplayRecentItem[]>([]);

  const [draft, setDraft] = useState<{
    file: File;
    previewUrl: string;
    mediaType: 'image' | 'video';
    durationSec?: number;
  } | null>(initialDraft);
  const [caption, setCaption] = useState('');
  const [viewOnce, setViewOnce] = useState(false);
  const [exportingEdit, setExportingEdit] = useState(false);

  // Interactive Photo Editor state
  const [activeTool, setActiveTool] = useState<EditorTool>('none');
  const [cropPreset, setCropPreset] = useState<CropPreset>('free');
  const [cropBox, setCropBox] = useState<CropBox>({ x: 0, y: 0, w: 1, h: 1 });
  const [rotationDeg, setRotationDeg] = useState(0);
  const [rotatedPreviewUrl, setRotatedPreviewUrl] = useState<string | null>(null);
  const [croppedPreviewUrl, setCroppedPreviewUrl] = useState<string | null>(null);
  const [strokes, setStrokes] = useState<DrawStroke[]>([]);
  const [drawColor, setDrawColor] = useState('#38BDF8');
  const [drawWidth, setDrawWidth] = useState(5);

  // WhatsApp Text Overlay Tool State
  const [textItems, setTextItems] = useState<OverlayTextItem[]>([]);
  const [editingTextId, setEditingTextId] = useState<string | null>(null);
  const [newTextValue, setNewTextValue] = useState('');
  const [newTextColor, setNewTextColor] = useState('#FFFFFF');
  const [newTextBgStyle, setNewTextBgStyle] = useState<TextBgStyle>('solid');
  const [newTextFontStyle, setNewTextFontStyle] = useState<TextFontStyle>('classic');
  const [newTextAlign, setNewTextAlign] = useState<'left' | 'center' | 'right'>('center');

  const [stickerItems, setStickerItems] = useState<OverlayStickerItem[]>([]);
  const [imgNaturalSize, setImgNaturalSize] = useState<{ w: number; h: number }>({ w: 800, h: 800 });

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<number | null>(null);
  const recordStartRef = useRef<number>(0);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const multiRecentsInputRef = useRef<HTMLInputElement | null>(null);
  const nativeFallbackRef = useRef<HTMLInputElement | null>(null);
  const editorStageRef = useRef<HTMLDivElement | null>(null);
  const cropStageRef = useRef<HTMLDivElement | null>(null);
  const drawCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const activeStrokeRef = useRef<DrawStroke | null>(null);
  const draggingOverlayRef = useRef<{ kind: 'text' | 'sticker'; id: string; moved: boolean } | null>(null);
  const cropDragRef = useRef<{
    mode: CropDragMode;
    startX: number;
    startY: number;
    startBox: CropBox;
  } | null>(null);
  const loadedDraftImgRef = useRef<HTMLImageElement | null>(null);

  const resetEditorState = () => {
    setActiveTool('none');
    setCropPreset('free');
    setCropBox({ x: 0, y: 0, w: 1, h: 1 });
    setRotationDeg(0);
    setRotatedPreviewUrl(null);
    setCroppedPreviewUrl(null);
    loadedDraftImgRef.current = null;
    setStrokes([]);
    setTextItems([]);
    setEditingTextId(null);
    setNewTextValue('');
    setNewTextColor('#FFFFFF');
    setNewTextBgStyle('solid');
    setNewTextFontStyle('classic');
    setNewTextAlign('center');
    setStickerItems([]);
  };

  const stopCameraStream = () => {
    if (recordTimerRef.current) {
      window.clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    try {
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        recorderRef.current.stop();
      }
    } catch {
      // ignore
    }
    recorderRef.current = null;
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {
          // ignore
        }
      });
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraReady(false);
    setRecording(false);
    setRecordSec(0);
    setFlashOn(false);
    setTorchSupported(false);
  };

  const refreshRecentsList = async () => {
    const stored = await loadCameraRecents();
    setRecentItems((prev) => {
      prev.forEach((p) => URL.revokeObjectURL(p.previewUrl));
      return stored.map((item) => ({
        ...item,
        previewUrl: URL.createObjectURL(item.blob),
      }));
    });
  };

  useEffect(() => {
    if (!open) {
      stopCameraStream();
      setDraft((prev) => {
        if (prev?.previewUrl && prev !== initialDraft) {
          URL.revokeObjectURL(prev.previewUrl);
        }
        return null;
      });
      setCaption('');
      setViewOnce(false);
      setCameraError(null);
      resetEditorState();
      setRecentItems((prev) => {
        prev.forEach((p) => URL.revokeObjectURL(p.previewUrl));
        return [];
      });
      return;
    }
    setMode(initialMode);
    if (initialDraft) {
      setDraft(initialDraft);
      resetEditorState();
    } else {
      void refreshRecentsList();
    }
  }, [open, initialMode, initialDraft]);

  useEffect(() => {
    if (!open || draft) {
      stopCameraStream();
      return;
    }

    let cancelled = false;
    const startStream = async () => {
      stopCameraStream();
      setCameraError(null);
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setCameraError('Live camera preview is unavailable on this browser. Choose Gallery or System Camera.');
        return;
      }
      try {
        const wantAudio = mode === 'video' || mode === 'video-note';
        const constraints: MediaStreamConstraints = {
          video: {
            facingMode: { ideal: facingMode },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: wantAudio,
        };
        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia(constraints);
        } catch {
          stream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: { ideal: facingMode } },
            audio: false,
          });
        }
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }
        const videoTrack = stream.getVideoTracks()[0];
        if (videoTrack && typeof videoTrack.getCapabilities === 'function') {
          try {
            const caps = videoTrack.getCapabilities() as MediaTrackCapabilities & { torch?: boolean };
            setTorchSupported(Boolean(caps.torch));
          } catch {
            setTorchSupported(false);
          }
        }
        setCameraReady(true);
      } catch (err) {
        setCameraError(
          err instanceof Error && err.name === 'NotAllowedError'
            ? 'Camera permission denied. Allow access or pick from Gallery.'
            : 'Unable to open live camera. Use Gallery or System Camera below.',
        );
      }
    };

    void startStream();
    return () => {
      cancelled = true;
      stopCameraStream();
    };
  }, [open, draft, facingMode, mode]);

  // Load draft image once and keep rotated/cropped preview URLs perfectly synced
  const rebuildCropPreviews = (img: HTMLImageElement, deg: number, box: CropBox) => {
    const natW = img.naturalWidth || img.width || 800;
    const natH = img.naturalHeight || img.height || 800;
    const rotRad = ((deg % 360) * Math.PI) / 180;
    const swap = deg % 180 !== 0;
    const rotW = swap ? natH : natW;
    const rotH = swap ? natW : natH;

    const previewScale = Math.min(1, 1080 / Math.max(rotW, rotH));
    const rW = Math.max(1, Math.round(rotW * previewScale));
    const rH = Math.max(1, Math.round(rotH * previewScale));

    const rotCanvas = document.createElement('canvas');
    rotCanvas.width = rW;
    rotCanvas.height = rH;
    const rCtx = rotCanvas.getContext('2d');
    if (!rCtx) return;
    rCtx.translate(rW / 2, rH / 2);
    rCtx.rotate(rotRad);
    rCtx.drawImage(img, -(natW * previewScale) / 2, -(natH * previewScale) / 2, natW * previewScale, natH * previewScale);
    setRotatedPreviewUrl(rotCanvas.toDataURL('image/jpeg', 0.9));

    const cX = Math.round(box.x * rW);
    const cY = Math.round(box.y * rH);
    const cW = Math.max(4, Math.round(box.w * rW));
    const cH = Math.max(4, Math.round(box.h * rH));
    if (box.x <= 0.002 && box.y <= 0.002 && box.w >= 0.996 && box.h >= 0.996 && deg % 360 === 0) {
      setCroppedPreviewUrl(null);
      return;
    }
    const cropCanvas = document.createElement('canvas');
    cropCanvas.width = cW;
    cropCanvas.height = cH;
    const cCtx = cropCanvas.getContext('2d');
    if (cCtx) {
      cCtx.drawImage(rotCanvas, cX, cY, cW, cH, 0, 0, cW, cH);
      setCroppedPreviewUrl(cropCanvas.toDataURL('image/jpeg', 0.92));
    }
  };

  useEffect(() => {
    if (!draft || draft.mediaType !== 'image') {
      loadedDraftImgRef.current = null;
      setRotatedPreviewUrl(null);
      setCroppedPreviewUrl(null);
      return;
    }
    let cancelled = false;
    const img = new Image();
    img.onload = () => {
      if (cancelled) return;
      loadedDraftImgRef.current = img;
      setImgNaturalSize({ w: img.naturalWidth || img.width, h: img.naturalHeight || img.height });
      rebuildCropPreviews(img, rotationDeg, cropBox);
    };
    img.src = draft.previewUrl;
    return () => {
      cancelled = true;
    };
  }, [draft?.previewUrl, draft?.mediaType]);

  useEffect(() => {
    if (loadedDraftImgRef.current && draft?.mediaType === 'image') {
      rebuildCropPreviews(loadedDraftImgRef.current, rotationDeg, cropBox);
    }
  }, [rotationDeg, cropBox.x, cropBox.y, cropBox.w, cropBox.h]);

  const rotatedDims = useMemo(() => {
    const swap = rotationDeg % 180 !== 0;
    return {
      w: swap ? imgNaturalSize.h : imgNaturalSize.w,
      h: swap ? imgNaturalSize.w : imgNaturalSize.h,
    };
  }, [rotationDeg, imgNaturalSize]);

  const croppedStageRatio = useMemo(() => {
    const pw = Math.max(1, cropBox.w * rotatedDims.w);
    const ph = Math.max(1, cropBox.h * rotatedDims.h);
    return pw / ph;
  }, [cropBox, rotatedDims]);

  // Repaint draw canvas whenever strokes change or stage resizes
  useEffect(() => {
    const canvas = drawCanvasRef.current;
    const stage = editorStageRef.current;
    if (!canvas || !stage) return;
    const rect = stage.getBoundingClientRect();
    const w = Math.max(1, Math.round(rect.width));
    const h = Math.max(1, Math.round(rect.height));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, w, h);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const st of strokes) {
      if (st.points.length < 2) continue;
      ctx.strokeStyle = st.color;
      ctx.lineWidth = st.width;
      ctx.beginPath();
      ctx.moveTo(st.points[0].x * w, st.points[0].y * h);
      for (let i = 1; i < st.points.length; i++) {
        ctx.lineTo(st.points[i].x * w, st.points[i].y * h);
      }
      ctx.stroke();
    }
  }, [strokes, croppedStageRatio, rotationDeg, imgNaturalSize, draft?.previewUrl, activeTool]);

  if (!open) return null;

  const activeEffect = EFFECTS[effectIndex] || EFFECTS[0];
  const combinedFilter = activeEffect.css;

  const toggleFlash = async () => {
    const track = streamRef.current?.getVideoTracks()?.[0];
    const next = !flashOn;
    setFlashOn(next);
    if (track && torchSupported && typeof track.applyConstraints === 'function') {
      try {
        await track.applyConstraints({
          advanced: [{ torch: next } as MediaTrackConstraintSet & { torch: boolean }],
        });
      } catch {
        // fallback simulated screen flash for front camera
      }
    }
  };

  const capturePhoto = async () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) return;

    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    if (combinedFilter) {
      ctx.filter = combinedFilter;
    }
    if (facingMode === 'user') {
      ctx.translate(canvas.width, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

    canvas.toBlob(
      (blob) => {
        if (!blob) return;
        const file = new File([blob], `photo_${Date.now()}.jpg`, { type: 'image/jpeg' });
        const previewUrl = URL.createObjectURL(blob);
        void saveCameraRecent(file, 'image');
        resetEditorState();
        setDraft({ file, previewUrl, mediaType: 'image' });
      },
      'image/jpeg',
      0.92,
    );
  };

  const stopRecording = () => {
    if (recordTimerRef.current) {
      window.clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
    setRecording(false);
  };

  const startRecording = () => {
    const stream = streamRef.current;
    if (!stream || recording) return;
    const mimeType = getSupportedVideoRecorderMime();
    try {
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      chunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        const finalMime = recorder.mimeType || mimeType || 'video/webm';
        const blob = new Blob(chunksRef.current, { type: finalMime });
        if (blob.size === 0) return;
        const ext = finalMime.includes('mp4') ? 'mp4' : 'webm';
        const dur = Math.max(1, Math.round((Date.now() - recordStartRef.current) / 1000));
        const file = new File([blob], `${mode === 'video-note' ? 'videonote' : 'video'}_${Date.now()}.${ext}`, {
          type: finalMime,
        });
        const previewUrl = URL.createObjectURL(blob);
        void saveCameraRecent(file, 'video', dur);
        resetEditorState();
        setDraft({ file, previewUrl, mediaType: 'video', durationSec: dur });
      };
      recordStartRef.current = Date.now();
      recorder.start(250);
      recorderRef.current = recorder;
      setRecording(true);
      setRecordSec(0);
      recordTimerRef.current = window.setInterval(() => {
        setRecordSec((s) => {
          const next = s + 1;
          if (mode === 'video-note' && next >= 60) {
            stopRecording();
          }
          return next;
        });
      }, 1000);
    } catch {
      setCameraError('Video recording failed on this browser. Try picking a video from Gallery.');
    }
  };

  const handleShutterPress = () => {
    if (mode === 'photo') {
      void capturePhoto();
    } else if (recording) {
      stopRecording();
    } else {
      startRecording();
    }
  };

  const handleFileChosen = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const isVideo = file.type.startsWith('video/') || /\.(mp4|webm|mov|m4v)$/i.test(file.name);
    const mediaType = isVideo ? 'video' : 'image';
    void saveCameraRecent(file, mediaType);
    const previewUrl = URL.createObjectURL(file);
    resetEditorState();
    setDraft({ file, previewUrl, mediaType });
  };

  const handleMultiDevicePick = async () => {
    const winWithPicker = window as Window & {
      showOpenFilePicker?: (opts?: {
        multiple?: boolean;
        types?: Array<{ description?: string; accept: Record<string, string[]> }>;
      }) => Promise<Array<{ getFile: () => Promise<File> }>>;
    };
    if (typeof winWithPicker.showOpenFilePicker === 'function') {
      try {
        const handles = await winWithPicker.showOpenFilePicker({
          multiple: true,
          types: [
            {
              description: 'Photos and Videos',
              accept: {
                'image/*': ['.png', '.jpg', '.jpeg', '.webp', '.gif'],
                'video/*': ['.mp4', '.webm', '.mov'],
              },
            },
          ],
        });
        const files = await Promise.all(handles.map((h) => h.getFile()));
        for (const f of files.slice(0, 14)) {
          const isVideo = f.type.startsWith('video/') || /\.(mp4|webm|mov|m4v)$/i.test(f.name);
          await saveCameraRecent(f, isVideo ? 'video' : 'image');
        }
        await refreshRecentsList();
        if (files.length === 1) {
          const f = files[0];
          const isVideo = f.type.startsWith('video/') || /\.(mp4|webm|mov|m4v)$/i.test(f.name);
          resetEditorState();
          setDraft({ file: f, previewUrl: URL.createObjectURL(f), mediaType: isVideo ? 'video' : 'image' });
        }
        return;
      } catch {
        // User cancelled or picker blocked inside iframe -> fall back to multi <input>
      }
    }
    multiRecentsInputRef.current?.click();
  };

  const handleMultiFilesInput = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;
    for (const f of files.slice(0, 14)) {
      const isVideo = f.type.startsWith('video/') || /\.(mp4|webm|mov|m4v)$/i.test(f.name);
      await saveCameraRecent(f, isVideo ? 'video' : 'image');
    }
    await refreshRecentsList();
    if (files.length === 1) {
      const f = files[0];
      const isVideo = f.type.startsWith('video/') || /\.(mp4|webm|mov|m4v)$/i.test(f.name);
      resetEditorState();
      setDraft({ file: f, previewUrl: URL.createObjectURL(f), mediaType: isVideo ? 'video' : 'image' });
    }
  };

  const handleSelectRecent = (item: DisplayRecentItem) => {
    const file = new File([item.blob], item.name || `recent_${Date.now()}.jpg`, {
      type: item.blob.type || (item.mediaType === 'video' ? 'video/mp4' : 'image/jpeg'),
    });
    const previewUrl = URL.createObjectURL(item.blob);
    resetEditorState();
    setDraft({ file, previewUrl, mediaType: item.mediaType, durationSec: item.durationSec });
  };

  const handleRetake = () => {
    if (draft?.previewUrl) {
      URL.revokeObjectURL(draft.previewUrl);
    }
    setDraft(null);
    setCaption('');
    setViewOnce(false);
    resetEditorState();
    void refreshRecentsList();
  };

  const isCropped = cropBox.x > 0.002 || cropBox.y > 0.002 || cropBox.w < 0.996 || cropBox.h < 0.996;
  const hasPhotoEdits =
    isCropped ||
    rotationDeg % 360 !== 0 ||
    strokes.length > 0 ||
    textItems.length > 0 ||
    stickerItems.length > 0;

  const applyPresetToCropBox = (preset: CropPreset) => {
    setCropPreset(preset);
    if (preset === 'free' || preset === 'orig') {
      setCropBox({ x: 0, y: 0, w: 1, h: 1 });
      return;
    }
    const found = CROP_PRESETS.find((p) => p.id === preset);
    if (!found?.ratio) return;
    const natRatio = rotatedDims.w / Math.max(1, rotatedDims.h);
    const target = found.ratio;
    let w = 1;
    let h = 1;
    if (natRatio > target) {
      h = 0.88;
      w = Math.min(1, (h * target) / natRatio);
    } else {
      w = 0.88;
      h = Math.min(1, (w * natRatio) / target);
    }
    setCropBox({
      x: (1 - w) / 2,
      y: (1 - h) / 2,
      w,
      h,
    });
  };

  const startCropDrag = (dragMode: CropDragMode, e: React.PointerEvent) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    cropDragRef.current = {
      mode: dragMode,
      startX: e.clientX,
      startY: e.clientY,
      startBox: { ...cropBox },
    };
  };

  const handleCropPointerMove = (e: React.PointerEvent) => {
    const drag = cropDragRef.current;
    const stage = cropStageRef.current;
    if (!drag || !stage) return;
    const rect = stage.getBoundingClientRect();
    const dx = (e.clientX - drag.startX) / Math.max(1, rect.width);
    const dy = (e.clientY - drag.startY) / Math.max(1, rect.height);
    const minSize = 0.14;
    const b = drag.startBox;

    if (drag.mode === 'move') {
      const nextX = Math.max(0, Math.min(1 - b.w, b.x + dx));
      const nextY = Math.max(0, Math.min(1 - b.h, b.y + dy));
      setCropBox({ ...b, x: nextX, y: nextY });
      return;
    }

    let left = b.x;
    let top = b.y;
    let right = b.x + b.w;
    let bottom = b.y + b.h;

    if (drag.mode.includes('w')) left = Math.max(0, Math.min(right - minSize, b.x + dx));
    if (drag.mode.includes('e')) right = Math.min(1, Math.max(left + minSize, b.x + b.w + dx));
    if (drag.mode.includes('n')) top = Math.max(0, Math.min(bottom - minSize, b.y + dy));
    if (drag.mode.includes('s')) bottom = Math.min(1, Math.max(top + minSize, b.y + b.h + dy));

    let nextW = right - left;
    let nextH = bottom - top;

    const activePreset = CROP_PRESETS.find((p) => p.id === cropPreset);
    const lockRatio =
      cropPreset === 'orig'
        ? rotatedDims.w / Math.max(1, rotatedDims.h)
        : activePreset?.ratio || null;

    if (lockRatio) {
      const natRatio = rotatedDims.w / Math.max(1, rotatedDims.h);
      const normRatio = lockRatio / natRatio; // (w / h) in normalized 0..1 units
      if (drag.mode === 'n' || drag.mode === 's') {
        nextW = Math.max(minSize, nextH * normRatio);
        if (left + nextW > 1) {
          nextW = 1 - left;
          nextH = nextW / normRatio;
        }
      } else {
        nextH = Math.max(minSize, nextW / normRatio);
        if (top + nextH > 1) {
          nextH = 1 - top;
          nextW = nextH * normRatio;
        }
      }
      if (drag.mode.includes('w')) left = Math.max(0, right - nextW);
      if (drag.mode.includes('n')) top = Math.max(0, bottom - nextH);
    }

    setCropBox({
      x: Math.max(0, Math.min(1 - minSize, left)),
      y: Math.max(0, Math.min(1 - minSize, top)),
      w: Math.max(minSize, Math.min(1 - left, nextW)),
      h: Math.max(minSize, Math.min(1 - top, nextH)),
    });
  };

  const handleCropPointerUp = () => {
    cropDragRef.current = null;
  };

  const renderEditedPhotoFile = async (): Promise<File> => {
    if (!draft) throw new Error('No draft');
    if (!hasPhotoEdits || draft.mediaType !== 'image') return draft.file;

    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Image load failed'));
      el.src = draft.previewUrl;
    });

    // Step 1: Rotate natural image onto temp canvas
    const rotRad = ((rotationDeg % 360) * Math.PI) / 180;
    const swap = rotationDeg % 180 !== 0;
    const rotW = swap ? img.naturalHeight || img.height : img.naturalWidth || img.width;
    const rotH = swap ? img.naturalWidth || img.width : img.naturalHeight || img.height;

    const rotCanvas = document.createElement('canvas');
    rotCanvas.width = rotW;
    rotCanvas.height = rotH;
    const rCtx = rotCanvas.getContext('2d');
    if (!rCtx) return draft.file;
    rCtx.translate(rotW / 2, rotH / 2);
    rCtx.rotate(rotRad);
    rCtx.drawImage(img, -(img.naturalWidth || img.width) / 2, -(img.naturalHeight || img.height) / 2);

    // Step 2: Interactive normalized crop box
    const srcX = Math.max(0, Math.round(cropBox.x * rotW));
    const srcY = Math.max(0, Math.round(cropBox.y * rotH));
    const srcW = Math.max(1, Math.min(rotW - srcX, Math.round(cropBox.w * rotW)));
    const srcH = Math.max(1, Math.min(rotH - srcY, Math.round(cropBox.h * rotH)));

    const maxDim = 1600;
    const scale = Math.min(1, maxDim / Math.max(srcW, srcH));
    const outW = Math.max(1, Math.round(srcW * scale));
    const outH = Math.max(1, Math.round(srcH * scale));

    const outCanvas = document.createElement('canvas');
    outCanvas.width = outW;
    outCanvas.height = outH;
    const ctx = outCanvas.getContext('2d');
    if (!ctx) return draft.file;

    ctx.drawImage(rotCanvas, srcX, srcY, srcW, srcH, 0, 0, outW, outH);

    const stageRect = editorStageRef.current?.getBoundingClientRect();
    const widthScale = stageRect && stageRect.width > 0 ? outW / stageRect.width : outW / 360;

    // Step 3: Draw freehand strokes
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const st of strokes) {
      if (st.points.length < 2) continue;
      ctx.strokeStyle = st.color;
      ctx.lineWidth = st.width * widthScale;
      ctx.beginPath();
      ctx.moveTo(st.points[0].x * outW, st.points[0].y * outH);
      for (let i = 1; i < st.points.length; i++) {
        ctx.lineTo(st.points[i].x * outW, st.points[i].y * outH);
      }
      ctx.stroke();
    }

    // Step 4: Draw WhatsApp-styled multiline text overlays
    for (const item of textItems) {
      const fontMeta = TEXT_FONTS.find((f) => f.id === item.fontStyle) || TEXT_FONTS[0];
      const fontSize = Math.round(24 * widthScale);
      const lineHeight = Math.round(fontSize * 1.25);
      ctx.save();
      ctx.font = `${fontMeta.canvasFontPrefix} ${fontSize}px ${fontMeta.cssFont}`;
      ctx.textAlign = item.align;
      ctx.textBaseline = 'middle';

      const lines = item.text.split('\n');
      const maxWidth = Math.max(...lines.map((ln) => ctx.measureText(ln).width), fontSize);
      const padX = Math.round(14 * widthScale);
      const padY = Math.round(8 * widthScale);
      const totalH = lines.length * lineHeight + padY * 2;
      const boxW = maxWidth + padX * 2;
      const tx = item.x * outW;
      const ty = item.y * outH;
      const startY = ty - ((lines.length - 1) * lineHeight) / 2;

      if (item.bgStyle === 'solid' || item.bgStyle === 'translucent') {
        const isLightInk = item.color.toUpperCase() === '#FFFFFF' || item.color.toUpperCase() === '#FACC15';
        const alpha = item.bgStyle === 'solid' ? 0.94 : 0.62;
        ctx.fillStyle = isLightInk ? `rgba(15,23,42,${alpha})` : `rgba(255,255,255,${alpha})`;
        const boxLeft =
          item.align === 'left'
            ? tx - padX
            : item.align === 'right'
              ? tx - boxW + padX
              : tx - boxW / 2;
        ctx.beginPath();
        ctx.roundRect(boxLeft, ty - totalH / 2, boxW, totalH, 12 * widthScale);
        ctx.fill();
      }

      for (let idx = 0; idx < lines.length; idx++) {
        const ly = startY + idx * lineHeight;
        if (item.fontStyle === 'neon') {
          ctx.shadowColor = item.color;
          ctx.shadowBlur = Math.round(14 * widthScale);
        } else if (item.bgStyle === 'none') {
          ctx.shadowColor = 'rgba(0,0,0,0.85)';
          ctx.shadowBlur = Math.round(6 * widthScale);
        }
        if (item.bgStyle === 'outline') {
          ctx.lineWidth = Math.max(2.5, 4.5 * widthScale);
          ctx.strokeStyle = 'rgba(0,0,0,0.88)';
          ctx.strokeText(lines[idx], tx, ly);
        }
        ctx.fillStyle = item.color;
        ctx.fillText(lines[idx], tx, ly);
      }
      ctx.restore();
    }

    // Step 5: Draw sticker overlays
    for (const st of stickerItems) {
      const fontSize = Math.round(st.size * widthScale);
      ctx.font = `${fontSize}px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(st.emoji, st.x * outW, st.y * outH);
    }

    const blob = await new Promise<Blob | null>((resolve) =>
      outCanvas.toBlob(resolve, 'image/jpeg', 0.92),
    );
    if (!blob) return draft.file;
    return new File([blob], `edited_${Date.now()}.jpg`, { type: 'image/jpeg' });
  };

  const handleSubmitSend = async () => {
    if (!draft || exportingEdit) return;
    setExportingEdit(true);
    try {
      const finalFile = await renderEditedPhotoFile();
      void saveCameraRecent(finalFile, draft.mediaType, draft.durationSec);
      onSendMedia({
        file: finalFile,
        mediaType: draft.mediaType,
        caption: caption.trim(),
        viewOnce,
        durationSec: draft.durationSec,
      });
      onClose();
    } finally {
      setExportingEdit(false);
    }
  };

  const formatTimer = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  const getStageCoords = (clientX: number, clientY: number) => {
    const stage = editorStageRef.current;
    if (!stage) return { x: 0.5, y: 0.5 };
    const rect = stage.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width))),
      y: Math.max(0, Math.min(1, (clientY - rect.top) / Math.max(1, rect.height))),
    };
  };

  const handleStagePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (activeTool === 'draw') {
      e.currentTarget.setPointerCapture(e.pointerId);
      const pt = getStageCoords(e.clientX, e.clientY);
      const nextStroke: DrawStroke = { color: drawColor, width: drawWidth, points: [pt] };
      activeStrokeRef.current = nextStroke;
      setStrokes((prev) => [...prev, nextStroke]);
    }
  };

  const handleStagePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (activeTool === 'draw' && activeStrokeRef.current) {
      const pt = getStageCoords(e.clientX, e.clientY);
      activeStrokeRef.current.points.push(pt);
      setStrokes((prev) => [...prev.slice(0, -1), { ...activeStrokeRef.current! }]);
      return;
    }
    if (draggingOverlayRef.current) {
      const pt = getStageCoords(e.clientX, e.clientY);
      const drag = draggingOverlayRef.current;
      drag.moved = true;
      if (drag.kind === 'text') {
        setTextItems((prev) => prev.map((t) => (t.id === drag.id ? { ...t, x: pt.x, y: pt.y } : t)));
      } else {
        setStickerItems((prev) => prev.map((s) => (s.id === drag.id ? { ...s, x: pt.x, y: pt.y } : s)));
      }
    }
  };

  const handleStagePointerUp = () => {
    activeStrokeRef.current = null;
    draggingOverlayRef.current = null;
  };

  const openTextEditorForNew = () => {
    setEditingTextId(null);
    setNewTextValue('');
    setActiveTool('text');
  };

  const openTextEditorForItem = (item: OverlayTextItem) => {
    setEditingTextId(item.id);
    setNewTextValue(item.text);
    setNewTextColor(item.color);
    setNewTextBgStyle(item.bgStyle);
    setNewTextFontStyle(item.fontStyle);
    setNewTextAlign(item.align);
    setActiveTool('text');
  };

  const commitTextOverlay = () => {
    const clean = newTextValue.replace(/\n{3,}/g, '\n\n').trim();
    if (!clean) {
      if (editingTextId) {
        setTextItems((prev) => prev.filter((t) => t.id !== editingTextId));
      }
      setEditingTextId(null);
      setNewTextValue('');
      setActiveTool('none');
      return;
    }
    if (editingTextId) {
      setTextItems((prev) =>
        prev.map((t) =>
          t.id === editingTextId
            ? {
                ...t,
                text: clean,
                color: newTextColor,
                bgStyle: newTextBgStyle,
                fontStyle: newTextFontStyle,
                align: newTextAlign,
              }
            : t,
        ),
      );
    } else {
      setTextItems((prev) => [
        ...prev,
        {
          id: `txt_${Date.now()}`,
          text: clean,
          color: newTextColor,
          bgStyle: newTextBgStyle,
          fontStyle: newTextFontStyle,
          align: newTextAlign,
          x: 0.5,
          y: 0.48,
        },
      ]);
    }
    setEditingTextId(null);
    setNewTextValue('');
    setActiveTool('none');
  };

  // --- Preview & Photo Editor Step ---
  if (draft) {
    const activeFontMeta = TEXT_FONTS.find((f) => f.id === newTextFontStyle) || TEXT_FONTS[0];
    const displayImageUrl =
      activeTool === 'crop'
        ? rotatedPreviewUrl || draft.previewUrl
        : croppedPreviewUrl || draft.previewUrl;

    return (
      <div className="fixed inset-0 z-50 bg-black text-white flex flex-col justify-between select-none">
        {/* Top bar */}
        <div className="flex items-center justify-between gap-2 px-3 sm:px-4 pt-3 pb-2 bg-gradient-to-b from-black/85 to-transparent z-20">
          <button
            type="button"
            onClick={initialDraft ? onClose : handleRetake}
            className="min-w-[44px] min-h-[44px] px-3 rounded-full bg-black/55 hover:bg-black/75 border border-white/10 flex items-center gap-1.5 text-xs font-semibold transition-colors"
            style={{ touchAction: 'manipulation' }}
          >
            {initialDraft ? <X className="w-5 h-5" /> : <RotateCcw className="w-4 h-4" />}
            {!initialDraft && <span>Retake</span>}
          </button>

          {draft.mediaType === 'image' ? (
            <div className="flex items-center gap-1.5 bg-black/55 backdrop-blur-md border border-white/10 rounded-full p-1">
              <button
                type="button"
                onClick={() => setActiveTool((t) => (t === 'crop' ? 'none' : 'crop'))}
                title="Crop & Rotate"
                className={`min-h-[38px] px-2.5 rounded-full flex items-center gap-1 text-[11px] font-semibold transition-colors ${
                  activeTool === 'crop' ? 'bg-[#0284C7] text-white' : 'text-white/90 hover:bg-white/15'
                }`}
              >
                <Crop className="w-4 h-4" />
                <span className="hidden sm:inline">Crop</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTool((t) => (t === 'draw' ? 'none' : 'draw'))}
                title="Draw"
                className={`min-h-[38px] px-2.5 rounded-full flex items-center gap-1 text-[11px] font-semibold transition-colors ${
                  activeTool === 'draw' ? 'bg-[#0284C7] text-white' : 'text-white/90 hover:bg-white/15'
                }`}
              >
                <Pencil className="w-4 h-4" />
                <span className="hidden sm:inline">Draw</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  if (activeTool === 'text') setActiveTool('none');
                  else openTextEditorForNew();
                }}
                title="Add Text"
                className={`min-h-[38px] px-2.5 rounded-full flex items-center gap-1 text-[11px] font-semibold transition-colors ${
                  activeTool === 'text' ? 'bg-[#0284C7] text-white' : 'text-white/90 hover:bg-white/15'
                }`}
              >
                <Type className="w-4 h-4" />
                <span className="hidden sm:inline">Text</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTool((t) => (t === 'sticker' ? 'none' : 'sticker'))}
                title="Add Sticker"
                className={`min-h-[38px] px-2.5 rounded-full flex items-center gap-1 text-[11px] font-semibold transition-colors ${
                  activeTool === 'sticker' ? 'bg-[#0284C7] text-white' : 'text-white/90 hover:bg-white/15'
                }`}
              >
                <Smile className="w-4 h-4" />
                <span className="hidden sm:inline">Sticker</span>
              </button>
            </div>
          ) : (
            <div className="px-3 py-1 rounded-full bg-white/10 text-[11px] font-semibold">
              Video Preview
            </div>
          )}

          <button
            type="button"
            onClick={onClose}
            className="w-11 h-11 rounded-full bg-black/55 hover:bg-black/75 border border-white/10 flex items-center justify-center transition-colors"
            aria-label="Close preview"
            style={{ touchAction: 'manipulation' }}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Sub-bars for Crop / Draw / Sticker */}
        {draft.mediaType === 'image' && activeTool !== 'none' && activeTool !== 'text' && (
          <div className="px-3 sm:px-6 pb-2 z-20 flex justify-center">
            {activeTool === 'crop' && (
              <div className="flex flex-wrap items-center justify-center gap-1.5 bg-[#111B21]/95 border border-white/15 rounded-2xl px-3 py-2">
                {CROP_PRESETS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => applyPresetToCropBox(p.id)}
                    className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold ${
                      cropPreset === p.id ? 'bg-[#0284C7] text-white' : 'bg-white/10 text-slate-200'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setRotationDeg((r) => (r + 90) % 360)}
                  className="px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-[11px] font-semibold flex items-center gap-1"
                >
                  <RotateCw className="w-3.5 h-3.5" />
                  <span>Rotate</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCropPreset('free');
                    setCropBox({ x: 0, y: 0, w: 1, h: 1 });
                    setRotationDeg(0);
                  }}
                  className="px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-[11px] font-semibold text-slate-300"
                >
                  Reset
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTool('none')}
                  className="px-3 py-1.5 rounded-lg bg-emerald-500 text-white text-[11px] font-bold flex items-center gap-1"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>Done</span>
                </button>
              </div>
            )}

            {activeTool === 'draw' && (
              <div className="flex flex-wrap items-center justify-center gap-2 bg-[#111B21]/95 border border-white/15 rounded-2xl px-3 py-2">
                <div className="flex items-center gap-1.5">
                  {DRAW_COLORS.slice(0, 8).map((col) => (
                    <button
                      key={col}
                      type="button"
                      onClick={() => setDrawColor(col)}
                      className={`w-6 h-6 rounded-full border-2 ${
                        drawColor === col ? 'border-white scale-110' : 'border-white/30'
                      }`}
                      style={{ backgroundColor: col }}
                      aria-label={`Color ${col}`}
                    />
                  ))}
                </div>
                <div className="flex items-center gap-1 border-l border-white/15 pl-2">
                  {[3, 6, 11].map((w) => (
                    <button
                      key={w}
                      type="button"
                      onClick={() => setDrawWidth(w)}
                      className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                        drawWidth === w ? 'bg-[#0284C7] text-white' : 'bg-white/10 text-slate-300'
                      }`}
                    >
                      {w === 3 ? 'S' : w === 6 ? 'M' : 'L'}
                    </button>
                  ))}
                </div>
                {strokes.length > 0 && (
                  <div className="flex items-center gap-1 border-l border-white/15 pl-2">
                    <button
                      type="button"
                      onClick={() => setStrokes((prev) => prev.slice(0, -1))}
                      className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs"
                      title="Undo stroke"
                    >
                      <Undo2 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setStrokes([])}
                      className="p-1.5 rounded-lg bg-red-500/20 text-red-300 hover:bg-red-500/30 text-xs"
                      title="Clear drawing"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>
            )}

            {activeTool === 'sticker' && (
              <div className="flex flex-wrap items-center justify-center gap-1.5 bg-[#111B21]/95 border border-white/15 rounded-2xl px-3 py-2 max-w-md">
                {EDITOR_STICKERS.map((emoji) => (
                  <button
                    key={emoji}
                    type="button"
                    onClick={() => {
                      setStickerItems((prev) => [
                        ...prev,
                        {
                          id: `stk_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
                          emoji,
                          x: 0.5,
                          y: 0.45,
                          size: 46,
                        },
                      ]);
                      setActiveTool('none');
                    }}
                    className="w-9 h-9 rounded-xl hover:bg-white/15 text-2xl flex items-center justify-center"
                  >
                    {emoji}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Interactive Image Crop Mode OR Live Cropped Editor Stage */}
        <div
          className="flex-1 flex items-center justify-center px-3 py-2 overflow-hidden min-h-0"
          onPointerMove={(e) => {
            if (activeTool === 'crop') handleCropPointerMove(e);
            else handleStagePointerMove(e);
          }}
          onPointerUp={() => {
            if (activeTool === 'crop') handleCropPointerUp();
            else handleStagePointerUp();
          }}
          onPointerCancel={() => {
            if (activeTool === 'crop') handleCropPointerUp();
            else handleStagePointerUp();
          }}
        >
          {draft.mediaType === 'image' && activeTool === 'crop' ? (
            <div
              ref={cropStageRef}
              style={{ aspectRatio: `${rotatedDims.w / Math.max(1, rotatedDims.h)}` }}
              className="relative max-w-full max-h-[64vh] h-full bg-black select-none overflow-hidden rounded-xl"
            >
              <img
                src={displayImageUrl}
                alt="Crop workspace"
                className="w-full h-full object-contain pointer-events-none select-none"
              />
              {/* Dimmed outside mask */}
              <div
                className="absolute bg-black/60 pointer-events-none"
                style={{ left: 0, right: 0, top: 0, height: `${cropBox.y * 100}%` }}
              />
              <div
                className="absolute bg-black/60 pointer-events-none"
                style={{ left: 0, right: 0, bottom: 0, height: `${(1 - cropBox.y - cropBox.h) * 100}%` }}
              />
              <div
                className="absolute bg-black/60 pointer-events-none"
                style={{
                  left: 0,
                  width: `${cropBox.x * 100}%`,
                  top: `${cropBox.y * 100}%`,
                  height: `${cropBox.h * 100}%`,
                }}
              />
              <div
                className="absolute bg-black/60 pointer-events-none"
                style={{
                  right: 0,
                  width: `${(1 - cropBox.x - cropBox.w) * 100}%`,
                  top: `${cropBox.y * 100}%`,
                  height: `${cropBox.h * 100}%`,
                }}
              />

              {/* Draggable Interactive Crop Box with Grid & Corner Handles */}
              <div
                onPointerDown={(e) => startCropDrag('move', e)}
                style={{
                  left: `${cropBox.x * 100}%`,
                  top: `${cropBox.y * 100}%`,
                  width: `${cropBox.w * 100}%`,
                  height: `${cropBox.h * 100}%`,
                  touchAction: 'none',
                }}
                className="absolute border-2 border-white cursor-move shadow-[0_0_0_1px_rgba(0,0,0,0.5)]"
              >
                {/* 3x3 Rule-of-thirds gridlines */}
                <div className="absolute inset-0 pointer-events-none">
                  <div className="absolute left-1/3 inset-y-0 w-px bg-white/45" />
                  <div className="absolute left-2/3 inset-y-0 w-px bg-white/45" />
                  <div className="absolute top-1/3 inset-x-0 h-px bg-white/45" />
                  <div className="absolute top-2/3 inset-x-0 h-px bg-white/45" />
                </div>

                {/* 4 L-shaped WhatsApp corner handles */}
                <div
                  onPointerDown={(e) => startCropDrag('nw', e)}
                  style={{ touchAction: 'none' }}
                  className="absolute -top-2 -left-2 w-8 h-8 cursor-nwse-resize flex items-start justify-start p-1"
                >
                  <span className="w-4 h-4 border-t-[3.5px] border-l-[3.5px] border-white block" />
                </div>
                <div
                  onPointerDown={(e) => startCropDrag('ne', e)}
                  style={{ touchAction: 'none' }}
                  className="absolute -top-2 -right-2 w-8 h-8 cursor-nesw-resize flex items-start justify-end p-1"
                >
                  <span className="w-4 h-4 border-t-[3.5px] border-r-[3.5px] border-white block" />
                </div>
                <div
                  onPointerDown={(e) => startCropDrag('sw', e)}
                  style={{ touchAction: 'none' }}
                  className="absolute -bottom-2 -left-2 w-8 h-8 cursor-nesw-resize flex items-end justify-start p-1"
                >
                  <span className="w-4 h-4 border-b-[3.5px] border-l-[3.5px] border-white block" />
                </div>
                <div
                  onPointerDown={(e) => startCropDrag('se', e)}
                  style={{ touchAction: 'none' }}
                  className="absolute -bottom-2 -right-2 w-8 h-8 cursor-nwse-resize flex items-end justify-end p-1"
                >
                  <span className="w-4 h-4 border-b-[3.5px] border-r-[3.5px] border-white block" />
                </div>

                {/* Side edge drag bars */}
                <div
                  onPointerDown={(e) => startCropDrag('n', e)}
                  style={{ touchAction: 'none' }}
                  className="absolute -top-1.5 left-1/4 right-1/4 h-3 cursor-ns-resize flex items-center justify-center"
                >
                  <span className="w-8 h-1 rounded-full bg-white" />
                </div>
                <div
                  onPointerDown={(e) => startCropDrag('s', e)}
                  style={{ touchAction: 'none' }}
                  className="absolute -bottom-1.5 left-1/4 right-1/4 h-3 cursor-ns-resize flex items-center justify-center"
                >
                  <span className="w-8 h-1 rounded-full bg-white" />
                </div>
                <div
                  onPointerDown={(e) => startCropDrag('w', e)}
                  style={{ touchAction: 'none' }}
                  className="absolute -left-1.5 top-1/4 bottom-1/4 w-3 cursor-ew-resize flex items-center justify-center"
                >
                  <span className="h-8 w-1 rounded-full bg-white" />
                </div>
                <div
                  onPointerDown={(e) => startCropDrag('e', e)}
                  style={{ touchAction: 'none' }}
                  className="absolute -right-1.5 top-1/4 bottom-1/4 w-3 cursor-ew-resize flex items-center justify-center"
                >
                  <span className="h-8 w-1 rounded-full bg-white" />
                </div>
              </div>
            </div>
          ) : draft.mediaType === 'image' ? (
            <div
              ref={editorStageRef}
              onPointerDown={handleStagePointerDown}
              style={{
                aspectRatio: `${croppedStageRatio}`,
                touchAction: activeTool === 'draw' ? 'none' : 'auto',
              }}
              className="relative max-w-full max-h-[64vh] h-full rounded-2xl overflow-hidden shadow-2xl bg-black flex items-center justify-center"
            >
              <img
                src={displayImageUrl}
                alt="Capture preview"
                className="w-full h-full object-cover pointer-events-none select-none"
              />

              {/* Freehand Drawing Overlay */}
              <canvas
                ref={drawCanvasRef}
                className={`absolute inset-0 w-full h-full ${
                  activeTool === 'draw' ? 'cursor-crosshair' : 'pointer-events-none'
                }`}
              />

              {/* Draggable & Tappable WhatsApp Text Overlays */}
              {textItems.map((item) => {
                const fMeta = TEXT_FONTS.find((f) => f.id === item.fontStyle) || TEXT_FONTS[0];
                const isLightInk =
                  item.color.toUpperCase() === '#FFFFFF' || item.color.toUpperCase() === '#FACC15';
                const bgClass =
                  item.bgStyle === 'solid'
                    ? isLightInk
                      ? 'bg-[#0F172A]/95 shadow-lg'
                      : 'bg-white/95 shadow-lg'
                    : item.bgStyle === 'translucent'
                      ? isLightInk
                        ? 'bg-[#0F172A]/65 backdrop-blur-sm shadow'
                        : 'bg-white/65 backdrop-blur-sm shadow'
                      : '';
                return (
                  <div
                    key={item.id}
                    onPointerDown={(e) => {
                      if (activeTool === 'draw') return;
                      e.stopPropagation();
                      draggingOverlayRef.current = { kind: 'text', id: item.id, moved: false };
                    }}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (draggingOverlayRef.current?.moved) return;
                      if (activeTool === 'none') openTextEditorForItem(item);
                    }}
                    style={{
                      left: `${item.x * 100}%`,
                      top: `${item.y * 100}%`,
                      color: item.color,
                      fontFamily: fMeta.cssFont,
                      textAlign: item.align,
                      textShadow:
                        item.fontStyle === 'neon'
                          ? `0 0 10px ${item.color}, 0 0 22px ${item.color}`
                          : item.bgStyle === 'outline'
                            ? '-1px -1px 0 #000, 1px -1px 0 #000, -1px 1px 0 #000, 1px 1px 0 #000'
                            : item.bgStyle === 'none'
                              ? '0 2px 6px rgba(0,0,0,0.85)'
                              : undefined,
                    }}
                    className={`absolute -translate-x-1/2 -translate-y-1/2 cursor-grab active:cursor-grabbing px-3.5 py-1.5 rounded-xl font-bold text-xl leading-tight whitespace-pre-wrap max-w-[85%] ${bgClass}`}
                  >
                    {item.text}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setTextItems((prev) => prev.filter((t) => t.id !== item.id));
                      }}
                      className="ml-2 inline-flex items-center justify-center w-4 h-4 rounded-full bg-red-600 text-white text-[10px] align-middle"
                      aria-label="Remove text"
                    >
                      ×
                    </button>
                  </div>
                );
              })}

              {/* Draggable Sticker Overlays */}
              {stickerItems.map((st) => (
                <div
                  key={st.id}
                  onPointerDown={(e) => {
                    if (activeTool === 'draw') return;
                    e.stopPropagation();
                    draggingOverlayRef.current = { kind: 'sticker', id: st.id, moved: false };
                  }}
                  style={{
                    left: `${st.x * 100}%`,
                    top: `${st.y * 100}%`,
                    fontSize: `${st.size}px`,
                  }}
                  className="absolute -translate-x-1/2 -translate-y-1/2 cursor-grab active:cursor-grabbing leading-none select-none"
                >
                  <span>{st.emoji}</span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setStickerItems((prev) => prev.filter((s) => s.id !== st.id));
                    }}
                    className="absolute -top-1 -right-1 w-5 h-5 rounded-full bg-red-600 text-white text-[11px] flex items-center justify-center shadow"
                    aria-label="Remove sticker"
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <video
              src={draft.previewUrl}
              controls
              autoPlay
              playsInline
              loop
              className="max-w-full max-h-[66vh] rounded-2xl bg-black shadow-2xl"
            />
          )}
        </div>

        {/* Full-Screen WhatsApp Text Editor Overlay */}
        {draft.mediaType === 'image' && activeTool === 'text' && (
          <div className="fixed inset-0 z-40 bg-black/70 backdrop-blur-sm flex flex-col justify-between p-4">
            <div className="flex items-center justify-between gap-2 pt-safe">
              <button
                type="button"
                onClick={commitTextOverlay}
                className="min-h-[42px] px-4 rounded-full bg-white text-black text-xs font-bold flex items-center gap-1.5 shadow-lg"
              >
                <Check className="w-4 h-4" />
                <span>Done</span>
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const idx = TEXT_FONTS.findIndex((f) => f.id === newTextFontStyle);
                    setNewTextFontStyle(TEXT_FONTS[(idx + 1) % TEXT_FONTS.length].id);
                  }}
                  style={{ fontFamily: activeFontMeta.cssFont }}
                  className="min-h-[40px] px-3.5 rounded-full bg-white/15 hover:bg-white/25 border border-white/20 text-xs font-bold text-white"
                >
                  {activeFontMeta.label}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    const order: TextBgStyle[] = ['solid', 'translucent', 'outline', 'none'];
                    setNewTextBgStyle(order[(order.indexOf(newTextBgStyle) + 1) % order.length]);
                  }}
                  title="Text backdrop style"
                  className="w-10 h-10 rounded-full bg-white/15 hover:bg-white/25 border border-white/20 flex items-center justify-center text-xs font-extrabold"
                >
                  <span className="px-1.5 py-0.5 rounded bg-white text-black leading-none">A</span>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    setNewTextAlign((a) => (a === 'center' ? 'left' : a === 'left' ? 'right' : 'center'))
                  }
                  title="Text alignment"
                  className="w-10 h-10 rounded-full bg-white/15 hover:bg-white/25 border border-white/20 flex items-center justify-center"
                >
                  {newTextAlign === 'left' ? (
                    <AlignLeft className="w-4 h-4" />
                  ) : newTextAlign === 'right' ? (
                    <AlignRight className="w-4 h-4" />
                  ) : (
                    <AlignCenter className="w-4 h-4" />
                  )}
                </button>
              </div>
            </div>

            <div className="flex-1 flex items-center justify-center relative px-4">
              <textarea
                autoFocus
                rows={3}
                value={newTextValue}
                onChange={(e) => setNewTextValue(e.target.value)}
                placeholder="Type something..."
                style={{
                  color: newTextColor,
                  fontFamily: activeFontMeta.cssFont,
                  textAlign: newTextAlign,
                  textShadow:
                    newTextFontStyle === 'neon'
                      ? `0 0 12px ${newTextColor}, 0 0 24px ${newTextColor}`
                      : undefined,
                }}
                className={`w-full max-w-md resize-none bg-transparent text-2xl sm:text-3xl font-bold focus:outline-none px-4 py-3 rounded-2xl placeholder:text-white/40 ${
                  newTextBgStyle === 'solid'
                    ? newTextColor === '#FFFFFF' || newTextColor === '#FACC15'
                      ? 'bg-[#0F172A]/90'
                      : 'bg-white/90'
                    : newTextBgStyle === 'translucent'
                      ? 'bg-black/55'
                      : ''
                }`}
              />
            </div>

            {/* Color Swatch Strip */}
            <div className="flex items-center justify-center gap-2 pb-safe pb-3 overflow-x-auto">
              {DRAW_COLORS.map((col) => (
                <button
                  key={col}
                  type="button"
                  onClick={() => setNewTextColor(col)}
                  aria-label={`Text color ${col}`}
                  className={`w-8 h-8 rounded-full border-2 shrink-0 transition-transform ${
                    newTextColor === col ? 'border-white scale-115 shadow-lg' : 'border-white/40'
                  }`}
                  style={{ backgroundColor: col }}
                />
              ))}
            </div>
          </div>
        )}

        {/* Bottom Caption + ① View Once Toggle + Send */}
        <div className="px-3 sm:px-6 pb-5 pt-2 bg-gradient-to-t from-black/95 via-black/80 to-transparent space-y-2.5 z-20">
          {viewOnce && (
            <div className="flex justify-center">
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#0284C7]/25 border border-[#38BDF8]/50 text-[#7DD3FC] text-[11px] font-semibold">
                <Check className="w-3.5 h-3.5" />
                <span>Set to View Once · Downloads &amp; screenshots blocked</span>
              </div>
            </div>
          )}

          <div className="flex items-center gap-2">
            <div className="flex-1 flex items-center bg-[#1F2C34] border border-white/15 rounded-full pl-4 pr-1.5 py-1.5 min-h-[48px]">
              <input
                type="text"
                value={caption}
                onChange={(e) => setCaption(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void handleSubmitSend();
                  }
                }}
                placeholder="Add a caption..."
                className="flex-1 bg-transparent text-sm text-white placeholder:text-slate-400 focus:outline-none min-w-0"
              />
              <button
                type="button"
                onClick={() => setViewOnce((v) => !v)}
                aria-label="Toggle view once"
                title={viewOnce ? 'View once enabled (tap to disable)' : 'Set as view once'}
                style={{ touchAction: 'manipulation' }}
                className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 transition-all border ${
                  viewOnce
                    ? 'bg-[#22C55E] border-[#4ADE80] text-white shadow-md shadow-[#22C55E]/30 scale-105'
                    : 'bg-transparent border-dashed border-slate-400 text-slate-300 hover:border-white hover:text-white'
                }`}
              >
                <span className="text-xs font-extrabold leading-none">1</span>
              </button>
            </div>

            <button
              type="button"
              disabled={exportingEdit}
              onClick={() => void handleSubmitSend()}
              style={{ touchAction: 'manipulation' }}
              className="w-12 h-12 rounded-full bg-[#0284C7] hover:bg-[#0369A1] text-white flex items-center justify-center shadow-lg transition-transform active:scale-95 shrink-0 disabled:opacity-60"
              aria-label="Send media"
            >
              {exportingEdit ? <Loader2 className="w-5 h-5 animate-spin" /> : <Send className="w-5 h-5 translate-x-0.5" />}
            </button>
          </div>

          <div className="flex items-center justify-between px-1">
            <span className="inline-flex items-center px-3 py-1 rounded-full bg-white/10 text-xs font-semibold text-slate-200 max-w-[70%] truncate">
              {recipientLabel}
            </span>
            <span className="text-[11px] text-slate-400 font-medium">
              {hasPhotoEdits ? 'Edited · ' : ''}
              {viewOnce ? 'View once: ON' : 'Standard send'}
            </span>
          </div>
        </div>
      </div>
    );
  }

  // --- Exact WhatsApp Live Camera View (IMG_7090_660d0652.png) ---
  return (
    <div className="fixed inset-0 z-50 bg-black text-white flex flex-col justify-between select-none">
      {/* Hidden inputs for Gallery, Multi Device Library, and System fallback */}
      <input
        ref={galleryInputRef}
        type="file"
        accept="image/*,video/*"
        className="hidden"
        onChange={handleFileChosen}
      />
      <input
        ref={multiRecentsInputRef}
        type="file"
        multiple
        accept="image/*,video/*"
        className="hidden"
        onChange={(e) => void handleMultiFilesInput(e)}
      />
      <input
        ref={nativeFallbackRef}
        type="file"
        accept={mode === 'photo' ? 'image/*' : 'video/*'}
        capture={facingMode === 'user' ? 'user' : 'environment'}
        className="hidden"
        onChange={handleFileChosen}
      />

      {/* Full-Bleed Live Camera Preview Stage */}
      <div className="relative flex-1 bg-[#080B0F] overflow-hidden">
        {flashOn && facingMode === 'user' && !torchSupported && (
          <div className="absolute inset-0 bg-white/20 pointer-events-none z-10" />
        )}

        <video
          ref={videoRef}
          autoPlay
          muted
          playsInline
          style={{
            filter: combinedFilter || undefined,
            transform: facingMode === 'user' ? 'scaleX(-1)' : undefined,
          }}
          className="w-full h-full object-cover"
        />

        {mode === 'video-note' && cameraReady && (
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none z-10">
            <div className="w-[280px] h-[280px] rounded-full border-[3px] border-white/65 shadow-[0_0_0_9999px_rgba(0,0,0,0.45)]" />
          </div>
        )}

        {!cameraReady && !cameraError && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-xs text-slate-400">
            <Camera className="w-8 h-8 opacity-60 animate-spin" />
            <span>Starting camera...</span>
          </div>
        )}

        {cameraError && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center bg-black/85 z-10">
            <Camera className="w-10 h-10 text-slate-400" />
            <p className="text-sm text-slate-200 max-w-xs">{cameraError}</p>
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => galleryInputRef.current?.click()}
                className="px-4 py-2.5 rounded-xl bg-white text-black text-xs font-bold"
              >
                Open Gallery
              </button>
              <button
                type="button"
                onClick={() => nativeFallbackRef.current?.click()}
                className="px-4 py-2.5 rounded-xl bg-[#0284C7] text-white text-xs font-bold"
              >
                System Camera
              </button>
            </div>
          </div>
        )}

        {/* Top Bar Overlay: X (top-left) | Optional REC badge (center) | Flash (top-right) */}
        <div className="absolute top-0 inset-x-0 flex items-center justify-between px-4 pt-safe pt-3 z-20">
          <button
            type="button"
            onClick={onClose}
            style={{ touchAction: 'manipulation' }}
            className="w-11 h-11 rounded-full bg-black/45 hover:bg-black/65 backdrop-blur-md flex items-center justify-center transition-colors"
            aria-label="Close camera"
          >
            <X className="w-6 h-6 text-white" />
          </button>

          {recording ? (
            <div className="px-3.5 py-1 rounded-full bg-red-600/90 text-white text-xs font-mono font-bold flex items-center gap-2 shadow-lg">
              <span>REC</span>
              <span>{formatTimer(recordSec)}</span>
            </div>
          ) : activeEffect.id !== 'none' && cameraReady ? (
            <div className="px-3 py-1 rounded-full bg-black/55 backdrop-blur-sm text-[11px] font-semibold text-amber-300">
              {activeEffect.label}
            </div>
          ) : (
            <span />
          )}

          <button
            type="button"
            onClick={() => void toggleFlash()}
            title="Flash"
            style={{ touchAction: 'manipulation' }}
            className={`w-11 h-11 rounded-full backdrop-blur-md flex items-center justify-center transition-colors ${
              flashOn ? 'bg-amber-400 text-black' : 'bg-black/45 hover:bg-black/65 text-white'
            }`}
          >
            {flashOn ? <Zap className="w-5 h-5" /> : <ZapOff className="w-5 h-5" />}
          </button>
        </div>

        {/* Bottom Viewfinder Overlay: Grabber Pill + Sharp-Square Recent Strip + Controls Row */}
        <div className="absolute bottom-0 inset-x-0 z-20 bg-gradient-to-t from-black/85 via-black/40 to-transparent pt-6 pb-3">
          {/* Centered White Pill Grabber */}
          <div className="w-8 h-1 rounded-full bg-white/85 mx-auto mb-2.5" />

          {/* Edge-to-Edge Sharp-Square Device Recent Media Strip */}
          <div className="flex items-center gap-[3px] overflow-x-auto no-scrollbar w-full">
            {recentItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelectRecent(item)}
                className="relative w-[76px] h-[76px] rounded-none overflow-hidden shrink-0 bg-slate-900 active:opacity-80"
                title={item.name}
              >
                {item.mediaType === 'video' ? (
                  <video src={item.previewUrl} muted playsInline className="w-full h-full object-cover" />
                ) : (
                  <img src={item.previewUrl} alt={item.name} className="w-full h-full object-cover" />
                )}
                {item.mediaType === 'video' && (
                  <span className="absolute bottom-1 left-1.5 text-[11px] font-semibold font-mono text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)]">
                    {formatShortVideoDuration(item.durationSec || 15)}
                  </span>
                )}
              </button>
            ))}

            <button
              type="button"
              onClick={() => void handleMultiDevicePick()}
              style={{ touchAction: 'manipulation' }}
              className="w-[76px] h-[76px] rounded-none bg-black/55 hover:bg-black/70 border border-white/15 flex flex-col items-center justify-center gap-1 shrink-0 text-[10px] font-semibold text-white/90"
              title="Add photos & videos from device"
            >
              <Plus className="w-5 h-5 text-white" />
              <span>Device</span>
            </button>
          </div>

          {/* Shutter Row matching IMG_7090_660d0652.png */}
          <div className="flex items-center justify-between px-5 pt-4">
            <div className="flex items-center gap-3.5 w-[108px]">
              <button
                type="button"
                onClick={() => galleryInputRef.current?.click()}
                style={{ touchAction: 'manipulation' }}
                className="w-11 h-11 rounded-full bg-black/55 hover:bg-black/75 backdrop-blur-md flex items-center justify-center transition-colors"
                aria-label="Open gallery"
                title="Gallery"
              >
                <ImageIcon className="w-5 h-5 text-white" />
              </button>
              <button
                type="button"
                onClick={() => setEffectIndex((i) => (i + 1) % EFFECTS.length)}
                style={{ touchAction: 'manipulation' }}
                className={`w-10 h-10 rounded-full backdrop-blur-md flex items-center justify-center transition-colors ${
                  effectIndex !== 0 ? 'bg-amber-400 text-black' : 'bg-black/55 hover:bg-black/75 text-white'
                }`}
                aria-label="Cycle camera effects"
                title={`Effects (${activeEffect.label})`}
              >
                <Sparkles className="w-4.5 h-4.5" />
              </button>
            </div>

            {/* White Double-Ring Shutter Button */}
            <button
              type="button"
              onClick={handleShutterPress}
              disabled={!cameraReady && !cameraError}
              style={{ touchAction: 'manipulation' }}
              aria-label={mode === 'photo' ? 'Take photo' : recording ? 'Stop recording' : 'Start recording'}
              className="w-[74px] h-[74px] rounded-full border-[3.5px] border-white p-[4px] flex items-center justify-center transition-transform active:scale-95 disabled:opacity-50"
            >
              <span
                className={`transition-all ${
                  recording
                    ? 'w-7 h-7 rounded-md bg-red-500'
                    : mode === 'photo'
                      ? 'w-full h-full rounded-full bg-white'
                      : 'w-full h-full rounded-full bg-red-500'
                }`}
              />
            </button>

            {/* Right Circular Flip Camera Button */}
            <div className="flex items-center justify-end w-[108px]">
              <button
                type="button"
                onClick={() => setFacingMode((f) => (f === 'environment' ? 'user' : 'environment'))}
                style={{ touchAction: 'manipulation' }}
                className="w-11 h-11 rounded-full bg-black/55 hover:bg-black/75 backdrop-blur-md flex items-center justify-center transition-colors"
                aria-label="Switch camera"
                title={facingMode === 'environment' ? 'Switch to Front Camera' : 'Switch to Back Camera'}
              >
                <RefreshCw className="w-5 h-5 text-white" />
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Mode Strip on Pure Black Background */}
      <div className="bg-black pb-safe pt-3 pb-4 shrink-0">
        <div className="flex items-center justify-center gap-7">
          {(
            [
              { id: 'video', label: 'VIDEO' },
              { id: 'photo', label: 'PHOTO' },
              { id: 'video-note', label: 'VIDEO NOTE' },
            ] as const
          ).map((tab) => {
            const active = mode === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                disabled={recording}
                onClick={() => setMode(tab.id)}
                style={{ touchAction: 'manipulation' }}
                className={`px-2 py-1 text-[12px] font-bold tracking-wider transition-colors ${
                  active ? 'text-[#F59E0B]' : 'text-white/90 hover:text-white'
                } disabled:opacity-50`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
