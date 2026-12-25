// No imports on purpose: modules on both sides of the app's import cycles use this; importing
// utils.ts from them shifts evaluation order (TASK-78, TASK-79).

const graphemeSegmenter =
	typeof Intl !== "undefined" && "Segmenter" in Intl
		? new Intl.Segmenter(undefined, {granularity: "grapheme"})
		: undefined;

function firstGrapheme(text: string): string {
	if (!text) return "";
	if (graphemeSegmenter) {
		for (const {segment} of graphemeSegmenter.segment(text)) {
			return segment;
		}
	}
	return [...text][0] ?? "";
}

/**
 * Shortens a guild name to the first grapheme of each whitespace-separated word, dropping English
 * possessive "'s " before taking initials. Handles non-Latin scripts (Hebrew, Cyrillic, CJK) and
 * multi-code-unit grapheme clusters (emoji, ZWJ sequences, combining marks).
 */
export function guildInitials(name: string | null | undefined): string {
	if (typeof name !== "string" || !name) return "";
	return name.replace(/'s /g, " ").trim().split(/\s+/).filter(Boolean).map(firstGrapheme).join("");
}

/**
 * Returns the uppercased first grapheme of an app name (or `fallback` when blank), keeping
 * surrogate pairs and multi-codepoint grapheme clusters intact.
 */
export function appInitial(name: string | null | undefined, fallback = "?"): string {
	const trimmed = typeof name === "string" ? name.trim() : "";
	if (!trimmed) return fallback;
	const first = firstGrapheme(trimmed);
	return firstGrapheme(first.toLocaleUpperCase()) || fallback;
}
