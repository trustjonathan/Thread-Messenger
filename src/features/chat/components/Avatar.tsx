import React from 'react';
import { UserAvatar } from './UserAvatar';

interface AvatarProps {
  name: string;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
  userId?: string;
  seed?: string | null;
  assetId?: string | null;
}

export const Avatar: React.FC<AvatarProps> = ({
  name,
  size = 'md',
  className = '',
  userId,
  seed,
  assetId,
}) => {
  if (userId) {
    const pixels = size === 'sm' ? 32 : size === 'lg' ? 48 : 40;
    return (
      <UserAvatar
        userId={userId}
        seed={seed}
        assetId={assetId}
        label={name}
        size={pixels}
        className={className}
      />
    );
  }
  const initials = (name || '?')
    .split(' ')
    .filter(Boolean)
    .map((part) => part[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();

  const sizeClasses = {
    sm: 'w-8 h-8 text-xs',
    md: 'w-10 h-10 text-sm',
    lg: 'w-12 h-12 text-base',
  };

  return (
    <div
      className={`inline-flex select-none items-center justify-center rounded-full bg-thread-soft font-semibold text-thread-accent-2 ring-1 ring-thread-border ${sizeClasses[size]} ${className}`}
      aria-hidden="true"
    >
      {initials}
    </div>
  );
};
