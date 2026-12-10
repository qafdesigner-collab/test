/*
 * Multi Replace — Illustrator side (ExtendScript, ES3).
 *
 * The panel calls MR_run("<uri-encoded JSON>").
 * All pairs are replaced in ONE pass, so a chain like
 *   Unit 1 -> Unit 5,  Unit 5 -> Unit 8
 * never turns an original "Unit 1" into "Unit 8".
 * Longer search words win over shorter ones ("Unit 10" before "Unit 1").
 * Only the matched characters are rewritten, so font/colour/size stay.
 */

function MR_escRe(s) {
    return s.replace(/[.*+?^${}()|[\]\\\/]/g, "\\$&");
}

function MR_isWordChar(c) {
    return /[A-Za-z0-9_]/.test(c);
}

function MR_key(s, matchCase) {
    return "k_" + (matchCase ? s : s.toLowerCase());
}

function MR_jsonStr(s) {
    s = String(s);
    return '"' + s.replace(/\\/g, "\\\\").replace(/"/g, '\\"')
                  .replace(/\r/g, "\\r").replace(/\n/g, "\\n") + '"';
}

function MR_parse(encoded) {
    // Payload is our own JSON produced by the panel; JSON is a JS literal.
    return eval("(" + decodeURIComponent(encoded) + ")");
}

/* Build one regex for all pairs + lookup table find -> replace. */
function MR_build(pairs, opt) {
    var clean = [], map = {}, i;
    for (i = 0; i < pairs.length; i++) {
        var f = pairs[i].find;
        if (!f) continue;
        var k = MR_key(f, opt.matchCase);
        if (map.hasOwnProperty(k)) continue;          // first row wins
        map[k] = pairs[i].replace === undefined ? "" : String(pairs[i].replace);
        clean.push(f);
    }
    if (!clean.length) return null;

    clean.sort(function (a, b) { return b.length - a.length; });

    var parts = [];
    for (i = 0; i < clean.length; i++) {
        var w = clean[i], p = MR_escRe(w);
        if (opt.wholeWord) {
            if (MR_isWordChar(w.charAt(0))) p = "\\b" + p;
            if (MR_isWordChar(w.charAt(w.length - 1))) p = p + "\\b";
        }
        parts.push(p);
    }
    return {
        re: new RegExp(parts.join("|"), opt.matchCase ? "g" : "gi"),
        map: map
    };
}

/* Replace `len` characters starting at `idx` while keeping the formatting
   of the first matched character. */
function MR_replaceAt(tf, idx, len, rep) {
    var j;
    if (rep.length === 0) {
        for (j = len - 1; j >= 0; j--) tf.characters[idx + j].remove();
        return;
    }
    for (j = len - 1; j >= 1; j--) tf.characters[idx + j].remove();
    tf.characters[idx].contents = rep;
}

/* Returns number of matches in this frame (and replaces them if doReplace). */
function MR_frame(tf, rx, opt, doReplace) {
    var txt = tf.contents, m, list = [];
    rx.re.lastIndex = 0;
    while ((m = rx.re.exec(txt)) !== null) {
        if (m[0].length === 0) { rx.re.lastIndex++; continue; }
        list.push({ i: m.index, s: m[0] });
    }
    if (!doReplace || !list.length) return list.length;

    // work from the end so earlier indexes stay valid
    for (var k = list.length - 1; k >= 0; k--) {
        var rep = rx.map[MR_key(list[k].s, opt.matchCase)];
        if (rep === undefined) continue;
        if (rep === list[k].s) continue;
        MR_replaceAt(tf, list[k].i, list[k].s.length, rep);
    }
    return list.length;
}

function MR_collectFromItems(items, out) {
    for (var i = 0; i < items.length; i++) {
        var it = items[i];
        if (!it) continue;
        if (it.typename === "TextFrame") out.push(it);
        else if (it.typename === "GroupItem") MR_collectFromItems(it.pageItems, out);
    }
}

function MR_framesFor(doc, scope) {
    var out = [], i;
    if (scope === "selection") {
        var sel = doc.selection;
        if (!sel) return out;
        if (sel.typename === "TextRange") {          // cursor inside text
            var tfs = sel.story.textFrames;
            for (i = 0; i < tfs.length; i++) out.push(tfs[i]);
        } else {
            MR_collectFromItems(sel, out);
        }
        return out;
    }
    for (i = 0; i < doc.textFrames.length; i++) out.push(doc.textFrames[i]);
    return out;
}

/* Main entry. mode: "count" | "replace" */
function MR_run(encoded) {
    try {
        if (app.documents.length === 0) return '{"error":"No document is open."}';

        var data = MR_parse(encoded);
        var opt = {
            matchCase: !!data.matchCase,
            wholeWord: !!data.wholeWord,
            scope: data.scope || "document"
        };
        var doReplace = data.mode === "replace";
        var rx = MR_build(data.pairs || [], opt);
        if (!rx) return '{"error":"Add at least one word to find."}';

        var docs = [];
        if (opt.scope === "all") {
            for (var d = 0; d < app.documents.length; d++) docs.push(app.documents[d]);
        } else {
            docs.push(app.activeDocument);
        }

        var original = app.activeDocument;
        var total = 0, framesHit = 0, skipped = 0;

        for (var di = 0; di < docs.length; di++) {
            var doc = docs[di];
            if (docs.length > 1) app.activeDocument = doc;
            var frames = MR_framesFor(doc, opt.scope);
            for (var fi = 0; fi < frames.length; fi++) {
                try {
                    var n = MR_frame(frames[fi], rx, opt, doReplace);
                    if (n > 0) { total += n; framesHit++; }
                } catch (e) {
                    skipped++;                           // locked / hidden etc.
                }
            }
        }
        if (docs.length > 1) app.activeDocument = original;
        if (doReplace) app.redraw();

        return '{"matches":' + total + ',"frames":' + framesHit +
               ',"skipped":' + skipped + ',"docs":' + docs.length +
               ',"mode":' + MR_jsonStr(data.mode) + '}';
    } catch (err) {
        return '{"error":' + MR_jsonStr(err.message || err) + '}';
    }
}

/* ---------- Import / export of word lists (plain text files) ---------- */

function MR_exportList(encodedText) {
    try {
        var f = File.saveDialog("Save word list", "Text:*.txt");
        if (!f) return "";
        if (!/\.txt$/i.test(f.name)) f = new File(f.fsName + ".txt");
        f.encoding = "UTF-8";
        f.open("w");
        f.write(decodeURIComponent(encodedText));
        f.close();
        return "ok:" + encodeURIComponent(f.name);
    } catch (e) {
        return "err:" + encodeURIComponent(e.message || e);
    }
}

function MR_importList() {
    try {
        var f = File.openDialog("Open word list", "Text/CSV:*.txt;*.csv;*.tsv");
        if (!f) return "";
        f.encoding = "UTF-8";
        f.open("r");
        var t = f.read();
        f.close();
        return "ok:" + encodeURIComponent(t);
    } catch (e) {
        return "err:" + encodeURIComponent(e.message || e);
    }
}
