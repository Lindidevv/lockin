import type { AnatomySpec } from './anatomy';

/** Works without an AI key. Also the pattern shown to the model when it breaks down a new topic. */
export const SAMPLE_ANATOMY: AnatomySpec = {
  title: 'How a memory is kept',
  what: 'What you notice becomes a memory only after it is linked, replayed and pulled back out.',
  layout: 'loop',
  pieces: [
    { id: 'attention', name: 'Attention', machine: 'filter', job: 'Picks the few things worth noticing out of everything your senses deliver.', without: 'Nothing gets in. You can read a page and keep none of it.', hook: 'A nightclub doorman who lets in four guests and turns away a thousand.' },
    { id: 'working', name: 'Working memory', machine: 'control', job: 'Holds a handful of things for a few seconds while you think with them.', without: 'You lose the start of a sentence before you reach its end.', hook: 'A juggler with four burning torches who drops one the moment you throw a fifth.' },
    { id: 'hippocampus', name: 'Hippocampus', machine: 'join', job: 'Ties the sights, sounds and meaning of one moment into a single trace.', without: 'You keep your old memories but form no new ones about your life.', hook: 'A seahorse knotting loose ribbons into one bow.' },
    { id: 'sleep', name: 'Sleep replay', machine: 'carry', job: 'Runs the day’s traces again at night and passes them on to be stored.', without: 'Much of what you studied today is gone by the end of the week.', hook: 'A night train carrying yesterday across a dark city, again and again.' },
    { id: 'cortex', name: 'Cortex', machine: 'store', job: 'Keeps lasting knowledge as connections spread across its surface.', without: 'There is nowhere for facts, words and faces to live.', hook: 'A walnut the size of a library with a lamp in every fold.' },
    { id: 'recall', name: 'Recall', machine: 'signal', job: 'Pulls a stored trace back out, which makes it stronger and easier to find next time.', without: 'The trace fades, even if you read the page ten more times.', hook: 'A diver who beats the path to the wreck a little wider on every dive.' },
  ],
  steps: [
    { from: 'attention', to: 'working', text: 'What you notice is held in mind for a few seconds.' },
    { from: 'working', to: 'hippocampus', text: 'Thinking about it hard enough gets it tied into one trace.' },
    { from: 'hippocampus', to: 'sleep', text: 'At night the fresh trace is played back many times.' },
    { from: 'sleep', to: 'cortex', text: 'Each replay strengthens the lasting copy in the cortex.' },
    { from: 'cortex', to: 'recall', text: 'Days later a question makes you look for it.' },
    { from: 'recall', to: 'working', text: 'It comes back to mind, and storing it again makes it last longer.' },
  ],
  idea: 'Reading puts a memory in. Pulling it back out is what keeps it.',
};
