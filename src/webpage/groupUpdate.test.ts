import {describe, expect, it, vi} from "vitest";
import type {channeljson} from "./jsontypes.js";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first).
await import("./localuser");
const {Group} = await import("./direct");

/** A group DM with only what updateChannel reads; its name span is rendered. */
function groupDM() {
	const span = document.createElement("span");
	span.textContent = "Alice, Bob";
	const group = Object.assign(Object.create(Group.prototype), {
		id: "dm1",
		guild_id: "@me",
		name: "Alice, Bob",
		users: [{name: "Alice"}, {name: "Bob"}],
		owner: {localuser: {channelids: new Map()}, roleids: new Map()},
		nameSpan: new WeakRef(span),
		all: new WeakRef(document.createElement("div")),
		permission_overwrites: new Map(),
		renderIcon: () => {},
		slowmode: () => {},
		makeIcon: () => document.createElement("div"),
		fireEvents: () => {},
	}) as InstanceType<typeof Group>;
	return {group, span};
}

/** A group DM's CHANNEL_UPDATE (an icon change): no guild_id, and no name for an unnamed group. */
const update = {id: "dm1", type: 3, icon: "newicon", owner_id: "u1"} as unknown as channeljson;

describe("a group DM's mention badge on the rail", () => {
	it("comes back on a new mention after it was cleared", () => {
		const rail = document.createElement("div");
		rail.id = "sentdms";
		document.body.append(rail);
		const {group} = groupDM();
		try {
			group.mentions = 1;
			group.unreads();
			group.mentions = 0;
			group.unreads();

			group.mentions = 2;
			group.unreads();

			expect(rail.querySelector(".notiunread")?.textContent).toBe("2");
		} finally {
			rail.remove();
		}
	});
});

describe("a group DM update", () => {
	it("stays in the DM list (guild @me)", () => {
		const {group} = groupDM();

		group.updateChannel(update);

		expect(group.guild_id).toBe("@me");
	});

	it("an unnamed group keeps its member-list name", () => {
		const {group, span} = groupDM();

		group.updateChannel(update);

		expect(group.name).toBe("Alice, Bob");
		expect(span.textContent).toBe("Alice, Bob");
	});

	it("a rename takes the new name", () => {
		const {group, span} = groupDM();

		group.updateChannel({...update, name: "Book club"} as channeljson);

		expect(group.name).toBe("Book club");
		expect(span.textContent).toBe("Book club");
	});
});

/** A type-3 group DM using the real Group.prototype.makeIcon (no stub). */
function groupDMWithRealIcon(icon?: string) {
	const makePfp = (label: string) => () => {
		const img = document.createElement("img");
		img.dataset.member = label;
		return img;
	};
	return Object.assign(Object.create(Group.prototype), {
		id: "dm1",
		type: 3,
		icon,
		guild_id: "@me",
		name: "Alice, Bob",
		users: [
			{name: "Alice", buildpfp: makePfp("alice")},
			{name: "Bob", buildpfp: makePfp("bob")},
		],
		owner: {
			info: {cdn: location.origin},
			localuser: {channelids: new Map()},
			roleids: new Map(),
		},
		nameSpan: new WeakRef(document.createElement("span")),
		all: new WeakRef(document.createElement("div")),
		groupDmDiv: new WeakRef(document.createElement("div")),
		permission_overwrites: new Map(),
		renderIcon: () => {},
		slowmode: () => {},
		fireEvents: () => {},
	}) as InstanceType<typeof Group>;
}

describe("a group DM's icon stays independent from its rail mention badge (TASK-216)", () => {
	it("mounting and clearing the mention badge leaves the DM-list row's icon in place", () => {
		const list = document.createElement("div");
		const rail = document.createElement("div");
		rail.id = "sentdms";
		document.body.append(list, rail);
		const group = groupDMWithRealIcon();
		try {
			const row = group.createguildHTML();
			list.append(row);
			const rowIcon = row.querySelector<HTMLElement>(".groupDmDiv");
			expect(rowIcon).not.toBeNull();

			group.mentions = 1;
			group.unreads();

			const badgeIcon = rail.querySelector<HTMLElement>(".servernoti .groupDmDiv");
			expect(badgeIcon).not.toBeNull();
			expect(badgeIcon).not.toBe(rowIcon);
			expect(badgeIcon?.classList.contains("mentioned")).toBe(true);
			expect(row.contains(rowIcon)).toBe(true);
			expect(rowIcon?.classList.contains("mentioned")).toBe(false);

			group.mentions = 0;
			group.unreads();

			expect(rail.querySelector(".servernoti")).toBeNull();
			expect(row.contains(rowIcon)).toBe(true);
			expect(rowIcon?.isConnected).toBe(true);
		} finally {
			list.remove();
			rail.remove();
		}
	});

	it("building the DM-list row after the badge mounts does not steal the badge's icon", () => {
		const list = document.createElement("div");
		const rail = document.createElement("div");
		rail.id = "sentdms";
		document.body.append(list, rail);
		const group = groupDMWithRealIcon();
		try {
			group.mentions = 1;
			group.unreads();
			const badgeIcon = rail.querySelector<HTMLElement>(".servernoti .groupDmDiv");
			expect(badgeIcon).not.toBeNull();

			const row = group.createguildHTML();
			list.append(row);
			const rowIcon = row.querySelector<HTMLElement>(".groupDmDiv");

			expect(rowIcon).not.toBeNull();
			expect(rowIcon).not.toBe(badgeIcon);
			expect(rail.contains(badgeIcon)).toBe(true);
			expect(rowIcon?.classList.contains("mentioned")).toBe(false);
		} finally {
			list.remove();
			rail.remove();
		}
	});

	it("a CHANNEL_UPDATE icon change refreshes both the DM-list row and the live mention badge", async () => {
		const list = document.createElement("div");
		const rail = document.createElement("div");
		rail.id = "sentdms";
		document.body.append(list, rail);
		const group = groupDMWithRealIcon();
		try {
			const row = group.createguildHTML();
			list.append(row);
			group.mentions = 1;
			group.unreads();

			const rowIcon = row.querySelector<HTMLElement>(".groupDmDiv");
			const badgeIcon = rail.querySelector<HTMLElement>(".servernoti .groupDmDiv");
			expect(rowIcon?.querySelectorAll("img").length).toBe(2);
			expect(badgeIcon?.querySelectorAll("img").length).toBe(2);

			group.updateChannel(update);

			await vi.waitFor(() => {
				expect(rowIcon?.querySelector("img")?.src).toContain("/channel-icons/dm1/newicon.png");
				expect(badgeIcon?.querySelector("img")?.src).toContain("/channel-icons/dm1/newicon.png");
			});
			expect(row.contains(rowIcon)).toBe(true);
			expect(rail.contains(badgeIcon)).toBe(true);
			expect(badgeIcon?.classList.contains("mentioned")).toBe(true);
			expect(rowIcon?.classList.contains("mentioned")).toBe(false);

			group.updateChannel({id: "dm1", type: 3, owner_id: "u1"} as unknown as channeljson);

			expect(rowIcon?.querySelectorAll("img[data-member]").length).toBe(2);
			expect(badgeIcon?.querySelectorAll("img[data-member]").length).toBe(2);
		} finally {
			list.remove();
			rail.remove();
		}
	});
});
