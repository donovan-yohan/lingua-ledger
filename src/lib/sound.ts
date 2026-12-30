import { useCallback, useEffect, useRef, useState } from 'react';
import type { Asset } from '../../shared/lesson.ts';

export const fileBlob = (asset: Asset) => new Blob([Uint8Array.from(atob(asset.data), (c) => c.charCodeAt(0))], { type: asset.mime });

/** Each page owns one playback channel and, only on request, a short-lived microphone. */
export const useSound = () => {
  const playback = useRef<HTMLAudioElement | null>(null);
  const recording = useRef<MediaRecorder | null>(null);
  const generation = useRef(0);
  const active = useRef(true);
  const [playing, setPlaying] = useState<'model' | 'voice' | null>(null);
  const [capture, setCapture] = useState<'off' | 'asking' | 'on' | 'stopping'>('off');
  const [take, setTake] = useState<Blob>();
  const [error, setError] = useState('');
  const silence = useCallback(() => {
    const audio = playback.current;
    if (!audio) return;
    playback.current = null;
    audio.onended = audio.onerror = null;
    audio.pause();
    URL.revokeObjectURL(audio.src);
    setPlaying(null);
  }, []);
  const stop = useCallback(() => {
    const recorder = recording.current;
    if (!recorder) {
      generation.current++;
      setCapture('off');
      return;
    }
    setCapture('stopping');
    if (recorder.state !== 'inactive') recorder.stop();
    recorder.stream.getTracks().forEach((track) => track.stop());
  }, []);
  useEffect(() => {
    active.current = true;
    const leave = () => {
      if (!active.current) generation.current++;
      silence();
      stop();
    };
    const hide = () => { if (document.hidden) leave(); };
    window.addEventListener('pagehide', leave);
    document.addEventListener('visibilitychange', hide);
    return () => {
      active.current = false;
      leave();
      window.removeEventListener('pagehide', leave);
      document.removeEventListener('visibilitychange', hide);
    };
  }, [silence, stop]);
  useEffect(() => {
    if (capture !== 'on') return;
    const timer = window.setTimeout(stop, 45_000);
    return () => window.clearTimeout(timer);
  }, [capture, stop]);
  const play = (clip: Blob, rate: number, heard?: () => void) => {
    if (!active.current || document.hidden || capture !== 'off') return;
    silence();
    setError('');
    const audio = new Audio(URL.createObjectURL(clip));
    playback.current = audio;
    audio.playbackRate = rate;
    const failed = () => {
      if (playback.current !== audio) return;
      silence();
      setError('Can’t play this clip.');
    };
    audio.onerror = failed;
    audio.onended = () => {
      if (playback.current !== audio) return;
      silence();
      heard?.();
    };
    setPlaying(heard ? 'model' : 'voice');
    void audio.play().catch(failed);
  };
  const record = async () => {
    if (capture !== 'off') return;
    const current = ++generation.current;
    silence();
    setError('');
    setCapture('asking');
    let stream: MediaStream | undefined;
    const release = () => stream?.getTracks().forEach((track) => track.stop());
    const failed = () => {
      release();
      if (generation.current !== current) return;
      generation.current++;
      recording.current = null;
      setCapture('off');
      setError('Mic unavailable.');
    };
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (generation.current !== current || document.hidden) { release(); return; }
      const recorder = new MediaRecorder(stream);
      const parts: Blob[] = [];
      recording.current = recorder;
      recorder.ondataavailable = (event) => { if (event.data.size) parts.push(event.data); };
      recorder.onerror = failed;
      recorder.onstop = () => {
        release();
        if (generation.current !== current) return;
        if (!parts.length) { failed(); return; }
        recording.current = null;
        setCapture('off');
        setTake(new Blob(parts, { type: recorder.mimeType || parts[0].type }));
      };
      recorder.start();
      setCapture('on');
    } catch { failed(); }
  };
  return { playing, capture, play, silence, record, stop, take, error, discard: () => { silence(); setTake(undefined); } };
};
export type Sound = ReturnType<typeof useSound>;