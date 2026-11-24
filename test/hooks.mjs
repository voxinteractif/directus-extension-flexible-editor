// Module resolution for the store tests (vox.9, see PATCHES.md). Lets Node 22 load the editor's own TypeScript
// sources with no new dependency:
// - `lodash` -> `lodash-es` (already installed): Node cannot take named exports from lodash's CommonJS build.
// - extensionless relative imports (`./use-m2a-store`) -> `.ts`.
// - `@tiptap/pm/model` -> a stub: use-sync-relation-nodes.ts imports two TYPES from it without `import type`, and
//   Node's type stripping keeps that import, so the real module fails to link (`Attrs` is not an export).
// - `?fresh=N` on an import is passed on to its relative imports, so each test gets its own store module (the
//   store is module-global state).
// - FE_STORE=<path to a use-m2a-store.ts> swaps the store for another copy (e.g. the vox.8 one, to see the tests fail).
import { registerHooks } from "node:module";
import { pathToFileURL } from "node:url";

const STUB = "data:text/javascript,export class Node {}; export const Attrs = undefined;";
const STORE_TAIL = "/src/interface/composables/use-m2a-store.ts";
const swapStore = process.env.FE_STORE ? pathToFileURL(process.env.FE_STORE).href : null;
const REPO_STORE = new URL(".." + STORE_TAIL, import.meta.url).href;

registerHooks({
    resolve(specifier, context, next) {
        if (specifier === "lodash") specifier = "lodash-es";
        if (specifier === "@tiptap/pm/model") return { url: STUB, shortCircuit: true };
        const parent = context.parentURL ? new URL(context.parentURL) : null;
        if (parent && swapStore && context.parentURL.startsWith(swapStore) && !specifier.startsWith(".")) {
            // bare imports of a swapped store resolve from the repo's node_modules
            context = { ...context, parentURL: REPO_STORE };
        }
        if (parent && specifier.startsWith(".") && /\.(ts|mjs)$/.test(parent.pathname) && !parent.pathname.includes("/node_modules/")) {
            const url = new URL(specifier, parent);
            if (!/\.[a-z]+$/.test(url.pathname)) url.pathname += ".ts";
            if (!url.search) url.search = parent.search;
            if (swapStore && url.pathname.endsWith(STORE_TAIL)) return { url: swapStore + url.search, shortCircuit: true };
            return { url: url.href, shortCircuit: true };
        }
        return next(specifier, context);
    },
});
