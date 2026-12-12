import { expect, it } from "vitest";
import { signedTenths } from "@/lib/signed-tenths";

// Site review 2026-12-12: Gnar's measured −0.04 read "−0.0" on the PBE scorecard.
it("writes a signed tenth, never a negative zero", () => {
  expect(signedTenths(-0.04)).toBe("0.0");
  expect(signedTenths(0.04)).toBe("0.0");
  expect(signedTenths(-0.2)).toBe("−0.2");
  expect(signedTenths(0.58)).toBe("+0.6");
  expect(signedTenths(-1.37, "%")).toBe("−1.4%");
});
