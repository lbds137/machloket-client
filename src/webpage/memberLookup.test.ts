import {describe, expect, it, vi} from "vitest";
import {captureRequests} from "./test/setup";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first) — same bootstrap as the other suites.
const {Localuser} = await import("./localuser");
const {Message} = await import("./message");

const API_ROOT = "http://refresh.test/api/v9";

/** A Localuser with only what getMember and refreshURL read. */
function lookupUser() {
	return Object.assign(Object.create(Localuser.prototype), {
		userMap: new Map(),
		guildids: new Map([["g1", {id: "g1"}]]),
		getMemberMap: new Map(),
		urlsToRefresh: [],
		info: {api: API_ROOT},
	}) as InstanceType<typeof Localuser>;
}

describe("member lookup", () => {
	it("a lookup that found no member is asked again next time, not cached", async () => {
		const user = lookupUser();
		const resolvemember = vi.fn(async () => undefined);
		user.resolvemember = resolvemember;

		expect(await user.getMember("u1", "g1")).toBeUndefined();
		await user.getMember("u1", "g1");

		expect(resolvemember).toHaveBeenCalledTimes(2);
	});
});

describe("attachment URL refresh", () => {
	it("each queued URL gets its refreshed form, in order; one left unrefreshed keeps its own", async () => {
		captureRequests(
			API_ROOT + "/attachments/refresh-urls",
			() =>
				new Response(JSON.stringify({refreshed_urls: ["https://cdn.test/a.png?ex=1"]}), {
					headers: {"Content-Type": "application/json"},
				}),
		);
		const user = lookupUser();
		Object.defineProperty(user, "headers", {value: {}});

		const refreshed = await Promise.all([
			user.refreshURL("https://cdn.test/a.png"),
			user.refreshURL("https://cdn.test/b.png"),
		]);

		expect(refreshed).toEqual(["https://cdn.test/a.png?ex=1", "https://cdn.test/b.png"]);
	});

	it("a failed refresh hands back the original URLs instead of leaving them pending", async () => {
		captureRequests(
			API_ROOT + "/attachments/refresh-urls",
			() => new Response("bad gateway", {status: 502}),
		);
		const user = lookupUser();
		Object.defineProperty(user, "headers", {value: {}});

		const refreshed = await Promise.race([
			Promise.all([
				user.refreshURL("https://cdn.test/a.png"),
				user.refreshURL("https://cdn.test/b.png"),
			]),
			new Promise<"timeout">((res) => setTimeout(() => res("timeout"), 2000)),
		]);

		expect(refreshed).toEqual(["https://cdn.test/a.png", "https://cdn.test/b.png"]);
	});
});

describe("member lookup failures", () => {
	/** Settles with the lookup's outcome, or "still waiting" after a second. */
	function outcome(p: Promise<unknown>) {
		return Promise.race([
			p.then(
				(m) => m,
				(e) => "rejected: " + e,
			),
			new Promise((res) => setTimeout(() => res("still waiting"), 1000)),
		]);
	}

	it("a lookup whose request fails settles as no member, and the next call asks again", async () => {
		const user = lookupUser();
		const resolvemember = vi.fn(async () => {
			throw new Error("socket closed");
		});
		user.resolvemember = resolvemember;

		expect(await outcome(user.getMember("u1", "g1"))).toBeUndefined();
		expect(await outcome(user.getMember("u1", "g1"))).toBeUndefined();
		expect(resolvemember).toHaveBeenCalledTimes(2);
	});

	it("an answer the client can't build settles as no member, and the next call asks again", async () => {
		const user = lookupUser();
		(user.guildids.get("g1") as unknown as {localuser: unknown}).localuser = user;
		// Neither a user object nor a known user: Member.new refuses it.
		const resolvemember = vi.fn(async () => ({id: "u1", roles: []}) as never);
		user.resolvemember = resolvemember;

		expect(await outcome(user.getMember("u1", "g1"))).toBeUndefined();
		expect(await outcome(user.getMember("u1", "g1"))).toBeUndefined();
		expect(resolvemember).toHaveBeenCalledTimes(2);
	});
});

describe("the queued member-list refresh", () => {
	it("a refresh that throws doesn't leave the queue flag set", async () => {
		vi.useFakeTimers();
		try {
			const user = lookupUser();
			vi.spyOn(console, "error").mockImplementation(() => {});
			user.memberListUpdate = vi.fn(async () => {
				throw new Error("boom");
			});

			user.memberListQue();
			await vi.advanceTimersByTimeAsync(150);

			expect(user.listque).toBe(false);
		} finally {
			vi.useRealTimers();
		}
	});
});

describe("message member hydration", () => {
	it("hydrates a PublicMessageMember without nested user when the author is unseen", async () => {
		const localuser = Object.assign(lookupUser(), {
			guilds: [] as unknown[],
			memberListUpdate: vi.fn(),
			user: {id: "me"},
			headers: {},
		});
		const guild = {
			id: "g1",
			localuser,
			members: new Set(),
			roleids: new Map(),
			recalcPrivate: vi.fn(),
			ownMemberLanded: vi.fn(),
		};
		localuser.guilds.push(guild);
		const channel = {
			id: "c1",
			guild,
			localuser,
			headers: {},
			messages: new Map(),
			lastmessageid: "0",
			infinite: {snapBottom: () => () => {}},
		};
		const unhandled: unknown[] = [];
		const onRejection = (ev: PromiseRejectionEvent) => {
			unhandled.push(ev.reason);
		};
		window.addEventListener("unhandledrejection", onRejection);
		try {
			const msg = new Message(
				{
					id: "m1",
					channel_id: "c1",
					guild_id: "g1",
					author: {id: "u-new", username: "newbie", discriminator: "0001", avatar: null},
					member: {
						id: "u-new",
						guild_id: "g1",
						nick: "NewbieNick",
						roles: [],
						joined_at: "2025-01-01T00:00:00.000Z",
						premium_since: null,
						deaf: false,
						mute: false,
						pending: false,
					},
					content: "hello",
					timestamp: "2025-01-01T00:00:00.000Z",
					edited_timestamp: null,
					tts: false,
					mention_everyone: false,
					mentions: [],
					attachments: [],
					embeds: [],
					pinned: false,
					type: 0,
				},
				channel as never,
			);
			await vi.waitFor(() => {
				expect(msg.member?.id).toBe("u-new");
				expect(msg.member?.nick).toBe("NewbieNick");
			});
			expect(unhandled).toEqual([]);
		} finally {
			window.removeEventListener("unhandledrejection", onRejection);
		}
	});

	it("logs Member.new hydration rejections instead of swallowing them silently", async () => {
		const {Member} = await import("./member");
		const err = new Error("hydration boom");
		const newSpy = vi.spyOn(Member, "new").mockRejectedValueOnce(err);
		const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
		try {
			const localuser = Object.assign(lookupUser(), {
				guilds: [] as unknown[],
				memberListUpdate: vi.fn(),
				resolvemember: vi.fn(async () => undefined),
				user: {id: "me"},
				headers: {},
			});
			const guild = {
				id: "g1",
				localuser,
				members: new Set(),
				roleids: new Map(),
				recalcPrivate: vi.fn(),
				ownMemberLanded: vi.fn(),
			};
			localuser.guilds.push(guild);
			const channel = {
				id: "c1",
				guild,
				localuser,
				headers: {},
				messages: new Map(),
				lastmessageid: "0",
				infinite: {snapBottom: () => () => {}},
			};
			new Message(
				{
					id: "m-err",
					channel_id: "c1",
					guild_id: "g1",
					author: {id: "u-err", username: "erruser", discriminator: "0001", avatar: null},
					member: {
						id: "u-err",
						guild_id: "g1",
						nick: "ErrNick",
						roles: [],
						joined_at: "2025-01-01T00:00:00.000Z",
						premium_since: null,
						deaf: false,
						mute: false,
						pending: false,
					},
					content: "hello",
					timestamp: "2025-01-01T00:00:00.000Z",
					edited_timestamp: null,
					tts: false,
					mention_everyone: false,
					mentions: [],
					attachments: [],
					embeds: [],
					pinned: false,
					type: 0,
				},
				channel as never,
			);
			await vi.waitFor(() => {
				expect(errorSpy).toHaveBeenCalledWith("[Message] failed to hydrate member", err);
			});
		} finally {
			newSpy.mockRestore();
			errorSpy.mockRestore();
		}
	});
});
