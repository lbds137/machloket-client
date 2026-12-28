import {describe, expect, it} from "vitest";
import {
	caddyHeadersFile,
	CONTENT_SECURITY_POLICY,
	HCAPTCHA_HOSTS,
	isHcaptchaOrigin,
	pagesHeadersFile,
	SECURITY_HEADERS,
} from "./contentSecurityPolicy";

function parseDirectives(policy: string): Map<string, string[]> {
	const directives = new Map<string, string[]>();
	for (const raw of policy.split(";")) {
		const trimmed = raw.trim();
		if (!trimmed) continue;
		const [name, ...sources] = trimmed.split(/\s+/);
		expect(directives.has(name), `duplicate CSP directive: ${name}`).toBe(false);
		directives.set(name, sources);
	}
	return directives;
}

describe("Content-Security-Policy allowlist", () => {
	it("allows https://hcaptcha.com and https://*.hcaptcha.com in script-src, style-src, and frame-src without opening anything wider", () => {
		const directives = parseDirectives(CONTENT_SECURITY_POLICY);
		expect([...directives.entries()]).toEqual([
			["default-src", ["'self'"]],
			["script-src", ["'self'", "https://hcaptcha.com", "https://*.hcaptcha.com"]],
			[
				"style-src",
				["'self'", "'unsafe-inline'", "https://hcaptcha.com", "https://*.hcaptcha.com"],
			],
			["img-src", ["'self'", "https:", "http:", "data:", "blob:"]],
			["media-src", ["'self'", "https:", "http:", "data:", "blob:"]],
			["font-src", ["'self'"]],
			["connect-src", ["'self'", "https:", "wss:", "http:", "ws:", "data:", "blob:"]],
			[
				"frame-src",
				[
					"https://hcaptcha.com",
					"https://*.hcaptcha.com",
					"https://youtube.com",
					"https://www.youtube.com",
					"https://youtube-nocookie.com",
					"https://www.youtube-nocookie.com",
				],
			],
			["worker-src", ["'self'"]],
			["manifest-src", ["'self'"]],
			["object-src", ["'none'"]],
			["base-uri", ["'none'"]],
			["form-action", ["'none'"]],
			["frame-ancestors", ["'none'"]],
			["require-trusted-types-for", ["'script'"]],
			["trusted-types", ["default"]],
		]);
	});

	it("permits direct HTTPS KLIPY API calls and KLIPY media without widening script-src or frame-src", () => {
		const directives = parseDirectives(CONTENT_SECURITY_POLICY);
		// https://api.klipy.com + https://static{,1,2}.klipy.com are covered by https: in connect/img/media.
		expect(directives.get("connect-src")).toContain("https:");
		expect(directives.get("img-src")).toContain("https:");
		expect(directives.get("media-src")).toContain("https:");
		expect(directives.get("script-src")).not.toContain("https:");
		expect(directives.get("frame-src")).not.toContain("https:");
	});

	it("keeps HCAPTCHA_HOSTS and isHcaptchaOrigin aligned on apex and subdomains", () => {
		const sampleUrls = HCAPTCHA_HOSTS.map((pattern) =>
			pattern.includes("*.") ? pattern.replace("*.", "js.") : pattern,
		);
		for (const origin of sampleUrls) {
			expect(isHcaptchaOrigin(new URL(`${origin}/1/api.js`)), origin).toBe(true);
		}
		expect(isHcaptchaOrigin(new URL("https://a.b.hcaptcha.com/c/hsw.js"))).toBe(true);
		for (const bad of [
			"http://hcaptcha.com/1/api.js",
			"https://hcaptcha.com:8443/1/api.js",
			"https://user@hcaptcha.com/1/api.js",
			"https://evil-hcaptcha.com/1/api.js",
			"https://hcaptcha.com.evil.test/1/api.js",
		]) {
			expect(isHcaptchaOrigin(new URL(bad)), bad).toBe(false);
		}
	});
});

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
