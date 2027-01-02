import {afterEach, beforeAll, expect, it} from "vitest";
import {userEvent} from "vitest/browser";

await import("./localuser");
const {Dialog} = await import("./settings");
const {MarkDown} = await import("./markdown");
const {
	DEFAULT_PRIMARY_COLOR,
	DEFAULT_SECONDARY_COLOR,
	LEGACY_DEFAULT_ACCENT_COLOR,
	UserPreferences,
} = await import("./utils/storage/userPreferences");
const {Permissions} = await import("./permissions");
const {Guild} = await import("./guild");
const {Role} = await import("./role");
const {Member} = await import("./member");
const {RoleList} = await import("./role");
const {I18n} = await import("./i18n");

beforeAll(() => I18n.done);

// @ts-expect-error Vite's ?inline import returns the stylesheet text.
const {default: style} = await import("./public/style.css?inline");
// @ts-expect-error Vite's ?inline import returns the stylesheet text.
const {default: themes} = await import("./themes.css?inline");
document.head.insertAdjacentHTML("beforeend", `<style>${style}</style><style>${themes}</style>`);

const LEGACY_ACCENT = LEGACY_DEFAULT_ACCENT_COLOR;
const DARK_ACCENT_TEST_ACCENTS = [
	DEFAULT_PRIMARY_COLOR,
	LEGACY_ACCENT,
	"#5800f2",
	"#000000",
	"#ffff00",
	"#00ffff",
	"#00ff00",
	"#ffffff",
];

function label(theme: string, accent: string) {
	return `${theme}${accent === DEFAULT_PRIMARY_COLOR ? "" : ` at ${accent}`}`;
}

afterEach(() => {
	document.body.className = "";
	document.body.replaceChildren();
	document.documentElement.style.removeProperty("--accent-color");
	document.documentElement.style.removeProperty("--accent-secondary");
});

/** Draws message text the way a message does, on a page in `theme`. */
function render(text: string, theme: string) {
	document.body.className = theme + "-theme";
	const html = new MarkDown(text).makeHTML();
	document.body.append(html);
	return html;
}

/** The theme's own value for a colour variable, as the browser resolves it. */
function themeColor(name: string) {
	const probe = document.createElement("span");
	probe.style.color = `var(${name})`;
	document.body.append(probe);
	const color = getComputedStyle(probe).color;
	probe.remove();
	return color;
}

const colorCanvas = document.createElement("canvas");
colorCanvas.width = colorCanvas.height = 1;
const colorPaint = colorCanvas.getContext("2d", {willReadFrequently: true})!;

/** `[r, g, b, a]` (channels 0–255, alpha 0–1) of any computed colour, including `color(xyz-d65 …)`. */
function channels(color: string) {
	if (!/^(?:rgba?\(|color\(srgb )/.test(color)) {
		colorPaint.clearRect(0, 0, 1, 1);
		colorPaint.fillStyle = "#010203";
		colorPaint.fillStyle = color;
		expect(colorPaint.fillStyle, `canvas takes ${color}`).not.toBe("#010203");
		colorPaint.fillRect(0, 0, 1, 1);
		const [r, g, b, a] = colorPaint.getImageData(0, 0, 1, 1).data;
		return [r, g, b, a / 255];
	}
	const nums = color.match(/-?\d+(\.\d+)?(e-?\d+)?/g)!.map(Number);
	const srgb = color.startsWith("color(srgb ");
	const [r, g, b] = nums.slice(0, 3).map((v) => (srgb ? v * 255 : v));
	return [r, g, b, nums[3] ?? 1];
}

/** WCAG relative luminance of a computed colour (its alpha is ignored). */
function luminance(color: string) {
	const [r, g, b] = channels(color)
		.slice(0, 3)
		.map((v) => {
			const c = v / 255;
			return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
		});
	return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

for (const theme of ["Onyx", "Fuzzy", "BetMidrash", "BetMidrash-Light", "BetMidrash-AMOLED"]) {
	it(`a hidden spoiler shows as a bar you can see on ${theme}`, () => {
		const spoiler = render("before ||secret|| after", theme).querySelector(".spoiler")!;
		const bar = getComputedStyle(spoiler).backgroundColor;
		const page = themeColor("--primary-bg");

		// Discord's hidden spoiler is a solid bar clearly separated from the page.
		expect(Math.abs(luminance(bar) - luminance(page))).toBeGreaterThan(0.04);
		// …and the words stay hidden in it.
		expect(getComputedStyle(spoiler).color).toBe(bar);
	});
}

/** `top` painted over the opaque `under`, as an `rgb(…)` string. */
function over(top: string, under: string) {
	const [r, g, b, a] = channels(top);
	const base = channels(under);
	const mixed = [r, g, b].map((v, i) => v * a + base[i] * (1 - a));
	return `rgb(${mixed.join(", ")})`;
}

function contrast(a: string, b: string) {
	const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
	return (hi + 0.05) / (lo + 0.05);
}

/** Reads the settled computed background of a `.messagediv` while its `:hover` /
 * `:has(:focus-visible)` parity rule is active (a focused `<input>` always matches
 * `:focus-visible` in Chromium; disabling `.messagediv`'s 0.1s background transition avoids
 * reading the t=0 interpolated frame). */
function hoveredRowBackground(rowEl: HTMLElement) {
	rowEl.style.transition = "none";
	const rest = getComputedStyle(rowEl).backgroundColor;
	const input = document.createElement("input");
	input.type = "text";
	rowEl.append(input);
	input.focus();
	const active = getComputedStyle(rowEl).backgroundColor;
	input.remove();
	expect(active, "hovered/:has(:focus-visible) rule actually changed row background").not.toBe(
		rest,
	);
	return active;
}

/** Every built-in theme at the default primary and legacy accents, plus Dark-Accent at bright
 *  accents that must hold the same floors (the legacy accent stays in the list for the look pin). */
const cases: {theme: string; accent: string}[] = [
	...[
		"Dark",
		"WHITE",
		"Light",
		"Onyx",
		"Fuzzy",
		"BetMidrash",
		"BetMidrash-Light",
		"BetMidrash-AMOLED",
	].flatMap((theme) => [DEFAULT_PRIMARY_COLOR, LEGACY_ACCENT].map((accent) => ({theme, accent}))),
	...[DEFAULT_PRIMARY_COLOR, LEGACY_ACCENT, "#ffff00", "#00ff00", "#00ffff", "#ffffff"].map(
		(accent) => ({
			theme: "Dark-Accent",
			accent,
		}),
	),
];

// The reply spine is the line from a reply's avatar up to the replied-to line:
// meaningful structure, so WCAG 1.4.11 wants 3:1 against whatever the message
// row is painted with: the page, the hover row, a mention, a reply to you.
for (const {theme, accent} of cases) {
	it(`the reply spine stands out at 3:1 on every message backdrop on ${label(theme, accent)}`, () => {
		document.documentElement.style.setProperty("--accent-color", accent);
		document.body.className = theme + "-theme";
		const row = (cls: string) => {
			const div = document.createElement("div");
			div.className = "messagediv " + cls;
			const spine = document.createElement("div");
			spine.className = "flexltr replyflex";
			div.append(spine);
			document.body.append(div);
			return {div, spine};
		};
		const page = themeColor("--primary-bg");
		const hover = over(themeColor("--primary-hover"), page);
		const backdrops: Record<string, string> = {page, hover};
		// A mention's overlay outranks the hover rule (same specificity, later), so a hovered
		// mention still shows the page through it; `.replying:hover` shares its rule with
		// `.replying:has(:focus-visible)` and computes its own color-mix over `--primary-hover`.
		for (const secondary of [DEFAULT_SECONDARY_COLOR, "#ffffff", "#000000"]) {
			document.documentElement.style.setProperty("--accent-secondary", secondary);
			backdrops[`mentioned (${secondary})`] = over(
				getComputedStyle(row("mentioned").div).backgroundColor,
				page,
			);
		}
		document.documentElement.style.setProperty("--accent-secondary", DEFAULT_SECONDARY_COLOR);
		const replyingRow = row("replying").div;
		const replying = getComputedStyle(replyingRow).backgroundColor;
		backdrops.replying = over(replying, page);
		backdrops["replying + hover"] = over(hoveredRowBackground(replyingRow), page);
		const spine = getComputedStyle(row("").spine, "::before");

		for (const edge of ["Top", "Left"] as const) {
			// The connector must actually paint, or a colour check would pass on nothing.
			expect(parseFloat(spine[`border${edge}Width`]), `${edge} width`).toBeGreaterThan(0);
			expect(spine[`border${edge}Style`], `${edge} style`).toBe("solid");
			const line = spine[`border${edge}Color`];
			for (const [name, backdrop] of Object.entries(backdrops)) {
				expect(
					contrast(over(line, backdrop), backdrop),
					`${edge} on ${name} (${line} on ${backdrop})`,
				).toBeGreaterThanOrEqual(3);
			}
		}
	});
}

// Carried low #244(1): the thread connectors share --reply-line but sit on the channel
// sidebar, so they are measured against --channels-bg, not the message backdrops.
for (const {theme, accent} of cases) {
	it(`the thread connectors stand out at 3:1 on the channel sidebar on ${label(theme, accent)}`, () => {
		document.documentElement.style.setProperty("--accent-color", accent);
		document.body.className = theme + "-theme";
		const threads = document.createElement("div");
		threads.className = "threads";
		const button = document.createElement("button");
		threads.append(button);
		document.body.append(threads);
		const sidebar = themeColor("--channels-bg");

		for (const pseudo of ["::before", "::after"] as const) {
			const connector = getComputedStyle(button, pseudo);
			// The connector must actually paint, or a colour check would pass on nothing.
			expect(parseFloat(connector.borderLeftWidth), `${pseudo} left width`).toBeGreaterThan(0);
			expect(connector.borderLeftStyle, `${pseudo} left style`).toBe("solid");
			const line = connector.borderLeftColor;
			expect(
				contrast(over(line, sidebar), sidebar),
				`${pseudo} connector on sidebar (${line} on ${sidebar})`,
			).toBeGreaterThanOrEqual(3);
		}
	});
}

// Carried low #244(2): a forward block's border sits on the card it outlines, so WCAG
// 1.4.11 measures it against --embed-bg (the adjacent fill), not the message behind.
for (const {theme, accent} of cases) {
	it(`the forward block's border stands out at 3:1 on its card on ${label(theme, accent)}`, () => {
		document.documentElement.style.setProperty("--accent-color", accent);
		document.body.className = theme + "-theme";
		const card = document.createElement("div");
		card.className = "forwardBlock";
		document.body.append(card);
		const fill = themeColor("--embed-bg");
		const border = getComputedStyle(card);

		// The border must actually paint, or a colour check would pass on nothing.
		expect(parseFloat(border.borderLeftWidth), "left width").toBeGreaterThan(0);
		expect(border.borderLeftStyle, "left style").toBe("solid");
		const line = border.borderLeftColor;
		expect(
			contrast(over(line, fill), fill),
			`forward border on card (${line} on ${fill})`,
		).toBeGreaterThanOrEqual(3);
	});
}

// TASK-193 + TASK-197: Dark-Accent surfaces derive from a channel-capped copy of the accent
// so bright accents never paint a surface lighter than the default accent does, and soft text
// alpha is raised so every accent — including the default and #ffffff — clears 4.5:1 AA while
// staying visibly softer than primary text.
it("Dark-Accent text meets 4.5:1 AA at every accent and never drops below the default's", () => {
	const defaultRatios = (() => {
		// Baseline uses LEGACY_ACCENT because the Dark-Accent clamp ceiling equals it;
		// DEFAULT_PRIMARY_COLOR is verified in DARK_ACCENT_TEST_ACCENTS below.
		document.documentElement.style.setProperty("--accent-color", LEGACY_ACCENT);
		document.body.className = "Dark-Accent-theme";
		const page = themeColor("--primary-bg");
		const secondary = themeColor("--secondary-bg");
		const soft = over(themeColor("--primary-text-soft"), page);
		const primary = themeColor("--primary-text");
		expect(luminance(soft), "soft text remains quieter than primary").toBeLessThan(
			luminance(primary),
		);
		return {
			soft: contrast(soft, page),
			primary: contrast(primary, page),
			secondaryText: contrast(themeColor("--secondary-text"), secondary),
		};
	})();
	for (const accent of DARK_ACCENT_TEST_ACCENTS) {
		document.documentElement.style.setProperty("--accent-color", accent);
		document.body.className = "Dark-Accent-theme";
		const page = themeColor("--primary-bg");
		const soft = over(themeColor("--primary-text-soft"), page);
		expect(contrast(soft, page), `soft text AA at ${accent}`).toBeGreaterThanOrEqual(4.5);
		expect(contrast(soft, page), `soft text >= default at ${accent}`).toBeGreaterThanOrEqual(
			defaultRatios.soft,
		);
		expect(
			contrast(themeColor("--primary-text"), page),
			`primary text AA at ${accent}`,
		).toBeGreaterThanOrEqual(4.5);
		expect(
			contrast(themeColor("--primary-text"), page),
			`primary text >= default at ${accent}`,
		).toBeGreaterThanOrEqual(defaultRatios.primary);
		const secondary = themeColor("--secondary-bg");
		expect(
			contrast(themeColor("--secondary-text"), secondary),
			`secondary text AA at ${accent}`,
		).toBeGreaterThanOrEqual(4.5);
		expect(
			contrast(themeColor("--secondary-text"), secondary),
			`secondary text >= default at ${accent}`,
		).toBeGreaterThanOrEqual(defaultRatios.secondaryText);
	}
});

// TASK-197: Dark-Accent links must meet 4.5:1 AA at the default accent and across dark,
// saturated and bright accents (previously 3.767:1 at #5865F2 and 4.244:1 at #5800f2).
it("Dark-Accent links meet 4.5:1 AA at every accent", () => {
	for (const accent of DARK_ACCENT_TEST_ACCENTS) {
		document.documentElement.style.setProperty("--accent-color", accent);
		document.body.className = "Dark-Accent-theme";
		const page = themeColor("--primary-bg");
		const link = themeColor("--link");
		expect(contrast(link, page), `link on page at ${accent}`).toBeGreaterThanOrEqual(4.5);
		const row = document.createElement("div");
		row.className = "messagediv replying";
		document.body.append(row);
		const replyingOverlay = getComputedStyle(row).backgroundColor;
		expect(channels(replyingOverlay)[3], `replying row paints at ${accent}`).toBeGreaterThan(0);
		const replying = over(replyingOverlay, page);
		row.remove();
		expect(contrast(link, replying), `link on replying row at ${accent}`).toBeGreaterThanOrEqual(
			4.5,
		);
	}
});

// TASK-197 + carried low: the message-jump flash tints with the clamped accent so soft text
// and links stay at 4.5:1 AA at the default accent and under bright accents alike.
it("Dark-Accent jumped-message flash keeps soft text and links at 4.5:1 AA at every accent", () => {
	for (const accent of DARK_ACCENT_TEST_ACCENTS) {
		document.documentElement.style.setProperty("--accent-color", accent);
		document.body.className = "Dark-Accent-theme";
		const page = themeColor("--primary-bg");
		const jumpOverlay = themeColor("--message-jump-bg");
		expect(channels(jumpOverlay)[3], `jump flash paints at ${accent}`).toBeGreaterThan(0);
		const jumpBackdrop = over(jumpOverlay, page);
		const soft = over(themeColor("--primary-text-soft"), jumpBackdrop);
		expect(
			contrast(soft, jumpBackdrop),
			`soft text on jump row at ${accent}`,
		).toBeGreaterThanOrEqual(4.5);
		expect(
			contrast(themeColor("--link"), jumpBackdrop),
			`link on jump row at ${accent}`,
		).toBeGreaterThanOrEqual(4.5);
	}
});

// TASK-197: focus rings (--focus, plus focused inputs and .SettingsButton:focus-visible) meet
// WCAG 1.4.11's 3:1 component contrast floor across interactive surfaces at every accent.
it("Dark-Accent focus rings meet 3:1 component contrast at every accent", () => {
	for (const accent of DARK_ACCENT_TEST_ACCENTS) {
		document.documentElement.style.setProperty("--accent-color", accent);
		document.body.className = "Dark-Accent-theme";
		const focus = themeColor("--focus");
		for (const surface of [
			"--primary-bg",
			"--secondary-bg",
			"--channels-bg",
			"--channel-selected",
			"--typebox-bg",
		]) {
			const bg = themeColor(surface);
			expect(
				contrast(focus, bg),
				`focus on ${surface} at ${accent} (${focus} on ${bg})`,
			).toBeGreaterThanOrEqual(3);
		}
		// Input :focus borders (plain and inside .settingsCard) share --focus rather than
		// bypassing it with raw --accent-color (disable the 0.15s transition to read settled).
		const input = document.createElement("input");
		input.type = "text";
		input.style.transition = "none";
		document.body.append(input);
		input.focus();
		expect(getComputedStyle(input).borderTopColor, `input:focus border at ${accent}`).toBe(focus);
		input.remove();

		const card = document.createElement("div");
		card.className = "settingsCard";
		const cardInput = document.createElement("input");
		cardInput.type = "text";
		cardInput.style.transition = "none";
		card.append(cardInput);
		document.body.append(card);
		cardInput.focus();
		expect(
			getComputedStyle(cardInput).borderTopColor,
			`.settingsCard input:focus border at ${accent}`,
		).toBe(focus);
		card.remove();
	}
	// .SettingsButton:focus-visible must also route through --focus, never raw --accent-color.
	const settingsBtnFocus = style.match(/\.SettingsButton:focus-visible\s*\{[^}]*\}/)?.[0] ?? "";
	expect(settingsBtnFocus).toContain("var(--focus");
	expect(settingsBtnFocus).not.toContain("var(--accent-color");
});

// TASK-198: mention chips are text backdrops — clamping --mention through --accent-mix keeps
// primary text at 4.5:1 AA in both resting and hovered states on every message backdrop.
it("Dark-Accent mention chips keep primary text at 4.5:1 AA resting and hovered at every accent", () => {
	for (const accent of DARK_ACCENT_TEST_ACCENTS) {
		document.documentElement.style.setProperty("--accent-color", accent);
		document.body.className = "Dark-Accent-theme";
		const row = (cls: string) => {
			const div = document.createElement("div");
			div.className = "messagediv " + cls;
			document.body.append(div);
			return div;
		};
		const page = themeColor("--primary-bg");
		const hover = over(themeColor("--primary-hover"), page);
		const replyingRow = row("replying");
		const replyingOverlay = getComputedStyle(replyingRow).backgroundColor;
		const replyingHoverOverlay = hoveredRowBackground(replyingRow);
		expect(channels(replyingOverlay)[3], `replying row paints at ${accent}`).toBeGreaterThan(0);
		const backdrops: Record<string, string> = {
			page,
			hover,
			replying: over(replyingOverlay, page),
			"replying + hover": over(replyingHoverOverlay, page),
		};
		for (const secondary of [DEFAULT_SECONDARY_COLOR, "#ffffff", "#000000"]) {
			document.documentElement.style.setProperty("--accent-secondary", secondary);
			const mentionedOverlay = getComputedStyle(row("mentioned")).backgroundColor;
			expect(
				channels(mentionedOverlay)[3],
				`mentioned row paints at ${accent} / ${secondary}`,
			).toBeGreaterThan(0);
			backdrops[`mentioned (${secondary})`] = over(mentionedOverlay, page);
			backdrops[`mentioned + hover (${secondary})`] = over(mentionedOverlay, hover);
		}
		document.documentElement.style.setProperty("--accent-secondary", DEFAULT_SECONDARY_COLOR);
		// Tie the hover read to the actual `.mentionMD:hover::before` rule in style.css so a
		// rule edit away from `var(--mention)` cannot bypass this check silently.
		const mentionHoverRule = style.match(/\.mentionMD:hover::before[^{]*\{[^}]*\}/)?.[0] ?? "";
		expect(mentionHoverRule).toContain("var(--mention)");
		const chip = document.createElement("span");
		chip.className = "mentionMD";
		chip.textContent = "@user";
		document.body.append(chip);
		const restOverlay = getComputedStyle(chip, "::before").backgroundColor;
		const hoverOverlay = themeColor("--mention");
		// Both states must paint, with hover distinctly stronger than resting.
		expect(channels(restOverlay)[3], `resting chip alpha at ${accent}`).toBeGreaterThan(0);
		expect(channels(hoverOverlay)[3], `hover chip alpha at ${accent}`).toBeGreaterThan(
			channels(restOverlay)[3],
		);
		const text = themeColor("--primary-text");
		for (const [name, backdrop] of Object.entries(backdrops)) {
			const restBg = over(restOverlay, backdrop);
			const hoverBg = over(hoverOverlay, backdrop);
			expect(contrast(text, restBg), `mention rest on ${name} at ${accent}`).toBeGreaterThanOrEqual(
				4.5,
			);
			expect(
				contrast(text, hoverBg),
				`mention hover on ${name} at ${accent}`,
			).toBeGreaterThanOrEqual(4.5);
		}
		document.body.replaceChildren();
	}
});

// Dark-Accent's surface-mix clamp ceiling is fixed at the safe #5865F2 channels (r=88, g=101, b=242),
// NOT the new #8B6CF6 default (r=139), because r=139 would lighten --message-jump-bg and .replying
// under pinned-light soft text below 4.5:1.
const SAFE_DARK_ACCENT_CLAMP = "#5865f2";
it("Dark-Accent's clamp ceiling matches the proven safe surface ceiling", () => {
	const matches = [
		...themes.matchAll(
			/clamp\(0,\s*r,\s*(\d+)\)\s+clamp\(0,\s*g,\s*(\d+)\)\s+clamp\(0,\s*b,\s*(\d+)\)/g,
		),
	];
	// Both the @supports guard and the --accent-mix declaration carry the same clamp values.
	expect(matches.length).toBe(2);
	for (const [, r, g, b] of matches) {
		const encoded = "#" + [r, g, b].map((v) => Number(v).toString(16).padStart(2, "0")).join("");
		expect(encoded).toBe(SAFE_DARK_ACCENT_CLAMP);
	}
	// The new default primary (#8B6CF6) is also valid and stays readable on Dark-Accent surfaces.
	expect(new UserPreferences().accentColor.toLowerCase()).toBe("#8b6cf6");
	document.documentElement.style.setProperty("--accent-color", "#8B6CF6");
	document.body.className = "Dark-Accent-theme";
	expect(
		contrast(themeColor("--primary-text-soft"), themeColor("--primary-bg")),
	).toBeGreaterThanOrEqual(4.5);
});

// TASK-193 look pin: the clamp ceiling matches the legacy default accent's (#5865F2) own
// channels, so the legacy default passes through unclamped and its three core surface mixes
// stay unchanged.
it("the legacy default accent's Dark-Accent page colour is unchanged by the clamp", () => {
	document.documentElement.style.setProperty("--accent-color", LEGACY_ACCENT);
	document.body.className = "Dark-Accent-theme";
	// Captured from the pre-clamp behavior at the legacy accent, where clamped == raw bit-exact:
	// secondary color(srgb 0.192627 0.206902 0.361726), channels color(srgb 0.219765 0.236078 0.41302).
	expect(channels(themeColor("--primary-bg")).slice(0, 3).map(Math.round)).toEqual([72, 76, 126]);
	expect(channels(themeColor("--secondary-bg")).slice(0, 3).map(Math.round)).toEqual([49, 53, 92]);
	expect(channels(themeColor("--channels-bg")).slice(0, 3).map(Math.round)).toEqual([56, 60, 105]);
});

it("subtext inside a hidden spoiler stays hidden", () => {
	const spoiler = render("||-# secret||", "Onyx").querySelector(".spoiler")!;
	const small = spoiler.querySelector(".subtext")!;

	expect(getComputedStyle(small).color).toBe(getComputedStyle(spoiler).backgroundColor);
});

it("subtext reads quieter than the body text, and its links keep the link colour", () => {
	const html = render("body\n-# Model: [free](https://example.com/free)", "Onyx");
	const small = html.querySelector("small")!;

	expect(getComputedStyle(small).color).toBe(themeColor("--primary-text-soft"));
	expect(getComputedStyle(small.querySelector("a")!).color).toBe(themeColor("--link"));
});

// TASK-221: GIF focus rings sit over arbitrary media frames (pure black to pure white). A dual
// high-contrast halo guarantees >= 3:1 WCAG 1.4.11 contrast against any pixel luminance, and the
// per-GIF pause button keeps >= 24px target size and >= 4.5:1 icon contrast over both extremes.
it("GIF focus halo and pause button hold contrast over arbitrary black-to-white frames", () => {
	// 1. Clipped .messageimgdiv focus halo paints both a dark and light inset ring on ::after.
	expect(style).toMatch(
		/\.messageimgdiv:has\(\s*>\s*\.gifvEmbed:focus-visible,\s*>\s*\.messageimg:focus-visible\s*\)::after/,
	);
	const haloRule = style.match(
		/\.messageimgdiv:has\(\s*>\s*\.gifvEmbed:focus-visible,\s*>\s*\.messageimg:focus-visible\s*\)::after\s*\{([^}]*)\}/,
	)?.[1];
	expect(haloRule).toBeTruthy();
	expect(haloRule).toContain("#000000");
	expect(haloRule).toContain("#ffffff");
	// Check luminance math: against every sRGB grey from #000 to #fff, max(contrast(c,#000), contrast(c,#fff)) >= 4.5.
	for (let step = 0; step <= 255; step += 15) {
		const frame = `rgb(${step}, ${step}, ${step})`;
		const best = Math.max(contrast(frame, "rgb(0, 0, 0)"), contrast(frame, "rgb(255, 255, 255)"));
		expect(best, `frame ${frame}`).toBeGreaterThanOrEqual(4.5);
	}

	// 1b. Standalone animated <img> outside .messageimgdiv keeps the same black+white dual ring.
	const standaloneRule = style.match(/img\.animatedGif:focus-visible\s*\{([^}]*)\}/)?.[1];
	expect(standaloneRule).toBeTruthy();
	expect(standaloneRule).toContain("#000000");
	expect(standaloneRule).toContain("#ffffff");

	// 2. Per-GIF pause button meets >= 24px target size and >= 4.5:1 icon contrast over black & white frames in both Dark and Light themes.
	for (const theme of ["Dark", "Light"]) {
		document.body.className = theme + "-theme";
		const wrap = document.createElement("div");
		wrap.className = "messageimgdiv";
		const btn = document.createElement("button");
		btn.type = "button";
		btn.className = "gifPauseBtn";
		const icon = document.createElement("span");
		icon.className = "svg-pause";
		btn.append(icon);
		wrap.append(btn);
		document.body.append(wrap);

		const btnStyle = getComputedStyle(btn);
		expect(parseFloat(btnStyle.width), `${theme} width`).toBeGreaterThanOrEqual(24);
		expect(parseFloat(btnStyle.height), `${theme} height`).toBeGreaterThanOrEqual(24);
		const iconBg = getComputedStyle(icon).backgroundColor;
		for (const frame of ["rgb(0, 0, 0)", "rgb(255, 255, 255)"]) {
			const composited = over(btnStyle.backgroundColor, frame);
			expect(
				contrast(iconBg, composited),
				`${theme} pause icon on ${frame}`,
			).toBeGreaterThanOrEqual(4.5);
		}
		wrap.remove();
	}

	// 3. Unrevealed spoiler overlay (.fSpoil) stacks above .gifPauseBtn and .gifPauseBtn[hidden] is display:none.
	document.body.className = "Dark-theme";
	const spoilerWrap = document.createElement("div");
	spoilerWrap.className = "messageimgdiv";
	spoilerWrap.style.width = "200px";
	spoilerWrap.style.height = "150px";
	const spoilerBtn = document.createElement("button");
	spoilerBtn.type = "button";
	spoilerBtn.className = "gifPauseBtn";
	const spoiler = document.createElement("div");
	spoiler.className = "fSpoil";
	spoilerWrap.append(spoilerBtn, spoiler);
	document.body.append(spoilerWrap);
	try {
		expect(Number(getComputedStyle(spoiler).zIndex)).toBeGreaterThan(
			Number(getComputedStyle(spoilerBtn).zIndex),
		);
		const rect = spoilerBtn.getBoundingClientRect();
		const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
		expect(hit).toBe(spoiler);

		spoilerBtn.hidden = true;
		expect(getComputedStyle(spoilerBtn).display).toBe("none");
	} finally {
		spoilerWrap.remove();
	}
});

/** A channel's permission list as its settings show it, or the server's, with nothing in
 * transition. */
function permissionList(kind: "channel" | "server" = "channel") {
	const target = {id: "r1", name: "Mods"};
	const channel = {permission_overwrites: new Map(), hasPermission: () => true};
	const list = new RoleList(
		[[target as never, new Permissions("0", "0")]],
		{info: {}, headers: {}, roleids: new Map(), localuser: {userMap: new Map()}} as never,
		() => {},
		kind === "channel" && (channel as never),
	);
	const page = document.createElement("div");
	page.className = "flexttb menu background";
	const html = list.generateHTML();
	html.querySelectorAll(".mobileHidden").forEach((e) => e.classList.remove("mobileHidden"));
	const still = document.createElement("style");
	still.textContent = "* { transition: none !important; animation: none !important; }";
	page.append(still, html);
	document.body.append(page);
	return html;
}

/** The colour behind an element's content: every background from the page up, one over the other. */
function backdrop(element: Element | null): string {
	if (!element) return "rgb(255, 255, 255)";
	return over(getComputedStyle(element).backgroundColor, backdrop(element.parentElement));
}

/** An element's text colour as it shows, faded by its opacity. */
function shownColor(element: Element) {
	const {color, opacity} = getComputedStyle(element);
	const [r, g, b, a] = channels(color);
	return over(`rgba(${r}, ${g}, ${b}, ${a * Number(opacity)})`, backdrop(element));
}

const themeAccents = [
	["Dark", [DEFAULT_PRIMARY_COLOR, LEGACY_ACCENT]],
	["WHITE", [DEFAULT_PRIMARY_COLOR, LEGACY_ACCENT]],
	["Light", [DEFAULT_PRIMARY_COLOR, LEGACY_ACCENT]],
	["Onyx", [DEFAULT_PRIMARY_COLOR, LEGACY_ACCENT]],
	["Fuzzy", [DEFAULT_PRIMARY_COLOR, LEGACY_ACCENT]],
	["BetMidrash", [DEFAULT_PRIMARY_COLOR, LEGACY_ACCENT, "#000000", "#ffff00"]],
	["BetMidrash-Light", [DEFAULT_PRIMARY_COLOR, LEGACY_ACCENT, "#000000", "#ffff00"]],
	["BetMidrash-AMOLED", [DEFAULT_PRIMARY_COLOR, LEGACY_ACCENT, "#000000", "#ffff00"]],
	["Dark-Accent", DARK_ACCENT_TEST_ACCENTS],
] as const;

for (const [theme, accents] of themeAccents) {
	it(`the bar on a permission list's open row stands out at 3:1 on ${theme}`, () => {
		document.body.className = theme + "-theme";
		const row = permissionList().querySelector<HTMLElement>(".SettingsButton")!;
		for (const accent of accents) {
			document.documentElement.style.setProperty("--accent-color", accent);
			row.blur();
			const rest = getComputedStyle(row).backgroundColor;
			for (const focused of [false, true]) {
				if (focused) {
					row.focus({focusVisible: true} as FocusOptions);
					expect(getComputedStyle(row).backgroundColor, `focused at ${accent}`).not.toBe(rest);
				}
				const {borderInlineStartColor: bar, borderInlineStartWidth: width} = getComputedStyle(
					row,
					"::before",
				);
				const under = backdrop(row);
				// A colour the theme lacks drops the whole border, and leaves the text colour here.
				expect(width).toBe("4px");
				expect(channels(bar)[3], `${bar} at ${accent}`).toBe(1);
				expect(contrast(bar, under), `${bar} on ${under} at ${accent}`).toBeGreaterThanOrEqual(3);
			}
		}
	});

	it(`a permission's switch stands out at 3:1 on ${theme}, on and off`, () => {
		document.body.className = theme + "-theme";
		const control = permissionList("server").querySelector(".permControl")!;
		const toggle = control.querySelector<HTMLButtonElement>(".permSwitch")!;
		const thumb = toggle.querySelector(".permSwitchThumb")!;
		const {width, height} = toggle.getBoundingClientRect();
		expect(Math.min(width, height)).toBeGreaterThanOrEqual(24);
		for (const accent of accents) {
			document.documentElement.style.setProperty("--accent-color", accent);
			const starts: number[] = [];
			for (const [on, focused] of [
				[false, false],
				[true, false],
				[false, true],
				[true, true],
			]) {
				if ((toggle.getAttribute("aria-checked") === "true") !== on) toggle.click();
				// Every button's focus and hover fill is one rule, which the off state must not take.
				if (focused) toggle.focus();
				else toggle.blur();
				expect(toggle.matches(":focus-visible")).toBe(focused);
				const name = `${on ? "on" : "off"}${focused ? ", focused" : ""} at ${accent}`;
				const page = backdrop(control);
				const {borderTopColor, borderTopWidth, borderTopStyle} = getComputedStyle(toggle);
				expect(parseFloat(borderTopWidth), name).toBeGreaterThan(0);
				expect(borderTopStyle, name).toBe("solid");
				const edge = contrast(over(borderTopColor, page), page);
				expect(edge, `edge, ${name}`).toBeGreaterThanOrEqual(3);
				const track = backdrop(toggle);
				expect(contrast(backdrop(thumb), track), `thumb, ${name}`).toBeGreaterThanOrEqual(3);
				// Told apart without colour: the box is filled or not, and the thumb moves.
				const fill = contrast(track, page);
				if (on) expect(fill, `fill, ${name}`).toBeGreaterThanOrEqual(3);
				else expect(fill, `fill, ${name}`).toBeCloseTo(1);
				const [box, dot] = [toggle, thumb].map((e) => e.getBoundingClientRect());
				starts.push(dot.left - box.left);
				expect(dot.top - box.top, name).toBeCloseTo(box.bottom - dot.bottom);
				// As far from the end when on as from the start when off.
				if (on) expect(box.right - dot.right, name).toBeCloseTo(starts[0]);
			}
			expect(starts[1] - starts[0]).toBeGreaterThan(10);
			toggle.click();
		}
	});

	it(`the pointer on a permission's switch doesn't fill it on ${theme}`, async () => {
		document.body.className = theme + "-theme";
		document.documentElement.style.setProperty("--accent-color", accents[0]);
		const toggle = permissionList("server").querySelector<HTMLButtonElement>(".permSwitch")!;
		expect(toggle.getAttribute("aria-checked")).toBe("false");
		await userEvent.hover(toggle);
		expect(toggle.matches(":hover")).toBe(true);
		const {backgroundColor} = getComputedStyle(toggle);
		await userEvent.unhover(toggle);
		expect(backgroundColor).toBe("rgba(0, 0, 0, 0)");
	});

	it(`a permission's three buttons stand out at 3:1 on ${theme}, picked or not`, () => {
		document.body.className = theme + "-theme";
		const group = permissionList().querySelector(".permControl")!;
		const buttons = [...group.querySelectorAll<HTMLButtonElement>(".permBtn")];
		expect(buttons).toHaveLength(3);
		for (const accent of accents) {
			document.documentElement.style.setProperty("--accent-color", accent);
			for (const button of buttons) {
				const other = buttons.find((b) => b !== button)!;
				for (const picked of [false, true]) {
					const name = `${button.textContent}${picked ? " picked" : ""} at ${accent}`;
					(picked ? button : other).click();
					button.blur();
					const rest = backdrop(button);
					expect(contrast(shownColor(button), rest), name).toBeGreaterThanOrEqual(3);
					// The picked one is a box that stands out from the page; the others have none.
					const box = contrast(rest, backdrop(group));
					if (picked) expect(box, `box of ${name}`).toBeGreaterThanOrEqual(3);
					else expect(box, `box of ${name}`).toBeCloseTo(1);

					button.focus({focusVisible: true} as FocusOptions);
					const focused = backdrop(button);
					if (!picked) expect(focused, `${name}, focused`).not.toBe(rest);
					expect(contrast(shownColor(button), focused), `${name}, focused`).toBeGreaterThanOrEqual(
						3,
					);
				}
			}
		}
	});
}

/** One of each text field the client makes, by how its edge is drawn: `edge` is the element whose
 * border you see. */
const textFields: [string, string, string][] = [
	["one-line", `<input type="text">`, "input"],
	["password", `<input type="password">`, "input"],
	["search", `<input type="search">`, "input"],
	["date", `<input type="date">`, "input"],
	["several-line", `<textarea></textarea>`, "textarea"],
	["settings card", `<div class="settingsCard"><input type="text"></div>`, "input"],
	[
		"settings card's several-line",
		`<div class="settingsCard"><textarea></textarea></div>`,
		"textarea",
	],
	["settings card's select", `<div class="settingsCard"><select></select></div>`, "select"],
	["select", `<select></select>`, "select"],
	["server picker", `<div class="accountSwitcher"><select></select></div>`, "select"],
	["bot form's select", `<select class="interactionModalInput"></select>`, "select"],
	["no type", `<input>`, "input"],
	["settings search", `<input type="text" class="settingsSearch">`, "input"],
	["bot form", `<input class="interactionModalInput">`, "input"],
	["bot form's several-line", `<textarea class="interactionModalInput"></textarea>`, "textarea"],
	["profile message", `<div class="profile hypoprofile"><input></div>`, "input"],
	["GIF search", `<input class="searchGifBar">`, "input"],
	["emoji name", `<input type="text" class="emojiNameInput">`, "input"],
	["command option", `<div class="commandinput"><input type="text"></div>`, "input"],
	["command number", `<div class="commandinput"><input type="number"></div>`, "input"],
	["searchable select", `<div class="fancySelect"><input type="text"></div>`, ".fancySelect"],
	["emoji search", `<div class="emojiPicker"><input type="text"></div>`, "input"],
	["sticker search", `<div class="stickerPicker"><input type="text"></div>`, "input"],
	["forum search", `<input type="text" class="forumSearch">`, "input"],
	["header search", `<div contenteditable="true" class="searchBox"></div>`, ".searchBox"],
	["message edit", `<div contenteditable="true" class="editMessage"></div>`, ".editMessage"],
	[
		"composer",
		`<div class="outerTypeBox"><div id="typebox" contenteditable="true"></div></div>`,
		".outerTypeBox",
	],
];
const textSurfaces = ["--primary-bg", "--secondary-bg", "--channels-bg", "--card-bg", "--dock-bg"];

for (const [theme, accents] of themeAccents) {
	it(`every text field has an edge at 3:1 on ${theme}, and a thicker one in focus`, () => {
		document.body.className = theme + "-theme";
		const failures: string[] = [];
		for (const accent of accents) {
			document.documentElement.style.setProperty("--accent-color", accent);
			for (const surface of textSurfaces) {
				for (const [name, html, edge] of textFields) {
					const place = document.createElement("div");
					place.style.background = `var(${surface})`;
					place.innerHTML = html;
					document.body.append(place);
					const field = place.querySelector<HTMLElement>(
						"input, textarea, select, [contenteditable]",
					)!;
					const box = place.querySelector<HTMLElement>(edge)!;
					for (const element of [field, box]) element.style.transition = "none";
					const under = backdrop(box.parentElement);
					const read = () => {
						const {borderTopWidth, borderTopStyle, borderTopColor, boxShadow} =
							getComputedStyle(box);
						return {
							drawn: borderTopStyle === "solid" && parseFloat(borderTopWidth) >= 1,
							// A border is painted over its own field's fill, not over what is around it.
							ratio: contrast(over(borderTopColor, backdrop(box)), under),
							thicker: boxShadow.includes("inset"),
						};
					};
					const rest = read();
					const what = `${name} on ${surface} at ${accent}`;
					if (!rest.drawn || rest.ratio < 3) failures.push(`${what}: ${rest.ratio.toFixed(2)}`);
					field.focus();
					const focused = read();
					if (focused.ratio < 3) failures.push(`${what}, focused: ${focused.ratio.toFixed(2)}`);
					// Told apart without colour, and inside the field, where no scrolling box cuts it off.
					if (rest.thicker || !focused.thicker) failures.push(`${what}: no thicker in focus`);
					const inner = getComputedStyle(field);
					// Forced colours take the shadow away and paint a transparent outline: on the element
					// with the edge, where it covers no text.
					const {outlineStyle, outlineWidth, outlineOffset} = getComputedStyle(box);
					const width = parseFloat(outlineWidth);
					if (outlineStyle !== "solid" || width < 2) failures.push(`${what}: no outline in focus`);
					if (parseFloat(outlineOffset) > -width)
						failures.push(`${what}: outline drawn outside the field`);
					if (
						field !== box &&
						(inner.borderTopStyle !== "none" ||
							inner.boxShadow !== "none" ||
							inner.outlineStyle !== "none")
					)
						failures.push(`${what}: a second edge inside the first`);
					place.remove();
				}
			}
		}
		expect(failures).toEqual([]);
	});
}

it("the composer's edge takes its room from the padding: a line sits 10px inside the outside", () => {
	document.body.className = "Dark-theme";
	document.body.innerHTML = `<div class="outerTypeBox"><div id="typebox" contenteditable="true">words</div></div>`;
	const outer = document.querySelector(".outerTypeBox")!.getBoundingClientRect();
	const typebox = document.getElementById("typebox")!;
	const {paddingTop, paddingBottom} = getComputedStyle(typebox);
	const box = typebox.getBoundingClientRect();
	expect(box.top + parseFloat(paddingTop) - outer.top).toBeCloseTo(10);
	expect(outer.bottom - (box.bottom - parseFloat(paddingBottom))).toBeCloseTo(10);
});

it("a button in the composer in focus shows its own ring, not the text's edge", async () => {
	document.body.className = "Dark-theme";
	document.documentElement.style.setProperty("--accent-color", DEFAULT_PRIMARY_COLOR);
	document.body.innerHTML = `<div class="outerTypeBox"><button class="composerIconBtn"></button><div id="typebox" contenteditable="true"></div></div>`;
	const composer = document.querySelector<HTMLElement>(".outerTypeBox")!;
	composer.style.transition = "none";
	const edge = () => getComputedStyle(composer).boxShadow;
	document.getElementById("typebox")!.focus();
	expect(edge()).toContain("inset");
	await userEvent.tab({shift: true});
	const button = document.querySelector("button")!;
	expect(document.activeElement).toBe(button);
	expect(edge()).toBe("none");
	expect(getComputedStyle(button).outlineStyle).toBe("solid");
});

for (const [theme] of themeAccents) {
	it(`the blue buttons keep their colour under the pointer on ${theme}, and a readable label`, async () => {
		document.body.className = theme + "-theme";
		for (const name of ["interactionModalSubmit", "selectSheetApply"]) {
			const button = document.createElement("button");
			button.className = name;
			button.textContent = "Submit";
			button.style.transition = "none";
			document.body.append(button);
			const read = () => {
				const fill = backdrop(button);
				const [r, , b] = channels(fill);
				expect(b, `${name} is blue: ${fill}`).toBeGreaterThan(r + 40);
				expect(contrast(shownColor(button), fill), `${name}'s label`).toBeGreaterThanOrEqual(4.5);
				return fill;
			};
			const rest = read();
			await userEvent.hover(button);
			expect(button.matches(":hover")).toBe(true);
			expect(contrast(read(), rest), `${name} under the pointer`).toBeGreaterThanOrEqual(1.2);
			await userEvent.unhover(button);
			button.focus({focusVisible: true} as FocusOptions);
			expect(button.matches(":focus-visible:not(:hover)")).toBe(true);
			expect(contrast(read(), rest), `${name} in focus`).toBeGreaterThanOrEqual(1.2);
			button.remove();
		}
	});
}

for (const [theme] of themeAccents) {
	it(`a chosen option in a searchable select reads at 4.5:1 on ${theme}`, () => {
		document.body.className = theme + "-theme";
		const select = document.createElement("div");
		select.className = "fancySelect";
		select.innerHTML = `<div class="selected">Chosen</div>`;
		document.body.append(select);
		const chosen = select.querySelector(".selected")!;
		expect(contrast(shownColor(chosen), backdrop(chosen))).toBeGreaterThanOrEqual(4.5);
		select.remove();
	});
}

/** The contrast of an element's `pseudo` text against what the element sits on. */
function pseudoContrast(element: Element, pseudo: string) {
	const {color, opacity} = getComputedStyle(element, pseudo);
	const [r, g, b, a] = channels(color);
	const under = backdrop(element);
	return contrast(over(`rgba(${r}, ${g}, ${b}, ${a * Number(opacity)})`, under), under);
}

for (const [theme, accents] of [
	...themeAccents,
	["no", [DEFAULT_PRIMARY_COLOR, LEGACY_ACCENT]] as const,
]) {
	it(`a button's label reads at 4.5:1 on ${theme}, at rest, under the pointer and in focus`, async () => {
		document.body.className = theme + "-theme";
		const button = document.createElement("button");
		button.textContent = "Submit";
		button.style.transition = "none";
		document.body.append(button);
		const failures: string[] = [];
		const read = (state: string) => {
			const ratio = contrast(shownColor(button), backdrop(button));
			if (ratio < 4.5) failures.push(`${state}: ${ratio.toFixed(2)}`);
			return backdrop(button);
		};
		for (const accent of accents) {
			document.documentElement.style.setProperty("--accent-color", accent);
			const rest = read(`${accent} at rest`);
			await userEvent.hover(button);
			expect(button.matches(":hover")).toBe(true);
			expect(read(`${accent} under the pointer`)).not.toBe(rest);
			await userEvent.unhover(button);
			button.focus({focusVisible: true} as FocusOptions);
			expect(button.matches(":focus-visible:not(:hover)")).toBe(true);
			read(`${accent} in focus`);
			button.blur();
		}
		expect(failures).toEqual([]);
	});

	it(`the hint in an empty field reads at 4.5:1 on ${theme}`, () => {
		document.body.className = theme + "-theme";
		document.body.innerHTML = `<div class="outerTypeBox"><div id="typebox" contenteditable="true"></div></div><div class="outerTypeBox"><div id="typebox" class="locked" contenteditable="false"></div></div><span class="searchBox" style="--hint-text: 'Search'"></span><input type="text" placeholder="Search" /><textarea placeholder="Words"></textarea>`;
		const failures: string[] = [];
		for (const accent of accents) {
			document.documentElement.style.setProperty("--accent-color", accent);
			for (const [selector, pseudo] of [
				["#typebox:not(.locked)", "::before"],
				[".locked", "::before"],
				[".searchBox", "::after"],
				["input", "::placeholder"],
				["textarea", "::placeholder"],
			]) {
				const ratio = pseudoContrast(document.querySelector(selector)!, pseudo);
				if (ratio < 4.5) failures.push(`${selector} at ${accent}: ${ratio.toFixed(2)}`);
			}
		}
		expect(failures).toEqual([]);
	});
}

it("nothing in a dialog cuts off the focus ring of a button or a checkbox", async () => {
	document.body.className = "Dark-theme";
	document.documentElement.style.setProperty("--accent-color", DEFAULT_PRIMARY_COLOR);
	const dialog = new Dialog("Discard your report?");
	dialog.options.addButtonInput("", "Alone", () => {});
	dialog.options.addCheckboxInput("Checked", () => {});
	dialog.options.addFileInput("File", () => {}, {clear: true});
	const area = document.createElement("button");
	area.textContent = "Show all";
	dialog.options.addHTMLArea(area);
	const row = dialog.options.addOptions("", {ltr: true});
	row.addButtonInput("", "Keep writing", () => {});
	row.addButtonInput("", "Discard", () => {});
	dialog.show();
	const page = dialog.background.deref()!;
	const cut: string[] = [];
	const controls = page.querySelectorAll<HTMLElement>("button, input");
	expect(controls).toHaveLength(7);
	for (const control of controls) {
		await userEvent.tab();
		expect(document.activeElement).toBe(control);
		const {outlineStyle, outlineWidth, outlineOffset} = getComputedStyle(control);
		expect(outlineStyle, control.outerHTML).toBe("solid");
		const reach = parseFloat(outlineWidth) + parseFloat(outlineOffset);
		expect(reach).toBeGreaterThan(0);
		const ring = control.getBoundingClientRect();
		for (let box = control.parentElement!; box !== page; box = box.parentElement!) {
			if (getComputedStyle(box).overflow === "visible") continue;
			const {top, bottom, left, right} = box.getBoundingClientRect();
			if (
				ring.top - reach < top ||
				ring.bottom + reach > bottom ||
				ring.left - reach < left ||
				ring.right + reach > right
			)
				cut.push(`${control.textContent || "checkbox"} by .${box.className}`);
		}
	}
	page.remove();
	expect(cut).toEqual([]);
});

for (const {theme, accent} of cases) {
	it(`the line in place of a closed message box is readable on ${label(theme, accent)}`, () => {
		document.documentElement.style.setProperty("--accent-color", accent);
		document.body.className = theme + "-theme";
		const reason = document.createElement("p");
		reason.id = "composerClosedReason";
		reason.textContent = "The reason";
		document.body.append(reason);
		const {color, backgroundColor} = getComputedStyle(reason);
		expect(backgroundColor, "the rule applies").not.toBe("rgba(0, 0, 0, 0)");
		const fill = over(backgroundColor, themeColor("--primary-bg"));

		expect(contrast(over(color, fill), fill)).toBeGreaterThanOrEqual(4.5);
	});
}

for (const [theme, accents] of themeAccents) {
	it(`the warning under a server that isn't listed reads at 4.5:1 in a dialog on ${theme}`, () => {
		document.body.className = theme + "-theme";
		const dialog = new Dialog("");
		const line = document.createElement("div");
		line.className = "instanceServer";
		line.innerHTML = `<span>Server: other.example</span><p class="instanceUnlisted">other.example isn't a listed server.</p>`;
		dialog.options.addHTMLArea(line);
		dialog.show();
		const page = dialog.background.deref()!;
		const failures: string[] = [];
		for (const accent of accents) {
			document.documentElement.style.setProperty("--accent-color", accent);
			for (const part of ["span", ".instanceUnlisted"]) {
				const elm = page.querySelector(part)!;
				const ratio = contrast(shownColor(elm), backdrop(elm));
				if (ratio < 4.5) failures.push(`${part} at ${accent}: ${ratio.toFixed(2)}`);
			}
		}
		page.remove();
		expect(failures).toEqual([]);
	});
}

for (const [theme, accents] of themeAccents) {
	it(`a held media row's words and its Load button read at 4.5:1 on ${theme}, with 24px to tap`, async () => {
		const {loadPrompt} = await import("./utils/mediaGate");
		document.body.className = theme + "-theme";
		const row = loadPrompt("https://media.example/a.png", () => {});
		document.body.append(row);
		const failures: string[] = [];
		for (const accent of accents) {
			document.documentElement.style.setProperty("--accent-color", accent);
			for (const part of ["span", "button"]) {
				const elm = row.querySelector(part)!;
				const ratio = contrast(shownColor(elm), backdrop(elm));
				if (ratio < 4.5) failures.push(`${part} at ${accent}: ${ratio.toFixed(2)}`);
			}
		}
		const {width, height} = row.querySelector("button")!.getBoundingClientRect();
		row.remove();
		expect(failures).toEqual([]);
		expect(Math.min(width, height)).toBeGreaterThanOrEqual(24);
	});
}

for (const theme of ["BetMidrash", "BetMidrash-Light", "BetMidrash-AMOLED"]) {
	it(`the sign-in submit button keeps 4.5:1 label contrast at rest and hover on ${theme}`, async () => {
		document.body.className = theme + "-theme";
		const wrap = document.createElement("div");
		wrap.className = "dialogModal";
		const brand = document.createElement("div");
		brand.className = "authBrand";
		const form = document.createElement("form");
		form.className = "FormSettings";
		const btn = document.createElement("button");
		btn.type = "button";
		btn.textContent = "Login";
		btn.style.transition = "none";
		form.append(btn);
		wrap.append(brand, form);
		document.body.append(wrap);
		try {
			const restBg = backdrop(btn);
			expect(contrast(shownColor(btn), restBg), `${theme} rest`).toBeGreaterThanOrEqual(4.5);
			await userEvent.hover(btn);
			expect(btn.matches(":hover")).toBe(true);
			const hoverBg = backdrop(btn);
			expect(contrast(shownColor(btn), hoverBg), `${theme} hover`).toBeGreaterThanOrEqual(4.5);
			expect(hoverBg).not.toBe(restBg);
			await userEvent.unhover(btn);
		} finally {
			wrap.remove();
		}
	});
}

for (const theme of ["BetMidrash", "BetMidrash-Light", "BetMidrash-AMOLED"]) {
	it(`the offline status dot is a 3:1 hollow ring distinct from online on ${theme}`, () => {
		document.body.className = theme + "-theme";
		const wrap = document.createElement("div");
		wrap.innerHTML =
			`<div class="listHost" style="background: var(--channels-bg)">` +
			`<div class="memberList offline"><div class="flexttb"><div class="flexltr liststyle memberListStyle"><div class="pfpWrapper"><div class="pfpDiv"></div><div class="statusDiv offlinestatus" style="transition: none"></div></div><span class="ellipsis">Name</span></div></div></div>` +
			`<div class="memberList online"><div class="flexttb"><div class="flexltr liststyle memberListStyle"><div class="pfpWrapper"><div class="pfpDiv"></div><div class="statusDiv onlinestatus" style="transition: none"></div></div><span class="ellipsis">Name</span></div></div></div>` +
			`</div>` +
			`<div class="profile" style="background: var(--secondary-bg)"><div class="statusDiv offlinestatus" style="transition: none"></div></div>`;
		document.body.append(wrap);
		try {
			const offlineWrapper = wrap.querySelector<HTMLElement>(".memberList.offline .pfpWrapper")!;
			const offlineDot = offlineWrapper.querySelector<HTMLElement>(".statusDiv.offlinestatus")!;
			const onlineDot = wrap.querySelector<HTMLElement>(
				".memberList.online .statusDiv.onlinestatus",
			)!;
			const profileDot = wrap.querySelector<HTMLElement>(".profile .statusDiv.offlinestatus")!;

			const offlineStyle = getComputedStyle(offlineDot);
			const onlineStyle = getComputedStyle(onlineDot);
			const profileStyle = getComputedStyle(profileDot);
			const pageBg = themeColor("--primary-bg");
			const green = themeColor("--green");

			// Distinct shape: hollow center + inset ring vs solid fill with no ring.
			expect(offlineStyle.backgroundColor, `${theme} offline center`).toBe(pageBg);
			expect(offlineStyle.boxShadow, `${theme} offline ring`).toContain("inset");
			expect(onlineStyle.backgroundColor, `${theme} online fill`).toBe(green);
			expect(onlineStyle.boxShadow, `${theme} online no ring`).toBe("none");

			const ringColor = (shadow: string, what: string) => {
				expect(shadow, what).toContain("inset");
				const spread = shadow.match(/(?:-?\d+(?:\.\d+)?(?:px)?\s+){3}(-?\d+(?:\.\d+)?)px/);
				expect(spread, `${what} spread`).toBeTruthy();
				expect(Number(spread![1]), `${what} spread width > 0`).toBeGreaterThan(0);
				const match = shadow.match(/(?:rgba?|color)\([^)]+\)/);
				expect(match, `${what} color`).toBeTruthy();
				return match![0];
			};

			// Dimmed member-list row (opacity: 0.5 on .pfpWrapper) over --channels-bg.
			const listRing = ringColor(offlineStyle.boxShadow, `${theme} member-list ring`);
			const effectiveAlpha =
				channels(listRing)[3] *
				Number(getComputedStyle(offlineWrapper).opacity) *
				Number(offlineStyle.opacity);
			const [lr, lg, lb] = channels(listRing);
			const channelsBg = themeColor("--channels-bg");
			const shownListRing = over(`rgba(${lr}, ${lg}, ${lb}, ${effectiveAlpha})`, channelsBg);
			expect(
				contrast(shownListRing, channelsBg),
				`${theme} member-list offline ring (${shownListRing} on ${channelsBg})`,
			).toBeGreaterThanOrEqual(3);

			// Profile card over --secondary-bg.
			const profileRing = ringColor(profileStyle.boxShadow, `${theme} profile ring`);
			const secondaryBg = themeColor("--secondary-bg");
			expect(
				contrast(over(profileRing, secondaryBg), secondaryBg),
				`${theme} profile offline ring (${profileRing} on ${secondaryBg})`,
			).toBeGreaterThanOrEqual(3);

			// PR #553 r2 L3: also check the ring directly against the dot's actual border and --primary-bg center.
			const dotBorder = profileStyle.borderTopColor;
			expect(
				contrast(over(profileRing, dotBorder), dotBorder),
				`${theme} offline ring vs dot border (${dotBorder})`,
			).toBeGreaterThanOrEqual(3);
			expect(
				contrast(over(profileRing, pageBg), pageBg),
				`${theme} offline ring vs --primary-bg center`,
			).toBeGreaterThanOrEqual(3);
		} finally {
			wrap.remove();
		}
	});
}

function canvasRgb(cssColor: string): string {
	expect(cssColor, `valid CSS color syntax: ${cssColor}`).toMatch(/^(?:rgba?\(|color\()/);
	colorPaint.clearRect(0, 0, 1, 1);
	colorPaint.fillStyle = "#010203";
	colorPaint.fillStyle = cssColor;
	expect(colorPaint.fillStyle, `canvas accepts ${cssColor}`).not.toBe("#010203");
	colorPaint.fillRect(0, 0, 1, 1);
	const [r, g, b] = colorPaint.getImageData(0, 0, 1, 1).data;
	return `rgb(${r}, ${g}, ${b})`;
}

function firstBgImageStopRgb(el: HTMLElement, what: string): string {
	const bgImage = getComputedStyle(el).backgroundImage;
	expect(bgImage, `${what} has gradient background-image`).toContain("gradient(");
	const match = bgImage.match(/(?:rgba?|color)\([^)]+\)/);
	expect(match, `${what} background-image stop color (${bgImage})`).not.toBeNull();
	return canvasRgb(match![0]);
}

function roleFixture(colorHex: number, disableColors = true) {
	const roleId = "9900000000000000001";
	const guild = Object.assign(Object.create(Guild.prototype), {
		id: "9900000000000000000",
		owner: {
			perminfo: {user: {disableColors, gradientColors: false}},
		},
	}) as InstanceType<typeof Guild>;
	const role = Object.assign(Object.create(Role.prototype), {
		id: roleId,
		name: "TestRole",
		position: 1,
		color: colorHex,
		hoist: false,
		owner: guild,
		permissions: {allow: 0n},
	}) as InstanceType<typeof Role>;
	role.roleLoad();
	const member = Object.assign(Object.create(Member.prototype), {
		id: "9900000000000000010",
		owner: guild,
		roleIds: new Set([roleId]),
		user: {id: "9900000000000000010"},
	}) as import("./member").Member;
	Object.defineProperty(member, "roles", {value: [role], configurable: true});
	return {
		roleId,
		guild,
		member,
		cleanup: () => {
			document.documentElement.style.removeProperty(`--role-${roleId}`);
			document.documentElement.style.removeProperty(`--role-${roleId}-c1`);
			document.documentElement.style.removeProperty(`--role-${roleId}-c2`);
			document.documentElement.style.removeProperty(`--role-${roleId}-c3`);
			document.documentElement.style.removeProperty(`--role-${roleId}-end`);
		},
	};
}

function assertHuePreserved(renderedRgb: string, kind: "blue" | "yellow" | "grey", what: string) {
	const [r, g, b] = channels(renderedRgb);
	if (kind === "blue") {
		expect(b, `${what} blue dominant (${renderedRgb})`).toBeGreaterThan(g);
		expect(b, `${what} blue dominant (${renderedRgb})`).toBeGreaterThan(r);
	} else if (kind === "yellow") {
		expect(r, `${what} yellow warm (${renderedRgb})`).toBeGreaterThan(b);
		expect(g, `${what} yellow warm (${renderedRgb})`).toBeGreaterThan(b);
	} else {
		const spread = Math.max(r, g, b) - Math.min(r, g, b);
		expect(spread, `${what} grey stays achromatic (${renderedRgb})`).toBeLessThanOrEqual(2);
	}
}

const ROLE_CONTRAST_SAMPLES = [
	{name: "dark blue", hex: 0x1a3580, kind: "blue"},
	{name: "yellow", hex: 0xf5d000, kind: "yellow"},
	{name: "mid-grey", hex: 0x808080, kind: "grey"},
] as const;

for (const theme of ["BetMidrash", "BetMidrash-AMOLED", "BetMidrash-Light"]) {
	for (const sample of ROLE_CONTRAST_SAMPLES) {
		it(`${theme} clamps ${sample.name} role colour text to >= 4.5:1 on every row and mention pill`, async () => {
			document.body.className = `${theme}-theme`;
			const {member, cleanup} = roleFixture(sample.hex);
			const wrap = document.createElement("div");
			wrap.innerHTML =
				`<div class="messagediv plainRow" style="transition: none">` +
				`<span class="username">Author</span>` +
				`<span class="mentionMD">@Author</span>` +
				`</div>` +
				`<div class="messagediv mentioned" style="transition: none">` +
				`<span class="username">Author</span>` +
				`<span class="mentionMD">@Author</span>` +
				`</div>` +
				`<div class="messagediv replying" style="transition: none">` +
				`<span class="username">Author</span>` +
				`</div>` +
				`<div class="memberList" style="background: var(--channels-bg)">` +
				`<div class="flexltr liststyle memberListStyle" style="transition: none">` +
				`<span class="ellipsis" style="transition: none">Author</span>` +
				`</div>` +
				`</div>`;
			document.body.append(wrap);
			try {
				const plainRow = wrap.querySelector<HTMLElement>(".plainRow")!;
				const plainName = plainRow.querySelector<HTMLElement>(".username")!;
				const plainMention = plainRow.querySelector<HTMLElement>(".mentionMD")!;
				const mentionedRow = wrap.querySelector<HTMLElement>(".mentioned")!;
				const mentionedName = mentionedRow.querySelector<HTMLElement>(".username")!;
				const mentionedMention = mentionedRow.querySelector<HTMLElement>(".mentionMD")!;
				const replyingRow = wrap.querySelector<HTMLElement>(".replying")!;
				const replyingName = replyingRow.querySelector<HTMLElement>(".username")!;
				const memberItem = wrap.querySelector<HTMLElement>(".liststyle")!;
				const memberName = memberItem.querySelector<HTMLElement>("span")!;
				for (const el of [
					plainName,
					plainMention,
					mentionedName,
					mentionedMention,
					replyingName,
					memberName,
				]) {
					member.bind(el);
				}

				const pageBg = themeColor("--primary-bg");
				const pageHover = themeColor("--primary-hover");
				const channelsBg = themeColor("--channels-bg");
				const memberHoverBg = themeColor("--secondary-hover");
				const check = (el: HTMLElement, bg: string, what: string) => {
					const fg = firstBgImageStopRgb(el, what);
					expect(
						contrast(fg, bg),
						`${theme} ${sample.name} ${what} (${fg} on ${bg})`,
					).toBeGreaterThanOrEqual(4.5);
					assertHuePreserved(fg, sample.kind, `${theme} ${sample.name} ${what}`);
				};

				// Plain row (--primary-bg and --primary-hover).
				check(plainName, pageBg, "plain row rest");
				check(plainName, pageHover, "plain row hover");

				// Member list (--channels-bg and hovered .liststyle --secondary-hover).
				check(memberName, channelsBg, "member list rest");
				await userEvent.hover(memberItem);
				check(memberName, memberHoverBg, "member list hover");
				await userEvent.unhover(memberItem);

				// Highlighted rows (.mentioned resting/hovered over --primary-hover, and .replying).
				const mentionedRestBg = over(getComputedStyle(mentionedRow).backgroundColor, pageBg);
				const mentionedHoverBg = over(getComputedStyle(mentionedRow).backgroundColor, pageHover);
				check(mentionedName, mentionedRestBg, "mentioned row rest");
				check(mentionedName, mentionedHoverBg, "mentioned row hover");
				const replyingRestBg = over(getComputedStyle(replyingRow).backgroundColor, pageBg);
				const replyingHoverBg = hoveredRowBackground(replyingRow);
				check(replyingName, replyingRestBg, "replying row rest");
				check(replyingName, replyingHoverBg, "replying row hover");

				// Mention pill resting and hovered on both plain and highlighted rows.
				const plainMentionRestBg = over(
					getComputedStyle(plainMention, "::before").backgroundColor,
					pageBg,
				);
				check(plainMention, plainMentionRestBg, "plain mention rest");
				await userEvent.hover(plainMention);
				const plainMentionHoverBg = over(
					getComputedStyle(plainMention, "::before").backgroundColor,
					pageHover,
				);
				check(plainMention, plainMentionHoverBg, "plain mention hover");
				await userEvent.unhover(plainMention);

				const mentionedMentionRestBg = over(
					getComputedStyle(mentionedMention, "::before").backgroundColor,
					mentionedRestBg,
				);
				check(mentionedMention, mentionedMentionRestBg, "mentioned mention rest");
				await userEvent.hover(mentionedMention);
				const mentionedMentionHoverBg = over(
					getComputedStyle(mentionedMention, "::before").backgroundColor,
					mentionedHoverBg,
				);
				check(mentionedMention, mentionedMentionHoverBg, "mentioned mention hover");
				await userEvent.unhover(mentionedMention);
			} finally {
				wrap.remove();
				cleanup();
			}
		});
	}
}

for (const theme of ["Onyx", "Dark", "Dark-Accent", "Fuzzy", "Light", "WHITE"]) {
	it(`Classic theme ${theme} keeps role colours completely unclamped`, () => {
		document.body.className = `${theme}-theme`;
		const {member, cleanup} = roleFixture(0x1a3580);
		const rawRgb = [0x1a, 0x35, 0x80];
		const wrap = document.createElement("div");
		wrap.innerHTML =
			`<div class="messagediv">` +
			`<span class="username">Author</span>` +
			`<span class="mentionMD">@Author</span>` +
			`</div>`;
		document.body.append(wrap);
		try {
			const name = wrap.querySelector<HTMLElement>(".username")!;
			const mention = wrap.querySelector<HTMLElement>(".mentionMD")!;
			member.bind(name);
			member.bind(mention);
			for (const [el, what] of [
				[name, "username"],
				[mention, "mentionMD"],
			] as const) {
				const rendered = channels(firstBgImageStopRgb(el, `${theme} ${what}`));
				for (let i = 0; i < 3; i++) {
					expect(
						Math.abs(rendered[i] - rawRgb[i]),
						`${theme} ${what} channel ${i} stays raw`,
					).toBeLessThanOrEqual(1);
				}
			}
		} finally {
			wrap.remove();
			cleanup();
		}
	});
}

for (const theme of ["BetMidrash", "BetMidrash-Light"]) {
	it(`Disable role colors removes role clamp and restores theme text on ${theme}`, () => {
		document.body.className = `${theme}-theme`;
		// Pick a colour that is actually clamped on each theme (dark blue on dark, yellow on light).
		const sampleHex = theme === "BetMidrash-Light" ? 0xf5d000 : 0x1a3580;
		const {guild, member, cleanup} = roleFixture(sampleHex, true);
		const wrap = document.createElement("div");
		wrap.innerHTML =
			`<div class="messagediv">` +
			`<span class="username">Author</span>` +
			`<span class="mentionMD">@Author</span>` +
			`</div>` +
			`<div class="memberList offline">` +
			`<div class="flexltr liststyle memberListStyle">` +
			`<span class="ellipsis">Offline</span>` +
			`</div>` +
			`</div>`;
		document.body.append(wrap);
		try {
			const name = wrap.querySelector<HTMLElement>(".username")!;
			const mention = wrap.querySelector<HTMLElement>(".mentionMD")!;
			const offline = wrap.querySelector<HTMLElement>(".memberList.offline .ellipsis")!;
			member.bind(name);
			member.bind(mention);
			expect(name.style.getPropertyValue("--userbg")).not.toBe("");
			expect(name.style.getPropertyValue("--userbg-c1")).not.toBe("");

			const raw = [(sampleHex >> 16) & 0xff, (sampleHex >> 8) & 0xff, sampleHex & 0xff];
			const clamped = channels(firstBgImageStopRgb(name, `${theme} enabled username`));
			expect(
				Math.max(...raw.map((v, i) => Math.abs(clamped[i] - v))),
				`${theme} role colour is actually clamped when enabled`,
			).toBeGreaterThan(2);

			// Despite the inverted flag name, false means "Disable role colors" is ON.
			guild.owner.perminfo.user.disableColors = false;
			member.bind(name);
			member.bind(mention);
			for (const prop of [
				"--userbg",
				"--userbg-c1",
				"--userbg-c2",
				"--userbg-c3",
				"--userbg-end",
			]) {
				expect(name.style.getPropertyValue(prop), `${theme} username clears ${prop}`).toBe("");
				expect(mention.style.getPropertyValue(prop), `${theme} mention clears ${prop}`).toBe("");
			}
			const primaryText = canvasRgb(themeColor("--primary-text"));
			const primaryTextSoft = canvasRgb(themeColor("--primary-text-soft"));
			expect(firstBgImageStopRgb(name, `${theme} disabled username`)).toBe(primaryText);
			expect(firstBgImageStopRgb(mention, `${theme} disabled mention`)).toBe(primaryText);
			expect(firstBgImageStopRgb(offline, `${theme} offline uncoloured`)).toBe(primaryTextSoft);
		} finally {
			wrap.remove();
			cleanup();
		}
	});
}

it("BetMidrash-Light clamps role colours to >= 4.5:1 even under worst-case red custom accents and inside replying mentions", async () => {
	document.body.className = "BetMidrash-Light-theme";
	for (const accent of ["#ff0000", "#ed0000"]) {
		document.documentElement.style.setProperty("--accent-color", accent);
		document.documentElement.style.setProperty("--accent-secondary", accent);
		const {member, cleanup} = roleFixture(0xf5d000);
		const wrap = document.createElement("div");
		wrap.innerHTML =
			`<div class="messagediv plainRow" style="transition: none">` +
			`<span class="mentionMD">@Author</span>` +
			`</div>` +
			`<div class="messagediv replying" style="transition: none">` +
			`<span class="username">Author</span>` +
			`<span class="mentionMD">@Author</span>` +
			`</div>`;
		document.body.append(wrap);
		try {
			const plainMention = wrap.querySelector<HTMLElement>(".plainRow .mentionMD")!;
			const replyingRow = wrap.querySelector<HTMLElement>(".replying")!;
			const replyingName = replyingRow.querySelector<HTMLElement>(".username")!;
			const replyingMention = replyingRow.querySelector<HTMLElement>(".mentionMD")!;
			for (const el of [plainMention, replyingName, replyingMention]) member.bind(el);

			const pageHover = themeColor("--primary-hover");
			const replyingHoverBg = hoveredRowBackground(replyingRow);

			// Plain hovered mention.
			await userEvent.hover(plainMention);
			const plainMentionHoverBg = over(
				getComputedStyle(plainMention, "::before").backgroundColor,
				pageHover,
			);
			const plainMentionFg = firstBgImageStopRgb(plainMention, `${accent} plain mention hover`);
			expect(
				contrast(plainMentionFg, plainMentionHoverBg),
				`BetMidrash-Light ${accent} plain mention hover (${plainMentionFg} on ${plainMentionHoverBg})`,
			).toBeGreaterThanOrEqual(4.5);
			await userEvent.unhover(plainMention);

			// Replying hovered author.
			const replyingNameFg = firstBgImageStopRgb(replyingName, `${accent} replying hover username`);
			expect(
				contrast(replyingNameFg, replyingHoverBg),
				`BetMidrash-Light ${accent} replying hover username (${replyingNameFg} on ${replyingHoverBg})`,
			).toBeGreaterThanOrEqual(4.5);

			// Replying mention resting and hovered over replying hover row.
			const replyingMentionRestBg = over(
				getComputedStyle(replyingMention, "::before").backgroundColor,
				replyingHoverBg,
			);
			const replyingMentionRestFg = firstBgImageStopRgb(
				replyingMention,
				`${accent} replying mention rest`,
			);
			expect(
				contrast(replyingMentionRestFg, replyingMentionRestBg),
				`BetMidrash-Light ${accent} replying mention rest (${replyingMentionRestFg} on ${replyingMentionRestBg})`,
			).toBeGreaterThanOrEqual(4.5);

			await userEvent.hover(replyingMention);
			const replyingMentionHoverBg = over(
				getComputedStyle(replyingMention, "::before").backgroundColor,
				replyingHoverBg,
			);
			const replyingMentionHoverFg = firstBgImageStopRgb(
				replyingMention,
				`${accent} replying mention hover`,
			);
			expect(
				contrast(replyingMentionHoverFg, replyingMentionHoverBg),
				`BetMidrash-Light ${accent} replying mention hover (${replyingMentionHoverFg} on ${replyingMentionHoverBg})`,
			).toBeGreaterThanOrEqual(4.5);
			await userEvent.unhover(replyingMention);
		} finally {
			wrap.remove();
			cleanup();
			document.documentElement.style.removeProperty("--accent-color");
			document.documentElement.style.removeProperty("--accent-secondary");
		}
	}
});

it("BetMidrash repeats 2-stop gradient roles on a symmetric 60px cycle and 3-stop on 90px", () => {
	document.body.className = "BetMidrash-theme";
	const roleId = "9900000000000000002";
	const guild = Object.assign(Object.create(Guild.prototype), {
		id: "9900000000000000000",
		owner: {perminfo: {user: {disableColors: true, gradientColors: false}}},
	}) as InstanceType<typeof Guild>;
	const twoStop = Object.assign(Object.create(Role.prototype), {
		id: roleId,
		name: "TwoStop",
		position: 1,
		color: 0x1a3580,
		colors: {primary_color: 0x1a3580, secondary_color: 0xf5d000},
		hoist: false,
		owner: guild,
		permissions: {allow: 0n},
	}) as InstanceType<typeof Role>;
	const member = Object.assign(Object.create(Member.prototype), {
		id: "9900000000000000010",
		owner: guild,
		roleIds: new Set([roleId]),
		user: {id: "9900000000000000010"},
	}) as import("./member").Member;
	Object.defineProperty(member, "roles", {value: [twoStop], configurable: true});
	const name = document.createElement("span");
	name.className = "username";
	document.body.append(name);
	try {
		twoStop.roleLoad();
		member.bind(name);
		expect(document.documentElement.style.getPropertyValue(`--role-${roleId}-end`)).toBe("60px");
		expect(getComputedStyle(name).backgroundImage).toContain("60px");

		twoStop.colors = {primary_color: 0x1a3580, secondary_color: 0xf5d000, tertiary_color: 0x808080};
		twoStop.roleLoad();
		expect(document.documentElement.style.getPropertyValue(`--role-${roleId}-end`)).toBe("90px");
		expect(getComputedStyle(name).backgroundImage).toContain("90px");
	} finally {
		name.remove();
		for (const suffix of ["", "-c1", "-c2", "-c3", "-end"]) {
			document.documentElement.style.removeProperty(`--role-${roleId}${suffix}`);
		}
	}
});
