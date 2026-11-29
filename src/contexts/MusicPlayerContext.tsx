import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { MusicTrack } from '../types.ts';
import { offlineStore } from '../lib/offlineStore.ts';

export type RepeatMode = 'off' | 'all' | 'one';

interface MusicPlayerContextValue {
  tracks: MusicTrack[];
  setTracks: React.Dispatch<React.SetStateAction<MusicTrack[]>>;
  currentTrack: MusicTrack | null;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  repeatMode: RepeatMode;
  volume: number;
  playTrack: (track: MusicTrack, queue?: MusicTrack[]) => void;
  togglePlayPause: () => void;
  seek: (seconds: number) => void;
  nextTrack: () => void;
  prevTrack: () => void;
  cycleRepeat: () => void;
  setVolume: (vol: number) => void;
  stopPlayer: () => void;
}

const MusicPlayerContext = createContext<MusicPlayerContextValue | null>(null);

export const MusicPlayerProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [tracks, setTracks] = useState<MusicTrack[]>([]);
  const [currentTrack, setCurrentTrack] = useState<MusicTrack | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [repeatMode, setRepeatMode] = useState<RepeatMode>('off');
  const [volume, setVolumeState] = useState(0.9);

  const tracksRef = useRef(tracks);
  const currentRef = useRef(currentTrack);
  const repeatRef = useRef(repeatMode);
  tracksRef.current = tracks;
  currentRef.current = currentTrack;
  repeatRef.current = repeatMode;

  useEffect(() => {
    const audio = new Audio();
    audio.preload = 'metadata';
    audio.volume = volume;
    audioRef.current = audio;

    const onTimeUpdate = () => setCurrentTime(audio.currentTime || 0);
    const onDuration = () => {
      if (isFinite(audio.duration) && audio.duration > 0) {
        setDuration(audio.duration);
      }
    };
    const onPlay = () => setIsPlaying(true);
    const onPause = () => setIsPlaying(false);
    const onEnded = () => {
      const mode = repeatRef.current;
      const list = tracksRef.current;
      const curr = currentRef.current;
      if (!curr) return;

      if (mode === 'one') {
        audio.currentTime = 0;
        audio.play().catch(() => {});
        return;
      }

      if (list.length > 0) {
        const idx = list.findIndex((t) => t.id === curr.id);
        const nextIdx = idx + 1;
        if (nextIdx < list.length) {
          const next = list[nextIdx];
          setCurrentTrack(next);
          audio.src = next.audioUrl;
          audio.play().catch(() => {});
          return;
        }
        if (mode === 'all') {
          const first = list[0];
          setCurrentTrack(first);
          audio.src = first.audioUrl;
          audio.play().catch(() => {});
          return;
        }
      }
      setIsPlaying(false);
    };

    audio.addEventListener('timeupdate', onTimeUpdate);
    audio.addEventListener('loadedmetadata', onDuration);
    audio.addEventListener('durationchange', onDuration);
    audio.addEventListener('play', onPlay);
    audio.addEventListener('pause', onPause);
    audio.addEventListener('ended', onEnded);

    return () => {
      audio.pause();
      audio.removeEventListener('timeupdate', onTimeUpdate);
      audio.removeEventListener('loadedmetadata', onDuration);
      audio.removeEventListener('durationchange', onDuration);
      audio.removeEventListener('play', onPlay);
      audio.removeEventListener('pause', onPause);
      audio.removeEventListener('ended', onEnded);
    };
  }, []);

  const playTrack = useCallback((track: MusicTrack, queue?: MusicTrack[]) => {
    if (queue) {
      setTracks(queue);
    }
    const audio = audioRef.current;
    if (!audio) return;

    if (currentRef.current?.id === track.id && audio.src) {
      if (audio.paused) {
        audio.play().catch(() => {});
      } else {
        audio.pause();
      }
      return;
    }

    setCurrentTrack(track);
    setCurrentTime(0);
    setDuration(track.durationSeconds || 0);
    audio.src = track.audioUrl;
    audio.play().catch(() => {});

    // Cache audio in background for offline playback
    offlineStore.cacheMediaUrl(track.audioUrl).catch(() => {});
    if (track.coverUrl) {
      offlineStore.cacheMediaUrl(track.coverUrl).catch(() => {});
    }
  }, []);

  const togglePlayPause = useCallback(() => {
    const audio = audioRef.current;
    if (!audio || !currentRef.current) return;
    if (audio.paused) {
      audio.play().catch(() => {});
    } else {
      audio.pause();
    }
  }, []);

  const seek = useCallback((seconds: number) => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.currentTime = Math.max(0, seconds);
    setCurrentTime(audio.currentTime);
  }, []);

  const nextTrack = useCallback(() => {
    const list = tracksRef.current;
    const curr = currentRef.current;
    if (!list.length || !curr) return;
    const idx = list.findIndex((t) => t.id === curr.id);
    const next = list[(idx + 1) % list.length];
    if (next) playTrack(next);
  }, [playTrack]);

  const prevTrack = useCallback(() => {
    const list = tracksRef.current;
    const curr = currentRef.current;
    if (!list.length || !curr) return;
    const audio = audioRef.current;
    if (audio && audio.currentTime > 3) {
      audio.currentTime = 0;
      return;
    }
    const idx = list.findIndex((t) => t.id === curr.id);
    const prev = list[(idx - 1 + list.length) % list.length];
    if (prev) playTrack(prev);
  }, [playTrack]);

  const cycleRepeat = useCallback(() => {
    setRepeatMode((prev) => (prev === 'off' ? 'all' : prev === 'all' ? 'one' : 'off'));
  }, []);

  const setVolume = useCallback((vol: number) => {
    const clamped = Math.max(0, Math.min(1, vol));
    setVolumeState(clamped);
    if (audioRef.current) {
      audioRef.current.volume = clamped;
    }
  }, []);

  const stopPlayer = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.src = '';
    }
    setCurrentTrack(null);
    setIsPlaying(false);
    setCurrentTime(0);
  }, []);

  return (
    <MusicPlayerContext.Provider
      value={{
        tracks,
        setTracks,
        currentTrack,
        isPlaying,
        currentTime,
        duration,
        repeatMode,
        volume,
        playTrack,
        togglePlayPause,
        seek,
        nextTrack,
        prevTrack,
        cycleRepeat,
        setVolume,
        stopPlayer,
      }}
    >
      {children}
    </MusicPlayerContext.Provider>
  );
};

export function useMusicPlayer() {
  const ctx = useContext(MusicPlayerContext);
  if (!ctx) {
    throw new Error('useMusicPlayer must be used within MusicPlayerProvider');
  }
  return ctx;
}
