import { useRef } from 'react';
import { Link } from 'react-router-dom';
import { SAMPLE_GAME } from '../../shared/sample-game';
import { DecayCurveInteractive } from '../components/DecayCurveInteractive';
import { GameBoard } from '../components/GameBoard';
import { KineticButton } from '../components/KineticButton';
import { LockinWordmark } from '../components/LockinMascot';
import { Pathway, type Step } from '../components/Pathway';
import { RecalledHeading, Reveal } from '../components/Reveal';
import { VideoMorphDemo } from '../components/VideoMorphDemo';
import { useSceneScroll, type SceneStop } from '../cortex/useSceneScroll';
import { useAuth } from '../lib/auth-context';

const SCENES: Record<string, SceneStop> = {
  hero: {},
  forgetting: { turn: 0.7, zoom: 1.05, veil: 0.72 },
  known: { turn: 1.7, glass: 1, zoom: 0.74, x: 0.1 },
  video: { turn: 2.4, zoom: 1.05, veil: 0.72 },
  methods: { turn: 3.3, tilt: 0.14, zoom: 0.84, x: 0.35, veil: 0.2 },
  game: { turn: 4, zoom: 1.1, veil: 0.8 },
  questions: { turn: 4.8, zoom: 1.15, veil: 0.72 },
};

const METHODS: Step[] = [
  { key: 'guess', title: 'Guess first', by: 'Pretesting', body: 'Every lesson opens with a question you cannot answer yet. A wrong guess gives the right answer somewhere to land.' },
  { key: 'recall', title: 'Pull it back out', by: 'Active recall', body: 'You answer before you see. If cards are due, your notes ask you to recall them before you reread.' },
  { key: 'space', title: 'Wait, then repeat', by: 'Spaced repetition', body: 'Each card returns when you are close to losing it, and the gaps grow as it settles in.' },
  { key: 'mix', title: 'Mix your subjects', by: 'Interleaving', body: 'Topics alternate, so you practise choosing the right idea as well as using it.' },
  { key: 'teach', title: 'Teach it back', by: 'Feynman technique', body: 'Explain a topic in plain words. What you left out becomes what you recall next.' },
  { key: 'sure', title: 'Say how sure you are', by: 'Confidence check', body: 'Being certain and wrong is the best moment to learn. Those cards come back before you finish.' },
];

const FAQS = [
  {
    q: 'What can I learn in here?',
    a: 'Anything you can put into notes. Topics can sit under computer science, AI engineering, technology, trading, economy, or a subject of your own, and each one keeps its own memory score.',
  },
  {
    q: 'How does it know what I am about to forget?',
    a: 'Every card is scheduled with FSRS-5, an open spaced repetition algorithm. It estimates how likely you are to recall each card right now. When a topic drops below 75%, LOCKIN offers a short recovery quiz.',
  },
  {
    q: 'How does learning from a video work?',
    a: 'Paste a YouTube link, upload a clip of up to 20 MB, or paste a transcript. Gemini reads the speech and what is on screen, then adds timestamped key moments and suggested recall cards to your topic.',
  },
  {
    q: 'Will AI change my notes?',
    a: 'No. Your notes and the AI-checked reference stay side by side. The reference points out mistakes and gaps, and your own text stays as you wrote it.',
  },
  {
    q: 'What does it cost?',
    a: 'Accounts are free, with unlimited daily recall and a daily allowance of AI videos and quizzes. For more AI use you can save your own Gemini API key in Settings, where it is stored encrypted.',
  },
];

export function LandingPage() {
  const { user } = useAuth();
  const enter = user ? '/app' : '/signup';
  const rootRef = useRef<HTMLDivElement | null>(null);
  useSceneScroll(rootRef, SCENES);

  return (
    <div className="gate" ref={rootRef}>
      <a href="#main" className="skip-link">
        Skip to content
      </a>
      <header className="gate-bar">
        <LockinWordmark size="md" />
        <div>
          <Link to={user ? '/app' : '/login'} className="text-link">
            {user ? 'Open your cortex' : 'Log in'}
          </Link>
        </div>
      </header>

      <main id="main">
        <section className="gate-hero" data-scene="hero">
          <h1>Step inside your memory.</h1>
          <p>
            Everything you study becomes a living cell on this cortex. It dims as you forget and
            lights up when you recall.
          </p>
          <div className="gate-actions">
            <KineticButton to={enter} size="lg">
              {user ? 'Go in' : 'Start learning'}
            </KineticButton>
            <a href="#forgetting" className="text-link">
              See how forgetting works
            </a>
          </div>
        </section>

        <div className="gate-body">
          <section id="forgetting" className="gate-section" data-scene="forgetting">
            <RecalledHeading>Forgetting starts the moment you close the book.</RecalledHeading>
            <p>
              Answer the question. Pulling an idea back out of your head is what lifts the curve,
              far more than reading it again.
            </p>
            <Reveal>
              <DecayCurveInteractive />
            </Reveal>
          </section>

          <section className="gate-section gate-known" data-scene="known">
            <RecalledHeading>Look inside. Every note finds its neighbours.</RecalledHeading>
            <p>
              Write notes, paste summaries from ChatGPT, Claude or Gemini, or bring a whole Obsidian vault. Each note is a point
              of light, joined to the ones it mentions, and lessons are built from what is already in there.
            </p>
          </section>

          <section className="gate-section" data-scene="video">
            <RecalledHeading>Bring a lecture. Leave with memories.</RecalledHeading>
            <p>One video becomes timestamped notes, a checked reference and cards to recall.</p>
            <Reveal>
              <VideoMorphDemo />
            </Reveal>
          </section>

          <section className="gate-section gate-methods" data-scene="methods">
            <RecalledHeading>Harder on purpose, so it lasts.</RecalledHeading>
            <Pathway steps={METHODS} />
          </section>

          <section className="gate-section gate-game" data-scene="game">
            <RecalledHeading>Any system can become a game.</RecalledHeading>
            <p>Six events, a few levers, and one real chain of cause and effect. Try to keep this one alive.</p>
            <Reveal>
              <GameBoard spec={SAMPLE_GAME} />
            </Reveal>
          </section>

          <section className="gate-section gate-faq" data-scene="questions">
            <RecalledHeading>Before you go in</RecalledHeading>
            {FAQS.map((f) => (
              <details key={f.q}>
                <summary>{f.q}</summary>
                <p>{f.a}</p>
              </details>
            ))}
            <div className="gate-actions" style={{ marginTop: 40 }}>
              <KineticButton to={enter} size="lg">
                {user ? 'Go in' : 'Start learning'}
              </KineticButton>
            </div>
          </section>

          <footer className="gate-foot">
            <span>LOCKIN</span>
            <span>
              Cortical surface: fsaverage, FreeSurfer.{' '}
              <a href="/cortex-LICENSE.txt" className="text-link">
                Licence
              </a>
            </span>
          </footer>
        </div>
      </main>
    </div>
  );
}
