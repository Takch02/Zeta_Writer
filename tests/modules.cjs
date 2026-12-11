// Isolate DOM fixtures, timers and Chrome API mocks in a separate realm per test.
const ts = require('typescript');
const vm = require('node:vm');
const path = require('node:path');
const { readFileSync } = require('node:fs');
const source = path.resolve(__dirname, '../extension');
const compiled = new Map();
function load(ctx, entry, mocks = {}) {
  const cache = new Map(Object.entries(mocks));
  function execute(name) {
    if (cache.has(name)) return cache.get(name);
    const file = path.join(source, name + '.ts');
    if (!compiled.has(file)) {
      const { outputText } = ts.transpileModule(readFileSync(file, 'utf8'), {
        fileName: file,
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
      });
      compiled.set(
        file,
        new vm.Script('(function(exports, require){' + outputText + '\n})', { filename: file }),
      );
    }
    const exports = {};
    cache.set(name, exports);
    compiled.get(file).runInContext(ctx)(exports, (id) =>
      execute(path.posix.join(path.posix.dirname(name), id)),
    );
    return exports;
  }
  return execute(entry);
}
module.exports = { load };
