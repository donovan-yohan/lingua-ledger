import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import { keysPath, teachingAgents, type TeachingKey } from '../lib/teaching';
import { Button, Dialog, IconButton } from './controls';

export const Teachers = ({ owner }: { owner: string }) => {
  const [open, setOpen] = useState<'keys' | 'reports' | null>(null);
  const close = () => setOpen(null);
  return (
    <section>
      <h2>Teaching agents</h2>
      <div className="line wrap">
        <Button look="soft" icon="school" onClick={() => setOpen('keys')}>Manage access</Button>
        <Button look="outline" onClick={() => setOpen('reports')}>Shared reports</Button>
      </div>
      {open === 'keys' && <Access owner={owner} close={close} />}
      {open === 'reports' && <Reports owner={owner} close={close} />}
    </section>
  );
};

interface Panel { owner: string; close: () => void }
interface Snapshot { lesson: string; title: string; version: number; sharedAt: number }

const Reports = ({ owner, close }: Panel) => {
  const [list, setList] = useState<Snapshot[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const reports = '/api/classroom/reports';
  useEffect(() => {
    void api<Snapshot[]>(reports, 'GET', undefined, 6000, owner).then(setList, (e: Error) => setError(e.message));
  }, [owner]);
  const unshare = async (entry: Snapshot) => {
    setError('');
    setBusy(true);
    try {
      await api(`${reports}/${entry.lesson}/${entry.version}`, 'DELETE', undefined, undefined, owner);
      setList((all) => all && all.filter((one) => one !== entry));
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <Dialog title="Shared reports" onClose={close}>
      {!list && !error && <p role="status">Checking shared reports…</p>}
      {list?.length === 0 && <p>No reports shared.</p>}
      {!!list?.length && <p>Unsharing removes the report from your account. It can’t remove copies an agent has saved.</p>}
      {list?.map((entry) => (
        <div className="spread" key={`${entry.lesson}:${entry.version}`}>
          <div className="label"><b className="name">{entry.title} · v{entry.version}</b>
            <small>{entry.lesson} · {new Date(entry.sharedAt).toLocaleDateString()}</small>
          </div>
          <Button disabled={busy} onClick={() => unshare(entry)}>Unshare</Button>
        </div>
      ))}
      {error && <p role="alert">{error}</p>}
    </Dialog>
  );
};

export const Access = ({ owner, close }: Panel) => {
  const [keys, setKeys] = useState<TeachingKey[]>([]);
  const [error, setError] = useState('');
  const [token, setToken] = useState('');
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState(false);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let active = true;
    void teachingAgents(owner).then((list) => {
      if (active) { setKeys(list); setReady(true); }
    }, (e: Error) => { if (active) setError(e.message); });
    return () => { active = false; };
  }, [owner]);
  const connect = async (form: FormData) => {
    setSaving(true);
    setError('');
    try {
      const { token, ...key } = await api<TeachingKey & { token: string }>(keysPath, 'POST', {
        name: form.get('name'), goals: form.has('goals'), reports: form.has('reports'), approvalRequired: false,
      }, undefined, owner);
      setKeys((all) => [...all, key]);
      setToken(token);
    } catch (e) { setError((e as Error).message); } finally { setSaving(false); }
  };
  const allowPublishing = async (key: TeachingKey) => {
    setSaving(true);
    setError('');
    try {
      const updated = await api<TeachingKey>(`${keysPath}/${key.id}`, 'PUT', { directPublishing: true }, undefined, owner);
      setKeys((all) => all.map((one) => one.id === key.id ? updated : one));
    } catch (e) { setError((e as Error).message); } finally { setSaving(false); }
  };
  const revoke = async (key: TeachingKey) => {
    setError('');
    try {
      await api(`${keysPath}/${key.id}`, 'DELETE', undefined, undefined, owner);
      setKeys((all) => all.filter((one) => one.id !== key.id));
    } catch (e) { setError((e as Error).message); }
  };
  return (
    <Dialog title={token ? 'Teaching key' : 'Teaching agents'} onClose={close}>
      {token ? (
        <>
          <p>Save this key in your agent’s secret settings. Don’t paste it into a chat.</p>
          <label>Shown once<input type="password" readOnly autoComplete="off" value={token} onFocus={(e) => e.currentTarget.select()} /></label>
          <Button look="primary" onClick={async () => {
            try { await navigator.clipboard.writeText(token); setCopied(true); } catch { setError('Select the key and copy it.'); }
          }}>{copied ? 'Copied' : 'Copy key'}</Button>
        </>
      ) : (
        <>
          {keys.map((key) => (
            <div className="spread" key={key.id}>
              <div className="label"><b className="name">{key.name}</b>
                <small>{['Lessons', key.goals && 'Goals', key.reports && 'Shared reports'].filter(Boolean).join(' · ')}</small>
                <small>{key.approvalRequired ? 'Publishing is off' : 'Can publish directly to Classroom'}</small>
                <small>Until {new Date(key.expires).toLocaleDateString()}</small>
                {key.approvalRequired && <Button look="soft" disabled={saving} aria-label={`Allow ${key.name} to publish directly`}
                  onClick={() => void allowPublishing(key)}>Allow direct publishing</Button>}
              </div>
              <IconButton name={`Revoke ${key.name}`} icon="trash" disabled={saving} onClick={() => revoke(key)} />
            </div>
          ))}
          {ready && (
            <form onSubmit={(event) => { event.preventDefault(); void connect(new FormData(event.currentTarget)); }}>
              <label>Agent name<input required maxLength={48} name="name" autoComplete="off" /></label>
              <div>
                <p>This agent can read, edit, schedule and withdraw lessons. It can publish straight to your Classroom.</p>
                <label className="check"><input type="checkbox" name="goals" />Manage goals</label>
                <label className="check"><input type="checkbox" name="reports" />Read shared reports</label>
              </div>
              <Button look="primary" type="submit" disabled={saving}>Create 90-day key</Button>
            </form>
          )}
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </Dialog>
  );
};
