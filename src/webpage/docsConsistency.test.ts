import {describe, expect, it} from "vitest";
import packageJson from "../../package.json";
// @ts-expect-error Vite's ?raw import; its vite/client types aren't loaded here
import dockerfile from "../../Dockerfile?raw";
// @ts-expect-error Vite's ?raw import; its vite/client types aren't loaded here
import hostingDoc from "../../docs/hosting.md?raw";
// @ts-expect-error Vite's ?raw import; its vite/client types aren't loaded here
import readme from "../../README.md?raw";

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

	it("only references existing package.json scripts in README.md", () => {
		const scripts = new Set(Object.keys(packageJson.scripts));
		const mentioned = [...(readme as string).matchAll(/\bnpm run ([a-zA-Z0-9:_-]+)/g)].map(
			(m) => m[1],
		);
		expect(mentioned.length).toBeGreaterThan(0);
		for (const script of mentioned) {
			expect(scripts.has(script), `README.md references unknown npm script "${script}"`).toBe(true);
		}
	});
});
