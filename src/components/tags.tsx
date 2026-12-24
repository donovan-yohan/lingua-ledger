import { useState, type FormEvent } from 'react';
import { addTag, deleteTag, renameTag, tagNamed, type Language, type Tag } from '../../shared/settings.ts';
import { useSmoothState } from '../lib/motion';
import { usePractice } from '../lib/practice';
import { Icon } from './art';
import { Button, Dialog } from './controls';

const LONGEST = 40;

/** Save a new tag in these languages, and say which ids it has there. */
// eslint-disable-next-line react-refresh/only-export-components
export const useNewTag = () => {
  const { saveSettings } = usePractice();
  return async (languageIds: string[], name: string): Promise<string[]> => {
    const newId = crypto.randomUUID();
    const saved = await saveSettings((latest) => addTag(latest, languageIds, name, newId));
    const chosen = saved.languages.filter((language) => languageIds.includes(language.id));
    return [...new Set(chosen.flatMap((language) => tagNamed(language.tags, name)?.id ?? []))];
  };
};

/** A button that opens into a field. The text is kept outside, so whatever is saved next can include it. */
export const NewTag = ({ draft, onDraft, onAdd }: { draft: string | null; onDraft: (draft: string | null) => void; onAdd: () => void }) =>
  draft === null ? (
    <button type="button" className="new" onClick={() => onDraft('')}><Icon name="plus" />New tag</button>
  ) : (
    <div className="new-tag">
      <input
        autoFocus aria-label="New tag" placeholder="Textbook" value={draft} maxLength={LONGEST} enterKeyHint="done"
        onChange={(event) => onDraft(event.target.value)}
        onKeyDown={(event) => {
          // Enter also picks a word while typing Japanese or Chinese. That one is not ours.
          if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
          event.preventDefault();
          if (draft.trim()) onAdd();
        }}
      />
      <Button look="soft" disabled={!draft.trim()} onClick={onAdd}>Add</Button>
    </div>
  );

const EditTag = ({ language, tag, onClose }: { language: Language; tag: Tag; onClose: () => void }) => {
  const { saveSettings } = usePractice();
  const [name, setName] = useState(tag.name);
  const [error, setError] = useState('');
  const save = (change: Parameters<typeof saveSettings>[0]): void =>
    void saveSettings(change).then(onClose, (problem: Error) => setError(problem.message));
  const submit = (event: FormEvent): void => {
    event.preventDefault();
    const taken = tagNamed(language.tags.filter((other) => other.id !== tag.id && !other.removed), name);
    if (!name.trim()) return;
    if (taken) setError(`You already have ${taken.name}.`);
    else if (name.trim() === tag.name) onClose();
    else save((latest) => renameTag(latest, language.id, tag.id, name));
  };
  return (
    <Dialog title="Edit tag" onClose={onClose}>
      <form onSubmit={submit}>
        <label>Name<input required autoFocus value={name} maxLength={LONGEST} onChange={(event) => setName(event.target.value)} /></label>
        {error && <p role="alert">{error}</p>}
        <footer className="spread">
          <Button icon="trash" onClick={() => save((latest) => deleteTag(latest, language.id, tag.id))}>Delete</Button>
          <Button type="submit" look="primary">Done</Button>
        </footer>
      </form>
    </Dialog>
  );
};

/** One language's tags, to add to, rename and delete. */
export const TagList = ({ language, onError }: { language: Language; onError: (message: string) => void }) => {
  const [editing, setEditing] = useSmoothState<Tag | null>(null);
  const [draft, setDraft] = useState<string | null>(null);
  const create = useNewTag();
  const add = (): void => {
    onError('');
    void create([language.id], draft ?? '').then(() => setDraft(null), (problem: Error) => onError(problem.message));
  };
  return (
    <div className="tags" role="group" aria-label={`${language.name} tags`}>
      {language.tags.filter((tag) => !tag.removed).map((tag) => (
        <button key={tag.id} type="button" aria-label={`Edit tag ${tag.name}`} onClick={() => setEditing(tag)}>{tag.name}<Icon name="edit" /></button>
      ))}
      <NewTag draft={draft} onDraft={setDraft} onAdd={add} />
      {editing && <EditTag language={language} tag={editing} onClose={() => setEditing(null)} />}
    </div>
  );
};
