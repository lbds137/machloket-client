import {afterEach, describe, expect, it, vi} from "vitest";
// @ts-expect-error Vite raw HTML import
import indexHtml from "./index.html?raw";
// @ts-expect-error Vite raw HTML import
import inviteHtml from "./invite.html?raw";
// @ts-expect-error Vite raw HTML import
import registerHtml from "./register.html?raw";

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
	});

	it("omits login.explorerNotice on hosted builds and keeps it on self-hosted builds", async () => {
		vi.spyOn(hostedBuild, "isHosted").mockReturnValue(true);
		await makeLogin(false, "");
		expect(document.body.textContent).not.toContain(I18n.login.explorerNotice());
		document.body.replaceChildren();

		vi.spyOn(hostedBuild, "isHosted").mockReturnValue(false);
		await makeLogin(false, "");
		expect(document.body.textContent).toContain(I18n.login.explorerNotice());
	});
});
