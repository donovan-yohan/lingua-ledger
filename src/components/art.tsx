import type { ReactElement } from 'react';
import type { Activity } from '../../shared/docket.ts';

/** Solid shapes, no outlines, to match the illustrations. */
const ICONS = {
  offline: <><path d="M2 7q2-2 4-2.5L8.5 7Q6 7.6 4 9a1.45 1.45 0 0 1-2-2m8-3a15 15 0 0 1 12 3 1.45 1.45 0 1 1-2 2q-3-2.4-7-2.1zm-4.2 7q2-1.6 5-1.8l3 3Q10.6 11.4 8 13a1.5 1.5 0 0 1-2.2-2M16 9.8q2.5.7 2.8 2.4l-.4.5Z" /><circle cx="12" cy="17" r="2.3" /><rect x="10.7" y="0" width="2.6" height="24" rx="1.3" transform="rotate(-45 12 12)" /></>,
  reading: <path fillRule="evenodd" d="M6 3h12q4 0 4 4v8q0 4-4 4h-6l-5 3q-1 0-1-1v-2q-4 0-4-4V7q0-4 4-4M5 11a1.6 1.6 0 1 0 3.2 0 1.6 1.6 0 1 0-3.2 0m5.4 0a1.6 1.6 0 1 0 3.2 0 1.6 1.6 0 1 0-3.2 0m5.4 0a1.6 1.6 0 1 0 3.2 0 1.6 1.6 0 1 0-3.2 0" />,
  school: <path fillRule="evenodd" d="M10 2.7q2-1.5 4 0l8 6.1q2.2 2-1 3v6.7Q21 21 18.5 21H14v-5a2 2 0 0 0-4 0v5H5.5Q3 21 3 18.5v-6.7q-3.2-1-1-3zM12 6a2.5 2.5 0 1 0 0 5 2.5 2.5 0 1 0 0-5" />,
  sound: <><path d="M2 9q0-1 2-1h2l5-4q2-1.6 2 1v14q0 2.6-2 1l-5-4H4q-2 0-2-1z" /><path d="M15 9q-1-2 1.5-2Q21 12 16.5 17q-2.5 0-1.5-2 2-3 0-6M18.5 5q-1.1-2.5 1.6-2 7 9 0 18-2.7.5-1.6-2 5-7 0-14" /></>,
  turtle: <><path d="M2 14C3 4 15 3 17 14zM1 15h15q1 0 1-2v-1a3.4 3.4 0 1 1 3.4 3.4q-2 0-2 1.6H15l1 2q-1 2-3 1l-2-3H7l-2 3q-3 1-3-1l1-2H2q-3-1-1-2" /></>,
  mic: <path d="M8 5a4 4 0 1 1 8 0v6a4 4 0 1 1-8 0zM4 11a1.4 1.4 0 0 1 2.8 0 5.2 5.2 0 0 0 10.4 0 1.4 1.4 0 0 1 2.8 0q0 6-6.5 8v2a1.5 1.5 0 0 1-3 0v-2Q4 17 4 11" />,
  stop: <rect x="4" y="4" width="16" height="16" rx="4" />,
  bulb: <path d="M4 9a8 8 0 1 1 16 0q0 3-3 6l-1 2H8l-1-2q-3-3-3-6m4 10h8q0 4-4 4t-4-4" />,
  folder: <path d="M2 7q0-3 3-3h4l3 3h7q3 0 3 3v1H7q-2 0-3 2l-2 5zm2 13 2.6-7H23l-2.4 6q-.4 1-2 1z" />,
  dots: <><circle cx="5" cy="12" r="2.4" /><circle cx="12" cy="12" r="2.4" /><circle cx="19" cy="12" r="2.4" /></>,
  skip: <><path d="M4 5q0-3 3-1l9 6q2 2 0 4l-9 6q-3 2-3-1z" /><rect x="18" y="4" width="3" height="16" rx="1.5" /></>,
  pause: <><rect x="5" y="4" width="5" height="16" rx="2.5" /><rect x="14" y="4" width="5" height="16" rx="2.5" /></>,
  play: <path d="M7 5.2c0-1.9 2-3 3.6-2l9 5.9c1.5 1 1.5 3.1 0 4.1l-9 5.9c-1.6 1-3.6-.1-3.6-2z" transform="translate(-1 1)" />,
  plus: <><rect x="10" y="4" width="4" height="16" rx="2" /><rect x="4" y="10" width="16" height="4" rx="2" /></>,
  close: <g transform="rotate(45 12 12)"><rect x="10" y="3" width="4" height="18" rx="2" /><rect x="3" y="10" width="18" height="4" rx="2" /></g>,
  check: <path d="M4.6 11.2a2 2 0 0 1 2.8 0l2.6 2.6 6.6-7a2 2 0 0 1 2.9 2.7l-8 8.5a2 2 0 0 1-2.9 0l-4-4a2 2 0 0 1 0-2.8z" />,
  retry: <path d="M4 3q0-1.4 1.2-.4L7.6 5a9 9 0 1 1-4 10.5 1.8 1.8 0 0 1 3.4-1.2A5.4 5.4 0 1 0 10.3 8l2 2q1 1.1-.6 1.1H5.4Q4 11.1 4 9.7Z" />,
  back: <path d="M11.4 4.6a2 2 0 0 1 0 2.8L8.8 10H19a2 2 0 0 1 0 4H8.8l2.6 2.6a2 2 0 0 1-2.8 2.8l-6-6a2 2 0 0 1 0-2.8l6-6a2 2 0 0 1 2.8 0z" />,
  open: <path transform="rotate(135 12 12)" d="M11.4 4.6a2 2 0 0 1 0 2.8L8.8 10H19a2 2 0 0 1 0 4H8.8l2.6 2.6a2 2 0 0 1-2.8 2.8l-6-6a2 2 0 0 1 0-2.8l6-6a2 2 0 0 1 2.8 0z" />,
  prev: <path d="M15.4 4.6a2 2 0 0 1 0 2.8L10.8 12l4.6 4.6a2 2 0 0 1-2.8 2.8l-6-6a2 2 0 0 1 0-2.8l6-6a2 2 0 0 1 2.8 0z" />,
  next: <path d="M8.6 4.6a2 2 0 0 0 0 2.8l4.6 4.6-4.6 4.6a2 2 0 0 0 2.8 2.8l6-6a2 2 0 0 0 0-2.8l-6-6a2 2 0 0 0-2.8 0z" />,
  edit: <path d="M15.6 3.8a2.8 2.8 0 0 1 4 0l.6.6a2.8 2.8 0 0 1 0 4l-1.5 1.5-4.6-4.6zM12.7 6.7l4.6 4.6-7.5 7.5a3 3 0 0 1-1.5.8l-3.3.7a1.1 1.1 0 0 1-1.3-1.3l.7-3.3a3 3 0 0 1 .8-1.5z" />,
  trash: <path d="M9 3h6a1.5 1.5 0 0 1 1.5 1.5V5H19a1.5 1.5 0 0 1 0 3H5a1.5 1.5 0 0 1 0-3h2.5v-.5A1.5 1.5 0 0 1 9 3zM6 9.5h12l-.8 9a2.8 2.8 0 0 1-2.8 2.5H9.6a2.8 2.8 0 0 1-2.8-2.5z" />,
  focus: <><circle cx="12" cy="12" r="4.5" /><path d="M12 1.5a1.5 1.5 0 0 1 1.5 1.5v1.5h-3V3A1.5 1.5 0 0 1 12 1.5zM12 22.5a1.5 1.5 0 0 1-1.5-1.5v-1.5h3V21a1.5 1.5 0 0 1-1.5 1.5zM1.5 12A1.5 1.5 0 0 1 3 10.5h1.5v3H3A1.5 1.5 0 0 1 1.5 12zM22.5 12a1.5 1.5 0 0 1-1.5 1.5h-1.5v-3H21a1.5 1.5 0 0 1 1.5 1.5z" /></>,
  mini: <path fillRule="evenodd" d="M5.5 4h13A3.5 3.5 0 0 1 22 7.5v9a3.5 3.5 0 0 1-3.5 3.5h-13A3.5 3.5 0 0 1 2 16.5v-9A3.5 3.5 0 0 1 5.5 4zm7.5 8a1.5 1.5 0 0 0-1.5 1.5v2A1.5 1.5 0 0 0 13 17h4.5a1.5 1.5 0 0 0 1.5-1.5v-2a1.5 1.5 0 0 0-1.5-1.5z" />,
  today: <path d="M2.5 6.5A2 2 0 0 1 4 4.6c2.7-.6 5.2-.1 7.2 1.3v13.6c-2-1.2-4.3-1.5-6.6-1a1.7 1.7 0 0 1-2.1-1.7zM21.5 6.5A2 2 0 0 0 20 4.6c-2.7-.6-5.2-.1-7.2 1.3v13.6c2-1.2 4.3-1.5 6.6-1a1.7 1.7 0 0 0 2.1-1.7z" />,
  week: <><rect x="3" y="11" width="4.5" height="9" rx="2.2" /><rect x="9.8" y="4" width="4.5" height="16" rx="2.2" /><rect x="16.5" y="8" width="4.5" height="12" rx="2.2" /></>,
  flag: <path d="M6 2.5A1.5 1.5 0 0 1 7.5 4v.4c3.6-1.6 6.4 1.4 10.9.2a1.3 1.3 0 0 1 1.6 1.3v7.6a1.6 1.6 0 0 1-1.2 1.5c-4.6 1.2-7.6-1.5-11.3-.1V20a1.5 1.5 0 0 1-3 0V4A1.5 1.5 0 0 1 6 2.5z" />,
  pin: <path d="M8.5 2.5h7a1.5 1.5 0 0 1 .6 2.9l-.6.3v4.5l2.7 2.5a1.7 1.7 0 0 1-1.2 2.9h-3.5V20a1.5 1.5 0 0 1-3 0v-4.4H7a1.7 1.7 0 0 1-1.2-2.9l2.7-2.5V5.7l-.6-.3a1.5 1.5 0 0 1 .6-2.9z" />,
  gear: <><rect x="2.5" y="5.5" width="19" height="3" rx="1.5" /><rect x="2.5" y="15.5" width="19" height="3" rx="1.5" /><circle cx="15.5" cy="7" r="3.8" /><circle cx="8.5" cy="17" r="3.8" /></>,
};
export type IconName = keyof typeof ICONS;

export const Icon = ({ name }: { name: IconName }) => (
  <svg className="icon" viewBox="0 0 24 24" aria-hidden="true" fill="currentColor">{ICONS[name]}</svg>
);

/* Flat color with one shadow and one highlight, lit from the upper left. */
/** The app's own mark, drawn on a 480 grid. The icons in public/ and app/icons/ are the same shapes. */
const STUDY = (
  <g transform="translate(-4.1 -5.1) scale(0.13)">
    <path fill="#cf7f30" d="M85 233Q70 236 68 252L57 352Q55 380 82 378Q140 366 184 370Q204 372 210 382Q220 391 240 391T269 382Q276 372 296 370Q340 366 396 378Q424 380 421 352L408 252Q405 236 390 233Z" />
    <path fill="#f2cd86" d="M239 253Q196 192 128 202Q99 206 95 234L78 334Q76 359 98 355Q196 330 230 365H248Q284 330 380 355Q402 359 400 334L383 234Q379 208 350 204Q283 195 239 253Z" />
    <path fill="#fff0c4" d="M239 253Q196 192 128 202Q99 206 95 234L80 326Q92 309 130 308Q200 308 239 355Q280 306 350 308Q386 310 398 328L383 234Q379 208 350 204Q283 195 239 253Z" />
    <path fill="#f2cd86" d="M237 250h4v104h-4z" />
    <path fill="#fffaea" d="M109 238Q113 214 145 211Q168 210 165 221Q160 232 136 234Q124 236 119 245Q110 253 109 238ZM316 217Q313 208 334 211Q356 214 354 222Q350 230 332 226Q318 223 316 217Z" />
    <path fill="#6f9648" d="M239 253Q230 246 231 216Q231 197 214 194Q176 190 157 160L200 150Q236 160 244 200Q262 150 300 140L341 130Q330 190 270 195Q250 198 249 222Q249 245 239 253Z" />
    <path fill="#b9d67d" d="M244 199Q238 104 180 103Q148 104 138 116Q138 146 157 162Q184 152 208 158Q236 168 244 199ZM244 197Q256 118 330 118Q344 120 342 130Q337 146 332 151Q318 142 296 149Q262 160 244 197Z" />
    <path fill="#dcebb4" d="M150 120Q155 111 172 112Q190 113 189 120Q186 127 170 126Q152 126 150 120ZM273 143Q283 128 303 128Q311 131 303 138Q290 146 280 148Q271 149 273 143Z" />
  </g>
);
const SPOTS: Partial<Record<Activity, ReactElement>> = {
  listening: (
    <>
      <path fill="#f2b665" d="M7 30V25a20 20 0 0 1 40 0v5h-7v-5a13 13 0 0 0-26 0v5z" />
      <path fill="#d08d3f" d="M27 5a20 20 0 0 1 20 20v5h-7v-5A13 13 0 0 0 27 12z" />
      <rect x="4" y="25" width="15" height="22" rx="7" fill="#ef875d" />
      <path fill="#c65f3c" d="M12 47q5-2 5-11t-4-11a7 7 0 0 1 6 7v8a7 7 0 0 1-7 7z" />
      <rect x="7" y="29" width="4" height="9" rx="2" fill="#ffc4a0" />
      <rect x="35" y="25" width="15" height="22" rx="7" fill="#ef875d" />
      <path fill="#c65f3c" d="M43 47q5-2 5-11t-4-11a7 7 0 0 1 6 7v8a7 7 0 0 1-7 7z" />
      <rect x="38" y="29" width="4" height="9" rx="2" fill="#ffc4a0" />
    </>
  ),
  watching: (
    <>
      <path fill="#a8643a" d="M13 41h8l-3 8h-5zM41 41h-8l3 8h5z" />
      <path fill="#d08d3f" d="M26 14 17 4a2 2 0 0 1 3-2l8 9 7-9a2 2 0 0 1 3 2l-8 10z" />
      <rect x="4" y="11" width="46" height="33" rx="10" fill="#f5b36e" />
      <path fill="#d08740" d="M50 21v13a10 10 0 0 1-10 10H14a10 10 0 0 1-9-6q30 6 45-17z" />
      <rect x="10" y="17" width="34" height="21" rx="6" fill="#4d7f7c" />
      <path fill="#6da39a" d="M16 17h20L20 38h-4a6 6 0 0 1-6-6v-9a6 6 0 0 1 6-6z" />
      <path fill="#fff3cf" d="M23 23.5q0-2 1.8-1l7 4q1.7 1 0 2l-7 4q-1.8 1-1.8-1z" />
    </>
  ),
  reading: (
    <>
      <path fill="#3f7659" d="M27 13q-11-6-24-2v33q13-4 24 3 11-7 24-3V11q-13-4-24 2z" />
      <path fill="#5f9a78" d="M27 13q-11-6-24-2v33q13-4 24 3z" />
      <path fill="#fff3cf" d="M27 12Q18 5 7 8v31q11-2 20 5z" />
      <path fill="#f0d191" d="M27 12q9-7 20-4v31q-11-2-20 5z" />
      <path fill="#dcb878" d="M27 12q3-2.5 6-3.5v32q-3 1-6 3.5z" />
      <path fill="#e2c288" d="M12 16q5-.5 9 1.5v3q-4-2-9-1.5zM12 23q5-.5 9 1.5v3q-4-2-9-1.5zM12 30q5-.5 9 1.5v3q-4-2-9-1.5z" />
      <path fill="#d86a4c" d="M38 7.5q3-.3 6 0V24l-3-3-3 3z" />
    </>
  ),
  playing: (
    <>
      <path fill="#4f9088" d="M17 13h20a14 14 0 0 1 14 12l2 13a6.6 6.6 0 0 1-11.5 5.5L35 37H19l-6.5 6.5A6.6 6.6 0 0 1 1 38l2-13a14 14 0 0 1 14-12z" />
      <path fill="#7dbbac" d="M17 13h20a14 14 0 0 1 13 9q-3 12-17 12H17q-9 1-12 9a6.6 6.6 0 0 1-4-5l2-13a14 14 0 0 1 14-12z" />
      <path fill="#fff3cf" d="M14.5 18h4a1 1 0 0 1 1 1v3h3a1 1 0 0 1 1 1v3.5a1 1 0 0 1-1 1h-3v3a1 1 0 0 1-1 1h-4a1 1 0 0 1-1-1v-3h-3a1 1 0 0 1-1-1V23a1 1 0 0 1 1-1h3v-3a1 1 0 0 1 1-1z" />
      <circle cx="35" cy="28" r="4" fill="#ef875d" />
      <circle cx="43" cy="22" r="4" fill="#ffd166" />
    </>
  ),
  writing: (
    <>
      <rect x="6" y="6" width="33" height="43" rx="7" fill="#f29a80" />
      <path fill="#cf6c55" d="M39 14v28a7 7 0 0 1-7 7H13a7 7 0 0 1-6-4q27 2 32-31z" />
      <path fill="#cf6c55" d="M13 6h2v43h-2a7 7 0 0 1-7-7V13a7 7 0 0 1 7-7z" />
      <rect x="19" y="13" width="15" height="9" rx="3" fill="#fff3cf" />
      <path fill="#ffd166" d="M22 36 41 9l8 6-19 26z" />
      <path fill="#dc9d33" d="M26 38.7 45 12l4 3-19 26z" />
      <path fill="#f08a8a" d="M41 9l2-3q1.6-2 3.7-.6l3.6 2.6q2 1.6.7 3.6L49 15z" />
      <path fill="#f7dcae" d="M22 36l8 5-9.5 5.5z" />
      <path fill="#5a3a2e" d="M21 42.5l3 1.9-3.5 2.1z" />
    </>
  ),
  speaking: (
    <>
      <path fill="#dc9d33" d="M51 33q0 9-9 10l1 7-8-6q-13 0-14-10z" />
      <path fill="#ffcc77" d="M51 31q0 9-9 10l1 7-8-6q-14 0-14-11t15-11 15 11z" />
      <path fill="#7fa35c" d="M4 20Q4 4 23 4t19 16-19 15q-3 0-6-.6L8 41l1.5-9Q4 27.5 4 20z" />
      <path fill="#b5d38c" d="M4 20Q4 4 23 4q15 0 18 10-3 16-24 17-6 0-9-1-4-4-4-10z" />
      <circle cx="14" cy="19" r="3.2" fill="#fffbe6" /><circle cx="23" cy="19" r="3.2" fill="#fffbe6" /><circle cx="32" cy="19" r="3.2" fill="#fffbe6" />
    </>
  ),
};

/** The little sticker for an activity. Always decorative: the words carry the meaning. */
export const Spot = ({ activity }: { activity?: Activity }) => (
  <svg className="spot" viewBox="0 0 54 54" aria-hidden="true">
    <g transform="rotate(-6 27 27)">{(activity && SPOTS[activity]) ?? STUDY}</g>
  </svg>
);

const TREE = 'M0-112q5 3 20 36 1 6-6 6 8 10 13 22 2 8-7 8 9 10 14 20 2 8-8 8h-52q-10 0-8-8 5-10 14-20-9 0-7-8 5-12 13-22-7 0-6-6 15-33 20-36z';
const TREE_SHADE = 'M0-112q5 3 20 36 1 6-6 6 8 10 13 22 2 8-7 8 9 10 14 20 2 8-8 8H6q12-8 2-28 10-6 0-30 6-8-8-42z';
const Trees = ({ at, fill, distant = false }: { at: [x: number, y: number, scale: number][]; fill: string; distant?: boolean }) =>
  at.map(([x, y, scale]) => (
    <g key={`${x}-${y}`} transform={`translate(${x} ${y}) scale(${scale})`}>
      {!distant && <path fill="#5b382a" d="M-4-14h8V4h-8z" />}
      <path fill={fill} d={TREE} />
      {!distant && <path fill="#1c0f16" opacity=".2" d={TREE_SHADE} />}
    </g>
  ));

const DISTANT = Array.from({ length: 37 }, (_, i): [number, number, number] => [i * 21 - 130, 155, ((i * 17) % 9) / 23 + 0.25]);
const STARS = Array.from({ length: 34 }, (_, i) => ({ x: ((i * 137) % 750) - 125, y: 24 + ((i * 37) % 30) })).filter(
  ({ x }) => Math.abs(x - 156) > 50 && Math.abs(x - 360) > 18,
);
const LEAVES = Array.from({ length: 45 }, (_, i) => ({
  x: i % 3 ? ((i * 37) % 190) - 130 : 632 - ((i * 67) % 150),
  y: 194 + ((i * 29) % 15),
  berry: i % 4 === 0,
  turn: i % 2 ? 32 : -32,
}));

/** A cottage by a lake, in flat bands of color. The theme sets day or night. */
export const Scene = ({ night }: { night: boolean }) => (
  <svg className="scene" viewBox="-135 14 770 200" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <path fill="var(--sky)" d="M-135 0h770v230h-770z" />
    <ellipse cx="250" cy="150" rx="450" ry="92" fill="var(--sky-low)" />
    <ellipse cx="250" cy="150" rx="330" ry="62" fill="var(--haze)" />
    <g fill="#ffe9a3">
      <circle cx="156" cy="58" r="42" opacity=".16" />
      <circle cx="156" cy="58" r="33" opacity=".24" />
      <circle cx="156" cy="58" r="24" fill="#fff0b6" />
      {night && <path fill="#f3d484" d="M166 36a24 24 0 1 1-30 35 25 25 0 0 0 30-35z" />}
    </g>
    {night ? (
      STARS.map(({ x, y }, i) => (
        <path
          key={i} className={i % 3 ? undefined : 'spark'} fill="#ffe9a3" d="M0-6Q0 0 5 0Q0 0 0 6Q0 0-5 0Q0 0 0-6"
          transform={`translate(${x} ${y}) scale(${i % 4 ? 0.36 : 0.9})`}
        />
      ))
    ) : (
      <g fill="#fffaf0">
        <path d="M-70 74a11 11 0 0 1 2-21 17 17 0 0 1 32-5 14 14 0 0 1 22 9 9 9 0 0 1 0 17z" />
        <path fill="#e8efe2" d="M-70 74a11 11 0 0 1-9-9q34 6 72-6a9 9 0 0 1-7 15z" />
        <path d="M452 60a9 9 0 0 1 2-17 14 14 0 0 1 26-4 11 11 0 0 1 18 7 7 7 0 0 1 0 14z" />
        <path fill="#e8efe2" d="M452 60a9 9 0 0 1-7-7q28 4 58-5a7 7 0 0 1-5 12z" />
      </g>
    )}
    <path fill="var(--far)" d="M-135 108Q-80 72 0 98 45 62 137 112 211 72 285 107 410 56 500 103 570 72 635 100V174H-135z" />
    <path fill="var(--hill)" d="M-135 104Q-60 82 0 94 85 90 198 136 274 92 377 122L500 88Q570 78 635 104V180H-135z" />
    <Trees at={DISTANT} fill="var(--hill)" distant />
    <path fill="var(--water)" d="M-135 150h770v80h-770z" />
    <g stroke="#ffe595" strokeLinecap="round" opacity=".76" strokeWidth="3">
<path d="M133 156h42m-36 7h42m-24 7h10m-36 6h24m15 5h20m-38 6h17m-69-18h18m-27 11h19"/></g>
    <path fill="var(--grass)" d="M208 159Q254 137 380 142L500 126Q570 118 635 128V230H303q-46-19 24-27 26-8-22-14l-69-5q-45-6 9-14z" />
    <path fill="#1c0f16" opacity=".14" d="M303 230q-46-19 24-27 26-8-22-14l-69-5q-30-4-14-9 8 5 40 6l60 5q46 8 12 20-50 10-5 24z" />
    <Trees at={[[240, 158, 0.55], [264, 158, 0.75], [404, 160, 0.9]]} fill="var(--pine-light)" />
    <path fill="#8a3c27" d="M346 90V60a3 3 0 0 1 3-3h10a3 3 0 0 1 3 3v36z" />
    <path fill="#b25638" d="M346 90V60a3 3 0 0 1 3-3h4v36z" />
    <path fill="var(--wall)" d="M277 157v-49l38-42 39 41v52z" />
    <path fill="var(--wall-shade)" d="M354 159v-52l32 4v44z" />
    <path fill="var(--wall-shade)" d="M277 108l38-42 39 41v9l-39-41-38 42z" />
    <path fill="var(--roof)" d="M308 58l45 7q20 36 44 49l-45 4z" />
    <path fill="var(--roof-light)" d="M261 115q25-23 47-57 4-3 7 2l37 55v3l-7 1-31-42-37 40-12 2z" />
    <path fill="#663924" d="M301 158v-25a11 11 0 0 1 22 0v25z" />
    <path fill="#8a5232" d="M301 158v-25a11 11 0 0 1 11-11v36z" />
    <circle cx="318" cy="143" r="1.8" fill="#ffcf70" />
    <g fill="var(--window)">
      <rect x="281" y="124" width="15" height="19" rx="4" /><rect x="329" y="124" width="16" height="19" rx="4" /><rect x="363" y="124" width="15" height="19" rx="4" />
      <circle cx="313" cy="100" r="8" />
    </g>
    <g fill="var(--window-shade)">
      <path d="M296 128v11a4 4 0 0 1-4 4h-10zM345 128v11a4 4 0 0 1-4 4h-10zM378 128v11a4 4 0 0 1-4 4h-9z" /><path d="M321 100a8 8 0 0 1-13 6z" />
    </g>
    <g fill="#ffeac1" opacity=".55">
      <circle cx="357" cy="49" r="5" />
      <circle cx="364" cy="39" r="7" />
      <circle cx="358" cy="27" r="8" />
    </g>
    <path fill="#df9346" d="M301 158q74 14 44 25t-9 47h75q-70-26-43-43t-45-29z" />
    <Trees at={[[24, 190, 0.8], [-22, 184, 1.05], [446, 164, 0.8], [532, 176, 1]]} fill="var(--pine-light)" />
    <Trees at={[[-62, 194, 1.35], [-108, 206, 1.55], [486, 176, 1.15], [640, 212, 1.9], [580, 200, 1.4]]} fill="var(--pine)" />
    <path fill="var(--pine)" d="M-135 176q110-6 180 18t170 40h-350zM400 230q90-44 235-42v42z" />
    {LEAVES.map(({ x, y, berry, turn }, i) => (
      <ellipse
        key={i} cx={x} cy={y} rx={berry ? 3 : 7} ry="3" transform={`rotate(${turn} ${x} ${y})`}
        fill={berry ? '#ffbb58' : 'var(--leaf)'}
      />
    ))}
    {night && (
      <g fill="#ffe071" className="spark">
        <circle cx="214" cy="134" r="2" />
        <circle cx="76" cy="150" r="2" />
        <circle cx="425" cy="150" r="3" />
        <circle cx="440" cy="172" r="2" />
      </g>
    )}
  </svg>
);
