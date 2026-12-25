import {afterEach, expect, it, vi} from "vitest";
import {DIALOG_DISMISSERS, settledWithin} from "./test/dialogDismiss";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first).
await import("./localuser");
const {Direct, Group} = await import("./direct");
const {User} = await import("./user");
const {I18n} = await import("./i18n");
const {resetHeldKeyForTests} = await import("./utils/heldKey");
await I18n.done;

afterEach(() => {
	vi.restoreAllMocks();
	for (const el of document.querySelectorAll("dialog, .PopUp, .background")) {
		for (const a of el.getAnimations()) a.finish();
		el.remove();
	}
	resetHeldKeyForTests();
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

it.each(DIALOG_DISMISSERS)(
	"dismissing makeGroup with %s settles without posting",
	async (_, dismiss) => {
		const fetchSpy = vi.spyOn(globalThis, "fetch");
		const dms = Object.assign(Object.create(Direct.prototype), {
			headers: {},
			owner: {info: {api: "http://dm.test/api/v9"}, inrelation: new Set(), showChannel: vi.fn()},
		}) as InstanceType<typeof Direct>;

		const done = dms.makeGroup();
		const bg = document.querySelector<HTMLElement>(".background:not(.removeElm, .bgRemove)")!;
		expect(bg).not.toBeNull();
		dismiss(bg);

		expect(await settledWithin(done.then(() => "settled"))).toBe("settled");
		expect(fetchSpy).not.toHaveBeenCalled();
	},
);

it.each(DIALOG_DISMISSERS)(
	"dismissing addPerson with %s settles without posting",
	async (_, dismiss) => {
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

		expect(await settledWithin(done.then(() => "settled"))).toBe("settled");
		expect(fetchSpy).not.toHaveBeenCalled();
	},
);
