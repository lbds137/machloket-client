import {describe, expect, it, vi} from "vitest";
import {drain} from "./test/setup";
import type {safeImg} from "./utils/utils";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first).
await import("./localuser");
const {Emoji} = await import("./emoji");
const {Sticker} = await import("./sticker");
const {User} = await import("./user");
const {Role} = await import("./role");
const {Guild} = await import("./guild");
const {Member} = await import("./member");
const {Discovery} = await import("./discovery");
const {appIconElm} = await import("./interactions/commandPicker");

const CDN = "https://cdn.test";

/** Appends `elm` to a fresh attached container and returns the container. */
function mount(elm: HTMLElement): HTMLDivElement {
	const parent = document.createElement("div");
	parent.append(elm);
	document.body.append(parent);
	return parent;
}

describe("custom emoji whose image is gone", () => {
	it("shows its shortcode as text, keeping the raw token for copy", () => {
		const emoji = Object.assign(Object.create(Emoji.prototype), {
			id: "123456789012345678",
			name: "<:blob:123456789012345678>",
			animated: false,
			owner: {info: {cdn: CDN}, localuser: {}},
		}) as InstanceType<typeof Emoji>;
		const parent = mount(emoji.getHTML());
		try {
			parent.querySelector("img")?.dispatchEvent(new Event("error"));

			const fallback = parent.querySelector<HTMLElement>("span.md-emoji-fallback");
			expect(fallback).not.toBeNull();
			expect(fallback?.textContent).toBe(":blob:");
			expect(fallback?.getAttribute("real")).toBe("<:blob:123456789012345678>");
			expect(parent.querySelector("img")).toBeNull();
		} finally {
			parent.remove();
		}
	});

	it("the fallback is atomic in the composer: not editable, so typed text can't land inside it", () => {
		const emoji = Object.assign(Object.create(Emoji.prototype), {
			id: "123456789012345678",
			name: "<:blob:123456789012345678>",
			animated: false,
			owner: {info: {cdn: CDN}, localuser: {}},
		}) as InstanceType<typeof Emoji>;
		const parent = mount(emoji.getHTML());
		try {
			parent.querySelector("img")?.dispatchEvent(new Event("error"));

			const fallback = parent.querySelector<HTMLElement>("span.md-emoji-fallback");
			expect(fallback).not.toBeNull();
			expect(fallback?.contentEditable).toBe("false");
		} finally {
			parent.remove();
		}
	});

	it("a hostile name renders as text, never as markup", () => {
		const emoji = Object.assign(Object.create(Emoji.prototype), {
			id: "123456789012345678",
			name: ":<img src=x onerror=alert(1)>:",
			animated: false,
			owner: {info: {cdn: CDN}, localuser: {}},
		}) as InstanceType<typeof Emoji>;
		const parent = mount(emoji.getHTML());
		try {
			parent.querySelector("img")?.dispatchEvent(new Event("error"));

			const fallback = parent.querySelector<HTMLElement>("span.md-emoji-fallback");
			expect(fallback).not.toBeNull();
			expect(fallback?.querySelector("img") ?? null).toBeNull();
			expect(fallback?.textContent).toBe(":<img src=x onerror=alert(1)>:");
		} finally {
			parent.remove();
		}
	});
});

describe("custom emoji on the real network", () => {
	it("a 404 from the CDN shows the shortcode as text (the reserved missing id)", async () => {
		const emoji = new Emoji(
			{id: "404404404404404404", name: "<:gone:404404404404404404>", animated: false},
			{info: {cdn: ""}, localuser: {}} as unknown as InstanceType<typeof Guild>,
		);
		const holder = document.createElement("div");
		holder.append(emoji.getHTML());
		document.body.append(holder);
		try {
			// Connected, so the lazy img loads and the real response decides.
			await vi.waitFor(() => {
				expect(holder.querySelector("span.md-emoji-fallback")).not.toBeNull();
			});
			const fallback = holder.querySelector<HTMLElement>("span.md-emoji-fallback");
			expect(fallback?.textContent).toBe(":gone:");
			expect(fallback?.getAttribute("real")).toBe("<:gone:404404404404404404>");
		} finally {
			holder.remove();
		}
	});
});

describe("discovery images whose file is gone", () => {
	const discovery = () =>
		Object.assign(Object.create(Discovery.prototype), {
			owner: {info: {cdn: CDN}},
		}) as InstanceType<typeof Discovery>;

	it("an icon falls back to the embed avatar once; its error class clears on the fallback's load", () => {
		const img = discovery().getIconURL({
			id: "555",
			icon: "abc",
			banner: null,
		} as unknown as Parameters<InstanceType<typeof Discovery>["getIconURL"]>[0]);
		// Mocked so no network request runs; the test drives the events itself.
		const setSrcs = vi.spyOn(img, "setSrcs").mockImplementation(() => {});
		const parent = mount(img);
		try {
			img.dispatchEvent(new Event("error"));
			expect(setSrcs).toHaveBeenCalledTimes(1);
			expect(setSrcs).toHaveBeenLastCalledWith(`${CDN}/embed/avatars/3.png`);
			expect(img.classList.contains("error")).toBe(true);

			img.dispatchEvent(new Event("load"));
			expect(img.classList.contains("error")).toBe(false);

			img.dispatchEvent(new Event("error"));
			expect(setSrcs).toHaveBeenCalledTimes(1);
		} finally {
			setSrcs.mockRestore();
			parent.remove();
		}
	});

	it("a banner is removed when its file is gone", () => {
		const banner = discovery().getBannerURL({
			id: "556",
			banner: "bbb",
		} as unknown as Parameters<InstanceType<typeof Discovery>["getBannerURL"]>[0]);
		expect(banner).toBeTruthy();
		const parent = mount(banner as HTMLElement);
		try {
			(banner as HTMLElement).dispatchEvent(new Event("error"));
			expect((banner as HTMLElement).isConnected).toBe(false);
			expect(parent.querySelector("img")).toBeNull();
		} finally {
			parent.remove();
		}
	});
});

describe("app icon whose file is gone", () => {
	it("becomes the app's first letter, uppercased", () => {
		const localuser = {info: {cdn: CDN}} as unknown as Parameters<typeof appIconElm>[0];
		const app = {id: "777", icon: "ico", name: "tzurot"} as unknown as Parameters<
			typeof appIconElm
		>[1];
		const img = appIconElm(localuser, app);
		const parent = mount(img);
		try {
			img.dispatchEvent(new Event("error"));

			const letter = parent.querySelector<HTMLElement>("span.commandAppIconFallback");
			expect(letter).not.toBeNull();
			expect(letter?.textContent).toBe("T");
			expect(img.isConnected).toBe(false);
		} finally {
			parent.remove();
		}
	});

	it("keeps emoji and non-Latin first graphemes intact for app icons", () => {
		const localuser = {info: {cdn: CDN}} as unknown as Parameters<typeof appIconElm>[0];
		for (const [name, expected] of [
			["🚀Rocket", "🚀"],
			["👨‍👩‍👧‍👦Family", "👨‍👩‍👧‍👦"],
			["שלום", "ש"],
		] as const) {
			const app = {id: "778", icon: null, name} as unknown as Parameters<typeof appIconElm>[1];
			const el = appIconElm(localuser, app);
			expect(el.textContent).toBe(expected);
		}
	});
});

// Not covered here, each reachable only through a large internal flow: the webhook settings avatar
// (makeHook is a closure inside webhookMenu), the invite-page banner and icon (a top-level page
// script, nothing exported), the embed banner (inside Embed's async render path), and the emoji and
// sticker picker guild headers (built inside the picker functions).

describe("sticker whose image is gone", () => {
	it("shows its name as a bordered text box, with no image", () => {
		const sticker = Object.assign(Object.create(Sticker.prototype), {
			id: "223456789012345678",
			name: "wave",
			description: "",
			owner: {info: {cdn: CDN}},
		}) as InstanceType<typeof Sticker>;
		const parent = mount(sticker.getHTML());
		try {
			parent.querySelector("img")?.dispatchEvent(new Event("error"));

			const fallback = parent.querySelector<HTMLElement>("span.stickerFallback");
			expect(fallback).not.toBeNull();
			expect(fallback?.textContent).toBe("wave");
			expect(parent.querySelector("img")).toBeNull();
		} finally {
			parent.remove();
		}
	});
});

describe("avatar whose image is gone", () => {
	it("each new failing source gets its own default-avatar fallback; a failing default stops", () => {
		const defaultSrc = `${CDN}/embed/avatars/0.png`;
		const user = Object.assign(Object.create(User.prototype), {
			id: "111",
			avatar: "abc",
			webhook: false,
			owner: {info: {cdn: CDN}},
		}) as InstanceType<typeof User>;
		const wrapper = user.buildpfp(undefined, undefined);
		const pfp = wrapper.querySelector<safeImg>("img.pfp");
		expect(pfp).not.toBeNull();
		// Mocked so no network request runs; the test drives pfp.src itself.
		const setSrcs = vi.spyOn(pfp!, "setSrcs").mockImplementation(() => {});
		try {
			// Own avatar is gone: point at the default.
			pfp?.dispatchEvent(new Event("error"));
			expect(setSrcs).toHaveBeenCalledTimes(1);
			expect(setSrcs).toHaveBeenLastCalledWith(defaultSrc);

			// A member avatar (or userupdate) points the img at a new source that also fails: it gets
			// its own fallback.
			pfp!.src = `${CDN}/avatars/111/new.png`;
			pfp?.dispatchEvent(new Event("error"));
			expect(setSrcs).toHaveBeenCalledTimes(2);
			expect(setSrcs).toHaveBeenLastCalledWith(defaultSrc);

			// The default itself fails: no further call.
			pfp!.src = defaultSrc;
			pfp?.dispatchEvent(new Event("error"));
			expect(setSrcs).toHaveBeenCalledTimes(2);
		} finally {
			setSrcs.mockRestore();
		}
	});

	function memberAvatarFixture(
		opts: {id?: string; userAvatar?: string | null; memberAvatar?: string} = {},
	) {
		const id = opts.id ?? "111";
		const userAvatar = "userAvatar" in opts ? opts.userAvatar : "globalhash";
		const memberAvatar = "memberAvatar" in opts ? opts.memberAvatar : "memberhash";
		const user = Object.assign(Object.create(User.prototype), {
			id,
			avatar: userAvatar,
			webhook: false,
			owner: {info: {cdn: CDN}},
		}) as InstanceType<typeof User>;
		const guild = Object.assign(Object.create(Guild.prototype), {
			id: "g1",
			owner: {info: {cdn: CDN}},
		}) as InstanceType<typeof Guild>;
		const member = Object.assign(Object.create(Member.prototype), {
			id,
			avatar: memberAvatar,
			user,
			owner: guild,
		}) as typeof Member.prototype;
		return {user, guild, member};
	}

	it("falls back from a failing member avatar to the user global avatar, then to default, then stops", async () => {
		const {user, member} = memberAvatarFixture();
		const userSrc = user.getpfpsrc();
		const memberSrc = member.getpfpsrc();
		const defaultSrc = user.defaultAvatarSrc();
		expect(memberSrc).not.toBe(userSrc);
		expect(userSrc).not.toBe(defaultSrc);

		const wrapper = user.buildpfp(member, undefined);
		const pfp = wrapper.querySelector<safeImg>("img.pfp")!;
		await vi.waitFor(() => expect(pfp.src).toBe(memberSrc));

		const setSrcs = vi.spyOn(pfp, "setSrcs");
		try {
			// 1. Member avatar fails -> tries user's global avatar first.
			pfp.dispatchEvent(new Event("error"));
			await vi.waitFor(() => expect(pfp.src).toBe(userSrc));
			expect(setSrcs).toHaveBeenCalledTimes(1);
			expect(setSrcs).toHaveBeenLastCalledWith(userSrc);

			// 2. Global avatar fails too -> falls back to default avatar.
			pfp.dispatchEvent(new Event("error"));
			await vi.waitFor(() => expect(pfp.src).toBe(defaultSrc));
			expect(setSrcs).toHaveBeenCalledTimes(2);
			expect(setSrcs).toHaveBeenLastCalledWith(defaultSrc);

			// 3. Default avatar fails -> stops without looping.
			pfp.dispatchEvent(new Event("error"));
			expect(setSrcs).toHaveBeenCalledTimes(2);
		} finally {
			setSrcs.mockRestore();
		}
	});

	it("falls back through member -> user -> default when resolved via Guild", async () => {
		const {user, guild, member} = memberAvatarFixture();
		const resolveSpy = vi.spyOn(Member, "resolveMember").mockResolvedValueOnce(member);
		try {
			const wrapper = user.buildpfp(guild, undefined);
			const pfp = wrapper.querySelector<HTMLImageElement>("img.pfp")!;
			await vi.waitFor(() => expect(pfp.src).toBe(member.getpfpsrc()));

			pfp.dispatchEvent(new Event("error"));
			await vi.waitFor(() => expect(pfp.src).toBe(user.getpfpsrc()));

			pfp.dispatchEvent(new Event("error"));
			await vi.waitFor(() => expect(pfp.src).toBe(user.defaultAvatarSrc()));
		} finally {
			resolveSpy.mockRestore();
		}
	});

	it("skips straight to default when member has no guild avatar", async () => {
		// Member without a guild-specific avatar: member.getpfpsrc() === user.getpfpsrc().
		const {user: userWithGlobal, member: plainMember} = memberAvatarFixture({
			memberAvatar: undefined,
		});
		const wrapper = userWithGlobal.buildpfp(plainMember, undefined);
		const pfp = wrapper.querySelector<safeImg>("img.pfp")!;
		await vi.waitFor(() => expect(pfp.src).toBe(userWithGlobal.getpfpsrc()));
		const setSrcs = vi.spyOn(pfp, "setSrcs");
		try {
			pfp.dispatchEvent(new Event("error"));
			await vi.waitFor(() => expect(pfp.src).toBe(userWithGlobal.defaultAvatarSrc()));
			expect(setSrcs).toHaveBeenCalledTimes(1);
			pfp.dispatchEvent(new Event("error"));
			expect(setSrcs).toHaveBeenCalledTimes(1);
		} finally {
			setSrcs.mockRestore();
		}
	});

	it("skips straight to default when user has no custom global avatar", async () => {
		// Member with a guild avatar, user with no custom global avatar (getpfpsrc() === default).
		const {user: userNoGlobal, member: memberOnly} = memberAvatarFixture({
			id: "222",
			userAvatar: null,
			memberAvatar: "memberonly",
		});
		const wrapper = userNoGlobal.buildpfp(memberOnly, undefined);
		const pfp = wrapper.querySelector<safeImg>("img.pfp")!;
		await vi.waitFor(() => expect(pfp.src).toBe(memberOnly.getpfpsrc()));
		const setSrcs = vi.spyOn(pfp, "setSrcs");
		try {
			pfp.dispatchEvent(new Event("error"));
			await vi.waitFor(() => expect(pfp.src).toBe(userNoGlobal.defaultAvatarSrc()));
			expect(setSrcs).toHaveBeenCalledTimes(1);
			pfp.dispatchEvent(new Event("error"));
			expect(setSrcs).toHaveBeenCalledTimes(1);
		} finally {
			setSrcs.mockRestore();
		}
	});

	it("does not retry a global avatar that already failed before Member.resolveMember returned", async () => {
		const {user, guild, member} = memberAvatarFixture();
		const userSrc = user.getpfpsrc();
		const memberSrc = member.getpfpsrc();
		const defaultSrc = user.defaultAvatarSrc();
		let resolveMember!: (m: typeof member | undefined) => void;
		const resolveSpy = vi.spyOn(Member, "resolveMember").mockImplementationOnce(
			() =>
				new Promise((r) => {
					resolveMember = r;
				}),
		);
		try {
			const wrapper = user.buildpfp(guild, undefined);
			const pfp = wrapper.querySelector<safeImg>("img.pfp")!;
			await vi.waitFor(() => expect(pfp.src).toBe(userSrc));

			// Global avatar fails while Member.resolveMember is still in flight.
			pfp.dispatchEvent(new Event("error"));
			await vi.waitFor(() => expect(pfp.src).toBe(defaultSrc));

			// Member resolves with a guild avatar: it gets its chance.
			const setSrcs = vi.spyOn(pfp, "setSrcs");
			try {
				resolveMember(member);
				await vi.waitFor(() => expect(pfp.src).toBe(memberSrc));

				// Guild avatar fails too: must skip the already-failed global avatar and go straight to default.
				pfp.dispatchEvent(new Event("error"));
				await vi.waitFor(() => expect(pfp.src).toBe(defaultSrc));
				expect(setSrcs).not.toHaveBeenCalledWith(userSrc);
				expect(setSrcs).toHaveBeenLastCalledWith(defaultSrc);
			} finally {
				setSrcs.mockRestore();
			}
		} finally {
			resolveSpy.mockRestore();
		}
	});

	it("does not switch back to an already-failed global avatar when Member.resolveMember returns a plain member", async () => {
		const {user, guild, member: plainMember} = memberAvatarFixture({memberAvatar: undefined});
		const userSrc = user.getpfpsrc();
		const defaultSrc = user.defaultAvatarSrc();
		let resolveMember!: (m: typeof plainMember | undefined) => void;
		const resolveSpy = vi.spyOn(Member, "resolveMember").mockImplementationOnce(
			() =>
				new Promise((r) => {
					resolveMember = r;
				}),
		);
		try {
			const wrapper = user.buildpfp(guild, undefined);
			const pfp = wrapper.querySelector<safeImg>("img.pfp")!;
			await vi.waitFor(() => expect(pfp.src).toBe(userSrc));

			pfp.dispatchEvent(new Event("error"));
			await vi.waitFor(() => expect(pfp.src).toBe(defaultSrc));

			const getpfpsrc = vi.spyOn(plainMember, "getpfpsrc");
			const setSrcs = vi.spyOn(pfp, "setSrcs");
			try {
				resolveMember(plainMember);
				await vi.waitFor(() => expect(getpfpsrc).toHaveBeenCalledTimes(1));
				await drain();
				expect(setSrcs).not.toHaveBeenCalled();
				expect(pfp.src).toBe(defaultSrc);
			} finally {
				setSrcs.mockRestore();
				getpfpsrc.mockRestore();
			}
		} finally {
			resolveSpy.mockRestore();
		}
	});
});

describe("role icon whose image is gone", () => {
	it("falls back to the unicode emoji when the role has one", () => {
		const role = Object.assign(Object.create(Role.prototype), {
			id: "333",
			name: "Helpers",
			icon: "abc",
			unicode_emoji: "🔥",
			info: {cdn: CDN},
		}) as InstanceType<typeof Role>;
		const icon = role.getIcon() as HTMLElement;
		const parent = mount(icon);
		try {
			icon.dispatchEvent(new Event("error"));

			const fallback = parent.querySelector<HTMLElement>("span.roleIcon");
			expect(fallback).not.toBeNull();
			expect(fallback?.textContent).toBe("🔥");
			expect(parent.querySelector("img")).toBeNull();
		} finally {
			parent.remove();
		}
	});

	it("is removed when the role has no unicode emoji", () => {
		const role = Object.assign(Object.create(Role.prototype), {
			id: "334",
			name: "Mods",
			icon: "abc",
			unicode_emoji: undefined,
			info: {cdn: CDN},
		}) as InstanceType<typeof Role>;
		const icon = role.getIcon() as HTMLElement;
		const parent = mount(icon);
		try {
			icon.dispatchEvent(new Event("error"));

			expect(parent.querySelector("img")).toBeNull();
			expect(parent.querySelector(".roleIcon")).toBeNull();
		} finally {
			parent.remove();
		}
	});
});

describe("guild icon whose image is gone", () => {
	it("is replaced by its initials", () => {
		// A plain object, not a Guild: autoLink is off, so no client state is needed.
		const icon = Guild.generateGuildIcon(
			{id: "444", name: "Test Guild", icon: "abc", info: {cdn: CDN}},
			false,
		);
		const parent = mount(icon);
		try {
			parent.querySelector("img")?.dispatchEvent(new Event("error"));

			const blank = parent.querySelector<HTMLElement>(".blankserver");
			expect(blank).not.toBeNull();
			expect(blank?.textContent).toBe("TG");
			expect(parent.querySelector("img")).toBeNull();
		} finally {
			parent.remove();
		}
	});

	it("a Guild with autoLink off falls back to initials with no bindings, as its icon has", () => {
		const guild = Object.assign(Object.create(Guild.prototype), {
			id: "446",
			properties: {name: "Stub Guild", icon: "abc"},
			owner: {info: {cdn: CDN}},
		}) as InstanceType<typeof Guild>;
		const icon = Guild.generateGuildIcon(guild, false);
		const parent = mount(icon);
		try {
			parent.querySelector("img")?.dispatchEvent(new Event("error"));

			const blank = parent.querySelector<HTMLElement>(".blankserver");
			expect(blank).not.toBeNull();
			expect(blank?.onclick ?? null).toBeNull();
		} finally {
			parent.remove();
		}
	});

	it("a Guild with autoLink on: its failed icon's initials are bound, as the icon is", () => {
		// autoLink reads guild.localuser.guildhtml, so the owner stub carries a map.
		const guild = Object.assign(Object.create(Guild.prototype), {
			id: "447",
			properties: {name: "Bound Guild", icon: "abc"},
			owner: {info: {cdn: CDN}, guildhtml: new Map()},
		}) as InstanceType<typeof Guild>;
		const icon = Guild.generateGuildIcon(guild, true);
		const parent = mount(icon);
		try {
			parent.querySelector("img")?.dispatchEvent(new Event("error"));

			const blank = parent.querySelector<HTMLElement>(".blankserver");
			expect(blank).not.toBeNull();
			expect(blank?.onclick).not.toBeNull();
		} finally {
			parent.remove();
		}
	});

	it("a hostile guild name renders as initials text, never as markup", () => {
		const icon = Guild.generateGuildIcon(
			{id: "445", name: "<img src=x onerror=alert(1)>", icon: "abc", info: {cdn: CDN}},
			false,
		);
		const parent = mount(icon);
		try {
			parent.querySelector("img")?.dispatchEvent(new Event("error"));

			const blank = parent.querySelector<HTMLElement>(".blankserver");
			expect(blank).not.toBeNull();
			expect(blank?.querySelector("img") ?? null).toBeNull();
			expect(parent.querySelector("img")).toBeNull();
		} finally {
			parent.remove();
		}
	});

	it("keeps emoji, ZWJ clusters, and non-Latin guild initials intact", () => {
		for (const [name, expected] of [
			["שלום עולם", "שע"],
			["🚀 Rocket", "🚀R"],
			["👨‍👩‍👧‍👦 Family", "👨‍👩‍👧‍👦F"],
		] as const) {
			const icon = Guild.generateGuildIcon({id: "448", name, icon: null, info: {cdn: CDN}}, false);
			const blank = icon.classList.contains("blankserver")
				? icon
				: icon.querySelector<HTMLElement>(".blankserver");
			expect(blank?.textContent).toBe(expected);
		}
	});
});

describe("image fallback recovery on window online", () => {
	class FakeProbeImage {
		static last: FakeProbeImage[] = [];
		decoding = "";
		crossOrigin = "";
		src = "";
		onload: (() => void) | null = null;
		onerror: (() => void) | null = null;
		constructor() {
			FakeProbeImage.last.push(this);
		}
	}

	it("recovers a broken custom emoji img when online probe succeeds, and stays as text when probe fails", () => {
		const RealImage = globalThis.Image;
		FakeProbeImage.last = [];
		globalThis.Image = FakeProbeImage as unknown as typeof Image;
		const emoji = Object.assign(Object.create(Emoji.prototype), {
			id: "123456789012345679",
			name: "<:blob:123456789012345679>",
			animated: false,
			owner: {info: {cdn: CDN}, localuser: {}},
		}) as InstanceType<typeof Emoji>;
		const parent = mount(emoji.getHTML());
		try {
			const originalImg = parent.querySelector("img")!;
			originalImg.dispatchEvent(new Event("error"));
			expect(parent.querySelector("span.md-emoji-fallback")).not.toBeNull();

			// Probe fails first: stays fallback.
			window.dispatchEvent(new Event("online"));
			expect(FakeProbeImage.last).toHaveLength(1);
			FakeProbeImage.last[0].onerror?.();
			expect(parent.querySelector("span.md-emoji-fallback")).not.toBeNull();
			expect(parent.querySelector("img")).toBeNull();

			// Next online event probe succeeds: swaps original img back in.
			window.dispatchEvent(new Event("online"));
			expect(FakeProbeImage.last).toHaveLength(2);
			FakeProbeImage.last[1].onload?.();
			expect(parent.querySelector("img")).toBe(originalImg);
			expect(parent.querySelector("span.md-emoji-fallback")).toBeNull();

			// Recovery re-armed onImgBroken: failing again falls back cleanly.
			originalImg.dispatchEvent(new Event("error"));
			expect(parent.querySelector("span.md-emoji-fallback")).not.toBeNull();
		} finally {
			globalThis.Image = RealImage;
			parent.remove();
		}
	});

	it("recovers in-place src swap, hidden avatar, removed banner, and preserves updated guild aria-label", async () => {
		const {onImgBroken} = await import("./utils/imgFallback");
		const RealImage = globalThis.Image;
		FakeProbeImage.last = [];
		globalThis.Image = FakeProbeImage as unknown as typeof Image;
		const container = document.createElement("div");
		document.body.append(container);
		try {
			// In-place src swap
			const swapped = document.createElement("img");
			swapped.src = `${CDN}/orig.png`;
			container.append(swapped);
			onImgBroken(swapped, () => {
				swapped.src = `${CDN}/fallback.png`;
			});
			swapped.dispatchEvent(new Event("error"));
			expect(swapped.src).toBe(`${CDN}/fallback.png`);

			// Hidden avatar
			const hiddenImg = document.createElement("img");
			hiddenImg.src = `${CDN}/avatar.png`;
			container.append(hiddenImg);
			onImgBroken(hiddenImg, () => {
				hiddenImg.hidden = true;
			});
			hiddenImg.dispatchEvent(new Event("error"));
			expect(hiddenImg.hidden).toBe(true);

			// Removed banner
			const bannerSlot = document.createElement("div");
			const banner = document.createElement("img");
			banner.src = `${CDN}/banner.png`;
			const sibling = document.createElement("span");
			bannerSlot.append(banner, sibling);
			container.append(bannerSlot);
			onImgBroken(banner, () => banner.remove());
			banner.dispatchEvent(new Event("error"));
			expect(banner.isConnected).toBe(false);

			// Guild icon with updated aria-label
			const guild = Object.assign(Object.create(Guild.prototype), {
				id: "449",
				properties: {name: "Aria Guild", icon: "abc"},
				owner: {info: {cdn: CDN}, guildhtml: new Map()},
			}) as InstanceType<typeof Guild>;
			const guildEl = Guild.generateGuildIcon(guild, true);
			container.append(guildEl);
			const guildImg = guildEl.querySelector("img")!;
			await vi.waitFor(() => expect(guildImg.src).toContain("/icons/449/abc.png"));
			guildImg.setAttribute("aria-label", "Aria Guild (3 unread)");
			guildImg.dispatchEvent(new Event("error"));
			const blank = guildEl.querySelector<HTMLElement>(".blankserver")!;
			blank.setAttribute("aria-label", "Aria Guild (5 unread)");

			// Detached fallback is never probed
			const detached = document.createElement("img");
			detached.src = `${CDN}/detached.png`;
			const detachedParent = document.createElement("div");
			detachedParent.append(detached);
			onImgBroken(detached, () => {
				const sp = document.createElement("span");
				return sp;
			});
			detached.dispatchEvent(new Event("error"));

			window.dispatchEvent(new Event("online"));
			const probedSrcs = FakeProbeImage.last.map((p) => p.src);
			expect(probedSrcs).not.toContain(`${CDN}/detached.png`);
			expect(probedSrcs).toContain(`${CDN}/orig.png`);
			expect(probedSrcs).toContain(`${CDN}/avatar.png`);
			expect(probedSrcs).toContain(`${CDN}/banner.png`);

			for (const p of FakeProbeImage.last) p.onload?.();

			expect(swapped.src).toBe(`${CDN}/orig.png`);
			expect(hiddenImg.hidden).toBe(false);
			expect(hiddenImg.src).toBe(`${CDN}/avatar.png`);
			expect(banner.isConnected).toBe(true);
			expect(banner.nextSibling).toBe(sibling);
			expect(guildEl.querySelector("img")).toBe(guildImg);
			expect(guildImg.getAttribute("aria-label")).toBe("Aria Guild (5 unread)");
		} finally {
			globalThis.Image = RealImage;
			container.remove();
		}
	});

	it("clears src before safeImg.setSrcs on recovery and copies img.crossOrigin to the probe", async () => {
		const RealImage = globalThis.Image;
		FakeProbeImage.last = [];
		globalThis.Image = FakeProbeImage as unknown as typeof Image;
		const container = document.createElement("div");
		document.body.append(container);
		try {
			const guild = Object.assign(Object.create(Guild.prototype), {
				id: "450",
				properties: {name: "Reload Guild", icon: "xyz"},
				owner: {info: {cdn: CDN}, guildhtml: new Map()},
			}) as InstanceType<typeof Guild>;
			const guildEl = Guild.generateGuildIcon(guild, true);
			container.append(guildEl);
			const guildImg = guildEl.querySelector("img") as safeImg;
			await vi.waitFor(() => expect(guildImg.src).toContain("/icons/450/xyz.png"));
			const origSrc = guildImg.src;
			guildImg.crossOrigin = "anonymous";

			const removeAttrSpy = vi.spyOn(guildImg, "removeAttribute");
			const setSrcsSpy = vi.spyOn(guildImg, "setSrcs");

			guildImg.dispatchEvent(new Event("error"));
			expect(guildEl.querySelector(".blankserver")).not.toBeNull();

			window.dispatchEvent(new Event("online"));
			const probe = FakeProbeImage.last.find((p) => p.src === origSrc);
			expect(probe).toBeDefined();
			expect(probe?.crossOrigin).toBe("anonymous");

			probe!.onload?.();

			expect(removeAttrSpy).toHaveBeenCalledWith("src");
			expect(setSrcsSpy).toHaveBeenCalledWith(origSrc);
			expect(removeAttrSpy.mock.invocationCallOrder[0]).toBeLessThan(
				setSrcsSpy.mock.invocationCallOrder[0],
			);
			// Checked before awaiting: cdn.test fails immediately in Chromium and re-fires fallback.
			expect(guildEl.querySelector("img")).toBe(guildImg);
			await vi.waitFor(() => expect(guildImg.src).toBe(origSrc));
		} finally {
			globalThis.Image = RealImage;
			container.remove();
		}
	});

	it("registers Discovery.getIconURL async setSrcs fallback for online recovery", async () => {
		const RealImage = globalThis.Image;
		FakeProbeImage.last = [];
		globalThis.Image = FakeProbeImage as unknown as typeof Image;
		const discovery = Object.assign(Object.create(Discovery.prototype), {
			owner: {info: {cdn: CDN}},
		}) as InstanceType<typeof Discovery>;
		const img = discovery.getIconURL({
			id: "559",
			icon: "origicon",
			banner: null,
		} as unknown as Parameters<InstanceType<typeof Discovery>["getIconURL"]>[0]);
		let parent: HTMLDivElement | undefined;
		try {
			// Wait while detached so Chromium doesn't error on cdn.test before the test drives it.
			await vi.waitFor(() => expect(img.src).toContain("/icons/559/origicon.png"));
			const origSrc = img.src;
			parent = mount(img);

			img.dispatchEvent(new Event("error"));
			await vi.waitFor(() => expect(img.src).toBe(`${CDN}/embed/avatars/3.png`));

			window.dispatchEvent(new Event("online"));
			const probe = FakeProbeImage.last.find((p) => p.src === origSrc);
			expect(probe).toBeDefined();
			const setSrcsSpy = vi.spyOn(img, "setSrcs");
			probe!.onload?.();

			// Spying confirms recovery queued origSrc even though cdn.test errors fast in Chromium.
			expect(setSrcsSpy).toHaveBeenCalledWith(origSrc);
			expect(img.isPendingSource()).toBe(true);
		} finally {
			globalThis.Image = RealImage;
			parent?.remove();
		}
	});

	it("TASK-399: inplace recovery drops instead of overwriting a newer src or unhidden img", async () => {
		const {onImgBroken} = await import("./utils/imgFallback");
		const RealImage = globalThis.Image;
		FakeProbeImage.last = [];
		globalThis.Image = FakeProbeImage as unknown as typeof Image;
		const container = document.createElement("div");
		document.body.append(container);
		try {
			const swapped = document.createElement("img");
			swapped.src = `${CDN}/old-inplace.png`;
			container.append(swapped);
			onImgBroken(swapped, () => {
				swapped.src = `${CDN}/fb-inplace.png`;
			});
			swapped.dispatchEvent(new Event("error"));
			expect(swapped.src).toBe(`${CDN}/fb-inplace.png`);

			// Caller navigates/updates the img to a newer source before online fires.
			swapped.src = `${CDN}/newer-inplace.png`;

			const unhid = document.createElement("img");
			unhid.src = `${CDN}/old-hidden.png`;
			container.append(unhid);
			onImgBroken(unhid, () => {
				unhid.hidden = true;
			});
			unhid.dispatchEvent(new Event("error"));
			expect(unhid.hidden).toBe(true);
			unhid.hidden = false;

			window.dispatchEvent(new Event("online"));
			const probedSrcs = FakeProbeImage.last.map((p) => p.src);
			expect(probedSrcs).not.toContain(`${CDN}/old-inplace.png`);
			expect(probedSrcs).not.toContain(`${CDN}/old-hidden.png`);
			expect(swapped.src).toBe(`${CDN}/newer-inplace.png`);
		} finally {
			globalThis.Image = RealImage;
			container.remove();
		}
	});

	it("TASK-399: caps online recovery probes after 5 consecutive failures", async () => {
		const {onImgBroken} = await import("./utils/imgFallback");
		const RealImage = globalThis.Image;
		FakeProbeImage.last = [];
		globalThis.Image = FakeProbeImage as unknown as typeof Image;
		const container = document.createElement("div");
		document.body.append(container);
		try {
			const img = document.createElement("img");
			img.src = `${CDN}/capped.png`;
			container.append(img);
			onImgBroken(img, () => {
				img.src = `${CDN}/capped-fb.png`;
			});
			img.dispatchEvent(new Event("error"));

			for (let i = 0; i < 5; i++) {
				window.dispatchEvent(new Event("online"));
				const latest = FakeProbeImage.last.at(-1)!;
				expect(latest.src).toBe(`${CDN}/capped.png`);
				latest.onerror?.();
			}
			expect(FakeProbeImage.last).toHaveLength(5);

			// 6th online event must not issue another probe.
			window.dispatchEvent(new Event("online"));
			expect(FakeProbeImage.last).toHaveLength(5);
		} finally {
			globalThis.Image = RealImage;
			container.remove();
		}
	});
});
