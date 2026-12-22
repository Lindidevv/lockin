import { useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiError } from './api';

/** The parts of the browser's own speech recognition that are used here. TypeScript does not know them all. */
interface Recognition {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  start(): void;
  stop(): void;
  abort(): void;
  onresult: ((e: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
}
const Recogniser = () => {
  const w = window as unknown as { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition;
};
const LANG = 'lockin-speech-lang';
/** Set once the browser refused to recognise speech, as an app on the iPhone home screen may do. Then it is recorded instead. */
let refused = false;
/** Longer than this and the recording is sent as it is. */
const MAX_MS = 180_000;

export const canSpeak = () => typeof window !== 'undefined' && (Boolean(Recogniser()) || (typeof MediaRecorder !== 'undefined' && Boolean(navigator.mediaDevices)));
/** The languages to choose from in Settings. Without a choice the browser's own is used. */
export const SPEECH_LANGS = [
  ['en-US', 'English'],
  ['sq-AL', 'Shqip'],
  ['de-DE', 'Deutsch'],
  ['it-IT', 'Italiano'],
  ['fr-FR', 'Français'],
  ['es-ES', 'Español'],
  ['tr-TR', 'Türkçe'],
  ['sr-RS', 'Srpski'],
] as const;
export const chosenSpeechLang = () => localStorage.getItem(LANG) ?? '';
export const chooseSpeechLang = (lang: string) => (lang ? localStorage.setItem(LANG, lang) : localStorage.removeItem(LANG));
export const speechLang = () => chosenSpeechLang() || navigator.language || 'en-US';

/** Turns talking into text. The words are added to what is already written. */
export function useSpeech(onWords: (words: string) => void) {
  const [state, setState] = useState<'idle' | 'starting' | 'listening' | 'writing'>('idle');
  const [error, setError] = useState<string | null>(null);
  const stopper = useRef<(() => void) | null>(null);
  const give = useRef(onWords);
  give.current = onWords;
  const here = useRef(true);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
      stopper.current?.();
    };
  }, []);

  const record = useCallback(async () => {
    setState('starting');
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      setState('idle');
      setError('The microphone is blocked. Allow it for this site in your browser settings.');
      return;
    }
    if (!here.current) return stream.getTracks().forEach((t) => t.stop());
    const recorder = new MediaRecorder(stream, { audioBitsPerSecond: 32_000 });
    const chunks: Blob[] = [];
    recorder.ondataavailable = (e) => chunks.push(e.data);
    const timer = setTimeout(() => recorder.state !== 'inactive' && recorder.stop(), MAX_MS);
    recorder.onstop = async () => {
      clearTimeout(timer);
      stream.getTracks().forEach((t) => t.stop());
      stopper.current = null;
      if (!here.current) return;
      setState('writing');
      try {
        const { text } = await api.hear(new Blob(chunks, { type: recorder.mimeType || 'audio/webm' }));
        if (!here.current) return;
        if (text) give.current(text);
        else setError('Nothing was heard. Try again a little closer to the microphone.');
      } catch (err) {
        if (here.current) setError(err instanceof ApiError ? err.message : 'That could not be written down. Try again.');
      } finally {
        if (here.current) setState('idle');
      }
    };
    recorder.start();
    stopper.current = () => recorder.state !== 'inactive' && recorder.stop();
    setState('listening');
  }, []);

  // Two quick taps come before the new state does, and would start two recordings.
  const on = useRef(false);
  useEffect(() => {
    if (state === 'idle') on.current = false;
  }, [state]);
  const start = useCallback(() => {
    if (on.current) return;
    on.current = true;
    setError(null);
    const Speech = refused ? undefined : Recogniser();
    if (!Speech) return void record();
    const hearing = new Speech();
    hearing.continuous = true;
    hearing.interimResults = false;
    hearing.lang = speechLang();
    let fallBack = false;
    hearing.onresult = (e) => {
      for (let i = e.resultIndex; i < e.results.length; i++) if (e.results[i].isFinal) give.current(e.results[i][0].transcript.trim());
    };
    hearing.onerror = ({ error: why }) => {
      if (why === 'service-not-allowed' || why === 'network' || why === 'language-not-supported') {
        refused = true;
        fallBack = true;
      } else if (why === 'not-allowed') setError('The microphone is blocked. Allow it for this site in your browser settings.');
    };
    hearing.onend = () => {
      stopper.current = null;
      if (!here.current) return;
      if (fallBack) void record();
      else setState('idle');
    };
    stopper.current = () => hearing.stop();
    try {
      hearing.start();
      setState('listening');
    } catch {
      refused = true;
      void record();
    }
  }, [record]);

  return { state, error, toggle: () => (state === 'listening' ? stopper.current?.() : state === 'idle' ? start() : undefined) };
}
