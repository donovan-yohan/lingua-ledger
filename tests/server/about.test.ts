// @vitest-environment node
import { expect, it } from 'vitest';
import { aboutLink, episodeIn, videoIn } from '../../server/about.ts';

const frieren = { title: { romaji: 'Sousou no Frieren', english: "Frieren: Beyond Journey's End", native: '葬送のフリーレン' }, synonyms: [] };
const asked: string[] = [];
const services = (media: unknown[] = [frieren], status = 200): typeof fetch => async (input) => {
  asked.push(new URL(String(input)).hostname);
  return Response.json(String(input).includes('oembed') ? { title: '日本語の会話' } : { data: { Page: { media } } }, { status });
};

it('finds the video however the link was shared', () => {
  const links = [
    'https://www.youtube.com/watch?v=abc-DEF_123&t=3s', 'https://youtu.be/abc-DEF_123?si=x', 'https://m.youtube.com/shorts/abc-DEF_123',
    'https://music.youtube.com/watch?v=abc-DEF_123', 'https://www.youtube.com/live/abc-DEF_123',
  ];
  expect(links.map((link) => videoIn(new URL(link)))).toEqual(links.map(() => 'abc-DEF_123'));
  const others = ['https://www.youtube.com/@somebody', 'https://notyoutube.com/watch?v=abc-DEF_123', 'https://youtube.com.example.com/watch?v=abc-DEF_123'];
  expect(others.map((link) => videoIn(new URL(link)))).toEqual([null, null, null]);
});

it('reads the show and episode out of an address', () => {
  expect(episodeIn(new URL('https://stream.example/watch/sousou-no-frieren-episode-12'))).toEqual({ show: 'sousou no frieren', episode: 12 });
  expect(episodeIn(new URL('https://stream.example/shows/frieren/ep-3'))).toBeNull();
  expect(episodeIn(new URL('https://stream.example/about'))).toBeNull();
});

it('names a video, and a show in both languages', async () => {
  expect(await aboutLink('https://youtu.be/abc-DEF_123', services())).toBe('日本語の会話');
  expect(await aboutLink('https://stream.example/watch/sousou-no-frieren-episode-1', services())).toBe("葬送のフリーレン (Frieren: Beyond Journey's End) Ep 1");
});

it('gives nothing rather than a guess', async () => {
  const near = { title: { romaji: 'Majo no Tabitabi', english: 'Wandering Witch', native: '魔女の旅々' }, synonyms: [] };
  const link = 'https://stream.example/watch/sousou-no-frieren-episode-1';
  expect(await aboutLink(link, services([near]))).toBeNull();
  expect(await aboutLink(link, services([frieren], 429))).toBeNull();
  expect(await aboutLink(link, async () => { throw new TypeError('down'); })).toBeNull();
  expect(await aboutLink('not a link', services())).toBeNull();
  expect(await aboutLink(`${link}?x=${'a'.repeat(2000)}`, services())).toBeNull();
});

it('never opens the address it was given', async () => {
  asked.length = 0;
  for (const link of ['http://127.0.0.1/watch/x-episode-1', 'http://169.254.169.254/latest', 'https://stream.example/a-episode-2', 'file:///etc/passwd', 'https://youtu.be/abc-DEF_123']) {
    await aboutLink(link, services());
  }
  expect([...new Set(asked)].sort()).toEqual(['graphql.anilist.co', 'www.youtube.com']);
});
