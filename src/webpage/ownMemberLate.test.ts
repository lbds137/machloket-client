import {afterEach, expect, it, vi} from "vitest";
import type {memberjson} from "./jsontypes";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first).
const {Localuser} = await import("./localuser");
const {User} = await import("./user");
const {Guild} = await import("./guild");
const {Member} = await import("./member");
const {I18n} = await import("./i18n");
await I18n.done;

type Answer = object | undefined;

afterEach(() => {
	vi.restoreAllMocks();
	document.body.replaceChildren();
});

const me = {id: "100", username: "me", discriminator: "0001", avatar: null};
const own = (roles: string[] = []) => ({
	user: me,
	guild_id: "1",
	roles,
	joined_at: "2020-01-01T00:00:00.000Z",
});
// VIEW_CHANNEL
const everyone = {id: "1", name: "@everyone", permissions: "1024", position: 0, color: 0};

/** Server "1" with an unread channel, as READY builds it: your membership is asked for, and each
 * request takes the next of these answers. Unasked, READY came without it, or with this one. */
async function openServer(
	answers: (Answer | Promise<Answer>)[],
	asked: boolean | ReturnType<typeof own> = true,
) {
	const lu = Object.assign(Object.create(Localuser.prototype), {
		initialized: true,
		info: {api: "http://own-member.test/api/v9"},
		userMap: new Map(),
		channelids: new Map(),
		guildids: new Map(),
		guilds: [],
		messages: new Map(),
		presences: new Map(),
		unknownRead: new Map(),
		inrelation: new Set(),
		userinfo: {localuserStore: {guilds: {}}},
		takeKeptFiles: () => undefined,
		memberListUpdate: () => {},
		memberListQue: () => {},
		resolvemember: vi.fn(async () => answers.shift()),
	}) as InstanceType<typeof Localuser>;
	const user = new User(me as never, lu);
	lu.user = user;
	const guild = new Guild(
		{
			id: "1",
			properties: {id: "1", name: "server", owner_id: "200"},
			roles: [everyone],
			channels: [
				{
					id: "10",
					type: 0,
					guild_id: "1",
					name: "general",
					position: 0,
					permission_overwrites: [],
					last_message_id: "1553128655016763450",
				},
			],
			threads: [],
			stickers: [],
		} as never,
		lu,
		asked === true ? user : ((asked || undefined) as memberjson | undefined),
	);
	lu.guildids.set("1", guild);
	const icon = document.createElement("div");
	icon.append(document.createElement("div"));
	guild.unreads(icon);
	const marked = () => icon.children[0].classList.contains("notiunread");
	return {lu, guild, marked, settled: () => guild.memberReady};
}

it("a membership that lands after the server icon was drawn marks it unread", async () => {
	let land = (_: Answer) => {};
	const {guild, marked, settled} = await openServer([new Promise<Answer>((res) => (land = res))]);
	expect(marked()).toBe(false);

	land(own());
	await settled();

	expect(guild.member).toBeDefined();
	expect(marked()).toBe(true);
});

it.each([
	[
		"a change to your roles",
		(guild: InstanceType<typeof Guild>) => guild.memberupdate(own() as never),
	],
	[
		"a message of yours",
		(guild: InstanceType<typeof Guild>) => void Member.new(own() as never, guild),
	],
])("after a failed request, %s fills your membership in", async (_, event) => {
	const {guild, marked, settled} = await openServer([undefined]);
	await settled();
	expect(guild.member).toBeUndefined();

	event(guild);

	await vi.waitFor(() => expect(guild.member?.id).toBe("100"));
	expect(marked()).toBe(true);
});

it.each([
	["after a failed request, opening the server asks again", true],
	["a membership READY left out is asked for when the server is opened", false],
])("%s", async (_, asked) => {
	const {lu, guild, marked, settled} = await openServer([asked ? undefined : own(), own()], asked);
	await settled();
	expect(guild.member).toBeUndefined();
	const loading = document.createElement("div");
	loading.id = "loadingdiv";
	document.body.append(loading);
	vi.spyOn(guild, "standDownComposer").mockImplementation(() => {});
	const pick = vi.spyOn(guild.channels[0], "getHTML").mockResolvedValue(undefined as never);

	await guild.loadChannel("10");

	expect(guild.member?.id).toBe("100");
	expect(marked()).toBe(true);
	expect(pick).toHaveBeenCalledOnce();
	expect(lu.resolvemember).toHaveBeenCalledTimes(asked ? 2 : 1);
});

it("events during a request that then fails still fill your membership in", async () => {
	let land = (_: Answer) => {};
	const {guild, marked, settled} = await openServer([new Promise<Answer>((res) => (land = res))]);
	guild.memberupdate(own() as never);
	guild.memberupdate(own(["5"]) as never);

	land(undefined);
	await settled();

	await vi.waitFor(() => expect(guild.member?.roleIds).toEqual(new Set(["5"])));
	expect(guild.members.size).toBe(1);
	expect(marked()).toBe(true);
});

it.each([
	["fails", undefined],
	["succeeds", own(["4"])],
])("role updates during a request that %s all reach the channel list", async (_, answer) => {
	let land = (_: Answer) => {};
	const {lu, guild} = await openServer([new Promise<Answer>((res) => (land = res))]);
	lu.lookingguild = guild;
	const drawn: string[][] = [];
	vi.spyOn(guild, "redrawChannelList").mockImplementation(() => {
		drawn.push([...(guild.member?.roleIds ?? [])]);
	});
	guild.memberupdate(own(["5"]) as never);
	guild.memberupdate(own(["6"]) as never);

	land(answer);

	await vi.waitFor(() => expect(guild.member?.roleIds).toEqual(new Set(["6"])));
	await new Promise((res) => setTimeout(res));
	expect(drawn.at(-1)).toEqual(["6"]);
});

it("a lookup of yourself made elsewhere fills your membership in", async () => {
	const {lu, guild, marked, settled} = await openServer([own()], false);
	await settled();

	const member = await Member.resolveMember(lu.user, guild);

	expect(member).toBeDefined();
	expect(guild.member).toBe(member);
	expect(marked()).toBe(true);
});

it("a membership READY carries lands once the channels are there", async () => {
	const channels: number[] = [];
	const landed = Guild.prototype.ownMemberLanded;
	vi.spyOn(Guild.prototype, "ownMemberLanded").mockImplementation(function (
		this: InstanceType<typeof Guild>,
		member,
	) {
		channels.push(this.channels.length);
		landed.call(this, member);
	});

	const {lu, guild, marked, settled} = await openServer([], own());
	await settled();

	expect(channels[0]).toBe(1);
	expect(guild.member?.id).toBe("100");
	expect(marked()).toBe(true);
	expect(lu.resolvemember).not.toHaveBeenCalled();
});

it.each([
	["READY left out isn't reported as a failed request", false, 0],
	["whose request failed is reported", true, 1],
])("a membership %s", async (_, asked, times) => {
	const error = vi.spyOn(console, "error").mockImplementation(() => {});
	const {settled} = await openServer([undefined], asked);
	await settled();

	expect(error.mock.calls.filter(([said]) => /unable to resolve/.test(said))).toHaveLength(times);
});

it("a failed lookup still on record doesn't hold up an answer that has the member", async () => {
	const {lu, guild, settled} = await openServer([], false);
	await settled();
	lu.user.members.set(guild, Promise.resolve(undefined));
	const create = Member.new;
	let calls = 0;
	// Bounded: calling itself without end would hang the page rather than fail the test.
	vi.spyOn(Member, "new").mockImplementation(async (json, owner) =>
		++calls > 5 ? undefined : create.call(Member, json, owner),
	);

	const member = await Member.new(own() as never, guild);

	expect(member?.id).toBe("100");
	expect(guild.member).toBe(member);
});

it("another member's arrival isn't taken for yours", async () => {
	const {guild, settled} = await openServer([undefined]);
	await settled();

	await Member.new({...own(), user: {...me, id: "300", username: "ann"}} as never, guild);

	expect(guild.member).toBeUndefined();
});
