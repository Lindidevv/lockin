/** Settles once the page has something to read, or after a while. What is large and can wait, waits for this. */
export function pageShown(): Promise<void> {
  return new Promise((done) => {
    const latest = Date.now() + 6000;
    const look = () => {
      if (document.querySelector('h1') || Date.now() > latest) done();
      else setTimeout(look, 60);
    };
    look();
  });
}
