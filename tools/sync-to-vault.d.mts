import type { LearnedExport } from '../src/shared/learn';

export interface SyncReport {
  written: string[];
  moved: string[];
  unchanged: number;
  /** Pages you changed yourself, which are never written over. */
  yours: string[];
  /** Pages you deleted from the vault, which are not brought back. */
  deleted: string[];
}
export function syncToVault(options: { items: LearnedExport[]; vault: string; stateFile: string; dryRun?: boolean }): SyncReport;
export function fetchLearned(url: string, token: string): Promise<LearnedExport[]>;
