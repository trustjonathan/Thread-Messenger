import { IdenticonAvatar } from '@/features/chat/components/IdenticonAvatar';

interface ForumAuthorProps {
  authorId: string;
  displayName: string | null;
  username: string | null;
  avatarSeed: string | null;
  currentUserId: string;
  when: string;
  edited?: boolean;
  compact?: boolean;
}

export function ForumAuthor({
  authorId,
  displayName,
  username,
  avatarSeed,
  currentUserId,
  when,
  edited = false,
  compact = false,
}: ForumAuthorProps) {
  const label = displayName ?? username ?? 'Member';
  const isOwn = authorId === currentUserId;

  return (
    <div className="flex min-w-0 items-center gap-2">
      <IdenticonAvatar
        seed={avatarSeed ?? username ?? authorId}
        label={label}
        size={compact ? 28 : 36}
        userId={isOwn ? authorId : undefined}
      />
      <div className="min-w-0 leading-tight">
        <div className="flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
          <span className={compact ? 'text-xs font-semibold text-thread-text' : 'text-sm font-semibold text-thread-text'}>
            {isOwn ? 'You' : label}
          </span>
          {username && (
            <span className="text-xs text-thread-muted">@{username}</span>
          )}
        </div>
        <p className="text-xs text-thread-muted">
          {when}
          {edited ? ' · Edited' : ''}
        </p>
      </div>
    </div>
  );
}
