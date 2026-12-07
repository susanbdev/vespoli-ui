import assert from "node:assert/strict";
import ts from "typescript";

export function parseExamples(text) {
  const ast = ts.createSourceFile("examples.tsx", text, ts.ScriptTarget.Latest, true);
  const declaration = ast.statements.flatMap((node) => ts.isVariableStatement(node)
    ? [...node.declarationList.declarations] : []).find((node) => node.name.getText(ast) === "EXAMPLE_REGISTRY");
  let registry = declaration?.initializer;
  if (registry && ts.isAsExpression(registry)) registry = registry.expression;
  assert.ok(registry && ts.isArrayLiteralExpression(registry));
  return registry.elements.map((entry) => {
    assert.ok(ts.isObjectLiteralExpression(entry));
    const get = (name) => entry.properties.find((property) =>
      ts.isPropertyAssignment(property) && property.name.getText(ast) === name)?.initializer;
    const id = get("id")?.text;
    assert.ok(typeof id === "string" && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id));
    const render = get("render");
    assert.ok(render && ts.isArrowFunction(render) && ts.isJsxSelfClosingElement(render.body));
    const fixture = ast.statements.find((node) => ts.isFunctionDeclaration(node) && node.name?.text === render.body.tagName.getText(ast));
    assert.ok(fixture, `Missing source for ${id}`);
    const tags = new Set();
    function visit(node) {
      if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) tags.add(node.tagName.getText(ast));
      ts.forEachChild(node, visit);
    }
    visit(fixture);
    return { id, source: fixture.getText(ast), tags };
  });
}

