import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { SESSION_TOKEN_KEY, useSessionUser } from "@/hooks/use-session";
import { getPublicReviews, submitReview } from "@/lib/reviews.functions";

export const Route = createFileRoute("/reviews")({
  head: () => ({
    meta: [
      { title: "Reviews — CaterX" },
      { name: "description", content: "Read and share catering feedback on CaterX." },
    ],
  }),
  component: Reviews,
});

const examples = [
  "The buffet arrived on time, and the team kept everything organized throughout our office lunch.",
  "The menu had a good variety for our guests, and the catering team made the family celebration easy to host.",
  "Communication was clear while planning our event, and the food was served neatly and on schedule.",
];

function Reviews() {
  const { user, ready, sessionError } = useSessionUser();
  const reviews = useQuery({ queryKey: ["public-reviews"], queryFn: () => getPublicReviews() });
  const [name, setName] = useState("");
  const [text, setText] = useState("");
  const [rating, setRating] = useState(5);
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    try {
      await submitReview({
        data: { token: localStorage.getItem(SESSION_TOKEN_KEY), name, text, rating },
      });
      setName("");
      setText("");
      setRating(5);
      toast.success("Review submitted for admin approval.");
    } catch (error) {
      console.error("Could not submit review", error);
      toast.error("Could not submit your review. Check your details and try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="mx-auto max-w-4xl px-4 py-12">
      <h1 className="text-3xl font-bold sm:text-4xl">Reviews</h1>
      {reviews.isLoading && <p className="mt-2 text-muted-foreground">Loading reviews...</p>}
      {reviews.isError && (
        <p className="mt-2 text-destructive">
          Could not load customer reviews. Please try again later.
        </p>
      )}
      {reviews.data && (
        <p className="mt-2 text-muted-foreground">
          {examples.length + reviews.data.length} reviews shown, including {examples.length}{" "}
          examples.
        </p>
      )}
      <div className="mt-8 grid gap-4">
        {reviews.data?.map((review) => (
          <article key={review.id} className="rounded-2xl border bg-card p-6">
            <p className="font-semibold">
              {review.name} · {review.rating}/5
            </p>
            <p className="mt-3 whitespace-pre-wrap">{review.text}</p>
          </article>
        ))}
        {examples.map((example) => (
          <article key={example} className="rounded-2xl border bg-card p-6">
            <p className="text-sm font-semibold text-muted-foreground">
              Example review · not customer feedback
            </p>
            <p className="mt-3">{example}</p>
          </article>
        ))}
      </div>
      <section className="mt-12">
        <h2 className="text-2xl font-semibold">Share your experience</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          Reviews are published after admin approval.
        </p>
        {!ready ? (
          <p className="mt-4">Checking your sign-in...</p>
        ) : sessionError ? (
          <p className="mt-4 text-destructive">
            Could not verify your session. Please refresh and try again.
          </p>
        ) : !user ? (
          <Button className="mt-4" asChild>
            <Link to="/auth" search={{ returnTo: "reviews" }}>
              Sign in to review
            </Link>
          </Button>
        ) : (
          <form onSubmit={submit} className="mt-5 grid gap-4">
            <div className="grid gap-2">
              <Label htmlFor="review-name">Display name</Label>
              <Input
                id="review-name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                maxLength={80}
                required
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="review-rating">Rating</Label>
              <select
                id="review-rating"
                className="h-10 rounded-md border bg-background px-3"
                value={rating}
                onChange={(event) => setRating(Number(event.target.value))}
              >
                {[5, 4, 3, 2, 1].map((value) => (
                  <option key={value} value={value}>
                    {value} / 5
                  </option>
                ))}
              </select>
            </div>
            <div className="grid gap-2">
              <Label htmlFor="review-text">Your review</Label>
              <Textarea
                id="review-text"
                value={text}
                onChange={(event) => setText(event.target.value)}
                minLength={10}
                maxLength={1000}
                required
              />
            </div>
            <Button className="w-fit" type="submit" disabled={busy}>
              {busy ? "Submitting..." : "Submit review"}
            </Button>
          </form>
        )}
      </section>
    </main>
  );
}
