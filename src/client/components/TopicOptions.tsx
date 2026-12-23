import { categoryOf } from '../../shared/naming';

interface Topic {
  id: string;
  name: string;
  domain: string;
  category?: string;
}

/** Topics for a select, under the category each belongs to. */
export function TopicOptions({ topics }: { topics: Topic[] }) {
  const groups = new Map<string, Topic[]>();
  for (const t of topics) groups.set(categoryOf(t), [...(groups.get(categoryOf(t)) ?? []), t]);
  return [...groups].sort(([a], [b]) => a.localeCompare(b)).map(([category, inside]) => (
    <optgroup key={category} label={category}>
      {inside.map((t) => (
        <option key={t.id} value={t.id}>
          {t.name}
        </option>
      ))}
    </optgroup>
  ));
}
