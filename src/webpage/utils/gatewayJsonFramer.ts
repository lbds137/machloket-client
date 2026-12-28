export interface GatewayJsonFramer {
	push(chunk: string): string[];
}

/**
 * Incrementally frames balanced top-level JSON objects from a stream of decoded gateway chunks.
 * Consecutive zlib-stream flushes can coalesce into `{...}{...}` in one chunk while `handleEvent`
 * awaits, or split mid-string/mid-object across many chunks. Scanning only each incoming chunk
 * and joining buffered segments on frame close avoids both quadratic rescanning and repeated
 * string flattening on large split payloads like `READY`.
 */
export function createGatewayJsonFramer(): GatewayJsonFramer {
	let parts: string[] = [];
	let depth = 0;
	let inStr = false;
	let esc = false;

	return {
		push(chunk: string): string[] {
			if (!chunk) return [];
			const frames: string[] = [];
			let pos = 0;

			while (pos < chunk.length) {
				if (depth === 0) {
					const start = chunk.indexOf("{", pos);
					if (start === -1) break;
					pos = start + 1;
					depth = 1;
					inStr = false;
					esc = false;
					const openStart = start;
					let end = -1;
					for (; pos < chunk.length; pos++) {
						const ch = chunk[pos];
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
								end = pos + 1;
								pos = end;
								break;
							}
						}
					}
					if (end !== -1) {
						frames.push(chunk.slice(openStart, end));
					} else {
						parts.push(chunk.slice(openStart));
					}
					continue;
				}

				const segStart = pos;
				let end = -1;
				for (; pos < chunk.length; pos++) {
					const ch = chunk[pos];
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
							end = pos + 1;
							pos = end;
							break;
						}
					}
				}
				if (end !== -1) {
					parts.push(chunk.slice(segStart, end));
					frames.push(parts.join(""));
					parts = [];
				} else {
					parts.push(chunk.slice(segStart));
				}
			}

			return frames;
		},
	};
}
