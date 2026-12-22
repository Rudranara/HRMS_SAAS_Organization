ALTER TABLE `organizations` ADD COLUMN `workSchedules` JSON NULL, ADD COLUMN `workScheduleVersion` INTEGER NOT NULL DEFAULT 0;
