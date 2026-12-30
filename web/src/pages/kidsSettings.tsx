import { useState } from "preact/hooks";
import { brand } from "../../../brand/brand";
import type { KidsStories } from "../../../shared/types";
import { clockTime } from "../format";
import { CodePad, ForgotCode, Pane, saveCode } from "../KidsCode";
import { choices, choose } from "../kids";
import { api } from "../api";
import { Link } from "../router";
import { say, translate } from "../say";
import { me, useApi } from "../state";
import { Drawer, Empty, useTitle } from "../ui";

/** The parent's side of Kids stories. */
export function KidsSettingsPage() {
  useTitle(say`Kids stories`);
  const who = me.use()!;
  const mine = choices.use();
  const { data } = useApi<KidsStories>(who.kids ? "/kids" : null);
  const [stage, setStage] = useState<"old" | "new" | "forgot" | null>(null);
  const [old, setOld] = useState<string>();
  const [saved, setSaved] = useState(false);
  if (!who.kids) return <Empty title={say`No stories yet`}>{say`New stories will appear here.`}</Empty>;
  const close = () => { setStage(null); setOld(undefined); };
  const done = () => { close(); setSaved(true); };
  const night = clockTime(new Date(2026, 0, 1, brand.kids.night.from));
  return (
    <div class="narrow">
      <h1>{say`Kids stories`}</h1>
      {!brand.features.kidsStories && <p class="meta">{say`Only you can see this for now. Your listeners will see it once it is switched on.`}</p>}
      <h2>{say`Your code`}</h2>
      <p>{who.kids.hasCode ? say`Your child needs this code to leave Kids stories.` : say`Choose the code your child will need to leave Kids stories.`}</p>
      <div class="actions"><button class="quiet" onClick={() => { setSaved(false); setStage(who.kids!.hasCode ? "old" : "new"); }}>{who.kids.hasCode ? say`Change your code` : say`Choose a parent code`}</button></div>
      {saved && <p role="status">{say`Your new code is saved.`}</p>}
      <h2>{say`On this device`}</h2>
      <label class="check"><input type="checkbox" checked={mine.words} onChange={(event) => choose({ words: event.currentTarget.checked })} /><span>{say`Show the words`}<span class="meta">{say`They light up as each one is said, when a story has them.`}</span></span></label>
      <label class="check"><input type="checkbox" checked={mine.night} onChange={(event) => choose({ night: event.currentTarget.checked })} /><span>{say`Open at bedtime after ${night}`}<span class="meta">{say`It starts dark, with sound only.`}</span></span></label>
      <label>{say`Age groups to show`}<select value={mine.ages ?? ""} onChange={(event) => choose({ ages: event.currentTarget.value || null })}><option value="">{say`All of them`}</option>{brand.kids.groups.map(({ id, name }) => <option key={id} value={id}>{translate(name)}</option>)}</select></label>
      <Drawer title={say`Lock the whole phone`} about={say`Our code locks this app only`}>
        <p>{say`Your phone can keep your child inside one app. Turn this on once, then start it after you open Kids stories.`}</p>
        <p><strong>iPhone:</strong> {say`Open Settings, Accessibility, Guided Access, and turn it on. Then press the side button three times in the app to start or end it.`}</p>
        <p><strong>Android:</strong> {say`Search your Settings for App pinning and turn it on. Then open your recent apps, tap this app's icon and choose Pin.`}</p>
        <p class="meta">{say`The names can differ a little from phone to phone.`}</p>
      </Drawer>
      {data && data.locked > 0 && <p>{say`Members open every story. Your child sees only the free ones, and never a locked one.`} {who.canBuy && <Link to="/upgrade">{say`Membership`}</Link>}</p>}
      <p class="meta foot">{say`We never ask for a child's name or age. We count how often a story is played, not who played it.`}</p>
      {stage && (
        <Pane label={say`Your code`} onClose={close}>
          {stage === "forgot" ? <ForgotCode onDone={done} onBack={() => setStage("old")} />
            : stage === "old" ? (
              <CodePad key="old" title={say`Your code now`} about={say`Type it to choose a new one.`} onCode={async (code) => { await api("/kids/leave", { method: "POST", body: { code } }); setOld(code); setStage("new"); }}>
                <div class="actions split"><button type="button" class="quiet" onClick={() => setStage("forgot")}>{say`I forgot my code`}</button><button type="button" class="quiet" onClick={close}>{say`Cancel`}</button></div>
              </CodePad>
            ) : <CodePad key="new" title={say`Choose a new code`} about={say`Pick four numbers your child won't guess.`} shows onCode={async (code) => { await saveCode(code, old); done(); }}><button type="button" class="quiet" onClick={close}>{say`Cancel`}</button></CodePad>}
        </Pane>
      )}
    </div>
  );
}
