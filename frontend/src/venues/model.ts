export type Venue = { id: string; name: string; address: string };
export const spaceTypes = {
  BANQUET_HALL: "Banquet hall",
  LAWN: "Lawn",
  CONFERENCE_ROOM: "Conference room",
  FUNCTION_ROOM: "Function room",
  ROOM: "Room",
  TERRACE: "Terrace",
  OTHER: "Other event space",
};
export const amenities = {
  AC: "Air conditioning",
  PARKING: "Parking",
  STAGE: "Stage",
  KITCHEN: "Kitchen",
  POWER_BACKUP: "Power backup",
  ACCESSIBLE: "Wheelchair access",
  SOUND: "Sound system",
  WIFI: "Wi-Fi",
  CHANGING_ROOM: "Changing room",
  WASHROOMS: "Washrooms",
};
export type Hall = {
  space_type: keyof typeof spaceTypes;
  facilities: (keyof typeof amenities)[];
  id: string;
  venue_id: string;
  name: string;
  capacity: number;
  active: boolean;
};
export type Inventory = { venues: Venue[]; halls: Hall[] };
export type Editor =
  | { type: "venue"; venue?: Venue }
  | { type: "hall"; venue: Venue; hall?: Hall };

export type VenueChange =
  | { method: "POST" | "PUT"; path: string; body: { name: string; address: string } }
  | { method: "POST" | "PUT"; path: string; body: {
      name: string; capacity: number; spaceType: string; facilities: string[];
    } }
  | { method: "PATCH"; path: string; body: { active: boolean } };

export function venueChange(editor: Editor, form: FormData): VenueChange {
  const name = String(form.get("name")).trim();
  if (editor.type === "venue") {
    return {
      method: editor.venue ? "PUT" : "POST",
      path: editor.venue ? "/" + editor.venue.id : "",
      body: { name, address: String(form.get("address")).trim() },
    };
  }
  return {
    method: editor.hall ? "PUT" : "POST",
    path: "/" + editor.venue.id + "/halls" + (editor.hall ? "/" + editor.hall.id : ""),
    body: {
      name,
      capacity: Number(form.get("capacity")),
      spaceType: String(form.get("spaceType")),
      facilities: form.getAll("facilities").map(String),
    },
  };
}

export function spaceLabels(inventory?: Inventory) {
  const venues = new Map(inventory?.venues.map(v => [v.id, v.name]));
  return new Map(inventory?.halls.map(hall => {
    const venue = venues.get(hall.venue_id);
    const label = venue ? venue + " · " + hall.name : hall.name;
    return [hall.id, label + (hall.active ? "" : " (archived)")];
  }));
}
