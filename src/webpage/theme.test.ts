import {afterEach, expect, it, vi} from "vitest";
import {userEvent} from "vitest/browser";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first).
const {Localuser} = await import("./localuser");
const {setTheme, watchSystemTheme} = await import("./utils/utils");
const {Settings} = await import("./settings");

afterEach(() => {
	document.body.className = "";
	document.documentElement.style.removeProperty("--accent-color");
	document.documentElement.style.removeProperty("--accent-secondary");
});

// A pin, not red-first: the picker and the enum can only be proven together on the phone
// (the CSS itself has no behaviour to test).
it("setTheme applies the Onyx body class the picker writes", async () => {
	await setTheme("Onyx");

	expect(document.body.className).toBe("Onyx-theme");
});

it("BetMidrash family is the default theme for fresh accounts, following light scheme", async () => {
	const {UserPreferences, ThemeOption} = await import("./utils/storage/userPreferences");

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
		expect(new UserPreferences().theme).toBe(ThemeOption.BetMidrash);
	} finally {
		darkSpy.mockRestore();
	}

	const lightSpy = vi.spyOn(window, "matchMedia").mockImplementation((query) => ({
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
		expect(new UserPreferences().theme).toBe(ThemeOption.BetMidrashLight);
	} finally {
		lightSpy.mockRestore();
	}
});

it("setTheme applies the Fuzzy body class the picker writes", async () => {
	await setTheme("Fuzzy");

	expect(document.body.className).toBe("Fuzzy-theme");
});

it("the theme picker groups the BetMidrash family first under Machloket and keeps classic themes below", async () => {
	// The picker's list is built in showusersettings (localuser.ts): inspect both the addSelect
	// call arguments and the rendered <optgroup> structure.
	const options = Object.getPrototypeOf(new Settings("").addButton("probe"));
	const select = vi.spyOn(options, "addSelect");
	try {
		const hypo = {pronouns: "", bio: "", buildprofile: async () => document.createElement("div")};
		const localuser = Object.assign(Object.create(Localuser.prototype), {
			user: {pronouns: "", bio: {rawString: ""}, getpfpsrc: () => "", clone: () => hypo},
			updateProfile: () => {},
		});
		// The tabs after the profile may fail on this stub user; the themes tab is built before that.
		await localuser.showusersettings().catch(() => {});
		const callIndex = select.mock.calls.findIndex((c) =>
			(c[2] as readonly string[]).includes("Onyx"),
		);

		expect(callIndex).toBeGreaterThanOrEqual(0);
		const themes = select.mock.calls[callIndex][2] as readonly string[];
		expect(themes.slice(0, 3)).toEqual(["BetMidrash", "BetMidrash Light", "BetMidrash AMOLED"]);
		expect(themes.slice(3)).toEqual(
			expect.arrayContaining(["Onyx", "Dark", "Dark-Accent", "Fuzzy", "Light", "WHITE"]),
		);
		expect(themes).toHaveLength(9);

		const selectInput = select.mock.results[callIndex].value as {generateHTML: () => HTMLElement};
		const themeSelectEl = selectInput.generateHTML().querySelector("select");
		expect(themeSelectEl).not.toBeNull();
		const groups = [...themeSelectEl!.querySelectorAll("optgroup")];
		expect(groups.map((g) => g.label)).toEqual(["Machloket", "Classic"]);
		expect([...groups[0].querySelectorAll("option")].map((o) => o.textContent)).toEqual([
			"BetMidrash",
			"BetMidrash Light",
			"BetMidrash AMOLED",
		]);
		expect(groups[1].querySelectorAll("option")).toHaveLength(6);
	} finally {
		select.mockRestore();
	}
});

it("the Fuzzy class computes Fuzzy's own variables, not the base's", async () => {
	// Loaded the way the app does it (index.html's <link href="/themes.css">): a fetch of the
	// URL would come back as Vite's JS module, not CSS.
	const link = document.createElement("link");
	link.rel = "stylesheet";
	link.href = "/themes.css";
	await new Promise((resolve, reject) => {
		link.onload = resolve;
		link.onerror = reject;
		document.head.append(link);
	});
	try {
		await setTheme("Fuzzy");
		const computed = getComputedStyle(document.body);

		// Neither value exists outside the Fuzzy block, so a missing block reads as "".
		expect(computed.getPropertyValue("--channel-selected").trim()).toBe("#121515");
		expect(computed.getPropertyValue("--link").trim()).toBe("#9ce6ff");
	} finally {
		link.remove();
	}
});

it("setTheme applies BetMidrash, BetMidrash-Light, and BetMidrash-AMOLED body classes", async () => {
	await setTheme("BetMidrash");
	expect(document.body.className).toBe("BetMidrash-theme");

	await setTheme("BetMidrash-Light");
	expect(document.body.className).toBe("BetMidrash-Light-theme");

	await setTheme("BetMidrash-AMOLED");
	expect(document.body.className).toBe("BetMidrash-AMOLED-theme");
});

function resolveCssColor(expr: string): string {
	const probe = document.createElement("span");
	probe.style.backgroundColor = expr;
	document.body.append(probe);
	const resolved = getComputedStyle(probe).backgroundColor;
	probe.remove();
	return resolved;
}

it("BetMidrash, BetMidrash-Light, and BetMidrash-AMOLED apply their palettes and keep the lattice sign-in only", async () => {
	const link = document.createElement("link");
	link.rel = "stylesheet";
	link.href = "/themes.css";
	await new Promise((resolve, reject) => {
		link.onload = resolve;
		link.onerror = reject;
		document.head.append(link);
	});
	const bg = document.createElement("div");
	bg.className = "background solidBackground";
	const nonSolidBg = document.createElement("div");
	nonSolidBg.className = "background";
	const auth = document.createElement("div");
	auth.className = "authBrand";
	const nonSolidAuth = document.createElement("div");
	nonSolidAuth.className = "authBrand";
	bg.append(auth);
	nonSolidBg.append(nonSolidAuth);
	const modal = document.createElement("div");
	modal.className = "dialogModal";
	const modalBrand = document.createElement("div");
	modalBrand.className = "authBrand";
	const form = document.createElement("form");
	form.className = "FormSettings";
	const submit = document.createElement("button");
	submit.type = "submit";
	submit.style.transition = "none";
	form.append(submit);
	modal.append(modalBrand, form);
	const chat = document.createElement("div");
	chat.id = "channelw";
	document.body.append(bg, nonSolidBg, modal, chat);
	try {
		await setTheme("BetMidrash");
		let computed = getComputedStyle(document.body);
		expect(computed.getPropertyValue("--primary-bg").trim()).toBe("#0e1019");
		expect(computed.getPropertyValue("--channels-bg").trim()).toBe("#121522");
		expect(computed.getPropertyValue("--servers-bg").trim()).toBe("#0b0d15");
		expect(computed.getPropertyValue("--secondary-bg").trim()).toBe("#141827");
		expect(computed.getPropertyValue("--link").trim()).toBe("#8dc8ff");
		expect(computed.getPropertyValue("--yellow").trim()).toBe("#e3b868");
		expect(getComputedStyle(bg).backgroundImage).not.toBe("none");
		expect(getComputedStyle(nonSolidBg).backgroundImage).not.toBe("none");
		expect(getComputedStyle(nonSolidBg).backgroundColor).toBe("rgba(11, 13, 23, 0.94)");
		expect(getComputedStyle(chat).backgroundImage).toBe("none");
		const expectedBg = resolveCssColor("var(--primary-button-bg)");
		const expectedHoverBg = resolveCssColor(
			"color-mix(in srgb, var(--primary-button-bg), black 20%)",
		);
		expect(getComputedStyle(submit).backgroundColor).toBe(expectedBg);
		expect(getComputedStyle(modal).borderTopColor).toBe(
			resolveCssColor("var(--accent-secondary-edge)"),
		);
		submit.disabled = true;
		await userEvent.hover(submit);
		expect(submit.matches(":hover"), "disabled submit is hovered").toBe(true);
		expect(getComputedStyle(submit).backgroundColor, "disabled submit stays base primary").toBe(
			expectedBg,
		);
		await userEvent.unhover(submit);
		submit.disabled = false;
		submit.setAttribute("aria-busy", "true");
		submit.focus();
		expect(submit.matches(":focus-visible"), "aria-busy submit matches :focus-visible").toBe(true);
		expect(getComputedStyle(submit).backgroundColor, "aria-busy submit stays base primary").toBe(
			expectedBg,
		);
		submit.removeAttribute("aria-busy");
		expect(submit.matches(":focus-visible"), "enabled submit matches :focus-visible").toBe(true);
		expect(
			getComputedStyle(submit).backgroundColor,
			"enabled focused submit uses darkened primary",
		).toBe(expectedHoverBg);
		submit.blur();

		// Changing --accent-color dynamically updates the auth submit button.
		document.documentElement.style.setProperty("--accent-color", "#1a9e8f");
		expect(getComputedStyle(submit).backgroundColor).toBe(
			resolveCssColor("var(--primary-button-bg)"),
		);
		expect(getComputedStyle(submit).backgroundColor).not.toBe(expectedBg);
		document.documentElement.style.removeProperty("--accent-color");

		await setTheme("BetMidrash-Light");
		computed = getComputedStyle(document.body);
		expect(computed.getPropertyValue("--primary-bg").trim()).toBe("#f7f7fb");
		expect(computed.getPropertyValue("--channels-bg").trim()).toBe("#eff0f7");
		expect(computed.getPropertyValue("--servers-bg").trim()).toBe("#e2e4f0");
		expect(computed.getPropertyValue("--secondary-bg").trim()).toBe("#e8eaf4");
		expect(computed.getPropertyValue("--link").trim()).toBe("#1a56b8");
		expect(computed.getPropertyValue("--yellow").trim()).toBe("#9a6700");
		expect(getComputedStyle(bg).backgroundImage).not.toBe("none");
		expect(getComputedStyle(nonSolidBg).backgroundImage).not.toBe("none");
		expect(getComputedStyle(nonSolidBg).backgroundColor).toBe("rgba(235, 237, 247, 0.94)");
		expect(getComputedStyle(chat).backgroundImage).toBe("none");
		const lightSubmitBg = resolveCssColor("var(--primary-button-bg)");
		expect(getComputedStyle(submit).backgroundColor).toBe(lightSubmitBg);
		expect(getComputedStyle(modal).borderTopColor).toBe(
			resolveCssColor("var(--accent-secondary-edge)"),
		);
		submit.disabled = false;
		submit.removeAttribute("aria-busy");
		submit.focus();
		expect(submit.matches(":focus-visible"), "light enabled submit matches :focus-visible").toBe(
			true,
		);
		expect(getComputedStyle(submit).backgroundColor).toBe(
			resolveCssColor("color-mix(in srgb, var(--primary-button-bg), black 20%)"),
		);
		submit.blur();

		await setTheme("BetMidrash-AMOLED");
		computed = getComputedStyle(document.body);
		expect(computed.getPropertyValue("--primary-bg").trim()).toBe("#000000");
		expect(computed.getPropertyValue("--channels-bg").trim()).toBe("#000000");
		expect(computed.getPropertyValue("--servers-bg").trim()).toBe("#000000");
		expect(computed.getPropertyValue("--secondary-bg").trim()).toBe("#0c0e18");
		expect(computed.getPropertyValue("--link").trim()).toBe("#8dc8ff");
		expect(computed.getPropertyValue("--yellow").trim()).toBe("#e3b868");
		expect(getComputedStyle(bg).backgroundColor).toBe("rgb(0, 0, 0)");
		expect(getComputedStyle(bg).backgroundImage).toBe("none");
		expect(getComputedStyle(nonSolidBg).backgroundImage).toBe("none");
		expect(getComputedStyle(chat).backgroundImage).toBe("none");
		expect(getComputedStyle(submit).backgroundColor).toBe(
			resolveCssColor("var(--primary-button-bg)"),
		);
		expect(getComputedStyle(modal).borderTopColor).toBe(
			resolveCssColor("var(--accent-secondary-edge)"),
		);
	} finally {
		bg.remove();
		nonSolidBg.remove();
		modal.remove();
		chat.remove();
		link.remove();
	}
});

it("BetMidrash corner and reaction overrides keep circular buttons, pills, and closed reactions intact", async () => {
	const styleLink = document.createElement("link");
	styleLink.rel = "stylesheet";
	styleLink.href = "/style.css";
	const themesLink = document.createElement("link");
	themesLink.rel = "stylesheet";
	themesLink.href = "/themes.css";
	await Promise.all([
		new Promise((resolve, reject) => {
			styleLink.onload = resolve;
			styleLink.onerror = reject;
			document.head.append(styleLink);
		}),
		new Promise((resolve, reject) => {
			themesLink.onload = resolve;
			themesLink.onerror = reject;
			document.head.append(themesLink);
		}),
	]);
	const wrap = document.createElement("div");
	wrap.innerHTML = `<div id="user-actions"><button type="button"></button></div><button type="button" class="joinb"></button><button type="button" class="forumTag"></button><button type="button" class="reaction reactionClosed" style="transition: none"></button><button type="button" class="reaction meReacted" style="transition: none"></button><div class="embed"></div><div class="contextmenu"></div>`;
	document.body.append(wrap);
	try {
		for (const theme of ["BetMidrash", "BetMidrash-Light", "BetMidrash-AMOLED"]) {
			await setTheme(theme);
			const expectedBorder = resolveCssColor("var(--bm-border)");
			expect(getComputedStyle(wrap.querySelector(".embed")!).borderTopColor, theme).toBe(
				expectedBorder,
			);
			expect(getComputedStyle(wrap.querySelector(".contextmenu")!).borderTopColor, theme).toBe(
				expectedBorder,
			);
			expect(
				getComputedStyle(wrap.querySelector("#user-actions > button")!).borderRadius,
				theme,
			).toBe("50%");
			expect(getComputedStyle(wrap.querySelector(".joinb")!).borderRadius, theme).toBe("200px");
			expect(getComputedStyle(wrap.querySelector(".forumTag")!).borderRadius, theme).toBe("12px");
			expect(
				getComputedStyle(wrap.querySelector(".reaction.reactionClosed")!).borderTopColor,
				theme,
			).toBe("rgba(0, 0, 0, 0)");
			const defaultEdge = resolveCssColor("var(--accent-secondary-edge)");
			expect(
				getComputedStyle(wrap.querySelector(".reaction.meReacted")!).borderTopColor,
				theme,
			).toBe(defaultEdge);
			document.documentElement.style.setProperty("--accent-secondary", "#f26d5b");
			const customEdge = getComputedStyle(
				wrap.querySelector(".reaction.meReacted")!,
			).borderTopColor;
			expect(customEdge, `${theme} custom secondary`).toBe(
				resolveCssColor("var(--accent-secondary-edge)"),
			);
			expect(customEdge, `${theme} custom secondary changed`).not.toBe(defaultEdge);
			document.documentElement.style.removeProperty("--accent-secondary");
		}
	} finally {
		wrap.remove();
		styleLink.remove();
		themesLink.remove();
	}
});

it("watchSystemTheme tracks live OS light/dark changes only while theme is unpicked or pre-v3 Onyx", async () => {
	let isLight = false;
	const listeners = new Set<EventListener>();
	const spy = vi.spyOn(window, "matchMedia").mockImplementation((query) => ({
		matches: isLight && query === "(prefers-color-scheme: light)",
		media: query,
		onchange: null,
		addListener: () => {},
		removeListener: () => {},
		addEventListener: (_event: string, listener: EventListenerOrEventListenerObject) => {
			if (typeof listener === "function") listeners.add(listener);
		},
		removeEventListener: (_event: string, listener: EventListenerOrEventListenerObject) => {
			if (typeof listener === "function") listeners.delete(listener);
		},
		dispatchEvent: () => false,
	}));
	const fire = (light: boolean) => {
		isLight = light;
		for (const listener of listeners) listener(new Event("change"));
	};
	const stop = watchSystemTheme();
	try {
		// Unpicked first boot follows OS live and never writes theme to storage.
		localStorage.removeItem("userPreferences");
		await setTheme();
		expect(document.body.className).toBe("BetMidrash-theme");
		fire(true);
		expect(document.body.className).toBe("BetMidrash-Light-theme");
		fire(false);
		expect(document.body.className).toBe("BetMidrash-theme");
		expect(localStorage.getItem("userPreferences")).toBeNull();

		// Pre-v3 saved Onyx counts as unpicked and follows OS live.
		localStorage.setItem("userPreferences", JSON.stringify({version: 2, theme: "Onyx"}));
		await setTheme();
		expect(document.body.className).toBe("BetMidrash-theme");
		fire(true);
		expect(document.body.className).toBe("BetMidrash-Light-theme");

		// Saved Dark stays put when OS changes.
		localStorage.setItem("userPreferences", JSON.stringify({version: 2, theme: "Dark"}));
		await setTheme();
		expect(document.body.className).toBe("Dark-theme");
		fire(false);
		expect(document.body.className).toBe("Dark-theme");
		fire(true);
		expect(document.body.className).toBe("Dark-theme");

		// Explicit v3 Onyx stays put when OS changes.
		localStorage.setItem("userPreferences", JSON.stringify({version: 3, theme: "Onyx"}));
		await setTheme();
		expect(document.body.className).toBe("Onyx-theme");
		fire(false);
		expect(document.body.className).toBe("Onyx-theme");
		fire(true);
		expect(document.body.className).toBe("Onyx-theme");
	} finally {
		stop();
		spy.mockRestore();
		localStorage.removeItem("userPreferences");
	}
});
