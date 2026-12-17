import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Gauge,
  Maximize2,
  Mic,
  MicOff,
  Minimize2,
  Phone,
  PhoneOff,
  PictureInPicture2,
  RefreshCw,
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
}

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

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const pendingIceRef = useRef<RTCIceCandidateInit[]>([]);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const customVideoElRef = useRef<HTMLVideoElement | null>(null);
  const customCanvasRafRef = useRef<number | null>(null);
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
        void remoteVideoRef.current.play().catch(() => {});
      }
      if (remoteAudioRef.current) {
        remoteAudioRef.current.srcObject = remoteStream;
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
      video.playsInline = true;
      video.setAttribute('playsinline', '');
      video.setAttribute('webkit-playsinline', '');
      video.preload = 'auto';
      // Attach invisibly to DOM so iOS Safari and Android WebView continuously decode frames
      video.style.position = 'fixed';
      video.style.left = '-9999px';
      video.style.top = '-9999px';
      video.style.width = '2px';
      video.style.height = '2px';
      video.style.opacity = '0.01';
      video.style.pointerEvents = 'none';
      document.body?.appendChild(video);
      customVideoElRef.current = video;

      await new Promise<void>((resolve, reject) => {
        const timeout = window.setTimeout(() => reject(new Error('Video load timeout')), 15000);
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

      const vAny = video as HTMLVideoElement & {
        captureStream?: (fps?: number) => MediaStream;
        mozCaptureStream?: (fps?: number) => MediaStream;
      };
      if (typeof vAny.captureStream === 'function') {
        try {
          const captured = vAny.captureStream(24);
          if (captured.getVideoTracks().length > 0) return captured;
        } catch {
          // fallback to canvas capture
        }
      }
      if (typeof vAny.mozCaptureStream === 'function') {
        try {
          const captured = vAny.mozCaptureStream(24);
          if (captured.getVideoTracks().length > 0) return captured;
        } catch {
          // fallback to canvas capture
        }
      }

      // Universal fallback for Safari / WebKit browsers via canvas captureStream
      const canvas = document.createElement('canvas');
      canvas.width = Math.min(720, video.videoWidth || 640);
      canvas.height = Math.min(720, video.videoHeight || 480);
      const ctx = canvas.getContext('2d');
      const drawLoop = () => {
        if (!customVideoElRef.current) return;
        if (ctx && video.readyState >= 2) {
          try {
            ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          } catch {
            // ignore SecurityError if external video lacks CORS headers
          }
        }
        customCanvasRafRef.current = requestAnimationFrame(drawLoop);
      };
      drawLoop();
      return canvas.captureStream(24);
    } catch {
      cleanupCustomVideo();
      return null;
    }
  };

  const acquireMedia = async (video: boolean, facing: 'user' | 'environment') => {
    const wantsCustomVideo =
      video && Boolean(currentUser.useCustomCallVideo && currentUser.customCallVideoUrl);

    if (wantsCustomVideo && currentUser.customCallVideoUrl) {
      const customStream = await buildCustomVideoStream(currentUser.customCallVideoUrl);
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
            // continue even if mic fails on restricted browser
          }
        }
        const combined = new MediaStream();
        if (micTrack) combined.addTrack(micTrack);
        customStream.getVideoTracks().forEach((t) => combined.addTrack(t));
        localStreamRef.current = combined;
        if (localVideoRef.current) {
          localVideoRef.current.srcObject = combined;
          void localVideoRef.current.play().catch(() => {});
        }
        return combined;
      }
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('Camera and microphone access requires HTTPS or a supported modern browser.');
    }

    const lowNetwork =
      dataSaver ||
      ((navigator as Navigator & { connection?: { effectiveType?: string } }).connection?.effectiveType || '').includes('2g');

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        video: video
          ? {
              facingMode: facing,
              width: { ideal: lowNetwork ? 480 : 854 },
              height: { ideal: lowNetwork ? 360 : 480 },
              frameRate: { ideal: lowNetwork ? 15 : 24, max: 30 },
            }
          : false,
      });
    } catch {
      // Fallback to audio-only if camera hardware fails so the call still goes through
      if (!video) throw new Error('Microphone permission is required to make a voice call.');
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        video: false,
      });
    }

    localStreamRef.current = stream;
    if (localVideoRef.current && video && stream.getVideoTracks().length > 0) {
      localVideoRef.current.srcObject = stream;
      void localVideoRef.current.play().catch(() => {});
    }
    return stream;
  };

  useEffect(() => {
    if (!callSession) return;
    setStatus('ringing');
    setErrorMsg(null);
    setElapsedSec(0);
    setMuted(false);
    setCameraOff(false);
    connectedAtRef.current = null;
    pendingIceRef.current = [];

    let cancelled = false;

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

    if (callSession.direction === 'outgoing') {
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

    const handleAnswerSignal = async (data: Record<string, unknown>) => {
      if (data.callId !== callSession.callId || !pcRef.current) return;
      toneEngine.stopRingtone();
      setStatus('connecting');
      try {
        await pcRef.current.setRemoteDescription(new RTCSessionDescription(data.sdp as RTCSessionDescriptionInit));
        for (const ice of pendingIceRef.current) {
          await pcRef.current.addIceCandidate(new RTCIceCandidate(ice));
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
          // ignore
        }
      } else {
        pendingIceRef.current.push(cand);
      }
    };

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
    if (!callSession.remoteOfferSdp) return;
    toneEngine.stopRingtone();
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
    sendSignalReliable(
      {
        event: 'call:reject',
        callId: callSession.callId,
        targetUid: callSession.peerUid,
      },
      callSession.peerUid,
    );
    void persistCallEnd('rejected');
    cleanupMedia();
    onCloseCall();
  };

  const handleEndCall = async () => {
    toneEngine.stopRingtone();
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
  };

  const switchCamera = async () => {
    if (callSession.callType !== 'video' || !pcRef.current) return;
    if (currentUser.useCustomCallVideo && currentUser.customCallVideoUrl) return;
    const nextFacing = facingMode === 'user' ? 'environment' : 'user';
    try {
      const newStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: nextFacing, width: { ideal: 854 }, height: { ideal: 480 } },
      });
      const newVideoTrack = newStream.getVideoTracks()[0];
      const sender = pcRef.current.getSenders().find((s) => s.track?.kind === 'video');
      if (sender && newVideoTrack) await sender.replaceTrack(newVideoTrack);
      localStreamRef.current?.getVideoTracks().forEach((t) => {
        t.stop();
        localStreamRef.current?.removeTrack(t);
      });
      if (newVideoTrack) localStreamRef.current?.addTrack(newVideoTrack);
      if (localVideoRef.current && localStreamRef.current) {
        localVideoRef.current.srcObject = localStreamRef.current;
      }
      setFacingMode(nextFacing);
    } catch {
      setErrorMsg('Unable to switch camera on this device.');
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
            <div className="text-xs text-[#87CEEB] font-semibold">
              {callSession.callType === 'video' ? 'Video Call' : 'Voice Call'}
            </div>
            <div className="text-xs text-slate-300 font-mono-tabular">
              {status === 'ringing' && (callSession.direction === 'incoming' ? 'Incoming call...' : 'Ringing...')}
              {status === 'connecting' && 'Connecting...'}
              {status === 'connected' && `Connected · ${formatDuration(elapsedSec)}`}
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
          {callSession.callType === 'video' && (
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

      <div className="relative flex-1 flex items-center justify-center my-4 rounded-2xl overflow-hidden bg-[#102A43]/60 border border-white/10">
        {callSession.callType === 'video' ? (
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

      <div className="flex items-center justify-center gap-4 z-10 pb-2">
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
              Answer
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
              </>
            )}

            <button
              type="button"
              onClick={() => void handleEndCall()}
              title="End call"
              className="w-14 h-12 rounded-full bg-red-600 hover:bg-red-500 text-white flex items-center justify-center transition-colors"
            >
              <PhoneOff className="w-5 h-5" />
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
