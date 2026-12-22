import { useMemo, useRef, useState, type FormEvent } from 'react';
import { useReducedMotion } from 'motion/react';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import { answerRebuild, clue, cutOff, MACHINE_LOOKS, MACHINE_MEANS, startRebuild, type AnatomySpec, type Rebuild } from '../../shared/anatomy';
import { Figure } from '../anatomy/Figure';
import { useCortex } from '../cortex/stage';
import { useAuth } from '../lib/auth-context';

const MODES = [
  { id: 'look', label: 'Look inside' },
  { id: 'run', label: 'Run it' },
  { id: 'break', label: 'Take a piece out' },
  { id: 'rebuild', label: 'Rebuild it' },
] as const;
type Mode = (typeof MODES)[number]['id'];

const shuffled = (ids: string[]) =>
  ids
    .map((id) => [Math.random(), id] as const)
    .sort((a, b) => a[0] - b[0])
    .map(([, id]) => id);

interface Props {
  spec: AnatomySpec;
  /** Makes a new breakdown of one piece. Left out where there is no AI to ask. */
  onInside?: (name: string) => void;
  busy?: boolean;
  /** Called with the pieces that were missed, once it has been rebuilt. */
  onRebuilt: (missed: string[]) => void;
}

/** A topic as a machine you can look into, run, break and put back together from memory. */
export function AnatomyBoard({ spec, onInside, busy, onRebuilt }: Props) {
  const reduce = useReducedMotion();
  const { user } = useAuth();
  const cortex = useCortex();
  const still = Boolean(reduce) || user?.theme === 'studio';
  const [mode, setMode] = useState<Mode>('look');
  const [picked, setPicked] = useState<string | null>(null);
  const [step, setStep] = useState(0);
  const [broken, setBroken] = useState(false);
  const [build, setBuild] = useState<Rebuild | null>(null);
  const [typed, setTyped] = useState('');
  const [said, setSaid] = useState<{ right: boolean; id: string; phase: Rebuild['phase'] } | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const piece = (id: string | null | undefined) => spec.pieces.find((p) => p.id === id);
  const now = piece(picked);
  const dead = useMemo(() => (mode === 'break' && broken && picked ? cutOff(spec, picked) : []), [mode, broken, picked, spec]);
  const asked = build && build.phase !== 'done' ? build.queue[0] : null;

  function go(next: Mode) {
    setMode(next);
    setPicked(null);
    setStep(0);
    setBroken(false);
    setSaid(null);
    setTyped('');
    setBuild(next === 'rebuild' ? startRebuild(shuffled(spec.pieces.map((p) => p.id))) : null);
  }

  function reply(value: string) {
    if (!build || !asked) return;
    const { right, next } = answerRebuild(spec, build, value);
    setSaid({ right, id: asked, phase: build.phase });
    setBuild(next);
    setTyped('');
    cortex.fire(right ? 0.9 : 0.2);
    if (next.phase === 'done') onRebuilt(next.missed);
    else if (next.phase === 'name') window.setTimeout(() => inputRef.current?.focus());
  }

  function pick(id: string) {
    if (mode === 'rebuild') {
      if (build?.phase === 'place') reply(id);
      return;
    }
    if (mode === 'run') {
      const at = spec.steps.findIndex((s) => s.from === id);
      if (at >= 0) setStep(at);
      return;
    }
    setBroken(false);
    setPicked((was) => (was === id && mode === 'look' ? null : id));
  }

  // While names are being recalled, a name can be read once it has been given.
  const named = useMemo(() => {
    if (!build || build.phase === 'done') return undefined;
    return new Set(build.phase === 'place' ? [] : build.order.filter((id) => !build.queue.includes(id)));
  }, [build]);
  const placed = build ? build.order.length - build.queue.length : 0;
  const current = spec.steps[step];
  const missed = (build?.missed ?? []).map((id) => piece(id)?.name).filter(Boolean);

  return (
    <section className="anat" aria-label={spec.title}>
      <div className="anat-modes" role="group" aria-label="What to do with it">
        {MODES.map((m) => (
          <button key={m.id} type="button" aria-pressed={mode === m.id} onClick={() => go(m.id)}>
            {m.label}
          </button>
        ))}
      </div>

      <Figure
        spec={spec}
        still={still}
        picked={mode === 'rebuild' ? (build?.phase === 'name' ? asked : null) : picked}
        removed={mode === 'break' && broken ? picked : null}
        dead={dead}
        step={mode === 'run' ? step : null}
        named={named}
        hiddenName={(id) => {
          const m = piece(id)!.machine;
          return `Piece ${spec.pieces.findIndex((p) => p.id === id) + 1}, ${MACHINE_LOOKS[m]}`;
        }}
        onPick={pick}
      />
      {!named && (
        <ol className="anat-list" aria-hidden="true">
          {spec.pieces.map((p) => (
            <li key={p.id} data-on={p.id === picked} data-dead={dead.includes(p.id)}>
              {p.name}
            </li>
          ))}
        </ol>
      )}

      <div className="anat-panel" aria-live="polite">
        {mode === 'look' &&
          (now ? (
            <>
              <h2>{now.name}</h2>
              <p className="anat-looks">
                Built as {MACHINE_LOOKS[now.machine]}, because it {MACHINE_MEANS[now.machine]}.
              </p>
              <dl>
                <div>
                  <dt>Its job</dt>
                  <dd>{now.job}</dd>
                </div>
                <div>
                  <dt>Without it</dt>
                  <dd>{now.without}</dd>
                </div>
                {now.hook && (
                  <div>
                    <dt>Picture this</dt>
                    <dd>{now.hook} Close your eyes and see it for a moment.</dd>
                  </div>
                )}
              </dl>
              {onInside && (
                <button type="button" className="btn-ghost" disabled={busy} onClick={() => onInside(now.name)}>
                  {busy ? 'Opening it up…' : 'Break this piece down too'}
                </button>
              )}
            </>
          ) : (
            <>
              <h2>{spec.pieces.length} pieces</h2>
              <p>{spec.what}</p>
              <p>Pick a piece. Its shape tells you its job: a gate lets things in, a store keeps them, an engine drives the rest.</p>
            </>
          ))}

        {mode === 'run' && current && (
          <>
            <h2>
              {piece(current.from)?.name} to {piece(current.to)?.name}
            </h2>
            <p className="anat-looks">
              Step {step + 1} of {spec.steps.length}
            </p>
            <p>{current.text}</p>
            <div className="ask-actions">
              <button type="button" className="btn-ghost" disabled={step === 0} onClick={() => setStep((s) => s - 1)}>
                <ArrowLeft size={16} /> Back
              </button>
              {step < spec.steps.length - 1 ? (
                <button type="button" className="btn-lime" onClick={() => setStep((s) => s + 1)}>
                  Next step <ArrowRight size={16} />
                </button>
              ) : (
                <button type="button" className="btn-lime" onClick={() => go('rebuild')}>
                  Now rebuild it
                </button>
              )}
            </div>
          </>
        )}

        {mode === 'break' &&
          (!now ? (
            <>
              <h2>Which piece could it live without?</h2>
              <p>Choose one to pull out. You learn what a part is for fastest when it is missing.</p>
            </>
          ) : !broken ? (
            <>
              <h2>Say what breaks</h2>
              <p>Before you take out {now.name}, say out loud what stops working. Then check.</p>
              <button type="button" className="btn-lime" onClick={() => setBroken(true)}>
                Take it out
              </button>
            </>
          ) : (
            <>
              <h2>Without {now.name}</h2>
              <p>{now.without}</p>
              <p>
                {dead.length > 0
                  ? `Nothing reaches ${dead.map((id) => piece(id)?.name).join(', ')} any more.`
                  : 'The other pieces can still be reached, but the job it did is not done.'}
              </p>
              <button type="button" className="btn-ghost" onClick={() => setBroken(false)}>
                Put it back
              </button>
            </>
          ))}

        {mode === 'rebuild' && build && (
          <>
            {said && (
              <p className="anat-said" data-right={said.right}>
                {said.right
                  ? `Yes. ${said.phase === 'place' && build.phase === 'place' ? 'That is the one.' : `${piece(said.id)?.name}.`}`
                  : said.phase === 'place'
                    ? `Not that one. It is ${MACHINE_LOOKS[piece(said.id)!.machine]}, piece ${spec.pieces.findIndex((p) => p.id === said.id) + 1}. It comes back before the end.`
                    : `It is called ${piece(said.id)?.name}. It comes back before the end.`}
              </p>
            )}
            {build.phase === 'place' && (
              <>
                <h2>Which piece does this?</h2>
                <p className="anat-looks">
                  Place {placed + 1} of {build.order.length}
                </p>
                <p>{clue(piece(asked)!)}</p>
              </>
            )}
            {build.phase === 'name' && (
              <form
                onSubmit={(e: FormEvent) => {
                  e.preventDefault();
                  if (typed.trim()) reply(typed);
                }}
              >
                <h2>
                  <label htmlFor="anat-name">What is the lit piece called?</label>
                </h2>
                <p className="anat-looks">
                  Name {placed + 1} of {build.order.length}
                </p>
                <p>{clue(piece(asked)!)}</p>
                <div className="ask-actions">
                  <input ref={inputRef} id="anat-name" value={typed} maxLength={60} autoComplete="off" autoCapitalize="off" spellCheck={false} onChange={(e) => setTyped(e.target.value)} />
                  <button type="submit" className="btn-lime" disabled={!typed.trim()}>
                    Check
                  </button>
                  <button type="button" className="btn-ghost" onClick={() => reply('')}>
                    I forgot
                  </button>
                </div>
              </form>
            )}
            {build.phase === 'done' && (
              <>
                <h2>{missed.length === 0 ? 'Rebuilt without a miss.' : 'It is back together.'}</h2>
                <p>
                  {missed.length === 0
                    ? 'You pulled every place and every name out of your own head.'
                    : `Worth another look: ${missed.join(', ')}. Their cards are at the top of the list below.`}
                </p>
                {spec.idea && <p className="anat-idea">{spec.idea}</p>}
                <button type="button" className="btn-ghost" onClick={() => go('rebuild')}>
                  Rebuild it again
                </button>
              </>
            )}
          </>
        )}
      </div>
    </section>
  );
}
