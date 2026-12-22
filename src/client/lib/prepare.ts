import { api } from './api';

let day = '';
let running: Promise<number> = Promise.resolve(0);

/** Has today's questions written in more ways than one. Once a day, shared by home and the session itself. */
export function prepareToday(): Promise<number> {
  const today = new Date().toDateString();
  if (day !== today) {
    day = today;
    running = prepare(false);
  }
  return running;
}
/** Resolves to how many were written. What could not be written is asked in a simpler way. */
export const prepare = (more: boolean): Promise<number> =>
  api.prepareToday(more).then(
    (r) => r.written,
    () => 0,
  );
