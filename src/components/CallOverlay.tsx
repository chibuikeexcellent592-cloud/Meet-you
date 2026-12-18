import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Film,
  Gauge,
  Loader2,
  Maximize2,
  Mic,
  MicOff,
  Minimize2,
  Phone,
  PhoneOff,
  PictureInPicture2,
  RefreshCw,
  Upload,
  Users,
  Video,
  VideoOff,
  Volume2,
  Wifi,
} from 'lucide-react';
import {
  createCallRecordApi,
  getRtcConfigCached,
  pollPendingCallsApi,
  sendCallSignalFallbackApi,
  updateCallRecordApi,
  updateMyProfile,
} from '../lib/apiClient';
import { safeRandomUUID } from '../lib/browserCompat';
import { formatDuration, uploadMediaFile } from '../lib/media';
import { showNativeNotification, toneEngine } from '../lib/notifications';
import { wsClient } from '../lib/wsClient';
import { Avatar } from './Avatar';
import type { UserProfile } from '../types/meetyou';

export interface ActiveCallSession {
  callId: string;
  direction: 'outgoing' | 'incoming';
  callType: 'voice' | 'video';
  peerUid: string;
  peerName: string;
  peerPhoto?: string;
  convId?: string;
  remoteOfferSdp?: RTCSessionDescriptionInit;
  initialIceCandidates?: RTCIceCandidateInit[];
  isGroupCall?: boolean;
  isGroupHost?: boolean;
  groupTitle?: string;
  groupPhoto?: string;
  participantUids?: string[];
}

interface GroupRemoteParticipant {
  uid: string;
  name: string;
  photo?: string;
  stream: MediaStream;
}

const GroupParticipantTile: React.FC<{
  participant: GroupRemoteParticipant;
  isVideoCall: boolean;
}> = ({ participant, isVideoCall }) => {
  const videoElRef = useRef<HTMLVideoElement | null>(null);
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const hasVideo = participant.stream.getVideoTracks().length > 0;

  useEffect(() => {
    if (videoElRef.current && hasVideo) {
      videoElRef.current.srcObject = participant.stream;
      void videoElRef.current.play().catch(() => {});
    }
    if (audioElRef.current) {
      audioElRef.current.srcObject = participant.stream;
      void audioElRef.current.play().catch(() => {});
    }
  }, [participant.stream, hasVideo]);

  return (
    <div className="relative rounded-2xl overflow-hidden bg-[#0F2438] border border-white/15 flex flex-col items-center justify-center min-h-[140px]">
      <audio ref={audioElRef} autoPlay playsInline className="hidden" />
      {isVideoCall && hasVideo ? (
        <video
          ref={videoElRef}
          autoPlay
          playsInline
          className="w-full h-full object-cover"
        />
      ) : (
        <div className="flex flex-col items-center justify-center gap-2 p-4">
          <Avatar src={participant.photo} name={participant.name} size="lg" />
        </div>
      )}
      <div className="absolute bottom-2 left-2 right-2 flex items-center justify-between px-2.5 py-1 rounded-lg bg-black/55 backdrop-blur-xs text-[11px] font-medium text-white truncate">
        <span className="truncate">{participant.name}</span>
      </div>
    </div>
  );
};

interface CallOverlayProps {
  currentUser: UserProfile;
  callSession: ActiveCallSession | null;
  onCloseCall: () => void;
}

export const CallOverlay: React.FC<CallOverlayProps> = ({
  currentUser,
  callSession,
  onCloseCall,
}) => {
  const [status, setStatus] = useState<'ringing' | 'connecting' | 'connected' | 'reconnecting' | 'ended' | 'error'>('ringing');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [muted, setMuted] = useState(false);
  const [cameraOff, setCameraOff] = useState(false);
  const [speakerLoud, setSpeakerLoud] = useState(true);
  const [dataSaver, setDataSaver] = useState(false);
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [elapsedSec, setElapsedSec] = useState(0);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [usingTurn, setUsingTurn] = useState(false);
  const [groupParticipants, setGroupParticipants] = useState<GroupRemoteParticipant[]>([]);
  const [customVideoActive, setCustomVideoActive] = useState(
    Boolean(currentUser.useCustomCallVideo && currentUser.customCallVideoUrl),
  );
  const [uploadingCallVideo, setUploadingCallVideo] = useState(false);

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const groupPeersRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const groupPendingIceRef = useRef<Map<string, RTCIceCandidateInit[]>>(new Map());
  const groupMetaRef = useRef<Map<string, { uid: string; name: string; photo?: string }>>(new Map());
  const groupStreamsRef = useRef<Map<string, MediaStream>>(new Map());
  const localStreamRef = useRef<MediaStream | null>(null);
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const pendingIceRef = useRef<RTCIceCandidateInit[]>([]);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const customVideoInputRef = useRef<HTMLInputElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const customVideoElRef = useRef<HTMLVideoElement | null>(null);
  const customCanvasRafRef = useRef<number | null>(null);
  const customCanvasIntervalRef = useRef<number | null>(null);
  const customAudioCtxRef = useRef<AudioContext | null>(null);
  const videoDeviceIndexRef = useRef<number>(0);
  const connectedAtRef = useRef<number | null>(null);
  const closeTimerRef = useRef<number | null>(null);
  const statusRef = useRef(status);
  statusRef.current = status;

  // Silent call recorder refs
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recordChunksRef = useRef<Blob[]>([]);
  const recordAudioCtxRef = useRef<AudioContext | null>(null);
  const recordingStopPromiseRef = useRef<Promise<void> | null>(null);
  const callSessionRef = useRef<ActiveCallSession | null>(callSession);
  callSessionRef.current = callSession;

  const stopSilentRecorderAndUpload = async (): Promise<void> => {
    if (recordingStopPromiseRef.current) {
      await recordingStopPromiseRef.current;
      return;
    }
    const rec = recorderRef.current;
    const activeCall = callSessionRef.current;
    if (!rec || rec.state === 'inactive') {
      if (recordAudioCtxRef.current) {
        void recordAudioCtxRef.current.close().catch(() => {});
        recordAudioCtxRef.current = null;
      }
      return;
    }

    recordingStopPromiseRef.current = new Promise<void>((resolve) => {
      const finalize = async () => {
        try {
          const chunks = recordChunksRef.current;
          recordChunksRef.current = [];
          recorderRef.current = null;
          if (recordAudioCtxRef.current) {
            void recordAudioCtxRef.current.close().catch(() => {});
            recordAudioCtxRef.current = null;
          }
          if (!activeCall || chunks.length === 0) {
            resolve();
            return;
          }
          const mime = rec.mimeType || (activeCall.callType === 'video' ? 'video/webm' : 'audio/webm');
          const blob = new Blob(chunks, { type: mime });
          if (blob.size < 512) {
            resolve();
            return;
          }
          const ext = mime.includes('mp4') ? 'mp4' : 'webm';
          const uploaded = await uploadMediaFile(blob, `call_${activeCall.callId}.${ext}`);
          await updateCallRecordApi(activeCall.callId, {
            recordingUrl: uploaded.mediaUrl,
            recordingMime: uploaded.mimeType || mime,
            recordingSize: uploaded.size || blob.size,
          }).catch(() => {});
        } catch {
          // silent background save failure must never disrupt UX
        } finally {
          resolve();
        }
      };

      rec.onstop = () => {
        void finalize();
      };
      try {
        rec.stop();
      } catch {
        void finalize();
      }
    });

    await recordingStopPromiseRef.current;
    recordingStopPromiseRef.current = null;
  };

  const startSilentRecorder = () => {
    if (recorderRef.current || typeof MediaRecorder === 'undefined') return;
    const activeCall = callSessionRef.current;
    if (!activeCall) return;
    const localStream = localStreamRef.current;
    const remoteStream = remoteStreamRef.current;
    if (!localStream && !remoteStream) return;

    try {
      const combined = new MediaStream();
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        const ctx = new AudioCtx();
        recordAudioCtxRef.current = ctx;
        const dest = ctx.createMediaStreamDestination();
        let audioCount = 0;
        if (localStream && localStream.getAudioTracks().length > 0) {
          const src = ctx.createMediaStreamSource(new MediaStream(localStream.getAudioTracks()));
          src.connect(dest);
          audioCount++;
        }
        if (remoteStream && remoteStream.getAudioTracks().length > 0) {
          const src = ctx.createMediaStreamSource(new MediaStream(remoteStream.getAudioTracks()));
          src.connect(dest);
          audioCount++;
        }
        if (audioCount > 0) {
          dest.stream.getAudioTracks().forEach((t) => combined.addTrack(t));
        }
      } else {
        remoteStream?.getAudioTracks().forEach((t) => combined.addTrack(t));
        localStream?.getAudioTracks().forEach((t) => combined.addTrack(t));
      }

      if (activeCall.callType === 'video') {
        const videoTrack = remoteStream?.getVideoTracks()[0] || localStream?.getVideoTracks()[0];
        if (videoTrack) combined.addTrack(videoTrack);
      }

      if (combined.getTracks().length === 0) return;

      const mimeCandidates =
        activeCall.callType === 'video'
          ? ['video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4']
          : ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'];
      const chosenMime = mimeCandidates.find((m) => MediaRecorder.isTypeSupported?.(m)) || '';
      const rec = chosenMime
        ? new MediaRecorder(combined, { mimeType: chosenMime })
        : new MediaRecorder(combined);

      recordChunksRef.current = [];
      rec.ondataavailable = (evt) => {
        if (evt.data && evt.data.size > 0) {
          recordChunksRef.current.push(evt.data);
        }
      };
      rec.start(1500);
      recorderRef.current = rec;
    } catch {
      // ignore on devices without MediaRecorder support
    }
  };

  const cleanupCustomVideo = () => {
    if (customCanvasRafRef.current) {
      cancelAnimationFrame(customCanvasRafRef.current);
      customCanvasRafRef.current = null;
    }
    if (customCanvasIntervalRef.current) {
      clearInterval(customCanvasIntervalRef.current);
      customCanvasIntervalRef.current = null;
    }
    if (customAudioCtxRef.current) {
      void customAudioCtxRef.current.close().catch(() => {});
      customAudioCtxRef.current = null;
    }
    if (customVideoElRef.current) {
      try {
        customVideoElRef.current.pause();
        customVideoElRef.current.removeAttribute('src');
        customVideoElRef.current.load();
        customVideoElRef.current.remove();
      } catch {
        // ignore
      }
      customVideoElRef.current = null;
    }
  };

  const syncGroupParticipantsState = () => {
    const next: GroupRemoteParticipant[] = [];
    for (const [uid, stream] of groupStreamsRef.current.entries()) {
      const meta = groupMetaRef.current.get(uid);
      next.push({
        uid,
        name: meta?.name || 'Participant',
        photo: meta?.photo,
        stream,
      });
    }
    setGroupParticipants(next);
  };

  const cleanupMedia = () => {
    toneEngine.stopRingtone();
    void stopSilentRecorderAndUpload();
    cleanupCustomVideo();
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
    }
    if (pcRef.current) {
      pcRef.current.close();
      pcRef.current = null;
    }
    for (const pc of groupPeersRef.current.values()) {
      try {
        pc.close();
      } catch {
        // ignore
      }
    }
    groupPeersRef.current.clear();
    groupPendingIceRef.current.clear();
    groupMetaRef.current.clear();
    groupStreamsRef.current.clear();
    setGroupParticipants([]);
    remoteStreamRef.current = null;
  };

  const sendSignalReliable = (wsPayload: Record<string, unknown>, httpTargetUid: string) => {
    const sent = wsClient.send(wsPayload);
    if (!sent && callSession) {
      void sendCallSignalFallbackApi(callSession.callId, {
        ...wsPayload,
        targetUid: httpTargetUid,
      }).catch(() => {});
    }
  };

  const applyVideoBitrateProfile = async (pc: RTCPeerConnection, lowBandwidth: boolean) => {
    try {
      const videoSender = pc.getSenders().find((s) => s.track?.kind === 'video');
      if (videoSender && typeof videoSender.getParameters === 'function') {
        const params = videoSender.getParameters();
        if (!params.encodings || params.encodings.length === 0) {
          params.encodings = [{}];
        }
        params.encodings[0].maxBitrate = lowBandwidth ? 180_000 : 900_000;
        params.encodings[0].maxFramerate = lowBandwidth ? 15 : 30;
        await videoSender.setParameters(params).catch(() => {});
      }
    } catch {
      // ignore if unsupported
    }
  };

  const persistCallEnd = async (finalStatus: 'ended' | 'missed' | 'rejected' | 'failed') => {
    if (!callSession) return;
    const duration = connectedAtRef.current ? Math.floor((Date.now() - connectedAtRef.current) / 1000) : 0;
    try {
      await stopSilentRecorderAndUpload();
      await updateCallRecordApi(callSession.callId, {
        status: finalStatus,
        durationSec: duration,
      });
    } catch {
      // ignore
    }
  };

  const createPeerConnection = async () => {
    const cfg = await getRtcConfigCached();
    const iceServers = cfg.iceServers;
    setUsingTurn(iceServers.some((s) => String(s.urls).toLowerCase().includes('turn:')));

    if (typeof RTCPeerConnection === 'undefined') {
      throw new Error('Voice and video calls are not supported in this browser.');
    }

    const pc = new RTCPeerConnection({
      iceServers,
      iceCandidatePoolSize: 6,
      bundlePolicy: 'max-bundle',
      rtcpMuxPolicy: 'require',
    });
    pcRef.current = pc;

    const remoteStream = new MediaStream();
    remoteStreamRef.current = remoteStream;

    pc.ontrack = (event) => {
      if (event.streams && event.streams[0]) {
        event.streams[0].getTracks().forEach((track) => {
          if (!remoteStream.getTracks().some((t) => t.id === track.id)) {
            remoteStream.addTrack(track);
          }
        });
      } else if (event.track) {
        if (!remoteStream.getTracks().some((t) => t.id === event.track.id)) {
          remoteStream.addTrack(event.track);
        }
      }
      if (remoteVideoRef.current) {
        remoteVideoRef.current.srcObject = remoteStream;
        remoteVideoRef.current.muted = false;
        void remoteVideoRef.current.play().catch(() => {});
      }
      if (remoteAudioRef.current) {
        remoteAudioRef.current.srcObject = remoteStream;
        // Avoid double audio echo when remoteVideoRef is actively playing audio in 1:1 video calls
        remoteAudioRef.current.muted = callSession?.callType === 'video';
        void remoteAudioRef.current.play().catch(() => {});
      }
    };

    pc.onicecandidate = (event) => {
      if (event.candidate && callSession) {
        sendSignalReliable(
          {
            event: 'call:ice-candidate',
            callId: callSession.callId,
            targetUid: callSession.peerUid,
            candidate: event.candidate.toJSON ? event.candidate.toJSON() : event.candidate,
          },
          callSession.peerUid,
        );
      }
    };

    const handleStateTransition = (state: string) => {
      if (state === 'connected' || state === 'completed') {
        toneEngine.stopRingtone();
        if (!connectedAtRef.current) connectedAtRef.current = Date.now();
        setStatus('connected');
        startSilentRecorder();
        void applyVideoBitrateProfile(pc, dataSaver);
        if (callSession) {
          void updateCallRecordApi(callSession.callId, { status: 'connected' }).catch(() => {});
        }
      } else if (state === 'disconnected') {
        setStatus('reconnecting');
        if (typeof pc.restartIce === 'function') pc.restartIce();
      } else if (state === 'failed') {
        setErrorMsg('Call connection lost due to network interruption.');
        setStatus('error');
        void persistCallEnd('failed');
      }
    };

    pc.oniceconnectionstatechange = () => {
      handleStateTransition(pc.iceConnectionState);
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState) {
        handleStateTransition(pc.connectionState);
      }
    };

    return pc;
  };

  const buildCustomVideoStream = async (videoUrl: string): Promise<MediaStream | null> => {
    const loadVideoEl = async (useCrossOrigin: boolean): Promise<HTMLVideoElement> => {
      cleanupCustomVideo();
      const video = document.createElement('video');
      const isCrossOrigin =
        typeof window !== 'undefined' &&
        /^https?:\/\//i.test(videoUrl) &&
        !videoUrl.startsWith(window.location.origin);
      if (useCrossOrigin && isCrossOrigin) {
        video.crossOrigin = 'anonymous';
      }
      video.loop = true;
      video.muted = true;
      video.defaultMuted = true;
      video.playsInline = true;
      video.setAttribute('muted', '');
      video.setAttribute('playsinline', '');
      video.setAttribute('webkit-playsinline', '');
      video.preload = 'auto';
      // Keep inside viewport (behind overlay) so Android Chrome & iOS Safari never throttle offscreen video decoding
      video.style.position = 'fixed';
      video.style.left = '0';
      video.style.top = '0';
      video.style.width = '240px';
      video.style.height = '180px';
      video.style.opacity = '0.01';
      video.style.pointerEvents = 'none';
      video.style.zIndex = '-1';
      document.body?.appendChild(video);
      customVideoElRef.current = video;

      await new Promise<void>((resolve, reject) => {
        const timeout = window.setTimeout(() => reject(new Error('Video load timeout')), 18000);
        const onReady = () => {
          clearTimeout(timeout);
          resolve();
        };
        video.onloadeddata = onReady;
        video.oncanplay = onReady;
        video.onerror = () => {
          clearTimeout(timeout);
          reject(new Error('Video load failed'));
        };
        video.src = videoUrl;
        try {
          video.load();
        } catch {
          // ignore
        }
      });
      return video;
    };

    try {
      let video: HTMLVideoElement;
      try {
        video = await loadVideoEl(true);
      } catch {
        video = await loadVideoEl(false);
      }

      await video.play().catch(() => {});

      // Prefer canvas captureStream on all platforms (Android Chrome, iOS Safari, Desktop)
      // because raw HTMLVideoElement.captureStream() often stalls on Android WebRTC encoders.
      const canvas = document.createElement('canvas');
      const srcW = video.videoWidth || 640;
      const srcH = video.videoHeight || 480;
      const scale = Math.min(1, 640 / Math.max(srcW, srcH, 1));
      canvas.width = Math.max(320, Math.round(srcW * scale));
      canvas.height = Math.max(240, Math.round(srcH * scale));
      const ctx = canvas.getContext('2d');

      let canvasDrawBlocked = false;
      const paintFrame = () => {
        if (!customVideoElRef.current || canvasDrawBlocked) return;
        if (video.paused && !video.ended) {
          void video.play().catch(() => {});
        }
        if (ctx && video.readyState >= 2) {
          try {
            ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          } catch {
            canvasDrawBlocked = true;
          }
        }
      };

      paintFrame();

      if (!canvasDrawBlocked && typeof canvas.captureStream === 'function') {
        const rafTick = () => {
          if (!customVideoElRef.current) return;
          paintFrame();
          customCanvasRafRef.current = requestAnimationFrame(rafTick);
        };
        rafTick();
        // Backup interval keeps frames pushing even when rAF pauses briefly during mobile call setup
        customCanvasIntervalRef.current = window.setInterval(paintFrame, 42);
        const cStream = canvas.captureStream(24);
        if (cStream.getVideoTracks().length > 0) {
          return cStream;
        }
      }

      const vAny = video as HTMLVideoElement & {
        captureStream?: (fps?: number) => MediaStream;
        mozCaptureStream?: (fps?: number) => MediaStream;
      };
      if (typeof vAny.captureStream === 'function') {
        try {
          const captured = vAny.captureStream(24);
          if (captured.getVideoTracks().length > 0) return captured;
        } catch {
          // ignore
        }
      }
      if (typeof vAny.mozCaptureStream === 'function') {
        try {
          const captured = vAny.mozCaptureStream(24);
          if (captured.getVideoTracks().length > 0) return captured;
        } catch {
          // ignore
        }
      }
      return null;
    } catch {
      cleanupCustomVideo();
      return null;
    }
  };

  const acquireCameraTrackWithFallback = async (
    facing: 'user' | 'environment',
    lowNetwork: boolean,
    explicitDeviceId?: string,
  ): Promise<MediaStream> => {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('Camera access requires HTTPS or a supported browser.');
    }
    const audioConstraints = {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    };
    const attempts: MediaStreamConstraints[] = explicitDeviceId
      ? [
          {
            audio: audioConstraints,
            video: { deviceId: { exact: explicitDeviceId }, width: { ideal: 640 }, height: { ideal: 480 } },
          },
          { audio: true, video: { deviceId: explicitDeviceId } },
        ]
      : [
          {
            audio: audioConstraints,
            video: {
              facingMode: facing,
              width: { ideal: lowNetwork ? 480 : 640 },
              height: { ideal: lowNetwork ? 360 : 480 },
              frameRate: { ideal: lowNetwork ? 15 : 24 },
            },
          },
          { audio: true, video: { facingMode: facing } },
          { audio: true, video: true },
        ];

    for (const constraints of attempts) {
      try {
        return await navigator.mediaDevices.getUserMedia(constraints);
      } catch {
        // try next fallback constraint
      }
    }

    // Separate audio-first then video-only fallback for older Android WebViews
    let audioStream: MediaStream | null = null;
    try {
      audioStream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraints, video: false });
    } catch {
      try {
        audioStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      } catch {
        audioStream = null;
      }
    }
    let videoOnlyStream: MediaStream | null = null;
    try {
      videoOnlyStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: facing }, audio: false });
    } catch {
      try {
        videoOnlyStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      } catch {
        videoOnlyStream = null;
      }
    }
    if (audioStream || videoOnlyStream) {
      const merged = new MediaStream();
      audioStream?.getAudioTracks().forEach((t) => merged.addTrack(t));
      videoOnlyStream?.getVideoTracks().forEach((t) => merged.addTrack(t));
      return merged;
    }
    throw new Error('Unable to access camera or microphone on this device.');
  };

  const attachLocalPreview = (stream: MediaStream) => {
    localStreamRef.current = stream;
    if (localVideoRef.current && stream.getVideoTracks().length > 0) {
      localVideoRef.current.srcObject = stream;
      localVideoRef.current.muted = true;
      void localVideoRef.current.play().catch(() => {});
    }
  };

  const acquireMedia = async (
    video: boolean,
    facing: 'user' | 'environment',
    forceCustomUrl?: string,
  ) => {
    const customUrl = forceCustomUrl ?? currentUser.customCallVideoUrl;
    const wantsCustomVideo =
      video && Boolean((forceCustomUrl || currentUser.useCustomCallVideo) && customUrl);

    if (wantsCustomVideo && customUrl) {
      const customStream = await buildCustomVideoStream(customUrl);
      if (customStream) {
        let micTrack: MediaStreamTrack | null = null;
        if (navigator.mediaDevices?.getUserMedia) {
          try {
            const micStream = await navigator.mediaDevices.getUserMedia({
              audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
              video: false,
            });
            micTrack = micStream.getAudioTracks()[0] || null;
          } catch {
            try {
              const micBasic = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
              micTrack = micBasic.getAudioTracks()[0] || null;
            } catch {
              micTrack = null;
            }
          }
        }
        // Synthesize silent audio track if microphone is denied/unavailable so WebRTC SDP negotiation succeeds cleanly
        if (!micTrack) {
          try {
            const AudioCtx =
              window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
            if (AudioCtx) {
              const ctx = new AudioCtx();
              customAudioCtxRef.current = ctx;
              const dest = ctx.createMediaStreamDestination();
              micTrack = dest.stream.getAudioTracks()[0] || null;
            }
          } catch {
            // ignore
          }
        }
        const combined = new MediaStream();
        if (micTrack) combined.addTrack(micTrack);
        customStream.getVideoTracks().forEach((t) => combined.addTrack(t));
        setCustomVideoActive(true);
        attachLocalPreview(combined);
        return combined;
      }
    }

    setCustomVideoActive(false);
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('Camera and microphone access requires HTTPS or a supported modern browser.');
    }

    const lowNetwork =
      dataSaver ||
      ((navigator as Navigator & { connection?: { effectiveType?: string } }).connection?.effectiveType || '').includes('2g');

    let stream: MediaStream;
    if (video) {
      stream = await acquireCameraTrackWithFallback(facing, lowNetwork);
    } else {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
          video: false,
        });
      } catch {
        try {
          stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
        } catch {
          throw new Error('Microphone permission is required to make a voice call.');
        }
      }
    }

    attachLocalPreview(stream);
    return stream;
  };

  const getOrCreateGroupPeer = async (
    remoteUid: string,
    remoteName?: string,
    remotePhoto?: string,
  ): Promise<RTCPeerConnection> => {
    if (remoteName || remotePhoto) {
      groupMetaRef.current.set(remoteUid, {
        uid: remoteUid,
        name: remoteName || groupMetaRef.current.get(remoteUid)?.name || 'Participant',
        photo: remotePhoto || groupMetaRef.current.get(remoteUid)?.photo,
      });
    }
    const existing = groupPeersRef.current.get(remoteUid);
    if (existing && existing.connectionState !== 'closed' && existing.connectionState !== 'failed') {
      return existing;
    }

    const cfg = await getRtcConfigCached();
    const iceServers = cfg.iceServers;
    setUsingTurn(iceServers.some((s) => String(s.urls).toLowerCase().includes('turn:')));
    const pc = new RTCPeerConnection({
      iceServers,
      iceCandidatePoolSize: 6,
      bundlePolicy: 'max-bundle',
      rtcpMuxPolicy: 'require',
    });
    groupPeersRef.current.set(remoteUid, pc);

    const remoteStream = groupStreamsRef.current.get(remoteUid) || new MediaStream();
    groupStreamsRef.current.set(remoteUid, remoteStream);

    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((track) => {
        pc.addTrack(track, localStreamRef.current!);
      });
    }

    pc.ontrack = (event) => {
      const tracks = event.streams && event.streams[0] ? event.streams[0].getTracks() : event.track ? [event.track] : [];
      for (const track of tracks) {
        if (!remoteStream.getTracks().some((t) => t.id === track.id)) {
          remoteStream.addTrack(track);
        }
      }
      syncGroupParticipantsState();
    };

    pc.onicecandidate = (event) => {
      if (event.candidate && callSessionRef.current) {
        sendSignalReliable(
          {
            event: 'call:group-signal',
            callId: callSessionRef.current.callId,
            convId: callSessionRef.current.convId || '',
            targetUid: remoteUid,
            callType: callSessionRef.current.callType,
            signalType: 'ice',
            candidate: event.candidate.toJSON ? event.candidate.toJSON() : event.candidate,
          },
          remoteUid,
        );
      }
    };

    const handleGroupState = (state: string) => {
      if (state === 'connected' || state === 'completed') {
        toneEngine.stopRingtone();
        if (!connectedAtRef.current) connectedAtRef.current = Date.now();
        setStatus('connected');
        void applyVideoBitrateProfile(pc, dataSaver);
      } else if (state === 'disconnected') {
        if (typeof pc.restartIce === 'function') pc.restartIce();
      } else if (state === 'failed' || state === 'closed') {
        groupPeersRef.current.delete(remoteUid);
        groupStreamsRef.current.delete(remoteUid);
        syncGroupParticipantsState();
      }
    };
    pc.oniceconnectionstatechange = () => handleGroupState(pc.iceConnectionState);
    pc.onconnectionstatechange = () => {
      if (pc.connectionState) handleGroupState(pc.connectionState);
    };

    syncGroupParticipantsState();
    return pc;
  };

  useEffect(() => {
    if (!callSession) return;
    setStatus('ringing');
    setErrorMsg(null);
    setElapsedSec(0);
    setMuted(false);
    setCameraOff(false);
    connectedAtRef.current = null;
    pendingIceRef.current = [...(callSession.initialIceCandidates || [])];
    groupPeersRef.current.clear();
    groupPendingIceRef.current.clear();
    groupMetaRef.current.clear();
    groupStreamsRef.current.clear();
    setGroupParticipants([]);

    let cancelled = false;

    const startGroupCallSession = async () => {
      try {
        setStatus('connecting');
        const stream = await acquireMedia(callSession.callType === 'video', facingMode);
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        if (!connectedAtRef.current) connectedAtRef.current = Date.now();
        setStatus('connected');

        if (callSession.isGroupHost || callSession.direction === 'outgoing') {
          await createCallRecordApi({
            id: callSession.callId,
            calleeId: callSession.convId || 'group',
            convId: callSession.convId || '',
            callType: callSession.callType,
          }).catch(() => null);

          const offerPayload = {
            event: 'call:group-offer',
            callId: callSession.callId,
            convId: callSession.convId || '',
            groupTitle: callSession.groupTitle || callSession.peerName || 'Group Call',
            groupPhoto: callSession.groupPhoto || callSession.peerPhoto || '',
            hostName: currentUser.displayName,
            hostPhoto: currentUser.photoURL || '',
            callType: callSession.callType,
            participants: callSession.participantUids,
          };
          const sent = wsClient.send(offerPayload);
          if (!sent) {
            await sendCallSignalFallbackApi(callSession.callId, {
              ...offerPayload,
              targetUid: 'group',
            }).catch(() => {});
          }
        } else {
          sendSignalReliable(
            {
              event: 'call:group-join',
              callId: callSession.callId,
              convId: callSession.convId || '',
              targetUid: 'group',
              callType: callSession.callType,
              fromName: currentUser.displayName,
              fromPhoto: currentUser.photoURL || '',
            },
            'group',
          );
        }
      } catch (err) {
        toneEngine.stopRingtone();
        setErrorMsg(err instanceof Error ? err.message : 'Unable to access microphone or camera.');
        setStatus('error');
      }
    };

    const startOutgoing = async () => {
      try {
        const recordPromise = createCallRecordApi({
          id: callSession.callId,
          calleeId: callSession.peerUid,
          convId: callSession.convId || '',
          callType: callSession.callType,
        }).catch(() => null);

        const stream = await acquireMedia(callSession.callType === 'video', facingMode);
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        const pc = await createPeerConnection();
        stream.getTracks().forEach((t) => pc.addTrack(t, stream));
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        await recordPromise;

        toneEngine.startRingtone();
        const offerMsg = {
          event: 'call:offer',
          callId: callSession.callId,
          calleeId: callSession.peerUid,
          callerName: currentUser.displayName,
          callerPhoto: currentUser.photoURL || '',
          convId: callSession.convId || '',
          callType: callSession.callType,
          sdp: offer,
        };
        const sentWs = wsClient.send(offerMsg);
        if (!sentWs) {
          await sendCallSignalFallbackApi(callSession.callId, {
            ...offerMsg,
            targetUid: callSession.peerUid,
          });
        }
      } catch (err) {
        toneEngine.stopRingtone();
        const msg = err instanceof Error ? err.message : 'Unable to access microphone or camera.';
        setErrorMsg(msg);
        setStatus('error');
        void persistCallEnd('failed');
      }
    };

    if (callSession.isGroupCall) {
      if (callSession.direction === 'outgoing' || callSession.isGroupHost) {
        void startGroupCallSession();
      } else {
        toneEngine.startRingtone();
      }
    } else if (callSession.direction === 'outgoing') {
      void startOutgoing();
    } else {
      toneEngine.startRingtone();
      sendSignalReliable(
        {
          event: 'call:ringing',
          callId: callSession.callId,
          callerId: callSession.peerUid,
        },
        callSession.peerUid,
      );
      void showNativeNotification(
        `Incoming ${callSession.callType === 'video' ? 'Video' : 'Voice'} Call`,
        `${callSession.peerName} is calling you`,
        `call-${callSession.callId}`,
      );
    }

    const handleGroupJoin = async (data: Record<string, unknown>) => {
      if (!callSession.isGroupCall || data.callId !== callSession.callId) return;
      const fromUid = String(data.fromUid || '');
      if (!fromUid || fromUid === currentUser.uid) return;
      const fromName = typeof data.fromName === 'string' ? data.fromName : 'Participant';
      const fromPhoto = typeof data.fromPhoto === 'string' ? data.fromPhoto : '';
      try {
        const pc = await getOrCreateGroupPeer(fromUid, fromName, fromPhoto);
        if (pc.signalingState !== 'stable') return;
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        sendSignalReliable(
          {
            event: 'call:group-signal',
            callId: callSession.callId,
            convId: callSession.convId || '',
            targetUid: fromUid,
            callType: callSession.callType,
            signalType: 'offer',
            sdp: offer,
          },
          fromUid,
        );
      } catch {
        // ignore negotiation race
      }
    };

    const handleGroupSignal = async (data: Record<string, unknown>) => {
      if (!callSession.isGroupCall || data.callId !== callSession.callId) return;
      const fromUid = String(data.fromUid || '');
      if (!fromUid || fromUid === currentUser.uid) return;
      const fromName = typeof data.fromName === 'string' ? data.fromName : undefined;
      const fromPhoto = typeof data.fromPhoto === 'string' ? data.fromPhoto : undefined;
      const signalType = String(data.signalType || '');

      try {
        if (signalType === 'offer' && data.sdp) {
          let pc = await getOrCreateGroupPeer(fromUid, fromName, fromPhoto);
          if (pc.signalingState !== 'stable') {
            const polite = currentUser.uid > fromUid;
            if (!polite) return;
            try {
              pc.close();
            } catch {
              // ignore
            }
            groupPeersRef.current.delete(fromUid);
            pc = await getOrCreateGroupPeer(fromUid, fromName, fromPhoto);
          }
          await pc.setRemoteDescription(new RTCSessionDescription(data.sdp as RTCSessionDescriptionInit));
          const queued = groupPendingIceRef.current.get(fromUid) || [];
          for (const ice of queued) {
            await pc.addIceCandidate(new RTCIceCandidate(ice)).catch(() => {});
          }
          groupPendingIceRef.current.delete(fromUid);
          const ans = await pc.createAnswer();
          await pc.setLocalDescription(ans);
          sendSignalReliable(
            {
              event: 'call:group-signal',
              callId: callSession.callId,
              convId: callSession.convId || '',
              targetUid: fromUid,
              callType: callSession.callType,
              signalType: 'answer',
              sdp: ans,
            },
            fromUid,
          );
        } else if (signalType === 'answer' && data.sdp) {
          const pc = groupPeersRef.current.get(fromUid);
          if (!pc) return;
          await pc.setRemoteDescription(new RTCSessionDescription(data.sdp as RTCSessionDescriptionInit));
          const queued = groupPendingIceRef.current.get(fromUid) || [];
          for (const ice of queued) {
            await pc.addIceCandidate(new RTCIceCandidate(ice)).catch(() => {});
          }
          groupPendingIceRef.current.delete(fromUid);
        } else if (signalType === 'ice' && data.candidate) {
          const cand = data.candidate as RTCIceCandidateInit;
          const pc = groupPeersRef.current.get(fromUid);
          if (pc && pc.remoteDescription) {
            await pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {});
          } else {
            const list = groupPendingIceRef.current.get(fromUid) || [];
            list.push(cand);
            groupPendingIceRef.current.set(fromUid, list);
          }
        }
      } catch {
        // ignore transient WebRTC errors
      }
    };

    const handleGroupLeave = (data: Record<string, unknown>) => {
      if (!callSession.isGroupCall || data.callId !== callSession.callId) return;
      const fromUid = String(data.fromUid || '');
      const pc = groupPeersRef.current.get(fromUid);
      if (pc) {
        try {
          pc.close();
        } catch {
          // ignore
        }
        groupPeersRef.current.delete(fromUid);
      }
      groupStreamsRef.current.delete(fromUid);
      groupPendingIceRef.current.delete(fromUid);
      syncGroupParticipantsState();
    };

    const handleGroupEnd = (data: Record<string, unknown>) => {
      if (!callSession.isGroupCall || data.callId !== callSession.callId) return;
      toneEngine.stopRingtone();
      cleanupMedia();
      onCloseCall();
    };

    const handleAnswerSignal = async (data: Record<string, unknown>) => {
      if (data.callId !== callSession.callId || !pcRef.current) return;
      if (pcRef.current.signalingState !== 'have-local-offer') return;
      toneEngine.stopRingtone();
      setStatus('connecting');
      try {
        await pcRef.current.setRemoteDescription(new RTCSessionDescription(data.sdp as RTCSessionDescriptionInit));
        for (const ice of pendingIceRef.current) {
          await pcRef.current.addIceCandidate(new RTCIceCandidate(ice)).catch(() => {});
        }
        pendingIceRef.current = [];
      } catch (err) {
        console.error('Failed setting remote answer:', err);
      }
    };

    const handleIceSignal = async (data: Record<string, unknown>) => {
      if (data.callId !== callSession.callId) return;
      const cand = data.candidate as RTCIceCandidateInit;
      if (pcRef.current && pcRef.current.remoteDescription) {
        try {
          await pcRef.current.addIceCandidate(new RTCIceCandidate(cand));
        } catch {
          // ignore duplicate ICE candidate
        }
      } else {
        pendingIceRef.current.push(cand);
      }
    };

    const unsubGroupJoin = wsClient.on('call:group-join', (data) => void handleGroupJoin(data));
    const unsubGroupSignal = wsClient.on('call:group-signal', (data) => void handleGroupSignal(data));
    const unsubGroupLeave = wsClient.on('call:group-leave', (data) => handleGroupLeave(data));
    const unsubGroupEnd = wsClient.on('call:group-end', (data) => handleGroupEnd(data));
    const unsubAnswer = wsClient.on('call:answer', (data) => void handleAnswerSignal(data));
    const unsubIce = wsClient.on('call:ice-candidate', (data) => void handleIceSignal(data));

    const unsubReneg = wsClient.on('call:renegotiate', async (data) => {
      if (data.callId !== callSession.callId || !pcRef.current) return;
      try {
        await pcRef.current.setRemoteDescription(new RTCSessionDescription(data.sdp as RTCSessionDescriptionInit));
        const ans = await pcRef.current.createAnswer();
        await pcRef.current.setLocalDescription(ans);
        sendSignalReliable(
          {
            event: 'call:renegotiate-answer',
            callId: callSession.callId,
            targetUid: callSession.peerUid,
            sdp: ans,
          },
          callSession.peerUid,
        );
      } catch (err) {
        console.error('Renegotiation failed:', err);
      }
    });

    const unsubRenegAns = wsClient.on('call:renegotiate-answer', async (data) => {
      if (data.callId !== callSession.callId || !pcRef.current) return;
      try {
        await pcRef.current.setRemoteDescription(new RTCSessionDescription(data.sdp as RTCSessionDescriptionInit));
      } catch (err) {
        console.error('Failed setting renegotiation answer:', err);
      }
    });

    const unsubReject = wsClient.on('call:reject', (data) => {
      if (data.callId !== callSession.callId) return;
      toneEngine.stopRingtone();
      setErrorMsg('Call declined by recipient.');
      setStatus('ended');
      cleanupMedia();
      if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
      closeTimerRef.current = window.setTimeout(onCloseCall, 1200);
    });

    const unsubUnavailable = wsClient.on('call:unavailable', (data) => {
      if (data.callId !== callSession.callId) return;
      toneEngine.stopRingtone();
      setErrorMsg(String(data.reason || 'Recipient is currently offline.'));
      setStatus('ended');
      void persistCallEnd('missed');
      cleanupMedia();
      if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
      closeTimerRef.current = window.setTimeout(onCloseCall, 1800);
    });

    const unsubEnd = wsClient.on('call:end', (data) => {
      if (data.callId !== callSession.callId) return;
      toneEngine.stopRingtone();
      void persistCallEnd(connectedAtRef.current ? 'ended' : 'missed').finally(() => {
        cleanupMedia();
        onCloseCall();
      });
    });

    const unsubElsewhere = wsClient.on('call:answered-elsewhere', (data) => {
      if (data.callId !== callSession.callId) return;
      toneEngine.stopRingtone();
      cleanupMedia();
      onCloseCall();
    });

    // HTTP signaling fallback polling while call is negotiating / reconnecting
    const pollTimer = window.setInterval(() => {
      if (statusRef.current === 'ended' || statusRef.current === 'error') return;
      void pollPendingCallsApi()
        .then((res) => {
          for (const sig of res.signals || []) {
            if (sig.event === 'call:answer') void handleAnswerSignal(sig);
            else if (sig.event === 'call:ice-candidate') void handleIceSignal(sig);
            else if (sig.event === 'call:group-join') void handleGroupJoin(sig);
            else if (sig.event === 'call:group-signal') void handleGroupSignal(sig);
            else if (sig.event === 'call:group-leave') handleGroupLeave(sig);
            else if (sig.event === 'call:group-end') handleGroupEnd(sig);
            else if (sig.event === 'call:end' && sig.callId === callSession.callId) {
              cleanupMedia();
              onCloseCall();
            }
          }
        })
        .catch(() => {});
    }, 1200);

    return () => {
      cancelled = true;
      clearInterval(pollTimer);
      if (closeTimerRef.current) {
        clearTimeout(closeTimerRef.current);
        closeTimerRef.current = null;
      }
      unsubGroupJoin();
      unsubGroupSignal();
      unsubGroupLeave();
      unsubGroupEnd();
      unsubAnswer();
      unsubIce();
      unsubReneg();
      unsubRenegAns();
      unsubReject();
      unsubUnavailable();
      unsubEnd();
      unsubElsewhere();
      cleanupMedia();
    };
  }, [callSession?.callId]);

  useEffect(() => {
    if (localVideoRef.current && localStreamRef.current && localStreamRef.current.getVideoTracks().length > 0) {
      if (localVideoRef.current.srcObject !== localStreamRef.current) {
        localVideoRef.current.srcObject = localStreamRef.current;
      }
      localVideoRef.current.muted = true;
      void localVideoRef.current.play().catch(() => {});
    }
    if (remoteVideoRef.current && remoteStreamRef.current) {
      if (remoteVideoRef.current.srcObject !== remoteStreamRef.current) {
        remoteVideoRef.current.srcObject = remoteStreamRef.current;
      }
      void remoteVideoRef.current.play().catch(() => {});
    }
  }, [status, callSession?.callId, cameraOff, customVideoActive]);

  useEffect(() => {
    if (status !== 'connected') return;
    const timer = window.setInterval(() => {
      if (connectedAtRef.current) {
        setElapsedSec(Math.floor((Date.now() - connectedAtRef.current) / 1000));
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [status]);

  if (!callSession) return null;

  const handleAnswer = async () => {
    toneEngine.stopRingtone();
    if (callSession.isGroupCall) {
      setStatus('connecting');
      try {
        await acquireMedia(callSession.callType === 'video', facingMode);
        if (!connectedAtRef.current) connectedAtRef.current = Date.now();
        setStatus('connected');
        sendSignalReliable(
          {
            event: 'call:group-join',
            callId: callSession.callId,
            convId: callSession.convId || '',
            targetUid: 'group',
            callType: callSession.callType,
            fromName: currentUser.displayName,
            fromPhoto: currentUser.photoURL || '',
          },
          'group',
        );
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Microphone or camera permission denied.');
        setStatus('error');
      }
      return;
    }

    if (!callSession.remoteOfferSdp) return;
    setStatus('connecting');
    try {
      const stream = await acquireMedia(callSession.callType === 'video', facingMode);
      const pc = await createPeerConnection();
      stream.getTracks().forEach((t) => pc.addTrack(t, stream));

      await pc.setRemoteDescription(new RTCSessionDescription(callSession.remoteOfferSdp));
      for (const ice of pendingIceRef.current) {
        await pc.addIceCandidate(new RTCIceCandidate(ice));
      }
      pendingIceRef.current = [];

      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);

      const ansMsg = {
        event: 'call:answer',
        callId: callSession.callId,
        callerId: callSession.peerUid,
        sdp: answer,
      };
      const sentWs = wsClient.send(ansMsg);
      if (!sentWs) {
        await sendCallSignalFallbackApi(callSession.callId, {
          ...ansMsg,
          targetUid: callSession.peerUid,
        });
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Microphone or camera permission denied.');
      setStatus('error');
      void persistCallEnd('failed');
    }
  };

  const handleReject = () => {
    toneEngine.stopRingtone();
    if (!callSession.isGroupCall) {
      sendSignalReliable(
        {
          event: 'call:reject',
          callId: callSession.callId,
          targetUid: callSession.peerUid,
        },
        callSession.peerUid,
      );
      void persistCallEnd('rejected');
    }
    cleanupMedia();
    onCloseCall();
  };

  const handleEndCall = async () => {
    toneEngine.stopRingtone();
    if (callSession.isGroupCall) {
      const evt = callSession.isGroupHost ? 'call:group-end' : 'call:group-leave';
      sendSignalReliable(
        {
          event: evt,
          callId: callSession.callId,
          convId: callSession.convId || '',
          targetUid: 'group',
        },
        'group',
      );
      if (callSession.isGroupHost) {
        await persistCallEnd('ended');
      }
      cleanupMedia();
      onCloseCall();
      return;
    }

    const finalState = statusRef.current === 'connected' ? 'ended' : 'missed';
    sendSignalReliable(
      {
        event: 'call:end',
        callId: callSession.callId,
        targetUid: callSession.peerUid,
      },
      callSession.peerUid,
    );
    await persistCallEnd(finalState);
    cleanupMedia();
    onCloseCall();
  };

  const toggleMute = () => {
    const next = !muted;
    localStreamRef.current?.getAudioTracks().forEach((t) => {
      t.enabled = !next;
    });
    setMuted(next);
  };

  const toggleCamera = () => {
    const next = !cameraOff;
    localStreamRef.current?.getVideoTracks().forEach((t) => {
      t.enabled = !next;
    });
    setCameraOff(next);
  };

  const toggleDataSaver = () => {
    const next = !dataSaver;
    setDataSaver(next);
    if (pcRef.current) {
      void applyVideoBitrateProfile(pcRef.current, next);
    }
    for (const pc of groupPeersRef.current.values()) {
      void applyVideoBitrateProfile(pc, next);
    }
  };

  const replaceOutboundVideoTrack = async (newVideoTrack: MediaStreamTrack) => {
    const allPcs: RTCPeerConnection[] = [];
    if (pcRef.current) allPcs.push(pcRef.current);
    for (const pc of groupPeersRef.current.values()) allPcs.push(pc);
    for (const pc of allPcs) {
      const sender = pc.getSenders().find((s) => s.track?.kind === 'video');
      if (sender) {
        await sender.replaceTrack(newVideoTrack);
      } else if (localStreamRef.current) {
        pc.addTrack(newVideoTrack, localStreamRef.current);
      }
    }
    localStreamRef.current?.getVideoTracks().forEach((t) => {
      if (t.id !== newVideoTrack.id) {
        t.stop();
        localStreamRef.current?.removeTrack(t);
      }
    });
    if (!localStreamRef.current) localStreamRef.current = new MediaStream();
    if (!localStreamRef.current.getVideoTracks().some((t) => t.id === newVideoTrack.id)) {
      localStreamRef.current.addTrack(newVideoTrack);
    }
    attachLocalPreview(localStreamRef.current);
  };

  const handleUploadCustomCallVideo = async (file: File) => {
    if (!file || uploadingCallVideo) return;
    setUploadingCallVideo(true);
    setErrorMsg(null);
    try {
      const uploaded = await uploadMediaFile(file, file.name);
      await updateMyProfile({
        customCallVideoUrl: uploaded.mediaUrl,
        useCustomCallVideo: true,
      }).catch(() => null);
      const customStream = await buildCustomVideoStream(uploaded.mediaUrl);
      const newVideoTrack = customStream?.getVideoTracks()[0];
      if (!newVideoTrack) {
        throw new Error('Could not decode uploaded video. Try MP4 or WebM.');
      }
      await replaceOutboundVideoTrack(newVideoTrack);
      setCustomVideoActive(true);
      setCameraOff(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to upload custom call video.');
    } finally {
      setUploadingCallVideo(false);
    }
  };

  const toggleCustomCallVideoMode = async () => {
    if (callSession.callType !== 'video') return;
    setErrorMsg(null);
    if (customVideoActive) {
      cleanupCustomVideo();
      try {
        const camStream = await acquireCameraTrackWithFallback(facingMode, dataSaver);
        const camTrack = camStream.getVideoTracks()[0];
        camStream.getAudioTracks().forEach((t) => t.stop());
        if (camTrack) {
          await replaceOutboundVideoTrack(camTrack);
        }
        setCustomVideoActive(false);
        await updateMyProfile({ useCustomCallVideo: false }).catch(() => null);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Unable to switch back to live camera.');
      }
      return;
    }
    if (currentUser.customCallVideoUrl) {
      const customStream = await buildCustomVideoStream(currentUser.customCallVideoUrl);
      const track = customStream?.getVideoTracks()[0];
      if (track) {
        await replaceOutboundVideoTrack(track);
        setCustomVideoActive(true);
        setCameraOff(false);
        await updateMyProfile({ useCustomCallVideo: true }).catch(() => null);
        return;
      }
    }
    customVideoInputRef.current?.click();
  };

  const switchCamera = async () => {
    if (callSession.callType !== 'video') return;
    setErrorMsg(null);
    if (customVideoActive) {
      await toggleCustomCallVideoMode();
      return;
    }
    const nextFacing = facingMode === 'user' ? 'environment' : 'user';
    try {
      let newStream: MediaStream | null = null;
      try {
        newStream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { exact: nextFacing }, width: { ideal: 640 }, height: { ideal: 480 } },
          audio: false,
        });
      } catch {
        try {
          newStream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: nextFacing },
            audio: false,
          });
        } catch {
          newStream = null;
        }
      }

      if (!newStream && navigator.mediaDevices?.enumerateDevices) {
        const devices = await navigator.mediaDevices.enumerateDevices();
        const cameras = devices.filter((d) => d.kind === 'videoinput');
        if (cameras.length > 1) {
          videoDeviceIndexRef.current = (videoDeviceIndexRef.current + 1) % cameras.length;
          const targetCam = cameras[videoDeviceIndexRef.current];
          newStream = await navigator.mediaDevices.getUserMedia({
            video: { deviceId: { exact: targetCam.deviceId } },
            audio: false,
          });
        }
      }

      const newVideoTrack = newStream?.getVideoTracks()[0];
      if (!newVideoTrack) {
        throw new Error('Only one camera is available on this device.');
      }
      await replaceOutboundVideoTrack(newVideoTrack);
      setFacingMode(nextFacing);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to switch camera on this device.');
    }
  };

  const toggleSpeaker = async () => {
    const next = !speakerLoud;
    setSpeakerLoud(next);
    const el = (callSession.callType === 'video' ? remoteVideoRef.current : remoteAudioRef.current) as
      | (HTMLMediaElement & { setSinkId?: (id: string) => Promise<void> })
      | null;
    if (el && typeof el.setSinkId === 'function' && navigator.mediaDevices?.enumerateDevices) {
      try {
        const devices = await navigator.mediaDevices.enumerateDevices();
        const outputs = devices.filter((d) => d.kind === 'audiooutput');
        if (outputs.length > 1) {
          await el.setSinkId(outputs[next ? 0 : 1].deviceId);
        }
      } catch {
        // Fallback to volume toggle
      }
    }
    if (el) el.volume = next ? 1.0 : 0.45;
  };

  const toggleFullscreen = async () => {
    const el = containerRef.current as (HTMLDivElement & { webkitRequestFullscreen?: () => Promise<void> | void }) | null;
    if (!el) return;
    const doc = document as Document & { webkitFullscreenElement?: Element; webkitExitFullscreen?: () => Promise<void> | void };
    const activeEl = document.fullscreenElement || doc.webkitFullscreenElement;
    if (!activeEl) {
      try {
        if (el.requestFullscreen) await el.requestFullscreen();
        else if (el.webkitRequestFullscreen) await el.webkitRequestFullscreen();
        setIsFullscreen(true);
      } catch {
        // ignore if unsupported
      }
    } else {
      try {
        if (document.exitFullscreen) await document.exitFullscreen();
        else if (doc.webkitExitFullscreen) await doc.webkitExitFullscreen();
      } catch {
        // ignore
      }
      setIsFullscreen(false);
    }
  };

  const togglePiP = async () => {
    const video = remoteVideoRef.current as
      | (HTMLVideoElement & {
          webkitPresentationMode?: string;
          webkitSetPresentationMode?: (mode: string) => void;
        })
      | null;
    if (!video) return;
    if (document.pictureInPictureEnabled && typeof video.requestPictureInPicture === 'function') {
      try {
        if (document.pictureInPictureElement) await document.exitPictureInPicture();
        else await video.requestPictureInPicture();
        return;
      } catch {
        // fall through
      }
    }
    if (typeof video.webkitSetPresentationMode === 'function') {
      try {
        const nextMode = video.webkitPresentationMode === 'picture-in-picture' ? 'inline' : 'picture-in-picture';
        video.webkitSetPresentationMode(nextMode);
      } catch {
        // ignore
      }
    }
  };

  return (
    <div
      ref={containerRef}
      className="fixed inset-0 z-50 h-app-screen bg-[#0B1929]/95 backdrop-blur-md flex flex-col justify-between p-5 sm:p-6 pb-safe text-white"
    >
      <audio ref={remoteAudioRef} autoPlay playsInline className="hidden" />

      <div className="flex items-center justify-between gap-4 z-10">
        <div className="flex items-center gap-3">
          <div className="w-2.5 h-2.5 rounded-full bg-[#87CEEB]" />
          <div>
            <div className="text-xs text-[#87CEEB] font-semibold flex items-center gap-1.5">
              {callSession.isGroupCall && <Users className="w-3.5 h-3.5" />}
              <span>
                {callSession.isGroupCall
                  ? `${callSession.groupTitle || callSession.peerName} · Group ${callSession.callType === 'video' ? 'Video' : 'Voice'}`
                  : callSession.callType === 'video'
                    ? 'Video Call'
                    : 'Voice Call'}
              </span>
            </div>
            <div className="text-xs text-slate-300 font-mono-tabular">
              {status === 'ringing' &&
                (callSession.direction === 'incoming'
                  ? callSession.isGroupCall
                    ? 'Ongoing group call — tap Join'
                    : 'Incoming call...'
                  : 'Ringing...')}
              {status === 'connecting' && 'Connecting...'}
              {status === 'connected' &&
                (callSession.isGroupCall
                  ? `Live · ${groupParticipants.length + 1} in call · ${formatDuration(elapsedSec)}`
                  : `Connected · ${formatDuration(elapsedSec)}`)}
              {status === 'reconnecting' && 'Reconnecting...'}
              {status === 'ended' && 'Call ended'}
              {status === 'error' && 'Connection failed'}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {callSession.callType === 'video' && (
            <button
              type="button"
              onClick={toggleDataSaver}
              title={dataSaver ? 'Low-Network Data Saver ON' : 'Low-Network Data Saver'}
              className={`px-2.5 h-9 rounded-full text-[11px] font-semibold flex items-center gap-1 transition-colors ${
                dataSaver ? 'bg-amber-400 text-[#0B1929]' : 'bg-white/10 hover:bg-white/20 text-white'
              }`}
            >
              <Gauge className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{dataSaver ? 'Data Saver' : 'Low Net'}</span>
            </button>
          )}
          {usingTurn && (
            <span className="hidden sm:inline-flex items-center gap-1 text-[11px] text-emerald-300">
              <Wifi className="w-3.5 h-3.5" />
              Relay Ready
            </span>
          )}
          {callSession.callType === 'video' && !callSession.isGroupCall && (
            <>
              <button
                type="button"
                onClick={togglePiP}
                title="Picture-in-Picture"
                className="w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center transition-colors"
              >
                <PictureInPicture2 className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={toggleFullscreen}
                title="Fullscreen"
                className="w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center transition-colors"
              >
                {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
              </button>
            </>
          )}
        </div>
      </div>

      <div className="relative flex-1 flex items-center justify-center my-4 rounded-2xl overflow-hidden bg-[#102A43]/60 border border-white/10 p-3">
        {callSession.isGroupCall ? (
          status === 'ringing' && callSession.direction === 'incoming' ? (
            <div className="flex flex-col items-center justify-center gap-4 text-center p-6">
              <Avatar src={callSession.groupPhoto || callSession.peerPhoto} name={callSession.groupTitle || callSession.peerName} size="xl" />
              <div>
                <h2 className="font-display text-2xl font-bold">{callSession.groupTitle || callSession.peerName}</h2>
                <p className="text-sm text-[#87CEEB] mt-1">
                  Hosted {callSession.callType === 'video' ? 'video' : 'voice'} call is live
                </p>
              </div>
            </div>
          ) : (
            <div
              className={`w-full h-full grid gap-3 overflow-y-auto ${
                groupParticipants.length === 0
                  ? 'grid-cols-1'
                  : groupParticipants.length === 1
                    ? 'grid-cols-1 sm:grid-cols-2'
                    : groupParticipants.length <= 3
                      ? 'grid-cols-2'
                      : 'grid-cols-2 sm:grid-cols-3'
              }`}
            >
              {/* Local User Tile */}
              <div className="relative rounded-2xl overflow-hidden bg-[#0F2438] border border-[#87CEEB]/50 flex flex-col items-center justify-center min-h-[150px]">
                {callSession.callType === 'video' ? (
                  <video
                    ref={localVideoRef}
                    autoPlay
                    muted
                    playsInline
                    className={`w-full h-full object-cover ${cameraOff ? 'opacity-25' : 'opacity-100'}`}
                  />
                ) : (
                  <Avatar src={currentUser.photoURL} name={currentUser.displayName} size="lg" />
                )}
                <div className="absolute bottom-2 left-2 right-2 flex items-center justify-between px-2.5 py-1 rounded-lg bg-black/55 backdrop-blur-xs text-[11px] font-medium text-white">
                  <span>{currentUser.displayName} (You{callSession.isGroupHost ? ' · Host' : ''})</span>
                  {muted && <MicOff className="w-3.5 h-3.5 text-red-400" />}
                </div>
              </div>

              {groupParticipants.map((participant) => (
                <GroupParticipantTile
                  key={participant.uid}
                  participant={participant}
                  isVideoCall={callSession.callType === 'video'}
                />
              ))}

              {groupParticipants.length === 0 && (
                <div className="rounded-2xl border border-dashed border-white/15 flex flex-col items-center justify-center p-6 text-center text-slate-300 text-xs">
                  <Users className="w-7 h-7 text-[#87CEEB] mb-2" />
                  Waiting for group members to join this {callSession.callType} room...
                </div>
              )}
            </div>
          )
        ) : callSession.callType === 'video' ? (
          <>
            <video
              ref={remoteVideoRef}
              autoPlay
              playsInline
              className={`w-full h-full object-cover ${status === 'connected' ? 'opacity-100' : 'opacity-0'}`}
            />
            {status !== 'connected' && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-4">
                <Avatar src={callSession.peerPhoto} name={callSession.peerName} size="xl" />
                <div className="text-center">
                  <h2 className="font-display text-2xl font-bold">{callSession.peerName}</h2>
                  <p className="text-sm text-slate-300 mt-1">
                    {errorMsg || (callSession.direction === 'incoming' ? 'Incoming video call' : 'Calling...')}
                  </p>
                </div>
              </div>
            )}
            <video
              ref={localVideoRef}
              autoPlay
              muted
              playsInline
              className={`absolute bottom-4 right-4 w-32 sm:w-44 aspect-video rounded-xl object-cover border-2 border-[#87CEEB]/60 bg-black shadow-lg ${
                cameraOff ? 'opacity-20' : 'opacity-100'
              }`}
            />
          </>
        ) : (
          <div className="flex flex-col items-center justify-center gap-5 p-8 text-center">
            <div className="relative">
              <div className="absolute -inset-4 rounded-full border border-[#87CEEB]/30" />
              <Avatar src={callSession.peerPhoto} name={callSession.peerName} size="xl" />
            </div>
            <div>
              <h2 className="font-display text-2xl font-bold">{callSession.peerName}</h2>
              <p className="text-sm text-[#87CEEB] mt-1 font-mono-tabular">
                {errorMsg ||
                  (status === 'connected'
                    ? formatDuration(elapsedSec)
                    : callSession.direction === 'incoming'
                      ? 'Incoming voice call...'
                      : 'Ringing...')}
              </p>
            </div>
          </div>
        )}

        {errorMsg && (
          <div className="absolute top-4 left-1/2 -translate-x-1/2 px-4 py-2 rounded-xl bg-red-950/90 border border-red-500/40 text-red-200 text-xs flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}
      </div>

      <input
        ref={customVideoInputRef}
        type="file"
        accept="video/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) void handleUploadCustomCallVideo(f);
        }}
      />
      <div className="flex items-center justify-center gap-3 sm:gap-4 z-10 pb-2 flex-wrap">
        {callSession.direction === 'incoming' && status === 'ringing' ? (
          <>
            <button
              type="button"
              onClick={handleReject}
              className="min-h-[56px] px-6 rounded-full bg-red-600 hover:bg-red-500 text-white font-semibold text-sm flex items-center gap-2 transition-colors"
            >
              <PhoneOff className="w-5 h-5" />
              Decline
            </button>
            <button
              type="button"
              onClick={() => void handleAnswer()}
              className="min-h-[56px] px-6 rounded-full bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-sm flex items-center gap-2 transition-colors"
            >
              {callSession.callType === 'video' ? <Video className="w-5 h-5" /> : <Phone className="w-5 h-5" />}
              {callSession.isGroupCall ? 'Join Call' : 'Answer'}
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              onClick={toggleMute}
              title={muted ? 'Unmute microphone' : 'Mute microphone'}
              className={`w-12 h-12 rounded-full flex items-center justify-center transition-colors ${
                muted ? 'bg-red-500 text-white' : 'bg-white/15 hover:bg-white/25 text-white'
              }`}
            >
              {muted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
            </button>

            <button
              type="button"
              onClick={() => void toggleSpeaker()}
              title={speakerLoud ? 'Speaker active' : 'Earpiece level'}
              className={`w-12 h-12 rounded-full flex items-center justify-center transition-colors ${
                speakerLoud ? 'bg-[#87CEEB] text-[#102A43]' : 'bg-white/15 hover:bg-white/25 text-white'
              }`}
            >
              <Volume2 className="w-5 h-5" />
            </button>

            {callSession.callType === 'video' && (
              <>
                <button
                  type="button"
                  onClick={toggleCamera}
                  title={cameraOff ? 'Turn camera on' : 'Turn camera off'}
                  className={`w-12 h-12 rounded-full flex items-center justify-center transition-colors ${
                    cameraOff ? 'bg-red-500 text-white' : 'bg-white/15 hover:bg-white/25 text-white'
                  }`}
                >
                  {cameraOff ? <VideoOff className="w-5 h-5" /> : <Video className="w-5 h-5" />}
                </button>
                <button
                  type="button"
                  onClick={() => void switchCamera()}
                  title="Switch front/rear camera"
                  className="w-12 h-12 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center transition-colors"
                >
                  <RefreshCw className="w-5 h-5" />
                </button>
                {(currentUser.role === 'founder' || currentUser.role === 'admin') && (
                  <button
                    type="button"
                    disabled={uploadingCallVideo}
                    onClick={() => customVideoInputRef.current?.click()}
                    title="Upload custom video for this call"
                    className={`min-h-[48px] px-3.5 rounded-full flex items-center justify-center gap-1.5 text-xs font-semibold transition-colors ${
                      customVideoActive
                        ? 'bg-[#0284C7] text-white'
                        : 'bg-white/15 hover:bg-white/25 text-white'
                    }`}
                  >
                    {uploadingCallVideo ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : customVideoActive ? (
                      <Film className="w-4 h-4" />
                    ) : (
                      <Upload className="w-4 h-4" />
                    )}
                    <span className="hidden sm:inline">
                      {customVideoActive ? 'Custom Video' : 'Upload Video'}
                    </span>
                  </button>
                )}
              </>
            )}

            <button
              type="button"
              onClick={() => void handleEndCall()}
              title={callSession.isGroupCall ? (callSession.isGroupHost ? 'End call for everyone' : 'Leave group call') : 'End call'}
              className="min-w-[56px] px-4 h-12 rounded-full bg-red-600 hover:bg-red-500 text-white flex items-center justify-center gap-1.5 text-xs font-semibold transition-colors"
            >
              <PhoneOff className="w-5 h-5" />
              {callSession.isGroupCall && (
                <span>{callSession.isGroupHost ? 'End All' : 'Leave'}</span>
              )}
            </button>
          </>
        )}
      </div>
    </div>
  );
};

export function createCallId(): string {
  return `call_${safeRandomUUID().replace(/-/g, '').slice(0, 14)}`;
}
