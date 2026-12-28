import {actAsButton} from "./viewKeys.js";
import type {Specialuser} from "./utils.js";

export interface AccountRowOptions {
	/** `"row"` makes the whole row a keyboard button (standalone pickers without nested buttons);
	 * `"info"` makes the inner `.userinfo` the button so sibling controls (e.g. Log out) don't nest. */
	button: "row" | "info";
	/** Optional avatar builder (defaults to a plain `<img>`). */
	makeImg?: (src: string) => HTMLImageElement;
}

export function stripScheme(url: string): string {
	return url.replace(/^https?:\/\//i, "");
}

/** Shared account-picker row DOM (`templatePage.ts`, `oauth2/auth.ts`, `utils/switcher.ts`). */
export function buildAccountRow(
	user: Pick<Specialuser, "pfpsrc" | "username" | "email" | "serverurls">,
	{button, makeImg}: AccountRowOptions,
): {row: HTMLDivElement; info: HTMLDivElement} {
	const row = document.createElement("div");
	row.classList.add("flexltr", "switchtable");
	if (button === "row") {
		actAsButton(row);
	} else {
		// Tells one log-out button from the next.
		row.setAttribute("role", "group");
		row.setAttribute("aria-label", user.username ?? user.email);
	}

	const pfp = makeImg ? makeImg(user.pfpsrc) : document.createElement("img");
	if (!makeImg) pfp.src = user.pfpsrc;
	pfp.alt = "";
	pfp.classList.add("pfp");
	row.append(pfp);

	const info = document.createElement("div");
	if (button === "info") actAsButton(info);
	info.classList.add("userinfo");
	info.textContent = user.username;
	info.append(document.createElement("br"));

	const span = document.createElement("span");
	span.textContent = stripScheme(user.serverurls.wellknown);
	span.classList.add("serverURL");
	info.append(span);

	row.append(info);
	return {row, info};
}
