import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { onAuthChange } from '@/lib/apiClient';

export interface AvatarSeedEntry {
  userId: string;
  avatarSeed: string | null;
}

interface AvatarOverrideContextType {
  avatarSeedOverrides: Record<string, string | null>;
  /**
   * Apply one live seed. A null seed is an explicit clear: it stops stale list
   * data from being used until a fresh seed arrives.
   */
  setAvatarSeedOverride: (userId: string, avatarSeed: string | null) => void;
  /**
   * Bootstrap a batch of seeds fetched from the API. Null entries are skipped so
   * stale list data cannot erase a newer realtime seed or explicit clear.
   */
  setAvatarSeedOverrides: (entries: AvatarSeedEntry[]) => void;
}

const AvatarOverrideContext = createContext<AvatarOverrideContextType | undefined>(undefined);

const NOOP_SET: AvatarOverrideContextType['setAvatarSeedOverride'] = () => {};
const NOOP_SET_BATCH: AvatarOverrideContextType['setAvatarSeedOverrides'] = () => {};

export function AvatarOverrideProvider({ children }: { children: ReactNode }) {
  const [avatarSeedOverrides, setAvatarSeedOverridesState] = useState<Record<string, string | null>>(
    {}
  );

  const setAvatarSeedOverride = useCallback((userId: string, avatarSeed: string | null) => {
    setAvatarSeedOverridesState((prev) => {
      if (!(userId in prev) || prev[userId] !== avatarSeed) {
        return { ...prev, [userId]: avatarSeed };
      }
      return prev;
    });
  }, []);

  const setAvatarSeedOverrides = useCallback((entries: AvatarSeedEntry[]) => {
    if (entries.length === 0) return;
    setAvatarSeedOverridesState((prev) => {
      const next = { ...prev };
      let changed = false;
      for (const { userId, avatarSeed } of entries) {
        if (!avatarSeed) continue;
        // An explicit live clear outranks list data fetched before that reset.
        if (userId in next && next[userId] === null) continue;
        if (next[userId] === avatarSeed) continue;
        next[userId] = avatarSeed;
        changed = true;
      }
      return changed ? next : prev;
    });
  }, []);

  // The signed-in user's avatar is authoritative from the auth profile, including
  // immediately after save (api.updateAvatarSeed emits an auth change).
  useEffect(() => {
    let mounted = true;
    const unsubscribe = onAuthChange((user) => {
      if (!mounted || !user) return;
      setAvatarSeedOverride(user.id, user.avatarSeed ?? null);
    });
    return () => {
      mounted = false;
      unsubscribe();
    };
  }, [setAvatarSeedOverride]);

  const value = useMemo(
    () => ({ avatarSeedOverrides, setAvatarSeedOverride, setAvatarSeedOverrides }),
    [avatarSeedOverrides, setAvatarSeedOverride, setAvatarSeedOverrides]
  );

  return <AvatarOverrideContext.Provider value={value}>{children}</AvatarOverrideContext.Provider>;
}

/**
 * Returns undefined when there is no live override, a seed string when one is
 * active, and an empty string for an explicit clear (reset to Default).
 */
export function useAvatarSeedOverride(userId: string | undefined): string | undefined {
  const ctx = useContext(AvatarOverrideContext);
  if (!ctx || !userId || !(userId in ctx.avatarSeedOverrides)) return undefined;
  return ctx.avatarSeedOverrides[userId] ?? '';
}

export function useSetAvatarSeedOverride(): AvatarOverrideContextType['setAvatarSeedOverride'] {
  return useContext(AvatarOverrideContext)?.setAvatarSeedOverride ?? NOOP_SET;
}

export function useSetAvatarSeedOverrides(): AvatarOverrideContextType['setAvatarSeedOverrides'] {
  return useContext(AvatarOverrideContext)?.setAvatarSeedOverrides ?? NOOP_SET_BATCH;
}
