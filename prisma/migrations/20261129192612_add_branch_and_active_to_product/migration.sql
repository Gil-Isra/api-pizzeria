-- AlterTable
ALTER TABLE `Product`
    ADD COLUMN `active` BOOLEAN NOT NULL DEFAULT true,
    ADD COLUMN `branchId` INTEGER NOT NULL DEFAULT 1;

-- AddForeignKey
ALTER TABLE `Product`
    ADD CONSTRAINT `Product_branchId_fkey`
    FOREIGN KEY (`branchId`) REFERENCES `Branch`(`id`)
    ON DELETE RESTRICT ON UPDATE CASCADE;