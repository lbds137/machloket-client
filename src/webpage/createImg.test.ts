import {afterEach, expect, it, vi} from "vitest";

// Load in app entry order so cyclic module imports evaluate cleanly.
await import("./localuser");
const {createImg, safeImgUrl} = await import("./utils/utils");
const {animatePrefs} = await import("./utils/gifPlayback");
const {Embed} = await import("./embed");
const {File} = await import("./file");
const {User} = await import("./user");
const {Member} = await import("./member");
const {Guild} = await import("./guild");
const {I18n} = await import("./i18n");
await I18n.done;

function stubReducedMotion(matches: boolean) {
	const orig = window.matchMedia.bind(window);
	return vi.spyOn(window, "matchMedia").mockImplementation((query: string) => {
		if (query === "(prefers-reduced-motion: reduce)") {
			return {
				matches,
				media: query,
				onchange: null,
				addEventListener: () => {},
				removeEventListener: () => {},
				addListener: () => {},
				removeListener: () => {},
				dispatchEvent: () => false,
			} as MediaQueryList;
		}
		return orig(query);
	});
}

afterEach(() => {
	vi.restoreAllMocks();
});

it("TASK-221: animated createImg with focusableOnHover in 'hover' mode is keyboard-focusable and animates on focusin/focusout", async () => {
	stubReducedMotion(false);
	vi.spyOn(animatePrefs, "getMode").mockResolvedValue("hover");

	const anim = "https://cdn.example/cat.gif";
	const still = "https://cdn.example/cat.png";
	const img = createImg(anim, still, undefined, "gif", true);

	await vi.waitFor(() => expect(img.src).toBe(still));
	expect(img.tabIndex).toBe(0);
	expect(img.classList.contains("animatedGif")).toBe(true);

	// Focusing starts animation; blurring returns to the still.
	img.dispatchEvent(new FocusEvent("focusin"));
	await vi.waitFor(() => expect(img.src).toBe(anim));

	img.dispatchEvent(new FocusEvent("focusout"));
	await vi.waitFor(() => expect(img.src).toBe(still));

	// Pointer leave does not stop a focused GIF, and focusout does not stop a hovered GIF.
	img.dispatchEvent(new FocusEvent("focusin"));
	await vi.waitFor(() => expect(img.src).toBe(anim));
	img.dispatchEvent(new Event("mouseover"));
	img.dispatchEvent(new Event("mouseleave"));
	await Promise.resolve();
	expect(img.src).toBe(anim);

	img.dispatchEvent(new Event("mouseover"));
	img.dispatchEvent(new FocusEvent("focusout"));
	await Promise.resolve();
	expect(img.src).toBe(anim);

	img.dispatchEvent(new Event("mouseleave"));
	await vi.waitFor(() => expect(img.src).toBe(still));
});

it("TASK-221: static createImg does not add a keyboard tab stop in 'hover' mode", async () => {
	stubReducedMotion(false);
	vi.spyOn(animatePrefs, "getMode").mockResolvedValue("hover");

	const img = createImg("https://cdn.example/photo.png", undefined, undefined, "gif", true);
	await vi.waitFor(() => expect(img.src).toBe("https://cdn.example/photo.png"));
	expect(img.tabIndex).toBe(-1);
	expect(img.classList.contains("animatedGif")).toBe(false);
});

it("TASK-221: animated createImg with a container elm animates on focusin/focusout without duplicating an existing tab stop", async () => {
	stubReducedMotion(false);
	vi.spyOn(animatePrefs, "getMode").mockResolvedValue("hover");

	const anim = "https://cdn.example/a_avatar.gif";
	const still = "https://cdn.example/a_avatar.png";

	// Non-focusable wrapper (e.g. .messageimgdiv in file.ts): img gets tabIndex 0 when opt-in.
	const wrapper = document.createElement("div");
	const img = createImg(anim, still, wrapper, "gif", true);
	wrapper.append(img);

	await vi.waitFor(() => expect(img.src).toBe(still));
	expect(img.tabIndex).toBe(0);

	img.dispatchEvent(new FocusEvent("focusin", {bubbles: true}));
	await vi.waitFor(() => expect(img.src).toBe(anim));

	img.dispatchEvent(new FocusEvent("focusout", {bubbles: true}));
	await vi.waitFor(() => expect(img.src).toBe(still));

	// Already-focusable container (e.g. a button/row): img does NOT add a redundant nested tab stop.
	const focusable = document.createElement("div");
	focusable.tabIndex = 0;
	const img2 = createImg(anim, still, focusable, "gif", true);
	focusable.append(img2);

	await vi.waitFor(() => expect(img2.src).toBe(still));
	expect(img2.tabIndex).toBe(-1);

	focusable.dispatchEvent(new FocusEvent("focusin", {bubbles: true}));
	await vi.waitFor(() => expect(img2.src).toBe(anim));

	focusable.dispatchEvent(new FocusEvent("focusout", {bubbles: true}));
	await vi.waitFor(() => expect(img2.src).toBe(still));
});

it("TASK-221: OS prefers-reduced-motion makes 'Play GIFs: always' behave as 'on hover' for animated createImg", async () => {
	stubReducedMotion(true);
	vi.spyOn(animatePrefs, "getMode").mockResolvedValue("always");

	const anim = "https://cdn.example/party.gif";
	const still = "https://cdn.example/party.png";
	const img = createImg(anim, still, undefined, "gif", true);

	await vi.waitFor(() => expect(img.src).toBe(still));
	expect(img.tabIndex).toBe(0);

	img.dispatchEvent(new FocusEvent("focusin"));
	await vi.waitFor(() => expect(img.src).toBe(anim));

	img.dispatchEvent(new FocusEvent("focusout"));
	await vi.waitFor(() => expect(img.src).toBe(still));
});

it("TASK-221: createImg.setPaused switches an autoplaying animated image between its still and animated src", async () => {
	stubReducedMotion(false);
	vi.spyOn(animatePrefs, "getMode").mockResolvedValue("always");

	const anim = "https://cdn.example/spin.gif";
	const still = "https://cdn.example/spin.png";
	const img = createImg(anim, still);
	await vi.waitFor(() => expect(img.src).toBe(anim));

	img.setPaused(true);
	await vi.waitFor(() => expect(img.src).toBe(still));

	img.setPaused(false);
	await vi.waitFor(() => expect(img.src).toBe(anim));
});

it("TASK-221: an animated image embed in 'always' mode renders a per-GIF pause/play toggle button", async () => {
	stubReducedMotion(false);
	vi.spyOn(animatePrefs, "getMode").mockResolvedValue("always");
	vi.spyOn(Embed, "gifPlaybackMode").mockResolvedValue("always");

	const owner = {
		localuser: {
			favorites: {hasGif: () => false, favoriteGif: vi.fn(), unfavoriteGif: vi.fn()},
		},
		channel: {
			guild: {
				localuser: {refreshIfNeeded: async (u: string) => u, info: {cdn: "https://cdn.example"}},
			},
		},
	};
	const div = new Embed(
		{
			type: "image",
			url: "https://cdn.example/dance.gif",
			image: {url: "https://cdn.example/dance.gif", width: 200, height: 100},
		} as never,
		owner as never,
	).generateHTML();

	const btn = await vi.waitFor(() => {
		const found = div.querySelector<HTMLButtonElement>("button.gifPauseBtn");
		if (!found) throw new Error("no pause button yet");
		return found;
	});
	expect(btn.hasAttribute("aria-pressed")).toBe(false);
	expect(btn.getAttribute("aria-label")).toBe(I18n.media.pauseGif());
	btn.click();
	expect(btn.getAttribute("aria-label")).toBe(I18n.media.playGif());
	btn.click();
	expect(btn.getAttribute("aria-label")).toBe(I18n.media.pauseGif());
});

it("TASK-221: an animated file attachment in 'always' mode hides its pause button until the spoiler overlay is revealed", async () => {
	stubReducedMotion(false);
	vi.spyOn(animatePrefs, "getMode").mockResolvedValue("always");

	const file = new File(
		{
			id: "f1",
			filename: "SPOILER_cat.gif",
			url: "https://cdn.example/cat.gif",
			size: 1024,
			content_type: "image/gif",
			width: 200,
			height: 150,
		},
		null,
		{cdn: "https://cdn.example"},
	);
	const div = file.getHTML();
	const btn = await vi.waitFor(() => {
		const found = div.querySelector<HTMLButtonElement>("button.gifPauseBtn");
		if (!found) throw new Error("no pause button yet");
		return found;
	});
	const spoiler = div.querySelector<HTMLElement>(".fSpoil");
	expect(spoiler).not.toBeNull();
	// Hidden (out of visual and Tab order) while the spoiler is unrevealed.
	expect(btn.hidden).toBe(true);

	// Revealing the spoiler removes .fSpoil and reveals the pause control.
	spoiler!.click();
	expect(div.querySelector(".fSpoil")).toBeNull();
	expect(btn.hidden).toBe(false);
});

it("TASK-221: User.buildpfp with an animated avatar in 'hover' mode adds no extra keyboard tab stop", async () => {
	stubReducedMotion(false);
	vi.spyOn(animatePrefs, "getMode").mockResolvedValue("hover");

	const user = Object.assign(Object.create(User.prototype), {
		id: "222",
		avatar: "a_animatedhash",
		webhook: false,
		owner: {info: {cdn: "https://cdn.test"}},
	}) as InstanceType<typeof User>;
	const wrapper = user.buildpfp(undefined, undefined);
	const pfp = wrapper.querySelector<HTMLImageElement>("img.pfp")!;
	await vi.waitFor(() => expect(pfp.src).toContain("a_animatedhash"));
	expect(pfp.tabIndex).toBe(-1);
	expect(pfp.hasAttribute("tabindex")).toBe(false);
});

it("TASK-80: createImg clears its error class on every successful load", () => {
	vi.spyOn(animatePrefs, "getMode").mockResolvedValue("hover");
	const img = createImg("https://cdn.example/pic.png");
	img.dispatchEvent(new Event("error"));
	expect(img.classList.contains("error")).toBe(true);

	img.dispatchEvent(new Event("load"));
	expect(img.classList.contains("error")).toBe(false);

	// Subsequent error -> load cycle also clears without needing a fresh once-listener.
	img.dispatchEvent(new Event("error"));
	expect(img.classList.contains("error")).toBe(true);
	img.dispatchEvent(new Event("load"));
	expect(img.classList.contains("error")).toBe(false);
});

it("TASK-80: a superseded createImg revision never overwrites a newer setSrcs and drops stale animated attributes", async () => {
	stubReducedMotion(false);
	let resolveMode!: (mode: string) => void;
	vi.spyOn(animatePrefs, "getMode").mockReturnValue(
		new Promise<string>((r) => {
			resolveMode = r;
		}),
	);

	const img = createImg("https://cdn.example/old.gif", "https://cdn.example/old.png");
	// Replace with a static image before the first source's preference promise resolves.
	img.setSrcs("https://cdn.example/new.png");

	const assigned: string[] = [];
	const desc = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, "src")!;
	Object.defineProperty(img, "src", {
		configurable: true,
		get: () => desc.get!.call(img),
		set: (v: string) => {
			assigned.push(v);
			desc.set!.call(img, v);
		},
	});

	resolveMode("hover");
	await vi.waitFor(() => expect(img.src).toBe("https://cdn.example/new.png"));
	expect(assigned).toEqual(["https://cdn.example/new.png"]);
	expect(img.tabIndex).toBe(-1);
	expect(img.classList.contains("animatedGif")).toBe(false);
	expect(img.hasAttribute("crossorigin")).toBe(false);
});

it("TASK-80: an older error firing after buildpfp calls setSrcs(memberAvatar) does not overwrite the member avatar with the default", async () => {
	stubReducedMotion(false);
	vi.spyOn(animatePrefs, "getMode").mockResolvedValue("hover");
	const CDN = "https://cdn.test";
	const memberSrc = `${CDN}/guilds/g1/users/u1/avatars/member.png`;
	const defaultSrc = `${CDN}/embed/avatars/0.png`;

	const user = Object.assign(Object.create(User.prototype), {
		id: "111",
		avatar: "global-broken",
		webhook: false,
		owner: {info: {cdn: CDN}},
	}) as InstanceType<typeof User>;
	const guild = Object.create(Guild.prototype) as InstanceType<typeof Guild>;

	let resolveDeferredMember!: (v: unknown) => void;
	const memberDeferred = new Promise((r) => {
		resolveDeferredMember = r;
	});
	vi.spyOn(Member, "resolveMember").mockImplementationOnce(
		() => memberDeferred as ReturnType<typeof Member.resolveMember>,
	);
	const wrapper = user.buildpfp(guild, undefined);
	const pfp = wrapper.querySelector<HTMLImageElement>("img.pfp")!;
	await vi.waitFor(() => expect(pfp.src).toContain("global-broken"));

	// Resolve member -> calls pfp.setSrcs(memberSrc), which awaits isAnimated/aniOpt.
	resolveDeferredMember({getpfpsrc: () => memberSrc});
	await Promise.resolve();
	// Global avatar error arrives in the microtask window before memberSrc lands on pfp.src.
	pfp.dispatchEvent(new Event("error"));

	await vi.waitFor(() => expect(pfp.src).toBe(memberSrc));
	await new Promise((r) => setTimeout(r, 20));
	expect(pfp.src).toBe(memberSrc);
	expect(pfp.src).not.toBe(defaultSrc);
});

it("TASK-221: resuming an animated image while frame capture is pending keeps it playing", async () => {
	stubReducedMotion(false);
	vi.spyOn(animatePrefs, "getMode").mockResolvedValue("always");

	let resolveBlob!: (b: Blob) => void;
	const convertToBlob = vi.spyOn(OffscreenCanvas.prototype, "convertToBlob").mockImplementation(
		() =>
			new Promise<Blob>((r) => {
				resolveBlob = r;
			}),
	);
	const drawImage = vi
		.spyOn(OffscreenCanvasRenderingContext2D.prototype, "drawImage")
		.mockImplementation(() => {});

	const anim = "https://cdn.example/resume-race.gif";
	const img = createImg(anim);
	await vi.waitFor(() => expect(img.src).toBe(anim));

	Object.defineProperty(img, "complete", {configurable: true, get: () => true});
	Object.defineProperty(img, "naturalWidth", {configurable: true, get: () => 16});
	Object.defineProperty(img, "naturalHeight", {configurable: true, get: () => 16});

	// Pause starts captureStaticSrc -> blocked inside convertToBlob().
	img.setPaused(true);
	await vi.waitFor(() => expect(convertToBlob).toHaveBeenCalledTimes(1));

	// User resumes before convertToBlob resolves.
	img.setPaused(false);
	resolveBlob(new Blob(["still"], {type: "image/png"}));
	await new Promise((r) => setTimeout(r, 20));

	expect(drawImage).toHaveBeenCalledTimes(1);
	expect(img.src).toBe(anim);
});

it("TASK-221: canvas capture failure does not cache the animated URL and reverts the pause state", async () => {
	stubReducedMotion(false);
	vi.spyOn(animatePrefs, "getMode").mockResolvedValue("always");
	vi.spyOn(OffscreenCanvasRenderingContext2D.prototype, "drawImage").mockImplementation(() => {
		throw new DOMException("tainted canvas", "SecurityError");
	});

	const anim = "https://cdn.example/tainted-cors.gif";
	const img = createImg(anim);
	await vi.waitFor(() => expect(img.src).toBe(anim));

	Object.defineProperty(img, "complete", {configurable: true, get: () => true});
	Object.defineProperty(img, "naturalWidth", {configurable: true, get: () => 16});
	Object.defineProperty(img, "naturalHeight", {configurable: true, get: () => 16});

	const stateChanges: boolean[] = [];
	img.setPaused(true, (paused) => stateChanges.push(paused));
	await vi.waitFor(() => expect(stateChanges).toEqual([false]));
	expect(img.src).toBe(anim);
});

it("TASK-80: a late load or hover while setSrcs is pending never captures or overwrites the uncommitted source", async () => {
	stubReducedMotion(false);
	vi.spyOn(animatePrefs, "getMode").mockResolvedValue("hover");
	const drawImage = vi
		.spyOn(OffscreenCanvasRenderingContext2D.prototype, "drawImage")
		.mockImplementation(() => {});

	const srcA = "https://cdn.example/source-a.gif";
	const srcB = "https://cdn.example/source-b.gif";
	const img = createImg(srcA);
	await vi.waitFor(() => expect(img.src).toBe(srcA));

	Object.defineProperty(img, "complete", {configurable: true, get: () => true});
	Object.defineProperty(img, "naturalWidth", {configurable: true, get: () => 16});
	Object.defineProperty(img, "naturalHeight", {configurable: true, get: () => 16});

	// Queue source B; while its async applySrc is still pending, A's late load and mouseover fire.
	img.setSrcs(srcB);
	expect(img.isPendingSource()).toBe(true);
	img.dispatchEvent(new Event("load"));
	img.dispatchEvent(new MouseEvent("mouseover"));
	// Neither event may capture A's pixels under B or bypass applySrc.
	expect(img.src).toBe(srcA);
	expect(drawImage).not.toHaveBeenCalled();

	await vi.waitFor(() => expect(img.src).toBe(srcB));
	expect(img.isPendingSource()).toBe(false);
});

it("TASK-221: setPaused(true) before load freezes once loaded, and reverts if load errors", async () => {
	stubReducedMotion(false);
	vi.spyOn(animatePrefs, "getMode").mockResolvedValue("always");

	// Path 1: paused before load -> load arrives -> captures and swaps to blob still.
	vi.spyOn(OffscreenCanvasRenderingContext2D.prototype, "drawImage").mockImplementation(() => {});
	vi.spyOn(OffscreenCanvas.prototype, "convertToBlob").mockResolvedValue(
		new Blob(["frame"], {type: "image/png"}),
	);
	const anim1 = "https://cdn.example/prepause-load.gif";
	const img1 = createImg(anim1);
	await vi.waitFor(() => expect(img1.src).toBe(anim1));

	let loaded = false;
	Object.defineProperty(img1, "complete", {configurable: true, get: () => loaded});
	Object.defineProperty(img1, "naturalWidth", {configurable: true, get: () => (loaded ? 16 : 0)});
	Object.defineProperty(img1, "naturalHeight", {configurable: true, get: () => (loaded ? 16 : 0)});

	const changes1: boolean[] = [];
	img1.setPaused(true, (p) => changes1.push(p));
	await Promise.resolve();
	expect(img1.src).toBe(anim1);

	loaded = true;
	img1.dispatchEvent(new Event("load"));
	await vi.waitFor(() => expect(img1.src.startsWith("blob:")).toBe(true));
	expect(changes1).toEqual([]);

	// Path 2: paused before load -> error fires instead -> reverts pause state.
	const anim2 = "https://cdn.example/prepause-error.gif";
	const img2 = createImg(anim2);
	await vi.waitFor(() => expect(img2.src).toBe(anim2));
	Object.defineProperty(img2, "complete", {configurable: true, get: () => false});
	const changes2: boolean[] = [];
	img2.setPaused(true, (p) => changes2.push(p));
	img2.dispatchEvent(new Event("error"));
	expect(changes2).toEqual([false]);
});

it("TASK-80: createImg refuses unsafe URL schemes", async () => {
	stubReducedMotion(false);
	vi.spyOn(animatePrefs, "getMode").mockResolvedValue("hover");
	const img = createImg("javascript:alert(1)");
	await new Promise((r) => setTimeout(r, 20));
	expect(img.getAttribute("src")).toBeNull();
});

it("safeImgUrl returns null for an empty string", () => {
	expect(safeImgUrl("")).toBeNull();
});
