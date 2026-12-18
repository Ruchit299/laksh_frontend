import "@testing-library/jest-dom/vitest";
import "fake-indexeddb/auto";
import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

afterEach(() => cleanup());

if (!globalThis.crypto?.randomUUID) {
  // jsdom provides crypto.randomUUID in recent versions; keep a fallback for safety
  Object.defineProperty(globalThis, "crypto", {
    value: { ...globalThis.crypto, randomUUID: () => "00000000-0000-4000-8000-" + Math.random().toString(16).slice(2, 14).padEnd(12, "0") },
  });
}
