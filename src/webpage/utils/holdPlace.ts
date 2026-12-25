/** Call just before replacing a scrolling list's rows (each with its id in `data-post`), and the
 * function it gives just after: what was being read stays where it was, and the keyboard stays on
 * its button, or goes to the nearest one if that's now disabled. A list at its top stays there.
 * The button is found by its place among all the list's buttons: one that is added or gone above it
 * moves the keyboard along. */
export function holdPlace(list: HTMLElement, keepFocus = true): () => void {
	const rows = () => [...list.querySelectorAll<HTMLElement>("[data-post]")];
	const topOf = (row: HTMLElement) => row.getBoundingClientRect().top;
	const {scrollTop} = list;
	const box = list.getBoundingClientRect();
	const inView = new Map<string | undefined, number>();
	for (const row of rows()) {
		const {top, bottom} = row.getBoundingClientRect();
		if (bottom > box.top && top < box.bottom) inView.set(row.dataset.post, top);
	}
	const buttons = () => [...list.querySelectorAll("button")];
	const focused = keepFocus
		? buttons().findIndex((button) => button === document.activeElement)
		: -1;

	return () => {
		if (focused !== -1) {
			const [nearest] = [...buttons().entries()]
				.filter(([, button]) => !button.disabled)
				.map(([at, button]) => ({button, away: Math.abs(at - focused)}))
				.sort((a, b) => a.away - b.away);
			nearest?.button.focus({preventScroll: true});
		}
		list.scrollTop = scrollTop;
		if (!scrollTop) return;
		// The middle one of the rows' moves: a row that itself went elsewhere (an old post
		// answered, so now first) mustn't take the reader along.
		const moves = rows()
			.filter((row) => inView.has(row.dataset.post))
			.map((row) => topOf(row) - inView.get(row.dataset.post)!)
			.sort((a, b) => a - b);
		if (moves.length) list.scrollTop += moves[moves.length >> 1];
	};
}
