// Renders `deno doc --json` data as Markdown. Pure functions only.
import type {
	DocDeclaration,
	DocDef,
	DocFileMap,
	DocFunction,
	DocMethod,
	DocNode,
	DocParam,
	DocProp,
	DocProperty,
	DocSymbol,
	JsDoc,
	JsDocTag,
	TsType,
} from "./types.ts";

const CUSTOM_TAG = /^@([A-Za-z][\w-]*)(?:\s+([\s\S]*))?$/;

/** Render one type node. Uses `repr` when present, else rebuilds the text. */
export function renderType(t?: TsType): string {
	if (!t) return "";
	if (t.kind === "typeRef") {
		const name = t.value?.typeName ?? t.repr ?? "unknown";
		const args: TsType[] | undefined = t.value?.typeParams;
		return args?.length
			? `${name}<${args.map(renderType).join(", ")}>`
			: name;
	}
	if (t.repr) return t.repr;

	switch (t.kind) {
		case "keyword":
		case "literal":
		case "typeQuery":
			return String(t.value ?? "");
		case "array":
			return `${wrapType(renderType(t.value))}[]`;
		case "union":
			return t.value.map(renderType).join(" | ");
		case "intersection":
			return t.value.map(renderType).join(" & ");
		case "tuple":
			return `[${t.value.map(renderType).join(", ")}]`;
		case "typeOperator":
			return `${t.value?.operator} ${renderType(t.value?.tsType)}`;
		case "parenthesized":
			return `(${renderType(t.value)})`;
		case "rest":
			return `...${renderType(t.value)}`;
		case "optional":
			return `${renderType(t.value)}?`;
		case "this":
			return "this";
		case "infer":
			return `infer ${t.value?.typeParam?.name ?? "T"}`;
		case "indexedAccess":
			return `${renderType(t.value?.objType)}[${
				renderType(t.value?.indexType)
			}]`;
		case "fnOrConstructor": {
			const f = t.value ?? {};
			const params = (f.params ?? []).map(renderParam).join(", ");
			return `(${params}) => ${renderType(f.tsType)}`;
		}
		case "typeLiteral":
			return "{ ... }";
		default:
			return t.kind ?? "unknown";
	}
}

function wrapType(text: string): string {
	return / => | \| | & /.test(text) ? `(${text})` : text;
}

/** Render one parameter, including destructuring and defaults. */
export function renderParam(p: DocParam): string {
	const name = paramName(p);
	const type = p.tsType ? `: ${renderType(p.tsType)}` : "";
	return `${name}${type}`;
}

function paramName(p: DocParam): string {
	switch (p.kind) {
		case "identifier":
			return p.name ?? "arg";
		case "assign":
			return `${
				p.left ? paramName(p.left) : (p.name ?? "arg")
			} = ${p.right}`;
		case "rest":
			return `...${p.arg ? paramName(p.arg) : "args"}`;
		case "array":
			return `[${
				(p.elements ?? []).map((el) => (el ? paramName(el) : "")).join(
					", ",
				)
			}]`;
		case "object":
			return `{ ${(p.props ?? []).map(propName).join(", ")} }`;
		default:
			return p.name ?? "arg";
	}
}

function propName(prop: DocProp): string {
	switch (prop.kind) {
		case "assign":
			return prop.value ? `${prop.key}: ${prop.value}` : prop.key ?? "";
		case "keyValue":
			return `${prop.key}: ${prop.arg ? paramName(prop.arg) : "value"}`;
		case "rest":
			return `...${prop.arg ? paramName(prop.arg) : "rest"}`;
		default:
			return prop.key ?? "";
	}
}

function codeBlock(text: string): string {
	return `\`\`\`ts\n${text}\n\`\`\`\n\n`;
}

function renderTag(tag: JsDocTag): string | null {
	if (tag.kind === "unsupported" && typeof tag.value === "string") {
		const match = CUSTOM_TAG.exec(tag.value.trim());
		if (!match) return null;
		const rest = (match[2] ?? "").trim();
		return rest ? `- **@${match[1]}** – ${rest}` : `- **@${match[1]}**`;
	}

	const label = tag.name ? `@${tag.kind} ${tag.name}` : `@${tag.kind}`;
	const text = String(tag.doc ?? tag.value ?? "").trim();
	if (!text) return `- **${label}**`;
	return `- **${label}** – ${text.replace(/\n/g, "\n  ")}`;
}

function renderTags(jsDoc?: JsDoc): string {
	const lines = (jsDoc?.tags ?? [])
		.map(renderTag)
		.filter((line): line is string => line !== null);
	if (lines.length === 0) return "";
	return `#### Tags\n\n${lines.join("\n")}\n\n`;
}

function renderJsDoc(jsDoc?: JsDoc): string {
	const doc = jsDoc?.doc?.trim();
	const text = doc ? `${doc}\n\n` : "";
	return text + renderTags(jsDoc);
}

function renderFunction(name: string, def?: DocDef): string {
	const params = (def?.params ?? []).map(renderParam).join(", ");
	const ret = def?.returnType ? `: ${renderType(def.returnType)}` : "";
	return codeBlock(`function ${name}(${params})${ret}`);
}

function renderConstructors(name: string, def?: DocDef): string {
	const ctors = def?.constructors ?? [];
	if (ctors.length === 0) return "";
	const parts = ctors.map((ctor: DocFunction) => {
		const params = (ctor.params ?? []).map(renderParam).join(", ");
		return renderJsDoc(ctor.jsDoc) + codeBlock(`new ${name}(${params})`);
	});
	return `#### Constructors\n\n${parts.join("")}`;
}

function renderProperties(def?: DocDef): string {
	const props = def?.properties ?? [];
	if (props.length === 0) return "";
	const lines = props.map((prop: DocProperty) => {
		const type = prop.tsType ? `: \`${renderType(prop.tsType)}\`` : "";
		const doc = prop.jsDoc?.doc?.trim();
		const tail = doc ? ` – ${doc.replace(/\n/g, " ")}` : "";
		const prefix = prop.readonly ? "readonly " : "";
		return `- **${prefix}${prop.name}**${type}${tail}`;
	});
	return `#### Properties\n\n${lines.join("\n")}\n\n`;
}

function renderMethods(def?: DocDef): string {
	const methods = def?.methods ?? [];
	if (methods.length === 0) return "";
	const lines = methods.map((method: DocMethod) => {
		const fn = method.functionDef;
		const params = (fn?.params ?? []).map(renderParam).join(", ");
		const ret = fn?.returnType ? `: ${renderType(fn.returnType)}` : "";
		const doc = method.jsDoc?.doc?.trim() ?? fn?.jsDoc?.doc?.trim();
		const tail = doc ? ` – ${doc.replace(/\n/g, " ")}` : "";
		return `- **${method.name}(${params})${ret}**${tail}`;
	});
	return `#### Methods\n\n${lines.join("\n")}\n\n`;
}

function renderClassish(symbol: DocSymbol, decl: DocDeclaration): string {
	const def = decl.def;
	const kind = decl.kind === "interface" ? "interface" : "class";
	const abs = def?.isAbstract ? "abstract " : "";
	const params = def?.typeParams?.length
		? `<${def.typeParams.map((t) => t.name).join(", ")}>`
		: "";
	const ext = def?.extends ? ` extends ${def.extends}` : "";
	const impl = def?.implements?.length
		? ` implements ${def.implements.map((i) => i.repr).join(", ")}`
		: "";
	return codeBlock(`${abs}${kind} ${symbol.name}${params}${ext}${impl}`) +
		renderConstructors(symbol.name, def) +
		renderProperties(def) +
		renderMethods(def);
}

/** Render one symbol as a Markdown section. */
export function renderSymbol(symbol: DocSymbol): string {
	const decl = symbol.declarations?.[0];
	if (!decl) return "";
	const kind = decl.kind ?? "unknown";

	let out = `### ${symbol.name} (${kind})\n\n`;
	out += renderJsDoc(decl.jsDoc);

	switch (kind) {
		case "class":
		case "interface":
			out += renderClassish(symbol, decl);
			break;
		case "function":
			out += renderFunction(symbol.name, decl.def);
			break;
		case "typeAlias":
			out += codeBlock(
				`type ${symbol.name} = ${renderType(decl.def?.tsType)};`,
			);
			break;
		case "variable": {
			const keyword = decl.def?.kind ?? "const";
			const type = decl.def?.tsType
				? `: ${renderType(decl.def.tsType)}`
				: "";
			out += codeBlock(`${keyword} ${symbol.name}${type}`);
			break;
		}
		case "namespace": {
			const names = (decl.def?.elements ?? []).map((el) => el.name);
			if (names.length > 0) {
				out += `Elements: ${names.join(", ")}\n\n`;
			}
			break;
		}
	}

	return out;
}

function visible(symbol: DocSymbol): boolean {
	if (!symbol.declarations?.length) return false;
	// Skip `declare global` blocks (test helpers).
	if (symbol.name === "global") return false;
	return true;
}

/** Render one source file as a Markdown section. */
export function renderFile(label: string, node: DocNode): string {
	const symbols = (node.symbols ?? [])
		.filter(visible)
		.sort((a, b) => a.name.localeCompare(b.name));
	if (symbols.length === 0 && !node.module_doc?.doc) return "";

	let out = `## ${label}\n\n`;
	if (node.module_doc) out += renderJsDoc(node.module_doc);
	for (const symbol of symbols) {
		out += renderSymbol(symbol);
	}
	return out;
}

/** Render the whole API document from parsed doc JSON. */
export function renderApi(
	doc: DocFileMap,
	options: {
		include: (filePath: string) => boolean;
		label: (filePath: string) => string;
	},
): { markdown: string; count: number } {
	const entries = Object.keys(doc.nodes)
		.filter((fileUrl) => {
			try {
				return options.include(new URL(fileUrl).pathname);
			} catch {
				return false;
			}
		})
		.sort();

	let markdown = "# API\n\n";
	markdown +=
		"Generated by `deno task docs:md`. Do not edit this file by hand.\n\n";

	let count = 0;
	for (const fileUrl of entries) {
		const node = doc.nodes[fileUrl];
		const label = options.label(fileUrl);
		const section = renderFile(label, node);
		if (!section) continue;
		markdown += section;
		for (const symbol of (node.symbols ?? []).filter(visible)) count++;
	}

	return { markdown, count };
}
