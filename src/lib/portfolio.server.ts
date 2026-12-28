import { z } from "zod";
import { portfolioUrlSchema } from "./portfolio";

const fileResponse = z.object({
  id: z.string(),
  mimeType: z.string(),
  trashed: z.boolean().optional(),
});

function driveResource(value: string) {
  const parsed = portfolioUrlSchema.safeParse(value);
  if (!parsed.success) return null;
  const url = new URL(parsed.data);
  const path = url.pathname;
  let id: string | null = null;
  if (url.hostname === "drive.google.com") {
    id =
      path.match(/^\/drive\/(?:u\/\d+\/)?folders\/([a-zA-Z0-9_-]+)\/?$/)?.[1] ??
      path.match(/^\/file\/d\/([a-zA-Z0-9_-]+)(?:\/|$)/)?.[1] ??
      (path === "/open" || path === "/uc" ? url.searchParams.get("id") : null);
  } else {
    id =
      path.match(
        /^\/(?:document|spreadsheets|presentation|drawings)\/(?:u\/\d+\/)?d\/([a-zA-Z0-9_-]+)(?:\/|$)/,
      )?.[1] ?? null;
  }
  const resourceKey = url.searchParams.get("resourcekey") ?? url.searchParams.get("resourceKey");
  if (
    !id ||
    !/^[a-zA-Z0-9_-]{1,256}$/.test(id) ||
    (resourceKey && !/^[a-zA-Z0-9_-]{1,256}$/.test(resourceKey))
  )
    return null;
  return { id, resourceKey };
}

export async function verifyPublicPortfolio(value: string): Promise<boolean> {
  const resource = driveResource(value);
  if (!resource) return false;
  const apiKey = process.env["GOOGLE_DRIVE_API_KEY"]?.trim();
  if (!apiKey) throw new Error("Google Drive verification is not configured");
  const endpoint = new URL(`https://www.googleapis.com/drive/v3/files/${resource.id}`);
  endpoint.searchParams.set("fields", "id,mimeType,trashed");
  endpoint.searchParams.set("supportsAllDrives", "true");
  const headers: Record<string, string> = { "x-goog-api-key": apiKey, Accept: "application/json" };
  if (resource.resourceKey)
    headers["X-Goog-Drive-Resource-Keys"] = `${resource.id}/${resource.resourceKey}`;
  const response = await fetch(endpoint, {
    headers,
    redirect: "error",
    signal: AbortSignal.timeout(10_000),
  });
  if (response.status === 404) return false;
  if (!response.ok) throw new Error(`Google Drive verification failed (${response.status})`);
  const file = fileResponse.parse(await response.json());
  return (
    file.id === resource.id &&
    file.trashed !== true &&
    file.mimeType !== "application/vnd.google-apps.shortcut"
  );
}

const imageFile = z.object({
  id: z.string().regex(/^[a-zA-Z0-9_-]{1,256}$/),
  name: z.string().max(512),
  mimeType: z.string(),
  thumbnailLink: z.string().max(4096).optional(),
  trashed: z.boolean().optional(),
});
const imagePage = z.object({
  files: z.array(imageFile).max(40),
  nextPageToken: z.string().max(2048).optional(),
});

function thumbnailUrl(value: string | undefined): string | null {
  if (!value) return null;
  const parsed = z.string().url().safeParse(value);
  if (!parsed.success) return null;
  const url = new URL(value);
  if (url.protocol !== "https:" || url.username || url.password || url.port) return null;
  return url.hostname.endsWith(".googleusercontent.com") ? value : null;
}

export async function listPublicPortfolioImages(value: string, pageToken?: string) {
  const resource = driveResource(value);
  if (!resource) throw new Error("Invalid portfolio link");
  const apiKey = process.env["GOOGLE_DRIVE_API_KEY"]?.trim();
  if (!apiKey) throw new Error("Google Drive is not configured");
  const headers: Record<string, string> = { "x-goog-api-key": apiKey, Accept: "application/json" };
  if (resource.resourceKey)
    headers["X-Goog-Drive-Resource-Keys"] = `${resource.id}/${resource.resourceKey}`;
  const request = async (endpoint: URL) => {
    const response = await fetch(endpoint, {
      headers,
      redirect: "error",
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error(`Google Drive images unavailable (${response.status})`);
    return response.json();
  };
  const fileEndpoint = new URL(`https://www.googleapis.com/drive/v3/files/${resource.id}`);
  fileEndpoint.searchParams.set("fields", "id,name,mimeType,thumbnailLink,trashed");
  fileEndpoint.searchParams.set("supportsAllDrives", "true");
  const file = imageFile.parse(await request(fileEndpoint));
  if (file.id !== resource.id || file.trashed) throw new Error("Portfolio is unavailable");
  const mapImage = (image: z.infer<typeof imageFile>) => ({
    id: image.id,
    name: image.name,
    thumbnailUrl: thumbnailUrl(image.thumbnailLink),
  });
  if (file.mimeType.startsWith("image/")) {
    if (pageToken) throw new Error("Invalid image page");
    return { images: [mapImage(file)], nextPageToken: null };
  }
  if (file.mimeType !== "application/vnd.google-apps.folder")
    return { images: [], nextPageToken: null };
  const endpoint = new URL("https://www.googleapis.com/drive/v3/files");
  endpoint.searchParams.set(
    "q",
    `'${resource.id}' in parents and mimeType contains 'image/' and trashed = false`,
  );
  endpoint.searchParams.set("fields", "nextPageToken,files(id,name,mimeType,thumbnailLink)");
  endpoint.searchParams.set("pageSize", "40");
  endpoint.searchParams.set("supportsAllDrives", "true");
  endpoint.searchParams.set("includeItemsFromAllDrives", "true");
  if (pageToken) endpoint.searchParams.set("pageToken", pageToken);
  const page = imagePage.parse(await request(endpoint));
  if (page.files.some((image) => !image.mimeType.startsWith("image/")))
    throw new Error("Invalid Drive image response");
  return { images: page.files.map(mapImage), nextPageToken: page.nextPageToken ?? null };
}
