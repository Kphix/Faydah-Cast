// The walkthrough people are offered the first time they reach the home page. They can open it again from the You page.
// Each step points at the real button. A step whose button isn't there for someone is left out, so steps for features you
// switch off don't show. Keep the ids, which say what each step points at (web/src/Tour.tsx), and change the words freely.
export const tour = {
  offer: { title: "Welcome! Shall we show you around?", body: "It takes about a minute, and shows you what each button does." },
  steps: [
    { id: "home", title: "Home", body: "Start here. New episodes, and ones chosen for you, are on this page." },
    { id: "listen", title: "Listening", body: "Tap a picture to open an episode, then tap Play. You can also favourite it, save it for later or share it." },
    { id: "time", title: "Choose when to listen", body: "No time right now? Tap Set a time on any episode, and we'll remind you then, once or every day." },
    { id: "player", title: "The player", body: "While something plays, a bar stays at the bottom of the screen. Tap it to change the speed, repeat, write a reflection, or read the words and chapters when the episode has them." },
    { id: "top", title: "Quick buttons", body: "The bell shows what's new. Next to it you can search, and change the colours and how reading looks." },
    { id: "goals", title: "Your goals", body: "This little seed holds what you are working towards. Tap it to open or close it, and drag it wherever you like." },
    { id: "library", title: "Library", body: "What you played, liked and saved is kept here. You'll also find books, notes and answers to questions." },
    { id: "daily", title: "Tools", body: "Prayer times, the Qiblah, your tasbih and more. Tap a section to open it, and pin the tools you use most." },
    { id: "manage", title: "Manage", body: "Only you see this one. It's where you add episodes, answer questions and look after your members." },
    { id: "you", title: "You", body: "Your settings are here: language, notifications, your membership and the order of your home page. You can ask us a question here too." },
  ],
  /** Shown at the end, and to anyone who hides the walkthrough, so they know where to find it. */
  end: { title: "It's here when you need it", body: "To see this walkthrough again, tap You, then Show me around." },
  later: { title: "We'll ask you again tomorrow", body: "To see it sooner, tap You, then Show me around." },
};
