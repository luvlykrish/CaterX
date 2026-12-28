import { z } from "zod";

export const portfolioUrlSchema = z
  .string()
  .trim()
  .max(2048)
  .url()
  .pipe(
    z.string().refine((value) => {
      const url = new URL(value);
      return (
        url.protocol === "https:" &&
        !url.username &&
        !url.password &&
        !url.port &&
        (url.hostname === "drive.google.com" || url.hostname === "docs.google.com")
      );
    }, "Enter a valid HTTPS Google Drive sharing link"),
  );

export function validPortfolioUrl(value: unknown): string | null {
  const result = portfolioUrlSchema.safeParse(value);
  return result.success ? result.data : null;
}
