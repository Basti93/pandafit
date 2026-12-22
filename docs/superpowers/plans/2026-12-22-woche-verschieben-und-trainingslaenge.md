# Tage verschieben und Trainingslänge

Zwei unabhängige Teile. Leitsatz: Die Person entscheidet, die App warnt nur.

## A Tage in der Woche verschieben

Abnahme:
- Auf der Woche einen Tag ab heute antippen und „Verschieben“ wählen: Die anderen freien Tage dieser Woche erscheinen mit ihrem Inhalt. Ein Tipp tauscht die Inhalte der beiden Tage.
- „Ruhetag machen“ leert den Tag.
- Verletzt die neue Woche eine Erholungsregel, die vorher eingehalten war, sagt die App das in einem Satz und bietet „Trotzdem verschieben“ an.
- „Rückgängig“ stellt die Woche wieder her, solange sie danach nicht geändert wurde.
- Heute hat denselben Weg. Alles geht ohne Netz und ohne KI.

Regeln: Vergangene und schon erledigte Tage ändern sich nie. Nur innerhalb einer Woche mit Plan. Beide Tage gelten danach als fest (`fixed`). Die Einzelplanungen (Kraft, Rad, Laufen) ziehen über den vorhandenen Weg nach.

Bausteine: `src/shared/week-plan.ts` (`checkWeekPlan`, `planOfWeek`), `src/tracking/week-take.ts` (`prior`, Ablehnung nach späterer Änderung), `src/tracking/ui/DaySheet.tsx`, `TodayCard.tsx`.

## B Übliche Trainingslänge

Abnahme:
- Ohne eingestellte Zeit kennt Bo die übliche Länge der eigenen Krafttrainings und richtet sich ungefähr danach.
- Ist das nächste Training deutlich länger, sagt die Karte das und fragt: „Kürzer planen“ oder „Passt so“.
- „Kürzer planen“ gilt nur für diesen Tag. „Passt so“ bleibt für diesen Plan weg.
- Mit eingestellter Zeit ändert sich nichts.

Regeln: Die übliche Länge ist kein hartes Limit und kürzt nie still. Sonst würden leichte Wochen das nächste Training immer kürzer machen. Sie ist das obere Viertel (75. Perzentil) der letzten höchstens 10 eigenen Krafttrainings aus 8 Wochen, ab 4 Trainings, auf 5 Minuten gerundet. „Deutlich länger“ heißt mehr als 15 %. Die Werte stehen in `training-policy/rules.ts`.

Bausteine: `src/shared/frame.ts` (`today` mit Datum), `src/shared/duration.ts` (`gymMinutes`), `src/coach/tracking/frame.ts` (`gymBudgetOf`), `src/coach/gym/prompt.ts`.
