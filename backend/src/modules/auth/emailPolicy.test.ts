import { describe, expect, it } from "vitest";
import { emailDomain, isStudentEmail, normalizeEmail, scholarNumberFromEmail } from "./emailPolicy.js";

const DOMAIN = "stu.manit.ac.in";

describe("emailPolicy", () => {
  it("normalizes case and whitespace", () => {
    expect(normalizeEmail("  25112011260@STU.MANIT.AC.IN ")).toBe("25112011260@stu.manit.ac.in");
  });

  it("accepts a real student address in any letter case", () => {
    expect(isStudentEmail("25112011260@stu.manit.ac.in", DOMAIN)).toBe(true);
    expect(isStudentEmail("25112011260@STU.Manit.AC.in", DOMAIN)).toBe(true);
  });

  it.each([
    "x@evilstu.manit.ac.in", // suffix trick: endsWith("stu.manit.ac.in") would wrongly accept this
    "x@stu.manit.ac.in.evil.com", // prefix trick
    "x@manit.ac.in", // a different MANIT domain
    "x@gmail.com",
    "x@@stu.manit.ac.in", // two @
    "x@stu.manit.ac.in@evil.com", // two @
    "stu.manit.ac.in", // no @ at all
    "@stu.manit.ac.in", // empty local part
    "x@", // empty domain
    "",
  ])("rejects %s", (email) => {
    expect(isStudentEmail(email, DOMAIN)).toBe(false);
  });

  it("extracts the domain", () => {
    expect(emailDomain("a@b.com")).toBe("b.com");
    expect(emailDomain("nonsense")).toBeNull();
  });

  it("derives the scholar number only from an all-digit local part on the student domain", () => {
    expect(scholarNumberFromEmail("25112011260@stu.manit.ac.in", DOMAIN)).toBe("25112011260");
    expect(scholarNumberFromEmail("harsh.jagtap@stu.manit.ac.in", DOMAIN)).toBeNull();
    expect(scholarNumberFromEmail("25112011260@gmail.com", DOMAIN)).toBeNull();
  });
});
