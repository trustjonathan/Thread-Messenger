import { useRef, type KeyboardEvent } from 'react';

export type ForumMobileView = 'posts' | 'create';

interface ForumMobileTabsProps {
  active: ForumMobileView;
  onChange: (view: ForumMobileView) => void;
}

const TABS: ForumMobileView[] = ['posts', 'create'];

export function ForumMobileTabs({ active, onChange }: ForumMobileTabsProps) {
  const refs = useRef<Array<HTMLButtonElement | null>>([]);

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const current = TABS.indexOf(active);
    let next: number | null = null;

    if (event.key === 'ArrowRight') next = (current + 1) % TABS.length;
    if (event.key === 'ArrowLeft') next = (current - 1 + TABS.length) % TABS.length;
    if (event.key === 'Home') next = 0;
    if (event.key === 'End') next = TABS.length - 1;
    if (next === null) return;

    event.preventDefault();
    const target = TABS[next];
    onChange(target);
    refs.current[next]?.focus();
  };

  return (
    <div
      role="tablist"
      aria-label="Forum views"
      onKeyDown={handleKeyDown}
      className="fixed left-1/2 z-40 flex h-11 -translate-x-1/2 items-center gap-1 rounded-full border border-thread-border bg-thread-surface/95 px-1 shadow-thread backdrop-blur-sm transition-colors motion-reduce:transition-none md:hidden"
      style={{ bottom: 'calc(82px + env(safe-area-inset-bottom))' }}
    >
      {TABS.map((tab, index) => {
        const selected = tab === active;
        return (
          <button
            key={tab}
            ref={(element) => {
              refs.current[index] = element;
            }}
            type="button"
            role="tab"
            id={`forum-tab-${tab}`}
            aria-selected={selected}
            aria-controls={`forum-${tab}-panel`}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(tab)}
            className={`min-h-9 rounded-full px-4 text-sm font-semibold capitalize transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-thread-accent-2 motion-reduce:transition-none ${
              selected
                ? 'bg-thread-accent text-thread-bubble-mine-text'
                : 'text-thread-muted hover:text-thread-text'
            }`}
          >
            {tab === 'posts' ? 'Posts' : 'Create'}
          </button>
        );
      })}
    </div>
  );
}
