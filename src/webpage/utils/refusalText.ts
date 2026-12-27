import {I18n} from "../i18n.js";

// Kept apart from showRefusal (which needs the settings UI) so standalone pages can use it.

/** The reasons in an invalid form's (50035) `errors`, at any depth, e.g. a bio that's too long. */
export function formErrors(errors: unknown): string[] {
	return errorPaths(errors).flatMap(([, node]) => nodeMessages(node));
}

/** An error node in an invalid form's `errors`. */
type ErrorNode = {_errors: {message?: string}[]};

/** No real form nests this deep, and the instance decides what's in the body. */
const MAX_ERROR_DEPTH = 32;

/** A node's own reasons, skipping anything malformed in its list. */
export function nodeMessages(node: ErrorNode): string[] {
	return node._errors.map((e) => e?.message).filter((m) => typeof m === "string");
}

/** Every `[dotted path, error node]` in an invalid form's `errors`, flat keys and nested objects
 * alike: `{"a.b": node}` and `{a: {b: node}}` both read `a.b`, and the root, `{"": node}` or the
 * object's own `_errors`, reads as the empty path. */
export function errorPaths(errors: unknown): [string, ErrorNode][] {
	const out: [string, ErrorNode][] = [];
	const walk = (node: unknown, path: string, depth: number) => {
		if (!node || typeof node !== "object" || depth > MAX_ERROR_DEPTH) return;
		if (Array.isArray((node as Partial<ErrorNode>)._errors)) out.push([path, node as ErrorNode]);
		for (const [key, value] of Object.entries(node)) {
			if (key !== "_errors") walk(value, path ? path + "." + key : key, depth + 1);
		}
	};
	walk(errors, "", 0);
	return out;
}

/** The field the validator says doesn't belong, when it names one. Read from `_ajvErrors`, beside
 * `errors` in an invalid form's body: `errors` only has the validator's generic message. */
export function rejectedProperty(ajvErrors: unknown): string | undefined {
	if (!Array.isArray(ajvErrors)) return undefined;
	for (const error of ajvErrors) {
		const name: unknown = error?.params?.additionalProperty;
		if (name && typeof name === "string") return name;
	}
	return undefined;
}

/** Clamps a server's verification_level to the 0..3 levels Machloket offers (an old stored 4 acts
 * as 3; phone verification is never offered). */
export function normalizeVerificationLevel(level: unknown): 0 | 1 | 2 | 3 {
	if (typeof level !== "number" || !Number.isFinite(level) || level <= 0) return 0;
	if (level >= 3) return 3;
	return Math.trunc(level) as 0 | 1 | 2 | 3;
}

/** Whether a server JSON error body is a 50009 verification-level refusal. */
export function isVerificationRefusal(body: unknown): boolean {
	return (body as {code?: unknown} | null)?.code === 50009;
}

/** Whether a server JSON error body is an AutoMod block refusal (200000 message/edit, 200001
 * thread title). */
export function isAutomodRefusal(body: unknown): boolean {
	const code = (body as {code?: unknown} | null)?.code;
	return code === 200000 || code === 200001;
}

/** Plain text for an AutoMod refusal: the rule's own custom `message` as it is when present, else
 * a plain fallback. Callers render this as text (`.textContent`), never as HTML. */
export function automodRefusalText(body: unknown): string {
	const json = body as {code?: unknown; message?: unknown} | null;
	if (typeof json?.message === "string" && json.message.trim().length > 0) {
		return json.message;
	}
	return json?.code === 200001 ? I18n.automod.blockedThreadTitle() : I18n.automod.blockedMessage();
}

/** Plain-word explanation for 403 code 50009, naming what this server asks for when its level is
 * known instead of repeating the server's technical message. */
export function verificationRefusalText(verificationLevel?: unknown): string {
	switch (normalizeVerificationLevel(verificationLevel)) {
		case 1:
			return I18n.guild.verificationBlocked1();
		case 2:
			return I18n.guild.verificationBlocked2();
		case 3:
			return I18n.guild.verificationBlocked3();
		default:
			return I18n.guild.verificationBlockedGeneric();
	}
}

export type RefusalContext = {verificationLevel?: unknown};

/** The server's own reason in a JSON error body: a plain-word verification message for 50009,
 * the rule's plain custom message for AutoMod 200000/200001, the 50035 field errors joined by a
 * space, else a string `message`, else null. */
export function serverReason(body: unknown, opts?: RefusalContext): string | null {
	const json = body as {code?: unknown; message?: unknown; errors?: unknown} | null;
	if (isVerificationRefusal(json)) return verificationRefusalText(opts?.verificationLevel);
	if (isAutomodRefusal(json)) return automodRefusalText(json);
	const fields = json?.code === 50035 ? formErrors(json.errors) : [];
	if (fields.length) return fields.join(" ");
	return typeof json?.message === "string" ? json.message : null;
}

/** The line saying a request was refused, or never answered, with the server's reason when it
 * gave one: what an invalid form got wrong, else its message. For 50009 and AutoMod 200000/200001,
 * returns the plain sentence directly rather than wrapping it in a retry prompt. */
export async function refusalText(res: Response | undefined, opts?: RefusalContext) {
	const body = res ? await res.json().catch(() => null) : null;
	if (isVerificationRefusal(body)) return verificationRefusalText(opts?.verificationLevel);
	if (isAutomodRefusal(body)) return automodRefusalText(body);
	const why = serverReason(body, opts) ?? (res ? "HTTP " + res.status : "offline");
	return I18n.requestFailed(why);
}
