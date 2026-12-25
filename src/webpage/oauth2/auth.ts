import {isolate} from "../utils/bidi.js";
import {I18n} from "../i18n.js";
import {pageNav} from "../utils/netUtils.js";
import {
	accountEndedElsewhere,
	getapiurls,
	getBulkUsers,
	getDefaultInstanceUrl,
	instancefetch,
	Specialuser,
} from "../utils/utils.js";
import {Permissions} from "../permissions.js";
import {SnowFlake} from "../snowflake.js";
import {sameApi, sameInstance} from "../utils/instanceMatch.js";
import {onImgBroken} from "../utils/imgFallback.js";
import {authorizeBot, botjsonfetch, fetchBotInvite} from "./botInvite.js";
import {instanceUnreachableText} from "../utils/instanceUnreachable.js";
import {fetchInstanceConfig, isInstanceFeatureEnabled} from "../utils/instanceConfig.js";
import {enterPanel, leavePanel, namePanel} from "../utils/panelFocus.js";
import {actAsButton, fromKeyboard} from "../utils/viewKeys.js";
import {
	applicationIconUrl,
	describeOAuth2Scope,
	fetchOAuth2Prompt,
	formatRedirectTarget,
	type OAuth2AuthorizePrompt,
	type OAuth2CaptchaChallenge,
	promptUserAvatarUrl,
	redirectMatchesTarget,
	safeOAuthRedirect,
	submitOAuth2Decision,
} from "./oauth2Code.js";

export type AuthorizePageOptions = {
	/** Test seam for hCaptcha solving without loading the external captcha widget. */
	solveCaptcha?: (challenge: OAuth2CaptchaChallenge) => Promise<string | undefined>;
};

const MAX_CAPTCHA_ATTEMPTS = 3;
let activePageController: AbortController | undefined;

function isUsableAccount(user: Specialuser): boolean {
	return user.loggedin !== false && !accountEndedElsewhere(user);
}

function activeAccountUid(users: ReturnType<typeof getBulkUsers>): string | null {
	try {
		const sessionUid = sessionStorage.getItem("currentuser");
		if (sessionUid) return sessionUid;
	} catch {
		// Storage blocked: fall back to stored currentuser.
	}
	return users.currentuser ?? null;
}

function orderActiveFirst(joinable: Specialuser[], activeUid: string | null): void {
	if (!activeUid || joinable.length < 2) return;
	const idx = joinable.findIndex((u) => u.uid === activeUid);
	if (idx > 0) {
		const [active] = joinable.splice(idx, 1);
		joinable.unshift(active);
	}
}

async function resolveInstanceAndAccounts(
	well: string,
): Promise<{joinable: Specialuser[]; urls: {api: string; cdn: string} | undefined}> {
	const users = getBulkUsers();
	const usable = Object.values<Specialuser>(users.users).filter(isUsableAccount);
	let joinable = usable.filter((user) => sameInstance(user.serverurls.wellknown, well));

	let urls: {api: string; cdn: string} | undefined = joinable[0]?.serverurls;
	if (!joinable.length && well) {
		const out = await getapiurls(well).catch(() => undefined);
		if (out) {
			urls = out;
			joinable = usable.filter((user) => sameApi(user.serverurls.api, out.api));
		}
	}

	orderActiveFirst(joinable, activeAccountUid(users));
	return {joinable, urls};
}

function loginUrlFor(well: string): string {
	const l = new URLSearchParams();
	l.set("goback", window.location.href);
	l.set("instance", well);
	return "/login?" + l.toString();
}

function stripScheme(url: string): string {
	return url.replace(/^https?:\/\//i, "");
}

function navigateOAuthRedirect(location: string, expectedRedirectUri: string): boolean {
	const safe = safeOAuthRedirect(location);
	if (!safe || !redirectMatchesTarget(safe, expectedRedirectUri)) return false;
	if (new URL(safe).origin === window.location.origin) {
		pageNav.go(safe);
	} else {
		pageNav.load(safe);
	}
	return true;
}

/** The card's heading and message when there is no instance to authorize on. */
async function showNoInstance(message: () => string, isCodeFlow: boolean) {
	await I18n.done;
	const pfp = document.getElementById("inviteimg") as HTMLImageElement | null;
	if (pfp && isCodeFlow) pfp.hidden = true;
	const title = document.getElementById("invitename");
	if (title) title.textContent = isCodeFlow ? I18n.oauth2.heading() : I18n.invite.botHeading();
	const desc = document.getElementById("invitedescription");
	if (desc) desc.textContent = message();
}

/** Initialises `/oauth2/authorize` for either the OAuth2 `response_type=code` consent screen or
 * the bot-add flow. Exported so tests can run multiple flows without reloading the module. */
export async function initAuthorizePage(options?: AuthorizePageOptions): Promise<void> {
	activePageController?.abort();
	const controller = new AbortController();
	activePageController = controller;
	const params = new URLSearchParams(window.location.search);
	const isCodeFlow = params.has("response_type");
	await instancefetch;
	if (controller.signal.aborted) return;
	const well = params.get("instance") || getDefaultInstanceUrl();
	// No ?instance= and none listed to default to (an empty instance list): no instance to act on
	// (nothing was unreachable: the client has none at all), so the action button stays hidden.
	if (!well) {
		await showNoInstance(() => I18n.noInstanceConfigured(), isCodeFlow);
		return;
	}
	if (isCodeFlow) {
		await showCodeAuthorize(well, params, controller.signal, options);
	} else {
		await showBotInvite(well, params, controller.signal);
	}
}

if (window.location.pathname.startsWith("/oauth2")) {
	await initAuthorizePage();
}

async function showCodeAuthorize(
	well: string,
	params: URLSearchParams,
	signal: AbortSignal,
	options?: AuthorizePageOptions,
): Promise<void> {
	await I18n.done;
	if (signal.aborted) return;
	const card = document.getElementById("invitebody");
	const title = document.getElementById("invitename");
	const desc = document.getElementById("invitedescription");
	const pfp = document.getElementById("inviteimg") as HTMLImageElement | null;
	const perms = document.getElementById("permissions") as HTMLDivElement | null;
	const acceptButton = document.getElementById("AcceptInvite") as HTMLButtonElement | null;

	// Clear any prior code-flow sections if re-invoked in tests.
	if (card) {
		for (const el of Array.from(card.querySelectorAll(".oauthSection"))) el.remove();
	}
	if (pfp) {
		pfp.hidden = true;
		pfp.alt = "";
		pfp.addEventListener(
			"error",
			() => {
				pfp.hidden = true;
			},
			{signal},
		);
	}
	if (perms) perms.hidden = true;
	if (acceptButton) acceptButton.style.visibility = "hidden";

	if (params.get("response_type") !== "code") {
		if (title) title.textContent = I18n.oauth2.heading();
		if (desc) desc.textContent = I18n.oauth2.unsupportedResponseType();
		return;
	}

	const {joinable, urls} = await resolveInstanceAndAccounts(well);
	if (signal.aborted) return;
	if (!urls) {
		await showNoInstance(() => instanceUnreachableText(well), true);
		return;
	}

	const config = await fetchInstanceConfig(urls.api, signal);
	if (signal.aborted) return;
	if (!isInstanceFeatureEnabled(config, "oauth2_enabled")) {
		if (title) title.textContent = I18n.oauth2.heading();
		if (desc) desc.textContent = I18n.oauth2.disabled();
		return;
	}

	if (!joinable.length) {
		if (title) title.textContent = I18n.oauth2.heading();
		if (desc) desc.textContent = I18n.oauth2.signInPrompt();
		if (acceptButton) {
			acceptButton.type = "button";
			acceptButton.classList.add("oauthApproveButton");
			acceptButton.textContent = I18n.oauth2.signInButton();
			acceptButton.style.visibility = "";
			acceptButton.addEventListener(
				"click",
				() => {
					pageNav.go(loginUrlFor(well));
				},
				{signal},
			);
		}
		return;
	}

	if (!card || !acceptButton) {
		console.error("OAuth2 authorize page is missing expected card elements");
		return;
	}

	const {api, cdn} = urls;
	const approveButton: HTMLButtonElement = acceptButton;

	// Account confirmation + switch bar
	const accountRow = document.createElement("div");
	accountRow.classList.add("oauthSection", "oauthAccountRow");

	const accountAvatar = document.createElement("img");
	accountAvatar.classList.add("pfp", "oauthAccountAvatar");
	accountAvatar.alt = "";
	accountAvatar.addEventListener(
		"error",
		() => {
			accountAvatar.hidden = true;
		},
		{signal},
	);

	const accountMeta = document.createElement("div");
	accountMeta.classList.add("oauthAccountMeta");

	const accountLabel = document.createElement("span");
	accountLabel.classList.add("oauthAccountLabel");
	accountLabel.textContent = I18n.oauth2.accountLabel();

	const accountName = document.createElement("strong");
	accountName.classList.add("oauthAccountName");

	const accountHost = document.createElement("span");
	accountHost.classList.add("serverURL");

	accountMeta.append(accountLabel, accountName, accountHost);

	const switchBtn = document.createElement("button");
	switchBtn.type = "button";
	switchBtn.classList.add("oauthSwitchAccount");
	switchBtn.textContent = I18n.oauth2.switchAccount();

	accountRow.append(accountAvatar, accountMeta, switchBtn);

	// Redirect destination notice
	const redirectInfo = document.createElement("p");
	redirectInfo.classList.add("oauthSection", "oauthRedirectInfo");
	redirectInfo.hidden = true;

	// Inline error region
	const errorBox = document.createElement("p");
	errorBox.classList.add("oauthSection", "oauthError");
	errorBox.setAttribute("role", "alert");
	errorBox.hidden = true;

	// Action buttons (Cancel / Authorize)
	const actions = document.createElement("div");
	actions.classList.add("oauthSection", "oauthActions");
	actions.hidden = true;

	const denyButton = document.createElement("button");
	denyButton.type = "button";
	denyButton.id = "DenyOAuth";
	denyButton.classList.add("oauthDenyButton");
	denyButton.textContent = I18n.oauth2.cancel();

	acceptButton.type = "button";
	acceptButton.classList.add("oauthApproveButton");
	acceptButton.textContent = I18n.oauth2.authorize();

	actions.append(denyButton, acceptButton);

	if (perms) {
		card.insertBefore(accountRow, perms);
	} else {
		card.append(accountRow);
	}
	card.append(redirectInfo, errorBox, actions);

	let activeUser = joinable[0];
	let displayedRedirectUri: string | null = null;
	let loadGen = 0;
	let submitting = false;

	function updateAccountRow(user: Specialuser, promptUser?: OAuth2AuthorizePrompt["user"]): void {
		const avatarSrc =
			(typeof user.pfpsrc === "string" && user.pfpsrc) ||
			(promptUser ? promptUserAvatarUrl(cdn, promptUser) : "");
		if (avatarSrc) {
			accountAvatar.hidden = false;
			accountAvatar.src = avatarSrc;
		} else {
			accountAvatar.hidden = true;
			accountAvatar.removeAttribute("src");
		}
		accountName.textContent = promptUser?.username || user.username || user.email;
		accountHost.textContent = stripScheme(user.serverurls.wellknown);
	}

	function setInlineError(message: string | null): void {
		if (!message) {
			errorBox.hidden = true;
			errorBox.textContent = "";
		} else {
			errorBox.textContent = message;
			errorBox.hidden = false;
		}
	}

	function setBusy(busy: boolean, authorize: boolean): void {
		approveButton.disabled = busy;
		denyButton.disabled = busy;
		switchBtn.disabled = busy;
		approveButton.textContent =
			busy && authorize ? I18n.oauth2.authorizing() : I18n.oauth2.authorize();
		denyButton.textContent = busy && !authorize ? I18n.oauth2.cancelling() : I18n.oauth2.cancel();
	}

	function renderScopes(appName: string, scopes: string[]): void {
		if (!perms) return;
		const heading = perms.querySelector("h1") ?? document.createElement("h1");
		heading.textContent = I18n.oauth2.scopesHeading(appName);
		const list = document.createElement("ul");
		list.classList.add("oauthScopeList");
		for (const scope of scopes) {
			const info = describeOAuth2Scope(scope);
			const item = document.createElement("li");
			item.classList.add("oauthScopeItem");
			const itemTitle = document.createElement("h2");
			itemTitle.textContent = info.title;
			const itemDesc = document.createElement("p");
			itemDesc.textContent = info.description;
			item.append(itemTitle, itemDesc);
			list.append(item);
		}
		perms.replaceChildren(heading, list);
		perms.hidden = false;
	}

	async function loadPromptFor(user: Specialuser): Promise<void> {
		const myGen = ++loadGen;
		activeUser = user;
		displayedRedirectUri = null;
		updateAccountRow(user);
		setInlineError(null);
		if (pfp) pfp.hidden = true;
		if (perms) perms.hidden = true;
		redirectInfo.hidden = true;
		actions.hidden = true;
		approveButton.style.visibility = "hidden";
		if (title) title.textContent = I18n.oauth2.heading();
		if (desc) desc.textContent = I18n.oauth2.loading();

		const prompt = await fetchOAuth2Prompt(api, user, window.location.search);
		if (signal.aborted || myGen !== loadGen) return;

		if (typeof prompt === "string") {
			if (title) title.textContent = I18n.oauth2.heading();
			if (desc) desc.textContent = "";
			setInlineError(prompt);
			return;
		}

		displayedRedirectUri = prompt.redirect_uri;
		updateAccountRow(user, prompt.user);

		if (pfp) {
			const iconUrl = applicationIconUrl(cdn, prompt.application);
			if (iconUrl) {
				pfp.alt = I18n.oauth2.appIconAlt(prompt.application.name);
				pfp.hidden = false;
				pfp.src = iconUrl;
			} else {
				pfp.hidden = true;
				pfp.alt = "";
			}
		}

		if (title) title.textContent = I18n.oauth2.authorizeTitle(prompt.application.name);
		if (desc) {
			desc.textContent =
				prompt.application.description?.trim() || prompt.application.summary?.trim() || "";
		}
		renderScopes(prompt.application.name, prompt.scopes);
		redirectInfo.textContent = I18n.oauth2.redirectNotice(
			formatRedirectTarget(prompt.redirect_uri),
		);
		redirectInfo.hidden = false;
		actions.hidden = false;
		approveButton.style.visibility = "";
		approveButton.disabled = false;
		denyButton.disabled = false;
	}

	function openAccountPicker(): void {
		if (submitting) return;
		const dialog = document.createElement("dialog");
		dialog.classList.add("flexttb", "accountSwitcher", "oauthAccountDialog");

		const heading = document.createElement("h1");
		heading.textContent = I18n.oauth2.pickAccount();
		dialog.append(heading);

		const closeDialog = () => {
			if (dialog.open) dialog.close();
			dialog.remove();
		};

		for (const user of joinable) {
			const row = document.createElement("button");
			row.type = "button";
			row.classList.add("flexltr", "switchtable", "oauthAccountOption");
			if (user.uid === activeUser.uid) row.setAttribute("aria-current", "true");

			if (typeof user.pfpsrc === "string" && user.pfpsrc) {
				const avatar = document.createElement("img");
				avatar.src = user.pfpsrc;
				avatar.alt = "";
				avatar.classList.add("pfp");
				onImgBroken(avatar, () => {
					avatar.hidden = true;
				});
				row.append(avatar);
			}

			const userDiv = document.createElement("div");
			userDiv.classList.add("userinfo");
			userDiv.textContent = user.username || user.email;
			userDiv.append(document.createElement("br"));

			const span = document.createElement("span");
			span.textContent = stripScheme(user.serverurls.wellknown);
			span.classList.add("serverURL");
			userDiv.append(span);

			row.append(userDiv);
			row.addEventListener("click", () => {
				closeDialog();
				if (user.uid !== activeUser.uid) void loadPromptFor(user);
			});
			dialog.append(row);
		}

		const loginRow = document.createElement("button");
		loginRow.type = "button";
		loginRow.classList.add("switchtable", "oauthAccountOption");
		loginRow.textContent = I18n.invite.loginOrCreateAccount();
		loginRow.addEventListener("click", () => {
			closeDialog();
			pageNav.go(loginUrlFor(well));
		});
		dialog.append(loginRow);

		dialog.addEventListener("close", () => dialog.remove());
		dialog.addEventListener("click", (e) => {
			if (e.target === dialog) closeDialog();
		});
		document.body.append(dialog);
		dialog.showModal();
	}

	async function decide(authorize: boolean): Promise<void> {
		if (submitting || !displayedRedirectUri) return;
		submitting = true;
		const myGen = loadGen;
		const user = activeUser;
		const expectedRedirect = displayedRedirectUri;
		let navigated = false;

		setInlineError(null);
		setBusy(true, authorize);

		try {
			let captchaKey: string | undefined;
			for (let solved = 0; ;) {
				const result = await submitOAuth2Decision(
					api,
					user,
					window.location.search,
					authorize,
					captchaKey,
				);
				if (signal.aborted || myGen !== loadGen) return;

				if (result.kind === "redirect") {
					navigated = navigateOAuthRedirect(result.location, expectedRedirect);
					if (!navigated) setInlineError(I18n.oauth2.invalidResponse());
					return;
				}

				if (result.kind === "error") {
					setInlineError(result.message);
					return;
				}

				if (solved >= MAX_CAPTCHA_ATTEMPTS) {
					setInlineError(I18n.oauth2.invalidResponse());
					return;
				}
				solved++;
				const solver =
					options?.solveCaptcha ??
					(async (challenge: OAuth2CaptchaChallenge) => {
						const {Captcha} = await import("../settings.js");
						return Captcha.makeCaptcha(challenge);
					});
				const token = await solver({
					captcha_sitekey: result.captcha_sitekey,
					captcha_service: result.captcha_service,
				});
				if (signal.aborted || myGen !== loadGen) return;
				if (!token) return;
				captchaKey = token;
			}
		} catch (e) {
			console.error(e);
			if (!signal.aborted && myGen === loadGen) {
				setInlineError(I18n.oauth2.invalidResponse());
			}
		} finally {
			if (!navigated) {
				submitting = false;
				if (!signal.aborted && myGen === loadGen) {
					setBusy(false, authorize);
				}
			}
		}
	}

	switchBtn.addEventListener("click", openAccountPicker, {signal});
	approveButton.addEventListener(
		"click",
		() => {
			void decide(true);
		},
		{signal},
	);
	denyButton.addEventListener(
		"click",
		() => {
			void decide(false);
		},
		{signal},
	);

	window.addEventListener(
		"pageshow",
		(event) => {
			if (!event.persisted || signal.aborted) return;
			submitting = false;
			setBusy(false, true);
			void loadPromptFor(activeUser);
		},
		{signal},
	);

	await loadPromptFor(activeUser);
}

async function showBotInvite(well: string, params: URLSearchParams, signal: AbortSignal) {
	const {joinable, urls} = await resolveInstanceAndAccounts(well);
	if (signal.aborted) return;
	if (!urls) {
		// The bot's instance can't be found (unreachable, or not an instance): the page says what
		// failed, and with no urls the rest below does nothing (the button stays hidden).
		await showNoInstance(() => instanceUnreachableText(well), false);
		if (signal.aborted) return;
	}

	await I18n.done;
	if (signal.aborted) return;
	/** `byKey`: a key press picked the account. */
	function showGuilds(user: Specialuser, byKey: boolean) {
		if (!urls || signal.aborted) return;
		fetchBotInvite(urls.api, user, window.location.search).then((json) => {
			if (signal.aborted) return;
			if (typeof json === "string") return alert(json);
			const guilds: botjsonfetch["guilds"] = [];
			for (const guild of json.guilds) {
				const permisions = new Permissions(guild.permissions);
				if (permisions.hasPermission("MANAGE_GUILD")) {
					guilds.push(guild);
				}
			}
			const dialog = document.createElement("dialog");
			dialog.classList.add("flexttb", "accountSwitcher");
			const h1 = document.createElement("h1");
			h1.id = "botPickServerTitle";
			dialog.append(h1);
			h1.textContent = I18n.invite.botPickServer();
			const select = document.createElement("select");
			const selectSpan = document.createElement("span");
			selectSpan.classList.add("selectspan");
			const selectArrow = document.createElement("span");
			selectArrow.classList.add("svgicon", "svg-category", "selectarrow");
			for (const guild of guilds) {
				const option = document.createElement("option");
				option.textContent = guild.name;
				option.value = guild.id;
				select.append(option);
			}
			selectSpan.append(select);
			selectSpan.append(selectArrow);
			dialog.append(selectSpan);
			const button = document.createElement("button");
			button.textContent = I18n.invite.botInviteButton();
			dialog.append(button);
			button.onclick = () => {
				const clientId = params.get("client_id") as string;
				authorizeBot(urls.api, user, clientId, select.value, params.get("permissions")).then(
					(added) => {
						if (signal.aborted) return;
						alert(added === true ? I18n.invite.botAdded() : added);
					},
				);
			};
			document.querySelector("dialog.accountSwitcher")?.remove();
			document.body.append(dialog);
			dialog.setAttribute("role", "dialog");
			dialog.setAttribute("aria-labelledby", h1.id);
			if (byKey) enterPanel(dialog, () => AcceptInvite);
		});
	}
	function showAccounts(event: MouseEvent): void {
		const table = document.createElement("dialog");
		for (const user of joinable) {
			const userinfo = document.createElement("div");
			userinfo.classList.add("flexltr", "switchtable");
			actAsButton(userinfo);

			const pfp = document.createElement("img");
			pfp.src = user.pfpsrc;
			pfp.alt = "";
			pfp.classList.add("pfp");
			userinfo.append(pfp);

			const userDiv = document.createElement("div");
			userDiv.classList.add("userinfo");
			userDiv.textContent = user.username;
			userDiv.append(document.createElement("br"));

			const span = document.createElement("span");
			span.textContent = stripScheme(user.serverurls.wellknown);
			span.classList.add("serverURL");
			userDiv.append(span);

			userinfo.append(userDiv);
			table.append(userinfo);

			userinfo.addEventListener("click", (event) => {
				leavePanel(table);
				table.remove();
				showGuilds(user, fromKeyboard(event));
			});
		}

		const td = document.createElement("div");
		td.classList.add("switchtable");
		actAsButton(td);
		td.textContent = I18n.invite.loginOrCreateAccount();
		td.addEventListener("click", () => {
			pageNav.go(loginUrlFor(well));
		});

		if (!joinable.length) {
			pageNav.go(loginUrlFor(well));
		}

		table.append(td);
		table.classList.add("flexttb", "accountSwitcher");
		// Pressed again, the button opens it anew.
		document.querySelector("dialog.accountSwitcher")?.remove();
		document.body.append(table);
		namePanel(table, I18n.oauth2.pickAccount());
		if (fromKeyboard(event)) enterPanel(table, () => AcceptInvite);
	}
	const permstr = params.get("permissions");
	const user = joinable[0];
	if (!user && urls) {
		// Signed out, the bot's details never load: a generic heading, not an untitled card.
		const title = document.getElementById("invitename");
		if (title) title.textContent = I18n.invite.botHeading();
	}
	if (user && urls) {
		fetchBotInvite(urls.api, user, window.location.search).then((json) => {
			if (signal.aborted) return;
			const title = document.getElementById("invitename");
			// No invite to show (an unknown bot, an expired login…): say why in its place.
			if (typeof json === "string") {
				if (title) title.textContent = json;
				return;
			}
			if (title) {
				title.textContent = I18n.invite.botTitle(isolate(json.bot.username));
			}
			const desc = document.getElementById("invitedescription");
			if (desc) {
				desc.textContent = json.application.description;
			}
			const pfp = document.getElementById("inviteimg") as HTMLImageElement;
			if (json.bot.avatar !== null) {
				pfp.src = `${urls.cdn}/avatars/${json.bot.id}/${json.bot.avatar}.png`;
			} else {
				const int = SnowFlake.defaultAvatarIndex(json.bot.id);
				pfp.src = `${urls.cdn}/embed/avatars/${int}.png`;
			}
			const perms = document.getElementById("permissions") as HTMLDivElement;

			if (perms && permstr) {
				perms.children[0].textContent = I18n.htmlPages.idpermissions();
				perms.hidden = false;
				const permisions = new Permissions(permstr);
				for (const perm of Permissions.info()) {
					if (permisions.hasPermission(perm.name, false)) {
						const div = document.createElement("div");
						const h2 = document.createElement("h2");
						h2.textContent = perm.readableName;
						div.append(h2, perm.description);
						div.classList.add("flexttb");
						perms.append(div);
					}
				}
			}
		});
	}
	const AcceptInvite = document.getElementById("AcceptInvite");
	if (AcceptInvite && urls && !signal.aborted) {
		AcceptInvite.addEventListener("click", showAccounts, {signal});
		AcceptInvite.textContent = joinable.length
			? I18n.htmlPages.addBot()
			: I18n.invite.botNoAccount();
		// authorize.html ships it hidden and unlabelled: it shows once labelled.
		AcceptInvite.style.visibility = "";
	}
}
