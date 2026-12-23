import {describe, expect, it} from "vitest";
import {
	caddyHeadersFile,
	CONTENT_SECURITY_POLICY,
	pagesHeadersFile,
	SECURITY_HEADERS,
} from "./contentSecurityPolicy";

describe("security header generation (Pages + Caddy parity)", () => {
	it("includes CSP, nosniff, and strict-origin-when-cross-origin in SECURITY_HEADERS", () => {
		const map = new Map(SECURITY_HEADERS);
		expect(map.get("Content-Security-Policy")).toBe(CONTENT_SECURITY_POLICY);
		expect(map.get("X-Content-Type-Options")).toBe("nosniff");
		expect(map.get("Referrer-Policy")).toBe("strict-origin-when-cross-origin");
	});

	it("emits every SECURITY_HEADERS entry in Cloudflare Pages _headers", () => {
		const text = pagesHeadersFile();
		expect(text.startsWith("/*\n")).toBe(true);
		for (const [name, value] of SECURITY_HEADERS) {
			expect(text).toContain(`  ${name}: ${value}\n`);
		}
	});

	it("emits a Caddy header block matching SECURITY_HEADERS plus HSTS and -Server", () => {
		const text = caddyHeadersFile();
		// The CSP sits alone in the block whose matcher the import picks.
		expect(text).toMatch(
			/^header \{args\[0\]\} \{\n\tContent-Security-Policy "[^"\n]+"\n\}\nheader \{\n/,
		);
		expect(text).toMatch(/\n\}\n$/);
		for (const [name, value] of SECURITY_HEADERS) {
			expect(text).toContain(`\t${name} "${value}"\n`);
		}
		expect(text).toContain('\tStrict-Transport-Security "max-age=31536000"\n');
		expect(text).toContain("\t-Server\n");
	});
});
