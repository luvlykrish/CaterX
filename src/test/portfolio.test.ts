import { describe, expect, it } from "vitest";
import { kitchenPortfolioSchema } from "@/lib/mongo-data.functions";
import { validPortfolioUrl } from "@/lib/portfolio";

describe("Google Drive portfolio links", () => {
  it("accepts HTTPS Drive and Docs links and trims whitespace", () => {
    expect(validPortfolioUrl(" https://drive.google.com/drive/folders/123 ")).toBe(
      "https://drive.google.com/drive/folders/123",
    );
    expect(validPortfolioUrl("https://docs.google.com/document/d/123/edit")).toBe(
      "https://docs.google.com/document/d/123/edit",
    );
  });

  it("rejects malformed, non-HTTPS and misleading hosts or credentials", () => {
    for (const url of [
      "",
      "invalid",
      "http://drive.google.com/file",
      "https://drive.google.com.evil.example/file",
      "https://evil.example@drive.google.com/file",
      "javascript:alert(1)",
    ]) {
      expect(validPortfolioUrl(url)).toBeNull();
      expect(
        kitchenPortfolioSchema.safeParse({ id: "0123456789abcdef01234567", url }).success,
      ).toBe(false);
    }
  });
});
