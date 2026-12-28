import {afterEach, beforeEach, expect, it, onTestFinished, vi} from "vitest";
import {addInstance, captureRequests} from "./test/setup";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first).
await import("./localuser");
const {I18n} = await import("./i18n");
const {makeRegister} = await import("./register");
await I18n.done;

// tosLogic asks the picked instance's /ping for its terms-of-service page. An unreachable
// instance leaves the TOS area empty (pingResponse says so with null); an answer that isn't the
// ping's JSON must read the same way instead of throwing inside the fire-and-forget call.

function storedInstance() {
	return JSON.parse(localStorage.getItem("instanceinfo") ?? "null") as {api: string} | null;
}

/** What another test's dialog left behind is still in the document: use the newest. */
function newest<T extends Element>(selector: string) {
	const all = document.querySelectorAll<T>(selector);
	return all[all.length - 1];
}

/** Types `value` into the newest dialog's instance field and waits for it to be applied. */
async function pickInstance(value: string) {
	const input = newest<HTMLInputElement>('input[list="instances"]');
	input.value = value;
	input.dispatchEvent(new Event("input"));
	await vi.waitUntil(() => storedInstance()?.api === value + "/api/v9", {timeout: 2000});
}

/** The newest dialog's terms-of-service area: the span beside the agree checkbox. */
const tosArea = () => newest<HTMLInputElement>('input[type="checkbox"]').previousElementSibling!;

beforeEach(() => {
	// Not localStorage.clear(): utils.ts writes the `userinfos` defaults once, at load.
	localStorage.removeItem("instanceinfo");
});

afterEach(() => {
	vi.restoreAllMocks();
	document.body.replaceChildren();
});

/**
 * Registers on a fresh instance whose /ping answers `ping`, and settles once tosLogic has read
 * the answer; returns the page errors nothing caught meanwhile.
 */
async function pickWithPing(origin: string, ping: Response, {waitForParse = true} = {}) {
	addInstance(origin);
	const parsed = vi.spyOn(ping, "json");
	const asked = captureRequests(origin + "/api/v9/ping", () => ping);
	const rejections: string[] = [];
	const onRejection = (e: PromiseRejectionEvent) => {
		rejections.push(String(e.reason));
		e.preventDefault();
	};
	window.addEventListener("unhandledrejection", onRejection);
	onTestFinished(() => window.removeEventListener("unhandledrejection", onRejection));

	makeRegister(false, "", () => {});
	await pickInstance(origin);
	await vi.waitFor(() =>
		waitForParse ? expect(parsed).toHaveBeenCalled() : expect(asked).toHaveLength(1),
	);
	// A rejection lands a few tasks after the read; flush them before asserting.
	for (let tick = 0; tick < 5; tick++) await new Promise((done) => setTimeout(done, 0));
	return rejections;
}

it("a ping answer that isn't JSON leaves the terms area empty instead of throwing", async () => {
	const rejections = await pickWithPing("http://tosbad.test", new Response("<html>"));

	expect(rejections).toEqual([]);
	expect(tosArea().textContent).toBe("");
});

it("a ping answer without an instance leaves the terms area empty instead of throwing", async () => {
	const rejections = await pickWithPing(
		"http://tosodd.test",
		Response.json({message: "Unauthorized"}),
	);

	expect(rejections).toEqual([]);
	expect(tosArea().textContent).toBe("");
});

it("a ping answer with no terms page says the instance has none (the control)", async () => {
	const rejections = await pickWithPing(
		"http://tosnone.test",
		Response.json({instance: {tosPage: null}}),
	);

	expect(rejections).toEqual([]);
	expect(tosArea().textContent).toBe(I18n.register.noTOS());
});

it("a refused ping whose body has a terms page still leaves the terms area empty", async () => {
	const rejections = await pickWithPing(
		"http://tos500.test",
		Response.json({instance: {tosPage: "https://x.test/tos"}}, {status: 500}),
		{waitForParse: false},
	);

	expect(rejections).toEqual([]);
	expect(tosArea().textContent).toBe("");
});

it("associates the terms text with the checkbox via a <label> so clicking the text toggles it (TASK-392)", async () => {
	const rejections = await pickWithPing(
		"http://toslabel.test",
		Response.json({instance: {tosPage: null}}),
	);

	expect(rejections).toEqual([]);
	const checkbox = newest<HTMLInputElement>('input[type="checkbox"]');
	const area = tosArea() as HTMLElement;
	expect(area.textContent).toBe(I18n.register.noTOS());
	expect(checkbox.labels?.length).toBe(1);
	expect(checkbox.labels![0].contains(area)).toBe(true);
	expect(checkbox.checked).toBe(false);
	area.click();
	expect(checkbox.checked).toBe(true);
});

it("clicking a TOS link inside the <label> does not toggle the checkbox, while non-link label text does (TASK-392)", async () => {
	const rejections = await pickWithPing(
		"http://toslink.test",
		Response.json({instance: {tosPage: "https://toslink.test/terms"}}),
	);

	expect(rejections).toEqual([]);
	const checkbox = newest<HTMLInputElement>('input[type="checkbox"]');
	const area = tosArea() as HTMLElement;
	const link = area.querySelector<HTMLElement>("a");
	expect(link).not.toBeNull();
	expect(checkbox.checked).toBe(false);

	// Clicking the TOS link opens the link confirmation flow rather than toggling agreement.
	link!.click();
	expect(checkbox.checked).toBe(false);

	// Clicking the surrounding label text toggles the checkbox.
	area.click();
	expect(checkbox.checked).toBe(true);
});

it("clears prior TOS text and ignores a stale /ping answer after switching instances (TASK-392)", async () => {
	let releaseOld!: (res: Response) => void;
	const oldPing = new Promise<Response>((resolve) => {
		releaseOld = resolve;
	});
	addInstance("http://tos-slow.test");
	addInstance("http://tos-fast.test");
	addInstance("http://tos-down.test");
	captureRequests("http://tos-slow.test/api/v9/ping", () => oldPing);
	captureRequests("http://tos-fast.test/api/v9/ping", () =>
		Response.json({instance: {tosPage: null}}),
	);
	captureRequests("http://tos-down.test/api/v9/ping", () => new Response(null, {status: 500}));

	makeRegister(false, "", () => {});
	await pickInstance("http://tos-slow.test");
	await pickInstance("http://tos-fast.test");
	await vi.waitFor(() => expect(tosArea().textContent).toBe(I18n.register.noTOS()));

	// Resolving the first instance's late /ping must not overwrite the current instance's TOS.
	releaseOld(Response.json({instance: {tosPage: "https://stale.test/tos"}}));
	for (let tick = 0; tick < 5; tick++) await new Promise((done) => setTimeout(done, 0));
	expect(tosArea().textContent).toBe(I18n.register.noTOS());

	// Accepting TOS on the current instance and switching to another clears both text and checkbox.
	const checkbox = newest<HTMLInputElement>('input[type="checkbox"]');
	checkbox.click();
	expect(checkbox.checked).toBe(true);

	// Switching to an instance whose /ping fails clears the previous instance's TOS immediately.
	await pickInstance("http://tos-down.test");
	expect(tosArea().textContent).toBe("");
	expect(checkbox.checked).toBe(false);
});
