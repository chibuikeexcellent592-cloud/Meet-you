import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Check,
  Crop,
  Image as ImageIcon,
  Loader2,
  Moon,
  Pencil,
  Plus,
  RotateCcw,
  RotateCw,
  Send,
  Smile,
  Sparkles,
  SwitchCamera,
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
  { id: 'bw', label: 'Mono', css: 'grayscale(1) contrast(1.15)' },
] as const;

type EditorTool = 'none' | 'crop' | 'draw' | 'text' | 'sticker';
type CropPreset = 'orig' | '1:1' | '4:3' | '16:9' | '3:4';

interface DrawStroke {
  color: string;
  width: number;
  points: Array<{ x: number; y: number }>; // normalized 0..1 relative to canvas stage
}

interface OverlayTextItem {
  id: string;
  text: string;
  color: string;
  bgStyle: 'pill' | 'outline';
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
  blob: Blob;
  createdAt: number;
}

interface DisplayRecentItem extends StoredRecentItem {
  previewUrl: string;
}

const DRAW_COLORS = ['#FFFFFF', '#0F172A', '#EF4444', '#38BDF8', '#22C55E', '#FACC15', '#F97316', '#A855F7'];
const EDITOR_STICKERS = ['❤️', '🔥', '😂', '👍', '😍', '🎉', '✨', '💯', '🙌', '🥳', '😎', '💙'];
const CROP_PRESETS: Array<{ id: CropPreset; label: string; ratio: number | null }> = [
  { id: 'orig', label: 'Original', ratio: null },
  { id: '1:1', label: '1:1', ratio: 1 },
  { id: '4:3', label: '4:3', ratio: 4 / 3 },
  { id: '16:9', label: '16:9', ratio: 16 / 9 },
  { id: '3:4', label: '3:4', ratio: 3 / 4 },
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
        resolve(items.slice(0, 16));
      };
      getAll.onerror = () => resolve([]);
    });
  } catch {
    return [];
  }
}

async function saveCameraRecent(file: File, mediaType: 'image' | 'video'): Promise<void> {
  try {
    // Only cache reasonable sizes (< 12MB) so mobile storage stays fast
    if (file.size > 12 * 1024 * 1024) return;
    const db = await openRecentsDb();
    const item: StoredRecentItem = {
      id: `rec_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      name: file.name,
      mediaType,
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
        for (const extra of all.slice(16)) {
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
  const [lowLightBoost, setLowLightBoost] = useState(false);
  const [flashOn, setFlashOn] = useState(false);
  const [torchSupported, setTorchSupported] = useState(false);
  const [effectIndex, setEffectIndex] = useState(0);
  const [recording, setRecording] = useState(false);
  const [recordSec, setRecordSec] = useState(0);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [cameraReady, setCameraReady] = useState(false);

  // Recent device photos strip (stored locally + user-picked multi photos)
  const [recentItems, setRecentItems] = useState<DisplayRecentItem[]>([]);

  // Preview state after capture or gallery pick
  const [draft, setDraft] = useState<{
    file: File;
    previewUrl: string;
    mediaType: 'image' | 'video';
    durationSec?: number;
  } | null>(initialDraft);
  const [caption, setCaption] = useState('');
  const [viewOnce, setViewOnce] = useState(false);
  const [exportingEdit, setExportingEdit] = useState(false);

  // Rich Photo Editor state
  const [activeTool, setActiveTool] = useState<EditorTool>('none');
  const [cropPreset, setCropPreset] = useState<CropPreset>('orig');
  const [rotationDeg, setRotationDeg] = useState(0);
  const [strokes, setStrokes] = useState<DrawStroke[]>([]);
  const [drawColor, setDrawColor] = useState('#38BDF8');
  const [drawWidth, setDrawWidth] = useState(5);
  const [textItems, setTextItems] = useState<OverlayTextItem[]>([]);
  const [newTextValue, setNewTextValue] = useState('');
  const [newTextColor, setNewTextColor] = useState('#FFFFFF');
  const [newTextBgStyle, setNewTextBgStyle] = useState<'pill' | 'outline'>('pill');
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
  const drawCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const activeStrokeRef = useRef<DrawStroke | null>(null);
  const draggingOverlayRef = useRef<{ kind: 'text' | 'sticker'; id: string } | null>(null);

  const resetEditorState = () => {
    setActiveTool('none');
    setCropPreset('orig');
    setRotationDeg(0);
    setStrokes([]);
    setTextItems([]);
    setNewTextValue('');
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
          stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: facingMode } }, audio: false });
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
  }, [strokes, cropPreset, rotationDeg, imgNaturalSize, draft?.previewUrl]);

  const activeCropRatio = useMemo(() => {
    const found = CROP_PRESETS.find((p) => p.id === cropPreset);
    if (found?.ratio) return found.ratio;
    const rotated = rotationDeg % 180 !== 0;
    const w = rotated ? imgNaturalSize.h : imgNaturalSize.w;
    const h = rotated ? imgNaturalSize.w : imgNaturalSize.h;
    return w > 0 && h > 0 ? w / h : 1;
  }, [cropPreset, rotationDeg, imgNaturalSize]);

  if (!open) return null;

  const activeEffect = EFFECTS[effectIndex] || EFFECTS[0];
  const combinedFilter = [
    activeEffect.css,
    lowLightBoost ? 'brightness(1.38) contrast(1.08)' : '',
  ]
    .filter(Boolean)
    .join(' ');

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
        void saveCameraRecent(file, 'video');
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
        for (const f of files.slice(0, 12)) {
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
    for (const f of files.slice(0, 12)) {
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
    setDraft({ file, previewUrl, mediaType: item.mediaType });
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

  const hasPhotoEdits =
    cropPreset !== 'orig' ||
    rotationDeg % 360 !== 0 ||
    strokes.length > 0 ||
    textItems.length > 0 ||
    stickerItems.length > 0;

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

    // Step 2: Center-crop according to cropPreset
    const foundPreset = CROP_PRESETS.find((p) => p.id === cropPreset);
    let srcX = 0;
    let srcY = 0;
    let srcW = rotW;
    let srcH = rotH;
    if (foundPreset?.ratio) {
      const targetRatio = foundPreset.ratio;
      const currentRatio = rotW / rotH;
      if (currentRatio > targetRatio) {
        srcW = Math.round(rotH * targetRatio);
        srcX = Math.round((rotW - srcW) / 2);
      } else {
        srcH = Math.round(rotW / targetRatio);
        srcY = Math.round((rotH - srcH) / 2);
      }
    }

    // Scale output reasonably (max 1600px)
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

    // Step 4: Draw text overlays
    for (const item of textItems) {
      const fontSize = Math.round(22 * widthScale);
      ctx.font = `700 ${fontSize}px system-ui, -apple-system, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const tx = item.x * outW;
      const ty = item.y * outH;
      const metrics = ctx.measureText(item.text);
      const padX = Math.round(12 * widthScale);
      const padY = Math.round(8 * widthScale);
      const boxW = metrics.width + padX * 2;
      const boxH = fontSize + padY * 2;
      if (item.bgStyle === 'pill') {
        ctx.fillStyle = item.color === '#0F172A' ? 'rgba(255,255,255,0.9)' : 'rgba(15,23,42,0.78)';
        ctx.beginPath();
        const r = Math.min(boxH / 2, 14 * widthScale);
        ctx.roundRect(tx - boxW / 2, ty - boxH / 2, boxW, boxH, r);
        ctx.fill();
      } else {
        ctx.lineWidth = Math.max(2, 4 * widthScale);
        ctx.strokeStyle = 'rgba(0,0,0,0.8)';
        ctx.strokeText(item.text, tx, ty);
      }
      ctx.fillStyle = item.color;
      ctx.fillText(item.text, tx, ty);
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
      void saveCameraRecent(finalFile, draft.mediaType);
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

  const handleAddTextOverlay = () => {
    const clean = newTextValue.trim();
    if (!clean) return;
    setTextItems((prev) => [
      ...prev,
      {
        id: `txt_${Date.now()}`,
        text: clean,
        color: newTextColor,
        bgStyle: newTextBgStyle,
        x: 0.5,
        y: 0.5,
      },
    ]);
    setNewTextValue('');
    setActiveTool('none');
  };

  // --- Preview & Photo Editor Step ---
  if (draft) {
    return (
      <div className="fixed inset-0 z-50 bg-black text-white flex flex-col justify-between select-none">
        {/* Top bar */}
        <div className="flex items-center justify-between gap-2 px-3 sm:px-4 pt-3 pb-2 bg-gradient-to-b from-black/85 to-transparent z-20">
          <button
            type="button"
            onClick={initialDraft ? onClose : handleRetake}
            className="min-w-[44px] min-h-[44px] px-3 rounded-full bg-white/10 hover:bg-white/20 flex items-center gap-1.5 text-xs font-semibold transition-colors"
            style={{ touchAction: 'manipulation' }}
          >
            {initialDraft ? <X className="w-5 h-5" /> : <RotateCcw className="w-4 h-4" />}
            {!initialDraft && <span>Retake</span>}
          </button>

          {draft.mediaType === 'image' ? (
            <div className="flex items-center gap-1.5 bg-white/10 backdrop-blur-md rounded-full p-1">
              <button
                type="button"
                onClick={() => setActiveTool((t) => (t === 'crop' ? 'none' : 'crop'))}
                title="Crop & Rotate"
                className={`min-h-[36px] px-2.5 rounded-full flex items-center gap-1 text-[11px] font-semibold transition-colors ${
                  activeTool === 'crop' ? 'bg-[#0284C7] text-white' : 'text-white/90 hover:bg-white/15'
                }`}
              >
                <Crop className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Crop</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTool((t) => (t === 'draw' ? 'none' : 'draw'))}
                title="Draw"
                className={`min-h-[36px] px-2.5 rounded-full flex items-center gap-1 text-[11px] font-semibold transition-colors ${
                  activeTool === 'draw' ? 'bg-[#0284C7] text-white' : 'text-white/90 hover:bg-white/15'
                }`}
              >
                <Pencil className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Draw</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTool((t) => (t === 'text' ? 'none' : 'text'))}
                title="Add Text"
                className={`min-h-[36px] px-2.5 rounded-full flex items-center gap-1 text-[11px] font-semibold transition-colors ${
                  activeTool === 'text' ? 'bg-[#0284C7] text-white' : 'text-white/90 hover:bg-white/15'
                }`}
              >
                <Type className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Text</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTool((t) => (t === 'sticker' ? 'none' : 'sticker'))}
                title="Add Sticker"
                className={`min-h-[36px] px-2.5 rounded-full flex items-center gap-1 text-[11px] font-semibold transition-colors ${
                  activeTool === 'sticker' ? 'bg-[#0284C7] text-white' : 'text-white/90 hover:bg-white/15'
                }`}
              >
                <Smile className="w-3.5 h-3.5" />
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
            className="w-11 h-11 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center transition-colors"
            aria-label="Close preview"
            style={{ touchAction: 'manipulation' }}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Interactive Tool Controls Sub-bar */}
        {draft.mediaType === 'image' && activeTool !== 'none' && (
          <div className="px-3 sm:px-6 pb-2 z-20 flex justify-center">
            {activeTool === 'crop' && (
              <div className="flex flex-wrap items-center justify-center gap-1.5 bg-[#111B21]/95 border border-white/15 rounded-2xl px-3 py-2">
                {CROP_PRESETS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setCropPreset(p.id)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold ${
                      cropPreset === p.id ? 'bg-[#0284C7] text-white' : 'bg-white/10 text-slate-200'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setRotationDeg((r) => (r + 90) % 360)}
                  className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-[11px] font-semibold flex items-center gap-1"
                >
                  <RotateCw className="w-3.5 h-3.5" />
                  <span>Rotate 90°</span>
                </button>
              </div>
            )}

            {activeTool === 'draw' && (
              <div className="flex flex-wrap items-center justify-center gap-2 bg-[#111B21]/95 border border-white/15 rounded-2xl px-3 py-2">
                <div className="flex items-center gap-1.5">
                  {DRAW_COLORS.map((col) => (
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

            {activeTool === 'text' && (
              <div className="w-full max-w-md bg-[#111B21]/95 border border-white/15 rounded-2xl p-2.5 space-y-2">
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={newTextValue}
                    onChange={(e) => setNewTextValue(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddTextOverlay();
                      }
                    }}
                    placeholder="Type text to place on photo..."
                    className="flex-1 px-3 py-1.5 rounded-xl bg-black/50 border border-white/15 text-xs text-white focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleAddTextOverlay}
                    className="px-3 py-1.5 rounded-xl bg-[#0284C7] text-white text-xs font-bold"
                  >
                    Place
                  </button>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    {DRAW_COLORS.slice(0, 6).map((col) => (
                      <button
                        key={col}
                        type="button"
                        onClick={() => setNewTextColor(col)}
                        className={`w-5 h-5 rounded-full border-2 ${
                          newTextColor === col ? 'border-white scale-110' : 'border-white/30'
                        }`}
                        style={{ backgroundColor: col }}
                      />
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => setNewTextBgStyle((s) => (s === 'pill' ? 'outline' : 'pill'))}
                    className="px-2.5 py-1 rounded-lg bg-white/10 text-[10.5px] font-semibold"
                  >
                    Style: {newTextBgStyle === 'pill' ? 'Backdrop' : 'Outline'}
                  </button>
                </div>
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

        {/* Media Display & Interactive Editor Stage */}
        <div
          className="flex-1 flex items-center justify-center px-3 py-2 overflow-hidden min-h-0"
          onPointerMove={handleStagePointerMove}
          onPointerUp={handleStagePointerUp}
          onPointerCancel={handleStagePointerUp}
        >
          {draft.mediaType === 'image' ? (
            <div
              ref={editorStageRef}
              onPointerDown={handleStagePointerDown}
              style={{
                aspectRatio: `${activeCropRatio}`,
                touchAction: activeTool === 'draw' ? 'none' : 'auto',
              }}
              className="relative max-w-full max-h-[64vh] h-full rounded-2xl overflow-hidden shadow-2xl bg-black flex items-center justify-center"
            >
              <img
                src={draft.previewUrl}
                alt="Capture preview"
                onLoad={(e) => {
                  const el = e.currentTarget;
                  if (el.naturalWidth && el.naturalHeight) {
                    setImgNaturalSize({ w: el.naturalWidth, h: el.naturalHeight });
                  }
                }}
                style={{
                  transform: rotationDeg ? `rotate(${rotationDeg}deg)` : undefined,
                }}
                className="w-full h-full object-cover pointer-events-none select-none"
              />

              {/* Freehand Drawing Overlay */}
              <canvas
                ref={drawCanvasRef}
                className={`absolute inset-0 w-full h-full ${
                  activeTool === 'draw' ? 'cursor-crosshair' : 'pointer-events-none'
                }`}
              />

              {/* Draggable Text Overlays */}
              {textItems.map((item) => (
                <div
                  key={item.id}
                  onPointerDown={(e) => {
                    if (activeTool === 'draw') return;
                    e.stopPropagation();
                    draggingOverlayRef.current = { kind: 'text', id: item.id };
                  }}
                  style={{
                    left: `${item.x * 100}%`,
                    top: `${item.y * 100}%`,
                    color: item.color,
                  }}
                  className={`absolute -translate-x-1/2 -translate-y-1/2 cursor-grab active:cursor-grabbing px-3 py-1 rounded-xl font-bold text-lg whitespace-nowrap group ${
                    item.bgStyle === 'pill'
                      ? item.color === '#0F172A'
                        ? 'bg-white/90 shadow'
                        : 'bg-slate-900/80 shadow'
                      : 'drop-shadow-[0_2px_4px_rgba(0,0,0,0.9)]'
                  }`}
                >
                  {item.text}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setTextItems((prev) => prev.filter((t) => t.id !== item.id));
                    }}
                    className="ml-2 inline-flex items-center justify-center w-4 h-4 rounded-full bg-red-600 text-white text-[10px]"
                    aria-label="Remove text"
                  >
                    ×
                  </button>
                </div>
              ))}

              {/* Draggable Sticker Overlays */}
              {stickerItems.map((st) => (
                <div
                  key={st.id}
                  onPointerDown={(e) => {
                    if (activeTool === 'draw') return;
                    e.stopPropagation();
                    draggingOverlayRef.current = { kind: 'sticker', id: st.id };
                  }}
                  style={{
                    left: `${st.x * 100}%`,
                    top: `${st.y * 100}%`,
                    fontSize: `${st.size}px`,
                  }}
                  className="absolute -translate-x-1/2 -translate-y-1/2 cursor-grab active:cursor-grabbing leading-none select-none group"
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
            {/* Caption bar with ① View Once toggle INSIDE the right edge */}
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

  // --- Live Camera View (IMG_7085 style with Device Photo Suggestions Strip + Clear Switch Camera) ---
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

      {/* Top Bar: X (left), Low-Light & Flash (right) */}
      <div className="flex items-center justify-between px-4 pt-4 pb-2 z-20">
        <button
          type="button"
          onClick={onClose}
          style={{ touchAction: 'manipulation' }}
          className="w-11 h-11 rounded-full bg-white/15 hover:bg-white/25 backdrop-blur-md flex items-center justify-center transition-colors"
          aria-label="Close camera"
        >
          <X className="w-6 h-6" />
        </button>

        {recording && (
          <div className="px-3.5 py-1 rounded-full bg-red-600/90 text-white text-xs font-mono font-bold flex items-center gap-2 shadow-lg">
            <span>REC</span>
            <span>{formatTimer(recordSec)}</span>
          </div>
        )}

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => setLowLightBoost((v) => !v)}
            title="Low-light boost"
            style={{ touchAction: 'manipulation' }}
            className={`w-11 h-11 rounded-full backdrop-blur-md flex items-center justify-center transition-colors ${
              lowLightBoost ? 'bg-amber-400 text-black' : 'bg-white/15 hover:bg-white/25 text-white'
            }`}
          >
            <Moon className="w-5 h-5" />
          </button>
          <button
            type="button"
            onClick={() => void toggleFlash()}
            title="Flash"
            style={{ touchAction: 'manipulation' }}
            className={`w-11 h-11 rounded-full backdrop-blur-md flex items-center justify-center transition-colors ${
              flashOn ? 'bg-amber-400 text-black' : 'bg-white/15 hover:bg-white/25 text-white'
            }`}
          >
            {flashOn ? <Zap className="w-5 h-5" /> : <ZapOff className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {/* Live Video Preview Area */}
      <div className="relative flex-1 flex items-center justify-center overflow-hidden mx-2 sm:mx-6 my-1 rounded-3xl bg-[#080B0F]">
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
          className={`w-full h-full object-cover transition-all ${
            mode === 'video-note' ? 'max-w-[300px] max-h-[300px] aspect-square rounded-full border-4 border-white/40' : 'rounded-3xl'
          }`}
        />

        {!cameraReady && !cameraError && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-xs text-slate-400">
            <Camera className="w-8 h-8 opacity-60 animate-pulse" />
            <span>Starting camera...</span>
          </div>
        )}

        {cameraError && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center bg-black/85">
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

        {activeEffect.id !== 'none' && cameraReady && (
          <div className="absolute top-3 left-3 px-2.5 py-1 rounded-full bg-black/60 text-[11px] font-semibold text-amber-300">
            Filter: {activeEffect.label}
          </div>
        )}
      </div>

      {/* Bottom Controls Dock with Device Photo Suggestions Strip (IMG_7085 layout) */}
      <div className="px-4 pt-1 pb-5 space-y-3 z-20">
        {/* Device Photo Suggestions Strip */}
        <div className="max-w-lg mx-auto space-y-1.5">
          <div className="flex justify-center">
            <span className="w-9 h-1 rounded-full bg-white/30" />
          </div>
          <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
            <button
              type="button"
              onClick={() => void handleMultiDevicePick()}
              style={{ touchAction: 'manipulation' }}
              className="w-14 h-14 rounded-xl bg-white/15 hover:bg-white/25 border border-white/20 flex flex-col items-center justify-center gap-0.5 shrink-0 text-[10px] font-semibold text-white"
              title="Browse photos & videos from your device"
            >
              <Plus className="w-4 h-4 text-[#38BDF8]" />
              <span>Photos</span>
            </button>

            {recentItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelectRecent(item)}
                className="relative w-14 h-14 rounded-xl overflow-hidden border border-white/20 hover:border-[#38BDF8] shrink-0 bg-slate-900"
                title={item.name}
              >
                {item.mediaType === 'video' ? (
                  <video src={item.previewUrl} muted playsInline className="w-full h-full object-cover" />
                ) : (
                  <img src={item.previewUrl} alt={item.name} className="w-full h-full object-cover" />
                )}
                {item.mediaType === 'video' && (
                  <span className="absolute bottom-0.5 right-0.5 px-1 rounded bg-black/75 text-[9px] font-bold">
                    VID
                  </span>
                )}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center justify-between max-w-md mx-auto">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => galleryInputRef.current?.click()}
              style={{ touchAction: 'manipulation' }}
              className="w-12 h-12 rounded-full bg-white/15 hover:bg-white/25 flex items-center justify-center transition-colors"
              aria-label="Open gallery"
              title="Gallery"
            >
              <ImageIcon className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={() => setEffectIndex((i) => (i + 1) % EFFECTS.length)}
              style={{ touchAction: 'manipulation' }}
              className={`w-12 h-12 rounded-full flex items-center justify-center transition-colors ${
                effectIndex !== 0 ? 'bg-amber-400 text-black' : 'bg-white/15 hover:bg-white/25 text-white'
              }`}
              aria-label="Cycle camera effects"
              title={`Effects (${activeEffect.label})`}
            >
              <Sparkles className="w-5 h-5" />
            </button>
          </div>

          {/* Shutter / Record Button */}
          <button
            type="button"
            onClick={handleShutterPress}
            disabled={!cameraReady && !cameraError}
            style={{ touchAction: 'manipulation' }}
            aria-label={mode === 'photo' ? 'Take photo' : recording ? 'Stop recording' : 'Start recording'}
            className="w-[74px] h-[74px] rounded-full border-4 border-white p-1 flex items-center justify-center transition-transform active:scale-95 disabled:opacity-50"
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

          {/* Unmistakable Switch Camera (Front / Back) Button */}
          <div className="flex items-center justify-end w-[108px]">
            <button
              type="button"
              onClick={() => setFacingMode((f) => (f === 'environment' ? 'user' : 'environment'))}
              style={{ touchAction: 'manipulation' }}
              className="min-h-[48px] px-3 rounded-full bg-white/15 hover:bg-white/25 border border-white/20 flex items-center gap-1.5 transition-colors"
              aria-label="Switch front and back camera"
              title={facingMode === 'environment' ? 'Switch to Front Camera' : 'Switch to Back Camera'}
            >
              <SwitchCamera className="w-5 h-5 text-[#38BDF8] shrink-0" />
              <span className="text-[11px] font-bold">
                {facingMode === 'environment' ? 'Front' : 'Back'}
              </span>
            </button>
          </div>
        </div>

        {/* Mode Strip: VIDEO | PHOTO | VIDEO NOTE */}
        <div className="flex items-center justify-center gap-6">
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
                className={`px-2 py-1 text-xs font-bold tracking-wider transition-colors ${
                  active ? 'text-[#F59E0B]' : 'text-slate-300 hover:text-white'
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
