// _words.js -- tr() and its family, and esc(), for tests that run a piece of app.js or sync.js without the rest of the file.
// Every vm sandbox and the globals get the real functions from the APP_TEXT block of app.js, in English.
// Used by _extract.js and _app-sandbox.js; a test without those requires it itself.
const fs = require('fs'), path = require('path'), vm = require('vm');
const src = fs.readFileSync(path.join(__dirname, '../app.js'), 'utf8');
const block = src.slice(src.indexOf('/* APP_TEXT */'), src.indexOf('/* END_APP_TEXT */'));
if (!block) throw new Error('no APP_TEXT block in app.js');
const esc = /^function esc\(.*$/m.exec(src)[0]; // shown texts are escaped, so a piece needs it as well
const words = new Function('document', 'fetch', 'navigator', 'localStorage',
  block + '\n' + esc + '\nreturn { tr, trn, trKey, appLang, appLocale, esc };')(undefined, undefined, {}, { getItem: () => null, setItem(){} });
const give = o => { for (const k of Object.keys(words)) if (!(k in o)) o[k] = words[k]; return o; };
give(globalThis);
const create = vm.createContext;
vm.createContext = (sandbox, ...rest) => create(give(sandbox || {}), ...rest);
const runNew = vm.runInNewContext;
vm.runInNewContext = (code, sandbox, ...rest) => runNew(code, give(sandbox || {}), ...rest);
const runScript = vm.Script.prototype.runInNewContext;
vm.Script.prototype.runInNewContext = function(sandbox, ...rest){ return runScript.call(this, give(sandbox || {}), ...rest); };
module.exports = words;
