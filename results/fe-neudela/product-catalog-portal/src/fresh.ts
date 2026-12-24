// After a new version is put in place, the files of the old one are gone: whoever has the app open
// cannot open a page they have not seen yet. Loading the app again gets them the new version.
const KEY = 'app:loaded-again';
const PAUSE = 60_000;
let own = false;
let missing = false;

/** Says that this is the whole app. Inside another app, loading again is not for us to decide. */
export function ownsThePage() {
  own = true;
}

/** What to do about a page that cannot be loaded: once a minute at most, load the app again. */
export function loadAgain(error: unknown): Promise<never> {
  try {
    const last = Number(sessionStorage.getItem(KEY) ?? 0);
    if (own && navigator.onLine && Date.now() - last > PAUSE) {
      sessionStorage.setItem(KEY, String(Date.now()));
      window.location.reload();
      return new Promise(() => {}); // the page goes away
    }
  } catch {
    // no storage to remember it in: it might never stop
  }
  missing = true;
  return Promise.reject(error);
}

/** Someone asks to try again. The browser remembers files it could not load, until the page is loaded anew. */
export function tryAgain() {
  if (own && missing) window.location.reload();
}
