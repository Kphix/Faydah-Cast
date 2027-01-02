import { brand } from "./brand";

// The words around sharing an episode. Everything here must be true of the app as it is today.
export const share = {
  /** Goes with the link when someone shares an episode. */
  message: (title: string, summary: string) => `Listen to "${title}" on ${brand.name}.${summary && `\n\n${summary}`}`,
  /** What people see under a shared episode when they haven't joined yet. */
  welcome: {
    title: `Welcome to ${brand.name}`,
    about: "Talks, dhikr and reminders to keep you company through the day. Join free with your email, and there's no password to remember.",
    /** Added when the shared episode isn't free, so nobody joins expecting to play it straight away. */
    members: "This episode is for members. When you join free, you can listen to all the free ones.",
    points: [
      "Pick up where you stopped, on any device.",
      "Save favourites and set reminders to listen.",
      "Count your tasbih, and check prayer times and the Qiblah.",
      "Hear about new episodes first, if you'd like to.",
    ],
    join: "Join free",
    more: "See what else is here",
  },
  /** The page at /install, which shows people how to put the app on their phone. The same words show when its link is shared. */
  install: {
    title: `Put ${brand.name} on your phone`,
    about: "It takes about a minute, it's free, and you don't need an app store. Afterwards it opens from its own icon, like any other app.",
  },
};
