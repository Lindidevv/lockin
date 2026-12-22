import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { motion, useReducedMotion } from 'motion/react';
import type { KnowledgeGraph } from '../../shared/graph';
import type { TodayPlan } from '../../shared/today';
import type { FolderWithHealth, RadarSummary } from '../../shared/types';
import { memoryState, regionOf } from '../cortex/model';
import { REGION_COLOR } from '../cortex/palette';
import { useCortex } from '../cortex/stage';
import { api } from '../lib/api';
import { Pathway, type Step } from './Pathway';
import { RecalledHeading, Reveal } from './Reveal';

/** Pages that only list other pages would win every time without teaching anything. */
const INDEX_PAGE = /\b(index|overview|log|readme)$/i;

/** Everything under the cortex on home: what to do today, what you know, and what fades next. */
export function HomeBelow({ radar, ranked, today }: { radar: RadarSummary; ranked: FolderWithHealth[]; today: TodayPlan | null }) {
  const cortex = useCortex();
  const reduce = useReducedMotion();
  const knownRef = useRef<HTMLElement | null>(null);
  const [graph, setGraph] = useState<KnowledgeGraph | null>(null);

  // The whole graph is only worth fetching once somebody scrolls towards it.
  useEffect(() => {
    const el = knownRef.current;
    if (!el) return;
    let gone = false;
    const watch = new IntersectionObserver(
      (seen) => {
        if (!seen.some((s) => s.isIntersecting)) return;
        watch.disconnect();
        api
          .graph()
          .then((g) => {
            if (gone) return;
            setGraph(g);
            cortex.setGraph(g);
          })
          .catch(() => {});
      },
      { rootMargin: '700px' },
    );
    watch.observe(el);
    return () => {
      gone = true;
      watch.disconnect();
    };
  }, [cortex]);

  const hubs = useMemo(() => (graph?.nodes ?? []).filter((n) => !INDEX_PAGE.test(n.title)).sort((a, b) => b.degree - a.degree).slice(0, 5), [graph]);
  const studied = ranked.filter((t) => memoryState(t) !== 'new');
  const fading = [...studied].sort((a, b) => a.meanRetrievability - b.meanRetrievability).slice(0, 7);
  const weakest = fading[0];
  const withCards = ranked.some((t) => t.totalCards > 0);

  const steps: Step[] = [];
  if (today && today.items.length > 0) {
    steps.push({
      key: 'today',
      title: `Revise ${today.items.length} ${today.items.length === 1 ? 'thing' : 'things'}`,
      by: 'Mixed questions, about ten minutes',
      body: (
        <Link to="/app/today" className="text-link">
          Start with what is closest to being forgotten
        </Link>
      ),
    });
  } else if (radar.dueTotal > 0) {
    steps.push({
      key: 'due',
      title: `Recall ${radar.dueTotal} ${radar.dueTotal === 1 ? 'card' : 'cards'}`,
      by: 'Spaced repetition',
      body: (
        <Link to="/app/drill" className="text-link">
          Start with what is about to go
        </Link>
      ),
    });
  }
  if (weakest) {
    steps.push({
      key: 'weak',
      title: `Explain ${weakest.name} simply`,
      by: 'Feynman technique',
      body: (
        <Link to={`/app/explain?mode=explain&folderId=${weakest.id}`} className="text-link">
          Find the gaps in your weakest topic
        </Link>
      ),
    });
  }
  steps.push({
    key: 'new',
    title: 'Understand one new thing',
    by: 'In the way that suits it best',
    body: (
      <Link to="/app/learn" className="text-link">
        Ask anything, built from your own notes
      </Link>
    ),
  });
  if (withCards && ranked.length > 1) {
    steps.push({
      key: 'mix',
      title: 'Finish mixed',
      by: 'Interleaving',
      body: (
        <Link to="/app/drill?mode=mix" className="text-link">
          Switch topics every card, so nothing runs on autopilot
        </Link>
      ),
    });
  }

  return (
    <div className="below">
      <section className="below-band" data-scene="path" aria-labelledby="path-title">
        <RecalledHeading id="path-title">Today, in this order.</RecalledHeading>
        <Pathway steps={steps} />
      </section>

      <section ref={knownRef} className="below-band below-known" data-scene="known" aria-labelledby="known-title">
        <div>
          <RecalledHeading id="known-title">Everything you know is connected in here.</RecalledHeading>
          {graph && graph.nodes.length > 0 ? (
            <Reveal>
              <p>
                {graph.nodes.length.toLocaleString('en')} notes and {graph.edges.length.toLocaleString('en')} connections. These
                tie the most together:
              </p>
              <ul className="below-hubs">
                {hubs.map((n) => (
                  <li key={n.id}>
                    <Link to={`/app/knowledge?note=${encodeURIComponent(n.id)}`}>
                      <i style={{ background: REGION_COLOR[n.domain] }} />
                      <span>{n.title}</span>
                      <b>{n.degree}</b>
                    </Link>
                  </li>
                ))}
              </ul>
            </Reveal>
          ) : (
            <p>
              {graph ? 'Your notes will appear as points of light. Write or paste one in any topic to begin.' : 'Every note is a point of light, and every link between two notes is a fibre.'}
            </p>
          )}
          <Link to="/app/knowledge" className="btn-lime">
            Go inside
          </Link>
        </div>
      </section>

      {fading.length > 0 && (
        <section className="below-band" data-scene="fading" aria-labelledby="fading-title">
          <RecalledHeading id="fading-title">What fades next.</RecalledHeading>
          <p>The mark is 75%. Below it, a topic is worth a recovery session.</p>
          <ol className="below-fading">
            {fading.map((t, i) => (
              <li key={t.id}>
                <Link to={`/app/folders/${t.id}`}>
                  <span>{t.name}</span>
                  <b>{t.meanRetrievability}%</b>
                  <span className="below-bar" aria-hidden="true">
                    <motion.i
                      style={{ background: REGION_COLOR[regionOf(t.domain)], width: `${t.meanRetrievability}%` }}
                      initial={reduce ? false : { scaleX: 0 }}
                      whileInView={{ scaleX: 1 }}
                      viewport={{ once: true, amount: 0.6 }}
                      transition={{ duration: 1.1, delay: i * 0.07, ease: [0.23, 1, 0.32, 1] }}
                    />
                  </span>
                </Link>
              </li>
            ))}
          </ol>
        </section>
      )}
    </div>
  );
}
