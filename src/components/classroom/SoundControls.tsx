import type { Asset } from '../../../shared/lesson.ts';
import { Action } from './Actions';
import { fileBlob, type Sound } from '../../lib/sound';

export const Player = ({ sound, asset, onHeard }: { sound: Sound; asset: Asset; onHeard: () => void }) => {
  const busy = sound.capture !== 'off';
  const play = (rate: number) => sound.play(fileBlob(asset), rate, onHeard);
  return (
    <div className="line model-audio">
      <Action action="listen" icon="sound" look="soft" disabled={busy} className={sound.playing === 'model' ? 'playing' : ''} onClick={() => play(1)} />
      <Action compact action="slow" icon="turtle" disabled={busy} onClick={() => play(0.72)} />
    </div>
  );
};

export const Recorder = ({ sound, disabled }: { sound: Sound; disabled: boolean }) => window.LedgerPhone ? null : (
  <div className="line wrap recorder">
    {sound.capture === 'off' ? (
      <Action action={sound.take ? 'retake' : 'record'} icon="mic" look="outline" disabled={disabled} onClick={sound.record} />
    ) : (
      <Action action={sound.capture === 'asking' ? 'cancel' : 'stop'} icon="stop" look="soft" className="recording"
        disabled={sound.capture === 'stopping'} onClick={sound.stop} />
    )}
    {sound.take && sound.capture === 'off' && <>
      <Action action="playBack" icon="play" look="soft" onClick={() => sound.play(sound.take!, 1)} />
      <Action compact action="deleteRecording" icon="trash" onClick={sound.discard} />
    </>}
  </div>
);