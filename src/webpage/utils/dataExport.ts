import {I18n} from "../i18n.js";
import {deriveHeaders} from "./accountHeaders.js";
import {API_TIMEOUT_MS, apiFetch} from "./apiFetch.js";
import {errorPaths, nodeMessages, refusalText} from "./refusalText.js";

export type ExportMfaRunner = (
	send: (mfaHeaders: Record<string, string>) => Promise<Response | undefined>,
	onRefused: (message: string) => void,
) => Promise<Response | undefined>;

export interface ExportUserDataOptions {
	password?: string;
	signal?: AbortSignal;
	withMfa?: ExportMfaRunner;
}

export type ExportUserDataResult =
	| {ok: true}
	| {ok: false; cancelled: true}
	| {ok: false; cancelled?: false; message: string; fieldErrors?: [string, string][]};

export function fallbackExportFilename(userId: string, now: Date = new Date()): string {
	const year = String(now.getFullYear());
	const month = String(now.getMonth() + 1).padStart(2, "0");
	const day = String(now.getDate()).padStart(2, "0");
	return `machloket-export-${userId}-${year}${month}${day}.json`;
}

export function parseExportFilename(
	contentDisposition: string | null | undefined,
	userId: string,
	now: Date = new Date(),
): string {
	if (contentDisposition) {
		const match = /(?:^|;)\s*filename\s*=\s*(?:"([^"]+)"|([^;\s"]+))\s*(?:;|$)/i.exec(
			contentDisposition,
		);
		const raw = (match?.[1] ?? match?.[2])?.trim();
		if (raw) return raw;
	}
	return fallbackExportFilename(userId, now);
}

function buildPostHeaders(headers: HeadersInit, mfaHeaders: Record<string, string>): HeadersInit {
	if (typeof headers === "object" && !(headers instanceof Headers) && !Array.isArray(headers)) {
		return deriveHeaders(headers as Record<string, string>, {
			json: false,
			extra: {"Content-type": "application/json; charset=UTF-8", ...mfaHeaders},
		});
	}
	const copy = new Headers(headers);
	copy.set("Content-Type", "application/json; charset=UTF-8");
	for (const [k, v] of Object.entries(mfaHeaders)) copy.set(k, v);
	return copy;
}

function buildGetHeaders(headers: HeadersInit): HeadersInit {
	if (typeof headers === "object" && !(headers instanceof Headers) && !Array.isArray(headers)) {
		return deriveHeaders(headers as Record<string, string>, {json: false}) as HeadersInit;
	}
	const copy = new Headers(headers);
	copy.delete("content-type");
	return copy;
}

export async function exportUserData(
	api: string,
	headers: HeadersInit,
	userId: string,
	opts?: ExportUserDataOptions,
): Promise<ExportUserDataResult> {
	if (opts?.signal?.aborted) return {ok: false, cancelled: true};
	const url = api.replace(/\/+$/, "") + "/users/@me/export";
	const body = opts?.password ? JSON.stringify({password: opts.password}) : "{}";
	// Headers-only budget: the server streams the opening JSON and metadata before querying the
	// DB, so HTTP 200 headers flush immediately; 30 s guards only an unresponsive server while the
	// cleared timer lets a large export blob finish streaming after headers arrive.
	const sendPost = (mfaHeaders: Record<string, string>) =>
		apiFetch(url, {
			method: "POST",
			headers: buildPostHeaders(headers, mfaHeaders),
			body,
			timeoutMs: 0,
			headersTimeoutMs: API_TIMEOUT_MS,
			signal: opts?.signal,
		}).catch(() => undefined);

	// Cast prevents TypeScript from narrowing to `null` across the `withMfa` callback closure.
	let mfaRefused = null as string | null;
	let res = opts?.withMfa
		? await opts.withMfa(sendPost, (m) => {
				mfaRefused = m;
			})
		: await sendPost({});
	if (opts?.signal?.aborted) return {ok: false, cancelled: true};

	// Compatibility fallback for older servers that only serve GET /users/@me/export (note: GET
	// skips password verification because it carries no body). A 404 carrying a numeric Spacebar
	// error code is a real API error rather than an unmapped route, so do not fall back on it.
	let fallbackToGet = res?.status === 405;
	if (res?.status === 404) {
		const err404 = (await res
			.clone()
			.json()
			.catch(() => null)) as {code?: unknown} | null;
		if (opts?.signal?.aborted) return {ok: false, cancelled: true};
		fallbackToGet = typeof err404?.code !== "number";
	}
	if (fallbackToGet) {
		res = await apiFetch(url, {
			method: "GET",
			headers: buildGetHeaders(headers),
			timeoutMs: 0,
			headersTimeoutMs: API_TIMEOUT_MS,
			signal: opts?.signal,
		}).catch(() => undefined);
		if (opts?.signal?.aborted) return {ok: false, cancelled: true};
	}

	if (!res?.ok) {
		const errBody = res
			? await res
					.clone()
					.json()
					.catch(() => null)
			: null;
		if (mfaRefused !== null && (errBody as {code?: unknown} | null)?.code === 60003) {
			return {ok: false, message: I18n.localuser.exportFailed(mfaRefused)};
		}
		if (res?.status === 400 && errBody && typeof errBody === "object" && "errors" in errBody) {
			const fieldErrors: [string, string][] = [];
			for (const [path, node] of errorPaths((errBody as {errors?: unknown}).errors)) {
				if (!path) continue;
				const msg = nodeMessages(node)[0];
				if (typeof msg === "string" && msg) fieldErrors.push([path, msg]);
			}
			if (fieldErrors.length > 0) {
				return {
					ok: false,
					fieldErrors,
					message: I18n.localuser.exportFailed(fieldErrors.map(([, m]) => m).join(" ")),
				};
			}
		}
		return {ok: false, message: I18n.localuser.exportFailed(await refusalText(res))};
	}

	const blob = await res.blob().catch(() => null);
	if (opts?.signal?.aborted) return {ok: false, cancelled: true};
	if (!blob) {
		return {ok: false, message: I18n.localuser.exportFailed(await refusalText(undefined))};
	}
	const filename = parseExportFilename(res.headers.get("content-disposition"), userId);
	const blobUrl = URL.createObjectURL(blob);
	const a = document.createElement("a");
	a.href = blobUrl;
	a.download = filename;
	a.click();
	setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000);
	return {ok: true};
}
