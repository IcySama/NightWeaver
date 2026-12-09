CREATE TABLE `chat_summaries` (
	`id` text PRIMARY KEY NOT NULL,
	`chat_id` text NOT NULL,
	`up_to_message_id` text NOT NULL,
	`content` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	FOREIGN KEY (`chat_id`) REFERENCES `chats`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`up_to_message_id`) REFERENCES `messages`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `chat_summaries_chat_idx` ON `chat_summaries` (`chat_id`);