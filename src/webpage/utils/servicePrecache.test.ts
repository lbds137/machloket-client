import {describe, expect, it} from "vitest";
import {
	PRECACHE_BODY_TIMEOUT_MAX_MS,
	PRECACHE_BODY_TIMEOUT_MIN_MS,
	PRECACHE_MIN_BYTES_PER_SEC,
	parseContentLength,
	precacheBodyTimeoutMs,
} from "./servicePrecache";

describe("parseContentLength", () => {
	it("parses non-negative integer Content-Length headers, including 0 and surrounding whitespace", () => {
		expect(parseContentLength(new Response("", {headers: {"Content-Length": "0"}}))).toBe(0);
		expect(parseContentLength(new Response("", {headers: {"Content-Length": " 4096 "}}))).toBe(
			4096,
		);
		expect(
			parseContentLength(
				new Response("", {headers: {"Content-Encoding": "identity", "Content-Length": "1234"}}),
			),
		).toBe(1234);
		expect(
			parseContentLength(
				new Response("", {headers: {"Content-Encoding": " IDENTITY ", "Content-Length": "512"}}),
			),
		).toBe(512);
	});

	it("returns undefined for compressed responses because Content-Length reflects wire bytes", () => {
		expect(
			parseContentLength(
				new Response("", {headers: {"Content-Encoding": "gzip", "Content-Length": "128"}}),
			),
		).toBeUndefined();
		expect(
			parseContentLength(
				new Response("", {headers: {"Content-Encoding": "br", "Content-Length": "128"}}),
			),
		).toBeUndefined();
	});

	it("returns undefined when Content-Length is missing, malformed, negative, or unsafe", () => {
		expect(parseContentLength(new Response(""))).toBeUndefined();
		expect(parseContentLength(new Response("", {headers: {"Content-Length": ""}}))).toBeUndefined();
		expect(
			parseContentLength(new Response("", {headers: {"Content-Length": "-10"}})),
		).toBeUndefined();
		expect(
			parseContentLength(new Response("", {headers: {"Content-Length": "12.5"}})),
		).toBeUndefined();
		expect(
			parseContentLength(new Response("", {headers: {"Content-Length": "100, 100"}})),
		).toBeUndefined();
		expect(
			parseContentLength(new Response("", {headers: {"Content-Length": "9007199254740992"}})),
		).toBeUndefined();
	});
});

describe("precacheBodyTimeoutMs", () => {
	it("uses the 60 s floor when Content-Length is absent or below the floor threshold", () => {
		expect(precacheBodyTimeoutMs(undefined)).toBe(PRECACHE_BODY_TIMEOUT_MIN_MS);
		expect(precacheBodyTimeoutMs(0)).toBe(PRECACHE_BODY_TIMEOUT_MIN_MS);
		// Exact floor boundary: 60 s * 16,000 B/s = 960,000 bytes.
		expect(precacheBodyTimeoutMs(60 * PRECACHE_MIN_BYTES_PER_SEC)).toBe(
			PRECACHE_BODY_TIMEOUT_MIN_MS,
		);
	});

	it("scales linearly at PRECACHE_MIN_BYTES_PER_SEC above the floor and caps at 180 s", () => {
		const midBytes = 100 * PRECACHE_MIN_BYTES_PER_SEC;
		expect(precacheBodyTimeoutMs(midBytes)).toBe(100_000);
		// Fractional milliseconds round up with Math.ceil.
		expect(precacheBodyTimeoutMs(midBytes + 1)).toBe(100_001);
		// Exact cap boundary: 180 s * 16,000 B/s = 2,880,000 bytes.
		expect(precacheBodyTimeoutMs(180 * PRECACHE_MIN_BYTES_PER_SEC)).toBe(
			PRECACHE_BODY_TIMEOUT_MAX_MS,
		);
		expect(precacheBodyTimeoutMs(50_000_000)).toBe(PRECACHE_BODY_TIMEOUT_MAX_MS);
	});
});
