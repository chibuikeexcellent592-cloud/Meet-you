import React, { useEffect, useRef, useState } from 'react';
import { Mic, Square, Play, Pause, Trash2, Send, Loader2, ChevronLeft } from 'lucide-react';
import { pickSupportedAudioRecordingMime, resolveAudioExtFromMime } from '../lib/browserCompat';
import { formatDuration, uploadMediaFile } from '../lib/media';

interface VoiceRecorderProps {
  onSendVoiceNote: (result: { mediaUrl: string; mediaName: string; mediaMime: string; mediaSize: number; durationSec: number }) => Promise<void>;
  onCancel: () => void;
}

export const VoiceRecorder: React.FC<VoiceRecorderProps> = ({ onSendVoiceNote, onCancel }) => {
  const [phase, setPhase] = useState<'recording' | 'preview' | 'uploading'>('recording');
  const [durationSec, setDurationSec] = useState(0);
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

  const uploadAndSendBlob = async (blob: Blob) => {
    if (!blob || blob.size === 0) {
      setError('No voice audio captured. Please tap and speak into your microphone.');
      setPhase('preview');
      return;
    }
    setPhase('uploading');
    try {
      const normalizedMime = (blob.type || 'audio/webm').replace(/^video\/webm/i, 'audio/webm');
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

  useEffect(() => {
    let active = true;
    const startRecording = async () => {
      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
        setError('Microphone recording is unavailable in this browser.');
        return;
      }
      try {
        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
          });
        } catch {
          stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        }
        if (!active) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        const picked = pickSupportedAudioRecordingMime();
        let recorder: MediaRecorder;
        try {
          recorder = picked.mimeType
            ? new MediaRecorder(stream, { mimeType: picked.mimeType })
            : new MediaRecorder(stream);
        } catch {
          recorder = new MediaRecorder(stream);
        }
        recorderRef.current = recorder;
        chunksRef.current = [];

        recorder.ondataavailable = (e) => {
          if (e.data && e.data.size > 0) chunksRef.current.push(e.data);
        };

        recorder.onerror = () => {
          if (!active) return;
          setError('Microphone recorder stopped unexpectedly. Please try again.');
        };

        recorder.onstop = () => {
          stream.getTracks().forEach((t) => t.stop());
          if (!active) return;
          const rawType = recorder.mimeType || picked.mimeType || 'audio/webm';
          const finalType = rawType.replace(/^video\/webm/i, 'audio/webm');
          const blob = new Blob(chunksRef.current, { type: finalType });
          blobRef.current = blob;
          if (blob.size === 0) {
            setError('No voice audio was recorded. Please speak for at least 1 second and try again.');
            return;
          }
          const url = URL.createObjectURL(blob);
          if (audioUrlRef.current) URL.revokeObjectURL(audioUrlRef.current);
          audioUrlRef.current = url;
          setAudioUrl(url);
          if (autoSendRef.current) {
            autoSendRef.current = false;
            void uploadAndSendBlob(blob);
          } else {
            setPhase('preview');
          }
        };

        try {
          recorder.start(250);
        } catch {
          recorder.start();
        }
        timerRef.current = window.setInterval(() => {
          durationRef.current += 1;
          setDurationSec(durationRef.current);
        }, 1000);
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
          // ignore cleanup stop errors
        }
      }
      streamRef.current?.getTracks().forEach((t) => t.stop());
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
        // ignore requestData unsupported
      }
      try {
        rec.stop();
      } catch {
        streamRef.current?.getTracks().forEach((t) => t.stop());
        if (!sendImmediately) setPhase('preview');
      }
    }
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
            <span className="text-xs sm:text-sm font-medium text-[#102A43] dark:text-white truncate">Recording</span>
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
          onClick={onCancel}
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
