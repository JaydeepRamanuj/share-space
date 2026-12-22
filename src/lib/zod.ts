import { z } from "zod";

/**
 * zod, configured once. Import `z` from here, not from "zod".
 *
 * `jitless`: zod 4 otherwise probes `new Function("")` to decide whether to compile
 * parsers. Our CSP has no 'unsafe-eval', so the probe is blocked and reported as a CSP
 * violation in the browser. Parsing works the same without the JIT.
 */
z.config({ jitless: true });

export { z };
