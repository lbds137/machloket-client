import {isolate} from "./utils/bidi.js";
import {Contextmenu} from "./contextmenu.js";
import {User} from "./user.js";
import {Member} from "./member.js";
import {MarkDown, saveCaretPosition} from "./markdown.js";
import {Embed, teardownGifVideos} from "./embed.js";
import {Channel} from "./channel.js";
import {Localuser} from "./localuser.js";
import {Role} from "./role.js";
import {File} from "./file.js";
import {SnowFlake} from "./snowflake.js";
import {
	channeljson,
	emojijson,
	interactionEvents,
	memberjson,
	messagejson,
	polljson,
	pollUpdateJson,
	userjson,
} from "./jsontypes.js";
import {Emoji} from "./emoji.js";
import {mobile} from "./utils/utils.js";
import {I18n} from "./i18n.js";
import {Hover} from "./hover.js";
import {Dialog} from "./settings.js";
import {Sticker} from "./sticker.js";
import {Components} from "./interactions/compontents.js";
import {ImagesDisplay} from "./disimg";
import {ReportMenu} from "./reporting/report.js";
import {BOT_HIDE_TAG, getBotConfigs} from "./utils/storage/botConfigs.js";
import {drawerOwnsTouch} from "./utils/drawerSwipe.js";
import {fetchRetryOnce} from "./utils/rateLimit.js";
import {tooLongReason} from "./utils/messageLimit.js";
import {isVerificationRefusal, verificationRefusalText} from "./utils/refusalText.js";
import {showRefusal} from "./utils/showRefusal.js";
import {apiFetch} from "./utils/apiFetch.js";
import {assignableKey} from "./utils/assignableKey.js";
import {
	AUTOMOD_ALERT_MESSAGE_TYPE,
	automodAlertHeadline,
	automodAlertSummary,
	automodOutcomeLabel,
	formatAutomodTimeout,
	parseAutomodAlert,
	resolveAlertChannel,
} from "./utils/automodAlert.js";

export interface ForwardSnapshot {
	content?: MarkDown;
	attachments: File[];
	embeds: Embed[];
	components?: Components;
	timestamp?: string | number;
	edited_timestamp?: string | null;
}

/** Switches a rendered reply chip to the deleted-target placeholder (idempotent).
 * Replaces the username span so bound profile/nickname listeners on the deleted target detach. */
function markReplyDeleted(replyline: HTMLElement) {
	replyline.dataset.replyDeleted = "1";
	replyline.querySelector(".replypfp")?.remove();
	const reply = replyline.querySelector<HTMLElement>(".replytext");
	if (reply) {
		reply.onclick = null;
		reply.remove();
	}
	const username = replyline.querySelector<HTMLElement>("span");
	if (username) {
		const deleted = document.createElement("span");
		deleted.textContent = I18n.message.deleted();
		username.replaceWith(deleted);
	}
}

/** Whether a message's text is a link that its own image or GIF embed stands in for: Discord
 * then shows the media alone. Any other card (video, article, link) keeps the link's text. */
function embedReplacesText(embeds: Embed[], text: string) {
	return embeds.some((embed) => embed.replacesLinkText(text));
}

/** Appends `list` of embeds into `container`. When a GIF's media fails at the network, drops the
 * empty box and restores `hiddenText` if this embed stood in for it; returns true when the
 * embed's exact URL is already present in `visibleText` (avoiding a duplicate link — kept exact
 * rather than fuzzy-normalized so redirected or server-normalized URLs still render a harmless
 * fallback link on media failure without false-suppressing it), and false otherwise (including
 * bot captions without the URL or emoji-only messages) so the embed renders a safe fallback link
 * itself. */
function appendEmbeds(
	container: HTMLElement,
	list: Embed[],
	hiddenText: {text: string; restore: () => void} | undefined,
	visibleText: string,
) {
	const embeds = document.createElement("div");
	for (const thing of list) {
		try {
			const el = thing.generateHTML(() => {
				if (hiddenText && thing.replacesLinkText(hiddenText.text)) {
					el.remove();
					if (!embeds.childElementCount) embeds.remove();
					hiddenText.restore();
					return true;
				}
				const url = thing.json.url;
				if (typeof url === "string" && url && visibleText.includes(url)) {
					el.remove();
					if (!embeds.childElementCount) embeds.remove();
					return true;
				}
				return false;
			});
			embeds.appendChild(el);
		} catch (err) {
			console.error("[Message] failed to render embed", err);
			if (hiddenText && thing.replacesLinkText(hiddenText.text)) {
				hiddenText.restore();
			}
		}
	}
	if (embeds.childElementCount) container.appendChild(embeds);
}

/** What a preview of `message` shows: its own text, or for a forward (whose own body is
 * empty) the forwarded text; a bot's message may hold its text in components only, one block
 * each. */
export function previewBlocks(message: Message): MarkDown[] {
	if (message.content.rawString.trim()) return [message.content];
	const fwd = message.forwardSnapshot;
	if (fwd?.content?.rawString.trim()) return [fwd.content];
	const texts = (fwd ?? message).components?.previewTexts ?? [];
	return texts.filter((text) => text.trim()).map((text) => new MarkDown(text, message.channel));
}

/** Drawn `blocks` as one line, a space between them. */
export function previewLine(blocks: HTMLElement[]): HTMLElement {
	const line = document.createElement("span");
	line.append(...blocks.flatMap((block, i) => (i ? [" ", block] : [block])));
	return line;
}

/** Puts the word "Spoiler" in place of the words behind each spoiler of drawn markdown, where the
 * reader can't lift the cover. */
export function hideSpoilers(html: HTMLElement) {
	// The kept form (a composer's, the inbox's) marks them "unspoiled".
	for (const cover of html.querySelectorAll(".spoiler, .unspoiled")) {
		cover.textContent = I18n.spoiler();
	}
}

/** Whether `message`, or what it forwards, carries something its text doesn't show. */
export function hasAttached(message: Message): boolean {
	// A forward's own fields are empty: what it carries is in its snapshot.
	const {attachments, embeds, components} = message.forwardSnapshot ?? message;
	return !!(
		attachments?.length ||
		embeds?.length ||
		message.stickers?.length ||
		components?.hasMedia
	);
}

/** Discord's "used /command" pill on an interaction reply line: a slash glyph and the
 * command's path ("walk browse"), no other chrome. */
export function interactionCommandChip(label: string): HTMLElement {
	const chip = document.createElement("span");
	chip.classList.add("interactionCommand");
	const slash = document.createElement("span");
	slash.classList.add("interactionCommandSlash");
	slash.textContent = "/";
	chip.append(slash, document.createTextNode(label));
	return chip;
}

function decodeBase64Safe(value: string): string | undefined {
	try {
		return atob(value);
	} catch {
		return undefined;
	}
}

function humanizeClientName(name: string): string {
	return name
		.replace(/[-_]+/g, " ")
		.replace(/\b\w/g, (match) => match.toUpperCase())
		.trim();
}

function isSafeClientName(name: string): boolean {
	return /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(name);
}

export function getClientLabelFromNonce(nonce?: string | number | null): string | undefined {
	if (nonce == null) return undefined;
	const text = String(nonce);
	if (!text) return undefined;
	if (/^\d{1,10}$/.test(text)) {
		return "Fermi";
	}
	if (text.startsWith("pax-")) {
		return "Pax";
	}

	const decoded = decodeBase64Safe(text);
	if (!decoded) return undefined;

	const parts = decoded.split("|");
	const head = parts[0]?.trim() || "";
	const second = parts[1]?.trim() || "";
	if (!head || !isSafeClientName(head)) return undefined;

	if (second.startsWith("hoshika-core-")) {
		const prettyPlatform = head ? humanizeClientName(head) : undefined;
		const core = second.slice("hoshika-core-".length);
		if (core && prettyPlatform) return `${prettyPlatform} using Hoshika-core ${core}`;
		if (core) return `Hoshika-core ${core}`;
		return "Hoshika";
	}

	if (head.startsWith("machloket-")) {
		return "Machloket";
	}
	if (head.startsWith("fermo-")) {
		return "Fermo";
	}
	if (head.startsWith("hoshi-")) {
		const version = head.slice("hoshi-".length).split("|")[0];
		return version ? `Hoshi ${version}` : "Hoshi";
	}
	return undefined;
}

/** Whether a reaction's emoji is `emoji`: a custom emoji by id (two guilds can share a
 * name), a unicode one by name. */
function sameReactionEmoji(
	reaction: {name?: string; id?: string},
	emoji: {name?: string; id?: string},
) {
	return emoji.id ? reaction.id === emoji.id : !reaction.id && reaction.name === emoji.name;
}

/** A reaction's emoji as a URL path segment: `name:id` for a custom emoji, the encoded
 * character(s) for a unicode one. Both parts are encoded, and a dot-only segment (which the
 * URL parser would resolve as a path step) is undefined: the caller sends nothing. */
export function reactionPathSegment(emoji: {name?: string; id?: string}) {
	const name = encodeURIComponent(emoji.name ?? "");
	const segment = emoji.id ? `${name}:${encodeURIComponent(emoji.id)}` : name;
	return /^(\.|%2e){1,2}$/i.test(segment) ? undefined : segment;
}

/** Up to `limit` users who reacted to `message` with `emoji`. An error answer (not a list)
 * is nobody rather than a throw. A 429 waits and asks again once (the reactions popup);
 * `retry: false` asks once (the hover preview, whose tooltip mustn't outlive the mouse). */
export async function fetchReactionUsers(
	message: Message,
	emoji: {name?: string; id?: string},
	limit: number,
	{retry = true}: {retry?: boolean} = {},
): Promise<userjson[]> {
	const segment = reactionPathSegment(emoji);
	if (segment === undefined) return [];
	const url = `${message.info.api}/channels/${message.channel.id}/messages/${message.id}/reactions/${segment}?limit=${limit}&type=0`;
	const init = {headers: message.headers};
	const f = await (retry ? fetchRetryOnce(url, init) : apiFetch(url, init));
	const body: unknown = await f.json().catch(() => []);
	return Array.isArray(body) ? (body as userjson[]) : [];
}

/** A message's open editor. */
interface MessageEditor {
	box: HTMLDivElement;
	/** The part that's typed in. */
	area: HTMLDivElement;
	md: MarkDown;
	/** The message's own text at the last render. */
	base: string;
	/** It's about to be focused. */
	focusWaiting: boolean;
	/** An input method is composing text in it. */
	composing: boolean;
	/** A render came while composing, and is done once that ends. */
	renderWaiting: boolean;
}

/** Taking an element out of the page drops its focus and selection. When `area` has the focus,
 * this is what gives both back once `area` is in the page again. */
function holdFocus(area: HTMLElement): (() => void) | undefined {
	if (area.ownerDocument.activeElement !== area) return;
	const selection = area.ownerDocument.getSelection();
	if (!selection) return () => area.focus({preventScroll: true});
	const {anchorNode, anchorOffset, focusNode, focusOffset} = selection;
	return () => {
		if (!area.isConnected) return;
		area.focus({preventScroll: true});
		if (!area.contains(anchorNode) || !area.contains(focusNode)) return;
		if (anchorNode && focusNode) {
			selection.setBaseAndExtent(anchorNode, anchorOffset, focusNode, focusOffset);
		}
	};
}

class Message extends SnowFlake {
	static contextmenu = new Contextmenu<Message, void>("message menu");
	stickers!: Sticker[];
	owner: Channel;
	headers: Localuser["headers"];
	embeds: Embed[] = [];
	author!: User;
	mentions = new Set<string>();
	mention_roles = new Set<Role>();
	mention_everyone!: boolean;
	attachments: File[] = []; //probably should be its own class tbh, should be Attachments[]
	message_reference?: {
		guild_id?: string;
		channel_id?: string;
		message_id?: string;
		type?: number;
	};
	forwardSnapshot?: ForwardSnapshot;
	type!: number;
	private timestamp!: number | string;
	content!: MarkDown;
	static del: Promise<void>;
	static resolve: Function;
	/*
		weakdiv:WeakRef<HTMLDivElement>;
			set div(e:HTMLDivElement){
			if(!e){
			this.weakdiv=null;
			return;
			}
			this.weakdiv=new WeakRef(e);
			}
			get div(){
			return this.weakdiv?.deref();
			}
			*/
	private weakDiv?: WeakRef<HTMLDivElement>;
	get div(): HTMLDivElement | undefined {
		return this.weakDiv?.deref();
	}
	set div(div: HTMLDivElement | undefined) {
		if (div === undefined) {
			this.weakDiv = undefined;
			return;
		}
		this.weakDiv = new WeakRef(div);
	}
	member?: Member;
	reactions: {
		count: number;
		emoji: emojijson;
		me: boolean;
	}[] = [];
	pinned!: boolean;
	flags: number = 0;
	poll?: polljson;
	nonce: string = "";
	components?: Components;
	edited_timestamp: string | null = null;
	thread?: Channel;

	getTimeStamp() {
		return new Date(this.timestamp).getTime();
	}
	static setup() {
		this.del = new Promise((_) => {
			this.resolve = _;
		});
		Message.setupcmenu();
	}
	/** Whether the user can edit this: their own plain message or reply, not a forward or a
	 * system line (a pin, a join…). */
	canEdit() {
		return (
			this.author.id === this.localuser.user.id &&
			[0, 19].includes(this.type) &&
			this.message_reference?.type !== 1 &&
			// No edit on a poll (Discord hides it too): the poll is content of its own and the
			// server refuses the edit.
			!this.poll &&
			// The server refuses an edit in an archived thread, and asks what a send asks otherwise
			// (the send right; MANAGE_THREADS in a locked thread). A deleted recipient stops only sends.
			!this.channel.threadData?.archived &&
			(this.channel.canMessage || this.channel.recipientDeleted)
		);
	}
	canReply() {
		return !this.ephemeral && this.channel.canMessage;
	}
	/** Adding a reaction, not removing your own: the server refuses only the add while archived. */
	canAddReaction() {
		return (
			!this.ephemeral &&
			this.channel.hasPermission("ADD_REACTIONS") &&
			!this.channel.threadData?.archived
		);
	}
	static setupcmenu() {
		Message.contextmenu.addButton(
			() => I18n.message.apps(),
			function (this: Message) {
				// Scoped to this channel: in DMs each channel has its own bots.
				const commands = this.channel.guild.cachedContextCommands(this.channel.id);
				if (commands.length === 1) {
					void commands[0].submitContext(this.id, this.channel);
					return;
				}
				const dio = new Dialog(I18n.message.apps());
				for (const command of commands) {
					dio.options.addButtonInput("", command.localizedName, () => {
						dio.hide();
						void command.submitContext(this.id, this.channel);
					});
				}
				dio.show();
			},
			{
				visible: function () {
					// The first open may precede the fetch (this starts it); later ones see the
					// stored list.
					return (
						!this.ephemeral && this.channel.guild.cachedContextCommands(this.channel.id).length > 0
					);
				},
			},
		);
		Message.contextmenu.addButton(
			() => I18n.message.edit(),
			function (this: Message) {
				this.setEdit();
			},
			{
				visible: function () {
					return this.canEdit();
				},

				icon: {
					css: "svg-edit",
				},
			},
		);
		Message.contextmenu.addButton(
			() => I18n.reply(),
			function (this: Message) {
				this.channel.setReplying(this);
			},
			{
				icon: {
					css: "svg-reply",
				},
				visible: function () {
					return this.canReply();
				},
			},
		);
		Message.contextmenu.addButton(
			() => I18n.message.forward(),
			function (this: Message) {
				this.forward();
			},
			{
				icon: {
					css: "svg-forward",
				},
				visible: function () {
					return !this.ephemeral && !this.loading && (this.type === 0 || this.type === 19);
				},
			},
		);
		Message.contextmenu.addButton(
			() => I18n.message.reactionAdd(),
			function (this: Message, _, e: MouseEvent) {
				Emoji.emojiPicker(e.x, e.y, this.localuser).then((_) => {
					if (!_) return;
					this.reactionToggle(_);
				});
			},
			{
				icon: {
					css: "svg-emoji",
				},
				visible: function () {
					// An ephemeral message is yours alone: the server has nothing to react to.
					return this.canAddReaction();
				},
			},
		);

		Message.contextmenu.addButton(
			() => I18n.message.createThread(),
			function () {
				const dio = new Dialog(I18n.message.threadOptions());
				const opt = dio.options.addForm(
					"",
					(body) => {
						const channelJson = body as channeljson;
						this.guild.goToThread(channelJson.id);
						dio.hide();
					},
					{
						fetchURL:
							this.info.api + "/channels/" + this.channel.id + "/messages/" + this.id + "/threads",
						api: this.info.api,
						headers: this.headers,
					},
				);
				opt.onErrorBody = (body) => {
					if (isVerificationRefusal(body)) {
						opt.showPrimError(verificationRefusalText(this.guild?.properties?.verification_level));
						return true;
					}
					return false;
				};
				opt.addTextInput(I18n.threads.name(), "name");
				dio.show();
			},
			{
				visible: function () {
					return !this.ephemeral && this.channel.hasPermission("CREATE_PUBLIC_THREADS");
				},
			},
		);
		Message.contextmenu.addButton(
			() => I18n.message.reactions(),
			function (this: Message) {
				this.viewReactions();
			},
			{
				visible: function () {
					return !!this.reactions.length;
				},
			},
		);

		Message.contextmenu.addSeperator();
		Message.contextmenu.addButton(
			() => I18n.copyrawtext(),
			function (this: Message) {
				navigator.clipboard.writeText(this.content.rawString);
			},
			{
				visible: function () {
					return this.type !== AUTOMOD_ALERT_MESSAGE_TYPE;
				},
				icon: {
					css: "svg-copy",
				},
			},
		);
		Message.contextmenu.addGroup("copyLink");
		Message.contextmenu.addButton(
			() => I18n.copyLink(),
			function (this: Message) {
				navigator.clipboard.writeText(
					`${window.location.origin}/channels/${this.guild.id}/${this.channel.id}/${this.id}`,
				);
			},
			{
				icon: {
					css: "svg-link",
				},
			},
		);
		Message.contextmenu.addButton(
			() => I18n.pinMessage(),
			function (this: Message) {
				return this.setPinned(true);
			},
			{
				icon: {
					css: "svg-pin",
				},
				visible: function () {
					if (this.pinned || this.ephemeral) return false;
					if (this.channel.guild.id === "@me") return true;
					return this.channel.hasPermission("MANAGE_MESSAGES");
				},
			},
		);

		Message.contextmenu.addButton(
			() => I18n.unpinMessage(),
			function (this: Message) {
				return this.setPinned(false);
			},
			{
				icon: {
					css: "svg-pin",
				},
				visible: function () {
					if (!this.pinned) return false;
					if (this.channel.guild.id === "@me") return true;
					return this.channel.hasPermission("MANAGE_MESSAGES");
				},
			},
		);

		Message.contextmenu.addButton(
			() => I18n.copymessageid(),
			function (this: Message) {
				navigator.clipboard.writeText(this.id);
			},
		);

		Message.contextmenu.addSeperator();
		Message.contextmenu.addButton(
			() => I18n.message.delete(),
			function (this: Message) {
				this.confirmDelete();
			},
			{
				visible: function () {
					// An ephemeral message has its own Dismiss.
					return !this.ephemeral && this.canDelete();
				},
				icon: {
					css: "svg-delete",
				},
				color: "red",
			},
		);
		Message.contextmenu.addButton(
			() => I18n.message.endPoll(),
			function (this: Message) {
				this.confirmDeletePoll();
			},
			{
				visible: function () {
					return (
						this.author.id === this.localuser.user.id &&
						!!this.poll &&
						!this.poll.results?.is_finalized
					);
				},
				color: "red",
			},
		);
		Message.contextmenu.addButton(
			() => I18n.message.report(),
			async function () {
				const menu = await ReportMenu.makeReport("message", this.localuser, {message: this});
				menu?.spawnMenu();
			},
			{
				visible: function () {
					return (
						!this.ephemeral &&
						this.type !== AUTOMOD_ALERT_MESSAGE_TYPE &&
						this.author.id !== this.localuser.user.id
					);
				},
				color: "red",
			},
		);

		Message.contextmenu.addSeperator();
		Message.contextmenu.addButton(
			function (this: Message) {
				const clientLabel = getClientLabelFromNonce(this.nonce)!;
				return I18n.usedClient(clientLabel);
			},
			() => {},
			{
				visible: function () {
					return !!getClientLabelFromNonce(this.nonce);
				},
				enabled: () => false,
			},
		);
	}
	viewReactions() {
		const dio = new Dialog(I18n.message.reactionsTitle());
		const div = document.createElement("div");
		div.classList.add("flexltr");
		const reactions = document.createElement("div");
		reactions.classList.add("flexttb", "reactionList");

		const list = document.createElement("div");
		list.classList.add("flexttb", "reactionUserList");
		let curSelect = document.createElement("div");
		reactions.append(
			...this.reactions.map((reaction) => {
				const button = document.createElement("div");

				const emoji = new Emoji(reaction.emoji, this.guild);
				button.append(emoji.getHTML(), `(${reaction.count})`);
				let users: User[] | undefined = undefined;
				button.onclick = async () => {
					curSelect.classList.remove("current");

					curSelect = button;
					curSelect.classList.add("current");
					if (!users) {
						users = (await fetchReactionUsers(this, reaction.emoji, 50)).map(
							(_) => new User(_, this.localuser),
						);
						// A 429 wait can outlast a click on another reaction: keep the list, don't show it.
						if (curSelect !== button) return;
					}
					list.innerHTML = "";
					list.append(
						...users.map((user) => {
							return user.createWidget(this.guild);
						}),
					);
				};

				return button;
			}),
		);
		//@ts-ignore
		[...reactions.children][0].click();
		div.append(reactions, list);
		dio.options.addHTMLArea(div);
		dio.show();
	}
	setEdit() {
		if (this.type === AUTOMOD_ALERT_MESSAGE_TYPE) return;
		const prev = this.channel.editing;
		this.channel.editing = this;
		if (prev && prev !== this) prev.generateMessage();
		if (this.editor && prev === this) {
			// Asked for again while it's open: what's typed stays, and it takes the focus.
			this.focusEditor(this.editor);
			return;
		}
		this.editor = undefined;
		this.generateMessage(undefined, false);
	}
	constructor(messagejson: messagejson, owner: Channel, dontStore = false) {
		super(messagejson.id);
		this.owner = owner;
		this.headers = this.owner.headers;
		this.giveData(messagejson);
		if (!dontStore) {
			this.owner.messages.set(this.id, this);
			// Only the user's own: the server stores a nonce per author. A bubble carries its own.
			if (
				this.nonce &&
				!this.id.startsWith("fake") &&
				messagejson.author?.id === this.localuser?.user?.id
			) {
				this.owner.outboxLanded?.(this.nonce);
			}
			if (messagejson.referenced_message && messagejson.message_reference?.type !== 1)
				this.localuser.giveMessage(messagejson.referenced_message);
		}
	}
	/** The reactions whose toggle is in flight: the reaction list changes only on the gateway's
	 * echo, so a quick second click would resend the same toggle (and stack refusals). */
	private reactionsInFlight?: Set<string>;
	async reactionToggle(emoji: string | Emoji) {
		const target =
			typeof emoji === "string"
				? {name: emoji}
				: emoji.id
					? {name: emoji.name, id: emoji.id}
					: {name: emoji.emoji || emoji.name};
		const favKey = target.id || target.name;
		if (!favKey) return;
		let remove = !!this.reactions.find((_) => sameReactionEmoji(_.emoji, target))?.me;

		const reactiontxt = reactionPathSegment(target);
		if (reactiontxt === undefined) return;
		const inFlight = (this.reactionsInFlight ??= new Set());
		if (inFlight.has(reactiontxt)) return;
		inFlight.add(reactiontxt);
		const res = await fetchRetryOnce(
			`${this.info.api}/channels/${this.channel.id}/messages/${this.id}/reactions/${reactiontxt}/@me`,
			{
				method: remove ? "DELETE" : "PUT",
				headers: this.headers,
			},
		)
			.catch(() => undefined)
			.finally(() => inFlight.delete(reactiontxt));
		if (!res?.ok)
			return showRefusal(res, {verificationLevel: this.guild?.properties?.verification_level});
		if (!remove) {
			this.localuser.favorites.addReactEmoji(favKey);
		}
	}
	/** Pins or unpins this message; a refusal says so. */
	async setPinned(pinned: boolean) {
		const f = await fetchRetryOnce(`${this.info.api}/channels/${this.channel.id}/pins/${this.id}`, {
			method: pinned ? "PUT" : "DELETE",
			headers: this.headers,
		}).catch(() => undefined);
		if (!f?.ok) alert(I18n.unableToPin());
	}
	forward(): void {
		this.openForwardDialog();
	}
	async sendForward(target: Channel | {id: string}, dio?: Dialog): Promise<Response | undefined> {
		return sendForward(this, target, dio);
	}
	openForwardDialog() {
		const dio = new Dialog(I18n.message.forwardTo());
		const div = document.createElement("div");
		div.classList.add("flexttb", "friendGroupSelect");

		const allCandidates = this.localuser?.channelids ? [...this.localuser.channelids.values()] : [];
		const allowedCandidates = allCandidates.filter(canSendToChannel);

		const candidateItems = allowedCandidates.map((channel) => ({
			channel,
			...getChannelDisplayName(channel),
		}));

		let sending = false;
		const makeList = (search: string) => {
			const query = search.trim().toLowerCase();
			const filtered = candidateItems.filter((item) => {
				if (!query) return true;
				return (
					item.primary.toLowerCase().includes(query) ||
					(item.secondary ? item.secondary.toLowerCase().includes(query) : false)
				);
			});
			div.innerHTML = "";
			for (const item of filtered) {
				const row = document.createElement("div");
				row.classList.add("flexltr");
				row.style.cursor = "pointer";

				const textContainer = document.createElement("div");
				textContainer.classList.add("flexttb");
				const primarySpan = document.createElement("span");
				primarySpan.textContent = item.primary;
				textContainer.append(primarySpan);
				if (item.secondary) {
					const secondarySpan = document.createElement("span");
					secondarySpan.textContent = item.secondary;
					secondarySpan.classList.add("subtext");
					textContainer.append(secondarySpan);
				}
				row.append(textContainer);

				row.onclick = () => {
					if (sending) return;
					sending = true;
					void this.sendForward(item.channel, dio).finally(() => {
						sending = false;
					});
				};
				div.append(row);
			}
		};

		const searchInput = dio.options.addTextInput("", () => {});
		searchInput.onchange = makeList;
		dio.options.addHTMLArea(div);
		makeList("");

		dio.show();
	}

	giveData(messagejson: messagejson) {
		const func = this.channel.infinite.snapBottom();
		for (const thing of Object.keys(messagejson)) {
			if (thing === "attachments") {
				this.attachments = [];
				for (const thing of messagejson.attachments) {
					this.attachments.push(new File(thing, this));
				}
				continue;
			} else if (thing === "content") {
				const newContent = messagejson[thing] || "";
				this.content = new MarkDown(newContent, this.channel, {
					everyoneChips: () => this.mention_everyone === true,
				});
				this.savedEdit = undefined;
				continue;
			} else if (thing === "id" || thing === "member") {
				continue;
			} else if (thing === "embeds") {
				this.embeds = [];
				if (Array.isArray(messagejson.embeds)) {
					for (const emb of messagejson.embeds) {
						if (!emb || typeof emb !== "object") continue;
						try {
							this.embeds.push(new Embed(emb, this));
						} catch (err) {
							console.error("[Message] failed to construct embed", err);
						}
					}
				}
				continue;
			} else if (thing === "author" || thing === "mentions") {
				continue;
			} else if (thing === "sticker_items") {
				this.stickers = (messagejson.sticker_items || []).map((_) => {
					const guild = this.localuser.guildids.get(_.guild_id as string);
					return new Sticker(_, guild || this.localuser);
				});
			} else if (thing === "components" && messagejson.components) {
				try {
					this.components = new Components(messagejson.components, this);
				} catch (err) {
					this.components = undefined;
					console.error("[Message] failed to construct components", err);
				}
				continue;
			} else if (thing === "reactions") {
				const selfId = this.localuser?.user?.id;
				const prev = this.reactions;
				const raw = messagejson.reactions;
				this.reactions = Array.isArray(raw)
					? raw
							.filter((r): r is NonNullable<typeof r> =>
								Boolean(r && typeof r === "object" && r.emoji),
							)
							.map((r) => {
								// Spacebar can mislabel a custom emoji's id as name (matching updateReactions);
								// normalize before sameReactionEmoji so prior `me` still matches.
								const emoji =
									!r.emoji.id &&
									typeof r.emoji.name === "string" &&
									/^\d{17,21}$/.test(r.emoji.name)
										? {...r.emoji, id: r.emoji.name}
										: r.emoji;
								let me: boolean;
								if (typeof r.me === "boolean") {
									me = r.me;
								} else if (Array.isArray(r.user_ids) && selfId) {
									me = r.user_ids.includes(selfId);
								} else {
									me = Boolean(prev.find((p) => sameReactionEmoji(p.emoji, emoji))?.me);
								}
								return {count: Number.isFinite(r.count) ? r.count : 0, emoji, me};
							})
					: [];
				continue;
			} else if (thing === "thread" && messagejson.thread) {
				let thread = this.localuser.channelids.get(messagejson.thread.id);
				if (!thread) {
					thread = new Channel(messagejson.thread, this.guild);
					thread.resolveparent();
					this.localuser.channelids.set(thread.id, thread);
				}
				this.thread = thread;
				continue;
			} else if (thing === "message_snapshots") {
				const snapshots = messagejson.message_snapshots;
				if (snapshots && snapshots.length > 0 && snapshots[0]?.message) {
					const snap = snapshots[0].message;
					const attachments: File[] = [];
					if (snap.attachments) {
						for (const file of snap.attachments) {
							attachments.push(new File(file, this));
						}
					}
					// The viewer steps through a message's images; without this it would
					// read the empty outer attachments and open at index -1.
					for (const file of attachments) {
						file.files = attachments;
					}
					const embeds: Embed[] = [];
					if (Array.isArray(snap.embeds)) {
						for (const emb of snap.embeds) {
							if (!emb || typeof emb !== "object") continue;
							try {
								embeds.push(new Embed(emb, this));
							} catch (err) {
								console.error("[Message] failed to construct snapshot embed", err);
							}
						}
					}
					const content = new MarkDown(snap.content || "", this.channel);
					this.forwardSnapshot = {
						content,
						attachments,
						embeds,
						components:
							Array.isArray(snap.components) && snap.components.length
								? new Components(snap.components, this, {forwarded: true})
								: undefined,
						timestamp: snap.timestamp,
						edited_timestamp: snap.edited_timestamp,
					};
				} else {
					this.forwardSnapshot = undefined;
				}
				continue;
			} else if (thing === "mention_roles") continue;
			else if (thing === "nonce") {
				this.nonce = messagejson.nonce == null ? "" : String(messagejson.nonce);
				continue;
			}
			if (!assignableKey(this, thing)) continue;
			(this as any)[thing] = (messagejson as any)[thing];
		}
		this.stickers ||= [];
		if (messagejson.webhook) {
			messagejson.author.webhook = messagejson.webhook;
		}
		if (messagejson.author?.id) {
			this.author = new User(messagejson.author, this.localuser, false);
		}
		if (messagejson.member) {
			const memberJson = messagejson.member.id
				? messagejson.member
				: messagejson.author?.id
					? {...messagejson.member, id: messagejson.author.id}
					: messagejson.member;
			Member.new(memberJson as memberjson, this.guild).then(
				(_) => {
					this.member = _ as Member;
				},
				(err) => {
					console.error("[Message] failed to hydrate member", err);
				},
			);
		}
		if (messagejson.mentions)
			this.mentions = new Set((messagejson.mentions as {id: string}[]).map(({id}) => id));

		this.mention_roles = new Set(
			(messagejson.mention_roles || [])
				.map((role: string | {id: string}) => {
					return this.guild.roleids.get(role instanceof Object ? role.id : role);
				})
				.filter((_): _ is Role => _ !== undefined),
		);

		if (!this.member && this.guild.id !== "@me") {
			this.author.resolvemember(this.guild).then((_) => {
				this.member = _;
			});
		}
		if (this.div) {
			this.generateMessage();
			return;
		}
		if (+this.id > +(this.channel.lastmessageid || "0")) {
			func();
		}
	}
	canDelete() {
		// AutoMod alert notices (type 24) may only be deleted by members with MANAGE_MESSAGES,
		// even when the current user is listed as the message author.
		if (this.type === AUTOMOD_ALERT_MESSAGE_TYPE) {
			return this.channel.hasPermission("MANAGE_MESSAGES");
		}
		// The reference read holds for own messages because User.checkuser interns users:
		// every construction of this author (localuser.user included) returns the same
		// instance, so canEdit's id comparison implies this one for the emptied-edit path.
		return this.channel.hasPermission("MANAGE_MESSAGES") || this.author === this.localuser.user;
	}
	get channel() {
		return this.owner;
	}
	get guild() {
		return this.owner.guild;
	}
	get localuser() {
		return this.owner.localuser;
	}
	get info() {
		return this.owner.info;
	}
	interactionDiv?: HTMLDivElement;
	/** Set on a local-only message left when a slash command fails (e.g. "The application did not respond"). */
	commandFailure?: string;
	/** Set from the wire by giveData when a reply's interaction metadata rides the message. */
	interaction_metadata?: messagejson["interaction_metadata"];
	/** The command name this message's interaction ran, for the "used /command" line: the
	 * invoker's own label first (the client knows the full "/name sub" path it submitted),
	 * then whatever name the message itself carries. */
	get usedLabel(): string | undefined {
		return (
			this.localuser.interactionIdLabels.get(this.interaction?.id || "") ||
			this.interaction?.name ||
			this.interaction_metadata?.name
		);
	}
	interactionEvents(event: interactionEvents) {
		if (!this.interactionDiv) return;
		this.interactionDiv.classList.remove("failed");
		switch (event.t) {
			case "INTERACTION_CREATE":
				this.interactionDiv.textContent = I18n.interactions.started();
				break;
			case "INTERACTION_SUCCESS":
				this.interactionDiv.textContent = I18n.interactions.worked();
				setTimeout(() => {
					if (this.interactionDiv?.textContent === I18n.interactions.worked()) {
						this.interactionDiv.textContent = "";
					}
				}, 1000);
				break;
			case "INTERACTION_FAILURE":
				this.interactionDiv.textContent = I18n.interactions.failed();
				this.interactionDiv.classList.add("failed");
				setTimeout(() => {
					if (this.interactionDiv?.textContent === I18n.interactions.failed()) {
						this.interactionDiv.textContent = "";
					}
				}, 5000);
				break;
		}
	}
	messageevents(obj: HTMLDivElement) {
		// Swipe left to reply: the message follows the finger, buzzes once past the threshold (as in
		// Discord's app; the only swipe that does), and glides back. Right swipes, and every swipe
		// while the drawer is open, belong to the drawer (utils/drawerSwipe.ts).
		const REPLY_DISTANCE = 40;
		let reply = false;
		let buzzed = false;
		let scrolling = false;
		let gesture: "none" | "horizontal" | "vertical" = "none";
		const reset = () => {
			reply = false;
			buzzed = false;
			scrolling = false;
			gesture = "none";
		};

		Message.contextmenu.bindContextmenu(
			obj,
			this,
			undefined,
			(x: number, y: number, event: TouchEvent) => {
				if (scrolling || drawerOwnsTouch()) {
					return;
				}

				const absX = Math.abs(x);
				const absY = Math.abs(y);
				if (gesture === "none" && (absX > 10 || absY > 10)) {
					gesture = absX > absY ? "horizontal" : "vertical";
				}

				if (gesture === "vertical") {
					scrolling = true;
					return;
				}

				if (reply) {
					event.preventDefault();
				}

				obj.style.transition = "none";
				if (x < -20) {
					reply = true;
					obj.style.translate = x + 20 + "px 0px";
				} else {
					obj.style.translate = "0px";
				}

				if (x < -REPLY_DISTANCE && !buzzed) {
					buzzed = true;
					// 30 ms: phone motors often cannot spin up in less, so a shorter buzz goes unfelt.
					if ("vibrate" in navigator) navigator.vibrate(30);
				}
			},
			(x: number) => {
				obj.style.transition = "translate 150ms ease-out";
				obj.style.translate = "0px";
				// Then hand transitions back to the stylesheet (its hover background fade).
				setTimeout(() => {
					if (obj.style.translate === "0px") obj.style.removeProperty("transition");
				}, 200);

				if (scrolling || drawerOwnsTouch()) {
					reset();
					return;
				}

				if (x < -REPLY_DISTANCE && this.canReply()) {
					this.channel.setReplying(this);
				}
				reset();
			},
		);
		this.div = obj;
		obj.classList.add("messagediv");
	}
	deleteDiv() {
		if (!this.div) return;
		try {
			teardownGifVideos(this.div);
			this.div.remove();
			this.div = undefined;
		} catch (e) {
			console.error(e);
		}
	}

	mentionsuser(userd: User | Member) {
		if (!userd) return false;
		if (this.mention_everyone) return true;
		if (this.mentions.has(userd.id)) return true;
		if (userd instanceof Member) {
			return !this.mention_roles.isDisjointFrom(new Set(userd.roles)); //if the message mentions a role the user has
		}
		return false;
	}
	/** The pictures a notification may show, forwarded ones included: none that a spoiler covers. */
	getimages(): File[] {
		const {attachments, components} = this.forwardSnapshot ?? this;
		return [
			...attachments.filter((file) => file.content_type.startsWith("image/") && !file.spoiler),
			...(components?.previewImages ?? []),
		];
	}
	getUnixTime(): number {
		return new Date(this.timestamp).getTime();
	}
	/** Counts this message's edits, so a newer one cancels an older one's 429 retry and its
	 * reopened editor. */
	private editSeq?: number;
	/** Edits on their way to the server. */
	private sendingEdits?: {seq: number; content: string}[];
	/** The newest edit the server took, until a MESSAGE_UPDATE replaces `content`. A late echo
	 * of an older edit also clears it: echoes aren't matched to edits. */
	private savedEdit?: {seq: number; content: string};
	/** The newest edit the server took, kept past echoes: an older edit's late answer isn't newer. */
	private savedSeq?: number;
	/** What the server holds or is about to: the newest edit sent or saved, else `content`. */
	private editBase() {
		let newest = this.savedEdit;
		for (const sending of this.sendingEdits ?? []) {
			if (!newest || sending.seq > newest.seq) newest = sending;
		}
		return newest?.content ?? this.content.rawString;
	}
	async edit(content: string) {
		this.localuser?.clearFailedEdit?.(this.channel.id, this.id);
		// Bumped before the no-op return: a newer edit, even one that changes nothing, is the
		// newest intent and cancels an older edit's pending retry.
		const seq = (this.editSeq = (this.editSeq ?? 0) + 1);
		// The text as typed, not as rendered: taking out only the formatting is a change. Putting
		// back the original after an edit that hasn't been echoed yet is still sent.
		if (content === this.editBase()) {
			return;
		}
		const sending = {seq, content};
		(this.sendingEdits ??= []).push(sending);
		try {
			const res = await fetchRetryOnce(
				this.info.api + "/channels/" + this.channel.id + "/messages/" + this.id,
				{
					method: "PATCH",
					headers: this.headers,
					body: JSON.stringify({content}),
				},
				{shouldRetry: () => seq === this.editSeq},
			);
			if (res.ok && seq > (this.savedSeq ?? 0)) {
				this.savedEdit = sending;
				this.savedSeq = seq;
			}
			return res;
		} finally {
			this.sendingEdits = this.sendingEdits?.filter((edit) => edit !== sending);
		}
	}
	/** Text the editor opens with instead of the message's own: an edit that didn't save. */
	editDraft?: string;
	/** Discord parity: an edit emptied out — the message held nothing but text, and none is
	 * left — offers to delete the message instead of saving nothing. Attachments, stickers
	 * and a poll are content of their own: the text is only part of the message, so those
	 * edits still save, and the server answers what it answers. */
	emptiedEditOffersDelete(text: string) {
		return (
			text.trim() === "" &&
			this.attachments.length === 0 &&
			this.stickers.length === 0 &&
			!this.poll
		);
	}
	/** Saves the editor's text (Enter in the editor). When it doesn't save, it says why, and the
	 * editor reopens with what was typed, unless an editor (this one again, or another message's)
	 * is open by then: what's typed there is newer. After a reconnect whose history doesn't hold the
	 * message yet, the text is kept until a page brings it and no editor is open. */
	async saveEdit(text: string) {
		// Over the instance's limit: refused here, as the newest edit, an older one's retry dropped.
		// An unchanged text isn't an edit, whatever its length.
		const tooLong =
			text === this.editBase() ? null : tooLongReason(text, this.localuser.messageLimit);
		if (tooLong) this.editSeq = (this.editSeq ?? 0) + 1;
		const startGen = this.localuser?.rebuildGen;
		const saving = tooLong ? Promise.resolve(null) : this.edit(text);
		const seq = this.editSeq;
		const res = await saving.catch(() => null);
		// Nothing to send, saved, or a newer edit has taken over.
		if (res === undefined || res?.ok || seq !== this.editSeq) return;
		if (this.localuser?.swapped) return;
		const liveChannel = this.localuser?.channelids?.get(this.channel.id);
		if (liveChannel && liveChannel !== this.channel) {
			const liveMessage = liveChannel.messages.get(this.id);
			if (liveMessage) {
				if (!liveChannel.editing && !liveMessage.editSeq) {
					liveMessage.editDraft = text;
					liveMessage.setEdit();
				}
			} else {
				// Kept even while another editor is open: it opens once that one has closed and a page
				// brings the message.
				this.localuser.keepFailedEdit?.(this.channel.id, this.id, text);
			}
		} else if (startGen !== this.localuser?.rebuildGen) {
			this.localuser?.keepFailedEdit?.(this.channel.id, this.id, text);
		} else if (!this.channel.editing) {
			this.editDraft = text;
			this.setEdit();
		}
		if (tooLong) new Dialog(tooLong).show();
		else await showRefusal(res ?? undefined);
	}
	/** The open editor, moved into each new render of this message: what's typed, the caret and the
	 * undo history stay. */
	private editor?: MessageEditor;
	/** The editor for a render of this message: the open one, or a new one. `giveFocusBack` is set
	 * when the open one had the focus before the render took it out of the page. */
	private editorForRender(giveFocusBack: (() => void) | undefined): MessageEditor {
		const open = this.editor;
		if (open) {
			const untouched = open.md.rawString === open.base;
			const changed = open.base !== this.content.rawString;
			open.base = this.content.rawString;
			// Nothing typed, and the message now says something else (edited on another device): Enter
			// on the old text would undo that, so the editor starts over from the new text.
			if (!untouched || !changed) {
				open.composing = false;
				// After the caller has put the render in the page.
				if (giveFocusBack) queueMicrotask(giveFocusBack);
				return open;
			}
			// A refused edit's text that opened this editor is no longer what's in it.
			this.editDraft = undefined;
		}
		const editor = (this.editor = this.newEditor());
		if (!open || giveFocusBack || open.focusWaiting) this.focusEditor(editor);
		return editor;
	}
	/** Focuses the editor, caret at the end, once its render is in the page. */
	private focusEditor(editor: MessageEditor) {
		editor.focusWaiting = true;
		setTimeout(() => {
			editor.focusWaiting = false;
			if (this.editor !== editor) return;
			editor.area.focus();
			const fun = saveCaretPosition(editor.area, Infinity);
			if (fun) fun();
		});
	}
	private newEditor(): MessageEditor {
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
		const md = new MarkDown(this.editDraft ?? this.content.rawString, this.owner, {
			keep: true,
			everyoneChips: () => true,
		});
		area.append(md.makeHTML());
		area.addEventListener("keyup", (event) => {
			if (this.localuser.keyup(event)) return;
			if (event.key === "Enter" && !event.shiftKey) {
				if (this.emptiedEditOffersDelete(md.rawString)) {
					this.confirmDelete();
				} else {
					void this.saveEdit(md.rawString);
				}
				this.channel.editing = null;
				this.generateMessage();
			}
		});
		area.addEventListener("keydown", (event) => {
			this.localuser.keydown(event);
			if (event.key === "Enter" && !event.shiftKey) event.preventDefault();
			if (event.key === "Escape") {
				this.channel.editing = null;
				this.generateMessage();
			}
		});
		md.giveBox(area, (str, pre) => {
			this.localuser.search(search, md, str, pre);
		});
		sb.append(search);
		box.append(sb, area);
		box.oncontextmenu = (e) => {
			e.stopImmediatePropagation();
		};
		const editor: MessageEditor = {
			box,
			area,
			md,
			base: this.content.rawString,
			focusWaiting: false,
			composing: false,
			renderWaiting: false,
		};
		area.addEventListener("compositionstart", () => {
			editor.composing = true;
		});
		const composed = () => {
			editor.composing = false;
			if (!editor.renderWaiting) return;
			editor.renderWaiting = false;
			setTimeout(() => {
				if (this.editor === editor) this.generateMessage();
			});
		};
		area.addEventListener("compositionend", composed);
		// In case the text being composed was replaced (an autocomplete pick) and no compositionend
		// came: nothing composes in a box without the focus.
		area.addEventListener("blur", composed);
		return editor;
	}
	async delete() {
		const res = await apiFetch(`${this.info.api}/channels/${this.channel.id}/messages/${this.id}`, {
			headers: this.headers,
			method: "DELETE",
		}).catch(() => undefined);
		if (!res?.ok) await showRefusal(res);
	}
	deleteEvent() {
		if (!this.channel.messages.has(this.id)) return;
		if (!this.id.includes("fake") && this.channel.messageCount !== undefined)
			this.channel.messageCount--;
		this.channel.infinite.deleteId(this.id);
		if (this.div) {
			teardownGifVideos(this.div);
			this.div.remove();
			this.div.innerHTML = "";
			this.div = undefined;
		}
		const prev = this.channel.idToPrev.get(this.id);
		const next = this.channel.idToNext.get(this.id);

		this.channel.messages.delete(this.id);
		// Refresh rendered reply chips in this channel whose target was just deleted so they
		// show the deleted placeholder immediately instead of stale target text.
		for (const msg of this.channel.messages.values()) {
			if (msg.message_reference?.message_id !== this.id || !msg.div) continue;
			const replyline = msg.div.querySelector<HTMLElement>(".replyflex");
			if (replyline) markReplyDeleted(replyline);
		}
		if (this.channel.idToPrev.has(this.id) && this.channel.idToNext.has(this.id)) {
			if (next) this.channel.idToPrev.set(next, prev);
			if (prev) this.channel.idToNext.set(prev, next);
		} else if (prev) {
			this.channel.idToNext.delete(prev);
		} else if (next) {
			this.channel.idToPrev.delete(next);
		}
		if (prev) {
			const prevMessage = this.channel.messages.get(prev);
			if (prevMessage) {
				prevMessage.generateMessage();
			}
		}
		if (next) {
			const nextMessage = this.channel.messages.get(next);
			if (nextMessage) {
				nextMessage.generateMessage();
			}
		}
		if (this.channel.lastmessage === this || this.channel.lastmessageid === this.id) {
			if (prev) {
				this.channel.lastmessage = this.channel.messages.get(prev);
				this.channel.lastmessageid = prev;
			} else {
				this.channel.lastmessage = undefined;
				this.channel.lastmessageid = undefined;
			}
		}
		if (this.channel.lastreadmessageid === this.id) {
			if (prev) {
				this.channel.lastreadmessageid = prev;
			} else {
				this.channel.lastreadmessageid = undefined;
			}
		}
	}
	pollUpdate(update: pollUpdateJson) {
		if (!this.poll) return;
		if (!this.poll.results) this.poll.results = {is_finalized: false, answer_counts: []};
		let ans = this.poll.results.answer_counts.find((_) => _.id === update.d.answer_id);
		if (!ans) {
			ans = {id: update.d.answer_id, count: 0, me_voted: false};
			this.poll.results.answer_counts.push(ans);
		}
		if (update.t === "MESSAGE_POLL_VOTE_ADD") {
			ans.count++;
			if (update.d.user_id === this.localuser.user.id) ans.me_voted = true;
		} else {
			ans.count--;
			if (update.d.user_id === this.localuser.user.id) ans.me_voted = false;
		}
	}
	reactdiv?: WeakRef<HTMLDivElement>;
	/** Whether `other` belongs to the same collapsible blocked-author run as `this`.
	 * AutoMod alert notices (type 24) carry the offending member as `author` but are system
	 * notices, so they always break a blocked-author chain. */
	private sameBlockedRun(other: Message | undefined): other is Message {
		return (
			other !== undefined &&
			other.type !== AUTOMOD_ALERT_MESSAGE_TYPE &&
			other.author === this.author
		);
	}
	blockedPropigate() {
		const previd = this.channel.idToPrev.get(this.id);
		if (!previd) {
			this.generateMessage();
			return;
		}
		const premessage = this.channel.messages.get(previd);
		if (this.sameBlockedRun(premessage)) {
			premessage.blockedPropigate();
		} else {
			this.generateMessage();
		}
	}
	interaction: messagejson["interaction"];
	get ephemeral() {
		return !!(this.flags & (1 << 6));
	}
	/** A deferred interaction awaiting its real content (Discord's LOADING flag). */
	get loading() {
		return !!(this.flags & (1 << 7));
	}
	generateMessage(
		premessage?: Message | undefined,
		ignoredblock = false,
		dupe: false | HTMLDivElement = false,
	) {
		const div = dupe || this.div;
		if (!div) return;
		if (div === this.div) {
			this.div.classList.add("messagediv");
		}
		if (this.type === 21) {
			this.channel.parent
				?.getmessage(this.message_reference?.message_id as string)
				.then((_) => {
					const gen = _?.generateMessage(undefined, undefined, div);
					if (!gen) {
						//idk
					}
				})
				.catch((err) => {
					console.error("[Message] failed to load thread starter message", err);
				});
			return div;
		}

		const editing = this.channel.editing === this;
		// The draft and the editor last while the message is being edited, not past it.
		if (!editing) {
			this.editDraft = undefined;
			this.editor = undefined;
		}
		// A copy (the pins, a search result) shows the message's text: the one editor stays here.
		const editmode = editing && div === this.div;
		// Moving the editor would break off text an input method is composing (Android keyboards
		// compose every word), so the render waits until that ends.
		if (editmode && this.editor?.composing && div.contains(this.editor.box)) {
			this.editor.renderWaiting = true;
			return div;
		}
		const giveFocusBack = editmode && this.editor ? holdFocus(this.editor.area) : undefined;
		// The thinking class belongs to the defer only: a re-render after the real content
		// arrives must drop it, or the whole reply stays italic forever.
		div.classList.remove("thinking");
		if (this.loading) {
			// A deferred interaction: a minimal "…is thinking" bubble until the bot's
			// MESSAGE_UPDATE replaces it with the real content (deferred messages carry no
			// replies, embeds or components of their own).
			div.classList.add("messagediv", "thinking");
			const label = document.createElement("span");
			label.textContent = I18n.message.thinking(isolate(this.author.username));
			// Replace, not append: neighbours regenerate while this is still loading.
			teardownGifVideos(div);
			div.replaceChildren(label);
			return div;
		}
		if (!premessage && !dupe) {
			premessage = this.channel.messages.get(this.channel.idToPrev.get(this.id) as string);
		}
		if (
			this.mentionsuser(this.guild.member ?? this.localuser.user) ||
			this.ephemeral ||
			this.interaction?.user.id === this.localuser.user.id
		) {
			div.classList.add("mentioned");
		}
		div.style.setProperty(
			"--time-text",
			JSON.stringify(
				new Date(this.getUnixTime()).toLocaleTimeString(I18n.locale, {
					hour: "2-digit",
					minute: "2-digit",
				}),
			),
		);

		if (this === this.channel.replyingto) {
			div.classList.add("replying");
		}
		teardownGifVideos(div);
		div.innerHTML = "";
		const build = document.createElement("div");

		build.classList.add("flexltr", "message");

		if (this.interaction) {
			const replyline = document.createElement("div");

			const minipfp = document.createElement("img");
			minipfp.classList.add("replypfp");
			replyline.appendChild(minipfp);

			const username = document.createElement("span");
			username.classList.add("username");
			replyline.appendChild(username);

			const reply = document.createElement("div");
			reply.classList.add("replytext", "ellipsis");
			// Discord names the command that was run — "used /walk browse" — and only falls
			// back to a bare "Started interaction" when nothing names it.
			const used = this.usedLabel;
			if (used) {
				const word = document.createElement("span");
				word.textContent = I18n.interactions.used() + " ";
				reply.append(word, interactionCommandChip(used));
			} else {
				reply.textContent = I18n.interactions.replyline();
			}
			replyline.appendChild(reply);

			const user = new User(this.interaction.user, this.localuser);

			minipfp.src = user.getpfpsrc();
			Member.resolveMember(user, this.guild).then((member) => {
				if (member) {
					minipfp.src = member.getpfpsrc();
					username.textContent = member.name;
					member.subName(username);
				} else {
					user.subName(username);
				}
			});
			user.bind(minipfp, this.guild);
			username.textContent = user.name;
			user.bind(username, this.guild);

			replyline.classList.add("flexltr", "replyflex");

			div.appendChild(replyline);
		}

		div.classList.remove("zeroheight");
		const appendImportantCustomBadges = (anchor: HTMLElement) => {
			const badgeStrip = document.createElement("span");
			badgeStrip.classList.add("messageCustomBadges");
			anchor.after(badgeStrip);
			void this.author.getCustomBadges(true).then((badges) => {
				if (!badges.length) {
					badgeStrip.remove();
					return;
				}
				for (const badge of badges) {
					const chip = document.createElement("span");
					chip.classList.add("messageCustomBadge");
					new Hover(badge.name).addEvent(chip);
					chip.onclick = (event) => {
						event.preventDefault();
						event.stopImmediatePropagation();
						this.author.spawnCustomBadgeMenu(badge, event);
					};
					chip.append(this.author.renderCustomBadgeImage(badge.image));
					badgeStrip.append(chip);
				}
			});
		};
		if (this.type !== AUTOMOD_ALERT_MESSAGE_TYPE && this.author.relationshipType === 2) {
			if (ignoredblock) {
				if (!this.sameBlockedRun(premessage)) {
					const span = document.createElement("span");
					span.textContent = I18n.hideBlockedMessages();
					div.append(span);
					span.classList.add("blocked");
					span.onclick = (_) => {
						let next: Message | undefined = this;
						while (this.sameBlockedRun(next)) {
							next.generateMessage();
							next = this.channel.messages.get(this.channel.idToNext.get(next.id) as string);
						}
					};
				}
			} else {
				div.classList.remove("topMessage");
				if (this.sameBlockedRun(premessage)) {
					div.classList.add("zeroheight");
					premessage.blockedPropigate();
					div.appendChild(build);
					return div;
				} else {
					build.classList.add("blocked", "topMessage");
					const span = document.createElement("span");
					let count = 1;
					let next = this.channel.messages.get(this.channel.idToNext.get(this.id) as string);
					while (this.sameBlockedRun(next)) {
						count++;
						next = this.channel.messages.get(this.channel.idToNext.get(next.id) as string);
					}
					span.textContent = I18n.showBlockedMessages(count + "");
					build.append(span);
					span.onclick = (_) => {
						const func = this.channel.infinite.snapBottom();
						let next: Message | undefined = this;
						while (this.sameBlockedRun(next)) {
							next.generateMessage(undefined, true);
							next = this.channel.messages.get(this.channel.idToNext.get(next.id) as string);
						}
						func();
					};
					div.appendChild(build);
					return div;
				}
			}
		}

		if (
			this.message_reference &&
			this.message_reference.type !== 1 &&
			this.type !== 6 &&
			this.type !== 18 &&
			this.type !== AUTOMOD_ALERT_MESSAGE_TYPE &&
			this.type !== 46
		) {
			const replyline = document.createElement("div");

			const minipfp = document.createElement("img");
			minipfp.classList.add("replypfp");
			replyline.appendChild(minipfp);

			const username = document.createElement("span");
			replyline.appendChild(username);

			const reply = document.createElement("div");
			username.classList.add("username");
			reply.classList.add("replytext", "ellipsis");
			replyline.appendChild(reply);

			replyline.classList.add("flexltr", "replyflex");
			const targetId = this.message_reference.message_id;
			// TODO: Fix this
			this.channel
				.getmessage(targetId as string)
				.then((message) => {
					if (replyline.dataset.replyDeleted === "1") return;
					if (!message) {
						markReplyDeleted(replyline);
						return;
					}
					const targetAlert = parseAutomodAlert(message.type, message.embeds);
					if (targetAlert) {
						const alertChannel = resolveAlertChannel(
							this.localuser?.channelids,
							targetAlert,
							message.guild?.id,
						);
						minipfp.remove();
						const shield = document.createElement("span");
						shield.classList.add("svgicon", "svg-shield", "automodReplyIcon");
						shield.setAttribute("aria-hidden", "true");
						username.before(shield);
						username.textContent = I18n.automod.title();
						const initialName = message.member?.name ?? message.author.name;
						reply.textContent = automodAlertSummary(
							targetAlert,
							initialName,
							alertChannel?.name,
							Boolean(targetAlert.channelId),
						);
						Member.resolveMember(message.author, message.guild)
							.then((member) => {
								if (!member || replyline.dataset.replyDeleted === "1") return;
								reply.textContent = automodAlertSummary(
									targetAlert,
									member.name,
									alertChannel?.name,
									Boolean(targetAlert.channelId),
								);
							})
							.catch(() => {});
						return;
					}
					if (message.author.relationshipType === 2) {
						username.textContent = I18n.friends.bu();
						return;
					}
					if (hasAttached(message)) {
						const b = document.createElement("b");
						b.innerText = I18n.message.attached();
						b.style.paddingRight = "4px";
						reply.append(b);
					}
					const author = message.author;
					const blocks = previewBlocks(message).map((block) => block.makeHTML({stdsize: true}));
					reply.append(previewLine(blocks));
					minipfp.src = author.getpfpsrc();

					author.bind(minipfp, this.guild);
					username.textContent = author.name;
					author.bind(username, this.guild);
					Member.resolveMember(author, this.guild).then((member) => {
						if (replyline.dataset.replyDeleted === "1") return;
						if (member) {
							username.textContent = member.name;
							minipfp.src = member.getpfpsrc();
							member.subName(username);
						} else {
							author.subName(username);
						}
					});
				})
				.catch((err) => {
					if (replyline.dataset.replyDeleted === "1") return;
					console.error("[Message] failed to load reply target", err);
					markReplyDeleted(replyline);
				});
			reply.onclick = (_) => {
				if (!this.message_reference || replyline.dataset.replyDeleted === "1") return;
				// TODO: FIX this
				this.channel.focus(this.message_reference.message_id as string);
			};
			div.appendChild(replyline);
		}
		div.appendChild(build);
		const text = document.createElement("div");
		text.classList.add("commentrow", "flexttb");

		const messageTypes = new Set([0, 19, 20]);
		const automodAlert = parseAutomodAlert(this.type, this.embeds);
		if (automodAlert) {
			const iconCol = document.createElement("div");
			iconCol.classList.add("pfprow", "automodNoticeIconCol");
			const shieldIcon = document.createElement("span");
			shieldIcon.classList.add("svgicon", "svg-shield", "automodNoticeIcon");
			shieldIcon.setAttribute("aria-hidden", "true");
			iconCol.appendChild(shieldIcon);
			build.appendChild(iconCol);

			const targetChannel = resolveAlertChannel(
				this.localuser?.channelids,
				automodAlert,
				this.guild?.id,
			);
			const initialAuthorName = this.member?.name ?? this.author.name;
			const notice = document.createElement("div");
			notice.classList.add("automodNotice");
			notice.dataset.outcome = automodAlert.decisionOutcome;
			notice.setAttribute("role", "region");
			notice.setAttribute(
				"aria-label",
				automodAlertSummary(
					automodAlert,
					initialAuthorName,
					targetChannel?.name,
					Boolean(automodAlert.channelId),
				),
			);

			const header = document.createElement("div");
			header.classList.add("automodNoticeHeader");
			const tag = document.createElement("span");
			tag.classList.add("automodNoticeTag");
			tag.textContent = I18n.automod.title();
			const outcomeBadge = document.createElement("span");
			outcomeBadge.classList.add(
				"automodNoticeOutcome",
				automodAlert.decisionOutcome === "blocked"
					? "automodNoticeOutcomeBlocked"
					: automodAlert.decisionOutcome === "flagged"
						? "automodNoticeOutcomeFlagged"
						: "automodNoticeOutcomeOther",
			);
			outcomeBadge.textContent = automodOutcomeLabel(automodAlert.decisionOutcome);
			const time = document.createElement("span");
			time.classList.add("timestamp");
			time.textContent = formatTime(new Date(this.timestamp));
			header.append(tag, outcomeBadge, time);
			notice.appendChild(header);

			const headline = document.createElement("p");
			headline.classList.add("automodNoticeHeadline");
			const AUTHOR_TOKEN = "\uE000";
			const CHANNEL_TOKEN = "\uE001";
			const hasChannelPart = Boolean(automodAlert.channelId);
			const template = automodAlertHeadline(
				automodAlert.decisionOutcome,
				AUTHOR_TOKEN,
				hasChannelPart ? CHANNEL_TOKEN : undefined,
			);
			const authorBtn = document.createElement("button");
			authorBtn.type = "button";
			authorBtn.classList.add("automodNoticeLink", "automodNoticeAuthor");
			authorBtn.textContent = isolate(initialAuthorName);
			this.author.bind(authorBtn, this.guild, false);
			Member.resolveMember(this.author, this.guild)
				.then((member) => {
					if (!member) return;
					authorBtn.textContent = isolate(member.name);
					notice.setAttribute(
						"aria-label",
						automodAlertSummary(
							automodAlert,
							member.name,
							targetChannel?.name,
							Boolean(automodAlert.channelId),
						),
					);
				})
				.catch(() => {});

			let channelNode: HTMLElement | undefined;
			if (hasChannelPart) {
				if (targetChannel) {
					const chBtn = document.createElement("button");
					chBtn.type = "button";
					chBtn.classList.add("automodNoticeLink", "automodNoticeChannel");
					chBtn.textContent = isolate(`#${targetChannel.name}`);
					chBtn.onclick = () => {
						void this.localuser.showChannel(targetChannel.id);
					};
					channelNode = chBtn;
				} else {
					const chSpan = document.createElement("span");
					chSpan.classList.add("automodNoticeChannelDeleted");
					chSpan.textContent = I18n.automod.alertUnknownChannel();
					channelNode = chSpan;
				}
			}

			for (const part of template.split(/(\uE000|\uE001)/)) {
				if (part === AUTHOR_TOKEN) headline.appendChild(authorBtn);
				else if (part === CHANNEL_TOKEN && channelNode) headline.appendChild(channelNode);
				else if (part) headline.appendChild(document.createTextNode(part));
			}
			notice.appendChild(headline);

			if (automodAlert.description) {
				const bodyWrap = document.createElement("div");
				bodyWrap.classList.add("automodNoticeBody");
				const bodyLabel = document.createElement("span");
				bodyLabel.classList.add("automodNoticeBodyLabel");
				bodyLabel.textContent =
					automodAlert.decisionOutcome === "blocked"
						? I18n.automod.alertMessageBlockedLabel()
						: I18n.automod.alertMessageFlaggedLabel();
				const bodyText = document.createElement("p");
				bodyText.classList.add("automodNoticeContent");
				bodyText.textContent = automodAlert.description;
				bodyWrap.append(bodyLabel, bodyText);
				notice.appendChild(bodyWrap);
			}

			const meta = document.createElement("dl");
			meta.classList.add("automodNoticeMeta");
			const addMeta = (label: string, value: string, extraClass?: string) => {
				const item = document.createElement("div");
				item.classList.add("automodNoticeMetaItem");
				if (extraClass) item.classList.add(extraClass);
				const dt = document.createElement("dt");
				dt.textContent = `${label}:`;
				const dd = document.createElement("dd");
				dd.textContent = value;
				item.append(dt, dd);
				meta.appendChild(item);
			};
			if (automodAlert.ruleName) {
				addMeta(I18n.automod.alertFieldRule(), isolate(automodAlert.ruleName));
			}
			if (automodAlert.keyword) {
				addMeta(I18n.automod.alertFieldKeyword(), isolate(automodAlert.keyword));
			}
			if (automodAlert.keywordMatchedContent) {
				addMeta(I18n.automod.alertFieldMatched(), isolate(automodAlert.keywordMatchedContent));
			}
			if (automodAlert.timeoutDurationSeconds !== null) {
				addMeta(
					I18n.automod.alertFieldTimeout(),
					formatAutomodTimeout(automodAlert.timeoutDurationSeconds),
					"automodNoticeMetaTimeout",
				);
			}
			if (automodAlert.decisionId) {
				addMeta(I18n.automod.alertFieldDecision(), automodAlert.decisionId);
			}
			if (meta.childElementCount > 0) {
				notice.appendChild(meta);
			}

			const actions = document.createElement("div");
			actions.classList.add("automodNoticeActions");
			if (automodAlert.flaggedMessageId && targetChannel) {
				const jumpBtn = document.createElement("button");
				jumpBtn.type = "button";
				jumpBtn.classList.add("automodNoticeBtn");
				jumpBtn.textContent = I18n.automod.alertJump();
				jumpBtn.onclick = () => {
					void this.localuser.showChannel(targetChannel.id, automodAlert.flaggedMessageId);
				};
				actions.appendChild(jumpBtn);
			}
			if (!dupe && !this.ephemeral && this.canDelete()) {
				const deleteBtn = document.createElement("button");
				deleteBtn.type = "button";
				deleteBtn.classList.add("automodNoticeBtn", "automodNoticeBtnDanger");
				deleteBtn.textContent = I18n.automod.alertDelete();
				deleteBtn.onclick = (e) => {
					if (e.shiftKey) {
						void this.delete();
						return;
					}
					this.confirmDelete();
				};
				actions.appendChild(deleteBtn);
			}
			if (actions.childElementCount > 0) {
				notice.appendChild(actions);
			}

			text.appendChild(notice);
			div.classList.add("topMessage", "automodNoticeMessage");
		} else if (messageTypes.has(this.type) || this.attachments.length !== 0) {
			const pfpRow = document.createElement("div");
			let current = true;
			if (premessage !== undefined) {
				const old = new Date(premessage.timestamp).getTime() / 1000;
				const newt = new Date(this.timestamp).getTime() / 1000;
				// A day divider always starts a new group, so the author is named under it.
				current =
					newt - old > 600 ||
					new Date(premessage.timestamp).toDateString() !== new Date(this.timestamp).toDateString();
			}
			const combine =
				premessage?.author != this.author ||
				current ||
				this.message_reference ||
				!messageTypes.has(premessage.type) ||
				this.interaction;
			if (combine) {
				const pfp = this.author.buildpfp(this.guild, div);
				this.author.bind(pfp, this.guild, false);
				pfpRow.appendChild(pfp);
			}
			pfpRow.classList.add("pfprow");
			build.appendChild(pfpRow);

			if (combine) {
				const username = document.createElement("span");
				username.classList.add("username", "ellipsis");
				this.author.bind(username, this.guild);
				const membProm = Member.resolveMember(this.author, this.guild);
				membProm.then((member) => {
					if (member) {
						username.textContent = member.name;
						member.subName(username);
						const icon = member.getRoleIcon();
						if (icon) username.after(icon);
						const memberpronouns = member.pronouns || this.author.pronouns;
						if (memberpronouns) {
							const pronouns =
								memberpronouns.length > 11 ? memberpronouns.slice(0, 11) + "..." : memberpronouns;
							const pronounspan = document.createElement("span");
							pronounspan.classList.add("pronouns");
							pronounspan.textContent = `(${pronouns})`;
							(icon || username).after(pronounspan);
						}
					} else {
						this.author.subName(username);
					}
				});
				div.classList.add("topMessage");
				username.textContent = this.author.name;
				const userwrap = document.createElement("div");
				userwrap.classList.add("userwrap");
				userwrap.appendChild(username);
				if (this.author.bot) {
					const appId = this.author.webhook?.application_id;
					if (
						!appId ||
						!((getBotConfigs(new URL(this.info.api).host)[appId] ?? 0) & BOT_HIDE_TAG)
					) {
						const username = document.createElement("span");
						username.classList.add("bot");
						username.textContent = this.author.webhook ? I18n.webhook() : I18n.bot();
						userwrap.appendChild(username);
					}
				}
				const time = document.createElement("span");
				time.textContent = "  " + formatTime(new Date(this.timestamp));
				time.classList.add("timestamp");
				userwrap.appendChild(time);
				const hover = new Hover(new Date(this.timestamp).toString());
				hover.addEvent(time);
				if (this.edited_timestamp) {
					const edit = document.createElement("span");
					edit.classList.add("timestamp");
					edit.textContent = I18n.message.edited();
					const hover = new Hover(new Date(this.edited_timestamp).toString());
					hover.addEvent(edit);
					userwrap.append(edit);
				}
				membProm.then((memb) => {
					if (memb) {
						if (memb.commuicationDisabledLeft()) {
							const icon = document.createElement("span");
							icon.classList.add("svg-timeout");
							username.after(icon);
							const date = memb.communication_disabled_until as Date;
							const until = date.toLocaleString(I18n.locale);
							new Hover(I18n.channel.timedOutUntil(until)).addEvent(icon);
						}
					}
				});
				text.appendChild(userwrap);
				appendImportantCustomBadges(username);
			} else {
				div.classList.remove("topMessage");
			}
			const messagedwrap = document.createElement("div");
			let hiddenText: {text: string; restore: () => void} | undefined;
			let visibleText = "";
			if (editmode) {
				messagedwrap.append(this.editorForRender(giveFocusBack).box);
			} else if (this.commandFailure) {
				const failed = document.createElement("div");
				failed.classList.add("commandFailure");
				failed.textContent = this.commandFailure;
				messagedwrap.append(failed);
			} else {
				this.content.onUpdate = () => {};
				const messaged = this.content.makeHTML();
				const messagedText = messaged.textContent ?? "";
				messagedwrap.classList.add("flexttb");
				let shown = false;
				const showMessaged = () => {
					if (shown) return;
					shown = true;
					if (this.content.rawString || this.message_reference?.type !== 1) {
						messagedwrap.prepend(messaged);
					}
					if (!combine && this.edited_timestamp) {
						const edit = document.createElement("span");
						edit.classList.add("timestamp");
						edit.textContent = I18n.message.edited();
						const hover = new Hover(new Date(this.edited_timestamp).toString());
						hover.addEvent(edit);
						messaged.append(edit);
					}
				};
				if (!embedReplacesText(this.embeds, messagedText)) {
					showMessaged();
					visibleText = messagedText;
				} else {
					hiddenText = {text: messagedText, restore: showMessaged};
				}
			}
			text.appendChild(messagedwrap);

			if (this.attachments.length) {
				const attach = document.createElement("div");
				attach.classList.add("flexltr", "attachments");
				for (const thing of this.attachments) {
					attach.appendChild(thing.getHTML());
				}
				messagedwrap.appendChild(attach);
			}
			if (this.embeds.length) {
				appendEmbeds(messagedwrap, this.embeds, hiddenText, visibleText);
			}

			if (this.message_reference?.type === 1) {
				const forwardBlock = document.createElement("div");
				forwardBlock.classList.add("forwardBlock");

				const forwardHeader = document.createElement("div");
				forwardHeader.classList.add("forwardHeader", "flexltr");

				const forwardIcon = document.createElement("span");
				forwardIcon.classList.add("svgicon", "svg-forward", "forwardIcon");

				const forwardLabel = document.createElement("span");
				forwardLabel.classList.add("forwardLabel");
				forwardLabel.textContent = I18n.message.forwarded();

				forwardHeader.append(forwardIcon, forwardLabel);

				const channel = this.message_reference.channel_id
					? this.localuser.channelids.get(this.message_reference.channel_id)
					: undefined;
				if (channel?.name) {
					// DM channels live under the "@me" pseudo-guild and take no # prefix.
					const label = channel.guild?.id === "@me" ? channel.name : `#${channel.name}`;
					const channelSpan = document.createElement("span");
					channelSpan.classList.add("forwardChannel");
					channelSpan.textContent = ` • ${label}`;
					forwardHeader.appendChild(channelSpan);
				}

				forwardBlock.appendChild(forwardHeader);

				if (this.forwardSnapshot) {
					const forwardBody = document.createElement("div");
					forwardBody.classList.add("forwardBody", "flexttb");

					const snap = this.forwardSnapshot;
					const snapEmbeds = snap.embeds ?? [];
					let hiddenSnapText: {text: string; restore: () => void} | undefined;
					let visibleSnapText = "";
					if (snap.content) {
						snap.content.onUpdate = () => {};
						const snapMessaged = snap.content.makeHTML();
						const snapText = snapMessaged.textContent ?? "";
						let snapShown = false;
						const showSnapMessaged = () => {
							if (snapShown) return;
							snapShown = true;
							if (snap.edited_timestamp) {
								const edit = document.createElement("span");
								edit.classList.add("timestamp");
								edit.textContent = I18n.message.edited();
								const hover = new Hover(new Date(snap.edited_timestamp).toString());
								hover.addEvent(edit);
								snapMessaged.append(edit);
							}
							if (snap.content?.rawString || snap.edited_timestamp) {
								forwardBody.prepend(snapMessaged);
							}
						};
						if (!embedReplacesText(snapEmbeds, snapText)) {
							showSnapMessaged();
							visibleSnapText = snapText;
						} else {
							hiddenSnapText = {text: snapText, restore: showSnapMessaged};
						}
					}

					if (snap.attachments?.length) {
						const attach = document.createElement("div");
						attach.classList.add("flexltr", "attachments");
						for (const thing of snap.attachments) {
							attach.appendChild(thing.getHTML());
						}
						forwardBody.appendChild(attach);
					}

					if (snapEmbeds.length) {
						appendEmbeds(forwardBody, snapEmbeds, hiddenSnapText, visibleSnapText);
					}

					if (snap.components) {
						const comps = snap.components.getHTML();
						comps.classList.add("messageComps");
						forwardBody.append(comps);
					}

					forwardBlock.appendChild(forwardBody);
				}

				messagedwrap.appendChild(forwardBlock);
			}
			//
		} else if (this.type === 7) {
			const messages = I18n.welcomeMessages("|||").split("\n");
			const pick = SnowFlake.isId(this.id) ? BigInt(this.id) % BigInt(messages.length) : 0;
			const message = messages[Number(pick)];
			const [first, second] = message.split("|||");
			const welcome = document.createElement("div");
			text.appendChild(welcome);

			const firstspan = document.createElement("span");
			firstspan.textContent = first;
			welcome.appendChild(firstspan);

			// TODO: settings how?
			if (false) {
				const img = document.createElement("img");
				img.classList.add("avatar");
				img.style.height = "1em";
				img.style.width = "1em";
				img.style.objectFit = "cover";
				img.src = this.author.getpfpsrc(this.guild) + "?size=1";
				img.loading = "lazy";
				img.decoding = "async";
				img.addEventListener(
					"load",
					() => {
						img.src = this.author.getpfpsrc(this.guild) + "?size=" + firstspan.clientHeight;
					},
					{once: true},
				);
				img.onclick = () => {
					const full = new ImagesDisplay([
						new File(
							{
								content_type: "image/webp",
								filename: "0",
								id: "0",
								size: 0,
								url: this.author.getpfpsrc(this.guild),
							},
							this,
						),
					]);
					full.show();
				};

				welcome.appendChild(img);
			}

			const username = document.createElement("span");
			username.textContent = this.author.name;
			//this.author.profileclick(username);
			this.author.bind(username, this.guild);
			welcome.appendChild(username);
			username.classList.add("username");
			appendImportantCustomBadges(username);

			const secondspan = document.createElement("span");
			secondspan.textContent = second;
			welcome.appendChild(secondspan);

			const time = document.createElement("span");
			time.textContent = "  " + formatTime(new Date(this.timestamp));
			time.classList.add("timestamp");
			welcome.append(time);
			div.classList.add("topMessage");
		} else if (this.type === 6) {
			const pinText = document.createElement("div");
			text.appendChild(pinText);

			const m = I18n.message.pin("||").split("||");
			if (m.length === 2) pinText.append(m.shift() as string);

			const username = document.createElement("span");
			username.textContent = this.author.name;
			//this.author.profileclick(username);
			this.author.bind(username, this.guild);
			pinText.appendChild(username);
			username.classList.add("username");
			appendImportantCustomBadges(username);

			const afterText = document.createElement("span");
			afterText.textContent = m[0];
			afterText.onclick = (_) => {
				if (!this.message_reference) return;
				this.channel.infinite.focus(this.message_reference.message_id as string);
			};
			afterText.classList.add("pinText");
			pinText.append(afterText);

			const time = document.createElement("span");
			time.textContent = "  " + formatTime(new Date(this.timestamp));
			time.classList.add("timestamp");
			pinText.append(time);
			div.classList.add("topMessage");
		} else if (this.type === 18) {
			const text = document.createElement("div");
			build.appendChild(text);

			const m = I18n.message.thread("|||", "???").split("|||");
			if (m.length === 2) text.append(m.shift() as string);

			const username = document.createElement("span");
			username.textContent = this.author.name;
			//this.author.profileclick(username);
			this.author.bind(username, this.guild);
			text.appendChild(username);
			username.classList.add("username");
			appendImportantCustomBadges(username);
			const midText = m[0].split("???");

			const afterText = document.createElement("span");
			afterText.textContent = midText[0];
			text.append(afterText);

			const threadName = document.createElement("span");
			threadName.textContent = this.content.rawString;
			threadName.classList.add("pinText", "isolatedName");
			text.append(threadName);
			threadName.onclick = () => {
				this.guild.goToThread(this.message_reference?.channel_id as string);
			};

			const time = document.createElement("span");
			time.textContent = "  " + formatTime(new Date(this.timestamp));
			time.classList.add("timestamp");
			text.append(time);
			div.classList.add("topMessage");
		} else if (this.type === 46) {
			build.classList.remove("flexltr");
			build.classList.add("flexttb");
			const t = I18n.message.pollRes("$$$$", "||||");
			const content = document.createElement("div");
			content.classList.add("flexltr", "pollRes");
			const username = document.createElement("span");
			this.author.bind(username, this.guild);
			username.classList.add("username");
			const [before, after] = t.split("$$$$");
			username.textContent = this.author.name;
			const [b1, a1] = before.split("||||") as [string, undefined | string];
			const [b2, a2] = after.split("||||") as [string, undefined | string];
			const b1s = document.createElement("span");
			b1s.textContent = b1;
			content.append(b1s);
			const poll = document.createElement("span");
			poll.classList.add("pollText", "username");
			poll.onclick = () => {
				this.channel.focus(this.message_reference?.message_id!, true);
			};
			this.channel
				.getmessage(this.message_reference?.message_id!)
				.then((_) => {
					if (!_) return;
					poll.textContent = _.poll?.question?.text ?? "";
				})
				.catch((err) => {
					console.error("[Message] failed to load poll message", err);
				});

			if (a1) {
				content.append(poll);
				const a1s = document.createElement("span");
				a1s.textContent = a1;
				content.append(a1s);
			}
			content.append(username);
			const b2s = document.createElement("span");
			b2s.textContent = b2;
			content.append(b2s);
			if (a2) {
				content.append(poll);
				const a2s = document.createElement("span");
				a2s.textContent = a2;
				content.append(a2s);
			}
			build.append(content);

			const resBody = document.createElement("div");
			resBody.classList.add("embed", "flexltr", "pollresembed");
			const res = document.createElement("div");
			res.classList.add("flexttb");
			const rawFields = this.embeds[0]?.json.fields;
			const m = new Map(
				(Array.isArray(rawFields) ? rawFields : [])
					.filter((f) => f && typeof f === "object")
					.map((f) => [f.name, f.value] as const),
			);
			if (m.has("victor_answer_text")) {
				const ans = document.createElement("span");
				ans.textContent = m.get("victor_answer_text") + "";
				const winning = document.createElement("span");
				const per = Number(m.get("victor_answer_votes")) / Number(m.get("total_votes"));
				winning.textContent = I18n.poll.winningAnswer(Math.round(per * 100) + "");
				res.append(ans, winning);
			} else {
				res.textContent = I18n.poll.tie();
			}
			const view = document.createElement("button");
			view.textContent = I18n.poll.view();
			view.onclick = () => {
				this.channel.focus(this.message_reference?.message_id!, true);
			};
			resBody.append(res, view);

			build.append(resBody);

			this.bindButtonEvent();
			return div;
		}
		build.appendChild(text);
		const stickerArea = document.createElement("div");
		stickerArea.classList.add("flexltr", "stickerMArea");
		for (const sticker of this.stickers) {
			stickerArea.append(sticker.getHTML());
		}
		div.append(stickerArea);

		if (this.poll) {
			const pollbody = document.createElement("div");
			pollbody.classList.add("flexttb", "pollBody");
			let voted = false;
			let firstRender = true;
			/** Each answer's me_voted as the server last took it: a refused vote goes back to it. */
			let held = new Map<number, boolean>();
			let heldSeq = 0;
			let voteSeq = 0;
			const genPoll = () => {
				if (!this.poll) return;
				pollbody.textContent = "";
				const d = new Date(this.poll.expiry);
				const expired = +d < Date.now() || this.poll.results?.is_finalized || false;
				const nupdate = async () => {
					const seq = ++voteSeq;
					const sent = new Map([...r.values()].map((answer) => [answer.id, answer.me_voted]));
					voted = [...r.values()].some((answer) => answer.me_voted);
					const res = await apiFetch(
						`${this.info.api}/channels/${this.channel.id}/polls/${this.id}/answers/@me`,
						{
							method: "PUT",
							headers: this.headers,
							body: JSON.stringify({
								answer_ids: [...r.values()]
									.filter((_) => _.me_voted)
									.map(({id}) => id)
									.filter((_) => _)
									.map((id) => String(id)),
							}),
						},
					).catch(() => undefined);
					if (res?.ok) {
						if (seq > heldSeq) [held, heldSeq] = [sent, seq];
						return;
					}
					// A newer vote has gone out since: its answer decides.
					if (seq !== voteSeq) return;
					for (const answer of r.values()) answer.me_voted = held.get(answer.id) ?? false;
					voted = [...r.values()].some((answer) => answer.me_voted);
					genPoll();
					await showRefusal(res, {verificationLevel: this.guild?.properties?.verification_level});
				};
				if (!this.poll.results) this.poll.results = {is_finalized: false, answer_counts: []};
				const r = new Map((this.poll.results?.answer_counts ?? []).map((_) => [_.id, _] as const));
				const question = document.createElement("h3");
				question.textContent = this.poll.question.text ?? "";
				pollbody.append(question);
				let ccount = [...r.values()].reduce((e, l) => e + +l.me_voted, 0);
				// A vote already cast shows the results, single-choice included (as on reload).
				// Only the first render's me_voted is the server's: later ones can carry a
				// single-choice pick that hasn't been submitted yet.
				if (this.poll.allow_multiselect) voted = !!ccount;
				else if (firstRender && ccount) voted = true;
				if (firstRender) {
					held = new Map([...r.values()].map((answer) => [answer.id, answer.me_voted]));
				}
				firstRender = false;
				for (const a of this.poll.answers) {
					const aarea = document.createElement("div");
					aarea.classList.add("flexltr", "answerArea");
					const span = document.createElement("span");
					span.textContent = a.poll_media.text ?? "";
					const check = document.createElement("input");
					check.type = "checkbox";
					check.disabled = expired;
					check.setAttribute("aria-label", a.poll_media.text ?? "");
					check.checked = !!r.get(a.answer_id ?? -1)?.me_voted;

					aarea.append(span, check);
					if (!expired)
						check.onclick = (e) => {
							e.stopImmediatePropagation();
							if (ccount && check.checked && !this.poll?.allow_multiselect) {
								check.checked = false;
								return;
							} else ccount += check.checked ? 1 : -1;
							if (this.poll?.allow_multiselect && ccount) voted = true;
							let g = r.get(a.answer_id ?? -1);
							if (!g) {
								g = {count: 0, id: a.answer_id ?? -1, me_voted: false};
								this.poll?.results?.answer_counts.push(g);
								r.set(a.answer_id ?? -1, g);
							}
							g.me_voted = check.checked;
							if (this.poll?.allow_multiselect) nupdate();
						};
					if (voted || expired) {
						const total = [...r.values()].reduce((e, l) => e + l.count, 0);
						const count = document.createElement("span");
						count.classList.add("countpollspan");
						let c = r.get(a.answer_id ?? -1)?.count ?? 0;
						if (isNaN(c)) c = 0;
						let per = Math.round((c / total) * 100);
						if (isNaN(per)) per = 0;
						count.textContent = I18n.poll.count("" + c, per + "");
						check.before(count);
						aarea.style.setProperty("--share", per + "%");
					}
					aarea.onclick = () => check.click();
					pollbody.append(aarea);
				}

				if (!this.poll.allow_multiselect) {
					const submit = document.createElement("button");
					submit.textContent = I18n.submit();
					pollbody.append(submit);
					if (expired) {
						submit.disabled = true;
					} else {
						submit.onclick = () => {
							nupdate();
						};
					}
				}

				if (expired) {
				} else {
					const expiresAt = document.createElement("span");
					const updatePollTime = async () => {
						if (document.contains(expiresAt))
							expiresAt.textContent = I18n.poll.expires(MarkDown.relTime(d, updatePollTime));
					};
					expiresAt.textContent = I18n.poll.expires(MarkDown.relTime(d));
					queueMicrotask(() => MarkDown.relTime(d, updatePollTime));
					pollbody.append(expiresAt);
				}
			};
			genPoll();
			this.localuser.subToPollUpdate(this.id, () => {
				if (document.contains(div)) {
					genPoll();
				} else {
					this.localuser.subToPollUpdate(this.id, null);
				}
			});

			div.append(pollbody);
		}

		if (!dupe) {
			if (this.components && this.components.components.length) {
				try {
					const cdiv = this.components.getHTML();
					cdiv.classList.add("messageComps");
					text.append(cdiv);

					const ndiv = document.createElement("div");
					ndiv.classList.add("compAppStatus");
					this.interactionDiv = ndiv;
					text.append(ndiv);
				} catch (err) {
					console.error("[Message] failed to render components", err);
				}
			}
			const reactions = document.createElement("div");
			reactions.classList.add("flexltr", "reactiondiv");
			this.reactdiv = new WeakRef(reactions);
			this.updateReactions();
			div.append(reactions);
		}
		if (this.ephemeral) {
			const ephemeral = document.createElement("div");
			ephemeral.classList.add("flexltr", "ephemeralDiv");
			const span = document.createElement("span");
			span.textContent = I18n.interactions.onlyYou();

			const a = document.createElement("a");
			a.onclick = () => {
				this.deleteEvent();
			};
			a.textContent = I18n.interactions.ephemeralDismiss();
			ephemeral.append(span, a);
			div.append(ephemeral);
		}
		const unreadLine = premessage && premessage.id === this.channel.lastreadmessageid;
		if (premessage && !dupe) {
			const thisTime = new Date(this.getUnixTime());
			// The divider is a calendar-day boundary, not a weekday one: messages a week
			// apart in the same month share getDay() and would otherwise draw nothing.
			const dayChanged =
				new Date(premessage.getUnixTime()).toDateString() !== thisTime.toDateString();
			const markers: HTMLDivElement[] = [];
			if (dayChanged) {
				const dateline = document.createElement("div");
				dateline.classList.add("flexltr", "dateline");
				dateline.append(document.createElement("hr"));
				const span = document.createElement("span");
				span.innerText = Intl.DateTimeFormat(I18n.locale, {
					year: "numeric",
					month: "long",
					day: "numeric",
				}).format(thisTime);
				dateline.append(span);
				dateline.append(document.createElement("hr"));
				markers.push(dateline);
			}
			if (unreadLine) {
				// Discord's unread marker is its own red "NEW" line; it never carries the
				// date — the day divider above, when the day changed, already does.
				const dateline = document.createElement("div");
				dateline.classList.add("flexltr", "dateline", "unreadDateline");
				dateline.append(document.createElement("hr"));
				const span = document.createElement("span");
				span.innerText = I18n.message.newMarker();
				dateline.append(span);
				dateline.append(document.createElement("hr"));
				markers.push(dateline);
			}
			if (markers.length) {
				const messageDiv = document.createElement("div");
				messageDiv.append(...Array.from(div.children));
				messageDiv.classList = div.classList + "";
				div.classList = "";
				div.append(...markers, messageDiv);
			}
		}
		this.bindButtonEvent();

		if (!dupe && this.thread) {
			const thread = this.thread;
			const threadBox = document.createElement("div");
			threadBox.classList.add("flexttb", "threadBox");
			const topRow = document.createElement("div");
			topRow.classList.add("flexltr");
			const title = document.createElement("span");
			title.textContent = thread.name;
			topRow.onclick = () => {
				this.localuser.showChannel(thread.id);
			};
			const messages = document.createElement("span");
			messages.classList.add("clickable");
			messages.textContent = I18n.message.messages(thread.messageCount + "");
			topRow.append(title, messages);
			threadBox.append(topRow);
			div.append(threadBox);
		}

		return div;
	}
	bindButtonEvent() {
		if (!this.div) return;
		const div = this.div.classList.contains("messagediv")
			? this.div
			: (this.div.getElementsByClassName("messagediv")[0] as HTMLDivElement);
		if (!div) return;
		let buttons: HTMLDivElement | undefined;
		div.onmouseenter = (_) => {
			if (mobile) return;
			if (buttons) {
				buttons.remove();
				buttons = undefined;
			}
			if (div) {
				buttons = document.createElement("div");
				buttons.classList.add("messageButtons", "flexltr");
				let addedRec = false;
				if (this.canAddReaction()) {
					const favs: Array<string | Emoji> = [];
					for (const [emoji] of this.localuser.favorites.emojiReactFreq().slice(0, 24)) {
						if (
							this.reactions.find(
								(_) => _.emoji.id === emoji || _.emoji.emoji === emoji || _.emoji.name === emoji,
							)?.me
						) {
							continue;
						}
						if (/^\d+$/.test(emoji)) {
							const resolved = Emoji.getEmojiFromIDOrString(emoji, this.localuser);
							// Match emoji.ts: skip custom emoji from deleted or left guilds (nameless Emoji).
							if (resolved.name === "") continue;
							favs.push(resolved);
						} else {
							favs.push(emoji);
						}
						if (favs.length === 3) break;
					}
					for (const reactionTarget of favs) {
						addedRec = true;
						const container = document.createElement("button");
						container.append(
							typeof reactionTarget === "string"
								? reactionTarget
								: reactionTarget.getHTML(false, false),
						);
						container.onclick = () => {
							this.reactionToggle(reactionTarget);
						};
						buttons.append(container);
					}
				}
				if (addedRec) {
					Array.from(buttons.children).at(-1)?.classList.add("vr-message");
				}
				if (this.canReply()) {
					const container = document.createElement("button");
					const reply = document.createElement("span");
					reply.classList.add("svg-reply", "svgicon");
					container.append(reply);
					buttons.append(container);
					container.onclick = (_) => {
						this.channel.setReplying(this);
					};
				}
				if (this.canAddReaction()) {
					const container = document.createElement("button");
					const reply = document.createElement("span");
					reply.classList.add("svg-emoji", "svgicon");
					container.append(reply);
					buttons.append(container);
					container.onclick = (e) => {
						e.stopImmediatePropagation();
						e.preventDefault();
						Emoji.emojiPicker(e.x, e.y, this.localuser).then((_) => {
							if (!_) return;
							this.reactionToggle(_);
						});
					};
				}
				if (this.canEdit()) {
					const container = document.createElement("button");
					const edit = document.createElement("span");
					edit.classList.add("svg-edit", "svgicon");
					container.append(edit);
					buttons.append(container);
					container.onclick = (_) => {
						this.setEdit();
					};
				}
				if (!this.ephemeral && this.canDelete()) {
					const container = document.createElement("button");
					const reply = document.createElement("span");
					reply.classList.add("svg-delete", "svgicon");
					container.append(reply);
					buttons.append(container);
					container.onclick = (_) => {
						if (_.shiftKey) {
							this.delete();
							return;
						}
						this.confirmDelete();
					};
				}
				if (buttons.childNodes.length !== 0) {
					div.append(buttons);
				}
			}
		};
		div.onmouseleave = (_) => {
			if (buttons) {
				buttons.remove();
				buttons = undefined;
			}
		};
	}
	confirmDelete() {
		const diaolog = new Dialog("");
		diaolog.options.addTitle(I18n.deleteConfirm());
		const options = diaolog.options.addOptions("", {ltr: true});
		options.addButtonInput("", I18n.yes(), () => {
			this.delete();
			diaolog.hide();
		});
		options.addButtonInput("", I18n.no(), () => {
			diaolog.hide();
		});
		diaolog.show();
	}
	confirmDeletePoll() {
		const diaolog = new Dialog("");
		diaolog.options.addTitle(I18n.deleteConfirmPoll());
		const options = diaolog.options.addOptions("", {ltr: true});
		let ending = false;
		options.addButtonInput("", I18n.yes(), async () => {
			if (ending) return;
			ending = true;
			const res = await apiFetch(
				`${this.info.api}/channels/${this.channel.id}/polls/${this.id}/expire`,
				{
					headers: this.headers,
					method: "POST",
				},
			).catch(() => undefined);
			ending = false;
			if (!res?.ok)
				return showRefusal(res, {verificationLevel: this.guild?.properties?.verification_level});
			diaolog.hide();
		});
		options.addButtonInput("", I18n.no(), () => {
			diaolog.hide();
		});
		diaolog.show();
	}
	updateReactions() {
		const reactdiv = this.reactdiv?.deref();
		if (!reactdiv) return;
		const func = this.channel.infinite.snapBottom();
		reactdiv.innerHTML = "";
		for (const thing of this.reactions) {
			const reaction = document.createElement("div");
			reaction.classList.add("reaction");
			if (thing.me) {
				reaction.classList.add("meReacted");
			} else if (this.channel.threadData?.archived) {
				reaction.classList.add("reactionClosed");
			}
			let emoji: HTMLElement;
			// Only a name that IS a snowflake is the id the server mislabelled.
			if (thing.emoji.id || /^\d{17,21}$/.test(thing.emoji.name)) {
				if (/^\d{17,21}$/.test(thing.emoji.name)) {
					thing.emoji.id = thing.emoji.name; //Should stop being a thing once the server fixes this bug
				}
				const emo = new Emoji(
					thing.emoji as {name: string; id: string; animated: boolean},
					this.guild,
				);
				emoji = emo.getHTML(false, false);
			} else {
				emoji = document.createElement("p");
				emoji.textContent = thing.emoji.name;
			}
			const h = new Hover(async () => {
				//TODO this can't be real, name conflicts must happen, but for now it's fine
				const json = await fetchReactionUsers(this, thing.emoji, 3, {retry: false});
				let build = "";
				let users = json.map((_) => new User(_, this.localuser));
				// Some Spacebar servers ignore `limit`; cap client-side as a guard.
				users = users.slice(0, 3);
				let first = true;
				for (const user of users) {
					if (!first) {
						build += ", ";
					}
					build += isolate(user.name);
					first = false;
				}
				if (thing.count > 3) {
					build = I18n.message.andMore(build);
				} else {
				}
				build += "\n" + I18n.message.reactedWith(isolate(thing.emoji.name));
				return build;
			});
			h.addEvent(reaction);
			const count = document.createElement("p");
			count.textContent = "" + thing.count;
			count.classList.add("reactionCount");
			reaction.append(count);
			reaction.append(emoji);
			reactdiv.append(reaction);

			reaction.onclick = (_) => {
				// Read at the tap: the thread may have been archived since this was drawn.
				if (!thing.me && this.channel.threadData?.archived) return;
				this.reactionToggle(new Emoji(thing.emoji, this.guild));
			};
		}
		func();
	}
	reactionAdd(data: {name: string; id?: string}, member: Member | {id: string}) {
		for (const thing of this.reactions) {
			if (sameReactionEmoji(thing.emoji, data)) {
				thing.count++;
				if (member.id === this.localuser.user.id) {
					thing.me = true;
				}
				this.updateReactions();
				return;
			}
		}
		this.reactions.push({
			count: 1,
			emoji: data,
			me: member.id === this.localuser.user.id,
		});
		this.updateReactions();
	}
	reactionRemove(data: {name: string; id?: string}, id: string) {
		for (const i in this.reactions) {
			const thing = this.reactions[i];
			if (sameReactionEmoji(thing.emoji, data)) {
				thing.count--;
				if (thing.count === 0) {
					this.reactions.splice(Number(i), 1);
				} else if (id === this.localuser.user.id) {
					thing.me = false;
				}
				this.updateReactions();
				return;
			}
		}
	}
	reactionRemoveAll() {
		this.reactions = [];
		this.updateReactions();
	}
	reactionRemoveEmoji(emoji: Emoji) {
		for (const i in this.reactions) {
			const reaction = this.reactions[i];
			if (sameReactionEmoji(reaction.emoji, emoji)) {
				this.reactions.splice(Number(i), 1);
				this.updateReactions();
				break;
			}
		}
	}
	/** Who wrote what, as the name of a row that shows this message. */
	spokenText() {
		const text = this.content.textContent?.trim();
		return text ? `${this.author.name}: ${text}` : this.author.name;
	}
	buildhtml(premessage?: Message | undefined, dupe = false): HTMLElement {
		const id = this.channel.nonceMap.get(this.nonce);
		if (id && !dupe) {
			this.channel.destroyFakeMessage(id);
		}
		if (dupe) {
			return this.generateMessage(premessage, false, document.createElement("div")) as HTMLElement;
		}
		if (this.div) {
			console.error(`HTML for ${this.id} already exists, aborting`);
			return this.div;
		}
		try {
			const div = document.createElement("div");
			this.div = div;
			this.messageevents(div);
			return this.generateMessage(premessage) as HTMLElement;
		} catch (e) {
			console.error(e);
		}
		return this.div as HTMLElement;
	}
}
let now: string;
let yesterdayStr: string;

function formatTime(date: Date) {
	updateTimes();
	const datestring = date.toLocaleDateString(I18n.locale);
	const clock = (date: Date) =>
		date.toLocaleTimeString(I18n.locale, {hour: "2-digit", minute: "2-digit"});

	if (datestring === now) {
		return I18n.todayAt(clock(date));
	} else if (datestring === yesterdayStr) {
		return I18n.yesterdayAt(clock(date));
	} else {
		return I18n.otherAt(date.toLocaleDateString(I18n.locale), clock(date));
	}
}
updateTimes();
/** Works "today" and "yesterday" out again whenever the date has changed (either way: a clock
 * or time zone can move back too). */
function updateTimes() {
	const today = new Date().toLocaleDateString(I18n.locale);
	if (today === now) return;
	now = today;
	// From a Date, not from `now`: a locale's date string doesn't parse back (18/10/2026).
	const yesterday = new Date();
	yesterday.setDate(yesterday.getDate() - 1);
	yesterdayStr = yesterday.toLocaleDateString(I18n.locale);
}

function isDmChannel(channel: Channel): boolean {
	return (
		channel.guild_id === "@me" ||
		channel.guild?.id === "@me" ||
		channel.type === 1 ||
		channel.type === 3
	);
}

/** Channel types that accept a posted message: text, announcement, DM, group DM, threads. */
const sendableChannelTypes = new Set([0, 1, 3, 5, 10, 11, 12]);

function canSendToChannel(channel: Channel): boolean {
	if (isDmChannel(channel)) return !channel.recipientDeleted;
	if (!sendableChannelTypes.has(channel.type)) return false;

	try {
		// An unloaded member can't be judged yet: keep the row, let the server refuse.
		if (!channel.guild?.member) return true;
		// The sidebar's own gate: a channel hidden from you is not a forward target.
		if (!channel.visible) return false;
		// Real Channels carry the house getter; test doubles carry hasPermission as a property.
		const canMessage = (channel as Channel | {canMessage?: boolean}).canMessage;
		if (typeof canMessage === "boolean") return canMessage;
		if (typeof channel.hasPermission === "function") {
			return channel.hasPermission(
				typeof channel.isThread === "function" && channel.isThread()
					? "SEND_MESSAGES_IN_THREADS"
					: "SEND_MESSAGES",
			);
		}
	} catch (e) {
		console.error("forward target permission check failed", e);
	}
	return true;
}

function getChannelDisplayName(channel: Channel): {primary: string; secondary?: string} {
	if (isDmChannel(channel)) {
		let primary = channel.name;
		if (channel.type === 1 && (channel as any).users?.[0]?.name) {
			primary = (channel as any).users[0].name;
		} else if ((channel as any).getname) {
			primary = (channel as any).getname();
		}
		return {primary: primary || channel.id};
	}
	const name = channel.name || channel.id;
	const primary = name.startsWith("#") ? name : `#${name}`;
	const secondary =
		channel.guild?.properties?.name && channel.guild.id !== "@me"
			? channel.guild.properties.name
			: undefined;
	return {primary, secondary};
}

async function sendForward(
	source: Message,
	target: Channel | {id: string},
	dio?: Dialog,
): Promise<Response | undefined> {
	const res = await fetchRetryOnce(`${source.info.api}/channels/${target.id}/messages`, {
		method: "POST",
		headers: source.headers,
		body: JSON.stringify({
			content: "",
			message_reference: {
				type: 1,
				message_id: source.id,
			},
		}),
	}).catch(() => undefined);

	if (res?.ok) {
		dio?.hide();
	} else {
		await showRefusal(res);
	}
	return res;
}

Message.setup();
export {Message, sendForward, canSendToChannel, getChannelDisplayName, isDmChannel, formatTime};
