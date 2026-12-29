import { useEffect, useState } from "react";
import { readJson } from "../api";
import { today } from "../dates";
import type { Range, Report } from "./model";

export function period(offset = 0): Range {
  const [year, month] = today().split("-").map(Number);
  const iso = (m: number, d: number) =>
    new Date(Date.UTC(year, m, d)).toISOString().slice(0, 10);
  return { from: iso(month - 1 + offset, 1), to: iso(month + offset, 0) };
}

// Only offer a download when the result belongs to the submitted dates.
export function useReport(range: Range) {
  const [response, set] = useState<{ range: Range; result: Report }>();
  const [error, fail] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    set(undefined);
    fail("");
    const path = "/api/bookings/reports?" + new URLSearchParams(range);
    readJson<Report>(path, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) set({ range, result });
      })
      .catch(() => {
        if (!controller.signal.aborted)
          fail("Unable to load reports. Check your sign-in and try again.");
      });
    return () => controller.abort();
  }, [range]);
  return { result: response?.range === range ? response.result : undefined, error };
}
