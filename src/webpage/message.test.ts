import {afterEach, describe, expect, it, vi} from "vitest";
await import("./localuser");
const {Message} = await import("./message");
const {Components} = await import("./interactions/compontents");
const {messageIn} = await import("./test/interactionFixture");

type TestMessage = InstanceType<typeof Message>;

/** A fixture message with its localuser's own user set (render paths read it). */
function message(fields: Record<string, unknown>) {
	const {channel} = messageIn("@me");
	Object.assign(channel.localuser, {user: {id: "me"}, userMap: new Map()});
	(channel as unknown as {infinite: {snapBottom: () => () => void}}).infinite = {
		snapBottom: () => () => {},
	};
	return Object.assign(Object.create(Message.prototype), {
		mentions: new Set<string>(),
		id: "500",
		flags: 0,
		author: {id: "300", username: "Someone"},
		owner: channel,
		headers: {},
		reactions: [],
		embeds: [],
		attachments: [],
		stickers: [],
		edited_timestamp: null,
		...fields,
	}) as unknown as TestMessage;
}

afterEach(() => {
	vi.restoreAllMocks();
});

describe("reactionRemove", () => {
	const reacted = () =>
		message({
			reactions: [
				{emoji: {name: "👍"}, count: 3, me: false},
				{emoji: {name: "party", id: "11"}, count: 2, me: false},
				{emoji: {name: "party", id: "22"}, count: 2, me: false},
			],
		});

	it("re-renders when someone else's removal leaves the count above zero", () => {
		const m = reacted();
		const render = vi.spyOn(m, "updateReactions").mockImplementation(() => {});
		m.reactionRemove({name: "👍"}, "someone-else");
		expect(m.reactions[0].count).toBe(2);
		expect(render).toHaveBeenCalled();
	});

	it("matches a custom emoji by id, not by a shared name", () => {
		const m = reacted();
		vi.spyOn(m, "updateReactions").mockImplementation(() => {});
		m.reactionRemove({name: "party", id: "22"}, "someone-else");
		expect(m.reactions.map((r) => r.count)).toEqual([3, 2, 1]);
	});

	it("an add of a same-named custom emoji from another guild is its own reaction", () => {
		const m = reacted();
		vi.spyOn(m, "updateReactions").mockImplementation(() => {});
		m.reactionAdd({name: "party", id: "33"}, {id: "someone-else"});
		m.reactionAdd({name: "party", id: "22"}, {id: "someone-else"});
		expect(m.reactions.map((r) => r.count)).toEqual([3, 2, 3, 1]);
	});
});

describe("single-choice polls", () => {
	function pollMessage(
		answerCounts: {id: number; count: number; me_voted: boolean}[],
		allow_multiselect = false,
	) {
		let onPollUpdate: (() => void) | null = null;
		const m = message({
			content: {
				makeHTML: () => document.createElement("div"),
				rawString: "",
				textContent: "",
				onUpdate: () => {},
			},
			poll: {
				question: {text: "Q?"},
				answers: [
					{answer_id: 1, poll_media: {text: "yes"}},
					{answer_id: 2, poll_media: {text: "no"}},
				],
				expiry: new Date(Date.now() + 86_400_000).toISOString(),
				allow_multiselect,
				results: {is_finalized: false, answer_counts: answerCounts},
			},
		});
		Object.assign(m.localuser, {
			subToPollUpdate: (_id: string, fn: (() => void) | null) => {
				onPollUpdate = fn;
			},
		});
		const div = document.createElement("div");
		document.body.append(div);
		m.generateMessage(undefined, false, div);
		return {div, update: () => onPollUpdate?.()};
	}

	it("show the results after the user votes", () => {
		vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, {status: 204}));
		const {div, update} = pollMessage([]);
		expect(div.querySelector(".countpollspan")).toBeNull();

		(div.querySelector(".answerArea") as HTMLElement).click();
		(div.querySelector(".pollBody button") as HTMLButtonElement).click();
		update(); // the server's vote echo re-renders the poll

		expect(div.querySelector(".countpollspan")).not.toBeNull();
		div.remove();
	});

	it("don't show the results for a pick that hasn't been submitted", () => {
		const {div, update} = pollMessage([]);
		(div.querySelector(".answerArea") as HTMLElement).click();
		update(); // someone else's vote re-renders the poll mid-pick
		expect(div.querySelector(".countpollspan")).toBeNull();
		div.remove();
	});

	it("name each answer's checkbox after the answer", () => {
		const {div} = pollMessage([]);
		const boxes = [...div.querySelectorAll<HTMLInputElement>(".answerArea input")];
		expect(boxes.map((box) => box.getAttribute("aria-label"))).toEqual(["yes", "no"]);
		div.remove();
	});

	it("show the results on load when the user has already voted", () => {
		const {div} = pollMessage([{id: 1, count: 1, me_voted: true}]);
		expect(div.querySelector(".countpollspan")).not.toBeNull();
		div.remove();
	});

	const refused = () => Response.json({code: 50013, message: "Missing Permissions"}, {status: 403});
	const checks = (div: HTMLElement) =>
		[...div.querySelectorAll<HTMLInputElement>(".answerArea input")].map((c) => c.checked);

	it("a refused vote goes back to the vote the server holds, and says why", async () => {
		const {I18n} = await import("./i18n");
		await I18n.done;
		vi.spyOn(globalThis, "fetch").mockResolvedValue(refused());
		const {div, update} = pollMessage([]);

		(div.querySelector(".answerArea") as HTMLElement).click();
		(div.querySelector(".pollBody button") as HTMLButtonElement).click();
		await vi.waitFor(() =>
			expect(document.body.textContent).toContain(I18n.requestFailed("Missing Permissions")),
		);
		update(); // a poll update re-renders it from the same answers

		expect(checks(div)).toEqual([false, false]);
		expect(div.querySelector(".countpollspan")).toBeNull();
		div.remove();
		document.body.replaceChildren();
	});

	it("a refused multiple-choice tick is taken back", async () => {
		const {I18n} = await import("./i18n");
		await I18n.done;
		vi.spyOn(globalThis, "fetch").mockResolvedValue(refused());
		const {div} = pollMessage([{id: 2, count: 1, me_voted: true}], true);

		(div.querySelector(".answerArea") as HTMLElement).click();

		await vi.waitFor(() =>
			expect(document.body.textContent).toContain(I18n.requestFailed("Missing Permissions")),
		);
		expect(checks(div)).toEqual([false, true]);
		div.remove();
		document.body.replaceChildren();
	});

	it("a refusal for a vote a newer one has replaced changes nothing", async () => {
		let refuseFirst: () => void = () => {};
		vi.spyOn(globalThis, "fetch")
			.mockImplementationOnce(() => new Promise((r) => (refuseFirst = () => r(refused()))))
			.mockResolvedValueOnce(new Response(null, {status: 204}));
		const {div} = pollMessage([], true);
		const [yes, no] = div.querySelectorAll<HTMLElement>(".answerArea");

		yes.click();
		no.click();
		refuseFirst();
		await new Promise((r) => setTimeout(r, 50));

		expect(checks(div)).toEqual([true, true]);
		expect(document.body.textContent).not.toContain("Missing Permissions");
		div.remove();
	});

	it("submits poll answer_ids as strings matching the server schema (TASK-68 C10)", async () => {
		const fetchSpy = vi
			.spyOn(globalThis, "fetch")
			.mockResolvedValue(new Response(null, {status: 204}));
		const {div} = pollMessage([]);

		(div.querySelector(".answerArea") as HTMLElement).click();
		(div.querySelector(".pollBody button") as HTMLButtonElement).click();

		await vi.waitFor(() => expect(fetchSpy).toHaveBeenCalledOnce());
		const body = JSON.parse(String(fetchSpy.mock.calls[0][1]?.body)) as {answer_ids: unknown[]};
		expect(body).toEqual({answer_ids: ["1"]});
		div.remove();
	});
});

describe("giveData reaction normalization (TASK-68 C6)", () => {
	it("derives me from user_ids when a stock server omits me", () => {
		const m = message({});
		m.giveData({
			id: "500",
			author: {id: "300", username: "Someone"},
			content: "hi",
			reactions: [
				{count: 2, emoji: {name: "🔥"}, user_ids: ["other", "me"]},
				{count: 1, emoji: {name: "🎉"}, user_ids: ["other"]},
			],
		} as never);

		expect(m.reactions.map((r) => r.me)).toEqual([true, false]);
	});

	it("preserves prior me across a MESSAGE_UPDATE carrying publicReactions in original and reversed order", () => {
		const original = message({
			reactions: [
				{count: 2, emoji: {name: "🔥"}, me: true},
				{count: 1, emoji: {name: "🎉"}, me: false},
			],
		});
		original.giveData({
			id: "500",
			author: {id: "300", username: "Someone"},
			content: "edited",
			reactions: [
				{count: 2, emoji: {name: "🔥"}},
				{count: 1, emoji: {name: "🎉"}},
			],
		} as never);

		expect(original.reactions.map((r) => r.me)).toEqual([true, false]);

		const reversed = message({
			reactions: [
				{count: 2, emoji: {name: "🔥"}, me: true},
				{count: 1, emoji: {name: "🎉"}, me: false},
			],
		});
		reversed.giveData({
			id: "500",
			author: {id: "300", username: "Someone"},
			content: "edited",
			reactions: [
				{count: 1, emoji: {name: "🎉"}},
				{count: 2, emoji: {name: "🔥"}},
			],
		} as never);

		expect(reversed.reactions.map((r) => r.me)).toEqual([false, true]);
	});

	it("coerces non-finite reaction counts to 0 and normalizes snowflake emoji.name to emoji.id (#314 low 1)", () => {
		const snowflake = "123456789012345678";
		const m = message({
			reactions: [{count: 1, emoji: {id: snowflake, name: "party"}, me: true}],
		});
		m.giveData({
			id: "500",
			author: {id: "300", username: "Someone"},
			content: "edited",
			reactions: [
				{count: "oops", emoji: {name: snowflake}},
				{count: Number.NaN, emoji: {name: "🔥"}, me: false},
				{count: Number.POSITIVE_INFINITY, emoji: {name: "🎉"}, me: false},
			],
		} as never);

		expect(m.reactions.map((r) => r.count)).toEqual([0, 0, 0]);
		expect(m.reactions[0].emoji.id).toBe(snowflake);
		expect(m.reactions[0].me).toBe(true);
	});

	it("honours explicit me: false even when prior me was true", () => {
		const m = message({
			reactions: [{count: 1, emoji: {name: "🔥"}, me: true}],
		});
		m.giveData({
			id: "500",
			author: {id: "300", username: "Someone"},
			content: "edited",
			reactions: [{count: 1, emoji: {name: "🔥"}, me: false}],
		} as never);

		expect(m.reactions[0].me).toBe(false);
	});
});

describe("giveData components error isolation (#280 low 4)", () => {
	it("clears stale components when a throwing edit fails to construct Components", () => {
		const stale = Object.create(Components.prototype) as InstanceType<typeof Components>;
		const m = message({components: stale});
		vi.spyOn(Components.prototype, "toComp").mockImplementationOnce(() => {
			throw new Error("bad component");
		});
		const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});

		m.giveData({
			id: "500",
			author: {id: "300", username: "Someone"},
			content: "edited",
			components: [{type: 1}],
		} as never);

		expect(m.components).toBeUndefined();
		expect(errSpy).toHaveBeenCalled();
	});
});

describe("giveData nonce normalization (PR #317(4))", () => {
	it("coerces numeric nonces (including 0) to strings and clears null nonces", () => {
		const m = message({});

		m.giveData({
			id: "500",
			author: {id: "300", username: "Someone"},
			content: "a",
			nonce: 987654,
		} as never);
		expect(m.nonce).toBe("987654");

		m.giveData({
			id: "500",
			author: {id: "300", username: "Someone"},
			content: "b",
			nonce: 0,
		} as never);
		expect(m.nonce).toBe("0");

		m.giveData({
			id: "500",
			author: {id: "300", username: "Someone"},
			content: "c",
			nonce: null,
		} as never);
		expect(m.nonce).toBe("");
	});
});

describe("a message in a DM", () => {
	/** A DM message (the fixture's guild is @me, which has no `member`) saying nothing in
	 * particular, mentioning `mentions`. */
	function dmMessage(mentions: string[]) {
		return message({
			content: {
				makeHTML: () => document.createElement("div"),
				rawString: "",
				textContent: "",
				onUpdate: () => {},
			},
			mentions: new Set(mentions),
			mention_roles: new Set(),
			mention_everyone: false,
		});
	}

	it("that mentions the local user is highlighted as a mention", () => {
		const div = document.createElement("div");
		const m = dmMessage(["me"]);
		expect(m.guild.member).toBeUndefined();

		m.generateMessage(undefined, false, div);

		expect(div.classList.contains("mentioned")).toBe(true);
	});

	it("that mentions someone else isn't highlighted (negative control)", () => {
		const div = document.createElement("div");

		dmMessage(["someone-else"]).generateMessage(undefined, false, div);

		expect(div.classList.contains("mentioned")).toBe(false);
	});
});

describe("getmessage rejection handling in generateMessage (L031.1)", () => {
	async function collectUnhandledRejections(run: () => void): Promise<unknown[]> {
		const unhandled: unknown[] = [];
		const onUnhandled = (e: PromiseRejectionEvent) => {
			e.preventDefault();
			unhandled.push(e.reason);
		};
		window.addEventListener("unhandledrejection", onUnhandled);
		try {
			run();
			await new Promise((r) => setTimeout(r, 30));
			return unhandled;
		} finally {
			window.removeEventListener("unhandledrejection", onUnhandled);
		}
	}

	function renderableMessage(fields: Record<string, unknown>) {
		return message({
			content: {
				makeHTML: () => document.createElement("div"),
				rawString: "",
				textContent: "",
				onUpdate: () => {},
			},
			author: {
				id: "300",
				username: "Someone",
				name: "Someone",
				bind: () => {},
				subName: () => {},
				buildpfp: () => document.createElement("img"),
				getCustomBadges: () => Promise.resolve([]),
			},
			mentions: new Set<string>(),
			mention_roles: new Set<string>(),
			mention_everyone: false,
			getTimeStamp: () => 0,
			timestamp: "2026-01-01T00:00:00.000Z",
			...fields,
		});
	}

	it("catches a rejecting getmessage at the thread-starter (type 21), reply-preview, and poll-result (type 46) sites", async () => {
		const {I18n} = await import("./i18n");
		await I18n.done;
		const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});

		// 1. type === 21 (thread starter message via channel.parent.getmessage)
		const threadStarter = renderableMessage({
			type: 21,
			message_reference: {message_id: "111"},
		});
		(threadStarter.channel as unknown as {parent: {getmessage: () => Promise<never>}}).parent = {
			getmessage: () => Promise.reject(new Error("malformed thread starter")),
		};

		// 2. reply preview (type 19 with message_reference)
		const replyMsg = renderableMessage({
			type: 19,
			message_reference: {message_id: "222"},
		});
		(replyMsg.channel as unknown as {getmessage: () => Promise<never>}).getmessage = () =>
			Promise.reject(new Error("malformed reply target"));

		// 3. type === 46 (poll result message)
		const pollResult = renderableMessage({
			type: 46,
			message_reference: {message_id: "333"},
		});
		(pollResult.channel as unknown as {getmessage: () => Promise<never>}).getmessage = () =>
			Promise.reject(new Error("malformed poll message"));

		const replyDiv = document.createElement("div");
		const unhandled = await collectUnhandledRejections(() => {
			threadStarter.generateMessage(undefined, false, document.createElement("div"));
			replyMsg.generateMessage(undefined, false, replyDiv);
			pollResult.generateMessage(undefined, false, document.createElement("div"));
		});

		expect(unhandled).toEqual([]);
		expect(errSpy).toHaveBeenCalledTimes(3);
		expect(errSpy.mock.calls.map((c) => String(c[0]))).toEqual([
			expect.stringContaining("thread starter"),
			expect.stringContaining("reply target"),
			expect.stringContaining("poll message"),
		]);
		expect(replyDiv.querySelector(".replyflex")?.textContent).toContain(I18n.message.deleted());
	});
});
