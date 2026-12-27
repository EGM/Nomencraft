// src/core/nameTemplate.ts

/**
 * @description The variables a pattern template may use. The set is fixed and
 * small on purpose: no functions, no expressions, no defaults.
 */
export const TEMPLATE_VARIABLES = [
	"date",
	"code",
	"type_word",
	"lab",
	"plant",
	"job",
] as const;

/** @description One allowed template variable name. */
export type TemplateVariable = typeof TEMPLATE_VARIABLES[number];

/** @description Values for every template variable. */
export type TemplateValues = Record<TemplateVariable, string>;

const TOKEN = /\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g;

/**
 * @description Checks a template string for unknown variables and broken
 * braces.
 * @intent Report a bad template before a run, not halfway through a batch.
 * @param {string} template Template text with `{{name}}` parts.
 * @returns {string | null} Error text, or null when the template is valid.
 * @example
 * templateError("{{date}} ({{code}}).xlsx"); // null
 * templateError("{{date}} ({{typo}}).xlsx"); // "unknown variable '{{typo}}'"
 */
export function templateError(template: string): string | null {
	const names = new Set<string>(TEMPLATE_VARIABLES);
	for (const match of template.matchAll(TOKEN)) {
		const name = match[1];
		if (!names.has(name)) {
			return `unknown variable '{{${name}}}'. Allowed variables: ${
				TEMPLATE_VARIABLES.join(", ")
			}`;
		}
	}

	const rest = template.replace(TOKEN, "");
	if (rest.includes("{{")) return "unclosed '{{' in template";
	if (rest.includes("}}")) return "unexpected '}}' in template";
	return null;
}

/**
 * @description Fills a template with values. A missing or unknown variable is
 * an error, never a silent empty string.
 * @param {string} template Template text with `{{name}}` parts.
 * @param {TemplateValues} values Value for each variable.
 * @returns {string} The finished text.
 * @example
 * renderTemplate("{{date}} ({{code}}).xlsx", { date: "2026-03-04", code: "D", type_word: "Daily", lab: "EF", plant: "WWTP1", job: "8695-1" });
 */
export function renderTemplate(
	template: string,
	values: TemplateValues,
): string {
	const error = templateError(template);
	if (error) throw new Error(`Template error: ${error}`);

	return template.replace(TOKEN, (_whole, name: string) => {
		if (!(name in values)) {
			throw new Error(`Template variable '{{${name}}}' has no value`);
		}
		return values[name as TemplateVariable];
	});
}
