/** A Service as the API lists it. Without booking rules when it is only requested. */
export interface Area {
  id: string;
  buildingId: string;
  name: string;
  description: string | null;
  reservable: boolean;
  requestable: boolean;
  active: boolean;
  slotMinutes: number | null;
  pricePerSlotCents: number | null;
  minSlots: number | null;
  maxSlots: number | null;
  advanceDays: number | null;
  leadMinutes: number | null;
  bufferMinutes: number | null;
  resources: Space[];
}

export const RESERVATION_STATES = ["upcoming", "past", "cancelled"] as const;

export interface Space {
  id: string;
  name: string;
  capacity: number;
  active: boolean;
}
