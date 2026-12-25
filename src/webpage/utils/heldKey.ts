const activeHeldKeys = new Set<AbortController>();

/** What the page still gets of a key press that has done its work, such as closing a dialog: held down
 * it repeats, and let go it can close the settings page or send the draft in the composer. Drops both,
 * until one of these keys is pressed anew. */
export function ignoreHeldKey() {
	const done = new AbortController();
	activeHeldKeys.add(done);
	done.signal.addEventListener("abort", () => activeHeldKeys.delete(done), {once: true});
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

/** Test-only helper: aborts any pending `ignoreHeldKey` listeners so teardown does not need a
 * synthetic Escape keydown. */
export function resetHeldKeyForTests() {
	for (const done of [...activeHeldKeys]) done.abort();
}
