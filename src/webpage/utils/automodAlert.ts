import {I18n} from "../i18n.js";
import type {embedjson} from "../jsontypes.js";
import {isolate} from "./bidi.js";

/** Discord/Spacebar message type for AutoMod alert notices. */
export const AUTOMOD_ALERT_MESSAGE_TYPE = 24;

/** Embed type carried on an AutoMod alert message. Never trusted on any other message type. */
export const AUTOMOD_ALERT_EMBED_TYPE = "auto_moderation_message";

export type AutomodDecisionOutcome = "blocked" | "flagged" | "other";

export interface AutomodAlertData {
	description: string;
	ruleName: string;
	channelId: string;
	decisionId: string;
	keyword: string;
	keywordMatchedContent: string;
	flaggedMessageId: string;
	timeoutDurationSeconds: number | null;
	decisionOutcome: AutomodDecisionOutcome;
}

export const AUTOMOD_TIMEOUT_PRESETS: readonly {seconds: number; label: () => string}[] = [
	{seconds: 60, label: () => I18n.automod.actionTimeoutPreset1m()},
	{seconds: 300, label: () => I18n.automod.actionTimeoutPreset5m()},
	{seconds: 600, label: () => I18n.automod.actionTimeoutPreset10m()},
	{seconds: 3600, label: () => I18n.automod.actionTimeoutPreset1h()},
	{seconds: 86400, label: () => I18n.automod.actionTimeoutPreset1d()},
	{seconds: 604800, label: () => I18n.automod.actionTimeoutPreset1w()},
];

/** Formats an AutoMod timeout duration (in positive seconds) using the shared preset copy,
 * falling back to pluralized seconds for custom durations. */
export function formatAutomodTimeout(seconds: number): string {
	const preset = AUTOMOD_TIMEOUT_PRESETS.find((p) => p.seconds === seconds);
	if (preset) return preset.label();
	return I18n.automod.timeoutSeconds(String(seconds));
}

/** Looks up the alert's originating channel, strictly scoped to the same guild so a cross-guild
 * channel_id can never resolve or leak another server's channel name. */
export function resolveAlertChannel<T extends {guild?: {id?: string}}>(
	channelids: ReadonlyMap<string, T> | undefined,
	alert: AutomodAlertData,
	guildId: string | undefined,
): T | undefined {
	if (!alert.channelId || !guildId || !channelids) return undefined;
	const ch = channelids.get(alert.channelId);
	return ch && ch.guild?.id === guildId ? ch : undefined;
}

function parsePositiveSeconds(raw: string | undefined): number | null {
	if (!raw) return null;
	const trimmed = raw.trim();
	if (!/^\d+$/.test(trimmed)) return null;
	const n = Number(trimmed);
	return Number.isSafeInteger(n) && n > 0 ? n : null;
}

/** Parses an AutoMod alert embed from a message. Trust boundary: returns `null` for any message
 * whose `type` is not 24, regardless of whether an embed claims `type: "auto_moderation_message"`.
 * On type 24, always returns an `AutomodAlertData` (even when embeds/fields are missing or
 * malformed) so the message still renders as a moderation notice rather than a normal post. */
export function parseAutomodAlert(
	messageType: number,
	embeds: readonly {json?: embedjson}[] | undefined,
): AutomodAlertData | null {
	if (messageType !== AUTOMOD_ALERT_MESSAGE_TYPE) return null;
	const embed = (embeds ?? []).find((e) => e?.json?.type === AUTOMOD_ALERT_EMBED_TYPE)?.json;
	const description = typeof embed?.description === "string" ? embed.description : "";
	const fields = new Map<string, string>();
	if (Array.isArray(embed?.fields)) {
		for (const field of embed.fields) {
			if (
				field &&
				typeof field === "object" &&
				typeof field.name === "string" &&
				typeof field.value === "string" &&
				!fields.has(field.name)
			) {
				fields.set(field.name, field.value);
			}
		}
	}
	const rawOutcome = fields.get("decision_outcome");
	const decisionOutcome: AutomodDecisionOutcome =
		rawOutcome === "blocked" || rawOutcome === "flagged" ? rawOutcome : "other";
	return {
		description,
		ruleName: fields.get("rule_name") ?? "",
		channelId: fields.get("channel_id") ?? "",
		decisionId: fields.get("decision_id") ?? "",
		keyword: fields.get("keyword") ?? "",
		keywordMatchedContent: fields.get("keyword_matched_content") ?? "",
		flaggedMessageId: fields.get("flagged_message_id") ?? "",
		timeoutDurationSeconds: parsePositiveSeconds(fields.get("timeout_duration")),
		decisionOutcome,
	};
}

/** Returns the localized headline formatter for an AutoMod notice. */
export function automodAlertHeadline(
	outcome: AutomodDecisionOutcome,
	authorToken: string,
	channelToken?: string,
): string {
	if (channelToken !== undefined) {
		if (outcome === "blocked") return I18n.automod.alertBlockedIn(authorToken, channelToken);
		if (outcome === "flagged") return I18n.automod.alertFlaggedIn(authorToken, channelToken);
		return I18n.automod.alertOtherIn(authorToken, channelToken);
	}
	if (outcome === "blocked") return I18n.automod.alertBlocked(authorToken);
	if (outcome === "flagged") return I18n.automod.alertFlagged(authorToken);
	return I18n.automod.alertOther(authorToken);
}

/** Plain-text summary line for an AutoMod alert (used for aria-label, reply previews, and
 * notifications). Applies BiDi isolation to user and channel names. */
export function automodAlertSummary(
	alert: AutomodAlertData,
	authorName: string,
	channelName?: string,
	hasChannelId = Boolean(alert.channelId),
): string {
	const safeAuthor = isolate(authorName);
	if (channelName) {
		return automodAlertHeadline(alert.decisionOutcome, safeAuthor, isolate(`#${channelName}`));
	}
	if (hasChannelId) {
		return automodAlertHeadline(
			alert.decisionOutcome,
			safeAuthor,
			I18n.automod.alertUnknownChannel(),
		);
	}
	return automodAlertHeadline(alert.decisionOutcome, safeAuthor);
}

/** Plain-word outcome badge text (non-colour signal paired with border style). */
export function automodOutcomeLabel(outcome: AutomodDecisionOutcome): string {
	if (outcome === "blocked") return I18n.automod.alertOutcomeBlocked();
	if (outcome === "flagged") return I18n.automod.alertOutcomeFlagged();
	return I18n.automod.alertOutcomeOther();
}
