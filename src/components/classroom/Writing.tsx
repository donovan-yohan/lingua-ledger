import { useRef, useState, type CSSProperties, type PointerEvent } from 'react';
import type { Strokes } from '../../../shared/lesson.ts';
import { Button, IconButton } from '../controls';

const point = (event: PointerEvent<SVGSVGElement>): [number, number] => {
  const { left, top, width, height } = event.currentTarget.getBoundingClientRect();
  const scaled = (n: number) => Math.min(100, Math.max(0, n * 100));
  return [scaled((event.clientX - left) / width), scaled((event.clientY - top) / height)];
};

export const Grid = ({ model, ink = [], draw, replay = 0 }: {
  model?: Strokes; ink?: Strokes; draw?: (strokes: Strokes) => void; replay?: number;
}) => {
  const active = useRef<{ id: number; line: Strokes[number] } | null>(null);
  const [line, setLine] = useState<Strokes[number]>([]);
  const cancel = () => { active.current = null; setLine([]); };
  return (
    <svg viewBox="0 0 100 100" className="writing-grid" role="img" aria-label={model ? 'Stroke model' : 'Writing grid'}
      onPointerDown={(event) => {
        if (!draw || active.current || event.button !== 0 || ink.length >= 48) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        active.current = { id: event.pointerId, line: [point(event)] };
        setLine(active.current.line);
      }}
      onPointerMove={(event) => {
        const stroke = active.current;
        if (stroke?.id !== event.pointerId || stroke.line.length >= 1200) return;
        stroke.line = [...stroke.line, point(event)];
        setLine(stroke.line);
      }}
      onPointerUp={(event) => {
        if (active.current?.id !== event.pointerId) return;
        draw?.([...ink, [...active.current.line, point(event)]]);
        cancel();
      }}
      onLostPointerCapture={(event) => { if (active.current?.id === event.pointerId) cancel(); }}
      onPointerCancel={(event) => { if (active.current?.id === event.pointerId) cancel(); }}>
      <path d="M0 50h100M50 0v100" stroke="var(--edge)" strokeDasharray="3 3" strokeWidth=".7" />
      <g strokeLinecap="round" strokeLinejoin="round" fill="none" strokeWidth="6">
        {model?.map((stroke, i) => (
          <g key={`${replay}-${i}`}>
            <polyline points={stroke.join(' ')} stroke="var(--edge)" opacity=".5" />
            <polyline points={stroke.join(' ')} className="stroke-model" pathLength="1" stroke="var(--out)"
              style={{ '--order': i } as CSSProperties} />
          </g>
        ))}
        {[...ink, line].map((stroke, i) => stroke.length > 0 && <polyline key={i} points={stroke.join(' ')} stroke="var(--ink)" />)}
      </g>
    </svg>
  );
};

export const Writing = ({ model, ink, draw, disabled }: {
  model?: Strokes; ink: Strokes; draw: (value: Strokes) => void; disabled: boolean;
}) => {
  const [replay, setReplay] = useState(0);
  return (
    <div className="writing">
      <Grid model={model} ink={ink} draw={disabled ? undefined : draw} replay={replay} />
      <div className="line">
        {model && <IconButton name="Replay strokes" icon="play" onClick={() => setReplay((n) => n + 1)} />}
        <Button icon="back" disabled={!ink.length || disabled} onClick={() => draw(ink.slice(0, -1))}>Undo</Button>
        <IconButton name="Clear" icon="trash" disabled={!ink.length || disabled} onClick={() => draw([])} />
      </div>
    </div>
  );
};
