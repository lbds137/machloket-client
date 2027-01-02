import {afterEach, expect, it, vi} from "vitest";
import type {Member as MemberT} from "./member";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first).
await import("./localuser");
const {User} = await import("./user");
const {Member} = await import("./member");
const {Search} = await import("./search");
const {I18n} = await import("./i18n");
await I18n.done;

afterEach(() => {
	vi.restoreAllMocks();
	document.querySelectorAll(".profile, .background").forEach((e) => e.remove());
});

function role(id: string, name: string, manageable: boolean) {
	return {
		id,
		name,
		getColorStyle: () => "#aa0000",
		canManage: () => manageable,
	};
}

/** A user popout for a member holding `roles`, opened at real coordinates so it mounts in the DOM. */
async function openPopout(
	roles: object[],
	viewerCanManageRoles: boolean,
	extra: Record<string, unknown> = {},
	x = 20,
	selfLoaded = true,
	account: Record<string, unknown> = {},
) {
	const {Localuser} = await import("./localuser");
	const localuser = Object.assign(Object.create(Localuser.prototype), {
		info: {
			api: "http://popout.test/api/v9",
			cdn: "http://popout.test",
			wellknown: "http://popout.test",
		},
		headers: {},
		user: {id: "me-1"},
		userMap: new Map(),
		guilds: [],
		// buildprofile's friend-request poll calls relationChange ~100 ms in; this constructor
		// field is what the prototype fake skips.
		relChangeUpdateMap: new Map(),
	});
	const user = new User(
		{
			id: "1553128655016763450",
			username: "alice",
			discriminator: "0001",
			avatar: null,
			bot: false,
			public_flags: 0,
			badge_ids: [],
			accent_color: 0,
			bio: "",
			premium_type: 0,
			premium_since: "",
			theme_colors: null,
			...account,
		},
		localuser,
		true,
	);
	const stub = Object.assign(Object.create(Member.prototype), {
		id: user.id,
		user,
		// Member.roles filters owner.roles by roleIds, so both carry the role list.
		roleIds: new Set(roles.map((r) => (r as {id: string}).id)),
		pronouns: "",
		bio: "",
		getBannerUrl: () => undefined,
		hasPermission: () => viewerCanManageRoles,
		subName: () => {},
		...extra,
	}) as MemberT;
	// The self-member back-reference the popout's MANAGE_ROLES gate reads.
	Object.assign(stub, {
		owner: {
			id: "g1",
			roles,
			roleids: new Map(roles.map((r) => [(r as {id: string}).id, r])),
			properties: {name: "Wonderland"},
			localuser,
			info: localuser.info,
			headers: localuser.headers,
			member: selfLoaded ? stub : undefined,
		},
	});
	return user.buildprofile(x, x, stub, 5);
}

function roleChips(popout: HTMLElement) {
	return Array.from(popout.querySelectorAll(".rolediv"));
}

it("a moderator sees an × on a manageable role chip; clicking it removes the role", async () => {
	const knights = role("r1", "Knights", true);
	const removeRole = vi.fn().mockResolvedValue(true);
	const popout = await openPopout([knights], true, {removeRole});
	await vi.waitFor(() => expect(roleChips(popout).length).toBe(1));
	const chip = roleChips(popout)[0]!;
	const remove = chip.querySelector(".removerole");
	expect(remove).not.toBeNull();
	remove!.dispatchEvent(new MouseEvent("click", {bubbles: true}));
	expect(removeRole).toHaveBeenCalledWith(knights);
});

it("a member without MANAGE_ROLES sees plain chips — no × and no +", async () => {
	const popout = await openPopout([role("r1", "Knights", true)], false);
	await vi.waitFor(() => expect(roleChips(popout).length).toBe(1));
	expect(popout.querySelector(".removerole")).toBeNull();
	expect(popout.querySelector(".addrole")).toBeNull();
});

it("the + chip offers manageable roles and picking one adds it", async () => {
	const pagans = role("r2", "Pagans", true);
	const addRole = vi.fn().mockResolvedValue(true);
	const popout = await openPopout([], true, {addRole});
	await vi.waitFor(() => expect(popout.querySelector(".addrole")).not.toBeNull());
	const find = vi.spyOn(Search.prototype, "find").mockResolvedValue(pagans);
	popout.querySelector<HTMLButtonElement>(".addrole")!.click();
	await vi.waitFor(() => expect(addRole).toHaveBeenCalledWith(pagans));
	expect(find).toHaveBeenCalledOnce();
});

it("the edit-profile preview (x=-1 clone) renders no role controls — × there would fire the real member's kick route", async () => {
	const popout = await openPopout(
		[role("r1", "Knights", true)],
		true,
		// editProfile's preview passes this.clone(), whose id carries the #clone suffix.
		{id: "1553128655016763450#clone"},
		-1,
	);
	await vi.waitFor(() => expect(roleChips(popout).length).toBe(1));
	expect(popout.querySelector(".removerole")).toBeNull();
	expect(popout.querySelector(".addrole")).toBeNull();
});

it("the everyone-role never renders a chip, so it can never grow a control", async () => {
	const popout = await openPopout(
		[role("r1", "Knights", true), role("g1", "@everyone", true)],
		true,
	);
	await vi.waitFor(() => expect(roleChips(popout).length).toBe(1));
	expect(roleChips(popout)[0]!.textContent).not.toContain("@everyone");
});

it("a member bio renders its role mention against the popout's guild", async () => {
	// Digit-only id: the mention parser reads ids as numbers.
	const popout = await openPopout([role("222", "Knights", false)], false, {
		bio: "sword <@&222>",
	});
	await vi.waitFor(() => expect(popout.textContent).toContain("@Knights"));
});

it("removing a role, the DELETE answering 204: its chip leaves the box", async () => {
	const knights = role("r1", "Knights", true);
	const fetch = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, {status: 204}));
	const popout = await openPopout([knights], true);
	await vi.waitFor(() => expect(roleChips(popout)).toHaveLength(1));
	popout.querySelector<HTMLButtonElement>(".removerole")!.click();
	await vi.waitFor(() =>
		expect(fetch).toHaveBeenCalledWith(
			"http://popout.test/api/v9/guilds/g1/members/1553128655016763450/roles/r1",
			expect.objectContaining({method: "DELETE"}),
		),
	);
	await vi.waitFor(() => expect(roleChips(popout)).toHaveLength(0));
});

it("adding a role, the PUT answering 204: its chip appears before the +", async () => {
	const pagans = role("r2", "Pagans", true);
	const fetch = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, {status: 204}));
	const popout = await openPopout([], true);
	const add = await vi.waitFor(() => {
		const btn = popout.querySelector<HTMLButtonElement>(".addrole");
		expect(btn).not.toBeNull();
		return btn!;
	});
	vi.spyOn(Search.prototype, "find").mockResolvedValue(pagans);
	add.click();
	await vi.waitFor(() =>
		expect(fetch).toHaveBeenCalledWith(
			"http://popout.test/api/v9/guilds/g1/members/1553128655016763450/roles/r2",
			expect.objectContaining({method: "PUT"}),
		),
	);
	await vi.waitFor(() => expect(roleChips(popout)).toHaveLength(1));
	expect(add.previousElementSibling).toBe(roleChips(popout)[0]);
	expect(roleChips(popout)[0]!.textContent).toContain("Pagans");
});

it("a refused DELETE keeps the chip; a refused PUT adds none", async () => {
	const knights = role("r1", "Knights", true);
	const pagans = role("r2", "Pagans", true);
	const fetch = vi
		.spyOn(globalThis, "fetch")
		.mockImplementation(async () => new Response(null, {status: 403}));
	const popout = await openPopout([knights], true);
	await vi.waitFor(() => expect(roleChips(popout)).toHaveLength(1));

	popout.querySelector<HTMLButtonElement>(".removerole")!.click();
	await vi.waitFor(() => expect(document.querySelector(".dialogModal")).not.toBeNull());
	expect(roleChips(popout)).toHaveLength(1);
	document.querySelectorAll(".background").forEach((e) => e.remove());

	vi.spyOn(Search.prototype, "find").mockResolvedValue(pagans);
	popout.querySelector<HTMLButtonElement>(".addrole")!.click();
	await vi.waitFor(() => expect(document.querySelector(".dialogModal")).not.toBeNull());
	expect(fetch).toHaveBeenCalledTimes(2);
	expect(roleChips(popout)).toHaveLength(1);
});

it("the popout opens without role controls while the viewer's own membership is missing", async () => {
	const popout = await openPopout([role("r1", "Knights", true)], true, {}, 20, false);
	await vi.waitFor(() => expect(roleChips(popout).length).toBe(1));
	expect(popout.querySelector(".removerole")).toBeNull();
	expect(popout.querySelector(".addrole")).toBeNull();
});

it("a deleted account's popout has no message box: the server refuses messages to it", async () => {
	expect((await openPopout([], false)).querySelector("input")).not.toBeNull();
	const deleted = {username: "Deleted User", discriminator: "0000"};
	expect((await openPopout([], false, {}, 20, true, deleted)).querySelector("input")).toBeNull();
});

it("a linked badge in the user popout opens in a new tab with noopener noreferrer", async () => {
	vi.spyOn(User.prototype, "getBadges").mockResolvedValue([
		{id: "good", icon: "star", description: "Good badge", link: "https://example.test"},
	]);
	const popout = await openPopout([], false);
	const badge = await vi.waitFor(() => {
		const a = popout.querySelector<HTMLAnchorElement>(".badges a.badge");
		expect(a).not.toBeNull();
		return a!;
	});
	expect(badge.href).toBe("https://example.test/");
	expect(badge.target).toBe("_blank");
	expect(badge.rel).toBe("noopener noreferrer");
});

it("updates .friendProf icon class, mask, and colour cleanly when moving 1 -> 0, 0 -> 1 -> 4, and 4 -> 0", async () => {
	// @ts-expect-error Vite's ?inline import returns the stylesheet text.
	const {default: styleCss} = await import("./public/style.css?inline");
	// @ts-expect-error Vite's ?inline import returns the stylesheet text.
	const {default: themesCss} = await import("./themes.css?inline");
	const styleEl = document.createElement("style");
	styleEl.textContent = `${styleCss}\n${themesCss}`;
	const prevClass = document.body.className;
	document.head.append(styleEl);
	document.body.className = "BetMidrash-Light-theme";

	try {
		const {Localuser} = await import("./localuser");
		const relChangeUpdateMap = new Map<string, (() => void)[]>();
		const localuser = Object.assign(Object.create(Localuser.prototype), {
			info: {
				api: "http://popout.test/api/v9",
				cdn: "http://popout.test",
				wellknown: "http://popout.test",
			},
			headers: {},
			user: {id: "me-1"},
			userMap: new Map(),
			guilds: [],
			relChangeUpdateMap,
		});
		const user = new User(
			{
				id: "1553128655016763450",
				username: "alice",
				discriminator: "0001",
				avatar: null,
				bot: false,
				public_flags: 0,
				badge_ids: [],
				accent_color: 0,
				bio: "",
				premium_type: 0,
				premium_since: "",
				theme_colors: null,
			},
			localuser,
			true,
		);
		user.relationshipType = 1;

		const popout = await user.buildprofile(20, 20, null, 5);
		document.body.append(popout);
		const friendSpan = popout.querySelector<HTMLElement>(".friendProf > .svgicon")!;
		expect(friendSpan.classList.contains("svg-hasfriend")).toBe(true);

		const notify = async (nextType: 0 | 1 | 4) => {
			await vi.waitFor(() => {
				expect((relChangeUpdateMap.get(user.id) ?? []).length).toBeGreaterThan(0);
			});
			user.relationshipType = nextType;
			const waiters = relChangeUpdateMap.get(user.id) ?? [];
			relChangeUpdateMap.delete(user.id);
			for (const r of waiters) r();
		};

		const maskFor = (iconClass: string) => {
			const probe = document.createElement("span");
			probe.className = `svgicon ${iconClass}`;
			document.body.append(probe);
			const mask = getComputedStyle(probe).maskImage;
			probe.remove();
			return mask;
		};
		const addMask = maskFor("svg-addfriend");
		const waitMask = maskFor("svg-waitfriend");

		// 1 (friend) -> 0 (none / add-friend)
		await notify(0);
		await vi.waitFor(() => {
			expect(friendSpan.classList.contains("svg-addfriend")).toBe(true);
			expect(friendSpan.classList.contains("svg-hasfriend")).toBe(false);
		});
		expect(getComputedStyle(friendSpan).maskImage).toBe(addMask);
		expect(getComputedStyle(friendSpan).backgroundColor).toBe("rgb(255, 255, 255)");

		// 0 -> 1 (friend) -> 4 (outgoing pending)
		await notify(1);
		await vi.waitFor(() => {
			expect(friendSpan.classList.contains("svg-hasfriend")).toBe(true);
			expect(friendSpan.classList.contains("svg-addfriend")).toBe(false);
		});
		await notify(4);
		await vi.waitFor(() => {
			expect(friendSpan.classList.contains("svg-waitfriend")).toBe(true);
			expect(friendSpan.classList.contains("svg-hasfriend")).toBe(false);
		});
		expect(getComputedStyle(friendSpan).maskImage).toBe(waitMask);

		// 4 (pending) -> 0 (none / add-friend)
		await notify(0);
		await vi.waitFor(() => {
			expect(friendSpan.classList.contains("svg-addfriend")).toBe(true);
			expect(friendSpan.classList.contains("svg-waitfriend")).toBe(false);
		});
		expect(getComputedStyle(friendSpan).maskImage).toBe(addMask);
		expect(getComputedStyle(friendSpan).backgroundColor).toBe("rgb(255, 255, 255)");
	} finally {
		document.body.className = prevClass;
		styleEl.remove();
	}
});
