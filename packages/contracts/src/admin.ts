import { z } from "zod";

/** Internal admin panel (not part of the public product): read-only views of the database. */

export const AdminProduct = z.enum(["nexus", "keel", "stratum"]);
export type AdminProduct = z.infer<typeof AdminProduct>;

/** One cell as sent to the browser: large text and JSON are cut short by the server. */
export const AdminCell = z.union([z.string(), z.number(), z.boolean(), z.null()]);
export type AdminCell = z.infer<typeof AdminCell>;

export const AdminMe = z.object({ email: z.string() });
export type AdminMe = z.infer<typeof AdminMe>;

export const AdminTableInfo = z.object({
  name: z.string(),
  label: z.string(),
  product: AdminProduct,
  rows: z.number().int().nonnegative(),
  /** Newest row by the table's own timestamp column; null when the table is empty. */
  latestAt: z.iso.datetime().nullable(),
});
export type AdminTableInfo = z.infer<typeof AdminTableInfo>;

export const AdminOverview = z.object({
  generatedAt: z.iso.datetime(),
  databaseBytes: z.number().nonnegative(),
  users: z.number().int().nonnegative(),
  tables: z.array(AdminTableInfo),
});
export type AdminOverview = z.infer<typeof AdminOverview>;

export const AdminUser = z.object({
  id: z.string(),
  email: z.string().nullable(),
  role: z.string().nullable(),
  createdAt: z.iso.datetime().nullable(),
  lastSignInAt: z.iso.datetime().nullable(),
  confirmedAt: z.iso.datetime().nullable(),
});
export type AdminUser = z.infer<typeof AdminUser>;

export const AdminColumn = z.object({ name: z.string(), type: z.string() });
export type AdminColumn = z.infer<typeof AdminColumn>;

export const AdminTablePage = z.object({
  table: z.string(),
  label: z.string(),
  product: AdminProduct,
  total: z.number().int().nonnegative(),
  limit: z.number().int().positive(),
  offset: z.number().int().nonnegative(),
  /** The column rows are sorted by, newest first. */
  orderBy: z.string(),
  columns: z.array(AdminColumn),
  rows: z.array(z.record(z.string(), AdminCell)),
});
export type AdminTablePage = z.infer<typeof AdminTablePage>;

export const AdminPageQuery = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).max(10_000_000).default(0),
});
export type AdminPageQuery = z.infer<typeof AdminPageQuery>;
