import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { SESSION_TOKEN_KEY } from "@/hooks/use-session";
import { getAdminReviews, moderateReview } from "@/lib/reviews.functions";

export function ReviewModeration() {
  const qc = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);
  const reviews = useQuery({
    queryKey: ["admin-reviews"],
    queryFn: () => getAdminReviews({ data: { token: localStorage.getItem(SESSION_TOKEN_KEY) } }),
  });

  const moderate = async (id: string, status: "approved" | "rejected") => {
    setBusy(id);
    try {
      await moderateReview({
        data: { token: localStorage.getItem(SESSION_TOKEN_KEY), id, status },
      });
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["admin-reviews"] }),
        qc.invalidateQueries({ queryKey: ["public-reviews"] }),
      ]);
      toast.success(status === "approved" ? "Review approved" : "Review rejected");
    } catch (error) {
      console.error("Could not moderate review", error);
      toast.error("Could not update review. Please try again.");
    } finally {
      setBusy(null);
    }
  };

  return (
    <section className="mt-8">
      <h2 className="text-2xl font-semibold">Customer reviews</h2>
      {reviews.isLoading && <p className="mt-4">Loading reviews...</p>}
      {reviews.isError && (
        <p className="mt-4 text-destructive">Could not load reviews. Please try again.</p>
      )}
      {reviews.data?.length === 0 && (
        <p className="mt-4 text-muted-foreground">No reviews submitted yet.</p>
      )}
      <div className="mt-4 grid gap-4">
        {reviews.data?.map((review) => (
          <article key={review.id} className="rounded-2xl border bg-card p-5">
            <p className="font-semibold">
              {review.name} · {review.rating}/5{" "}
              <span className="text-sm font-normal capitalize text-muted-foreground">
                · {review.status}
              </span>
            </p>
            <p className="mt-2 whitespace-pre-wrap">{review.text}</p>
            <div className="mt-4 flex gap-2">
              <Button
                size="sm"
                disabled={busy !== null || review.status === "approved"}
                onClick={() => void moderate(review.id, "approved")}
              >
                Approve
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={busy !== null || review.status === "rejected"}
                onClick={() => void moderate(review.id, "rejected")}
              >
                Reject
              </Button>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
