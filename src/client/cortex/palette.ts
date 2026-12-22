import type { DomainId } from '../../shared/brand';

/** Fluorophore hues from "Brainbow" microscopy, where neighbouring neurons are dyed to tell them apart. */
export const REGION_COLOR: Record<DomainId, string> = {
  cs: '#ff7a5c',
  ai: '#5fd6dc',
  tech: '#f4c04e',
  trading: '#8fdc7c',
  economy: '#ff8fb8',
  other: '#f1dcc0',
};
