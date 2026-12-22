import { useEffect } from 'react';
import { Mic, Square } from 'lucide-react';
import { canSpeak, useSpeech } from '../lib/use-speech';
import { Making } from './Making';

const join = (before: string, words: string) => (before.trim() ? `${before.trimEnd()} ${words}` : words.charAt(0).toUpperCase() + words.slice(1));

/** Say it instead of typing it. What was said is added to the text, where it can still be changed. */
export function SpeakButton({ onText, onBusy, max, disabled = false }: { onText: (change: (before: string) => string) => void; onBusy?: (busy: boolean) => void; max: number; disabled?: boolean }) {
  const { state, error, toggle } = useSpeech((words) => onText((before) => join(before, words).slice(0, max)));
  const busy = state !== 'idle';
  // Words still on their way would miss an answer that is sent now, so whoever sends it is told to wait.
  useEffect(() => {
    if (!busy) return;
    onBusy?.(true);
    return () => onBusy?.(false);
  }, [busy, onBusy]);
  if (!canSpeak()) return null;
  return (
    <>
      <button type="button" className="btn-ghost speak" data-on={state === 'listening'} aria-pressed={state === 'listening'} disabled={disabled || state === 'starting' || state === 'writing'} onClick={toggle}>
        {state === 'listening' ? <Square size={16} /> : <Mic size={16} />} {state === 'listening' ? 'Stop' : state === 'writing' ? 'Writing it down…' : state === 'starting' ? 'Starting…' : 'Say it out loud'}
      </button>
      {state === 'writing' && <Making work="speech" label="Writing down what you said." />}
      {error && (
        <p role="alert" className="mind-error speak-error">
          {error}
        </p>
      )}
    </>
  );
}
