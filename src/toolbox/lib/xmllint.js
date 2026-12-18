// libxml2's xmllint (xmllint-wasm) run on the page's own thread.
// The package starts a module worker from xmllint-browser.mjs and fetches xmllint.wasm next to it.
// Studio Pro 11.12 fails to load that .mjs module and blocks workers, so the build bundles both
// into this chunk instead (see the xmllint plugin in build.mjs): the Emscripten module comes from
// 'xmllint-wasm/runtime' and the WebAssembly binary from 'xmllint-wasm/xmllint.wasm'.
import Module from 'xmllint-wasm/runtime';
import wasmBinary from 'xmllint-wasm/xmllint.wasm';

const MiB = 16; // WebAssembly pages per MiB
let compiled;

/** Runs xmllint with the given files and arguments; resolves with its exit code, stdout and stderr. */
export function runXmllint({ files, args, initialMemoryMiB = 16, maxMemoryMiB = 32 }) {
  compiled ??= WebAssembly.compile(wasmBinary);
  return new Promise((resolve) => {
    let stdout = '';
    let stderr = '';
    let done = false;
    const finish = (exitCode) => { if (!done) { done = true; resolve({ exitCode, stdout, stderr }); } };
    Module({
      inputFiles: files,
      arguments: args,
      print: (text) => { stdout += `${text}\n`; },
      printErr: (text) => { stderr += `${text}\n`; },
      onExit: finish,
      onAbort: (reason) => { stderr += `WASM Abort: ${reason}\n`; finish(-1); },
      wasmMemory: new WebAssembly.Memory({ initial: initialMemoryMiB * MiB, maximum: maxMemoryMiB * MiB }),
      // Compile the 760 KB binary once and only instantiate it for every run.
      instantiateWasm(imports, receive) {
        compiled.then(async (mod) => receive(await WebAssembly.instantiate(mod, imports), mod))
          .catch((e) => { stderr += `${e?.message ?? e}\n`; finish(-1); });
        return {};
      },
    }).catch((e) => { stderr += `${e?.message ?? e}\n`; finish(-1); });
  });
}

/**
 * Validates XML against XSD schemas. Resolves { valid, errors: [{ loc: { fileName, lineNumber } | null, message }] };
 * rejects when xmllint fails for another reason, such as a schema that does not compile.
 */
export async function validateXML({ xml, schema }) {
  const args = [...schema.flatMap((s) => ['--schema', s.fileName]), '--noout', ...xml.map((x) => x.fileName)];
  const { exitCode, stderr } = await runXmllint({ files: [...xml, ...schema], args });
  if (exitCode === 0) return { valid: true, errors: [] };
  if (exitCode !== 3 && exitCode !== 4) throw Object.assign(new Error(stderr), { code: exitCode });
  const errors = stderr.split('\n').filter((l) => l.trim() && !l.trim().endsWith(' validates') && !/ fails to validate$/.test(l.trim())).map((line) => {
    const [fileName, lineNumber, ...rest] = line.split(':');
    return fileName && lineNumber && rest.length && /^\d+$/.test(lineNumber.trim())
      ? { loc: { fileName, lineNumber: Number(lineNumber) }, message: rest.join(':').trim() }
      : { loc: null, message: line };
  });
  return { valid: false, errors };
}
