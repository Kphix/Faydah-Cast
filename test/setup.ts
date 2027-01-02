import { applyD1Migrations } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { beforeEach } from "vitest";
import type { TestEnv } from "./helpers";

const test = env as unknown as TestEnv;
await applyD1Migrations(test.MAIN_DB, test.MAIN_MIGRATIONS);
await applyD1Migrations(test.LISTENING_DB, test.LISTENING_MIGRATIONS);

const MAIN = ["live_messages", "live_groups", "searches", "search_totals", "tool_requests", "tool_names", "weekly_messages", "ratings", "weekly_settings", "trivia_board", "trivia_games", "trivia_questions", "deeds_done", "deeds", "calendar_blocks", "calendar_links", "prayer_changes", "prayer_plans", "sales", "subscriptions", "payers", "prices", "stripe_setup", "own_comments", "own_notes", "goals", "posts", "polls", "daily_reminders", "own_reminders", "prayer_points", "messages", "welcome", "voice_people", "voice_notes", "conversations", "owner_alerts", "announcement_deliveries", "announcements", "live_classes", "grant_opens", "grant_people", "grants", "tag_opens", "user_tags", "tags", "segments", "group_episodes", "episode_groups", "admin_log", "feedback", "upgrade_invites", "reflections", "listener_topics", "episode_topics", "topics", "reminders", "push_subscriptions", "push_passes", "favourite_episodes", "saved_episodes", "marketing_consents", "profiles", "transcripts", "chapters", "drafts", "audio_files", "episodes", "shows", "code_requests", '"session"', '"account"', '"verification"', '"rateLimit"', '"user"'];
const LISTENING = ["play_events", "playback_progress", "episode_daily_stats", "episode_totals", "listener_stats"];

beforeEach(async () => {
  await test.MAIN_DB.batch(MAIN.map((table) => test.MAIN_DB.prepare(`DELETE FROM ${table}`)));
  await test.LISTENING_DB.batch(LISTENING.map((table) => test.LISTENING_DB.prepare(`DELETE FROM ${table}`)));
});
