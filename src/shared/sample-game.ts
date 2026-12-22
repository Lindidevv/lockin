import type { GameSpec } from './game';

/** Playable without an AI key. Also the pattern shown to the model when it writes a new one. */
export const SAMPLE_GAME: GameSpec = {
  title: 'Keep the site up',
  premise:
    'You run a busy news site. Six things are about to go wrong. Keep pages fast, answers fresh and money in the bank.',
  nodes: [
    { id: 'servers', label: 'Servers', role: 'lever', what: 'How many machines share the visitors' },
    { id: 'cache', label: 'Cache time', role: 'lever', what: 'How long a stored copy of a page is reused' },
    { id: 'limit', label: 'Visitor limit', role: 'lever', what: 'How strictly extra visitors are turned away' },
    { id: 'refresh', label: 'Page refreshes', role: 'lever', what: 'How eagerly changed pages are rebuilt' },
    { id: 'traffic', label: 'Traffic', role: 'link', what: 'Visitors let in each second' },
    { id: 'load', label: 'Server load', role: 'link', what: 'Work waiting on each machine' },
    { id: 'db', label: 'Database load', role: 'link', what: 'Questions the database must answer' },
    { id: 'stale', label: 'Old copies', role: 'link', what: 'Stored pages that no longer match the truth' },
    { id: 'speed', label: 'Speed', role: 'vital', what: 'How quickly a page opens' },
    { id: 'fresh', label: 'Fresh answers', role: 'vital', what: 'How true the page is right now' },
    { id: 'budget', label: 'Budget', role: 'vital', what: 'Money left this month' },
  ],
  edges: [
    { from: 'servers', to: 'load', sign: -1, why: 'More machines split the same visitors, so each one has less to do.' },
    { from: 'servers', to: 'budget', sign: -1, why: 'Every machine is billed by the hour, busy or not.' },
    { from: 'cache', to: 'db', sign: -1, why: 'A stored copy answers the visitor without asking the database.' },
    { from: 'cache', to: 'stale', sign: 1, why: 'The longer a copy is kept, the more likely the original has changed.' },
    { from: 'limit', to: 'traffic', sign: -1, why: 'Visitors over the limit are turned away at the door.' },
    { from: 'limit', to: 'budget', sign: -1, why: 'People who are turned away see no adverts and buy nothing.' },
    { from: 'refresh', to: 'stale', sign: -1, why: 'Rebuilding a page throws the old copy out.' },
    { from: 'refresh', to: 'db', sign: 1, why: 'Rebuilding a page means asking the database again.' },
    { from: 'traffic', to: 'load', sign: 1, why: 'Every visitor is work for a server.' },
    { from: 'load', to: 'speed', sign: -1, why: 'Requests queue behind each other when a machine is busy.' },
    { from: 'db', to: 'speed', sign: -1, why: 'A page cannot open until its slowest question is answered.' },
    { from: 'stale', to: 'fresh', sign: -1, why: 'Visitors read yesterday’s version and believe it.' },
  ],
  shocks: [
    { title: 'A story goes viral', text: 'Ten times the usual visitors arrive in a minute.', node: 'traffic', delta: 1 },
    { title: 'A price was wrong', text: 'It is fixed at the source, but copies of the mistake are everywhere.', node: 'stale', delta: 1 },
    { title: 'A slow query', text: 'A new feature asks the database for far too much.', node: 'db', delta: 1 },
    { title: 'A machine dies', text: 'The others pick up its visitors.', node: 'load', delta: 1 },
    { title: 'Breaking news', text: 'The facts change every few minutes and stored pages fall behind.', node: 'stale', delta: 1 },
    { title: 'A second wave', text: 'A bigger site links to you and the crowd returns.', node: 'traffic', delta: 1 },
  ],
  idea: 'Every fix moves the problem somewhere else. Stored copies buy speed and cost truth. More machines buy speed and cost money.',
  transfer: {
    question: 'A shop prints its price list once a month so staff never have to look prices up. What is the printed list most like, and what will go wrong?',
    options: [
      'Cache time: answers are quick, but some prices will be out of date',
      'More servers: answers are quick, but the shop pays more every hour',
      'A visitor limit: fewer customers get served',
    ],
    answer: 0,
    why: 'The list is a stored copy. It saves asking every time and goes stale when the original changes.',
  },
};
