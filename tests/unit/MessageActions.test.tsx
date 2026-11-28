import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MessageActions } from '../../src/components/chat/MessageActions';

const render = (overrides: Partial<Parameters<typeof MessageActions>[0]> = {}) =>
  renderToStaticMarkup(
    <MessageActions
      id="message-actions-test"
      isOpen
      body="A message"
      canEdit
      onClose={() => {}}
      onEdit={() => {}}
      onDelete={() => {}}
      {...overrides}
    />
  );

describe('MessageActions inline row', () => {
  it('renders copy, edit and delete as an inline group, not a popover menu', () => {
    const html = render();
    expect(html).toContain('role="group"');
    expect(html).toContain('aria-label="Message actions"');
    expect(html).toContain('aria-label="Copy message"');
    expect(html).toContain('aria-label="Edit message"');
    expect(html).toContain('aria-label="Delete message"');
    expect(html).not.toContain('role="menu"');
    expect(html).not.toContain('absolute');
    expect(html).not.toContain('fixed');
  });

  it('hides Edit outside the edit window', () => {
    expect(render({ canEdit: false })).not.toContain('aria-label="Edit message"');
  });

  it('renders nothing while closed', () => {
    expect(render({ isOpen: false })).toBe('');
  });
});
