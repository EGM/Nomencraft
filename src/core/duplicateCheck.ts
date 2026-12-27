// src/core/duplicateCheck.ts
import type { ParsedData } from "./types.ts";
import { normalizeSite, normalizeText } from "./patternEngine.ts";

/**
 * @description Default time window for the duplicate check. Two measurements
 * of one parameter at one site, in two jobs, sampled within this many minutes
 * of each other are reported as a possible double submission.
 */
export const DUPLICATE_WINDOW_MINUTES = 60;

/** @description One pair of measurements that looks like a double submission. */
export interface DuplicateHit {
	/** Parameter name as written in the first job. */
	parameter: string;
	/** Site as written in the first job. */
	site: string;
	jobA: string;
	jobB: string;
	dateA: string;
	dateB: string;
	/** Time between the two samples, rounded to whole minutes. */
	minutesApart: number;
}

/** @description One measurement with its sample time, ready to compare. */
type Point = {
	jobId: string;
	parameter: string;
	site: string;
	date: string;
	time: number;
	key: string;
};

/**
 * @description Reads a sample date like `12/12/2026 09:49` (month/day/year
 * and 24-hour time) as local time in milliseconds. Returns null when the text
 * is not a date.
 */
export function parseSampleTime(value: string): number | null {
	const match = value.trim().match(
		/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[ ,]+(\d{1,2}):(\d{2}))?/,
	);
	if (match) {
		const [, month, day, year, hour = "0", minute = "0"] = match;
		const time = new Date(
			Number(year),
			Number(month) - 1,
			Number(day),
			Number(hour),
			Number(minute),
		).getTime();
		return Number.isNaN(time) ? null : time;
	}
	const fallback = Date.parse(value);
	return Number.isNaN(fallback) ? null : fallback;
}

/**
 * @description Finds measurements of the same parameter at the same site in
 * two different jobs, sampled within `windowMinutes` of each other. The
 * cause is not assumed; the hit only says the pair needs a look. A job is
 * never compared with itself. The check is pure and does not read files.
 */
export function findDuplicateSubmissions(
	jobs: ParsedData[],
	windowMinutes: number = DUPLICATE_WINDOW_MINUTES,
): DuplicateHit[] {
	const points: Point[] = [];
	for (const job of jobs) {
		for (const sample of job.samples) {
			const time = parseSampleTime(sample.date);
			if (time === null) continue;
			for (const m of sample.measurements) {
				const site = normalizeSite(sample.site);
				const parameter = normalizeText(m.parameter);
				points.push({
					jobId: job.job_id,
					parameter: m.parameter,
					site: sample.site,
					date: sample.date,
					time,
					key: `${site}\u0000${parameter}`,
				});
			}
		}
	}

	const windowMs = windowMinutes * 60_000;
	const hits: DuplicateHit[] = [];
	const seen = new Set<string>();
	for (let i = 0; i < points.length; i++) {
		const a = points[i];
		for (let j = i + 1; j < points.length; j++) {
			const b = points[j];
			if (a.jobId === b.jobId || a.key !== b.key) continue;
			const diff = Math.abs(a.time - b.time);
			if (diff > windowMs) continue;

			const jobIds = [a.jobId, b.jobId].sort();
			const id = `${jobIds[0]}\u0000${jobIds[1]}\u0000${a.key}\u0000${
				Math.min(a.time, b.time)
			}`;
			if (seen.has(id)) continue;
			seen.add(id);

			hits.push({
				parameter: a.parameter,
				site: a.site,
				jobA: a.jobId,
				jobB: b.jobId,
				dateA: a.date,
				dateB: b.date,
				minutesApart: Math.round(diff / 60_000),
			});
		}
	}

	hits.sort((x, y) =>
		x.jobA.localeCompare(y.jobA) || x.jobB.localeCompare(y.jobB) ||
		x.parameter.localeCompare(y.parameter)
	);
	return hits;
}

/** @description One plain-text warning line for a duplicate hit. */
export function describeDuplicate(hit: DuplicateHit): string {
	const unit = hit.minutesApart === 1 ? "minute" : "minutes";
	return `Possible duplicate submission: ${hit.parameter} at ${hit.site} ` +
		`sampled twice, ${hit.minutesApart} ${unit} apart: ` +
		`${hit.dateA} (job ${hit.jobA}) and ${hit.dateB} (job ${hit.jobB}). ` +
		`Check both jobs.`;
}
