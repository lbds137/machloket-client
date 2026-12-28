import {isolate, isolatedName} from "./utils/bidi.js";
import {Channel} from "./channel.js";
import {Localuser, MEMBER_LOOKUP_TIMEOUT_MS} from "./localuser.js";
import {Contextmenu} from "./contextmenu.js";
import {Role, RoleList} from "./role.js";
import {Member} from "./member.js";
import {Dialog, FormError, Options, Settings} from "./settings.js";
import {Permissions} from "./permissions.js";
import {SnowFlake} from "./snowflake.js";
import {
	channeljson,
	guildjson,
	memberjson,
	invitejson,
	rolesjson,
	emojipjson,
	extendedProperties,
	banObj,
	templateSkim,
	mute_config,
	GuildOverrides,
	commandJson,
	applicationJson,
	presencejson,
	welcomeScreen,
	stickerJson,
} from "./jsontypes.js";
import {User} from "./user.js";
import {I18n} from "./i18n.js";
import {Emoji} from "./emoji.js";
import {mountAutomodSettings} from "./automod.js";
import {webhookMenu} from "./webhooks.js";
import {createImg} from "./utils/utils.js";
import {onImgBroken} from "./utils/imgFallback.js";
import {guildInitials} from "./utils/initials.js";
import {Sticker} from "./sticker.js";
import {
	ArrayProgressive,
	ObjectProgressive,
	ProgessiveDecodeJSON,
	ProgressiveLoadError,
} from "./utils/progessiveLoad.js";
import {MarkDown} from "./markdown.js";
import {Command} from "./interactions/commands.js";
import {commandAllowedFor} from "./commandPermissions.js";
import {Hover} from "./hover.js";
import {ReportMenu} from "./reporting/report.js";
import {isInstanceFeatureEnabled} from "./utils/instanceConfig.js";
import {CDNParams} from "./utils/cdnParams.js";
import {assignableKey} from "./utils/assignableKey.js";
import {API_TIMEOUT_MS, apiFetch} from "./utils/apiFetch.js";
import {fetchRetryOnce} from "./utils/rateLimit.js";
import {normalizeVerificationLevel, serverReason} from "./utils/refusalText.js";
import {refusalText, showRefusal} from "./utils/showRefusal.js";
import {deriveHeaders} from "./utils/accountHeaders.js";
import {holdsInviteLink, inviteUrl, showNewInvite} from "./utils/inviteLink.js";
import {actAsButton, nameWithMentions} from "./utils/viewKeys.js";
/** Streams an API list endpoint's JSON array of objects, handing each over as it arrives.
 * Resolves null once the whole list arrived, else the line saying why it stopped: the server's
 * refusal, listUnreadable for a 200 that isn't an array of objects, or "offline" for a load that
 * died or stalled. The budget is per wait (the headers, each body chunk), not per list, so a long
 * list on a slow link still arrives whole. Items are checked to be objects, not checked against
 * T's fields. `onItem` is synchronous; a throw from it is a bug here, not the server's, so it
 * rejects instead of reading as a stopped load. */
export async function streamList<T extends object>(
	url: string,
	headers: RequestInit["headers"],
	onItem: (item: T) => void,
): Promise<string | null> {
	const stopped = (error: unknown) => {
		console.warn("machloket: list load stopped:", error);
		if (error instanceof SyntaxError) return I18n.listUnreadable();
		return refusalText(error instanceof ProgressiveLoadError ? error.response : undefined);
	};
	let list: unknown;
	try {
		list = await ProgessiveDecodeJSON<T[], RequestInit & {timeoutMs?: number}>(
			url,
			{headers, timeoutMs: 0},
			apiFetch,
			{idleTimeoutMs: API_TIMEOUT_MS},
		);
	} catch (error) {
		// A load that never produced a decoder closed itself in ProgessiveDecodeJSON.
		return stopped(error);
	}
	// A lone value closed itself too; an object still holds the response.
	if (list instanceof ObjectProgressive) list.prog.close();
	if (!(list instanceof ArrayProgressive)) return stopped(new SyntaxError("not a list"));
	const arr: ArrayProgressive<unknown, unknown[]> = list;
	try {
		for (;;) {
			let item: T;
			try {
				// The delimiter after the previous item is read here, not when that item was handed over,
				// so a finished item was already passed on before the stream's next bytes.
				if (!(await arr.more())) return null;
				const next = await arr.getNext();
				if (!(next instanceof ObjectProgressive)) return stopped(new SyntaxError("not an object"));
				item = (await next.getWhole()) as T;
			} catch (error) {
				return stopped(error);
			}
			onItem(item);
		}
	} finally {
		// Done, stopped or thrown out of, the response is finished with.
		arr.prog.close();
	}
}
/** The line a streamed list shows under itself when it stopped short (see streamList). */
function listFailureLine() {
	const line = document.createElement("p");
	line.setAttribute("role", "alert");
	line.hidden = true;
	return {
		line,
		show(text: string | null) {
			if (!text) return;
			line.textContent = text;
			line.hidden = false;
		},
	};
}
export async function makeInviteMenu(inviteMenu: Options, guild: Guild, url: string) {
	const invDiv = document.createElement("div");
	invDiv.classList.add("inviteGrid");
	const failure = listFailureLine();
	const createInviteHTML = (invite: invitejson) => {
		const div = document.createElement("div");
		div.classList.add("inviteCard");

		const code = document.createElement("span");
		code.classList.add("inviteCode");
		code.textContent = invite.code;

		const used = document.createElement("span");
		used.classList.add("inviteUsed");
		const maxTxt = invite.max_uses ? "/" + invite.max_uses : "";
		used.textContent = (invite.uses ?? 0) + maxTxt;

		// Discord's list shape has a `channel` object and no `channel_id`.
		const channelId = invite.channel?.id ?? invite.channel_id;
		const channel = guild.channels.find((_) => _.id == channelId);
		if (channel) {
			const ch = document.createElement("span");
			ch.classList.add("inviteChannel");
			ch.textContent = "#" + channel.name;
			div.append(ch);
		}

		div.append(code, used);

		div.onclick = () => {
			const opt = inviteMenu.addSubOptions(invite.code);

			opt.addMDText(new MarkDown(inviteUrl(invite.code, guild.info.wellknown), undefined));

			opt.addText(
				I18n.invite.used((invite.uses ?? 0) + (invite.max_uses ? "/" + invite.max_uses : "")),
			);
			if (invite.max_uses) opt.addText(I18n.invite.maxUses(invite.max_uses + ""));

			if (channel) {
				opt.addText(I18n.invite.forChannel(isolate(channel.name)));
			}

			if (invite.created_at) {
				opt.addText(
					I18n.invite.createdAt(new Date(invite.created_at).toLocaleDateString(I18n.locale)),
				);
			}

			let expires = I18n.invite.never();
			if (invite.expires_at) {
				expires = new Date(invite.expires_at).toLocaleDateString(I18n.locale);
			}
			opt.addText(I18n.invite.expires(expires));

			// A system or vanity invite has no inviter (the server leaves the field out).
			if (invite.inviter) {
				opt.addText(I18n.webhooks.createdBy());
				opt.addHTMLArea(new User(invite.inviter, guild.localuser).createWidget(guild));
			}

			opt.addButtonInput("", I18n.delete(), async () => {
				const res = await apiFetch(guild.info.api + "/invites/" + invite.code, {
					method: "DELETE",
					headers: guild.headers,
				}).catch(() => undefined);
				if (res?.ok) {
					invsArr = invsArr.filter((_) => _ !== invite);
					inviteMenu.returnFromSub();
					renderInvites(allShown);
				} else {
					await showRefusal(res);
				}
			});
		};

		return div;
	};
	let invsArr: invitejson[] = [];
	let allShown = false;
	const showAllBtn = document.createElement("button");
	showAllBtn.classList.add("sessionShowAll");

	async function loadArr() {
		const stopped = await streamList<invitejson>(url, guild.headers, (inv) => invsArr.push(inv));
		// A list cut short still shows the invites that arrived, above the line saying why.
		invsArr.sort(
			(a, b) =>
				(b.created_at ? +new Date(b.created_at) : 0) - (a.created_at ? +new Date(a.created_at) : 0),
		);
		renderInvites(false);
		failure.show(stopped);
	}

	function renderInvites(all: boolean) {
		allShown = all;
		invDiv.innerHTML = "";
		const toShow = all ? invsArr : invsArr.slice(0, 10);
		for (const inv of toShow) {
			invDiv.append(createInviteHTML(inv));
		}
		invDiv.style.display = invsArr.length ? "" : "none";
		showAllBtn.textContent = all ? "" : I18n.settings.showAll(" ( " + invsArr.length + " )");
		showAllBtn.style.display = !all && invsArr.length > 10 ? "" : "none";
	}

	void loadArr();
	inviteMenu.addHTMLArea(invDiv);
	inviteMenu.addHTMLArea(failure.line);
	showAllBtn.onclick = () => renderInvites(true);
	inviteMenu.addHTMLArea(showAllBtn);
}
/** The guild's ban list (streamed, 50 a page) for the Bans settings pane. */
export function makeBanList(banMenu: Options, guild: Guild): HTMLElement {
	const PAGE_SIZE = 50;
	const banDiv = document.createElement("div");
	const failure = listFailureLine();
	const createBanHTML = (ban: banObj) => {
		const div = document.createElement("div");
		div.classList.add("flexltr", "bandiv");
		let src: string;
		if (ban.user.avatar !== null) {
			src =
				`${guild.info.cdn}/avatars/${ban.user.id}/${ban.user.avatar}.png` +
				new CDNParams({expectedSize: 96});
		} else {
			const int = SnowFlake.defaultAvatarIndex(ban.user.id);
			src = `${guild.info.cdn}/embed/avatars/${int}.png`;
		}
		const img = createImg(src);
		img.classList.add("pfp");
		const divUserRes = document.createElement("div");
		divUserRes.classList.add("flexttb");

		const username = document.createElement("span");
		username.textContent = ban.user.username;

		divUserRes.append(username);
		if (ban.reason) {
			const reason = document.createElement("span");
			reason.innerText = ban.reason;
			divUserRes.append(I18n.guild.banReason(ban.reason));
		}
		div.append(img, divUserRes);
		div.onclick = async (_) => {
			const opt = banMenu.addSubOptions(ban.user.username);

			opt.addHTMLArea(img.cloneNode(true) as HTMLElement);
			opt.addText(ban.user.username);
			if (ban.reason) opt.addText(I18n.guild.banReason(ban.reason));
			//FIXME the API sends back the wrong response, so I don't have this info
			/*
			const moreInfo = (await (
				await fetch(guild.info.api + "/guilds/" + guild.id + "/bans/" + ban.user.id, {
					headers: guild.headers,
				})
			).json()) as addInfoBan;
			const userWhoBanned = await User.resolve(moreInfo.executor_id, guild.localuser);
			opt.addHTMLArea(userWhoBanned.createWidget(guild));
			//*/
			opt.addButtonInput("", I18n.user.unban(isolate(ban.user.username)), async () => {
				if (!(await guild.unban(ban.user.id))) return;
				bansArr = bansArr.filter((_) => _ !== ban);
				// Step back if unbanning emptied the last page (TASK-103).
				loadPage(Math.min(currentPage, Math.max(0, Math.ceil(bansArr.length / PAGE_SIZE) - 1)));
				banMenu.returnFromSub();
			});
		};
		return div;
	};
	let bansArr: banObj[] = [];
	let currentPage = 0;
	// How many of `currentPage`'s rows are already in `banDiv` (`drawRows` resumes from here).
	let drawn = 0;
	// Zero-delay timer batching streamed arrivals on `currentPage` into one `drawRows` call.
	let pendingDraw: ReturnType<typeof setTimeout> | undefined;
	function drawRows() {
		for (; drawn < PAGE_SIZE; drawn++) {
			const ban = bansArr[currentPage * PAGE_SIZE + drawn];
			if (!ban) break;
			banDiv.append(createBanHTML(ban));
		}
	}
	async function loadArr() {
		const stopped = await streamList<banObj>(
			guild.info.api + "/guilds/" + guild.id + "/bans",
			guild.headers,
			(ban) => {
				bansArr.push(ban);
				if (
					bansArr.length > currentPage * PAGE_SIZE &&
					bansArr.length <= (currentPage + 1) * PAGE_SIZE
				) {
					pendingDraw ??= setTimeout(() => {
						pendingDraw = undefined;
						drawRows();
					}, 0);
				}
				next.disabled = bansArr.length <= (currentPage + 1) * PAGE_SIZE;
			},
		);
		// A list cut short keeps the bans that arrived; the line under them says why. Any rows on
		// the current page still waiting on the draw timer go in first, so the line never shows above
		// an emptier list.
		clearTimeout(pendingDraw);
		pendingDraw = undefined;
		drawRows();
		failure.show(stopped);
	}
	function loadPage(page = 0) {
		currentPage = page;
		clearTimeout(pendingDraw);
		pendingDraw = undefined;
		banDiv.innerHTML = "";
		drawn = 0;
		drawRows();
		next.disabled = bansArr.length <= (currentPage + 1) * PAGE_SIZE;
		back.disabled = currentPage === 0;
	}

	const pageNav = document.createElement("div");
	const back = document.createElement("button");
	back.textContent = I18n.search.back();
	back.onclick = () => loadPage(currentPage - 1);

	const next = document.createElement("button");
	next.textContent = I18n.search.next();
	next.disabled = true;
	pageNav.append(back, next);
	banMenu.addHTMLArea(pageNav);
	next.onclick = () => loadPage(currentPage + 1);

	void loadArr();
	loadPage(currentPage);
	const list = document.createElement("div");
	list.append(banDiv, failure.line);
	return list;
}
/** One scope's command index: the fetch (shared while in flight) and, once it succeeded, its
 * commands for synchronous readers. */
type CommandIndexEntry = {
	promise: Promise<{apps: applicationJson[]; commands: Command[]}>;
	settled?: Command[];
	appOwners?: Map<string, string>;
};
/** Parses a sticker's `tags` field as an emoji only when it is an id, custom token, or known
 * system emoji — ignoring free-text tags from other clients so they don't render as raw text. */
export function stickerTagEmoji(tags: unknown, localuser: Localuser): Emoji | undefined {
	if (typeof tags !== "string") return undefined;
	const trimmed = tags.trim();
	if (!trimmed) return undefined;
	if (/^\d{10,30}$/.test(trimmed)) {
		return Emoji.getEmojiFromIDOrString(trimmed, localuser);
	}
	const custom = trimmed.match(/^<(a)?:\w+:(\d{10,30})>$/);
	if (custom?.[2]) {
		return new Emoji({name: trimmed, id: custom[2], animated: Boolean(custom[1])}, localuser);
	}
	for (const group of Emoji.emojis) {
		const hit = group.emojis.find((e) => e.emoji === trimmed || e.name === trimmed);
		if (hit) return Emoji.getEmojiFromIDOrString(hit.emoji, localuser);
	}
	return undefined;
}
class Guild extends SnowFlake {
	owner!: Localuser;
	headers!: Localuser["headers"];
	channels!: Channel[];
	properties!: guildjson["properties"];
	member_count!: number;
	roles!: Role[];
	roleids!: Map<string, Role>;
	prevchannel: Channel | undefined;
	banner: string | null = null;
	message_notifications!: number;
	headchannels!: Channel[];
	position!: number;
	parent_id!: string;
	member?: Member;
	/** Settles once `member` is resolved (or the resolve failed): deep-link boots await it
	 * before resolving the URL's channel, so permission checks see the viewer's member; the
	 * open guild's channel list redraws as it settles. The shell constructor (-1) keeps it
	 * resolved — nothing to wait for. */
	memberReady: Promise<void> = Promise.resolve();
	html!: HTMLElement;
	emojis: emojipjson[] = [];
	large!: boolean;
	stickers!: Sticker[];
	members = new Set<Member>();
	static contextmenu = new Contextmenu<Guild, undefined>("guild menu");
	static setupcontextmenu() {
		// A server's icon is drawn anew on icon updates or broken-image fallback; return focus to
		// the rebuilt .servericon while the guild stays in the rail.
		this.contextmenu.findRebuilt = (_, guild) =>
			guild.HTMLicon?.isConnected
				? (guild.HTMLicon.querySelector<HTMLElement>(".servericon") ?? undefined)
				: undefined;
		Guild.contextmenu.addButton(
			() => I18n.guild.markRead(),
			function (this: Guild) {
				this.markAsRead();
			},
		);

		Guild.contextmenu.addSeperator();

		Guild.contextmenu.addButton(
			() => I18n.guild.makeInvite(),
			function (this: Guild) {
				const d = new Dialog("");
				this.makeInviteMenu(d.options);
				d.show();
			},
			{
				enabled: function () {
					return this.member?.hasPermission("CREATE_INSTANT_INVITE") ?? false;
				},
				color: "blue",
			},
		);

		Guild.contextmenu.addButton(
			() => I18n.guild.notifications(),
			function (this: Guild) {
				this.setnotifcation();
			},
		);
		Guild.contextmenu.addButton(
			() => I18n.guild.mute(),
			function (this: Guild) {
				this.muteGuild();
			},
			{
				visible: function () {
					return !this.muted;
				},
			},
		);
		Guild.contextmenu.addButton(
			() => I18n.guild.unmute(),
			function (this: Guild) {
				this.unmuteGuild();
			},
			{
				visible: function () {
					return this.muted;
				},
			},
		);
		Guild.contextmenu.addSeperator();
		this.contextmenu.addButton(
			() => I18n.user.editServerProfile(),
			function () {
				this.member?.showEditProfile();
			},
			{
				visible: function () {
					return !!this.member;
				},
			},
		);
		Guild.contextmenu.addSeperator();

		Guild.contextmenu.addButton(
			() => I18n.guild.leave(),
			function (this: Guild) {
				this.confirmleave();
			},
			{
				visible: function (_) {
					return this.properties.owner_id !== this.localuser.user.id;
				},
				color: "red",
			},
		);

		Guild.contextmenu.addButton(
			() => I18n.guild.delete(),
			function (this: Guild) {
				this.confirmDelete();
			},
			{
				visible: function (_) {
					return this.properties.owner_id === this.localuser.user.id;
				},
				color: "red",
				icon: {
					css: "svg-delete",
				},
			},
		);

		Guild.contextmenu.addButton(
			() => I18n.guild.settings(),
			function (this: Guild) {
				this.generateSettings();
			},
			{
				visible: function () {
					return (
						this.member?.hasPermission("MANAGE_GUILD") ||
						this.member?.hasPermission("MANAGE_WEBHOOKS") ||
						this.member?.hasPermission("BAN_MEMBERS") ||
						this.member?.hasPermission("MANAGE_GUILD_EXPRESSIONS") ||
						this.member?.hasPermission("MANAGE_ROLES") ||
						false
					);
				},
				icon: {
					css: "svg-settings",
				},
			},
		);

		Guild.contextmenu.addButton(
			() => I18n.guild.admins(),
			function (this: Guild) {
				this.findAdmin();
			},
			{
				icon: {
					css: "svg-shield",
				},
			},
		);
		Guild.contextmenu.addSeperator();
		Guild.contextmenu.addButton(
			() => I18n.channel.createChannel(),
			function () {
				this.createchannels();
			},
			{
				visible: function () {
					return this.member?.hasPermission("MANAGE_CHANNELS") ?? false;
				},
			},
		);
		Guild.contextmenu.addButton(
			() => I18n.channel.createCatagory(),
			function () {
				this.createcategory();
			},
			{
				visible: function () {
					return this.member?.hasPermission("MANAGE_CHANNELS") ?? false;
				},
			},
		);

		Guild.contextmenu.addSeperator();
		Guild.contextmenu.addButton(
			() => I18n.guild.copyId(),
			function (this: Guild) {
				navigator.clipboard.writeText(this.id);
			},
		);
		Guild.contextmenu.addButton(
			() => I18n.guild.report(),
			async function () {
				const menu = await ReportMenu.makeReport("guild", this.localuser, {guild: this});
				menu?.spawnMenu();
			},
			{
				visible: function () {
					return this.properties.owner_id !== this.localuser.user.id;
				},
				color: "red",
			},
		);
		Guild.contextmenu.addButton(
			() => I18n.guild.copyInfo(),
			function (this: Guild) {
				navigator.clipboard.writeText(`${this.properties.name} (${this.id})`);
			},
		);
	}
	get muted() {
		return !!this.mute_config && new Date(this.mute_config.end_time).getTime() > Date.now();
	}
	resolveMember(user: User) {
		return Member.resolveMember(user, this);
	}
	getChannel(id: string) {
		return this.channels.find((_) => _.id === id);
	}
	recalcPrivate() {
		if (this !== this.localuser.lookingguild) return;
		this.localuser.channelfocus?.refreshComposerLock();
		this.localuser.channelfocus?.slowmode();
	}
	async findAdmin() {
		const menu = new Dialog(I18n.guild.admins());
		menu.options.addText(I18n.loading());
		menu.show();
		const countsRes = await apiFetch(this.info.api + `/guilds/${this.id}/roles/member-counts/`, {
			headers: this.headers,
		}).catch(() => undefined);
		const counts = countsRes?.ok
			? ((await countsRes
					.clone()
					.json()
					.catch(() => null)) as {[key: string]: number} | null)
			: null;
		if (
			!counts ||
			typeof counts !== "object" ||
			Array.isArray(counts) ||
			Object.values(counts).some((n) => typeof n !== "number")
		) {
			// Said in the menu itself, in place of "Loading": the user opened this list. Cloning
			// before json() leaves the body for refusalText when an OK answer isn't usable.
			menu.options.removeAll();
			menu.options.addText(await refusalText(countsRes));
			return;
		}
		const roles = new Set(
			Object.entries(counts)
				.map(([id, count]) => {
					return [this.roleids.get(id), count] as [Role, number];
				})
				//Just in case, this should never fire
				.filter((_) => _[0] !== undefined)
				//Filter out those who have too many users
				.filter((_) => _[1] > 1000)
				.map((_) => _[0]),
		);
		const everyone = this.roleids.get(this.id);
		if (everyone) roles.add(everyone);
		menu.options.removeAll();
		let owner = true;
		let perms = [
			"ADMINISTRATOR",
			"BAN_MEMBERS",
			"KICK_MEMBERS",
			"MANAGE_GUILD",
			"MANAGE_CHANNELS",
			"MODERATE_MEMBERS",
			"MANAGE_ROLES",
			"MANAGE_MESSAGES",
			"MANAGE_NICKNAMES",
			"MANAGE_WEBHOOKS",
			"MANAGE_EVENTS",
			"MANAGE_THREADS",
		].filter((_) => {
			for (const role of roles) {
				if (role.permissions.hasPermission(_, false)) {
					return false;
				}
			}
			return true;
		});

		menu.options.addButtonInput("", I18n.guild.adminMenu.changePerms(), () => {
			const d = new Dialog("", {noSubmit: false});
			const opt = d.options;
			opt
				.addCheckboxInput(
					I18n.guild.adminMenu.owner(),
					(b) => {
						owner = b;
						d.hide();
						queueMicrotask(() => loadResults());
					},
					{
						initState: owner,
					},
				)
				.watchForChange(() => opt.changed());
			for (const perm of Permissions.info().filter((_) => {
				for (const role of roles) {
					if (role.permissions.hasPermission(_.name, false)) {
						return false;
					}
				}
				return true;
			})) {
				opt.addHR();
				opt
					.addCheckboxInput(
						perm.readableName,
						(b) => {
							if (b) {
								perms.push(perm.name);
							} else {
								perms = perms.filter((_) => _ !== perm.name);
							}
						},
						{
							initState: perms.includes(perm.name),
						},
					)
					.watchForChange(() => opt.changed());
				opt.addText(perm.description);
			}
			d.show().style.width = "80%";
		});

		const retDiv = document.createElement("div");
		menu.options.addHTMLArea(retDiv);
		const loadResults = async () => {
			retDiv.textContent = I18n.guild.adminMenu.finding();
			let ids: string[][];
			try {
				ids = await Promise.all(
					this.roles
						.filter((_) => {
							for (const perm of perms) {
								if (_.permissions.hasPermission(perm, false)) {
									return true;
								}
							}
							return false;
						})
						.map(async (_) => {
							const res = await apiFetch(
								`${this.info.api}/guilds/${this.id}/roles/${_.id}/member-ids`,
								{
									headers: this.headers,
								},
							).catch(() => undefined);
							const list = res?.ok
								? ((await res
										.clone()
										.json()
										.catch(() => null)) as string[] | null)
								: null;
							// One role failing fails the listing: a partial list of admins would lie by
							// omission. Cloning before json() leaves the body for refusalText.
							if (!Array.isArray(list)) throw new Error(await refusalText(res));
							return list;
						}),
				);
			} catch (refusal) {
				// The thrown message is refusalText's whole line: no second requestFailed wrap.
				retDiv.textContent = (refusal as Error).message;
				return;
			}
			const results = new Set(ids.flat());
			if (owner) {
				results.add(this.properties.owner_id);
			}
			const members = (
				await Promise.all(
					[...results].map(async (_) => {
						try {
							const json = await this.localuser.resolvemember(_, this.id);
							return json ? await Member.new(json, this) : undefined;
						} catch (e) {
							console.error("[findAdmin]", e);
							return undefined;
						}
					}),
				)
			).filter((_) => _ !== undefined);
			members.sort((a, b) => {
				return a.name < b.name ? 1 : -1;
			});
			retDiv.innerHTML = "";
			retDiv.append(
				...members.map((memb) => {
					const div = document.createElement("div");
					div.classList.add("flexltr", "adminList");
					const name = document.createElement("b");
					name.textContent = memb.name;
					const nameBox = document.createElement("div");
					nameBox.classList.add("flexttb");

					const roles = document.createElement("div");
					roles.classList.add("flexltr");
					roles.append(
						...perms
							.filter((_) => memb.hasPermission(_, false))
							.map((perm) => {
								const span = document.createElement("span");
								//@ts-ignore
								span.textContent = I18n.permissions.readableNames[perm]();
								return span;
							}),
					);
					if (owner && memb.id === this.properties.owner_id) {
						const span = document.createElement("span");
						span.textContent = I18n.guild.adminMenu.ownName();
						roles.append(span);
					}

					nameBox.append(name, roles);

					const pfp = memb.user.buildpfp(memb, div);

					div.append(pfp, nameBox);

					memb.user.bind(div, this, undefined);
					return div;
				}),
			);
		};
		loadResults();
	}
	async searchMembers(limit: number, query: string): Promise<Member[]> {
		if (this.id !== "@me") {
			return new Promise<Member[]>((res) => {
				const nonce = Math.floor(Math.random() * 10 ** 8) + "";
				const ws = this.localuser.ws;
				// Disconnected: nothing to ask, so no match rather than a search that never answers.
				// Check typeof readyState === "number" so minimal test-stub sockets without it still send.
				if (!ws || (typeof ws.readyState === "number" && ws.readyState !== WebSocket.OPEN)) {
					res([]);
					return;
				}
				let settled = false;
				let timer: ReturnType<typeof setTimeout> | undefined;
				const finish = (members: Member[]) => {
					if (settled) return;
					settled = true;
					if (timer !== undefined) {
						clearTimeout(timer);
						timer = undefined;
					}
					res(members);
				};
				this.localuser.searchMap.set(
					nonce,
					async (e: {
						chunk_index: number;
						chunk_count: number;
						nonce: string;
						not_found?: string[];
						members?: memberjson[];
						presences: presencejson[];
					}) => {
						try {
							if (Array.isArray(e.members) && e.members.some(Boolean)) {
								const missingUsers = e.members.filter(
									(m) => m && !m.user && m.id && !this.localuser.userMap.has(m.id),
								);
								if (missingUsers.length) {
									await Promise.allSettled(
										missingUsers.map((thing) => this.localuser.getUser(thing.id)),
									);
								}
								finish(
									(
										await Promise.all(
											e.members.map(async (_) => {
												try {
													return await Member.new(_, this);
												} catch (err) {
													console.error("[searchMembers]", err);
													return undefined;
												}
											}),
										)
									).filter((_) => _ !== undefined),
								);
							} else {
								// No match answers with an empty chunk: the search is over.
								finish([]);
							}
						} catch (err) {
							console.error("[searchMembers]", err);
							finish([]);
						}
						return [];
					},
				);
				try {
					ws.send(
						JSON.stringify({
							op: 8,
							d: {
								guild_id: [this.id],
								query,
								limit,
								presences: true,
								nonce,
							},
						}),
					);
				} catch {
					this.localuser.searchMap.delete(nonce);
					finish([]);
					return;
				}
				if (!settled) {
					timer = setTimeout(() => {
						timer = undefined;
						this.localuser.searchMap.delete(nonce);
						finish([]);
					}, MEMBER_LOOKUP_TIMEOUT_MS);
				}
			});
		}
		return [];
	}
	/** The emoji fields `emj` maps onto a welcome-channel entry (undefined fields are absent;
	 * the wire drops them on serialize). */
	private entryEmoji(emj: Emoji | null | undefined): {emoji_id?: string; emoji_name?: string} {
		if (emj?.id) return {emoji_id: emj.id, emoji_name: emj.humanName};
		if (emj?.emoji) return {emoji_name: emj.emoji};
		return {};
	}
	private setEntryEmoji(
		obj: welcomeScreen["welcome_channels"][number],
		emj: Emoji | null | undefined,
	) {
		this.applyEntryFields(obj, this.entryEmoji(emj));
	}
	private applyEntryFields(
		obj: welcomeScreen["welcome_channels"][number],
		fields: {emoji_id?: string | null; emoji_name?: string | null},
	) {
		obj.emoji_id = fields.emoji_id;
		obj.emoji_name = fields.emoji_name;
	}
	/** The reverse of entryEmoji: an Emoji rendering a stored entry's fields (undefined →
	 * the empty slot). */
	private entryToEmoji(fields: {
		emoji_id?: string | null;
		emoji_name?: string | null;
	}): Emoji | undefined {
		if (fields.emoji_id) {
			return new Emoji(
				{
					id: fields.emoji_id,
					name: fields.emoji_name ?? "",
					animated: this.emojis.find((e) => e.id === fields.emoji_id)?.animated,
				},
				this,
			);
		}
		if (fields.emoji_name) {
			return new Emoji({name: fields.emoji_name, emoji: fields.emoji_name}, undefined);
		}
		return undefined;
	}
	async showWelcome() {
		const res = await apiFetch(this.info.api + "/guilds/" + this.id + "/welcome-screen", {
			headers: this.headers,
		}).catch(() => undefined);
		if (!res?.ok) {
			console.warn("welcome screen: could not load", res?.status);
			return;
		}
		this.welcomeScreen = (await res.json().catch(() => null)) ?? undefined;
		if (typeof this.welcomeScreen !== "object") this.welcomeScreen = undefined;
		if (this.welcomeScreen && !Array.isArray(this.welcomeScreen.welcome_channels)) {
			this.welcomeScreen.welcome_channels = [];
		}
		if (!this.welcomeScreen?.enabled) return;
		// Resolved up front: it gates the dialog (nothing resolvable → nothing to show) and
		// the row separators (only between rows that actually render).
		const resolvable = this.welcomeScreen.welcome_channels.reduce(
			(n, cha) => n + (this.getChannel(cha.channel_id) ? 1 : 0),
			0,
		);
		if (resolvable === 0) return;
		const dio = new Dialog(I18n.onboarding.title(isolate(this.properties.name)));
		const opt = dio.options;
		if (this.welcomeScreen.description) {
			// The Localuser owner is required: owner-less MarkDown silently drops
			// custom-emoji tokens (<:name:id>) from the text.
			opt.addMDText(new MarkDown(this.welcomeScreen.description, this.owner));
		}
		let i = 0;
		for (const cha of this.welcomeScreen.welcome_channels) {
			const channel = this.getChannel(cha.channel_id);
			if (!channel) continue;
			// Same mechanism as forum tags: emoji_id renders as the custom-emoji image
			// (animated when the guild's own emoji list says so, static for unknown ids),
			// a bare emoji_name as unicode text.
			if (cha.emoji_id) {
				const animated = this.emojis.find((e) => e.id === cha.emoji_id)?.animated;
				opt.addHTMLArea(
					new Emoji({id: cha.emoji_id, name: cha.emoji_name ?? "", animated}, this).getHTML(
						false,
						false,
					),
				);
			} else if (cha.emoji_name) {
				opt.addText(cha.emoji_name);
			}
			opt.addButtonInput("", channel.name, () => {
				dio.hide();
				this.localuser.showChannel(channel.id);
			});
			opt.addText(cha.description);
			i++;
			if (i !== resolvable) opt.addHTMLArea(document.createElement("hr"));
		}

		dio.show();
	}
	welcomeScreen?: welcomeScreen;
	/** Sends `body` to the welcome-screen endpoint, says why when refused, true when saved. */
	private async patchWelcomeScreen(body: unknown): Promise<{ok: boolean; screen?: welcomeScreen}> {
		const res = await apiFetch(this.info.api + "/guilds/" + this.id + "/welcome-screen", {
			method: "PATCH",
			headers: this.headers,
			body: JSON.stringify(body),
		}).catch(() => undefined);
		if (!res?.ok) {
			await showRefusal(res);
			return {ok: false};
		}
		const parsed: unknown = await res.json().catch(() => null);
		const screen =
			parsed &&
			typeof parsed === "object" &&
			!Array.isArray(parsed) &&
			typeof (parsed as {enabled?: unknown}).enabled === "boolean"
				? (parsed as welcomeScreen)
				: undefined;
		if (screen && !Array.isArray(screen.welcome_channels)) {
			screen.welcome_channels = [];
		}
		return {ok: true, screen};
	}
	private async saveWelcomeScreen(body: unknown): Promise<boolean> {
		return (await this.patchWelcomeScreen(body)).ok;
	}
	/** Saves the welcome screen as edited. A refused save puts its description and row descriptions
	 * back to `saved` and `savedRows`, so a later channel add, removal, or emoji pick doesn't send
	 * them; returns the description the server holds. */
	private async saveWelcomeEdits(
		screen: welcomeScreen,
		saved: string | null | undefined,
		savedRows: Map<string, string>,
	) {
		if (await this.saveWelcomeScreen(screen)) {
			for (const entry of screen.welcome_channels) {
				savedRows.set(entry.channel_id, entry.description);
			}
			return screen.description;
		}
		screen.description = saved;
		for (const entry of screen.welcome_channels) {
			if (savedRows.has(entry.channel_id)) {
				entry.description = savedRows.get(entry.channel_id)!;
			}
		}
		return saved;
	}
	generateSettings() {
		const settings = new Settings(I18n.guild.settingsFor(isolate(this.properties.name)));
		const sectionLabel = (path: string, fallback: string) => {
			try {
				return I18n.getTranslation(path);
			} catch {
				return fallback;
			}
		};
		settings.addSection(sectionLabel("settingsCategories.guild.general", "General"));
		const textChannels = this.channels.filter((e) => {
			//TODO there are almost certainly more types. is Voice valid?
			return new Set([0, 5]).has(e.type);
		});
		if (this.member?.hasPermission("MANAGE_GUILD")) {
			const overview = settings.addButton(I18n.guild.overview());
			// The next save builds on these, which can be before the server's own update arrives.
			const saved = (answer: Partial<Guild["properties"]>) => {
				if (typeof answer.system_channel_flags === "number")
					this.properties.system_channel_flags = answer.system_channel_flags;
				if (Array.isArray(answer.features)) this.properties.features = answer.features;
			};
			const form = overview.addForm("", saved, {
				headers: this.headers,
				traditionalSubmit: true,
				onlyChanged: true,
				fetchURL: this.info.api + "/guilds/" + this.id,
				api: this.info.api,
				method: "PATCH",
			});
			form.addTextInput(I18n.guild["name:"](), "name", {
				initText: this.properties.name,
			});

			form.addImageInput(I18n.guild["banner:"](), "banner", {
				clear: true,
				width: 96 * 3,
				initImg: this.banner
					? this.info.cdn +
						"/banners/" +
						this.id +
						"/" +
						this.banner +
						".png" +
						new CDNParams({expectedSize: 256})
					: "",
				objectFit: "cover",
			});

			form.addImageInput(I18n.guild["icon:"](), "icon", {
				clear: true,
				initImg: this.properties.icon
					? this.info.cdn +
						"/icons/" +
						this.id +
						"/" +
						this.properties.icon +
						".png" +
						new CDNParams({expectedSize: 256})
					: "",
			});

			const discoveryEnabled = isInstanceFeatureEnabled(
				this.localuser?.instanceConfig,
				"guild_discovery_enabled",
			);
			if (discoveryEnabled) {
				form.addImageInput(I18n.guild.splash(), "discovery_splash", {
					clear: true,
					initImg: this.properties.discovery_splash
						? `${this.info.cdn}/discovery-splashes/${this.id}/${this.properties.discovery_splash}.png` +
							new CDNParams({expectedSize: 256})
						: "",
					width: 96 * 2,
				});
			}

			form.addHR();

			// The last one is shown as "Invite only": neither of the others. The server's own
			// INVITES_DISABLED, which turns even invites off, is the checkbox below.
			const options =
				discoveryEnabled || this.properties.features.includes("DISCOVERABLE")
					? (["DISCOVERABLE", "COMMUNITY", "INVITES_DISABLED"] as const)
					: (["COMMUNITY", "INVITES_DISABLED"] as const);
			const defaultIndex = options.findIndex((_) => this.properties.features.includes(_));
			form.addSelect(
				I18n.guild.howJoin(),
				"features",
				options.map((_) => I18n.guild[_]()),
				{
					defaultIndex: defaultIndex == -1 ? options.length - 1 : defaultIndex,
				},
				options,
			);

			form.addCheckboxInput(I18n.guild.disableInvites(), "invDis", {
				initState: !!this.properties.features.includes("INVITES_DISABLED"),
			});

			form.addCheckboxInput(I18n.guild["sendrandomwelcome?"](), "s1", {
				initState: !(this.properties.system_channel_flags & 1),
			});
			form.addCheckboxInput(I18n.guild["stickWelcomeReact?"](), "s4", {
				initState: !(this.properties.system_channel_flags & 8),
			});
			form.addCheckboxInput(I18n.guild["boostMessage?"](), "s2", {
				initState: !(this.properties.system_channel_flags & 2),
			});
			form.addCheckboxInput(I18n.guild["helpTips?"](), "s3", {
				initState: !(this.properties.system_channel_flags & 4),
			});
			form.addPreprocessor((e: any, changed) => {
				// Only a switch that moved moves its bit (set = off); the others stay as they are
				// now, including any this form doesn't know.
				let flags = this.properties.system_channel_flags ?? 0;
				for (const [name, bit] of Object.entries({s1: 1, s2: 2, s3: 4, s4: 8})) {
					if (changed.has(name)) {
						flags = e[name] ? flags & ~bit : flags | bit;
						e.system_channel_flags = flags;
					}
					delete e[name];
				}
				const {invDis} = e;
				delete e.invDis;
				const newJoin = changed.has("features");
				if (!newJoin && !changed.has("invDis")) return;
				changed.add("features");
				const current = this.properties.features;
				const invitesOff = changed.has("invDis") ? invDis : current.includes("INVITES_DISABLED");
				let temp = [...current];
				if (newJoin) {
					temp = temp.filter((_) => !(options as readonly string[]).includes(_));
					temp.push(e.features);
					if (e.features === "DISCOVERABLE") temp.push("COMMUNITY");
				}
				temp = temp.filter((_) => _ !== "INVITES_DISABLED");
				if (invitesOff) temp.push("INVITES_DISABLED");
				if (temp.includes("COMMUNITY")) {
					if (!com) {
						this.addCommunity(settings, textChannels);
						com = true;
					}
				}
				e.features = temp;
			});

			form.addHR();
			form.addSelect(
				I18n.guild.defaultNoti(),
				"default_message_notifications",
				[I18n.guild.onlyMentions(), I18n.guild.all()],
				{
					defaultIndex: [1, 0].indexOf(this.properties.default_message_notifications),
					radio: true,
				},
				[1, 0],
			);
		}
		this.makeInviteMenu(settings.addButton(I18n.invite.inviteMaker()), textChannels);
		if (this.member?.hasPermission("MANAGE_GUILD")) {
			const inviteMenu = settings.addButton(I18n.guild.invites());
			makeInviteMenu(inviteMenu, this, this.info.api + `/guilds/${this.id}/invites`);
		}
		let com = false;
		if (this.properties.features.includes("COMMUNITY")) {
			if (this.member?.hasPermission("MANAGE_GUILD")) this.addCommunity(settings, textChannels);
			com = true;
		}
		settings.addSection(sectionLabel("settingsCategories.guild.roles", "Roles"));
		if (this.member?.hasPermission("MANAGE_ROLES")) {
			const s1 = settings.addButton(I18n.guild.roles(), {optName: "", fullWidth: true});
			const permlist: [Role, Permissions][] = [];
			for (const thing of this.roles) {
				permlist.push([thing, thing.permissions]);
			}
			s1.options.push(new RoleList(permlist, this, this.updateRolePermissions.bind(this), false));
		}
		settings.addSection(sectionLabel("settingsCategories.guild.moderation", "Moderation"));
		if (this.member?.hasPermission("MANAGE_GUILD")) {
			const verification = settings.addButton(I18n.guild.verification());
			const savedVerification = (answer: Partial<Guild["properties"]>) => {
				if (typeof answer.verification_level === "number")
					this.properties.verification_level = answer.verification_level;
			};
			const form = verification.addForm("", savedVerification, {
				headers: this.headers,
				traditionalSubmit: true,
				onlyChanged: true,
				fetchURL: this.info.api + "/guilds/" + this.id,
				api: this.info.api,
				method: "PATCH",
			});
			form.addText(I18n.guild.verificationExplain());
			form.addSelect(
				I18n.guild.verificationTitle(),
				"verification_level",
				[
					I18n.guild.verificationLevel0(),
					I18n.guild.verificationLevel1(),
					I18n.guild.verificationLevel2(),
					I18n.guild.verificationLevel3(),
				],
				{
					defaultIndex: normalizeVerificationLevel(this.properties.verification_level),
					radio: true,
				},
				[0, 1, 2, 3],
			);

			const automod = settings.addButton(I18n.automod.title(), {fullWidth: true});
			mountAutomodSettings(automod, this);
		}
		settings.addSection(sectionLabel("settingsCategories.guild.bans", "Bans"));
		if (this.member?.hasPermission("BAN_MEMBERS")) {
			const banMenu = settings.addButton(I18n.guild.bans(), {fullWidth: true});
			banMenu.addButtonInput("", I18n.guild.banId(), () => {
				const opt = banMenu.addSubOptions(I18n.guild.banId(), {noSubmit: true});
				const reason = opt.addTextInput(I18n.member["reason:"](), () => {});
				opt.addTextInput(I18n.guild.idSel(), async (id) => {
					const headers = deriveHeaders(this.headers, {
						extra: reason.value
							? {"x-audit-log-reason": encodeURIComponent(reason.value)}
							: undefined,
					});
					const ret = await apiFetch(`${this.info.api}/guilds/${this.id}/bans/${id}`, {
						method: "PUT",
						headers,
					}).catch(() => undefined);
					if (!ret?.ok) {
						await showRefusal(ret);
						return;
					}
					banMenu.returnFromSub();
				});
				opt.addButtonInput("", I18n.submit(), () => {
					opt.submit();
				});
			});
			banMenu.addHTMLArea(() => makeBanList(banMenu, this));
		}
		settings.addSection(sectionLabel("settingsCategories.guild.expressions", "Expressions"));
		if (this.member?.hasPermission("MANAGE_GUILD_EXPRESSIONS")) {
			const emoji = settings.addButton(I18n.emoji.title());
			emoji.addButtonInput("", I18n.emoji.upload(), () => {
				const popup = new Dialog(I18n.emoji.upload());
				const form = popup.options.addForm(
					"",
					() => {
						popup.hide();
					},
					{
						fetchURL: `${this.info.api}/guilds/${this.id}/emojis`,
						api: this.info.api,
						method: "POST",
						headers: this.headers,
					},
				);
				form.addFileInput(I18n.emoji["image:"](), "image", {required: true});
				form.addTextInput(I18n.emoji["name:"](), "name", {required: true});
				popup.show();
			});
			const containdiv = document.createElement("div");
			containdiv.classList.add("stickersDiv", "emojiGrid");
			// The rename box that's open, if any, and whether the grid changed while it was: a
			// redraw would take the box away and save what's typed so far. Someone else renaming
			// the same emoji doesn't close the box, unlike a sticker's form: a name is all it
			// holds, and only one you typed is sent.
			let renaming: {id: string; input: HTMLInputElement} | undefined;
			let outdated = false;
			const genDiv = () => {
				outdated = false;
				containdiv.innerHTML = "";
				for (const emjData of this.emojis) {
					const div = document.createElement("div");
					div.classList.add("emojiOption");
					const emojic = new Emoji(emjData, this);

					const img = emojic.getHTML(true);
					img.classList.add("emojiGridImg");
					div.append(img);

					const nameSpan = document.createElement("span");
					nameSpan.classList.add("emojiGridName");
					nameSpan.textContent = emjData.name;
					nameSpan.onclick = (e) => {
						e.stopPropagation();
						const input = document.createElement("input");
						input.type = "text";
						input.value = emjData.name;
						input.className = "emojiNameInput";
						nameSpan.replaceWith(input);
						renaming = {id: emjData.id as string, input};
						input.focus();
						input.select();
						const save = () => {
							renaming = undefined;
							const newName = input.value.trim();
							if (newName && newName !== emjData.name) {
								apiFetch(this.info.api + "/guilds/" + this.id + "/emojis/" + emjData.id, {
									method: "PATCH",
									headers: this.headers,
									body: JSON.stringify({name: newName}),
								})
									.catch(() => undefined)
									.then(async (res) => {
										if (res?.ok) {
											emjData.name = newName;
										} else {
											input.value = emjData.name;
											await showRefusal(res);
										}
									});
							}
							input.replaceWith(nameSpan);
							if (outdated) genDiv();
						};
						input.onblur = save;
						input.onkeydown = (ke) => {
							if (ke.key === "Enter") {
								ke.preventDefault();
								input.blur();
							}
							if (ke.key === "Escape") {
								ke.preventDefault();
								input.value = emjData.name;
								input.blur();
							}
						};
					};
					div.append(nameSpan);

					const del = document.createElement("span");
					del.classList.add("svgicon", "svg-x", "emojiGridDel");
					del.onclick = (e) => {
						e.stopPropagation();
						const diaolog = new Dialog("");
						diaolog.options.addTitle(I18n.emoji.confirmDel());
						const options = diaolog.options.addOptions("", {ltr: true});
						options.addButtonInput("", I18n.yes(), async () => {
							diaolog.hide();
							const res = await apiFetch(
								`${this.info.api}/guilds/${this.id}/emojis/${emjData.id}`,
								{
									method: "DELETE",
									headers: this.headers,
								},
							).catch(() => undefined);
							if (!res?.ok) {
								await showRefusal(res);
							}
						});
						options.addButtonInput("", I18n.no(), () => {
							diaolog.hide();
						});
						diaolog.show();
					};

					div.append(del);

					containdiv.append(div);
				}
			};
			this.onEmojiUpdate = () => {
				// Asked of the window, not the grid: the grid is off the page while another
				// settings page is open, and must be up to date when this one is opened again.
				if (!settings.html?.isConnected) {
					this.onEmojiUpdate = () => {};
					return;
				}
				if (renaming?.input.isConnected && this.emojis.some(({id}) => id === renaming?.id)) {
					outdated = true;
					return;
				}
				if (renaming) {
					renaming.input.onblur = null;
					renaming = undefined;
				}
				genDiv();
			};
			genDiv();
			emoji.addHTMLArea(containdiv);
		}
		if (this.member?.hasPermission("MANAGE_GUILD_EXPRESSIONS")) {
			const emoji = settings.addButton(I18n.sticker.title());
			emoji.addButtonInput("", I18n.sticker.upload(), () => {
				const popup = new Dialog(I18n.sticker.upload());
				const form = popup.options.addForm("", async () => {
					const body = new FormData();
					body.set("name", name.value);
					if (!filei.value) throw new FormError(filei, I18n.sticker.errFileMust());
					const file = filei.value.item(0);
					if (!file) throw new FormError(filei, I18n.sticker.errFileMust());
					body.set("file", file);
					if (!tags.value) throw new FormError(tags, I18n.sticker.errEmjMust());
					if (tags.value.id) {
						body.set("tags", tags.value.id);
					} else if (tags.value.emoji) {
						body.set("tags", tags.value.emoji);
					} else {
						throw new FormError(tags, I18n.sticker.errEmjMust());
					}
					const res = await apiFetch(this.info.api + "/guilds/" + this.id + "/stickers", {
						method: "POST",
						headers: deriveHeaders(this.headers, {json: false}),
						body,
						timeoutMs: 0,
					}).catch(() => undefined);
					if (res?.ok) {
						popup.hide();
					} else {
						// An error page from a proxy isn't JSON: the status says what happened then.
						const json = res ? await res.json().catch(() => null) : null;
						throw new FormError(
							filei,
							serverReason(json) ?? I18n.requestFailed(res ? "HTTP " + res.status : "offline"),
						);
					}
				});
				const filei = form.addFileInput(I18n.sticker.image(), "file", {required: true});
				const name = form.addTextInput(I18n.sticker.name(), "name", {required: true});
				const tags = form.addEmojiInput(I18n.sticker.tags(), "tags", this.localuser, {
					required: true,
				});
				popup.show();
			});
			const containdiv = document.createElement("div");
			containdiv.classList.add("stickersDiv");
			type OpenForm = {
				sticker: Sticker;
				form: ReturnType<Options["addSubForm"]>;
				/** Your own save went through. */
				saved?: boolean;
				/** Your own deletion, once asked for: whether it went through. */
				deletion?: Promise<boolean>;
			};
			// The sticker whose form was opened last; the form is still open while it's the sub-page.
			let editing: OpenForm | undefined;
			/** Says why a form closed, unless it was your own doing. */
			const sayClosed = async (open: OpenForm) => {
				const page = emoji.container.deref();
				// Leaving the page gave the form up already.
				if (!page?.isConnected) return;
				const showing = page.checkVisibility();
				const deleted = !this.stickers.some(({id}) => id === open.sticker.id);
				// Your own save or deletion can still be out: its answer tells whose doing this was.
				await open.form.idle();
				if (deleted ? await open.deletion : open.saved) return;
				if (!settings.html?.isConnected) return;
				const unsaved = open.form.hasEdits();
				// On a phone the list can cover the page, and then only lost edits matter.
				if (!showing && !unsaved) return;
				const [plain, withEdits] = deleted
					? [I18n.sticker.deletedElsewhere, I18n.sticker.deletedElsewhereUnsaved]
					: [I18n.sticker.changedElsewhere, I18n.sticker.changedElsewhereUnsaved];
				const message = (unsaved ? withEdits : plain)(isolate(open.sticker.name));
				new Dialog(message, {alert: true}).show();
			};
			const genDiv = () => {
				containdiv.innerHTML = "";
				for (const sticker of this.stickers) {
					const div = document.createElement("div");
					div.classList.add("flexttb", "stickerOption");

					const text = document.createElement("span");
					text.textContent = sticker.name;

					div.onclick = () => {
						const saved = (json: object) => {
							open.saved = true;
							// The save's own event came first and closed the form.
							if (emoji.subOptions !== form) return;
							const now = this.stickers.find(({id}) => id === sticker.id);
							// An answer without the sticker leaves the list to the save's event.
							if (now && "name" in json) {
								const {name, description, tags} = new Sticker(json as stickerJson, this);
								Object.assign(now, {name, description, tags});
								genDiv();
							}
							emoji.returnFromSub();
						};
						const form = emoji.addSubForm(emoji.name, saved, {
							fetchURL: this.info.api + "/guilds/" + this.id + "/stickers/" + sticker.id,
							api: this.info.api,
							method: "PATCH",
							headers: this.headers,
							traditionalSubmit: true,
						});
						const open: OpenForm = {sticker, form};
						editing = open;

						form.addHTMLArea(sticker.getHTML());
						form.addTextInput(I18n.sticker.name(), "name", {
							initText: sticker.name,
						});

						form.addMDInput(I18n.sticker.desc(), "description", {
							initText: sticker.description,
						});

						let initEmoji = stickerTagEmoji(sticker.tags, this.localuser);
						form.addEmojiInput(I18n.sticker.tags(), "tags", this.localuser, {
							initEmoji,
							required: false,
						});

						form.addButtonInput("", I18n.sticker.del(), () => {
							const diaolog = new Dialog("");
							diaolog.options.addTitle(I18n.sticker.confirmDel());
							const options = diaolog.options.addOptions("", {ltr: true});
							options.addButtonInput("", I18n.yes(), async () => {
								diaolog.hide();
								const request = apiFetch(
									`${this.info.api}/guilds/${this.id}/stickers/${sticker.id}`,
									{
										method: "DELETE",
										headers: this.headers,
									},
								).catch(() => undefined);
								open.deletion = request.then((res) => Boolean(res?.ok));
								const res = await request;
								if (!res?.ok) {
									await showRefusal(res);
								}
							});
							options.addButtonInput("", I18n.no(), () => {
								diaolog.hide();
							});
							diaolog.show();
						});
					};

					div.append(sticker.getHTML(), text);

					containdiv.append(div);
				}
			};
			this.onStickerUpdate = () => {
				// The window, not the list: see onEmojiUpdate. An open form hides the list too.
				if (!settings.html?.isConnected) {
					this.onStickerUpdate = () => {};
					return;
				}
				if (editing && emoji.subOptions === editing.form) {
					const {id, name, description, tags} = editing.sticker;
					const same = this.stickers.some(
						(s) =>
							s.id === id && s.name === name && s.description === description && s.tags === tags,
					);
					// Another sticker's change: only the list behind the open form is out of date. A
					// change to this one closes the form, as saving it would undo that change.
					if (same) {
						genDiv();
						return;
					}
					void sayClosed(editing);
					emoji.dropSaveBar();
				}
				emoji.returnFromSub();
				genDiv();
			};
			genDiv();
			emoji.addHTMLArea(containdiv);
		}
		settings.addSection(sectionLabel("settingsCategories.guild.community", "Community"));
		if (this.member?.hasPermission("MANAGE_GUILD")) {
			const onboard = settings.addButton(I18n.onboarding.name());
			let onboardNote: HTMLElement | undefined;
			const renderOnboard = () => {
				onboard.removeAll();
				onboardNote = undefined;
				if (this.welcomeScreen?.enabled) {
					const welcomeScreen = this.welcomeScreen;
					let savedDescription = welcomeScreen.description;
					const savedRows = new Map<string, string>();
					onboard.afterSubmit = async () => {
						savedDescription = await this.saveWelcomeEdits(
							welcomeScreen,
							savedDescription,
							savedRows,
						);
					};
					let disabling = false;
					onboard.addButtonInput("", I18n.onboarding.disable(), async () => {
						if (disabling) return;
						disabling = true;
						try {
							const result = await this.patchWelcomeScreen({enabled: false});
							if (result.ok) {
								this.welcomeScreen = result.screen ?? {...welcomeScreen, enabled: false};
								renderOnboard();
							}
						} finally {
							disabling = false;
						}
					});
					onboard.addButtonInput("", I18n.onboarding.addChannel(), () => {
						const d = new Dialog(I18n.onboarding.addChannel());
						const form = d.options.addForm("", async (o) => {
							const obj = o as {description: string; channel_id: string};
							const entry: welcomeScreen["welcome_channels"][number] = {
								channel_id: obj.channel_id,
								description: obj.description,
								...this.entryEmoji(emojiInput.value),
							};
							const welcome_channels = [...welcomeScreen.welcome_channels, entry];
							if (await this.saveWelcomeScreen({...welcomeScreen, welcome_channels})) {
								welcomeScreen.welcome_channels = welcome_channels;
								d.hide();
								welcome(entry);
							}
						});
						const channels = this.channels.filter((channel) => {
							if (channel.isThread()) return false;
							if (channel.type === 4) return false;
							if (welcomeScreen.welcome_channels.find((c) => c.channel_id === channel.id))
								return false;
							return true;
						});
						form.addSelect(
							I18n.onboarding.channel(),
							"channel_id",
							channels.map(({name}) => name),
							{},
							channels.map(({id}) => id),
						);
						form.addTextInput(I18n.onboarding.desc(), "description");
						// Mounted outside the form's field names on purpose: the collector
						// reduces a picked Emoji to one string, and the entry needs the
						// object's two fields (read from .value at submit).
						const emojiInput = d.options.addEmojiInput(
							I18n.onboarding.emoji(),
							() => {},
							this.localuser,
							// The rows' inputs take {clear: true}; an un-pick before submit must
							// be possible here too (entryEmoji(null) composes to bare fields).
							{clear: true},
						);
						d.show();
					});
					onboard.addMDInput(
						I18n.onboarding.desc(),
						(desc) => {
							welcomeScreen.description = desc;
						},
						{
							initText: welcomeScreen.description ?? "",
						},
					);
					const welcome = (obj: welcomeScreen["welcome_channels"][number]) => {
						savedRows.set(obj.channel_id, obj.description);
						const {channel_id, description} = obj;
						const opt = onboard.addOptions("");
						const channel = this.getChannel(channel_id);
						if (!channel) return;
						opt.addTitle(channel.name);
						// The row's emoji: rendered from the stored fields, replaced or cleared per
						// pick (clear fires with null). The input PATCHes immediately, so picks
						// must not raise the unsaved-changes bar. A refused PATCH reverts the
						// fields and the visible slot — the client shouldn't end up sure of a
						// state the server lacks, on either layer.
						const emojiInput = opt.addEmojiInput(
							I18n.onboarding.emoji(),
							() => {},
							this.localuser,
							{initEmoji: this.entryToEmoji(obj), clear: true, immediate: true},
						);
						// The last emoji the server accepted (the fetched values at first).
						// Refusals revert here, not to a pre-pick snapshot: with overlapping
						// picks a snapshot can name a state the server never held.
						const confirmed = {emoji_id: obj.emoji_id, emoji_name: obj.emoji_name};
						emojiInput.watchForChange((emj) => {
							this.setEntryEmoji(obj, emj);
							void this.saveWelcomeScreen({
								...welcomeScreen,
								welcome_channels: welcomeScreen.welcome_channels,
							}).then((ok) => {
								const wrote = this.entryEmoji(emj);
								if (ok) {
									confirmed.emoji_id = wrote.emoji_id;
									confirmed.emoji_name = wrote.emoji_name;
									return;
								}
								// Refused: revert only what THIS pick wrote (a later pick may
								// have landed — its own handler reverts it), back to the last
								// server-confirmed emoji.
								if (obj.emoji_id !== wrote.emoji_id || obj.emoji_name !== wrote.emoji_name) {
									return;
								}
								this.applyEntryFields(obj, confirmed);
								emojiInput.setEmoji(this.entryToEmoji(confirmed));
							});
						});
						opt.addTextInput(
							I18n.onboarding.desc(),
							(desc) => {
								obj.description = desc;
							},
							{initText: description},
						);
						let deleting = false;
						opt.addButtonInput("", I18n.onboarding.deleteChannel(), async () => {
							if (deleting) return;
							deleting = true;
							try {
								const welcome_channels = welcomeScreen.welcome_channels.filter(
									(entry) => entry.channel_id !== channel_id,
								);
								if (await this.saveWelcomeScreen({...welcomeScreen, welcome_channels})) {
									welcomeScreen.welcome_channels = welcome_channels;
									opt.removeAll();
								}
							} finally {
								deleting = false;
							}
						});
					};
					welcomeScreen.welcome_channels.forEach(welcome);
				} else {
					onboard.addButtonInput("", I18n.onboarding.enable(), () => {
						const d = new Dialog("");
						const form = d.options.addForm("", async (o) => {
							const obj = o as {description: string};
							const result = await this.patchWelcomeScreen({
								enabled: true,
								description: obj.description,
							});
							if (result.ok) {
								d.hide();
								if (result.screen) {
									this.welcomeScreen = result.screen;
									renderOnboard();
								} else {
									await genOnboard();
								}
							}
						});
						form.addTextInput(I18n.onboarding.desc(), "description", {
							initText: this.welcomeScreen?.description ?? "",
						});
						d.show();
					});
				}
			};
			const genOnboard = async () => {
				const res = await apiFetch(this.info.api + "/guilds/" + this.id + "/welcome-screen", {
					headers: this.headers,
				}).catch(() => undefined);
				if (!res?.ok) {
					// The section keeps its previous state; no rebuild from an answer we don't have.
					if (!onboardNote) {
						onboardNote = document.createElement("p");
						onboard.addHTMLArea(onboardNote);
					}
					onboardNote.textContent = await refusalText(res);
					return;
				}
				this.welcomeScreen = (await res.json().catch(() => null)) ?? undefined;
				if (typeof this.welcomeScreen !== "object" || Array.isArray(this.welcomeScreen)) {
					this.welcomeScreen = undefined;
				}
				if (this.welcomeScreen && !Array.isArray(this.welcomeScreen.welcome_channels)) {
					this.welcomeScreen.welcome_channels = [];
				}
				renderOnboard();
			};
			genOnboard();
		}
		if (
			this.member?.hasPermission("MANAGE_GUILD") &&
			isInstanceFeatureEnabled(this.localuser?.instanceConfig, "guild_widget_enabled")
		) {
			const widgetMenu = settings.addButton(I18n.widget());
			(async () => {
				const res = await apiFetch(this.info.api + "/guilds/" + this.id + "/widget", {
					headers: this.headers,
				}).catch(() => undefined);
				const cur = res?.ok
					? ((await res
							.clone()
							.json()
							.catch(() => null)) as {
							enabled: boolean;
							channel_id?: null | string;
						} | null)
					: null;
				if (typeof cur?.enabled !== "boolean") {
					// No form from an answer we don't have: a refused body once set the checkbox.
					// Cloning before json() leaves the body for refusalText.
					widgetMenu.addText(await refusalText(res));
					return;
				}
				const form = widgetMenu.addForm("", () => {}, {
					traditionalSubmit: true,
					fetchURL: this.info.api + "/guilds/" + this.id + "/widget",
					api: this.info.api,
					headers: this.headers,
					method: "PATCH",
					onlyChanged: true,
				});
				form.addCheckboxInput(I18n.widgetEnabled(), "enabled", {initState: cur.enabled});
				const channels = this.channels.filter((_) => _.type !== 4);
				form.addSelect(
					I18n.channel.name(),
					"channel_id",
					channels.map((_) => _.name),
					{
						defaultIndex: channels.findIndex((_) => _.id == cur.channel_id),
					},
					channels.map((_) => _.id),
				);
			})();
		}
		settings.addSection(sectionLabel("settingsCategories.guild.integrations", "Integrations"));
		if (this.member?.hasPermission("MANAGE_WEBHOOKS")) {
			const webhooks = settings.addButton(I18n.webhooks.base());
			webhookMenu(this, this.info.api + `/guilds/${this.id}/webhooks`, webhooks);
		}
		if (
			this.member?.hasPermission("MANAGE_GUILD") &&
			isInstanceFeatureEnabled(this.localuser?.instanceConfig, "templates_enabled")
		) {
			const template = settings.addButton(I18n.guild.templates());
			this.loadTemplates(template);
		}
		settings.show();
	}
	/** The Templates settings button's content: the guild's template list, newest first. */
	private async loadTemplates(template: Options) {
		template.addText(I18n.guild.templcateMetaDesc());
		const generateTemplateArea = (temp: templateSkim) => {
			const div = document.createElement("div");
			div.classList.add("flexltr", "templateMiniBox");
			const code = document.createElement("span");

			code.replaceChildren(temp.code + " (", isolatedName(temp.name), ")");

			const edit = document.createElement("button");
			edit.textContent = I18n.edit();
			edit.onclick = () => {
				const form = template.addSubForm(
					I18n.guild.editingTemplate(isolate(temp.name)),
					(tempy) => {
						const template = tempy as templateSkim;
						temp.name = template.name;
						temp.description = template.description;
					},
					{
						fetchURL: this.info.api + "/guilds/" + this.id + "/templates/" + temp.code,
						api: this.info.api,
						method: "PATCH",
						headers: this.headers,
					},
				);
				const search = new URLSearchParams([["instance", this.info.wellknown]]);
				form.addMDText(
					new MarkDown(
						I18n.guild.templateURL(
							window.location.origin + "/template/" + temp.code + "?" + search,
						),
						undefined,
					),
				);

				const name = form.addTextInput(I18n.guild.templateName(), "name", {
					initText: temp.name,
				});
				form.addMDInput(I18n.guild.templateDesc(), "description", {
					initText: temp.description ?? "",
				});
				// A deleted creator arrives with a null creator_id: no lookup, no created-by row.
				if (temp.creator_id) {
					User.resolve(temp.creator_id, this.localuser).then(
						(_) => {
							form.addText(I18n.guild.tempCreatedBy());
							form.addHTMLArea(_.createWidget(this));
						},
						// A failed lookup leaves the row out; the rest of the form is unaffected.
						() => undefined,
					);
				}
				form.addText(I18n.guild.tempUseCount((temp.usage_count || 0) + ""));
				form.addPreprocessor(() => {
					if (name.value.length < 2) {
						throw new FormError(name, I18n.guild.templateNameShort());
					}
				});
			};

			div.append(code, edit);
			template.addHTMLArea(div);
		};
		template.addButtonInput("", I18n.guild.createNewTemplate(), () => {
			const form = template.addSubForm(
				I18n.guild.createNewTemplate(),
				(code) => {
					template.returnFromSub();
					generateTemplateArea(code as templateSkim);
				},
				{
					fetchURL: this.info.api + "/guilds/" + this.id + "/templates",
					api: this.info.api,
					method: "POST",
					headers: this.headers,
				},
			);
			form.addText(I18n.guild.templcateMetaDesc());
			const name = form.addTextInput(I18n.guild.templateName(), "name");
			form.addMDInput(I18n.guild.templateDesc(), "description");
			form.addPreprocessor(() => {
				if (name.value.length < 2) {
					throw new FormError(name, I18n.guild.templateNameShort());
				}
			});
		});
		const res = await apiFetch(this.info.api + "/guilds/" + this.id + "/templates", {
			headers: this.headers,
		}).catch(() => undefined);
		const templates = (
			res?.ok
				? await res
						.clone()
						.json()
						.catch(() => undefined)
				: undefined
		) as templateSkim[] | undefined;
		if (!Array.isArray(templates)) {
			template.addText(await refusalText(res));
			return;
		}
		for (const temp of templates.reverse()) {
			generateTemplateArea(temp);
		}
	}
	onStickerUpdate = (_stickers: Sticker[]) => {};
	addCommunity(settings: Settings, textChannels: Channel[]) {
		const com = settings.addButton(I18n.guild.community()).addForm("", () => {}, {
			fetchURL: this.info.api + "/guilds/" + this.id,
			api: this.info.api,
			method: "PATCH",
			headers: this.headers,
			traditionalSubmit: true,
			onlyChanged: true,
		});
		{
			com.addMDInput(I18n.guild["description:"](), "description", {
				initText: this.properties.description ?? "",
			});
		}
		{
			// One that isn't in the list shows blank, not "none", so that "none" can be picked.
			const rules = this.properties.rules_channel_id;
			const defaultIndex = rules
				? textChannels.findIndex((_) => rules == _.id)
				: textChannels.length;
			com.addSelect(
				I18n.guild.ruleId(),
				"rules_channel_id",
				[...textChannels.map((_) => _.name), "none"],
				{
					defaultIndex,
				},
				[...textChannels.map((_) => _.id), null],
			);
		}
		{
			const sysmap = [null, ...textChannels.map((e) => e.id)];
			com.addSelect(
				I18n.guild["systemSelect:"](),
				"system_channel_id",
				[I18n.guild.noSystemChannel(), ...textChannels.map((e) => e.name)],
				{defaultIndex: sysmap.indexOf(this.properties.system_channel_id)},
				sysmap,
			);
		}
	}
	makeInviteMenu(options: Options, valid: void | Channel[]) {
		if (!valid) {
			valid = this.channels.filter((e) => {
				//TODO there are almost certainly more types. is Voice valid?
				return new Set([0, 5]).has(e.type);
			});
		}
		let channel = valid[0];
		const div = document.createElement("div");
		div.classList.add("invitediv");
		const text = document.createElement("span");
		text.classList.add("ellipsis");
		div.append(text);
		let uses = 0;
		let expires = 1800;
		const copycontainer = document.createElement("div");
		copycontainer.classList.add("copycontainer");
		const copy = document.createElement("span");
		copy.classList.add("copybutton", "svgicon", "svg-copy");
		copycontainer.append(copy);
		copycontainer.onclick = (_) => {
			if (holdsInviteLink(text)) {
				navigator.clipboard.writeText(text.textContent!);
			}
		};
		div.append(copycontainer);
		const update = () => {
			// No channel an invite can point at (no text channels): nothing to make.
			if (!channel) return;
			void showNewInvite(
				`${this.info.api}/channels/${channel.id}/invites`,
				this.headers,
				{max_age: expires, max_uses: uses},
				this.info.wellknown,
				text,
			);
		};

		options.addTitle(I18n.inviteOptions.title());
		const text2 = options.addText("");
		options
			.addSelect(
				I18n.invite["channel:"](),
				() => {},
				valid.map((e) => e.name),
			)
			.watchForChange((e) => {
				channel = valid[e];
				text2.setText(I18n.invite.subtext(isolate(channel.name), isolate(this.properties.name)));
			});

		options.addSelect(
			I18n.invite.expireAfter(),
			() => {},
			(["30m", "1h", "6h", "12h", "1d", "7d", "30d", "never"] as const).map((e) =>
				I18n.inviteOptions[e](),
			),
		).onchange = (e) => {
			expires = [1800, 3600, 21600, 43200, 86400, 604800, 2592000, 0][e];
		};

		const timeOptions = ["1", "5", "10", "25", "50", "100"].map((e) => I18n.inviteOptions.limit(e));
		timeOptions.unshift(I18n.inviteOptions.noLimit());
		options.addSelect(I18n.invite.expireAfter(), () => {}, timeOptions).onchange = (e) => {
			uses = [0, 1, 5, 10, 25, 50, 100][e];
		};

		options.addButtonInput("", I18n.invite.createInvite(), () => {
			update();
		});

		options.addHTMLArea(div);
	}
	roleUpdate: (role: Role, added: -1 | 0 | 1) => unknown = () => {};
	sortRoles() {
		this.roles.sort((a, b) => b.position - a.position);
	}
	async recalcRoles(previous?: Role[]): Promise<boolean> {
		let position = this.roles.length;
		const map = this.roles.map((_) => {
			position--;
			return {id: _.id, position};
		});
		const res = await apiFetch(this.info.api + "/guilds/" + this.id + "/roles", {
			method: "PATCH",
			body: JSON.stringify(map),
			headers: this.headers,
		}).catch(() => undefined);
		if (!res?.ok) {
			if (previous) this.roles = previous;
			await showRefusal(res);
			return false;
		}
		return true;
	}
	/** After roles change (all members', or one `member`'s): re-point drawn names at each member's
	 * current top coloured role, and regroup the member list by hoisted role if it's on screen. */
	redrawForRoles(member?: Member) {
		const names = `span[data-role-colour-guild="${this.id}"]`;
		if (member) {
			for (const span of document.querySelectorAll<HTMLElement>(
				`${names}[data-role-colour-member="${member.id}"]`,
			)) {
				member.bind(span);
			}
		} else {
			const byId = new Map<string, Member>();
			for (const thing of this.members) {
				byId.set(thing.id, thing);
			}
			for (const span of document.querySelectorAll<HTMLElement>(names)) {
				byId.get(span.dataset.roleColourMember ?? "")?.bind(span);
			}
		}
		if (this.localuser.lookingguild === this) {
			this.localuser.memberListQue();
		}
	}
	newRole(rolej: rolesjson) {
		const role = new Role(rolej, this);
		this.roles.push(role);
		this.roleids.set(role.id, role);
		this.sortRoles();
		this.roleUpdate(role, 1);
		this.redrawForRoles();
	}
	updateRole(rolej: rolesjson) {
		const role = this.roleids.get(rolej.id) as Role;
		role.newJson(rolej);
		// A role moved elsewhere (another admin's drag) takes its new rank: colours and the
		// member list read this order.
		this.sortRoles();
		this.roleUpdate(role, 0);
		this.recalcPrivate();
		this.redrawForRoles();
	}
	/** The request for your own membership ended without one, or READY left it out: opening the
	 * server asks again. */
	private ownMemberFailed = false;
	/** Settles, never rejecting, once this request for your own membership has ended; with no
	 * request (READY left the membership out), at once. */
	private async awaitOwnMember(request: Promise<Member | undefined> | undefined) {
		try {
			const member = await request;
			// Landed by the lookup already, unless it answered with a member it had.
			if (member) this.ownMemberLanded(member);
		} catch (e) {
			console.error("Member fetch failed", e);
		}
		this.ownMemberFailed = !this.member;
		if (request && this.ownMemberFailed) console.error("Member was unable to resolve");
	}
	/** Your own membership is here, from a lookup or from an event that carries it: what was
	 * drawn without it, with every channel invisible and none unread, is drawn again. */
	ownMemberLanded(member: Member) {
		if (this.member) return;
		this.member = member;
		this.ownMemberFailed = false;
		this.redrawChannelList();
		this.unreads();
		if (this.localuser.channelfocus?.guild === this) this.recalcPrivate();
		// Announced as a macrotask so every memberReady awaiter (microtasks, the
		// went-elsewhere decision in loadChannel included) has run first: an observer of
		// the event sees the decision made, not the landing mid-decision. Nothing in src/
		// listens yet; the e2e tier does (e2e/guild-open.spec.ts).
		setTimeout(
			() =>
				document.dispatchEvent(new CustomEvent("guildmemberready", {detail: {guildId: this.id}})),
			0,
		);
	}
	memberupdate(json: memberjson) {
		// Discord's (and the server's role and nick routes') payload names the member by its user.
		const id = json.id ?? json.user?.id;
		let member: undefined | Member = undefined;
		for (const thing of this.members) {
			if (thing.id === id) {
				member = thing;
				break;
			}
		}

		if (!member) {
			// Yours, still on its way or its request failed: this fills it in. With several waiting,
			// only the first to land draws the list, so each draws its own roles. That first one
			// draws it twice.
			if (id === this.localuser.user?.id) {
				Member.new(json, this)
					.then((mine) => mine && this.redrawForMember(mine))
					.catch((e) => console.error("Member update failed", e));
			}
			return;
		}
		member.update(json);
		this.redrawForMember(member);
	}
	/** After `member` was updated: redraws what shows their roles. */
	private redrawForMember(member: Member) {
		this.redrawForRoles(member);
		// Your own roles changed: redraw the open guild for them; another guild redraws when opened.
		if (member === this.member && this.localuser.lookingguild === this) {
			this.redrawChannelList();
		}
	}
	deleteRole(id: string) {
		const role = this.roleids.get(id);
		if (!role) return;
		this.roleids.delete(id);
		this.roles.splice(this.roles.indexOf(role), 1);
		this.roleUpdate(role, -1);
		this.recalcPrivate();
		this.redrawForRoles();
	}
	onEmojiUpdate = (_: emojipjson[]) => {};
	update(json: extendedProperties) {
		this.large = json.large;
		this.member_count = json.member_count;
		this.emojis = json.emojis || [];
		this.headers = this.owner.headers;
		this.welcomeScreen = json.welcome_screen;
		const iconChanged = this.properties.icon !== json.icon || this.properties.name !== json.name;
		// The payload is the whole guild object; its collections and relations have their own events and stores.
		const {
			emojis,
			roles,
			stickers,
			channels,
			members,
			threads,
			voice_states,
			presences,
			bans,
			invites,
			webhooks,
			owner,
			afk_channel,
			rules_channel,
			system_channel,
			public_updates_channel,
			widget_channel,
			template,
			...properties
		} = json as extendedProperties & Record<string, unknown>;
		for (const [key, value] of Object.entries(properties)) {
			if (assignableKey(this.properties, key))
				(this.properties as Record<string, unknown>)[key] = value;
		}
		// Spacebar sends an unset channel as an absent key, not null.
		for (const key of [
			"afk_channel_id",
			"system_channel_id",
			"rules_channel_id",
			"public_updates_channel_id",
		]) {
			if (!(key in json)) (this.properties as Record<string, unknown>)[key] = null;
		}
		const oldIcon = this.HTMLicon;
		if (iconChanged && oldIcon) {
			const focused = oldIcon.contains(document.activeElement);
			const divy = this.owner.makeGuildIcon(this);
			oldIcon.replaceWith(divy);
			if (this.owner.lookingguild === this) divy.classList.add("serveropen");
			this.unreads(divy);
			if (focused) divy.querySelector<HTMLElement>(".servericon")?.focus({preventScroll: true});
		}
		if (this.owner.lookingguild === this) {
			(document.getElementById("serverName") as HTMLElement).textContent = this.properties.name;
		}
		this.banner = json.banner;
	}
	/** `member` is your membership, or yourself to look it up; undefined when READY left it out. */
	constructor(
		json: guildjson | -1,
		owner: Localuser,
		member: memberjson | User | null | undefined,
	) {
		super(typeof json === "number" ? "@me" : json.id);
		this.owner = owner;
		this.perminfo ??= {channels: {}};
		this.headers = this.owner.headers;

		if (json === -1 || member === null) {
			return;
		}
		this.large = json.large;
		this.member_count = json.member_count;
		this.emojis = json.emojis || [];
		this.channels = [];
		if (json.properties) {
			this.properties = json.properties;
		}
		this.roles = [];
		this.roleids = new Map();
		this.banner = json.properties.banner;
		this.welcomeScreen = json.properties.welcome_screen;
		if (json.roles) {
			for (const roley of json.roles) {
				const roleh = new Role(roley, this);
				this.roles.push(roleh);
				this.roleids.set(roleh.id, roleh);
			}
		}

		this.message_notifications = 0;
		this.sortRoles();

		for (const thing of json.channels) {
			const temp = new Channel(thing, this);
			this.channels.push(temp);
			this.localuser.channelids.set(temp.id, temp);
		}

		this.headchannels = [];
		for (const thing of this.channels) {
			const parent = thing.resolveparent(this);
			if (!parent) {
				this.headchannels.push(thing);
			}
		}
		for (const thread of json.threads) {
			if (this.localuser.channelids.has(thread.id)) continue;
			const temp = new Channel(thread, this);
			this.localuser.channelids.set(temp.id, temp);
			temp.resolveparent(this);
		}
		this.prevchannel = this.localuser.channelids.get(this.perminfo.prevchannel);
		this.stickers = json.stickers.map((_) => new Sticker(_, this)) || [];

		// Last: a membership READY carries lands right here, and what that draws reads the
		// channels above.
		// A deep-link boot (the invite accept's landing, a bare /channels/:guildId URL)
		// resolves its URL while this member fetch is still in flight; without the member
		// every channel reads invisible and the boot parks in noChannel. loadChannel (and init()
		// before it) awaits this before picking a channel, so the channels are visible when it
		// looks at them. The fetch failure settles resolved with the member unset (the pick
		// then parks in noChannel, as before this field existed) — a rejection here would throw
		// out of its callers.
		this.memberReady = this.awaitOwnMember(
			member instanceof User
				? Member.resolveMember(member, this)
				: member && Member.new(member, this),
		);
	}
	private volatilePerminfo?: {channels: Record<string, any>; prevchannel?: string};
	get perminfo() {
		const guilds = this.localuser.perminfo.guilds;
		if (!assignableKey(guilds, this.id)) return (this.volatilePerminfo ??= {channels: {}});
		return guilds[this.id];
	}
	set perminfo(e) {
		const guilds = this.localuser.perminfo.guilds;
		if (!assignableKey(guilds, this.id)) {
			this.volatilePerminfo = e;
			return;
		}
		guilds[this.id] = e;
	}
	mute_config!: mute_config | null;
	notisetting(settings: GuildOverrides) {
		this.mute_config = settings.mute_config;
		this.message_notifications = settings.message_notifications;
		for (const override of settings.channel_overrides) {
			const channel = this.localuser.channelids.get(override.channel_id);
			if (!channel) continue;
			channel.handleUserOverrides(override);
		}
	}
	setnotifcation() {
		const options = (["all", "onlyMentions", "none"] as const).map((e) => I18n.guild[e](e));
		const notiselect = new Dialog("");
		const form = notiselect.options.addForm(
			"",
			(_, sent: any) => {
				notiselect.hide();
				this.message_notifications = sent.message_notifications;
			},
			{
				fetchURL: `${this.info.api}/users/@me/guilds/${this.id}/settings/`,
				api: this.info.api,
				method: "PATCH",
				headers: this.headers,
			},
		);
		form.addSelect(
			I18n.guild.selectnoti(),
			"message_notifications",
			options,
			{
				radio: true,
				defaultIndex: this.message_notifications,
			},
			[0, 1, 2],
		);
		notiselect.show();
	}
	/** Counts this guild's mute and unmute PATCHes, so a newer one cancels an older one's 429 retry. */
	private muteSeq?: number;
	/** While mute changes are in flight: the config the server last accepted (boxed: it may be
	 * null), so a refusal goes back to it rather than to an earlier unanswered change. */
	private acceptedMute?: {config: mute_config | null; inFlight: number};
	/** Sends a mute or unmute setting; if the latest change is refused, the guild goes back to
	 * the config the server holds. Call it before applying `mute_config` locally. */
	private async sendMuteConfig(muted: boolean, mute_config: mute_config, seq: number) {
		// With nothing in flight, the config shown is the server's (a gateway update may have set it).
		const accepted = (this.acceptedMute ??= {config: this.mute_config, inFlight: 0});
		accepted.inFlight++;
		const res = await fetchRetryOnce(
			`${this.info.api}/users/@me/guilds/${this.id}/settings`,
			{
				method: "PATCH",
				headers: this.headers,
				body: JSON.stringify({
					muted,
					mute_config,
				}),
			},
			{shouldRetry: () => seq === this.muteSeq},
		).catch(() => undefined);
		if (--accepted.inFlight === 0) this.acceptedMute = undefined;
		if (res?.ok) {
			accepted.config = mute_config;
		} else if (seq === this.muteSeq) {
			this.mute_config = accepted.config;
			this.showMuteState();
			await showRefusal(res);
		}
	}
	unmuteGuild() {
		const seq = (this.muteSeq = (this.muteSeq ?? 0) + 1);
		const mute_config = {
			selected_time_window: -1,
			end_time: 0,
		};
		const req = this.sendMuteConfig(false, mute_config, seq);
		this.mute_config = mute_config;
		this.showMuteState();
		return req;
	}
	muteGuild() {
		const dio = new Dialog(I18n.guild.mute());
		const opt = dio.options;
		let time = 1800;
		opt.addSelect(
			I18n.muteDuration(),
			() => {},
			(["30m", "1h", "6h", "12h", "1d", "7d", "30d", "never"] as const).map((e) =>
				I18n.inviteOptions[e](),
			),
		).onchange = (e) => {
			time = [1800, 3600, 21600, 43200, 86400, 604800, 2592000, 1 << 30][e];
		};
		opt.addButtonInput("", I18n.submit(), () => {
			const seq = (this.muteSeq = (this.muteSeq ?? 0) + 1);
			const mute_config = {
				selected_time_window: time,
				end_time: Math.floor(Date.now() + time * 1000),
			};
			const req = this.sendMuteConfig(true, mute_config, seq);
			this.mute_config = mute_config;
			this.showMuteState();
			dio.hide();
			return req;
		});
		dio.show();
	}
	private muteTimer?: ReturnType<typeof setTimeout>;
	/** Shows the pillar icon muted while the mute lasts, and unmuted once it runs out. */
	private showMuteState(div = this.html) {
		clearTimeout(this.muteTimer);
		if (!div) return;
		div.classList.toggle("muted", this.muted);
		if (!this.muted) return;
		const left = new Date(this.mute_config!.end_time).getTime() - Date.now();
		// A timer can't wait past 2^31-1 ms (~24.8 days): a longer mute checks again then.
		this.muteTimer = setTimeout(() => this.showMuteState(), Math.min(left, 2 ** 31 - 1));
	}
	confirmleave() {
		const full = new Dialog("");
		full.options.addTitle(I18n.guild.confirmLeave());
		const options = full.options.addOptions("", {ltr: true});
		options.addButtonInput("", I18n.guild.yesLeave(), async () => {
			const res = await this.leave();
			full.hide();
			if (!res?.ok) {
				await showRefusal(res);
			}
		});
		options.addButtonInput("", I18n.guild.noLeave(), () => {
			full.hide();
		});
		full.show();
	}
	async leave(): Promise<Response | undefined> {
		return apiFetch(this.info.api + "/users/@me/guilds/" + this.id, {
			method: "DELETE",
			headers: this.headers,
		}).catch(() => undefined);
	}
	/** Counts layout snapshots: only the newest drag's refusal may put the layout back. */
	private layoutSeq?: number;
	private reordersInFlight?: number;
	private reorderLost?: boolean;
	/** Redraws the open guild's channel list in place, for a change nobody here navigated for:
	 * loadGuild would also close an open search. */
	redrawChannelList() {
		if (this.localuser.lookingguild !== this) return;
		const list = document.getElementById("channels");
		if (!list) return;
		const scrollTop = list.scrollTop;
		list.replaceChildren(this.buildChannelList());
		list.scrollTop = scrollTop;
	}
	/** With nothing in flight, a refusal no snapshot could put back re-reads the server's layout. */
	private async settleReorders() {
		if (this.reordersInFlight || !this.reorderLost) return;
		this.reorderLost = false;
		await this.resyncChannels();
	}
	private async resyncChannels() {
		const seq = this.layoutSeq;
		const res = await apiFetch(this.info.api + "/guilds/" + this.id + "/channels", {
			headers: this.headers,
		}).catch(() => undefined);
		const channels: unknown = res?.ok ? await res.json().catch(() => undefined) : undefined;
		if (this.layoutSeq !== seq) {
			// A newer drag owns the layout, and its delta omits the lost move: read again once it settles.
			this.reorderLost = true;
			await this.settleReorders();
			return;
		}
		if (!Array.isArray(channels)) return;
		for (const json of channels as channeljson[]) {
			this.updateChannel(json);
		}
		this.redrawChannelList();
	}
	/** Records the channel list's arrangement; the returned function puts it back, unless a newer
	 * snapshot was taken since. Channels created since stay (at the end of their list), channels
	 * deleted since stay gone. */
	snapshotLayout(): () => boolean {
		const seq = (this.layoutSeq = (this.layoutSeq ?? 0) + 1);
		const headchannels = [...this.headchannels];
		const perChannel = this.channels.map((channel) => ({
			channel,
			parent: channel.parent,
			parent_id: channel.parent_id,
			move_id: channel.move_id,
			position: channel.position,
			children: [...channel.children],
		}));
		/** `saved`, less what's gone, then what `now` holds that `saved` didn't. */
		const merge = (saved: Channel[], now: Channel[], live: Set<Channel>, known: Set<Channel>) => [
			...saved.filter((c) => live.has(c)),
			...now.filter((c) => !known.has(c)),
		];
		return () => {
			if (seq !== this.layoutSeq) return false;
			const live = new Set(this.channels);
			const known = new Set(perChannel.map(({channel}) => channel));
			this.headchannels = merge(headchannels, this.headchannels, live, known);
			for (const entry of perChannel) {
				if (!live.has(entry.channel)) continue;
				entry.channel.parent = entry.parent;
				entry.channel.parent_id = entry.parent_id;
				entry.channel.move_id = entry.move_id;
				entry.channel.position = entry.position;
				entry.channel.children = merge(entry.children, entry.channel.children, live, known);
			}
			this.redrawChannelList();
			return true;
		};
	}
	async calculateReorder(movedId?: string, restore?: () => boolean | void) {
		let position = 0;
		type buildtype = {
			id: string;
			position: number | undefined;
			parent_id: string | undefined | null;
		}[];
		const build: buildtype = [];
		for (const thing of this.headchannels) {
			const thisthing: {
				id: string;
				position: number | undefined;
				parent_id: string | undefined;
			} = {id: thing.id, position: undefined, parent_id: undefined};
			if (thing.position != position) {
				thisthing.position = thing.position = position;
			}

			if (thing.move_id) {
				// A pending parent move is consumed by the next reorder pass even when
				// it already matches parent_id (the model keeps parent_id current):
				// leaving it set would resurrect it after a gateway move by someone else.
				if (thing.move_id !== thing.parent_id) {
					thing.parent_id = thing.move_id;
					thisthing.parent_id = thing.parent?.id;
				}
				thing.move_id = undefined;
			}
			if (thisthing.position !== undefined || thisthing.parent_id) {
				build.push(thisthing);
			}
			position++;
			if (thing.children.length > 0 && thing.type === 4) {
				let things: buildtype;
				[things, position] = thing.calculateReorder(position);
				for (const thing of things) {
					build.push(thing);
				}
			}
		}
		const find = build.find((_) => _.id === movedId);
		const channel = this.channels.find((_) => _.id === movedId);
		if (!find) {
			if (channel)
				build.push({
					id: channel.id,
					position: channel.position,
					parent_id: channel.parent?.id || null,
				});
		} else {
			if (channel) find.parent_id = channel.parent?.id || null;
		}
		if (build.length === 0) {
			return;
		}
		const serverbug = false;
		if (serverbug) {
			for (const thing of build) {
				fetch(this.info.api + "/guilds/" + this.id + "/channels", {
					method: "PATCH",
					headers: this.headers,
					body: JSON.stringify([thing]),
				});
			}
		} else {
			this.reordersInFlight = (this.reordersInFlight ?? 0) + 1;
			const res = await apiFetch(this.info.api + "/guilds/" + this.id + "/channels", {
				method: "PATCH",
				headers: this.headers,
				body: JSON.stringify(build),
			}).catch(() => undefined);
			this.reordersInFlight = (this.reordersInFlight ?? 0) - 1;
			if (!res?.ok && restore) {
				if (restore() === false) this.reorderLost = true;
				await showRefusal(res);
			}
			await this.settleReorders();
		}
	}
	get localuser() {
		return this.owner;
	}
	get info() {
		return this.owner.info;
	}
	sortchannels() {
		this.headchannels.sort((a, b) => {
			return a.position - b.position;
		});
	}
	/** The channels in the order the channel list shows them, a category's in its place
	 * instead of the category itself. */
	listedChannels(): Channel[] {
		this.sortchannels();
		return this.headchannels.flatMap((channel) => {
			if (channel.type !== 4) return [channel];
			channel.sortchildren();
			return channel.children;
		});
	}
	HTMLicon?: HTMLElement;
	static generateGuildIcon(
		guild: Guild | {id: string; name: string; icon: string | null; info: {cdn: string}},
		autoLink = true,
	) {
		const divy = document.createElement("div");
		divy.classList.add("servernoti");

		const noti = document.createElement("div");
		noti.classList.add("unread");
		divy.append(noti);
		if (guild instanceof Guild && autoLink) {
			guild.localuser.guildhtml.set(guild.id, divy);
			guild.html = divy;
		}
		let icon: string | null;
		if (guild instanceof Guild) {
			icon = guild.properties.icon;
		} else {
			icon = guild.icon;
		}
		const onclick =
			guild instanceof Guild
				? () => {
						guild.loadGuild();
						guild.loadChannel();
					}
				: null;
		const hover = new Hover(guild instanceof Guild ? guild.properties.name : "", {
			side: "right",
			weak: true,
		});
		// The initials rendering, shown when there is no icon and when the icon fails to load. It
		// carries no bindings: each caller binds it by its own rule (bind below).
		const blank = (): HTMLDivElement => {
			const div = document.createElement("div");
			let name: string;
			if (guild instanceof Guild) {
				name = guild.properties.name;
			} else {
				name = guild.name;
			}
			div.textContent = guildInitials(name);
			div.classList.add("blankserver", "servericon");
			return div;
		};
		const bind = (el: HTMLElement, g: Guild, name = g.properties.name) => {
			el.onclick = onclick;
			Guild.contextmenu.bindContextmenu(el, g, undefined);
			hover.addEvent(el, true);
			// Only in the server list: elsewhere what holds the icon opens the server. Not a real
			// button: Firefox won't start a drag on one, and dragging the icon moves the server.
			if (autoLink) actAsButton(el, true, name);
		};
		if (icon !== null) {
			const img = createImg(
				guild.info.cdn +
					"/icons/" +
					guild.id +
					"/" +
					icon +
					".png" +
					new CDNParams({expectedSize: 96}),
			);
			img.classList.add("pfp", "servericon");
			divy.appendChild(img);
			// A failed icon's fallback follows the icon's own binding rule.
			onImgBroken(img, () => {
				const fallback = blank();
				// The icon's name by now may count mentions.
				const name = img.getAttribute("aria-label") ?? undefined;
				if (guild instanceof Guild && autoLink) bind(fallback, guild, name);
				return fallback;
			});
			if (guild instanceof Guild && autoLink) bind(img, guild);
		} else {
			const div = blank();
			if (guild instanceof Guild) bind(div, guild);
			divy.appendChild(div);
		}
		return divy;
	}
	generateGuildIcon(autoLink = true) {
		return Guild.generateGuildIcon(this, autoLink);
	}
	confirmDelete() {
		const full = new Dialog("");
		full.options.addTitle(I18n.guild.confirmDelete(isolate(this.properties.name)));
		// Through the form, so a refusal shows; an owner with two-factor on also gives a code.
		const form = full.options.addForm("", () => full.hide(), {
			submitText: "",
			fetchURL: this.info.api + "/guilds/" + this.id + "/delete",
			api: this.info.api,
			method: "POST",
			headers: this.headers,
			mfaRetry: this.localuser.mfaRetry(),
		});
		// Keyed "": checked here, never sent.
		const txt = form.addTextInput(I18n.guild.serverName(), "");
		this.localuser.addOwnerCode(form);
		form.addPreprocessor(() => {
			if (txt.value !== this.properties.name) throw new FormError(txt, I18n.guild.nameNoMatch());
		});

		const options = form.addOptions("", {ltr: true});
		options.addButtonInput("", I18n.guild.yesDelete(), () => {
			void form.submit();
		});

		options.addButtonInput("", I18n.guild.noDelete(), () => {
			full.hide();
		});
		full.show();
	}
	/** Lifts the ban on `userId`; false (after saying why) when the server refused it. */
	async unban(userId: string): Promise<boolean> {
		const res = await apiFetch(this.info.api + "/guilds/" + this.id + "/bans/" + userId, {
			headers: this.headers,
			method: "DELETE",
		}).catch(() => undefined);
		if (!res?.ok) {
			await showRefusal(res);
			return false;
		}
		return true;
	}
	get mentions() {
		let mentions = 0;
		for (const thing of this.channels) {
			if (thing.visible) mentions += thing.mentions;
			else if (thing.mentions) console.warn("Hidden Channel has pings:", thing);
		}
		return mentions;
	}
	unreads(html?: HTMLElement | undefined) {
		if (html) {
			this.html = html;
		} else {
			html = this.html;
		}
		this.showMuteState();
		if (!html) {
			return;
		}
		let read = true;
		let mentions = this.mentions;
		for (const thing of this.channels) {
			if (thing.hasunreads && (!thing.isThread() || thing.owner)) {
				read = false;
				break;
			}
		}
		const noti = html.children[0];
		if (mentions !== 0) {
			noti.classList.add("pinged");
			noti.textContent = "" + mentions;
		} else {
			noti.textContent = "";
			noti.classList.remove("pinged");
		}
		html.querySelector(".servericon")?.setAttribute("aria-label", this.iconLabel(mentions));
		if (read) {
			noti.classList.remove("notiunread");
		} else {
			noti.classList.add("notiunread");
		}
	}
	/** What the server list calls its icon, with the number on it. */
	protected iconLabel(mentions: number) {
		return nameWithMentions(this.properties.name, mentions);
	}
	/** The thread, asked for if this session hasn't loaded it: the gateway lists only active ones.
	 * Undefined when it's gone, not visible or didn't answer. */
	async loadThread(
		threadId: string,
		options?: {timeoutMs: number; shouldRetry: () => boolean},
	): Promise<Channel | undefined> {
		const known = this.localuser.channelids.get(threadId);
		if (known) return known;
		const res = await fetchRetryOnce(
			this.info.api + "/channels/" + threadId,
			{headers: this.headers},
			options,
		).catch(() => undefined);
		const channelJson: channeljson | undefined = res?.ok
			? await res.json().catch(() => undefined)
			: undefined;
		// Someone else may have loaded it meanwhile: a second one would sit in the parent twice.
		const meanwhile = this.localuser.channelids.get(threadId);
		if (meanwhile) return meanwhile;
		if (channelJson?.id !== threadId) return;
		const channel = new Channel(channelJson, this);
		channel.resolveparent(this);
		return channel;
	}
	async goToThread(threadId: string) {
		if (!this.localuser.channelids.has(threadId)) {
			const channel = await this.loadThread(threadId);
			if (!channel) {
				// Gone or not visible: the default channel, and no wait for one that won't come.
				await this.loadChannel();
				return;
			}
			const par = this.localuser.channelids.get(channel.parent_id as string);
			par?.createguildHTML();
		}
		// Awaited so loadChannel's caller sees the thread focused when it returns.
		await this.localuser.goToChannel(threadId);
	}
	/** Sorts and builds the channel list for #channels. The refused-drag restore swaps this in
	 * directly: it must not touch the search panel or anything outside #channels. */
	buildChannelList(): HTMLElement {
		this.sortchannels();
		const build = document.createElement("div");

		for (const thing of this.headchannels) {
			build.appendChild(thing.createguildHTML());
		}
		return build;
	}
	getHTML() {
		const sideContainDiv = document.getElementById("sideContainDiv");
		if (sideContainDiv) {
			sideContainDiv.classList.remove("searchDiv");
			sideContainDiv.classList.remove("hideSearchDiv");
		}
		const searchBox = document.getElementById("searchBox");
		if (searchBox) searchBox.textContent = "";

		return this.buildChannelList();
	}
	isAdmin() {
		return this.member?.isAdmin() ?? false;
	}
	async markAsRead() {
		const build: {
			read_states: {
				channel_id: string;
				message_id: string | null | undefined;
				read_state_type: number;
			}[];
		} = {read_states: []};
		const seen = new Set<string>();
		const targets: Channel[] = [];
		for (const c of this.channels) {
			if (!seen.has(c.id)) {
				seen.add(c.id);
				targets.push(c);
			}
			for (const child of c.children ?? []) {
				if (!seen.has(child.id)) {
					seen.add(child.id);
					targets.push(child);
				}
			}
		}
		for (const thing of targets) {
			if (thing.hasunreads) {
				build.read_states.push({
					channel_id: thing.id,
					message_id: thing.trueLastMessageid,
					read_state_type: 0,
				});
				thing.lastreadmessageid = thing.trueLastMessageid;
				if (!thing.myhtml) continue;
				thing.myhtml.classList.remove("cunread");
			}
		}
		this.unreads();
		const acked = targets.filter((c) => build.read_states.some((s) => s.channel_id === c.id));
		const sent = new Map(acked.map((c) => [c, c.lastreadmessageid]));
		fetchRetryOnce(
			this.info.api + "/read-states/ack-bulk",
			{method: "POST", headers: this.headers, body: JSON.stringify(build)},
			// A retry after any of these channels was read further would move it back. Deliberately
			// all-or-nothing: one advanced channel drops the whole batch, and the dropped acks heal
			// from the server's own unread state on the next sync.
			{shouldRetry: () => acked.every((c) => c.lastreadmessageid === sent.get(c))},
		).catch(() => {}); // bookkeeping: nothing reacts to a failed ack
	}
	hasRole(r: Role | string) {
		if (r instanceof Role) {
			r = r.id;
		}
		return this.member?.hasRole(r) ?? false;
	}
	async loadChannel(ID?: string | undefined | null, addstate = true, message?: string) {
		if (this.id !== "@me" && !this.member) {
			// Every channel reads invisible until the viewer's member lands (a server just joined,
			// a click soon after load; explicit-ID opens — a notification click, a goto — wait
			// here too): picking now would park in noChannel. If the user went elsewhere
			// meanwhile, what they opened stands.
			const looking = this.localuser.lookingguild;
			const focus = this.localuser.channelfocus;
			// Until the pick replaces the pane, the old channel's composer is still live: stand
			// it down and show the skeleton, so nothing sends into the channel being left.
			this.standDownComposer();
			const loading = document.getElementById("loadingdiv") as HTMLDivElement;
			loading.classList.add("loading");
			if (this.ownMemberFailed) {
				this.ownMemberFailed = false;
				this.memberReady = this.awaitOwnMember(Member.askAgain(this.localuser.user, this));
			}
			await this.memberReady;
			if (this.localuser.lookingguild !== looking || this.localuser.channelfocus !== focus) {
				// The pick that went elsewhere owns the screen now: its own build chain (or
				// noChannel) manages the skeleton class from here — nothing to undo.
				return;
			}
		}
		if (ID) {
			const channel = this.localuser.channelids.get(ID);
			if (channel) {
				await channel.getHTML(addstate, undefined, message);
				return;
			} else {
				await this.goToThread(ID);
				return;
			}
		}
		if (this.prevchannel && ID !== null && this.prevchannel.visible) {
			await this.prevchannel.getHTML(addstate, undefined, message);
			return;
		}
		if (this.id !== "@me") {
			for (const thing of this.channels) {
				if (thing.type !== 4 && thing.visible) {
					await thing.getHTML(addstate, undefined, message);
					return;
				}
			}
		}
		this.removePrevChannel();
		this.noChannel(addstate);
	}
	removePrevChannel() {
		this.localuser.clearChannelFocus();
		if (this !== this.localuser.lookingguild) {
			this.loadGuild();
		}
		this.prevchannel = undefined;
		Channel.clearScrollWrapLeaks();
		this.standDownComposer();
		(document.getElementById("sideDiv") as HTMLElement).innerHTML = "";
	}

	/** The composer's stand-down: a channel being left — or one not yet open while a guild's
	 * member lands — must not take input (typing would send there). The next channel build
	 * re-enables what the new channel allows. */
	standDownComposer() {
		const replybox = document.getElementById("replybox") as HTMLElement;
		const typebox = document.getElementById("typebox") as HTMLDivElement;
		replybox.classList.add("hideReplyBox");
		typebox.classList.remove("typeboxreplying");
		typebox.contentEditable = "false";
		(document.getElementById("upload") as HTMLElement).style.visibility = "hidden";
		(document.getElementById("typediv") as HTMLElement).style.visibility = "hidden";
	}
	noChannel(addstate: boolean) {
		for (const c of this.channels) {
			if (c.visible) {
				this.loadChannel(c.id, addstate);
				return;
			}
		}
		if (addstate) {
			history.pushState([this.id, undefined], "", "/channels/" + this.id);
		}
		this.localuser.pageTitle(I18n.guild.emptytitle());
		const channelTopic = document.getElementById("channelTopic") as HTMLSpanElement;
		channelTopic.setAttribute("hidden", "");

		const loading = document.getElementById("loadingdiv") as HTMLDivElement;
		loading.classList.remove("loading");
		this.localuser.getSidePannel();

		const messages = document.getElementById("scrollWrap") as HTMLDivElement;
		Channel.clearScrollWrapLeaks();
		for (const thing of Array.from(messages.getElementsByClassName("messagecontainer"))) {
			thing.remove();
		}
		const h1 = document.createElement("h1");
		h1.classList.add("messagecontainer");
		h1.textContent = I18n.guild.emptytext();
		messages.append(h1);
	}
	loadGuild() {
		this.localuser.loadGuild(this.id);
	}
	updateChannel(json: channeljson) {
		const channel = this.localuser.channelids.get(json.id);
		if (channel) {
			const parent = channel.parent;
			channel.updateChannel(json);
			this.channels = this.channels.sort((a, b) => a.position - b.position);
			// Moved between categories, or to or from the top level: out of the old list, into the
			// new one (deleting a category moves each child to the top level first).
			if (parent !== channel.parent) {
				if (parent) parent.children = parent.children.filter((_) => _ !== channel);
				else this.headchannels = this.headchannels.filter((_) => _ !== channel);
				if (!channel.resolveparent()) this.headchannels.push(channel);
			}

			for (const channel of this.channels) {
				channel.children = channel.children.sort((a, b) => a.position - b.position);
			}
			this.sortchannels();
		} else if (json.thread_metadata?.archived === false) {
			// An open post not known here: most likely an archived one not read yet, now reopened.
			// The server's archived list, the only other way to it, doesn't hold it.
			const forum = this.localuser.channelids.get(json.parent_id ?? "");
			if (forum?.isForum() && !forum.wasDeleted(json.id)) this.createChannelpac(json);
		}
	}
	createChannelpac(json: channeljson, opts?: {fromSync?: boolean}) {
		const thischannel = new Channel(json, this);
		this.localuser.channelids.set(json.id, thischannel);
		this.channels.push(thischannel);
		thischannel.resolveparent(this);
		// Threads belong under a parent channel, never at the top level of the channel list.
		if (!thischannel.parent && !thischannel.isThread()) {
			this.headchannels.push(thischannel);
		}
		// A live THREAD_CREATE without `newly_created` may be a reopened archived post, so nudge the
		// forum's archive offset. Threads introduced by THREAD_LIST_SYNC are already-active threads
		// from a newly visible channel, not reopened archive entries.
		if (!json.newly_created && !opts?.fromSync) thischannel.parent?.archivedPostLeft(false);
		// A channel someone else created is not a reorder: sortchannels keeps the top level in
		// server-position order without writing positions back (calculateReorder PATCHes).
		// A category sorts its own when it is drawn; threads keep their arrival order, having no
		// distinct server position.
		this.sortchannels();
		return thischannel;
	}
	goToChannelDelay(id: string) {
		// Waits for it if the gateway hasn't announced it yet.
		this.localuser.showChannel(id).catch(console.error);
	}
	createchannels(
		func: (name: string, type: number) => Promise<boolean> = this.createChannel.bind(this),
	) {
		const voiceEnabled = isInstanceFeatureEnabled(this.localuser?.instanceConfig, "voice_enabled");
		const keys = voiceEnabled
			? (["text", "announcement", "voice", "forum"] as const)
			: (["text", "announcement", "forum"] as const);
		const types = voiceEnabled ? [0, 5, 2, 15] : [0, 5, 15];
		const options = keys.map((e) => I18n.channel[e]());

		const channelselect = new Dialog("");
		const form = channelselect.options.addForm("", async (e: any) => {
			if (await func(e.name, e.type)) {
				channelselect.hide();
			}
		});

		form.addSelect(I18n.channel.selectType(), "type", options, {radio: true}, types);
		form.addTextInput(I18n.channel.selectName(), "name", {spaceReplace: "_"});
		channelselect.show();
	}
	createcategory() {
		const category = 4;
		const channelselect = new Dialog("");
		const options = channelselect.options;
		const form = options.addForm("", async (e: any) => {
			if (await this.createChannel(e.name, category)) {
				channelselect.hide();
			}
		});
		form.addTextInput(I18n.channel.selectCatName(), "name");
		channelselect.show();
	}
	/** Removes channels from the guild's lookup maps and lists in one pass without recording
	 * forum tombstones. Shared by `delChannel` and `Localuser.syncThreadList`. */
	detachChannels(channels: Iterable<Channel>): Set<Channel> {
		const removed = new Set(channels);
		const touchedParents = new Set<Channel>();
		if (removed.size === 0) return touchedParents;
		for (const channel of removed) {
			this.localuser.channelids.delete(channel.id);
			if (channel.parent) touchedParents.add(channel.parent);
			if (channel === this.prevchannel) this.prevchannel = undefined;
		}
		// Preserve the `this.headchannels === this.channels` alias used by `Direct`.
		const sameList = this.headchannels === this.channels;
		this.channels = this.channels.filter((c) => !removed.has(c));
		this.headchannels = sameList ? this.channels : this.headchannels.filter((c) => !removed.has(c));
		for (const parent of touchedParents) {
			parent.children = parent.children.filter((c) => !removed.has(c));
		}
		return touchedParents;
	}
	delChannel(json: channeljson) {
		const channel = this.localuser.channelids.get(json.id);
		const forum = channel?.parent ?? this.localuser.channelids.get(json.parent_id ?? "");
		forum?.postDeleted(json.id, channel);
		if (!channel) return;
		this.detachChannels([channel]);
	}
	async createChannel(name: string, type: number): Promise<boolean> {
		const res = await apiFetch(this.info.api + "/guilds/" + this.id + "/channels", {
			method: "POST",
			headers: this.headers,
			body: JSON.stringify({name, type}),
		}).catch(() => undefined);
		if (!res?.ok) {
			await showRefusal(res);
			return false;
		}
		const body = await res
			.clone()
			.json()
			.catch(() => null);
		if (typeof body?.id !== "string") {
			await showRefusal(res);
			return false;
		}
		this.goToChannelDelay(body.id);
		return true;
	}
	async updateRolePermissions(id: string, perms: Permissions): Promise<boolean> {
		// The editor keeps mutating `perms` (another role opened mid-save); keep what was sent.
		const {allow, deny} = perms;
		const role = this.roleids.get(id);
		if (!role) {
			// Nothing was sent, so the caller must revert rather than record the bits as accepted.
			return false;
		}
		const before = {allow: role.permissions.allow, deny: role.permissions.deny};
		// Only the permissions: re-sending the rest would send the icon's hash where the server
		// takes an upload.
		const res = await apiFetch(this.info.api + "/guilds/" + this.id + "/roles/" + role.id, {
			method: "PATCH",
			headers: this.headers,
			body: JSON.stringify({permissions: allow.toString()}),
		}).catch(() => undefined);
		if (!res?.ok) {
			new Dialog(await refusalText(res)).show();
			return false;
		}
		role.permissions.accept(before, {allow, deny});
		return true;
	}
	/** The apps behind the latest command list asked for (the popup's icons and app names). */
	apps?: applicationJson[];
	/** Command indexes by scope: "" is the guild's own; in "@me" each DM channel has its own,
	 * since each DM has its own bot set. A fetch in flight is shared; a failed one is dropped
	 * so the next ask retries instead of serving "no commands" for the session. */
	private commandIndexes?: Map<string, CommandIndexEntry>;
	private commandIndex(channelId?: string) {
		const scope = this.id === "@me" ? (channelId ?? "") : "";
		this.commandIndexes ??= new Map();
		const indexes = this.commandIndexes;
		let entry = indexes.get(scope);
		if (!entry) {
			const fetched = this.getCommandsFetch(this.id === "@me" ? channelId : undefined);
			const made: CommandIndexEntry = {
				promise: fetched.then(
					({ok, apps, commands}) => {
						if (ok) {
							made.settled = commands;
							const appOwners = new Map<string, string>();
							for (const app of apps ?? []) {
								const ownerId = (app as {owner_id?: string}).owner_id;
								if (ownerId) appOwners.set(app.id, ownerId);
							}
							made.appOwners = appOwners;
						} else if (indexes.get(scope) === made) indexes.delete(scope);
						return {apps, commands};
					},
					() => {
						if (indexes.get(scope) === made) indexes.delete(scope);
						return {apps: [], commands: []};
					},
				),
			};
			entry = made;
			indexes.set(scope, entry);
		}
		return entry.promise;
	}
	/** The slash popup's commands: chat-input only; context-menu commands (USER 2, MESSAGE 3)
	 * have their own menus. `channelId` scopes a DM's list to that DM's bots, and is the
	 * channel-tier key for the per-command overrides in a guild. */
	/** Returns the visible chat-input commands together with the app list fetched for that
	 * exact scope, so concurrent DM lookups don't clobber each other via `this.apps`. */
	async getCommandsWithApps(channelId?: string) {
		const scope = this.id === "@me" ? (channelId ?? "") : "";
		const {apps, commands} = await this.commandIndex(channelId);
		this.apps = apps;
		const appOwners = this.commandIndexes?.get(scope)?.appOwners;
		return {commands: this.visibleCommands(commands, 1, channelId, appOwners), apps};
	}
	async getCommands(channelId?: string) {
		return (await this.getCommandsWithApps(channelId)).commands;
	}
	/** MESSAGE context-menu commands for `channelId`'s scope, synchronously: what has already
	 * been fetched (a menu can't wait). An unfetched scope starts its fetch and reads empty. */
	cachedContextCommands(channelId: string): Command[] {
		const scope = this.id === "@me" ? channelId : "";
		const entry = this.commandIndexes?.get(scope);
		const settled = entry?.settled;
		if (!settled) void this.commandIndex(channelId);
		return this.visibleCommands(settled ?? [], 3, channelId, entry?.appOwners);
	}
	/** Discord parity: what a member sees of the command index, read at every call, not at fetch,
	 * so a role granted or a member attached mid-session counts without refetching the index. */
	private visibleCommands(
		commands: Command[],
		type: number,
		channelId?: string,
		appOwners?: Map<string, string>,
	): Command[] {
		const memberBits = this.id === "@me" ? undefined : this.member?.usableBits();
		const access = this.channelCommandAccess(memberBits, channelId);
		if (access === "none") return [];
		return commands.filter(
			(_) =>
				_.type === type &&
				(access === "all" || this.memberCanSee(_.rawJson, memberBits!, channelId, appOwners)),
		);
	}
	/** The channel's own gates, one verdict for the whole index, the server's refusals ahead of
	 * reading any command: nothing in an archived thread (50083, admins too), nothing without
	 * USE_APPLICATION_COMMANDS in that channel (50013; guild owner and ADMINISTRATOR hold every
	 * bit, an app's owner doesn't). "all" is past every per-command rule: admins, and `memberBits`
	 * undefined, for DMs and for a guild whose member isn't resolved yet (nothing to filter by),
	 * which also keeps DM lists unfiltered — the server scopes those. */
	private channelCommandAccess(
		memberBits: bigint | undefined,
		channelId?: string,
	): "none" | "all" | "each" {
		if (this.id === "@me") return "all";
		const channel = channelId === undefined ? undefined : this.localuser.channelids.get(channelId);
		if (channel?.threadData?.archived) return "none";
		if (memberBits === undefined) return "all";
		const ADMINISTRATOR = Permissions.bit("ADMINISTRATOR");
		// The owner is admin without the bit (isAdmin()'s owner branch).
		if (
			this.properties?.owner_id !== undefined &&
			this.member?.user?.id === this.properties.owner_id
		) {
			return "all";
		}
		if ((memberBits & ADMINISTRATOR) === ADMINISTRATOR) return "all";
		// A channel this client doesn't hold has no overwrites to read: the role bits decide,
		// and a timeout takes the bit away as it does in any channel.
		const USE_APPLICATION_COMMANDS = Permissions.bit("USE_APPLICATION_COMMANDS");
		const canUseCommands = channel
			? channel.hasPermission("USE_APPLICATION_COMMANDS")
			: (memberBits & USE_APPLICATION_COMMANDS) === USE_APPLICATION_COMMANDS &&
				!this.member?.commuicationDisabledLeft();
		return canUseCommands ? "each" : "none";
	}
	/** One command, for a member past channelCommandAccess: per-command overrides
	 * (commandAllowedFor's table) after the app-owner bypass, then a command whose
	 * default_member_permissions the member doesn't hold isn't offered. */
	private memberCanSee(
		raw: commandJson,
		memberBits: bigint,
		channelId?: string,
		appOwners?: Map<string, string>,
	): boolean {
		// App owner bypass (the member is the owner of the app owning the command).
		const appOwner = appOwners?.get(raw.application_id);
		if (appOwner !== undefined && this.member?.user?.id === appOwner) return true;
		// @everyone's role id is the guild id (Member's roles getter rides it the same way).
		const roleIds = new Set<string>(this.member?.roleIds ?? []);
		roleIds.add(this.id);
		const verdict = commandAllowedFor(raw.permissions, channelId, roleIds);
		if (verdict !== null) return verdict;
		// "0" — any numeric string worth 0n, the server's rule too — is Discord's admins-only;
		// null, absent or empty means everyone. Unparseable fails closed instead of crashing the list.
		if (raw.default_member_permissions && !/^\d+$/.test(raw.default_member_permissions))
			return false;
		if (raw.default_member_permissions && BigInt(raw.default_member_permissions) === 0n)
			return false;
		const mask = BigInt(raw.default_member_permissions || "0");
		return (memberBits & mask) === mask;
	}

	async getCommandsFetch(channelId?: string) {
		// DMs ("@me") discover commands through the user index: the bots the user shares a DM
		// channel with, global commands only (the server never advertises one that can't run).
		// channel_id scopes the list to that channel's bots — a solo DM gets exactly its own
		// bot's commands instead of every bot in every DM.
		const url =
			this.id === "@me"
				? this.info.api +
					"/users/@me/application-command-index" +
					(channelId ? `?channel_id=${channelId}` : "")
				: this.info.api + `/guilds/${this.id}/application-command-index`;
		const res = await apiFetch(url, {
			headers: this.headers,
		});
		// A non-200 answer is an error body with neither field (or a proxy's HTML page): no
		// commands, not a crash — and `ok: false`, so the caller doesn't cache it.
		let json: {application_commands?: commandJson[]; applications?: applicationJson[]} = {};
		try {
			json = await res.json();
		} catch {
			return {ok: false, apps: [], commands: []};
		}
		// An app registering a command both globally and per-guild makes the index carry both
		// rows (global first); keep one per (app, type, name) — either id invokes — or the
		// picker offers every command twice. The type is part of the key: a user or message
		// command may share a slash command's name.
		const seen = new Set<string>();
		// The default_member_permissions filter runs at read time (memberCanSee), not here.
		const commands = (json.application_commands ?? [])
			.filter((raw) => {
				const key = raw.application_id + "/" + raw.type + "/" + raw.name;
				if (seen.has(key)) return false;
				seen.add(key);
				return true;
			})
			.map((_) => new Command(_, this.localuser));
		return {
			ok: res.ok,
			apps: json.applications ?? [],
			commands,
		};
	}
}
Guild.setupcontextmenu();
export {Guild};
