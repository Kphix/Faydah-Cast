import type { InviteFacts } from "../brand/upgrade";

export interface Me {
  email: string;
  isAdmin: boolean;
  /** False until the listener has seen the listening notice and finished signing up. */
  ready: boolean;
  /** What they asked to be called, or null. */
  name: string | null;
  emailConsent: boolean;
  targetingConsent: boolean;
  /** Which notifications they agreed to, besides the reminders they set. */
  episodesConsent: boolean;
  newsConsent: boolean;
  offersConsent: boolean;
  /** Whether member extras are open to them. */
  paying: boolean;
  /** What they were given privately, or null. */
  access: MyAccess | null;
  /** The id of the font pairing they chose, or null for the app's own. Always null for someone who isn't paying. */
  font: string | null;
  /** The owner has answered their question and they haven't opened it. */
  hasReply: boolean;
  /** For the owner only: how many new listeners and unanswered questions there are. Always 0 for anyone else. */
  waiting: number;
}

/** Access the owner gave someone without payment. */
export interface MyAccess {
  /** The id of a tier in brand.ts. */
  tier: string;
  /** null means until it is removed. */
  expiresAt: number | null;
}

export interface GivenAccess extends MyAccess {
  id: string;
  email: string;
  createdAt: number;
  /** False until someone has signed up with this email. */
  joined: boolean;
}

export interface Show {
  id: string;
  title: string;
  description: string;
  coverUrl: string | null;
}

export interface Episode {
  id: string;
  showId: string;
  showTitle: string;
  coverUrl: string | null;
  title: string;
  number: number | null;
  description: string;
  publishAt: number;
  isFree: boolean;
  durationMs: number;
  /** Changes when the recording is replaced. */
  audioVersion: string;
  /** From a show of invocations, which people repeat rather than follow from where they stopped. */
  isInvocation: boolean;
  /** How many times it is usually repeated, or null. */
  usualTimes: number | null;
}

export interface Progress {
  positionMs: number;
  finished: boolean;
}

export interface LibraryItem extends Episode {
  progress: Progress | null;
}

export interface Reminder extends Episode {
  remindAt: number;
}

export interface Library {
  history: LibraryItem[];
  favourites: LibraryItem[];
  saved: LibraryItem[];
  reminders: Reminder[];
  recommended: Episode[];
}

export interface Topic {
  id: string;
  name: string;
  /** Whether the person asking picked it as a favourite. */
  chosen: boolean;
}

export interface Reflection {
  id: string;
  episodeId: string;
  episodeTitle: string;
  showTitle: string;
  coverUrl: string | null;
  positionMs: number;
  message: string;
  createdAt: number;
}

export interface Reflections {
  /** The most this listener can ever write, or null for no limit. */
  limit: number | null;
  written: number;
  items: Reflection[];
}

export type Invite = { id: number } & InviteFacts;

export interface Home {
  shows: Show[];
  latest: Episode[];
  trending: Episode[];
}

export interface Feedback {
  id: number;
  email: string;
  message: string;
  createdAt: number;
  handled: boolean;
}

export interface AdminShow extends Show {
  published: boolean;
  isInvocations: boolean;
}

export interface AdminEpisode {
  id: string;
  showId: string;
  title: string;
  number: number | null;
  description: string;
  status: "draft" | "published";
  publishAt: number | null;
  topicIds: string[];
  usualTimes: number | null;
  audio: { bytes: number; durationMs: number; contentType: string } | null;
}

export interface EpisodeStats {
  episodeId: string;
  title: string;
  showTitle: string;
  listeners: number;
  finishRate: number | null;
  plays: number;
  minutes: number;
  replays: number;
  /** Extra times round while repeating. Not included in plays or minutes. */
  repeats: number;
  favourites: number;
  /** The minute bookmarked by the most listeners, once at least three have. Never what they wrote. */
  topMoment: { minute: number; listeners: number } | null;
  /** How many unfinished listens stopped in each tenth of the episode. */
  stops: number[];
}

export interface Stats {
  days: number;
  playsToday: number;
  activeListeners: number;
  minutes: number;
  accounts: number;
  emailContacts: number;
  invites: { kind: InviteFacts["kind"]; shown: number; closed: number; accepted: number }[];
  daily: { day: string; plays: number; minutes: number }[];
  episodes: EpisodeStats[];
}

/** A notification the owner writes. */
export interface AnnouncementDraft {
  kind: "episodes" | "news" | "offers";
  audience: "everyone" | "free" | "members" | "topic";
  topicId: string | null;
  /** What a tap opens. null is the home page. */
  episodeId: string | null;
  title: string;
  message: string;
}

export interface Reach { people: number }

export interface Announcement extends AnnouncementDraft, Reach {
  id: string;
  topic: string | null;
  sendAt: number;
  status: "scheduled" | "sending" | "cancelled";
  opened: number;
  /** People it hasn't gone to yet, usually because it is night where they are. */
  waiting: number;
}

export interface AnnouncementPage {
  /** False until the app has its notification key. */
  ready: boolean;
  sent: Announcement[];
  /** What a tap can open, newest first. */
  episodes: { id: string; title: string; publishAt: number }[];
}

/** Someone with an account, as the owner sees them. What they write in reflections is never part of this. */
export interface Member {
  id: string;
  email: string;
  name: string | null;
  joinedAt: number;
  access: MyAccess | null;
  /** The rest is added up overnight. */
  lastActiveAt: number | null;
  minutes: number;
  finished: number;
  emailConsent: boolean;
  notifications: boolean;
}

export interface MemberPage { total: number; members: Member[] }

export interface Dashboard { accounts: number; newThisWeek: number; withAccess: number; reachable: number; feedbackThisWeek: number }

export interface Message { id: number; fromOwner: boolean; message: string; createdAt: number }
export interface MyMessages { messages: Message[]; blocked: boolean }

interface ConversationPerson { userId: string; email: string; name: string | null; waiting: boolean; blocked: boolean; updatedAt: number }
export interface ConversationSummary extends ConversationPerson { latest: string }
export interface Conversation extends ConversationPerson { messages: Message[] }

/** What the owner hasn't dealt with yet, and which of it they want on their phone. */
export interface OwnerNews {
  joinedCount: number;
  /** The newest few. */
  joined: { email: string; name: string | null; joinedAt: number }[];
  questions: number;
  alerts: { signups: boolean; questions: boolean };
}
