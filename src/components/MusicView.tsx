import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Disc3,
  Edit3,
  Pause,
  Play,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useMusicPlayer } from '../contexts/MusicPlayerContext.tsx';
import { apiFetch, uploadMediaWithProgress } from '../lib/api.ts';
import { offlineStore } from '../lib/offlineStore.ts';
import { MusicTrack, User } from '../types.ts';

interface MusicViewProps {
  currentUser: User;
}

function formatDuration(sec: number): string {
  if (!sec || !isFinite(sec)) return '--:--';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

export const MusicView: React.FC<MusicViewProps> = ({ currentUser }) => {
  const { tracks, setTracks, currentTrack, isPlaying, playTrack } = useMusicPlayer();
  const [search, setSearch] = useState('');
  const [cachedIds, setCachedIds] = useState<Record<number, boolean>>({});
  const [showUpload, setShowUpload] = useState(false);
  const [editingTrack, setEditingTrack] = useState<MusicTrack | null>(null);

  // Admin Upload State
  const [title, setTitle] = useState('');
  const [artist, setArtist] = useState('');
  const [album, setAlbum] = useState('KJ Studio');
  const [audioFile, setAudioFile] = useState<File | null>(null);
  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [uploadPct, setUploadPct] = useState<number | null>(null);
  const [uploadErr, setUploadErr] = useState('');

  const isKjAdmin = currentUser.role === 'admin';

  useEffect(() => {
    const checkCaches = async () => {
      const map: Record<number, boolean> = {};
      for (const t of tracks) {
        map[t.id] = await offlineStore.isMediaCached(t.audioUrl);
      }
      setCachedIds(map);
    };
    if (tracks.length > 0) checkCaches();
  }, [tracks]);

  const detectAudioDuration = (file: File): Promise<number> => {
    return new Promise((resolve) => {
      const url = URL.createObjectURL(file);
      const a = new Audio(url);
      a.onloadedmetadata = () => {
        const dur = isFinite(a.duration) ? Math.round(a.duration) : 0;
        URL.revokeObjectURL(url);
        resolve(dur);
      };
      a.onerror = () => {
        URL.revokeObjectURL(url);
        resolve(0);
      };
    });
  };

  const handleUploadTrack = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isKjAdmin || !audioFile) return;
    setUploadErr('');
    setUploadPct(0);

    try {
      const durationSeconds = await detectAudioDuration(audioFile);
      const uploadedAudio = await uploadMediaWithProgress(
        audioFile,
        audioFile.name,
        'music_audio',
        (p) => setUploadPct(coverFile ? Math.round(p * 0.8) : p)
      );

      let coverUrl: string | null = null;
      if (coverFile) {
        const uploadedCover = await uploadMediaWithProgress(
          coverFile,
          coverFile.name,
          'music_cover',
          (p) => setUploadPct(80 + Math.round(p * 0.2))
        );
        coverUrl = uploadedCover.url;
      }

      const res = await apiFetch<{ track: MusicTrack }>('/api/music', {
        method: 'POST',
        body: JSON.stringify({
          title,
          artist,
          album,
          audioUrl: uploadedAudio.url,
          coverUrl,
          durationSeconds,
        }),
      });

      setTracks((prev) => {
        const next = [res.track, ...prev.filter((t) => t.id !== res.track.id)];
        offlineStore.saveMusicTracks(next);
        return next;
      });
      setShowUpload(false);
      setTitle('');
      setArtist('');
      setAlbum('KJ Studio');
      setAudioFile(null);
      setCoverFile(null);
    } catch (err: any) {
      setUploadErr(err.message || 'Music upload failed');
    } finally {
      setUploadPct(null);
    }
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingTrack || !isKjAdmin) return;
    const res = await apiFetch<{ track: MusicTrack }>(`/api/music/${editingTrack.id}`, {
      method: 'PATCH',
      body: JSON.stringify({
        title: editingTrack.title,
        artist: editingTrack.artist,
        album: editingTrack.album,
      }),
    });
    setTracks((prev) => prev.map((t) => (t.id === res.track.id ? res.track : t)));
    setEditingTrack(null);
  };

  const handleDeleteTrack = async (trackId: number) => {
    if (!isKjAdmin) return;
    await apiFetch(`/api/music/${trackId}`, { method: 'DELETE' });
    setTracks((prev) => prev.filter((t) => t.id !== trackId));
  };

  const filtered = tracks.filter(
    (t) =>
      t.title.toLowerCase().includes(search.toLowerCase()) ||
      t.artist.toLowerCase().includes(search.toLowerCase()) ||
      t.album.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div className="h-full overflow-y-auto bg-[#090B0A] p-4 sm:p-6 lg:p-8">
      <div className="max-w-5xl mx-auto space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-white/[0.07] pb-5">
          <div>
            <h1 className="font-display text-2xl font-bold text-white">KJ Music</h1>
            <p className="text-sm text-zinc-400 mt-1">
              Shared studio library for every KJ CONNECT member. Plays continuously as you browse.
            </p>
          </div>

          {isKjAdmin && (
            <button
              type="button"
              onClick={() => setShowUpload(true)}
              className="min-h-[44px] px-4 rounded-xl bg-emerald-500 text-zinc-950 font-semibold text-sm flex items-center justify-center gap-2 hover:bg-emerald-400 transition shrink-0"
            >
              <Plus className="w-4 h-4" />
              <span>Upload Track</span>
            </button>
          )}
        </div>

        {/* Search */}
        <div className="relative max-w-md">
          <Search className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search tracks, artists, or albums…"
            className="w-full min-h-[42px] rounded-xl bg-[#121614] border border-white/[0.08] pl-10 pr-4 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-emerald-500"
          />
        </div>

        {/* Tracks List */}
        {filtered.length === 0 ? (
          <div className="rounded-2xl bg-[#0E1210] border border-white/[0.07] p-10 text-center">
            <Disc3 className="w-10 h-10 text-emerald-500/40 mx-auto mb-3" />
            <h3 className="font-display text-base font-semibold text-white">
              {tracks.length === 0 ? 'KJ Music Library is Empty' : 'No matching tracks'}
            </h3>
            <p className="text-xs text-zinc-400 mt-1 max-w-sm mx-auto">
              {isKjAdmin
                ? 'Upload your first audio track and cover artwork to share it with all registered members.'
                : 'Music tracks uploaded by KJ Admin will appear here for streaming and offline playback.'}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {filtered.map((track) => {
              const active = currentTrack?.id === track.id;
              return (
                <div
                  key={track.id}
                  className={`rounded-2xl p-3.5 border transition flex items-center gap-3.5 ${
                    active
                      ? 'bg-emerald-950/35 border-emerald-500/40'
                      : 'bg-[#0E1210] border-white/[0.07] hover:border-white/15'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => playTrack(track, filtered)}
                    className="relative w-16 h-16 rounded-xl overflow-hidden shrink-0 group border border-white/10"
                    aria-label={active && isPlaying ? `Pause ${track.title}` : `Play ${track.title}`}
                  >
                    <img
                      src={
                        track.coverUrl ||
                        '/src/assets/images/kj_music_default_cover_1795943168563.jpg'
                      }
                      alt={track.title}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                    <div
                      className={`absolute inset-0 bg-black/45 flex items-center justify-center transition ${
                        active ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                      }`}
                    >
                      {active && isPlaying ? (
                        <Pause className="w-6 h-6 text-emerald-400 fill-current" />
                      ) : (
                        <Play className="w-6 h-6 text-white fill-current ml-0.5" />
                      )}
                    </div>
                  </button>

                  <div className="min-w-0 flex-1">
                    <button
                      type="button"
                      onClick={() => playTrack(track, filtered)}
                      className="text-left w-full"
                    >
                      <h3 className="text-sm font-semibold text-white truncate">{track.title}</h3>
                      <p className="text-xs text-zinc-400 truncate mt-0.5">
                        {track.artist} · {track.album}
                      </p>
                    </button>
                    <div className="flex items-center gap-2 text-[11px] text-zinc-500 font-mono mt-1.5">
                      <span>{formatDuration(track.durationSeconds)}</span>
                      <span>·</span>
                      <span>
                        {new Date(track.createdAt).toLocaleDateString([], {
                          month: 'short',
                          day: 'numeric',
                          year: 'numeric',
                        })}
                      </span>
                      {cachedIds[track.id] && (
                        <>
                          <span>·</span>
                          <span className="text-emerald-400 inline-flex items-center gap-1 font-sans">
                            <CheckCircle2 className="w-3 h-3" />
                            Cached
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  {isKjAdmin && (
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => setEditingTrack(track)}
                        className="min-h-[38px] min-w-[38px] rounded-lg text-zinc-400 hover:text-white hover:bg-white/5 flex items-center justify-center"
                        aria-label="Edit track"
                      >
                        <Edit3 className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteTrack(track.id)}
                        className="min-h-[38px] min-w-[38px] rounded-lg text-zinc-400 hover:text-red-400 hover:bg-red-500/10 flex items-center justify-center"
                        aria-label="Delete track"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* KJ ADMIN Upload Modal */}
      {showUpload && isKjAdmin && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleUploadTrack}
            className="w-full max-w-md rounded-2xl bg-[#111613] border border-white/10 p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold text-white">Upload to KJ Music</h3>
              <button
                type="button"
                onClick={() => setShowUpload(false)}
                className="min-h-[38px] min-w-[38px] rounded-lg text-zinc-400 hover:text-white flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {uploadErr && (
              <div className="rounded-xl bg-red-500/10 border border-red-500/30 p-3 text-xs text-red-300">
                {uploadErr}
              </div>
            )}

            <div>
              <label className="block text-xs text-zinc-400 mb-1">Track Title</label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                required
                placeholder="Midnight Emerald"
                className="w-full min-h-[42px] rounded-xl bg-[#161C19] border border-white/10 px-3.5 text-sm text-white"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-zinc-400 mb-1">Artist</label>
                <input
                  type="text"
                  value={artist}
                  onChange={(e) => setArtist(e.target.value)}
                  required
                  placeholder="KJ"
                  className="w-full min-h-[42px] rounded-xl bg-[#161C19] border border-white/10 px-3.5 text-sm text-white"
                />
              </div>
              <div>
                <label className="block text-xs text-zinc-400 mb-1">Album</label>
                <input
                  type="text"
                  value={album}
                  onChange={(e) => setAlbum(e.target.value)}
                  placeholder="KJ Studio"
                  className="w-full min-h-[42px] rounded-xl bg-[#161C19] border border-white/10 px-3.5 text-sm text-white"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs text-zinc-400 mb-1">Audio File (MP3, WAV, M4A, OGG · Max 45MB)</label>
              <input
                type="file"
                accept="audio/*"
                required
                onChange={(e) => setAudioFile(e.target.files?.[0] || null)}
                className="w-full text-xs text-zinc-300 file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border-0 file:bg-emerald-500/15 file:text-emerald-300 file:font-medium"
              />
            </div>

            <div>
              <label className="block text-xs text-zinc-400 mb-1">Cover Art (Optional)</label>
              <input
                type="file"
                accept="image/*"
                onChange={(e) => setCoverFile(e.target.files?.[0] || null)}
                className="w-full text-xs text-zinc-300 file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border-0 file:bg-white/10 file:text-zinc-200 file:font-medium"
              />
            </div>

            {uploadPct !== null && (
              <div className="space-y-1">
                <div className="h-2 rounded-full bg-white/10 overflow-hidden">
                  <div
                    className="h-full bg-emerald-500 transition-all"
                    style={{ width: `${uploadPct}%` }}
                  />
                </div>
                <p className="font-mono text-xs text-emerald-400 text-right">{uploadPct}%</p>
              </div>
            )}

            <button
              type="submit"
              disabled={uploadPct !== null}
              className="w-full min-h-[46px] rounded-xl bg-emerald-500 text-zinc-950 font-semibold text-sm flex items-center justify-center gap-2 hover:bg-emerald-400 transition disabled:opacity-60"
            >
              <Upload className="w-4 h-4" />
              <span>{uploadPct !== null ? 'Uploading to Cloud Storage…' : 'Publish Track'}</span>
            </button>
          </form>
        </div>
      )}

      {/* KJ ADMIN Edit Modal */}
      {editingTrack && isKjAdmin && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveEdit}
            className="w-full max-w-md rounded-2xl bg-[#111613] border border-white/10 p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold text-white">Edit Track Metadata</h3>
              <button
                type="button"
                onClick={() => setEditingTrack(null)}
                className="min-h-[38px] min-w-[38px] rounded-lg text-zinc-400 hover:text-white flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div>
              <label className="block text-xs text-zinc-400 mb-1">Title</label>
              <input
                type="text"
                value={editingTrack.title}
                onChange={(e) => setEditingTrack({ ...editingTrack, title: e.target.value })}
                required
                className="w-full min-h-[42px] rounded-xl bg-[#161C19] border border-white/10 px-3.5 text-sm text-white"
              />
            </div>
            <div>
              <label className="block text-xs text-zinc-400 mb-1">Artist</label>
              <input
                type="text"
                value={editingTrack.artist}
                onChange={(e) => setEditingTrack({ ...editingTrack, artist: e.target.value })}
                required
                className="w-full min-h-[42px] rounded-xl bg-[#161C19] border border-white/10 px-3.5 text-sm text-white"
              />
            </div>
            <div>
              <label className="block text-xs text-zinc-400 mb-1">Album</label>
              <input
                type="text"
                value={editingTrack.album}
                onChange={(e) => setEditingTrack({ ...editingTrack, album: e.target.value })}
                className="w-full min-h-[42px] rounded-xl bg-[#161C19] border border-white/10 px-3.5 text-sm text-white"
              />
            </div>
            <button
              type="submit"
              className="w-full min-h-[44px] rounded-xl bg-emerald-500 text-zinc-950 font-semibold text-sm hover:bg-emerald-400"
            >
              Save Changes
            </button>
          </form>
        </div>
      )}
    </div>
  );
};
