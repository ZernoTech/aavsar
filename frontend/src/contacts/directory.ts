import { readJson, writeJson } from "../api";

export type Customer = { id: string; name: string; phone: string; email: string };
export type Enquiry = {
  id: string;
  customer_id: string;
  event_name: string;
  start_date: string;
  end_date: string;
  status: string;
  follow_up: string | null;
  guests: number;
  source: string;
  notes: string;
};
export type Directory = {
  customers: Customer[];
  enquiries: Enquiry[];
  spaces: { enquiry_id: string; hall_id: string }[];
};
export type Editor =
  | { type: "customers"; item?: Customer }
  | { type: "enquiries"; customerId: string; item?: Enquiry };
export const statuses = ["New", "Contacted", "Negotiating", "Closed"];
export const sources = ["Walk-in", "Phone", "WhatsApp", "Referral", "Other"];

export const readDirectory = (signal?: AbortSignal) =>
  readJson<Directory>("/api/contacts", signal);

export const isOpen = (enquiry: Enquiry) =>
  enquiry.status !== "Closed" && enquiry.status !== "Booked";

export function indexDirectory(data: Directory) {
  const customers = new Map(data.customers.map(c => [c.id, c]));
  const spaces = new Map<string, string[]>();
  for (const { enquiry_id, hall_id } of data.spaces) {
    const ids = spaces.get(enquiry_id) ?? [];
    ids.push(hall_id);
    spaces.set(enquiry_id, ids);
  }
  return {
    customer: (id: string) => customers.get(id),
    linked: (id: string) => spaces.get(id) ?? [],
  };
}

export function saveContact(edit: Editor, form: FormData) {
  const value = (key: string) => String(form.get(key) ?? "").trim();
  const body =
    edit.type === "customers"
      ? { name: value("name"), email: value("email"), phone: value("phone") }
      : {
          customerId: edit.customerId,
          event: value("event"),
          start: value("start"),
          end: value("end"),
          guests: Number(value("guests")),
          source: value("source"),
          status: value("status"),
          followUp: value("followUp") || null,
          notes: value("notes"),
          spaces: form.getAll("spaces"),
        };
  const path = "/api/contacts/" + edit.type + (edit.item ? "/" + edit.item.id : "");
  return writeJson(path, edit.item ? "PUT" : "POST", body);
}
