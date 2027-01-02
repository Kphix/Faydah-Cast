# Faydah Cast

A listening app for one publisher's own audio. It runs on Cloudflare: Workers for the app, D1 for the data and R2 for the audio.

Phase 1 is built: email sign-in, free episodes, a player that remembers your place, uploads, and listening stats. So are the personal features: greetings, favourites, saved for later, reminders, topics, suggestions, private reflections, feedback, and repeating any track by count or time.

## Run it on your computer

You need Node 22.18 or newer.

```
npm install
cp .dev.vars.example .dev.vars     # then put your own email in ADMIN_EMAILS
npm run dev
```

Open http://localhost:8787. Sign-in codes are printed in the terminal, not emailed.

## Where to change things

| To change | Edit |
|---|---|
| Name, business name, contact address, welcome line, optional features | `brand/brand.ts` |
| The walkthrough for new listeners | `brand/tour.ts` |
| Greetings and compliments | `brand/greetings.ts` |
| The Tools tab: its sections, the order of the tools, the lines under them, and the previews free listeners see | `brand/tools.ts` |
| The words that find each tool, the examples under the search box, and what people ask for that isn't here yet | `brand/finding.ts` |
| The weekly message: how often, the hour, and the words it starts with. Its order and your own words are in Manage, under Staying in touch | `brand/weekly.ts` |
| The tools themselves: tasbih phrases and targets, prayer time methods, daily reminders and their changing words | `brand/daily.ts` |
| The days marked in the Islamic calendar, and the calculation it starts with | `hijri` in `brand/daily.ts` |
| Kids stories: the age groups, and the hours it opens at bedtime | `kids` in `brand/brand.ts` |
| Whether listeners can see Kids stories, or only the owner | `kidsStories` in `brand/brand.ts` |
| Which episodes are for children, their age group and questions | The episode's page in Manage |
| Prayer in a listener's work calendar: its name, and how long before sunset Asr stops | `calendar` in `brand/daily.ts` |
| Solat and fasting trackers: names, and the streaks worth reaching | `solat` and `fasting` in `brand/daily.ts` |
| Which level can mark in the trackers | `trackers` in `brand/brand.ts` |
| Which level can use it | `calendar` in `brand/brand.ts` |
| Set a time to listen: the parts of the day offered, what its notification says, and who can use it | `brand/listenTimes.ts` |
| Which level can keep their own adhkar, and write prayer points | `adhkar` and `prayerPoints` in `brand/brand.ts` |
| Trivia topics and wording | `brand/trivia.ts` |
| Who can play trivia, free games for invited people, questions in a round | `trivia` in `brand/brand.ts` |
| Trivia questions | The Trivia page in Manage. The ones to begin with are in `brand/triviaQuestions.ts` and `brand/trivia/` |
| Adhan alerts: the wording, and which level can use them | `alerts` in `brand/daily.ts`, and `prayerAlerts` in `brand/brand.ts` |
| The adhan recordings members can choose | `brand/adhans.ts` |
| Live classes: who can join, how long a message can be, and when one left alone ends | `live` in `brand/brand.ts` |
| Whether listeners can see live classes, or only the owner | `liveClasses` in `brand/brand.ts` |
| The ideas offered for good deeds | `deeds` in `brand/daily.ts` |
| Which level can plan good deeds | `deeds` in `brand/brand.ts` |
| The reminder for someone who has been away | `away` in `brand/brand.ts` |
| Encouraging words after a count, a dhikr session, an episode or a goal | `brand/encouragement.ts` |
| Words in the upgrade invitation | `brand/upgrade.ts` |
| Font pairings members can choose | `brand/fonts.ts` |
| What the app says when it offers day, night or reading mode | `brand/looks.ts` |
| The Dhikr tab's name, and the repeat choices | `brand/brand.ts` |
| Which shows are in that tab, and each track's usual count | The Manage page in the app |
| Colours and fonts | `brand/theme.css` |
| The moving background, and pictures for shows without a cover | `brand/scene.ts` |
| The drawings in the bottom bar | `brand/tabIcons.ts` |
| Whether people start in day, night or reading mode | `startingMode` in `brand/brand.ts` |
| Logo | `brand/logo.svg`, with its colours in `brand/brand.ts` |
| App icon | `brand/icon.svg`, then `npm run icons` |
| The words listeners agree to | `brand/wording.ts` |
| Web address, email sender, daily code limit | `vars` in `wrangler.jsonc` |
| Owner's email, sign-in secret, email key, notification key | Secrets, listed in `.dev.vars.example` |
| Levels of paid access | `tiers` in `brand/brand.ts`. What each one opens, as listed on the Membership page, is in `web/src/levels.ts`. A level is on sale once it has a price in Manage |
| Who has access without paying | Private access, on the Manage page |
| Shows, episodes and publish dates | The Manage page in the app |

Two switches in `brand/brand.ts` stay off until payments exist: `freeReflections`, which lets free listeners write up to 10 reflections, and `upgradeInvite`, the invitation to become a member. `invites` in the same file sets how often it can show. The owner can already write reflections and preview the invitation from Manage.

The privacy notice is in `web/src/pages/privacy.tsx`. Update it whenever the app starts storing something new.

## Put it online

1. Create the storage, using the names in `wrangler.jsonc`:
   ```
   npx wrangler d1 create faydah-cast-main
   npx wrangler d1 create faydah-cast-listening
   npx wrangler r2 bucket create faydah-cast-media
   ```
2. Copy the two database ids into `wrangler.jsonc`. Set `BASE_URL` to the app's address and `EMAIL_FROM` to a sender on a domain verified in Resend.
3. Fill in `businessName` and `contactEmail` in `brand/brand.ts`.
4. Run `npx wrangler secret put` for `BETTER_AUTH_SECRET` (a long random string), `ADMIN_EMAILS` and `RESEND_API_KEY`. For phone notifications, run `npm run push-key` and save what it prints as `PUSH_KEY`. Without it, reminders go by email and the Notifications page in Manage can't send. Keep the same key afterwards: a new one disconnects every phone. For captions, save a key from soniox.com as `SONIOX_API_KEY`. The languages, subject and spellings it is told about are in `brand/captions.ts`. To have titles, summaries and descriptions drafted from the words, the app uses Cloudflare's own AI, which needs no key and has a free daily amount. It drafts chapters the same way. The wording rules are in `brand/drafts.ts`, and the model is named in `src/ai.ts`. To take payments, save a Stripe secret key as `STRIPE_SECRET_KEY`, then tap Connect Stripe in Manage, Payments. A key that starts with `sk_test_` moves no real money, and only the testers named there can buy. For real payments, set `payments.live` to true in `brand/brand.ts`, save the live key and connect again, which clears the test purchases. The currency and refund time are there too. What members read when they cancel, and the invitation to come back, are in `brand/leaving.ts`. To check the hashtags against YouTube, save a YouTube Data API key as `YOUTUBE_API_KEY`.
5. Run `npm run db:remote`, then `npm run deploy`.

`DAILY_CODE_LIMIT` keeps sign-in emails under Resend's free allowance. Raise it when you move to a paid email plan.

### Connecting work calendars

Members can put prayer in their own calendar. Without any keys they get a calendar file to add by hand. To let them connect Google Calendar or Outlook, which then stays up to date by itself:

- **Google:** at console.cloud.google.com, make a project, turn on the Google Calendar API, and set up the consent screen with the scope `calendar.events.owned`. Make an OAuth client of the type "Web application" with the redirect address `https://YOUR-ADDRESS/api/calendar/back`. Save its two values as `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`. In Testing, only the people you list can connect, and each has to do it again every 7 days. Google must verify the app before more than 100 people can connect.
- **Outlook:** at entra.microsoft.com, register an app for work, school and personal accounts, with the same redirect address as a "Web" platform. Add the delegated Microsoft Graph permission `Calendars.ReadWrite`, and make a client secret. Save them as `MICROSOFT_CLIENT_ID` and `MICROSOFT_CLIENT_SECRET`. The secret expires, so note the date. Many workplaces let nobody connect an app until their IT team approves it.

Changing `BETTER_AUTH_SECRET` disconnects every calendar. On the paid Cloudflare plan, raise `CALENDARS_PER_RUN` to 20, or calendars will be slow to update once more than about 60 are connected.

On the paid Cloudflare plan, raise `NOTIFICATIONS_PER_RUN` in `wrangler.jsonc` to 500 so notifications to many people go out faster.

Adhan alerts go out the minute a prayer begins, and everyone in one city shares that minute. With `NOTIFICATIONS_PER_RUN` at 12, 6 to 12 people get theirs on time and the next few a minute later, so move to the paid plan before more members than that turn them on.

Two scheduled jobs are set in `wrangler.jsonc`: one sends reminders and notifications every minute, and one prepares the stats each night.

### Live classes

The owner goes live from Manage. Their browser turns the microphone into MP3 and sends it to a room made for that class (`src/liveRoom.ts`, a Cloudflare Durable Object), which passes it to everyone as one long MP3. Nobody else can send sound, and nothing is recorded. Listeners are about two to five seconds behind. What they type is private to them and the owner. When the owner asks, or when the class ends, Cloudflare's AI groups it, without names (`src/live.ts`). Publishing a new version during a class cuts the sound for a few seconds, so wait until it is over.

### The solat and fasting trackers

Members mark their solat and fasts, and sisters can turn on menstruation mode. All of it stays on the member's own device and must never be sent to the server, because it includes health information and the privacy notice promises it. The app only pauses for the times a member records. It doesn't rule on which solat or fasts to make up. The logic is in `shared/tracker.ts`.

### The test copy

`wrangler.test.jsonc` holds the settings for a separate test copy, with its own storage, that search engines are asked to skip. Use `npm run db:test`, then `npm run deploy:test`. Set its secrets with `npx wrangler secret put NAME -c wrangler.test.jsonc`, and set `BASE_URL` in that file to its address.

## Make a copy for another business

Each copy is its own app, with its own listeners and data. Nothing is shared between copies.

1. Copy this repository into a new one.
2. Change the files in `brand/`, then run `npm run icons`.
3. In `wrangler.jsonc`, change `name`, both `database_name` values and `bucket_name` so they don't clash with this app.
4. Follow "Put it online" with the new names, a new `BETTER_AUTH_SECRET` and `PUSH_KEY`, and that business's own email sender.
5. Read the privacy notice as that business. If it uses the data differently, change the notice to match.

## Checks

| Command | What it does |
|---|---|
| `npm run typecheck` | Finds mismatched code |
| `npm test` | Sign-in, access, privacy, uploads, stats, reminders and reflections rules |
| `npm run build && npm run test:e2e` | The whole owner and listener journey in Chrome |
| `npm run build && npm run test:payments` | Buying, membership and refunds in Chrome, with a stand-in for Stripe |
| `npm run build && npm run test:hijri` | The Islamic calendar and the date converter in Chrome |
| `npm run build && npm run test:calendar` | Prayer in a work calendar in Chrome, with a stand-in for Google and Outlook |
| `npm run build && npm run test:adhkar` | A member's own adhkar, prayer points and their reminders in Chrome |
| `npm run build && npm run test:trivia` | A round, and one family against another, in Chrome |
| `npm run build && npm run test:alerts` | Adhan alerts in Chrome, with the clock moved to a prayer |
| `npm run build && npm run test:tracker` | The solat and fasting trackers in Chrome, and that nothing marked leaves the device |
| `npm run build && npm run test:finding` | Finding tools, questions, the weekly message and its switches, in Chrome |
| `npm run build && npm run test:live` | A live class between two devices in Chrome, with a made-up microphone |
| `npm run build && node e2e/live-stress.mjs` | Hundreds of people in one live class, on this computer only |
| `npm run build && npm run test:stress` | Many listeners at once, on this computer only |

## Licences

Voice messages are turned into MP3 by `@breezystack/lamejs`, under the LGPL-3.0 licence. The fonts are under the SIL Open Font Licence. The city list for prayer times comes from GeoNames, under CC BY 4.0. The adhan is recited by Aaqib Azeez, from Wikimedia Commons (uploaded by Atcovi), under CC0. PDFs are shown with Mozilla's `pdfjs-dist`, under the Apache 2.0 licence.
