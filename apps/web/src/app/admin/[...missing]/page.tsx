import { notFound } from "next/navigation";

/** With two root layouts, an unknown address needs a page of each to show its own "not found". */
export default function Missing() {
  notFound();
}
