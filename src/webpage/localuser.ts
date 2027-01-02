import {isolate} from "./utils/bidi.js";
import {createGatewayJsonFramer} from "./utils/gatewayJsonFramer.js";
import {Guild} from "./guild.js";
import {mountAuthorizedApps} from "./oauth2/authorizedApps.js";
import {foldIntentFlags, intentShown, INTENT_LIMITED_BITS, isFlagsValue} from "./intentFlags.js";
import type {IntentName} from "./intentFlags.js";
import {bumpCommandRecency} from "./commandRecency.js";
import {slashCommandQuery} from "./slashQuery.js";
import {
	appIconElm,
	invocationKey,
	invocationLabel,
	renderCommandPanel,
	similarLabel,
} from "./interactions/commandPicker.js";
import {Channel} from "./channel.js";
import {Direct, Group} from "./direct.js";
import {User} from "./user.js";
import {APP_NAME, createBrandLogoSvg} from "./brand.js";
import {
	accountEndedElsewhere,
	applyAccentColors,
	createImg,
	endAccountEndedElsewhereNow,
	getapiurls,
	getBulkUsers,
	getViewportHeight,
	keepAuthCookie,
	installPGet,
	hasServerurlsObject,
	onCookieSessionAdopted,
	onIdentityMoved,
	onServerUrlsChanged,
	onStorageAfterRekeyFollower,
	moveLiveSpecialusersInMemory,
	persistAccountSwitch,
	runningAccountId,
	SW,
	readStoredAccounts,
	rekeyUsersSnapshot,
	setTheme,
	Specialuser,
	parseStoredAccounts,
	pingResponse,
	rekeyStoredUsers,
	rotatedTokenOf,
	serialiseForStore,
	adoptRediscovered,
} from "./utils/utils.js";
import type {InstanceUrls} from "./utils/utils.js";
import {
	overlaySessionOnly,
	peekOverlay,
	replaceSessionAccounts,
	saveAccounts,
} from "./utils/storage/settingOverlay.js";
import {assignableKey} from "./utils/assignableKey.js";
import {isValidTemplateCode} from "./utils/templateCode.js";
import {CDN_LINK_MARGIN_MS, cssUrl} from "./utils/netUtils.js";
import {
	fetchKlipyCategories,
	fetchKlipySearch,
	fetchKlipyTrending,
	hasKlipyProvider,
	isKlipyProvider,
	isKlipyMediaUrl,
} from "./utils/klipy.js";
import {
	channeljson,
	creatPollJSON,
	embedjson,
	expSessionJson,
	guildFolder,
	memberjson,
	memberlistupdatejson,
	messageCreateJson,
	messagejson,
	ConnectionJson,
	presencejson,
	readStateEntry,
	readyjson,
	startTypingjson,
	threadMember,
	wsjson,
	pollUpdateJson,
	applicationJson,
	autocompleteChoiceJson,
} from "./jsontypes.js";
import type {Command, CommandInvocation} from "./interactions/commands.js";
import {Member} from "./member.js";
import {codesOf, REGEN_UNCHANGED, showBackupCodes} from "./backupCodes.js";
import {RecoveryBanner} from "./recoveryBanner.js";
import {VerifyEmailScreen} from "./verifyEmailScreen.js";
import {
	Dialog,
	fetchWithMfa,
	Form,
	FormError,
	type MfaRetry,
	Options,
	Settings,
} from "./settings.js";
import {getTextNodeAtPosition, MarkDown, saveCaretPosition} from "./markdown.js";
import {Bot} from "./bot.js";
import {Role} from "./role.js";
import {VoiceFactory, voiceStatusStr} from "./voice.js";
import {I18n, langmap} from "./i18n.js";
import {Emoji} from "./emoji.js";
import {BUILTIN_NOTIFICATION_SOUNDS, NotificationSoundManager} from "./utils/notificationSound.js";
import {hasAttached, hideSpoilers, Message, previewBlocks, previewLine} from "./message.js";
import {badgeArr} from "./Dbadges.js";
import {Rights} from "./rights.js";
import {Contextmenu} from "./contextmenu.js";
import {Sticker} from "./sticker.js";
import {Hover} from "./hover.js";
import {showChangelogPopup} from "./changelog.js";
import {AccountSwitcher} from "./utils/switcher.js";
import {Favorites} from "./favorites.js";
import {
	AnimateTristateValues,
	BETMIDRASH_THEME_FAMILY,
	CLASSIC_THEME_OPTIONS,
	DEFAULT_PRIMARY_COLOR,
	DEFAULT_SECONDARY_COLOR,
	getPreferences,
	ThemeOption,
	ThemeOptionValues,
	updatePreferences,
} from "./utils/storage/userPreferences";
import {getDeveloperSettings, setDeveloperSettings} from "./utils/storage/devSettings";
import {getLocalSettings, ServiceWorkerModeValues} from "./utils/storage/localSettings.js";
import {PromiseLock} from "./utils/promiseLock.js";
import {CDNParams} from "./utils/cdnParams.js";
import {belowTop} from "./utils/dragPosition.js";
import {showChat, showChatOnOpen} from "./utils/phoneLayout.js";
import {SEARCH_RESULT_CLASS, wireSearchResultActivation} from "./utils/searchView.js";
import {CLOSING} from "./utils/layers.js";
import {
	enterPanel,
	focusMessageBox,
	focusStillIn,
	leavePanel,
	namePanel,
	notePanelOpener,
} from "./utils/panelFocus.js";
import {actAsButton, actAsRow, fromKeyboard} from "./utils/viewKeys.js";
import {setServerHeader} from "./utils/serverHeader.js";
import {externalUrl, pageNav} from "./utils/netUtils.js";
import {readRekeys} from "./utils/rekeyLedger.js";
import {readRemovals} from "./utils/removalLedger.js";
import {creditLine} from "./utils/sourceOffer.js";
import {SnowFlake} from "./snowflake.js";
import {InteractionModal} from "./interactions/modal.js";
import {commandFailureText, showCommandStatus} from "./interactions/commandStatus.js";
import {previewURL} from "./utils/previewURL.js";
import {fetchRetryOnce} from "./utils/rateLimit.js";
import {acceptInvite} from "./utils/acceptInvite.js";
import {exportUserData} from "./utils/dataExport.js";
import {
	getSensitiveContent,
	SENSITIVE_CONTENT_ACTIONS,
	setSensitiveContent,
} from "./utils/sensitiveContent.js";
import {readDataURL, saveProfile} from "./utils/profileSave.js";
import {
	ANSWER_MAX_CHARS,
	MAX_ANSWERS,
	MIN_ANSWERS,
	QUESTION_MAX_CHARS,
	validatePoll,
} from "./utils/pollValidation.js";
import {
	fetchInstanceConfig,
	isInstanceFeatureEnabled,
	type InstanceConfig,
	type InstanceFeatureKey,
} from "./utils/instanceConfig.js";
import {refusalText, showRefusal} from "./utils/showRefusal.js";
import {heartbeatInterval} from "./utils/heartbeatInterval.js";
import {
	apiFetch,
	clearVerifyEmailRequiredHandler,
	noteActiveAccount,
	probeUnauthorized,
	routeToLoginOnce,
	setVerifyEmailRequiredHandler,
} from "./utils/apiFetch.js";
import {
	type AccountHeaders,
	applyAccountHeaders,
	buildAccountHeaders,
	deriveHeaders,
} from "./utils/accountHeaders.js";
type traceObj = {
	micros: number;
	calls?: (string | traceObj)[];
};
type trace = [string, traceObj];
type inboxTab = "unread" | "mentions";
type inboxEntry = {
	channel: Channel;
	messageId?: string;
	message?: Message;
	isDm: boolean;
};
/** Gateway close codes where reconnecting cannot recover (Discord / Spacebar protocol):
 * 4004 auth failed (handled via gatewayAuthFailed), 4010–4014 sharding/version/intent errors,
 * and 4040 (this client's own unload() close). Every other standard 1000–1015 or 4xxx code
 * (including Spacebar's 4006 SB_SESSION_REMOVE and our 4041 op-9 close) retries instead of
 * stranding the splash (TASK-67 G7). */
const wsCodesTerminal = new Set([4004, 4010, 4011, 4012, 4013, 4014, 4040]);
/** Retriable gateway close codes whose session can no longer be resumed: forget the session
 * before reconnecting so the retry sends IDENTIFY (op 2) instead of looping RESUME (op 6).
 * Spacebar sends 4006 (SB_SESSION_REMOVE); Discord also uses 4007 (invalid seq) and 4009
 * (session timed out). */
const wsCodesDropSession = new Set([4006, 4007, 4009]);
/** How long a new socket may go without HELLO (op 10) before it is closed and replaced. */
const HELLO_TIMEOUT_MS = 30_000;
/** How long an op-8 guild member lookup / search waits for its chunk(s) before settling
 * unanswered waiters as not found so a silent server refusal cannot wedge a guild's queue. */
export const MEMBER_LOOKUP_TIMEOUT_MS = 10_000;
// How long a join waits for its GUILD_CREATE before a late one no longer opens the guild: the
// window the removed discovery poll used.
const JOIN_ARRIVAL_WINDOW_MS = 15_000;
interface CustomHTMLDivElement extends HTMLDivElement {
	markdown: MarkDown;
}

MarkDown.emoji = Emoji;

/** A fresh TOTP shared secret for 2FA setup: 32 base32 characters (160 bits, RFC 4226's
 * recommended size) from the platform CSPRNG. */
export function newTotpSecret(): string {
	const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
	// 32 divides 256, so masking a byte to 5 bits is unbiased.
	return Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) => alphabet[b & 31]).join("");
}

/** How long a gateway connection's first heartbeat ACK must have held for the connection to
 * count as good (endConnectionMeasure): the reconnect backoff restarts and the 4004 automatic
 * retry re-arms. READY alone never counts, however long it held. (Exported for the tests.) */
export const GOOD_CONNECTION_MS = 20_000;

/** The discovery-fetch key a stored record's serverurls derive — `value`, else `wellknown`,
 * else `api` — the shared rule for the dev button's read pass and its assignment pass (both
 * call it under the hasServerurlsObject guard; a serverurls object with no URL field derives
 * no key, and a non-string one is no key). One copy so the two passes cannot drift. */
function storedRecordKey(record: {serverurls: Record<string, any>}): string | undefined {
	const key = record.serverurls.value ?? record.serverurls.wellknown ?? record.serverurls.api;
	return typeof key === "string" ? key : undefined;
}

/** The dev-settings "clear well-knowns" button's body, extracted as a seam (TASK-195 slice 4):
 * refreshes every stored account's URLs from discovery and lands the re-keyed store in one
 * write — read fresh AFTER the awaits (R3-2), so a foreign adoption that lands during the
 * window survives, and each move carries its ledger entry. A key the fresh read no longer
 * holds (its move already landed, or the record was removed) is skipped, warned once — its
 * fetched URLs are dropped, never re-applied onto a moved or removed record. The tab's live
 * instances follow their records' moves in memory — and every refreshed key's live instances
 * follow the refreshed URLs (a same-key refresh moves no key, but a stale URL in memory would
 * be written back over the refresh by the next in-window save), so no stale state outlives the
 * write. All of that is gated on the write having LANDED (followSessionPick's contract): a
 * refused write moves nothing in memory, and the stale key is what still finds the record
 * after the reload. The reload tail stays at the button — a `location.reload` here would kill
 * a test run. */
export async function refreshWellKnownsAndRekey(): Promise<void> {
	const first = readStoredAccounts();
	if (!first) return;
	// The fetched URLs are keyed by the ORIGINAL keys; the fresh re-read after the awaits
	// decides what they may be applied to.
	const freshByKey = new Map<string, Specialuser["serverurls"]>();
	await Promise.all(
		Object.keys(first.users).map(async (user) => {
			// The corrupt-store shapes the read-time fold skips (F1): a null or non-object
			// value, and a truthy object without a serverurls object (TASK-212's junk class),
			// hold no URLs to refresh — skip them instead of rejecting the whole pass for
			// every account.
			const firstRecord = first.users[user];
			if (!hasServerurlsObject(firstRecord)) return;
			// A serverurls object with no URL field derives no key: getapiurls would throw on
			// it inside the Promise.all and reject the whole pass for every account — skip
			// the record like the guards above.
			const key = storedRecordKey(firstRecord);
			if (key === undefined) return;
			const old = firstRecord.serverurls as InstanceUrls;
			const fresh = await getapiurls(key, {discoverAuthCookie: true});
			// An instance that didn't answer or moved API/gateway off-origin keeps its URLs.
			if (!fresh) return;
			const adopted = adoptRediscovered(old, fresh);
			if (adopted === old) return;
			freshByKey.set(user, keepAuthCookie(adopted, old));
		}),
	);
	const freshInfo = readStoredAccounts();
	if (!freshInfo) return;
	for (const [user, urls] of freshByKey) {
		const record = freshInfo.users[user];
		if (record === undefined) {
			// A concurrent writer already moved (or removed) this key: its move is in —
			// re-applying the fetches here would only resurrect the old key.
			console.warn("machloket: skipping a key a concurrent writer already moved", user);
			continue;
		}
		// The fold's F1 shapes: a null or primitive record throws on the assignment, and a
		// truthy object without a serverurls object holds nothing to keep the fetched
		// authCookie against — skip both like the fold does. (Handing bare junk the fetched
		// URLs would give it the only serverurls it will ever get, an identity the next
		// re-key would then record.)
		if (!hasServerurlsObject(record)) continue;
		// One shape deeper, mirroring the read-side key guard: a serverurls object with no
		// URL field is a record the constructor rejects — the fetched URLs must not land
		// on it and mint an identity the next re-key pass would record.
		const recordKey = storedRecordKey(record);
		if (recordKey === undefined) continue;
		record.serverurls = keepAuthCookie({...urls}, record.serverurls);
	}
	// The re-keyed store lands in one write, records under their recomputed uids, each move
	// recorded in the ledger (R3-2). followSessionPick's contract: memory and the pick follow
	// LANDED writes only — a refused write (a full store) moves nothing, and the stale key is
	// what still finds the record after the reload (the overlay holds the blob for reads).
	const moved = rekeyStoredUsers(freshInfo);
	if (saveAccounts(serialiseForStore(freshInfo))) {
		// The tab's live instances follow their records' re-keys at once, so no in-window
		// save resurrects an old key (the r6 low: stale Localuser.info until reload).
		for (const [oldUid, newUid] of moved) {
			const record = freshInfo.users[newUid] as {serverurls?: InstanceUrls} | undefined;
			if (record?.serverurls) moveLiveSpecialusersInMemory(oldUid, newUid, record.serverurls);
		}
		// A same-key refresh (api/cdn/gateway changed under an unchanged wellknown) moved
		// nothing, but the live instances still hold the old URLs: refresh them too, or the
		// next in-window save writes them back over the refresh (R4).
		for (const user of freshByKey.keys()) {
			if (moved.has(user)) continue;
			const record = freshInfo.users[user] as {serverurls?: InstanceUrls} | undefined;
			if (record?.serverurls) moveLiveSpecialusersInMemory(user, user, record.serverurls);
		}
	}
}

/** Full handler for the dev-settings "clear well-knowns" button (TASK-192 r5): refreshes and
 * re-keys stored accounts (updating live instances and `Localuser.info`/`serverurls`), clears
 * cached instance discovery and CDN cache, then calls `reload`. Accepts `reload` so tests can
 * verify the full button glue without killing the test runner. */
export async function clearWellKnownsAndReload(reload: () => void): Promise<void> {
	await refreshWellKnownsAndRekey();

	localStorage.removeItem("instanceinfo");
	await SW.postMessage({
		code: "clearCdnCache",
	});

	reload();
}

export interface OutboxEntry {
	channelId: string;
	nonce: string;
	content: string;
	/** What the bubble renders (e.g. poll question when content is empty). */
	displayContent: string;
	attachments: Blob[];
	replyjson?: {guild_id?: string; channel_id: string; message_id: string};
	sticker_ids: string[];
	embeds: embedjson[];
	poll?: creatPollJSON;
	timestamp: string;
	status: "sending" | "failed";
}

class Localuser {
	badges = new Map<
		string,
		{id: string; description: string; icon: string; link?: string; translate?: boolean}
	>(
		badgeArr as [
			string,
			{id: string; description: string; icon: string; link?: string; translate?: boolean},
		][],
	);
	lastSequence: number | null = null;
	get token() {
		return this.headers.Authorization;
	}
	userinfo!: Specialuser;
	serverurls!: Specialuser["serverurls"];
	initialized!: boolean;
	info!: Specialuser["serverurls"];
	headers!: AccountHeaders;
	ready!: readyjson;
	guilds!: Guild[];
	guildids: Map<string, Guild> = new Map();
	user!: User;
	gifProviders: string[] = [];
	gifProvidersLoaded = false;
	// Defensive `?? 0` / `Boolean()` reads on this and the reconnect flags below are intentional:
	// unit test harnesses build lightweight instances with `Object.create(Localuser.prototype)`,
	// which skips class field initializers (#274 low).
	private gifProvidersReq = 0;
	private gifProvidersInFlight = false;
	private klipyKeyNotConfigured = false;
	private klipyKeyPromise: Promise<{key: string; gen: number} | null> | undefined;
	private klipyKeyGen = 0;
	/** Clears any cached KLIPY key / 404 state (on gateway READY/reconnect or KLIPY 401/403).
	 * When `expectedGen` is given, ignores a stale invalidation from an earlier key generation. */
	private invalidateKlipyKey(expectedGen?: number) {
		const currentGen = this.klipyKeyGen ?? 0;
		if (expectedGen !== undefined && expectedGen !== currentGen) return;
		this.klipyKeyGen = currentGen + 1;
		this.klipyKeyNotConfigured = false;
		this.klipyKeyPromise = undefined;
	}
	private getKlipyKey(allowRetry = true): Promise<{key: string; gen: number} | null> {
		if (this.klipyKeyNotConfigured) return Promise.resolve(null);
		if (this.klipyKeyPromise) return this.klipyKeyPromise;
		let keyUrl: string;
		try {
			keyUrl = new URL("/_spacebar/api/v1/integrations/gif/klipy", this.info.api).href;
		} catch {
			return Promise.resolve(null);
		}
		const gen = this.klipyKeyGen ?? 0;
		const isCurrent = () => (this.klipyKeyGen ?? 0) === gen;
		const pending = (async (): Promise<{key: string; gen: number} | null> => {
			try {
				const res = await apiFetch(keyUrl, {headers: this.headers});
				if (!isCurrent()) {
					return allowRetry && !this.swapped ? this.getKlipyKey(false) : null;
				}
				if (res.status === 404) {
					this.klipyKeyNotConfigured = true;
					this.klipyKeyPromise = undefined;
					return null;
				}
				if (!res.ok) {
					this.klipyKeyPromise = undefined;
					return null;
				}
				const data = (await res.json()) as {api_key?: unknown};
				if (!isCurrent()) {
					return allowRetry && !this.swapped ? this.getKlipyKey(false) : null;
				}
				const key =
					typeof data?.api_key === "string" && data.api_key.trim() ? data.api_key.trim() : null;
				if (!key) {
					this.klipyKeyPromise = undefined;
					return null;
				}
				return {key, gen};
			} catch {
				if (isCurrent()) this.klipyKeyPromise = undefined;
				return null;
			}
		})();
		this.klipyKeyPromise = pending;
		return pending;
	}
	idToPrev: Map<string, string | undefined> = new Map();
	idToNext: Map<string, string | undefined> = new Map();
	messages: Map<string, Message> = new Map();
	get status() {
		return this.user.status;
	}
	set status(status: string) {
		this.user.setstatus(status);
	}
	/** The status this connection's IDENTIFY announced. */
	private identifiedStatus?: string;
	/** Shows `status` as this account's, remembers it for the next connect, and announces it on
	 * this connection unless that's what the connection last announced. A socket that isn't open
	 * can't send it: the next IDENTIFY carries it, or RESUMED announces it. */
	announceStatus(status: string) {
		this.userinfo.status = status;
		this.user.setstatus(status);
		if (status === this.identifiedStatus || this.ws?.readyState !== WebSocket.OPEN) return;
		this.identifiedStatus = status;
		this.ws?.send(JSON.stringify({op: 3, d: {status, since: null, activities: [], afk: false}}));
	}
	/** The account's saved status, from READY's settings. A settings row without one keeps what
	 * this connection announced (the server would refuse a null status and close the socket). */
	applySavedStatus(status: unknown) {
		if (typeof status === "string") {
			this.announceStatus(status);
		} else if (this.identifiedStatus) {
			this.user.setstatus(this.identifiedStatus);
		}
	}
	channelfocus: Channel | undefined;
	lookingguild: Guild | undefined;
	guildhtml: Map<string, HTMLDivElement> = new Map();
	ws: WebSocket | undefined;
	connectionSucceed = 0;
	errorBackoff = 0;
	/** Whether the socket replaced by a fast-retry had already earned a good-connection verdict
	 * (carried into that single fast-retry attempt so a failed fast-retry after a healthy session
	 * still starts backoff at 0.2 s, while flapping sockets never add up to 20 s; TASK-185). */
	private fastRetryAfterGood = false;
	/** Monotonic counter for backoff-path reconnects so a late bad-domain lookup cannot adopt
	 * URLs under a newer reconnect attempt (TASK-67). */
	private reconnectGen = 0;
	/** Set by op 9 (INVALID_SESSION) so the socket's close takes the backoff + re-identify path
	 * even when the server closes with its own code (e.g. 4006 SB_SESSION_REMOVE) before our
	 * 4041 close completes (TASK-67 G7). */
	private invalidSessionClose = false;
	/** In-flight gottenReady() promise, awaited by fast-retry RESUMED before loaduser()/init()
	 * so init() cannot observe a partially built guildids map (TASK-246). */
	private readyInFlight?: Promise<void>;
	/** One-shot boot work (changelog popup, `?templateID=` handoff) wired by index.ts and
	 * consumed in init() so a first-connect drop before READY or mid-gottenReady does not lose
	 * it when the startup initwebsocket() promise never settles (TASK-67 G11a). */
	onFirstReady?: () => void;
	channelids: Map<string, Channel> = new Map();
	readonly userMap: Map<string, User> = new Map();
	voiceFactory?: VoiceFactory;
	instancePing = {
		name: "Unknown",
	};
	mfa_enabled!: boolean;
	private mfaAuth?: {token: string; exp: number};
	/** The instance's limit on a message's length; undefined until read, or where it can't be. */
	messageLimit?: number;
	/** The instance's limit on one attachment's size in bytes; undefined like `messageLimit`. */
	attachmentLimit?: number;
	/** Cached `/policies/instance/config` projection, refreshed on each READY. */
	instanceConfig?: InstanceConfig;
	/** In-flight `/policies/instance/config` fetch for the current READY, awaited by deep-link
	 * entry points (`/channels/@me/discover`, `?templateID=`) so disabled features don't flash. */
	instanceConfigPromise?: Promise<void>;
	private instanceConfigGen = 0;
	private exploreButton?: HTMLButtonElement;
	isFeatureEnabled(flag: InstanceFeatureKey): boolean {
		return isInstanceFeatureEnabled(this.instanceConfig, flag);
	}
	private refreshInstanceConfig(): Promise<void> {
		const gen = (this.instanceConfigGen = (this.instanceConfigGen ?? 0) + 1);
		const p = fetchInstanceConfig(this.info.api).then((cfg) => {
			if (this.swapped || this.instanceConfigGen !== gen) return;
			// Preserve last known feature flags on transient refresh failure so a reconnect blip
			// doesn't re-expose disabled features; the limits still drop to undefined on failure.
			if (cfg !== undefined) this.instanceConfig = cfg;
			this.messageLimit = cfg?.limits_message_maxCharacters;
			this.attachmentLimit = cfg?.limits_message_maxAttachmentSize;
			this.applyInstanceConfig();
		});
		this.instanceConfigPromise = p;
		return p;
	}
	private applyInstanceConfig(): void {
		const voiceEnabled = this.isFeatureEnabled("voice_enabled");
		this.updateMic();
		const voiceBox = document.getElementById("VoiceBox");
		if (voiceBox) voiceBox.hidden = !voiceEnabled;
		if (!voiceEnabled) {
			if (this.voiceFactory) {
				this.voiceFactory.teardown();
				this.voiceFactory = undefined;
			}
			for (const guild of this.guilds) {
				for (const ch of guild.channels ?? []) {
					if (ch.voice) ch.voice = undefined;
					const voiceUsers = ch.voiceUsers?.deref();
					if (voiceUsers) voiceUsers.innerHTML = "";
				}
			}
			const voiceArea = document.getElementById("voiceArea");
			if (voiceArea) voiceArea.innerHTML = "";
			if (this.channelfocus?.type === 2) {
				const chatArea = document.getElementById("chatArea");
				if (chatArea && chatArea.style.display === "none") {
					chatArea.style.removeProperty("display");
					void this.channelfocus.getHTML(false, true).catch(() => {});
				}
			}
		}
		const discoveryEnabled = this.isFeatureEnabled("guild_discovery_enabled");
		if (!discoveryEnabled) {
			this.exploreButton?.remove();
			this.exploreButton = undefined;
			if (window.location.pathname === "/channels/@me/discover") {
				void this.guildids
					.get("@me")
					?.loadChannel(undefined, true)
					.catch(() => {});
			}
		} else if (!this.exploreButton?.isConnected) {
			const serverlist = document.getElementById("servers");
			if (serverlist && serverlist.childElementCount > 0) {
				this.exploreButton = this.makeExploreButton();
				serverlist.appendChild(this.exploreButton);
			}
		}
	}
	private recoveryBannerState?: RecoveryBanner;
	private get recoveryBanner(): RecoveryBanner {
		return (this.recoveryBannerState ??= new RecoveryBanner(
			() => this.info.api,
			() => this.headers,
		));
	}
	private verifyEmailScreenState?: VerifyEmailScreen;
	private get verifyEmailScreen(): VerifyEmailScreen {
		return (this.verifyEmailScreenState ??= new VerifyEmailScreen({
			api: () => this.info.api,
			headers: () => this.headers,
			noJsonHeaders: () => buildAccountHeaders(this.userinfo, {json: false}),
			email: () => this.userinfo?.email,
			mfaRetry: () => this.mfaRetry(),
			adoptRotatedToken: (token) => this.adoptRotatedToken(token),
			logout: () => this.userinfo.logout(),
		}));
	}
	mfaRetry(): MfaRetry {
		return {
			factor: this.mfa_enabled ? "totp" : "webauthn",
			token: () => (this.mfaAuth && this.mfaAuth.exp > Date.now() ? this.mfaAuth.token : null),
			store: (token) => {
				this.mfaAuth = token ? {token, exp: Date.now() + 4 * 60_000} : undefined;
			},
		};
	}
	get perminfo() {
		return this.userinfo.localuserStore;
	}
	set perminfo(e) {
		this.userinfo.localuserStore = e;
	}
	static users = getBulkUsers();
	/** `from`: where the key was pressed that opened it, if one did. */
	static async showAccountSwitcher(thisUser?: Localuser, from?: HTMLElement) {
		const specialUser = await new AccountSwitcher().show(from);
		if (!specialUser) return;
		// D8 item 4: an account another tab logged out since this tab read it is refused before
		// the current session is torn down. The notice names it, and it leaves this tab's
		// account list (the switcher's rows) for the rest of the page.
		if (accountEndedElsewhere(specialUser)) {
			endAccountEndedElsewhereNow(specialUser);
			dropRemovedAccount(specialUser, specialUser.uid);
			new Dialog(I18n.accountEndedElsewhere(specialUser.username ?? specialUser.email)).show();
			return;
		}

		const onswap = thisUser?.onswap;
		thisUser?.unload();
		if (thisUser) {
			thisUser.swapped = true;
			thisUser.uncaptureRefreshURL();
		}
		const loading = document.getElementById("loading") as HTMLDivElement;
		loading.classList.remove("doneloading");
		loading.classList.add("loading");

		// The seam FIRST (R6): the switcher builds the session from the record as the store
		// holds it — if the switch adopts a ledger move, the constructor must capture the
		// adopted serverurls, or the new session connects on the old URLs while keyed at the
		// moved-to key. After a gate decline or a multi-hop walk the pick pointer and
		// Localuser.users.currentuser name the moved-to uid while specialUser still sits at
		// the old key, so this session runs the old key until the D3 follower (the mover's
		// write landed, so its storage event fires) or a reload reconciles.
		// A removal that landed after the check above refuses here, with the old session already
		// torn down: there is no account to run, so the page goes to /login.
		const switched = await persistAccountSwitch(specialUser.uid, {
			picked: specialUser,
		});
		if (typeof switched !== "string") {
			routeToLoginOnce();
			return;
		}
		thisUser = new Localuser(specialUser);

		thisUser
			.initwebsocket()
			.then(async () => {
				const loaddesc = document.getElementById("load-desc") as HTMLElement;
				try {
					thisUser.loaduser();
					loaddesc.textContent = I18n.loaded();
					loading.classList.add("doneloading");
					loading.classList.remove("loading");
					await thisUser.init();
				} catch (e) {
					console.error(e);
				}
			})
			.catch((e) => console.error(e));

		onswap?.(thisUser);
	}
	/** Counts each user's status PATCHes, so a newer one cancels an older one's 429 retry. */
	private static statusSeq = new WeakMap<Localuser, number>();
	static openStatusDialog(user: Localuser) {
		const d = new Dialog(I18n.localuser.status());
		const opt = d.float.options;
		const selection = ["online", "invisible", "dnd", "idle"] as const;
		const smap = selection.map((key) => I18n.user[key]());
		let index = selection.indexOf(user.status as "online" | "invisible" | "dnd" | "idle");
		if (index === -1) {
			index = 0;
		}
		opt
			.addSelect("", () => {}, smap, {
				defaultIndex: index,
			})
			.watchForChange(async (i) => {
				const status = selection[i];
				const seq = (Localuser.statusSeq.get(user) ?? 0) + 1;
				Localuser.statusSeq.set(user, seq);
				const res = await fetchRetryOnce(
					user.info.api + "/users/@me/settings",
					{
						body: JSON.stringify({
							status,
						}),
						headers: user.headers,
						method: "PATCH",
					},
					{shouldRetry: () => seq === Localuser.statusSeq.get(user)},
				).catch(() => undefined);
				// Applied only once the server took it: a refused or cancelled change isn't shown.
				if (!res?.ok) {
					if (seq === Localuser.statusSeq.get(user)) await showRefusal(res);
					return;
				}
				// The server's settings change may not reach this connection's session, so it's
				// announced here too.
				user.announceStatus(status);
			});
		d.show();
	}
	static userMenu = this.generateUserMenu();
	static readonly USER_NOT_FOUND_TTL_MS = 5 * 60_000;
	static readonly USER_NOT_FOUND_MAX = 500;
	userResMap = new Map<string, Promise<User>>();
	private userNotFoundMap?: Map<string, {user: User; expiresAt: number}>;
	/** Clears a cached 404/not-found lookup once that user appears via gateway or READY. */
	clearUserNotFound(id: string) {
		this.userNotFoundMap?.delete(id);
	}
	async getUser(id: string) {
		const user = this.userMap.get(id);
		if (user) return user;
		const miss = this.userNotFoundMap?.get(id);
		if (miss) {
			if (Date.now() < miss.expiresAt) return miss.user;
			this.userNotFoundMap!.delete(id);
		}
		const cache = this.userResMap.get(id);
		if (cache) return cache;
		const gen = this.rebuildGen ?? 0;
		const prom = User.resolve(id, this);
		this.userResMap.set(id, prom);
		try {
			const resolved = await prom;
			const arrived = this.userMap.get(id);
			if (arrived) return arrived;
			// User.resolve returns a stand-in User with id "0" for 404/10013 and pre-epoch IDs.
			// Cache only network misses (post-epoch) with a TTL so re-renders do not repeat 404 GETs
			// and pre-epoch IDs cannot evict real 404 entries; 5xx/network throws bypass this so
			// transient failures still retry, and stale misses from before gottenReady() are dropped.
			if (
				resolved.id === "0" &&
				id !== "0" &&
				SnowFlake.stringToUnixTime(id) >= User.MIN_SNOWFLAKE_MS &&
				(this.rebuildGen ?? 0) === gen
			) {
				const map = (this.userNotFoundMap ??= new Map());
				map.delete(id);
				if (map.size >= Localuser.USER_NOT_FOUND_MAX) {
					const oldest = map.keys().next().value;
					if (oldest !== undefined) map.delete(oldest);
				}
				map.set(id, {user: resolved, expiresAt: Date.now() + Localuser.USER_NOT_FOUND_TTL_MS});
			}
			return resolved;
		} finally {
			// A failed lookup isn't remembered: the next caller asks again.
			this.userResMap.delete(id);
		}
	}
	static generateUserMenu() {
		const menu = new Contextmenu<Localuser, void>("");
		menu.addButton(
			() => I18n.localuser.addStatus(),
			function () {
				const d = new Dialog(I18n.localuser.status());
				const opt = d.float.options.addForm(
					"",
					// The status lives on the instance: nothing of it is kept on this device.
					() => d.hide(),
					{
						fetchURL: this.info.api + "/users/@me/settings",
						api: this.info.api,
						method: "PATCH",
						headers: this.headers,
					},
				);
				opt.addText(I18n.localuser.customStatusWarn());
				opt.addPreprocessor((obj) => {
					if ("custom_status" in obj) {
						obj.custom_status = {text: obj.custom_status};
					}
				});
				opt.addTextInput(I18n.localuser.status(), "custom_status", {});
				d.show();
			},
		);
		menu.addButton(
			() => I18n.localuser.status(),
			function () {
				Localuser.openStatusDialog(this);
			},
		);
		menu.addButton(
			() => I18n.switchAccounts(),
			function (_, event) {
				// The menu has handed the focus back by now.
				const from = fromKeyboard(event) ? document.activeElement : null;
				Localuser.showAccountSwitcher(this, from instanceof HTMLElement ? from : undefined);
			},
		);
		return menu;
	}
	onswap?: (l: Localuser) => void;
	constructor(userinfo: Specialuser | -1) {
		//TODO get rid of this garbage
		if (userinfo === -1) {
			this.rights = new Rights("");
			return;
		}
		this.userinfo = userinfo;
		// Removing the account (a logout, from any page's switcher list) ends this session too.
		userinfo.endSession = () => {
			if (this.swapped) return;
			this.unload();
			this.swapped = true;
			this.uncaptureRefreshURL();
		};
		this.perminfo.guilds ??= {};
		this.perminfo.user ??= {};
		this.perminfo.user.decorations ??= true;
		this.perminfo.localuser ??= {};
		this.serverurls = this.userinfo.serverurls;
		this.initialized = false;
		this.info = this.serverurls;
		this.refreshHost = new URL(this.info.cdn).host;
		SW.postMessage({
			code: "canRefresh",
			host: this.refreshHost,
		});
		// Only the active account answers service-worker link refreshes, and only for URLs on
		// its own CDN host; other hosts pass through unchanged so the worker still gets a reply.
		this.refreshURLListener = async (e, stop) => {
			if (this.swapped) {
				stop();
				return;
			}
			const own =
				URL.canParse(e.url) &&
				URL.canParse(this.info.cdn) &&
				new URL(e.url).host === new URL(this.info.cdn).host;
			SW.postMessage({
				code: "refreshedUrl",
				url: own ? await this.refreshURL(e.url) : e.url,
				oldurl: e.url,
			});
		};
		SW.captureEvent("refreshURL", this.refreshURLListener);
		this.headers = buildAccountHeaders(this.userinfo);
		onCookieSessionAdopted(this);
		onServerUrlsChanged(this);
		this.favorites = new Favorites(this);
		const rights = this.perminfo.user.rights || "875069521787904";
		this.rights = new Rights(rights);

		if (this.perminfo.user.disableColors === undefined) this.perminfo.user.disableColors = true;
		this.updateTranslations();
		// Last: an account whose construction threw never runs the page (index.ts boots none).
		noteActiveAccount(userinfo.uid, userinfo);
		this.registerVerifyEmailHandler();
	}
	private registerVerifyEmailHandler(): void {
		if (!this.userinfo || this.swapped) return;
		setVerifyEmailRequiredHandler(this.userinfo.uid, this.userinfo, () => {
			if (!this.swapped) this.verifyEmailScreen.show();
		});
	}
	favorites!: Favorites;
	inboxMenu?: HTMLDivElement;
	inboxTab: inboxTab = "unread";
	inboxBuildToken = 0;
	readysup = false;
	get voiceAllowed() {
		return this.readysup && this.isFeatureEnabled("voice_enabled");
	}
	mute = true;
	deaf = false;
	updateOtherMic = () => {};
	updateMic(updateVoice: boolean = true) {
		this.updateOtherMic();
		const mic = document.getElementById("mic") as HTMLElement | null;
		if (!mic) return;
		const voiceEnabled = this.isFeatureEnabled("voice_enabled");
		if (mic.parentElement) mic.parentElement.hidden = !voiceEnabled;
		mic.classList.remove("svg-mic", "svg-micmute");
		if (voiceEnabled && this.voiceFactory && updateVoice) this.voiceFactory.mute = this.mute;
		if (this.mute) {
			mic.classList.add("svg-micmute");
		} else {
			mic.classList.add("svg-mic");
		}
		mic.closest("button")?.setAttribute("aria-pressed", String(this.mute));
	}
	channelByID(id: string): Channel | void {
		let channel: Channel | void = undefined;
		this.guilds.forEach((_) => {
			_.channels.forEach((_) => {
				if (_.id === id) {
					channel = _;
				}
			});
		});
		return channel;
	}
	trace: {trace: trace; time: Date}[] = [];
	handleTrace(str: string[]) {
		const json = str.map((_) => JSON.parse(_)) as trace[];
		this.trace.push(
			...json.map((trace) => {
				return {trace, time: new Date()};
			}),
		);
	}
	guildFolders: guildFolder[] = [];
	/** The last `guild_folders` the server accepted (from READY or a saved reorder). */
	private acceptedFolders: guildFolder[] = [];
	unknownRead = new Map<string, readStateEntry>();
	async gottenReady(ready: readyjson): Promise<void> {
		// Only yield in gottenReady (before session_id or guildids are written): everything
		// below runs synchronously in one turn, so a fast-retry RESUMED normally sees a complete
		// guildids map; readyInFlight covers RESUMED-ordering (not a stale gottenReady resuming
		// after a later READY — any future await inside gottenReady must also re-check ws identity).
		await I18n.done;
		this.errorBackoff = 0;
		this.fastRetryAfterGood = false;
		this.clearPendingUrlGuild();
		// Collect the open channel's draft and attachment strip before snapshotting waiting files
		// and rebuilding the guilds (not every rebuild unloads first: a retried close identifies
		// straight away).
		this.clearChannelFocus();
		this.keepWaitingFiles();
		this.revokeChannelFakeUrls();
		this.rebuildGen = (this.rebuildGen ?? 0) + 1;
		this.channelids.clear();
		this.inrelation.clear();
		this.userMap.clear();
		this.userNotFoundMap?.clear();
		this.presences?.clear();
		this.guildFolders = ready.d.user_settings.guild_folders;
		this.acceptedFolders = this.guildFolders;
		document.body.style.setProperty("--view-rest", I18n.message.viewrest());
		this.initialized = true;
		this.ready = ready;
		// Each READY, so a reconnect picks up changed limits and feature flags.
		void this.refreshInstanceConfig();
		// Not behind the slower fetches below: this warns of an account takeover.
		if (!this.swapped) {
			void this.recoveryBanner.refresh();
			this.registerVerifyEmailHandler();
			this.verifyEmailScreen.applyReady(
				ready.d.required_action,
				ready.d.user.email ?? this.userinfo?.email,
			);
		}
		// A fresh session: the old one's call can't be reached from the new factory. Ended
		// while the guilds are still here: its status handler finds the call's channel among
		// them to clear the voice panel.
		this.voiceFactory?.teardown();
		this.guilds = [];
		this.guildids = new Map();
		this.user = new User(ready.d.user, this);
		this.resume_gateway_url = ready.d.resume_gateway_url;
		this.session_id = ready.d.session_id;

		this.mdBox();

		if (this.isFeatureEnabled("voice_enabled")) {
			this.voiceFactory = new VoiceFactory(
				{id: this.user.id},
				(g) => {
					if (this.ws) {
						this.ws.send(JSON.stringify(g));
					}
				},
				this.info.api.startsWith("https://"),
			);
			this.handleVoice();
		} else {
			this.voiceFactory = undefined;
		}
		this.mfa_enabled = ready.d.user.mfa_enabled as boolean;
		this.userinfo.username = this.user.username;
		this.userinfo.id = this.user.id;
		this.userinfo.pfpsrc = this.user.getpfpsrc();

		if (typeof ready.d.auth_token === "string" && ready.d.auth_token)
			this.adoptReadyToken(ready.d.auth_token);

		this.applySavedStatus(this.ready.d.user_settings.status);
		Channel.clearScrollWrapLeaks();
		this.lookingguild = undefined;
		this.guildhtml = new Map();
		const members: {[key: string]: memberjson} = {};
		if (ready.d.merged_members) {
			for (const thing of ready.d.merged_members) {
				members[thing[0].guild_id] = thing[0];
			}
		}
		this.updateMic();
		const mic = document.getElementById("mic") as HTMLElement;
		(mic.closest("button") ?? mic).onclick = () => {
			if (!this.isFeatureEnabled("voice_enabled")) return;
			this.mute = !this.mute;
			this.updateMic();
		};
		for (const thing of ready.d.guilds) {
			const temp = new Guild(thing, this, members[thing.id]);
			this.guilds.push(temp);
			this.guildids.set(temp.id, temp);
		}
		{
			const temp = new Direct(ready.d.private_channels, this);
			this.guilds.push(temp);
			this.guildids.set(temp.id, temp);
		}
		if (ready.d.user_guild_settings) {
			for (const thing of ready.d.user_guild_settings.entries) {
				(this.guildids.get(thing.guild_id) as Guild).notisetting(thing);
			}
		}
		if (ready.d.read_state) {
			for (const thing of ready.d.read_state.entries) {
				const channel = this.channelids.get(thing.channel_id);
				if (!channel) {
					this.unknownRead.set(thing.channel_id, thing);
					continue;
				}
				channel.readStateInfo(thing);
			}
		}
		for (const relationship of ready.d.relationships) {
			const user = new User(relationship.user, this);
			user.handleRelationship(relationship);
		}
		if (this.joinedGuild) {
			if (Date.now() > this.joinedGuild.until) {
				this.joinedGuild = undefined;
			} else {
				this.joinedGuild = {
					id: this.joinedGuild.id,
					until: this.joinedGuild.until,
					focus: undefined,
					awaitingResolve: true,
				};
			}
		}

		this.pingEndpoint();
		this.refreshGifProviders();
	}
	/** Refreshes available GIF providers off the serialized gateway frame pipeline so a slow or
	 * hanging request never blocks READY or later frames (TASK-10). When KLIPY eligibility changes
	 * after messages have already rendered, redraws media-bearing messages in the focused channel
	 * so KLIPY embeds/attachments switch between direct load and the media gate without a reload.
	 * On non-OK/network failure, `gifProvidersLoaded` intentionally stays `false` so opening the
	 * GIF picker retries the fetch (falling back to trying `["klipy"]`) while `hasKlipyProvider`
	 * remains false until a successful provider list arrives. */
	refreshGifProviders(invalidateKey = true) {
		if (invalidateKey) this.invalidateKlipyKey();
		let integrationsUrl: string;
		try {
			integrationsUrl = new URL("/_spacebar/api/v1/integrations/gif", this.info.api).href;
		} catch (e) {
			console.warn("Failed to fetch GIF providers", e);
			return;
		}
		const req = (this.gifProvidersReq ?? 0) + 1;
		this.gifProvidersReq = req;
		this.gifProvidersInFlight = true;
		void apiFetch(integrationsUrl)
			.then(async (res) => {
				if (!res.ok) return;
				const data = (await res.json()) as {
					providers?: Record<string, {available?: boolean}>;
				};
				if (req !== this.gifProvidersReq || this.swapped) return;
				const wasKlipy = hasKlipyProvider(this.gifProviders);
				const providers = data && typeof data === "object" ? data.providers : undefined;
				this.gifProviders =
					providers && typeof providers === "object"
						? Object.keys(providers).filter((p) => providers[p]?.available)
						: [];
				this.gifProvidersLoaded = true;
				if (hasKlipyProvider(this.gifProviders) !== wasKlipy) {
					this.redrawFocusedMediaMessages();
				}
			})
			.catch((e) => {
				console.warn("Failed to fetch GIF providers", e);
			})
			.finally(() => {
				if (req === this.gifProvidersReq) this.gifProvidersInFlight = false;
			});
	}
	/** Redraws media-bearing messages already rendered in the focused channel only; other channels
	 * build fresh message DOM when navigated to, so cached message objects pick up the updated
	 * provider state on next focus. */
	private redrawFocusedMediaMessages() {
		const focused = this.channelfocus;
		if (!focused?.messages) return;
		for (const msg of focused.messages.values()) {
			const carrier = msg.forwardSnapshot ?? msg;
			if (
				msg.div &&
				(carrier.embeds?.length || carrier.attachments?.length || carrier.components?.hasMedia)
			) {
				msg.generateMessage();
			}
		}
	}
	inrelation = new Set<User>();
	/** Releases the focused channel cleanly: collects its composer files and draft back onto it,
	 * drops its sidebar highlight and infinite scroller, advances `Channel.genid` so any in-flight
	 * channel build abandons, and clears `channelfocus`. Clearing the field first makes nested
	 * calls (e.g. removePrevChannel -> loadGuild) a safe no-op. */
	clearChannelFocus(): void {
		const prev = this.channelfocus;
		if (!prev) return;
		this.channelfocus = undefined;
		++Channel.genid;
		try {
			prev.collectBox();
		} finally {
			prev.myhtml?.classList.remove("viewChannel");
			void prev.infinite.delete().catch(console.error);
		}
	}
	outoffocus(): void {
		const servers = document.getElementById("servers") as HTMLDivElement;
		servers.innerHTML = "";
		const channels = document.getElementById("channels") as HTMLDivElement;
		channels.innerHTML = "";
		this.clearChannelFocus();
		this.lookingguild = undefined;
	}
	giveMessage(m: messagejson) {
		const c = this.channelids.get(m.channel_id);
		if (!c) return;
		new Message(m, c);
	}
	/** Files waiting in each channel's composer when a new session rebuilds the channels, by
	 * channel id: the rebuilt channel takes its own back (Channel's constructor). The lists
	 * themselves, so each thumbnail's controls keep acting on the list that sends. An entry no
	 * channel has taken yet (a thread built only when it's opened) waits for it, across further
	 * rebuilds, for as long as this account's session object lives. */
	private keptFiles = new Map<string, [Blob[], WeakMap<Blob, HTMLElement>]>();
	/** The files kept for `id` across a rebuild, handed over once. */
	takeKeptFiles(id: string): [Blob[], WeakMap<Blob, HTMLElement>] | undefined {
		const kept = this.keptFiles.get(id);
		this.keptFiles.delete(id);
		return kept;
	}
	/** Keeps every channel's waiting files for the rebuild, alongside what earlier rebuilds kept
	 * and no channel has taken. Callers run `clearChannelFocus()` first so `collectBox()` has
	 * already moved the open channel's composer files back onto it before this snapshot. */
	keepWaitingFiles() {
		for (const [id, channel] of this.channelids) {
			if (channel.files.length) this.keptFiles.set(id, [channel.files, channel.htmls]);
		}
	}
	/** Counts non-resumable reconnect wipes and READY rebuilds so in-flight edits/sends can tell
	 * when their channel/message objects have been orphaned by a rebuild (C2). */
	rebuildGen = 0;
	/** Unsent messages (in flight or failed) kept per account across full reconnect / READY
	 * rebuilds, keyed by channelId -> nonce in insertion order (C2). */
	private outbox?: Map<string, Map<string, OutboxEntry>>;
	/** Failed edits captured across a rebuild while their target message was not yet loaded,
	 * keyed by channelId -> messageId -> unsaved text (C2). */
	private failedEdits?: Map<string, Map<string, string>>;
	upsertOutboxEntry(entry: OutboxEntry) {
		const outbox = (this.outbox ??= new Map());
		let perChannel = outbox.get(entry.channelId);
		if (!perChannel) {
			perChannel = new Map();
			outbox.set(entry.channelId, perChannel);
		}
		perChannel.set(entry.nonce, entry);
	}
	getOutboxEntry(channelId: string, nonce: string): OutboxEntry | undefined {
		return this.outbox?.get(channelId)?.get(nonce);
	}
	getOutboxEntries(channelId: string): OutboxEntry[] {
		const perChannel = this.outbox?.get(channelId);
		return perChannel ? Array.from(perChannel.values()) : [];
	}
	markOutboxFailed(channelId: string, nonce: string): OutboxEntry | undefined {
		const entry = this.outbox?.get(channelId)?.get(nonce);
		if (entry) entry.status = "failed";
		return entry;
	}
	markOutboxSending(channelId: string, nonce: string): OutboxEntry | undefined {
		const entry = this.outbox?.get(channelId)?.get(nonce);
		if (entry) entry.status = "sending";
		return entry;
	}
	removeOutboxEntry(channelId: string, nonce: string) {
		const perChannel = this.outbox?.get(channelId);
		if (!perChannel) return;
		perChannel.delete(nonce);
		if (perChannel.size === 0) this.outbox?.delete(channelId);
	}
	keepFailedEdit(channelId: string, messageId: string, text: string) {
		const failedEdits = (this.failedEdits ??= new Map());
		let perChannel = failedEdits.get(channelId);
		if (!perChannel) {
			perChannel = new Map();
			failedEdits.set(channelId, perChannel);
		}
		perChannel.set(messageId, text);
	}
	getFailedEdits(channelId: string): Map<string, string> | undefined {
		return this.failedEdits?.get(channelId);
	}
	clearFailedEdit(channelId: string, messageId: string) {
		const perChannel = this.failedEdits?.get(channelId);
		if (!perChannel) return;
		perChannel.delete(messageId);
		if (perChannel.size === 0) this.failedEdits?.delete(channelId);
	}
	private revokeChannelFakeUrls() {
		if (!this.channelids) return;
		for (const channel of this.channelids.values()) {
			channel.revokeFakeAttachmentUrls?.();
		}
	}
	unload(): void {
		this.clearChannelFocus();
		this.keepWaitingFiles();
		this.revokeChannelFakeUrls();
		this.initialized = false;
		this.clearPendingUrlGuild();
		this.recoveryBannerState?.stop();
		this.verifyEmailScreenState?.stop();
		clearVerifyEmailRequiredHandler(this.userinfo);
		this.voiceFactory?.teardown();
		this.disconnectComposer();
		this.outoffocus();
		this.guilds = [];
		this.guildids = new Map();
		this.stopHeartbeat();
		if (this.ws) {
			this.ws.close(4040);
		}
	}
	swapped = false;
	private refreshHost?: string;
	private refreshURLListener!: Parameters<typeof SW.captureEvent<"refreshURL">>[1];
	uncaptureRefreshURL(): void {
		SW.uncaptureEvent("refreshURL", this.refreshURLListener);
		if (this.refreshHost) {
			const host = this.refreshHost;
			this.refreshHost = undefined;
			void SW.postMessage({code: "cantRefresh", host});
		}
	}
	/** READY's `auth_token` (or a rotated token via adoptRotatedToken) replaces a header
	 * account's token. A cookie account keeps none: its session is the cookie, and a stored token
	 * would put one back in page script's reach. */
	adoptReadyToken(token: string) {
		if (!token || !this.userinfo || this.userinfo.authMode === "cookie") return;
		this.userinfo.token = token;
		if (this.userinfo.json) this.userinfo.json.token = token;
		if (this.headers) applyAccountHeaders(this.headers, this.userinfo);
		this.userinfo.tryUpdateLocal?.();
	}
	/** Stores a rotated token returned by TOTP enable/disable (`token`) or password change
	 * (`newToken` / `token`). Absent or non-string values never overwrite the stored token, and
	 * cookie accounts keep no token (TASK-145). */
	adoptRotatedToken(token: unknown) {
		if (typeof token !== "string" || !token) return;
		this.adoptReadyToken(token);
	}
	/** Set while a gateway that closed with 4004 waits on the 401 path's verdict: a session that
	 * moved into the cookie (another tab's migration) reconnects instead of staying at "Unable to
	 * connect". */
	awaitingAuthVerdict = false;
	/** The 401 path or the migration converted account `uid` to its cookie session (utils.ts
	 * onCookieSessionAdopted): the headers switch in place, so every holder (guilds, the gateway's
	 * `token`) sends the cookie's, and a gateway that closed on the dead token reconnects. */
	cookieSessionAdopted(uid: string) {
		if (uid !== this.userinfo.uid) return;
		applyAccountHeaders(this.headers, this.userinfo);
		if (!this.awaitingAuthVerdict) return;
		this.reconnectAfterAuth();
	}
	/** Keeps `this.info` and `this.serverurls` in sync whenever `this.userinfo` replaces its
	 * `serverurls` object in memory (e.g. dev-settings clear well-knowns or D3 convergence),
	 * so nothing reads stale URLs in the window before a reload (TASK-192 r6). */
	serverUrlsChanged(user: Specialuser) {
		if (user !== this.userinfo) return;
		this.serverurls = this.userinfo.serverurls;
		this.info = this.serverurls;
	}
	/** The token the open socket's Identify or Resume carried (undefined for a cookie session). */
	identifiedToken?: string;
	/** The gateway closed with 4004, "authentication failed", on the credential it identified
	 * with. It takes the REST 401's verified path - probe the account's own API; only a
	 * confirmed dead session is logged out and routed to /login. A socket that identified with a
	 * token the account no longer sends (its session moved into the cookie while the socket
	 * opened) reconnects with the current credential instead: the probe would find that one alive
	 * and leave the gateway closed. A probe with no verdict of death (the session answered alive -
	 * a server bug or a token-rotation race - the probe got no answer, or the 401 path never
	 * engaged to check at all) retries IDENTIFY once on its own; after that, the loading screen
	 * offers a Retry, whose line says whether the session checked out (TASK-157, TASK-172). */
	gatewayAuthFailed() {
		this.fastRetryAfterGood = false;
		this.endConnectionMeasure();
		if (this.token !== this.identifiedToken) {
			this.reconnectAfterAuth();
			return;
		}
		this.awaitingAuthVerdict = true;
		const attempt = ++this.gatewayAuthAttempt;
		const verdict = probeUnauthorized(this.info.api + "/users/@me", {headers: this.headers});
		// undefined: the headers carry no account, so the 401 path never ran - nothing checked
		// the session, which is no proof of life (#232 review low).
		void (verdict ?? Promise.resolve("unanswered" as const)).then((outcome) => {
			// A later 4004, an adoption's reconnect (cookieSessionAdopted) or an account switch
			// has taken over since; "dead" routes to /login and "adopted" reconnects already.
			if (attempt !== this.gatewayAuthAttempt || !this.awaitingAuthVerdict || this.swapped) return;
			// Both leave the session: "notDead" proved it alive, "unanswered" could not check
			// (the Retry line names the difference, TASK-172).
			if (outcome !== "notDead" && outcome !== "unanswered") return;
			if (!this.gatewayAuthRetried) {
				this.gatewayAuthRetried = true;
				this.reconnectAfterAuth();
				return;
			}
			this.offerGatewayRetry(outcome === "unanswered");
		});
	}
	/** Counts gatewayAuthFailed calls, so only the latest one's verdict acts. */
	gatewayAuthAttempt = 0;
	/** Whether the automatic IDENTIFY retry after a 4004 has been spent. Only a connection whose
	 * first heartbeat ACK held for GOOD_CONNECTION_MS re-arms it (endConnectionMeasure): a server
	 * that sends READY but never ACKs a heartbeat keeps the retry spent, and its 4004s land on
	 * the Retry button after the one automatic attempt. */
	gatewayAuthRetried = false;
	/** Ends the closed connection's uptime measure (connectionSucceed, its first heartbeat ACK),
	 * so the next connection is measured from its own ACK. One that stayed up GOOD_CONNECTION_MS
	 * was a good connection: the reconnect backoff starts over and a later 4004 gets its
	 * automatic retry again. READY alone does not count: a server that sends READY and then 4004
	 * would loop IDENTIFY with no backoff (TASK-173). Returns whether it was a good connection. */
	private endConnectionMeasure(): boolean {
		const good =
			this.connectionSucceed !== 0 && Date.now() > this.connectionSucceed + GOOD_CONNECTION_MS;
		this.connectionSucceed = 0;
		if (good) {
			this.errorBackoff = 0;
			this.gatewayAuthRetried = false;
		}
		return good;
	}
	/** The loading screen's Retry button (app.html), shown where a 4004 would otherwise be a dead
	 * end; every connect attempt hides it again (initwebsocket). The line above it says what the
	 * probe found: an unanswered check could not confirm the session (TASK-172). */
	private offerGatewayRetry(unanswered: boolean) {
		const retry = document.getElementById("gatewayRetry");
		if (!(retry instanceof HTMLButtonElement)) return;
		const loaddesc = document.getElementById("load-desc");
		if (loaddesc)
			loaddesc.textContent = unanswered
				? I18n.gatewayRetryNoVerdict()
				: I18n.gatewayRetrySessionValid();
		retry.onclick = () => {
			// The account switched to owns the screen (and this button) now.
			if (this.swapped) return;
			this.hideGatewayRetry();
			this.reconnectAfterAuth();
		};
		retry.hidden = false;
		// The offer announces itself: focus lands on the button, which tells a keyboard or
		// screen-reader user it appeared and puts Enter on Retry; the line above is a polite
		// live region (app.html's role="status"), so its wording is announced too (TASK-174).
		retry.focus();
	}
	/** Hides the Retry offer; focus on it moves to the splash host first, so a keyboard
	 * user's focus doesn't fall to the body (#233 low). Every connect attempt hides it. */
	private hideGatewayRetry() {
		if (document.activeElement?.id === "gatewayRetry") {
			document.getElementById("loading")?.focus();
		}
		const retry = document.getElementById("gatewayRetry");
		if (retry) retry.hidden = true;
	}
	private reconnectAfterAuth() {
		if (this.swapped) return;
		this.awaitingAuthVerdict = false;
		const loaddesc = document.getElementById("load-desc");
		if (loaddesc) loaddesc.textContent = I18n.retrying();
		this.initwebsocket()
			.then(async () => {
				// "Loaded" when the session is back up, before the guilds stream in (index.ts's
				// order): set after init(), a 4004 on this socket could land the Retry line
				// first, and this would clobber it while the button still shows (TASK-172).
				if (loaddesc) loaddesc.textContent = I18n.loaded();
				this.loaduser();
				await this.init();
			})
			.catch((e) => console.error(e));
	}
	resume_gateway_url?: string;
	session_id?: string;
	/** Each socket's deflate-stream writer, so a dead socket's stream is closed and dropped. */
	private deflateWriters = new WeakMap<WebSocket, WritableStreamDefaultWriter>();
	async initwebsocket(resume = false): Promise<void> {
		let returny: () => void;
		this.invalidSessionClose = false;
		// A Retry offered after an earlier 4004 (offerGatewayRetry) belongs to no attempt now.
		this.hideGatewayRetry();
		if (!this.resume_gateway_url || !this.session_id) {
			resume = false;
		}
		if (!resume) {
			this.rebuildGen = (this.rebuildGen ?? 0) + 1;
			this.messages.clear();
			this.idToPrev.clear();
			this.idToNext.clear();
		}
		// A browser without DecompressionStream has no such global; a bare read would throw.
		const hasDS = typeof DecompressionStream !== "undefined";
		const doComp = hasDS && !getDeveloperSettings().gatewayCompression;
		let ws: WebSocket;
		try {
			ws = new WebSocket(
				(resume ? this.resume_gateway_url : this.serverurls.gateway.toString()) +
					"?encoding=json&v=9" +
					(doComp ? "&compress=zlib-stream" : ""),
			);
		} catch (e) {
			// A URL the browser refuses (SyntaxError) is a failed connect: the reconnect path
			// owns it. This call never resolves, like one whose socket drops before READY.
			console.error(e);
			void this.socketClosed(undefined, 1006);
			await new Promise<never>(() => {});
			return;
		}
		this.ws = ws;
		// A fresh socket starts its silence clock at birth, before its HELLO arrives.
		this.lastFrameAt = Date.now();
		// A socket that opens (or hangs) but never sends HELLO arms no watchdog; this deadline
		// replaces it. op 10 clears it (stopHeartbeat) only when it is the live socket's.
		if (this.helloTimer) clearTimeout(this.helloTimer);
		this.helloTimer = setTimeout(() => {
			this.helloTimer = undefined;
			if (this.ws !== ws) return;
			ws.close(4000);
			void this.socketClosed(ws, 4000); // reconnect now; the close guard ignores the late event
		}, HELLO_TIMEOUT_MS);
		let ds: DecompressionStream;
		let w: WritableStreamDefaultWriter;
		let arr: Uint8Array;

		if (doComp) {
			ds = new DecompressionStream("deflate");
			w = ds.writable.getWriter();
			this.deflateWriters.set(ws, w);

			arr = new Uint8Array();
		}
		const failDecompress = (err: unknown) => {
			if (this.ws !== ws) return; // dead/replaced socket: teardown error is expected
			console.error(err);
			ws.close(4000);
			void this.socketClosed(ws, 4000);
		};
		const promise = new Promise<void>((res) => {
			returny = res;
			ws.addEventListener("open", (_event) => {
				console.log("WebSocket connected");
				this.identifiedToken = this.token;
				if (resume) {
					ws.send(
						JSON.stringify({
							op: 6,
							d: {
								token: this.token,
								session_id: this.session_id,
								seq: this.lastSequence,
							},
						}),
					);
				} else {
					// The server takes this as the session's status. Until READY brings the saved one,
					// an account with none remembered connects invisible rather than online.
					this.identifiedStatus = this.userinfo.status ?? "invisible";
					ws.send(
						JSON.stringify({
							op: 2,
							d: {
								token: this.token,
								capabilities: 16381,
								properties: {
									browser: "Machloket",
									client_build_number: 0, //might update this eventually lol
									release_channel: "Custom",
									browser_user_agent: navigator.userAgent,
								},
								compress: doComp,
								presence: {
									status: this.identifiedStatus,
									since: null, //new Date().getTime()
									activities: [],
									afk: false,
								}, //TODO think this through, it's just a stupid large number to fix op 8 requests
								large_threshold: 100000000,
							},
						}),
					);
				}
			});

			if (doComp) {
				(async () => {
					const framer = createGatewayJsonFramer();
					for await (const data of ds.readable.pipeThrough(new TextDecoderStream())) {
						for (const raw of framer.push(data)) {
							try {
								const temp = JSON.parse(raw);
								await this.handleEvent(temp, ws);

								if (
									ws === this.ws &&
									temp.op === 0 &&
									(temp.t === "READY" || temp.t === "RESUMED")
								) {
									returny();
								}
							} catch (e) {
								console.error(e);
							}
						}
					}
				})().catch((e) => {
					// Tearing the writer down on a dead socket errors the stream's readable end
					// (truncated input); on a live socket, close and reconnect so we don't wedge.
					failDecompress(e);
				});
			}
		});

		let order = new Promise<void>((res) => res());

		ws.addEventListener("message", async (event) => {
			this.lastFrameAt = Date.now();
			const temp2 = order;
			order = new Promise<void>(async (res) => {
				await temp2;
				let temp: {op: number; t: string};
				try {
					if (event.data instanceof Blob || event.data instanceof ArrayBuffer) {
						if (!doComp) return;
						const buff = event.data instanceof Blob ? await event.data.arrayBuffer() : event.data;
						const array = new Uint8Array(buff);

						const temparr = new Uint8Array(array.length + arr.length);
						temparr.set(arr, 0);
						temparr.set(array, arr.length);
						arr = temparr;

						const len = arr.length;
						if (
							len < 4 ||
							arr[len - 1] !== 255 ||
							arr[len - 2] !== 255 ||
							arr[len - 3] !== 0 ||
							arr[len - 4] !== 0
						) {
							return;
						}
						const chunk = arr;
						arr = new Uint8Array();
						try {
							await w.write(chunk.buffer);
						} catch (e) {
							failDecompress(e);
						}
						return; //had to move the while loop due to me being dumb
					} else {
						temp = JSON.parse(event.data);
					}

					await this.handleEvent(temp as readyjson, ws);
					if (ws === this.ws && temp.op === 0 && (temp.t === "READY" || temp.t === "RESUMED")) {
						returny();
					}
				} catch (e) {
					console.error(e);
				} finally {
					res();
				}
			});
		});

		ws.addEventListener("close", async (event) => {
			if (this.ws !== ws) return; // a stale socket's close must not touch the live one
			await this.socketClosed(ws, event.code);
		});
		await promise;
	}
	/** A bad-domain recovery's resolved URLs become the account's, re-keyed to the moved
	 * wellknown (adoptMovedInstanceUrls): the stored record's key tracks its record. URLs the
	 * client can't parse are declined — nothing adopted, this session stays on its previous
	 * URLs (reverted here) and the recovery ladder keeps retrying. A refused save keeps the
	 * session on the moved URLs in every shape it comes: cross-wellknown (identity and all)
	 * and same-wellknown alike (api/gateway moved behind an unchanged wellknown, so the uid
	 * never moved to compare against); only the store write is deferred, and the next reload
	 * re-walks recovery from the old-key record.
	 * Rediscovery keeps the well-known the account signed in on (adoptRediscovered), so the URLs
	 * that arrive here carry the stored one: a reconnect no longer moves an account to another
	 * well-known, and the cross-wellknown outcome above is reached from here only when
	 * normalising rewrites the stored well-known's text (a trailing slash), which changes the
	 * uid built from it. adoptMovedInstanceUrls keeps its re-key half for that and for following
	 * a move already recorded in the store's ledger. */
	private adoptMovedUrls(newurls: Specialuser["serverurls"]) {
		const prev = this.info;
		const prevUrls = this.userinfo.serverurls;
		this.info = keepAuthCookie(newurls, this.info);
		this.serverurls = this.info;
		if (!this.userinfo.adoptMovedInstanceUrls(this.info) && this.userinfo.serverurls === prevUrls) {
			// Declined — adoption left the identity alone (URLs it can't parse): revert and keep
			// retrying on the old URLs. A refusal already adopted the URLs (identity moved above);
			// reverting them here would split the gateway from the API origin.
			this.info = prev;
			this.serverurls = prev;
		}
	}
	/** Attempts well-known rediscovery on backoff step 3: asks only the instance's own
	 * well-known (never host root or parent domain) and accepts only answers whose API and
	 * gateway stay on the signed-in origins (adoptRediscovered). Callers wrap with a catch
	 * and schedule the reconnect timer independently so lookup errors or hangs never strand the
	 * splash (TASK-67). */
	private async recoverBadDomain(backoff: number): Promise<Specialuser["serverurls"] | null> {
		if (backoff !== 3) return null;
		const found = await getapiurls(this.info.wellknown, {discoverAuthCookie: true});
		if (!found) return null;
		const adopted = adoptRediscovered(this.info, found);
		return adopted === this.info ? null : adopted;
	}
	/** Everything a closing socket tears down and reconnects from. The close listener reaches
	 * it only for the live socket (the identity guard above); the watchdog calls it directly
	 * so the reconnect doesn't wait for the browser's close handshake on a half-open socket. */
	async socketClosed(ws: WebSocket | undefined, code: number) {
		this.ws = undefined;
		this.stopHeartbeat();
		console.log("WebSocket closed with code " + code);
		this.abandonMemberRequests();
		// Closing a deflate stream whose input was truncated (a socket that died mid-frame
		// among them) throws; the writer is dropped either way.
		// A socket the browser refused to construct (ws undefined) never had a writer.
		if (ws) {
			try {
				this.deflateWriters
					.get(ws)
					?.close()
					.catch(() => {});
			} catch {
				// already gone
			}
			this.deflateWriters.delete(ws);
		}
		// An account switched away from: the screen belongs to the new account now.
		if (this.swapped) return;
		const wasInvalidSession = Boolean(this.invalidSessionClose) || code === 4041;
		this.invalidSessionClose = false;
		if (wsCodesDropSession.has(code)) {
			this.resume_gateway_url = undefined;
			this.session_id = undefined;
		}
		// 1000 comes from the server only (this client closes with 40xx): it follows op 7.
		const retriable =
			(code >= 1000 && code < 1016) || (code >= 4000 && code < 5000 && !wsCodesTerminal.has(code));
		if (retriable && !wasInvalidSession && this.errorBackoff === 0) {
			// Measure each socket from its own ACK; carry a good verdict across this single
			// fast-retry so a failed fast-retry after a healthy session keeps the 0.2 s backoff,
			// while flapping short sockets can never add up to GOOD_CONNECTION_MS (TASK-185).
			this.fastRetryAfterGood = this.endConnectionMeasure();
			this.errorBackoff++;
			// Without a session the retry identifies, and READY replaces every guild, so
			// the app is built (again, if one existed), as the backoff path below does. On the
			// first connect (including a drop mid-gottenReady after session_id was recorded,
			// where firstUrlResolve is still true) this is the only build: the startup chain
			// waits on the dropped socket forever (TASK-67 G11a).
			const identifies = !this.resume_gateway_url || !this.session_id;
			const retry = this.initwebsocket(true);
			const retryWs = this.ws;
			retry
				.then(async () => {
					if (this.swapped || !retryWs || this.ws !== retryWs) return;
					if (this.readyInFlight) {
						await this.readyInFlight.catch(() => {});
					}
					if (this.swapped || this.ws !== retryWs) return;
					this.loaduser();
					if (identifies || (Boolean(this.firstUrlResolve) && !this.initInFlight)) {
						await this.init();
					}
				})
				.catch((e) => console.error(e));
			return;
		}
		this.unload();
		(document.getElementById("loading") as HTMLElement).classList.remove("doneloading");
		(document.getElementById("loading") as HTMLElement).classList.add("loading");
		const loaddesc = document.getElementById("load-desc") as HTMLElement;
		if (retriable) {
			const carriedGood = Boolean(this.fastRetryAfterGood);
			this.fastRetryAfterGood = false;
			const ownGood = this.endConnectionMeasure();
			if (carriedGood || ownGood) {
				this.errorBackoff = 0;
			} else {
				// Capped: a long outage must stretch the delay, never quietly stop
				// retrying while the app is in use.
				this.errorBackoff = Math.min(this.errorBackoff + 1, 20);
			}

			loaddesc.innerHTML = "";
			loaddesc.append(
				new MarkDown(
					I18n.errorReconnect(Math.round(0.2 + this.errorBackoff * 2.8) + ""),
				).makeHTML(),
			);
			const delayMs = Math.round((0.2 + this.errorBackoff * 2.8) * 1000);
			const gen = (this.reconnectGen ?? 0) + 1;
			this.reconnectGen = gen;
			let retryFired = false;
			// Schedule the retry BEFORE any bad-domain lookup so a hanging or throwing getapiurls
			// never strands the splash on "Reconnecting" with no timer armed (TASK-67).
			const retryDue = new Promise<void>((resolve) => {
				setTimeout(() => {
					retryFired = true;
					resolve();
					if (this.swapped) return;
					loaddesc.textContent = I18n.retrying();
					this.initwebsocket()
						.then(async () => {
							if (this.swapped) return;
							// "Loaded" before init(), as in reconnectAfterAuth (TASK-172).
							loaddesc.textContent = I18n.loaded();
							this.loaduser();
							await this.init();
						})
						.catch((e) => console.error(e));
				}, delayMs);
			});
			if (this.errorBackoff === 3) {
				const lookup = this.recoverBadDomain(this.errorBackoff)
					.then((newurls) => {
						if (newurls && !this.swapped && !retryFired && this.reconnectGen === gen) {
							this.adoptMovedUrls(newurls);
						}
					})
					.catch((e) => {
						console.warn("Failed to recover instance URLs", e);
					});
				await Promise.race([lookup, retryDue]);
			}
		} else {
			this.fastRetryAfterGood = false;
			loaddesc.textContent = I18n.unableToConnect();
			// 4004 is the gateway's "authentication failed": it rejected the credential (a token
			// that died while the app was closed, typically). It takes the REST 401's verified
			// path - probe the account's own API; only a confirmed dead session is logged out and
			// routed to /login.
			// 4004 lets gatewayAuthFailed() read and zero connectionSucceed via
			// endConnectionMeasure() (re-arming its auto-retry after a long healthy session);
			// other terminal closes never reconnect, so clear the uptime measure directly here.
			if (code === 4004) this.gatewayAuthFailed();
			else this.connectionSucceed = 0;
		}
	}
	interNonceMap = new Map<string, Message>();
	/**
	 * Nonces of the interactions this session sent. A bot's modal reaches every session of the
	 * user; only the one that opened it shows it (another can't name the right message).
	 */
	interactionNonces = new Set<string>();
	registerInterNonce(nonce: string, thing: Message) {
		this.interNonceMap.set(nonce, thing);
		this.interactionNonces.add(nonce);
		this.dropOldNonces();
	}
	/** Where each slash command was sent, to show its progress above that channel's composer. */
	commandChannels = new Map<string, Channel>();
	/** What each sent interaction ran ("walk browse"), for the "used /command" line. */
	commandNonceLabels = new Map<string, string>();
	/** Which application's command each nonce sent, to author a local failure message as its bot. */
	commandApplications = new Map<string, string>();
	/** The same, keyed by interaction id once the invoker echo names it — the reply message
	 * knows the interaction id, not the nonce. */
	interactionIdLabels = new Map<string, string>();
	/** Pending slash-command autocomplete requests, keyed by nonce: the callback that renders
	 * that request's choices. An autocomplete is not an invocation — it registers nowhere in
	 * the command-status machinery above, so its round (answered, timed out or unknown) can
	 * never light the "used /command" line. */
	autocompleteNonces = new Map<string, (choices: autocompleteChoiceJson[]) => void>();
	/** A slash command's nonce: it has no message of its own while in flight. */
	registerCommandNonce(nonce: string, channel?: Channel, label?: string, applicationId?: string) {
		this.interactionNonces.add(nonce);
		if (channel) this.commandChannels.set(nonce, channel);
		if (label) this.commandNonceLabels.set(nonce, label);
		if (applicationId) this.commandApplications.set(nonce, applicationId);
		this.dropOldNonces();
	}
	/** A command that never reached the bot: no event will come for its nonce. */
	forgetCommandNonce(nonce: string) {
		this.interactionNonces.delete(nonce);
		this.commandChannels.delete(nonce);
		this.commandNonceLabels.delete(nonce);
		this.commandApplications.delete(nonce);
	}
	/**
	 * Answered interactions are never told apart from pending ones (the order of a bot's
	 * events isn't settled), so the oldest are dropped past 200: long answered by then.
	 */
	private dropOldNonces() {
		while (this.interactionNonces.size > 200) {
			const oldest = this.interactionNonces.values().next().value as string;
			this.forgetCommandNonce(oldest);
			this.interNonceMap.delete(oldest);
		}
	}
	relationshipsUpdate = () => {};
	rights: Rights;
	updateRights(rights: string | number) {
		if (this.rights.isSameAs(rights)) return;
		this.rights.update(rights);
		this.perminfo.user.rights = rights;
	}
	traceSub() {
		SW.captureEvent("trace", (e) => {
			this.handleTrace(e.trace);
		});
	}
	relChangeUpdateMap = new Map<string, (() => void)[]>();
	/** Resolves on the next RELATIONSHIP_ADD/REMOVE for `id`. Aborting `signal` withdraws the
	 * wait (the promise then never settles), for a change that was refused and won't come. */
	async relationChange(id: string, signal?: AbortSignal): Promise<void> {
		const arr = this.relChangeUpdateMap.get(id) || [];
		const {promise, resolve} = Promise.withResolvers<void>();
		arr.push(resolve);
		this.relChangeUpdateMap.set(id, arr);
		signal?.addEventListener(
			"abort",
			() => {
				const waiting = this.relChangeUpdateMap.get(id);
				if (!waiting) return;
				const left = waiting.filter((r) => r !== resolve);
				if (left.length) this.relChangeUpdateMap.set(id, left);
				else this.relChangeUpdateMap.delete(id);
			},
			{once: true},
		);
		return promise;
	}
	conectionChange = () => {};
	async handleEvent(temp: wsjson, ws?: WebSocket) {
		// A frame from a socket the session already replaced must not act on the live one.
		const stale = ws !== undefined && this.ws !== ws;
		// Discord-shaped frames (op 11 among them) can carry `d: null`.
		if (temp.d?._trace) this.handleTrace(temp.d._trace);
		if (getDeveloperSettings().gatewayLogging) console.debug(temp);
		if (temp.s) this.lastSequence = temp.s;
		if (temp.op === 9 && !stale && this.ws) {
			// The session can't be resumed: the reconnect identifies afresh. Reset backoff only
			// when a RESUME was refused so repeated op 9 on IDENTIFY backs off instead of
			// spinning at 3 s; mark the close so server-initiated 4006 takes the same backoff path
			// as our own 4041 close (TASK-67 G7).
			const hadSession = Boolean(this.session_id && this.resume_gateway_url);
			this.resume_gateway_url = undefined;
			this.session_id = undefined;
			if (hadSession) this.errorBackoff = 0;
			this.invalidSessionClose = true;
			this.ws.close(4041);
		}
		if (temp.op == 0) {
			switch (temp.t) {
				case "THREAD_MEMBERS_UPDATE": {
					const channel = this.channelids.get(temp.d.id);
					if (!channel) return;
					if (temp.d.added_members) {
						for (const memb of temp.d.added_members) {
							if (memb.user_id === this.user.id) {
								channel.member = memb;
								channel.parent?.createguildHTML();
							} else {
								//TODO store these somewhere
							}
						}
					}
					if (temp.d.removed_member_ids) {
						for (const id of temp.d.removed_member_ids) {
							if (id === this.user.id) {
								channel.member = undefined;
								channel.parent?.createguildHTML();
							} else {
								//TODO unstore these somewhere
							}
						}
					}
					break;
				}
				case "INTERACTION_FAILURE":
				case "INTERACTION_CREATE":
				case "INTERACTION_SUCCESS":
					const m = this.interNonceMap.get(temp.d.nonce);
					if (m) {
						//Punt the events off to the message class
						m.interactionEvents(temp);
					} else if (this.commandChannels.has(temp.d.nonce)) {
						const channel = this.commandChannels.get(temp.d.nonce);
						const applicationId = this.commandApplications.get(temp.d.nonce);
						if (temp.t === "INTERACTION_FAILURE" && applicationId && channel) {
							const label =
								this.commandNonceLabels.get(temp.d.nonce) ??
								this.interactionIdLabels.get(temp.d.id);
							this.commandNonceLabels.delete(temp.d.nonce);
							this.commandApplications.delete(temp.d.nonce);
							// As on Discord, the failure stays in the channel as a message from the bot; the
							// composer line says it only if that message can't be built (the bot unresolvable).
							showCommandStatus(temp, false);
							channel
								.addCommandFailure({
									applicationId,
									label,
									interactionId: temp.d.id,
									text: commandFailureText(temp),
								})
								.catch(() =>
									showCommandStatus(temp, !!this.channelfocus && channel === this.channelfocus),
								);
						} else {
							// A slash command's progress, shown while its channel is on screen.
							showCommandStatus(temp, !!this.channelfocus && channel === this.channelfocus);
							// The echo carries the interaction id: the reply message's "used
							// /command" line can find this run's label.
							const label = this.commandNonceLabels.get(temp.d.nonce);
							if (label && temp.d.id) {
								this.interactionIdLabels.set(temp.d.id, label);
								this.commandNonceLabels.delete(temp.d.nonce);
								// Replies render near their command; a long session keeps only the
								// most recent labels (a Map iterates oldest first).
								if (this.interactionIdLabels.size > 200) {
									const oldest = this.interactionIdLabels.keys().next().value;
									if (oldest !== undefined) this.interactionIdLabels.delete(oldest);
								}
							}
						}
					}
					break;
				case "APPLICATION_COMMAND_AUTOCOMPLETE_RESPONSE": {
					// A slash-command autocomplete's answer, relayed to the invoking session only.
					// It never touches the command-status machinery; an unknown (timed-out or
					// superseded) nonce drops silently. The nonce is validated as our own shape
					// (a numeric string) before the lookup — the pending entries are ours alone,
					// so a malformed relay must neither probe the map nor reach a junk callee,
					// and its choices are taken only when they are an array (dropping malformed
					// elements).
					const choices = Array.isArray(temp.d.choices)
						? temp.d.choices.filter(
								(c) =>
									c &&
									typeof c === "object" &&
									typeof c.name === "string" &&
									(typeof c.value === "string" ||
										(typeof c.value === "number" && Number.isFinite(c.value))),
							)
						: [];
					const nonce = temp.d.nonce;
					if (typeof nonce === "string" && /^\d{1,10}$/.test(nonce)) {
						const resolve = this.autocompleteNonces.get(nonce);
						if (resolve) {
							this.autocompleteNonces.delete(nonce);
							resolve(choices);
						}
					}
					break;
				}
				case "INTERACTION_MODAL_CREATE": {
					if (!temp.d.nonce || !this.interactionNonces.has(temp.d.nonce)) break;
					// The nonce names the interaction that opened it: a component's message, or none for
					// a slash command. The submit must name the same message.
					const opener = this.interNonceMap.get(temp.d.nonce);
					const channel = this.channelids.get(temp.d.channel_id);
					const guildId = channel?.guild.id;
					new InteractionModal(temp.d, {
						api: this.info.api,
						headers: this.headers,
						sessionId: this.session_id,
						guildId: guildId && guildId !== "@me" ? guildId : undefined,
						openerMessageId: opener?.id,
						markdownOwner: channel ?? this,
						// The opener message shows the submit's progress and any failure.
						trackSubmit: (nonce) => {
							if (opener) this.registerInterNonce(nonce, opener);
							else this.registerCommandNonce(nonce, channel);
						},
						forgetSubmit: (nonce) => {
							this.interNonceMap.delete(nonce);
							this.forgetCommandNonce(nonce);
						},
					}).show();
					break;
				}
				case "MESSAGE_CREATE":
					if (this.initialized) {
						this.messageCreate(temp);
					}
					break;
				case "USER_NOTE_UPDATE": {
					const u = this.userMap.get(temp.d.id);
					if (u) u.note = temp.d.note;
					break;
				}
				case "USER_CONNECTIONS_UPDATE": {
					this.conectionChange();
					break;
				}
				case "MESSAGE_POLL_VOTE_ADD":
				case "MESSAGE_POLL_VOTE_REMOVE": {
					const m = this.messages.get(temp.d.message_id);
					m?.pollUpdate(temp);
					const f = this.pollUpdateSubMap.get(temp.d.message_id);
					f?.(temp);
					break;
				}
				case "MESSAGE_DELETE": {
					temp.d.guild_id ??= "@me";
					const channel = this.channelids.get(temp.d.channel_id);
					if (!channel) break;
					this.invalidateInboxPreview(channel);
					const message = channel.messages.get(temp.d.id);
					if (!message) break;
					message.deleteEvent();
					break;
				}
				case "MESSAGE_DELETE_BULK": {
					const channel = this.channelids.get(temp.d.channel_id);
					if (!channel) break;
					this.invalidateInboxPreview(channel);
					for (const id of temp.d.ids) channel.messages.get(id)?.deleteEvent();
					break;
				}
				case "READY": {
					if (stale) break;
					const readyWork = this.gottenReady(temp as readyjson);
					this.readyInFlight = readyWork;
					try {
						await readyWork;
					} finally {
						if (this.readyInFlight === readyWork) this.readyInFlight = undefined;
					}
					break;
				}
				case "RESUMED":
					if (stale) break;
					// A good connection again, so the next drop may resume too; member lookups the
					// dropped socket abandoned go out on this one.
					this.errorBackoff = 0;
					this.fastRetryAfterGood = false;
					this.getmembers();
					// A status picked while the socket was down goes out now.
					if (this.userinfo.status) this.announceStatus(this.userinfo.status);
					if (!this.swapped) {
						void this.recoveryBanner.refresh();
					}
					break;
				case "MFA_RECOVERY_UPDATE":
					if (this.initialized) {
						this.recoveryBanner.apply(temp.d);
					}
					break;
				case "MESSAGE_UPDATE": {
					temp.d.guild_id ??= "@me";
					const channel = this.channelids.get(temp.d.channel_id);
					if (!channel) break;
					this.invalidateInboxPreview(channel);
					const message = channel.messages.get(temp.d.id);
					if (!message) break;
					message.giveData(temp.d);
					break;
				}
				case "TYPING_START":
					if (this.initialized) {
						this.typingStart(temp);
					}
					break;
				case "USER_UPDATE":
					if (this.initialized) {
						if (temp.d.id === this.user.id) {
							if (typeof temp.d.mfa_enabled === "boolean") {
								this.mfa_enabled = temp.d.mfa_enabled;
							}
							if (!this.swapped) {
								this.verifyEmailScreenState?.applyUserUpdate(
									temp.d as {verified?: boolean; email?: string | null},
								);
							}
						}
						const users = this.userMap.get(temp.d.id);
						if (users) {
							users.userupdate(temp.d);
						}
					}
					break;
				case "CHANNEL_PINS_UPDATE":
					temp.d.guild_id ??= "@me";
					const channel = this.channelids.get(temp.d.channel_id);
					if (!channel) break;
					delete channel.pinnedMessages;
					channel.lastpin = new Date() + "";
					// Another channel's pin shows when that one is opened.
					if (channel === this.channelfocus) Channel.markPins(true);
					break;
				case "CHANNEL_UPDATE":
					if (this.initialized) {
						this.updateChannel(temp.d);
					}
					break;
				case "CHANNEL_CREATE":
				case "THREAD_CREATE":
					if (this.initialized) {
						this.createChannel(temp.d);
					}
					break;
				case "THREAD_DELETE":
				case "CHANNEL_DELETE":
					if (this.initialized) {
						this.delChannel(temp.d);
					}
					break;
				case "THREAD_LIST_SYNC":
					if (this.initialized) {
						this.syncThreadList(temp.d);
					}
					break;
				case "GUILD_DELETE": {
					this.giveUpMemberLookups(temp.d.id);
					const guildy = this.guildids.get(temp.d.id);
					if (guildy) {
						this.guildids.delete(temp.d.id);
						this.guilds.splice(this.guilds.indexOf(guildy), 1);
						guildy.html.remove();
						// Its channels and threads go too (a forward must not offer them), and it leaves
						// the server order (a later reorder would save its id into a folder).
						for (const [id, channel] of this.channelids) {
							if (channel.guild === guildy) this.channelids.delete(id);
						}
						const servers = document.getElementById("servers");
						this.guildOrder = this.guildOrder.filter((entry) => {
							if (entry === guildy) return false;
							if (entry instanceof Guild) return true;
							entry.guilds = entry.guilds.filter((g) => g !== guildy);
							if (entry.guilds.length) return true;
							// A folder it leaves empty goes, as one emptied by a drag does.
							for (const html of Array.from(servers?.children ?? [])) {
								if (this.dragMap.get(html as HTMLElement) === entry) html.remove();
							}
							return false;
						});
						if (guildy === this.lookingguild) {
							this.guildids.get("@me")?.loadGuild();
							this.guildids.get("@me")?.loadChannel();
						}
					}
					break;
				}
				case "GUILD_UPDATE": {
					const guildy = this.guildids.get(temp.d.id);
					if (guildy) {
						guildy.update(temp.d);
					}
					break;
				}
				case "GUILD_CREATE":
					(async () => {
						const guildy = new Guild(temp.d, this, this.user);
						this.guilds.push(guildy);
						this.guildids.set(guildy.id, guildy);
						this.guildOrder.push(guildy);
						const divy = this.makeGuildIcon(guildy);
						// A frame queued behind READY lands before the pillar exists: buildservers
						// then builds this guild's icon from this.guilds, so nothing to mount yet.
						document.getElementById("bottomseparator")?.before(divy);
						guildy.message_notifications = guildy.properties.default_message_notifications;
						guildy.showWelcome();
						this.guildArrived(guildy.id);
					})();
					break;
				case "MESSAGE_REACTION_ADD":
					{
						temp.d.guild_id ??= "@me";
						const guild = this.guildids.get(temp.d.guild_id);
						if (!guild) break;
						const channel = this.channelids.get(temp.d.channel_id);
						if (!channel) break;
						const message = channel.messages.get(temp.d.message_id);
						if (!message) break;
						let thing: Member | {id: string};
						if (temp.d.member) {
							thing = (await Member.new(temp.d.member, guild)) as Member;
						} else {
							thing = {id: temp.d.user_id};
						}
						message.reactionAdd(temp.d.emoji, thing);
					}
					break;
				case "MESSAGE_REACTION_REMOVE":
					{
						temp.d.guild_id ??= "@me";
						const channel = this.channelids.get(temp.d.channel_id);
						if (!channel) break;

						const message = channel.messages.get(temp.d.message_id);
						if (!message) break;

						message.reactionRemove(temp.d.emoji, temp.d.user_id);
					}
					break;
				case "MESSAGE_REACTION_REMOVE_ALL":
					{
						temp.d.guild_id ??= "@me";
						const channel = this.channelids.get(temp.d.channel_id);
						if (!channel) break;
						const message = channel.messages.get(temp.d.message_id);
						if (!message) break;
						message.reactionRemoveAll();
					}
					break;
				case "MESSAGE_REACTION_REMOVE_EMOJI":
					{
						temp.d.guild_id ??= "@me";
						const channel = this.channelids.get(temp.d.channel_id);
						if (!channel) break;
						const message = channel.messages.get(temp.d.message_id);
						if (!message) break;
						message.reactionRemoveEmoji(temp.d.emoji);
					}
					break;
				case "GUILD_MEMBERS_CHUNK":
					this.gotChunk(temp.d);
					break;
				case "GUILD_MEMBER_LIST_UPDATE": {
					this.memberListUpdate(temp);
					break;
				}
				case "READY_SUPPLEMENTAL":
					{
						temp.d.guilds.forEach((_) =>
							_.voice_states.forEach((status) => {
								if (this.voiceFactory && status.channel_id) {
									this.voiceFactory.voiceStateUpdate(status);
								}
							}),
						);
						this.readysup = temp.d.guilds.length !== 0;
						// Friends' presences come only here, not as PRESENCE_UPDATEs: without them every
						// friend reads offline until their status next changes. The server sends the
						// user object, Discord a user_id.
						let friendUpdated = false;
						for (const presence of temp.d.merged_presences?.friends ?? []) {
							const id = presence.user?.id ?? presence.user_id;
							if (!id) continue;
							this.presences.set(id, presence);
							const user = this.userMap.get(id);
							if (user) {
								user.setstatus(presence.status);
								if (this.inrelation?.has(user)) friendUpdated = true;
							}
						}
						if (friendUpdated) this.relationshipsUpdate();
					}
					break;
				case "VOICE_STATE_UPDATE":
					if (this.user.id === temp.d.user_id) {
						this.mute = temp.d.self_mute;
						this.updateMic(false);
					}
					if (this.voiceFactory) {
						this.voiceFactory.voiceStateUpdate(temp.d);
					}

					break;
				case "STREAM_SERVER_UPDATE": {
					if (this.voiceFactory) {
						this.voiceFactory.streamServerUpdate(temp);
					}
					break;
				}
				case "STREAM_CREATE": {
					if (this.voiceFactory) {
						this.voiceFactory.streamCreate(temp);
					}
					break;
				}
				case "VOICE_SERVER_UPDATE":
					if (this.voiceFactory) {
						this.voiceFactory.voiceServerUpdate(temp);
					}
					break;
				case "GUILD_ROLE_CREATE": {
					const guild = this.guildids.get(temp.d.guild_id);
					if (!guild) break;
					guild.newRole(temp.d.role);
					break;
				}
				case "GUILD_ROLE_UPDATE": {
					const guild = this.guildids.get(temp.d.guild_id);
					if (!guild) break;
					guild.updateRole(temp.d.role);
					break;
				}
				case "GUILD_ROLE_DELETE": {
					const guild = this.guildids.get(temp.d.guild_id);
					if (!guild) break;
					guild.deleteRole(temp.d.role_id);
					break;
				}
				case "GUILD_MEMBER_UPDATE": {
					const guild = this.guildids.get(temp.d.guild_id);
					if (!guild) break;
					guild.memberupdate(temp.d);
					break;
				}
				case "RELATIONSHIP_UPDATE":
				case "RELATIONSHIP_ADD": {
					(async () => {
						const user =
							"user" in temp.d && temp.d.user
								? new User(temp.d.user, this)
								: await this.getUser(temp.d.id);
						user.handleRelationship(temp.d);
						this.relationshipsUpdate();
						const me = this.guildids.get("@me");
						if (!me) return;
						me.unreads();
						const arr = this.relChangeUpdateMap.get(user.id);
						if (arr) {
							arr.forEach((_) => _());
							this.relChangeUpdateMap.delete(user.id);
						}
					})();
					break;
				}
				case "RELATIONSHIP_REMOVE": {
					const user = this.userMap.get(temp.d.id);
					if (!user) return;
					user.removeRelation();
					this.relationshipsUpdate();
					const arr = this.relChangeUpdateMap.get(user.id);
					if (arr) {
						arr.forEach((_) => _());
						this.relChangeUpdateMap.delete(user.id);
					}
					break;
				}
				case "PRESENCE_UPDATE": {
					if (temp.d.user) {
						const user = new User(temp.d.user, this);
						this.presences.set(temp.d.user.id, temp.d);
						user.setstatus(temp.d.status);
						if (user === this.user) this.loaduser();
						if (this.inrelation?.has(user)) this.relationshipsUpdate();
					}
					break;
				}
				case "GUILD_MEMBER_ADD": {
					const guild = this.guildids.get(temp.d.guild_id);
					if (!guild) break;
					Member.new(temp.d, guild);
					break;
				}
				case "GUILD_MEMBER_REMOVE": {
					const guild = this.guildids.get(temp.d.guild_id);
					if (!guild) break;
					const user = new User(temp.d.user, this);
					const member = user.members.get(guild);
					if (!(member instanceof Member)) break;
					member.remove();
					break;
				}
				case "GUILD_EMOJIS_UPDATE": {
					const guild = this.guildids.get(temp.d.guild_id);
					if (!guild) break;
					guild.emojis = temp.d.emojis;
					guild.onEmojiUpdate(guild.emojis);
					break;
				}
				case "GUILD_STICKERS_UPDATE": {
					const guild = this.guildids.get(temp.d.guild_id);
					if (!guild) break;
					guild.stickers = temp.d.stickers.map((_) => new Sticker(_, guild));
					guild.onStickerUpdate(guild.stickers);
					break;
				}
				case "CHANNEL_RECIPIENT_REMOVE": {
					const guild = this.guildids.get("@me") as Direct;
					const channel = guild.channels.find(({id}) => id == temp.d.channel_id) as Group;
					if (!channel) break;
					channel.removeRec(new User(temp.d.user, this));
					break;
				}
				case "CHANNEL_RECIPIENT_ADD": {
					const guild = this.guildids.get("@me") as Direct;
					const channel = guild.channels.find(({id}) => id == temp.d.channel_id) as Group;
					if (!channel) break;
					channel.addRec(new User(temp.d.user, this));
					break;
				}
				case "MESSAGE_ACK": {
					const channel = this.channelByID(temp.d.channel_id);
					if (!channel) break;
					channel.lastreadmessageid = temp.d.message_id;
					channel.mentions = 0;
					channel.unreads();
					channel.guild.unreads();
					break;
				}

				default: {
					//@ts-expect-error
					console.warn("Unhandled case " + temp.t, temp);
				}
			}
			this.generateFavicon();
			this.refreshInboxBadge();
			this.refreshInboxMenu();
		} else if (temp.op === 10) {
			if (!this.ws || stale) return;
			// Bound server-supplied heartbeat intervals to [5s, 2min] with Discord's 41.25s
			// fallback for missing or non-positive values; both the beat timer and watchdog
			// deadline read this value.
			const interval = heartbeatInterval(temp.d?.heartbeat_interval, 41250);
			// Heartbeats keep their OWN schedule. The old chain sent the next beat only from
			// inside an ACK handler — no ACK, no further beats, and a half-open socket (a
			// bounced server whose close never reached the client) read as healthy forever.
			// The first beat is a plain op 1; the scheduled ones are op-40 QoS beats, which
			// the server treats as heartbeats and also records the foregrounded state from.
			this.stopHeartbeat();
			this.heartbeatTimer = setInterval(() => {
				if (!this.ws) {
					this.stopHeartbeat();
					return;
				}
				const reasons = this.generateReasons();
				this.ws.send(
					JSON.stringify({
						op: 40,
						d: {seq: this.lastSequence, qos: {ver: 27, active: !!reasons.length, reasons}},
					}),
				);
			}, interval);
			this.ws.send(JSON.stringify({op: 1, d: this.lastSequence}));
			// The watchdog converts silence into a close event the reconnect path handles:
			// two heartbeat intervals (30s floor) with no frame means the server is gone.
			this.watchdogTimer = setInterval(
				() => {
					const ws = this.ws;
					if (ws && Date.now() - this.lastFrameAt > Math.max(interval * 2, 30_000)) {
						ws.close(4000);
						this.socketClosed(ws, 4000); // reconnect NOW; the guard ignores the browser's late event
					}
				},
				Math.max(interval, 5_000),
			);
		} else if (temp.op === 11) {
			// An ACK only marks the connection good. Sending a beat from here would start a
			// second chain beside the interval — one more per interval, since every beat is ACKed.
			if (!stale && this.connectionSucceed === 0) this.connectionSucceed = Date.now();
		} else if (temp.op === 7) {
			// RECONNECT: the server is going away. Closing with a retry code resumes on a new
			// socket; a server that closes first (with 1000) takes the same path.
			if (!stale) this.ws?.close(4000);
		} else {
			console.log("Unhandled case " + temp.d, temp);
		}
	}
	heartbeatTimer: ReturnType<typeof setInterval> | undefined;
	watchdogTimer: ReturnType<typeof setInterval> | undefined;
	/** The live socket's HELLO deadline, armed at connect until op 10 arrives. */
	helloTimer: ReturnType<typeof setTimeout> | undefined;
	/** Last time a frame arrived, whatever it was — the watchdog's silence clock. */
	lastFrameAt = 0;
	/** Clears the heartbeat, watchdog and HELLO-deadline timers (a closing socket owns none). */
	stopHeartbeat() {
		if (this.heartbeatTimer) clearInterval(this.heartbeatTimer);
		if (this.watchdogTimer) clearInterval(this.watchdogTimer);
		if (this.helloTimer) clearTimeout(this.helloTimer);
		this.heartbeatTimer = undefined;
		this.watchdogTimer = undefined;
		this.helloTimer = undefined;
	}
	generateReasons() {
		const reasons: string[] = [];
		if (!document.hidden) reasons.push("foregrounded");
		return reasons;
	}
	setUserAudio(id: string, vol: number) {
		if (!this.perminfo.userAudio) this.perminfo.userAudio = {};
		if (assignableKey(this.perminfo.userAudio, id)) this.perminfo.userAudio[id] = vol;
		const v = this.voiceFactory?.currentVoice;
		if (v) {
			const u = v.uVolMap.get(id);
			if (u) u.volume = vol / 100;
		}
	}
	getUserAudio(id: string) {
		if (!this.perminfo.userAudio) this.perminfo.userAudio = {};
		if (!assignableKey(this.perminfo.userAudio, id)) return 100;

		return (this.perminfo.userAudio[id] as number) ?? 100;
	}
	get currentVoice() {
		return this.voiceFactory?.currentVoice;
	}
	async getAudioDeviceList() {
		return (await navigator.mediaDevices.enumerateDevices()).filter(
			(dev) => dev.kind === "audioinput",
		);
	}
	async setNewDefualtDevice(id: string) {
		const devices = await this.getAudioDeviceList();
		const d = devices.find((_) => _.deviceId === id);
		if (!d) return;
		const device = await navigator.mediaDevices.getUserMedia({
			audio: {
				deviceId: {exact: d.deviceId},
			},
		});
		if (!device) return;
		await this.giveCallMic(device);
		this.perminfo.localuser ??= {};
		this.perminfo.localuser.defaultAudio = id;
	}
	async useSystemDefaultMic() {
		this.perminfo.localuser ??= {};
		delete this.perminfo.localuser.defaultAudio;
		if (!this.currentVoice) return;
		const device = await navigator.mediaDevices.getUserMedia({audio: true});
		if (device) await this.giveCallMic(device);
	}
	/** Hands a microphone just opened to the call, or stops it when there is none: the call can be
	 * gone by the time the permission prompt is answered. */
	private async giveCallMic(device: MediaStream) {
		const voice = this.currentVoice;
		if (voice) await voice.giveMicTrack(device);
		else device.getTracks().forEach((track) => track.stop());
	}
	getDefaultAudio() {
		return this.perminfo.localuser?.defaultAudio || "default";
	}
	async joinVoice(channel: Channel) {
		if (!this.isFeatureEnabled("voice_enabled")) return;
		if (!this.voiceFactory) return;
		if (!this.ws) return;
		const v = this.voiceFactory.joinVoice(channel.id, channel.guild.id, this.mute);
		if (this.perminfo.localuser.defaultAudio) {
			const devices = await this.getAudioDeviceList();
			const d = devices.find((_) => _.deviceId === this.perminfo.localuser.defaultAudio);
			if (d) {
				navigator.mediaDevices
					.getUserMedia({
						audio: {
							deviceId: {exact: d.deviceId},
						},
					})
					.then((_) => v.giveMicTrack(_));
				return;
			}
		}
		const d = await navigator.mediaDevices.getUserMedia({video: false, audio: true});
		this.perminfo.localuser.defaultAudio = d.getAudioTracks()[0]?.id;
		v.giveMicTrack(d);
		return undefined;
	}
	regenVoiceIcons = () => {};
	changeVCStatus(status: voiceStatusStr, channel: Channel) {
		const statuselm = document.getElementById("VoiceStatus");
		const VoiceGuild = document.getElementById("VoiceGuild");
		const VoiceButtons = document.getElementById("VoiceButtons");
		if (!statuselm || !VoiceGuild || !VoiceButtons) throw new Error("Missing status element");

		const clear = () => {
			statuselm.textContent = "";
			VoiceGuild.textContent = "";
			VoiceGuild.onclick = null;
			actAsButton(VoiceGuild, false);
			VoiceButtons.innerHTML = "";
		};
		if (!this.isFeatureEnabled("voice_enabled")) {
			clear();
			return;
		}

		statuselm.textContent = I18n.Voice.status[status]();
		const guildName = document.createElement("span");
		guildName.textContent = channel.guild.properties.name;
		const channelName = document.createElement("span");
		channelName.textContent = channel.name;
		VoiceGuild.innerHTML = ``;
		VoiceGuild.append(guildName, " / ", channelName);
		actAsButton(VoiceGuild);
		VoiceGuild.onclick = () => {
			void this.showChannel(channel.id).catch(console.error);
		};

		VoiceButtons.innerHTML = "";

		const leave = document.createElement("button");
		leave.type = "button";
		leave.setAttribute("aria-label", I18n.Voice.leave());
		const leaveIcon = document.createElement("span");
		leaveIcon.classList.add("svg-hangup");
		leave.append(leaveIcon);

		leave.onclick = () => {
			channel.voice?.leave();
		};

		const screenShareEnabled = this.isFeatureEnabled("voice_screenShare_enabled");
		let screenShare: HTMLButtonElement | undefined;
		let updateStreamIcon = () => {};
		if (screenShareEnabled) {
			screenShare = document.createElement("button");
			screenShare.type = "button";
			screenShare.setAttribute("aria-label", I18n.Voice.shareScreen());
			const screenShareIcon = document.createElement("span");
			updateStreamIcon = () => {
				const live = Boolean(channel.voice?.isLive());
				screenShareIcon.classList.remove("svg-stopstream", "svg-stream");
				screenShareIcon.classList.add(live ? "svg-stopstream" : "svg-stream");
				screenShare?.setAttribute("aria-pressed", String(live));
			};
			updateStreamIcon();

			screenShare.append(screenShareIcon);

			screenShare.onclick = async () => {
				if (!this.isFeatureEnabled("voice_screenShare_enabled")) return;
				if (channel.voice?.isLive()) {
					channel.voice.stopStream();
				} else {
					const stream = await navigator.mediaDevices.getDisplayMedia();
					await channel.voice?.createLive(stream);
				}
				updateStreamIcon();
			};
		}

		const video = document.createElement("button");
		video.type = "button";
		video.setAttribute("aria-label", I18n.Voice.camera());
		const videoIcon = document.createElement("span");
		const updateVideoIconIcon = () => {
			const on = Boolean(this.voiceFactory?.video);
			videoIcon.classList.remove("svg-novideo", "svg-video");
			videoIcon.classList.add(on ? "svg-video" : "svg-novideo");
			video.setAttribute("aria-pressed", String(on));
		};
		updateVideoIconIcon();

		video.append(videoIcon);

		video.onclick = async () => {
			if (this.voiceFactory?.video) {
				channel.voice?.stopVideo();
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
				channel.voice?.startVideo(cam);
			}
			updateVideoIconIcon();
		};

		this.regenVoiceIcons = () => {
			updateStreamIcon();
			updateVideoIconIcon();
		};
		if (screenShare) {
			VoiceButtons.append(leave, video, screenShare);
		} else {
			VoiceButtons.append(leave, video);
		}

		const conSet = new Set(["notconnected"]);
		if (conSet.has(status)) {
			setTimeout(() => {
				if (statuselm.textContent === I18n.Voice.status[status]()) {
					clear();
				}
			}, 2000);
		} else if (status === "left") {
			clear();
		}
	}
	handleVoice() {
		if (this.voiceFactory) {
			this.voiceFactory.onJoin = (voice) => {
				voice.onSatusChange = (status) => {
					let channel: Channel | undefined = undefined;
					for (const guild of this.guilds) {
						channel ||= guild.channels.find((_) => _.voice === voice);
					}
					if (channel) this.changeVCStatus(status, channel);
					else console.error("Uh, no channel found?");
				};
			};
		}
	}

	updateChannel(json: channeljson): void {
		const guild =
			(json.guild_id ? this.guildids.get(json.guild_id) : this.channelids.get(json.id)?.guild) ??
			this.guildids.get("@me");
		if (guild) {
			guild.updateChannel(json);
			// Skip @me: Group.updateChannel updates DM rows in place, so there's no need to build
			// the DM list again.
			if (guild.id !== "@me") guild.redrawChannelList();
			this.channelids.get(json.id)?.parent?.postsChanged?.();
		}
	}
	createChannel(json: channeljson): undefined | Channel {
		const c = this.channelids.get(json.id);
		if (c) {
			c.updateChannel(json);
			if (c.guild && c.guild.id !== "@me") c.guild.redrawChannelList();
			c.parent?.postsChanged?.();
			return c;
		}
		json.guild_id ??= "@me";
		const guild = this.guildids.get(json.guild_id);
		if (!guild) return;
		if (guild.channels.find((_) => _.id === json.id)) return;
		// Late: this forum post was deleted already.
		if (this.channelids.get(json.parent_id ?? "")?.wasDeleted(json.id)) return;
		const channel = guild.createChannelpac(json);
		guild.redrawChannelList();
		channel.parent?.postsChanged?.();
		if (channel.id === this.gotoid) {
			guild.loadGuild();
			guild.loadChannel(channel.id).then(() => {
				this.gotoRes();
				this.gotoRes = () => {};
				this.gotoid = undefined;
			});
		}
		return channel; // Add this line to return the 'channel' variable
	}
	syncThreadList(data: {
		guild_id: string;
		channel_ids?: string[];
		threads: channeljson[];
		members: threadMember[];
	}): void {
		const guild = this.guildids.get(data.guild_id);
		if (!guild) return;
		const threads = Array.isArray(data.threads) ? data.threads : [];
		const members = Array.isArray(data.members) ? data.members : [];
		const channelIdSet = Array.isArray(data.channel_ids) ? new Set(data.channel_ids) : undefined;
		const incomingIds = new Set<string>();
		for (const t of threads) {
			if (
				typeof t?.id === "string" &&
				(!t.guild_id || t.guild_id === guild.id) &&
				Channel.isThreadType(t.type)
			) {
				incomingIds.add(t.id);
			}
		}

		// 1. Drop unarchived threads under the synced channels that are absent from `threads`
		// (deleted or no longer visible). Keep archived threads, and detach without recording
		// forum tombstones so they can reappear if visibility returns.
		const toDrop: Channel[] = [];
		let focusedDropped = false;
		for (const ch of this.channelids.values()) {
			if (ch.guild !== guild || !ch.isThread() || ch.threadData?.archived) continue;
			if (channelIdSet && (!ch.parent_id || !channelIdSet.has(ch.parent_id))) continue;
			if (incomingIds.has(ch.id)) continue;
			if (this.channelfocus === ch) focusedDropped = true;
			toDrop.push(ch);
		}
		const touchedParents = guild.detachChannels(toDrop);

		// 2. Index this user's own memberships from `members`.
		const ownMembers = new Map<string, threadMember>();
		for (const m of members) {
			if (!m || typeof m.id !== "string") continue;
			if (m.user_id !== undefined && m.user_id !== this.user?.id) continue;
			ownMembers.set(m.id, m);
		}

		// 3. Create or update each synced thread, then apply this user's membership.
		const handledIds = new Set<string>();
		let syncedAny = false;
		for (const raw of threads) {
			if (!raw || typeof raw.id !== "string") continue;
			if (raw.guild_id && raw.guild_id !== guild.id) continue;
			if (!Channel.isThreadType(raw.type)) continue;
			const threadData: channeljson = raw.guild_id ? raw : {...raw, guild_id: guild.id};
			let ch = this.channelids.get(threadData.id);
			if (ch) {
				if (ch.guild !== guild || !ch.isThread()) continue;
				const oldParent = ch.parent;
				guild.updateChannel(threadData);
				if (oldParent) touchedParents.add(oldParent);
			} else {
				const parent: Channel | undefined = threadData.parent_id
					? this.channelids.get(threadData.parent_id)
					: undefined;
				if (parent && parent.guild !== guild) continue;
				if (parent?.wasDeleted(threadData.id)) continue;
				ch = guild.createChannelpac(threadData, {fromSync: true});
			}
			const embedded =
				threadData.member &&
				(threadData.member.user_id === undefined || threadData.member.user_id === this.user?.id)
					? threadData.member
					: undefined;
			ch.member = ownMembers.get(ch.id) ?? embedded;
			if (ch.parent) touchedParents.add(ch.parent);
			handledIds.add(ch.id);
			syncedAny = true;
		}

		// Apply any remaining own memberships for archived/already-known threads in this guild.
		for (const [id, m] of ownMembers) {
			if (handledIds.has(id)) continue;
			const ch = this.channelids.get(id);
			if (ch && ch.guild === guild && ch.isThread()) {
				ch.member = m;
				if (ch.parent) touchedParents.add(ch.parent);
				syncedAny = true;
			}
		}

		for (const parent of touchedParents) parent.postsChanged?.();
		if (toDrop.length > 0 || syncedAny) {
			guild.redrawChannelList();
		}
		if (focusedDropped && guild === this.lookingguild) {
			guild.loadChannel().catch(console.error);
		}
	}
	listque = false;
	memberListQue() {
		if (this.listque) {
			return;
		}
		this.listque = true;
		setTimeout(async () => {
			try {
				await this.memberListUpdate();
			} catch (e) {
				console.error(e);
			} finally {
				this.listque = false;
			}
		}, 100);
	}
	async memberListUpdate(list: memberlistupdatejson | void) {
		if (this.searching) return;
		const guild = this.lookingguild;
		if (!guild) return;

		const channel = this.channelfocus;
		if (!channel) return;
		if (channel.voice && this.voiceAllowed) {
			const div = document.getElementById("sideDiv") as HTMLDivElement;
			div.textContent = "";
			return;
		}
		if (guild.id === "@me" && channel instanceof Group && channel.type === 1 && channel.users[0]) {
			const div = document.getElementById("sideDiv") as HTMLDivElement;
			div.textContent = "";
			/*div.innerHTML = "";
			const dmUser = channel.users[0];
			void dmUser.buildprofile(-1, -1).then((profile) => {
				if (this.channelfocus !== channel) return;
				div.innerHTML = "";
				profile.classList.add("sideDivProfile");
				div.append(profile);
			});*/
			return;
		}

		if (list) {
			if (list.d.guild_id !== guild.id) {
				return;
			}
			const counts = new Map<string, number>();
			for (const thing of list.d.ops[0].items) {
				if ("member" in thing) {
					if (this.userMap.get(thing.member.id)?.members.has(guild)) continue;
					await Member.new(thing.member, guild);
				} else {
					counts.set(thing.group.id, thing.group.count);
				}
			}
		}

		const elms: Map<Role | "offline" | "online", (Member | User)[]> = new Map([]);
		for (const role of guild.roles) {
			if (role.hoist) {
				elms.set(role, []);
			}
		}
		elms.set("online", []);
		elms.set("offline", []);
		let members = new Set<User | Member>(guild.members);
		if (channel instanceof Group) {
			members = new Set(channel.users);
			members.add(this.user);
		}
		members.forEach((member) => {
			if (member instanceof User) {
				return;
			}
			if (!channel.hasPermission("VIEW_CHANNEL", member)) {
				members.delete(member);
				return;
			}
		});

		for (const [role, list] of elms) {
			members.forEach((member) => {
				const user = member instanceof Member ? member.user : member;
				if (role === "offline") {
					if (user.getStatus() === "offline" || user.getStatus() === "invisible") {
						list.push(member);
						members.delete(member);
					}
					return;
				}
				if (user.getStatus() === "offline" || user.getStatus() === "invisible") {
					return;
				}
				if (member instanceof Member) {
					if (role !== "online" && member.hasRole(role.id)) {
						list.push(member);
						members.delete(member);
					}
				}
			});
			if (!list.length) continue;
			list.sort((a, b) => {
				return a.name.toLowerCase() > b.name.toLowerCase() ? 1 : -1;
			});
		}
		const online = [...members];
		online.sort((a, b) => {
			return a.name.toLowerCase() > b.name.toLowerCase() ? 1 : -1;
		});
		elms.set("online", online);
		this.generateListHTML(elms, channel);
	}
	roleListMap = new WeakMap<
		HTMLDivElement,
		{
			role: Role | "offline" | "online";
			memberListMap: Map<HTMLElement, User>;
		}
	>();
	listGuild?: Guild;
	/** The member list's row for a user. */
	memberRow(userId: string) {
		const rows = document.querySelectorAll<HTMLElement>("#sideDiv .memberListStyle");
		return [...rows].find((row) => row.dataset.user === userId);
	}
	generateListHTML(elms: Map<Role | "offline" | "online", (Member | User)[]>, channel: Channel) {
		const div = document.getElementById("sideDiv") as HTMLDivElement;
		const focused = document.activeElement;
		const focusedUser =
			focused instanceof HTMLElement && div.contains(focused) ? focused.dataset.user : undefined;
		let roleMap = new Map<
			Role | "offline" | "online",
			{elm: HTMLDivElement; memberListMap: Map<HTMLElement, User>}
		>();
		if (channel.guild !== this.listGuild) {
			this.listGuild = channel.guild;
			div.innerHTML = "";
		}
		Array.from(div.children)
			.map((_) => [this.roleListMap.get(_ as HTMLDivElement), _ as HTMLDivElement] as const)
			.forEach(([role, elm]) => {
				if (role && elms.get(role.role)?.length) {
					if (document.contains(elm))
						roleMap.set(role.role, {elm, memberListMap: role.memberListMap});
				} else if (elm) {
					elm.remove();
				}
			});
		// The search panel sets these on the CONTAINER (sideContainDiv, search flow ~5673/5691);
		// clearing them from the list div itself was a no-op, and a latched hideSearchDiv kept
		// the members slide-in selector (`:not(.hideSearchDiv)`) from ever matching.
		const container = document.getElementById("sideContainDiv");
		container?.classList.remove("searchDiv");
		container?.classList.remove("hideSearchDiv");
		let lastDiv: HTMLDivElement | void = undefined;
		for (const [role, list] of elms) {
			if (!list.length) continue;

			let category: HTMLDivElement;
			let memberMap: Map<HTMLElement, User>;
			const getF = roleMap.get(role);
			roleMap.delete(role);
			if (getF) {
				category = getF.elm;
				memberMap = getF.memberListMap;
				if (lastDiv) {
					const nextElm = lastDiv.nextElementSibling as HTMLElement | null;
					if (nextElm !== category) {
						lastDiv.after(category);
					}
				} else {
					const first = div.firstElementChild;
					if (first !== category) {
						div.prepend(category);
					}
				}
			} else {
				category = document.createElement("div");
				category.classList.add("memberList");
				let title = document.createElement("h3");
				if (role === "offline") {
					title.textContent = I18n.user.offline();
					category.classList.add("offline");
				} else if (role === "online") {
					title.textContent = I18n.user.online();
				} else {
					title.textContent = role.name;
				}
				category.append(title);
				const membershtml = document.createElement("div");
				membershtml.classList.add("flexttb");
				category.append(membershtml);
				memberMap = new Map();
				if (lastDiv) {
					lastDiv.after(category);
				} else {
					div.prepend(category);
				}
				this.roleListMap.set(category, {
					role,
					memberListMap: memberMap,
				});
			}
			lastDiv = category;
			const membershtml = category.getElementsByTagName("div")[0];
			const cur = new Set(
				list.map((member) => {
					return member instanceof Member ? member.user : member;
				}),
			);
			const userToHTMLMap = new Map<User, HTMLElement>();
			Array.from(membershtml.children)
				.map((_) => [_ as HTMLElement, memberMap.get(_ as HTMLElement)] as const)
				.forEach(([elm, memb]) => {
					if (!memb || !cur.has(memb)) {
						memberMap.delete(elm);
						elm.remove();
					} else {
						userToHTMLMap.set(memb, elm);
					}
				});
			const makeMemberDiv = (user: User, member: Member | User) => {
				user.localstatusUpdate = () => {
					this.memberListQue();
				};
				const memberdiv = document.createElement("div");
				memberMap.set(memberdiv, user);
				const pfp = user.buildstatuspfp(channel);
				const username = document.createElement("span");
				username.classList.add("ellipsis");
				username.textContent = member.name;
				member.subName(username);
				if (user.bot) {
					const bot = document.createElement("span");
					bot.classList.add("bot");
					bot.textContent = I18n.bot();
					username.appendChild(bot);
				}

				memberdiv.append(pfp, username);
				if (channel instanceof Group) {
					Group.groupMenu.bindContextmenu(memberdiv, channel, user);
					this.syncOwnerCrown(channel, user, memberdiv);
				}
				member.bind(username);
				user.bind(memberdiv, member instanceof Member ? member.guild : undefined, false);

				memberdiv.classList.add("flexltr", "liststyle", "memberListStyle");
				memberdiv.dataset.user = user.id;
				actAsButton(memberdiv);
				return memberdiv;
			};

			let lastElm: void | HTMLElement = void 0;
			for (const member of list) {
				const user = member instanceof Member ? member.user : member;
				let elm = userToHTMLMap.get(user);
				// A reused row keeps the crown its first render gave it, but group-DM ownership
				// moves without the row being rebuilt (CHANNEL_UPDATE, owner leave).
				if (elm && channel instanceof Group) {
					this.syncOwnerCrown(channel, user, elm);
				}
				if (!elm) {
					elm = makeMemberDiv(user, member);
					if (!lastElm) {
						membershtml.append(elm);
					} else {
						lastElm.after(elm);
					}
				} else if (lastElm) {
					//@ts-expect-error TS Bug, let me know when it's fixed :3
					// https://github.com/microsoft/TypeScript/issues/62872
					const nextElm = lastElm.nextElementSibling;
					if (nextElm !== elm) {
						lastElm.after(elm);
					}
				} else {
					const first = membershtml.firstElementChild;
					if (first !== elm) {
						membershtml.prepend(elm);
					}
				}

				lastElm = elm;
			}
		}
		// A row that moves drops the focus.
		if (focusedUser && document.activeElement !== focused)
			this.memberRow(focusedUser)?.focus({preventScroll: true});
	}
	/** The owner crown tracks `owner_id` exactly as the channel carries it: group-DM ownership
	 * moves to the lowest remaining recipient when the owner leaves, and the row that gains or
	 * loses it is reused, not rebuilt. */
	syncOwnerCrown(channel: Group, user: User, row: HTMLElement): void {
		const crowned = row.querySelector(".svg-crown");
		if (channel.owner_id === user.id) {
			if (!crowned) {
				const crown = document.createElement("span");
				crown.classList.add("svg-crown");
				row.append(crown);
			}
		} else if (crowned) {
			crowned.remove();
		}
	}
	emojiPicker(x: number, y: number, guildEmojis = true) {
		return Emoji.emojiPicker(x, y, guildEmojis ? this : undefined);
	}
	async getSidePannel() {
		if (this.ws && this.channelfocus) {
			this.memberListQue();
			if (this.channelfocus.guild.id === "@me") {
				return;
			}
			if (!this.channelfocus.visible) return;
			this.ws.send(
				JSON.stringify({
					d: {
						channels: {[this.channelfocus.id]: [[0, 99]]},
						guild_id: this.channelfocus.guild.id,
					},
					op: 14,
				}),
			);
		}
	}
	async goToState(state: [string, string | undefined, string | undefined]) {
		this.clearPendingUrlGuild();
		const [guildid, channelid, messageid] = state;
		if (!channelid) {
			if (guildid === "@me") {
				const dir = this.guildids.get("@me") as Direct;
				dir.loadChannel(null, false);
			}
			return;
		}
		this.goToChannel(channelid, false, messageid);
	}

	gotoid: string | undefined;
	gotoRes = () => {};
	async goToChannel(channelid: string, addstate = true, messageid: undefined | string = undefined) {
		this.clearPendingUrlGuild();
		const channel = this.channelids.get(channelid);
		if (channel) {
			const guild = channel.guild;
			guild.loadGuild();
			await guild.loadChannel(channelid, addstate, messageid);
		} else {
			this.gotoid = channelid;
			return new Promise<void>((res) => (this.gotoRes = res));
		}
	}
	/** Opens a channel someone asked for: the phone layout goes to its chat. */
	showChannel(channelid: string, messageid?: string) {
		return showChatOnOpen(this, channelid, this.goToChannel(channelid, true, messageid));
	}
	delChannel(json: channeljson): void {
		// A DM channel's delete carries no guild_id.
		const guild = this.guildids.get(json.guild_id ?? "@me");
		if (!guild) return;
		const focused = this.channelfocus !== undefined && this.channelfocus.id === json.id;
		guild.delChannel(json);
		if (guild !== this.lookingguild) return;
		// A DM search asks about the open DM alone, so it closes with it.
		if (focused && guild.id === "@me") this.loadGuild(guild.id, true);
		else guild.redrawChannelList();
		// The open channel is gone: on to the guild's default one (the friends list in the DMs).
		if (focused) guild.loadChannel().catch(console.error);
	}
	/** init() re-runs on reconnect retries and session-less re-identifies, re-parsing the
	 * same URL; only the first resolve is a boot landing, and only that may slide the
	 * phone layout's chat open. Reconnect paths reuse this instance, account switch builds a new
	 * Localuser - both keep the intended behavior. Spent when a pass finishes or throws; a
	 * first pass that hangs leaves the landing to the next one. */
	private firstUrlResolve = true;
	private initInFlight = false;
	async init() {
		const landing = Boolean(this.firstUrlResolve);
		const firstReady = this.onFirstReady;
		this.onFirstReady = undefined;
		if (this.swapped) return;
		if (firstReady) {
			try {
				firstReady();
			} catch (e) {
				console.error(e);
			}
		}
		this.initInFlight = true;
		try {
			await this.resolveUrl(landing);
		} finally {
			this.initInFlight = false;
			this.firstUrlResolve = false;
		}
	}
	private async resolveUrl(landing: boolean) {
		this.clearPendingUrlGuild();
		const parts = window.location.pathname.split("/");
		this.buildservers();
		this.generateFavicon();
		const waiting = this.joinedGuild;
		if (waiting) {
			if (Date.now() > waiting.until) {
				this.joinedGuild = undefined;
			} else if (this.guildids.has(waiting.id)) {
				this.joinedGuild = undefined;
				await this.openResolvedGuild(waiting.id, undefined, undefined, landing);
				return;
			} else {
				// Spacebar sends READY with guilds: [] and streams GUILD_CREATE frames.
				// Show @me while waiting without dropping joinedGuild, and re-anchor focus
				// to post-reconnect state so guildArrived() opens it when it lands.
				const fallback = this.loadGuild("@me");
				this.joinedGuild = {
					id: waiting.id,
					until: waiting.until,
					focus: this.channelfocus,
				};
				if (fallback) {
					await fallback.loadChannel(undefined, false);
				}
				if (this.swapped || this.lookingguild !== fallback || this.channelfocus) {
					return;
				}
				if (this.guildids.has(waiting.id) && this.joinedGuild?.id === waiting.id) {
					this.joinedGuild = undefined;
					await this.openResolvedGuild(waiting.id, undefined, undefined, landing);
				}
				return;
			}
		}
		if (parts[1] === "channels") {
			const guildId = parts[2] ?? "";
			const channelId = parts[3] || undefined;
			const messageId = parts[4] || undefined;
			if (guildId && guildId !== "@me" && !this.guildids.has(guildId)) {
				// Spacebar sends READY with guilds: [] and streams guilds in following GUILD_CREATE
				// frames. Show @me without overwriting the URL and finish resolving when the target
				// guild arrives, unless the user navigates elsewhere first.
				const fallback = this.loadGuild("@me");
				if (fallback) {
					await fallback.loadChannel(undefined, false);
				}
				if (this.swapped || this.lookingguild !== fallback || this.channelfocus) {
					return;
				}
				if (this.guildids.has(guildId)) {
					await this.openResolvedGuild(guildId, channelId, messageId, landing);
					return;
				}
				const pending: NonNullable<Localuser["pendingUrlGuild"]> = {
					id: guildId,
					channelId,
					messageId,
					landing,
					until: Date.now() + JOIN_ARRIVAL_WINDOW_MS,
					focus: this.channelfocus,
					looking: this.lookingguild,
				};
				pending.timer = setTimeout(() => {
					if (this.pendingUrlGuild !== pending) return;
					this.clearPendingUrlGuild();
					if (
						!this.swapped &&
						this.lookingguild === pending.looking &&
						this.channelfocus === pending.focus
					) {
						window.history.replaceState(
							["@me", undefined],
							"",
							"/channels/@me" + window.location.hash,
						);
					}
				}, JOIN_ARRIVAL_WINDOW_MS);
				// Clear any timer armed by an interleaved resolveUrl() across the await above.
				this.clearPendingUrlGuild();
				this.pendingUrlGuild = pending;
				return;
			}
			await this.openResolvedGuild(guildId, channelId, messageId, landing);
		}
	}
	private async openResolvedGuild(
		guildId: string,
		channelId: string | undefined,
		messageId: string | undefined,
		landing: boolean,
	) {
		const guild = this.loadGuild(guildId);
		if (!guild) {
			return;
		}
		// The URL's resolution checks permissions, which need the viewer's member — its
		// fetch starts in the Guild constructor and settles after READY. Without this
		// wait every channel reads invisible and a bare guild link parks in noChannel. The
		// list loadGuild just built redraws itself when the member lands (Guild's constructor).
		await guild.memberReady;
		if (this.swapped || this.lookingguild !== guild) {
			return;
		}
		await guild.loadChannel(channelId, true, messageId);
		if (this.swapped || this.lookingguild !== guild) {
			return;
		}
		// loadChannel has focused what it opened - the named channel or thread, or the
		// visible fallback for a bare, unknown or hidden segment. The URL must not
		// re-point that focus: the composer, typing and read-acks all read it.
		// A deep-link landing resolves into a channel with no click to slide the phone layout's
		// chat in, so the composer would stay off canvas: open it here, the same state
		// a channel-list tap produces. Only the first resolve may open:
		// reconnect retries re-run init() on this instance with the URL unchanged, and
		// must not yank the chat open over a drawer the user has closed since.
		if (landing && this.channelfocus) showChat();
	}
	loaduser(): void {
		(document.getElementById("username") as HTMLSpanElement).textContent = this.user.username;
		(document.getElementById("userpfp") as HTMLImageElement).src = this.user.getpfpsrc();
		(document.getElementById("status") as HTMLSpanElement).textContent = this.status;
		// Every loaduser() call marks the end of a (re)connect's loading state; the reconnect
		// retry path re-shows the overlay before this runs, so the dismissal belongs here.
		const loading = document.getElementById("loading");
		loading?.classList.add("doneloading");
		loading?.classList.remove("loading");
	}
	isAdmin(): boolean {
		if (this.lookingguild) {
			return this.lookingguild.isAdmin();
		} else {
			return false;
		}
	}

	/** A guild just joined, waiting for its GUILD_CREATE. */
	private joinedGuild?: {
		id: string;
		until: number;
		focus: Channel | undefined;
		awaitingResolve?: boolean;
	};
	/** A deep-link URL guild whose GUILD_CREATE had not arrived yet when resolveUrl() ran. */
	private pendingUrlGuild?: {
		id: string;
		channelId: string | undefined;
		messageId: string | undefined;
		landing: boolean;
		until: number;
		focus: Channel | undefined;
		looking: Guild | undefined;
		timer?: ReturnType<typeof setTimeout>;
	};
	private clearPendingUrlGuild() {
		if (this.pendingUrlGuild?.timer !== undefined) {
			clearTimeout(this.pendingUrlGuild.timer);
		}
		this.pendingUrlGuild = undefined;
	}
	/** Opens a guild the user just joined. The join's HTTP answer can beat the gateway's
	 * GUILD_CREATE, and loadGuild falls back to the DMs for an unknown id: wait for it instead. */
	openJoinedGuild(id: string) {
		this.clearPendingUrlGuild();
		if (this.guildids.has(id)) {
			this.joinedGuild = undefined;
			this.loadGuildAndOpenChannel(id);
		} else {
			this.joinedGuild = {
				id,
				until: Date.now() + JOIN_ARRIVAL_WINDOW_MS,
				focus: this.channelfocus,
			};
		}
	}
	guildArrived(id: string) {
		const waiting = this.joinedGuild;
		if (waiting?.id === id) {
			// `awaitingResolve` relies on `resolveUrl()` running after `READY` to clear the flag.
			if (waiting.awaitingResolve) return;
			this.joinedGuild = undefined;
			// Object identity on purpose: any change of focus during the wait (another channel
			// opened, or the focus cleared by a guild switch, the discovery view or a reset) means
			// the user moved on, and the late open is dropped rather than pulling them back.
			if (Date.now() <= waiting.until && this.channelfocus === waiting.focus) {
				this.loadGuildAndOpenChannel(id);
			}
			return;
		}
		const urlWaiting = this.pendingUrlGuild;
		if (urlWaiting?.id !== id) return;
		this.clearPendingUrlGuild();
		if (
			!this.swapped &&
			this.lookingguild === urlWaiting.looking &&
			this.channelfocus === urlWaiting.focus
		) {
			if (Date.now() <= urlWaiting.until) {
				void this.openResolvedGuild(
					id,
					urlWaiting.channelId,
					urlWaiting.messageId,
					urlWaiting.landing,
				).catch(console.error);
			} else {
				window.history.replaceState(["@me", undefined], "", "/channels/@me" + window.location.hash);
			}
		}
	}
	/** The join flows' landing: loadGuild, and when it switched guilds, open the guild's
	 * channel — the invite page's fresh boot lands in a channel, and the in-app joins (the
	 * pillar "+" dialog, an invite embed's Accept) must too. Already looking there: nothing
	 * to reopen. */
	loadGuildAndOpenChannel(id: string) {
		const was = this.lookingguild;
		const guild = this.loadGuild(id);
		if (guild && guild !== was) guild.loadChannel().catch(console.error);
	}
	loadGuild(id: string, forceReload = false): Guild | undefined {
		// The user went somewhere else: a joined or pending deep-link guild arriving later mustn't pull them back.
		if (id !== this.joinedGuild?.id) this.joinedGuild = undefined;
		if (id !== this.pendingUrlGuild?.id) this.clearPendingUrlGuild();
		this.searching = false;
		let guild = this.guildids.get(id);
		if (!guild) {
			guild = this.guildids.get("@me");
		}
		if (!forceReload && this.lookingguild === guild) {
			return guild;
		}
		if (this.lookingguild !== guild) {
			this.clearChannelFocus();
		}
		if (this.lookingguild) {
			this.lookingguild.html.classList.remove("serveropen");
		}

		if (!guild) return;
		if (guild.html) {
			guild.html.classList.add("serveropen");
		}
		this.lookingguild = guild;
		(document.getElementById("serverName") as HTMLElement).textContent = guild.properties.name;
		const banner = document.getElementById("servertd");
		if (banner) {
			if (guild.banner) {
				//https://cdn.discordapp.com/banners/677271830838640680/fab8570de5bb51365ba8f36d7d3627ae.webp?size=240
				banner.style.setProperty(
					"background-image",
					`linear-gradient(rgba(0, 0, 0, 1) 0%, rgba(0, 0, 0, 0) 40%), ${cssUrl(`${this.info.cdn}/banners/${guild.id}/${guild.banner + new CDNParams({expectedSize: 128})}`)}`,
				);
				banner.classList.add("Banner");
				//background-image:
			} else {
				banner.style.removeProperty("background-image");
				banner.classList.remove("Banner");
			}
		}
		const openMenu = (header: HTMLElement, event: MouseEvent) => {
			const box = header.getBoundingClientRect();
			const menu = Guild.contextmenu.makemenu(
				box.left + box.width / 2,
				box.bottom + 5,
				guild,
				undefined,
				false,
				[],
				"center",
			);
			if (!menu) return;
			namePanel(menu, guild.properties.name);
			if (fromKeyboard(event)) enterPanel(menu, () => header);
			return menu;
		};
		setServerHeader(guild.id === "@me" ? undefined : openMenu);
		const channels = document.getElementById("channels") as HTMLDivElement;
		channels.innerHTML = "";
		const html = guild.getHTML();
		channels.appendChild(html);
		return guild;
	}
	dragMap = new WeakMap<
		HTMLElement,
		| Guild
		| {
				guilds: Guild[];
				color?: number | null;
				name: string;
				id: number;
		  }
	>();
	dragged?: HTMLElement;
	makeGuildDragable(
		elm: HTMLElement,
		thing:
			| Guild
			| {
					guilds: Guild[];
					color?: number | null;
					name: string;
					id: number;
			  },
		/** Where a folder's servers go: not `elm` itself, only this part of it closes. */
		folderList?: HTMLElement,
	) {
		this.dragMap.set(elm, thing);
		elm.addEventListener("dragstart", (e) => {
			this.dragged = elm;
			e.stopImmediatePropagation();
		});
		elm.addEventListener("dragend", () => {
			delete this.dragged;
		});

		elm.style.position = "relative";
		elm.draggable = true;
		elm.addEventListener("dragenter", (event) => {
			if (!this.dragged) return;
			event.preventDefault();
			event.stopImmediatePropagation();
		});
		const guildWithin = (guild?: Guild) => {
			return !this.guildOrder.find((_) => _ === guild);
		};
		/** The edge of the row to drop beside; none in the middle, which drops onto it. */
		const nearEdge = (event: DragEvent) => {
			const reach = 0.3 * 48;
			const y = belowTop(event, elm);
			if (y < reach) return "top";
			if (elm.getBoundingClientRect().height - y < reach) return "bottom";
			return undefined;
		};
		elm.addEventListener("dragover", (event) => {
			if (!this.dragged) return;
			event.stopImmediatePropagation();
			const thingy = this.dragMap.get(this.dragged);
			if (!thingy) return;
			if (this.dragged === elm) return;
			if (!(thingy instanceof Guild) && guildWithin(thing as Guild)) return;
			const edge = nearEdge(event);
			if (edge === "top") {
				elm.classList.add("dragTopView");
				elm.classList.remove("dragFolderView");
				elm.classList.remove("dragBottomView");
			} else if (edge === "bottom") {
				elm.classList.remove("dragTopView");
				elm.classList.remove("dragFolderView");
				elm.classList.add("dragBottomView");
			} else {
				elm.classList.remove("dragTopView");
				elm.classList.remove("dragBottomView");
				if (thingy instanceof Guild && (!(thing instanceof Guild) || !guildWithin(thing))) {
					elm.classList.add("dragFolderView");
				}
			}
			event.preventDefault();
		});
		elm.addEventListener("dragleave", () => {
			elm.classList.remove("dragFolderView");
			elm.classList.remove("dragTopView");
			elm.classList.remove("dragBottomView");
		});
		elm.addEventListener("drop", async (event) => {
			if (!this.dragged) return;
			event.stopImmediatePropagation();
			const drag = this.dragged;
			const thingy = this.dragMap.get(this.dragged);
			if (!thingy) return;
			elm.classList.remove("dragFolderView");
			elm.classList.remove("dragTopView");
			elm.classList.remove("dragBottomView");

			if (!(thingy instanceof Guild) && guildWithin(thing as Guild)) return;
			if (this.dragged === elm) return;

			const edge = nearEdge(event);
			let arr = this.guildOrder;
			let found = arr.find((elm) => {
				if (elm === thing) {
					return true;
				}
				if (!(elm instanceof Guild) && elm.guilds.find((_) => _ === thing)) {
					return true;
				}
				return false;
			});
			if (found && "guilds" in found && found !== thing) arr = found.guilds;
			const removeThingy = (thing = thingy) => {
				const index = this.guildOrder.indexOf(thing);
				if (-1 !== index) this.guildOrder.splice(index, 1);
				this.guildOrder.forEach((_) => {
					if (!(_ instanceof Guild)) {
						const index = _.guilds.indexOf(thing as Guild);
						if (-1 !== index) _.guilds.splice(index, 1);
					}
				});
			};
			if (edge === "top") {
				removeThingy();
				elm.before(this.dragged);
				const index = arr.indexOf(thing);
				arr.splice(index, 0, thingy);
			} else if (edge === "bottom") {
				removeThingy();
				elm.after(this.dragged);
				arr.splice(arr.indexOf(thing) + 1, 0, thingy);
			} else if (thingy instanceof Guild && (!(thing instanceof Guild) || !guildWithin(thing))) {
				if (thing instanceof Guild) {
					const created = await new Promise<boolean>((res) => {
						let settled = false;
						const finish = (value: boolean) => {
							if (settled) return;
							settled = true;
							res(value);
						};
						const dia = new Dialog(I18n.folder.create());
						const opt = dia.options;
						const color = opt.addColorInput(I18n.folder.color(), () => {});
						const name = opt.addTextInput(I18n.folder.name(), () => {});
						opt.addButtonInput("", I18n.submit(), () => {
							if (settled) return;
							removeThingy();

							let id = 1;
							while (this.guildOrder.find((_) => _.id === id)) {
								id++;
							}
							const folder = {
								color: +("0x" + (color.value || "#0").split("#")[1]),
								name: name.value,
								guilds: [thing, thingy],
								id,
							};

							this.guildOrder.splice(this.guildOrder.indexOf(thing), 1, folder);
							const hold = document.createElement("hr");
							elm.after(hold);
							hold.after(
								this.makeFolder(
									folder,
									new Map([
										[thing, elm],
										[thingy, drag],
									]),
								),
							);
							hold.remove();

							finish(true);
							dia.hide();
						});
						dia.onhide = () => finish(false);
						dia.show();
					});
					if (!created) return;
				} else {
					removeThingy();
					thing.guilds.push(thingy);
					folderList?.append(drag);
				}
			}
			this.guildOrder = this.guildOrder.filter((folder) => {
				if (folder instanceof Guild) return true;
				if (folder.guilds.length === 0) {
					const servers = document.getElementById("servers");
					if (servers)
						Array.from(servers.children).forEach((_) => {
							const html = _ as HTMLElement;
							if (this.dragMap.get(html) === folder) html.remove();
						});
					return false;
				}
				return true;
			});
			await this.saveGuildOrder();
		});
	}
	/** Counts guild-folder saves, so a newer one cancels an older one's 429 retry. */
	private folderSeq?: number;
	private acceptedFolderSeq?: number;
	private refusedFolderSeq?: number;
	private rollbackGuildOrder() {
		this.guildFolders = this.acceptedFolders;
		this.buildservers();
	}
	async saveGuildOrder() {
		const seq = (this.folderSeq = (this.folderSeq ?? 0) + 1);
		const guild_folders: guildFolder[] = this.guildOrder.map((elm) => {
			if (elm instanceof Guild) {
				return {
					id: null,
					name: null,
					guild_ids: [elm.id],
					color: null,
				};
			} else {
				return {
					id: elm.id,
					name: elm.name,
					guild_ids: elm.guilds.map((guild) => guild.id),
					color: elm.color,
				};
			}
		});

		const res = await fetchRetryOnce(
			this.info.api + "/users/@me/settings",
			{
				method: "PATCH",
				headers: this.headers,
				body: JSON.stringify({guild_folders}),
			},
			{shouldRetry: () => seq === this.folderSeq},
		).catch(() => undefined);
		if (res?.ok) {
			if (seq > (this.acceptedFolderSeq ?? 0)) {
				this.acceptedFolderSeq = seq;
				this.acceptedFolders = guild_folders;
				if (this.refusedFolderSeq === this.folderSeq) {
					this.rollbackGuildOrder();
				}
			}
			// A newer save superseded this one: its late success must not overwrite that state.
			if (seq === this.folderSeq) {
				this.guildFolders = guild_folders;
			}
			return;
		}
		if (seq !== this.folderSeq) return;
		this.refusedFolderSeq = seq;
		this.rollbackGuildOrder();
		await showRefusal(res);
	}
	makeGuildIcon(guild: Guild) {
		const divy = guild.generateGuildIcon();
		guild.HTMLicon = divy;
		this.makeGuildDragable(divy, guild);
		return divy;
	}
	makeFolder(
		folder: {color?: number | null; id: number; name: string; guilds: Guild[]},
		icons = new Map<Guild, HTMLElement | undefined>(),
	) {
		const folderDiv = document.createElement("div");
		folderDiv.classList.add("folder-div");
		const iconDiv = document.createElement("div");
		iconDiv.classList.add("folder-icon-div");
		const icon = document.createElement("span");
		icon.classList.add("svg-folder");
		// Not a real button: Firefox won't start a drag on one, and dragging it moves the folder.
		actAsButton(iconDiv);
		const nameFolder = () =>
			iconDiv.setAttribute("aria-label", folder.name.trim() || I18n.folder.unnamed());
		nameFolder();

		const menu = new Contextmenu<void, void>("");
		menu.addButton(I18n.folder.edit(), () => {
			const dio = new Dialog(I18n.folder.edit());
			const opt = dio.options;
			const name = opt.addTextInput(I18n.folder.name(), () => {}, {
				initText: folder.name,
			});
			const color = opt.addColorInput(I18n.folder.color(), () => {}, {
				initColor: Role.numberToColor(folder.color || 0),
			});
			opt.addButtonInput("", I18n.submit(), async () => {
				folder.name = name.value;
				folder.color = +("0x" + (color.value || "#0").split("#")[1]);
				icon.style.setProperty("--folder-color", "#" + folder.color.toString(16).padStart(6, "0"));
				if (!folder.color) icon.style.removeProperty("--folder-color");
				nameFolder();
				await this.saveGuildOrder();
				dio.hide();
			});
			dio.show();
		});

		menu.bindContextmenu(iconDiv);
		if (folder.color !== null && folder.color !== undefined) {
			icon.style.setProperty("--folder-color", "#" + folder.color.toString(16).padStart(6, "0"));
			if (!folder.color) icon.style.removeProperty("--folder-color");
		}
		iconDiv.append(icon);
		const divy = document.createElement("div");
		divy.append(
			...folder.guilds.map((guild) => {
				const icon = icons.get(guild);
				if (icon) return icon;
				return this.makeGuildIcon(guild);
			}),
		);
		divy.classList.add("guilds-div-folder");
		folderDiv.append(iconDiv, divy);
		this.perminfo.folderStates ??= {};
		const folderKey = String(folder.id);
		const persistState = assignableKey(this.perminfo.folderStates, folderKey);
		let open = true;
		let height = 0;
		const updateReach = () => {
			divy.inert = !open;
			iconDiv.setAttribute("aria-expanded", String(open));
		};
		updateReach();
		// Each press outdates what the one before it still waits to do.
		let presses = 0;
		const toggle = async () => {
			const press = ++presses;
			open = !open;
			updateReach();
			if (persistState) this.perminfo.folderStates[folderKey].state = !open;
			if (!open) {
				// Part-way through opening, the full height is the one already known.
				if (divy.style.overflow !== "clip") {
					divy.style.overflow = "clip";
					height = divy.getBoundingClientRect().height;
				}
				divy.style.height = height + "px";
				await new Promise((res) => requestAnimationFrame(res));
				if (press === presses) divy.style.height = "0px";
			} else {
				// Measured now: closed, it may never have been on the page, or have gained a server.
				height = divy.scrollHeight;
				divy.style.height = height + "px";
				await new Promise((res) => setTimeout(res, 200));
				if (press !== presses) return;
				divy.style.height = "unset";
				divy.style.overflow = "unset";
			}
		};
		iconDiv.onclick = () => toggle();
		if (persistState) {
			this.perminfo.folderStates[folderKey] ??= {};
			if (this.perminfo.folderStates[folderKey].state === true) {
				toggle();
			}
		}
		this.makeGuildDragable(folderDiv, folder, divy);
		return folderDiv;
	}
	guildOrder: (
		| Guild
		| {
				guilds: Guild[];
				color?: number | null;
				name: string;
				id: number;
		  }
	)[] = [];
	buildservers(): void {
		const serverlist = document.getElementById("servers") as HTMLDivElement; //
		// A rollback or a session-less re-identify builds over a pillar that's still up.
		serverlist.replaceChildren();
		const outdiv = document.createElement("div");
		const div = this.makeRailButton("svg-home", I18n.DMs.name(), () => {
			const guild = this.guildids.get("@me");
			if (!guild) return;
			guild.loadGuild();
			guild.loadChannel();
		});
		(this.guildids.get("@me") as Guild).html = outdiv;
		const unread = document.createElement("div");
		unread.classList.add("unread");
		outdiv.append(unread);
		outdiv.append(div);

		outdiv.classList.add("servernoti");
		serverlist.append(outdiv);
		const sentdms = document.createElement("div");
		sentdms.classList.add("sentdms");
		serverlist.append(sentdms);
		sentdms.id = "sentdms";

		const br = document.createElement("hr");
		br.classList.add("lightbr");
		serverlist.appendChild(br);
		const guilds = new Set(this.guilds);
		const dirrect = this.guilds.find((_) => _ instanceof Direct) as Direct;

		guilds.delete(dirrect);
		const folders = this.guildFolders
			.map((folder) => {
				return {
					guilds: folder.guild_ids
						.map((id) => {
							const guild = this.guildids.get(id);
							if (!guild) {
								console.error(`guild ${id} does not exist`);
								return;
							}
							if (!guilds.has(guild)) {
								console.error(`guild ${id} is already in a folder`);
								return;
							}
							guilds.delete(guild);
							return guild;
						})
						.filter((_) => _ !== undefined),
					color: folder.color,
					name: folder.name || "",
					id: folder.id || 0,
				};
			})
			.filter((_) => {
				if (_.guilds.length === 0) {
					console.error("empty folder depected");
					return false;
				}
				return true;
			})
			.map((folder) => {
				if (!folder.id && folder.guilds.length === 1) {
					return folder.guilds[0];
				}
				return folder;
			});
		const guildOrder = [...guilds, ...folders];
		this.guildOrder = guildOrder;
		for (const thing of guildOrder) {
			if (thing instanceof Guild) {
				serverlist.append(this.makeGuildIcon(thing));
			} else {
				const folderDiv = this.makeFolder(thing);
				serverlist.append(folderDiv);
			}
		}

		{
			const br = document.createElement("hr");
			br.classList.add("lightbr");
			serverlist.appendChild(br);
			br.id = "bottomseparator";

			serverlist.appendChild(
				this.makeRailButton("svg-plus", I18n.guild.add(), () => this.createGuild()),
			);
			if (this.isFeatureEnabled("guild_discovery_enabled")) {
				this.exploreButton = this.makeExploreButton();
				serverlist.appendChild(this.exploreButton);
			} else {
				this.exploreButton = undefined;
			}
		}
		// The icons are new, and loadGuild returns early for the guild already open.
		this.lookingguild?.html?.classList.add("serveropen");
		this.unreads();
		dirrect.unreaddms();
	}
	private makeExploreButton(): HTMLButtonElement {
		return this.makeRailButton("svg-explore", I18n.discovery(), () => this.guildDiscovery());
	}
	/** One of the server list's own buttons, beside the servers. */
	private makeRailButton(icon: string, name: string, onclick: () => void): HTMLButtonElement {
		const button = document.createElement("button");
		button.type = "button";
		button.classList.add("home", "servericon");
		button.setAttribute("aria-label", name);
		const span = document.createElement("span");
		span.classList.add("svgicon", icon);
		if (icon === "svg-home") {
			span.append(createBrandLogoSvg());
		}
		button.append(span);
		button.onclick = onclick;
		return button;
	}
	async passTemplateID(id: string) {
		if (this.instanceConfigPromise) {
			await this.instanceConfigPromise.catch(() => undefined);
		}
		if (this.swapped || !this.isFeatureEnabled("templates_enabled")) return;
		this.createGuild(id);
	}
	createGuild(templateID?: string) {
		const full = new Dialog("");
		const buttons = full.options.addButtons("", {top: true});
		const viacode = buttons.add(I18n.invite.joinUsing());
		{
			const form = viacode.addForm("", async (e: any) => {
				let parsed = "";
				if (e.code.includes("/")) {
					parsed = e.code.split("/")[e.code.split("/").length - 1];
				} else {
					parsed = e.code;
				}
				// The form shows only a FormError; a raw network failure would vanish without a word.
				const result = await acceptInvite(this.info.api, parsed, this.headers).catch(
					(err: unknown) => {
						console.error(err);
						throw new FormError(text, I18n.requestFailed("offline"));
					},
				);
				if (!result.ok) {
					throw new FormError(text, result.message ?? "");
				}
				full.hide();
				// Joined (or already a member): open the guild, like the invite page does. A fresh join's
				// response names it; the already-member refusal carries no id, so the code is resolved.
				if (result.guildId) {
					this.openJoinedGuild(result.guildId);
				} else if (result.alreadyMember) {
					const json = (await apiFetch(`${this.info.api}/invites/${parsed}`, {
						headers: this.headers,
					})
						.then((res) => res.json())
						.catch(() => undefined)) as {guild_id?: string; guild?: {id?: string}} | undefined;
					const guildId = json?.guild?.id ?? json?.guild_id;
					if (guildId) this.openJoinedGuild(guildId);
				}
			});
			const text = form.addTextInput(I18n.invite.inviteLinkCode(), "code");
		}
		const guildcreate = buttons.add(I18n.guild.create());
		{
			const form = guildcreate.addForm("", (fields: any) => {
				const formBack = () => {
					loading.hide();
					full.show();
				};
				void this.makeGuild(fields, formBack).then((ok) => {
					if (!ok) return;
					loading.hide();
					full.hide();
				});
			});
			form.addImageInput(I18n.guild["icon:"](), "icon", {
				clear: true,
			});
			form.addTextInput(I18n.guild["name:"](), "name", {required: true});
			const loading = new Dialog("");
			loading.float.options.addTitle(I18n.guild.creating());
			form.onFormError = () => {
				loading.hide();
				full.show();
			};
			form.addPreprocessor(() => {
				loading.show();
				full.hide();
			});
		}
		let guildcreateFromTemplate: ReturnType<typeof buttons.add> | undefined;
		if (this.isFeatureEnabled("templates_enabled")) {
			guildcreateFromTemplate = buttons.add(I18n.guild.createFromTemplate());
			const form = guildcreateFromTemplate.addForm(
				"",
				() => {
					loading.hide();
					full.hide();
				},
				{
					method: "POST",
					headers: this.headers,
				},
			);
			const template = form.addTextInput(I18n.guild.template(), "template", {
				initText: templateID || "",
			});
			form.addImageInput(I18n.guild["icon:"](), "icon", {files: "one", clear: true});
			form.addTextInput(I18n.guild["name:"](), "name", {required: true});

			const loading = new Dialog("");
			loading.float.options.addTitle(I18n.guild.creating());
			form.onFormError = () => {
				loading.hide();
				full.show();
			};
			form.onErrorBody = (e) => {
				if (typeof e.message !== "string") return false;
				loading.hide();
				full.show();
				alert(e.message);
				const htmlarea = buttons.htmlarea.deref();
				if (htmlarea && guildcreateFromTemplate)
					buttons.generateHTMLArea(guildcreateFromTemplate, htmlarea);
				return true;
			};
			form.addPreprocessor((e) => {
				loading.show();
				full.hide();
				if ("template" in e) delete e.template;
				let code: string;
				if (URL.canParse(template.value) && new URL(template.value).protocol.startsWith("http")) {
					const url = new URL(template.value);
					code = url.pathname.split("/").at(-1) as string;
					if (url.host === "discord.com" || url.host === "discord.new") {
						code = "discord:" + code;
					}
				} else {
					code = template.value;
				}
				if (!isValidTemplateCode(code)) {
					throw new FormError(template, I18n.guild.invalidTemplate());
				}
				form.fetchURL = this.info.api + "/guilds/templates/" + code;
				form.api = this.info.api;
			});
		}
		full.show();
		if (templateID && guildcreateFromTemplate) {
			const htmlarea = buttons.htmlarea.deref();
			if (htmlarea) buttons.generateHTMLArea(guildcreateFromTemplate, htmlarea);
		}
	}
	/** Creates a server; a refusal says why. `beforeRefusal` runs first (the form comes back),
	 * so the refusal opens on top of it. True when created. */
	async makeGuild(
		fields: {name: string; icon: string | null},
		beforeRefusal: () => void = () => {},
	): Promise<boolean> {
		const res = await apiFetch(this.info.api + "/guilds", {
			method: "POST",
			headers: this.headers,
			body: JSON.stringify(fields),
			timeoutMs: 0,
		}).catch(() => undefined);
		if (!res?.ok) {
			beforeRefusal();
			await showRefusal(res);
			return false;
		}
		return true;
	}
	async guildDiscovery() {
		if (!this.isFeatureEnabled("guild_discovery_enabled")) return;
		this.clearPendingUrlGuild();
		this.guildids.get("@me")?.loadChannel("discover");
	}
	messageCreate(messagep: messageCreateJson): void {
		messagep.d.guild_id ??= "@me";
		const channel = this.channelids.get(messagep.d.channel_id);
		if (channel) {
			channel.messageCreate(messagep);
			// A new post's first message (it has the post's id) comes after the post: a row drawn in
			// between says it's deleted.
			if (messagep.d.id === channel.id) channel.parent?.postsChanged?.();
			this.unreads();
		}
	}
	unreads(): void {
		for (const thing of this.guilds) {
			if (thing.id === "@me") {
				thing.unreads();
				continue;
			}
			const html = this.guildhtml.get(thing.id);
			thing.unreads(html);
		}
		this.refreshInboxBadge();
		this.refreshInboxMenu();
	}
	/** An edit or delete in an unread/mentioned channel can change the open inbox's preview
	 * (the rendered key carries ids and counts, not content): drop the key so the dispatch's
	 * refreshInboxMenu rebuilds instead of skipping. */
	private invalidateInboxPreview(channel: Channel) {
		if (
			this.inboxChannels(this.inboxTab).includes(channel) &&
			(channel.hasunreads || channel.mentions > 0)
		) {
			this.inboxRenderedKey = undefined;
		}
	}
	private inboxChannels(tab: inboxTab) {
		const dms = (this.guildids.get("@me") as Direct | undefined)?.channels || [];
		const guildChannels = this.guilds
			.filter((guild) => guild.id !== "@me")
			.flatMap((guild) => guild.channels)
			.filter((channel) => channel.visible);

		const channels = [...dms, ...guildChannels].filter((channel) => {
			if (tab === "mentions") {
				return channel.mentions > 0;
			}
			return channel.hasunreads;
		});

		channels.sort((a, b) => {
			const aDm = a.guild.id === "@me" ? 1 : 0;
			const bDm = b.guild.id === "@me" ? 1 : 0;
			if (aDm !== bDm) {
				return bDm - aDm;
			}
			const aTime = this.inboxChannelTime(a);
			const bTime = this.inboxChannelTime(b);
			return bTime - aTime;
		});

		return channels;
	}
	private inboxChannelTime(channel: Channel) {
		if (channel.lastmessage) {
			return channel.lastmessage.getTimeStamp();
		}
		const messageId = channel.trueLastMessageid || channel.lastmessageid || "0";
		return SnowFlake.stringToUnixTime(messageId);
	}
	private inboxPreview(message?: Message) {
		if (!message) {
			return undefined;
		}
		const blocks = previewBlocks(message)
			.map(({rawString, everyoneChips}) => ({
				raw: rawString.trim().replace(/\s+/g, " "),
				everyoneChips,
			}))
			.filter(({raw}) => raw);
		if (!blocks.length) return undefined;
		// Whole: the row's ellipsis does the cutting. Cut text could lose a spoiler's closing bars.
		const line = previewLine(
			blocks.map(({raw, everyoneChips}) =>
				new MarkDown(raw, message.channel, {keep: true, stdsize: true, everyoneChips}).makeHTML(),
			),
		);
		hideSpoilers(line);
		return line;
	}
	private inboxTitle(channel: Channel) {
		if (channel.guild.id !== "@me") {
			return `#${channel.name}`;
		}
		if (channel instanceof Group && channel.type === 1 && channel.users[0]) {
			return channel.users[0].name;
		}
		if (channel instanceof Group) {
			return channel.getname();
		}
		return channel.name;
	}
	private inboxSubtitle(channel: Channel) {
		if (channel.guild.id === "@me") {
			return I18n.inbox.directMessage();
		}
		return channel.guild.properties.name;
	}
	private async inboxUnreadMessageId(channel: Channel): Promise<string | undefined> {
		if (!channel.hasunreads) {
			return undefined;
		}
		const lastRead = channel.lastreadmessageid;
		let messageId: string | undefined;
		if (lastRead && channel.idToNext.has(lastRead)) {
			messageId = channel.idToNext.get(lastRead);
		}
		if (!messageId && lastRead && !lastRead.includes("fake")) {
			await channel.grabAfter(lastRead);
			messageId = channel.idToNext.get(lastRead);
		}
		if (!messageId) {
			messageId = channel.lastmessageid || channel.trueLastMessageid;
		}
		return messageId;
	}
	private async inboxMentionMessageId(channel: Channel): Promise<string | undefined> {
		if (!channel.mentions) {
			return undefined;
		}
		let cursor = channel.lastreadmessageid || "0";
		let scans = 0;

		for (let i = 0; i < 3; i++) {
			if (!channel.idToNext.has(cursor) && !cursor.includes("fake")) {
				await channel.grabAfter(cursor);
			}
			let next = channel.idToNext.get(cursor);
			while (next) {
				scans++;
				const message = channel.messages.get(next);
				if (message?.mentionsuser(this.user)) {
					return message.id;
				}
				cursor = next;
				next = channel.idToNext.get(cursor);
				if (scans > 250) {
					break;
				}
			}
			if (
				scans > 250 ||
				!channel.idToNext.has(cursor) ||
				channel.idToNext.get(cursor) === undefined
			) {
				break;
			}
		}

		if (channel.lastmessageid) {
			const last = await channel.getmessage(channel.lastmessageid);
			if (last?.mentionsuser(this.user)) {
				return last.id;
			}
		}
		return channel.lastmessageid || channel.trueLastMessageid;
	}
	private async buildInboxEntries(tab: inboxTab): Promise<inboxEntry[]> {
		const channels = this.inboxChannels(tab);
		const entries = await Promise.all(
			channels.map(async (channel) => {
				const messageId =
					tab === "mentions"
						? await this.inboxMentionMessageId(channel)
						: await this.inboxUnreadMessageId(channel);
				const message = messageId
					? channel.messages.get(messageId) || (await channel.getmessage(messageId))
					: undefined;
				return {
					channel,
					messageId,
					message,
					isDm: channel.guild.id === "@me",
				} satisfies inboxEntry;
			}),
		);
		return entries;
	}
	private markChannelRead(channel: Channel) {
		if ((!channel.hasunreads && channel.mentions === 0) || !channel.trueLastMessageid) {
			return;
		}
		channel.mentions = 0;
		const acked = channel.trueLastMessageid;
		fetchRetryOnce(
			this.info.api + "/channels/" + channel.id + "/messages/" + acked + "/ack",
			{
				method: "POST",
				headers: this.headers,
				body: JSON.stringify({}),
			},
			// A retry after a newer ack would move the server's read state back.
			{shouldRetry: () => channel.lastreadmessageid === acked},
		).catch(() => {}); // bookkeeping: nothing reacts to a failed ack
		const next = channel.messages.get(
			channel.idToNext.get(channel.lastreadmessageid as string) as string,
		);
		channel.lastreadmessageid = channel.trueLastMessageid;
		channel.guild.unreads();
		channel.unreads();
		if (next) {
			next.generateMessage();
		}
	}
	private closeInboxMenu() {
		if (!this.inboxMenu) return;
		leavePanel(this.inboxMenu);
		this.inboxMenu.remove();
		if (Contextmenu.currentmenu === this.inboxMenu) {
			Contextmenu.declareMenu();
		}
		this.inboxMenu = undefined;
	}
	refreshInboxBadge() {
		const badge = document.getElementById("inboxCount") as HTMLSpanElement | null;
		if (!badge) return;
		const count = this.totalMentions();
		const name = count ? I18n.inbox.nameCount(count + "") : I18n.inbox.name();
		document.getElementById("inboxMDiv")?.setAttribute("aria-label", name);
		if (!count) {
			badge.hidden = true;
			badge.textContent = "";
			return;
		}
		badge.hidden = false;
		badge.textContent = count > 99 ? "+99" : `${count}`;
	}
	/** What the open inbox shows, cheaply: a dispatch that leaves it unchanged (typing,
	 * presence) needs no rebuild, which would refetch every channel's preview. */
	private inboxKey(tab: inboxTab) {
		const channels = this.inboxChannels(tab);
		// lastreadmessageid: the preview is the first UNREAD message, which a partial ack moves.
		const row = (c: Channel) =>
			[
				c.id,
				c.mentions,
				c.lastmessageid,
				c.lastreadmessageid,
				this.inboxTitle(c),
				this.inboxSubtitle(c),
			].join(":");
		return tab + "|" + channels.map(row).join(",");
	}
	private inboxRenderedKey?: string;
	refreshInboxMenu() {
		if (!this.inboxMenu || !document.body.contains(this.inboxMenu)) {
			this.inboxMenu = undefined;
			return;
		}
		if (this.inboxKey(this.inboxTab) === this.inboxRenderedKey) return;
		this.renderInboxMenu(this.inboxTab, this.inboxMenu, true);
	}
	/** `opener`: the button, if a key press opened the panel. */
	async inboxClick(rect: DOMRect, opener?: HTMLElement) {
		// One that fades away is no longer open.
		if (this.inboxMenu?.isConnected && !this.inboxMenu.matches(CLOSING)) {
			this.closeInboxMenu();
			return;
		}

		const menu = document.createElement("div");
		menu.classList.add("flexttb", "contextmenu", "inboxMenu");
		menu.style.top = `${rect.bottom + 8}px`;
		menu.style.right = `${window.innerWidth - rect.right}px`;
		document.body.append(menu);
		Contextmenu.keepOnScreen(menu);
		Contextmenu.declareMenu(menu);
		this.inboxMenu = menu;
		namePanel(menu, I18n.inbox.name());
		if (opener) enterPanel(menu, () => opener);
		else notePanelOpener(menu, () => document.getElementById("inboxMDiv"));
		this.renderInboxMenu(this.inboxTab, menu);
	}
	/** `keepVisible`: a refresh leaves the current list up until the new one is built, so rows
	 * don't flicker to "Loading..." and move under the user's finger. */
	private async renderInboxMenu(tab: inboxTab, menu: HTMLDivElement, keepVisible = false) {
		const token = ++this.inboxBuildToken;
		this.inboxTab = tab;
		/** Every button and row is built anew: the keyboard stays on the one it was on, or in the panel
		 * if that one is gone or disabled. Not holdPlace: it goes by place, and here a row read goes away. */
		const replace = (...content: HTMLElement[]) => {
			const active = menu.contains(document.activeElement) ? document.activeElement : null;
			// From a link in a preview, to its row.
			const stop = active?.closest<HTMLElement>("[data-stop]")?.dataset.stop;
			menu.replaceChildren(...content);
			if (!stop) return;
			const stops = [...menu.querySelectorAll<HTMLElement>("[data-stop]:not(:disabled)")];
			// Opened with the mouse, the panel can't take the focus yet.
			menu.tabIndex = -1;
			(stops.find((element) => element.dataset.stop === stop) ?? menu).focus({preventScroll: true});
		};
		this.inboxRenderedKey = this.inboxKey(tab);

		const tabRow = document.createElement("div");
		tabRow.classList.add("flexltr", "inboxTabRow");

		const unreadTab = document.createElement("button");
		unreadTab.classList.add("inboxTab");
		unreadTab.dataset.stop = "unread";
		unreadTab.textContent = I18n.inbox.unread();
		if (tab === "unread") unreadTab.setAttribute("aria-current", "true");
		unreadTab.onclick = (e) => {
			e.stopImmediatePropagation();
			this.renderInboxMenu("unread", menu);
		};

		const mentionsTab = document.createElement("button");
		mentionsTab.classList.add("inboxTab");
		mentionsTab.dataset.stop = "mentions";
		mentionsTab.textContent = I18n.inbox.mentions();
		if (tab === "mentions") mentionsTab.setAttribute("aria-current", "true");
		mentionsTab.onclick = (e) => {
			e.stopImmediatePropagation();
			this.renderInboxMenu("mentions", menu);
		};

		const markAll = document.createElement("button");
		markAll.classList.add("inboxMarkAll");
		markAll.dataset.stop = "all";
		markAll.textContent = I18n.inbox.markAllAsRead();
		tabRow.append(unreadTab, mentionsTab, markAll);

		const list = document.createElement("div");
		list.classList.add("flexttb", "inboxList");
		const loading = document.createElement("span");
		loading.classList.add("inboxEmpty");
		loading.textContent = I18n.loading();
		list.append(loading);
		if (!keepVisible) replace(tabRow, list);

		let entries: inboxEntry[];
		try {
			entries = await this.buildInboxEntries(tab);
		} catch (e) {
			// A preview fetch failed: the next dispatch tries again.
			console.error(e);
			if (token === this.inboxBuildToken) this.inboxRenderedKey = undefined;
			return;
		}
		if (token !== this.inboxBuildToken || this.inboxMenu !== menu) {
			return;
		}

		markAll.disabled = entries.length === 0;
		markAll.onclick = (event) => {
			event.stopImmediatePropagation();
			const unique = new Map(entries.map((entry) => [entry.channel.id, entry.channel]));
			for (const channel of unique.values()) {
				this.markChannelRead(channel);
			}
			this.refreshInboxBadge();
			this.refreshInboxMenu();
		};

		list.innerHTML = "";
		if (entries.length === 0) {
			const empty = document.createElement("span");
			empty.classList.add("inboxEmpty");
			empty.textContent =
				tab === "mentions" ? I18n.inbox.noUnreadMentions() : I18n.inbox.noUnreadChannels();
			list.append(empty);
			replace(tabRow, list);
			return;
		}

		for (const entry of entries) {
			const row = document.createElement("div");
			row.classList.add("flexttb", "inboxItem");
			row.dataset.stop = "open " + entry.channel.id;

			const top = document.createElement("div");
			top.classList.add("flexltr", "inboxItemTop");

			const title = document.createElement("span");
			title.classList.add("inboxTitle", "ellipsis");
			title.textContent = this.inboxTitle(entry.channel);

			const mark = document.createElement("button");
			mark.classList.add("inboxMark");
			mark.dataset.stop = "read " + entry.channel.id;
			mark.textContent = I18n.inbox.markAsRead();
			mark.onclick = (event) => {
				event.stopImmediatePropagation();
				this.markChannelRead(entry.channel);
				this.refreshInboxBadge();
				this.refreshInboxMenu();
			};

			top.append(title, mark);

			const subtitle = document.createElement("span");
			subtitle.classList.add("inboxSubtitle", "ellipsis");
			let subtitleText = this.inboxSubtitle(entry.channel);
			if (entry.channel.mentions > 0) {
				subtitleText += ` • ${I18n.inbox.mentionCount(entry.channel.mentions + "")}`;
			}
			subtitle.textContent = subtitleText;

			const preview = document.createElement("span");
			preview.classList.add("inboxPreview", "ellipsis");
			const previewHtml = this.inboxPreview(entry.message);
			if (previewHtml) {
				preview.append(previewHtml);
			} else {
				// No text to show.
				const attached = entry.message && hasAttached(entry.message);
				preview.textContent = attached ? I18n.message.attached() : I18n.inbox.openChannel();
			}

			row.append(top, subtitle, preview);
			const words = preview.textContent;
			const said = words.length <= 120 ? words : words.slice(0, 117) + "...";
			const spoken = [title.textContent, subtitle.textContent, said];
			actAsRow(row, "group", spoken.join(", "));
			row.onclick = async (event) => {
				await this.showChannel(entry.channel.id, entry.messageId);
				if (fromKeyboard(event)) focusMessageBox(menu, "inboxMDiv");
				if (this.inboxMenu === menu) this.closeInboxMenu();
			};

			list.append(row);
		}
		replace(tabRow, list);
	}
	static favC = document.createElement("canvas");
	static favCTX = this.favC.getContext("2d") as CanvasRenderingContext2D;
	static favImg = this.getFaviconImg();
	static getFaviconImg() {
		const img = document.createElement("img");
		img.src = "/brand/icon-192.png";
		return img;
	}
	last = "-1";
	generateFavicon() {
		const make = () => {
			const favicon = document.getElementById("favicon") as HTMLLinkElement;

			let text = this.totalMentions() + "";
			if (this.last === text) return;
			this.last = text;

			const c = Localuser.favC;
			c.width = 256;
			c.height = 256;
			const ctx = Localuser.favCTX;
			ctx.drawImage(Localuser.favImg, 0, 0, c.width, c.height);

			if (text !== "0") {
				if (+text > 99) text = "+99";
				ctx.fillStyle = "#F00";
				const pos = 0.675;

				ctx.beginPath();
				ctx.arc(c.width * pos, c.height * pos, c.width * (1 - pos), 0, 2 * Math.PI);
				ctx.fill();

				ctx.fillStyle = "#FFF";

				ctx.font = `bolder ${text.length === 1 ? 150 : 100}px sans-serif`;

				const messure = ctx.measureText(text);
				const height = messure.fontBoundingBoxAscent + messure.fontBoundingBoxDescent;
				ctx.fillText(text, c.width * pos - messure.width / 2, c.height * pos + height / 2 - 25);
			}

			favicon.href = c.toDataURL("image/x-icon");
		};
		if (Localuser.favImg.complete) {
			if (Localuser.favImg.naturalWidth === 0) {
				const favicon = document.getElementById("favicon") as HTMLLinkElement;
				favicon.href = "/favicon.ico";
				return;
			}
			make();
			return;
		}
		Localuser.favImg.onload = () => {
			make();
		};
		Localuser.favImg.onerror = () => {
			const favicon = document.getElementById("favicon") as HTMLLinkElement;
			favicon.href = "/favicon.ico";
		};
	}
	totalMentions() {
		let sum = 0;
		for (const guild of this.guilds) {
			sum += guild.mentions;
		}
		for (const channel of (this.guildids.get("@me") as Direct).channels) {
			sum += channel.mentions;
		}
		return sum;
	}
	async typingStart(typing: startTypingjson): Promise<void> {
		const channel = this.channelids.get(typing.d.channel_id);
		if (!channel) return;
		channel.typingStart(typing);
	}
	/** Each profile save says why when it isn't saved, and resolves to whether it was. */
	async updatepfp(file: Blob | null) {
		const avatar = file && (await readDataURL(file));
		return saveProfile(this.info.api + "/users/@me", this.headers, {avatar});
	}
	async updatebanner(file: Blob | null) {
		const banner = file && (await readDataURL(file));
		return saveProfile(this.info.api + "/users/@me", this.headers, {banner});
	}
	updateProfile(json: {bio?: string; pronouns?: string; accent_color?: number}) {
		return saveProfile(this.info.api + "/users/@me/profile", this.headers, json);
	}
	async getConnections(onRefused?: (res: Response | undefined) => void) {
		const res = await apiFetch(this.info.api + "/connections", {
			headers: this.headers,
		}).catch(() => undefined);
		if (!res?.ok) {
			onRefused?.(res);
			return {};
		}
		const json = await res
			.clone()
			.json()
			.catch(() => null);
		if (typeof json !== "object" || json === null || Array.isArray(json)) {
			onRefused?.(res);
			return {};
		}
		// assignableKey skips the prototype link — through Object's setter "__proto__"
		// would re-prototype this map instead of becoming an own key, and a profile
		// lookup could then hit it — and with it constructor/toString and the other
		// inherited members. An entry whose value isn't a connection ({"github": null}
		// from a broken server) is dropped so neither consumer's read of .enabled can
		// throw.
		const cons: {[key: string]: {enabled: boolean; icon_url?: string}} = {};
		for (const [key, value] of Object.entries(json)) {
			if (typeof value !== "object" || value === null || !assignableKey(cons, key)) {
				continue;
			}
			// A truthy non-string icon_url would throw at cssUrl (url.replace): strip it
			// so the row falls back to the provider's initial. `enabled === true` keeps
			// a truthy non-boolean ({"enabled": "false"} from a broken server) from
			// drawing its row as live.
			const entry = value as {enabled?: unknown; icon_url?: unknown};
			const clean: {enabled: boolean; icon_url?: string} = {enabled: entry.enabled === true};
			if (typeof entry.icon_url === "string") clean.icon_url = entry.icon_url;
			cons[key] = clean;
		}
		return cons;
	}
	async showusersettings() {
		const prefs = await getPreferences();
		const localSettings = getLocalSettings();
		const settings = new Settings(I18n.localuser.settings());
		const sectionLabel = (path: string, fallback: string) => {
			try {
				return I18n.getTranslation(path);
			} catch {
				return fallback;
			}
		};
		settings.addSection(sectionLabel("settingsCategories.user.appSettings", "App settings"));
		{
			const appearance = settings.addButton(I18n.localuser.appearance());
			const themes = ThemeOptionValues;
			let savedPrimary = prefs.accentColor;
			let savedSecondary = prefs.secondaryAccentColor;
			let previewPrimary = savedPrimary;
			let previewSecondary = savedSecondary;
			const prevOnHide = settings.onhide;
			settings.onhide = () => {
				prevOnHide();
				applyAccentColors(savedPrimary, savedSecondary);
			};
			let themeTouched = false;
			const themeSelect = appearance.addSelect(
				I18n.localuser["theme:"](),
				async (_) => {
					if (!themeTouched) return;
					themeTouched = false;
					prefs.theme = themes[_] as ThemeOption;
					await updatePreferences({theme: prefs.theme});

					await setTheme(prefs.theme);
				},
				themes.map((theme) =>
					I18n.localuser.themeNames[theme as keyof typeof I18n.localuser.themeNames](),
				),
				{
					defaultIndex: themes.indexOf(prefs.theme),
					groups: [
						{
							label: I18n.localuser.themeGroups.machloket(),
							count: BETMIDRASH_THEME_FAMILY.length,
						},
						{
							label: I18n.localuser.themeGroups.classic(),
							count: CLASSIC_THEME_OPTIONS.length,
						},
					],
				},
			);
			themeSelect.watchForChange(() => {
				themeTouched = true;
			});
			const primaryInput = appearance.addColorInput(
				I18n.localuser.accentColor(),
				async (value) => {
					prefs.accentColor = value;
					savedPrimary = value;
					previewPrimary = value;
					applyAccentColors(savedPrimary, savedSecondary);
					await updatePreferences({accentColor: prefs.accentColor});
				},
				{
					initColor: prefs.accentColor,
					resetColor: DEFAULT_PRIMARY_COLOR,
					resetLabel: I18n.localuser.resetColor(),
					resetAriaLabel: I18n.localuser.resetPrimaryColor(),
				},
			);
			primaryInput.watchForChange((value) => {
				previewPrimary = value;
				applyAccentColors(previewPrimary, previewSecondary);
			});
			const secondaryInput = appearance.addColorInput(
				I18n.localuser.secondaryAccentColor(),
				async (value) => {
					prefs.secondaryAccentColor = value;
					savedSecondary = value;
					previewSecondary = value;
					applyAccentColors(savedPrimary, savedSecondary);
					await updatePreferences({secondaryAccentColor: prefs.secondaryAccentColor});
				},
				{
					initColor: prefs.secondaryAccentColor,
					resetColor: DEFAULT_SECONDARY_COLOR,
					resetLabel: I18n.localuser.resetColor(),
					resetAriaLabel: I18n.localuser.resetSecondaryColor(),
				},
			);
			secondaryInput.watchForChange((value) => {
				previewSecondary = value;
				applyAccentColors(previewPrimary, previewSecondary);
			});
		}
		{
			const notifications = settings.addButton(I18n.localuser.notifications());
			notifications.addText(
				sectionLabel("localuser.notificationSoundSection", "Notification sound"),
			);
			const getSoundNames = () =>
				NotificationSoundManager.getAvailableSounds(prefs).map((s) => s.name);
			let soundNames = getSoundNames();
			let selectedIndex = Math.max(0, soundNames.indexOf(prefs.notificationSound));
			const select = notifications.addSelect(
				I18n.localuser.notisound(),
				async (index) => {
					prefs.notificationSound = soundNames[index];
					await updatePreferences({notificationSound: prefs.notificationSound});
				},
				soundNames,
				{defaultIndex: selectedIndex},
			);
			select.watchForChange(async (index) => {
				prefs.notificationSound = soundNames[index];
				await updatePreferences({notificationSound: prefs.notificationSound});
				const sounds = NotificationSoundManager.getAvailableSounds(prefs);
				await NotificationSoundManager.play(sounds[index], prefs.notificationVolume);
			});
			const volumeInput = document.createElement("input");
			volumeInput.type = "range";
			volumeInput.value = prefs.notificationVolume + "";
			volumeInput.min = "0";
			volumeInput.max = "100";
			volumeInput.onchange = async () => {
				prefs.notificationVolume = +volumeInput.value;
				await updatePreferences({notificationVolume: prefs.notificationVolume});
				void NotificationSoundManager.playFromPreferences(prefs);
			};
			notifications.addText(I18n.notiVolume());
			notifications.addHTMLArea(volumeInput);
			notifications.addButtonInput(
				"",
				sectionLabel("localuser.addNewSound", "Add a new sound"),
				() => {
					const d = new Dialog(sectionLabel("localuser.addNewSound", "Add a new sound"));
					let soundFile: File | null = null;
					let soundName = "";
					const fileInput = d.options.addFileInput(
						sectionLabel("localuser.soundFile", "Audio file :"),
						() => {},
					);
					fileInput.watchForChange((files) => {
						soundFile = files?.[0] ?? null;
					});
					const nameInput = d.options.addTextInput(
						sectionLabel("localuser.soundName", "Sound Name :"),
						() => {},
						{
							initText: "",
						},
					);
					nameInput.watchForChange((name) => {
						soundName = name;
					});
					d.options.addButtonInput("", I18n.add(), async () => {
						if (!soundFile || !soundName.trim()) return;
						if (!NotificationSoundManager.isAcceptedAudioFile(soundFile)) {
							alert(
								sectionLabel(
									"localuser.invalidSoundFormat",
									"Please import an MP3, OGG or WebM file",
								),
							);
							return;
						}
						if (soundFile.size > 4_000_000) {
							alert(I18n.localuser.soundTooLarge());
							return;
						}
						const trimmedName = soundName.trim();
						if (
							BUILTIN_NOTIFICATION_SOUNDS.some((s) => s.name === trimmedName) ||
							prefs.customNotificationSounds.some((s) => s.name === trimmedName)
						) {
							alert(
								sectionLabel("localuser.soundNameTaken", "A sound with this name already exists"),
							);
							return;
						}
						try {
							const path = await NotificationSoundManager.storeSoundFile(trimmedName, soundFile);
							prefs.customNotificationSounds.push({
								name: trimmedName,
								type: "single",
								path,
							});
							prefs.notificationSound = trimmedName;
							await updatePreferences({
								customNotificationSounds: prefs.customNotificationSounds,
								notificationSound: prefs.notificationSound,
							});
							soundNames = getSoundNames();
							selectedIndex = soundNames.indexOf(trimmedName);
							const selectEl = select.select?.deref();
							if (selectEl) {
								selectEl.innerHTML = "";
								for (const name of soundNames) {
									const opt = document.createElement("option");
									opt.textContent = name;
									selectEl.append(opt);
								}
								selectEl.selectedIndex = selectedIndex;
								select.index = selectedIndex;
							}
							void NotificationSoundManager.playFromPreferences(prefs);
							d.hide();
						} catch {
							alert(I18n.localuser.soundTooLarge());
						}
					});
					const center = d.show();
					const fileEl = center.querySelector('input[type="file"]') as HTMLInputElement | null;
					if (fileEl) fileEl.accept = ".mp3,.ogg,.webm,audio/*";
				},
			);
		}
		{
			const chat = settings.addButton(I18n.localuser.chat());
			const options = [[null, I18n.noEmojiFont()], ...Localuser.fonts] as const;
			const cur = prefs.emojiFont;
			let index = options.findIndex((_) => _[1] == cur);
			if (index === -1) index = 0;
			chat.addSelect(
				I18n.emojiSelect(),
				async (index) => {
					if (options[index][0]) {
						prefs.emojiFont = options[index][1];
					} else {
						prefs.emojiFont = undefined;
					}

					await updatePreferences({emojiFont: prefs.emojiFont});
					await Localuser.loadFont();
				},
				options.map((font) => font[1]),
				{
					defaultIndex: index,
				},
			);
			const curJoinAvatars = prefs.renderJoinAvatars;
			chat.addCheckboxInput(
				I18n.renderJoinAvatars(),
				async (v) => {
					prefs.renderJoinAvatars = v;
					await updatePreferences({renderJoinAvatars: prefs.renderJoinAvatars});
				},
				{initState: curJoinAvatars},
			);
		}
		if (this.isFeatureEnabled("voice_enabled")) {
			const voiceAndVideo = settings.addButton(I18n.localuser.voiceAndVideo());
			const defaultAudio = this.getDefaultAudio();
			// Populate audio devices asynchronously so a slow or headless browser audio-service
			// probe never blocks opening the Settings dialog (TASK-253).
			void this.getAudioDeviceList()
				.catch(() => [] as MediaDeviceInfo[])
				.then((audioDevices) => {
					const deviceLabels = [
						I18n.localuser.systemDefault(),
						...audioDevices.map(
							(dev, i) => dev.label || (i === 0 ? "Microphone" : `Microphone ${i + 1}`),
						),
					];
					const matchedDeviceIndex =
						defaultAudio === "default"
							? -1
							: audioDevices.findIndex((dev) => dev.deviceId === defaultAudio);
					const applyInputDevice = async (index: number) => {
						if (index === 0) {
							await this.useSystemDefaultMic();
							return;
						}
						const picked = audioDevices[index - 1];
						if (picked) {
							await this.setNewDefualtDevice(picked.deviceId);
						}
					};
					const inputDeviceSelect = voiceAndVideo.addSelect(
						I18n.localuser.inputDevice(),
						applyInputDevice,
						deviceLabels,
						{
							defaultIndex: matchedDeviceIndex >= 0 ? matchedDeviceIndex + 1 : 0,
						},
					);
					inputDeviceSelect.watchForChange(applyInputDevice);
				})
				.catch((e) => console.error(e));
		}
		{
			const accessibility = settings.addButton(I18n.accessibility.name());
			accessibility.addCheckboxInput(
				I18n.accessibility.roleColors(),
				(t) => {
					this.perminfo.user.disableColors = !t;
				},
				{initState: !this.perminfo.user.disableColors},
			);
			accessibility.addCheckboxInput(
				I18n.accessibility.gradientColors(),
				(t) => {
					this.perminfo.user.gradientColors = t;
				},
				{initState: this.perminfo.user.gradientColors},
			);
			accessibility.addCheckboxInput(
				I18n.channel.allowIcons(),
				(t) => {
					this.perminfo.user.disableIcons = !t;
				},
				{initState: !this.perminfo.user.disableIcons},
			);

			if (this.isFeatureEnabled("user_avatarDecorations_enabled")) {
				accessibility.addCheckboxInput(
					I18n.accessibility.decorations(),
					(t) => {
						this.perminfo.user.decorations = t;
					},
					{initState: this.perminfo.user.decorations},
				);
			}
			accessibility.addSelect(
				I18n.accessibility.playGif(),
				async (i) => {
					prefs.animateGifs = AnimateTristateValues[i];
					await updatePreferences({animateGifs: prefs.animateGifs});
				},
				AnimateTristateValues.map((_) => I18n.accessibility.gifSettings[_]()),
				{defaultIndex: AnimateTristateValues.indexOf(prefs.animateGifs)},
			);
			accessibility.addSelect(
				I18n.accessibility.playIcon(),
				async (i) => {
					prefs.animateIcons = AnimateTristateValues[i];
					await updatePreferences({animateIcons: prefs.animateIcons});
				},
				AnimateTristateValues.map((_) => I18n.accessibility.gifSettings[_]()),
				{defaultIndex: AnimateTristateValues.indexOf(prefs.animateIcons)},
			);
		}
		{
			const langRegion = settings.addButton(I18n.localuser.language());
			langRegion.addSelect(
				I18n.localuser.language(),
				(e) => {
					I18n.setLanguage(I18n.options()[e]);
					this.updateTranslations();
				},
				[...langmap.values()],
				{defaultIndex: I18n.options().indexOf(I18n.lang)},
			);

			langRegion.addMDText(new MarkDown(I18n.translation.wantToHelpTranslate()));
		}

		settings.addSection(sectionLabel("settingsCategories.user.yourAccount", "Your account"));
		{
			const userOptions = settings.addButton(I18n.localuser.userSettings(), {
				ltr: true,
			});
			const hypotheticalProfile = document.createElement("div");
			let file: undefined | File | null;
			const avatarPreview = previewURL();
			let newpronouns: string | undefined;
			let newbio: string | undefined;
			const hypouser = this.user.clone();
			let color: string;
			async function regen() {
				hypotheticalProfile.textContent = "";
				const hypoprofile = await hypouser.buildprofile(-1, -1);

				hypotheticalProfile.appendChild(hypoprofile);
			}
			regen();
			const settingsLeft = userOptions.addOptions("");
			const settingsRight = userOptions.addOptions("");
			settingsRight.addHTMLArea(hypotheticalProfile);

			const finput = settingsLeft.addImageInput(
				I18n.uploadPfp(),
				(_) => {
					if (file !== undefined) {
						this.updatepfp(file);
					}
				},
				{clear: true, initImg: this.user.getpfpsrc()},
			);
			finput.img.classList.add("pfp");
			finput.watchForChange((_) => {
				if (!_) {
					file = null;
					avatarPreview(null);
					hypouser.avatar = null;
					hypouser.hypotheticalpfp = true;
					regen();
					return;
				}
				if (_.length) {
					file = _[0];
					const blob = avatarPreview(file);
					hypouser.avatar = blob;
					hypouser.hypotheticalpfp = true;
					regen();
				}
			});
			let bfile: undefined | File | null;
			const bannerPreview = previewURL();
			const binput = settingsLeft.addImageInput(
				I18n.uploadBanner(),
				(_) => {
					if (bfile !== undefined) {
						this.updatebanner(bfile);
					}
				},
				{
					clear: true,
					width: 96 * 3,
					initImg: this.user.banner ? this.user.getBannerUrl() : "",
					objectFit: "cover",
				},
			);
			binput.watchForChange((_) => {
				if (!_) {
					bfile = null;
					bannerPreview(null);
					hypouser.banner = undefined;
					hypouser.hypotheticalbanner = true;
					regen();
					return;
				}
				if (_.length) {
					bfile = _[0];
					const blob = bannerPreview(bfile);
					hypouser.banner = blob;
					hypouser.hypotheticalbanner = true;
					regen();
				}
			});
			let changed = false;
			const pronounbox = settingsLeft.addTextInput(
				I18n.pronouns(),
				(_) => {
					// A colour goes only once one is picked ("transparent", no accent, isn't a number).
					if (newpronouns !== undefined || newbio !== undefined || changed) {
						this.updateProfile({
							pronouns: newpronouns,
							bio: newbio,
							...(changed ? {accent_color: Number.parseInt(color.slice(1), 16)} : {}),
						});
					}
				},
				{initText: this.user.pronouns},
			);
			pronounbox.watchForChange((_) => {
				hypouser.pronouns = _;
				newpronouns = _;
				regen();
			});
			const bioBox = settingsLeft.addMDInput(I18n.bio(), (_) => {}, {
				initText: this.user.bio.rawString,
			});
			bioBox.watchForChange((_) => {
				newbio = _;
				hypouser.bio = new MarkDown(_, this);
				regen();
			});

			if (this.user.accent_color) {
				color = Role.numberToColor(this.user.accent_color);
			} else {
				color = "transparent";
			}
			const colorPicker = settingsLeft.addColorInput(I18n.profileColor(), (_) => {}, {
				initColor: color,
			});

			colorPicker.watchForChange((_) => {
				color = _;
				hypouser.accent_color = Number.parseInt(_.slice(1), 16);
				changed = true;
				regen();
			});
		}
		{
			const security = settings.addButton(I18n.localuser.accountSettings());
			const genSecurity = () => {
				security.removeAll();
				const grid = document.createElement("div");
				grid.classList.add("settingsBtnGrid");
				security.addHTMLArea(grid);
				const addToGrid = (label: string, onClick: () => void) => {
					const btn = document.createElement("button");
					btn.className = "settingsGridBtn";
					btn.textContent = label;
					btn.onclick = onClick;
					grid.append(btn);
				};
				if (this.mfa_enabled) {
					addToGrid(I18n.localuser["2faDisable"](), () => {
						const form = security.addSubForm(
							I18n.localuser["2faDisable"](),
							(res) => {
								this.adoptRotatedToken((res as {token?: unknown} | null | undefined)?.token);
								this.mfa_enabled = false;
								security.returnFromSub();
								genSecurity();
							},
							{
								fetchURL: this.info.api + "/users/@me/mfa/totp/disable",
								api: this.info.api,
								headers: this.headers,
							},
						);
						form.onErrorBody = (e) => {
							if (e.code !== 60008) return false;
							form.error("code", I18n.localuser.badCode());
							return true;
						};
						form.addTextInput(I18n.localuser["2faCode:"](), "code", {required: true});
					});
				} else {
					addToGrid(I18n.localuser["2faEnable"](), async () => {
						const secret = newTotpSecret();
						const form = security.addSubForm(
							I18n.localuser.setUp2fa(),
							(res) => {
								// First, so nothing below may cost the user the codes screen.
								showBackupCodes(res);
								this.adoptRotatedToken((res as {token?: unknown} | null | undefined)?.token);
								// The grid's 2FA button reads mfa_enabled: set it before rebuilding.
								this.mfa_enabled = true;
								genSecurity();
								security.returnFromSub();
							},
							{
								fetchURL: this.info.api + "/users/@me/mfa/totp/enable/",
								api: this.info.api,
								headers: this.headers,
								mfaRetry: this.mfaRetry(),
							},
						);
						form.onErrorBody = (e) => {
							// 60008: a wrong code; 400: the server's INVALID_PASSWORD.
							if (e.code === 60008) form.error("code", I18n.localuser.badCode());
							else if (e.code === 400) form.error("password", I18n.localuser.badPassword());
							else return false;
							return true;
						};
						form.addTitle(I18n.localuser.setUp2faInstruction());
						form.addText(I18n.localuser["2faCodeGive"](secret));
						form.addTextInput(I18n.localuser["password:"](), "password", {
							required: true,
							password: true,
						});
						form.addTextInput(I18n.localuser["2faCode:"](), "code", {required: true});
						form.setValue("secret", secret);
					});
				}
				addToGrid(I18n.localuser.viewBackupCodes(), () => {
					const form = security.addSubForm(
						I18n.localuser.viewBackupCodes(),
						async (challenge) => {
							const {nonce, regenerate_nonce} = (challenge ?? {}) as {
								nonce?: unknown;
								regenerate_nonce?: unknown;
							};
							if (typeof nonce !== "string" || typeof regenerate_nonce !== "string")
								return new Dialog(I18n.requestFailed("HTTP 200, bad body")).show();
							const codesFetch = (body: {nonce: string; regenerate: boolean}) =>
								fetchWithMfa(
									this.mfaRetry(),
									this.info.api,
									this.headers,
									(mfaHeaders) =>
										apiFetch(this.info.api + "/users/@me/mfa/codes-verification", {
											headers: deriveHeaders(this.headers, {extra: mfaHeaders}),
											method: "POST",
											body: JSON.stringify({key: pw.value, ...body}),
										}).catch(() => undefined),
									(m) => new Dialog(m).show(),
								);
							const res = await codesFetch({nonce, regenerate: false});
							if (!res?.ok) return showRefusal(res);
							const answer = await res
								.clone()
								.json()
								.catch(() => null);
							// A 2xx body that isn't our JSON (a proxy's error page) must refuse,
							// not close the pane in silence — the same defense Form.submit and
							// handle2fa run; the regen leg needs it even more, since the server
							// expires the old codes before answering.
							if (typeof answer !== "object" || answer === null || Array.isArray(answer))
								return new Dialog(I18n.requestFailed("HTTP " + res.status + ", bad body")).show();
							showBackupCodes(answer, {
								view: true,
								regenerate: async () => {
									const regenRes = await codesFetch({nonce: regenerate_nonce, regenerate: true});
									if (!regenRes?.ok) {
										const errBody = regenRes
											? await regenRes
													.clone()
													.json()
													.catch(() => null)
											: null;
										await showRefusal(regenRes);
										// The server refuses before it expires anything: its rate limiter
										// runs before the route (a 429 whose JSON has a numeric
										// `retry_after`), and the route checks MFA and the nonce first (a
										// 4xx whose JSON has a numeric `code`). Those leave the shown batch
										// valid, so keep the grid without re-reading (which would prompt for
										// MFA again). A proxy's 4xx (408, 499), a 5xx, or a network failure
										// can follow an upstream commit, so those fall through to the re-read.
										// A gateway/WAF 4xx that carries a JSON numeric `code` would be
										// treated as the server's own refusal (grid kept); narrowing needs
										// the server's code set.
										const fields =
											typeof errBody === "object" && errBody !== null
												? (errBody as {code?: unknown; retry_after?: unknown})
												: {};
										const serverRefusal =
											typeof fields.code === "number" ||
											(regenRes?.status === 429 && typeof fields.retry_after === "number");
										if (
											regenRes &&
											regenRes.status >= 400 &&
											regenRes.status < 500 &&
											serverRefusal
										)
											return REGEN_UNCHANGED;
									} else {
										const next = await regenRes
											.clone()
											.json()
											.catch(() => null);
										// Only an answer with a usable code is a new batch; anything else
										// (even `{backup_codes: []}`) refuses and falls through to the re-read.
										if (codesOf(next).length > 0) return next;
										new Dialog(I18n.requestFailed("HTTP " + regenRes.status + ", bad body")).show();
									}
									// The server expires the old batch before minting the new one;
									// re-reading with the 5-minute view nonce recovers whichever batch
									// the server now holds (or lets the grid close if none remain).
									const viewRes = await codesFetch({nonce, regenerate: false});
									if (!viewRes?.ok) return null;
									const current = await viewRes
										.clone()
										.json()
										.catch(() => null);
									if (typeof current !== "object" || current === null || Array.isArray(current))
										return null;
									return current;
								},
							});
							security.returnFromSub();
						},
						{
							fetchURL: this.info.api + "/auth/verify/view-backup-codes-challenge",
							api: this.info.api,
							headers: this.headers,
						},
					);
					form.onErrorBody = (e) => {
						// Fallback for servers that answer a bare {code: 400}; this server answers
						// 50035 with an errors map, which Form.errors places on the password field
						// before onErrorBody runs.
						if (e.code !== 400) return false;
						form.error("password", I18n.localuser.badPassword());
						return true;
					};
					const pw = form.addTextInput(I18n.localuser["password:"](), "password", {
						required: true,
						password: true,
					});
				});
				addToGrid(I18n.webauth.manage(), () => {
					const keyMenu = security.addSubOptions(I18n.webauth.manage());
					const addKey = (key: {name: string; id: string}) => {
						const row = keyMenu.addButtonInput("", key.name, () => {
							const opt = keyMenu.addSubOptions(key.name);
							let deleting = false;
							opt.addButtonInput("", I18n.delete(), async () => {
								// One request and one prompt per action, however often it's tapped.
								if (deleting) return;
								deleting = true;
								const res = await fetchWithMfa(
									this.mfaRetry(),
									this.info.api,
									this.headers,
									(mfaHeaders) =>
										apiFetch(this.info.api + "/users/@me/mfa/webauthn/credentials/" + key.id, {
											headers: deriveHeaders(this.headers, {extra: mfaHeaders}),
											method: "DELETE",
										}).catch(() => undefined),
									(m) => new Dialog(m).show(),
								);
								deleting = false;
								if (!res?.ok) return showRefusal(res);
								keyMenu.returnFromSub();
								keyMenu.deleteElm(row);
							});
						});
					};
					keyMenu.addButtonInput("", I18n.webauth.addKey(), () => {
						const form = keyMenu.addSubForm(
							I18n.webauth.addKey(),
							async (obj) => {
								const body = obj as {ticket: string; challenge: string};
								const challenge = JSON.parse(body.challenge)
									.publicKey as PublicKeyCredentialCreationOptionsJSON;
								challenge.challenge = challenge.challenge
									.split("=")[0]
									.replaceAll("+", "-")
									.replaceAll("/", "_");
								const options = PublicKeyCredential.parseCreationOptionsFromJSON(challenge);
								const credential = (await navigator.credentials.create({
									publicKey: options,
								})) as unknown as {
									rawId: ArrayBuffer;
									response: {
										attestationObject: ArrayBuffer;
										clientDataJSON: ArrayBuffer;
									};
								};
								if (!credential) return;
								function toBase64(buf: ArrayBuffer) {
									return btoa(String.fromCharCode(...new Uint8Array(buf)));
								}
								const cred = {
									rawId: toBase64(credential.rawId),
									response: {
										clientDataJSON: toBase64(credential.response.clientDataJSON),
										attestationObject: toBase64(credential.response.attestationObject),
									},
								};
								const res = await fetchWithMfa(
									this.mfaRetry(),
									this.info.api,
									this.headers,
									(mfaHeaders) =>
										apiFetch(this.info.api + "/users/@me/mfa/webauthn/credentials", {
											headers: deriveHeaders(this.headers, {extra: mfaHeaders}),
											method: "POST",
											body: JSON.stringify({
												ticket: body.ticket,
												credential: JSON.stringify(cred),
												name: name.value,
											}),
										}).catch(() => undefined),
									(m) => new Dialog(m).show(),
								);
								const key = res?.ok
									? ((await res
											.clone()
											.json()
											.catch(() => null)) as {name: string; id: string} | null)
									: null;
								if (!key) return showRefusal(res);
								// First, so nothing below may cost the user the codes screen.
								showBackupCodes(key);
								addKey(key);
								keyMenu.returnFromSub();
							},
							{
								fetchURL: this.info.api + "/users/@me/mfa/webauthn/credentials",
								api: this.info.api,
								method: "POST",
								headers: this.headers,
								tfaCheck: false,
								mfaRetry: this.mfaRetry(),
							},
						);
						form.addTextInput(I18n.htmlPages.pwField(), "password", {
							password: true,
						});
						const name = form.options.addTextInput(I18n.webauth.keyname(), () => {}, {
							initText: I18n.webauth.defaultKeyName(),
						});
					});
					apiFetch(this.info.api + "/users/@me/mfa/webauthn/credentials", {
						headers: this.headers,
					})
						.catch(() => undefined)
						.then(async (res) => {
							if (!res?.ok) {
								await showRefusal(res);
								return;
							}
							const keys = (await res
								.clone()
								.json()
								.catch(() => null)) as {id: string; name: string}[] | null;
							if (!Array.isArray(keys)) {
								await showRefusal(res);
								return;
							}
							for (const key of keys) {
								addKey(key);
							}
						});
				});
				addToGrid(I18n.localuser.changeDiscriminator(), () => {
					const form = security.addSubForm(
						I18n.localuser.changeDiscriminator(),
						(_) => {
							security.returnFromSub();
						},
						{
							fetchURL: this.info.api + "/users/@me/",
							api: this.info.api,
							headers: this.headers,
							method: "PATCH",
							mfaRetry: this.mfaRetry(),
						},
					);
					form.addTextInput(I18n.localuser.newDiscriminator(), "discriminator");
				});
				addToGrid(I18n.localuser.changeEmail(), () => {
					const form = security.addSubForm(
						I18n.localuser.changeEmail(),
						(res) => {
							this.adoptRotatedToken(rotatedTokenOf(res));
							security.returnFromSub();
						},
						{
							fetchURL: this.info.api + "/users/@me/",
							api: this.info.api,
							headers: this.headers,
							method: "PATCH",
							mfaRetry: this.mfaRetry(),
						},
					);
					form.addTextInput(I18n.localuser["password:"](), "password", {
						password: true,
					});
					form.addTextInput(I18n.localuser["newEmail:"](), "email");
				});
				addToGrid(I18n.localuser.changeUsername(), () => {
					const form = security.addSubForm(
						I18n.localuser.changeUsername(),
						(_) => {
							security.returnFromSub();
						},
						{
							fetchURL: this.info.api + "/users/@me/",
							api: this.info.api,
							headers: this.headers,
							method: "PATCH",
							mfaRetry: this.mfaRetry(),
						},
					);
					form.addTextInput(I18n.localuser["password:"](), "password", {
						password: true,
					});
					form.addTextInput(I18n.localuser.newUsername(), "username");
				});
				addToGrid(I18n.localuser.changePassword(), () => {
					const form = security.addSubForm(
						I18n.localuser.changePassword(),
						(res) => {
							this.adoptRotatedToken(rotatedTokenOf(res));
							security.returnFromSub();
						},
						{
							fetchURL: this.info.api + "/users/@me/",
							api: this.info.api,
							headers: this.headers,
							method: "PATCH",
							mfaRetry: this.mfaRetry(),
						},
					);
					form.addTextInput(I18n.localuser["oldPassword:"](), "password", {
						password: true,
					});
					let in1 = "";
					let in2 = "";
					form
						.addTextInput(I18n.localuser["newPassword:"](), "", {password: true})
						.watchForChange((text) => {
							in1 = text;
						});
					const copy = form.addTextInput(I18n.login.enterPAgain(), "", {password: true});
					copy.watchForChange((text) => {
						in2 = text;
					});
					form.setValue("new_password", () => {
						if (in1 === in2) {
							return in1;
						} else {
							throw new FormError(copy, I18n.localuser.PasswordsNoMatch());
						}
					});
				});
			};
			genSecurity();
		}
		{
			const privacy = settings.addButton(I18n.localuser.privacy(), {noSubmit: true});
			privacy.addTitle(I18n.localuser.dataAndPrivacy());
			let activeExportDialog: Dialog | null = null;
			privacy.addButtonInput("", I18n.localuser.downloadData(), () => {
				if (activeExportDialog) return;
				const dialog = new Dialog("");
				activeExportDialog = dialog;
				const controller = new AbortController();
				const opt = dialog.options;
				opt.addTitle(I18n.localuser.downloadData());
				opt.addText(I18n.localuser.exportPasswordPrompt());
				const exportRefusal = document.createElement("div");
				exportRefusal.classList.add("dataExportRefusal");
				exportRefusal.setAttribute("role", "alert");
				exportRefusal.hidden = true;
				const cleanup = () => {
					controller.abort();
					form.close();
					if (activeExportDialog === dialog) activeExportDialog = null;
				};
				const form = opt.addForm(
					"",
					async (values) => {
						const password =
							typeof (values as {password?: unknown}).password === "string"
								? (values as {password: string}).password
								: "";
						exportRefusal.textContent = "";
						exportRefusal.hidden = true;
						form.clearError("password");
						const submitBtn = form.button?.deref();
						if (submitBtn) submitBtn.textContent = I18n.localuser.downloadingData();
						try {
							const result = await exportUserData(this.info.api, this.headers, this.user.id, {
								password,
								signal: controller.signal,
								withMfa: (send, onRefused) =>
									fetchWithMfa(
										this.mfaRetry(),
										this.info.api,
										this.headers,
										send,
										onRefused,
										controller.signal,
									),
							});
							if (result.ok) {
								// Dialog.hide() does not invoke onhide, so run cleanup explicitly here.
								cleanup();
								void dialog.hide();
								return;
							}
							if (result.cancelled) return;
							let handledField = false;
							if (result.fieldErrors) {
								for (const [field, message] of result.fieldErrors) {
									if (form.names.has(field)) {
										form.error(field, message);
										handledField = true;
									}
								}
							}
							if (!handledField) {
								exportRefusal.textContent = result.message;
								exportRefusal.hidden = false;
							}
						} catch {
							if (!controller.signal.aborted) {
								exportRefusal.textContent = I18n.localuser.exportFailed(
									I18n.localuser.exportUnexpected(),
								);
								exportRefusal.hidden = false;
							}
						} finally {
							const btn = form.button?.deref();
							if (btn) btn.textContent = I18n.localuser.downloadData();
						}
					},
					{
						submitText: I18n.localuser.downloadData(),
						vsmaller: true,
					},
				);
				const passwordInput = form.addTextInput(I18n.localuser["password:"](), "password", {
					password: true,
				});
				form.addHTMLArea(exportRefusal);
				dialog.onhide = cleanup;
				dialog.show(true);
				const pwEl = passwordInput.input?.deref();
				if (pwEl) {
					pwEl.autocomplete = "current-password";
					pwEl.addEventListener("keydown", (e) => {
						if (e.key === "Enter" && !e.isComposing) {
							e.preventDefault();
							void form.submit();
						}
					});
					pwEl.focus();
				}
			});
			privacy.addButtonInput("", I18n.localuser.dataDeletion(), () => {
				const deleteLabel = I18n.localuser.deleteAccount();
				const deleteCardId = "card-" + deleteLabel.replace(/\s+/g, "-").toLowerCase();
				const link = Array.from(
					settings.buttonList?.querySelectorAll<HTMLElement>(".cardLink") ?? [],
				).find((el) => el.textContent === deleteLabel);
				if (link) {
					link.click();
				} else {
					document
						.getElementById(deleteCardId)
						?.scrollIntoView({behavior: "smooth", block: "start"});
				}
			});

			privacy.addTitle(I18n.localuser.sensitiveContent());
			const sensitiveOptionLabels = [
				I18n.localuser.sensitiveShow(),
				I18n.localuser.sensitiveBlur(),
				I18n.localuser.sensitiveBlock(),
			];
			const currentSensitive = await getSensitiveContent();
			const updateSpoilers = (index: number) => {
				const action = SENSITIVE_CONTENT_ACTIONS[index];
				if (action) void setSensitiveContent({spoilers: action});
			};
			const spoilersSelect = privacy.addSelect(
				I18n.localuser.spoilerContent(),
				updateSpoilers,
				sensitiveOptionLabels,
				{
					defaultIndex: Math.max(0, SENSITIVE_CONTENT_ACTIONS.indexOf(currentSensitive.spoilers)),
				},
			);
			spoilersSelect.watchForChange(updateSpoilers);

			const updateNsfw = (index: number) => {
				const action = SENSITIVE_CONTENT_ACTIONS[index];
				if (action) void setSensitiveContent({nsfw: action});
			};
			const nsfwSelect = privacy.addSelect(
				I18n.localuser.nsfwContent(),
				updateNsfw,
				sensitiveOptionLabels,
				{
					defaultIndex: Math.max(0, SENSITIVE_CONTENT_ACTIONS.indexOf(currentSensitive.nsfw)),
				},
			);
			nsfwSelect.watchForChange(updateNsfw);
		}
		{
			const connections = settings.addButton(I18n.localuser.connections());
			const connectionContainer = document.createElement("div");
			const actConDivCont = document.createElement("div");

			connectionContainer.classList.add("connection-container");
			this.conectionChange = () => {
				if (document.contains(settings.html)) {
					remake();
				} else {
					this.conectionChange = () => {};
				}
			};
			let remakeSeq = 0;
			const remake = () => {
				const seq = ++remakeSeq;
				connectionContainer.innerHTML = "";
				actConDivCont.innerHTML = "";
				const cons = apiFetch(this.info.api + "/users/@me/connections", {
					headers: this.headers,
				}).catch(() => undefined);

				const failures: (Response | undefined)[] = [];
				this.getConnections((res) => failures.push(res)).then(async (json) => {
					const consRes = await cons;
					if (seq !== remakeSeq) return;
					// A refusal says why once inside the panel (the account leg first) and the
					// instance's own connection types still list when they arrived.
					const parsed = consRes?.ok
						? ((await consRes
								.clone()
								.json()
								.catch(() => null)) as ConnectionJson[] | null)
						: null;
					if (seq !== remakeSeq) return;
					const actCons = Array.isArray(parsed)
						? // Without a string type an entry would land in the map under undefined,
							// matching no server type; dropped here rather than carried.
							parsed.filter(
								(c) => typeof c === "object" && c !== null && typeof c.type === "string",
							)
						: [];
					if (!Array.isArray(parsed)) failures.unshift(consRes);
					const actConMap = new Map<string, ConnectionJson>(
						actCons.map((_) => [_.type, _] as const),
					);
					// A real two-arg comparator: enabled entries first, insertion order
					// otherwise (a one-arg comparator answers about a single key and
					// shuffles 3+ mixed entries).
					const serverConnections = Object.keys(json).sort(
						(a, b) => Number(json[b].enabled) - Number(json[a].enabled),
					);

					serverConnections
						.filter((_) => !actConMap.has(_))
						.forEach((key) => {
							const connection = json[key];

							const container = document.createElement("div");
							if (typeof connection.icon_url === "string" && connection.icon_url) {
								const span = document.createElement("span");
								span.classList.add("conImg", "svgicon");
								span.style.setProperty("mask", cssUrl(connection.icon_url));
								//span.alt = key;
								container.append(span);
							} else {
								container.textContent = key.charAt(0).toUpperCase() + key.slice(1);
							}

							if (connection.enabled) {
								container.addEventListener("click", async () => {
									const connectionRes = await apiFetch(
										this.info.api + "/connections/" + key + "/authorize",
										{
											headers: this.headers,
										},
									).catch(() => undefined);
									if (!connectionRes?.ok) {
										await showRefusal(connectionRes);
										return;
									}
									const connectionJSON = await connectionRes.json().catch(() => null);
									const authorizeUrl = externalUrl(connectionJSON?.url);
									if (authorizeUrl) {
										window.open(authorizeUrl.href, "_blank", "noopener noreferrer");
									}
								});
							} else {
								container.classList.add("disabled");
							}

							connectionContainer.appendChild(container);
						});
					serverConnections
						.filter((_) => actConMap.has(_))
						.forEach((_) => {
							const con = actConMap.get(_);
							if (!con) return;
							const connectionObj = json[_];

							const actConDiv = document.createElement("div");
							actConDiv.classList.add("flexttb", "actConnectionDiv");
							const topRow = document.createElement("div");
							actConDiv.append(topRow);
							topRow.classList.add("flexltr");
							if (typeof connectionObj.icon_url === "string" && connectionObj.icon_url) {
								const span = document.createElement("span");
								span.classList.add("conImg", "svgicon");
								span.style.setProperty("mask", cssUrl(connectionObj.icon_url));
								//span.alt = key;
								topRow.append(span);
							}

							const nameDiv = document.createElement("div");
							nameDiv.classList.add("flexttb");

							const name = document.createElement("span");
							name.textContent = typeof con.name === "string" ? con.name : "";

							const serviceName = document.createElement("span");
							serviceName.textContent = _;

							nameDiv.append(name, serviceName);

							topRow.append(nameDiv);

							const input = document.createElement("input");
							input.type = "checkbox";
							input.checked = !!con.visibility;
							input.onchange = async () => {
								if (typeof con.id !== "string" || !con.id) return;
								const visibility = input.checked;
								const res = await apiFetch(
									this.info.api + "/users/@me/connections/" + con.type + "/" + con.id,
									{
										method: "PATCH",
										body: JSON.stringify({visibility}),
										headers: this.headers,
									},
								).catch(() => undefined);
								if (!res?.ok) {
									input.checked = !visibility;
									return showRefusal(res);
								}
							};

							const dispRow = document.createElement("div");
							dispRow.classList.add("flexltr");
							actConDiv.append(dispRow);

							const dispText = document.createElement("span");
							dispText.textContent = I18n.connections.display();
							dispRow.append(dispText, input);

							const remove = document.createElement("button");
							remove.textContent = I18n.connections.delete();
							actConDiv.append(remove);
							remove.onclick = () => {
								const d = new Dialog(I18n.connections.sure());
								d.options.addText(I18n.connections.sureDesc());
								const row = d.options.addOptions("", {ltr: true});
								row.addButtonInput("", I18n.yes(), async () => {
									if (typeof con.id !== "string" || !con.id) return;
									const res = await apiFetch(
										this.info.api + "/users/@me/connections/" + con.type + "/" + con.id,
										{
											method: "DELETE",
											headers: this.headers,
										},
									).catch(() => undefined);
									if (!res?.ok) return showRefusal(res);
									d.hide();
								});
								row.addButtonInput("", I18n.no(), () => {
									d.hide();
								});
								d.show();
							};

							actConDivCont.append(actConDiv);
						});
					if (failures.length > 0) {
						const text = await refusalText(failures[0]);
						if (seq !== remakeSeq) return;
						const note = document.createElement("p");
						note.textContent = text;
						actConDivCont.appendChild(note);
					}
				});
			};
			remake();
			connections.addHTMLArea(connectionContainer);
			connections.addHR();
			connections.addHTMLArea(actConDivCont);
		}

		if (this.isFeatureEnabled("oauth2_enabled")) {
			const authorizedApps = settings.addButton(I18n.oauth2.authorizedAppsTitle(), {
				noSubmit: true,
			});
			mountAuthorizedApps(authorizedApps, {
				api: this.info.api,
				cdn: this.info.cdn ?? "",
				headers: () => this.headers,
			});
		}

		{
			const manageSessions = settings.addButton(I18n.deviceManage.title());
			(async () => {
				const sorted = await this.fetchSessions();
				if (typeof sorted === "string") {
					manageSessions.addText(sorted);
					return;
				}
				const showAllBtn = document.createElement("button");
				showAllBtn.textContent = I18n.settings.showAll(" ( " + sorted.length + " )");
				showAllBtn.classList.add("sessionShowAll");
				const renderSessions = (all: boolean) => {
					manageSessions.removeAll();
					if (all) showAllBtn.remove();
					const toShow = all ? sorted : sorted.slice(0, 10);
					for (const session of toShow) {
						const div = document.createElement("div");
						div.classList.add("flexltr", "sessionDiv");

						const info = document.createElement("div");
						info.classList.add("flexttb");
						div.append(info);

						let line2 = "";
						const last = session.last_seen_location_info;
						if (last) {
							line2 += last.country_name;
							if (last.region) line2 += ", " + last.region;
							if (last.city) line2 += ", " + last.city;
						}
						if (line2) {
							line2 += " • ";
						}
						const format = new Intl.RelativeTimeFormat(I18n.locale, {style: "short"});
						const time = (Date.now() - +new Date(session.last_seen)) / 1000;
						if (time < 60) {
							line2 += format.format(-Math.floor(time), "seconds");
						} else if (time < 60 * 60) {
							line2 += format.format(-Math.floor(time / 60), "minutes");
						} else if (time < 60 * 60 * 24) {
							line2 += format.format(-Math.floor(time / 60 / 60), "hours");
						} else if (time < 60 * 60 * 24 * 7) {
							line2 += format.format(-Math.floor(time / 60 / 60 / 24), "days");
						} else if (time < 60 * 60 * 24 * 365) {
							line2 += format.format(-Math.floor(time / 60 / 60 / 24 / 7), "weeks");
						} else {
							line2 += format.format(-Math.floor(time / 60 / 60 / 24 / 365), "years");
						}
						const loc = document.createElement("span");
						loc.textContent = line2;
						info.append(loc);
						const r = manageSessions.addHTMLArea(div);
						div.onclick = () => {
							const sub = manageSessions.addSubOptions(I18n.deviceManage.manageDev());
							sub.addText(I18n.deviceManage.ip(session.last_seen_ip));
							sub.addText(I18n.deviceManage.last(session.approx_last_used_time));
							if (last) {
								sub.addText(I18n.deviceManage.estimateWarn());
								sub.addText(I18n.deviceManage.continent(last.continent_name));
								sub.addText(I18n.deviceManage.country(last.country_name));
								if (last.region) sub.addText(I18n.deviceManage.region(last.region));
								if (last.city) sub.addText(I18n.deviceManage.city(last.city));
								if (last.postal) sub.addText(I18n.deviceManage.postal(last.postal));
								sub.addText(I18n.deviceManage.longitude(last.longitude + ""));
								sub.addText(I18n.deviceManage.latitude(last.latitude + ""));
							}
							if (session.id !== this.session_id) {
								let loggingOut = false;
								sub.addButtonInput("", I18n.deviceManage.logout(), async () => {
									if (loggingOut) return;
									loggingOut = true;
									const res = await apiFetch(this.info.api + "/auth/sessions/logout", {
										method: "POST",
										headers: this.headers,
										body: JSON.stringify({
											session_id_hashes: [session.id_hash],
										}),
									}).catch(() => undefined);
									if (!res?.ok) {
										loggingOut = false;
										return showRefusal(res);
									}
									div.remove();
									r.html = document.createElement("div");
									manageSessions.returnFromSub();
								});
							} else sub.addText(I18n.deviceManage.curSes());
						};
					}
					if (!all && sorted.length > 10) {
						manageSessions.addHTMLArea(showAllBtn);
					}
				};
				renderSessions(false);
				showAllBtn.onclick = () => {
					renderSessions(true);
				};
			})();
		}

		{
			const deleteAccount = settings.addButton(I18n.localuser.deleteAccount()).addForm(
				"",
				async () => {
					await this.userinfo.remove();
					pageNav.go("/");
				},
				{
					headers: this.headers,
					method: "POST",
					fetchURL: this.info.api + "/users/@me/delete/",
					api: this.info.api,
					traditionalSubmit: false,
					submitText: I18n.localuser.deleteAccountButton(),
				},
			);
			const shrek = deleteAccount.addTextInput(
				I18n.localuser.areYouSureDelete(I18n.localuser.sillyDeleteConfirmPhrase()),
				"shrek",
			);
			const password = deleteAccount.addTextInput(I18n.localuser["password:"](), "password", {
				password: true,
			});
			deleteAccount.onErrorBody = (e) => {
				if (typeof e.message === "string") throw new FormError(password, e.message);
			};
			deleteAccount.addPreprocessor((obj) => {
				if ("shrek" in obj) {
					if (obj.shrek !== I18n.localuser.sillyDeleteConfirmPhrase()) {
						throw new FormError(shrek, I18n.localuser.mustTypePhrase());
					}
					delete obj.shrek;
				} else {
					throw new FormError(shrek, I18n.localuser.mustTypePhrase());
				}
			});
		}

		settings.addSection(sectionLabel("settingsCategories.user.application", "Application"));
		{
			const update = settings.addButton(I18n.localuser.updateSettings());
			let index = ServiceWorkerModeValues.indexOf(localSettings.serviceWorkerMode);
			if (index === -1) {
				index = 2;
			}
			const sw = update.addSelect(
				I18n.settings.updates.serviceWorkerMode.title(),
				() => {},
				ServiceWorkerModeValues.map((e) => I18n.settings.updates.serviceWorkerMode[e]()),
				{
					defaultIndex: index,
				},
			);
			sw.onchange = (e) => {
				SW.setMode(ServiceWorkerModeValues[e]);
			};
			update.addButtonInput("", I18n.localuser.CheckUpdate(), async () => {
				const result = await SW.checkUpdates();
				const text =
					result === "updated"
						? I18n.localuser.updatesYay()
						: result === "timedOut"
							? I18n.localuser.updateCheckTimedOut()
							: result === "unavailable"
								? I18n.localuser.updateCheckUnavailable()
								: I18n.localuser.noUpdates();
				const d = new Dialog("");
				d.options.addTitle(text);
				if (result === "updated") {
					d.options.addButtonInput("", I18n.localuser.refreshPage(), () => {
						pageNav.reload();
					});
				}
				d.show();
			});
			update.addButtonInput("", I18n.localuser.clearCache(), () => {
				SW.forceClear();
			});
		}

		const installP = installPGet();
		if (installP) {
			const c = settings.addButton(I18n.localuser.install());
			c.addText(I18n.localuser.installDesc());
			c.addButtonInput("", I18n.localuser.installJank(), async () => {
				//@ts-expect-error have to do this :3
				await installP.prompt();
			});
		}

		{
			const trusted = settings.addButton(I18n.localuser.trusted());
			trusted.addMDText(new MarkDown(I18n.localuser.trustedDesc()));

			const list = document.createElement("div");
			list.classList.add("flexttb");

			const createTrustedDomainRow = (domain: string) => {
				const div = document.createElement("div");
				div.classList.add("flexltr", "trustedDomain");

				const name = document.createElement("span");
				name.textContent = domain;

				const remove = document.createElement("button");
				remove.textContent = I18n.remove();
				remove.onclick = () => {
					MarkDown.saveTrusted();
					MarkDown.trustedDomains.delete(domain);
					MarkDown.saveTrusted(true);
					div.remove();
				};

				div.append(name, remove);
				list.append(div);
			};

			const addRow = document.createElement("div");
			addRow.classList.add("flexltr", "trustedDomainAdd");
			const addInput = document.createElement("input");
			addInput.type = "text";
			addInput.placeholder = I18n.localuser.trustedDomainPlaceholder();
			addInput.classList.add("trustedDomainInput");

			const addButton = document.createElement("button");
			addButton.textContent = I18n.add();
			const addDomain = () => {
				const domain = addInput.value.trim().toLowerCase();
				if (!domain) return;
				if (MarkDown.trustedDomains.has(domain)) {
					addInput.value = "";
					return;
				}
				MarkDown.trustedDomains.add(domain);
				MarkDown.saveTrusted();
				createTrustedDomainRow(domain);
				addInput.value = "";
			};
			addButton.onclick = addDomain;
			addInput.onkeydown = (event) => {
				if (event.key === "Enter") {
					event.preventDefault();
					addDomain();
				}
			};
			addRow.append(addInput, addButton);

			trusted.addHTMLArea(addRow);
			trusted.addHTMLArea(list);

			for (const thing of MarkDown.trustedDomains) {
				createTrustedDomainRow(thing);
			}
		}

		settings.addSection(
			sectionLabel("settingsCategories.user.developerOptions", "Developer Options"),
		);
		{
			const devPortal = settings.addButton(I18n.localuser.devPortal());

			apiFetch(this.info.api + "/teams", {
				headers: this.headers,
			})
				.catch(() => undefined)
				.then(async (teamsRes) => {
					// The teams list feeds one Create App <select>: a failed lookup degrades to the
					// personal team, silently — Settings must not modal over an optional panel.
					const parsed = (teamsRes?.ok ? await teamsRes.json().catch(() => null) : null) as
						{name: string}[] | null;
					const teams = Array.isArray(parsed) ? parsed : [];
					const button = devPortal.addButtonInput("", I18n.localuser.createApp(), () => {
						const form = devPortal.addSubForm(
							I18n.localuser.createApp(),
							(json: any) => {
								devPortal.returnFromSub();
								this.manageApplication(json.id, devPortal, () => {
									form.options.deleteElm(button);
								});
							},
							{
								fetchURL: this.info.api + "/applications",
								api: this.info.api,
								headers: this.headers,
								method: "POST",
							},
						);
						form.onErrorBody = (e) => {
							if (typeof e.message !== "string") return false;
							form.error("name", e.message);
							return true;
						};

						form.addTextInput(I18n.localuser.appName(), "name", {required: true});
						form.addSelect(
							I18n.localuser["team:"](),
							"team_id",
							[I18n.localuser.personalTeam(), ...teams.map((team: {name: string}) => team.name)],
							{defaultIndex: 0},
						);
					});

					const appListContainer = document.createElement("div");
					appListContainer.id = "app-list-container";
					apiFetch(this.info.api + "/applications", {
						headers: this.headers,
					})
						.catch(() => undefined)
						.then(async (res) => {
							// A refusal here used to modal on every Settings open; the panel says so
							// inline instead — the user opened Settings, not the dev portal.
							const sayInline = async (failed: Response | undefined) => {
								const note = document.createElement("p");
								// refusalText already wraps the reason in requestFailed — no second wrap.
								note.textContent = await refusalText(failed);
								appListContainer.appendChild(note);
							};
							if (!res?.ok) {
								await sayInline(res);
								return;
							}
							const json = (await res
								.clone()
								.json()
								.catch(() => null)) as
								| {
										cover_image: any;
										icon: any;
										id: string | undefined;
										name: string | number;
										bot: any;
								  }[]
								| null;
							if (!Array.isArray(json)) {
								await sayInline(res);
								return;
							}
							json.forEach((application) => {
								const container = document.createElement("div");

								if (application.cover_image || application.icon) {
									const cover = createImg(
										this.info.cdn +
											"/app-icons/" +
											application.id +
											"/" +
											(application.cover_image || application.icon) +
											".png" +
											new CDNParams({expectedSize: 256}),
									);
									cover.alt = "";
									cover.loading = "lazy";
									container.appendChild(cover);
								}

								const name = document.createElement("h2");
								name.textContent = application.name + (application.bot ? " (Bot)" : "");
								container.appendChild(name);

								container.addEventListener("click", async () => {
									this.manageApplication(application.id, devPortal, () => {
										appListContainer.remove();
									});
								});
								appListContainer.appendChild(container);
							});
						});
					devPortal.addHTMLArea(appListContainer);
				});
		}

		{
			const devSettings = settings.addButton(I18n.devSettings.name(), {noSubmit: true});
			devSettings.addText(I18n.devSettings.description());
			devSettings.addHR();
			const box1 = devSettings.addCheckboxInput(I18n.devSettings.logGateway(), () => {}, {
				initState: getDeveloperSettings().gatewayLogging,
			});
			box1.onchange = (e) => {
				const settings = getDeveloperSettings();
				settings.gatewayLogging = e;
				setDeveloperSettings(settings);
			};

			const box2 = devSettings.addCheckboxInput(I18n.devSettings.badUser(), () => {}, {
				initState: getDeveloperSettings().logBannedFields,
			});
			box2.onchange = (e) => {
				const settings = getDeveloperSettings();
				settings.logBannedFields = e;
				setDeveloperSettings(settings);
			};

			const box3 = devSettings.addCheckboxInput(I18n.devSettings.traces(), () => {}, {
				initState: getDeveloperSettings().showTraces,
			});
			box3.onchange = (e) => {
				const settings = getDeveloperSettings();
				settings.showTraces = e;
				setDeveloperSettings(settings);
			};

			const box4 = devSettings.addCheckboxInput(I18n.devSettings.cache(), () => {}, {
				initState: getDeveloperSettings().cacheSourceMaps,
			});
			box4.onchange = (e) => {
				const settings = getDeveloperSettings();
				settings.cacheSourceMaps = e;
				setDeveloperSettings(settings);
				SW.postMessage({code: "isDev", dev: e});
			};
			devSettings.addText(I18n.devSettings.cacheDesc());

			const box5 = devSettings.addCheckboxInput(I18n.devSettings.captureTrace(), () => {}, {
				initState: getDeveloperSettings().interceptApiTraces,
			});
			box5.onchange = (e) => {
				const settings = getDeveloperSettings();
				settings.interceptApiTraces = e;
				setDeveloperSettings(settings);
				SW.traceInit();
			};

			const box6 = devSettings.addCheckboxInput(I18n.devSettings.gatewayComp(), () => {}, {
				initState: getDeveloperSettings().gatewayCompression,
			});
			box6.onchange = (e) => {
				const settings = getDeveloperSettings();
				settings.gatewayCompression = e;
				setDeveloperSettings(settings);
				SW.traceInit();
			};

			devSettings.addButtonInput("", I18n.devSettings.clearWellKnowns(), () =>
				clearWellKnownsAndReload(() => {
					pageNav.reload(true);
				}),
			);
		}

		if (this.trace.length && getDeveloperSettings().showTraces) {
			const traces = settings.addButton(I18n.localuser.trace(), {
				noSubmit: true,
			});
			const traceArr = this.trace;

			const sel = traces.addSelect(
				"",
				() => {},
				this.trace.map((_) =>
					I18n.trace.traces(
						_.trace[0],
						_.trace[1].micros / 1000 + "",
						_.time.getHours() + ":" + _.time.getMinutes(),
					),
				),
			);
			function generateTraceHTML(trace: trace, indent: number): HTMLElement {
				const div = document.createElement("div");
				div.classList.add("traceDiv", "flexttb");

				const head = document.createElement("div");
				div.append(head);

				const title = document.createElement("h3");
				title.textContent = I18n.trace.totalTime(trace[1].micros / 1000 + "", trace[0]);
				const indents = document.createElement("span");
				indents.classList.add("visually-hidden");
				indents.textContent = "  ".repeat(indent);
				title.prepend(indents);
				head.append(title);

				if (!trace[1].calls) return div;

				let objs: {name: string; val: traceObj}[] = [];
				{
					const names = trace[1].calls.filter((_) => typeof _ === "string");
					const vals = trace[1].calls.filter((_) => _ instanceof Object);
					let i = 0;
					for (const name of names) {
						const val = vals[i];
						objs.push({name, val});
						i++;
					}
				}

				const bars = document.createElement("div");
				bars.classList.add("flexltr", "traceBars");

				const colors = ["red", "orange", "yellow", "lime", "blue", "indigo", "violet"];
				let i = 0;
				for (const thing of objs) {
					const bar = document.createElement("div");
					bar.style.setProperty(
						"flex-grow",
						Math.ceil((thing.val.micros / trace[1].micros) * 1000) + "",
					);
					bar.style.setProperty("background", colors[i % colors.length]);
					bars.append(bar);
					new Hover(I18n.trace.totalTime(thing.val.micros / 1000 + "", thing.name)).addEvent(bar);
					i++;
				}
				const body = document.createElement("div");
				div.append(body);
				head.append(bars);
				let dropped = false;
				head.onclick = () => {
					if (!trace[1].calls) return;
					if (dropped) {
						dropped = false;
						body.innerHTML = "";
						return;
					}

					let i = 0;
					for (const obj of objs) {
						body.append(generateTraceHTML([obj.name, obj.val], indent + 1));
						i++;
					}
					dropped = true;
				};

				div.classList.add("dropDownTrace");
				head.classList.add("traceHead");
				return div;
			}
			const blank = document.createElement("div");
			traces.addHTMLArea(blank);
			const updateInfo = () => {
				const trace = traceArr[sel.index];
				blank.innerHTML = "";
				blank.append(generateTraceHTML(trace.trace, 0));
			};
			sel.onchange = () => {
				updateInfo();
			};
			updateInfo();
		}

		settings.addSection(sectionLabel("settingsCategories.user.instanceInfo", "Instance Info"));
		{
			const jankInfo = settings.addButton(I18n.jankInfo());
			const logoWrap = document.createElement("div");
			logoWrap.append(createBrandLogoSvg({size: 128}));
			jankInfo.addHTMLArea(logoWrap);
			jankInfo.addHTMLArea(creditLine(I18n.sourceOffer, __SOURCE_URL__));
			const rightsAllow = this.rights.allow + "";
			const clientDesc = jankInfo.addMDText(
				new MarkDown(I18n.clientDesc("dev", window.location.origin, rightsAllow), undefined),
			);
			// Fetch the build revision asynchronously so a stalled /getupdates probe never blocks
			// opening Settings (TASK-253).
			void fetch("/getupdates", {cache: "no-store"})
				.then(async (response) => {
					if (!response.ok) return;
					const text = (await response.text()).trim();
					if (text && !text.toLowerCase().startsWith("<!doctype html") && !text.includes("<html")) {
						clientDesc.setText(
							new MarkDown(I18n.clientDesc(text, window.location.origin, rightsAllow), undefined),
						);
					}
				})
				.catch(() => {});
			jankInfo.addButtonInput("", I18n.changelog.viewButton(), () => {
				showChangelogPopup({force: true});
			});
		}

		if (
			this.rights.hasPermission("OPERATOR") ||
			this.rights.hasPermission("CREATE_REGISTRATION_TOKENS")
		) {
			const manageInstance = settings.addButton(I18n.localuser.manageInstance());
			if (this.rights.hasPermission("OPERATOR")) {
				manageInstance.addButtonInput("", I18n.manageInstance.stop(), () => {
					const menu = new Dialog("");
					const options = menu.float.options;
					options.addTitle(I18n.manageInstance.AreYouSureStop());
					const yesno = options.addOptions("", {ltr: true});
					yesno.addButtonInput("", I18n.yes(), async () => {
						menu.hide();
						const res = await apiFetch(this.info.api + "/stop", {
							headers: this.headers,
							method: "POST",
						}).catch(() => undefined);
						if (!res?.ok) await showRefusal(res);
					});
					yesno.addButtonInput("", I18n.no(), () => {
						menu.hide();
					});
					menu.show();
				});
			}
			if (this.rights.hasPermission("CREATE_REGISTRATION_TOKENS")) {
				manageInstance.addButtonInput("", I18n.manageInstance.createTokens(), () => {
					const tokens = manageInstance.addSubOptions(I18n.manageInstance.createTokens(), {
						noSubmit: true,
					});
					const count = tokens.addTextInput(I18n.manageInstance.count(), () => {}, {
						initText: "1",
					});
					const length = tokens.addTextInput(I18n.manageInstance.length(), () => {}, {
						initText: "32",
					});
					const format = tokens.addSelect(
						I18n.manageInstance.format(),
						() => {},
						[
							I18n.manageInstance.TokenFormats.JSON(),
							I18n.manageInstance.TokenFormats.plain(),
							I18n.manageInstance.TokenFormats.URLs(),
						],
						{
							defaultIndex: 2,
						},
					);
					format.watchForChange((e) => {
						if (e !== 2) {
							urlOption.removeAll();
						} else {
							makeURLMenu();
						}
					});
					const urlOption = tokens.addOptions("");
					const urlOptionsJSON = {
						url: window.location.origin,
						type: "Jank",
					};
					function makeURLMenu() {
						urlOption
							.addTextInput(I18n.manageInstance.clientURL(), () => {}, {
								initText: urlOptionsJSON.url,
							})
							.watchForChange((str) => {
								urlOptionsJSON.url = str;
							});
						urlOption
							.addSelect(
								I18n.manageInstance.regType(),
								() => {},
								["Jank", I18n.manageInstance.genericType()],
								{
									defaultIndex: ["Jank", "generic"].indexOf(urlOptionsJSON.type),
								},
							)
							.watchForChange((i) => {
								urlOptionsJSON.type = ["Jank", "generic"][i];
							});
					}
					makeURLMenu();
					tokens.addButtonInput("", I18n.manageInstance.create(), async () => {
						const params = new URLSearchParams();
						params.set("count", count.value);
						params.set("length", length.value);
						const res = await apiFetch(
							this.info.api + "/auth/generate-registration-tokens?" + params.toString(),
							{
								headers: this.headers,
							},
						).catch(() => undefined);
						if (!res?.ok) {
							await showRefusal(res);
							return;
						}
						const json = (await res
							.clone()
							.json()
							.catch(() => null)) as {tokens: string[]} | null;
						if (!json) {
							// A 200 that isn't the promised shape: say so, don't die silently.
							await showRefusal(res);
							return;
						}
						if (format.index === 0) {
							pre.textContent = JSON.stringify(json.tokens);
						} else if (format.index === 1) {
							pre.textContent = json.tokens.join("\n");
						} else if (format.index === 2) {
							if (urlOptionsJSON.type === "Jank") {
								const options = new URLSearchParams();
								options.set("instance", this.info.wellknown);
								pre.textContent = json.tokens
									.map((token) => {
										options.set("token", token);
										return `${urlOptionsJSON.url}/register?` + options.toString();
									})
									.join("\n");
							} else {
								const options = new URLSearchParams();
								pre.textContent = json.tokens
									.map((token) => {
										options.set("token", token);
										return `${urlOptionsJSON.url}/register?` + options.toString();
									})
									.join("\n");
							}
						}
					});
					tokens.addButtonInput("", I18n.manageInstance.copy(), async () => {
						try {
							if (pre.textContent) {
								await navigator.clipboard.writeText(pre.textContent);
							}
						} catch (err) {
							console.error(err);
						}
					});
					const pre = document.createElement("pre");
					tokens.addHTMLArea(pre);
				});
			}
		}

		{
			const instanceInfo = settings.addButton(I18n.instanceInfo.name());
			apiFetch(this.info.api + "/policies/instance/")
				.catch(() => undefined)
				.then(async (_) => {
					if (!_?.ok) {
						instanceInfo.addText(await refusalText(_));
						return null;
					}
					const json = (await _.clone()
						.json()
						.catch(() => null)) as {
						instanceName: string;
						instanceDescription: string | null;
						frontPage: string | null;
						tosPage: string | null;
						correspondenceEmail: string | null;
						correspondenceUserID: string | null;
						image: string | null;
						instanceId: string;
						autoCreateBotUsers: false;
						publicUrl: string | null;
					} | null;
					if (!json || typeof json !== "object" || Array.isArray(json)) {
						instanceInfo.addText(await refusalText(_));
						return null;
					}
					return json;
				})
				.then((json) => {
					if (!json) return;
					if (typeof json.instanceName === "string") instanceInfo.addTitle(json.instanceName);
					if (typeof json.correspondenceEmail === "string" && json.correspondenceEmail) {
						const a = document.createElement("a");
						a.target = "_blank";
						a.rel = "noreferrer";
						a.href = "mailto:" + json.correspondenceEmail;
						a.textContent = I18n.instanceInfo.contact();
						instanceInfo.addHTMLArea(a);
					}
					if (typeof json.tosPage === "string" && json.tosPage)
						instanceInfo.addMDText(new MarkDown(I18n.instanceInfo.tosPage(json.tosPage)));
					if (typeof json.publicUrl === "string" && json.publicUrl)
						instanceInfo.addMDText(new MarkDown(I18n.instanceInfo.publicUrl(json.publicUrl)));
					if (typeof json.frontPage === "string" && json.frontPage)
						instanceInfo.addMDText(new MarkDown(I18n.instanceInfo.frontPage(json.frontPage)));
					if (
						this.isFeatureEnabled("security_statsWorldReadable") ||
						this.rights?.hasPermission("OPERATOR")
					) {
						instanceInfo.addButtonInput("", I18n.instInfo(), () => {
							this.instanceStats();
						});
					}
				});
		}
		settings.show();
	}
	readonly botTokens: Map<string, string> = new Map();
	/** Creates the application's bot and keeps its token; a refusal says so. True when created. */
	async addBot(appId: string) {
		const res = await apiFetch(this.info.api + "/applications/" + appId + "/bot", {
			method: "POST",
			headers: this.headers,
		}).catch(() => undefined);
		const body = res?.ok
			? ((await res
					.clone()
					.json()
					.catch(() => null)) as {token?: unknown} | null)
			: null;
		if (typeof body?.token !== "string") {
			await showRefusal(res);
			return false;
		}
		this.botTokens.set(appId, body.token);
		return true;
	}
	async manageApplication(appId = "", container: Options, deleteButton: () => void) {
		if (this.perminfo.applications) {
			for (const item of Object.keys(this.perminfo.applications)) {
				this.botTokens.set(item, this.perminfo.applications[item]);
			}
		}
		const res = await apiFetch(this.info.api + "/applications/" + appId, {
			headers: this.headers,
		}).catch(() => undefined);
		if (!res?.ok) {
			await showRefusal(res);
			return;
		}
		const json = await res
			.clone()
			.json()
			.catch(() => null);
		if (typeof json?.name !== "string") {
			// A 200 that isn't the promised shape is a failed request, not "no application".
			await showRefusal(res);
			return;
		}
		// The read is live: the PATCH answer carries the stored (masked) flags, so a second
		// save in this form session folds onto it instead of the boot-time read, and the
		// delta baseline moves to the last save — "changed" means changed since then, or a
		// toggle switched back to its starting value would be silently dropped.
		let readFlags = json.flags;
		const form = container.addSubForm(
			json.name,
			(res: any) => {
				if (res && isFlagsValue(res.flags)) {
					readFlags = res.flags;
					for (const [name, , box] of intents) {
						initStates[name] = intentShown(res.flags, name);
						if (box.value === sentStates[name]) box.setState(initStates[name]);
						// A valid answer makes the boxes savable, even if the boot read wasn't.
						box.setDisabled(false);
					}
					intentsUnreadable?.setText("");
				}
			},
			{
				fetchURL: this.info.api + "/applications/" + appId,
				api: this.info.api,
				method: "PATCH",
				headers: this.headers,
				traditionalSubmit: true,
				onlyChanged: true,
				mfaRetry: this.mfaRetry(),
			},
		);
		form.addTextInput(I18n.localuser.appName(), "name", {initText: json.name});
		form.addMDInput(I18n.localuser.description(), "description", {
			initText: json.description,
		});
		form.addImageInput(I18n.localuser.appIcon(), "icon", {
			clear: true,
			initImg: json.icon
				? this.info.cdn +
					"/app-icons/" +
					appId +
					"/" +
					json.icon +
					new CDNParams({expectedSize: 96})
				: "",
		});
		form.addTextInput(I18n.localuser.privacyPolcyURL(), "privacy_policy_url", {
			initText: json.privacy_policy_url,
		});
		form.addText(I18n.localuser.appID(appId));
		form.addButtonInput("", I18n.localuser.showSecret(), () => {
			const opt = form.addSubOptions(I18n.localuser.secret());
			opt.addText(I18n.localuser.clientSecret(json.verify_key));
		});
		form.addTextInput(I18n.localuser.TOSURL(), "terms_of_service_url", {
			initText: json.terms_of_service_url,
		});
		form.addCheckboxInput(I18n.localuser.publicAvaliable(), "bot_public", {
			initState: json.bot_public,
		});
		form.addCheckboxInput(I18n.localuser.requireCode(), "bot_require_code_grant", {
			initState: json.bot_require_code_grant,
		});
		const validFlags = isFlagsValue(json.flags);
		// The three privileged intents a self-serve app may toggle: shown on when either of the
		// intent's bits is set, and folded into flags replacing only the limited bits — the
		// checkbox fields below are form-local names the preprocessor strips before the PATCH.
		// The failure is gateway close code 4014 (disallowed intents).
		form.addText(I18n.localuser.intentsHint());
		const intentsUnreadable = !validFlags
			? form.addText(I18n.localuser.intentsUnreadable())
			: undefined;
		const intents = (
			[
				["presence", "intent_presence", I18n.localuser.intentPresence()],
				["guildMembers", "intent_members", I18n.localuser.intentGuildMembers()],
				["messageContent", "intent_content", I18n.localuser.intentMessageContent()],
			] as const
		).map(
			([name, field, label]) =>
				[
					name,
					field,
					form.addCheckboxInput(label, field, {
						initState: validFlags && intentShown(json.flags, name),
						disabled: !validFlags,
					}),
				] as const,
		);
		// The init states are the delta baseline: only a toggle the user CHANGED moves its
		// limited bit, so an untouched full-bit-only grant never gains one on an unrelated
		// save — the owner's later revocation of the full bit then really ends the intent.
		const initStates = Object.fromEntries(
			intents.map(([name, , box]) => [name, box.value]),
		) as Record<IntentName, boolean>;
		// What the last PATCH carried per box: the boxes stay editable while it's in flight,
		// so the refresh moves only a box the user hasn't touched since; a box they changed
		// keeps their value and counts as a change against the new baseline.
		let sentStates = {...initStates};
		// The intent_* fields are form-local names: the preprocessor deletes them before the
		// PATCH, and folds them into flags only when an intent toggle changed and the read
		// carries a valid flags integer (an invalid or missing read, or a save that touched no
		// intent toggle, PATCHes no flags key at all). addPreprocessor replaces, never chains:
		// a second one on this form would silently drop this fold and leak the keys (the wiring
		// test pins their absence).
		form.addPreprocessor((obj: any) => {
			sentStates = Object.fromEntries(intents.map(([name, field]) => [name, obj[field]])) as Record<
				IntentName,
				boolean
			>;
			const changed = intents.some(([name, field]) => obj[field] !== initStates[name]);
			if (changed && isFlagsValue(readFlags)) {
				const read = readFlags;
				// When another toggle changed, unchanged ones keep their bit as it stands in `read`.
				obj.flags = foldIntentFlags(
					read,
					Object.fromEntries(
						intents.map(([name, field]) => [
							name,
							obj[field] === initStates[name]
								? (read & INTENT_LIMITED_BITS[name]) !== 0
								: obj[field],
						]),
					) as Record<IntentName, boolean>,
				);
			}
			for (const [, field] of intents) {
				delete obj[field];
			}
		});
		form.addButtonInput("", I18n.localuser[json.bot ? "manageBot" : "addBot"](), async () => {
			if (!json.bot) {
				if (!confirm(I18n.localuser.confirmAddBot())) {
					return;
				}
				if (!(await this.addBot(appId))) return;
			}
			this.manageBot(appId, form);
		});
		form.addButtonInput("", I18n.applications.delete(), () => {
			const sub = form.addSubForm(
				I18n.applications.delete(),
				() => {
					deleteButton();
					container.returnFromSub();
				},
				{
					fetchURL: this.info.api + "/applications/" + appId + "/delete",
					api: this.info.api,
					method: "POST",
					headers: this.headers,
					submitText: I18n.delete(),
					mfaRetry: this.mfaRetry(),
				},
			);
			sub.addText(I18n.applications.sure(isolate(json.name)));
		});
	}
	/** For an owner action the server gates on a body second-factor code (deleting a guild): a
	 * code field when two-factor is on, a wrong code shown there. Without it (turned on
	 * elsewhere since) the server's message shows. */
	addOwnerCode(form: Form) {
		if (!this.mfa_enabled) return;
		form.addTextInput(I18n.localuser["2faCode:"](), "code", {required: true});
		form.onErrorBody = (e) => {
			if (e.code !== 60008) return false;
			form.error("code", I18n.localuser.badCode());
			return true;
		};
	}
	async manageBot(appId = "", container: Form) {
		const res = await apiFetch(this.info.api + "/applications/" + appId, {
			headers: this.headers,
		}).catch(() => undefined);
		if (!res?.ok) {
			await showRefusal(res);
			return;
		}
		const json = await res
			.clone()
			.json()
			.catch(() => null);
		if (typeof json?.name !== "string") {
			// A 200 that isn't the promised shape is a failed request, not "no bot".
			await showRefusal(res);
			return;
		}
		if (!json.bot) {
			return alert(I18n.localuser.confuseNoBot());
		}
		const bot: User = new User(json.bot, this);
		const form = container.addSubForm(I18n.localuser.editingBot(isolate(bot.username)), () => {}, {
			method: "PATCH",
			fetchURL: this.info.api + "/applications/" + appId + "/bot",
			api: this.info.api,
			headers: this.headers,
			traditionalSubmit: true,
			onlyChanged: true,
		});
		form.addTextInput(I18n.localuser.botUsername(), "username", {
			initText: bot.username,
		});
		form.addImageInput(I18n.localuser.botAvatar(), "avatar", {
			initImg: bot.getpfpsrc(),
			clear: true,
		});
		form.addButtonInput("", I18n.localuser.resetToken(), () => {
			// Through a form, so a refusal shows and a 60003 challenge prompts for MFA and retries.
			const sub = form.addSubForm(
				I18n.localuser.resetToken(),
				(updateJSON) => {
					const {token} = updateJSON as {token: string};
					text.setText(I18n.localuser.tokenDisplay(token));
					this.botTokens.set(appId, token);
					if (this.perminfo.applications[appId]) {
						this.perminfo.applications[appId] = token;
					}
					form.options.returnFromSub();
				},
				{
					fetchURL: this.info.api + "/applications/" + appId + "/bot/reset",
					api: this.info.api,
					submitText: I18n.localuser.resetToken(),
					method: "POST",
					headers: this.headers,
					mfaRetry: this.mfaRetry(),
				},
			);
			sub.addText(I18n.localuser.confirmReset());
		});
		const text = form.addText(
			I18n.localuser.tokenDisplay(
				this.botTokens.has(appId) ? (this.botTokens.get(appId) as string) : "*****************",
			),
		);
		const check = form.addOptions("", {noSubmit: true});
		if (!this.perminfo.applications) {
			this.perminfo.applications = {};
		}
		const checkbox = check.addCheckboxInput(I18n.localuser.saveToken(), () => {}, {
			initState: !!this.perminfo.applications[appId],
		});
		checkbox.watchForChange((_) => {
			if (_) {
				if (this.botTokens.has(appId)) {
					this.perminfo.applications[appId] = this.botTokens.get(appId);
				} else {
					alert(I18n.localuser.noToken());
					checkbox.setState(false);
				}
			} else {
				delete this.perminfo.applications[appId];
			}
		});
		form.addButtonInput("", I18n.localuser.advancedBot(), () => {
			const token = this.botTokens.get(appId);
			if (token) {
				const botc = new Bot(bot, token, this);
				botc.settings();
			}
		});
		form.addButtonInput("", I18n.localuser.botInviteCreate(), () => {
			Bot.InviteMaker(appId, form, this.info);
		});
	}
	//TODO make this an option
	readonly autofillregex = Object.freeze(/(^|\s|\n)[@#:]([a-zA-Z0-9]*)$/i);
	mdBox() {
		const typebox = document.getElementById("typebox") as CustomHTMLDivElement;
		const typeMd = typebox.markdown;
		typeMd.owner = this;
		// The send button shows for text or a pending attachment: a phone has no Enter to send
		// an attachment alone.
		const pending = document.getElementById("pasteimage");
		// What the box holds: onUpdate's `str` stops at the caret, and with no caret in the box it's
		// left over from another box, and MarkDown's own text lags while a word is being composed. A
		// slash command draws its option fields in the box, so there it's MarkDown's.
		const updateSend = () => {
			const text = typeMd.boxEnabled ? MarkDown.gatherBoxText(typebox) : typeMd.rawString;
			const hasText = !!text && text !== "\n";
			typebox.parentElement!.classList.toggle("noConent", !hasText && !pending?.childElementCount);
		};
		typeMd.onUpdate = (str, pre) => {
			this.search(document.getElementById("searchOptions") as HTMLDivElement, typeMd, str, pre);
			updateSend();
		};
		// onUpdate waits until a composed word is done, which would leave a one-word message with no
		// send button. `oninput` because mdBox runs again on every READY.
		typebox.oninput = updateSend;
		// The composer is shared across accounts: what changed while no session watched it counts.
		updateSend();
		// mdBox runs on every READY (reconnects too): replace the watcher rather than stack them.
		this.pendingWatcher?.disconnect();
		if (pending) {
			this.pendingWatcher = new MutationObserver(updateSend);
			this.pendingWatcher.observe(pending, {childList: true});
		}
	}
	private pendingWatcher?: MutationObserver;
	/** Stops watching the shared composer, e.g. when an account switch unloads this session. */
	disconnectComposer() {
		this.pendingWatcher?.disconnect();
		this.pendingWatcher = undefined;
	}
	async pinnedClick(rect: DOMRect, opener?: HTMLElement) {
		if (!this.channelfocus) return;
		await this.channelfocus.pinnedClick(rect, opener);
	}
	async makeStickerBox(rect: DOMRect) {
		const sticker = await Sticker.stickerPicker(
			-0 + rect.right - window.innerWidth,
			-20 + rect.top - getViewportHeight(),
			this,
		);
		if (!sticker) return;
		this.favorites.addStickerFreq(sticker.id);
		if (this.channelfocus) {
			this.channelfocus.sendMessage("", {
				embeds: [],
				attachments: [],
				sticker_ids: [sticker.id],
				replyingto: this.channelfocus.replyingto,
			});
			this.channelfocus.replyingto = null;
		}
	}

	async makeGifBox(rect: DOMRect) {
		interface fullgif {
			id: string;
			title: string;
			url: string;
			src: string;
			gif_src: string;
			width: number;
			height: number;
			preview: string;
		}
		type PickerCategory = {name: string; query?: string; src: string};
		type PickerGif = {
			src: string;
			preview?: string;
			width: number;
			height: number;
			title?: string;
		};
		const menu = document.createElement("div");
		menu.classList.add("flexttb", "gifmenu");
		menu.style.bottom = getViewportHeight() - rect.top + 15 + "px";
		menu.style.right = window.innerWidth - rect.right + "px";
		document.body.append(menu);
		Contextmenu.keepOnScreen(menu);
		Contextmenu.declareMenu(menu);

		let closed = false;
		let searchTimer: ReturnType<typeof setTimeout> | undefined;
		let providerAbort: AbortController | undefined;
		let searchAbort: AbortController | undefined;
		const cancelPendingSearch = () => {
			if (searchTimer !== undefined) {
				clearTimeout(searchTimer);
				searchTimer = undefined;
			}
		};
		const abortProvider = () => {
			providerAbort?.abort();
			providerAbort = undefined;
		};
		const abortSearch = () => {
			searchAbort?.abort();
			searchAbort = undefined;
		};
		Contextmenu.onClose(menu, () => {
			closed = true;
			cancelPendingSearch();
			abortProvider();
			abortSearch();
		});
		const isAlive = () => !closed && menu.isConnected && !menu.classList.contains("removeElm");
		const safeRefreshUrl = async (url: string): Promise<string> => {
			if (isKlipyMediaUrl(url) || typeof this.refreshIfNeeded !== "function") return url;
			try {
				return await this.refreshIfNeeded(url);
			} catch {
				return url;
			}
		};

		const makeNoticeDiv = (text: string) => {
			const div = document.createElement("div");
			div.setAttribute("role", "status");
			div.setAttribute("aria-live", "polite");
			div.style.margin = "auto";
			div.style.padding = "16px";
			div.style.textAlign = "center";
			const msg = document.createElement("p");
			msg.textContent = text;
			div.appendChild(msg);
			return div;
		};
		const makeErrorDiv = (unavailable: boolean) =>
			makeNoticeDiv(unavailable ? I18n.gifsUnavailable() : I18n.failedToLoadGifs());

		if (this.gifProvidersLoaded && !this.gifProviders.length) {
			menu.append(makeErrorDiv(true));
			return;
		}
		if (!this.gifProvidersLoaded && !this.gifProviders.length && !this.gifProvidersInFlight) {
			this.refreshGifProviders(false);
		}

		const providers = this.gifProviders.length ? this.gifProviders : ["klipy"];
		let selectedProvider = providers[0];

		let tabBar: HTMLDivElement | undefined;
		const tabButtons: HTMLButtonElement[] = [];
		const markPicked = (btn: HTMLButtonElement, picked: boolean) => {
			btn.classList.toggle("active", picked);
			btn.setAttribute("aria-pressed", String(picked));
		};

		const clearBody = () => {
			for (const child of [...menu.children]) {
				if (child !== tabBar) child.remove();
			}
		};

		const fetchTrending = async (
			provider: string,
			signal: AbortSignal,
		): Promise<{categories: PickerCategory[]; gifs: PickerGif[]} | undefined> => {
			if (isKlipyProvider(provider)) {
				try {
					const keyInfo = await this.getKlipyKey();
					if (!keyInfo || signal.aborted) return undefined;
					const onAuthError = () => this.invalidateKlipyKey(keyInfo.gen);
					const [categories, trendingGifs] = await Promise.all([
						fetchKlipyCategories(keyInfo.key, I18n.lang, signal, onAuthError),
						fetchKlipyTrending(keyInfo.key, I18n.lang, 24, signal, onAuthError),
					]);
					if (!categories && !trendingGifs) return undefined;
					return {categories: categories ?? [], gifs: trendingGifs ?? []};
				} catch {
					return undefined;
				}
			}
			try {
				const res = await apiFetch(
					this.info.api +
						"/gifs/trending?" +
						new URLSearchParams([
							["locale", I18n.lang],
							["provider", provider],
						]),
					{headers: this.headers, signal},
				);
				if (!res.ok) return undefined;
				const data = (await res.json()) as {
					categories?: {name: string; src: string}[];
					gifs?: fullgif[];
				};
				if (!data || typeof data !== "object") return undefined;
				return {
					categories: Array.isArray(data.categories) ? data.categories : [],
					gifs: Array.isArray(data.gifs)
						? data.gifs.map((gif) => ({
								src: gif.gif_src,
								width: gif.width,
								height: gif.height,
								title: gif.title,
							}))
						: [],
				};
			} catch {
				return undefined;
			}
		};

		const gifbox = document.createElement("div");
		gifbox.classList.add("gifbox");
		const search = document.createElement("input");
		search.classList.add("searchGifBar");
		const setSearchLabel = (provider: string) => {
			const label = I18n.searchGifs(isKlipyProvider(provider) ? "KLIPY" : provider);
			search.placeholder = label;
			search.setAttribute("aria-label", label);
		};
		setSearchLabel(selectedProvider);

		let gifs: HTMLDivElement = gifbox;
		const placeGifs = (target: HTMLDivElement, gifReturns: PickerGif[]) => {
			const width = menu.getBoundingClientRect().width;
			let left = 0;
			let right = width < 370 ? Infinity : 0;
			for (const gif of gifReturns) {
				const div = document.createElement("div");
				div.classList.add("gifBox");
				const previewSrc = gif.preview ?? gif.src;
				const img = createImg(previewSrc);
				void safeRefreshUrl(previewSrc).then((url) => {
					if (url === previewSrc || !img.isConnected || !isAlive()) return;
					img.setSrcs(url);
				});
				if (gif.title) img.alt = gif.title;
				const gifWidth = gif.width > 0 ? gif.width : 196;
				const gifHeight = gif.height > 0 ? gif.height : 196;
				const scale = gifWidth / 196;

				img.width = gifWidth / scale;
				img.height = gifHeight / scale;
				div.append(img);

				const star = document.createElement("span");
				star.classList.add("svg-gifstar");
				if (this.favorites.hasGif(gif.src)) {
					star.classList.add("favorited");
				}
				div.append(star);

				star.onclick = (e) => {
					e.stopImmediatePropagation();
					if (this.favorites.hasGif(gif.src)) {
						star.classList.remove("favorited");
						this.favorites.unfavoriteGif(gif.src);
					} else {
						star.classList.add("favorited");
						this.favorites.favoriteGif(gif.src, {
							src: gif.src,
							width: gifWidth,
							height: gifHeight,
						});
					}
				};

				if (left <= right) {
					div.style.top = left + "px";
					left += Math.ceil(img.height) + 10;
					div.style.left = "5px";
				} else {
					div.style.top = right + "px";
					right += Math.ceil(img.height) + 10;
					div.style.left = "210px";
				}

				target.append(div);

				div.onclick = () => {
					if (this.channelfocus) {
						this.channelfocus.sendMessage(gif.src, {
							embeds: [],
							attachments: [],
							sticker_ids: [],
							replyingto: this.channelfocus.replyingto,
						});
						closed = true;
						cancelPendingSearch();
						abortProvider();
						abortSearch();
						if (Contextmenu.currentmenu === menu) {
							Contextmenu.declareMenu();
						} else {
							menu.remove();
						}
						this.channelfocus.replyingto = null;
					}
				};
			}
			target.style.height = (right == Infinity ? left : Math.max(left, right)) + "px";
		};

		let providerSeq = 0;
		let searchSeq = 0;

		const searchBox = async (provider: string) => {
			cancelPendingSearch();
			abortSearch();
			if (!isAlive() || provider !== selectedProvider) return;
			const reqSeq = ++searchSeq;
			gifs.remove();
			if (search.value === "") {
				menu.append(gifbox);
				gifs = gifbox;
				return;
			}
			gifs = document.createElement("div");
			gifs.classList.add("gifbox");
			menu.append(gifs);
			const sValue = search.value;
			const target = gifs;
			const controller = new AbortController();
			searchAbort = controller;
			let results: PickerGif[] | null;
			if (isKlipyProvider(provider)) {
				try {
					const keyInfo = await this.getKlipyKey();
					results =
						keyInfo && !controller.signal.aborted
							? await fetchKlipySearch(keyInfo.key, sValue, I18n.lang, 50, controller.signal, () =>
									this.invalidateKlipyKey(keyInfo.gen),
								)
							: null;
				} catch {
					results = null;
				}
			} else {
				try {
					const res = await apiFetch(
						this.info.api +
							"/gifs/search?" +
							new URLSearchParams([
								["locale", I18n.lang],
								["q", sValue],
								["limit", "500"],
								["provider", provider],
							]),
						{headers: this.headers, signal: controller.signal},
					);
					if (!res.ok) {
						results = null;
					} else {
						const raw = (await res.json()) as fullgif[];
						results = Array.isArray(raw)
							? raw.map((gif) => ({
									src: gif.gif_src,
									width: gif.width,
									height: gif.height,
									title: gif.title,
								}))
							: null;
					}
				} catch {
					results = null;
				}
			}
			if (
				reqSeq !== searchSeq ||
				sValue !== search.value ||
				provider !== selectedProvider ||
				!isAlive()
			) {
				return;
			}
			if (!results) {
				target.append(makeErrorDiv(isKlipyProvider(provider)));
				return;
			}
			placeGifs(target, results);
		};

		search.oninput = () => {
			cancelPendingSearch();
			if (!isAlive()) return;
			searchTimer = setTimeout(() => {
				searchTimer = undefined;
				if (!isAlive() || !search.isConnected) return;
				void searchBox(selectedProvider);
			}, 350);
		};

		const openCollection = (titleText: string, items: PickerGif[]) => {
			cancelPendingSearch();
			abortSearch();
			++searchSeq;
			search.remove();
			gifs.remove();
			gifs = document.createElement("div");
			gifs.classList.add("gifbox");

			const titleDiv = document.createElement("div");
			titleDiv.classList.add("flexltr", "title");

			const back = document.createElement("span");
			back.classList.add("svg-leftArrow");
			back.setAttribute("aria-label", I18n.search.back());
			actAsButton(back);
			back.onclick = (e) => {
				e.stopImmediatePropagation();
				titleDiv.remove();
				gifs.remove();
				search.value = "";
				gifs = gifbox;
				menu.append(search, gifbox);
				search.focus();
			};

			const heading = document.createElement("h3");
			heading.textContent = titleText;
			titleDiv.append(back, heading);

			menu.append(titleDiv, gifs);
			placeGifs(gifs, items);
		};

		const populateGifbox = async (
			provider: string,
			data: {categories: PickerCategory[]; gifs: PickerGif[]},
			isCurrent: () => boolean,
		) => {
			const frag = document.createDocumentFragment();
			const favs = this.favorites.favoriteGifs();
			if (favs.length) {
				for (const fav of favs) {
					void safeRefreshUrl(fav.src).then((refreshed) => {
						fav.src = refreshed;
					});
				}
				const firstFavSrc = await safeRefreshUrl(favs[0].src);
				if (!isCurrent()) return false;

				const div = document.createElement("div");
				div.classList.add("gifPreviewBox");
				const img = document.createElement("img");
				img.src = firstFavSrc;
				const title = document.createElement("span");
				title.textContent = I18n.favoriteGifs();
				div.append(img, title);
				frag.append(div);
				div.onclick = (e) => {
					e.stopImmediatePropagation();
					if (!isCurrent()) return;
					openCollection(I18n.favoriteGifs(), favs);
				};
			}
			if (data.gifs.length) {
				const div = document.createElement("div");
				div.classList.add("gifPreviewBox");
				const img = document.createElement("img");
				img.src = data.gifs[0].preview ?? data.gifs[0].src;
				const title = document.createElement("span");
				title.textContent = I18n.trendingGifs();
				div.append(img, title);
				frag.append(div);
				div.onclick = (e) => {
					e.stopImmediatePropagation();
					if (!isCurrent()) return;
					openCollection(I18n.trendingGifs(), data.gifs);
				};
			}
			for (const category of data.categories) {
				const div = document.createElement("div");
				div.classList.add("gifPreviewBox");
				const img = document.createElement("img");
				img.src = category.src;
				const title = document.createElement("span");
				title.textContent = category.name;
				div.append(img, title);
				frag.append(div);
				div.onclick = (e) => {
					e.stopImmediatePropagation();
					if (provider !== selectedProvider || !isCurrent()) return;
					cancelPendingSearch();
					search.value = category.query ?? category.name;
					void searchBox(provider);
				};
			}
			if (!isCurrent()) return false;
			gifbox.replaceChildren(frag);
			return true;
		};

		const loadProvider = async (provider: string, focusSearch = false) => {
			cancelPendingSearch();
			abortProvider();
			abortSearch();
			clearBody();
			menu.append(makeNoticeDiv(I18n.loading()));
			const seq = ++providerSeq;
			++searchSeq;
			const controller = new AbortController();
			providerAbort = controller;
			const isCurrent = () => seq === providerSeq && isAlive();
			const data = await fetchTrending(provider, controller.signal);
			if (!isCurrent()) return;
			if (!data) {
				clearBody();
				menu.append(makeErrorDiv(isKlipyProvider(provider)));
				return;
			}
			setSearchLabel(provider);
			const populated = await populateGifbox(provider, data, isCurrent);
			if (!populated || !isCurrent()) return;
			clearBody();
			gifs = gifbox;
			menu.append(search, gifbox);
			if (search.value !== "") {
				void searchBox(provider);
			} else if (focusSearch) {
				search.focus();
			}
		};

		const switchProvider = (provider: string) => {
			selectedProvider = provider;
			tabButtons.forEach((btn, i) => {
				markPicked(btn, providers[i] === provider);
			});
			setSearchLabel(provider);
			void loadProvider(provider);
		};

		if (providers.length > 1) {
			tabBar = document.createElement("div");
			tabBar.classList.add("gifProviderTabs");
			for (const provider of providers) {
				const btn = document.createElement("button");
				btn.type = "button";
				btn.textContent = provider;
				markPicked(btn, provider === selectedProvider);
				btn.onclick = () => switchProvider(provider);
				tabBar.append(btn);
				tabButtons.push(btn);
			}
			menu.append(tabBar);
		}

		await loadProvider(selectedProvider, true);
	}
	async TBEmojiMenu(rect: DOMRect) {
		const typebox = document.getElementById("typebox") as CustomHTMLDivElement;
		// emojiTB's mousedown calls preventDefault so a caret already in typebox stays put; when
		// there is no selection or it sits outside typebox (e.g. in the message list above), place
		// a collapsed caret at the end of typebox without focusing it (which raises a phone keyboard).
		const sel = window.getSelection();
		if (
			sel &&
			(!sel.anchorNode || !typebox.contains(sel.anchorNode) || !typebox.contains(sel.focusNode))
		) {
			const range = document.createRange();
			range.selectNodeContents(typebox);
			range.collapse(false);
			sel.removeAllRanges();
			sel.addRange(range);
		}
		const p = saveCaretPosition(typebox);
		if (!p) return;

		const emoji = await Emoji.emojiPicker(
			-0 + rect.right - window.innerWidth,
			-20 + rect.top - getViewportHeight(),
			this,
		);
		if (!emoji) return;
		this.favorites.addEmoji(emoji.id || (emoji.emoji as string));
		p();
		const md = typebox.markdown;
		const insert = emoji.id
			? `<${emoji.animated ? "a" : ""}:${emoji.name}:${emoji.id}>`
			: (emoji.emoji as string);
		const caret = Math.max(0, Math.min(MarkDown.getCaretLength(), md.rawString.length));
		md.txt = md.rawString.slice(0, caret) + insert + md.rawString.slice(caret);
		md.boxupdate(insert.length, false, caret);
	}
	MDReplace(
		replacewith: string,
		original: string,
		typebox: MarkDown,
		start: RegExp | null = this.autofillregex,
	) {
		const raw = typebox.rawString;
		const empty = raw.length === 0;
		let prefix = original;
		let suffix = "";

		if (empty) {
			prefix = "";
			suffix = "";
		} else if (original === "") {
			suffix = raw;
		} else if (raw.startsWith(original)) {
			suffix = raw.slice(original.length);
		} else {
			const caret = MarkDown.getCaretLength();
			if (Number.isInteger(caret) && caret >= 0 && caret <= raw.length) {
				prefix = raw.slice(0, caret);
				suffix = raw.slice(caret);
			} else {
				const idx = raw.lastIndexOf(original);
				if (idx >= 0) {
					prefix = raw.slice(0, idx + original.length);
					suffix = raw.slice(idx + original.length);
				} else {
					return;
				}
			}
		}

		const base = start ? prefix.replace(start, "") : prefix;
		const spacer = base === "" || /\s$/.test(base) ? "" : " ";
		const next = base + spacer + replacewith + suffix;

		typebox.txt = next;
		const match = start ? original.match(start) : true;
		if (match) {
			const offset = replacewith.length - (match === true ? 0 : match[0].length) + spacer.length;
			typebox.boxupdate(offset, false, prefix.length);
		}
	}
	fileExtange!: (
		files: Blob[],
		html: WeakMap<Blob, HTMLElement>,
	) => [Blob[], WeakMap<Blob, HTMLElement>];
	MDSearchOptions(
		options: (
			| [string, string, void | HTMLElement]
			| [string, string, void | HTMLElement, () => void | boolean]
		)[],
		original: string,
		div: HTMLDivElement = document.getElementById("searchOptions") as HTMLDivElement,
		typebox?: MarkDown,
	) {
		if (!div) return;
		div.innerHTML = "";
		let i = 0;
		const htmloptions: HTMLSpanElement[] = [];
		for (const [name, replace, elm, func] of options) {
			if (i == 8) {
				break;
			}
			i++;
			const span = document.createElement("span");
			htmloptions.push(span);
			if (elm) {
				span.append(elm);
			}

			span.append(name);
			span.onclick = (e) => {
				if (e) {
					if (replace) {
						const selection = window.getSelection() as Selection;
						const box = typebox?.box.deref();
						if (!box) return;
						if (selection) {
							const pos = getTextNodeAtPosition(
								box,
								original.length -
									(original.match(this.autofillregex) as RegExpMatchArray)[0].length +
									replace.length,
							);
							selection.removeAllRanges();
							const range = new Range();
							range.setStart(pos.node, pos.position);
							selection.addRange(range);
						}
						box.focus();
					}
					e.preventDefault();
				}
				if (!func?.() && typebox) {
					this.MDReplace(replace, original, typebox);
				}
				div.innerHTML = "";
				remove();
			};
			div.prepend(span);
		}
		const remove = () => {
			if (div && div.innerHTML === "") {
				this.keyup = () => false;
				this.keydown = () => {};
				return true;
			}
			return false;
		};
		if (htmloptions[0]) {
			// The list renders BACKWARDS (each row is prepended), so the LAST option is the
			// top row — and the top row is what Enter commits (Discord), not the bottom.
			let curindex = htmloptions.length - 1;
			let cur = htmloptions[curindex];
			cur.classList.add("selected");
			const cancel = new Set(["ArrowUp", "ArrowDown", "Enter", "Tab"]);
			this.keyup = (event) => {
				if (remove()) return false;

				if (cancel.has(event.key)) {
					switch (event.key) {
						case "ArrowUp":
							if (htmloptions[curindex + 1]) {
								cur.classList.remove("selected");
								curindex++;
								cur = htmloptions[curindex];
								cur.classList.add("selected");
							}
							break;
						case "ArrowDown":
							if (htmloptions[curindex - 1]) {
								cur.classList.remove("selected");
								curindex--;
								cur = htmloptions[curindex];
								cur.classList.add("selected");
							}
							break;
						case "Enter":
						case "Tab":
							cur.click();
							break;
					}
					return true;
				}
				return false;
			};
			this.keydown = (event) => {
				if (remove()) return;
				if (cancel.has(event.key)) {
					event.preventDefault();
				}
			};
		} else {
			remove();
		}
	}
	MDFindChannel(name: string, original: string, box: HTMLDivElement, typebox: MarkDown) {
		const maybe: [number, Channel][] = [];
		if (this.lookingguild && this.lookingguild.id !== "@me") {
			for (const channel of this.lookingguild.channels.filter((_) => _.visible)) {
				const confidence = channel.similar(name);
				if (confidence > 0) {
					maybe.push([confidence, channel]);
				}
			}
		}
		// Worst-first: MDSearchOptions prepends each row and caps at 8 over the fed order,
		// so slice the tail (the 8 best matches) with the highest score last so it renders
		// and selects at the top.
		maybe.sort((a, b) => a[0] - b[0]);
		this.MDSearchOptions(
			maybe.slice(-8).map((a) => ["# " + a[1].name, `<#${a[1].id}> `, undefined]),
			original,
			box,
			typebox,
		);
	}
	MDFineMentionGen(name: string, original: string, box: HTMLDivElement, typebox: MarkDown) {
		let members: [Member | Role | User | "@everyone" | "@here", number][] = [];
		if (this.lookingguild && name !== "everyone" && name !== "here") {
			if (this.lookingguild.id === "@me") {
				const dirrect = this.channelfocus as Group;

				for (const user of dirrect.users) {
					const rank = user.compare(name);
					if (rank > 0) {
						members.push([user, rank]);
					}
				}
			} else {
				for (const member of this.lookingguild.members) {
					const rank = member.compare(name);
					if (rank > 0) {
						members.push([member, rank]);
					}
				}
				for (const role of this.lookingguild.roles.filter((_) => _.id !== this.lookingguild?.id)) {
					const rank = role.compare(name);
					if (rank > 0) {
						members.push([role, rank]);
					}
				}
			}
			function similar(str2: string | null | undefined) {
				if (!str2) return 0;
				const strl = Math.max(name.length, 1);
				if (str2.includes(name)) {
					return strl / str2.length;
				} else if (str2.toLowerCase().includes(name.toLowerCase())) {
					return strl / str2.length / 1.2;
				}
				return 0;
			}
			const everyoneScore = similar("everyone");
			if (everyoneScore) members.push(["@everyone", everyoneScore]);
			const hereScore = similar("here");
			if (hereScore) members.push(["@here", hereScore]);
		}
		// Worst-first (see MDFindChannel): slice the tail to 8 so MDSearchOptions's cap keeps
		// the best matches, with the highest score last so it renders and selects at the top.
		members.sort((a, b) => a[1] - b[1]);
		this.MDSearchOptions(
			members.slice(-8).map((a) => {
				const item = a[0];
				if (typeof item === "string") {
					return [item, item + " ", undefined];
				}
				const elm = document.createElement("span");
				elm.style.display = "inline-flex";
				elm.style.alignItems = "center";
				elm.style.gap = "4px";
				if (item instanceof Member || item instanceof User) {
					const img = document.createElement("img");
					img.src = item.getpfpsrc();
					img.style.borderRadius = "50%";
					img.style.objectFit = "cover";
					elm.appendChild(img);
					const nameSpan = document.createElement("span");
					nameSpan.textContent = "@" + item.name;
					elm.appendChild(nameSpan);
				} else if (item instanceof Role) {
					elm.textContent = "@" + item.name;
				}
				return ["", item instanceof Role ? `<@&${item.id}> ` : `<@${item.id}> `, elm];
			}),
			original,
			box,
			typebox,
		);
	}
	MDFindMention(name: string, original: string, box: HTMLDivElement, typebox: MarkDown) {
		if (this.ws && this.lookingguild) {
			this.MDFineMentionGen(name, original, box, typebox);
			if (this.lookingguild.member_count <= this.lookingguild.members.size) return;
			if (this.lookingguild.id !== "@me") {
				this.lookingguild.searchMembers(8, name).then(async () => {
					if (!typebox.rawString.startsWith(original)) return;
					this.MDFineMentionGen(name, original, box, typebox);
				});
			}
		}
	}
	findEmoji(search: string, original: string, box: HTMLDivElement, typebox: MarkDown) {
		// MDSearchOptions caps at 8 over the fed worst-first order; asking for 10 drops the 2 best.
		const emj = Emoji.searchEmoji(search, this, 8);
		const map = emj.map(([emoji]): [string, string, HTMLElement, () => void] => {
			return [
				emoji.name,
				emoji.id
					? `<${emoji.animated ? "a" : ""}:${emoji.name}:${emoji.id}>`
					: (emoji.emoji as string),
				emoji.getHTML(),
				() => {
					this.favorites.addEmoji(emoji.id || (emoji.emoji as string));
				},
			];
		});
		this.MDSearchOptions(map, original, box, typebox);
	}
	async findCommands(search: string, box: HTMLDivElement, md: MarkDown) {
		const guild = this.lookingguild;
		if (!guild) return;
		const {commands, apps} = guild.getCommandsWithApps
			? await guild.getCommandsWithApps(this.channelfocus?.id)
			: {commands: await guild.getCommands(this.channelfocus?.id), apps: guild.apps};
		if (this.channelfocus?.threadData?.archived) {
			// The gate filters every command out of an archived thread (channelCommandAccess);
			// an empty list would read as breakage, so the verdict says why. The check sits
			// AFTER the await: search() wipes the box synchronously after calling this
			// (the trailing `box.innerHTML = ""`), and every surviving render lands past it
			// the same way — a synchronous hint would be wiped the tick it is placed.
			// The key handlers stand down like the empty browse panel does, or a stale row
			// handler from an earlier popup would stay live with the hint in the box.
			this.keyup = () => false;
			this.keydown = () => {};
			const hint = document.createElement("div");
			hint.className = "commandArchivedHint";
			hint.textContent = I18n.guild.slashArchived();
			box.replaceChildren(hint);
			return;
		}
		// Discord's popup: with no search, the browse panel — a Frequently Used rail and one
		// section per app; with a search, best match first (ties A-Z). MDSearchOptions renders
		// the list BACKWARDS (it prepends each row), so the top ten is picked first, then
		// reversed for render.
		if (search === "") {
			renderCommandPanel(this, box, commands, apps);
			return;
		}
		const top = commands
			.flatMap((command) => command.invocations.map((inv) => ({command, inv})))
			.map(({command, inv}) => {
				// Match on the full "/name sub" label, keeping the command's own
				// description matching too.
				const score = Math.max(similarLabel(invocationLabel(inv), search), command.similar(search));
				return [{command, inv}, score] as const;
			})
			.filter((_) => _[1] !== 0)
			.sort(
				(a, b) => b[1] - a[1] || invocationLabel(a[0].inv).localeCompare(invocationLabel(b[0].inv)),
			)
			.map((_) => _[0])
			// MDSearchOptions renders at most 8 rows; feeding it ten cuts the two best after
			// the reverse, so the slice happens at 8.
			.slice(0, 8);
		const sorted = top.reverse();

		this.MDSearchOptions(
			sorted.map(({command, inv}) => {
				return [
					"",
					"",
					this.commandRow({command, inv}, apps),
					() => {
						bumpCommandRecency(invocationKey(command, inv));
						this.channelfocus?.startCommand(command, inv.branch);
						return true;
					},
				] as const;
			}),
			"",
			box,
			md,
		);
	}
	/** Each search-result row's command, for commit-on-space by base name. */
	private rowCommands?: WeakMap<Element, Command>;
	/** Space after a typed command name commits it, as Discord does ("/character" + space). An
	 * exact row ("/name" or "/name sub") commits as a click on it would. A command made only of
	 * subcommands has no "/name" row, so its base name starts it with the branch picker open. */
	commitTypedCommand(text: string, rows: HTMLDivElement): boolean {
		const names = [...rows.querySelectorAll<HTMLElement>(".commandRowName")];
		const exact = names.find((span) => span.textContent === text);
		if (exact) {
			exact.click();
			return true;
		}
		const base = names.find((span) => span.querySelector(".commandRowBase")?.textContent === text);
		const command = base && this.rowCommands?.get(base.closest(".commandRow") as Element);
		if (!command) return false;
		this.MDSearchOptions([], "", rows);
		this.channelfocus?.startCommand(command);
		return true;
	}
	/** A search-result row for a slash command: the owning app's icon, the "/name" (plus its
	 * sub path — subcommands list individually), and the app's name — with several bots in a
	 * guild, a bare name doesn't say whose command it is. The name span's text is exactly
	 * "/name" or "/name sub"; commit-on-space matches on it. */
	private commandRow(
		entry: {command: Command; inv: CommandInvocation},
		apps: applicationJson[] | undefined,
	): HTMLElement {
		const {command, inv} = entry;
		const app = apps?.find((_) => _.id === command.applicationId);
		const row = document.createElement("span");
		row.classList.add("commandRow");
		(this.rowCommands ??= new WeakMap()).set(row, command);
		row.append(appIconElm(this, app));
		const name = document.createElement("span");
		name.classList.add("commandRowName");
		const base = document.createElement("span");
		base.classList.add("commandRowBase");
		base.textContent = "/" + inv.base;
		name.append(base);
		if (inv.subs.length) {
			const subs = document.createElement("span");
			subs.classList.add("commandRowSubs");
			subs.textContent = " " + inv.subs.join(" ");
			name.append(subs);
		}
		row.append(name);
		const appName = document.createElement("span");
		appName.classList.add("commandRowApp");
		appName.textContent = app?.name || "";
		row.append(appName);
		return row;
	}
	search(box: HTMLDivElement, md: MarkDown, str: string, pre: boolean) {
		if (!pre) {
			const match = str.match(this.autofillregex);

			if (match) {
				const trim = match[0].trim();
				const [type, search] = [trim[0], trim.split(/@|#|:/)[1]];
				switch (type) {
					case "#":
						this.MDFindChannel(search, str, box, md);
						break;
					case "@":
						this.MDFindMention(search, str, box, md);
						break;
					case ":":
						if (search.length >= 2) {
							this.findEmoji(search, str, box, md);
						} else {
							this.MDSearchOptions([], "", box, md);
						}
						break;
					default:
						return;
				}
				return;
			}
			const search = slashCommandQuery(str);
			if (search !== undefined) {
				this.findCommands(search, box, md);
			}
		}
		box.innerHTML = "";
	}
	searching = false;
	updateTranslations() {
		const searchBox = document.getElementById("searchBox") as HTMLDivElement;
		searchBox.style.setProperty("--hint-text", JSON.stringify(I18n.search.search()));
	}
	makePoll() {
		const d = new Dialog(I18n.makePoll());
		const opt = d.options;
		const warning = document.createElement("div");
		warning.style.color = "#ff4444";
		warning.style.fontSize = "0.9rem";
		warning.textContent = I18n.poll.warning();
		opt.addHTMLArea(warning);
		const q = opt.addTextInput(I18n.poll.question(), () => {});
		opt.addText(I18n.poll.answers());
		const ansField = document.createElement("div");
		ansField.classList.add("flexttb", "pollAnsM");
		const answers = ["", ""] as string[];
		const status = document.createElement("p");
		status.classList.add("verify", "pollStatus");
		const maxHint = document.createElement("p");
		maxHint.classList.add("verify", "pollMaxHint");
		let addBtn: ReturnType<Options["addButtonInput"]> | undefined;
		let submitBtn: ReturnType<Options["addButtonInput"]> | undefined;
		const updateValidation = (questionStr?: string) => {
			// watchForChange delivers the fresh input value BEFORE TextInput.onChange assigns
			// q.value — validating the argument keeps the gate current-keystroke without
			// forking the shared onChange (review round 2's drift warning).
			const refusals = validatePoll(questionStr ?? q.value, answers);
			status.textContent = refusals.length > 0 ? I18n.getTranslation(refusals[0]) : "";
			const atMax = answers.length >= MAX_ANSWERS;
			maxHint.textContent = atMax ? I18n.poll.maxAnswers() : "";
			maxHint.hidden = !atMax;
			if (addBtn?.buttonHtml) {
				addBtn.buttonHtml.hidden = atMax;
			}
			if (submitBtn?.buttonHtml) {
				submitBtn.buttonHtml.disabled = refusals.length > 0;
			}
		};
		q.watchForChange((str) => {
			updateValidation(str);
		});
		const genAnswerField = () => {
			ansField.textContent = "";
			const atMin = answers.length <= MIN_ANSWERS;
			for (let i = 0; i < answers.length; i++) {
				const si = i;
				const div = document.createElement("div");
				div.classList.add("flexltr");
				const input = document.createElement("input");
				input.type = "text";
				input.maxLength = ANSWER_MAX_CHARS;
				input.value = answers[i];
				const syncAnswer = () => {
					if (input.value.length > ANSWER_MAX_CHARS) {
						input.value = input.value.slice(0, ANSWER_MAX_CHARS);
					}
					answers[si] = input.value;
					updateValidation();
				};
				input.oninput = syncAnswer;
				input.onchange = syncAnswer;

				const del = document.createElement("span");
				del.classList.add("svg-delete", "svgicon");
				del.setAttribute("role", "button");
				del.setAttribute("aria-disabled", String(atMin));
				del.style.opacity = atMin ? "0.4" : "";
				del.style.cursor = atMin ? "not-allowed" : "";
				div.append(input, del);
				const removeAnswer = () => {
					if (answers.length <= MIN_ANSWERS) return;
					answers.splice(si, 1);
					genAnswerField();
					updateValidation();
				};
				del.onclick = removeAnswer;
				// role=button advertises button semantics; Enter/Space must back them.
				del.tabIndex = atMin ? -1 : 0;
				del.onkeydown = (e) => {
					if (e.key === "Enter" || e.key === " ") {
						e.preventDefault();
						if (answers.length <= MIN_ANSWERS) return;
						removeAnswer();
						const index = Math.min(si, answers.length - 1);
						const sel = answers.length <= MIN_ANSWERS ? "input" : ".svg-delete";
						const focusEl = ansField.children[index]?.querySelector<HTMLElement>(sel);
						focusEl?.focus();
					}
				};
				ansField.append(div);
			}
		};
		genAnswerField();
		opt.addHTMLArea(ansField);
		opt.addHTMLArea(status);
		addBtn = opt.addButtonInput("", I18n.poll.newAnswer(), () => {
			if (answers.length >= MAX_ANSWERS) return;
			answers.push("");
			genAnswerField();
			updateValidation();
			// The button just left from under the keyboard: the new answer takes over.
			if (answers.length >= MAX_ANSWERS) {
				ansField.lastElementChild?.querySelector("input")?.focus();
			}
		});
		opt.addHTMLArea(maxHint);
		const hours = [1, 4, 8, 24, 72, 168, 336] as const;
		const h = opt.addSelect(
			I18n.poll.duration(),
			() => {},
			//@ts-ignore-error this is fine :P
			hours.map((_) => I18n.poll.durCount[_ + ""]()),
			{
				defaultIndex: 3,
			},
		);
		const c = opt.addCheckboxInput(I18n.poll.mult(), () => {});
		submitBtn = opt.addButtonInput("", I18n.submit(), () => {
			if (validatePoll(q.value, answers).length > 0) return;
			const chan = this.channelfocus;
			if (!chan) return;
			chan.sendMessage("", {
				poll: {
					question: {
						text: q.value,
					},
					answers: answers.map((_) => ({poll_media: {text: _}})),
					duration: hours[h.index] as number,
					allow_multiselect: c.value,
				},
			});
			d.hide();
		});
		updateValidation();
		d.show();
		// show() rebuilds the options DOM — the input that stays on screen only exists now.
		const qInput = q.input.deref();
		if (qInput) {
			qInput.maxLength = QUESTION_MAX_CHARS;
		}
		updateValidation();
	}
	curSearch?: Symbol;
	pollUpdateSubMap = new Map<string, (u: pollUpdateJson) => void>();
	subToPollUpdate(m: string, func: ((u: pollUpdateJson) => void) | null) {
		if (func) this.pollUpdateSubMap.set(m, func);
		else this.pollUpdateSubMap.delete(m);
	}
	mSearch(query: string) {
		const searchy = Symbol("search");
		this.curSearch = searchy;
		const p = new URLSearchParams("?");
		this.searching = true;
		p.set("content", query.trim());
		p.set("sort_by", "timestamp");
		p.set("sort_order", "desc");
		let maxpage: undefined | number = undefined;
		const sideDiv = document.getElementById("sideDiv");
		const sideContainDiv = document.getElementById("sideContainDiv");
		if (!sideDiv || !sideContainDiv) return;
		let authorIds = [] as string[];
		let mentionIds = [] as string[];
		let channels = [] as Channel[];
		/** Whether this search has drawn a page, so the panel holds its sort bar. */
		let shown = false;
		let asked = 0;
		/** Threads that didn't load, not asked for again until the next search. */
		const wontLoad = new Set<string>();
		/** Loads these threads a few at a time, for as long as `wanted`. */
		const loadThreads = async (guild: Guild, ids: Set<string>, wanted: () => boolean) => {
			const left = [...ids].filter((id) => !wontLoad.has(id));
			const loader = async () => {
				while (left.length && wanted()) {
					const id = left.shift()!;
					// Short: the hits that can be shown wait for this.
					const thread = await guild.loadThread(id, {timeoutMs: 5000, shouldRetry: wanted});
					// Overtaken, it may only have been left unasked.
					if (!thread && wanted()) wontLoad.add(id);
				}
			};
			await Promise.all(Array.from({length: 5}, loader));
		};
		/** `byKey`: the button that asked goes away with its page, so the focus goes to the first result. */
		const genPage = (page: number, byKey = false) => {
			const ask = ++asked;
			/** Not overtaken by another search, or by another page, order or filter of this one. */
			const latest = () => this.curSearch === searchy && ask === asked;
			p.set("offset", page * 50 + "");
			const guildSearch = this.lookingguild?.id !== "@me";
			const guild = guildSearch ? this.lookingguild : undefined;
			// A DM search searches the open channel; with none open there's nothing to ask, and
			// the last search's results don't answer this one.
			if (!guildSearch && !this.channelfocus) {
				sideDiv.replaceChildren();
				return;
			}
			fetchRetryOnce(
				this.info.api +
					`${guildSearch ? `/guilds/${this.lookingguild?.id}` : `/channels/${this.channelfocus?.id}`}/messages/search/?` +
					p.toString() +
					(authorIds.length ? authorIds.map((_) => `&author_id=${_}`).join("") : "") +
					(mentionIds.length ? mentionIds.map((_) => `&mentions=${_}`).join("") : "") +
					(channels.length ? channels.map((_) => `&channel_id=${_.id}`).join("") : ""),
				{
					headers: this.headers,
				},
				{shouldRetry: latest},
			)
				.catch(() => undefined)
				.then(async (res) => {
					const answer = res?.ok
						? await res
								.clone()
								.json()
								.catch(() => null)
						: null;
					const json = answer as {messages?: [messagejson][]; total_results?: number} | null;
					const found = Array.isArray(json?.messages) ? json.messages : undefined;
					const refusal = found ? "" : await refusalText(res);
					if (!latest()) {
						return;
					}
					// Not an answer to this search: say why, rather than leave the last one's results.
					if (!found) {
						const heading = document.createElement("h3");
						heading.classList.add("searchRefusal");
						heading.textContent = refusal;
						const sortBar = shown ? sideDiv.querySelector(".sortBar") : null;
						if (sortBar) {
							// A later page, sort or filter of this search: its sort bar and page
							// buttons stay, to try again without retyping.
							for (const old of sideDiv.querySelectorAll(".searchRefusal, .searchNoResults")) {
								old.remove();
							}
							sortBar.after(heading);
						} else {
							sideDiv.replaceChildren(heading);
						}
						sideContainDiv.classList.add("searchDiv");
						sideContainDiv.classList.remove("hideSearchDiv");
						sideDiv.scrollTo({top: 0, behavior: "instant"});
						return;
					}
					if (found.length === 0 && page !== 0) {
						// Past the last page: the one before is drawn instead. The panel stays until
						// it comes, so a refusal still has the sort bar to sit under.
						maxpage = page - 1;
						genPage(page - 1, byKey);
						return;
					}
					// The server also searches archived threads, which the gateway doesn't list.
					const unknown = new Set(
						found.map(([m]) => m.channel_id).filter((id) => !this.channelids.has(id)),
					);
					if (guild && unknown.size) {
						await loadThreads(guild, unknown, latest);
						if (!latest()) return;
					}
					shown = true;
					const messages = found
						.map(([m]) => {
							const c = this.channelids.get(m.channel_id);
							if (!c) return;
							if (c.messages.get(m.id)) {
								return c.messages.get(m.id);
							}
							return new Message(m, c, true);
						})
						.filter((_) => _ !== undefined);
					// Worked out from what the server found, before the hits this client can't place are
					// left out. A total no bigger than a page may count only that page (stock Spacebar),
					// so it doesn't end the search on a full one.
					const total = json?.total_results ?? 0;
					const more = total > (page + 1) * 50 || (found.length === 50 && total <= 50);
					if (!more) maxpage = page;
					sideDiv.innerHTML = "";
					const sortBar = document.createElement("div");
					sortBar.classList.add("flexltr", "sortBar");

					const settingsB = document.createElement("button");
					settingsB.textContent = I18n.search.settings();
					settingsB.onclick = () => {
						const d = new Dialog(I18n.search.settings());
						const opt = d.options;
						const b = p.get("max_id");
						const before = opt.addDateInput(I18n.search.before(), () => {}, {
							initText: b ? new Date(SnowFlake.stringToUnixTime(b)) : undefined,
						});
						before.onchange = (_) => {
							if (before.dateValue) p.set("max_id", SnowFlake.DateToID(before.dateValue));
							else p.delete("max_id");
						};

						const a = p.get("min_id");
						const after = opt.addDateInput(I18n.search.after(), () => {}, {
							initText: a ? new Date(SnowFlake.stringToUnixTime(a)) : undefined,
						});
						after.onchange = (_) => {
							if (after.dateValue) p.set("min_id", SnowFlake.DateToID(after.dateValue));
							else p.delete("min_id");
						};
						opt.addCheckboxInput(I18n.search.includensfw(), () => {}, {
							initState: p.get("include_nsfw") !== "false",
						}).onchange = (s) => {
							if (s) p.delete("include_nsfw");
							else p.set("include_nsfw", "false");
						};
						const userSearch = async (name: string, ids: string[]) => {
							const g = this.lookingguild;
							if (!g) return [];
							g.searchMembers(8, name);
							const members = [] as [User | Member, number][];
							if (g.id === "@me") {
								const dirrect = this.channelfocus as Group;

								for (const user of dirrect.users) {
									const rank = user.compare(name);
									if (rank > 0) {
										members.push([user, rank]);
									}
								}
							} else {
								for (const member of g.members) {
									const rank = member.compare(name);
									if (rank > 0) {
										members.push([member, rank]);
									}
								}
							}
							const idSet = new Set(ids);
							members.sort((a, b) => b[1] - a[1]);

							return members
								.filter((_) => !idSet.has(_[0].id))
								.slice(0, 5)
								.map(([_]) => {
									return {value: _.id, name: _.name};
								});
						};
						opt.addAsyncMultiSelect(I18n.search.authors(), () => {}, userSearch, {
							defaultValues: authorIds
								.map((id) => {
									const g = this.lookingguild;
									if (!g || g.id === "@me") {
										return this.userMap.get(id);
									} else {
										return [...g.members].find(({id: d}) => d === id);
									}
								})
								.filter((_) => _ !== undefined)
								.map((_) => ({value: _.id, name: _.name})),
						}).onchange = (values: string[]) => {
							authorIds = values;
						};

						if (this.lookingguild?.id !== "@me") {
							opt.addAsyncMultiSelect(I18n.search.mentions(), () => {}, userSearch, {
								defaultValues: mentionIds
									.map((id) => {
										const g = this.lookingguild;
										if (!g) return this.userMap.get(id);
										return [...g.members].find(({id: d}) => d === id);
									})
									.filter((_) => _ !== undefined)
									.map((_) => ({value: _.id, name: _.name})),
							}).onchange = (values: string[]) => {
								mentionIds = values;
							};
							opt.addAsyncMultiSelect(
								I18n.search.channels(),
								() => {},
								(name, ids) => {
									const g = this.lookingguild;
									if (!g) return [];
									const c = g.channels.filter((_) => _.visible);

									const maybe: [number, Channel][] = [];

									for (const channel of c) {
										const confidence = channel.similar(name);
										if (confidence > 0) {
											maybe.push([confidence, channel]);
										}
									}

									maybe.sort((a, b) => b[0] - a[0]);
									const idSet = new Set(ids);

									return maybe
										.filter((_) => !idSet.has(_[1].id))
										.slice(0, 5)
										.map(([_r, _]) => {
											return {value: _.id, name: _.name};
										});
								},
								{
									defaultValues: channels.map((_) => ({name: _.name, value: _.id})),
								},
							).onchange = (values: string[]) => {
								const g = this.lookingguild;
								if (!g) return;
								channels = values.map((id) => g.getChannel(id)).filter((_) => _ !== undefined);
							};
						}
						d.onhide = () => {
							deleteMessages();
							// Other filters, so another last page.
							maxpage = undefined;
							genPage(0);
						};
						d.show();
					};

					const newB = document.createElement("button");
					const old = document.createElement("button");
					[newB.textContent, old.textContent] = [I18n.search.new(), I18n.search.old()];
					// The highlight follows the order asked for, which a retry after a refusal uses.
					const showOrder = () => {
						const oldestFirst = p.get("sort_order") === "asc";
						for (const [button, picked] of [
							[newB, !oldestFirst],
							[old, oldestFirst],
						] as const) {
							button.classList.toggle("selectedB", picked);
							button.setAttribute("aria-pressed", String(picked));
						}
					};
					old.onclick = (event) => {
						p.set("sort_order", "asc");
						showOrder();
						deleteMessages();
						genPage(0, fromKeyboard(event));
					};
					newB.onclick = (event) => {
						p.set("sort_order", "desc");
						showOrder();
						deleteMessages();
						genPage(0, fromKeyboard(event));
					};
					showOrder();

					const spaceElm = document.createElement("div");
					spaceElm.classList.add("spaceElm");

					sortBar.append(I18n.search.page(page + 1 + ""), spaceElm, settingsB, newB, old);

					sideDiv.append(sortBar);

					sideContainDiv.classList.add("searchDiv");
					let channel: Channel | undefined = undefined;
					function deleteMessages() {
						for (const elm of htmls) elm.remove();
					}
					const htmls: HTMLElement[] = [];
					sideContainDiv.classList.remove("hideSearchDiv");
					for (const message of messages) {
						if (channel !== message.channel) {
							channel = message.channel;
							const h3 = document.createElement("h3");
							h3.textContent = channel.name;
							h3.classList.add("channelSTitle");
							sideDiv.append(h3);
							htmls.push(h3);
						}
						const html = message.buildhtml(undefined, true);
						html.classList.add(SEARCH_RESULT_CLASS);
						actAsRow(html, "article", message.spokenText());
						if (message.div) console.error(message.div);
						wireSearchResultActivation(html, sideDiv, sideContainDiv, () =>
							message.channel.focus(message.id),
						);
						sideDiv.append(html);
						htmls.push(html);
					}
					const unplaced = found.length - messages.length;
					if (unplaced) {
						const note = document.createElement("p");
						note.textContent = I18n.search.unplaced(unplaced + "");
						note.classList.add("searchUnplaced");
						sideDiv.append(note);
						htmls.push(note);
					} else if (messages.length === 0) {
						const noMs = document.createElement("h3");
						noMs.textContent = I18n.search.nofind();
						noMs.classList.add("searchNoResults");
						sideDiv.append(noMs);
					}
					const bottombuttons = document.createElement("div");
					bottombuttons.classList.add("flexltr", "searchNavButtons");
					const next = document.createElement("button");
					if (page == maxpage) next.disabled = true;
					next.onclick = (event) => {
						deleteMessages();
						genPage(page + 1, fromKeyboard(event));
					};
					const prev = document.createElement("button");
					prev.onclick = (event) => {
						deleteMessages();
						genPage(page - 1, fromKeyboard(event));
					};
					if (page == 0) prev.disabled = true;
					[next.textContent, prev.textContent] = [I18n.search.next(), I18n.search.back()];
					bottombuttons.append(prev, next);
					sideDiv.append(bottombuttons);
					sideDiv.scrollTo({top: 0, behavior: "instant"});
					if (byKey && focusStillIn(sideDiv)) {
						const first = htmls.find((html) => html.tabIndex === 0);
						(first ?? sideDiv.querySelector("button"))?.focus({preventScroll: true});
					}
				});
		};
		if (query === "") {
			sideContainDiv.classList.remove("searchDiv");
			sideContainDiv.classList.remove("hideSearchDiv");
			sideDiv.innerHTML = "";
			this.searching = false;
			this.getSidePannel();
			return;
		}
		genPage(0);
	}

	keydown: (event: KeyboardEvent) => unknown = () => {};
	keyup: (event: KeyboardEvent) => boolean = () => false;
	handleKeyUp(event: KeyboardEvent): boolean {
		if (this.keyup(event)) {
			return true;
		}
		if (event.key === "Escape" && event.ctrlKey) {
			this.lookingguild?.markAsRead();
			return true;
		}

		return false;
	}
	//---------- resolving members code -----------
	readonly waitingmembers = new Map<
		string,
		Map<string, (returns: memberjson | undefined) => void>
	>();
	readonly presences: Map<string, presencejson> = new Map();
	static font?: FontFace;
	static async loadFont() {
		const prefs = await getPreferences();
		const fontName = prefs.emojiFont;

		if (this.font) {
			//TODO see when/if this can be removed
			//@ts-ignore this is stupid. it's been here since 2020
			document.fonts.delete(this.font);
		}

		const realname = this.fonts.find((_) => _[1] === fontName)?.[0];
		if (!realname) {
			document.documentElement.style.removeProperty("--emoji-font");
			return;
		}

		try {
			const font = new FontFace("emojiFont", `url("/emoji/${realname}")`, {
				display: "swap",
			});
			await font.load();
			//@ts-ignore
			document.fonts.add(font);
			this.font = font;

			document.documentElement.style.setProperty(
				"--emoji-font",
				'"emojiFont", "Segoe UI Emoji", system-ui',
			);
		} catch (e) {
			document.documentElement.style.removeProperty("--emoji-font");
		}
	}
	static get fonts() {
		return [
			["NotoColorEmoji-Regular.ttf", "Noto Color Emoji"],
			["OpenMoji-color-glyf_colr_0.woff2", "OpenMoji"],
			["Twemoji-16.0.1.ttf", "Twemoji"],
			//["BlobmojiCompat.ttf", "Blobmoji"],
		] as const;
	}
	getMemberMap = new Map<string, Promise<Member | undefined>>();
	async getMember(id: string, guildid: string): Promise<Member | undefined> {
		const user = this.userMap.get(id);
		const guild = this.guildids.get(guildid) as Guild;
		if (user) {
			const memb = user.members.get(guild);
			if (memb) return memb;
		}
		const uid = id + "-" + guildid;
		const prom = this.getMemberMap.get(uid);
		if (prom) return prom;
		const prom2 = (async (): Promise<Member | undefined> => {
			try {
				const json = await this.resolvemember(id, guildid);
				const member = json && (await Member.new(json, guild));
				if (member) return member;
			} catch (e) {
				console.error("[getMember]", e);
			}
			// Not a member yet, or the lookup or its answer failed: the next call asks again.
			this.getMemberMap.delete(uid);
			return undefined;
		})();
		this.getMemberMap.set(uid, prom2);
		return prom2;
	}
	memberLock = new PromiseLock();
	async resolvemember(id: string, guildid: string): Promise<memberjson | undefined> {
		// A fresh lookup supersedes an earlier failure; if this one fails too, it records again.
		this.failedMemberLookups?.get(guildid)?.delete(id);
		if (guildid === "@me") {
			return undefined;
		}
		const guild = this.guildids.get(guildid);
		//TODO well, maybe think this over, I set the member count and whatnot, maybe for "large enough" guilds I return a member that's filled out blankly unless its needed to be fully resolved, added stuff to identify to make it work
		const borked = false;
		if (!guild || (borked && guild.member_count > 250)) {
			const unlock = await this.memberLock.acquireLock();
			try {
				const req = await apiFetch(this.info.api + "/guilds/" + guildid + "/members/" + id, {
					headers: this.headers,
				});
				if (req.status !== 200) {
					if (req.status !== 404) this.recordFailedMemberLookup(id, guildid);
					return undefined;
				}
				return await req.json();
			} catch {
				this.recordFailedMemberLookup(id, guildid);
				return undefined;
			} finally {
				unlock();
			}
		}
		let guildmap = this.waitingmembers.get(guildid);
		if (!guildmap) {
			guildmap = new Map();
			this.waitingmembers.set(guildid, guildmap);
		}
		const promise: Promise<memberjson | undefined> = new Promise((res) => {
			guildmap.set(id, res);
			this.getmembers();
		});
		return await promise;
	}
	fetchingmembers: Map<string, boolean> = new Map();
	/** How many sockets in a row closed while this guild's member lookup was in flight. */
	memberLookupDrops = new Map<string, number>();
	private failedMemberLookups = new Map<string, Set<string>>();
	private recordFailedMemberLookup(userId: string, guildId: string) {
		this.failedMemberLookups ??= new Map();
		let users = this.failedMemberLookups.get(guildId);
		if (!users) {
			users = new Set();
			this.failedMemberLookups.set(guildId, users);
		}
		users.add(userId);
	}
	memberLookupFailed(userId: string, guildId: string): boolean {
		return this.failedMemberLookups?.get(guildId)?.has(userId) ?? false;
	}
	noncemap: Map<
		string,
		(r: {
			members: memberjson[];
			notFound: string[];
			outcome: "answered" | "abandoned" | "timeout";
		}) => void
	> = new Map();
	noncebuild: Map<string, [memberjson[], string[], number[]]> = new Map();
	searchMap = new Map<
		string,
		(arg: {
			chunk_index: number;
			chunk_count: number;
			nonce: string;
			not_found?: string[];
			members?: memberjson[];
			presences: presencejson[];
		}) => unknown
	>();
	async gotChunk(chunk: {
		chunk_index: number;
		chunk_count: number;
		nonce: string;
		not_found?: string[];
		members?: memberjson[];
		presences: presencejson[];
	}) {
		for (const thing of chunk.presences) {
			if (thing.user) {
				this.presences.set(thing.user.id, thing);
			}
		}
		if (this.searchMap?.has(chunk.nonce)) {
			const func = this.searchMap.get(chunk.nonce);
			this.searchMap.delete(chunk.nonce);
			if (typeof func === "function") {
				func(chunk);
				return;
			}
		}
		chunk.members ??= [];
		const arr = this.noncebuild.get(chunk.nonce);
		if (!arr) return;
		if (arr[2].includes(chunk.chunk_index)) return;
		arr[2].push(chunk.chunk_index);
		arr[0] = arr[0].concat(chunk.members);
		if (chunk.not_found) {
			arr[1] = arr[1].concat(chunk.not_found);
		}
		if (arr[2].length >= chunk.chunk_count) {
			this.noncebuild.delete(chunk.nonce);
			const func = this.noncemap.get(chunk.nonce);
			this.noncemap.delete(chunk.nonce);
			if (typeof func !== "function") return;
			func({members: arr[0], notFound: arr[1], outcome: "answered"});
		}
	}
	/** Settles the member lookups a dropped socket will never answer as "no reply", leaving their
	 * users waiting so the next getmembers() asks again; a guild whose lookup was in flight for
	 * two drops in a row is given up (its waiters get no member, which resolveMember caches for
	 * the session, as for a user not found) instead of asked again. */
	abandonMemberRequests() {
		const pending = [...this.noncemap.values()];
		this.noncemap.clear();
		this.noncebuild.clear();
		const pendingSearches = this.searchMap ? [...this.searchMap.values()] : [];
		this.searchMap?.clear();
		// A drop with a guild's lookup not in flight breaks that guild's run.
		for (const guildid of [...this.memberLookupDrops.keys()]) {
			if (!this.fetchingmembers.has(guildid)) this.memberLookupDrops.delete(guildid);
		}
		for (const guildid of this.fetchingmembers.keys()) {
			const drops = (this.memberLookupDrops.get(guildid) ?? 0) + 1;
			if (drops >= 2) {
				this.giveUpMemberLookups(guildid);
			} else {
				this.memberLookupDrops.set(guildid, drops);
			}
		}
		this.fetchingmembers.clear();
		for (const settle of pending) settle({members: [], notFound: [], outcome: "abandoned"});
		for (const settle of pendingSearches) {
			settle({chunk_index: 0, chunk_count: 1, nonce: "", members: [], presences: []});
		}
	}
	/** Resolves every queued member waiter for `guildid` with no member and drops its queue. */
	private giveUpMemberLookups(guildid: string) {
		const waiting = this.waitingmembers.get(guildid);
		this.waitingmembers.delete(guildid);
		this.fetchingmembers?.delete(guildid);
		this.memberLookupDrops.delete(guildid);
		if (!waiting) return;
		const entries = [...waiting.entries()];
		waiting.clear();
		for (const [userId, waiter] of entries) {
			this.recordFailedMemberLookup(userId, guildid);
			waiter?.(undefined);
		}
	}
	async getmembers() {
		const promise = new Promise((res) => {
			setTimeout(res, 10);
		});
		await promise; //allow for more to be sent at once :P
		// A socket still connecting can't send; RESUMED or READY asks once it's up.
		if (this.ws?.readyState === WebSocket.OPEN) {
			this.waitingmembers.forEach(async (value, guildid) => {
				const keys = value.keys();
				if (this.fetchingmembers.has(guildid)) {
					return;
				}
				const build: string[] = [];
				for (const key of keys) {
					build.push(key);
					if (build.length === 100) {
						break;
					}
				}
				if (!build.length) {
					this.waitingmembers.delete(guildid);
					return;
				}
				const promise = new Promise<{
					members: memberjson[];
					notFound: string[];
					outcome: "answered" | "abandoned" | "timeout";
				}>((res) => {
					const nonce = "" + Math.floor(Math.random() * 100000000000);
					let settled = false;
					let timer: ReturnType<typeof setTimeout> | undefined;
					const finish = (result: {
						members: memberjson[];
						notFound: string[];
						outcome: "answered" | "abandoned" | "timeout";
					}) => {
						if (settled) return;
						settled = true;
						if (timer !== undefined) {
							clearTimeout(timer);
							timer = undefined;
						}
						res(result);
					};
					this.noncemap.set(nonce, finish);
					this.noncebuild.set(nonce, [[], [], []]);
					this.fetchingmembers.set(guildid, true);
					// The OPEN check above runs in the same synchronous turn; tsc can't see it here.
					try {
						this.ws!.send(
							JSON.stringify({
								op: 8,
								d: {
									user_ids: build,
									guild_id: guildid,
									limit: 100,
									nonce,
									presences: true,
								},
							}),
						);
					} catch {
						this.noncemap.delete(nonce);
						this.noncebuild.delete(nonce);
						this.fetchingmembers.delete(guildid);
						finish({members: [], notFound: [], outcome: "abandoned"});
						return;
					}
					if (!settled) {
						timer = setTimeout(() => {
							timer = undefined;
							const partial = this.noncebuild.get(nonce);
							this.noncebuild.delete(nonce);
							if (!this.noncemap.delete(nonce)) return;
							finish({
								members: partial?.[0] ?? [],
								notFound: partial?.[1] ?? [],
								outcome: "timeout",
							});
						}, MEMBER_LOOKUP_TIMEOUT_MS);
					}
				});
				const {members: data, notFound, outcome} = await promise;
				// A real answer breaks any drop streak for this guild.
				if (outcome === "answered") this.memberLookupDrops.delete(guildid);
				for (const thing of data) {
					if (value.has(thing.id)) {
						const func = value.get(thing.id);
						value.delete(thing.id);
						func?.(thing);
					}
				}
				for (const thing of notFound) {
					if (value.has(thing)) {
						const func = value.get(thing);
						value.delete(thing);
						func?.(undefined);
					}
				}
				if (outcome === "abandoned") return;
				// Any asked id still waiting got neither a member nor an explicit not_found
				// (the request timed out or the server omitted it): settle as no member and
				// mark the lookup failed so UI surfaces do not falsely claim the user left.
				for (const id of build) {
					if (value.has(id)) {
						const func = value.get(id);
						value.delete(id);
						this.recordFailedMemberLookup(id, guildid);
						func?.(undefined);
					}
				}
				if (this.waitingmembers.get(guildid) === value) {
					this.fetchingmembers.delete(guildid);
					if (value.size === 0) {
						this.waitingmembers.delete(guildid);
					}
				}
				if (this.waitingmembers.size > 0) {
					this.getmembers();
				}
			});
		}
	}
	static readonly INSTANCE_PING_TTL_MS = 24 * 60 * 60 * 1000;
	async pingEndpoint() {
		// An unreadable store isn't overwritten with just the cache: the ping is still used.
		// This early read only feeds the cache check below — a stale read there costs at most
		// one extra ping. The write re-reads fresh after the awaits (R2-1): an adoption that
		// lands during the round-trip must not be reverted with its ledger erased.
		const cachedInfo = readStoredAccounts();
		const instances = (cachedInfo?.instances ?? {}) as Record<string, any>;
		const wellknown = this.info.wellknown;
		// Only a real ping is kept (an error body kept here once was never asked for again).
		const isPing = (
			json: unknown,
		): json is {instance: {name: string; [key: string]: unknown}; fetchedAt?: unknown} =>
			typeof (json as {instance?: {name?: unknown}} | null)?.instance?.name === "string";
		if (isPing(instances[wellknown])) {
			this.instancePing = instances[wellknown].instance;
		}
		// Set the loading title synchronously before any network await so a slow/stale ping
		// refresh cannot overwrite a channel title that loaded while /ping was in flight.
		this.pageTitle(I18n.loading());
		const now = Date.now();
		const isFreshPing = (json: unknown) =>
			isPing(json) &&
			typeof json.fetchedAt === "number" &&
			Number.isFinite(json.fetchedAt) &&
			now >= json.fetchedAt &&
			now - json.fetchedAt < Localuser.INSTANCE_PING_TTL_MS;
		if (!isFreshPing(instances[wellknown])) {
			const pingRes = await pingResponse(this.info.api);
			const pingJSON: unknown = pingRes?.ok ? await pingRes.json().catch(() => null) : null;
			if (isPing(pingJSON)) {
				const stamped = {...pingJSON, fetchedAt: Date.now()};
				// The write's read happens after the awaits: whatever landed during the
				// round-trip stands; only the instances field is added on top of it.
				const userInfo = readStoredAccounts();
				if (userInfo) {
					const freshInstances = (userInfo.instances ?? {}) as Record<string, any>;
					freshInstances[wellknown] = stamped;
					userInfo.instances = freshInstances;
					saveAccounts(JSON.stringify(userInfo));
				}
				instances[wellknown] = stamped;
				this.instancePing = stamped.instance;
			}
		}
	}
	pageTitle(channelName = "", guildName = "") {
		(document.getElementById("channelname") as HTMLSpanElement).textContent = channelName;
		(document.getElementsByTagName("title")[0] as HTMLTitleElement).textContent =
			isolate(channelName) + (guildName ? " | " + isolate(guildName) : "") + " | " + APP_NAME;
	}
	/** The account's sessions, the most recently seen first, or the line saying why there's no list. */
	async fetchSessions(): Promise<expSessionJson[] | string> {
		const res = await apiFetch(this.info.api + "/auth/sessions?extended=true", {
			headers: this.headers,
		}).catch(() => undefined);
		const answer = res?.ok
			? await res
					.clone()
					.json()
					.catch(() => null)
			: null;
		const sessions = (answer as {user_sessions?: unknown} | null)?.user_sessions;
		if (!Array.isArray(sessions)) return refusalText(res);
		return (sessions as expSessionJson[]).sort(
			(a, b) => +new Date(b.last_seen) - +new Date(a.last_seen),
		);
	}
	async instanceStats() {
		const dialog = new Dialog("");
		dialog.options.addTitle(I18n.instanceStats.name(isolate(this.instancePing.name)));
		dialog.show();
		const res = await apiFetch(this.info.api + "/policies/stats", {
			headers: this.headers,
		}).catch(() => undefined);
		const answer = res?.ok
			? await res
					.clone()
					.json()
					.catch(() => null)
			: null;
		const json = answer as {
			counts?: {user?: unknown; guild?: unknown; message?: unknown; members?: unknown};
		} | null;
		if (!json?.counts || typeof json.counts !== "object" || Array.isArray(json.counts)) {
			dialog.options.addText(await refusalText(res));
			return;
		}
		const formatCount = (v: unknown) => {
			if (typeof v === "number" && Number.isInteger(v) && v >= 0) return String(v);
			if (typeof v === "string") {
				const trimmed = v.trim();
				if (/^\d+$/.test(trimmed)) return trimmed;
			}
			return I18n.instanceStats.unavailable();
		};
		dialog.options.addText(I18n.instanceStats.users(formatCount(json.counts.user)));
		dialog.options.addText(I18n.instanceStats.servers(formatCount(json.counts.guild)));
		dialog.options.addText(I18n.instanceStats.messages(formatCount(json.counts.message)));
		dialog.options.addText(I18n.instanceStats.members(formatCount(json.counts.members)));
	}

	async refreshIfNeeded(url: string) {
		const urlObj = new URL(url);
		if (urlObj.host === new URL(this.info.cdn).host) {
			if (urlObj.searchParams.get("ex")) {
				if (
					Number.parseInt(urlObj.searchParams.get("ex") || "", 16) >
					Date.now() + CDN_LINK_MARGIN_MS
				) {
					return url;
				}
			}
			const newUrl = this.refreshURL(url);
			newUrl.then((_) => (url = _));
			return newUrl;
		}
		return url;
	}

	refreshTimeOut?: number;
	urlsToRefresh: [string, (arg: string) => void][] = [];
	refreshURL(url: string): Promise<string> {
		if (!this.refreshTimeOut) {
			this.refreshTimeOut = window.setTimeout(async () => {
				const refreshes = this.urlsToRefresh;
				this.urlsToRefresh = [];
				delete this.refreshTimeOut;
				let refreshed: string[] = [];
				try {
					const res = await apiFetch(this.info.api + "/attachments/refresh-urls", {
						method: "POST",
						body: JSON.stringify({attachment_urls: refreshes.map((_) => _[0])}),
						headers: this.headers,
					});
					if (res.ok) {
						const body: {refreshed_urls?: string[]} = await res.json();
						refreshed = body.refreshed_urls ?? [];
					}
				} catch (e) {
					console.error("Couldn't refresh attachment URLs:", e);
				}
				// A URL the server didn't refresh keeps its old form rather than waiting forever.
				refreshes.forEach(([url, settle], i) => settle(refreshed[i] ?? url));
			}, 100);
		}
		return new Promise((res) => {
			this.urlsToRefresh.push([url, res]);
		});
	}
}
// The boot snapshot's keys captured the uid each account had at boot: an identity move
// (adoptMovedInstanceUrls) re-keys it, in both outcomes — the switcher serialises this map over
// the store, so a stale key would resurrect the old one. Registered AFTER the class body: the
// D5 boot fold runs inside `static users = getBulkUsers()`, and a hook registered before the
// class would fire inside that init with the class binding still uninitialized (a TDZ
// ReferenceError in the closure, contained but on every boot fold). The boot snapshot builds
// from the folded json, so it needs no fire there.
onIdentityMoved((oldUid, newUid) => rekeyUsersSnapshot(Localuser.users, oldUid, newUid));

export {Localuser};

/** What a storage event for `userinfos` means for this tab: every account this tab's list held
 * that the new store value lacks was removed on this device (another tab's logout wins
 * everywhere). Ends each one's session here, drops it from the list and the session overlay,
 * and says where the page should go when the removed account was this tab's pick. Same-tab
 * writes never fire storage, so only a real cross-tab change reaches this. */
export function handleExternalAccountChange(
	oldUsers: Record<string, Specialuser>,
	newValue: string | null,
): {ended: string[]; navigateTo: string | null} {
	// A store value that is gone or unreadable reads as signed out: every known account left.
	const parsedFresh = parseStoredAccounts(newValue);
	const fresh = parsedFresh?.users ?? {};
	const freshRekeys = parsedFresh ? readRekeys(parsedFresh) : {};
	const freshRemovals = parsedFresh ? readRemovals(parsedFresh) : {};
	const ended: string[] = [];
	let navigateTo: string | null = null;
	// Asked before the loop takes accounts out of the list.
	const ranHere = runningAccountId({currentuser: Localuser.users.currentuser, users: oldUsers});
	for (const [uid, user] of Object.entries(oldUsers)) {
		if (Object.hasOwn(fresh, uid)) continue;
		// A re-keyed account (recorded in the re-key ledger and not tombstoned) moved rather
		// than logged out: leave it for the D3 re-key follower instead of ending its session.
		if (Object.hasOwn(freshRekeys, uid) && !Object.hasOwn(freshRemovals, uid)) continue;
		// A session-only account (a refused sign-in this tab keeps in the overlay) is absent
		// from the raw store by design: an ordinary cross-tab write is not its logout.
		if (overlaySessionOnly(uid)) continue;
		dropRemovedAccount(user, uid);
		ended.push(uid);
		// This tab ran the account (the same test the switcher's own logout makes). Another
		// account going, the stored default included, leaves this tab and its pick alone.
		if (ranHere === uid) {
			sessionStorage.removeItem("currentuser");
			// Where the switcher's own logout lands: an account is left, or the login when none is.
			navigateTo = Object.keys(fresh).length > 0 ? "/channels/@me" : "/login";
		}
	}
	// The list's default can't point at a removed account — by key, never a construction. A
	// session-only or re-keyed default is nobody's removal: it stays.
	if (
		Localuser.users.currentuser !== null &&
		!Object.hasOwn(fresh, Localuser.users.currentuser) &&
		!(
			Object.hasOwn(freshRekeys, Localuser.users.currentuser) &&
			!Object.hasOwn(freshRemovals, Localuser.users.currentuser)
		) &&
		!overlaySessionOnly(Localuser.users.currentuser)
	) {
		Localuser.users.currentuser = Object.keys(fresh)[0] ?? null;
	}
	return {ended, navigateTo};
}

/** The per-account half of handleExternalAccountChange, also used when a stale switcher pick
 * turns out to be gone: the account stops saving (removed), its session here ends, and it
 * leaves the list this tab shows and the session overlay's copy of the store. */
function dropRemovedAccount(specialUser: Specialuser, uid: string): void {
	const wasRemoved = specialUser.removed;
	specialUser.removed = true;
	if (!wasRemoved) {
		try {
			specialUser.endSession?.();
		} catch (error) {
			// The account still leaves the list: a session that failed to end can't keep it.
			console.error(error);
		}
	}
	if (Localuser.users.users[uid] === specialUser) delete Localuser.users.users[uid];
	// A refused sign-in keeps accounts in the overlay: drop it there too, so a save through
	// the shadowed view can't store the account back.
	const view = peekOverlay("userinfos");
	if (view !== undefined) {
		const parsed = parseStoredAccounts(view);
		if (parsed && Object.hasOwn(parsed.users, uid)) {
			delete parsed.users[uid];
			replaceSessionAccounts(JSON.stringify(parsed));
		}
	}
}

/** The wiring around handleExternalAccountChange: only the account store's own key and area
 * count, and a removal that took this tab's account moves the page. (The navigation handoff
 * writes sessionStorage; a sessionStorage-area event never means an account left.) An event
 * with no key is the whole area cleared in another tab (`localStorage.clear()`, or the browser
 * clearing the site's data): the account store went with it, so it reads as removed. */
export function handleStorageEvent(
	e: StorageEvent,
): {ended: string[]; navigateTo: string | null} | null {
	if (e.key !== null && e.key !== "userinfos") return null;
	if (e.storageArea && e.storageArea !== localStorage) return null;
	return handleExternalAccountChange(Localuser.users.users, e.key === null ? null : e.newValue);
}

// Joins the page's one storage listener (utils.ts), behind the re-key follower. That listener
// is not registered under the test runner: test files run side by side in one browser context
// on one origin, and another file's store write would fire here as a real storage event and
// tear down unrelated fixtures.
onStorageAfterRekeyFollower((e: StorageEvent) => {
	const result = handleStorageEvent(e);
	if (result?.navigateTo) pageNav.go(result.navigateTo);
});
