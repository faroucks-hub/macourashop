CREATE TABLE `stock_locations` (
	`id` text PRIMARY KEY NOT NULL,
	`variant_id` text NOT NULL,
	`country` text NOT NULL,
	`available` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`variant_id`) REFERENCES `variants`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "location_available_nonnegative" CHECK("stock_locations"."available" >= 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `stock_location_unique` ON `stock_locations` (`variant_id`,`country`);--> statement-breakpoint
CREATE TABLE `stock_transfers` (
	`id` text PRIMARY KEY NOT NULL,
	`variant_id` text NOT NULL,
	`from_location` text NOT NULL,
	`to_location` text NOT NULL,
	`quantity` integer NOT NULL,
	`note` text NOT NULL,
	`created` text NOT NULL,
	FOREIGN KEY (`variant_id`) REFERENCES `variants`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "transfer_positive" CHECK("stock_transfers"."quantity" > 0)
);
--> statement-breakpoint
ALTER TABLE `inventory_movements` ADD `stock_location` text DEFAULT 'UNASSIGNED' NOT NULL;--> statement-breakpoint
ALTER TABLE `order_lines` ADD `stock_location` text DEFAULT 'UNASSIGNED' NOT NULL;--> statement-breakpoint
ALTER TABLE `variants` ADD `stock_revision` integer DEFAULT 0 NOT NULL;