import React, { useEffect, useState } from 'react';
import { PhoneIncoming, PhoneMissed, PhoneOutgoing, Server, Video } from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import { CallLog, User } from '../types.ts';
import { Avatar } from './Avatar.tsx';

interface CallsViewProps {
  contacts: User[];
  onStartVideoCall: (peer: User) => void;
}

export const CallsView: React.FC<CallsViewProps> = ({ contacts, onStartVideoCall }) => {
  const [history, setHistory] = useState<CallLog[]>([]);
  const [turnConfigured, setTurnConfigured] = useState(false);

  useEffect(() => {
    apiFetch<{ calls: CallLog[] }>('/api/calls/history')
      .then((res) => setHistory(res.calls))
      .catch(() => {});
    apiFetch<{ turnConfigured: boolean }>('/api/calls/ice-config')
      .then((res) => setTurnConfigured(res.turnConfigured))
      .catch(() => {});
  }, []);

  return (
    <div className="h-full overflow-y-auto bg-[#090B0A] p-4 sm:p-6 lg:p-8">
      <div className="max-w-5xl mx-auto space-y-8">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-white/[0.07] pb-5">
          <div>
            <h1 className="font-display text-2xl font-bold text-white">Video Calls</h1>
            <p className="text-sm text-zinc-400 mt-1">
              Encrypted 1-to-1 WebRTC video calls with live camera switching and mute controls.
            </p>
          </div>
          <div className="flex items-center gap-2 text-xs text-zinc-400">
            <Server className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>
              {turnConfigured
                ? 'STUN + TURN Relay Active'
                : 'STUN Active · Set TURN_URL for strict NATs'}
            </span>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Quick Call Contacts */}
          <div className="lg:col-span-5 space-y-3">
            <h2 className="text-sm font-semibold text-zinc-200">Start a Call</h2>
            <div className="rounded-2xl bg-[#0E1210] border border-white/[0.07] divide-y divide-white/[0.05]">
              {contacts.length === 0 && (
                <p className="p-5 text-xs text-zinc-500">
                  Find registered users in Discover to call them directly.
                </p>
              )}
              {contacts.map((u) => (
                <div key={u.id} className="p-3.5 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <Avatar src={u.avatarUrl} name={u.displayName} size="md" online={u.online} />
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-white truncate">{u.displayName}</p>
                      <p className="text-xs text-zinc-400 truncate">
                        @{u.username} · {u.online ? 'Online' : 'Offline'}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onStartVideoCall(u)}
                    className="min-h-[40px] px-3.5 rounded-xl bg-emerald-500 text-zinc-950 font-semibold text-xs flex items-center gap-1.5 hover:bg-emerald-400 transition shrink-0"
                  >
                    <Video className="w-3.5 h-3.5" />
                    <span>Video</span>
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* Call Log History */}
          <div className="lg:col-span-7 space-y-3">
            <h2 className="text-sm font-semibold text-zinc-200">Recent Call History</h2>
            <div className="rounded-2xl bg-[#0E1210] border border-white/[0.07] divide-y divide-white/[0.05]">
              {history.length === 0 && (
                <p className="p-6 text-xs text-zinc-500 text-center">
                  No call logs yet. Start a one-to-one video call to see your history here.
                </p>
              )}
              {history.map((c) => (
                <div key={c.id} className="p-3.5 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <Avatar
                      src={c.peer?.avatarUrl}
                      name={c.peer?.displayName || 'User'}
                      size="md"
                      online={c.peer?.online}
                    />
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-white truncate">
                        {c.peer?.displayName || 'Unknown User'}
                      </p>
                      <div className="flex items-center gap-1.5 text-xs text-zinc-400 mt-0.5">
                        {c.status === 'missed' || c.status === 'rejected' ? (
                          <PhoneMissed className="w-3.5 h-3.5 text-red-400" />
                        ) : c.direction === 'incoming' ? (
                          <PhoneIncoming className="w-3.5 h-3.5 text-emerald-400" />
                        ) : (
                          <PhoneOutgoing className="w-3.5 h-3.5 text-emerald-400" />
                        )}
                        <span className="capitalize">{c.status}</span>
                        <span>·</span>
                        <span className="font-mono text-[11px]">
                          {new Date(c.startedAt).toLocaleString([], {
                            month: 'short',
                            day: 'numeric',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </div>
                    </div>
                  </div>
                  {c.peer && (
                    <button
                      type="button"
                      onClick={() => onStartVideoCall(c.peer!)}
                      className="min-h-[40px] min-w-[40px] rounded-xl bg-white/5 text-emerald-400 hover:bg-emerald-500/15 flex items-center justify-center"
                      aria-label="Call again"
                    >
                      <Video className="w-4 h-4" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
