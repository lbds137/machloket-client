import {
	InstanceInfo,
	adduserFromAuth,
	addCookieOptIn,
	recordOrphanedCookie,
	runPendingLogouts,
	Specialuser,
} from "./utils/utils.js";
import {I18n} from "./i18n.js";
import {Dialog, Form, FormError} from "./settings.js";
import {makeRegister} from "./register.js";
import {pageNav, postLoginRedirect, trimTrailingSlashes} from "./utils/netUtils";
import {formErrors} from "./utils/refusalText.js";
import {trySetItem} from "./utils/storage/trySetItem.js";
import {apiFetch} from "./utils/apiFetch.js";
import {APP_NAME} from "./brand.js";

/** Brand lockup for the login and register dialogs; uses a span so Dialog keeps the form title as its name. */
export function createAuthBrand(): HTMLDivElement {
	const wrap = document.createElement("div");
	wrap.classList.add("authBrand");
	const img = document.createElement("img");
	img.classList.add("brandMark");
	img.src = "/brand/mark.svg";
	img.alt = "";
	img.width = 36;
	img.height = 36;
	const name = document.createElement("span");
	name.classList.add("authBrandName");
	name.textContent = APP_NAME;
	wrap.append(img, name);
	return wrap;
}
function generateRecArea(recover = document.getElementById("recover")) {
	if (!recover) return;
	recover.innerHTML = "";
	const can = localStorage.getItem("canRecover");
	if (can) {
		const a = document.createElement("a");
		a.textContent = I18n.login.recover();
		a.href = "/reset" + window.location.search;
		recover.append(a);
	}
}
const recMap = new Map<string, Promise<boolean>>();
async function recover(e: InstanceInfo, recover = document.getElementById("recover")) {
	const prom = new Promise<boolean>(async (res) => {
		if (!recover) {
			res(false);
			return;
		}
		recover.innerHTML = "";
		try {
			if (!(await recMap.get(e.api))) {
				if (recMap.has(e.api)) {
					throw Error("can't recover");
				}
				recMap.set(e.api, prom);
				const json = (await (
					await apiFetch(trimTrailingSlashes(e.api) + "/policies/instance/config")
				).json()) as {
					can_recover_account: boolean;
				};
				if (!json || !json.can_recover_account) throw Error("can't recover account");
			}
			res(true);
			trySetItem("canRecover", "true");
			generateRecArea(recover);
		} catch {
			res(false);
			localStorage.removeItem("canRecover");
			generateRecArea(recover);
		} finally {
			res(false);
		}
	});
}

export async function makeLogin(
	trasparentBg = false,
	instance = "",
	handle?: (user: Specialuser) => void,
) {
	const dialog = new Dialog("", {goAbove: true});
	const opt = dialog.options;
	let form: Form;
	let rec: HTMLDivElement;
	let pendingInstance: InstanceInfo | undefined;
	// The instance the form currently posts to, and per submit (keyed by the body Form hands to
	// both the preprocessor and onSubmit) the one that request went to. The session is saved
	// against its own request's instance: the picker stays editable, and Form allows a second
	// submit while the first is still out.
	let loginInstance: InstanceInfo | undefined;
	const submittedInstances = new WeakMap<object, InstanceInfo>();
	const applyInstance = (info: InstanceInfo) => {
		loginInstance = info;
		if (!form || !rec) {
			pendingInstance = info;
			return;
		}
		form.fetchURL = trimTrailingSlashes(info.api) + "/auth/login";
		form.api = trimTrailingSlashes(info.api);
		recover(info, rec);
	};
	opt.addHTMLArea(createAuthBrand());
	opt.addTitle(I18n.login.login());
	const picker = opt.addInstancePicker(applyInstance, {
		instance,
	});
	opt.deleteElm(picker as never);
	// A caller passing `handle` (boot in index.ts) awaits login to finish; dismissing via
	// Escape or backdrop click would leave it hung on #loading.
	const background = dialog.show(trasparentBg && !handle).parentElement!;
	if (trasparentBg) background.classList.remove("solidBackground");

	let completed = false;
	form = opt.addForm(
		"",
		(res, sent) => {
			const submittedInstance = submittedInstances.get(sent);
			if (!submittedInstance) throw new Error("Login succeeded before any instance was applied");
			const sentLogin = (sent as {login?: unknown}).login;
			const submittedEmail = typeof sentLogin === "string" ? sentLogin : email.value;
			if (completed) {
				// Another submit of this form already completed login: drop late token answers,
				// and record a pending logout for a late cookie session so the live account stays
				// intact and the unused browser cookie is ended at the next start.
				const auth = res as {token?: unknown; auth_mode?: unknown};
				if (typeof auth.token !== "string" && auth.auth_mode === "cookie") {
					recordOrphanedCookie(submittedInstance.api);
				}
				return;
			}
			// A header account (`token`) or a cookie account (`auth_mode: "cookie"`).
			const u = adduserFromAuth(res, submittedInstance, submittedEmail);
			if (u) {
				completed = true;
				form.close();
				u.username = submittedEmail;
				if (handle) {
					handle(u);
					dialog.hide();
					return;
				}
				pageNav.go(postLoginRedirect(new URLSearchParams(window.location.search).get("goback")));
			} else {
				// A success without a session: nothing to log in with.
				throw new FormError(password, I18n.requestFailed("no token"));
			}
		},
		{
			submitText: I18n.login.login(),
			method: "POST",
			headers: {
				"Content-type": "application/json; charset=UTF-8",
			},
			vsmaller: true,
		},
	);
	// Field errors on login/password are placed by Form itself; any other refusal lands here.
	form.onErrorBody = (res: {message?: unknown; errors?: unknown}) => {
		const message = formErrors(res.errors)[0] ?? res.message;
		if (typeof message === "string") throw new FormError(password, message);
	};
	form.addPreprocessor((sent) => {
		// The submit must not reach an unvalidated origin: that is how a typo'd instance hung
		// the app at the loading screen (the button is gated, but Enter submitted anyway).
		if (picker.validationState !== "ok") {
			throw new FormError(
				email,
				picker.validationState === "invalid" ? I18n.login.invalid() : I18n.login.checking(),
			);
		}
		if (loginInstance) submittedInstances.set(sent, loginInstance);
	});
	addCookieOptIn(form, (sent) => submittedInstances.get(sent));
	const button = form.button.deref();
	picker.giveButton(button);
	button?.classList.add("createAccount");
	opt.addHTMLArea(() => {
		const details = document.createElement("details");
		details.classList.add("loginAdvanced");
		const summary = document.createElement("summary");
		summary.textContent = I18n.login.advanced();
		details.append(summary, picker.generateHTML());
		return details;
	});
	opt.addHTMLArea(() => {
		const status = document.createElement("div");
		status.classList.add("verify", "loginInstanceStatus");
		const label = document.createElement("span");
		label.textContent = I18n.htmlPages.instanceField() + " ";
		status.append(label, picker.verify);
		return status;
	});

	// The server the password goes to, in plain view above the fields.
	form.addHTMLArea(picker.server.elm);
	const email = form.addTextInput(I18n.htmlPages.emailField(), "login");
	const password = form.addTextInput(I18n.htmlPages.pwField(), "password", {password: true});
	form.addCaptcha();
	const a = document.createElement("a");
	a.onclick = () => {
		dialog.hide();
		makeRegister(trasparentBg, picker.input.value, handle);
	};
	a.textContent = I18n.htmlPages.noAccount();
	rec = document.createElement("div");
	form.addHTMLArea(rec);
	form.addHTMLArea(a);
	if (pendingInstance) {
		applyInstance(pendingInstance);
		pendingInstance = undefined;
	}
}
await I18n.done;
if (window.location.pathname.startsWith("/login")) {
	// The login page is a start too: a removed account's cookie ends before a new login.
	void runPendingLogouts();
	makeLogin();
}
