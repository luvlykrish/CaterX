// @vitest-environment node
import { ObjectId } from "mongodb";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ verify: vi.fn(), collection: vi.fn(), list: vi.fn() }));
vi.mock("@/lib/auth.server", () => ({ verifySessionToken: mocks.verify }));
vi.mock("@/lib/mongodb", () => ({ getMongoDb: async () => ({ collection: mocks.collection }) }));
vi.mock("@/lib/portfolio.server", () => ({ listPublicPortfolioImages: mocks.list }));

import { getPortfolioImages } from "@/lib/portfolio-images.server";

const id = new ObjectId();
const url = "https://drive.google.com/drive/folders/123";

beforeEach(() => {
  vi.resetAllMocks();
  mocks.verify.mockResolvedValue({ id: "customer", email: "OWNER@example.test", role: "user" });
  mocks.list.mockResolvedValue({ images: [], nextPageToken: null });
});

describe("portfolio image access", () => {
  it("only lets the verified owner load their approved caterer's saved link", async () => {
    const findOne = vi.fn().mockResolvedValue(null);
    mocks.collection.mockReturnValue({ findOne });
    const request = { token: "token", kind: "owner" as const, id: id.toHexString() };
    mocks.verify.mockResolvedValueOnce(null);
    await expect(getPortfolioImages(request)).rejects.toThrow("Unauthorized");
    await expect(getPortfolioImages(request)).rejects.toThrow("Portfolio not found");
    expect(mocks.list).not.toHaveBeenCalled();
    expect(findOne).toHaveBeenCalledWith(
      { _id: id, owner_email: "owner@example.test", status: "approved", deleted_at: null },
      { projection: { portfolio_url: 1 } },
    );
    findOne.mockResolvedValue({ portfolio_url: url });
    await getPortfolioImages({ ...request, pageToken: "next" });
    expect(mocks.list).toHaveBeenCalledWith(url, "next");
  });

  it("only loads the portfolio shared on the signed-in customer's lead", async () => {
    const findOne = vi.fn().mockResolvedValue({ bid_approval: { portfolio_url: url } });
    mocks.collection.mockReturnValue({ findOne });
    await getPortfolioImages({ token: "token", kind: "customer", id: id.toHexString() });
    expect(findOne).toHaveBeenCalledWith(
      { _id: id, user_id: "customer", deleted_at: null },
      { projection: { bid_approval: 1 } },
    );
    expect(mocks.list).toHaveBeenCalledWith(url, undefined);
    findOne.mockResolvedValue(null);
    await expect(
      getPortfolioImages({ token: "token", kind: "customer", id: id.toHexString() }),
    ).rejects.toThrow("Portfolio not found");
    expect(mocks.list).toHaveBeenCalledTimes(1);
  });
});
