"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { noteHref, tagHref } from "@/lib/links";
import type { ModelOption, NoteRef } from "@/lib/types";
import { NotesProvider } from "./NotesContext";
import { Palette } from "./Palette";
import { BrainBackground } from "./BrainBackground";
import type { BrainNode } from "@/lib/brain3d";

interface Folder {
  name: string;
  path: string;
  folders: Folder[];
  notes: NoteRef[];
}

function buildTree(notes: NoteRef[]): Folder {
  const root: Folder = { name: "", path: "", folders: [], notes: [] };
  for (const note of notes) {
    let at = root;
    for (const part of note.folder ? note.folder.split("/") : []) {
      const path = at.path ? `${at.path}/${part}` : part;
      let next = at.folders.find((f) => f.name === part);
      if (!next) at.folders.push((next = { name: part, path, folders: [], notes: [] }));
      at = next;
    }
    at.notes.push(note);
  }
  const sort = (f: Folder) => {
    f.folders.sort((a, b) => a.name.localeCompare(b.name));
    f.notes.sort((a, b) => a.title.localeCompare(b.title));
    f.folders.forEach(sort);
  };
  sort(root);
  return root;
}

function FolderView({ folder, current, depth }: { folder: Folder; current: string; depth: number }) {
  const containsCurrent = current.startsWith(folder.path + "/");
  const [open, setOpen] = useState(depth === 0 || containsCurrent);
  useEffect(() => {
    if (containsCurrent) setOpen(true);
  }, [containsCurrent]);
  return (
    <div className="tree-folder">
      <button className="tree-item folder" style={{ paddingLeft: 8 + depth * 14 }} onClick={() => setOpen(!open)}>
        <span className={`chevron ${open ? "open" : ""}`}>›</span>
        {folder.name}
      </button>
      {open && <TreeChildren folder={folder} current={current} depth={depth + 1} />}
    </div>
  );
}

function TreeChildren({ folder, current, depth }: { folder: Folder; current: string; depth: number }) {
  return (
    <>
      {folder.folders.map((f) => (
        <FolderView key={f.path} folder={f} current={current} depth={depth} />
      ))}
      {folder.notes.map((n) => (
        <Link
          key={n.path}
          href={noteHref(n.path)}
          className={`tree-item file ${n.path === current ? "active" : ""}`}
          style={{ paddingLeft: 22 + depth * 14 }}
        >
          {n.title}
        </Link>
      ))}
    </>
  );
}

const NAV = [
  { href: "/", label: "Home", icon: "⌂" },
  { href: "/graph", label: "Graph", icon: "◉" },
  { href: "/search", label: "Search", icon: "⌕" },
  { href: "/timeline", label: "Timeline", icon: "◷" },
  { href: "/papers", label: "Papers", icon: "▤" },
  { href: "/connect", label: "Connect AI", icon: "⚿" },
];

export function Shell({
  notes,
  tags,
  ask,
  models,
  brainNodes,
  brainEdges,
  children,
}: {
  notes: NoteRef[];
  tags: [string, number][];
  ask: string | null;
  models: ModelOption[];
  brainNodes: BrainNode[];
  brainEdges: [string, string][];
  children: ReactNode;
}) {
  const pathname = usePathname();
  const [sidebar, setSidebar] = useState(false);
  const [palette, setPalette] = useState(false);
  const tree = useMemo(() => buildTree(notes), [notes]);
  const nav = ask ? [...NAV, { href: "/ask", label: `Ask ${ask}`, icon: "✦" }] : NAV;
  const current = useMemo(() => {
    if (!pathname.startsWith("/note/")) return "";
    try {
      return decodeURIComponent(pathname.slice("/note/".length)) + ".md";
    } catch {
      return "";
    }
  }, [pathname]);

  useEffect(() => {
    setSidebar(false);
  }, [pathname]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && (e.key === "k" || e.key === "o")) {
        e.preventDefault();
        setPalette((p) => !p);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  if (pathname === "/login") return <>{children}</>;

  return (
    <NotesProvider notes={notes} ask={ask} models={models}>
      <BrainBackground nodes={brainNodes} edges={brainEdges} />
      <div className={`app ${sidebar ? "sidebar-open" : ""}`}>
        <nav className="ribbon">
          <button className="ribbon-btn mobile-only" onClick={() => setSidebar(!sidebar)} title="Files">
            ☰
          </button>
          {nav.map((n) => (
            <Link key={n.href} href={n.href} title={n.label} className={`ribbon-btn ${pathname === n.href ? "active" : ""}`}>
              {n.icon}
            </Link>
          ))}
          <button className="ribbon-btn" onClick={() => setPalette(true)} title="Quick switcher (Ctrl+K)">
            ⌘
          </button>
        </nav>
        <aside className="sidebar">
          <div className="sidebar-header">
            <Link href="/" className="vault-name">ResearchMind</Link>
            <button className="quick" onClick={() => setPalette(true)}>
              Search… <kbd>Ctrl K</kbd>
            </button>
          </div>
          <div className="sidebar-section-title">Files</div>
          <div className="tree">
            <TreeChildren folder={tree} current={current} depth={0} />
          </div>
          <div className="sidebar-section-title">Tags</div>
          <div className="tag-list">
            {tags.map(([tag, count]) => (
              <Link key={tag} href={tagHref(tag)} className="tag-row">
                <span>#{tag}</span>
                <span className="count">{count}</span>
              </Link>
            ))}
          </div>
        </aside>
        <div className="scrim" onClick={() => setSidebar(false)} />
        <main className="workspace">{children}</main>
        {palette && <Palette onClose={() => setPalette(false)} />}
      </div>
    </NotesProvider>
  );
}
