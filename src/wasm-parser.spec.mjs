import { createRequire } from "module";
import { promises as fs } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import assert from "assert";
import { describe, it } from "../test-helpers.mjs";

const require = createRequire(import.meta.url);
const { parseWasm, generateGlueCode } = require("../dist/wasm-parser.js");

describe("WASM parser", () => {
  it("should parse `wasm-bindgen` generated WASM files correctly", async () => {
    const filename = require.resolve("@syntect/wasm/dist/syntect_bg.wasm");
    assert.deepStrictEqual(await parseWasm(filename), {
      imports: [{ from: "./syntect_bg.js", names: ["__wbindgen_throw"] }],
      exports: [
        "memory",
        "__wbg_getcssresult_free",
        "__wbg_get_getcssresult_css",
        "__wbg_set_getcssresult_css",
        "__wbg_get_getcssresult_error",
        "__wbg_set_getcssresult_error",
        "getCSS",
        "highlight",
        "__wbg_set_highlightresult_html",
        "__wbg_set_highlightresult_language",
        "__wbg_highlightresult_free",
        "__wbg_get_highlightresult_html",
        "__wbg_get_highlightresult_language",
        "__wbindgen_add_to_stack_pointer",
        "__wbindgen_free",
        "__wbindgen_malloc",
        "__wbindgen_realloc"
      ]
    });
  });

  it("should throw error for an invalid WASM file", async () => {
    const filename = require.resolve("@syntect/wasm/dist/syntect_bg.js");
    await assert.rejects(() => parseWasm(filename));
  });
});

describe("generateGlueCode", () => {
  it("preserves exports that cannot be used as local bindings in the glue module", async () => {
    const names = ["await", "eval", "arguments", "default", "__vite__wasmModule"];
    // Export one immutable i32 global per name, initialized to its index.
    const globals = names.flatMap((_, i) => [0x7f, 0, 0x41, i, 0x0b]);
    const entries = names.flatMap((name, i) => [Buffer.byteLength(name), ...Buffer.from(name), 3, i]);
    const section = (id, body) => [id, body.length + 1, names.length, ...body];
    const bytes = Buffer.from([0, 97, 115, 109, 1, 0, 0, 0, ...section(6, globals), ...section(7, entries)]);

    const dir = await fs.mkdtemp(join(tmpdir(), "vite-plugin-wasm-"));
    try {
      const filename = join(dir, "exports.wasm");
      await fs.writeFile(filename, bytes);
      const glue = await generateGlueCode(filename, { initWasm: "initWasm", wasmUrl: "bytes" });
      const source = `
        const bytes = Uint8Array.of(${bytes.join(",")});
        const initWasm = async (imports, bytes) => (await WebAssembly.instantiate(bytes, imports)).instance.exports;
        ${glue}
      `;
      const wasm = await import(`data:text/javascript;base64,${Buffer.from(source).toString("base64")}`);
      names.forEach((name, i) => assert.strictEqual(wasm[name].value, i));
    } finally {
      await fs.rm(dir, { recursive: true });
    }
  });

  it("should generate valid glue code for WASM with invalid identifier exports (e.g., syscall.seek)", async () => {
    const filename = require.resolve("@wasm-fmt/gofmt/wasm");
    const glueCode = await generateGlueCode(filename, {
      initWasm: "__vite__initWasm",
      wasmUrl: "__vite__wasmUrl"
    });

    assert.ok(glueCode.includes('as "syscall.seek"'));
    assert.ok(!/const syscall\.seek/.test(glueCode));
  });
});
