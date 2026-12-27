// deno-lint-ignore-file no-explicit-any
// Minimal shapes of the JSON written by `deno doc --json`.
// Only the fields this tool reads are listed.

/** Root object written by `deno doc --json`. */
export interface DocFileMap {
	version: number;
	nodes: Record<string, DocNode>;
}

/** One source file in the doc JSON. */
export interface DocNode {
	module_doc?: JsDoc;
	symbols?: DocSymbol[];
}

/** One exported symbol in a file. */
export interface DocSymbol {
	name: string;
	declarations?: DocDeclaration[];
}

/** One declaration of a symbol. */
export interface DocDeclaration {
	kind?: string;
	jsDoc?: JsDoc;
	def?: DocDef;
	location?: { filename?: string; line?: number; col?: number };
}

/** Kind-specific body of a declaration (class, function, type alias, ...). */
export interface DocDef {
	isAbstract?: boolean;
	extends?: string;
	implements?: { repr?: string }[];
	typeParams?: { name?: string }[];
	constructors?: DocFunction[];
	properties?: DocProperty[];
	methods?: DocMethod[];
	params?: DocParam[];
	returnType?: TsType;
	tsType?: TsType;
	elements?: DocSymbol[];
	kind?: string;
	[key: string]: any;
}

/** Comment block and its tags. */
export interface JsDoc {
	doc?: string;
	tags?: JsDocTag[];
}

/** One JSDoc tag. Custom tags arrive as `kind: "unsupported"` with `value`. */
export interface JsDocTag {
	kind?: string;
	name?: string;
	value?: string;
	doc?: string;
}

/** Constructor or function signature. */
export interface DocFunction {
	name?: string;
	jsDoc?: JsDoc;
	params?: DocParam[];
	returnType?: TsType;
}

/** Property of a class or interface. */
export interface DocProperty {
	name?: string;
	jsDoc?: JsDoc;
	tsType?: TsType;
	readonly?: boolean;
}

/** Method of a class or interface. */
export interface DocMethod {
	name?: string;
	jsDoc?: JsDoc;
	functionDef?: DocFunction;
}

/** One parameter of a function, method or constructor. */
export interface DocParam {
	kind?: string;
	name?: string;
	optional?: boolean;
	tsType?: TsType;
	left?: DocParam;
	arg?: DocParam;
	elements?: (DocParam | null)[];
	props?: DocProp[];
	right?: string;
	[key: string]: any;
}

/** One property inside an object pattern. */
export interface DocProp {
	kind?: string;
	key?: string;
	value?: string;
	arg?: DocParam;
	[key: string]: any;
}

/** A type node. `repr` is present on most nodes; the rest is a fallback. */
export interface TsType {
	repr?: string;
	kind?: string;
	value?: any;
}
