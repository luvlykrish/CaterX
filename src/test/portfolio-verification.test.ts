// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { listPublicPortfolioImages, verifyPublicPortfolio } from "@/lib/portfolio.server";

const originalKey = process.env["GOOGLE_DRIVE_API_KEY"];
const fetchMock = vi.fn();

beforeEach(() => {
  process.env["GOOGLE_DRIVE_API_KEY"] = "test-key";
  vi.stubGlobal("fetch", fetchMock);
});

describe("Drive image previews", () => {
  it("lists a public folder's image metadata and preserves pagination and resource keys", async () => {
    fetchMock
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            id: "folder",
            name: "Photos",
            mimeType: "application/vnd.google-apps.folder",
          }),
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            files: [
              {
                id: "a",
                name: "Food.jpg",
                mimeType: "image/jpeg",
                thumbnailLink: "https://lh3.googleusercontent.com/a",
              },
              {
                id: "b",
                name: "Dish.png",
                mimeType: "image/png",
                thumbnailLink: "https://evil.example/image",
              },
            ],
            nextPageToken: "next",
          }),
        ),
      );
    const result = await listPublicPortfolioImages(
      "https://drive.google.com/drive/folders/folder?resourcekey=0-key",
      "page",
    );
    expect(result).toEqual({
      images: [
        { id: "a", name: "Food.jpg", thumbnailUrl: "https://lh3.googleusercontent.com/a" },
        { id: "b", name: "Dish.png", thumbnailUrl: null },
      ],
      nextPageToken: "next",
    });
    const [url, options] = fetchMock.mock.calls[1]!;
    expect(new URL(String(url)).searchParams.get("pageToken")).toBe("page");
    expect(new URL(String(url)).searchParams.get("q")).toBe(
      "'folder' in parents and mimeType contains 'image/' and trashed = false",
    );
    expect(options.headers["X-Goog-Drive-Resource-Keys"]).toBe("folder/0-key");
  });

  it("handles single images and surfaces inaccessible folders", async () => {
    fetchMock
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            id: "photo",
            name: "Photo",
            mimeType: "image/png",
            thumbnailLink: "https://lh3.googleusercontent.com/photo",
          }),
        ),
      )
      .mockResolvedValueOnce(new Response("", { status: 404 }));
    await expect(
      listPublicPortfolioImages("https://drive.google.com/file/d/photo/view"),
    ).resolves.toEqual({
      images: [
        { id: "photo", name: "Photo", thumbnailUrl: "https://lh3.googleusercontent.com/photo" },
      ],
      nextPageToken: null,
    });
    await expect(
      listPublicPortfolioImages("https://drive.google.com/drive/folders/missing"),
    ).rejects.toThrow("images unavailable");
  });
});

afterEach(() => {
  if (originalKey === undefined) delete process.env["GOOGLE_DRIVE_API_KEY"];
  else process.env["GOOGLE_DRIVE_API_KEY"] = originalKey;
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

describe("public Drive portfolio verification", () => {
  it("checks a folder anonymously using its resource key", async () => {
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({ id: "folder_123", mimeType: "application/vnd.google-apps.folder" }),
        { status: 200 },
      ),
    );
    await expect(
      verifyPublicPortfolio("https://drive.google.com/drive/folders/folder_123?resourcekey=0-abc"),
    ).resolves.toBe(true);
    const [url, options] = fetchMock.mock.calls[0]!;
    expect(String(url)).toBe(
      "https://www.googleapis.com/drive/v3/files/folder_123?fields=id%2CmimeType%2Ctrashed&supportsAllDrives=true",
    );
    expect(options).toMatchObject({
      headers: { "x-goog-api-key": "test-key", "X-Goog-Drive-Resource-Keys": "folder_123/0-abc" },
      redirect: "error",
    });
  });

  it("rejects inaccessible, malformed, trashed and shortcut items", async () => {
    await expect(verifyPublicPortfolio("https://drive.google.com/drive/my-drive")).resolves.toBe(
      false,
    );
    await expect(verifyPublicPortfolio("https://evil.example/drive/folders/abc")).resolves.toBe(
      false,
    );
    expect(fetchMock).not.toHaveBeenCalled();
    fetchMock
      .mockResolvedValueOnce(new Response("", { status: 404 }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ id: "abc", mimeType: "application/pdf", trashed: true }), {
          status: 200,
        }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ id: "abc", mimeType: "application/vnd.google-apps.shortcut" }),
          { status: 200 },
        ),
      );
    const link = "https://drive.google.com/file/d/abc/view";
    await expect(verifyPublicPortfolio(link)).resolves.toBe(false);
    await expect(verifyPublicPortfolio(link)).resolves.toBe(false);
    await expect(verifyPublicPortfolio(link)).resolves.toBe(false);
  });

  it("does not mistake an API failure or missing configuration for a private link", async () => {
    fetchMock.mockResolvedValue(new Response("", { status: 403 }));
    await expect(
      verifyPublicPortfolio("https://docs.google.com/document/d/abc/edit"),
    ).rejects.toThrow("verification failed");
    delete process.env["GOOGLE_DRIVE_API_KEY"];
    await expect(verifyPublicPortfolio("https://drive.google.com/file/d/abc/view")).rejects.toThrow(
      "not configured",
    );
  });
});
