import { repo } from '../db/repo';
import type { AppDatabase } from './types';

/**
 * Seeds a clean, realistic starter folder for brand-new consumer accounts so
 * users immediately feel the forgetting-curve radar and drill arena on minute one.
 */
export async function seedStarterWorkspace(db: AppDatabase, userId: string): Promise<void> {
  const now = Date.now();
  const folder = await repo.createFolder(
    db,
    userId,
    {
      name: 'Algorithms & Complexity',
      domain: 'cs',
      description: 'Starter folder — add your own notes, drop a YouTube lecture, or drill right away.',
    },
    now,
  );

  await repo.upsertNote(
    db,
    userId,
    {
      folderId: folder.id,
      authorType: 'user',
      title: 'Hash Maps vs Balanced BSTs',
      contentMd: `## My Notes\n- Hash map lookup is **O(1) average**, **O(n) worst case** on hash collisions.\n- Balanced BST (Red-Black / AVL) gives **O(log n) worst-case** AND keeps keys **sorted** for range queries.\n- Use a hash map when you need fast exact lookup; use a BST/B-Tree when you need ordering, predecessor/successor, or range scans (like SQL indexes!).`,
    },
    now,
  );

  await repo.upsertNote(
    db,
    userId,
    {
      folderId: folder.id,
      authorType: 'ai_verified',
      title: 'AI-Verified Reference — Hashing & Indexing',
      contentMd: `## Core Mental Model\nHash tables trade **ordering** and **worst-case guarantees** for **O(1) amortized exact lookups**.\n\n## Interview & Hackathon Traps\n- **SQL B+ Trees vs Hash Indexes:** Relational DBs (MySQL InnoDB, Postgres) default to B+ Trees because range queries (\`BETWEEN\`, \`ORDER BY\`, prefix \`LIKE\`) fail on hash indexes.\n- **Load Factor & Rehashing:** When load factor crosses ~0.75, resizing takes O(n) in one spike, amortized O(1) across inserts.`,
    },
    now,
  );

  await repo.createCard(
    db,
    userId,
    {
      folderId: folder.id,
      cardType: 'interview',
      frontMd: 'Why do MySQL and PostgreSQL default to **B+ Trees** instead of Hash Indexes even though hash lookups are O(1)?',
      backMd: 'B+ Trees keep keys sorted and link leaf nodes sequentially, supporting range queries (`BETWEEN`, `<`, `>`), `ORDER BY`, and prefix matches in O(log n). Hash indexes only handle exact equality (`=`).',
      rubric: [
        'B+ Trees preserve sorted key order',
        'Supports range queries and ORDER BY',
        'Hash indexes only support exact equality lookups',
      ],
      status: 'active',
    },
    now - 60_000,
  );

  await repo.createCard(
    db,
    userId,
    {
      folderId: folder.id,
      cardType: 'recall',
      frontMd: 'What causes a Hash Map to degrade from **O(1)** to **O(n)**, and how does Java `HashMap` mitigate it?',
      backMd: 'Many keys colliding into the same bucket degrade lookup to O(n). Since Java 8, buckets with more than 8 colliding entries (and table capacity >= 64) treeify from a linked list into a Red-Black Tree for O(log n) worst-case lookup.',
      rubric: [
        'Hash collisions in the same bucket',
        'Java 8 converts long bucket chains into a Red-Black Tree (O(log n))',
      ],
      status: 'active',
    },
    now - 120_000,
  );
}
