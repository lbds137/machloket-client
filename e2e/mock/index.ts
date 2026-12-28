/**
 * Route-mocked Spacebar instance for Playwright e2e tests.
 *
 * Covered URL surface (same-origin at http://localhost:4173 so the shared OFF_ORIGIN abort net
 * in e2e/fixtures.ts spares these routes while aborting any accidental external network traffic):
 *
 * Static / discovery:
 * - GET  /instances.json                            -> MOCK_INSTANCES (picker entry + bundled survivor)
 * - GET  /.well-known/spacebar/client               -> MOCK_WELL_KNOWN (api, gateway, cdn baseUrls)
 * - GET  /embed/avatars/:index.png                  -> 1x1 PNG (default user/member avatars)
 * - GET  /icons/:guildId/:hash.png                  -> 1x1 PNG (guild icon; .png only -
 *                                                      bundled /icons/*.svg pass through)
 * - GET  /stickers/:id.webp                         -> 1x1 PNG (sticker renders; served
 *                                                      inside the mock's own URL surface)
 * - GET  /emojis/:id.png                            -> 1x1 PNG (custom emoji renders)
 * - GET  /getupdates                                -> 200 text "e2e-mock" (the short-rev
 *                                                      nonce base; plain text by design)
 *
 * REST API (/api/v9 and /_spacebar):
 * - GET  /api/v9/ping                               -> MOCK_PING (instance metadata + tosPage: null)
 * - GET  /api/v9/policies/instance/config           -> MOCK_POLICIES_CONFIG (can_recover_account: false, register_dateOfBirth_required: true)
 * - GET  /api/v9/policies/instance/domains          -> cdn/gateway/apiEndpoint, + authCookie: true with that option
 * - POST /api/v9/auth/login                         -> MOCK_LOGIN_RESPONSE (neutral e2e-mock-token)
 * - GET  /api/v9/users/@me/settings-proto/2/json    -> MOCK_SETTINGS_PROTO (empty favoriteGifs proto)
 * - PATCH /api/v9/users/@me/settings-proto/2/json   -> MOCK_SETTINGS_PROTO
 * - GET  /_spacebar/api/v1/integrations/gif         -> MOCK_GIF_INTEGRATIONS (empty GIF providers)
 * - GET  /_spacebar/api/v1/integrations/gif/klipy   -> 404 (unconfigured by default; specs opt in)
 * - GET  /api/v9/guilds/:guildId/welcome-screen     -> MOCK_WELCOME_SCREEN (enabled: false)
 * - GET  /api/v9/guilds/:guildId/application-command-index -> MOCK_COMMAND_INDEX (3 chat-input
 *                                                      commands: visible / admins-only / denied)
 * - GET  /api/v9/guilds/:guildId/members/:userId    -> MOCK member (Member.resolveMember)
 * - PATCH /api/v9/users/@me/guilds/:guildId/settings -> {} (the guild mute / unmute)
 * - GET  /api/v9/users/@me/channels/closed          -> the closedChats option, by limit and before
 * - POST /api/v9/users/@me/channels                 -> reopens one of them (CHANNEL_CREATE, then
 *                                                      the chat), else 404 10013
 * - GET  /api/v9/channels/:channelId/messages       -> per-channel history, grouped from the
 *                                                      messages option (newest-first; before/
 *                                                      after/around pages served from it)
 * - POST /api/v9/channels/:channelId/messages       -> 200 {} (a sent message, e.g. the forward
 *                                                      flow's send; pinned from capturedRequests)
 * - POST /api/v9/channels/:channelId/messages/:id/ack -> 200 {token: null}
 * - POST /api/v9/read-states/ack-bulk               -> 200 {token: null}
 * - GET  /api/v9/users/:userId/profile              -> user profile + empty badges/mutuals
 * - POST /api/v9/interactions                       -> 204 No Content
 * - GET  /api/v9/invites/:code                      -> MOCK_INVITE (the invite page's preview)
 * - POST /api/v9/invites/:code                      -> {guild: {id}} (acceptInvite's join)
 * - GET  /api/v9/oauth2/authorize                   -> code-flow consent prompt (or 400 on bad client_id/redirect_uri)
 * - POST /api/v9/oauth2/authorize                   -> {location} with ?code= on authorize:true, ?error=access_denied on authorize:false
 * - GET  /api/v9/oauth2/tokens                      -> list of authorized OAuth2 apps for User Settings
 * - DELETE /api/v9/oauth2/tokens/:id                -> 204 revokes an authorized OAuth2 app (404 if unknown)
 * - GET  /api/v9/channels/:channelId                -> a fixture channel, else 404 10003
 * - POST /api/v9/users/@me/export                   -> MOCK_USER_EXPORT (password-checked attachment download)
 * - *    /api/v9/users/@me/mfa/recovery             -> 404 (no hold pending)
 * - GET  http://127.0.0.1:4173/e2e-assets/*          -> the embed fixture's inline SVGs
 * - Any other /api/*, /.well-known/*, /_spacebar/*  -> route.abort("failed") so missed routes fail loudly
 *
 * Gateway WebSocket (ws://localhost:4173):
 * - Server -> Client on connect: op 10 HELLO ({heartbeat_interval: 41250})
 * - Client -> Server op 1 / op 40 (heartbeat)       -> Server op 11 HEARTBEAT_ACK
 * - Client -> Server op 2 (IDENTIFY)                -> Server op 0 READY (carries the blocked
 *                                                      peer's type-2 relationship), then op 0
 *                                                      GUILD_CREATE
 * - Client -> Server op 8 (REQUEST_GUILD_MEMBERS)   -> Server op 0 GUILD_MEMBERS_CHUNK
 * - Client -> Server op 6 (RESUME)                  -> Server op 9 invalid session: no state is
 *                                                      kept, the app re-identifies afresh and the
 *                                                      op 2 path replays READY + GUILD_CREATE
 * - Client -> Server op 14 is not answered (member-list events; only a desktop-profile
 *   spec with a visible member list would need GUILD_MEMBER_LIST_UPDATE)
 */

import {existsSync} from "node:fs";
import {join} from "node:path";
import type {Page, Route} from "@playwright/test";
import type {ModalCreateEvent} from "../../src/webpage/interactions/modal";
import {MessageComponentType} from "../../src/webpage/jsontypes";
import type {
	actionRow,
	button,
	channeljson,
	commandJson,
	ConnectionJson,
	embedjson,
	expSessionJson,
	guildjson,
	mainuserjson,
	memberjson,
	messagejson,
	presencejson,
	readStateEntry,
	readyjson,
	rolesjson,
	select,
	stickerJson,
	userjson,
	welcomeScreen,
} from "../../src/webpage/jsontypes";
import type {ListedInstance} from "../../src/webpage/utils/instanceOverlay";
import {type ContractLog, emptyLog, serverContract} from "../contract";

export const PREVIEW_HOST = "localhost:4173";
export const MOCK_INSTANCE_ORIGIN = `http://${PREVIEW_HOST}`;
export const MOCK_GATEWAY_ORIGIN = `ws://${PREVIEW_HOST}`;
export const MOCK_INSTANCE_NAME = "Mock Instance";
export const MOCK_TOKEN = "e2e-mock-token";

export const MOCK_USER_ID = "1200000000000000001";
export const MOCK_BOT_USER_ID = "1200000000000000002";
export const MOCK_GUILD_ID = "1200000000000000100";
/** A second guild, joined mid-session via the gateway (guild-open, join-landing). */
export const OTHER_GUILD_ID = "1200000000000000106";
export const MOCK_CHANNEL_ID = "1200000000000000200";
export const MOCK_BUTTON_MESSAGE_ID = "1200000000000000300";
export const MOCK_TEXT_MESSAGE_ID = "1200000000000000301";
export const MOCK_SELECT_MESSAGE_ID = "1200000000000000302";
export const MOCK_EMBED_MESSAGE_ID = "1200000000000000299";
export const MOCK_SINGLE_SELECT_MESSAGE_ID = "1200000000000000305";
export const MOCK_BLOCKED_MESSAGE_B_ID = "1200000000000000298";
export const MOCK_BLOCKED_MESSAGE_A_ID = "1200000000000000297";
export const MOCK_FORWARD_MESSAGE_ID = "1200000000000000296";
export const MOCK_BLOCKED_USER_ID = "1200000000000000003";
export const MOCK_OAUTH2_CLIENT_ID = "1200000000000000900";
export const MOCK_OAUTH2_APP_NAME = "Mock OAuth App";
export const MOCK_OAUTH2_REDIRECT_URI = `${MOCK_INSTANCE_ORIGIN}/oauth2-e2e-callback`;

export interface MockAuthorizedAppEntry {
	id: string;
	application: {
		id: string;
		name: string;
		icon: string | null;
		description: string | null;
	};
	scopes: string[];
	expires: string | null;
}

export const MOCK_AUTHORIZED_APPS: MockAuthorizedAppEntry[] = [
	{
		id: MOCK_OAUTH2_CLIENT_ID,
		application: {
			id: MOCK_OAUTH2_CLIENT_ID,
			name: MOCK_OAUTH2_APP_NAME,
			icon: null,
			description: "Playwright mock OAuth2 application",
		},
		scopes: ["identify", "email"],
		expires: "2027-06-15T12:00:00.000Z",
	},
];

// 1x1 transparent PNG so default avatar requests (/embed/avatars/*.png, guild.ts member icons) settle 200.
const TRANSPARENT_PNG = Buffer.from(
	"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4nGMAAQAABQABDQottAAAAABJRU5ErkJggg==",
	"base64",
);

// src/webpage/utils/instanceOverlay.ts (ListedInstance / mergeInstanceLists) and the
// home picker cards in src/webpage/home.ts
export const MOCK_INSTANCES: ListedInstance[] = [
	{
		name: MOCK_INSTANCE_NAME,
		description: "Playwright route-mocked Spacebar instance",
		url: MOCK_INSTANCE_ORIGIN,
	},
	{
		name: "Spacebar",
		description: "Official Spacebar Instance",
		url: "https://spacebar.chat",
		// A real built asset: the picker loads it, and the catch-all net 404s phantoms.
		icon: "/logo.svg",
	},
];

// src/webpage/utils/utils.ts (getApiUrlsV2 well-known discovery)
// src/webpage/test/setup.ts (addInstance template)
export const MOCK_WELL_KNOWN = {
	api: {
		baseUrl: MOCK_INSTANCE_ORIGIN,
		apiVersions: {default: "9"},
	},
	gateway: {
		baseUrl: MOCK_GATEWAY_ORIGIN,
		encoding: ["json"],
		compression: ["zlib-stream"],
	},
	cdn: {
		baseUrl: MOCK_INSTANCE_ORIGIN,
	},
};

// src/webpage/localuser.ts (isPing / pingEndpoint)
// src/webpage/register.ts (tosLogic reads json.instance.tosPage)
export const MOCK_PING = {
	ping: "pong!",
	instance: {
		id: "100000000000000000",
		name: MOCK_INSTANCE_NAME,
		description: "Playwright route-mocked Spacebar instance",
		image: null,
		correspondenceEmail: null,
		correspondenceUserID: null,
		frontPage: null,
		tosPage: null,
	},
};

// src/webpage/login.ts (recover checks res.can_recover_account)
// src/webpage/register.ts (makeRegister checks res.register_dateOfBirth_required)
export const MOCK_POLICIES_CONFIG = {
	can_recover_account: false,
	register_dateOfBirth_required: true,
};

// src/webpage/localuser.ts (showusersettings fetches instance policy metadata, connections, sessions, teams)
export const MOCK_INSTANCE_POLICIES = {
	instanceName: MOCK_INSTANCE_NAME,
	instanceDescription: null,
	frontPage: null,
	tosPage: null,
	correspondenceEmail: null,
	correspondenceUserID: null,
	image: null,
	instanceId: "100000000000000000",
	autoCreateBotUsers: false as const,
	publicUrl: null,
};

export const MOCK_USER_CONNECTIONS: ConnectionJson[] = [];

export const MOCK_CONNECTIONS: Record<string, {enabled: boolean; icon_url?: string}> = {};

export const MOCK_AUTH_SESSIONS: {user_sessions: expSessionJson[]} = {
	user_sessions: [],
};

export const MOCK_TEAMS: {id: string; name: string}[] = [];

export const MOCK_APPLICATIONS: {
	id: string;
	name: string;
	cover_image?: string | null;
	icon?: string | null;
	bot?: unknown;
}[] = [];

export const MOCK_EXPORT_FILENAME = `machloket-export-${MOCK_USER_ID}-20261026.json`;
export const MOCK_EXPORT_PASSWORD = "mock-export-password";

export const MOCK_USER_EXPORT = {
	format_version: 1,
	exported_at: "2026-10-26T00:00:00.000Z",
	user: {
		id: MOCK_USER_ID,
		username: "testuser",
	},
	cloud_attachments: [],
};

export const MOCK_USER_SETTINGS = {
	afk_timeout: 300,
	allow_accessibility_detection: false,
	animate_emoji: true,
	animate_stickers: 0,
	contact_sync_enabled: false,
	convert_emoticons: true,
	custom_status: null,
	default_guilds_restricted: false,
	detect_platform_accounts: true,
	developer_mode: false,
	disable_games_tab: false,
	enable_tts_command: false,
	explicit_content_filter: 0,
	friend_discovery_flags: 0,
	friend_source_flags: {all: false},
	gateway_connected: true,
	gif_auto_play: true,
	guild_folders: [],
	guild_positions: [],
	inline_attachment_media: true,
	inline_embed_media: true,
	locale: "en-US",
	message_display_compact: false,
	native_phone_integration_enabled: false,
	render_embeds: true,
	render_reactions: true,
	restricted_guilds: [],
	show_current_game: true,
	status: "online",
	stream_notifications_enabled: false,
	theme: "dark",
	timezone_offset: 0,
	view_nsfw_guilds: false,
};

// src/webpage/login.ts (makeLogin onSubmit reads res.token)
// src/webpage/test/setup.ts (acceptAuth template)
// Carries both partial `user_settings` (read by login.ts) and full `settings` (required by the
// server contract): do not deduplicate them.
export const MOCK_LOGIN_RESPONSE = {
	token: MOCK_TOKEN,
	user_id: MOCK_USER_ID,
	date_of_birth_required: false,
	user_settings: {
		locale: "en",
		theme: "dark",
	},
	settings: MOCK_USER_SETTINGS,
};

// src/webpage/favorites.ts (the settings-proto GET/PATCH)
export const MOCK_SETTINGS_PROTO = {
	settings: {},
};

// src/webpage/localuser.ts (gottenReady fetches /_spacebar/api/v1/integrations/gif)
export const MOCK_GIF_INTEGRATIONS = {
	providers: {},
};

// src/webpage/guild.ts (showWelcome fetches /guilds/:id/welcome-screen on GUILD_CREATE)
export const MOCK_WELCOME_SCREEN: welcomeScreen = {
	enabled: false,
	description: "",
	welcome_channels: [],
};

// src/webpage/localuser.ts (gottenReady constructs User from ready.d.user)
// src/webpage/jsontypes.ts (mainuserjson)
export const MOCK_USER: mainuserjson = {
	id: MOCK_USER_ID,
	username: "testuser",
	discriminator: "0001",
	avatar: null,
	bot: false,
	nsfw_allowed: true,
	public_flags: 0,
	bio: "",
	accent_color: 0,
	theme_colors: null,
	pronouns: "",
	flags: 0,
	mfa_enabled: false,
	premium: false,
	premium_type: 0,
	premium_since: null,
	purchased_flags: 0,
	premium_usage_flags: 0,
	verified: true,
	disabled: false,
	email: "testuser@example.test",
	badge_ids: [],
};

// PublicUser view of a mainuserjson for member/message/profile payloads (no private account fields).
const publicUser = (u: mainuserjson): userjson => ({
	id: u.id,
	username: u.username,
	discriminator: u.discriminator,
	avatar: u.avatar,
	bot: u.bot,
	public_flags: u.public_flags,
	accent_color: u.accent_color,
	theme_colors: u.theme_colors,
	pronouns: u.pronouns,
	premium_type: u.premium_type,
	badge_ids: u.badge_ids,
});

export const MOCK_PUBLIC_USER: userjson = publicUser(MOCK_USER);

// PartialUser view for message authors and relationship/DM recipients (no profile/private fields).
const partialUser = (u: userjson): userjson => ({
	id: u.id,
	username: u.username,
	discriminator: u.discriminator,
	avatar: u.avatar,
	bot: u.bot,
	accent_color: u.accent_color,
	public_flags: u.public_flags,
});
export const MOCK_PARTIAL_USER: userjson = partialUser(MOCK_PUBLIC_USER);

const messageMember = (
	m: NonNullable<messagejson["member"]>,
): NonNullable<messagejson["member"]> => {
	const {user: _user, ...rest} = m;
	return rest;
};

// src/webpage/user.ts (User.checkuser) & src/webpage/interactions/compontents.ts (compObj.bot)
// src/webpage/jsontypes.ts (userjson)
export const MOCK_BOT_USER: userjson = {
	id: MOCK_BOT_USER_ID,
	username: "HelperBot",
	discriminator: "0001",
	avatar: null,
	bot: true,
	public_flags: 0,
	accent_color: 0,
	theme_colors: null,
	pronouns: "",
	premium_type: 0,
	badge_ids: [],
};

// src/webpage/role.ts & src/webpage/channel.ts (hasPermission checks @everyone role id === guild.id)
// Bits: VIEW_CHANNEL (1<<10) | SEND_MESSAGES (1<<11) | READ_MESSAGE_HISTORY (1<<16) | USE_APPLICATION_COMMANDS (1<<31) | ATTACH_FILES (1<<15) = 2147585024.
// Deliberately NOT admin (no 1<<3): the slash-perm pins need a member whose filtering is
// visible - an ADMINISTRATOR skips the per-command filter (channelCommandAccess).
export const MOCK_EVERYONE_ROLE: rolesjson = {
	id: MOCK_GUILD_ID,
	name: "@everyone",
	color: 0,
	colors: {primary_color: 0},
	description: null,
	hoist: false,
	position: 0,
	permissions: "2147585024",
	managed: false,
	mentionable: false,
	icon: "",
	unicode_emoji: "",
	flags: 0,
};

// src/webpage/channel.ts (Channel constructor) & (createguildHTML button.channelbutton)
// src/webpage/jsontypes.ts (channeljson)
export const MOCK_CHANNEL: channeljson & {name: string} = {
	id: MOCK_CHANNEL_ID,
	guild_id: MOCK_GUILD_ID,
	name: "general",
	type: 0,
	topic: "General discussion",
	nsfw: false,
	position: 0,
	last_message_id: MOCK_SINGLE_SELECT_MESSAGE_ID,
	rate_limit_per_user: 0,
	permission_overwrites: [],
	default_auto_archive_duration: 1440,
	icon: "",
	owner_id: MOCK_USER_ID,
	parent_id: "",
	last_pin_timestamp: "",
	video_quality_mode: null,
	flags: 0,
	default_thread_rate_limit_per_user: 0,
};

// A channel @everyone can't view (VIEW_CHANNEL = 1 << 10 denied): a deep link to it must
// land in the guild's visible fallback, never focus it.
export const MOCK_HIDDEN_CHANNEL_ID = "1200000000000000201";
export const MOCK_HIDDEN_CHANNEL: channeljson & {name: string} = {
	...MOCK_CHANNEL,
	id: MOCK_HIDDEN_CHANNEL_ID,
	name: "staff",
	topic: "",
	position: 1,
	permission_overwrites: [{id: MOCK_GUILD_ID, type: 0, allow: "0", deny: "1024"}],
};

// An 18+ channel for the sensitive-content settings (S4): the mock account has
// nsfw_allowed: true, so the gate's ask/block/show variants are all reachable.
export const MOCK_NSFW_CHANNEL_ID = "1200000000000000202";
export const MOCK_NSFW_CHANNEL: channeljson & {name: string} = {
	...MOCK_CHANNEL,
	id: MOCK_NSFW_CHANNEL_ID,
	name: "after-dark",
	topic: "",
	position: 2,
	nsfw: true,
};

// Served only to a spec asking through `extraChannels`, so the sidebar the screenshot pins see
// stays as it is.
export const MOCK_VOICE_CHANNEL: channeljson & {name: string} = {
	...MOCK_CHANNEL,
	id: "1200000000000000203",
	name: "hangout",
	type: 2,
	topic: "",
	position: 3,
};
export const MOCK_FORUM_CHANNEL: channeljson & {name: string} = {
	...MOCK_CHANNEL,
	id: "1200000000000000204",
	name: "questions",
	type: 15,
	topic: "",
	position: 4,
};
export const MOCK_ARCHIVED_THREAD_ID = "1200000000000000207";
export const MOCK_ARCHIVED_THREAD: channeljson & {name: string} = {
	...MOCK_CHANNEL,
	id: MOCK_ARCHIVED_THREAD_ID,
	name: "archived-thread",
	type: 11,
	topic: "",
	position: 5,
	parent_id: MOCK_CHANNEL_ID,
	last_message_id: "",
	thread_metadata: {
		archived: true,
		auto_archive_duration: 1440,
		archive_timestamp: "2025-01-02T00:00:00.000Z",
		locked: false,
		create_timestamp: "2025-01-01T00:00:00.000Z",
	},
};

// src/webpage/guild.ts (Guild constructor) & (generateGuildIcon)
// src/webpage/jsontypes.ts (guildjson)
export const MOCK_GUILD: guildjson = {
	application_command_counts: {},
	channels: [MOCK_CHANNEL, MOCK_HIDDEN_CHANNEL, MOCK_NSFW_CHANNEL],
	threads: [],
	data_mode: "",
	emojis: [],
	guild_scheduled_events: [],
	id: MOCK_GUILD_ID,
	large: false,
	lazy: false,
	member_count: 2,
	members: [],
	premium_subscription_count: 0,
	presences: [],
	properties: {
		name: "Mock Guild",
		description: "Fixture guild for e2e tests",
		icon: "e2eicon",
		splash: "",
		banner: "",
		features: [],
		preferred_locale: "en-US",
		// NOT the fixture member: guild.ts channelCommandAccess's owner bypass passes everything,
		// which would silent the slash-perm pins. The bot persona owns the guild.
		owner_id: MOCK_BOT_USER_ID,
		application_id: "",
		afk_channel_id: "",
		afk_timeout: 300,
		system_channel_id: MOCK_CHANNEL_ID,
		verification_level: 0,
		explicit_content_filter: 0,
		default_message_notifications: 0,
		mfa_level: 0,
		vanity_url_code: null,
		premium_tier: 0,
		premium_progress_bar_enabled: false,
		system_channel_flags: 0,
		discovery_splash: "",
		rules_channel_id: "",
		public_updates_channel_id: "",
		max_video_channel_users: 25,
		max_members: 250000,
		nsfw_level: 0,
		nsfw: false,
		hub_type: null,
		home_header: null,
		id: MOCK_GUILD_ID,
		latest_onboarding_question_id: null,
		max_stage_video_channel_users: 50,
		safety_alerts_channel_id: "",
	},
	roles: [MOCK_EVERYONE_ROLE],
	stage_instances: [],
	stickers: [],
	version: "",
	guild_hashes: {},
	joined_at: "2025-01-01T00:00:00.000Z",
};

// src/webpage/member.ts (Member.new) & src/webpage/localuser.ts (gotChunk / getmembers)
// src/webpage/jsontypes.ts (memberjson)
export const MOCK_MEMBER: memberjson = {
	id: MOCK_USER_ID,
	user: MOCK_PUBLIC_USER,
	guild_id: MOCK_GUILD_ID,
	roles: [],
	joined_at: "2025-01-01T00:00:00.000Z",
	premium_since: null,
	deaf: false,
	mute: false,
	pending: false,
};

export const MOCK_BOT_MEMBER: memberjson = {
	id: MOCK_BOT_USER_ID,
	user: MOCK_BOT_USER,
	guild_id: MOCK_GUILD_ID,
	roles: [],
	joined_at: "2025-01-01T00:00:00.000Z",
	premium_since: null,
	deaf: false,
	mute: false,
	pending: false,
};

// src/webpage/user.ts (handleRelationship: relationshipType = relation.type) — READY
// carries the type-2 relationship, and User.checkuser hands every later resolution the
// SAME instance, so messages by this peer render the blocked run (message.ts
// generateMessage's relationshipType === 2 branches).
export const MOCK_BLOCKED_USER: userjson = {
	id: MOCK_BLOCKED_USER_ID,
	username: "BlockedPeer",
	discriminator: "0004",
	avatar: null,
	bot: false,
	public_flags: 0,
	accent_color: 0,
	theme_colors: null,
	pronouns: "",
	premium_type: 0,
	badge_ids: [],
};

export const MOCK_BLOCKED_MEMBER: memberjson = {
	id: MOCK_BLOCKED_USER_ID,
	user: MOCK_BLOCKED_USER,
	guild_id: MOCK_GUILD_ID,
	roles: [],
	joined_at: "2025-01-01T00:00:00.000Z",
	premium_since: null,
	deaf: false,
	mute: false,
	pending: false,
};

// src/webpage/interactions/compontents.ts (class ActionRow) & (class Select -> FancySelect)
// src/webpage/utils/fancySelect.ts (FancySelect phone sheet options, min/max)
// src/webpage/jsontypes.ts (MessageComponentType.ActionRow = 1, MessageComponentType.StringSelect = 3)
export const MOCK_SINGLE_SELECT_ROW: actionRow = {
	type: MessageComponentType.ActionRow,
	components: [
		{
			type: MessageComponentType.StringSelect,
			custom_id: "e2e-single-select",
			// The placeholder renders: it is the closed box's hint and the sheet header's
			// text while nothing is chosen (select-sheet.spec.ts pins the header text).
			placeholder: "Pick one role",
			min_values: 1,
			max_values: 1,
			options: [
				{label: "Alpha", value: "alpha", description: "First pick", default: false},
				{label: "Beta", value: "beta", description: "Second pick", default: false},
				{label: "Gamma", value: "gamma", description: "Third pick", default: false},
			],
		} satisfies select,
	],
};

export const MOCK_SELECT_ROW: actionRow = {
	type: MessageComponentType.ActionRow,
	components: [
		{
			type: MessageComponentType.StringSelect,
			custom_id: "e2e-role-select",
			placeholder: "Pick notification roles",
			min_values: 1,
			max_values: 2,
			options: [
				{
					label: "Announcements",
					value: "announcements",
					description: "Release and outage notices",
					default: false,
				},
				{
					label: "Builds",
					value: "builds",
					description: "CI and nightly build alerts",
					default: false,
				},
				{
					label: "Releases",
					value: "releases",
					description: "Tagged version announcements",
					default: false,
				},
			],
		} satisfies select,
	],
};

// src/webpage/interactions/compontents.ts (class Button -> postInteraction; the bot's modal
// comes back as a gateway INTERACTION_MODAL_CREATE keyed by the POST's nonce, not in the
// REST response — compontents.ts postInteraction ignores the response body)
export const MOCK_BUTTON_ROW: actionRow = {
	type: MessageComponentType.ActionRow,
	components: [
		{
			type: MessageComponentType.Button,
			style: 1,
			label: "Open form",
			custom_id: "e2e-form-button",
		} satisfies button,
	],
};

// A bot's form taller than a phone screen with the keyboard up: three paragraph fields
// plus a select (mirrors src/webpage/interactions/modalPhone.test.ts's tallModal). The
// nonce is the one from the interaction POST that opened it — a spec reads it back from
// capturedRequests and sends INTERACTION_MODAL_CREATE via sendGatewayEvent.
function paragraph(custom_id: string) {
	return {
		type: 18,
		label: custom_id,
		component: {type: 4, custom_id, style: 2, required: false},
	};
}
// src/webpage/interactions/modal.ts (FieldDef: required !== false; textField problem():
// empty + required -> I18n.interactions.modalRequired, length outside
// min_length..max_length -> modalLength). A one-line required field and an optional
// one with a length window — the client-side validation pins submit against it.
export const MOCK_REQUIRED_MODAL: Omit<ModalCreateEvent, "nonce"> = {
	id: "1200000000000000401",
	channel_id: MOCK_CHANNEL_ID,
	custom_id: "e2e-validated-form",
	title: "Validated",
	application: {id: MOCK_BOT_USER_ID, name: "HelperBot"},
	components: [
		{
			type: 18,
			label: "Required",
			component: {type: 4, custom_id: "must", style: 1, required: true},
		},
		{
			type: 18,
			label: "Length window",
			component: {
				type: 4,
				custom_id: "window",
				style: 1,
				required: false,
				min_length: 5,
				max_length: 10,
			},
		},
	],
};
export const MOCK_FORM_MODAL: Omit<ModalCreateEvent, "nonce"> = {
	id: "1200000000000000400",
	channel_id: MOCK_CHANNEL_ID,
	custom_id: "e2e-form",
	title: "Row 9",
	application: {id: MOCK_BOT_USER_ID, name: "HelperBot"},
	components: [
		{type: 10, content: "Some words about the form.\n\nAnd some more."},
		paragraph("first"),
		paragraph("second"),
		paragraph("third"),
		{
			type: 18,
			label: "Select",
			component: {type: 3, custom_id: "pick", required: false, options: [{label: "A", value: "a"}]},
		},
	],
};

// src/webpage/embed.ts (generateRich: thumbnail floats top-right beside the text;
// generateArticle: a "video" embed renders its thumbnail and swaps to a YouTube player
// iframe on tap via youtubeEmbedSrc). The image host is 127.0.0.1 - deliberately a
// different host than the mock's cdn (localhost:4173) so localuser.refreshIfNeeded
// returns the URLs untouched instead of batching a POST /attachments/refresh-urls;
// real embed images point at third-party hosts anyway. Every boot renders the embed
// message, so mountMockInstance fulfills these paths with the inline SVGs below.
export const MOCK_EMBED_THUMB_URL = "http://127.0.0.1:4173/e2e-assets/character-thumb.svg";
export const MOCK_EMBED_POSTER_URL = "http://127.0.0.1:4173/e2e-assets/video-poster.svg";

// Inline SVGs, not binary PNGs: deterministic by construction and readable in review.
// Pure shapes, no text, so no font metrics enter the Deck-local baseline.
const svg = (body: string): string =>
	`<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 96 96">${body}</svg>`;
const EMBED_ASSETS = new Map([
	[
		new URL(MOCK_EMBED_THUMB_URL).pathname,
		svg(
			'<circle cx="48" cy="48" r="40" fill="#2d7d46"/><rect x="40" y="16" width="16" height="64" fill="#7bd389"/>',
		),
	],
	[
		new URL(MOCK_EMBED_POSTER_URL).pathname,
		svg(
			'<rect width="96" height="96" fill="#8a5a2b"/><polygon points="38,30 70,48 38,66" fill="#f0e6d2"/>',
		),
	],
]);

export const MOCK_RICH_EMBED: embedjson = {
	type: "rich",
	color: 0x5865f2,
	provider: {name: "CardBot"},
	author: {name: "CardBot"},
	title: "Character: Juniper",
	description: "Level 12 wanderer with a knack for finding trouble.",
	fields: [
		{name: "Class", value: "Wanderer", inline: true},
		{name: "Level", value: "12", inline: true},
	],
	footer: {text: "CardBot • e2e"},
	timestamp: "2025-01-01T11:58:00.000Z",
	thumbnail: {url: MOCK_EMBED_THUMB_URL, proxy_url: MOCK_EMBED_THUMB_URL, width: 48, height: 48},
};

export const MOCK_VIDEO_EMBED: embedjson = {
	type: "video",
	// embedjson requires `author` on every embed; the article renderer never reads it.
	author: {},
	provider: {name: "YouTube"},
	title: "e2e fixture clip",
	// 16:9 under a 4:3 poster, and wider than a phone: the player must follow the video and still fit.
	video: {url: "https://www.youtube.com/embed/e2eFixtured01", width: 1280, height: 720},
	thumbnail: {
		url: MOCK_EMBED_POSTER_URL,
		proxy_url: MOCK_EMBED_POSTER_URL,
		width: 480,
		height: 360,
	},
};

// The /invite/:code page (src/webpage/invite.ts) reads guild.name/icon/banner/
// discovery_splash + inviter.username off the preview answer; acceptInvite (utils/
// acceptInvite.ts) POSTs the same path and reads {guild:{id}} (or the old guild_id).
// The guild is the mock's own, so an accept lands /channels/:guildId in the booted app.
export const MOCK_INVITE_CODE = "e2e-invite";
export const MOCK_INVITE = {
	code: MOCK_INVITE_CODE,
	guild: {
		id: MOCK_GUILD_ID,
		name: "Mock Guild",
		icon: null,
		banner: null,
		discovery_splash: null,
	},
	inviter: {id: MOCK_BOT_USER_ID, username: "HelperBot"},
	channel: {name: "general"},
};

// src/webpage/guild.ts (getCommandsFetch / getCommands: chat-input type 1 only;
// memberCanSee: per-command overrides via commandAllowedFor, then default_member_permissions
// where "0" is Discord's admins-only). The member holds only 2147585024 - no ADMINISTRATOR - so
// the two hidden commands below are hidden BY the pins being tested. The app's owner is the
// bot itself, so the app-owner bypass can't leak the denied command either.
let commandIdCounter = 500;
function command(
	name: string,
	extra: Pick<commandJson, "default_member_permissions" | "permissions">,
): commandJson {
	return {
		id: "1200000000000000" + commandIdCounter++,
		type: 1,
		application_id: MOCK_BOT_USER_ID,
		guild_id: MOCK_GUILD_ID,
		name,
		description: "e2e command " + name,
		dm_permission: false,
		nsfw: false,
		global_popularity_rank: 0,
		version: "1",
		handler: 1,
		...extra,
	};
}
export const MOCK_COMMAND_INDEX: {application_commands: commandJson[]; applications: unknown[]} = {
	application_commands: [
		command("e2evisible", {}),
		// "0" = admins-only; the member is not one.
		command("e2eadminonly", {default_member_permissions: "0"}),
		// An explicit per-user deny outranks everything but the bypasses.
		// An explicit deny in the command's permissions table outranks everything but the
		// bypasses (Spacebar's shape: `user` is one boolean on the command, not an id map).
		command("e2edenied", {permissions: {user: false}}),
	],
	applications: [{id: MOCK_BOT_USER_ID, name: "HelperBot", owner_id: MOCK_BOT_USER_ID}],
};

// src/webpage/message.ts (generateMessage: message_reference.type === 1 renders the
// forwardBlock card from message_snapshots[0]; the reply-bar path skips type 1) —
// the card labels the SOURCE channel from message_reference.channel_id.
export const MOCK_FORWARD_MESSAGE: messagejson = {
	id: MOCK_FORWARD_MESSAGE_ID,
	channel_id: MOCK_CHANNEL_ID,
	guild_id: MOCK_GUILD_ID,
	author: MOCK_BOT_USER,
	member: MOCK_BOT_MEMBER,
	content: "",
	timestamp: "2025-01-01T11:55:00.000Z",
	edited_timestamp: null,
	tts: false,
	mention_everyone: false,
	mentions: [],
	mention_roles: [],
	attachments: [],
	embeds: [],
	reactions: [],
	nonce: "e2e-nonce-4",
	pinned: false,
	type: 0,
	message_reference: {type: 1, channel_id: MOCK_CHANNEL_ID, message_id: MOCK_TEXT_MESSAGE_ID},
	message_snapshots: [
		{
			message: {
				content: "Forwarded from earlier: the original answer, kept verbatim.",
				timestamp: "2025-01-01T10:00:00.000Z",
				edited_timestamp: null,
				type: 0,
				attachments: [],
				embeds: [],
				mentions: [],
				mention_roles: [],
			},
		},
	],
};

// The blocked peer's run: two consecutive messages collapsing behind one bar
// (message.ts generateMessage: the run's first build gets .blocked.topMessage and the
// showBlockedMessages count; later ones go zeroheight until expanded via ignoredblock).
export const MOCK_BLOCKED_MESSAGES: messagejson[] = [
	{
		id: MOCK_BLOCKED_MESSAGE_B_ID,
		channel_id: MOCK_CHANNEL_ID,
		guild_id: MOCK_GUILD_ID,
		author: MOCK_BLOCKED_USER,
		member: MOCK_BLOCKED_MEMBER,
		content: "blocked message two",
		timestamp: "2025-01-01T11:57:00.000Z",
		edited_timestamp: null,
		tts: false,
		mention_everyone: false,
		mentions: [],
		mention_roles: [],
		attachments: [],
		embeds: [],
		reactions: [],
		nonce: "e2e-nonce-5",
		pinned: false,
		type: 0,
	},
	{
		id: MOCK_BLOCKED_MESSAGE_A_ID,
		channel_id: MOCK_CHANNEL_ID,
		guild_id: MOCK_GUILD_ID,
		author: MOCK_BLOCKED_USER,
		member: MOCK_BLOCKED_MEMBER,
		content: "blocked message one",
		timestamp: "2025-01-01T11:56:00.000Z",
		edited_timestamp: null,
		tts: false,
		mention_everyone: false,
		mentions: [],
		mention_roles: [],
		attachments: [],
		embeds: [],
		reactions: [],
		nonce: "e2e-nonce-6",
		pinned: false,
		type: 0,
	},
];

// A spoiler-tagged attachment for the sensitive-content settings (S4): the SPOILER_
// filename prefix is what File.getHTML keys the cover on (file.ts `spoiler`). It rides
// the per-test `messages` option (MockInstanceOptions), NOT the shared MOCK_MESSAGES:
// any height added to the shared #general list shifts the embed messages' viewport
// position, and the icons.spec right-click on a drawer channelbutton loses its
// hit-test to an overlapping embed when the timing lands wrong.
export const MOCK_SPOILER_MESSAGE_ID = "1200000000000000304";
const hexExpiry = (ms: number) => Math.round(ms).toString(16);
export const MOCK_SPOILER_MESSAGE: messagejson = {
	id: MOCK_SPOILER_MESSAGE_ID,
	channel_id: MOCK_CHANNEL_ID,
	guild_id: MOCK_GUILD_ID,
	author: MOCK_PUBLIC_USER,
	member: MOCK_MEMBER,
	content: "here, one spoiler:",
	timestamp: "2025-01-01T12:01:30.000Z",
	edited_timestamp: null,
	tts: false,
	mention_everyone: false,
	mentions: [],
	mention_roles: [],
	attachments: [
		{
			id: "1200000000000000901",
			filename: "SPOILER_kekw.png",
			content_type: "image/png",
			size: 1024,
			url: `${MOCK_INSTANCE_ORIGIN}/attachments/1/9/SPOILER_kekw.png?ex=${hexExpiry(Date.now() + 30 * 86400e3)}`,
			width: 320,
			height: 240,
		},
	],
	embeds: [],
	reactions: [],
	nonce: "e2e-nonce-8",
	pinned: false,
	type: 0,
};

// The single-select sheet's message: the run's newest (bottom-most in #general), whose
// tap answers immediately - radio markers, no Apply footer (fancySelect.ts multi !== 1).
export const MOCK_SINGLE_MESSAGE: messagejson = {
	id: MOCK_SINGLE_SELECT_MESSAGE_ID,
	channel_id: MOCK_CHANNEL_ID,
	guild_id: MOCK_GUILD_ID,
	author: MOCK_BOT_USER,
	member: MOCK_BOT_MEMBER,
	content: "Pick exactly one:",
	timestamp: "2025-01-01T12:02:00.000Z",
	edited_timestamp: null,
	tts: false,
	mention_everyone: false,
	mentions: [],
	mention_roles: [],
	attachments: [],
	embeds: [],
	reactions: [],
	nonce: "e2e-nonce-7",
	pinned: false,
	type: 0,
	components: [MOCK_SINGLE_SELECT_ROW],
};

// src/webpage/channel.ts (putmessages expects newest-first array from GET /channels/:id/messages?limit=100)
// src/webpage/message.ts (Message constructor) & src/webpage/jsontypes.ts (messagejson)
export const MOCK_MESSAGES: messagejson[] = [
	// The newest message, bottom-most in #general (the channel's last_message_id).
	MOCK_SINGLE_MESSAGE,
	{
		id: MOCK_SELECT_MESSAGE_ID,
		channel_id: MOCK_CHANNEL_ID,
		guild_id: MOCK_GUILD_ID,
		author: MOCK_BOT_USER,
		member: MOCK_BOT_MEMBER,
		content: "Choose a notification role:",
		timestamp: "2025-01-01T12:01:00.000Z",
		edited_timestamp: null,
		tts: false,
		mention_everyone: false,
		mentions: [],
		mention_roles: [],
		attachments: [],
		embeds: [],
		reactions: [],
		nonce: "e2e-nonce-2",
		pinned: false,
		type: 0,
		components: [MOCK_SELECT_ROW],
	},
	{
		id: MOCK_TEXT_MESSAGE_ID,
		channel_id: MOCK_CHANNEL_ID,
		guild_id: MOCK_GUILD_ID,
		author: MOCK_PUBLIC_USER,
		member: MOCK_MEMBER,
		content: "Welcome to the mock guild!",
		timestamp: "2025-01-01T12:00:00.000Z",
		edited_timestamp: null,
		tts: false,
		mention_everyone: false,
		mentions: [],
		mention_roles: [],
		attachments: [],
		embeds: [],
		reactions: [],
		nonce: "e2e-nonce-1",
		pinned: false,
		type: 0,
	},
	{
		id: MOCK_BUTTON_MESSAGE_ID,
		channel_id: MOCK_CHANNEL_ID,
		guild_id: MOCK_GUILD_ID,
		author: MOCK_BOT_USER,
		member: MOCK_BOT_MEMBER,
		content: "Need some details:",
		timestamp: "2025-01-01T11:59:00.000Z",
		edited_timestamp: null,
		tts: false,
		mention_everyone: false,
		mentions: [],
		mention_roles: [],
		attachments: [],
		embeds: [],
		reactions: [],
		nonce: "e2e-nonce-0",
		pinned: false,
		type: 0,
		components: [MOCK_BUTTON_ROW],
	},
	{
		// Sits between the button message and the blocked run below; the select stays
		// bottom-most, as T3 arranged, and the run above is the new bottom of the array.
		id: MOCK_EMBED_MESSAGE_ID,
		channel_id: MOCK_CHANNEL_ID,
		guild_id: MOCK_GUILD_ID,
		author: MOCK_BOT_USER,
		member: MOCK_BOT_MEMBER,
		content: "Bot cards look like this:",
		timestamp: "2025-01-01T11:58:00.000Z",
		edited_timestamp: null,
		tts: false,
		mention_everyone: false,
		mentions: [],
		mention_roles: [],
		attachments: [],
		embeds: [MOCK_RICH_EMBED, MOCK_VIDEO_EMBED],
		reactions: [],
		nonce: "e2e-nonce-3",
		pinned: false,
		type: 0,
	},
	...MOCK_BLOCKED_MESSAGES,
	// Last in this newest-first array, so it renders at the TOP of #general: the
	// forward card sits above the collapsed blocked run.
	MOCK_FORWARD_MESSAGE,
];

// src/webpage/localuser.ts (op 10 HELLO starts heartbeat interval and sends op 1)
export const MOCK_HELLO_FRAME = {
	op: 10,
	d: {
		heartbeat_interval: 41_250,
	},
};

// src/webpage/localuser.ts (gottenReady) & (initwebsocket resolves on READY)
// src/webpage/jsontypes.ts (readyjson)
export const MOCK_READY_FRAME: readyjson = {
	op: 0,
	t: "READY",
	s: 1,
	d: {
		v: 9,
		user: MOCK_USER,
		user_settings: MOCK_USER_SETTINGS,
		guilds: [],
		relationships: [
			{
				id: MOCK_BLOCKED_USER_ID,
				type: 2,
				nickname: null,
				// A relationship carries a partial user: no bio, pronouns, theme colours or badges.
				user: {
					id: MOCK_BLOCKED_USER_ID,
					username: MOCK_BLOCKED_USER.username,
					discriminator: MOCK_BLOCKED_USER.discriminator,
					avatar: null,
					bot: false,
					accent_color: 0,
					public_flags: 0,
				},
			},
		],
		private_channels: [],
		read_state: {entries: [], partial: false, version: 0},
		user_guild_settings: {entries: [], partial: false, version: 0},
		session_id: "e2e-mock-session",
		country_code: "US",
		users: [],
		merged_members: [],
		sessions: [],
		resume_gateway_url: MOCK_GATEWAY_ORIGIN,
		consents: {personalization: {consented: true}},
		experiments: [],
		guild_join_requests: [],
		connected_accounts: [],
		guild_experiments: [],
		geo_ordered_rtc_regions: [],
		api_code_version: 9,
		friend_suggestion_count: 0,
		analytics_token: "e2e-mock-analytics",
		tutorial: null,
		session_type: "normal",
		auth_session_id_hash: "e2e-mock-hash",
		notification_settings: {flags: 0},
	},
};

// src/webpage/localuser.ts (case "GUILD_CREATE" constructs Guild, mounts icon, calls showWelcome)
export const MOCK_GUILD_CREATE_FRAME = {
	op: 0,
	t: "GUILD_CREATE",
	s: 2,
	d: MOCK_GUILD,
};

export interface CapturedRequest {
	url: string;
	pathname: string;
	method: string;
	body: unknown;
	/** The request's Authorization header: which account's token the app sent. */
	authorization?: string;
	/** The request's X-Machloket-CSRF header: a cookie account's requests carry "1". */
	csrf?: string;
}

// Permission bit indices supported by `extraEveryonePermissions`. Kept local so the mock
// stays free of runtime imports from `src/webpage/` (`src/webpage/permissions.ts:1` imports
// `I18n`, which pulls the browser app graph).
const PERM_BITS: Record<string, bigint> = {
	// `src/webpage/permissions.ts` (`Permissions.permisions` index 49, line 90).
	// Same array: the channel-list drag gate reads it (`src/webpage/channel.ts`, canManageChannels).
	MANAGE_CHANNELS: 4n,
	MANAGE_GUILD: 5n,
	MANAGE_MESSAGES: 13n,
	SEND_POLLS: 49n,
	// The upload entry, pastes and drops (`src/webpage/channel.ts`, takesFiles).
	ATTACH_FILES: 15n,
	// The member menu's moderation rows (`src/webpage/user.ts` Kick / Ban / Timeout / roles).
	KICK_MEMBERS: 1n,
	BAN_MEMBERS: 2n,
	MANAGE_ROLES: 28n,
	SEND_MESSAGES_IN_THREADS: 38n,
	MODERATE_MEMBERS: 40n,
};

/** The `permissions` string of a role holding exactly the named permissions (names as in
 * `extraEveryonePermissions`), for the `extraRoles` option. */
export function permissionBits(names: string[]): string {
	let bits = 0n;
	for (const name of names) {
		if (!Object.hasOwn(PERM_BITS, name)) {
			throw new Error(
				`Unsupported permission "${name}" (supported: ${Object.keys(PERM_BITS).join(", ")})`,
			);
		}
		bits |= 1n << PERM_BITS[name];
	}
	return bits.toString();
}

export interface MockInstanceOptions {
	/** Override initial channel messages returned by GET /api/v9/channels/:id/messages. */
	messages?: messagejson[];
	/** The channels READY says the viewer has read, and up to which message. Defaults to none. */
	readState?: readStateEntry[];
	/** Suppress the first-run "What's new" changelog modal (src/webpage/changelog.ts). Defaults to true. */
	suppressChangelog?: boolean;
	/** Override fields returned by GET /api/v9/policies/instance/config. */
	policiesConfig?: Partial<typeof MOCK_POLICIES_CONFIG> & {
		limits_message_maxCharacters?: number;
		limits_message_maxAttachmentSize?: number;
		register_allowNewRegistration?: boolean;
		register_disabled?: boolean;
		register_requireInvite?: boolean;
		voice_enabled?: boolean;
		voice_screenShare_enabled?: boolean;
		guild_widget_enabled?: boolean;
		guild_discovery_enabled?: boolean;
		templates_enabled?: boolean;
		oauth2_enabled?: boolean;
		guild_vanityUrl_enabled?: boolean;
		user_avatarDecorations_enabled?: boolean;
		security_statsWorldReadable?: boolean;
	};
	/** Whether GET /api/v9/policies/instance/domains offers cookie sessions (`authCookie: true`).
	 * Defaults to false: the stock answer, a header-token instance. */
	authCookie?: boolean;
	/** Permission names (entries of `Permissions.permisions` in `src/webpage/permissions.ts`,
	 * where the array's index is the bit) merged via bitwise OR into the `@everyone` role's
	 * `permissions` string served to the app. */
	extraEveryonePermissions?: string[];
	/** The `@everyone` role's own `permissions` string in place of the fixture's, for a spec
	 * about a member who lacks a bit the fixture grants. */
	everyonePermissions?: string;
	/** Override guild stickers served in GUILD_CREATE (defaults to MOCK_GUILD.stickers = []). */
	stickers?: stickerJson[];
	/** Guild roles served in GUILD_CREATE beside @everyone (a spec's viewer-only "Moderator"
	 * role, a role a bio mentions). Build a moderator's `permissions` with `permissionBits`. */
	extraRoles?: rolesjson[];
	/** Members served in place of the fixture's own, matched by id: the gateway chunk, the
	 * REST member lookup and the `member` of every message by that user all answer with
	 * them. An id the fixture doesn't know is served too (a third person for the member list). */
	members?: memberjson[];
	/** Presences served on GUILD_CREATE, GUILD_MEMBERS_CHUNK, and as PRESENCE_UPDATE after GUILD_CREATE. */
	presences?: presencejson[];
	/** Channels served in GUILD_CREATE in place of `MOCK_GUILD.channels` when provided. */
	channels?: channeljson[];
	/** Channels served in GUILD_CREATE after the fixture's own (MOCK_VOICE_CHANNEL, MOCK_FORUM_CHANNEL). */
	extraChannels?: channeljson[];
	/** Serve `MOCK_ARCHIVED_THREAD` under `#general` the way the server does: never in GUILD_CREATE
	 * (READY lists only active threads), but at `GET /api/v9/channels/:id` (the client's
	 * goToThread on a URL entry) and in `#general`'s `/threads/search`. The search arm is server
	 * parity only: the client asks `/threads/search` from the forum view alone (channel.ts
	 * forumSearch -> fetchThreads), never for a text channel like `#general`, so no spec reads it.
	 * Adds `SEND_MESSAGES_IN_THREADS` on `@everyone` so the thread's composer is editable. */
	archivedThread?: boolean;
	/** Authorized OAuth2 applications served by GET /api/v9/oauth2/tokens (defaults to []). */
	authorizedApps?: MockAuthorizedAppEntry[];
	/** The direct messages the viewer has closed, newest first: GET /api/v9/users/@me/channels/closed
	 * lists them, and POST /api/v9/users/@me/channels reopens one. Defaults to []; "unsupported"
	 * is a server without the list (404). */
	closedChats?: MockClosedChat[] | "unsupported";
	/** Override the fixture guild's display name (`properties.name`) when provided. */
	guildName?: string;
	/** Override fields on the signed-in user in READY and `/users/:id/profile` (public fields only) when provided. */
	userOverrides?: Partial<Omit<mainuserjson, "id">>;
	/** When set, included as `required_action` on READY (e.g. `"REQUIRE_VERIFIED_EMAIL"`). */
	readyRequiredAction?: string;
}

/** As the server's DmChannelDTO, with the viewer left out of `recipients`. */
export interface MockClosedChat {
	id: string;
	type: 1;
	icon: null;
	name: null;
	origin_channel_id: null;
	last_message_id: string;
	recipients: Pick<userjson, "id" | "username" | "discriminator" | "avatar" | "public_flags">[];
}

export interface MockInstanceHandle {
	origin: string;
	api: string;
	gateway: string;
	token: string;
	/** The page the instance is mounted on, for the shared fixture helpers (drain). */
	page: Page;
	capturedRequests: CapturedRequest[];
	/** "METHOD /path" of each same-origin API request no route answered; the shared
	 * fixture fails the test at teardown unless this is empty. */
	unmocked: string[];
	/** How the mock's own answers and gateway events compare with the server's schemas. Stays
	 * empty unless MACHLOKET_SERVER_CONTRACT is set (e2e/contract.ts); the shared fixture fails
	 * the test at teardown over `wrong`. A spec that sends the app something no server
	 * would, on purpose, empties that list. */
	contract: ContractLog;
	gatewayFrames: {
		toApp: unknown[];
		fromApp: unknown[];
	};
	sendGatewayEvent: (frame: {op: number; t?: string; s?: number; d: unknown}) => void;
	/** Closes every live mock gateway socket from the server side with `code`. */
	closeGateway: (code: number, reason?: string) => void;
	/** Set per test: the code the app's own ws.close() completes with, in place of the one it
	 * asked for - a connection that drops mid-close never reports the app's code back. It stays
	 * set until the test ends, so every later close the app makes completes with it too. */
	closeCompletesWith?: number;
	/** Set per test: the server answers IDENTIFY by closing the socket with this code (4004:
	 * the token it carried is dead) in place of READY. Stays set until the test ends. */
	identifyCloses?: number;
	/** Set per test: the server answers IDENTIFY with READY and GUILD_CREATE as usual, then
	 * closes the socket with this code (a server that accepts the session, then refuses it).
	 * The close waits for the app's GIF-provider lookup, which READY's handling sends, so the
	 * app has handled READY before the socket closes. That lookup is also how the close is
	 * detected: READY handling that sent no fresh GIF-provider request would leave the socket
	 * open, and the spec would time out waiting for #gatewayRetry. Stays set until the test
	 * ends. */
	readyThenCloses?: number;
	/** Set per test: REST member lookups (GET /guilds/:id/members/:id, how a guild created
	 * mid-session resolves the viewer's member) get no answer until releaseMembers(), so the
	 * member is still on its way (a slow server). op 8 chunks are not held. */
	holdMembers?: boolean;
	/** Stops holding and sends every held member answer, in request order. */
	releaseMembers: () => void;
	/** Reassignable per test: a custom handler for POST /api/v9/auth/login (refusal tests
	 * fulfill a 401 here). Runs INSTEAD of the default fulfill when set. */
	onLogin?: (route: Route, body: unknown) => Promise<void> | void;
	/** Reassignable per test: a custom handler for POST /api/v9/interactions (modal refusal
	 * tests fulfill a 400 here). Runs INSTEAD of the default 204 fulfill when set. */
	onInteractions?: (route: Route, body: unknown) => Promise<void> | void;
}

/**
 * Mounts the route-mocked Spacebar instance on `page` (REST via `page.route` and
 * gateway WebSocket via `page.routeWebSocket`), modelled on `src/webpage/test/setup.ts`.
 */
export async function mountMockInstance(
	page: Page,
	options: MockInstanceOptions = {},
): Promise<MockInstanceHandle> {
	const {
		messages: baseMessages = MOCK_MESSAGES,
		readState = [],
		suppressChangelog = true,
		policiesConfig,
		extraEveryonePermissions,
		everyonePermissions,
		stickers,
		extraRoles,
		members: memberOverrides,
		presences,
		channels: channelOverrides,
		extraChannels,
		archivedThread = false,
		authCookie = false,
		authorizedApps: initialAuthorizedApps = [],
		closedChats: initialClosedChats = [],
		guildName,
		userOverrides,
		readyRequiredAction,
	} = options;
	const closedChats = initialClosedChats === "unsupported" ? undefined : [...initialClosedChats];
	const authorizedApps = initialAuthorizedApps.map((entry) => ({
		...entry,
		application: {...entry.application},
		scopes: [...entry.scopes],
	}));

	const memberById = new Map<string, memberjson>([
		[MOCK_USER_ID, MOCK_MEMBER],
		[MOCK_BOT_USER_ID, MOCK_BOT_MEMBER],
	]);
	for (const memb of memberOverrides ?? []) memberById.set(memb.id, memb);
	const normalizedPresences = presences?.map((p) =>
		p.user ? {...p, user: partialUser(p.user)} : p,
	);
	const presenceById = new Map<string, presencejson>();
	for (const p of normalizedPresences ?? []) {
		if (p.user?.id) presenceById.set(p.user.id, p);
	}
	// A message carries its author's member (PublicMessageMember, no nested user) and a
	// PartialUser author: keep it aligned with any memberOverrides and the server contract.
	const messages = baseMessages.map((m) => {
		const rawMember =
			m.member && memberById.has(m.member.id) ? memberById.get(m.member.id) : m.member;
		return {
			...m,
			author: partialUser(m.author),
			...(rawMember ? {member: messageMember(rawMember)} : {}),
		};
	});
	// History is per channel: the app's id maps span the whole account, so two channels
	// serving the same message ids read as one chain (cost 11-02: a false data-loss bug,
	// ~an hour of probing). A spec's `messages` override lands on whatever channel its
	// entries name — default fixtures all live in the fixture channel.
	const messagesByChannel = new Map<string, messagejson[]>();
	for (const m of messages) {
		const list = messagesByChannel.get(m.channel_id);
		if (list) list.push(m);
		else messagesByChannel.set(m.channel_id, [m]);
	}

	let guildCreateFrame = MOCK_GUILD_CREATE_FRAME;
	if (
		(extraEveryonePermissions && extraEveryonePermissions.length > 0) ||
		everyonePermissions !== undefined ||
		stickers !== undefined ||
		(extraRoles && extraRoles.length > 0) ||
		channelOverrides !== undefined ||
		(extraChannels && extraChannels.length > 0) ||
		archivedThread ||
		guildName !== undefined ||
		presences !== undefined
	) {
		let roles = MOCK_GUILD.roles;
		const extraPerms = [
			...(extraEveryonePermissions ?? []),
			...(archivedThread ? ["SEND_MESSAGES_IN_THREADS"] : []),
		];
		if (everyonePermissions !== undefined || extraPerms.length > 0) {
			let merged = BigInt(everyonePermissions ?? MOCK_EVERYONE_ROLE.permissions);
			for (const name of extraPerms) {
				if (!Object.hasOwn(PERM_BITS, name)) {
					throw new Error(
						`Unsupported permission "${name}" in extraEveryonePermissions (supported: ${Object.keys(PERM_BITS).join(", ")})`,
					);
				}
				merged |= 1n << PERM_BITS[name];
			}
			roles = [{...MOCK_EVERYONE_ROLE, permissions: merged.toString()}];
		}
		if (extraRoles && extraRoles.length > 0) roles = [...roles, ...extraRoles];
		guildCreateFrame = {
			...MOCK_GUILD_CREATE_FRAME,
			d: {
				...MOCK_GUILD,
				properties:
					guildName !== undefined
						? {...MOCK_GUILD.properties, name: guildName}
						: MOCK_GUILD.properties,
				roles,
				channels: [...(channelOverrides ?? MOCK_GUILD.channels), ...(extraChannels ?? [])],
				...(stickers !== undefined ? {stickers} : {}),
				...(normalizedPresences !== undefined ? {presences: normalizedPresences} : {}),
			},
		};
	}

	if (suppressChangelog) {
		// src/webpage/changelog.ts: "0" is the built-in sentinel that suppresses the
		// first-boot changelog Dialog so its backdrop does not intercept clicks on #servers.
		await page.addInitScript(() => {
			localStorage.setItem("fermoChangelogVersion", "0");
		});
	}

	const capturedRequests: CapturedRequest[] = [];
	// Mock-perspective names: toApp = mock -> app, fromApp = app -> mock.
	const gatewayFrames: {toApp: unknown[]; fromApp: unknown[]} = {
		toApp: [],
		fromApp: [],
	};
	const activeSockets = new Set<(payload: string) => void>();
	const activeClosers = new Set<(code: number, reason?: string) => void>();
	// REST member lookups waiting while a test holds them (holdMembers).
	const heldMemberAnswers: (() => void)[] = [];
	// The readyThenCloses close, waiting for the app to handle READY (the GIF route runs it).
	let closeAfterReady: (() => void) | undefined;
	let seq = 2;
	const contractCheck = await serverContract();

	const sendFrame = (
		send: (payload: string) => void,
		frame: {op: number; t?: string; s?: number; d: unknown},
	) => {
		gatewayFrames.toApp.push(frame);
		if (frame.op === 0 && frame.t) contractCheck?.event(handle.contract, frame.t, frame.d);
		send(JSON.stringify(frame));
	};

	// Built before the routes so the handlers can read the live handle (per-test onLogin).
	const handle: MockInstanceHandle = {
		origin: MOCK_INSTANCE_ORIGIN,
		api: `${MOCK_INSTANCE_ORIGIN}/api/v9`,
		gateway: MOCK_GATEWAY_ORIGIN,
		token: MOCK_TOKEN,
		page,
		capturedRequests,
		unmocked: [],
		contract: emptyLog(),
		gatewayFrames,
		sendGatewayEvent(frame) {
			if (frame.op === 0 && frame.s === undefined) {
				frame = {...frame, s: ++seq};
			}
			for (const send of activeSockets) {
				sendFrame(send, frame);
			}
		},
		closeGateway(code, reason = "") {
			for (const close of [...activeClosers]) {
				close(code, reason);
			}
		},
		releaseMembers() {
			handle.holdMembers = false;
			for (const answer of heldMemberAnswers.splice(0)) answer();
		},
	};

	// Gateway WebSocket script (the gateway message loop)
	const gatewayUrlPattern = new RegExp(`^ws://${PREVIEW_HOST.replaceAll(".", "\\.")}(/|\\?|$)`);
	await page.routeWebSocket(gatewayUrlPattern, (ws) => {
		const send = (payload: string) => ws.send(payload);
		const close = (code: number, reason = "") => {
			activeSockets.delete(send);
			activeClosers.delete(close);
			ws.close({code, reason}).catch(() => {});
		};
		activeSockets.add(send);
		activeClosers.add(close);

		// 1. Server greets immediately with op 10 HELLO (src/webpage/localuser.ts)
		sendFrame(send, MOCK_HELLO_FRAME);

		ws.onMessage((raw) => {
			const text = typeof raw === "string" ? raw : Buffer.from(raw).toString("utf8");
			let parsed: {op?: number; d?: Record<string, unknown>} | undefined;
			try {
				parsed = JSON.parse(text) as {op?: number; d?: Record<string, unknown>};
			} catch {
				return;
			}
			gatewayFrames.fromApp.push(parsed);

			// Heartbeat (op 1 first beat, op 40 QoS beats)
			if (parsed.op === 1 || parsed.op === 40) {
				sendFrame(send, {op: 11, d: {}});
				return;
			}

			// RESUME (op 6): no gateway state is kept across connections, so answer invalid
			// session; the app clears session_id, closes 4041, reconnects and identifies
			// afresh, and the op 2 branch below replays READY + GUILD_CREATE.
			if (parsed.op === 6) {
				sendFrame(send, {op: 9, d: false});
				return;
			}

			// IDENTIFY (op 2) -> READY, then GUILD_CREATE
			if (parsed.op === 2) {
				if (handle.identifyCloses !== undefined) {
					ws.close({code: handle.identifyCloses, reason: "Authentication failed"}).catch(() => {});
					return;
				}
				const {d} = MOCK_READY_FRAME;
				const readyUser: mainuserjson = {
					...d.user,
					...userOverrides,
					...(readyRequiredAction === "REQUIRE_VERIFIED_EMAIL" ? {verified: false} : {}),
				};
				sendFrame(send, {
					...MOCK_READY_FRAME,
					d: {
						...d,
						user: readyUser,
						...(readyRequiredAction !== undefined ? {required_action: readyRequiredAction} : {}),
						read_state: {...d.read_state, entries: readState},
					},
				});
				sendFrame(send, guildCreateFrame);
				for (const presence of normalizedPresences ?? []) {
					sendFrame(send, {
						op: 0,
						t: "PRESENCE_UPDATE",
						s: ++seq,
						d: presence,
					});
				}
				const readyCloseCode = handle.readyThenCloses;
				if (readyCloseCode !== undefined) {
					closeAfterReady = () => {
						ws.close({code: readyCloseCode, reason: "Authentication failed"}).catch(() => {});
					};
				}
				return;
			}

			// REQUEST_GUILD_MEMBERS (op 8, triggered by GUILD_CREATE's
			// Member.resolveMember at guild.ts) -> GUILD_MEMBERS_CHUNK (localuser.ts gotChunk)
			if (parsed.op === 8 && parsed.d) {
				const guildId = typeof parsed.d.guild_id === "string" ? parsed.d.guild_id : MOCK_GUILD_ID;
				const nonce = typeof parsed.d.nonce === "string" ? parsed.d.nonce : "";
				const requestedIds = Array.isArray(parsed.d.user_ids)
					? (parsed.d.user_ids as string[])
					: [MOCK_USER_ID];
				const knownMembers = memberById;
				const found: memberjson[] = [];
				const notFound: string[] = [];
				for (const id of requestedIds) {
					const memb = knownMembers.get(id);
					if (memb) found.push(memb);
					else notFound.push(id);
				}
				sendFrame(send, {
					op: 0,
					t: "GUILD_MEMBERS_CHUNK",
					s: ++seq,
					d: {
						guild_id: guildId,
						chunk_index: 0,
						chunk_count: 1,
						nonce,
						members: found,
						not_found: notFound,
						presences: found
							.map((m) => presenceById.get(m.id))
							.filter((p): p is presencejson => p !== undefined),
					},
				});
			}
		});

		// Setting onClose disables Playwright's default close forwarding, so the mock must
		// complete the app's close itself - without it the app's ws.close(4041) never fires
		// its close event and no reconnect path can run. closeCompletesWith swaps the code it reports.
		ws.onClose((code, reason) => {
			activeSockets.delete(send);
			activeClosers.delete(close);
			// A page or context already closing rejects this; nothing is left to complete.
			ws.close({code: handle.closeCompletesWith ?? code, reason}).catch(() => {});
		});
	});

	// Same-origin catch-all, registered FIRST so every specific route below wins its own
	// matches: document navigations continue (any client-side route is what the SPA fallback
	// is for) and paths that exist in the just-built dist continue; everything else is
	// recorded as unmocked so the teardown fails the spec instead of vite preview answering
	// 200 with index.html for a path no build ever produced.
	await page.route(`${MOCK_INSTANCE_ORIGIN}/**`, (route) => {
		const request = route.request();
		if (request.resourceType() === "document") return route.continue();
		const p = decodeURIComponent(new URL(request.url()).pathname);
		if (!p.startsWith("/") || p.includes("..")) {
			handle.unmocked.push(`${request.method()} ${p}`);
			return route.fulfill({status: 404, body: "no mock route and not a built-app surface"});
		}
		if (existsSync(join(process.cwd(), "dist", "webpage", p))) return route.continue();
		handle.unmocked.push(`${request.method()} ${p}`);
		return route.fulfill({status: 404, body: "no mock route and not a built-app surface"});
	});

	// The embed fixture's images, on their deliberately foreign host (see EMBED_ASSETS).
	await page.route("http://127.0.0.1:4173/e2e-assets/*", (route) => {
		const body = EMBED_ASSETS.get(new URL(route.request().url()).pathname);
		if (body) return route.fulfill({contentType: "image/svg+xml", body});
		handle.unmocked.push(`GET ${route.request().url()}`);
		return route.fulfill({status: 404, body: "unmocked e2e asset"});
	});

	// REST + static discovery routes on http://localhost:4173
	await page.route(
		(url) => {
			if (url.origin !== MOCK_INSTANCE_ORIGIN) return false;
			const p = url.pathname;
			return (
				p === "/instances.json" ||
				p.startsWith("/.well-known/") ||
				p.startsWith("/api/") ||
				p.startsWith("/_spacebar/") ||
				p.startsWith("/embed/avatars/") ||
				(p.startsWith("/icons/") && p.endsWith(".png")) ||
				(p.startsWith("/attachments/") && p.endsWith(".png")) ||
				(p.startsWith("/stickers/") && p.endsWith(".webp")) ||
				(p.startsWith("/emojis/") && p.endsWith(".png")) ||
				(p.startsWith("/badge-icons/") && p.endsWith(".png")) ||
				p === "/getupdates"
			);
		},
		async (route) => {
			const request = route.request();
			const url = new URL(request.url());
			const {pathname, searchParams} = url;
			const method = request.method().toUpperCase();

			let parsedBody: unknown = undefined;
			const rawBody = request.postData();
			if (rawBody) {
				try {
					parsedBody = JSON.parse(rawBody);
				} catch {
					parsedBody = rawBody;
				}
			}
			capturedRequests.push({
				url: request.url(),
				pathname,
				method,
				body: parsedBody,
				authorization: request.headers()["authorization"],
				csrf: request.headers()["x-machloket-csrf"],
			});

			const fulfillJson = (body: unknown, status = 200, headers?: Record<string, string>) => {
				if (pathname.startsWith("/api/")) {
					contractCheck?.rest(handle.contract, method, pathname, status, body);
				}
				return route.fulfill({
					status,
					contentType: "application/json",
					headers,
					body: JSON.stringify(body),
				});
			};

			// 1. Instance picker discovery (src/webpage/utils/utils.ts)
			if (method === "GET" && pathname === "/instances.json") {
				return fulfillJson(MOCK_INSTANCES);
			}

			// 2. Well-known Spacebar discovery (src/webpage/utils/utils.ts)
			if (method === "GET" && pathname === "/.well-known/spacebar/client") {
				return fulfillJson(MOCK_WELL_KNOWN);
			}

			// 3. Instance ping (register.ts tosLogic / localuser.ts isPing)
			if (method === "GET" && pathname === "/api/v9/ping") {
				return fulfillJson(MOCK_PING);
			}

			// 4. Instance policies config (src/webpage/login.ts, src/webpage/register.ts)
			if (method === "GET" && pathname === "/api/v9/policies/instance/config") {
				return fulfillJson({...MOCK_POLICIES_CONFIG, ...policiesConfig});
			}

			// 4b. Discovery (utils.ts getapiurls: the instance's cookie-session offer)
			if (method === "GET" && pathname === "/api/v9/policies/instance/domains") {
				return fulfillJson({
					cdn: handle.origin,
					gateway: handle.gateway,
					defaultApiVersion: "9",
					apiEndpoint: handle.api,
					...(authCookie && {authCookie: true}),
				});
			}

			// 5. Login (src/webpage/login.ts makeLogin)
			if (method === "POST" && pathname === "/api/v9/auth/login") {
				if (handle.onLogin) {
					await handle.onLogin(route, parsedBody);
					return;
				}
				return fulfillJson(MOCK_LOGIN_RESPONSE);
			}

			// 6. Favorites settings proto sync (src/webpage/favorites.ts settings-proto sync)
			if (
				(method === "GET" || method === "PATCH") &&
				pathname === "/api/v9/users/@me/settings-proto/2/json"
			) {
				return fulfillJson(MOCK_SETTINGS_PROTO);
			}

			// Channel reorders (Guild.calculateReorder); specs read them from capturedRequests.
			if (method === "PATCH" && pathname === `/api/v9/guilds/${MOCK_GUILD_ID}/channels`) {
				return fulfillJson([]);
			}

			// 7. GIF provider discovery + KLIPY key route (src/webpage/localuser.ts)
			if (method === "GET" && pathname === "/_spacebar/api/v1/integrations/gif") {
				const close = closeAfterReady;
				closeAfterReady = undefined;
				close?.();
				return fulfillJson(MOCK_GIF_INTEGRATIONS);
			}
			if (method === "GET" && pathname === "/_spacebar/api/v1/integrations/gif/klipy") {
				return fulfillJson({message: "KLIPY not configured"}, 404);
			}

			// 9. Default user/member avatars (src/webpage/user.ts)
			if (method === "GET" && pathname.startsWith("/embed/avatars/")) {
				return route.fulfill({
					status: 200,
					contentType: "image/png",
					body: TRANSPARENT_PNG,
				});
			}

			// 9b. Guild icon (Guild.generateGuildIcon builds cdn + /icons/:id/:icon.png)
			if (method === "GET" && pathname.startsWith("/icons/")) {
				return route.fulfill({
					status: 200,
					contentType: "image/png",
					body: TRANSPARENT_PNG,
				});
			}

			// 9c. Message attachments (File renders cdn + /attachments/... img srcs;
			// the S4 spoiler fixture's SPOILER_kekw.png is one)
			if (method === "GET" && pathname.startsWith("/attachments/")) {
				return route.fulfill({
					status: 200,
					contentType: "image/png",
					body: TRANSPARENT_PNG,
				});
			}

			// 9d. Guild stickers (Sticker.getHTML builds cdn + /stickers/:id.webp)
			if (method === "GET" && pathname.startsWith("/stickers/")) {
				return route.fulfill({
					status: 200,
					contentType: "image/png",
					body: TRANSPARENT_PNG,
				});
			}

			// 9e. Custom emoji images (Emoji.getHTML builds cdn + /emojis/:id.png)
			if (method === "GET" && pathname.startsWith("/emojis/")) {
				return route.fulfill({
					status: 200,
					contentType: "image/png",
					body: TRANSPARENT_PNG,
				});
			}

			// 9f. Profile badge icons (User.buildprofile builds cdn + /badge-icons/:icon.png)
			if (method === "GET" && pathname.startsWith("/badge-icons/")) {
				return route.fulfill({
					status: 200,
					contentType: "image/png",
					body: TRANSPARENT_PNG,
				});
			}

			// 10. Guild welcome screen (src/webpage/guild.ts)
			if (method === "GET" && /^\/api\/v9\/guilds\/[^/]+\/welcome-screen$/.test(pathname)) {
				return fulfillJson(MOCK_WELCOME_SCREEN);
			}

			// 10a. Guild AutoMod rules (src/webpage/automod.ts; empty by default so Moderation
			// settings specs that don't configure rules never hit an unmocked route).
			if (method === "GET" && /^\/api\/v9\/guilds\/[^/]+\/auto-moderation\/rules$/.test(pathname)) {
				return fulfillJson([]);
			}

			// 10b. Single member lookup (Member.resolveMember -> localuser.resolvemember)
			const memberMatch = pathname.match(/^\/api\/v9\/guilds\/[^/]+\/members\/([^/]+)$/);
			if (method === "GET" && memberMatch) {
				const answer = () =>
					fulfillJson(memberById.get(memberMatch[1]) ?? memberById.get(MOCK_USER_ID)!);
				if (!handle.holdMembers) return answer();
				return new Promise<void>((settled) =>
					heldMemberAnswers.push(() => void answer().then(settled, settled)),
				);
			}

			// 10c. A guild mute / unmute (Guild.sendMuteConfig); a spec pins the body from
			// capturedRequests, the app reads nothing off the answer.
			if (method === "PATCH" && pathname === `/api/v9/users/@me/guilds/${MOCK_GUILD_ID}/settings`) {
				return fulfillJson({});
			}

			// 10d. The viewer's closed direct messages, and opening one again (src/webpage/closedChats.ts,
			// User.opendm). The server sends CHANNEL_CREATE before it answers.
			if (method === "GET" && pathname === "/api/v9/users/@me/channels/closed") {
				if (!closedChats) return fulfillJson({message: "404 endpoint not found", code: 404}, 404);
				const limit = Number(searchParams.get("limit") ?? 50);
				const before = searchParams.get("before") ?? undefined;
				if (
					!Number.isInteger(limit) ||
					limit < 1 ||
					limit > 100 ||
					(before !== undefined && !/^\d+$/.test(before))
				) {
					return fulfillJson({code: 50035, message: "Invalid Form Body"}, 400);
				}
				const older = closedChats.filter(
					(chat) => before === undefined || BigInt(chat.last_message_id) < BigInt(before),
				);
				return fulfillJson(older.slice(0, limit));
			}
			if (method === "POST" && pathname === "/api/v9/users/@me/channels") {
				const wanted = (parsedBody as {recipients?: string[]} | undefined)?.recipients?.[0];
				const at = (closedChats ?? []).findIndex(
					(chat) => (chat.recipients[0]?.id ?? MOCK_USER.id) === wanted,
				);
				if (at === -1) return fulfillJson({code: 10013, message: "Unknown User"}, 404);
				const [chat] = closedChats!.splice(at, 1);
				handle.sendGatewayEvent({op: 0, t: "CHANNEL_CREATE", d: chat});
				return fulfillJson(chat);
			}

			// 11. Channel messages history (src/webpage/channel.ts putmessages)
			if (method === "GET" && /^\/api\/v9\/channels\/[^/]+\/messages$/.test(pathname)) {
				// Per channel (see messagesByChannel): a channel with no fixtures answers empty.
				const history = messagesByChannel.get(pathname.split("/").at(-2) ?? "") ?? [];
				const before = searchParams.get("before");
				const around = searchParams.get("around");
				const after = searchParams.get("after");
				if (before) {
					const beforeId = BigInt(before);
					return fulfillJson(history.filter((m) => BigInt(m.id) < beforeId));
				}
				if (around) {
					// getmessage matches the answer by id: a deleted target reads as gone.
					return fulfillJson(history.filter((m) => m.id === around));
				}
				if (after) {
					const afterId = BigInt(after);
					// grabAfter links each response element forward from the anchor, so an
					// after page must be ASCENDING (Discord ?after= semantics); the stored
					// fixture is newest-first.
					return fulfillJson(history.filter((m) => BigInt(m.id) > afterId).reverse());
				}
				return fulfillJson(history);
			}

			// 11b. Single-message lookup (src/webpage/channel.ts getmessage)
			const singleMessageMatch = pathname.match(
				/^\/api\/v9\/channels\/([^/]+)\/messages\/([^/]+)$/,
			);
			if (method === "GET" && singleMessageMatch) {
				const [, channelId, messageId] = singleMessageMatch;
				const history = messagesByChannel.get(channelId) ?? [];
				const found = history.find((m) => m.id === messageId);
				if (!found) {
					return fulfillJson({code: 10008, message: "Unknown Message"}, 404);
				}
				return fulfillJson(found);
			}

			// 12. Message read-state acks (src/webpage/channel.ts & src/webpage/guild.ts)
			if (
				method === "POST" &&
				(/^\/api\/v9\/channels\/[^/]+\/messages\/[^/]+\/ack$/.test(pathname) ||
					pathname === "/api/v9/read-states/ack-bulk")
			) {
				return fulfillJson({token: null});
			}

			// 13. User profile lookup (src/webpage/user.ts profile lookup)
			const profileMatch = pathname.match(/^\/api\/v9\/users\/([^/]+)\/profile$/);
			if (method === "GET" && profileMatch) {
				const userId = profileMatch[1];
				const user =
					userId === MOCK_BOT_USER_ID
						? MOCK_BOT_USER
						: userOverrides && userId === MOCK_USER_ID
							? publicUser({...MOCK_USER, ...userOverrides})
							: MOCK_PUBLIC_USER;
				return fulfillJson({
					user,
					connected_accounts: [],
					premium_guild_since: null,
					premium_since: null,
					mutual_guilds: [],
					mutual_friends: [],
					application: null,
					badges: [],
				});
			}

			// 14. Component / command interactions (src/webpage/interactions/compontents.ts)
			if (method === "POST" && pathname === "/api/v9/interactions") {
				if (handle.onInteractions) {
					await handle.onInteractions(route, parsedBody);
					return;
				}
				return route.fulfill({status: 204, body: ""});
			}

			// 14b. A sent message (the forward flow's send): accepted, no echo. A spec pins
			// the send from capturedRequests; nothing downstream reads the response body.
			if (method === "POST" && /^\/api\/v9\/channels\/[^/]+\/messages$/.test(pathname)) {
				return fulfillJson({});
			}

			// 14b'. A message edit (Message.edit), mirroring the real server's edit route
			// (src/api/routes/channels/#channel_id/messages/#message_id/index.ts): a poll message
			// can't be edited at all (520003, before anything else); otherwise the route loads the
			// stored message with MESSAGE_PUBLIC_RELATIONS (attachments, not stickers) and spreads
			// it under the body, and handleMessage (src/api/util/handlers/Message.ts) refuses with
			// 400 50006 only when nothing else carries the message: no attachments, embeds or
			// components, and not a forward. An accepted edit replaces the stored entry with a
			// spread copy (never mutating the shared fixture object), echoes MESSAGE_UPDATE on
			// purpose so the mock exercises Message.edit's seq/echo handling as the real server
			// does, and answers the updated message JSON (or `{}` for an unknown id).
			const editMatch =
				method === "PATCH" && pathname.match(/^\/api\/v9\/channels\/([^/]+)\/messages\/([^/]+)$/);
			if (editMatch) {
				const [, channelId, messageId] = editMatch;
				const history = messagesByChannel.get(channelId);
				const index = history?.findIndex((m) => m.id === messageId) ?? -1;
				const stored = (index >= 0 ? history?.[index] : undefined) as
					(messagejson & {message_reference?: {type?: number}}) | undefined;
				if (stored?.poll) {
					return fulfillJson({code: 520003, message: "Cannot edit a poll message"}, 400);
				}
				const sent = parsedBody as {content?: unknown} | undefined;
				if (typeof sent?.content === "string" && sent.content.trim() === "") {
					const hasOtherContent =
						(stored?.attachments?.length ?? 0) > 0 ||
						(stored?.embeds?.length ?? 0) > 0 ||
						(stored?.components?.length ?? 0) > 0 ||
						stored?.message_reference?.type === 1;
					if (!hasOtherContent) {
						return fulfillJson({code: 50006, message: "Cannot send an empty message"}, 400);
					}
				}
				if (history && index >= 0 && stored) {
					const updated: messagejson = {
						...stored,
						...(typeof sent?.content === "string" ? {content: sent.content} : {}),
						edited_timestamp: new Date().toISOString(),
					};
					history[index] = updated;
					handle.sendGatewayEvent({op: 0, t: "MESSAGE_UPDATE", d: updated});
					return fulfillJson(updated);
				}
				return fulfillJson({});
			}

			// 14b''. A message delete (Message.delete): the stored fixture is dropped and
			// MESSAGE_DELETE echoes what the real server broadcasts, so the client's
			// deleteEvent removes the bubble. An unknown id is the server's 404.
			const deleteMatch =
				method === "DELETE" && pathname.match(/^\/api\/v9\/channels\/([^/]+)\/messages\/([^/]+)$/);
			if (deleteMatch) {
				const [, channelId, messageId] = deleteMatch;
				const history = messagesByChannel.get(channelId);
				const index = history?.findIndex((m) => m.id === messageId) ?? -1;
				if (index < 0) return fulfillJson({code: 10008, message: "Unknown Message"}, 404);
				history?.splice(index, 1);
				handle.sendGatewayEvent({
					op: 0,
					t: "MESSAGE_DELETE",
					d: {id: messageId, channel_id: channelId},
				});
				return route.fulfill({status: 204, body: ""});
			}

			// 14c. The composer's typing indicator (the slash popup's typing fires it; the
			// app ignores the answer).
			if (method === "POST" && /^\/api\/v9\/channels\/[^/]+\/typing$/.test(pathname)) {
				return route.fulfill({status: 204, body: ""});
			}

			// 16. Invite preview + accept (src/webpage/invite.ts page, embed.ts
			// generateInvite, utils/acceptInvite.ts) and guild invites list (Guild Settings).
			if (method === "GET" && /^\/api\/v9\/guilds\/[^/]+\/invites$/.test(pathname)) {
				return fulfillJson([]);
			}
			if (method === "GET" && /^\/api\/v9\/invites\/[^/]+$/.test(pathname)) {
				return fulfillJson(MOCK_INVITE);
			}
			// The join-landing spec's code: the answer names the OTHER guild, so the
			// in-app join arms (openJoinedGuild / guildArrived) get a guild to open.
			if (method === "POST" && pathname === "/api/v9/invites/join-other") {
				return fulfillJson({guild: {id: OTHER_GUILD_ID}});
			}
			if (method === "POST" && /^\/api\/v9\/invites\/[^/]+$/.test(pathname)) {
				return fulfillJson({guild: {id: MOCK_GUILD_ID}});
			}

			// 16b. OAuth2 authorization code consent prompt + decision (src/webpage/oauth2/auth.ts).
			if ((method === "GET" || method === "POST") && pathname === "/api/v9/oauth2/authorize") {
				if (searchParams.get("response_type") !== "code") {
					return fulfillJson(
						{
							code: 50035,
							message: "Invalid Form Body",
							errors: {
								response_type: {
									_errors: [
										{
											code: "UNSUPPORTED_RESPONSE_TYPE",
											message: "Only response_type=code is supported",
										},
									],
								},
							},
						},
						400,
					);
				}
				if (searchParams.get("client_id") !== MOCK_OAUTH2_CLIENT_ID) {
					return fulfillJson(
						{
							code: 50035,
							message: "Invalid Form Body",
							errors: {
								client_id: {
									_errors: [{code: "INVALID_CLIENT", message: "Unknown application"}],
								},
							},
						},
						400,
					);
				}
				const redirectUri = searchParams.get("redirect_uri");
				if (redirectUri !== MOCK_OAUTH2_REDIRECT_URI) {
					return fulfillJson(
						{
							code: 50035,
							message: "Invalid Form Body",
							errors: {
								redirect_uri: {
									_errors: [{code: "INVALID_REDIRECT_URI", message: "Unregistered redirect_uri"}],
								},
							},
						},
						400,
					);
				}
				const state = searchParams.get("state");
				if (method === "GET") {
					const scopes = (searchParams.get("scope") ?? "").trim().split(/\s+/).filter(Boolean);
					return fulfillJson({
						guilds: [],
						user: {
							id: MOCK_USER.id,
							username: MOCK_USER.username,
							avatar: MOCK_USER.avatar,
							avatar_decoration_data: null,
							discriminator: MOCK_USER.discriminator,
							public_flags: MOCK_USER.public_flags ?? 0,
						},
						application: {
							id: MOCK_OAUTH2_CLIENT_ID,
							name: MOCK_OAUTH2_APP_NAME,
							icon: null,
							description: "A test OAuth2 application.",
							bot_public: true,
							bot_require_code_grant: false,
							flags: 0,
							guild_id: null,
							hook: false,
							summary: "",
							type: null,
							verify_key: "",
						},
						bot: null,
						scopes,
						redirect_uri: MOCK_OAUTH2_REDIRECT_URI,
						...(state ? {state} : {}),
						public_client: false,
						authorized: false,
					});
				}
				const decision = (parsedBody as {authorize?: unknown} | undefined)?.authorize;
				if (typeof decision !== "boolean") {
					return fulfillJson({code: 50035, message: "Invalid Form Body"}, 400);
				}
				const target = new URL(MOCK_OAUTH2_REDIRECT_URI);
				if (decision) {
					target.searchParams.set("code", "e2e-mock-code");
				} else {
					target.searchParams.set("error", "access_denied");
				}
				if (state) target.searchParams.set("state", state);
				return fulfillJson({location: target.toString()});
			}

			// 18. A single channel (guild.ts goToThread fetches an id it doesn't know): the
			// viewer's visible channel, else Spacebar's unknown-channel 404 - the hidden
			// channel included, as a real server refuses one the viewer can't see.
			if (method === "GET" && /^\/api\/v9\/channels\/[^/]+$/.test(pathname)) {
				const channelId = pathname.split("/").at(-1);
				if (channelId === MOCK_CHANNEL.id) return fulfillJson(MOCK_CHANNEL);
				if (archivedThread && channelId === MOCK_ARCHIVED_THREAD.id) {
					return fulfillJson(MOCK_ARCHIVED_THREAD);
				}
				return fulfillJson({code: 10003, message: "Unknown Channel"}, 404);
			}

			// 17. The guild's slash-command index (src/webpage/guild.ts getCommandsFetch).
			if (
				method === "GET" &&
				/^\/api\/v9\/guilds\/[^/]+\/application-command-index$/.test(pathname)
			) {
				return fulfillJson(MOCK_COMMAND_INDEX);
			}

			// 15. Build-version probe, plain text on purpose (service worker and Client Info read
			// res.text() from /getupdates).
			if (method === "GET" && pathname === "/getupdates") {
				return route.fulfill({status: 200, contentType: "text/plain", body: "e2e-mock"});
			}

			// A forum with no posts (src/webpage/channel.ts fetchThreads). The archivedThread
			// arm is server parity only: the client never searches a text channel's threads.
			if (method === "GET" && /^\/api\/v9\/channels\/[^/]+\/threads\/search$/.test(pathname)) {
				const threads =
					archivedThread && pathname.split("/").at(-3) === MOCK_CHANNEL.id
						? [MOCK_ARCHIVED_THREAD]
						: [];
				return fulfillJson({
					threads,
					members: [],
					messages: [],
					total_results: threads.length,
					has_more: false,
				});
			}

			// No MFA recovery hold on the mock account (src/webpage/recoveryBanner.ts reads this at
			// READY); e2e/recovery-banner.spec.ts routes over it.
			if (pathname === "/api/v9/users/@me/mfa/recovery") {
				return fulfillJson({message: "No pending MFA recovery request"}, 404);
			}

			// 19. User settings routes (src/webpage/localuser.ts showusersettings)
			if (method === "POST" && pathname === "/api/v9/users/@me/export") {
				let body: {password?: unknown} | null = null;
				try {
					body = route.request().postDataJSON() as {password?: unknown} | null;
				} catch {
					body = null;
				}
				if (typeof body?.password !== "string" || body.password === "") {
					return fulfillJson(
						{
							code: 50035,
							message: "Invalid Form Body",
							errors: {
								password: {
									_errors: [{code: "BASE_TYPE_REQUIRED", message: "This field is required"}],
								},
							},
						},
						400,
					);
				}
				if (body.password !== MOCK_EXPORT_PASSWORD) {
					return fulfillJson(
						{
							code: 50035,
							message: "Invalid Form Body",
							errors: {
								password: {
									_errors: [{code: "INVALID_PASSWORD", message: "Password does not match."}],
								},
							},
						},
						400,
					);
				}
				return fulfillJson(MOCK_USER_EXPORT, 200, {
					"Content-Disposition": `attachment; filename="${MOCK_EXPORT_FILENAME}"`,
				});
			}
			if (method === "GET" && pathname === "/api/v9/users/@me/connections") {
				return fulfillJson(MOCK_USER_CONNECTIONS);
			}
			if (method === "GET" && pathname === "/api/v9/connections") {
				return fulfillJson(MOCK_CONNECTIONS);
			}
			if (method === "GET" && pathname === "/api/v9/auth/sessions") {
				return fulfillJson(MOCK_AUTH_SESSIONS);
			}
			if (method === "GET" && pathname === "/api/v9/oauth2/tokens") {
				return fulfillJson(authorizedApps);
			}
			if (method === "DELETE" && pathname.startsWith("/api/v9/oauth2/tokens/")) {
				const tokenId = decodeURIComponent(pathname.slice("/api/v9/oauth2/tokens/".length));
				const idx = authorizedApps.findIndex((entry) => entry.id === tokenId);
				if (idx === -1) {
					return fulfillJson({code: 50025, message: "Invalid OAuth2 access token"}, 404);
				}
				authorizedApps.splice(idx, 1);
				return route.fulfill({status: 204, body: ""});
			}
			if (method === "GET" && pathname === "/api/v9/teams") {
				return fulfillJson(MOCK_TEAMS);
			}
			if (method === "GET" && pathname === "/api/v9/applications") {
				return fulfillJson(MOCK_APPLICATIONS);
			}
			if (
				method === "GET" &&
				(pathname === "/api/v9/policies/instance/" || pathname === "/api/v9/policies/instance")
			) {
				return fulfillJson(MOCK_INSTANCE_POLICIES);
			}

			// Any unmocked API / discovery route on same-origin: the request fails, and the
			// shared fixture fails the test over handle.unmocked at teardown.
			handle.unmocked.push(`${method} ${pathname}`);
			console.error("[e2e-mock] unmocked request:", method, pathname);
			return route.abort("failed");
		},
	);

	return handle;
}
