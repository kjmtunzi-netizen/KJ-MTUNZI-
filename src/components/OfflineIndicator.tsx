import React from 'react';
import { WifiOff, RefreshCw } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus.ts';

export const OfflineIndicator: React.FC<{ queuedCount?: number; syncing?: boolean }> = ({
  queuedCount = 0,
  syncing = false,
}) => {
  const isOnline = useOnlineStatus();

  if (isOnline && !syncing && queuedCount === 0) return null;

  return (
    <div
      className={`fixed top-3 left-1/2 -translate-x-1/2 z-50 flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-medium shadow-xl border backdrop-blur-md ${
        !isOnline
          ? 'bg-amber-950/90 border-amber-500/40 text-amber-200'
          : 'bg-emerald-950/90 border-emerald-500/40 text-emerald-200'
      }`}
    >
      {!isOnline ? (
        <>
          <WifiOff className="w-3.5 h-3.5 text-amber-400 shrink-0" />
          <span>
            Offline mode · Cached chats & music active
            {queuedCount > 0 ? ` · ${queuedCount} queued` : ''}
          </span>
        </>
      ) : (
        <>
          <RefreshCw className="w-3.5 h-3.5 text-emerald-400 animate-spin shrink-0" />
          <span>Syncing {queuedCount} queued message{queuedCount === 1 ? '' : 's'}…</span>
        </>
      )}
    </div>
  );
};
