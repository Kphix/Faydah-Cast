import { brand } from "../../../brand/brand";
import { NOTICE_VERSION } from "../../../brand/wording";
import { language, say } from "../say";
import { useTitle } from "../ui";
import { PrivacyArabic } from "./privacyArabic";

/** Keep this in step with what the app really stores, and with privacyArabic.tsx. Have it reviewed before launch. */
export function Privacy() {
  useTitle(say`Privacy notice`);
  const { name, businessName, contactEmail, features } = brand;
  if (language === "ar") return <PrivacyArabic />;
  const owner = businessName || name;
  return (
    <article class="prose narrow">
      <h1>Privacy notice</h1>
      <p>{owner} runs {name}. This notice says what we collect, why, and what you can do about it. Last changed {NOTICE_VERSION}.</p>
      <h2>What we collect</h2>
      <ul>
        <li><strong>Your email address,</strong> to sign you in.</li>
        <li><strong>What you play,</strong> how long you listen and where you stop, to save your place, suggest episodes and learn what people enjoy.</li>
        <li><strong>The name you give us,</strong> if you choose to, so the app can greet you.</li>
        <li><strong>Topics you choose,</strong> to suggest episodes.</li>
        <li><strong>Reflections you write,</strong> to keep them for you. The publisher's pages never show them. They only count how many people bookmark the same minute, once at least three do.</li>
        {features.ownNotes && <li><strong>Notes and comments you write to yourself,</strong> to keep them for you. The publisher's pages never show them.</li>}
        {features.goal && <li><strong>Goals you set yourself,</strong> and how many you've reached. The publisher's pages never show them.</li>}
        {features.deeds && <li><strong>Good deeds you plan,</strong> with your notes, their days and reminder times, your time zone, and the days you did them. The publisher's pages never show them.</li>}
        <li><strong>Tags you put on episodes and reflections,</strong> to help you find them. The publisher's pages never show them.</li>
        <li><strong>Your favourites, saved episodes and reminders,</strong> to show them in your library and remind you when you asked. If a reminder repeats, that includes the days, the time and your time zone.</li>
        <li><strong>Whether you've seen or closed an invitation to upgrade,</strong> so we don't show it too often.</li>
        {features.weekly && <li><strong>Which weekly messages we showed you,</strong> and whether you answered or closed each one, so we don't ask too often. When you rate the app or answer a question, we add it to a total and keep no record of which answer was yours. Anything you write with a rating reaches us with your email address, as feedback does, but not with the rating.</li>}
        {features.weekly && <li><strong>If you let us pick a good time for you,</strong> the hour of the day you listen most. Each night we work it out from the last four weeks of your listening, and we keep only that hour. Switching it off deletes the hour.</li>}
        {features.searchLog && <li><strong>What you search for,</strong> without your name, account or the day. While you're signed in we count the words together with everyone else's, after taking out emails, links and long numbers. The publisher sees words only once three searches have used them. Searches that match your own tags or reflections, and anything searched before you sign in, are not kept. You can switch this off on your You page, under Messages from us.</li>}
        {features.toolSearch && <li><strong>Something you ask us to build,</strong> in your own words and without your name. The publisher reads it as you wrote it, so leave out anything private.</li>}
        <li><strong>If you turn on notifications,</strong> the address and keys your browser gives us to reach your device, its time zone so we don't send at night, the language you use the app in there, which kinds you chose, and which ones we sent you and you opened.</li>
        <li><strong>When you last opened the app and What's new,</strong> to mark what you haven't seen and, if you agreed to news, to tell you once when you've been away.</li>
        {features.dailyReminders && <li><strong>Daily reminders you switch on,</strong> with the time you chose and your time zone.</li>}
        {features.prayerPoints && <li><strong>Prayer points you write,</strong> to keep them for you. The publisher's pages never show them, and a reminder never shows the words.</li>}
        {(features.adhkar || features.prayerPoints) && <li><strong>Reminders you set on your own adhkar and prayer points,</strong> with the time and days you chose, your time zone, and the name you gave the dhikr.</li>}
        {features.prayerCalendar && features.prayerTimes && <li><strong>If you put prayer in your calendar,</strong> your place to about 10 km, your time zone, the prayers, times and calculation you chose, and the blocks we added. If you connect Google Calendar or Outlook, also that account's email address and a key that lets us in, which we keep encrypted.</li>}
        {features.trivia && <li><strong>When you play trivia,</strong> your answers and scores, the names you play under, and how many free games you've used. Everyone in a challenge sees each other's names and scores there. Your name shows on the community board only if you put it there.</li>}
        {features.prayerAlerts && features.prayerTimes && <li><strong>If you turn on adhan alerts,</strong> your place to about 10 km, your time zone, how your times are worked out, and the sound you chose for each prayer.</li>}
        {features.kidsStories && <li><strong>If you use Kids stories,</strong> your parent code, scrambled so we can't read it. We never ask for a child's name or age. We count how often a story is played, not who played it, and where each one was left stays on your device.</li>}
        {features.liveClasses && <li><strong>What you type in a live class,</strong> with your name. Only you and the publisher can read it. Cloudflare's AI groups similar messages for the publisher, without your name. We count how many people are listening, and don't keep who. Messages from a class are deleted after 90 days.</li>}
        <li><strong>Questions you send us, and our replies.</strong> Only you and the publisher can read them.</li>
        <li><strong>Voice messages the publisher sends you.</strong> When one goes to several people, the publisher sees how many played it.</li>
        <li><strong>Feedback you send us,</strong> with your email address so we can reply.</li>
        <li><strong>Your choices about marketing,</strong> with the date and the words you agreed to.</li>
        <li><strong>Access given to you without payment,</strong> with your email address, the level and any end date. This can be saved before you join.</li>
        <li><strong>What you buy,</strong> with the amount, the date, and whether it renews, was cancelled or was refunded. Your card details go to Stripe and never to us.</li>
        <li><strong>Why you cancel a membership,</strong> if you choose to tell us, so we can reply and learn what to improve.</li>
        <li><strong>Where you came from,</strong> such as the site that linked here, when you sign up.</li>
        <li><strong>Your internet address and browser type</strong> while you're signed in, to protect accounts from misuse.</li>
      </ul>
      <h2>Marketing is your choice</h2>
      <p>We send marketing emails only if you ticked that box, and notifications only if you turned them on. Offers by notification have their own box.{features.targeting && " We use your listening to choose what we tell you about only if you ticked that one."} Every box starts empty, you can listen without ticking any, and you can change your mind on your You page. </p>
      <h2>What the publisher can see</h2>
      <p>The publisher can see, for each person, their email, name, when they joined, their access, what they bought, whether they agreed to marketing emails and turned on notifications, when they last listened, how long they have listened in all how many episodes they finished, and the topics they chose. The publisher's pages never show your calendar or your place. {features.trivia && "The publisher sees the names on the trivia community board, and can take one off. The publisher's pages don't show your trivia answers. "}The publisher can also put labels on people to group them and open episodes for them. They can't see what you write in reflections, your notes, your goals, your prayer points, your good deeds or your own tags. If you tick the box when you ask a question, they may answer it for everyone, without your name.</p>
      <h2>Who else handles it</h2>
      <p>Cloudflare stores the app and its data. Resend delivers our emails. If you buy something, Stripe takes the payment. We give it your email address, and it keeps its own records. If you allow notifications, the maker of your browser or phone (such as Google, Apple, Mozilla or Microsoft) delivers them. They are locked so only your device can read them. {features.prayerCalendar && features.prayerTimes && " If you connect Google Calendar or Outlook, we send it your prayer blocks."} They handle your information only to provide those services, and may do so outside your country. We do not sell your information.</p>
      <h2>Cookies</h2>
      <p>We use one cookie, to keep you signed in. Your browser also remembers your playback speed, your language, your choice of light or dark, how you first found us, where you left your goals on the screen, and which tools you pinned and sections you left open.</p>
      <h2>Greetings</h2>
      <p>The greeting on the home page uses the time and time zone your device already shows. It never asks for your location. Your time zone is sent to us only if you turn on notifications or a reminder{features.prayerCalendar && features.prayerTimes && ", or put prayer in your calendar"}{features.prayerAlerts && features.prayerTimes && ", or turn on adhan alerts"}.</p>
      {(features.prayerTimes || features.qibla) && (
        <>
          <h2>Prayer times and Qiblah</h2>
          <p>These need to know roughly where you are. You can allow your location or choose a city instead. Either way it stays on your device, where the times and direction are worked out. It is never sent to us{features.prayerCalendar && features.prayerTimes && ", unless you put prayer in your calendar"}{features.prayerAlerts && features.prayerTimes && ", unless you turn on adhan alerts. Then we save your place, rounded to about 10 km, to send each alert on time. Turning every alert off deletes it"}.{features.qibla && features.qiblaCamera && " If you look for the Qiblah through your camera, the picture is only shown on your screen. It is never recorded or sent to us."}</p>
        </>
      )}
      {features.prayerCalendar && features.prayerTimes && (
        <>
          <h2>Prayer in your calendar</h2>
          <p>We save your place, rounded to about 10 km, so your calendar stays right as the sun moves. If you connect Google Calendar or Outlook, the permission you give covers all your events, but we use it only to add, find, change and remove the prayer blocks we made. We never ask for your meetings, and never use anything from your calendar for marketing, sell it, or train AI on it. You choose whether the blocks name the prayer or say only that you're busy. Whoever can see your calendar can see them. Disconnecting removes the blocks to come and the key, and you can delete your place and times on the same page.</p>
        </>
      )}
      {features.tasbih && <><h2>Tasbih</h2><p>Your counts stay on your device. We never see them.</p></>}
      {features.adhkar && <><h2>Your own adhkar</h2><p>The words you type, your recordings, and the sounds and pictures you add stay on your device. They are never sent to us. If you clear your browser's data or lose the device, they are gone. Deleting your account also deletes them from the device you do it on. If you set a reminder, we keep the name you gave the dhikr, so the notification can say it.</p></>}
      {(features.solatTracker || features.fastingTracker) && (
        <>
          <h2>Solat and fasting trackers</h2>
          <p>What you mark, your notes{features.menstruationMode && " and anything in menstruation mode"} stay on your device, kept apart for each account that signs in there. They are never sent to us, so the publisher can't see them and we can't recover them. They stay on the device when you sign out. You can delete them in the tracker, and deleting your account removes them from the device you do it on. A copy you save is an ordinary file, and anyone who opens it can read it.</p>
        </>
      )}
      {features.hijri && <><h2>Islamic calendar</h2><p>The dates you convert, the way you choose to work out the calendar, and any change you make to match your local moon stay on your device. We never see them.</p></>}
      <h2>How long we keep it</h2>
      {(features.searchLog || features.toolSearch) && <p>Words people search are deleted within 90 days. Because searches{features.toolSearch && " and requests for something new"} are kept without a name, we can't tell which were yours, so we can't show you them or delete only yours. Requests stay until the publisher removes them.</p>}
      <p>We keep your information while you have an account. Deleting your account on the You page removes your email, name, any access you were given, favourites, saved episodes, reminders, reflections, notes, goals, prayer points, good deeds, tags, calendar settings, adhan alerts, messages, which weekly messages you saw, your good time, voice messages sent only to you, feedback, trivia, notification records and listening history straight away. Trivia rounds are deleted after 90 days in any case. Copies in our database's recovery history go within 30 days. Totals that don't identify you, such as how many times an episode was played, stay. If you paid for something, any membership ends, and we keep the amount, date and what it was for, without your name or email. If you told us why you cancelled, we keep only which reason you picked, without what you wrote or who you are. Stripe keeps its own record of payments for as long as the law asks it to.</p>
      <h2>Your rights</h2>
      <p>
        You can ask to see, correct or delete what we hold about you, or complain to us or to your privacy regulator.
        {contactEmail ? <> Write to <a href={`mailto:${contactEmail}`}>{contactEmail}</a>.</> : " Our contact address will appear here before launch."}
      </p>
    </article>
  );
}
