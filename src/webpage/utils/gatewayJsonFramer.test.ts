import {describe, expect, it} from "vitest";
import {createGatewayJsonFramer} from "./gatewayJsonFramer";

describe("createGatewayJsonFramer", () => {
	it("frames a single object and coalesced objects in one chunk", () => {
		const framer = createGatewayJsonFramer();
		expect(framer.push('{"a":1}')).toEqual(['{"a":1}']);
		expect(framer.push('  {"op":0} \n\t {"op":11}')).toEqual(['{"op":0}', '{"op":11}']);
	});

	it("skips leading non-{ garbage before an object", () => {
		const framer = createGatewayJsonFramer();
		expect(framer.push("junk-without-braces")).toEqual([]);
		expect(framer.push('garbage{"ok":true}more')).toEqual(['{"ok":true}']);
		expect(framer.push('{"next":1}')).toEqual(['{"next":1}']);
	});

	it("handles objects split mid-key, mid-string escapes, and mid-nested-braces", () => {
		const framer = createGatewayJsonFramer();
		const full = '{"msg":"quote:\\" slash:\\\\ brace:}","nested":{"x":[1,2]}}';
		const out: string[] = [];
		for (let i = 0; i < full.length; i += 3) {
			out.push(...framer.push(full.slice(i, i + 3)));
		}
		expect(out).toEqual([full]);
		expect(JSON.parse(out[0])).toEqual({
			msg: 'quote:" slash:\\ brace:}',
			nested: {x: [1, 2]},
		});
	});

	it("keeps escaped backslash right before closing quote at a chunk boundary intact", () => {
		const framer = createGatewayJsonFramer();
		expect(framer.push('{"p":"a\\\\')).toEqual([]);
		expect(framer.push('","b":2}')).toEqual(['{"p":"a\\\\","b":2}']);
		expect(JSON.parse('{"p":"a\\\\","b":2}')).toEqual({p: "a\\", b: 2});
	});

	it("handles a large object split across 200 chunks cleanly", () => {
		const framer = createGatewayJsonFramer();
		const parts = Array.from({length: 200}, (_, i) => `"k${i}":"v${i}"`);
		const expected = `{${parts.join(",")}}`;
		const out: string[] = [];
		for (let i = 0; i < parts.length; i++) {
			const prefix = i === 0 ? "{" : ",";
			const suffix = i === parts.length - 1 ? "}" : "";
			out.push(...framer.push(prefix + parts[i] + suffix));
		}
		expect(out).toEqual([expected]);
	});
});
