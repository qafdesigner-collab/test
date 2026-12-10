/* Multi Replace — panel logic (ES5 so it runs in every CEP version). */
(function () {
  'use strict';

  var LS_CURRENT = 'multiReplace.current';
  var LS_PRESETS = 'multiReplace.presets';
  var LS_OPTIONS = 'multiReplace.options';

  function $(id) { return document.getElementById(id); }

  /* ---------- talk to Illustrator ---------- */
  function evalJSX(code, cb) {
    if (window.__adobe_cep__) {
      window.__adobe_cep__.evalScript(code, function (res) { if (cb) cb(res); });
    } else {
      // opened in a normal browser (for testing the UI)
      if (cb) cb('{"error":"Not running inside Illustrator."}');
    }
  }

  function enc(s) { return encodeURIComponent(s); }
  function jsxStr(s) { return '"' + String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"'; }

  /* ---------- status ---------- */
  function status(msg, kind) {
    var el = $('status');
    el.textContent = msg;
    el.className = 'status' + (kind ? ' ' + kind : '');
  }

  /* ---------- rows ---------- */
  function makeInput(cls, value, placeholder) {
    var i = document.createElement('input');
    i.type = 'text';
    i.className = 'cell ' + cls;
    i.value = value || '';
    i.placeholder = placeholder;
    i.spellcheck = false;
    return i;
  }

  function addRow(find, replace, focus) {
    var row = document.createElement('div');
    row.className = 'row';

    var f = makeInput('find', find, 'e.g. Unit 1');
    var arrow = document.createElement('span');
    arrow.className = 'arrow';
    arrow.textContent = '→';
    var r = makeInput('replace', replace, 'e.g. Unit 5');
    var del = document.createElement('button');
    del.className = 'del';
    del.title = 'Remove row';
    del.textContent = '×';

    del.addEventListener('click', function () {
      row.parentNode.removeChild(row);
      if (!$('rows').children.length) addRow();
      saveCurrent();
    });
    f.addEventListener('input', saveCurrent);
    r.addEventListener('input', saveCurrent);
    r.addEventListener('keydown', function (e) {
      // Enter on the last row = new row
      if (e.keyCode === 13) {
        var rows = $('rows').children;
        if (rows[rows.length - 1] === row) addRow('', '', true);
        else {
          var next = row.nextSibling;
          if (next) next.querySelector('.find').focus();
        }
      }
    });
    f.addEventListener('keydown', function (e) {
      if (e.keyCode === 13) r.focus();
    });

    row.appendChild(f);
    row.appendChild(arrow);
    row.appendChild(r);
    row.appendChild(del);
    $('rows').appendChild(row);
    if (focus) f.focus();
    return row;
  }

  function getPairs() {
    var out = [], rows = $('rows').children;
    for (var i = 0; i < rows.length; i++) {
      var f = rows[i].querySelector('.find').value;
      var r = rows[i].querySelector('.replace').value;
      if (f !== '' || r !== '') out.push({ find: f, replace: r });
    }
    return out;
  }

  function setPairs(pairs) {
    $('rows').innerHTML = '';
    for (var i = 0; i < pairs.length; i++) addRow(pairs[i].find, pairs[i].replace);
    addRow();
    markDuplicates();
  }

  function markDuplicates() {
    var seen = {}, rows = $('rows').children, cs = $('matchCase').checked;
    for (var i = 0; i < rows.length; i++) {
      var v = rows[i].querySelector('.find').value;
      var k = cs ? v : v.toLowerCase();
      var dup = v !== '' && seen.hasOwnProperty('k_' + k);
      rows[i].className = 'row' + (dup ? ' dup' : '');
      rows[i].title = dup ? 'Duplicate — only the first row with this word is used' : '';
      seen['k_' + k] = true;
    }
  }

  /* ---------- text format (bulk / import / export) ---------- */
  function parseText(text) {
    var pairs = [];
    text = text.replace(/^﻿/, '');
    var lines = text.split(/\r\n|\r|\n/);
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i];
      if (/^\s*$/.test(line) || /^\s*#/.test(line)) continue;
      var parts;
      if (line.indexOf('=>') !== -1) {
        var p = line.indexOf('=>');
        parts = [line.slice(0, p), line.slice(p + 2)];
      } else if (line.indexOf('\t') !== -1) {
        var t = line.indexOf('\t');
        parts = [line.slice(0, t), line.slice(t + 1)];
      } else if ((line.match(/,/g) || []).length === 1) {
        parts = line.split(',');                    // simple CSV
      } else {
        continue;   // no separator: skip (to delete a word write "word =>")
      }
      var find = parts[0].replace(/^\s+|\s+$/g, '');
      var rep = parts[1].replace(/^\s+|\s+$/g, '');
      find = find.replace(/^"(.*)"$/, '$1');
      rep = rep.replace(/^"(.*)"$/, '$1');
      if (find !== '') pairs.push({ find: find, replace: rep });
    }
    return pairs;
  }

  function toText(pairs) {
    var lines = [];
    for (var i = 0; i < pairs.length; i++) {
      if (pairs[i].find !== '') lines.push(pairs[i].find + ' => ' + pairs[i].replace);
    }
    return lines.join('\n');
  }

  /* ---------- storage ---------- */
  function load(key, def) {
    try { var v = localStorage.getItem(key); return v ? JSON.parse(v) : def; }
    catch (e) { return def; }
  }
  function store(key, val) {
    try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) {}
  }

  function saveCurrent() {
    store(LS_CURRENT, getPairs());
    markDuplicates();
  }

  function saveOptions() {
    store(LS_OPTIONS, {
      matchCase: $('matchCase').checked,
      wholeWord: $('wholeWord').checked,
      scope: $('scope').value
    });
  }

  /* ---------- presets ---------- */
  function refreshPresets(selectName) {
    var presets = load(LS_PRESETS, {});
    var sel = $('presetSelect');
    sel.innerHTML = '<option value="">— Saved lists —</option>';
    var names = [];
    for (var n in presets) if (presets.hasOwnProperty(n)) names.push(n);
    names.sort();
    for (var i = 0; i < names.length; i++) {
      var o = document.createElement('option');
      o.value = names[i];
      o.textContent = names[i] + ' (' + presets[names[i]].length + ')';
      sel.appendChild(o);
    }
    if (selectName) sel.value = selectName;
  }

  function askName(def, cb) {
    // window.prompt is not available in CEP panels, so use a tiny inline box
    var box = document.createElement('div');
    box.className = 'section presets';
    var input = document.createElement('input');
    input.type = 'text';
    input.value = def || '';
    input.placeholder = 'List name';
    var ok = document.createElement('button');
    ok.textContent = 'OK';
    var cancel = document.createElement('button');
    cancel.textContent = 'Cancel';
    box.appendChild(input); box.appendChild(ok); box.appendChild(cancel);
    var presetsBar = document.querySelector('.presets');
    presetsBar.parentNode.insertBefore(box, presetsBar.nextSibling);
    input.focus(); input.select();

    function close(v) { box.parentNode.removeChild(box); if (v) cb(v); }
    ok.addEventListener('click', function () { close(input.value.replace(/^\s+|\s+$/g, '')); });
    cancel.addEventListener('click', function () { close(''); });
    input.addEventListener('keydown', function (e) {
      if (e.keyCode === 13) ok.click();
      if (e.keyCode === 27) cancel.click();
    });
  }

  /* ---------- run ---------- */
  var busy = false;
  function run(mode) {
    if (busy) return;
    var pairs = getPairs();
    var valid = 0;
    for (var i = 0; i < pairs.length; i++) if (pairs[i].find !== '') valid++;
    if (!valid) { status('Add at least one word in the "Find" column.', 'err'); return; }

    var payload = {
      mode: mode,
      pairs: pairs,
      matchCase: $('matchCase').checked,
      wholeWord: $('wholeWord').checked,
      scope: $('scope').value
    };
    busy = true;
    status(mode === 'replace' ? 'Replacing…' : 'Counting…');
    evalJSX('MR_run(' + jsxStr(enc(JSON.stringify(payload))) + ')', function (res) {
      busy = false;
      var r;
      try { r = JSON.parse(res); } catch (e) { status('Unexpected reply: ' + res, 'err'); return; }
      if (r.error) { status(r.error, 'err'); return; }

      var where = r.docs > 1 ? ' in ' + r.docs + ' documents' : '';
      var msg;
      if (r.mode === 'replace') {
        msg = r.matches
          ? 'Replaced ' + r.matches + ' match' + (r.matches === 1 ? '' : 'es') +
            ' in ' + r.frames + ' text object' + (r.frames === 1 ? '' : 's') + where + '.'
          : 'Nothing found' + where + '.';
      } else {
        msg = r.matches
          ? 'Found ' + r.matches + ' match' + (r.matches === 1 ? '' : 'es') +
            ' in ' + r.frames + ' text object' + (r.frames === 1 ? '' : 's') + where + '.'
          : 'Nothing found' + where + '.';
      }
      if (r.skipped) msg += ' ' + r.skipped + ' locked/hidden object(s) skipped.';
      status(msg, r.matches ? 'ok' : '');
    });
  }

  /* ---------- wire up ---------- */
  function init() {
    var opts = load(LS_OPTIONS, null);
    if (opts) {
      $('matchCase').checked = !!opts.matchCase;
      $('wholeWord').checked = opts.wholeWord !== false;
      if (opts.scope) $('scope').value = opts.scope;
    }
    setPairs(load(LS_CURRENT, [
      { find: 'Unit 1', replace: 'Unit 5' },
      { find: 'Unit 2', replace: 'Unit 8' }
    ]));
    refreshPresets();

    $('matchCase').addEventListener('change', function () { saveOptions(); markDuplicates(); });
    $('wholeWord').addEventListener('change', saveOptions);
    $('scope').addEventListener('change', saveOptions);

    $('addRow').addEventListener('click', function () { addRow('', '', true); });
    $('clearRows').addEventListener('click', function () {
      setPairs([]); saveCurrent(); status('List cleared.');
    });

    $('countBtn').addEventListener('click', function () { run('count'); });
    $('replaceBtn').addEventListener('click', function () { run('replace'); });

    // tabs
    var tabs = document.querySelectorAll('.tab');
    for (var i = 0; i < tabs.length; i++) {
      tabs[i].addEventListener('click', function () {
        var view = this.getAttribute('data-view');
        for (var j = 0; j < tabs.length; j++) tabs[j].className = 'tab' + (tabs[j] === this ? ' active' : '');
        $('rowsView').className = 'view' + (view === 'rows' ? '' : ' hidden');
        $('bulkView').className = 'view' + (view === 'bulk' ? '' : ' hidden');
        if (view === 'bulk') $('bulkText').value = toText(getPairs());
      });
    }
    $('bulkApply').addEventListener('click', function () {
      var pairs = parseText($('bulkText').value);
      setPairs(pairs); saveCurrent();
      tabs[0].click();
      status(pairs.length + ' pair(s) loaded.', 'ok');
    });

    // presets
    $('presetSelect').addEventListener('change', function () {
      var name = this.value;
      if (!name) return;
      var presets = load(LS_PRESETS, {});
      if (presets[name]) {
        setPairs(presets[name]); saveCurrent();
        status('Loaded "' + name + '".', 'ok');
      }
    });
    $('presetSave').addEventListener('click', function () {
      var pairs = getPairs();
      if (!pairs.length) { status('Nothing to save.', 'err'); return; }
      askName($('presetSelect').value, function (name) {
        var presets = load(LS_PRESETS, {});
        presets[name] = pairs;
        store(LS_PRESETS, presets);
        refreshPresets(name);
        status('Saved "' + name + '".', 'ok');
      });
    });
    $('presetDelete').addEventListener('click', function () {
      var name = $('presetSelect').value;
      if (!name) { status('Choose a saved list first.', 'err'); return; }
      var presets = load(LS_PRESETS, {});
      delete presets[name];
      store(LS_PRESETS, presets);
      refreshPresets();
      status('Deleted "' + name + '".');
    });

    // import / export through Illustrator's file dialogs
    $('exportBtn').addEventListener('click', function () {
      var text = toText(getPairs());
      if (!text) { status('Nothing to export.', 'err'); return; }
      evalJSX('MR_exportList(' + jsxStr(enc(text)) + ')', function (res) {
        if (!res) return;
        if (res.indexOf('ok:') === 0) status('Exported to ' + decodeURIComponent(res.slice(3)), 'ok');
        else status('Export failed: ' + decodeURIComponent(res.replace(/^err:/, '')), 'err');
      });
    });
    $('importBtn').addEventListener('click', function () {
      evalJSX('MR_importList()', function (res) {
        if (!res) return;
        if (res.indexOf('ok:') !== 0) {
          status('Import failed: ' + decodeURIComponent(res.replace(/^err:/, '')), 'err');
          return;
        }
        var pairs = parseText(decodeURIComponent(res.slice(3)));
        setPairs(pairs); saveCurrent();
        tabs[0].click();
        status(pairs.length + ' pair(s) imported.', 'ok');
      });
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
