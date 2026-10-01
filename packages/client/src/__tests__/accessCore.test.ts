/**
 * Pure access-decision unit tests (no Firebase, no emulator).
 */
import { describe, it, expect } from "vitest";
import {
  canEnterApplication,
  hasOnlyAllowedFields,
  resolveAccessRole,
  type AccessRecord,
} from "../auth/accessCore";

const admin: AccessRecord = {
  uid: "u1", email: "a@example.com", displayName: "A", photoURL: null, status: "approved",
};
const pending: AccessRecord = {
  uid: "u2", email: "b@example.com", displayName: "B", photoURL: null, status: "pending",
};
const rejected: AccessRecord = {
  uid: "u3", email: "c@example.com", displayName: "C", photoURL: null, status: "rejected",
};

describe("resolveAccessRole", () => {
  it("admin record grants admin", () => {
    expect(resolveAccessRole({ adminDoc: admin, pendingDoc: null, rejectedDoc: null })).toBe("admin");
  });

  it("pending-only user is pending", () => {
    expect(resolveAccessRole({ adminDoc: null, pendingDoc: pending, rejectedDoc: null })).toBe("pending");
  });

  it("rejected user is rejected even if pending somehow coexists (priority)", () => {
    expect(resolveAccessRole({ adminDoc: null, pendingDoc: pending, rejectedDoc: rejected })).toBe("rejected");
  });

  it("admin beats rejected (approved record wins)", () => {
    expect(resolveAccessRole({ adminDoc: admin, pendingDoc: null, rejectedDoc: rejected })).toBe("admin");
  });

  it("no records -> unsubmitted", () => {
    expect(resolveAccessRole({ adminDoc: null, pendingDoc: null, rejectedDoc: null })).toBe("unsubmitted");
  });
});

describe("canEnterApplication (route protection decision)", () => {
  it("only admin may enter", () => {
    expect(canEnterApplication("admin")).toBe(true);
    expect(canEnterApplication("pending")).toBe(false);
    expect(canEnterApplication("rejected")).toBe(false);
    expect(canEnterApplication("unsubmitted")).toBe(false);
  });
});

describe("hasOnlyAllowedFields (malformed-write mirror)", () => {
  it("accepts exact admin fields", () => {
    expect(hasOnlyAllowedFields({
      uid: "u1", email: null, displayName: null, photoURL: null,
      status: "approved", approvedAt: 0, approvedBy: "bootstrap", createdAt: 0,
    }, "admin")).toBe(true);
  });

  it("rejects a smuggled role/privilege field", () => {
    expect(hasOnlyAllowedFields({ status: "pending", role: "superadmin" }, "pending")).toBe(false);
  });

  it("rejects token-looking fields", () => {
    expect(hasOnlyAllowedFields({ status: "pending", idToken: "abc" }, "pending")).toBe(false);
  });

  it("rejects admin-shaped fields on a pending write (approvedBy is not a pending field)", () => {
    expect(hasOnlyAllowedFields({ status: "pending", approvedBy: "someone" }, "pending")).toBe(false);
  });
});
