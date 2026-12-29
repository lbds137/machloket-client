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

await I18n.done;

// Tests run on a Vite dev server, so they see what a phone sees from the dev server:
// the Machlakot brand (ember palette), never the production Machloket one.
const DEV_EMBER = "#E0452C";
const DEV_AMBER = "#FFB23E";
const DEV_TILE = "#170A08";
const PROD_VIOLET = "#8B6CF6";
const PROD_AMBER = "#F5A623";
const PROD_TILE = "#12152A";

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

afterEach(() => {
	document.body.className = "";
	document.body.replaceChildren();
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
		expect(logo.trim()).toBe(mark.trim());
	});

	it("ships tiled production and dev icons with maskable artwork scaled to 0.8", () => {
		const prodIcon = brandSvgs["./public/brand/icon.svg"];
		const prodMaskable = brandSvgs["./public/brand/icon-maskable.svg"];
		expect(prodIcon).toMatch(/<rect\b[^>]*fill="#12152A"/i);
		expect(prodIcon).toContain(PROD_VIOLET);
		expect(prodIcon).toContain(PROD_AMBER);
		expect(prodMaskable).toMatch(/<rect\b[^>]*fill="#12152A"/i);
		expect(prodMaskable).toContain(PROD_VIOLET);
		expect(prodMaskable).toContain(PROD_AMBER);
		expect(prodMaskable).toContain("scale(0.8)");

		const devMark = brandSvgs["./public/brand/dev/mark.svg"];
		const devIcon = brandSvgs["./public/brand/dev/icon.svg"];
		const devMaskable = brandSvgs["./public/brand/dev/icon-maskable.svg"];
		expect(devMark, "public/brand/dev/mark.svg").toBeDefined();
		expect(devMark).not.toMatch(/<rect\b/i);
		expect(devMark).not.toMatch(/<mask\b/i);
		expect(devMark).toContain(DEV_EMBER);
		expect(devMark).toContain(DEV_AMBER);
		expect(devMark).not.toContain(PROD_VIOLET);
		expect(devIcon).toMatch(new RegExp(`<rect\\b[^>]*fill="${DEV_TILE}"`, "i"));
		expect(devIcon).toContain(DEV_EMBER);
		expect(devIcon).toContain(DEV_AMBER);
		expect(devMaskable).toMatch(new RegExp(`<rect\\b[^>]*fill="${DEV_TILE}"`, "i"));
		expect(devMaskable).toContain("scale(0.8)");
	});

	it("matches manifest background_color to brand.css --brand-bg", () => {
		const manifest = JSON.parse(manifestRaw);
		expect(manifest.background_color.toUpperCase()).toBe(PROD_TILE);
		const brandBg = brandCss.match(/--brand-bg:\s*(#[0-9a-f]{6})/i)?.[1]?.toUpperCase();
		expect(brandBg).toBe(PROD_TILE);
	});

	it("uses the transparent mark on splash, 404, and landing pages", () => {
		const appDoc = new DOMParser().parseFromString(appHtml, "text/html");
		const splashLogo = appDoc.querySelector(".splashLogo");
		expect(splashLogo?.getAttribute("src")).toBe("/brand/mark.svg");
		expect(splashLogo?.classList.contains("brandMark")).toBe(false);

		const notFoundDoc = new DOMParser().parseFromString(notFoundHtml, "text/html");
		const errorLogo = notFoundDoc.querySelector(".errorHTML img");
		expect(errorLogo?.getAttribute("src")).toBe("/brand/mark.svg");
		expect(errorLogo?.classList.contains("brandMark")).toBe(true);

		const indexDoc = new DOMParser().parseFromString(indexHtml, "text/html");
		const navLogo = indexDoc.querySelector("#titleDiv img");
		expect(navLogo?.getAttribute("src")).toBe("/logo.svg");
		expect(navLogo?.classList.contains("brandMark")).toBe(true);
	});

	it("replaces the nav home glyph with the monochrome mark and drops the selected rainbow gradient", async () => {
		const rawStyle = await (await fetch("/style.css")).text();
		expect(rawStyle).toMatch(/\.svg-home\s*\{[^}]*brand\/mark\.svg/);
		expect(rawStyle).not.toMatch(/icons\/home\.svg/);

		const styleEl = document.createElement("style");
		styleEl.textContent = `${styleCss}\n${themesCss}`;
		document.head.append(styleEl);
		try {
			document.body.className = "Dark-theme";
			const wrap = document.createElement("div");
			wrap.className = "servernoti serveropen";
			const btn = document.createElement("button");
			btn.className = "home servericon";
			const icon = document.createElement("span");
			icon.className = "svgicon svg-home";
			btn.append(icon);
			wrap.append(btn);
			document.body.append(wrap);

			const computed = getComputedStyle(icon);
			expect(computed.backgroundImage).toBe("none");
			expect(computed.backgroundColor).toBe(cssColor("var(--icon)"));
		} finally {
			styleEl.remove();
		}
	});

	it("renders the transparent mark in one dark colour on light themes only", () => {
		const styleEl = document.createElement("style");
		styleEl.textContent = `${styleCss}\n${themesCss}`;
		document.head.append(styleEl);
		try {
			const img = document.createElement("img");
			img.className = "brandMark";
			const box = document.createElement("div");
			box.id = "instancebox";
			const instanceImg = document.createElement("img");
			instanceImg.setAttribute("src", "/logo.svg");
			box.append(instanceImg);
			document.body.append(img, box);

			for (const theme of ["Dark-theme", "Onyx-theme"]) {
				document.body.className = theme;
				expect(getComputedStyle(img).filter, theme).toBe("none");
				expect(getComputedStyle(instanceImg).filter, `${theme} instancebox`).toBe("none");
			}
			for (const theme of ["WHITE-theme", "Light-theme"]) {
				document.body.className = theme;
				expect(getComputedStyle(img).filter, theme).toContain("brightness(0)");
				expect(getComputedStyle(instanceImg).filter, `${theme} instancebox`).toContain(
					"brightness(0)",
				);
			}
		} finally {
			styleEl.remove();
		}
	});

	it("shows the transparent mark on login and register without stealing the dialog name", async () => {
		await makeLogin(false, "");
		let dialog = document.querySelector<HTMLElement>(".background")!;
		let mark = dialog.querySelector(".authBrand img.brandMark");
		expect(mark?.getAttribute("src")).toBe("/brand/mark.svg");
		expect(dialog.getAttribute("aria-label")).toBe(I18n.login.login());
		document.body.replaceChildren();

		await makeRegister(false, "");
		dialog = document.querySelector<HTMLElement>(".background")!;
		mark = dialog.querySelector(".authBrand img.brandMark");
		expect(mark?.getAttribute("src")).toBe("/brand/mark.svg");
		expect(dialog.getAttribute("aria-label")).toBe(I18n.htmlPages.createAccount());
	});

	it("shows the transparent mark in Settings Instance Info", async () => {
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
		const img = document.querySelector<HTMLImageElement>("img.brandMark");
		expect(img).not.toBeNull();
		expect(img?.getAttribute("src")).toBe("/brand/mark.svg");
	});
});
