import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first) — same bootstrap as the other suites.
await import("./localuser");
const {I18n} = await import("./i18n");
const {FakeWebSocket, gatewayUser} = await import("./test/gateway");
const {captureRequests} = await import("./test/setup");
const {mobile, Specialuser} = await import("./utils/utils");

/** Minimal READY payload that runs the real gottenReady end-to-end without DOM guilds. */
function readyFrame(sessionId = "sess-ready") {
	return {
		op: 0,
		t: "READY",
		s: 1,
		d: {
			session_id: sessionId,
			resume_gateway_url: "wss://resume.test",
			user: {id: "1553128655016763450", username: "alice", discriminator: "0001"},
			user_settings: {guild_folders: [], status: "online"},
			guilds: [],
			private_channels: [],
			relationships: [],
		},
	};
}

/** A Localuser rigged to run real gottenReady inside initwebsocket's frame pipeline. */
function readyUser(origin: string) {
	const urls = {
		api: origin + "/api/v9",
		cdn: origin + "/cdn",
		gateway: origin.replace(/^http/, "ws") + "/gateway",
		wellknown: origin,
	};
	const user = gatewayUser();
	Object.assign(user, {
		info: urls,
		serverurls: urls,
		headers: {},
		inrelation: new Set(),
		userMap: new Map(),
		gifProviders: [],
		userinfo: {
			status: undefined,
			username: "",
			id: "",
			pfpsrc: "",
			localuserStore: {guilds: {}},
		},
		mdBox: () => {},
		handleVoice: () => {},
		applySavedStatus: () => {},
		updateMic: () => {},
		pingEndpoint: () => {},
	});
	return user;
}

const RealWebSocket = globalThis.WebSocket;

describe("gateway pipeline (TASK-10, TASK-67, #234)", () => {
	beforeEach(async () => {
		await I18n.done;
		FakeWebSocket.sockets = [];
		globalThis.WebSocket = FakeWebSocket as unknown as typeof WebSocket;
		for (const id of ["mic", "loading", "load-desc"]) {
			const el = document.createElement("div");
			el.id = id;
			if (id === "loading") el.tabIndex = -1;
			document.body.append(el);
		}
	});
	afterEach(() => {
		vi.restoreAllMocks();
		globalThis.WebSocket = RealWebSocket;
		vi.useRealTimers();
		for (const id of ["mic", "loading", "load-desc", "gatewayRetry"]) {
			document.getElementById(id)?.remove();
		}
	});

	describe("TASK-10: GIF-providers fetch off the frame pipeline", () => {
		it("a pending GIF-providers fetch does not block initwebsocket or later frames", async () => {
			const origin = "https://gif-hang.test";
			captureRequests(origin + "/api/v9/policies/instance", () =>
				Response.json({limits: {message: {maxCharacters: 2000}}}),
			);
			let releaseGif!: (r: Response) => void;
			const gifPending = new Promise<Response>((res) => (releaseGif = res));
			const gifRequests = captureRequests(
				origin + "/_spacebar/api/v1/integrations/gif",
				() => gifPending,
			);

			const user = readyUser(origin);
			let readyResolved = false;
			const connected = user.initwebsocket().then(() => {
				readyResolved = true;
			});
			const ws = FakeWebSocket.sockets[0];
			ws.emit("open", {});
			ws.emit("message", {data: JSON.stringify(readyFrame())});
			// A frame queued right behind READY must run without waiting on the GIF fetch.
			ws.emit("message", {data: JSON.stringify({op: 11, d: null})});

			await vi.waitFor(() => expect(readyResolved).toBe(true));
			await connected;
			expect(user.connectionSucceed).not.toBe(0);
			expect(gifRequests).toHaveLength(1);
			expect(user.gifProviders).toEqual([]);

			releaseGif(
				Response.json({
					providers: {
						tenor: {available: true},
						klipy: {available: false},
						giphy: {available: true},
					},
				}),
			);
			await vi.waitFor(() => expect(user.gifProviders).toEqual(["tenor", "giphy"]));
		});

		it("a stale GIF-providers answer from an earlier READY does not overwrite a newer one", async () => {
			const origin = "https://gif-stale.test";
			captureRequests(origin + "/api/v9/policies/instance", () =>
				Response.json({limits: {message: {maxCharacters: 2000}}}),
			);
			const releases: ((r: Response) => void)[] = [];
			captureRequests(
				origin + "/_spacebar/api/v1/integrations/gif",
				() => new Promise<Response>((res) => releases.push(res)),
			);

			const user = readyUser(origin);
			await user.gottenReady(readyFrame("sess-1") as never);
			await user.gottenReady(readyFrame("sess-2") as never);
			await vi.waitFor(() => expect(releases).toHaveLength(2));

			// Newer READY's answer lands first, then the older READY's answer arrives late.
			releases[1](Response.json({providers: {klipy: {available: true}}}));
			await vi.waitFor(() => expect(user.gifProviders).toEqual(["klipy"]));
			releases[0](Response.json({providers: {tenor: {available: true}}}));
			await new Promise((r) => setTimeout(r, 20));

			expect(user.gifProviders).toEqual(["klipy"]);
		});

		it("a swapped-out account ignores a late GIF-providers answer", async () => {
			const origin = "https://gif-swap.test";
			captureRequests(origin + "/api/v9/policies/instance", () =>
				Response.json({limits: {message: {maxCharacters: 2000}}}),
			);
			let releaseGif!: (r: Response) => void;
			captureRequests(
				origin + "/_spacebar/api/v1/integrations/gif",
				() => new Promise<Response>((res) => (releaseGif = res)),
			);

			const user = readyUser(origin);
			await user.gottenReady(readyFrame() as never);
			await vi.waitFor(() => expect(releaseGif).toBeDefined());

			user.swapped = true;
			releaseGif(Response.json({providers: {tenor: {available: true}}}));
			await new Promise((r) => setTimeout(r, 20));

			expect(user.gifProviders).toEqual([]);
		});
	});

	describe("TASK-67: stuck-reconnect bad-domain lookup", () => {
		function backoffUser(wellknown: string, errorBackoff: number) {
			const urls = {
				api: "https://stuck.test/api/v9",
				cdn: "https://stuck.test/cdn",
				gateway: "wss://stuck.test/gateway",
				wellknown,
			};
			const suser = new Specialuser({
				serverurls: {
					api: "https://stuck.test/api/v9",
					cdn: "https://stuck.test/cdn",
					gateway: "wss://stuck.test/gateway",
					wellknown: URL.canParse(wellknown) ? wellknown : "https://stuck.test",
				},
				email: "stuck@example.test",
				token: "tok-stuck",
			});
			const user = gatewayUser();
			Object.assign(user, {
				errorBackoff,
				info: urls,
				serverurls: urls,
				userinfo: suser,
				unload: vi.fn(),
				loaduser: vi.fn(),
				init: vi.fn(async () => {}),
			});
			return user;
		}

		it("a hanging bad-domain lookup still schedules and runs the reconnect retry on time", async () => {
			vi.useFakeTimers();
			const origin = "https://stuck-hang.test";
			let releaseLookup!: (r: Response) => void;
			captureRequests(
				origin + "/.well-known/spacebar/client",
				() => new Promise<Response>((res) => (releaseLookup = res)),
			);

			// Backoff 2 -> increments to 3 (case 3: getapiurls(wellknown)); delay = 0.2 + 3*2.8 = 8.6 s.
			const user = backoffUser(origin, 2);
			const adoptSpy = vi.spyOn(user.userinfo, "adoptMovedInstanceUrls");
			let settled = false;
			const closePromise = user.socketClosed(undefined, 4000).then(() => {
				settled = true;
			});

			await vi.advanceTimersByTimeAsync(8_500);
			expect(FakeWebSocket.sockets).toHaveLength(0);

			// At 8.6 s the retry timer fires even though discovery never answered.
			await vi.advanceTimersByTimeAsync(200);
			expect(FakeWebSocket.sockets).toHaveLength(1);
			await closePromise;
			expect(settled).toBe(true);
			expect(document.getElementById("load-desc")!.textContent).toBe(I18n.retrying());

			// A late discovery answer after the retry already launched must not mutate URLs under it.
			releaseLookup(
				Response.json({
					api: {baseUrl: "https://moved-late.test"},
					gateway: {baseUrl: "wss://moved-late.test"},
					cdn: {baseUrl: "https://moved-late.test"},
				}),
			);
			await vi.advanceTimersByTimeAsync(0);
			expect(adoptSpy).not.toHaveBeenCalled();
		});

		it("a malformed wellknown in case 4 or 5 warns and still schedules the retry without rejecting", async () => {
			vi.useFakeTimers();
			const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

			for (const [startBackoff, delayMs] of [
				[3, Math.round((0.2 + 4 * 2.8) * 1000)],
				[4, Math.round((0.2 + 5 * 2.8) * 1000)],
			] as const) {
				FakeWebSocket.sockets = [];
				const user = backoffUser("not-a-valid-url", startBackoff);

				await expect(user.socketClosed(undefined, 4000)).resolves.toBeUndefined();
				await vi.advanceTimersByTimeAsync(delayMs);

				expect(FakeWebSocket.sockets).toHaveLength(1);
			}
			expect(warn).toHaveBeenCalled();
		});

		it("case 5 skips parent-domain lookup for a single-label host and still schedules the retry", async () => {
			vi.useFakeTimers();
			const badRequests = captureRequests(
				"https://undefined.localhost/.well-known/spacebar/client",
			);
			const user = backoffUser("https://localhost", 4);

			await expect(user.socketClosed(undefined, 4000)).resolves.toBeUndefined();
			await vi.advanceTimersByTimeAsync(Math.round((0.2 + 5 * 2.8) * 1000));

			expect(badRequests).toHaveLength(0);
			expect(FakeWebSocket.sockets).toHaveLength(1);
		});

		it("a late recoverBadDomain resolution after the retry timer fired does not adopt serverurls (#274 low)", async () => {
			vi.useFakeTimers();
			const user = backoffUser("https://stuck-late.test", 2);
			let releaseRecovery!: (urls: typeof user.serverurls | null) => void;
			vi.spyOn(
				user as unknown as {recoverBadDomain: () => Promise<typeof user.serverurls | null>},
				"recoverBadDomain",
			).mockImplementation(() => new Promise((res) => (releaseRecovery = res)));
			const adoptSpy = vi.spyOn(user.userinfo, "adoptMovedInstanceUrls");

			const closePromise = user.socketClosed(undefined, 4000);
			await vi.advanceTimersByTimeAsync(8_700);
			await closePromise;
			expect(FakeWebSocket.sockets).toHaveLength(1);

			releaseRecovery({
				api: "https://moved-late.test/api/v9",
				cdn: "https://moved-late.test/cdn",
				gateway: "wss://moved-late.test/gateway",
				wellknown: "https://moved-late.test",
			});
			await vi.advanceTimersByTimeAsync(0);

			expect(adoptSpy).not.toHaveBeenCalled();
			expect(user.serverurls.api).toBe("https://stuck.test/api/v9");
			expect(user.info.api).toBe("https://stuck.test/api/v9");
		});
	});

	describe("#234 low: real-WebSocket coverage for hideGatewayRetry in initwebsocket", () => {
		it("initwebsocket hides a visible focused Retry button and moves focus to #loading", () => {
			const loading = document.getElementById("loading")!;
			const retry = document.createElement("button");
			retry.id = "gatewayRetry";
			retry.textContent = "Retry";
			retry.hidden = false;
			loading.append(retry);
			retry.focus();
			expect(document.activeElement).toBe(retry);

			const user = gatewayUser();
			void user.initwebsocket();

			expect(retry.hidden).toBe(true);
			expect(document.activeElement).toBe(loading);
			expect(FakeWebSocket.sockets).toHaveLength(1);
		});
	});

	describe("TASK-10: deep-link URL waits for GUILD_CREATE after READY", () => {
		function urlSession(path: string, initialGuilds: Record<string, unknown> = {}) {
			const prevUrl = window.location.pathname + window.location.search + window.location.hash;
			const prevState = window.history.state;
			window.history.replaceState(null, "", path);
			const dm = {
				id: "@me",
				properties: {name: "Direct Messages"},
				memberReady: Promise.resolve(),
				html: document.createElement("div"),
				getHTML: () => document.createElement("div"),
				loadChannel: vi.fn(async () => {}),
			};
			const user = gatewayUser();
			Object.assign(user, {
				guildids: new Map<string, unknown>([["@me", dm], ...Object.entries(initialGuilds)]),
				channelids: new Map(),
				buildservers: vi.fn(),
				generateFavicon: vi.fn(),
				lookingguild: undefined,
				channelfocus: undefined,
				swapped: false,
			});
			const serverName = document.createElement("div");
			serverName.id = "serverName";
			const channels = document.createElement("div");
			channels.id = "channels";
			document.body.append(serverName, channels);
			return {
				user,
				dm,
				cleanup: () => {
					user.swapped = true;
					user.channelfocus = undefined;
					user.loadGuild("@me");
					serverName.remove();
					channels.remove();
					window.history.replaceState(prevState, "", prevUrl);
				},
			};
		}

		it("defers a deep-link guild not in READY and resolves it when GUILD_CREATE arrives", async () => {
			const {user, dm, cleanup} = urlSession("/channels/g1/c1/m1");
			try {
				await user.init();

				// Fallback @me opens without pushing /channels/@me over the deep-link URL.
				expect(user.lookingguild).toBe(dm);
				expect(dm.loadChannel).toHaveBeenCalledWith(undefined, false);

				const target = {
					id: "g1",
					properties: {name: "Guild One"},
					memberReady: Promise.resolve(),
					html: document.createElement("div"),
					getHTML: () => document.createElement("div"),
					loadChannel: vi.fn(async () => {}),
				};
				user.guildids.set("g1", target as never);
				user.guildArrived("g1");

				await vi.waitFor(() => expect(target.loadChannel).toHaveBeenCalledWith("c1", true, "m1"));
				expect(user.lookingguild).toBe(target);
				expect(target.html.classList.contains("serveropen")).toBe(true);
				expect(dm.html.classList.contains("serveropen")).toBe(false);
			} finally {
				cleanup();
			}
		});

		it("a user guild switch while waiting drops the deferred deep link", async () => {
			const other = {
				id: "g2",
				properties: {name: "Guild Two"},
				memberReady: Promise.resolve(),
				html: document.createElement("div"),
				getHTML: () => document.createElement("div"),
				loadChannel: vi.fn(async () => {}),
			};
			const {user, cleanup} = urlSession("/channels/g1/c1", {g2: other});
			try {
				await user.init();
				// User clicks another guild (or Home) before g1's GUILD_CREATE arrives.
				user.loadGuild("g2");

				const target = {
					id: "g1",
					properties: {name: "Guild One"},
					memberReady: Promise.resolve(),
					html: document.createElement("div"),
					getHTML: () => document.createElement("div"),
					loadChannel: vi.fn(async () => {}),
				};
				user.guildids.set("g1", target as never);
				user.guildArrived("g1");
				await new Promise((r) => setTimeout(r, 20));

				expect(user.lookingguild).toBe(other);
				expect(target.loadChannel).not.toHaveBeenCalled();
			} finally {
				cleanup();
			}
		});

		it("a late GUILD_CREATE past the arrival window or after account swap is ignored", async () => {
			const now = vi.spyOn(Date, "now").mockReturnValue(1_000);
			const {user, dm, cleanup} = urlSession("/channels/g1/c1");
			try {
				await user.init();
				now.mockReturnValue(1_000 + 15_001);

				const target = {
					id: "g1",
					properties: {name: "Guild One"},
					memberReady: Promise.resolve(),
					html: document.createElement("div"),
					getHTML: () => document.createElement("div"),
					loadChannel: vi.fn(async () => {}),
				};
				user.guildids.set("g1", target as never);
				user.guildArrived("g1");
				await new Promise((r) => setTimeout(r, 20));

				expect(user.lookingguild).toBe(dm);
				expect(target.loadChannel).not.toHaveBeenCalled();
				expect(window.location.pathname).toBe("/channels/@me");
			} finally {
				cleanup();
			}
		});

		it("a swapped-out account ignores a deferred deep-link GUILD_CREATE", async () => {
			const {user, dm, cleanup} = urlSession("/channels/g1/c1");
			try {
				await user.init();
				user.swapped = true;

				const target = {
					id: "g1",
					properties: {name: "Guild One"},
					memberReady: Promise.resolve(),
					html: document.createElement("div"),
					getHTML: () => document.createElement("div"),
					loadChannel: vi.fn(async () => {}),
				};
				user.guildids.set("g1", target as never);
				user.guildArrived("g1");
				await new Promise((r) => setTimeout(r, 20));

				expect(user.lookingguild).toBe(dm);
				expect(target.loadChannel).not.toHaveBeenCalled();
				expect(window.location.pathname).toBe("/channels/g1/c1");
			} finally {
				cleanup();
			}
		});

		it("ignores slashes inside the URL hash when parsing guild, channel, and message segments", async () => {
			const {user, cleanup} = urlSession("/channels/g1/c1#settings/application");
			try {
				await user.init();

				const target = {
					id: "g1",
					properties: {name: "Guild One"},
					memberReady: Promise.resolve(),
					html: document.createElement("div"),
					getHTML: () => document.createElement("div"),
					loadChannel: vi.fn(async () => {}),
				};
				user.guildids.set("g1", target as never);
				user.guildArrived("g1");

				await vi.waitFor(() =>
					expect(target.loadChannel).toHaveBeenCalledWith("c1", true, undefined),
				);
			} finally {
				cleanup();
			}
		});

		it("rewrites the URL to /channels/@me (preserving hash) when the arrival window lapses (#274 low)", async () => {
			vi.useFakeTimers();
			const {user, cleanup} = urlSession("/channels/g1/c1#settings/application");
			try {
				await user.init();
				expect(window.location.pathname).toBe("/channels/g1/c1");

				await vi.advanceTimersByTimeAsync(15_000);

				expect(window.location.pathname).toBe("/channels/@me");
				expect(window.location.hash).toBe("#settings/application");
				expect(window.history.state).toEqual(["@me", undefined]);
			} finally {
				cleanup();
			}
		});

		it("goToChannel and goToState cancel a pending deep link and its lapse URL rewrite (#274 low)", async () => {
			vi.useFakeTimers();
			for (const cancel of ["goToChannel", "goToState"] as const) {
				const {user, cleanup} = urlSession("/channels/g1/c1");
				try {
					await user.init();
					const replaceSpy = vi.spyOn(window.history, "replaceState");

					if (cancel === "goToChannel") {
						void user.goToChannel("c2");
					} else {
						await user.goToState(["@me", undefined, undefined]);
					}

					const target = {
						id: "g1",
						properties: {name: "Guild One"},
						memberReady: Promise.resolve(),
						html: document.createElement("div"),
						getHTML: () => document.createElement("div"),
						loadChannel: vi.fn(async () => {}),
					};
					user.guildids.set("g1", target as never);
					user.guildArrived("g1");
					await vi.advanceTimersByTimeAsync(15_000);

					expect(target.loadChannel).not.toHaveBeenCalled();
					expect(replaceSpy).not.toHaveBeenCalled();
					replaceSpy.mockRestore();
				} finally {
					cleanup();
				}
			}
		});

		it("resolves immediately if the target guild arrives while fallback @me.loadChannel awaits (#274 low)", async () => {
			let releaseFallback!: () => void;
			const fallbackGate = new Promise<void>((res) => (releaseFallback = res));
			const {user, dm, cleanup} = urlSession("/channels/g1/c1/m1");
			dm.loadChannel.mockImplementation(() => fallbackGate);
			try {
				const initPromise = user.init();
				const target = {
					id: "g1",
					properties: {name: "Guild One"},
					memberReady: Promise.resolve(),
					html: document.createElement("div"),
					getHTML: () => document.createElement("div"),
					loadChannel: vi.fn(async () => {}),
				};
				user.guildids.set("g1", target as never);
				releaseFallback();
				await initPromise;

				expect(user.lookingguild).toBe(target);
				expect(target.loadChannel).toHaveBeenCalledWith("c1", true, "m1");
			} finally {
				cleanup();
			}
		});

		it("deferred mobile landing opens #maintoggle and dispatches change on arrival, but non-landing reconnect does not (#274 low)", async () => {
			const toggle = document.createElement("input");
			toggle.type = "checkbox";
			toggle.id = "maintoggle";
			document.body.append(toggle);
			const changes = vi.fn();
			toggle.addEventListener("change", changes);

			const {user, cleanup} = urlSession("/channels/g1/c1");
			vi.spyOn(user, "isMobileLayout").mockReturnValue(true);
			Object.assign(user, {firstUrlResolve: true});
			try {
				await user.init();
				const target1 = {
					id: "g1",
					properties: {name: "Guild One"},
					memberReady: Promise.resolve(),
					html: document.createElement("div"),
					getHTML: () => document.createElement("div"),
					loadChannel: vi.fn(async () => {
						user.channelfocus = {id: "c1"} as never;
					}),
				};
				user.guildids.set("g1", target1 as never);
				user.guildArrived("g1");

				await vi.waitFor(() => expect(toggle.checked).toBe(true));
				expect(changes).toHaveBeenCalledTimes(1);

				// Second init() is a reconnect (firstUrlResolve is now false): must not re-open drawer.
				toggle.checked = false;
				user.channelfocus = undefined;
				user.lookingguild = undefined;
				window.history.replaceState(null, "", "/channels/g2/c2");
				await user.init();
				const target2 = {
					id: "g2",
					properties: {name: "Guild Two"},
					memberReady: Promise.resolve(),
					html: document.createElement("div"),
					getHTML: () => document.createElement("div"),
					loadChannel: vi.fn(async () => {
						user.channelfocus = {id: "c2"} as never;
					}),
				};
				user.guildids.set("g2", target2 as never);
				user.guildArrived("g2");

				await vi.waitFor(() => expect(target2.loadChannel).toHaveBeenCalled());
				expect(toggle.checked).toBe(false);
				expect(changes).toHaveBeenCalledTimes(1);
			} finally {
				toggle.remove();
				cleanup();
			}
		});

		it("openResolvedGuild follows the boot-frozen mobile layout const even if matchMedia flips after boot (TASK-246)", async () => {
			const matchMediaSpy = vi
				.spyOn(window, "matchMedia")
				.mockReturnValue({matches: !mobile} as MediaQueryList);
			const toggle = document.createElement("input");
			toggle.type = "checkbox";
			toggle.id = "maintoggle";
			document.body.append(toggle);

			const {user, cleanup} = urlSession("/channels/g1/c1");
			Object.assign(user, {firstUrlResolve: true});
			try {
				await user.init();
				const target = {
					id: "g1",
					properties: {name: "Guild One"},
					memberReady: Promise.resolve(),
					html: document.createElement("div"),
					getHTML: () => document.createElement("div"),
					loadChannel: vi.fn(async () => {
						user.channelfocus = {id: "c1"} as never;
					}),
				};
				user.guildids.set("g1", target as never);
				user.guildArrived("g1");

				await vi.waitFor(() => expect(target.loadChannel).toHaveBeenCalled());
				expect(matchMediaSpy).not.toHaveBeenCalled();
				expect(toggle.checked).toBe(mobile);
			} finally {
				matchMediaSpy.mockRestore();
				toggle.remove();
				cleanup();
			}
		});
	});

	describe("READY auth_token adoption (TASK-66)", () => {
		it("a non-string truthy auth_token in READY is not adopted", async () => {
			const origin = "https://authtype-num.test";
			captureRequests(origin + "/api/v9/policies/instance", () =>
				Response.json({limits: {message: {maxCharacters: 2000}}}),
			);
			const user = readyUser(origin);
			Object.assign(user.userinfo, {
				authMode: "header",
				token: "tok-orig",
				json: {token: "tok-orig"},
				tryUpdateLocal: () => {},
			});
			const frame = readyFrame("sess-auth-num");
			(frame.d as {auth_token?: unknown}).auth_token = 12345;
			await user.gottenReady(frame as never);

			expect(user.userinfo.token).toBe("tok-orig");
			expect(user.userinfo.json.token).toBe("tok-orig");
		});

		it("a string auth_token in READY is adopted for a header account", async () => {
			const origin = "https://authtype-rotated.test";
			captureRequests(origin + "/api/v9/policies/instance", () =>
				Response.json({limits: {message: {maxCharacters: 2000}}}),
			);
			const user = readyUser(origin);
			Object.assign(user.userinfo, {
				authMode: "header",
				token: "tok-orig",
				json: {token: "tok-orig"},
				tryUpdateLocal: () => {},
			});
			const frame = readyFrame("sess-auth-rotated");
			(frame.d as {auth_token?: string}).auth_token = "rotated";
			await user.gottenReady(frame as never);

			expect(user.userinfo.token).toBe("rotated");
			expect(user.userinfo.json.token).toBe("rotated");
		});

		it("an empty-string auth_token in READY is not adopted", async () => {
			const origin = "https://authtype-empty.test";
			captureRequests(origin + "/api/v9/policies/instance", () =>
				Response.json({limits: {message: {maxCharacters: 2000}}}),
			);
			const user = readyUser(origin);
			Object.assign(user.userinfo, {
				authMode: "header",
				token: "tok-orig",
				json: {token: "tok-orig"},
				tryUpdateLocal: () => {},
			});
			const frame = readyFrame("sess-auth-empty");
			(frame.d as {auth_token?: string}).auth_token = "";
			await user.gottenReady(frame as never);

			expect(user.userinfo.token).toBe("tok-orig");
			expect(user.userinfo.json.token).toBe("tok-orig");
		});
	});
});
