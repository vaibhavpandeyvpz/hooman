import { defineConfig } from "prisma/config";

export default defineConfig({
  schema: "schema.prisma",
  migrations: { path: "migrations" },
  datasource: {
    url:
      process.env.HOOMAN_DATABASE_URL ??
      "file:../../../../.hooman/prisma-dev.db",
  },
});
