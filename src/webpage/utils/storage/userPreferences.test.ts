import {afterEach, expect, it, vi} from "vitest";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first).
await import("../../localuser");
const {
	getPreferences,
	migrateOldPreferences,
	setPreferences,
	updatePreferences,
	UserPreferences,
	ThemeOption,
} = await import("./userPreferences.js");
const {readItem, resetSettingOverlayForTests, saveAccounts} = await import("./settingOverlay.js");

afterEach(() => {
	localStorage.removeItem("userPreferences");
});

it("a malformed store reads as defaults instead of throwing", async () => {
	// i18n awaits getPreferences at module load: a corrupt store used to reject there and
	// kill boot before any UI existed.
	const warn = vi.spyOn(console, "warn");
	localStorage.setItem("userPreferences", "{not json");
	await expect(getPreferences()).resolves.toBeInstanceOf(UserPreferences);
	// The degradation is loud: defaults win, but the console says the store was bad.
	expect(warn).toHaveBeenCalledWith(
		"userPreferences store is malformed, using defaults",
		expect.anything(),
	);
	// The claim is "defaults", not just "no throw": the theme must survive as its default.
	expect((await getPreferences()).theme).toBe(ThemeOption.Onyx);
	warn.mockRestore();
});

it("a valid store survives the read", async () => {
	// Light, not the Onyx default: a default-valued pin can't fail on a dropped field —
	// the constructor would refill it and the read would look faithful.
	const prefs = new UserPreferences({theme: ThemeOption.Light, notificationVolume: 42});
	await setPreferences(prefs);
	const read = await getPreferences();
	expect(read.theme).toBe(ThemeOption.Light);
	expect(read.notificationVolume).toBe(42);
});

it("two updatePreferences calls made without awaiting between them both land", async () => {
	const first = updatePreferences({theme: ThemeOption.Light});
	const second = updatePreferences({accentColor: "#123456"});
	await Promise.all([first, second]);
	const read = await getPreferences();
	expect(read.theme).toBe(ThemeOption.Light);
	expect(read.accentColor).toBe("#123456");
});

it("coerces invalid per-field types back to defaults while preserving valid siblings (TASK-68 P10)", async () => {
	const defaults = new UserPreferences();
	localStorage.setItem(
		"userPreferences",
		JSON.stringify({
			version: "two",
			locale: "",
			animateIcons: null,
			animateGifs: "bogus",
			renderJoinAvatars: "yes",
			theme: ThemeOption.Light,
			accentColor: 12345,
			emojiFont: 99,
			spoilerAction: "nope",
			nsfwAction: 42,
			notificationSound: null,
			notificationVolume: "loud",
			customNotificationSounds: "not-an-array",
		}),
	);

	const read = await getPreferences();
	expect(read.version).toBe(defaults.version);
	expect(read.locale).toBe(defaults.locale);
	expect(read.animateIcons).toBe(defaults.animateIcons);
	expect(read.animateGifs).toBe(defaults.animateGifs);
	expect(read.renderJoinAvatars).toBe(defaults.renderJoinAvatars);
	expect(read.theme).toBe(ThemeOption.Light);
	expect(read.accentColor).toBe(defaults.accentColor);
	expect(read.emojiFont).toBeUndefined();
	expect(read.spoilerAction).toBe(defaults.spoilerAction);
	expect(read.nsfwAction).toBe(defaults.nsfwAction);
	expect(read.notificationSound).toBe(defaults.notificationSound);
	expect(read.notificationVolume).toBe(defaults.notificationVolume);
	expect(read.customNotificationSounds).toEqual([]);
});

it("filters malformed entries out of customNotificationSounds and clamps out-of-range volume (TASK-68 P10)", async () => {
	localStorage.setItem(
		"userPreferences",
		JSON.stringify({
			notificationVolume: 250,
			customNotificationSounds: [
				null,
				{name: "ok-single", type: "single", path: "idb://ok"},
				{name: "bad-single", type: "single", path: 123},
				{name: "ok-multi", type: "multiple", paths: ["idb://a", "idb://b"]},
				{name: "bad-multi", type: "multiple", paths: ["idb://a", 7]},
				{name: "ok-seg", type: "segments", path: "idb://s", segments: [[0, 0.5]]},
				{name: "bad-seg", type: "segments", path: "idb://s", segments: "nope"},
			],
		}),
	);

	const read = await getPreferences();
	expect(read.notificationVolume).toBe(100);
	expect(read.customNotificationSounds).toEqual([
		{name: "ok-single", type: "single", path: "idb://ok"},
		{name: "ok-multi", type: "multiple", paths: ["idb://a", "idb://b"]},
		{name: "ok-seg", type: "segments", path: "idb://s", segments: [[0, 0.5]]},
	]);
});

it.each(["null", "[]", '"hello"', "42"])(
	"non-object JSON store %s reads as clean defaults with no stray keys (TASK-68 P10)",
	async (stored) => {
		const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
		localStorage.setItem("userPreferences", stored);

		const read = await getPreferences();
		expect(read).toBeInstanceOf(UserPreferences);
		expect(Object.keys(read)).toEqual(Object.keys(new UserPreferences()));
		expect(read.theme).toBe(ThemeOption.Onyx);
		expect(warn).toHaveBeenCalled();
		warn.mockRestore();
	},
);

it("updatePreferences preserves unknown future keys and keeps prior valid values on invalid patch fields", async () => {
	localStorage.setItem(
		"userPreferences",
		JSON.stringify({
			theme: ThemeOption.Light,
			futureFlag: {enabled: true},
		}),
	);

	await updatePreferences({
		accentColor: "#112233",
		theme: "not-a-theme" as never,
	});

	const raw = JSON.parse(localStorage.getItem("userPreferences") ?? "{}") as Record<
		string,
		unknown
	>;
	expect(raw.futureFlag).toEqual({enabled: true});
	const read = await getPreferences();
	expect(read.theme).toBe(ThemeOption.Light);
	expect(read.accentColor).toBe("#112233");
});

it("TASK-66: migrateOldPreferences removes legacy userinfos.preferences.volume after migrating it", async () => {
	const savedUserinfos = localStorage.getItem("userinfos");
	try {
		localStorage.setItem(
			"userinfos",
			JSON.stringify({currentuser: null, users: {}, preferences: {volume: 40, other: true}}),
		);
		await migrateOldPreferences();
		expect((await getPreferences()).notificationVolume).toBe(40);
		const after = JSON.parse(localStorage.getItem("userinfos")!);
		expect(after.preferences.volume).toBeUndefined();
		expect(after.preferences.other).toBe(true);
	} finally {
		if (savedUserinfos !== null) localStorage.setItem("userinfos", savedUserinfos);
		else localStorage.removeItem("userinfos");
	}
});

it("TASK-66: migrateOldPreferences notes its userinfos cleanup so an active overlay keeps local preferences", async () => {
	const savedUserinfos = localStorage.getItem("userinfos");
	const realSetItem = Storage.prototype.setItem;
	let refuseUserinfos = true;
	vi.spyOn(console, "error").mockImplementation(() => {});
	try {
		localStorage.setItem(
			"userinfos",
			JSON.stringify({currentuser: null, users: {}, preferences: {volume: 40, localFlag: 1}}),
		);
		vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (
			this: Storage,
			key: string,
			value: string,
		) {
			if (this === localStorage && key === "userinfos" && refuseUserinfos) {
				throw new DOMException("The quota has been exceeded.", "QuotaExceededError");
			}
			return realSetItem.call(this, key, value);
		});
		expect(
			saveAccounts(
				JSON.stringify({currentuser: null, users: {}, preferences: {volume: 40, localFlag: 2}}),
			),
		).toBe(false);

		refuseUserinfos = false;
		await migrateOldPreferences();

		const overlaid = JSON.parse(readItem("userinfos")!);
		expect(overlaid.preferences.localFlag).toBe(2);
	} finally {
		vi.restoreAllMocks();
		resetSettingOverlayForTests();
		if (savedUserinfos !== null) localStorage.setItem("userinfos", savedUserinfos);
		else localStorage.removeItem("userinfos");
	}
});
