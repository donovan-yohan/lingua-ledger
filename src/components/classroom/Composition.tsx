import { useId, useState } from 'react';
import { faceName, partsFor, shows, type Lesson, type PartsBlock } from '../../../shared/lesson.ts';
import { Tile } from '../controls';
import { FaceView } from './Actions';
import { Picture } from './illustrations';

type Props = { lesson: Lesson } & Omit<PartsBlock, 'type'>;

export const Composition = ({ lesson, card, mode }: Props) => {
  const { whole, kind, meaning, parts, readings } = partsFor(lesson, card, mode);
  const [active, select] = useState<number | null>(null);
  const id = useId();
  const place = (index: number) => ({ 'data-piece': index, 'data-active': index === active || undefined });
  const description = (index: number) => {
    const { card, mode, form } = parts[index];
    const spelling = form && (!shows(mode, 'text') || form !== card.text) && `${id}-form-${index}`;
    const sound = readings && (!shows(mode, 'reading') || readings[index] !== card.reading) && `${id}-sound-${index}`;
    return [spelling, sound].filter(Boolean).join(' ') || undefined;
  };
  return (
    <div className="composition" dir="auto" lang={lesson.locale} data-selected={active !== null || undefined}>
      <div className="combined">
        {shows(mode, 'picture') && <Picture picture={whole.picture!} assets={lesson.assets} />}
        <div className="whole" id={id}>
          {kind === 'text' ? (
            <b className={`joined${Array.from(whole.text!).length > 4 ? ' phrase' : ''}`}>
              {parts.map((part, i) => <span key={i} id={`${id}-form-${i}`} {...place(i)}>{part.form}</span>)}
            </b>
          ) : (
            <svg viewBox="-5 -5 110 110" aria-hidden="true" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
              {parts.map((part, i) => <g key={i} {...place(i)}>
                {part.strokes!.map((n) => <polyline key={n} points={whole.strokes![n - 1].join(' ')} />)}
              </g>)}
            </svg>
          )}
          <div className="whole-caption">
            {kind === 'strokes' && <b>{whole.text}</b>}
            {shows(mode, 'reading') && <span className="phonetic" dir="auto">
              {readings?.map((run, i) => <span key={i} id={`${id}-sound-${i}`} {...place(i)}>{run}</span>) ?? whole.reading}
            </span>}
            {meaning && <span dir="auto">{meaning}</span>}
          </div>
        </div>
      </div>
      <div className={`pieces count-${parts.length}`} role="group" aria-label={whole.text}>
        {parts.map((part, i) => (
          <Tile key={i} className="piece" dir="auto" {...place(i)} aria-controls={id} aria-pressed={active === i}
            aria-describedby={description(i)}
            aria-label={[faceName(part.mode, part.card), part.label, `${i + 1}/${parts.length}`].filter(Boolean).join(' · ')}
            onClick={() => select(active === i ? null : i)}>
            <FaceView mode={part.mode} card={part.card} lesson={lesson} />
            {part.label && <span className="piece-label" dir="auto">{part.label}</span>}
          </Tile>
        ))}
      </div>
    </div>
  );
};
