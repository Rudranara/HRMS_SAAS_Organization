ALTER TABLE `organizations`
    ADD COLUMN `departments` JSON NULL,
    ADD COLUMN `departmentReviewVersion` INTEGER NOT NULL DEFAULT -1;
