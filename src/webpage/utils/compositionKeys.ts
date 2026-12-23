/* Typing Japanese, Chinese or Korean composes a word first: Enter takes it and Escape drops it, and
 * neither is meant for the page. Handlers can't tell from the event alone: the browser ends the
 * composition before the key comes up, so its keyup looks like any other, and Safari ends it before
 * the key goes down, leaving keyCode 229 on it, the very next key. So such a press is stopped here,
 * ahead of them all; the text itself comes through the composition events. */

const KEYS = ["Enter", "NumpadEnter", "Escape"];
/** The keys held down now that went down as part of a composition. */
const held = new Set<string>();
/** A composition has just ended and no key has gone down or come up since. */
let justEnded = false;

window.addEventListener("compositionend", () => (justEnded = true), true);
window.addEventListener(
	"keydown",
	(e) => {
		// 229 alone isn't enough: an input method may put it on a key it only passed on.
		const composed = e.isComposing || (justEnded && e.keyCode === 229);
		justEnded = false;
		// By `code`: `key` can read "Process" here. A phone's on-screen keyboard has no code, and
		// uses 229 for ordinary typing too.
		if (!KEYS.includes(e.code)) return;
		if (composed) {
			held.add(e.code);
			e.stopImmediatePropagation();
		} else if (e.repeat && held.has(e.code)) {
			// Still the same press, but the browser would now type a new line with it.
			e.stopImmediatePropagation();
			e.preventDefault();
		} else {
			// Some browsers send the key once more after the composition, now for the page.
			held.delete(e.code);
		}
	},
	true,
);
window.addEventListener(
	"keyup",
	(e) => {
		justEnded = false;
		if (held.delete(e.code)) e.stopImmediatePropagation();
	},
	true,
);
// A key let go outside the window sends no keyup here.
window.addEventListener("blur", () => {
	justEnded = false;
	held.clear();
});
