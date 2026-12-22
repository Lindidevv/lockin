import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { PieceKind } from '../../shared/learn';
import { api, ApiError, type AskPayload } from './api';

const MAKE: Record<PieceKind, (p: AskPayload) => Promise<string>> = {
  lesson: async (p) => (await api.createLesson(p)).lesson.id,
  game: async (p) => (await api.createGame(p)).game.id,
  anatomy: async (p) => (await api.createAnatomy(p)).anatomy.id,
};

/** Has something written about a question, then opens it. */
export function useMake() {
  const navigate = useNavigate();
  const [making, setMaking] = useState<PieceKind | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Writing takes a while. Whoever has moved on by then is not pulled away: it waits for them in Learn.
  const here = useRef(true);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
    };
  }, []);

  async function make(kind: PieceKind, payload: AskPayload) {
    if (making) return;
    const question = payload.question.trim();
    if (question.length < 3) {
      setError('Write what you want to understand first.');
      return;
    }
    setMaking(kind);
    setError(null);
    try {
      const id = await MAKE[kind]({ ...payload, question });
      if (here.current) navigate(`/app/learn/${id}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'That did not work. Try again.');
    } finally {
      setMaking(null);
    }
  }
  return { make, making, error };
}
