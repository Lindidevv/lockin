import { useEffect, useRef, useState } from 'react';
import { api, ApiError } from '../lib/api';

const DAY = 86_400_000;
const today = () => {
  const d = new Date();
  return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
};
const inWords = (days: number) => (days < 0 ? 'The exam has passed.' : days === 0 ? 'The exam is today.' : `${days} ${days === 1 ? 'day' : 'days'} to go. Each day brings back a share of what would be gone by then.`);

/** When this topic is tested. Daily revision is then planned backwards from that day. */
export function ExamDate({ folderId, examAt, onChange }: { folderId: string; examAt?: number | null; onChange: (examAt: number | null) => void }) {
  const [error, setError] = useState<string | null>(null);
  const field = useRef<HTMLInputElement | null>(null);
  const saved = examAt ? new Date(examAt).toISOString().slice(0, 10) : '';
  // Set by hand, not by a key: a new field would drop the keyboard focus in the middle of typing.
  useEffect(() => {
    if (field.current && document.activeElement !== field.current) field.current.value = saved;
  }, [saved]);
  async function save(date: string | null) {
    setError(null);
    try {
      onChange((await api.setExam(folderId, date)).examAt);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'The date was not saved. Try again.');
    }
  }
  return (
    <div className="exam">
      <label htmlFor="exam-date">Exam date</label>
      <input
        id="exam-date"
        type="date"
        ref={field}
        defaultValue={saved}
        min={new Date(today()).toISOString().slice(0, 10)}
        onChange={(e) => {
          // While a year is being typed the field holds dates like 0002-03-01.
          if (e.target.validity.valid && e.target.value) void save(e.target.value);
        }}
        onBlur={(e) => {
          if (!e.target.validity.valid) setError('Pick today or a later day.');
          else if (!e.target.value && examAt != null) void save(null);
        }}
      />
      {examAt != null && (
        <button
          type="button"
          className="btn-ghost"
          onClick={() => {
            if (field.current) field.current.value = '';
            void save(null);
          }}
        >
          Remove
        </button>
      )}
      <span role="status">{examAt != null && inWords(Math.round((examAt - today()) / DAY))}</span>
      {error && (
        <p role="alert" className="mind-error">
          {error}
        </p>
      )}
    </div>
  );
}
