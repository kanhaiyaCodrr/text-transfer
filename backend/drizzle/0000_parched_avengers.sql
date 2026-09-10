CREATE TABLE `transfers` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`transfer_code` varchar(16) NOT NULL,
	`secure_token` varchar(64) NOT NULL,
	`status` enum('active','consumed','expired') NOT NULL DEFAULT 'active',
	`one_time` boolean NOT NULL DEFAULT true,
	`text_length` int unsigned NOT NULL DEFAULT 0,
	`created_at` datetime(3) NOT NULL,
	`expires_at` datetime(3) NOT NULL,
	`consumed_at` datetime(3),
	CONSTRAINT `transfers_id` PRIMARY KEY(`id`),
	CONSTRAINT `idx_transfers_code` UNIQUE(`transfer_code`),
	CONSTRAINT `idx_transfers_token` UNIQUE(`secure_token`)
);
--> statement-breakpoint
CREATE INDEX `idx_transfers_status` ON `transfers` (`status`);--> statement-breakpoint
CREATE INDEX `idx_transfers_expires` ON `transfers` (`expires_at`);