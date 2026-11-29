import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import Ajv2020 from "ajv/dist/2020.js";
test("roadmap seed obeys its Draft 2020-12 schema; invented state is rejected", () => {
  const schema = JSON.parse(readFileSync(new URL("../roadmap/units.schema.json", import.meta.url), "utf8"));
  const seed = JSON.parse(readFileSync(new URL("../roadmap/units.json", import.meta.url), "utf8"));
  const validate = new Ajv2020({ strict: true }).compile(schema);
  assert.equal(validate(seed), true, JSON.stringify(validate.errors));
  const invalid = structuredClone(seed); invalid.units[0].state = "ready";
  assert.equal(validate(invalid), false);
});
