import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { RELEASES } from '../../src/lib/changelog.ts';

const parts = (version: string): number[] => {
  const match = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.exec(version);
  if (!match) throw new Error(`${version} is not major.minor.patch`);
  return match.slice(1).map(Number);
};
/** The next version is one step of one part, with the smaller parts back at zero. */
const follows = (next: string, last: string): boolean => {
  const [major, minor, patch] = parts(last);
  return [`${major + 1}.0.0`, `${major}.${minor + 1}.0`, `${major}.${minor}.${patch + 1}`].includes(next);
};
const cargo = (file: string): string | undefined =>
  /name = "lingua-ledger"\nversion = "([^"]+)"/.exec(readFileSync(file, 'utf8'))?.[1];

it('numbers every release in order, and gives each a day and something to say', () => {
  RELEASES.forEach((release, index) => {
    const older = RELEASES[index + 1];
    parts(release.version);
    expect(new Date(release.date).toISOString().slice(0, 10)).toBe(release.date);
    expect(release.added.length + release.fixed.length).toBeGreaterThan(0);
    if (!older) return;
    expect(follows(release.version, older.version), `${older.version} to ${release.version}`).toBe(true);
    expect(release.date >= older.date).toBe(true);
    // Something new is at least a minor version. Fixes alone are a patch.
    expect(parts(release.version)[2] === 0, `${release.version} is numbered for what it holds`).toBe(release.added.length > 0);
  });
});

it('uses the newest version everywhere', () => {
  const { version } = RELEASES[0];
  const lock = JSON.parse(readFileSync('package-lock.json', 'utf8'));
  expect({
    package: JSON.parse(readFileSync('package.json', 'utf8')).version, lock: [lock.version, lock.packages[''].version],
    app: cargo('app/Cargo.toml'), appLock: cargo('app/Cargo.lock'),
  }).toEqual({ package: version, lock: [version, version], app: version, appLock: version });
});
