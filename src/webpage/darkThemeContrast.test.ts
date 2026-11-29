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

// The reply spine is the line from a reply's avatar up to the replied-to line:
// meaningful structure, so WCAG 1.4.11 wants 3:1 against whatever the message
// row is painted with: the page, the hover row, a mention, a reply to you.
for (const theme of ["Dark", "WHITE", "Light", "Onyx", "Fuzzy", "Dark-Accent"]) {
	it(`the reply spine stands out at 3:1 on every message backdrop on ${theme}`, () => {
		// Dark-Accent derives its surfaces from the accent: use the default one.
		document.documentElement.style.setProperty("--accent-color", "#5865F2");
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
