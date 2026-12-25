import {expect, it, onTestFinished, vi} from "vitest";
import {drain} from "../test/setup";

// The app's modules import each other in cycles that evaluate correctly only in the entry's order.
await import("../localuser.js");
const {removeAni} = await import("./utils.js");

function trackUnhandled() {
	const unhandled: unknown[] = [];
	const onUnhandled = (e: PromiseRejectionEvent) => {
		e.preventDefault();
		unhandled.push(e.reason);
	};
	window.addEventListener("unhandledrejection", onUnhandled);
	onTestFinished(() => window.removeEventListener("unhandledrejection", onUnhandled));
	return unhandled;
}

function mountAnimated(duration = "5s") {
	const style = document.createElement("style");
	style.textContent = `
		@keyframes removeAniTestFade { from { opacity: 1; } to { opacity: 0; } }
		.removeAniTarget.removeElm { animation: removeAniTestFade ${duration} linear; }
	`;
	const elm = document.createElement("div");
	elm.className = "removeAniTarget";
	document.head.append(style);
	document.body.append(elm);
	onTestFinished(() => {
		elm.remove();
		style.remove();
	});
	return {elm, style};
}

it("resolves without an unhandled AbortError when the element detaches mid-animation", async () => {
	const unhandled = trackUnhandled();
	const {elm} = mountAnimated("5s");

	const done = removeAni(elm, 5000);
	expect(elm.getAnimations().length).toBeGreaterThan(0);

	// Detaching the element cancels its CSS animation and rejects animation.finished with AbortError.
	elm.remove();

	await expect(done).resolves.toBeUndefined();
	await drain();
	expect(unhandled).toEqual([]);
});

it("triggers no unhandledrejection when called fire-and-forget and the element detaches mid-animation", async () => {
	const unhandled = trackUnhandled();
	const {elm} = mountAnimated("5s");

	void removeAni(elm, 5000);
	expect(elm.getAnimations().length).toBeGreaterThan(0);

	elm.remove();

	await drain();
	expect(unhandled).toEqual([]);
});

it("resolves and removes the element without an unhandled AbortError when its stylesheet detaches mid-animation", async () => {
	const unhandled = trackUnhandled();
	const {elm, style} = mountAnimated("5s");

	const done = removeAni(elm, 5000);
	expect(elm.getAnimations().length).toBeGreaterThan(0);

	// Removing the stylesheet cancels the running CSS animation while elm is still connected.
	style.remove();

	await expect(done).resolves.toBeUndefined();
	expect(document.contains(elm)).toBe(false);
	await drain();
	expect(unhandled).toEqual([]);
});

it("keeps the element attached when .removeElm is removed mid-animation to cancel closing", async () => {
	const unhandled = trackUnhandled();
	const {elm} = mountAnimated("5s");

	const done = removeAni(elm, 5000);
	expect(elm.getAnimations().length).toBeGreaterThan(0);

	// Mirrors FancySelect cancelling a close on refocus while fade-out is running.
	elm.classList.remove("removeElm");

	await expect(done).resolves.toBeUndefined();
	expect(document.contains(elm)).toBe(true);
	await drain();
	expect(unhandled).toEqual([]);
});

it("does not let an aborted earlier removeAni detach an element during a newer removeAni", async () => {
	const unhandled = trackUnhandled();
	const {elm} = mountAnimated("5s");

	const first = removeAni(elm, 5000);
	expect(elm.getAnimations().length).toBeGreaterThan(0);

	// Cancel the first close and flush style so Chromium actually aborts the first animation
	// before starting a second close (blur -> focus -> blur).
	elm.classList.remove("removeElm");
	expect(elm.getAnimations()).toHaveLength(0);
	const second = removeAni(elm, 5000);
	const [secondAnim] = elm.getAnimations();
	expect(secondAnim).toBeDefined();

	await expect(first).resolves.toBeUndefined();
	expect(document.contains(elm)).toBe(true);
	expect(secondAnim.playState).toBe("running");

	secondAnim.finish();
	await expect(second).resolves.toBeUndefined();
	expect(document.contains(elm)).toBe(false);
	await drain();
	expect(unhandled).toEqual([]);
});

it("removes the element on timeout without an unhandled AbortError from the cancelled animation", async () => {
	const unhandled = trackUnhandled();
	const {elm} = mountAnimated("5s");

	const done = removeAni(elm, 15);
	expect(elm.getAnimations().length).toBeGreaterThan(0);

	await expect(done).resolves.toBeUndefined();
	expect(document.contains(elm)).toBe(false);
	await drain();
	expect(unhandled).toEqual([]);
});

it("waits for a short animation to finish before removing the element and clears the fallback timer", async () => {
	const unhandled = trackUnhandled();
	const setSpy = vi.spyOn(globalThis, "setTimeout");
	const clearSpy = vi.spyOn(globalThis, "clearTimeout");
	onTestFinished(() => {
		setSpy.mockRestore();
		clearSpy.mockRestore();
	});
	const {elm} = mountAnimated("20ms");

	const done = removeAni(elm, 5000);
	const fallbackIdx = setSpy.mock.calls.findIndex(([, delay]) => delay === 5000);
	expect(fallbackIdx).toBeGreaterThanOrEqual(0);
	const timerId = setSpy.mock.results[fallbackIdx]?.value;
	expect(timerId).toBeDefined();
	const [anim] = elm.getAnimations();
	expect(anim).toBeDefined();
	expect(document.contains(elm)).toBe(true);

	await expect(done).resolves.toBeUndefined();
	expect(anim.playState).toBe("finished");
	expect(document.contains(elm)).toBe(false);
	expect(clearSpy).toHaveBeenCalledWith(timerId);
	await drain();
	expect(unhandled).toEqual([]);
});

it("waits for remaining animations when one animation aborts with AbortError", async () => {
	const unhandled = trackUnhandled();
	const elm = document.createElement("div");
	document.body.append(elm);
	onTestFinished(() => elm.remove());

	let finishSecond!: () => void;
	const secondFinished = new Promise<void>((res) => {
		finishSecond = res;
	});
	vi.spyOn(elm, "getAnimations").mockReturnValue([
		{finished: Promise.reject(new DOMException("aborted", "AbortError"))} as unknown as Animation,
		{finished: secondFinished} as unknown as Animation,
	]);

	const done = removeAni(elm, 5000);
	await drain();
	expect(document.contains(elm)).toBe(true);

	finishSecond();
	await expect(done).resolves.toBeUndefined();
	expect(document.contains(elm)).toBe(false);
	await drain();
	expect(unhandled).toEqual([]);
});

it.each([
	["TypeError", () => new TypeError("unexpected animation error")],
	["non-AbortError DOMException", () => new DOMException("unexpected", "NotSupportedError")],
])(
	"still propagates %s rejections from an animation without removing the element",
	async (_, makeErr) => {
		const boom = makeErr();
		const elm = document.createElement("div");
		document.body.append(elm);
		onTestFinished(() => elm.remove());
		vi.spyOn(elm, "getAnimations").mockReturnValue([
			{finished: Promise.reject(boom)} as unknown as Animation,
		]);

		await expect(removeAni(elm, 5000)).rejects.toBe(boom);
		expect(document.contains(elm)).toBe(true);
	},
);
