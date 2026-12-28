"use client";

import { useRouter } from "next/navigation";
import zone from "@tower/zone/ui.module.css";

export interface PlaceGroup {
  label: string;
  options: { label: string; href: string }[];
}

/** Chooses where something new goes, which decides the rest of its form. */
export function PlacePicker(props: {
  label: string;
  placeholder: string;
  value?: string;
  groups: PlaceGroup[];
}) {
  const router = useRouter();
  return (
    <label className={zone.field}>
      {props.label}
      <select
        value={props.value ?? ""}
        onChange={(event) => router.replace(event.target.value, { scroll: false })}
      >
        <option value="" disabled>
          {props.placeholder}
        </option>
        {props.groups.map((group) => (
          <optgroup key={group.label} label={group.label}>
            {group.options.map((option) => (
              <option key={option.href} value={option.href}>
                {option.label}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
    </label>
  );
}
