import {afterEach, describe, expect, it, vi} from "vitest";
// @ts-expect-error Vite raw HTML import
import indexHtml from "./index.html?raw";
// @ts-expect-error Vite raw HTML import
import inviteHtml from "./invite.html?raw";
// @ts-expect-error Vite raw HTML import
import registerHtml from "./register.html?raw";
import csLocale from "../../translations/cs.json";
import enLocale from "../../translations/en.json";
import esLocale from "../../translations/es.json";
import frLocale from "../../translations/fr.json";
import nlLocale from "../../translations/nl.json";

await import("./localuser");
const {I18n} = await import("./i18n");
const {makeLogin} = await import("./login");
const {applyHostedHomeLayout} = await import("./home");
const {hostedBuild} = await import("./utils/hostedBuild");
await I18n.done;

afterEach(() => {
	vi.restoreAllMocks();
	document.body.replaceChildren();
});

describe("launch branding copy", () => {
	it("updates index.html branding, drops Spacebar Explorer card, and keeps Spacebar/Fermo footer credits", () => {
		const doc = new DOMParser().parseFromString(indexHtml, "text/html");
		expect(doc.title).toBe("Machloket");
		expect(doc.getElementById("heroSubtitle")?.textContent?.trim()).toBe(
			"Community chat, built on open-source software.",
		);
		expect(indexHtml).not.toContain("spacebar-explorer-int.webp");
		expect(indexHtml).not.toContain("/invite/WYbNha");
		expect(doc.getElementById("instanceSection")).not.toBeNull();

		const credit = doc.getElementById("homeFooterCredit");
		expect(credit?.textContent?.replace(/\s+/g, " ").trim()).toBe("Built on Spacebar and Fermo");
		const links = [...(credit?.querySelectorAll("a") ?? [])].map((a) => a.getAttribute("href"));
		expect(links).toEqual(["https://spacebar.chat", "https://git.sovrahi.com/oh64/Fermo"]);
	});

	it("gives every landing page image a descriptive alt attribute (TASK-128)", () => {
		const doc = new DOMParser().parseFromString(indexHtml, "text/html");
		const imgs = [...doc.querySelectorAll("img")];
		expect(imgs.length).toBeGreaterThanOrEqual(6);
		const alts: string[] = [];
		for (const img of imgs) {
			const src = img.getAttribute("src") ?? "";
			const alt = (img.getAttribute("alt") ?? "").trim();
			expect(alt, `alt text for ${src}`).not.toMatch(
				/^(screenshot|feature|image|photo|picture|placeholder)\s*\d*$/i,
			);
			expect(alt.length, `descriptive alt length for ${src}`).toBeGreaterThanOrEqual(10);
			alts.push(alt);
		}
		expect(new Set(alts).size, "unique alt text across landing page images").toBe(alts.length);
	});

	it("updates invite.html and register.html descriptions away from Spacebar branding", () => {
		const inviteDoc = new DOMParser().parseFromString(inviteHtml, "text/html");
		expect(inviteDoc.querySelector('meta[property="og:title"]')?.getAttribute("content")).toBe(
			"Machloket Invite",
		);
		expect(
			inviteDoc.querySelector('meta[property="og:description"]')?.getAttribute("content"),
		).toBe("Accept this invite to join a server on Machloket.");
		expect(inviteDoc.querySelector('meta[name="description"]')?.getAttribute("content")).toBe(
			"Accept this invite to join a server on Machloket.",
		);

		const registerDoc = new DOMParser().parseFromString(registerHtml, "text/html");
		expect(registerDoc.querySelector('meta[name="description"]')?.getAttribute("content")).toBe(
			"Create your Machloket account.",
		);
		expect(registerDoc.querySelector("h1")?.textContent?.trim()).toBe(
			"Create your Machloket account.",
		);
	});

	it("uses fresh i18n keys for updated home copy so non-English locales fall back to launch wording", () => {
		const orig = I18n.translations;
		const asTrans = (x: unknown) => x as (typeof I18n.translations)[number];
		try {
			for (const locale of [csLocale, esLocale, frLocale, nlLocale]) {
				I18n.translations = [asTrans(locale), asTrans(enLocale)];
				expect(I18n.getTranslation("htmlPages.heroTagline")).toBe(
					"Community chat, built on open-source software.",
				);
				expect(I18n.getTranslation("htmlPages.featuresTitleChannels")).toBe(
					"Channels, threads, reactions, and more",
				);
				expect(I18n.getTranslation("htmlPages.featuresDescChannels")).toBe(
					"Organized channels, threads, direct messages, reactions, custom roles, and invites.",
				);
				expect(I18n.getTranslation("htmlPages.featuresTitleDevices")).toBe("Desktop & Mobile");
				expect(I18n.getTranslation("htmlPages.featuresDescDevices")).toBe(
					"Use Machloket from your browser or install it on your phone to stay connected anywhere.",
				);
			}
		} finally {
			I18n.translations = orig;
		}
	});
});

describe("hosted-build gating", () => {
	it("hides #instanceSection on hosted builds and keeps it visible on self-hosted builds", () => {
		const section = document.createElement("div");
		section.id = "instanceSection";
		document.body.append(section);

		expect(applyHostedHomeLayout(true)).toBe(true);
		expect(section.hidden).toBe(true);

		expect(applyHostedHomeLayout(false)).toBe(false);
		expect(section.hidden).toBe(false);

		vi.spyOn(hostedBuild, "isHosted").mockReturnValue(true);
		expect(applyHostedHomeLayout()).toBe(true);
		expect(section.hidden).toBe(true);

		vi.spyOn(hostedBuild, "isHosted").mockReturnValue(false);
		expect(applyHostedHomeLayout()).toBe(false);
		expect(section.hidden).toBe(false);
	});

	it("omits the stale explorer notice on both hosted and self-hosted builds (TASK-124)", async () => {
		expect("explorerNotice" in enLocale.login).toBe(false);

		for (const hosted of [true, false]) {
			vi.spyOn(hostedBuild, "isHosted").mockReturnValue(hosted);
			await makeLogin(false, "");
			expect(document.querySelector(".FormSettings")).not.toBeNull();
			expect(document.querySelector("a[href*='spacebar' i], a[href*='explorer' i]")).toBeNull();
			const notices = [...document.querySelectorAll("div.verify:not(.loginInstanceStatus)")];
			expect(notices.map((el) => el.textContent?.trim() ?? "")).toEqual([]);
			expect(document.body.textContent).not.toMatch(/explorer/i);
			document.body.replaceChildren();
		}
	});
});
