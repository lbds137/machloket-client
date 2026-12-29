import {I18n} from "./i18n.js";
import {
	adduserFromAuth,
	addCookieOptIn,
	recordOrphanedCookie,
	InstanceInfo,
	Specialuser,
	pingResponse,
} from "./utils/utils.js";
import {createAuthBrand, makeLogin} from "./login.js";
import {MarkDown} from "./markdown.js";
import {Dialog, FormError} from "./settings.js";
import {pageNav, postLoginRedirect, trimTrailingSlashes} from "./utils/netUtils";
import {apiFetch} from "./utils/apiFetch.js";
export async function makeRegister(
	trasparentBg = false,
	instance = "",
	handle?: (user: Specialuser) => void,
) {
	const dialog = new Dialog("", {goAbove: true});
	const opt = dialog.options;
	opt.addHTMLArea(createAuthBrand());
	opt.addTitle(I18n.htmlPages.createAccount());
	const searchParams = new URLSearchParams(window.location.search);
	const invite = searchParams.get("invite");
	const hasTokenParam = searchParams.has("token");
	const initialToken = searchParams.get("token")?.trim() ?? "";

	// The instance the form currently posts to, and per submit (keyed by the body Form hands to
	// both the preprocessor and onSubmit) the one that request went to. The session is saved
	// against its own request's instance: the picker stays editable, and Form allows a second
	// submit while the first is still out.
	let registerInstance: InstanceInfo | undefined;
	const submittedInstances = new WeakMap<object, InstanceInfo>();
	const submittedTokens = new WeakMap<object, string>();
	const picker = opt.addInstancePicker(
		(info) => {
			registerInstance = info;
			form.fetchURL = trimTrailingSlashes(info.api) + "/auth/register";
			form.api = trimTrailingSlashes(info.api);
			if (!hasTokenParam) {
				form.setHidden(signupCode, true);
			}
			md.textContent = "";
			check.checked = false;
			tosLogic(md, info, () => registerInstance === info);
			apiFetch(trimTrailingSlashes(info.api) + "/policies/instance/config")
				.then((r) =>
					r.ok
						? (r.json() as Promise<{
								register_dateOfBirth_required?: unknown;
								register_allowNewRegistration?: unknown;
								register_disabled?: unknown;
								register_requireInvite?: unknown;
							}>)
						: null,
				)
				.catch(() => null)
				.then((data) => {
					if (registerInstance !== info) return;
					form.setHidden(dob, data?.register_dateOfBirth_required === false);
					const showSignupCode =
						hasTokenParam ||
						data?.register_allowNewRegistration === false ||
						data?.register_disabled === true ||
						data?.register_requireInvite === true;
					form.setHidden(signupCode, !showSignupCode);
				});
		},
		{instance},
	);
	// Any caller passing `handle` (e.g. boot login/register handoff) awaits completion; dismissing
	// via Escape or backdrop click would leave that caller hung.
	const background = dialog.show(trasparentBg && !handle).parentElement!;
	if (trasparentBg) background.classList.remove("solidBackground");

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
			},
			vsmaller: true,
		},
	);
	const button = form.button.deref();
	picker.giveButton(button);
	button?.classList.add("createAccount");

	// The server the new account and its password go to, above the fields (as login).
	form.addHTMLArea(picker.server.elm);
	const email = form.addTextInput(I18n.htmlPages.emailField(), "email");
	const user = form.addTextInput(I18n.htmlPages.userField(), "username");
	const p1 = form.addTextInput(I18n.htmlPages.pwField(), "password", {password: true});
	const p2 = form.addTextInput(I18n.htmlPages.pw2Field(), "password2", {password: true});

	const dob = form.addDateInput(I18n.htmlPages.dobField(), "date_of_birth");
	// Added on form.options rather than form.addTextInput so the code never enters form.names or
	// the JSON POST body; Spacebar reads one-time registration tokens from the Referrer header.
	const signupCode = form.options.addTextInput(I18n.htmlPages.signupCodeField(), () => {}, {
		initText: initialToken,
	});
	const signupInput = signupCode.input?.deref();
	if (signupInput) {
		signupInput.autocomplete = "off";
		signupInput.autocapitalize = "none";
		signupInput.spellcheck = false;
	}
	if (!hasTokenParam) {
		form.setHidden(signupCode, true);
	}
	form.onErrorBody = (body, status) => {
		// Spacebar's ErrorHandler.ts maps TypeORM EntityNotFoundError for ValidRegistrationToken to 404.
		if (
			status === 404 &&
			typeof body?.message === "string" &&
			body.message.includes("ValidRegistrationToken")
		) {
			form.setHidden(signupCode, false);
			throw new FormError(signupCode, I18n.register.invalidSignupCode());
		}
	};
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
		const code = form.hiddenInputs.has(signupCode) ? "" : signupCode.value.trim();
		if (code) submittedTokens.set(e, code);
	});
	addCookieOptIn(form, (sent) => submittedInstances.get(sent));
	const cookieHeaders = form.submitHeaders;
	form.submitHeaders = async (sent) => {
		const base = await cookieHeaders?.(sent);
		const token = submittedTokens.get(sent);
		if (!token) return base;
		// Spacebar generates [A-Za-z0-9] registration tokens and extracts `token=` via
		// `split("token=")[1].split("&")[0]` without URL-decoding; encodeURIComponent leaves
		// valid alphanumeric tokens unchanged while keeping `&`/control chars out of the header.
		return {
			...base,
			Referrer: `${window.location.origin}/register?token=${encodeURIComponent(token)}`,
		};
	};
	const toshtml = document.createElement("div");
	const tosLabel = document.createElement("label");
	const md = document.createElement("span");
	const check = document.createElement("input");
	check.type = "checkbox";

	tosLabel.append(md, check);
	toshtml.append(tosLabel);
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
async function tosLogic(box: HTMLElement, instanceInfo: InstanceInfo, isCurrent: () => boolean) {
	const apiurl = new URL(instanceInfo.api);
	const urlstr = apiurl.toString();
	// Budgeted: an unreachable instance leaves the TOS area empty instead of hanging the
	// registration form forever.
	const response = await pingResponse(urlstr);
	if (!response || !isCurrent()) return;
	// An answer that isn't the ping's JSON reads like an unreachable instance: the area stays
	// empty. This runs unawaited, so a throw here would be an unhandled rejection.
	const data = response.ok ? await response.json().catch(() => null) : null;
	if (!data?.instance || !isCurrent()) return;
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
