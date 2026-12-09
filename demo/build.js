// Bundles the same src/ logic for the demo page, so the page runs the tested code, not a copy.
const fs = require('fs');
const R = __dirname.replace(/\/demo$/, '');
const mod = (name, file) => 'define(' + JSON.stringify(name) + ', function (module, exports) {\n' + fs.readFileSync(R + '/src/' + file + '.js', 'utf8') + '\n});\n\n';
let out = '/* Browser bundle of src/: tracker, reminders, attendance, follow-up. Same code as the tests. */\n';
out += '(function () {\n  var modules = {}, cache = {};\n';
out += '  function define(n, f) { modules[n] = f; }\n';
out += '  function req(n) { if (cache[n]) return cache[n].exports; var m = { exports: {} }; cache[n] = m; modules[n](m, m.exports); return m.exports; }\n\n';
out += mod('tracker', 'tracker');
out += mod('reminders', 'reminders');
out += mod('attendance', 'attendance');
out += mod('followup', 'followup');
out += '  window.BNT = { tracker: req("tracker"), reminders: req("reminders"), attendance: req("attendance"), followup: req("followup") };\n';
out += '})();\n';
fs.writeFileSync(__dirname + '/bundle.js', out);
console.log('demo/bundle.js', fs.statSync(__dirname + '/bundle.js').size, 'bytes');
