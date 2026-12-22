export const BRAND = {
  name: 'LOCKIN',
  tagline: 'Stop forgetting what you learn.',
  domain: 'lockin.app',
  accentLabel: 'FSRS-5 + Multimodal Video Memory OS',
} as const;

export const DOMAINS = [
  { id: 'cs', label: 'CS & College', badge: 'CS', colorToken: '--folder-cs' },
  { id: 'ai', label: 'AI Engineering', badge: 'AI', colorToken: '--folder-ai' },
  { id: 'tech', label: 'Tech & Systems', badge: 'SYS', colorToken: '--folder-tech' },
  { id: 'trading', label: 'Trading & Markets', badge: 'TRD', colorToken: '--folder-trading' },
  { id: 'economy', label: 'Economy & Macro', badge: 'ECO', colorToken: '--folder-economy' },
  { id: 'other', label: 'General & YouTube', badge: 'GEN', colorToken: '--folder-other' },
] as const;

export type DomainId = (typeof DOMAINS)[number]['id'];
export const DOMAIN_IDS = DOMAINS.map((d) => d.id) as [DomainId, ...DomainId[]];

export const PLAN_LIMITS = {
  free: { videoWatchesPerDay: 3, quizGensPerDay: 10, noteVerifyPerDay: 15, recordingsPerDay: 30, maxUploadMb: 20 },
  pro: { videoWatchesPerDay: 30, quizGensPerDay: 80, noteVerifyPerDay: 100, recordingsPerDay: 200, maxUploadMb: 20 },
  admin: { videoWatchesPerDay: 99999, quizGensPerDay: 99999, noteVerifyPerDay: 99999, recordingsPerDay: 99999, maxUploadMb: 20 },
} as const;

export type PlanTier = keyof typeof PLAN_LIMITS;
