"use client";

import { EFFORTS, type Effort, type ModelOption } from "@/lib/types";

const EFFORT_LABEL: Record<Effort, string> = { low: "Low", medium: "Medium", high: "High", extra: "Extra" };
const EFFORT_HINT: Record<Effort, string> = {
  low: "Fastest; light reasoning",
  medium: "Balanced (default)",
  high: "Thinks longer; better on hard questions",
  extra: "High reasoning with twice the token budget; slowest",
};

/** Models by picker heading, in the order the headings first appear. */
function groups(models: ModelOption[]): [string, ModelOption[]][] {
  const out = new Map<string, ModelOption[]>();
  for (const m of models) {
    const g = m.group ?? "";
    out.set(g, [...(out.get(g) ?? []), m]);
  }
  return [...out];
}

/** Model dropdown + reasoning effort, shown wherever the AI is used. */
export function ModelPicker({
  models,
  model,
  effort,
  onModel,
  onEffort,
  disabled,
}: {
  models: ModelOption[];
  model: string;
  effort: Effort;
  onModel: (id: string) => void;
  onEffort: (e: Effort) => void;
  disabled?: boolean;
}) {
  return (
    <div className="model-picker">
      <label className="mp-model">
        <span className="mp-label">Model</span>
        <select className="model-select" value={model} onChange={(e) => onModel(e.target.value)} disabled={disabled || models.length < 2}>
          {groups(models).map(([group, list]) =>
            group ? (
              <optgroup key={group} label={group}>
                {list.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </optgroup>
            ) : (
              list.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))
            ),
          )}
        </select>
      </label>
      <div className="mp-effort" role="radiogroup" aria-label="Reasoning effort">
        <span className="mp-label">Effort</span>
        <div className="segmented">
          {EFFORTS.map((e) => (
            <button
              key={e}
              type="button"
              role="radio"
              aria-checked={effort === e}
              className={effort === e ? "on" : ""}
              title={EFFORT_HINT[e]}
              disabled={disabled}
              onClick={() => onEffort(e)}
            >
              {EFFORT_LABEL[e]}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
