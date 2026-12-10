/** Audit application-owned copy without treating customer data or protocol examples as UI. */
import fs from "node:fs";
import ts from "typescript";
const root = new URL("../src/", import.meta.url);
const catalogPath = new URL("locales/en.json", root);
const catalog = JSON.parse(fs.readFileSync(catalogPath, "utf8"));
const messages = new Set();
const failures = [];
const technical = new Set([
  "Relay360",
  "POST",
  "GET",
  "HTML",
  "JSON",
  "SMS",
  "WhatsApp",
  "English",
  "Pseudo (test)",
]);
const attrs = new Set([
  "aria-label",
  "label",
  "title",
  "description",
  "eyebrow",
  "navigationLabel",
  "mainLabel",
]);
for (const file of fs
  .readdirSync(root)
  .filter((file) => /\.(tsx|ts)$/.test(file))) {
  const source = ts.createSourceFile(
    file,
    fs.readFileSync(new URL(file, root), "utf8"),
    ts.ScriptTarget.Latest,
    true,
  );
  const report = (node, text) =>
    failures.push(
      `${file}:${source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1}: ${text}`,
    );
  function visit(node) {
    // Static descriptors and locally stored errors are translated at their render sites.
    if (
      ts.isPropertyAssignment(node) &&
      ["label", "detail"].includes(node.name.getText(source)) &&
      ts.isStringLiteral(node.initializer)
    )
      messages.add(node.initializer.text);
    if (
      (ts.isCallExpression(node) || ts.isNewExpression(node)) &&
      ["Error", "ApiError", "setError", "setNotice", "setListError"].includes(
        node.expression.getText(source),
      )
    ) {
      function collect(value) {
        if (ts.isStringLiteral(value) && /[A-Z]|\s/.test(value.text))
          messages.add(value.text);
        else if (ts.isConditionalExpression(value)) {
          collect(value.whenTrue);
          collect(value.whenFalse);
        } else if (
          ts.isBinaryExpression(value) &&
          value.operatorToken.kind === ts.SyntaxKind.BarBarToken
        )
          collect(value.right);
      }
      for (const value of node.arguments || []) collect(value);
    }
    if (
      ts.isCallExpression(node) &&
      ["t", "sourceText"].includes(node.expression.getText(source)) &&
      node.arguments.length &&
      ts.isStringLiteral(node.arguments[0])
    )
      messages.add(node.arguments[0].text);
    if (ts.isJsxText(node)) {
      const text = node.text.replace(/\s+/g, " ").trim();
      if (
        /[A-Za-z]/.test(text) &&
        !technical.has(text) &&
        !/^\/|^https?:|^\{\{/.test(text)
      )
        report(node, `Uncatalogued rendered text: ${text}`);
    }
    if (
      ts.isJsxAttribute(node) &&
      attrs.has(node.name.getText(source)) &&
      node.initializer &&
      ts.isStringLiteral(node.initializer)
    )
      report(node, "Literal display/accessibility attribute");
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      /^toLocale/.test(node.expression.name.text)
    )
      report(node, "Use the explicit locale/zone formatters");
    ts.forEachChild(node, visit);
  }
  visit(source);
}
if (process.argv.includes("--write")) {
  for (const message of messages) catalog[message] ??= message;
  fs.writeFileSync(
    catalogPath,
    JSON.stringify(
      Object.fromEntries(
        Object.entries(catalog).sort(([a], [b]) => a.localeCompare(b)),
      ),
      null,
      2,
    ) + "\n",
  );
} else {
  for (const message of messages)
    if (!Object.hasOwn(catalog, message))
      failures.push(`Missing English catalog entry: ${message}`);
}
if (failures.length) {
  console.error(failures.join("\n"));
  process.exitCode = 1;
} else
  console.log(
    `Checked ${messages.size} literal message references; ${Object.keys(catalog).length} English catalog entries.`,
  );
