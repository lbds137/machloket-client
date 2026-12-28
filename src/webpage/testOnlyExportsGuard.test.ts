import {expect, it} from "vitest";

// Guard: `*ForTests` helpers reset or inspect module-global state for unit tests and must never
// be imported or called by production code under `src/webpage/`.
//
// Unlike navigationGuard.test.ts (which scans comments too), this strips block/line comments
// before matching so JSDoc references to `*ForTests` helpers do not trip the guard. It scans
// source text without a full JS/TS lexer: a dynamic bracket lookup, a regex literal containing
// quote characters, or nested template literals inside `${...}` are not parsed as full JS syntax.

// Every non-test source file, as text.
// @ts-expect-error import.meta.glob is Vite's; its vite/client types aren't loaded here
const sources = import.meta.glob(["./**/*.ts", "!./**/*.test.ts", "!./test/**"], {
	query: "?raw",
	import: "default",
	eager: true,
}) as Record<string, string>;

const FOR_TESTS = /\b[A-Za-z0-9_$]+ForTests\b/g;
const EXPORT_DECL_PREFIX =
	/^(\s*export\s+(?:async\s+)?(?:function|const|let|var)\s+)[A-Za-z0-9_$]+ForTests\b/;

// Intentional sibling `*ForTests` call immediately inside another `*ForTests` helper.
const ALLOWED: {file: string; prevLine: string; line: string}[] = [
	{
		file: "./utils/storage/settingOverlay.ts",
		prevLine: "export function resetSettingOverlayForTests(): void {",
		line: "resetSettingOverlayMemoryForTests();",
	},
];

function stripComments(text: string): string {
	// Keep string literals untouched (so `http://` does not look like a line comment) and replace
	// block/line comments with spaces while preserving newlines so line numbers stay accurate.
	return text.replace(
		/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|\/\*[\s\S]*?\*\/|\/\/[^\n]*/g,
		(match) => (match.startsWith("/") ? match.replace(/[^\n]/g, " ") : match),
	);
}

function disallowedForTestsUses(files: Record<string, string>): string[] {
	const found: string[] = [];
	for (const [file, text] of Object.entries(files)) {
		const lines = stripComments(text).split("\n");
		lines.forEach((line, i) => {
			// Strip only the exported symbol's own name so an initializer like
			// `export const aForTests = bForTests();` still flags `bForTests`.
			const scannable = line.replace(EXPORT_DECL_PREFIX, "$1");
			const prevTrimmed = i > 0 ? lines[i - 1].trim() : "";
			for (const _ of scannable.matchAll(FOR_TESTS)) {
				const ok = ALLOWED.some(
					(a) => a.file === file && line.trim() === a.line && prevTrimmed === a.prevLine,
				);
				if (!ok) {
					found.push(`${file}:${i + 1}: ${line.trim()}`);
					break;
				}
			}
		});
	}
	return found;
}

it("reports imports, calls, and re-exported initializers of *ForTests exports in non-test files", () => {
	expect(
		disallowedForTestsUses({
			"./prod.ts": [
				'import {resetHeldKeyForTests} from "./utils/heldKey.js";',
				"resetHeldKeyForTests();",
				'const {resetRateLimitsForTests} = await import("./utils/rateLimitWindows.js");',
				'export {resetHeldKeyForTests} from "./utils/heldKey.js";',
				'const url = "https://example.test"; resetHeldKeyForTests();',
				"export const aliasForTests = resetHeldKeyForTests();",
			].join("\n"),
		}),
	).toEqual([
		'./prod.ts:1: import {resetHeldKeyForTests} from "./utils/heldKey.js";',
		"./prod.ts:2: resetHeldKeyForTests();",
		'./prod.ts:3: const {resetRateLimitsForTests} = await import("./utils/rateLimitWindows.js");',
		'./prod.ts:4: export {resetHeldKeyForTests} from "./utils/heldKey.js";',
		'./prod.ts:5: const url = "https://example.test"; resetHeldKeyForTests();',
		"./prod.ts:6: export const aliasForTests = resetHeldKeyForTests();",
	]);
});

it("ignores *ForTests export declarations and comments", () => {
	expect(
		disallowedForTestsUses({
			"./helper.ts": [
				"// Only called by resetThingForTests in unit tests.",
				"/* resetThingForTests resets module state */",
				"export function resetThingForTests(): void {",
				"	// body",
				"}",
			].join("\n"),
		}),
	).toEqual([]);
});

it("no production file imports or calls a *ForTests export", () => {
	expect(Object.keys(sources).length).toBeGreaterThan(20);
	expect(disallowedForTestsUses(sources)).toEqual([]);
});
