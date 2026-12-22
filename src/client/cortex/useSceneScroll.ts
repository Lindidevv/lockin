import { useEffect, type RefObject } from 'react';
import type { Drive } from './engine';
import { useCortex } from './stage';

export type SceneStop = Partial<Drive> & { veil?: number };

const REST = { turn: 0, tilt: 0, glass: 0, zoom: 1, x: 0, y: 0, veil: 0 };
type Full = typeof REST;

/** Blends between the stops either side of the middle of the screen. Exported for tests. */
export function blendStops(stops: { at: number; stop: SceneStop }[], middle: number): Full {
  const full = (s: SceneStop): Full => ({ ...REST, ...s });
  if (stops.length === 0) return { ...REST };
  if (middle <= stops[0].at) return full(stops[0].stop);
  for (let i = 1; i < stops.length; i++) {
    if (middle > stops[i].at) continue;
    const a = full(stops[i - 1].stop);
    const b = full(stops[i].stop);
    const t = (middle - stops[i - 1].at) / Math.max(1, stops[i].at - stops[i - 1].at);
    const k = t * t * (3 - 2 * t);
    return Object.fromEntries(Object.keys(REST).map((key) => {
      const name = key as keyof Full;
      return [name, a[name] + (b[name] - a[name]) * k];
    })) as Full;
  }
  return full(stops[stops.length - 1].stop);
}

/**
 * Scrolling moves the cortex. Sections marked data-scene="name" each ask for a pose, and the
 * page between two of them blends their poses. The veil darkens the scene behind long text.
 */
export function useSceneScroll(root: RefObject<HTMLElement | null>, scenes: Record<string, SceneStop>, version: unknown = 0) {
  const cortex = useCortex();
  useEffect(() => {
    let raf = 0;
    // Set on the stage alone: on the root it would restyle the whole page on every scroll.
    const stage = document.querySelector<HTMLElement>('.cortex-stage');
    const apply = () => {
      raf = 0;
      const stops = [...(root.current?.querySelectorAll<HTMLElement>('[data-scene]') ?? [])]
        .map((el) => {
          const box = el.getBoundingClientRect();
          return { at: box.top + box.height / 2, stop: scenes[el.dataset.scene ?? ''] ?? {} };
        })
        .sort((a, b) => a.at - b.at);
      const { veil: asked, ...drive } = blendStops(stops, window.innerHeight / 2);
      // A phone has no room beside the text, so the cortex stays centred and dims behind it instead.
      const narrow = window.innerWidth < 1024;
      const veil = narrow ? Math.max(asked, 0.55 * drive.glass, Math.min(0.55, Math.abs(drive.x) * 1.6)) : asked;
      cortex.drive(narrow ? { ...drive, x: 0 } : drive);
      stage?.style.setProperty('--veil', veil.toFixed(3));
    };
    const ask = () => {
      if (!raf) raf = requestAnimationFrame(apply);
    };
    ask();
    window.addEventListener('scroll', ask, { passive: true });
    window.addEventListener('resize', ask);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('scroll', ask);
      window.removeEventListener('resize', ask);
      stage?.style.removeProperty('--veil');
    };
  }, [cortex, root, scenes, version]);
}
