-- AlterTable
ALTER TABLE `user` ADD COLUMN `email_verified` BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN `verification_expires_at` DATETIME(3) NULL,
    ADD COLUMN `verification_token_hash` VARCHAR(191) NULL;
