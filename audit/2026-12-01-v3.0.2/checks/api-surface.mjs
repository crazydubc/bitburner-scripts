// Validate runtime API references against the selected release's public declarations.
// Includes literal calls through the repository's RAM-offloaded namespace helpers.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {resolve} from 'node:path';
import {engine, requireDependency} from './engine-adapter.mjs';
const ts = requireDependency('typescript'), root = new URL('../../../', import.meta.url);
const declarations = resolve(engine, 'src/ScriptEditor/NetscriptDefinitions.d.ts');
const program = ts.createProgram([declarations], {skipLibCheck: true, target: ts.ScriptTarget.ESNext});
const checker = program.getTypeChecker(), defs = program.getSourceFile(declarations);
const nsDecl = defs.statements.find(n => ts.isInterfaceDeclaration(n) && n.name.text === 'NS');
assert(nsDecl, 'Official NS interface');
const nsType = checker.getTypeAtLocation(nsDecl);
const aliases = {singRun: 'singularity', singReadMany: 'singularity', corpRun: 'corporation', sleeveRun: 'sleeve',
  stockRun: 'stock', hnRun: 'hacknet', gangRun: 'gang', bbRun: 'bladeburner', stanekRun: 'stanek'};
const files = execFileSync('rg', ['--files', '-g', '*.js', '-g', '!audit/**'], {cwd: root, encoding: 'utf8'}).trim().split('\n').sort();
const checked = new Set(), missing = [], dynamic = new Set();
function literal(n) {return n && (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) ? n.text : null;}
function access(n) {
  if (ts.isIdentifier(n)) return n.text === 'ns' ? [] : null;
  if (ts.isPropertyAccessExpression(n)) {const p = access(n.expression); return p && [...p, n.name.text];}
  if (ts.isElementAccessExpression(n)) {const p = access(n.expression), name = literal(n.argumentExpression); return p && name && [...p, name];}
  return null;
}
function check(path, file, node) {
  if (!path?.length) return;
  const name = path.join('.'); checked.add(name);
  // Documented optional 3.0.2 namespace with a deliberate 3.0.1 fallback.
  if (path[0] === 'port' && !checker.getPropertyOfType(nsType, 'port')) return;
  // Undocumented, existing API explicitly exported by Extra.ts.
  if (name === 'heart.break' || name === 'heart') return;
  let type = nsType;
  for (const part of path) {
    const symbol = checker.getPropertyOfType(type, part);
    if (!symbol) {
      const line = node.getSourceFile().getLineAndCharacterOfPosition(node.getStart()).line + 1;
      missing.push(`${file}:${line}: ns.${name}`); return;
    }
    type = checker.getTypeOfSymbolAtLocation(symbol, nsDecl);
  }
}
for (const file of files) {
  const source = ts.createSourceFile(file, readFileSync(new URL(file, root), 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  assert.equal(source.parseDiagnostics.length, 0, file + ' parses');
  function visit(n) {
    if (ts.isPropertyAccessExpression(n) || ts.isElementAccessExpression(n)) {
      const path = access(n);
      if (path && !((ts.isPropertyAccessExpression(n.parent) || ts.isElementAccessExpression(n.parent)) && n.parent.expression === n)) check(path, file, n);
    }
    if (ts.isCallExpression(n) && ts.isIdentifier(n.expression)) {
      const namespace = aliases[n.expression.text], method = literal(n.arguments[1]);
      if (namespace && n.arguments[0]?.getText(source) === 'ns') {
        if (method) check([namespace, method], file, n);
        else dynamic.add(file + ':' + n.expression.text);
      }
      if (n.expression.text === 'purchase' && literal(n.arguments[1]) && literal(n.arguments[2]))
        check([literal(n.arguments[1]), literal(n.arguments[2])], file, n);
    }
    ts.forEachChild(n, visit);
  }
  visit(source);
}
assert.deepEqual(missing, [], 'Runtime APIs missing from this game release');
console.log(JSON.stringify({runtimeFiles: files.length, apiPaths: checked.size, dynamicCallSitesForManualReview: [...dynamic]}, null, 2));
