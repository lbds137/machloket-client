import {apiFetch} from "./apiFetch.js";

export const INSTANCE_FEATURE_KEYS = [
	"voice_enabled",
	"voice_screenShare_enabled",
	"guild_widget_enabled",
	"guild_discovery_enabled",
	"templates_enabled",
	"oauth2_enabled",
	"guild_vanityUrl_enabled",
	"user_avatarDecorations_enabled",
	"security_statsWorldReadable",
] as const;

export type InstanceFeatureKey = (typeof INSTANCE_FEATURE_KEYS)[number];

export type InstanceFeatureFlags = {
	[K in InstanceFeatureKey]?: boolean;
};

export interface InstanceConfig extends InstanceFeatureFlags {
	limits_message_maxCharacters?: number;
	limits_message_maxAttachmentSize?: number;
}

/** Reads the instance's public `/policies/instance/config` block (unauthenticated so operators
 * receive the same flat public projection as regular users). Returns `undefined` when the route
 * is absent, unreachable, or returns a non-object body. */
export async function fetchInstanceConfig(
	api: string,
	signal?: AbortSignal,
): Promise<InstanceConfig | undefined> {
	const res = await apiFetch(api + "/policies/instance/config", {signal}).catch(() => undefined);
	if (!res?.ok) return undefined;
	const json = (await res.json().catch(() => null)) as Record<string, unknown> | null;
	if (!json || typeof json !== "object" || Array.isArray(json)) return undefined;

	const out: InstanceConfig = {};
	for (const key of ["limits_message_maxCharacters", "limits_message_maxAttachmentSize"] as const) {
		const limit = json[key];
		if (Number.isInteger(limit) && (limit as number) > 0) out[key] = limit as number;
	}

	for (const key of INSTANCE_FEATURE_KEYS) {
		const val = json[key];
		if (typeof val === "boolean") {
			out[key] = val;
		}
	}
	return out;
}

/** Whether a feature flag is enabled under `config`. Missing config or omitted flags default to
 * `true` so stock/older Spacebar instances and offline fallbacks keep existing features usable.
 * `voice_screenShare_enabled` additionally requires `voice_enabled`. */
export function isInstanceFeatureEnabled(
	config: InstanceConfig | undefined,
	flag: InstanceFeatureKey,
): boolean {
	if (flag === "voice_screenShare_enabled") {
		return config?.voice_enabled !== false && config?.voice_screenShare_enabled !== false;
	}
	return config?.[flag] !== false;
}
