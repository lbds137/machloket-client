import {afterEach, beforeAll, describe, expect, it, vi} from "vitest";
import {captureRequests} from "./test/setup";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first).
await import("./localuser");
const {Guild} = await import("./guild");
const {Channel} = await import("./channel");
const {Permissions} = await import("./permissions");
const {Role, RoleList} = await import("./role");
const {Search} = await import("./search");
const {I18n} = await import("./i18n");
const {isolate} = await import("./utils/bidi");
const {CLOSING} = await import("./utils/layers");

const API = "http://concurrent.test/api/v9";
const ROLE_URL = API + "/guilds/g1/roles/r1";
const OVERWRITE_URL = API + "/channels/c1/permissions/r1";

const bit = (name: string) => 1n << BigInt(Permissions.permisions.indexOf(name as never));
const REACT = bit("ADD_REACTIONS");
const SEND = bit("SEND_MESSAGES");
const EMBED = bit("EMBED_LINKS");
const KICK = bit("KICK_MEMBERS");

type RoleListT = InstanceType<typeof RoleList>;

beforeAll(() => I18n.done);
afterEach(() => {
	vi.restoreAllMocks();
	document.querySelectorAll("dialog, .PopUp, .background, .fixedsearch").forEach((e) => e.remove());
});

function makeGuild() {
	const guild = Object.assign(Object.create(Guild.prototype), {
		id: "g1",
		headers: {},
		roles: [],
		roleids: new Map(),
		owner: {
			info: {api: API},
			channelids: new Map(),
			userMap: new Map(),
			getUser: async () => undefined,
		},
	}) as InstanceType<typeof Guild>;
	vi.spyOn(guild, "recalcPrivate").mockImplementation(() => {});
	Object.assign(guild, {redrawForRoles: () => {}});
	addRole(guild, "r1", 0n);
	addRole(guild, "r2", 0n);
	return guild;
}
function addRole(guild: InstanceType<typeof Guild>, id: string, allow: bigint) {
	const role = Object.assign(Object.create(Role.prototype), {
		id,
		name: id,
		position: 1,
		color: 0,
		hoist: false,
		mentionable: false,
		permissions: new Permissions(allow.toString()),
		canManage: () => false,
		info: guild.info,
		owner: guild,
	}) as InstanceType<typeof Role>;
	guild.roles.push(role);
	guild.roleids.set(id, role);
	return role;
}

/** Clicks a switch: for an overwrite, `state` picks deny, unset or allow. */
function flip(list: RoleListT, name: string, state?: -1 | 0 | 1) {
	const toggle = list.permToggles.find((t) => t.rolejson.name === name)!;
	const buttons = toggle.generateHTML().querySelectorAll("button");
	buttons[state === undefined ? 0 : state + 1].click();
}

/** The permissions marked as changed by someone else, on the page of the open entry. */
function marked(list: RoleListT) {
	const page = list.options.generateHTML();
	return [...page.querySelectorAll(".permRow")]
		.filter((row) => row.querySelector(".permNote")?.textContent === I18n.role.changedElsewhere())
		.map((row) => row.querySelector(".permName")!.textContent);
}
const readable = (name: "ADD_REACTIONS" | "SEND_MESSAGES") =>
	I18n.permissions.readableNames[name]();

/** Role saves that stay unanswered until the test answers each one, in order. */
function heldRequests() {
	const answers: ((status: number) => void)[] = [];
	const sent = captureRequests(
		ROLE_URL,
		() =>
			new Promise<Response>((res) =>
				answers.push((status) => res(new Response(status === 200 ? "{}" : null, {status}))),
			),
	);
	return {answers, sent};
}

/** The server's role editor open on r1, and another moderator's change to a role. */
function roleEditor(allow: bigint) {
	const guild = makeGuild();
	const role = guild.roleids.get("r1")!;
	role.permissions.allow = allow;
	const list = new RoleList(
		guild.roles.map((r) => [r, r.permissions]),
		guild,
		guild.updateRolePermissions.bind(guild),
		false,
	);
	list.handleString("r1");
	const update = (id: string, bits: bigint) =>
		guild.updateRole({
			id,
			name: id,
			position: 1,
			color: 0,
			hoist: false,
			permissions: bits.toString(),
		} as Parameters<typeof guild.updateRole>[0]);
	return {list, role, update};
}

type Overwrites = Record<string, [allow: bigint, deny: bigint]>;

/** A channel's permission editor open on r1, and the channel updates the server sends. */
async function channelEditor(overwrites: Overwrites) {
	const guild = makeGuild();
	const channel = Object.assign(Object.create(Channel.prototype), {
		id: "c1",
		headers: {},
		permission_overwrites: new Map(),
		permission_overwritesar: [],
		overwriteTypes: new Map(),
		nameSpan: {deref: () => undefined},
		owner: guild,
		renderIcon: () => {},
		slowmode: () => {},
		refreshComposerLock: () => {},
		fireEvents: () => {},
		croleUpdate: () => {},
	}) as InstanceType<typeof Channel>;
	const update = (next: Overwrites) =>
		channel.updateChannel({
			type: 0,
			name: "general",
			position: 0,
			permission_overwrites: Object.entries(next).map(([id, [allow, deny]]) => ({
				id,
				type: 0,
				allow: allow.toString(),
				deny: deny.toString(),
			})),
		} as never);
	update(overwrites);
	const list = new RoleList(
		await channel.getOverwrites(),
		guild,
		channel.updateRolePermissions.bind(channel),
		channel,
	);
	list.handleString("r1");
	return {list, channel, guild, update};
}

describe("a role's permissions, edited by two moderators", () => {
	it("a save keeps what the other one changed since the editor opened", async () => {
		const sent = captureRequests(ROLE_URL, () => Response.json({}));
		const {list, update} = roleEditor(KICK | SEND);

		update("r1", SEND); // Kick taken away elsewhere
		flip(list, "ADD_REACTIONS");
		await list.save();

		expect(sent).toEqual([{permissions: (SEND | REACT).toString()}]);
	});

	it("the open switches follow the other one's change, except those edited here", () => {
		const {list, update} = roleEditor(KICK);
		flip(list, "ADD_REACTIONS");
		const kick = list.permToggles.find((t) => t.rolejson.name === "KICK_MEMBERS")!;
		const button = kick.generateHTML().querySelector("button")!;
		expect(button.classList.contains("active")).toBe(true);

		update("r1", SEND);

		expect(button.classList.contains("active")).toBe(false);
		expect(list.permission.allow).toBe(SEND | REACT);
	});

	it("a change to another role leaves the open switches alone", () => {
		const {list, update} = roleEditor(KICK);

		update("r2", SEND);

		expect(list.permission.allow).toBe(KICK);
	});

	it("a refused save goes back to the bits as they are now, not as they were", async () => {
		captureRequests(ROLE_URL, () => new Response(null, {status: 403}));
		const {list, update} = roleEditor(KICK);
		flip(list, "ADD_REACTIONS");
		update("r1", SEND);

		await list.save();

		expect(list.permission.allow).toBe(SEND);
	});

	it("a change that lands before the save's answer isn't overwritten by the saved bits", async () => {
		let answer!: () => void;
		captureRequests(
			ROLE_URL,
			() => new Promise<Response>((res) => (answer = () => res(Response.json({})))),
		);
		const {list, role, update} = roleEditor(0n);
		flip(list, "ADD_REACTIONS");
		const saving = list.save();
		await vi.waitFor(() => expect(answer).toBeDefined());

		update("r1", REACT); // this save, reported before it is answered
		update("r1", REACT | SEND); // then someone else's
		answer();
		await saving;

		expect(role.permissions.allow).toBe(REACT | SEND);
		expect(list.permission.allow).toBe(REACT | SEND);
	});

	it("a switch flipped back while its save is in flight stays flipped back", async () => {
		const answers: (() => void)[] = [];
		const sent = captureRequests(
			ROLE_URL,
			() => new Promise<Response>((res) => answers.push(() => res(Response.json({})))),
		);
		const {list, update} = roleEditor(0n);
		flip(list, "ADD_REACTIONS");
		const saving = list.save();
		await vi.waitFor(() => expect(answers).toHaveLength(1));

		flip(list, "ADD_REACTIONS");
		update("r1", REACT);
		answers[0]();
		await saving;
		expect(list.permission.allow).toBe(0n);

		const second = list.save();
		await vi.waitFor(() => expect(answers).toHaveLength(2));
		answers[1]();
		await second;
		expect(sent.at(-1)).toEqual({permissions: "0"});
	});

	it("a second save sent before the first is answered carries the first one's switch", async () => {
		const answers: (() => void)[] = [];
		const sent = captureRequests(
			ROLE_URL,
			() => new Promise<Response>((res) => answers.push(() => res(Response.json({})))),
		);
		const {list} = roleEditor(0n);
		flip(list, "ADD_REACTIONS");
		const first = list.save();
		await vi.waitFor(() => expect(answers).toHaveLength(1));
		flip(list, "SEND_MESSAGES");
		const second = list.save();
		answers[0]();
		await first;
		await vi.waitFor(() => expect(answers).toHaveLength(2));
		answers[1]();
		await second;

		expect(sent).toEqual([
			{permissions: REACT.toString()},
			{permissions: (REACT | SEND).toString()},
		]);
		expect(list.permission.allow).toBe(REACT | SEND);
	});

	it("a refusal answered after another role was opened leaves that role's edits alone", async () => {
		const {answers} = heldRequests();
		const sentToR2 = captureRequests(API + "/guilds/g1/roles/r2", () => Response.json({}));
		const {list, update} = roleEditor(0n);
		update("r2", KICK);
		flip(list, "ADD_REACTIONS");
		const saving = list.save();
		await vi.waitFor(() => expect(answers).toHaveLength(1));

		list.handleString("r2");
		flip(list, "SEND_MESSAGES");
		answers[0](403);
		await saving;

		expect(list.permission.allow).toBe(KICK | SEND);
		// The refused switch isn't one of this role's edits: it still follows the server.
		update("r2", KICK | REACT);
		expect(list.permission.allow).toBe(KICK | REACT | SEND);
		const second = list.save();
		await vi.waitFor(() => expect(sentToR2).toHaveLength(1));
		await second;
		expect(sentToR2).toEqual([{permissions: (KICK | REACT | SEND).toString()}]);
	});

	it("a save in flight keeps its switches on when someone else's change arrives first", async () => {
		const {answers} = heldRequests();
		const {list, update} = roleEditor(KICK);
		flip(list, "ADD_REACTIONS");
		const saving = list.save();
		await vi.waitFor(() => expect(answers).toHaveLength(1));

		update("r1", KICK | SEND);
		expect(list.permission.allow).toBe(KICK | SEND | REACT);
		// Also when the role is left and opened again meanwhile.
		list.handleString("r2");
		list.handleString("r1");
		expect(list.permission.allow).toBe(KICK | SEND | REACT);

		answers[0](200);
		await saving;
	});

	it("a refusal leaves every newer switch, and the refused one, to be saved", async () => {
		const {answers, sent} = heldRequests();
		const {list, update} = roleEditor(KICK);
		flip(list, "ADD_REACTIONS");
		const saving = list.save();
		await vi.waitFor(() => expect(answers).toHaveLength(1));
		update("r1", 0n); // Kick taken away elsewhere...
		flip(list, "KICK_MEMBERS"); // ...and put back here, not saved yet

		answers[0](403);
		await saving;
		expect(list.permission.allow).toBe(REACT | KICK);

		const second = list.save();
		await vi.waitFor(() => expect(answers).toHaveLength(2));
		answers[1](200);
		await second;
		expect(sent.at(-1)).toEqual({permissions: (REACT | KICK).toString()});
	});

	it("two refusals in a row leave both saves' switches to be saved again", async () => {
		const {answers} = heldRequests();
		const {list} = roleEditor(0n);
		flip(list, "ADD_REACTIONS");
		const first = list.save();
		await vi.waitFor(() => expect(answers).toHaveLength(1));
		flip(list, "SEND_MESSAGES");
		const second = list.save();
		flip(list, "EMBED_LINKS");

		answers[0](403);
		await first;
		await vi.waitFor(() => expect(answers).toHaveLength(2));
		answers[1](403);
		await second;

		expect(list.permission.allow).toBe(REACT | SEND | EMBED);
	});

	it("a queued save leaves out the switch refused before it, and keeps someone else's", async () => {
		const {answers, sent} = heldRequests();
		const {list, update} = roleEditor(0n);
		flip(list, "ADD_REACTIONS");
		const first = list.save();
		await vi.waitFor(() => expect(answers).toHaveLength(1));
		flip(list, "SEND_MESSAGES");
		const second = list.save();

		update("r1", KICK);
		answers[0](403);
		await first;
		await vi.waitFor(() => expect(answers).toHaveLength(2));
		answers[1](200);
		await second;

		expect(sent.at(-1)).toEqual({permissions: (SEND | KICK).toString()});
		expect(list.permission.allow).toBe(SEND | KICK);
	});

	it("a switch edited here stays edited when someone else sets it the same, then back", async () => {
		const sent = captureRequests(ROLE_URL, () => Response.json({}));
		const {list, update} = roleEditor(0n);
		flip(list, "ADD_REACTIONS");

		update("r1", REACT);
		update("r1", 0n);
		expect(list.permission.allow).toBe(REACT);

		await list.save();
		expect(sent).toEqual([{permissions: REACT.toString()}]);
	});

	it("a switch flipped back is no longer an edit, whatever arrived in between", async () => {
		const sent = captureRequests(ROLE_URL, () => Response.json({}));
		const {list, update} = roleEditor(0n);
		flip(list, "ADD_REACTIONS");
		update("r1", KICK);
		flip(list, "ADD_REACTIONS");

		update("r1", KICK | REACT); // now set elsewhere
		expect(list.permission.allow).toBe(KICK | REACT);
		await list.save();
		expect(sent).toEqual([]);
	});

	it("a refused switch that a later save covers doesn't stay an edit", async () => {
		const {answers} = heldRequests();
		const {list, update} = roleEditor(0n);
		flip(list, "ADD_REACTIONS");
		const first = list.save();
		await vi.waitFor(() => expect(answers).toHaveLength(1));
		flip(list, "ADD_REACTIONS");
		const second = list.save();
		flip(list, "EMBED_LINKS");

		answers[0](403);
		await first;
		await vi.waitFor(() => expect(answers).toHaveLength(2));
		answers[1](200);
		await second;

		update("r1", REACT); // set elsewhere afterwards
		expect(list.permission.allow).toBe(REACT | EMBED);
	});
});

describe("a channel overwrite, edited by two moderators", () => {
	it("a save keeps a lock the other one put on since the editor opened", async () => {
		const sent = captureRequests(OVERWRITE_URL, () => new Response(null, {status: 204}));
		const {list, update} = await channelEditor({r1: [EMBED, 0n]});

		update({r1: [EMBED, SEND]}); // Send Messages denied elsewhere
		flip(list, "ADD_REACTIONS", 1);
		await list.save();

		expect(sent).toMatchObject([{allow: (EMBED | REACT).toString(), deny: SEND.toString()}]);
	});

	it("a second save keeps the lock too", async () => {
		const sent = captureRequests(OVERWRITE_URL, () => new Response(null, {status: 204}));
		const {list, update} = await channelEditor({r1: [EMBED, 0n]});

		flip(list, "ADD_REACTIONS", 1);
		update({r1: [EMBED, SEND]});
		await list.save();
		flip(list, "EMBED_LINKS", 0);
		await list.save();

		expect(sent.at(-1)).toMatchObject({allow: REACT.toString(), deny: SEND.toString()});
	});

	it("the open switches follow a changed overwrite", async () => {
		const {list, update} = await channelEditor({r1: [EMBED, 0n]});

		update({r1: [0n, SEND]});

		expect([list.permission.allow, list.permission.deny]).toEqual([0n, SEND]);
	});

	it("an entry opened after it changed shows the change", async () => {
		const {list, update} = await channelEditor({r1: [EMBED, 0n], r2: [0n, 0n]});
		list.handleString("r2");
		update({r1: [EMBED, SEND], r2: [0n, 0n]});

		list.handleString("r1");

		expect([list.permission.allow, list.permission.deny]).toEqual([EMBED, SEND]);
	});

	it("a switch both changed is saved one way only", async () => {
		const sent = captureRequests(OVERWRITE_URL, () => new Response(null, {status: 204}));
		const {list, update} = await channelEditor({r1: [0n, 0n]});

		flip(list, "SEND_MESSAGES", 1);
		update({r1: [0n, SEND]});
		await list.save();

		// Never both allowed and denied.
		expect(sent).toMatchObject([{allow: SEND.toString(), deny: "0"}]);
	});

	it("a change to the role itself doesn't reach its overwrite's switches", async () => {
		const {list, guild} = await channelEditor({r1: [EMBED, 0n]});

		guild.updateRole({
			id: "r1",
			name: "r1",
			position: 1,
			color: 0,
			hoist: false,
			permissions: KICK.toString(),
		} as Parameters<typeof guild.updateRole>[0]);

		expect(list.permission.allow).toBe(EMBED);
	});

	it("adding someone who already has an overwrite opens it and writes nothing", async () => {
		const sent = captureRequests(OVERWRITE_URL, () => new Response(null, {status: 204}));
		const {list, guild} = await channelEditor({r1: [EMBED, 0n]});
		const html = document.createElement("div");
		const opened = vi.spyOn(list, "generateHTMLArea").mockReturnValue(html);
		vi.spyOn(Search.prototype, "find").mockResolvedValue(guild.roleids.get("r1") as never);

		list.buttonListGen(html).querySelector<HTMLElement>(".addrole")!.click();

		await vi.waitFor(() => expect(opened).toHaveBeenCalledWith("r1", html));
		expect(sent).toEqual([]);
	});

	it("adding someone whose row hasn't arrived yet opens their own switches", async () => {
		const sent = captureRequests(OVERWRITE_URL, () => new Response(null, {status: 204}));
		const {list, guild, channel} = await channelEditor({r2: [KICK, 0n]});
		list.handleString("r2");
		channel.permission_overwrites.set("r1", new Permissions(EMBED.toString(), "0"));
		vi.spyOn(Search.prototype, "find").mockResolvedValue(guild.roleids.get("r1") as never);
		const panel = list.generateHTML();
		list.handleString("r2");
		flip(list, "ADD_REACTIONS", 1);
		const bar = list.warndiv;
		document.body.append(panel);

		panel.querySelector<HTMLElement>(".addrole")!.click();

		await vi.waitFor(() => expect(list.curid).toBe("r1"));
		expect(list.options.name).toBe("r1");
		expect(list.permission.allow).toBe(EMBED);
		// The other entry's unsaved bar goes, as when its row is left by a click.
		expect(bar?.isConnected ?? false).toBe(false);
		expect(sent).toEqual([]);
		panel.remove();
	});
});

describe("the note on a switch someone else changed too", () => {
	it("shows on a role's switch edited here, and not on one only they changed", () => {
		const {list, update} = roleEditor(KICK);
		flip(list, "ADD_REACTIONS");
		expect(marked(list)).toEqual([]);

		update("r1", REACT | SEND);

		expect(marked(list)).toEqual([readable("ADD_REACTIONS")]);
	});

	it("appears on the page already showing", async () => {
		const {list, update} = await channelEditor({r1: [0n, 0n]});
		flip(list, "SEND_MESSAGES", 1);
		const page = list.options.generateHTML();
		const notes = () => [...page.querySelectorAll(".permNote")].filter((n) => n.textContent).length;

		update({r1: [0n, SEND]});

		expect(notes()).toBe(1);
	});

	it("goes on save", async () => {
		captureRequests(OVERWRITE_URL, () => new Response(null, {status: 204}));
		const {list, update} = await channelEditor({r1: [0n, 0n]});
		flip(list, "SEND_MESSAGES", 1);
		update({r1: [0n, SEND]});
		expect(marked(list)).toEqual([readable("SEND_MESSAGES")]);

		const saving = list.save();

		expect(marked(list)).toEqual([]);
		await saving;
		update({r1: [SEND, 0n]});
		expect(marked(list)).toEqual([]);
	});

	it("goes on opening the entry again", async () => {
		const {list, update} = await channelEditor({r1: [0n, 0n], r2: [0n, 0n]});
		flip(list, "SEND_MESSAGES", 1);
		update({r1: [0n, SEND], r2: [0n, 0n]});
		expect(marked(list)).toEqual([readable("SEND_MESSAGES")]);

		list.handleString("r1");

		expect(marked(list)).toEqual([]);
	});

	it("goes when the switch is set back to the stored value", async () => {
		const {list, update} = await channelEditor({r1: [0n, 0n]});
		flip(list, "SEND_MESSAGES", 1);
		update({r1: [0n, SEND]});

		flip(list, "SEND_MESSAGES", -1);

		expect(marked(list)).toEqual([]);
	});

	it("doesn't show for the update this user's own save causes", async () => {
		const {answers} = heldRequests();
		const {list, update} = roleEditor(0n);
		flip(list, "ADD_REACTIONS");
		const saving = list.save();
		flip(list, "ADD_REACTIONS"); // back off, unsaved
		await vi.waitFor(() => expect(answers).toHaveLength(1));

		update("r1", REACT);
		answers[0](200);
		await saving;
		update("r1", REACT);

		expect(list.permission.allow).toBe(0n);
		expect(marked(list)).toEqual([]);
	});

	it("doesn't show for this user's own save when its answer comes before its update", async () => {
		const {answers} = heldRequests();
		const {list, update} = roleEditor(0n);
		flip(list, "ADD_REACTIONS");
		const saving = list.save();
		flip(list, "ADD_REACTIONS");
		await vi.waitFor(() => expect(answers).toHaveLength(1));

		answers[0](200);
		await saving;
		update("r1", REACT);

		expect(marked(list)).toEqual([]);
	});

	it("doesn't show for a refused save with newer edits waiting", async () => {
		const {answers} = heldRequests();
		const {list} = roleEditor(0n);
		vi.spyOn(list.options, "changed").mockImplementation(() => {});
		flip(list, "ADD_REACTIONS");
		const saving = list.save();
		flip(list, "SEND_MESSAGES");
		await vi.waitFor(() => expect(answers).toHaveLength(1));

		answers[0](403);
		await saving;

		expect(list.permission.allow).toBe(REACT | SEND);
		expect(marked(list)).toEqual([]);
	});

	it("doesn't show for this user's own save when another's update came before its answer", async () => {
		const {answers} = heldRequests();
		const {list, update} = roleEditor(0n);
		flip(list, "ADD_REACTIONS");
		const saving = list.save();
		flip(list, "ADD_REACTIONS");
		await vi.waitFor(() => expect(answers).toHaveLength(1));

		update("r1", SEND);
		answers[0](200);
		await saving;
		update("r1", SEND | REACT);
		expect(marked(list)).toEqual([]);

		// A change to the switch after that is someone else's.
		update("r1", SEND);
		expect(marked(list)).toEqual([readable("ADD_REACTIONS")]);
	});

	it("shows after a refused save on what someone else changed while it waited", async () => {
		const {answers} = heldRequests();
		const {list, update} = roleEditor(SEND);
		vi.spyOn(list.options, "changed").mockImplementation(() => {});
		flip(list, "SEND_MESSAGES");
		const saving = list.save();
		await vi.waitFor(() => expect(answers).toHaveLength(1));
		update("r1", 0n);
		update("r1", SEND);
		flip(list, "ADD_REACTIONS");

		answers[0](403);
		await saving;

		expect(marked(list)).toEqual([readable("SEND_MESSAGES")]);
	});

	it("comes back after a refused save that it showed before", async () => {
		captureRequests(OVERWRITE_URL, () => new Response(null, {status: 403}));
		const {list, update} = await channelEditor({r1: [0n, 0n]});
		vi.spyOn(list.options, "changed").mockImplementation(() => {});
		flip(list, "SEND_MESSAGES", 1);
		update({r1: [0n, SEND]});

		const saving = list.save();
		flip(list, "ADD_REACTIONS", 1);
		await saving;

		expect(marked(list)).toEqual([readable("SEND_MESSAGES")]);
	});

	it("doesn't show for either of two saves queued on one switch", async () => {
		const {answers} = heldRequests();
		const {list, update} = roleEditor(0n);
		flip(list, "ADD_REACTIONS");
		const first = list.save();
		flip(list, "ADD_REACTIONS");
		const second = list.save();
		flip(list, "ADD_REACTIONS"); // on again, unsaved
		await vi.waitFor(() => expect(answers).toHaveLength(1));

		update("r1", REACT);
		answers[0](200);
		await first;
		await vi.waitFor(() => expect(answers).toHaveLength(2));
		update("r1", 0n);
		answers[1](200);
		await second;

		expect(list.permission.allow).toBe(REACT);
		expect(marked(list)).toEqual([]);
	});

	/** r1 with an accepted ADD_REACTIONS save, answered after someone else's update. */
	async function savedBehindUpdate() {
		const {answers} = heldRequests();
		const {list, update} = roleEditor(0n);
		flip(list, "ADD_REACTIONS");
		const saving = list.save();
		await vi.waitFor(() => expect(answers).toHaveLength(1));
		update("r1", SEND);
		answers[0](200);
		await saving;
		vi.spyOn(list.options, "changed").mockImplementation(() => {});
		return {list, update};
	}

	it("doesn't show for a save whose update comes after another entry was opened", async () => {
		const {list, update} = await savedBehindUpdate();
		list.handleString("r2");
		list.handleString("r1");
		flip(list, "ADD_REACTIONS");

		update("r1", SEND | REACT);

		expect(marked(list)).toEqual([]);
	});

	it("shows for a switch whose saved value didn't come with the next update", async () => {
		const {list, update} = await savedBehindUpdate();
		update("r1", 0n);
		flip(list, "ADD_REACTIONS");

		update("r1", SEND | REACT);

		expect(marked(list)).toEqual([readable("ADD_REACTIONS")]);
	});

	it("is announced from one region, naming each switch", async () => {
		const {list, update} = await channelEditor({r1: [0n, 0n]});
		vi.spyOn(list.options, "changed").mockImplementation(() => {});
		const html = list.generateHTML();
		const regions = html.querySelectorAll("[role=status]");
		expect(regions).toHaveLength(1);
		expect(regions[0].textContent).toBe("");
		flip(list, "SEND_MESSAGES", 1);
		flip(list, "ADD_REACTIONS", 1);

		update({r1: [0n, SEND | REACT]});

		const text = regions[0].textContent;
		expect(text).toContain(readable("SEND_MESSAGES"));
		expect(text).toContain(readable("ADD_REACTIONS"));

		list.handleString("r1");
		expect(regions[0].textContent).toBe("");
	});
});

describe("the switches a permission list offers", () => {
	it("leaves the server-wide ones, and a category of only those, out of a channel's", async () => {
		const {list} = await channelEditor({r1: [0n, 0n]});
		const names = list.permToggles.map((t) => t.rolejson.name);

		expect(names.filter((n) => Permissions.serverWide.has(n as never))).toEqual([]);
		expect(names).toContain("MANAGE_ROLES");
		expect(names).toContain("CREATE_EVENTS");
		expect(list.options.generateHTML().textContent).not.toContain(
			I18n.permissions.categories.advanced(),
		);
	});

	it("keeps them all in the server's", () => {
		const {list} = roleEditor(0n);

		expect(list.permToggles.map((t) => t.rolejson.name)).toEqual(
			Object.values(Permissions.categories).flat(),
		);
	});

	it("a save sends the bits it has no switch for as they were", async () => {
		const sent = captureRequests(OVERWRITE_URL, () => new Response(null, {status: 204}));
		const ban = bit("BAN_MEMBERS");
		const {list} = await channelEditor({r1: [KICK, ban]});

		flip(list, "ADD_REACTIONS", 1);
		await list.save();

		expect(sent).toMatchObject([{allow: (KICK | REACT).toString(), deny: ban.toString()}]);
	});
});

describe("a role deleted while the server's list is open", () => {
	/** The list on the page, open on r1. */
	function openList() {
		const made = roleEditor(0n);
		const {list} = made;
		document.body.append(list.generateHTML());
		expect(list.curid).toBe("r1");
		return {list, guild: list.guild};
	}
	afterEach(() => document.querySelectorAll(".Buttons, .savediv").forEach((e) => e.remove()));
	const messages = () =>
		[...document.querySelectorAll(`.background:not(${CLOSING})`)].map((d) => d.textContent);

	it("gives way to another one and says so", () => {
		const {list, guild} = openList();

		guild.deleteRole("r1");

		expect(list.curid).toBe("r2");
		expect(messages()).toEqual([I18n.role.deletedElsewhere(isolate("r1"))]);
		expect(document.activeElement!.getAttribute("role")).toBe("alertdialog");
	});

	it("takes the unsaved switches with it, and the message says that", () => {
		const {list, guild} = openList();
		flip(list, "ADD_REACTIONS");
		const bar = list.warndiv;
		expect(bar.isConnected).toBe(true);

		guild.deleteRole("r1");

		expect(bar.isConnected).toBe(false);
		expect(messages()).toEqual([I18n.role.deletedElsewhereUnsaved(isolate("r1"))]);
	});

	it("takes the unsaved display settings with it, and the message says that", () => {
		const {list, guild} = openList();
		const page = document.querySelector<HTMLElement>(".settingsHTMLArea")!;
		[...page.querySelectorAll("button")]
			.find((b) => b.textContent === I18n.role.displaySettings())!
			.click();
		const name = [...page.querySelectorAll("input")].find((i) => i.value === "r1")!;
		name.value = "renamed";
		name.dispatchEvent(new Event("input", {bubbles: true}));
		name.dispatchEvent(new Event("change", {bubbles: true}));
		expect(list.warndiv.isConnected).toBe(true);

		guild.deleteRole("r1");

		expect(messages()).toEqual([I18n.role.deletedElsewhereUnsaved(isolate("r1"))]);
	});

	it("another role than the open one goes without a message", () => {
		const {list, guild} = openList();

		guild.deleteRole("r2");

		expect(list.curid).toBe("r1");
		expect(messages()).toEqual([]);
	});

	it("isn't announced once the list is closed", () => {
		const {guild} = openList();
		document.querySelector(".Buttons")!.remove();

		guild.deleteRole("r1");

		expect(messages()).toEqual([]);
	});

	/** Answers "Yes" in the list's own delete dialog. */
	function confirmDelete(list: RoleListT) {
		list.deleteRole(list.guild.roleids.get("r1")!);
		[...document.querySelectorAll<HTMLButtonElement>(".background button")]
			.find((b) => b.textContent === I18n.yes())!
			.click();
	}

	it("by the list itself goes without a message", async () => {
		const {list, guild} = openList();
		const sent = captureRequests(ROLE_URL, () => {
			// The server's own update comes before the answer.
			guild.deleteRole("r1");
			return new Response(null, {status: 204});
		});

		confirmDelete(list);
		await vi.waitFor(() => expect(messages()).toEqual([]));

		expect(sent).toHaveLength(1);
		expect(list.curid).toBe("r2");
	});

	it("is announced after the list's own try was refused", async () => {
		const {list, guild} = openList();
		captureRequests(ROLE_URL, () => new Response(null, {status: 403}));
		confirmDelete(list);
		await vi.waitFor(() => expect(messages()[0]).toContain(I18n.requestFailed("HTTP 403")));

		guild.deleteRole("r1");

		expect(messages()).toContain(I18n.role.deletedElsewhere(isolate("r1")));
	});
});

it("a permission that doesn't exist has no bit", () => {
	expect(() => Permissions.bit("NOPE" as never)).toThrow("NOPE");
	expect(Permissions.bit("CREATE_INSTANT_INVITE")).toBe(1n);
});

it("of two roles with one name, the server's list marks the open one", () => {
	const guild = makeGuild();
	for (const role of guild.roles) role.name = "Mods";
	const list = new RoleList(
		guild.roles.map((r) => [r, r.permissions]),
		guild,
		() => {},
		false,
	);
	const html = list.generateHTML();
	const current = () =>
		[...html.querySelectorAll(".settingbuttons button")].map((b) => b.getAttribute("aria-current"));

	expect(current()).toEqual(["true", null]);
	list.redoButtons();
	expect(current()).toEqual(["true", null]);
});
