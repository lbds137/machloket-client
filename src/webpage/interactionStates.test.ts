import {afterEach, describe, expect, it} from "vitest";

await import("./localuser");

// @ts-expect-error Vite's ?inline import returns the stylesheet text.
const {default: style} = await import("./public/style.css?inline");
// @ts-expect-error Vite's ?inline import returns the stylesheet text.
const {default: themes} = await import("./themes.css?inline");
// @ts-expect-error Vite's ?raw import returns the HTML text.
const {default: appHtml} = await import("./app.html?raw");

// Match app.html load order: style.css first, themes.css second.
document.head.insertAdjacentHTML("beforeend", `<style>${style}</style><style>${themes}</style>`);

const DARK_ACCENT_TEST_ACCENTS = [
	"#5865F2",
	"#000000",
	"#ffffff",
	"#ffff00",
	"#00ffff",
	"#ff00ff",
	"#00ff00",
	"#f5a9b8",
	"#5800f2",
	"#0058f2",
];

// Full CSS Color 4 named-colour set (excluding `transparent` and `currentcolor`).
const CSS_NAMED_COLORS = new Set([
	"aliceblue",
	"antiquewhite",
	"aqua",
	"aquamarine",
	"azure",
	"beige",
	"bisque",
	"black",
	"blanchedalmond",
	"blue",
	"blueviolet",
	"brown",
	"burlywood",
	"cadetblue",
	"chartreuse",
	"chocolate",
	"coral",
	"cornflowerblue",
	"cornsilk",
	"crimson",
	"cyan",
	"darkblue",
	"darkcyan",
	"darkgoldenrod",
	"darkgray",
	"darkgreen",
	"darkgrey",
	"darkkhaki",
	"darkmagenta",
	"darkolivegreen",
	"darkorange",
	"darkorchid",
	"darkred",
	"darksalmon",
	"darkseagreen",
	"darkslateblue",
	"darkslategray",
	"darkslategrey",
	"darkturquoise",
	"darkviolet",
	"deeppink",
	"deepskyblue",
	"dimgray",
	"dimgrey",
	"dodgerblue",
	"firebrick",
	"floralwhite",
	"forestgreen",
	"fuchsia",
	"gainsboro",
	"ghostwhite",
	"gold",
	"goldenrod",
	"gray",
	"green",
	"greenyellow",
	"grey",
	"honeydew",
	"hotpink",
	"indianred",
	"indigo",
	"ivory",
	"khaki",
	"lavender",
	"lavenderblush",
	"lawngreen",
	"lemonchiffon",
	"lightblue",
	"lightcoral",
	"lightcyan",
	"lightgoldenrodyellow",
	"lightgray",
	"lightgreen",
	"lightgrey",
	"lightpink",
	"lightsalmon",
	"lightseagreen",
	"lightskyblue",
	"lightslategray",
	"lightslategrey",
	"lightsteelblue",
	"lightyellow",
	"lime",
	"limegreen",
	"linen",
	"magenta",
	"maroon",
	"mediumaquamarine",
	"mediumblue",
	"mediumorchid",
	"mediumpurple",
	"mediumseagreen",
	"mediumslateblue",
	"mediumspringgreen",
	"mediumturquoise",
	"mediumvioletred",
	"midnightblue",
	"mintcream",
	"mistyrose",
	"moccasin",
	"navajowhite",
	"navy",
	"oldlace",
	"olive",
	"olivedrab",
	"orange",
	"orangered",
	"orchid",
	"palegoldenrod",
	"palegreen",
	"paleturquoise",
	"palevioletred",
	"papayawhip",
	"peachpuff",
	"peru",
	"pink",
	"plum",
	"powderblue",
	"purple",
	"rebeccapurple",
	"red",
	"rosybrown",
	"royalblue",
	"saddlebrown",
	"salmon",
	"sandybrown",
	"seagreen",
	"seashell",
	"sienna",
	"silver",
	"skyblue",
	"slateblue",
	"slategray",
	"slategrey",
	"snow",
	"springgreen",
	"steelblue",
	"tan",
	"teal",
	"thistle",
	"tomato",
	"turquoise",
	"violet",
	"wheat",
	"white",
	"whitesmoke",
	"yellow",
	"yellowgreen",
]);

interface ParsedRule {
	line: number;
	selector: string;
	parentChain: string;
	nonAtParents: string;
	declarations: string;
}

/**
 * Lightweight balanced-brace CSS parser that preserves line numbers, CSS nesting parent
 * chains, and distinguishes rule declarations from nested child rules. Comments are stripped
 * while preserving newlines so reported line numbers match the stylesheet.
 */
function parseStyleRules(css: string): ParsedRule[] {
	const clean = css.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "));
	const stack: {
		selector: string;
		startLine: number;
		parentChain: string;
		nonAtParents: string;
		ownDecls: string;
	}[] = [];
	const rules: ParsedRule[] = [];
	let buf = "";
	let bufStartLine = 1;
	let line = 1;

	for (let i = 0; i < clean.length; i++) {
		const ch = clean[i];
		if (ch === "\n") {
			line++;
			buf += ch;
			continue;
		}
		if (ch === "{") {
			const header = buf.trim().replace(/\s+/g, " ");
			const parentChain = stack.map((s) => s.selector).join(" | ");
			const nonAtParents = stack
				.filter((s) => !s.selector.startsWith("@"))
				.map((s) => s.selector)
				.join(" ");
			stack.push({
				selector: header,
				startLine: bufStartLine,
				parentChain,
				nonAtParents,
				ownDecls: "",
			});
			buf = "";
			bufStartLine = line;
		} else if (ch === "}") {
			const top = stack.pop();
			if (top) {
				top.ownDecls += buf;
				if (!top.selector.startsWith("@")) {
					rules.push({
						line: top.startLine,
						selector: top.selector,
						parentChain: top.parentChain,
						nonAtParents: top.nonAtParents,
						declarations: top.ownDecls.trim().replace(/\s+/g, " "),
					});
				}
			}
			buf = "";
			bufStartLine = line;
		} else {
			if (ch === ";") {
				if (stack.length > 0) {
					stack[stack.length - 1].ownDecls += buf + ";";
					buf = "";
					bufStartLine = line;
					continue;
				}
			}
			if (!buf.trim() && ch.trim()) bufStartLine = line;
			buf += ch;
		}
	}
	return rules;
}

/** Split a CSS selector list on top-level commas (ignoring commas inside `:is(...)`, `:has(...)`, etc.). */
function splitSelectors(selectorList: string): string[] {
	const out: string[] = [];
	let depth = 0;
	let cur = "";
	for (const ch of selectorList) {
		if (ch === "(" || ch === "[") depth++;
		else if (ch === ")" || ch === "]") depth = Math.max(0, depth - 1);
		if (ch === "," && depth === 0) {
			if (cur.trim()) out.push(cur.trim());
			cur = "";
		} else {
			cur += ch;
		}
	}
	if (cur.trim()) out.push(cur.trim());
	return out;
}

/** Split a declaration string on `;`, returning `[property, value]` pairs. */
function splitDeclarations(decls: string): [string, string][] {
	const out: [string, string][] = [];
	for (const part of decls.split(";")) {
		const idx = part.indexOf(":");
		if (idx === -1) continue;
		const prop = part.slice(0, idx).trim().toLowerCase();
		const val = part.slice(idx + 1).trim();
		if (prop && val) out.push([prop, val]);
	}
	return out;
}

/** Return true if a CSS value contains any literal hex, rgb/hsl, or named colour outside `var(--name`. */
function hasLiteralColor(val: string): boolean {
	// Strip ONLY the `var(--name` prefix (preserving any fallback after `,` so `var(--x, #fff)` is caught).
	const hasThemeVar = /var\(\s*--[a-zA-Z0-9_-]+/.test(val);
	let scrubbed = val.replace(/var\(\s*--[a-zA-Z0-9_-]+/g, "var(");
	// Inside `color-mix(...)` over a theme custom property, allow `black`/`white` mix endpoints.
	if (hasThemeVar && /color-mix\s*\(/i.test(val)) {
		scrubbed = scrubbed.replace(/\b(?:black|white)\b/gi, "");
	}
	if (/#[0-9a-fA-F]{3,8}\b|\brgba?\s*\(|\bhsla?\s*\(|\boklch\s*\(|\boklab\s*\(/i.test(scrubbed)) {
		return true;
	}
	for (const word of scrubbed.match(/\b[a-zA-Z]+\b/g) ?? []) {
		if (CSS_NAMED_COLORS.has(word.toLowerCase())) return true;
	}
	return false;
}

function channels(color: string) {
	const nums = color.match(/-?\d+(\.\d+)?(e-?\d+)?/g)!.map(Number);
	const srgb = color.startsWith("color(");
	const [r, g, b] = nums.slice(0, 3).map((v) => (srgb ? v * 255 : v));
	return [r, g, b, nums[3] ?? 1];
}

function luminance(color: string) {
	const [r, g, b] = channels(color)
		.slice(0, 3)
		.map((v) => {
			const c = v / 255;
			return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
		});
	return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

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

function themeColor(name: string) {
	const probe = document.createElement("span");
	probe.style.color = `var(${name})`;
	document.body.append(probe);
	const color = getComputedStyle(probe).color;
	probe.remove();
	return color;
}

const styleRules = parseStyleRules(style);
const themeRules = parseStyleRules(themes);

// Media-overlay high-contrast rules documented in docs/design/interaction-states.md and
// pinned for black-to-white contrast in darkThemeContrast.test.ts.
const MEDIA_OVERLAY_ALLOWLIST = [
	/\.messageimgdiv:has\(/,
	/img\.animatedGif:focus-visible/,
	/\.gifPauseBtn\b/,
];

function isMediaOverlayRule(rule: ParsedRule): boolean {
	const full = `${rule.parentChain} ${rule.selector}`;
	return MEDIA_OVERLAY_ALLOWLIST.some((re) => re.test(full));
}

afterEach(() => {
	document.body.className = "";
	document.body.replaceChildren();
	document.documentElement.style.removeProperty("--accent-color");
});

describe("interaction-state UX standard enforcement (TASK-220)", () => {
	// Note on scope: this checks CSS selector parity statically; it cannot prove DOM
	// focusability (`<button>` / `tabindex`) for every selector. Composer icon buttons are
	// verified as native focusable buttons below and keyboard-exercised in e2e.
	it("every non-scrollbar :hover selector in style.css has :focus-visible or :has(:focus-visible) parity", () => {
		const missing: string[] = [];
		for (const rule of styleRules) {
			if (!/:hover\b/.test(rule.selector)) continue;
			const parts = splitSelectors(rule.selector);
			const normSet = new Set(parts.map((p) => p.replace(/\s+/g, " ")));
			for (const sel of parts) {
				if (!/:hover\b/.test(sel)) continue;
				// Browser scrollbar pseudo-elements cannot receive keyboard focus.
				if (/::-webkit-scrollbar/.test(sel)) continue;

				const candidates = [
					sel.replace(/:hover\b/g, ":focus-visible"),
					sel.replace(/:hover\b/g, ":has(:focus-visible)"),
					sel.replace(/:hover\b/g, ":focus-within"),
				];
				// Pseudo-element form: `input::file-selector-button:hover` pairs with
				// `input:focus-visible::file-selector-button`.
				if (/(::[a-z-]+):hover\b/.test(sel)) {
					candidates.push(sel.replace(/(::[a-z-]+):hover\b/g, ":focus-visible$1"));
				}
				const normalizedCandidates = candidates.map((c) => c.replace(/\s+/g, " "));

				if (!normalizedCandidates.some((c) => normSet.has(c))) {
					missing.push(`L${rule.line}: ${rule.parentChain ? `${rule.parentChain} >> ` : ""}${sel}`);
				}
			}
		}
		expect(
			missing,
			"Every :hover rule must pair with :focus-visible or :has(:focus-visible) (docs/design/interaction-states.md)",
		).toEqual([]);
	});

	it("interaction-state rules (including nested children) use theme tokens, not literal colours", () => {
		const COLOR_PROPS = new Set([
			"color",
			"background",
			"background-color",
			"border",
			"border-color",
			"border-top",
			"border-right",
			"border-bottom",
			"border-left",
			"border-top-color",
			"border-right-color",
			"border-bottom-color",
			"border-left-color",
			"outline",
			"outline-color",
			"box-shadow",
			"fill",
			"stroke",
			"text-decoration-color",
			"caret-color",
			"accent-color",
		]);

		const violations: string[] = [];
		for (const rule of styleRules) {
			const effectiveSel = rule.nonAtParents
				? `${rule.nonAtParents} ${rule.selector}`
				: rule.selector;
			if (!/:(?:hover|active|focus-visible|focus-within|focus|disabled)\b/.test(effectiveSel)) {
				continue;
			}
			if (isMediaOverlayRule(rule)) continue;
			for (const [prop, val] of splitDeclarations(rule.declarations)) {
				if (!COLOR_PROPS.has(prop)) continue;
				if (hasLiteralColor(val)) {
					violations.push(`L${rule.line} (${effectiveSel}): ${prop}: ${val}`);
				}
			}
		}
		expect(
			violations,
			"Interaction-state rules must use CSS theme tokens, not hardcoded colours",
		).toEqual([]);
	});

	it("no ad-hoc hover/active choreography, layout jumps, or un-tokenised press/disabled values", () => {
		const violations: string[] = [];
		for (const rule of styleRules) {
			const effectiveSel = rule.nonAtParents
				? `${rule.nonAtParents} ${rule.selector}`
				: rule.selector;
			const decls = splitDeclarations(rule.declarations);

			if (/:hover\b/.test(effectiveSel)) {
				for (const [prop, val] of decls) {
					if (prop === "transform") {
						if (/\brotate[xyz3d]*\s*\(/i.test(val)) {
							violations.push(`L${rule.line} (${effectiveSel}): banned hover rotate — ${val}`);
						}
						if (/\btranslate[xyz3d]*\s*\(/i.test(val) && !effectiveSel.includes(".servernoti")) {
							violations.push(`L${rule.line} (${effectiveSel}): banned hover translate — ${val}`);
						}
						for (const match of val.matchAll(/\bscale[xy]?\s*\(([^)]+)\)/gi)) {
							const nums = match[1].split(",").map((s) => Number(s.trim()));
							if (nums.some((n) => !Number.isNaN(n) && (n < 0.95 || n > 1.1))) {
								violations.push(`L${rule.line} (${effectiveSel}): banned hover scale — ${val}`);
							}
						}
					}
					if (prop === "rotate") {
						violations.push(
							`L${rule.line} (${effectiveSel}): banned hover rotate property — ${val}`,
						);
					}
					if (prop === "translate" && !effectiveSel.includes(".servernoti")) {
						violations.push(
							`L${rule.line} (${effectiveSel}): banned hover translate property — ${val}`,
						);
					}
					if (prop === "scale") {
						const nums = val.split(/\s+/).map(Number);
						if (nums.some((n) => !Number.isNaN(n) && (n < 0.95 || n > 1.1))) {
							violations.push(
								`L${rule.line} (${effectiveSel}): banned hover scale property — ${val}`,
							);
						}
					}
					if (prop === "padding" && !effectiveSel.includes("#sidebarResize")) {
						violations.push(
							`L${rule.line} (${effectiveSel}): banned layout-shifting hover padding`,
						);
					}
				}
			}

			if (/:active\b/.test(effectiveSel)) {
				for (const [prop, val] of decls) {
					if (prop === "border" && val === "none") {
						violations.push(
							`L${rule.line} (${effectiveSel}): banned border:none jitter on :active`,
						);
					}
					if (
						prop === "transform" &&
						/\bscale[xy]?\s*\(/i.test(val) &&
						!val.includes("var(--interactive-press-scale")
					) {
						violations.push(
							`L${rule.line} (${effectiveSel}): :active scale must use var(--interactive-press-scale) — got ${val}`,
						);
					}
					if (prop === "scale" && !val.includes("var(--interactive-press-scale")) {
						violations.push(
							`L${rule.line} (${effectiveSel}): :active scale property must use var(--interactive-press-scale) — got ${val}`,
						);
					}
				}
			}

			if (/:disabled\b/.test(effectiveSel)) {
				for (const [prop, val] of decls) {
					if (prop === "opacity" && !val.includes("var(--disabled-opacity")) {
						violations.push(
							`L${rule.line} (${effectiveSel}): :disabled opacity must use var(--disabled-opacity) — got ${val}`,
						);
					}
				}
			}
		}
		expect(violations).toEqual([]);
	});

	it("prefers-reduced-motion overrides win the cascade in both themes.css and style.css", () => {
		// In themes.css (loaded after style.css), reduced-motion `--interactive-press-scale: 1`
		// must follow the default `body` token block.
		const defaultScaleRule = themeRules.find(
			(r) =>
				r.selector === "body" &&
				!r.parentChain.includes("prefers-reduced-motion") &&
				r.declarations.includes("--interactive-press-scale: 0.95"),
		);
		const reducedScaleRule = themeRules.find(
			(r) =>
				r.selector === "body" &&
				r.parentChain.includes("prefers-reduced-motion: reduce") &&
				r.declarations.includes("--interactive-press-scale: 1"),
		);
		expect(defaultScaleRule, "default --interactive-press-scale in themes.css").toBeTruthy();
		expect(reducedScaleRule, "reduced-motion --interactive-press-scale in themes.css").toBeTruthy();
		expect(reducedScaleRule!.line).toBeGreaterThan(defaultScaleRule!.line);

		// In style.css, reduced-motion `transform: none` for .reaction and .emojiSelect must
		// appear AFTER their hover scale rules so it wins the cascade.
		const reactionHover = styleRules.find(
			(r) => r.selector.includes(".reaction:hover") && r.declarations.includes("scale("),
		);
		const emojiHover = styleRules.find(
			(r) =>
				r.nonAtParents.includes(".emojiSelect") &&
				r.selector.includes("&:hover") &&
				r.declarations.includes("scale("),
		);
		const reducedTransforms = styleRules.find(
			(r) =>
				r.parentChain.includes("prefers-reduced-motion: reduce") &&
				r.selector.includes(".reaction:hover") &&
				r.selector.includes(".emojiSelect:hover") &&
				r.declarations.includes("transform: none"),
		);
		expect(reactionHover, ".reaction:hover scale rule").toBeTruthy();
		expect(emojiHover, ".emojiSelect &:hover scale rule").toBeTruthy();
		expect(reducedTransforms, "reduced-motion transform: none rule").toBeTruthy();
		expect(reducedTransforms!.line).toBeGreaterThan(reactionHover!.line);
		expect(reducedTransforms!.line).toBeGreaterThan(emojiHover!.line);
	});

	it("composer icon buttons are semantic >=24px buttons, unclipped near every edge, with uniform geometry", () => {
		document.body.className = "Dark-Accent-theme";
		document.documentElement.style.setProperty("--accent-color", "#5865F2");

		const doc = new DOMParser().parseFromString(appHtml, "text/html");
		const outer = doc.querySelector(".outerTypeBox");
		expect(outer).toBeTruthy();
		document.body.append(document.importNode(outer!, true));

		const ids = ["upload", "gifTB", "stickerTB", "emojiTB"] as const;
		const geometries: {width: number; height: number; borderRadius: string}[] = [];

		for (const id of ids) {
			const el = document.getElementById(id);
			expect(el, `#${id} exists`).toBeTruthy();
			expect(el!.tagName, `#${id} is a native <button>`).toBe("BUTTON");
			expect(el!.getAttribute("type"), `#${id} has type="button"`).toBe("button");
			expect(
				el!.getAttribute("aria-label")?.trim(),
				`#${id} has non-empty aria-label`,
			).toBeTruthy();
			expect(el!.classList.contains("composerIconBtn"), `#${id} uses .composerIconBtn`).toBe(true);

			const glyph = el!.querySelector<HTMLElement>(".svgicon");
			expect(glyph, `#${id} wraps a .svgicon glyph`).toBeTruthy();
			expect(getComputedStyle(glyph!).maskImage, `#${id} glyph resolves a mask`).toContain("url(");

			const cs = getComputedStyle(el!);
			const width = parseFloat(cs.width);
			const height = parseFloat(cs.height);
			expect(width, `#${id} target width >= 24px`).toBeGreaterThanOrEqual(24);
			expect(height, `#${id} target height >= 24px`).toBeGreaterThanOrEqual(24);
			geometries.push({width, height, borderRadius: cs.borderRadius});

			// Hit-test near all four corners so overflow:hidden parents (#buttonCol) cannot
			// silently clip the 28x28 hit area back down to 20px.
			const rect = el!.getBoundingClientRect();
			const probes: [string, number, number][] = [
				["top-left", rect.left + 2, rect.top + 2],
				["top-right", rect.right - 2, rect.top + 2],
				["bottom-left", rect.left + 2, rect.bottom - 2],
				["bottom-right", rect.right - 2, rect.bottom - 2],
			];
			for (const [corner, x, y] of probes) {
				const hit = document.elementFromPoint(x, y);
				expect(
					hit && el!.contains(hit),
					`#${id} ${corner} (${x.toFixed(1)}, ${y.toFixed(1)}) is unclipped (got ${hit?.tagName}#${hit?.id})`,
				).toBe(true);
			}
		}

		// All four composer icon buttons share the exact same geometry.
		for (const g of geometries.slice(1)) {
			expect(g).toEqual(geometries[0]);
		}
	});

	for (const theme of ["Dark-Accent", "Dark", "Onyx", "Fuzzy", "WHITE", "Light"]) {
		it(`shared interaction tokens resolve, composer icons and hovered timestamps clear AA on ${theme}`, () => {
			const accents = theme === "Dark-Accent" ? DARK_ACCENT_TEST_ACCENTS : ["#5865F2"];
			for (const accent of accents) {
				document.documentElement.style.setProperty("--accent-color", accent);
				document.body.className = `${theme}-theme`;

				const bodyCs = getComputedStyle(document.body);
				expect(bodyCs.getPropertyValue("--interactive-press-scale").trim()).toBe("0.95");
				expect(bodyCs.getPropertyValue("--disabled-opacity").trim()).toBe("0.45");
				expect(bodyCs.getPropertyValue("--focus-ring-width").trim()).toBe("2px");

				const typeboxBg = themeColor("--typebox-bg");
				const hoverOverlay = themeColor("--interactive-hover-bg");
				expect(
					channels(hoverOverlay)[3],
					`${theme} (${accent}) --interactive-hover-bg paints`,
				).toBeGreaterThan(0);

				const restIcon = over(themeColor("--primary-text-soft"), typeboxBg);
				const hoverBackdrop = over(hoverOverlay, typeboxBg);
				const hoverIcon = over(themeColor("--primary-text-prominent"), hoverBackdrop);

				// WCAG 1.4.11 graphical object contrast >= 3:1 resting, >= 4.5:1 prominent/hovered.
				expect(
					contrast(restIcon, typeboxBg),
					`${theme} (${accent}) resting icon on typebox`,
				).toBeGreaterThanOrEqual(3);
				expect(
					contrast(hoverIcon, hoverBackdrop),
					`${theme} (${accent}) hovered icon on typebox`,
				).toBeGreaterThanOrEqual(4.5);
				// Non-colour-only signal: prominent icon has strictly higher contrast than soft resting icon.
				expect(
					contrast(hoverIcon, hoverBackdrop),
					`${theme} (${accent}) hover lifts contrast above resting`,
				).toBeGreaterThan(contrast(restIcon, typeboxBg));

				// Hovered message timestamp (--primary-text-soft at 12px on --primary-hover) must clear 4.5:1 AA.
				const primaryHover = themeColor("--primary-hover");
				const softOnHover = over(themeColor("--primary-text-soft"), primaryHover);
				expect(
					contrast(softOnHover, primaryHover),
					`${theme} (${accent}) hovered message timestamp AA`,
				).toBeGreaterThanOrEqual(4.5);

				// On Dark-Accent, verify --interactive-hover-bg produces a visible luminance shift
				// on every surface it may sit on (not invisible on --secondary-bg).
				if (theme === "Dark-Accent") {
					for (const surface of [
						"--typebox-bg",
						"--primary-bg",
						"--channels-bg",
						"--secondary-bg",
					]) {
						const bg = themeColor(surface);
						const hovered = over(hoverOverlay, bg);
						expect(
							Math.abs(luminance(hovered) - luminance(bg)),
							`Dark-Accent (${accent}) --interactive-hover-bg shifts ${surface}`,
						).toBeGreaterThan(0.002);
					}
				}
			}
		});
	}
});
