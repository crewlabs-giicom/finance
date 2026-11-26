ALTER TABLE `mc_accounts` ADD `kurs_awal` real;--> statement-breakpoint
ALTER TABLE `mc_accounts` ADD `saldo_awal` real;--> statement-breakpoint
ALTER TABLE `mc_txns` ADD `no_bank` text DEFAULT '';--> statement-breakpoint
ALTER TABLE `mc_txns` ADD `is_opening` integer DEFAULT false NOT NULL;