import {expect} from "@playwright/test";
import {ContractCheck, emptyLog, type Verdict} from "./contract";
import {authedTest, openMockChannel, test} from "./fixtures";

// The sorting behind MACHLOKET_SERVER_CONTRACT, against made-up verdicts: the real checker
// stays in the server's repository, so these are what CI can run.

const checkOf = (verdict: Verdict, known: string[] = []) =>
	new ContractCheck({rest: () => verdict, event: () => verdict}, known);
const problems = (...lines: string[]): Verdict => ({checked: true, problems: lines});

test("a wrong type and an unknown field are wrong; a field left out is only missing", () => {
	const log = emptyLog();
	checkOf(
		problems(
			"/name must be string",
			"(body) must NOT have additional properties: colour",
			"(body) must have required property 'owner'",
		),
	).rest(log, "GET", "/api/v9/pets/1200000000000000100", 200, {});
	expect(log).toEqual({
		wrong: [
			"GET /api/v9/pets/:id 200: /name must be string",
			"GET /api/v9/pets/:id 200: (body) must NOT have additional properties: colour",
		],
		missing: ["GET /api/v9/pets/:id 200: (body) must have required property 'owner'"],
		checked: ["GET /api/v9/pets/:id 200"],
		unchecked: [],
	});
});

test("a rule the real server breaks is excused for that field in any answer", () => {
	const log = emptyLog();
	const known = [
		"event PET_ADD: /avatar must be string",
		"GET /pets 200: /# must NOT have additional properties: colour",
	];
	checkOf(
		problems(
			"/pets/#/avatar must be string",
			"(body) must NOT have additional properties: colour",
			// The same field breaking another rule, and another field breaking the same one.
			"/pets/#/avatar must be null",
			"/pets/#/banner must be string",
		),
		known,
	).event(log, "PET_LIST", {});
	expect(log.wrong).toEqual([
		"event PET_LIST: /pets/#/avatar must be null",
		"event PET_LIST: /pets/#/banner must be string",
	]);
});

test("a union nothing matched is told by its branches' own faults", () => {
	const log = emptyLog();
	checkOf(problems("/owner must be null", "/owner must match a schema in anyOf")).event(
		log,
		"PET_ADD",
		{},
	);
	expect(log.wrong).toEqual(["event PET_ADD: /owner must be null"]);
});

test("a thin object where null was the other choice is only missing fields", () => {
	const log = emptyLog();
	checkOf(
		problems(
			"/owner must have required property 'age'",
			"/owner must be null",
			"/owner must match a schema in anyOf",
			"/vet/name must be string",
			"/vet must be null",
			"/vet must match a schema in anyOf",
			// Another field's fault explains nothing here.
			"/vetted must be string",
			"/home must be null",
			"/home must match a schema in anyOf",
		),
	).event(log, "PET_ADD", {});
	expect(log.missing).toEqual(["event PET_ADD: /owner must have required property 'age'"]);
	expect(log.wrong).toEqual([
		"event PET_ADD: /vet/name must be string",
		"event PET_ADD: /vetted must be string",
		"event PET_ADD: /home must be null",
	]);
});

test("what the schemas don't cover is reported as unchecked, not as a pass", () => {
	const log = emptyLog();
	checkOf({checked: false, why: "no such event"}).event(log, "CAR_ADD", {});
	expect(log).toEqual({...emptyLog(), unchecked: ["event CAR_ADD (no such event)"]});
});

test("the log keeps one line per distinct problem", () => {
	const log = emptyLog();
	const check = checkOf(problems("/name must be string"));
	for (let i = 0; i < 2; i++) check.event(log, "PET_ADD", {});
	expect(log.wrong).toEqual(["event PET_ADD: /name must be string"]);
	expect(log.checked).toEqual(["event PET_ADD"]);
});

test.fail("a wrong answer fails the test that caused it", async ({mockInstance}) => {
	mockInstance.contract.wrong.push("made up");
});

// A green run over nothing would look the same as a green run over everything.
authedTest("with the server's schemas, a boot is really checked", async ({page, mockInstance}) => {
	authedTest.skip(!process.env.MACHLOKET_SERVER_CONTRACT, "MACHLOKET_SERVER_CONTRACT is not set");
	await openMockChannel(page);
	const {checked, missing} = mockInstance.contract;
	console.log(`checked:\n  ${checked.join("\n  ")}`);
	console.log(`left out of the mock:\n  ${missing.join("\n  ") || "none"}`);
	expect(checked).toEqual(
		expect.arrayContaining([
			"event READY",
			"event GUILD_CREATE",
			"GET /api/v9/channels/:id/messages 200",
		]),
	);
});
