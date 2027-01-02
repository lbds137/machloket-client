import {afterEach, describe, expect, it} from "vitest";
import {userEvent} from "vitest/browser";
// @ts-expect-error Vite's ?inline import returns the stylesheet text.
import styleCss from "./public/style.css?inline";
// @ts-expect-error Vite's ?inline import returns the stylesheet text.
import themesCss from "./themes.css?inline";

const {Localuser} = await import("./localuser");
const {Form, Options} = await import("./settings");
const {InteractionModal} = await import("./interactions/modal");
const {I18n} = await import("./i18n");
await I18n.done;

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

const BETMIDRASH_THEMES = [
	"BetMidrash-theme",
	"BetMidrash-AMOLED-theme",
	"BetMidrash-Light-theme",
] as const;

const FIELD_TOKENS = [
	"--field-bg",
	"--field-bg-card",
	"--field-border",
	"--field-border-hover",
	"--field-border-focus",
	"--field-border-error",
	"--field-radius",
	"--field-transition",
] as const;

const TEXT_SURFACES = [
	"--primary-bg",
	"--secondary-bg",
	"--channels-bg",
	"--card-bg",
	"--dock-bg",
] as const;

const UNIFIED_FIELDS: [string, string, string, boolean][] = [
	// [label, html, boxSelector, isCardField]
	["text input", `<input type="text">`, "input", false],
	["password input", `<input type="password">`, "input", false],
	["search input", `<input type="search">`, "input", false],
	["date input", `<input type="date">`, "input", false],
	["number input", `<input type="number">`, "input", false],
	["no-type input", `<input>`, "input", false],
	["textarea", `<textarea></textarea>`, "textarea", false],
	["select", `<select><option>One</option></select>`, "select", false],
	[
		"outerTypeBox",
		`<div class="outerTypeBox"><div id="typebox" contenteditable="true"></div></div>`,
		".outerTypeBox",
		false,
	],
	["searchBox", `<div contenteditable="true" class="searchBox"></div>`, ".searchBox", false],
	["searchGifBar", `<input class="searchGifBar">`, ".searchGifBar", false],
	["editMessage", `<div contenteditable="true" class="editMessage"></div>`, ".editMessage", false],
	["fancySelect", `<div class="fancySelect"><input type="text"></div>`, ".fancySelect", false],
	["settingsCard input", `<div class="settingsCard"><input type="text"></div>`, "input", true],
	[
		"settingsCard textarea",
		`<div class="settingsCard"><textarea></textarea></div>`,
		"textarea",
		true,
	],
	[
		"settingsCard select",
		`<div class="settingsCard"><select><option>A</option></select></div>`,
		"select",
		true,
	],
	["interactionModalInput", `<input class="interactionModalInput">`, "input", false],
	["automodField input", `<div class="automodField"><input type="text"></div>`, "input", true],
	[
		"automodField textarea",
		`<div class="automodField"><textarea></textarea></div>`,
		"textarea",
		true,
	],
	[
		"automodField select",
		`<div class="automodField"><select><option>A</option></select></div>`,
		"select",
		true,
	],
	[
		"automodActionDetails input",
		`<div class="automodActionDetails"><input type="text"></div>`,
		"input",
		false,
	],
	[
		"automodActionDetails select",
		`<div class="automodActionDetails"><select><option>A</option></select></div>`,
		"select",
		false,
	],
	["settingsSearch", `<input type="text" class="settingsSearch">`, "input", false],
	["profile input", `<div class="profile hypoprofile"><input></div>`, "input", false],
	["emojiNameInput", `<input type="text" class="emojiNameInput">`, "input", false],
];

let frame: HTMLIFrameElement | undefined;

afterEach(() => {
	frame?.remove();
	frame = undefined;
	for (const el of document.querySelectorAll(".dialogModal, .background")) el.remove();
});

function mountInFrame(width: number, themeClass: string) {
	frame = document.createElement("iframe");
	frame.style.cssText = `width: ${width}px; height: 760px; border: 0`;
	document.body.append(frame);
	const doc = frame.contentDocument!;
	doc.head.insertAdjacentHTML(
		"beforeend",
		`<style>${themesCss}\n${styleCss}</style><style>* { transition: none !important; animation: none !important; }</style>`,
	);
	doc.body.className = themeClass;
	return {doc, win: frame.contentWindow!};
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
	const la = luminance(a);
	const lb = luminance(b);
	return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

describe("Unit B Part 3: shared --field-* tokens", () => {
	it("defines and resolves all 8 --field-* tokens across all 9 built-in themes", () => {
		for (const theme of ALL_THEMES) {
			const {doc, win} = mountInFrame(1280, theme);
			const cs = win.getComputedStyle(doc.body);
			for (const tok of FIELD_TOKENS) {
				expect(cs.getPropertyValue(tok).trim(), `${theme} ${tok}`).not.toBe("");
			}
			frame!.remove();
			frame = undefined;
		}
	});
});

describe("Unit B Part 3: BetMidrash unified corners and background", () => {
	for (const theme of BETMIDRASH_THEMES) {
		it(`unifies borderRadius=2px and field-bg on every text field in ${theme}`, () => {
			const {doc, win} = mountInFrame(1280, theme);
			const expectedBg = resolveColor(doc, win, "var(--field-bg)");
			const expectedCardBg = resolveColor(doc, win, "var(--field-bg-card)");
			const failures: string[] = [];

			for (const [label, html, boxSel, isCardField] of UNIFIED_FIELDS) {
				const wrap = doc.createElement("div");
				wrap.innerHTML = html;
				doc.body.append(wrap);
				const box = wrap.querySelector<HTMLElement>(boxSel)!;
				const cs = win.getComputedStyle(box);
				const wantBg = isCardField ? expectedCardBg : expectedBg;
				if (cs.borderRadius !== "2px") {
					failures.push(`${label}: borderRadius=${cs.borderRadius} (expected 2px)`);
				}
				if (cs.backgroundColor !== wantBg) {
					failures.push(`${label}: bg=${cs.backgroundColor} (expected ${wantBg})`);
				}
				wrap.remove();
			}

			// Reply-attached composer keeps square top corners and 2px bottom corners.
			const replyWrap = doc.createElement("div");
			replyWrap.innerHTML = `<div id="replybox">Replying</div><div id="typediv"><div class="outerTypeBox"><div id="typebox" contenteditable="true"></div></div></div>`;
			doc.body.append(replyWrap);
			const replyCs = win.getComputedStyle(replyWrap.querySelector(".outerTypeBox")!);
			if (replyCs.borderRadius !== "0px 0px 2px 2px") {
				failures.push(`replying outerTypeBox: borderRadius=${replyCs.borderRadius}`);
			}
			replyWrap.remove();

			expect(failures).toEqual([]);
		});
	}
});

describe("Unit B Part 3: hover, focus, error, and disabled states", () => {
	it("shows distinct hover, focus (inset + >=3:1), error (>=3:1 across all surfaces), and disabled cues across all 9 themes", async () => {
		const styleEl = document.createElement("style");
		styleEl.textContent = `${themesCss}\n${styleCss}\n* { transition: none !important; animation: none !important; }`;
		document.head.append(styleEl);
		const prevClass = document.body.className;
		const wrap = document.createElement("div");
		document.body.append(wrap);
		try {
			for (const theme of ALL_THEMES) {
				document.body.className = theme;
				wrap.replaceChildren();
				const borderHover = resolveColor(document, window, "var(--field-border-hover)");
				const borderFocus = resolveColor(document, window, "var(--field-border-focus)");
				const borderError = resolveColor(document, window, "var(--field-border-error)");
				const disabledOpacity = parseFloat(
					window.getComputedStyle(document.body).getPropertyValue("--disabled-opacity").trim(),
				);

				const input = document.createElement("input");
				input.type = "text";
				wrap.append(input);

				// Hover
				await userEvent.hover(input);
				expect(window.getComputedStyle(input).borderTopColor, `${theme} hover`).toBe(borderHover);
				await userEvent.unhover(input);

				// Focus
				input.focus();
				const focusCs = window.getComputedStyle(input);
				expect(focusCs.borderTopColor, `${theme} focus border`).toBe(borderFocus);
				expect(focusCs.boxShadow, `${theme} focus inset`).toContain("inset");

				// Error border + contrast against every surface
				input.blur();
				input.setAttribute("aria-invalid", "true");
				const errCs = window.getComputedStyle(input);
				expect(errCs.borderTopColor, `${theme} invalid border`).toBe(borderError);
				expect(errCs.boxShadow, `${theme} invalid inset`).toContain("inset");

				const errBg = toRgba(errCs.backgroundColor);
				const errFg = toRgba(borderError);
				for (const surface of TEXT_SURFACES) {
					const under = toRgba(resolveColor(document, window, `var(${surface})`));
					const ratio = contrast(over(errFg, over(errBg, under)), under);
					expect(ratio, `${theme} error border on ${surface}`).toBeGreaterThanOrEqual(3);
				}

				// Focused + invalid keeps error border and shows focus outline
				input.focus();
				const bothCs = window.getComputedStyle(input);
				expect(bothCs.borderTopColor, `${theme} focus+invalid border`).toBe(borderError);
				expect(bothCs.outlineStyle, `${theme} focus+invalid outlineStyle`).toBe("solid");
				expect(bothCs.outlineColor, `${theme} focus+invalid outlineColor`).toBe(borderFocus);

				// Hovering an invalid input or focusing an invalid input inside .settingsCard keeps error border
				input.blur();
				await userEvent.hover(input);
				expect(window.getComputedStyle(input).borderTopColor, `${theme} hover+invalid`).toBe(
					borderError,
				);
				await userEvent.unhover(input);

				const cardWrap = document.createElement("div");
				cardWrap.className = "settingsCard";
				const cardInput = document.createElement("input");
				cardInput.type = "text";
				cardInput.setAttribute("aria-invalid", "true");
				cardWrap.append(cardInput);
				wrap.append(cardWrap);
				cardInput.focus();
				expect(
					window.getComputedStyle(cardInput).borderTopColor,
					`${theme} settingsCard focus+invalid`,
				).toBe(borderError);
				cardWrap.remove();

				// Command number input and contenteditable searchBox/editMessage keep error border.
				const cmdWrap = document.createElement("div");
				cmdWrap.className = "commandinput";
				cmdWrap.innerHTML = `<input type="number" aria-invalid="true">`;
				wrap.append(cmdWrap);
				const cmdInput = cmdWrap.querySelector("input")!;
				expect(
					window.getComputedStyle(cmdInput).borderTopColor,
					`${theme} cmd number invalid`,
				).toBe(borderError);
				cmdInput.focus();
				expect(
					window.getComputedStyle(cmdInput).borderTopColor,
					`${theme} cmd number focus+invalid`,
				).toBe(borderError);
				cmdWrap.remove();

				const sb = document.createElement("div");
				sb.className = "searchBox";
				sb.contentEditable = "true";
				sb.setAttribute("aria-invalid", "true");
				wrap.append(sb);
				expect(window.getComputedStyle(sb).borderTopColor, `${theme} searchBox invalid`).toBe(
					borderError,
				);
				sb.focus();
				expect(window.getComputedStyle(sb).borderTopColor, `${theme} searchBox focus+invalid`).toBe(
					borderError,
				);
				sb.remove();

				// Disabled input and read-only composer
				input.removeAttribute("aria-invalid");
				input.disabled = true;
				const disCs = window.getComputedStyle(input);
				expect(parseFloat(disCs.opacity), `${theme} disabled opacity`).toBeCloseTo(
					disabledOpacity,
					2,
				);
				expect(disCs.cursor, `${theme} disabled cursor`).toBe("not-allowed");

				// Disabled .fancySelect fades the wrapper only (no double-opacity on inner input).
				for (const innerAttr of ["", 'type="text"']) {
					const fs = document.createElement("div");
					fs.className = "fancySelect";
					fs.innerHTML = `<input ${innerAttr} disabled>`;
					wrap.append(fs);
					const fsInput = fs.querySelector("input")!;
					const fsOpacity = parseFloat(window.getComputedStyle(fs).opacity);
					const fsInputOpacity = parseFloat(window.getComputedStyle(fsInput).opacity);
					expect(fsOpacity, `${theme} fancySelect wrapper opacity (${innerAttr})`).toBeCloseTo(
						disabledOpacity,
						2,
					);
					expect(fsInputOpacity, `${theme} fancySelect input opacity (${innerAttr})`).toBeCloseTo(
						1,
						2,
					);
					expect(
						fsOpacity * fsInputOpacity,
						`${theme} fancySelect effective opacity (${innerAttr})`,
					).toBeCloseTo(disabledOpacity, 2);
					fs.remove();
				}

				// Non-text disabled inputs are not faded by the text-field rule.
				for (const nonTextType of ["checkbox", "radio"]) {
					const nt = document.createElement("input");
					nt.type = nonTextType;
					nt.disabled = true;
					wrap.append(nt);
					expect(
						parseFloat(window.getComputedStyle(nt).opacity),
						`${theme} disabled ${nonTextType} opacity`,
					).toBeCloseTo(1, 2);
					nt.remove();
				}

				// select hover and .gifmenu .title vs .searchGifBar radius split
				const sel = document.createElement("select");
				sel.innerHTML = `<option>One</option>`;
				wrap.append(sel);
				await userEvent.hover(sel);
				expect(window.getComputedStyle(sel).borderTopColor, `${theme} select hover`).toBe(
					borderHover,
				);
				await userEvent.unhover(sel);
				sel.remove();

				const fieldRadius = window
					.getComputedStyle(document.body)
					.getPropertyValue("--field-radius")
					.trim();
				const gifMenu = document.createElement("div");
				gifMenu.className = "gifmenu";
				gifMenu.innerHTML = `<div class="title">GIFs</div><input class="searchGifBar">`;
				wrap.append(gifMenu);
				expect(
					window.getComputedStyle(gifMenu.querySelector(".title")!).borderTopLeftRadius,
					`${theme} gifmenu title radius`,
				).toBe("4px");
				expect(
					window.getComputedStyle(gifMenu.querySelector(".searchGifBar")!).borderTopLeftRadius,
					`${theme} searchGifBar radius`,
				).toBe(fieldRadius);
				gifMenu.remove();

				const composer = document.createElement("div");
				composer.className = "outerTypeBox";
				composer.innerHTML = `<div id="typebox" contenteditable="false"></div>`;
				wrap.append(composer);
				const disComposerCs = window.getComputedStyle(composer);
				expect(parseFloat(disComposerCs.opacity), `${theme} disabled composer opacity`).toBeCloseTo(
					disabledOpacity,
					2,
				);
				expect(disComposerCs.cursor, `${theme} disabled composer cursor`).toBe("not-allowed");
			}
		} finally {
			wrap.remove();
			styleEl.remove();
			document.body.className = prevClass;
		}
	});

	it("applies focus border and inset ring to specialized text fields", () => {
		const {doc, win} = mountInFrame(1280, "BetMidrash-theme");
		const borderFocus = resolveColor(doc, win, "var(--field-border-focus)");
		const specialized: [string, string, string][] = [
			["automodField input", `<div class="automodField"><input type="text"></div>`, "input"],
			[
				"automodActionDetails input",
				`<div class="automodActionDetails"><input type="text"></div>`,
				"input",
			],
			["searchGifBar", `<input class="searchGifBar">`, "input"],
			["interactionModalInput", `<input class="interactionModalInput">`, "input"],
			["settingsSearch", `<input type="text" class="settingsSearch">`, "input"],
			["profile input", `<div class="profile hypoprofile"><input></div>`, "input"],
			["emojiNameInput", `<input type="text" class="emojiNameInput">`, "input"],
		];
		const failures: string[] = [];
		for (const [label, html, sel] of specialized) {
			const wrap = doc.createElement("div");
			wrap.innerHTML = html;
			doc.body.append(wrap);
			const el = wrap.querySelector<HTMLElement>(sel)!;
			el.focus();
			const cs = win.getComputedStyle(el);
			if (cs.borderTopColor !== borderFocus) {
				failures.push(`${label}: borderTopColor=${cs.borderTopColor} (expected ${borderFocus})`);
			}
			if (!cs.boxShadow.includes("inset")) {
				failures.push(`${label}: missing inset focus ring (boxShadow=${cs.boxShadow})`);
			}
			wrap.remove();
		}
		expect(failures).toEqual([]);
	});
});

describe("Unit B Part 3: Login and Register button width matches fields", () => {
	for (const width of [412, 1280] as const) {
		it(`aligns .createAccount left/right/width with Email and Password in a real Form at ${width}px`, () => {
			const {doc} = mountInFrame(width, "BetMidrash-theme");
			const modal = doc.createElement("div");
			modal.className = "dialogModal nonimagecenter";
			const inner = doc.createElement("div");
			inner.className = "flexttb";
			const form = new Form("login", new Options("login", undefined as never), () => {}, {
				submitText: "Login",
				vsmaller: true,
			});
			form.addTextInput("Email:", "login");
			form.addTextInput("Password:", "password", {password: true});
			const formEl = form.generateHTML();
			form.button.deref()!.classList.add("createAccount");
			inner.append(doc.adoptNode(formEl));
			modal.append(inner);
			doc.body.append(modal);
			const emailRect = modal.querySelector('input[type="text"]')!.getBoundingClientRect();
			const passRect = modal.querySelector('input[type="password"]')!.getBoundingClientRect();
			const btnRect = modal.querySelector("button.createAccount")!.getBoundingClientRect();

			expect(Math.abs(btnRect.left - emailRect.left)).toBeLessThanOrEqual(0.5);
			expect(Math.abs(btnRect.right - emailRect.right)).toBeLessThanOrEqual(0.5);
			expect(Math.abs(btnRect.width - emailRect.width)).toBeLessThanOrEqual(0.5);
			expect(Math.abs(btnRect.width - passRect.width)).toBeLessThanOrEqual(0.5);
		});
	}
});

describe("Unit B Part 3: aria-invalid wiring in Form and InteractionModal", () => {
	it("sets aria-invalid on Form.makeError and clears on edit or Form.clearError", () => {
		const form = new Form("test", new Options("test", undefined as never), () => {});
		const email = form.addTextInput("Email", "email");
		const html = form.generateHTML();
		document.body.append(html);
		const input = html.querySelector("input")!;

		form.error("email", "Invalid email");
		expect(input.getAttribute("aria-invalid")).toBe("true");

		form.clearError("email");
		expect(input.hasAttribute("aria-invalid")).toBe(false);

		form.error("email", "Required");
		expect(input.getAttribute("aria-invalid")).toBe("true");
		input.value = "a@b.c";
		input.dispatchEvent(new Event("input", {bubbles: true}));
		expect(input.hasAttribute("aria-invalid")).toBe(false);
		void email;
		html.remove();
	});

	it("sets aria-invalid on InteractionModal validation failure and clears when fixed", async () => {
		const fakeUser = Object.create(Localuser.prototype) as InstanceType<typeof Localuser>;
		Object.assign(fakeUser, {id: "1", guilds: []});
		const modal = new InteractionModal(
			{
				id: "1",
				nonce: "1",
				channel_id: "2",
				custom_id: "m",
				title: "Modal",
				application: {id: "3", name: "App", icon: null},
				components: [
					{
						type: 18,
						label: "Name",
						component: {type: 4, custom_id: "name", style: 1, min_length: 3, required: true},
					},
				],
			},
			{
				api: "http://modal.test/api/v9",
				headers: {},
				guildId: "4",
				sessionId: "5",
				markdownOwner: fakeUser,
			},
		);
		const root = modal.show();
		const input = root.querySelector("input")!;
		input.value = "a";
		const ok = await modal.submit();
		expect(ok).toBe(false);
		expect(input.getAttribute("aria-invalid")).toBe("true");

		input.value = "abcd";
		input.dispatchEvent(new Event("input", {bubbles: true}));
		expect(input.hasAttribute("aria-invalid")).toBe(false);
		await modal.close();
	});
});

describe("Unit B Part 3: CSS source guard", () => {
	it("routes unified text-field rules through --field-* tokens", () => {
		const outerMatch = styleCss.match(/^\.outerTypeBox\s*\{([^}]*)\}/m)?.[1] ?? "";
		expect(outerMatch).toContain("var(--field-bg)");
		expect(outerMatch).toContain("var(--field-border)");
		expect(outerMatch).toContain("var(--field-radius)");

		const searchMatch = styleCss.match(/^\.searchBox\s*\{([^}]*)\}/m)?.[1] ?? "";
		expect(searchMatch).toContain("var(--field-bg)");
		expect(searchMatch).toContain("var(--field-border)");
		expect(searchMatch).toContain("var(--field-radius)");

		const gifMatch = styleCss.match(/^\.searchGifBar\s*\{([^}]*)\}/m)?.[1] ?? "";
		expect(gifMatch).toContain("var(--field-bg)");
		expect(gifMatch).toContain("var(--field-border)");
		expect(gifMatch).toContain("var(--field-radius)");

		const modalMatch = styleCss.match(/^\.interactionModalInput\s*\{([^}]*)\}/m)?.[1] ?? "";
		expect(modalMatch).toContain("var(--field-bg)");
		expect(modalMatch).toContain("var(--field-border)");
		expect(modalMatch).toContain("var(--field-radius)");

		const createMatch = styleCss.match(/^\.createAccount\s*\{([^}]*)\}/m)?.[1] ?? "";
		expect(createMatch).not.toContain("width: 94%");
		expect(createMatch).toContain("calc(100% - 32px)");
	});

	it("disables --field-transition with valid transition value under prefers-reduced-motion: reduce", () => {
		const reducedBlock =
			themesCss.match(
				/@media\s*\(\s*prefers-reduced-motion:\s*reduce\s*\)\s*\{([\s\S]*?\}\s*\})/,
			)?.[1] ?? "";
		expect(reducedBlock).toContain("--field-transition: border-color 0s, box-shadow 0s");
	});
});
