/**
 * Pure role-model unit tests (no Firebase, no DOM) for the access layer:
 * role resolution (explicit + legacy bootstrap inference), the admin gate,
 * role-management permission, field allowlists, and avatar data-URL checks.
 */
import { describe, expect, it } from "vitest";
import {
  canEnterApplication,
  canManageRoles,
  hasOnlyAllowedFields,
  isAcceptableAvatarDataUrl,
  isInitialSuperAdmin,
  isValidAdminRole,
  resolveAccessRole,
  resolveAdminRole,
  type AccessRecord,
} from "../auth/accessCore";

function adminDoc(overrides: Partial<AccessRecord> = {}): AccessRecord {
  return {
    uid: "uid-1",
    email: "admin@example.com",
    displayName: "Admin",
    photoURL: null,
    status: "approved",
    ...overrides,
  };
}

describe("isValidAdminRole", () => {
  it("accepts exactly the two allowed role strings", () => {
    expect(isValidAdminRole("admin")).toBe(true);
    expect(isValidAdminRole("super_admin")).toBe(true);
    expect(isValidAdminRole("superadmin")).toBe(false);
    expect(isValidAdminRole("Super Admin")).toBe(false);
    expect(isValidAdminRole("")).toBe(false);
    expect(isValidAdminRole(null)).toBe(false);
    expect(isValidAdminRole(42)).toBe(false);
  });
});

describe("resolveAdminRole (explicit + legacy inference)", () => {
  it("an explicit valid role is authoritative", () => {
    expect(resolveAdminRole(adminDoc({ role: "super_admin" }), "other-uid")).toBe("super_admin");
    expect(resolveAdminRole(adminDoc({ role: "admin" }), "uid-1")).toBe("admin");
  });

  it("a LEGACY bootstrap record (no role) resolves to super_admin by uid match", () => {
    expect(resolveAdminRole(adminDoc({ role: null }), "uid-1")).toBe("super_admin");
    expect(resolveAdminRole(adminDoc({}), "uid-1")).toBe("super_admin");
  });

  it("a LEGACY non-bootstrap record resolves to plain admin", () => {
    expect(resolveAdminRole(adminDoc({ role: null }), "someone-else")).toBe("admin");
    expect(resolveAdminRole(adminDoc({}), null)).toBe("admin");
  });

  it("a forged/invalid role string falls back to safe legacy inference", () => {
    // e.g. a record written by an older buggy client — never trust garbage.
    expect(resolveAdminRole(adminDoc({ role: "superadmin" as unknown as "admin" }), "uid-1")).toBe("super_admin");
    expect(resolveAdminRole(adminDoc({ role: "superadmin" as unknown as "admin" }), "x")).toBe("admin");
  });

  it("non-approved or missing records resolve to null", () => {
    expect(resolveAdminRole(null, "uid-1")).toBeNull();
    expect(resolveAdminRole(adminDoc({ status: "pending" }), "uid-1")).toBeNull();
    expect(resolveAdminRole(adminDoc({ status: "rejected" }), "uid-1")).toBeNull();
  });
});

describe("resolveAccessRole with initialAdminUid", () => {
  it("an approved admin doc resolves through the role model", () => {
    const docs = { adminDoc: adminDoc(), pendingDoc: null, rejectedDoc: null };
    expect(resolveAccessRole(docs, "uid-1")).toBe("super_admin");
    expect(resolveAccessRole(docs, "other")).toBe("admin");
    expect(resolveAccessRole({ adminDoc: adminDoc({ role: "super_admin" }), pendingDoc: null, rejectedDoc: null })).toBe("super_admin");
  });

  it("pending/rejected/unsubmitted priority is unchanged", () => {
    expect(resolveAccessRole({ adminDoc: null, pendingDoc: adminDoc({ status: "pending" }), rejectedDoc: null })).toBe("pending");
    expect(resolveAccessRole({ adminDoc: null, pendingDoc: null, rejectedDoc: adminDoc({ status: "rejected" }) })).toBe("rejected");
    expect(resolveAccessRole({ adminDoc: null, pendingDoc: null, rejectedDoc: null })).toBe("unsubmitted");
  });
});

describe("gates", () => {
  it("both admin roles enter the application; only super_admin manages roles", () => {
    expect(canEnterApplication("admin")).toBe(true);
    expect(canEnterApplication("super_admin")).toBe(true);
    expect(canEnterApplication("pending")).toBe(false);
    expect(canEnterApplication("rejected")).toBe(false);
    expect(canEnterApplication("unsubmitted")).toBe(false);

    expect(canManageRoles("super_admin")).toBe(true);
    expect(canManageRoles("admin")).toBe(false);
    expect(canManageRoles("pending")).toBe(false);
    expect(canManageRoles("rejected")).toBe(false);
    expect(canManageRoles("unsubmitted")).toBe(false);
  });
});

describe("isInitialSuperAdmin", () => {
  it("matches only the exact bootstrap uid", () => {
    expect(isInitialSuperAdmin("uid-1", "uid-1")).toBe(true);
    expect(isInitialSuperAdmin("uid-2", "uid-1")).toBe(false);
    expect(isInitialSuperAdmin(null, "uid-1")).toBe(false);
    expect(isInitialSuperAdmin("uid-1", null)).toBe(false);
    expect(isInitialSuperAdmin("", "")).toBe(false);
  });
});

describe("field allowlists", () => {
  it("admin records may carry role-management fields", () => {
    expect(hasOnlyAllowedFields({
      uid: "u", email: null, displayName: null, photoURL: null, status: "approved",
      approvedAt: 0, approvedBy: "x", createdAt: 0, role: "admin",
      promotedAt: 0, promotedBy: "y", updatedAt: 0,
    }, "admin")).toBe(true);
    expect(hasOnlyAllowedFields({ uid: "u", isAdmin: true }, "admin")).toBe(false);
  });

  it("pending/rejected records still reject role fields", () => {
    expect(hasOnlyAllowedFields({ uid: "u", role: "admin" }, "pending")).toBe(false);
    expect(hasOnlyAllowedFields({ uid: "u", role: "admin" }, "rejected")).toBe(false);
  });
});

describe("isAcceptableAvatarDataUrl", () => {
  it("accepts small, well-formed avatar data URLs", () => {
    expect(isAcceptableAvatarDataUrl(`data:image/webp;base64,${"A".repeat(64)}`)).toBe(true);
    expect(isAcceptableAvatarDataUrl(`data:image/jpeg;base64,${"A".repeat(64)}`)).toBe(true);
    expect(isAcceptableAvatarDataUrl(`data:image/png;base64,${"A".repeat(64)}==`)).toBe(true);
  });

  it("rejects non-images, malformed URLs, non-strings, and oversized values", () => {
    expect(isAcceptableAvatarDataUrl("data:text/html;base64,PGI+")).toBe(false);
    expect(isAcceptableAvatarDataUrl("https://evil.example/avatar.png")).toBe(false);
    expect(isAcceptableAvatarDataUrl("data:image/png;base64,not base64!!")).toBe(false);
    expect(isAcceptableAvatarDataUrl(null)).toBe(false);
    expect(isAcceptableAvatarDataUrl(12345)).toBe(false);
    expect(isAcceptableAvatarDataUrl(`data:image/webp;base64,${"A".repeat(150_000)}`)).toBe(false);
  });
});
