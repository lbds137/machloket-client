import {afterEach, describe, expect, it} from "vitest";
import {userEvent} from "vitest/browser";
// @ts-expect-error Vite's ?raw import; its vite/client types aren't loaded here
import appHtml from "./app.html?raw";
// @ts-expect-error Vite's ?inline import returns the stylesheet text.
import styleCss from "./public/style.css?inline";
// @ts-expect-error Vite's ?inline import returns the stylesheet text.
import themesCss from "./themes.css?inline";

await import("./localuser");
const {actAsButton} = await import("./utils/viewKeys");
const {Contextmenu} = await import("./contextmenu");

const ALL_THEMES = [
	"BetMidrash-theme",
	"BetMidrash-AMOLED-theme",
	"BetMidrash-Light-theme",
	"Dark-theme",
	"Onyx-theme",
	"Fuzzy-theme",
	"Dark-Accent-theme",
	"WHITE-theme",
	"Light-theme",
] as const;

const DARK_ACCENT_SAMPLES = [
	"#8B6CF6",
	"#5865F2",
	"#000000",
	"#FFFF00",
	"#00FF00",
	"#00FFFF",
	"#FFFFFF",
] as const;

const ICON_SURFACES = [
	"--primary-bg",
	"--primary-hover",
	"--secondary-bg",
	"--secondary-hover",
	"--channels-bg",
	"--typebox-bg",
	"--dock-bg",
	"--dock-hover",
	"--card-bg",
] as const;

let frame: HTMLIFrameElement | undefined;

afterEach(() => {
	frame?.remove();
	frame = undefined;
});

function mountInFrame(width: number, themeClass: string = "BetMidrash-theme") {
	frame = document.createElement("iframe");
	frame.style.cssText = `width: ${width}px; height: 720px; border: 0`;
	document.body.append(frame);
	const doc = frame.contentDocument!;
	doc.head.insertAdjacentHTML(
		"beforeend",
		`<style>${styleCss}\n${themesCss}</style><style>* { transition: none !important; animation: none !important; }</style>`,
	);
	if (themeClass) doc.body.classList.add(themeClass);
	return {doc, win: frame.contentWindow!};
}

function importFromApp(doc: Document, selector: string): HTMLElement {
	const parsed = new DOMParser().parseFromString(appHtml, "text/html");
	const node = parsed.querySelector(selector);
	if (!node) throw new Error(`Missing ${selector} in app.html`);
	const imported = doc.importNode(node, true) as HTMLElement;
	doc.body.append(imported);
	return imported;
}

function resolveColor(doc: Document, win: Window, value: string): string {
	const probe = doc.createElement("span");
	probe.style.backgroundColor = value;
	doc.body.append(probe);
	const resolved = win.getComputedStyle(probe).backgroundColor;
	probe.remove();
	return resolved;
}

function toRgba(css: string): [number, number, number, number] {
	const canvas = document.createElement("canvas");
	canvas.width = 1;
	canvas.height = 1;
	const ctx = canvas.getContext("2d")!;
	ctx.fillStyle = css;
	ctx.fillRect(0, 0, 1, 1);
	const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
	return [r, g, b, a / 255];
}

function over(
	fg: [number, number, number, number],
	bg: [number, number, number, number],
): [number, number, number, number] {
	const a = fg[3] + bg[3] * (1 - fg[3]);
	if (a === 0) return [0, 0, 0, 0];
	return [
		(fg[0] * fg[3] + bg[0] * bg[3] * (1 - fg[3])) / a,
		(fg[1] * fg[3] + bg[1] * bg[3] * (1 - fg[3])) / a,
		(fg[2] * fg[3] + bg[2] * bg[3] * (1 - fg[3])) / a,
		a,
	];
}

function luminance([r, g, b]: [number, number, number, number]): number {
	const lin = (c: number) => {
		const s = c / 255;
		return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
	};
	return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function contrast(
	a: [number, number, number, number],
	b: [number, number, number, number],
): number {
	const l1 = luminance(a);
	const l2 = luminance(b);
	return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

function cssRuleBlock(css: string, selector: string): string {
	const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
	const re = new RegExp(`(?:^|\\n)\\s*${escaped}\\s*\\{([^}]*)\\}`, "m");
	const match = css.match(re);
	return match ? match[1] : "";
}

async function tabTo(doc: Document, win: Window, target: HTMLElement, maxTabs = 10) {
	win.focus();
	for (let i = 0; i < maxTabs && doc.activeElement !== target; i++) {
		await userEvent.tab();
	}
}

describe("icon colour role tokens and CSS source guard", () => {
	it.each(ALL_THEMES)("resolves the four active --icon-* tokens on %s", (theme) => {
		const {doc, win} = mountInFrame(1280, theme);
		const bodyStyle = win.getComputedStyle(doc.body);
		for (const token of ["--icon-resting", "--icon-hover", "--icon-danger", "--icon-off"]) {
			const val = bodyStyle.getPropertyValue(token).trim();
			expect(val, `${theme} defines ${token}`).not.toBe("");
			const resolved = resolveColor(doc, win, `var(${token})`);
			expect(toRgba(resolved)[3], `${theme} ${token} paints`).toBeGreaterThan(0);
		}
		expect(
			bodyStyle.getPropertyValue("--icon-active").trim(),
			`${theme} drops unused --icon-active`,
		).toBe("");
	});

	it("keeps source-only guards computed styles cannot replace", () => {
		const css = styleCss as string;
		// #settings must not override background to --user-info-text
		expect(cssRuleBlock(css, "#settings")).not.toMatch(/background\s*:\s*var\(--user-info-text\)/);
		// #memberlisttoggleicon checked rule must not force bright --primary-text-prominent on the span
		expect(
			cssRuleBlock(css, "#page:has(#memberlisttoggle:checked) #memberlisttoggleicon span"),
		).not.toMatch(/var\(--primary-text-prominent\)/);
		// Off icons must not use opacity: 0.6 dimming
		for (const sel of [".svg-waitfriend", ".svg-hasfriend"]) {
			expect(cssRuleBlock(css, sel), `${sel} drops opacity: 0.6`).not.toMatch(/opacity:\s*0\.6/);
		}
	});
});

describe("WCAG 1.4.11 contrast for --icon-danger, --icon-off, and .friendProf scrim", () => {
	it.each([...ALL_THEMES, "no-theme"] as const)(
		"keeps --icon-danger and --icon-off >= 3:1 across all 9 icon surfaces on %s",
		(theme) => {
			const accents = theme === "Dark-Accent-theme" ? DARK_ACCENT_SAMPLES : ["#8B6CF6"];
			for (const accent of accents) {
				const {doc, win} = mountInFrame(1280, theme);
				doc.documentElement.style.setProperty("--accent-color", accent);
				const danger = toRgba(resolveColor(doc, win, "var(--icon-danger)"));
				const off = toRgba(resolveColor(doc, win, "var(--icon-off)"));
				const rest = toRgba(resolveColor(doc, win, "var(--icon-resting)"));
				const primaryBg = toRgba(resolveColor(doc, win, "var(--primary-bg)"));

				for (const surface of ICON_SURFACES) {
					const bg = toRgba(resolveColor(doc, win, `var(${surface})`));
					expect(
						contrast(over(danger, bg), bg),
						`${theme} (${accent}) --icon-danger on ${surface}`,
					).toBeGreaterThanOrEqual(3);
					expect(
						contrast(over(off, bg), bg),
						`${theme} (${accent}) --icon-off on ${surface}`,
					).toBeGreaterThanOrEqual(3);
				}

				expect(
					contrast(over(off, primaryBg), primaryBg),
					`${theme} (${accent}) --icon-off stays dimmer than --icon-resting on --primary-bg`,
				).toBeLessThan(contrast(over(rest, primaryBg), primaryBg));

				frame?.remove();
				frame = undefined;
			}
		},
	);

	it.each(ALL_THEMES)(
		"keeps .friendProf icons >= 3:1 over white and black banners on %s",
		(theme) => {
			const {doc, win} = mountInFrame(1280, theme);
			for (const [bannerName, bannerCss] of [
				["white banner", "#ffffff"],
				["black banner", "#000000"],
			] as const) {
				const bannerRgba = toRgba(bannerCss);
				const host = doc.createElement("div");
				host.style.backgroundColor = bannerCss;
				host.innerHTML = `
					<div class="friendProf" id="fp-add"><span class="svgicon svg-addfriend"></span></div>
					<div class="friendProf" id="fp-wait"><span class="svgicon svg-waitfriend"></span></div>
					<div class="friendProf" id="fp-has"><span class="svgicon svg-hasfriend"></span></div>`;
				doc.body.append(host);

				const readRatio = (id: string) => {
					const pill = doc.getElementById(id)!;
					const icon = pill.querySelector<HTMLElement>(".svgicon")!;
					const scrim = toRgba(win.getComputedStyle(pill).backgroundColor);
					const bg = over(scrim, bannerRgba);
					const fg = over(toRgba(win.getComputedStyle(icon).backgroundColor), bg);
					return contrast(fg, bg);
				};

				const addRatio = readRatio("fp-add");
				const waitRatio = readRatio("fp-wait");
				const hasRatio = readRatio("fp-has");

				expect(
					addRatio,
					`${theme} .friendProf svg-addfriend on ${bannerName}`,
				).toBeGreaterThanOrEqual(3);
				expect(
					waitRatio,
					`${theme} .friendProf svg-waitfriend on ${bannerName}`,
				).toBeGreaterThanOrEqual(3);
				expect(
					hasRatio,
					`${theme} .friendProf svg-hasfriend on ${bannerName}`,
				).toBeGreaterThanOrEqual(3);
				expect(
					waitRatio,
					`${theme} .friendProf svg-waitfriend dimmer than add on ${bannerName}`,
				).toBeLessThan(addRatio);
				expect(
					hasRatio,
					`${theme} .friendProf svg-hasfriend dimmer than add on ${bannerName}`,
				).toBeLessThan(addRatio);

				host.remove();
			}
		},
	);

	it.each([...ALL_THEMES, "no-theme"] as const)(
		"matches danger context-menu label and icon to --icon-danger at >= 4.5:1 AA on %s",
		(theme) => {
			const accents = theme === "Dark-Accent-theme" ? DARK_ACCENT_SAMPLES : ["#8B6CF6"];
			for (const accent of accents) {
				const {doc, win} = mountInFrame(1280, theme);
				doc.documentElement.style.setProperty("--accent-color", accent);
				const menu = new Contextmenu<undefined, undefined>("danger-contrast");
				const button = menu.addButton("Leave / Delete", () => {}, {
					color: "red",
					icon: {css: "svg-delete"},
				});
				const menuDiv = document.createElement("div");
				menuDiv.classList.add("contextmenu", "flexttb");
				button.makeContextHTML(undefined, undefined, menuDiv);
				const mounted = doc.importNode(menuDiv, true);
				doc.body.append(mounted);

				const btn = mounted.querySelector<HTMLButtonElement>("button.contextbutton")!;
				const icon = btn.querySelector<HTMLElement>(".svgicon")!;
				const expectedDanger = resolveColor(doc, win, "var(--icon-danger)");
				const btnColor = win.getComputedStyle(btn).color;
				const iconBg = win.getComputedStyle(icon).backgroundColor;

				expect(btnColor, `${theme} (${accent}) label uses --icon-danger`).toBe(expectedDanger);
				expect(iconBg, `${theme} (${accent}) icon uses --icon-danger`).toBe(expectedDanger);
				expect(btnColor, `${theme} (${accent}) label matches icon`).toBe(iconBg);

				for (const surface of ["--secondary-bg", "--secondary-hover"] as const) {
					const bg = toRgba(resolveColor(doc, win, `var(${surface})`));
					expect(
						contrast(over(toRgba(btnColor), bg), bg),
						`${theme} (${accent}) danger menu label on ${surface}`,
					).toBeGreaterThanOrEqual(4.5);
					expect(
						contrast(over(toRgba(iconBg), bg), bg),
						`${theme} (${accent}) danger menu icon on ${surface}`,
					).toBeGreaterThanOrEqual(4.5);
				}

				btn.focus({focusVisible: true} as FocusOptions);
				expect(doc.activeElement, `${theme} (${accent}) danger menu button focused`).toBe(btn);
				expect(
					win.getComputedStyle(btn).color,
					`${theme} (${accent}) focused danger label keeps --icon-danger`,
				).toBe(expectedDanger);
				expect(
					win.getComputedStyle(icon).backgroundColor,
					`${theme} (${accent}) focused danger icon keeps --icon-danger`,
				).toBe(expectedDanger);
				btn.blur();

				frame?.remove();
				frame = undefined;
			}
		},
	);

	it("defines --icon-danger in light no-theme matching BetMidrash-Light at >= 4.5:1 AA", () => {
		const css = themesCss as string;
		const lightMediaMatch = css.match(
			/@media\s*\(\s*prefers-color-scheme:\s*light\s*\)\s*\{\s*\.no-theme\s*\{([^}]*)\}/,
		);
		expect(lightMediaMatch, "light prefers-color-scheme .no-theme block exists").not.toBeNull();
		const lightNoThemeBody = lightMediaMatch![1];
		// Anchor at column 0 to hit the top-level token block rather than the indented @supports block.
		const bmLightBody = css.match(/^\.BetMidrash-Light-theme\s*\{([^}]*)\}/m)?.[1] ?? "";
		for (const token of ["--icon-danger", "--red", "--secondary-bg", "--secondary-hover"]) {
			const re = new RegExp(`${token}\\s*:\\s*([^;]+);`);
			const noThemeVal = lightNoThemeBody.match(re)?.[1]?.trim();
			const bmLightVal = bmLightBody.match(re)?.[1]?.trim();
			expect(noThemeVal, `light .no-theme defines ${token}`).toBeTruthy();
			expect(bmLightVal, `BetMidrash-Light defines ${token}`).toBeTruthy();
			expect(noThemeVal, `light .no-theme ${token} matches BetMidrash-Light`).toBe(bmLightVal);
		}
		const noThemeDanger = lightNoThemeBody.match(/--icon-danger\s*:\s*([^;]+);/)![1].trim();

		const {doc, win} = mountInFrame(1280, "BetMidrash-Light-theme");
		const dangerVal = resolveColor(doc, win, noThemeDanger!);
		for (const surface of ["--secondary-bg", "--secondary-hover"] as const) {
			const bg = toRgba(resolveColor(doc, win, `var(${surface})`));
			expect(
				contrast(over(toRgba(dangerVal), bg), bg),
				`light .no-theme --icon-danger on ${surface}`,
			).toBeGreaterThanOrEqual(4.5);
		}
	});
});

describe("server rail icons (Option A: 24px)", () => {
	it.each(ALL_THEMES)(
		"renders .home .svg-plus and .home .svg-explore at 24x24 inside 48x48 buttons on %s",
		(theme) => {
			const {doc, win} = mountInFrame(1280, theme);
			doc.body.insertAdjacentHTML(
				"beforeend",
				`<div id="servers">
					<button type="button" class="home servericon" id="btn-home"><span class="svgicon svg-home"><svg class="brandLogo"></svg></span></button>
					<button type="button" class="home servericon" id="btn-plus"><span class="svgicon svg-plus"></span></button>
					<button type="button" class="home servericon" id="btn-explore"><span class="svgicon svg-explore"></span></button>
				</div>`,
			);
			const homeIcon = doc.querySelector<HTMLElement>("#btn-home .svg-home")!;
			const plusBtn = doc.querySelector<HTMLButtonElement>("#btn-plus")!;
			const plusIcon = plusBtn.querySelector<HTMLElement>(".svg-plus")!;
			const exploreBtn = doc.querySelector<HTMLButtonElement>("#btn-explore")!;
			const exploreIcon = exploreBtn.querySelector<HTMLElement>(".svg-explore")!;

			for (const [label, btn, icon] of [
				["plus", plusBtn, plusIcon],
				["explore", exploreBtn, exploreIcon],
			] as const) {
				const br = btn.getBoundingClientRect();
				const ir = icon.getBoundingClientRect();
				expect(Math.abs(br.width - 48), `${theme} ${label} btn width`).toBeLessThanOrEqual(0.5);
				expect(Math.abs(br.height - 48), `${theme} ${label} btn height`).toBeLessThanOrEqual(0.5);
				expect(Math.abs(ir.width - 24), `${theme} ${label} icon width`).toBeLessThanOrEqual(0.5);
				expect(Math.abs(ir.height - 24), `${theme} ${label} icon height`).toBeLessThanOrEqual(0.5);
				expect(win.getComputedStyle(icon).backgroundColor).toBe(
					resolveColor(doc, win, "var(--icon)"),
				);
			}

			// Home logo stays 38x38px
			const hr = homeIcon.getBoundingClientRect();
			expect(Math.abs(hr.width - 38), `${theme} home logo width`).toBeLessThanOrEqual(0.5);
			expect(Math.abs(hr.height - 38), `${theme} home logo height`).toBeLessThanOrEqual(0.5);

			// Contrast of --icon against --blank-bg >= 3:1
			const iconFg = toRgba(resolveColor(doc, win, "var(--icon)"));
			const blankBg = toRgba(resolveColor(doc, win, "var(--blank-bg)"));
			expect(
				contrast(over(iconFg, blankBg), blankBg),
				`${theme} rail icon contrast`,
			).toBeGreaterThanOrEqual(3);

			// Selected state (.serveropen) morphs border-radius to 30%
			const openWrap = doc.createElement("div");
			openWrap.className = "serveropen";
			openWrap.append(exploreBtn);
			doc.querySelector("#servers")!.append(openWrap);
			expect(win.getComputedStyle(exploreBtn).borderRadius).toBe("30%");
		},
	);

	it("shows a visible --focus focus ring on keyboard-focused rail button", async () => {
		const {doc, win} = mountInFrame(1280, "BetMidrash-theme");
		doc.body.insertAdjacentHTML(
			"beforeend",
			`<div id="servers">
				<button type="button" class="home servericon" id="btn-plus"><span class="svgicon svg-plus"></span></button>
			</div>`,
		);
		const btn = doc.querySelector<HTMLButtonElement>("#btn-plus")!;
		await tabTo(doc, win, btn);
		expect(doc.activeElement).toBe(btn);
		const cs = win.getComputedStyle(btn);
		expect(cs.outlineStyle).not.toBe("none");
		expect(parseFloat(cs.outlineWidth)).toBeGreaterThanOrEqual(2);
		expect(cs.outlineColor).toBe(resolveColor(doc, win, "var(--focus)"));
	});
});

describe("top bar, members icon, user panel, and control icon roles", () => {
	it.each(ALL_THEMES)(
		"unifies top-bar resting icons, members active pill (3:1), and user-panel icons on %s",
		(theme) => {
			const accents = theme === "Dark-Accent-theme" ? DARK_ACCENT_SAMPLES : ["#8B6CF6"];
			for (const accent of accents) {
				const {doc, win} = mountInFrame(1280, theme);
				doc.documentElement.style.setProperty("--accent-color", accent);
				doc.body.insertAdjacentHTML("beforeend", `<div id="page"></div>`);
				const page = doc.querySelector("#page")!;
				page.append(importFromApp(doc, ".channelnamediv"));
				const dock = importFromApp(doc, "#userdock");
				const resting = resolveColor(doc, win, "var(--icon-resting)");
				const pillBg = resolveColor(doc, win, "var(--interactive-hover-bg)");

				const pinned = doc.querySelector<HTMLElement>("#pinnedM")!;
				const search = doc.querySelector<HTMLElement>("#searchX")!;
				const inbox = doc.querySelector<HTMLElement>("#inboxM")!;
				const membersToggle = doc.querySelector<HTMLInputElement>("#memberlisttoggle")!;
				const membersBtn = doc.querySelector<HTMLElement>("#memberlisttoggleicon")!;
				const membersIcon = membersBtn.querySelector<HTMLElement>("span")!;
				const mic = dock.querySelector<HTMLElement>("#mic")!;
				const settings = dock.querySelector<HTMLElement>("#settings")!;

				// Explicitly set checked desktop state: icon stays --icon-resting, button carries active pill.
				membersToggle.checked = true;
				for (const [label, el] of [
					["pin", pinned],
					["search", search],
					["inbox", inbox],
					["members (checked)", membersIcon],
					["mic", mic],
					["settings", settings],
				] as const) {
					expect(
						win.getComputedStyle(el).backgroundColor,
						`${theme} (${accent}) ${label} resting colour`,
					).toBe(resting);
				}

				const checkedBtnBg = win.getComputedStyle(membersBtn).backgroundColor;
				expect(checkedBtnBg, `${theme} (${accent}) checked members button has active pill`).toBe(
					pillBg,
				);
				expect(toRgba(checkedBtnBg)[3], `${theme} (${accent}) pill alpha > 0`).toBeGreaterThan(0);
				expect(
					win.getComputedStyle(membersBtn).boxShadow,
					`${theme} (${accent}) checked members button has non-colour inset border cue`,
				).not.toBe("none");

				// WCAG 1.4.11: resting members icon on active pill over --primary-bg clears 3:1
				const primaryBg = toRgba(resolveColor(doc, win, "var(--primary-bg)"));
				const compositedPill = over(toRgba(checkedBtnBg), primaryBg);
				const iconRgba = over(toRgba(resting), compositedPill);
				expect(
					contrast(iconRgba, compositedPill),
					`${theme} (${accent}) checked members icon on active pill >= 3:1`,
				).toBeGreaterThanOrEqual(3);

				// Unchecked state: pill and inset cue clear, icon stays --icon-resting.
				membersToggle.checked = false;
				expect(toRgba(win.getComputedStyle(membersBtn).backgroundColor)[3]).toBe(0);
				expect(win.getComputedStyle(membersBtn).boxShadow).toBe("none");
				expect(win.getComputedStyle(membersIcon).backgroundColor).toBe(resting);

				// #mic muted state keeps --icon-danger.
				mic.classList.remove("svg-mic");
				mic.classList.add("svg-micmute");
				expect(win.getComputedStyle(mic).backgroundColor).toBe(
					resolveColor(doc, win, "var(--icon-danger)"),
				);

				frame?.remove();
				frame = undefined;
			}
		},
	);

	it("keeps mobile #maintoggleicon and #memberlisttoggleicon focusable via actAsButton and lifts icons on focus-visible", async () => {
		const {doc, win} = mountInFrame(412, "BetMidrash-theme");
		const header = importFromApp(doc, ".channelnamediv");
		const toggleBtn = header.querySelector<HTMLElement>("#maintoggleicon")!;
		actAsButton(toggleBtn, true);
		const toggleIcon = toggleBtn.querySelector<HTMLElement>("span")!;
		const resting = resolveColor(doc, win, "var(--icon-resting)");
		const hover = resolveColor(doc, win, "var(--icon-hover)");
		expect(win.getComputedStyle(toggleIcon).backgroundColor).toBe(resting);
		await tabTo(doc, win, toggleBtn);
		expect(doc.activeElement).toBe(toggleBtn);
		expect(win.getComputedStyle(toggleIcon).backgroundColor).toBe(hover);

		// Also verify #memberlisttoggleicon responds to actAsButton + focus-visible at desktop width
		// (#memberlisttoggleicon is hidden at <=600px).
		frame?.remove();
		frame = undefined;
		const desktop = mountInFrame(1280, "BetMidrash-theme");
		const desktopHeader = importFromApp(desktop.doc, ".channelnamediv");
		const desktopResting = resolveColor(desktop.doc, desktop.win, "var(--icon-resting)");
		const desktopHover = resolveColor(desktop.doc, desktop.win, "var(--icon-hover)");
		const membersBtn = desktopHeader.querySelector<HTMLElement>("#memberlisttoggleicon")!;
		actAsButton(membersBtn, true);
		const membersIcon = membersBtn.querySelector<HTMLElement>("span")!;
		expect(desktop.win.getComputedStyle(membersIcon).backgroundColor).toBe(desktopResting);
		membersBtn.focus({focusVisible: true} as FocusOptions);
		expect(desktop.doc.activeElement).toBe(membersBtn);
		expect(desktop.win.getComputedStyle(membersIcon).backgroundColor).toBe(desktopHover);

		// Also verify danger & off icons render expected semantic tokens
		desktop.doc.body.insertAdjacentHTML(
			"beforeend",
			`<span class="svgicon svg-hangup" id="d-hangup"></span>
			<span class="svgicon svg-stopstream" id="d-stop"></span>
			<span class="svgicon svg-novideo" id="d-novid"></span>
			<span class="svgicon svg-waitfriend" id="o-wait"></span>
			<span class="svgicon svg-hasfriend" id="o-has"></span>`,
		);
		const danger = resolveColor(desktop.doc, desktop.win, "var(--icon-danger)");
		const off = resolveColor(desktop.doc, desktop.win, "var(--icon-off)");
		for (const id of ["d-hangup", "d-stop", "d-novid"]) {
			expect(desktop.win.getComputedStyle(desktop.doc.getElementById(id)!).backgroundColor).toBe(
				danger,
			);
		}
		for (const id of ["o-wait", "o-has"]) {
			const cs = desktop.win.getComputedStyle(desktop.doc.getElementById(id)!);
			expect(cs.backgroundColor).toBe(off);
			expect(cs.opacity).toBe("1");
		}
	});

	it("keeps composer, message actions, media controls, settings header, addchannel, and contextmenu icons on --icon-resting and lifts on hover", async () => {
		// Vitest's Playwright provider does not support userEvent.hover inside iframes or frameLocator(),
		// so run pointer hover in the top document with strict try/finally cleanup, and verify
		// :focus-visible icon lift inside an isolated iframe below.
		const markup = `<div class="outerTypeBox">
				<button type="button" class="composerIconBtn"><span class="svgicon svg-emoji"></span></button>
			</div>
			<div class="messageButtons" style="position: static"><button type="button"><span class="svgicon svg-reply"></span></button></div>
			<div class="controls" style="position: static"><button type="button"><span class="svgicon svg-delete"></span></button></div>
			<div class="settingsHeaderBtns" style="position: static"><button type="button" class="exitsettings"><span class="svgicon svg-x"></span></button></div>
			<button type="button" class="addchannel" style="margin: 0"><span class="svgicon svg-plus"></span></button>
			<div class="contextmenu" style="position: static"><button type="button" class="contextbutton">Copy<span class="svgicon svg-link"></span></button></div>`;
		const pairs = [
			[".composerIconBtn", ".composerIconBtn > .svgicon"],
			[".messageButtons button", ".messageButtons button span.svgicon"],
			[".controls button", ".controls button span.svgicon"],
			[".exitsettings", ".exitsettings > .svgicon"],
			[".addchannel", ".addchannel > .svgicon"],
			[".contextbutton", ".contextbutton .svgicon"],
		] as const;

		const styleEl = document.createElement("style");
		styleEl.textContent = `${styleCss}\n${themesCss}\n* { transition: none !important; animation: none !important; }`;
		const host = document.createElement("div");
		host.style.cssText = "position: relative; width: 1280px;";
		host.innerHTML = markup;
		const prevClass = document.body.className;
		document.head.append(styleEl);
		document.body.className = "BetMidrash-theme";
		document.body.append(host);
		try {
			const resting = resolveColor(document, window, "var(--icon-resting)");
			const hover = resolveColor(document, window, "var(--icon-hover)");
			for (const [btnSel, iconSel] of pairs) {
				const btn = host.querySelector<HTMLElement>(btnSel)!;
				const icon = host.querySelector<HTMLElement>(iconSel)!;
				expect(getComputedStyle(icon).backgroundColor, `${iconSel} rest`).toBe(resting);
				await userEvent.hover(btn);
				expect(btn.matches(":hover"), `${btnSel} matches :hover`).toBe(true);
				expect(getComputedStyle(icon).backgroundColor, `${iconSel} hover`).toBe(hover);
				await userEvent.unhover(btn);
			}
		} finally {
			host.remove();
			styleEl.remove();
			document.body.className = prevClass;
		}

		// Isolated iframe check for :focus-visible icon lift parity
		const {doc, win} = mountInFrame(1280, "BetMidrash-theme");
		const frameHost = doc.createElement("div");
		frameHost.innerHTML = markup;
		doc.body.append(frameHost);
		const frameRest = resolveColor(doc, win, "var(--icon-resting)");
		const frameHover = resolveColor(doc, win, "var(--icon-hover)");
		for (const [btnSel, iconSel] of pairs) {
			const btn = frameHost.querySelector<HTMLElement>(btnSel)!;
			const icon = frameHost.querySelector<HTMLElement>(iconSel)!;
			expect(win.getComputedStyle(icon).backgroundColor, `iframe ${iconSel} rest`).toBe(frameRest);
			btn.focus({focusVisible: true} as FocusOptions);
			expect(win.getComputedStyle(icon).backgroundColor, `iframe ${iconSel} focus-visible`).toBe(
				frameHover,
			);
			btn.blur();
		}
	});

	it("keeps --icon-hover strictly higher contrast than --icon-resting across all 9 themes", () => {
		for (const theme of ALL_THEMES) {
			const {doc, win} = mountInFrame(1280, theme);
			const bg = toRgba(resolveColor(doc, win, "var(--primary-bg)"));
			const rest = over(toRgba(resolveColor(doc, win, "var(--icon-resting)")), bg);
			const hover = over(toRgba(resolveColor(doc, win, "var(--icon-hover)")), bg);
			expect(
				contrast(hover, bg),
				`${theme}: --icon-hover contrast beats --icon-resting`,
			).toBeGreaterThan(contrast(rest, bg));
			frame?.remove();
			frame = undefined;
		}
	});
});
