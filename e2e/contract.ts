import {readFileSync} from "node:fs";
import {pathToFileURL} from "node:url";

// Holds what the mock answers against the schemas the server generates, so a mock that claims
// something the server never sends fails here instead of passing a spec. Opt-in: the server
// repository is private, so MACHLOKET_SERVER_CONTRACT names the contract harness file of a
// server checkout, and without it (CI included) nothing is checked. Never commit a path into
// that checkout, or a copy of its files.

/** The checker's word on one answer; unchecked when no schema covers it. A problem reads
 * `/path/to/field must be string`, with list positions as `#` and ids as `:id`. */
export type Verdict = {checked: true; problems: string[]} | {checked: false; why: string};

/** The checker the server's harness builds. */
export interface ServerSchemas {
	rest(method: string, pathname: string, status: number, body: unknown): Verdict;
	event(name: string, data: unknown): Verdict;
}

export interface ContractLog {
	/** A wrong type or an unknown field: the mock claims what the server never sends. */
	wrong: string[];
	/** Fields the mock leaves out. Its fixtures are thin on purpose, so these never fail. */
	missing: string[];
	checked: string[];
	/** Answers no schema covers, each with the reason. */
	unchecked: string[];
}

export const emptyLog = (): ContractLog => ({wrong: [], missing: [], checked: [], unchecked: []});

/** A problem without its place: the field's own name and what is wrong with it. */
function ruleOf(problem: string): string {
	const space = problem.indexOf(" ");
	const field = problem
		.slice(0, space)
		.split("/")
		.filter((part) => part && part !== "#" && part !== ":id" && part !== "(body)")
		.pop();
	return `${field ?? ""}${problem.slice(space)}`;
}

const UNION = " must match a schema in anyOf";

/** The problems without a failed union's noise. Every branch of the union lists its own faults, so
 * an object that is only thin is also told it `must be null` where null was the other choice.
 * Between two object shapes the lines don't say whose they are, so there a thin object can be
 * told off for the other shape's rules: fill in what is missing, and only real faults stay. */
function withoutUnionNoise(problems: string[]): string[] {
	const unions = problems.filter((p) => p.endsWith(UNION)).map((p) => p.slice(0, -UNION.length));
	const noise = new Set(unions.map((at) => at + UNION));
	for (const at of unions) {
		const orNull = `${at} must be null`;
		const below = at === "(body)" ? "/" : `${at}/`;
		const explained = problems.some(
			(p) => !noise.has(p) && p !== orNull && (p.startsWith(`${at} `) || p.startsWith(below)),
		);
		if (explained) noise.add(orNull);
	}
	return problems.filter((p) => !noise.has(p));
}

export class ContractCheck {
	private readonly excused: Set<string>;

	/** `known` is the server's list of its own answers' faults, `label: problem` each. A rule the
	 * real server breaks says nothing about the mock, and the server lists it only for the few
	 * answers its test walks, so it is excused wherever that field turns up. */
	constructor(
		private readonly schemas: ServerSchemas,
		known: string[],
	) {
		this.excused = new Set(known.map((line) => ruleOf(line.slice(line.indexOf(": ") + 2))));
	}

	rest(log: ContractLog, method: string, pathname: string, status: number, body: unknown): void {
		const label = `${method} ${pathname.replace(/\d{15,}/g, ":id")} ${status}`;
		this.record(log, label, this.schemas.rest(method, pathname, status, body));
	}

	event(log: ContractLog, name: string, data: unknown): void {
		this.record(log, `event ${name}`, this.schemas.event(name, data));
	}

	private record(log: ContractLog, label: string, verdict: Verdict): void {
		const add = (list: string[], line: string) => {
			if (!list.includes(line)) list.push(line);
		};
		if (!verdict.checked) return add(log.unchecked, `${label} (${verdict.why})`);
		add(log.checked, label);
		for (const problem of withoutUnionNoise(verdict.problems)) {
			if (this.excused.has(ruleOf(problem))) continue;
			const isMissing = problem.includes(" must have required property ");
			add(isMissing ? log.missing : log.wrong, `${label}: ${problem}`);
		}
	}
}

let loaded: Promise<ContractCheck> | undefined;
/** The check against the checkout MACHLOKET_SERVER_CONTRACT names, or undefined when it is
 * unset. A file that is named but can't be loaded throws: a typo must not read as a pass. */
export async function serverContract(): Promise<ContractCheck | undefined> {
	const file = process.env.MACHLOKET_SERVER_CONTRACT;
	if (!file) return undefined;
	loaded ??= (async () => {
		const url = pathToFileURL(file);
		const {loadContract} = (await import(url.href)) as {loadContract(): ServerSchemas};
		const known = readFileSync(new URL("../contract-known-mismatches.json", url), "utf8");
		return new ContractCheck(loadContract(), JSON.parse(known) as string[]);
	})();
	return loaded;
}
