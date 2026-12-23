# LOCKIN design

**Idea:** the site is the inside of your memory. You enter it for one reason: to learn and revise.
**World:** the colours behind closed eyelids, and Brainbow microscopy, where neighbouring neurons are dyed so they can be told apart.
**Seed:** none (pinned by the owner: "memory themed and neurons and cortexes", "a new dimension").

## The cortex is data

- One WebGL cortex (`src/client/cortex/`) sits behind every route. Changing route moves the camera.
- The surface is real: fsaverage5 pial surface, baked by `tools/bake-cortex.mjs` into `public/cortex.bin`. Its licence must ship with it (`public/cortex-LICENSE.txt`).
- One topic is one neuron, on its domain's region. Glow is retention, with a floor of 0.3 so neglect never looks dead. More cards, more dendrites. Unreviewed topics are "New", never "forgotten".
- Rating a card sends an impulse down the dendrites. Better recall, brighter impulse.
- Notes are a second layer inside the same brain. On the knowledge page and in the scroll scenes the tissue turns to glass and every note becomes a point, joined by the links between them (`cortex/knowledge.ts`).
- Scrolling the landing page and home drives the camera through scenes (`cortex/useSceneScroll.ts`). Each scene shows something real: a topic, the notes, the reviews ahead.
- Exact numbers always live in the topic list. The list is the accessible version and works without WebGL.

## Learning is something you do

- A breakdown is a machine (`src/client/anatomy/`): each piece is drawn as what it does, such as a gate, a store or an engine. You look inside it, run it, take a piece out, then rebuild it from memory.
- The figure is drawn with the `--anatomy-*` variables in `realm.css`: plum solids, one amber accent for the piece in question. Nothing in it is decoration: a moving part means that piece is working.
- A game asks for a prediction before every move, and always says why, for the net effect the player saw.
- The tutor recommends, the student decides. Every way to learn stays available, with the reason for its rank in one line.
- A guided lesson is one page with steps. Pieces are built in the background and appear when ready, so there is always something to start on.
- Revision never asks the same kind of question twice in a row when it can help it. Recognising is for warming up; anything missed comes back to be explained in your own words.
- One box takes everything: words, any kind of file, photos and links. The main button makes one lesson from all of it, with every way of learning. Splitting it into topics to pick from is the second choice.
- Anything the AI makes shows a percentage and the time left, estimated from how long past ones took. It stops short of 100% until the work is really there.
- In revision the right answer shows at once. The AI's feedback joins it when it arrives and never holds up the next question.
- When Claude has checked a lesson, the page says so and lists what it corrected.
- Facts are checked a second time before the student sees them. The page says whether that happened and what it corrected, and says so plainly when the check could not run.
- Questions are asked where they come up, under the lesson, and an answer worth keeping becomes a card in one tap.
- Saying it in your own words counts for more than picking the right option.
- The library is the one place to find anything: by words, category, topic or the day it was learned. Whatever it finds can be revised on the spot. Things imported from elsewhere say "added", never "learned".
- Categories hold topics, and topics hold lessons. Two levels, no more. New lessons are filed by themselves, and a new category appears only when none fits.
- What the student already has is never renamed, moved or merged without them accepting it.
- Everything made is filed in a topic and joined to what it came from without being asked. "Only what I learned here" hides the rest of the brain, not just the list.

## Rules

- It renders continuously only on the landing page, home and the knowledge page. Everywhere else it settles to a still behind a scrim.
- Reduced motion, or Calm in the top bar (stored as theme `studio`), holds it still.
- Scrolling must stay near 60 fps on integrated graphics. Tissue shading stops once the glass has cleared, notes are placed in short slices, and nothing is measured off screen.
- Learning never waits for WebGL. `cortex-still.webp` stands in when it is missing. Resolution drops by itself on slow GPUs.
- Dark only. Tokens are in `src/styles/tokens.css`; components for this world are in `src/styles/realm.css`.
- `--lime` (now amber) means "act" or "held". Region hues mean subject, never state.
- Funnel Display for headings, Funnel Sans for everything else. Sentence case. No eyebrows, gradient text, glass or hard offset shadows.
- Region colours live in `cortex/palette.ts` and `tokens.css`. Change both.
