import {I18n} from "./i18n.js";
import {
	adduserFromAuth,
	addCookieOptIn,
	recordOrphanedCookie,
	InstanceInfo,
	Specialuser,
	pingResponse,
} from "./utils/utils.js";
import {makeLogin} from "./login.js";
import {MarkDown} from "./markdown.js";
import {Dialog, FormError} from "./settings.js";
import {pageNav, postLoginRedirect, trimTrailingSlashes} from "./utils/netUtils";
import {apiFetch} from "./utils/apiFetch.js";
export async function makeRegister(
	trasparentBg = false,
	instance = "",
	handle?: (user: Specialuser) => void,
) {
	const dialog = new Dialog("");
	const opt = dialog.options;
	opt.addTitle(I18n.htmlPages.createAccount());
	// The instance the form currently posts to, and per submit (keyed by the body Form hands to
	// both the preprocessor and onSubmit) the one that request went to. The session is saved
	// against its own request's instance: the picker stays editable, and Form allows a second
	// submit while the first is still out.
	let registerInstance: InstanceInfo | undefined;
	const submittedInstances = new WeakMap<object, InstanceInfo>();
	const picker = opt.addInstancePicker(
		(info) => {
			registerInstance = info;
			form.fetchURL = trimTrailingSlashes(info.api) + "/auth/register";
			form.api = trimTrailingSlashes(info.api);
			tosLogic(md, info);
			apiFetch(trimTrailingSlashes(info.api) + "/policies/instance/config")
				.then((r) => r.json())
				.then(
					(data: {register_dateOfBirth_required?: unknown}) =>
						data?.register_dateOfBirth_required === false,
					() => false,
				)
				.then((hide) => {
					if (registerInstance === info) {
						form.setHidden(dob, hide);
					}
				});
		},
		{instance},
	);
	dialog.show(trasparentBg).parentElement!.style.zIndex = "200";
	const invite = new URLSearchParams(window.location.search).get("invite");

	let completed = false;
	const form = opt.addForm(
		"",
		(res, sent) => {
			const submittedInstance = submittedInstances.get(sent);
			if (!submittedInstance) {
				throw new Error("Registration succeeded before any instance was applied");
			}
			const sentBody = sent as {email?: unknown; username?: unknown};
			const submittedEmail = typeof sentBody.email === "string" ? sentBody.email : email.value;
			const submittedUser = typeof sentBody.username === "string" ? sentBody.username : user.value;
			if (completed) {
				// Another submit of this form already completed registration: drop late token
				// answers, and record a pending logout for a late cookie session so the live
				// account stays intact and the unused browser cookie is ended at the next start.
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
				u.username = submittedUser;
				if (handle) {
					dialog.hide();
					handle(u);
					return;
				}
				pageNav.go(
					invite
						? "/channels/@me"
						: postLoginRedirect(new URLSearchParams(window.location.search).get("goback")),
				);
			}
		},
		{
			submitText: I18n.htmlPages.createAccount(),
			method: "POST",
			headers: {
				"Content-type": "application/json; charset=UTF-8",
				Referrer: window.location.href,
			},
			vsmaller: true,
		},
	);
	const button = form.button.deref();
	picker.giveButton(button);
	button?.classList.add("createAccount");

	const email = form.addTextInput(I18n.htmlPages.emailField(), "email");
	const user = form.addTextInput(I18n.htmlPages.userField(), "username");
	const p1 = form.addTextInput(I18n.htmlPages.pwField(), "password", {password: true});
	const p2 = form.addTextInput(I18n.htmlPages.pw2Field(), "password2", {password: true});

	const dob = form.addDateInput(I18n.htmlPages.dobField(), "date_of_birth");
	form.addPreprocessor((e) => {
		if (p1.value !== p2.value) {
			throw new FormError(p2, I18n.localuser.PasswordsNoMatch());
		}
		//@ts-expect-error it's there
		delete e.password2;
		//@ts-expect-error it's allowed
		e.invite = invite;
		if (!check.checked) throw new FormError(checkbox, I18n.register.tos());
		//@ts-expect-error it's there
		e.consent = check.checked;
		if (registerInstance) submittedInstances.set(e, registerInstance);
	});
	addCookieOptIn(form, (sent) => submittedInstances.get(sent));
	const toshtml = document.createElement("div");
	const md = document.createElement("span");
	const check = document.createElement("input");
	check.type = "checkbox";

	toshtml.append(md, check);
	const checkbox = form.addHTMLArea(toshtml);
	form.addCaptcha();
	const a = document.createElement("a");
	a.onclick = () => {
		dialog.hide();
		makeLogin(trasparentBg, picker.input.value, handle);
	};
	a.textContent = I18n.htmlPages.alreadyHave();
	form.addHTMLArea(a);
}
async function tosLogic(box: HTMLElement, instanceInfo: InstanceInfo) {
	const apiurl = new URL(instanceInfo.api);
	const urlstr = apiurl.toString();
	// Budgeted: an unreachable instance leaves the TOS area empty instead of hanging the
	// registration form forever.
	const response = await pingResponse(urlstr);
	if (!response) return;
	// An answer that isn't the ping's JSON reads like an unreachable instance: the area stays
	// empty. This runs unawaited, so a throw here would be an unhandled rejection.
	const data = response.ok ? await response.json().catch(() => null) : null;
	if (!data?.instance) return;
	const tosPage = data.instance.tosPage;
	if (!box) return;
	if (tosPage) {
		box.innerHTML = "";
		box.append(new MarkDown(I18n.register.agreeTOS(tosPage)).makeHTML());
	} else {
		box.textContent = I18n.register.noTOS();
	}
}
if (window.location.pathname.startsWith("/register")) {
	await I18n.done;
	makeRegister();
}
