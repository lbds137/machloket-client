import {afterEach, expect, it} from "vitest";

await import("./localuser");
const {MarkDown} = await import("./markdown");

// @ts-expect-error Vite's ?inline import returns the stylesheet text.
const {default: style} = await import("./public/style.css?inline");
// @ts-expect-error Vite's ?inline import returns the stylesheet text.
const {default: themes} = await import("./themes.css?inline");
document.head.insertAdjacentHTML("beforeend", `<style>${style}</style><style>${themes}</style>`);

afterEach(() => {
	document.body.className = "";
	document.body.replaceChildren();
	document.documentElement.style.removeProperty("--accent-color");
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

/** `[r, g, b, a]` (channels 0–255, alpha 0–1) of a computed colour: `rgb(…)`, `rgba(…)` or `color(srgb …)`. */
function channels(color: string) {
	const nums = color.match(/-?\d+(\.\d+)?(e-?\d+)?/g)!.map(Number);
	const srgb = color.startsWith("color(");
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

for (const theme of ["Onyx", "Fuzzy"]) {
	it(`a hidden spoiler shows as a bar you can see on ${theme}`, () => {
		const spoiler = render("before ||secret|| after", theme).querySelector(".spoiler")!;
		const bar = getComputedStyle(spoiler).backgroundColor;
		const page = themeColor("--primary-bg");

		// Discord's hidden spoiler is a solid grey bar, clearly lighter than the page.
		expect(luminance(bar) - luminance(page)).toBeGreaterThan(0.04);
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

/** Every built-in theme at the default accent, plus Dark-Accent at bright accents that must
 *  hold the same floors (its default accent stays in the list for the look pin). */
const cases: {theme: string; accent: string}[] = [
	...["Dark", "WHITE", "Light", "Onyx", "Fuzzy"].map((theme) => ({theme, accent: "#5865F2"})),
	...["#5865F2", "#ffff00", "#00ff00", "#00ffff", "#ffffff"].map((accent) => ({
		theme: "Dark-Accent",
		accent,
	})),
];

// The reply spine is the line from a reply's avatar up to the replied-to line:
// meaningful structure, so WCAG 1.4.11 wants 3:1 against whatever the message
// row is painted with: the page, the hover row, a mention, a reply to you.
for (const {theme, accent} of cases) {
	const at = `${theme}${accent === "#5865F2" ? "" : ` at ${accent}`}`;
	it(`the reply spine stands out at 3:1 on every message backdrop on ${at}`, () => {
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
		const hover = themeColor("--primary-hover");
		const backdrops: Record<string, string> = {page, hover};
		// A mention's overlay outranks the hover rule (same specificity, later), so a hovered
		// mention still shows the page through it; `.replying:hover` mixes into the hover colour.
		backdrops.mentioned = over(getComputedStyle(row("mentioned").div).backgroundColor, page);
		const replying = getComputedStyle(row("replying").div).backgroundColor;
		backdrops.replying = over(replying, page);
		backdrops["replying + hover"] = over(replying, hover);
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
	const at = `${theme}${accent === "#5865F2" ? "" : ` at ${accent}`}`;
	it(`the thread connectors stand out at 3:1 on the channel sidebar on ${at}`, () => {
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
	const at = `${theme}${accent === "#5865F2" ? "" : ` at ${accent}`}`;
	it(`the forward block's border stands out at 3:1 on its card on ${at}`, () => {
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

// TASK-193: a bright accent used to wash Dark-Accent's accent-derived surfaces light while
// the text stayed light. The surfaces now derive from a channel-capped copy of the accent, so
// a bright accent never paints a surface lighter than the default accent does: each ratio
// below is pinned against BOTH the 4.5 floor and the default accent's own ratio, the second
// being the real invariant (the default's composited soft text is itself 4.383 < 4.5 —
// TASK-197 owns that; #ffffff clamps to the default, so "every accent ≥ default" is what
// the clamp can actually promise).
it("Dark-Accent text keeps its floor under a bright accent, never below the default's", () => {
	const defaultRatios = (() => {
		document.documentElement.style.setProperty("--accent-color", "#5865F2");
		document.body.className = "Dark-Accent-theme";
		const page = themeColor("--primary-bg");
		const secondary = themeColor("--secondary-bg");
		return {
			soft: contrast(over(themeColor("--primary-text-soft"), page), page),
			primary: contrast(themeColor("--primary-text"), page),
			secondaryText: contrast(themeColor("--secondary-text"), secondary),
		};
	})();
	for (const accent of ["#ffff00", "#00ffff", "#00ff00", "#ffffff"]) {
		document.documentElement.style.setProperty("--accent-color", accent);
		document.body.className = "Dark-Accent-theme";
		const page = themeColor("--primary-bg");
		const soft = over(themeColor("--primary-text-soft"), page);
		expect(contrast(soft, page), `soft text at ${accent}`).toBeGreaterThanOrEqual(
			defaultRatios.soft,
		);
		expect(
			contrast(themeColor("--primary-text"), page),
			`primary text at ${accent}`,
		).toBeGreaterThanOrEqual(defaultRatios.primary);
		const secondary = themeColor("--secondary-bg");
		expect(
			contrast(themeColor("--secondary-text"), secondary),
			`secondary text at ${accent}`,
		).toBeGreaterThanOrEqual(defaultRatios.secondaryText);
	}
	// The accents the picker paints brightest still clear AA outright.
	for (const accent of ["#ffff00", "#00ffff"]) {
		document.documentElement.style.setProperty("--accent-color", accent);
		document.body.className = "Dark-Accent-theme";
		const page = themeColor("--primary-bg");
		expect(
			contrast(over(themeColor("--primary-text-soft"), page), page),
			`soft text AA at ${accent}`,
		).toBeGreaterThanOrEqual(4.5);
	}
});

// TASK-193 look pin: the clamp's ceiling is the default accent's own channel values, so
// The default accent passes through the clamp unclamped; these are its pre-clamp
// values, pinned: color-mix(in srgb, #3f3f3f 65%, <the default accent>) above.
it("the default accent's Dark-Accent page colour is unchanged by the clamp", () => {
	document.documentElement.style.setProperty("--accent-color", "#5865F2");
	document.body.className = "Dark-Accent-theme";
	// The page plus the two next-most-used surfaces (reviewer's 74-variable sweep matched
	// origin/main on every variable; these three pin the property where it shows). Captured
	// from the pre-clamp behavior at the default accent, where clamped == raw bit-exact:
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
