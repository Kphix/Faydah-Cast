// Everything about this copy of the app that isn't a colour (theme.css), the logo (icon.svg) or a secret.
// The app, its emails, its page titles and the name on people's phones all read from here.
export const brand = {
  name: "Faydah Cast",
  /** Shown under the icon on a phone. Keep it to about 12 characters. */
  shortName: "Faydah",
  language: "en",
  /** Shown to visitors who haven't signed in. */
  welcome: "Every episode here is free. Sign in with your email to listen.",
  /** The legal name and contact address in the privacy notice. Both are needed before launch. */
  businessName: "",
  contactEmail: "",
  features: {
    /** Asks new listeners whether their listening may shape the offers they get. */
    targeting: true,
  },
};
