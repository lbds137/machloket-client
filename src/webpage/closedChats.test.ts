import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first).
await import("./localuser");
const {listsClosedChats, showClosedChats} = await import("./closedChats");
const {Direct} = await import("./direct");
const {SnowFlake} = await import("./snowflake");
const {User} = await import("./user");
const {I18n} = await import("./i18n");
await I18n.done;

const API = "http://closed.test/api/v9";

afterEach(() => {
	vi.restoreAllMocks();
	document.body.replaceChildren();
});

function fakeLocaluser() {
	const localuser = {
		info: {api: API, cdn: "http://closed.test"},
		headers: {},
		perminfo: {guilds: {}},
		userMap: new Map(),
		guilds: [],
		guildids: new Map([["@me", {channels: []}]]),
		channelids: new Map(),
		showChannel: vi.fn(async (_id: string) => {}),
	} as any;
	localuser.user = new User(account("1", "me"), localuser, true);
	return localuser;
}

const account = (id: string, username: string, discriminator = "0001") =>
	({id, username, discriminator, avatar: null}) as never;

/** Chat number `n`; a higher one is newer. */
const chat = (n: number, recipients: object[] = [account(String(5000 + n), `user${n}`)]) => ({
	id: String(1000 + n),
	type: 1,
	recipients,
	last_message_id: SnowFlake.DateToID(new Date(Date.UTC(2026, 0, 1) + n * 86_400_000)),
});

/** Answers the list requests in turn, then with an empty page. Returns the queries sent. */
function serve(...pages: (() => Response)[]) {
	const queries: Record<string, string>[] = [];
	vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
		const url = new URL(input instanceof Request ? input.url : String(input));
		if (url.origin + url.pathname !== `${API}/users/@me/channels/closed`) return notFound();
		queries.push(Object.fromEntries(url.searchParams));
		return (pages.shift() ?? (() => Response.json([])))();
	});
	return queries;
}

const notFound = () => Response.json({message: "404 endpoint not found", code: 404}, {status: 404});
const rows = () => [...document.querySelectorAll(".closedChats li")];
const names = () => rows().map((row) => row.querySelector("span.ellipsis")?.textContent);
const status = () => document.querySelector(".closedChats [role=status]")?.textContent;
const more = () => document.querySelector<HTMLButtonElement>(".closedChats > button")!;

describe("whether the server lists closed chats", () => {
	it.each([
		["it answers the list", () => Response.json([]), true],
		["it has no such route", notFound, false],
		["it is failing", () => new Response("", {status: 502}), undefined],
		["it can't be reached", () => Promise.reject(new TypeError("offline")) as never, undefined],
	])("%s", async (_, answer, expected) => {
		serve(answer);
		expect(await listsClosedChats(fakeLocaluser())).toBe(expected);
	});
});

describe("the button in the Direct Messages header", () => {
	const makeButton = (direct: InstanceType<typeof Direct>) =>
		(direct as any).makeClosedChatsButton() as HTMLButtonElement;
	const makeDirect = () => new Direct([], fakeLocaluser());

	it("shows once the server has answered, and asks it only once", async () => {
		const queries = serve(() => Response.json([]));
		const direct = makeDirect();
		const first = makeButton(direct);
		expect(first.hidden).toBe(true);
		await vi.waitFor(() => expect(first.hidden).toBe(false));
		const second = makeButton(direct);
		await vi.waitFor(() => expect(second.hidden).toBe(false));
		expect(queries).toHaveLength(1);
	});

	it("stays hidden on a server without the list, and doesn't ask again", async () => {
		const queries = serve(notFound);
		const direct = makeDirect();
		const first = makeButton(direct);
		await (direct as any).closedChatsListed;
		const second = makeButton(direct);
		await (direct as any).closedChatsListed;
		expect([first.hidden, second.hidden]).toEqual([true, true]);
		expect(queries).toHaveLength(1);
	});

	it("asks again on the next draw after a failure", async () => {
		serve(
			() => new Response("", {status: 502}),
			() => Response.json([]),
		);
		const direct = makeDirect();
		makeButton(direct);
		await vi.waitFor(() => expect((direct as any).closedChatsListed).toBeUndefined());
		const second = makeButton(direct);
		await vi.waitFor(() => expect(second.hidden).toBe(false));
	});
});

describe("the list", () => {
	it("names each chat and dates it by its last message, your own notes included", async () => {
		serve(() =>
			Response.json([chat(3), chat(2, [account("9", "Deleted User", "0000")]), chat(1, [])]),
		);
		await showClosedChats(fakeLocaluser());
		expect(names()).toEqual(["user3", "Deleted User", "me"]);
		const day = new Intl.DateTimeFormat(I18n.locale, {dateStyle: "medium"}).format(
			SnowFlake.stringToUnixTime(chat(3).last_message_id),
		);
		expect(rows()[0].querySelector("small")?.textContent).toBe(I18n.DMs.lastMessage(day));
		const reopen = rows()[0].querySelector("button")!;
		expect(reopen.getAttribute("aria-label")).toContain("user3");
		expect(reopen.ariaDescribedByElements).toEqual([rows()[0].querySelector("small")]);
		expect(status()).toBe("");
	});

	it("says so when there are none", async () => {
		serve();
		await showClosedChats(fakeLocaluser());
		expect(status()).toBe(I18n.DMs.noClosedChats());
		expect(more().hidden).toBe(true);
	});

	it("goes on after a short page, up to the empty one", async () => {
		const queries = serve(
			() => Response.json([chat(5), chat(4)]),
			() => Response.json([chat(3)]),
		);
		await showClosedChats(fakeLocaluser());
		expect(names()).toEqual(["user5", "user4", "user3"]);
		expect(queries).toEqual([
			{limit: "50"},
			{limit: "50", before: chat(4).last_message_id},
			{limit: "50", before: chat(3).last_message_id},
		]);
	});

	it("stops at a full page until asked for more, and then focuses the first new chat", async () => {
		const page = Array.from({length: 50}, (_, i) => chat(100 - i));
		const queries = serve(
			() => Response.json(page),
			() => Response.json([chat(7)]),
		);
		await showClosedChats(fakeLocaluser());
		expect(rows()).toHaveLength(50);
		expect(queries).toHaveLength(1);
		expect(more().hidden).toBe(false);

		more().focus();
		more().click();
		await vi.waitFor(() => expect(more().hidden).toBe(true));
		expect(names().at(-1)).toBe("user7");
		expect(document.activeElement).toBe(rows()[50].querySelector("button"));
	});

	it("stops when a server ignores `before` and repeats itself", async () => {
		const same = () => Response.json([chat(2), chat(1)]);
		const queries = serve(same, same, same, same);
		await showClosedChats(fakeLocaluser());
		expect(rows()).toHaveLength(2);
		expect(queries).toHaveLength(2);
	});

	it("leaves out what isn't a chat, and goes on after it", async () => {
		const queries = serve(
			() =>
				Response.json([null, {...chat(9), last_message_id: null}, chat(8, [{}]), chat(8, [null!])]),
			() => Response.json([chat(1), chat(1)]),
		);
		await showClosedChats(fakeLocaluser());
		expect(names()).toEqual(["user1"]);
		expect(queries[1].before).toBe(chat(8).last_message_id);
	});

	it("keeps what it has when a page fails, and tries that page again", async () => {
		const queries = serve(
			() => Response.json([chat(2)]),
			() => Response.json({message: "Slow down"}, {status: 500}),
			() => Response.json([chat(1)]),
		);
		await showClosedChats(fakeLocaluser());
		expect(names()).toEqual(["user2"]);
		expect(status()).toBe(I18n.requestFailed("Slow down"));
		expect(more().textContent).toBe(I18n.tryAgain());

		more().click();
		await vi.waitFor(() => expect(names()).toEqual(["user2", "user1"]));
		expect(queries[2]).toEqual(queries[1]);
		await vi.waitFor(() => expect(status()).toBe(""));
	});
});

describe("Reopen", () => {
	let localuser: ReturnType<typeof fakeLocaluser>;
	let opendm: ReturnType<typeof vi.spyOn>;
	beforeEach(async () => {
		localuser = fakeLocaluser();
		serve(() => Response.json([chat(2), chat(1, [])]));
		await showClosedChats(localuser);
		opendm = vi.spyOn(User.prototype, "opendm");
	});
	const press = (row: number) => rows()[row].querySelector("button")!.click();
	const dialogs = () => document.querySelectorAll(".background:not(.removeElm)").length;

	it("opens that chat, once, and closes the list at once", () => {
		opendm.mockReturnValue(new Promise(() => {}));
		press(0);
		expect(dialogs()).toBe(0);
		press(0);
		press(1);
		expect(opendm.mock.contexts.map((user: any) => user.id)).toEqual(["5002"]);
	});

	it("reopens your own notes with your own id", () => {
		opendm.mockResolvedValue(undefined);
		press(1);
		expect(opendm.mock.contexts.map((user: any) => user.id)).toEqual(["1"]);
	});
});
