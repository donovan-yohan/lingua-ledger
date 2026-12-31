import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import type { Learner } from '../lib/account';
import { api } from '../lib/api';
import { Button } from './controls';
import { Front } from './Welcome';

interface Request { name: string; replace: string; expires: number }

export const TeacherRequest = ({ user, night, id }: { user: Learner; night: boolean; id: string }) => {
  const [request, setRequest] = useState<Request>();
  const [state, setState] = useState<'ask' | 'sending' | 'connected'>('ask');
  const [error, setError] = useState('');
  const path = `/api/classroom/requests/${id}`;
  useEffect(() => {
    let current = true;
    void api<Request>(path, 'GET', undefined, undefined, user.id).then(
      (data) => { if (current) setRequest(data); },
      (problem: Error) => { if (current) setError(problem.message); },
    );
    return () => { current = false; };
  }, [path, user.id]);
  const connect = async (replace: string) => {
    setState('sending');
    try {
      await api(path, 'POST', { replace, directPublishing: true }, undefined, user.id);
      setState('connected');
    } catch {
      setRequest(undefined);
      setState('ask');
      setError('Couldn’t confirm the change. Check Teaching agents in Settings before trying again.');
    }
  };
  return (
    <Front night={night}>
      {error ? <p role="alert">{error}</p> : !request ? <p role="status">Checking request…</p> : state === 'connected' ? (
        <><h1>{request.name} is connected</h1><p>New lessons will appear in Classroom. The old key no longer works.</p>
          <Link className="button primary" to="/classroom">Classroom</Link></>
      ) : (
        <>
          <h1>Update {request.name}’s access?</h1>
          <p>Signed in as <b>{user.name}</b>. Only continue if you asked this teacher to replace their key.</p>
          <p>For 90 days, they can read, edit, schedule and withdraw lessons. They can publish straight to your Classroom.</p>
          <p>They can manage goals and see your languages and active tags. They’ll automatically see your practice times and every attempt on assigned lessons and reviews, including earlier work.</p>
          <Button look="primary" disabled={state === 'sending'} onClick={() => void connect(request.replace)}>Replace key</Button>
        </>
      )}
      {state !== 'sending' && <Link className="button" to="/settings">{state === 'ask' && request ? 'Cancel' : 'Settings'}</Link>}
    </Front>
  );
};
