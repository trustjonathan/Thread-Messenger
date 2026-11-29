import {
  ArrowRight,
  Bot,
  Check,
  Download,
  MessageCircle,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  UsersRound,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import PublicLayout from '../public/PublicLayout';
import Seo from '../public/Seo';

interface ImageAsset {
  src: string;
  srcSet?: string;
  sizes?: string;
  width: number;
  height: number;
  alt: string;
}

interface ProductShotProps extends ImageAsset {
  caption: string;
  priority?: boolean;
  className?: string;
  captionClassName?: string;
}

function ProductShot({
  src,
  srcSet,
  sizes,
  width,
  height,
  alt,
  caption,
  priority = false,
  className = '',
  captionClassName = 'text-slate-600 dark:text-slate-300',
}: ProductShotProps) {
  return (
    <figure className={className}>
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-lg shadow-slate-300/40 dark:border-slate-700 dark:bg-slate-900 dark:shadow-black/30">
        <img
          src={src}
          srcSet={srcSet}
          sizes={sizes}
          width={width}
          height={height}
          alt={alt}
          loading={priority ? 'eager' : 'lazy'}
          decoding="async"
          fetchPriority={priority ? 'high' : undefined}
          className="h-auto w-full"
        />
      </div>
      <figcaption className={`mt-3 text-sm leading-6 ${captionClassName}`}>
        {caption}
      </figcaption>
    </figure>
  );
}

function PeoplePhoto({
  src,
  alt,
  className = '',
}: {
  src: string;
  alt: string;
  className?: string;
}) {
  return (
    <img
      src={src}
      width="960"
      height="640"
      alt={alt}
      loading="lazy"
      decoding="async"
      className={className}
    />
  );
}

const shots = {
  workspace: {
    src: '/screenshots/thread-workspace.webp',
    srcSet: '/screenshots/thread-workspace-960.webp 960w, /screenshots/thread-workspace.webp 1440w',
    sizes: '(max-width: 1024px) 100vw, 44vw',
    width: 1440,
    height: 900,
    alt: 'Thread desktop workspace with a conversation open beside the chat list',
  },
  username: {
    src: '/screenshots/thread-username-lookup.webp',
    srcSet: '/screenshots/thread-username-lookup-960.webp 960w, /screenshots/thread-username-lookup.webp 1440w',
    sizes: '(max-width: 1024px) 100vw, 50vw',
    width: 1440,
    height: 900,
    alt: 'Thread username search showing a matching Thread profile',
  },
  groups: {
    src: '/screenshots/thread-groups.webp',
    srcSet: '/screenshots/thread-groups-960.webp 960w, /screenshots/thread-groups.webp 1200w',
    sizes: '(max-width: 1024px) 100vw, 50vw',
    width: 1200,
    height: 800,
    alt: 'A group conversation in Thread with several named members',
  },
  actions: {
    src: '/screenshots/thread-inline-actions.webp',
    srcSet: '/screenshots/thread-inline-actions-960.webp 960w, /screenshots/thread-inline-actions.webp 1440w',
    sizes: '(max-width: 1024px) 100vw, 50vw',
    width: 1440,
    height: 900,
    alt: 'Inline actions open on a sent message in Thread',
  },
  delivery: {
    src: '/screenshots/thread-delivery-states.webp',
    srcSet: '/screenshots/thread-delivery-states-960.webp 960w, /screenshots/thread-delivery-states.webp 1200w',
    sizes: '(max-width: 1024px) 100vw, 50vw',
    width: 1200,
    height: 800,
    alt: 'Thread messages showing sending, sent, delivered and read states',
  },
  ai: {
    src: '/screenshots/thread-ai-pane.webp',
    srcSet: '/screenshots/thread-ai-pane-960.webp 960w, /screenshots/thread-ai-pane.webp 1200w',
    sizes: '(max-width: 1024px) 100vw, 50vw',
    width: 1200,
    height: 800,
    alt: 'Thread AI pane with a formatted answer and follow-up prompt',
  },
  safety: {
    src: '/screenshots/thread-safety-controls.webp',
    srcSet: '/screenshots/thread-safety-controls-960.webp 960w, /screenshots/thread-safety-controls.webp 1440w',
    sizes: '(max-width: 1024px) 100vw, 50vw',
    width: 1440,
    height: 900,
    alt: 'Thread block user confirmation dialog',
  },
  mobile: {
    src: '/screenshots/thread-mobile-chat.webp',
    width: 390,
    height: 844,
    alt: 'Thread conversation open on a mobile phone',
  },
  chatBeta: {
    src: '/screenshots/thread-chat-beta.webp',
    width: 390,
    height: 844,
    alt: 'Thread Chat beta interface on an Android phone',
  },
} satisfies Record<string, ImageAsset>;

const people = {
  findFriend: '/images/people/people-find-friend.webp',
  groupTable: '/images/people/people-group-table.webp',
  aiDesk: '/images/people/people-ai-desk.webp',
  mobileOut: '/images/people/people-mobile-out.webp',
} as const;

const steps = [
  {
    title: 'Sign in',
    text: 'Sign in with Google to open your Thread account.',
  },
  {
    title: 'Choose a username',
    text: 'Set your username and make it easy for people to find you.',
  },
  {
    title: 'Start a conversation',
    text: 'Find someone by exact username or open a group conversation.',
  },
];

const features = [
  {
    icon: MessageCircle,
    title: 'Text messaging',
    text: 'Send and read text conversations in a focused interface, with a 2,000-character limit.',
  },
  {
    icon: Search,
    title: 'Username lookup',
    text: 'Find people by their exact Thread username, or share a personal invite link.',
  },
  {
    icon: UsersRound,
    title: 'Groups',
    text: 'Create and manage group conversations with up to 20 members.',
  },
  {
    icon: Bot,
    title: 'Thread AI',
    text: 'Ask Thread AI inside the app. There is currently no in-app AI quota or cooldown.',
  },
  {
    icon: Check,
    title: 'Message controls',
    text: 'Edit a sent message within 15 minutes, delete it for everyone, and use read-once in 1:1 chats.',
  },
  {
    icon: Download,
    title: 'Install on your device',
    text: 'Install Thread as a PWA in supported desktop and mobile browsers.',
  },
];

const faqs = [
  {
    question: 'Do I need an account?',
    answer: 'Yes. Thread uses Google Sign-In to create and identify your account.',
  },
  {
    question: 'Can I change my username?',
    answer: 'Your username is chosen once when you sign up and cannot be changed in the app. Your display name is editable in settings.',
  },
  {
    question: 'Can I edit or delete messages?',
    answer: 'You can edit a sent message within 15 minutes and delete your own messages for everyone in the conversation.',
  },
  {
    question: 'Does Thread AI have a quota?',
    answer: 'There is currently no in-app AI quota or cooldown. Features may change as Thread is a free beta.',
  },
  {
    question: 'Can I install Thread?',
    answer: 'On Android Chrome, use the browser menu and choose Install app. On iPhone or iPad Safari, use Share and Add to Home Screen.',
  },
  {
    question: 'Are messages end-to-end encrypted?',
    answer: 'No. Messages are not end-to-end encrypted. Read the Privacy Policy for details about how data is handled.',
  },
];

export default function LandingPage() {
  return (
    <PublicLayout>
      <Seo
        title="Thread — Text conversations, made clear"
        description="Sign in to Thread to find people by username, message them, use groups, and chat with Thread AI."
        path="/"
      />
      <main id="main-content" className="overflow-hidden">
        <section data-reveal className="relative px-4 py-14 sm:px-6 sm:py-20 lg:px-8">
          <div
            className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-80 bg-gradient-to-b from-indigo-50 via-indigo-50/40 to-transparent dark:from-indigo-950/40 dark:via-indigo-950/10"
            aria-hidden="true"
          />
          <div className="mx-auto grid max-w-6xl items-center gap-12 lg:grid-cols-[minmax(0,1fr)_minmax(0,520px)]">
            <div className="max-w-xl">
              <p className="mb-4 inline-flex min-h-8 items-center rounded-full border border-indigo-200 bg-indigo-50 px-3 text-sm font-semibold text-indigo-700 dark:border-indigo-900 dark:bg-indigo-950/50 dark:text-indigo-300">
                Simple text conversations
              </p>
              <h1 className="text-4xl font-bold leading-tight tracking-tight text-slate-950 dark:text-white sm:text-5xl lg:text-6xl">
                Text messaging, made clear.
              </h1>
              <p className="mt-5 max-w-lg text-lg leading-8 text-slate-600 dark:text-slate-300">
                Find people by username, start a conversation, and keep group chats and Thread AI in one place.
              </p>
              <div className="mt-8 flex flex-col gap-3 sm:flex-row">
                <Link
                  to="/signin"
                  className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-indigo-600 px-6 py-3 font-semibold text-white shadow-sm shadow-indigo-600/20 transition hover:bg-indigo-700 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:ring-offset-2 dark:focus:ring-offset-slate-950"
                >
                  Sign in with Google
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
                <a
                  href="#how-it-works"
                  className="inline-flex min-h-12 items-center justify-center rounded-xl border border-slate-300 px-6 py-3 font-semibold text-slate-800 transition hover:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500 dark:border-slate-700 dark:text-slate-100 dark:hover:bg-slate-900"
                >
                  See how it works
                </a>
              </div>
              <p className="mt-6 flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm leading-6 text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
                <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
                <span>
                  <strong>Messages are not end-to-end encrypted.</strong>{' '}
                  <Link className="font-semibold underline" to="/privacy">
                    Read the privacy details.
                  </Link>
                </span>
              </p>
            </div>
            <ProductShot {...shots.workspace} caption="The Thread desktop workspace with a conversation open." priority className="mx-auto w-full max-w-[520px]" />
          </div>
        </section>

        <section data-reveal id="find-people" className="border-y border-slate-200 bg-white px-4 py-16 dark:border-slate-800 dark:bg-slate-950 sm:px-6 lg:px-8">
          <div className="mx-auto grid max-w-6xl items-center gap-10 lg:grid-cols-2">
            <div className="order-2 lg:order-1">
              <p className="text-sm font-semibold uppercase tracking-wide text-indigo-700 dark:text-indigo-300">Start with a name</p>
              <h2 className="mt-3 text-3xl font-bold tracking-tight text-slate-950 dark:text-white">Find people by username.</h2>
              <p className="mt-4 leading-7 text-slate-600 dark:text-slate-300">
                Search an exact Thread username or share your own invite link. Once you connect, the conversation starts in a focused chat window.
              </p>
              <ul className="mt-6 space-y-3 text-sm leading-6 text-slate-700 dark:text-slate-200">
                <li className="flex items-start gap-3"><Check className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" aria-hidden="true" />Exact username search</li>
                <li className="flex items-start gap-3"><Check className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" aria-hidden="true" />Personal invite links</li>
              </ul>
              <PeoplePhoto
                src={people.findFriend}
                alt="Two friends talking over tea at a table"
                className="mt-8 h-56 w-full max-w-md rounded-2xl object-cover shadow-lg shadow-slate-300/40 dark:shadow-black/30 sm:h-64"
              />
            </div>
            <ProductShot
              {...shots.username}
              caption="Exact username lookup in Thread."
              className="order-1 w-full lg:order-2"
            />
          </div>
        </section>

        <section data-reveal id="groups" className="mx-auto max-w-6xl px-4 py-16 sm:px-6 lg:px-8">
          <div className="grid items-center gap-10 lg:grid-cols-2">
            <ProductShot
              {...shots.groups}
              caption="A group conversation with named members and their messages."
              className="w-full"
            />
            <div>
              <p className="text-sm font-semibold uppercase tracking-wide text-indigo-700 dark:text-indigo-300">Groups</p>
              <h2 className="mt-3 text-3xl font-bold tracking-tight text-slate-950 dark:text-white">Keep everyone in one thread.</h2>
              <p className="mt-4 leading-7 text-slate-600 dark:text-slate-300">
                Create a group conversation with up to 20 members. Creator and admin controls keep the space organised as the conversation grows.
              </p>
              <PeoplePhoto
                src={people.groupTable}
                alt="Friends talking together around a table"
                className="mt-8 h-56 w-full max-w-md rounded-2xl object-cover shadow-lg shadow-slate-300/40 dark:shadow-black/30 sm:h-64"
              />
            </div>
          </div>
        </section>

        <section data-reveal id="message-controls" className="border-y border-slate-200 bg-slate-100 px-4 py-16 dark:border-slate-800 dark:bg-slate-900/70 sm:px-6 lg:px-8">
          <div className="mx-auto max-w-6xl">
            <div className="max-w-2xl">
              <p className="text-sm font-semibold uppercase tracking-wide text-indigo-700 dark:text-indigo-300">Message controls</p>
              <h2 className="mt-3 text-3xl font-bold tracking-tight text-slate-950 dark:text-white">Clear from send to read.</h2>
              <p className="mt-4 leading-7 text-slate-700 dark:text-slate-300">
                Act on a message where it sits, and see where it is in its journey.
              </p>
            </div>
            <div className="mt-8 grid gap-8 lg:grid-cols-2">
              <ProductShot
                {...shots.actions}
                caption="Inline actions on a sent message."
                className="w-full"
              />
              <ProductShot
                {...shots.delivery}
                caption="Sending, sent, delivered and read states."
                className="w-full"
              />
            </div>
            <ul className="mt-8 grid gap-3 text-sm leading-6 text-slate-700 dark:text-slate-200 sm:grid-cols-3">
              <li className="flex items-start gap-3"><Check className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" aria-hidden="true" />Edit within 15 minutes</li>
              <li className="flex items-start gap-3"><Check className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" aria-hidden="true" />Delete for everyone</li>
              <li className="flex items-start gap-3"><Check className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" aria-hidden="true" />Read-once in 1:1 chats</li>
            </ul>
          </div>
        </section>

        <section data-reveal id="thread-ai" className="mx-auto max-w-6xl px-4 py-16 sm:px-6 lg:px-8">
          <div className="grid items-center gap-10 lg:grid-cols-2">
            <div className="order-2 lg:order-1">
              <p className="text-sm font-semibold uppercase tracking-wide text-indigo-700 dark:text-indigo-300">Thread AI</p>
              <h2 className="mt-3 text-3xl font-bold tracking-tight text-slate-950 dark:text-white">A quick answer, without leaving the app.</h2>
              <p className="mt-4 leading-7 text-slate-600 dark:text-slate-300">
                Open Thread AI in its own area to ask a question, refine a reply, or work through a problem. Replies stream in, and you can stop, retry or copy them.
              </p>
              <p className="mt-4 flex items-start gap-3 rounded-xl border border-indigo-100 bg-indigo-50 p-3 text-sm leading-6 text-indigo-900 dark:border-indigo-900/60 dark:bg-indigo-950/30 dark:text-indigo-200">
                <Sparkles className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
                <span>There is currently no in-app AI quota or cooldown.</span>
              </p>
              <PeoplePhoto
                src={people.aiDesk}
                alt="A person working on a laptop at a kitchen table"
                className="mt-8 h-56 w-full max-w-md rounded-2xl object-cover shadow-lg shadow-slate-300/40 dark:shadow-black/30 sm:h-64"
              />
            </div>
            <ProductShot
              {...shots.ai}
              caption="Thread AI with a formatted answer and a prompt ready to send."
              className="order-1 w-full lg:order-2"
            />
          </div>
        </section>

        <section data-reveal id="safety" className="border-y border-slate-200 bg-white px-4 py-16 dark:border-slate-800 dark:bg-slate-950 sm:px-6 lg:px-8">
          <div className="mx-auto grid max-w-6xl items-center gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
            <ProductShot
              {...shots.safety}
              caption="Confirmation before blocking a user in Thread."
              className="w-full"
            />
            <div>
              <p className="text-sm font-semibold uppercase tracking-wide text-indigo-700 dark:text-indigo-300">Safety controls</p>
              <h2 className="mt-3 text-3xl font-bold tracking-tight text-slate-950 dark:text-white">Tools for unwanted interactions.</h2>
              <p className="mt-4 leading-7 text-slate-600 dark:text-slate-300">
                Block a user or report a message or user from inside a conversation. The confirmation step makes the action explicit.
              </p>
              <ul className="mt-6 space-y-3 text-sm leading-6 text-slate-700 dark:text-slate-200">
                <li className="flex items-start gap-3"><ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" aria-hidden="true" />Block users</li>
                <li className="flex items-start gap-3"><ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" aria-hidden="true" />Report messages or users</li>
              </ul>
            </div>
          </div>
        </section>

        <section data-reveal id="mobile" className="bg-slate-950 px-4 py-16 sm:px-6 lg:px-8">
          <div className="mx-auto grid max-w-6xl items-center gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,420px)]">
            <div className="grid gap-5 sm:grid-cols-2">
              <ProductShot
                {...shots.mobile}
                caption="A Thread conversation on mobile."
                className="mx-auto w-full max-w-[280px]"
                captionClassName="text-slate-300"
              />
              <ProductShot
                {...shots.chatBeta}
                caption="Thread Chat beta on Android."
                className="mx-auto w-full max-w-[280px]"
                captionClassName="text-slate-300"
              />
            </div>
            <div>
              <p className="text-sm font-semibold uppercase tracking-[0.18em] text-indigo-300">On the move</p>
              <h2 className="mt-3 text-3xl font-bold tracking-tight text-white">Conversations in your pocket.</h2>
              <p className="mt-4 leading-7 text-slate-300">
                Use Thread in a mobile browser, or install it as a web app in supported browsers. Thread Chat is a separate Android beta for nearby conversations when internet access is limited.
              </p>
              <Link
                to="/t-chat"
                className="mt-6 inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-indigo-600 px-5 font-semibold text-white transition hover:bg-indigo-700 focus:outline-none focus:ring-2 focus:ring-indigo-300 focus:ring-offset-2 focus:ring-offset-slate-950"
              >
                <Download className="h-5 w-5" aria-hidden="true" />
                Explore Thread Chat beta
              </Link>
              <p className="mt-3 text-xs leading-5 text-slate-400">Beta Android build. Not required to use Thread on the web.</p>
              <PeoplePhoto
                src={people.mobileOut}
                alt="People using phones while out together"
                className="mt-7 h-56 w-full max-w-md rounded-2xl object-cover shadow-lg shadow-black/30"
              />
            </div>
          </div>
        </section>

        <section data-reveal id="how-it-works" className="border-y border-slate-200 bg-white px-4 py-16 dark:border-slate-800 dark:bg-slate-950 sm:px-6 lg:px-8">
          <div className="mx-auto max-w-6xl">
            <h2 className="text-3xl font-bold tracking-tight text-slate-950 dark:text-white">How it works</h2>
            <div className="mt-8 grid gap-4 md:grid-cols-3">
              {steps.map((step, index) => (
                <article key={step.title} className="rounded-2xl border border-slate-200 p-5 dark:border-slate-800">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-50 text-sm font-bold text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
                    {index + 1}
                  </div>
                  <h3 className="mt-4 text-lg font-semibold text-slate-950 dark:text-white">{step.title}</h3>
                  <p className="mt-2 text-sm leading-6 text-slate-600 dark:text-slate-300">{step.text}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section data-reveal className="mx-auto max-w-6xl px-4 py-16 sm:px-6 lg:px-8">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
            <div className="max-w-2xl">
              <p className="text-sm font-semibold uppercase tracking-wide text-indigo-700 dark:text-indigo-300">Everything in one place</p>
              <h2 className="mt-3 text-3xl font-bold tracking-tight text-slate-950 dark:text-white">Features</h2>
            </div>
            <Link className="inline-flex min-h-11 items-center text-sm font-semibold text-indigo-700 underline dark:text-indigo-300" to="/whats-new">
              See what&apos;s new
            </Link>
          </div>
          <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {features.map((feature) => (
              <article key={feature.title} className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                <feature.icon className="h-6 w-6 text-indigo-600 dark:text-indigo-400" aria-hidden="true" />
                <h3 className="mt-4 font-semibold text-slate-950 dark:text-white">{feature.title}</h3>
                <p className="mt-2 text-sm leading-6 text-slate-600 dark:text-slate-300">{feature.text}</p>
              </article>
            ))}
          </div>
        </section>

        <section data-reveal id="faq" className="mx-auto max-w-3xl px-4 py-16 sm:px-6">
          <h2 className="text-3xl font-bold tracking-tight text-slate-950 dark:text-white">Frequently asked questions</h2>
          <div className="mt-8 divide-y divide-slate-200 border-y border-slate-200 dark:divide-slate-800 dark:border-slate-800">
            {faqs.map((faq) => (
              <details key={faq.question} className="group py-2">
                <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 font-semibold text-slate-950 focus:outline-none focus:ring-2 focus:ring-indigo-500 dark:text-white">
                  {faq.question}
                  <span className="text-indigo-600 transition group-open:rotate-45" aria-hidden="true">+</span>
                </summary>
                <p className="pb-5 text-sm leading-6 text-slate-600 dark:text-slate-300">{faq.answer}</p>
              </details>
            ))}
          </div>
        </section>

        <section data-reveal className="border-y border-slate-800 bg-slate-950 px-4 py-12 sm:px-6 lg:px-8">
          <div className="mx-auto grid max-w-6xl items-center gap-8 md:grid-cols-[minmax(0,1fr)_320px]">
            <div>
              <p className="text-sm font-semibold uppercase tracking-[0.18em] text-indigo-300">Connect · Chat · Belong</p>
              <h2 className="mt-3 text-3xl font-bold tracking-tight text-white">Start a conversation on Thread.</h2>
              <p className="mt-3 max-w-xl leading-7 text-slate-300">
                Find people by username and bring your conversations together in one place.
              </p>
              <Link
                to="/signin"
                className="mt-6 inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-indigo-600 px-5 font-semibold text-white transition hover:bg-indigo-700 focus:outline-none focus:ring-2 focus:ring-indigo-300 focus:ring-offset-2 focus:ring-offset-slate-950"
              >
                Get started
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>
            <img
              src="/thread-wordmark-glow.jpeg"
              alt="Thread wordmark wrapped in a purple thread spool"
              width="1280"
              height="720"
              loading="lazy"
              decoding="async"
              className="mx-auto h-auto w-full max-w-[320px] rounded-2xl"
            />
          </div>
        </section>
      </main>
    </PublicLayout>
  );
}
