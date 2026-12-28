import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

export const portfolioImagesSchema = z.object({
  token: z.string().nullable().optional(),
  kind: z.enum(["owner", "customer"]),
  id: z.string().regex(/^[a-f\d]{24}$/i),
  pageToken: z.string().min(1).max(2048).optional(),
});

export const getPortfolioImages = createServerFn({ method: "POST" })
  .validator((input) => portfolioImagesSchema.parse(input))
  .handler(async ({ data }) =>
    (await import("./portfolio-images.server")).getPortfolioImages(data),
  );
