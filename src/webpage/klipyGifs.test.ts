import {afterEach, describe, expect, it, vi} from "vitest";

// ./localuser loads before anything else that pulls the app graph (CLAUDE.md).
const {Localuser} = await import("./localuser");
const {Embed} = await import("./embed");
const {File} = await import("./file");
const {I18n} = await import("./i18n");
const {fetchKlipyCategories, fetchKlipySearch, fetchKlipyTrending, isKlipyMediaUrl} =
	await import("./utils/klipy");
const {Contextmenu} = await import("./contextmenu");
await I18n.done;

const API = "https://instance.example/api/v9";
const CDN = "https://cdn.instance.example";
const KLIPY_KEY_URL = "https://instance.example/_spacebar/api/v1/integrations/gif/klipy";

afterEach(() => {
	vi.restoreAllMocks();
	document.querySelector(".gifmenu")?.remove();
	document.body.replaceChildren();
});

function makePickerUser(opts?: {
	providers?: string[];
	sendMessage?: ReturnType<typeof vi.fn>;
	userId?: string;
	guildId?: string;
	channelId?: string;
}) {
	const sendMessage = opts?.sendMessage ?? vi.fn();
	const user = Object.assign(Object.create(Localuser.prototype), {
		user: {id: opts?.userId ?? "user-secret-999"},
		gifProviders: opts?.providers ?? ["klipy"],
		info: {api: API, cdn: CDN},
		headers: {Authorization: "Bearer super-secret-token"},
		favorites: {
			favoriteGifs: () => [],
			hasGif: () => false,
			favoriteGif: vi.fn(),
			unfavoriteGif: vi.fn(),
		},
		channelfocus: {
			id: opts?.channelId ?? "chan-secret-777",
			guild: {id: opts?.guildId ?? "guild-secret-888"},
			replyingto: null,
			sendMessage,
		},
		refreshIfNeeded: vi.fn(async (url: string) => url),
	}) as InstanceType<typeof Localuser>;
	return {user, sendMessage};
}

function klipyCategoriesBody() {
	return {
		result: true,
		data: {
			locale: "en",
			categories: [
				{
					category: "Happy",
					query: "happy dance",
					preview_url: "https://static.klipy.com/ii/cat/happy.gif",
				},
				{
					category: "Cats",
					query: "cats",
					preview_url: "https://static1.klipy.com/ii/cat/cats.gif",
				},
			],
		},
	};
}

function klipyItemsBody(items: {title: string; hd: string; md?: string; w?: number; h?: number}[]) {
	return {
		result: true,
		data: {
			data: items.map((item, i) => ({
				id: 1000 + i,
				slug: `slug-${i}`,
				title: item.title,
				file: {
					hd: {
						gif: {
							url: item.hd,
							width: item.w ?? 400,
							height: item.h ?? 300,
							size: 500000,
						},
					},
					...(item.md
						? {
								md: {
									gif: {
										url: item.md,
										width: item.w ?? 200,
										height: item.h ?? 150,
										size: 200000,
									},
								},
							}
						: {}),
				},
			})),
		},
	};
}

describe("TASK-391: direct browser KLIPY GIF picker", () => {
	it("fetches key from server, queries api.klipy.com directly without identifiers or share trigger, preserves order and says 'Search KLIPY'", async () => {
		const calls: {url: string; init?: RequestInit}[] = [];
		vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
			const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
			calls.push({url, init});
			if (url === KLIPY_KEY_URL) {
				return Response.json({api_key: "klipy-live-key"});
			}
			if (url.startsWith("https://api.klipy.com/api/v1/klipy-live-key/gifs/categories")) {
				return Response.json(klipyCategoriesBody());
			}
			if (url.startsWith("https://api.klipy.com/api/v1/klipy-live-key/gifs/trending")) {
				return Response.json(
					klipyItemsBody([
						{
							title: "Trend One",
							hd: "https://static.klipy.com/ii/trend1-hd.gif",
							md: "https://static.klipy.com/ii/trend1-md.gif",
						},
					]),
				);
			}
			if (url.startsWith("https://api.klipy.com/api/v1/klipy-live-key/gifs/search")) {
				return Response.json(
					klipyItemsBody([
						{
							title: "Zebra First",
							hd: "https://static2.klipy.com/ii/z1-hd.gif",
							md: "https://static2.klipy.com/ii/z1-md.gif",
						},
						{
							title: "Alpha Second",
							hd: "https://static1.klipy.com/ii/a2-hd.gif",
							md: "https://static1.klipy.com/ii/a2-md.gif",
						},
					]),
				);
			}
			return new Response("unexpected: " + url, {status: 500});
		});

		const {user, sendMessage} = makePickerUser();
		await user.makeGifBox(new DOMRect(0, 300, 30, 30));

		const search = document.querySelector<HTMLInputElement>(".searchGifBar")!;
		expect(search).not.toBeNull();
		// KLIPY attribution requirement: exact "Search KLIPY" placeholder.
		expect(search.placeholder).toBe("Search KLIPY");

		// Server key route got Authorization; KLIPY API requests got NO Authorization, NO credentials, NO identifiers.
		const keyCalls = calls.filter((c) => c.url === KLIPY_KEY_URL);
		expect(keyCalls).toHaveLength(1);
		expect(new Headers(keyCalls[0].init?.headers).get("Authorization")).toBe(
			"Bearer super-secret-token",
		);

		// Click the first category ("Happy", query "happy dance") to trigger search immediately.
		const tiles = [...document.querySelectorAll<HTMLElement>(".gifPreviewBox")];
		const happyTile = tiles.find((t) => t.textContent?.includes("Happy"));
		expect(happyTile).toBeDefined();
		happyTile!.click();

		await vi.waitFor(() => expect(document.querySelectorAll(".gifBox").length).toBe(2));
		const rendered = [...document.querySelectorAll<HTMLImageElement>(".gifBox img")];
		// Preserves KLIPY's exact order and unchanged media URLs.
		expect(rendered.map((img) => img.alt)).toEqual(["Zebra First", "Alpha Second"]);
		expect(rendered.map((img) => img.src)).toEqual([
			"https://static2.klipy.com/ii/z1-md.gif",
			"https://static1.klipy.com/ii/a2-md.gif",
		]);

		// Picking a GIF sends its unchanged KLIPY .gif URL to chat and triggers NO KLIPY share call.
		document.querySelector<HTMLElement>(".gifBox")!.click();
		expect(sendMessage).toHaveBeenCalledWith(
			"https://static2.klipy.com/ii/z1-hd.gif",
			expect.objectContaining({embeds: [], attachments: [], sticker_ids: []}),
		);

		const klipyCalls = calls.filter((c) => c.url.startsWith("https://api.klipy.com/"));
		expect(klipyCalls.length).toBe(3); // categories, trending, search — NO share trigger!
		for (const call of klipyCalls) {
			const parsed = new URL(call.url);
			expect(parsed.pathname).not.toContain("/share");
			expect(parsed.searchParams.has("customer_id")).toBe(false);
			expect(call.url).not.toContain("user-secret-999");
			expect(call.url).not.toContain("guild-secret-888");
			expect(call.url).not.toContain("chan-secret-777");
			expect(new Headers(call.init?.headers).get("Authorization")).toBeNull();
			expect(call.init?.credentials).toBe("omit");
			expect(call.init?.redirect).toBe("error");
		}
		// Never called server /gifs/trending or /gifs/search for KLIPY.
		expect(calls.some((c) => c.url.includes("/api/v9/gifs/"))).toBe(false);
	});

	it("shows 'GIFs are unavailable.' when the server returns 404 for the KLIPY key and makes no KLIPY request", async () => {
		const calls: string[] = [];
		vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
			const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
			calls.push(url);
			if (url === KLIPY_KEY_URL) return new Response(null, {status: 404});
			return new Response("unexpected", {status: 500});
		});

		const {user} = makePickerUser();
		await user.makeGifBox(new DOMRect(0, 300, 30, 30));

		const menu = document.querySelector<HTMLElement>(".gifmenu")!;
		expect(menu).not.toBeNull();
		expect(menu.textContent).toContain("GIFs are unavailable.");
		expect(calls).toEqual([KLIPY_KEY_URL]);
	});

	it("shows 'GIFs are unavailable.' when KLIPY is down, while keeping other provider tabs usable", async () => {
		vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
			const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
			if (url === KLIPY_KEY_URL) return Response.json({api_key: "k1"});
			if (url.startsWith("https://api.klipy.com/")) return new Response(null, {status: 503});
			if (url.includes("/api/v9/gifs/trending")) {
				return Response.json({categories: [{name: "TenorCat", src: `${CDN}/t.gif`}], gifs: []});
			}
			return new Response("unexpected", {status: 500});
		});

		const {user} = makePickerUser({providers: ["klipy", "tenor"]});
		await user.makeGifBox(new DOMRect(0, 300, 30, 30));

		const menu = document.querySelector<HTMLElement>(".gifmenu")!;
		expect(menu.textContent).toContain("GIFs are unavailable.");
		const tabs = [...menu.querySelectorAll<HTMLButtonElement>(".gifProviderTabs button")];
		expect(tabs.map((t) => t.textContent)).toEqual(["klipy", "tenor"]);
		tabs[1].click();
		await vi.waitFor(() => expect(menu.textContent).toContain("TenorCat"));
	});

	it("opens Trending GIFs in KLIPY's exact order and shows 'GIFs are unavailable.' if search fails mid-session", async () => {
		vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
			const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
			if (url === KLIPY_KEY_URL) return Response.json({api_key: "k2"});
			if (url.startsWith("https://api.klipy.com/api/v1/k2/gifs/categories")) {
				return Response.json(klipyCategoriesBody());
			}
			if (url.startsWith("https://api.klipy.com/api/v1/k2/gifs/trending")) {
				return Response.json(
					klipyItemsBody([
						{
							title: "First Trend",
							hd: "https://static.klipy.com/ii/t1-hd.gif",
							md: "https://static.klipy.com/ii/t1-md.gif",
						},
						{
							title: "Second Trend",
							hd: "https://static1.klipy.com/ii/t2-hd.gif",
							md: "https://static1.klipy.com/ii/t2-md.gif",
						},
					]),
				);
			}
			if (url.startsWith("https://api.klipy.com/api/v1/k2/gifs/search")) {
				return new Response(null, {status: 503});
			}
			return new Response("unexpected", {status: 500});
		});

		const {user} = makePickerUser();
		await user.makeGifBox(new DOMRect(0, 300, 30, 30));

		const tiles = [...document.querySelectorAll<HTMLElement>(".gifPreviewBox")];
		const trendingTile = tiles.find((t) => t.textContent?.includes("Trending"));
		expect(trendingTile).toBeDefined();
		trendingTile!.click();
		await vi.waitFor(() => expect(document.querySelectorAll(".gifBox").length).toBe(2));
		expect(
			[...document.querySelectorAll<HTMLImageElement>(".gifBox img")].map((i) => i.alt),
		).toEqual(["First Trend", "Second Trend"]);

		// Go back and click a category to trigger a failing search: shows unavailable without removing search bar.
		document.querySelector<HTMLElement>(".gifmenu .svg-leftArrow")!.click();
		const happyTile = [...document.querySelectorAll<HTMLElement>(".gifPreviewBox")].find((t) =>
			t.textContent?.includes("Happy"),
		);
		happyTile!.click();
		await vi.waitFor(() =>
			expect(document.querySelector<HTMLElement>(".gifmenu")!.textContent).toContain(
				"GIFs are unavailable.",
			),
		);
		expect(document.querySelector(".searchGifBar")).not.toBeNull();
	});

	it("handles hostile or malformed KLIPY API bodies, rejects unsafe URLs/keys, and falls back variants and dimensions", async () => {
		expect(await fetchKlipySearch("..", "cats")).toBeNull();
		expect(await fetchKlipySearch("bad/key", "cats")).toBeNull();

		vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
			new Response("<html>bad gateway</html>", {status: 200}),
		);
		expect(await fetchKlipyTrending("good-key")).toBeNull();

		vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
			Response.json({result: false, data: {data: []}}),
		);
		expect(await fetchKlipyTrending("good-key")).toBeNull();

		vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
			Response.json({
				result: true,
				data: {
					categories: [
						{category: "NoQuery", preview_url: "https://static.klipy.com/ii/cat/nq.gif"},
						{category: "HttpBad", preview_url: "http://static.klipy.com/ii/cat/bad.gif"},
						{
							category: "NewlineBad",
							preview_url: "https://static.klipy.com/ii/cat/bad.gif\nInjected",
						},
					],
				},
			}),
		);
		expect(await fetchKlipyCategories("good-key")).toEqual([
			{name: "NoQuery", query: "NoQuery", src: "https://static.klipy.com/ii/cat/nq.gif"},
		]);

		vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
			Response.json({
				result: true,
				data: {
					data: [
						{
							title: "Fallback",
							file: {
								hd: {gif: {url: "http://static.klipy.com/insecure.gif", width: 0, height: -5}},
								sm: {
									gif: {url: "https://static1.klipy.com/ii/sm.gif", width: Number.NaN, height: 0},
								},
							},
						},
						{
							title: "Injected",
							file: {
								hd: {
									gif: {url: "https://static.klipy.com/ii/a.gif\nhello", width: 100, height: 100},
								},
							},
						},
					],
				},
			}),
		);
		expect(await fetchKlipySearch("good-key", "test")).toEqual([
			{
				title: "Fallback",
				src: "https://static1.klipy.com/ii/sm.gif",
				preview: "https://static1.klipy.com/ii/sm.gif",
				width: 196,
				height: 196,
			},
		]);
	});

	it("does not mix providers on tab switch while favorite refresh is pending and aborts search on menu close", async () => {
		let releaseRefresh!: (url: string) => void;
		const refreshPromise = new Promise<string>((r) => {
			releaseRefresh = r;
		});
		const calls: string[] = [];
		vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
			const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
			calls.push(url);
			if (url === KLIPY_KEY_URL) return Response.json({api_key: "k3"});
			if (url.startsWith("https://api.klipy.com/api/v1/k3/gifs/categories")) {
				return Response.json(klipyCategoriesBody());
			}
			if (url.startsWith("https://api.klipy.com/api/v1/k3/gifs/trending")) {
				return Response.json(klipyItemsBody([]));
			}
			if (url.includes("/api/v9/gifs/trending")) {
				return Response.json({
					categories: [{name: "OnlyTenor", src: `${CDN}/tenor.gif`}],
					gifs: [],
				});
			}
			return new Response("unexpected", {status: 500});
		});

		const {user} = makePickerUser({providers: ["klipy", "tenor"]});
		(user as unknown as {favorites: {favoriteGifs: () => unknown[]}}).favorites.favoriteGifs =
			() => [{src: `${CDN}/fav.gif`, width: 100, height: 100}];
		let refreshCalls = 0;
		user.refreshIfNeeded = vi.fn(async (url: string) => {
			refreshCalls++;
			return refreshCalls <= 2 ? refreshPromise : url;
		});

		const openPromise = user.makeGifBox(new DOMRect(0, 300, 30, 30));
		// Wait until klipy's populateGifbox is actually suspended on favorite refresh before switching.
		await vi.waitFor(() => expect(refreshCalls).toBe(2));
		document.querySelectorAll<HTMLButtonElement>(".gifProviderTabs button")[1].click();
		await vi.waitFor(() =>
			expect(document.querySelector<HTMLElement>(".gifmenu")!.textContent).toContain("OnlyTenor"),
		);
		releaseRefresh(`${CDN}/fav-refreshed.gif`);
		await openPromise;
		// KLIPY categories must NOT have leaked into the Tenor view.
		const menuText = document.querySelector<HTMLElement>(".gifmenu")!.textContent!;
		expect(menuText).toContain("OnlyTenor");
		expect(menuText).not.toContain("Happy");

		// Typing and closing via Contextmenu.declareMenu cancels the debounced search before it fires.
		const search = document.querySelector<HTMLInputElement>(".searchGifBar")!;
		search.value = "should-not-fire";
		search.dispatchEvent(new Event("input"));
		Contextmenu.declareMenu();
		await new Promise((r) => setTimeout(r, 400));
		expect(calls.some((u) => u.includes("/gifs/search"))).toBe(false);
	});
});

describe("TASK-391: KLIPY chat embeds auto-load without mediaGate or /imageproxy", () => {
	const owner = {
		channel: {
			guild: {
				localuser: {
					refreshIfNeeded: vi.fn(async (url: string) => url),
					info: {api: API, cdn: CDN},
				},
			},
		},
	};

	for (const host of ["static.klipy.com", "static1.klipy.com", "static2.klipy.com"]) {
		it(`auto-loads server KLIPY image embed on ${host} without Load prompt or /imageproxy`, async () => {
			const gifUrl = `https://${host}/ii/abc/cat.gif`;
			const embed = new Embed(
				{
					type: "image",
					url: gifUrl,
					thumbnail: {
						url: gifUrl,
						proxy_url: `${API}/imageproxy/sig/0x0/${host}/ii/abc/cat.gif`,
					},
				},
				owner as never,
			);
			expect(embed.replacesLinkText(gifUrl)).toBe(true);
			const el = embed.generateHTML();
			expect(el.querySelector(".mediaGate")).toBeNull();
			expect(el.matches(".mediaGate")).toBe(false);
			const img = el.querySelector<HTMLImageElement>("img")!;
			expect(img).not.toBeNull();
			await vi.waitFor(() => expect(img.src).toBe(gifUrl));
			expect(img.src).not.toContain("/imageproxy");
		});

		it(`auto-plays gifv embed on ${host} without Load prompt or /imageproxy`, () => {
			const videoUrl = `https://${host}/ii/abc/cat.mp4`;
			const posterUrl = `https://${host}/ii/abc/cat.png`;
			const embed = new Embed(
				{
					type: "gifv",
					url: "https://klipy.com/gifs/cat",
					video: {
						url: videoUrl,
						proxy_url: `${API}/imageproxy/sig/0x0/${host}/ii/abc/cat.mp4`,
						width: 320,
						height: 240,
					},
					thumbnail: {
						url: posterUrl,
						proxy_url: `${API}/imageproxy/sig/0x0/${host}/ii/abc/cat.png`,
						width: 320,
						height: 240,
					},
				},
				owner as never,
			);
			const el = embed.generateHTML();
			expect(el.querySelector(".mediaGate")).toBeNull();
			expect(el.matches(".mediaGate")).toBe(false);
			const video = el.querySelector<HTMLVideoElement>("video")!;
			expect(video).not.toBeNull();
			expect(video.src).toBe(videoUrl);
			expect(video.poster).toBe(posterUrl);
		});
	}

	it("still gates a mixed gifv embed with KLIPY video and a foreign thumbnail host", () => {
		const embed = new Embed(
			{
				type: "gifv",
				url: "https://klipy.com/gifs/mixed",
				video: {url: "https://static.klipy.com/ii/abc/cat.mp4", width: 200, height: 200},
				thumbnail: {url: "https://tracker.example/poster.png", width: 200, height: 200},
			},
			owner as never,
		);
		const el = embed.generateHTML();
		expect(el.matches(".mediaGate") || el.querySelector(".mediaGate") !== null).toBe(true);
	});

	it("still gates non-KLIPY and non-HTTPS/lookalike gifv embeds behind Load", () => {
		for (const bad of [
			"https://media.tenor.com/a.mp4",
			"http://static.klipy.com/a.mp4",
			"https://static.klipy.com.evil.example/a.mp4",
			"https://static.klipy.com:8443/a.mp4",
		]) {
			const embed = new Embed(
				{
					type: "gifv",
					url: "https://example.test/g",
					video: {url: bad, width: 200, height: 200},
				},
				owner as never,
			);
			const el = embed.generateHTML();
			expect(el.matches(".mediaGate") || el.querySelector(".mediaGate") !== null, bad).toBe(true);
		}
		// Credential-bearing KLIPY URLs are rejected outright by both isKlipyMediaUrl and httpSrc.
		expect(isKlipyMediaUrl("https://user:pass@static.klipy.com/a.mp4")).toBe(false);
		expect(isKlipyMediaUrl("https://static3.klipy.com/a.mp4")).toBe(false);
		expect(isKlipyMediaUrl("https://STATIC1.KLIPY.COM:443/a.gif")).toBe(true);
		const credEmbed = new Embed(
			{
				type: "gifv",
				url: "https://example.test/g",
				video: {url: "https://user:pass@static.klipy.com/a.mp4", width: 200, height: 200},
			},
			owner as never,
		);
		expect(credEmbed.generateHTML().querySelector("video")).toBeNull();
	});

	it("auto-loads KLIPY images in rich embeds directly instead of through /imageproxy", async () => {
		const gifUrl = "https://static1.klipy.com/ii/rich/cat.gif";
		const embed = new Embed(
			{
				type: "rich",
				title: "KLIPY rich",
				image: {
					url: gifUrl,
					proxy_url: `${API}/imageproxy/sig/0x0/static1.klipy.com/ii/rich/cat.gif`,
				},
			},
			owner as never,
		);
		const el = embed.generateHTML();
		expect(el.querySelector(".mediaGate")).toBeNull();
		const img = el.querySelector<HTMLImageElement>("img.embedImg")!;
		expect(img).not.toBeNull();
		await vi.waitFor(() => expect(img.src).toBe(gifUrl));
	});

	it("does not prompt to Load when opening a KLIPY GIF in the lightbox", () => {
		const klipyFile = new File(
			{
				id: "",
				filename: "",
				url: "https://static.klipy.com/ii/abc/cat.gif",
				size: -1,
				content_type: "image/gif",
			},
			null,
		);
		const otherFile = new File(
			{
				id: "",
				filename: "",
				url: "https://evil.example/a.gif",
				size: -1,
				content_type: "image/gif",
			},
			null,
		);
		expect(klipyFile.heldForTap()).toBe(false);
		expect(otherFile.heldForTap()).toBe(true);
	});
});
