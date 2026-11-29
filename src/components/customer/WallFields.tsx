"use client";

import { useState } from "react";
import type { Walls } from "@/lib/estimate/merge";
import { blurLength, editLength, emptyLength, lengthDisplayText, type LengthField } from "@/lib/measurement-input";
import type { UnitSystem } from "@/types";
import LengthInput from "../LengthInput";

const fieldFrom = (ft: number | null, units: UnitSystem): LengthField => (ft === null ? emptyLength() : { feet: ft, text: lengthDisplayText(ft, units) });

/**
 * "Longer wall (length)" and "Shorter wall (width)", both optional. Text is kept exactly as typed; the
 * canonical value (feet) is reported on every keystroke. Remount (key) when units change.
 */
export default function WallFields({ walls, units, onChange, selectOnFocus }: { walls: Walls; units: UnitSystem; onChange: (w: Walls) => void; selectOnFocus?: boolean }) {
  const [longer, setLonger] = useState(() => fieldFrom(walls.longerFt, units));
  const [shorter, setShorter] = useState(() => fieldFrom(walls.shorterFt, units));
  const valid = (f: LengthField) => (f.feet !== null && Number.isFinite(f.feet) && f.feet > 0 ? f.feet : null);

  const edit = (which: "longer" | "shorter", f: LengthField) => {
    if (which === "longer") setLonger(f);
    else setShorter(f);
    onChange({ longerFt: valid(which === "longer" ? f : longer), shorterFt: valid(which === "shorter" ? f : shorter) });
  };

  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <LengthInput label="Longer wall (length)" optional field={longer} units={units} selectOnFocus={selectOnFocus} onEdit={(p, t) => edit("longer", editLength(longer, units, p, t))} onLeave={() => setLonger((f) => blurLength(f, units))} />
      <LengthInput label="Shorter wall (width)" optional field={shorter} units={units} selectOnFocus={selectOnFocus} onEdit={(p, t) => edit("shorter", editLength(shorter, units, p, t))} onLeave={() => setShorter((f) => blurLength(f, units))} />
    </div>
  );
}
