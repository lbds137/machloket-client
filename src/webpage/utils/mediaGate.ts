import {I18n} from "../i18n.js";
import {isKlipyMediaUrl} from "./klipy.js";

/** The account's own server, as this client knows it: where its media may load from unasked.
 * `klipy` is true only when this server offers KLIPY in its GIF providers. */
export type MediaHosts = {cdn?: string; api?: string; klipy?: boolean};

/** Merges KLIPY direct-load eligibility into `info`. */
export function withKlipy(info: MediaHosts | undefined, klipy: boolean): MediaHosts | undefined {
	if (!info) return klipy ? {klipy: true} : undefined;
	return klipy ? {...info, klipy: true} : info;
}

function originOf(url: string | undefined) {
	if (!url) return undefined;
	try {
		return new URL(url).origin;
	} catch {
		return undefined;
	}
}

/**
 * Whether loading `url` reaches only the account's own server, this client, or nothing at all.
 * Media anywhere else is the sender's pick, and loading it on render would tell that host who
 * read the message and when. The proxy fields don't count on their own: a bot sets those too,
 * so only the address actually requested decides. The whole origin must match: the own host in
 * plain http can be read on the way. A relative address isn't own media: the loaders downstream
 * (refreshIfNeeded, refreshURL) parse with no base and would throw. Without the account's
 * hosts, nothing remote counts as own.
 */
export function isOwnMedia(url: string | undefined, hosts: MediaHosts | undefined): boolean {
	if (!url) return false;
	let parsed: URL;
	try {
		parsed = new URL(url);
	} catch {
		return false;
	}
	if (parsed.protocol === "blob:" || parsed.protocol === "data:") return true;
	if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
	if (parsed.origin === location.origin) return true;
	const own = [originOf(hosts?.cdn), originOf(hosts?.api)].filter((o) => o !== undefined);
	return own.includes(parsed.origin);
}

/**
 * Whether loading `url` without a Load tap is permitted: either the account's own server /
 * this client (`isOwnMedia`), or one of KLIPY's documented HTTPS media hosts (`isKlipyMediaUrl`)
 * when this server offers KLIPY in its GIF providers (`hosts?.klipy`).
 */
export function isDirectMedia(url: string | undefined, hosts: MediaHosts | undefined): boolean {
	return isOwnMedia(url, hosts) || (Boolean(hosts?.klipy) && isKlipyMediaUrl(url));
}

/** The host a placeholder names for `url`. */
function shownHost(url: string | undefined) {
	if (!url) return "?";
	try {
		return new URL(url, location.href).host || "?";
	} catch {
		return "?";
	}
}

/** What a Load tap is remembered by for `url`: its origin, as own media is judged (isOwnMedia),
 * so the same host in plain http or on another port is asked about again. An address with no
 * origin of its own is remembered only as itself. */
function loadedKey(url: string | undefined) {
	if (!url) return "?";
	try {
		const parsed = new URL(url, location.href);
		return parsed.origin === "null" ? parsed.href : parsed.origin;
	} catch {
		return url;
	}
}

let placeholderIds = 0;

/** Focus `elm` (made focusable from script only if it wasn't), keeping the page where it is. */
function takeFocus(elm: HTMLElement | undefined) {
	if (!elm) return;
	if (elm.tabIndex < 0 && !elm.hasAttribute("tabindex")) elm.tabIndex = -1;
	elm.focus({preventScroll: true});
}

/**
 * The Load row. `onLoad` gets whether the button had keyboard focus: removing it would drop
 * focus to the page, so the caller hands it to what it loaded.
 */
function placeholderFor(hosts: Iterable<string>, onLoad: (hadFocus: boolean) => void) {
	const div = document.createElement("div");
	div.classList.add("mediaGate");
	const text = document.createElement("span");
	text.id = `mediaGate-${++placeholderIds}`;
	text.textContent = I18n.media.otherHost([...hosts].join(", "));
	const button = document.createElement("button");
	button.type = "button";
	button.textContent = I18n.media.load();
	// Every embed's button says "Load": the host text is what tells them apart.
	button.setAttribute("aria-describedby", text.id);
	button.onclick = (e) => {
		// The placeholder can sit inside a clickable embed or message: the tap is the load's alone.
		e.stopPropagation();
		onLoad(document.activeElement === button);
	};
	button.onkeydown = (e) => {
		// The button's own keys press it; a message or viewer above must not act on them too.
		if (e.key === "Enter" || e.key === " ") e.stopPropagation();
	};
	div.append(text, button);
	return div;
}

/**
 * The origins a Load tap allowed for the thing that keeps this set (an embed): drawing that
 * thing again shows media from them without asking again. The Load row names their hosts.
 */
export type LoadedOrigins = Set<string>;

/**
 * Holds one embed's media from other hosts behind a single Load tap; media on the account's
 * own server loads straight away, and so does media from an origin in `loaded`. A tap adds the
 * origins of what it loaded to `loaded`.
 */
export class MediaGate {
	private readonly held: {load: () => void; elm?: HTMLElement}[] = [];
	private readonly hostsShown = new Set<string>();
	private readonly heldKeys = new Set<string>();
	constructor(
		private readonly hosts: MediaHosts | undefined,
		private readonly loaded?: LoadedOrigins,
	) {}
	/** Runs `load` now for own or already loaded media; otherwise keeps it (and hides `elm`)
	 * until Load. */
	add(url: string | undefined, load: () => void, elm?: HTMLElement) {
		if (isDirectMedia(url, this.hosts) || this.loaded?.has(loadedKey(url))) {
			load();
			return;
		}
		this.hostsShown.add(shownHost(url));
		this.heldKeys.add(loadedKey(url));
		if (elm) elm.hidden = true;
		this.held.push({load, elm});
	}
	/** The Load row for everything held, or nothing when every piece was own. */
	placeholder(): HTMLElement | undefined {
		if (!this.held.length) return undefined;
		const div = placeholderFor(this.hostsShown, (hadFocus) => {
			for (const key of this.heldKeys) this.loaded?.add(key);
			const held = this.held.splice(0);
			for (const {load, elm} of held) {
				if (elm) elm.hidden = false;
				load();
			}
			if (hadFocus) takeFocus(held.find((h) => h.elm)?.elm);
			div.remove();
		});
		return div;
	}
}

/**
 * The Load row for one piece of media from `url`'s host; `onLoad` runs on the tap (after which
 * the row is the caller's to replace). For a view that must rebuild itself rather than swap one
 * element, such as the image viewer.
 */
export function loadPrompt(url: string | undefined, onLoad: (hadFocus: boolean) => void) {
	return placeholderFor([shownHost(url)], onLoad);
}

/**
 * `build()` straight away when `url` is own media; otherwise a placeholder naming its host that
 * swaps itself for `build()` on Load. `build` must not start any request before it's called.
 */
export function gateMedia(
	url: string | undefined,
	hosts: MediaHosts | undefined,
	build: () => HTMLElement,
): HTMLElement {
	return gateMediaAll([url], hosts, build);
}

/**
 * Like `gateMedia`, for a view (such as a GIF video + poster) whose load contacts more than one
 * address: runs `build()` straight away only when every defined address is own media or from
 * an origin in `loaded`; otherwise shows one Load row naming each other foreign host, and on
 * Load adds their origins to `loaded` and swaps itself for `build()`.
 */
export function gateMediaAll(
	urls: (string | undefined)[],
	hosts: MediaHosts | undefined,
	build: () => HTMLElement,
	loaded?: LoadedOrigins,
): HTMLElement {
	const foreign = new Set<string>();
	const keys = new Set<string>();
	for (const url of urls) {
		if (url === undefined || isDirectMedia(url, hosts)) continue;
		const key = loadedKey(url);
		if (loaded?.has(key)) continue;
		foreign.add(shownHost(url));
		keys.add(key);
	}
	if (!foreign.size) return build();
	const div = placeholderFor(foreign, (hadFocus) => {
		for (const key of keys) loaded?.add(key);
		const built = build();
		div.replaceWith(built);
		if (hadFocus) takeFocus(built);
	});
	return div;
}
