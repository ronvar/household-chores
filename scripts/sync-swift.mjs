import { readFile, writeFile } from "node:fs/promises";
import { z } from "zod/v4";
import { householdContract } from "../lib/household-contract.ts";

const registry = z.registry();
for (const [id, schema] of Object.entries(householdContract)) registry.add(schema, { id });
const { schemas } = z.toJSONSchema(registry);

function swiftType(schema, enumName) {
  if (schema.enum) return enumName;
  if (schema.$ref) return schema.$ref;
  if (schema.anyOf?.length === 2 && schema.anyOf.some((variant) => variant.type === "null")) {
    return `${swiftType(schema.anyOf.find((variant) => variant.type !== "null"), enumName)}?`;
  }
  if (schema.type === "array") return `[${swiftType(schema.items, enumName)}]`;
  if (schema.type === "integer") return "Int";
  if (schema.type === "number") return "Double";
  if (schema.type === "string") return "String";
  if (schema.type === "boolean") return "Bool";
  throw new Error(`Unsupported Swift API field: ${JSON.stringify(schema)}`);
}

function model(name, schema) {
  const fields = Object.entries(schema.properties);
  const names = fields.map(([key]) => key.replace(/_([a-z])/g, (_, letter) => letter.toUpperCase()));
  const identifiable = schema.properties.id?.type === "integer" && name !== "AssignmentMutation";
  const lines = [`struct ${name}: Codable, Sendable${identifiable ? ", Identifiable" : ""} {`];
  for (const [[key, field], property] of fields.map((field, index) => [field, names[index]])) {
    const enumName = property[0].toUpperCase() + property.slice(1);
    const type = swiftType(field, enumName);
    if (field.enum) {
      lines.push(`    enum ${enumName}: String, Codable, Sendable {`);
      for (const value of field.enum) lines.push(`        case ${value}`);
      lines.push("    }", "");
    }
    lines.push(`    let ${property}: ${type}${!schema.required?.includes(key) && !type.endsWith("?") ? "?" : ""}`);
  }
  if (fields.some(([key], index) => key !== names[index])) {
    lines.push("", "    private enum CodingKeys: String, CodingKey {");
    fields.forEach(([key], index) => lines.push(`        case ${names[index]}${key === names[index] ? "" : ` = "${key}"`}`));
    lines.push("    }");
  }
  lines.push("}");
  return lines.join("\n");
}

const path = new URL("../apple/HouseholdChores/HouseholdContract.generated.swift", import.meta.url);
const swift = "// Generated from lib/household-contract.ts. Run npm run sync:swift.\n\n" +
  Object.entries(schemas).map(([name, schema]) => model(name, schema)).join("\n\n") + "\n";

if (process.argv.includes("--check")) {
  if (await readFile(path, "utf8").catch(() => "") !== swift) {
    console.error("Swift models are out of date. Run npm run sync:swift and commit the result.");
    process.exitCode = 1;
  }
} else {
  await writeFile(path, swift);
}
