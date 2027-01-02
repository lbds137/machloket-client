import {afterEach, beforeEach, expect, it, vi} from "vitest";
import {captureRequests} from "./test/setup";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first).
const {Localuser} = await import("./localuser");
const {Options, Settings} = await import("./settings");
const {I18n} = await import("./i18n");
const {getSensitiveContent, SENSITIVE_CONTENT_ACTIONS} = await import("./utils/sensitiveContent");
const {
	AnimateTristateValue,
	AnimateTristateValues,
	DEFAULT_PRIMARY_COLOR,
	DEFAULT_SECONDARY_COLOR,
	getPreferences,
	setPreferences,
	ThemeOption,
	updatePreferences,
	UserPreferences,
} = await import("./utils/storage/userPreferences");
const {NotificationSoundManager} = await import("./utils/notificationSound");
await I18n.done;

const API = "http://settingsprefs.test/api/v9";

beforeEach(() => {
	localStorage.clear();
});

afterEach(() => {
	vi.restoreAllMocks();
	document.body.replaceChildren();
	document.body.className = "";
	document.documentElement.style.removeProperty("--accent-color");
	document.documentElement.style.removeProperty("--accent-secondary");
	document.documentElement.style.removeProperty("--emoji-font");
	localStorage.clear();
});

/** A Localuser with only the fields the settings builders read. */
function settingsUser(rights: string[] = []) {
	return Object.assign(Object.create(Localuser.prototype), {
		info: {api: API, cdn: "", wellknown: "http://settingsprefs.test"},
		headers: {Authorization: "t"},
		user: {
			id: "me",
			pronouns: "",
			bio: {rawString: ""},
			getpfpsrc: () => "",
			clone: () => ({
				pronouns: "",
				bio: "",
				buildprofile: async () => document.createElement("div"),
			}),
		},
		rights: {allow: 0, hasPermission: (perm: string) => rights.includes(perm)},
		inrelation: new Set(),
		channelids: new Map(),
		userinfo: {localuserStore: {guilds: {}, channels: {}, user: {}}},
		userMap: new Map(),
		guilds: [],
		trace: [],
	}) as unknown as InstanceType<typeof Localuser>;
}

/** Stubs every build-time GET of showusersettings. */
function stubUserSettings() {
	captureRequests(API + "/users/@me/connections", () => Response.json([]));
	captureRequests(API + "/connections", () => Response.json({github: {enabled: true}}));
	captureRequests(API + "/teams", () => Response.json([]));
	captureRequests(API + "/applications", () => Response.json([]));
	captureRequests(API + "/policies/instance/", () => Response.json({instanceName: "T"}));
	captureRequests(API + "/auth/sessions", () => Response.json({user_sessions: []}));
}

type CapturedSelect = {
	label: string;
	options: readonly string[];
	index: number;
	select: WeakRef<HTMLSelectElement>;
	submit(): void;
};

type CapturedColor = {
	label: string;
	input: WeakRef<HTMLInputElement>;
	submit(): void;
};

async function openSettings() {
	stubUserSettings();
	vi.spyOn(NotificationSoundManager, "playFromPreferences").mockResolvedValue();
	const selects = vi.spyOn(Options.prototype, "addSelect");
	const colors = vi.spyOn(Options.prototype, "addColorInput");
	let capturedSettings: InstanceType<typeof Settings> | undefined;
	const origShow = Settings.prototype.show;
	vi.spyOn(Settings.prototype, "show").mockImplementation(function (
		this: InstanceType<typeof Settings>,
		...args
	) {
		capturedSettings = this;
		return origShow.apply(this, args);
	});
	await settingsUser().showusersettings();
	const selectByLabel = (label: string) => {
		const found = selects.mock.results
			.map((r) => r.value as CapturedSelect)
			.find((s) => s?.label === label);
		expect(found, `select ${label} was built`).toBeDefined();
		return found!;
	};
	const colorByLabel = (label: string) => {
		const found = colors.mock.results
			.map((r) => r.value as CapturedColor)
			.find((c) => c?.label === label);
		expect(found, `color input ${label} was built`).toBeDefined();
		return found!;
	};
	return {selectByLabel, colorByLabel, settings: capturedSettings!};
}

function changeSelect(select: CapturedSelect, index: number) {
	const el = select.select.deref()!;
	el.selectedIndex = index;
	el.dispatchEvent(new Event("change"));
}

function changeColor(color: CapturedColor, value: string) {
	const el = color.input.deref()!;
	el.value = value;
	el.dispatchEvent(new Event("input"));
	color.submit();
}

it("keeps NSFW and spoiler Block selections after later volume or accent writes", async () => {
	const {selectByLabel, colorByLabel} = await openSettings();
	const blockIndex = SENSITIVE_CONTENT_ACTIONS.indexOf("block");

	changeSelect(selectByLabel(I18n.localuser.nsfwContent()), blockIndex);
	await vi.waitFor(async () => {
		expect((await getSensitiveContent()).nsfw).toBe("block");
	});

	const volume = document.querySelector<HTMLInputElement>('input[type="range"]');
	expect(volume).not.toBeNull();
	volume!.value = "40";
	volume!.dispatchEvent(new Event("change"));
	await vi.waitFor(async () => {
		expect((await getPreferences()).notificationVolume).toBe(40);
	});
	expect((await getSensitiveContent()).nsfw).toBe("block");

	changeSelect(selectByLabel(I18n.localuser.spoilerContent()), blockIndex);
	await vi.waitFor(async () => {
		expect((await getSensitiveContent()).spoilers).toBe("block");
	});

	changeColor(colorByLabel(I18n.localuser.accentColor()), "#123456");
	await vi.waitFor(async () => {
		expect((await getPreferences()).accentColor).toBe("#123456");
	});
	expect(await getSensitiveContent()).toEqual({spoilers: "block", nsfw: "block"});
});

it("persists a theme change from the theme select (control)", async () => {
	const {selectByLabel} = await openSettings();
	const themeSelect = selectByLabel(I18n.localuser["theme:"]());
	const lightIndex = themeSelect.options.indexOf(I18n.localuser.themeNames.Light());
	expect(lightIndex).toBeGreaterThanOrEqual(0);

	changeSelect(themeSelect, lightIndex);
	themeSelect.submit();
	await vi.waitFor(() => {
		expect(document.body.className).toBe("Light-theme");
	});

	expect((await getPreferences()).theme).toBe(ThemeOption.Light);
});

it("persists both theme and accent when their submits run synchronously together", async () => {
	const {selectByLabel, colorByLabel} = await openSettings();
	const themeSelect = selectByLabel(I18n.localuser["theme:"]());
	const accentInput = colorByLabel(I18n.localuser.accentColor());
	const lightIndex = themeSelect.options.indexOf(I18n.localuser.themeNames.Light());
	expect(lightIndex).toBeGreaterThanOrEqual(0);

	changeSelect(themeSelect, lightIndex);
	const colorEl = accentInput.input.deref()!;
	colorEl.value = "#abcdef";
	colorEl.dispatchEvent(new Event("input"));

	themeSelect.submit();
	accentInput.submit();

	await vi.waitFor(async () => {
		expect((await getPreferences()).accentColor).toBe("#abcdef");
	});
	expect((await getPreferences()).theme).toBe(ThemeOption.Light);
});

it("persists both GIF and icon animation selects when their submits run synchronously together", async () => {
	const {selectByLabel} = await openSettings();
	const gifSelect = selectByLabel(I18n.accessibility.playGif());
	const iconSelect = selectByLabel(I18n.accessibility.playIcon());

	changeSelect(gifSelect, AnimateTristateValues.indexOf(AnimateTristateValue.Always));
	changeSelect(iconSelect, AnimateTristateValues.indexOf(AnimateTristateValue.Never));

	gifSelect.submit();
	iconSelect.submit();

	await vi.waitFor(async () => {
		expect((await getPreferences()).animateIcons).toBe(AnimateTristateValue.Never);
	});
	expect((await getPreferences()).animateGifs).toBe(AnimateTristateValue.Always);
});

it("persists an accent color change (control)", async () => {
	const {colorByLabel} = await openSettings();

	changeColor(colorByLabel(I18n.localuser.accentColor()), "#abcdef");

	await vi.waitFor(async () => {
		expect((await getPreferences()).accentColor).toBe("#abcdef");
	});
});

it("omits emojiFont from the stored preferences object when cleared to none", async () => {
	await setPreferences(new UserPreferences({emojiFont: "Twemoji"}));
	expect(JSON.parse(localStorage.getItem("userPreferences") || "{}")).toHaveProperty(
		"emojiFont",
		"Twemoji",
	);
	const {selectByLabel} = await openSettings();
	const emojiSelect = selectByLabel(I18n.emojiSelect());

	changeSelect(emojiSelect, 0);
	emojiSelect.submit();

	await vi.waitFor(async () => {
		expect((await getPreferences()).emojiFont).toBeUndefined();
	});
	const stored = JSON.parse(localStorage.getItem("userPreferences") || "{}") as Record<
		string,
		unknown
	>;
	expect(stored).not.toHaveProperty("emojiFont");
});

it("setLanguage does not clobber an accentColor write that lands while I18n.create is in flight", async () => {
	let resolveCreate!: () => void;
	const createSpy = vi.spyOn(I18n, "create").mockImplementation(
		() =>
			new Promise<void>((r) => {
				resolveCreate = r;
			}),
	);

	I18n.setLanguage("fr");
	await vi.waitFor(() => {
		expect(createSpy).toHaveBeenCalledWith("fr");
	});

	await updatePreferences({accentColor: "#112233"});
	resolveCreate();

	await vi.waitFor(async () => {
		expect((await getPreferences()).locale).toBe("fr");
	});
	expect((await getPreferences()).accentColor).toBe("#112233");
});

it("live-previews primary and secondary colors and reverts on close without saving", async () => {
	await setPreferences(
		new UserPreferences({accentColor: "#112233", secondaryAccentColor: "#445566"}),
	);
	const {colorByLabel, settings} = await openSettings();
	const primary = colorByLabel(I18n.localuser.accentColor());
	const secondary = colorByLabel(I18n.localuser.secondaryAccentColor());

	const pEl = primary.input.deref()!;
	pEl.value = "#1a9e8f";
	pEl.dispatchEvent(new Event("input"));
	expect(document.documentElement.style.getPropertyValue("--accent-color")).toBe("#1a9e8f");

	const sEl = secondary.input.deref()!;
	sEl.value = "#f26d5b";
	sEl.dispatchEvent(new Event("input"));
	expect(document.documentElement.style.getPropertyValue("--accent-color")).toBe("#1a9e8f");
	expect(document.documentElement.style.getPropertyValue("--accent-secondary")).toBe("#f26d5b");

	// Not saved yet.
	expect((await getPreferences()).accentColor).toBe("#112233");
	expect((await getPreferences()).secondaryAccentColor).toBe("#445566");

	settings.hide();
	expect(document.documentElement.style.getPropertyValue("--accent-color")).toBe("#112233");
	expect(document.documentElement.style.getPropertyValue("--accent-secondary")).toBe("#445566");
});

it("reset buttons restore defaults, disable at default, and persist on save", async () => {
	await setPreferences(
		new UserPreferences({accentColor: "#1a9e8f", secondaryAccentColor: "#f26d5b"}),
	);
	const {colorByLabel} = await openSettings();
	const primary = colorByLabel(I18n.localuser.accentColor());
	const secondary = colorByLabel(I18n.localuser.secondaryAccentColor());

	const pReset = primary.input
		.deref()!
		.parentElement!.querySelector<HTMLButtonElement>("button.colorResetBtn")!;
	const sReset = secondary.input
		.deref()!
		.parentElement!.querySelector<HTMLButtonElement>("button.colorResetBtn")!;
	expect(pReset).not.toBeNull();
	expect(sReset).not.toBeNull();
	expect(pReset.disabled).toBe(false);
	expect(sReset.disabled).toBe(false);

	pReset.click();
	expect(pReset.disabled).toBe(true);
	expect(document.documentElement.style.getPropertyValue("--accent-color")).toBe(
		DEFAULT_PRIMARY_COLOR.toLowerCase(),
	);

	sReset.click();
	expect(sReset.disabled).toBe(true);
	expect(document.documentElement.style.getPropertyValue("--accent-secondary")).toBe(
		DEFAULT_SECONDARY_COLOR.toLowerCase(),
	);

	primary.submit();
	secondary.submit();
	await vi.waitFor(async () => {
		const saved = await getPreferences();
		expect(saved.accentColor).toBe(DEFAULT_PRIMARY_COLOR.toLowerCase());
		expect(saved.secondaryAccentColor).toBe(DEFAULT_SECONDARY_COLOR.toLowerCase());
	});
});

it("persists both primary and secondary colors together", async () => {
	const {colorByLabel} = await openSettings();
	const primary = colorByLabel(I18n.localuser.accentColor());
	const secondary = colorByLabel(I18n.localuser.secondaryAccentColor());

	changeColor(primary, "#22aa77");
	changeColor(secondary, "#ee8833");
	await vi.waitFor(async () => {
		const saved = await getPreferences();
		expect(saved.accentColor).toBe("#22aa77");
		expect(saved.secondaryAccentColor).toBe("#ee8833");
	});
});

it("saving another Appearance setting without touching Theme keeps theme unpicked, while picking Onyx persists v3 Onyx", async () => {
	const {selectByLabel, colorByLabel} = await openSettings();
	const themeSelect = selectByLabel(I18n.localuser["theme:"]());
	const accentInput = colorByLabel(I18n.localuser.accentColor());

	// Submit both without changing themeSelect (mirrors clicking Save after editing accent only).
	const colorEl = accentInput.input.deref()!;
	colorEl.value = "#336699";
	colorEl.dispatchEvent(new Event("input"));
	themeSelect.submit();
	accentInput.submit();

	await vi.waitFor(async () => {
		expect((await getPreferences()).accentColor).toBe("#336699");
	});
	const rawUnpicked = JSON.parse(localStorage.getItem("userPreferences") ?? "{}") as Record<
		string,
		unknown
	>;
	expect(rawUnpicked).not.toHaveProperty("theme");
	expect((await getPreferences()).hasExplicitTheme).toBe(false);

	// Picking Onyx explicitly saves version 3 with theme: "Onyx".
	const onyxIndex = themeSelect.options.indexOf(I18n.localuser.themeNames.Onyx());
	expect(onyxIndex).toBeGreaterThanOrEqual(0);
	changeSelect(themeSelect, onyxIndex);
	themeSelect.submit();

	await vi.waitFor(async () => {
		expect(document.body.className).toBe("Onyx-theme");
	});
	const rawOnyx = JSON.parse(localStorage.getItem("userPreferences") ?? "{}") as Record<
		string,
		unknown
	>;
	expect(rawOnyx.version).toBe(3);
	expect(rawOnyx.theme).toBe(ThemeOption.Onyx);
	expect((await getPreferences()).hasExplicitTheme).toBe(true);
});
