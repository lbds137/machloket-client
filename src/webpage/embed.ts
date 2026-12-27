import {isolate, isolatedName} from "./utils/bidi.js";
import {Message} from "./message.js";
import {MarkDown} from "./markdown.js";
import {embedjson, invitejson} from "./jsontypes.js";
import {createImg, getapiurls, getInstances, readStoredAccounts} from "./utils/utils.js";
import {onImgBroken} from "./utils/imgFallback.js";
import {Guild} from "./guild.js";
import {I18n} from "./i18n.js";
import {ImagesDisplay} from "./disimg.js";
import {File} from "./file.js";
import {CDNParams} from "./utils/cdnParams.js";
import {acceptInvite} from "./utils/acceptInvite.js";
import {apiFetch} from "./utils/apiFetch.js";
import {DEFAULT_ANIMATE_GIFS, getPreferences} from "./utils/storage/userPreferences.js";
import {createGifPauseButton, effectiveAnimateMode} from "./utils/gifPlayback.js";
import {gateMediaAll, MediaGate, type LoadedOrigins, type MediaHosts} from "./utils/mediaGate.js";
import {hasKlipyProvider, isKlipyMediaUrl} from "./utils/klipy.js";

/** The hosts that serve YouTube's embeddable player. */
const YOUTUBE_PLAYER_HOSTS = new Set([
	"youtube.com",
	"www.youtube.com",
	"youtube-nocookie.com",
	"www.youtube-nocookie.com",
]);

/** The player iframe's src for a video embed, or null when the url isn't YouTube's player. */
export function youtubeEmbedSrc(videoUrl: string): string | null {
	if (!URL.canParse(videoUrl)) return null;
	const url = new URL(videoUrl);
	// The scheme check is the point: javascript://youtube.com/… parses with host youtube.com.
	if (url.protocol !== "https:" || !YOUTUBE_PLAYER_HOSTS.has(url.host)) return null;
	if (!url.pathname.startsWith("/embed/") || url.username || url.password) return null;
	url.searchParams.set("autoplay", "1");
	return url.href;
}

type Sized = {width?: number | null; height?: number | null};

/** The width an embedded picture or GIF is drawn at: scaled down, never up, to fit a 288px box.
 * Undefined unless both sides are positive numbers (an embed's sizes come from its sender). */
function fittedWidth(media: Sized | undefined) {
	const {width, height} = media ?? {};
	if (!width || !height || !(width > 0) || !(height > 0)) return undefined;
	if (!Number.isFinite(width) || !Number.isFinite(height)) return undefined;
	const max = 96 * 3;
	return width / Math.max(1, width / max, height / max);
}

/** `src` when it's an absolute http(s) url without credentials, else undefined: an embed's urls
 * come from whoever sent it. */
function httpSrc(src: unknown) {
	if (typeof src !== "string" || !URL.canParse(src)) return undefined;
	const url = new URL(src);
	if (url.protocol !== "https:" && url.protocol !== "http:") return undefined;
	return url.username || url.password ? undefined : url.href;
}

export type GifPlaybackHandle = {
	toggle: () => void;
	setPaused: (paused: boolean) => void;
	cleanup: () => void;
};

let sharedGifObserver: IntersectionObserver | undefined;
let sharedGifObserverCtor: typeof IntersectionObserver | undefined;
const gifObserverCallbacks = new WeakMap<Element, (entry: IntersectionObserverEntry) => void>();
const gifPlaybackCleanups = new WeakMap<HTMLVideoElement, () => void>();
const gifVideoTeardowns = new WeakMap<HTMLVideoElement, () => void>();

/** Eagerly tears down GIF video playback and IntersectionObserver registrations inside `root`
 * before its DOM is removed or replaced (an already-offscreen video receives no IO callback on
 * removal, so relying solely on the observer callback would keep it observed). */
export function teardownGifVideos(root: ParentNode): void {
	for (const video of root.querySelectorAll("video")) {
		gifVideoTeardowns.get(video)?.();
		gifPlaybackCleanups.get(video)?.();
	}
}

function getGifObserver(): IntersectionObserver | undefined {
	if (typeof IntersectionObserver !== "function") return undefined;
	if (!sharedGifObserver || sharedGifObserverCtor !== IntersectionObserver) {
		sharedGifObserverCtor = IntersectionObserver;
		sharedGifObserver = new IntersectionObserver((entries) => {
			for (const entry of entries) {
				gifObserverCallbacks.get(entry.target)?.(entry);
			}
		});
	}
	return sharedGifObserver;
}

/** Starts and stops a GIF's video as the "Play GIFs" setting (and OS `prefers-reduced-motion`)
 * says: always (with offscreen IntersectionObserver pause + user pause toggle), on hover or
 * keyboard focus (never hover alone), or never (the still stays). */
export function applyGifPlayback(
	video: HTMLVideoElement,
	mode: string,
	onUserPauseChange?: (paused: boolean) => void,
): GifPlaybackHandle {
	const play = () => void video.play().catch(() => {});
	const effective = effectiveAnimateMode(mode);
	if (effective === "always") {
		let userPaused = false;
		let inView = true;
		let wasConnected = video.isConnected;
		const observer = getGifObserver();
		const sync = () => {
			const shouldPlay = !userPaused && inView;
			video.autoplay = shouldPlay;
			if (shouldPlay) play();
			else video.pause();
		};
		const setPaused = (paused: boolean) => {
			if (userPaused === paused) return;
			userPaused = paused;
			sync();
			onUserPauseChange?.(paused);
		};
		const toggle = () => setPaused(!userPaused);
		sync();
		video.classList.add("gifvClickable");
		video.addEventListener("click", toggle);
		if (observer) {
			// One-way teardown once a mounted video leaves the DOM (messages rebuild DOM on re-entry).
			gifObserverCallbacks.set(video, (entry) => {
				if (!video.isConnected) {
					if (wasConnected) {
						video.autoplay = false;
						video.pause();
						observer.unobserve(video);
						gifObserverCallbacks.delete(video);
						gifPlaybackCleanups.delete(video);
						return;
					}
					// Detached-at-observe (e.g. rendered offscreen during history prepend): sync to
					// not-in-view without unobserving so attaching offscreen does not keep autoplay on.
					inView = entry.isIntersecting;
					sync();
					return;
				}
				wasConnected = true;
				inView = entry.isIntersecting;
				sync();
			});
			observer.observe(video);
		}
		const cleanup = () => {
			observer?.unobserve(video);
			gifObserverCallbacks.delete(video);
			gifPlaybackCleanups.delete(video);
			video.classList.remove("gifvClickable");
			video.removeEventListener("click", toggle);
			video.autoplay = false;
			video.pause();
		};
		gifPlaybackCleanups.set(video, cleanup);
		return {
			toggle,
			setPaused,
			cleanup,
		};
	} else if (effective === "hover") {
		video.tabIndex = 0;
		// Either one keeps it playing: leaving with the pointer doesn't stop a focused GIF.
		let hovered = false;
		let focused = false;
		const update = () => {
			if (hovered || focused) play();
			else video.pause();
		};
		const listeners: Array<[string, EventListener]> = [];
		const on = (type: string, set: () => void) => {
			const fn: EventListener = () => {
				set();
				update();
			};
			listeners.push([type, fn]);
			video.addEventListener(type, fn);
		};
		on("mouseenter", () => (hovered = true));
		on("mouseleave", () => (hovered = false));
		on("focus", () => (focused = true));
		on("blur", () => (focused = false));
		const cleanup = () => {
			gifPlaybackCleanups.delete(video);
			for (const [type, fn] of listeners) video.removeEventListener(type, fn);
			video.pause();
		};
		gifPlaybackCleanups.set(video, cleanup);
		return {
			toggle: () => {},
			setPaused: () => {},
			cleanup,
		};
	}
	return {toggle: () => {}, setPaused: () => {}, cleanup: () => {}};
}

/** Each stored account's wellknown, read straight from the store: no fold and no Specialuser
 * per account, since a link embed only needs these strings. An account moved by a re-key ledger
 * therefore still matches its old host's invite links until another caller (such as boot) folds
 * the store. Entries without a string `serverurls.wellknown` contribute nothing. */
function storedWellknowns(): string[] {
	const info = readStoredAccounts();
	if (!info) return [];
	const wellknowns: string[] = [];
	for (const value of Object.values(info.users)) {
		if (!value || typeof value !== "object") continue;
		const serverurls = (value as {serverurls?: unknown}).serverurls;
		if (!serverurls || typeof serverurls !== "object") continue;
		const wellknown = (serverurls as {wellknown?: unknown}).wellknown;
		if (typeof wellknown === "string") wellknowns.push(wellknown);
	}
	return wellknowns;
}

class Embed {
	type: string;
	owner: Message;
	json: embedjson;
	/** The origins a Load tap on this embed allowed: drawn again (a re-render, scrolling back), it
	 * shows their media at once, as a File does. A message whose embeds arrive again gets new
	 * embeds, which ask again. */
	private readonly loadedOrigins: LoadedOrigins = new Set();
	constructor(json: embedjson, owner: Message) {
		this.type = this.getType(json);
		this.owner = owner;
		this.json = json;
	}
	getType(json: embedjson) {
		if (!json || typeof json !== "object") return "rich";
		if (json.type === "link" && json.url && URL.canParse(json.url)) {
			const instances = getInstances()
				?.map((_) => _.url)
				.filter((_) => undefined !== _)
				.concat(storedWellknowns());
			if (!instances?.length) return json.type || "rich";
			const Url = new URL(json.url);
			const paramInstance = new URLSearchParams(Url.search).get("instance");
			const host =
				paramInstance && URL.canParse(paramInstance) ? new URL(paramInstance).host : Url.host;
			for (const instance of instances) {
				if (instance && URL.canParse(instance) && new URL(instance).host === host) {
					const code = Url.pathname.split("/").at(-1) ?? "";
					json.invite = {
						url: instance,
						code,
					};
					return "invite";
				}
			}
		}
		return json.type || "rich";
	}
	generateHTML(onMediaFailed?: () => boolean) {
		switch (this.type) {
			case "rich":
				return this.generateRich();
			case "image":
				return this.generateImage();
			case "gifv":
				return this.generateGifv(onMediaFailed);
			case "invite":
				return this.generateInvite();
			case "link":
				return this.generateLink();
			case "video":
			case "article":
				return this.generateArticle();
			default:
				console.warn(`unsupported embed type ${this.type}, please add support dev :3`, this.json);
				return document.createElement("div"); //prevent errors by giving blank div
		}
	}
	/** Whether this embed draws its own link's media, so the link's text is hidden as on Discord.
	 * Only an image or GIF with something to draw stands in; any other card keeps the text. */
	replacesLinkText(text: string) {
		if (!text || this.json.url !== text) return false;
		if (this.type === "image") return Boolean(this.picture);
		if (this.type === "gifv") return Boolean(this.gifvVideoSrc || this.picture);
		return false;
	}
	/** The still an image or GIF embed draws, with the url it loads (`src`): a link preview's
	 * `thumbnail`, else the server's own image embeds' `image`; undefined when neither has an
	 * http(s) url. */
	get picture() {
		for (const pic of [this.json.thumbnail, this.json.image]) {
			const direct = httpSrc(pic?.url);
			const src =
				this.klipyEnabled && isKlipyMediaUrl(direct) ? direct : (httpSrc(pic?.proxy_url) ?? direct);
			if (pic && src) return {...pic, src};
		}
		return undefined;
	}
	/** What a GIF embed's video plays by: the "Play GIFs" setting. */
	static async gifPlaybackMode(): Promise<string> {
		return (await getPreferences()).animateGifs;
	}
	/** A GIF embed's looping video, when it has an http(s) one. */
	get gifvVideoSrc() {
		const video = this.json.video;
		const direct = httpSrc(video?.url);
		return this.klipyEnabled && isKlipyMediaUrl(direct)
			? direct
			: (httpSrc(video?.proxy_url) ?? direct);
	}
	get message() {
		return this.owner;
	}
	get channel() {
		return this.message.channel;
	}
	get guild() {
		return this.channel.guild;
	}
	get localuser() {
		return this.guild.localuser;
	}
	/** Whether the account's instance offers KLIPY in its GIF providers. */
	private get klipyEnabled(): boolean {
		const providers =
			this.message?.channel?.guild?.localuser?.gifProviders ??
			this.message?.channel?.localuser?.gifProviders;
		return hasKlipyProvider(providers);
	}
	/** The account's own hosts for the media gate; none known (a bare owner) means none is own. */
	private get mediaHosts(): MediaHosts | undefined {
		const info =
			this.message?.channel?.guild?.localuser?.info ?? this.message?.channel?.localuser?.info;
		if (!info) return this.klipyEnabled ? {klipy: true} : undefined;
		return this.klipyEnabled ? {...info, klipy: true} : info;
	}
	/** `build()` at once when every address in `urls` is own or instance-enabled KLIPY media, or
	 * from an origin this embed's Load already allowed; otherwise behind one Load row naming the
	 * other hosts. */
	private gated(urls: (string | undefined)[], build: () => HTMLElement): HTMLElement {
		return gateMediaAll(urls, this.mediaHosts, build, this.loadedOrigins);
	}
	private loadImageUrl(
		img: HTMLImageElement,
		target: Record<string, unknown>,
		proxyKey: string,
		urlKey: string,
		gate?: MediaGate,
	) {
		const directSrc = httpSrc(target[urlKey]);
		const useDirect = this.klipyEnabled && isKlipyMediaUrl(directSrc);
		const proxySrc = useDirect ? undefined : httpSrc(target[proxyKey]);
		const src = useDirect ? directSrc : (proxySrc ?? directSrc);
		if (!src) return false;
		const key = proxySrc ? proxyKey : urlKey;
		const start = () => {
			const refresh = this.localuser?.refreshIfNeeded?.(src);
			if (refresh) {
				refresh
					.then((url) => {
						const resolved = httpSrc(url) ?? src;
						target[key] = resolved;
						img.src = resolved;
					})
					.catch(() => {
						img.src = src;
					});
			} else {
				img.src = src;
			}
		};
		if (gate) gate.add(src, start, img);
		else start();
		return true;
	}
	generateRich() {
		const div = document.createElement("div");
		div.style.backgroundColor =
			typeof this.json.color === "number" &&
			Number.isInteger(this.json.color) &&
			this.json.color >= 0 &&
			this.json.color <= 0xffffff
				? "#" + this.json.color.toString(16).padStart(6, "0")
				: "var(--embed-bg-side)";

		div.classList.add("embed-color", "rich-embed");

		const embed = document.createElement("div");
		embed.classList.add("embed");
		div.append(embed);
		// Media from any host but the account's own waits for one Load tap for the whole embed.
		const gate = new MediaGate(this.mediaHosts, this.loadedOrigins);

		// Discord's small image at the top right, the text flowing beside it.
		const thumbnail = this.json.thumbnail;
		const hasThumbnail = Boolean(httpSrc(thumbnail?.proxy_url) ?? httpSrc(thumbnail?.url));
		if (thumbnail && hasThumbnail) {
			const img = document.createElement("img");
			img.classList.add("embedThumbnail");
			this.loadImageUrl(img, thumbnail, "proxy_url", "url", gate);
			embed.append(img);
		}
		if (this.json.provider?.name) {
			const provider = document.createElement("p");
			provider.classList.add("provider");
			provider.textContent = this.json.provider.name;
			embed.append(provider);
		}

		if (this.json.author) {
			const authorline = document.createElement("div");
			if (httpSrc(this.json.author.proxy_icon_url) ?? httpSrc(this.json.author.icon_url)) {
				const img = document.createElement("img");
				img.classList.add("authorEmbedImg");
				// The instance's proxy copy, when the server made one, keeps viewers off the bot's host.
				this.loadImageUrl(img, this.json.author, "proxy_icon_url", "icon_url", gate);
				authorline.append(img);
			}
			const a = this.json.author.url ? document.createElement("a") : document.createElement("span");
			a.textContent = this.json.author.name as string;
			if (this.json.author.url) {
				MarkDown.safeLink(a, this.json.author.url, null, {masked: true});
				a.classList.add("username");
			}

			authorline.append(a);
			embed.append(authorline);
		}
		if (typeof this.json.title === "string" && this.json.title) {
			const title = document.createElement("a");
			title.append(new MarkDown(this.json.title, this.channel).makeHTML());
			if (this.json.url) {
				MarkDown.safeLink(title, this.json.url, null, {masked: true});
			}
			title.classList.add("embedtitle");
			embed.append(title);
		}
		if (typeof this.json.description === "string" && this.json.description) {
			const p = document.createElement("p");
			p.append(new MarkDown(this.json.description, this.channel).makeHTML());
			embed.append(p);
		}

		if (Array.isArray(this.json.fields)) {
			// Discord's layout: consecutive inline fields share a row, up to three (two beside a
			// thumbnail), splitting its 12 columns; any other field takes a row of its own.
			const fields = document.createElement("div");
			fields.classList.add("embedFields");
			const maxRow = hasThumbnail ? 2 : 3;
			let row: HTMLDivElement[] = [];
			const flushRow = () => {
				for (const item of row) {
					item.style.gridColumn = `span ${12 / row.length}`;
				}
				row = [];
			};
			for (const thing of this.json.fields) {
				if (!thing || typeof thing !== "object") continue;
				const div = document.createElement("div");
				const b = document.createElement("b");
				b.textContent = thing.name ?? "";
				div.append(b);
				const p = document.createElement("p");
				p.append(
					new MarkDown(typeof thing.value === "string" ? thing.value : "", this.channel).makeHTML(),
				);
				p.classList.add("embedp");
				div.append(p);

				if (thing.inline) {
					div.classList.add("inline");
					row.push(div);
					if (row.length === maxRow) flushRow();
				} else {
					flushRow();
					div.style.gridColumn = "span 12";
				}
				fields.append(div);
			}
			flushRow();
			embed.append(fields);
		}
		if (this.json.image && (httpSrc(this.json.image.proxy_url) ?? httpSrc(this.json.image.url))) {
			const img = document.createElement("img");
			img.classList.add("embedImg");
			if (this.json.image.width) {
				img.width = this.json.image.width;
			}
			if (this.json.image.height) {
				img.height = this.json.image.height;
			}
			this.loadImageUrl(img, this.json.image, "proxy_url", "url", gate);
			embed.append(img);
		}
		if (this.json.footer || this.json.timestamp) {
			const footer = document.createElement("div");
			if (
				this.json.footer &&
				(httpSrc(this.json.footer.proxy_icon_url) ?? httpSrc(this.json.footer.icon_url))
			) {
				const img = document.createElement("img");
				this.loadImageUrl(img, this.json.footer, "proxy_icon_url", "icon_url", gate);
				img.classList.add("embedicon");
				footer.append(img);
			}
			if (this.json?.footer?.text) {
				const span = document.createElement("span");
				span.textContent = this.json.footer.text;
				footer.append(span);
			}
			if (this.json?.footer && this.json?.timestamp) {
				const span = document.createElement("span");
				span.textContent = " • ";
				footer.append(span);
			}
			if (this.json?.timestamp) {
				const span = document.createElement("span");
				span.textContent = new Date(this.json.timestamp).toLocaleString(I18n.locale);
				footer.append(span);
			}
			embed.append(footer);
		}
		const held = gate.placeholder();
		if (held) embed.append(held);
		return div;
	}
	generateImage() {
		const pic = this.picture;
		if (!pic) {
			const div = document.createElement("div");
			div.classList.add("messageimgdiv");
			return div;
		}
		return this.gated([pic.src], () => {
			const div = document.createElement("div");
			div.classList.add("messageimgdiv");
			this.fillImage(div);
			return div;
		});
	}
	private fillImage(div: HTMLDivElement, onBroken?: () => void) {
		const pic = this.picture;
		if (!pic) return;
		const src = pic.src;
		const img = createImg(src, undefined, undefined, "gif", true);
		img.classList.add("messageimg");
		img.style.height = "auto";
		const openLightbox = () => {
			const full = new ImagesDisplay([
				new File(
					{
						id: "",
						filename: "",
						url: src,
						size: -1,
						content_type: "image/",
					},
					null,
					this.mediaHosts,
				),
			]);
			full.show();
		};
		img.onclick = openLightbox;
		img.onkeydown = (e) => {
			if (e.key === "Enter" || e.key === " ") {
				e.preventDefault();
				e.stopPropagation();
				openLightbox();
			}
		};
		// An `image` may come without its size: then the picture keeps its own.
		const width = fittedWidth(pic);
		if (width) img.style.width = width + "px";
		if (onBroken) {
			onImgBroken(img, () => {
				div.replaceChildren();
				onBroken();
			});
		}
		img.isAnimated().then(async (animated) => {
			if (!animated || img.parentNode !== div) return;
			const mode = await img.getAnimateMode();
			if (img.parentNode !== div) return;
			if (img.getAttribute("role") === "button" && !img.hasAttribute("aria-label")) {
				img.setAttribute("aria-label", I18n.media.gif());
			}
			if (mode === "always") {
				const pauseControl = createGifPauseButton((paused) =>
					img.setPaused(paused, (actual) => pauseControl.setPaused(actual)),
				);
				img.after(pauseControl.button);
			}
			// A favourite GIF is kept with its size: without one there's no star to offer.
			const {width: picWidth, height: picHeight} = pic;
			if (!this.owner || !width || !picWidth || !picHeight) return;
			// Keyed by the original's address; a proxy-only picture has only its proxy's.
			const original = new URL(httpSrc(pic.url) ?? src);
			const url = original.origin + original.pathname;
			const span = document.createElement("span");
			span.classList.add("svg-gifstar");
			if (this.owner.localuser.favorites.hasGif(url)) {
				span.classList.add("favorited");
			}
			div.append(span);

			span.onclick = () => {
				if (!this.owner) return;
				const fav = this.owner.localuser.favorites;

				if (fav.hasGif(url)) {
					span.classList.remove("favorited");
					fav.unfavoriteGif(url);
				} else {
					span.classList.add("favorited");
					fav.favoriteGif(url, {
						src: url,
						width: picWidth,
						height: picHeight,
					});
				}
			};
		});
		div.append(img);
	}
	generateLink() {
		const table = document.createElement("table");
		table.classList.add("embed", "linkembed");
		const trtop = document.createElement("tr");
		table.append(trtop);
		if (this.json.url && this.json.title) {
			const td = document.createElement("td");
			const a = document.createElement("a");
			MarkDown.safeLink(a, this.json.url, null, {masked: true});
			a.textContent = this.json.title;
			a.classList.add("embedtitle");
			td.append(a);
			trtop.append(td);
		}
		const gate = new MediaGate(this.mediaHosts, this.loadedOrigins);
		{
			const td = document.createElement("td");
			const thumbnail = this.json.thumbnail;
			if (thumbnail && (httpSrc(thumbnail.proxy_url) ?? httpSrc(thumbnail.url))) {
				const img = document.createElement("img");
				img.classList.add("embedimg");
				img.onclick = () => {
					if (!img.src) return;
					const full = new ImagesDisplay([
						new File(
							{id: "", filename: "", url: img.src, size: -1, content_type: "image/"},
							null,
							this.mediaHosts,
						),
					]);
					full.show();
				};
				this.loadImageUrl(img, thumbnail, "proxy_url", "url", gate);
				td.append(img);
			}
			trtop.append(td);
		}
		const held = gate.placeholder();
		if (held) {
			const tr = document.createElement("tr");
			const td = document.createElement("td");
			td.append(held);
			tr.append(td);
			table.append(tr);
		}
		const bottomtr = document.createElement("tr");
		const td = document.createElement("td");
		if (this.json.description) {
			const span = document.createElement("span");
			span.textContent = this.json.description;
			td.append(span);
		}
		bottomtr.append(td);
		table.append(bottomtr);
		return table;
	}
	invcache: [invitejson, {cdn: string; api: string}] | undefined;
	generateInvite() {
		if (this.invcache && (!this.json.invite || !this.localuser)) {
			return this.generateLink();
		}
		const div = document.createElement("div");
		div.classList.add("embed", "inviteEmbed", "flexttb");
		const json1 = this.json.invite;
		const load = async () => {
			let json: invitejson;
			let info: {cdn: string; api: string};
			if (!this.invcache) {
				if (!json1) {
					div.classList.remove("embed", "inviteEmbed", "flexttb");
					div.append(this.generateLink());
					return;
				}
				const tempinfo = await getapiurls(json1.url);

				if (!tempinfo) {
					div.classList.remove("embed", "inviteEmbed", "flexttb");
					div.append(this.generateLink());
					return;
				}
				info = tempinfo;
				const res = await apiFetch(info.api + "/invites/" + json1.code).catch(() => undefined);
				// Whatever stops the preview (a refusal, no answer, a page that isn't the invite's
				// JSON) gives way to the plain link, as a refused invite always has.
				const loaded = res?.ok ? ((await res.json().catch(() => null)) as invitejson | null) : null;
				if (!loaded?.guild || !loaded.channel) {
					div.classList.remove("embed", "inviteEmbed", "flexttb");
					div.append(this.generateLink());
					return;
				}
				json = loaded;
				this.invcache = [json, info];
			} else {
				[json, info] = this.invcache;
			}
			const rawGuild = json.guild;
			const channel = json.channel;
			if (!rawGuild || !channel) {
				div.classList.remove("embed", "inviteEmbed", "flexttb");
				div.append(this.generateLink());
				return;
			}
			if (rawGuild.banner) {
				const banner = document.createElement("img");
				banner.src =
					info.cdn +
					"/banners/" +
					rawGuild.id +
					"/" +
					rawGuild.banner +
					".png" +
					new CDNParams({expectedSize: 256});
				banner.classList.add("banner");
				div.append(banner);
				onImgBroken(banner, () => banner.remove());
			}
			const guild: NonNullable<invitejson["guild"]> & {info?: {cdn: string}} = rawGuild;
			guild.info = info;
			const icon = Guild.generateGuildIcon(
				guild as NonNullable<invitejson["guild"]> & {info: {cdn: string}},
			);
			const iconrow = document.createElement("div");
			iconrow.classList.add("flexltr");
			iconrow.append(icon);
			{
				const guildinfo = document.createElement("div");
				guildinfo.classList.add("flexttb", "invguildinfo");
				const name = document.createElement("b");
				name.textContent = guild.name;
				guildinfo.append(name);

				const members = document.createElement("span");
				const rawCount = json.approximate_member_count ?? guild.member_count;
				const count =
					typeof rawCount === "number" && Number.isFinite(rawCount)
						? rawCount.toLocaleString(I18n.locale)
						: undefined;
				const nodes: (string | Node)[] = [];
				if (channel.name) nodes.push("#", isolatedName(channel.name));
				if (count !== undefined) {
					if (nodes.length > 0) nodes.push(" • ");
					nodes.push(I18n.invite.members(count));
				}
				members.replaceChildren(...nodes);
				guildinfo.append(members);
				members.classList.add("subtext");
				iconrow.append(guildinfo);
			}

			div.append(iconrow);
			const h2 = document.createElement("h2");
			h2.textContent = json.inviter
				? I18n.invite.invitedBy(isolate(json.inviter.username))
				: I18n.invite.invitedTo(isolate(guild.name));
			div.append(h2);
			const button = document.createElement("button");
			button.textContent = I18n.invite.accept();
			if (this.localuser.info.api.startsWith(info.api) && this.localuser.guildids.has(guild.id)) {
				button.textContent = I18n.invite.alreadyJoined();
				button.disabled = true;
			}
			button.classList.add("acceptinvbutton");
			div.append(button);
			button.onclick = (_) => {
				if (this.localuser.info.api.startsWith(info.api)) {
					button.disabled = true;
					acceptInvite(this.localuser.info.api, json.code, this.localuser.headers)
						.then(
							(result) => {
								// The accept and the already-member refusal both land in the guild; a real refusal alerts.
								if (result.ok) {
									this.localuser.openJoinedGuild(guild.id);
								} else {
									button.disabled = false;
									alert(result.message);
								}
							},
							(err) => {
								button.disabled = false;
								console.error(err);
								alert(I18n.requestFailed("offline"));
							},
						)
						// A throw while landing is not the request's failure: the join went through,
						// so the "offline" alert above stays the request's alone. The button comes back
						// (a retry lands as already-member), the error is logged, not left unhandled,
						// and the user is told the join worked and how to get there.
						.catch((err: unknown) => {
							button.disabled = false;
							console.error(err);
							alert(I18n.invite.joinedNotOpened());
						});
				} else {
					if (this.json.invite) {
						const params = new URLSearchParams("");
						params.set("instance", this.json.invite.url);
						const encoded = params.toString();
						const url = `${location.origin}/invite/${this.json.invite.code}?${encoded}`;
						window.open(url, "_blank");
					}
				}
			};
		};
		// A preview fetches from the instance the link names (one of the instance list's or a
		// logged-in account's, picked by the sender), so every viewer would contact that third
		// party as the message renders. Invites to this account's own instance load straight
		// away; any other waits for a tap.
		if (json1 && !this.invcache && !this.isOwnInstance(json1.url)) {
			const host = URL.canParse(json1.url) ? new URL(json1.url).host : json1.url;
			const label = document.createElement("span");
			label.textContent = I18n.invite.otherInstance(host);
			const show = document.createElement("button");
			show.textContent = I18n.invite.showPreview();
			show.classList.add("acceptinvbutton");
			show.onclick = () => {
				show.disabled = true;
				load().then(() => {
					label.remove();
					show.remove();
				});
			};
			div.append(label, show);
		} else {
			load();
		}
		return div;
	}
	private isOwnInstance(url: string) {
		const own = this.localuser?.info?.wellknown;
		return (
			URL.canParse(url) && !!own && URL.canParse(own) && new URL(url).origin === new URL(own).origin
		);
	}
	/** A GIF (Tenor, Giphy): Discord sends it as a short video, drawn muted and looping in place of
	 * the link. Without an http(s) video — or if the video fails at the network — its still is
	 * drawn instead, falling back to the link text when no usable media remains. */
	generateGifv(onMediaFailed?: () => boolean) {
		const fallbackToLink = (div: HTMLDivElement) => {
			if (onMediaFailed?.()) return;
			const url = httpSrc(this.json.url);
			if (url) {
				const a = document.createElement("a");
				MarkDown.safeLink(a, url);
				a.textContent = url;
				div.replaceChildren(a);
			} else {
				div.replaceChildren();
			}
		};
		const src = this.gifvVideoSrc;
		const pic = this.picture;
		if (!src) {
			if (!pic) {
				const div = document.createElement("div");
				div.classList.add("messageimgdiv");
				return div;
			}
			return this.gated([pic.src], () => {
				const div = document.createElement("div");
				div.classList.add("messageimgdiv");
				this.fillImage(div, () => fallbackToLink(div));
				return div;
			});
		}
		return this.gated(pic ? [src, pic.src] : [src], () => {
			const div = document.createElement("div");
			div.classList.add("messageimgdiv");
			const video = document.createElement("video");
			video.classList.add("gifvEmbed");
			video.src = src;
			video.muted = true;
			video.loop = true;
			video.playsInline = true;
			video.setAttribute("aria-label", I18n.media.gif());
			if (pic) video.poster = pic.src;
			// With a poster to show, nothing loads until the GIF plays ("Play GIFs: never" fetches none).
			video.preload = pic ? "none" : "metadata";
			const width = fittedWidth(this.json.video) ?? fittedWidth(pic);
			if (width) video.style.width = width + "px";
			let tornDown = false;
			let cleanupPlayback: (() => void) | undefined;
			const teardown = () => {
				tornDown = true;
				cleanupPlayback?.();
				cleanupPlayback = undefined;
				gifVideoTeardowns.delete(video);
			};
			gifVideoTeardowns.set(video, teardown);
			video.addEventListener(
				"error",
				() => {
					if (tornDown) return;
					teardown();
					if (pic) {
						div.replaceChildren();
						this.fillImage(div, () => fallbackToLink(div));
					} else {
						fallbackToLink(div);
					}
				},
				{once: true},
			);
			// A settings read that fails plays as the setting's default, rather than never wiring
			// playback at all. Guarded on teardown and video still sitting in div in case it already
			// failed or its message was removed before preferences resolved.
			Embed.gifPlaybackMode()
				.catch(() => DEFAULT_ANIMATE_GIFS)
				.then((mode) => {
					if (tornDown || video.parentNode !== div) return;
					if (effectiveAnimateMode(mode) === "always") {
						let handle: GifPlaybackHandle | undefined;
						const pauseControl = createGifPauseButton((paused) => handle?.setPaused(paused));
						handle = applyGifPlayback(video, mode, (paused) => pauseControl.setPaused(paused));
						cleanupPlayback = handle.cleanup;
						video.after(pauseControl.button);
					} else {
						cleanupPlayback = applyGifPlayback(video, mode).cleanup;
					}
				});
			div.append(video);
			return div;
		});
	}
	generateArticle() {
		const colordiv = document.createElement("div");
		colordiv.style.backgroundColor = "#000000";
		colordiv.classList.add("embed-color");

		const div = document.createElement("div");
		div.classList.add("embed");
		if (this.json.provider?.name) {
			const provider = document.createElement("p");
			provider.classList.add("provider");
			provider.textContent = this.json.provider.name;
			div.append(provider);
		}
		const a = document.createElement("a");
		if (this.json.url && this.json.url) {
			MarkDown.safeLink(a, this.json.url, null, {masked: !!this.json.title});
			a.textContent = this.json.title || this.json.url;
			a.classList.add("embedtitle");
			div.append(a);
		}
		if (this.json.description) {
			const description = document.createElement("p");
			description.textContent = this.json.description;
			div.append(description);
		}
		const thumbnail = this.json.thumbnail;
		if (thumbnail && (httpSrc(thumbnail.proxy_url) ?? httpSrc(thumbnail.url))) {
			const img = document.createElement("img");
			let thumbW = thumbnail.width;
			const thumbH = thumbnail.height;
			if (thumbW) {
				let scale = 1;
				const inch = 96;
				scale = Math.max(scale, thumbW / inch / 4);
				if (thumbH) {
					scale = Math.max(scale, thumbH / inch / 3);
					// Holds the image's room until it loads. A file of another shape then keeps its own.
					img.style.aspectRatio = `auto ${thumbW} / ${thumbH}`;
				}
				thumbW /= scale;
				img.style.width = thumbW + "px";
			}
			img.classList.add("bigembedimg");
			if (this.json.video?.url) {
				img.onclick = async () => {
					const video = this.json.video;
					if (video?.url) {
						const src = youtubeEmbedSrc(video.url);
						if (!src) return;
						img.remove();
						const iframe = document.createElement("iframe");
						iframe.src = src;
						iframe.allowFullscreen = true;
						// A cross-origin frame may autoplay only when allowed to.
						iframe.allow = "autoplay; encrypted-media; picture-in-picture";
						iframe.referrerPolicy = "strict-origin-when-cross-origin";
						// The poster's shape isn't the video's: a 4:3 poster would letterbox a 16:9 video.
						// Both sides come from one source: a video missing one falls back to the poster's pair.
						const size = [video, thumbnail].find((m) => m.width && m.height);
						if (size) {
							iframe.style.width = size.width + "px";
							// Not a fixed height: a narrow screen caps the width, and the video keeps its shape.
							iframe.style.aspectRatio = `${size.width} / ${size.height}`;
						}
						div.append(iframe);
					}
				};
			} else {
				img.onclick = async () => {
					if (!img.src) return;
					const full = new ImagesDisplay([
						new File(
							{id: "", filename: "", url: img.src, size: -1, content_type: "image/"},
							null,
							this.mediaHosts,
						),
					]);
					full.show();
				};
			}
			const gate = new MediaGate(this.mediaHosts, this.loadedOrigins);
			this.loadImageUrl(img, thumbnail, "proxy_url", "url", gate);
			div.append(img);
			const held = gate.placeholder();
			if (held) div.append(held);
		}
		colordiv.append(div);
		return colordiv;
	}
}
export {Embed};
