import { z } from 'zod';

/** Long enough for a slow answer, short enough that nobody is still waiting for it. */
const PATIENCE = 5000;
const LONGEST = 200;
const LONGEST_LINK = 2000;

/**
 * Only these two services are ever asked, and never the pasted address itself.
 * A server that opens any link it is given can be sent to look at private ones.
 */
const YOUTUBE = 'https://www.youtube.com/oembed';
const ANILIST = 'https://graphql.anilist.co';

/** The video a YouTube link points to, whichever way it was shared. */
export const videoIn = (link: URL): string | null => {
  const host = link.hostname.replace(/^(www|m|music)\./, '');
  const [first, second] = link.pathname.split('/').filter(Boolean);
  const id = host === 'youtu.be' ? first
    : host !== 'youtube.com' && host !== 'youtube-nocookie.com' ? null
      : ['shorts', 'live', 'embed'].includes(first) ? second : link.searchParams.get('v');
  return id && /^[\w-]{11}$/.test(id) ? id : null;
};

/** The show and episode a streaming address spells out, as in /watch/sousou-no-frieren-episode-1. */
export const episodeIn = (link: URL): { show: string; episode: number } | null => {
  for (const part of link.pathname.split('/').reverse()) {
    const found = /^(.*[a-z].*?)-(?:episode|ep)-?(\d{1,4})(?:-.*)?$/i.exec(part);
    if (found) return { show: found[1].replaceAll('-', ' '), episode: Number(found[2]) };
  }
  return null;
};

const plain = (name: string): string => name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

const video = z.object({ title: z.string().trim().min(1) });
const shows = z.object({
  data: z.object({
    Page: z.object({
      media: z.array(z.object({
        title: z.object({ romaji: z.string().nullable(), english: z.string().nullable(), native: z.string().nullable() }),
        synonyms: z.array(z.string()),
      })),
    }),
  }),
});
const SEARCH = 'query ($search: String) { Page(perPage: 5) { media(search: $search, type: ANIME) { title { romaji english native } synonyms } } }';

const answer = async <Value>(schema: z.ZodType<Value>, asking: Promise<Response>): Promise<Value | null> => {
  const response = await asking;
  return response.ok ? schema.safeParse(await response.json()).data ?? null : null;
};

/** What a link is called, or null when nothing trustworthy says. Never an error: a title is only a convenience. */
export const aboutLink = async (address: string, request: typeof fetch = fetch): Promise<string | null> => {
  if (address.length > LONGEST_LINK) return null;
  const link = URL.parse(address);
  if (!link || !/^https?:$/.test(link.protocol)) return null;
  const signal = AbortSignal.timeout(PATIENCE);
  try {
    const id = videoIn(link);
    if (id) {
      const about = new URL(YOUTUBE);
      about.search = new URLSearchParams({ format: 'json', url: `https://www.youtube.com/watch?v=${id}` }).toString();
      return (await answer(video, request(about.href, { signal })))?.title.slice(0, LONGEST) ?? null;
    }
    const watching = episodeIn(link);
    if (!watching) return null;
    const found = await answer(shows, request(ANILIST, {
      method: 'POST', signal, headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ query: SEARCH, variables: { search: watching.show } }),
    }));
    // A search always finds something. Only the very same name is worth writing down.
    const show = found?.data.Page.media.find(({ title, synonyms }) =>
      [title.romaji, title.english, title.native, ...synonyms].some((name) => name && plain(name) === plain(watching.show)));
    if (!show) return null;
    const { native, english, romaji } = show.title;
    const known = english ?? romaji;
    return `${native ? (known ? `${native} (${known})` : native) : known} Ep ${watching.episode}`.slice(0, LONGEST);
  } catch {
    return null;
  }
};
