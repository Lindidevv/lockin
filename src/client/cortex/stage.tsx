import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useReducedMotion } from 'motion/react';
import type { KnowledgeGraph } from '../../shared/graph';
import type { FolderWithHealth } from '../../shared/types';
import { useAuth } from '../lib/auth-context';
import { pageShown } from '../lib/page-shown';
import type { CortexEngine, Drive, ScreenTopic } from './engine';
import { GUEST_GRAPH, GUEST_TOPICS, sceneFor } from './model';

interface CortexApi {
  setTopics: (topics: FolderWithHealth[]) => void;
  focus: (id: string | null) => void;
  fire: (strength: number) => void;
  refresh: () => void;
  track: (listener: ((topics: ScreenTopic[]) => void) | null) => void;
  setGraph: (graph: KnowledgeGraph) => void;
  selectNote: (id: string | null) => void;
  hoverNote: (id: string | null) => void;
  showOnly: (ids: Set<string> | null) => void;
  pick: (x: number, y: number) => string | null;
  orbit: (dx: number, dy: number) => void;
  zoom: (factor: number) => void;
  drive: (to: Partial<Drive>) => void;
}

const EMPTY_GRAPH: KnowledgeGraph = { nodes: [], edges: [] };

const CortexContext = createContext<CortexApi | null>(null);

/**
 * One cortex for the whole site. It stays mounted while routes change, so moving between
 * screens is a move through one place. The app never waits for it: WebGL loads after the UI.
 */
export function CortexProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const { pathname } = useLocation();
  const reduce = useReducedMotion();
  const still = Boolean(reduce) || user?.theme === 'studio';
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<CortexEngine | null>(null);
  const topicsRef = useRef<FolderWithHealth[]>([]);
  const graphRef = useRef<KnowledgeGraph>(EMPTY_GRAPH);
  const noteRef = useRef<string | null>(null);
  const listenerRef = useRef<((topics: ScreenTopic[]) => void) | null>(null);
  /** The last pose a page asked for, kept because pages are usually ready before WebGL is. */
  const driveRef = useRef<{ view: string; to: Partial<Drive> } | null>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const scene = sceneFor(pathname);
  const latest = useRef({ scene, still });
  latest.current = { scene, still };

  useEffect(() => {
    let cancelled = false;
    let engine: CortexEngine | null = null;
    const onResize = () => engine?.resize();
    const onVisible = () => engine?.resume();
    const onPointer = (e: PointerEvent) => {
      if (e.pointerType === 'mouse') {
        engine?.point((e.clientX / window.innerWidth) * 2 - 1, (e.clientY / window.innerHeight) * 2 - 1);
      }
    };
    const canvas = canvasRef.current;
    const onLost = (e: Event) => {
      // Without this the browser never gives the context back.
      e.preventDefault();
      setFailed(true);
    };
    const onRestored = () => {
      // Everything on the GPU is gone, so start over on a fresh canvas.
      setFailed(false);
      setReady(false);
      setAttempt((n) => n + 1);
    };
    canvas?.addEventListener('webglcontextlost', onLost);
    canvas?.addEventListener('webglcontextrestored', onRestored);
    // It is as large as the rest of the site together, so on a slow connection the page comes first.
    void pageShown()
      .then(() => import('./engine'))
      .then(async ({ CortexEngine: Engine }) => {
        if (cancelled || !canvasRef.current) return;
        engine = new Engine(canvasRef.current, latest.current.still);
        engineRef.current = engine;
        engine.onFrame = (t) => listenerRef.current?.(t);
        engine.setTopics(topicsRef.current);
        void engine.setGraph(graphRef.current);
        window.addEventListener('resize', onResize);
        await engine.load('/cortex.bin');
        if (cancelled) return;
        setReady(true);
        engine.setScene(latest.current.scene.view, latest.current.scene.topicId);
        if (driveRef.current?.view === latest.current.scene.view) engine.drive(driveRef.current.to);
        engine.selectNote(noteRef.current);
        engine.showOnly(onlyRef.current);
        window.addEventListener('pointermove', onPointer, { passive: true });
        document.addEventListener('visibilitychange', onVisible);
      })
      .catch((err) => {
        if (cancelled) return;
        // No WebGL or no mesh: a still image stands in, and the topic list carries the data.
        window.removeEventListener('resize', onResize);
        engineRef.current?.dispose();
        engineRef.current = null;
        engine = null;
        setFailed(true);
        console.warn('Cortex view unavailable', err);
      });
    return () => {
      cancelled = true;
      canvas?.removeEventListener('webglcontextlost', onLost);
      canvas?.removeEventListener('webglcontextrestored', onRestored);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('pointermove', onPointer);
      document.removeEventListener('visibilitychange', onVisible);
      engine?.dispose();
      engineRef.current = null;
    };
  }, [attempt]);

  useEffect(() => {
    if (ready) engineRef.current?.setScene(scene.view, scene.topicId);
  }, [ready, scene.view, scene.topicId]);

  useEffect(() => {
    engineRef.current?.setStill(still);
  }, [still, ready]);

  const userId = user?.id;
  const userIdRef = useRef(userId);
  userIdRef.current = userId;
  const setTopics = useCallback((topics: FolderWithHealth[]) => {
    // A request that finishes after logout must not put someone's topics back on screen.
    if (!userIdRef.current && topics !== GUEST_TOPICS) return;
    topicsRef.current = topics;
    engineRef.current?.setTopics(topics);
  }, []);
  const focus = useCallback((id: string | null) => engineRef.current?.focus(id), []);
  const fire = useCallback((strength: number) => engineRef.current?.fire(strength), []);
  const refresh = useCallback(() => engineRef.current?.resume(), []);
  const track = useCallback((listener: ((topics: ScreenTopic[]) => void) | null) => {
    listenerRef.current = listener;
  }, []);
  const setGraph = useCallback((graph: KnowledgeGraph) => {
    if (!userIdRef.current && graph !== GUEST_GRAPH) return;
    graphRef.current = graph;
    void engineRef.current?.setGraph(graph);
  }, []);
  const onlyRef = useRef<Set<string> | null>(null);
  const showOnly = useCallback((ids: Set<string> | null) => {
    onlyRef.current = ids;
    engineRef.current?.showOnly(ids);
  }, []);
  const selectNote = useCallback((id: string | null) => {
    noteRef.current = id;
    engineRef.current?.selectNote(id);
  }, []);
  const value = useMemo(
    () => ({
      setTopics,
      focus,
      fire,
      refresh,
      track,
      setGraph,
      selectNote,
      showOnly,
      hoverNote: (id: string | null) => engineRef.current?.hoverNote(id),
      pick: (x: number, y: number) => engineRef.current?.pick(x, y) ?? null,
      orbit: (dx: number, dy: number) => engineRef.current?.orbit(dx, dy),
      zoom: (factor: number) => engineRef.current?.zoom(factor),
      drive: (to: Partial<Drive>) => {
        driveRef.current = { view: latest.current.scene.view, to };
        engineRef.current?.drive(to);
      },
    }),
    [setTopics, focus, fire, refresh, track, setGraph, selectNote, showOnly],
  );

  // A signed-out visitor sees a sample cortex, never the previous person's topics.
  useEffect(() => {
    if (!userId) {
      setTopics(GUEST_TOPICS);
      setGraph(GUEST_GRAPH);
      selectNote(null);
    } else {
      if (topicsRef.current === GUEST_TOPICS) setTopics([]);
      if (graphRef.current === GUEST_GRAPH) setGraph(EMPTY_GRAPH);
    }
  }, [userId, setTopics, setGraph, selectNote]);

  return (
    <CortexContext.Provider value={value}>
      <div className="cortex-stage" data-view={scene.view} data-ready={ready} data-failed={failed} aria-hidden="true">
        <canvas key={attempt} ref={canvasRef} />
        {failed && <img src="/cortex-still.webp" alt="" />}
      </div>
      {children}
    </CortexContext.Provider>
  );
}

export function useCortex() {
  const ctx = useContext(CortexContext);
  if (!ctx) throw new Error('useCortex must be used inside CortexProvider');
  return ctx;
}
