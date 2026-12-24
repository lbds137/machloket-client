import {isolate} from "./utils/bidi.js";
import {I18n} from "./i18n.js";
import {AccountSwitcher} from "./utils/switcher.js";
import {createImg, getapiurls, getDefaultInstanceUrl, instancefetch} from "./utils/utils.js";
import {onImgBroken} from "./utils/imgFallback.js";
import {
	accountEndedElsewhere,
	getBulkUsers,
	isUsableAccount,
	persistAccountSwitch,
	Specialuser,
} from "./utils/utils.js";
import {sameApi, sameInstance} from "./utils/instanceMatch.js";
import {acceptInvite} from "./utils/acceptInvite.js";
import {instanceUnreachableText} from "./utils/instanceUnreachable.js";
import {pageNav} from "./utils/netUtils.js";
import {apiFetch} from "./utils/apiFetch.js";
import {buildAccountHeaders} from "./utils/accountHeaders.js";
import {fromKeyboard} from "./utils/viewKeys.js";
// Re-exported: the accept lives in utils (no page side effects), and this page's tests import it here.
export {acceptInvite, pageNav};
/** How long an accept waits for the invite's details before it lands on the home page. */
export const GUILD_WAIT_MS = 3000;
/** The invite's guild once its details load: undefined if they fail or take longer than `ms`. */
function guildWithin(loaded: Promise<any>, ms: number): Promise<any> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const late = new Promise<undefined>((resolve) => {
		timer = setTimeout(() => resolve(undefined), ms);
	});
	return Promise.race([loaded.catch(() => undefined), late]).finally(() => clearTimeout(timer));
}
if (window.location.pathname.startsWith("/invite"))
	(async () => {
		const users = getBulkUsers();
		/** No invite name to show: the generic heading above `message`. Needs I18n loaded. */
		const showMessage = (message: string) => {
			document.getElementById("invitename")!.textContent = I18n.invite.heading();
			document.getElementById("invitedescription")!.textContent = message;
		};
		await instancefetch;
		// Without ?instance= (a link typed by hand), the default instance, as /template and /oauth2.
		const asked =
			new URLSearchParams(window.location.search).get("instance") || getDefaultInstanceUrl();
		if (!asked) {
			// No instance listed to default to: nothing was unreachable, the client has none at
			// all. The button stays hidden.
			await I18n.done;
			showMessage(I18n.noInstanceConfigured());
			return;
		}
		// Its own binding: the narrowing above doesn't reach showAccounts, a hoisted declaration.
		const well: string = asked;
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
				// The invite's instance can't be found (unreachable, or not an instance): there is
				// nothing to accept with, so the button stays hidden and the page says what failed.
				await I18n.done;
				showMessage(instanceUnreachableText(well));
				return;
			}
		} else {
			urls = joinable[0].serverurls;
		}
		await I18n.done;
		// invite.html ships the button hidden and unlabelled (it holds its space): only now is the
		// language loaded and the label known.
		const acceptButton = document.getElementById("AcceptInvite")!;
		acceptButton.textContent = joinable.length
			? I18n.invite.acceptInvite()
			: I18n.htmlPages.noAccount();
		acceptButton.style.visibility = "";

		const code = window.location.pathname.split("/")[2];
		// Resolves to the invite's guild once the details have shown; the accept waits on it.
		const guildLoaded = apiFetch(`${urls!.api}/invites/${code}`, {
			method: "GET",
		})
			.catch(() => undefined)
			.then(async (response) => {
				if (response?.ok) return await response.json().catch(() => null);
				// A dead invite is a 404 (code 10006); any other failure says nothing about the
				// invite, so the page keeps its Accept.
				if (response?.status === 404) return null;
				// Deliberately status-only on this always-unauthenticated landing page: `?instance=` is
				// link-author controlled, so an untrusted server's error body is not rendered verbatim
				// here (unlike /template when signed in on a user-trusted instance).
				showMessage(I18n.requestFailed(response ? "HTTP " + response.status : "offline"));
				return undefined;
			})
			.then((json) => {
				if (json === undefined) return undefined;
				if (!json?.guild) {
					document.getElementById("AcceptInvite")?.remove();
					document.getElementById("invitename")!.textContent = I18n.invite.notFound();
					document.getElementById("invitedescription")!.textContent = "";
					return undefined;
				}
				const guildjson = json.guild;
				document.getElementById("invitename")!.textContent = guildjson.name;
				// An invite can have no inviter (a vanity or system invite).
				document.getElementById("invitedescription")!.textContent = json.inviter
					? I18n.invite.longInvitedBy(isolate(json.inviter.username), isolate(guildjson.name))
					: I18n.invite.invitedTo(isolate(guildjson.name));
				if (guildjson.discovery_splash) {
					const img = createImg(
						`${urls!.cdn}/discovery-splashes/${guildjson.id}/${guildjson.discovery_splash}.png`,
					);
					img.classList.add("inviteBG");
					document.body.prepend(img);
					document.getElementById("invitebody")?.classList.add("moreShadow");
				}
				if (guildjson.banner) {
					const img = createImg(`${urls!.cdn}/banners/${guildjson.id}/${guildjson.banner}.png`);
					document.getElementById("inviteBanner")!.append(img);
					onImgBroken(img, () => img.remove());
				}
				const initials = (): HTMLDivElement => {
					const txt = guildjson.name
						.replace(/'s /g, " ")
						.replace(/\w+/g, (word: any[]) => word[0])
						.replace(/\s/g, "");
					const div = document.createElement("div");
					div.textContent = txt;
					div.classList.add("inviteGuild");
					return div;
				};
				if (guildjson.icon) {
					const img = document.createElement("img");
					img.src = `${urls!.cdn}/icons/${guildjson.id}/${guildjson.icon}.png`;
					img.classList.add("inviteGuild");
					document.getElementById("inviteimg")!.append(img);
					onImgBroken(img, initials);
				} else {
					document.getElementById("inviteimg")!.append(initials());
				}
				return guildjson;
			});

		// Switcher filter: any logged-in account matching the invite by sameInstance or by
		// sameApi against the resolved `urls.api` (live in both resolution branches, since `urls`
		// is always set before the switcher opens). Unlike `joinable` (which uses
		// `isUsableAccount`), accounts tombstoned after page load stay selectable here so the
		// click handler below can show the D8 item 4 notice instead of silently dropping the row.
		function matchesInvite(user: Specialuser): boolean {
			if (user.loggedin === false) return false;
			return (
				sameInstance(user.serverurls.wellknown, well) ||
				(urls !== undefined && sameApi(user.serverurls.api, urls.api))
			);
		}

		/** `from`: the button, if a key pressed it. */
		async function showAccounts(from?: HTMLElement) {
			const user = await new AccountSwitcher(matchesInvite, {
				loginText: () => I18n.login.login(),
				createOpt: true,
				loginurl:
					"/login?" +
					new URLSearchParams([
						["goback", window.location.href],
						["instance", well],
						["invite", code],
					]),
				registerurl:
					"/register?" +
					new URLSearchParams([
						["goback", window.location.href],
						["instance", well],
						["invite", code],
					]),
			}).show(from);
			// D8 item 4: an account another tab logged out since this page loaded joins nothing.
			const endedNotice = () => alert(I18n.accountEndedElsewhere(user.username ?? user.email));
			if (accountEndedElsewhere(user)) return endedNotice();
			acceptInvite(urls!.api, code, buildAccountHeaders(user, {json: false}))
				.then(
					async (result) => {
						// The in-app accept shows the server's message in its form; this page has no form.
						if (!result.ok) return alert(result.message);
						// Only the default account for new tabs is lost if the store refuses this write (a
						// full localStorage): the account itself is already stored (or kept for the session),
						// and the app boots this tab's pick from sessionStorage, so the landing goes ahead.
						// Throwing the refusal would send the user round "accept again", which hits the same
						// full storage. The switch seam keeps saveAccounts' swallow + overlay behavior,
						// resolves the pick through the re-key ledger, and against a landed ledger move
						// adopts only through the D2 gate set (dead payload, derivation, cookie host,
						// email at the target) — a gate decline, like everything else this page-load
						// snapshot holds stale, reverts nothing: the write stays pointer-only
						// (TASK-195 slice 4, M2; R1).
						// A logout elsewhere that landed during the join refuses the switch: the
						// join went through, but the page does not land in the ended account.
						if (typeof (await persistAccountSwitch(user.uid, {picked: user})) !== "string") {
							return endedNotice();
						}
						// The details may still be loading (or have failed): wait a while for them rather than
						// read an unset guild or stall. With no guild to name, the home page is where the join lands.
						const guildinfo = await guildWithin(guildLoaded, GUILD_WAIT_MS);
						pageNav.go("/channels/" + (guildinfo?.id ?? "@me"));
					},
					// Only the request's own failure (no network): a throw in the landing above isn't one.
					(err) => {
						console.error(err);
						alert(I18n.requestFailed("offline"));
					},
				)
				// A throw in the landing (the navigation) comes after the join
				// went through: logged here, not left unhandled, and the user is told the join worked.
				// Accepting again lands as already-member.
				.catch((err: unknown) => {
					console.error(err);
					alert(I18n.invite.joinedNotOpened());
				});
		}

		acceptButton.addEventListener("click", (e) => {
			e.stopImmediatePropagation();
			showAccounts(fromKeyboard(e) ? acceptButton : undefined);
		});
	})();
