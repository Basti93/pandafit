import { useEffect, useRef } from 'react';
import type { Exercise } from '../../../shared/exercises';
import { asksEffort } from '../../effort';
import { extendRest, restRemainingS, setStudio, addExercise, moveExercise, moveExerciseTo, setEffort, type TrackedWorkout } from '../../session';
import { takeChange, undoChange } from '../../workout-change';
import { rememberStudio, renameStudio } from '../../studios';
import { ExercisePicker } from '../ExercisePicker';
import { ReorderSheet } from '../ReorderSheet';
import { StudioSheet } from '../StudioSheet';
import { WorkoutCoach } from '../WorkoutCoach';
import { EffortQuestion } from '../EffortQuestion';
import { Band, BrushTitle, Card, ConfirmLink, Icon, Kicker, RoundButton, Row, RowList, Sheet, TimerCard } from '../kit';
import { clock } from '../labels';
import { FocusCard } from './FocusCard';
import { ExerciseMenu } from './ExerciseMenu';
import { doneSentence, effortAsk, focusExercise, isDoneExercise, makeCurrent, openLabel, progressOf, setLine, upNext } from './live-view';
import { SetsSheet } from './SetsSheet';
import { sinceLabel } from './markUsed';
import { useNow } from '../hooks';
import { playRestBeep, restBeepAt } from './restSound';
import { NOT_SAVED, useActiveWorkout, type ActiveWorkoutProps } from './useActiveWorkout';

/** "… läuft seit …": shows minutes only, so it beats once a minute. */
function LiveSince({ startMs, now, lead }: { /** Stands before it on the same line. */ lead?: string; startMs: number; now: () => number }) {
  const t = useNow(60_000, true, now);
  return <p className="muted">{lead && `${lead}, `}<span role="timer" aria-label="Trainingsdauer">{lead ? 'läuft' : 'Läuft'} seit {sinceLabel(t - startMs)}</span></p>;
}

/** From this many seconds left the card shows the calm "nearly over" state. */
const REST_ENDING_S = 10;

/** The rest bar: the only part that re-renders each second, and only during a rest. Gone at zero. */
function RestBar({ w, now, act }: { w: TrackedWorkout; now: () => number; act: (f: (x: TrackedWorkout) => TrackedWorkout) => void }) {
  const t = useNow(1000, !!w.rest, now);
  const remaining = restRemainingS(w, t);
  const shown = useRef<number | null>(null);
  // The beep follows the same second the bar shows.
  useEffect(() => {
    const second = w.rest ? restBeepAt(shown.current, remaining) : null;
    shown.current = w.rest ? remaining : null;
    if (second !== null) playRestBeep(second);
  }, [remaining, w.rest]);
  if (!w.rest || remaining <= 0) return null;
  const ending = remaining <= REST_ENDING_S;
  return (
    <div className="tk-livepause">
      <TimerCard label="Satzpause" text={ending ? 'Gleich weiter' : 'Pause'} time={clock(remaining)} progress={remaining / Math.max(1, w.rest.durationS)} ending={ending} more={{ label: '+30 s', name: '30 s mehr', onClick: () => act((x) => extendRest(x)) }} end={{ label: 'Beenden', name: 'Pause beenden', onClick: () => act((x) => ({ ...x, rest: null })) }}
      />
    </div>
  );
}

export function ActiveWorkout({ onMinimize, ...props }: ActiveWorkoutProps & { /** Verkleinern: the screen goes, the workout keeps running (and saving) in the registry. */ onMinimize: () => void }) {
  const a = useActiveWorkout(props);
  const { port, w, save, ui, set, askCoach, setNotice, catalog, excluded, studios, overrides, bars, history, now, newId, known, act, end, discard } = a;
  const { picker } = ui;
  const focus = focusExercise(w, ui.openRid, a.currentRid);
  const next = upNext(w, focus?.rid ?? null);
  const asking = ui.effortOn ? effortAsk(w, (rid) => asksEffort(w, rid, history, catalog, studios)) : null;
  const thanked = w.exercises.find((e) => e.rid === ui.thanked && e.effort && e.effort !== 'skip');
  const progress = progressOf(w, focus?.rid ?? null);
  const done = doneSentence(progress.doneTitles);
  const menuOf = w.exercises.find((e) => e.rid === ui.menu);
  const moved = a.refit;
  /** A row under "Danach": a tap shows the sets, holding it drags, "⋯" opens the menu of this exercise. */
  const nextRow = (rid: string, value: string) => {
    const e = w.exercises.find((x) => x.rid === rid)!;
    const open = ui.peekRid === rid;
    return (
      <Row key={rid} title={e.title} value={value} press={a.holdProps(rid)} expanded={open} onClick={() => { if (!a.wasHeld()) set({ peekRid: open ? null : rid }); }}
        aside={<RoundButton icon="mehr" name={`Menü ${e.title}`} onClick={() => set({ menu: rid })} />}>
        <ul className="tk-peek">{e.sets.map((x, i) => <li key={x.rid}>{setLine(e, i)}</li>)}</ul>
        {e.sets.some((x) => x.doneMs === null) && <button type="button" className="secondary" onClick={() => { set({ peekRid: null }); a.actFocused(rid, (x) => moved(makeCurrent(x, rid, a.currentRid))); }}>Jetzt diese Übung machen</button>}
      </Row>
    );
  };
  return (
    <div className="tk-screen tk-live">
      <div className="tk-livehead">
        <RoundButton icon="verkleinern" name="Verkleinern, Training läuft weiter" onClick={onMinimize} />
        <div className="tk-livehead-mid">
          <BrushTitle level={1}>{w.title}</BrushTitle>
          <LiveSince startMs={w.startMs} now={now} lead={progress.total > 0 ? `Übung ${progress.index} von ${progress.total}` : undefined} />
        </div>
        <RoundButton icon="mehr" name="Mehr zum Training" onClick={() => set({ topMenu: true })} />
      </div>
      {progress.total > 0 && (
        <div role="group" aria-label="Dein Training" className="tk-liveprog">
          <Band parts={progress.parts} />
          {done && <button type="button" className="link" aria-haspopup="dialog" onClick={() => set({ doneOpen: true })}>{done}<span aria-hidden="true">&nbsp;›</span></button>}
        </div>
      )}
      {save === 'unsaved' && (
        <p role="status" className="tk-note">
          Das konnte gerade nicht gespeichert werden. Dein Training bleibt hier offen und wird mit dem nächsten Schritt erneut gespeichert.
          {' '}<button type="button" className="secondary" onClick={() => act((x) => x)}>Jetzt nochmal speichern</button>
        </p>
      )}
      {ui.notice && <p role="note" className="tk-note">{ui.notice}</p>}
      {w.rest && !ui.ask && <RestBar w={w} now={now} act={act} />}
      <WorkoutCoach port={port} workout={w} catalog={catalog} now={now} newId={newId} openSignal={ui.coachAsk}
        onTake={(id, c) => act((x) => takeChange(x, id, c, history, catalog, studios, now(), excluded).workout)} onUndo={(id) => act((x) => undoChange(x, id).workout)} />
      {asking && (
        <Card soft key={`effort-${asking.rid}`}>
          <EffortQuestion title={asking.title} onAnswer={(ans) => { if (ans !== 'skip') set({ thanked: asking.rid }); act((x) => setEffort(x, asking.rid, ans)); }}
            onOff={() => { set({ effortOn: false }); act((x) => setEffort(x, asking.rid, 'skip')); }} />
        </Card>
      )}
      {thanked && <Card soft><p className="tk-maintext">Danke! Das fließt in den nächsten Vorschlag ein.</p></Card>}
      {/* One card per superset: switching between its exercises keeps the switcher, and the keyboard on it. */}
      <FocusCard key={focus?.supersetId != null ? `group-${focus.supersetId}` : focus?.rid ?? 'none'} a={a} />
      {focus && (
        <Card soft>
          {next.length > 0 && <Kicker>Danach</Kicker>}
          {next.length > 0 && (
            <RowList label="Danach">
              {next.map((r) => {
                const first = w.exercises.find((e) => e.rid === r.rid)!;
                if (first.supersetId === null) return nextRow(r.rid, r.sub);
                return (
                  <li key={first.supersetId} className="tk-rowitem tk-nextgroup">
                    <p className="muted">{r.sub}</p>
                    <RowList>{w.exercises.filter((e) => e.supersetId === first.supersetId).map((e) => nextRow(e.rid, openLabel(e)))}</RowList>
                  </li>
                );
              })}
            </RowList>
          )}
          <button type="button" className="secondary tk-iconbtn" onClick={() => set({ picker: { mode: 'add' } })}><Icon name="plus" size={18} /><span>Übung hinzufügen</span></button>
        </Card>
      )}
      {menuOf && <ExerciseMenu key={`menu-${menuOf.rid}`} a={a} e={menuOf} />}
      {ui.setsRid && <SetsSheet a={a} rid={ui.setsRid} />}
      {ui.reorder && (
        <ReorderSheet workout={w} start={ui.reorder}
          onDrop={(rid, to) => act((x) => moved(moveExerciseTo(x, rid, to)))} onStep={(rid, dir) => act((x) => moved(moveExercise(x, rid, dir)))}
          onClose={() => { a.releaseHold(); set({ reorder: null }); }} />
      )}
      <div className="tk-liveend">
        <button type="button" className="secondary" onClick={() => void end()}>Training beenden</button>
      </div>
      {ui.doneOpen && (
        <Sheet size="small" title="Geschafft" onClose={() => set({ doneOpen: false })}>
          <RowList>
            {w.exercises.filter(isDoneExercise).map((e) => <Row key={e.rid} title={e.title} onClick={() => set({ openRid: e.rid, doneOpen: false })} />)}
          </RowList>
        </Sheet>
      )}
      {ui.topMenu && (
        <Sheet size="small" title="Training" onClose={() => set({ topMenu: false })}>
          <ul className="tk-rows">
            <li className="tk-rowitem"><button type="button" className="tk-rowbtn" onClick={() => { set({ topMenu: false, studioOpen: true }); }}><span className="tk-row-title">Studio wechseln</span><span className="tk-row-value muted">{w.studio ?? '–'}</span><span className="tk-chevron" aria-hidden="true">›</span></button></li>
            <li className="tk-rowitem"><button type="button" className="tk-rowbtn" onClick={() => { set({ topMenu: false }); askCoach(); }}><span className="tk-row-title">Bo fragen</span><span className="tk-chevron" aria-hidden="true">›</span></button></li>
            <li className="tk-rowitem"><button type="button" className="tk-rowbtn tk-rowbtn-main" onClick={() => { set({ topMenu: false }); void end(); }}><span className="tk-row-title">Training beenden</span></button></li>
          </ul>
          <div className="tk-links"><ConfirmLink label="Training verwerfen" question="Training samt erledigter Sätze wirklich verwerfen?" onConfirm={() => { set({ topMenu: false }); void discard(); }} /></div>
        </Sheet>
      )}
      {ui.studioOpen && (
        <StudioSheet value={w.studio} known={known} onClose={() => set({ studioOpen: false })}
          onChange={(n, created) => { act((x) => setStudio(x, n ?? '', { history, catalog, studios, overrides, bars })); if (n && created) void rememberStudio(port, n, now()).catch(() => setNotice(NOT_SAVED)); }}
          onRename={(from, to) => { void renameStudio(port, from, to, now()).then(() => act((x) => setStudio(x, to))).catch(() => setNotice(NOT_SAVED)); }} />
      )}
      {ui.ask && ui.ask.question === 'open-sets' && (
        <Sheet title={ui.ask.open === 1 ? 'Ein Satz ist noch offen' : `${ui.ask.open} Sätze sind noch offen`} onClose={() => set({ ask: null })}
          actions={<>
            <button type="button" className="primary" onClick={() => void end('omit')}>Offene Sätze nicht eintragen</button>
            <button type="button" className="secondary" onClick={() => void end('complete')}>Trotzdem als gemacht eintragen</button>
            <button type="button" className="link" onClick={() => set({ ask: null })}>Zurück</button>
          </>}>
          <p>Was soll mit {ui.ask.open === 1 ? 'ihm' : 'ihnen'} passieren?</p>
        </Sheet>
      )}
      {ui.ask && ui.ask.question === 'nothing-confirmed' && (
        <Sheet title="Du hast noch nichts erledigt" onClose={() => set({ ask: null })}
          actions={<>
            <button type="button" className="primary" onClick={() => set({ ask: null })}>Weiter trainieren</button>
            <button type="button" className="secondary" onClick={() => void end('complete')}>Alle Sätze als erledigt markieren</button>
          </>}>
          <p>Noch kein Satz ist als erledigt markiert. Was soll mit dem Training passieren?</p>
          <div className="tk-links"><ConfirmLink label="Training verwerfen" question="Training wirklich verwerfen?" onConfirm={() => void end('discard')} /></div>
        </Sheet>
      )}
      {picker && (
        <ExercisePicker port={port} now={now} newId={newId} onClose={() => set({ picker: null })}
          like={picker.mode === 'swap' ? w.exercises.find((x) => x.rid === picker.ex) : undefined}
          onPick={(ex: Exercise) => {
            const p = picker; set({ picker: null });
            if (p.mode === 'swap') a.swapOne(p.ex, ex); else act((x) => addExercise(x, ex, history, studios));
          }} />
      )}
      {ui.undo && w.exercises === ui.undo.after && (
        <div className="tk-undo" role="status">
          <p>{ui.undo.text}</p>
          <button type="button" className="secondary" onClick={a.takeBack}>Rückgängig</button>
        </div>
      )}
    </div>
  );
}
