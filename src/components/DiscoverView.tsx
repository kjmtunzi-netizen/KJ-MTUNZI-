import React, { useEffect, useState } from 'react';
import { MessageSquare, Search, UserPlus, Users, Video } from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import { Group, User } from '../types.ts';
import { Avatar } from './Avatar.tsx';

interface DiscoverViewProps {
  onOpenDirectChat: (user: User) => void;
  onStartVideoCall: (user: User) => void;
  onJoinedGroup: (group: Group) => void;
}

export const DiscoverView: React.FC<DiscoverViewProps> = ({
  onOpenDirectChat,
  onStartVideoCall,
  onJoinedGroup,
}) => {
  const [query, setQuery] = useState('');
  const [users, setUsers] = useState<User[]>([]);
  const [publicGroups, setPublicGroups] = useState<Group[]>([]);
  const [loading, setLoading] = useState(true);

  const loadDiscover = async (q: string) => {
    setLoading(true);
    try {
      const [uRes, gRes] = await Promise.all([
        apiFetch<{ users: User[] }>(`/api/users/search?q=${encodeURIComponent(q)}`),
        apiFetch<{ groups: Group[] }>(`/api/groups/discover?q=${encodeURIComponent(q)}`),
      ]);
      setUsers(uRes.users);
      setPublicGroups(gRes.groups);
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const timer = setTimeout(() => {
      loadDiscover(query);
    }, 200);
    return () => clearTimeout(timer);
  }, [query]);

  const handleJoinGroup = async (group: Group) => {
    if (group.isMember) {
      onJoinedGroup(group);
      return;
    }
    await apiFetch(`/api/groups/${group.id}/join`, { method: 'POST' });
    setPublicGroups((prev) =>
      prev.map((g) => (g.id === group.id ? { ...g, isMember: true } : g))
    );
    onJoinedGroup({ ...group, isMember: true });
  };

  return (
    <div className="h-full overflow-y-auto bg-[#090B0A] p-4 sm:p-6 lg:p-8">
      <div className="max-w-5xl mx-auto space-y-8">
        <div className="border-b border-white/[0.07] pb-5 space-y-4">
          <div>
            <h1 className="font-display text-2xl font-bold text-white">Discover</h1>
            <p className="text-sm text-zinc-400 mt-1">
              Find registered people to message or call, and explore public KJ CONNECT groups.
            </p>
          </div>

          <div className="relative max-w-lg">
            <Search className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search people by name or @username, or public groups…"
              className="w-full min-h-[44px] rounded-xl bg-[#121614] border border-white/[0.08] pl-10 pr-4 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-emerald-500"
            />
          </div>
        </div>

        {/* Registered Users */}
        <section className="space-y-3">
          <h2 className="text-sm font-semibold text-zinc-200 flex items-center gap-2">
            <UserPlus className="w-4 h-4 text-emerald-400" />
            <span>People on KJ CONNECT</span>
          </h2>

          {loading ? (
            <p className="text-xs text-zinc-500">Searching directory…</p>
          ) : users.length === 0 ? (
            <div className="rounded-2xl bg-[#0E1210] border border-white/[0.07] p-6 text-xs text-zinc-400">
              No matching users found yet.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {users.map((u) => (
                <div
                  key={u.id}
                  className="rounded-2xl bg-[#0E1210] border border-white/[0.07] p-4 flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <Avatar src={u.avatarUrl} name={u.displayName} size="md" online={u.online} />
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-white truncate">
                        {u.displayName}
                        {u.role === 'admin' ? ' · KJ Admin' : ''}
                      </p>
                      <p className="text-xs text-zinc-400 truncate">
                        @{u.username} · {u.online ? 'Online' : 'Offline'}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => onOpenDirectChat(u)}
                      className="min-h-[40px] px-3 rounded-xl bg-emerald-500 text-zinc-950 font-semibold text-xs flex items-center gap-1.5 hover:bg-emerald-400 transition"
                    >
                      <MessageSquare className="w-3.5 h-3.5" />
                      <span>Chat</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onStartVideoCall(u)}
                      className="min-h-[40px] min-w-[40px] rounded-xl bg-white/5 text-emerald-400 hover:bg-emerald-500/15 flex items-center justify-center transition"
                      aria-label={`Video call ${u.displayName}`}
                    >
                      <Video className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Public Groups */}
        <section className="space-y-3">
          <h2 className="text-sm font-semibold text-zinc-200 flex items-center gap-2">
            <Users className="w-4 h-4 text-emerald-400" />
            <span>Public Groups</span>
          </h2>

          {publicGroups.length === 0 ? (
            <div className="rounded-2xl bg-[#0E1210] border border-white/[0.07] p-6 text-xs text-zinc-400">
              No public groups match your search. Create one in the Groups tab!
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {publicGroups.map((g) => (
                <div
                  key={g.id}
                  className="rounded-2xl bg-[#0E1210] border border-white/[0.07] p-4 flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <Avatar src={g.avatarUrl} name={g.name} size="md" isGroup />
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-white truncate">{g.name}</p>
                      <p className="text-xs text-zinc-400 truncate">
                        {g.memberCount} members · {g.onlineCount} online
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleJoinGroup(g)}
                    className={`min-h-[40px] px-3.5 rounded-xl text-xs font-semibold transition shrink-0 ${
                      g.isMember
                        ? 'bg-white/10 text-white hover:bg-white/15'
                        : 'bg-emerald-500 text-zinc-950 hover:bg-emerald-400'
                    }`}
                  >
                    {g.isMember ? 'Open' : 'Join'}
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
