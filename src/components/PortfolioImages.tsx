import { useInfiniteQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { SESSION_TOKEN_KEY } from "@/hooks/use-session";
import { getPortfolioImages } from "@/lib/portfolio-images.functions";

export function PortfolioImages({
  kind,
  id,
  url,
}: {
  kind: "owner" | "customer";
  id: string;
  url: string;
}) {
  const images = useInfiniteQuery({
    queryKey: ["portfolio-images", kind, id, url],
    initialPageParam: "",
    queryFn: ({ pageParam }) =>
      getPortfolioImages({
        data: {
          token: localStorage.getItem(SESSION_TOKEN_KEY),
          kind,
          id,
          ...(pageParam ? { pageToken: pageParam } : {}),
        },
      }),
    getNextPageParam: (lastPage) => lastPage.nextPageToken ?? undefined,
    gcTime: 0,
    retry: false,
  });
  const items = images.data?.pages.flatMap((page) => page.images) ?? [];
  return (
    <section className="mt-4 text-left" aria-label="Portfolio images">
      <p className="text-sm font-semibold">Portfolio images</p>
      {images.isPending && (
        <p className="mt-2 text-xs text-muted-foreground">Loading images from Google Drive...</p>
      )}
      {images.isError && (
        <p className="mt-2 text-xs text-destructive">
          Could not load portfolio images. Check Drive sharing settings or try again later.{" "}
          <button type="button" className="underline" onClick={() => void images.refetch()}>
            Retry
          </button>
        </p>
      )}
      {images.isSuccess && items.length === 0 && (
        <p className="mt-2 text-xs text-muted-foreground">
          No images found in this file or the top level of the shared folder.
        </p>
      )}
      <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
        {items.map((image) => (
          <PortfolioImage key={`${image.id}:${image.thumbnailUrl}`} image={image} />
        ))}
      </div>
      {images.hasNextPage && (
        <Button
          className="mt-3"
          size="sm"
          variant="outline"
          disabled={images.isFetchingNextPage}
          onClick={() => void images.fetchNextPage()}
        >
          {images.isFetchingNextPage ? "Loading..." : "Load more images"}
        </Button>
      )}
    </section>
  );
}

function PortfolioImage({ image }: { image: { name: string; thumbnailUrl: string | null } }) {
  const [failed, setFailed] = useState(false);
  return image.thumbnailUrl && !failed ? (
    <img
      src={image.thumbnailUrl}
      alt={image.name}
      loading="lazy"
      referrerPolicy="no-referrer"
      className="aspect-square w-full rounded-md object-cover"
      onError={() => setFailed(true)}
    />
  ) : (
    <p className="grid aspect-square place-items-center rounded-md bg-muted p-2 text-center text-xs text-muted-foreground">
      Preview unavailable: {image.name}
    </p>
  );
}
