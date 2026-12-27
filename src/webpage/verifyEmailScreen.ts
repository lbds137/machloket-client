import {I18n} from "./i18n.js";
import {Dialog, type MfaRetry} from "./settings.js";
import {apiFetch} from "./utils/apiFetch.js";
import {setCovered} from "./utils/covers.js";
import {pageNav} from "./utils/netUtils.js";
import {getBulkInfo} from "./utils/utils.js";

export const REQUIRE_VERIFIED_EMAIL = "REQUIRE_VERIFIED_EMAIL";
// Keep #loading (z-index 110, above #verifyEmailScreen at 105) interactive so its splash
// account switcher stays clickable while visible (dismissed #loading.doneloading uses
// visibility: hidden). #recoveryBanner is intentionally made inert while this gate is up.
const VERIFY_EMAIL_COVERED =
	"body > :not(#verifyEmailScreen):not(#loading):not(.aboveOverlay):not(script):not(style)";

export interface VerifyEmailDeps {
	api: () => string;
	headers: () => HeadersInit;
	noJsonHeaders: () => HeadersInit;
	email: () => string | undefined;
	mfaRetry: () => MfaRetry;
	adoptRotatedToken: (token: unknown) => void;
	logout: () => Promise<boolean>;
}

/** Full-screen email confirmation gate shown while READY carries
 * `required_action = "REQUIRE_VERIFIED_EMAIL"` or a post-auth request is refused for an
 * unconfirmed email address. Dismisses without a reload once `USER_UPDATE` confirms the
 * account (`verified: true`) or a later `READY` omits the flag. */
export class VerifyEmailScreen {
	private readonly deps: VerifyEmailDeps;
	private shown = false;
	private covering = false;
	private resendInFlight = false;
	private loggingOut = false;
	private currentEmail = "";
	private changeDialog?: Dialog;
	/** Incremented on stop() so late resend/logout/dialog responses across an account switch
	 * cannot touch the next account's view. */
	private stops = 0;

	constructor(deps: VerifyEmailDeps) {
		this.deps = deps;
	}

	applyReady(requiredAction?: string | null, email?: string | null): void {
		if (requiredAction === REQUIRE_VERIFIED_EMAIL) {
			this.show(email);
		} else {
			this.hide();
		}
	}

	applyUserUpdate(update: {verified?: boolean; email?: string | null}): void {
		if (update.verified === true) {
			this.hide();
			return;
		}
		if (this.shown && typeof update.email === "string" && update.email.trim()) {
			this.currentEmail = update.email.trim();
			this.renderAddress();
		}
	}

	show(email?: string | null): void {
		const candidate =
			typeof email === "string" && email.trim() ? email.trim() : this.deps.email()?.trim();
		if (candidate) this.currentEmail = candidate;

		const screen = document.getElementById("verifyEmailScreen");
		if (!screen) {
			this.shown = false;
			return;
		}

		const freshShow = !this.shown || screen.hidden;
		if (freshShow) {
			this.resendInFlight = false;
			this.setStatus("");
		}
		this.shown = true;

		const titleEl = document.getElementById("verifyEmailTitle");
		if (titleEl) titleEl.textContent = I18n.verifyEmail.title();
		const textEl = document.getElementById("verifyEmailText");
		if (textEl) textEl.textContent = I18n.verifyEmail.notice();
		this.renderAddress();

		const resendBtn = document.getElementById("verifyEmailResend") as HTMLButtonElement | null;
		if (resendBtn) {
			resendBtn.textContent = this.resendInFlight
				? I18n.verifyEmail.sending()
				: I18n.verifyEmail.resend();
			resendBtn.disabled = this.resendInFlight;
			resendBtn.onclick = () => {
				void this.resend();
			};
		}

		const changeBtn = document.getElementById("verifyEmailChange") as HTMLButtonElement | null;
		if (changeBtn) {
			changeBtn.textContent = I18n.localuser.changeEmail();
			changeBtn.onclick = () => {
				this.openChangeEmail();
			};
		}

		const logoutBtn = document.getElementById("verifyEmailLogout") as HTMLButtonElement | null;
		if (logoutBtn) {
			logoutBtn.textContent = I18n.logout.logout();
			logoutBtn.onclick = () => {
				void this.logOut();
			};
		}

		screen.hidden = false;
		this.covering = true;
		setCovered("verifyEmail", VERIFY_EMAIL_COVERED, true);
		if (freshShow) titleEl?.focus();
	}

	hide(): void {
		this.shown = false;
		this.resendInFlight = false;
		this.loggingOut = false;
		if (this.changeDialog) {
			const dlg = this.changeDialog;
			this.changeDialog = undefined;
			void dlg.hide();
		}

		const screen = document.getElementById("verifyEmailScreen");
		if (screen) screen.hidden = true;
		this.setStatus("");

		const resendBtn = document.getElementById("verifyEmailResend") as HTMLButtonElement | null;
		if (resendBtn) {
			resendBtn.disabled = false;
			resendBtn.textContent = I18n.verifyEmail.resend();
		}
		const logoutBtn = document.getElementById("verifyEmailLogout") as HTMLButtonElement | null;
		if (logoutBtn) logoutBtn.removeAttribute("aria-busy");

		if (this.covering) {
			this.covering = false;
			setCovered("verifyEmail", VERIFY_EMAIL_COVERED, false);
		}
	}

	stop(): void {
		this.stops++;
		this.hide();
	}

	private renderAddress(): void {
		const addrEl = document.getElementById("verifyEmailAddress");
		if (!addrEl) return;
		if (this.currentEmail) {
			addrEl.textContent = this.currentEmail;
			addrEl.hidden = false;
		} else {
			addrEl.textContent = "";
			addrEl.hidden = true;
		}
	}

	private setStatus(message: string): void {
		const statusEl = document.getElementById("verifyEmailStatus");
		if (!statusEl) return;
		statusEl.textContent = message;
		statusEl.hidden = message.length === 0;
	}

	private async resend(): Promise<void> {
		if (this.resendInFlight || !this.shown) return;
		this.resendInFlight = true;
		const resendBtn = document.getElementById("verifyEmailResend") as HTMLButtonElement | null;
		if (resendBtn) {
			resendBtn.disabled = true;
			resendBtn.textContent = I18n.verifyEmail.sending();
		}
		this.setStatus("");

		const stops = this.stops;
		let res: Response | undefined;
		try {
			res = await apiFetch(this.deps.api() + "/auth/verify/resend", {
				method: "POST",
				headers: this.deps.noJsonHeaders(),
			});
		} catch {
			res = undefined;
		}
		if (stops !== this.stops) return;

		if (res?.status === 400) {
			// A 400 resend can mean the account is already verified (e.g. verified in another tab
			// or triggered by a non-email 40002). Re-check /users/@me so verified accounts can exit.
			let verified = false;
			try {
				const meRes = await apiFetch(this.deps.api() + "/users/@me", {
					headers: this.deps.noJsonHeaders(),
				});
				if (stops !== this.stops) return;
				if (meRes.ok) {
					const me = (await meRes.json()) as {verified?: unknown} | null;
					if (stops !== this.stops) return;
					verified = me?.verified === true;
				}
			} catch {
				if (stops !== this.stops) return;
			}
			if (verified) {
				// User carries no `verified` field in the client (VerifyEmailScreen is the sole
				// consumer of email-verification state), so hiding the gate is sufficient.
				if (this.shown) this.hide();
				return;
			}
		}

		this.resendInFlight = false;
		if (!this.shown) return;

		const currentBtn = document.getElementById("verifyEmailResend") as HTMLButtonElement | null;
		if (currentBtn) {
			currentBtn.disabled = false;
			currentBtn.textContent = I18n.verifyEmail.resend();
		}

		if (res?.ok) {
			this.setStatus(I18n.verifyEmail.sent());
		} else if (res?.status === 400) {
			this.setStatus(I18n.verifyEmail.alreadyOrMissing());
		} else if (res?.status === 503) {
			this.setStatus(I18n.verifyEmail.mailUnavailable());
		} else if (res?.status === 429) {
			this.setStatus(I18n.verifyEmail.rateLimited());
		} else {
			this.setStatus(I18n.verifyEmail.failed());
		}
	}

	private openChangeEmail(): void {
		if (!this.shown || this.changeDialog) return;
		const stops = this.stops;
		const dialog = new Dialog("", {goAbove: true});
		this.changeDialog = dialog;
		dialog.onhide = () => {
			if (this.changeDialog === dialog) this.changeDialog = undefined;
		};
		const opt = dialog.options;
		opt.addTitle(I18n.localuser.changeEmail());
		const api = this.deps.api();
		const form = opt.addForm(
			"",
			(res, sent) => {
				if (stops !== this.stops) return;
				const body = res as {newToken?: unknown; token?: unknown; email?: unknown} | null;
				this.deps.adoptRotatedToken(
					typeof body?.newToken === "string" && body.newToken ? body.newToken : body?.token,
				);
				const sentEmail = (sent as {email?: unknown} | undefined)?.email;
				const updated =
					typeof body?.email === "string" && body.email.trim()
						? body.email.trim()
						: typeof sentEmail === "string" && sentEmail.trim()
							? sentEmail.trim()
							: "";
				if (updated) {
					this.currentEmail = updated;
					this.renderAddress();
				}
				if (this.changeDialog === dialog) {
					this.changeDialog = undefined;
				}
				void dialog.hide();
				if (this.shown) {
					this.setStatus(I18n.verifyEmail.emailUpdated());
				}
			},
			{
				fetchURL: api + "/users/@me/",
				method: "PATCH",
				api,
				headers: this.deps.headers(),
				mfaRetry: this.deps.mfaRetry(),
				vsmaller: true,
			},
		);
		form.addTextInput(I18n.localuser["password:"](), "password", {password: true});
		form.addTextInput(I18n.localuser["newEmail:"](), "email");
		dialog.show(true);
	}

	private async logOut(): Promise<void> {
		if (this.loggingOut || !this.shown) return;
		this.loggingOut = true;
		const logoutBtn = document.getElementById("verifyEmailLogout") as HTMLButtonElement | null;
		if (logoutBtn) logoutBtn.setAttribute("aria-busy", "true");
		const stops = this.stops;
		try {
			const ok = await this.deps.logout();
			if (!ok || stops !== this.stops) return;
			const info = getBulkInfo();
			pageNav.go(Object.keys(info.users).length > 0 ? "/channels/@me" : "/login");
		} catch {
			if (stops === this.stops && this.shown) {
				this.setStatus(I18n.verifyEmail.logoutFailed());
			}
		} finally {
			this.loggingOut = false;
			const currentBtn = document.getElementById("verifyEmailLogout") as HTMLButtonElement | null;
			if (currentBtn) currentBtn.removeAttribute("aria-busy");
		}
	}
}
