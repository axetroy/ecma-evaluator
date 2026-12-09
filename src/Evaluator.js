import * as acorn from "acorn";
import globals from "globals";
import { blockedGlobalBuiltIns, blockedMethods } from "./block.js";
import { isUnsafeRegExpPattern } from "./regExpSafety.js";

// Error message constants for better maintainability
const ERROR_MESSAGES = {
	CAN_NOT_READ_PROPERTY: "Cannot read property of {0} (reading '{1}')",
	IS_INVALID_SYNTAX: "{0} is not a valid syntax",
	IS_NOT_FUNCTION: "{0} is not a function",
	IS_NOT_DEFINED: "{0} is not defined",
	IS_NOT_ALLOWED: "{0} is not allowed",
	EXPRESSION_TOO_LONG: "Expression exceeds the maximum length of {0} characters",
};

/**
 * Default maximum input length for a single expression.
 * Protects against resource exhaustion from overly long inputs.
 * Can be overridden per-instance via `new Evaluator(variables, { maxInputLength })`.
 */
const DEFAULT_MAX_INPUT_LENGTH = 10000;
const MAX_CONFIGURABLE_INPUT_LENGTH = 100000;
const DEFAULT_MAX_EVALUATION_STEPS = 10000;
const MAX_CONFIGURABLE_EVALUATION_STEPS = 100000;
const MAX_ARRAY_LENGTH = 10000;
const MAX_BUFFER_BYTES = 1000000;
const MAX_STRING_LENGTH = 100000;
const MAX_DATA_NODES = 100000;
const MAX_BIGINT_EXPONENT = 256n;
const MAX_BIGINT_BITS = 65536;
const DEFAULT_MAX_DEPTH = 1000;
const MAX_CONFIGURABLE_DEPTH = 2000;
const MAX_REGEXP_SOURCE_LENGTH = 1000;
const MAX_REGEXP_FLAGS_LENGTH = 32;
/**
 * Builtins that must never be exposed even though the host runtime provides
 * them. They are either host-only references (WeakRef/FinalizationRegistry),
 * escaped-memory handles (SharedArrayBuffer), deprecated helpers, or reflection
 * surfaces with no legitimate expression use. Kept as an explicit exclusion
 * list on top of the allowlist below so a future V8 global cannot slip in.
 */
const NON_SANDBOX_GLOBALS = new Set(["WeakRef", "FinalizationRegistry", "Iterator", "SharedArrayBuffer", "escape", "unescape"]);
const TYPED_ARRAY_CONSTRUCTORS = new Set(
	[
		Int8Array,
		Uint8Array,
		Uint8ClampedArray,
		Int16Array,
		Uint16Array,
		Int32Array,
		Uint32Array,
		typeof Float16Array === "function" ? Float16Array : null,
		Float32Array,
		Float64Array,
		typeof BigInt64Array === "function" ? BigInt64Array : null,
		typeof BigUint64Array === "function" ? BigUint64Array : null,
	].filter((constructor) => typeof constructor === "function")
);

/**
 * Returns whether `value` is a typed-array constructor. The explicit set is
 * the fast path; the `BYTES_PER_ELEMENT` probe also catches typed-array
 * constructors added to the host *after* this module was loaded, so a new
 * global (e.g. a future Float16Array) cannot silently escape the size bounds
 * enforced by {@link Evaluator#assertBoundedConstruction}.
 */
function isTypedArrayConstructor(value) {
	return TYPED_ARRAY_CONSTRUCTORS.has(value) || (typeof value === "function" && typeof value.BYTES_PER_ELEMENT === "number");
}

/**
 * Prototype mutators shared by every typed array. They are inherited from
 * `%TypedArray%.prototype`, so a `hasOwnProperty` walk over each typed-array
 * prototype never finds them - the explicit string paths in `block.js` are
 * therefore resolved here against the actual prototype functions.
 */
const TYPED_ARRAY_MUTATORS = (() => {
	const map = new Map();
	for (const constructor of TYPED_ARRAY_CONSTRUCTORS) {
		for (const name of ["set", "fill", "reverse", "sort", "copyWithin"]) {
			const method = constructor.prototype[name];
			if (typeof method === "function" && !map.has(method)) {
				map.set(method, name);
			}
		}
	}
	return map;
})();
/**
 * Sentinel used to distinguish "caller passed no pre-evaluated object" from
 * "the object expression itself evaluated to undefined". See
 * {@link Evaluator#handleMemberExpression}.
 */
/**
 * The `RegExp.prototype` methods that execute the receiver's own pattern when
 * reached through a `Symbol.*` key (`re[Symbol.match](s)` and friends). They are
 * distinct function objects from `test`/`exec`, so the invocation screen must
 * name them explicitly.
 */
const REGEXP_SYMBOL_METHODS = new Set(
	[Symbol.match, Symbol.matchAll, Symbol.replace, Symbol.search, Symbol.split]
		.map((symbol) => RegExp.prototype[symbol])
		.filter((method) => typeof method === "function"),
);

/**
 * Maps the native methods whose invocation can execute an unscreened pattern to
 * how the pattern is reached, so {@link assertSafeRegExpInvocation} can bail out
 * with a single lookup for every other call.
 */
const REGEXP_INVOCATION_KIND = (() => {
	const map = new Map();
	for (const method of [String.prototype.match, String.prototype.matchAll, String.prototype.search]) {
		map.set(method, "stringPattern");
	}
	for (const method of [RegExp.prototype.test, RegExp.prototype.exec, ...REGEXP_SYMBOL_METHODS]) {
		map.set(method, "receiverPattern");
	}
	for (const method of [String.prototype.replace, String.prototype.replaceAll, String.prototype.split]) {
		map.set(method, "regexArgument");
	}
	return map;
})();

const NO_OBJECT = Symbol("no-object");

/**
 * Renders an error message by replacing placeholders with context values.
 * @param {string} template
 * @param {Record<string, any>} context
 * @example
 * ```js
 * const msg = renderErrorMessage("Cannot call mutable prototype method: {method}", { method: "push" });
 * ```
 */
const renderErrorMessage = (template, context = {}) => template.replace(/{(\w+)}/g, (_, key) => String(context[key]));

/**
 * Bounded memo of patterns already proven safe. A regex literal is screened on
 * every evaluation of its node and the analysis costs ~150-400ns, a measurable
 * share of a short regex expression. Only safe patterns are cached; an unsafe
 * one throws on first sight, so it never reaches the cache. Eviction is FIFO,
 * mirroring {@link PARSE_CACHE}.
 */
const SAFE_REGEXP_PATTERNS = new Set();
const MAX_SAFE_REGEXP_PATTERNS = 1000;

/**
 * Rejects a pattern that is structurally prone to catastrophic backtracking.
 * There is no execution-time limit on a native RegExp, so this screen is the
 * only thing standing between an untrusted pattern and an event-loop hang.
 * @param {string} pattern
 */
function assertSafeRegExpPattern(pattern) {
	if (typeof pattern !== "string" || SAFE_REGEXP_PATTERNS.has(pattern)) {
		return;
	}
	if (isUnsafeRegExpPattern(pattern)) {
		throw new RangeError("RegExp pattern may cause catastrophic backtracking and is not allowed");
	}
	if (SAFE_REGEXP_PATTERNS.size >= MAX_SAFE_REGEXP_PATTERNS) {
		SAFE_REGEXP_PATTERNS.delete(SAFE_REGEXP_PATTERNS.values().next().value);
	}
	SAFE_REGEXP_PATTERNS.add(pattern);
}

/**
 * Screens a regex that reaches a native method by a path the construction-time
 * screen does not cover:
 *
 *   - a `RegExp` supplied by the host in the evaluation context (it is cloned in
 *     verbatim and never passed through {@link assertSafeRegExpPattern});
 *   - a string argument to `String.prototype.match`/`matchAll`/`search`, which
 *     the host compiles with `new RegExp(...)` internally, so a pattern like
 *     `"(a+)+b"` is never seen by the literal / `RegExp()` screen.
 *
 * `replace`/`replaceAll`/`split` treat a *string* argument as a literal, so only
 * a `RegExp` argument can execute as a pattern there.
 * @param {Function} func - The resolved callee.
 * @param {*} target - The call receiver.
 * @param {Array<*>} args - The evaluated arguments.
 */
function assertSafeRegExpInvocation(func, target, args) {
	// One Set lookup keeps this off the hot path for ordinary calls.
	const kind = REGEXP_INVOCATION_KIND.get(func);
	if (kind === undefined) {
		return;
	}
	if (kind === "stringPattern") {
		// match/matchAll/search compile a *string* argument into a RegExp
		// internally, so the pattern never passes the construction-time screen.
		const pattern = args[0];
		if (typeof pattern === "string") {
			assertSafeRegExpPattern(pattern);
		} else if (pattern instanceof RegExp) {
			assertSafeRegExpPattern(pattern.source);
		}
		return;
	}
	// "receiverPattern": test/exec and the `RegExp.prototype[Symbol.*]` methods all
	// run the receiver's own pattern, which may be a context-supplied RegExp.
	// "regexArgument": replace/replaceAll/split run a RegExp *argument*; a string
	// argument there is a literal, so it cannot execute as a pattern.
	const regexp = kind === "receiverPattern" ? target : args[0];
	if (regexp instanceof RegExp) {
		assertSafeRegExpPattern(regexp.source);
	}
}

function validateLimit(value, name, defaultValue, maximum) {
	if (value === undefined) {
		return defaultValue;
	}
	if (!Number.isSafeInteger(value) || value < 1 || value > maximum) {
		throw new RangeError(`${name} must be an integer between 1 and ${maximum}`);
	}
	return value;
}

function countLiteralMatches(value, search, all) {
	if (search === "") {
		return all ? value.length + 1 : 1;
	}
	let count = 0;
	let position = 0;
	while ((position = value.indexOf(search, position)) !== -1) {
		count++;
		if (!all) {
			break;
		}
		position += search.length;
	}
	return count;
}

/**
 * Counts the matches a `replace`/`replaceAll` call would make, so the output
 * size can be bounded *before* the native engine builds the whole result. The
 * pattern has already passed {@link assertSafeRegExpPattern}, so the per-match
 * work is bounded; the only hazard here is a zero-width match, where `exec`
 * leaves `lastIndex` unchanged and the loop would never terminate. Advancing
 * `lastIndex` manually mirrors `String.prototype.replace`'s own empty-match
 * handling. The count is capped so a pathological target cannot spin the loop.
 */
function countRegExpMatches(value, regexp, all) {
	const flags = regexp.flags.includes("g") ? regexp.flags : regexp.flags + "g";
	const re = new RegExp(regexp.source, flags);
	let count = 0;
	let match;
	while ((match = re.exec(value)) !== null) {
		count++;
		if (!all || count > MAX_STRING_LENGTH) {
			break;
		}
		if (re.lastIndex === match.index) {
			re.lastIndex++;
		}
	}
	return count;
}

/**
 * Bounded, module-level cache of parsed ASTs. Expressions are frequently
 * evaluated many times (templates, repeated rules), and acorn parsing dominates
 * the runtime of a short expression - re-parsing on every call is the single
 * biggest cost in the hot path. The AST is treated as immutable after parsing
 * (no handler mutates a node), so a cached tree can be shared safely across
 * evaluations and instances.
 *
 * The cache is bounded by both entry count and total source length so a stream
 * of distinct large inputs cannot grow it without limit. Eviction is FIFO
 * (oldest-inserted first): a hit must not touch the Map, because a read-modify
 * "refresh" on every hit costs ~60ns versus ~8ns for a plain `get`.
 */
const PARSE_CACHE = new Map();
const MAX_PARSE_CACHE_ENTRIES = 1000;
const MAX_PARSE_CACHE_CHARS = 200000;
let parseCacheChars = 0;

function parseExpression(expression) {
	const cached = PARSE_CACHE.get(expression);
	if (cached !== undefined) {
		return cached;
	}

	let ast;
	try {
		ast = acorn.parse(expression, { ecmaVersion: "latest" });
	} catch (error) {
		// acorn parses recursively; a deeply nested expression can exhaust the
		// host call stack before evaluation ever starts. Surface it as a
		// normal SyntaxError instead of leaking a stack-overflow RangeError.
		if (error instanceof RangeError && /call stack/i.test(error.message)) {
			throw new SyntaxError("Expression nesting is too deep to parse");
		}
		throw error;
	}

	if (expression.length <= MAX_PARSE_CACHE_CHARS) {
		while (PARSE_CACHE.size >= MAX_PARSE_CACHE_ENTRIES || parseCacheChars + expression.length > MAX_PARSE_CACHE_CHARS) {
			const oldestKey = PARSE_CACHE.keys().next().value;
			if (oldestKey === undefined) break;
			parseCacheChars -= oldestKey.length;
			PARSE_CACHE.delete(oldestKey);
		}
		PARSE_CACHE.set(expression, ast);
		parseCacheChars += expression.length;
	}

	return ast;
}

function assertBoundedData(value, label) {
	// Fast path: a primitive has no properties, cycles, or references to walk,
	// so the traversal (and its `pending` array + `WeakSet` allocations) is pure
	// overhead. This is the common case for arrow-function return values such as
	// `arr.map(v => v * 2)`, where the callback returns a primitive per element.
	// The accounting mirrors the slow path exactly (a string costs length + 8 and
	// is length-bounded; every other primitive costs 8), so the budget behaves
	// identically whether or not the fast path is taken.
	const valueType = typeof value;
	if (valueType === "string") {
		if (value.length > MAX_STRING_LENGTH) {
			throw new RangeError(`${label} contains a string that exceeds the maximum length`);
		}
		return { dataSize: value.length + 8, dataNodes: 1 };
	}
	if (value === null || valueType === "undefined" || valueType === "number" || valueType === "boolean" || valueType === "bigint") {
		return { dataSize: 8, dataNodes: 1 };
	}

	const pending = [value];
	const seen = new WeakSet();
	let dataSize = 0;
	let dataNodes = 0;
	const enqueueProperties = (object) => {
		const keys = Object.keys(object);
		if (pending.length + keys.length > MAX_DATA_NODES) {
			throw new RangeError(`${label} exceeds the maximum data node count`);
		}
		for (const key of keys) {
			dataSize += key.length;
			const descriptor = Object.getOwnPropertyDescriptor(object, key);
			if (!descriptor || !Object.hasOwn(descriptor, "value")) {
				throw new TypeError(`${label} cannot contain accessor properties`);
			}
			pending.push(descriptor.value);
		}
	};

	while (pending.length > 0) {
		const current = pending.pop();
		dataNodes++;
		if (dataNodes > MAX_DATA_NODES) {
			throw new RangeError(`${label} exceeds the maximum data node count`);
		}

		if (typeof current === "string") {
			if (current.length > MAX_STRING_LENGTH) {
				throw new RangeError(`${label} contains a string that exceeds the maximum length`);
			}
			dataSize += current.length + 8;
		} else if (current === null || (typeof current !== "object" && typeof current !== "function")) {
			dataSize += 8;
			continue;
		} else if (typeof current === "function" || seen.has(current)) {
			continue;
		} else {
			seen.add(current);
			dataSize += 16;
			if (current instanceof ArrayBuffer || ArrayBuffer.isView(current)) {
				dataSize += current.byteLength;
			} else if (Array.isArray(current)) {
				if (current.length > MAX_ARRAY_LENGTH) {
					throw new RangeError(`${label} contains an array that exceeds the maximum length`);
				}
				dataSize += current.length * 8;
				enqueueProperties(current);
			} else if (current instanceof Map) {
				if (current.size > MAX_ARRAY_LENGTH) {
					throw new RangeError(`${label} contains a map that exceeds the maximum size`);
				}
				dataSize += current.size * 16;
				Map.prototype.forEach.call(current, (item, key) => pending.push(key, item));
			} else if (current instanceof Set) {
				if (current.size > MAX_ARRAY_LENGTH) {
					throw new RangeError(`${label} contains a set that exceeds the maximum size`);
				}
				dataSize += current.size * 8;
				Set.prototype.forEach.call(current, (item) => pending.push(item));
			} else {
				enqueueProperties(current);
			}
		}

		if (dataSize > MAX_BUFFER_BYTES) {
			throw new RangeError(`${label} exceeds the maximum data size`);
		}
	}
	return { dataSize, dataNodes };
}

function cloneValue(value, seen = new Map()) {
	if (value === null || (typeof value !== "object" && typeof value !== "function")) {
		if (typeof value === "symbol") {
			throw createDataCloneError(value);
		}
		return value;
	}
	if (typeof value === "function") {
		throw createDataCloneError(value);
	}
	if (seen.has(value)) {
		return seen.get(value);
	}

	let cloned;
	if (Array.isArray(value)) {
		cloned = new Array(value.length);
		seen.set(value, cloned);
		for (const key of Object.keys(value)) {
			Object.defineProperty(cloned, key, {
				value: cloneValue(value[key], seen),
				enumerable: true,
				configurable: true,
				writable: true,
			});
		}
		return cloned;
	}
	if (value instanceof Date) {
		cloned = new Date(value.getTime());
		seen.set(value, cloned);
		return cloned;
	}
	if (value instanceof RegExp) {
		cloned = new RegExp(value.source, value.flags);
		seen.set(value, cloned);
		return cloned;
	}
	if (value instanceof Map) {
		cloned = new Map();
		seen.set(value, cloned);
		Map.prototype.forEach.call(value, (item, key) => cloned.set(cloneValue(key, seen), cloneValue(item, seen)));
		return cloned;
	}
	if (value instanceof Set) {
		cloned = new Set();
		seen.set(value, cloned);
		Set.prototype.forEach.call(value, (item) => cloned.add(cloneValue(item, seen)));
		return cloned;
	}
	if (value instanceof ArrayBuffer) {
		cloned = value.slice(0);
		seen.set(value, cloned);
		return cloned;
	}
	if (ArrayBuffer.isView(value)) {
		const buffer = cloneValue(value.buffer, seen);
		if (value instanceof DataView) {
			cloned = new DataView(buffer, value.byteOffset, value.byteLength);
		} else {
			cloned = new value.constructor(buffer, value.byteOffset, value.length);
		}
		seen.set(value, cloned);
		return cloned;
	}
	if (
		value instanceof Promise ||
		value instanceof WeakMap ||
		value instanceof WeakSet ||
		(typeof WeakRef === "function" && value instanceof WeakRef) ||
		(typeof FinalizationRegistry === "function" && value instanceof FinalizationRegistry)
	) {
		throw createDataCloneError(value);
	}

	cloned = {};
	seen.set(value, cloned);
	for (const key of Object.keys(value)) {
		Object.defineProperty(cloned, key, {
			value: cloneValue(value[key], seen),
			enumerable: true,
			configurable: true,
			writable: true,
		});
	}
	return cloned;
}

function createDataCloneError(value) {
	const description = typeof value === "function" ? Function.prototype.toString.call(value) : "Value";
	const error = new Error(`${description} could not be cloned.`);
	error.name = "DataCloneError";
	return error;
}

function cloneData(value) {
	const hostGlobal = getHostGlobal();
	if (typeof hostGlobal.structuredClone === "function") {
		return hostGlobal.structuredClone(value);
	}
	return cloneValue(value);
}

function getHostGlobal() {
	if (typeof globalThis !== "undefined") {
		return globalThis;
	}
	if (typeof global !== "undefined") {
		return global;
	}
	if (typeof window !== "undefined") {
		return window;
	}
	if (typeof self !== "undefined") {
		return self;
	}
	return Object.create(null);
}

const BINARY_OPERATION_MAP = new Map([
	["+", (a, b) => a + b],
	["-", (a, b) => a - b],
	["*", (a, b) => a * b],
	["**", (a, b) => a ** b],
	["==", (a, b) => a == b],
	["===", (a, b) => a === b],
	["!=", (a, b) => a != b],
	["!==", (a, b) => a !== b],
	[">", (a, b) => a > b],
	[">=", (a, b) => a >= b],
	["<", (a, b) => a < b],
	["<=", (a, b) => a <= b],
	["%", (a, b) => a % b],
	["/", (a, b) => a / b],
	["|", (a, b) => a | b],
	["&", (a, b) => a & b],
	["^", (a, b) => a ^ b],
	["<<", (a, b) => a << b],
	[">>", (a, b) => a >> b],
	[">>>", (a, b) => a >>> b],
	["in", (a, b) => a in b],
	["instanceof", (a, b) => a instanceof b],
]);

function createGlobalScope() {
	const scope = Object.create(null);
	const { builtin } = globals;
	const hostGlobal = getHostGlobal();

	// Allowlist: expose a builtin only when the host actually provides it and
	// it is not explicitly denied. A missing global (e.g. BigInt64Array on an
	// old runtime, or Float16Array before it shipped) is simply skipped instead
	// of being defined as `undefined`, so `typeof Missing === "undefined"` and
	// identifier resolution behave as the platform does.
	for (const key in builtin) {
		if (blockedGlobalBuiltIns.includes(key)) {
			continue;
		}
		if (NON_SANDBOX_GLOBALS.has(key)) {
			continue;
		}
		if (!Object.hasOwn(hostGlobal, key)) {
			continue;
		}

		/** @type {boolean} */
		const isWritable = builtin[key];

		Object.defineProperty(scope, key, {
			value: hostGlobal[key],
			writable: isWritable,
			enumerable: false,
			configurable: false,
		});
	}

	Object.defineProperty(scope, "globalThis", {
		value: scope,
		writable: false,
		enumerable: false,
		configurable: false,
	});

	return scope;
}

// The sandbox global scope is identical for every instance, so build it once.
// Rebuilding it per `new Evaluator()` cost a full `defineProperty` pass over
// every builtin (measurably ~5x slower for short-lived instances). Construction
// is deferred to first use and memoised so that importing the module has no
// side effect at all - `sideEffects: false` in package.json then holds exactly,
// and a bundler may drop the whole module when nothing from it is used.
let GLOBAL_SCOPE = null;

function getGlobalScope() {
	if (GLOBAL_SCOPE === null) {
		GLOBAL_SCOPE = createGlobalScope();
	}
	return GLOBAL_SCOPE;
}

/**
 * Shared default evaluation context. It is frozen and has a null prototype, and
 * the evaluator never writes to a context scope (arrow-function parameter scopes
 * are separate objects), so every instance can safely share this single object.
 * Without it, the default `variables = Object.create(null)` parameter would make
 * each construction `structuredClone` a fresh empty object - the dominant cost of
 * the one-shot `evalExpression` / `Evaluator.evaluate` path.
 */
const EMPTY_CONTEXT = Object.freeze(Object.create(null));

const getBlockedMethods = (() => {
	/**
	 * @type {Map<Function, string>}
	 */
	let BLOCKED_METHODS = null;

	return () => {
		if (BLOCKED_METHODS) return BLOCKED_METHODS;

		const map = new Map();
		const hostGlobal = getHostGlobal();
		for (const path of blockedMethods) {
			const [object, ...properties] = path.split(".");
			let current = hostGlobal[object];
			for (const prop of properties) {
				if (current && Object.hasOwn(current, prop)) {
					current = current[prop];
				} else {
					current = null;
					break;
				}
			}
			if (typeof current === "function") map.set(current, path);
		}
		BLOCKED_METHODS = map;

		return BLOCKED_METHODS;
	};
})();

/**
 * A JavaScript expression evaluator that safely evaluates expressions within a sandboxed environment.
 * Supports various JavaScript features including arithmetic, logical operations, functions, and more.
 *
 * Security features:
 * - Blocks mutable methods to prevent side effects
 * - No access to eval() or Function() constructor
 * - Sandboxed scope with limited global objects
 *
 * @example
 * const evaluator = new Evaluator({ x: 10, y: 20 });
 * evaluator.evaluate('x + y') // returns 30
 */
export class Evaluator {
	/**
	 * Creates a new Evaluator instance with a custom variable context.
	 * The scope hierarchy is: user variables -> global scope
	 * @param {Object} [variables={}] - An optional object containing variables to make available in the evaluation context
	 * @param {Object} [options={}] - Additional configuration options
	 * @param {number} [options.maxInputLength=10000] - Maximum expression length (hard maximum: 100000)
	 * @param {number} [options.maxEvaluationSteps=10000] - Maximum AST node visits per evaluation (hard maximum: 100000)
	 * @param {number} [options.maxDepth=1000] - Maximum interpreter recursion depth (hard maximum: 2000)
	 */
	constructor(variables = EMPTY_CONTEXT, options) {
		this.maxInputLength = validateLimit(options?.maxInputLength, "maxInputLength", DEFAULT_MAX_INPUT_LENGTH, MAX_CONFIGURABLE_INPUT_LENGTH);
		this.maxEvaluationSteps = validateLimit(options?.maxEvaluationSteps, "maxEvaluationSteps", DEFAULT_MAX_EVALUATION_STEPS, MAX_CONFIGURABLE_EVALUATION_STEPS);
		this.maxDepth = validateLimit(options?.maxDepth, "maxDepth", DEFAULT_MAX_DEPTH, MAX_CONFIGURABLE_DEPTH);
		// The shared default context is known to be empty and immutable, so it needs
		// neither the bounded-data walk nor a clone. Caller-supplied contexts are
		// validated and cloned so the sandbox never holds a live reference to host state.
		let clonedVariables = EMPTY_CONTEXT;
		if (variables !== EMPTY_CONTEXT) {
			assertBoundedData(variables, "Evaluation context");
			clonedVariables = cloneData(variables);
		}
		this.scopes = [clonedVariables, getGlobalScope()].filter((scope) => scope !== null && scope !== undefined);
		this.source = undefined;
		this.evaluating = false;
		this.remainingEvaluationSteps = 0;
		this.remainingDataSize = MAX_BUFFER_BYTES;
		this.remainingDataNodes = MAX_DATA_NODES;
		this.evaluationDepth = 0;
	}

	/**
	 * Resets the per-evaluation resource budgets. Called at the start of every
	 * `evaluate()` and, for a direct `execute()` call, at its entry. Centralised
	 * so a thrown limit never leaves a stale counter behind.
	 * @private
	 */
	resetBudget() {
		this.remainingEvaluationSteps = this.maxEvaluationSteps;
		this.remainingDataSize = MAX_BUFFER_BYTES;
		this.remainingDataNodes = MAX_DATA_NODES;
		this.evaluationDepth = 0;
	}

	/**
	 * Evaluates a JavaScript expression with an optional context.
	 * @param {string} expression
	 * @param {unknown} [context]
	 * @returns
	 */
	static evaluate(expression, context) {
		const evaluator = new Evaluator(context);
		return evaluator.evaluate(expression);
	}

	/**
	 * Parses and evaluates a JavaScript expression using acorn parser.
	 * @param {string} expression - The JavaScript expression to evaluate
	 * @returns {*} The result of the evaluation
	 * @throws {SyntaxError} If the expression has invalid syntax
	 * @throws {ReferenceError} If referencing undefined variables
	 * @throws {TypeError} If performing invalid operations
	 */
	evaluate(expression) {
		if (typeof expression !== "string") {
			throw new TypeError("Expression must be a string");
		}

		if (expression.length > this.maxInputLength) {
			throw new SyntaxError(renderErrorMessage(ERROR_MESSAGES.EXPRESSION_TOO_LONG, [this.maxInputLength]));
		}

		this.source = expression;
		this.resetBudget();

		const ast = parseExpression(expression);

		// Start recursive evaluation from the root node
		this.evaluating = true;
		try {
			return this.execute(ast.body);
		} finally {
			this.evaluating = false;
			this.source = undefined;
		}
	}

	/**
	 * Executes an array of AST body nodes sequentially.
	 * @private
	 * @param {Array} body - Array of AST nodes to execute
	 * @returns {*} The result of the last executed node
	 */
	execute(body) {
		// `evaluate()` resets the budget before calling in. A direct call to this
		// method (a documented escape hatch used by tests) has no such reset, so
		// initialise on entry. Keying on `evaluating` rather than on a counter value
		// avoids the previous bug where a thrown step limit left
		// `remainingEvaluationSteps` at -1 and defeated the `=== 0` guard.
		if (!this.evaluating) {
			this.resetBudget();
		}
		let result;

		for (const node of body) {
			result = this.visit(node);
		}

		if (typeof result === "function") {
			throw new Error(renderErrorMessage(ERROR_MESSAGES.IS_NOT_ALLOWED, ["Returning functions from expressions"]));
		}

		assertBoundedData(result, "Evaluation result");

		// A leaked Promise schedules sandbox callbacks (and rejection errors)
		// in the host microtask queue, outside the caller's try/catch. Never
		// allow one to escape evaluate() as a value.
		if (result instanceof Promise) {
			throw new Error(renderErrorMessage(ERROR_MESSAGES.IS_NOT_ALLOWED, ["Returning promises from expressions"]));
		}

		// Fast path: a primitive needs no clone. structuredClone costs ~300ns
		// even for a number, which dominates short expressions, while a primitive
		// is already an immutable value with no sandbox reference to leak.
		// Symbols are deliberately excluded so they still hit the clone gate
		// below and raise the non-cloneable error.
		const resultType = typeof result;
		if (result === null || resultType === "string" || resultType === "number" || resultType === "boolean" || resultType === "undefined" || resultType === "bigint") {
			return result;
		}

		// Final gate: the return value must be cloneable, pure data. A
		// function (or any non-cloneable object) smuggled inside an object or
		// array - no matter how deeply nested - fails structuredClone with a
		// DataCloneError. Without this, closures could escape evaluate() (e.g.
		// `({ f: () => secret })`) and keep reading the evaluator's scopes
		// (and host-passed objects) long after evaluate() returned. Cloning
		// also hands the host a copy instead of a reference to sandbox
		// internals, and it rejects WeakRef/FinalizationRegistry/Proxy and
		// other host-only objects.
		try {
			return cloneData(result);
		} catch (error) {
			if (error && error.name === "DataCloneError") {
				throw new Error(renderErrorMessage(ERROR_MESSAGES.IS_NOT_ALLOWED, ["Returning non-cloneable values from expressions"]));
			}
			throw error;
		}
	}

	/**
	 * Visits an AST node and delegates to the appropriate handler based on node type.
	 * @private
	 * @param {import("acorn").Node} node - The AST node to visit
	 * @returns {*} The result of visiting the node
	 */
	visit(node) {
		this.remainingEvaluationSteps--;
		if (this.remainingEvaluationSteps < 0) {
			throw new RangeError("Evaluation step limit exceeded");
		}

		// Bound interpreter recursion depth so a deeply nested expression
		// (e.g. `[[[[...]]]]`) cannot exhaust the host call stack. The parser
		// has its own, lower practical limit, but the visitor is reached from
		// native callbacks too, so it needs an explicit ceiling.
		this.evaluationDepth++;
		if (this.evaluationDepth > this.maxDepth) {
			this.evaluationDepth--;
			throw new RangeError("Maximum evaluation depth exceeded");
		}
		try {
			switch (node.type) {
				case "ExpressionStatement": {
					return this.visit(node.expression);
				}
				case "BinaryExpression": {
					return this.handleBinaryExpression(node);
				}
				case "LogicalExpression": {
					return this.handleLogicalExpression(node);
				}
				case "UnaryExpression": {
					return this.handleUnaryExpression(node);
				}
				case "Identifier": {
					return this.handleIdentifier(node);
				}
				case "Literal": {
					// A regex literal is parsed by acorn into `node.regex`, but
					// `node.value` is a live RegExp that the sandbox would otherwise
					// hand back. Screen the pattern before it can be used.
					if (node.regex) {
						assertSafeRegExpPattern(node.regex.pattern);
					}
					return node.value;
				}
				case "MemberExpression": {
					return this.handleMemberExpression(node);
				}
				case "ArrayExpression": {
					return this.handleArrayExpression(node);
				}
				case "SpreadElement": {
					return this.handleSpreadElement(node);
				}
				case "ObjectExpression": {
					return this.handleObjectExpression(node);
				}
				case "FunctionExpression": {
					throw new SyntaxError(renderErrorMessage(ERROR_MESSAGES.IS_NOT_ALLOWED, ["Function expression"]));
				}
				case "ArrowFunctionExpression": {
					return this.handleArrowFunctionExpression(node);
				}
				case "CallExpression": {
					return this.handleCallExpression(node);
				}
				case "ConditionalExpression": {
					return this.visit(node.test) ? this.visit(node.consequent) : this.visit(node.alternate);
				}
				case "NewExpression": {
					if (node.callee.type !== "Identifier") {
						throw new Error(`Unsupported callee type '${node.callee.type}' in new expression`);
					}

					if (node.callee.name === "Function") {
						throw new Error(renderErrorMessage(ERROR_MESSAGES.IS_NOT_ALLOWED, ["new Function() constructor"]));
					}

					// Promise is fully removed from the sandbox; give a clear error
					// instead of a generic "not defined". Its executor runs
					// synchronously, but a throwing executor would turn into a
					// rejected Promise that escapes evaluate() and crashes the host.
					if (node.callee.name === "Promise") {
						throw new Error(renderErrorMessage(ERROR_MESSAGES.IS_NOT_ALLOWED, ["Promise constructor"]));
					}
					const Constructor = this.visit(node.callee);

					// 仅在存在参数时构建数组
					const args = node.arguments.length ? node.arguments.map((arg) => this.visit(arg)) : [];
					this.assertBoundedConstruction(Constructor, args);

					return new Constructor(...args);
				}
				case "ChainExpression": {
					return this.visit(node.expression);
				}
				case "TemplateLiteral": {
					return this.handleTemplateLiteral(node);
				}
				case "ThisExpression": {
					throw new SyntaxError(renderErrorMessage(ERROR_MESSAGES.IS_NOT_ALLOWED, ["'this' expression"]));
				}
				case "WithStatement": {
					throw new SyntaxError(renderErrorMessage(ERROR_MESSAGES.IS_NOT_ALLOWED, ["'with' statement"]));
				}
				default: {
					let content = this.source.slice(node.start, node.end);

					if (content.length > 20) {
						content = content.slice(0, 17) + "...";
					}

					throw new SyntaxError(`'${content}'` + " " + renderErrorMessage(ERROR_MESSAGES.IS_INVALID_SYNTAX, [content]));
				}
			}
		} finally {
			this.evaluationDepth--;
		}
	}

	/**
	 * Handles binary expressions (arithmetic and comparison operations).
	 * @param {import('acorn').BinaryExpression} node
	 * @private
	 */
	handleBinaryExpression(node) {
		const op = node.operator;
		const left = this.visit(node.left);
		const right = this.visit(node.right);
		if (op === "+" && (typeof left === "string" || typeof right === "string")) {
			if (String(left).length + String(right).length > MAX_STRING_LENGTH) {
				throw new RangeError("String result exceeds the maximum allowed length");
			}
		}
		if (typeof left === "bigint" && typeof right === "bigint") {
			if (op === "**" && (right > MAX_BIGINT_EXPONENT || right < 0n)) {
				throw new RangeError(`BigInt exponent must be between 0 and ${MAX_BIGINT_EXPONENT}`);
			}
			const leftBits = left.toString(2).length;
			const rightBits = right.toString(2).length;
			if (
				(op === "**" && leftBits * Number(right) > MAX_BIGINT_BITS) ||
				(op === "<<" && right > BigInt(MAX_BIGINT_BITS)) ||
				(op === "<<" && right >= 0n && leftBits + Number(right) > MAX_BIGINT_BITS) ||
				(op === "*" && leftBits + rightBits > MAX_BIGINT_BITS) ||
				((op === "+" || op === "-") && Math.max(leftBits, rightBits) + 1 > MAX_BIGINT_BITS)
			) {
				throw new RangeError("BigInt result exceeds the maximum allowed size");
			}
		}

		const apply = BINARY_OPERATION_MAP.get(op);
		if (apply !== undefined) {
			return apply(left, right);
		}

		throw new SyntaxError(`Unsupported operator: ${node.operator}`);
	}

	/**
	 * Bounds a regular-expression pattern. There is no execution-time limit on
	 * a native RegExp, so an oversized source/flags string is rejected up front
	 * and a pattern with catastrophic-backtracking structure is refused, rather
	 * than allowed to build a pathological matcher.
	 * @private
	 */
	assertBoundedRegExp(args) {
		if (typeof args[0] === "string" && args[0].length > MAX_REGEXP_SOURCE_LENGTH) {
			throw new RangeError("RegExp source exceeds the maximum allowed length");
		}
		if (typeof args[1] === "string" && args[1].length > MAX_REGEXP_FLAGS_LENGTH) {
			throw new RangeError("RegExp flags exceed the maximum allowed length");
		}
		assertSafeRegExpPattern(args[0]);
	}

	assertBoundedConstruction(Constructor, args) {
		if (Constructor === RegExp) {
			this.assertBoundedRegExp(args);
		}
		const size = args[0];
		if (Constructor === Array && args.length === 1 && typeof size === "number" && size > MAX_ARRAY_LENGTH) {
			throw new RangeError("Array length exceeds the maximum allowed length");
		}
		if (Constructor === ArrayBuffer && (size > MAX_BUFFER_BYTES || args[1]?.maxByteLength > MAX_BUFFER_BYTES)) {
			throw new RangeError("ArrayBuffer size exceeds the maximum allowed size");
		}
		if (Constructor === DataView && size instanceof ArrayBuffer && size.byteLength > MAX_BUFFER_BYTES) {
			throw new RangeError("DataView size exceeds the maximum allowed size");
		}
		if (Constructor === Map || Constructor === Set) {
			const collectionSize = typeof size === "string" || Array.isArray(size) ? size.length : size?.size ?? size?.length;
			if (typeof collectionSize === "number" && collectionSize > MAX_ARRAY_LENGTH) {
				throw new RangeError("Collection source exceeds the maximum allowed size");
			}
		}
		if (isTypedArrayConstructor(Constructor)) {
			let byteLength;
			if (size instanceof ArrayBuffer) {
				const offset = args[1] ?? 0;
				const elementCount = args[2] ?? Math.floor((size.byteLength - offset) / Constructor.BYTES_PER_ELEMENT);
				byteLength = elementCount * Constructor.BYTES_PER_ELEMENT;
			} else {
				const elementCount = typeof size === "number" ? size : size?.length ?? 0;
				byteLength = elementCount * Constructor.BYTES_PER_ELEMENT;
			}
			if (byteLength > MAX_BUFFER_BYTES) {
				throw new RangeError("Typed array size exceeds the maximum allowed size");
			}
		}
	}

	/**
	 * Handles logical expressions (&&, ||, ??).
	 * Implements proper short-circuit evaluation for performance.
	 * @private
	 */
	handleLogicalExpression(node) {
		switch (node.operator) {
			case "&&": {
				const left = this.visit(node.left);
				return left ? this.visit(node.right) : left;
			}
			case "||": {
				const left = this.visit(node.left);
				return left ? left : this.visit(node.right);
			}
			case "??": {
				const left = this.visit(node.left);
				return left !== null && left !== undefined ? left : this.visit(node.right);
			}
			default: {
				throw new SyntaxError(`Unsupported logical operator: ${node.operator}`);
			}
		}
	}

	/**
	 * Handles unary expressions (-, +, !, ~, typeof, void).
	 * @private
	 */
	handleUnaryExpression(node) {
		switch (node.operator) {
			case "-": {
				return -this.visit(node.argument);
			}
			case "+": {
				return +this.visit(node.argument);
			}
			case "!": {
				return !this.visit(node.argument);
			}
			case "~": {
				return ~this.visit(node.argument);
			}
			case "typeof": {
				return typeof this.visit(node.argument);
			}
			case "void": {
				return void this.visit(node.argument);
			}
			case "delete": {
				throw new SyntaxError(renderErrorMessage(ERROR_MESSAGES.IS_NOT_ALLOWED, ["Delete operator"]));
			}
			default: {
				throw new SyntaxError(`Unsupported unary operator: ${node.operator}`);
			}
		}
	}

	/**
	 * Handles identifier (variable) lookups in the scope chain.
	 * @private
	 */
	handleIdentifier(node) {
		const name = node.name;
		// Indexed loop: `for...of` allocates an iterator per lookup, and identifier
		// resolution is the most frequent visitor call.
		const scopes = this.scopes;
		for (let i = 0; i < scopes.length; i++) {
			const scope = scopes[i];
			if (Object.hasOwn(scope, name)) {
				return scope[name];
			}
		}

		throw new ReferenceError(renderErrorMessage(ERROR_MESSAGES.IS_NOT_DEFINED, [name]));
	}

	/**
	 * Handles member expressions (property access like obj.prop or obj[prop]).
	 * @private
	 */
	handleMemberExpression(node, objectValue = NO_OBJECT) {
		const object = objectValue === NO_OBJECT ? this.visit(node.object) : objectValue;
		// Determine property name: either identifier name or computed value
		const isStaticProperty = node.property.type === "Identifier" && !node.computed;
		const property = isStaticProperty ? node.property.name : this.visit(node.property);

		// Reading `.stack` on an Error instance forces V8 to materialize the
		// stack, which invokes a host-installed Error.prepareStackTrace with
		// sandbox-owned values. Block it *before* any property access, since
		// even the prototype check below would trigger the getter.
		if (property === "stack" && object instanceof Error) {
			throw new Error(renderErrorMessage(ERROR_MESSAGES.IS_NOT_ALLOWED, ["Accessing error stack"]));
		}

		if (object === null || object === undefined) {
			// optional chaining
			if (node.optional) {
				return void 0;
			}
			throw new TypeError(renderErrorMessage(ERROR_MESSAGES.CAN_NOT_READ_PROPERTY, [object, property]));
		}

		// Read the property once: the guards below all consume the same value, and a
		// getter must not run (or run twice) just to be checked. Doing this after the
		// null check also avoids touching `__proto__` on a null/undefined receiver.
		const result = object[property];

		// The Function constructor must never be reachable from an expression.
		// If it escapes as a value, native callbacks (e.g. Promise.then,
		// Array.prototype.map) invoke it outside the interpreter's call path,
		// enabling arbitrary host code execution. This is a structural guard:
		// no matter how many `.constructor` hops an expression takes, the
		// final value can never be `Function` (or its prototype).
		if (result === Function || result === Function.prototype) {
			throw new Error(renderErrorMessage(ERROR_MESSAGES.IS_NOT_ALLOWED, ["Function constructor"]));
		}

		// Prevent access to prototype properties. The comparison must be guarded
		// against a null/undefined prototype: for a null-prototype object
		// (`Object.create(null)`) `object[property]` and `object.__proto__` are
		// both `undefined`, and `undefined === undefined` would otherwise reject
		// every missing property with a misleading "prototype" error.
		const prototype = object.__proto__;
		if (prototype !== undefined && result === prototype) {
			throw new Error(renderErrorMessage(ERROR_MESSAGES.IS_NOT_ALLOWED, ["Accessing prototype properties"]));
		}

		return result;
	}

	/**
	 * Handles array literal expressions.
	 * @private
	 */
	handleArrayExpression(node) {
		const result = [];

		for (let i = 0; i < node.elements.length; i++) {
			const element = node.elements[i];

			// Array holes (`[1, , 3]`) are represented as null elements by
			// acorn. Preserve them instead of crashing on node.type access.
			if (element === null) {
				result.length++;
				continue;
			}

			const value = this.visit(element);

			if (element.type === "SpreadElement") {
				this.assertBoundedSpread(result.length, value);
				result.push(...value);
			} else {
				result.push(value);
			}
		}

		return result;
	}

	assertBoundedSpread(currentLength, value) {
		const size = typeof value === "string" || Array.isArray(value) ? value.length : value?.size;
		if (typeof size === "number" && currentLength + size > MAX_ARRAY_LENGTH) {
			throw new RangeError("Spread value exceeds the maximum allowed length");
		}
	}

	/**
	 * Handles object literal expressions.
	 * @returns
	 */
	handleObjectExpression(node) {
		const obj = {};
		let spreadPropertyCount = 0;
		for (const prop of node.properties) {
			if (prop.type === "SpreadElement") {
				const spreadValue = this.visit(prop.argument);
				spreadPropertyCount += Object.keys(spreadValue).length;
				if (spreadPropertyCount > MAX_ARRAY_LENGTH) {
					throw new RangeError("Object spread exceeds the maximum allowed property count");
				}
				Object.assign(obj, spreadValue);
				continue;
			}
			// Computed keys must be *evaluated* (`{ [1 + 1]: v }` -> key "2"),
			// not taken from the property name. Non-computed keys keep the
			// literal `__proto__: v` semantics (which sets the prototype via
			// the Object.prototype.__proto__ setter), while computed keys are
			// plain properties: `{ ["__proto__"]: v }` must NOT touch the
			// prototype.
			const key = prop.computed ? this.visit(prop.key) : prop.key.name || prop.key.value;
			const value = this.visit(prop.value);
			if (prop.computed) {
				Object.defineProperty(obj, key, { value, writable: true, enumerable: true, configurable: true });
			} else {
				obj[key] = value;
			}
		}
		return obj;
	}

	handleSpreadElement(node) {
		return this.visit(node.argument);
	}

	/**
	 * Handles arrow function expressions.
	 * Creates a closure that captures the current scope and executes the function body
	 * with parameters bound to a new scope.
	 * @private
	 */
	handleArrowFunctionExpression(node) {
		// Only simple identifier parameters are supported. A destructuring,
		// default (`a = 1`) or rest (`...a`) parameter is not an Identifier, so
		// `param.name` would be `undefined` and the binding would be written to a
		// property literally named "undefined" — silently mis-binding the argument
		// and shadowing the `undefined` global inside the body. Reject such a
		// signature up front instead of evaluating it incorrectly.
		for (const param of node.params) {
			if (param.type !== "Identifier") {
				throw new SyntaxError(renderErrorMessage(ERROR_MESSAGES.IS_NOT_ALLOWED, ["Destructuring, default, and rest parameters"]));
			}
		}
		return (...args) => {
			// Create new scope with parameters bound to arguments
			const newScope = {};
			const paramCount = node.params.length;
			for (let i = 0; i < paramCount; i++) {
				newScope[node.params[i].name] = args[i];
			}

			// Push new scope, evaluate body, then pop scope. The scope must be
			// popped even when the body throws: a leaked scope would make the
			// parameter bindings visible to subsequent evaluations on the same
			// instance.
			this.scopes.unshift(newScope);
			try {
				const result = this.visit(node.body);
				this.consumeEvaluationValue(result);
				return result;
			} finally {
				this.scopes.shift();
			}
		};
	}

	consumeEvaluationValue(value) {
		const { dataSize, dataNodes } = assertBoundedData(value, "Intermediate evaluation result");
		this.remainingDataSize -= dataSize;
		this.remainingDataNodes -= dataNodes;
		if (this.remainingDataSize < 0 || this.remainingDataNodes < 0) {
			throw new RangeError("Evaluation allocation budget exceeded");
		}
	}

	/**
	 * Handles function call expressions, including optional chaining.
	 * @private
	 */
	handleCallExpression(node) {
		const isOptional = node.optional || (node.callee.type === "MemberExpression" && node.callee.optional);
		let func;
		let target = null;

		if (node.callee.type === "MemberExpression") {
			// Evaluate the object expression exactly once, then resolve the
			// property through handleMemberExpression so that all of its
			// guards (.stack access, prototype access, Function constructor)
			// still apply. Visiting the whole callee and then the object again
			// would double-evaluate side-effecting expressions such as
			// `new Date(1000).getTime()` or `f().g()`.
			target = this.visit(node.callee.object);
			func = this.handleMemberExpression(node.callee, target);
		} else {
			func = this.visit(node.callee);
		}

		if ((func === undefined || func === null) && isOptional) {
			return void 0;
		}

		if (func === Function) {
			throw new Error(renderErrorMessage(ERROR_MESSAGES.IS_NOT_ALLOWED, ["Function constructor"]));
		}
		// Error.prepareStackTrace is a host-installed callback. It must be
		// checked dynamically: the blocked-methods map is built lazily on first
		// use, so a host that installs the callback *after* that point would
		// otherwise evade the static blocklist. The `typeof` guard matters: on
		// runtimes that leave `Error.prepareStackTrace` undefined (Node 18, 24),
		// a bare identity test also matches a non-function callee (`undefined`),
		// which would mask the real "is not a function" error.
		if (typeof func === "function" && func === Error.prepareStackTrace) {
			throw new Error(renderErrorMessage(ERROR_MESSAGES.IS_NOT_ALLOWED, ["Error.prepareStackTrace"]));
		}

		const blockedPath = getBlockedMethods().get(func);
		if (blockedPath !== undefined) {
			throw new Error(renderErrorMessage(ERROR_MESSAGES.IS_NOT_ALLOWED, [blockedPath]));
		}
		// Typed-array mutators live on `%TypedArray%.prototype`, which the
		// own-property walk in `getBlockedMethods` never reaches, so resolve
		// them against the real prototype functions here.
		if (TYPED_ARRAY_MUTATORS.has(func)) {
			throw new Error(renderErrorMessage(ERROR_MESSAGES.IS_NOT_ALLOWED, [`TypedArray.prototype.${TYPED_ARRAY_MUTATORS.get(func)}`]));
		}

		// 仅在存在参数时构建数组
		const args = (() => {
			if (node.arguments.length === 0) {
				return [];
			}

			let result = [];

			for (let i = 0; i < node.arguments.length; i++) {
				const element = node.arguments[i];
				const value = this.visit(element);

				if (element.type === "SpreadElement") {
					this.assertBoundedSpread(result.length, value);
					result.push(...value);
				} else {
					result.push(value);
				}
			}

			return result;
		})();

		// Defense in depth: even if a `Function` reference were somehow
		// produced by an expression, it must not be passed as an argument.
		// Native methods (Promise.then, Array.prototype.map, ...) would
		// invoke it in the host runtime, outside this interpreter's checks.
		if (args.some((arg) => arg === Function)) {
			throw new Error(renderErrorMessage(ERROR_MESSAGES.IS_NOT_ALLOWED, ["Function constructor"]));
		}
		if (typeof target === "string") {
			if (String.prototype.repeat && func === String.prototype.repeat && target.length * Number(args[0]) > MAX_STRING_LENGTH) {
				throw new RangeError("String result exceeds the maximum allowed length");
			}
			if ((String.prototype.padStart && func === String.prototype.padStart || func === String.prototype.padEnd) && Number(args[0]) > MAX_STRING_LENGTH) {
				throw new RangeError("String result exceeds the maximum allowed length");
			}
			if (String.prototype.concat && func === String.prototype.concat) {
				const resultLength = target.length + args.reduce((length, value) => length + String(value).length, 0);
				if (resultLength > MAX_STRING_LENGTH) {
					throw new RangeError("String result exceeds the maximum allowed length");
				}
			}
			if ((String.prototype.replace && func === String.prototype.replace) || (String.prototype.replaceAll && func === String.prototype.replaceAll)) {
				const all = func === String.prototype.replaceAll;
				const search = args[0];
				const replacement = args[1];
				if (typeof replacement === "function") {
					throw new Error("Only literal string replacements are allowed");
				}
				// `$&`, `` $` ``, `$'` and `$$` expand against the matched text, so a
				// tiny pattern can be amplified into an arbitrarily large result. This
				// must be rejected for string *and* RegExp patterns: the native engine
				// builds the whole expanded string before any post-hoc length check, so
				// a check that only covered string patterns left a memory-exhaustion
				// hole (`"a".repeat(1e5).replace(/a/g, "$&".repeat(1000))`).
				if (typeof replacement === "string" && /\$(?:[$&'`])/u.test(replacement)) {
					throw new Error("Only literal string replacements are allowed");
				}
				let matchCount;
				if (typeof search === "string") {
					if (target.length * Math.max(1, search.length) > 10000000) {
						throw new RangeError("String operation exceeds the maximum work limit");
					}
					matchCount = countLiteralMatches(target, search, all);
				} else if (search instanceof RegExp) {
					// `replace` with a *global* pattern also replaces every match, so it
					// needs the full count just like `replaceAll` - otherwise a large
					// replacement string is under-counted and the native engine allocates
					// the whole expanded result before the boundary check.
					matchCount = countRegExpMatches(target, search, all || search.flags.includes("g"));
				} else {
					matchCount = 0;
				}
				if (target.length + matchCount * String(replacement).length > MAX_STRING_LENGTH) {
					throw new RangeError("String result exceeds the maximum allowed length");
				}
			}
			if (func === String.prototype.split) {
				if (args[0] === "" && target.length > MAX_ARRAY_LENGTH) {
					throw new RangeError("Split result exceeds the maximum allowed length");
				}
				if (typeof args[0] === "string" && args[0] !== "" && countLiteralMatches(target, args[0], true) >= MAX_ARRAY_LENGTH) {
					throw new RangeError("Split result exceeds the maximum allowed length");
				}
				// A RegExp separator splits on every match, so it must be bounded the
				// same way as a string separator; otherwise `split(/a/)` on a large
				// string builds an array far past the configured entry limit.
				if (args[0] instanceof RegExp && countRegExpMatches(target, args[0], true) >= MAX_ARRAY_LENGTH) {
					throw new RangeError("Split result exceeds the maximum allowed length");
				}
			}
		}
		if (func === RegExp) {
			this.assertBoundedRegExp(args);
		}
		// A regex can reach a native method without passing the construction-time
		// screen: a host-supplied `RegExp` in the context, or a string argument to
		// `match`/`matchAll`/`search` (which the host compiles internally). Screen
		// it here, right before the call.
		assertSafeRegExpInvocation(func, target, args);
		if ((target === Array || isTypedArrayConstructor(target)) && func === target.from) {
			const source = args[0];
			const size = typeof source === "string" || Array.isArray(source) ? source.length : source?.size ?? source?.length;
			if (typeof size === "number" && size > MAX_ARRAY_LENGTH) {
				throw new RangeError("Array.from source exceeds the maximum allowed length");
			}
		}

		if (typeof func !== "function") {
			const calledString = getNodeString(node.callee);
			throw new TypeError(renderErrorMessage(ERROR_MESSAGES.IS_NOT_FUNCTION, [calledString]));
		}

		const result = func.apply(target, args);

		// Defense in depth: never let a Promise escape as a call result. Its
		// settlement callbacks run in the host microtask queue, where errors
		// bypass the caller's synchronous try/catch entirely.
		if (result instanceof Promise) {
			throw new Error(renderErrorMessage(ERROR_MESSAGES.IS_NOT_ALLOWED, ["Returning promises from expressions"]));
		}

		return result;
	}

	/**
	 * Handles template literal expressions.
	 * More efficient implementation that interleaves quasis and expressions without sorting.
	 * @private
	 */
	handleTemplateLiteral(node) {
		let result = "";
		const expressionCount = node.expressions.length;

		for (let i = 0; i < node.quasis.length; i++) {
			result += node.quasis[i].value.raw;
			if (i < expressionCount) {
				result += this.visit(node.expressions[i]);
			}
		}

		return result;
	}
}

/**
 *
 * @param {import('acorn').Node} node
 * @returns
 */
export function getNodeString(node) {
	switch (node.type) {
		case "Identifier": {
			return node.name;
		}
		case "Literal": {
			return node.raw;
		}
		case "ArrayExpression": {
			return `[${node.elements.map((child) => (child === null ? "" : getNodeString(child))).join(",")}]`;
		}
		case "ObjectExpression": {
			// if keys is empty
			if (node.properties.length === 0) {
				return "{}";
			}

			return "{(intermediate value)}";
		}
		case "MemberExpression": {
			const objectStr = getNodeString(node.object);
			const propertyStr = getNodeString(node.property);

			if (node.computed) {
				return `${objectStr}[${propertyStr}]`;
			}
			return `${objectStr}.${propertyStr}`;
		}
		default: {
			return null;
		}
	}
}
