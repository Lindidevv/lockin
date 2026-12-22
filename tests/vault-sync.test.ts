import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { LearnedExport } from '../src/shared/learn';
import { syncToVault } from '../tools/sync-to-vault.mjs';

let root = '';
let vault = '';
const at = (...p: string[]) => path.join(vault, 'wiki', 'outputs', 'LockIn', ...p);
const read = (...p: string[]) => fs.readFileSync(at(...p), 'utf8');
const sync = (items: LearnedExport[], extra = {}) => syncToVault({ items, vault, stateFile: path.join(root, 'state.json'), ...extra });
const item = (over: Partial<LearnedExport> = {}): LearnedExport => ({
  id: 'n1', kind: 'lesson', title: 'How TCP recovers', topic: 'Networking', domain: 'cs', contentMd: 'Lost packets are sent again.',
  links: [], createdAt: Date.UTC(2026, 10, 1), updatedAt: Date.UTC(2026, 10, 2), ...over,
});

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'lockin-vault-'));
  vault = path.join(root, 'vault');
  fs.mkdirSync(path.join(vault, 'wiki', 'concepts'), { recursive: true });
  fs.mkdirSync(path.join(vault, '100 - Me'), { recursive: true });
  fs.writeFileSync(path.join(vault, 'index.md'), '# Index\n');
  fs.writeFileSync(path.join(vault, 'wiki', 'concepts', 'Congestion control.md'), 'x');
  fs.writeFileSync(path.join(vault, '100 - Me', 'Diary.md'), 'private');
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

describe('writing what you learned into the vault', () => {
  it('writes a page in its topic, joined to the topic, the hub and the vault pages it links to', () => {
    sync([item({ links: ['Congestion control', 'Diary', 'Nowhere'] }), item({ id: 'n2', title: 'What a port is' })]);
    const page = read('Networking', 'How TCP recovers.md');
    expect(page).toContain('Lost packets are sent again.');
    expect(page).toContain('created: 2026-11-01');
    expect(page).toContain('[[Congestion control]]');
    expect(page).toContain('[[wiki/outputs/LockIn/Networking/Networking (LockIn)|Networking]]');
    // Private folders are not even looked in, and a link never points at nothing.
    expect(page).not.toContain('[[Diary]]');
    expect(page).not.toContain('[[Nowhere]]');
    const topic = read('Networking', 'Networking (LockIn).md');
    expect(topic).toContain('Networking/How TCP recovers|How TCP recovers]]');
    expect(topic).toContain('Networking/What a port is|What a port is]]');
    expect(read('LockIn.md')).toContain('Networking (LockIn)|Networking]]');
    expect(read('LockIn.md')).toContain('[[index]]');
    expect(fs.readFileSync(path.join(vault, 'index.md'), 'utf8')).toBe('# Index\n');
  });

  it('writes nothing the second time, and only what changed after that', () => {
    sync([item()]);
    expect(sync([item()]).written).toEqual([]);
    const later = sync([item({ contentMd: 'Now with acknowledgements.' })]);
    expect(later.written).toEqual(['Networking/How TCP recovers.md']);
    expect(read('Networking', 'How TCP recovers.md')).toContain('Now with acknowledgements.');
  });

  it('never writes over a page you edited, even when its own record is lost', () => {
    sync([item()]);
    fs.appendFileSync(at('Networking', 'How TCP recovers.md'), '\nMy own remark.\n');
    expect(sync([item({ contentMd: 'New text' })]).yours).toEqual(['Networking/How TCP recovers.md']);
    fs.rmSync(path.join(root, 'state.json'));
    expect(sync([item({ contentMd: 'New text' })]).yours).toEqual(['Networking/How TCP recovers.md']);
    expect(read('Networking', 'How TCP recovers.md')).toContain('My own remark.');
    expect(fs.readdirSync(at('Networking'))).toHaveLength(2);
  });

  it('does not bring back a page you deleted', () => {
    sync([item()]);
    fs.rmSync(at('Networking', 'How TCP recovers.md'));
    expect(sync([item({ contentMd: 'New text' })]).deleted).toEqual(['Networking/How TCP recovers.md']);
    expect(fs.existsSync(at('Networking', 'How TCP recovers.md'))).toBe(false);
    expect(read('Networking', 'Networking (LockIn).md')).not.toContain('How TCP recovers');
  });

  it('finds a page you renamed or moved inside the folder, and leaves it where you put it', () => {
    sync([item()]);
    fs.mkdirSync(at('My order'));
    fs.renameSync(at('Networking', 'How TCP recovers.md'), at('My order', 'TCP.md'));
    const again = sync([item({ contentMd: 'New text' }), item({ id: 'n2', title: 'Ports', links: ['How TCP recovers'] })]);
    expect(again.deleted).toEqual([]);
    expect(read('My order', 'TCP.md')).toContain('New text');
    expect(fs.existsSync(at('Networking', 'How TCP recovers.md'))).toBe(false);
    expect(read('Networking', 'Ports.md')).toContain('[[wiki/outputs/LockIn/My order/TCP|How TCP recovers]]');
  });

  it('links to a page you moved elsewhere in the vault, and stops writing it', () => {
    sync([item()]);
    fs.renameSync(at('Networking', 'How TCP recovers.md'), path.join(vault, 'wiki', 'concepts', 'TCP.md'));
    const r = sync([item({ contentMd: 'New text' })]);
    expect(r.deleted).toEqual([]);
    expect(fs.readFileSync(path.join(vault, 'wiki', 'concepts', 'TCP.md'), 'utf8')).toContain('Lost packets');
    expect(read('Networking', 'Networking (LockIn).md')).toContain('[[wiki/concepts/TCP|How TCP recovers]]');
  });

  it('counts a tag you added as an edit, even when its own record is lost', () => {
    sync([item()]);
    const file = at('Networking', 'How TCP recovers.md');
    fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('tags: [lockin', 'tags: [exam, lockin'));
    fs.rmSync(path.join(root, 'state.json'));
    expect(sync([item({ contentMd: 'New text' })]).yours).toEqual(['Networking/How TCP recovers.md']);
    expect(read('Networking', 'How TCP recovers.md')).toContain('exam');
  });

  it('carries on where it stopped when a run was cut off half way', () => {
    sync([item()]);
    const before = fs.readFileSync(path.join(root, 'state.json'), 'utf8');
    sync([item({ contentMd: 'Second text' })]);
    fs.writeFileSync(path.join(root, 'state.json'), before); // The page was written, the record was not.
    expect(sync([item({ contentMd: 'Third text' })]).yours).toEqual([]);
    expect(read('Networking', 'How TCP recovers.md')).toContain('Third text');
  });

  it('leaves a page it did not write alone and uses another name', () => {
    fs.mkdirSync(at('Networking'), { recursive: true });
    fs.writeFileSync(at('Networking', 'How TCP recovers.md'), 'mine');
    sync([item(), item({ id: 'n2', contentMd: 'A second lesson with the same title.' })]);
    expect(read('Networking', 'How TCP recovers.md')).toBe('mine');
    expect(fs.readdirSync(at('Networking')).sort()).toEqual([
      'How TCP recovers (2).md', 'How TCP recovers (3).md', 'How TCP recovers.md', 'Networking (LockIn).md',
    ]);
  });

  it('moves its own page when you move the note to another topic', () => {
    sync([item()]);
    expect(sync([item({ topic: 'Protocols' })]).moved).toEqual(['Protocols/How TCP recovers.md']);
    expect(fs.existsSync(at('Networking', 'How TCP recovers.md'))).toBe(false);
    expect(read('Protocols', 'How TCP recovers.md')).toContain('Lost packets');
  });

  it('keeps every file inside its own folder, whatever a title says', () => {
    sync([item({ topic: '../../..', title: '..\\..\\evil: "CON"?' }), item({ id: 'n2', topic: 'CON', title: 'x'.repeat(400) })]);
    expect(fs.readdirSync(vault).sort()).toEqual(['100 - Me', 'index.md', 'wiki']);
    expect(fs.readdirSync(path.join(vault, 'wiki', 'outputs'))).toEqual(['LockIn']);
    expect(fs.readdirSync(at())).toHaveLength(3);
  });

  it('refuses a vault that is not there, and writes nothing on a dry run', () => {
    expect(() => syncToVault({ items: [item()], vault: path.join(root, 'gone'), stateFile: path.join(root, 's.json') })).toThrow(/vault/i);
    expect(sync([item()], { dryRun: true }).written).toContain('Networking/How TCP recovers.md');
    expect(fs.existsSync(at())).toBe(false);
  });
});
