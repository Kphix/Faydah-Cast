import type { Schedule } from "./deeds";
import type { Alerts, Block, Plan } from "./prayer";
import type { InviteFacts } from "../brand/upgrade";
import type { HomeLayout } from "./home";
import type { ToolId } from "../brand/tools";
import type { WeeklyKind } from "../brand/weekly";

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
  /** The ids of every level open to them, lowest first. */
  levels: string[];
  /** What they were given privately, or null. */
  access: MyAccess | null;
  /** What they pay for, or null. */
  membership: MyMembership | null;
  /** Set a few days after they cancel, until they answer it. */
  comeBack: ComeBack | null;
  /** Kids stories, or null when it isn't there for them. */
  kids: { hasCode: boolean } | null;
  /** The class going on right now, or null. `open` is false when their level can't join it. */
  live: LiveNow | null;
  /** Payments are open to them. */
  canBuy: boolean;
  /** The solat and fasting trackers are open to them. */
  trackers: boolean;
  /** The id of the font pairing they chose, or null for the app's own. Always null for someone who isn't paying. */
  font: string | null;
  /** How they arranged their home page. */
  home: HomeLayout;
  /** The walkthrough is waiting to be offered. */
  tour: boolean;
  /** How many new things they haven't seen in What's new. */
  updates: number;
  /** They have turned every notification off for now. */
  muted: boolean;
  /** Check-ins on the home page, keeping the words they search, and picking a good time from the hours they listen. */
  switches: { checkIns: boolean; searches: boolean; goodTime: boolean };
  /** What they are working towards, in their own words. Only they ever see these. */
  goals: Goal[];
  /** The owner has answered their question and they haven't opened it. */
  hasReply: boolean;
  /** For the owner only: how many new listeners and unanswered questions there are. Always 0 for anyone else. */
  waiting: number;
}

/** An invitation to keep a membership that still runs, or to join again once it has ended and endsAt is null. titles are members' episodes that came out since. */
export interface ComeBack { endsAt: number | null; titles: string[] }

/** What people said as they cancelled, or thought about it. A reason is an id from brand/leaving.ts, or empty when they didn't say. */
export interface Leaving {
  reasons: { reason: string; cancelled: number; stayed: number }[];
  answers: { id: number; reason: string; note: string; cancelled: boolean; at: number; userId: string | null; who: string | null }[];
  /** How many people cancelled and now have a membership again. */
  cameBack: number;
}

/** A membership someone pays for. Times are when things happen next, in milliseconds. */
export interface MyMembership {
  tier: string; amount: number; currency: string; period: "month" | "year";
  isTrial: boolean;
  /** The last payment failed, and Stripe is still trying. */
  isLate: boolean;
  /** The next payment. */
  nextAt: number | null;
  /** Set once they cancel: when it stops. */
  endsAt: number | null;
}

/**
 * Something that can be bought now. title is the episode, the show or the level, and tier is the level's id.
 * isMove: it changes the membership they already pay for, so it is paid with the same card and only the difference is charged.
 */
export interface Offer { tier?: string; isMove?: boolean; priceId: string; kind: "episode" | "show" | "tier"; period: "once" | "month" | "year"; title: string; amount: number; currency: string; trialDays: number }
/** open: there is nothing to buy, because it is already theirs. */
export interface Offers { open: boolean; offers: Offer[] }
/** What moving up a level costs today, for the rest of the time already paid for. at fixes the moment it is worked out for. */
export interface MovePrice { amount: number; currency: string; at: number }

/** A price the owner set. An amount of null means it isn't sold that way. */
export interface AdminPrice { period: Offer["period"]; amount: number | null; trialDays: number }
export interface Sale { id: string; title: string; period: Offer["period"]; amount: number; refunded: number; currency: string; status: "paid" | "refunded" | "disputed"; paidAt: number; userId: string | null; who: string | null }
export interface PaymentsPage {
  /** Which Stripe key is saved. */
  key: "none" | "test" | "live";
  /** That key has been connected, so payments work. */
  connected: boolean;
  testers: string[];
  currency: string;
  /** How many people have a membership running now, and how many of those are trying it free. */
  subscribers: number; trials: number;
  /** Money in, less refunds and disputes, before Stripe's fees. */
  thisMonth: number; inAll: number;
  sales: Sale[];
  leaving: Leaving;
}

/** Access the owner gave someone without payment. */
export interface MyAccess {
  /** The id of a tier in brand.ts. */
  tier: string;
  /** null means until it is removed. */
  expiresAt: number | null;
}

export interface Named { id: string; name: string }
/** The paid episodes a tag or a grant opens, besides any whole level. */
export interface Opens { groups: Named[]; episodes: Named[] }

/** Access given to one or more people at once. */
export interface Given extends Opens {
  id: string;
  tier: string | null;
  expiresAt: number | null;
  createdAt: number;
  /** `joined` is false until someone has signed up with that email. */
  people: { email: string; name: string | null; joined: boolean }[];
}

export interface EpisodeChoice extends Named { showTitle: string; isFree: boolean }
export interface EpisodeGroup extends Named { episodeIds: string[] }
export interface Tag extends Named, Opens { people: number; expiresAt: number | null }

/** An empty value means any. */
export interface PeopleFilter {
  find: string;
  /** "members" is anyone with a level, and the id of a tier is that level and up. */
  level: "" | "members" | "free" | (string & {});
  /** Active means they listened in the last 30 days. */
  activity: "" | "active" | "quiet" | "never";
  /** How they pay, if they do. A free trial isn't paying yet, and access the owner gave never counts. */
  paying: "" | Paying;
  tagId: string;
  topicId: string;
  segmentId: string;
}
/** any is a subscription, a one-time purchase, or both. past means they paid before and nothing is paid for now. */
export type Paying = "any" | "subscription" | "once" | "trial" | "past" | "never";
export interface Segment extends Named { filter: PeopleFilter; people: number }
export interface Person { id: string; email: string; name: string | null }

export interface Show {
  id: string;
  title: string;
  description: string;
  coverUrl: string | null;
  isAudiobook: boolean;
}

/** Something the owner shared that isn't an episode. */
export interface Post {
  id: string;
  /** "news" only shows in What's new. The others also stay in the Library. */
  kind: "news" | "note" | "answer" | "pdf";
  title: string;
  isFree: boolean;
  coverUrl: string | null;
  /** Null while it is a draft, which only the owner sees. */
  publishedAt: number | null;
}
/** body is null when it is locked. */
export interface PostPage extends Post { body: string | null; locked: "signIn" | "members" | null; /** The page "Take me there" goes to, or empty. */ opens: string; /** What people chose, when it follows a question. */ results: PollChoice[] | null }
export interface AdminPost extends Post { body: string; bytes: number | null; opens: string; fromPoll: boolean }
export interface Shelves { shows: Show[]; posts: Post[] }

/** A line in What's new. detail is the show's name, for an episode. */
export interface Update { kind: Post["kind"] | "episode"; id: string; title: string; detail: string; isFree: boolean; at: number; unread: boolean }

/** What a listener has done so far, for their own eyes. */
export interface Achievements { seconds: number; finished: number; goals: number }

export interface Goal { id: string; message: string }
export interface OwnComment { id: string; message: string; createdAt: number }
export interface OwnNote extends OwnComment { comments: OwnComment[] }

/** One a listener switched on. minute is counted from midnight where they are. */
export interface DailyReminder { kind: string; minute: number }

/** Something a listener wants to ask for in their du'a. */
export interface PrayerPoint { id: string; message: string; createdAt: number }
/** Set on one of a listener's own adhkar or prayer points. Days count from Sunday, which is 0. name is empty for a prayer point. */
export interface OwnReminder { kind: "dhikr" | "point"; itemId: string; name: string; minute: number; days: number[] }
/** open is false for anyone below the level each one needs. */
export interface OwnReminders { open: Record<OwnReminder["kind"], boolean>; reminders: OwnReminder[] }
/** A good deed someone planned. minute is when to remind them, counted from midnight, or null. done lists the days they did it, oldest first. */
export interface Deed { id: string; message: string; note: string; schedule: Schedule; minute: number | null; done: string[] }
/** open is false for anyone below the level it needs. */
export interface MyDeeds { open: boolean; deeds: Deed[] }

export interface Episode {
  id: string;
  showId: string;
  showTitle: string;
  /** The episode's own picture, or its show's cover. */
  coverUrl: string | null;
  hasPicture: boolean;
  title: string;
  number: number | null;
  /** One or two sentences, shown when it is shared. Can be empty. */
  summary: string;
  description: string;
  publishAt: number;
  isFree: boolean;
  /** When a free episode becomes one for members, or null if it stays as it is. */
  paidFrom: number | null;
  durationMs: number;
  /** Changes when the recording is replaced. */
  audioVersion: string;
  /** From a show of invocations, which people repeat rather than follow from where they stopped. */
  isInvocation: boolean;
  /** How many times it is usually repeated, or null. */
  usualTimes: number | null;
  /** The owner has approved its transcript, so it has captions. */
  hasWords: boolean;
  /** The owner has approved its chapters. */
  hasChapters: boolean;
}

/** A child's story. ages is the id of a group in brand.ts. */
export interface Story extends Pick<Episode, "id" | "title" | "coverUrl" | "durationMs" | "audioVersion" | "hasWords"> { ages: string; questions: string[] }
/** locked is how many more there are for members. Children are never told. */
export interface KidsStories { stories: Story[]; locked: number }
export interface StoryPlays { days: number; plays: number }

/** Where a named part of a recording begins, in thousandths of a second. */
export interface Chapter { start: number; title: string }

/** How an episode's chapters are coming along, for the owner. */
export interface ChaptersState {
  /** There is a transcript to find them in. */
  hasWords: boolean;
  durationMs: number;
  status: "none" | "working" | "done" | "failed";
  problem: string | null;
  /** The owner's copy. Null until there is one. */
  chapters: Chapter[] | null;
  /** Changes with every save, so two open pages can't overwrite each other. */
  version: number;
  isLive: boolean;
  /** The owner's copy is different from what listeners see. */
  hasChanges: boolean;
}

/** How an episode's words are coming along, for the owner. */
export interface TranscriptState {
  /** False until the copy of the app has a Soniox key. */
  canStart: boolean;
  status: "none" | "working" | "done" | "failed";
  problem: string | null;
  /** Changes with every save, so two open pages can't overwrite each other. Null until there are words. */
  version: string | null;
  isLive: boolean;
  /** The owner's copy is different from what listeners see. */
  hasChanges: boolean;
}

/** `views` is how often YouTube's most-watched recent video with this hashtag was seen, or null when nobody checked. */
export interface DraftHashtag { tag: string; views: number | null; chosen: boolean }

/** The title, summary and post drafted for an episode, for the owner. */
export interface DraftState {
  /** There is a transcript to write from. */
  hasWords: boolean;
  isFree: boolean;
  /** The title listeners see today. */
  titleNow: string;
  /** The episode already says what the draft says. */
  used: boolean;
  status: "none" | "working" | "done" | "failed";
  problem: string | null;
  draft: { title: string; summary: string; description: string; hashtags: DraftHashtag[] } | null;
}

export interface Progress {
  positionMs: number;
  finished: boolean;
}

export interface LibraryItem extends Episode {
  progress: Progress | null;
}

/** When someone wants to listen to an episode. */
export interface Reminder extends Episode {
  /** The next time. One that comes once keeps its time after it has passed. */
  remindAt: number;
  /** The weekdays it comes on, from Sunday as 0. Null when it comes once. */
  days: number[] | null;
  /** The part of the day they picked, from brand/listenTimes.ts, or null for their own time. */
  moment: string | null;
  /** Its time has come and they haven't pressed play yet. */
  isDue: boolean;
}

export interface Library {
  history: LibraryItem[];
  favourites: LibraryItem[];
  saved: LibraryItem[];
  reminders: Reminder[];
  recommended: Episode[];
  /** Paid episodes the owner opened for this listener. */
  opened: Episode[];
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

/** A listener's private label on one episode or one reflection. */
export interface OwnTag { name: string; episodeId: string | null; reflectionId: string | null }

export interface Reflections {
  /** The most this listener can ever write, or null for no limit. */
  limit: number | null;
  written: number;
  items: Reflection[];
}

export type Invite = { id: number } & InviteFacts;

/** What suits one mood, from brand/moods.ts. */
export interface MoodEpisodes { id: string; episodes: Episode[] }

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
  /** Its own picture only. */
  pictureUrl: string | null;
  title: string;
  number: number | null;
  description: string; summary: string;
  status: "draft" | "published";
  publishAt: number | null;
  topicIds: string[];
  /** False means only members, and people it was opened for, can play it. */
  isFree: boolean;
  /** When a free episode becomes one for members. Stays set after that day. */
  paidFrom: number | null;
  /** The moods it suits, from brand/moods.ts. */
  moods: string[];
  usualTimes: number | null;
  /** The id of an age group in brand.ts. A child's story shows in Kids stories and nowhere else. */
  childAges: string | null;
  /** Up to two, to talk about afterwards. */
  childQuestions: string[];
  audio: { bytes: number; durationMs: number; contentType: string; version: string } | null;
  /** Its transcript has come back and hasn't been approved yet. */
  wordsReady: boolean;
  /** Its drafted title, summary and post: could be written, being written, waiting to be read, or used. Null before its words are ready. */
  post: "possible" | "writing" | "ready" | "used" | null;
  /** Its chapters are written and listeners don't see them yet. */
  chaptersReady: boolean;
}

export interface AdminShowWithEpisodes extends AdminShow { episodes: AdminEpisode[] }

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
  audience: "everyone" | "free" | "members" | "topic" | "tag" | "segment";
  /** Which topic, tag or segment. */
  targetId: string | null;
  /** What a tap opens. null is the home page. */
  episodeId: string | null;
  title: string;
  message: string;
}

export interface Reach { people: number }

export interface Announcement extends AnnouncementDraft, Reach {
  id: string;
  /** The name of the topic, tag or segment, if it still exists. */
  target: string | null;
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
export interface Member extends Person {
  tags: Named[];
  joinedAt: number;
  access: MyAccess | null;
  paid: { tier: string; isTrial: boolean; period: "month" | "year" } | null;
  /** What they bought once and still have. */
  bought: string[];
  /** The rest is added up overnight. */
  lastActiveAt: number | null;
  minutes: number;
  finished: number;
  emailConsent: boolean;
  notifications: boolean;
}

/** One person, opened from the list. */
export interface MemberDetail extends Member { topics: string[]; given: Given[] }

/** paying counts everyone, whatever the filters. */
export interface MemberPage { total: number; members: Member[]; paying: Record<Paying | "all", number> }

export interface Dashboard { accounts: number; newThisWeek: number; withAccess: number; reachable: number; feedbackThisWeek: number   /** Episodes whose drafted title, summary and post are waiting to be read. */
  drafts: { id: string; title: string }[];
  /** Episodes whose chapters are waiting to be read. */
  chapters: { id: string; title: string }[];
}

/** A recording from the owner. */
export interface Voice { id: string; durationMs: number }
/** mayShare: whoever asked agreed to an answer for everyone, without their name. */
export interface Message { id: number; fromOwner: boolean; mayShare: boolean; message: string; voice: Voice | null; createdAt: number }
export interface MyMessages {
  messages: Message[];
  blocked: boolean;
  /** Sent to several people at once, or as a welcome. Newest first. */
  voices: (Voice & { sentAt: number })[];
}
export interface VoicePage {
  welcome: { voice: Voice; on: boolean } | null;
  sent: (Voice & { sentAt: number; people: number; heard: number })[];
}

interface ConversationPerson { userId: string; email: string; name: string | null; waiting: boolean; blocked: boolean; updatedAt: number }
export interface ConversationSummary extends ConversationPerson { latest: string }
export interface Conversation extends ConversationPerson { messages: Message[] }

/** What the owner hasn't dealt with yet, and which of it they want on their phone. */
export interface OwnerNews {
  joinedCount: number;
  /** The newest few. */
  joined: { email: string; name: string | null; joinedAt: number }[];
  questions: number;
  alerts: { signups: boolean; questions: boolean; sales: boolean };
}

export type CalendarProvider = "google" | "microsoft";
/** Prayer in a listener's work calendar. open is false for anyone below the level it needs. */
export interface PrayerCalendar {
  open: boolean;
  /** The calendars that can be connected. The file works without any. */
  providers: CalendarProvider[];
  plan: Plan | null;
  /** The coming days, the first today. */
  blocks: Block[];
  /** isWaiting: a change hasn't reached the calendar yet. problem: 'reconnect' needs them to sign in to it again. */
  link: { provider: CalendarProvider; account: string; syncedAt: number | null; isWaiting: boolean; problem: "reconnect" | "later" | null } | null;
}

/** A question in one language. In a saved question the right answer is the first; in a game they are mixed. */
export interface TriviaWords { question: string; answers: string[]; explanation: string; source: string }
export type TriviaKind = "solo" | "friends" | "families";
export type TriviaSide = "a" | "b";
export interface AdminTriviaQuestion { id: string; topic: string; level: string; english: TriviaWords; arabic: TriviaWords | null; approved: boolean }
export interface AdminTrivia {
  questions: AdminTriviaQuestion[];
  /** How many starter questions haven't been added yet. */
  startersLeft: number;
  board: { userId: string; name: string; hidden: boolean }[];
}
export interface TriviaChallenge { id: string; kind: TriviaKind; families: [string, string] | null; endsAt: number; isDone: boolean; players: number }
export interface TriviaPage {
  /** Whether they can start rounds and challenges. */
  open: boolean;
  /** How many more challenges they can play free with a code. null when they don't need to count. */
  freeLeft: number | null;
  /** What has enough questions for a round. null is a mix. Empty when there aren't enough in all. */
  ready: { topic: string | null; level: string | null }[];
  challenges: TriviaChallenge[];
  board: { rank: number; name: string; correct: number; isMe: boolean }[];
  /** How many different questions they got right this week, and the name they show on the board. */
  mine: { correct: number; name: string | null; hidden: boolean };
}
/** What someone sees before they join with a code. */
export interface TriviaInvite { id: string; kind: TriviaKind; host: string | null; families: [string, string] | null; endsAt: number; total: number; seconds: number; joined: boolean }
export interface TriviaPlayer { id: string; name: string; side: TriviaSide | null; isMe: boolean; isDone: boolean; answered: number; correct: number | null }
export interface TriviaGame {
  id: string; kind: TriviaKind; topic: string | null; level: string | null; code: string | null; seconds: number; total: number;
  families: [string, string] | null;
  endsAt: number | null; ended: boolean; isHost: boolean;
  mine: { answered: number; correct: number };
  /** The same as in TriviaPage. */
  freeLeft: number | null;
  /** They need to join before they can play this one. */
  locked: boolean;
  players: TriviaPlayer[];
  /** Each family's average number right, from everyone whose round counts. */
  averages: Record<TriviaSide, number | null> | null;
}
export interface TriviaAsked { number: number; english: Pick<TriviaWords, "question" | "answers">; arabic: Pick<TriviaWords, "question" | "answers"> | null; msLeft: number | null }
type TriviaWhy = Pick<TriviaWords, "explanation" | "source">;
export interface TriviaResult { isRight: boolean; right: number; picked: number | null; english: TriviaWhy; arabic: TriviaWhy | null; isLast: boolean }

/** Alerts at prayer times. open is false for anyone below the level it needs. */
export interface PrayerAlerts { open: boolean; alerts: Alerts | null }

/** What people search for, in words and counts, and never who. from is the first month counted, such as "2026-11". */
export interface SearchReport {
  from: string; times: number; opened: number; missed: number;
  /** Things that aren't here. Without a name in brand/finding.ts, a search is called by its own words. */
  missing: { name: string; phrases: string[]; times: number }[];
  /** Searches for things that aren't here, in words too few people used to show. */
  others: number;
  /** Tools people find but mostly don't open. */
  hard: { tool: ToolId; phrases: string[]; times: number; opened: number }[];
  requests: { id: string; month: string; words: string }[];
}
export type ToolNames = Partial<Record<string, { english: string; arabic: string }>>;

export interface PollChoice { name: string; votes: number }
/** results is null until enough people have answered that nobody's choice could be guessed. */
export interface AdminPoll { id: string; question: string; audience: "everyone" | "members" | "tag" | "segment"; target: string | null; endsAt: number; answers: number; results: PollChoice[] | null; postId: string | null }

/** The weekly message on the home page. Empty words mean the ones in brand/weekly.ts. */
export type WeeklyCard = { id: number } & (
  | { kind: "rating"; question: string }
  | { kind: "question"; question: string; choices: string[] }
  | { kind: "thanks"; title: string; body: string; voice: Voice | null }
  | { kind: "news"; postId: string; title: string; body: string });
export interface WeeklySettings { on: boolean; turn: WeeklyKind[]; rating: string; thanksTitle: string; thanksBody: string; voice: Voice | null }
/** ratings holds how many gave each number of stars, and hours holds how many people have each hour of the day as their good time, or null while there are too few to show. */
export interface Touch { settings: WeeklySettings; question: string | null; news: string | null; ratings: number[] | null; hours: number[] | null }

/** A live class that is on now. */
export interface LiveNow { id: string; title: string; startedAt: number; open: boolean }
/** What a listener typed in this class. */
export interface MyLiveMessage { id: number; message: string; answered: boolean }
export interface LivePageData { live: LiveNow | null; mine: MyLiveMessage[] }

/** Sent down the open line to a listener's page. */
export type ToListener =
  | { type: "state"; muted: boolean; here: boolean; listening: number }
  | { type: "answered"; ids: number[]; answered: boolean }
  | { type: "ended" };
/** Sent down the open line to the owner's page. */
export type ToHost = { type: "listening"; listening: number } | { type: "changed" } | { type: "ended" };

export interface LiveMessage { id: number; name: string | null; message: string; createdAt: number; answered: boolean }
export type LiveKind = "question" | "comment" | "greeting";
/** Messages about the same thing. The heading is the AI's, and null when there is only one message. */
export interface LiveGroup { id: string; kind: LiveKind; heading: string | null; messages: LiveMessage[] }
export interface LiveClassSummary { id: string; title: string; startedAt: number; endedAt: number | null; messages: number; mostListening: number }
export interface LiveClass extends LiveClassSummary {
  sorting: "working" | "done" | "failed" | null;
  problem: string | null;
  groups: LiveGroup[];
  /** Arrived since the last sorting, or never sorted. Oldest first. */
  unsorted: LiveMessage[];
  hidden: LiveMessage[];
}
export interface LiveHome { classes: LiveClassSummary[]; /** How many people would be told that a class has started. */ reachable: number; canNotify: boolean }
