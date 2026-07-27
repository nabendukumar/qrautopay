import {
  integer,
  pgTable,
  serial,
  text,
  timestamp,
} from "drizzle-orm/pg-core";

export const botUsers = pgTable("bot_users", {
  id: serial("id").primaryKey(),
  telegramId: text("telegram_id").notNull().unique(),
  username: text("username"),
  firstName: text("first_name").notNull(),
  language: text("language").notNull().default("en"),
  balancePaise: integer("balance_paise").notNull().default(0),
  referralCount: integer("referral_count").notNull().default(0),
  referredBy: text("referred_by"),
  pendingAction: text("pending_action"),
  pendingMethod: text("pending_method"),
  pendingAccount: text("pending_account"),
  pendingMessageId: integer("pending_message_id"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const qrRequests = pgTable("qr_requests", {
  id: serial("id").primaryKey(),
  telegramId: text("telegram_id").notNull(),
  pricePaise: integer("price_paise").notNull(),
  status: text("status").notNull().default("pending"),
  adminMessageId: integer("admin_message_id"),
  link: text("link"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
});

export const withdrawals = pgTable("withdrawals", {
  id: serial("id").primaryKey(),
  telegramId: text("telegram_id").notNull(),
  method: text("method").notNull(),
  account: text("account").notNull(),
  amountPaise: integer("amount_paise").notNull(),
  status: text("status").notNull().default("pending"),
  adminMessageId: integer("admin_message_id"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});