import { Link } from 'react-router-dom';
import PublicLayout from './PublicLayout';
import Seo from './Seo';

const photos = [
  {
    title: 'Friends talking over tea',
    file: 'people-find-friend.webp',
    creator: 'Matthew Henry',
    licence: 'CC0 1.0',
    licenceUrl: 'http://creativecommons.org/publicdomain/zero/1.0/deed.en',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Friends_talking_over_tea_(Unsplash).jpg',
  },
  {
    title: 'Friends talking at a table',
    file: 'people-group-table.webp',
    creator: 'waketechcc',
    licence: 'CC0 1.0',
    licenceUrl: 'http://creativecommons.org/publicdomain/zero/1.0/deed.en',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Friends_talk_at_a_table_with_cookout_food.jpg',
  },
  {
    title: 'Person working on a laptop',
    file: 'people-ai-desk.webp',
    creator: 'Shixart1985',
    licence: 'CC BY 2.0',
    licenceUrl: 'https://creativecommons.org/licenses/by/2.0',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Woman_working_on_a_laptop_in_the_kitchen._Top_view.jpg',
  },
  {
    title: 'People using phones outdoors',
    file: 'people-mobile-out.webp',
    creator: 'Rawpixel Ltd',
    licence: 'CC BY 2.0',
    licenceUrl: 'https://creativecommons.org/licenses/by/2.0',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Diverse_people_using_phones.jpeg',
  },
] as const;

export default function CreditsPage() {
  return (
    <PublicLayout>
      <Seo
        title="Photo credits — Thread"
        description="Licences and sources for the people photography used on the Thread website."
        path="/credits"
      />
      <main id="main-content" className="mx-auto max-w-3xl px-4 py-12 sm:px-6 sm:py-16">
        <p className="text-sm font-semibold uppercase tracking-wide text-indigo-700 dark:text-indigo-300">
          Credits
        </p>
        <h1 className="mt-3 text-4xl font-bold tracking-tight text-slate-950 dark:text-white">
          Photo credits
        </h1>
        <p className="mt-4 leading-7 text-slate-600 dark:text-slate-300">
          The people photographs on the Thread website show general settings. They are not Thread users, testimonials or endorsements.
        </p>
        <p className="mt-3 leading-7 text-slate-600 dark:text-slate-300">
          Product screenshots are captured from Thread itself. The photographs below are cropped from their originals to fit the page.
        </p>

        <ul className="mt-10 grid gap-5">
          {photos.map((photo) => (
            <li
              key={photo.file}
              data-reveal
              className="grid gap-5 rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 sm:grid-cols-[minmax(0,200px)_minmax(0,1fr)]"
            >
              <img
                src={`/images/people/${photo.file}`}
                width="960"
                height="640"
                alt=""
                loading="lazy"
                decoding="async"
                className="h-auto w-full rounded-xl object-cover"
              />
              <div>
                <h2 className="text-lg font-semibold text-slate-950 dark:text-white">{photo.title}</h2>
                <p className="mt-2 text-sm leading-6 text-slate-600 dark:text-slate-300">
                  By {photo.creator}.{' '}
                  <a
                    className="font-semibold text-indigo-700 underline dark:text-indigo-300"
                    href={photo.licenceUrl}
                    rel="noreferrer"
                    target="_blank"
                  >
                    {photo.licence}
                  </a>
                  .{' '}
                  <a
                    className="font-semibold text-indigo-700 underline dark:text-indigo-300"
                    href={photo.sourceUrl}
                    rel="noreferrer"
                    target="_blank"
                  >
                    View on Wikimedia Commons
                  </a>
                  .
                </p>
              </div>
            </li>
          ))}
        </ul>

        <p className="mt-8 text-sm text-slate-600 dark:text-slate-300">
          Return to the <Link className="font-semibold text-indigo-700 underline dark:text-indigo-300" to="/">Thread home page</Link>.
        </p>
      </main>
    </PublicLayout>
  );
}
