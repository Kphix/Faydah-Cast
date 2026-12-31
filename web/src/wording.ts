import { brand as settings } from "../../brand/brand";
import { daily as dailyWords } from "../../brand/daily";
import { encouragement as cheers } from "../../brand/encouragement";
import * as greetingWords from "../../brand/greetings";
import { leaving as leavingWords } from "../../brand/leaving";
import { listenTimes as listenWords } from "../../brand/listenTimes";
import { suggestions as offers } from "../../brand/looks";
import { moods as moodWords } from "../../brand/moods";
import { share as shareWords } from "../../brand/share";
import { tour as tourWords } from "../../brand/tour";
import { trivia as triviaWords } from "../../brand/trivia";
import { tools as toolWords } from "../../brand/tools";
import { upgrade as upgradeWords } from "../../brand/upgrade";
import * as agreed from "../../brand/wording";
import { weekly as weeklyWords } from "../../brand/weekly";
import { finding as findingWords } from "../../brand/finding";
import { inArabic, localize } from "./say";
import { rename } from "./toolNames";

// The brand's own wording, in the listener's language. Pages listeners see read it from here, not from brand/.
export const daily = rename(localize(dailyWords));
export const encouragement = localize(cheers);
export const { hello, greetings, specialDay } = localize({ ...greetingWords });
// The notification is sent by the server, in English for now.
export const leaving = localize({ reasons: leavingWords.reasons });
// What its notifications say is sent by the server, in English for now.
export const moments = localize(listenWords.moments.map(({ id, name, usually }) => ({ id, name, usually })));
export const moods = localize(moodWords);
export const suggestions = localize(offers);
export const share = { ...localize(shareWords), ...inArabic?.share };
export const tour = localize(tourWords);
export const trivia = rename({ trivia: localize(triviaWords) }).trivia;
export const tools = localize(toolWords);
export const examples = localize(findingWords.examples);
// What its notifications say is sent by the server, in English for now.
export const weekly = localize({ rating: weeklyWords.rating, thanks: weeklyWords.thanks });
export const upgrade = { ...localize(upgradeWords), ...inArabic?.upgrade };
export const { invocations: invocationWords, tiers, welcome } = localize({ invocations: settings.invocations, tiers: settings.tiers, welcome: settings.welcome });
export const { EMAIL_CONSENT, EPISODES_CONSENT, LISTENING_NOTICE, NEWS_CONSENT, NOTIFICATIONS_ASK, OFFERS_CONSENT, TARGETING_CONSENT } = localize({ ...agreed });
