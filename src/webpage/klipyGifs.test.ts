import {afterEach, describe, expect, it, vi} from "vitest";

// ./localuser loads before anything else that pulls the app graph (CLAUDE.md).
const {Localuser} = await import("./localuser");
const {Embed} = await import("./embed");
const {File} = await import("./file");
const {Components} = await import("./interactions/compontents");
const {MessageComponentType} = await import("./jsontypes");
const {dmMessage} = await import("./test/interactionFixture");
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
			expect(call.init?.referrerPolicy).toBe("no-referrer");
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
		vi.useFakeTimers({toFake: ["setTimeout", "clearTimeout"]});
		try {
			const search = document.querySelector<HTMLInputElement>(".searchGifBar")!;
			search.value = "should-not-fire";
			search.dispatchEvent(new Event("input"));
			Contextmenu.declareMenu();
			vi.advanceTimersByTime(400);
			expect(calls.some((u) => u.includes("/gifs/search"))).toBe(false);
		} finally {
			vi.useRealTimers();
		}
	});

	it("renders a Trending tile for non-KLIPY server providers when trending returns gifs", async () => {
		vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
			const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
			if (url.includes("/api/v9/gifs/trending")) {
				return Response.json({
					categories: [{name: "TenorCat", src: `${CDN}/cat.gif`}],
					gifs: [
						{gif_src: `${CDN}/tenor-trend-1.gif`, width: 200, height: 150, title: "Tenor One"},
						{gif_src: `${CDN}/tenor-trend-2.gif`, width: 200, height: 150, title: "Tenor Two"},
					],
				});
			}
			return new Response("unexpected: " + url, {status: 500});
		});

		const {user, sendMessage} = makePickerUser({providers: ["tenor"]});
		await user.makeGifBox(new DOMRect(0, 300, 30, 30));

		const tiles = [...document.querySelectorAll<HTMLElement>(".gifPreviewBox")];
		const trendingTile = tiles.find((t) => t.textContent?.includes(I18n.trendingGifs()));
		expect(trendingTile).toBeDefined();
		trendingTile!.click();

		await vi.waitFor(() => expect(document.querySelectorAll(".gifBox").length).toBe(2));
		const rendered = [...document.querySelectorAll<HTMLImageElement>(".gifBox img")];
		expect(rendered.map((img) => img.alt)).toEqual(["Tenor One", "Tenor Two"]);
		await vi.waitFor(() =>
			expect(rendered.map((img) => img.src)).toEqual([
				`${CDN}/tenor-trend-1.gif`,
				`${CDN}/tenor-trend-2.gif`,
			]),
		);

		document.querySelector<HTMLElement>(".gifBox")!.click();
		expect(sendMessage).toHaveBeenCalledWith(
			`${CDN}/tenor-trend-1.gif`,
			expect.objectContaining({embeds: [], attachments: [], sticker_ids: []}),
		);
	});

	it("aborts in-flight KLIPY requests on provider tab switch and on picker close", async () => {
		const klipySignals: AbortSignal[] = [];
		const searchSignals: AbortSignal[] = [];
		let holdTrending = true;
		const pendingUntilAbort = (signal?: AbortSignal | null) =>
			new Promise<Response>((_resolve, reject) => {
				if (signal?.aborted) {
					reject(new DOMException("Aborted", "AbortError"));
					return;
				}
				signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")), {
					once: true,
				});
			});
		vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
			const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
			if (url === KLIPY_KEY_URL) return Response.json({api_key: "abort-key"});
			if (url.startsWith("https://api.klipy.com/api/v1/abort-key/gifs/categories")) {
				if (holdTrending) {
					if (init?.signal) klipySignals.push(init.signal);
					return pendingUntilAbort(init?.signal);
				}
				return Response.json(klipyCategoriesBody());
			}
			if (url.startsWith("https://api.klipy.com/api/v1/abort-key/gifs/trending")) {
				if (holdTrending) {
					if (init?.signal) klipySignals.push(init.signal);
					return pendingUntilAbort(init?.signal);
				}
				return Response.json(klipyItemsBody([]));
			}
			if (url.startsWith("https://api.klipy.com/api/v1/abort-key/gifs/search")) {
				if (init?.signal) searchSignals.push(init.signal);
				return pendingUntilAbort(init?.signal);
			}
			if (url.includes("/api/v9/gifs/trending")) {
				return Response.json({
					categories: [{name: "TenorReady", src: `${CDN}/tenor.gif`}],
					gifs: [],
				});
			}
			return new Response("unexpected: " + url, {status: 500});
		});

		const {user} = makePickerUser({providers: ["klipy", "tenor"]});
		const openPromise = user.makeGifBox(new DOMRect(0, 300, 30, 30));

		await vi.waitFor(() => expect(klipySignals).toHaveLength(2));
		expect(klipySignals.every((s) => !s.aborted)).toBe(true);
		// Shows loading feedback (announced via status live region) while KLIPY fetch is in flight.
		const loadingNotice = document.querySelector<HTMLElement>('.gifmenu [role="status"]');
		expect(loadingNotice).not.toBeNull();
		expect(loadingNotice!.getAttribute("aria-live")).toBe("polite");
		expect(loadingNotice!.textContent).toContain(I18n.loading());

		// Switching tabs must abort both in-flight KLIPY fetches.
		document.querySelectorAll<HTMLButtonElement>(".gifProviderTabs button")[1].click();
		expect(klipySignals.every((s) => s.aborted)).toBe(true);
		await vi.waitFor(() =>
			expect(document.querySelector<HTMLElement>(".gifmenu")!.textContent).toContain("TenorReady"),
		);
		await openPromise;

		// Switch back to KLIPY, start a search, and close the picker: search fetch signal aborts.
		holdTrending = false;
		document.querySelectorAll<HTMLButtonElement>(".gifProviderTabs button")[0].click();
		await vi.waitFor(() => expect(document.querySelector(".gifPreviewBox")).not.toBeNull());
		document.querySelector<HTMLElement>(".gifPreviewBox")!.click();
		await vi.waitFor(() => expect(searchSignals).toHaveLength(1));
		expect(searchSignals[0].aborted).toBe(false);

		Contextmenu.declareMenu();
		expect(searchSignals[0].aborted).toBe(true);
	});

	it("caches the KLIPY key and 404 across picker opens and clears cache on KLIPY 401/403", async () => {
		let keyCalls = 0;
		let failWith401 = false;
		vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
			const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
			if (url === KLIPY_KEY_URL) {
				keyCalls++;
				return Response.json({api_key: `cached-key-${keyCalls}`});
			}
			if (url.startsWith("https://api.klipy.com/")) {
				if (failWith401) return new Response(null, {status: 401});
				if (url.includes("/categories")) return Response.json(klipyCategoriesBody());
				if (url.includes("/trending")) return Response.json(klipyItemsBody([]));
			}
			return new Response("unexpected: " + url, {status: 500});
		});

		const {user} = makePickerUser();
		await user.makeGifBox(new DOMRect(0, 300, 30, 30));
		Contextmenu.declareMenu();
		await user.makeGifBox(new DOMRect(0, 300, 30, 30));
		expect(keyCalls).toBe(1);

		// A KLIPY 401 invalidates the cached key so the next open re-fetches from the server.
		Contextmenu.declareMenu();
		failWith401 = true;
		await user.makeGifBox(new DOMRect(0, 300, 30, 30));
		expect(keyCalls).toBe(1);

		Contextmenu.declareMenu();
		failWith401 = false;
		await user.makeGifBox(new DOMRect(0, 300, 30, 30));
		expect(keyCalls).toBe(2);
		expect(document.querySelector<HTMLElement>(".gifmenu")!.textContent).toContain("Happy");

		// A 404 is also cached across picker opens on the same Localuser instance.
		Contextmenu.declareMenu();
		let notFoundCalls = 0;
		vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
			const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
			if (url === KLIPY_KEY_URL) {
				notFoundCalls++;
				return new Response(null, {status: 404});
			}
			return new Response("unexpected: " + url, {status: 500});
		});
		const {user: unconfiguredUser} = makePickerUser();
		await unconfiguredUser.makeGifBox(new DOMRect(0, 300, 30, 30));
		Contextmenu.declareMenu();
		await unconfiguredUser.makeGifBox(new DOMRect(0, 300, 30, 30));
		expect(notFoundCalls).toBe(1);

		// A reconnect (refreshGifProviders) clears the cached 404 so the next open retries.
		Contextmenu.declareMenu();
		(unconfiguredUser as unknown as {refreshGifProviders: () => void}).refreshGifProviders();
		await unconfiguredUser.makeGifBox(new DOMRect(0, 300, 30, 30));
		expect(notFoundCalls).toBe(2);
	});

	it("renders the surviving KLIPY section when only one of categories or trending fails", async () => {
		let failCategories = true;
		vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
			const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
			if (url === KLIPY_KEY_URL) return Response.json({api_key: "partial-key"});
			if (url.includes("/gifs/categories")) {
				return failCategories
					? new Response(null, {status: 503})
					: Response.json(klipyCategoriesBody());
			}
			if (url.includes("/gifs/trending")) {
				return failCategories
					? Response.json(
							klipyItemsBody([
								{
									title: "Survivor Trend",
									hd: "https://static.klipy.com/ii/surv-hd.gif",
									md: "https://static.klipy.com/ii/surv-md.gif",
								},
							]),
						)
					: new Response(null, {status: 503});
			}
			return new Response("unexpected: " + url, {status: 500});
		});

		const {user} = makePickerUser();
		await user.makeGifBox(new DOMRect(0, 300, 30, 30));

		let menu = document.querySelector<HTMLElement>(".gifmenu")!;
		expect(menu.textContent).not.toContain(I18n.gifsUnavailable());
		expect(menu.textContent).toContain(I18n.trendingGifs());

		// Reverse case: trending fails while categories survive.
		Contextmenu.declareMenu();
		failCategories = false;
		await user.makeGifBox(new DOMRect(0, 300, 30, 30));

		menu = document.querySelector<HTMLElement>(".gifmenu")!;
		expect(menu.textContent).not.toContain(I18n.gifsUnavailable());
		expect(menu.textContent).toContain("Happy");
		expect(menu.textContent).not.toContain(I18n.trendingGifs());
	});

	it("retries getKlipyKey once when invalidated mid-flight instead of showing gifsUnavailable", async () => {
		let releaseFirstKey!: (res: Response) => void;
		let keyCalls = 0;
		vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
			const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
			if (url === KLIPY_KEY_URL) {
				keyCalls++;
				if (keyCalls === 1) {
					return new Promise<Response>((resolve) => {
						releaseFirstKey = resolve;
					});
				}
				return Response.json({api_key: "fresh-retry-key"});
			}
			if (url.startsWith("https://api.klipy.com/api/v1/fresh-retry-key/gifs/categories")) {
				return Response.json(klipyCategoriesBody());
			}
			if (url.startsWith("https://api.klipy.com/api/v1/fresh-retry-key/gifs/trending")) {
				return Response.json(klipyItemsBody([]));
			}
			return new Response("unexpected: " + url, {status: 500});
		});

		const {user} = makePickerUser();
		const openPromise = user.makeGifBox(new DOMRect(0, 300, 30, 30));
		await vi.waitFor(() => expect(keyCalls).toBe(1));

		// Simulate a reconnect invalidating the key while the first key fetch is in flight.
		(user as unknown as {refreshGifProviders: () => void}).refreshGifProviders();
		releaseFirstKey(Response.json({api_key: "stale-key"}));

		await openPromise;
		expect(keyCalls).toBe(2);
		const menu = document.querySelector<HTMLElement>(".gifmenu")!;
		expect(menu.textContent).not.toContain(I18n.gifsUnavailable());
		expect(menu.textContent).toContain("Happy");
	});

	it("redraws already-rendered KLIPY embeds once async gifProviders arrives and agrees with picker when empty", async () => {
		let releaseProviders!: (res: Response) => void;
		let keyCalls = 0;
		const providersUrl = new URL("/_spacebar/api/v1/integrations/gif", API).href;
		vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
			const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
			if (url === providersUrl) {
				return new Promise<Response>((resolve) => {
					releaseProviders = resolve;
				});
			}
			if (url === KLIPY_KEY_URL) {
				keyCalls++;
				return Response.json({api_key: "should-not-fetch"});
			}
			return new Response("unexpected: " + url, {status: 500});
		});

		const {user} = makePickerUser({providers: []});
		user.favorites = {hasGif: () => false} as never;
		const klipyUrl = "https://static.klipy.com/ii/abc/late.gif";
		const proxyUrl = `${CDN}/imageproxy/late.gif`;
		const messageDiv = document.createElement("div");
		let renderedEmbed!: InstanceType<typeof Embed>;
		const fakeMessage = {
			div: messageDiv,
			localuser: user,
			channel: {guild: {localuser: user}, localuser: user},
			embeds: [] as InstanceType<typeof Embed>[],
			attachments: [],
			generateMessage: vi.fn(() => {
				messageDiv.replaceChildren(renderedEmbed.generateHTML());
				return messageDiv;
			}),
		};
		renderedEmbed = new Embed(
			{
				type: "image",
				thumbnail: {url: klipyUrl, proxy_url: proxyUrl, width: 100, height: 100},
			} as never,
			fakeMessage as never,
		);
		fakeMessage.embeds.push(renderedEmbed);
		user.channelfocus = {messages: new Map([["m1", fakeMessage]])} as never;

		// Before gifProviders resolves, KLIPY uses proxy_url (not direct load).
		fakeMessage.generateMessage();
		expect(renderedEmbed.picture?.src).toBe(proxyUrl);

		// Kick off async refreshGifProviders and resolve with KLIPY available.
		(user as unknown as {refreshGifProviders: () => void}).refreshGifProviders();
		await vi.waitFor(() => expect(releaseProviders).toBeTypeOf("function"));
		releaseProviders(Response.json({providers: {klipy: {available: true}}}));

		await vi.waitFor(() => expect(fakeMessage.generateMessage).toHaveBeenCalledTimes(2));
		expect(renderedEmbed.picture?.src).toBe(klipyUrl);
		expect(messageDiv.querySelector(".mediaGate")).toBeNull();

		// When the server confirms no providers are available, picker agrees with gate and skips /klipy.
		(user as unknown as {refreshGifProviders: () => void}).refreshGifProviders();
		await vi.waitFor(() => expect(releaseProviders).toBeTypeOf("function"));
		releaseProviders(Response.json({providers: {}}));
		await vi.waitFor(() => expect(user.gifProviders).toEqual([]));
		expect(fakeMessage.generateMessage).toHaveBeenCalledTimes(3);
		expect(renderedEmbed.picture?.src).toBe(proxyUrl);

		await user.makeGifBox(new DOMRect(0, 300, 30, 30));
		const notice = document.querySelector<HTMLElement>('.gifmenu [role="status"]');
		expect(notice?.textContent).toContain(I18n.gifsUnavailable());
		expect(keyCalls).toBe(0);
	});
});

describe("TASK-391: KLIPY chat embeds auto-load without mediaGate or /imageproxy", () => {
	const owner = {
		channel: {
			guild: {
				localuser: {
					refreshIfNeeded: vi.fn(async (url: string) => url),
					info: {api: API, cdn: CDN},
					gifProviders: ["klipy"],
				},
			},
		},
	};
	const ownerWithoutKlipy = {
		channel: {
			guild: {
				localuser: {
					refreshIfNeeded: vi.fn(async (url: string) => url),
					info: {api: API, cdn: CDN},
					gifProviders: ["tenor"],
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

	it("keeps Load gate and /imageproxy for KLIPY embeds when the instance does not offer KLIPY", async () => {
		const gifUrl = "https://static.klipy.com/ii/abc/cat.gif";
		const proxyUrl = `${API}/imageproxy/sig/0x0/static.klipy.com/ii/abc/cat.gif`;

		// Without proxy_url, KLIPY image embed stays gated behind Load.
		const unproxiedImage = new Embed(
			{type: "image", url: gifUrl, thumbnail: {url: gifUrl}},
			ownerWithoutKlipy as never,
		).generateHTML();
		expect(
			unproxiedImage.matches(".mediaGate") || unproxiedImage.querySelector(".mediaGate") !== null,
		).toBe(true);

		// With proxy_url, KLIPY image embed uses /imageproxy instead of bypassing it.
		const proxiedImage = new Embed(
			{type: "image", url: gifUrl, thumbnail: {url: gifUrl, proxy_url: proxyUrl}},
			ownerWithoutKlipy as never,
		).generateHTML();
		expect(proxiedImage.querySelector(".mediaGate")).toBeNull();
		const img = proxiedImage.querySelector<HTMLImageElement>("img")!;
		await vi.waitFor(() => expect(img.src).toBe(proxyUrl));

		// Gifv embed on a non-KLIPY instance stays gated when unproxied, and uses proxy_url when proxied.
		const videoUrl = "https://static1.klipy.com/ii/abc/cat.mp4";
		const videoProxy = `${API}/imageproxy/sig/0x0/static1.klipy.com/ii/abc/cat.mp4`;
		const unproxiedGifv = new Embed(
			{
				type: "gifv",
				url: "https://klipy.com/gifs/cat",
				video: {url: videoUrl, width: 200, height: 200},
			},
			ownerWithoutKlipy as never,
		).generateHTML();
		expect(
			unproxiedGifv.matches(".mediaGate") || unproxiedGifv.querySelector(".mediaGate") !== null,
		).toBe(true);
		const proxiedGifv = new Embed(
			{
				type: "gifv",
				url: "https://klipy.com/gifs/cat",
				video: {url: videoUrl, proxy_url: videoProxy, width: 200, height: 200},
			},
			ownerWithoutKlipy as never,
		).generateHTML();
		expect(proxiedGifv.querySelector<HTMLVideoElement>("video")?.src).toBe(videoProxy);

		// Rich embed image stays gated when unproxied and uses proxy_url when proxied.
		const richUnproxied = new Embed(
			{type: "rich", title: "No KLIPY", image: {url: gifUrl}},
			ownerWithoutKlipy as never,
		).generateHTML();
		expect(richUnproxied.querySelector(".mediaGate")).not.toBeNull();
		const richProxied = new Embed(
			{type: "rich", title: "Proxied", image: {url: gifUrl, proxy_url: proxyUrl}},
			ownerWithoutKlipy as never,
		).generateHTML();
		expect(richProxied.querySelector(".mediaGate")).toBeNull();
		const richImg = richProxied.querySelector<HTMLImageElement>("img.embedImg")!;
		await vi.waitFor(() => expect(richImg.src).toBe(proxyUrl));
	});

	it("exempts KLIPY GIFs in File.heldForTap only when the instance offers KLIPY", () => {
		const klipyFileWithProvider = new File(
			{
				id: "",
				filename: "",
				url: "https://static.klipy.com/ii/abc/cat.gif",
				size: -1,
				content_type: "image/gif",
			},
			null,
			{api: API, cdn: CDN, klipy: true},
		);
		const klipyFileViaOwner = new File(
			{
				id: "",
				filename: "",
				url: "https://static.klipy.com/ii/abc/cat.gif",
				size: -1,
				content_type: "image/gif",
			},
			{info: {api: API, cdn: CDN}, localuser: {gifProviders: ["klipy"]}} as never,
		);
		const klipyFileWithoutProvider = new File(
			{
				id: "",
				filename: "",
				url: "https://static.klipy.com/ii/abc/cat.gif",
				size: -1,
				content_type: "image/gif",
			},
			{info: {api: API, cdn: CDN}, localuser: {gifProviders: []}} as never,
		);
		const klipyFileBare = new File(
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
			{api: API, cdn: CDN, klipy: true},
		);
		expect(klipyFileWithProvider.heldForTap()).toBe(false);
		expect(klipyFileViaOwner.heldForTap()).toBe(false);
		expect(klipyFileWithoutProvider.heldForTap()).toBe(true);
		expect(klipyFileBare.heldForTap()).toBe(true);
		expect(otherFile.heldForTap()).toBe(true);

		// Live owner gifProviders takes precedence over a stale construction-time hosts snapshot.
		const liveOwner = {info: {api: API, cdn: CDN}, localuser: {gifProviders: ["klipy"]}};
		const fileWithLiveOwner = new File(
			{
				id: "",
				filename: "",
				url: "https://static.klipy.com/ii/abc/cat.gif",
				size: -1,
				content_type: "image/gif",
			},
			liveOwner as never,
			{api: API, cdn: CDN, klipy: true},
		);
		expect(fileWithLiveOwner.heldForTap()).toBe(false);
		liveOwner.localuser.gifProviders = [];
		expect(fileWithLiveOwner.heldForTap()).toBe(true);
	});

	it("exempts channel-owned Thumbnail components for KLIPY only when the instance offers KLIPY", () => {
		const {channel} = dmMessage();
		const comp = {
			type: MessageComponentType.Thumbnail,
			media: {id: "m", url: "https://static.klipy.com/ii/abc/thumb.gif"},
		};
		(channel.localuser as unknown as {gifProviders: string[]}).gifProviders = [];
		const gatedEl = new Components([comp as never], channel as never).components[0].getHTML();
		expect(gatedEl.matches(".mediaGate") || gatedEl.querySelector(".mediaGate") !== null).toBe(
			true,
		);

		(channel.localuser as unknown as {gifProviders: string[]}).gifProviders = ["klipy"];
		const directEl = new Components([comp as never], channel as never).components[0].getHTML();
		expect(directEl.matches(".mediaGate")).toBe(false);
		expect(directEl.querySelector(".mediaGate")).toBeNull();
	});
});
