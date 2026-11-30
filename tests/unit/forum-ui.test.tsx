import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { ForumAttachmentControl } from '../../src/features/forums/components/ForumAttachmentControl';
import { ForumAuthor } from '../../src/features/forums/components/ForumAuthor';
import { ForumMobileTabs } from '../../src/features/forums/components/ForumMobileTabs';

const author = {
  authorId: '22222222-2222-2222-2222-222222222222',
  displayName: 'Alice Smith',
  username: 'alice',
  avatarSeed: 'basil',
  currentUserId: '11111111-1111-1111-1111-111111111111',
  when: 'Nov 29, 2026, 10:00 AM',
};

describe('forum author presentation', () => {
  it('renders display name, @username and an avatar seeded from author fields', () => {
    const html = renderToStaticMarkup(<ForumAuthor {...author} />);
    expect(html).toContain('Alice Smith');
    expect(html).toContain('@alice');
    expect(html).toContain('aria-label="Alice Smith avatar"');
    expect(html).not.toContain('Thread member');

    const reseeded = renderToStaticMarkup(
      <ForumAuthor {...author} avatarSeed="cedar" />
    );
    expect(reseeded).not.toBe(html);
  });

  it('uses the smaller avatar for comment headers', () => {
    const html = renderToStaticMarkup(<ForumAuthor {...author} compact />);
    expect(html).toContain('width="28"');
    expect(html).toContain('height="28"');
  });

  it('shows the signed-in author as You without a generic fallback', () => {
    const html = renderToStaticMarkup(
      <ForumAuthor
        {...author}
        authorId={author.currentUserId}
        displayName="Current User"
        username="current_user"
        avatarSeed="moss"
      />
    );
    expect(html).toContain('>You<');
    expect(html).not.toContain('Thread member');
  });
});

describe('forum image controls', () => {
  it('keeps the attach button visible but disabled when uploads are not allowed', () => {
    const html = renderToStaticMarkup(
      <ForumAttachmentControl
        forumId="11111111-1111-1111-1111-111111111111"
        assetId={null}
        onChange={() => {}}
        disabled
      />
    );
    expect(html).toContain('Attach image');
    expect(html).toContain('disabled');
  });
});

describe('forum mobile tabs', () => {
  it('renders an accessible tablist with a safe-area bottom offset', () => {
    const html = renderToStaticMarkup(
      <ForumMobileTabs active="posts" onChange={() => {}} />
    );
    expect(html).toContain('role="tablist"');
    expect(html).toContain('aria-label="Forum views"');
    expect(html).toContain('aria-selected="true"');
    expect(html).toContain('aria-selected="false"');
    expect(html).toContain('aria-controls="forum-posts-panel"');
    expect(html).toContain('bottom:calc(82px + env(safe-area-inset-bottom))');
    expect(html).toContain('h-11');
    expect(html).toContain('motion-reduce:transition-none');
  });
});
