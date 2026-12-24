import type {dirrectjson} from "./jsontypes.js";
import type {Localuser} from "./localuser.js";
import {I18n} from "./i18n.js";
import {Dialog} from "./settings.js";
import {SnowFlake} from "./snowflake.js";
import {User} from "./user.js";
import {apiFetch} from "./utils/apiFetch.js";
import {isolate} from "./utils/bidi.js";
import {focusMessageBox} from "./utils/panelFocus.js";
import {refusalText} from "./utils/showRefusal.js";
import {fromKeyboard} from "./utils/viewKeys.js";

const PAGE_SIZE = 50;

function fetchClosedChats(localuser: Localuser, limit: number, before?: string) {
	const query = new URLSearchParams({limit: String(limit)});
	if (before) query.set("before", before);
	return apiFetch(`${localuser.info.api}/users/@me/channels/closed?${query}`, {
		headers: localuser.headers,
	}).catch(() => undefined);
}

/** Whether the server can list closed chats; undefined if it gave no clear answer. */
export async function listsClosedChats(localuser: Localuser): Promise<boolean | undefined> {
	const res = await fetchClosedChats(localuser, 1);
	if (res?.ok) return true;
	return res?.status === 404 ? false : undefined;
}

type ClosedChat = dirrectjson & {last_message_id: string};

function isClosedChat(chat: Partial<dirrectjson> | null): chat is ClosedChat {
	return (
		SnowFlake.isId(chat?.id) &&
		SnowFlake.isId(chat.last_message_id) &&
		Array.isArray(chat.recipients) &&
		// None: a chat with yourself.
		(!chat.recipients.length || SnowFlake.isId(chat.recipients[0]?.id))
	);
}

/** Lists the one-to-one chats the user has closed, each with a button that opens it again. */
export async function showClosedChats(localuser: Localuser) {
	const dialog = new Dialog(I18n.DMs.closedChats());
	const area = document.createElement("div");
	area.classList.add("closedChats");
	const list = document.createElement("ul");
	list.tabIndex = -1;
	const status = document.createElement("p");
	status.setAttribute("role", "status");
	const more = document.createElement("button");
	more.type = "button";
	more.hidden = true;
	area.append(list, status, more);
	dialog.options.addHTMLArea(area);
	dialog.show();

	let reopened = false;
	const makeRow = (chat: ClosedChat) => {
		const user = chat.recipients[0]
			? User.checkuser(chat.recipients[0], localuser)
			: localuser.user;
		const row = document.createElement("li");
		const text = document.createElement("div");
		const name = document.createElement("span");
		name.classList.add("ellipsis");
		name.textContent = user.name;
		// Deleted accounts all have the same name, so the date is what tells their chats apart.
		const date = document.createElement("small");
		date.textContent = I18n.DMs.lastMessage(
			new Intl.DateTimeFormat(I18n.locale, {dateStyle: "medium"}).format(
				SnowFlake.stringToUnixTime(chat.last_message_id),
			),
		);
		text.append(name, date);
		const reopen = document.createElement("button");
		reopen.type = "button";
		reopen.textContent = I18n.DMs.reopen();
		reopen.setAttribute("aria-label", I18n.DMs.reopenChat(isolate(user.name)));
		// Next to the button for the eye; a screen reader would otherwise miss it.
		date.id = `closedChat${chat.id}`;
		reopen.setAttribute("aria-describedby", date.id);
		reopen.onclick = async (event) => {
			if (reopened) return;
			reopened = true;
			const channels = document.getElementById("channels");
			// Closed first: a button in it has the focus, which goes on to the chat.
			void dialog.hide();
			await user.opendm();
			if (channels && fromKeyboard(event)) focusMessageBox(channels, "composerClosedReason");
		};
		row.append(user.buildpfp(undefined, row), text, reopen);
		return row;
	};

	const seen = new Set<string>();
	let before: string | undefined;
	let loading = false;
	const load = async () => {
		if (loading) return;
		loading = true;
		const shown = list.childElementCount;
		status.textContent = I18n.loading();
		let next = "";
		let problem = "";
		// Only an empty page is the last one: a short one may have more after it.
		while (area.isConnected) {
			const res = await fetchClosedChats(localuser, PAGE_SIZE, before);
			const page: unknown = res?.ok
				? await res
						.clone()
						.json()
						.catch(() => null)
				: null;
			if (!Array.isArray(page)) {
				problem = await refusalText(res);
				next = I18n.tryAgain();
				break;
			}
			for (const chat of page.filter(isClosedChat)) {
				if (seen.has(chat.id)) continue;
				seen.add(chat.id);
				list.append(makeRow(chat));
			}
			const oldest = page.map((chat) => chat?.last_message_id).findLast(SnowFlake.isId);
			// A server that ignores `before` would send the same page for ever.
			if (!oldest || (before && BigInt(oldest) >= BigInt(before))) break;
			before = oldest;
			if (page.length >= PAGE_SIZE) {
				next = I18n.DMs.showMore();
				break;
			}
		}
		status.textContent = problem || (seen.size ? "" : I18n.DMs.noClosedChats());
		const hadFocus = document.activeElement === more;
		more.textContent = next;
		more.hidden = !next;
		if (hadFocus && !problem) {
			(list.children[shown]?.querySelector("button") ?? list).focus();
		}
		loading = false;
	};
	more.onclick = load;
	await load();
}
