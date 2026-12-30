import { Button as Press, type ButtonProps as PressProps } from '@ui-sdk/react/button';
import { Progress, ProgressIndicator } from '@ui-sdk/react/progress';
import { useLayoutEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import type { Entry } from '../../shared/docket.ts';
import { entrySeconds } from '../../shared/docket.ts';
import { activityName, clock, entryName, languageNames, tagNames } from '../lib/format';
import { usePractice } from '../lib/practice';
import { Icon, Spot, type IconName } from './art';

type ButtonProps = Omit<PressProps, 'className' | 'children'> & {
  children?: ReactNode;
  className?: string;
  icon?: IconName;
  look?: 'plain' | 'primary' | 'soft' | 'outline';
};
export const Button = ({ icon, look = 'plain', children, className = '', ...rest }: ButtonProps) => (
  <Press type="button" className={`button ${look} ${children ? '' : 'round'} ${className}`} {...rest}>
    {icon && <Icon name={icon} />}
    {children}
  </Press>
);

export const Tile = ({ className = '', ...rest }: Omit<PressProps, 'className'> & { className?: string }) => (
  <Press type="button" className={`tool ${className}`} {...rest} />
);

/** The words beside a goal say the same thing. Name the bar when it stands alone. */
export const Bar = ({ from, to, label }: { from?: number; to: number; label?: string }) => (
  <Progress render={<span />} className="track" aria-label={label} aria-hidden={label ? undefined : true} value={to * 100}>
    <ProgressIndicator render={<span />} className={from === undefined ? 'fill' : 'fill grows'}
      style={{ '--from': from ?? to, '--to': to } as CSSProperties} />
  </Progress>
);
/** An icon on its own always carries its name for screen readers and as a tooltip. */
export const IconButton = ({ name, ...rest }: Omit<ButtonProps, 'children' | 'title'> & { name: string; icon: IconName }) => (
  <Button aria-label={name} title={name} {...rest} />
);

export const Dialog = ({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) => {
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);
  return (
    <dialog
      ref={dialog} className="shade" aria-label={title}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <div className="sheet dialog">
        <header className="spread">
          <h2>{title}</h2>
          <IconButton icon="close" name="Close" onClick={onClose} />
        </header>
        {children}
      </div>
    </dialog>
  );
};

export const EntryLabel = ({ entry }: { entry: Entry }) => {
  const { settings } = usePractice();
  return (
    <>
      <Spot activity={entry.activity} />
      <div className="label">
        {entry.link ? (
          <a className="name" lang={entry.languages[0].id} href={entry.link} target="_blank" rel="noreferrer">{entryName(entry)}</a>
        ) : (
          <b className="name" lang={entry.languages[0].id}>{entryName(entry)}</b>
        )}
        <small>{[languageNames(entry, settings), entry.title && activityName(entry.activity), tagNames(entry, settings)].filter(Boolean).join(' · ')}</small>
      </div>
    </>
  );
};

export const Clock = ({ entry }: { entry: Entry }) => {
  const { now, running } = usePractice();
  const text = clock(entrySeconds(entry, now));
  return (
    <time className={running?.id === entry.id ? 'clock live' : 'clock'}>
      <span className="spoken">{text}</span>
      {/* The font's digits differ in width. Fixed slots keep the clock from wobbling. */}
      {[...text].map((character, index) => (
        <span key={text.length - index} className={character === ':' ? 'colon' : undefined} aria-hidden="true">{character}</span>
      ))}
    </time>
  );
};

export const Transport = ({ entry, big = false }: { entry: Entry; big?: boolean }) => {
  const { running, pause, resume } = usePractice();
  const live = running?.id === entry.id;
  const verb = live ? 'Pause' : 'Resume';
  return (
    <Button
      icon={live ? 'pause' : 'play'} look={live || big ? 'primary' : 'soft'} className="transport"
      aria-label={`${verb} ${entryName(entry)}`} onClick={() => (live ? pause() : resume(entry))}
    >
      <span>{verb}</span>
    </Button>
  );
};
