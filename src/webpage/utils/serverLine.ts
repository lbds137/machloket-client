import {I18n} from "../i18n.js";
import {instanceAddress, instanceLabel} from "./instanceLabel.js";
import {getStringURLMap, instancefetch, isListedInstance} from "./utils.js";

/**
 * What a sign-in, sign-up or password-reset card shows about the server it is set to use: the
 * server's host in plain view, and a note when it isn't one of the listed instances.
 */
export class ServerLine {
	readonly elm = document.createElement("div");
	private readonly name = document.createElement("span");
	private readonly warning = document.createElement("p");
	private shows = 0;
	constructor() {
		this.elm.classList.add("instanceServer");
		this.warning.classList.add("instanceUnlisted");
		this.elm.hidden = true;
		this.warning.hidden = true;
		this.elm.append(this.name, this.warning);
	}
	/**
	 * Names the server `urls` (resolved from `value`, what was typed or linked); null hides the
	 * line. Of overlapping calls the latest wins.
	 */
	async show(value: string | undefined, urls: {api: string; wellknown?: string} | null) {
		const show = ++this.shows;
		if (!urls) {
			this.elm.hidden = true;
			return;
		}
		// The listed check reads the instance list.
		await instancefetch;
		if (show !== this.shows) return;
		const names = getStringURLMap();
		// The well-known is the address people know (with its path: a shared host's tenants
		// differ only there); the API host only when that's unreadable. Never raw text: the
		// server's own answer and the link are someone else's words.
		const apiHost = instanceLabel(urls.api, names);
		const host =
			(urls.wellknown ? instanceAddress(urls.wellknown, names) : undefined) ?? apiHost ?? "?";
		// The password goes to the API: name it too when the well-known sent it elsewhere.
		const wellHost = urls.wellknown ? instanceLabel(urls.wellknown, names) : undefined;
		this.name.textContent =
			apiHost && wellHost && apiHost !== wellHost
				? I18n.login.serverWithApi(host, apiHost)
				: I18n.login.server(host);
		this.warning.textContent = I18n.login.unlisted(host);
		this.warning.hidden = !!value && isListedInstance(value);
		this.elm.hidden = false;
	}
	/**
	 * Names the API host `api` only, without the unlisted warning: for a later step (a login
	 * code) that covers the card where the warning was already shown, and knows only the API.
	 */
	showApi(api: string) {
		++this.shows;
		this.name.textContent = I18n.login.server(instanceLabel(api, new Map()) ?? "?");
		this.warning.hidden = true;
		this.elm.hidden = false;
	}
}
