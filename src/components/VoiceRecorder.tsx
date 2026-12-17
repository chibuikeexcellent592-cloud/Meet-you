import React, { useEffect, useRef, useState } from 'react';
import { Mic, Square, Play, Pause, Trash2, Send, Loader2, ChevronLeft } from 'lucide-react';
import { pickSupportedAudioRecordingMime, resolveAudioExtFromMime } from '../lib/browserCompat';
import { formatDuration, uploadMediaFile } from '../lib/media';

interface VoiceRecorderProps {
  initialStreamPromise?: Promise<MediaStream> | null;
  onSendVoiceNote: (result: {
    mediaUrl: string;
    mediaName: string;
    mediaMime: string;
    mediaSize: number;
    durationSec: number;
  }) => Promise<void>;
  onCancel: () => void;
}

function downsampleTo16k(chunks: Float32Array[], inputSampleRate: number): Int16Array {
  let totalLen = 0;
  for (const c of chunks) totalLen += c.length;
  if (totalLen === 0) return new Int16Array(0);

  const merged = new Float32Array(totalLen);
  let offset = 0;
  for (const c of chunks) {
    merged.set(c, offset);
    offset += c.length;
  }

  const targetRate = 16000;
  if (inputSampleRate <= targetRate) {
    const out = new Int16Array(merged.length);
    for (let i = 0; i < merged.length; i++) {
      const s = Math.max(-1, Math.min(1, merged[i]));
      out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
    }
    return out;
  }

  const ratio = inputSampleRate / targetRate;
  const newLen = Math.max(1, Math.floor(merged.length / ratio));
  const out = new Int16Array(newLen);
  for (let i = 0; i < newLen; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.min(merged.length, Math.floor((i + 1) * ratio));
    let sum = 0;
    let count = 0;
    for (let j = start; j < end; j++) {
      sum += merged[j];
      count++;
    }
    const sample = count > 0 ? sum / count : merged[start] || 0;
    const clamped = Math.max(-1, Math.min(1, sample));
    out[i] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
  }
  return out;
}

function encodePcmChunksToWavBlob(chunks: Float32Array[], inputSampleRate: number): Blob {
  const pcm = downsampleTo16k(chunks, inputSampleRate);
  if (pcm.length === 0) return new Blob([], { type: 'audio/wav' });
  const sampleRate = inputSampleRate <= 16000 ? inputSampleRate : 16000;
  const dataBytes = pcm.length * 2;
  const buffer = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buffer);

  const writeStr = (pos: number, str: string) => {
    for (let i = 0; i < str.length; i++) view.setUint8(pos + i, str.charCodeAt(i));
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // Byte rate
  view.setUint16(32, 2, true); // Block align
  view.setUint16(34, 16, true); // Bits per sample
  writeStr(36, 'data');
  view.setUint32(40, dataBytes, true);

  let ptr = 44;
  for (let i = 0; i < pcm.length; i++, ptr += 2) {
    view.setInt16(ptr, pcm[i], true);
  }
  return new Blob([buffer], { type: 'audio/wav' });
}

export const VoiceRecorder: React.FC<VoiceRecorderProps> = ({
  initialStreamPromise,
  onSendVoiceNote,
  onCancel,
}) => {
  const [phase, setPhase] = useState<'recording' | 'preview' | 'uploading'>('recording');
  const [durationSec, setDurationSec] = useState(0);
  const [micLevel, setMicLevel] = useState(0.2);
  const [isPlaying, setIsPlaying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [uploadPct, setUploadPct] = useState(0);
  const [slideOffsetX, setSlideOffsetX] = useState(0);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const blobRef = useRef<Blob | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const timerRef = useRef<number | null>(null);
  const audioUrlRef = useRef<string | null>(null);
  const dragStartXRef = useRef<number | null>(null);
  const autoSendRef = useRef(false);
  const durationRef = useRef(0);
  const startedAtRef = useRef<number>(Date.now());
  const stoppedRef = useRef(false);

  // Web Audio PCM fallback refs (ensures 100% reliability across all Android browsers & WebViews)
  const audioCtxRef = useRef<AudioContext | null>(null);
  const scriptNodeRef = useRef<ScriptProcessorNode | null>(null);
  const sourceNodeRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const gainNodeRef = useRef<GainNode | null>(null);
  const pcmChunksRef = useRef<Float32Array[]>([]);
  const pcmSampleRateRef = useRef<number>(48000);
  const mrFailedRef = useRef(false);

  const cleanupAudioGraph = () => {
    try {
      scriptNodeRef.current?.disconnect();
    } catch {
      // ignore
    }
    try {
      sourceNodeRef.current?.disconnect();
    } catch {
      // ignore
    }
    try {
      gainNodeRef.current?.disconnect();
    } catch {
      // ignore
    }
    scriptNodeRef.current = null;
    sourceNodeRef.current = null;
    gainNodeRef.current = null;
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  };

  const uploadAndSendBlob = async (blob: Blob) => {
    if (!blob || blob.size === 0) {
      setError('No voice audio captured. Please tap and speak into your microphone.');
      setPhase('preview');
      return;
    }
    setPhase('uploading');
    try {
      const normalizedMime = (blob.type || 'audio/wav').replace(/^video\/webm/i, 'audio/webm');
      const ext = resolveAudioExtFromMime(normalizedMime);
      const safeFile = new File([blob], `voice-note-${Date.now()}.${ext}`, { type: normalizedMime });
      const uploaded = await uploadMediaFile(safeFile, safeFile.name, setUploadPct);
      await onSendVoiceNote({
        mediaUrl: uploaded.mediaUrl,
        mediaName: uploaded.fileName,
        mediaMime: uploaded.mimeType,
        mediaSize: uploaded.size,
        durationSec: Math.max(1, durationRef.current),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to upload voice note.');
      setPhase('preview');
    }
  };

  const finalizeCapturedAudio = (mimeHint: string) => {
    if (stoppedRef.current) return;
    stoppedRef.current = true;
    const elapsedSec = Math.max(1, Math.round((Date.now() - startedAtRef.current) / 1000));
    durationRef.current = Math.max(durationRef.current, elapsedSec);
    setDurationSec(durationRef.current);

    const isAndroid = typeof navigator !== 'undefined' && /android/i.test(navigator.userAgent || '');
    const mrBlob = new Blob(chunksRef.current, { type: mimeHint || 'audio/webm' });
    const wavBlob = encodePcmChunksToWavBlob(pcmChunksRef.current, pcmSampleRateRef.current);

    cleanupAudioGraph();

    // On Android, MediaRecorder often writes empty or unseekable WebM/3GP headers; use PCM WAV whenever
    // MediaRecorder failed, produced tiny output, or we captured clean PCM WAV on Android.
    let finalBlob: Blob;
    if (wavBlob.size > 44 && (isAndroid || mrFailedRef.current || mrBlob.size < 800)) {
      finalBlob = wavBlob;
    } else if (mrBlob.size >= 512) {
      finalBlob = mrBlob;
    } else {
      finalBlob = wavBlob;
    }

    blobRef.current = finalBlob;
    if (!finalBlob || finalBlob.size <= 44) {
      setError('No voice audio was recorded. Please allow microphone access and speak clearly.');
      return;
    }

    const url = URL.createObjectURL(finalBlob);
    if (audioUrlRef.current) URL.revokeObjectURL(audioUrlRef.current);
    audioUrlRef.current = url;
    setAudioUrl(url);

    if (autoSendRef.current) {
      autoSendRef.current = false;
      void uploadAndSendBlob(finalBlob);
    } else {
      setPhase('preview');
    }
  };

  useEffect(() => {
    let active = true;
    stoppedRef.current = false;
    mrFailedRef.current = false;
    pcmChunksRef.current = [];
    chunksRef.current = [];
    durationRef.current = 0;
    startedAtRef.current = Date.now();

    const startRecording = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setError('Microphone recording is unavailable in this browser.');
        return;
      }
      try {
        let stream: MediaStream;
        if (initialStreamPromise) {
          stream = await initialStreamPromise;
        } else {
          try {
            stream = await navigator.mediaDevices.getUserMedia({
              audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
            });
          } catch {
            stream = await navigator.mediaDevices.getUserMedia({ audio: true });
          }
        }
        if (!active) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        startedAtRef.current = Date.now();

        // Start universal Web Audio PCM capture (reliable across Chrome Android, Samsung Internet, WebViews)
        try {
          const AudioCtx =
            window.AudioContext ||
            (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
          if (AudioCtx) {
            const ctx = new AudioCtx();
            audioCtxRef.current = ctx;
            if (ctx.state === 'suspended') {
              await ctx.resume().catch(() => {});
            }
            pcmSampleRateRef.current = ctx.sampleRate || 48000;
            const source = ctx.createMediaStreamSource(stream);
            const processor = ctx.createScriptProcessor(4096, 1, 1);
            const silentGain = ctx.createGain();
            silentGain.gain.value = 0;

            processor.onaudioprocess = (ev) => {
              if (!active || stoppedRef.current) return;
              const input = ev.inputBuffer.getChannelData(0);
              if (!input || input.length === 0) return;
              pcmChunksRef.current.push(new Float32Array(input));
              let sumSq = 0;
              for (let i = 0; i < input.length; i += 16) {
                sumSq += input[i] * input[i];
              }
              const rms = Math.sqrt(sumSq / Math.max(1, input.length / 16));
              setMicLevel(Math.min(1, Math.max(0.15, rms * 5.5)));
            };

            source.connect(processor);
            processor.connect(silentGain);
            silentGain.connect(ctx.destination);
            sourceNodeRef.current = source;
            scriptNodeRef.current = processor;
            gainNodeRef.current = silentGain;
          }
        } catch {
          // If AudioContext fails, MediaRecorder still runs below
        }

        // Start MediaRecorder in parallel if supported (do NOT abort on Android MediaRecorder quirks)
        if (typeof MediaRecorder !== 'undefined') {
          const picked = pickSupportedAudioRecordingMime();
          try {
            let recorder: MediaRecorder;
            try {
              recorder = picked.mimeType
                ? new MediaRecorder(stream, { mimeType: picked.mimeType })
                : new MediaRecorder(stream);
            } catch {
              recorder = new MediaRecorder(stream);
            }
            recorderRef.current = recorder;

            recorder.ondataavailable = (e) => {
              if (e.data && e.data.size > 0) chunksRef.current.push(e.data);
            };
            recorder.onerror = () => {
              mrFailedRef.current = true;
            };
            recorder.onstop = () => {
              if (!active) return;
              const rawType = recorder.mimeType || picked.mimeType || 'audio/webm';
              const finalType = rawType.replace(/^video\/webm/i, 'audio/webm');
              finalizeCapturedAudio(finalType);
            };

            try {
              recorder.start(250);
            } catch {
              try {
                recorder.start();
              } catch {
                mrFailedRef.current = true;
                recorderRef.current = null;
              }
            }
          } catch {
            mrFailedRef.current = true;
            recorderRef.current = null;
          }
        } else {
          mrFailedRef.current = true;
        }

        timerRef.current = window.setInterval(() => {
          const sec = Math.max(1, Math.floor((Date.now() - startedAtRef.current) / 1000));
          durationRef.current = sec;
          setDurationSec(sec);
        }, 250);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Microphone permission denied.');
      }
    };

    void startRecording();

    return () => {
      active = false;
      if (timerRef.current) clearInterval(timerRef.current);
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        try {
          recorderRef.current.stop();
        } catch {
          // ignore
        }
      }
      cleanupAudioGraph();
      if (audioUrlRef.current) {
        URL.revokeObjectURL(audioUrlRef.current);
        audioUrlRef.current = null;
      }
    };
  }, []);

  const stopRecording = (sendImmediately = false) => {
    autoSendRef.current = sendImmediately;
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    const rec = recorderRef.current;
    if (rec && rec.state !== 'inactive') {
      try {
        if (rec.state === 'recording' && typeof rec.requestData === 'function') {
          rec.requestData();
        }
      } catch {
        // ignore
      }
      try {
        rec.stop();
        // Safety timeout in case Android MediaRecorder.onstop hangs
        window.setTimeout(() => {
          if (!stoppedRef.current) {
            finalizeCapturedAudio('audio/wav');
          }
        }, 350);
        return;
      } catch {
        mrFailedRef.current = true;
      }
    }
    finalizeCapturedAudio('audio/wav');
  };

  const handleRecordingPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (phase !== 'recording') return;
    if ((e.target as HTMLElement).closest('button')) return;
    dragStartXRef.current = e.clientX;
  };

  const handleRecordingPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (phase !== 'recording' || dragStartXRef.current === null) return;
    const delta = Math.min(0, e.clientX - dragStartXRef.current);
    setSlideOffsetX(delta);
    if (delta <= -95) {
      dragStartXRef.current = null;
      setSlideOffsetX(0);
      onCancel();
    }
  };

  const handleRecordingPointerUp = () => {
    dragStartXRef.current = null;
    setSlideOffsetX(0);
  };

  const togglePreviewPlay = () => {
    const audio = audioRef.current;
    if (!audio) return;
    if (isPlaying) {
      audio.pause();
      setIsPlaying(false);
    } else {
      void audio
        .play()
        .then(() => setIsPlaying(true))
        .catch(() => setIsPlaying(false));
    }
  };

  const handleSend = async () => {
    if (!blobRef.current) return;
    await uploadAndSendBlob(blobRef.current);
  };

  if (error) {
    return (
      <div className="w-full max-w-full min-w-0 flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 text-xs">
        <span className="min-w-0 break-words">{error}</span>
        <button type="button" onClick={onCancel} className="font-semibold underline shrink-0">
          Close
        </button>
      </div>
    );
  }

  return (
    <div
      onPointerDown={handleRecordingPointerDown}
      onPointerMove={handleRecordingPointerMove}
      onPointerUp={handleRecordingPointerUp}
      onPointerCancel={handleRecordingPointerUp}
      style={slideOffsetX < 0 ? { transform: `translateX(${slideOffsetX}px)` } : undefined}
      className="w-full max-w-full min-w-0 flex items-center justify-between gap-2 sm:gap-3 px-2.5 sm:px-4 py-2 sm:py-2.5 rounded-2xl bg-[#EAF7FC] dark:bg-[#16324F] border border-[#87CEEB]/50 dark:border-sky-400/30 touch-pan-y select-none transition-transform"
    >
      {audioUrl && (
        <audio
          ref={audioRef}
          src={audioUrl}
          playsInline
          preload="metadata"
          onEnded={() => setIsPlaying(false)}
          className="hidden"
        />
      )}

      <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
        {phase === 'recording' ? (
          <>
            <span className="w-2.5 h-2.5 rounded-full bg-red-500 animate-pulse shrink-0" />
            <Mic className="w-4 h-4 text-[#0284C7] dark:text-[#87CEEB] shrink-0" />
            <div className="flex items-center gap-0.5 h-4 shrink-0" aria-hidden="true">
              {[0.55, 0.9, 0.7, 1].map((mult, idx) => (
                <span
                  key={idx}
                  style={{ height: `${Math.round(Math.max(4, Math.min(16, micLevel * 16 * mult)))}px` }}
                  className="w-0.5 rounded-full bg-[#0284C7] dark:bg-[#87CEEB] transition-all duration-75"
                />
              ))}
            </div>
            <span className="font-mono tabular-nums text-xs sm:text-sm font-semibold text-[#0284C7] dark:text-[#87CEEB] shrink-0">
              {formatDuration(durationSec)}
            </span>
            <span className="hidden sm:inline-flex items-center gap-0.5 text-xs text-slate-500 dark:text-slate-300 truncate ml-1">
              <ChevronLeft className="w-3.5 h-3.5" />
              Slide left to cancel
            </span>
          </>
        ) : (
          <>
            <button
              type="button"
              onClick={togglePreviewPlay}
              disabled={phase === 'uploading'}
              className="w-9 h-9 rounded-full bg-[#102A43] dark:bg-[#87CEEB] text-white dark:text-[#102A43] flex items-center justify-center shrink-0"
            >
              {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
            </button>
            <div className="text-xs min-w-0">
              <div className="font-semibold text-[#102A43] dark:text-white truncate">Voice Note</div>
              <div className="font-mono tabular-nums text-slate-500 dark:text-slate-300">
                {phase === 'uploading' ? `Sending ${uploadPct}%` : formatDuration(durationSec)}
              </div>
            </div>
          </>
        )}
      </div>

      <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
        <button
          type="button"
          onClick={() => {
            cleanupAudioGraph();
            onCancel();
          }}
          title="Discard recording"
          className="w-9 h-9 rounded-full hover:bg-white/60 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center"
        >
          <Trash2 className="w-4 h-4" />
        </button>

        {phase === 'recording' ? (
          <>
            <button
              type="button"
              onClick={() => stopRecording(false)}
              title="Stop and preview"
              className="px-2.5 sm:px-3 py-2 rounded-xl bg-white/90 dark:bg-slate-800 text-[#102A43] dark:text-white text-xs font-semibold flex items-center gap-1 border border-slate-200 dark:border-slate-700"
            >
              <Square className="w-3 h-3 fill-current text-red-500" />
              <span className="hidden xs:inline">Stop</span>
            </button>
            <button
              type="button"
              onClick={() => stopRecording(true)}
              title="Send voice note"
              className="px-3 sm:px-3.5 py-2 rounded-xl bg-[#0284C7] dark:bg-[#87CEEB] text-white dark:text-[#102A43] text-xs font-semibold flex items-center gap-1"
            >
              <Send className="w-3.5 h-3.5" />
              <span>Send</span>
            </button>
          </>
        ) : (
          <button
            type="button"
            disabled={phase === 'uploading'}
            onClick={handleSend}
            className="px-3.5 sm:px-4 py-2 rounded-xl bg-[#102A43] dark:bg-[#87CEEB] text-white dark:text-[#102A43] text-xs font-semibold flex items-center gap-1.5"
          >
            {phase === 'uploading' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
            <span>Send</span>
          </button>
        )}
      </div>
    </div>
  );
};
