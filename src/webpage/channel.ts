import {Message} from "./message.js";
import {teardownGifVideos} from "./embed.js";
import {Contextmenu} from "./contextmenu.js";
import {Guild, makeInviteMenu} from "./guild.js";
import {Localuser} from "./localuser.js";
import type {OutboxEntry} from "./localuser.js";
import {Permissions} from "./permissions.js";
import {Dialog, Float, Settings} from "./settings.js";
import {Role, RoleList} from "./role.js";
import {MissingTarget} from "./overwriteTarget.js";
import type {OverwriteTarget} from "./overwriteTarget.js";
import {InfiniteScroller} from "./infiniteScroller.js";
import {SnowFlake} from "./snowflake.js";
import {closeMembersOnNavigation} from "./utils/membersView.js";
import {closeSearchOnNavigation} from "./utils/searchView.js";
import {slashCommandQuery} from "./slashQuery.js";
import {trySetItem} from "./utils/storage/trySetItem.js";
import {
	channeljson,
	creatPollJSON,
	embedjson,
	filejson,
	memberjson,
	messageCreateJson,
	messagejson,
	mute_config,
	OverwriteType,
	readyjson,
	startTypingjson,
	tagjson,
	threadMember,
	threadMetadata,
} from "./jsontypes.js";
import {MarkDown, saveCaretPosition} from "./markdown.js";
import {Member} from "./member.js";
import {Voice} from "./voice.js";
import {User, userVolMenu} from "./user.js";
import {I18n} from "./i18n.js";
import {
	getViewportHeight,
	mobile,
	createImg,
	onIdentityMoved,
	safeImg,
	moveChannelDraftKeys,
	DRAFT_STORAGE_KEY,
} from "./utils/utils.js";
import {webhookMenu} from "./webhooks.js";
import {File} from "./file.js";
import {Sticker} from "./sticker.js";
import {CustomHTMLDivElement} from "./index.js";
import {NotificationHandler} from "./notificationHandler.js";
import {Command} from "./interactions/commands.js";
import {wireGuildId} from "./interactions/compontents.js";
import {Tag} from "./tag.js";
import {CDNParams} from "./utils/cdnParams.js";
import {NotificationSoundManager} from "./utils/notificationSound.js";
import {assignableKey} from "./utils/assignableKey.js";
import {fetchRetryOnce} from "./utils/rateLimit.js";
import {
	armRateLimit,
	rateLimitRemaining,
	rateLimitTicket,
	waitRateLimit,
} from "./utils/rateLimitWindows.js";
import {hideNotifyBanner} from "./notifyBanner.js";
import {holdsInviteLink, showNewInvite} from "./utils/inviteLink.js";
import {getSensitiveContentSync} from "./utils/sensitiveContent.js";
import {tooLongReason} from "./utils/messageLimit.js";
import {isInstanceFeatureEnabled} from "./utils/instanceConfig.js";
import {draftIsFree} from "./composerRestore.js";
import {apiFetch, configureApiXhr, handleUnauthorized} from "./utils/apiFetch.js";
import {serverReason} from "./utils/refusalText.js";
import {refusalText, showRefusal} from "./utils/showRefusal.js";
import {resolveTypedMentions} from "./utils/typedMentions.js";
import {setXhrAccountHeaders} from "./utils/accountHeaders.js";
import {inUpperHalf} from "./utils/dragPosition.js";
import {isolate} from "./utils/bidi.js";
import {AUTOMOD_ALERT_MESSAGE_TYPE} from "./utils/automodAlert.js";
import {holdPlace} from "./utils/holdPlace.js";
import {chatInFront, inPhoneLayout, showChat} from "./utils/phoneLayout.js";
import {ignoreHeldKey} from "./utils/heldKey.js";
import {
	enterMenu,
	enterPanel,
	focusMessageBox,
	focusStillIn,
	namePanel,
	notePanelOpener,
} from "./utils/panelFocus.js";
import {actAsButton, actAsRow, fromKeyboard, plusButton} from "./utils/viewKeys.js";

const FORUM_MESSAGE_PREVIEW_MAX_LENGTH = 200;

// The drafts follow the identity move in both outcomes (landed or refused): the refusal window
// keeps the session writable either way. moveChannelDraftKeys and its key constant live in
// utils/utils.js, so the D5 fold sweep (getBulkUsers) can call the move directly — this
// registration stays for the live adoption path, and a double-fire is harmless (the function
// is idempotent: a second pass finds no old-prefix keys).
onIdentityMoved((oldUid, newUid) => moveChannelDraftKeys(oldUid, newUid));

/** Unique random nonce per send: the server dedupes repeated nonces and returns them to all
 * readers, so it carries no client name, build revision, or timestamp (and never blocks on a
 * `/getupdates` fetch). */
export function createMachloketNonce(): string {
	return Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) =>
		b.toString(16).padStart(2, "0"),
	).join("");
}

/**
 * A refused send's reason as the user should read it: an invalid form (50035) says what was
 * wrong (its nested `errors[...]._errors[].message`, e.g. a too-long message), anything else the
 * server's message, or a generic line when the body has none.
 */
function sendErrorText(
	body: {code?: number; message?: unknown; errors?: unknown} | null,
	verificationLevel?: unknown,
): string {
	return serverReason(body, {verificationLevel}) || I18n.channel.sendFailed();
}

/** A menu's times (in order) with the current one added when it isn't among them: a bot or
 * another client can set any. */
function withValue(times: number[], current: number) {
	if (!times.includes(current)) times.push(current);
	return times.sort((a, b) => a - b);
}

/** A number of seconds as the time menus write it, e.g. "45s" or "1m 15s". */
function durationLabel(seconds: number): string {
	const parts: string[] = [];
	for (const [unit, size] of [
		["d", 86400],
		["h", 3600],
		["m", 60],
		["s", 1],
	] as const) {
		const count = Math.floor(seconds / size);
		if (count) parts.push(count + unit);
		seconds -= count * size;
	}
	return parts.join(" ") || "0s";
}

/** Releases everyone waiting on a history page that won't come. */
function settleWaiters(waiters: Map<string, () => void>) {
	for (const res of waiters.values()) res();
	waiters.clear();
}

/** Bits that only qualify a message being sent: lost, like the server drops them, without SEND_MESSAGES. */
const sendDependent = new Set([
	"MENTION_EVERYONE",
	"SEND_TTS_MESSAGES",
	"ATTACH_FILES",
	"EMBED_LINKS",
]);

class Channel extends SnowFlake {
	editing!: Message | null;
	type!: number;
	owner!: Guild;
	headers!: Localuser["headers"];
	name!: string;
	parent_id?: string | null;
	parent: Channel | null | undefined;
	children!: Channel[];
	guild_id!: string;
	permission_overwrites!: Map<string, Permissions>;
	permission_overwritesar: [string, Permissions][] = [];
	/** Each overwrite's type as the server sent it, so a save sends it back unchanged. */
	overwriteTypes = new Map<string, OverwriteType>();
	topic!: string;
	nsfw!: boolean;
	position: number = 0;
	private lastreadmessageidint?: string;
	get lastreadmessageid() {
		return this.lastreadmessageidint;
	}
	async getOverwrites(): Promise<[OverwriteTarget, Permissions][]> {
		const targets = new Map<string, OverwriteTarget>();
		// Overwrites can come and go while their members are looked up: list the ones there are now.
		while (true) {
			const waiting = this.permission_overwritesar.filter(([id]) => !targets.has(id));
			if (!waiting.length) break;
			await Promise.all(
				waiting.map(async ([id]) => targets.set(id, await this.overwriteTarget(id))),
			);
		}
		return this.permission_overwritesar.map(([id, p]) => {
			const target = targets.get(id)!;
			// A role can be deleted during the lookups too.
			const deleted = target instanceof Role && !this.guild.roleids.has(id);
			return [deleted ? new MissingTarget(id, "role") : target, p];
		});
	}
	/** Who `id`'s overwrite is for. */
	private async overwriteTarget(id: string): Promise<OverwriteTarget> {
		const role = this.guild.roleids.get(id);
		if (role) return role;
		const type = this.overwriteTypes.get(id);
		if (type === 0) return new MissingTarget(id, "role");
		try {
			const user = await this.localuser.getUser(id);
			// An unknown user is answered with a stand-in under another id.
			if (user.id === id) return user;
		} catch (e) {
			console.error("[overwriteTarget]", e);
		}
		return new MissingTarget(id, type === 1 ? "member" : "unknown");
	}
	set lastreadmessageid(id: string | undefined) {
		const cur = this.lastreadmessageidint;
		this.lastreadmessageidint = id;
		if (!this.isChatViewActive()) return;
		const m = this.messages.get(this.idToNext.get(cur as string) as string);
		if (m) {
			m.generateMessage();
		}
		const m2 = this.messages.get(this.idToNext.get(id as string) as string);
		if (m2) {
			m2.generateMessage();
		}
	}
	lastmessageid?: string;
	trueLastMessageid?: string;
	rate_limit_per_user: number = 0;
	mentions = 0;
	lastpin!: string;
	move_id?: string | null;
	typing!: number;
	message_notifications: number = 3;
	allthewayup!: boolean;
	static contextmenu = new Contextmenu<Channel, undefined>("channel menu");

	static clearScrollWrapLeaks() {
		const messages = document.getElementById("scrollWrap");
		if (!messages) return;
		for (const elm of Array.from(messages.getElementsByClassName("scroller"))) {
			elm.remove();
		}
	}

	isChatViewActive(): boolean {
		if (this.localuser.channelfocus !== this) return false;
		const div = this.infinite.div;
		// No height: a voice channel has its chat hidden.
		if (!div?.isConnected || !div.clientHeight) return false;
		if (inPhoneLayout()) {
			const maintoggle = document.getElementById("maintoggle") as HTMLInputElement | null;
			if (maintoggle && !maintoggle.checked) return false;
		}
		return true;
	}

	/** The chat has come into view: at its newest message, that is as good as scrolling there. */
	chatShown() {
		if (this.isChatViewActive() && this.infinite.atBottom()) this.readbottom();
	}
	private onReachedBottom() {
		if (!this.isChatViewActive()) return;
		this.readbottom();
	}
	replyingto!: Message | null;
	infinite!: InfiniteScroller;
	idToPrev: Map<string, string | undefined>;
	idToNext: Map<string, string | undefined>;
	messages: Map<string, Message>;
	voice?: Voice;
	bitrate: number = 128000;
	threadData?: threadMetadata;
	mute_config: mute_config | null = {selected_time_window: -1, end_time: 0};
	updateEvents = new Set<() => void>();
	fireEvents() {
		for (const thing of this.updateEvents) {
			thing();
		}
	}
	setLastMessageId(id: string) {
		this.lastmessageid = id;
		try {
			if (BigInt(id) > BigInt(this.trueLastMessageid || "0")) {
				this.trueLastMessageid = id;
			}
		} catch {}
	}
	/** Whether the channel's newest known message is `id` or a later one. */
	isPast(id: string) {
		try {
			return BigInt(id) <= BigInt(this.trueLastMessageid || "0");
		} catch {
			return false;
		}
	}
	handleUserOverrides(settings: {
		message_notifications: number;
		muted: boolean;
		mute_config: mute_config | null;
		channel_id: string;
	}) {
		this.message_notifications = settings.message_notifications;
		this.mute_config = settings.mute_config;
	}
	static setupcontextmenu() {
		const TRANSIENT_CLASSES = new Set([
			"active",
			"selected",
			"selectedchan",
			"unread",
			"muted",
			"focused",
			"open",
			"hover",
			"channelHover",
		]);
		const stableClasses = (el: HTMLElement) =>
			[...el.classList]
				.filter((cls) => !TRANSIENT_CLASSES.has(cls))
				.sort()
				.join(" ");
		// A change to the channel draws its row anew. Match the control `from` was on rather than
		// always returning the row's first button, and stay out of child channel/thread lists.
		this.contextmenu.findRebuilt = (from, channel) => {
			if (from.matches(".forumPostBody")) {
				const root = document.getElementById("scrollWrap") ?? document;
				return (
					root.querySelector<HTMLElement>(
						`.forumPostBody[data-post="${CSS.escape(channel.id)}"]`,
					) ?? undefined
				);
			}
			const row = channel.html?.deref();
			if (!row?.isConnected) return undefined;
			if (from.matches(".channelbutton")) {
				return row.querySelector<HTMLElement>(":scope > .channelbutton") ?? undefined;
			}
			if (from.matches("[role=button]") && from.closest(".capsflex")) {
				return row.querySelector<HTMLElement>(":scope > .capsflex > [role=button]") ?? undefined;
			}
			const parentList = row.closest(".channels, .threads");
			const ownControls = [...row.querySelectorAll<HTMLElement>("button, [role=button]")].filter(
				(el) => el.closest(".channels, .threads") === parentList,
			);
			const label = from.getAttribute("aria-label");
			if (label) {
				const byLabel = ownControls.find((el) => el.getAttribute("aria-label") === label);
				if (byLabel) return byLabel;
			}
			if (from.id) {
				const byId = ownControls.find((el) => el.id === from.id);
				if (byId) return byId;
			}
			const fromStable = stableClasses(from);
			if (fromStable) {
				const byClass = ownControls.find(
					(el) => el.tagName === from.tagName && stableClasses(el) === fromStable,
				);
				if (byClass) return byClass;
			}
			return (
				row.querySelector<HTMLElement>(
					":scope > .channelbutton, :scope > .capsflex > [role=button]",
				) ?? undefined
			);
		};
		this.contextmenu.addButton(
			() => I18n.channel.markRead(),
			function (this: Channel) {
				this.readbottom();
			},
		);

		this.contextmenu.addButton(
			() => I18n.channel.makeInvite(),
			function (this: Channel) {
				this.createInvite();
			},
			{
				visible: function () {
					return this.hasPermission("CREATE_INSTANT_INVITE") && this.type !== 4 && !this.isThread();
				},
				icon: {
					css: "svg-userplus",
				},
				color: "blue",
			},
		);
		this.contextmenu.addSeperator();
		this.contextmenu.addButton(
			() => I18n.threads.leave(),
			async function () {
				const res = await apiFetch(this.info.api + "/channels/" + this.id + "/thread-members/@me", {
					method: "DELETE",
					headers: this.headers,
				}).catch(() => undefined);
				if (!res?.ok) await showRefusal(res);
			},
			{
				visible: function () {
					// Refused with 50083 while archived, like Join below.
					return this.isThread() && !!this.member && !this.threadData?.archived;
				},
			},
		);

		this.contextmenu.addButton(
			() => I18n.threads.join(),
			async function () {
				const res = await apiFetch(this.info.api + "/channels/" + this.id + "/thread-members/@me", {
					method: "POST",
					headers: this.headers,
				}).catch(() => undefined);
				if (!res?.ok) await showRefusal(res);
			},
			{
				visible: function () {
					return this.isThread() && !this.member && !this.threadData?.archived;
				},
			},
		);

		this.contextmenu.addButton(
			() => I18n.threads.editTags(),
			function () {
				this.editTags();
			},
			{
				visible: function () {
					return !!(this.isThread() && this.parent?.isForum() && this.parent.availableTags);
				},
			},
		);

		this.contextmenu.addSeperator();
		this.contextmenu.addButton(
			() => I18n.guild.notifications(),
			function () {
				this.setnotifcation();
			},
			{
				icon: {
					css: "svg-bell",
				},
			},
		);
		this.contextmenu.addButton(
			() => I18n.channel.moveTo(),
			function () {
				this.moveToMenu();
			},
			{
				visible: function () {
					// Managers only (drag's own gate is isAdmin — the filed drag unit carries
					// the question of widening it). No threads; nothing to offer without
					// categories unless the channel can leave the one it is in.
					return (
						this.type !== 4 &&
						!this.isThread() &&
						this.hasPermission("MANAGE_CHANNELS") &&
						(!!this.parent || this.guild.headchannels.some((c) => c.type === 4))
					);
				},
			},
		);
		this.contextmenu.addButton(
			() => I18n.channel.mute(),
			function () {
				this.muteChannel();
			},
			{
				visible: function () {
					return !this.muted && this.type !== 4;
				},
			},
		);
		this.contextmenu.addButton(
			() => I18n.channel.unmute(),
			function () {
				this.unmuteChannel();
			},
			{
				visible: function () {
					return this.muted;
				},
			},
		);

		this.contextmenu.addButton(
			() => I18n.channel.settings(),
			function (this: Channel) {
				this.generateSettings();
			},
			{
				visible: function () {
					return this.hasPermission("MANAGE_CHANNELS") || this.owner_id === this.localuser.user.id;
				},
				icon: {
					css: "svg-settings",
				},
			},
		);

		this.contextmenu.addButton(
			function () {
				if (this.isThread()) {
					return I18n.channel.deleteThread();
				}
				if (this.type === 4) {
					return I18n.channel.deleteCat();
				}
				return I18n.channel.delete();
			},
			function (this: Channel) {
				this.deleteChannel();
			},
			{
				visible: function () {
					return this.isThread()
						? this.hasPermission("MANAGE_THREADS")
						: this.hasPermission("MANAGE_CHANNELS");
				},
				icon: {
					css: "svg-delete",
				},
				color: "red",
			},
		);

		this.contextmenu.addSeperator();
		this.contextmenu.addButton(
			function () {
				if (this.type == 4) {
					return I18n.channel.copyIdCat();
				}
				return I18n.channel.copyId();
			},
			function (this: Channel) {
				navigator.clipboard.writeText(this.id);
			},
			{
				icon: {
					css: "svg-hash",
				},
			},
		);
	}
	/** Counts this channel's mute and unmute PATCHes, so a newer one cancels an older one's 429 retry. */
	private muteSeq?: number;
	/** While mute changes are in flight: the config the server last accepted (boxed: it may be
	 * null), so a refusal goes back to it rather than to an earlier unanswered change. */
	private acceptedMute?: {config: mute_config | null; inFlight: number};
	/** Sends a mute or unmute override; if the latest change is refused, the channel goes back to
	 * the config the server holds. Call it before applying `mute_config` locally. */
	private async sendMuteConfig(muted: boolean, mute_config: mute_config, seq: number) {
		// With nothing in flight, the config shown is the server's (a gateway update may have set it).
		const accepted = (this.acceptedMute ??= {config: this.mute_config, inFlight: 0});
		accepted.inFlight++;
		const res = await fetchRetryOnce(
			this.info.api + "/users/@me/guilds/" + this.guild.id + "/settings",
			{
				method: "PATCH",
				headers: this.headers,
				body: JSON.stringify({
					channel_overrides: {
						[this.id]: {
							message_notifications: this.message_notifications,
							muted,
							mute_config,
							channel_id: this.id,
						},
					},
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
			this.unreads();
			this.guild.unreads();
			await showRefusal(res);
		}
	}
	unmuteChannel() {
		const seq = (this.muteSeq = (this.muteSeq ?? 0) + 1);
		const mute_config = {
			selected_time_window: -1,
			end_time: 0,
		};
		const req = this.sendMuteConfig(false, mute_config, seq);
		this.mute_config = mute_config;
		this.showMuteState();
		this.unreads();
		this.guild.unreads();
		return req;
	}
	muteChannel() {
		const dio = new Dialog(I18n.channel.mute());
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
				end_time: Math.floor(new Date(Date.now() + time * 1000).getTime()),
			};
			const req = this.sendMuteConfig(true, mute_config, seq);
			this.mute_config = mute_config;
			this.showMuteState();
			dio.hide();
			this.unreads();
			this.guild.unreads();
			return req;
		});
		dio.show();
	}
	moveInto(dest: Channel | null): boolean {
		// Places at the end of dest; coatDropDiv's container drop places at the top.
		if ((this.parent ?? null) === dest) return false;
		const from = this.parent ? this.parent.children : this.guild.headchannels;
		const idx = from.indexOf(this);
		if (idx !== -1) from.splice(idx, 1);
		if (dest) {
			this.move_id = dest.id;
			this.parent = dest;
			this.parent_id = dest.id;
			dest.children.push(this);
		} else {
			// Discord renders uncategorised channels above the categories.
			this.move_id = undefined;
			this.parent = null;
			this.parent_id = null;
			const firstCat = this.guild.headchannels.findIndex((c) => c.type === 4);
			if (firstCat === -1) this.guild.headchannels.push(this);
			else this.guild.headchannels.splice(firstCat, 0, this);
		}
		return true;
	}
	moveToMenu() {
		const dio = new Dialog(I18n.channel.moveTo());
		const opt = dio.options;
		const cats = this.guild.headchannels.filter((c) => c.type === 4);
		const dests: (Channel | null)[] = [...cats, null];
		const labels = [...cats.map((c) => c.name), I18n.channel.noCategory()];
		const cur = dests.indexOf(this.parent ?? null);
		let picked = cur >= 0 ? cur : dests.length - 1;
		opt.addSelect(I18n.channel.moveTo(), () => {}, labels, {
			defaultIndex: picked,
			radio: true,
		}).onchange = (i) => {
			picked = i;
		};
		opt.addButtonInput("", I18n.submit(), () => {
			const dest = dests[picked] ?? null;
			// Bail before snapshotting: a no-op submit must not bump layoutSeq — that would
			// disarm an in-flight drag's restore (the drop handler orders the same way).
			if ((this.parent ?? null) === dest) {
				dio.hide();
				return;
			}
			const restore = this.guild.snapshotLayout();
			this.moveInto(dest);
			const guild = this.guild;
			void guild.calculateReorder(this.id, restore);
			// The drag path moves the DOM row itself; move-to redraws from the model at
			// once, the way snapshotLayout's restore does — the gateway echo can lag.
			guild.redrawChannelList();
			dio.hide();
		});
		dio.show();
	}
	get muted() {
		return !!this.mute_config && new Date(this.mute_config.end_time).getTime() > Date.now();
	}
	private muteTimer?: ReturnType<typeof setTimeout>;
	/** Shows the row muted while the mute lasts, and unmuted once it runs out. */
	private showMuteState(div = this.html?.deref()) {
		clearTimeout(this.muteTimer);
		if (!div) return;
		div.classList.toggle("muted", this.muted);
		if (!this.muted) return;
		const left = new Date(this.mute_config!.end_time).getTime() - Date.now();
		// A timer can't wait past 2^31-1 ms (~24.8 days): a longer mute checks again then.
		this.muteTimer = setTimeout(() => this.showMuteState(), Math.min(left, 2 ** 31 - 1));
	}
	icon?: string;
	iconUrl() {
		return (
			`${this.info.cdn}/channel-icons/${this.id}/${this.icon}.png` +
			new CDNParams({expectedSize: 32})
		);
	}
	createInvite() {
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
			void showNewInvite(
				`${this.info.api}/channels/${this.id}/invites`,
				this.headers,
				{max_age: expires, max_uses: uses},
				this.info.wellknown,
				text,
			);
		};
		update();
		const inviteOptions = new Dialog("", {noSubmit: true});
		inviteOptions.options.addTitle(I18n.inviteOptions.title());
		inviteOptions.options.addText(
			I18n.invite.subtext(isolate(this.name), isolate(this.guild.properties.name)),
		);

		inviteOptions.options.addSelect(
			I18n.invite.expireAfter(),
			() => {},
			(["30m", "1h", "6h", "12h", "1d", "7d", "30d", "never"] as const).map((e) =>
				I18n.inviteOptions[e](),
			),
		).onchange = (e) => {
			expires = [1800, 3600, 21600, 43200, 86400, 604800, 2592000, 0][e];
			update();
		};

		const timeOptions = (["1", "5", "10", "25", "50", "100"] as const).map((e) =>
			I18n.inviteOptions.limit(e),
		);
		timeOptions.unshift(I18n.inviteOptions.noLimit());
		inviteOptions.options.addSelect(I18n.invite.expireAfter(), () => {}, timeOptions).onchange = (
			e,
		) => {
			uses = [0, 1, 5, 10, 25, 50, 100][e];
			update();
		};

		inviteOptions.options.addHTMLArea(div);
		inviteOptions.show();
	}
	generateSettings() {
		this.sortPerms();
		const settings = new Settings(I18n.channel.settingsFor(isolate(this.name)));
		{
			const gensettings = settings.addButton(I18n.channel.settings());
			const form = gensettings.addForm("", () => {}, {
				fetchURL: this.info.api + "/channels/" + this.id,
				api: this.info.api,
				method: "PATCH",
				headers: this.headers,
				traditionalSubmit: true,
				onlyChanged: true,
			});
			form.addTextInput(I18n.channel["name:"](), "name", {
				initText: this.name,
			});
			form.addMDInput(I18n.channel["topic:"](), "topic", {
				initText: this.topic,
			});
			form.addImageInput(I18n.channel.icon(), "icon", {
				initImg: this.icon ? this.iconUrl() : undefined,
				clear: true,
			});
			form.addCheckboxInput(I18n.channel["nsfw:"](), "nsfw", {
				initState: this.nsfw,
			});
			const times = [
				0,
				5,
				10,
				15,
				30,
				60,
				120,
				300,
				600,
				900,
				1800,
				60 * 60,
				60 * 60 * 2,
				60 * 60 * 6,
			];
			const slowmode = this.rate_limit_per_user ?? 0;
			withValue(times, slowmode);
			form.addSelect(
				I18n.channel.slowmode(),
				"rate_limit_per_user",
				times.map(durationLabel),
				{defaultIndex: times.indexOf(slowmode)},
				times,
			);
			// Unset, the server hides threads after three days.
			const archiveAfter = this.defaultAutoArchiveDuration || 4320;
			const arcTimes = [60, 60 * 24, 60 * 24 * 3, 60 * 24 * 7];
			withValue(arcTimes, archiveAfter);
			form.addSelect(
				I18n.channel.hideThreads(),
				"default_auto_archive_duration",
				arcTimes.map((minutes) => (minutes === 1440 ? "24h" : durationLabel(minutes * 60))),
				{defaultIndex: arcTimes.indexOf(archiveAfter)},
				arcTimes,
			);
			if (this.isForum()) {
				form.addText(I18n.forum.settings.editTags());
				const tags = document.createElement("div");
				tags.classList.add("forumTagSelect");
				const tagSet = new Set<string>();
				const makeTagHTML = (tag: Tag) => {
					tagSet.add(tag.id);
					const html = tag.makeButton(() => {
						const d = new Dialog(I18n.forum.settings.editTag());
						const f = d.options.addForm(
							"",
							(_, obj) => {
								// Not the forum's own tag: the gateway's update has to find that one changed.
								tag = new Tag({...tag, ...(obj as tagjson)}, this);
								// The same button: the dialog gives the focus back to it.
								tag.fill(html);
								d.hide();
							},
							{
								fetchURL: this.info.api + "/channels/" + this.id + "/tags/" + tag.id,
								api: this.info.api,
								method: "PUT",
								headers: this.headers,
							},
						);
						f.addTextInput(I18n.forum.settings.tagName(), "name", {
							initText: tag.name,
						});
						f.addCheckboxInput(I18n.forum.settings.moderated(), "moderated", {
							initState: tag.moderated,
						});
						f.addButtonInput("", I18n.forum.settings.delTag(), async () => {
							const res = await apiFetch(
								this.info.api + "/channels/" + this.id + "/tags/" + tag.id,
								{
									method: "DELETE",
									headers: this.headers,
								},
							).catch(() => undefined);
							if (res?.ok) {
								d.hide();
								html.remove();
							} else {
								await showRefusal(res);
							}
						});
						d.show();
					});
					tags.append(html);
				};
				for (const tag of this.availableTags) {
					makeTagHTML(tag);
				}
				form.addHTMLArea(tags);
				form.addButtonInput("", I18n.forum.settings.addTag(), () => {
					const d = new Dialog(I18n.forum.settings.editTag());
					const f = d.options.addForm(
						"",
						(json) => {
							const channel = json as channeljson;
							if (!channel.available_tags) return;
							const dontHave = channel.available_tags.filter((_) => !tagSet.has(_.id));
							for (const tagJson of dontHave) {
								makeTagHTML(new Tag(tagJson, this));
							}
							d.hide();
						},
						{
							fetchURL: this.info.api + "/channels/" + this.id + "/tags",
							api: this.info.api,
							method: "POST",
							headers: this.headers,
						},
					);
					f.addTextInput(I18n.forum.settings.tagName(), "name", {
						initText: "",
					});
					f.addCheckboxInput(I18n.forum.settings.moderated(), "moderated", {
						initState: false,
					});
					d.show();
				});
			}
			if (this.type !== 4 && !this.isThread() && !this.isForum()) {
				const voiceEnabled = isInstanceFeatureEnabled(
					this.localuser?.instanceConfig,
					"voice_enabled",
				);
				const options: readonly ("voice" | "text" | "announcement")[] =
					voiceEnabled || this.type === 2
						? ["voice", "text", "announcement"]
						: ["text", "announcement"];
				form.addSelect(
					I18n.channel["type:"](),
					"type",
					options.map((e) => I18n.channel[e]()),
					{
						defaultIndex: options.indexOf(
							{0: "text", 2: "voice", 5: "announcement", 4: "category"}[this.type] as
								"text" | "voice" | "announcement",
						),
					},
					options,
				);
				form.addPreprocessor((obj: any) => {
					obj.type = {text: 0, voice: 2, announcement: 5, category: 4}[obj.type as string];
				});
			}
		}
		if (this.type === 4) {
			const syncSection = settings.addButton(I18n.channel.syncPerms());
			syncSection.addText(I18n.channel.syncPermsDesc());
			syncSection.addButtonInput("", I18n.channel.syncPermsConfirm(), () => {
				const d = new Dialog(I18n.channel.syncPermsTitle());
				const descDiv = document.createElement("div");
				descDiv.textContent = I18n.channel.syncPermsDesc();
				d.options.addHTMLArea(descDiv);
				d.options.addButtonInput("", I18n.channel.syncPermsConfirm(), () => {
					d.hide();
					void this.syncPermsToChildren();
				});
				d.options.addButtonInput("", I18n.channel.syncPermsCancel(), () => {
					d.hide();
				});
				d.show();
			});
		}
		if (!this.isThread()) {
			const s1 = settings.addButton(I18n.channel.permissions(), {optName: ""});

			(async () => {
				const list = await this.getOverwrites();
				// A channel with no overwrites still offers @everyone to edit; nothing is written
				// until an edit is saved.
				if (list.length === 0) {
					const everyone = this.guild.roleids.get(this.guild.id);
					if (everyone) list.push([everyone, new Permissions("0", "0")]);
				}

				s1.options.push(
					new RoleList(list, this.guild, this.updateRolePermissions.bind(this), this),
				);
			})();
			const inviteMenu = settings.addButton(I18n.guild.invites());
			makeInviteMenu(inviteMenu, this.owner, this.info.api + `/channels/${this.id}/invites`);

			const webhooks = settings.addButton(I18n.webhooks.base());
			webhookMenu(this.guild, this.info.api + `/channels/${this.id}/webhooks`, webhooks, this.id);
		}

		settings.show();
	}
	sortPerms() {
		this.permission_overwritesar.sort((a, b) => {
			if (!this.guild.hasRole(a[0])) return -1;
			if (!this.guild.hasRole(b[0])) return 1;
			return (
				this.guild.roles.findIndex((r) => r.id === a[0]) -
				this.guild.roles.findIndex((r) => r.id === b[0])
			);
		});
	}
	setUpInfiniteScroller() {
		this.infinite = new InfiniteScroller(
			async (id: string, offset: number): Promise<string | undefined> => {
				if (offset === 1) {
					if (this.idToPrev.has(id)) {
						return this.idToPrev.get(id);
					} else {
						const failures = this.historyFailures;
						await this.grabBefore(id);
						// A failed page isn't the top of the channel: the scroller retries later.
						// (Any failure while this caller waited counts: a second caller shares the
						// first one's fetch, and a pending send's id pages from a real one.)
						if (!this.idToPrev.has(id) && this.historyFailures !== failures) {
							throw new Error("history page failed");
						}
						return this.idToPrev.get(id);
					}
				} else {
					if (this.idToNext.has(id)) {
						return this.idToNext.get(id);
					} else if (this.lastmessage?.id !== id) {
						const failures = this.historyFailures;
						await this.grabAfter(id);
						if (!this.idToNext.has(id) && this.historyFailures !== failures) {
							throw new Error("history page failed");
						}
						return this.idToNext.get(id);
					} else {
					}
				}
				return undefined;
			},
			(id: string): HTMLElement => {
				//await new Promise(_=>{setTimeout(_,Math.random()*10)})
				const message = this.messages.get(id);
				try {
					if (message) {
						const html = this.fakeMessages.get(message);
						if (html) {
							return html;
						}
						return message.buildhtml();
					} else {
						console.error(id + " not found");
					}
				} catch (e) {
					console.error(e);
				}
				return document.createElement("div");
			},
			async (id: string) => {
				const message = this.messages.get(id);
				try {
					if (message) {
						const html = this.fakeMessages.get(message);
						if (html) {
							teardownGifVideos(html);
							html.remove();
							return true;
						}
						message.deleteDiv();
						return true;
					}
				} catch (e) {
					console.error(e);
				} finally {
				}
				return false;
			},
			this.onReachedBottom.bind(this),
		);
	}

	scrolling: boolean = false;

	last_pin_timestamp?: string;
	member?: threadMember;

	memberCount?: number;
	messageCount?: number;
	totalMessageSent?: number;
	availableTags: Tag[] = [];
	flags!: number;
	defaultAutoArchiveDuration?: number | null;

	constructor(json: channeljson | -1, owner: Guild, id: string = json === -1 ? "" : json.id) {
		super(id);
		this.idToNext = owner.localuser.idToNext;
		this.idToPrev = owner.localuser.idToPrev;
		this.messages = owner.localuser.messages;

		this.owner = owner;
		this.headers = this.owner.headers;
		// A new session's rebuild: files that were waiting in this channel come back to it. Ahead
		// of the -1 return, which DMs and group DMs take with their own id.
		if (id) {
			const kept = owner.localuser.takeKeptFiles(id);
			if (kept) [this.files, this.htmls] = kept;
		}

		if (json === -1) {
			return;
		}
		this.localuser.channelids.set(this.id, this);
		this.flags = json.flags || 0;
		this.memberCount = json.member_count;
		this.defaultAutoArchiveDuration = json.default_auto_archive_duration;
		this.appliedTags = json.applied_tags || [];
		this.availableTags = json.available_tags?.map((tag) => new Tag(tag, this)) || [];
		this.messageCount = json.message_count;
		this.totalMessageSent = json.total_message_sent;
		this.owner_id = json.owner_id ?? undefined;
		this.member = json.member;
		this.rate_limit_per_user = json.rate_limit_per_user || 0;
		this.editing;
		this.type = json.type;

		this.name = json.name ?? "";
		if (json.parent_id) {
			this.parent_id = json.parent_id;
		}
		this.parent = undefined;
		this.children = [];
		this.icon = json.icon ?? undefined;
		this.guild_id = json.guild_id ?? owner.id;
		this.setOverwrites(json.permission_overwrites);

		this.topic = json.topic ?? "";
		this.nsfw = Boolean(json.nsfw);
		this.position = json.position ?? 0;
		this.lastreadmessageid = undefined;
		if (json.last_message_id) {
			this.setLastMessageId(json.last_message_id);
		} else {
			this.lastmessageid = undefined;
		}
		if (
			this.type === 2 &&
			this.localuser.voiceFactory &&
			isInstanceFeatureEnabled(this.localuser?.instanceConfig, "voice_enabled")
		) {
			this.voice = this.localuser.voiceFactory.makeVoice(this.guild.id, this.id, {
				bitrate: this.bitrate,
			});
			this.setUpVoice();
		}
		this.setUpInfiniteScroller();
		this.perminfo ??= {};
		this.threadData = json.thread_metadata;
		const read = this.localuser.unknownRead.get(this.id);
		if (read) {
			this.readStateInfo(read);
			this.localuser.unknownRead.delete(this.id);
		}
	}
	private volatilePerminfo?: Record<string, any>;
	get perminfo() {
		const channels = this.guild.perminfo.channels;
		if (!assignableKey(channels, this.id)) return (this.volatilePerminfo ??= {});
		return channels[this.id];
	}
	set perminfo(e) {
		const channels = this.guild.perminfo.channels;
		if (!assignableKey(channels, this.id)) {
			this.volatilePerminfo = e;
			return;
		}
		channels[this.id] = e;
	}
	isAdmin() {
		return this.guild.isAdmin();
	}
	get guild() {
		return this.owner;
	}
	get localuser() {
		return this.guild.localuser;
	}
	get info() {
		return this.owner.info;
	}
	pinnedMessages?: Message[];
	/** This channel's pinned messages; a 429 waits and asks again once. Throws on an error
	 * answer or a non-list. */
	async fetchPinnedMessages(): Promise<messagejson[]> {
		const res = await fetchRetryOnce(`${this.info.api}/channels/${this.id}/pins`, {
			headers: this.headers,
		});
		if (!res.ok) throw new Error(`Loading pins answered ${res.status}`);
		const pinnedM: unknown = await res.json().catch(() => null);
		if (!Array.isArray(pinnedM)) throw new Error("Loading pins answered a non-list");
		return pinnedM as messagejson[];
	}
	/** Shows on the header's pin whether there are pins not looked at yet. */
	static markPins(unread: boolean) {
		const pin = document.getElementById("pinnedMDiv");
		pin?.classList.toggle("unreadPin", unread);
		pin?.setAttribute("aria-label", unread ? I18n.pins.unread() : I18n.pins.open());
	}
	/** `opener`: the button, if a key press opened the panel. */
	async pinnedClick(rect: DOMRect, opener?: HTMLElement) {
		const div = document.createElement("div");
		div.classList.add("flexttb", "pinnedMessages");
		div.style.top = rect.bottom + 20 + "px";
		div.style.right = window.innerWidth - rect.right + "px";
		document.body.append(div);
		Contextmenu.keepOnScreen(div);
		Contextmenu.declareMenu(div);
		namePanel(div, I18n.pins.open());
		if (opener) enterPanel(div, () => opener);
		else notePanelOpener(div, () => document.getElementById("pinnedMDiv"));
		this.last_pin_timestamp = this.lastpin;
		const l = (e: MouseEvent) => {
			if (e.target instanceof HTMLElement && div.contains(e.target)) {
				return;
			}
			div.remove();
			document.removeEventListener("mouseup", l);
		};
		document.addEventListener("mouseup", l);
		// The panel's one line of text: loading, a failure, or no pins.
		const status = document.createElement("b");
		status.classList.add("noPins");
		if (!this.pinnedMessages) {
			// The instance can take seconds to answer, so say so instead of showing an empty box.
			status.textContent = I18n.pinsLoading();
			div.append(status);
			try {
				const pinnedM = await this.fetchPinnedMessages();
				this.pinnedMessages = pinnedM.map((_) => {
					if (this.messages.has(_.id)) {
						return this.messages.get(_.id) as Message;
					} else {
						return new Message(_, this);
					}
				});
			} catch (e) {
				console.error(e);
				status.textContent = I18n.pinsLoadFailed();
				return;
			}
			status.remove();
		}
		Channel.markPins(false);
		if (this.pinnedMessages.length === 0) {
			status.textContent = I18n.noPins();
			div.append(status);
			return;
		}
		div.append(
			...this.pinnedMessages.map((_) => {
				const html = _.buildhtml(undefined, true);
				html.style.cursor = "pointer";
				html.classList.add("pinnedRow");
				actAsRow(html, "article", _.spokenText());
				html.onclick = async (event) => {
					div.remove();
					try {
						await this.focus(_.id);
					} finally {
						if (fromKeyboard(event)) focusMessageBox(div, "pinnedMDiv");
					}
				};
				Message.contextmenu.bindContextmenu(html, _);
				return html;
			}),
		);
	}
	readStateInfo(json: readyjson["d"]["read_state"]["entries"][0]) {
		const next = this.messages.get(this.idToNext.get(this.lastreadmessageid as string) as string);
		this.lastreadmessageid =
			typeof json.last_message_id === "string" &&
			json.last_message_id !== "" &&
			!isNaN(+json.last_message_id)
				? json.last_message_id
				: "0";
		this.mentions = json.mention_count ?? 0;
		this.lastpin = json.last_pin_timestamp ?? "";
		if (next) {
			next.generateMessage();
		}
	}
	get hasunreads(): boolean {
		return this.unreadState();
	}
	private unreadState(): boolean {
		if (this.muted) return false;
		if (!this.hasPermission("VIEW_CHANNEL")) {
			return false;
		}
		if (this.mentions) return true;
		const readState = this.guild.localuser.ready?.d.read_state;
		if (!this.lastreadmessageid && readState && !readState.partial) {
			return false;
		}
		let lastreadmessage = SnowFlake.stringToUnixTime(this.lastreadmessageid || "0");
		if (this.guild.member) {
			const joinedAt = new Date(this.guild.member.joined_at).getTime();
			if (!lastreadmessage || lastreadmessage < joinedAt) {
				lastreadmessage = joinedAt;
			}
		}
		const lastmessage = SnowFlake.stringToUnixTime(this.trueLastMessageid || "0");
		return !!lastmessage && (!lastreadmessage || lastmessage > lastreadmessage) && this.type !== 4;
	}

	/** `sendBit` is the right to send that the bits qualifying a message depend on: a thread
	 * asks its parent with SEND_MESSAGES_IN_THREADS. */
	hasPermission(name: string, member = this.guild.member, sendBit = "SEND_MESSAGES"): boolean {
		if (!member) {
			return false;
		}
		if (member.isAdmin()) {
			return true;
		}
		// Only the owner and the role permission grant it; an overwrite can't.
		if (name === "ADMINISTRATOR") return false;
		if (this.isThread() && this.parent) {
			return this.parent.hasPermission(name, member, "SEND_MESSAGES_IN_THREADS");
		}
		if (member.commuicationDisabledLeft()) {
			const allowSet = new Set(["READ_MESSAGE_HISTORY", "VIEW_CHANNEL"]);
			if (!allowSet.has(name)) {
				return false;
			}
		}
		// The server's order: the roles' own permissions, then the @everyone overwrite, then the
		// member's other role overwrites together (an allow on any of them wins over a deny), then
		// the member's own overwrite.
		let allowed = member.roles.some((role) => role.permissions.getPermission(name) === 1);
		const everyone = this.permission_overwrites.get(this.guild.id)?.getPermission(name) ?? 0;
		if (everyone) allowed = everyone === 1;
		let roleDeny = false;
		let roleAllow = false;
		for (const role of member.roles) {
			if (role.id === this.guild.id) continue;
			const perm = this.permission_overwrites.get(role.id)?.getPermission(name) ?? 0;
			if (perm === 1) roleAllow = true;
			else if (perm === -1) roleDeny = true;
		}
		if (roleDeny) allowed = false;
		if (roleAllow) allowed = true;
		const own = this.permission_overwrites.get(member.id)?.getPermission(name) ?? 0;
		if (own) allowed = own === 1;
		if (!allowed) return false;
		// Implicit rules: a member who can't see the channel holds nothing in it, and without the
		// right to send, the bits that qualify a message are lost.
		if (name !== "VIEW_CHANNEL" && !this.hasPermission("VIEW_CHANNEL", member)) return false;
		if (sendDependent.has(name) && !this.hasPermission(sendBit, member)) return false;
		return true;
	}
	/** A locked thread refuses sends and edits from anyone without MANAGE_THREADS. */
	get threadLockedToMe(): boolean {
		return !!this.threadData?.locked && !this.hasPermission("MANAGE_THREADS");
	}
	/** Whether this is a one-to-one direct message with a deleted account: the server refuses sends
	 * to it, and still takes edits and deletes. */
	get recipientDeleted(): boolean {
		return false;
	}
	/** Whether a send would be taken. An archived thread takes one: the send unarchives it. */
	get canMessage(): boolean {
		if (this.threadLockedToMe) return false;
		return this.isThread()
			? this.hasPermission("SEND_MESSAGES_IN_THREADS")
			: this.hasPermission("SEND_MESSAGES");
	}
	sortchildren() {
		this.children.sort((a, b) => {
			return a.position - b.position;
		});
	}
	resolveparent(_guild: Guild = this.owner) {
		const parentid = this.parent_id;
		if (!parentid) return false;
		this.parent = this.localuser.channelids.get(parentid);
		this.parent ??= undefined;
		if (this.parent !== undefined) {
			this.parent.children.push(this);
		}
		return this.parent !== undefined;
	}
	calculateReorder(position: number) {
		const build: {
			id: string;
			position: number | undefined;
			parent_id: string | undefined;
		}[] = [];
		for (const thing of this.children) {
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
		}
		return [build, position] as const;
	}
	static dragged: [Channel, HTMLDivElement] | [] = [];
	html: WeakRef<HTMLDivElement> | undefined;
	get visible() {
		return this.hasPermission("VIEW_CHANNEL");
	}
	voiceUsers = new WeakRef(document.createElement("div"));
	iconElm = new WeakRef(document.createElement("span") as HTMLSpanElement | safeImg);
	renderIcon() {
		let icon = this.iconElm.deref();
		if (this.icon && !this.localuser.perminfo.user.disableIcons) {
			if (icon instanceof HTMLImageElement) {
				icon.setSrcs(this.iconUrl());
			} else {
				const old = icon;
				const div = this.html?.deref();
				icon = createImg(this.iconUrl(), undefined, div, "icon");
				this.iconElm = new WeakRef(icon);
				if (old) {
					try {
						old.before(icon);
						old.remove();
					} catch {}
				}
			}
			icon.classList.add("space");
			return icon;
		} else if (!(icon instanceof HTMLSpanElement)) {
			const old = icon;
			icon = document.createElement("span");
			this.iconElm = new WeakRef(icon);
			if (old) {
				try {
					old.before(icon);
					old.remove();
				} catch {}
			}
		}
		icon.classList = "";
		if (this.type === 0) {
			if (this.guild.properties.rules_channel_id === this.id) {
				icon.classList.add("space", "svgicon", "svg-rules");
			} else {
				icon.classList.add("space", "svgicon", this.nsfw ? "svg-channelnsfw" : "svg-channel");
			}
		} else if (this.type === 2) {
			//
			icon.classList.add("space", "svgicon", this.nsfw ? "svg-voicensfw" : "svg-voice");
		} else if (this.type === 5) {
			//
			icon.classList.add("space", "svgicon", this.nsfw ? "svg-announcensfw" : "svg-announce");
		} else if (this.type === 15) {
			icon.classList.add("space", "svgicon", this.nsfw ? "svg-forumnsfw" : "svg-forum");
		}
		return icon;
	}
	static isThreadType(type: number) {
		return type === 10 || type === 11 || type === 12;
	}
	isThread() {
		return Channel.isThreadType(this.type);
	}
	createguildHTML(): HTMLDivElement {
		const div = this.html?.deref() || document.createElement("div");
		const canManageChannels = this.guild.member?.hasPermission("MANAGE_CHANNELS") ?? false;
		div.innerHTML = "";

		this.showMuteState(div);

		this.html = new WeakRef(div);
		if (!this.visible) {
			let quit = true;
			for (const thing of this.children) {
				if (thing.visible) {
					quit = false;
				}
			}
			if (quit) {
				return div;
			}
		}
		div.draggable = canManageChannels && !this.isThread();
		div.ondragstart = (e) => {
			Channel.dragged = [this, div];
			e.stopImmediatePropagation();
		};
		div.ondragend = () => {
			Channel.dragged = [];
		};
		const childrendiv = document.createElement("div");
		childrendiv.classList.add("channels");
		if (this.type === 4) this.sortchildren();
		for (const channel of this.children.filter((_) => !_.isThread() || _.threadVis())) {
			childrendiv.appendChild(channel.createguildHTML());
		}

		if (this.type === 4) {
			const caps = document.createElement("div");

			const decdiv = document.createElement("div");
			const decoration = document.createElement("span");
			decoration.classList.add("svgicon", "collapse-icon", "svg-category");
			decdiv.appendChild(decoration);

			const myhtml = document.createElement("p2");
			myhtml.classList.add("ellipsis");
			myhtml.textContent = this.name;
			this.nameSpan = new WeakRef(myhtml);
			decdiv.appendChild(myhtml);
			caps.appendChild(decdiv);

			if (this.guild.member?.hasPermission("MANAGE_CHANNELS")) {
				const addchannel = plusButton(I18n.channel.createChannel());
				caps.appendChild(addchannel);
				addchannel.onclick = (_) => {
					this.guild.createchannels(this.createChannel.bind(this));
				};
				this.coatDropDiv(decdiv, childrendiv);
			}
			div.appendChild(caps);
			caps.classList.add("flexltr", "capsflex");
			decdiv.classList.add("flexltr", "channeleffects");
			decdiv.classList.add("channel");

			Channel.contextmenu.bindContextmenu(decdiv, this, undefined);

			setTimeout((_: any) => {
				if (!this.perminfo.collapsed) {
					childrendiv.style.height = childrendiv.scrollHeight + "px";
				}
			}, 100);

			if (this.perminfo.collapsed) {
				decoration.classList.add("hiddencat");
				childrendiv.style.height = "0px";
			}
			const updateReach = () => {
				childrendiv.inert = this.perminfo.collapsed;
				decdiv.setAttribute("aria-expanded", String(!this.perminfo.collapsed));
			};
			actAsButton(decdiv);
			updateReach();
			const handleColapse = async (animate: boolean = true) => {
				updateReach();
				if (this.perminfo.collapsed) {
					decoration.classList.add("hiddencat");
					childrendiv.style.height = childrendiv.scrollHeight + "px";
					await new Promise((res) => setTimeout(res, 0));
					childrendiv.style.height = "0px";
				} else {
					decoration.classList.remove("hiddencat");
					if (childrendiv.style.height === "0px" && animate) {
						childrendiv.style.height = childrendiv.scrollHeight + "px";
					} else {
						childrendiv.style.removeProperty("height");
					}
				}
			};
			const observer = new MutationObserver(handleColapse.bind(this, false));
			observer.observe(childrendiv, {childList: true, subtree: true});

			decdiv.onclick = () => {
				this.perminfo.collapsed = !this.perminfo.collapsed;
				handleColapse();
			};
		} else {
			childrendiv.classList.add("threads");
			div.classList.add("channel");
			this.unreads();
			Channel.contextmenu.bindContextmenu(div, this, undefined);
			if (canManageChannels && !this.isThread()) {
				this.coatDropDiv(div);
			}
			const button = document.createElement("button");
			button.classList.add("channelbutton");

			div.append(button);
			const myhtml = document.createElement("span");
			myhtml.classList.add("ellipsis");
			myhtml.textContent = this.name;
			this.nameSpan = new WeakRef(myhtml);
			const decoration = this.renderIcon();
			button.appendChild(decoration);
			button.appendChild(myhtml);
			button.onclick = (_) => {
				this.getHTML();
				showChat();
			};
			if (
				this.type === 2 &&
				isInstanceFeatureEnabled(this.localuser?.instanceConfig, "voice_enabled")
			) {
				const voiceUsers = document.createElement("div");
				div.append(voiceUsers);
				this.voiceUsers = new WeakRef(voiceUsers);
				this.updateVoiceUsers();
			}
		}
		div.appendChild(childrendiv);
		return div;
	}
	owner_id?: string;
	threadVis() {
		return (this.member && !this.threadData?.archived) || this.localuser.channelfocus === this;
	}
	async setUpVoice() {
		if (!this.voice) return;
		this.voice.onUserVol = (u) => {
			u.volume = this.localuser.getUserAudio(u.id) / 100;
		};
		this.voice.onMemberChange = async (memb, joined) => {
			if (typeof memb !== "string") {
				await Member.new(memb, this.guild);
			}

			const users = this.usersDiv.deref();
			if (users) {
				const user = await this.localuser.getUser(typeof memb === "string" ? memb : memb.id);
				if (joined) {
					this.makeUserBox(user, users);
				} else {
					this.destUserBox(user);
				}
			}

			this.updateVoiceUsers();
		};
		this.voice.onUserChange = (user, change) => {
			this.boxChange(user, change);
		};
		this.voice.onSpeakingChange = (id, speaking) => {
			const box = this.boxMap.get(id);
			if (box) {
				if (speaking) {
					box.classList.add("speaking");
				} else {
					box.classList.remove("speaking");
				}
			}
			const tray = this.voiceTray.get(id);
			if (tray && tray.parentElement) {
				const parent = tray.parentElement;
				const pfp = parent.children[0].getElementsByClassName("pfp")[0];
				if (!pfp) return;
				if (speaking) {
					pfp.classList.add("speaking");
				} else {
					pfp.classList.remove("speaking");
				}
			}
		};
	}
	voiceTray = new Map<string, HTMLDivElement>();
	async updateVoiceUsers() {
		const voiceUsers = this.voiceUsers.deref();
		if (!voiceUsers) return;
		if (!isInstanceFeatureEnabled(this.localuser?.instanceConfig, "voice_enabled")) {
			voiceUsers.innerHTML = "";
			return;
		}
		if (!this.voice) return;

		const html = (
			await Promise.all(
				this.voice.userids
					.entries()
					.toArray()
					.map(async ([id, obj]): Promise<[Member | undefined, typeof obj] | undefined> => {
						try {
							const user = await User.resolve(id, this.localuser);
							const member = await Member.resolveMember(user, this.guild);
							return [member, obj];
						} catch (e) {
							console.error("[updateVoiceUsers]", e);
							return undefined;
						}
					}),
			)
		).flatMap((entry) => {
			if (!entry) return [];
			const [member, obj] = entry;
			if (!member) {
				console.warn("This is weird, member doesn't exist :P");
				return [];
			}
			const div = document.createElement("div");
			userVolMenu.bindContextmenu(div, this.localuser, member.id);
			div.classList.add("voiceuser", "flexltr");
			const span = document.createElement("span");
			span.textContent = member.name;
			member.subName(span);

			const tray = document.createElement("div");
			tray.classList.add("flexltr", "voiceTray");

			div.append(member.user.buildpfp(member), span, tray);
			member.user.bind(div, member.guild);

			this.voiceTray.set(member.id, tray);
			this.boxChange(member.id, obj);
			return div;
		});

		voiceUsers.innerHTML = "";
		voiceUsers.append(...html);
	}
	get myhtml() {
		if (this.html) {
			return this.html.deref();
		} else {
			return;
		}
	}
	readbottom() {
		if (!this.unreadState()) {
			this.guild.unreads();
			return;
		}
		this.mentions = 0;
		const acked = this.trueLastMessageid;
		fetchRetryOnce(
			this.info.api + "/channels/" + this.id + "/messages/" + acked + "/ack",
			{method: "POST", headers: this.headers, body: JSON.stringify({})},
			// The server's read state goes where it's told: a retry after a newer ack moves it back.
			{shouldRetry: () => this.lastreadmessageid === acked},
		).catch(() => {}); // bookkeeping: nothing reacts to a failed ack
		const next = this.messages.get(this.idToNext.get(this.lastreadmessageid as string) as string);
		this.lastreadmessageid = this.trueLastMessageid;
		this.guild.unreads();
		this.unreads();
		if (next) {
			next.generateMessage();
		}
		this.infinite.toBottom();
	}
	static lastDragDiv = document.createElement("div");
	coatDropDiv(div: HTMLDivElement, container: HTMLElement | false = false) {
		div.style.position = "relative";
		div.ondragenter = (event) => {
			event.preventDefault();
		};
		const dragDiv = () => {
			if (Channel.lastDragDiv !== div) {
				Channel.lastDragDiv.classList.remove("dragTopView");
				Channel.lastDragDiv.classList.remove("dragBottomView");
			}
			Channel.lastDragDiv = div;
		};
		// A channel row wraps its own label button plus any threads (or voice users) below it:
		// measure against the label so the button's midpoint decides before/after and hovering
		// anywhere over the threads underneath always means after the channel.
		const upperHalf = (event: MouseEvent) =>
			inUpperHalf(event, div.querySelector<HTMLElement>(":scope > .channelbutton") ?? div);

		div.ondragover = (event) => {
			if (!Channel.dragged[0]) return;
			dragDiv();
			if (upperHalf(event)) {
				div.classList.add("dragTopView");
				div.classList.remove("dragBottomView");
			} else {
				div.classList.remove("dragTopView");
				div.classList.add("dragBottomView");
			}
			event.preventDefault();
		};
		div.ondragleave = () => {
			dragDiv();
			div.classList.remove("dragTopView");
			div.classList.remove("dragBottomView");
		};
		div.ondrop = (event) => {
			dragDiv();
			div.classList.remove("dragTopView");
			div.classList.remove("dragBottomView");
			const that = Channel.dragged[0];
			if (!that) return;
			event.preventDefault();
			const before = upperHalf(event);
			// thisy (the row the drop is relative to) and the anchors for placing the dragged
			// row are read before any mutation: bailing out afterwards would leave the model
			// moved with nothing sent or restored. The snapshot comes after the bail: a drop
			// that changes nothing must not cancel an in-flight drag's restore.
			let thisy = this as Channel;
			if (that.type === 4 && this.parent) {
				thisy = this.parent;
			}
			if (that === thisy) return;
			const useContainer = Boolean(container) && that.type !== 4 && !before;
			const needAnchors =
				!useContainer && Channel.dragged[1] !== undefined && !(this === thisy && this.type !== 4);
			const tdiv = needAnchors
				? ((div.parentElement as HTMLDivElement | null)?.parentElement as HTMLElement | null)
				: undefined;
			if (needAnchors && !tdiv) return;
			const restore = this.guild.snapshotLayout();
			if (useContainer) {
				// Places at the top of the category; moveInto places at the end.
				that.move_id = this.id;
				if (that.parent) {
					that.parent.children.splice(that.parent.children.indexOf(that), 1);
				} else {
					const i = this.guild.headchannels.indexOf(that);
					if (i !== -1) this.guild.headchannels.splice(i, 1);
				}
				that.parent = this;
				that.parent_id = this.id;
				(container as HTMLElement).prepend(Channel.dragged[1] as HTMLDivElement);
				this.children.unshift(that);
			} else {
				that.move_id = thisy.parent_id;
				if (that.parent) {
					that.parent.children.splice(that.parent.children.indexOf(that), 1);
				} else {
					const i = thisy.guild.headchannels.indexOf(that);
					if (i !== -1) thisy.guild.headchannels.splice(i, 1);
				}
				that.parent = thisy.parent;
				that.parent_id = thisy.parent?.id ?? null;
				if (that.parent) {
					const build: Channel[] = [];
					for (let i = 0; i < that.parent.children.length; i++) {
						build.push(that.parent.children[i]);
						if (that.parent.children[i] === thisy) {
							if (before) build.pop();
							build.push(that);
							if (before) build.push(thisy);
						}
					}
					that.parent.children = build;
				} else {
					const build: Channel[] = [];
					for (let i = 0; i < thisy.guild.headchannels.length; i++) {
						build.push(thisy.guild.headchannels[i]);
						if (thisy.guild.headchannels[i] === thisy) {
							if (before) build.pop();
							build.push(that);
							if (before) build.push(thisy);
						}
					}
					thisy.guild.headchannels = build;
				}
				if (Channel.dragged[1]) {
					if (this === thisy && this.type !== 4) {
						if (before) {
							div.before(Channel.dragged[1]);
						} else {
							div.after(Channel.dragged[1]);
						}
					} else {
						Channel.dragged[1].remove();
						if (before) {
							(tdiv as HTMLElement).before(Channel.dragged[1]);
						} else {
							(tdiv as HTMLElement).after(Channel.dragged[1]);
						}
					}
				}
			}
			void this.guild.calculateReorder(that.id, restore);
		};

		return div;
	}
	async createChannel(name: string, type: number): Promise<boolean> {
		const res = await apiFetch(this.info.api + "/guilds/" + this.guild.id + "/channels", {
			method: "POST",
			headers: this.headers,
			body: JSON.stringify({
				name,
				type,
				parent_id: this.id,
				permission_overwrites: [],
			}),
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
		this.guild.goToChannelDelay(body.id);
		return true;
	}
	async deleteChannel(): Promise<boolean> {
		const res = await apiFetch(this.info.api + "/channels/" + this.id, {
			method: "DELETE",
			headers: this.headers,
		}).catch(() => undefined);
		if (!res?.ok) {
			await showRefusal(res);
			return false;
		}
		return true;
	}
	setReplying(message: Message) {
		if (this.replyingto?.div) {
			this.replyingto.div.classList.remove("replying");
		}
		this.replyingto = message;
		const typebox = document.getElementById("typebox") as HTMLElement;
		typebox.focus();
		if (!this.replyingto?.div) return;
		this.replyingto.div.classList.add("replying");
		this.makereplybox();
	}
	makereplybox() {
		const replybox = document.getElementById("replybox") as HTMLElement;
		const typebox = document.getElementById("typebox") as HTMLElement;
		if (this.replyingto) {
			replybox.innerHTML = "";
			const span = document.createElement("span");
			span.textContent = I18n.replyingTo(isolate(this.replyingto.author.username));
			const X = document.createElement("button");
			X.onclick = (_) => {
				if (this.replyingto?.div) {
					this.replyingto.div.classList.remove("replying");
				}
				replybox.classList.add("hideReplyBox");
				this.replyingto = null;
				replybox.innerHTML = "";
				typebox.classList.remove("typeboxreplying");
				typebox.blur();
			};
			replybox.classList.remove("hideReplyBox");
			X.classList.add("cancelReply", "svgicon", "svg-x");
			replybox.append(span);
			replybox.append(X);
			typebox.classList.add("typeboxreplying");
		} else {
			replybox.classList.add("hideReplyBox");
			replybox.innerHTML = "";
			typebox.classList.remove("typeboxreplying");
		}
	}
	async getmessage(id: string): Promise<Message | undefined> {
		const message = this.messages.get(id);
		if (message) {
			return message;
		} else {
			// The id can come from another client's message_reference (the gateway relays it
			// verbatim), so only a bare snowflake goes into the URL: anything else — `..`
			// especially — would resolve into a different route than the one asked for.
			if (!/^\d+$/.test(id)) {
				return undefined;
			}
			const gety = await apiFetch(this.info.api + "/channels/" + this.id + "/messages/" + id, {
				headers: this.headers,
			}).catch(() => undefined);
			// A refusal (403, 404, 429) answers an error object at a non-ok status; the ok
			// gate drops it, a failed fetch, and a body that isn't JSON alike.
			const json: unknown = gety?.ok ? await gety.json().catch(() => undefined) : undefined;
			// The single-message route answers the message object itself: a deleted target
			// answers 404 — gone reads as gone, with no neighbor answer to filter out.
			if (!json || typeof json !== "object" || Array.isArray(json)) {
				return undefined;
			}
			// The answer must carry the id that was asked for; another message's object
			// never enters the channel's cache.
			if ((json as messagejson).id !== id) {
				return undefined;
			}
			return new Message(json as messagejson, this);
		}
	}
	async getMessages(id: string) {
		const m = await this.getmessage(id);
		if (!m) return;
		const waits: Promise<unknown>[] = [];
		let m1: string | undefined = m.id;
		for (let i = 0; i <= 50; i++) {
			if (!m1) {
				waits.push(this.grabBefore(id));
				break;
			}
			if ((this.idToNext.has(m1) && !this.idToNext.get(m1)) || this.lastmessage?.id === m1) break;
			m1 = this.idToNext.get(m1);
		}
		m1 = m.id;
		for (let i = 0; i <= 50; i++) {
			if (!m1) {
				waits.push(this.grabAfter(id));
				break;
			}
			if (this.idToPrev.has(m1) && !this.idToPrev.get(m1)) break;
			m1 = this.idToPrev.get(m1);
		}
		await Promise.all(waits);
	}
	/**
	 * Scrolls to and optionally flashes `id`, fetching surrounding messages if needed.
	 * When `opts.openIfClosed` is `false` without `opts.genid`, `Channel.genid` is snapshotted at
	 * entry and the call is dropped if any newer build (including this channel's) bumps `Channel.genid`.
	 */
	async focus(id: string, flash = true, opts?: {openIfClosed?: boolean; genid?: number}) {
		const openIfClosed = opts?.openIfClosed ?? true;
		const startGen = opts?.genid ?? Channel.genid;
		const stillCurrent = () => this.isCurrentBuild(startGen);
		if (!openIfClosed && !stillCurrent()) return;
		const prom = this.getMessages(id);

		let slow: unknown;
		try {
			slow = await Promise.race([prom, new Promise((res) => setTimeout(() => res(true), 300))]);
		} catch (e) {
			if (!openIfClosed && !stillCurrent()) return;
			throw e;
		}
		if (slow) {
			if (!openIfClosed && !stillCurrent()) {
				prom.catch(() => {});
				return;
			}
			const loading = document.getElementById("loadingdiv") as HTMLDivElement;
			Channel.regenLoadingMessages();
			loading.classList.add("loading");
			try {
				await prom;
			} catch (e) {
				if (!openIfClosed && !stillCurrent()) return;
				throw e;
			} finally {
				if (openIfClosed || stillCurrent()) {
					loading.classList.remove("loading");
				}
			}
		}

		if (!openIfClosed && !stillCurrent()) return;

		if (this.localuser.channelfocus !== this) {
			await this.getHTML(true);
		}
		// A deleted or unreadable target must not clear the scroller to jump to an empty slot;
		// if we just opened another channel above, its latest messages are already rendered.
		if (!this.messages.has(id)) return;

		try {
			await this.infinite.focus(id, flash, true);
		} catch {}
	}
	editLast() {
		let message: Message | undefined = this.lastmessage;
		while (message && !message.canEdit()) {
			message = this.messages.get(this.idToPrev.get(message.id) as string);
		}
		if (message) {
			message.setEdit();
		}
	}
	static genid: number = 0;
	nsfwPannel() {
		(document.getElementById("typebox") as HTMLDivElement).contentEditable = "" + false;
		(document.getElementById("upload") as HTMLElement).style.visibility = "hidden";
		(document.getElementById("typediv") as HTMLElement).style.visibility = "hidden";
		const messages = document.getElementById("scrollWrap") as HTMLDivElement;
		const messageContainers = Array.from(messages.getElementsByClassName("messagecontainer"));
		for (const thing of messageContainers) {
			thing.remove();
		}
		Channel.clearScrollWrapLeaks();
		const div = document.getElementById("sideDiv") as HTMLDivElement;
		div.innerHTML = "";
		const float = new Float("");
		const options = float.options;
		// nsfw_allowed is tri-state on Discord's wire (null = unattested); this fork's NOT NULL
		// column only ever sends true/false. false is an attested-minor account: the server derives
		// the flag from the birthdate on its DOB route, and this panel doesn't duplicate that flow —
		// attestation belongs to the account-level DOB flow, so the panel offers a way back instead.
		// Unknown values (null/undefined, a stock-Spacebar or event-merged absence) stay gated for
		// good per the shipped nsfwGated matrix, so they get the same back-only panel rather than a
		// Yes that could never pass the gate.
		if (this.localuser.user.nsfw_allowed !== true) {
			options.addTitle(I18n.channel.notAllowed());
			const buttons = options.addOptions("", {ltr: true});
			buttons.addButtonInput("", I18n.forum.back(), () => {
				window.history.back();
			});
		} else if (getSensitiveContentSync().nsfw === "block") {
			options.addTitle(I18n.channel.nsfwBlocked());
			const buttons = options.addOptions("", {ltr: true});
			buttons.addButtonInput("", I18n.forum.back(), () => {
				window.history.back();
			});
		} else {
			options.addTitle(I18n.channel.nsfwAsk());
			const buttons = options.addOptions("", {ltr: true});
			buttons.addButtonInput("", I18n.yes(), () => {
				this.perminfo.nsfwOk = true;
				this.reopen(true, true);
			});
			buttons.addButtonInput("", I18n.no(), () => {
				window.history.back();
			});
		}
		const html = float.generateHTML();
		html.classList.add("messagecontainer");
		messages.append(html);
	}
	/** Reopens this channel cleanly from scratch (e.g. after passing or clearing the NSFW gate):
	 * clears focus via `clearChannelFocus()` so the composer's draft and files are collected once
	 * before `getHTML` re-populates them. */
	private reopen(addstate: boolean, getMessages?: boolean) {
		this.localuser.clearChannelFocus();
		void this.getHTML(addstate, getMessages).catch(console.error);
	}
	unreadPins() {
		if (!this.last_pin_timestamp && !this.lastpin) return false;
		return this.last_pin_timestamp !== this.lastpin;
	}
	boxMap = new Map<string, HTMLElement>();
	liveMap = new Map<string, HTMLElement>();
	destUserBox(user: User) {
		const box = this.boxMap.get(user.id);
		if (!box) return;
		box.remove();
		this.boxMap.delete(user.id);
		const live = this.liveMap.get(user.id);
		if (live) {
			live.remove();
			this.liveMap.delete(user.id);
		}
	}
	boxVid(id: string, elm: HTMLVideoElement) {
		const box = this.boxMap.get(id);
		if (!box) return;
		const videos = Array.from(box.getElementsByTagName("video"));
		videos.forEach((_) => {
			if (_ !== elm) _.remove();
		});
		box.append(elm);
		if (!elm.paused && elm.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) {
			box.getElementsByClassName("vidloading")[0]?.remove();
			return;
		}
		// The overlay is per box, the listener per element: renegotiation can deliver a
		// replacement while the first element is still loading, so every arrival (re)arms
		// on itself. Repeat listeners are `once` and their extra removes are no-ops.
		// A replaced element has already been removed from `box`, so checking
		// `elm.parentElement === box` ignores a late `playing` from the evicted element.
		let loading = box.getElementsByClassName("vidloading")[0];
		if (!loading) {
			loading = document.createElement("div");
			loading.classList.add("vidloading");
			loading.setAttribute("role", "status");
			// Dots first: .dot:nth-child(2/3) stagger the pulse by child INDEX, so the
			// visually-hidden label must not precede them.
			for (let i = 0; i < 3; i++) {
				const dot = document.createElement("span");
				dot.classList.add("dot");
				loading.append(dot);
			}
			const label = document.createElement("span");
			label.classList.add("visually-hidden");
			label.textContent = I18n.vc.videoLoading();
			loading.append(label);
			box.append(loading);
		}
		elm.addEventListener(
			"playing",
			() => {
				if (elm.parentElement === box) loading.remove();
			},
			{once: true},
		);
	}
	makeBig(box: HTMLElement) {
		const par = box.parentElement;
		if (!par) return;
		if (par.children[0] !== box || !box.classList.contains("bigBox")) {
			box.classList.add("bigBox");
			if (par.children[0] !== box) {
				par.children[0].classList.remove("bigBox");
			}
		} else {
			par.children[0].classList.remove("bigBox");
		}
		par.prepend(box);
	}
	decorateLive(id: string) {
		if (!this.voice) return;
		const box = this.liveMap.get(id);
		if (!box) return;
		box.innerHTML = "";
		if (!isInstanceFeatureEnabled(this.localuser?.instanceConfig, "voice_screenShare_enabled")) {
			return;
		}
		const live = this.voice.getLive(id);
		const self = id === this.localuser.user.id;
		if (!this.voice.open) {
			const span = document.createElement("span");
			span.textContent = I18n.vc.joinForStream();
			box.append(span);
		} else if (live) {
			const leave = document.createElement("button");
			leave.classList.add("leave");
			leave.textContent = self ? I18n.vc.stopstream() : I18n.vc.leavestream();
			leave.onclick = (e) => {
				e.stopImmediatePropagation();
				if (self) {
					this.voice?.stopStream();
				} else {
					this.voice?.leaveLive(id);
				}
			};
			box.append(live, leave);
		} else if (!self) {
			const joinB = document.createElement("button");
			joinB.textContent = I18n.vc.joinstream();
			joinB.classList.add("joinb");
			box.append(joinB);
			joinB.onclick = () => {
				if (!this.voice) return;
				box.innerHTML = "";
				const span = document.createElement("span");
				span.textContent = I18n.vc.joiningStream();
				box.append(span);
				this.voice.joinLive(id);
			};
		}
	}
	purgeVid(id: string) {
		const box = this.boxMap.get(id);
		if (!box) return;
		box.getElementsByClassName("vidloading")[0]?.remove();
		const videos = Array.from(box.getElementsByTagName("video"));
		videos.forEach((_) => _.remove());
	}
	boxChange(id: string, change: {deaf: boolean; muted: boolean; video: boolean; live: boolean}) {
		const box = this.boxMap.get(id);

		if (!this.voice) return;
		if (box) {
			console.warn("purge:" + id);
			const vid = this.voice.videos.get(id);
			if (vid && change.video) {
				this.boxVid(id, vid);
			} else if (!change.video) {
				this.purgeVid(id);
			}
			Array.from(box.getElementsByClassName("statBub")).forEach((_) => _.remove());
			const statBub = document.createElement("div");
			statBub.classList.add("statBub");
			if (change.muted) {
				const span = document.createElement("span");
				span.classList.add("svg-micmute");
				statBub.append(span);
				box.append(statBub);
			} else if (change.video) {
				const span = document.createElement("span");
				span.classList.add("svg-video");
				statBub.append(span);
				box.append(statBub);
			}
		}

		const live = this.liveMap.get(id);
		const screenShareEnabled = isInstanceFeatureEnabled(
			this.localuser?.instanceConfig,
			"voice_screenShare_enabled",
		);
		if (live && (!change.live || !screenShareEnabled)) {
			live.remove();
			this.liveMap.delete(id);
		} else if (!live && change.live && screenShareEnabled && box) {
			const livediv = document.createElement("div");
			this.liveMap.set(id, livediv);
			livediv.onclick = () => {
				this.makeBig(livediv);
			};
			box.parentElement?.prepend(livediv);
			this.decorateLive(id);
		}

		const tray = this.voiceTray.get(id);
		if (tray) {
			console.warn("tray build", tray, change);
			tray.innerHTML = "";
			if (change.muted) {
				const span = document.createElement("span");
				span.classList.add("svg-micmute");
				tray.append(span);
			}
			if (change.video) {
				const span = document.createElement("span");
				span.classList.add("svg-video");
				tray.append(span);
			}
		}
	}
	async makeUserBox(user: User, users: HTMLElement) {
		const memb = Member.resolveMember(user, this.guild);
		const box = document.createElement("div");
		userVolMenu.bindContextmenu(box, this.localuser, user.id);
		box.onclick = () => {
			this.makeBig(box);
		};
		this.boxMap.set(user.id, box);
		if (typeof user.accent_color === "number" && Number.isFinite(user.accent_color)) {
			box.style.setProperty(
				"--accent_color",
				`#${user.accent_color.toString(16).padStart(6, "0")}`,
			);
		}
		memb.then((_) => {
			if (!_) return;
			if (typeof _.accent_color === "number" && Number.isFinite(_.accent_color)) {
				box.style.setProperty("--accent_color", `#${_.accent_color.toString(16).padStart(6, "0")}`);
			}
		});

		box.append(user.buildpfp(this.guild));

		const span = document.createElement("span");
		span.textContent = user.name;
		memb.then((_) => {
			if (!_) {
				user.subName(span);
				return;
			}
			_.subName(span);
			span.textContent = _.name;
		});
		span.classList.add("voiceUsername");
		box.append(span);
		users.append(box);
		if (!this.voice) return;
		const change = this.voice.userids.get(user.id);
		if (!change) return;
		this.boxChange(user.id, change);
	}
	usersDiv = new WeakRef(document.createElement("div"));
	async setUpVoiceArea() {
		if (!isInstanceFeatureEnabled(this.localuser?.instanceConfig, "voice_enabled")) return;
		if (!this.voice) throw new Error("voice not found?");
		const voiceArea = document.getElementById("voiceArea") as HTMLElement;
		const buttonRow = document.createElement("div");
		buttonRow.classList.add("flexltr", "buttonRow");
		const updateMicIcon = () => {
			mspan.classList.remove("svg-micmute", "svg-mic");
			mspan.classList.add(this.localuser.mute ? "svg-micmute" : "svg-mic");
			mute.setAttribute("aria-pressed", String(this.localuser.mute));
		};

		const muteGroup = document.createElement("div");
		muteGroup.classList.add("muteVoiceGroup");

		const mute = document.createElement("button");
		mute.type = "button";
		mute.setAttribute("aria-label", I18n.muteMic());
		const mspan = document.createElement("span");
		mute.append(mspan);
		updateMicIcon();
		this.localuser.updateOtherMic = updateMicIcon;
		mute.onclick = () => {
			this.localuser.mute = !this.localuser.mute;
			this.localuser.updateMic();
		};
		mute.classList.add("muteVoiceIcon");

		const muteOpt = document.createElement("button");
		muteOpt.type = "button";
		muteOpt.classList.add("muteOptDiv");
		muteOpt.setAttribute("aria-label", I18n.Voice.chooseMic());
		muteOpt.setAttribute("aria-haspopup", "dialog");
		muteOpt.setAttribute("aria-expanded", "false");
		const mOptSpan = document.createElement("span");
		mOptSpan.classList.add("svg-category");
		muteOpt.append(mOptSpan);
		muteGroup.append(mute, muteOpt);
		let micMenuSeq = 0;
		let openMicMenu: HTMLElement | undefined;
		muteOpt.onclick = async (e) => {
			e.preventDefault();
			e.stopImmediatePropagation();
			const byKey = fromKeyboard(e);
			const seq = ++micMenuSeq;
			const menu = new Contextmenu<void, void>("");
			const mics = await this.localuser.getAudioDeviceList();
			if (seq !== micMenuSeq || !muteOpt.isConnected) return;
			for (const mic of mics) {
				menu.addButton(
					mic.label,
					() => {
						this.localuser.setNewDefualtDevice(mic.deviceId);
					},
					{
						icon: {
							css:
								mic.deviceId === this.localuser.getDefaultAudio() ? "svg-select" : "svg-noSelect",
						},
					},
				);
			}
			const box = muteOpt.getBoundingClientRect();
			const div = menu.makemenu(box.left, box.top - 34 - getViewportHeight());
			if (div) {
				openMicMenu = div;
				muteOpt.setAttribute("aria-expanded", "true");
				Contextmenu.onClose(div, () => {
					if (openMicMenu === div) {
						openMicMenu = undefined;
						muteOpt.setAttribute("aria-expanded", "false");
					}
				});
				if (byKey) enterMenu(div, muteOpt);
			}
		};

		const updateCallIcon = () => {
			cspan.classList.remove("svg-call", "svg-hangup");
			cspan.classList.add(this.voice?.open ? "svg-hangup" : "svg-call");
			call.setAttribute("aria-label", this.voice?.open ? I18n.Voice.leave() : I18n.Voice.join());
		};
		const call = document.createElement("button");
		call.type = "button";
		const cspan = document.createElement("span");
		call.append(cspan);
		updateCallIcon();
		call.onclick = async () => {
			if (this.voice?.userids.has(this.localuser.user.id)) {
				this.voice.leave();
			} else if (this.voice) {
				await this.localuser.joinVoice(this);
			}
			updateCallIcon();
		};
		call.classList.add("callVoiceIcon");

		const updateVideoIcon = () => {
			const on = Boolean(this.localuser.voiceFactory?.video);
			vspan.classList.remove("svg-video", "svg-novideo");
			vspan.classList.add(on ? "svg-video" : "svg-novideo");
			video.setAttribute("aria-pressed", String(on));
		};
		const video = document.createElement("button");
		video.type = "button";
		video.setAttribute("aria-label", I18n.Voice.camera());
		const vspan = document.createElement("span");
		video.append(vspan);
		updateVideoIcon();
		video.onclick = async () => {
			if (!this.voice) return;
			if (!this.voice.open) return;
			if (this.localuser.voiceFactory?.video) {
				this.voice.stopVideo();
			} else {
				const cam = await navigator.mediaDevices.getUserMedia({
					video: {
						advanced: [
							{
								aspectRatio: 1.75,
							},
						],
					},
				});
				if (!cam) return;
				this.voice.startVideo(cam);
			}
			updateVideoIcon();
		};
		video.classList.add("callVoiceIcon");

		const screenShareEnabled = isInstanceFeatureEnabled(
			this.localuser?.instanceConfig,
			"voice_screenShare_enabled",
		);
		let live: HTMLButtonElement | undefined;
		let updateLiveIcon = () => {};
		if (screenShareEnabled) {
			live = document.createElement("button");
			live.type = "button";
			live.setAttribute("aria-label", I18n.Voice.shareScreen());
			const lspan = document.createElement("span");
			updateLiveIcon = () => {
				const on = Boolean(this.voice?.isLive());
				lspan.classList.remove("svg-stream", "svg-stopstream");
				lspan.classList.add(on ? "svg-stopstream" : "svg-stream");
				live?.setAttribute("aria-pressed", String(on));
			};
			live.append(lspan);
			updateLiveIcon();
			live.onclick = async () => {
				if (!isInstanceFeatureEnabled(this.localuser?.instanceConfig, "voice_screenShare_enabled"))
					return;
				if (!this.voice?.open) return;
				if (this.voice?.isLive()) {
					this.voice?.stopStream();
				} else {
					const stream = await navigator.mediaDevices.getDisplayMedia();
					await this.voice?.createLive(stream);
				}
				updateLiveIcon();
			};
			live.classList.add("callVoiceIcon");
		}

		const updateChatButton = () => {
			chat.setAttribute("aria-expanded", String(this.voiceMode === "ChatAndVoice"));
		};
		const chat = document.createElement("button");
		chat.type = "button";
		chat.setAttribute("aria-label", I18n.Voice.chat());
		chat.setAttribute("aria-controls", "chatArea");
		const chatspan = document.createElement("span");
		chatspan.classList.add("svg-frmessage");
		chat.append(chatspan);
		updateChatButton();
		chat.onclick = async () => {
			this.voiceMode = this.voiceMode === "VoiceOnly" ? "ChatAndVoice" : "VoiceOnly";
			updateChatButton();
			const chatArea = document.getElementById("chatArea") as HTMLElement;
			if (this.voiceMode === "VoiceOnly") {
				chatArea.style.setProperty("display", "none");
				return;
			}
			chatArea.style.removeProperty("display");
			// The chat area holds the age gate's panel: answering it is what opens the messages.
			if (this.nsfwGated()) return;
			// Not through getHTML: this channel already has focus, so that's a re-tap, which
			// builds nothing, and a new page in the history for what's still the same channel.
			await this.openMessages(++Channel.genid, true);
			this.chatShown();
		};
		chat.classList.add("callVoiceIcon");

		if (live) {
			buttonRow.append(muteGroup, video, live, call, chat);
		} else {
			buttonRow.append(muteGroup, video, call, chat);
		}

		const users = document.createElement("div");
		const mut = new MutationObserver(() => {
			const arr = Array.from(users.children);
			const box = arr.find((_) => _.classList.contains("bigBox"));
			if (box && arr[0] !== box) {
				users.prepend(box);
			}
		});
		mut.observe(users, {
			childList: true,
		});
		users.classList.add("voiceUsers");

		this.voice.userids.forEach(async (_, id) => {
			const user = await this.localuser.getUser(id);
			this.makeUserBox(user, users);
		});
		[...this.liveMap].forEach(([_, box]) => {
			users.prepend(box);
		});
		this.usersDiv = new WeakRef(users);

		voiceArea.append(users, buttonRow);
		this.voice.onVideo = (vid, id) => {
			this.localuser.regenVoiceIcons();
			this.boxVid(id, vid);
			updateVideoIcon();
		};
		this.voice.onGotStream = (_vid, id) => {
			this.localuser.regenVoiceIcons();
			updateLiveIcon();
			this.decorateLive(id);
		};
		this.voice.onconnect = () => {
			updateCallIcon();
			if (!this.voice) return;
			for (const [_, user] of this.voice.users) {
				this.decorateLive(user);
			}
		};
		this.voice.onLeaveStream = (id) => {
			this.decorateLive(id);
			updateLiveIcon();
			this.localuser.regenVoiceIcons();
		};

		this.voice.onLeave = () => {
			updateCallIcon();
			updateVideoIcon();
			for (const [id] of this.boxMap) {
				this.purgeVid(id);
			}
			if (!this.voice) return;
			for (const [_, user] of this.voice.users) {
				this.decorateLive(user);
			}
		};
	}
	files: Blob[] = [];
	htmls = new WeakMap<Blob, HTMLElement>();
	textSave = "";
	/** Its key in the draft store; forgetDrafts relies on the shape. */
	private get draftStorageId() {
		return `${this.localuser.userinfo.uid}:${this.id}`;
	}
	private getStoredDraft() {
		try {
			const raw = localStorage.getItem(DRAFT_STORAGE_KEY);
			if (!raw) return "";
			const parsed = JSON.parse(raw) as {[key: string]: string};
			return parsed[this.draftStorageId] || "";
		} catch {
			return "";
		}
	}
	/** Text this channel's composer would open with. A rebuilt channel that hasn't been opened yet
	 * has it only in storage. */
	get hasDraft() {
		return !!(this.textSave || this.getStoredDraft());
	}
	/** This channel as the account has it now: a READY rebuild replaces the object, and work begun
	 * on the old one finishes after that. */
	private get live(): Channel {
		return this.localuser?.channelids?.get(this.id) ?? this;
	}
	private setStoredDraft(content: string) {
		let parsed: {[key: string]: string} = {};
		try {
			const raw = localStorage.getItem(DRAFT_STORAGE_KEY);
			const stored: unknown = raw ? JSON.parse(raw) : {};
			if (stored && typeof stored === "object" && !Array.isArray(stored)) {
				parsed = stored as {[key: string]: string};
			}
		} catch {}
		if (content) {
			parsed[this.draftStorageId] = content;
		} else {
			delete parsed[this.draftStorageId];
		}
		trySetItem(DRAFT_STORAGE_KEY, JSON.stringify(parsed));
	}
	setDraft(content: string) {
		this.textSave = content;
		this.setStoredDraft(content);
	}
	/** Refused text typed somewhere that's gone (a popout) comes back to this channel's composer,
	 * or its draft when it isn't open. False when that would overwrite what's there, or join files
	 * waiting there and send with them. */
	putBackRefused(content: string): boolean {
		if (this.live !== this) return this.live.putBackRefused(content);
		if (this.localuser.channelfocus !== this) {
			if (!draftIsFree(this)) return false;
			this.setDraft(content);
			return true;
		}
		const typebox = document.getElementById("typebox") as CustomHTMLDivElement;
		if (typebox.textContent || document.getElementById("pasteimage")?.childElementCount)
			return false;
		typebox.textContent = content;
		typebox.markdown.txt = content;
		typebox.markdown.boxupdate(Infinity);
		this.setDraft(content);
		return true;
	}
	collectBox() {
		const typebox = document.getElementById("typebox") as CustomHTMLDivElement | null;
		const [files, htmls] = this.localuser.fileExtange([], new WeakMap<Blob, HTMLElement>());
		this.files = files;
		this.htmls = htmls;
		if (typebox) {
			// Matches index.ts's syncCurrentDraft: slash-command chips in #typebox are owned by
			// curCommand and re-rendered on return, so they must not overwrite the text draft.
			if (!this.curCommand) {
				this.setDraft(MarkDown.gatherBoxText(typebox));
			}
			typebox.textContent = "";
			if (typebox.markdown) {
				// Keep MarkDown.rawString in step with the cleared DOM (mdBox's updateSend reads it).
				typebox.markdown.txt = "";
			}
		}
	}
	curCommand?: Command;
	curWatch = () => {};
	private static readonly COMMAND_WATCH_EVENTS = ["keydown", "keyup", "input"] as const;
	/** Drops this channel's command state: the command's per-channel state is forgotten, the
	 * pointer and the typebox watch go, so a later start begins clean and a submitted command
	 * can't re-send. Safe on an unfocused channel — it touches the shared `#typebox` only to
	 * remove the watch listeners this channel itself added (`this.curWatch`). */
	private dropCommandState() {
		this.curCommand?.forgetChannel(this);
		this.curCommand = undefined;
		const typebox = document.getElementById("typebox") as CustomHTMLDivElement;
		for (const type of Channel.COMMAND_WATCH_EVENTS) {
			typebox.removeEventListener(type, this.curWatch);
		}
	}
	/** Re-enables the shared composer after command mode ends (on exit, submit, or backspacing out
	 * of the command). Only for the focused channel — the typebox belongs to it. */
	private finishCommandUi(typebox: CustomHTMLDivElement, clearBox: boolean) {
		typebox.markdown.boxEnabled = true;
		if (clearBox) typebox.innerHTML = "";
		typebox.markdown.boxupdate();
		if (clearBox) {
			// The branch picker's popup is offered on insert, so the default bail gesture is
			// Backspace with it open: clear it or its ghost rows eat the next Enter.
			document.getElementById("searchOptions")?.replaceChildren();
		}
		// Leaving command mode returns to a normal draft, so any send/attachment notice from the
		// command (or earlier attempt) is intentionally cleared alongside restoring `#upload`.
		Channel.clearSendError();
		this.refreshUploadButton();
		if (clearBox) typebox.focus();
	}
	/** Restores the shared composer after command mode: chips and the command front go, the
	 * composer types again. Only for the focused channel — the typebox belongs to it. */
	private restoreComposer() {
		this.finishCommandUi(document.getElementById("typebox") as CustomHTMLDivElement, true);
	}
	/** Tears command mode down: drops this channel's command state and restores the composer. */
	exitCommand() {
		this.dropCommandState();
		this.restoreComposer();
	}
	/** The command whose POST is in flight: a second Enter or send tap must not run it twice. */
	private submittingCommand?: Command;
	async submitCommand() {
		const cmd = this.curCommand;
		if (!cmd || this.submittingCommand === cmd) return;
		this.submittingCommand = cmd;
		try {
			const typebox = document.getElementById("typebox") as CustomHTMLDivElement;
			if (await cmd.submit(typebox, this)) {
				// Only tear down what's still there: the user may have bailed (or started
				// something else) while the POST was in flight.
				if (this.curCommand === cmd) {
					// The command was consumed either way: drop its state even when the user
					// has since left the channel (a kept state would re-render the submitted
					// command on returning, one Enter from sending it a second time). The
					// composer DOM belongs to the focused channel — restore it only while
					// this one holds it.
					this.dropCommandState();
					if (this.localuser.channelfocus === this) this.restoreComposer();
				}
			}
		} finally {
			if (this.submittingCommand === cmd) this.submittingCommand = undefined;
		}
	}
	startCommand(command: Command, branch?: string) {
		this.curCommand = command;
		const typebox = document.getElementById("typebox") as CustomHTMLDivElement;
		typebox.markdown.boxEnabled = false;
		// input reads every edit, keyed or not (a cut, dictation); keyup follows the caret, for a
		// key that edited nothing. keydown clears the mark so an edit with no key before it can't
		// swallow a later key's keyup.
		let edited = false;
		const func = (e?: Event) => {
			if (e?.type === "keydown") {
				edited = false;
				return;
			}
			if (e?.type === "input") edited = true;
			else if (edited) return;
			// Escape closes the option popup (handleEnter clears it first); refreshing the
			// offer on this same keyup would reopen it out from under the close.
			if (e instanceof KeyboardEvent && e.key === "Escape") return;
			const node = window.getSelection()?.focusNode;
			if (this.localuser.channelfocus === this) {
				const out = command.collect(typebox, this, node || undefined);
				if (!out) {
					if (this.curCommand === command) this.curCommand = undefined;
					for (const type of Channel.COMMAND_WATCH_EVENTS) {
						typebox.removeEventListener(type, func);
					}
					this.finishCommandUi(typebox, false);
				}
			}
		};
		this.curWatch = func;
		for (const type of Channel.COMMAND_WATCH_EVENTS) {
			typebox.addEventListener(type, func);
		}
		command.render(typebox, this);
		this.refreshUploadButton();
		// The picker's subcommand rows ("/name sub") start the command with the branch
		// already chosen.
		if (branch) command.prePick(this, branch);
	}
	isForum() {
		return this.type === 15 || this.type === 16;
	}
	/** What keeps this post's row up to date: one at a time, as only one list shows it. */
	private rowUpdate?: () => void;
	async renderThread(update = true) {
		let div = document.createElement("div");
		div.dataset.post = this.id;
		if (update) {
			if (this.rowUpdate) this.updateEvents.delete(this.rowUpdate);
			const up = async () => {
				if (!document.contains(div)) {
					this.updateEvents.delete(up);
					// Closed, or not up yet: a list still being drawn has to draw this change too.
					this.parent?.postsChanged?.();
					return;
				}
				const c = await this.renderThread(false);
				if (!c) return;
				div.after(c);
				div.remove();
				div = c;
			};
			this.updateEvents.add(up);
			this.rowUpdate = up;
		}
		div.classList.add("flexttb", "forumPostBody");
		div.onclick = (e) => {
			if (e.button === 0) this.getHTML();
		};
		Channel.contextmenu.bindContextmenu(div, this, undefined);
		const tags = document.createElement("div");
		tags.classList.add("flexltr", "tagDiv");
		for (const tagid of this.appliedTags) {
			const tag = this.parent?.availableTags.find((tag) => tag.id === tagid);
			if (!tag) continue;
			tags.append(tag.makeHTML());
		}
		div.append(tags);

		const title = document.createElement("h3");
		title.textContent = new MarkDown(this.name).makeHTML().textContent;
		div.append(title);

		const member =
			(await this.localuser.getMember(this.owner_id as string, this.guild.id)) ||
			(await User.resolve(this.owner_id as string, this.localuser));
		const message = this.localuser.messages.get(this.id);

		const name = document.createElement("span");
		name.classList.add("forumUsername");
		name.textContent = (member?.name || I18n.user.deleted()) + ": ";

		const messageContent = document.createElement("span");
		messageContent.classList.add("messageForumContent");
		if (message) {
			const raw = message.content.rawString;
			const preview =
				raw.length <= FORUM_MESSAGE_PREVIEW_MAX_LENGTH
					? raw
					: raw.slice(0, FORUM_MESSAGE_PREVIEW_MAX_LENGTH - 3) + "...";
			messageContent.append(
				new MarkDown(preview, message.channel, {
					everyoneChips: message.content.everyoneChips,
				}).makeHTML(),
			);
		} else {
			messageContent.textContent = I18n.message.deleted();
		}

		const mrow = document.createElement("div");
		mrow.classList.add("flexltr");
		mrow.append(name, messageContent);
		div.append(mrow);

		const micon = document.createElement("span");
		micon.classList.add("svg-frmessage", "svgicon");

		const mcount = document.createElement("span");
		mcount.textContent = this.messageCount + "";

		const msep = document.createElement("span");
		msep.classList.add("msep");

		const mtime = document.createElement("span");
		const updateTime = () => {
			mtime.textContent = MarkDown.relTime(
				new Date(
					this.lastmessageid ? SnowFlake.stringToUnixTime(this.lastmessageid) : this.getUnixTime(),
				),
				() => {
					if (!document.contains(mtime)) return;
					updateTime();
				},
			);
		};
		updateTime();

		const lrow = document.createElement("div");
		lrow.classList.add("forumMessageRow", "flexltr");

		lrow.append(micon, mcount, msep, mtime);
		div.append(lrow);

		return div;
	}
	appliedTags = [] as string[];
	forumFilters = {
		sortActive: true,
		recentFirst: true,
		tagMatchAll: false,
		tags: [] as string[],
	};
	hasFetchedForForum = false;
	/** The post-data fetch on its way, shared by searches started meanwhile (opening, typing). */
	private forumFetch?: Promise<void>;
	/** Gives this category's channels (not threads) its permission overwrites, then says it did,
	 * or why a channel didn't take them. */
	async syncPermsToChildren() {
		const overwrites: {id: string; type: OverwriteType; allow: string; deny: string}[] = [];
		for (const [id, perms] of this.permission_overwrites) {
			overwrites.push({
				id,
				type: this.overwriteType(id),
				allow: perms.allow.toString(),
				deny: perms.deny.toString(),
			});
		}
		const promises: Promise<Response | undefined>[] = [];
		for (const child of this.children) {
			if (child.isThread()) continue;
			promises.push(
				apiFetch(this.info.api + "/channels/" + child.id, {
					method: "PATCH",
					headers: this.headers,
					body: JSON.stringify({permission_overwrites: overwrites}),
				}).catch(() => undefined),
			);
		}
		const answers = await Promise.all(promises);
		const failed = answers.findIndex((res) => !res?.ok);
		if (failed !== -1) return showRefusal(answers[failed]);
		new Dialog(I18n.channel.syncPermsSuccess()).show();
	}
	/** This post's tags being saved: the ones picked, the ones the server holds, and what marks the
	 * picked ones in the dialog opened last. */
	private tagSave?: {picked: string[]; accepted: string[]; mark: () => void};
	/** Sends the picked tags, one request at a time, as the server may apply two in either order:
	 * clicks made while one is out go together in the next. */
	private async saveTags(edit: NonNullable<Channel["tagSave"]>) {
		// editTags() reuses this.tagSave while a save is running, so only one edit exists at a time.
		if (this.tagSave) return;
		this.tagSave = edit;
		try {
			while (edit.picked.join() !== edit.accepted.join()) {
				const sent = edit.picked;
				const res = await apiFetch(this.info.api + "/channels/" + this.id, {
					method: "PATCH",
					headers: this.headers,
					body: JSON.stringify({
						applied_tags: sent,
					}),
				}).catch(() => undefined);
				if (res?.ok) {
					// Without waiting for the gateway: the dialog may be opened again before it tells.
					this.appliedTags = edit.accepted = sent;
				} else if (edit.picked.join() === sent.join()) {
					// Back to what the server holds, not to an earlier unanswered click.
					edit.picked = edit.accepted;
					edit.mark();
					void showRefusal(res);
				}
			}
		} finally {
			this.tagSave = undefined;
		}
	}
	editTags() {
		const d = new Dialog(I18n.threads.editTags());
		if (!this.appliedTags || !this.parent) return;
		const mark = () => {
			for (const [id, elm] of tagElms) Tag.markPicked(elm, edit.picked.includes(id));
		};
		const availableIds = new Set(this.parent.availableTags.map((tag) => tag.id));
		// Closed and opened again with a request still out: goes on from its clicks.
		// Drop ids the parent forum no longer offers: they have no toggle button to remove them.
		const current = [...new Set(this.appliedTags.filter((id) => availableIds.has(id)))].sort();
		const edit = this.tagSave ?? {picked: current, accepted: current, mark};
		edit.mark = mark;

		const tags = document.createElement("div");
		tags.classList.add("forumTagSelect");
		const tagElms = new Map<string, HTMLButtonElement>();
		for (const tag of this.parent.availableTags.filter(
			(tag) => !tag.moderated || this.hasPermission("MANAGE_THREADS"),
		)) {
			const html = tag.makeButton(() => {
				edit.picked = edit.picked.includes(tag.id)
					? edit.picked.filter((id) => id !== tag.id)
					: [...edit.picked, tag.id].sort();
				mark();
				void this.saveTags(edit);
			});
			tagElms.set(tag.id, html);
			tags.append(html);
		}
		mark();
		const opt = d.options;
		opt.addHTMLArea(tags);
		d.show();
	}
	/** The most threads one post-data request may name (the server caps its schema to match). */
	static readonly postDataBatch = 100;
	async fetchForum() {
		const ids = this.children.map(({id}) => id);
		// One batch at a time: a big forum otherwise fires all its batches at once.
		for (let start = 0; start < ids.length; start += Channel.postDataBatch) {
			const res = await apiFetch(this.info.api + "/channels/" + this.id + "/post-data", {
				method: "POST",
				headers: this.headers,
				body: JSON.stringify({thread_ids: ids.slice(start, start + Channel.postDataBatch)}),
			});
			if (!res.ok) throw new Error(`Forum post data failed: HTTP ${res.status}`, {cause: res});
			const arr = (await res.json().catch(() => null)) as {
				threads?: Record<string, {first_message: null | messagejson; owner: null | memberjson}>;
			} | null;
			// An answer that isn't post data was still an answer: not "offline".
			if (!arr?.threads) {
				throw new Error(`Forum post data unreadable: HTTP ${res.status}`, {cause: res});
			}
			for (const [id, {first_message, owner}] of Object.entries(arr.threads)) {
				const child = this.children.find(({id: cid}) => cid === id);
				if (!child) continue;
				if (owner) Member.new(owner, this.guild);
				if (first_message) {
					const m = this.localuser.messages.get(first_message.id);
					if (!m) this.localuser.messages.set(first_message.id, new Message(first_message, child));
				}
			}
		}
		this.hasFetchedForForum = true;
	}

	// How far the server's archived posts have been read, per order, filter and text: the next
	// offset, and the last post it gave ("-1" once it has no more).
	umap = new Map<string, [number, string]>();
	search: [string, number, string][] = [];
	hasAllThreads = false;
	/** This forum's posts deleted since it loaded: an answer already on its way may still hold them,
	 * and an update to one may still follow its deletion. */
	private deletedPosts = new Set<string>();
	/** Whether this forum's post `id` was deleted since the forum loaded. */
	wasDeleted(id: string) {
		return this.deletedPosts.has(id);
	}
	/** How often a post left the server's archived list, or may have. */
	private archiveLosses = 0;

	/** A post of this forum was deleted: `post`, if it was known here. */
	postDeleted(id: string, post: Channel | undefined) {
		if (!this.isForum() || this.deletedPosts.has(id)) return;
		this.deletedPosts.add(id);
		if (post) this.postsChanged?.();
		// An open post isn't in the server's archived list.
		if (post && !post.threadData?.archived) return;
		this.archivedPostLeft(!!post);
	}

	/** An archived post of this forum may have been deleted or reopened. One known here as archived
	 * leaves the server's list a post shorter, so every search read so far goes on from one earlier:
	 * a post read twice is only skipped, one stepped over would be missing. That includes searches
	 * the post wasn't in: 25 of those send one back a whole page, which ends in the post it already
	 * had last, so `findMatches` ends its list there until it's drawn again. */
	archivedPostLeft(known: boolean) {
		if (!this.isForum()) return;
		this.archiveLosses++;
		if (!known) return;
		for (const read of this.umap.values()) read[0] = Math.max(0, read[0] - 1);
		for (const read of this.search) read[1] = Math.max(0, read[1] - 1);
	}

	private forumSearchKey(text: string) {
		const {recentFirst, sortActive, tagMatchAll, tags} = this.forumFilters;
		return JSON.stringify([recentFirst, sortActive, tagMatchAll, tags, text]);
	}

	/** Loads the server's next archived posts for this text and the filters set. False when it
	 * gave none to go on from: refused, unreachable or unreadable. */
	async fetchThreads(text: string, offset: number): Promise<boolean> {
		const filters = this.forumFilters;
		const uid = this.forumSearchKey(text);
		// Read now: the filters may change while the answer is on its way.
		const unfiltered = !text && !filters.tags.length;
		const lossesBefore = this.archiveLosses;
		const search = new URLSearchParams([
			["archived", "true"],
			["limit", "25"],
			["sort_by", filters.sortActive ? "last_message_time" : "creation_time"],
			["sort_order", filters.recentFirst ? "desc" : "asc"],
			["tag_setting", filters.tagMatchAll ? "match_all" : "match_some"],
			["offset", offset + ""],
			["tag", filters.tags.join(",")],
		]);
		if (text) search.set("name", text);
		let response: Response;
		try {
			response = await apiFetch(
				this.info.api + "/channels/" + this.id + "/threads/search?" + search,
				{
					headers: this.headers,
				},
			);
		} catch (e) {
			// No answer at all (offline, dead socket): nothing learned either, so the
			// posts already loaded are the list for now - like any refusal below.
			console.error("Forum post search failed:", e);
			return false;
		}
		// Refused (429, 403…): nothing learned, so the posts already loaded are the list for now.
		if (!response.ok) {
			console.error(`Forum post search failed: HTTP ${response.status}`);
			return false;
		}
		let res: {
			threads: channeljson[];
			members: memberjson[];
			messages: messagejson[];
			total_results: number;
			has_more: boolean;
		};
		try {
			res = await response.json();
		} catch {
			// A 2xx body that isn't JSON at all (a proxy's error page): nothing learned.
			console.error("Forum post search: the answer is not JSON");
			return false;
		}
		if (
			!res ||
			!Array.isArray(res.threads) ||
			!Array.isArray(res.messages) ||
			!Array.isArray(res.members)
		) {
			// A well-formed body of the wrong shape: nothing learned, not a crash.
			console.error("Forum post search: the answer has an unexpected shape");
			return false;
		}
		for (const threadjson of res.threads) {
			if (this.wasDeleted(threadjson.id)) continue;
			if (this.localuser.channelids.has(threadjson.id)) continue;
			const thread = new Channel(threadjson, this.guild);
			this.localuser.channelids.set(threadjson.id, thread);
			thread.resolveparent();
		}
		for (const message of res.messages) {
			const thread = this.localuser.channelids.get(message.channel_id);
			if (!thread) continue;
			const m = this.localuser.messages.get(message.id);
			if (!m) this.localuser.messages.set(message.id, new Message(message, thread));
		}
		for (const member of res.members) {
			Member.new(member, this.guild);
		}
		// Whether the server still counted the posts deleted or reopened meanwhile isn't known, so
		// this page may have skipped one: its place is still to be read.
		if (this.archiveLosses !== lossesBefore) return true;
		const lastid = res.has_more ? res.threads.at(-1)?.id : "-1";
		// "More", with none given to go on from.
		if (!lastid) return false;
		const arr = text ? this.search.find(([id]) => id === uid) : undefined;
		// Another search has read further while this answer was on its way.
		if ((arr?.[1] ?? this.umap.get(uid)?.[0] ?? 0) > offset) return true;
		if (text) {
			if (arr) {
				arr[1] = offset + 25;
				arr[2] = lastid;
			} else {
				this.search.push([uid, offset + 25, lastid]);
				if (this.search.length > 200) {
					this.search.shift();
				}
			}
		} else if (res.has_more || !unfiltered) {
			this.umap.set(uid, [offset + 25, lastid]);
		} else {
			this.umap.clear();
			this.search = [];
			this.hasAllThreads = true;
		}
		return true;
	}

	genCurSort(text: string, offset: number) {
		const match = this.forumMatches(text);
		return [match.slice(offset, offset + 25), !!match.at(offset + 25)] as const;
	}

	/** The loaded posts this text and the filters set match, in the order set. */
	private forumMatches(text: string) {
		const filters = this.forumFilters;
		text = text.toLowerCase();
		let match = this.children.filter((thread) => thread.name.toLowerCase().includes(text));
		const tagSet = new Set(filters.tags);
		if (tagSet.size)
			match = match.filter((thread) => {
				const tags = new Set(thread.appliedTags);
				if (filters.tagMatchAll) {
					return tagSet.isSubsetOf(tags);
				} else {
					return tags.intersection(tagSet).size;
				}
			});
		match.sort((c1, c2) => {
			const order = filters.sortActive
				? SnowFlake.compareIds(c1.lastmessageid || c1.id, c2.lastmessageid || c2.id)
				: SnowFlake.compareIds(c1.id, c2.id);
			return filters.recentFirst ? -order : order;
		});
		return match;
	}

	/** The page of posts at `offset`, and whether one follows it. The list mixes active posts with
	 * the archived ones read so far, so it's only sure up to the last post the server gave: reads
	 * on until that one is past this page, for as long as `wanted`. */
	async findMatches(
		text: string,
		offset: number,
		wanted: () => boolean,
	): Promise<readonly [Channel[], boolean]> {
		let before = "";
		while (!this.hasAllThreads && wanted()) {
			const uid = this.forumSearchKey(text);
			let [next, lastid] = this.umap.get(uid) ?? [0, ""];
			if (text) [, next, lastid] = this.search.find(([id]) => id === uid) ?? ["", 0, ""];
			if (lastid === "-1") break;
			if (lastid) {
				// The same last post again: this server doesn't page.
				if (lastid === before) break;
				// Reopened, it no longer says how far the archived posts go: its new message moved it.
				const at = this.forumMatches(text).findIndex(
					({id, threadData}) => id === lastid && threadData?.archived,
				);
				if (at >= offset + 25) break;
			}
			before = lastid;
			const losses = this.archiveLosses;
			if (!(await this.fetchThreads(text, next))) break;
			// A post was deleted or reopened meanwhile: the same place is asked for again.
			if (this.archiveLosses !== losses) before = "";
		}
		return this.genCurSort(text, offset);
	}
	/** The list drawn or on its way last: an earlier one, answered late, isn't drawn over it. */
	private forumPage?: symbol;
	/** Says a post of this forum came, went or changed, or the forum's tags did: its open list, if
	 * any, draws itself again. */
	postsChanged?: () => void;
	/** Says this forum's tags or your permissions in it may have changed: its open New post form, if
	 * any, draws the tags it offers again. */
	private newPostTagsChanged?: () => void;

	async forumSearch(text: string, div: HTMLDivElement) {
		if (!this.hasFetchedForForum) {
			try {
				await (this.forumFetch ??= this.fetchForum().finally(() => {
					this.forumFetch = undefined;
				}));
			} catch (e) {
				const refused = e instanceof Error && e.cause instanceof Response ? e.cause : undefined;
				// A clone: every search that shared the request reads the same refusal's body
				// (one fetchForum already read, an unreadable answer, gives its status).
				const reason = await refusalText(refused?.bodyUsed ? refused : refused?.clone());
				// Without the posts' first messages every preview would read as deleted: say why
				// there's no list, and offer another go (unless another search has fetched it since).
				if (!this.hasFetchedForForum) {
					const why = document.createElement("p");
					why.textContent = reason;
					const again = document.createElement("button");
					again.textContent = I18n.tryAgain();
					again.onclick = () => {
						again.disabled = true;
						void this.forumSearch(text, div).catch(console.error);
					};
					div.replaceChildren(why, again);
					return;
				}
			}
		}
		let offset = 0;
		let drawn = "";
		const drawPage = async (redraw: boolean, onReject?: () => void): Promise<void> => {
			const before = drawn;
			drawn = this.forumSearchKey(text);
			// A picked tag was removed elsewhere: this page is one of a list that's gone.
			if (redraw && offset && drawn !== before) return refilter();
			const asked = (this.forumPage = Symbol("forum page"));
			const latest = () => this.forumPage === asked && div.isConnected;
			let drew = false;
			try {
				const [match, more] = await this.findMatches(text, offset, latest);
				if (!latest()) return;
				// Every post of this page has gone: the page before it is the last one now.
				// Inner drawPage replaces `this.forumPage` before its first await, so outer
				// catch/finally see `latest() === false` and `onReject` still fires at most once.
				if (!match.length && offset) return flipPage(-25, onReject);
				await renderDiv(match, more, latest, redraw);
				drew = true;
			} catch (err) {
				if (latest()) onReject?.();
				throw err;
			} finally {
				if (!drew && latest()) pressed = undefined;
			}
		};
		// Rolls `offset` back to `prevOffset` on rejection so `offset` stays aligned with the page
		// still rendered in `div` (including a failed live-redraw step-back, which retries on the
		// next redraw).
		const flipPage = (by: number, onReject?: () => void) => {
			const prevOffset = offset;
			offset += by;
			div.scrollTop = 0;
			return drawPage(false, () => {
				offset = prevOffset;
				onReject?.();
			});
		};
		let stale = false;
		let following = false;
		// One redraw at a time, for everything that changed before it: a burst of new posts
		// neither draws once each nor keeps overtaking a draw that waits on a member lookup.
		const follow = async () => {
			stale = true;
			if (following) return;
			following = true;
			// Not once the forum is closed or another text typed: that search has its own list.
			const open = () => this.postsChanged === follow && div.isConnected;
			try {
				while (stale && open()) {
					await new Promise((res) => setTimeout(res, 100));
					stale = false;
					if (open()) await drawPage(true);
				}
			} finally {
				following = false;
				// Closed: let go of the list. Opening the forum again sets its own.
				if (this.postsChanged === follow && !div.isConnected) this.postsChanged = undefined;
			}
		};
		this.postsChanged = follow;
		// A changed filter or sort is a new list: it starts at its first page.
		const refilter = () => {
			offset = 0;
			return flipPage(0);
		};

		// The Next or Back button in use, until the page it asked for is drawn.
		let pressed: {button: HTMLButtonElement; by: number} | undefined;

		const pageButtonFocus = () => {
			const el = document.activeElement;
			if (
				el instanceof HTMLButtonElement &&
				div.contains(el) &&
				(el.dataset.page === "next" || el.dataset.page === "back")
			) {
				return {button: el, by: el.dataset.page === "next" ? 25 : -25};
			}
			return undefined;
		};

		const renderDiv = async (
			threads: Channel[],
			more: boolean,
			latest: () => boolean,
			redraw: boolean,
		) => {
			const sortRow = document.createElement("div");
			sortRow.classList.add("flexltr", "forumSortRow");
			// The reader's own pick draws this row again: the button they used keeps the focus.
			const focused = document.activeElement;
			const focusedFilter =
				!redraw && focused instanceof HTMLElement && div.contains(focused)
					? focused.dataset.filter
					: undefined;
			// A live redraw that steps back a page or refilters replaces the list with redraw=false;
			// keep track of Next/Back focus before replaceChildren detaches the old button row.
			if (!redraw && !pressed) pressed = pageButtonFocus();
			// A redraw the reader didn't ask for leaves the old list up until the new one is ready.
			if (!redraw) div.replaceChildren(sortRow);

			const cMenu = new Contextmenu<void, void>("sortAndStuff");
			const opts = I18n.forum.sortOptions;

			cMenu.addText(opts.sortby.title());
			cMenu.addButton(
				opts.sortby.recent(),
				() => {
					this.forumFilters.sortActive = true;
					void refilter().catch(console.error);
				},
				{
					icon: {
						css: this.forumFilters.sortActive ? "svg-select" : "svg-noSelect",
					},
				},
			);
			cMenu.addButton(
				opts.sortby.posted(),
				() => {
					this.forumFilters.sortActive = false;
					void refilter().catch(console.error);
				},
				{
					icon: {
						css: this.forumFilters.sortActive ? "svg-noSelect" : "svg-select",
					},
				},
			);
			cMenu.addSeperator();

			cMenu.addText(opts.sortOrder.title());
			cMenu.addButton(
				opts.sortOrder.recent(),
				() => {
					this.forumFilters.recentFirst = true;
					void refilter().catch(console.error);
				},
				{
					icon: {
						css: this.forumFilters.recentFirst ? "svg-select" : "svg-noSelect",
					},
				},
			);

			cMenu.addButton(
				opts.sortOrder.old(),
				() => {
					this.forumFilters.recentFirst = false;
					void refilter().catch(console.error);
				},
				{
					icon: {
						css: this.forumFilters.recentFirst ? "svg-noSelect" : "svg-select",
					},
				},
			);
			cMenu.addSeperator();

			cMenu.addText(opts.tagMatch.title());
			cMenu.addButton(
				opts.tagMatch.some(),
				() => {
					this.forumFilters.tagMatchAll = false;
					void refilter().catch(console.error);
				},
				{
					icon: {css: this.forumFilters.tagMatchAll ? "svg-noSelect" : "svg-select"},
				},
			);
			cMenu.addButton(
				opts.tagMatch.all(),
				() => {
					this.forumFilters.tagMatchAll = true;
					void refilter().catch(console.error);
				},
				{
					icon: {
						css: this.forumFilters.tagMatchAll ? "svg-select" : "svg-noSelect",
					},
				},
			);

			const sortOptionButton = document.createElement("button");
			sortOptionButton.textContent = opts.name();
			sortOptionButton.dataset.filter = "sort";

			sortOptionButton.onclick = (e) => {
				if (e.button !== 0) return;
				e.preventDefault();
				e.stopImmediatePropagation();
				const box = sortOptionButton.getBoundingClientRect();
				const menu = cMenu.makemenu(box.left, box.bottom + 6);
				if (menu && fromKeyboard(e))
					enterMenu(menu, sortOptionButton, () =>
						div.isConnected ? div.querySelector<HTMLElement>('[data-filter="sort"]') : null,
					);
			};

			const tags = document.createElement("div");
			tags.classList.add("forumTagSelect");

			const allMenu = new Contextmenu<void, void>("allTagMenu");

			for (const tag of this.availableTags) {
				const pick = () => {
					if (this.forumFilters.tags.includes(tag.id)) {
						this.forumFilters.tags = this.forumFilters.tags.filter((id) => id !== tag.id);
					} else if (this.availableTags.some(({id}) => id === tag.id)) {
						// Not one removed since: its button stays up until the redraw is ready.
						this.forumFilters.tags.push(tag.id);
						this.forumFilters.tags.sort();
					}
					void refilter().catch(console.error);
				};
				const html = tag.makeButton(pick);
				html.dataset.filter = tag.id;
				Tag.markPicked(html, this.forumFilters.tags.includes(tag.id));
				tags.append(html);
				allMenu.addButton(tag.name, pick, {
					icon: {css: this.forumFilters.tags.includes(tag.id) ? "svg-select" : "svg-noSelect"},
				});
			}

			const allTags = document.createElement("button");
			allTags.classList.add("allTagButton");
			allTags.textContent = I18n.forum.allTags();
			allTags.dataset.filter = "allTags";

			allTags.onclick = (e) => {
				if (e.button !== 0) return;
				e.preventDefault();
				e.stopImmediatePropagation();
				const box = allTags.getBoundingClientRect();
				const menu = allMenu.makemenu(box.right - window.innerWidth, box.bottom + 6);
				if (menu && fromKeyboard(e))
					enterMenu(menu, allTags, () =>
						div.isConnected ? div.querySelector<HTMLElement>('[data-filter="allTags"]') : null,
					);
			};

			sortRow.append(sortOptionButton, tags, allTags);
			if (focusedFilter) {
				[...sortRow.querySelectorAll("button")]
					.find((button) => button.dataset.filter === focusedFilter)
					?.focus({preventScroll: true});
			}

			const posts = await Promise.all(threads.map((_) => _.renderThread()));
			if (!latest()) return;

			const buttonRow = document.createElement("div");
			buttonRow.classList.add("flexltr", "forumButtonRow");

			const next = document.createElement("button");
			next.textContent = I18n.forum.next();
			next.dataset.page = "next";
			next.disabled = !more;
			const back = document.createElement("button");
			back.textContent = I18n.forum.back();
			back.dataset.page = "back";
			back.disabled = !offset;
			// One page per tap: these stay on show until the server has answered for the next page.
			const flip = (e: MouseEvent, button: HTMLButtonElement, by: number) => {
				// Held down, Enter would press the new page's button too.
				if (fromKeyboard(e)) ignoreHeldKey();
				// Noted now: a button that's off doesn't keep the focus.
				pressed = document.activeElement === button ? {button, by} : undefined;
				const wasNext = next.disabled;
				const wasBack = back.disabled;
				next.disabled = back.disabled = true;
				void flipPage(by, () => {
					if (next.isConnected) next.disabled = wasNext;
					if (back.isConnected) back.disabled = wasBack;
					if (
						pressed?.button === button &&
						focusStillIn(button) &&
						button.isConnected &&
						!button.disabled
					) {
						button.focus({preventScroll: true});
					}
				}).catch(() => {});
			};
			next.onclick = (e) => flip(e, next, 25);
			back.onclick = (e) => flip(e, back, -25);

			buttonRow.append(back, next);
			// Not if the reader has moved on from the button since.
			let flipped = pressed && focusStillIn(pressed.button) ? pressed : undefined;
			pressed = undefined;
			if (redraw) {
				if (!flipped) flipped = pageButtonFocus();
				const restore = holdPlace(div, !flipped);
				div.replaceChildren(sortRow, ...posts, buttonRow);
				restore();
			} else {
				// The sort row is up already; taking it out and back would drop the focus.
				div.append(...posts, buttonRow);
			}
			if (flipped) {
				const pair = flipped.by > 0 ? [next, back] : [back, next];
				// Both are off where the other pages' posts have gone meanwhile; sortOptionButton
				// may be scrolled off-screen above the list, so keep scroll position with preventScroll.
				[...pair, sortOptionButton].find((b) => !b.disabled)?.focus({preventScroll: true});
			}
		};
		await flipPage(0);
	}
	renderForum() {
		this.newPostTagsChanged = undefined;
		(document.getElementById("typediv") as HTMLElement).style.visibility = "hidden";
		const container = document.createElement("div");

		container.classList.add("messagecontainer", "flexttb", "forumBody");
		(document.getElementById("scrollWrap") as HTMLElement).append(container);
		const superContainer = document.createElement("div");
		superContainer.classList.add("forumHead", "flexttb");
		const headContainer = document.createElement("div");
		superContainer.append(headContainer);
		headContainer.classList.add("flexltr");
		container.append(superContainer);

		const icon = document.createElement("span");
		icon.classList.add("svgicon", "svg-search", "forumIcon");
		headContainer.append(icon);

		const text = document.createElement("input");
		text.type = "text";
		text.classList.add("forumSearch");
		headContainer.append(text);
		text.placeholder = I18n.forum.creorsear();

		const post = document.createElement("button");
		post.textContent = I18n.forum.newPost();
		post.classList.add("newPostForumButton");
		headContainer.append(post);

		post.onclick = () => {
			let posting = false;
			let pendingError: ReturnType<typeof setTimeout> | undefined;
			const errorText = document.createElement("span");
			errorText.classList.add("forumPostError");
			errorText.setAttribute("role", "alert");
			const clearError = () => {
				if (pendingError !== undefined) {
					clearTimeout(pendingError);
					pendingError = undefined;
				}
				errorText.textContent = "";
			};
			const showError = (msg: string, repeat = false) => {
				if (pendingError !== undefined) {
					clearTimeout(pendingError);
					pendingError = undefined;
				}
				if (repeat) {
					// Let the cleared state commit on a new macrotask so screen readers re-announce
					// identical text even when the tab is backgrounded (where rAF is paused).
					errorText.textContent = "";
					pendingError = setTimeout(() => {
						pendingError = undefined;
						errorText.textContent = msg;
					}, 0);
					return;
				}
				errorText.textContent = msg;
			};
			const postF = async () => {
				// One post per tap: a second tap while this one is out would post it twice.
				if (posting) return;
				const prevError = errorText.textContent || "";
				clearError();
				const failSync = (msg: string) => showError(msg, msg === prevError);
				if (this.flags & (1 << 4) && !tagList.length) {
					failSync(I18n.forum.errors.tagsReq());
					return;
				}
				const content = md.rawString;
				if (!content) {
					failSync(I18n.forum.errors.requireText());
					return;
				}
				const tooLong = tooLongReason(content, this.localuser.messageLimit);
				if (tooLong) {
					failSync(tooLong);
					return;
				}
				posting = true;
				post.disabled = true;
				let created: string | undefined;
				try {
					const res = await apiFetch(this.info.api + "/channels/" + this.id + "/threads", {
						method: "POST",
						headers: this.headers,
						body: JSON.stringify({
							name: text.value,
							applied_tags: tagList,
							message: {
								content,
							},
						}),
					});
					const json = (await res.json().catch(() => null)) as channeljson | null;
					if (!res.ok || !json?.id) {
						showError(
							sendErrorText(
								json as Parameters<typeof sendErrorText>[0],
								this.guild?.properties?.verification_level,
							),
						);
						return;
					}
					created = json.id;
				} catch {
					showError(I18n.requestFailed("offline"));
				} finally {
					posting = false;
					post.disabled = false;
				}
				if (created) this.localuser.showChannel(created);
			};
			post.onclick = postF;
			post.textContent = I18n.forum.post();
			const box = document.createElement("div");
			box.classList.add("messageEditContainer");
			const area = document.createElement("div");
			const sb = document.createElement("div");
			sb.style.position = "absolute";
			sb.style.width = "100%";
			const search = document.createElement("div");
			search.classList.add("searchOptions", "flexttb");
			area.classList.add("editMessage");
			try {
				area.contentEditable = "plaintext-only";
			} catch {
				area.contentEditable = "true";
			}
			const md = new MarkDown("", this, {keep: true, everyoneChips: () => true});
			area.append(md.makeHTML());
			area.addEventListener("keyup", (event) => {
				if (this.localuser.keyup(event)) return;
			});
			area.addEventListener("keydown", (event) => {
				this.localuser.keydown(event);
			});
			text.addEventListener("input", clearError);
			// Raw typing fires `input` on `area`; paste/programmatic `md.boxupdate` fires only `giveBox`'s callback.
			area.addEventListener("input", clearError);
			md.giveBox(area, (str, pre) => {
				clearError();
				this.localuser.search(search, md, str, pre);
			});
			sb.append(search);
			box.append(sb, area);
			superContainer.append(box);
			setTimeout(() => {
				area.focus();
				const fun = saveCaretPosition(area, Infinity);
				if (fun) fun();
			});
			box.oncontextmenu = (e) => {
				e.stopImmediatePropagation();
			};

			let tagList: string[] = [];

			const tags = document.createElement("div");
			tags.classList.add("forumTagSelect");
			let drawn = "";
			const drawTags = () => {
				const offered = this.availableTags.filter(
					(tag) => !tag.moderated || this.hasPermission("MANAGE_THREADS"),
				);
				const now = Tag.listKey(offered);
				if (now === drawn) return;
				drawn = now;
				// A picked tag that's gone has no button left to unpick it.
				tagList = tagList.filter((id) => offered.some((tag) => tag.id === id));
				tags.replaceChildren(
					...offered.map((tag) => {
						const html = tag.makeButton(() => {
							if (tagList.includes(tag.id)) {
								tagList = tagList.filter((id) => id !== tag.id);
							} else {
								tagList.push(tag.id);
								tagList.sort();
							}
							Tag.markPicked(html, tagList.includes(tag.id));
							clearError();
						});
						Tag.markPicked(html, tagList.includes(tag.id));
						return html;
					}),
				);
			};
			drawTags();
			superContainer.append(tags);
			this.newPostTagsChanged = () => {
				if (tags.isConnected) drawTags();
				else this.newPostTagsChanged = undefined;
			};
			superContainer.append(errorText);
		};

		const theadList = document.createElement("div");
		theadList.classList.add("flexttb", "forumList");
		container.append(theadList);

		let curidsearch = 0;
		text.oninput = async () => {
			const thisid = ++curidsearch;
			await new Promise((res) => setTimeout(res, 120));
			if (thisid !== curidsearch) return;
			void this.forumSearch(text.value, theadList).catch(console.error);
		};
		void this.forumSearch("", theadList).catch(console.error);
	}
	async getHTML(addstate = true, getMessages: boolean | void = undefined, aroundMessage?: string) {
		if (!this.visible) {
			// Awaited so the caller sees the visible fallback focused when this returns.
			await this.guild.loadChannel();
			return;
		}
		if (this.guild_id === "@me") {
			(this.owner as Guild & {freindDiv?: HTMLDivElement}).freindDiv?.classList.remove(
				"viewChannel",
			);
		}
		const prev = this.localuser.channelfocus;
		if (prev === this) {
			prev.collectBox();
		} else {
			this.localuser.clearChannelFocus();
		}
		const typebox = document.getElementById("typebox") as CustomHTMLDivElement;
		typebox.markdown.boxEnabled = !this.curCommand;
		if (this.curCommand) {
			this.curCommand.render(typebox, this);
		}
		typebox.style.setProperty(
			"--channel-text",
			JSON.stringify(I18n.channel.typebox(isolate(this.name))),
		);
		if (!this.curCommand && !this.isForum()) {
			const md = typebox.markdown;
			md.owner = this;
			if (!this.textSave) {
				this.textSave = this.getStoredDraft();
			}
			md.txt = this.textSave;
			if (this.textSave) {
				typebox.textContent = this.textSave;
				md.boxupdate(Infinity);
				setTimeout(() => {
					const selection = window.getSelection();
					if (selection && typebox.lastChild) {
						const range = new Range();
						let lastNode = typebox.lastChild;
						while (lastNode.lastChild && !(lastNode instanceof Text)) {
							lastNode = lastNode.lastChild;
						}
						if (lastNode instanceof Text) {
							range.setStart(lastNode, lastNode.length);
							range.setEnd(lastNode, lastNode.length);
						} else {
							range.setStartAfter(lastNode);
							range.setEndAfter(lastNode);
						}
						selection.removeAllRanges();
						selection.addRange(range);
					}
				}, 0);
			} else {
				md.boxupdate(Infinity);
			}
		}
		if (this.isForum()) {
			typebox.markdown.txt = "";
		}

		const voiceEnabled = isInstanceFeatureEnabled(this.localuser?.instanceConfig, "voice_enabled");
		if (getMessages === undefined) {
			getMessages = this.type !== 2 || !this.localuser.voiceAllowed;
		}

		const messages = document.getElementById("scrollWrap") as HTMLDivElement;
		const messageContainers = Array.from(messages.getElementsByClassName("messagecontainer"));
		for (const thing of messageContainers) {
			thing.remove();
		}
		const chatArea = document.getElementById("chatArea") as HTMLElement;

		const voiceArea = document.getElementById("voiceArea") as HTMLElement;
		voiceArea.innerHTML = "";
		if ((getMessages && this.type !== 2) || (this.type === 2 && !voiceEnabled)) {
			chatArea.style.removeProperty("display");
			getMessages = true;
		} else {
			if (this.voiceMode === "VoiceOnly") {
				chatArea.style.setProperty("display", "none");
			} else {
				chatArea.style.removeProperty("display");
				getMessages = true;
			}
			this.setUpVoiceArea();
			this.localuser.memberListUpdate();
		}

		Channel.markPins(this.unreadPins());
		if (addstate) {
			const targetPath =
				"/channels/" + this.guild_id + "/" + this.id + (aroundMessage ? `/${aroundMessage}` : "");
			if (prev !== this || Boolean(aroundMessage) || window.location.pathname !== targetPath) {
				history.pushState([this.guild_id, this.id, aroundMessage], "", targetPath);
			}
			// A navigation push closes the phone layout's members view (the owner's call, Discord's app
			// behavior) — AFTER the push: the view's marker entry is then no longer top, so
			// the close issues no history.back() of its own (a same-task back-then-push
			// interleave would let the traversal swallow the entry just pushed). The buried
			// marker stays transparent to both via the skip rule in consumeMembersPop. The
			// search view closes on navigation the same way (18b).
			closeMembersOnNavigation();
			closeSearchOnNavigation();
		}
		this.localuser.pageTitle(
			this.guild_id === "@me" ? this.name : "#" + this.name,
			this.guild.properties.name,
		);
		const channelTopic = document.getElementById("channelTopic") as HTMLSpanElement;
		if (this.topic) {
			channelTopic.innerHTML = "";
			channelTopic.append(new MarkDown(this.topic, this).makeHTML({stdsize: true}));
			channelTopic.removeAttribute("hidden");
			channelTopic.onclick = () => {
				const d = new Dialog(this.name);
				d.options.addHTMLArea(new MarkDown(this.topic, this).makeHTML());
				d.show();
			};
		} else {
			channelTopic.setAttribute("hidden", "");
			channelTopic.onclick = () => {};
		}
		if (this.guild !== this.localuser.lookingguild) {
			this.guild.loadGuild();
		}

		if (this.myhtml) {
			this.myhtml.classList.add("viewChannel");
		}
		if (prev && prev !== this) {
			if (prev.isThread() && !prev.member) {
				this.localuser.channelfocus = this;
				prev.parent?.createguildHTML();
			}
		} else if (prev === this && !aroundMessage && !this.isForum()) {
			this.localuser.fileExtange(this.files, this.htmls);
			// While the skeleton is up the build in flight does its own focus when it finishes.
			const building = document.getElementById("loadingdiv")?.classList.contains("loading");
			if (this.lastmessageid && !building)
				void this.infinite
					.focus(aroundMessage || this.lastmessageid, !!aroundMessage, true)
					.catch(console.error);
			return;
		}
		// Past the re-tap above: a build of this channel still in flight must stay the newest, or
		// it abandons itself and nothing takes its skeleton down.
		const id = ++Channel.genid;
		this.guild.prevchannel = this;
		this.guild.perminfo.prevchannel = this.id;
		this.localuser.channelfocus = this;
		this.localuser.fileExtange(this.files, this.htmls);
		// A refused send's notice belongs to the channel it happened in.
		Channel.clearSendError();

		if (this.isThread() && !this.member) {
			this.parent?.createguildHTML();
			if (this.myhtml) {
				this.myhtml.classList.add("viewChannel");
			}
		}

		// Neither panel nor a voice-only call builds messages, and the channel being left has
		// abandoned its build, so its skeleton is this open's to take down.
		if (this.nsfwGated() || this.isForum() || !getMessages) {
			document.getElementById("loadingdiv")?.classList.remove("loading");
		}
		if (this.nsfwGated()) {
			this.nsfwPannel();
			return;
		}
		this.slowmode();
		this.localuser.getSidePannel();
		if (this.isForum()) {
			this.renderForum();
			return;
		}

		await this.openMessages(id, getMessages, aroundMessage);
	}
	/** The text side of an open: `id` is the Channel.genid this open holds, so a newer open
	 * abandons it. */
	private async openMessages(id: number, getMessages: boolean, aroundMessage?: string) {
		const prom = this.infinite.delete();
		if (getMessages) {
			const loading = document.getElementById("loadingdiv") as HTMLDivElement;
			Channel.regenLoadingMessages();
			loading.classList.add("loading");
		}
		this.rendertyping();

		this.refreshComposerLock();
		(document.getElementById("typediv") as HTMLElement).style.visibility = "visible";
		if (!mobile) {
			// Behind the channel list it would take what is typed out of sight; showing the chat focuses it.
			if (chatInFront()) this.focusComposer();
		} else {
			(document.getElementById("typebox") as HTMLDivElement).blur();
		}
		if (getMessages) {
			this.beginFirstPageOpen();
			await this.putmessages();
		}

		await prom;
		if (!this.isCurrentBuild(id)) {
			return;
		}
		this.makereplybox();

		if (getMessages) await this.buildmessages(aroundMessage);
		//loading.classList.remove("loading");
	}
	typingmap: Map<Member | User, number> = new Map();
	async typingStart(typing: startTypingjson): Promise<void> {
		const memb = typing.d.member
			? await Member.new(typing.d.member, this.guild)
			: await this.localuser.getUser(typing.d.user_id);
		if (!memb) return;
		this.typingmap.set(memb, Date.now());
		const user = memb instanceof User ? memb : memb.user;
		user.statusChange();
		setTimeout(() => {
			this.rendertyping();
			user.statusChange();
		}, 10000);
		if (memb.id === this.localuser.user.id) {
			return;
		}
		this.rendertyping();
	}
	similar(str: string) {
		if (this.type === 4) return -1;
		const strl = Math.max(str.length, 1);
		if (this.name.includes(str)) {
			return strl / this.name.length;
		} else if (this.name.toLowerCase().includes(str.toLowerCase())) {
			return strl / this.name.length / 1.2;
		}
		return 0;
	}
	rendertyping(): void {
		const typingtext = document.getElementById("typing") as HTMLDivElement;
		let build = "";
		let showing = false;
		let i = 0;
		const curtime = Date.now() - 5000;
		for (const thing of this.typingmap.keys()) {
			const self = thing.id === this.localuser.user.id;
			if ((this.typingmap.get(thing) as number) > curtime) {
				if (!self) {
					if (i !== 0) {
						build += ", ";
					}
					i++;
					build += isolate(thing.name);
					showing = true;
				}
			} else {
				this.typingmap.delete(thing);
			}
		}
		build = I18n.typing(i + "", build);
		if (this.localuser.channelfocus === this) {
			if (showing) {
				typingtext.classList.remove("hidden");
				const typingtext2 = document.getElementById("typingtext") as HTMLDivElement;
				typingtext2.textContent = build;
			} else {
				typingtext.classList.add("hidden");
			}
		}
	}
	static regenLoadingMessages() {
		const loading = document.getElementById("loadingdiv") as HTMLDivElement;
		loading.innerHTML = "";
		for (let i = 0; i < 15; i++) {
			const div = document.createElement("div");
			div.classList.add("loadingmessage");
			if (Math.random() < 0.5) {
				const pfp = document.createElement("div");
				pfp.classList.add("loadingpfp");
				const username = document.createElement("div");
				username.style.width = Math.floor(Math.random() * 96 * 1.5 + 40) + "px";
				username.classList.add("loadingcontent");
				div.append(pfp, username);
			}
			const content = document.createElement("div");
			content.style.width = Math.floor(Math.random() * 96 * 3 + 40) + "px";
			content.style.height = Math.floor(Math.random() * 3 + 1) * 20 + "px";
			content.classList.add("loadingcontent");
			div.append(content);
			loading.append(div);
		}
	}
	lastmessage: Message | undefined;
	setnotifcation() {
		const optionsArr = ["all", "onlyMentions", "none", "default"] as const;
		const defualt = I18n.guild[optionsArr[this.guild.message_notifications]]();
		const options = optionsArr.map((e) => I18n.guild[e](defualt));
		const notiselect = new Dialog("");
		const form = notiselect.options.addForm(
			"",
			(_, sent: any) => {
				notiselect.hide();
				this.message_notifications = sent.channel_overrides[this.id].message_notifications;
			},
			{
				fetchURL: `${this.info.api}/users/@me/guilds/${this.guild.id}/settings/`,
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
			[0, 1, 2, 3],
		);

		form.addPreprocessor((e: any) => {
			const message_notifications = e.message_notifications;
			delete e.message_notifications;
			e.channel_overrides = {
				[this.id]: {
					message_notifications,
					muted: this.muted,
					mute_config: this.mute_config,
					channel_id: this.id,
				},
			};
		});
		notiselect.show();
	}
	/** Set when the opening page of history was refused or never came: the channel is
	 * unloaded, not empty. */
	private firstPageRefused = false;
	/** The last refusal was a rate limit, whose own window says when to ask again. */
	private firstPageRateLimited = false;
	/** The opening page's consecutive refusals; an open the user makes starts the count over. */
	private firstPageRefusals?: number;
	/** What an open the user makes (getHTML's build path) resets before fetching the opening page. */
	beginFirstPageOpen() {
		this.firstPageRefusals = 0;
		// The open's own fetch supersedes any re-ask still waiting out a window. Called below
		// getHTML's in-view early return, so a click on the channel already in view leaves it be.
		this.reaskToken = (this.reaskToken ?? 0) + 1;
	}
	/** The most times one open asks for a refused opening page before it gives up. */
	private static readonly firstPageAttempts = 3;
	async putmessages() {
		//TODO swap out with the WS op code
		if (this.allthewayup) {
			this.attachOutboxMessages();
			this.applyPendingFailedEdit();
			return;
		}
		if (this.lastreadmessageid && this.messages.has(this.lastreadmessageid)) {
			this.attachOutboxMessages();
			this.applyPendingFailedEdit();
			return;
		}
		const startGen = this.localuser?.rebuildGen;
		const j = await apiFetch(this.info.api + "/channels/" + this.id + "/messages?limit=100", {
			headers: this.headers,
		}).catch(() => undefined);
		if (j?.status === 429) {
			// A rate limit says nothing about where the channel's history ends: apiFetch armed the
			// window (the paging loop and the re-ask read it), and the channel stays unloaded.
			this.firstPageRefused = true;
			this.firstPageRateLimited = true;
			this.firstPageRefusals = (this.firstPageRefusals ?? 0) + 1;
			return;
		}
		this.firstPageRateLimited = false;
		// Any other failure says no more about where the history ends: refused, not the top.
		const body: unknown = j?.ok ? await j.json().catch(() => undefined) : undefined;
		if (!Array.isArray(body)) {
			this.firstPageRefused = true;
			this.firstPageRefusals = (this.firstPageRefusals ?? 0) + 1;
			return;
		}
		if (startGen !== this.localuser?.rebuildGen) {
			// A full reconnect cleared the message maps meanwhile. They're shared with the channel
			// that replaces this one: a page built here would mix into its history.
			this.firstPageRefused = true;
			return;
		}
		this.firstPageRefused = false;
		this.firstPageRefusals = 0;

		const response = body as messagejson[];
		// A live message can land while the page is on its way: the page, made before it, mustn't
		// wind the channel's newest back (MESSAGE_CREATE has already linked it after the page's).
		const liveNewer = (pageNewest?: string) => {
			const known = this.lastmessageid;
			if (!known || !this.messages.has(known)) return false;
			if (pageNewest === undefined) return true;
			try {
				return BigInt(known) > BigInt(pageNewest);
			} catch {
				// A pending send ("fake…" id) is newer than anything the server has.
				return known !== pageNewest;
			}
		};
		let prev: Message | undefined;
		for (const thing of response) {
			const message = new Message(thing, this);
			if (prev) {
				this.idToNext.set(message.id, prev.id);
				this.idToPrev.set(prev.id, message.id);
			} else if (!liveNewer(message.id)) {
				this.lastmessage = message;
				this.setLastMessageId(message.id);
			}
			prev = message;
		}
		// Set only after every message built cleanly so a throw mid-page doesn't cache partial history.
		if (response.length !== 100) {
			this.allthewayup = true;
		}
		if (!response.length && !liveNewer()) {
			this.lastmessageid = undefined;
			this.lastreadmessageid = undefined;
		}
		const newest = response[0]?.id;
		if (newest && this.lastmessageid && this.lastmessageid !== newest) {
			// What arrived or was sent while the page loaded linked to the newest id known then,
			// which the page may not end on: its oldest message goes right after the page.
			const page = new Set(response.map((message) => message.id));
			let oldest = this.lastmessageid;
			let before = this.idToPrev.get(oldest);
			while (before && this.messages.has(before) && !page.has(before)) {
				oldest = before;
				before = this.idToPrev.get(oldest);
			}
			this.idToPrev.set(oldest, newest);
			this.idToNext.set(newest, oldest);
		}
		this.attachOutboxMessages();
		this.applyPendingFailedEdit();
		await this.slowmode();
	}
	delChannel(json: channeljson) {
		const build: Channel[] = [];
		for (const thing of this.children) {
			if (thing.id !== json.id) {
				build.push(thing);
			}
		}
		this.children = build;
	}
	afterProm?: Promise<void>;
	afterProms = new Map<string, () => void>();
	/** Resolves once the page after `id` lands (or fails); several callers can wait on one id. */
	private waitForAfter(id: string) {
		return new Promise<void>((res) => {
			const earlier = this.afterProms.get(id);
			this.afterProms.set(id, earlier ? () => (earlier(), res()) : res);
		});
	}
	async grabAfter(id: string) {
		// Pending (fake) sends have no history after them: page from the newest real message.
		let tempy: string | undefined = id;
		while (tempy && tempy.includes("fake")) {
			tempy = this.idToPrev.get(tempy);
		}
		if (!tempy) return;
		id = tempy;
		if (this.idToNext.has(id) || id === this.lastmessage?.id) return;
		// A page is already loading: wait for this id's turn under the id a page links from.
		if (this.afterProm) return this.waitForAfter(id);
		const waiter = this.waitForAfter(id);
		this.afterProm = new Promise(async (res) => {
			const startGen = this.localuser?.rebuildGen;
			const messages = await this.fetchHistoryPage("after=" + id);
			// A page that outlived a full reconnect is dropped, as in putmessages.
			if (!messages || startGen !== this.localuser?.rebuildGen) {
				this.historyFailures++;
				// As in grabBefore: nothing recorded, every waiter released, asked again later.
				settleWaiters(this.afterProms);
				this.afterProm = undefined;
				res();
				return;
			}
			try {
				let previd: string = id;
				let linkedKnown = false;
				for (const response of messages) {
					let messager: Message;
					let willbreak = false;
					if (this.messages.has(response.id)) {
						messager = this.messages.get(response.id) as Message;
						willbreak = true;
						linkedKnown = true;
					} else {
						messager = new Message(response, this);
					}
					this.idToPrev.set(messager.id, previd);
					this.idToNext.set(previd, messager.id);

					const res = this.afterProms.get(previd);
					if (res) {
						res();
						this.afterProms.delete(previd);
					}

					previd = messager.id;
					if (willbreak) {
						break;
					}
				}
				// Only an empty page means nothing newer: a page whose first message is already loaded
				// has just linked to it.
				if (messages.length === 0) {
					this.idToNext.set(id, undefined);
				}
				// Leave a full page's last id in afterProms so a waiter on it chains another fetch.
				if (messages.length < 100 || linkedKnown) {
					const res = this.afterProms.get(previd);
					if (res) {
						res();
						this.afterProms.delete(previd);
					}
				}
				this.applyPendingFailedEdit();
				res();
				this.afterProm = undefined;
				if (this.afterProms.size !== 0) {
					const [id] = this.afterProms.entries().next().value as [string, () => void];
					this.grabAfter(id);
				}
			} catch (e) {
				// A page whose messages can't be built fails like a page that never came.
				console.error(e);
				this.historyFailures++;
				settleWaiters(this.afterProms);
				this.afterProm = undefined;
				res();
			}
		});
		return waiter;
	}
	async getArround(id: string) {
		if (!this.messages.has(id)) {
			await this.getmessage(id);
		}
		await Promise.all([this.grabBefore(id), this.grabAfter(id)]);
	}
	topid!: string;
	beforeProm?: Promise<void>;
	beforeProms = new Map<string, () => void>();
	/** Resolves once the page before `id` lands (or fails); several callers can wait on one id. */
	private waitForBefore(id: string) {
		return new Promise<void>((res) => {
			const earlier = this.beforeProms.get(id);
			this.beforeProms.set(id, earlier ? () => (earlier(), res()) : res);
		});
	}
	async grabBefore(id: string) {
		if (this.topid && id === this.topid) {
			return;
		}
		// Pending (fake) sends sit above real history: page from the newest real message.
		let tempy: string | undefined = id;
		while (tempy && tempy.includes("fake")) {
			tempy = this.idToPrev.get(tempy);
		}
		if (!tempy) return;
		id = tempy;
		if (this.topid && id === this.topid) {
			return;
		}
		// A page is already loading: wait for this id's turn (the loader pages any id still
		// waiting when it finishes) instead of taking the other id's page as this one's.
		if (this.beforeProm) return this.idToPrev.has(id) ? undefined : this.waitForBefore(id);
		// Registered before the fetch starts, under the id the page links from.
		const waiter = this.waitForBefore(id);
		this.beforeProm = new Promise<void>(async (res) => {
			const startGen = this.localuser?.rebuildGen;
			const messages = await this.fetchHistoryPage("before=" + id);
			// A page that outlived a full reconnect is dropped, as in putmessages.
			if (!messages || startGen !== this.localuser?.rebuildGen) {
				this.historyFailures++;
				// A failed page (network, 429, 5xx) records nothing: the ids stay unlinked, so
				// the scroller asks again on the next scroll instead of waiting forever.
				settleWaiters(this.beforeProms);
				this.beforeProm = undefined;
				res();
				return;
			}
			try {
				// Every message is built before any link, waiter or topid write: a page that
				// throws while building leaves the channel untouched for the retry.
				const built = messages.map((response) =>
					this.messages.has(response.id)
						? (this.messages.get(response.id) as Message)
						: new Message(response, this),
				);
				let previd = id;
				let i = 0;
				for (const messager of built) {
					this.idToNext.set(messager.id, previd);
					this.idToPrev.set(previd, messager.id);

					const res = this.beforeProms.get(previd);
					if (res) {
						res();
						this.beforeProms.delete(previd);
					}

					previd = messager.id;

					if (i < 99) {
						this.topid = previd;
					}

					i++;
				}
				if (i < 100) {
					this.allthewayup = true;
					if (i === 0) {
						this.topid = id;
						this.idToPrev.set(id, undefined);
					}
					const res = this.beforeProms.get(previd);
					if (res) {
						res();
						this.beforeProms.delete(previd);
					}
				}
				this.applyPendingFailedEdit();
				this.beforeProm = undefined;
				res();
				if (this.beforeProms.size !== 0) {
					const [id] = this.beforeProms.entries().next().value as [string, () => void];
					this.grabBefore(id);
				}
			} catch (e) {
				// As in grabAfter: a page that can't be built fails like one that never came.
				console.error(e);
				this.historyFailures++;
				settleWaiters(this.beforeProms);
				this.beforeProm = undefined;
				res();
			}
		});
		return waiter;
	}
	/** Counts failed history pages, so a scroller lookup that came back unlinked can tell a
	 * failure (retry later) from the channel's real end. */
	private historyFailures = 0;
	/** One page of this channel's history, or undefined when the request failed (network
	 * error, an error status, a body that isn't a message list). The window is this channel's
	 * history bucket (or the instance's global window); other channels' buckets are not held. */
	private async fetchHistoryPage(query: string): Promise<messagejson[] | undefined> {
		const msgsUrl = this.info.api + "/channels/" + this.id + "/messages";
		// Inside the window, ticks fail fast instead of re-issuing the same request on every
		// scroll tick; the caller that hit the 429 waits the window out and retries once itself.
		// This reads the window, not the queue (rateLimitHeld), on purpose: history pages carry no
		// send order, so a tick made while the retry is resuming may go out beside it.
		if (rateLimitRemaining(msgsUrl, "GET") > 0) return undefined;
		try {
			let res = await apiFetch(msgsUrl + "?limit=100&" + query, {headers: this.headers});
			if (res.status === 429) {
				// apiFetch armed the window from the 429: wait it out, then ask once more. msgsUrl
				// always has a window key (Specialuser normalizes every API base to end in /v9).
				await waitRateLimit(msgsUrl, "GET");
				res = await apiFetch(msgsUrl + "?limit=100&" + query, {headers: this.headers});
			}
			if (!res.ok) return undefined;
			const json: unknown = await res.json();
			return Array.isArray(json) ? (json as messagejson[]) : undefined;
		} catch (e) {
			console.error(e);
			return undefined;
		}
	}
	async buildmessages(id: string | void) {
		this.infinitefocus = false;
		await this.tryfocusinfinate(id, !!id);
	}
	infinitefocus = false;
	/** Counts this channel's builds, so a pending first-page re-ask can tell a newer build of
	 * the channel from a click that didn't rebuild it. */
	private reaskToken?: number;
	/** The generation of this channel's latest build, the one `infinitefocus` belongs to. */
	private buildGen = 0;
	private isCurrentBuild(gid: number): boolean {
		return gid === Channel.genid && this.localuser.channelfocus === this;
	}
	async tryfocusinfinate(id: string | void, flash = false) {
		// Claimed before the jump target's lookup: a message arriving meanwhile would otherwise
		// start its own build, at the last-read message, in the jump's place.
		if (this.infinitefocus) return;
		this.infinitefocus = true;
		const gid = ++Channel.genid;
		this.buildGen = gid;
		// A newer build of this channel supersedes any re-ask still waiting out a window.
		this.reaskToken = (this.reaskToken ?? 0) + 1;
		// Overtaken (a channel switch, or getHTML re-opening this channel): the claim goes too,
		// unless a newer build of this channel holds it now.
		const abandon = () => {
			if (this.buildGen === gid) this.infinitefocus = false;
		};
		const loading = document.getElementById("loadingdiv") as HTMLDivElement;
		try {
			if (typeof id === "string" && !this.messages.has(id)) await this.getmessage(id);
			if (!this.isCurrentBuild(gid)) return abandon();
			const messages = document.getElementById("scrollWrap") as HTMLDivElement;
			const messageContainers = Array.from(messages.getElementsByClassName("messagecontainer"));
			for (const thing of messageContainers) {
				thing.remove();
			}
			const removetitle = document.getElementById("removetitle");
			//messages.innerHTML="";
			if (!id) {
				if (this.lastreadmessageid && this.messages.has(this.lastreadmessageid)) {
					id = this.lastreadmessageid;
				} else if (this.lastreadmessageid && (id = this.findClosest(this.lastreadmessageid))) {
				} else if (this.lastmessageid && this.messages.has(this.lastmessageid)) {
					id = this.goBackIds(this.lastmessageid, 50);
				}
			}
			if (!id && this.firstPageRefused) {
				// Nothing came, but that isn't the channel's emptiness: no empty-channel title, no
				// recorded end.
				this.infinitefocus = false;
				const refusals = this.firstPageRefusals ?? 0;
				if (refusals >= Channel.firstPageAttempts) {
					// Out of attempts: the skeleton goes, the pane says the messages couldn't load,
					// and nothing is recorded, so the next open asks again.
					const title = document.createElement("h2");
					title.id = "loadfailedtitle";
					title.textContent = I18n.messagesLoadFailed();
					title.classList.add("titlespace", "messagecontainer");
					messages.append(title);
					loading.classList.remove("loading");
					return;
				}
				// The skeleton stays up. Once the rate limit's window ends, or after a backoff for
				// any other refusal (1 s, then 2 s), the channel asks again by the same two steps
				// getHTML takes, if it is still the one on screen.
				const cooldownRemaining = rateLimitRemaining(
					this.info.api + "/channels/" + this.id + "/messages",
					"GET",
				);
				const backoff = refusals >= 1 ? 1000 * 2 ** (refusals - 1) : 0;
				const wait = this.firstPageRateLimited
					? cooldownRemaining
					: Math.max(cooldownRemaining, backoff);
				const token = this.reaskToken;
				// The token (not the global generation, which any open bumps) says no newer build
				// of this channel has started; the focus check says
				// the user is still here. Both are checked again after the fetch.
				const current = () => this.localuser.channelfocus === this && token === this.reaskToken;
				setTimeout(async () => {
					if (!current()) return;
					try {
						await this.putmessages();
						if (!current()) return;
						await this.buildmessages();
					} catch (e) {
						console.error(e);
					}
				}, wait);
				return;
			}
			if (!id) {
				if (!removetitle) {
					const title = document.createElement("h2");
					title.id = "removetitle";
					title.textContent = I18n.noMessages();
					title.classList.add("titlespace", "messagecontainer");
					messages.append(title);
				}
				this.infinitefocus = false;
				loading.classList.remove("loading");
				return;
			} else if (removetitle) {
				removetitle.remove();
			}
			Channel.clearScrollWrapLeaks();
			const div = await this.infinite.getDiv(id, flash);
			if (!this.isCurrentBuild(gid)) {
				if (this.buildGen === gid) void this.infinite.delete?.().catch(console.error);
				return abandon();
			}
			messages.append(div);
			/*
			await this.infinite.watchForChange().then(async (_) => {
				//await new Promise(resolve => setTimeout(resolve, 0));

				await this.infinite.focus(id, falsh); //if someone could figure out how to make this work correctly without this, that's be great :P


				this.infinite.focus(id, falsh, true);
			});
			*/
			await this.focus(id, flash, {openIfClosed: false, genid: gid});
			if (!this.isCurrentBuild(gid)) return abandon();
			loading.classList.remove("loading");
			//this.infinite.focus(id.id,false);
		} catch (e) {
			abandon();
			// The skeleton belongs to whichever build is newest.
			if (this.isCurrentBuild(gid)) {
				loading?.classList.remove("loading");
			}
			throw e;
		}
	}
	private goBackIds(id: string, back: number, returnifnotexistant = true): string | undefined {
		while (back !== 0) {
			const nextid = this.idToPrev.get(id);
			if (nextid) {
				id = nextid;
				back--;
			} else {
				if (returnifnotexistant) {
					break;
				} else {
					return undefined;
				}
			}
		}
		return id;
	}
	private findClosest(id: string | undefined) {
		const mTime = (id: string) => {
			return this.messages.get(id)?.getTimeStamp() || -1;
		};
		if (!this.lastmessageid || !id) return;
		let flake: string | undefined = this.lastmessageid;
		const time = mTime(id);
		let flaketime = mTime(flake);
		while (flake && time < flaketime) {
			flake = this.idToPrev.get(flake);

			if (!flake) {
				return;
			}
			flaketime = mTime(flake);
		}
		return flake;
	}
	nameSpan = new WeakRef(document.createElement("span") as HTMLElement);
	updateChannel(json: channeljson) {
		this.type = json.type;
		if (json.flags !== undefined) this.flags = json.flags;
		if (json.name !== undefined) this.name = json.name ?? "";
		if (json.position !== undefined) this.position = json.position;
		// owner_id is optional in channeljson: an event that omits it carries no ownership
		// change, and the group-DM crown and owner-only menu read this field.
		if (json.owner_id !== undefined) {
			this.owner_id = json.owner_id ?? undefined;
		}
		this.icon = json.icon ?? undefined;
		if (json.default_auto_archive_duration !== undefined) {
			this.defaultAutoArchiveDuration = json.default_auto_archive_duration;
		}
		this.renderIcon();
		const wasArchived = !!this.threadData?.archived;
		if (json.thread_metadata !== undefined) {
			this.threadData = json.thread_metadata;
		}
		if (
			json.member !== undefined &&
			(json.member.user_id === undefined || json.member.user_id === this.localuser.user?.id)
		) {
			this.member = json.member;
		}
		// Pills drawn before the flip carry its look (.reactionClosed). The map is the client's
		// one, every channel's messages in it.
		if (wasArchived !== !!this.threadData?.archived) {
			for (const message of this.messages.values()) {
				if (message.channel === this && message.reactions.length) message.updateReactions();
			}
			if (wasArchived) this.parent?.archivedPostLeft(true);
			if (this === this.localuser.channelfocus && !this.curCommand) {
				const box = document.getElementById("searchOptions") as HTMLDivElement | null;
				const typebox = document.getElementById("typebox") as
					(HTMLDivElement & {markdown?: MarkDown}) | null;
				const search = typebox
					? slashCommandQuery(typebox.markdown?.rawString ?? typebox.textContent ?? "")
					: undefined;
				if (
					box?.isConnected &&
					box.querySelector(".searchPanel, .commandArchivedHint, .commandRow") &&
					search !== undefined &&
					typebox?.markdown
				) {
					void this.localuser.findCommands(search, box, typebox.markdown);
				}
			}
		}
		if (json.rate_limit_per_user !== undefined) {
			this.rate_limit_per_user = json.rate_limit_per_user || 0;
		}
		this.appliedTags = json.applied_tags || this.appliedTags;
		const newTags = json.available_tags?.map((tag) => new Tag(tag, this));
		if (newTags && Tag.listKey(newTags) !== Tag.listKey(this.availableTags)) {
			this.availableTags = newTags;
			// A picked tag that's gone has no button left to unpick it.
			this.forumFilters.tags = this.forumFilters.tags.filter((id) =>
				this.availableTags.some((tag) => tag.id === id),
			);
			this.postsChanged?.();
			// The New post form's tags follow in refreshComposerLock, below: only the open forum has
			// that form on the page.
		}

		const span = this.nameSpan.deref();
		if (span) span.textContent = this.name;
		// Clears parent on omission as well as null: moving a channel to the top level (e.g.,
		// deleting its category) may omit parent_id rather than sending parent_id: null.
		const parent = json.parent_id ? this.localuser.channelids.get(json.parent_id) : undefined;
		if (parent) {
			this.parent = parent;
			this.parent_id = parent.id;
		} else {
			this.parent = undefined;
			this.parent_id = undefined;
		}

		if (json.guild_id !== undefined) this.guild_id = json.guild_id;
		if (json.permission_overwrites !== undefined) {
			const oldover = this.permission_overwrites;
			this.setOverwrites(json.permission_overwrites);
			const nchange = [...new Set<string>().union(oldover).difference(this.permission_overwrites)];
			const pchange = [...new Set<string>().union(this.permission_overwrites).difference(oldover)];
			if (nchange.length) this.overwritesRemoved?.(nchange);
			for (const id of pchange) {
				const role = this.guild.roleids.get(id);
				const perms = this.permission_overwrites.get(id);
				if (role && perms) {
					this.croleUpdate(role, perms);
				} else if (perms) {
					void this.overwriteTarget(id).then((target) => {
						// It may have been changed or removed again during the lookup.
						const now = this.permission_overwrites.get(id);
						if (now) this.croleUpdate(target, now);
					});
				}
			}
			this.overwritesUpdate?.();
		}
		if (json.topic !== undefined) this.topic = json.topic ?? "";
		const open = this.localuser.channelfocus;
		// Only checks the updated channel itself: nsfwGated() reads `this.nsfw` (not inherited from
		// `parent`) and there is no THREAD_UPDATE handler, so an open thread only re-gates if the
		// server sends a CHANNEL_UPDATE carrying `nsfw` for the thread itself.
		const wasGated = this === open && this.nsfwGated();
		if (json.nsfw !== undefined) this.nsfw = json.nsfw;
		const nowGated = this === open && this.nsfwGated();
		// Last: whether you may send here depends on the overwrites and on the NSFW gate, and in a
		// thread on its parent's overwrites.
		if (wasGated !== nowGated) {
			if (nowGated) {
				// Abandon any in-flight message build, tear down the live scroller, and replace
				// the loaded view with the NSFW gate panel. Keep the composer's draft and files
				// in place (matching a normal gated open in getHTML) so clearChannelFocus()
				// collects them once on leave or reopen instead of overwriting them with empty.
				++Channel.genid;
				void this.infinite.delete().catch(console.error);
				document.getElementById("loadingdiv")?.classList.remove("loading");
				document.getElementById("searchOptions")?.replaceChildren();
				this.nsfwPannel();
				this.slowmode();
				this.refreshComposerLock();
			} else {
				// Reopen without pushing a duplicate history entry so getHTML removes the panel
				// and restores the channel view, side panel, and #typediv visibility.
				this.reopen(false);
			}
		} else {
			for (const channel of open?.parent === this && open.isThread() ? [this, open] : [this]) {
				channel.slowmode();
				channel.refreshComposerLock();
			}
		}
		this.fireEvents();
	}
	/** Called when an update has added an overwrite. */
	croleUpdate: (target: OverwriteTarget, perm: Permissions) => unknown = () => {};
	/** Called with the ids of the overwrites an update has removed. */
	overwritesRemoved?: (ids: string[]) => void;
	/** Called when an update has replaced the overwrites: the two above only hear of ones added or
	 * removed, not of ones changed. */
	overwritesUpdate?: () => void;
	typingstart() {
		if (this.typing > Date.now()) {
			return;
		}
		this.typing = Date.now() + 6000;
		// Best-effort: a retry after the typing window died would announce typing that stopped.
		fetchRetryOnce(
			this.info.api + "/channels/" + this.id + "/typing",
			{
				method: "POST",
				headers: this.headers,
			},
			{shouldRetry: () => Date.now() < this.typing},
		).catch(() => {});
	}
	get trueNotiValue() {
		const val = this.notification;
		if (val === "default") {
			switch (Number(this.guild.message_notifications)) {
				case 0:
					return "all";
				case 1:
					return "mentions";
				case 2:
					return "none";
				default:
					return "mentions";
			}
		}

		return val;
	}
	get notification() {
		let notinumber: number | null = this.message_notifications;
		if (Number(notinumber) === 3) {
			notinumber = null;
		}
		notinumber ??= this.guild.message_notifications;
		switch (Number(notinumber)) {
			case 0:
				return "all";
			case 1:
				return "mentions";
			case 2:
				return "none";
			case 3:
			default:
				return "default";
		}
	}
	fakeMessages = new WeakMap<Message, HTMLElement>();
	nonceMap = new Map<string, string>();
	/** Preview object URLs created for fake bubbles on this channel, revoked on cleanup/rebuild. */
	private fakeAttachmentUrls?: Set<string>;
	/** Materialized outbox bubble handles on this channel, keyed by nonce (C2). */
	private outboxBubbles?: Map<
		string,
		{
			progress: (total: number, sofar: number) => void;
			failed: (retry: () => void) => Promise<void>;
			void: () => void;
		}
	>;
	private revokeFakeUrl(url: string) {
		this.fakeAttachmentUrls?.delete(url);
		try {
			URL.revokeObjectURL(url);
		} catch {}
	}
	revokeFakeAttachmentUrls() {
		if (!this.fakeAttachmentUrls) return;
		for (const url of this.fakeAttachmentUrls) {
			try {
				URL.revokeObjectURL(url);
			} catch {}
		}
		this.fakeAttachmentUrls.clear();
	}
	private createFakeAttachmentPreviews(attachments: Blob[]): filejson[] {
		const urls = (this.fakeAttachmentUrls ??= new Set());
		return attachments.map((blob) => {
			const url = URL.createObjectURL(blob);
			urls.add(url);
			return {
				id: "string",
				filename: blob instanceof globalThis.File ? blob.name : "",
				content_type: blob.type,
				size: blob.size,
				url,
			};
		});
	}
	destroyFakeMessage(id: string) {
		const message = this.messages.get(id);
		if (!message) return;
		message.deleteEvent();

		const div = this.fakeMessages.get(message);
		div?.remove();
		this.fakeMessages.delete(message);
		this.messages.delete(id);
		if (message.nonce && this.nonceMap.get(message.nonce) === id) {
			this.nonceMap.delete(message.nonce);
		}
		if (message.nonce) {
			this.outboxBubbles?.delete(message.nonce);
		}

		for (const {url} of message.attachments) {
			this.revokeFakeUrl(url);
		}
	}
	/** Materializes any unsent outbox entries for this channel onto the bottom of its loaded
	 * history chain, idempotently across re-opens and rebuilds (C2). */
	attachOutboxMessages() {
		const entries = this.localuser?.getOutboxEntries?.(this.id);
		if (!entries?.length) return;
		for (const entry of entries) {
			if (this.nonces.has(entry.nonce)) {
				this.localuser.removeOutboxEntry(this.id, entry.nonce);
				continue;
			}
			if (this.outboxBubbles?.has(entry.nonce)) continue;
			this.createFakeBubble(
				entry.displayContent,
				this.createFakeAttachmentPreviews(entry.attachments),
				entry.replyjson,
				entry.sticker_ids,
				entry.nonce,
				entry.embeds,
				{
					timestamp: entry.timestamp,
					initialFailed:
						entry.status === "failed"
							? {retry: () => void this.retryOutboxEntry(entry)}
							: undefined,
				},
			);
		}
	}
	/** Reopens an editor for a failed edit carried across a READY rebuild once its target
	 * message has loaded into this channel (C2). */
	applyPendingFailedEdit() {
		if (this.editing) return;
		const pending = this.localuser?.getFailedEdits?.(this.id);
		if (!pending?.size) return;
		for (const [messageId, text] of pending) {
			const msg = this.messages.get(messageId);
			if (!msg) continue;
			this.localuser.clearFailedEdit(this.id, messageId);
			msg.editDraft = text;
			msg.setEdit();
			break;
		}
	}
	/** Transitions an in-flight outbox bubble on this (rebuilt) channel to failed (C2). */
	markOutboxBubbleFailed(nonce: string) {
		if (this.nonces.has(nonce)) {
			this.localuser?.removeOutboxEntry?.(this.id, nonce);
			return;
		}
		const entry = this.localuser?.getOutboxEntry?.(this.id, nonce);
		if (!entry) return;
		const existing = this.outboxBubbles?.get(nonce);
		// No bubble yet means the first page hasn't loaded: attachOutboxMessages draws it, failed,
		// after that page. Drawn now, it would have no history to link to.
		void existing?.failed(() => void this.retryOutboxEntry(entry));
	}
	/** A loaded message shows that an unsent one landed after all (its request errored, or its
	 * answer or gateway event was lost): nothing is left to retry (C2). */
	outboxLanded(nonce: string) {
		if (!this.localuser?.getOutboxEntry?.(this.id, nonce)) return;
		if (this.live !== this) {
			this.live.outboxLanded(nonce);
			return;
		}
		this.nonces.add(nonce);
		this.localuser.removeOutboxEntry(this.id, nonce);
		// The caller can be halfway through linking a page: the bubble leaves the chain after it.
		queueMicrotask(() => this.voidOutboxBubble(nonce));
	}
	/** Removes a loading outbox bubble on this (rebuilt) channel after an in-flight refusal was
	 * restored to the composer/draft (C2). */
	voidOutboxBubble(nonce: string) {
		const existing = this.outboxBubbles?.get(nonce);
		if (existing) {
			existing.void();
			return;
		}
		const id = this.nonceMap.get(nonce);
		if (id) this.destroyFakeMessage(id);
	}
	/** Retries a restored outbox entry on the live rebuilt channel with the original payload and
	 * nonce (C2). */
	private async retryOutboxEntry(entry: OutboxEntry) {
		if (this.nonces.has(entry.nonce)) {
			this.localuser?.removeOutboxEntry?.(this.id, entry.nonce);
			return;
		}
		const liveEntry = this.localuser?.getOutboxEntry?.(this.id, entry.nonce);
		if (!liveEntry || liveEntry.status === "sending") return;
		this.localuser.markOutboxSending(this.id, entry.nonce);
		const existingId = this.nonceMap.get(entry.nonce);
		if (existingId) {
			// Out of the scroller first, as in failed(): its row removal finishes in a later task,
			// and the new bubble is drawn after the scroller's last row.
			await this.infinite?.deleteId(existingId);
			this.destroyFakeMessage(existingId);
		}
		void this.sendMessage(
			entry.content,
			{
				attachments: entry.attachments,
				embeds: entry.embeds,
				sticker_ids: entry.sticker_ids,
				nonce: entry.nonce,
				poll: entry.poll,
				messageReference: entry.replyjson,
				skipMentionResolve: true,
				timestamp: entry.timestamp,
			},
			() => false,
		);
	}

	/**
	 * Leaves a local ephemeral message in this channel when a slash command fails: authored by
	 * the command's bot, naming the command, with the failure text in red and the ephemeral
	 * dismiss footer.
	 */
	async addCommandFailure({
		applicationId,
		label,
		interactionId,
		text,
	}: {
		applicationId: string;
		label?: string;
		interactionId: string;
		text: string;
	}) {
		// A bot's user id is its application's id.
		const bot = await User.resolve(applicationId, this.localuser);
		const m = new Message(
			{
				author: bot.tojson(),
				channel_id: this.id,
				guild_id: this.guild.id,
				id: "fake" + Math.random(),
				content: "",
				timestamp: new Date().toISOString(),
				edited_timestamp: null,
				mentions: [],
				mention_roles: [],
				mention_everyone: false,
				attachments: [],
				tts: false,
				embeds: [],
				reactions: [],
				nonce: "",
				flags: 1 << 6,
				type: 20,
				pinned: false,
				interaction: {
					id: interactionId,
					type: 2,
					name: label ?? "",
					user: this.localuser.user.tojson(),
				},
			},
			this,
		);
		m.commandFailure = text;
		if (!this.lastmessageid) {
			this.topid = m.id;
		}
		if (this.lastmessageid) {
			this.idToNext.set(this.lastmessageid, m.id);
			this.idToPrev.set(m.id, this.lastmessageid);
		}
		this.lastmessage = m;
		this.setLastMessageId(m.id);
		if (this === this.localuser.channelfocus) {
			if (!this.infinitefocus) {
				await this.tryfocusinfinate();
			}
			await this.infinite.addedBottom();
		}
		return m;
	}

	private createFakeBubble(
		content: string,
		files: filejson[] = [],
		reply: {guild_id?: string; channel_id: string; message_id: string} | undefined = undefined,
		sticker_ids: string[],
		nonce: string,
		embeds: embedjson[] = [],
		opts?: {timestamp?: string; initialFailed?: {retry: () => void}},
	) {
		if (this.nonces.has(nonce)) {
			for (const {url} of files) {
				this.revokeFakeUrl(url);
			}
			return undefined;
		}
		const m = new Message(
			{
				author: this.localuser.user.tojson(),
				channel_id: this.id,
				guild_id: this.guild.id,
				id: "fake" + Math.random(),
				content: content.trim(),
				timestamp: opts?.timestamp ?? new Date().toISOString(),
				edited_timestamp: null,
				mentions: [],
				mention_roles: [],
				mention_everyone: false,
				attachments: files,
				tts: false,
				embeds,
				reactions: [],
				nonce,
				type: 0,
				pinned: false,
				message_reference: reply,
				sticker_items: sticker_ids
					.map((_) => {
						return Sticker.getFromId(_, this.localuser);
					})
					.filter((_) => _ !== undefined),
			},
			this,
		);
		if (!this.lastmessageid) {
			this.topid = m.id;
		}
		this.nonceMap.set(nonce, m.id);
		const prev = this.lastmessage;
		const makeRecent = () => {
			if (this.lastmessageid) {
				this.idToNext.set(this.lastmessageid, m.id);
				this.idToPrev.set(m.id, this.lastmessageid);
			}
			this.lastmessage = m;
			this.setLastMessageId(m.id);
		};
		makeRecent();

		const html = m.buildhtml(prev, true);
		html.classList.add("messagediv", "loadingMessage");
		this.fakeMessages.set(m, html);
		const loadingP = document.createElement("span");

		const buttons = document.createElement("div");
		buttons.classList.add("flexltr");

		const retryB = document.createElement("button");
		retryB.textContent = I18n.message.retry();

		const dont = document.createElement("button");
		dont.textContent = I18n.message.delete();
		dont.onclick = (_) => {
			m.deleteEvent();
			this.fakeMessages.delete(m);
			if (this.nonceMap.get(nonce) === m.id) this.nonceMap.delete(nonce);
			this.outboxBubbles?.delete(nonce);
			this.localuser?.removeOutboxEntry?.(this.id, nonce);
			html.remove();
			for (const {url} of m.attachments) {
				this.revokeFakeUrl(url);
			}
		};
		dont.style.marginLeft = "4px";
		buttons.append(retryB, dont);

		if (opts?.initialFailed) {
			const retry = opts.initialFailed.retry;
			html.append(buttons);
			retryB.onclick = () => {
				retry();
				html.classList.remove("erroredMessage");
				buttons.remove();
			};
			html.classList.add("erroredMessage");
		}

		const handle = {
			progress: (total: number, sofar: number) => {
				if (total < 20000 || sofar === total) {
					loadingP.remove();
					return;
				}
				html.append(loadingP);
				loadingP.textContent = File.filesizehuman(sofar) + " / " + File.filesizehuman(total);
			},
			failed: async (retry: () => void) => {
				// The gateway already delivered it (a request can error after the server took it).
				if (this.nonces.has(nonce)) return;
				loadingP.remove();
				html.append(buttons);
				retryB.onclick = () => {
					retry();
					html.classList.remove("erroredMessage");
					buttons.remove();
				};
				html.classList.add("erroredMessage");
				const inView = this.infinite?.shows(html);
				// To the bottom: out of the scroller first (its row removal finishes in a later
				// task), then deleteEvent, which forgets the message, then known again and re-linked
				// so the scroller can draw this bubble here and when the channel is next opened.
				await this.infinite?.deleteId(m.id);
				if (this.nonces.has(nonce)) return;
				m.deleteEvent();
				this.messages.set(m.id, m);
				makeRecent();
				if (this !== this.localuser.channelfocus || !this.infinitefocus) return;
				await this.infinite.addedBottom();
				// Not while the user reads history, and not if they changed channel meanwhile.
				if (inView && this === this.localuser.channelfocus) {
					void this.focus(m.id, false, {openIfClosed: false}).catch(console.error);
				}
			},
			void: () => {
				m.deleteEvent();
				this.fakeMessages.delete(m);
				if (this.nonceMap.get(nonce) === m.id) this.nonceMap.delete(nonce);
				this.outboxBubbles?.delete(nonce);
				html.remove();
				for (const {url} of m.attachments) {
					this.revokeFakeUrl(url);
				}
			},
		};
		(this.outboxBubbles ??= new Map()).set(nonce, handle);
		return {m, handle};
	}

	async makeFakeMessage(
		content: string,
		files: filejson[] = [],
		reply: {guild_id?: string; channel_id: string; message_id: string} | undefined = undefined,
		sticker_ids: string[],
		nonce: string,
		embeds: embedjson[] = [],
		opts?: {timestamp?: string; initialFailed?: {retry: () => void}},
	) {
		const created = this.createFakeBubble(content, files, reply, sticker_ids, nonce, embeds, opts);
		if (!created) return;
		const {m, handle} = created;

		if (this === this.localuser.channelfocus) {
			if (!this.infinitefocus) {
				await this.tryfocusinfinate();
			}
			await this.infinite.addedBottom();
			void this.focus(m.id, false, {openIfClosed: false}).catch(console.error);
		}

		return handle;
	}
	async uploadFile(files: globalThis.File[], ids?: string[]) {
		const slots = await fetchRetryOnce(this.info.api + "/channels/" + this.id + "/attachments", {
			headers: this.headers,
			body: JSON.stringify({
				files: files.map((file, index) => {
					return {
						file_size: file.size,
						filename: file.name,
						id: ids?.[index] ?? index + "",
					};
				}),
			}),
			method: "POST",
		});
		if (!slots.ok) throw new Error("attachment upload failed: " + slots.status);
		const urls = (await slots.json().catch(() => null)) as {
			attachments?: {
				id: string;
				upload_url: string;
				upload_filename: string;
				original_content_type?: string;
			}[];
		} | null;
		if (
			!Array.isArray(urls?.attachments) ||
			urls.attachments.length !== files.length ||
			urls.attachments.some((a) => !a || typeof a.upload_url !== "string")
		) {
			throw new Error("attachment upload failed: invalid slot response");
		}
		// Resolve only once every byte stream landed: a caller that submits while the PUTs are
		// still in flight loses the upload (the server pairs by id at submit time, once).
		await Promise.all(
			urls.attachments.map(async ({upload_url}, index) => {
				const res = await fetchRetryOnce(
					upload_url,
					{
						body: files[index],
						method: "PUT",
					},
					// Uploads are untimed: a 30 s cap would kill large files on slow uplinks.
					// redirect: "error" (from apiFetch) applies to this external URL too: the
					// Spacebar CDN serves uploads directly. An instance fronting its CDN with a
					// redirect would refuse every attachment — revisit if a real instance needs it.
					{timeoutMs: 0},
				);
				if (!res.ok) throw new Error("attachment upload failed: " + res.status);
				return res;
			}),
		);
		return urls.attachments;
	}
	nonces = new Set<string>();
	lastSentMessage?: Message;
	canMessageRightNow() {
		if (this.guild.member) {
			const member = this.guild.member;
			if (member.commuicationDisabledLeft()) return false;
		}
		const t = this.lastSentMessage?.getTimeStamp();
		if (!t) return true;
		if (
			this.hasPermission("BYPASS_SLOWMODE") ||
			this.hasPermission("MANAGE_MESSAGES") ||
			this.hasPermission("MANAGE_CHANNELS")
		)
			return true;

		if (this.rate_limit_per_user === 0) return true;

		let canMessage = t + this.rate_limit_per_user * 1000;
		return canMessage <= Date.now();
	}
	/** Whether the channel is behind the NSFW gate (its panel stands in for the messages). */
	nsfwGated() {
		if (!this.nsfw) return false;
		const allowed = Boolean(this.localuser.user.nsfw_allowed);
		const action = getSensitiveContentSync().nsfw;
		if (action === "block") return true;
		if (action === "show") return !allowed;
		return !this.perminfo.nsfwOk || !allowed;
	}
	/** Whether the composer takes a draft here. Slowmode doesn't count: it holds up the send, and
	 * the draft can wait. */
	takesDraft() {
		return !this.isForum() && !this.nsfwGated() && this.canMessage;
	}
	/** Whether files can join that draft. Not while a command is being filled in: a command is
	 * sent without the draft's files, and any file for it belongs in its own file option. */
	takesFiles() {
		return this.takesDraft() && !this.curCommand && this.hasPermission("ATTACH_FILES");
	}
	/** Explains why `takesFiles()` is false for this channel: command mode gets its own copy when
	 * the user could otherwise attach files here, else `fallback`. */
	fileRefusalMessage(fallback: string): string {
		return this.curCommand && this.takesDraft() && this.hasPermission("ATTACH_FILES")
			? I18n.channel.filesNotInCommand()
			: fallback;
	}
	/** Keeps `#upload` in sync with `takesFiles()` and poll rights for the open channel. */
	private refreshUploadButton() {
		if (this !== this.localuser.channelfocus) return;
		const upload = document.getElementById("upload");
		if (!upload) return;
		const canMessage = this.takesDraft();
		// Its menu has two entries, a file and a poll: with neither allowed it would open empty.
		const canAdd = this.takesFiles() || (canMessage && this.hasPermission("SEND_POLLS"));
		upload.style.visibility = canAdd ? "visible" : "hidden";
	}
	/** Locks or unlocks the composer for whether the user may send here now. Only the open
	 * channel's composer is on the page, and the NSFW gate keeps it locked (including when an
	 * already-open channel turns NSFW). A forum has a New post form instead, whose tags depend
	 * on the user's permissions. */
	refreshComposerLock() {
		if (this !== this.localuser.channelfocus) return;
		this.showComposerClosed();
		if (this.isForum()) this.newPostTagsChanged?.();
		if (this.isForum()) return;
		const canMessage = this.takesDraft();
		// The reply bar goes with the send it was for.
		if (!canMessage && this.replyingto) {
			this.replyingto.div?.classList.remove("replying");
			this.replyingto = null;
			this.makereplybox();
		}
		try {
			(document.getElementById("typebox") as HTMLDivElement).contentEditable = canMessage
				? "plaintext-only"
				: "false";
		} catch {
			(document.getElementById("typebox") as HTMLDivElement).contentEditable = canMessage
				? "true"
				: "false";
		}
		this.refreshUploadButton();
		const buttonCol = document.getElementById("buttonCol");
		if (buttonCol) buttonCol.style.display = canMessage ? "" : "none";
		(document.getElementById("gifTB") as HTMLElement).style.display = canMessage ? "" : "none";
		(document.getElementById("stickerTB") as HTMLElement).style.display = canMessage ? "" : "none";
		(document.getElementById("emojiTB") as HTMLElement).style.display = canMessage ? "" : "none";
		(document.getElementById("mobileSend") as HTMLElement).style.display = canMessage ? "" : "none";
	}
	/** Focuses the message box, or the reason in its place. */
	focusComposer() {
		const id = this.recipientDeleted ? "composerClosedReason" : "typebox";
		document.getElementById(id)?.focus();
	}
	/** A deleted account never comes back, so the reason takes the message box's place. */
	private showComposerClosed() {
		const realbox = document.getElementById("realbox");
		realbox?.classList.toggle("composerClosed", this.recipientDeleted);
		const reason = document.getElementById("composerClosedReason");
		const text = this.recipientDeleted ? I18n.channel.deletedRecipient() : "";
		// Left alone when it stays the same, which a screen reader would read out again.
		if (reason && reason.textContent !== text) reason.textContent = text;
	}
	async slowmode(bad = false) {
		// The composer on the page belongs to the open channel; any other channel leaves it alone.
		if (this !== this.localuser.channelfocus) return;
		const realbox = document.getElementById("realbox") as HTMLDivElement;
		Array.from(realbox.getElementsByClassName("slowmodeTimer")).forEach((_) => _.remove());
		if (this.guild.member) {
			const member = this.guild.member;
			const left = member.commuicationDisabledLeft();
			if (left) {
				const span = document.createElement("span");
				span.classList.add("slowmodeTimer");
				realbox.append(span);
				const canMessage = +(member.communication_disabled_until as Date);
				const tick = () => {
					const timeTill = canMessage - Date.now();
					if (timeTill <= 0 || !document.contains(span)) {
						if (document.contains(span)) span.remove();
						clearInterval(int);
						if (timeTill <= 0) this.refreshComposerLock();
						return;
					}
					span.textContent = I18n.channel.TimeOutCool(formatTime(timeTill));
				};
				tick();
				const int = setInterval(tick, 1000);
			}
		}
		function formatTime(timeTill: number) {
			let seconds = Math.round(timeTill / 1000);
			let minutes = Math.floor(seconds / 60);
			seconds -= minutes * 60;
			let hours = Math.floor(minutes / 60);
			minutes -= hours * 60;
			let build = "";
			build = seconds + "";
			if (minutes || hours) {
				build = minutes + ":" + build.padStart(2, "0");
			}
			if (hours) {
				build = hours + ":" + build.padStart(5, "0");
			}
			return build;
		}
		if (!this.rate_limit_per_user) return;
		if (
			this.hasPermission("BYPASS_SLOWMODE") ||
			this.hasPermission("MANAGE_MESSAGES") ||
			this.hasPermission("MANAGE_CHANNELS")
		)
			return;
		let m: Message | undefined = this.lastSentMessage;
		if (!m) {
			// The user's newest loaded message: back from the newest one.
			let older = this.lastmessage;
			while (older && older.author.id !== this.localuser.user.id) {
				older = this.messages.get(this.idToPrev.get(older.id) as string);
			}
			m = this.lastSentMessage = older;
		}

		if (!m && bad) {
			// Refused for slowmode with none loaded: ask for the user's newest in this channel.
			const q = new URLSearchParams([
				["author_id", this.localuser.user.id],
				["limit", "1"],
			]);
			const res = await apiFetch(
				this.info.api + "/channels/" + this.id + "/messages/search/?" + q,
				{
					headers: this.headers,
				},
			).catch(() => undefined);
			// Search answers Discord's shape: each hit is a list (the message, with context). The
			// lookup only feeds this countdown (the send itself already said why it failed), so
			// no answer, or an unusable one, leaves the composer without one.
			const json = res?.ok
				? ((await res.json().catch(() => null)) as {messages?: messagejson[][]} | null)
				: undefined;
			const message = json?.messages?.[0]?.[0];
			if (message) m = this.lastSentMessage = new Message(message, this, true);
			// The user may have opened another channel meanwhile.
			if (this !== this.localuser.channelfocus) return;
		}
		if (!m) return;
		const t = m.getTimeStamp();
		let canMessage = t + this.rate_limit_per_user * 1000;

		if (canMessage <= Date.now()) {
			realbox.classList.remove("cantSendMessage");
			return;
		} else {
			realbox.classList.add("cantSendMessage");
			const span = document.createElement("span");
			span.classList.add("slowmodeTimer");
			realbox.append(span);
			const tick = () => {
				const timeTill = canMessage - Date.now();
				if (timeTill <= 0 || !document.contains(span)) {
					if (document.contains(span)) span.remove();
					clearInterval(int);
					return;
				}
				span.textContent = I18n.channel.SlowmodeCool(formatTime(timeTill));
			};
			tick();
			const int = setInterval(tick, 1000);
		}
	}
	/** Why the server refused the last send, shown above the composer until the next send. */
	static showSendError(text: string) {
		const realbox = document.getElementById("realbox");
		if (!realbox) return;
		Channel.clearSendError();
		const notice = document.createElement("div");
		notice.classList.add("sendError");
		notice.setAttribute("role", "alert");
		notice.textContent = text;
		realbox.prepend(notice);
	}
	static clearSendError() {
		document.querySelectorAll("#realbox .sendError").forEach((el) => el.remove());
	}
	async sendMessage(
		content: string,
		{
			attachments = [],
			replyingto = null,
			messageReference = undefined,
			embeds = [],
			sticker_ids = [],
			nonce = undefined,
			poll = undefined,
			skipMentionResolve = false,
			timestamp = undefined,
		}: {
			attachments?: Blob[];
			embeds?: embedjson[];
			replyingto?: Message | null;
			messageReference?: {guild_id?: string; channel_id: string; message_id: string};
			sticker_ids?: string[];
			nonce?: string;
			poll?: creatPollJSON;
			skipMentionResolve?: boolean;
			timestamp?: string;
		},
		// Returning false on "NotOk" says the text didn't go back, so a failed bubble must keep it.
		// With no caller to take it back, nothing does.
		onRes: (_e: "Ok" | "NotOk") => boolean | void = () => false,
	) {
		let ressy = (_e: "Ok" | "NotOk") => {};
		let resOnce = false;
		if (
			content.trim() === "" &&
			attachments.length === 0 &&
			embeds.length == 0 &&
			sticker_ids.length === 0 &&
			!poll
		) {
			return;
		}
		// The send's place in its channel's order, taken before any await: a later send can't
		// overtake it in the rate-limit queue, nor can its own resend after a 429 fall behind one.
		let ticket = rateLimitTicket();
		Channel.clearSendError();
		// Typed-mention resolution is best-effort enrichment: a half-loaded guild or a
		// test-fixture shell may not carry a real member Set, and a send must never
		// break on it. The `@` check keeps memberless sends allocation-free.
		if (!skipMentionResolve && content.includes("@")) {
			const memberCandidates =
				this.guild.members instanceof Set
					? [...this.guild.members].map((m) => ({
							id: m.id,
							names: m.nick ? [m.user.username, m.nick] : [m.user.username],
						}))
					: [];
			content = resolveTypedMentions(
				content,
				this.guild.id === "@me"
					? ((this as {users?: User[]}).users ?? []).map((u) => ({
							id: u.id,
							names: u.nickname ? [u.username, u.nickname] : [u.username],
						}))
					: memberCandidates,
			);
		}
		const currentFocus = () => {
			const focused = this.localuser?.channelfocus;
			if (!focused) return undefined;
			return focused === this || (Boolean(focused.id) && focused.id === this.id)
				? focused
				: undefined;
		};
		// Over the instance's limit (as sent, so after the mentions grow): refused as the server
		// would, without asking it. When the text can't go back it does go, since the server's
		// refusal leaves a failed bubble holding it and there's no bubble yet to do that here.
		const tooLong = tooLongReason(content, this.localuser?.messageLimit);
		if (tooLong) {
			let putBack: boolean | void = false;
			try {
				putBack = onRes("NotOk");
			} catch (e) {
				console.error(e);
			}
			if (putBack !== false) {
				if (currentFocus()) Channel.showSendError(tooLong);
				return;
			}
		}
		let replyjson: {guild_id?: string; channel_id: string; message_id: string} | undefined =
			messageReference;
		if (replyingto) {
			replyjson = {
				// A DM reply names no guild ("@me" is the client's pseudo-guild, not a wire id).
				guild_id: wireGuildId(replyingto.guild),
				channel_id: replyingto.channel.id,
				message_id: replyingto.id,
			};
		}
		const msgNonce = nonce || createMachloketNonce();
		const displayContent = content || poll?.question.text || "";
		const msgTimestamp = timestamp ?? new Date().toISOString();
		const liveChannel = () => this.localuser?.channelids?.get(this.id);

		let prom: Promise<void>;
		let res: XMLHttpRequest;
		let funcs:
			| undefined
			| {
					progress: (total: number, sofar: number) => void;
					failed: (restart: () => void) => void;
					void: () => void;
			  };
		const progress = (e: ProgressEvent<EventTarget>) => {
			funcs?.progress(e.total, e.loaded);
		};

		// The send's bucket (POST, this channel): a 429 here holds the next send on this channel
		// for its window; the history reads (GET) are a bucket of their own.
		// A fresh read per call, like resend's open(): a recovery can move this.info.api mid-send.
		const sendUrl = () => this.info.api + "/channels/" + this.id + "/messages";
		const resend = () => {
			// A fresh read per send: a recovery can move this.info.api between sends, and the
			// credential guard must judge the very URL open() goes to.
			const url = sendUrl();
			res.open("POST", url);
			// The timeout the send was configured with stands: the attachment path is untimed
			// (configureApiXhr), and re-capping it here would hang the bubble with no handler.
			setXhrAccountHeaders(res, this.headers, url);
			if (ctype) {
				res.setRequestHeader("Content-type", ctype);
			}
			res.send(rbody);
		};
		let rateLimitRetried = false;
		// The failed bubble's retry button: a fresh send at the back of the bucket's line (the
		// bubble has moved to the bottom), waiting out any window, with its own resend after a 429.
		const retryByHand = () => {
			rateLimitRetried = false;
			ticket = rateLimitTicket();
			this.localuser?.markOutboxSending?.(this.id, msgNonce);
			void (async () => {
				await waitRateLimit(sendUrl(), "POST", ticket);
				resend();
			})().catch(() => fail());
		};
		const fail = () => {
			this.localuser?.markOutboxFailed?.(this.id, msgNonce);
			const live = liveChannel();
			if (live && live !== this) {
				live.markOutboxBubbleFailed(msgNonce);
			} else {
				funcs?.failed(retryByHand);
			}
		};

		const promiseHandler = (resolve: () => void) => {
			res.responseType = "json";
			res.onload = () => {
				if (res.status === 401) {
					handleUnauthorized(sendUrl(), {
						headers: this.headers,
					});
				}
				if (res.status === 429) {
					const limit = res.response as {code?: number; retry_after?: unknown} | null;
					// Slowmode (20016) has its own countdown and no retry; any other 429 arms its
					// window (every later send on this route waits it out) and re-sends once when
					// the window ends, the bubble staying in flight meanwhile.
					if (limit?.code !== 20016) {
						// Read exposed headers from getAllResponseHeaders() first so cross-origin
						// 429s that don't expose Retry-After / X-RateLimit-Global don't log
						// "Refused to get unsafe header" on per-name getResponseHeader() calls.
						const rawHeaders =
							typeof res.getAllResponseHeaders === "function" ? res.getAllResponseHeaders() : null;
						let headers: {get(name: string): string | null};
						if (typeof rawHeaders === "string") {
							const exposed = new Map<string, string>();
							for (const line of rawHeaders.split(/\r?\n/)) {
								const sep = line.indexOf(":");
								if (sep <= 0) continue;
								const key = line.slice(0, sep).trim().toLowerCase();
								const val = line.slice(sep + 1).trim();
								const prev = exposed.get(key);
								exposed.set(key, prev === undefined ? val : `${prev}, ${val}`);
							}
							headers = {get: (name: string) => exposed.get(name.toLowerCase()) ?? null};
						} else {
							headers = {get: (name: string) => res.getResponseHeader(name)};
						}
						armRateLimit(sendUrl(), limit, "POST", headers);
						if (!rateLimitRetried) {
							rateLimitRetried = true;
							// Waits the bucket's window as it stands when it ends: a longer window armed
							// meanwhile holds the resend too. The send's ticket keeps its place ahead of
							// later sends on the channel. The send URL always has a window key: Specialuser
							// normalizes every API base to end in /v9. A throw from resend fails the bubble.
							void (async () => {
								await waitRateLimit(sendUrl(), "POST", ticket);
								resend();
							})().catch(() => fail());
							return;
						}
					}
				}
				if (res.status !== 200) {
					// Refused: the bubble goes and the composer gets the text back; when the caller
					// could not put it back, the bubble stays as failed so the message is not lost.
					let putBack: boolean | void = false;
					try {
						putBack = onRes("NotOk");
					} catch (e) {
						// A restore that threw put nothing back: keep the message as failed.
						console.error(e);
					}
					if (putBack === false) fail();
					else ressy("NotOk");
					const body = res.response as {code?: number; message?: unknown; errors?: unknown} | null;
					// Only over this channel's composer: a reply that lands after the user moved on
					// would otherwise sit under another channel's box.
					const focused = currentFocus();
					if (focused) {
						if (body?.code === 20016) {
							focused.slowmode(true);
						} else {
							Channel.showSendError(
								sendErrorText(body, this.guild?.properties?.verification_level),
							);
						}
					}
				} else {
					this.localuser?.removeOutboxEntry?.(this.id, msgNonce);
					const live = liveChannel();
					const target = live ?? this;
					const createdId = (res.response as {id?: unknown} | null)?.id;
					// The bubble waits for the message's gateway event, unless that can't come any more:
					// the message is loaded, or the channel is already past it (the server answers a
					// retry of a send it has stored with that message, and sends no event).
					if (
						typeof createdId === "string" &&
						(target.messages?.has(createdId) || target.isPast(createdId))
					) {
						target.voidOutboxBubble(msgNonce);
					}
					ressy("Ok");
					onRes("Ok");
					if (!resOnce && res?.status) {
						resOnce = true;
					}
				}
				resolve();
			};
		};

		let rbody: string | FormData;
		let ctype: string | undefined;
		const maybeUpdate = () => {
			if ("updatePosition" in this && this.updatePosition instanceof Function) {
				this.updatePosition(Date.now());
			}
		};
		maybeUpdate();
		ressy = async (e) => {
			if (e == "NotOk") {
				this.localuser?.removeOutboxEntry?.(this.id, msgNonce);
				funcs?.void();
				const live = liveChannel();
				if (live && live !== this) {
					live.voidOutboxBubble(msgNonce);
				}
				return;
			}
		};
		this.localuser?.upsertOutboxEntry?.({
			channelId: this.id,
			nonce: msgNonce,
			content,
			displayContent,
			attachments,
			replyjson,
			sticker_ids,
			embeds,
			poll,
			timestamp: msgTimestamp,
			status: "sending",
		});
		if (attachments.length === 0) {
			const body: {
				content: string;
				nonce: string;
				message_reference: {guild_id?: string; channel_id: string; message_id: string} | undefined;
				sticker_ids: string[];
				embeds: embedjson[];
				poll: creatPollJSON | undefined;
			} = {
				content,
				nonce: msgNonce,
				message_reference: undefined,
				sticker_ids,
				embeds,
				poll,
			};
			if (replyjson) {
				body.message_reference = replyjson;
			}
			res = new XMLHttpRequest();
			res.responseType = "json";
			res.upload.onprogress = progress;
			configureApiXhr(res, fail);
			prom = new Promise<void>(promiseHandler);
			// A fresh read per send: a recovery can move this.info.api between sends, and the
			// credential guard must judge the very URL open() goes to.
			const url = this.info.api + "/channels/" + this.id + "/messages";
			res.open("POST", url);
			if ((ctype = this.headers["Content-type"])) {
				res.setRequestHeader("Content-type", ctype);
			}
			setXhrAccountHeaders(res, this.headers, url);
			funcs = await this.makeFakeMessage(
				// The bubble doesn't draw a poll: its question says which one a failed bubble is.
				displayContent,
				[],
				body.message_reference,
				sticker_ids,
				body.nonce,
				embeds,
				{timestamp: msgTimestamp},
			);

			// A send on a rate-limited route waits out the window before it goes (the bubble is up).
			await waitRateLimit(sendUrl(), "POST", ticket);
			try {
				res.send((rbody = JSON.stringify(body)));
			} catch {
				fail();
			}
			/*
			res = fetch(this.info.api + "/channels/" + this.id + "/messages", {
				method: "POST",
				headers: this.headers,
				body: JSON.stringify(body),
			});
			*/
		} else {
			const formData = new FormData();
			const body: {
				content: string;
				nonce: string;
				message_reference: {guild_id?: string; channel_id: string; message_id: string} | undefined;
				sticker_ids: string[];
				embeds: embedjson[];
				poll: creatPollJSON | undefined;
			} = {
				content,
				nonce: msgNonce,
				message_reference: undefined,
				sticker_ids,
				embeds,
				poll,
			};
			if (replyjson) {
				body.message_reference = replyjson;
			}
			formData.append("payload_json", JSON.stringify(body));
			for (const i in attachments) {
				formData.append("files[" + i + "]", attachments[i]);
			}

			res = new XMLHttpRequest();
			res.responseType = "json";
			res.upload.onprogress = progress;
			// Attachment uploads are untimed (a 30 s cap would kill large files on slow uplinks).
			configureApiXhr(res, fail, 0);
			prom = new Promise<void>(promiseHandler);
			// A fresh read per send: a recovery can move this.info.api between sends, and the
			// credential guard must judge the very URL open() goes to.
			const url = this.info.api + "/channels/" + this.id + "/messages";
			res.open("POST", url, true);

			setXhrAccountHeaders(res, this.headers, url);

			funcs = await this.makeFakeMessage(
				displayContent,
				this.createFakeAttachmentPreviews(attachments),
				body.message_reference,
				sticker_ids,
				body.nonce,
				embeds,
				{timestamp: msgTimestamp},
			);
			// A send on a rate-limited route waits out the window before it goes (the bubble is up).
			await waitRateLimit(sendUrl(), "POST", ticket);
			try {
				res.send((rbody = formData));
			} catch {
				fail();
			}
			/*
			res = fetch(this.info.api + "/channels/" + this.id + "/messages", {
				method: "POST",
				body: formData,
				headers: {Authorization: this.headers.Authorization},
			});
			*/
		}

		return prom;
	}
	unreads() {
		if (!this.hasunreads) {
			if (this.myhtml) {
				this.myhtml.classList.remove("cunread", "mentioned");
			}
		} else {
			if (this.myhtml) {
				this.myhtml.classList.add("cunread");
			}
			if (this.mentions !== 0) {
				this.myhtml?.classList.add("mentioned");
			}
		}
	}
	async goToBottom(opts?: {openIfClosed?: boolean}) {
		if (this.lastmessageid) await this.focus(this.lastmessageid, false, opts);
	}
	async messageCreate(messagep: messageCreateJson): Promise<void> {
		if (this.totalMessageSent !== undefined) this.totalMessageSent++;
		if (this.messageCount !== undefined) this.messageCount++;
		if (!this.hasPermission("VIEW_CHANNEL")) {
			return;
		}
		if (this.messages.get(messagep.d.id)) {
			console.error("Duped message?");
			return;
		}
		if (messagep.d.nonce != null) {
			const nonce = String(messagep.d.nonce);
			this.nonces.add(nonce);
			this.localuser?.removeOutboxEntry?.(this.id, nonce);
			setTimeout(
				() => {
					this.nonces.delete(nonce);
				},
				1000 * 60 * 5,
			);
		}

		if (!this.lastmessageid) {
			this.topid = messagep.d.id;
		}
		const messagez = new Message(messagep.d, this);
		Member.resolveMember(messagez.author, this.guild).then((_) => {
			this.typingmap.delete(_ as Member);
			this.rendertyping();
		});
		this.lastmessage = messagez;
		if (this.lastmessageid && this.lastmessageid !== messagez.id) {
			this.idToNext.set(this.lastmessageid, messagez.id);
			this.idToPrev.set(messagez.id, this.lastmessageid);
		} else {
			console.error("something bad happened");
		}
		if (
			(messagez.mentionsuser(this.localuser.user) || this.guild.id === "@me") &&
			messagez.author !== this.localuser.user
		) {
			this.mentions++;
		}
		this.setLastMessageId(messagez.id);

		if (this.isChatViewActive() && this.infinite.atBottom()) {
			this.lastreadmessageid = messagez.id;
		}

		this.unreads();
		this.guild.unreads();
		if (this === this.localuser.channelfocus) {
			if (!this.infinitefocus) {
				await this.tryfocusinfinate();
			}
			await this.infinite.addedBottom();
		}

		if (messagez.author === this.localuser.user) {
			this.lastSentMessage = messagez;
			this.lastreadmessageid = messagez.id;
			this.slowmode();
			this.mentions = 0;
			this.unreads();
			this.guild.unreads();
			if (this == this.localuser.channelfocus) {
				setTimeout(() => this.goToBottom({openIfClosed: false}));
			}
		}
		this.fireEvents();

		if (messagez.author === this.localuser.user) {
			return;
		}
		if (this.localuser.lookingguild?.prevchannel === this && document.hasFocus()) {
			return;
		}

		this.notify(messagez);
	}
	notititle(message: Message): string {
		const sender =
			message.type === AUTOMOD_ALERT_MESSAGE_TYPE ? I18n.automod.title() : message.author.username;
		return [sender, this.guild.properties.name, this.name].map(isolate).join(" > ");
	}
	/** The notification gates: channel/guild mute, DND, the per-channel setting, blocked author. */
	notiGates(message: Message): boolean {
		if (this.muted) return false;
		if (this.localuser.status === "dnd") return false;
		if (this.guild.muted) return false;
		if (this.trueNotiValue === "none") return false;
		if (this.trueNotiValue === "mentions" && !message.mentionsuser(this.localuser.user)) {
			return false;
		}
		if (message.type === AUTOMOD_ALERT_MESSAGE_TYPE) return true;
		return message.author.relationshipType != 2;
	}
	/** One in-flight browser prompt however many messages burst in while unset. */
	private static permissionPrompt?: Promise<NotificationPermission>;
	private askPermission(): Promise<NotificationPermission> {
		Channel.permissionPrompt ??= Notification.requestPermission()
			.then((permission) => {
				// A decision (granted or denied) is in: the enable bar has nothing left to ask. "default"
				// is no decision: a gesture-gated browser showed nothing, so the bar stays for its tap.
				if (permission !== "default") hideNotifyBanner();
				return permission;
			})
			.finally(() => {
				Channel.permissionPrompt = undefined;
			});
		return Channel.permissionPrompt;
	}
	notify(message: Message) {
		if (!this.notiGates(message)) return;

		try {
			void NotificationSoundManager.playFromPreferences();
		} catch (e) {
			console.error("Failed to play notification sound:", e);
		}
		// iOS Safari outside an installed PWA has no Notification at all.
		if (!("Notification" in window)) return;
		if (Notification.permission === "granted") {
			NotificationHandler.sendMessageNotification(message).catch((e) =>
				console.error("Couldn't show the notification:", e),
			);
		} else if (Notification.permission !== "denied") {
			// Bursts share one prompt; a dismissed one doesn't re-ask for THIS message
			// (or replay the sound) — a later message may ask afresh.
			void this.askPermission()
				.then((permission) => {
					if (permission !== "granted") return;
					// The prompt can outlive the gate state (muted mid-prompt): re-check.
					if (!this.notiGates(message)) return;
					return NotificationHandler.sendMessageNotification(message);
				})
				.catch((e) => console.error("Couldn't show the notification:", e));
		}
	}
	voiceMode: "VoiceOnly" | "ChatAndVoice" = "VoiceOnly";
	/** Takes the server's overwrites, keeping each one's type for the saves that send it back. */
	private setOverwrites(list: channeljson["permission_overwrites"] | undefined) {
		this.permission_overwrites = new Map();
		this.overwriteTypes = new Map();
		this.permission_overwritesar = (list ?? []).map((r) => {
			const p = new Permissions(r.allow, r.deny);
			this.permission_overwrites.set(r.id, p);
			// Only the contract's types (role, member, group); anything else falls back to a guess.
			if (r.type === 0 || r.type === 1 || r.type === 2) this.overwriteTypes.set(r.id, r.type);
			return [r.id, p];
		});
	}
	/** The type to send for `id`'s overwrite: the one the server gave it, or for a new overwrite,
	 * a role's (0) when the guild has that role and a member's (1) otherwise. Guessing from the
	 * cached users or the current roles alone mislabels an uncached member or a deleted role. */
	private overwriteType(id: string): OverwriteType {
		return this.overwriteTypes.get(id) ?? (this.guild.roleids.has(id) ? 0 : 1);
	}
	async updateRolePermissions(id: string, perms: Permissions): Promise<boolean> {
		// The editor keeps mutating `perms` (another role opened mid-save); keep what was sent.
		const {allow, deny} = perms;
		const type = this.overwriteType(id);
		const stored = this.permission_overwrites.get(id);
		const before = stored && {allow: stored.allow, deny: stored.deny};
		const res = await apiFetch(this.info.api + "/channels/" + this.id + "/permissions/" + id, {
			method: "PUT",
			headers: this.headers,
			body: JSON.stringify({
				allow: allow.toString(),
				deny: deny.toString(),
				id,
				type,
			}),
		}).catch(() => undefined);
		// Refused, e.g. bits one doesn't hold (403 50013): the overwrite stays as it was.
		if (!res?.ok) {
			await showRefusal(res);
			return false;
		}
		this.overwriteTypes.set(id, type);
		// A new overwrite is left to the channel update that brings it.
		if (before) this.permission_overwrites.get(id)?.accept(before, {allow, deny});
		return true;
	}
}
Channel.setupcontextmenu();
export {Channel};
