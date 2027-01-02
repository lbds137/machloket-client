// Lives under src/webpage/ because Vitest's browser runner in vite.config.js is this repo's
// only unit-test runner; Vite's default fs.allow lets ?raw / glob resolve repo-root docs.
import {describe, expect, it} from "vitest";
import packageJson from "../../package.json";
// @ts-expect-error Vite's ?raw import; its vite/client types aren't loaded here
import dockerfile from "../../Dockerfile?raw";
// @ts-expect-error Vite's ?raw import; its vite/client types aren't loaded here
import hostingDoc from "../../docs/hosting.md?raw";
// @ts-expect-error Vite's ?raw import; its vite/client types aren't loaded here
import railwayDoc from "../../docs/ops/railway-hosting.md?raw";
// @ts-expect-error Vite's ?raw import; its vite/client types aren't loaded here
import versioningDoc from "../../docs/ops/versioning.md?raw";
// @ts-expect-error Vite's ?raw import; its vite/client types aren't loaded here
import packageLockRaw from "../../package-lock.json?raw";
// @ts-expect-error Vite's ?raw import; its vite/client types aren't loaded here
import staticHostDoc from "../../howToStaticallyHost.md?raw";
// @ts-expect-error Vite's ?raw import; its vite/client types aren't loaded here
import readme from "../../README.md?raw";

// Non-eager glob builds a static map of tracked repo-root and docs files so relative doc links
// (and heading anchors, by loading only the linked markdown targets) can be verified.
// @ts-expect-error import.meta.glob is Vite's; its vite/client types aren't loaded here
const repoFiles = import.meta.glob(
	["../../*.md", "../../Dockerfile", "../../LICENSE", "../../docs/**/*.md", "!../../docs/local/**"],
	{query: "?raw", import: "default"},
) as Record<string, () => Promise<string>>;

const repoFileLoaders = new Map(
	Object.entries(repoFiles).map(([k, loader]) => [k.replace(/^\.\.\/\.\.\//, ""), loader]),
);

function resolveRelativeLink(docPath: string, href: string): {target: string; anchor: string} {
	const hashIdx = href.indexOf("#");
	const beforeHash = hashIdx >= 0 ? href.slice(0, hashIdx) : href;
	const anchor = hashIdx >= 0 ? href.slice(hashIdx + 1) : "";
	const clean = beforeHash.split("?")[0];
	const baseDir = docPath.includes("/") ? docPath.slice(0, docPath.lastIndexOf("/") + 1) : "";
	const resolved = new URL(clean, `https://repo.local/${baseDir}`).pathname.replace(/^\//, "");
	return {target: resolved, anchor};
}

function markdownHeadingAnchors(markdown: string): Set<string> {
	const anchors = new Set<string>();
	const counts = new Map<string, number>();
	const addHeading = (raw: string) => {
		const plain = raw
			.replace(/`([^`]+)`/g, "$1")
			.trim()
			.toLowerCase();
		// Single `\s` (not `\s+`) matches GitHub's slugging so `Foo — Bar` yields `foo--bar`.
		const base = plain.replace(/[^\p{L}\p{N}\s_-]/gu, "").replace(/\s/g, "-");
		const seen = counts.get(base) ?? 0;
		counts.set(base, seen + 1);
		anchors.add(seen === 0 ? base : `${base}-${seen}`);
	};
	let fenceChar = "";
	let fenceLen = 0;
	let prevLine = "";
	for (const line of markdown.split(/\r?\n/)) {
		const fenceMatch = line.match(/^ {0,3}(`{3,}|~{3,})/);
		if (fenceMatch) {
			const marker = fenceMatch[1];
			const rest = line.slice(fenceMatch[0].length);
			if (!fenceChar) {
				// CommonMark forbids backticks in a backtick fence's info string (so ```` ```foo``` ````
				// is inline code, not an opening fence).
				if (marker[0] !== "`" || !rest.includes("`")) {
					fenceChar = marker[0];
					fenceLen = marker.length;
					prevLine = "";
					continue;
				}
			} else if (marker[0] === fenceChar && marker.length >= fenceLen && /^\s*$/.test(rest)) {
				fenceChar = "";
				fenceLen = 0;
				prevLine = "";
				continue;
			}
		}
		if (fenceChar) continue;
		const atx = line.match(/^#{1,6}\s+(.+?)\s*#*\s*$/);
		if (atx) {
			addHeading(atx[1]);
			prevLine = "";
			continue;
		}
		const prevIsSetextCandidate =
			prevLine.trim().length > 0 &&
			!/^\s*(?:[-*+]|\d+[.)])\s/.test(prevLine) &&
			!/^\s*>/.test(prevLine) &&
			!/^\s*\|/.test(prevLine);
		if (prevIsSetextCandidate && /^\s*(?:=+|-+)\s*$/.test(line)) {
			addHeading(prevLine);
			prevLine = "";
			continue;
		}
		prevLine = line;
	}
	return anchors;
}

describe("public docs consistency", () => {
	it("documents every Dockerfile ARG in docs/hosting.md", () => {
		const args = [...(dockerfile as string).matchAll(/^ARG\s+([A-Z0-9_]+)/gm)].map((m) => m[1]);
		expect(args.length).toBeGreaterThan(0);
		for (const arg of args) {
			expect(hostingDoc, `Dockerfile ARG ${arg} must be documented in docs/hosting.md`).toContain(
				`\`${arg}\``,
			);
		}
	});

	it("only references existing package.json scripts in README.md and docs/hosting.md", () => {
		const scripts = new Set(Object.keys(packageJson.scripts));
		for (const [docPath, text] of [
			["README.md", readme as string],
			["docs/hosting.md", hostingDoc as string],
		] as const) {
			const mentioned = [...text.matchAll(/\bnpm run ([a-zA-Z0-9:_-]+)/g)].map((m) => m[1]);
			expect(
				mentioned.length,
				`${docPath} should mention at least one npm run script`,
			).toBeGreaterThan(0);
			for (const script of mentioned) {
				expect(scripts.has(script), `${docPath} references unknown npm script "${script}"`).toBe(
					true,
				);
			}
		}
	});

	it("keeps all relative markdown links and heading anchors pointing to existing targets", async () => {
		expect(repoFileLoaders.size).toBeGreaterThan(0);
		const anchorCache = new Map<string, Set<string>>();
		for (const [docPath, text] of [
			["README.md", readme as string],
			["docs/hosting.md", hostingDoc as string],
			["docs/ops/railway-hosting.md", railwayDoc as string],
			["docs/ops/versioning.md", versioningDoc as string],
			["howToStaticallyHost.md", staticHostDoc as string],
		] as const) {
			const links = [...text.matchAll(/\[[^\]]+\]\(([^)]+)\)/g)]
				.map((m) => m[1].trim())
				.filter((href) => !/^(https?:|mailto:)/.test(href));
			expect(links.length, `${docPath} should have relative links to verify`).toBeGreaterThan(0);
			for (const href of links) {
				const {target, anchor} = href.startsWith("#")
					? {target: docPath, anchor: href.slice(1)}
					: resolveRelativeLink(docPath, href);
				const loader = repoFileLoaders.get(target);
				expect(
					loader !== undefined,
					`${docPath} links to "${href}" -> "${target}" which was not found in repo files`,
				).toBe(true);
				if (anchor && target.endsWith(".md") && loader) {
					let anchors = anchorCache.get(target);
					if (!anchors) {
						anchors = markdownHeadingAnchors(await loader());
						anchorCache.set(target, anchors);
					}
					let decodedAnchor = anchor;
					try {
						decodedAnchor = decodeURIComponent(anchor);
					} catch {
						// leave malformed percent sequence as-is so the assertion fails clearly
					}
					expect(
						anchors.has(decodedAnchor),
						`${docPath} links to "${href}" -> heading "#${decodedAnchor}" not found in "${target}"`,
					).toBe(true);
				}
			}
		}
	});

	it("slugs headings like GitHub and respects matching code fences and setext headings", () => {
		const sample = [
			"# Foo — Bar",
			"## snake_case heading",
			"```inline``` text",
			"## After inline triple backticks",
			"    ```",
			"## After 4-space indented backticks",
			"```md",
			"### Inside backticks",
			"~~~",
			"### Still inside backticks",
			"```",
			"Setext Title",
			"===",
			"Setext Sub",
			"---",
			"- List item",
			"---",
			"1. Ordered item",
			"---",
			"> Blockquote",
			"---",
			"| a | b |",
			"---",
		].join("\n");
		const anchors = markdownHeadingAnchors(sample);
		expect(anchors.has("foo--bar")).toBe(true);
		expect(anchors.has("snake_case-heading")).toBe(true);
		expect(anchors.has("after-inline-triple-backticks")).toBe(true);
		expect(anchors.has("after-4-space-indented-backticks")).toBe(true);
		expect(anchors.has("inside-backticks")).toBe(false);
		expect(anchors.has("still-inside-backticks")).toBe(false);
		expect(anchors.has("setext-title")).toBe(true);
		expect(anchors.has("setext-sub")).toBe(true);
		expect(anchors.has("--list-item")).toBe(false);
		expect(anchors.has("1-ordered-item")).toBe(false);
		expect(anchors.has("-blockquote")).toBe(false);
		expect(anchors.has("-a--b-")).toBe(false);
	});

	it("keeps package.json on 0.x and in sync with package-lock.json", () => {
		const packageLock = JSON.parse(packageLockRaw as string) as {
			version?: string;
			packages?: Record<string, {version?: string}>;
		};
		expect(packageJson.version).toMatch(/^0\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/);
		expect(packageLock.version).toBe(packageJson.version);
		expect(packageLock.packages?.[""]?.version).toBe(packageJson.version);
	});
});
