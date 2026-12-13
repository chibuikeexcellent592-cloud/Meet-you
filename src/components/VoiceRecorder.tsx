import React, { useEffect, useRef, useState } from 'react';
import { Mic, Square, Play, Pause, Trash2, Send, Loader2 } from 'lucide-react';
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

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const blobRef = useRef<Blob | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const timerRef = useRef<number | null>(null);
  const audioUrlRef = useRef<string | null>(null);

  useEffect(() => {
    let active = true;
    const startRecording = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setError('Microphone recording is unavailable in this browser.');
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        if (!active) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
          ? 'audio/webm;codecs=opus'
          : MediaRecorder.isTypeSupported('audio/webm')
            ? 'audio/webm'
            : '';
        const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
        recorderRef.current = recorder;
        chunksRef.current = [];

        recorder.ondataavailable = (e) => {
          if (e.data.size > 0) chunksRef.current.push(e.data);
        };

        recorder.onstop = () => {
          const finalType = recorder.mimeType || 'audio/webm';
          const blob = new Blob(chunksRef.current, { type: finalType });
          blobRef.current = blob;
          const url = URL.createObjectURL(blob);
          if (audioUrlRef.current) URL.revokeObjectURL(audioUrlRef.current);
          audioUrlRef.current = url;
          setAudioUrl(url);
          setPhase('preview');
          stream.getTracks().forEach((t) => t.stop());
        };

        recorder.start(250);
        timerRef.current = window.setInterval(() => {
          setDurationSec((s) => s + 1);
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
        recorderRef.current.stop();
      }
      streamRef.current?.getTracks().forEach((t) => t.stop());
      if (audioUrlRef.current) {
        URL.revokeObjectURL(audioUrlRef.current);
        audioUrlRef.current = null;
      }
    };
  }, []);

  const stopRecording = () => {
    if (timerRef.current) clearInterval(timerRef.current);
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
  };

  const togglePreviewPlay = () => {
    if (!audioRef.current) return;
    if (isPlaying) {
      audioRef.current.pause();
      setIsPlaying(false);
    } else {
      void audioRef.current.play().catch(() => setIsPlaying(false));
      setIsPlaying(true);
    }
  };

  const handleSend = async () => {
    if (!blobRef.current) return;
    setPhase('uploading');
    try {
      const ext = blobRef.current.type.includes('ogg') ? 'ogg' : 'webm';
      const uploaded = await uploadMediaFile(blobRef.current, `voice-note-${Date.now()}.${ext}`, setUploadPct);
      await onSendVoiceNote({
        mediaUrl: uploaded.mediaUrl,
        mediaName: uploaded.fileName,
        mediaMime: uploaded.mimeType,
        mediaSize: uploaded.size,
        durationSec,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to upload voice note.');
      setPhase('preview');
    }
  };

  if (error) {
    return (
      <div className="flex items-center justify-between gap-3 px-4 py-2.5 rounded-xl bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 text-xs">
        <span>{error}</span>
        <button type="button" onClick={onCancel} className="font-semibold underline">
          Close
        </button>
      </div>
    );
  }

  return (
    <div className="flex items-center justify-between gap-3 px-4 py-2.5 rounded-2xl bg-[#EAF7FC] dark:bg-[#16324F] border border-[#87CEEB]/50">
      {audioUrl && (
        <audio
          ref={audioRef}
          src={audioUrl}
          onEnded={() => setIsPlaying(false)}
          className="hidden"
        />
      )}

      <div className="flex items-center gap-3">
        {phase === 'recording' ? (
          <>
            <span className="w-3 h-3 rounded-full bg-red-500 animate-pulse" />
            <Mic className="w-4 h-4 text-[#0284C7] dark:text-[#87CEEB]" />
            <span className="text-sm font-medium text-[#102A43] dark:text-white">Recording</span>
            <span className="font-mono-tabular text-sm font-semibold text-[#0284C7] dark:text-[#87CEEB]">
              {formatDuration(durationSec)}
            </span>
          </>
        ) : (
          <>
            <button
              type="button"
              onClick={togglePreviewPlay}
              disabled={phase === 'uploading'}
              className="w-9 h-9 rounded-full bg-[#102A43] dark:bg-[#87CEEB] text-white dark:text-[#102A43] flex items-center justify-center"
            >
              {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
            </button>
            <div className="text-xs">
              <div className="font-semibold text-[#102A43] dark:text-white">Voice Note Preview</div>
              <div className="font-mono-tabular text-slate-500 dark:text-slate-300">
                {phase === 'uploading' ? `Uploading ${uploadPct}%` : formatDuration(durationSec)}
              </div>
            </div>
          </>
        )}
      </div>

      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={onCancel}
          title="Discard recording"
          className="w-9 h-9 rounded-full hover:bg-white/60 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center"
        >
          <Trash2 className="w-4 h-4" />
        </button>

        {phase === 'recording' ? (
          <button
            type="button"
            onClick={stopRecording}
            title="Stop and preview"
            className="px-3.5 py-2 rounded-xl bg-red-600 text-white text-xs font-semibold flex items-center gap-1.5"
          >
            <Square className="w-3.5 h-3.5 fill-current" />
            Stop
          </button>
        ) : (
          <button
            type="button"
            disabled={phase === 'uploading'}
            onClick={handleSend}
            className="px-4 py-2 rounded-xl bg-[#102A43] dark:bg-[#87CEEB] text-white dark:text-[#102A43] text-xs font-semibold flex items-center gap-1.5"
          >
            {phase === 'uploading' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
            Send
          </button>
        )}
      </div>
    </div>
  );
};
