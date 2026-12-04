-- Separate from the table migration: Postgres can't use a new enum value in the same transaction.
ALTER TYPE "notification_kind" ADD VALUE IF NOT EXISTS 'announcement';
