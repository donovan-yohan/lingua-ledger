import type { Asset, Card } from '../../../shared/lesson.ts';
import { useEffect, useState } from 'react';
import { fileBlob } from '../../lib/sound';
import { Spot } from '../art';

/** A little reading nook overlooking the same lake as Practice. */
export const Nook = ({ night }: { night: boolean }) => (
  <svg className="nook" viewBox="0 0 760 210" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <path fill={night ? '#713e31' : '#e8aa68'} d="M0 0h760v210H0z" />
    <rect x="116" y="-24" width="528" height="211" rx="24" fill="#864027" />
    <path fill="var(--sky)" d="M134 0h492v157H134z" />
    <path fill="var(--sky-low)" d="M134 50q93 13 185 2t170 0 137-11v116H134z" />
    <path fill="var(--haze)" d="M134 85q75-19 240-12t252-9v93H134z" />
    {night ? (
      <>
        <path fill="#ffe29a" d="M474 12a23 23 0 1 0 30 30 26 26 0 0 1-30-30" />
        {Array.from({ length: 36 }, (_, n) => <circle key={n} cx={142 + (n * 91) % 479} cy={6 + (n * 37) % 64} r={n % 4 ? 1.2 : 2} fill="#ffd897" />)}
      </>
    ) : (
      <>
        <circle cx="482" cy="39" r="24" fill="#fff1b8" />
        <path fill="#fef2d2" d="M202 38q-6-9 13-10 9-28 34-8 15-9 23 8 25 0 16 10zM524 56q-5-7 14-9 6-19 27-6 14-6 18 6 17 0 18 9z" />
      </>
    )}
    <path fill="var(--far)" d="M134 94q62-60 158-14t118 0q32-31 89 0t127-14v80H134z" />
    <path fill="var(--hill)" d="M134 97q47-26 170-2t213-3 109-9v67H134z" />
    <path fill="var(--water)" d="M134 110h492v55H134z" />
    <g fill="var(--pine)">
      {Array.from({ length: 23 }, (_, i) => (
        <path key={i} transform={`translate(${146 + i * 21} 113) scale(${0.5 + (i * 7) % 9 / 15})`}
          d="M-15 0q-5-1 5-13-6-1 4-13-5 0 6-16 11 16 6 16 10 12 4 13 10 12 5 13z" />
      ))}
    </g>
    <path fill="#ffde8d" opacity=".7" d="M456 116h53l-25 4zm12 10h31l-15 3zM238 118h47l-22 3zm-38 13h37l-17 3z" />
    <path fill="#a85e34" d="M198 0h13v161h-13zm350 0h13v161h-13zM125 144h510v19H125z" />
    <path fill="#ca8147" d="M135 143h490v6H135z" />
    {[false, true].map((right) => (
      <g key={String(right)} transform={right ? 'translate(760 0) scale(-1 1)' : undefined}>
        <path fill="#522d26" d="M0 0h97v134H0z" />
        {['#b85a40', '#e3ac65', '#55816e', '#aa6242', '#e29e57'].map((color, i) => (
          <g key={color} transform={`translate(${i * 19 - 5} ${i % 2 ? -10 : -27})`}>
            <rect width="17" height="76" rx="3" fill={color} />
            <rect y="61" width="17" height="4" fill="#ffe6a1" opacity=".5" />
          </g>
        ))}
        <path fill="#9a502e" d="M0 66h100v13H0z" />
        <path fill="#cc7e45" d="M0 66h104v5H0z" />
        <path fill={night ? '#a35238' : '#d86c4b'} d="M95 0h89q-3 46-39 82 20 37 25 68H91z" />
        <path fill="#ffe196" d="M98 78q37 5 53-3l2 9q-17 8-55 3z" />
      </g>
    ))}
    <path fill="#a96239" d="M0 154h760v56H0z" />
    <path fill="#cf8547" d="M0 154h760v13H0zM0 175h760v4H0z" />
    <path fill="#623626" opacity=".45" d="M0 193h760v5H0z" />
    <g transform="translate(187 159)">
      <path fill="#457451" d="M0-28Q-57-36-52-71q47 0 52 43M1-42q-20-36 6-63 28 30-6 63M4-27q6-43 50-46 6 39-50 46" />
      <path fill="#91af54" d="M-1-28q-35-20-26-47 31 14 26 47M0-27q-1-55 33-62 3 42-33 62" />
      <path fill="#d35633" d="M-30-37H30L25-2Q24 7 13 7h-26Q-24 7-25-2z" />
      <rect x="-34" y="-42" width="68" height="12" rx="5" fill="#ff9460" />
    </g>
    <g transform="translate(560 132)">
      <rect x="-45" y="18" width="126" height="23" rx="6" fill="#784330" />
      <rect x="-45" y="15" width="126" height="21" rx="6" fill="#497569" />
      <rect x="-34" y="19" width="113" height="12" rx="3" fill="#f4d295" />
      <rect x="-61" y="-7" width="129" height="22" rx="6" fill="#b74931" />
      <rect x="-51" y="-3" width="117" height="13" rx="3" fill="#ffdfaa" />
      <g transform="translate(-30 -69) scale(.65)"><Fruit kind="apple" /></g>
    </g>
    <ellipse cx="380" cy="174" rx="142" ry="18" fill="#8b4c2e" />
    <g transform="translate(380 96)">
      <path fill="#883e25" d="M-58 55Q-77 7-66-22q-22-53-5-51l43 19q28-6 56 0l43-19q17-2-5 51 11 29-8 77z" />
      <ellipse cy="19" rx="74" ry="73" fill="#c76a37" />
      <path fill="#f8bd6b" d="M-52 76Q-56 18 0 10q56 8 52 66Z" />
      <path fill="#8e472c" d="M-64 1q-36 26-15 64 35-5 37-42zM64 1q36 26 15 64-35-5-37-42z" />
      <path fill="#ffc785" d="M-63-36q16-18 63 0 47-18 63 0l6 17H-69z" />
      {[-1, 1].map((side) => (
        <g key={side} transform={`translate(${side * 31} -4)`}>
          <circle r="35" fill="#ffe6b2" />
          <circle cy="1" r="18" fill="#552d24" />
          <circle cx="-5" cy="-6" r="6" fill="#fff5d3" />
          <ellipse cx={side * 15} cy="19" rx="9" ry="4" fill="#ed9466" />
        </g>
      ))}
      <path fill="#ec8127" d="M-10 9Q0 3 10 9L2 21q-2 3-4 0z" />
      <path fill="#57864e" d="M0-45q-35-3-37-25 30-4 37 25M0-45q-2-28 29-32-1 27-29 32" />
      <path fill="#8bb867" d="M-1-46q-15-24-36-24 29-6 36 24M1-47q2-27 28-30-18 14-28 30" />
      <path fill="#325e53" d="M0 59q-27-34-102-28l16 58q50-1 86 10 36-11 86-10l16-58Q27 25 0 59" />
      <path fill="#71a583" d="M0 55q-34-25-96-19l14 46q45-4 82 11 37-15 82-11l14-46q-62-6-96 19" />
      <path fill="#ffe7ac" d="M0 51q-26-31-89-27l11 41q57-3 78 21 21-24 78-21l11-41Q26 20 0 51" />
      <path fill="#fff4cd" d="M0 50q-23-29-78-34l6 40q41 0 72 26 31-26 72-26l6-40Q23 21 0 50" />
      <path fill="#d4a669" d="M-2 49h4v35h-4z" />
      <path fill="#dc7a32" d="M-84 49q-28-4-20-22 10-10 22 1 23 17 8 24zM84 49q28-4 20-22-10-10-22 1-23 17-8 24z" />
    </g>
  </svg>
);

type Picture = NonNullable<Card['picture']>;
const Fruit = ({ kind }: { kind: Extract<Picture, { art: string }>['art'] }) => {
  const shape = {
    apple: 'M50 26C7 5-5 54 25 88Q33 98 50 93q17 5 25-5C105 54 93 5 50 26',
    pear: 'M30 40q6-22 20-22t20 22C74 52 88 57 88 72c0 33-76 33-76 0 0-15 14-20 18-32',
    orange: 'M50 19a38 38 0 1 1 0 76 38 38 0 1 1 0-76',
    star: 'M43 10q7-13 14 0l10 20 23 4q13 2 4 12L77 63l4 23q2 12-10 6L50 81 29 92q-12 6-10-6l4-23L6 46q-9-10 4-12l23-4z',
  }[kind];
  const [color, shadow] = { apple: ['#f16748', '#bf4033'], pear: ['#c4d85a', '#88a044'], orange: ['#ffad3d', '#ea7629'], star: ['#ffda62', '#ffa329'] }[kind];
  return (
    <>
      {kind !== 'star' && <>
        <path fill="#95502f" d="M47 30Q50 19 41 9q-4-6 4-7 12 11 9 26z" />
        <path fill="#71a948" d="M51 21Q53 0 79 5q-3 19-28 16" />
      </>}
      <path d={shape} fill={shadow} />
      <path transform="translate(0 1) scale(.94 .90)" d={shape} fill={color} />
      <ellipse cx={kind === 'pear' ? 36 : 29} cy={kind === 'pear' ? 39 : 37} rx="5" ry="9" transform="rotate(40 29 37)" fill="#fff2c9" opacity=".78" />
      <g fill="#623224"><ellipse cx="38" cy="56" rx="3" ry="4" /><ellipse cx="62" cy="56" rx="3" ry="4" /><path d="M45 60q5 3 10 0-5 11-10 0" /></g>
    </>
  );
};

const Illustration = ({ asset, alt }: { asset: Asset; alt: string }) => {
  const [src, setSrc] = useState<string>();
  useEffect(() => {
    const url = URL.createObjectURL(fileBlob(asset));
    setSrc(url);
    return () => URL.revokeObjectURL(url);
  }, [asset]);
  return <img className="flash-art" alt={alt} src={src} />;
};
export const Picture = ({ picture, assets, grouped = false }: { picture: Picture; assets: Asset[]; grouped?: boolean }) => {
  if ('asset' in picture) return <Illustration asset={assets.find((asset) => asset.id === picture.asset)!} alt={picture.alt} />;
  if ('sticker' in picture) return <span className="flash-art" role="img" aria-label={picture.alt}><Spot activity={picture.sticker} /></span>;
  const { art, count } = picture;
  // Keep objects the same size across the choices. Only their number changes.
  if (grouped && count <= 3) {
    const positions = count === 1 ? [[50, 43]] : count === 2 ? [[0, 43], [100, 43]] : [[50, 0], [0, 88], [100, 88]];
    return (
      <svg className="flash-art" role="img" aria-label={picture.alt} viewBox="0 0 200 188">
        {positions.map(([x, y], i) => <g key={i} transform={`translate(${x} ${y}) rotate(${i % 2 ? 6 : -6} 50 50)`}><Fruit kind={art} /></g>)}
      </svg>
    );
  }
  const cols = Math.min(3, count);
  const rows = Math.ceil(count / cols);
  return (
    <svg className="flash-art" role="img" aria-label={picture.alt} viewBox={`0 0 ${cols * 100} ${rows * 100}`}>
      {Array.from({ length: count }, (_, i) => (
        <g key={i} transform={`translate(${i % cols * 100} ${Math.floor(i / cols) * 100}) rotate(${i % 2 ? 6 : -6} 50 50)`}>
          <Fruit kind={art} />
        </g>
      ))}
    </svg>
  );
};
