import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  CheckCheck,
  Clock,
  Image as ImageIcon,
  Info,
  Mic,
  Paperclip,
  Send,
  Square,
  Trash2,
  Video as VideoIcon,
  X,
} from 'lucide-react';
import { apiFetch, uploadMediaWithProgress } from '../lib/api.ts';
import { offlineStore } from '../lib/offlineStore.ts';
import { Group, Message, User } from '../types.ts';
import { Avatar } from './Avatar.tsx';

interface ChatThreadProps {
  currentUser: User;
  mode: 'dm' | 'group';
  peer?: User;
  group?: Group;
  messages: Message[];
  setMessages: React.Dispatch<React.SetStateAction<Message[]>>;
  isOnline: boolean;
  typingText?: string;
  sendWs: (payload: unknown) => boolean;
  onBack?: () => void;
  onStartVideoCall?: (peer: User) => void;
  onOpenGroupInfo?: () => void;
  onRefreshQueuedCount?: () => void;
}

function formatMsgTime(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

export const ChatThread: React.FC<ChatThreadProps> = ({
  currentUser,
  mode,
  peer,
  group,
  messages,
  setMessages,
  isOnline,
  typingText,
  sendWs,
  onBack,
  onStartVideoCall,
  onOpenGroupInfo,
  onRefreshQueuedCount,
}) => {
  const [text, setText] = useState('');
  const [uploadPercent, setUploadPercent] = useState<number | null>(null);
  const [uploadError, setUploadError] = useState('');
  const [showAttachMenu, setShowAttachMenu] = useState(false);
  const [lightboxImage, setLightboxImage] = useState<string | null>(null);

  // Voice Note recording
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recordChunksRef = useRef<BlobPart[]>([]);
  const recordTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const recordDurationRef = useRef(0);
  const cancelRecordingRef = useRef(false);

  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);
  const scrollBottomRef = useRef<HTMLDivElement | null>(null);
  const lastTypingEmitRef = useRef(0);

  useEffect(() => {
    scrollBottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, typingText]);

  const emitTyping = (isTyping: boolean) => {
    const now = Date.now();
    if (isTyping && now - lastTypingEmitRef.current < 1500) return;
    lastTypingEmitRef.current = now;
    if (mode === 'dm' && peer) {
      sendWs({ type: 'chat:typing', recipientId: peer.id, isTyping });
    } else if (mode === 'group' && group) {
      sendWs({ type: 'chat:typing', groupId: group.id, isTyping });
    }
  };

  const handleSendText = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = text.trim();
    if (!trimmed) return;
    setText('');
    setUploadError('');
    emitTyping(false);

    const clientMsgId = crypto.randomUUID();
    const optimistic: Message = {
      id: clientMsgId,
      clientMsgId,
      senderId: currentUser.id,
      recipientId: mode === 'dm' && peer ? peer.id : null,
      groupId: mode === 'group' && group ? group.id : null,
      type: 'text',
      content: trimmed,
      mediaUrl: null,
      mediaDuration: null,
      readAt: null,
      createdAt: new Date().toISOString(),
      sender: {
        id: currentUser.id,
        displayName: currentUser.displayName,
        username: currentUser.username,
        avatarUrl: currentUser.avatarUrl,
      },
      pendingOffline: !isOnline,
    };

    setMessages((prev) => [...prev, optimistic]);

    if (!isOnline) {
      await offlineStore.enqueueMessage({
        clientMsgId,
        recipientId: optimistic.recipientId,
        groupId: optimistic.groupId,
        type: 'text',
        content: trimmed,
        createdAt: optimistic.createdAt,
      });
      onRefreshQueuedCount?.();
      return;
    }

    try {
      const res = await apiFetch<{ message: Message }>('/api/messages', {
        method: 'POST',
        body: JSON.stringify({
          recipientId: optimistic.recipientId,
          groupId: optimistic.groupId,
          type: 'text',
          content: trimmed,
          clientMsgId,
        }),
      });
      setMessages((prev) =>
        prev.map((m) => (m.clientMsgId === clientMsgId ? res.message : m))
      );
    } catch {
      // Queue if network failed mid-flight
      await offlineStore.enqueueMessage({
        clientMsgId,
        recipientId: optimistic.recipientId,
        groupId: optimistic.groupId,
        type: 'text',
        content: trimmed,
        createdAt: optimistic.createdAt,
      });
      setMessages((prev) =>
        prev.map((m) =>
          m.clientMsgId === clientMsgId ? { ...m, pendingOffline: true } : m
        )
      );
      onRefreshQueuedCount?.();
    }
  };

  const handleFileUpload = async (
    file: File,
    category: 'chat_image' | 'chat_video',
    msgType: 'image' | 'video'
  ) => {
    setShowAttachMenu(false);
    setUploadError('');
    setUploadPercent(0);
    try {
      const uploaded = await uploadMediaWithProgress(file, file.name, category, setUploadPercent);
      const clientMsgId = crypto.randomUUID();
      const res = await apiFetch<{ message: Message }>('/api/messages', {
        method: 'POST',
        body: JSON.stringify({
          recipientId: mode === 'dm' && peer ? peer.id : null,
          groupId: mode === 'group' && group ? group.id : null,
          type: msgType,
          content: '',
          mediaUrl: uploaded.url,
          clientMsgId,
        }),
      });
      setMessages((prev) => {
        if (prev.some((m) => m.id === res.message.id)) return prev;
        return [...prev, res.message];
      });
    } catch (err: any) {
      setUploadError(err.message || 'Media upload failed');
    } finally {
      setUploadPercent(null);
    }
  };

  const startVoiceRecording = async () => {
    setUploadError('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/mp4')
        ? 'audio/mp4'
        : 'audio/webm';

      const recorder = new MediaRecorder(stream, { mimeType });
      recordChunksRef.current = [];
      cancelRecordingRef.current = false;
      recordDurationRef.current = 0;
      setRecordSeconds(0);

      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) recordChunksRef.current.push(e.data);
      };

      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        if (recordTimerRef.current) clearInterval(recordTimerRef.current);
        setRecording(false);

        if (cancelRecordingRef.current || recordChunksRef.current.length === 0) {
          return;
        }

        const blob = new Blob(recordChunksRef.current, { type: mimeType });
        const ext = mimeType.includes('mp4') ? 'm4a' : 'webm';
        setUploadPercent(0);
        try {
          const uploaded = await uploadMediaWithProgress(
            blob,
            `voice_${Date.now()}.${ext}`,
            'voice_note',
            setUploadPercent
          );
          const clientMsgId = crypto.randomUUID();
          const res = await apiFetch<{ message: Message }>('/api/messages', {
            method: 'POST',
            body: JSON.stringify({
              recipientId: mode === 'dm' && peer ? peer.id : null,
              groupId: mode === 'group' && group ? group.id : null,
              type: 'voice',
              content: '',
              mediaUrl: uploaded.url,
              mediaDuration: Math.max(1, recordDurationRef.current),
              clientMsgId,
            }),
          });
          setMessages((prev) => {
            if (prev.some((m) => m.id === res.message.id)) return prev;
            return [...prev, res.message];
          });
        } catch (err: any) {
          setUploadError(err.message || 'Voice note upload failed');
        } finally {
          setUploadPercent(null);
        }
      };

      recorderRef.current = recorder;
      recorder.start();
      setRecording(true);
      recordTimerRef.current = setInterval(() => {
        recordDurationRef.current += 1;
        setRecordSeconds(recordDurationRef.current);
      }, 1000);
    } catch {
      setUploadError('Microphone permission is required to record voice notes.');
    }
  };

  const stopVoiceRecording = (cancel = false) => {
    cancelRecordingRef.current = cancel;
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
  };

  const headerTitle = mode === 'dm' ? peer?.displayName || 'Chat' : group?.name || 'Group';
  const headerSubtitle =
    typingText ||
    (mode === 'dm'
      ? peer?.online
        ? 'Online'
        : peer?.lastSeenAt
        ? `Last seen ${formatMsgTime(peer.lastSeenAt)}`
        : 'Offline'
      : `${group?.memberCount || 0} members · ${group?.onlineCount || 0} online`);

  return (
    <div className="flex flex-col h-full bg-[#090B0A]">
      {/* Chat Header */}
      <header className="h-14 px-3 sm:px-5 border-b border-white/[0.07] bg-[#0D110F] flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="md:hidden min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-zinc-300 hover:text-white hover:bg-white/5"
              aria-label="Back to list"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
          )}
          <Avatar
            src={mode === 'dm' ? peer?.avatarUrl : group?.avatarUrl}
            name={headerTitle}
            size="sm"
            online={mode === 'dm' ? peer?.online : undefined}
            isGroup={mode === 'group'}
          />
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-white truncate">{headerTitle}</h2>
            <p className={`text-[11px] truncate ${typingText ? 'text-emerald-400' : 'text-zinc-400'}`}>
              {headerSubtitle}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {mode === 'dm' && peer && onStartVideoCall && (
            <button
              type="button"
              onClick={() => onStartVideoCall(peer)}
              className="min-h-[40px] min-w-[40px] px-3 rounded-xl bg-emerald-500/12 text-emerald-400 hover:bg-emerald-500/20 flex items-center gap-1.5 text-xs font-semibold transition"
              aria-label="Start video call"
            >
              <VideoIcon className="w-4 h-4" />
              <span className="hidden sm:inline">Call</span>
            </button>
          )}
          {mode === 'group' && onOpenGroupInfo && (
            <button
              type="button"
              onClick={onOpenGroupInfo}
              className="min-h-[40px] min-w-[40px] px-3 rounded-xl bg-white/5 text-zinc-200 hover:bg-white/10 flex items-center gap-1.5 text-xs font-medium transition"
              aria-label="Group details"
            >
              <Info className="w-4 h-4" />
              <span className="hidden sm:inline">Group Info</span>
            </button>
          )}
        </div>
      </header>

      {/* Messages Feed */}
      <div className="flex-1 overflow-y-auto px-3 sm:px-6 py-4 space-y-2.5">
        {messages.length === 0 && (
          <div className="h-full flex flex-col items-center justify-center text-center py-12 px-4">
            <p className="text-sm font-medium text-zinc-300">No messages yet</p>
            <p className="text-xs text-zinc-500 mt-1 max-w-xs">
              Send a message, photo, video, or voice note to start the conversation.
            </p>
          </div>
        )}

        {messages.map((m) => {
          const mine = m.senderId === currentUser.id;
          return (
            <div key={m.id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
              <div
                className={`max-w-[82%] sm:max-w-[68%] rounded-2xl px-3.5 py-2.5 ${
                  mine
                    ? 'bg-emerald-950/90 border border-emerald-500/25 text-zinc-100 rounded-br-sm'
                    : 'bg-[#151A17] border border-white/[0.06] text-zinc-100 rounded-bl-sm'
                }`}
              >
                {mode === 'group' && !mine && m.sender && (
                  <p className="text-[11px] font-semibold text-emerald-400 mb-1">
                    {m.sender.displayName}
                  </p>
                )}

                {m.type === 'image' && m.mediaUrl && (
                  <button
                    type="button"
                    onClick={() => setLightboxImage(m.mediaUrl)}
                    className="block mb-1.5 overflow-hidden rounded-xl border border-white/10"
                  >
                    <img
                      src={m.mediaUrl}
                      alt="Shared attachment"
                      referrerPolicy="no-referrer"
                      className="max-h-72 w-auto object-cover"
                    />
                  </button>
                )}

                {m.type === 'video' && m.mediaUrl && (
                  <video
                    src={m.mediaUrl}
                    controls
                    playsInline
                    preload="metadata"
                    className="max-h-72 rounded-xl border border-white/10 mb-1.5 bg-black"
                  />
                )}

                {m.type === 'voice' && m.mediaUrl && (
                  <div className="flex items-center gap-2 py-1 min-w-[210px] sm:min-w-[250px]">
                    <audio src={m.mediaUrl} controls className="h-9 w-full accent-emerald-400" />
                  </div>
                )}

                {m.content && (
                  <p className="text-sm leading-relaxed whitespace-pre-wrap break-words">
                    {m.content}
                  </p>
                )}

                <div className="mt-1 flex items-center justify-end gap-1.5 text-[10px] text-zinc-400 font-mono">
                  {m.mediaDuration ? (
                    <span>
                      {Math.floor(m.mediaDuration / 60)}:
                      {(m.mediaDuration % 60).toString().padStart(2, '0')} ·
                    </span>
                  ) : null}
                  <span>{formatMsgTime(m.createdAt)}</span>
                  {mine && (
                    <span className="inline-flex items-center">
                      {m.pendingOffline ? (
                        <Clock className="w-3 h-3 text-amber-400" />
                      ) : m.readAt ? (
                        <CheckCheck className="w-3.5 h-3.5 text-emerald-400" />
                      ) : (
                        <Check className="w-3.5 h-3.5 text-zinc-400" />
                      )}
                    </span>
                  )}
                </div>
              </div>
            </div>
          );
        })}
        <div ref={scrollBottomRef} />
      </div>

      {/* Upload Progress / Error Banner */}
      {(uploadPercent !== null || uploadError) && (
        <div className="px-4 py-2 border-t border-white/[0.06] bg-[#101512]">
          {uploadError && <p className="text-xs text-red-400">{uploadError}</p>}
          {uploadPercent !== null && (
            <div className="flex items-center gap-3">
              <div className="flex-1 h-1.5 rounded-full bg-white/10 overflow-hidden">
                <div
                  className="h-full bg-emerald-500 transition-all duration-150"
                  style={{ width: `${uploadPercent}%` }}
                />
              </div>
              <span className="font-mono text-xs text-emerald-400">{uploadPercent}%</span>
            </div>
          )}
        </div>
      )}

      {/* Composer Bar */}
      <div className="relative px-3 sm:px-4 py-2.5 border-t border-white/[0.07] bg-[#0D110F]">
        {showAttachMenu && (
          <div className="absolute bottom-16 left-3 z-20 rounded-2xl bg-[#151A17] border border-white/10 p-2 shadow-2xl flex items-center gap-2">
            <button
              type="button"
              onClick={() => imageInputRef.current?.click()}
              className="min-h-[42px] px-3 rounded-xl hover:bg-white/5 text-xs font-medium text-zinc-100 flex items-center gap-2"
            >
              <ImageIcon className="w-4 h-4 text-emerald-400" />
              <span>Photo</span>
            </button>
            <button
              type="button"
              onClick={() => videoInputRef.current?.click()}
              className="min-h-[42px] px-3 rounded-xl hover:bg-white/5 text-xs font-medium text-zinc-100 flex items-center gap-2"
            >
              <VideoIcon className="w-4 h-4 text-emerald-400" />
              <span>Video</span>
            </button>
          </div>
        )}

        <input
          ref={imageInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) handleFileUpload(f, 'chat_image', 'image');
            e.target.value = '';
          }}
        />
        <input
          ref={videoInputRef}
          type="file"
          accept="video/*"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) handleFileUpload(f, 'chat_video', 'video');
            e.target.value = '';
          }}
        />

        {recording ? (
          <div className="flex items-center justify-between gap-3 min-h-[44px] px-3 rounded-xl bg-red-950/30 border border-red-500/30">
            <div className="flex items-center gap-2.5">
              <span className="w-2.5 h-2.5 rounded-full bg-red-500 animate-pulse" />
              <span className="font-mono text-sm text-red-200">
                Recording {Math.floor(recordSeconds / 60)}:
                {(recordSeconds % 60).toString().padStart(2, '0')}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => stopVoiceRecording(true)}
                className="min-h-[38px] min-w-[38px] rounded-lg text-zinc-400 hover:text-white flex items-center justify-center"
                aria-label="Discard voice note"
              >
                <Trash2 className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => stopVoiceRecording(false)}
                className="min-h-[38px] px-3.5 rounded-lg bg-emerald-500 text-zinc-950 text-xs font-semibold flex items-center gap-1.5"
              >
                <Square className="w-3.5 h-3.5 fill-current" />
                <span>Send Voice</span>
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSendText} className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowAttachMenu((s) => !s)}
              className="min-h-[44px] min-w-[44px] rounded-xl text-zinc-400 hover:text-emerald-400 hover:bg-white/5 flex items-center justify-center transition shrink-0"
              aria-label="Attach photo or video"
            >
              <Paperclip className="w-5 h-5" />
            </button>

            <input
              type="text"
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                emitTyping(e.target.value.length > 0);
              }}
              placeholder={isOnline ? 'Message…' : 'Message (will send when online)…'}
              className="flex-1 min-h-[44px] rounded-xl bg-[#151A17] border border-white/[0.08] px-4 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-emerald-500"
            />

            {text.trim() ? (
              <button
                type="submit"
                className="min-h-[44px] min-w-[44px] rounded-xl bg-emerald-500 text-zinc-950 hover:bg-emerald-400 flex items-center justify-center transition active:scale-95 shrink-0"
                aria-label="Send message"
              >
                <Send className="w-4 h-4" />
              </button>
            ) : (
              <button
                type="button"
                onClick={startVoiceRecording}
                className="min-h-[44px] min-w-[44px] rounded-xl bg-emerald-500/15 text-emerald-400 hover:bg-emerald-500/25 flex items-center justify-center transition shrink-0"
                aria-label="Record voice note"
              >
                <Mic className="w-5 h-5" />
              </button>
            )}
          </form>
        )}
      </div>

      {/* Image Lightbox */}
      {lightboxImage && (
        <div
          onClick={() => setLightboxImage(null)}
          className="fixed inset-0 z-50 bg-black/90 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <button
            type="button"
            onClick={() => setLightboxImage(null)}
            className="absolute top-4 right-4 w-11 h-11 rounded-full bg-white/10 text-white flex items-center justify-center"
            aria-label="Close preview"
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={lightboxImage}
            alt="Full resolution preview"
            referrerPolicy="no-referrer"
            className="max-w-full max-h-[88vh] rounded-xl object-contain"
          />
        </div>
      )}
    </div>
  );
};
