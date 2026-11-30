import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import {
  AppShell,
  getAppSection,
  getLastAppSection,
} from '@/components/layout/AppShell';
import type { CurrentUser } from '@/types/api';

const user: CurrentUser = {
  id: 'shell-user',
  username: 'alice',
  displayName: 'Alice',
  usernameSet: true,
};

function renderShell(path: string) {
  return renderToStaticMarkup(
    <MemoryRouter initialEntries={[path]}>
      <AppShell user={user} authLoading={false}>
        <main>Current page</main>
      </AppShell>
    </MemoryRouter>
  );
}

describe('AppShell navigation', () => {
  it('renders persistent section navigation and the chats action', () => {
    const html = renderShell('/chats');
    expect(html).toContain('aria-label="App navigation"');
    expect(html).toContain('aria-label="Chats"');
    expect(html).toContain('aria-label="Forums"');
    expect(html).toContain('aria-label="AI"');
    expect(html).toContain('aria-label="New chat"');
    expect(html).toContain('aria-current="page"');
  });

  it('shows the contextual new-post action in Forums and no action in AI', () => {
    expect(renderShell('/forums')).toContain('aria-label="New post"');
    expect(renderShell('/ai')).not.toContain('aria-label="New chat"');
    expect(renderShell('/ai')).not.toContain('aria-label="New post"');
  });

  it('omits the mobile navigation wrapper while a conversation is open', () => {
    const html = renderShell('/chats/conversation-1');
    expect(html).not.toContain('lg:hidden');
    expect(html).toContain('hidden lg:block');
  });

  it('classifies top-level sections without changing deep-link paths', () => {
    expect(getAppSection('/chats/abc')).toBe('chats');
    expect(getAppSection('/f/example-forum')).toBe('forums');
    expect(getAppSection('/ai')).toBe('ai');
    expect(getAppSection('/invite/code')).toBeNull();
  });

  it('defaults to Chats when no saved section is available', () => {
    expect(getLastAppSection('unavailable-user')).toBe('chats');
  });
});
