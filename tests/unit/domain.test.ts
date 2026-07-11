import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  buildHeatmap,
  calculateStreak,
  getDashboardAnalytics,
  getGoalProgress,
  getLanguageTotals,
  getTotalMinutes,
  toLocalDateKey,
} from '../../src/lib/analytics';
import { createSeedState, seedState } from '../../src/lib/seed';
import {
  exportState,
  importState,
  loadState,
  resetState,
  saveState,
  StorageValidationError,
  validateAppState,
} from '../../src/lib/storage';
import type { ActivityLog, AppState } from '../../src/lib/types';
import {
  fetchYouTubeMetadata,
  parseYouTubeUrl,
  YouTubeUrlError,
} from '../../src/lib/youtube';

const VIDEO_ID = 'dQw4w9WgXcQ';

const testLog = (
  id: string,
  occurredAt: string,
  durationMinutes = 20,
): ActivityLog => ({
  id,
  profileId: 'profile-test',
  action: 'Focused session',
  category: 'listening',
  durationMinutes,
  languageAllocations: [{ languageId: 'lang-es', minutes: durationMinutes }],
  occurredAt,
  source: 'manual',
  tags: [],
  visibility: 'private',
});

describe('seed domain', () => {
  it('ships a valid, independent three-language state', () => {
    expect(() => validateAppState(seedState)).not.toThrow();
    expect(seedState.languages.map((language) => language.code)).toEqual([
      'es',
      'ja',
      'fr',
    ]);
    expect(seedState.media.filter((item) => item.type === 'youtube')).toHaveLength(3);
    expect(seedState.media.some((item) => item.languageIds.length > 1)).toBe(true);
    expect(seedState.collections.some((item) => item.languageIds.length === 3)).toBe(
      true,
    );

    const copy = createSeedState();
    copy.languages[0].name = 'Changed';
    expect(seedState.languages[0].name).toBe('Spanish');
  });

  it('never allocates more language credit than wall-clock time', () => {
    for (const log of seedState.activityLogs) {
      const allocated = log.languageAllocations.reduce(
        (sum, allocation) => sum + allocation.minutes,
        0,
      );
      expect(allocated).toBeLessThanOrEqual(log.durationMinutes);
    }

    const bilingual = seedState.activityLogs.find(
      (log) => log.id === 'log-0710-multi-listening',
    );
    expect(bilingual?.durationMinutes).toBe(20);
    expect(bilingual?.languageAllocations).toEqual([
      { languageId: 'lang-es', minutes: 10 },
      { languageId: 'lang-fr', minutes: 10 },
    ]);
  });
});

describe('YouTube linking', () => {
  it.each([
    `https://www.youtube.com/watch?v=${VIDEO_ID}&t=42s`,
    `https://youtu.be/${VIDEO_ID}?si=share-token`,
    `https://www.youtube.com/shorts/${VIDEO_ID}`,
    `https://www.youtube-nocookie.com/embed/${VIDEO_ID}`,
    `https://m.youtube.com/live/${VIDEO_ID}`,
    `music.youtube.com/watch?v=${VIDEO_ID}`,
    VIDEO_ID,
  ])('parses %s into a canonical video identity', (input) => {
    expect(parseYouTubeUrl(input)).toEqual({
      videoId: VIDEO_ID,
      canonicalUrl: `https://www.youtube.com/watch?v=${VIDEO_ID}`,
      embedUrl: `https://www.youtube.com/embed/${VIDEO_ID}`,
      thumbnailUrl: `https://i.ytimg.com/vi/${VIDEO_ID}/hqdefault.jpg`,
    });
  });

  it('rejects lookalike hosts and non-video links', () => {
    expect(
      parseYouTubeUrl(
        `https://www.youtube.com.evil.example/watch?v=${VIDEO_ID}`,
      ),
    ).toBeNull();
    expect(parseYouTubeUrl('https://youtube.com/channel/example')).toBeNull();
    expect(parseYouTubeUrl('not a url')).toBeNull();
  });

  it('loads YouTube oEmbed metadata without an API key', async () => {
    const fetcher = vi.fn(async (input: RequestInfo | URL) => {
      void input;
      return new Response(
        JSON.stringify({
          title: 'A useful lesson',
          author_name: 'Clear Spanish',
          author_url: 'https://www.youtube.com/@clearspanish',
          thumbnail_url: 'https://cdn.example/lesson.jpg',
          thumbnail_width: 480,
          thumbnail_height: 360,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });

    const result = await fetchYouTubeMetadata(
      `https://youtu.be/${VIDEO_ID}`,
      fetcher,
    );

    expect(result).toMatchObject({
      videoId: VIDEO_ID,
      title: 'A useful lesson',
      authorName: 'Clear Spanish',
      thumbnailUrl: 'https://cdn.example/lesson.jpg',
      source: 'youtube-oembed',
    });
    expect(String(fetcher.mock.calls[0][0])).toContain('youtube.com/oembed');
  });

  it('tries noembed and then returns deterministic fallback metadata', async () => {
    const noembedFetcher = vi
      .fn()
      .mockResolvedValueOnce(new Response('unavailable', { status: 503 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ title: 'Metadata from noembed', author_name: 'Kana Lab' }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      );
    const noembed = await fetchYouTubeMetadata(VIDEO_ID, noembedFetcher);
    expect(noembed.source).toBe('noembed');
    expect(noembed.title).toBe('Metadata from noembed');

    const offlineFetcher = vi.fn(async () => {
      throw new TypeError('offline');
    });
    const fallback = await fetchYouTubeMetadata(VIDEO_ID, offlineFetcher);
    expect(fallback).toMatchObject({
      source: 'fallback',
      title: `YouTube video ${VIDEO_ID}`,
      thumbnailUrl: `https://i.ytimg.com/vi/${VIDEO_ID}/hqdefault.jpg`,
    });
  });

  it('throws a typed error for an invalid link', async () => {
    await expect(fetchYouTubeMetadata('https://example.com/video')).rejects.toBeInstanceOf(
      YouTubeUrlError,
    );
  });
});

describe('analytics', () => {
  it('splits bilingual credit without double-counting wall time', () => {
    const log: ActivityLog = {
      ...testLog('bilingual', '2026-07-10T08:00:00.000Z'),
      languageAllocations: [
        { languageId: 'lang-es', minutes: 10 },
        { languageId: 'lang-fr', minutes: 10 },
      ],
    };

    expect(getTotalMinutes([log])).toBe(20);
    expect(getTotalMinutes([log], { languageIds: ['lang-es'] })).toBe(10);
    const totals = getLanguageTotals([log]);
    expect(totals).toEqual([
      { key: 'lang-es', minutes: 10, percentage: 50, sessions: 1 },
      { key: 'lang-fr', minutes: 10, percentage: 50, sessions: 1 },
    ]);
    expect(totals.reduce((sum, item) => sum + item.minutes, 0)).toBe(20);
  });

  it('defensively caps an over-allocated editor draft', () => {
    const draft: ActivityLog = {
      ...testLog('draft', '2026-07-10T08:00:00.000Z'),
      languageAllocations: [
        { languageId: 'lang-es', minutes: 20 },
        { languageId: 'lang-fr', minutes: 20 },
      ],
    };
    const totals = getLanguageTotals([draft]);
    expect(totals.reduce((sum, item) => sum + item.minutes, 0)).toBe(20);
  });

  it('calculates current/longest streaks and a zero-filled heatmap', () => {
    const logs = [
      testLog('one', '2026-07-06T08:00:00.000Z'),
      testLog('two', '2026-07-07T08:00:00.000Z'),
      testLog('three', '2026-07-09T08:00:00.000Z'),
      testLog('four', '2026-07-10T08:00:00.000Z'),
    ];
    expect(calculateStreak(logs, { asOf: '2026-07-10' })).toEqual({
      current: 2,
      longest: 2,
      lastActiveDate: '2026-07-10',
    });

    const heatmap = buildHeatmap(logs, { days: 5, endDate: '2026-07-10' });
    expect(heatmap.map((day) => day.date)).toEqual([
      '2026-07-06',
      '2026-07-07',
      '2026-07-08',
      '2026-07-09',
      '2026-07-10',
    ]);
    expect(heatmap[2]).toMatchObject({ minutes: 0, sessions: 0, level: 0 });
  });

  it('uses profile timezones for date keys', () => {
    expect(toLocalDateKey('2026-07-10T01:00:00.000Z', 'America/Toronto')).toBe(
      '2026-07-09',
    );
  });

  it('builds a profile dashboard and computes automatic goal progress', () => {
    const dashboard = getDashboardAnalytics(seedState, {
      asOf: '2026-07-10',
      endDate: '2026-07-10',
      days: 10,
      timeZone: 'UTC',
    });
    expect(dashboard.streak.current).toBe(10);
    expect(dashboard.languageTotals.reduce((sum, item) => sum + item.minutes, 0)).toBe(
      dashboard.totalMinutes,
    );
    expect(dashboard.sessions).toBe(
      seedState.activityLogs.filter((log) => log.profileId === 'profile-maya').length,
    );

    const speakingGoal = seedState.goals.find(
      (goal) => goal.id === 'goal-spanish-speaking',
    );
    expect(speakingGoal).toBeDefined();
    expect(getGoalProgress(speakingGoal!, seedState)).toMatchObject({
      current: 78,
      target: 90,
      percentage: 86.7,
      completed: false,
    });
  });
});

describe('local persistence', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('loads seed data, saves edits, and resets cleanly', () => {
    expect(loadState(window.localStorage).currentProfileId).toBe('profile-maya');

    const edited = createSeedState();
    edited.profiles[0].displayName = 'Maya Updated';
    saveState(edited, window.localStorage);
    expect(loadState(window.localStorage).profiles[0].displayName).toBe('Maya Updated');

    const reset = resetState(window.localStorage);
    expect(reset.profiles[0].displayName).toBe('Maya Chen');
    expect(loadState(window.localStorage).profiles[0].displayName).toBe('Maya Chen');
  });

  it('round-trips portable JSON exports', () => {
    const edited = createSeedState();
    edited.preferences.theme = 'dark';
    const serialized = exportState(edited);
    const imported = importState(serialized, window.localStorage);

    expect(imported.preferences.theme).toBe('dark');
    expect(loadState(window.localStorage).preferences.theme).toBe('dark');
    expect(JSON.parse(serialized) as AppState).toMatchObject({ schemaVersion: 1 });
  });

  it('rejects invalid finalized allocations and unsupported schemas', () => {
    const overAllocated = createSeedState();
    overAllocated.activityLogs[0].languageAllocations.push({
      languageId: 'lang-fr',
      minutes: 1,
    });
    expect(() => validateAppState(overAllocated)).toThrow(StorageValidationError);

    const emptyAllocation = createSeedState();
    emptyAllocation.activityLogs[0].languageAllocations = [];
    expect(() => validateAppState(emptyAllocation)).toThrow(/at least one language/);

    const zeroDuration = createSeedState();
    zeroDuration.activityLogs[0].durationMinutes = 0;
    expect(() => validateAppState(zeroDuration)).toThrow(/positive finite number/);

    const wrongSchema = JSON.parse(JSON.stringify(createSeedState())) as Record<
      string,
      unknown
    >;
    wrongSchema.schemaVersion = 99;
    expect(() => importState(wrongSchema, window.localStorage)).toThrow(
      /schemaVersion must be 1/,
    );
  });

  it('rejects a profile time zone that would crash analytics before persisting it', () => {
    const invalid = createSeedState();
    invalid.profiles[0].timezone = 'Not/A_Real_Zone';

    expect(() => importState(invalid, window.localStorage)).toThrow(
      /valid IANA time zone/,
    );
    expect(window.localStorage.getItem('lingua-ledger:app-state:v1')).toBeNull();
  });

  it('falls back to a fresh seed when local JSON is corrupt', () => {
    window.localStorage.setItem('lingua-ledger:app-state:v1', '{not-json');
    expect(loadState(window.localStorage).languages).toHaveLength(3);
  });
});
