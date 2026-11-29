import React from 'react';
import {
  Pause,
  Play,
  Repeat,
  Repeat1,
  SkipBack,
  SkipForward,
  X,
} from 'lucide-react';
import { useMusicPlayer } from '../contexts/MusicPlayerContext.tsx';

function formatTime(sec: number): string {
  if (!isFinite(sec) || sec < 0) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

export const GlobalMusicPlayer: React.FC<{ onOpenLibrary: () => void }> = ({
  onOpenLibrary,
}) => {
  const {
    currentTrack,
    isPlaying,
    currentTime,
    duration,
    repeatMode,
    togglePlayPause,
    seek,
    nextTrack,
    prevTrack,
    cycleRepeat,
    stopPlayer,
  } = useMusicPlayer();

  if (!currentTrack) return null;

  const progress = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

  return (
    <div className="bg-[#111613]/95 backdrop-blur-md border-t border-emerald-500/20 px-3 sm:px-5 py-2">
      {/* Seekable progress bar */}
      <div className="flex items-center gap-2 mb-1.5">
        <span className="font-mono text-[10px] text-zinc-400 w-8 text-right">
          {formatTime(currentTime)}
        </span>
        <input
          type="range"
          min={0}
          max={duration || 100}
          value={currentTime}
          onChange={(e) => seek(Number(e.target.value))}
          aria-label="Seek audio position"
          className="flex-1 h-1.5 accent-emerald-400 cursor-pointer bg-white/10 rounded-lg"
          style={{
            background: `linear-gradient(to right, #10B981 ${progress}%, rgba(255,255,255,0.12) ${progress}%)`,
          }}
        />
        <span className="font-mono text-[10px] text-zinc-400 w-8">
          {formatTime(duration)}
        </span>
      </div>

      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={onOpenLibrary}
          className="flex items-center gap-3 min-w-0 text-left group"
        >
          <img
            src={
              currentTrack.coverUrl ||
              '/src/assets/images/kj_music_default_cover_1795943168563.jpg'
            }
            alt={currentTrack.title}
            referrerPolicy="no-referrer"
            className="w-10 h-10 rounded-lg object-cover border border-white/10 shrink-0"
          />
          <div className="min-w-0">
            <p className="text-xs sm:text-sm font-semibold text-white truncate group-hover:text-emerald-400 transition">
              {currentTrack.title}
            </p>
            <p className="text-[11px] text-zinc-400 truncate">{currentTrack.artist}</p>
          </div>
        </button>

        <div className="flex items-center gap-1 sm:gap-2 shrink-0">
          <button
            type="button"
            onClick={cycleRepeat}
            title={`Repeat: ${repeatMode}`}
            className={`min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg transition ${
              repeatMode !== 'off'
                ? 'text-emerald-400 bg-emerald-500/10'
                : 'text-zinc-400 hover:text-white'
            }`}
            aria-label="Toggle repeat mode"
          >
            {repeatMode === 'one' ? (
              <Repeat1 className="w-4 h-4" />
            ) : (
              <Repeat className="w-4 h-4" />
            )}
          </button>

          <button
            type="button"
            onClick={prevTrack}
            className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg text-zinc-300 hover:text-white hover:bg-white/5 transition"
            aria-label="Previous track"
          >
            <SkipBack className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={togglePlayPause}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-full bg-emerald-500 text-zinc-950 hover:bg-emerald-400 transition active:scale-95"
            aria-label={isPlaying ? 'Pause' : 'Play'}
          >
            {isPlaying ? (
              <Pause className="w-4 h-4 fill-current" />
            ) : (
              <Play className="w-4 h-4 fill-current ml-0.5" />
            )}
          </button>

          <button
            type="button"
            onClick={nextTrack}
            className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg text-zinc-300 hover:text-white hover:bg-white/5 transition"
            aria-label="Next track"
          >
            <SkipForward className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={stopPlayer}
            className="hidden sm:flex min-h-[38px] min-w-[38px] items-center justify-center rounded-lg text-zinc-500 hover:text-zinc-200 transition"
            aria-label="Close music player"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
};
