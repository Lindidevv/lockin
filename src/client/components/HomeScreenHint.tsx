/** Only Apple's phones and tablets define `standalone`; it is false in a browser tab. */
function inAppleBrowserTab() {
  return (navigator as Navigator & { standalone?: boolean }).standalone === false;
}

export function HomeScreenHint() {
  if (!inAppleBrowserTab()) return null;
  return (
    <section className="rounded-2xl border border-[var(--border-ink)] bg-[var(--paper-elevated)] p-6 space-y-3">
      <h2 className="font-display text-lg">Put LockIn on your home screen</h2>
      <ol className="list-decimal pl-5 space-y-1 text-sm text-[var(--ink-muted)]">
        <li>In Safari, tap Share. If you can't see it, tap the three dots first.</li>
        <li>Choose Add to Home Screen, then Add.</li>
        <li>Open LockIn from its new icon and log in once.</li>
      </ol>
    </section>
  );
}
