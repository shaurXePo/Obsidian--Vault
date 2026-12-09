"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

/** Two-step remove (no browser confirm dialog): first click arms it, second deletes. */
export function RemovePaper({ id, title }: { id: string; title: string }) {
  const router = useRouter();
  const [state, setState] = useState<"idle" | "armed" | "busy" | "error">("idle");
  async function remove() {
    if (state === "idle" || state === "error") return setState("armed");
    setState("busy");
    const res = await fetch(`/api/papers?id=${encodeURIComponent(id)}`, { method: "DELETE" }).catch(() => null);
    if (!res?.ok) return setState("error");
    document.cookie = `rm_rev=${Date.now()}; Path=/; SameSite=Lax; Max-Age=31536000`;
    router.push("/papers");
    router.refresh();
  }
  return (
    <a
      href="#"
      role="button"
      title={`Remove “${title}” and its notes`}
      className={state === "armed" ? "danger" : undefined}
      onClick={(e) => {
        e.preventDefault();
        remove();
      }}
      onBlur={() => state === "armed" && setState("idle")}
    >
      {state === "armed" ? "Click again to remove" : state === "busy" ? "Removing…" : state === "error" ? "Couldn’t remove — retry" : "Remove paper"}
    </a>
  );
}
