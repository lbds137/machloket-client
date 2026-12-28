import type {Channel} from "./channel.js";
import type {Guild} from "./guild.js";
import type {automodActionJson, automodRuleJson, automodTriggerMetadataJson} from "./jsontypes.js";
import {I18n} from "./i18n.js";
import {Dialog, type Options} from "./settings.js";
import {apiFetch} from "./utils/apiFetch.js";
import {AUTOMOD_TIMEOUT_PRESETS, formatAutomodTimeout} from "./utils/automodAlert.js";
import {isolate} from "./utils/bidi.js";
import {errorPaths, refusalText, serverReason} from "./utils/refusalText.js";
import {showRefusal} from "./utils/showRefusal.js";

export const AUTOMOD_EVENT_MESSAGE_SEND = 1;
export const AUTOMOD_TRIGGER_KEYWORD = 1;
export const AUTOMOD_TRIGGER_MENTION_SPAM = 5;

export const AUTOMOD_ACTION_BLOCK = 1;
export const AUTOMOD_ACTION_ALERT = 2;
export const AUTOMOD_ACTION_TIMEOUT = 3;

export const MAX_KEYWORD_RULES = 6;
export const MAX_MENTION_RULES = 1;
export const MAX_KEYWORD_FILTER = 1000;
export const MAX_ALLOW_LIST = 100;
export const MAX_KEYWORD_LENGTH = 60;
export const MIN_MENTION_LIMIT = 1;
export const MAX_MENTION_LIMIT = 50;
export const MAX_CUSTOM_MESSAGE_LENGTH = 150;
export const MIN_TIMEOUT_SECONDS = 1;
export const MAX_TIMEOUT_SECONDS = 2419200; // 28 days

let nextFieldSeq = 0;
function fieldId(prefix: string): string {
	nextFieldSeq += 1;
	return `automod-${prefix}-${nextFieldSeq}`;
}

/** Splits a multi-line keyword/allow-list textarea into trimmed non-empty entries. */
export function parseKeywordLines(raw: string): string[] {
	return raw
		.split(/\r?\n/)
		.map((line) => line.trim())
		.filter((line) => line.length > 0);
}

/** Validates keyword_filter or allow_list entries against the server contract:
 * count <= maxCount, each entry 1..60 chars after trimming, and not only `*` or spaces. */
export function validateKeywordList(
	entries: string[],
	maxCount: number,
	fieldLabel: string,
): string | null {
	if (entries.length > maxCount) {
		return I18n.automod.errTooManyEntries(fieldLabel, String(maxCount), String(entries.length));
	}
	for (const entry of entries) {
		if (entry.length > MAX_KEYWORD_LENGTH) {
			return I18n.automod.errEntryTooLong(
				fieldLabel,
				entry.slice(0, 24),
				String(MAX_KEYWORD_LENGTH),
			);
		}
		if (!/[^*\s]/.test(entry)) {
			return I18n.automod.errEntryOnlyWildcard(fieldLabel, entry);
		}
	}
	return null;
}

/** Channels of this server valid for an alert action (text = 0, announcement/news = 5). */
export function alertableChannels(guild: Guild): Channel[] {
	return (guild.channels ?? []).filter(
		(ch) => (ch.type === 0 || ch.type === 5) && !ch.isThread?.(),
	);
}

/** Channels of this server offered in the exempt-channels checklist (non-thread channels). */
function exemptableChannels(guild: Guild): Channel[] {
	return (guild.channels ?? []).filter((ch) => !ch.isThread?.());
}

/** Roles of this server offered in the exempt-roles checklist (all roles except @everyone). */
function exemptableRoles(guild: Guild) {
	return [...(guild.roles ?? [])]
		.filter((role) => role.id !== guild.id)
		.sort((a, b) => (b.position ?? 0) - (a.position ?? 0));
}

/** Whether a 400 error body names a deleted/invalid alert channel on `actions.N.metadata.channel_id`. */
export function isDeletedAlertChannelError(body: unknown): boolean {
	const json = body as {errors?: unknown} | null;
	if (!json?.errors) return false;
	return errorPaths(json.errors).some(([path]) =>
		/^actions\.\d+\.metadata\.channel_id$/.test(path),
	);
}

/** Whether an HTTP answer is the 403 code 50013 refusal for lacking MODERATE_MEMBERS. */
export function isMissingPermissionsError(body: unknown, status: number): boolean {
	return status === 403 && (body as {code?: unknown} | null)?.code === 50013;
}

function normalizeRule(raw: automodRuleJson): automodRuleJson {
	return {
		...raw,
		actions: Array.isArray(raw.actions) ? raw.actions : [],
		trigger_metadata: raw.trigger_metadata ?? {},
		exempt_roles: Array.isArray(raw.exempt_roles) ? raw.exempt_roles : [],
		exempt_channels: Array.isArray(raw.exempt_channels) ? raw.exempt_channels : [],
		enabled: Boolean(raw.enabled),
	};
}

function ruleTypeLabel(triggerType: number): string {
	if (triggerType === AUTOMOD_TRIGGER_KEYWORD) return I18n.automod.typeKeyword();
	if (triggerType === AUTOMOD_TRIGGER_MENTION_SPAM) return I18n.automod.typeMention();
	return I18n.automod.typeUnsupported();
}

function isSupportedTriggerType(triggerType: number): triggerType is 1 | 5 {
	return triggerType === AUTOMOD_TRIGGER_KEYWORD || triggerType === AUTOMOD_TRIGGER_MENTION_SPAM;
}

function describeActions(rule: automodRuleJson, guild: Guild): string {
	if (!rule.actions.length) return I18n.automod.doesNothingSummary();
	const channels = alertableChannels(guild);
	const parts: string[] = [];
	for (const action of rule.actions) {
		if (action.type === AUTOMOD_ACTION_BLOCK) {
			parts.push(I18n.automod.summaryActionBlock());
		} else if (action.type === AUTOMOD_ACTION_ALERT) {
			const chId = action.metadata?.channel_id ?? "";
			const ch = channels.find((c) => c.id === chId);
			parts.push(
				ch
					? I18n.automod.summaryActionAlert(isolate(ch.name))
					: I18n.automod.summaryActionAlertDeleted(),
			);
		} else if (action.type === AUTOMOD_ACTION_TIMEOUT) {
			const secs = action.metadata?.duration_seconds;
			parts.push(
				I18n.automod.summaryActionTimeout(
					typeof secs === "number" && secs >= 1 ? formatAutomodTimeout(secs) : "—",
				),
			);
		}
	}
	return parts.join(" · ");
}

function describeTrigger(rule: automodRuleJson): string {
	if (rule.trigger_type === AUTOMOD_TRIGGER_KEYWORD) {
		const kwCount = rule.trigger_metadata?.keyword_filter?.length ?? 0;
		const allowCount = rule.trigger_metadata?.allow_list?.length ?? 0;
		return I18n.automod.summaryKeywords(String(kwCount), String(allowCount));
	}
	if (rule.trigger_type === AUTOMOD_TRIGGER_MENTION_SPAM) {
		const limit = rule.trigger_metadata?.mention_total_limit ?? 0;
		return I18n.automod.summaryMentions(String(limit));
	}
	return I18n.automod.unsupportedNote();
}

/** Builds the Server Settings -> Moderation -> AutoMod page. */
function createAutomodSettings(guild: Guild, {autoLoad}: {autoLoad: boolean}) {
	const root = document.createElement("div");
	root.classList.add("automodSettings");

	const rulesUrl = `${guild.info.api}/guilds/${guild.id}/auto-moderation/rules`;
	const canTimeout = () => Boolean(guild.member?.hasPermission("MODERATE_MEMBERS"));

	let rules: automodRuleJson[] = [];
	let loading = true;
	let loadError: string | null = null;
	let bannerError: string | null = null;
	let loadGen = 0;
	const toggling = new Set<string>();

	type EditorState =
		| {mode: "create"; triggerType: 1 | 5; returnFocus?: "add-keyword" | "add-mention"}
		| {mode: "edit"; rule: automodRuleJson; returnFocusRuleId: string};

	let editor: EditorState | null = null;
	let editorEnabledSync: ((ruleId: string, nextEnabled: boolean) => void) | null = null;
	let editorToggleSettled: ((ruleId: string, err: string | null) => void) | null = null;

	const restoreFocusAfterClose = (
		target: {kind: "add-keyword" | "add-mention"} | {kind: "rule"; id: string} | null,
	) => {
		if (!root.isConnected || !target) return;
		if (target.kind === "add-keyword") {
			root.querySelector<HTMLButtonElement>('[data-automod-action="add-keyword"]')?.focus();
		} else if (target.kind === "add-mention") {
			root.querySelector<HTMLButtonElement>('[data-automod-action="add-mention"]')?.focus();
		} else if (target.kind === "rule") {
			root
				.querySelector<HTMLButtonElement>(`[data-automod-edit="${CSS.escape(target.id)}"]`)
				?.focus();
		}
	};

	const loadRules = async () => {
		const gen = ++loadGen;
		loading = true;
		loadError = null;
		if (!editor) render();
		const res = await apiFetch(rulesUrl, {headers: guild.headers}).catch(() => undefined);
		if (gen !== loadGen) return;
		const json = res?.ok
			? await res
					.clone()
					.json()
					.catch(() => null)
			: null;
		if (gen !== loadGen) return;
		if (!res?.ok || !Array.isArray(json)) {
			loading = false;
			loadError = await refusalText(res);
			if (!editor) render();
			return;
		}
		rules = (json as automodRuleJson[]).map(normalizeRule);
		loading = false;
		loadError = null;
		if (!editor) render();
	};

	const toggleRuleEnabled = async (rule: automodRuleJson, nextEnabled: boolean) => {
		if (toggling.has(rule.id)) return;
		toggling.add(rule.id);
		bannerError = null;
		if (!editor) render({focusToggleRuleId: rule.id});
		// Contract: sending exactly { "enabled": false } works for every rule, even when its
		// alert channel was deleted or the editor lacks MODERATE_MEMBERS.
		const payload = nextEnabled ? {enabled: true} : {enabled: false};
		const res = await apiFetch(`${rulesUrl}/${rule.id}`, {
			method: "PATCH",
			headers: guild.headers,
			body: JSON.stringify(payload),
		}).catch(() => undefined);
		if (!res?.ok) {
			const body = res
				? await res
						.clone()
						.json()
						.catch(() => null)
				: null;
			let err: string;
			if (res && isMissingPermissionsError(body, res.status)) {
				err = I18n.automod.errModerateMembers();
			} else if (res?.status === 400 && isDeletedAlertChannelError(body)) {
				err = I18n.automod.actionAlertChannelDeletedError();
			} else {
				err = await refusalText(res);
			}
			toggling.delete(rule.id);
			if (editor && editor.mode === "edit" && editor.rule.id === rule.id) {
				editorToggleSettled?.(rule.id, err);
			} else {
				bannerError = err;
				if (!editor) render({focusToggleRuleId: rule.id});
			}
			return;
		}
		const updated = await res.json().catch(() => null);
		const normalized: automodRuleJson =
			updated && typeof updated === "object" && typeof updated.id === "string"
				? normalizeRule(updated as automodRuleJson)
				: {...rule, enabled: nextEnabled};
		rules = rules.map((r) => (r.id === rule.id ? normalized : r));
		toggling.delete(rule.id);
		if (editor) {
			if (editor.mode === "edit" && editor.rule.id === rule.id) {
				editor.rule = normalized;
			}
			editorEnabledSync?.(rule.id, normalized.enabled);
			editorToggleSettled?.(rule.id, null);
			return;
		}
		render({focusToggleRuleId: rule.id});
	};

	const confirmDeleteRule = (rule: automodRuleJson) => {
		const dialog = new Dialog("");
		dialog.options.addTitle(I18n.automod.confirmDeleteTitle(isolate(rule.name)));
		const row = dialog.options.addOptions("", {ltr: true});
		let deleting = false;
		row.addButtonInput("", I18n.yes(), async () => {
			if (deleting) return;
			deleting = true;
			const res = await apiFetch(`${rulesUrl}/${rule.id}`, {
				method: "DELETE",
				headers: guild.headers,
			}).catch(() => undefined);
			deleting = false;
			if (!res?.ok) {
				await showRefusal(res);
				return;
			}
			dialog.hide();
			rules = rules.filter((r) => r.id !== rule.id);
			bannerError = null;
			render();
			root.querySelector<HTMLButtonElement>('[data-automod-action="add-keyword"]')?.focus();
		});
		row.addButtonInput("", I18n.no(), () => {
			dialog.hide();
		});
		dialog.show();
	};

	const renderList = (opts?: {focusToggleRuleId?: string}) => {
		const intro = document.createElement("p");
		intro.classList.add("automodIntro");
		intro.textContent = I18n.automod.alwaysExempt();
		root.append(intro);

		const keywordCount = rules.filter((r) => r.trigger_type === AUTOMOD_TRIGGER_KEYWORD).length;
		const mentionCount = rules.filter(
			(r) => r.trigger_type === AUTOMOD_TRIGGER_MENTION_SPAM,
		).length;

		const toolbar = document.createElement("div");
		toolbar.classList.add("automodToolbar");

		const addKeywordBtn = document.createElement("button");
		addKeywordBtn.type = "button";
		addKeywordBtn.classList.add("automodBtn", "automodBtnPrimary");
		addKeywordBtn.dataset.automodAction = "add-keyword";
		addKeywordBtn.textContent = I18n.automod.addKeywordRule(
			String(keywordCount),
			String(MAX_KEYWORD_RULES),
		);
		addKeywordBtn.disabled = loading || loadError !== null || keywordCount >= MAX_KEYWORD_RULES;
		addKeywordBtn.onclick = () => {
			bannerError = null;
			editor = {
				mode: "create",
				triggerType: AUTOMOD_TRIGGER_KEYWORD,
				returnFocus: "add-keyword",
			};
			render();
		};

		const addMentionBtn = document.createElement("button");
		addMentionBtn.type = "button";
		addMentionBtn.classList.add("automodBtn", "automodBtnPrimary");
		addMentionBtn.dataset.automodAction = "add-mention";
		addMentionBtn.textContent = I18n.automod.addMentionRule(
			String(mentionCount),
			String(MAX_MENTION_RULES),
		);
		addMentionBtn.disabled = loading || loadError !== null || mentionCount >= MAX_MENTION_RULES;
		addMentionBtn.onclick = () => {
			bannerError = null;
			editor = {
				mode: "create",
				triggerType: AUTOMOD_TRIGGER_MENTION_SPAM,
				returnFocus: "add-mention",
			};
			render();
		};

		toolbar.append(addKeywordBtn, addMentionBtn);
		root.append(toolbar);

		if (bannerError) {
			const alertBox = document.createElement("div");
			alertBox.classList.add("automodAlert");
			alertBox.setAttribute("role", "alert");
			alertBox.textContent = bannerError;
			root.append(alertBox);
		}

		if (loading) {
			const loadingP = document.createElement("p");
			loadingP.classList.add("automodMuted");
			loadingP.textContent = I18n.automod.loading();
			root.append(loadingP);
			return;
		}

		if (loadError) {
			const errBox = document.createElement("div");
			errBox.classList.add("automodAlert");
			errBox.setAttribute("role", "alert");
			const errText = document.createElement("span");
			errText.textContent = loadError;
			const retryBtn = document.createElement("button");
			retryBtn.type = "button";
			retryBtn.classList.add("automodBtn");
			retryBtn.textContent = I18n.automod.retry();
			retryBtn.onclick = () => void loadRules();
			errBox.append(errText, retryBtn);
			root.append(errBox);
			return;
		}

		if (!rules.length) {
			const emptyP = document.createElement("p");
			emptyP.classList.add("automodMuted");
			emptyP.textContent = I18n.automod.emptyRules();
			root.append(emptyP);
			return;
		}

		const list = document.createElement("ul");
		list.classList.add("automodRuleList");

		for (const rule of rules) {
			const item = document.createElement("li");
			item.classList.add("automodRuleCard");
			item.dataset.ruleId = rule.id;

			const header = document.createElement("div");
			header.classList.add("automodRuleHeader");

			const titleWrap = document.createElement("div");
			titleWrap.classList.add("automodRuleTitleWrap");

			const nameEl = document.createElement("strong");
			nameEl.classList.add("automodRuleName");
			nameEl.textContent = rule.name;

			const badges = document.createElement("div");
			badges.classList.add("automodBadges");

			const typeBadge = document.createElement("span");
			typeBadge.classList.add("automodBadge");
			typeBadge.textContent = ruleTypeLabel(rule.trigger_type);
			badges.append(typeBadge);

			const stateBadge = document.createElement("span");
			stateBadge.classList.add(
				"automodBadge",
				rule.enabled ? "automodBadgeActive" : "automodBadgePaused",
			);
			stateBadge.textContent = rule.enabled
				? I18n.automod.statusActive()
				: I18n.automod.statusPaused();
			badges.append(stateBadge);

			if (!rule.actions.length) {
				const emptyBadge = document.createElement("span");
				emptyBadge.classList.add("automodBadge", "automodBadgeWarn");
				emptyBadge.textContent = I18n.automod.doesNothingYet();
				badges.append(emptyBadge);
			}

			titleWrap.append(nameEl, badges);

			const toggleLabel = document.createElement("label");
			toggleLabel.classList.add("automodSwitchLabel");
			const toggle = document.createElement("input");
			toggle.type = "checkbox";
			toggle.setAttribute("role", "switch");
			toggle.checked = rule.enabled;
			toggle.disabled = toggling.has(rule.id);
			toggle.dataset.automodToggle = rule.id;
			toggle.setAttribute("aria-label", I18n.automod.toggleRuleLabel(isolate(rule.name)));
			toggle.onchange = () => {
				void toggleRuleEnabled(rule, toggle.checked);
			};
			const toggleText = document.createElement("span");
			toggleText.textContent = rule.enabled
				? I18n.automod.statusActive()
				: I18n.automod.statusPaused();
			toggleLabel.append(toggle, toggleText);

			header.append(titleWrap, toggleLabel);

			const triggerLine = document.createElement("p");
			triggerLine.classList.add("automodSummary");
			triggerLine.textContent = describeTrigger(rule);

			const actionsLine = document.createElement("p");
			actionsLine.classList.add("automodSummary");
			if (!rule.actions.length) actionsLine.classList.add("automodSummaryWarn");
			actionsLine.textContent = describeActions(rule, guild);

			const btnRow = document.createElement("div");
			btnRow.classList.add("automodCardActions");

			if (isSupportedTriggerType(rule.trigger_type)) {
				const editBtn = document.createElement("button");
				editBtn.type = "button";
				editBtn.classList.add("automodBtn");
				editBtn.dataset.automodEdit = rule.id;
				editBtn.textContent = I18n.automod.editRule();
				editBtn.onclick = () => {
					bannerError = null;
					editor = {mode: "edit", rule, returnFocusRuleId: rule.id};
					render();
				};
				btnRow.append(editBtn);
			}

			const delBtn = document.createElement("button");
			delBtn.type = "button";
			delBtn.classList.add("automodBtn", "automodBtnDanger");
			delBtn.dataset.automodDelete = rule.id;
			delBtn.textContent = I18n.automod.deleteRule();
			delBtn.onclick = () => confirmDeleteRule(rule);
			btnRow.append(delBtn);

			item.append(header, triggerLine, actionsLine, btnRow);
			list.append(item);
		}

		root.append(list);

		if (opts?.focusToggleRuleId && root.isConnected) {
			root
				.querySelector<HTMLInputElement>(
					`[data-automod-toggle="${CSS.escape(opts.focusToggleRuleId)}"]`,
				)
				?.focus();
		}
	};

	const renderEditor = (state: EditorState) => {
		const isEdit = state.mode === "edit";
		const existing = isEdit ? state.rule : null;
		const triggerType = isEdit ? (state.rule.trigger_type as 1 | 5) : state.triggerType;
		const returnTarget = isEdit
			? ({kind: "rule", id: state.returnFocusRuleId} as const)
			: state.returnFocus
				? ({kind: state.returnFocus} as const)
				: null;

		const form = document.createElement("form");
		form.classList.add("automodEditor");
		form.noValidate = true;

		const topBar = document.createElement("div");
		topBar.classList.add("automodEditorHeader");

		const backBtn = document.createElement("button");
		const closeEditor = () => {
			editor = null;
			render();
			restoreFocusAfterClose(returnTarget);
		};

		backBtn.type = "button";
		backBtn.classList.add("automodBtn");
		backBtn.textContent = I18n.automod.backToRules();
		backBtn.onclick = closeEditor;

		const heading = document.createElement("h3");
		heading.classList.add("automodEditorTitle");
		heading.textContent = isEdit
			? I18n.automod.editRuleTitle(isolate(state.rule.name))
			: triggerType === AUTOMOD_TRIGGER_KEYWORD
				? I18n.automod.createKeywordTitle()
				: I18n.automod.createMentionTitle();

		topBar.append(backBtn, heading);
		form.append(topBar);

		const formError = document.createElement("div");
		formError.classList.add("automodAlert");
		formError.setAttribute("role", "alert");
		formError.hidden = true;
		form.append(formError);

		const showFormError = (msg: string | null) => {
			if (!msg) {
				formError.hidden = true;
				formError.textContent = "";
			} else {
				formError.hidden = false;
				formError.textContent = msg;
			}
		};

		// 1. Name
		const nameGroup = document.createElement("div");
		nameGroup.classList.add("automodField");
		const nameId = fieldId("name");
		const nameLabel = document.createElement("label");
		nameLabel.htmlFor = nameId;
		nameLabel.textContent = I18n.automod.ruleNameLabel();
		const nameInput = document.createElement("input");
		nameInput.id = nameId;
		nameInput.type = "text";
		nameInput.required = true;
		nameInput.placeholder = I18n.automod.ruleNamePlaceholder();
		nameInput.value = existing?.name ?? "";
		nameGroup.append(nameLabel, nameInput);
		form.append(nameGroup);

		// 2. Enabled
		const enabledWrap = document.createElement("label");
		enabledWrap.classList.add("automodCheckRow");
		const enabledCheck = document.createElement("input");
		enabledCheck.type = "checkbox";
		enabledCheck.checked = existing ? existing.enabled : true;
		let enabledTouched = false;
		enabledCheck.addEventListener("change", () => {
			enabledTouched = true;
		});
		editorEnabledSync = isEdit
			? (ruleId, nextEnabled) => {
					if (ruleId === state.rule.id && !enabledTouched) {
						enabledCheck.checked = nextEnabled;
					}
				}
			: null;
		const enabledSpan = document.createElement("span");
		enabledSpan.textContent = I18n.automod.enabledLabel();
		enabledWrap.append(enabledCheck, enabledSpan);
		form.append(enabledWrap);

		// 3. Trigger fields
		let keywordArea: HTMLTextAreaElement | null = null;
		let allowArea: HTMLTextAreaElement | null = null;
		let mentionInput: HTMLInputElement | null = null;

		if (triggerType === AUTOMOD_TRIGGER_KEYWORD) {
			const kwGroup = document.createElement("div");
			kwGroup.classList.add("automodField");
			const kwId = fieldId("keywords");
			const kwLabel = document.createElement("label");
			kwLabel.htmlFor = kwId;
			kwLabel.textContent = I18n.automod.keywordFilterLabel();
			const kwHelp = document.createElement("p");
			kwHelp.classList.add("automodHelp");
			kwHelp.id = fieldId("keywords-help");
			kwHelp.textContent = I18n.automod.keywordSyntaxHelp();

			keywordArea = document.createElement("textarea");
			keywordArea.id = kwId;
			keywordArea.rows = 4;
			keywordArea.setAttribute("aria-describedby", kwHelp.id);
			keywordArea.value = (existing?.trigger_metadata?.keyword_filter ?? []).join("\n");

			const kwCount = document.createElement("span");
			kwCount.classList.add("automodCounter");
			const syncKwCount = () => {
				kwCount.textContent = I18n.automod.keywordFilterCount(
					String(parseKeywordLines(keywordArea!.value).length),
					String(MAX_KEYWORD_FILTER),
				);
			};
			syncKwCount();
			keywordArea.addEventListener("input", syncKwCount);
			kwGroup.append(kwLabel, kwHelp, keywordArea, kwCount);
			form.append(kwGroup);

			const allowGroup = document.createElement("div");
			allowGroup.classList.add("automodField");
			const allowId = fieldId("allow");
			const allowLabel = document.createElement("label");
			allowLabel.htmlFor = allowId;
			allowLabel.textContent = I18n.automod.allowListLabel();
			const allowHelp = document.createElement("p");
			allowHelp.classList.add("automodHelp");
			allowHelp.id = fieldId("allow-help");
			allowHelp.textContent = I18n.automod.allowListHelp();

			allowArea = document.createElement("textarea");
			allowArea.id = allowId;
			allowArea.rows = 3;
			allowArea.setAttribute("aria-describedby", allowHelp.id);
			allowArea.value = (existing?.trigger_metadata?.allow_list ?? []).join("\n");

			const allowCount = document.createElement("span");
			allowCount.classList.add("automodCounter");
			const syncAllowCount = () => {
				allowCount.textContent = I18n.automod.allowListCount(
					String(parseKeywordLines(allowArea!.value).length),
					String(MAX_ALLOW_LIST),
				);
			};
			syncAllowCount();
			allowArea.addEventListener("input", syncAllowCount);
			allowGroup.append(allowLabel, allowHelp, allowArea, allowCount);
			form.append(allowGroup);
		} else {
			const mentionGroup = document.createElement("div");
			mentionGroup.classList.add("automodField");
			const mId = fieldId("mention-limit");
			const mLabel = document.createElement("label");
			mLabel.htmlFor = mId;
			mLabel.textContent = I18n.automod.mentionLimitLabel();
			const mHelp = document.createElement("p");
			mHelp.classList.add("automodHelp");
			mHelp.id = fieldId("mention-help");
			mHelp.textContent = I18n.automod.mentionLimitHelp();

			mentionInput = document.createElement("input");
			mentionInput.id = mId;
			mentionInput.type = "number";
			mentionInput.min = String(MIN_MENTION_LIMIT);
			mentionInput.max = String(MAX_MENTION_LIMIT);
			mentionInput.step = "1";
			mentionInput.required = true;
			mentionInput.setAttribute("aria-describedby", mHelp.id);
			mentionInput.value = String(existing?.trigger_metadata?.mention_total_limit ?? 5);

			mentionGroup.append(mLabel, mHelp, mentionInput);
			form.append(mentionGroup);
		}

		// 4. Actions (1 to 3, each type once)
		const actionsFieldset = document.createElement("fieldset");
		actionsFieldset.classList.add("automodFieldset");
		const actionsLegend = document.createElement("legend");
		actionsLegend.textContent = I18n.automod.actionsHeading();
		actionsFieldset.append(actionsLegend);

		if (isEdit && existing && existing.actions.length === 0) {
			const emptyNotice = document.createElement("p");
			emptyNotice.classList.add("automodAlert");
			emptyNotice.textContent = I18n.automod.doesNothingNotice();
			actionsFieldset.append(emptyNotice);
		}

		const existingBlock = existing?.actions.find((a) => a.type === AUTOMOD_ACTION_BLOCK);
		const existingAlert = existing?.actions.find((a) => a.type === AUTOMOD_ACTION_ALERT);
		const existingTimeout = existing?.actions.find((a) => a.type === AUTOMOD_ACTION_TIMEOUT);

		// 4a. Block action (type 1)
		const blockWrap = document.createElement("div");
		blockWrap.classList.add("automodActionBox");
		const blockLabel = document.createElement("label");
		blockLabel.classList.add("automodCheckRow");
		const blockCheck = document.createElement("input");
		blockCheck.type = "checkbox";
		blockCheck.checked = isEdit ? Boolean(existingBlock) : true;
		const blockText = document.createElement("span");
		blockText.textContent = I18n.automod.actionBlock();
		blockLabel.append(blockCheck, blockText);

		const blockDetails = document.createElement("div");
		blockDetails.classList.add("automodActionDetails");
		const customId = fieldId("custom-msg");
		const customLabel = document.createElement("label");
		customLabel.htmlFor = customId;
		customLabel.textContent = I18n.automod.actionBlockCustomMessage();
		const customHelp = document.createElement("p");
		customHelp.classList.add("automodHelp");
		customHelp.id = fieldId("custom-msg-help");
		customHelp.textContent = I18n.automod.actionBlockCustomMessageHelp();
		const customInput = document.createElement("input");
		customInput.id = customId;
		customInput.type = "text";
		customInput.maxLength = MAX_CUSTOM_MESSAGE_LENGTH;
		customInput.placeholder = I18n.automod.actionBlockCustomMessagePlaceholder();
		customInput.setAttribute("aria-describedby", customHelp.id);
		customInput.value = existingBlock?.metadata?.custom_message ?? "";
		blockDetails.append(customLabel, customHelp, customInput);

		const syncBlockDetails = () => {
			blockDetails.hidden = !blockCheck.checked;
		};
		syncBlockDetails();
		blockCheck.onchange = syncBlockDetails;
		blockWrap.append(blockLabel, blockDetails);
		actionsFieldset.append(blockWrap);

		// 4b. Alert action (type 2)
		const channels = alertableChannels(guild);
		const alertWrap = document.createElement("div");
		alertWrap.classList.add("automodActionBox");
		const alertLabel = document.createElement("label");
		alertLabel.classList.add("automodCheckRow");
		const alertCheck = document.createElement("input");
		alertCheck.type = "checkbox";
		alertCheck.checked = Boolean(existingAlert);
		const alertText = document.createElement("span");
		alertText.textContent = I18n.automod.actionAlert();
		alertLabel.append(alertCheck, alertText);

		const alertDetails = document.createElement("div");
		alertDetails.classList.add("automodActionDetails");
		const alertChId = fieldId("alert-channel");
		const alertChLabel = document.createElement("label");
		alertChLabel.htmlFor = alertChId;
		alertChLabel.textContent = I18n.automod.actionAlertChannel();

		const alertSelect = document.createElement("select");
		alertSelect.id = alertChId;
		const existingAlertChannelId = existingAlert?.metadata?.channel_id ?? "";
		const alertChannelIsMissing =
			Boolean(existingAlertChannelId) && !channels.some((c) => c.id === existingAlertChannelId);

		if (alertChannelIsMissing || !channels.length) {
			const missingOpt = document.createElement("option");
			missingOpt.value = "";
			missingOpt.textContent = alertChannelIsMissing
				? I18n.automod.actionAlertChannelDeleted()
				: I18n.automod.actionAlertNoChannels();
			alertSelect.append(missingOpt);
		}
		for (const ch of channels) {
			const opt = document.createElement("option");
			opt.value = ch.id;
			opt.textContent = `#${ch.name}`;
			alertSelect.append(opt);
		}
		if (existingAlertChannelId && !alertChannelIsMissing) {
			alertSelect.value = existingAlertChannelId;
		} else if (!alertChannelIsMissing && channels[0]) {
			alertSelect.value = channels[0].id;
		} else {
			alertSelect.value = "";
		}

		const alertChannelErr = document.createElement("p");
		alertChannelErr.classList.add("automodFieldError");
		alertChannelErr.setAttribute("role", "alert");
		if (alertChannelIsMissing) {
			alertChannelErr.textContent = I18n.automod.actionAlertChannelDeletedError();
			alertChannelErr.hidden = false;
		} else {
			alertChannelErr.hidden = true;
		}

		const setAlertChannelError = (msg: string | null) => {
			if (!msg) {
				alertChannelErr.hidden = true;
				alertChannelErr.textContent = "";
				alertSelect.removeAttribute("aria-invalid");
			} else {
				alertChannelErr.hidden = false;
				alertChannelErr.textContent = msg;
				alertSelect.setAttribute("aria-invalid", "true");
			}
		};
		alertSelect.onchange = () => {
			if (alertSelect.value) setAlertChannelError(null);
		};

		alertDetails.append(alertChLabel, alertSelect, alertChannelErr);
		const syncAlertDetails = () => {
			alertDetails.hidden = !alertCheck.checked;
		};
		syncAlertDetails();
		alertCheck.onchange = syncAlertDetails;
		alertWrap.append(alertLabel, alertDetails);
		actionsFieldset.append(alertWrap);

		// 4c. Timeout action (type 3 — gated on MODERATE_MEMBERS)
		const allowTimeoutControl = canTimeout();
		let timeoutCheck: HTMLInputElement | null = null;
		let timeoutSelect: HTMLSelectElement | null = null;
		let timeoutCustomInput: HTMLInputElement | null = null;

		if (allowTimeoutControl) {
			const timeoutWrap = document.createElement("div");
			timeoutWrap.classList.add("automodActionBox");
			const timeoutLabel = document.createElement("label");
			timeoutLabel.classList.add("automodCheckRow");
			timeoutCheck = document.createElement("input");
			timeoutCheck.type = "checkbox";
			timeoutCheck.checked = Boolean(existingTimeout);
			const timeoutText = document.createElement("span");
			timeoutText.textContent = I18n.automod.actionTimeout();
			timeoutLabel.append(timeoutCheck, timeoutText);

			const timeoutDetails = document.createElement("div");
			timeoutDetails.classList.add("automodActionDetails");
			const durId = fieldId("timeout-dur");
			const durLabel = document.createElement("label");
			durLabel.htmlFor = durId;
			durLabel.textContent = I18n.automod.actionTimeoutDuration();

			timeoutSelect = document.createElement("select");
			timeoutSelect.id = durId;
			for (const preset of AUTOMOD_TIMEOUT_PRESETS) {
				const opt = document.createElement("option");
				opt.value = String(preset.seconds);
				opt.textContent = preset.label();
				timeoutSelect.append(opt);
			}
			const customOpt = document.createElement("option");
			customOpt.value = "custom";
			customOpt.textContent = I18n.automod.actionTimeoutCustom();
			timeoutSelect.append(customOpt);

			const customDurWrap = document.createElement("div");
			customDurWrap.classList.add("automodField");
			const customDurId = fieldId("timeout-custom");
			const customDurLabel = document.createElement("label");
			customDurLabel.htmlFor = customDurId;
			customDurLabel.textContent = I18n.automod.actionTimeoutCustomLabel();
			timeoutCustomInput = document.createElement("input");
			timeoutCustomInput.id = customDurId;
			timeoutCustomInput.type = "number";
			timeoutCustomInput.min = String(MIN_TIMEOUT_SECONDS);
			timeoutCustomInput.max = String(MAX_TIMEOUT_SECONDS);
			timeoutCustomInput.step = "1";
			customDurWrap.append(customDurLabel, timeoutCustomInput);

			const existingDur = existingTimeout?.metadata?.duration_seconds;
			if (
				typeof existingDur === "number" &&
				!AUTOMOD_TIMEOUT_PRESETS.some((p) => p.seconds === existingDur)
			) {
				timeoutSelect.value = "custom";
				timeoutCustomInput.value = String(existingDur);
			} else {
				timeoutSelect.value = String(existingDur ?? 60);
				timeoutCustomInput.value = String(existingDur ?? 60);
			}

			const syncTimeoutCustom = () => {
				customDurWrap.hidden = timeoutSelect!.value !== "custom";
			};
			syncTimeoutCustom();
			timeoutSelect.onchange = syncTimeoutCustom;

			timeoutDetails.append(durLabel, timeoutSelect, customDurWrap);
			const syncTimeoutDetails = () => {
				timeoutDetails.hidden = !timeoutCheck!.checked;
			};
			syncTimeoutDetails();
			timeoutCheck.onchange = syncTimeoutDetails;

			timeoutWrap.append(timeoutLabel, timeoutDetails);
			actionsFieldset.append(timeoutWrap);
		} else if (existingTimeout) {
			const note = document.createElement("p");
			note.classList.add("automodHelp");
			note.textContent = I18n.automod.actionTimeoutPreservedNote();
			actionsFieldset.append(note);
		}

		form.append(actionsFieldset);

		// 5. Exemptions (roles & channels)
		const exemptFieldset = document.createElement("fieldset");
		exemptFieldset.classList.add("automodFieldset");
		const exemptLegend = document.createElement("legend");
		exemptLegend.textContent = I18n.automod.exemptionsHeading();
		exemptFieldset.append(exemptLegend);

		const exemptNote = document.createElement("p");
		exemptNote.classList.add("automodHelp");
		exemptNote.textContent = I18n.automod.alwaysExempt();
		exemptFieldset.append(exemptNote);

		const existingRoleIds = new Set(existing?.exempt_roles ?? []);
		const roles = exemptableRoles(guild);
		const knownRoleIds = new Set(roles.map((r) => r.id));
		const preservedUnknownRoleIds = [...existingRoleIds].filter((id) => !knownRoleIds.has(id));
		const roleChecks = new Map<string, HTMLInputElement>();

		const roleSubHeading = document.createElement("p");
		roleSubHeading.classList.add("automodSubLabel");
		roleSubHeading.textContent = I18n.automod.exemptRoles();
		exemptFieldset.append(roleSubHeading);

		if (roles.length) {
			const roleList = document.createElement("div");
			roleList.classList.add("automodCheckList");
			for (const role of roles) {
				const lbl = document.createElement("label");
				lbl.classList.add("automodCheckRow");
				const cb = document.createElement("input");
				cb.type = "checkbox";
				cb.checked = existingRoleIds.has(role.id);
				const span = document.createElement("span");
				span.textContent = role.name;
				lbl.append(cb, span);
				roleList.append(lbl);
				roleChecks.set(role.id, cb);
			}
			exemptFieldset.append(roleList);
		} else {
			const noneP = document.createElement("p");
			noneP.classList.add("automodMuted");
			noneP.textContent = I18n.automod.noExemptRoles();
			exemptFieldset.append(noneP);
		}

		const existingChannelIds = new Set(existing?.exempt_channels ?? []);
		const exemptChannels = exemptableChannels(guild);
		const knownChIds = new Set(exemptChannels.map((c) => c.id));
		const preservedUnknownChannelIds = [...existingChannelIds].filter((id) => !knownChIds.has(id));
		const channelChecks = new Map<string, HTMLInputElement>();

		const chSubHeading = document.createElement("p");
		chSubHeading.classList.add("automodSubLabel");
		chSubHeading.textContent = I18n.automod.exemptChannels();
		exemptFieldset.append(chSubHeading);

		if (exemptChannels.length) {
			const chList = document.createElement("div");
			chList.classList.add("automodCheckList");
			for (const ch of exemptChannels) {
				const lbl = document.createElement("label");
				lbl.classList.add("automodCheckRow");
				const cb = document.createElement("input");
				cb.type = "checkbox";
				cb.checked = existingChannelIds.has(ch.id);
				const span = document.createElement("span");
				span.textContent = ch.type === 4 ? ch.name : `#${ch.name}`;
				lbl.append(cb, span);
				chList.append(lbl);
				channelChecks.set(ch.id, cb);
			}
			exemptFieldset.append(chList);
		} else {
			const noneP = document.createElement("p");
			noneP.classList.add("automodMuted");
			noneP.textContent = I18n.automod.noExemptChannels();
			exemptFieldset.append(noneP);
		}

		form.append(exemptFieldset);

		// 6. Save / Cancel buttons
		const footer = document.createElement("div");
		footer.classList.add("automodEditorFooter");

		const saveBtn = document.createElement("button");
		saveBtn.type = "submit";
		saveBtn.classList.add("automodBtn", "automodBtnPrimary");
		saveBtn.textContent = I18n.automod.saveRule();
		saveBtn.disabled = isEdit && toggling.has(state.rule.id);

		const cancelBtn = document.createElement("button");
		cancelBtn.type = "button";
		cancelBtn.classList.add("automodBtn");
		cancelBtn.textContent = I18n.automod.cancel();
		cancelBtn.onclick = closeEditor;

		footer.append(saveBtn, cancelBtn);
		form.append(footer);

		let saving = false;
		editorToggleSettled = isEdit
			? (ruleId, err) => {
					if (ruleId !== state.rule.id) return;
					if (!saving) saveBtn.disabled = false;
					if (err) showFormError(err);
				}
			: null;
		form.onsubmit = async (ev) => {
			ev.preventDefault();
			if (saving || (isEdit && toggling.has(state.rule.id))) return;
			showFormError(null);
			setAlertChannelError(null);

			const name = nameInput.value.trim();
			if (!name) {
				showFormError(I18n.automod.errNameRequired());
				nameInput.focus();
				return;
			}

			// Trigger metadata validation
			let triggerMetadata: automodTriggerMetadataJson;
			if (triggerType === AUTOMOD_TRIGGER_KEYWORD) {
				const keywords = parseKeywordLines(keywordArea!.value);
				const kwErr = validateKeywordList(keywords, MAX_KEYWORD_FILTER, I18n.automod.typeKeyword());
				if (kwErr) {
					showFormError(kwErr);
					keywordArea!.focus();
					return;
				}
				const allowList = parseKeywordLines(allowArea!.value);
				const allowErr = validateKeywordList(
					allowList,
					MAX_ALLOW_LIST,
					I18n.automod.allowListLabel(),
				);
				if (allowErr) {
					showFormError(allowErr);
					allowArea!.focus();
					return;
				}
				triggerMetadata = {
					keyword_filter: keywords,
					allow_list: allowList,
				};
			} else {
				const rawLimit = mentionInput!.value.trim();
				const limit = Number(rawLimit);
				if (
					!rawLimit ||
					!Number.isInteger(limit) ||
					limit < MIN_MENTION_LIMIT ||
					limit > MAX_MENTION_LIMIT
				) {
					showFormError(
						I18n.automod.errMentionLimitRange(String(MIN_MENTION_LIMIT), String(MAX_MENTION_LIMIT)),
					);
					mentionInput!.focus();
					return;
				}
				// Contract: mention_raid_protection_enabled may only be false, so leave it out.
				triggerMetadata = {mention_total_limit: limit};
			}

			// Actions validation (1..3, each type once)
			const actions: automodActionJson[] = [];
			if (blockCheck.checked) {
				const customMsg = customInput.value.trim();
				// Measured in UTF-16 code units, matching HTML input maxlength and JS string length.
				if (customMsg.length > MAX_CUSTOM_MESSAGE_LENGTH) {
					showFormError(I18n.automod.errCustomMessageTooLong(String(MAX_CUSTOM_MESSAGE_LENGTH)));
					customInput.focus();
					return;
				}
				actions.push(
					customMsg
						? {type: AUTOMOD_ACTION_BLOCK, metadata: {custom_message: customMsg}}
						: {type: AUTOMOD_ACTION_BLOCK},
				);
			}
			if (alertCheck.checked) {
				const chId = alertSelect.value;
				if (!chId) {
					const msg = alertChannelIsMissing
						? I18n.automod.actionAlertChannelDeletedError()
						: I18n.automod.actionAlertChannelMissing();
					setAlertChannelError(msg);
					showFormError(msg);
					alertSelect.focus();
					return;
				}
				actions.push({type: AUTOMOD_ACTION_ALERT, metadata: {channel_id: chId}});
			}
			if (allowTimeoutControl && timeoutCheck?.checked) {
				const rawDur =
					timeoutSelect!.value === "custom"
						? timeoutCustomInput!.value.trim()
						: timeoutSelect!.value;
				const dur = Number(rawDur);
				if (
					!rawDur ||
					!Number.isInteger(dur) ||
					dur < MIN_TIMEOUT_SECONDS ||
					dur > MAX_TIMEOUT_SECONDS
				) {
					showFormError(
						I18n.automod.errTimeoutRange(String(MIN_TIMEOUT_SECONDS), String(MAX_TIMEOUT_SECONDS)),
					);
					(timeoutSelect!.value === "custom" ? timeoutCustomInput : timeoutSelect)!.focus();
					return;
				}
				actions.push({type: AUTOMOD_ACTION_TIMEOUT, metadata: {duration_seconds: dur}});
			} else if (!allowTimeoutControl && existingTimeout) {
				actions.push(existingTimeout);
			}

			if (actions.length === 0) {
				showFormError(I18n.automod.actionsRequired());
				blockCheck.focus();
				return;
			}

			const exemptRoles = [
				...preservedUnknownRoleIds,
				...[...roleChecks.entries()].filter(([, cb]) => cb.checked).map(([id]) => id),
			];
			const exemptChs = [
				...preservedUnknownChannelIds,
				...[...channelChecks.entries()].filter(([, cb]) => cb.checked).map(([id]) => id),
			];

			const body: Record<string, unknown> = {
				name,
				event_type: AUTOMOD_EVENT_MESSAGE_SEND,
				trigger_metadata: triggerMetadata,
				actions,
				enabled: enabledCheck.checked,
				exempt_roles: exemptRoles,
				exempt_channels: exemptChs,
			};
			if (!isEdit) {
				body.trigger_type = triggerType;
			}

			saving = true;
			saveBtn.disabled = true;
			saveBtn.textContent = I18n.automod.saving();

			const targetUrl = isEdit ? `${rulesUrl}/${state.rule.id}` : rulesUrl;
			const res = await apiFetch(targetUrl, {
				method: isEdit ? "PATCH" : "POST",
				headers: guild.headers,
				body: JSON.stringify(body),
			}).catch(() => undefined);

			saving = false;
			saveBtn.disabled = false;
			saveBtn.textContent = I18n.automod.saveRule();

			if (!res?.ok) {
				const errJson = res
					? await res
							.clone()
							.json()
							.catch(() => null)
					: null;
				if (res && isMissingPermissionsError(errJson, res.status)) {
					showFormError(I18n.automod.errModerateMembers());
					return;
				}
				if (res?.status === 400 && isDeletedAlertChannelError(errJson)) {
					const msg = I18n.automod.actionAlertChannelDeletedError();
					alertCheck.checked = true;
					syncAlertDetails();
					setAlertChannelError(msg);
					showFormError(msg);
					alertSelect.focus();
					return;
				}
				showFormError(serverReason(errJson) ?? (await refusalText(res)));
				return;
			}

			const saved = (await res.json().catch(() => null)) as automodRuleJson | null;
			if (saved && typeof saved.id === "string") {
				const normalized = normalizeRule(saved);
				if (isEdit) {
					rules = rules.map((r) => (r.id === state.rule.id ? normalized : r));
				} else {
					rules = [...rules, normalized];
				}
			} else {
				editor = null;
				void loadRules();
				return;
			}

			const savedId = saved.id;
			editor = null;
			bannerError = null;
			render();
			restoreFocusAfterClose(isEdit ? {kind: "rule", id: savedId} : returnTarget);
		};

		root.append(form);
		if (root.isConnected) nameInput.focus();
	};

	const render = (opts?: {focusToggleRuleId?: string}) => {
		root.innerHTML = "";
		if (editor) {
			renderEditor(editor);
		} else {
			editorEnabledSync = null;
			editorToggleSettled = null;
			renderList(opts);
		}
	};

	if (autoLoad) {
		void loadRules();
	} else {
		render();
	}
	return {
		root,
		onShow() {
			if (!editor) void loadRules();
		},
	};
}

/** Builds and immediately loads the AutoMod settings DOM (used directly by unit tests). */
export function makeAutomodSettings(guild: Guild): HTMLElement {
	return createAutomodSettings(guild, {autoLoad: true}).root;
}

/** Mounts the AutoMod settings page onto a Moderation settings pane, fetching lazily when
 * that section is rendered so opening unrelated Server Settings tabs never hits the API. */
export function mountAutomodSettings(options: Options, guild: Guild): HTMLElement {
	const {root, onShow} = createAutomodSettings(guild, {autoLoad: false});
	options.addHTMLArea(root);
	options.addRenderListener(onShow);
	return root;
}
