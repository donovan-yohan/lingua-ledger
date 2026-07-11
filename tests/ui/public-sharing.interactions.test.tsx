import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  PublicCollectionProjection,
  PublicProfileProjection,
} from '../../src/lib/publicSharing';

const publicFetchMocks = vi.hoisted(() => ({
  collection: vi.fn(),
  profile: vi.fn(),
}));

vi.mock('../../src/lib/supabase', () => ({
  isSupabaseConfigured: true,
  supabase: null,
}));

vi.mock('../../src/lib/publicSharing', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/lib/publicSharing')>();
  return {
    ...actual,
    fetchPublicCollectionProjection: publicFetchMocks.collection,
    fetchPublicProfileProjection: publicFetchMocks.profile,
  };
});

import App from '../../src/App';
import { AuthProvider } from '../../src/lib/auth';

const language = {
  code: 'pt-br',
  name: 'Brazilian Portuguese',
  nativeName: 'Português brasileiro',
  flag: '🇧🇷',
  color: '#159a78',
  level: 'B1' as const,
};

const media = {
  title: 'Hosted pronunciation workshop',
  description: 'A published resource served from the hosted public projection.',
  type: 'youtube' as const,
  creator: 'Clara Voz',
  coverUrl: 'https://example.com/workshop.jpg',
  sourceUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
  languageCodes: ['pt-br'],
  genres: ['education'],
  tags: ['pronunciation'],
  difficulty: 3,
  enjoyment: 5,
  totalUnits: 18,
  unitLabel: 'minutes',
  youtubeVideoId: 'dQw4w9WgXcQ',
};

const hostedCollection = {
  schemaVersion: 1,
  slug: 'hosted-pronunciation-path',
  name: 'Hosted Pronunciation Path',
  description: 'A server-published route with no local aggregate fallback.',
  ordered: true,
  tags: ['speaking'],
  visibility: 'public',
  owner: {
    username: 'hosted-polyglot',
    displayName: 'Hosted Polyglot',
    avatarUrl: 'https://example.com/avatar.jpg',
    isPro: true,
  },
  languages: [language],
  entries: [{ note: 'Start here and shadow every line.', media }],
} satisfies PublicCollectionProjection;

const hostedProfile = {
  schemaVersion: 1,
  visibility: 'public',
  username: 'hosted-polyglot',
  displayName: 'Hosted Polyglot',
  avatarUrl: 'https://example.com/avatar.jpg',
  bannerUrl: 'https://example.com/banner.jpg',
  bio: 'Learning in public, one language at a time.',
  isPro: true,
  joinedAt: '2026-01-15T12:00:00.000Z',
  languages: [language],
  stats: {
    totalMinutes: 725,
    sessionCount: 31,
    activeDays: 18,
    followerCount: 42,
    followingCount: 17,
    languageMinutes: [{ code: 'pt-br', minutes: 725, sessions: 31 }],
  },
  recentActivity: [
    {
      action: 'Shadowed an interview',
      category: 'speaking',
      durationMinutes: 25,
      occurredAt: '2026-07-09T18:00:00.000Z',
      languageAllocations: [{ languageCode: 'pt-br', minutes: 25 }],
      media,
    },
  ],
  journals: [
    {
      title: 'The vowel finally clicked',
      body: 'A short public reflection.',
      mood: 'energized',
      languageCodes: ['pt-br'],
      images: [],
      createdAt: '2026-07-08T18:00:00.000Z',
    },
  ],
  goals: [
    {
      title: 'Speak every weekday',
      description: 'Build a sustainable speaking rhythm.',
      metric: 'sessions',
      target: 5,
      cadence: 'weekly',
      status: 'active',
      startsAt: '2026-07-01T00:00:00.000Z',
      endsAt: '2026-07-31T23:59:59.000Z',
      languageCodes: ['pt-br'],
    },
  ],
  reviews: [
    {
      mediaTitle: media.title,
      languageCode: 'pt-br',
      enjoyment: 5,
      difficulty: 3,
      body: 'Clear and easy to repeat aloud.',
      likeCount: 9,
      createdAt: '2026-07-07T18:00:00.000Z',
    },
  ],
  collections: [
    {
      slug: hostedCollection.slug,
      name: hostedCollection.name,
      description: hostedCollection.description,
      ordered: true,
      tags: ['speaking'],
      languageCodes: ['pt-br'],
      entryCount: 1,
    },
  ],
  updates: [
    {
      type: 'activity',
      message: 'Shared a new pronunciation milestone.',
      createdAt: '2026-07-09T18:00:00.000Z',
      languageCodes: ['pt-br'],
      likeCount: 12,
      commentCount: 3,
    },
  ],
} satisfies PublicProfileProjection;

const renderPublicRoute = (path: string) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <AuthProvider>
        <App />
      </AuthProvider>
    </MemoryRouter>,
  );

beforeEach(() => {
  window.localStorage.clear();
  publicFetchMocks.collection.mockReset();
  publicFetchMocks.profile.mockReset();
});

afterEach(() => {
  cleanup();
});

describe('hosted anonymous public sharing', () => {
  it('renders a hosted collection projection directly', async () => {
    publicFetchMocks.collection.mockResolvedValue({
      status: 'found',
      data: hostedCollection,
    });

    renderPublicRoute(`/c/${hostedCollection.slug}`);

    expect(
      await screen.findByRole('heading', { name: hostedCollection.name }),
    ).toBeVisible();
    expect(screen.getByRole('link', { name: /Hosted Polyglot/ })).toBeVisible();
    expect(screen.getByText(media.title)).toBeVisible();
    expect(screen.getByRole('link', { name: /Open source/ })).toHaveAttribute(
      'href',
      media.sourceUrl,
    );
    expect(screen.queryByText('Maya Chen')).not.toBeInTheDocument();
  });

  it('renders every public profile section from the hosted projection', async () => {
    publicFetchMocks.profile.mockResolvedValue({
      status: 'found',
      data: hostedProfile,
    });

    renderPublicRoute(`/profile/${hostedProfile.username}`);

    expect(
      await screen.findByRole('heading', { name: hostedProfile.displayName }),
    ).toBeVisible();
    expect(screen.getAllByText('12h 5m')).toHaveLength(2);
    expect(screen.getByText('Shadowed an interview')).toBeVisible();
    expect(screen.getByText('The vowel finally clicked')).toBeVisible();
    expect(screen.getByText('Speak every weekday')).toBeVisible();
    expect(screen.getByText('Shared a new pronunciation milestone.')).toBeVisible();
    expect(screen.queryByText('Maya Chen')).not.toBeInTheDocument();
  });

  it('never exposes seeded viewer data for configured not-found routes', async () => {
    publicFetchMocks.collection.mockResolvedValue({ status: 'not-found' });
    publicFetchMocks.profile.mockResolvedValue({ status: 'not-found' });

    const collectionRender = renderPublicRoute('/c/maya-polyglot-weekend');
    expect(
      await screen.findByRole('heading', { name: 'Collection not found' }),
    ).toBeVisible();
    expect(screen.queryByText('Maya Chen')).not.toBeInTheDocument();
    expect(screen.queryByText('A Polyglot Weekend')).not.toBeInTheDocument();
    collectionRender.unmount();

    renderPublicRoute('/profile/maya-languages');
    expect(
      await screen.findByRole('heading', { name: 'Profile not found' }),
    ).toBeVisible();
    expect(screen.queryByText('Maya Chen')).not.toBeInTheDocument();
    expect(window.localStorage.getItem('lingua-ledger:demo-session')).toBeNull();
  });

  it('shows explicit loading and request-error states without local fallback', async () => {
    publicFetchMocks.collection.mockRejectedValue(
      new Error('Hosted projection temporarily unavailable.'),
    );

    renderPublicRoute('/c/hosted-outage');

    expect(
      screen.getByRole('heading', { name: 'Loading public collection' }),
    ).toBeVisible();
    expect(
      await screen.findByRole('heading', { name: 'Could not load this collection' }),
    ).toBeVisible();
    expect(screen.getByText('Hosted projection temporarily unavailable.')).toBeVisible();
    expect(screen.queryByText('Maya Chen')).not.toBeInTheDocument();
  });
});
