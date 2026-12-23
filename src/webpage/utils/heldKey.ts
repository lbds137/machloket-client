/** What the page still gets of a key press that has done its work, such as closing a dialog: held down
 * it repeats, and let go it can close the settings page or send the draft in the composer. Drops both,
 * until one of these keys is pressed anew. */
export function ignoreHeldKey() {
	const done = new AbortController();
	const options = {capture: true, signal: done.signal};
	const drop = (e: KeyboardEvent) => {
		if (!["Escape", "Enter", " "].includes(e.key)) return;
		if (e.type === "keydown" && !e.repeat) {
			done.abort();
			return;
		}
		e.preventDefault();
		e.stopImmediatePropagation();
	};
	window.addEventListener("keydown", drop, options);
	window.addEventListener("keyup", drop, options);
}
