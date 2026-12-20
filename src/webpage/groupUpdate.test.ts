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
		owner: {
			localuser: {channelids: new Map(), user: {username: "dana_user", name: "Dana Display"}},
			roleids: new Map(),
		},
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

	it("addRec and removeRec refresh an unnamed group's default name in this.name and the name span", () => {
		const {group, span} = groupDM();
		const carol = {name: "Carol"} as never;

		group.addRec(carol);
		expect(group.name).toBe("Alice, Bob, Carol");
		expect(span.textContent).toBe("Alice, Bob, Carol");

		group.removeRec(group.users[0]);
		expect(group.name).toBe("Bob, Carol");
		expect(span.textContent).toBe("Bob, Carol");
	});

	it("falls back to the local user's display name when the last other recipient leaves an unnamed group (TASK-241, L110-L111)", () => {
		const {group, span} = groupDM();
		const [alice, bob] = group.users;

		group.removeRec(alice);
		expect(group.name).toBe("Bob");
		expect(span.textContent).toBe("Bob");

		group.removeRec(bob);
		expect(group.name).toBe("Dana Display");
		expect(span.textContent).toBe("Dana Display");

		// A later unnamed CHANNEL_UPDATE keeps the fallback instead of blanking it.
		group.updateChannel(update);
		expect(group.name).toBe("Dana Display");
		expect(span.textContent).toBe("Dana Display");

		// Adding someone back still treats the fallback as the default name, not a custom title.
		const carol = {name: "Carol"} as never;
		group.addRec(carol);
		expect(group.name).toBe("Carol");
		expect(span.textContent).toBe("Carol");
	});

	it("keeps a custom group name when the last other recipient leaves", () => {
		const {group, span} = groupDM();
		const [alice, bob] = group.users;
		group.updateChannel({...update, name: "Book club"} as channeljson);

		group.removeRec(alice);
		group.removeRec(bob);

		expect(group.name).toBe("Book club");
		expect(span.textContent).toBe("Book club");
	});

	it("keeps a custom group name and span across addRec and removeRec (L026.1)", () => {
		const {group, span} = groupDM();
		const [alice] = group.users;
		const carol = {name: "Carol"} as never;
		group.updateChannel({...update, name: "Book club"} as channeljson);

		group.addRec(carol);
		expect(group.name).toBe("Book club");
		expect(span.textContent).toBe("Book club");

		group.removeRec(alice);
		expect(group.name).toBe("Book club");
		expect(span.textContent).toBe("Book club");
	});

	it("preserves an explicit server custom name that matches defaultName() across membership changes (L027.1)", () => {
		const {group, span} = groupDM();
		const [alice] = group.users;
		const carol = {name: "Carol"} as never;
		// Explicitly named "Alice, Bob" by the server — identical to defaultName(), yet custom.
		group.updateChannel({...update, name: "Alice, Bob"} as channeljson);

		group.addRec(carol);
		expect(group.name).toBe("Alice, Bob");
		expect(span.textContent).toBe("Alice, Bob");

		group.removeRec(alice);
		expect(group.name).toBe("Alice, Bob");
		expect(span.textContent).toBe("Alice, Bob");

		// Clearing the server name marks the group unnamed again.
		group.updateChannel({...update, name: null} as unknown as channeljson);
		expect(group.name).toBe("Bob, Carol");
		group.addRec(alice);
		expect(group.name).toBe("Bob, Carol, Alice");
		expect(span.textContent).toBe("Bob, Carol, Alice");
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
		permission_overwrites: new Map(),
		renderIcon: () => {},
		slowmode: () => {},
		fireEvents: () => {},
	}) as InstanceType<typeof Group>;
}

/** Vitest's toEqual compares DOM nodes via isEqualNode; assert strict node identity instead. */
function expectSameNodes(actual: Iterable<Node>, expected: readonly Node[]) {
	const list = [...actual];
	expect(list).toHaveLength(expected.length);
	for (let i = 0; i < expected.length; i++) {
		expect(list[i]).toBe(expected[i]);
	}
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

	it("a detached DM-list row icon is not repopulated by CHANNEL_UPDATE while a live badge still updates", async () => {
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
			expect(rowIcon?.querySelectorAll("img[data-member]").length).toBe(2);

			// Switching away from @me detaches the DM-list row while the rail badge stays live.
			row.remove();
			const staleImgs = [...(rowIcon?.querySelectorAll("img") ?? [])];

			group.updateChannel(update);

			await vi.waitFor(() => {
				expect(badgeIcon?.querySelector("img")?.src).toContain("/channel-icons/dm1/newicon.png");
			});
			expectSameNodes(rowIcon?.querySelectorAll("img") ?? [], staleImgs);
		} finally {
			list.remove();
			rail.remove();
		}
	});

	it("clearing the mention badge via mentions = 0 prevents a later CHANNEL_UPDATE from repopulating or remounting it", async () => {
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
			const badgeChildrenBefore = [...(badgeIcon?.children ?? [])];

			group.mentions = 0;
			group.unreads();
			expect(rail.querySelector(".servernoti")).toBeNull();
			expect(group.badgeGroupDmDiv).toBeUndefined();

			group.updateChannel(update);

			await vi.waitFor(() => {
				expect(rowIcon?.querySelector("img")?.src).toContain("/channel-icons/dm1/newicon.png");
			});
			expect(rail.querySelector(".servernoti")).toBeNull();
			expect(badgeIcon?.isConnected).toBe(false);
			expectSameNodes(badgeIcon?.children ?? [], badgeChildrenBefore);
		} finally {
			list.remove();
			rail.remove();
		}
	});

	it("del() removes the mention badge and clears badgeGroupDmDiv so later updates do not repopulate it", () => {
		const rail = document.createElement("div");
		rail.id = "sentdms";
		document.body.append(rail);
		const group = groupDMWithRealIcon();
		try {
			group.mentions = 1;
			group.unreads();

			const badgeIcon = rail.querySelector<HTMLElement>(".servernoti .groupDmDiv");
			expect(badgeIcon).not.toBeNull();
			const badgeChildrenBefore = [...(badgeIcon?.children ?? [])];

			group.del();

			expect(rail.querySelector(".servernoti")).toBeNull();
			expect(group.badgeGroupDmDiv).toBeUndefined();
			expect(badgeIcon?.isConnected).toBe(false);

			group.updateChannel(update);

			expect(rail.querySelector(".servernoti")).toBeNull();
			expectSameNodes(badgeIcon?.children ?? [], badgeChildrenBefore);
		} finally {
			rail.remove();
		}
	});
});

describe("group DM recipient changes refresh member-avatar icons (TASK-228)", () => {
	const memberLabels = (el: HTMLElement | null) =>
		[...(el?.querySelectorAll<HTMLImageElement>("img[data-member]") ?? [])].map(
			(img) => img.dataset.member,
		);

	const makeUser = (name: string, label: string) => {
		const buildpfp = vi.fn(() => {
			const img = document.createElement("img");
			img.dataset.member = label;
			return img;
		});
		return {name, buildpfp};
	};

	it("addRec and removeRec refresh both the DM-list row and the live mention badge when no custom icon is set", () => {
		const list = document.createElement("div");
		const rail = document.createElement("div");
		rail.id = "sentdms";
		document.body.append(list, rail);
		const group = groupDMWithRealIcon();
		const carol = makeUser("Carol", "carol");
		const bob = group.users[1];
		try {
			const row = group.createguildHTML();
			list.append(row);
			group.mentions = 1;
			group.unreads();

			const rowIcon = row.querySelector<HTMLElement>(".groupDmDiv");
			const badgeIcon = rail.querySelector<HTMLElement>(".servernoti .groupDmDiv");
			expect(memberLabels(rowIcon)).toEqual(["alice", "bob"]);
			expect(memberLabels(badgeIcon)).toEqual(["alice", "bob"]);

			group.addRec(carol as never);

			expect(memberLabels(rowIcon)).toEqual(["alice", "bob", "carol"]);
			expect(memberLabels(badgeIcon)).toEqual(["alice", "bob", "carol"]);

			group.removeRec(bob);

			expect(memberLabels(rowIcon)).toEqual(["alice", "carol"]);
			expect(memberLabels(badgeIcon)).toEqual(["alice", "carol"]);
		} finally {
			list.remove();
			rail.remove();
		}
	});

	it("addRec and removeRec do not rebuild custom group icons", () => {
		const list = document.createElement("div");
		const rail = document.createElement("div");
		rail.id = "sentdms";
		document.body.append(list, rail);
		const group = groupDMWithRealIcon("customicon");
		const carol = makeUser("Carol", "carol");
		try {
			const row = group.createguildHTML();
			list.append(row);
			group.mentions = 1;
			group.unreads();

			const rowIcon = row.querySelector<HTMLElement>(".groupDmDiv");
			const badgeIcon = rail.querySelector<HTMLElement>(".servernoti .groupDmDiv");
			const rowImgBefore = rowIcon?.querySelector("img");
			const badgeImgBefore = badgeIcon?.querySelector("img");
			expect(rowImgBefore).not.toBeNull();
			expect(badgeImgBefore).not.toBeNull();

			group.addRec(carol as never);
			group.removeRec(carol as never);

			expect(rowIcon?.querySelector("img")).toBe(rowImgBefore);
			expect(badgeIcon?.querySelector("img")).toBe(badgeImgBefore);
			expect(carol.buildpfp).not.toHaveBeenCalled();
		} finally {
			list.remove();
			rail.remove();
		}
	});

	it("no-op addRec (duplicate) and removeRec (absent user) do not rebuild the icon DOM", () => {
		const list = document.createElement("div");
		document.body.append(list);
		const group = groupDMWithRealIcon();
		const outsider = makeUser("Dana", "dana");
		try {
			const row = group.createguildHTML();
			list.append(row);
			const rowIcon = row.querySelector<HTMLElement>(".groupDmDiv");
			const imgsBefore = [...(rowIcon?.querySelectorAll("img") ?? [])];
			const usersBefore = group.users;
			expect(imgsBefore).toHaveLength(2);

			group.addRec(group.users[0]);
			group.removeRec(outsider as never);

			expect(group.users).toBe(usersBefore);
			expectSameNodes(rowIcon?.querySelectorAll("img") ?? [], imgsBefore);
		} finally {
			list.remove();
		}
	});

	it("addRec and removeRec skip icon rebuilds when the DM-list row is detached and no badge is live", () => {
		const list = document.createElement("div");
		document.body.append(list);
		const group = groupDMWithRealIcon();
		const carol = makeUser("Carol", "carol");
		const [alice, bob] = group.users;
		try {
			const row = group.createguildHTML();
			list.append(row);
			const rowIcon = row.querySelector<HTMLElement>(".groupDmDiv");
			const staleImgs = [...(rowIcon?.querySelectorAll("img") ?? [])];
			expect(staleImgs).toHaveLength(2);

			// Switching away from @me detaches the DM-list row with no rail mention badge mounted.
			row.remove();

			group.addRec(carol as never);
			group.removeRec(bob);

			expect(group.users).toEqual([alice, carol]);
			expect(group.name).toBe("Alice, Carol");
			expect(carol.buildpfp).not.toHaveBeenCalled();
			expectSameNodes(rowIcon?.querySelectorAll("img") ?? [], staleImgs);
		} finally {
			list.remove();
		}
	});
});
