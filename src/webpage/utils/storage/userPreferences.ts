import type {NotificationSoundConfig} from "../notificationSound.js";
import {isSafeKey} from "../safeKey.js";
import {
	clearSettingOverlay,
	notePartialAccountsWrite,
	readItem,
	saveSetting,
	updateExistingSettingOverlay,
} from "./settingOverlay.js";
import {trySetItem} from "./trySetItem.js";

// Async in order to account for maybe some day Spacebar supporting account data...
export const enum AnimateTristateValue {
	Always = "always",
	OnlyOnHover = "hover",
	Never = "never",
}
export const AnimateTristateValues = [
	AnimateTristateValue.Always,
	AnimateTristateValue.OnlyOnHover,
	AnimateTristateValue.Never,
];
export const DEFAULT_ANIMATE_GIFS: AnimateTristateValue = AnimateTristateValue.OnlyOnHover;

export const enum ThemeOption {
	BetMidrash = "BetMidrash",
	BetMidrashLight = "BetMidrash-Light",
	BetMidrashAmoled = "BetMidrash-AMOLED",
	Onyx = "Onyx",
	Dark = "Dark",
	DarkAccent = "Dark-Accent",
	Fuzzy = "Fuzzy",
	Light = "Light",
	White = "WHITE",
}
export const BETMIDRASH_THEME_FAMILY: readonly ThemeOption[] = [
	ThemeOption.BetMidrash,
	ThemeOption.BetMidrashLight,
	ThemeOption.BetMidrashAmoled,
];
export const CLASSIC_THEME_OPTIONS: readonly ThemeOption[] = [
	ThemeOption.Onyx,
	ThemeOption.Dark,
	ThemeOption.DarkAccent,
	ThemeOption.Fuzzy,
	ThemeOption.Light,
	ThemeOption.White,
];
export const ThemeOptionValues: readonly ThemeOption[] = [
	...BETMIDRASH_THEME_FAMILY,
	...CLASSIC_THEME_OPTIONS,
];

/** Default theme for users with no saved choice: follows system light preference. */
export function defaultTheme(): ThemeOption {
	if (
		typeof window !== "undefined" &&
		typeof window.matchMedia === "function" &&
		window.matchMedia("(prefers-color-scheme: light)")?.matches
	) {
		return ThemeOption.BetMidrashLight;
	}
	return ThemeOption.BetMidrash;
}

export const LEGACY_DEFAULT_ACCENT_COLOR = "#5865F2";
export const DEFAULT_PRIMARY_COLOR = "#8B6CF6";
export const DEFAULT_SECONDARY_COLOR = "#F5A623";
const HEX_COLOR_RE = /^#[0-9a-f]{6}$/i;

export type ContentAction = "show" | "blur" | "block";
export const ContentActionValues: ContentAction[] = ["show", "blur", "block"];

function isNotificationSoundConfig(value: unknown): value is NotificationSoundConfig {
	if (!value || typeof value !== "object" || Array.isArray(value)) return false;
	const s = value as Record<string, unknown>;
	if (typeof s.name !== "string" || s.name.length === 0) return false;
	if (s.type === "single") {
		return typeof s.path === "string";
	}
	if (s.type === "multiple") {
		return Array.isArray(s.paths) && s.paths.every((p) => typeof p === "string");
	}
	if (s.type === "segments") {
		return (
			typeof s.path === "string" &&
			Array.isArray(s.segments) &&
			s.segments.every(
				(seg) =>
					Array.isArray(seg) &&
					seg.length === 2 &&
					typeof seg[0] === "number" &&
					Number.isFinite(seg[0]) &&
					typeof seg[1] === "number" &&
					Number.isFinite(seg[1]),
			)
		);
	}
	return false;
}

function applyValidPreferences(target: UserPreferences, rawInput: Record<string, unknown>): void {
	const raw = rawInput instanceof UserPreferences ? rawInput.toJSON() : rawInput;
	if (typeof raw.version === "number" && Number.isFinite(raw.version) && raw.version >= 1) {
		target.version = raw.version;
	}
	if (typeof raw.locale === "string" && raw.locale.length > 0) {
		target.locale = raw.locale;
	}
	if (AnimateTristateValues.includes(raw.animateIcons as AnimateTristateValue)) {
		target.animateIcons = raw.animateIcons as AnimateTristateValue;
	}
	if (AnimateTristateValues.includes(raw.animateGifs as AnimateTristateValue)) {
		target.animateGifs = raw.animateGifs as AnimateTristateValue;
	}
	if (typeof raw.renderJoinAvatars === "boolean") {
		target.renderJoinAvatars = raw.renderJoinAvatars;
	}
	if (ThemeOptionValues.includes(raw.theme as ThemeOption)) {
		target.theme = raw.theme as ThemeOption;
	}
	if (typeof raw.accentColor === "string") {
		const trimmed = raw.accentColor.trim();
		if (HEX_COLOR_RE.test(trimmed)) {
			target.accentColor = trimmed;
		}
	}
	if (typeof raw.secondaryAccentColor === "string") {
		const trimmed = raw.secondaryAccentColor.trim();
		if (HEX_COLOR_RE.test(trimmed)) {
			target.secondaryAccentColor = trimmed;
		}
	}
	if (Object.prototype.hasOwnProperty.call(raw, "emojiFont")) {
		if (typeof raw.emojiFont === "string") {
			target.emojiFont = raw.emojiFont;
		} else if (raw.emojiFont === undefined) {
			target.emojiFont = undefined;
		}
	}
	if (ContentActionValues.includes(raw.spoilerAction as ContentAction)) {
		target.spoilerAction = raw.spoilerAction as ContentAction;
	}
	if (ContentActionValues.includes(raw.nsfwAction as ContentAction)) {
		target.nsfwAction = raw.nsfwAction as ContentAction;
	}
	if (typeof raw.notificationSound === "string" && raw.notificationSound.length > 0) {
		target.notificationSound = raw.notificationSound;
	}
	if (typeof raw.notificationVolume === "number" && Number.isFinite(raw.notificationVolume)) {
		target.notificationVolume = Math.max(0, Math.min(100, raw.notificationVolume));
	}
	if (Array.isArray(raw.customNotificationSounds)) {
		target.customNotificationSounds =
			raw.customNotificationSounds.filter(isNotificationSoundConfig);
	}
}

export class UserPreferences {
	/** Bump when a stored-shape change needs a migration; parseStoredPreferences reads it.
	 * Stores written before v2 upgrade untouched legacy accent defaults on read; stores written
	 * before v3 treat a saved Onyx theme (which had no explicit-pick record) as unpicked so it
	 * follows the OS-aware BetMidrash default while keeping every other saved theme as-is. */
	version: number = 3;

	locale: string = navigator.language || "en";

	// render settings
	animateIcons: AnimateTristateValue = AnimateTristateValue.OnlyOnHover;
	animateGifs: AnimateTristateValue = DEFAULT_ANIMATE_GIFS;
	renderJoinAvatars: boolean = true;
	#theme?: ThemeOption;
	accentColor: string = DEFAULT_PRIMARY_COLOR;
	secondaryAccentColor: string = DEFAULT_SECONDARY_COLOR;
	emojiFont?: string;
	spoilerAction: ContentAction = "blur";
	nsfwAction: ContentAction = "blur";

	notificationSound: string = "Default";
	notificationVolume: number = 75;
	customNotificationSounds: NotificationSoundConfig[] = [];

	get theme(): ThemeOption {
		return this.#theme ?? defaultTheme();
	}
	set theme(value: ThemeOption) {
		this.#theme = value;
	}
	get hasExplicitTheme(): boolean {
		return this.#theme !== undefined;
	}
	clearThemeChoice(): void {
		this.#theme = undefined;
	}
	toJSON(): Record<string, unknown> {
		const out: Record<string, unknown> = {...(this as unknown as Record<string, unknown>)};
		if (this.#theme !== undefined) {
			out.theme = this.#theme;
		}
		return out;
	}

	constructor(init?: Partial<UserPreferences>) {
		if (!init || typeof init !== "object" || Array.isArray(init)) return;
		if (init instanceof UserPreferences) {
			applyValidPreferences(this, init.toJSON());
			return;
		}
		applyValidPreferences(this, init as Record<string, unknown>);
	}
}

function readRawPreferences(): Record<string, unknown> | null {
	try {
		const parsed: unknown = JSON.parse(readItem("userPreferences") || "{}");
		if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
			console.warn("userPreferences store is malformed, using defaults", parsed);
			return null;
		}
		return parsed as Record<string, unknown>;
	} catch (error) {
		// i18n awaits this at module load: a corrupt store must not kill boot. Defaults win;
		// the next setPreferences overwrites the bad payload.
		console.warn("userPreferences store is malformed, using defaults", error);
		return null;
	}
}

function parseStoredPreferences(raw: Record<string, unknown>): UserPreferences {
	const rawVersion =
		typeof raw.version === "number" && Number.isFinite(raw.version) ? raw.version : 0;
	const isPreV2 = rawVersion < 2;
	const isPreV3 = rawVersion < 3;
	const prefs = new UserPreferences(raw as Partial<UserPreferences>);
	if (isPreV2 && prefs.accentColor.toUpperCase() === LEGACY_DEFAULT_ACCENT_COLOR) {
		prefs.accentColor = DEFAULT_PRIMARY_COLOR;
	}
	if (isPreV3) {
		if (prefs.hasExplicitTheme && prefs.theme === ThemeOption.Onyx) {
			prefs.clearThemeChoice();
		}
		prefs.version = 3;
	}
	return prefs;
}

function readPreferences(): UserPreferences {
	const raw = readRawPreferences();
	return raw ? parseStoredPreferences(raw) : new UserPreferences();
}

export async function getPreferences(): Promise<UserPreferences> {
	return readPreferences();
}

/** Synchronous read for boot-time styling before first paint; parseStoredPreferences applies v2 accent migration on every read. */
export function getPreferencesSync(): UserPreferences {
	return readPreferences();
}

/** Overwrites stored preferences with `prefs`. Note: unlike `updatePreferences`, this serializes
 * only known `UserPreferences` fields and therefore drops any unknown keys on disk. */
export async function setPreferences(prefs: UserPreferences): Promise<void> {
	const value = JSON.stringify(prefs);
	if (trySetItem("userPreferences", value)) clearSettingOverlay("userPreferences");
	else updateExistingSettingOverlay("userPreferences", value);
}

export async function updatePreferences(patch: Partial<UserPreferences>): Promise<void> {
	// The read and write stay in one tick because Options.submit runs handlers synchronously.
	const raw = readRawPreferences();
	const prefs = raw ? parseStoredPreferences(raw) : new UserPreferences();
	applyValidPreferences(prefs, patch as Record<string, unknown>);
	const merged: Record<string, unknown> = {};
	if (raw) {
		for (const key of Object.keys(raw)) {
			if (isSafeKey(key)) {
				merged[key] = raw[key];
			}
		}
	}
	Object.assign(merged, prefs.toJSON());
	if (!prefs.hasExplicitTheme) delete merged.theme;
	saveSetting("userPreferences", JSON.stringify(merged));
}

//region Migration from untyped storage
// Runs on every boot. It writes only when something changed (a full store refuses the write,
// and this module is awaited at load, so a throw here stops the app booting), and it drops a
// legacy key only once its value is saved in userPreferences.
// Note: when migration writes, serializing `new UserPreferences(prefs)` drops unknown keys
// on disk (unlike `updatePreferences`, which merges onto the raw stored object).
export async function migrateOldPreferences(): Promise<void> {
	const prefs = await getPreferences();
	const migratedKeys: string[] = [];

	const oldAnimateGifs = localStorage.getItem("gifSetting");
	if (oldAnimateGifs !== null) {
		prefs.animateGifs = oldAnimateGifs as AnimateTristateValue;
		migratedKeys.push("gifSetting");
	}

	const oldAnimateIcons = localStorage.getItem("iconSetting");
	if (oldAnimateIcons !== null) {
		prefs.animateIcons = oldAnimateIcons as AnimateTristateValue;
		migratedKeys.push("iconSetting");
	}

	const oldTheme = localStorage.getItem("theme");
	if (oldTheme !== null) {
		// Pre-v3 legacy Onyx had no record of an explicit pick, so it counts as unpicked.
		if (oldTheme !== ThemeOption.Onyx && ThemeOptionValues.includes(oldTheme as ThemeOption)) {
			prefs.theme = oldTheme as ThemeOption;
		}
		migratedKeys.push("theme");
	}

	const oldLocale = localStorage.getItem("locale");
	if (oldLocale !== null) {
		prefs.locale = oldLocale;
		migratedKeys.push("locale");
	}

	const oldEmojiFont = localStorage.getItem("emoji-font");
	if (oldEmojiFont !== null) {
		prefs.emojiFont = oldEmojiFont;
		migratedKeys.push("emoji-font");
	}

	let volumeChanged = false;
	let legacyVolumeFound = false;
	let parsedUserinfos: {preferences?: Record<string, unknown>} | null = null;
	const userinfosRaw = localStorage.getItem("userinfos");
	if (userinfosRaw) {
		try {
			const userinfos: unknown = JSON.parse(userinfosRaw);
			if (
				userinfos &&
				typeof userinfos === "object" &&
				!Array.isArray(userinfos) &&
				(userinfos as {preferences?: unknown}).preferences &&
				typeof (userinfos as {preferences?: unknown}).preferences === "object" &&
				!Array.isArray((userinfos as {preferences?: unknown}).preferences)
			) {
				const legacyPrefs = (userinfos as {preferences: Record<string, unknown>}).preferences;
				if (Object.hasOwn(legacyPrefs, "volume")) {
					legacyVolumeFound = true;
					parsedUserinfos = userinfos as {preferences: Record<string, unknown>};
					const oldVolume = legacyPrefs.volume;
					if (
						typeof oldVolume === "number" &&
						Number.isFinite(oldVolume) &&
						prefs.notificationVolume === 75 &&
						oldVolume !== 75
					) {
						prefs.notificationVolume = oldVolume;
						volumeChanged = true;
					}
				}
			}
			// The legacy userinfos.preferences.notisound maps to "Default" whatever it holds,
			// which is already the default: nothing to carry over.
		} catch {
			// ignore malformed userinfos
		}
	}

	if (migratedKeys.length === 0 && !volumeChanged && !legacyVolumeFound) return;
	let prefsSaved = true;
	if (migratedKeys.length > 0 || volumeChanged) {
		prefsSaved = trySetItem("userPreferences", JSON.stringify(new UserPreferences(prefs)));
		if (prefsSaved) {
			clearSettingOverlay("userPreferences");
			for (const key of migratedKeys) localStorage.removeItem(key);
		}
	}
	if (prefsSaved && legacyVolumeFound && parsedUserinfos?.preferences) {
		delete parsedUserinfos.preferences.volume;
		const cleaned = JSON.stringify(parsedUserinfos);
		if (trySetItem("userinfos", cleaned)) notePartialAccountsWrite(cleaned);
	}
}

await migrateOldPreferences();
//endregion
