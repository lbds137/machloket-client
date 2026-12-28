import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import {drain} from "./test/setup";
// @ts-expect-error Vite's ?raw import; its vite/client types aren't loaded here
import indexHtml from "./index.html?raw";
// @ts-expect-error Vite's ?raw import; its vite/client types aren't loaded here
import notFoundHtml from "./404.html?raw";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first).
const {newTotpSecret} = await import("./localuser");
const {MarkDown} = await import("./markdown");
const {youtubeEmbedSrc} = await import("./embed");
const {badgeIdsFromFlags} = await import("./user");
const {attachmentUrl, externalUrl, postLoginRedirect} = await import("./utils/netUtils");
const {I18n} = await import("./i18n");
const {getDefaultInstanceUrl, instancefetch} = await import("./utils/utils");
await I18n.done;

// Links that run script in the client's origin when navigated to or opened.
const scripted = [
	"javascript:alert(1)",
	"JaVaScRiPt:alert(1)",
	"java\tscript:alert(1)",
	" javascript:alert(1)",
	"data:text/html,<b>x</b>",
	"vbscript:x",
];

describe("externalUrl: only web and mail links leave the app", () => {
	it.each(scripted)("refuses %s", (url) => {
		expect(externalUrl(url)).toBeNull();
	});
	it.each(["https://example.com/a?b=c", "http://example.com/", "mailto:someone@example.com"])(
		"accepts %s",
		(url) => {
			expect(externalUrl(url)?.href).toBe(new URL(url).href);
		},
	);
	it("refuses what doesn't parse", () => {
		expect(externalUrl("not a url")).toBeNull();
	});
});

describe("MarkDown.safeLink", () => {
	afterEach(() => {
		MarkDown.trustedDomains.delete("");
	});

	it.each(scripted)("leaves a %s link inert (no href, no click handler)", (url) => {
		const a = document.createElement("a");
		MarkDown.safeLink(a, url);
		expect(a.getAttribute("href")).toBeNull();
		expect(a.onclick).toBeNull();
		expect(a.onauxclick).toBeNull();
		const div = document.createElement("div");
		MarkDown.safeLink(div, url);
		expect(div.onclick).toBeNull();
		expect(div.onauxclick).toBeNull();
	});

	it("still wires a web link (positive control)", () => {
		const div = document.createElement("div");
		MarkDown.safeLink(div, "https://example.com/");
		expect(div.onclick).not.toBeNull();
		expect(div.onauxclick).not.toBeNull();
	});

	it("never trusts an empty host, even one already saved by an older build", () => {
		MarkDown.trustedDomains.add("");
		expect(MarkDown.isTrustedHost("")).toBe(false);
	});
});

// A link on this client's own origin to a page set to use another server than the default asks
// first and names that server. An in-app /channels/ jump and a page on the default server don't.
describe("own-site links", () => {
	let saved: Set<string>;
	beforeEach(() => {
		saved = MarkDown.trustedDomains;
		// What every existing install has stored: the old defaults are saved with any trust.
		MarkDown.trustedDomains = new Set([location.host, "*.sbar.fyi"]);
	});
	afterEach(() => {
		MarkDown.trustedDomains = saved;
		localStorage.removeItem("trustedDomains");
		vi.restoreAllMocks();
	});

	/** Wires `url` onto a fresh anchor and clicks it; returns the anchor and the newest dialog. */
	function click(url: string) {
		const a = document.createElement("a");
		MarkDown.safeLink(a, url);
		const before = document.querySelectorAll(".dialogModal").length;
		a.dispatchEvent(new MouseEvent("click", {button: 0, bubbles: true, cancelable: true}));
		const dialogs = document.querySelectorAll<HTMLElement>(".dialogModal");
		return {a, dialog: dialogs.length > before ? dialogs[dialogs.length - 1] : undefined};
	}

	it("an own-site link with ?instance= asks first, names that server, and offers no trust", () => {
		const open = vi.spyOn(window, "open").mockReturnValue(null);
		const {a, dialog} = click(
			location.origin + "/invite/abc?instance=" + encodeURIComponent("https://evil.test/x"),
		);

		expect(a.getAttribute("href")).toBeNull();
		expect(open).not.toHaveBeenCalled();
		expect(dialog?.textContent).toContain("evil.test");
		const labels = [...(dialog?.querySelectorAll("button") ?? [])].map((b) => b.textContent);
		expect(labels).not.toContain(I18n.goThereTrust());
	});

	it("an own-site link without ?instance= opens like any link to this client, unasked", async () => {
		await instancefetch;
		for (const path of ["/invite/abc", "/login", "/invite/abc?instance="]) {
			const {a, dialog} = click(location.origin + path);

			expect(a.getAttribute("href"), path).toBe(location.origin + path);
			expect(a.target, path).toBe("_blank");
			expect(dialog, path).toBeUndefined();
		}
	});

	it("an own-site link whose ?instance= is the default instance opens unasked too", async () => {
		await instancefetch;
		const own = getDefaultInstanceUrl()!;
		for (const instance of [own, own + "/", own.replace(/^https?:\/\//, "")]) {
			const url = location.origin + "/invite/abc?instance=" + encodeURIComponent(instance);
			const {a, dialog} = click(url);

			expect(a.getAttribute("href"), instance).toBe(url);
			expect(dialog, instance).toBeUndefined();
		}
		const inApp = location.origin + "/channels/@me?instance=" + encodeURIComponent(own);
		expect(click(inApp).dialog).toBeUndefined();
	});

	it("a server under a path of the default instance's host is another server: it asks", async () => {
		await instancefetch;
		vi.spyOn(window, "open").mockReturnValue(null);
		const own = getDefaultInstanceUrl()!;
		for (const instance of [own + "/tenant", own + "/?x", own.replace("://", "://user@")]) {
			const {a, dialog} = click(
				location.origin + "/invite/abc?instance=" + encodeURIComponent(instance),
			);

			expect(a.getAttribute("href"), instance).toBeNull();
			expect(dialog?.textContent, instance).toContain(I18n.ownSiteLink());
		}
	});

	it("a listed name is not the default instance's address: it asks", async () => {
		await instancefetch;
		vi.spyOn(window, "open").mockReturnValue(null);
		const {a, dialog} = click(location.origin + "/invite/abc?instance=This%20host");

		expect(a.getAttribute("href")).toBeNull();
		expect(dialog?.textContent).toContain(`${location.hostname}:3001`);
	});

	it("a /reset link always asks, and names the default instance", async () => {
		await instancefetch;
		vi.spyOn(window, "open").mockReturnValue(null);
		const own = getDefaultInstanceUrl()!;
		for (const path of ["/reset", "/reset?instance=" + encodeURIComponent(own)]) {
			const {a, dialog} = click(location.origin + path);

			expect(a.getAttribute("href"), path).toBeNull();
			expect(dialog?.textContent, path).toContain(`${location.hostname}:3001`);
		}
	});

	it("an own-site ?instance= that isn't an address is never shown as written", () => {
		vi.spyOn(window, "open").mockReturnValue(null);
		const {dialog} = click(
			location.origin + "/invite/abc?instance=" + encodeURIComponent("Support says: type here"),
		);

		expect(dialog?.textContent).not.toContain("Support says");
		expect(dialog?.textContent).toContain(I18n.ownSiteLinkUnknownServer());
	});

	it("an own-site /channels/ link carrying ?instance= asks first too", () => {
		vi.spyOn(window, "open").mockReturnValue(null);
		const {a, dialog} = click(
			location.origin + "/channels/@me?instance=" + encodeURIComponent("https://evil.test"),
		);

		expect(a.getAttribute("href")).toBeNull();
		expect(dialog?.textContent).toContain("evil.test");
	});

	it("names a server under a path with its path", () => {
		vi.spyOn(window, "open").mockReturnValue(null);
		const {dialog} = click(
			location.origin + "/login?instance=" + encodeURIComponent("https://shared.test/tenant/"),
		);

		expect(dialog?.textContent).toContain("shared.test/tenant");
	});

	it("opens the page once asked (Go there)", () => {
		const open = vi.spyOn(window, "open").mockReturnValue(null);
		const {dialog} = click(location.origin + "/invite/abc?instance=https%3A%2F%2Fevil.test");
		[...(dialog?.querySelectorAll("button") ?? [])]
			.find((b) => b.textContent === I18n.goThere())
			?.click();

		expect(open).toHaveBeenCalledWith(
			location.origin + "/invite/abc?instance=https%3A%2F%2Fevil.test",
			"_blank",
		);
	});

	it("this client reached by another loopback name is still this client: it asks, with no trust", () => {
		// A client served on localhost is just as much this client at 127.0.0.1 (and back):
		// the leaving dialog's trust button would let every later ?instance= through unasked.
		const alias = location.hostname === "localhost" ? "127.0.0.1" : "localhost";
		expect(location.hostname === "localhost" || location.hostname === "127.0.0.1").toBe(true);
		const other = new URL(location.href);
		other.hostname = alias;
		vi.spyOn(window, "open").mockReturnValue(null);
		MarkDown.trustedDomains.add(other.host);
		const {a, dialog} = click(
			other.origin + "/login?instance=" + encodeURIComponent("https://evil.test"),
		);

		expect(a.getAttribute("href")).toBeNull();
		expect(dialog?.textContent).toContain(I18n.ownSiteLink());
		expect(dialog?.textContent).toContain("evil.test");
		const labels = [...(dialog?.querySelectorAll("button") ?? [])].map((b) => b.textContent);
		expect(labels).not.toContain(I18n.goThereTrust());
	});

	it("a loopback name on another port is another server, not this client", () => {
		const other = new URL(location.href);
		other.hostname = "127.0.0.1";
		other.port = String(+location.port === 9 ? 10 : 9);
		vi.spyOn(window, "open").mockReturnValue(null);
		const {dialog} = click(other.origin + "/login?instance=https%3A%2F%2Fevil.test");

		expect(dialog?.textContent).toContain(I18n.leaving());
	});

	it("[::1] on this client's port is asked about as this client too", () => {
		const other = new URL(location.href);
		other.hostname = "[::1]";
		vi.spyOn(window, "open").mockReturnValue(null);
		MarkDown.trustedDomains.add(other.host);
		const {a, dialog} = click(other.origin + "/login?instance=https%3A%2F%2Fevil.test");

		expect(a.getAttribute("href")).toBeNull();
		expect(dialog?.textContent).toContain(I18n.ownSiteLink());
	});

	it("a loopback name under another scheme is another server, not this client", () => {
		const other = new URL(location.href);
		other.hostname = "127.0.0.1";
		other.protocol = location.protocol === "http:" ? "https:" : "http:";
		vi.spyOn(window, "open").mockReturnValue(null);
		const {dialog} = click(other.origin + "/login?instance=https%3A%2F%2Fevil.test");

		expect(dialog?.textContent).toContain(I18n.leaving());
	});

	describe("a /reset link names the server that page is set to use", () => {
		afterEach(() => localStorage.removeItem("instanceinfo"));

		it("the server last used on the login page, when there is one", async () => {
			await instancefetch;
			localStorage.setItem(
				"instanceinfo",
				JSON.stringify({api: "https://stored.test/api", wellknown: "https://stored.test"}),
			);
			vi.spyOn(window, "open").mockReturnValue(null);
			const {dialog} = click(location.origin + "/reset?instance=https%3A%2F%2Fevil.test");

			expect(dialog?.textContent).toContain(I18n.ownSiteLinkServer("stored.test"));
			expect(dialog?.textContent).not.toContain("evil.test");
		});

		it("names the API host too when the server's well-known put it elsewhere (the reset goes there)", async () => {
			await instancefetch;
			localStorage.setItem(
				"instanceinfo",
				JSON.stringify({api: "https://other.test/api", wellknown: "https://friendly.test"}),
			);
			vi.spyOn(window, "open").mockReturnValue(null);
			const {dialog} = click(location.origin + "/reset/");

			expect(dialog?.textContent).toContain(
				I18n.ownSiteLinkServerWithApi("friendly.test", "other.test"),
			);
		});

		it("a stored server with only an API names the API host", async () => {
			await instancefetch;
			localStorage.setItem("instanceinfo", JSON.stringify({api: "https://only-api.test/api"}));
			vi.spyOn(window, "open").mockReturnValue(null);
			const {dialog} = click(location.origin + "/reset");

			expect(dialog?.textContent).toContain(I18n.ownSiteLinkServer("only-api.test"));
		});

		it("a stored well-known that isn't text is passed over, not thrown on", async () => {
			await instancefetch;
			localStorage.setItem(
				"instanceinfo",
				JSON.stringify({api: "https://num.test/api", wellknown: 42, value: {x: 1}}),
			);
			vi.spyOn(window, "open").mockReturnValue(null);
			const {dialog} = click(location.origin + "/reset");

			expect(dialog?.textContent).toContain(I18n.ownSiteLinkServer("num.test"));
		});

		it("a stored value that isn't JSON reads as nothing picked: the default", async () => {
			await instancefetch;
			localStorage.setItem("instanceinfo", "{not json");
			vi.spyOn(console, "warn").mockImplementation(() => {});
			vi.spyOn(window, "open").mockReturnValue(null);
			const {dialog} = click(location.origin + "/reset");

			expect(dialog?.textContent).toContain(`${location.hostname}:3001`);
		});

		it("on the loopback alias with nothing stored, the server is still unknown", async () => {
			await instancefetch;
			const other = new URL(location.href);
			other.hostname = location.hostname === "localhost" ? "127.0.0.1" : "localhost";
			vi.spyOn(window, "open").mockReturnValue(null);
			const {dialog} = click(other.origin + "/reset");

			expect(dialog?.textContent).toContain(I18n.ownSiteLinkUnknownServer());
		});

		it("the default instance, when nothing was picked", async () => {
			await instancefetch;
			vi.spyOn(window, "open").mockReturnValue(null);
			const {dialog} = click(location.origin + "/reset?instance=https%3A%2F%2Fevil.test");

			expect(dialog?.textContent).toContain(`${location.hostname}:3001`);
			expect(dialog?.textContent).not.toContain("evil.test");
		});

		it("on this client's loopback alias, whose store this page can't read, the server is unknown", async () => {
			await instancefetch;
			localStorage.setItem(
				"instanceinfo",
				JSON.stringify({api: "https://api.stored.test/api", wellknown: "https://stored.test"}),
			);
			const other = new URL(location.href);
			other.hostname = location.hostname === "localhost" ? "127.0.0.1" : "localhost";
			vi.spyOn(window, "open").mockReturnValue(null);
			const {dialog} = click(other.origin + "/reset?instance=https%3A%2F%2Fevil.test");

			expect(dialog?.textContent).toContain(I18n.ownSiteLinkUnknownServer());
			expect(dialog?.textContent).not.toContain("stored.test");
			expect(dialog?.textContent).not.toContain("evil.test");
		});

		it("a stored server with no usable address is never shown as written", async () => {
			await instancefetch;
			localStorage.setItem(
				"instanceinfo",
				JSON.stringify({api: "javascript:alert(1)", wellknown: "Support says: type here"}),
			);
			vi.spyOn(window, "open").mockReturnValue(null);
			const {dialog} = click(location.origin + "/reset");

			expect(dialog?.textContent).not.toContain("Support says");
			expect(dialog?.textContent).toContain(I18n.ownSiteLinkUnknownServer());
		});
	});

	it("an own-site /channels/ link stays a plain link (positive control)", () => {
		const a = document.createElement("a");
		MarkDown.safeLink(a, location.origin + "/channels/@me");
		expect(a.getAttribute("href")).toBe(location.origin + "/channels/@me");
	});

	it("sbar.fyi is no longer trusted, by default or from a stored list", () => {
		localStorage.removeItem("trustedDomains");
		expect([...MarkDown.getTrusted()]).not.toContain("*.sbar.fyi");

		localStorage.setItem("trustedDomains", JSON.stringify([location.host, "*.sbar.fyi"]));
		MarkDown.trustedDomains = MarkDown.getTrusted();
		expect(MarkDown.isTrustedHost("x.sbar.fyi")).toBe(false);
	});
});

describe("youtubeEmbedSrc", () => {
	it("refuses a javascript: url whose parsed host is youtube.com", () => {
		const url = "javascript://youtube.com/%0Aalert(1)//";
		expect(new URL(url).host).toBe("youtube.com");
		expect(youtubeEmbedSrc(url)).toBeNull();
	});
	it("refuses plain http and other hosts", () => {
		expect(youtubeEmbedSrc("http://youtube.com/embed/abc")).toBeNull();
		expect(youtubeEmbedSrc("https://evil.example/embed/abc")).toBeNull();
		expect(youtubeEmbedSrc("not a url")).toBeNull();
	});
	it("plays a YouTube embed url", () => {
		expect(youtubeEmbedSrc("https://youtube.com/embed/abc")).toBe(
			"https://youtube.com/embed/abc?autoplay=1",
		);
	});
	it("plays the www. form YouTube publishes for its player, and the no-cookie host", () => {
		expect(youtubeEmbedSrc("https://www.youtube.com/embed/abc")).toBe(
			"https://www.youtube.com/embed/abc?autoplay=1",
		);
		expect(youtubeEmbedSrc("https://www.youtube-nocookie.com/embed/abc")).toBe(
			"https://www.youtube-nocookie.com/embed/abc?autoplay=1",
		);
	});
	it("adds autoplay to a url that already has a query", () => {
		expect(youtubeEmbedSrc("https://www.youtube.com/embed/abc?start=30")).toBe(
			"https://www.youtube.com/embed/abc?start=30&autoplay=1",
		);
	});
	it("frames only YouTube's player, not its other pages", () => {
		expect(youtubeEmbedSrc("https://youtube.com/watch?v=abc")).toBeNull();
		expect(youtubeEmbedSrc("https://www.youtube.com/watch?v=abc")).toBeNull();
		expect(youtubeEmbedSrc("https://evil.youtube.com.example/embed/abc")).toBeNull();
		expect(youtubeEmbedSrc("https://www.youtube.com/embed")).toBeNull();
		expect(youtubeEmbedSrc("https://www.youtube.com/embed/../watch")).toBeNull();
		expect(youtubeEmbedSrc("https://www.youtube.com/embed/%2e%2e/watch")).toBeNull();
		expect(youtubeEmbedSrc("https://www.youtube.com:444/embed/abc")).toBeNull();
		expect(youtubeEmbedSrc("https://www.youtube.com./embed/abc")).toBeNull();
		expect(youtubeEmbedSrc("https://evil@www.youtube.com/embed/abc")).toBeNull();
	});
	it("turns autoplay on whatever the url asked, and keeps a fragment", () => {
		expect(youtubeEmbedSrc("https://www.youtube.com/embed/abc?autoplay=0#t=5")).toBe(
			"https://www.youtube.com/embed/abc?autoplay=1#t=5",
		);
	});
});

describe("postLoginRedirect: ?goback= stays on this origin", () => {
	it.each([
		"//evil.example/phish",
		"/\\evil.example",
		"https://evil.example/",
		"javascript:alert(1)",
	])("refuses %s", (redir) => {
		expect(postLoginRedirect(redir)).toBe("/channels/@me");
	});
	it("defaults when there is no goback", () => {
		expect(postLoginRedirect(null)).toBe("/channels/@me");
	});
	it("follows a same-origin path or URL", () => {
		expect(postLoginRedirect("/channels/1/2")).toBe(location.origin + "/channels/1/2");
		expect(postLoginRedirect(location.origin + "/invite/abc")).toBe(
			location.origin + "/invite/abc",
		);
	});
});

describe("badgeIdsFromFlags", () => {
	it("reads the known bits", () => {
		expect(badgeIdsFromFlags(0)).toEqual([]);
		expect(badgeIdsFromFlags(1 | (1 << 3))).toEqual(["staff", "hypesquad"]);
	});
	it("terminates on the sign bit and negative values, ignoring unknown bits", () => {
		expect(badgeIdsFromFlags(2 ** 31)).toEqual([]);
		expect(badgeIdsFromFlags(2 ** 40 + 1)).toEqual(["staff"]);
		expect(badgeIdsFromFlags(-1)).toHaveLength(27);
		expect(badgeIdsFromFlags(-1)).not.toContain(undefined);
	});
});

describe("newTotpSecret", () => {
	it("draws from the platform CSPRNG, not Math.random", () => {
		const csprng = vi.spyOn(crypto, "getRandomValues");
		const weak = vi.spyOn(Math, "random");
		const secret = newTotpSecret();
		expect(csprng).toHaveBeenCalled();
		expect(weak).not.toHaveBeenCalled();
		expect(secret).toMatch(/^[A-Z2-7]{32}$/);
		csprng.mockRestore();
		weak.mockRestore();
	});
});

describe("attachmentUrl", () => {
	it.each(scripted)("refuses %s", (url) => {
		expect(attachmentUrl(url)).toBeNull();
	});
	it("keeps web and blob: links", () => {
		for (const url of ["https://cdn.test/a", "http://cdn.test/a", "blob:http://localhost/x"]) {
			expect(attachmentUrl(url)).toBe(url);
		}
	});
});

describe("server-sent user fields", () => {
	it("a __proto__ key can't re-point the user's prototype, and getter-only keys don't throw", async () => {
		const {User} = await import("./user");
		const user = Object.assign(Object.create(User.prototype), {
			id: "u1",
			username: "a",
			avatar: null,
			owner: {},
			nameChange: () => {},
		});

		user.userupdate(
			JSON.parse('{"id":"u1","username":"b","__proto__":{"evil":true},"localuser":{}}'),
		);

		expect(Object.getPrototypeOf(user)).toBe(User.prototype);
		expect(user.evil).toBeUndefined();
		expect(user.username).toBe("b");
	});
});

describe("report postback", () => {
	it("refuses to send the session token to a URL outside the instance", async () => {
		const {ReportMenu} = await import("./reporting/report");
		const fetchSpy = vi.spyOn(globalThis, "fetch");
		const menu = Object.assign(Object.create(ReportMenu.prototype), {
			owner: {info: {api: "https://chat.example/api/v9"}, headers: {Authorization: "secret"}},
			postbackUrl: new URL("https://evil.example/collect"),
			errorNode: vi.fn(),
		});

		// Refused before any request, and the menu shows its failure screen.
		await menu.submit(false);
		expect(menu.errorNode).toHaveBeenCalled();
		expect(fetchSpy).not.toHaveBeenCalled();
		fetchSpy.mockRestore();
	});
});

describe("server-sent member and guild fields", () => {
	it("a member update's __proto__ key can't re-point the member's prototype", async () => {
		const {Member} = await import("./member");
		const member = Object.assign(Object.create(Member.prototype), {
			id: "u1",
			nick: "a",
			nameChange: () => {},
		});

		member.update(JSON.parse('{"nick":"a","__proto__":{"evil":true},"localuser":{}}'));

		expect(Object.getPrototypeOf(member)).toBe(Member.prototype);
		expect(member.evil).toBeUndefined();
	});

	it("a guild update's __proto__ key can't re-point the guild's properties", async () => {
		const {Guild} = await import("./guild");
		const properties = {name: "a", icon: "i", features: []};
		const guild = Object.assign(Object.create(Guild.prototype), {
			id: "g1",
			owner: {headers: {}},
			properties,
			roleids: new Map(),
		});

		guild.update(
			JSON.parse('{"id":"g1","name":"b","icon":"i","features":[],"__proto__":{"evil":true}}'),
		);

		expect(Object.getPrototypeOf(guild.properties)).toBe(Object.prototype);
		expect(guild.properties.name).toBe("b");
	});

	const roleJson = '{"id":"r1","name":"b","color":0,"permissions":"0","__proto__":{"evil":true}}';

	it("a role's __proto__ key can't re-point the role's prototype when it's built", async () => {
		const {Role} = await import("./role");
		const owner = {headers: {}, info: {}, localuser: {}} as never;
		let role: InstanceType<typeof Role> | undefined;

		// Built over a re-pointed prototype it'd have no roleLoad to call.
		expect(() => {
			role = new Role(JSON.parse(roleJson), owner);
		}).not.toThrow();

		expect(Object.getPrototypeOf(role)).toBe(Role.prototype);
		expect((role as unknown as {evil?: boolean}).evil).toBeUndefined();
		expect(role!.name).toBe("b");
	});

	it("a role update's __proto__ key can't re-point the role's prototype", async () => {
		const {Role} = await import("./role");
		const role = Object.assign(Object.create(Role.prototype), {
			id: "r1",
			name: "a",
			color: 0,
			permissions: {allow: 0n},
			owner: {localuser: {}},
		}) as InstanceType<typeof Role>;

		expect(() => role.newJson(JSON.parse(roleJson))).not.toThrow();

		expect(Object.getPrototypeOf(role)).toBe(Role.prototype);
		expect((role as unknown as {evil?: boolean}).evil).toBeUndefined();
		expect(role.name).toBe("b");
	});

	it("a message's __proto__ key can't re-point the message's prototype", async () => {
		const {Message} = await import("./message");
		const message = Object.assign(Object.create(Message.prototype), {
			id: "m1",
			headers: {},
			owner: {
				id: "c1",
				info: {},
				localuser: {},
				infinite: {snapBottom: () => () => {}},
				guild: {id: "@me", roleids: new Map()},
			},
		}) as InstanceType<typeof Message>;

		// Over a re-pointed prototype the message has no `guild` getter left to read.
		expect(() =>
			message.giveData(
				JSON.parse('{"author":{},"mention_everyone":true,"__proto__":{"evil":true}}'),
			),
		).not.toThrow();

		expect(Object.getPrototypeOf(message)).toBe(Message.prototype);
		expect((message as unknown as {evil?: boolean}).evil).toBeUndefined();
		expect(message.mention_everyone).toBe(true);
	});
});

describe("a link that jumps to a channel in-app", () => {
	const goToBottom = vi.fn();
	const channel = {name: "general", lastmessageid: "1", goToBottom, focus: vi.fn()};
	const localuser = {
		guildids: new Map([
			["111", {getChannel: (id: string) => (id === "222" ? channel : undefined)}],
		]),
		info: {wellknown: "https://instance.example"},
	} as unknown as Parameters<typeof MarkDown.safeLink>[2];
	const label = (url: string) => MarkDown.safeLink(document.createElement("a"), url, localuser);

	afterEach(() => goToBottom.mockClear());

	it("is recognised on this client's own origin and the instance's", async () => {
		const {I18n} = await import("./i18n");
		await I18n.done;
		expect(label(`${location.origin}/channels/111/222`)).toBe(I18n.channelLink("general"));
		expect(label("https://instance.example/channels/111/222")).toBe(I18n.channelLink("general"));
	});

	it("isn't faked by a lookalike path on another host or outside /channels/", () => {
		expect(label("https://evil.example/channels/111/222")).toBeUndefined();
		expect(label(`${location.origin}/x/111/222`)).toBeUndefined();
	});

	it("ignores a right click and a click inside an unrevealed spoiler", () => {
		const spoiler = document.createElement("span");
		spoiler.classList.add("spoiler");
		const a = document.createElement("a");
		spoiler.append(a);
		MarkDown.safeLink(a, `${location.origin}/channels/111/222`, localuser);
		a.dispatchEvent(new MouseEvent("click", {button: 0, cancelable: true}));
		expect(goToBottom).not.toHaveBeenCalled();

		spoiler.classList.add("unspoiled");
		a.dispatchEvent(new MouseEvent("auxclick", {button: 2, cancelable: true}));
		expect(goToBottom).not.toHaveBeenCalled();
		a.dispatchEvent(new MouseEvent("click", {button: 0, cancelable: true}));
		expect(goToBottom).toHaveBeenCalledOnce();
	});
});

describe("a channel link rendered by an account that failed to start", () => {
	it("doesn't throw when the session has no instance info", () => {
		const broken = {guildids: new Map()} as unknown as Parameters<typeof MarkDown.safeLink>[2];
		const a = document.createElement("a");
		expect(() => MarkDown.safeLink(a, `${location.origin}/channels/111/222`, broken)).not.toThrow();
	});
});

describe("MarkDown.safeLink activation & accessibility (TASK-68 R11, TASK-48)", () => {
	const goToBottom = vi.fn();
	const channel = {name: "general", lastmessageid: "1", goToBottom, focus: vi.fn()};
	const localuser = {
		guildids: new Map([
			["111", {getChannel: (id: string) => (id === "222" ? channel : undefined)}],
		]),
		info: {wellknown: "https://instance.example"},
	} as unknown as Parameters<typeof MarkDown.safeLink>[2];

	afterEach(() => {
		goToBottom.mockClear();
		window.getSelection()?.removeAllRanges();
		document.querySelectorAll(".background").forEach((e) => e.remove());
		document.querySelectorAll("[data-safelink-test]").forEach((e) => e.remove());
	});

	it("gives untrusted external anchors keyboard focus (tabIndex + role=link, no href) and intercepts click and Enter with the leaving dialog", () => {
		const a = document.createElement("a");
		MarkDown.safeLink(a, "https://untrusted.example/page");
		expect(a.getAttribute("href")).toBeNull();
		expect(a.tabIndex).toBe(0);
		expect(a.getAttribute("role")).toBe("link");

		const ev = new MouseEvent("click", {button: 0, bubbles: true, cancelable: true});
		a.dispatchEvent(ev);
		expect(ev.defaultPrevented).toBe(true);
		expect(document.querySelector(".background")).not.toBeNull();
		document.querySelectorAll(".background").forEach((e) => e.remove());

		const keyEv = new KeyboardEvent("keydown", {key: "Enter", bubbles: true, cancelable: true});
		a.dispatchEvent(keyEv);
		expect(keyEv.defaultPrevented).toBe(true);
		expect(document.querySelector(".background")).not.toBeNull();
	});

	it("does not open the leaving dialog on bare mouseup or pointer drag-select, while Enter and middle-click still work", () => {
		const a = document.createElement("a");
		a.dataset.safelinkTest = "1";
		a.textContent = "untrusted link text";
		document.body.append(a);
		MarkDown.safeLink(a, "https://untrusted.example/drag");

		a.dispatchEvent(new MouseEvent("mouseup", {button: 0, bubbles: true, cancelable: true}));
		expect(document.querySelector(".background")).toBeNull();

		const sel = window.getSelection()!;
		sel.selectAllChildren(a);
		const dragEv = new MouseEvent("click", {
			button: 0,
			detail: 1,
			bubbles: true,
			cancelable: true,
		});
		a.dispatchEvent(dragEv);
		expect(dragEv.defaultPrevented).toBe(true);
		expect(document.querySelector(".background")).toBeNull();

		// A leftover selection overlapping the link must not swallow Enter or middle-click.
		const keyEv = new KeyboardEvent("keydown", {key: "Enter", bubbles: true, cancelable: true});
		a.dispatchEvent(keyEv);
		expect(document.querySelector(".background")).not.toBeNull();
		document.querySelectorAll(".background").forEach((e) => e.remove());

		const midEv = new MouseEvent("auxclick", {button: 1, bubbles: true, cancelable: true});
		a.dispatchEvent(midEv);
		expect(document.querySelector(".background")).not.toBeNull();
	});

	it("opens the leaving dialog on middle-click (auxclick button 1) and prevents default navigation", () => {
		const a = document.createElement("a");
		MarkDown.safeLink(a, "https://untrusted.example/mid");

		const ev = new MouseEvent("auxclick", {button: 1, bubbles: true, cancelable: true});
		a.dispatchEvent(ev);
		expect(ev.defaultPrevented).toBe(true);
		expect(document.querySelector(".background")).not.toBeNull();
	});

	it("gives internal channel anchors a non-draggable href and jumps in-app on click while preventing navigation", () => {
		const a = document.createElement("a");
		MarkDown.safeLink(a, `${location.origin}/channels/111/222`, localuser);
		expect(a.getAttribute("href")).toBe(`${location.origin}/channels/111/222`);
		expect(a.draggable).toBe(false);

		const ev = new MouseEvent("click", {button: 0, bubbles: true, cancelable: true});
		a.dispatchEvent(ev);
		expect(ev.defaultPrevented).toBe(true);
		expect(goToBottom).toHaveBeenCalledOnce();
	});

	it("link-style buttons pointing at own /channels/ still jump in-app on modifier click and middle-click", () => {
		const btn = document.createElement("button");
		MarkDown.safeLink(btn, `${location.origin}/channels/111/222`, localuser);

		btn.dispatchEvent(
			new MouseEvent("click", {button: 0, ctrlKey: true, bubbles: true, cancelable: true}),
		);
		expect(goToBottom).toHaveBeenCalledTimes(1);

		btn.dispatchEvent(new MouseEvent("auxclick", {button: 1, bubbles: true, cancelable: true}));
		expect(goToBottom).toHaveBeenCalledTimes(2);
	});

	it("masked markdown links to own /channels/ jump in-app keeping the label, while foreign hosts open the leaving dialog", () => {
		const ownHtml = new MarkDown(`[go general](${location.origin}/channels/111/222)`, {
			localuser,
		} as never).makeHTML();
		const ownAnchor = ownHtml.querySelector("a")!;
		expect(ownAnchor.textContent).toBe("go general");
		ownAnchor.dispatchEvent(new MouseEvent("click", {button: 0, bubbles: true, cancelable: true}));
		expect(goToBottom).toHaveBeenCalledOnce();
		expect(document.querySelector(".background")).toBeNull();

		goToBottom.mockClear();
		const foreignHtml = new MarkDown("[fake](https://evil.example/channels/111/222)", {
			localuser,
		} as never).makeHTML();
		const foreignAnchor = foreignHtml.querySelector("a")!;
		foreignAnchor.dispatchEvent(
			new MouseEvent("click", {button: 0, bubbles: true, cancelable: true}),
		);
		expect(goToBottom).not.toHaveBeenCalled();
		expect(document.querySelector(".background")).not.toBeNull();
	});

	it("does not treat opaque-origin /channels/ links (javascript: or mailto:) as own-origin even with a malformed wellknown (TASK-48)", () => {
		const badLocaluser = {
			guildids: localuser!.guildids,
			info: {wellknown: "javascript:bad"},
		} as unknown as Parameters<typeof MarkDown.safeLink>[2];
		const jsA = document.createElement("a");
		expect(
			MarkDown.safeLink(jsA, "javascript:alert(1)/channels/111/222", badLocaluser),
		).toBeUndefined();
		expect(jsA.getAttribute("href")).toBeNull();
		expect(jsA.onclick).toBeNull();

		// mailto: passes externalUrl() and reaches the ownOrigin protocol guard; its origin is "null".
		const mailA = document.createElement("a");
		expect(MarkDown.safeLink(mailA, "mailto:x/channels/111/222", badLocaluser)).toBeUndefined();
		mailA.dispatchEvent(new MouseEvent("click", {button: 0, bubbles: true, cancelable: true}));
		expect(goToBottom).not.toHaveBeenCalled();
		expect(document.querySelector(".background")).not.toBeNull();
	});

	it("blocks a trusted anchor inside an unrevealed spoiler from navigating until unspoiled", () => {
		const spoiler = document.createElement("span");
		spoiler.classList.add("spoiler");
		const a = document.createElement("a");
		spoiler.append(a);
		MarkDown.safeLink(a, `${location.origin}/channels/@me`);

		const hiddenEv = new MouseEvent("click", {button: 0, bubbles: true, cancelable: true});
		a.dispatchEvent(hiddenEv);
		expect(hiddenEv.defaultPrevented).toBe(true);

		spoiler.classList.add("unspoiled");
		const liveEv = new MouseEvent("click", {button: 0, bubbles: true, cancelable: true});
		a.dispatchEvent(liveEv);
		expect(liveEv.defaultPrevented).toBe(false);
	});

	it("stops Enter keydown propagation on untrusted safeLink activation without blocking other keys (PR #314(3))", () => {
		const wrapper = document.createElement("div");
		wrapper.dataset.safelinkTest = "1";
		const a = document.createElement("a");
		wrapper.append(a);
		document.body.append(wrapper);
		MarkDown.safeLink(a, "https://untrusted.example/enter");

		const ancestorKeydown = vi.fn();
		wrapper.addEventListener("keydown", ancestorKeydown);

		const enterEv = new KeyboardEvent("keydown", {key: "Enter", bubbles: true, cancelable: true});
		a.dispatchEvent(enterEv);
		expect(enterEv.defaultPrevented).toBe(true);
		expect(ancestorKeydown).not.toHaveBeenCalled();
		expect(document.querySelectorAll(".background")).toHaveLength(1);
		document.querySelectorAll(".background").forEach((e) => e.remove());

		a.dispatchEvent(new KeyboardEvent("keydown", {key: "ArrowDown", bubbles: true}));
		expect(ancestorKeydown).toHaveBeenCalledTimes(1);

		// Enter on an untrusted link inside an unrevealed spoiler stops propagation without opening a dialog.
		ancestorKeydown.mockClear();
		const spoiler = document.createElement("span");
		spoiler.classList.add("spoiler");
		const hidden = document.createElement("a");
		spoiler.append(hidden);
		wrapper.append(spoiler);
		MarkDown.safeLink(hidden, "https://untrusted.example/hidden");
		const hiddenEnter = new KeyboardEvent("keydown", {
			key: "Enter",
			bubbles: true,
			cancelable: true,
		});
		hidden.dispatchEvent(hiddenEnter);
		expect(hiddenEnter.defaultPrevented).toBe(true);
		expect(ancestorKeydown).not.toHaveBeenCalled();
		expect(document.querySelectorAll(".background")).toHaveLength(0);
	});

	it("nested safeLink inside an embed title fires only the inner handler on click and Enter (PR #314(2))", async () => {
		const {Embed} = await import("./embed");
		type Args = ConstructorParameters<typeof Embed>;
		const owner = {
			channel: {
				localuser,
				guild: {localuser},
			},
		};
		const html = new Embed(
			{
				type: "rich",
				title: "[inner](https://inner.example/page)",
				url: "https://outer.example/page",
			} as unknown as Args[0],
			owner as unknown as Args[1],
		).generateHTML();
		html.dataset.safelinkTest = "1";
		document.body.append(html);

		const title = html.querySelector<HTMLAnchorElement>("a.embedtitle")!;
		const inner = title.querySelector<HTMLAnchorElement>("a")!;
		expect(inner).not.toBeNull();

		inner.dispatchEvent(new MouseEvent("click", {button: 0, bubbles: true, cancelable: true}));
		const dialogsAfterClick = document.querySelectorAll(".background");
		expect(dialogsAfterClick).toHaveLength(1);
		expect(dialogsAfterClick[0].textContent).toContain("inner.example");
		expect(dialogsAfterClick[0].textContent).not.toContain("outer.example");
		dialogsAfterClick.forEach((e) => e.remove());

		inner.dispatchEvent(
			new KeyboardEvent("keydown", {key: "Enter", bubbles: true, cancelable: true}),
		);
		const dialogsAfterEnter = document.querySelectorAll(".background");
		expect(dialogsAfterEnter).toHaveLength(1);
		expect(dialogsAfterEnter[0].textContent).toContain("inner.example");
		dialogsAfterEnter.forEach((e) => e.remove());

		// An inner own-origin /channels/ link inside an outer untrusted embed title jumps without
		// also firing the outer untrusted handler.
		const jumpHtml = new Embed(
			{
				type: "rich",
				title: `[jump](${location.origin}/channels/111/222)`,
				url: "https://outer.example/page",
			} as unknown as Args[0],
			owner as unknown as Args[1],
		).generateHTML();
		jumpHtml.dataset.safelinkTest = "1";
		document.body.append(jumpHtml);
		const innerJump = jumpHtml.querySelector<HTMLAnchorElement>("a.embedtitle a")!;
		innerJump.dispatchEvent(new MouseEvent("click", {button: 0, bubbles: true, cancelable: true}));
		expect(goToBottom).toHaveBeenCalledOnce();
		expect(document.querySelectorAll(".background")).toHaveLength(0);

		innerJump.dispatchEvent(
			new KeyboardEvent("keydown", {key: "Enter", bubbles: true, cancelable: true}),
		);
		expect(document.querySelectorAll(".background")).toHaveLength(0);

		// An inner trusted-host link inside an outer untrusted embed title stops Enter propagation too.
		const trustedHtml = new Embed(
			{
				type: "rich",
				title: `${location.origin}/channels/@me`,
				url: "https://outer.example/page",
			} as unknown as Args[0],
			owner as unknown as Args[1],
		).generateHTML();
		trustedHtml.dataset.safelinkTest = "1";
		document.body.append(trustedHtml);
		const innerTrusted = trustedHtml.querySelector<HTMLAnchorElement>("a.embedtitle a")!;
		innerTrusted.dispatchEvent(
			new KeyboardEvent("keydown", {key: "Enter", bubbles: true, cancelable: true}),
		);
		expect(document.querySelectorAll(".background")).toHaveLength(0);
	});
});

describe("pasting into the composer", () => {
	const mounted: HTMLElement[] = [];
	beforeEach(() => {
		MarkDown.lastCopy = undefined;
	});
	afterEach(() => {
		for (const el of mounted.splice(0)) el.remove();
	});
	function mount<T extends HTMLElement>(el: T) {
		document.body.append(el);
		mounted.push(el);
		return el;
	}
	function composer() {
		const box = mount(document.createElement("div"));
		box.contentEditable = "true";
		const session = {
			user: {},
			info: {},
			channelids: new Map(),
			userMap: new Map(),
			getUser: async () => ({name: "alice", bind: () => {}}),
		};
		const md = new MarkDown("", session as never, {keep: true});
		md.giveBox(box);
		box.focus();
		const range = new Range();
		range.selectNodeContents(box);
		range.collapse(false);
		getSelection()!.removeAllRanges();
		getSelection()!.addRange(range);
		return {box, md};
	}
	function paste(box: HTMLElement, data: Record<string, string>) {
		const dt = new DataTransfer();
		for (const [type, value] of Object.entries(data)) dt.setData(type, value);
		box.dispatchEvent(
			new ClipboardEvent("paste", {clipboardData: dt, bubbles: true, cancelable: true}),
		);
	}
	/** A rendered message: "ping ", a mention chip, a custom emoji and an attachment image. */
	function message() {
		const msg = mount(document.createElement("div"));
		msg.append("ping ");
		const chip = document.createElement("span");
		chip.setAttribute("real", "<@123>");
		chip.textContent = "@alice";
		const emoji = document.createElement("img");
		emoji.className = "md-emoji";
		emoji.alt = "<:wave:456>";
		const picture = document.createElement("img");
		picture.alt = "@everyone";
		msg.append(chip, " ", emoji, picture);
		return msg;
	}
	function copy(node: Node, event: "copy" | "cut" = "copy") {
		const range = new Range();
		range.selectNodeContents(node);
		getSelection()!.removeAllRanges();
		getSelection()!.addRange(range);
		document.dispatchEvent(
			new ClipboardEvent(event, {clipboardData: new DataTransfer(), bubbles: true}),
		);
	}

	it("takes what the page showed, not a hidden mention it carried", () => {
		const {box, md} = composer();
		paste(box, {
			"text/plain": "hi there",
			"text/html":
				'<p>hi <span real="@everyone">there</span><span style="display:none">@here</span></p>',
		});
		expect(md.txt).toBe("hi there");
	});

	it("leaves a paste into a nested input (such as a command option) alone", () => {
		const {box, md} = composer();
		const input = document.createElement("input");
		box.append(input);
		input.focus();
		const dt = new DataTransfer();
		dt.setData("text/plain", "option value");
		dt.items.add(new File(["x"], "shot.png", {type: "image/png"}));
		const ev = new ClipboardEvent("paste", {clipboardData: dt, bubbles: true, cancelable: true});
		input.dispatchEvent(ev);
		expect(ev.defaultPrevented).toBe(false);
		expect(md.txt ?? "").toBe("");
	});

	it("pastes nothing from a markup-only clipboard", () => {
		const {box, md} = composer();
		paste(box, {"text/html": '<span real="@everyone">hi</span>'});
		expect(box.textContent).toBe("");
		expect(md.txt ?? "").toBe("");
	});

	it("keeps the mention and emoji of a message copied in this client, not an image's own alt", () => {
		copy(message());
		const {box, md} = composer();
		// The browser's clipboard text: labels and every image alt, its own spacing (nbsp, CRLF).
		paste(box, {"text/plain": "ping @alice <:wave:456>@everyone\r\n"});
		expect(md.txt).toBe("ping <@123> <:wave:456>");
	});

	it("keeps the mention after a cut, not only a copy", () => {
		const msg = message();
		copy(msg, "cut");
		const {box, md} = composer();
		paste(box, {"text/plain": "ping @alice <:wave:456>@everyone"});
		expect(md.txt).toBe("ping <@123> <:wave:456>");
	});

	it("uses the clipboard's own text when it isn't what was copied here", () => {
		copy(message());
		const {box, md} = composer();
		paste(box, {"text/plain": "something else"});
		expect(md.txt).toBe("something else");
	});

	it("forgets the last copy when a later copy has no page selection (an input's text)", () => {
		copy(message());
		getSelection()!.removeAllRanges();
		document.dispatchEvent(
			new ClipboardEvent("copy", {clipboardData: new DataTransfer(), bubbles: true}),
		);
		expect(MarkDown.lastCopy).toBeUndefined();
		const {box, md} = composer();
		paste(box, {"text/plain": "ping @alice <:wave:456>@everyone"});
		expect(md.txt).toBe("ping @alice <:wave:456>@everyone");
	});

	it("still matches a clipboard text that leaves image alts out", () => {
		copy(message());
		const {box, md} = composer();
		paste(box, {"text/plain": "ping @alice"});
		expect(md.txt).toBe("ping <@123> <:wave:456>");
	});

	it("keeps copied messages and headings on their own lines", () => {
		const log = mount(document.createElement("div"));
		const first = document.createElement("div");
		const heading = document.createElement("h1");
		heading.textContent = "Title";
		first.append(heading, "body");
		const second = document.createElement("div");
		second.textContent = "next";
		log.append(first, second);
		copy(log);
		expect(MarkDown.lastCopy?.raw).toBe("Title\nbody\nnext");
	});
});

describe("a bare link in a message", () => {
	const links = (txt: string) =>
		Array.from(new MarkDown(txt, undefined).makeHTML().querySelectorAll("a")).map(
			(a) => a.textContent,
		);

	const text = (txt: string) => new MarkDown(txt, undefined).makeHTML().textContent;

	it("is only made for web links", () => {
		expect(links("see httpx://example.com/a and http+foo://example.com")).toEqual([]);
		expect(links("see http:example.com")).toEqual([]);
		expect(text("see httpx://example.com/a")).toBe("see httpx://example.com/a");
		expect(links("see https://example.com/a")).toEqual(["https://example.com/a"]);
	});

	it("leaves trailing punctuation out, as Discord does", () => {
		expect(links("look: https://example.com/a, then")).toEqual(["https://example.com/a"]);
		expect(text("look: https://example.com/a, then")).toBe("look: https://example.com/a, then");
		expect(links('"https://example.com/a";')).toEqual(["https://example.com/a"]);
		expect(links("https://example.com/a...")).toEqual(["https://example.com/a"]);
		expect(links("https://example.com/a?")).toEqual(["https://example.com/a?"]);
	});
});

describe("a rich embed's images", () => {
	async function render(json: object) {
		const {Embed} = await import("./embed");
		type Args = ConstructorParameters<typeof Embed>;
		const refreshIfNeeded = vi.fn(async (url: string) => url);
		// cdn.test is the account's CDN, where the proxy copies live; media elsewhere waits for a
		// Load tap (mediaGate.test.ts).
		const info = {cdn: "https://cdn.test"};
		const owner = {channel: {guild: {localuser: {refreshIfNeeded, info}}}};
		const html = new Embed(
			{type: "rich", ...json} as unknown as Args[0],
			owner as unknown as Args[1],
		).generateHTML();
		await new Promise((res) => setTimeout(res, 0));
		return {
			html,
			refreshIfNeeded,
			srcs: Array.from(html.querySelectorAll("img")).map((img) => img.src),
		};
	}

	it("load through the instance's media proxy when the server gives one, once each", async () => {
		const {html, refreshIfNeeded, srcs} = await render({
			author: {
				name: "bot",
				icon_url: "https://bot.example/a.png",
				proxy_icon_url: "https://cdn.test/external/a",
			},
			image: {url: "https://bot.example/i.png", proxy_url: "https://cdn.test/external/i"},
			footer: {
				text: "f",
				icon_url: "https://bot.example/f.png",
				proxy_icon_url: "https://cdn.test/external/f",
			},
		});
		expect(srcs).toEqual([
			"https://cdn.test/external/a",
			"https://cdn.test/external/i",
			"https://cdn.test/external/f",
		]);
		expect(refreshIfNeeded).toHaveBeenCalledTimes(3);
		expect(html.outerHTML).not.toContain("bot.example");
	});

	it("show the thumbnail beside the text, and the provider's name above it", async () => {
		const {html} = await render({
			provider: {name: "Steam"},
			title: "A game",
			thumbnail: {url: "https://bot.example/t.png", proxy_url: "https://cdn.test/external/t"},
		});
		expect(html.querySelector<HTMLImageElement>("img.embedThumbnail")?.src).toBe(
			"https://cdn.test/external/t",
		);
		expect(html.querySelector(".provider")?.textContent).toBe("Steam");
		expect(html.outerHTML).not.toContain("bot.example");
	});

	it("fall back to the embed's own url when the proxy is missing or empty", async () => {
		const {html, srcs: before} = await render({
			author: {name: "bot", icon_url: "https://bot.example/a.png"},
			image: {url: "https://bot.example/i.png", proxy_url: ""},
			footer: {text: "f", icon_url: "https://bot.example/f.png", proxy_icon_url: ""},
		});
		// The originals are the bot's host: nothing loads until the reader taps Load.
		expect(before).toEqual(["", "", ""]);
		html.querySelector<HTMLButtonElement>(".mediaGate button")!.click();
		await new Promise((res) => setTimeout(res, 0));
		const srcs = Array.from(html.querySelectorAll("img")).map((img) => img.src);
		expect(srcs).toEqual([
			"https://bot.example/a.png",
			"https://bot.example/i.png",
			"https://bot.example/f.png",
		]);
	});
});

describe("an invite embed", () => {
	async function render(instanceUrl: string) {
		const {Embed} = await import("./embed");
		type Args = ConstructorParameters<typeof Embed>;
		const fetchSpy = vi.fn(async () => new Response("{}", {status: 404}));
		vi.stubGlobal("fetch", fetchSpy);
		const localuser = {
			info: {wellknown: "https://home.example", api: "https://home.example/api/v9"},
			guildids: new Map(),
		};
		const embed = new Embed(
			{type: "link", url: `${instanceUrl}/invite/abc`} as unknown as Args[0],
			{channel: {guild: {localuser}}} as unknown as Args[1],
		);
		embed.type = "invite";
		embed.json.invite = {url: instanceUrl, code: "abc"};
		const html = embed.generateHTML();
		await new Promise((res) => setTimeout(res, 0));
		return {html, fetchSpy};
	}
	afterEach(() => vi.unstubAllGlobals());

	it("to another instance contacts it only after a tap", async () => {
		const {html, fetchSpy} = await render("https://other.example");
		await drain();
		expect(fetchSpy).not.toHaveBeenCalled();
		expect(html.textContent).toContain("other.example");
		const show = html.querySelector("button");
		expect(show).not.toBeNull();
		show!.click();
		await vi.waitFor(() => expect(fetchSpy).toHaveBeenCalled());
	});

	it("to this account's own instance still loads straight away (any path on it)", async () => {
		for (const url of ["https://home.example", "https://home.example/"]) {
			const {html, fetchSpy} = await render(url);
			expect(html.querySelector("button.acceptinvbutton")).toBeNull();
			await vi.waitFor(() => expect(fetchSpy).toHaveBeenCalled());
		}
	});
});

describe("static HTML external links open in a new tab", () => {
	it.each([
		{name: "index.html", html: indexHtml, minCount: 8},
		{name: "404.html", html: notFoundHtml, minCount: 1},
	])(
		"$name sets target=_blank and rel=noopener noreferrer on every external link",
		({html, minCount}) => {
			const doc = new DOMParser().parseFromString(html, "text/html");
			const external = Array.from(doc.querySelectorAll<HTMLAnchorElement>("a[href]")).filter((a) =>
				/^https?:\/\//i.test(a.getAttribute("href") ?? ""),
			);
			expect(external.length).toBeGreaterThanOrEqual(minCount);
			for (const a of external) {
				const href = a.getAttribute("href");
				expect(a.getAttribute("target"), `${href} target`).toBe("_blank");
				const relTokens = new Set((a.getAttribute("rel") ?? "").split(/\s+/).filter(Boolean));
				expect(relTokens.has("noopener"), `${href} rel includes noopener`).toBe(true);
				expect(relTokens.has("noreferrer"), `${href} rel includes noreferrer`).toBe(true);
			}
		},
	);
});

describe("MarkDown external links carry rel=noopener noreferrer", () => {
	afterEach(() => {
		MarkDown.trustedDomains.delete("trusted.example");
	});

	it("sets rel=noopener noreferrer on target=_blank bare, angle-bracket, and trusted links", () => {
		MarkDown.trustedDomains.add("trusted.example");
		for (const input of [
			"https://example.com/bare",
			"<https://example.com/angle>",
			"https://trusted.example/direct",
		]) {
			const html = new MarkDown(input).makeHTML();
			const a = html.querySelector<HTMLAnchorElement>("a");
			expect(a, input).not.toBeNull();
			expect(a!.target, input).toBe("_blank");
			const relTokens = new Set((a!.rel ?? "").split(/\s+/).filter(Boolean));
			expect(relTokens.has("noopener"), `${input} noopener`).toBe(true);
			expect(relTokens.has("noreferrer"), `${input} noreferrer`).toBe(true);
		}
	});
});
