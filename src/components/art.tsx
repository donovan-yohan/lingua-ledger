import type { ReactElement } from 'react';
import type { Activity } from '../../shared/docket.ts';

const ICONS = {
  pause: 'M8 5v14M16 5v14',
  play: 'M7 4l12 8-12 8Z',
  plus: 'M12 5v14M5 12h14',
  back: 'M10 5l-7 7 7 7M4 12h17',
  close: 'M6 6l12 12M6 18L18 6',
  focus: 'M4 9V5h5m6 0h5v4M4 15v4h5m6 0h5v-4M10 12a2 2 0 1 0 4 0 2 2 0 1 0-4 0',
  mini: 'M8 19H5q-2 0-2-2V6q0-2 2-2h14q2 0 2 2v3M11 12h10v8H11z',
  week: 'M4 19V9m5 10V4m6 15v-6m5 6V7',
  today: 'M3 6q4-3 9 0 5-3 9 0v14q-4-3-9 0-5-3-9 0ZM12 6v14',
  check: 'M4 12l6 6L21 6',
  edit: 'M5 14L16 3l5 5-11 11-7 2zM13 6l5 5',
  gear: 'M4 7h9m5 0h2M4 17h2m5 0h9M13 7a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0M6 17a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0',
  next: 'M9 5l7 7-7 7',
  prev: 'M15 5l-7 7 7 7',
  trash: 'M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13',
};
export type IconName = keyof typeof ICONS;

export const Icon = ({ name }: { name: IconName }) => (
  <svg
    className="icon" viewBox="0 0 24 24" aria-hidden="true" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round"
    fill={name === 'play' ? 'currentColor' : 'none'} strokeWidth={name === 'pause' ? 4 : 2}
  >
    <path d={ICONS[name]} />
  </svg>
);

const STUDY = <><path fill="#ffcc77" d="M3 20q12-4 24 4 12-8 24-4v26q-13-4-24 3-11-7-24-3ZM27 24v24"/><path fill="#b4ce78" d="M27 24Q3 17 13 5q14 1 14 19Q27 5 44 3q3 14-17 21Z"/></>;
const SPOTS: Partial<Record<Activity, ReactElement>> = {
  listening: <><path fill="none" stroke="#f2b665" strokeWidth="7" d="M8 33V23C8 0 46 0 46 23v10"/><rect x="4" y="23" width="15" height="22" rx="6" fill="#ef875d"/><rect x="35" y="23" width="15" height="22" rx="6" fill="#ef875d"/><path stroke="#ffe5a3" d="M10 29v8m31-8v8"/></>,
  watching: <><rect x="4" y="10" width="46" height="33" rx="8" fill="#f5b36e"/><path fill="#fff1c1" d="M22 17l13 9-13 9Z"/></>,
  reading: <><path fill="#86b894" d="M3 13q12-6 24 1 12-7 24-1v32q-11-3-24 2-12-5-24-2Z"/><path fill="#fff0be" d="M7 9q11-5 20 3 9-8 20-3v30q-11-3-20 4-10-7-20-4ZM27 12v31"/><path stroke="#b6804f" d="M13 17l8 2m-8 5 7 2m13-7 8-2m-8 9 6-2"/></>,
  writing: <><rect x="7" y="6" width="32" height="42" rx="5" fill="#f6a188"/><path d="M14 7v40M5 15h5M5 25h5M5 35h5"/><path fill="#ffdc7a" d="M24 34L42 8l8 6-19 26-10 4Z"/><path d="M24 34l7 6M39 13l8 6"/></>,
  speaking: <><path fill="#b5cf8f" d="M5 23C5 1 49 1 49 23q0 19-23 17L13 48l1-11Q5 32 5 23Z"/><path d="M17 24v-3m10 9V15m10 9v-3"/></>,
};

/** The little sticker for an activity. Always decorative: the words carry the meaning. */
export const Spot = ({ activity }: { activity?: Activity }) => (
  <svg className="spot" viewBox="0 0 54 54" aria-hidden="true" stroke="#512e20" strokeWidth="2.7" strokeLinejoin="round" strokeLinecap="round">
    <g transform="rotate(-9 27 27)">{(activity && SPOTS[activity]) ?? STUDY}</g>
  </svg>
);

const Trees = ({ at, fill }: { at: [x: number, y: number, scale: number][]; fill: string }) =>
  at.map(([x, y, scale]) => (
    <path key={`${x}-${y}`} transform={`translate(${x} ${y}) scale(${scale})`} fill={fill} d="M-4 4v-23q-38 5-20-13l9-13q-19 4-7-11l13-18q-12 3-5-9L0-110l16 30q5 10-6 6l15 24q5 10-10 6l14 20q5 10-25 5V4Z" />
  ));

const DISTANT = Array.from({ length: 26 }, (_, i): [number, number, number] => [i * 21, 155, ((i * 17) % 9) / 23 + 0.25]);
const LEAVES = Array.from({ length: 45 }, (_, i) => ({
  x: i % 3 ? (i * 37) % 162 : 500 - ((i * 67) % 88),
  y: 199 + ((i * 29) % 35),
  berry: i % 4 === 0,
  turn: i % 2 ? 32 : -32,
}));

/** A cottage by a lake. Colors come from the day or night theme. */
export const Scene = ({ night }: { night: boolean }) => (
  <svg className="scene" viewBox="0 0 500 230" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <defs>
      <linearGradient id="sky" x2="0" y2="1">
        <stop stopColor="var(--sky)" />
        <stop offset=".71" stopColor="var(--haze)" />
      </linearGradient>
      <radialGradient id="glow">
        <stop stopColor="#ffda76" stopOpacity=".55" />
        <stop offset="1" stopColor="#ffbd58" stopOpacity="0" />
      </radialGradient>
    </defs>
    <path fill="url(#sky)" d="M0 0h500v230H0z" />
    <circle cx="156" cy="67" r="65" fill="url(#glow)" />
    <circle cx="156" cy="67" r="25" fill="#fff0b6" />
    {night ? (
      Array.from({ length: 27 }, (_, i) => (
        <path
          key={i} className={i % 3 ? undefined : 'spark'} fill="#ffe9a3" d="M0-6Q0 0 5 0Q0 0 0 6Q0 0-5 0Q0 0 0-6"
          transform={`translate(${(i * 137) % 500} ${9 + ((i * 37) % 85)}) scale(${i % 4 ? 0.32 : 1})`}
        />
      ))
    ) : (
      <path fill="#fff3ce" d="M40 65q0-12 19-11 13-28 31-6 23-2 25 17ZM350 52q3-12 18-11 13-26 35-4 20-2 26 15Z"/>
    )}
    <path fill="var(--far)" d="M0 98Q45 60 137 112Q211 66 285 107Q410 51 500 103V174H0Z"/><path fill="var(--hill)" d="M0 86Q85 82 198 136Q274 84 377 120L500 68V180H0Z"/>
    <Trees at={DISTANT} fill="var(--hill)" />
    <path fill="var(--water)" d="M0 150h500v80H0z"/><g stroke="#ffe595" strokeLinecap="round" opacity=".76" strokeWidth="3">
<path d="M133 156h42m-36 7h42m-24 7h10m-36 6h24m15 5h20m-38 6h17m-69-18h18m-27 11h19m85-20h24m4 26h32m-62 10h30"/></g>
    <path fill="var(--grass)" d="M208 159Q254 137 380 142L500 110V230H303q-46-19 24-27 26-8-22-14l-69-5q-45-6 9-14Z"/>
    <Trees at={[[238, 155, 0.68], [264, 155, 0.94], [401, 159, 1.15], [431, 160, 0.9], [488, 166, 1.6]]} fill="var(--pine)" />
    <g stroke="#542b20" strokeLinejoin="round" strokeWidth="3">
<path fill="var(--wall)" d="M277 157v-49l38-42 39 41v52Z"/><path fill="#ad5a34" d="M354 159v-52l32 4v44Z"/><path fill="#98412a" d="M346 87V57h16v33"/><path fill="var(--roof)" d="M261 115q25-23 47-57l45 7q20 36 44 49l-45 4-39-43-37 43Z"/><path d="M277 106l33-42 29 3" stroke="#f57c41" fill="none"/><path fill="#663924" d="M302 158v-26a10 10 0 0 1 20 0v26"/><path fill="var(--window)" d="M281 125h14v18h-14zM330 125h15v18h-15zM363 124h14v19h-14z"/><circle fill="var(--window)" cx="313" cy="104" r="9"/><path d="M313 96v16m-8-8h16m-17 55h20"/></g>
<path d="M354 50q-10-10 6-16t-2-23" stroke="#ffeac1" strokeWidth="7" strokeLinecap="round" fill="none" opacity=".43"/><path fill="#df9346" d="M307 160q68 12 44 23t-9 47h75q-70-26-43-43t-55-27Z"/><circle cx="331" cy="133" r="63" fill="url(#glow)"/>
    <Trees at={[[3, 186, 1.74], [50, 176, 1.23], [82, 170, 0.85], [456, 216, 1.48], [493, 222, 2.13]]} fill="var(--pine)" />
    <path fill="var(--pine)" d="M0 143q55-4 109 35t175 52H0ZM377 230q60-51 123-51v51Z"/>
    {LEAVES.map(({ x, y, berry, turn }, i) => (
      <ellipse
        key={i} cx={x} cy={y} rx={berry ? 3 : 7} ry="3" transform={`rotate(${turn} ${x} ${y})`}
        fill={berry ? '#ffbb58' : 'var(--leaf)'}
      />
    ))}
    {night && (
      <g fill="#ffe071" className="spark">
        <circle cx="214" cy="134" r="2" />
        <circle cx="96" cy="156" r="2" />
        <circle cx="409" cy="156" r="3" />
        <circle cx="427" cy="168" r="2" />
      </g>
    )}
  </svg>
);
