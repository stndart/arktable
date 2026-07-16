import { sqliteTable, text, integer } from 'drizzle-orm/sqlite-core';

export const users = sqliteTable('users', {
  id: text('id').primaryKey(),
  email: text('email').notNull().unique(),
  passwordHash: text('password_hash'),
  passwordAlgo: text('password_algo'), // 'scrypt' | 'sha256' | null
  oidcSub: text('oidc_sub'),
  createdAt: text('created_at').notNull(),
});

export const profiles = sqliteTable('profiles', {
  userId: text('user_id')
    .primaryKey()
    .references(() => users.id),
  layout: text('layout').notNull().default('[]'),
  marks: text('marks').notNull().default('{}'),
  skins: text('skins').notNull().default('{}'),
  updatedAt: text('updated_at').notNull(),
});

export const shares = sqliteTable('shares', {
  id: text('id').primaryKey(),
  layout: text('layout').notNull().default('[]'),
  marks: text('marks').notNull().default('{}'),
  skins: text('skins').notNull().default('{}'),
  parent: text('parent'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const characters = sqliteTable('characters', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  class: text('class').notNull(),
  subclass: text('subclass').notNull().default(''),
  rarity: text('rarity').notNull(),
  skins: text('skins').notNull().default('{}'),
  createdAt: text('created_at'),
  modifiedAt: text('modified_at'),
});

export const classSubclasses = sqliteTable('class_subclasses', {
  className: text('class_name').primaryKey(),
  subclasses: text('subclasses').notNull().default('[]'),
});

export const syncMeta = sqliteTable('sync_meta', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
});

export const sessions = sqliteTable('sessions', {
  id: text('id').primaryKey(),
  userId: text('user_id')
    .notNull()
    .references(() => users.id),
  expiresAt: integer('expires_at').notNull(),
});
