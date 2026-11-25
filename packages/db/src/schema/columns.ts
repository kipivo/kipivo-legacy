import { timestamp } from "drizzle-orm/pg-core";

export const date = (name: string) => timestamp(name, { withTimezone: true });
export const createdAt = () => date("created_at").defaultNow().notNull();
export const updatedAt = () =>
  date("updated_at")
    .defaultNow()
    .$onUpdate(() => new Date())
    .notNull();
