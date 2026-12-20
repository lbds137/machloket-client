import {I18n} from "../i18n.js";
import {Dialog, type Options} from "../settings.js";
import {apiFetch} from "../utils/apiFetch.js";
import {refusalText} from "../utils/refusalText.js";
import {applicationIconUrl, describeOAuth2Scope} from "./oauth2Code.js";

export type AuthorizedAppInfo = {
	id: string;
	name: string;
	icon: string | null;
	description: string | null;
};

export type AuthorizedAppEntry = {
	id: string;
	application: AuthorizedAppInfo;
	scopes: string[];
	expires: string | null;
};

export type AuthorizedAppsContext = {
	api: string;
	cdn: string;
	headers: HeadersInit | (() => HeadersInit);
};

function resolveHeaders(headers: AuthorizedAppsContext["headers"]): HeadersInit {
	return typeof headers === "function" ? headers() : headers;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
	return value !== null && typeof value === "object" && !Array.isArray(value);
}

function normalizeAuthorizedApp(raw: unknown): AuthorizedAppEntry | null {
	if (!isPlainObject(raw)) return null;
	if (typeof raw.id !== "string" || !raw.id.trim()) return null;
	const app = raw.application;
	if (!isPlainObject(app) || typeof app.id !== "string" || typeof app.name !== "string") {
		return null;
	}
	const scopes = Array.isArray(raw.scopes)
		? raw.scopes.filter((s): s is string => typeof s === "string" && s.length > 0)
		: [];
	const expires =
		typeof raw.expires === "string" && Number.isFinite(Date.parse(raw.expires))
			? raw.expires
			: null;
	const description =
		typeof app.description === "string" && app.description.trim() ? app.description.trim() : null;
	return {
		id: raw.id,
		application: {
			id: app.id,
			name: app.name,
			icon: typeof app.icon === "string" ? app.icon : null,
			description,
		},
		scopes,
		expires,
	};
}

/** Fetches the signed-in account's authorized OAuth2 applications via `GET /oauth2/tokens`,
 * returning a validated list or a translated error message to display inline. */
export async function fetchAuthorizedApps(
	api: string,
	headers: HeadersInit,
): Promise<AuthorizedAppEntry[] | string> {
	const res = await apiFetch(`${api}/oauth2/tokens`, {headers}).catch(() => undefined);
	if (!res?.ok) return refusalText(res);

	const body: unknown = await res.json().catch(() => null);
	if (!Array.isArray(body)) return I18n.oauth2.invalidResponse();

	const entries: AuthorizedAppEntry[] = [];
	let dropped = 0;
	for (const item of body) {
		const normalized = normalizeAuthorizedApp(item);
		if (normalized) entries.push(normalized);
		else dropped++;
	}
	if (body.length > 0 && entries.length === 0) return I18n.oauth2.invalidResponse();
	if (dropped > 0) {
		console.warn(
			`[oauth2] Dropped ${dropped} malformed authorized-app entry(ies) from /oauth2/tokens`,
		);
	}
	return entries;
}

/** Revokes an authorized OAuth2 application via `DELETE /oauth2/tokens/:id`, returning `true` on
 * success (or when already revoked with HTTP 404) or a translated error message to display inline. */
export async function revokeAuthorizedApp(
	api: string,
	headers: HeadersInit,
	tokenId: string,
): Promise<true | string> {
	const res = await apiFetch(`${api}/oauth2/tokens/${encodeURIComponent(tokenId)}`, {
		method: "DELETE",
		headers,
	}).catch(() => undefined);
	if (res?.ok || res?.status === 404) return true;
	return refusalText(res);
}

function appDisplayName(entry: AuthorizedAppEntry): string {
	const trimmed = entry.application.name.trim();
	return trimmed || I18n.oauth2.authorizedAppsUnknownApp(entry.application.id || entry.id);
}

function makeInitialsBadge(displayName: string): HTMLSpanElement {
	const badge = document.createElement("span");
	badge.className = "oauthAuthAppInitials";
	badge.setAttribute("aria-hidden", "true");
	const first = Array.from(displayName.trim())[0];
	badge.textContent = first ? (Array.from(first.toLocaleUpperCase())[0] ?? "?") : "?";
	return badge;
}

function formatExpiryDate(iso: string): string {
	const date = new Date(iso);
	try {
		return new Intl.DateTimeFormat(I18n.locale, {dateStyle: "medium"}).format(date);
	} catch {
		return date.toLocaleDateString();
	}
}

function setDeauthButtonState(btn: HTMLButtonElement, displayName: string, busy: boolean): void {
	btn.disabled = busy;
	btn.setAttribute("aria-busy", busy ? "true" : "false");
	btn.textContent = busy ? I18n.oauth2.deauthorizing() : I18n.oauth2.deauthorize();
	btn.setAttribute(
		"aria-label",
		busy ? I18n.oauth2.deauthorizing() : I18n.oauth2.deauthorizeApp(displayName),
	);
}

/** Mounts the Authorized Apps management section onto a User Settings `Options` card and fetches
 * `GET /oauth2/tokens` lazily when the section is rendered. */
export function mountAuthorizedApps(
	options: Options,
	context: AuthorizedAppsContext,
): {reload: () => Promise<void>} {
	const root = document.createElement("div");
	root.className = "oauthAuthAppsRoot";

	const subtitle = document.createElement("p");
	subtitle.className = "oauthAuthAppsSubtitle";
	subtitle.tabIndex = -1;
	subtitle.textContent = I18n.oauth2.authorizedAppsSubtitle();

	const errorEl = document.createElement("p");
	errorEl.className = "oauthError oauthAuthAppsError";
	errorEl.setAttribute("role", "alert");
	errorEl.hidden = true;

	const statusEl = document.createElement("p");
	statusEl.className = "oauthAuthAppsStatus";
	statusEl.setAttribute("role", "status");
	statusEl.textContent = I18n.oauth2.authorizedAppsLoading();

	const listEl = document.createElement("ul");
	listEl.className = "oauthAuthAppsList";
	listEl.hidden = true;

	root.append(subtitle, errorEl, statusEl, listEl);
	options.addHTMLArea(root);

	let loadGen = 0;
	let currentEntries: AuthorizedAppEntry[] = [];
	let confirmOpen = false;
	const revokingIds = new Set<string>();
	const buttonsById = new Map<string, {btn: HTMLButtonElement; name: string}>();

	function executeRevoke(entryId: string): void {
		if (revokingIds.has(entryId)) return;
		revokingIds.add(entryId);
		const liveStart = buttonsById.get(entryId);
		if (liveStart) setDeauthButtonState(liveStart.btn, liveStart.name, true);
		showError(null);
		void (async () => {
			try {
				const outcome = await revokeAuthorizedApp(
					context.api,
					resolveHeaders(context.headers),
					entryId,
				);
				if (outcome === true) {
					// Invalidate any in-flight reload so a pre-delete snapshot cannot resurrect the
					// revoked app; any concurrent addition made elsewhere will appear on the next
					// section render.
					loadGen++;
					const removedIdx = currentEntries.findIndex((item) => item.id === entryId);
					currentEntries = currentEntries.filter((item) => item.id !== entryId);
					renderEntries();
					if (removedIdx !== -1) focusAfterRemoval(removedIdx);
					return;
				}
				showError(outcome);
			} catch (e) {
				console.error(e);
				showError(I18n.oauth2.invalidResponse());
			} finally {
				revokingIds.delete(entryId);
				const live = buttonsById.get(entryId);
				if (live) setDeauthButtonState(live.btn, live.name, false);
			}
		})();
	}

	function confirmDeauthorize(entryId: string, displayName: string): void {
		if (revokingIds.has(entryId) || confirmOpen) return;
		confirmOpen = true;
		let settled = false;
		const title = I18n.oauth2.deauthorizeConfirmTitle(displayName);
		const dialog = new Dialog(title, {noSubmit: true});
		dialog.options.addText(I18n.oauth2.deauthorizeConfirmBody(displayName));
		const row = dialog.options.addOptions("", {ltr: true});
		const restoreFocus = () => {
			buttonsById.get(entryId)?.btn.focus();
		};
		const cancelInput = row.addButtonInput("", I18n.oauth2.cancel(), () => {
			if (settled) return;
			settled = true;
			confirmOpen = false;
			dialog.hide();
			restoreFocus();
		});
		const confirmInput = row.addButtonInput("", I18n.oauth2.deauthorize(), () => {
			if (settled) return;
			settled = true;
			confirmOpen = false;
			dialog.hide();
			executeRevoke(entryId);
		});
		dialog.onhide = () => {
			if (settled) return;
			settled = true;
			confirmOpen = false;
			restoreFocus();
		};
		const center = dialog.show();
		center.classList.add("oauthDeauthorizeDialog");
		center.setAttribute("role", "dialog");
		center.setAttribute("aria-modal", "true");
		center.setAttribute("aria-label", title);
		cancelInput.buttonHtml?.classList.add("oauthDeauthorizeCancelButton");
		confirmInput.buttonHtml?.classList.add("oauthDeauthorizeConfirmButton");
		cancelInput.buttonHtml?.focus();
	}

	function showError(message: string | null): void {
		if (!message) {
			errorEl.textContent = "";
			errorEl.hidden = true;
			return;
		}
		errorEl.textContent = message;
		errorEl.hidden = false;
	}

	function focusAfterRemoval(removedIndex: number): void {
		const buttons = listEl.querySelectorAll<HTMLButtonElement>(".oauthDeauthorizeButton");
		if (buttons.length > 0) {
			const target = buttons[Math.min(removedIndex, buttons.length - 1)];
			target?.focus();
			return;
		}
		// Focus a non-live element in the section so moving focus does not double-announce
		// the role="status" empty-state live region.
		subtitle.focus();
	}

	function renderEntries(): void {
		buttonsById.clear();
		if (currentEntries.length === 0) {
			listEl.replaceChildren();
			listEl.hidden = true;
			statusEl.textContent = I18n.oauth2.authorizedAppsEmpty();
			statusEl.hidden = false;
			return;
		}

		statusEl.hidden = true;
		const fragment = document.createDocumentFragment();
		for (const entry of currentEntries) {
			const displayName = appDisplayName(entry);

			const card = document.createElement("li");
			card.className = "oauthAuthAppCard";

			const header = document.createElement("div");
			header.className = "oauthAuthAppHeader";

			const iconUrl = context.cdn ? applicationIconUrl(context.cdn, entry.application) : null;
			if (iconUrl) {
				const img = document.createElement("img");
				img.className = "oauthAuthAppIcon";
				img.alt = "";
				img.loading = "lazy";
				img.decoding = "async";
				img.src = iconUrl;
				img.addEventListener("error", () => {
					img.replaceWith(makeInitialsBadge(displayName));
				});
				header.append(img);
			} else {
				header.append(makeInitialsBadge(displayName));
			}

			const meta = document.createElement("div");
			meta.className = "oauthAuthAppMeta";

			const nameEl = document.createElement("h3");
			nameEl.className = "oauthAuthAppName";
			nameEl.textContent = displayName;
			meta.append(nameEl);

			if (entry.application.description) {
				const descEl = document.createElement("p");
				descEl.className = "oauthAuthAppDesc";
				descEl.textContent = entry.application.description;
				meta.append(descEl);
			}

			const deauthBtn = document.createElement("button");
			deauthBtn.type = "button";
			deauthBtn.className = "oauthDeauthorizeButton";
			setDeauthButtonState(deauthBtn, displayName, revokingIds.has(entry.id));
			buttonsById.set(entry.id, {btn: deauthBtn, name: displayName});

			deauthBtn.addEventListener("click", () => {
				confirmDeauthorize(entry.id, displayName);
			});

			header.append(meta, deauthBtn);
			card.append(header);

			if (entry.scopes.length > 0) {
				const scopesWrap = document.createElement("div");
				scopesWrap.className = "oauthAuthAppScopes";

				const scopesLabel = document.createElement("span");
				scopesLabel.className = "oauthAuthAppScopesLabel";
				scopesLabel.textContent = I18n.oauth2.authorizedAppsAccessLabel();

				const scopeList = document.createElement("ul");
				scopeList.className = "oauthAuthAppScopeList";
				for (const scope of entry.scopes) {
					const chip = document.createElement("li");
					chip.className = "oauthAuthAppScopeChip";
					const info = describeOAuth2Scope(scope);
					chip.textContent = info.title;
					chip.title = info.description;
					scopeList.append(chip);
				}
				scopesWrap.append(scopesLabel, scopeList);
				card.append(scopesWrap);
			}

			if (entry.expires) {
				const expiresEl = document.createElement("p");
				expiresEl.className = "oauthAuthAppExpires";
				const formatted = formatExpiryDate(entry.expires);
				const expired = Date.parse(entry.expires) <= Date.now();
				expiresEl.textContent = expired
					? I18n.oauth2.authorizedAppsExpired(formatted)
					: I18n.oauth2.authorizedAppsExpires(formatted);
				card.append(expiresEl);
			}

			fragment.append(card);
		}
		listEl.replaceChildren(fragment);
		listEl.hidden = false;
	}

	async function reload(): Promise<void> {
		const myGen = ++loadGen;
		showError(null);
		if (currentEntries.length === 0) {
			listEl.hidden = true;
			statusEl.textContent = I18n.oauth2.authorizedAppsLoading();
			statusEl.hidden = false;
		}
		const result = await fetchAuthorizedApps(context.api, resolveHeaders(context.headers));
		if (myGen !== loadGen) return;
		if (typeof result === "string") {
			if (currentEntries.length === 0) {
				statusEl.hidden = true;
				listEl.hidden = true;
			}
			showError(result);
			return;
		}
		currentEntries = result;
		renderEntries();
	}

	options.addRenderListener(() => {
		void reload();
	});

	return {reload};
}
