// Cloudflare Pages has no timer of its own. This Worker only knocks on LockIn's door every 15 minutes.
export default {
  async scheduled(_controller, env) {
    const res = await fetch(`${env.LOCKIN_URL}/api/reminders/send`, { method: 'POST', headers: { Authorization: `Bearer ${env.CRON_SECRET}` } });
    console.log(res.status, await res.text());
    if (!res.ok) throw new Error(`LockIn answered ${res.status}`);
  },
};
