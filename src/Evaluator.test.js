import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";
import { captureSync } from "capture-stdio.js";

import { Evaluator, getNodeString } from "./Evaluator.js";
import { blockedGlobalBuiltIns } from "./block.js";

/**
 * @type {Evaluator}
 */
let evaluator;

beforeEach(() => {
	evaluator = new Evaluator({ a: 5, b: 10, x: 15 });
});

describe("Operators", () => {
	describe("Arithmetic Operators", () => {
		test("should perform basic arithmetic operations", () => {
			assert.equal(evaluator.evaluate("1 + 2"), 3);
			assert.equal(evaluator.evaluate("10 - 4"), 6);
			assert.equal(evaluator.evaluate("3 * 3"), 9);
			assert.equal(evaluator.evaluate("8 / 2"), 4);
			assert.equal(evaluator.evaluate("2 % 4"), 2);
			assert.equal(evaluator.evaluate("2 ** 3"), 8);
		});

		test("should handle parentheses precedence", () => {
			assert.equal(evaluator.evaluate("(1 + 2) * 3"), 9);
			assert.equal(evaluator.evaluate("10 / (2 + 3)"), 2);
		});
	});

	describe("Comparison Operators", () => {
		test("should perform equality comparisons", () => {
			assert.equal(evaluator.evaluate("5 == 5"), true);
			assert.equal(evaluator.evaluate("5 === 5"), true);
			assert.equal(evaluator.evaluate("5 != 6"), true);
			assert.equal(evaluator.evaluate("5 !== 6"), true);
		});

		test("should perform relational comparisons", () => {
			assert.equal(evaluator.evaluate("5 > 3"), true);
			assert.equal(evaluator.evaluate("5 >= 5"), true);
			assert.equal(evaluator.evaluate("3 < 5"), true);
			assert.equal(evaluator.evaluate("3 <= 5"), true);
		});

		test("should handle type coercion in comparisons", () => {
			assert.equal(evaluator.evaluate('5 == "5"'), true);
			assert.equal(evaluator.evaluate('5 === "5"'), false);
			assert.equal(evaluator.evaluate('5 != "6"'), true);
			assert.equal(evaluator.evaluate('5 !== "5"'), true);
		});
	});

	describe("Logical Operators", () => {
		test("should perform logical AND, OR, and NOT", () => {
			assert.equal(evaluator.evaluate("true && false"), false);
			assert.equal(evaluator.evaluate("true || false"), true);
			assert.equal(evaluator.evaluate("!false"), true);
		});

		test("should handle complex logical expressions", () => {
			assert.equal(evaluator.evaluate("true && (false || true)"), true);
			assert.equal(evaluator.evaluate("(true || false) && false"), false);
		});

		test("should support nullish coalescing operator", () => {
			assert.equal(evaluator.evaluate("undefined ?? true"), true);
			assert.equal(evaluator.evaluate("null ?? true"), true);
		});

		test("should short-circuit logical operations", () => {
			assert.equal(evaluator.evaluate("false && foo.bar"), false);
			assert.equal(evaluator.evaluate("true || foo.bar"), true);
		});

		test("should handle nullish coalescing with various falsy values", () => {
			assert.equal(evaluator.evaluate("null ?? 42"), 42);
			assert.equal(evaluator.evaluate("undefined ?? 42"), 42);
			assert.equal(evaluator.evaluate("0 ?? 42"), 0);
			assert.equal(evaluator.evaluate('"" ?? 42'), "");
			assert.equal(evaluator.evaluate("false ?? 42"), false);
			assert.equal(evaluator.evaluate("NaN ?? 42"), NaN);
		});
	});

	describe("Bitwise Operators", () => {
		test("should perform bitwise operations", () => {
			assert.equal(evaluator.evaluate("5 & 3"), 1);
			assert.equal(evaluator.evaluate("5 | 3"), 7);
			assert.equal(evaluator.evaluate("5 ^ 3"), 6);
			assert.equal(evaluator.evaluate("~5"), -6);
		});

		test("should perform bitwise shift operations", () => {
			assert.equal(evaluator.evaluate("5 << 1"), 10);
			assert.equal(evaluator.evaluate("5 >> 1"), 2);
			assert.equal(evaluator.evaluate("5 >>> 1"), 2);
			assert.equal(evaluator.evaluate("5 >>> 0"), 5);
		});
	});

	describe("Unary Operators", () => {
		test("should handle unary plus and minus", () => {
			assert.equal(evaluator.evaluate("-5"), -5);
			assert.equal(evaluator.evaluate("+5"), 5);
		});

		test("should handle logical NOT", () => {
			assert.equal(evaluator.evaluate("!false"), true);
		});

		test("should handle void operator", () => {
			assert.equal(evaluator.evaluate("void 5"), undefined);
		});

		test("should handle typeof operator", () => {
			assert.equal(evaluator.evaluate("typeof 5"), "number");
		});
	});

	describe("Ternary Operator", () => {
		test("should evaluate ternary expressions", () => {
			assert.equal(evaluator.evaluate("true ? 1 : 2"), 1);
			assert.equal(evaluator.evaluate("false ? 1 : 2"), 2);
		});

		test("should handle nested ternary expressions", () => {
			assert.equal(evaluator.evaluate("true ? (true ? 1 : 2) : 3"), 1);
			assert.equal(evaluator.evaluate("false ? 1 : (true ? 2 : 3)"), 2);
			assert.equal(evaluator.evaluate("true ? 1 : false ? 2 : 3"), 1);
			assert.equal(evaluator.evaluate('1 > 2 ? "a" : 2 > 1 ? "b" : "c"'), "b");
		});
	});
});

describe("Data Types", () => {
	describe("Numbers", () => {
		test("should handle special numeric values", () => {
			assert.equal(evaluator.evaluate("Infinity"), Infinity);
			assert.equal(evaluator.evaluate("-Infinity"), -Infinity);
			assert.equal(evaluator.evaluate("Infinity + 1"), Infinity);
			assert.equal(evaluator.evaluate("Infinity - Infinity"), NaN);
			assert.equal(evaluator.evaluate("Infinity / Infinity"), NaN);
			assert.equal(evaluator.evaluate("0 / 0"), NaN);
		});

		test("should handle NaN and Infinity checks", () => {
			assert.equal(evaluator.evaluate("isNaN(NaN)"), true);
			assert.equal(evaluator.evaluate("isNaN(0)"), false);
			assert.equal(evaluator.evaluate("isFinite(100)"), true);
			assert.equal(evaluator.evaluate("isFinite(Infinity)"), false);
			assert.equal(evaluator.evaluate("isFinite(NaN)"), false);
		});

		test("should handle negative zero", () => {
			assert.equal(evaluator.evaluate("-0"), -0);
			assert.equal(evaluator.evaluate("-0 === 0"), true);
			assert.equal(evaluator.evaluate("1 / -0"), -Infinity);
			assert.equal(evaluator.evaluate("1 / 0"), Infinity);
		});

		test("should handle very large numbers", () => {
			assert.equal(evaluator.evaluate("1e308"), 1e308);
			assert.equal(evaluator.evaluate("1e309"), Infinity);
			assert.equal(evaluator.evaluate("Number.MAX_VALUE"), Number.MAX_VALUE);
			assert.equal(evaluator.evaluate("Number.MIN_VALUE"), Number.MIN_VALUE);
			assert.equal(evaluator.evaluate("Number.MAX_SAFE_INTEGER"), Number.MAX_SAFE_INTEGER);
			assert.equal(evaluator.evaluate("Number.MIN_SAFE_INTEGER"), Number.MIN_SAFE_INTEGER);
		});

		test("should parse and convert numbers", () => {
			assert.equal(evaluator.evaluate('parseInt("123")'), 123);
			assert.equal(evaluator.evaluate('parseInt("123.45")'), 123);
			assert.equal(evaluator.evaluate('parseInt("0x10")'), 16);
			assert.equal(evaluator.evaluate('parseFloat("123.45")'), 123.45);
			assert.equal(evaluator.evaluate('Number("123")'), 123);
			assert.equal(evaluator.evaluate('Number("123.45")'), 123.45);
			assert.equal(evaluator.evaluate("Number(true)"), 1);
			assert.equal(evaluator.evaluate("Number(false)"), 0);
			assert.equal(evaluator.evaluate("Number(null)"), 0);
			assert.equal(evaluator.evaluate('isNaN(Number("abc"))'), true);
		});
	});

	describe("Strings", () => {
		test("should handle string operations", () => {
			const evaluator = new Evaluator({ str: "Hello World" });
			assert.equal(evaluator.evaluate('"Hello" + " " + "World"'), "Hello World");
			assert.equal(evaluator.evaluate("str.toUpperCase()"), "HELLO WORLD");
			assert.equal(evaluator.evaluate("str.toLowerCase()"), "hello world");
		});

		test("should handle string methods", () => {
			const evaluator = new Evaluator({ str: "Hello World" });
			assert.equal(evaluator.evaluate("str.substring(0, 5)"), "Hello");
			assert.equal(evaluator.evaluate("str.slice(6)"), "World");
			assert.equal(evaluator.evaluate('str.indexOf("World")'), 6);
			assert.equal(evaluator.evaluate('str.includes("World")'), true);
			assert.equal(evaluator.evaluate('str.startsWith("Hello")'), true);
			assert.equal(evaluator.evaluate('str.endsWith("World")'), true);
			assert.equal(evaluator.evaluate('str.replace("World", "JS")'), "Hello JS");
			assert.equal(evaluator.evaluate('str.split(" ").length'), 2);
		});

		test("should handle string manipulation methods", () => {
			assert.equal(evaluator.evaluate('"  spaces  ".trim()'), "spaces");
			assert.equal(evaluator.evaluate('"abc".repeat(3)'), "abcabcabc");
			assert.equal(evaluator.evaluate('"abc".padStart(5, "0")'), "00abc");
			assert.equal(evaluator.evaluate('"abc".padEnd(5, "0")'), "abc00");
		});

		test("should handle string conversion", () => {
			assert.equal(evaluator.evaluate("String(123)"), "123");
			assert.equal(evaluator.evaluate("String(true)"), "true");
			assert.equal(evaluator.evaluate("String(null)"), "null");
			assert.equal(evaluator.evaluate("String(undefined)"), "undefined");
			assert.equal(evaluator.evaluate("String([1, 2, 3])"), "1,2,3");
		});
	});

	describe("Arrays", () => {
		test("should create and access arrays", () => {
			assert.deepEqual(evaluator.evaluate("[1, 2, 3]"), [1, 2, 3]);
		});

		test("should handle array iteration methods", () => {
			const evaluator = new Evaluator({ arr: [1, 2, 3, 4, 5] });
			assert.deepEqual(evaluator.evaluate("[1, 2].map(v => v + 1)"), [2, 3]);
			assert.deepEqual(evaluator.evaluate("arr.filter(x => x > 2)"), [3, 4, 5]);
			assert.equal(evaluator.evaluate("arr.reduce((a, b) => a + b, 0)"), 15);
		});

		test("should handle array search methods", () => {
			const evaluator = new Evaluator({ arr: [1, 2, 3, 4, 5] });
			assert.equal(evaluator.evaluate("arr.find(x => x > 3)"), 4);
			assert.equal(evaluator.evaluate("arr.findIndex(x => x > 3)"), 3);
			assert.equal(evaluator.evaluate("arr.some(x => x > 4)"), true);
			assert.equal(evaluator.evaluate("arr.every(x => x > 0)"), true);
			assert.equal(evaluator.evaluate("arr.includes(3)"), true);
			assert.equal(evaluator.evaluate("arr.indexOf(3)"), 2);
			assert.equal(evaluator.evaluate("arr.lastIndexOf(3)"), 2);
		});

		test("should handle array manipulation methods", () => {
			const evaluator = new Evaluator({ arr: [1, 2, 3, 4, 5] });
			assert.deepEqual(evaluator.evaluate("arr.slice(1, 3)"), [2, 3]);
			assert.deepEqual(evaluator.evaluate("arr.concat([6, 7])"), [1, 2, 3, 4, 5, 6, 7]);
			assert.deepEqual(evaluator.evaluate('arr.join("-")'), "1-2-3-4-5");
			assert.deepEqual(evaluator.evaluate("[1, [2, [3, 4]]].flat()"), [1, 2, [3, 4]]);
			assert.deepEqual(evaluator.evaluate("[1, [2, [3, 4]]].flat(2)"), [1, 2, 3, 4]);
			assert.deepEqual(evaluator.evaluate("[1, 2, 3].flatMap(x => [x, x * 2])"), [1, 2, 2, 4, 3, 6]);
		});

		test("should handle array holes", () => {
			const evaluator = new Evaluator({ sparse: [1, , 3] });
			assert.equal(evaluator.evaluate("sparse.length"), 3);
			assert.equal(evaluator.evaluate("sparse[1]"), undefined);
			assert.equal(evaluator.evaluate("sparse[0]"), 1);
			assert.equal(evaluator.evaluate("sparse[2]"), 3);
		});

		test("should preserve holes in array literals", () => {
			// `[1,,3]` must keep the hole at index 1 (length 3, no own
			// property "1") instead of crashing or collapsing the array.
			const result = evaluator.evaluate("[1,,3]");
			assert.equal(result.length, 3);
			assert.equal(1 in result, false, "index 1 must remain a hole");
			assert.equal(result[1], undefined);
			assert.equal(result[0], 1);
			assert.equal(result[2], 3);
			assert.deepEqual(Array.from(result), [1, undefined, 3]);
		});
	});

	describe("Objects", () => {
		test("should create object literals", () => {
			assert.deepEqual(evaluator.evaluate("({ a: 1, b: 2 })"), { a: 1, b: 2 });
			assert.deepEqual(evaluator.evaluate("({ x: 10, y: { z: 20 } })"), { x: 10, y: { z: 20 } });
		});

		test("should handle Object methods", () => {
			const evaluator = new Evaluator({ obj: { a: 1, b: 2, c: 3 } });
			assert.deepEqual(evaluator.evaluate("Object.keys(obj)"), ["a", "b", "c"]);
			assert.deepEqual(evaluator.evaluate("Object.values(obj)"), [1, 2, 3]);
			assert.deepEqual(evaluator.evaluate("Object.entries(obj)"), [
				["a", 1],
				["b", 2],
				["c", 3],
			]);
			assert.equal(evaluator.evaluate("Object.keys(obj).length"), 3);
			assert.equal(evaluator.evaluate('"a" in obj'), true);
		});

		test("should handle computed property names", () => {
			const evaluator = new Evaluator({ key: "myKey" });
			assert.deepEqual(evaluator.evaluate("({ [key]: 42 })"), { myKey: 42 });
			assert.deepEqual(evaluator.evaluate('({ ["computed"]: 123 })'), { computed: 123 });
			assert.deepEqual(evaluator.evaluate("({ [1 + 1]: 'two' })"), { 2: "two" });
		});

		test("should treat a computed __proto__ key as a plain property", () => {
			// Per JS semantics, a *computed* `["__proto__"]` key is a regular
			// own property and must NOT trigger the prototype setter (which
			// would let the sandbox pollute Object.prototype). Only a literal
			// `__proto__: v` key goes through the setter - and the evaluator
			// writes literal keys via defineProperty-like assignment that the
			// sandbox cannot use to reach the host prototype chain.
			const result = evaluator.evaluate('({ ["__proto__"]: 1 })');
			assert.equal(Object.getPrototypeOf(result), Object.prototype, "computed __proto__ must not change the prototype");
			assert.equal(Object.prototype.hasOwnProperty.call(result, "__proto__"), true);
			assert.equal(result["__proto__"], 1);
			assert.equal(Object.getPrototypeOf(evaluator.evaluate('({ ["__proto__"]: { polluted: true } })')), Object.prototype);
			assert.equal(({}).polluted, undefined, "host Object.prototype must stay clean");
		});
	});

	describe("BigInt", () => {
		test("should handle BigInt operations", () => {
			assert.equal(evaluator.evaluate("BigInt(123)"), 123n);
			assert.equal(evaluator.evaluate('BigInt("999999999999999999")'), 999999999999999999n);
			assert.equal(evaluator.evaluate("BigInt(123) + BigInt(456)"), 579n);
			assert.equal(evaluator.evaluate("BigInt(10) * BigInt(20)"), 200n);
			assert.equal(evaluator.evaluate("BigInt(100) / BigInt(3)"), 33n);
			assert.equal(evaluator.evaluate("BigInt(100) % BigInt(3)"), 1n);
			assert.equal(evaluator.evaluate("BigInt(2) ** BigInt(10)"), 1024n);
		});
	});

	describe("Symbol", () => {
		test("should handle Symbol operations", () => {
			assert.equal(evaluator.evaluate("typeof Symbol()"), "symbol");
			assert.equal(evaluator.evaluate('typeof Symbol("test")'), "symbol");
			assert.equal(evaluator.evaluate('Symbol("test").description'), "test");
		});
	});

	describe("RegExp", () => {
		test("should handle regular expression operations", () => {
			const evaluator = new Evaluator({ str: "Hello World 123" });
			assert.equal(evaluator.evaluate("/hello/i.test(str)"), true);
			assert.equal(evaluator.evaluate("/\\d+/.test(str)"), true);
			assert.equal(evaluator.evaluate("str.match(/\\d+/)[0]"), "123");
			assert.equal(evaluator.evaluate('str.replace(/\\d+/, "456")'), "Hello World 456");
			assert.equal(evaluator.evaluate('/hello/i.test("HELLO")'), true);
			assert.equal(evaluator.evaluate('new RegExp("world", "i").test(str)'), true);
		});

		test("should reject catastrophic-backtracking regex literals", () => {
			const evaluator = new Evaluator({ s: "a".repeat(40) + "!" });
			const patterns = ["/^(a+)+$/", "/^(a|ab)+$/", "/^(\\d+)*$/", "/^([a-z]+)*$/", "/^(a*b+)+$/"];
			for (const pattern of patterns) {
				assert.throws(() => evaluator.evaluate(`${pattern}.test(s)`), /catastrophic backtracking/);
				assert.throws(() => evaluator.evaluate(`s.match(${pattern})`), /catastrophic backtracking/);
			}
		});

		test("should reject catastrophic-backtracking RegExp construction", () => {
			const evaluator = new Evaluator({});
			assert.throws(() => evaluator.evaluate('new RegExp("^(a+)+$")'), /catastrophic backtracking/);
			assert.throws(() => evaluator.evaluate('RegExp("^(a+)+$")'), /catastrophic backtracking/);
			assert.throws(() => evaluator.evaluate('new RegExp("(a|ab)+")'), /catastrophic backtracking/);
		});

		test("should screen regexes that reach a method without construction", () => {
			// A RegExp in the context is cloned in verbatim; a string argument to
			// match/matchAll/search is compiled by the host internally. Both bypass
			// the literal and `RegExp()` screens, so the call site must re-check.
			const evaluator = new Evaluator({ s: "a".repeat(28) + "!", re: /(a+)+b/ });
			assert.throws(() => evaluator.evaluate("s.match(re)"), /catastrophic backtracking/);
			assert.throws(() => evaluator.evaluate('s.match("(a+)+b")'), /catastrophic backtracking/);
			assert.throws(() => evaluator.evaluate('s.search("(a+)+b")'), /catastrophic backtracking/);
			assert.throws(() => evaluator.evaluate("s.split(/(a+)+b/)"), /catastrophic backtracking/);
			assert.throws(() => evaluator.evaluate('"a1".replace(/(a+)+b/, "x")'), /catastrophic backtracking/);
		});

		test("should screen a context RegExp reached through a Symbol method", () => {
			// `re[Symbol.match](s)` and friends run the receiver's pattern through a
			// distinct function object that `test`/`exec` checks do not cover.
			const evaluator = new Evaluator({ s: "a".repeat(28) + "!", re: /(a+)+b/ });
			for (const code of ["re[Symbol.match](s)", "re[Symbol.search](s)", "re[Symbol.split](s)", "[...re[Symbol.matchAll](s)]"]) {
				assert.throws(() => evaluator.evaluate(code), /catastrophic backtracking/, code);
			}
			assert.equal(evaluator.evaluate('"aXb".match(/X/)[0]'), "X");
		});

		test("should still allow legitimate regex patterns", () => {
			const evaluator = new Evaluator({ str: "Hello World 123" });
			assert.equal(evaluator.evaluate("/\\d+/.test(str)"), true);
			assert.equal(evaluator.evaluate("/[a-z]+/i.test(str)"), true);
			assert.equal(evaluator.evaluate("/^(a|b)+$/.test(\"abba\")"), true);
			assert.equal(evaluator.evaluate("/(?:ab)+/.test(\"abab\")"), true);
			assert.equal(evaluator.evaluate('new RegExp("a{2,5}").test("aaa")'), true);
			assert.equal(evaluator.evaluate('new RegExp("(foo|bar)+").test("foobar")'), true);
		});
	});

	describe("Boolean", () => {
		test("should handle boolean conversion", () => {
			assert.equal(evaluator.evaluate("Boolean(1)"), true);
			assert.equal(evaluator.evaluate("Boolean(0)"), false);
			assert.equal(evaluator.evaluate('Boolean("hello")'), true);
			assert.equal(evaluator.evaluate('Boolean("")'), false);
			assert.equal(evaluator.evaluate("Boolean(null)"), false);
			assert.equal(evaluator.evaluate("Boolean(undefined)"), false);
			assert.equal(evaluator.evaluate("Boolean([])"), true);
			assert.equal(evaluator.evaluate("Boolean({})"), true);
		});
	});

	describe("Type Coercion", () => {
		test("should handle type coercion edge cases", () => {
			assert.equal(evaluator.evaluate('"5" + 5'), "55");
			assert.equal(evaluator.evaluate('"5" - 5'), 0);
			assert.equal(evaluator.evaluate('"5" * 5'), 25);
			assert.equal(evaluator.evaluate('"5" / 5'), 1);
			assert.equal(evaluator.evaluate("true + true"), 2);
			assert.equal(evaluator.evaluate("true + false"), 1);
			assert.equal(evaluator.evaluate("+true"), 1);
			assert.equal(evaluator.evaluate("+false"), 0);
			assert.equal(evaluator.evaluate('+"123"'), 123);
			assert.equal(evaluator.evaluate("!!1"), true);
			assert.equal(evaluator.evaluate("!!0"), false);
			assert.equal(evaluator.evaluate('!!"hello"'), true);
			assert.equal(evaluator.evaluate('!!""'), false);
		});
	});
});

describe("Expressions", () => {
	describe("Member Expressions", () => {
		test("should access object properties", () => {
			evaluator = new Evaluator({ obj: { a: { b: { c: 42 } } } });
			assert.equal(evaluator.evaluate("obj.a.b.c"), 42);
			assert.equal(evaluator.evaluate("obj.a.b.d"), undefined);
		});

		test("should support different property access syntaxes", () => {
			assert.strict(evaluator.evaluate("Math.PI"), Math.PI);
			assert.strict(evaluator.evaluate("Math.random() >= 0"), true);

			{
				const evaluator = new Evaluator({ foo: { bar: 42 } });
				assert.deepEqual(evaluator.evaluate("foo.bar"), 42);
			}

			{
				const evaluator = new Evaluator({ foo: { bar: 42 } });
				assert.deepEqual(evaluator.evaluate('foo["bar"]'), 42);
			}

			{
				const evaluator = new Evaluator({ foo: { bar: 42 }, key: "bar" });
				assert.deepEqual(evaluator.evaluate("foo[key]"), 42);
			}

			{
				const evaluator = new Evaluator({ foo: { bar: { baz: 42 } } });
				assert.deepEqual(evaluator.evaluate("foo.bar.baz"), 42);
			}

			{
				const evaluator = new Evaluator({ foo: [1, 2, 3] });
				assert.deepEqual(evaluator.evaluate("foo[1]"), 2);
			}
		});
	});

	describe("Optional Chaining", () => {
		test("should throw error for undefined root variables", () => {
			assert.throws(() => evaluator.evaluate("foo?.bar"), { message: "foo is not defined" });
			assert.throws(() => evaluator.evaluate("foo?.bar?.baz"), { message: "foo is not defined" });
			assert.throws(() => evaluator.evaluate("foo?.bar?.baz ?? 42"), { message: "foo is not defined" });
		});

		test("should handle optional chaining with defined values", () => {
			{
				const evaluator = new Evaluator({ foo: { bar: 42 } });
				assert.equal(evaluator.evaluate("foo?.bar"), 42);
			}

			{
				const evaluator = new Evaluator({ foo: { bar: { baz: 42 } } });
				assert.equal(evaluator.evaluate("foo?.bar.baz"), 42);
			}
		});

		test("should handle optional chaining with null/undefined", () => {
			{
				const evaluator = new Evaluator({ foo: null });
				assert.equal(evaluator.evaluate("foo?.bar"), undefined);
			}

			{
				const evaluator = new Evaluator({ foo: undefined });
				assert.equal(evaluator.evaluate("foo?.bar"), undefined);
			}
		});

		test("should handle optional chaining with function calls", () => {
			{
				const evaluator = new Evaluator({ foo: null });
				assert.equal(evaluator.evaluate("foo?.bar()"), undefined);
			}

			{
				const evaluator = new Evaluator({ foo: undefined });
				assert.equal(evaluator.evaluate("foo?.bar()"), undefined);
			}
		});

		test("should handle complex optional chaining scenarios", () => {
			const evaluator = new Evaluator({
				obj: {
					a: {
						b: {
							c: 42,
						},
					},
				},
			});
			assert.equal(evaluator.evaluate("obj?.a?.b?.c"), 42);
			assert.equal(evaluator.evaluate("obj?.a?.b?.d"), undefined);
			assert.equal(evaluator.evaluate("obj?.a?.x?.c"), undefined);
		});
	});

	describe("New Expressions", () => {
		test("should handle constructor calls", () => {
			assert.equal(evaluator.evaluate("new Date(0).getTime()"), 0);
			assert.equal(evaluator.evaluate("new Date().getTime() > 0"), true);
			assert.deepEqual(evaluator.evaluate("new Array(1,2,3)"), [1, 2, 3]);
		});

		test("should block Function constructor", () => {
			assert.throws(() => evaluator.evaluate("new Function()"), { message: "new Function() constructor is not allowed" });
		});
	});

	describe("Call Expression Object Evaluation", () => {
		test("should evaluate the member call object exactly once", () => {
			// Regression: the callee object used to be evaluated twice, so
			// `new Date(1000).getTime()` created two Date instances and
			// `arr.map(...)` processed the array twice.
			assert.equal(evaluator.evaluate("new Date(1000).getTime()"), 1000);

			const arrEvaluator = new Evaluator({ arr: [1, 2, 3] });
			assert.deepEqual(arrEvaluator.evaluate("arr.map(x => x * 2)"), [2, 4, 6]);
			assert.deepEqual(arrEvaluator.evaluate("arr.map(x => x + 1).filter(x => x > 2)"), [3, 4]);
		});

		test("should handle computed member calls", () => {
			assert.equal(evaluator.evaluate("({ g: () => 42 })['g']()"), 42);
		});

		test("should keep optional chaining semantics on member calls", () => {
			const evaluator = new Evaluator({ obj: null });
			assert.equal(evaluator.evaluate("obj?.method()"), undefined);
			assert.equal(evaluator.evaluate("obj?.method?.()"), undefined);
		});

		test("should keep guards when the member call object is pre-evaluated", () => {
			// Accessing the prototype object itself is still blocked.
			assert.throws(() => evaluator.evaluate("({}).__proto__"), {
				message: "Accessing prototype properties is not allowed",
			});
			// Error instances remain usable as call objects (own props only).
			assert.equal(evaluator.evaluate("new Error('x')['message']"), "x");
		});
	});

	describe("Spread Operator", () => {
		test("should handle spread in array literals", () => {
			const evaluator = new Evaluator({ arr1: [1, 2], arr2: [3, 4] });
			assert.deepEqual(evaluator.evaluate("[...arr1, ...arr2]"), [1, 2, 3, 4]);
		});

		test("should handle spread in function calls", () => {
			const evaluator = new Evaluator({ args: [1, 2, 3] });
			assert.equal(evaluator.evaluate("Math.max(...args)"), 3);
		});

		test("should handle spread in object literals", () => {
			const evaluator = new Evaluator({ obj1: { a: 1 }, obj2: { b: 2 } });
			assert.deepEqual(evaluator.evaluate("({ ...obj1, ...obj2 })"), { a: 1, b: 2 });
		});

		test("should handle spread with strings", () => {
			assert.deepEqual(evaluator.evaluate('[..."abc"]'), ["a", "b", "c"]);
		});

		test("should handle spread with sets", () => {
			assert.deepEqual(evaluator.evaluate("[...new Set([1,2,2,3])]"), [1, 2, 3]);
		});

		test("should handle spread with maps", () => {
			assert.deepEqual(evaluator.evaluate("[...new Map([[1, 'a'], [2, 'b'], [3, 'c']])]"), [
				[1, "a"],
				[2, "b"],
				[3, "c"],
			]);
		});

		test("should handle nested spreads", () => {
			const evaluator = new Evaluator({ arr1: [1, 2], arr2: [3, 4], arr3: [5, 6] });

			assert.deepEqual(evaluator.evaluate("[...arr1, ...arr2, ...arr3]"), [1, 2, 3, 4, 5, 6]);
		});

		test("should handle spread with empty arrays", () => {
			const evaluator = new Evaluator({ arr1: [1, 2], arr2: [] });
			assert.deepEqual(evaluator.evaluate("[...arr1, ...arr2]"), [1, 2]);
			assert.deepEqual(evaluator.evaluate("[...arr2, ...arr1]"), [1, 2]);
		});

		test("should handle spread with single-element arrays", () => {
			const evaluator = new Evaluator({ arr1: [42] });
			assert.deepEqual(evaluator.evaluate("[...arr1]"), [42]);
		});

		test("should handle spread with mixed types", () => {
			const evaluator = new Evaluator({ arr1: [1, "two"], arr2: [true, null] });
			assert.deepEqual(evaluator.evaluate("[...arr1, ...arr2]"), [1, "two", true, null]);
		});

		test("should handle spread with new expressions", () => {
			const evaluator = new Evaluator({ arr1: [1, 2], arr2: [3, 4] });
			assert.deepEqual(evaluator.evaluate("new Set([...arr1, ...arr2])"), new Set([1, 2, 3, 4]));
		});
	});

	describe("Template Literals", () => {
		test("should evaluate template strings", () => {
			assert.equal(evaluator.evaluate("`Hello, ${5 + 5}!`"), "Hello, 10!");
			assert.equal(evaluator.evaluate("`Hello, ${5 + 5}!`.length"), 10);
		});

		test("should handle template literals with variables", () => {
			const evaluator = new Evaluator({ name: "World", count: 5 });
			assert.equal(evaluator.evaluate("`Hello ${name}!`"), "Hello World!");
			assert.equal(evaluator.evaluate("`Count: ${count}`"), "Count: 5");
			assert.equal(evaluator.evaluate("`Result: ${count * 2}`"), "Result: 10");
			assert.equal(evaluator.evaluate("`${1}${2}${3}`"), "123");
			assert.equal(evaluator.evaluate("`nested: ${`inner: ${5}`}`"), "nested: inner: 5");
		});
	});
});

describe("Functions", () => {
	describe("Arrow Functions", () => {
		test("should execute arrow functions", () => {
			assert.equal(evaluator.evaluate("((a, b) => a + b)(2, 3)"), 5);
		});

		test("should not support rest parameters", () => {
			assert.throws(() => evaluator.evaluate("((...args) => args.length)(1, 2, 3)"));
			assert.equal(evaluator.evaluate("((a, b, c) => [a, b, c].length)(1, 2, 3)"), 3);
			assert.deepEqual(evaluator.evaluate("((a, b, c) => [a, b, c])(1, 2, 3)"), [1, 2, 3]);
		});

		test("should reject destructuring, default, and rest parameters instead of mis-binding", () => {
			// A non-identifier parameter is not an Identifier node, so it has no
			// `.name`. Before this was rejected the binding was written to a property
			// literally named "undefined", which both mis-bound the argument and
			// shadowed the `undefined` global inside the body.
			for (const expression of ["(({a}) => a)({a: 1})", "(([a]) => a)([1])", "((a = 5) => a)()", "((...rest) => rest)(1)", "(({a}) => undefined)({a: 1})"]) {
				assert.throws(() => evaluator.evaluate(expression), { name: "SyntaxError" }, expression);
			}
		});
	});

	describe("Method Calls", () => {
		test("should call prototype methods", () => {
			assert.deepEqual(evaluator.evaluate("[1, 2].map(v => v + 1)"), [2, 3]);
			assert.deepEqual(evaluator.evaluate('" Hello world! ".trim()'), "Hello world!");
		});

		test("should handle method chaining", () => {
			const evaluator = new Evaluator({ str: "  Hello World  " });
			assert.equal(evaluator.evaluate("str.trim().toLowerCase()"), "hello world");
			assert.equal(evaluator.evaluate("str.trim().toUpperCase().substring(0, 5)"), "HELLO");
			assert.deepEqual(evaluator.evaluate("[1, 2, 3].map(x => x * 2).filter(x => x > 2)"), [4, 6]);
		});
	});

	describe("Scope Handling", () => {
		test("should handle shadowed variables in arrow functions", () => {
			const evaluator = new Evaluator({ item: [1, 2, 3] });
			assert.deepEqual(evaluator.evaluate("item.map(item => item + 1)"), [2, 3, 4]);
		});
	});

	describe("Built-in Math Functions", () => {
		test("should call basic Math functions", () => {
			assert.equal(evaluator.evaluate("Math.sqrt(16)"), 4);
			assert.equal(evaluator.evaluate("Math.max(1, 2, 3)"), 3);
			assert.equal(evaluator.evaluate("Math.min(1, 2, 3)"), 1);
		});

		test("should call advanced Math functions", () => {
			assert.equal(evaluator.evaluate("Math.abs(-5)"), 5);
			assert.equal(evaluator.evaluate("Math.ceil(4.3)"), 5);
			assert.equal(evaluator.evaluate("Math.floor(4.7)"), 4);
			assert.equal(evaluator.evaluate("Math.round(4.5)"), 5);
			assert.equal(evaluator.evaluate("Math.round(4.4)"), 4);
			assert.equal(evaluator.evaluate("Math.trunc(4.9)"), 4);
			assert.equal(evaluator.evaluate("Math.sign(-5)"), -1);
			assert.equal(evaluator.evaluate("Math.sign(5)"), 1);
			assert.equal(evaluator.evaluate("Math.sign(0)"), 0);
			assert.equal(evaluator.evaluate("Math.pow(2, 3)"), 8);
			assert.equal(evaluator.evaluate("Math.sqrt(16)"), 4);
			assert.equal(evaluator.evaluate("Math.cbrt(27)"), 3);
			assert.equal(evaluator.evaluate("Math.hypot(3, 4)"), 5);
			assert.equal(evaluator.evaluate("Math.exp(0)"), 1);
			assert.equal(evaluator.evaluate("Math.log(Math.E)"), 1);
			assert.equal(evaluator.evaluate("Math.log10(100)"), 2);
			assert.equal(evaluator.evaluate("Math.log2(8)"), 3);
			assert.equal(evaluator.evaluate("Math.sin(0)"), 0);
			assert.equal(evaluator.evaluate("Math.cos(0)"), 1);
		});
	});
});

describe("Built-in Objects", () => {
	describe("Date", () => {
		test("should create and manipulate Date objects", () => {
			const evaluator = new Evaluator({ date: new Date("2024-01-01T00:00:00Z") });
			assert.equal(evaluator.evaluate("date.getFullYear()"), 2024);
			assert.equal(evaluator.evaluate("date.getUTCMonth()"), 0);
			assert.equal(evaluator.evaluate("date.getUTCDate()"), 1);
			assert.equal(evaluator.evaluate('new Date("2024-01-01").getFullYear()'), 2024);
			assert.equal(evaluator.evaluate("Date.now() > 0"), true);
		});
	});

	describe("JSON", () => {
		test("should handle JSON operations", () => {
			const evaluator = new Evaluator({ obj: { a: 1, b: 2 } });
			assert.equal(evaluator.evaluate("JSON.stringify(obj)"), '{"a":1,"b":2}');
			assert.deepEqual(evaluator.evaluate('JSON.parse("{\\"x\\":10}")'), { x: 10 });
			assert.deepEqual(evaluator.evaluate("JSON.parse(JSON.stringify(obj))"), { a: 1, b: 2 });
		});
	});

	describe("Set", () => {
		test("should handle Set operations", () => {
			const evaluator = new Evaluator({ set: new Set([1, 2, 3]) });
			assert.equal(evaluator.evaluate("set.size"), 3);
			assert.equal(evaluator.evaluate("set.has(2)"), true);
			assert.equal(evaluator.evaluate("set.has(4)"), false);
			assert.deepEqual(evaluator.evaluate("Array.from(set)"), [1, 2, 3]);
			assert.deepEqual(evaluator.evaluate("[...set]"), [1, 2, 3]);
		});
	});

	describe("Map", () => {
		test("should handle Map operations", () => {
			const evaluator = new Evaluator({
				map: new Map([
					["a", 1],
					["b", 2],
				]),
			});
			assert.equal(evaluator.evaluate("map.size"), 2);
			assert.equal(evaluator.evaluate('map.get("a")'), 1);
			assert.equal(evaluator.evaluate('map.has("b")'), true);
			assert.equal(evaluator.evaluate('map.has("c")'), false);
			assert.deepEqual(evaluator.evaluate("Array.from(map.keys())"), ["a", "b"]);
			assert.deepEqual(evaluator.evaluate("Array.from(map.values())"), [1, 2]);
		});
	});

	describe("TypedArray", () => {
		test("should handle TypedArray operations", () => {
			assert.equal(evaluator.evaluate("new Int8Array([1, 2, 3]).length"), 3);
			assert.equal(evaluator.evaluate("new Int8Array([1, 2, 3])[1]"), 2);
		});

		test("should handle various TypedArray types", () => {
			assert.equal(evaluator.evaluate("new Int16Array([1, 2, 3]).length"), 3);
			assert.equal(evaluator.evaluate("new Int32Array([1, 2, 3])[1]"), 2);
			assert.equal(evaluator.evaluate("new Float32Array([1.5, 2.5, 3.5])[0]"), 1.5);
			assert.equal(evaluator.evaluate("new Float64Array([1.1, 2.2, 3.3]).length"), 3);
			assert.deepEqual(evaluator.evaluate("Array.from(new Uint8Array([1, 2, 3]).slice(1))"), [2, 3]);
		});
	});

	describe("Promise", () => {
		test("should not expose Promise in the sandbox", () => {
			// Promise is fully removed: any reference fails at identifier
			// resolution, so nothing can schedule host microtasks.
			assert.throws(() => evaluator.evaluate("Promise"), { message: "Promise is not defined" });
			assert.throws(() => evaluator.evaluate("typeof Promise"), { message: "Promise is not defined" });
			assert.throws(() => evaluator.evaluate("Promise.resolve(42)"), { message: "Promise is not defined" });

			// The constructor gets a dedicated message mirroring the
			// `new Function()` pattern: a throwing executor would turn into a
			// rejected Promise that escapes evaluate() and, if unhandled by
			// the host, crashes the process with an unhandled rejection.
			assert.throws(() => evaluator.evaluate("new Promise((resolve) => resolve(42))"), {
				message: "Promise constructor is not allowed",
			});
		});
	});

	describe("Error Types", () => {
		test("should create Error objects", () => {
			assert.equal(evaluator.evaluate('new Error("test").message'), "test");
			assert.equal(evaluator.evaluate('new TypeError("test").message'), "test");
			assert.equal(evaluator.evaluate('new RangeError("test").message'), "test");
			assert.equal(evaluator.evaluate('new ReferenceError("test").message'), "test");
			assert.equal(evaluator.evaluate('new SyntaxError("test").message'), "test");
		});
	});

	describe("URI Encoding", () => {
		test("should encode and decode URIs", () => {
			assert.equal(
				evaluator.evaluate('encodeURI("https://example.com/path?query=测试")'),
				"https://example.com/path?query=%E6%B5%8B%E8%AF%95"
			);
			assert.equal(evaluator.evaluate('decodeURI(encodeURI("测试"))'), "测试");
			assert.equal(evaluator.evaluate('encodeURIComponent("测试")'), "%E6%B5%8B%E8%AF%95");
			assert.equal(evaluator.evaluate('decodeURIComponent("%E6%B5%8B%E8%AF%95")'), "测试");
		});
	});
});

describe("Variables and Context", () => {
	test("should access context variables", () => {
		assert.equal(evaluator.evaluate("a + b"), 15);
		assert.equal(evaluator.evaluate("a * b"), 50);
	});

	test("should throw error for undefined variables", () => {
		assert.throws(() => evaluator.evaluate("undefinedVar"), { message: "undefinedVar is not defined" });
		assert.throws(() => evaluator.evaluate("undefinedVar.property"), { message: "undefinedVar is not defined" });
	});

	test("Should handle nested context objects", () => {
		const evaluator = new Evaluator({
			user: {
				name: "Alice",
				address: {
					city: "Wonderland",
				},
			},
		});

		assert.equal(evaluator.evaluate("user.name"), "Alice");
		assert.equal(evaluator.evaluate("user.address.city"), "Wonderland");
		assert.equal(evaluator.evaluate("user.age"), undefined);
	});

	test("Should handle context when it is a null prototype object", () => {
		const context = Object.create(null);
		context.x = 10;
		context.y = 20;
		const evaluator = new Evaluator(context);

		assert.equal(evaluator.evaluate("x + y"), 30);
		assert.throws(() => evaluator.evaluate("z"), { message: "z is not defined" });
	});

	test("Should handle context with undefined", () => {
		const evaluator = new Evaluator(undefined);

		assert.throws(() => evaluator.evaluate("a"), { message: "a is not defined" });
		assert.throws(() => evaluator.evaluate("a.b"), { message: "a is not defined" });
	});

	test("Should handle context with null", () => {
		const evaluator = new Evaluator(null);

		assert.throws(() => evaluator.evaluate("a"), { message: "a is not defined" });
		assert.throws(() => evaluator.evaluate("a.b"), { message: "a is not defined" });
	});

	test("Should handle context and context has been sanitized", () => {
		const context = { a: 1, b: { c: 2 } };
		const evaluator = new Evaluator(context);

		assert.equal(evaluator.evaluate("a"), 1);
		assert.equal(evaluator.evaluate("b.c"), 2);

		// Sanitize context
		delete context.a;
		delete context.b;

		assert.equal(evaluator.evaluate("a"), 1);
		assert.equal(evaluator.evaluate("b.c"), 2);
	});

	test("Should clone context and results without globalThis or structuredClone", () => {
		const hostGlobal = globalThis;
		const globalThisDescriptor = Object.getOwnPropertyDescriptor(hostGlobal, "globalThis");
		const structuredCloneDescriptor = Object.getOwnPropertyDescriptor(hostGlobal, "structuredClone");
		Object.defineProperty(hostGlobal, "structuredClone", { configurable: true, value: undefined });
		Object.defineProperty(hostGlobal, "globalThis", { configurable: true, value: undefined });

		try {
			const context = {
				nested: { value: 1 },
				map: new Map([["key", 1]]),
				date: new Date(0),
				expression: /ab+c/g,
			};
			context.self = context;
			const local = new Evaluator(context);

			context.nested.value = 2;
			const result = local.evaluate("self");
			result.nested.value = 3;

			assert.equal(local.evaluate("nested.value"), 1);
			assert.equal(result.self, result);
			assert.equal(local.evaluate("map").get("key"), 1);
			assert.equal(local.evaluate("date").getTime(), 0);
			assert.equal(local.evaluate("expression").toString(), "/ab+c/g");
			assert.throws(() => local.evaluate("[() => 1]"), {
				message: "Returning non-cloneable values from expressions is not allowed",
			});
		} finally {
			if (globalThisDescriptor) {
				Object.defineProperty(hostGlobal, "globalThis", globalThisDescriptor);
			} else {
				delete hostGlobal.globalThis;
			}
			if (structuredCloneDescriptor) {
				Object.defineProperty(hostGlobal, "structuredClone", structuredCloneDescriptor);
			} else {
				delete hostGlobal.structuredClone;
			}
		}
	});

	test("Should handle context when it's not cloneable", () => {
		assert.throws(() => new Evaluator({ foo: (x) => x }), { message: "(x) => x could not be cloned." });
	});

	test("Should reject context accessors without invoking them", () => {
		let getterCalls = 0;
		const context = Object.defineProperty({}, "value", {
			enumerable: true,
			get() {
				getterCalls++;
				return 1;
			},
		});

		assert.throws(() => new Evaluator(context), { message: "Evaluation context cannot contain accessor properties" });
		assert.equal(getterCalls, 0);
	});

	test("Should handle context with various data types", () => {
		class Man {
			color = "green";

			#age = 18;

			getAge() {
				return this.#age;
			}
		}

		const man = new Man();

		const evaluator = new Evaluator({ man });

		assert.throws(() => evaluator.evaluate("man.getAge()"), { message: "man.getAge is not a function" });
		assert.strictEqual(evaluator.evaluate("man.color"), "green");
	});
});

describe("Complex Expressions", () => {
	test("should handle complex nested expressions", () => {
		assert.equal(evaluator.evaluate("((1 + 2) * (3 + 4)) / ((5 - 2) + (6 - 4))"), 4.2);
		assert.deepEqual(evaluator.evaluate("[1, 2, 3].map(x => x * 2).filter(x => x > 2).reduce((a, b) => a + b, 0)"), 10);
		const arr = [1, 2, 3].map((x) => x * 2);
		const evaluator2 = new Evaluator({ arr });
		assert.equal(evaluator2.evaluate("Math.max(arr[0], arr[1], arr[2])"), 6);
	});
});

describe("Security and Restrictions", () => {
	describe("Blocked Mutable Methods", () => {
		test("should block mutable array methods", () => {
			assert.throws(() => evaluator.evaluate("[1, 2].push(3)"), { message: "Array.prototype.push is not allowed" });
			assert.throws(() => evaluator.evaluate("[1, 2].pop()"), { message: "Array.prototype.pop is not allowed" });
		});

		test("should block mutable object methods", () => {
			assert.throws(() => evaluator.evaluate("Object.assign({a:1}, {b:2})"), { message: "Object.assign is not allowed" });
		});

		test("should block Object.setPrototypeOf", () => {
			assert.throws(() => evaluator.evaluate("Object.setPrototypeOf({}, null)"), { message: "Object.setPrototypeOf is not allowed" });
		});

		test("should block Object.defineProperty", () => {
			assert.throws(() => evaluator.evaluate("Object.defineProperty({}, 'a', { value: 1 })"), {
				message: "Object.defineProperty is not allowed",
			});
		});
	});

	describe("Blocked Constructs", () => {
		test("should unsave builtIns", () => {
			for (const builtin of blockedGlobalBuiltIns) {
				if (builtin === "globalThis") continue; // globalThis is needed for some operations
				assert.throws(() => evaluator.evaluate(builtin), { message: `${builtin} is not defined` });
			}
		});

		test("should block Function constructor", () => {
			assert.throws(() => evaluator.evaluate('new Function("alert(123)")'), { message: "new Function() constructor is not allowed" });
			assert.throws(() => evaluator.evaluate('Function("alert(123)")'), { message: "Function is not defined" });
		});

		test("should block this keyword", () => {
			assert.throws(() => evaluator.evaluate("this"), { message: "'this' expression is not allowed" });
		});

		test("should block delete operator", () => {
			const evaluator = new Evaluator({ obj: { a: 1 } });
			assert.throws(() => evaluator.evaluate("delete obj.a"), { message: "Delete operator is not allowed" });
		});

		test("should block unsupported syntax", () => {
			assert.throws(() => evaluator.evaluate("with (obj) { foo }"), { message: "'with' statement is not allowed" });
		});

		test("should block setTimeout with string", () => {
			assert.throws(() => evaluator.evaluate("setTimeout('alert(\"Hi\")', 1000 )"), { message: "setTimeout is not defined" });
		});

		test("should block Function constructor", () => {
			const fixtures = [
				"({}).constructor.constructor('return this')()",
				"([]).constructor.constructor('return this')()",
				// "(function() {}).constructor.constructor('return this')()",
				"(new Date()).constructor.constructor('return this')()",
				"(new RegExp('')).constructor.constructor('return this')()",
				"(new Map()).constructor.constructor('return this')()",
				"(new Set()).constructor.constructor('return this')()",
				"(new WeakMap()).constructor.constructor('return this')()",
				"(new WeakSet()).constructor.constructor('return this')()",
				"(new Int8Array()).constructor.constructor('return this')()",
				"(new Uint8Array()).constructor.constructor('return this')()",
				"(new Uint8ClampedArray()).constructor.constructor('return this')()",
				"(new Int16Array()).constructor.constructor('return this')()",
				"(new Uint16Array()).constructor.constructor('return this')()",
				"(new Int32Array()).constructor.constructor('return this')()",
				"(new Uint32Array()).constructor.constructor('return this')()",
				"(new Float32Array()).constructor.constructor('return this')()",
				"(new Float64Array()).constructor.constructor('return this')()",
				"new String().constructor.constructor('return this')()",
				"new Number().constructor.constructor('return this')()",
				"new Boolean().constructor.constructor('return this')()",
			];

			for (const code of fixtures) {
				assert.throws(() => evaluator.evaluate(code), { message: "Function constructor is not allowed" });
			}
		});

		test("should block escaping the Function constructor via plain property access", () => {
			// The `.constructor` chain must never yield the `Function`
			// constructor, even when it is only *read* and never called.
			const fixtures = [
				"({}).constructor.constructor",
				"([]).constructor.constructor",
				"\"\".constructor.constructor",
				"Math.max.constructor",
				"Math.max.constructor.constructor",
				"[].flat.constructor",
				"({}).constructor.constructor.prototype",
			];

			for (const code of fixtures) {
				assert.throws(() => evaluator.evaluate(code), { message: "Function constructor is not allowed" });
			}
		});

		test("should block sandbox escape via native callbacks (Array.map / filter / reduce)", () => {
			// Native callback mechanisms invoke their arguments in the host
			// runtime, outside the interpreter's call path. A leaked `Function`
			// reference passed as a callback would execute arbitrary code.
			const fixtures = [
				"[1].map(({}).constructor.constructor)",
				"[1, 2].filter(({}).constructor.constructor)",
				"[1, 2].reduce(({}).constructor.constructor)",
			];

			for (const code of fixtures) {
				assert.throws(() => evaluator.evaluate(code), { message: "Function constructor is not allowed" });
			}
		});

		test("should block sandbox escape via Promise.then", () => {
			// `then` schedules sandbox callbacks in the host microtask queue,
			// where errors bypass the caller's synchronous try/catch and become
			// unhandled rejections. Promise is fully removed from the sandbox,
			// so every path fails at identifier resolution.
			const viaResolve = [
				"Promise.resolve('x').then(({}).constructor.constructor)",
				"Promise.resolve('x').then(({}).constructor.constructor).then(fn => fn())",
				"Promise.resolve('x').then(fn => fn.constructor.constructor)",
				"Promise.resolve('x').then(x => [x.constructor.constructor])",
				"Promise.prototype.then(undefined)",
			];

			for (const code of viaResolve) {
				assert.throws(() => evaluator.evaluate(code), { message: "Promise is not defined" });
			}
		});

		test("should block Promise static methods that produce Promises", () => {
			// None of these can even resolve `Promise` in the sandbox.
			const fixtures = [
				"Promise.resolve(42)",
				"Promise.reject(42)",
				"Promise.all([1])",
				"Promise.race([1])",
				"Promise.any([1])",
				"Promise.allSettled([1])",
				"Promise.withResolvers()",
			];

			for (const code of fixtures) {
				assert.throws(() => evaluator.evaluate(code), { message: "Promise is not defined" });
			}
		});

		test("should keep legitimate native callbacks working", () => {
			assert.deepEqual(evaluator.evaluate("[1, 2, 3].map(x => x * 2)"), [2, 4, 6]);
			assert.deepEqual(evaluator.evaluate("[1, 2, 3].filter(x => x > 1)"), [2, 3]);
			assert.equal(evaluator.evaluate("Math.max(1, 2, 3)"), 3);
		});

		test("should treat missing properties on null-prototype objects as undefined", () => {
			// A null-prototype object has `__proto__ === undefined`, so the
			// prototype guard must not fire for ordinary missing properties.
			assert.equal(evaluator.evaluate("globalThis.missingProperty"), undefined);
			assert.equal(evaluator.evaluate("typeof globalThis.missingProperty"), "undefined");
			const nullProto = new Evaluator(Object.assign(Object.create(null), { present: 1 }));
			assert.equal(nullProto.evaluate("present"), 1);
			assert.equal(nullProto.evaluate("globalThis.absent"), undefined);
		});

		test("should block accessing prototype properties", () => {
			assert.throws(() => evaluator.evaluate("__proto__"), { message: "__proto__ is not defined" });
			assert.throws(() => evaluator.evaluate("({}).__proto__"), { message: "Accessing prototype properties is not allowed" });
			assert.throws(() => evaluator.evaluate("([]).__proto__"), { message: "Accessing prototype properties is not allowed" });
			assert.throws(() => evaluator.evaluate("([])['__proto__']"), { message: "Accessing prototype properties is not allowed" });
			assert.throws(() => evaluator.evaluate("Reflect.get({}, '__proto__')"), { message: "Reflect is not defined" });
			assert.throws(() => evaluator.evaluate("((obj, name) => Reflect.get(obj, name))({ __proto__: 123 }, '__proto__')"), {
				message: "Reflect is not defined",
			});
			assert.throws(() => evaluator.evaluate("((obj, name) => Reflect.get(obj, name))(null, '__proto__')"), {
				message: "Reflect is not defined",
			});
			assert.throws(() => evaluator.evaluate("((obj,name) => obj[name])({}, '__proto__')"), {
				message: "Accessing prototype properties is not allowed",
			});
			assert.throws(() => evaluator.evaluate("((obj,name) => obj[name])({__proto__: 123}, '__proto__')"), {
				message: "Accessing prototype properties is not allowed",
			});
		});

		test("should block Error.captureStackTrace to prevent host prototype pollution", () => {
			// Error.captureStackTrace(obj) installs a host `stack` property on
			// any object - including Object.prototype - which would pollute the
			// host and make every object inherit `.stack`.
			assert.throws(() => evaluator.evaluate("Error.captureStackTrace(Object.prototype)"), {
				message: "Error.captureStackTrace is not allowed",
			});

			// Computed property access must hit the same blocklist.
			assert.throws(() => evaluator.evaluate("Error['captureStackTrace']({})"), {
				message: "Error.captureStackTrace is not allowed",
			});
		});

		test("should block invoking a host-installed Error.prepareStackTrace callback", () => {
			// If the host has installed Error.prepareStackTrace, the sandbox
			// must not be able to call it with attacker-controlled Error and
			// frames arguments (this executes host code paths).
			const original = Error.prepareStackTrace;
			try {
				Error.prepareStackTrace = (err, frames) => "host callback ran";
				assert.throws(() => evaluator.evaluate("Error.prepareStackTrace(new Error(), [1])"), {
					message: "Error.prepareStackTrace is not allowed",
				});
				assert.throws(() => evaluator.evaluate('Error["prepareStackTrace"](new Error(), [1])'), {
					message: "Error.prepareStackTrace is not allowed",
				});
			} finally {
				Error.prepareStackTrace = original;
			}
		});

		test("should report a non-function callee when Error.prepareStackTrace is undefined", () => {
			// On runtimes that leave Error.prepareStackTrace undefined (Node 18
			// and 24), a bare `func === Error.prepareStackTrace` identity test
			// also matched an `undefined` callee and masked the real error.
			const original = Error.prepareStackTrace;
			try {
				Error.prepareStackTrace = undefined;
				const evaluator = new Evaluator({ foo: {} });
				assert.throws(() => evaluator.evaluate("foo.missing()"), { message: "foo.missing is not a function" });
			} finally {
				Error.prepareStackTrace = original;
			}
		});

		test("should block reading .stack on Error instances", () => {
			// Reading `.stack` materializes the stack, which internally invokes
			// a host-installed Error.prepareStackTrace with sandbox-owned
			// values - even if the sandbox never calls it directly.
			assert.throws(() => evaluator.evaluate("(new Error()).stack"), {
				message: "Accessing error stack is not allowed",
			});
			assert.throws(() => evaluator.evaluate("(new Error())['stack']"), {
				message: "Accessing error stack is not allowed",
			});
			assert.throws(() => evaluator.evaluate("(new TypeError()).stack"), {
				message: "Accessing error stack is not allowed",
			});
		});

		test("should not leak arrow function parameter scope after an error", () => {
			// A throwing arrow function must pop its parameter scope: a leaked
			// scope would make the parameter binding visible to subsequent
			// expressions evaluated on the same instance.
			const evaluator = new Evaluator({});
			const initialScopes = evaluator.scopes.length;

			assert.throws(() => evaluator.evaluate("(x => x.a.b)(null)"), {
				message: "Cannot read property of null (reading 'a')",
			});
			assert.equal(evaluator.scopes.length, initialScopes, "arrow function scope must be popped even on error");

			// The leaked parameter must not be resolvable afterwards.
			assert.throws(() => evaluator.evaluate("x"), { message: "x is not defined" });
		});

		test("should block argument because the FunctionExpression is disallowed", () => {
			assert.throws(() => evaluator.evaluate("((function() { return arguments; })())"), {
				message: "Function expression is not allowed",
			});

			assert.throws(() => evaluator.evaluate("(() => arguments)()"), {
				message: "arguments is not defined",
			});
		});
	});

	describe("Blocked Return Values", () => {
		test("should block functions that return unsafe values", () => {
			const evaluator = new Evaluator({});

			assert.throws(() => evaluator.evaluate("[].map"), { message: "Returning functions from expressions is not allowed" });
		});

		test("should block returning promises from expressions", () => {
			const evaluator = new Evaluator({});

			// A leaked Promise would schedule its settlement callbacks in the
			// host microtask queue; errors there bypass synchronous try/catch.
			// Promise is not defined in the sandbox at all.
			assert.throws(() => evaluator.evaluate("Promise.resolve(42)"), {
				message: "Promise is not defined",
			});
			assert.throws(() => evaluator.evaluate("(x => x)(Promise.resolve(42))"), {
				message: "Promise is not defined",
			});

			// The exit check is the last line of defense. Context values can
			// never contain Promises (structuredClone rejects them), so
			// exercise the check directly with a crafted AST node.
			assert.throws(
				() => new Evaluator({}).execute([{ type: "Literal", value: Promise.resolve(42) }]),
				{ message: "Returning promises from expressions is not allowed" }
			);
		});

		test("should never leak a Promise as an evaluation result", () => {
			// Invariant: no expression may ever produce a Promise value.
			const evaluator = new Evaluator({ p: undefined });
			const expressions = [
				"Promise",
				"typeof Promise",
				"new Promise(() => {})",
				"Promise.resolve(1)",
				"[1, 2, 3].map(x => x * 2)",
				"(async () => 1)()",
			];

			for (const code of expressions) {
				let result;
				try {
					result = evaluator.evaluate(code);
				} catch {
					continue; // blocked expressions are fine
				}
				assert.equal(result instanceof Promise, false, `"${code}" must not produce a Promise`);
			}
		});

		test("should block closures smuggled inside objects and arrays", () => {
			// A function nested anywhere in the return value - no matter how
			// deep - must never escape evaluate(). Before the cloneable-return
			// gate, `({ f: () => secret })` returned a closure that kept
			// reading the evaluator's scopes (and host-passed objects) after
			// evaluate() returned. structuredClone rejects it with a
			// DataCloneError.
			const evaluator = new Evaluator({ secret: "hunter2" });
			const message = "Returning non-cloneable values from expressions is not allowed";

			assert.throws(() => evaluator.evaluate("({ f: () => secret })"), { message });
			assert.throws(() => evaluator.evaluate("[x => x]"), { message });
			assert.throws(() => evaluator.evaluate("({ a: { b: () => secret } })"), { message });
			assert.throws(() => evaluator.evaluate("[1, [2, [3, () => secret]]]"), { message });
		});

		test("should block host-only objects from escaping as return values", () => {
			// WeakRef / FinalizationRegistry wrap host GC hooks. They are not
			// exposed at all, so the identifiers do not resolve.
			const evaluator = new Evaluator({});

			assert.throws(() => evaluator.evaluate("new WeakRef({})"), { message: "WeakRef is not defined" });
			assert.throws(() => evaluator.evaluate("new WeakRef({ f: () => 1 })"), { message: "WeakRef is not defined" });
			assert.throws(() => evaluator.evaluate("new FinalizationRegistry(() => {})"), { message: "FinalizationRegistry is not defined" });
		});

		test("should block SharedArrayBuffer as a global builtin", () => {
			// SharedArrayBuffer escapes as a live handle to host shared
			// memory, and its constructor can request multi-GiB allocations
			// from a handful of characters of input.
			const evaluator = new Evaluator({});

			assert.throws(() => evaluator.evaluate("new SharedArrayBuffer(8)"), { message: "SharedArrayBuffer is not defined" });
			assert.throws(() => evaluator.evaluate("SharedArrayBuffer"), { message: "SharedArrayBuffer is not defined" });
		});

		test("should return pure data copies, not references to sandbox internals", () => {
			// The cloneable-return gate hands the host a deep copy. Mutating
			// it must not affect the evaluator's internal scope objects.
			const evaluator = new Evaluator({ obj: { a: 1 } });

			const returned = evaluator.evaluate("({ a: 1, b: obj })");
			returned.b.a = 999;

			assert.equal(evaluator.evaluate("obj.a"), 1, "mutating the returned copy must not affect the sandbox");
		});

		test("should still return legitimate cloneable values", () => {
			const evaluator = new Evaluator({});

			// structuredClone supports circular references, primitives, and
			// host data structures such as Map/Set/Date/RegExp/BigInt.
			assert.equal(evaluator.evaluate("42"), 42);
			assert.equal(evaluator.evaluate("null"), null);
			assert.equal(evaluator.evaluate("undefined"), undefined);
			assert.equal(evaluator.evaluate("'str'"), "str");
			assert.equal(evaluator.evaluate("BigInt(42)"), 42n);
			assert.deepEqual(evaluator.evaluate("new Map([['a', 1]])").get("a"), 1);
			assert.deepEqual(evaluator.evaluate("new Set([1, 2]).size"), 2);
			assert.deepEqual(evaluator.evaluate("new Date(0)").getTime(), 0);
			assert.deepEqual(evaluator.evaluate("/ab+c/").toString(), "/ab+c/");
		});

		test("should return a clone of circular context values", () => {
			// A circular reference from the host context must survive the
			// cloneable-return gate (structuredClone handles cycles).
			const circular = { name: "root" };
			circular.self = circular;
			const evaluator = new Evaluator({ circular });

			const result = evaluator.evaluate("circular");
			assert.equal(result.name, "root");
			assert.equal(result.self, result, "cycle must be preserved inside the returned copy");
			assert.notEqual(result, circular, "must return a copy, not the host object");
		});
	});

	describe("Blocked Async Primitives", () => {
		test("should block queueMicrotask", () => {
			// queueMicrotask schedules sandbox callbacks in the host microtask
			// queue, escaping synchronous error handling entirely.
			assert.throws(() => evaluator.evaluate("queueMicrotask(() => {})"), { message: "queueMicrotask is not defined" });
		});

		test("should block AbortSignal", () => {
			// AbortSignal.timeout() schedules a host timer whose abort listener
			// runs outside the interpreter.
			assert.throws(() => evaluator.evaluate("AbortSignal.timeout(1)"), { message: "AbortSignal is not defined" });
			assert.throws(() => evaluator.evaluate("typeof AbortSignal"), { message: "AbortSignal is not defined" });
		});
	});

	describe("Input Length Limit", () => {
		test("should reject expressions longer than the default maximum length", () => {
			const evaluator = new Evaluator({});

			const expression = "1 + ".repeat(5000) + "1";
			assert.ok(expression.length > 10000);
			assert.throws(() => evaluator.evaluate(expression), {
				message: "Expression exceeds the maximum length of 10000 characters",
			});
		});

		test("should accept expressions within the default maximum length", () => {
			const evaluator = new Evaluator({});

			assert.equal(evaluator.evaluate("1 + 2"), 3);

			// 2001 characters (< 10000), evaluates to 501. Kept well below the
			// default depth limit (1000): a longer chain would be a deep
			// left-nested tree and trip the depth guard instead.
			assert.equal(evaluator.evaluate("1 + ".repeat(500) + "1"), 501);
		});

		test("should respect a custom maxInputLength option", () => {
			const evaluator = new Evaluator({}, { maxInputLength: 10 });

			assert.equal(evaluator.evaluate("1 + 1"), 2);

			// "1 + 1 + 1 + 1" is 13 characters > 10
			assert.throws(() => evaluator.evaluate("1 + 1 + 1 + 1"), {
				message: "Expression exceeds the maximum length of 10 characters",
			});
		});

		test("should accept expressions exactly at the maximum length", () => {
			const evaluator = new Evaluator({}, { maxInputLength: 5 });

			assert.equal(evaluator.evaluate("1 + 1"), 2); // length 5
			assert.throws(() => evaluator.evaluate("1 + 12"), { message: "Expression exceeds the maximum length of 5 characters" });
		});

		test("should reject non-string expressions", () => {
			const evaluator = new Evaluator({});

			assert.throws(() => evaluator.evaluate(123), { message: "Expression must be a string" });
			assert.throws(() => evaluator.evaluate(null), { message: "Expression must be a string" });
			assert.throws(() => evaluator.evaluate(undefined), { message: "Expression must be a string" });
		});
	});

	describe("Resource Limits", () => {
		test("should load when BigInt typed arrays are unavailable", async () => {
			const names = ["BigInt64Array", "BigUint64Array"];
			const descriptors = names.map((name) => Object.getOwnPropertyDescriptor(globalThis, name));

			try {
				for (const name of names) {
					Object.defineProperty(globalThis, name, { value: undefined, configurable: true });
				}

				const { Evaluator: CompatibleEvaluator } = await import("./Evaluator.js?without-bigint-typed-arrays");
				assert.equal(new CompatibleEvaluator().evaluate("1 + 2"), 3);
			} finally {
				for (let index = 0; index < names.length; index++) {
					if (descriptors[index]) {
						Object.defineProperty(globalThis, names[index], descriptors[index]);
					} else {
						delete globalThis[names[index]];
					}
				}
			}
		});

		test("should reject invalid and excessive evaluator limits", () => {
			for (const maxInputLength of [0, -1, 1.5, NaN, Infinity, 100001]) {
				assert.throws(() => new Evaluator({}, { maxInputLength }), RangeError);
			}
			for (const maxEvaluationSteps of [0, -1, 1.5, NaN, Infinity, 100001]) {
				assert.throws(() => new Evaluator({}, { maxEvaluationSteps }), RangeError);
			}
		});

		test("should reject deeply nested expressions with a clear error", () => {
			const evaluator = new Evaluator({});
			assert.throws(() => evaluator.evaluate("[".repeat(1000) + "1" + "]".repeat(1000)), /(nesting is too deep|depth exceeded)/);
			assert.throws(() => evaluator.evaluate("!".repeat(1200) + "1"), /(nesting is too deep|depth exceeded)/);
		});

		test("should honor a custom maxDepth option", () => {
			const evaluator = new Evaluator({}, { maxDepth: 10 });
			assert.equal(evaluator.evaluate("1 + 2"), 3);
			assert.throws(() => evaluator.evaluate("[[[[[[[[[[[[1]]]]]]]]]]]]"), { message: "Maximum evaluation depth exceeded" });
			assert.throws(() => new Evaluator({}, { maxDepth: 0 }), RangeError);
			assert.throws(() => new Evaluator({}, { maxDepth: 2001 }), RangeError);
		});

		test("should bound AST visits per evaluation", () => {
			const evaluator = new Evaluator({}, { maxEvaluationSteps: 4 });
			assert.equal(evaluator.evaluate("1 + 2"), 3);
			assert.throws(() => evaluator.evaluate("1 + 2 + 3"), { message: "Evaluation step limit exceeded" });
		});

		test("should recover the step budget after a limit is exceeded", () => {
			const evaluator = new Evaluator({}, { maxEvaluationSteps: 4 });
			assert.throws(() => evaluator.evaluate("1 + 2 + 3"), { message: "Evaluation step limit exceeded" });
			// A thrown limit must not corrupt the instance: the next evaluate()
			// and a direct execute() both start from a fresh budget.
			assert.equal(evaluator.evaluate("1 + 2"), 3);
			assert.equal(evaluator.execute([{ type: "Literal", value: 42, raw: "42" }]), 42);
			assert.equal(evaluator.evaluate("1 + 2"), 3);
		});

		test("should bound context strings, arrays, buffers, and node count", () => {
			assert.throws(() => new Evaluator({ text: "x".repeat(100001) }), /maximum length/);
			assert.throws(() => new Evaluator({ values: new Array(10001) }), /maximum length/);
			assert.throws(() => new Evaluator({ bytes: new Uint8Array(1000001) }), /maximum data size/);
			assert.throws(() => new Evaluator(Object.fromEntries(Array.from({ length: 100001 }, (_, index) => [`k${index}`, index]))), /maximum data node count/);
		});

		test("should reject context accessors without invoking them", () => {
			let getterCalls = 0;
			const context = Object.defineProperty({}, "value", {
				enumerable: true,
				get() {
					getterCalls++;
					return 1;
				},
			});

			assert.throws(() => new Evaluator(context), { message: "Evaluation context cannot contain accessor properties" });
			assert.equal(getterCalls, 0);
		});

		test("should reject resource-heavy constructors and built-ins before allocation", () => {
			assert.throws(() => evaluator.evaluate("new Array(10001)"), /maximum allowed length/);
			assert.throws(() => evaluator.evaluate("new ArrayBuffer(1000001)"), /maximum allowed size/);
			assert.throws(() => evaluator.evaluate("new Uint8Array(1000001)"), /maximum allowed size/);
			assert.throws(() => evaluator.evaluate("Array.from({ length: 10001 })"), /maximum allowed length/);
			assert.throws(() => evaluator.evaluate('"x".repeat(100001)'), /maximum allowed length/);
			assert.throws(() => evaluator.evaluate('"x".padEnd(100001)'), /maximum allowed length/);
			assert.throws(() => evaluator.evaluate('"a".concat("x".repeat(100000), "y")'), /maximum allowed length/);
			assert.throws(() => evaluator.evaluate('"aa".replaceAll("a", "x".repeat(100000))'), /maximum allowed length/);
			// A RegExp pattern with a `$&`-style replacement expands against the
			// matched text, so the native engine can allocate an arbitrarily large
			// string before any post-hoc length check. This must be rejected for
			// regex patterns exactly as it is for string patterns.
			assert.throws(() => evaluator.evaluate('"a".repeat(100000).replace(/a/g, "$&$&$&$&$&")'), /Only literal string replacements/);
			assert.throws(() => evaluator.evaluate('"a".repeat(100000).replace(/a/, "x".repeat(100000))'), /maximum allowed length/);
			// A *global* regexp in `replace` also replaces every match, so the bound
			// must count them all; otherwise a large replacement is under-counted.
			assert.throws(() => evaluator.evaluate('"a".repeat(1000).replace(/a/g, "x".repeat(50000))'), /maximum allowed length/);
			// A RegExp separator in `split` produces one entry per match, so it must
			// be bounded exactly like the string-separator path.
			assert.throws(() => evaluator.evaluate('"a".repeat(100000).split(/a/)'), /maximum allowed length/);
			assert.throws(() => evaluator.evaluate('"abc".replace(/b/, () => "X")'), /Only literal string replacements/);
			assert.throws(() => evaluator.evaluate("2n ** 257n"), /BigInt exponent/);
			assert.throws(() => evaluator.evaluate("1n << 65537n"), /BigInt result/);
		});

		test("should block typed-array mutators inherited from %TypedArray%.prototype", () => {
			// These live on the shared prototype, so an own-property walk never
			// finds them; the evaluator resolves them explicitly.
			for (const code of [
				"new Uint8Array(3).fill(1)",
				"new Int32Array(3).reverse()",
				"new Float64Array(3).sort()",
				"new Uint8Array(3).set([1, 2, 3])",
				"new Uint8Array(3).copyWithin(0, 1)",
			]) {
				assert.throws(() => evaluator.evaluate(code), /TypedArray\.prototype\.\w+ is not allowed/);
			}
		});

		test("should bound Float16Array allocations like every other typed array", () => {
			if (typeof Float16Array !== "function") return;
			assert.throws(() => evaluator.evaluate("new Float16Array(1000001)"), /maximum allowed size/);
			assert.equal(evaluator.evaluate("new Float16Array(3).length"), 3);
		});

		test("should block Object.create to prevent arbitrary prototypes", () => {
			assert.throws(() => evaluator.evaluate("Object.create(Array.prototype)"), { message: "Object.create is not allowed" });
			assert.throws(() => evaluator.evaluate("Object.create(null)"), { message: "Object.create is not allowed" });
		});

		test("should bound RegExp construction", () => {
			assert.throws(() => evaluator.evaluate('new RegExp("a".repeat(1001))'), /RegExp source exceeds/);
			assert.throws(() => evaluator.evaluate('RegExp("a".repeat(1001))'), /RegExp source exceeds/);
			assert.throws(() => evaluator.evaluate('new RegExp("a", "gggggggggggggggggggggggggggggggggg")'), /RegExp flags exceed/);
			assert.equal(evaluator.evaluate('new RegExp("a", "g").flags'), "g");
		});

		test("should share an allocation budget across native callback iterations", () => {
			assert.throws(
				() => evaluator.evaluate("Array.from({ length: 20 }, (_, index) => index).map(() => new Array(10000))"),
				{ message: "Evaluation allocation budget exceeded" }
			);
		});
	});

	describe("Performance optimizations", () => {
		test("should cache parsed ASTs and reuse them across evaluations and instances", () => {
			// The parse cache is keyed by the expression source. A shared AST must
			// behave identically no matter which instance evaluates it: the AST is
			// never mutated, so a second instance sees its own scope, not the first's.
			const first = new Evaluator({ a: 1, b: 2 });
			const second = new Evaluator({ a: 10, b: 20 });

			assert.equal(first.evaluate("a + b"), 3);
			assert.equal(second.evaluate("a + b"), 30);
			assert.equal(first.evaluate("a + b"), 3);
		});

		test("should not cache invalid expressions, so errors are still reported", () => {
			const local = new Evaluator({});
			assert.throws(() => local.evaluate("1 +"), SyntaxError);
			assert.throws(() => local.evaluate("1 +"), SyntaxError);
		});

		test("should stay correct under many distinct expressions (cache eviction)", () => {
			// Exercise the bounded cache with more distinct expressions than its
			// entry limit so eviction runs; results must remain correct throughout.
			const local = new Evaluator({});
			for (let index = 0; index < 3000; index++) {
				assert.equal(local.evaluate(`${index} + 1`), index + 1);
			}
			// Re-evaluating an early expression after eviction must still work.
			assert.equal(local.evaluate("0 + 1"), 1);
		});

		test("should return primitives without cloning but still reject symbol results", () => {
			const local = new Evaluator({});
			assert.equal(local.evaluate("42"), 42);
			assert.equal(local.evaluate("'text'"), "text");
			assert.equal(local.evaluate("42n"), 42n);
			assert.equal(local.evaluate("null"), null);
			assert.equal(local.evaluate("undefined"), undefined);
			assert.equal(local.evaluate("1 > 0"), true);
			// A symbol is not cloneable and must still be rejected, not returned.
			assert.throws(() => local.evaluate("Symbol()"), { message: "Returning non-cloneable values from expressions is not allowed" });
		});

		test("should still return deep copies for object and array results", () => {
			const local = new Evaluator({ obj: { a: 1 } });
			const returned = local.evaluate("({ a: 1, b: obj })");
			returned.b.a = 999;
			assert.equal(local.evaluate("obj.a"), 1, "mutating the returned copy must not affect the sandbox");
		});

		test("should bound primitive and string results the same way as before", () => {
			const local = new Evaluator({});
			// A huge string result is still rejected by the string-length bound.
			assert.throws(() => local.evaluate('"x".repeat(100001)'), /maximum allowed length/);
		});
	});

});

describe("Error Handling", () => {
	test("should handle division by zero", () => {
		assert.equal(evaluator.evaluate("5 / 0"), Infinity);
	});

	test("should throw on syntax errors", () => {
		assert.throws(() => evaluator.evaluate("a = (5 + 3"), /Unexpected token/);
		assert.throws(() => evaluator.evaluate("5 +"), /Unexpected token/);
	});

	test("should throw on null/undefined property access", () => {
		{
			const evaluator = new Evaluator({ foo: null });
			assert.throws(() => evaluator.evaluate("foo.bar"), { message: "Cannot read property of null (reading 'bar')" });
		}

		{
			const evaluator = new Evaluator({ foo: undefined });
			assert.throws(() => evaluator.evaluate("foo.bar"), { message: "Cannot read property of undefined (reading 'bar')" });
		}
	});

	test("should throw on calling non-function", () => {
		const evaluator = new Evaluator({ foo: {} });
		assert.throws(() => evaluator.evaluate("foo.undefinedProperty()"), { message: "foo.undefinedProperty is not a function" });
		assert.throws(() => evaluator.evaluate('foo["undefinedProperty"]()'), { message: 'foo["undefinedProperty"] is not a function' });
		assert.throws(() => evaluator.evaluate("foo[1]()"), { message: "foo[1] is not a function" });
		assert.throws(() => evaluator.evaluate("foo[[1,2,3]]()"), { message: "foo[[1,2,3]] is not a function" });
		assert.throws(() => evaluator.evaluate("foo[{}]()"), { message: "foo[{}] is not a function" });
	});
});

describe("getNodeString", () => {
	describe("Identifier", () => {
		test("should return correct string for Identifier", () => {
			const node = { type: "Identifier", name: "myVar" };
			assert.equal(getNodeString(node), "myVar");
		});
	});

	describe("Literal", () => {
		test("should return correct string for Literal", () => {
			const node = { type: "Literal", value: 123, raw: "123" };
			assert.equal(getNodeString(node), "123");
		});
	});

	describe("ArrayExpression", () => {
		test("should render array holes as empty slots", () => {
			const node = {
				type: "ArrayExpression",
				elements: [{ type: "Literal", value: 1, raw: "1" }, null, { type: "Literal", value: 2, raw: "2" }],
			};
			assert.equal(getNodeString(node), "[1,,2]");
		});

		test("should return correct string for ArrayExpression", () => {
			const node = {
				type: "ArrayExpression",
				elements: [
					{ type: "Literal", value: 1, raw: "1" },
					{ type: "Literal", value: 2, raw: "2" },
					{ type: "Literal", value: 3, raw: "3" },
				],
			};
			assert.equal(getNodeString(node), "[1,2,3]");
		});
	});

	describe("ObjectExpression", () => {
		test("should return string for empty object", () => {
			const node = {
				type: "ObjectExpression",
				properties: [],
			};
			assert.equal(getNodeString(node), "{}");
		});

		test("should return intermediate value string for non-empty object", () => {
			const node = {
				type: "ObjectExpression",
				properties: [
					{
						type: "Property",
						key: { type: "Identifier", name: "a" },
						value: { type: "Literal", value: 1, raw: "1" },
						computed: false,
					},
					{
						type: "Property",
						key: { type: "Identifier", name: "b" },
						value: { type: "Literal", value: 2, raw: "2" },
						computed: false,
					},
				],
			};
			assert.equal(getNodeString(node), "{(intermediate value)}");
		});

		test("should handle computed properties", () => {
			const node = {
				type: "ObjectExpression",
				properties: [
					{
						type: "Property",
						key: { type: "Identifier", name: "key" },
						value: { type: "Literal", value: 42, raw: "42" },
						computed: true,
					},
				],
			};
			assert.equal(getNodeString(node), "{(intermediate value)}");
		});
	});

	describe("MemberExpression", () => {
		test("should handle simple member expression", () => {
			const node = {
				type: "MemberExpression",
				object: { type: "Identifier", name: "obj" },
				property: { type: "Identifier", name: "property" },
				computed: false,
			};
			assert.equal(getNodeString(node), "obj.property");
		});

		test("should handle chained member expressions", () => {
			const node = {
				type: "MemberExpression",
				object: {
					type: "MemberExpression",
					object: {
						type: "MemberExpression",
						object: { type: "Identifier", name: "obj" },
						property: { type: "Identifier", name: "foo" },
						computed: false,
					},
					property: { type: "Identifier", name: "bar" },
					computed: false,
				},
				property: { type: "Identifier", name: "baz" },
				computed: false,
			};
			assert.equal(getNodeString(node), "obj.foo.bar.baz");
		});

		test("should handle computed member expression with literal", () => {
			const node = {
				type: "MemberExpression",
				object: { type: "Identifier", name: "obj" },
				property: { type: "Literal", value: "property", raw: '"property"' },
				computed: true,
			};
			assert.equal(getNodeString(node), 'obj["property"]');
		});

		test("should handle computed member expression with identifier", () => {
			const node = {
				type: "MemberExpression",
				object: { type: "Identifier", name: "obj" },
				property: { type: "Identifier", name: "key" },
				computed: true,
			};
			assert.equal(getNodeString(node), "obj[key]");
		});

		test("should handle array access", () => {
			const node = {
				type: "MemberExpression",
				object: {
					type: "MemberExpression",
					object: { type: "Identifier", name: "obj" },
					property: { type: "Identifier", name: "arr" },
					computed: false,
				},
				property: { type: "Literal", value: 0, raw: "0" },
				computed: true,
			};
			assert.equal(getNodeString(node), "obj.arr[0]");
		});

		test("should handle mixed computed and non-computed properties", () => {
			const node = {
				type: "MemberExpression",
				object: {
					type: "MemberExpression",
					object: {
						type: "MemberExpression",
						object: { type: "Identifier", name: "obj" },
						property: { type: "Identifier", name: "foo" },
						computed: false,
					},
					property: { type: "Literal", value: "bar", raw: '"bar"' },
					computed: true,
				},
				property: { type: "Identifier", name: "baz" },
				computed: false,
			};
			assert.equal(getNodeString(node), 'obj.foo["bar"].baz');
		});
	});
});
