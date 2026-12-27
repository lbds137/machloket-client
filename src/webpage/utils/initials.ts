// No imports on purpose: modules on both sides of the app's import cycles use this; importing
// utils.ts from them shifts evaluation order (TASK-78, TASK-79).

const graphemeSegmenter = new Intl.Segmenter(undefined, {granularity: "grapheme"});

function firstGrapheme(text: string): string {
	for (const {segment} of graphemeSegmenter.segment(text)) {
		return segment;
	}
	return "";
}

/**
 * Shortens a guild name to the first grapheme of each whitespace-separated word, dropping English
 * possessive "'s" / "’s" before taking initials. Handles non-Latin scripts (Hebrew, Cyrillic, CJK)
 * and multi-code-unit grapheme clusters (emoji, ZWJ sequences, combining marks).
 */
export function guildInitials(name: string | null | undefined): string {
	if (typeof name !== "string" || !name) return "";
	const initials = name
		.replace(/['\u2019]s(?=\s|$)/g, " ")
		.trim()
		.split(/\s+/)
		.filter(Boolean)
		.map(firstGrapheme)
		.join("");
	return initials || firstGrapheme(name.trim());
}

/**
 * Returns the uppercased first grapheme of an app name (or "?" when blank), keeping
 * surrogate pairs and multi-codepoint grapheme clusters intact.
 */
export function appInitial(name: string | null | undefined): string {
	const trimmed = typeof name === "string" ? name.trim() : "";
	if (!trimmed) return "?";
	const first = firstGrapheme(trimmed);
	return firstGrapheme(first.toLocaleUpperCase()) || "?";
}
