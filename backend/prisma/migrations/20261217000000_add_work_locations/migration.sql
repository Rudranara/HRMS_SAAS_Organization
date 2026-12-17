CREATE TABLE `work_locations` (
    `id` VARCHAR(36) NOT NULL,
    `organizationId` VARCHAR(36) NOT NULL,
    `name` VARCHAR(120) NOT NULL,
    `branch` VARCHAR(120) NOT NULL,
    `details` JSON NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (`id`),
    UNIQUE INDEX `work_locations_organizationId_name_key` (`organizationId`, `name`),
    CONSTRAINT `work_locations_organizationId_fkey` FOREIGN KEY (`organizationId`)
        REFERENCES `organizations` (`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
