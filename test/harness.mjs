// Test harness for the component store (vox.9, see PATCHES.md). It drives the REAL store (use-m2a-store.ts) and the
// REAL editor-side logic (use-sync-relation-nodes.ts) with:
// - a fake editor: the document is a flat list of component nodes (only those matter to the store logic);
// - a fake relation per row, shared by that row's editors (in the Studio every editor of a row writes the same
//   `editor_nodes` value): saved junction rows, plus the pending create / update / delete of the next save;
// - `save()`, which turns the pending changes into the stored junction rows, as Directus would.
// The order in which editors' fetches answer (`answer(ed)`) is the timing the tests control.
import "./hooks.mjs";
import { randomUUID } from "node:crypto";

let fresh = 0;

export async function newWorld() {
    const q = `?fresh=${++fresh}`;
    const { useM2aStore } = await import(`../src/interface/composables/use-m2a-store.ts${q}`);
    const { useSyncRelationNodes } = await import(`../src/interface/composables/use-sync-relation-nodes.ts${q}`);
    const store = useM2aStore();
    const rows = new Map();
    const editors = [];

    function relationOf(row) {
        return {
            junctionPrimaryKeyField: "id",
            relationInfo: { value: { junctionField: { collection: "collection" } } },
            duplicationFieldsSchema: {},
            findDisplayItem(id) {
                if (row.created.has(id)) return { ...row.created.get(id), $type: "created" };
                if (row.saved.has(id)) return { ...row.saved.get(id), $type: row.deleted.has(id) ? "deleted" : row.updated.has(id) ? "updated" : undefined };
                return undefined;
            },
            create(...items) {
                for (const it of items) row.created.set(it.id, JSON.parse(JSON.stringify(it))); // store items are Vue proxies
            },
            update(...items) {
                for (const it of items) if (it?.item?.label !== undefined) row.updated.set(it.id, it.item.label);
            },
            remove(...items) {
                for (const it of items) {
                    if (row.deleted.has(it.id)) row.deleted.delete(it.id); // core: removing a removed item restores it
                    else if (row.created.has(it.id)) row.created.delete(it.id);
                    else row.deleted.add(it.id);
                }
            },
            deleteItem(item) {
                this.remove(item);
            },
            addCreateUpdateDeleteProps() {},
            mergeItemWithEdits(item, edits) {
                if (edits?.item) item.item = { ...item.item, ...edits.item };
            },
            cloneItemByDuplicationFields(item) {
                return { collection: item.collection, item: { label: item.item?.label } };
            },
        };
    }

    /** A saved row: `links` = [{ id, label }] (its junction rows). */
    function row(key, links = []) {
        const r = { key, saved: new Map(), created: new Map(), updated: new Map(), deleted: new Set() };
        for (const l of links) r.saved.set(l.id, { id: l.id, collection: "component_link", item: { id: randomUUID(), label: l.label } });
        r.relation = relationOf(r);
        rows.set(key, r);
        return r;
    }
    /** The list one editor's fetch returns for its row (each editor gets its own copy, equal content). */
    const fetched = (r) => structuredClone([...r.saved.values()]);

    /** Mount an editor of `field` on row `rowKey`, whose document holds the component ids `doc`. Runs onCreate. */
    function mount(rowKey, field, doc = []) {
        const r = rows.get(rowKey);
        const ed = { id: randomUUID(), row: r, field, nodes: doc.map(node) };
        const editor = {
            value: {
                state: {
                    get doc() {
                        // text between components: nodeIndex 0, 2, 4… (adjacent equal ids would read as one node split by marks)
                        return { descendants: (cb) => ed.nodes.forEach((n, i) => cb(n, 2 * i, null, 2 * i)) };
                    },
                    get tr() {
                        const tr = { setNodeMarkup: () => tr, addMark: () => tr, setMeta: () => tr };
                        return tr;
                    },
                },
                view: { dispatch() {} },
                schema: { marks: { "relation-mark": { create: (attrs) => ({ attrs }) } } },
            },
        };
        ed.sync = useSyncRelationNodes({ m2aRelation: r.relation, editor, editorField: ed.id });
        ed.sync.resetRelationNodes();
        editors.push(ed);
        return ed;
    }
    const node = (id) => ({ type: { name: "relation-inline-block" }, attrs: { id, junction: "j", collection: "component_link" }, marks: [], nodeSize: 1 });
    const ids = (ed) => ed.nodes.map((n) => n.attrs.id);

    return {
        store,
        row,
        rowOf: (key) => rows.get(key),
        mount,
        ids,
        unmount(ed) {
            editors.splice(editors.indexOf(ed), 1);
        },
        /** The editor's fetch answers: its `fetchedItems` watcher runs initFetchedItems. */
        answer(ed) {
            ed.sync.initFetchedItems(fetched(ed.row));
        },
        /** A keystroke that changes text only: onUpdate → syncRelationNodes. */
        type(ed) {
            ed.sync.syncRelationNodes();
        },
        /** Backspace / cut over the component `id`. */
        removeNode(ed, id) {
            ed.nodes = ed.nodes.filter((n) => n.attrs.id !== id);
            ed.sync.syncRelationNodes();
        },
        /** Paste a slice holding the component `id` (copy or cut from anywhere in the tab). */
        paste(ed, id) {
            ed.nodes.push(node(id));
            ed.sync.syncRelationNodes();
        },
        /** Insert a NEW component through the toolbar and its drawer (stageEdits, new item). */
        insertNew(ed, label) {
            // stageEdits: insertNode (the editor's onUpdate runs before the store knows the id), create, store.create
            const id = randomUUID();
            ed.nodes.push(node(id));
            ed.sync.syncRelationNodes();
            const item = { id, collection: "component_link", item: { label } };
            ed.row.relation.create(item);
            store.create(structuredClone(item), "id", ed.id);
            return id;
        },
        /** Edit an existing component in its drawer (stageEdits, existing item). */
        editComponent(ed, id, label) {
            const item = { id, collection: "component_link", item: { label } };
            ed.row.relation.update(item);
            store.update(structuredClone(item), "id");
        },
        /** Save the rows on screen (rows with a mounted editor): what Directus stores, then the rows hold that as
         *  saved (pending edits cleared). Rows of an item navigated away from are left as they are. */
        save() {
            const out = {};
            for (const r of rows.values()) {
                if (!editors.some((e) => e.row === r)) continue;
                const junction = new Map();
                for (const [id, j] of r.saved) if (!r.deleted.has(id)) junction.set(id, r.updated.has(id) ? { ...j, item: { ...j.item, label: r.updated.get(id) } } : j);
                for (const [id, j] of r.created) junction.set(id, { ...j, item: { id: randomUUID(), ...j.item } });
                const docs = editors.filter((e) => e.row === r).flatMap((e) => ids(e));
                out[r.key] = {
                    junction: [...junction.keys()],
                    labels: Object.fromEntries([...junction].map(([id, j]) => [id, j.item.label])),
                    orphans: [...junction.keys()].filter((id) => !docs.includes(id)),
                    missing: docs.filter((id) => !junction.has(id)),
                };
                r.saved = junction;
                r.created = new Map();
                r.updated = new Map();
                r.deleted = new Set();
            }
            return out;
        },
    };
}
