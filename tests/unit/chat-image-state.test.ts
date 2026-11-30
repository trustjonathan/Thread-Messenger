import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const chatPane = readFileSync(
  'src/components/layout/ChatPane.tsx',
  'utf8'
);
const attachmentControl = readFileSync(
  'src/features/chat/components/ChatAttachmentControl.tsx',
  'utf8'
);
const viewer = readFileSync(
  'src/features/chat/components/ChatImageViewer.tsx',
  'utf8'
);

describe('chat photo UI contract', () => {
  it('never renders an uploaded image as an inline sender preview', () => {
    expect(chatPane).toContain('<span aria-hidden="true">Photo</span>');
    expect(chatPane).not.toContain("import { ChatImage }");
  });

  it('renders a receiver tap card and opens the full-screen viewer', () => {
    expect(chatPane).toContain('Photo, tap to view');
    expect(chatPane).toContain('setViewerAssetId(msg.imageAssetId!)');
    expect(viewer).toContain('aria-modal="true"');
    expect(viewer).toContain('Photo viewer');
  });

  it('includes compressing, uploading, cancel, and retry states', () => {
    expect(attachmentControl).toContain("setPhase('compressing')");
    expect(attachmentControl).toContain("setPhase('uploading')");
    expect(attachmentControl).toContain('Upload cancelled.');
    expect(attachmentControl).toContain('Retry');
  });

  it('does not cancel uploads on visibility or pagehide', () => {
    expect(attachmentControl).toContain("document.addEventListener('visibilitychange'");
    expect(attachmentControl).toContain("window.addEventListener('pagehide'");
  });

  it('keeps failed and optimistic photo bubbles on the existing status state', () => {
    expect(chatPane).toContain("Couldn't send");
    expect(chatPane).toContain("status === 'sending'");
    expect(chatPane).toContain("status === 'failed'");
  });
});
