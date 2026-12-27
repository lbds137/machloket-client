// Lives under src/webpage/ because Vitest's browser runner in vite.config.js is this repo's
// only unit-test runner; Vite's default fs.allow lets ?raw / glob resolve repo-root docs.
import {describe, expect, it} from "vitest";
import packageJson from "../../package.json";
// @ts-expect-error Vite's ?raw import; its vite/client types aren't loaded here
import dockerfile from "../../Dockerfile?raw";
// @ts-expect-error Vite's ?raw import; its vite/client types aren't loaded here
import hostingDoc from "../../docs/hosting.md?raw";
// @ts-expect-error Vite's ?raw import; its vite/client types aren't loaded here
import readme from "../../README.md?raw";

// Non-eager glob builds a static map of repo-root files so relative doc links can be checked
// without reading their contents at runtime.
// @ts-expect-error import.meta.glob is Vite's; its vite/client types aren't loaded here
const repoFiles = import.meta.glob(
	["../../*.md", "../../Dockerfile", "../../LICENSE", "../../docs/**/*.md"],
	{query: "?raw", import: "default"},
) as Record<string, () => Promise<string>>;

const knownRepoPaths = new Set(Object.keys(repoFiles).map((k) => k.replace(/^\.\.\/\.\.\//, "")));

function resolveRelativeLink(docPath: string, href: string): string {
	const clean = href.split("#")[0].split("?")[0];
	const baseDir = docPath.includes("/") ? docPath.slice(0, docPath.lastIndexOf("/") + 1) : "";
	const resolved = new URL(clean, `https://repo.local/${baseDir}`).pathname.replace(/^\//, "");
	return resolved;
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

	it("keeps all relative markdown links in README.md and docs/hosting.md pointing to existing files", () => {
		expect(knownRepoPaths.size).toBeGreaterThan(0);
		for (const [docPath, text] of [
			["README.md", readme as string],
			["docs/hosting.md", hostingDoc as string],
		] as const) {
			const links = [...text.matchAll(/\[[^\]]+\]\(([^)]+)\)/g)]
				.map((m) => m[1].trim())
				.filter((href) => !/^(https?:|mailto:|#)/.test(href));
			expect(links.length, `${docPath} should have relative links to verify`).toBeGreaterThan(0);
			for (const href of links) {
				const target = resolveRelativeLink(docPath, href);
				expect(
					knownRepoPaths.has(target),
					`${docPath} links to "${href}" -> "${target}" which was not found in repo files`,
				).toBe(true);
			}
		}
	});
});
