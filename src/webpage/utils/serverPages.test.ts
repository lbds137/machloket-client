import {expect, it} from "vitest";
import {caddyServerPagesFile, SERVER_PAGE_PATHS} from "./serverPages";

// What Caddy makes of the snippet is scripts/hosting-smoke.mjs's to check (CI's `hosting` job).

it("a build that names no server gets no routes, and the client's policy goes everywhere", () => {
	const text = caddyServerPagesFile(undefined);
	expect(text).toContain("\n@clientPages path *\n");
	expect(text).not.toContain("reverse_proxy");
	expect(caddyServerPagesFile("")).toBe(text);
});

it("the server's origin is the upstream, for every server page and nothing else", () => {
	const text = caddyServerPagesFile("https://api.example.org:8443/some/path");
	expect(text).toContain("\treverse_proxy https://api.example.org:8443 {\n");
	const [, pattern] = /^@clientPages not path_regexp (\S+)$/m.exec(text)!;
	expect(text).toContain(`\n\tpath_regexp ${pattern}\n`);
	for (const path of SERVER_PAGE_PATHS) {
		expect(path).toMatch(new RegExp(pattern));
		expect(`${path}/more`).not.toMatch(new RegExp(pattern));
	}
});

it("an address Caddy would read as a placeholder fails the build, not the container's start", () => {
	expect(() => caddyServerPagesFile("https://a{b}.example.org")).toThrow("Unsafe Caddy upstream");
});
