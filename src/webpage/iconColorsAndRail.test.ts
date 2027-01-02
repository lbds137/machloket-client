import {afterEach, describe, expect, it} from "vitest";
import {userEvent} from "vitest/browser";
// @ts-expect-error Vite's ?raw import; its vite/client types aren't loaded here
import appHtml from "./app.html?raw";
// @ts-expect-error Vite's ?inline import returns the stylesheet text.
import styleCss from "./public/style.css?inline";
// @ts-expect-error Vite's ?inline import returns the stylesheet text.
import themesCss from "./themes.css?inline";

await import("./localuser");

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

const DARK_ACCENT_SAMPLES = ["#8B6CF6", "#5865F2", "#000000", "#FFFFFF"] as const;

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

describe("icon colour role tokens and CSS source guard", () => {
	it.each(ALL_THEMES)("resolves all five --icon-* tokens on %s", (theme) => {
		const {doc, win} = mountInFrame(1280, theme);
		const bodyStyle = win.getComputedStyle(doc.body);
		for (const token of [
			"--icon-resting",
			"--icon-hover",
			"--icon-active",
			"--icon-danger",
			"--icon-off",
		]) {
			const val = bodyStyle.getPropertyValue(token).trim();
			expect(val, `${theme} defines ${token}`).not.toBe("");
			const resolved = resolveColor(doc, win, `var(${token})`);
			expect(toRgba(resolved)[3], `${theme} ${token} paints`).toBeGreaterThan(0);
		}
		expect(resolveColor(doc, win, "var(--icon-danger)")).toBe(resolveColor(doc, win, "var(--red)"));
	});

	it("routes icon selectors through --icon-* tokens and sets rail icons to 24px", () => {
		const css = styleCss as string;

		// Base .svgicon uses --icon-resting (match inside its own block, not across later rules)
		expect(css).toMatch(/\.svgicon\s*\{\s*&\s*\{[^}]*background:\s*var\(--icon-resting\)/);
		// Composer icons use --icon-resting / --icon-hover
		expect(css).toMatch(
			/\.composerIconBtn\s*>\s*\.svgicon\s*\{[^}]*background:\s*var\(--icon-resting\)/,
		);
		expect(css).toMatch(
			/\.composerIconBtn:hover\s*>\s*\.svgicon,\s*\.composerIconBtn:focus-visible\s*>\s*\.svgicon\s*\{[^}]*background:\s*var\(--icon-hover\)/,
		);
		// Message & media actions use --icon-resting / --icon-hover
		expect(css).toMatch(
			/\.messageButtons button span\.svgicon,\s*\.controls button span\.svgicon\s*\{[^}]*background:\s*var\(--icon-resting\)/,
		);
		expect(css).toMatch(
			/\.messageButtons button:hover span,\s*\.messageButtons button:focus-visible span,\s*\.controls button:hover span,\s*\.controls button:focus-visible span\s*\{[^}]*background:\s*var\(--icon-hover\)/,
		);
		// Settings header exit buttons use --icon-resting / --icon-hover
		expect(css).toMatch(
			/\.exitsettings\s*>\s*\.svgicon\s*\{[^}]*background:\s*var\(--icon-resting\)/,
		);
		expect(css).toMatch(
			/\.exitsettings:hover\s*>\s*\.svgicon,\s*\.exitsettings:focus-visible\s*>\s*\.svgicon\s*\{[^}]*background:\s*var\(--icon-hover\)/,
		);
		// #settings must not override background to --user-info-text
		const settingsBlock = cssRuleBlock(css, "#settings");
		expect(settingsBlock).not.toMatch(/background\s*:\s*var\(--user-info-text\)/);
		// #memberlisttoggleicon checked rule must not force bright --primary-text-prominent on the span
		const membersCheckedSpan = cssRuleBlock(
			css,
			"#page:has(#memberlisttoggle:checked) #memberlisttoggleicon span",
		);
		expect(membersCheckedSpan).not.toMatch(/var\(--primary-text-prominent\)/);
		expect(css).toMatch(
			/#page:has\(#memberlisttoggle:checked\)\s*#memberlisttoggleicon\s*\{[^}]*background:\s*var\(--interactive-hover-bg\)/,
		);
		// Server rail Option A: both .home .svg-plus and .home .svg-explore are 24px
		expect(css).toMatch(
			/\.home \.svg-plus,\s*\.home \.svg-explore\s*\{[^}]*width:\s*24px;[^}]*height:\s*24px;/,
		);
		// Danger icons route through --icon-danger on both single-class and .svgicon-paired rules
		for (const sel of [".svg-stopstream", ".svg-novideo", ".svg-hangup", ".svg-micmute"]) {
			expect(cssRuleBlock(css, sel), `${sel} uses --icon-danger`).toMatch(
				/background(?:-color)?:\s*var\(--icon-danger\)/,
			);
		}
		expect(css).toMatch(
			/\.svgicon\.svg-stopstream,\s*\.svgicon\.svg-novideo,\s*\.svgicon\.svg-hangup,\s*\.svgicon\.svg-micmute\s*\{[^}]*background:\s*var\(--icon-danger\)/,
		);
		// Off icons route through --icon-off (not opacity dimming)
		for (const sel of [".svg-waitfriend", ".svg-hasfriend"]) {
			const block = cssRuleBlock(css, sel);
			expect(block, `${sel} uses --icon-off`).toMatch(/background:\s*var\(--icon-off\)/);
			expect(block, `${sel} drops opacity: 0.6`).not.toMatch(/opacity:\s*0\.6/);
		}
		expect(css).toMatch(
			/\.svgicon\.svg-waitfriend,\s*\.svgicon\.svg-hasfriend\s*\{[^}]*background:\s*var\(--icon-off\)/,
		);
		// Context menu hover/focus lift must target span.svgicon only (not <img> icons)
		expect(css).toMatch(
			/\.contextbutton:enabled:hover span\.svgicon,\s*\.contextbutton:enabled:focus-visible span\.svgicon\s*\{[^}]*background:\s*var\(--icon-hover\)/,
		);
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
		await userEvent.tab();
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

				// Checked desktop state: icon stays --icon-resting, button carries active pill.
				expect(membersToggle.checked).toBe(true);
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

				// #mic muted state keeps --icon-danger (var(--red)).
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

	it("keeps mobile #maintoggleicon at --icon-resting and lifts icons to --icon-hover on focus-visible", async () => {
		const {doc, win} = mountInFrame(412, "BetMidrash-theme");
		const header = importFromApp(doc, ".channelnamediv");
		const toggleBtn = header.querySelector<HTMLElement>("#maintoggleicon")!;
		toggleBtn.tabIndex = 0;
		const toggleIcon = toggleBtn.querySelector<HTMLElement>("span")!;
		const resting = resolveColor(doc, win, "var(--icon-resting)");
		const hover = resolveColor(doc, win, "var(--icon-hover)");
		expect(win.getComputedStyle(toggleIcon).backgroundColor).toBe(resting);
		await userEvent.tab();
		expect(doc.activeElement).toBe(toggleBtn);
		expect(win.getComputedStyle(toggleIcon).backgroundColor).toBe(hover);

		// Also verify danger & off icons render expected semantic tokens
		doc.body.insertAdjacentHTML(
			"beforeend",
			`<span class="svgicon svg-hangup" id="d-hangup"></span>
			<span class="svgicon svg-stopstream" id="d-stop"></span>
			<span class="svgicon svg-novideo" id="d-novid"></span>
			<span class="svgicon svg-waitfriend" id="o-wait"></span>
			<span class="svgicon svg-hasfriend" id="o-has"></span>`,
		);
		const danger = resolveColor(doc, win, "var(--icon-danger)");
		const off = resolveColor(doc, win, "var(--icon-off)");
		for (const id of ["d-hangup", "d-stop", "d-novid"]) {
			expect(win.getComputedStyle(doc.getElementById(id)!).backgroundColor).toBe(danger);
		}
		for (const id of ["o-wait", "o-has"]) {
			const cs = win.getComputedStyle(doc.getElementById(id)!);
			expect(cs.backgroundColor).toBe(off);
			expect(cs.opacity).toBe("1");
		}
	});

	it("keeps composer, message actions, media controls, settings header, addchannel, and contextmenu icons on --icon-resting and lifts on hover", async () => {
		const styleEl = document.createElement("style");
		styleEl.textContent = `${styleCss}\n${themesCss}\n* { transition: none !important; animation: none !important; }`;
		const host = document.createElement("div");
		host.style.cssText = "position: relative; width: 1280px;";
		host.innerHTML = `<div class="outerTypeBox">
				<button type="button" class="composerIconBtn"><span class="svgicon svg-emoji"></span></button>
			</div>
			<div class="messageButtons" style="position: static"><button type="button"><span class="svgicon svg-reply"></span></button></div>
			<div class="controls" style="position: static"><button type="button"><span class="svgicon svg-delete"></span></button></div>
			<div class="settingsHeaderBtns" style="position: static"><button type="button" class="exitsettings"><span class="svgicon svg-x"></span></button></div>
			<button type="button" class="addchannel" style="margin: 0"><span class="svgicon svg-plus"></span></button>
			<div class="contextmenu" style="position: static"><button type="button" class="contextbutton">Copy<span class="svgicon svg-link"></span></button></div>`;
		const prevClass = document.body.className;
		document.head.append(styleEl);
		document.body.className = "BetMidrash-theme";
		document.body.append(host);
		try {
			const resting = resolveColor(document, window, "var(--icon-resting)");
			const hover = resolveColor(document, window, "var(--icon-hover)");
			for (const [btnSel, iconSel] of [
				[".composerIconBtn", ".composerIconBtn > .svgicon"],
				[".messageButtons button", ".messageButtons button span.svgicon"],
				[".controls button", ".controls button span.svgicon"],
				[".exitsettings", ".exitsettings > .svgicon"],
				[".addchannel", ".addchannel > .svgicon"],
				[".contextbutton", ".contextbutton .svgicon"],
			] as const) {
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
