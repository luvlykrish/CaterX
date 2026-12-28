import { ObjectId } from "mongodb";
import type { z } from "zod";
import { verifySessionToken } from "./auth.server";
import { getMongoDb } from "./mongodb";
import { listPublicPortfolioImages } from "./portfolio.server";
import { validPortfolioUrl } from "./portfolio";
import type { portfolioImagesSchema } from "./portfolio-images.functions";

export async function getPortfolioImages(data: z.infer<typeof portfolioImagesSchema>) {
  const user = await verifySessionToken(data.token);
  if (!user) throw new Error("Unauthorized");
  const db = await getMongoDb();
  let url: string | null;
  if (data.kind === "owner") {
    const vendor = await db.collection("vendors").findOne(
      {
        _id: new ObjectId(data.id),
        owner_email: user.email.toLowerCase(),
        status: "approved",
        deleted_at: null,
      },
      { projection: { portfolio_url: 1 } },
    );
    url = validPortfolioUrl(vendor?.["portfolio_url"]);
  } else {
    const lead = await db
      .collection("leads")
      .findOne(
        { _id: new ObjectId(data.id), user_id: user.id, deleted_at: null },
        { projection: { bid_approval: 1 } },
      );
    url = validPortfolioUrl(lead?.["bid_approval"]?.portfolio_url);
  }
  if (!url) throw new Error("Portfolio not found");
  return listPublicPortfolioImages(url, data.pageToken);
}
