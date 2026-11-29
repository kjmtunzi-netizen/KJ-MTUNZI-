import React, { useState } from 'react';

interface AvatarProps {
  src?: string | null;
  name: string;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  online?: boolean;
  isGroup?: boolean;
}

const SIZE_CLASSES = {
  sm: 'w-9 h-9 text-xs',
  md: 'w-11 h-11 text-sm',
  lg: 'w-14 h-14 text-base',
  xl: 'w-20 h-20 text-xl',
};

export const Avatar: React.FC<AvatarProps> = ({
  src,
  name,
  size = 'md',
  online,
  isGroup = false,
}) => {
  const [failed, setFailed] = useState(false);

  const initials = (name || 'KJ')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('');

  return (
    <div className={`relative shrink-0 ${SIZE_CLASSES[size]}`}>
      <div
        className={`w-full h-full rounded-full overflow-hidden flex items-center justify-center font-semibold tracking-tight border border-white/10 ${
          isGroup
            ? 'bg-emerald-950/80 text-emerald-300'
            : 'bg-[#181D1A] text-emerald-300'
        }`}
      >
        {src && !failed ? (
          <img
            src={src}
            alt={name}
            referrerPolicy="no-referrer"
            onError={() => setFailed(true)}
            className="w-full h-full object-cover"
          />
        ) : (
          <span>{initials || 'KJ'}</span>
        )}
      </div>
      {typeof online === 'boolean' && online && (
        <span
          className="absolute bottom-0 right-0 w-3 h-3 rounded-full bg-emerald-400 border-2 border-[#090B0A]"
          title="Online"
        />
      )}
    </div>
  );
};
