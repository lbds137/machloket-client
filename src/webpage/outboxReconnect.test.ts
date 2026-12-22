import {afterEach, describe, expect, it, vi} from "vitest";
import {captureRequests} from "./test/setup";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first).
const {Localuser} = await import("./localuser");
const {Channel} = await import("./channel");
const {restoreFailedSend} = await import("./composerRestore");
const {I18n} = await import("./i18n");
const {gatewayUser} = await import("./test/gateway");
await I18n.done;

const ORIGIN = "https://outbox-reconnect.test";
const API = ORIGIN + "/api/v9";
const SELF_USER = {
	id: "1553128655016763450",
	username: "alice",
	discriminator: "0001",
};

interface PendingXhr {
	url: string;
	body: unknown;
	failNetwork: () => void;
	respond: (status: number, response: unknown) => void;
}

/** Controllable XMLHttpRequest stub capturing each send in order. */
function controllableXHR() {
	const requests: PendingXhr[] = [];
	class FakeXHR {
		status = 0;
		response: unknown = null;
		responseType = "";
		timeout = 0;
		upload = {onprogress: null};
		onload: (() => void) | null = null;
		onerror: (() => void) | null = null;
		ontimeout: (() => void) | null = null;
		private url = "";
		open(_method: string, url: string) {
			this.url = url;
		}
		setRequestHeader() {}
		getAllResponseHeaders() {
			return "";
		}
		getResponseHeader() {
			return null;
		}
		send(body: unknown) {
			requests.push({
				url: this.url,
				body,
				failNetwork: () => {
					this.status = 0;
					queueMicrotask(() => this.onerror?.());
				},
				respond: (status: number, response: unknown) => {
					this.status = status;
					this.response = response;
					queueMicrotask(() => this.onload?.());
				},
			});
		}
	}
	return {XHR: FakeXHR, requests};
}

/** Ensures the minimal DOM nodes touched by gottenReady/Channel exist and cleans them up. */
function withDom() {
	const domIds = [
		"mic",
		"loading",
		"load-desc",
		"servers",
		"channels",
		"realbox",
		"scrollWrap",
		"loadingdiv",
	];
	const added: HTMLElement[] = [];
	for (const id of domIds) {
		if (!document.getElementById(id)) {
			const el = document.createElement("div");
			el.id = id;
			if (id === "loading") el.tabIndex = -1;
			document.body.append(el);
			added.push(el);
		}
	}
	return () => {
		for (const el of added) el.remove();
	};
}

function readyPayload(channelIds: string[] = ["c1"]) {
	return {
		op: 0,
		t: "READY",
		s: 1,
		d: {
			session_id: "sess-" + Math.random(),
			resume_gateway_url: "wss://resume.test",
			user: SELF_USER,
			user_settings: {guild_folders: [], status: "online"},
			guilds: [
				{
					id: "g1",
					properties: {name: "Test Guild", owner_id: SELF_USER.id},
					roles: [
						{
							id: "g1",
							name: "@everyone",
							color: 0,
							permissions: "2048",
							position: 0,
							hoist: false,
							managed: false,
							mentionable: false,
						},
					],
					channels: channelIds.map((id) => ({
						id,
						type: 0,
						name: "chan-" + id,
						guild_id: "g1",
						permission_overwrites: [],
					})),
					emojis: [],
					stickers: [],
					threads: [],
					presences: [],
					voice_states: [],
					members: [{user: SELF_USER, roles: []}],
				},
			],
			private_channels: [],
			relationships: [],
		},
	};
}

function historyMessage(id: string, content: string, nonce?: string) {
	return {
		id,
		channel_id: "c1",
		guild_id: "g1",
		author: SELF_USER,
		content,
		timestamp: "2026-12-20T00:00:00.000Z",
		edited_timestamp: null,
		mentions: [],
		mention_roles: [],
		mention_everyone: false,
		attachments: [],
		tts: false,
		embeds: [],
		reactions: [],
		type: 0,
		pinned: false,
		...(nonce ? {nonce} : {}),
	};
}

async function createSession(channelIds: string[] = ["c1"]) {
	captureRequests(ORIGIN + "/api/v9/policies/instance", () =>
		Response.json({limits: {message: {maxCharacters: 2000}}}),
	);
	captureRequests(ORIGIN + "/api/v9/policies/instance/config", () =>
		Response.json({limits: {message: {maxCharacters: 2000}}}),
	);
	captureRequests(ORIGIN + "/_spacebar/api/v1/integrations/gif", () =>
		Response.json({providers: {}}),
	);
	const urls = {
		api: API,
		cdn: ORIGIN + "/cdn",
		gateway: "wss://outbox-reconnect.test/gateway",
		wellknown: ORIGIN,
	};
	const user = gatewayUser();
	Object.assign(user, {
		info: urls,
		serverurls: urls,
		headers: {"Content-type": "application/json", Authorization: "tok"},
		inrelation: new Set(),
		userMap: new Map(),
		unknownRead: new Map(),
		messages: new Map(),
		idToNext: new Map(),
		idToPrev: new Map(),
		channelids: new Map(),
		guildids: new Map(),
		emojis: new Map(),
		stickers: new Map(),
		gifProviders: [],
		keptFiles: new Map(),
		userinfo: {
			uid: "acct-1",
			status: undefined,
			username: SELF_USER.username,
			id: SELF_USER.id,
			pfpsrc: "",
			localuserStore: {guilds: {}},
		},
		mdBox: () => {},
		handleVoice: () => {},
		applySavedStatus: () => {},
		updateMic: () => {},
		pingEndpoint: () => {},
		disconnectComposer: () => {},
		stopHeartbeat: () => {},
		clearPendingUrlGuild: () => {},
	});
	await user.gottenReady(readyPayload(channelIds) as never);
	return user;
}

/** Simulates a full non-resumable reconnect (unload + clear message maps + READY rebuild). */
async function fullReconnect(user: InstanceType<typeof Localuser>, channelIds: string[] = ["c1"]) {
	user.unload();
	user.messages.clear();
	user.idToPrev.clear();
	user.idToNext.clear();
	await user.gottenReady(readyPayload(channelIds) as never);
}

const frame = () => new Promise<void>((res) => requestAnimationFrame(() => res()));

async function waitForRequests(requests: PendingXhr[], count: number) {
	for (let i = 0; i < 60 && requests.length < count; i++) await frame();
	expect(requests.length).toBeGreaterThanOrEqual(count);
}

describe("unsent outbox surviving full reconnect / READY rebuild (C2)", () => {
	const origXHR = globalThis.XMLHttpRequest;
	let cleanupDom: () => void = () => {};

	afterEach(() => {
		cleanupDom();
		cleanupDom = () => {};
		globalThis.XMLHttpRequest = origXHR;
		vi.restoreAllMocks();
	});

	it("keeps a failed send across full reconnect, attaches it after loaded history, and retries cleanly", async () => {
		cleanupDom = withDom();
		const {XHR, requests} = controllableXHR();
		globalThis.XMLHttpRequest = XHR as unknown as typeof XMLHttpRequest;
		const user = await createSession(["c1"]);
		const oldChannel = user.channelids.get("c1") as InstanceType<typeof Channel>;

		const replyTarget = {
			id: "m-reply",
			guild: oldChannel.guild,
			channel: oldChannel,
			author: user.user,
		} as never;

		void oldChannel.sendMessage("lost during outage", {
			nonce: "n-outage",
			replyingto: replyTarget,
		});
		await waitForRequests(requests, 1);
		requests[0].failNetwork();
		await vi.waitFor(() => {
			const fakeId = oldChannel.nonceMap.get("n-outage");
			const msg = fakeId ? oldChannel.messages.get(fakeId) : undefined;
			const html = msg ? oldChannel.fakeMessages.get(msg) : undefined;
			expect(html?.classList.contains("erroredMessage")).toBe(true);
		});

		// Full reconnect wipes messages and rebuilds Channel objects.
		await fullReconnect(user, ["c1"]);
		const newChannel = user.channelids.get("c1") as InstanceType<typeof Channel>;
		expect(newChannel).not.toBe(oldChannel);

		captureRequests(API + "/channels/c1/messages", () =>
			Response.json([historyMessage("100", "real server message")]),
		);
		await newChannel.putmessages();

		const restoredId = newChannel.nonceMap.get("n-outage");
		expect(restoredId).toBeDefined();
		const restoredMsg = newChannel.messages.get(restoredId!);
		expect(restoredMsg).toBeDefined();
		expect(restoredMsg!.content.rawString).toBe("lost during outage");
		expect(newChannel.idToNext.get("100")).toBe(restoredId);
		expect(newChannel.idToPrev.get(restoredId!)).toBe("100");
		expect(newChannel.lastmessage?.id).toBe(restoredId);

		const restoredHtml = newChannel.fakeMessages.get(restoredMsg!);
		expect(restoredHtml?.classList.contains("erroredMessage")).toBe(true);

		// Clicking Retry sends the exact original payload with the same nonce & reply reference.
		const retryBtn = Array.from(restoredHtml!.querySelectorAll("button")).find(
			(b) => b.textContent === I18n.message.retry(),
		);
		expect(retryBtn).toBeDefined();
		retryBtn!.click();
		await waitForRequests(requests, 2);
		const retriedBody = JSON.parse(requests[1].body as string);
		expect(retriedBody.content).toBe("lost during outage");
		expect(retriedBody.nonce).toBe("n-outage");
		expect(retriedBody.message_reference).toEqual({
			guild_id: "g1",
			channel_id: "c1",
			message_id: "m-reply",
		});

		// Once Retry succeeds (200 OK), a subsequent reconnect must NOT resurrect it.
		requests[1].respond(200, historyMessage("101", "lost during outage", "n-outage"));
		await frame();
		await fullReconnect(user, ["c1"]);
		const thirdChannel = user.channelids.get("c1") as InstanceType<typeof Channel>;
		captureRequests(API + "/channels/c1/messages", () =>
			Response.json([historyMessage("101", "lost during outage")]),
		);
		await thirdChannel.putmessages();
		expect(thirdChannel.nonceMap.get("n-outage")).toBeUndefined();
	});

	it("permanently drops a restored failed bubble when the user clicks Delete", async () => {
		cleanupDom = withDom();
		const {XHR, requests} = controllableXHR();
		globalThis.XMLHttpRequest = XHR as unknown as typeof XMLHttpRequest;
		const user = await createSession(["c1"]);
		const oldChannel = user.channelids.get("c1") as InstanceType<typeof Channel>;

		void oldChannel.sendMessage("delete me", {nonce: "n-del"});
		await waitForRequests(requests, 1);
		requests[0].failNetwork();
		await vi.waitFor(() => {
			const id = oldChannel.nonceMap.get("n-del");
			const html = id ? oldChannel.fakeMessages.get(oldChannel.messages.get(id)!) : undefined;
			expect(html?.classList.contains("erroredMessage")).toBe(true);
		});

		await fullReconnect(user, ["c1"]);
		const newChannel = user.channelids.get("c1") as InstanceType<typeof Channel>;
		captureRequests(API + "/channels/c1/messages", () => Response.json([]));
		await newChannel.putmessages();

		const restoredId = newChannel.nonceMap.get("n-del")!;
		const restoredHtml = newChannel.fakeMessages.get(newChannel.messages.get(restoredId)!)!;
		const deleteBtn = Array.from(restoredHtml.querySelectorAll("button")).find(
			(b) => b.textContent === I18n.message.delete(),
		);
		expect(deleteBtn).toBeDefined();
		deleteBtn!.click();

		await fullReconnect(user, ["c1"]);
		const thirdChannel = user.channelids.get("c1") as InstanceType<typeof Channel>;
		captureRequests(API + "/channels/c1/messages", () => Response.json([]));
		await thirdChannel.putmessages();
		expect(thirdChannel.nonceMap.get("n-del")).toBeUndefined();
		expect(thirdChannel.lastmessageid).toBeUndefined();
	});

	it("preserves multiple failed sends in order across multiple rebuilds and for unopened channels", async () => {
		cleanupDom = withDom();
		const {XHR, requests} = controllableXHR();
		globalThis.XMLHttpRequest = XHR as unknown as typeof XMLHttpRequest;
		const user = await createSession(["c1", "c2"]);
		const c1 = user.channelids.get("c1") as InstanceType<typeof Channel>;
		const c2 = user.channelids.get("c2") as InstanceType<typeof Channel>;

		void c1.sendMessage("first", {nonce: "n-1"});
		await waitForRequests(requests, 1);
		requests[0].failNetwork();
		void c1.sendMessage("second", {nonce: "n-2"});
		await waitForRequests(requests, 2);
		requests[1].failNetwork();
		void c2.sendMessage("other chan", {nonce: "n-3"});
		await waitForRequests(requests, 3);
		requests[2].failNetwork();
		await frame();

		// Rebuild #1 without opening c1 or c2, and omitting c2 (like a lazy thread).
		await fullReconnect(user, ["c1"]);
		// Rebuild #2 brings both back.
		await fullReconnect(user, ["c1", "c2"]);

		const rebuiltC1 = user.channelids.get("c1") as InstanceType<typeof Channel>;
		const rebuiltC2 = user.channelids.get("c2") as InstanceType<typeof Channel>;
		captureRequests(API + "/channels/c1/messages", () => Response.json([]));
		captureRequests(API + "/channels/c2/messages", () => Response.json([]));
		await rebuiltC1.putmessages();
		await rebuiltC2.putmessages();

		const id1 = rebuiltC1.nonceMap.get("n-1");
		const id2 = rebuiltC1.nonceMap.get("n-2");
		const id3 = rebuiltC2.nonceMap.get("n-3");
		expect(id1).toBeDefined();
		expect(id2).toBeDefined();
		expect(id3).toBeDefined();
		expect(rebuiltC1.idToNext.get(id1!)).toBe(id2);
		expect(rebuiltC1.idToPrev.get(id2!)).toBe(id1);
		expect(rebuiltC1.lastmessage?.id).toBe(id2);
		expect(rebuiltC2.messages.get(id3!)?.content.rawString).toBe("other chan");
	});

	it("transitions an in-flight send to a failed bubble on the rebuilt channel when it errors after READY", async () => {
		cleanupDom = withDom();
		const {XHR, requests} = controllableXHR();
		globalThis.XMLHttpRequest = XHR as unknown as typeof XMLHttpRequest;
		const user = await createSession(["c1"]);
		const oldChannel = user.channelids.get("c1") as InstanceType<typeof Channel>;

		void oldChannel.sendMessage("in flight", {nonce: "n-flight"});
		await waitForRequests(requests, 1);

		// Rebuild while the XHR is still pending, then open the rebuilt channel.
		await fullReconnect(user, ["c1"]);
		const newChannel = user.channelids.get("c1") as InstanceType<typeof Channel>;
		captureRequests(API + "/channels/c1/messages", () => Response.json([]));
		await newChannel.putmessages();

		const liveId = newChannel.nonceMap.get("n-flight");
		expect(liveId).toBeDefined();
		const liveHtml = newChannel.fakeMessages.get(newChannel.messages.get(liveId!)!);
		expect(liveHtml?.classList.contains("erroredMessage")).toBe(false);

		// Now the original XHR errors: the rebuilt channel's bubble must become errored.
		requests[0].failNetwork();
		await vi.waitFor(() => {
			expect(liveHtml?.classList.contains("erroredMessage")).toBe(true);
		});
	});

	it("voids the rebuilt loading bubble when an in-flight send is refused and restored to the composer", async () => {
		cleanupDom = withDom();
		const {XHR, requests} = controllableXHR();
		globalThis.XMLHttpRequest = XHR as unknown as typeof XMLHttpRequest;
		const user = await createSession(["c1"]);
		const oldChannel = user.channelids.get("c1") as InstanceType<typeof Channel>;

		void oldChannel.sendMessage("will restore", {nonce: "n-restore"}, () => true);
		await waitForRequests(requests, 1);

		await fullReconnect(user, ["c1"]);
		const newChannel = user.channelids.get("c1") as InstanceType<typeof Channel>;
		captureRequests(API + "/channels/c1/messages", () => Response.json([]));
		await newChannel.putmessages();
		expect(newChannel.nonceMap.get("n-restore")).toBeDefined();

		requests[0].respond(403, {code: 50013, message: "Missing Permissions"});
		await vi.waitFor(() => {
			expect(newChannel.nonceMap.get("n-restore")).toBeUndefined();
		});
	});

	it("drops an outbox entry when post-reconnect history already contains that nonce", async () => {
		cleanupDom = withDom();
		const {XHR, requests} = controllableXHR();
		globalThis.XMLHttpRequest = XHR as unknown as typeof XMLHttpRequest;
		const user = await createSession(["c1"]);
		const oldChannel = user.channelids.get("c1") as InstanceType<typeof Channel>;

		void oldChannel.sendMessage("actually landed", {nonce: "n-landed"});
		await waitForRequests(requests, 1);
		requests[0].failNetwork();
		await frame();

		await fullReconnect(user, ["c1"]);
		const newChannel = user.channelids.get("c1") as InstanceType<typeof Channel>;
		captureRequests(API + "/channels/c1/messages", () =>
			Response.json([historyMessage("900", "actually landed", "n-landed")]),
		);
		await newChannel.putmessages();

		expect(newChannel.nonceMap.get("n-landed")).toBeUndefined();
		expect(newChannel.lastmessage?.id).toBe("900");
	});

	it("revokes old attachment blob URLs on rebuild while preserving the Blob for Retry", async () => {
		cleanupDom = withDom();
		const {XHR, requests} = controllableXHR();
		globalThis.XMLHttpRequest = XHR as unknown as typeof XMLHttpRequest;
		const revokeSpy = vi.spyOn(URL, "revokeObjectURL");
		const user = await createSession(["c1"]);
		const oldChannel = user.channelids.get("c1") as InstanceType<typeof Channel>;
		const blob = new globalThis.File(["hello-bytes"], "note.txt", {type: "text/plain"});

		void oldChannel.sendMessage("with file", {nonce: "n-file", attachments: [blob]});
		await waitForRequests(requests, 1);
		requests[0].failNetwork();
		await vi.waitFor(() => {
			const id = oldChannel.nonceMap.get("n-file");
			const html = id ? oldChannel.fakeMessages.get(oldChannel.messages.get(id)!) : undefined;
			expect(html?.classList.contains("erroredMessage")).toBe(true);
		});

		const oldMsg = oldChannel.messages.get(oldChannel.nonceMap.get("n-file")!)!;
		const oldBlobUrl = oldMsg.attachments[0].url;
		expect(oldBlobUrl).toMatch(/^blob:/);

		await fullReconnect(user, ["c1"]);
		expect(revokeSpy).toHaveBeenCalledWith(oldBlobUrl);

		const newChannel = user.channelids.get("c1") as InstanceType<typeof Channel>;
		captureRequests(API + "/channels/c1/messages", () => Response.json([]));
		await newChannel.putmessages();

		const restoredHtml = newChannel.fakeMessages.get(
			newChannel.messages.get(newChannel.nonceMap.get("n-file")!)!,
		)!;
		const retryBtn = Array.from(restoredHtml.querySelectorAll("button")).find(
			(b) => b.textContent === I18n.message.retry(),
		)!;
		retryBtn.click();
		await waitForRequests(requests, 2);
		expect(requests[1].body).toBeInstanceOf(FormData);
		const fd = requests[1].body as FormData;
		expect(fd.get("files[0]")).toBe(blob);
	});

	it("restores a failed edit onto the rebuilt message once post-reconnect history loads it", async () => {
		cleanupDom = withDom();
		const user = await createSession(["c1"]);
		const oldChannel = user.channelids.get("c1") as InstanceType<typeof Channel>;
		captureRequests(API + "/channels/c1/messages", () =>
			Response.json([historyMessage("500", "original text")]),
		);
		await oldChannel.putmessages();
		const oldMsg = oldChannel.messages.get("500")!;

		let finishPatch: (res: Response) => void = () => {};
		captureRequests(
			API + "/channels/c1/messages/500",
			() => new Promise<Response>((res) => (finishPatch = res)),
		);
		const saving = oldMsg.saveEdit("updated text across reconnect");

		// Full reconnect happens BEFORE PATCH fails, and newChannel has NOT loaded history yet.
		await fullReconnect(user, ["c1"]);
		const newChannel = user.channelids.get("c1") as InstanceType<typeof Channel>;
		expect(newChannel.messages.get("500")).toBeUndefined();

		// PATCH fails with network error while newChannel still hasn't loaded m500.
		finishPatch(Response.json({code: 50035, message: "Refused"}, {status: 400}));
		await saving;

		// Now newChannel loads history containing message 500: editor must reopen with the draft!
		captureRequests(API + "/channels/c1/messages", () =>
			Response.json([historyMessage("500", "original text")]),
		);
		await newChannel.putmessages();
		const newMsg = newChannel.messages.get("500")!;
		expect(newChannel.editing).toBe(newMsg);
		expect(newMsg.editDraft).toBe("updated text across reconnect");
	});

	type TestChannel = InstanceType<typeof Channel>;
	type TestUser = Awaited<ReturnType<typeof createSession>>;
	const live = (user: TestUser, id = "c1") => user.channelids.get(id) as TestChannel;
	const history = (answer: () => Response | Promise<Response>) =>
		captureRequests(API + "/channels/c1/messages", answer);
	const bubbleOf = (channel: TestChannel, nonce: string) => {
		const id = channel.nonceMap.get(nonce);
		const msg = id ? channel.messages.get(id) : undefined;
		const html = msg ? channel.fakeMessages.get(msg) : undefined;
		return id && html ? {id, html} : undefined;
	};
	const isErrored = (channel: TestChannel, nonce: string) =>
		bubbleOf(channel, nonce)?.html.classList.contains("erroredMessage") ?? false;
	const retryButton = (html: HTMLElement) =>
		Array.from(html.querySelectorAll("button")).find(
			(b) => b.textContent === I18n.message.retry(),
		)!;
	/** A session whose send on c1 is still in flight. */
	async function sendInFlight(nonce: string, onRes?: () => boolean) {
		cleanupDom = withDom();
		const {XHR, requests} = controllableXHR();
		globalThis.XMLHttpRequest = XHR as unknown as typeof XMLHttpRequest;
		const user = await createSession(["c1"]);
		void live(user).sendMessage("text of " + nonce, {nonce}, onRes);
		await waitForRequests(requests, 1);
		return {user, requests};
	}
	/** The same, errored, then rebuilt with `page` as the rebuilt channel's first page. */
	async function failedThenRebuilt(nonce: string, page: unknown[]) {
		const {user, requests} = await sendInFlight(nonce);
		requests[0].failNetwork();
		await vi.waitFor(() => expect(user.getOutboxEntry("c1", nonce)?.status).toBe("failed"));
		await fullReconnect(user, ["c1"]);
		history(() => Response.json(page));
		const channel = live(user);
		await channel.putmessages();
		expect(isErrored(channel, nonce)).toBe(true);
		return {user, requests, channel};
	}
	/** A full page (100 messages), ids 999 down to 900, so the channel has more above it. */
	const fullPage = () =>
		Array.from({length: 100}, (_, i) => historyMessage(String(999 - i), "filler"));

	it("links a send that fails while the open rebuilt channel's first page is still loading after that page", async () => {
		const {user, requests} = await sendInFlight("n-loading");
		await fullReconnect(user, ["c1"]);
		const channel = live(user);
		user.channelfocus = channel;
		let answer: (res: Response) => void = () => {};
		history(() => new Promise<Response>((res) => (answer = res)));
		const loading = channel.putmessages();

		requests[0].failNetwork();
		await vi.waitFor(() => expect(user.getOutboxEntry("c1", "n-loading")?.status).toBe("failed"));
		await frame();
		answer(Response.json([historyMessage("101", "newest"), historyMessage("100", "older")]));
		await loading;

		const bubble = bubbleOf(channel, "n-loading");
		expect(bubble).toBeDefined();
		expect(channel.idToPrev.get(bubble!.id)).toBe("101");
		expect(channel.idToNext.get("101")).toBe(bubble!.id);
		expect(isErrored(channel, "n-loading")).toBe(true);
	});

	it("links a message sent while the first page loads after that page, when the known newest was stale", async () => {
		cleanupDom = withDom();
		const {XHR, requests} = controllableXHR();
		globalThis.XMLHttpRequest = XHR as unknown as typeof XMLHttpRequest;
		const user = await createSession(["c1"]);
		const channel = live(user);
		// As READY names it, when that message has been deleted since.
		channel.setLastMessageId("150");
		let answer: (res: Response) => void = () => {};
		history(() => new Promise<Response>((res) => (answer = res)));
		const loading = channel.putmessages();
		void channel.sendMessage("sent early", {nonce: "n-early"});
		await waitForRequests(requests, 1);
		answer(Response.json([historyMessage("101", "newest"), historyMessage("100", "older")]));
		await loading;

		const bubble = bubbleOf(channel, "n-early")!;
		expect(channel.idToPrev.get(bubble.id)).toBe("101");
		expect(channel.idToNext.get("101")).toBe(bubble.id);
		expect(channel.lastmessageid).toBe(bubble.id);
	});

	it("draws the failed bubble once a refused first page finally loads", async () => {
		const {user, requests} = await sendInFlight("n-refused");
		await fullReconnect(user, ["c1"]);
		const channel = live(user);
		user.channelfocus = channel;
		history(() => Response.json({message: "down"}, {status: 500}));
		await channel.putmessages();
		requests[0].failNetwork();
		await vi.waitFor(() => expect(user.getOutboxEntry("c1", "n-refused")?.status).toBe("failed"));
		await frame();
		expect(bubbleOf(channel, "n-refused")).toBeUndefined();

		history(() => Response.json([historyMessage("100", "newest")]));
		await channel.putmessages();
		expect(channel.idToPrev.get(bubbleOf(channel, "n-refused")!.id)).toBe("100");
		expect(isErrored(channel, "n-refused")).toBe(true);
	});

	it.each(["before", "after"] as const)(
		"drops the failed bubble when a page %s a loaded message shows the send landed",
		async (side) => {
			const {user, channel} = await failedThenRebuilt("n-paged", fullPage());
			const landed = historyMessage("500", "text of n-paged", "n-paged");
			if (side === "before") {
				history(() => Response.json([landed]));
				await channel.grabBefore("900");
				expect(channel.idToPrev.get("900")).toBe("500");
			} else {
				// A jump target, loaded on its own and linked to nothing yet.
				captureRequests(API + "/channels/c1/messages/400", () =>
					Response.json(historyMessage("400", "jump target")),
				);
				await channel.getmessage("400");
				history(() => Response.json([landed]));
				await channel.grabAfter("400");
				expect(channel.idToNext.get("400")).toBe("500");
			}
			await frame();

			expect(user.getOutboxEntries("c1")).toEqual([]);
			expect(bubbleOf(channel, "n-paged")).toBeUndefined();
			expect(channel.lastmessageid).toBe("999");
			expect(channel.idToNext.get("999")).toBeUndefined();
			await channel.putmessages();
			expect(bubbleOf(channel, "n-paged")).toBeUndefined();
		},
	);

	it("keeps the failed bubble when another user's message carries its nonce", async () => {
		const {user, channel} = await failedThenRebuilt("n-copied", [historyMessage("999", "m")]);
		captureRequests(API + "/channels/c1/messages/400", () =>
			Response.json({
				...historyMessage("400", "not mine", "n-copied"),
				author: {id: "42", username: "mallory", discriminator: "0002"},
			}),
		);
		await channel.getmessage("400");
		await frame();
		expect(user.getOutboxEntries("c1")).toHaveLength(1);
		expect(isErrored(channel, "n-copied")).toBe(true);
	});

	it("never fails a send whose gateway echo already reached the rebuilt channel", async () => {
		const {user, requests} = await sendInFlight("n-echo");
		await fullReconnect(user, ["c1"]);
		const channel = live(user);
		history(() => Response.json([]));
		await channel.putmessages();
		// The fixture guild has no resolved member to hold VIEW_CHANNEL.
		vi.spyOn(channel, "hasPermission").mockReturnValue(true);
		await channel.messageCreate({
			op: 0,
			s: 2,
			t: "MESSAGE_CREATE",
			d: historyMessage("700", "text of n-echo", "n-echo"),
		} as never);
		expect(user.getOutboxEntries("c1")).toEqual([]);

		requests[0].failNetwork();
		await frame();
		await frame();
		expect(isErrored(channel, "n-echo")).toBe(false);
		expect(user.getOutboxEntries("c1")).toEqual([]);
	});

	it("clears the bubble when Retry is answered with a send that had already landed further up", async () => {
		const {user, requests, channel} = await failedThenRebuilt("n-dedupe", [
			historyMessage("900", "newer than the send"),
		]);
		retryButton(bubbleOf(channel, "n-dedupe")!.html).click();
		await waitForRequests(requests, 2);
		// The server answers a nonce it has stored with the stored message, and no gateway event.
		requests[1].respond(200, historyMessage("800", "text of n-dedupe", "n-dedupe"));
		await vi.waitFor(() => expect(bubbleOf(channel, "n-dedupe")).toBeUndefined());
		expect(user.getOutboxEntries("c1")).toEqual([]);
		expect(channel.lastmessageid).toBe("900");
	});

	it("leaves a failed bubble on the rebuilt channel when a refusal could not go back to the composer", async () => {
		const {user, requests} = await sendInFlight("n-kept", () => false);
		await fullReconnect(user, ["c1"]);
		const channel = live(user);
		history(() => Response.json([]));
		await channel.putmessages();
		requests[0].respond(403, {code: 50013, message: "Missing Permissions"});
		await vi.waitFor(() => expect(isErrored(channel, "n-kept")).toBe(true));
		expect(user.getOutboxEntry("c1", "n-kept")?.status).toBe("failed");
	});

	it("Retry in the open channel leaves one row for the message, after the newest", async () => {
		const {user, requests, channel} = await failedThenRebuilt("n-row", [
			historyMessage("900", "newest"),
		]);
		history(() => Response.json([]));
		user.channelfocus = channel;
		await channel.buildmessages();
		const wrap = document.getElementById("scrollWrap")!;
		const rows = () =>
			Array.from(wrap.querySelectorAll<HTMLElement>(".messagediv")).filter((row) =>
				row.textContent?.includes("text of n-row"),
			);
		await vi.waitFor(() => expect(rows()).toHaveLength(1));

		retryButton(rows()[0]).click();
		await waitForRequests(requests, 2);
		await vi.waitFor(() => expect(rows()).toHaveLength(1));
		const bubble = bubbleOf(channel, "n-row")!;
		expect(rows()[0]).toBe(bubble.html);
		expect(isErrored(channel, "n-row")).toBe(false);
		expect(channel.idToPrev.get(bubble.id)).toBe("900");
		await channel.infinite.delete();
	});

	it("opens the editor with a failed edit's text when an older page brings its message", async () => {
		cleanupDom = withDom();
		const user = await createSession(["c1"]);
		const channel = live(user);
		history(() => Response.json(fullPage()));
		await channel.putmessages();
		user.keepFailedEdit("c1", "500", "typed before the reconnect");

		history(() => Response.json([historyMessage("500", "original text")]));
		await channel.grabBefore("900");
		const message = channel.messages.get("500")!;
		expect(channel.editing).toBe(message);
		expect(message.buildhtml().textContent).toContain("typed before the reconnect");
		expect(user.getFailedEdits("c1")).toBeUndefined();
	});

	describe("refused text and a draft written before the rebuild", () => {
		async function rebuiltWithDraft(draft: string) {
			cleanupDom = withDom();
			const user = await createSession(["c1", "c2"]);
			const old = live(user);
			old.setDraft(draft);
			await fullReconnect(user, ["c1", "c2"]);
			user.channelfocus = live(user, "c2");
			return {user, old, channel: live(user)};
		}
		const storedText = () => JSON.stringify(localStorage);
		let rebuilt: TestChannel | undefined;
		afterEach(() => rebuilt?.setDraft(""));

		it("a refused send keeps the stored draft", async () => {
			const {user, channel} = await rebuiltWithDraft("newer draft");
			rebuilt = channel;
			const putBack = restoreFailedSend({
				channel,
				focused: user.channelfocus,
				content: "refused text",
				attachments: [],
				replyingTo: null,
				composer: {} as never,
			});
			expect(putBack).toBe(false);
			expect(storedText()).toContain("newer draft");
			expect(storedText()).not.toContain("refused text");
		});

		it("a refused popout send keeps the stored draft", async () => {
			const {old, channel} = await rebuiltWithDraft("newer draft");
			rebuilt = channel;
			old.textSave = "";
			expect(old.putBackRefused("refused text")).toBe(false);
			expect(storedText()).toContain("newer draft");
		});

		it("a refused popout send becomes the rebuilt channel's draft", async () => {
			const {old, channel} = await rebuiltWithDraft("");
			rebuilt = channel;
			expect(old.putBackRefused("refused text")).toBe(true);
			expect(channel.textSave).toBe("refused text");
		});
	});

	it("drops a first page the replaced channel was still waiting for", async () => {
		const {user, requests} = await sendInFlight("n-late");
		requests[0].failNetwork();
		await vi.waitFor(() => expect(user.getOutboxEntry("c1", "n-late")?.status).toBe("failed"));
		await fullReconnect(user, ["c1"]);
		const replaced = live(user);
		const page = () => Response.json([historyMessage("500", "original text")]);
		let answer: (res: Response) => void = () => {};
		history(() => new Promise<Response>((res) => (answer = res)));
		const late = replaced.putmessages();

		await fullReconnect(user, ["c1"]);
		const channel = live(user);
		history(page);
		await channel.putmessages();
		const bubble = bubbleOf(channel, "n-late")!;
		const message = channel.messages.get("500");
		user.keepFailedEdit("c1", "500", "still unsaved");
		answer(page());
		await late;

		expect(bubbleOf(replaced, "n-late")).toBeUndefined();
		expect(channel.idToNext.get("500")).toBe(bubble.id);
		expect(channel.messages.get("500")).toBe(message);
		expect(user.getFailedEdits("c1")?.get("500")).toBe("still unsaved");
	});

	it.each(["grabBefore", "grabAfter"] as const)(
		"drops a %s page the replaced channel was still waiting for, and releases its caller",
		async (grab) => {
			cleanupDom = withDom();
			const user = await createSession(["c1"]);
			const replaced = live(user);
			history(() => Response.json(fullPage()));
			await replaced.putmessages();
			let answer: (res: Response) => void = () => {};
			history(() => new Promise<Response>((res) => (answer = res)));
			// grabAfter only pages from a message with nothing linked after it.
			replaced.idToNext.delete("950");
			const late = replaced[grab](grab === "grabBefore" ? "900" : "950");
			await fullReconnect(user, ["c1"]);
			user.keepFailedEdit("c1", "500", "still unsaved");
			answer(Response.json([historyMessage("500", "original text")]));
			await late;

			expect(live(user).messages.get("500")).toBeUndefined();
			expect(user.getFailedEdits("c1")?.get("500")).toBe("still unsaved");
		},
	);

	it("keeps a failed edit while another message's editor is open in the rebuilt channel", async () => {
		cleanupDom = withDom();
		const user = await createSession(["c1"]);
		history(() => Response.json([historyMessage("500", "original text")]));
		await live(user).putmessages();
		let finishPatch: (res: Response) => void = () => {};
		captureRequests(
			API + "/channels/c1/messages/500",
			() => new Promise<Response>((res) => (finishPatch = res)),
		);
		const saving = live(user).messages.get("500")!.saveEdit("typed text");
		await fullReconnect(user, ["c1"]);
		live(user).editing = {} as never;
		finishPatch(Response.json({code: 50035, message: "Refused"}, {status: 400}));
		await saving;
		expect(user.getFailedEdits("c1")?.get("500")).toBe("typed text");
	});
});
