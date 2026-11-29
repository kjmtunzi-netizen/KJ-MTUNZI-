import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  Copy,
  Globe,
  Link as LinkIcon,
  Lock,
  LogOut,
  Plus,
  Search,
  Shield,
  Users,
  X,
} from 'lucide-react';
import { apiFetch, uploadMediaWithProgress } from '../lib/api.ts';
import { offlineStore } from '../lib/offlineStore.ts';
import { Group, GroupMember, Message, User } from '../types.ts';
import { Avatar } from './Avatar.tsx';
import { ChatThread } from './ChatThread.tsx';

interface GroupsViewProps {
  currentUser: User;
  groups: Group[];
  setGroups: React.Dispatch<React.SetStateAction<Group[]>>;
  selectedGroup: Group | null;
  setSelectedGroup: React.Dispatch<React.SetStateAction<Group | null>>;
  groupMessages: Message[];
  setGroupMessages: React.Dispatch<React.SetStateAction<Message[]>>;
  isOnline: boolean;
  typingMap: Record<number, string>;
  sendWs: (payload: unknown) => boolean;
  onRefreshQueuedCount: () => void;
}

export const GroupsView: React.FC<GroupsViewProps> = ({
  currentUser,
  groups,
  setGroups,
  selectedGroup,
  setSelectedGroup,
  groupMessages,
  setGroupMessages,
  isOnline,
  typingMap,
  sendWs,
  onRefreshQueuedCount,
}) => {
  const [search, setSearch] = useState('');
  const [showCreate, setShowCreate] = useState(false);
  const [showJoinCode, setShowJoinCode] = useState(false);
  const [showInfo, setShowInfo] = useState(false);

  // Create form
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newPublic, setNewPublic] = useState(true);
  const [newAvatar, setNewAvatar] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  // Join invite
  const [inviteInput, setInviteInput] = useState('');
  const [inviteError, setInviteError] = useState('');

  // Group details
  const [members, setMembers] = useState<GroupMember[]>([]);
  const [copiedCode, setCopiedCode] = useState(false);
  const [editingGroup, setEditingGroup] = useState(false);
  const [editName, setEditName] = useState('');
  const [editDesc, setEditDesc] = useState('');

  const avatarInputRef = useRef<HTMLInputElement | null>(null);
  const editAvatarInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!selectedGroup) return;
    setShowInfo(false);
    setEditingGroup(false);

    const threadKey = `group_${selectedGroup.id}`;
    offlineStore.getMessages(threadKey).then((cached) => {
      if (cached && cached.length > 0) setGroupMessages(cached);
    });

    apiFetch<{ messages: Message[] }>(`/api/messages/group/${selectedGroup.id}`)
      .then((res) => {
        setGroupMessages(res.messages);
        offlineStore.saveMessages(threadKey, res.messages);
      })
      .catch(() => {});

    apiFetch<{ group: Group; members: GroupMember[] }>(`/api/groups/${selectedGroup.id}`)
      .then((res) => {
        setMembers(res.members);
        setSelectedGroup(res.group);
      })
      .catch(() => {});
  }, [selectedGroup?.id]);

  const handleAvatarUpload = async (file: File, forEdit = false) => {
    try {
      const uploaded = await uploadMediaWithProgress(file, file.name, 'group_avatar');
      if (forEdit && selectedGroup) {
        const res = await apiFetch<{ group: Group }>(`/api/groups/${selectedGroup.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ avatarUrl: uploaded.url }),
        });
        setSelectedGroup((prev) => (prev ? { ...prev, avatarUrl: res.group.avatarUrl } : prev));
        setGroups((prev) =>
          prev.map((g) => (g.id === res.group.id ? { ...g, avatarUrl: res.group.avatarUrl } : g))
        );
      } else {
        setNewAvatar(uploaded.url);
      }
    } catch {
      // ignore
    }
  };

  const handleCreateGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    setCreating(true);
    try {
      const res = await apiFetch<{ group: Group }>('/api/groups', {
        method: 'POST',
        body: JSON.stringify({
          name: newName,
          description: newDesc,
          isPublic: newPublic,
          avatarUrl: newAvatar,
        }),
      });
      setGroups((prev) => [res.group, ...prev]);
      setSelectedGroup(res.group);
      setShowCreate(false);
      setNewName('');
      setNewDesc('');
      setNewAvatar(null);
    } finally {
      setCreating(false);
    }
  };

  const handleJoinByCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setInviteError('');
    try {
      const res = await apiFetch<{ group: Group }>('/api/groups/join-invite', {
        method: 'POST',
        body: JSON.stringify({ inviteCode: inviteInput }),
      });
      const refreshed = await apiFetch<{ groups: Group[] }>('/api/groups');
      setGroups(refreshed.groups);
      const joined = refreshed.groups.find((g) => g.id === res.group.id) || res.group;
      setSelectedGroup(joined);
      setShowJoinCode(false);
      setInviteInput('');
    } catch (err: any) {
      setInviteError(err.message || 'Invalid invite code');
    }
  };

  const handleLeaveGroup = async () => {
    if (!selectedGroup) return;
    await apiFetch(`/api/groups/${selectedGroup.id}/leave`, { method: 'POST' });
    setGroups((prev) => prev.filter((g) => g.id !== selectedGroup.id));
    setSelectedGroup(null);
    setShowInfo(false);
  };

  const handleSaveGroupEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedGroup) return;
    const res = await apiFetch<{ group: Group }>(`/api/groups/${selectedGroup.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ name: editName, description: editDesc }),
    });
    setSelectedGroup((prev) =>
      prev ? { ...prev, name: res.group.name, description: res.group.description } : prev
    );
    setGroups((prev) =>
      prev.map((g) =>
        g.id === res.group.id ? { ...g, name: res.group.name, description: res.group.description } : g
      )
    );
    setEditingGroup(false);
  };

  const handleToggleMemberRole = async (member: GroupMember) => {
    if (!selectedGroup) return;
    const nextRole = member.groupRole === 'moderator' ? 'member' : 'moderator';
    await apiFetch(`/api/groups/${selectedGroup.id}/members/${member.id}/role`, {
      method: 'PATCH',
      body: JSON.stringify({ role: nextRole }),
    });
    setMembers((prev) =>
      prev.map((m) => (m.id === member.id ? { ...m, groupRole: nextRole } : m))
    );
  };

  const filteredGroups = groups.filter(
    (g) =>
      g.name.toLowerCase().includes(search.toLowerCase()) ||
      g.description.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div className="flex h-full overflow-hidden">
      {/* Groups List Pane */}
      <div
        className={`${
          selectedGroup ? 'hidden md:flex' : 'flex'
        } w-full md:w-80 lg:w-96 flex-col border-r border-white/[0.07] bg-[#0B0E0C] shrink-0`}
      >
        <div className="p-4 border-b border-white/[0.07] space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h1 className="font-display text-lg font-bold text-white">Groups</h1>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setShowJoinCode(true)}
                className="min-h-[38px] px-2.5 rounded-xl bg-white/5 text-zinc-200 hover:bg-white/10 text-xs font-medium flex items-center gap-1.5"
              >
                <LinkIcon className="w-3.5 h-3.5 text-emerald-400" />
                <span>Invite</span>
              </button>
              <button
                type="button"
                onClick={() => setShowCreate(true)}
                className="min-h-[38px] px-3 rounded-xl bg-emerald-500 text-zinc-950 hover:bg-emerald-400 text-xs font-semibold flex items-center gap-1"
              >
                <Plus className="w-4 h-4" />
                <span>New</span>
              </button>
            </div>
          </div>

          <div className="relative">
            <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search your groups…"
              className="w-full min-h-[40px] rounded-xl bg-[#131815] border border-white/[0.06] pl-9 pr-3 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-emerald-500"
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-white/[0.04]">
          {filteredGroups.length === 0 && (
            <div className="p-8 text-center">
              <Users className="w-8 h-8 text-zinc-600 mx-auto mb-2" />
              <p className="text-sm font-medium text-zinc-300">No groups yet</p>
              <p className="text-xs text-zinc-500 mt-1">
                Create a group, join via invite code, or browse public rooms in Discover.
              </p>
            </div>
          )}

          {filteredGroups.map((g) => {
            const active = selectedGroup?.id === g.id;
            return (
              <button
                key={g.id}
                type="button"
                onClick={() => setSelectedGroup(g)}
                className={`w-full px-4 py-3.5 flex items-center gap-3 text-left transition ${
                  active ? 'bg-emerald-500/10' : 'hover:bg-white/[0.03]'
                }`}
              >
                <Avatar src={g.avatarUrl} name={g.name} size="md" isGroup />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-white truncate">{g.name}</span>
                    <span className="text-[11px] text-zinc-500 shrink-0">
                      {g.isPublic ? 'Public' : 'Private'}
                    </span>
                  </div>
                  <p className="text-xs text-zinc-400 truncate mt-0.5">
                    {g.memberCount} members · {g.onlineCount} online
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Group Thread Pane */}
      <div className={`${selectedGroup ? 'flex' : 'hidden md:flex'} flex-1 flex-col min-w-0 relative`}>
        {selectedGroup ? (
          <>
            <ChatThread
              currentUser={currentUser}
              mode="group"
              group={selectedGroup}
              messages={groupMessages}
              setMessages={setGroupMessages}
              isOnline={isOnline}
              typingText={typingMap[selectedGroup.id]}
              sendWs={sendWs}
              onBack={() => setSelectedGroup(null)}
              onOpenGroupInfo={() => {
                setEditName(selectedGroup.name);
                setEditDesc(selectedGroup.description);
                setShowInfo(true);
              }}
              onRefreshQueuedCount={onRefreshQueuedCount}
            />

            {/* Group Info Slide-over Drawer */}
            {showInfo && (
              <div className="absolute inset-y-0 right-0 z-30 w-full sm:w-96 bg-[#0D110F] border-l border-white/10 flex flex-col shadow-2xl">
                <div className="h-14 px-4 border-b border-white/[0.07] flex items-center justify-between">
                  <h3 className="font-display text-sm font-semibold text-white">Group Info</h3>
                  <button
                    type="button"
                    onClick={() => setShowInfo(false)}
                    className="min-h-[38px] min-w-[38px] rounded-lg text-zinc-400 hover:text-white flex items-center justify-center"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="flex-1 overflow-y-auto p-5 space-y-6">
                  <div className="flex flex-col items-center text-center">
                    <div className="relative">
                      <Avatar src={selectedGroup.avatarUrl} name={selectedGroup.name} size="xl" isGroup />
                      {['admin', 'moderator'].includes(selectedGroup.myRole || '') && (
                        <button
                          type="button"
                          onClick={() => editAvatarInputRef.current?.click()}
                          className="absolute bottom-0 right-0 w-7 h-7 rounded-full bg-emerald-500 text-zinc-950 flex items-center justify-center shadow"
                          aria-label="Update group picture"
                        >
                          <Camera className="w-3.5 h-3.5" />
                        </button>
                      )}
                      <input
                        ref={editAvatarInputRef}
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) handleAvatarUpload(f, true);
                        }}
                      />
                    </div>

                    {editingGroup ? (
                      <form onSubmit={handleSaveGroupEdit} className="w-full mt-4 space-y-2.5 text-left">
                        <input
                          type="text"
                          value={editName}
                          onChange={(e) => setEditName(e.target.value)}
                          className="w-full min-h-[40px] rounded-xl bg-[#151A17] border border-white/10 px-3 text-sm text-white"
                          required
                        />
                        <textarea
                          value={editDesc}
                          onChange={(e) => setEditDesc(e.target.value)}
                          rows={2}
                          className="w-full rounded-xl bg-[#151A17] border border-white/10 p-3 text-xs text-white"
                        />
                        <div className="flex gap-2">
                          <button
                            type="submit"
                            className="flex-1 min-h-[38px] rounded-xl bg-emerald-500 text-zinc-950 text-xs font-semibold"
                          >
                            Save
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingGroup(false)}
                            className="px-3 min-h-[38px] rounded-xl bg-white/5 text-zinc-300 text-xs"
                          >
                            Cancel
                          </button>
                        </div>
                      </form>
                    ) : (
                      <>
                        <h4 className="font-display text-lg font-bold text-white mt-3">
                          {selectedGroup.name}
                        </h4>
                        <p className="text-xs text-zinc-400 mt-1">
                          {selectedGroup.isPublic ? 'Public Group' : 'Private Group'} · {members.length} members
                        </p>
                        {selectedGroup.description && (
                          <p className="text-xs text-zinc-300 mt-2">{selectedGroup.description}</p>
                        )}
                        {['admin', 'moderator'].includes(selectedGroup.myRole || '') && (
                          <button
                            type="button"
                            onClick={() => setEditingGroup(true)}
                            className="mt-3 text-xs font-medium text-emerald-400 hover:underline"
                          >
                            Edit group name & description
                          </button>
                        )}
                      </>
                    )}
                  </div>

                  {/* Invite Link */}
                  <div className="rounded-xl bg-[#141916] border border-white/[0.07] p-3.5">
                    <p className="text-xs font-medium text-zinc-400 mb-2">Invite Code</p>
                    <div className="flex items-center justify-between gap-2">
                      <code className="font-mono text-sm text-emerald-400">
                        {selectedGroup.inviteCode}
                      </code>
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard?.writeText(selectedGroup.inviteCode);
                          setCopiedCode(true);
                          setTimeout(() => setCopiedCode(false), 1800);
                        }}
                        className="min-h-[34px] px-2.5 rounded-lg bg-white/5 text-xs text-zinc-200 hover:bg-white/10 flex items-center gap-1"
                      >
                        <Copy className="w-3.5 h-3.5" />
                        <span>{copiedCode ? 'Copied' : 'Copy'}</span>
                      </button>
                    </div>
                  </div>

                  {/* Members List */}
                  <div>
                    <p className="text-xs font-medium text-zinc-400 mb-2.5">
                      Members ({members.filter((m) => m.online).length} online)
                    </p>
                    <div className="space-y-2">
                      {members.map((m) => (
                        <div
                          key={m.id}
                          className="flex items-center justify-between gap-2 py-2 border-b border-white/[0.04]"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <Avatar src={m.avatarUrl} name={m.displayName} size="sm" online={m.online} />
                            <div className="min-w-0">
                              <p className="text-xs font-semibold text-white truncate">
                                {m.displayName} {m.id === currentUser.id ? '(You)' : ''}
                              </p>
                              <p className="text-[11px] text-zinc-500">
                                @{m.username} · {m.groupRole}
                              </p>
                            </div>
                          </div>
                          {selectedGroup.myRole === 'admin' && m.id !== currentUser.id && (
                            <button
                              type="button"
                              onClick={() => handleToggleMemberRole(m)}
                              className="text-[11px] text-emerald-400 hover:underline flex items-center gap-1 shrink-0"
                            >
                              <Shield className="w-3 h-3" />
                              <span>{m.groupRole === 'moderator' ? 'Demote' : 'Make Mod'}</span>
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={handleLeaveGroup}
                    className="w-full min-h-[44px] rounded-xl bg-red-500/10 border border-red-500/25 text-red-400 text-xs font-semibold flex items-center justify-center gap-2 hover:bg-red-500/20"
                  >
                    <LogOut className="w-4 h-4" />
                    <span>Leave Group</span>
                  </button>
                </div>
              </div>
            )}
          </>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center text-center p-8">
            <Users className="w-10 h-10 text-emerald-500/40 mb-3" />
            <h2 className="font-display text-lg font-semibold text-white">Select a Group</h2>
            <p className="text-xs text-zinc-400 mt-1 max-w-xs">
              Choose a group conversation from the left, or create a new public or private room.
            </p>
          </div>
        )}
      </div>

      {/* Create Group Modal */}
      {showCreate && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateGroup}
            className="w-full max-w-md rounded-2xl bg-[#111613] border border-white/10 p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold text-white">Create Group</h3>
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="min-h-[38px] min-w-[38px] rounded-lg text-zinc-400 hover:text-white flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex items-center gap-4">
              <Avatar src={newAvatar} name={newName || 'Group'} size="lg" isGroup />
              <button
                type="button"
                onClick={() => avatarInputRef.current?.click()}
                className="min-h-[38px] px-3 rounded-xl bg-white/5 text-xs font-medium text-zinc-200 hover:bg-white/10"
              >
                Upload Picture
              </button>
              <input
                ref={avatarInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handleAvatarUpload(f, false);
                }}
              />
            </div>

            <div>
              <label className="block text-xs text-zinc-400 mb-1">Group Name</label>
              <input
                type="text"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Studio Sessions"
                required
                className="w-full min-h-[44px] rounded-xl bg-[#161C19] border border-white/10 px-3.5 text-sm text-white"
              />
            </div>

            <div>
              <label className="block text-xs text-zinc-400 mb-1">Description</label>
              <textarea
                value={newDesc}
                onChange={(e) => setNewDesc(e.target.value)}
                rows={2}
                placeholder="What is this group about?"
                className="w-full rounded-xl bg-[#161C19] border border-white/10 p-3 text-sm text-white"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setNewPublic(true)}
                className={`min-h-[44px] rounded-xl border text-xs font-medium flex items-center justify-center gap-2 ${
                  newPublic
                    ? 'bg-emerald-500/15 border-emerald-500/50 text-emerald-300'
                    : 'bg-[#161C19] border-white/10 text-zinc-400'
                }`}
              >
                <Globe className="w-4 h-4" />
                <span>Public (Searchable)</span>
              </button>
              <button
                type="button"
                onClick={() => setNewPublic(false)}
                className={`min-h-[44px] rounded-xl border text-xs font-medium flex items-center justify-center gap-2 ${
                  !newPublic
                    ? 'bg-emerald-500/15 border-emerald-500/50 text-emerald-300'
                    : 'bg-[#161C19] border-white/10 text-zinc-400'
                }`}
              >
                <Lock className="w-4 h-4" />
                <span>Private (Invite Only)</span>
              </button>
            </div>

            <button
              type="submit"
              disabled={creating}
              className="w-full min-h-[46px] rounded-xl bg-emerald-500 text-zinc-950 font-semibold text-sm hover:bg-emerald-400 transition"
            >
              {creating ? 'Creating…' : 'Create Group'}
            </button>
          </form>
        </div>
      )}

      {/* Join via Invite Modal */}
      {showJoinCode && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleJoinByCode}
            className="w-full max-w-sm rounded-2xl bg-[#111613] border border-white/10 p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold text-white">Join Private Group</h3>
              <button
                type="button"
                onClick={() => setShowJoinCode(false)}
                className="min-h-[38px] min-w-[38px] rounded-lg text-zinc-400 hover:text-white flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {inviteError && <p className="text-xs text-red-400">{inviteError}</p>}
            <input
              type="text"
              value={inviteInput}
              onChange={(e) => setInviteInput(e.target.value)}
              placeholder="Paste invite code (e.g. KJ-A1B2C3D4)"
              required
              className="w-full min-h-[44px] rounded-xl bg-[#161C19] border border-white/10 px-3.5 text-sm text-white font-mono"
            />
            <button
              type="submit"
              className="w-full min-h-[44px] rounded-xl bg-emerald-500 text-zinc-950 font-semibold text-sm hover:bg-emerald-400 transition"
            >
              Join Group
            </button>
          </form>
        </div>
      )}
    </div>
  );
};
