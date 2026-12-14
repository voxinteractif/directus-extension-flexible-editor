# PATCHES — Vox Interactif fork divergence manifest

Fork of [formfcw/directus-extension-flexible-editor](https://github.com/formfcw/directus-extension-flexible-editor)
at upstream tag `v1.8.4`. License stays **GPL-3.0**; upstream author notices
are preserved. Versioning: `1.8.4-vox.N` (upstream base + fork revision).

Discipline (mirrors the voxinteractif/directus core fork): every divergence
from upstream is listed here, one entry per patch, newest first. Upstream
fixes are cherry-picked deliberately — upstream tracks newer Directus hosts
while this fork serves the frozen `11.17.2-vox` line.

**Boundary rule:** this repo never imports from, and is never imported by,
`directus-vox-bundle` (GPL/proprietary separation). Interaction happens only
through the Directus extension runtime.

## Patches

### vox.10 — A component's drag handle no longer drags the list item around the editor

**Symptom.** In an editor shown inside a sortable list item (the Vox bundle's
`inline-filtered-m2a` / `inline-m2a` blocks, its other inline lists, core's
`list`), pressing a link or component's ═ handle drags the WHOLE list item
(Sortable's ghost on the block), and the component does not move in the text.
Reported on Carbeau (« Numéros précédents », 2026-12-14).

**Mechanism.** Those lists use vuedraggable with `handle: '.drag-handle'`.
Sortable 1.14 accepts a press when `closest(target, '.drag-handle', list)` finds
an element, at any depth inside the list, so the node view's icon
(`class="drag-handle"`) counted as the list's handle, and Sortable then dragged
the list's direct child that contains it.

**Fix.** `src/interface/tools/relation-block/NodeView.vue`: the icon's class is
`fe-drag-handle` (and its styles). `data-drag-handle`, which Tiptap reads for
the node's own drag, is unchanged. No schema or content change.

**Checked** on the local 2.0 kit (2026-12-14) with a real mouse drag through
Chrome's native drag: before, the press marked the block `sortable-chosen` and
the chip stayed put; after, the block list did not react, the chip moved after
the third one, and the block's own handle still picked the block.

### vox.9 — A component keeps its owner when its row's list is initialised again

**Symptom.** When a row with two or more editor fields (a label and a help,
for example) is on screen next to another saved row (core's translations
split view, a nested drawer), the first keystroke in one editor gives its link
or component a **new junction id**; the old junction row is saved too,
referenced by nothing. Removing such a component later leaves its row behind,
and a cut between two editors of the row becomes a copy (or the save is
refused: « ID: Value has to be unique »). Rows with one editor field are not
affected. Also in upstream `v1.9.0` (the store is identical there).

**Mechanism** (proven by tracing, 2026-11-24):

- The store (`use-m2a-store.ts`) keeps ONE « last initialised list » marker
  for the whole tab. Each editor runs `initFetchedItems` when its OWN fetch
  answers; if the list differs from the marker, `init` replaces every item of
  the list with a fresh entry whose owner (`field`) is `null`, and only the
  calling editor claims back the items of its own document.
- In the split view the fetches answer by field position (fr label, en label,
  fr help, en help). The en label flips the marker, so the fr help initialises
  the fr list again and wipes the fr label's claim.
- On the next edit, `syncInsertedNodes` sees an active component « from a
  different editor », treats it like a paste and calls `duplicateItem`;
  `deactivateUnusedItems` skips the old one (« another editor's »), so it
  stays in the relation.

**Change.** In `init`, an item the store already holds keeps its `field`
instead of being reset to `null`. One line.

**Deliberately unchanged:** everything else `init` resets (`edits`, `new`,
`active`, `currentItem`, `item`); the paste logic (a copy from another field
or row is still a new component; a cut still moves it); the store is still
shared by every editor of the tab (upstream's « Stage 2 » TODOs). Known left:
a list is still initialised again when another row's list came in between,
so a component's pending drawer edit is forgotten if the block is collapsed
and expanded after another block was opened and the component is then cut
and pasted or copied (see the tests' notes below).

**Tests.** The repo's first tests: `npm test` (Node's built-in runner, no
dependency) runs `test/*.test.mjs` against the REAL `use-m2a-store.ts` and
`use-sync-relation-nodes.ts`, with a fake editor document and a fake relation
(`test/harness.mjs`). `test/hooks.mjs` is the only workaround needed to load
the TypeScript sources in Node 22: `lodash` → `lodash-es`, extensionless
relative imports → `.ts`, a stub for `@tiptap/pm/model` (two types imported
without `import type`), and a `?fresh=N` query so each test gets its own
store. `FE_STORE=<path to another use-m2a-store.ts> npm test` runs the cases
on another copy: on the vox.8 store every « interleaved » case fails and every
« grouped » case passes.

**Verified** on the local kit (Directus `11.17.2-vox.8`, 2026-11-24), real
input events, stored data read after each save: part A's whole matrix (15
cases, 3 runs each from a fresh load) with no orphan or re-created component;
the cut between two editors keeps its id and the copy into the other row is a
second component, save accepted. With part A's tracing on top of the fix, the
failing order (labels first, then helps) still happens and the re-initialised
items keep their owners. The vox.8 checks (V1–V9), the relational spike's
remount and removal scenarios, and M2 / M15 as a « Client - Content » user
pass. Not shipped (tried, store-level): remembering the last list per row. It
keeps a pending drawer edit across a collapse and expand, but it also keeps an
edit the person discarded by leaving the item and saves it on the next cut and
paste.

### vox.8 — An editor claims its document's components when it is created

**Symptom.** A link or component inserted in an editor whose row is not saved
yet (a new block, a new translation row) is **duplicated** when the editor is
closed and opened again (a collapsed and re-expanded block, a drawer, a tab)
and the text is then edited. The document points at the copy; the original
junction row is saved too and referenced by nothing.

**Mechanism** (upstream code, unchanged up to upstream `v1.9.0`):

- Every mounted editor gets a new random id (`interface.vue`,
  `uniqueEditorField = ref(uuidv4())`), since upstream `0897efa`
  (2025-01-05, « use UUID instead of field name for editor field », after
  upstream issue #59).
- The component store (`use-m2a-store.ts`) is global to the tab; each item
  remembers the editor that owns it (`field`).
- The only place an editor took ownership of the components in its document
  was `initFetchedItems` → `setEditorFields`, which runs when the relation's
  fetched list changes. For a row that is not saved (`primaryKey` `+`) that
  list is set to `[]` synchronously during setup, before the watcher exists,
  so it never runs: the components keep the previous mount's id.
- On the next edit `syncInsertedNodes` sees an active component « from a
  different editor », treats it like a paste from another field and calls
  `duplicateItem`.

**Change.** `use-sync-relation-nodes.ts`, `resetRelationNodes()` (called on
`onCreate` and when the value is replaced from outside) now also calls
`m2aStore.setEditorFields(editorNodeIds, editorField)`, so a new mount owns the
components its own document references. One added line.

**Deliberately unchanged:** pasting a component from another field or the
other language still makes a copy (those ids are not in the pasting editor's
document when it is created); cut and paste inside one editor still moves it;
two languages side by side keep their own components (upstream #59); an
editor still never removes a component it does not own. The store is still
global (upstream's « Stage 2 » TODOs).

**Known edge:** if two mounted editors' documents contain the same component
id (only possible with already-broken data, such as a copied item), the
editor created last now owns it.

**Verified** on the local kit (Directus `11.17.2-vox.8`, 2026-11-24), stored
data read through the API after each save:

- Before (vox.7): a link in a new block's content, block collapsed and
  expanded, one character typed, saved → 2 junction rows, the document
  pointing at the second. Same on the form builder's success message of a new
  translation row, and with a block component (Component Heading). A block
  whose translation row was already saved did not duplicate (its relation
  fetch claims the components after mount).
- After (vox.8): one row per component in all of those cases; a saved link
  unchanged; two languages side by side keep their own rows; copy + paste in
  the same editor and into the other language make independent copies; cut +
  paste keeps the same id (new and saved link); undo + redo leaves one row;
  deleting a link removes its junction row; same result for a non-admin
  editor (« Client - Content » + « Client - App Access »). No new console
  message from the editor.

### vox.7 — Add the missing Underline mark

Upstream ships every other inline mark (bold, italic, strike, code, subscript,
superscript) but never implemented underline — the string does not appear
anywhere in upstream `v1.8.4`, and `git log -S"underline"` on this fork is
empty, so this is an omission being filled, not a revert of a removal.

- **New tool** `src/interface/tools/underline.ts`, modelled on `strike.ts`:
  `@tiptap/extension-underline`, icon `format_underlined`, shortcut `Mod+U`,
  `extendMarkRangeIfUnselected` so a collapsed cursor toggles the whole word
  like every other mark here. Registered in `src/interface/tools/index.ts`
  between `italic` and `strike` (conventional B / I / U toolbar order) and
  labelled from the Directus core key `$t:wysiwyg_options.underline`, which
  already exists in the fork's `en-US.yaml` — no new translation string.
- **`shared/extensions.ts`** gets `Underline` too. This is the non-obvious
  half: that array backs `/content` and `src/display`, and a mark missing
  from it is **silently dropped** when stored JSON is rendered. Editor-side
  registration alone would produce content that looks right while authoring
  and loses its underlines everywhere it is displayed.
- **Renders `<u>`** — Tiptap's mark emits `<u>` and parses `<u>` plus
  `text-decoration: underline`, so pasted underlined text is preserved. Chosen
  over a `styledSpan` registry entry (vox.2) deliberately: `<u>` is semantic
  and needs no site CSS, whereas a registry style renders a
  `prose-style--*` class that is invisible on any site without a matching rule.
- **Existing fields with an explicit `tools` array do not get it**, per the
  freezing behaviour documented under vox.6. New fields and every field on the
  default toolset pick it up automatically, since `interfaceOptionsDefault`
  maps all optional tools.
- Consumer requirement: the frontend renderer
  `@voxinteractif/directus-flexible-editor` must be **≥ 2.3.0**, which adds the
  matching `Underline` to its static extension list. An older renderer drops
  the mark for the same reason `shared/extensions.ts` does.

### vox.6 — Fix blank Interface tab; link tools back on by default

Two changes, unrelated to each other.

**1. Upstream bug: `options()` throws, blanking the whole Interface tab.**

- `src/interface/index.ts`, `getRelatedAnyCollections()`: the guard
  `if (!relationNodesValues.length) return;` dereferences the result of a
  `.find()`, which is `undefined` when no relation on the m2a field has a
  non-empty `one_allowed_collections`. The `TypeError` escapes `options()`,
  so the App cannot build the options form and the **entire Interface tab of
  the field detail drawer renders blank** — no interface picker, no options,
  nothing. Fixed by optional-chaining the guard (`relationNodesValues?.length`),
  matching every other "not configured" branch in that function: return early
  and simply omit the relation-node options.
- Trigger: a field with `meta.options.m2aField` pointing at an m2a alias whose
  relation has `one_allowed_collections = null`. Verified on the finfo
  instance, where all 19 `editor_nodes` relations are in that state. Dormant
  until a provisioner hook began writing `m2aField` onto fields — the crash
  needs `m2aField` set AND the allowed-collections list empty.
- **Untouched upstream code** (`git diff 0cee9fb..HEAD` never included this
  file). Submitted upstream as
  [formfcw#83](https://github.com/formfcw/directus-extension-flexible-editor/pull/83)
  — drop this patch once it lands there and the fix is rebased in.

**2. Link tools are default-ON again — REVERTS the vox.5/vox.4 default.**

- `src/interface/tools/index.ts`: `interfaceOptionsDefault` is back to the
  upstream form — every optional tool, `link` / `removeLink` / `autolink`
  included. The `HIDDEN_BY_DEFAULT` list is gone.
- Why the vox.4/vox.5 premise was wrong: `component_link` resolves **internal**
  targets. It has never covered external URLs, `mailto:`, or in-page anchors.
  So hiding the link tools did not steer operators toward the house pattern —
  it deleted a capability with no replacement, on every site, house ones
  included.
- Why not per-field re-enabling instead: writing an explicit `tools` array
  **freezes** that field's toolset — tools added by later fork revisions (the
  vox.2 styles, anything after) never appear on it, and every newly created
  field starts from the default again. Under vox.5 that cost fell on the site
  with a functional need and recurred forever; a site is 40+ fields. Under
  vox.6 it falls only on sites choosing to enforce a stylistic preference.
- The house preference for `component_link` stands as **guidance, not a
  toolbar lockout**. A site that wants it enforced sets `tools` explicitly per
  field, accepting the freeze knowingly.
- `src/interface/interface.vue`: vox.5's conditional base-Link registration is
  **kept** and now carries a comment explaining its narrowed role — it fires
  only for fields that opted out explicitly (including any field patched during
  the vox.4/vox.5 window), keeping their existing links intact through edits.
- Content safety: no content migration either way. Documents keep their `link`
  marks regardless of toolset, and the Vox frontend renderer registers Link
  independently.

### vox.5 — Link tools hidden by default (SUPERSEDED BY vox.6 — default reverted)

- vox.4 removed the link tools from the registry outright; that force-strips
  link authoring from every field fleet-wide, including legacy sites whose
  fields explicitly enable them. Corrected approach:
- `src/interface/tools/index.ts`: all three link tools (`link`,
  `removeLink`, `autolink`) restored as-is; they are only excluded from
  `interfaceOptionsDefault` — hidden on every field that uses the default
  toolset, still listed in the Tools option so legacy sites re-enable per
  field with full behavior.
- `src/interface/interface.vue`: when a field's toolset excludes the link
  tools, the Link mark is registered as a base extension
  (`openOnClick: false, autolink: false`) so legacy content keeps its links
  intact through edits; fields WITH link tools get the tool-configured Link
  (no double registration).

### vox.4 — Remove link tools (SUPERSEDED — do not deploy; see vox.5, then vox.6)

- `src/interface/tools/index.ts`: the three link tools (`add`, `remove`,
  `auto`) are removed from the registry — raw editor links confuse operators
  when the house pattern is the `component_link` inline component (resolved
  targets, per-language URLs, variants). They also disappear from the Tools
  option list.
- `src/interface/interface.vue`: the Link mark stays registered as a BASE
  extension (`openOnClick: false, autolink: false`) so legacy content keeps
  its links intact through edits and continues to render — there is simply no
  UI to author new ones.

### vox.3 — Toolbar: guard optional shortcut in the Formats dropdown

- `src/interface/components/Toolbar.vue`: `tool.shortcut` is optional per the
  Tool type, but the Formats dropdown called `translateShortcut(tool.shortcut)`
  unconditionally (`keys.map` on undefined) — opening the dropdown crashed the
  field for any format-group tool without a shortcut. Latent upstream bug
  exposed by the vox.2 style tools (which deliberately ship no shortcuts).
  Fixed with `v-if="tool.shortcut?.length"` on the hint.

### vox.2 — House style primitives (styledSpan mark + callout node)

- `shared/vox-styles.ts`: two TipTap extensions — `styledSpan` mark
  (inline, `data-style` attr) and `callout` node (block, `data-variant`
  attr, `content: block+`). Defined in `/shared` so the display and the
  published `/content` subpath render them too (registered in
  `shared/extensions.ts`).
- `src/interface/styles-registry.ts`: the constrained style lists (inline:
  lead / fine-print / highlight; block: info / warning / pull-quote). One
  entry = one toolbar tool everywhere; narrow per field via the standard
  Tools option. Free-form class input is deliberately not offered.
- `src/interface/tools/styled-span.ts` + `callout.ts`: tool factories
  (`groups: ["format"]` → they appear in the native Formats dropdown).
  Registered in `src/interface/tools/index.ts`.
- `src/interface/interface.vue`: approximate admin preview styles on
  Directus theme variables; site CSS owns the real visuals
  (`prose-style--<key>` / `prose-callout--<variant>` classes emitted by the
  Vox frontend renderer).
- Adding a future style = one registry entry (+ site CSS). Keys are stored
  in content JSON — never rename existing keys.

### vox.1 — Fork bootstrap (no functional change)

- `package.json`: renamed to `@voxinteractif/directus-extension-flexible-editor`,
  version `1.8.4-vox.1`, repository URL updated, `publishConfig` →
  GitHub Packages. Interface/display ids (`flexible-editor-interface`,
  `flexible-editor-display`) and all option keys are UNCHANGED — existing
  fields migrate with zero schema or content changes.
- Added this `PATCHES.md`.

