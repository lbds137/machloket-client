import {afterEach, expect, it, vi} from "vitest";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first).
await import("../../localuser");
const {
	DEFAULT_PRIMARY_COLOR,
	DEFAULT_SECONDARY_COLOR,
	defaultTheme,
	getPreferences,
	LEGACY_DEFAULT_ACCENT_COLOR,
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
	expect((await getPreferences()).theme).toBe(defaultTheme());
	warn.mockRestore();
});

it("a valid store survives the read", async () => {
	// Light, not the BetMidrash default: a default-valued pin can't fail on a dropped field —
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
		expect(read.theme).toBe(defaultTheme());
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

it("defaultTheme follows prefers-color-scheme: light and falls back to BetMidrash", () => {
	const matchMediaSpy = vi.spyOn(window, "matchMedia").mockImplementation((query) => ({
		matches: query === "(prefers-color-scheme: light)",
		media: query,
		onchange: null,
		addListener: () => {},
		removeListener: () => {},
		addEventListener: () => {},
		removeEventListener: () => {},
		dispatchEvent: () => false,
	}));
	try {
		expect(defaultTheme()).toBe(ThemeOption.BetMidrashLight);
		expect(new UserPreferences().theme).toBe(ThemeOption.BetMidrashLight);
	} finally {
		matchMediaSpy.mockRestore();
	}

	const darkSpy = vi.spyOn(window, "matchMedia").mockImplementation((query) => ({
		matches: false,
		media: query,
		onchange: null,
		addListener: () => {},
		removeListener: () => {},
		addEventListener: () => {},
		removeEventListener: () => {},
		dispatchEvent: () => false,
	}));
	try {
		expect(defaultTheme()).toBe(ThemeOption.BetMidrash);
		expect(new UserPreferences().theme).toBe(ThemeOption.BetMidrash);
	} finally {
		darkSpy.mockRestore();
	}
});

it("unpicked default theme is never saved and follows matchMedia dynamically", async () => {
	let isLight = false;
	const spy = vi.spyOn(window, "matchMedia").mockImplementation((query) => ({
		matches: isLight && query === "(prefers-color-scheme: light)",
		media: query,
		onchange: null,
		addListener: () => {},
		removeListener: () => {},
		addEventListener: () => {},
		removeEventListener: () => {},
		dispatchEvent: () => false,
	}));
	try {
		const defaults = new UserPreferences();
		expect(defaults.hasExplicitTheme).toBe(false);
		expect(JSON.parse(JSON.stringify(defaults))).not.toHaveProperty("theme");
		expect(defaults.theme).toBe(ThemeOption.BetMidrash);
		isLight = true;
		expect(defaults.theme).toBe(ThemeOption.BetMidrashLight);

		isLight = false;
		await setPreferences(new UserPreferences({emojiFont: "Twemoji"}));
		const afterSet = JSON.parse(localStorage.getItem("userPreferences") ?? "{}") as Record<
			string,
			unknown
		>;
		expect(afterSet).not.toHaveProperty("theme");
		expect((await getPreferences()).hasExplicitTheme).toBe(false);
		await updatePreferences(new UserPreferences({accentColor: "#654321"}));
		const afterPrefsPatch = JSON.parse(localStorage.getItem("userPreferences") ?? "{}") as Record<
			string,
			unknown
		>;
		expect(afterPrefsPatch).not.toHaveProperty("theme");
		expect((await getPreferences()).hasExplicitTheme).toBe(false);

		await updatePreferences({accentColor: "#123456"});
		const afterUpdate = JSON.parse(localStorage.getItem("userPreferences") ?? "{}") as Record<
			string,
			unknown
		>;
		expect(afterUpdate).not.toHaveProperty("theme");
		const read = await getPreferences();
		expect(read.hasExplicitTheme).toBe(false);
		expect(read.theme).toBe(ThemeOption.BetMidrash);
		isLight = true;
		expect(read.theme).toBe(ThemeOption.BetMidrashLight);
	} finally {
		spy.mockRestore();
	}
});

it("treats pre-v3 saved Onyx as unpicked, keeps every other saved theme, and keeps explicit v3 Onyx", async () => {
	const matchMediaSpy = vi.spyOn(window, "matchMedia").mockImplementation((query) => ({
		matches: query === "(prefers-color-scheme: light)",
		media: query,
		onchange: null,
		addListener: () => {},
		removeListener: () => {},
		addEventListener: () => {},
		removeEventListener: () => {},
		dispatchEvent: () => false,
	}));
	try {
		// Pre-v3 saved Onyx (v2, v1, unversioned) counts as unpicked.
		for (const store of [
			{version: 2, theme: ThemeOption.Onyx},
			{version: 1, theme: ThemeOption.Onyx},
			{theme: ThemeOption.Onyx},
		]) {
			localStorage.setItem("userPreferences", JSON.stringify(store));
			const read = await getPreferences();
			expect(read.version).toBe(3);
			expect(read.hasExplicitTheme).toBe(false);
			expect(read.theme).toBe(ThemeOption.BetMidrashLight);

			await updatePreferences({accentColor: "#224466"});
			const raw = JSON.parse(localStorage.getItem("userPreferences") ?? "{}") as Record<
				string,
				unknown
			>;
			expect(raw.version).toBe(3);
			expect(raw).not.toHaveProperty("theme");
		}

		// Legacy "theme" === "Onyx" also counts as unpicked and is removed after migration.
		localStorage.removeItem("userPreferences");
		localStorage.setItem("theme", ThemeOption.Onyx);
		await migrateOldPreferences();
		const migratedOnyx = await getPreferences();
		expect(migratedOnyx.hasExplicitTheme).toBe(false);
		expect(migratedOnyx.theme).toBe(ThemeOption.BetMidrashLight);
		expect(localStorage.getItem("theme")).toBeNull();
		expect(JSON.parse(localStorage.getItem("userPreferences") ?? "{}")).not.toHaveProperty("theme");

		// Every other pre-v3 saved theme stays as it is even under light OS.
		for (const saved of [
			ThemeOption.Dark,
			ThemeOption.DarkAccent,
			ThemeOption.Fuzzy,
			ThemeOption.Light,
			ThemeOption.White,
			ThemeOption.BetMidrash,
			ThemeOption.BetMidrashLight,
			ThemeOption.BetMidrashAmoled,
		]) {
			localStorage.setItem("userPreferences", JSON.stringify({version: 2, theme: saved}));
			const read = await getPreferences();
			expect(read.hasExplicitTheme, `keeps ${saved}`).toBe(true);
			expect(read.theme, `keeps ${saved}`).toBe(saved);
		}
		localStorage.removeItem("userPreferences");
		localStorage.setItem("theme", ThemeOption.Dark);
		await migrateOldPreferences();
		const migratedDark = await getPreferences();
		expect(migratedDark.hasExplicitTheme).toBe(true);
		expect(migratedDark.theme).toBe(ThemeOption.Dark);
		expect(localStorage.getItem("theme")).toBeNull();

		// An explicit Onyx pick written after this version saves version: 3 and stays Onyx.
		localStorage.setItem("userPreferences", JSON.stringify({version: 2, theme: ThemeOption.Onyx}));
		await updatePreferences({theme: ThemeOption.Onyx});
		const rawExplicit = JSON.parse(localStorage.getItem("userPreferences") ?? "{}") as Record<
			string,
			unknown
		>;
		expect(rawExplicit.version).toBe(3);
		expect(rawExplicit.theme).toBe(ThemeOption.Onyx);
		const explicitOnyx = await getPreferences();
		expect(explicitOnyx.hasExplicitTheme).toBe(true);
		expect(explicitOnyx.theme).toBe(ThemeOption.Onyx);
	} finally {
		matchMediaSpy.mockRestore();
		localStorage.removeItem("theme");
	}
});

it("defaults to version 3 with Machloket violet primary and gold secondary", () => {
	const defaults = new UserPreferences();
	expect(defaults.version).toBe(3);
	expect(defaults.accentColor).toBe(DEFAULT_PRIMARY_COLOR);
	expect(defaults.accentColor).toBe("#8B6CF6");
	expect(defaults.secondaryAccentColor).toBe(DEFAULT_SECONDARY_COLOR);
	expect(defaults.secondaryAccentColor).toBe("#F5A623");
	expect(LEGACY_DEFAULT_ACCENT_COLOR).toBe("#5865F2");
});

it("migrates untouched legacy #5865F2 in pre-v2 stores to #8B6CF6", async () => {
	localStorage.setItem(
		"userPreferences",
		JSON.stringify({version: 1, theme: ThemeOption.Dark, accentColor: "#5865F2"}),
	);
	const v1 = await getPreferences();
	expect(v1.version).toBe(3);
	expect(v1.accentColor).toBe("#8B6CF6");
	expect(v1.secondaryAccentColor).toBe("#F5A623");

	localStorage.setItem(
		"userPreferences",
		JSON.stringify({theme: ThemeOption.Dark, accentColor: "#5865f2"}),
	);
	const unversioned = await getPreferences();
	expect(unversioned.version).toBe(3);
	expect(unversioned.accentColor).toBe("#8B6CF6");
	expect(unversioned.secondaryAccentColor).toBe("#F5A623");
});

it("preserves custom pre-v2 accentColor and explicit v2 #5865f2", async () => {
	localStorage.setItem("userPreferences", JSON.stringify({version: 1, accentColor: "#123456"}));
	const customV1 = await getPreferences();
	expect(customV1.version).toBe(3);
	expect(customV1.accentColor).toBe("#123456");
	expect(customV1.secondaryAccentColor).toBe("#F5A623");

	localStorage.setItem("userPreferences", JSON.stringify({version: 2, accentColor: "#5865f2"}));
	const explicitV2 = await getPreferences();
	expect(explicitV2.version).toBe(3);
	expect(explicitV2.accentColor).toBe("#5865f2");
});

it("persists secondaryAccentColor and coerces invalid hex values to defaults", async () => {
	await updatePreferences({accentColor: "#1a9e8f", secondaryAccentColor: "#f26d5b"});
	const saved = await getPreferences();
	expect(saved.accentColor).toBe("#1a9e8f");
	expect(saved.secondaryAccentColor).toBe("#f26d5b");

	await updatePreferences({accentColor: "#5865f2"});
	expect((await getPreferences()).accentColor).toBe("#5865f2");

	localStorage.setItem(
		"userPreferences",
		JSON.stringify({
			version: 2,
			accentColor: "not-a-color",
			secondaryAccentColor: 123,
		}),
	);
	const coerced = await getPreferences();
	expect(coerced.accentColor).toBe("#8B6CF6");
	expect(coerced.secondaryAccentColor).toBe("#F5A623");
});

it.each([
	{version: "2", accentColor: "#5865F2"},
	{version: Number.NaN, accentColor: "#5865F2"},
	{version: 0, accentColor: "#5865F2"},
	{version: -1, accentColor: " #5865F2 "},
])("treats malformed or pre-v2 version %j as pre-v2 and migrates legacy accent", async (stored) => {
	localStorage.setItem("userPreferences", JSON.stringify(stored));
	const read = await getPreferences();
	expect(read.version).toBe(3);
	expect(read.accentColor).toBe("#8B6CF6");
	expect(read.secondaryAccentColor).toBe("#F5A623");
});

it.each([null, "#fff", "#123456ff", "#8b6cf6; color: red", "rgb(1, 2, 3)", "  "])(
	"rejects invalid or hostile accent string %j and keeps prior valid value",
	async (bad) => {
		localStorage.setItem(
			"userPreferences",
			JSON.stringify({version: 2, accentColor: "#112233", secondaryAccentColor: "#445566"}),
		);
		await updatePreferences({
			accentColor: bad as unknown as string,
			secondaryAccentColor: bad as unknown as string,
		});
		const read = await getPreferences();
		expect(read.accentColor).toBe("#112233");
		expect(read.secondaryAccentColor).toBe("#445566");

		localStorage.setItem(
			"userPreferences",
			JSON.stringify({version: 2, accentColor: bad, secondaryAccentColor: bad}),
		);
		const fallback = await getPreferences();
		expect(fallback.accentColor).toBe("#8B6CF6");
		expect(fallback.secondaryAccentColor).toBe("#F5A623");
	},
);

it("migrates pre-v2 legacy #5865F2 when updatePreferences writes an unrelated field", async () => {
	localStorage.setItem(
		"userPreferences",
		JSON.stringify({version: 1, theme: ThemeOption.Onyx, accentColor: "#5865F2"}),
	);
	await updatePreferences({theme: ThemeOption.Dark});
	const read = await getPreferences();
	expect(read.version).toBe(3);
	expect(read.theme).toBe(ThemeOption.Dark);
	expect(read.accentColor).toBe("#8B6CF6");
	expect(read.secondaryAccentColor).toBe("#F5A623");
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
