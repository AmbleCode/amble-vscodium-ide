import { defineConfig } from "vitest/config";

// This add-on has a type-only client entry, so the tests need no SDK alias. node_modules is a link
// to the host's app/node_modules (see .github/workflows/test.yml); the tests also read the host catalog.
export default defineConfig({ test: { include: ["tests/**/*.test.ts"] } });
