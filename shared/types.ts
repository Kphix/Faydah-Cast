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
  /** Whether member extras are open to them. */
  paying: boolean;
  /** What they were given privately, or null. */
  access: MyAccess | null;
  /** The id of the font pairing they chose, or null for the app's own. Always null for someone who isn't paying. */
  font: string | null;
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
