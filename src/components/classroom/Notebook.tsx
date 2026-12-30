import { useState } from 'react';
import { dueSteps, notebookCards, report } from '../../../shared/learning.ts';
import { api } from '../../lib/api';
import { copyOf, download, type Volume } from '../../lib/classroom';
import { Spot } from '../art';
import { Bar, Button, Dialog, IconButton } from '../controls';
import { Grid } from './Writing';
import { Picture } from './illustrations';
import { useStudyDay } from './useStudyDay';
import { fileBlob, useSound } from '../../lib/sound';

const labels = { observe: 'Seen', listen: 'Listening', recognize: 'Reading', write: 'Writing', speak: 'Speaking', type: 'Typing' };
const tabs = ['Progress', 'Words', 'Files'] as const;

export const Notebook = ({ owner, volume, close, resume, review }: {
  owner: string; volume: Volume; close: () => void; resume: () => void; review: (queue?: string[]) => void;
}) => {
  const [tab, setTab] = useState<typeof tabs[number]>('Progress');
  const [sharing, setSharing] = useState<'idle' | 'busy' | { revision: number; shared: boolean }>('idle');
  const [message, setMessage] = useState('');
  const [demo, setDemo] = useState('');
  const sound = useSound();
  const { lesson, progress, source } = volume;
  const { skills, completed, total } = report(lesson, progress);
  const today = useStudyDay();
  const due = dueSteps(lesson, progress.events, today);
  const cards = notebookCards(lesson, progress.events);
  const words = cards.filter((card) => card.text);
  const cardName = (id: string) => {
    const card = cards.find((one) => one.id === id);
    if (lesson.immersion && !card?.text) return card?.picture ? <Picture picture={card.picture} assets={lesson.assets} grouped /> : card?.reading ?? '•';
    return card?.text ?? card?.picture?.alt ?? id;
  };
  const reportPath = `/api/classroom/reports/${lesson.id}/${lesson.version}`;
  const share = async (action: 'prepare' | 'remove' | number) => {
    if (sharing === 'busy') return;
    setSharing('busy');
    setMessage('');
    try {
      if (action === 'prepare') {
        setSharing(await api<{ revision: number; shared: boolean }>(reportPath, 'GET', undefined, undefined, owner));
        return;
      }
      if (action === 'remove') await api(reportPath, 'DELETE', undefined, undefined, owner);
      else await api('/api/classroom/reports', 'POST', { revision: action, progress }, undefined, owner);
      setMessage(action === 'remove' ? 'Report removed.' : 'Report shared.');
    } catch (error) { setMessage((error as Error).message); }
    setSharing('idle');
  };
  const file = `${lesson.id}-v${lesson.version}`;
  return (
    <section className="notebook">
      <div className="spread wrap">
        <div className="line"><IconButton name="Back to classroom" icon="back" onClick={close} /><h1 lang={lesson.locale}>{lesson.title}</h1></div>
        {progress.current ? <Button look="primary" icon="play" onClick={resume}>{progress.events.length ? 'Continue' : 'Start'}</Button> : (
          <Button look="primary" icon="play" onClick={() => review(due.length ? due : undefined)}>{due.length ? `Review ${due.length}` : 'Again'}</Button>
        )}
      </div>
      <nav className="tabs" aria-label="Lesson notebook">
        {tabs.map((item) => item === 'Words' && !words.length ? null : (
          <button type="button" key={item} aria-pressed={tab === item} onClick={() => { sound.silence(); setTab(item); }}>{item}</button>
        ))}
      </nav>
      {tab === 'Progress' && (
        <div className="sheet records">
          <div className="line lesson-head"><Bar label="Completed" to={completed / total} /><b>{completed} / {total}</b></div>
          {skills.map((row) => (
            <div key={`${row.item}-${row.skill}`} className="line skill-row">
              <b className="sample" lang={lesson.locale}>{cardName(row.item)}</b>
              <div>
                <b>{labels[row.skill]}</b>
                <p className="sub">{[
                  row.practiced > 1 && `× ${row.practiced}`, row.independent && `${row.independent} unaided`,
                  row.helped && `${row.helped} with help`, row.retries && `${row.retries} on retry`, row.guided && `${row.guided} traced`,
                  row.hints && `${row.hints} ${row.hints === 1 ? 'hint' : 'hints'}`, row.wrong && `${row.wrong} missed`,
                  row.skipped && `${row.skipped} skipped`,
                ].filter(Boolean).join(' · ')}</p>
                {Object.keys(row.errors).length > 0 && <small>Picked {Object.entries(row.errors).map(([id, times], index) => (
                  <span key={id}>{index > 0 && ', '}{cardName(id)} × {times}</span>
                ))}</small>}
              </div>
              {row.due && <small className="due">{row.due <= today ? 'Review' : row.due}</small>}
            </div>
          ))}
          <div className="line wrap">
            {!window.LedgerPhone && <Button icon="week" look="soft" onClick={() => download(`${file}-report`, report(lesson, progress))}>Save report</Button>}
            {source === 'assigned' && <>
              <Button disabled={sharing !== 'idle' || !progress.events.length} onClick={() => share('prepare')}>Share report</Button>
              <Button disabled={sharing !== 'idle'} onClick={() => share('remove')}>Unshare</Button>
            </>}
          </div>
          {message && <p role="status">{message}</p>}
          {typeof sharing === 'object' && (
            <Dialog title={sharing.shared ? 'Replace the shared report?' : 'Share this report?'} onClose={() => setSharing('idle')}>
              <p>Agents with report access can read your attempts and hints. No voice clips or handwriting.</p>
              <Button look="primary" onClick={() => share(sharing.revision)}>Share</Button>
            </Dialog>
          )}
        </div>
      )}
      {tab === 'Words' && (
        <>
          <div className="word-list">
            {words.map((card) => (
              <div className="sheet word-card" key={card.id}>
                {card.picture && <Picture picture={card.picture} assets={lesson.assets} />}
                <div lang={lesson.locale}><b>{card.text}</b><p className="sub">{card.reading}</p></div>
                <div className="line">
                  {card.audio && <IconButton name={`Hear ${card.text}`} icon="sound" look="soft" onClick={() => {
                    const audio = lesson.assets.find((one) => one.id === card.audio)!;
                    sound.play(fileBlob(audio), 1);
                  }} />}
                  {card.strokes && <IconButton name={`Show strokes for ${card.text}`} icon="edit" look="soft" onClick={() => setDemo(card.id)} />}
                </div>
              </div>
            ))}
          </div>
          {sound.error && <p role="alert">{sound.error}</p>}
          {demo && <Dialog title={words.find((card) => card.id === demo)!.text!} onClose={() => setDemo('')}><Grid model={words.find((card) => card.id === demo)?.strokes} /></Dialog>}
          {words.some((card) => card.strokes) && <>
            {!window.LedgerPhone && <Button className="print" look="outline" onClick={() => window.print()}>Print grids</Button>}
            <div className="print-grids">
              {words.filter((card) => card.strokes).map((card) => (
                <div className="line" key={card.id}><b lang={lesson.locale}>{card.text}</b>
                  <Grid model={card.strokes} />{Array.from({ length: 5 }, (_, i) => <Grid key={i} />)}
                </div>
              ))}
            </div>
          </>}
        </>
      )}
      {tab === 'Files' && (
        <div className="sheet records">
          <div className="line"><Spot /><h2>{lesson.course} · v{lesson.version}</h2></div>
          {window.LedgerPhone ? <p>Progress stays in this app. To save files, practise in a browser instead.</p> : (
            <div className="line wrap">
              <Button icon="folder" look="soft" onClick={() => download(`${file}-backup`, copyOf(volume))}>Save backup</Button>
              <Button onClick={() => download(file, lesson)}>Save lesson</Button>
            </div>
          )}
          {lesson.assets.length > 0 && <details>
            <summary>Credits</summary>
            {lesson.assets.map((asset) => <p className="sub" key={asset.id}>{asset.source} · {asset.license}</p>)}
          </details>}
        </div>
      )}
    </section>
  );
};
