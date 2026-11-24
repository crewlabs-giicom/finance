CREATE TABLE `mc_accounts` (
	`id` text PRIMARY KEY NOT NULL,
	`group_id` text,
	`nama_rek` text NOT NULL,
	`no_rek` text DEFAULT '',
	`currency` text NOT NULL,
	`urutan` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`group_id`) REFERENCES `bank_groups`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `mc_accounts_group_idx` ON `mc_accounts` (`group_id`);--> statement-breakpoint
CREATE TABLE `mc_allocations` (
	`id` text PRIMARY KEY NOT NULL,
	`debit_txn_id` text NOT NULL,
	`credit_txn_id` text NOT NULL,
	`jumlah_fx` real NOT NULL,
	`kurs` real NOT NULL,
	FOREIGN KEY (`debit_txn_id`) REFERENCES `mc_txns`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`credit_txn_id`) REFERENCES `mc_txns`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `mc_allocations_debit_idx` ON `mc_allocations` (`debit_txn_id`);--> statement-breakpoint
CREATE INDEX `mc_allocations_credit_idx` ON `mc_allocations` (`credit_txn_id`);--> statement-breakpoint
CREATE TABLE `mc_txns` (
	`id` text PRIMARY KEY NOT NULL,
	`account_id` text NOT NULL,
	`tanggal` text NOT NULL,
	`description` text DEFAULT '',
	`teller` text DEFAULT '',
	`debet` real DEFAULT 0 NOT NULL,
	`kredit` real DEFAULT 0 NOT NULL,
	`saldo` real DEFAULT 0 NOT NULL,
	`kurs` real,
	`urutan` real,
	FOREIGN KEY (`account_id`) REFERENCES `mc_accounts`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `mc_txns_account_tanggal_idx` ON `mc_txns` (`account_id`,`tanggal`,`urutan`);