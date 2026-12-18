ALTER TABLE `mc_accounts` ADD `no_bank_format_debet` text;--> statement-breakpoint
ALTER TABLE `mc_accounts` ADD `no_bank_format_kredit` text;--> statement-breakpoint
ALTER TABLE `mc_txns` ADD `keterangan` text DEFAULT '';