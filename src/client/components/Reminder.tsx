import { useEffect, useState } from 'react';
import { api } from '../lib/api';

type State = { kind: 'off' | 'on' | 'blocked' | 'unable' } | null;
const HOURS = Array.from({ length: 18 }, (_, i) => i + 6);
const able = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

/** One notification a day. Has to be turned on per device, by a tap. */
export function Reminder() {
  const [state, setState] = useState<State>(null);
  const [hour, setHour] = useState(18);
  const [key, setKey] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let here = true;
    void (async () => {
      const { key, devices } = await api.reminders();
      const worker = able() ? await navigator.serviceWorker.getRegistration() : undefined;
      const sub = await worker?.pushManager.getSubscription();
      if (!here) return;
      const mine = devices.find((d) => d.endpoint === sub?.endpoint);
      setKey(key);
      if (mine) setHour(mine.hour);
      setState({ kind: !worker || !key ? 'unable' : Notification.permission === 'denied' ? 'blocked' : mine ? 'on' : 'off' });
    })().catch(() => here && setState({ kind: 'unable' }));
    return () => {
      here = false;
    };
  }, []);

  async function run(job: () => Promise<void>) {
    setBusy(true);
    setError('');
    try {
      await job();
    } catch {
      setError('That did not work. Try again in a moment.');
    } finally {
      setBusy(false);
    }
  }

  const turnOn = (at: number) =>
    run(async () => {
      if ((await Notification.requestPermission()) !== 'granted') return setState({ kind: Notification.permission === 'denied' ? 'blocked' : 'off' });
      const worker = await navigator.serviceWorker.ready;
      const sub = (await worker.pushManager.getSubscription()) ?? (await worker.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key! }));
      await api.saveReminder({ endpoint: sub.endpoint, hour: at, tz: Intl.DateTimeFormat().resolvedOptions().timeZone });
      setState({ kind: 'on' });
    });

  const turnOff = () =>
    run(async () => {
      const sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
      if (sub) {
        await api.deleteReminder(sub.endpoint);
        await sub.unsubscribe();
      }
      setState({ kind: 'off' });
    });

  if (!state) return null;
  return (
    <section className="rounded-2xl border border-[var(--border-ink)] bg-[var(--paper-elevated)] p-6 space-y-4">
      <h2 className="font-display text-lg">Daily reminder</h2>
      {state.kind === 'unable' ? (
        <p className="text-sm text-[var(--ink-muted)]">This browser can't get reminders. On an iPhone, open LockIn from its home screen icon and turn them on here.</p>
      ) : state.kind === 'blocked' ? (
        <p className="text-sm text-[var(--ink-muted)]">Notifications from LockIn are blocked on this device. Allow them in the device's settings, then come back here.</p>
      ) : (
        <>
          <p className="text-sm text-[var(--ink-muted)]">One notification a day on this device, and only when something is ready to revise.</p>
          <div className="flex flex-wrap items-end gap-3">
            <div>
              <label htmlFor="remind-at" className="block text-xs font-semibold mb-1">
                Remind me at
              </label>
              <select
                id="remind-at"
                value={hour}
                disabled={busy}
                onChange={(e) => {
                  const at = Number(e.target.value);
                  setHour(at);
                  if (state.kind === 'on') void turnOn(at);
                }}
                className="rounded-xl border border-[var(--border-ink)] bg-[var(--paper)] px-3 py-2 text-sm"
              >
                {[...new Set([...HOURS, hour])].sort((a, b) => a - b).map((h) => (
                  <option key={h} value={h}>
                    {String(h).padStart(2, '0')}:00
                  </option>
                ))}
              </select>
            </div>
            <button type="button" disabled={busy} onClick={() => void (state.kind === 'on' ? turnOff() : turnOn(hour))} className="btn-lime text-xs py-2.5 px-4">
              {state.kind === 'on' ? 'Turn off' : 'Turn on'}
            </button>
          </div>
          <p role="status" className="text-sm text-[var(--ink-muted)]">
            {error || (state.kind === 'on' ? 'On for this device.' : '')}
          </p>
        </>
      )}
    </section>
  );
}
