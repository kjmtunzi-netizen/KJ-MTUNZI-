import React, { useRef, useState } from 'react';
import { Camera, Check, LogOut, ShieldCheck } from 'lucide-react';
import { apiFetch, uploadMediaWithProgress } from '../lib/api.ts';
import { User } from '../types.ts';
import { Avatar } from './Avatar.tsx';
import { PWAInstallButton } from './PWAInstallButton.tsx';

interface ProfileViewProps {
  currentUser: User;
  onUserUpdated: (user: User) => void;
  onLogout: () => void;
}

export const ProfileView: React.FC<ProfileViewProps> = ({
  currentUser,
  onUserUpdated,
  onLogout,
}) => {
  const [displayName, setDisplayName] = useState(currentUser.displayName);
  const [username, setUsername] = useState(currentUser.username);
  const [bio, setBio] = useState(currentUser.bio);
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState('');
  const [error, setError] = useState('');
  const [avatarPct, setAvatarPct] = useState<number | null>(null);

  const fileRef = useRef<HTMLInputElement | null>(null);

  const handleAvatarChange = async (file: File) => {
    setError('');
    setAvatarPct(0);
    try {
      const uploaded = await uploadMediaWithProgress(file, file.name, 'avatar', setAvatarPct);
      const res = await apiFetch<{ user: User }>('/api/profile', {
        method: 'PATCH',
        body: JSON.stringify({ avatarUrl: uploaded.url }),
      });
      onUserUpdated(res.user);
      setSavedMsg('Profile picture updated');
      setTimeout(() => setSavedMsg(''), 2500);
    } catch (err: any) {
      setError(err.message || 'Avatar upload failed');
    } finally {
      setAvatarPct(null);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    setSavedMsg('');
    try {
      const res = await apiFetch<{ user: User }>('/api/profile', {
        method: 'PATCH',
        body: JSON.stringify({ displayName, username, bio }),
      });
      onUserUpdated(res.user);
      setSavedMsg('Profile changes saved');
      setTimeout(() => setSavedMsg(''), 2500);
    } catch (err: any) {
      setError(err.message || 'Failed to update profile');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="h-full overflow-y-auto bg-[#090B0A] p-4 sm:p-6 lg:p-8">
      <div className="max-w-2xl mx-auto space-y-6">
        <div className="border-b border-white/[0.07] pb-5 flex items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl font-bold text-white">Profile</h1>
            <p className="text-sm text-zinc-400 mt-1">
              Manage your KJ CONNECT identity, picture, and app installation.
            </p>
          </div>
          {currentUser.role === 'admin' && (
            <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-400">
              <ShieldCheck className="w-4 h-4" />
              <span>KJ ADMIN</span>
            </div>
          )}
        </div>

        {/* Avatar Section */}
        <div className="rounded-2xl bg-[#0E1210] border border-white/[0.07] p-6 flex flex-col sm:flex-row items-center gap-5">
          <div className="relative">
            <Avatar src={currentUser.avatarUrl} name={currentUser.displayName} size="xl" online />
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="absolute bottom-0 right-0 w-8 h-8 rounded-full bg-emerald-500 text-zinc-950 flex items-center justify-center shadow-lg hover:bg-emerald-400 transition"
              aria-label="Upload profile photo"
            >
              <Camera className="w-4 h-4" />
            </button>
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleAvatarChange(f);
              }}
            />
          </div>

          <div className="text-center sm:text-left">
            <h2 className="font-display text-lg font-bold text-white">{currentUser.displayName}</h2>
            <p className="text-xs text-zinc-400 mt-0.5">
              @{currentUser.username} · {currentUser.email}
            </p>
            {avatarPct !== null && (
              <p className="font-mono text-xs text-emerald-400 mt-2">
                Uploading photo: {avatarPct}%
              </p>
            )}
          </div>
        </div>

        {/* Profile Form */}
        <form
          onSubmit={handleSave}
          className="rounded-2xl bg-[#0E1210] border border-white/[0.07] p-6 space-y-4"
        >
          {error && (
            <div className="rounded-xl bg-red-500/10 border border-red-500/30 p-3 text-xs text-red-300">
              {error}
            </div>
          )}
          {savedMsg && (
            <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/30 p-3 text-xs text-emerald-300 flex items-center gap-2">
              <Check className="w-4 h-4" />
              <span>{savedMsg}</span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-zinc-400 mb-1.5">Display Name</label>
              <input
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                required
                className="w-full min-h-[44px] rounded-xl bg-[#151A17] border border-white/10 px-3.5 text-sm text-white focus:outline-none focus:border-emerald-500"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-400 mb-1.5">Username</label>
              <input
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''))}
                required
                className="w-full min-h-[44px] rounded-xl bg-[#151A17] border border-white/10 px-3.5 text-sm text-white focus:outline-none focus:border-emerald-500"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-zinc-400 mb-1.5">Bio / Status</label>
            <textarea
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              rows={2}
              className="w-full rounded-xl bg-[#151A17] border border-white/10 p-3.5 text-sm text-white focus:outline-none focus:border-emerald-500"
            />
          </div>

          <button
            type="submit"
            disabled={saving}
            className="min-h-[44px] px-5 rounded-xl bg-emerald-500 text-zinc-950 font-semibold text-sm hover:bg-emerald-400 transition disabled:opacity-60"
          >
            {saving ? 'Saving…' : 'Save Profile'}
          </button>
        </form>

        {/* PWA Install & Logout */}
        <div className="rounded-2xl bg-[#0E1210] border border-white/[0.07] p-6 space-y-3">
          <PWAInstallButton />
          <button
            type="button"
            onClick={onLogout}
            className="w-full min-h-[44px] rounded-xl bg-white/5 border border-white/10 text-zinc-200 text-sm font-medium flex items-center justify-center gap-2 hover:bg-red-500/10 hover:text-red-300 hover:border-red-500/30 transition"
          >
            <LogOut className="w-4 h-4" />
            <span>Sign Out</span>
          </button>
        </div>
      </div>
    </div>
  );
};
