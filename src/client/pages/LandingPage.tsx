import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import Lenis from 'lenis';
import { motion, useReducedMotion, useScroll, useTransform } from 'motion/react';
import { Flame, Rocket, Sparkles, Trophy, Zap } from 'lucide-react';
import { BRAND } from '../../shared/brand';
import { DecayCurveInteractive } from '../components/DecayCurveInteractive';
import { HeroFanDeck } from '../components/HeroFanDeck';
import { KineticButton } from '../components/KineticButton';
import { LockinMascot, LockinWordmark, ScallopBurst } from '../components/LockinMascot';
import { ScallopFaqSection } from '../components/ScallopFaqSection';
import { ScallopSealsSection } from '../components/ScallopSealsSection';
import { StackingFoldersSection } from '../components/StackingFoldersSection';
import { StickerDeskPlayground } from '../components/StickerDeskPlayground';
import { VideoMorphDemo } from '../components/VideoMorphDemo';
import { useAuth } from '../lib/auth-context';

const MARQUEE_TOPICS = [
  'ALGORITHMS & BIG-O',
  'TRANSFORMERS & RAG',
  'MYSQL B+ TREES',
  'YOUTUBE AI WATCHER',
  'ICT MARKET STRUCTURE',
  'TCP/IP NETWORKING',
  'DISCRETE STRUCTURES',
  'AGENTIC WORKFLOWS',
  'MACRO ECONOMICS',
  'HACKATHON SPRINT PREP',
  'JAVA · JS · PHP · SQL',
  'FSRS-5 MEMORY MATH',
];

function BiteCornerCutout() {
  return (
    <svg
      viewBox="0 0 110 110"
      width="96"
      height="96"
      className="absolute -top-1 -right-1 pointer-events-none"
      aria-hidden="true"
    >
      <path
        d="M110 0 L110 104 Q92 98 86 84 Q70 86 62 72 Q46 72 40 56 Q26 50 24 34 Q10 26 8 10 Q4 4 0 0 Z"
        fill="var(--paper)"
      />
    </svg>
  );
}

export function LandingPage() {
  const { user } = useAuth();
  const reduce = useReducedMotion();
  const ctaTo = user ? '/app' : '/signup';

  const [showCurtain, setShowCurtain] = useState(() => {
    if (typeof window === 'undefined') return false;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return false;
    return !sessionStorage.getItem('lockin_curtain_seen');
  });

  // Scroll-scrubbed refs for statement stage, bite cards & footer parallax
  const stageRef = useRef<HTMLElement | null>(null);
  const { scrollYProgress: stageProgress } = useScroll({
    target: stageRef,
    offset: ['start end', 'center center'],
  });
  const stageScale = useTransform(stageProgress, [0, 1], [reduce ? 1 : 0.91, 1]);
  const stageY = useTransform(stageProgress, [0, 1], [reduce ? 0 : 44, 0]);
  const stickerRotate = useTransform(stageProgress, [0, 1], [reduce ? -2.5 : -9, -2.5]);

  const biteRef = useRef<HTMLElement | null>(null);
  const { scrollYProgress: biteProgress } = useScroll({
    target: biteRef,
    offset: ['start end', 'center center'],
  });
  const leftBiteRot = useTransform(biteProgress, [0, 1], [reduce ? 0 : -4.5, 0]);
  const rightBiteRot = useTransform(biteProgress, [0, 1], [reduce ? 0 : 4.5, 0]);

  const footerRef = useRef<HTMLElement | null>(null);
  const { scrollYProgress: footerProgress } = useScroll({
    target: footerRef,
    offset: ['start end', 'end end'],
  });
  const floatLeftY = useTransform(footerProgress, [0, 1], [reduce ? 0 : 42, reduce ? 0 : -14]);
  const floatRightY = useTransform(footerProgress, [0, 1], [reduce ? 0 : 54, reduce ? 0 : -20]);

  useEffect(() => {
    if (!showCurtain) return;
    sessionStorage.setItem('lockin_curtain_seen', '1');
    const timer = window.setTimeout(() => setShowCurtain(false), 780);
    return () => window.clearTimeout(timer);
  }, [showCurtain]);

  // Smooth inertia scroll strictly on public marketing landing page
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const lenis = new Lenis({ lerp: 0.1, smoothWheel: true });
    let rafId = 0;
    const raf = (time: number) => {
      lenis.raf(time);
      rafId = requestAnimationFrame(raf);
    };
    rafId = requestAnimationFrame(raf);
    return () => {
      cancelAnimationFrame(rafId);
      lenis.destroy();
    };
  }, []);

  return (
    <div className="min-h-screen bg-[var(--paper)] text-[var(--ink)]">
      {/* First-Visit Split-Curtain Reveal (Krackerz-style entrance, GPU transform) */}
      {showCurtain && (
        <div
          aria-hidden="true"
          className="fixed inset-0 z-50 pointer-events-none flex flex-col"
        >
          <div
            className="flex-1 bg-[var(--oxblood)] flex items-end justify-center pb-5"
            style={{ animation: 'curtainSplitTop 580ms var(--ease-out) 140ms forwards' }}
          >
            <div className="flex items-center gap-3">
              <LockinMascot size={52} interactive={false} />
              <LockinWordmark size="lg" light />
            </div>
          </div>
          <div
            className="flex-1 bg-[var(--vermilion)]"
            style={{ animation: 'curtainSplitBottom 580ms var(--ease-out) 140ms forwards' }}
          />
        </div>
      )}

      {/* Floating Krackerz-Style Pill Navigation Bar */}
      <header className="sticky top-0 z-40 py-3.5 px-4 sm:px-6 pointer-events-none">
        <div className="max-w-6xl mx-auto flex items-center justify-between gap-3">
          <Link
            to="/"
            className="pointer-events-auto inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-[var(--paper)]/90 backdrop-blur-md border border-[var(--border-soft)] shadow-[var(--shadow-card)]"
          >
            <LockinWordmark size="md" />
          </Link>

          <div className="pointer-events-auto flex items-center gap-2 p-1.5 rounded-2xl border-2 border-[var(--border-ink)] bg-[var(--paper-pure)]/95 backdrop-blur-md shadow-[var(--shadow-pill-nav)]">
            <nav className="hidden md:flex items-center gap-0.5 pl-1.5">
              <a
                href="#features"
                className="px-3.5 py-1.5 text-sm font-semibold text-[var(--ink)] hover:bg-[var(--sand)] rounded-xl transition-colors"
              >
                Features
              </a>
              <a
                href="#workflow"
                className="px-3.5 py-1.5 text-sm font-semibold text-[var(--ink)] hover:bg-[var(--sand)] rounded-xl transition-colors"
              >
                Pipeline
              </a>
              <a
                href="#stack"
                className="px-3.5 py-1.5 text-sm font-semibold text-[var(--ink)] hover:bg-[var(--sand)] rounded-xl transition-colors"
              >
                Stack
              </a>
              <a
                href="#faq"
                className="px-3.5 py-1.5 text-sm font-semibold text-[var(--ink)] hover:bg-[var(--sand)] rounded-xl transition-colors"
              >
                FAQ
              </a>
            </nav>

            {!user && (
              <Link
                to="/login"
                className="text-xs sm:text-sm font-semibold text-[var(--ink)] px-2.5 sm:px-3 py-1.5 rounded-xl hover:bg-[var(--sand)] transition-colors whitespace-nowrap"
              >
                Log in
              </Link>
            )}

            <KineticButton to={ctaTo} size="sm">
              {user ? 'Open Radar' : 'Start Free'}
            </KineticButton>
          </div>
        </div>
      </header>

      {/* HERO SECTION: Expressive Display + Script + Inline Mascot + 6-Card Fan Deck */}
      <section className="relative pt-6 pb-10 sm:pt-10 sm:pb-16 overflow-hidden">
        {/* Soft Architectural Cloud Halo Behind Hero Type */}
        <svg
          viewBox="0 0 1440 420"
          preserveAspectRatio="none"
          className="absolute top-0 left-0 right-0 w-full h-[380px] sm:h-[440px] pointer-events-none"
          aria-hidden="true"
        >
          <path
            d="M0 0 H1440 V120 C1340 240 1220 210 1120 270 C990 350 860 320 720 340 C580 320 450 350 320 270 C220 210 100 240 0 120 Z"
            fill="var(--paper-pure)"
          />
        </svg>

        <div className="relative z-10 max-w-5xl mx-auto px-4 sm:px-6 text-center">
          {/* Top Kinetic Pill Badge with Spinning Starburst Seal */}
          <motion.div
            initial={reduce ? false : { opacity: 0, y: -14, scale: 0.94 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ duration: 0.45, ease: [0.23, 1, 0.32, 1] }}
            className="inline-flex items-center gap-2.5 pl-1.5 pr-4 py-1 rounded-full bg-[var(--ink)] text-[var(--lime)] border-2 border-[var(--border-ink)] shadow-[var(--shadow-card)] mb-6"
          >
            <span className="animate-slow-spin inline-flex">
              <ScallopBurst size={26} fill="var(--lime)" stroke="var(--ink)">
                <Trophy size={13} color="var(--ink)" strokeWidth={2.6} />
              </ScallopBurst>
            </span>
            <span className="text-xs font-bold">
              FSRS-5 Memory Engine · Gemini Video Watcher
            </span>
          </motion.div>

          {/* Giant 3-Line Poster Headline with Inline Animated Latch Mascot */}
          <motion.h1
            initial={reduce ? false : { opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.55, delay: 0.06, ease: [0.23, 1, 0.32, 1] }}
            className="font-display text-[2.65rem] sm:text-6xl lg:text-[4.65rem] leading-[0.98] text-[var(--ink)] mb-6"
          >
            <span className="block">FOR EVERYTHING</span>
            <span className="inline-flex flex-wrap items-center justify-center gap-x-3 gap-y-1 my-1">
              <LockinMascot size={66} className="-my-2" />
              <span>YOU</span>
              <span className="font-script text-5xl sm:text-7xl lg:text-[5.4rem] font-normal text-[var(--vermilion)] px-1 leading-[0.85]">
                actually
              </span>
              <span>NEED</span>
            </span>
            <span className="block">TO REMEMBER.</span>
          </motion.h1>

          <motion.p
            initial={reduce ? false : { opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, delay: 0.14, ease: [0.23, 1, 0.32, 1] }}
            className="text-base sm:text-lg text-[var(--ink-muted)] max-w-2xl mx-auto mb-7 leading-relaxed"
          >
            Drop your CS coursework, AI engineering papers, trading notes, and YouTube lectures.
            AI watches the videos, verifies your notes, and locks every concept into permanent
            recall before you forget.
          </motion.p>

          <motion.div
            initial={reduce ? false : { opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.48, delay: 0.2, ease: [0.23, 1, 0.32, 1] }}
            className="flex flex-wrap items-center justify-center gap-3.5 mb-6"
          >
            <KineticButton to={ctaTo} size="lg">
              {user ? 'Open My Radar' : 'Start Free Workspace'}
            </KineticButton>
            <a href="#live-curve" className="btn-ghost text-sm px-5 py-3 font-semibold whitespace-nowrap">
              <Flame size={16} className="text-[var(--vermilion)]" />
              Try live curve
            </a>
          </motion.div>
        </div>

        {/* Krackerz-Style Scroll-Scrubbed 6-Card Fan Deck */}
        <HeroFanDeck />
      </section>

      {/* Infinite Kinetic Marquee Ticker */}
      <div className="border-y-2 border-[var(--border-ink)] bg-[var(--ink)] text-[var(--lime)] py-3 overflow-hidden select-none">
        <div className="animate-marquee">
          {[0, 1].map((dup) => (
            <div key={dup} className="flex items-center gap-6 pr-6 shrink-0">
              {MARQUEE_TOPICS.map((topic) => (
                <span
                  key={`${dup}-${topic}`}
                  className="inline-flex items-center gap-4 font-display text-sm sm:text-base whitespace-nowrap"
                >
                  <span>{topic}</span>
                  <Zap size={14} fill="currentColor" className="text-[var(--vermilion-bright)]" />
                </span>
              ))}
            </div>
          ))}
        </div>
      </div>

      {/* SCROLL-ZOOM STATEMENT + LIVE INTERACTIVE FORGETTING CURVE STAGE */}
      <section ref={stageRef} id="live-curve" className="py-20 sm:py-28 bg-[var(--paper)]">
        <div className="max-w-5xl mx-auto px-4 sm:px-6">
          <div className="text-center max-w-3xl mx-auto mb-10 sm:mb-12">
            <h2 className="font-display text-4xl sm:text-5xl lg:text-6xl leading-[1.03] text-[var(--ink)]">
              PASSIVE NOTES FADE.{' '}
              <motion.span
                style={{ rotate: stickerRotate }}
                className="sticker-lime inline-block mt-2"
              >
                ACTIVE RECALL STAYS
              </motion.span>
            </h2>
            <p className="text-sm sm:text-base text-[var(--ink-muted)] mt-5 max-w-xl mx-auto">
              Test the engine right here. Click the correct answer below and watch FSRS-5 snap the
              decaying curve back to full recall.
            </p>
          </div>

          <motion.div
            style={{ scale: stageScale, y: stageY }}
            className="max-w-3xl mx-auto will-change-transform"
          >
            <DecayCurveInteractive />
          </motion.div>
        </div>
      </section>

      {/* TWO BITE-CORNER CONTRAST STATEMENT CARDS (Krackerz Signature Layout) */}
      <section ref={biteRef} className="pb-24 sm:pb-28 bg-[var(--paper)]">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 grid grid-cols-1 md:grid-cols-2 gap-6 sm:gap-8">
          <motion.article
            style={{ rotate: leftBiteRot }}
            className="relative rounded-[28px] bg-[var(--vermilion)] text-[var(--paper-pure)] p-8 sm:p-11 overflow-hidden shadow-[var(--shadow-lift)] border-2 border-[var(--border-ink)]"
          >
            <BiteCornerCutout />
            <h3 className="font-display text-3xl sm:text-4xl leading-[1.04] mb-4 max-w-sm">
              BEYOND PASSIVE{' '}
              <span className="font-script text-5xl sm:text-6xl font-normal text-[var(--lime)] block mt-1">
                note-taking
              </span>
            </h3>
            <p className="text-sm sm:text-base text-white/90 leading-relaxed max-w-md">
              Saving 100 YouTube links and Notion pages feels productive, until exam week or a
              technical screen hits. LOCKIN converts every folder into active recall drills you
              actually retain.
            </p>
          </motion.article>

          <motion.article
            style={{ rotate: rightBiteRot }}
            className="relative rounded-[28px] bg-[var(--cobalt)] text-[var(--paper-pure)] p-8 sm:p-11 overflow-hidden shadow-[var(--shadow-lift)] border-2 border-[var(--border-ink)]"
          >
            <BiteCornerCutout />
            <h3 className="font-display text-3xl sm:text-4xl leading-[1.04] mb-4 max-w-sm">
              THE{' '}
              <span className="font-script text-5xl sm:text-6xl font-normal text-[var(--lime)] px-1">
                industry
              </span>{' '}
              DOESN’T WAIT
            </h3>
            <p className="text-sm sm:text-base text-white/90 leading-relaxed max-w-md">
              AI engineering, algorithms, databases, and markets evolve weekly. Learn new tools
              faster, verify your mental models with Gemini, and walk into interviews & hackathons
              sharp.
            </p>
          </motion.article>
        </div>
      </section>

      {/* CROWN JEWEL: STICKY STACKING FOLDER-TAB CARDS */}
      <StackingFoldersSection ctaTo={ctaTo} />

      {/* DEEP OXBLOOD SCALLOPED-ROSETTE REALITY BAND */}
      <ScallopSealsSection ctaTo={ctaTo} />

      {/* INTERACTIVE VIDEO-TO-FOLDER PIPELINE */}
      <section id="workflow" className="py-20 sm:py-28 bg-[var(--paper)]">
        <div className="max-w-5xl mx-auto px-4 sm:px-6">
          <div className="text-center max-w-2xl mx-auto mb-10">
            <h2 className="font-display text-3xl sm:text-5xl leading-[1.04] text-[var(--ink)] mb-3">
              FROM A 40-MINUTE VIDEO TO{' '}
              <span className="font-script text-5xl sm:text-6xl font-normal text-[var(--vermilion)]">
                permanent
              </span>{' '}
              RECALL
            </h2>
            <p className="text-[var(--ink-muted)]">
              Click each stage to inspect how LOCKIN links every YouTube timestamp, verified note,
              and FSRS recovery quiz.
            </p>
          </div>
          <VideoMorphDemo />
        </div>
      </section>

      {/* INTERACTIVE DRAGGABLE STICKER DESK PLAYGROUND */}
      <StickerDeskPlayground ctaTo={ctaTo} />

      {/* ANIMATED SCALLOPED-STAR FAQ ACCORDION */}
      <ScallopFaqSection />

      {/* DEEP OXBLOOD CLOUD-CREST MAST FOOTER WITH FLOATING PARALLAX STICKERS */}
      <footer
        ref={footerRef}
        className="relative bg-[var(--paper)] pt-20 sm:pt-28 overflow-hidden"
      >
        {/* Dramatic Multi-Bump Cloud Crest SVG */}
        <svg
          viewBox="0 0 1440 210"
          preserveAspectRatio="none"
          className="block w-full h-28 sm:h-44 -mb-1"
          aria-hidden="true"
        >
          <path
            d="M0 210 L0 120 Q120 40 260 95 Q420 15 600 72 Q740 0 900 72 Q1080 15 1230 92 Q1350 45 1440 105 L1440 210 Z"
            fill="var(--oxblood)"
          />
        </svg>

        <div className="relative bg-[var(--oxblood)] text-[var(--paper-pure)] pb-14 pt-4">
          {/* Scroll-Parallax Floating Die-Cut Stickers */}
          <motion.div
            style={{ y: floatLeftY }}
            className="hidden md:flex absolute left-[8%] top-0 -rotate-12 items-center gap-2 px-4 py-2 rounded-2xl border-3 border-[var(--paper-pure)] bg-[var(--lime)] text-[var(--ink)] font-display text-sm shadow-[var(--shadow-sticker)]"
            aria-hidden="true"
          >
            <Zap size={16} fill="currentColor" />
            99% RETENTION
          </motion.div>

          <motion.div
            style={{ y: floatRightY }}
            className="hidden md:flex absolute right-[9%] top-6 rotate-12 items-center gap-2 px-4 py-2 rounded-2xl border-3 border-[var(--paper-pure)] bg-[var(--vermilion)] text-[var(--paper-pure)] font-display text-sm shadow-[var(--shadow-sticker)]"
            aria-hidden="true"
          >
            <Rocket size={16} />
            SHIP & GET HIRED
          </motion.div>

          <div className="max-w-5xl mx-auto px-4 sm:px-6 text-center">
            <h2 className="font-display text-4xl sm:text-6xl leading-[1.03] mb-6">
              BE THE{' '}
              <span className="font-script text-5xl sm:text-7xl font-normal text-[var(--lime)] px-1">
                first
              </span>{' '}
              <br className="hidden sm:inline" />
              TO{' '}
              <span className="sticker-lime inline-block mt-2">LOCK IT IN</span>
            </h2>

            <p className="text-sm sm:text-base text-white/80 max-w-lg mx-auto mb-8">
              Free accounts include FSRS-5 daily drills, dual-layer folders, daily Gemini video
              watches, and optional encrypted Bring-Your-Own-Key unlimited mode.
            </p>

            <div className="mb-16">
              <KineticButton to={ctaTo} size="lg">
                {user ? 'Open Dashboard' : 'Launch LOCKIN Free'}
              </KineticButton>
            </div>

            <div className="pt-8 border-t border-white/15 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-white/70">
              <div className="flex items-center gap-3">
                <LockinWordmark size="sm" light />
                <span className="hidden sm:inline text-white/40">·</span>
                <span>{BRAND.tagline}</span>
              </div>
              <div className="flex flex-wrap items-center gap-5">
                <a href="#features" className="hover:text-white transition-colors">
                  Features
                </a>
                <a href="#workflow" className="hover:text-white transition-colors">
                  Pipeline
                </a>
                <a href="#stack" className="hover:text-white transition-colors">
                  Stack
                </a>
                <a href="#faq" className="hover:text-white transition-colors">
                  FAQ
                </a>
                <Link to="/login" className="hover:text-white transition-colors">
                  Log in
                </Link>
                <Link to="/signup" className="hover:text-white transition-colors">
                  Sign up
                </Link>
              </div>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}
