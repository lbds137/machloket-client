export interface GatewayJsonFramer {
	push(chunk: string): string[];
}

/**
 * Incrementally frames balanced top-level JSON objects from a stream of decoded gateway chunks.
 * Consecutive zlib-stream flushes can coalesce into `{...}{...}` in one chunk while `handleEvent`
 * awaits, or split mid-string/mid-object across many chunks. Keeping scan state across `push()`
 * calls avoids quadratic rescanning of large split payloads like `READY`.
 */
export function createGatewayJsonFramer(): GatewayJsonFramer {
	let buf = "";
	let objStart = -1;
	let scanPos = 0;
	let depth = 0;
	let inStr = false;
	let esc = false;

	return {
		push(chunk: string): string[] {
			if (!chunk) return [];
			buf += chunk;
			const frames: string[] = [];

			while (buf.length) {
				if (objStart === -1) {
					let i = 0;
					while (i < buf.length && buf.charCodeAt(i) <= 32) i++;
					if (i >= buf.length) {
						buf = "";
						break;
					}
					if (buf[i] !== "{") {
						const nextObj = buf.indexOf("{", i);
						if (nextObj === -1) {
							buf = "";
							break;
						}
						buf = buf.slice(nextObj);
						continue;
					}
					if (i > 0) buf = buf.slice(i);
					objStart = 0;
					scanPos = 1;
					depth = 1;
					inStr = false;
					esc = false;
				}

				let end = -1;
				for (let j = scanPos; j < buf.length; j++) {
					const ch = buf[j];
					if (inStr) {
						if (esc) esc = false;
						else if (ch === "\\") esc = true;
						else if (ch === '"') inStr = false;
					} else if (ch === '"') {
						inStr = true;
					} else if (ch === "{") {
						depth++;
					} else if (ch === "}") {
						depth--;
						if (depth === 0) {
							end = j + 1;
							break;
						}
					}
				}

				if (end === -1) {
					scanPos = buf.length;
					break;
				}

				frames.push(buf.slice(objStart, end));
				buf = buf.slice(end);
				objStart = -1;
				scanPos = 0;
			}

			return frames;
		},
	};
}
