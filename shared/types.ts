export interface AppConfig {
  appName: string;
  businessName: string;
  contactEmail: string;
}

export interface Me {
  email: string;
  isAdmin: boolean;
  /** False until the listener has seen the listening notice and finished signing up. */
  ready: boolean;
  emailConsent: boolean;
  targetingConsent: boolean;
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
}

export interface Progress {
  positionMs: number;
  finished: boolean;
}

export interface LibraryItem extends Episode {
  progress: Progress | null;
}

export interface AdminShow extends Show {
  published: boolean;
}

export interface AdminEpisode {
  id: string;
  showId: string;
  title: string;
  number: number | null;
  description: string;
  status: "draft" | "published";
  publishAt: number | null;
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
  daily: { day: string; plays: number; minutes: number }[];
  episodes: EpisodeStats[];
}
