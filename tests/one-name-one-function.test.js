// one-name-one-function.test.js -- app.js and sync.js share one page, so two top-level functions
// of the same name silently replace each other. Found on 2026-12-24: a second saveView() made
// "Save" of the view builder lose the view, and the _rows() of sync.js replaced that of app.js.
// Run: node tests/one-name-one-function.test.js (also run by node tests/run.js)
'use strict';
const fs = require('fs'), path = require('path');
const seen = new Map();
let bad = 0;
for(const f of ['app.js', 'sync.js']){
  const src = fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  for(const m of src.matchAll(/^(?:async\s+)?function\s*\*?\s*([\w$]+)|^(?:let|const|var|class)\s+([\w$]+)/gm)){
    const n = m[1] || m[2];
    if(seen.has(n)){ bad++; console.log('FAIL ' + n + ' is declared in ' + seen.get(n) + ' and again in ' + f); }
    seen.set(n, f);
  }
}
if(seen.size < 500){ bad++; console.log('FAIL only ' + seen.size + ' names found, the search is broken'); }
if(!bad) console.log('PASS ' + seen.size + ' names, each declared once');
process.exit(bad ? 1 : 0);
