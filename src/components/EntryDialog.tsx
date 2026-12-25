import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ACTIVITIES, creditedSeconds, entrySeconds, type Activity, type Entry } from '../../shared/docket.ts';
import { api } from '../lib/api';
import { activityName } from '../lib/format';
import { smoothly } from '../lib/motion';
import { usePractice } from '../lib/practice';
import { Button, Dialog } from './controls';
import { NewTag, useNewTag } from './tags';

const isLink = (text: string): boolean => /^https?:\/\/\S+$/.test(text.trim());

/** Edit an entry, or write one in by hand for time the clock missed. */
export const EntryDialog = ({ entry, day, onClose }: { entry?: Entry; day: string; onClose: () => void }) => {
  const { settings, languages, now, today, add, edit, remove } = usePractice();
  const [seconds] = useState(entry ? entrySeconds(entry, now) : 0);
  const shownMinutes = String(Math.round(seconds / 60) || '');
  const [minutes, setMinutes] = useState(shownMinutes);
  const [title, setTitle] = useState(entry?.title ?? '');
  const [activity, setActivity] = useState<Activity>(entry?.activity ?? 'listening');
  const [tags, setTags] = useState(entry?.tags ?? []);
  const [newTag, setNewTag] = useState<string | null>(null);
  const [error, setError] = useState('');
  const createTag = useNewTag();
  const submitting = useRef(false);
  const [date, setDate] = useState(entry?.day ?? day);
  const [link, setLink] = useState(entry?.link ?? '');
  const [looking, setLooking] = useState(false);
  /** The title a link gave. Only that or an empty one gives way to another link's, never the learner's own words. */
  const given = useRef('');
  useEffect(() => {
    // A link saved without a connection is still waiting for its title.
    if (!isLink(link) || (link === entry?.link && entry.title)) return;
    let wanted = true;
    // Someone typing an address would otherwise be looked up letter by letter.
    const timer = window.setTimeout(() => {
      setLooking(true);
      void api<{ title: string | null }>(`/api/about?link=${encodeURIComponent(link.trim())}`)
        .catch(() => ({ title: null }))
        .then(({ title: found }) => {
          if (!wanted) return;
          setLooking(false);
          if (!found) return;
          const before = given.current;
          given.current = found;
          setTitle((now) => (now.trim() === '' || now === before ? found : now));
        });
    }, 300);
    return () => {
      wanted = false;
      window.clearTimeout(timer);
      setLooking(false);
    };
  }, [link, entry?.link, entry?.title]);
  const [note, setNote] = useState(entry?.note ?? '');
  const [shares, setShares] = useState<Record<string, string>>(() =>
    entry
      ? Object.fromEntries(entry.languages.map(({ id }) => [id, String(Math.round(creditedSeconds(entry, id, now) / 60) || 1)]))
      : { [languages[0].id]: '1' },
  );
  const [sharesTouched, setSharesTouched] = useState(false);
  const chosen = Object.keys(shares);
  const offered = settings.languages.filter((language) => language.active || language.id in shares);

  const listed = settings.languages.filter((language) => language.id in shares).flatMap((language) => language.tags);
  const offeredTags = listed.filter((tag, index) =>
    (!tag.removed || tags.includes(tag.id)) && listed.findIndex((other) => other.id === tag.id) === index);

  /** Save the tag being typed, if there is one, and choose it. Null if that could not be done. */
  const includeNewTag = async (): Promise<string[] | null> => {
    if (!newTag?.trim()) return [];
    try {
      const added = await createTag(chosen, newTag);
      setTags((previous) => [...new Set([...previous, ...added])]);
      setNewTag(null);
      setError('');
      return added;
    } catch (problem) {
      setError((problem as Error).message);
      return null;
    }
  };

  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    if (submitting.current) return;
    submitting.current = true;
    const added = await includeNewTag();
    submitting.current = false;
    if (!added) return;
    // Tags from a language no longer chosen go with it. One this device has not heard of yet stays.
    const elsewhere = settings.languages.filter((language) => !(language.id in shares)).flatMap((language) => language.tags);
    const still = tags.filter((id) => listed.some((tag) => tag.id === id) || !elsewhere.some((tag) => tag.id === id));
    const details = {
      title, activity, tags: [...new Set([...still, ...added])], link: link.trim(), note, day: date,
      // The fields show whole minutes. An untouched split keeps its exact proportions.
      languages: entry && !sharesTouched
        ? entry.languages
        : chosen.map((id) => ({ id, weight: chosen.length === 1 ? 1 : Number(shares[id]) })),
    };
    if (!entry) add(details, Number(minutes));
    // Leaving the minutes alone must not round away the seconds.
    else edit(entry, details, minutes === shownMinutes ? undefined : Number(minutes));
    onClose();
  };

  return (
    <Dialog title={entry ? 'Edit' : 'Add time'} onClose={onClose}>
      <form onSubmit={(event) => void submit(event)}>
        <label>
          What was it?
          <input
            lang={chosen[0]} value={title} maxLength={200} placeholder={looking ? 'Finding the title…' : 'A name, or paste a link'}
            onChange={(event) => setTitle(event.target.value)}
            onPaste={(event) => {
              const pasted = event.clipboardData.getData('text');
              const { selectionStart, selectionEnd } = event.currentTarget;
              const kept = title.slice(0, selectionStart ?? 0) + title.slice(selectionEnd ?? 0);
              if (!isLink(pasted) || kept.trim()) return;
              event.preventDefault();
              setTitle('');
              setLink(pasted.trim());
            }}
          />
        </label>
        <div className="pair">
          <label>
            Activity
            <select value={activity} onChange={(event) => setActivity(event.target.value as Activity)}>
              {ACTIVITIES.map((name) => <option key={name} value={name}>{activityName(name)}</option>)}
            </select>
          </label>
          <label>
            Minutes
            <input
              type="number" min={entry ? 0 : 1} max={1440} step="any" required={!entry} inputMode="decimal"
              value={minutes} onChange={(event) => setMinutes(event.target.value)}
            />
          </label>
        </div>
        <fieldset className="tags">
          <legend>Tags</legend>
          {offeredTags.map(({ id, name }) => {
            const on = tags.includes(id);
            return (
              <button
                key={id} type="button" aria-pressed={on}
                onClick={() => setTags(on ? tags.filter((other) => other !== id) : [...tags, id])}
              >
                {name}
              </button>
            );
          })}
          <NewTag draft={newTag} onDraft={setNewTag} onAdd={() => void includeNewTag()} />
        </fieldset>
        {error && <p role="alert">{error}</p>}
        {offered.length > 1 && (
          <fieldset>
            <legend>{chosen.length > 1 ? 'Minutes in each language' : 'Language'}</legend>
            {offered.map((language) => (
              <div className="share" key={language.id}>
                <label className="check">
                  <input
                    type="checkbox" checked={language.id in shares}
                    disabled={chosen.length === 1 && language.id in shares}
                    onChange={() => {
                      setSharesTouched(true);
                      smoothly(() => setShares((previous) => {
                        const { [language.id]: known, ...rest } = previous;
                        return known === undefined ? { ...previous, [language.id]: Object.values(previous)[0] } : rest;
                      }));
                    }}
                  />
                  {language.name}
                </label>
                {chosen.length > 1 && language.id in shares && (
                  <input
                    type="number" min="0.1" step="any" required aria-label={`Minutes in ${language.name}`} value={shares[language.id]}
                    onChange={(event) => {
                      setSharesTouched(true);
                      setShares({ ...shares, [language.id]: event.target.value });
                    }}
                  />
                )}
              </div>
            ))}
          </fieldset>
        )}
        <details open={Boolean(link || note)}>
          <summary>Link, note and day</summary>
          <label>Link<input type="url" pattern="https?://.+" placeholder="https://" value={link} onChange={(event) => setLink(event.target.value)} /></label>
          <label>Note<textarea rows={3} maxLength={5000} value={note} onChange={(event) => setNote(event.target.value)} /></label>
          <label>Day<input type="date" required max={today} value={date} onChange={(event) => setDate(event.target.value)} /></label>
        </details>
        <footer className="spread">
          {entry ? (
            <Button icon="trash" onClick={() => { remove(entry); onClose(); }}>Remove</Button>
          ) : <span />}
          <Button type="submit" look="primary">Done</Button>
        </footer>
      </form>
    </Dialog>
  );
};
