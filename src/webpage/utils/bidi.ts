// Built from code points so no editor or transport step can decode or drop the marks.
const FIRST_STRONG_ISOLATE = String.fromCodePoint(0x2068);
const POP_DIRECTIONAL_ISOLATE = String.fromCodePoint(0x2069);

/** A name someone else chose, ready to go into a sentence: closed off so a right-to-left
 * override (or any other direction mark) inside it can't reorder the words around it. Its
 * own text is shown as typed. Only for text shown to people: never for text sent anywhere,
 * compared, or parsed as a link. Name elements get the same effect from CSS
 * (`unicode-bidi: isolate` in style.css). */
export function isolate(name: string): string {
	return FIRST_STRONG_ISOLATE + name + POP_DIRECTIONAL_ISOLATE;
}

/** The element form, for a name that shares a line with other text in the same element: the
 * text reads the same (no marks added), and style.css closes the span off. */
export function isolatedName(name: string): HTMLSpanElement {
	const span = document.createElement("span");
	span.classList.add("isolatedName");
	span.textContent = name;
	return span;
}
