/** Vault folders LockIn never opens. */
export const SKIP_DIRS = new Set([
  '.obsidian',
  '.git',
  '.trash',
  'node_modules',
  'tmp',
  'templates',
  'raw',
  '000 - Claude Context',
  '100 - Me',
  '200 - Nomara (Work)',
  '800 - Behamics (Work)',
  '383-tregu-f1-pipeline-source',
  // What sync-to-vault.mjs wrote there came from LockIn in the first place.
  'LockIn',
]);
