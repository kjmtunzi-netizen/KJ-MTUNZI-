import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  CheckCheck,
  Compass,
  MessageCircle,
  Music2,
  Phone,
  Search,
  User as UserIcon,
  Users,
} from 'lucide-react';
import { AuthView } from './components/AuthView.tsx';
import { Avatar } from './components/Avatar.tsx';
import { CallsView } from './components/CallsView.tsx';
import { ChatThread } from './components/ChatThread.tsx';
import { DiscoverView } from './components/DiscoverView.tsx';
import { GlobalMusicPlayer } from './components/GlobalMusicPlayer.tsx';
import { GroupsView } from './components/GroupsView.tsx';
import { MusicView } from './components/MusicView.tsx';
import { OfflineIndicator } from './components/OfflineIndicator.tsx';
import { ProfileView } from './components/ProfileView.tsx';
import { PWAInstallButton } from './components/PWAInstallButton.tsx';
import { CallState, VideoCallOverlay } from './components/VideoCallOverlay.tsx';
import { MusicPlayerProvider, useMusicPlayer } from './contexts/MusicPlayerContext.tsx';
import { useOnlineStatus } from './hooks/useOnlineStatus.ts';
import { useWebSocket, WsEvent } from './hooks/useWebSocket.ts';
import { apiFetch, setMemoryAuthToken } from './lib/api.ts';
import { firebaseAuth } from './lib/firebase.ts';
import { offlineStore } from './lib/offlineStore.ts';
import { Conversation, Group, Message, MusicTrack, NavTab, User } from './types.ts';

function KJConnectWorkspace() {
  const [user, setUser] = useState<User | null>(null);
  const [bootstrapping, setBootstrapping] = useState(true);
  const [activeTab, setActiveTab] = useState<NavTab>('chats');

  // Chats state
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [chatSearch, setChatSearch] = useState('');
  const [selectedPeer, setSelectedPeer] = useState<User | null>(null);
  const [dmMessages, setDmMessages] = useState<Message[]>([]);
  const [contacts, setContacts] = useState<User[]>([]);

  // Groups state
  const [groups, setGroups] = useState<Group[]>([]);
  const [selectedGroup, setSelectedGroup] = useState<Group | null>(null);
  const [groupMessages, setGroupMessages] = useState<Message[]>([]);

  // Typing indicators
  const [dmTyping, setDmTyping] = useState<Record<number, boolean>>({});
  const [groupTyping, setGroupTyping] = useState<Record<number, string>>({});

  // Offline & Sync
  const isOnline = useOnlineStatus();
  const [queuedCount, setQueuedCount] = useState(0);
  const [syncingOutbox, setSyncingOutbox] = useState(false);

  // Toast notice (e.g. call unavailable)
  const [notice, setNotice] = useState('');

  // WebRTC Call state
  const [callState, setCallState] = useState<CallState>({ status: 'idle' });
  const callSignalRef = useRef<{
    handleAnswered: (sdp: RTCSessionDescriptionInit, callLogId: number | null) => void;
    handleIce: (candidate: RTCIceCandidateInit) => void;
    handleEnded: () => void;
  } | null>(null);

  const { setTracks } = useMusicPlayer();

  // Refs for WebSocket handler freshness
  const selectedPeerRef = useRef(selectedPeer);
  const selectedGroupRef = useRef(selectedGroup);
  const userRef = useRef(user);
  selectedPeerRef.current = selectedPeer;
  selectedGroupRef.current = selectedGroup;
  userRef.current = user;

  const showNotice = useCallback((msg: string) => {
    setNotice(msg);
    setTimeout(() => setNotice(''), 3200);
  }, []);

  const refreshQueuedCount = useCallback(async () => {
    const outbox = await offlineStore.getOutbox();
    setQueuedCount(outbox.length);
  }, []);

  const loadWorkspaceData = useCallback(
    async (u: User) => {
      // Load cached data immediately for instant offline-first render
      const [cachedConvs, cachedGroups, cachedMusic] = await Promise.all([
        offlineStore.getConversations(u.id),
        offlineStore.getGroups(u.id),
        offlineStore.getMusicTracks(),
      ]);
      if (cachedConvs) setConversations(cachedConvs);
      if (cachedGroups) setGroups(cachedGroups);
      if (cachedMusic) setTracks(cachedMusic);

      // Fetch fresh state from PostgreSQL API
      try {
        const [convRes, grpRes, musicRes, usersRes] = await Promise.all([
          apiFetch<{ conversations: Conversation[] }>('/api/conversations'),
          apiFetch<{ groups: Group[] }>('/api/groups'),
          apiFetch<{ tracks: MusicTrack[] }>('/api/music'),
          apiFetch<{ users: User[] }>('/api/users/search'),
        ]);
        setConversations(convRes.conversations);
        setGroups(grpRes.groups);
        setTracks(musicRes.tracks);
        setContacts(usersRes.users);
        offlineStore.saveConversations(u.id, convRes.conversations);
        offlineStore.saveGroups(u.id, grpRes.groups);
        offlineStore.saveMusicTracks(musicRes.tracks);
      } catch {
        // Offline or transient network error; cached data stays visible
      }
    },
    [setTracks]
  );

  // Bootstrap existing session on mount
  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const res = await apiFetch<{ user: User }>('/api/auth/me');
        if (mounted && res.user) {
          setUser(res.user);
          await loadWorkspaceData(res.user);
        }
      } catch {
        // Not logged in yet
      } finally {
        if (mounted) setBootstrapping(false);
      }
    })();
    refreshQueuedCount();
    return () => {
      mounted = false;
    };
  }, [loadWorkspaceData, refreshQueuedCount]);

  // Outbox synchronization when online
  const flushOfflineOutbox = useCallback(async () => {
    if (!userRef.current || !navigator.onLine) return;
    const outbox = await offlineStore.getOutbox();
    if (outbox.length === 0) {
      setQueuedCount(0);
      return;
    }

    setSyncingOutbox(true);
    for (const item of outbox) {
      try {
        const res = await apiFetch<{ message: Message }>('/api/messages', {
          method: 'POST',
          body: JSON.stringify(item),
        });
        await offlineStore.removeFromOutbox(item.clientMsgId);
        if (item.recipientId && selectedPeerRef.current?.id === item.recipientId) {
          setDmMessages((prev) =>
            prev.map((m) => (m.clientMsgId === item.clientMsgId ? res.message : m))
          );
        }
        if (item.groupId && selectedGroupRef.current?.id === item.groupId) {
          setGroupMessages((prev) =>
            prev.map((m) => (m.clientMsgId === item.clientMsgId ? res.message : m))
          );
        }
      } catch {
        // Keep in outbox for next retry
      }
    }
    const remaining = await offlineStore.getOutbox();
    setQueuedCount(remaining.length);
    setSyncingOutbox(false);
  }, []);

  useEffect(() => {
    if (isOnline && user) {
      flushOfflineOutbox();
    }
  }, [isOnline, user, flushOfflineOutbox]);

  // WebSocket event dispatcher
  const handleWsEvent = useCallback(
    (evt: WsEvent) => {
      const me = userRef.current;
      if (!me) return;

      if (evt.type === 'auth:ready') {
        const onlineSet = new Set(evt.onlineUserIds);
        setConversations((prev) =>
          prev.map((c) => ({ ...c, peer: { ...c.peer, online: onlineSet.has(c.peer.id) } }))
        );
        setContacts((prev) => prev.map((u) => ({ ...u, online: onlineSet.has(u.id) })));
        if (selectedPeerRef.current) {
          setSelectedPeer((p) => (p ? { ...p, online: onlineSet.has(p.id) } : p));
        }
        return;
      }

      if (evt.type === 'presence:update') {
        setConversations((prev) =>
          prev.map((c) =>
            c.peer.id === evt.userId
              ? { ...c, peer: { ...c.peer, online: evt.online, lastSeenAt: evt.lastSeenAt } }
              : c
          )
        );
        setContacts((prev) =>
          prev.map((u) =>
            u.id === evt.userId ? { ...u, online: evt.online, lastSeenAt: evt.lastSeenAt } : u
          )
        );
        if (selectedPeerRef.current?.id === evt.userId) {
          setSelectedPeer((p) =>
            p ? { ...p, online: evt.online, lastSeenAt: evt.lastSeenAt } : p
          );
        }
        return;
      }

      if (evt.type === 'chat:message') {
        const msg: Message = evt.message;
        if (msg.groupId) {
          if (selectedGroupRef.current?.id === msg.groupId) {
            setGroupMessages((prev) => {
              if (
                prev.some(
                  (m) =>
                    m.id === msg.id ||
                    (msg.clientMsgId && m.clientMsgId === msg.clientMsgId)
                )
              ) {
                return prev.map((m) =>
                  msg.clientMsgId && m.clientMsgId === msg.clientMsgId ? msg : m
                );
              }
              const next = [...prev, msg];
              offlineStore.saveMessages(`group_${msg.groupId}`, next);
              return next;
            });
          }
          setGroups((prev) =>
            prev.map((g) => (g.id === msg.groupId ? { ...g, lastMessage: msg } : g))
          );
        } else {
          const peerId = msg.senderId === me.id ? msg.recipientId : msg.senderId;
          if (peerId && selectedPeerRef.current?.id === peerId) {
            setDmMessages((prev) => {
              if (
                prev.some(
                  (m) =>
                    m.id === msg.id ||
                    (msg.clientMsgId && m.clientMsgId === msg.clientMsgId)
                )
              ) {
                return prev.map((m) =>
                  msg.clientMsgId && m.clientMsgId === msg.clientMsgId ? msg : m
                );
              }
              const next = [...prev, msg];
              offlineStore.saveMessages(`dm_${peerId}`, next);
              return next;
            });
            if (msg.senderId === peerId) {
              apiFetch(`/api/messages/dm/${peerId}/read`, { method: 'POST' }).catch(() => {});
            }
          }

          if (peerId) {
            setConversations((prev) => {
              const idx = prev.findIndex((c) => c.peer.id === peerId);
              if (idx >= 0) {
                const existing = prev[idx];
                const unreadDelta =
                  msg.senderId === peerId && selectedPeerRef.current?.id !== peerId ? 1 : 0;
                const updated: Conversation = {
                  ...existing,
                  lastMessage: msg,
                  unreadCount: existing.unreadCount + unreadDelta,
                };
                return [updated, ...prev.filter((_, i) => i !== idx)];
              }
              // New peer conversation
              if (evt.sender && evt.sender.id === peerId) {
                const newConv: Conversation = {
                  peer: { ...evt.sender, online: true },
                  lastMessage: msg,
                  unreadCount: selectedPeerRef.current?.id === peerId ? 0 : 1,
                };
                return [newConv, ...prev];
              }
              apiFetch<{ conversations: Conversation[] }>('/api/conversations')
                .then((r) => setConversations(r.conversations))
                .catch(() => {});
              return prev;
            });
          }
        }
        return;
      }

      if (evt.type === 'chat:read_ack') {
        if (selectedPeerRef.current?.id === evt.readerId) {
          setDmMessages((prev) =>
            prev.map((m) =>
              m.senderId === me.id && !m.readAt ? { ...m, readAt: evt.readAt } : m
            )
          );
        }
        return;
      }

      if (evt.type === 'chat:typing') {
        if (evt.groupId) {
          if (evt.senderId !== me.id) {
            setGroupTyping((prev) => ({
              ...prev,
              [evt.groupId!]: evt.isTyping ? `${evt.senderName || 'Someone'} is typing…` : '',
            }));
          }
        } else {
          setDmTyping((prev) => ({ ...prev, [evt.senderId]: evt.isTyping }));
        }
        return;
      }

      if (evt.type === 'music:updated') {
        if (evt.action === 'added' && evt.track) {
          setTracks((prev) => [evt.track, ...prev.filter((t) => t.id !== evt.track.id)]);
        } else if (evt.action === 'edited' && evt.track) {
          setTracks((prev) => prev.map((t) => (t.id === evt.track.id ? evt.track : t)));
        } else if (evt.action === 'deleted' && evt.trackId) {
          setTracks((prev) => prev.filter((t) => t.id !== evt.trackId));
        }
        return;
      }

      // WebRTC Signaling
      if (evt.type === 'call:incoming') {
        setCallState({ status: 'incoming', incoming: evt });
      } else if (evt.type === 'call:answered') {
        callSignalRef.current?.handleAnswered(evt.sdp, evt.callLogId);
      } else if (evt.type === 'call:ice') {
        callSignalRef.current?.handleIce(evt.candidate);
      } else if (evt.type === 'call:rejected') {
        callSignalRef.current?.handleEnded();
        showNotice('Call was declined');
      } else if (evt.type === 'call:ended') {
        callSignalRef.current?.handleEnded();
      } else if (evt.type === 'call:unavailable') {
        callSignalRef.current?.handleEnded();
        showNotice(evt.reason || 'User is currently offline');
      }
    },
    [setTracks, showNotice]
  );

  const handleWsReconnect = useCallback(() => {
    flushOfflineOutbox();
    if (userRef.current) {
      loadWorkspaceData(userRef.current);
    }
  }, [flushOfflineOutbox, loadWorkspaceData]);

  const { sendWs } = useWebSocket(user?.id ?? null, handleWsEvent, handleWsReconnect);

  const openDirectChat = useCallback(async (peer: User) => {
    setActiveTab('chats');
    setSelectedPeer(peer);
    setConversations((prev) =>
      prev.map((c) => (c.peer.id === peer.id ? { ...c, unreadCount: 0 } : c))
    );

    const threadKey = `dm_${peer.id}`;
    const cached = await offlineStore.getMessages(threadKey);
    if (cached) setDmMessages(cached);
    else setDmMessages([]);

    try {
      const res = await apiFetch<{ peer: User; messages: Message[] }>(
        `/api/messages/dm/${peer.id}`
      );
      setSelectedPeer(res.peer);
      setDmMessages(res.messages);
      offlineStore.saveMessages(threadKey, res.messages);
    } catch {
      // keep cached view when offline
    }
  }, []);

  const handleStartVideoCall = useCallback(
    (peer: User) => {
      if (!isOnline) {
        showNotice('Reconnect to the internet to place video calls.');
        return;
      }
      setCallState({ status: 'outgoing', peer, callLogId: null });
    },
    [isOnline, showNotice]
  );

  const handleLogout = async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    try {
      await firebaseAuth.signOut();
    } catch {
      // ignore
    }
    setMemoryAuthToken(null);
    setUser(null);
    setSelectedPeer(null);
    setSelectedGroup(null);
    setConversations([]);
    setGroups([]);
  };

  if (bootstrapping) {
    return (
      <div className="min-h-screen bg-[#090B0A] flex flex-col items-center justify-center gap-3">
        <img src="/icon.svg" alt="KJ CONNECT" className="w-12 h-12 rounded-2xl" />
        <p className="font-display text-sm font-semibold text-zinc-300">Loading KJ CONNECT…</p>
      </div>
    );
  }

  if (!user) {
    return (
      <>
        <OfflineIndicator queuedCount={queuedCount} syncing={syncingOutbox} />
        <AuthView
          onAuthenticated={(authedUser) => {
            setUser(authedUser);
            loadWorkspaceData(authedUser);
          }}
        />
      </>
    );
  }

  const totalUnreadDms = conversations.reduce((sum, c) => sum + (c.unreadCount || 0), 0);

  const navItems: { id: NavTab; label: string; icon: React.FC<{ className?: string }>; badge?: number }[] = [
    { id: 'chats', label: 'Chats', icon: MessageCircle, badge: totalUnreadDms },
    { id: 'groups', label: 'Groups', icon: Users },
    { id: 'calls', label: 'Calls', icon: Phone },
    { id: 'music', label: 'KJ Music', icon: Music2 },
    { id: 'discover', label: 'Discover', icon: Compass },
    { id: 'profile', label: 'Profile', icon: UserIcon },
  ];

  const filteredConversations = conversations.filter(
    (c) =>
      c.peer.displayName.toLowerCase().includes(chatSearch.toLowerCase()) ||
      c.peer.username.toLowerCase().includes(chatSearch.toLowerCase())
  );

  const hideMobileChrome =
    (activeTab === 'chats' && Boolean(selectedPeer)) ||
    (activeTab === 'groups' && Boolean(selectedGroup));

  return (
    <div className="h-[100dvh] w-full bg-[#090B0A] text-zinc-100 flex flex-col md:flex-row overflow-hidden">
      <OfflineIndicator queuedCount={queuedCount} syncing={syncingOutbox} />

      {notice && (
        <div className="fixed top-14 left-1/2 -translate-x-1/2 z-50 rounded-xl bg-[#151B18] border border-emerald-500/30 px-4 py-2.5 text-xs font-medium text-emerald-200 shadow-2xl">
          {notice}
        </div>
      )}

      {/* Desktop Left Navigation Rail */}
      <aside className="hidden md:flex w-20 lg:w-60 flex-col justify-between border-r border-white/[0.07] bg-[#0B0E0C] p-3 lg:p-4 shrink-0">
        <div className="space-y-6">
          <div className="flex items-center gap-3 px-2 pt-1">
            <img src="/icon.svg" alt="KJ CONNECT" className="w-9 h-9 rounded-xl shrink-0" />
            <span className="hidden lg:block font-display text-base font-bold text-white tracking-tight whitespace-nowrap">
              KJ CONNECT
            </span>
          </div>

          <nav className="space-y-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`w-full min-h-[44px] px-3 rounded-xl flex items-center justify-center lg:justify-between transition ${
                    active
                      ? 'bg-emerald-500/15 text-emerald-400 font-semibold'
                      : 'text-zinc-400 hover:text-white hover:bg-white/[0.04]'
                  }`}
                >
                  <span className="flex items-center gap-3">
                    <Icon className="w-5 h-5 shrink-0" />
                    <span className="hidden lg:inline text-sm whitespace-nowrap">{item.label}</span>
                  </span>
                  {item.badge && item.badge > 0 ? (
                    <span className="hidden lg:inline font-mono text-[11px] bg-emerald-500 text-zinc-950 font-bold px-1.5 py-0.5 rounded-md">
                      {item.badge}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="space-y-3">
          <div className="hidden lg:block">
            <PWAInstallButton />
          </div>
          <button
            type="button"
            onClick={() => setActiveTab('profile')}
            className="w-full p-2 rounded-xl hover:bg-white/[0.04] flex items-center gap-2.5 text-left transition"
          >
            <Avatar src={user.avatarUrl} name={user.displayName} size="sm" online />
            <div className="hidden lg:block min-w-0">
              <p className="text-xs font-semibold text-white truncate">{user.displayName}</p>
              <p className="text-[11px] text-zinc-500 truncate">
                {user.role === 'admin' ? 'KJ Admin' : `@${user.username}`}
              </p>
            </div>
          </button>
        </div>
      </aside>

      {/* Main Content + Persistent Music Player */}
      <div className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden">
        {/* Mobile Compact Top Header (hidden when inside active chat thread so thread header takes over) */}
        {!hideMobileChrome && (
          <header className="md:hidden h-12 px-4 border-b border-white/[0.07] bg-[#0B0E0C] flex items-center justify-between shrink-0">
            <div className="flex items-center gap-2.5">
              <img src="/icon.svg" alt="KJ CONNECT" className="w-7 h-7 rounded-lg" />
              <span className="font-display text-sm font-bold text-white">KJ CONNECT</span>
            </div>
            <PWAInstallButton compact />
          </header>
        )}

        {/* Active Workspace Pane */}
        <main className="flex-1 min-h-0 overflow-hidden">
          {activeTab === 'chats' && (
            <div className="flex h-full overflow-hidden">
              {/* Conversations List */}
              <div
                className={`${
                  selectedPeer ? 'hidden md:flex' : 'flex'
                } w-full md:w-80 lg:w-96 flex-col border-r border-white/[0.07] bg-[#0B0E0C] shrink-0`}
              >
                <div className="p-4 border-b border-white/[0.07] space-y-3">
                  <div className="flex items-center justify-between">
                    <h1 className="font-display text-lg font-bold text-white">Chats</h1>
                    <button
                      type="button"
                      onClick={() => setActiveTab('discover')}
                      className="text-xs font-medium text-emerald-400 hover:underline"
                    >
                      New Chat
                    </button>
                  </div>
                  <div className="relative">
                    <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={chatSearch}
                      onChange={(e) => setChatSearch(e.target.value)}
                      placeholder="Search conversations…"
                      className="w-full min-h-[40px] rounded-xl bg-[#131815] border border-white/[0.06] pl-9 pr-3 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-emerald-500"
                    />
                  </div>
                </div>

                <div className="flex-1 overflow-y-auto divide-y divide-white/[0.04]">
                  {filteredConversations.length === 0 && (
                    <div className="p-8 text-center">
                      <MessageCircle className="w-8 h-8 text-zinc-600 mx-auto mb-2" />
                      <p className="text-sm font-medium text-zinc-300">No conversations yet</p>
                      <p className="text-xs text-zinc-500 mt-1">
                        Open Discover to find registered people and start messaging.
                      </p>
                      <button
                        type="button"
                        onClick={() => setActiveTab('discover')}
                        className="mt-4 min-h-[40px] px-4 rounded-xl bg-emerald-500 text-zinc-950 text-xs font-semibold"
                      >
                        Browse People
                      </button>
                    </div>
                  )}

                  {filteredConversations.map((conv) => {
                    const active = selectedPeer?.id === conv.peer.id;
                    const last = conv.lastMessage;
                    const preview =
                      last.type === 'image'
                        ? 'Photo'
                        : last.type === 'video'
                        ? 'Video'
                        : last.type === 'voice'
                        ? 'Voice note'
                        : last.content;

                    return (
                      <button
                        key={conv.peer.id}
                        type="button"
                        onClick={() => openDirectChat(conv.peer)}
                        className={`w-full px-4 py-3.5 flex items-center gap-3 text-left transition ${
                          active ? 'bg-emerald-500/10' : 'hover:bg-white/[0.03]'
                        }`}
                      >
                        <Avatar
                          src={conv.peer.avatarUrl}
                          name={conv.peer.displayName}
                          size="md"
                          online={conv.peer.online}
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-sm font-semibold text-white truncate">
                              {conv.peer.displayName}
                            </span>
                            <span className="font-mono text-[10px] text-zinc-500 shrink-0">
                              {new Date(last.createdAt).toLocaleTimeString([], {
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-2 mt-0.5">
                            <p className="text-xs text-zinc-400 truncate flex items-center gap-1">
                              {last.senderId === user.id && (
                                <span className="inline-flex shrink-0">
                                  {last.readAt ? (
                                    <CheckCheck className="w-3.5 h-3.5 text-emerald-400" />
                                  ) : (
                                    <Check className="w-3.5 h-3.5 text-zinc-500" />
                                  )}
                                </span>
                              )}
                              <span className="truncate">{preview}</span>
                            </p>
                            {conv.unreadCount > 0 && (
                              <span className="font-mono text-[10px] font-bold bg-emerald-500 text-zinc-950 px-1.5 py-0.5 rounded-md shrink-0">
                                {conv.unreadCount}
                              </span>
                            )}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Active DM Thread */}
              <div className={`${selectedPeer ? 'flex' : 'hidden md:flex'} flex-1 flex-col min-w-0`}>
                {selectedPeer ? (
                  <ChatThread
                    currentUser={user}
                    mode="dm"
                    peer={selectedPeer}
                    messages={dmMessages}
                    setMessages={setDmMessages}
                    isOnline={isOnline}
                    typingText={dmTyping[selectedPeer.id] ? 'Typing…' : undefined}
                    sendWs={sendWs}
                    onBack={() => setSelectedPeer(null)}
                    onStartVideoCall={handleStartVideoCall}
                    onRefreshQueuedCount={refreshQueuedCount}
                  />
                ) : (
                  <div className="flex-1 flex flex-col items-center justify-center text-center p-8">
                    <MessageCircle className="w-10 h-10 text-emerald-500/40 mb-3" />
                    <h2 className="font-display text-lg font-semibold text-white">
                      KJ CONNECT Messaging
                    </h2>
                    <p className="text-xs text-zinc-400 mt-1 max-w-xs">
                      Select a conversation or discover someone new to send real-time texts, media, voice notes, or start a video call.
                    </p>
                  </div>
                )}
              </div>
            </div>
          )}

          {activeTab === 'groups' && (
            <GroupsView
              currentUser={user}
              groups={groups}
              setGroups={setGroups}
              selectedGroup={selectedGroup}
              setSelectedGroup={setSelectedGroup}
              groupMessages={groupMessages}
              setGroupMessages={setGroupMessages}
              isOnline={isOnline}
              typingMap={groupTyping}
              sendWs={sendWs}
              onRefreshQueuedCount={refreshQueuedCount}
            />
          )}

          {activeTab === 'calls' && (
            <CallsView contacts={contacts} onStartVideoCall={handleStartVideoCall} />
          )}

          {activeTab === 'music' && <MusicView currentUser={user} />}

          {activeTab === 'discover' && (
            <DiscoverView
              onOpenDirectChat={openDirectChat}
              onStartVideoCall={handleStartVideoCall}
              onJoinedGroup={(grp) => {
                setGroups((prev) =>
                  prev.some((g) => g.id === grp.id) ? prev : [grp, ...prev]
                );
                setSelectedGroup(grp);
                setActiveTab('groups');
              }}
            />
          )}

          {activeTab === 'profile' && (
            <ProfileView
              currentUser={user}
              onUserUpdated={(updated) => setUser(updated)}
              onLogout={handleLogout}
            />
          )}
        </main>

        {/* Persistent Global Music Player (keeps playing across all tabs) */}
        <GlobalMusicPlayer onOpenLibrary={() => setActiveTab('music')} />

        {/* Mobile Bottom Navigation Bar */}
        {!hideMobileChrome && (
          <nav className="md:hidden grid grid-cols-6 items-center h-14 pb-safe bg-[#0B0E0C]/95 backdrop-blur-md border-t border-white/[0.08] shrink-0">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`relative h-full flex flex-col items-center justify-center gap-0.5 transition ${
                    active ? 'text-emerald-400' : 'text-zinc-500 hover:text-zinc-200'
                  }`}
                >
                  <Icon className="w-5 h-5" />
                  <span className="text-[10px] font-medium tracking-tight truncate max-w-full px-0.5">
                    {item.label === 'KJ Music' ? 'Music' : item.label}
                  </span>
                  {item.badge && item.badge > 0 ? (
                    <span className="absolute top-1.5 right-2.5 w-2 h-2 rounded-full bg-emerald-400" />
                  ) : null}
                </button>
              );
            })}
          </nav>
        )}
      </div>

      {/* WebRTC 1-to-1 Video Call Overlay */}
      <VideoCallOverlay
        callState={callState}
        setCallState={setCallState}
        sendWs={sendWs}
        signalRef={callSignalRef}
      />
    </div>
  );
}

export default function App() {
  return (
    <MusicPlayerProvider>
      <KJConnectWorkspace />
    </MusicPlayerProvider>
  );
}
