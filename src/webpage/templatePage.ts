import {isolate} from "./utils/bidi.js";
import {I18n} from "./i18n.js";
import {pageNav} from "./utils/netUtils.js";
import {templateSkim} from "./jsontypes.js";
import {getapiurls, getDefaultInstanceUrl, instancefetch} from "./utils/utils.js";
import {accountEndedElsewhere, getBulkUsers, isUsableAccount, Specialuser} from "./utils/utils.js";
import {sameApi, sameInstance} from "./utils/instanceMatch.js";
import {refusalText} from "./utils/refusalText.js";
import {instanceUnreachableText} from "./utils/instanceUnreachable.js";
import {isValidTemplateCode} from "./utils/templateCode.js";
import {apiFetch} from "./utils/apiFetch.js";
import {fetchInstanceConfig, isInstanceFeatureEnabled} from "./utils/instanceConfig.js";
import {buildAccountHeaders} from "./utils/accountHeaders.js";
import {enterPanel, namePanel} from "./utils/panelFocus.js";
import {actAsButton, fromKeyboard} from "./utils/viewKeys.js";
if (window.location.pathname.startsWith("/template"))
	(async () => {
		const users = getBulkUsers();
		await instancefetch;
		// Without ?instance=, the default instance (as the oauth2 page does).
		const well =
			new URLSearchParams(window.location.search).get("instance") || getDefaultInstanceUrl();
		// template.html ships the button hidden and unlabelled (it holds its space): it shows once
		// the language is loaded and the label known.
		const useButton = document.getElementById("usetemplate")!;
		const labelButton = (canUse: boolean) => {
			useButton.textContent = canUse ? I18n.useTemplateButton() : I18n.htmlPages.noAccount();
			useButton.style.visibility = "";
		};
		/** No instance to look the template up on or use it with, or no template to look up: the
		 * button stays hidden. */
		const showNoInstance = async (message: () => string) => {
			await I18n.done;
			document.getElementById("templatename")!.textContent = I18n.templateHeading();
			document.getElementById("templatedescription")!.textContent = message();
		};
		// The path is anyone's to write, and the code goes into the request's path: one that
		// isn't a template code is never asked for.
		const code = window.location.pathname.split("/")[2];
		if (!isValidTemplateCode(code)) {
			return await showNoInstance(() => I18n.guild.invalidTemplate());
		}
		// No ?instance= and none listed to default to (an empty instance list): nothing was
		// unreachable, the client has no instance at all.
		if (!well) return await showNoInstance(() => I18n.noInstanceConfigured());
		const joinable: Specialuser[] = [];

		for (const key in users.users) {
			if (Object.prototype.hasOwnProperty.call(users.users, key)) {
				const user: Specialuser = users.users[key];
				if (isUsableAccount(user) && sameInstance(user.serverurls.wellknown, well)) {
					joinable.push(user);
				}
			}
		}

		let urls: {api: string; cdn: string} | undefined;

		if (!joinable.length) {
			const out = await getapiurls(well);
			if (out) {
				urls = out;
				for (const key in users.users) {
					if (Object.prototype.hasOwnProperty.call(users.users, key)) {
						const user: Specialuser = users.users[key];
						if (isUsableAccount(user) && sameApi(user.serverurls.api, out.api)) {
							joinable.push(user);
						}
					}
				}
			} else {
				// The template's instance can't be found (unreachable, or not an instance).
				return await showNoInstance(() => instanceUnreachableText(well));
			}
		} else {
			urls = joinable[0].serverurls;
		}
		await I18n.done;
		const config = await fetchInstanceConfig(urls!.api);
		if (!isInstanceFeatureEnabled(config, "templates_enabled")) {
			return await showNoInstance(() => I18n.templateDisabled());
		}
		labelButton(joinable.length > 0);

		apiFetch(`${urls!.api}/guilds/templates/${code}`, {
			method: "GET",
			// Signed out, the instance may refuse (Spacebar wants a token here): the page then names
			// no template (a generic heading), and the button still leads to sign-in.
			headers: joinable[0] ? buildAccountHeaders(joinable[0], {json: false}) : {},
		})
			.catch(() => undefined)
			.then(async (response) => {
				const title = document.getElementById("templatename")!;
				const description = document.getElementById("templatedescription")!;
				// Cloned: refusalText reads the body below when it isn't the template.
				const json = response?.ok
					? await response
							.clone()
							.json()
							.catch(() => null)
					: null;
				if (typeof (json as templateSkim | null)?.name === "string") {
					const template = json as templateSkim;
					title.textContent = I18n.useTemplate(isolate(template.name));
					description.textContent = template.description ?? "";
					return;
				}
				// No template to name (refused, no answer, a 200 that isn't the template's JSON):
				// a generic heading rather than an untitled card.
				title.textContent = I18n.templateHeading();
				// Signed out, `?instance=` is link-author controlled and a refusal (e.g. 401) is expected
				// because Spacebar requires a token here: neither /invite nor /template renders an
				// untrusted server's refusal body when signed out (/invite shows status-only because
				// invites are public; here the button already leads to sign-in, so leave description empty).
				if (response && !response.ok && !joinable[0]) return;
				// Signed in (`joinable[0]` is a user-trusted instance), offline, or an unexpected 200
				// without `name` (a 200 already controls `template.name`/`description` as plain text):
				// report why via refusalText.
				description.textContent = await refusalText(response);
			});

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
				span.textContent = user.serverurls.wellknown.replace("https://", "").replace("http://", "");
				span.classList.add("serverURL");
				userDiv.append(span);

				userinfo.append(userDiv);
				table.append(userinfo);

				userinfo.addEventListener("click", () => {
					if (accountEndedElsewhere(user)) {
						alert(I18n.accountEndedElsewhere(user.username ?? user.email));
						return;
					}
					const search = new URLSearchParams();
					search.set("templateID", code);
					sessionStorage.setItem("currentuser", user.uid);
					pageNav.go("/channels/@me?" + search);
				});
			}

			if (!joinable.length) {
				const l = new URLSearchParams("?");
				l.set("goback", window.location.href);
				l.set("instance", well!);
				pageNav.go("/login?" + l.toString());
			}

			table.classList.add("flexttb", "accountSwitcher");
			// Pressed again, the button opens it anew.
			document.querySelector("dialog.accountSwitcher")?.remove();
			document.body.append(table);
			namePanel(table, I18n.oauth2.pickAccount());
			if (fromKeyboard(event)) enterPanel(table, () => useButton);
		}

		useButton.addEventListener("click", showAccounts);
	})();
