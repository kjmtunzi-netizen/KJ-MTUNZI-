export type NavTab = 'chats' | 'groups' | 'calls' | 'music' | 'discover' | 'profile';

export interface User {
  id: number;
  uid: string;
  email: string;
  username: string;
  displayName: string;
  bio: string;
  avatarUrl: string | null;
  role: 'admin' | 'member' | string;
  lastSeenAt: string | null;
  createdAt: string | null;
  online?: boolean;
}

export interface MessageSender {
  id: number;
  displayName: string;
  username: string;
  avatarUrl: string | null;
}

export interface Message {
  id: number | string;
  clientMsgId?: string | null;
  senderId: number;
  recipientId: number | null;
  groupId: number | null;
  type: 'text' | 'image' | 'video' | 'voice';
  content: string;
  mediaUrl: string | null;
  mediaDuration: number | null;
  readAt: string | null;
  createdAt: string;
  sender?: MessageSender | null;
  pendingOffline?: boolean;
}

export interface Conversation {
  peer: User;
  lastMessage: Message;
  unreadCount: number;
}

export interface Group {
  id: number;
  name: string;
  description: string;
  avatarUrl: string | null;
  isPublic: boolean;
  inviteCode: string;
  createdBy: number;
  createdAt: string;
  myRole?: 'admin' | 'moderator' | 'member' | string | null;
  isMember?: boolean;
  memberCount: number;
  onlineCount: number;
  lastMessage?: Message | null;
}

export interface GroupMember extends User {
  groupRole: 'admin' | 'moderator' | 'member' | string;
  joinedAt: string;
}

export interface MusicTrack {
  id: number;
  title: string;
  artist: string;
  album: string;
  audioUrl: string;
  coverUrl: string | null;
  durationSeconds: number;
  uploadedBy: number;
  createdAt: string;
}

export interface CallLog {
  id: number;
  callerId: number;
  calleeId: number;
  callType: string;
  status: string;
  startedAt: string;
  endedAt: string | null;
  direction: 'incoming' | 'outgoing';
  peer: User | null;
}

export interface IncomingCall {
  callLogId: number | null;
  caller: {
    id: number;
    displayName: string;
    username: string;
    avatarUrl: string | null;
  };
  sdp: RTCSessionDescriptionInit;
}

export interface QueuedMessage {
  clientMsgId: string;
  recipientId: number | null;
  groupId: number | null;
  type: 'text';
  content: string;
  createdAt: string;
}
