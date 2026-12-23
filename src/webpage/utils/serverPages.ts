// Pages the API server writes and the client's own address passes on (the terms link points
// at /rules here). Exact paths: nothing below or beside them is the server's.
export const SERVER_PAGE_PATHS: readonly string[] = ["/rules", "/privacy"];

/** The Caddy snippet the `Caddyfile` imports for `SERVER_PAGE_PATHS`: hands them to the server
 * at `serverUrl`. Only a page with its own policy (or "unchanged") comes back as is, since ours
 * stays off these paths: the server's 404 (a page not published yet) shows as the client's 404
 * page, and anything else, such as a hosting provider's error page, is a 502. A build that names
 * no server gets no routes, and both paths are ordinary 404s. The snippet also defines
 * `@clientPages`, the requests the client's own policy is for. */
export function caddyServerPagesFile(serverUrl: string | undefined): string {
	if (!serverUrl) {
		return `# This build names no server (MACHLOKET_DEFAULT_INSTANCE_URL).
@clientPages path *
`;
	}
	// The server answers these at its root, and Caddy takes no path in an upstream.
	const {origin} = new URL(serverUrl);
	if (/[{}]/.test(origin)) throw new Error(`Unsafe Caddy upstream: ${origin}`);
	// path_regexp because Caddy's path matcher ignores case. The marker header ends the loop of a
	// server address that leads back to this Caddy.
	const paths = `path_regexp ^(${SERVER_PAGE_PATHS.join("|")})$`;
	return `@clientPages not ${paths}
@serverPages {
	method GET HEAD
	${paths}
	header !X-Machloket-Server-Page
}
handle @serverPages {
	reverse_proxy ${origin} {
		transport http {
			response_header_timeout 10s
		}
		header_up Host {upstream_hostport}
		header_up X-Machloket-Server-Page 1
		header_up -Cookie
		header_up -Authorization
		header_down -Set-Cookie
		@page {
			status 200
			header Content-Security-Policy *
		}
		handle_response @page {
			copy_response
		}
		@unchanged status 304
		handle_response @unchanged {
			copy_response
		}
		@unpublished status 404
		handle_response @unpublished {
			error 404
		}
		handle_response {
			error 502
		}
	}
}
`;
}
