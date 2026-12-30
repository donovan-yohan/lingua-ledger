import type { Asset } from '../../../shared/lesson.ts';
import { Button, IconButton } from '../controls';
import { fileBlob, type Sound } from '../../lib/sound';

export const Player = ({ sound, asset, onHeard }: { sound: Sound; asset: Asset; onHeard: () => void }) => {
  const busy = sound.capture !== 'off';
  const play = (rate: number) => sound.play(fileBlob(asset), rate, onHeard);
  return (
    <div className="line listen">
      <Button icon="sound" look="soft" disabled={busy} aria-label="Listen" className={sound.playing === 'model' ? 'playing' : ''} onClick={() => play(1)}>Listen</Button>
      <IconButton name="Listen slowly" icon="turtle" disabled={busy} onClick={() => play(0.72)} />
    </div>
  );
};

export const Recorder = ({ sound, disabled }: { sound: Sound; disabled: boolean }) => window.LedgerPhone ? null : (
  <div className="line wrap recorder">
    {sound.capture === 'off' ? (
      <Button icon="mic" look="outline" disabled={disabled} onClick={sound.record}>{sound.take ? 'Retake' : 'Record'}</Button>
    ) : (
      <Button icon="stop" look="soft" className="recording" disabled={sound.capture === 'stopping'} onClick={sound.stop}>
        {sound.capture === 'asking' ? 'Cancel' : 'Stop'}
      </Button>
    )}
    {sound.take && sound.capture === 'off' && <>
      <Button icon="play" look="soft" onClick={() => sound.play(sound.take!, 1)}>Play back</Button>
      <IconButton icon="trash" name="Delete recording" onClick={sound.discard} />
    </>}
  </div>
);