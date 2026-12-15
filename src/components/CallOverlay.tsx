import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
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
import { apiFetch, createCallRecordApi, updateCallRecordApi } from '../lib/apiClient';
import { safeRandomUUID } from '../lib/browserCompat';
import { formatDuration } from '../lib/media';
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
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [elapsedSec, setElapsedSec] = useState(0);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [turnWarning, setTurnWarning] = useState(false);

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const pendingIceRef = useRef<RTCIceCandidateInit[]>([]);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const connectedAtRef = useRef<number | null>(null);
  const closeTimerRef = useRef<number | null>(null);
  const statusRef = useRef(status);
  statusRef.current = status;

  const cleanupMedia = () => {
    toneEngine.stopRingtone();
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

  const persistCallEnd = async (finalStatus: 'ended' | 'missed' | 'rejected' | 'failed') => {
    if (!callSession) return;
    const duration = connectedAtRef.current ? Math.floor((Date.now() - connectedAtRef.current) / 1000) : 0;
    try {
      await updateCallRecordApi(callSession.callId, {
        status: finalStatus,
        durationSec: duration,
      });
    } catch {
      // ignore if record not yet saved
    }
  };

  const createPeerConnection = async () => {
    let iceServers: RTCIceServer[] = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }];
    try {
      const cfg = await apiFetch<{ iceServers: RTCIceServer[]; turnConfigured: boolean }>('/api/rtc-config');
      if (cfg.iceServers) iceServers = cfg.iceServers;
      if (!cfg.turnConfigured) setTurnWarning(true);
    } catch {
      // use fallback STUN
    }

    if (typeof RTCPeerConnection === 'undefined') {
      throw new Error('Voice and video calls are not supported in this browser.');
    }

    const pc = new RTCPeerConnection({ iceServers });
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
        wsClient.send({
          event: 'call:ice-candidate',
          callId: callSession.callId,
          targetUid: callSession.peerUid,
          candidate: event.candidate.toJSON ? event.candidate.toJSON() : event.candidate,
        });
      }
    };

    const handleStateTransition = (state: string) => {
      if (state === 'connected' || state === 'completed') {
        toneEngine.stopRingtone();
        if (!connectedAtRef.current) connectedAtRef.current = Date.now();
        setStatus('connected');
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

  const acquireMedia = async (video: boolean, facing: 'user' | 'environment') => {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('Camera and microphone access requires HTTPS or a supported modern browser.');
    }
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      video: video ? { facingMode: facing, width: { ideal: 1280 }, height: { ideal: 720 } } : false,
    });
    localStreamRef.current = stream;
    if (localVideoRef.current && video) {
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
        await createCallRecordApi({
          id: callSession.callId,
          calleeId: callSession.peerUid,
          convId: callSession.convId || '',
          callType: callSession.callType,
        });

        const stream = await acquireMedia(callSession.callType === 'video', facingMode);
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        const pc = await createPeerConnection();
        stream.getTracks().forEach((t) => pc.addTrack(t, stream));
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);

        toneEngine.startRingtone();
        wsClient.send({
          event: 'call:offer',
          callId: callSession.callId,
          calleeId: callSession.peerUid,
          callerName: currentUser.displayName,
          callerPhoto: currentUser.photoURL || '',
          convId: callSession.convId || '',
          callType: callSession.callType,
          sdp: offer,
        });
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
      wsClient.send({
        event: 'call:ringing',
        callId: callSession.callId,
        callerId: callSession.peerUid,
      });
      void showNativeNotification(
        `Incoming ${callSession.callType === 'video' ? 'Video' : 'Voice'} Call`,
        `${callSession.peerName} is calling you`,
        `call-${callSession.callId}`,
      );
    }

    const unsubAnswer = wsClient.on('call:answer', async (data) => {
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
    });

    const unsubIce = wsClient.on('call:ice-candidate', async (data) => {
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
    });

    const unsubReneg = wsClient.on('call:renegotiate', async (data) => {
      if (data.callId !== callSession.callId || !pcRef.current) return;
      try {
        await pcRef.current.setRemoteDescription(new RTCSessionDescription(data.sdp as RTCSessionDescriptionInit));
        const ans = await pcRef.current.createAnswer();
        await pcRef.current.setLocalDescription(ans);
        wsClient.send({
          event: 'call:renegotiate-answer',
          callId: callSession.callId,
          targetUid: callSession.peerUid,
          sdp: ans,
        });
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
      cleanupMedia();
      onCloseCall();
    });

    const unsubElsewhere = wsClient.on('call:answered-elsewhere', (data) => {
      if (data.callId !== callSession.callId) return;
      toneEngine.stopRingtone();
      cleanupMedia();
      onCloseCall();
    });

    return () => {
      cancelled = true;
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

      wsClient.send({
        event: 'call:answer',
        callId: callSession.callId,
        callerId: callSession.peerUid,
        sdp: answer,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Microphone or camera permission denied.');
      setStatus('error');
      void persistCallEnd('failed');
    }
  };

  const handleReject = () => {
    toneEngine.stopRingtone();
    wsClient.send({
      event: 'call:reject',
      callId: callSession.callId,
      targetUid: callSession.peerUid,
    });
    void persistCallEnd('rejected');
    cleanupMedia();
    onCloseCall();
  };

  const handleEndCall = () => {
    toneEngine.stopRingtone();
    const finalState = statusRef.current === 'connected' ? 'ended' : 'missed';
    wsClient.send({
      event: 'call:end',
      callId: callSession.callId,
      targetUid: callSession.peerUid,
    });
    void persistCallEnd(finalState);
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

  const switchCamera = async () => {
    if (callSession.callType !== 'video' || !pcRef.current) return;
    const nextFacing = facingMode === 'user' ? 'environment' : 'user';
    try {
      const newStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: nextFacing, width: { ideal: 1280 }, height: { ideal: 720 } },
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
    if (el && typeof el.setSinkId === 'function' && navigator.mediaDevices.enumerateDevices) {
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
        // ignore if unsupported (e.g. iOS iPhone Safari)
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
          webkitSupportsPresentationMode?: (mode: string) => boolean;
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
        // fall through to webkit PiP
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
      className="fixed inset-0 z-50 h-app-screen bg-[#0B1929]/95 backdrop-blur-md flex flex-col justify-between p-6 pb-safe text-white"
    >
      <audio ref={remoteAudioRef} autoPlay playsInline className="hidden" />

      <div className="flex items-center justify-between gap-4 z-10">
        <div className="flex items-center gap-3">
          <div className="w-2.5 h-2.5 rounded-full bg-[#87CEEB]" />
          <div>
            <div className="text-xs text-[#87CEEB] font-semibold">
              {callSession.callType === 'video' ? 'Encrypted Video Call' : 'Encrypted Voice Call'}
            </div>
            <div className="text-xs text-slate-300 font-mono-tabular">
              {status === 'ringing' && (callSession.direction === 'incoming' ? 'Incoming call...' : 'Ringing...')}
              {status === 'connecting' && 'Establishing WebRTC media...'}
              {status === 'connected' && `Connected · ${formatDuration(elapsedSec)}`}
              {status === 'reconnecting' && 'Network interrupted · Reconnecting...'}
              {status === 'ended' && 'Call ended'}
              {status === 'error' && 'Connection failed'}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {turnWarning && (
            <span className="hidden sm:inline-flex items-center gap-1.5 text-[11px] text-amber-300">
              <Wifi className="w-3.5 h-3.5" />
              STUN Direct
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
              onClick={handleEndCall}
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
