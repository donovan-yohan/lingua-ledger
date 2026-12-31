import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { teachingAgents } from '../../lib/teaching';
import { Button, Dialog } from '../controls';
import { Nook } from './illustrations';

const guide = 'https://github.com/donovan-yohan/lingua-ledger/blob/feat/cozy-v1/docs/classroom.md#write-a-lesson';

interface Props { owner: string; night: boolean; openFile: () => void }

export const FirstLesson = ({ owner, night, openFile }: Props) => {
  const [help, setHelp] = useState(false);
  const [agents, setAgents] = useState<'none' | 'connected' | 'restricted' | 'unknown' | 'checking'>(owner === 'guest' ? 'none' : 'checking');
  useEffect(() => {
    if (owner === 'guest') return;
    let current = true;
    void teachingAgents(owner).then((keys) => {
      if (current) setAgents(!keys.length ? 'none' : keys.some((key) => !key.approvalRequired) ? 'connected' : 'restricted');
    }, () => { if (current) setAgents('unknown'); });
    return () => { current = false; };
  }, [owner]);
  if (agents === 'checking') return <p role="status">Checking teaching agents…</p>;
  return (
    <div className="sheet first-lesson">
      <Nook night={night} />
      <div className="face">
        <h2>{agents === 'connected' ? 'Your agent is connected' : 'Your lessons go here'}</h2>
        <p>{agents === 'connected' ? 'When your agent sends a lesson, it’ll appear here.' : agents === 'restricted' ?
          'Allow direct publishing so your agent can send lessons here.' : 'Your agent can plan lessons around what you want to practise.'}</p>
        <Link className={`button ${agents === 'connected' ? 'soft' : 'primary'}`} to="/classroom/connect">
          {agents === 'none' ? 'Connect an agent' : 'Manage teaching agents'}
        </Link>
        <Button onClick={() => setHelp(true)}>How to make a lesson</Button>
      </div>
      {help && <Dialog title="Make a lesson" onClose={() => setHelp(false)}>
        <p>Tell your agent which language you’re learning, what you want to practise and how much text to show.</p>
        <p>Try asking: “Show me how words I know fit together. Let me tap the pictures, then quiz me without the highlights.”</p>
        <p>A connected agent can send the lesson straight to Classroom. You can also make a lesson file yourself or ask for one.</p>
        <a className="button soft" href={guide} target="_blank" rel="noreferrer">Lesson file guide</a>
        {window.LedgerPhone ? <p>Open lesson files in a browser. Your agent’s lessons work in this app.</p> : <>
          <p>Open the JSON file to preview it or add it to this device.</p>
          <Button look="primary" icon="folder" onClick={() => { setHelp(false); openFile(); }}>Open lesson file</Button>
        </>}
      </Dialog>}
    </div>
  );
};
