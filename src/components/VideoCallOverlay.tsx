import React, { useEffect, useRef, useState } from 'react';
import {
  Mic,
  MicOff,
  Phone,
  PhoneOff,
  RefreshCw,
  Video,
  VideoOff,
} from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import { IncomingCall, User } from '../types.ts';
import { Avatar } from './Avatar.tsx';

export type CallState =
  | { status: 'idle' }
  | { status: 'outgoing'; peer: User; callLogId: number | null }
  | { status: 'incoming'; incoming: IncomingCall }
  | { status: 'connected'; peer: { id: number; displayName: string; avatarUrl: string | null }; callLogId: number | null };

interface VideoCallOverlayProps {
  callState: CallState;
  setCallState: React.Dispatch<React.SetStateAction<CallState>>;
  sendWs: (payload: unknown) => boolean;
  signalRef: React.MutableRefObject<{
    handleAnswered: (sdp: RTCSessionDescriptionInit, callLogId: number | null) => void;
    handleIce: (candidate: RTCIceCandidateInit) => void;
    handleEnded: () => void;
  } | null>;
}

export const VideoCallOverlay: React.FC<VideoCallOverlayProps> = ({
  callState,
  setCallState,
  sendWs,
  signalRef,
}) => {
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const pendingIceRef = useRef<RTCIceCandidateInit[]>([]);

  const [muted, setMuted] = useState(false);
  const [camOff, setCamOff] = useState(false);
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [elapsed, setElapsed] = useState(0);
  const [callError, setCallError] = useState('');

  const cleanupMedia = () => {
    localStreamRef.current?.getTracks().forEach((t) => t.stop());
    localStreamRef.current = null;
    pcRef.current?.close();
    pcRef.current = null;
    pendingIceRef.current = [];
    setMuted(false);
    setCamOff(false);
    setElapsed(0);
    setCallError('');
  };

  const createPeerConnection = async (targetUserId: number) => {
    let iceServers: RTCIceServer[] = [
      { urls: 'stun:stun.l.google.com:19302' },
      { urls: 'stun:stun1.l.google.com:19302' },
    ];
    try {
      const cfg = await apiFetch<{ iceServers: RTCIceServer[] }>('/api/calls/ice-config');
      if (cfg.iceServers?.length) iceServers = cfg.iceServers;
    } catch {
      // fallback to default STUN
    }

    const pc = new RTCPeerConnection({ iceServers });
    pc.onicecandidate = (evt) => {
      if (evt.candidate) {
        sendWs({
          type: 'call:ice',
          targetUserId,
          candidate: evt.candidate.toJSON(),
        });
      }
    };

    pc.ontrack = (evt) => {
      const remoteStream = evt.streams[0];
      if (remoteVideoRef.current && remoteStream) {
        remoteVideoRef.current.srcObject = remoteStream;
      }
    };

    pcRef.current = pc;
    return pc;
  };

  const acquireMedia = async (facing: 'user' | 'environment') => {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: true,
      video: { facingMode: facing, width: { ideal: 1280 }, height: { ideal: 720 } },
    });
    localStreamRef.current = stream;
    if (localVideoRef.current) {
      localVideoRef.current.srcObject = stream;
    }
    return stream;
  };

  // Handle outgoing offer initiation
  useEffect(() => {
    if (callState.status !== 'outgoing') return;
    let active = true;
    const peer = callState.peer;

    (async () => {
      try {
        const stream = await acquireMedia('user');
        if (!active) return;
        const pc = await createPeerConnection(peer.id);
        stream.getTracks().forEach((track) => pc.addTrack(track, stream));
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        sendWs({
          type: 'call:offer',
          targetUserId: peer.id,
          sdp: offer,
        });
      } catch (err: any) {
        setCallError(err.message || 'Camera/microphone permission is required for video calls');
      }
    })();

    return () => {
      active = false;
    };
  }, [callState.status]);

  // Wire signaling callbacks from WebSocket
  useEffect(() => {
    signalRef.current = {
      handleAnswered: async (sdp, callLogId) => {
        const pc = pcRef.current;
        if (!pc) return;
        await pc.setRemoteDescription(new RTCSessionDescription(sdp));
        for (const c of pendingIceRef.current) {
          await pc.addIceCandidate(new RTCIceCandidate(c)).catch(() => {});
        }
        pendingIceRef.current = [];
        setCallState((prev) =>
          prev.status === 'outgoing'
            ? {
                status: 'connected',
                peer: {
                  id: prev.peer.id,
                  displayName: prev.peer.displayName,
                  avatarUrl: prev.peer.avatarUrl,
                },
                callLogId,
              }
            : prev
        );
      },
      handleIce: async (candidate) => {
        const pc = pcRef.current;
        if (pc && pc.remoteDescription) {
          await pc.addIceCandidate(new RTCIceCandidate(candidate)).catch(() => {});
        } else {
          pendingIceRef.current.push(candidate);
        }
      },
      handleEnded: () => {
        cleanupMedia();
        setCallState({ status: 'idle' });
      },
    };
  }, [setCallState, signalRef]);

  // Call duration timer
  useEffect(() => {
    if (callState.status !== 'connected') return;
    const timer = setInterval(() => setElapsed((e) => e + 1), 1000);
    return () => clearInterval(timer);
  }, [callState.status]);

  if (callState.status === 'idle') return null;

  const acceptIncoming = async () => {
    if (callState.status !== 'incoming') return;
    const { incoming } = callState;
    try {
      const stream = await acquireMedia('user');
      const pc = await createPeerConnection(incoming.caller.id);
      stream.getTracks().forEach((track) => pc.addTrack(track, stream));
      await pc.setRemoteDescription(new RTCSessionDescription(incoming.sdp));
      for (const c of pendingIceRef.current) {
        await pc.addIceCandidate(new RTCIceCandidate(c)).catch(() => {});
      }
      pendingIceRef.current = [];
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      sendWs({
        type: 'call:answer',
        targetUserId: incoming.caller.id,
        callLogId: incoming.callLogId,
        sdp: answer,
      });
      setCallState({
        status: 'connected',
        peer: {
          id: incoming.caller.id,
          displayName: incoming.caller.displayName,
          avatarUrl: incoming.caller.avatarUrl,
        },
        callLogId: incoming.callLogId,
      });
    } catch (err: any) {
      setCallError(err.message || 'Unable to access camera or microphone');
    }
  };

  const rejectIncoming = () => {
    if (callState.status !== 'incoming') return;
    sendWs({
      type: 'call:reject',
      targetUserId: callState.incoming.caller.id,
      callLogId: callState.incoming.callLogId,
    });
    cleanupMedia();
    setCallState({ status: 'idle' });
  };

  const endCall = () => {
    if (callState.status === 'outgoing') {
      sendWs({
        type: 'call:end',
        targetUserId: callState.peer.id,
        callLogId: callState.callLogId,
      });
    } else if (callState.status === 'connected') {
      sendWs({
        type: 'call:end',
        targetUserId: callState.peer.id,
        callLogId: callState.callLogId,
      });
    }
    cleanupMedia();
    setCallState({ status: 'idle' });
  };

  const toggleMute = () => {
    const stream = localStreamRef.current;
    if (!stream) return;
    const next = !muted;
    stream.getAudioTracks().forEach((t) => {
      t.enabled = !next;
    });
    setMuted(next);
  };

  const toggleCamera = () => {
    const stream = localStreamRef.current;
    if (!stream) return;
    const next = !camOff;
    stream.getVideoTracks().forEach((t) => {
      t.enabled = !next;
    });
    setCamOff(next);
  };

  const switchCamera = async () => {
    const nextFacing = facingMode === 'user' ? 'environment' : 'user';
    try {
      const newStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: nextFacing },
      });
      const newVideoTrack = newStream.getVideoTracks()[0];
      if (!newVideoTrack) return;

      const pc = pcRef.current;
      const sender = pc?.getSenders().find((s) => s.track?.kind === 'video');
      if (sender) {
        await sender.replaceTrack(newVideoTrack);
      }

      const oldStream = localStreamRef.current;
      oldStream?.getVideoTracks().forEach((t) => {
        t.stop();
        oldStream.removeTrack(t);
      });
      oldStream?.addTrack(newVideoTrack);
      if (localVideoRef.current && oldStream) {
        localVideoRef.current.srcObject = oldStream;
      }
      setFacingMode(nextFacing);
    } catch {
      setCallError('Unable to switch camera on this device');
    }
  };

  const formatDuration = (s: number) => {
    const mins = Math.floor(s / 60);
    const secs = s % 60;
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  };

  // Incoming Call Screen
  if (callState.status === 'incoming') {
    const { caller } = callState.incoming;
    return (
      <div className="fixed inset-0 z-50 bg-[#090B0A]/95 backdrop-blur-xl flex flex-col items-center justify-between p-8">
        <div className="text-center mt-10">
          <p className="text-xs font-medium text-emerald-400 tracking-wide mb-6">
            Incoming Video Call
          </p>
          <div className="flex justify-center mb-5">
            <Avatar src={caller.avatarUrl} name={caller.displayName} size="xl" online />
          </div>
          <h2 className="font-display text-2xl font-bold text-white">{caller.displayName}</h2>
          <p className="text-sm text-zinc-400 mt-1">@{caller.username}</p>
          {callError && <p className="mt-4 text-xs text-red-400">{callError}</p>}
        </div>

        <div className="flex items-center gap-12 mb-10">
          <div className="flex flex-col items-center gap-2">
            <button
              type="button"
              onClick={rejectIncoming}
              className="w-16 h-16 rounded-full bg-red-600 text-white flex items-center justify-center hover:bg-red-500 transition active:scale-95"
              aria-label="Reject call"
            >
              <PhoneOff className="w-7 h-7" />
            </button>
            <span className="text-xs text-zinc-400">Decline</span>
          </div>

          <div className="flex flex-col items-center gap-2">
            <button
              type="button"
              onClick={acceptIncoming}
              className="w-16 h-16 rounded-full bg-emerald-500 text-zinc-950 flex items-center justify-center hover:bg-emerald-400 transition active:scale-95"
              aria-label="Accept call"
            >
              <Phone className="w-7 h-7" />
            </button>
            <span className="text-xs text-emerald-300 font-medium">Accept</span>
          </div>
        </div>
      </div>
    );
  }

  const peerName = callState.peer.displayName;
  const peerAvatar = callState.peer.avatarUrl;

  return (
    <div className="fixed inset-0 z-50 bg-[#050605] flex flex-col">
      {/* Remote Video Canvas */}
      <div className="relative flex-1 bg-black overflow-hidden flex items-center justify-center">
        <video
          ref={remoteVideoRef}
          autoPlay
          playsInline
          className="w-full h-full object-cover"
        />

        {callState.status === 'outgoing' && (
          <div className="absolute inset-0 bg-[#090B0A]/85 flex flex-col items-center justify-center p-6 text-center">
            <Avatar src={peerAvatar} name={peerName} size="xl" />
            <h2 className="font-display text-2xl font-bold text-white mt-4">{peerName}</h2>
            <p className="text-sm text-emerald-400 mt-1">Calling…</p>
            {callError && <p className="mt-3 text-xs text-red-400 max-w-xs">{callError}</p>}
          </div>
        )}

        {/* Top Overlay Info */}
        <div className="absolute top-0 left-0 right-0 p-4 sm:p-6 bg-gradient-to-b from-black/80 to-transparent flex items-center justify-between">
          <div>
            <h3 className="font-display text-base font-semibold text-white">{peerName}</h3>
            <p className="font-mono text-xs text-emerald-400">
              {callState.status === 'connected' ? formatDuration(elapsed) : 'Connecting…'}
            </p>
          </div>
        </div>

        {/* Local PiP Video */}
        <div className="absolute bottom-4 right-4 w-28 sm:w-36 aspect-[3/4] rounded-2xl overflow-hidden bg-zinc-900 border border-white/15 shadow-2xl">
          <video
            ref={localVideoRef}
            autoPlay
            muted
            playsInline
            className={`w-full h-full object-cover ${facingMode === 'user' ? 'scale-x-[-1]' : ''}`}
          />
        </div>
      </div>

      {/* Bottom Controls Bar */}
      <div className="bg-[#0D110F] border-t border-white/10 px-6 py-5 pb-safe flex items-center justify-center gap-4 sm:gap-6">
        <button
          type="button"
          onClick={toggleMute}
          className={`w-13 h-13 rounded-full flex items-center justify-center transition ${
            muted ? 'bg-red-500/20 text-red-400 border border-red-500/40' : 'bg-white/10 text-white hover:bg-white/15'
          }`}
          aria-label={muted ? 'Unmute microphone' : 'Mute microphone'}
        >
          {muted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
        </button>

        <button
          type="button"
          onClick={toggleCamera}
          className={`w-13 h-13 rounded-full flex items-center justify-center transition ${
            camOff ? 'bg-red-500/20 text-red-400 border border-red-500/40' : 'bg-white/10 text-white hover:bg-white/15'
          }`}
          aria-label={camOff ? 'Enable camera' : 'Disable camera'}
        >
          {camOff ? <VideoOff className="w-5 h-5" /> : <Video className="w-5 h-5" />}
        </button>

        <button
          type="button"
          onClick={switchCamera}
          className="w-13 h-13 rounded-full bg-white/10 text-white hover:bg-white/15 flex items-center justify-center transition"
          aria-label="Switch camera"
        >
          <RefreshCw className="w-5 h-5" />
        </button>

        <button
          type="button"
          onClick={endCall}
          className="w-14 h-14 rounded-full bg-red-600 text-white hover:bg-red-500 flex items-center justify-center transition active:scale-95"
          aria-label="End call"
        >
          <PhoneOff className="w-6 h-6" />
        </button>
      </div>
    </div>
  );
};
