import {Message} from "./message.js";
import {filejson} from "./jsontypes.js";
import {ImagesDisplay} from "./disimg.js";
import {makePlayBox, MediaPlayer} from "./media.js";
import {I18n} from "./i18n.js";
import {createImg} from "./utils/utils.js";
import {createGifPauseButton} from "./utils/gifPlayback.js";
import {attachmentUrl, CDN_LINK_MARGIN_MS} from "./utils/netUtils.js";
import {getSensitiveContentSync} from "./utils/sensitiveContent.js";
import {
	gateMedia,
	isDirectMedia,
	loadPrompt,
	withKlipy,
	type MediaHosts,
} from "./utils/mediaGate.js";
import {hasKlipyProvider} from "./utils/klipy.js";
/** The picture in each drawn box that has no cover, or one that was lifted. Kept by box and not by
 * file: the pins and a report's preview draw the chat's own files again, with covers of their own. */
const uncovered = new WeakMap<Element, File>();
/** Blob URLs created by `File.initFromBlob` for draft attachment cards, revoked when a draft
 * card is removed or cleared (never on spoiler toggle, which reuses the same URL). */
const draftBlobUrls = new WeakMap<HTMLElement, string>();
class File {
	readonly owner: Message | null;
	id: string;
	filename: string;
	/** What its sender says it shows. */
	description: string | undefined;
	content_type: string;
	width: number | undefined;
	height: number | undefined;
	proxy_url: string | undefined;
	url: string;
	size: number;
	files?: File[];
	/** Whether its sender marked it as a spoiler. An upload's name carries that; upHTML and bot components also set it. */
	spoiler: boolean;
	/** The account's own hosts, for a file with no message (a component in a channel's panel). */
	private readonly hosts: MediaHosts | undefined;
	/** Set once a tap loaded this file's media from another host: a re-render shows it. */
	private mediaLoaded = false;
	/** The account's own hosts (and whether its server offers KLIPY) for the media gate. */
	private get mediaHosts(): MediaHosts | undefined {
		const info = this.owner?.info ?? this.hosts;
		const klipy = this.owner?.localuser
			? hasKlipyProvider(this.owner.localuser.gifProviders)
			: Boolean(this.hosts?.klipy);
		return withKlipy(info, klipy);
	}
	/** Whether drawing this file would fetch from a host other than the account's own unasked. */
	heldForTap() {
		const playable = ["image/", "video/", "audio/"].some((t) => this.content_type.startsWith(t));
		return (
			playable && !this.mediaLoaded && !isDirectMedia(this.proxy_url || this.url, this.mediaHosts)
		);
	}
	/** The user asked for this file's media (a Load tap, or tapping it open in the viewer). */
	allowLoad() {
		this.mediaLoaded = true;
	}
	/** The Load row for this file, for a view that redraws itself once `onLoad` runs. */
	loadPrompt(onLoad: () => void) {
		return loadPrompt(this.proxy_url || this.url, () => {
			this.allowLoad();
			onLoad();
		});
	}
	constructor(fileJSON: filejson, owner: Message | null, hosts?: MediaHosts) {
		this.owner = owner;
		this.hosts = hosts;
		this.id = fileJSON.id;
		this.filename = typeof fileJSON.filename === "string" ? fileJSON.filename : "";
		this.spoiler = this.filename.startsWith("SPOILER_");
		const {description} = fileJSON;
		this.description =
			typeof description === "string" && description.trim() ? description : undefined;
		this.content_type = typeof fileJSON.content_type === "string" ? fileJSON.content_type : "";
		if (!this.content_type || this.content_type === "application/octet-stream") {
			this.content_type = this.guessContentType(this.filename);
		}
		this.width = fileJSON.width;
		this.height = fileJSON.height;
		this.url = fileJSON.url;
		this.proxy_url = fileJSON.proxy_url;
		this.size = fileJSON.size;
	}
	private guessContentType(filename: string): string {
		const ext = filename.split(".").pop()?.toLowerCase();
		if (!ext) return "";
		if (["png", "jpg", "jpeg", "gif", "webp", "apng", "svg", "bmp", "ico"].includes(ext))
			return "image/";
		if (["mp4", "webm", "mov", "avi", "mkv", "wmv"].includes(ext)) return "video/";
		if (["mp3", "wav", "ogg", "flac", "aac", "wma"].includes(ext)) return "audio/";
		return "";
	}
	/** The pictures the viewer steps through when this one is opened from `box`: not the videos and
	 * files beside them, and no spoiler that is blocked or still covered in the same row. */
	private viewerImages(box: Element): File[] {
		if (!this.owner) return [this];
		const row = box.closest(".attachments, .mediaDisp");
		const boxes = [...(row?.querySelectorAll(".messageimgdiv") ?? [])];
		const inView = new Set(boxes.map((other) => uncovered.get(other)));
		const blocked = getSensitiveContentSync().spoilers === "block";
		return (this.files || this.owner.attachments).filter(
			(file) =>
				file === this ||
				(file.content_type.startsWith("image/") &&
					(!file.spoiler || (!blocked && inView.has(file)))),
		);
	}
	getHTML(temp: boolean = false, fullScreen = false): HTMLElement {
		function makeSpoilerHTML(onReveal?: () => void): HTMLElement {
			const spoil = document.createElement("div");
			spoil.classList.add("fSpoil");
			spoil.tabIndex = 0;
			spoil.setAttribute("role", "button");
			const stext = document.createElement("span");
			stext.textContent = I18n.spoiler();
			spoil.append(stext);
			const reveal = () => {
				spoil.remove();
				onReveal?.();
			};
			spoil.onclick = reveal;
			spoil.onkeydown = (e) => {
				if (e.key === "Enter" || e.key === " ") {
					e.preventDefault();
					e.stopPropagation();
					reveal();
				}
			};
			return spoil;
		}
		const rawAction = this.spoiler ? getSensitiveContentSync().spoilers : "show";
		const spoilerAction = temp && rawAction === "block" ? "blur" : rawAction;
		if (spoilerAction === "block") {
			const div = document.createElement("div");
			const blocked = document.createElement("div");
			blocked.classList.add("fSpoilBlocked");
			blocked.textContent = I18n.spoilerBlocked();
			div.append(blocked);
			return div;
		}

		const src = this.proxy_url || this.url;
		// A picture, video or sound on another host (a bot's component media, say) waits for a
		// Load tap. The upload preview's blob: is own; the viewer asks through heldForTap itself.
		if (this.heldForTap()) {
			return gateMedia(src, this.mediaHosts, () => {
				this.allowLoad();
				return this.getHTML(temp, fullScreen);
			});
		}
		const url = this.refreshURL();

		let dispWidth = this.width;
		let dispHeight = this.height;
		if (dispWidth && dispHeight) {
			let scale = 1;
			const max = 96 * 3;
			scale = Math.max(scale, dispWidth / max);
			scale = Math.max(scale, dispHeight / max);
			dispWidth /= scale;
			dispHeight /= scale;
		}
		if (dispHeight === null || dispHeight === undefined) {
			dispHeight = 96 * 3;
		}

		if (this.content_type.startsWith("image/")) {
			const div = document.createElement("div");
			const img = createImg(src, undefined, div, "gif", !fullScreen);
			let spoilerRevealed = spoilerAction !== "blur" || fullScreen;
			// Not under a cover: a picture that fails to load paints its alt text.
			const describe = () => {
				if (this.description) img.alt = this.description;
			};
			if (spoilerRevealed) describe();
			else img.inert = true;
			let pauseButton: HTMLButtonElement | undefined;
			img.style.height = "auto";
			if (!fullScreen) {
				img.classList.add("messageimg");
				div.classList.add("messageimgdiv");
				if (spoilerRevealed) uncovered.set(div, this);
				const openLightbox = () => {
					if (!spoilerRevealed) return;
					const images = this.viewerImages(div);
					new ImagesDisplay(images, images.indexOf(this)).show();
				};
				img.onclick = openLightbox;
				img.onkeydown = (e) => {
					if (e.key === "Enter" || e.key === " ") {
						e.preventDefault();
						e.stopPropagation();
						openLightbox();
					}
				};
			} else {
				img.onclick = (e) => {
					e.preventDefault();
					e.stopImmediatePropagation();
				};
			}

			if (url)
				url.then((src) => {
					img.setSrcs(src);
				});
			div.append(img);
			if (dispWidth && !fullScreen) {
				div.style.width = dispWidth + "px";
			} else if (!fullScreen) {
				div.style.maxWidth = 96 * 3 + "px";
				div.style.maxHeight = 96 * 3 + "px";
			}
			img.isAnimated().then(async (animated) => {
				if (!animated || fullScreen) return;
				const mode = await img.getAnimateMode();
				// Alt text names the button where there is any; a label would hide it.
				if (
					img.getAttribute("role") === "button" &&
					!this.description &&
					!img.hasAttribute("aria-label")
				) {
					img.setAttribute(
						"aria-label",
						this.filename.replace(/^SPOILER_/, "") || I18n.media.gif(),
					);
				}
				if (mode === "always" && img.parentNode === div) {
					const pauseControl = createGifPauseButton((paused) =>
						img.setPaused(paused, (actual) => pauseControl.setPaused(actual)),
					);
					pauseButton = pauseControl.button;
					if (!spoilerRevealed) pauseButton.hidden = true;
					img.after(pauseButton);
				}
				if (!this.owner) return;
				const url = new URL(this.url).origin + new URL(this.url).pathname;
				const span = document.createElement("span");
				// Same star as an embedded gif's: filled only when it's already a favorite.
				span.classList.add("svg-gifstar");
				if (this.owner.localuser.favorites.hasGif(url)) span.classList.add("favorited");
				div.append(span);

				span.onclick = () => {
					if (!this.owner || !this.width || !this.height) return;
					const fav = this.owner.localuser.favorites;

					if (fav.hasGif(url)) {
						span.classList.remove("favorited");
						fav.unfavoriteGif(url);
					} else {
						span.classList.add("favorited");
						fav.favoriteGif(url, {
							src: url,
							width: this.width,
							height: this.height,
						});
					}
				};
			});
			if (!fullScreen) {
				if (spoilerAction === "blur") {
					div.append(
						makeSpoilerHTML(() => {
							spoilerRevealed = true;
							uncovered.set(div, this);
							img.inert = false;
							describe();
							if (pauseButton) pauseButton.hidden = false;
						}),
					);
				}
			}
			return div;
		} else if (this.content_type.startsWith("video/")) {
			const video = document.createElement("video");
			const source = document.createElement("source");
			source.src = src;
			if (url)
				url.then((src) => {
					source.src = src;
				});
			video.append(source);
			//source.type = this.content_type;
			video.controls = !temp;

			if (fullScreen) {
				if (this.width) video.width = this.width;
				if (this.height) video.height = this.height;
			} else if (this.width && this.height) {
				// Scaled into the same box as an image: the source's own size can be a screen tall.
				video.width = dispWidth as number;
				video.height = dispHeight;
			} else if (this.width) {
				video.width = Math.min(this.width, 96 * 3);
			} else if (this.height) {
				video.height = Math.min(this.height, 96 * 3);
			}

			const describe = () => {
				if (this.description) video.setAttribute("aria-label", this.description);
			};
			if (spoilerAction === "blur") {
				// Else the keyboard reaches the player's controls under the cover.
				video.inert = true;
				const div = document.createElement("div");
				div.style.setProperty("position", "relative");
				div.append(
					video,
					makeSpoilerHTML(() => {
						video.inert = false;
						describe();
					}),
				);
				return div;
			}
			describe();
			return video;
		} else if (this.content_type.startsWith("audio/")) {
			const a = this.getAudioHTML(url);
			if (spoilerAction === "blur") {
				a.append(makeSpoilerHTML());
			}
			return a;
		} else {
			const uk = this.createunknown(url);
			if (spoilerAction === "blur") {
				uk.append(makeSpoilerHTML());
			}
			return uk;
		}
	}
	refreshURL(url = this.proxy_url || this.url): Promise<string> | void {
		if (!this.owner) return;
		// A sender's address that doesn't parse on its own (a bot's relative media url) isn't a
		// CDN link to refresh; throwing here would break the message's render on every redraw.
		if (!URL.canParse(url)) return;
		const urlObj = new URL(url);
		if (urlObj.host === new URL(this.owner.info.cdn).host) {
			if (
				Number.parseInt(urlObj.searchParams.get("ex") || "", 16) >
				Date.now() + CDN_LINK_MARGIN_MS
			) {
				return;
			}
			const newUrl = this.owner.localuser.refreshURL(url);
			newUrl.then((_) => (this.proxy_url = _));
			return newUrl;
		}
	}
	private getAudioHTML(url: Promise<string> | void) {
		const src = this.proxy_url || this.url;
		return makePlayBox(src, player, 0, url);
	}
	static revokeUpHTML(elm: HTMLElement | undefined): void {
		if (!elm) return;
		const url = draftBlobUrls.get(elm);
		if (!url) return;
		draftBlobUrls.delete(elm);
		URL.revokeObjectURL(url);
	}
	upHTML(files: Blob[], map: WeakMap<Blob, HTMLElement>, file: globalThis.File): HTMLElement {
		const div = document.createElement("div");
		if (this.url?.startsWith("blob:")) draftBlobUrls.set(div, this.url);
		this.spoiler = file.name.startsWith("SPOILER_");
		let contained = this.getHTML(true);
		div.classList.add("containedFile");
		div.append(contained);
		const controls = document.createElement("div");
		controls.classList.add("controls");

		const garbage = document.createElement("button");
		const icon = document.createElement("span");
		icon.classList.add("svgicon", "svg-delete");
		garbage.append(icon);
		garbage.onclick = (_) => {
			div.remove();
			File.revokeUpHTML(div);
			files.splice(files.indexOf(file), 1);
		};

		const spoiler = document.createElement("button");
		const sicon = document.createElement("span");
		sicon.classList.add(
			"svgicon",
			file.name.startsWith("SPOILER_") ? "svg-unspoiler" : "svg-spoiler",
		);
		spoiler.append(sicon);
		spoiler.onclick = (_) => {
			if (file.name.startsWith("SPOILER_")) {
				const name = file.name.split("SPOILER_");
				name.shift();
				file = files[files.indexOf(file)] = new globalThis.File([file], name.join("SPOILER_"), {
					type: file.type,
				});
				sicon.classList.add("svg-spoiler");
				sicon.classList.remove("svg-unspoiler");
			} else {
				file = files[files.indexOf(file)] = new globalThis.File([file], "SPOILER_" + file.name, {
					type: file.type,
				});
				sicon.classList.add("svg-unspoiler");
				sicon.classList.remove("svg-spoiler");
			}
			map.set(file, div);
			contained.remove();
			this.filename = file.name;
			this.spoiler = file.name.startsWith("SPOILER_");
			contained = this.getHTML(true);
			div.append(contained);
		};

		div.append(controls);
		controls.append(spoiler, garbage);
		return div;
	}
	static initFromBlob(file: globalThis.File) {
		return new File(
			{
				filename: file.name,
				size: file.size,
				id: "null",
				content_type: file.type,
				width: undefined,
				height: undefined,
				url: URL.createObjectURL(file),
				proxy_url: undefined,
			},
			null,
		);
	}
	createunknown(url: Promise<string> | void): HTMLElement {
		const src = this.proxy_url || this.url;
		const div = document.createElement("table");
		div.classList.add("unknownfile");
		const nametr = document.createElement("tr");
		div.append(nametr);
		const fileicon = document.createElement("td");
		nametr.append(fileicon);
		// An SVG, not "🗎" (U+1F5CE): phones' emoji fonts lack it and showed "?".
		const glyph = document.createElement("span");
		glyph.classList.add("svgicon", "svg-file");
		fileicon.append(glyph);
		fileicon.classList.add("fileicon");
		fileicon.rowSpan = 2;
		const nametd = document.createElement("td");
		if (src) {
			const a = document.createElement("a");
			const setLink = (href: string) => {
				a.href = href;
				a.target = "_blank";
				a.rel = "noopener noreferrer";
			};
			const safeSrc = attachmentUrl(src);
			if (safeSrc) setLink(safeSrc);
			if (url)
				url.then((_) => {
					const refreshed = attachmentUrl(_);
					if (refreshed) setLink(refreshed);
				});
			a.textContent = this.filename;
			nametd.append(a);
		} else {
			nametd.textContent = this.filename;
		}

		nametd.classList.add("filename");
		nametr.append(nametd);
		const sizetr = document.createElement("tr");
		const size = document.createElement("td");
		sizetr.append(size);
		size.textContent = I18n.file.size(File.filesizehuman(this.size));
		size.classList.add("filesize");
		div.appendChild(sizetr);
		return div;
	}
	static filesizehuman(fsize: number) {
		// A missing or broken size shows as 0 rather than throwing out of the message's render.
		if (!(fsize >= 0)) fsize = 0;
		const i = fsize < 1 ? 0 : Math.min(4, Math.floor(Math.log(fsize) / Math.log(1024)));
		const unit = ["byte", "kilobyte", "megabyte", "gigabyte", "terabyte"][i];
		const unitDisplay = i === 0 ? "long" : "short";
		return new Intl.NumberFormat(I18n.locale, {
			style: "unit",
			unit,
			unitDisplay,
			maximumFractionDigits: 2,
		}).format(fsize / Math.pow(1024, i));
	}
}

const player = new MediaPlayer();
export {File};
