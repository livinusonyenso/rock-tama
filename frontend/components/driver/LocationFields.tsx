"use client";
import { useRef, useState } from "react";

/**
 * Optional "share my location" control (D-146). Nothing is read until the driver presses the button; the
 * coordinates go into hidden fields of the surrounding form and are sent only when that form is submitted.
 */
export function LocationFields({ purpose }: { purpose: string }) {
  const lat = useRef<HTMLInputElement>(null);
  const lng = useRef<HTMLInputElement>(null);
  const [state, setState] = useState<"idle" | "busy" | "shared" | "denied" | "unsupported">("idle");

  function share() {
    if (!("geolocation" in navigator)) return setState("unsupported");
    setState("busy");
    navigator.geolocation.getCurrentPosition(
      (position) => {
        if (lat.current && lng.current) {
          lat.current.value = position.coords.latitude.toFixed(6);
          lng.current.value = position.coords.longitude.toFixed(6);
        }
        setState("shared");
      },
      () => setState("denied"),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 },
    );
  }

  const message = { idle: "", busy: "Finding your location…", shared: "Location will be sent with this form.", denied: "Location not shared (permission refused or unavailable).", unsupported: "This browser cannot share a location." }[state];
  return (
    <div className="flex flex-wrap items-center gap-3 text-sm">
      <input ref={lat} type="hidden" name="lat" />
      <input ref={lng} type="hidden" name="lng" />
      <button type="button" onClick={share} disabled={state === "busy"} className="focus-ring inline-flex min-h-11 items-center rounded-button border border-forest-850 px-4 font-semibold text-forest-850 disabled:opacity-60">
        Share my location <span className="sr-only">({purpose})</span>
      </button>
      <span role="status" aria-live="polite" data-location-state={state}>{message}</span>
    </div>
  );
}
