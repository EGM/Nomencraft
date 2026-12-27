import { assertEquals } from "@std/assert";
import {
	describeDuplicate,
	findDuplicateSubmissions,
	parseSampleTime,
} from "./duplicateCheck.ts";
import type { ParsedData } from "./types.ts";

/** @description One job with one sample and one measurement. */
function makeJob(
	jobId: string,
	date: string,
	site = "EFA-2",
	parameter = "Total Suspended Solids",
): ParsedData {
	return {
		job_id: jobId,
		sample_date: date,
		type_code: "S",
		samples: [{
			id: jobId.split("-").slice(1).join("-"),
			site,
			date,
			sampledBy: "Tech 1",
			measurements: [{
				labId: jobId.split("-").slice(1).join("-"),
				site,
				parameter,
				unit: "mg/l",
				value: "1.9",
			}],
		}],
	};
}

Deno.test("duplicateCheck: two TSS jobs 11 minutes apart are flagged", () => {
	const jobs = [
		makeJob("670-106800-1", "12/12/2026 09:49"),
		makeJob("670-106797-1", "12/12/2026 10:00"),
	];
	const hits = findDuplicateSubmissions(jobs);
	assertEquals(hits.length, 1);
	assertEquals(hits[0].minutesApart, 11);
	const line = describeDuplicate(hits[0]);
	assertEquals(line.includes("670-106800-1"), true);
	assertEquals(line.includes("670-106797-1"), true);
	assertEquals(line.includes("11 minutes apart"), true);
});

Deno.test("duplicateCheck: different day, site or parameter is not flagged", () => {
	assertEquals(
		findDuplicateSubmissions([
			makeJob("670-1-1", "12/12/2026 09:49"),
			makeJob("670-2-1", "12/13/2026 09:49"),
		]).length,
		0,
	);
	assertEquals(
		findDuplicateSubmissions([
			makeJob("670-1-1", "12/12/2026 09:49", "EFA-2"),
			makeJob("670-2-1", "12/12/2026 09:50", "EFA-1"),
		]).length,
		0,
	);
	assertEquals(
		findDuplicateSubmissions([
			makeJob("670-1-1", "12/12/2026 09:49", "EFA-2", "BOD"),
			makeJob("670-2-1", "12/12/2026 09:50", "EFA-2", "TSS"),
		]).length,
		0,
	);
});

Deno.test("duplicateCheck: equal site text after normalization is flagged", () => {
	const hits = findDuplicateSubmissions([
		makeJob("670-1-1", "12/12/2026 09:49", "EFA -2"),
		makeJob("670-2-1", "12/12/2026 10:10", "efa-2"),
	]);
	assertEquals(hits.length, 1);
	assertEquals(hits[0].minutesApart, 21);
});

Deno.test("duplicateCheck: reads month/day/year and 24-hour time", () => {
	const time = parseSampleTime("12/12/2026 09:49");
	assertEquals(
		time,
		new Date(2026, 11, 12, 9, 49).getTime(),
	);
	assertEquals(parseSampleTime("not a date"), null);
});
