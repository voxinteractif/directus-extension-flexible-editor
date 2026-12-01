// The component store with several editors and rows on screen (vox.9, see PATCHES.md).
// Run: npm test   (Node's built-in runner, no dependency). FE_STORE=<other use-m2a-store.ts> npm test runs the same
// cases against another copy of the store, e.g. the vox.8 one, where the « interleaved » cases fail.
//
// « interleaved » = the order core's translations split view answered in on the kit (2026-11-24): every editor's own
// fetch answers by field position, so fr label, en label, fr help, en help. « grouped » = row by row.
import { test } from "node:test";
import assert from "node:assert/strict";
import { newWorld } from "./harness.mjs";

const L = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

/** Two saved language rows (fr, en) of one item, each with a label and a help editor. */
async function twoRows({ helpLinks = false } = {}) {
    const w = await newWorld();
    const ids = { frLabel: L(1), enLabel: L(2), frHelp: L(3), enHelp: L(4) };
    w.row("fr", [{ id: ids.frLabel, label: "fr label link" }, ...(helpLinks ? [{ id: ids.frHelp, label: "fr help link" }] : [])]);
    w.row("en", [{ id: ids.enLabel, label: "en label link" }, ...(helpLinks ? [{ id: ids.enHelp, label: "en help link" }] : [])]);
    const ed = {
        frLabel: w.mount("fr", "label", [ids.frLabel]),
        frHelp: w.mount("fr", "help", helpLinks ? [ids.frHelp] : []),
        enLabel: w.mount("en", "label", [ids.enLabel]),
        enHelp: w.mount("en", "help", helpLinks ? [ids.enHelp] : []),
    };
    return { w, ids, ed };
}
const ORDERS = {
    interleaved: (e) => [e.frLabel, e.enLabel, e.frHelp, e.enHelp],
    grouped: (e) => [e.frLabel, e.frHelp, e.enLabel, e.enHelp],
};
const clean = (stored) => {
    for (const [row, s] of Object.entries(stored)) {
        assert.deepEqual(s.orphans, [], `${row}: junction rows referenced by no document`);
        assert.deepEqual(s.missing, [], `${row}: document ids with no junction row`);
    }
};

for (const [order, fires] of Object.entries(ORDERS)) {
    test(`M2 (${order}): typing in the fr label keeps its link`, async () => {
        const { w, ids, ed } = await twoRows();
        for (const e of fires(ed)) w.answer(e);
        w.type(ed.frLabel);
        assert.deepEqual(w.ids(ed.frLabel), [ids.frLabel], "the link was re-created with a new id");
        const s = w.save();
        clean(s);
        assert.deepEqual(s.fr.junction, [ids.frLabel]);
    });

    test(`M3 (${order}): links in label and help, typing in all four editors`, async () => {
        const { w, ids, ed } = await twoRows({ helpLinks: true });
        for (const e of fires(ed)) w.answer(e);
        for (const e of [ed.frLabel, ed.frHelp, ed.enLabel, ed.enHelp]) w.type(e);
        const s = w.save();
        clean(s);
        assert.deepEqual(s.fr.junction.sort(), [ids.frLabel, ids.frHelp].sort());
        assert.deepEqual(s.en.junction.sort(), [ids.enLabel, ids.enHelp].sort());
    });

    test(`M14 (${order}): removing the fr label's link removes its junction row`, async () => {
        const { w, ids, ed } = await twoRows();
        for (const e of fires(ed)) w.answer(e);
        w.removeNode(ed.frLabel, ids.frLabel);
        const s = w.save();
        clean(s);
        assert.deepEqual(s.fr.junction, [], "the removed link's row stays");
        assert.deepEqual(s.en.junction, [ids.enLabel]);
    });

    test(`M15 (${order}): a copy into the other row makes a second component, a cut between two editors of a row moves it`, async () => {
        const { w, ids, ed } = await twoRows();
        for (const e of fires(ed)) w.answer(e);
        // copy the fr label's link, paste into the en label
        w.paste(ed.enLabel, ids.frLabel);
        const copy = w.ids(ed.enLabel)[1];
        assert.notEqual(copy, ids.frLabel, "a copy pasted into another row must be a new component");
        // cut it out of the fr label, paste into the fr help
        w.removeNode(ed.frLabel, ids.frLabel);
        w.paste(ed.frHelp, ids.frLabel);
        assert.deepEqual(w.ids(ed.frHelp), [ids.frLabel], "the cut became a copy");
        const s = w.save();
        clean(s);
        assert.deepEqual(s.fr.junction, [ids.frLabel], "a move keeps one row, with the same id");
        assert.deepEqual(s.en.junction.sort(), [ids.enLabel, copy].sort());
    });

    test(`M11 (${order}): after a save and its refetch, typing again keeps the links`, async () => {
        const { w, ids, ed } = await twoRows();
        for (const e of fires(ed)) w.answer(e);
        w.type(ed.frLabel);
        clean(w.save()); // « Save and Stay »: the rows are fetched again, every editor's watcher runs again
        for (const e of fires(ed)) w.answer(e);
        w.type(ed.frLabel);
        w.type(ed.enLabel);
        const s = w.save();
        clean(s);
        assert.deepEqual(s.fr.junction, [ids.frLabel]);
        assert.deepEqual(s.en.junction, [ids.enLabel]);
    });
}

test("M6 (interleaved): three editors per row (heading, tagline, description)", async () => {
    const w = await newWorld();
    const F = ["heading", "tagline", "description"];
    const id = (l, f) => L((l === "fr" ? 10 : 20) + F.indexOf(f));
    const ed = {};
    for (const l of ["fr", "en"]) {
        w.row(l, F.map((f) => ({ id: id(l, f), label: `${l} ${f}` })));
        for (const f of F) ed[`${l}.${f}`] = w.mount(l, f, [id(l, f)]);
    }
    for (const f of F) for (const l of ["fr", "en"]) w.answer(ed[`${l}.${f}`]);
    for (const e of Object.values(ed)) w.type(e);
    const s = w.save();
    clean(s);
    for (const l of ["fr", "en"]) assert.deepEqual(s[l].junction.sort(), F.map((f) => id(l, f)).sort());
});

test("M7: one editor per row", async () => {
    const w = await newWorld();
    w.row("fr", [{ id: L(1), label: "fr" }]);
    w.row("en", [{ id: L(2), label: "en" }]);
    const fr = w.mount("fr", "label", [L(1)]), en = w.mount("en", "label", [L(2)]);
    w.answer(fr);
    w.answer(en);
    w.type(fr);
    w.type(en);
    const s = w.save();
    clean(s);
    assert.deepEqual([s.fr.junction, s.en.junction], [[L(1)], [L(2)]]);
});

test("M1: one row, two editors", async () => {
    const w = await newWorld();
    w.row("fr", [{ id: L(1), label: "label" }, { id: L(2), label: "help" }]);
    const a = w.mount("fr", "label", [L(1)]), b = w.mount("fr", "help", [L(2)]);
    w.answer(a);
    w.answer(b);
    w.type(a);
    w.type(b);
    const s = w.save();
    clean(s);
    assert.deepEqual(s.fr.junction.sort(), [L(1), L(2)]);
});

test("M12: item X, then item Y, then X again in the same tab (the store survives navigation)", async () => {
    const w = await newWorld();
    const open = (item, base) => {
        w.row(`${item}.fr`, [{ id: L(base + 1), label: `${item} fr` }]);
        w.row(`${item}.en`, [{ id: L(base + 2), label: `${item} en` }]);
        const e = {
            frLabel: w.mount(`${item}.fr`, "label", [L(base + 1)]), frHelp: w.mount(`${item}.fr`, "help"),
            enLabel: w.mount(`${item}.en`, "label", [L(base + 2)]), enHelp: w.mount(`${item}.en`, "help"),
        };
        for (const x of ORDERS.interleaved(e)) w.answer(x);
        return e;
    };
    const close = (e) => Object.values(e).forEach((x) => w.unmount(x));
    close(open("X", 100));
    const y = open("Y", 200);
    w.type(y.frLabel);
    clean(w.save());
    assert.deepEqual(w.ids(y.frLabel), [L(201)]);
    close(y);
    const x = open("X", 100);
    w.type(x.frLabel);
    clean(w.save());
    assert.deepEqual(w.ids(x.frLabel), [L(101)]);
});

test("vox.8 still holds: a link inserted in a new row, editor closed and reopened, typed again: one row", async () => {
    const w = await newWorld();
    w.row("new");
    const a = w.mount("new", "content"); // a « + » row: its fetch never answers
    const link = w.insertNew(a, "new link");
    w.unmount(a);
    const b = w.mount("new", "content", [link]); // remounted from the form value
    w.type(b);
    assert.deepEqual(w.ids(b), [link]);
    const s = w.save();
    clean(s);
    assert.deepEqual(s.new.junction, [link]);
});

test("V2: copy and paste in the same editor makes two components", async () => {
    const { w, ids, ed } = await twoRows();
    for (const e of ORDERS.interleaved(ed)) w.answer(e);
    w.paste(ed.frLabel, ids.frLabel);
    const [first, second] = w.ids(ed.frLabel);
    assert.equal(first, ids.frLabel);
    assert.notEqual(second, ids.frLabel);
    const s = w.save();
    clean(s);
    assert.equal(s.fr.junction.length, 2);
});

test("V4: cut and paste in the same editor moves the component", async () => {
    const { w, ids, ed } = await twoRows();
    for (const e of ORDERS.interleaved(ed)) w.answer(e);
    w.removeNode(ed.frLabel, ids.frLabel);
    w.paste(ed.frLabel, ids.frLabel);
    assert.deepEqual(w.ids(ed.frLabel), [ids.frLabel]);
    const s = w.save();
    clean(s);
    assert.deepEqual(s.fr.junction, [ids.frLabel]);
});
