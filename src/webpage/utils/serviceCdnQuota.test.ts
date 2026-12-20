import {describe, expect, it, vi} from "vitest";
import {isQuotaExceededError, putCdnResponseWithQuotaFallback} from "./serviceCdnQuota";

function makeCancelTrackingResponse() {
	let cancelled = false;
	const stream = new ReadableStream<Uint8Array>({
		cancel() {
			cancelled = true;
		},
	});
	return {
		response: new Response(stream),
		wasCancelled: () => cancelled,
	};
}

describe("isQuotaExceededError", () => {
	it("matches DOMException named QuotaExceededError and legacy code 22", () => {
		expect(isQuotaExceededError(new DOMException("quota full", "QuotaExceededError"))).toBe(true);
		const legacyQuota = Object.create(DOMException.prototype) as DOMException;
		Object.defineProperty(legacyQuota, "name", {value: "UnknownError"});
		Object.defineProperty(legacyQuota, "code", {value: 22});
		expect(isQuotaExceededError(legacyQuota)).toBe(true);
	});

	it("rejects non-quota DOMExceptions and plain errors", () => {
		expect(isQuotaExceededError(new DOMException("aborted", "AbortError"))).toBe(false);
		expect(isQuotaExceededError(new TypeError("network failed"))).toBe(false);
		expect(isQuotaExceededError({name: "QuotaExceededError", code: 22})).toBe(false);
		expect(isQuotaExceededError(null)).toBe(false);
	});
});

describe("putCdnResponseWithQuotaFallback", () => {
	it("returns stored:true when cache.put succeeds", async () => {
		const put = vi.fn().mockResolvedValue(undefined);
		const {response, wasCancelled} = makeCancelTrackingResponse();
		const key = new URL("https://cdn.example.test/avatar.png");

		const result = await putCdnResponseWithQuotaFallback({put}, key, response, {
			isOpaque: true,
			opaqueCount: 10,
			preEvicted: false,
		});

		expect(result).toEqual({stored: true});
		expect(put).toHaveBeenCalledWith(key, response);
		expect(wasCancelled()).toBe(false);
		await response.body?.cancel();
	});

	it("halves the opaque cap and triggers eviction + save on QuotaExceededError when opaque entries exist", async () => {
		for (const [opaqueCount, expectedCap] of [
			[64, 32],
			[5, 2],
			[1, 0],
		] as const) {
			const put = vi.fn().mockRejectedValue(new DOMException("disk full", "QuotaExceededError"));
			const {response, wasCancelled} = makeCancelTrackingResponse();

			const result = await putCdnResponseWithQuotaFallback(
				{put},
				"https://cdn.example.test/emoji.png",
				response,
				{
					isOpaque: false,
					opaqueCount,
					preEvicted: false,
				},
			);

			expect(result).toEqual({
				stored: false,
				nextOpaqueCap: expectedCap,
				evictNow: true,
				scheduleSave: true,
			});
			expect(wasCancelled()).toBe(true);
		}
	});

	it("zeroes the opaque cap without eviction when an opaque put hits QuotaExceededError with no cached opaque entries", async () => {
		for (const preEvicted of [false, true]) {
			const put = vi.fn().mockRejectedValue(new DOMException("disk full", "QuotaExceededError"));
			const {response, wasCancelled} = makeCancelTrackingResponse();

			const result = await putCdnResponseWithQuotaFallback(
				{put},
				"https://cdn.example.test/opaque.png",
				response,
				{
					isOpaque: true,
					opaqueCount: 0,
					preEvicted,
				},
			);

			expect(result).toEqual({
				stored: false,
				nextOpaqueCap: 0,
				evictNow: false,
				scheduleSave: preEvicted,
			});
			expect(wasCancelled()).toBe(true);
		}
	});

	it("rethrows QuotaExceededError for readable responses when no opaque entries can be evicted", async () => {
		const err = new DOMException("disk full", "QuotaExceededError");
		const put = vi.fn().mockRejectedValue(err);
		const {response, wasCancelled} = makeCancelTrackingResponse();

		await expect(
			putCdnResponseWithQuotaFallback({put}, "https://cdn.example.test/sized.png", response, {
				isOpaque: false,
				opaqueCount: 0,
				preEvicted: false,
			}),
		).rejects.toBe(err);
		expect(wasCancelled()).toBe(true);
	});

	it("cancels the body and rethrows non-quota errors", async () => {
		const err = new TypeError("cache put failed");
		const put = vi.fn().mockRejectedValue(err);
		const {response, wasCancelled} = makeCancelTrackingResponse();

		await expect(
			putCdnResponseWithQuotaFallback({put}, "https://cdn.example.test/other.png", response, {
				isOpaque: true,
				opaqueCount: 16,
				preEvicted: false,
			}),
		).rejects.toBe(err);
		expect(wasCancelled()).toBe(true);
	});
});
