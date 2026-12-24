import {afterEach, expect, it, vi} from "vitest";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first).
await import("./localuser");
const {Group} = await import("./direct");
const {Message, canSendToChannel} = await import("./message");
const {User} = await import("./user");
const {I18n} = await import("./i18n");
await I18n.done;

afterEach(() => {
	vi.restoreAllMocks();
	document.body.replaceChildren();
});

const LIVE = {id: "u2", username: "peer", discriminator: "0001"};
/** What the server leaves of a deleted account. */
const DELETED = {id: "u2", username: "Deleted User", discriminator: "0000"};

/** The open chat of `type` with `users`, and the composer as the page has it. */
function openChat(users: object[], type = 1) {
	const realbox = document.createElement("div");
	realbox.id = "realbox";
	const box = document.createElement("div");
	box.className = "outerTypeBox";
	const reasonLine = document.createElement("p");
	reasonLine.id = "composerClosedReason";
	reasonLine.tabIndex = -1;
	realbox.append(reasonLine, box);
	for (const id of ["typebox", "upload", "gifTB", "stickerTB", "emojiTB", "mobileSend"]) {
		const el = document.createElement("div");
		el.id = id;
		box.append(el);
	}
	document.body.append(realbox);
	const localuser = {
		user: {id: "u1"},
		channelfocus: undefined as unknown,
		userMap: new Map(),
		guilds: [],
	};
	const chat = (id: string, users: object[], type: number) =>
		Object.assign(Object.create(Group.prototype), {
			id,
			type,
			guild_id: "@me",
			users,
			owner: {id: "@me", localuser},
		}) as InstanceType<typeof Group>;
	const channel = chat("dm1", users, type);
	localuser.channelfocus = channel;
	const typebox = document.getElementById("typebox") as HTMLDivElement;
	const reason = () => reasonLine.textContent;
	return {channel, chat, localuser, typebox, reason};
}

it("a direct message with a deleted account locks the message box", () => {
	const {channel, typebox} = openChat([DELETED]);
	channel.refreshComposerLock();
	expect(typebox.contentEditable).toBe("false");
});

it("a direct message with a deleted account says why there is no message box", () => {
	const {channel, reason} = openChat([DELETED]);
	channel.refreshComposerLock();
	channel.refreshComposerLock();
	expect(reason()).toBe(I18n.channel.deletedRecipient());
});

it("the reason goes when another chat opens", () => {
	const {channel, chat, localuser, typebox, reason} = openChat([DELETED]);
	channel.refreshComposerLock();
	expect(reason()).toBe(I18n.channel.deletedRecipient());
	const other = chat("dm2", [LIVE], 1);
	localuser.channelfocus = other;
	other.refreshComposerLock();
	expect(reason()).toBe("");
	expect(document.getElementById("realbox")!.classList.contains("composerClosed")).toBe(false);
	expect(typebox.contentEditable).not.toBe("false");
});

it.each([
	["a live account", [LIVE], 1],
	["a live account named like a deleted one", [{...DELETED, discriminator: "0042"}], 1],
	["a group with a deleted account in it", [DELETED, LIVE], 3],
])("%s keeps the message box", (_, users, type) => {
	const {channel, typebox, reason} = openChat(users, type);
	channel.refreshComposerLock();
	expect(typebox.contentEditable).not.toBe("false");
	expect(reason()).toBe("");
});

it("learning that the account was deleted closes the open chat's message box", () => {
	const {channel, localuser, typebox} = openChat([]);
	const user = new User({...LIVE, avatar: null} as never, localuser as never, true);
	channel.users = [user];
	channel.refreshComposerLock();
	expect(typebox.contentEditable).not.toBe("false");

	user.userupdate({...DELETED, avatar: null} as never);

	expect(typebox.contentEditable).toBe("false");
});

it("forwarding does not offer a direct message with a deleted account", () => {
	expect(canSendToChannel(openChat([DELETED]).channel)).toBe(false);
	expect(canSendToChannel(openChat([LIVE]).channel)).toBe(true);
});

it("your own message there can still be edited, and not replied to", () => {
	const {channel, localuser} = openChat([DELETED]);
	const message = Object.assign(Object.create(Message.prototype), {
		author: localuser.user,
		type: 0,
		owner: channel,
	}) as InstanceType<typeof Message>;
	expect(message.canEdit()).toBe(true);
	expect(message.canReply()).toBe(false);
});

it("the chat's menu leaves out adding people", () => {
	const add = (users: object[]) => {
		const {channel} = openChat(users);
		Group.groupcontextmenu.makemenu(0, 0, channel, undefined);
		const menu = [...document.querySelectorAll(".contextmenu")].at(-1)!;
		const texts = [...menu.querySelectorAll("button")].map((b) => b.textContent);
		expect(texts).toContain(I18n.DMs.close());
		return texts.includes(I18n.DMs.add());
	};
	expect(add([LIVE])).toBe(true);
	expect(add([DELETED])).toBe(false);
});

it("someone else's deleted account leaves the open chat's message box as it is", () => {
	const {localuser, typebox} = openChat([LIVE]);
	// A channel being left has its box locked while the next one loads.
	typebox.contentEditable = "false";

	new User({...DELETED, id: "u3", avatar: null} as never, localuser as never, true);

	expect(typebox.contentEditable).toBe("false");
});

it.each(["isForum", "nsfwGated"] as const)(
	"the reason goes when the next channel hides the message box itself (%s)",
	(hides) => {
		const {channel, chat, localuser, reason} = openChat([DELETED]);
		channel.refreshComposerLock();
		const other = Object.assign(chat("c2", [LIVE], 1), {[hides]: () => true});
		localuser.channelfocus = other;
		other.refreshComposerLock();
		expect(reason()).toBe("");
		expect(document.querySelector(".composerClosed")).toBeNull();
	},
);

it("opening the chat puts the focus on the reason, as there is no message box to take it", async () => {
	const {channel} = openChat([DELETED]);
	const typediv = document.createElement("div");
	typediv.id = "typediv";
	document.body.append(typediv);
	Object.assign(channel, {
		infinite: {delete: async () => {}},
		rendertyping: () => {},
	});
	// Stops at the first check after the focus: a newer open has the genid.
	await (channel as any).openMessages(-1, false);
	expect(document.activeElement?.id).toBe("composerClosedReason");
});
