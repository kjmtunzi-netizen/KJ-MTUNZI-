import React, { useEffect, useState } from 'react';
import { signInWithPopup } from 'firebase/auth';
import { Lock, Mail, ShieldCheck, User as UserIcon, ArrowRight, Chrome } from 'lucide-react';
import { apiFetch, setMemoryAuthToken } from '../lib/api.ts';
import { firebaseAuth, googleAuthProvider } from '../lib/firebase.ts';
import { User } from '../types.ts';
import { PWAInstallButton } from './PWAInstallButton.tsx';

interface AuthViewProps {
  onAuthenticated: (user: User) => void;
}

type AuthMode = 'login' | 'register' | 'admin';

export const AuthView: React.FC<AuthViewProps> = ({ onAuthenticated }) => {
  const [mode, setMode] = useState<AuthMode>('login');
  const [email, setEmail] = useState('');
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const [adminStatus, setAdminStatus] = useState<{
    adminClaimed: boolean;
    adminEmail: string;
    hasEnvPasscode: boolean;
  } | null>(null);

  useEffect(() => {
    apiFetch('/api/auth/admin-status')
      .then((res) => setAdminStatus(res))
      .catch(() => {});
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      if (mode === 'register') {
        const res = await apiFetch<{ user: User; token: string }>('/api/auth/register', {
          method: 'POST',
          body: JSON.stringify({ email, username, displayName, password }),
        });
        setMemoryAuthToken(res.token);
        onAuthenticated(res.user);
      } else if (mode === 'admin' && adminStatus && !adminStatus.adminClaimed) {
        const res = await apiFetch<{ user: User; token: string }>('/api/auth/admin-claim', {
          method: 'POST',
          body: JSON.stringify({
            email: email || adminStatus.adminEmail,
            username: username || 'kj_admin',
            displayName: displayName || 'KJ Admin',
            password,
          }),
        });
        setMemoryAuthToken(res.token);
        onAuthenticated(res.user);
      } else {
        const targetEmail =
          mode === 'admin' && !email && adminStatus?.adminEmail ? adminStatus.adminEmail : email;
        const res = await apiFetch<{ user: User; token: string }>('/api/auth/login', {
          method: 'POST',
          body: JSON.stringify({ email: targetEmail, password }),
        });
        setMemoryAuthToken(res.token);
        onAuthenticated(res.user);
      }
    } catch (err: any) {
      setError(err.message || 'Authentication failed');
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setError('');
    setLoading(true);
    try {
      const cred = await signInWithPopup(firebaseAuth, googleAuthProvider);
      const idToken = await cred.user.getIdToken();
      const res = await apiFetch<{ user: User; token: string }>('/api/auth/firebase', {
        method: 'POST',
        body: JSON.stringify({ idToken }),
      });
      setMemoryAuthToken(res.token);
      onAuthenticated(res.user);
    } catch (err: any) {
      setError(err.message || 'Google Sign-In failed');
    } finally {
      setLoading(false);
    }
  };

  const switchMode = (next: AuthMode) => {
    setMode(next);
    setError('');
    if (next === 'admin' && adminStatus?.adminEmail) {
      setEmail(adminStatus.adminEmail);
    }
  };

  return (
    <div className="min-h-screen bg-[#090B0A] text-zinc-100 flex flex-col lg:grid lg:grid-cols-12">
      {/* Left Studio Hero Panel */}
      <div className="relative lg:col-span-7 flex flex-col justify-between p-6 sm:p-10 lg:p-14 overflow-hidden border-b lg:border-b-0 lg:border-r border-white/[0.07]">
        <img
          src="/src/assets/images/kj_connect_auth_visual_1795943168751.jpg"
          alt="KJ CONNECT dark obsidian acoustic studio"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover opacity-35"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#090B0A] via-[#090B0A]/75 to-[#090B0A]/55" />

        <div className="relative z-10 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <img src="/icon.svg" alt="KJ CONNECT" className="w-9 h-9 rounded-xl" />
            <span className="font-display text-lg font-bold tracking-tight text-white">
              KJ CONNECT
            </span>
          </div>
          <PWAInstallButton compact />
        </div>

        <div className="relative z-10 my-10 lg:my-0 max-w-xl">
          <p className="text-xs font-medium text-emerald-400 tracking-wide mb-3">
            Real-time Messaging · WebRTC Video · KJ Music
          </p>
          <h1
            className="font-display text-3xl sm:text-4xl lg:text-5xl font-bold text-white tracking-tight leading-[1.12]"
            style={{ textWrap: 'balance' }}
          >
            Private conversations, live video, and curated sound in one workspace.
          </h1>
          <p className="mt-4 text-sm sm:text-base text-zinc-300 leading-relaxed max-w-lg">
            Connect instantly across mobile and desktop with persisted cloud chat history,
            voice notes, public and invite-only groups, one-to-one video calls, and the shared KJ Music vault.
          </p>
        </div>

        <div className="relative z-10 flex flex-wrap items-center gap-4 text-xs text-zinc-400">
          <span>Cloud PostgreSQL Persistence</span>
          <span aria-hidden="true">·</span>
          <span>Offline PWA Sync</span>
          <span aria-hidden="true">·</span>
          <span>WebRTC HD Calling</span>
        </div>
      </div>

      {/* Right Authentication Form */}
      <div className="lg:col-span-5 flex items-center justify-center p-6 sm:p-10 bg-[#0C0F0D]">
        <div className="w-full max-w-md space-y-6">
          <div>
            <h2 className="font-display text-2xl font-bold text-white tracking-tight">
              {mode === 'login' && 'Sign in to KJ CONNECT'}
              {mode === 'register' && 'Create your account'}
              {mode === 'admin' &&
                (adminStatus && !adminStatus.adminClaimed
                  ? 'Claim KJ Admin account'
                  : 'KJ Admin sign in')}
            </h2>
            <p className="mt-1.5 text-sm text-zinc-400">
              {mode === 'login' && 'Access your messages, groups, and KJ Music library.'}
              {mode === 'register' && 'Register to start messaging, calling, and listening.'}
              {mode === 'admin' &&
                (adminStatus && !adminStatus.adminClaimed
                  ? `Set the owner password for ${adminStatus.adminEmail} to unlock music uploads.`
                  : `Restricted to ${adminStatus?.adminEmail || 'KJ Admin'}.`)}
            </p>
          </div>

          {/* Mode Tabs */}
          <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[#131815] border border-white/[0.06]">
            <button
              type="button"
              onClick={() => switchMode('login')}
              className={`min-h-[40px] rounded-lg text-xs font-semibold transition whitespace-nowrap ${
                mode === 'login'
                  ? 'bg-emerald-500 text-zinc-950'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => switchMode('register')}
              className={`min-h-[40px] rounded-lg text-xs font-semibold transition whitespace-nowrap ${
                mode === 'register'
                  ? 'bg-emerald-500 text-zinc-950'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              Register
            </button>
            <button
              type="button"
              onClick={() => switchMode('admin')}
              className={`min-h-[40px] rounded-lg text-xs font-semibold transition whitespace-nowrap flex items-center justify-center gap-1.5 ${
                mode === 'admin'
                  ? 'bg-emerald-500 text-zinc-950'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>KJ Admin</span>
            </button>
          </div>

          {error && (
            <div className="rounded-xl bg-red-500/10 border border-red-500/30 px-4 py-3 text-xs text-red-300">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {(mode === 'register' || (mode === 'admin' && adminStatus && !adminStatus.adminClaimed)) && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-zinc-400 mb-1.5">
                    Display Name
                  </label>
                  <div className="relative">
                    <UserIcon className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      placeholder={mode === 'admin' ? 'KJ Admin' : 'Alex Rivera'}
                      required={mode === 'register'}
                      className="w-full min-h-[44px] rounded-xl bg-[#131815] border border-white/10 pl-10 pr-3 text-sm text-white placeholder:text-zinc-600 focus:outline-none focus:border-emerald-500"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-400 mb-1.5">
                    Username
                  </label>
                  <input
                    type="text"
                    value={username}
                    onChange={(e) => setUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''))}
                    placeholder={mode === 'admin' ? 'kj_admin' : 'alex_r'}
                    required={mode === 'register'}
                    className="w-full min-h-[44px] rounded-xl bg-[#131815] border border-white/10 px-3.5 text-sm text-white placeholder:text-zinc-600 focus:outline-none focus:border-emerald-500"
                  />
                </div>
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-zinc-400 mb-1.5">
                Email Address
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  required
                  readOnly={mode === 'admin' && Boolean(adminStatus?.adminEmail)}
                  className="w-full min-h-[44px] rounded-xl bg-[#131815] border border-white/10 pl-10 pr-3.5 text-sm text-white placeholder:text-zinc-600 focus:outline-none focus:border-emerald-500 read-only:text-emerald-300"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-400 mb-1.5">
                Password
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  required
                  minLength={6}
                  className="w-full min-h-[44px] rounded-xl bg-[#131815] border border-white/10 pl-10 pr-3.5 text-sm text-white placeholder:text-zinc-600 focus:outline-none focus:border-emerald-500"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full min-h-[46px] rounded-xl bg-emerald-500 text-zinc-950 font-semibold text-sm flex items-center justify-center gap-2 hover:bg-emerald-400 transition active:scale-[0.99] disabled:opacity-60"
            >
              <span>
                {loading
                  ? 'Please wait…'
                  : mode === 'register'
                  ? 'Create Account'
                  : mode === 'admin' && adminStatus && !adminStatus.adminClaimed
                  ? 'Claim KJ Admin & Enter'
                  : 'Sign In'}
              </span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>

          <div className="relative py-1">
            <div className="absolute inset-0 flex items-center">
              <div className="w-full border-t border-white/[0.08]" />
            </div>
            <div className="relative flex justify-center text-xs">
              <span className="bg-[#0C0F0D] px-3 text-zinc-500">or continue with</span>
            </div>
          </div>

          <button
            type="button"
            onClick={handleGoogleSignIn}
            disabled={loading}
            className="w-full min-h-[44px] rounded-xl bg-[#151B18] border border-white/10 text-sm font-medium text-zinc-100 flex items-center justify-center gap-2.5 hover:bg-[#1B231F] transition disabled:opacity-60"
          >
            <Chrome className="w-4 h-4 text-emerald-400" />
            <span>Continue with Google</span>
          </button>
        </div>
      </div>
    </div>
  );
};
