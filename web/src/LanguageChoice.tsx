import { brand } from "../../brand/brand";
import { chooseLanguage, language, say } from "./say";
import { me } from "./state";

/** Each language is written in its own words, so someone who opened the wrong one can still find their way back. */
export function LanguageChoice() {
  const isOwner = me.use()?.isAdmin;
  if (!brand.features.arabic && !isOwner) return null;
  return (
    <section>
      <h2>{say`Language`}</h2>
      <div class="chips" role="group" aria-label={say`Language`}>
        <button type="button" class="chip" lang="en" dir="ltr" aria-pressed={language === "en"} onClick={() => chooseLanguage("en")}>English</button>
        <button type="button" class="chip" lang="ar" dir="rtl" aria-pressed={language === "ar"} onClick={() => chooseLanguage("ar")}>العربية</button>
      </div>
      {!brand.features.arabic && <p class="meta">{say`Only you see this choice for now, so you can check the Arabic.`}</p>}
    </section>
  );
}
