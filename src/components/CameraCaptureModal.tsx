import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  Check,
  FlipHorizontal2,
  Image as ImageIcon,
  Moon,
  RotateCcw,
  Send,
  Sparkles,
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

  // Preview state after capture or gallery pick
  const [draft, setDraft] = useState<{
    file: File;
    previewUrl: string;
    mediaType: 'image' | 'video';
    durationSec?: number;
  } | null>(initialDraft);
  const [caption, setCaption] = useState('');
  const [viewOnce, setViewOnce] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<number | null>(null);
  const recordStartRef = useRef<number>(0);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const nativeFallbackRef = useRef<HTMLInputElement | null>(null);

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
      return;
    }
    setMode(initialMode);
    if (initialDraft) {
      setDraft(initialDraft);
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
    const previewUrl = URL.createObjectURL(file);
    setDraft({ file, previewUrl, mediaType: isVideo ? 'video' : 'image' });
  };

  const handleRetake = () => {
    if (draft?.previewUrl) {
      URL.revokeObjectURL(draft.previewUrl);
    }
    setDraft(null);
    setCaption('');
    setViewOnce(false);
  };

  const handleSubmitSend = () => {
    if (!draft) return;
    onSendMedia({
      file: draft.file,
      mediaType: draft.mediaType,
      caption: caption.trim(),
      viewOnce,
      durationSec: draft.durationSec,
    });
    onClose();
  };

  const formatTimer = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  // --- Preview Step ---
  if (draft) {
    return (
      <div className="fixed inset-0 z-50 bg-black text-white flex flex-col justify-between select-none">
        {/* Top bar */}
        <div className="flex items-center justify-between px-4 pt-4 pb-2 bg-gradient-to-b from-black/80 to-transparent z-10">
          <button
            type="button"
            onClick={initialDraft ? onClose : handleRetake}
            className="min-w-[44px] min-h-[44px] px-3 rounded-full bg-white/10 hover:bg-white/20 flex items-center gap-1.5 text-xs font-semibold transition-colors"
            style={{ touchAction: 'manipulation' }}
          >
            {initialDraft ? <X className="w-5 h-5" /> : <RotateCcw className="w-4 h-4" />}
            {!initialDraft && <span>Retake</span>}
          </button>
          <div className="px-3 py-1 rounded-full bg-white/10 text-[11px] font-semibold">
            {draft.mediaType === 'video' ? 'Video Preview' : 'Photo Preview'}
          </div>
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

        {/* Media Display */}
        <div className="flex-1 flex items-center justify-center px-3 py-2 overflow-hidden">
          {draft.mediaType === 'image' ? (
            <img
              src={draft.previewUrl}
              alt="Capture preview"
              className="max-w-full max-h-[72vh] rounded-2xl object-contain shadow-2xl"
            />
          ) : (
            <video
              src={draft.previewUrl}
              controls
              autoPlay
              playsInline
              loop
              className="max-w-full max-h-[72vh] rounded-2xl bg-black shadow-2xl"
            />
          )}
        </div>

        {/* Bottom Caption + ① View Once Toggle + Send */}
        <div className="px-3 sm:px-6 pb-5 pt-2 bg-gradient-to-t from-black/95 via-black/80 to-transparent space-y-2.5">
          {viewOnce && (
            <div className="flex justify-center">
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#0284C7]/25 border border-[#38BDF8]/50 text-[#7DD3FC] text-[11px] font-semibold">
                <Check className="w-3.5 h-3.5" />
                <span>Photo/Video set to View Once · Downloads & screenshots blocked</span>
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
                    handleSubmitSend();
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
              onClick={handleSubmitSend}
              style={{ touchAction: 'manipulation' }}
              className="w-12 h-12 rounded-full bg-[#0284C7] hover:bg-[#0369A1] text-white flex items-center justify-center shadow-lg transition-transform active:scale-95 shrink-0"
              aria-label="Send media"
            >
              <Send className="w-5 h-5 translate-x-0.5" />
            </button>
          </div>

          <div className="flex items-center justify-between px-1">
            <span className="inline-flex items-center px-3 py-1 rounded-full bg-white/10 text-xs font-semibold text-slate-200 max-w-[70%] truncate">
              {recipientLabel}
            </span>
            <span className="text-[11px] text-slate-400 font-medium">
              {viewOnce ? 'View once: ON' : 'Standard send'}
            </span>
          </div>
        </div>
      </div>
    );
  }

  // --- Live Camera View (IMG_7085 style) ---
  return (
    <div className="fixed inset-0 z-50 bg-black text-white flex flex-col justify-between select-none">
      {/* Hidden inputs for Gallery and System fallback */}
      <input
        ref={galleryInputRef}
        type="file"
        accept="image/*,video/*"
        className="hidden"
        onChange={handleFileChosen}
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
            <span className="w-2 h-2 rounded-full bg-white animate-pulse" />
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

      {/* Bottom Controls Dock (IMG_7085 layout) */}
      <div className="px-5 pt-2 pb-6 space-y-4 z-20">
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

          {/* Flip Camera */}
          <div className="flex items-center justify-end w-[108px]">
            <button
              type="button"
              onClick={() => setFacingMode((f) => (f === 'environment' ? 'user' : 'environment'))}
              style={{ touchAction: 'manipulation' }}
              className="w-12 h-12 rounded-full bg-white/15 hover:bg-white/25 flex items-center justify-center transition-colors"
              aria-label="Switch camera"
              title="Switch front/back camera"
            >
              <FlipHorizontal2 className="w-5 h-5" />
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
