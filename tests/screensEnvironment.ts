import { builtinEnvironments } from 'vitest/runtime';

/** A browser-like page that can also run the real server, SQLite included. */
export default { ...builtinEnvironments.jsdom, name: 'screens', viteEnvironment: 'ssr' };
