"use client";

import { createContext, useContext, useMemo, type ReactNode } from "react";
import { Resolver } from "@/lib/links";
import type { ModelOption, NoteRef } from "@/lib/types";

interface NotesValue {
  notes: NoteRef[];
  resolver: Resolver;
  byPath: Map<string, NoteRef>;
  /** Name of the model behind Ask ("AI", "Gemini", "Claude"), or null when Ask is off. */
  ask: string | null;
  /** Models Ask can use; more than one means people can pick (OpenRouter). */
  models: ModelOption[];
}

const NotesContext = createContext<NotesValue | null>(null);

export function NotesProvider({ notes, ask, models, children }: { notes: NoteRef[]; ask: string | null; models: ModelOption[]; children: ReactNode }) {
  const value = useMemo(
    () => ({ notes, ask, models, resolver: new Resolver(notes), byPath: new Map(notes.map((n) => [n.path, n])) }),
    [notes, ask, models],
  );
  return <NotesContext.Provider value={value}>{children}</NotesContext.Provider>;
}

export function useNotes(): NotesValue {
  const value = useContext(NotesContext);
  if (!value) throw new Error("useNotes must be used inside NotesProvider");
  return value;
}
