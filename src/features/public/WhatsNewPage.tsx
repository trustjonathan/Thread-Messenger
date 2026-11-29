import { Link } from 'react-router-dom';
import PublicLayout from './PublicLayout';
import Seo from './Seo';

const releases = [
  {
    date: '28 Nov 2026',
    title: 'More control over sent messages',
    items: [
      'Edit a sent message within 15 minutes, with an Edited label.',
      'Delete your own messages for everyone in the conversation.',
      'Read-once in 1:1 chats, consumed when you leave the chat or hide the tab.',
      'Sending, sent, delivered and read states on messages.',
    ],
  },
  {
    date: '25 Nov 2026',
    title: 'Group chats and Thread AI',
    items: [
      'Group conversations with up to 20 members and creator/admin controls.',
      'Thread AI in its own in-app area, with streaming replies, stop, retry and copy.',
      'Thread AI currently has no in-app quota or cooldown.',
    ],
  },
  {
    date: '24 Nov 2026',
    title: 'Installable and resilient',
    items: [
      'Install Thread from Chrome or add it to the home screen in Safari.',
      'Recent profile, conversations and messages are cached locally.',
      'Outgoing messages can queue and flush when you reconnect.',
    ],
  },
];

const limitations = [
  'Thread is a free beta and may change, be slow, or be unavailable.',
  'Messages are not end-to-end encrypted.',
  'Local offline copies are not encrypted by Thread.',
  'Text only — no files, images or other media in chats.',
  'Read-once does not prevent copying or screenshots.',
  'Thread is intended for users aged 18 and over.',
];

export default function WhatsNewPage() {
  return (
    <PublicLayout>
      <Seo
        title="What's new in Thread"
        description="A dated changelog of Thread Messenger features and honest limitations."
        path="/whats-new"
      />
      <main id="main-content" className="mx-auto max-w-3xl px-4 py-12 sm:px-6 sm:py-16">
        <p className="text-sm font-semibold uppercase tracking-wide text-indigo-700 dark:text-indigo-300">
          Changelog
        </p>
        <h1 className="mt-3 text-4xl font-bold tracking-tight text-slate-950 dark:text-white">
          What&apos;s new in Thread
        </h1>
        <p className="mt-4 text-slate-600 dark:text-slate-300">
          A short, dated record of what shipped. Thread is a free beta, so details can change.
        </p>

        <div className="mt-10 space-y-6">
          {releases.map((release) => (
            <section
              data-reveal
              key={release.date}
              className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900"
            >
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                {release.date}
              </p>
              <h2 className="mt-2 text-xl font-semibold text-slate-950 dark:text-white">
                {release.title}
              </h2>
              <ul className="mt-4 space-y-2 text-sm leading-6 text-slate-600 dark:text-slate-300">
                {release.items.map((item) => (
                  <li key={item}>· {item}</li>
                ))}
              </ul>
            </section>
          ))}
        </div>

        <section
          data-reveal
          className="mt-10 rounded-2xl border border-slate-200 bg-slate-100 p-6 dark:border-slate-800 dark:bg-slate-900/70"
        >
          <h2 className="text-xl font-semibold text-slate-950 dark:text-white">Known limitations</h2>
          <ul className="mt-4 space-y-2 text-sm leading-6 text-slate-600 dark:text-slate-300">
            {limitations.map((item) => (
              <li key={item}>· {item}</li>
            ))}
          </ul>
          <p className="mt-4 text-sm leading-6 text-slate-600 dark:text-slate-300">
            Full details are in our <Link className="font-semibold text-indigo-700 underline dark:text-indigo-400" to="/privacy">Privacy Policy</Link> and <Link className="font-semibold text-indigo-700 underline dark:text-indigo-400" to="/terms">Terms of Use</Link>.
          </p>
        </section>

        <p className="mt-8 text-sm text-slate-600 dark:text-slate-300">
          Ready to try it? <Link className="font-semibold text-indigo-700 underline dark:text-indigo-400" to="/signin">Sign in to Thread</Link>.
        </p>
      </main>
    </PublicLayout>
  );
}
