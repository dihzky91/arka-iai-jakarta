import { defineConfig } from "vitest/config";
import base from "../../vitest.config";

export default defineConfig({
  ...base,
  test: { ...base.test, environment: "node", include: ["scripts/b1/*-fixture.test.ts"] },
});
