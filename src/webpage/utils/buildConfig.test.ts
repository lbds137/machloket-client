import {describe, expect, it} from "vitest";
import {normalizePublicOrigin, resolveBuildVersion, resolveOgImageUrls} from "./buildConfig";

const SHA = "0123456789abcdef0123456789abcdef01234567";

describe("resolveBuildVersion", () => {
	it("prefers VER over RAILWAY_GIT_COMMIT_SHA and git HEAD", () => {
		expect(resolveBuildVersion({VER: "v0.2.0", RAILWAY_GIT_COMMIT_SHA: SHA}, () => "fffffff")).toBe(
			"v0.2.0",
		);
	});

	it("falls back to RAILWAY_GIT_COMMIT_SHA when VER is unset or blank", () => {
		expect(resolveBuildVersion({VER: "", RAILWAY_GIT_COMMIT_SHA: SHA}, () => undefined)).toBe(SHA);
		expect(resolveBuildVersion({VER: "   ", RAILWAY_GIT_COMMIT_SHA: ` ${SHA} `}, () => "abc")).toBe(
			SHA,
		);
	});

	it("falls back to git HEAD when neither VER nor RAILWAY_GIT_COMMIT_SHA is set", () => {
		expect(resolveBuildVersion({}, () => SHA)).toBe(SHA);
	});

	it("falls back to dev when no revision source is available", () => {
		expect(resolveBuildVersion({}, () => undefined)).toBe("dev");
		expect(resolveBuildVersion({VER: "", RAILWAY_GIT_COMMIT_SHA: ""}, () => "")).toBe("dev");
	});
});

describe("normalizePublicOrigin (TASK-50)", () => {
	it("returns undefined when unset or blank", () => {
		expect(normalizePublicOrigin(undefined)).toBeUndefined();
		expect(normalizePublicOrigin("")).toBeUndefined();
		expect(normalizePublicOrigin("   ")).toBeUndefined();
	});

	it("accepts http(s) origins and strips a trailing slash", () => {
		expect(normalizePublicOrigin("https://machloket.chat")).toBe("https://machloket.chat");
		expect(normalizePublicOrigin("https://machloket.chat/")).toBe("https://machloket.chat");
		expect(normalizePublicOrigin("http://localhost:8080/")).toBe("http://localhost:8080");
	});

	it.each([
		["not a URL", "machloket.chat"],
		["non-http scheme", "javascript:alert(1)"],
		["a non-root path", "https://machloket.chat/app"],
		["a query string", "https://machloket.chat/?a=1"],
		["a fragment", "https://machloket.chat/#x"],
		["embedded credentials", "https://user:pass@machloket.chat"],
		["whitespace", "https://machloket .chat"],
	])("refuses an invalid origin (%s)", (_why, value) => {
		expect(() => normalizePublicOrigin(value)).toThrow(/MACHLOKET_PUBLIC_ORIGIN/);
	});
});

describe("resolveOgImageUrls (TASK-50)", () => {
	const sampleHtml = [
		'<meta content="/brand/icon-512.png" property="og:image" />',
		'<meta property="og:image" content="/logo.webp" />',
		'<meta content="https://cdn.example.test/img.png" property="og:image" />',
		'<meta content="//cdn.example.test/img.png" property="og:image" />',
		'<meta content="/brand/icon-512.png" property="og:title" />',
	].join("\n");

	it("leaves HTML unchanged when publicOrigin is undefined", () => {
		expect(resolveOgImageUrls(sampleHtml, undefined)).toBe(sampleHtml);
	});

	it("rewrites root-relative og:image meta tags regardless of attribute order", () => {
		const out = resolveOgImageUrls(sampleHtml, "https://machloket.chat");
		expect(out).toContain(
			'<meta content="https://machloket.chat/brand/icon-512.png" property="og:image" />',
		);
		expect(out).toContain(
			'<meta property="og:image" content="https://machloket.chat/logo.webp" />',
		);
		// Already-absolute, protocol-relative, and non-og:image tags stay untouched.
		expect(out).toContain(
			'<meta content="https://cdn.example.test/img.png" property="og:image" />',
		);
		expect(out).toContain('<meta content="//cdn.example.test/img.png" property="og:image" />');
		expect(out).toContain('<meta content="/brand/icon-512.png" property="og:title" />');
	});
});
