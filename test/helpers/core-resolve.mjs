// Test-only: the module imports Resolution Core from its installed folder (../../pf2e-resolution-core). Outside a Foundry Data folder, send
// those imports to PF2E_CORE, or the test world's copy.
import { pathToFileURL } from "node:url";
import { homedir } from "node:os";
const CORE = process.env.PF2E_CORE ?? `${homedir()}/foundry-feat-test/Data/modules/pf2e-resolution-core`;
export async function resolve(specifier, context, next) {
    const at = specifier.indexOf("pf2e-resolution-core/");
    if (at >= 0 && specifier.startsWith("../")) return next(pathToFileURL(`${CORE}/${specifier.slice(at + "pf2e-resolution-core/".length)}`).href, context);
    return next(specifier, context);
}
