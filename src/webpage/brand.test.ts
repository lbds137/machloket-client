import {afterEach, describe, expect, it} from "vitest";
import {captureRequests} from "./test/setup";
// @ts-expect-error Vite's ?raw import; its vite/client types aren't loaded here
import appHtml from "./app.html?raw";
// @ts-expect-error Vite's ?raw import
import notFoundHtml from "./404.html?raw";
// @ts-expect-error Vite's ?raw import
import indexHtml from "./index.html?raw";
// @ts-expect-error Vite's ?inline import returns the stylesheet text.
import styleCss from "./public/style.css?inline";
// @ts-expect-error Vite's ?inline import returns the stylesheet text.
import themesCss from "./themes.css?inline";
// @ts-expect-error Vite's ?inline import returns the stylesheet text.
import brandCss from "./public/brand/brand.css?inline";
// @ts-expect-error Vite's ?raw import
import manifestRaw from "./public/manifest.json?raw";

const {Localuser} = await import("./localuser");
const {APP_NAME} = await import("./brand");
const {I18n} = await import("./i18n");
const {makeLogin} = await import("./login");
const {makeRegister} = await import("./register");
const {isOwnBrandLogo} = await import("./home");

await I18n.done;

// Tests run on a Vite dev server, so they see what a phone sees from the dev server:
// the Machlakot brand (ember palette), never the production Machloket one.
const DEV_EMBER = "#E0452C";
const DEV_AMBER = "#FFB23E";
const DEV_TILE = "#170A08";
const PROD_VIOLET = "#8B6CF6";
const PROD_AMBER = "#F5A623";
const PROD_TILE = "#12152A";
const LIGHT_VIOLET = "#6A48DC";
const LIGHT_AMBER = "#A86200";
const DEEP_VIOLET = "#4020A6";
const DEEP_AMBER = "#6E3C00";
const BRIGHT_VIOLET = "#B29DFF";
const DEV_LIGHT_EMBER = "#B82914";
const DEV_DEEP_EMBER = "#821A0B";
const DEV_BRIGHT_EMBER = "#FF7F66";
const CURVE_PATH =
	"M208.6 103.4 A77 84 0 0 1 262 80H300A140 176 0 0 1 440 256A140 176 0 0 1 300 432H240Q226 432 227.9 418.1L235.1 365.9Q237 352 251 352H286A74 96 0 0 0 360 256A74 96 0 0 0 286 160A81 84 0 0 0 234.9 178.9 Q225.7 188.0 222.5 178.5 L203.8 122.8 Q200.6 113.3 208.6 103.4 Z";
const STROKE_PATH =
	"M87.3 86.0 L143.7 86.0 Q157.7 86.0 162.1 99.3 L201.5 216.5 Q204.7 226.0 202.9 235.8 L170.1 418.2 Q167.6 432.0 153.6 432.0 L100.4 432.0 Q86.4 432.0 88.8 418.2 L120.5 241.9 Q122.3 232.0 119.1 222.5 L77.8 99.3 Q73.3 86.0 87.3 86.0 Z";

// @ts-expect-error Vite's import.meta.glob; its vite/client types aren't loaded here
const brandSvgs = import.meta.glob<string>(
	["./public/logo.svg", "./public/brand/*.svg", "./public/brand/dev/*.svg"],
	{query: "?raw", import: "default", eager: true},
);

function cssColor(expr: string) {
	const probe = document.createElement("span");
	probe.style.backgroundColor = expr;
	document.body.append(probe);
	const resolved = getComputedStyle(probe).backgroundColor;
	probe.remove();
	return resolved;
}

const colorCanvas = document.createElement("canvas");
colorCanvas.width = colorCanvas.height = 1;
const colorPaint = colorCanvas.getContext("2d", {willReadFrequently: true})!;

function channels(color: string): [number, number, number] {
	const hex = color.match(/^#([0-9a-f]{6})$/i);
	if (hex) {
		const n = parseInt(hex[1], 16);
		return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
	}
	if (!/^(?:rgba?\(|color\(srgb )/.test(color)) {
		colorPaint.clearRect(0, 0, 1, 1);
		colorPaint.fillStyle = "#010203";
		colorPaint.fillStyle = color;
		expect(colorPaint.fillStyle, `canvas takes ${color}`).not.toBe("#010203");
		colorPaint.fillRect(0, 0, 1, 1);
		const [r, g, b] = colorPaint.getImageData(0, 0, 1, 1).data;
		return [r, g, b];
	}
	const nums = color.match(/-?\d+(\.\d+)?(e-?\d+)?/g)!.map(Number);
	const srgb = color.startsWith("color(srgb ");
	return nums.slice(0, 3).map((v) => (srgb ? v * 255 : v)) as [number, number, number];
}

function luminance(color: string): number {
	const [r, g, b] = channels(color).map((v) => {
		const c = v / 255;
		return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
	});
	return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
	const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
	return (hi + 0.05) / (lo + 0.05);
}

function svgFills(svg: string): string[] {
	return [...svg.matchAll(/fill="(#[0-9a-f]{6})"/gi)].map((m) => m[1].toUpperCase());
}

afterEach(() => {
	document.body.className = "";
	document.body.replaceChildren();
	document.documentElement.style.removeProperty("--accent-color");
	document.documentElement.style.removeProperty("--accent-secondary");
});

describe("dev server branding", () => {
	it("names the app Machlakot", () => {
		expect(APP_NAME).toBe("Machlakot");
	});

	it("serves a Machlakot manifest whose icons all load", async () => {
		const res = await fetch("/manifest.json");
		expect(res.ok).toBe(true);
		const manifest = await res.json();
		expect(manifest.name).toBe("Machlakot");
		expect(manifest.short_name).toBe("Machlakot");
		expect(manifest.id).toBe("/app");
		const purposes = new Set<string>();
		for (const icon of manifest.icons) {
			const iconRes = await fetch(icon.src);
			expect(iconRes.ok, icon.src).toBe(true);
			expect(iconRes.headers.get("content-type"), icon.src).toBe(icon.type);
			purposes.add(icon.purpose);
		}
		expect([...purposes].sort()).toEqual(["any", "maskable"]);
	});

	it("answers the production icon URLs with the dev artwork", async () => {
		const svg = await (await fetch("/brand/icon.svg")).text();
		expect(svg).toContain(DEV_EMBER);
		expect(svg).not.toContain(PROD_VIOLET);
		expect(svg).toMatch(/<rect\b/i);

		const markRes = await fetch("/brand/mark.svg");
		expect(markRes.ok).toBe(true);
		const markSvg = await markRes.text();
		expect(markSvg).toContain(DEV_EMBER);
		expect(markSvg).toContain(DEV_AMBER);
		expect(markSvg).not.toContain(PROD_VIOLET);
		expect(markSvg).not.toMatch(/<rect\b/i);

		const favicon = new Uint8Array(await (await fetch("/favicon.ico")).arrayBuffer());
		const devFavicon = new Uint8Array(await (await fetch("/brand/dev/favicon.ico")).arrayBuffer());
		expect(favicon.length).toBeGreaterThan(0);
		expect(favicon).toEqual(devFavicon);

		// The landing page's logo is the transparent dev mark; og:image cards use the tiled webp.
		const logoSvg = await (await fetch("/logo.svg")).text();
		expect(logoSvg).toBe(markSvg);
		expect(logoSvg).not.toMatch(/<rect\b/i);
		const logoWebp = new Uint8Array(await (await fetch("/logo.webp")).arrayBuffer());
		const devLogoWebp = new Uint8Array(await (await fetch("/brand/dev/logo.webp")).arrayBuffer());
		expect(logoWebp.length).toBeGreaterThan(0);
		expect(logoWebp).toEqual(devLogoWebp);

		// The splash's background matches the dev icon's, so the icon's square doesn't show.
		const css = await (await fetch("/brand/brand.css")).text();
		expect(css.toLowerCase()).toContain("#170a08");
		expect(svg.toLowerCase()).toContain("#170a08");

		// Theme-matched mark variants resolve to their dev counterparts as well.
		for (const [url, expected] of [
			["/brand/mark-light.svg", [LIGHT_AMBER, DEV_LIGHT_EMBER]],
			["/brand/mark-deep.svg", [DEEP_AMBER, DEV_DEEP_EMBER]],
			["/brand/mark-bright.svg", [DEV_AMBER, DEV_BRIGHT_EMBER]],
		] as const) {
			const res = await fetch(url);
			expect(res.ok, url).toBe(true);
			const text = await res.text();
			expect(text, url).not.toMatch(/<rect\b|<mask\b/i);
			expect(svgFills(text), url).toEqual([...expected]);
		}
	});
});

describe("production brand assets and surfaces", () => {
	it("ships the transparent C2 split mem mark without masks or background tiles", () => {
		const mark = brandSvgs["./public/brand/mark.svg"];
		const logo = brandSvgs["./public/logo.svg"];
		expect(mark, "public/brand/mark.svg").toBeDefined();
		expect(logo, "public/logo.svg").toBeDefined();
		expect(mark).not.toMatch(/<rect\b/i);
		expect(mark).not.toMatch(/<mask\b/i);
		expect(mark).toContain(PROD_VIOLET);
		expect(mark).toContain(PROD_AMBER);
		expect(mark).toContain(CURVE_PATH);
		expect(mark).toContain(STROKE_PATH);
		expect(logo.trim()).toBe(mark.trim());
	});

	it("ships tiled production and dev icons with maskable artwork scaled to 0.8", () => {
		const prodIcon = brandSvgs["./public/brand/icon.svg"];
		const prodMaskable = brandSvgs["./public/brand/icon-maskable.svg"];
		for (const svg of [prodIcon, prodMaskable]) {
			expect(svg).toMatch(/<rect\b[^>]*fill="#12152A"/i);
			expect(svg).toContain(PROD_VIOLET);
			expect(svg).toContain(PROD_AMBER);
			expect(svg).toContain(CURVE_PATH);
			expect(svg).toContain(STROKE_PATH);
		}
		expect(prodMaskable).toContain("scale(0.8)");

		const devMark = brandSvgs["./public/brand/dev/mark.svg"];
		const devIcon = brandSvgs["./public/brand/dev/icon.svg"];
		const devMaskable = brandSvgs["./public/brand/dev/icon-maskable.svg"];
		expect(devMark, "public/brand/dev/mark.svg").toBeDefined();
		expect(devMark).not.toMatch(/<rect\b/i);
		expect(devMark).not.toMatch(/<mask\b/i);
		expect(devMark).not.toContain(PROD_VIOLET);
		for (const svg of [devMark, devIcon, devMaskable]) {
			expect(svg).toContain(DEV_EMBER);
			expect(svg).toContain(DEV_AMBER);
			expect(svg).toContain(CURVE_PATH);
			expect(svg).toContain(STROKE_PATH);
		}
		expect(devIcon).toMatch(new RegExp(`<rect\\b[^>]*fill="${DEV_TILE}"`, "i"));
		expect(devMaskable).toMatch(new RegExp(`<rect\\b[^>]*fill="${DEV_TILE}"`, "i"));
		expect(devMaskable).toContain("scale(0.8)");

		for (const [key, fills] of [
			["./public/brand/mark-light.svg", [LIGHT_AMBER, LIGHT_VIOLET]],
			["./public/brand/mark-deep.svg", [DEEP_AMBER, DEEP_VIOLET]],
			["./public/brand/mark-bright.svg", [PROD_AMBER, BRIGHT_VIOLET]],
			["./public/brand/dev/mark-light.svg", [LIGHT_AMBER, DEV_LIGHT_EMBER]],
			["./public/brand/dev/mark-deep.svg", [DEEP_AMBER, DEV_DEEP_EMBER]],
			["./public/brand/dev/mark-bright.svg", [DEV_AMBER, DEV_BRIGHT_EMBER]],
		] as const) {
			const svg = brandSvgs[key];
			expect(svg, key).toBeDefined();
			expect(svg, key).not.toMatch(/<rect\b/i);
			expect(svg, key).not.toMatch(/<mask\b/i);
			expect(svg, key).toContain(CURVE_PATH);
			expect(svg, key).toContain(STROKE_PATH);
			expect(svgFills(svg), key).toEqual([...fills]);
		}
	});

	it("matches manifest background_color to brand.css --brand-bg", () => {
		const manifest = JSON.parse(manifestRaw);
		expect(manifest.background_color.toUpperCase()).toBe(PROD_TILE);
		const brandBg = brandCss.match(/--brand-bg:\s*(#[0-9a-f]{6})/i)?.[1]?.toUpperCase();
		expect(brandBg).toBe(PROD_TILE);
	});

	it("uses inline accent-reactive SVG on splash and 404, and static mark on landing page", async () => {
		const appDoc = new DOMParser().parseFromString(appHtml, "text/html");
		const splashLogo = appDoc.querySelector(".splashLogo");
		expect(splashLogo?.tagName.toLowerCase()).toBe("svg");
		expect(splashLogo?.classList.contains("brandLogo")).toBe(true);
		expect(splashLogo?.querySelector(".brandLogoStroke")?.getAttribute("d")).toBe(STROKE_PATH);
		expect(splashLogo?.querySelector(".brandLogoCurve")?.getAttribute("d")).toBe(CURVE_PATH);

		const notFoundDoc = new DOMParser().parseFromString(notFoundHtml, "text/html");
		const errorLogo = notFoundDoc.querySelector(".errorHTML svg");
		expect(errorLogo?.classList.contains("brandLogo")).toBe(true);
		expect(errorLogo?.querySelector(".brandLogoStroke")?.getAttribute("d")).toBe(STROKE_PATH);
		expect(errorLogo?.querySelector(".brandLogoCurve")?.getAttribute("d")).toBe(CURVE_PATH);

		const {BRAND_MARK_CURVE_PATH, BRAND_MARK_STROKE_PATH} = await import("./brand");
		expect(BRAND_MARK_CURVE_PATH).toBe(CURVE_PATH);
		expect(BRAND_MARK_STROKE_PATH).toBe(STROKE_PATH);
		const markSvg = brandSvgs["./public/brand/mark.svg"];
		expect(markSvg).toContain(`d="${CURVE_PATH}"`);
		expect(markSvg).toContain(`d="${STROKE_PATH}"`);

		const indexDoc = new DOMParser().parseFromString(indexHtml, "text/html");
		const navLogo = indexDoc.querySelector("#titleDiv img");
		expect(navLogo?.getAttribute("src")).toBe("/logo.svg");
		expect(navLogo?.classList.contains("brandMark")).toBe(true);
	});

	it("renders an inline two-colour SVG in the nav home slot and drops the selected rainbow gradient", async () => {
		const styleEl = document.createElement("style");
		styleEl.textContent = `${styleCss}\n${themesCss}`;
		document.head.append(styleEl);
		try {
			const {createBrandLogoSvg} = await import("./brand");
			const wrap = document.createElement("div");
			wrap.className = "servernoti";
			const btn = document.createElement("button");
			btn.className = "home servericon";
			const icon = document.createElement("span");
			icon.className = "svgicon svg-home";
			const svg = createBrandLogoSvg();
			icon.append(svg);
			btn.append(icon);
			wrap.append(btn);
			document.body.append(wrap);

			document.documentElement.style.setProperty("--accent-color", "#1a9e8f");
			document.documentElement.style.setProperty("--accent-secondary", "#f26d5b");

			for (const selected of [false, true]) {
				wrap.classList.toggle("serveropen", selected);
				for (const theme of [
					"Dark-theme",
					"no-theme",
					"Onyx-theme",
					"Fuzzy-theme",
					"BetMidrash-theme",
					"BetMidrash-Light-theme",
					"BetMidrash-AMOLED-theme",
					"WHITE-theme",
					"Light-theme",
					"Dark-Accent-theme",
				]) {
					document.body.className = theme;
					const computed = getComputedStyle(icon);
					const label = `${theme} (${selected ? "selected" : "idle"})`;
					expect(computed.maskImage, label).toBe("none");
					expect(computed.backgroundColor, label).toBe("rgba(0, 0, 0, 0)");
					expect(computed.backgroundImage, label).toBe("none");
					expect(computed.width, label).toBe("38px");
					expect(computed.height, label).toBe("38px");
					const strokeFill = getComputedStyle(svg.querySelector(".brandLogoStroke")!).fill;
					const curveFill = getComputedStyle(svg.querySelector(".brandLogoCurve")!).fill;
					expect(strokeFill, `${label} stroke follows primary`).toBe(
						cssColor("var(--brand-primary-nav)"),
					);
					expect(curveFill, `${label} curve follows secondary`).toBe(
						cssColor("var(--brand-secondary-nav)"),
					);
				}
			}
		} finally {
			styleEl.remove();
		}
	});

	it("keeps static img.brandMark swapping on light/mid themes only and leaves inline svg.brandLogo alone", async () => {
		const styleEl = document.createElement("style");
		styleEl.textContent = `${styleCss}\n${themesCss}`;
		document.head.append(styleEl);
		try {
			const {createBrandLogoSvg} = await import("./brand");
			const errorWrap = document.createElement("div");
			errorWrap.className = "errorHTML";
			const img = document.createElement("img");
			img.className = "brandMark";
			const inlineLogo = createBrandLogoSvg({className: "brandMark"});
			errorWrap.append(img, inlineLogo);
			document.body.append(errorWrap);

			expect(getComputedStyle(img).backgroundColor).toBe("rgba(0, 0, 0, 0)");
			expect(getComputedStyle(img).boxShadow).toBe("none");

			const prefersLight = window.matchMedia("(prefers-color-scheme: light)").matches;
			const darkThemes = [
				"Dark-theme",
				"Onyx-theme",
				"Fuzzy-theme",
				"BetMidrash-theme",
				"BetMidrash-AMOLED-theme",
				...(prefersLight ? [] : ["no-theme"]),
			];
			for (const theme of darkThemes) {
				document.body.className = theme;
				const cs = getComputedStyle(img);
				expect(cs.filter, theme).toBe("none");
				expect(cs.backgroundImage, theme).toBe("none");
				expect(cs.objectPosition, theme).toBe("50% 50%");
			}
			for (const [theme, expectedAsset] of [
				["WHITE-theme", "/brand/mark-light.svg"],
				["Light-theme", "/brand/mark-deep.svg"],
				["BetMidrash-Light-theme", "/brand/mark-light.svg"],
				["Dark-Accent-theme", "/brand/mark-bright.svg"],
				...(prefersLight ? ([["no-theme", "/brand/mark-light.svg"]] as const) : []),
			] as const) {
				document.body.className = theme;
				const cs = getComputedStyle(img);
				expect(cs.filter, theme).toBe("none");
				expect(cs.backgroundImage, theme).toContain(expectedAsset);
				expect(cs.objectPosition, theme).toBe("9999px 0px");
				expect(cs.overflow, theme).toBe("clip");
				const svgCs = getComputedStyle(inlineLogo);
				expect(svgCs.backgroundImage, `${theme} inline svg`).toBe("none");
				expect(svgCs.objectPosition, `${theme} inline svg`).toBe("50% 50%");
			}

			// Every color-scheme: light theme in themes.css (including grouped selectors) must swap --brand-mark.
			const lightThemes = [
				...themesCss.matchAll(/^([^{}]+)\{[^}]*color-scheme:\s*light/gm),
			].flatMap((m) => [...m[1].matchAll(/\.([A-Za-z0-9-]+-theme)\b/g)].map((tm) => tm[1]));
			expect([...new Set(lightThemes)].sort()).toEqual([
				"BetMidrash-Light-theme",
				"Light-theme",
				"WHITE-theme",
			]);
			for (const theme of lightThemes) {
				document.body.className = theme;
				const bodyStyle = getComputedStyle(document.body);
				expect(bodyStyle.getPropertyValue("--brand-mark").trim(), `${theme} --brand-mark`).not.toBe(
					'url("/brand/mark.svg")',
				);
				expect(getComputedStyle(img).backgroundImage, theme).not.toBe("none");
			}

			// Own-origin /logo.svg instance icons get .brandMark in home.ts even after iconUrl() absolutizes them.
			expect(isOwnBrandLogo("/logo.svg", "https://chat.example")).toBe(true);
			expect(isOwnBrandLogo("https://chat.example/logo.svg", "https://chat.example")).toBe(true);
			expect(isOwnBrandLogo("https://other.example/logo.svg", "https://chat.example")).toBe(false);
		} finally {
			styleEl.remove();
		}
	});

	it("keeps both inline logo colours at >= 3:1 contrast across all themes, extreme pairs, and near-identical pairs", () => {
		const styleEl = document.createElement("style");
		styleEl.textContent = `${styleCss}\n${themesCss}`;
		document.head.append(styleEl);
		try {
			const PAIRS: [string, string][] = [
				[PROD_VIOLET, PROD_AMBER],
				["#1A9E8F", "#F26D5B"],
				["#000000", "#000000"],
				["#FFFFFF", "#FFFFFF"],
				["#000000", "#FFFFFF"],
				["#FFFFFF", "#000000"],
				["#FFFF00", "#00FFFF"],
				["#8B6CF6", "#8C6DF5"],
				["#111111", "#121212"],
				["#FEFEFE", "#FDFDFD"],
			];

			// Splash screen logo on both prod and dev tiles.
			for (const [primary, secondary] of PAIRS) {
				document.documentElement.style.setProperty("--accent-color", primary);
				document.documentElement.style.setProperty("--accent-secondary", secondary);
				document.body.className = "Dark-theme";
				const sp = cssColor("var(--brand-primary-splash)");
				const ss = cssColor("var(--brand-secondary-splash)");
				for (const tile of [PROD_TILE, DEV_TILE]) {
					expect(contrast(sp, tile), `splash primary ${primary} on ${tile}`).toBeGreaterThanOrEqual(
						3,
					);
					expect(
						contrast(ss, tile),
						`splash secondary ${secondary} on ${tile}`,
					).toBeGreaterThanOrEqual(3);
				}
			}

			const themes = [
				"Dark-theme",
				"no-theme",
				"Onyx-theme",
				"Fuzzy-theme",
				"BetMidrash-theme",
				"BetMidrash-Light-theme",
				"BetMidrash-AMOLED-theme",
				"WHITE-theme",
				"Light-theme",
				"Dark-Accent-theme",
			];
			for (const theme of themes) {
				document.body.className = theme;
				for (const [primary, secondary] of PAIRS) {
					document.documentElement.style.setProperty("--accent-color", primary);
					document.documentElement.style.setProperty("--accent-secondary", secondary);
					const mp = cssColor("var(--brand-primary)");
					const ms = cssColor("var(--brand-secondary)");
					for (const surface of ["--primary-bg", "--secondary-bg"]) {
						const bg = cssColor(`var(${surface})`);
						expect(
							contrast(mp, bg),
							`${theme} (${primary}/${secondary}) primary ${mp} on ${surface} (${bg})`,
						).toBeGreaterThanOrEqual(3);
						expect(
							contrast(ms, bg),
							`${theme} (${primary}/${secondary}) secondary ${ms} on ${surface} (${bg})`,
						).toBeGreaterThanOrEqual(3);
					}
					const navBg = cssColor("var(--blank-bg)");
					const np = cssColor("var(--brand-primary-nav)");
					const ns = cssColor("var(--brand-secondary-nav)");
					expect(
						contrast(np, navBg),
						`${theme} (${primary}/${secondary}) nav primary ${np} on --blank-bg (${navBg})`,
					).toBeGreaterThanOrEqual(3);
					expect(
						contrast(ns, navBg),
						`${theme} (${primary}/${secondary}) nav secondary ${ns} on --blank-bg (${navBg})`,
					).toBeGreaterThanOrEqual(3);
				}
			}
		} finally {
			styleEl.remove();
		}
	});

	it("keeps no-theme readable on light OS before JS runs and keeps app.html splash dark", () => {
		const baseIdx = themesCss.indexOf("\n.no-theme {");
		expect(baseIdx).toBeGreaterThan(-1);
		expect(themesCss.slice(0, baseIdx)).not.toContain(".no-theme");
		const afterBase = themesCss.slice(baseIdx);
		const lightTokenBlockRe =
			/@media\s*\(prefers-color-scheme:\s*light\)\s*\{\s*\.no-theme\s*\{[^}]*color-scheme:\s*light[^}]*--primary-bg:\s*#f7f7fb[^}]*--primary-text:\s*#1a1e33[^}]*--brand-mark:\s*url\("\/brand\/mark-light\.svg"\)/gs;
		expect([...themesCss.matchAll(lightTokenBlockRe)]).toHaveLength(1);
		expect(afterBase).toMatch(lightTokenBlockRe);
		expect(afterBase).toMatch(
			/@media\s*\(prefers-color-scheme:\s*light\)\s*\{\s*\.no-theme\s*\{[^}]*--brand-primary:\s*color\(\s*from var\(--accent-color\) xyz-d65 calc\(x \* min\(1, 0\.175/s,
		);
		expect(styleCss).toMatch(
			/@media\s*\(prefers-color-scheme:\s*light\)\s*\{\s*\.no-theme img\.brandMark\s*\{[^}]*background-image:\s*var\(--brand-mark\)/s,
		);
		expect(appHtml).toMatch(/#loading\s*\{\s*background:\s*#12152a;/);
		const lightMedia = appHtml.match(
			/@media\s*\(prefers-color-scheme:\s*light\)\s*\{([\s\S]*?)\}\s*\}/,
		);
		expect(lightMedia?.[1] ?? "").not.toContain("#loading");
	});

	it("shows the inline accent-reactive mark on login and register without stealing the dialog name", async () => {
		await makeLogin(false, "");
		let dialog = document.querySelector<HTMLElement>(".background")!;
		let mark = dialog.querySelector(".authBrand svg.brandLogo");
		expect(mark).not.toBeNull();
		expect(mark?.getAttribute("aria-hidden")).toBe("true");
		expect(mark?.querySelector(".brandLogoStroke")).not.toBeNull();
		expect(mark?.querySelector(".brandLogoCurve")).not.toBeNull();
		expect(dialog.querySelector(".authBrandName")?.textContent).toBe(APP_NAME);
		expect(dialog.getAttribute("aria-label")).toBe(I18n.login.login());
		document.body.replaceChildren();

		await makeRegister(false, "");
		dialog = document.querySelector<HTMLElement>(".background")!;
		mark = dialog.querySelector(".authBrand svg.brandLogo");
		expect(mark).not.toBeNull();
		expect(mark?.getAttribute("aria-hidden")).toBe("true");
		expect(mark?.querySelector(".brandLogoStroke")).not.toBeNull();
		expect(mark?.querySelector(".brandLogoCurve")).not.toBeNull();
		expect(dialog.querySelector(".authBrandName")?.textContent).toBe(APP_NAME);
		expect(dialog.getAttribute("aria-label")).toBe(I18n.htmlPages.createAccount());
	});

	it("shows the inline accent-reactive mark in Settings Instance Info", async () => {
		const api = "http://brand-settings.test/api/v9";
		captureRequests(api + "/users/@me/connections", () => Response.json([]));
		captureRequests(api + "/connections", () => Response.json({}));
		captureRequests(api + "/teams", () => Response.json([]));
		captureRequests(api + "/applications", () => Response.json([]));
		captureRequests(api + "/policies/instance/", () => Response.json({instanceName: "T"}));
		captureRequests(api + "/auth/sessions", () => Response.json({user_sessions: []}));
		captureRequests(api + "/oauth2/tokens", () => Response.json([]));
		const localuser = Object.assign(Object.create(Localuser.prototype), {
			info: {api, cdn: "", wellknown: "http://brand-settings.test"},
			headers: {Authorization: "fake-token"},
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
			rights: {allow: 0, hasPermission: () => false},
			inrelation: new Set(),
			channelids: new Map(),
			userinfo: {localuserStore: {guilds: {}, channels: {}, user: {}}},
			userMap: new Map(),
			guilds: [],
			trace: [],
		}) as InstanceType<typeof Localuser>;

		await localuser.showusersettings();
		[...document.querySelectorAll<HTMLButtonElement>(".SettingsButton")]
			.find((b) => b.textContent === I18n.jankInfo())!
			.click();
		const svg = document.querySelector<SVGSVGElement>(".settingsHTMLArea svg.brandLogo");
		expect(svg).not.toBeNull();
		expect(svg?.querySelector(".brandLogoStroke")).not.toBeNull();
		expect(svg?.querySelector(".brandLogoCurve")).not.toBeNull();
	});
});
