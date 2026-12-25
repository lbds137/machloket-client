import {afterEach, expect, it, vi} from "vitest";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first).
await import("./localuser");
const {Direct, Group} = await import("./direct");
const {User} = await import("./user");
const {I18n} = await import("./i18n");
await I18n.done;

afterEach(() => {
	vi.restoreAllMocks();
	for (const el of document.querySelectorAll("dialog, .PopUp, .background")) {
		for (const a of el.getAnimations()) a.finish();
		el.remove();
	}
	window.dispatchEvent(
		new KeyboardEvent("keydown", {key: "Escape", bubbles: true, cancelable: true}),
	);
});

it("a refused group DM says so instead of opening a channel that doesn't exist", async () => {
	vi.spyOn(User, "makeSelector").mockResolvedValue(new Set([{id: "u2"}]) as never);
	vi.spyOn(globalThis, "fetch").mockResolvedValue(
		Response.json({message: "Too many recipients", code: 50035}, {status: 400}),
	);
	const goTo = vi.fn();
	const dms = Object.assign(Object.create(Direct.prototype), {
		headers: {},
		owner: {info: {api: "http://dm.test/api/v9"}, inrelation: new Set(), showChannel: goTo},
	}) as InstanceType<typeof Direct>;

	await dms.makeGroup();

	expect(goTo).not.toHaveBeenCalled();
	expect(document.body.textContent).toContain(I18n.requestFailed("Too many recipients"));
});

it.each([
	[
		"Escape",
		(bg: HTMLElement) =>
			bg.dispatchEvent(
				new KeyboardEvent("keydown", {key: "Escape", bubbles: true, cancelable: true}),
			),
	],
	["a backdrop click", (bg: HTMLElement) => bg.click()],
])("dismissing makeGroup with %s settles without posting", async (_, dismiss) => {
	const fetchSpy = vi.spyOn(globalThis, "fetch");
	const dms = Object.assign(Object.create(Direct.prototype), {
		headers: {},
		owner: {info: {api: "http://dm.test/api/v9"}, inrelation: new Set(), showChannel: vi.fn()},
	}) as InstanceType<typeof Direct>;

	const done = dms.makeGroup();
	const bg = document.querySelector<HTMLElement>(".background:not(.removeElm, .bgRemove)")!;
	expect(bg).not.toBeNull();
	dismiss(bg);

	const outcome = await Promise.race([
		done.then(() => "settled"),
		new Promise<string>((r) => setTimeout(() => r("pending"), 100)),
	]);
	expect(outcome).toBe("settled");
	expect(fetchSpy).not.toHaveBeenCalled();
});

it.each([
	[
		"Escape",
		(bg: HTMLElement) =>
			bg.dispatchEvent(
				new KeyboardEvent("keydown", {key: "Escape", bubbles: true, cancelable: true}),
			),
	],
	["a backdrop click", (bg: HTMLElement) => bg.click()],
])("dismissing addPerson with %s settles without posting", async (_, dismiss) => {
	const fetchSpy = vi.spyOn(globalThis, "fetch");
	const group = Object.assign(Object.create(Group.prototype), {
		id: "c1",
		users: [],
		headers: {},
		owner: {
			info: {api: "http://dm.test/api/v9"},
			localuser: {info: {api: "http://dm.test/api/v9"}, inrelation: new Set()},
		},
	}) as InstanceType<typeof Group>;

	const done = group.addPerson();
	const bg = document.querySelector<HTMLElement>(".background:not(.removeElm, .bgRemove)")!;
	expect(bg).not.toBeNull();
	dismiss(bg);

	const outcome = await Promise.race([
		done.then(() => "settled"),
		new Promise<string>((r) => setTimeout(() => r("pending"), 100)),
	]);
	expect(outcome).toBe("settled");
	expect(fetchSpy).not.toHaveBeenCalled();
});
