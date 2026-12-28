// The client's Content-Security-Policy: one source for the deployed `_headers` file (vite.config.js,
// generateBuildFiles) and for the preview server the e2e tier drives, so the tests run under the
// policy that ships. Node-safe: vite.config.js imports this module, so it touches no DOM.
//
// What it buys, and what it doesn't:
// - script-src 'self' with no 'unsafe-inline' or 'unsafe-eval' is the point: injected markup can't
//   run script, and nothing in the bundle needs eval (the build refuses an inline <script> and a
//   Function/eval call in the emitted code). The only other script hosts are hCaptcha's
//   (HCAPTCHA_HOSTS), which the client trusts whenever an instance asks for a captcha.
// - Trusted Types: the only HTML the client writes through a string sink is "" (clearing an
//   element); the default policy (utils/trustedTypes.ts) passes exactly that, same-origin script
//   URLs, and HTTPS hCaptcha script URLs (isHcaptchaOrigin), and refuses the rest.
// - connect-src, img-src and media-src are scheme-wide on purpose: the instances are the user's
//   choice (any host, and a LAN instance is plain http), so this policy does NOT limit where a
//   script that is already running could send data. Its job is stopping that script from running.
//   Because connect-src, img-src and media-src already permit https:, hCaptcha's API requests
//   and direct browser KLIPY requests (`api.klipy.com` plus `static.klipy.com`,
//   `static1.klipy.com`, `static2.klipy.com`) are covered without repeating those hosts there.
// - style-src keeps 'unsafe-inline' (each page has a small inline <style>, theme sheets are
//   injected as <style> elements, and markup carries style attributes) plus HCAPTCHA_HOSTS for
//   hCaptcha's challenge stylesheets. Style injection can't run script.

// Must be a plain DNS hostname (dots only are escaped below in HCAPTCHA_SUBDOMAIN_RE).
const HCAPTCHA_APEX = "hcaptcha.com";

/** The third-party hosts the client allows for hCaptcha when an instance asks for a captcha at
 * login or registration (settings.ts, Captcha): apex and subdomains over HTTPS only. */
export const HCAPTCHA_HOSTS = [`https://${HCAPTCHA_APEX}`, `https://*.${HCAPTCHA_APEX}`] as const;

const HCAPTCHA_SUBDOMAIN_RE = new RegExp(
	`^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*\\.${HCAPTCHA_APEX.replaceAll(".", "\\.")}$`,
);

/** True when `target` is an HTTPS URL (default port, no credentials) on `HCAPTCHA_APEX` or one of
 * its subdomains, matching `HCAPTCHA_HOSTS` in the CSP. */
export function isHcaptchaOrigin(target: URL): boolean {
	if (target.protocol !== "https:") return false;
	if (target.port !== "" || target.username !== "" || target.password !== "") return false;
	return target.hostname === HCAPTCHA_APEX || HCAPTCHA_SUBDOMAIN_RE.test(target.hostname);
}

export const CSP_DIRECTIVES: readonly (readonly [string, ...string[]])[] = [
	["default-src", "'self'"],
	["script-src", "'self'", ...HCAPTCHA_HOSTS],
	["style-src", "'self'", "'unsafe-inline'", ...HCAPTCHA_HOSTS],
	["img-src", "'self'", "https:", "http:", "data:", "blob:"],
	["media-src", "'self'", "https:", "http:", "data:", "blob:"],
	["font-src", "'self'"],
	// data: and blob: for the client's own URLs: an audio file's preview reads the blob: URL of
	// the user's file (media.ts), and saved notification sounds are data: URLs.
	["connect-src", "'self'", "https:", "wss:", "http:", "ws:", "data:", "blob:"],
	// The video embed's player (embed.ts, youtubeEmbedSrc): exactly the hosts it accepts; and the
	// captcha's challenge.
	[
		"frame-src",
		...HCAPTCHA_HOSTS,
		"https://youtube.com",
		"https://www.youtube.com",
		"https://youtube-nocookie.com",
		"https://www.youtube-nocookie.com",
	],
	["worker-src", "'self'"],
	["manifest-src", "'self'"],
	["object-src", "'none'"],
	["base-uri", "'none'"],
	["form-action", "'none'"],
	["frame-ancestors", "'none'"],
	["require-trusted-types-for", "'script'"],
	["trusted-types", "default"],
];

export const CONTENT_SECURITY_POLICY = CSP_DIRECTIVES.map((directive) => directive.join(" ")).join(
	"; ",
);

/** Security headers shipped on every static host (Cloudflare Pages `_headers`, Caddy, Vite preview). */
export const SECURITY_HEADERS: readonly (readonly [string, string])[] = [
	["Content-Security-Policy", CONTENT_SECURITY_POLICY],
	["X-Content-Type-Options", "nosniff"],
	["Referrer-Policy", "strict-origin-when-cross-origin"],
];

/** The Cloudflare Pages `_headers` file: the security headers on every path (pages, workers, assets). */
export function pagesHeadersFile(): string {
	const lines = SECURITY_HEADERS.map(([name, value]) => `  ${name}: ${value}`);
	return `/*\n${lines.join("\n")}\n`;
}

/** The Caddy header snippet imported by `Caddyfile` (Railway / Docker deploys): keeps Caddy's
 * CSP and security headers in lockstep with `SECURITY_HEADERS`, plus HSTS and `-Server`. The
 * import names the requests the CSP is for (`*` for all), because the server's own pages
 * (serverPages.ts) carry their own; the other headers go on every response. */
export function caddyHeadersFile(): string {
	const line = ([name, value]: readonly [string, string]) => {
		if (/[\s"\\\r\n]/.test(name) || /["\\\r\n]/.test(value)) {
			throw new Error(`Unsafe Caddy header entry: ${name}`);
		}
		return `\t${name} "${value}"`;
	};
	const lines = [
		...SECURITY_HEADERS.filter(([name]) => name !== "Content-Security-Policy").map(line),
		line(["Strict-Transport-Security", "max-age=31536000"]),
		"\t-Server",
	];
	const csp = line(["Content-Security-Policy", CONTENT_SECURITY_POLICY]);
	return `header {args[0]} {\n${csp}\n}\nheader {\n${lines.join("\n")}\n}\n`;
}
